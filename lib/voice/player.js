'use strict';
/**
 * Bir kaynağı çalar (Bot Manager Core/Voice/VoicePlayer.cs karşılığı).
 *
 * Çözücü döngüsü kaynağı okuyup 48 kHz mono'ya çevirir, 20 ms'lik çerçeveleri sınırlı bir
 * kuyruğa koyar (~1 sn tampon; kuyruk doluyken okuma bekler: dosya/radyo gerçek zamanlı
 * hızda okunur). Gönderici her 20 ms'de bir çerçeveyi ses düzeyiyle çarpıp Opus'a kodlar ve
 * gönderir; zamanlama mutlak çizelgeyle (FramePacer) yapılır, setInterval kayması olmaz.
 * Ağ takılırsa (kuyruk boş) çerçeve gönderilmez, çizelge kaynak geri gelince yeniden başlar.
 */
const { VoiceFormat, Resampler, PcmFramer, FramePacer, toInt16, rms, clampVolume } = require('./format');
const { loadOpus } = require('./deps');

const SPEAKING_RMS = 0.01;          // ~-40 dBFS
const SPEAKING_HANG_FRAMES = 60;    // 1,2 sn: web istemcisinin ses kapısıyla aynı
const SPEAKING_REPEAT_FRAMES = 100; // 2 sn'de bir durumu yinele (sonradan katılanlar görsün)
const ACTIVITY_MS = 30000;          // voice_activity: çalarken AFK sayılmasın
const QUEUE_FRAMES = 50;            // ~1 sn tampon

// Opus CTL kodları (opus_defines.h)
const OPUS_SET_BITRATE = 4002;
const OPUS_SET_COMPLEXITY = 4010;
const OPUS_SET_INBAND_FEC = 4012;
const OPUS_SET_PACKET_LOSS_PERC = 4014;
const OPUS_SET_SIGNAL = 4024;
const OPUS_SIGNAL_MUSIC = 3002;

/**
 * 20 ms'lik 48 kHz mono 16 bit çerçeveleri Opus paketine çevirir (opusscript: libopus'un
 * WASM derlemesi). Web istemcisinin yayın ayarları: mono, 96 kbps, FEC açık, DTX kapalı.
 */
class OpusFrameEncoder {
    constructor(bitrate = VoiceFormat.defaultBitrate) {
        const OpusScript = loadOpus();
        this.enc = new OpusScript(VoiceFormat.sampleRate, 1, OpusScript.Application.AUDIO);
        this.bitrate = Math.min(510000, Math.max(6000, Math.round(Number(bitrate) || VoiceFormat.defaultBitrate)));
        this.enc.encoderCTL(OPUS_SET_BITRATE, this.bitrate);
        for (const [ctl, v] of [[OPUS_SET_COMPLEXITY, 8], [OPUS_SET_INBAND_FEC, 1], [OPUS_SET_PACKET_LOSS_PERC, 5], [OPUS_SET_SIGNAL, OPUS_SIGNAL_MUSIC]]) {
            try { this.enc.encoderCTL(ctl, v); } catch (_) { /* ayar desteklenmiyorsa varsayılan kalır */ }
        }
    }

    /** @param {Int16Array} frame 960 örnek @returns {Buffer} Opus paketi */
    encode(frame) {
        if (frame.length !== VoiceFormat.frameSamples) throw new Error('Çerçeve 960 örnek olmalı.');
        return this.enc.encode(Buffer.from(frame.buffer, frame.byteOffset, frame.byteLength), VoiceFormat.frameSamples);
    }

    dispose() {
        try { this.enc.delete(); } catch (_) { /* */ }
    }
}

class VoicePlayer {
    /**
     * @param {object} o
     *   open(signal) → Promise<source>   (sources.openSource sonucu: { pcm(), close() })
     *   sendOpus(Buffer, frameIndex)     tek paket (20 ms)
     *   setSpeaking(bool)                konuşuyor göstergesi
     *   activity()                       30 sn'de bir (voice_activity)
     *   bitrate, volume, loop
     *   now()                            test için saat (ms)
     */
    constructor(o) {
        this.o = o;
        this.loop = !!o.loop;
        this._volume = clampVolume(o.volume === undefined ? 1 : o.volume);
        this.paused = false;
        this.framesSent = 0;
        this.queue = [];
        this.decodeDone = false;
        this.decodeError = null;
        this.finished = false;
        this.abort = new AbortController();
        this.spaceWaiters = [];
        this.timer = null;
        this.source = null;
        this.onStarted = null;
        this.onEnded = null;
    }

    get volume() { return this._volume; }
    set volume(v) { this._volume = clampVolume(v); }

    start() {
        this.encoder = new OpusFrameEncoder(this.o.bitrate);
        this.pacer = new FramePacer(this.o.now);
        this.speaking = false;
        this.quiet = 0;
        this.sinceRepeat = 0;
        this.lastActivity = this.pacer.now();
        this.starved = true;
        this._decodeLoop();
        this._schedule(0);
    }

    stop() { this._finish('stopped', null); }

