'use strict';
/**
 * Bot sesi sürücüsü testleri: ses hattı (yeniden örnekleme, çerçeve saati, Opus), çözücüler
 * (WAV/MP3/Ogg), dosya kum havuzu, yerel ağ engeli ve sahte VoxMan ile uçtan uca yayın
 * (sinyalleşme + werift karşı uç RTP alır). Ses bağımlılıkları kurulu değilse ilgili testler atlanır.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { WebSocketServer } = require('ws');

const { VoiceFormat, Resampler, PcmFramer, FramePacer, toInt16, rms } = require('../lib/voice/format');
const { resolveMediaPath, detectKind, openSource, WavDecoder } = require('../lib/voice/sources');
const { voiceDepsAvailable } = require('../lib/voice/deps');

const FIXTURES = path.join(__dirname, 'fixtures');
const HAS_DEPS = voiceDepsAvailable();
const needDeps = HAS_DEPS ? {} : { skip: 'ses bağımlılıkları kurulu değil' };

// ------------------------------------------------------------------ yardımcılar
function sine(rate, channels, hz, seconds, amp) {
    const n = Math.round(rate * seconds);
    const out = new Float32Array(n * channels);
    for (let i = 0; i < n; i++) {
        const v = amp * Math.sin((2 * Math.PI * hz * i) / rate);
        for (let c = 0; c < channels; c++) out[i * channels + c] = v;
    }
    return out;
}

function estimateHz(s, rate, skip = 2000) {
    let crossings = 0;
    for (let i = skip + 1; i < s.length - skip; i++) if (s[i - 1] < 0 && s[i] >= 0) crossings++;
    return crossings / ((s.length - 2 * skip) / rate);
}

function rmsOf(s, skip = 2000) {
    let sum = 0;
    let n = 0;
    for (let i = skip; i < s.length - skip; i++) { sum += s[i] * s[i]; n++; }
    return Math.sqrt(sum / n);
}

function concat(parts) {
    const len = parts.reduce((a, p) => a + p.length, 0);
    const out = new Float32Array(len);
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
}

function monoOf(interleaved, channels) {
    if (channels === 1) return interleaved;
    const out = new Float32Array(interleaved.length / channels);
    for (let i = 0; i < out.length; i++) {
        let s = 0;
        for (let c = 0; c < channels; c++) s += interleaved[i * channels + c];
        out[i] = s / channels;
    }
    return out;
}

/** WAV dosyası üretir (interleaved float örneklerden). */
function wav(rate, channels, bits, isFloat, samples, extensible = false) {
    const bps = bits / 8;
    const data = Buffer.alloc(samples.length * bps);
    for (let i = 0; i < samples.length; i++) {
        const v = Math.max(-1, Math.min(1, samples[i]));
        const p = i * bps;
        if (isFloat && bits === 32) data.writeFloatLE(v, p);
        else if (isFloat) data.writeDoubleLE(v, p);
        else if (bits === 8) data[p] = Math.round(v * 127) + 128;
        else if (bits === 16) data.writeInt16LE(Math.round(v * 32767), p);
        else if (bits === 24) data.writeIntLE(Math.round(v * 8388607), p, 3);
        else data.writeInt32LE(Math.round(v * 2147483647), p);
    }
    const fmtSize = extensible ? 40 : 16;
    const fmt = Buffer.alloc(fmtSize);
    fmt.writeUInt16LE(extensible ? 0xfffe : (isFloat ? 3 : 1), 0);
    fmt.writeUInt16LE(channels, 2);
    fmt.writeUInt32LE(rate, 4);
    fmt.writeUInt32LE(rate * channels * bps, 8);
    fmt.writeUInt16LE(channels * bps, 12);
    fmt.writeUInt16LE(bits, 14);
    if (extensible) {
        fmt.writeUInt16LE(22, 16);
        fmt.writeUInt16LE(bits, 18);
        fmt.writeUInt16LE(isFloat ? 3 : 1, 24);
    }
    const list = Buffer.concat([Buffer.from('LIST'), Buffer.from([4, 0, 0, 0]), Buffer.from('INFO')]); // atlanması gereken bölüm
    const head = Buffer.alloc(12);
    head.write('RIFF', 0, 'latin1');
    head.writeUInt32LE(4 + list.length + 8 + fmtSize + 8 + data.length, 4);
    head.write('WAVE', 8, 'latin1');
    const fmtHead = Buffer.concat([Buffer.from('fmt '), u32(fmtSize)]);
    const dataHead = Buffer.concat([Buffer.from('data'), u32(data.length)]);
    return Buffer.concat([head, list, fmtHead, fmt, dataHead, data]);
}

function u32(n) { const b = Buffer.alloc(4); b.writeUInt32LE(n, 0); return b; }

function tmpDir() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'vxvoice-'));
}

async function decodeAll(src) {
    const parts = [];
    let rate = 0;
    for await (const { samples, sampleRate } of src.pcm()) { parts.push(samples); rate = sampleRate; }
    src.close();
    return { samples: concat(parts), sampleRate: rate };
}

// ------------------------------------------------------------------ ses hattı
for (const inRate of [44100, 22050, 96000, 48000]) {
    test(`Resampler ${inRate} Hz → 48 kHz: frekans, düzey ve uzunluk korunur`, () => {
        const rs = new Resampler(inRate);
        const input = sine(inRate, 1, 440, 1, 0.5);
        const out = concat([rs.process(input), rs.flush()]);
        assert.ok(Math.abs(out.length - 48000) <= 2, 'uzunluk ' + out.length);
        const hz = estimateHz(out, 48000);
        assert.ok(hz > 435 && hz < 445, 'frekans ' + hz);
        const r = rmsOf(out);
        const want = 0.5 / Math.SQRT2;
        assert.ok(r > want * 0.97 && r < want * 1.03, 'rms ' + r);
    });
}

test('Resampler: parça parça beslemek tek seferle aynı sonucu verir', () => {
    const input = sine(44100, 1, 1000, 0.5, 0.5);
    const a = new Resampler(44100);
    const one = concat([a.process(input), a.flush()]);
    const b = new Resampler(44100);
    const parts = [];
    for (let i = 0; i < input.length; i += 777) parts.push(b.process(input.subarray(i, i + 777)));
    parts.push(b.flush());
    const many = concat(parts);
    assert.strictEqual(many.length, one.length);
    for (let i = 0; i < one.length; i++) assert.ok(Math.abs(one[i] - many[i]) < 1e-6, 'örnek ' + i);
});

test('Resampler: 96 kHz → 48 kHz katlanma yapmaz (30 kHz ton bastırılır)', () => {
    const rs = new Resampler(96000);
    const out = concat([rs.process(sine(96000, 1, 30000, 0.5, 0.5)), rs.flush()]);
    assert.ok(rmsOf(out) < 0.01, 'rms ' + rmsOf(out));
});

