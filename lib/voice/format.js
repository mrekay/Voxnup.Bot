'use strict';
/**
 * Bot sesinin bağımlılıksız parçaları (Bot Manager Core/Voice/AudioPipeline.cs karşılığı):
 * ses biçimi sabitleri, 48 kHz mono'ya yeniden örnekleme, 20 ms'lik çerçeveleme ve
 * kaymasız çerçeve saati.
 */

const VoiceFormat = Object.freeze({
    sampleRate: 48000,
    channels: 1,
    frameMs: 20,
    /** Bir çerçevedeki örnek sayısı (48000 * 0.020 = 960). RTP zaman damgası da bu kadar ilerler. */
    frameSamples: 960,
    /** Platformun ses bit hızı (web istemcisiyle aynı). Sunucu bot_voice_ready'de başka değer verebilir. */
    defaultBitrate: 96000,
});

/** Planar kanallardan (Float32Array[]) mono karışım. */
function mixToMono(channelData, length) {
    const chans = channelData.length;
    const n = length === undefined ? (chans ? channelData[0].length : 0) : length;
    if (chans === 1) return channelData[0].length === n ? channelData[0] : channelData[0].subarray(0, n);
    const out = new Float32Array(n);
    if (!chans) return out;
    for (let c = 0; c < chans; c++) {
        const ch = channelData[c];
        for (let i = 0; i < n; i++) out[i] += ch[i];
    }
    const k = 1 / chans;
    for (let i = 0; i < n; i++) out[i] *= k;
    return out;
}

/** Aralıklı (interleaved) örneklerden mono karışım. */
function interleavedToMono(samples, channels) {
    if (channels === 1) return samples;
    const frames = Math.floor(samples.length / channels);
    const out = new Float32Array(frames);
    const k = 1 / channels;
    for (let f = 0, b = 0; f < frames; f++, b += channels) {
        let s = 0;
        for (let c = 0; c < channels; c++) s += samples[b + c];
        out[f] = s * k;
    }
    return out;
}

/**
 * Mono float PCM'i herhangi bir hızdan 48 kHz'e çevirir. Pencereli sinc (Lanczos, a=8);
 * aşağı örneklemede kesim frekansı hedefin Nyquist'ine çekilir (katlanma olmaz). Çekirdek
 * ağırlıkları 512 alt konum için önceden hesaplanır (her örnekte sin çağrılmaz). Akış hâlinde
 * çalışır: parça parça beslenir, parça sınırları sonucu değiştirmez.
 */
class Resampler {
    constructor(inRate, outRate = VoiceFormat.sampleRate) {
        if (!(inRate > 0)) throw new RangeError('Geçersiz örnekleme hızı: ' + inRate);
        this.inRate = inRate;
        this.outRate = outRate;
        this.passthrough = inRate === outRate;
        if (this.passthrough) return;
        const A = 8;
        const cutoff = Math.min(1, outRate / inRate);
        const half = Math.ceil(A / cutoff);
        this.half = half;
        this.taps = 2 * half;
        this.phases = 512;
        // Tablo: phase p (frac = p/phases) için k = -half+1..half ağırlıkları, toplamı 1'e normalize.
        this.table = new Float32Array((this.phases + 1) * this.taps);
        for (let p = 0; p <= this.phases; p++) {
            const frac = p / this.phases;
            let sum = 0;
            const base = p * this.taps;
            for (let j = 0; j < this.taps; j++) {
                const k = j - half + 1;
                const x = (k - frac) * cutoff;
                let w;
                if (Math.abs(x) < 1e-9) w = 1;
                else if (Math.abs(x) >= A) w = 0;
                else { const px = Math.PI * x; w = A * Math.sin(px) * Math.sin(px / A) / (px * px); }
                this.table[base + j] = w;
                sum += w;
            }
            if (sum !== 0) for (let j = 0; j < this.taps; j++) this.table[base + j] /= sum;
        }
        this.hist = new Float32Array(8192);
        this.histLen = half; // başta half sıfır örnek: ilk çıkış ilk girişe denk gelir
        this.base = 0;       // hist[0]'ın mutlak giriş indeksi
        this.n = 0;          // üretilen çıkış sayısı (konum bundan hesaplanır: hata birikmez)
    }

    _append(samples) {
        const need = this.histLen + samples.length;
        if (need > this.hist.length) {
            const next = new Float32Array(Math.max(need, this.hist.length * 2));
            next.set(this.hist.subarray(0, this.histLen));
            this.hist = next;
        }
        this.hist.set(samples, this.histLen);
        this.histLen += samples.length;
    }

    _pos() { return this.half + (this.n * this.inRate) / this.outRate; }

