'use strict';
/**
 * Node'daki VoxBot sınıfı. API'nin tamamı ortak SDK çekirdeğinden (voxnup-sdk.js) gelir:
 * bu sınıfın prototipindeki metotlar, örneğin kendi çekirdeğindeki VoxBot.prototype
 * metotlarına `this` olarak örneğin kendisiyle iletilir. Böylece Bot Manager'la tek bir
 * SDK kodu paylaşılır; burada yalnız Node'a özgü olanlar (login, stop, seçenekler) var.
 */
const { NodeHost, getHost } = require('./host');
const { probeCore } = require('./core/loader');

const coreProtoOf = (bot) => getHost(bot).core.VoxBot.prototype;

const BOT_FIELDS = ['name', 'version', 'description', 'prefix', 'receiveOwnMessages', 'slashSync', 'autoDefer', 'protocol', 'intents', 'locale', 'helloTimeoutMs'];

class VoxBot {
    /**
     * @param {object} [options] bot alanları (name, prefix...) ve bağlantı seçenekleri
     *   (apiKey, token, env, apiBaseUrl, wsUrl, stateDir, owners, logger, logLevel, rateLimit,
     *   reconnect, fetch, assetsDir, voice, handleSignals). Bkz. README.
     */
    constructor(options) {
        const o = options && typeof options === 'object' ? options : {};
        // SDK kurucusuyla aynı varsayılanlar (alt sınıf alanları super()'dan sonra ezer).
        this.name = this.name || o.name || 'unnamed-bot';
        this.version = this.version || o.version || '0.0.0';
        this.description = this.description || o.description || '';
        this.prefix = this.prefix || o.prefix || null;
        this.receiveOwnMessages = !!o.receiveOwnMessages;
        if (o.slashSync !== undefined) this.slashSync = o.slashSync;
        if (o.autoDefer !== undefined) this.autoDefer = o.autoDefer;
        // Bot API v1: protocol 'auto' (varsayılan; sunucu desteklemiyorsa v0) | 'v0'; intents; locale (hata dili).
        if (o.protocol !== undefined) this.protocol = o.protocol;
        if (o.intents !== undefined) this.intents = o.intents;
        if (o.locale !== undefined) this.locale = o.locale;
        if (o.helloTimeoutMs !== undefined) this.helloTimeoutMs = o.helloTimeoutMs;
        const connection = Object.assign({}, o);
        for (const f of BOT_FIELDS) delete connection[f];
        // eslint-disable-next-line no-new
        new NodeHost(this, connection);
        // SDK iç durumunu (__vx: komutlar, dinleyiciler) kur.
        void this.commands;
    }

    /**
     * Voxnup'a bağlanır. Kimlik: login({ apiKey, token }) > kurucu seçenekleri >
     * VOXNUP_API_KEY / VOXNUP_TOKEN. İlk "hazır" olayında bot örneğiyle çözülür.
     * @returns {Promise<this>}
     */
    login(options) { return getHost(this).login(options); }

    /** Botu durdurur (onStop, bekleyen mesajlar, WS kapanışı, oturum kapatma, hafıza kaydı). */
    stop() { return getHost(this).stop(); }

    /** stop() ile aynı (discord.js alışkanlığı). */
    destroy() { return this.stop(); }

    /** 'stopped' | 'starting' | 'running' | 'reconnecting' | 'failed' */
    get status() { return getHost(this).status; }

    /** Bağlı mı (WS açık). */
    get connected() { return getHost(this).isConnected; }
}

// SDK prototipindeki her metodu/erişimciyi Node sınıfına ileticiler olarak ekle.
(function installForwarders() {
    const probe = probeCore().VoxBot.prototype;
    for (const name of Object.getOwnPropertyNames(probe)) {
        if (name === 'constructor' || Object.prototype.hasOwnProperty.call(VoxBot.prototype, name)) continue;
        const desc = Object.getOwnPropertyDescriptor(probe, name);
        if (typeof desc.value === 'function') {
            const fwd = {
                [name](...args) { return coreProtoOf(this)[name].apply(this, args); },
            }[name];
            Object.defineProperty(VoxBot.prototype, name, { value: fwd, writable: true, configurable: true, enumerable: false });
        } else if (desc.get || desc.set) {
            Object.defineProperty(VoxBot.prototype, name, {
                get: desc.get ? function () { return Object.getOwnPropertyDescriptor(coreProtoOf(this), name).get.call(this); } : undefined,
                set: desc.set ? function (v) { Object.getOwnPropertyDescriptor(coreProtoOf(this), name).set.call(this, v); } : undefined,
                configurable: true, enumerable: false,
            });
        }
    }
}());

module.exports = { VoxBot };
