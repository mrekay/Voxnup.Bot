'use strict';
/**
 * VoxMan bağlantısı (Bot Manager JanusClient.cs + VoxManPublisher.cs karşılığı).
 *
 * VoxManClient: VoxMan'ın WebSocket sinyalleşmesi (Janus protokolü; tarayıcıdaki janus.js'in
 * yalın hali). Oturum aç → videoroom eklentisine bağlan → mesaj/trickle → olaylar. Oturum 25 sn'de
 * bir keepalive ile canlı tutulur.
 *
 * VoxManPublisher: odaya WebRTC yayıncısı olarak katılır (werift; saf JS). Tarayıcıyla aynı:
 * join (ptype publisher, pin = oda anahtarı, display = kullanıcı JSON'u) → offer (yalnız gönderen
 * Opus ses + veri kanalı) → publish → answer → ICE/DTLS → RTP. Veri kanalından istemcilerin
 * beklediği {operation:'updateSpeaking'} gider (web/mobilde "konuşuyor" halkası).
 */
const crypto = require('crypto');
const { EventEmitter } = require('events');
const WebSocket = require('ws');
const { loadWerift } = require('./deps');
const { VoiceFormat } = require('./format');

const DATA_CHANNEL_LABEL = 'JanusDataChannel'; // janus.js varsayılanı
const OPUS_PAYLOAD_TYPE = 111;
const VIDEOROOM_PLUGIN = 'janus.plugin.videoroom';

const newTx = () => crypto.randomBytes(6).toString('hex');

function withTimeout(promise, ms, message) {
    let t;
    return Promise.race([
        promise,
        new Promise((_, reject) => { t = setTimeout(() => reject(Object.assign(new Error(message), { code: 'VOXNUP_TIMEOUT' })), ms); }),
    ]).finally(() => clearTimeout(t));
}

class VoxManClient extends EventEmitter {
    constructor() {
        super();
        this.ws = null;
        this.session = 0;
        this.pending = new Map();
        this.closed = false;
        this.keepalive = null;
    }

    /** Bağlanır ve oturum açar. */
    async connect(url) {
        await withTimeout(new Promise((resolve, reject) => {
            const ws = new WebSocket(url, 'janus-protocol', { handshakeTimeout: 15000 });
            this.ws = ws;
            ws.once('open', resolve);
            ws.once('error', reject);
            ws.on('message', (data) => this._handle(String(data)));
            ws.on('close', () => this._onClosed('VoxMan bağlantıyı kapattı.'));
            ws.on('error', (e) => this._onClosed('VoxMan bağlantısı koptu: ' + e.message));
        }), 15000, 'VoxMan sunucusuna bağlanılamadı (zaman aşımı).');
        const created = await this.request({ janus: 'create' });
        this.session = created && created.data && created.data.id;
        if (!this.session) throw new Error('VoxMan oturumu açılamadı.');
        this.keepalive = setInterval(() => {
            this._send({ janus: 'keepalive', session_id: this.session, transaction: newTx() }).catch((e) => this._onClosed('keepalive: ' + e.message));
        }, 25000);
        if (this.keepalive.unref) this.keepalive.unref();
    }

    async attach(plugin) {
        const r = await this.request({ janus: 'attach', plugin, session_id: this.session });
        const id = r && r.data && r.data.id;
        if (!id) throw new Error('VoxMan eklentisine bağlanılamadı.');
        return id;
    }

    /** Eklentiye mesaj; "ack" (ya da doğrudan sonuç) gelince döner. Asıl yanıt 'plugin' olayıyla gelir. */
    message(handle, body, jsep) {
        const m = { janus: 'message', session_id: this.session, handle_id: handle, body };
        if (jsep) m.jsep = jsep;
        return this.request(m);
    }

    trickle(handle, candidate) {
        return this._send({ janus: 'trickle', session_id: this.session, handle_id: handle, transaction: newTx(), candidate });
    }