    _drain(limitAbs) {
        const out = [];
        const { half, taps, phases, table, hist } = this;
        while (true) {
            const p = this._pos();
            const rel = p - this.base;
            if (rel + half >= this.histLen || p >= limitAbs) break;
            const center = Math.floor(rel);
            const phase = Math.round((rel - center) * phases);
            const tb = phase * taps;
            let s = 0;
            const start = center - half + 1;
            for (let j = 0; j < taps; j++) {
                const idx = start + j;
                if (idx >= 0) s += hist[idx] * table[tb + j];
            }
            out.push(s);
            this.n++;
        }
        // Kullanılmış geçmişi at (solda half örnek kalsın).
        const drop = Math.floor(this._pos() - this.base) - half;
        if (drop > 4096) {
            this.hist.copyWithin(0, drop, this.histLen);
            this.histLen -= drop;
            this.base += drop;
        }
        return Float32Array.from(out);
    }

    /** Mono girişi işler; üretilen 48 kHz örnekleri döner. */
    process(mono) {
        if (this.passthrough) return mono;
        this._append(mono);
        return this._drain(Infinity);
    }

    /** Akış bitti: kalan örnekler sıfırla tamamlanıp boşaltılır. */
    flush() {
        if (this.passthrough) return new Float32Array(0);
        const real = this.base + this.histLen;
        this._append(new Float32Array(this.half + 1));
        return this._drain(real);
    }
}

/** 48 kHz mono örnekleri 20 ms'lik (960) Float32Array çerçevelere böler. */
class PcmFramer {
    constructor() {
        this.buf = new Float32Array(VoiceFormat.frameSamples);
        this.len = 0;
    }

    /** Örnekleri ekler; tamamlanan çerçeveleri döner. */
    push(samples) {
        const frames = [];
        let i = 0;
        const F = VoiceFormat.frameSamples;
        while (i < samples.length) {
            const take = Math.min(F - this.len, samples.length - i);
            this.buf.set(samples.subarray(i, i + take), this.len);
            this.len += take;
            i += take;
            if (this.len === F) {
                frames.push(this.buf);
                this.buf = new Float32Array(F);
                this.len = 0;
            }
        }
        return frames;
    }

    /** Kalan yarım çerçeve (sessizlikle tamamlanır) ya da null. */
    flush() {
        if (!this.len) return null;
        const f = this.buf;
        this.buf = new Float32Array(VoiceFormat.frameSamples);
        this.len = 0;
        return f;
    }

    get pending() { return this.len; }
}

/** Float çerçeveyi ses düzeyiyle çarpıp 16 bit'e çevirir (kırparak). */
function toInt16(frame, gain = 1) {
    const out = new Int16Array(frame.length);
    for (let i = 0; i < frame.length; i++) {
        let v = frame[i] * gain * 32767;
        if (!(v === v)) v = 0; // NaN
        out[i] = v > 32767 ? 32767 : v < -32768 ? -32768 : Math.round(v);
    }
    return out;
}

/** Çerçevenin RMS düzeyi (0..1). Konuşuyor göstergesi bunu eşikle karşılaştırır. */
function rms(frame) {
    let sum = 0;
    for (let i = 0; i < frame.length; i++) { const d = frame[i] / 32768; sum += d * d; }
    return Math.sqrt(sum / frame.length);
}

function clampVolume(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return 1;
    return Math.min(2, Math.max(0, n));
}

/**
 * 20 ms'lik çerçeve saati. Çerçeveler mutlak bir çizelgeye göre gönderilir (start + n*20ms):
 * zamanlayıcı gecikmeleri (Windows'ta ~15 ms çözünürlük) kayma biriktirmez; geç uyanınca
 * vadesi gelen çerçeveler hemen gönderilir. Çok gerideyse (makine uyudu, GC) çizelge sıfırlanır,
 * kaçan süre patlama hâlinde gönderilmez.
 */
class FramePacer {
    constructor(nowMs) {
        this.now = nowMs || (() => performance.now());
        this.maxLagMs = 200;
        this.reset();
    }

    reset() {
        this.startMs = this.now();
        this.sent = 0;
    }

    /** Sıradaki çerçeveye kalan süre (ms). 0 ya da eksi: şimdi gönder. */
    msUntilNext() {
        const due = this.startMs + this.sent * VoiceFormat.frameMs;
        const now = this.now();
        if (now - due > this.maxLagMs) {
            this.startMs = now;
            this.sent = 0;
            return 0;
        }
        return due - now;
    }

    markSent() { this.sent++; }
}

module.exports = { VoiceFormat, Resampler, PcmFramer, FramePacer, mixToMono, interleavedToMono, toInt16, rms, clampVolume };
