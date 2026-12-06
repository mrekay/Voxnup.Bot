'use strict';
/**
 * Voxnup WS istemcisi (Bot Manager WebSocketManager.cs karşılığı).
 *  - Kopunca artan bekleme süresiyle (1 sn → 30 sn, %25'e kadar sapma) yeniden bağlanır;
 *    bağlantı 30 sn'den uzun ayakta kaldıysa bekleme sıfırlanır.
 *  - Sunucu oturumu reddederse ({"action":"invalid_user"}, 1008 kapanışı ya da 401/403 el
 *    sıkışması) önce yeniden login olur; art arda 3 başarısız login ölümcül sayılır.
 *  - Çerçeve biçimi: "__act:{"action":...,"data":...}".
 */
const { EventEmitter } = require('events');
const WebSocket = require('ws');
const { buildFrame } = require('../action-policy');

const RECONNECT_DEFAULTS = { initialDelayMs: 1000, maxDelayMs: 30000 };

class Connection extends EventEmitter {
    /**
     * @param {object} o { url, cookieHeader, userAgent, relogin: () => Promise<string|null>, reconnect }
     */
    constructor(o) {
        super();
        this.url = o.url;
        this.cookieHeader = o.cookieHeader;
        this.userAgent = o.userAgent;
        this.relogin = o.relogin;
        this.rc = Object.assign({}, RECONNECT_DEFAULTS, o.reconnect || {});
        this.ws = null;
        this.stopped = false;
        this._sleep = null;
        this._loop = null;
    }

    get isConnected() { return !!this.ws && this.ws.readyState === WebSocket.OPEN; }

    start() {
        if (this._loop) return;
        this._loop = this._run().catch((e) => this.emit('warning', 'Bağlantı döngüsü hatası: ' + e.message));
    }

    async _run() {
        let delay = this.rc.initialDelayMs;
        let failedRelogins = 0;
        while (!this.stopped) {
            const r = await this._connectOnce();
            if (this.stopped) break;
            if (r.opened) this.emit('disconnected', r.reason);
            if (r.opened && Date.now() - r.openedAt > 30000) delay = this.rc.initialDelayMs;

            if (r.needRelogin) {
                this.emit('warning', `Oturum sunucu tarafından reddedildi (${r.reason}). Yeniden login olunuyor...`);
                let cookie = null;
                try { cookie = await this.relogin(); } catch (e) { this.emit('warning', 'Yeniden login hatası: ' + e.message); }
                if (this.stopped) break;
                if (cookie) {
                    this.cookieHeader = cookie;
                    failedRelogins = 0;
                    delay = this.rc.initialDelayMs;
                    continue;
                }
                if (++failedRelogins >= 3) {
                    this.emit('fatal', 'Yeniden login 3 kez başarısız oldu. Bot token yenilenmiş ya da bot silinmiş olabilir.');
                    return;
                }
            }
            const jitter = Math.floor(Math.random() * Math.max(1, Math.floor(delay / 4)));
            this.emit('warning', `Bağlantı yok (${r.reason || 'kapandı'}). ${((delay + jitter) / 1000).toFixed(1)} sn sonra tekrar denenecek.`);
            await new Promise((resolve) => {
                const t = setTimeout(resolve, delay + jitter);
                this._sleep = () => { clearTimeout(t); resolve(); };
            });
            this._sleep = null;
            delay = Math.min(this.rc.maxDelayMs, delay * 2);
        }
    }