    request(msg, timeoutMs = 15000) {
        if (this.closed) return Promise.reject(new Error('VoxMan bağlantısı kapalı.'));
        const tx = newTx();
        msg.transaction = tx;
        const p = new Promise((resolve, reject) => this.pending.set(tx, { resolve, reject }));
        return withTimeout(this._send(msg).then(() => p), timeoutMs, 'VoxMan yanıt vermedi.')
            .finally(() => this.pending.delete(tx));
    }

    _send(msg) {
        return new Promise((resolve, reject) => {
            const ws = this.ws;
            if (!ws || ws.readyState !== WebSocket.OPEN) return reject(new Error('VoxMan bağlantısı kapalı.'));
            ws.send(JSON.stringify(msg), (err) => (err ? reject(err) : resolve()));
        });
    }

    _handle(text) {
        let m;
        try { m = JSON.parse(text); } catch (_) { return; }
        const kind = m.janus || '';
        const p = m.transaction ? this.pending.get(m.transaction) : null;
        switch (kind) {
            case 'ack':
                if (p) p.resolve(m); // eklenti mesajlarının ilk yanıtı
                return;
            case 'success':
                if (p) p.resolve(m);
                if (m.plugindata && m.plugindata.data) this.emit('plugin', m.plugindata.data, m.jsep || null);
                return;
            case 'error':
                if (p) p.reject(new Error('VoxMan hatası: ' + ((m.error && m.error.reason) || 'bilinmiyor')));
                return;
            case 'event':
                if (p) p.resolve(m);
                if (m.plugindata && m.plugindata.data) this.emit('plugin', m.plugindata.data, m.jsep || null);
                return;
            case 'timeout':
                this._onClosed('VoxMan oturumu zaman aşımına uğradı.');
                return;
            default:
                this.emit('core', kind, m); // webrtcup, media, hangup, slowlink, detached
        }
    }

    _onClosed(reason) {
        if (this.closed) return;
        this.closed = true;
        if (this.keepalive) clearInterval(this.keepalive);
        for (const p of this.pending.values()) p.reject(new Error(reason));
        this.pending.clear();
        this.emit('closed', reason);
    }

    async dispose() {
        const wasOpen = !this.closed;
        this.closed = true;
        if (this.keepalive) clearInterval(this.keepalive);
        const ws = this.ws;
        if (ws && wasOpen && ws.readyState === WebSocket.OPEN && this.session) {
            try { await withTimeout(this._send({ janus: 'destroy', session_id: this.session, transaction: newTx() }), 2000, 'destroy'); } catch (_) { /* */ }
        }
        for (const p of this.pending.values()) p.reject(new Error('VoxMan bağlantısı kapatıldı.'));
        this.pending.clear();
        if (ws) { try { ws.close(1000, 'bye'); } catch (_) { try { ws.terminate(); } catch (__) { /* */ } } }
    }
}

/** Janus trickle biçimi: {candidate:"candidate:...", sdpMid, sdpMLineIndex}. */
function candidateJson(c) {
    let line = String((c && c.candidate) || '').trim();
    if (line && !line.startsWith('candidate:')) line = 'candidate:' + line;
    return { candidate: line, sdpMid: c && c.sdpMid != null ? String(c.sdpMid) : '0', sdpMLineIndex: (c && c.sdpMLineIndex) || 0 };
}

/** Opus'lu, yalnız gönderen ses izi ve veri kanalı olan bağlantı (testlerde de kullanılır). */
function createPeerConnection(stunUrls) {
    const w = loadWerift();
    const opus = new w.RTCRtpCodecParameters({
        mimeType: 'audio/opus',
        clockRate: VoiceFormat.sampleRate,
        channels: 2,
        payloadType: OPUS_PAYLOAD_TYPE,
        parameters: 'minptime=10;useinbandfec=1;stereo=0;sprop-stereo=0',
    });
    const pc = new w.RTCPeerConnection({
        codecs: { audio: [opus], video: [] },
        iceServers: (stunUrls || []).map((u) => ({ urls: u })),
        bundlePolicy: 'max-bundle',
    });
    const track = new w.MediaStreamTrack({ kind: 'audio' });
    const transceiver = pc.addTransceiver(track, { direction: 'sendonly' });
    const dc = pc.createDataChannel(DATA_CHANNEL_LABEL);
    return { pc, track, transceiver, dc };
}