    // ------------------------------------------------------------------ çözücü
    async _decodeLoop() {
        const signal = this.abort.signal;
        let first = true;
        try {
            do {
                const src = await this.o.open(signal);
                if (signal.aborted) { src.close(); break; }
                this.source = src;
                if (first) {
                    first = false;
                    if (this.onStarted) this.onStarted();
                }
                let rs = null;
                const framer = new PcmFramer();
                try {
                    for await (const { samples, sampleRate } of src.pcm()) {
                        if (signal.aborted) break;
                        if (!rs || rs.inRate !== sampleRate) {
                            if (rs) this._enqueue(framer.push(rs.flush()));
                            rs = new Resampler(sampleRate);
                        }
                        this._enqueue(framer.push(rs.process(samples)));
                        while (this.queue.length >= QUEUE_FRAMES && !signal.aborted) await this._waitSpace();
                    }
                    if (!signal.aborted) {
                        if (rs) this._enqueue(framer.push(rs.flush()));
                        const last = framer.flush();
                        if (last) this._enqueue([last]);
                    }
                } finally {
                    src.close();
                    this.source = null;
                }
            } while (this.loop && !signal.aborted);
        } catch (e) {
            if (!signal.aborted) this.decodeError = (e && e.message) || String(e);
        } finally {
            this.decodeDone = true;
        }
    }

    _enqueue(frames) {
        for (const f of frames) this.queue.push(f);
    }

    _waitSpace() {
        return new Promise((resolve) => this.spaceWaiters.push(resolve));
    }

    _releaseSpace() {
        if (!this.spaceWaiters.length || this.queue.length >= QUEUE_FRAMES) return;
        const w = this.spaceWaiters;
        this.spaceWaiters = [];
        for (const r of w) r();
    }

    // ------------------------------------------------------------------ gönderici
    _schedule(ms) {
        if (this.finished) return;
        // Zamanlayıcı geç uyanabilir; 1 ms erken kalkıp vadesi gelen çerçeveleri göndeririz.
        this.timer = setTimeout(() => this._tick(), Math.max(0, Math.floor(ms)));
    }

    _tick() {
        this.timer = null;
        if (this.finished) return;
        try {
            if (this.paused) {
                if (this.speaking) { this.speaking = false; this._speaking(false); }
                this.starved = true; // devam edince çizelge yeniden başlar (patlama olmaz)
                return this._schedule(VoiceFormat.frameMs);
            }
            let burst = 0;
            while (!this.finished) {
                if (!this.queue.length) {
                    if (this.decodeDone) {
                        if (this.speaking) { this.speaking = false; this._speaking(false); }
                        return this._finish(this.decodeError ? 'error' : 'finished', this.decodeError);
                    }
                    this.starved = true;
                    return this._schedule(5);
                }
                if (this.starved) {
                    this.starved = false;
                    this.pacer.reset();
                }
                const wait = this.pacer.msUntilNext();
                if (wait > 0) return this._schedule(wait > 2 ? wait - 1 : wait);
                if (burst++ >= 10) return this._schedule(0); // olay döngüsünü tıkama
                this._sendOne();
            }
        } catch (e) {
            this.decodeError = this.decodeError || (e && e.message) || String(e);
            this._finish('error', this.decodeError);
        }
    }

    _sendOne() {
        const frame = this.queue.shift();
        this._releaseSpace();
        const pcm = toInt16(frame, this._volume);
        const packet = this.encoder.encode(pcm);
        this.o.sendOpus(packet, this.framesSent);
        this.pacer.markSent();
        this.framesSent++;

        const loud = rms(pcm) > SPEAKING_RMS;
        this.quiet = loud ? 0 : this.quiet + 1;
        if (loud && !this.speaking) { this.speaking = true; this.sinceRepeat = 0; this._speaking(true); }
        else if (this.speaking && this.quiet >= SPEAKING_HANG_FRAMES) { this.speaking = false; this._speaking(false); }
        else if (this.speaking && ++this.sinceRepeat >= SPEAKING_REPEAT_FRAMES) { this.sinceRepeat = 0; this._speaking(true); }

        const now = this.pacer.now();
        if (this.o.activity && now - this.lastActivity > ACTIVITY_MS) {
            this.lastActivity = now;
            try { this.o.activity(); } catch (_) { /* */ }
        }
    }

    _speaking(on) {
        try { if (this.o.setSpeaking) this.o.setSpeaking(on); } catch (_) { /* */ }
    }

    _finish(reason, error) {
        if (this.finished) return;
        this.finished = true;
        if (this.timer) clearTimeout(this.timer);
        this.timer = null;
        this.abort.abort();
        if (this.speaking) { this.speaking = false; this._speaking(false); }
        if (this.source) { try { this.source.close(); } catch (_) { /* */ } }
        const w = this.spaceWaiters;
        this.spaceWaiters = [];
        for (const r of w) r();
        this.queue = [];
        if (this.encoder) this.encoder.dispose();
        if (this.onEnded) this.onEnded(reason, error || null);
    }
}

module.exports = { VoicePlayer, OpusFrameEncoder, SPEAKING_RMS, QUEUE_FRAMES };