    _connectOnce() {
        return new Promise((resolve) => {
            let opened = false;
            let openedAt = 0;
            let sawInvalidUser = false;
            let settled = false;
            let unexpected = null;
            const finish = (r) => { if (!settled) { settled = true; this.ws = null; resolve(r); } };

            let ws;
            try {
                ws = new WebSocket(this.url, {
                    headers: { Cookie: this.cookieHeader, 'User-Agent': this.userAgent },
                    handshakeTimeout: 15000,
                    maxPayload: 16 * 1024 * 1024,
                    perMessageDeflate: false,
                });
            } catch (e) {
                return finish({ opened: false, needRelogin: false, reason: e.message });
            }
            this.ws = ws;

            // İstemci tarafı canlılık: 20 sn'de bir ping; 2 tur yanıt gelmezse bağlantı ölü sayılır.
            let alive = true;
            let pingTimer = null;

            ws.on('unexpected-response', (req, res) => {
                unexpected = res.statusCode;
                try { req.destroy(); } catch (_) { /* */ }
                finish({ opened: false, needRelogin: res.statusCode === 401 || res.statusCode === 403, reason: `HTTP ${res.statusCode}` });
            });
            ws.on('open', () => {
                opened = true;
                openedAt = Date.now();
                pingTimer = setInterval(() => {
                    if (!alive) { try { ws.terminate(); } catch (_) { /* */ } return; }
                    alive = false;
                    try { ws.ping(); } catch (_) { /* */ }
                }, 20000);
                this.emit('connected');
            });
            ws.on('pong', () => { alive = true; });
            ws.on('ping', () => { alive = true; });
            ws.on('message', (data, isBinary) => {
                alive = true;
                if (isBinary) return;
                const text = data.toString('utf8');
                if (!text.trim()) return;
                if (text.indexOf('"invalid_user"') >= 0) {
                    try {
                        const j = JSON.parse(text);
                        if (j && j.action === 'invalid_user') {
                            sawInvalidUser = true;
                            this.emit('warning', `Sunucu oturumu geçersiz saydı (${j.dev_data || ''}).`);
                            return;
                        }
                    } catch (_) { /* JSON değil */ }
                }
                this.emit('message', text);
            });
            ws.on('error', (e) => {
                if (!opened && unexpected === null) finish({ opened: false, needRelogin: false, reason: e.message });
            });
            ws.on('close', (code, reasonBuf) => {
                if (pingTimer) clearInterval(pingTimer);
                const desc = reasonBuf ? reasonBuf.toString('utf8') : '';
                finish({
                    opened, openedAt,
                    needRelogin: code === 1008 || sawInvalidUser,
                    reason: opened ? `sunucu kapattı: ${code} ${desc}`.trim() : (unexpected ? `HTTP ${unexpected}` : 'bağlanılamadı'),
                });
            });
        });
    }

    /** "__act:" çerçevesi gönderir. dataJson geçerli bir JSON değeri olmalı. */
    sendAction(action, dataJson) {
        const ws = this.ws;
        if (!ws || ws.readyState !== WebSocket.OPEN) return Promise.resolve(false);
        const frame = buildFrame(action, dataJson);
        return new Promise((resolve) => {
            ws.send(frame, (err) => resolve(!err));
        });
    }

    /** Sunucuyu çevrimdışı say: bir sonraki denemeye geç (test ve elle yeniden bağlanma için). */
    reconnectNow() {
        if (this.ws) { try { this.ws.terminate(); } catch (_) { /* */ } }
        if (this._sleep) this._sleep();
    }

    async stop() {
        this.stopped = true;
        if (this._sleep) this._sleep();
        const ws = this.ws;
        if (ws && ws.readyState === WebSocket.OPEN) {
            await new Promise((resolve) => {
                const t = setTimeout(() => { try { ws.terminate(); } catch (_) { /* */ } resolve(); }, 3000);
                ws.once('close', () => { clearTimeout(t); resolve(); });
                try { ws.close(1000, 'Bot durduruldu'); } catch (_) { clearTimeout(t); resolve(); }
            });
        } else if (ws) {
            try { ws.terminate(); } catch (_) { /* */ }
        }
        if (this._loop) {
            await Promise.race([this._loop, new Promise((r) => setTimeout(r, 5000))]);
        }
    }
}

module.exports = { Connection, RECONNECT_DEFAULTS };