class VoxManPublisher extends EventEmitter {
    constructor(log) {
        super();
        this.log = log || (() => {});
        this.client = null;
        this.handle = 0;
        this.pc = null;
        this.track = null;
        this.dc = null;
        this.joinData = null;
        this.publishing = false;
        this.closed = false;
        this.waiters = { joined: null, answer: null };
        this.seq = Math.floor(Math.random() * 0xffff);
        this.ts = Math.floor(Math.random() * 0xffffffff);
        this.packetsSent = 0;
        this.bytesSent = 0;
    }

    /** VoxMan'a bağlanır ve odaya yayıncı olarak katılır. Dönüş: joined olayı (id, private_id...). */
    async join(url, room, pin, display) {
        const c = new VoxManClient();
        this.client = c;
        c.on('plugin', (data, jsep) => this._onPlugin(data, jsep));
        c.on('core', (kind, m) => this._onCore(kind, m));
        c.on('closed', (reason) => this._lost(reason));
        await c.connect(url);
        this.handle = await c.attach(VIDEOROOM_PLUGIN);
        const joined = this._wait('joined', 15000, "VoxMan odasına katılınamadı (zaman aşımı).");
        await c.message(this.handle, { request: 'join', room, ptype: 'publisher', display, pin });
        this.joinData = await joined;
        return this.joinData;
    }

    /** Ses (Opus) + veri kanalı yayınını başlatır ve medya bağlantısı kurulana dek bekler. */
    async publish(stunUrls) {
        if (!this.client) throw new Error('Önce odaya katılınmalı.');
        const { pc, track, dc } = createPeerConnection(stunUrls);
        this.pc = pc;
        this.track = track;
        this.dc = dc;

        const connected = new Promise((resolve, reject) => {
            pc.connectionStateChange.subscribe((state) => {
                this.log('trace', 'VoxMan bağlantı durumu: ' + state);
                if (state === 'connected') resolve();
                else if (state === 'failed' || state === 'closed') {
                    reject(new Error('VoxMan medya bağlantısı kurulamadı (UDP engelli olabilir).'));
                    if (this.publishing) this._lost(`VoxMan medya bağlantısı koptu (${state}).`);
                }
            });
        });
        connected.catch(() => {});
        pc.onIceCandidate.subscribe((cand) => {
            if (!this.client || this.closed) return;
            const c = cand ? candidateJson(cand.toJSON ? cand.toJSON() : cand) : { completed: true };
            this.client.trickle(this.handle, c).catch((e) => this.log('trace', 'trickle: ' + e.message));
        });

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        const answer = this._wait('answer', 15000, 'VoxMan yayın yanıtı gelmedi.');
        // werift adayları toplayıp SDP'ye koyar; yine de trickle "completed" gönderilir.
        await this.client.message(this.handle, { request: 'publish' },
            { type: 'offer', sdp: pc.localDescription.sdp });
        const jsep = await answer;
        await pc.setRemoteDescription({ type: 'answer', sdp: jsep.sdp });
        this.client.trickle(this.handle, { completed: true }).catch(() => {});
        await withTimeout(connected, 20000, 'VoxMan medya bağlantısı kurulamadı (UDP engelli olabilir).');
        // Veri kanalı (SCTP) DTLS'ten biraz sonra açılır; "konuşuyor" bildirimi kaybolmasın diye
        // kısa süre beklenir. Açılmazsa ses yine gider, yalnız gösterge çalışmaz.
        for (let i = 0; i < 100 && dc.readyState !== 'open' && !this.closed; i++) await new Promise((r) => setTimeout(r, 50));
        if (dc.readyState !== 'open') this.log('warn', 'VoxMan veri kanalı açılmadı: konuşuyor göstergesi görünmeyebilir.');
        this.publishing = true;
    }

