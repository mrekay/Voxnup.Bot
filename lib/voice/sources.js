'use strict';
/**
 * Ses kaynakları (Bot Manager Core/Voice/AudioSources.cs karşılığı): dosya ya da http(s)
 * adresi (bitmeyen internet radyosu dahil) → mono float PCM parçaları.
 *
 * Yerleşik çözücüler (derleme aracı gerektirmez): WAV (kendi ayrıştırıcımız; PCM 8/16/24/32,
 * float 32/64, WAVE_FORMAT_EXTENSIBLE), MP3 (mpg123-decoder, WASM), Ogg Vorbis
 * (@wasm-audio-decoders/ogg-vorbis, WASM). Diğer biçimler (AAC, M4A, Opus, FLAC...) ffmpeg
 * kuruluysa ffmpeg ile. Ağ akışı ffmpeg'e buradan (stdin) aktarılır: yerel ağ yasağı ffmpeg'le aşılamaz.
 */
const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const net = require('net');
const { spawn } = require('child_process');
const { fileURLToPath } = require('url');
const { isPrivateAddress, safeLookup, PRIVATE_NETWORK_MESSAGE } = require('../net/http');
const { importEsm } = require('./deps');
const { VoiceFormat, mixToMono, interleavedToMono } = require('./format');

const SANDBOX_MESSAGE = 'Bot yalnız kendi klasöründeki dosyaları çalabilir (assetsDir altı).';

// ------------------------------------------------------------------ dosya kum havuzu
/**
 * Dosya yolunu mediaRoot'a göre çözer; kök dışına çıkan yol (.., başka yere giden mutlak yol,
 * köke dışarı bakan sembolik bağlantı) reddedilir. mediaRoot boşsa sınır yok.
 */