test('PcmFramer: 960 örneklik çerçeveler, son yarım çerçeve sessizlikle tamamlanır', () => {
    const f = new PcmFramer();
    const frames = f.push(new Float32Array(960 * 2 + 100).fill(0.25));
    assert.strictEqual(frames.length, 2);
    assert.ok(frames.every((x) => x.length === 960));
    const last = f.flush();
    assert.strictEqual(last.length, 960);
    assert.strictEqual(last[99], 0.25);
    assert.strictEqual(last[100], 0);
    assert.strictEqual(f.flush(), null);
});

test('toInt16: ses düzeyi uygulanır ve kırpılır', () => {
    const fr = new Float32Array([0.5, -0.5, 0.9, -1, NaN]);
    assert.deepStrictEqual(Array.from(toInt16(fr, 1)), [16384, -16383, 29490, -32767, 0]);
    assert.deepStrictEqual(Array.from(toInt16(fr, 2)).slice(0, 4), [32767, -32767, 32767, -32768]);
    assert.ok(rms(toInt16(new Float32Array(960).fill(0.5))) > 0.49);
});

test('FramePacer: mutlak çizelge, gecikme birikmez, çok geride kalınca sıfırlanır', () => {
    let now = 1000;
    const p = new FramePacer(() => now);
    assert.strictEqual(p.msUntilNext(), 0);
    p.markSent();
    assert.strictEqual(p.msUntilNext(), 20);
    // zamanlayıcı 15 ms geç uyandı: sonraki çerçevenin vadesi kaymaz
    now += 35;
    assert.strictEqual(p.msUntilNext(), -15);
    p.markSent();
    assert.strictEqual(p.msUntilNext(), 5);
    now += 5;
    p.markSent();
    // 50 çerçeve sonrası: toplam süre tam 50*20 ms
    for (let i = 0; i < 47; i++) { now += p.msUntilNext(); p.markSent(); }
    assert.strictEqual(now + p.msUntilNext(), 1000 + 50 * 20);
    // makine uyudu: 1 sn geride → çizelge şimdiden başlar (patlama yok)
    now += 1000;
    assert.strictEqual(p.msUntilNext(), 0);
    p.markSent();
    assert.strictEqual(p.msUntilNext(), 20);
});

test('Opus: 96 kbps kodla/çöz, 440 Hz geri gelir', needDeps, () => {
    const { OpusFrameEncoder } = require('../lib/voice/player');
    const OpusScript = require('opusscript');
    const enc = new OpusFrameEncoder(96000);
    const dec = new OpusScript(48000, 1, OpusScript.Application.AUDIO);
    const src = sine(48000, 1, 440, 1, 0.5);
    let bytes = 0;
    const out = [];
    for (let i = 0; i < 50; i++) {
        const pkt = enc.encode(toInt16(src.subarray(i * 960, (i + 1) * 960)));
        assert.ok(pkt.length > 0 && pkt.length < 1276);
        bytes += pkt.length;
        const pcm = dec.decode(pkt);
        const s = new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.length));
        assert.strictEqual(s.length, 960);
        out.push(Float32Array.from(s, (v) => v / 32768));
    }
    enc.dispose();
    dec.delete();
    const kbps = (bytes * 8) / 1000; // 1 sn
    assert.ok(kbps > 80 && kbps < 112, 'bit hızı ' + kbps);
    const all = concat(out);
    const hz = estimateHz(all, 48000);
    assert.ok(hz > 435 && hz < 445, 'frekans ' + hz);
    assert.ok(Math.abs(rmsOf(all) - 0.5 / Math.SQRT2) < 0.03, 'rms ' + rmsOf(all));
});

// ------------------------------------------------------------------ çözücüler
test('detectKind: sihirli baytlar, Content-Type, uzantı', () => {
    assert.strictEqual(detectKind(Buffer.from('RIFF\0\0\0\0WAVEfmt '), '', ''), 'wav');
    assert.strictEqual(detectKind(Buffer.from('OggS\0\0\0\0\0\0\0\0'), '', ''), 'ogg');
    assert.strictEqual(detectKind(Buffer.from('ID3\x04\0\0\0\0\0\0\0\0', 'latin1'), '', ''), 'mp3');
    assert.strictEqual(detectKind(Buffer.from([0xff, 0xfb, 0x90, 0x44]), '', ''), 'mp3');
    assert.strictEqual(detectKind(Buffer.from([0xff, 0xf1, 0x50, 0x80]), '', ''), 'unknown'); // AAC ADTS
    assert.strictEqual(detectKind(Buffer.alloc(4), 'audio/mpeg; charset=x', ''), 'mp3');
    assert.strictEqual(detectKind(Buffer.alloc(4), '', '/a/b.ogg'), 'ogg');
    assert.strictEqual(detectKind(Buffer.alloc(4), '', 'x.m4a'), 'unknown');
});

for (const [bits, isFloat, ext] of [[8, false, false], [16, false, false], [24, false, false], [32, false, true], [32, true, false], [64, true, true]]) {
    test(`WAV ${bits} bit ${isFloat ? 'float' : 'PCM'}${ext ? ' (extensible)' : ''} parça parça çözülür`, () => {
        const pcm = sine(44100, 2, 440, 0.2, 0.5);
        const file = wav(44100, 2, bits, isFloat, pcm, ext);
        const d = new WavDecoder();
        const parts = [];
        for (let i = 0; i < file.length; i += 333) {
            const r = d.decode(file.subarray(i, i + 333));
            if (r.samplesDecoded) {
                assert.strictEqual(r.sampleRate, 44100);
                assert.strictEqual(r.channelData.length, 2);
                parts.push(r.channelData[0]);
            }
        }
        const out = concat(parts);
        assert.strictEqual(out.length, 8820);
        const tol = bits === 8 ? 0.02 : 0.0002;
        for (let i = 0; i < out.length; i += 97) assert.ok(Math.abs(out[i] - pcm[i * 2]) < tol, `örnek ${i}: ${out[i]} / ${pcm[i * 2]}`);
    });
}

test('WAV: geçersiz ve desteklenmeyen dosyalar anlaşılır hata verir', () => {
    assert.throws(() => new WavDecoder().decode(Buffer.from('RIFX\0\0\0\0WAVEabcd')), /WAV dosyası değil/);
    const adpcm = wav(8000, 1, 16, false, new Float32Array(10));
    adpcm.writeUInt16LE(2, 20 + 12); // LIST bölümünden sonra fmt: biçim kodu = 2 (ADPCM)
    assert.throws(() => new WavDecoder().decode(adpcm), /desteklenmiyor/);
});

