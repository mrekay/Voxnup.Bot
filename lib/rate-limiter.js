'use strict';
/**
 * Giden işlemler için kayan pencere sınırlayıcı (Bot Manager RateLimiter.cs ile aynı davranış).
 *  - Tüm giden işlemler TEK sıralı kuyruktan geçer (mesajın ardından gelen işlem onu geçmez).
 *  - Sınıra yalnız `counts` işaretli işlemler (msg_send, interaction_respond) sayılır.
 *  - Sınırı aşan mesaj atılmaz, sıraya alınır; sıra `maxQueue`'yu aşarsa yeni mesaj reddedilir
 *    (enqueue false döner) ve bir kez uyarı verilir.
 * Sunucu ayrıca bağlantı başına jeton kovası uygular (15 anlık, ~2.5 mesaj/sn).
 */
const RATE_LIMIT_DEFAULTS = { messagesPerWindow: 5, windowSeconds: 5, maxQueuedMessages: 50 };

class RateLimiter {
    /**
     * @param {{messagesPerWindow?:number, windowSeconds?:number, maxQueuedMessages?:number}} [opts]
     * @param {(msg:string)=>void} [warn]
     */
    constructor(opts, warn) {
        const o = Object.assign({}, RATE_LIMIT_DEFAULTS, opts || {});
        this.perWindow = Math.max(1, o.messagesPerWindow | 0);
        this.windowMs = Math.max(0.01, Number(o.windowSeconds) || 5) * 1000;
        this.maxQueue = Math.max(1, o.maxQueuedMessages | 0);
        this.warn = warn || (() => { });
        this._sent = [];
        this._queue = [];
        this._pumping = false;
        this._warnedFull = false;
        this._disposed = false;
        this._timer = null;
        this._idle = [];
    }

    get pending() { return this._queue.length; }

    /**
     * @param {() => any} send  gönderim fonksiyonu (Promise dönebilir)
     * @param {boolean} [counts=true] sınıra sayılır mı
     * @returns {boolean} sıraya alındıysa true
     */
    enqueue(send, counts = true) {
        if (this._disposed) return false;
        if (counts && this._queue.length >= this.maxQueue) {
            if (!this._warnedFull) {
                this.warn(`Mesaj sırası dolu (${this.maxQueue}); fazla mesajlar atılıyor. Bot döngüye girmiş olabilir.`);
                this._warnedFull = true;
            }
            return false;
        }
        if (counts) this._warnedFull = false;
        this._queue.push({ send, counts });
        this._pump();
        return true;
    }

    /** Sıra boşalınca (ya da en çok timeoutMs sonra) çözülür. */
    drain(timeoutMs = 2000) {
        if (!this._queue.length && !this._pumping) return Promise.resolve(true);
        return new Promise((resolve) => {
            const t = setTimeout(() => { this._idle = this._idle.filter((f) => f !== done); resolve(false); }, timeoutMs);
            const done = () => { clearTimeout(t); resolve(true); };
            this._idle.push(done);
        });
    }

    async _pump() {
        if (this._pumping) return;
        this._pumping = true;
        try {
            while (this._queue.length && !this._disposed) {
                const item = this._queue[0];
                if (item.counts) {
                    const now = Date.now();
                    while (this._sent.length && now - this._sent[0] >= this.windowMs) this._sent.shift();
                    if (this._sent.length >= this.perWindow) {
                        const wait = this.windowMs - (now - this._sent[0]);
                        if (wait > 0) {
                            await new Promise((r) => { this._timer = setTimeout(r, wait); });
                            this._timer = null;
                            if (this._disposed) break;
                        }
                        this._sent.shift();
                    }
                    this._sent.push(Date.now());
                }
                this._queue.shift();
                try { await item.send(); } catch (e) { this.warn((item.counts ? 'Mesaj' : 'İşlem') + ' gönderilemedi: ' + (e && e.message)); }
            }
        } finally {
            this._pumping = false;
            if (!this._queue.length) {
                const idle = this._idle;
                this._idle = [];
                for (const f of idle) f();
            }
        }
    }

    dispose() {
        this._disposed = true;
        if (this._timer) clearTimeout(this._timer);
        this._queue = [];
        const idle = this._idle;
        this._idle = [];
        for (const f of idle) f();
    }
}

module.exports = { RateLimiter, RATE_LIMIT_DEFAULTS };