function resolveMediaPath(source, mediaRoot) {
    let s = String(source || '').trim();
    if (/^file:\/\//i.test(s)) s = fileURLToPath(s);
    if (!mediaRoot) return path.resolve(s);
    const root = path.resolve(mediaRoot);
    const full = path.isAbsolute(s) ? path.resolve(s) : path.resolve(root, s);
    if (!isInside(full, root)) throw sandboxError();
    // Sembolik bağlantıyla dışarı çıkılmasın (dosya varsa gerçek yolu da denetle).
    try {
        const realRoot = fs.realpathSync(root);
        const real = fs.realpathSync(full);
        if (!isInside(real, realRoot)) throw sandboxError();
    } catch (e) {
        if (e.code === 'VOXNUP_SANDBOX') throw e;
        // dosya yok: sonra "bulunamadı" hatası verilir
    }
    return full;
}

function isInside(full, root) {
    const win = process.platform === 'win32';
    const a = win ? full.toLowerCase() : full;
    const r = win ? root.toLowerCase() : root;
    const withSep = r.endsWith(path.sep) ? r : r + path.sep;
    return a.startsWith(withSep);
}

function sandboxError() {
    const e = new Error(SANDBOX_MESSAGE);
    e.code = 'VOXNUP_SANDBOX';
    return e;
}

// ------------------------------------------------------------------ biçim tanıma
/** Önce dosya başından (sihirli baytlar), sonra Content-Type'tan, en son uzantıdan. */
function detectKind(head, contentType, name) {
    const h = head || Buffer.alloc(0);
    if (h.length >= 12 && h.toString('latin1', 0, 4) === 'RIFF' && h.toString('latin1', 8, 12) === 'WAVE') return 'wav';
    if (h.length >= 4 && h.toString('latin1', 0, 4) === 'OggS') return 'ogg';
    if (h.length >= 3 && h.toString('latin1', 0, 3) === 'ID3') return 'mp3';
    // MPEG ses çerçevesi (AAC ADTS'te layer alanı 0'dır → mp3 sayılmaz)
    if (h.length >= 2 && h[0] === 0xff && (h[1] & 0xe0) === 0xe0 && (h[1] & 0x06) !== 0) return 'mp3';
    const ct = String(contentType || '').split(';')[0].trim().toLowerCase();
    if (['audio/mpeg', 'audio/mp3', 'audio/mpeg3', 'audio/x-mpeg'].includes(ct)) return 'mp3';
    if (['audio/ogg', 'application/ogg', 'audio/vorbis'].includes(ct)) return 'ogg';
    if (['audio/wav', 'audio/x-wav', 'audio/wave'].includes(ct)) return 'wav';
    const ext = path.extname(String(name || '')).toLowerCase();
    if (ext === '.mp3') return 'mp3';
    if (ext === '.ogg' || ext === '.oga') return 'ogg';
    if (ext === '.wav') return 'wav';
    return 'unknown';
}

// ------------------------------------------------------------------ HTTP akışı
/**
 * Bitmeyen akışlar için GET (bot.fetch'in yanıtı belleğe toplayan istemcisi uygun değil).
 * Aynı yerel ağ kuralı (bağlantı anındaki DNS sonucu ve IP ile verilen adresler), en çok 5
 * yönlendirme, başlıklar 15 sn içinde gelmeli; gövdede süre sınırı yok.
 */
function openHttpStream(url, o = {}, hops = 0) {
    return new Promise((resolve, reject) => {
        let u;
        try { u = new URL(url); } catch (_) { return reject(new Error('Geçersiz adres: ' + url)); }
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return reject(new Error('Geçersiz adres: yalnız http/https desteklenir.'));
        const block = o.blockPrivate !== false;
        const host = u.hostname.replace(/^\[|\]$/g, '');
        if (block && ((net.isIP(host) && isPrivateAddress(host)) || host.toLowerCase() === 'localhost')) {
            const e = new Error(`'${host}' ${PRIVATE_NETWORK_MESSAGE}`);
            e.code = 'VOXNUP_PRIVATE_NETWORK';
            return reject(e);
        }
        const lib = u.protocol === 'https:' ? https : http;
        const req = lib.request(u, {
            method: 'GET',
            headers: { 'User-Agent': o.userAgent || 'VoxnupBot', 'Icy-MetaData': '0', Accept: '*/*' },
            lookup: block ? safeLookup : undefined,
            agent: false,
        });
        const timer = setTimeout(() => req.destroy(Object.assign(new Error('Adres 15 sn içinde yanıt vermedi.'), { code: 'VOXNUP_TIMEOUT' })), o.timeoutMs || 15000);
        const onAbort = () => req.destroy(Object.assign(new Error('Durduruldu.'), { code: 'ABORT_ERR' }));
        if (o.signal) {
            if (o.signal.aborted) return onAbort();
            o.signal.addEventListener('abort', onAbort, { once: true });
        }
        req.on('error', (e) => { clearTimeout(timer); reject(e); });
        req.on('response', (res) => {
            clearTimeout(timer);
            const status = res.statusCode || 0;
            if (status >= 300 && status < 400 && res.headers.location) {
                res.resume();
                if (hops >= 5) return reject(new Error('Çok fazla yönlendirme (en çok 5).'));
                const next = new URL(res.headers.location, u).toString();
                return openHttpStream(next, o, hops + 1).then(resolve, reject);
            }
            if (status < 200 || status >= 300) {
                res.resume();
                return reject(new Error(`Adres açılamadı (HTTP ${status}).`));
            }
            resolve({ stream: res, contentType: res.headers['content-type'] || '', name: u.pathname, url: u.toString() });
        });
        req.end();
    });
}

// ------------------------------------------------------------------ çözücüler
/**
 * Akış hâlinde WAV ayrıştırıcı. decode(bayt) → { channelData, samplesDecoded, sampleRate }.
 */
class WavDecoder {
    constructor() {
        this.buf = Buffer.alloc(0);
        this.headerDone = false;
        this.fmt = null;
        this.remaining = 0;
        this.skip = 0;
    }

    decode(chunk) {
        this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : Buffer.from(chunk);
        if (!this.headerDone && !this._parseHeader()) return empty();
        return this._samples();
    }

    _parseHeader() {
        let b = this.buf;
        let p = 0;
        if (!this.riffDone) {
            if (b.length < 12) return false;
            if (b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WAVE') throw new Error('Geçerli bir WAV dosyası değil.');
            this.riffDone = true;
            p = 12;
        }
        while (true) {
            if (this.skip > 0) {
                const n = Math.min(this.skip, b.length - p);
                this.skip -= n;
                p += n;
                if (this.skip > 0) { this.buf = b.subarray(p); return false; }
            }
            if (b.length - p < 8) { this.buf = b.subarray(p); return false; }
            const id = b.toString('latin1', p, p + 4);
            const size = b.readUInt32LE(p + 4);
            if (id === 'fmt ') {
                if (b.length - p < 8 + size) { this.buf = b.subarray(p); return false; }
                const f = b.subarray(p + 8, p + 8 + size);
                let format = f.readUInt16LE(0);
                const channels = f.readUInt16LE(2);
                const sampleRate = f.readUInt32LE(4);
                const bits = f.readUInt16LE(14);
                if (format === 0xfffe && size >= 26) format = f.readUInt16LE(24); // extensible: alt biçim GUID'i
                const isFloat = format === 3;
                if (format !== 1 && format !== 3) throw new Error('WAV kodlaması desteklenmiyor (yalnız PCM ve float).');
                if (isFloat ? ![32, 64].includes(bits) : ![8, 16, 24, 32].includes(bits)) throw new Error(`WAV ${bits} bit desteklenmiyor.`);
                if (!channels || !sampleRate) throw new Error('WAV başlığı bozuk.');
                this.fmt = { channels, sampleRate, bits, isFloat, bytes: bits / 8 };
                p += 8 + size + (size % 2);
            } else if (id === 'data') {
                if (!this.fmt) throw new Error('WAV: fmt bölümü yok.');
                this.remaining = size === 0 || size === 0xffffffff ? Infinity : size; // akışta boyut bilinmeyebilir
                this.buf = b.subarray(p + 8);
                this.headerDone = true;
                return true;
            } else {
                p += 8;
                this.skip = size + (size % 2);
            }
        }
    }

    _samples() {
        const { channels, sampleRate, bytes, isFloat, bits } = this.fmt;
        const block = bytes * channels;
        let avail = Math.min(this.buf.length, this.remaining);
        avail -= avail % block;
        if (avail <= 0) return empty(sampleRate);
        const b = this.buf;
        const frames = avail / block;
        const channelData = [];
        for (let c = 0; c < channels; c++) channelData.push(new Float32Array(frames));
        let p = 0;
        for (let f = 0; f < frames; f++) {
            for (let c = 0; c < channels; c++, p += bytes) {
                let v;
                if (bits === 8) v = (b[p] - 128) / 128;
                else if (bits === 16) v = b.readInt16LE(p) / 32768;
                else if (bits === 24) v = b.readIntLE(p, 3) / 8388608;
                else if (bits === 32 && isFloat) v = b.readFloatLE(p);
                else if (bits === 32) v = b.readInt32LE(p) / 2147483648;
                else v = b.readDoubleLE(p);
                channelData[c][f] = v;
            }
        }
        this.remaining -= avail;
        this.buf = this.buf.subarray(avail);
        return { channelData, samplesDecoded: frames, sampleRate };
    }

    flush() { return empty(this.fmt ? this.fmt.sampleRate : 0); }

    free() { this.buf = Buffer.alloc(0); }
}

function empty(sampleRate = 0) {
    return { channelData: [], samplesDecoded: 0, sampleRate };
}

async function createDecoder(kind) {
    if (kind === 'wav') return new WavDecoder();
    if (kind === 'mp3') {
        const { MPEGDecoder } = await importEsm('mpg123-decoder');
        const d = new MPEGDecoder();
        await d.ready;
        return { decode: (b) => d.decode(b), flush: () => empty(), free: () => d.free() };
    }
    if (kind === 'ogg') {
        const { OggVorbisDecoder } = await importEsm('@wasm-audio-decoders/ogg-vorbis');
        const d = new OggVorbisDecoder();
        await d.ready;
        return {
            decode: (b) => d.decode(b),
            flush: () => (typeof d.flush === 'function' ? d.flush() : empty()),
            free: () => d.free(),
        };
    }
    throw new Error('Bilinmeyen biçim: ' + kind);
}

// ------------------------------------------------------------------ ffmpeg (isteğe bağlı)
function locateFfmpeg(explicit) {
    const candidates = [];
    if (explicit) candidates.push(explicit);
    if (process.env.VOXNUP_FFMPEG) candidates.push(process.env.VOXNUP_FFMPEG);
    for (const c of candidates) if (c && fs.existsSync(c)) return c;
    const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
    for (const dir of String(process.env.PATH || '').split(path.delimiter)) {
        if (!dir.trim()) continue;
        try {
            const f = path.join(dir.trim(), exe);
            if (fs.existsSync(f)) return f;
        } catch (_) { /* geçersiz PATH girdisi */ }
    }
    return null;
}

/** ffmpeg: girdi dosya yolu ya da stdin; çıktı 48 kHz mono f32le. */
function spawnFfmpeg(ffmpeg, inputPath) {
    const args = ['-hide_banner', '-loglevel', 'error', '-i', inputPath || 'pipe:0', '-vn', '-ac', '1', '-ar', String(VoiceFormat.sampleRate), '-f', 'f32le', 'pipe:1'];
    const p = spawn(ffmpeg, args, { stdio: [inputPath ? 'ignore' : 'pipe', 'pipe', 'pipe'], windowsHide: true });
    let stderr = '';
    p.stderr.on('data', (d) => { if (stderr.length < 2000) stderr += d.toString(); });
    p.getError = () => stderr.trim();
    return p;
}

// ------------------------------------------------------------------ kaynak açma
/**
 * Kaynağı açar. Dönüş: { kind, description, pcm(): AsyncGenerator<{samples: Float32Array (mono), sampleRate}>, close() }.
 * @param {string} source http(s) adresi ya da dosya yolu
 * @param {object} o { mediaRoot, sandbox (varsayılan true), blockPrivateNetworks (true), ffmpegPath, userAgent, signal }
 */
async function openSource(source, o = {}) {
    const src = String(source || '').trim();
    if (!src) throw new Error('Çalınacak kaynak (dosya ya da adres) gerekli.');
    const isUrl = /^https?:\/\//i.test(src);
    let stream;
    let contentType = '';
    let name;
    let filePath = null;
    if (isUrl) {
        const r = await openHttpStream(src, { blockPrivate: o.blockPrivateNetworks !== false, userAgent: o.userAgent, signal: o.signal });
        stream = r.stream;
        contentType = r.contentType;
        name = r.name;
    } else {
        filePath = o.sandbox === false ? resolveMediaPath(src, null) : resolveMediaPath(src, o.mediaRoot);
        if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) throw new Error('Dosya bulunamadı: ' + src);
        stream = fs.createReadStream(filePath, { highWaterMark: 64 * 1024 });
        name = filePath;
    }

    const it = stream[Symbol.asyncIterator]();
    const head = [];
    let headLen = 0;
    let ended = false;
    try {
        while (headLen < 12) {
            const r = await it.next();
            if (r.done) { ended = true; break; }
            head.push(r.value);
            headLen += r.value.length;
        }
    } catch (e) {
        stream.destroy();
        throw e;
    }
    const headBuf = Buffer.concat(head);
    const kind = detectKind(headBuf, contentType, name);
    const description = src.length > 120 ? src.slice(0, 120) + '…' : src;

    async function* bytes() {
        if (headBuf.length) yield headBuf;
        if (ended) return;
        while (true) {
            const r = await it.next();
            if (r.done) return;
            yield r.value;
        }
    }

    let proc = null;
    const close = () => {
        try { stream.destroy(); } catch (_) { /* */ }
        if (proc) { try { proc.kill(); } catch (_) { /* */ } }
    };

    if (kind === 'unknown') {
        const ffmpeg = locateFfmpeg(o.ffmpegPath);
        if (!ffmpeg) {
            close();
            throw new Error('Bu ses biçimi desteklenmiyor (MP3, Ogg Vorbis ve WAV desteklenir). Diğer biçimler için ffmpeg kurulu olmalı.');
        }
        return {
            kind: 'ffmpeg',
            description,
            close,
            async* pcm() {
                // Dosyada yol verilir (MP4 gibi geri sarma isteyen biçimler); ağ akışı stdin'den.
                if (filePath) stream.destroy();
                proc = spawnFfmpeg(ffmpeg, filePath);
                const p = proc;
                const exited = new Promise((resolve) => p.on('close', (code) => resolve(code)));
                p.on('error', () => { /* close olayıyla raporlanır */ });
                if (!filePath) {
                    p.stdin.on('error', () => { /* ffmpeg kapandı */ });
                    (async () => {
                        try {
                            for await (const chunk of bytes()) {
                                if (!p.stdin.write(chunk)) await new Promise((r) => p.stdin.once('drain', r));
                            }
                        } catch (_) { /* akış koptu */ }
                        try { p.stdin.end(); } catch (_) { /* */ }
                    })();
                }
                let rest = Buffer.alloc(0);
                let total = 0;
                for await (const chunk of p.stdout) {
                    const b = rest.length ? Buffer.concat([rest, chunk]) : chunk;
                    const usable = b.length - (b.length % 4);
                    rest = b.subarray(usable);
                    if (!usable) continue;
                    const aligned = Buffer.from(b.subarray(0, usable)); // Float32Array için hizalı kopya
                    total += usable;
                    yield { samples: new Float32Array(aligned.buffer, aligned.byteOffset, usable / 4), sampleRate: VoiceFormat.sampleRate };
                }
                const code = await exited;
                if (code !== 0 && total === 0 && !(o.signal && o.signal.aborted)) {
                    throw new Error('ffmpeg çözemedi' + (p.getError() ? ': ' + p.getError() : ` (çıkış kodu ${code}).`));
                }
            },
        };
    }

    let decoder;
    try {
        decoder = await createDecoder(kind);
    } catch (e) {
        close();
        throw e;
    }
    return {
        kind,
        description,
        close() { close(); try { decoder.free(); } catch (_) { /* */ } },
        async* pcm() {
            let any = false;
            for await (const chunk of bytes()) {
                const r = await decoder.decode(chunk instanceof Uint8Array ? chunk : Buffer.from(chunk));
                if (r && r.samplesDecoded > 0 && r.sampleRate > 0) {
                    any = true;
                    yield { samples: mixToMono(r.channelData, r.samplesDecoded), sampleRate: r.sampleRate };
                }
            }
            const f = await decoder.flush();
            if (f && f.samplesDecoded > 0 && f.sampleRate > 0) {
                any = true;
                yield { samples: mixToMono(f.channelData, f.samplesDecoded), sampleRate: f.sampleRate };
            }
            if (!any && !(o.signal && o.signal.aborted)) throw new Error(`${kind.toUpperCase()} çözülemedi (geçerli ses verisi yok).`);
        },
    };
}

module.exports = {
    openSource, openHttpStream, resolveMediaPath, detectKind, WavDecoder, createDecoder, locateFfmpeg,
    interleavedToMono, SANDBOX_MESSAGE,
};