test('openSource: WAV dosyası (assetsDir altında) 48 kHz mono PCM verir', async () => {
    const dir = tmpDir();
    try {
        fs.writeFileSync(path.join(dir, 'ton.wav'), wav(22050, 1, 16, false, sine(22050, 1, 440, 0.5, 0.5)));
        const src = await openSource('ton.wav', { mediaRoot: dir });
        assert.strictEqual(src.kind, 'wav');
        const { samples, sampleRate } = await decodeAll(src);
        assert.strictEqual(sampleRate, 22050);
        assert.strictEqual(samples.length, 11025);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('openSource: MP3 (44.1 kHz stereo, 1 kHz) çözülür', needDeps, async () => {
    const src = await openSource('sine1k-44k-stereo.mp3', { mediaRoot: FIXTURES });
    assert.strictEqual(src.kind, 'mp3');
    const { samples, sampleRate } = await decodeAll(src);
    assert.strictEqual(sampleRate, 44100);
    assert.ok(samples.length > 40000, 'örnek ' + samples.length);
    const hz = estimateHz(samples, 44100);
    assert.ok(hz > 990 && hz < 1010, 'frekans ' + hz);
});

test('openSource: Ogg Vorbis (22 kHz, 440 Hz) çözülür', needDeps, async () => {
    const src = await openSource('sine440-22k.ogg', { mediaRoot: FIXTURES });
    assert.strictEqual(src.kind, 'ogg');
    const { samples, sampleRate } = await decodeAll(src);
    assert.strictEqual(sampleRate, 22050);
    assert.ok(samples.length > 20000, 'örnek ' + samples.length);
    const hz = estimateHz(samples, 22050, 1000);
    assert.ok(hz > 430 && hz < 450, 'frekans ' + hz);
});

test('openSource: tanınmayan biçim (M4A) ffmpeg yoksa anlaşılır hata, varsa çözülür', async () => {
    const { locateFfmpeg } = require('../lib/voice/sources');
    if (!locateFfmpeg()) {
        await assert.rejects(openSource('sine500.m4a', { mediaRoot: FIXTURES }), /ffmpeg kurulu olmalı/);
        return;
    }
    const src = await openSource('sine500.m4a', { mediaRoot: FIXTURES });
    assert.strictEqual(src.kind, 'ffmpeg');
    const { samples, sampleRate } = await decodeAll(src);
    assert.strictEqual(sampleRate, 48000);
    const hz = estimateHz(samples, 48000);
    assert.ok(hz > 490 && hz < 510, 'frekans ' + hz);
});

// ------------------------------------------------------------------ güvenlik
test('Dosya kum havuzu: kök dışına çıkan yollar reddedilir', () => {
    const dir = tmpDir();
    try {
        fs.mkdirSync(path.join(dir, 'sesler'));
        fs.writeFileSync(path.join(dir, 'sesler', 'a.wav'), 'x');
        assert.strictEqual(resolveMediaPath('sesler/a.wav', dir), path.join(dir, 'sesler', 'a.wav'));
        assert.strictEqual(resolveMediaPath(path.join(dir, 'sesler', 'a.wav'), dir), path.join(dir, 'sesler', 'a.wav'));
        assert.throws(() => resolveMediaPath('../gizli.wav', dir), /kendi klasöründeki/);
        assert.throws(() => resolveMediaPath('sesler/../../x.wav', dir), /kendi klasöründeki/);
        assert.throws(() => resolveMediaPath(path.resolve(dir, '..', 'x.wav'), dir), /kendi klasöründeki/);
        assert.throws(() => resolveMediaPath(dir, dir), /kendi klasöründeki/); // kökün kendisi dosya değil
        const outside = path.join(os.tmpdir(), 'vx-disarida.wav');
        assert.throws(() => resolveMediaPath('file:///' + outside.replace(/\\/g, '/'), dir), /kendi klasöründeki/);
        // Kökün dışına bakan sembolik bağlantı (Windows'ta yetki yoksa atlanır)
        let linked = false;
        try { fs.symlinkSync(os.tmpdir(), path.join(dir, 'kacis'), 'junction'); linked = true; } catch (_) { /* */ }
        if (linked) assert.throws(() => resolveMediaPath('kacis', dir), /kendi klasöründeki/);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('openSource: kum havuzu dışı dosya ve olmayan dosya reddedilir', async () => {
    const dir = tmpDir();
    try {
        await assert.rejects(openSource('../x.wav', { mediaRoot: dir }), /kendi klasöründeki/);
        await assert.rejects(openSource('yok.wav', { mediaRoot: dir }), /Dosya bulunamadı/);
        await assert.rejects(openSource('', { mediaRoot: dir }), /kaynak/);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

function startHttp(handler) {
    return new Promise((resolve) => {
        const s = http.createServer(handler);
        s.listen(0, '127.0.0.1', () => resolve(s));
    });
}

test('Yerel ağ engeli: localhost / 127.x / 10.x / 192.168.x adresleri açılmaz', async () => {
    let hits = 0;
    const s = await startHttp((req, res) => { hits++; res.end('x'); });
    try {
        const port = s.address().port;
        for (const url of [`http://127.0.0.1:${port}/a.mp3`, `http://localhost:${port}/a.mp3`, 'http://10.1.2.3/a.mp3', 'http://192.168.1.10/a.mp3', 'http://[::1]/a.mp3']) {
            await assert.rejects(openSource(url, {}), (e) => e.code === 'VOXNUP_PRIVATE_NETWORK' && /yerel ağ/.test(e.message), url);
        }
        assert.strictEqual(hits, 0);
    } finally { s.close(); }
});

test('Yerel ağ engeli: DNS ile yerel adrese çıkan ad da engellenir (lookup kancası)', async () => {
    // localtest.me herkese açık DNS'te 127.0.0.1'e çözülür; ağ yoksa DNS hatası da kabul.
    await assert.rejects(openSource('http://localtest.me:9/a.mp3', {}), (e) => e.code === 'VOXNUP_PRIVATE_NETWORK' || /ENOTFOUND|EAI_AGAIN/.test(e.code || e.message));
});

test('HTTP akışı: yönlendirme izlenir, Icy-MetaData kapalı, WAV çözülür (yerel ağ izni açıkken)', async () => {
    const body = wav(48000, 1, 16, false, sine(48000, 1, 440, 0.3, 0.5));
    let icy = null;
    const s = await startHttp((req, res) => {
        if (req.url === '/radyo') { res.writeHead(302, { Location: '/canli.wav' }); return res.end(); }
        icy = req.headers['icy-metadata'];
        res.writeHead(200, { 'Content-Type': 'audio/wav' });
        // parça parça gönder (akış gibi)
        let i = 0;
        const t = setInterval(() => {
            if (i >= body.length) { clearInterval(t); return res.end(); }
            res.write(body.subarray(i, i + 4000));
            i += 4000;
        }, 2);
    });
    try {
        const src = await openSource(`http://127.0.0.1:${s.address().port}/radyo`, { blockPrivateNetworks: false });
        const { samples, sampleRate } = await decodeAll(src);
        assert.strictEqual(icy, '0');
        assert.strictEqual(sampleRate, 48000);
        assert.strictEqual(samples.length, 14400);
    } finally { s.close(); }
});

test('HTTP akışı: 404 anlaşılır hata verir', async () => {
    const s = await startHttp((req, res) => { res.writeHead(404); res.end(); });
    try {
        await assert.rejects(openSource(`http://127.0.0.1:${s.address().port}/x.mp3`, { blockPrivateNetworks: false }), /HTTP 404/);
    } finally { s.close(); }
});

// ------------------------------------------------------------------ sahte VoxMan ile uçtan uca
/**
 * VoxMan'ın WS protokolünü (Janus videoroom) taklit eder ve werift ile yanıtlayıcı uç olur:
 * gelen RTP paketlerini ve veri kanalı mesajlarını toplar. Yerel makinede çalışır.
 */
class FakeVoxMan {
    constructor() {
        this.requests = [];
        this.rtp = [];
        this.data = [];
        this.offerSdp = null;
        this.pcs = [];
        this.http = http.createServer();
        this.wss = new WebSocketServer({ server: this.http, handleProtocols: (protos) => (protos.has('janus-protocol') ? 'janus-protocol' : false) });
        this.wss.on('connection', (ws) => ws.on('message', (m) => this._onMessage(ws, JSON.parse(String(m))).catch((e) => { this.error = e; })));
    }

    listen() {
        return new Promise((resolve) => this.http.listen(0, '127.0.0.1', () => {
            this.url = `ws://127.0.0.1:${this.http.address().port}/janus`;
            resolve(this);
        }));
    }

    static event(tx, data, jsep) {
        const e = { janus: 'event', sender: 222, transaction: tx, plugindata: { plugin: 'janus.plugin.videoroom', data } };
        if (jsep) e.jsep = jsep;
        return e;
    }

    async _onMessage(ws, m) {
        this.requests.push(m);
        const tx = m.transaction;
        const send = (o) => ws.send(JSON.stringify(o));
        switch (m.janus) {
            case 'create': return send({ janus: 'success', transaction: tx, data: { id: 111 } });
            case 'attach': return send({ janus: 'success', transaction: tx, data: { id: 222 } });
            case 'keepalive':
            case 'trickle':
                return send({ janus: 'ack', transaction: tx });
            case 'destroy': return send({ janus: 'success', transaction: tx });
            case 'message': {
                send({ janus: 'ack', transaction: tx });
                const body = m.body || {};
                if (body.request === 'join') {
                    return send(FakeVoxMan.event(tx, { videoroom: 'joined', room: body.room, id: 999, private_id: 555, publishers: [] }));
                }
                if (body.request === 'publish') {
                    this.offerSdp = m.jsep.sdp;
                    const w = require('werift');
                    const pc = new w.RTCPeerConnection({
                        codecs: { audio: [new w.RTCRtpCodecParameters({ mimeType: 'audio/opus', clockRate: 48000, channels: 2, payloadType: 111 })], video: [] },
                        iceServers: [],
                    });
                    this.pcs.push(pc);
                    pc.onTrack.subscribe((track) => track.onReceiveRtp.subscribe((r) => {
                        this.rtp.push({ at: performance.now(), pt: r.header.payloadType, seq: r.header.sequenceNumber, ts: r.header.timestamp, payload: Buffer.from(r.payload) });
                    }));
                    pc.onDataChannel.subscribe((dc) => dc.onMessage.subscribe((d) => this.data.push(String(d))));
                    await pc.setRemoteDescription({ type: 'offer', sdp: this.offerSdp });
                    const answer = await pc.createAnswer();
                    await pc.setLocalDescription(answer);
                    return send(FakeVoxMan.event(tx, { videoroom: 'event', configured: 'ok' }, { type: 'answer', sdp: pc.localDescription.sdp }));
                }
                if (body.request === 'leave') return send(FakeVoxMan.event(tx, { videoroom: 'event', leaving: 'ok' }));
                return undefined;
            }
            default: return undefined;
        }
    }

    async close() {
        for (const pc of this.pcs) { try { await pc.close(); } catch (_) { /* */ } }
        for (const c of this.wss.clients) c.terminate();
        this.wss.close();
        await new Promise((r) => this.http.close(r));
    }
}

/** Sürücüyü sahte bir host bağlamıyla kurar; sunucu yanıtı `onJoin` ile verilir. */
function makeDriver(mediaRoot, onJoin, extraOptions) {
    const { createVoiceDriver } = require('../lib/voice/webrtc');
    const sent = [];
    const events = [];
    const logs = [];
    const waiters = [];
    let driver = null;
    let reqFn = null;
    const ctx = {
        request: (op, data) => (reqFn ? reqFn(op, data) : Promise.reject(new Error('istek yok'))),
        log: (l, t) => logs.push(l + ': ' + t),
        sendWs: (action, data) => {
            sent.push({ action, data });
            if (action === 'bot_voice_join') setImmediate(() => onJoin(driver, data));
            return true;
        },
        emit: (e) => {
            events.push(e);
            for (const w of waiters.slice()) if (w.type === e.type) { waiters.splice(waiters.indexOf(w), 1); w.resolve(e); }
        },
        mediaRoot,
        options: Object.assign({ stunServers: [] }, extraOptions || {}),
    };
    driver = createVoiceDriver(ctx);
    const waitEvent = (type, ms) => {
        const seen = events.find((e) => e.type === type && !e.__taken);
        if (seen) { seen.__taken = true; return Promise.resolve(seen); }
        return new Promise((resolve, reject) => {
            const t = setTimeout(() => reject(new Error(`'${type}' olayı gelmedi. Gelenler: ${JSON.stringify(events)} Günlük: ${logs.join(' | ')}`)), ms);
            waiters.push({ type, resolve: (e) => { clearTimeout(t); e.__taken = true; resolve(e); } });
        });
    };
    return { driver, sent, events, logs, waitEvent, setRequest: (fn) => { reqFn = fn; } };
}

const ready = (fake, room, canSpeak) => (driver) => driver.onServerMessage({
    operation: 'bot_voice_ready',
    data: {
        room_id: room, janus_room: 42, pin: room, url: fake.url, bitrate: 96000, can_speak: canSpeak, stage: false,
        display: JSON.stringify({ user: { id: 'k-bot', nickname: 'Radyo', is_bot: true } }),
    },
}, 'bot_voice_ready');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('Uçtan uca: katılır, yayınlar, 20 ms Opus RTP gönderir, konuşuyor göstergesi, çıkar', { skip: needDeps.skip, timeout: 60000 }, async () => {
    const fake = await new FakeVoxMan().listen();
    const dir = tmpDir();
    try {
        // 1 sn 440 Hz, 44.1 kHz stereo WAV (yeniden örnekleme + karıştırma da sınanır)
        fs.writeFileSync(path.join(dir, 'ton.wav'), wav(44100, 2, 16, false, sine(44100, 2, 440, 1, 0.5)));
        const { driver, sent, waitEvent } = makeDriver(dir, ready(fake, 'oda-1', true));

        assert.deepStrictEqual(driver.command('join', { roomKey: 'oda-1' }), { ok: true });
        assert.strictEqual(driver.command('state').joining, true);
        const r = await waitEvent('ready', 30000);
        assert.strictEqual(r.roomKey, 'oda-1');
        assert.strictEqual(r.canSpeak, true);
        assert.deepStrictEqual(driver.command('join', { roomKey: 'oda-1' }), { ok: true, already: true });

        // VoxMan'a tarayıcıyla aynı katılım: room, ptype, pin, display
        const join = fake.requests.find((x) => x.body && x.body.request === 'join').body;
        assert.strictEqual(join.room, 42);
        assert.strictEqual(join.ptype, 'publisher');
        assert.strictEqual(join.pin, 'oda-1');
        assert.strictEqual(JSON.parse(join.display).user.is_bot, true);
        // Teklif: yalnız gönderen Opus + veri kanalı, görüntü yok
        assert.match(fake.offerSdp, /m=audio/);
        assert.match(fake.offerSdp, /a=rtpmap:111 opus\/48000\/2/i);
        assert.match(fake.offerSdp, /a=sendonly/);
        assert.match(fake.offerSdp, /webrtc-datachannel/);
        assert.doesNotMatch(fake.offerSdp, /m=video/);
        // Sunucuya yayıncı kimliği bildirildi
        const jj = sent.find((x) => x.action === 'joined_janus_room').data;
        assert.strictEqual(jj.room_key, 'oda-1');
        assert.strictEqual(jj.janus_data.id, 999);

        assert.deepStrictEqual(driver.command('play', { source: 'ton.wav', id: 7, loop: false }), { ok: true });
        const start = await waitEvent('start', 10000);
        assert.strictEqual(start.id, 7);
        assert.strictEqual(driver.command('state').playing, true);
        const end = await waitEvent('end', 10000);
        assert.strictEqual(end.reason, 'finished');
        await sleep(300); // son paketler

        const pkts = fake.rtp;
        assert.ok(pkts.length >= 46 && pkts.length <= 52, 'paket sayısı ' + pkts.length); // 1 sn = 50 çerçeve
        for (const p of pkts) assert.strictEqual(p.pt, 111);
        for (let i = 1; i < pkts.length; i++) {
            assert.strictEqual(pkts[i].seq, (pkts[i - 1].seq + 1) & 0xffff, 'sıra ' + i);
            assert.strictEqual((pkts[i].ts - pkts[i - 1].ts) >>> 0, 960, 'zaman damgası ' + i);
        }
        // Gerçek zamanlı hız: paketler ~20 ms arayla gelir (patlama yok)
        const span = pkts[pkts.length - 1].at - pkts[0].at;
        const expected = (pkts.length - 1) * 20;
        assert.ok(span > expected * 0.85 && span < expected * 1.25, `süre ${span} ms (beklenen ~${expected})`);

        // Opus çözülür: 440 Hz geri gelir
        const OpusScript = require('opusscript');
        const dec = new OpusScript(48000, 1, OpusScript.Application.AUDIO);
        const decoded = [];
        for (const p of pkts) {
            const pcm = dec.decode(p.payload);
            const s = new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.length));
            assert.strictEqual(s.length, 960);
            decoded.push(Float32Array.from(s, (v) => v / 32768));
        }
        dec.delete();
        const hz = estimateHz(concat(decoded), 48000, 4000);
        assert.ok(hz > 430 && hz < 450, 'frekans ' + hz);

        // Konuşuyor göstergesi (veri kanalı): önce 1, sonra 0
        const sp = fake.data.map((d) => JSON.parse(d)).filter((j) => j.operation === 'updateSpeaking').map((j) => j.data.state);
        assert.ok(sp.length > 0, 'updateSpeaking yok');
        assert.strictEqual(sp[0], 1);
        assert.strictEqual(sp[sp.length - 1], 0);

        // Durum ve çıkış
        const st = driver.command('state');
        assert.strictEqual(st.connected, true);
        assert.strictEqual(st.playing, false);
        assert.deepStrictEqual(driver.command('leave'), { ok: true });
        const left = await waitEvent('left', 5000);
        assert.strictEqual(left.reason, 'leave');
        assert.ok(sent.some((x) => x.action === 'leave_room' && x.data.room_id === 'oda-1'));
        await sleep(500);
        assert.ok(fake.requests.some((x) => x.body && x.body.request === 'leave'), 'VoxMan leave yok');
        assert.deepStrictEqual(driver.command('leave'), { ok: true, wasConnected: false });
        driver.dispose();
    } finally {
        await fake.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('Bot API v1 sinyalleşmesi: voice.join → VoxMan → voice.connected; speak_updated, move_requested, disconnected, voice.leave', { skip: needDeps.skip, timeout: 60000 }, async () => {
    const fake = await new FakeVoxMan().listen();
    const dir = tmpDir();
    try {
        const reqs = [];
        const { driver, sent, waitEvent, setRequest } = makeDriver(dir, () => { throw new Error('v1 bağlantısında bot_voice_join gönderilmemeli'); });
        // host.request karşılığı
        const ctxReq = (op, data) => {
            reqs.push({ op, data });
            if (op === 'voice.join') {
                if (data.room_id === 'dolu') return Promise.reject(Object.assign(new Error('Oda dolu.'), { code: 'conflict', details: { reason: 'room_full' } }));
                return Promise.resolve({ voice_state: {}, server: { url: fake.url, room: 42, pin: data.room_id, display: JSON.stringify({ user: { id: 'k-bot', is_bot: true } }), bitrate: 64000 }, can_speak: false, stage: false });
            }
            return Promise.resolve({});
        };
        setRequest(ctxReq);

        assert.deepStrictEqual(driver.command('join', { roomKey: 'oda-1', signalling: 'v1' }), { ok: true });
        const r = await waitEvent('ready', 30000);
        assert.strictEqual(r.canSpeak, false);
        assert.ok(!sent.some((x) => x.action === 'bot_voice_join' || x.action === 'joined_janus_room'), 'eski kare yok');
        assert.deepStrictEqual(reqs.map((x) => x.op), ['voice.join', 'voice.connected']);
        assert.deepStrictEqual(reqs[1].data, { room_id: 'oda-1', publisher_id: 999, private_id: 555 });

        driver.onServerMessage({ operation: 'event', t: 'voice.speak_updated', seq: 5, d: { room_id: 'oda-1', can_speak: true, reason: 'stage' } }, '"voice.speak_updated"');
        assert.strictEqual((await waitEvent('speak', 30000)).canSpeak, true);

        driver.onServerMessage({ operation: 'event', t: 'voice.move_requested', seq: 6, d: { room_id: 'oda-2', channel_id: 'g1', reason: 'moved' } }, '"voice.move_requested"');
        assert.strictEqual((await waitEvent('moving', 5000)).roomKey, 'oda-2');
        assert.strictEqual((await waitEvent('ready', 30000)).roomKey, 'oda-2');

        driver.onServerMessage({ operation: 'event', t: 'voice.disconnected', seq: 7, d: { room_id: null, reason: 'kicked' } }, '"voice.disconnected"');
        const left = await waitEvent('left', 5000);
        assert.strictEqual(left.reason, 'kicked');
        assert.strictEqual(reqs[reqs.length - 1].op, 'voice.leave');
        assert.ok(!sent.some((x) => x.action === 'leave_room'), 'eski leave_room yok');

        assert.deepStrictEqual(driver.command('join', { roomKey: 'dolu', signalling: 'v1' }), { ok: true });
        const f = await waitEvent('failed', 5000);
        assert.strictEqual(f.reason, 'room_full');
        driver.dispose();
    } finally {
        await fake.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('Uçtan uca: duraklat/sürdür, ses düzeyi, döngü ve durdur', { skip: needDeps.skip, timeout: 60000 }, async () => {
    const fake = await new FakeVoxMan().listen();
    const dir = tmpDir();
    try {
        fs.writeFileSync(path.join(dir, 'kisa.wav'), wav(48000, 1, 16, false, sine(48000, 1, 440, 0.2, 0.5)));
        const { driver, waitEvent } = makeDriver(dir, ready(fake, 'oda-2', true));
        driver.command('join', { roomKey: 'oda-2' });
        await waitEvent('ready', 30000);
        assert.deepStrictEqual(driver.command('volume', { value: 5 }), { ok: true, volume: 2 });
        assert.strictEqual(driver.command('volume', { value: 'x' }).ok, false);
        assert.strictEqual(driver.command('pause').ok, false); // çalan yok
        driver.command('play', { source: 'kisa.wav', id: 1, loop: true, volume: 0.5 });
        await waitEvent('start', 10000);
        assert.strictEqual(driver.command('state').volume, 0.5);
        await sleep(600); // 0,2 sn'lik dosya döngüde çalmaya devam eder
        assert.strictEqual(driver.command('state').playing, true);
        assert.ok(fake.rtp.length >= 20, 'döngü paketleri ' + fake.rtp.length);
        assert.deepStrictEqual(driver.command('pause'), { ok: true });
        await sleep(100);
        const n = fake.rtp.length;
        await sleep(300);
        assert.ok(fake.rtp.length - n <= 1, 'duraklatınca paket gitmemeli');
        assert.strictEqual(driver.command('state').paused, true);
        driver.command('resume');
        await sleep(300);
        assert.ok(fake.rtp.length - n >= 10, 'sürdürünce paket gitmeli');
        driver.command('stop');
        const end = await waitEvent('end', 5000);
        assert.strictEqual(end.reason, 'stopped');
        assert.strictEqual(driver.command('state').playing, false);
        // Olmayan dosya: çalma hatayla biter
        driver.command('play', { source: 'yok.mp3', id: 2 });
        const bad = await waitEvent('end', 5000);
        assert.strictEqual(bad.reason, 'error');
        assert.match(bad.error, /bulunamadı/);
        driver.dispose();
    } finally {
        await fake.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('Sunucu katılımı reddederse "failed" olayı gelir, çalma reddedilir', { skip: needDeps.skip }, async () => {
    const { driver, waitEvent } = makeDriver(os.tmpdir(), (d) => d.onServerMessage(
        { status: 'error', action: 'bot_voice_join', message: 'Bu odaya bağlanma iznin yok.' }, '{"status":"error","action":"bot_voice_join"}'));
    driver.command('join', { roomKey: 'x' });
    const f = await waitEvent('failed', 5000);
    assert.strictEqual(f.error, 'Bu odaya bağlanma iznin yok.');
    assert.strictEqual(f.reason, 'denied');
    assert.match(driver.command('play', { source: 'a.mp3' }).error, /ses odasına bağlı değil/);
    driver.dispose();
});

test('Oda doluysa (bot_voice_failed) "failed" olayı gelir', { skip: needDeps.skip }, async () => {
    const { driver, waitEvent } = makeDriver(os.tmpdir(), (d) => d.onServerMessage(
        { operation: 'bot_voice_failed', data: { room_id: 'x', reason: 'room_full' } }, 'bot_voice_failed'));
    driver.command('join', { roomKey: 'x' });
    const f = await waitEvent('failed', 5000);
    assert.strictEqual(f.reason, 'room_full');
    driver.dispose();
});

test('Konuşma izni olmayan dinleyici: yayın kurulmaz, çalma reddedilir; izin gelince yayın başlar', { skip: needDeps.skip, timeout: 60000 }, async () => {
    const fake = await new FakeVoxMan().listen();
    try {
        const { driver, waitEvent } = makeDriver(os.tmpdir(), ready(fake, 'sahne', false));
        driver.command('join', { roomKey: 'sahne' });
        const r = await waitEvent('ready', 20000);
        assert.strictEqual(r.canSpeak, false);
        assert.strictEqual(fake.offerSdp, null);
        assert.match(driver.command('play', { source: 'a.mp3' }).error, /konuşma iznin yok/);
        // Sahneye alındı
        driver.onServerMessage({ operation: 'stage_promoted', data: { room_id: 'sahne' } }, 'stage_promoted');
        const sp = await waitEvent('speak', 30000);
        assert.strictEqual(sp.canSpeak, true);
        assert.ok(fake.offerSdp, 'yayın kurulmalı');
        // Sahneden indirildi
        driver.onServerMessage({ operation: 'stage_demoted', data: { room_id: 'sahne' } }, 'stage_demoted');
        assert.strictEqual((await waitEvent('speak', 5000)).canSpeak, false);
        // Atıldı
        driver.onServerMessage({ operation: 'kicked_from_janus', data: {} }, 'kicked_from_janus');
        assert.strictEqual((await waitEvent('left', 5000)).reason, 'kicked');
        assert.strictEqual(driver.command('state').connected, false);
        driver.dispose();
    } finally { await fake.close(); }
});

test('Taşınma (voice_moved) hedef odaya yeniden katılır; WS kopunca "disconnected"', { skip: needDeps.skip, timeout: 60000 }, async () => {
    const fake = await new FakeVoxMan().listen();
    try {
        const { driver, sent, waitEvent } = makeDriver(os.tmpdir(), (d, data) => ready(fake, data.room_id, true)(d));
        driver.command('join', { roomKey: 'a' });
        await waitEvent('ready', 30000);
        driver.onServerMessage({ operation: 'voice_moved', data: { room_id: 'b' } }, 'voice_moved');
        const mv = await waitEvent('moving', 2000);
        assert.deepStrictEqual([mv.roomKey, mv.reason], ['b', 'moved']);
        const r2 = await waitEvent('ready', 30000);
        assert.strictEqual(r2.roomKey, 'b');
        assert.strictEqual(sent.filter((x) => x.action === 'bot_voice_join').length, 2);
        driver.onDisconnected();
        const left = await waitEvent('left', 2000);
        assert.deepStrictEqual([left.roomKey, left.reason], ['b', 'disconnected']);
        driver.dispose();
    } finally { await fake.close(); }
});

test('VoxMan adresine ulaşılamazsa "failed" (voxman) ve leave_room gönderilir', { skip: needDeps.skip, timeout: 30000 }, async () => {
    const { driver, sent, waitEvent } = makeDriver(os.tmpdir(), (d) => d.onServerMessage({
        operation: 'bot_voice_ready', data: { room_id: 'z', janus_room: 1, pin: 'z', url: 'ws://127.0.0.1:1/janus', can_speak: true, display: '{}' },
    }, 'bot_voice_ready'));
    driver.command('join', { roomKey: 'z' });
    const f = await waitEvent('failed', 20000);
    assert.strictEqual(f.reason, 'voxman');
    assert.ok(sent.some((x) => x.action === 'leave_room' && x.data.room_id === 'z'));
    assert.strictEqual(driver.command('state').roomKey, null);
    driver.dispose();
});

// ------------------------------------------------------------------ kanal başına oda (voice.multi_channel)
/** v1 sürücüsü: voice.join yanıtı odanın kanalını (rooms haritası) taşır. */
function makeV1Driver(fake, rooms) {
    const reqs = [];
    const m = makeDriver(os.tmpdir(), () => { throw new Error('v1 bağlantısında bot_voice_join gönderilmemeli'); });
    m.setRequest((op, data) => {
        reqs.push({ op, data });
        if (op === 'voice.join') {
            return Promise.resolve({
                voice_state: { channel_id: rooms[data.room_id] || null, room_id: data.room_id },
                server: { url: fake.url, room: 42, pin: data.room_id, display: JSON.stringify({ user: { id: 'k-bot', is_bot: true } }), bitrate: 64000 },
                can_speak: true, stage: false,
            });
        }
        return Promise.resolve({});
    });
    return Object.assign(m, { reqs });
}
const ROOMS = { a1: 'g1', a2: 'g1', b1: 'g2', c1: 'g3' };
const roomsOf = (driver) => driver.command('list').sessions.map((s) => s.channelKey + ':' + s.roomKey);

test('Kanal başına oda: iki kanalda aynı anda bağlı, ayrı çalıcı/ses düzeyi; birinden çıkmak ötekini korur', { skip: needDeps.skip, timeout: 60000 }, async () => {
    const fake = await new FakeVoxMan().listen();
    try {
        const m = makeV1Driver(fake, ROOMS);
        const { driver, waitEvent } = m;
        // makeV1Driver'ın mediaRoot'u işletim sisteminin geçici klasörü
        fs.writeFileSync(path.join(os.tmpdir(), 'voxnup-multi-kisa.wav'), wav(48000, 1, 16, false, sine(48000, 1, 440, 0.2, 0.5)));

        assert.deepStrictEqual(driver.command('join', { roomKey: 'a1', channelKey: 'g1', signalling: 'v1', multi: true }), { ok: true });
        const r1 = await waitEvent('ready', 30000);
        assert.deepStrictEqual([r1.roomKey, r1.channelKey], ['a1', 'g1']);
        assert.deepStrictEqual(driver.command('join', { roomKey: 'b1', channelKey: 'g2', signalling: 'v1', multi: true }), { ok: true });
        const r2 = await waitEvent('ready', 30000);
        assert.deepStrictEqual([r2.roomKey, r2.channelKey], ['b1', 'g2']);
        assert.deepStrictEqual(roomsOf(driver), ['g1:a1', 'g2:b1']);
        assert.ok(!m.reqs.some((x) => x.op === 'voice.leave'), 'ikinci kanal birinciden çıkarmaz');

        // Varsayılan (seçimsiz) komut son katılınana gider; channelKey ile seçilir.
        assert.strictEqual(driver.command('state').roomKey, 'b1');
        assert.strictEqual(driver.command('state', { channelKey: 'g1' }).roomKey, 'a1');
        assert.strictEqual(driver.command('state', { roomKey: 'a1' }).channelKey, 'g1');
        assert.deepStrictEqual(driver.command('volume', { channelKey: 'g1', value: 0.3 }), { ok: true, volume: 0.3 });
        assert.strictEqual(driver.command('state', { channelKey: 'g2' }).volume, 1);

        driver.command('play', { channelKey: 'g1', source: 'voxnup-multi-kisa.wav', id: 1, loop: true });
        const st = await waitEvent('start', 10000);
        assert.deepStrictEqual([st.roomKey, st.channelKey], ['a1', 'g1']);
        assert.strictEqual(driver.command('state', { channelKey: 'g1' }).playing, true);
        assert.strictEqual(driver.command('state', { channelKey: 'g2' }).playing, false);
        assert.strictEqual(driver.command('pause', { channelKey: 'g2' }).ok, false, 'g2 çalmıyor');

        // Sunucu bir odadan atar (room_id'li): yalnız o oturum düşer.
        driver.onServerMessage({ operation: 'event', t: 'voice.disconnected', seq: 1, d: { room_id: 'b1', channel_id: 'g2', reason: 'kicked' } }, '"voice.disconnected"');
        const kicked = await waitEvent('left', 5000);
        assert.deepStrictEqual([kicked.roomKey, kicked.channelKey, kicked.reason], ['b1', 'g2', 'kicked']);
        assert.deepStrictEqual(roomsOf(driver), ['g1:a1']);
        assert.strictEqual(driver.command('state', { channelKey: 'g1' }).playing, true, 'öteki kanal çalmayı sürdürür');

        // Yeniden katıl, sonra yalnız g1'den çık.
        driver.command('join', { roomKey: 'b1', channelKey: 'g2', signalling: 'v1', multi: true });
        await waitEvent('ready', 30000);
        assert.deepStrictEqual(driver.command('leave', { channelKey: 'g1' }), { ok: true });
        const left = await waitEvent('left', 5000);
        assert.deepStrictEqual([left.roomKey, left.channelKey, left.reason], ['a1', 'g1', 'leave']);
        assert.deepStrictEqual(m.reqs.filter((x) => x.op === 'voice.leave').map((x) => x.data), [{ channel_id: 'g2' }, { channel_id: 'g1' }]);
        assert.deepStrictEqual(roomsOf(driver), ['g2:b1']);
        assert.strictEqual(driver.command('state').connected, true);

        // Alansız leave: hepsinden.
        driver.command('join', { roomKey: 'c1', channelKey: 'g3', signalling: 'v1', multi: true });
        await waitEvent('ready', 30000);
        assert.deepStrictEqual(driver.command('leave'), { ok: true });
        assert.deepStrictEqual(roomsOf(driver), []);
        driver.dispose();
    } finally {
        await fake.close();
        fs.rmSync(path.join(os.tmpdir(), 'voxnup-multi-kisa.wav'), { force: true });
    }
});

test('Kanal başına oda: aynı kanalda başka odaya katılmak oturumu taşır; kanal bilinmeden de yanıttan eşlenir', { skip: needDeps.skip, timeout: 60000 }, async () => {
    const fake = await new FakeVoxMan().listen();
    try {
        const { driver, waitEvent, reqs } = makeV1Driver(fake, ROOMS);
        driver.command('join', { roomKey: 'a1', channelKey: 'g1', signalling: 'v1', multi: true });
        await waitEvent('ready', 30000);
        driver.command('join', { roomKey: 'b1', channelKey: 'g2', signalling: 'v1', multi: true });
        await waitEvent('ready', 30000);
        // Aynı kanal (g1): a1 → a2
        driver.command('join', { roomKey: 'a2', channelKey: 'g1', signalling: 'v1', multi: true });
        const r = await waitEvent('ready', 30000);
        assert.deepStrictEqual([r.roomKey, r.channelKey], ['a2', 'g1']);
        assert.deepStrictEqual(roomsOf(driver).sort(), ['g1:a2', 'g2:b1']);
        assert.ok(!reqs.some((x) => x.op === 'voice.leave'), 'taşımada leave gitmez (sunucu taşır)');
        // Kanal bilinmeden katılım (SDK önbelleğinde yok): yanıttaki kanal g1 → a2 oturumu kapanır.
        driver.command('join', { roomKey: 'a1', signalling: 'v1', multi: true });
        await waitEvent('ready', 30000);
        assert.deepStrictEqual(roomsOf(driver).sort(), ['g1:a1', 'g2:b1']);
        // Taşınma olayı (move_requested): kanalın oturumu hedefe geçer, öteki kanal etkilenmez.
        driver.onServerMessage({ operation: 'event', t: 'voice.move_requested', seq: 2, d: { room_id: 'a2', channel_id: 'g1', reason: 'moved' } }, '"voice.move_requested"');
        const mv = await waitEvent('moving', 5000);
        assert.deepStrictEqual([mv.roomKey, mv.channelKey], ['a2', 'g1']);
        await waitEvent('ready', 30000);
        assert.deepStrictEqual(roomsOf(driver).sort(), ['g1:a2', 'g2:b1']);
        // Tek oda sunucusu (multi:false): başka kanala katılım öteki oturumları kapatır (eski davranış).
        driver.command('join', { roomKey: 'c1', channelKey: 'g3', signalling: 'v1', multi: false });
        await waitEvent('ready', 30000);
        assert.deepStrictEqual(roomsOf(driver), ['g3:c1']);
        driver.dispose();
    } finally { await fake.close(); }
});

test('Kanal başına oda: v1 kopuşunda odalar korunur, resumed ile sürer; yeni oturum (ready) hepsini kapatır', { skip: needDeps.skip, timeout: 60000 }, async () => {
    const fake = await new FakeVoxMan().listen();
    try {
        const { driver, waitEvent, events } = makeV1Driver(fake, ROOMS);
        driver.command('join', { roomKey: 'a1', channelKey: 'g1', signalling: 'v1', multi: true });
        await waitEvent('ready', 30000);
        driver.command('join', { roomKey: 'b1', channelKey: 'g2', signalling: 'v1', multi: true });
        await waitEvent('ready', 30000);
        driver.onDisconnected();
        await sleep(50);
        assert.ok(!events.some((e) => e.type === 'left'), 'kopuşta odalardan çıkılmaz');
        assert.deepStrictEqual(roomsOf(driver), ['g1:a1', 'g2:b1']);
        driver.onServerMessage({ operation: 'event', t: 'resumed', seq: 3, d: { replayed: 0 } }, '{"operation":"event","t":"resumed"}');
        assert.strictEqual(driver.command('state', { channelKey: 'g1' }).connected, true);
        assert.strictEqual(driver.command('state', { channelKey: 'g2' }).connected, true);
        // Bu kez sürdürülemedi: yeni oturum.
        driver.onDisconnected();
        driver.onServerMessage({ operation: 'event', t: 'ready', seq: 0, d: {} }, '{"operation":"event","t":"ready"}');
        const l1 = await waitEvent('left', 5000);
        const l2 = await waitEvent('left', 5000);
        assert.deepStrictEqual([l1.reason, l2.reason], ['disconnected', 'disconnected']);
        assert.deepStrictEqual([l1.channelKey, l2.channelKey].sort(), ['g1', 'g2']);
        assert.deepStrictEqual(roomsOf(driver), []);
        driver.dispose();
    } finally { await fake.close(); }
});

test('Kanal başına oda (v0): bot_voice_ready kanal taşırsa ikinci kanal birinciyi kapatmaz; room_id\'li atılma yalnız o odayı düşürür', { skip: needDeps.skip, timeout: 60000 }, async () => {
    const fake = await new FakeVoxMan().listen();
    try {
        const { driver, sent, waitEvent } = makeDriver(os.tmpdir(), (d, data) => d.onServerMessage({
            operation: 'bot_voice_ready',
            data: { room_id: data.room_id, channel_id: ROOMS[data.room_id], janus_room: 42, pin: data.room_id, url: fake.url, can_speak: true, display: '{}' },
        }, 'bot_voice_ready'));
        driver.command('join', { roomKey: 'a1' });
        assert.strictEqual((await waitEvent('ready', 30000)).channelKey, 'g1');
        driver.command('join', { roomKey: 'b1' });
        assert.strictEqual((await waitEvent('ready', 30000)).channelKey, 'g2');
        assert.deepStrictEqual(roomsOf(driver), ['g1:a1', 'g2:b1']);
        driver.onServerMessage({ operation: 'kicked_from_janus', data: { room_id: 'a1' } }, 'kicked_from_janus');
        const l = await waitEvent('left', 5000);
        assert.deepStrictEqual([l.roomKey, l.channelKey], ['a1', 'g1']);
        assert.deepStrictEqual(roomsOf(driver), ['g2:b1']);
        assert.ok(sent.some((x) => x.action === 'leave_room' && x.data.room_id === 'a1'));
        // Odasız atılma (eski sunucu): hepsi
        driver.onServerMessage({ operation: 'kicked_from_janus', data: {} }, 'kicked_from_janus');
        await waitEvent('left', 5000);
        assert.deepStrictEqual(roomsOf(driver), []);
        driver.dispose();
    } finally { await fake.close(); }
});