    /** Tek Opus paketi (20 ms) gönderir. */
    sendOpus(packet) {
        if (!this.publishing || !this.track) return;
        const w = loadWerift();
        const header = new w.RtpHeader({
            payloadType: OPUS_PAYLOAD_TYPE,
            sequenceNumber: this.seq,
            timestamp: this.ts >>> 0,
            marker: this.packetsSent === 0,
        });
        this.seq = (this.seq + 1) & 0xffff;
        this.ts = (this.ts + VoiceFormat.frameSamples) >>> 0;
        this.packetsSent++;
        this.bytesSent += packet.length;
        try { this.track.writeRtp(new w.RtpPacket(header, packet)); } catch (e) { this.log('trace', 'rtp: ' + e.message); }
    }

    /** İstemcilerin "konuşuyor" göstergesi (veri kanalı; web/mobil updateSpeaking'i dinler). */
    setSpeaking(on) { this.sendData('updateSpeaking', { state: on ? 1 : 0 }); }

    sendData(operation, data) {
        const dc = this.dc;
        if (!dc || dc.readyState !== 'open') return;
        try { dc.send(JSON.stringify({ operation, data })); } catch (e) { this.log('trace', 'veri kanalı: ' + e.message); }
    }

    _wait(name, ms, message) {
        const p = new Promise((resolve, reject) => { this.waiters[name] = { resolve, reject }; });
        return withTimeout(p, ms, message).finally(() => { this.waiters[name] = null; });
    }

    _settle(name, ok, value) {
        const w = this.waiters[name];
        if (!w) return;
        this.waiters[name] = null;
        ok ? w.resolve(value) : w.reject(value);
    }

    _onPlugin(data, jsep) {
        if (data.error) {
            const e = new Error('VoxMan: ' + data.error);
            this._settle('joined', false, e);
            this._settle('answer', false, e);
            return;
        }
        if (data.videoroom === 'joined') this._settle('joined', true, data);
        if (jsep && jsep.type === 'answer') this._settle('answer', true, jsep);
        // Sunucu bizi attı (kick) ya da oda kapandı.
        if (data.videoroom === 'event' && (data.leaving === 'ok' || data.kicked !== undefined)) this._lost('VoxMan odasından çıkarıldı.');
        if (data.videoroom === 'destroyed') this._lost('VoxMan odası kapandı.');
    }

    _onCore(kind, m) {
        if (kind === 'hangup') this._lost('VoxMan yayını kapattı: ' + (m.reason || ''));
        else if (kind === 'detached') this._lost('VoxMan bağlantısı ayrıldı.');
        else if (kind === 'webrtcup') this.log('trace', 'VoxMan: webrtcup');
        else if (kind === 'media') this.log('trace', `VoxMan: media ${m.type} ${m.receiving ? 'alıyor' : 'almıyor'}`);
    }

    _lost(reason) {
        if (this.closed) return;
        this.closed = true;
        this.publishing = false;
        const e = new Error(reason);
        this._settle('joined', false, e);
        this._settle('answer', false, e);
        this.emit('lost', reason);
    }

    async dispose() {
        this.closed = true;
        this.publishing = false;
        const c = this.client;
        this.client = null;
        if (c) {
            if (this.handle && !c.closed) {
                try { await c.request({ janus: 'message', session_id: c.session, handle_id: this.handle, body: { request: 'leave' } }, 3000); } catch (_) { /* */ }
            }
            await c.dispose();
        }
        const pc = this.pc;
        this.pc = null;
        this.track = null;
        this.dc = null;
        if (pc) { try { await pc.close(); } catch (_) { /* */ } }
    }
}

module.exports = { VoxManClient, VoxManPublisher, createPeerConnection, candidateJson, DATA_CHANNEL_LABEL, OPUS_PAYLOAD_TYPE };
