'use strict';
/**
 * Node host'u: SDK çekirdeğinin (__h_* fonksiyonları) Node karşılığı ve botun yaşam döngüsü
 * (login, WS, yeniden bağlanma, hız sınırı, zamanlayıcılar, hafıza, fetch, avatar, ses).
 * Bot Manager'daki BotRuntime.cs'in karşılığıdır; her VoxBot örneğinin kendi host'u vardır.
 *
 * İç API (aynı paketteki discord/ses modülleri için; docs/INTERNALS.md):
 *   getHost(bot) → NodeHost
 *   host.sendAction(action, data, { counts, bypassAllowlist }) → boolean
 *   host.on('raw', (evt, text) => ...), 'connected', 'disconnected', 'ready', 'stopped'
 *   host.meta, host.log(level, text), host.options, host.isConnected, host.status
 *   host.uploadAttachments(roomKey, files) → Promise<{ ok, files, code, error, status }>
 *   host.protocol (0|1), host.apiInfo, host.request(op, data) → Promise (Bot API v1)
 *   host.on('v1', evt)   ham v1 olayı ({operation:'event', t, seq, d}); 'raw' v1'de eski kare biçimini taşır
 */
const path = require('path');
const { EventEmitter } = require('events');
const { createCore } = require('./core/loader');
const { createLogger } = require('./logger');
const { RateLimiter } = require('./rate-limiter');
const { StateStore } = require('./state-store');
const { Connection } = require('./net/connection');
const api = require('./net/api');
const { botFetch } = require('./net/fetch');
const { loadAvatarSource } = require('./avatar');
const { loadFiles } = require('./files');
const { resolveVoiceFactory } = require('./voice');
const pkg = require('../package.json');
const { ActionPolicy, V0_ACTIONS } = require('./action-policy');

const USER_AGENT = `VoxnupBot/${pkg.version} (@voxnup/bot; node ${process.versions.node})`;

/** v0 işlem listesi (geri uyum için dışa açık). v1'de kural: lib/action-policy.js */
const ALLOWED_ACTIONS = V0_ACTIONS;

const ENVIRONMENTS = {
    prod: { apiBaseUrl: 'https://voxnup.com', wsUrl: 'wss://ws.voxnup.com' },
    beta: { apiBaseUrl: 'https://beta.voxnup.com', wsUrl: 'wss://beta-ws.voxnup.com' },
};

const MAX_TIMERS = 500;
const MAX_CONCURRENT_FETCHES = 8;

const hosts = new WeakMap();
const live = new Set();
let signalsInstalled = false;

function getHost(bot) {
    return bot ? hosts.get(bot) : undefined;
}

const firstDefined = (...vals) => vals.find((v) => v !== undefined && v !== null && v !== '');

function resolveOptions(base, extra) {
    const o = Object.assign({}, base || {}, extra || {});
    const envName = String(firstDefined(o.env, process.env.VOXNUP_ENV, 'prod')).toLowerCase();
    const preset = ENVIRONMENTS[envName] || ENVIRONMENTS.prod;
    const owners = firstDefined(o.owners, process.env.VOXNUP_OWNERS);
    return Object.assign({}, o, {
        env: envName,
        apiBaseUrl: String(firstDefined(o.apiBaseUrl, process.env.VOXNUP_API_BASE_URL, preset.apiBaseUrl)).replace(/\/+$/, ''),
        wsUrl: String(firstDefined(o.wsUrl, process.env.VOXNUP_WS_URL, preset.wsUrl)),
        stateDir: path.resolve(String(firstDefined(o.stateDir, process.env.VOXNUP_STATE_DIR, 'states'))),
        owners: Array.isArray(owners) ? owners.map(String) : String(owners || '').split(',').map((s) => s.trim()).filter(Boolean),
        handleSignals: o.handleSignals !== false,
    });
}

class NodeHost extends EventEmitter {
    constructor(bot, options) {
        super();
        this.bot = bot;
        this.options = resolveOptions(options);
        this.status = 'stopped'; // stopped | starting | running | reconnecting | failed
        this.connectCount = 0;
        this.userKey = '';
        this.nickname = '';
        this.username = '';
        this.creds = null;
        this.cookieHeader = '';
        this.conn = null;
        this.limiter = null;
        this.state = null;
        this.voiceDriver = null;
        this.timers = new Map();
        this.timerSeq = 0;
        this.fetchActive = 0;
        this.fetchQueue = [];
        this.readyWaiters = [];
        this.stopping = null;
        this.protocol = 0;
        this.apiInfo = null;
        this.policy = new ActionPolicy(this.options.denyOps);
        this.log = createLogger(this.options.logger, this.options.logLevel, () => this.botName);
        this.core = createCore(this._hostFunctions());
        this.core.G.bot_instance = bot;
        this._legacy = this.core.G.__voxnup_v1.createLegacy(() => this.userKey);
        hosts.set(bot, this);
    }

    get botName() {
        return String(firstDefined(this.options.botName, this.bot.name !== 'unnamed-bot' ? this.bot.name : '', this.nickname, 'bot'));
    }

    get isConnected() { return !!this.conn && this.conn.isConnected; }

    get meta() {
        return {
            botName: this.botName,
            userKey: this.userKey,
            nickname: this.nickname,
            username: this.username,
            owners: this.options.owners.slice(),
            connectCount: this.connectCount,
            runtime: 'node',
            libraryVersion: pkg.version,
        };
    }

    // ------------------------------------------------------------------ SDK'ya olay iletme
    dispatch(kind, payload) {
        try {
            this.core.dispatch(kind, payload);
        } catch (e) {
            this.log('error', `${kind}: ${e && e.stack ? e.stack : e}`);
        }
    }

    // ------------------------------------------------------------------ __h_* karşılıkları
    _hostFunctions() {
        return {
            log: (level, text) => this.log(level, text),
            send: (action, dataJson) => this._sdkSend(action, dataJson),
            stateGet: (file, key) => this._store().getJson(file, key),
            stateSet: (file, key, json, persist) => this._store().setJson(file, key, json, persist),
            stateKeys: (file) => this._store().keysJson(file),
            stateDelete: (file) => this._store().deleteFile(file),
            stateSave: () => { this._store().save(); },
            fetch: (id, url, optsJson) => this._fetch(id, url, optsJson),
            setTimer: (ms, repeat) => this._setTimer(ms, repeat),
            clearTimer: (id) => this._clearTimer(id),
            meta: () => JSON.stringify(this.meta),
            setAvatar: (id, source) => this._setAvatar(id, source),
            voice: (cmd, argsJson) => this._voice(cmd, argsJson),
            upload: (id, roomKey, files, mode) => this._upload(id, roomKey, files, mode),
            notify: (kind, json) => this._notify(kind, json),
        };
    }

    /** SDK bildirimi: 'ready' = bağlantı hazır (protokol belli). */
    _notify(kind, json) {
        if (kind !== 'ready') return;
        let info = {};
        try { info = JSON.parse(json) || {}; } catch (_) { /* boş */ }
        this.protocol = info.protocol === 1 ? 1 : 0;
        this.apiInfo = info;
        if (info.user && info.user.username) this.username = String(info.user.username);
        if (info.user && info.user.nickname) this.nickname = String(info.user.nickname);
        this.log(this.protocol === 1 ? 'info' : 'trace', this.protocol === 1 ? 'Bot API v1 bağlantısı hazır.' : 'Bağlantı hazır (protokol v0).');
        this.emit('ready', { reconnected: this.connectCount > 1, protocol: this.protocol });
        this._resolveReady();
    }

    /** Bot API v1 işlemi (iç API; SDK'nın istek hattı: req_id, yeniden deneme, VoxApiError). */
    request(op, data, o) { return this.core.G.__voxnup_v1.request(op, data, o); }

    _store() {
        if (!this.state) this.state = new StateStore(this.options.stateDir, this.botName, this.log, this.options.stateAutoSaveMs);
        return this.state;
    }

    _sdkSend(action, dataJson) {
        if (!this.policy.isAllowed(action)) {
            this.log('warn', `'${action}' işlemine botlar için izin verilmiyor.`);
            return false;
        }
        let data;
        try { data = JSON.parse(dataJson); } catch (_) {
            this.log('warn', `'${action}' için geçersiz veri.`);
            return false;
        }
        return this.sendAction(action, data, { counts: ActionPolicy.isCounted(action), bypassAllowlist: true, json: dataJson });
    }

    /**
     * WS işlemi gönderir (sıralı kuyruk + hız sınırı). İç API.
     * @param {string} action
     * @param {any} data
     * @param {{counts?: boolean, bypassAllowlist?: boolean, json?: string}} [o]
     */
    sendAction(action, data, o = {}) {
        if (!o.bypassAllowlist && !this.policy.isAllowed(action)) {
            this.log('warn', `'${action}' işlemine botlar için izin verilmiyor.`);
            return false;
        }
        const conn = this.conn;
        const limiter = this.limiter;
        if (!conn || !limiter || !conn.isConnected) return false;
        const json = o.json !== undefined ? o.json : JSON.stringify(data === undefined ? {} : data);
        this.log('trace', '>> ' + action + ' ' + json);
        const counts = o.counts === undefined ? ActionPolicy.isCounted(action) : !!o.counts;
        return limiter.enqueue(() => conn.sendAction(action, json), counts);
    }

    _setTimer(ms, repeat) {
        if (this.timers.size >= MAX_TIMERS) {
            throw new Error(`En fazla ${MAX_TIMERS} zamanlayıcı kurulabilir (cancel/clearInterval unutulmuş olabilir).`);
        }
        const id = ++this.timerSeq;
        const delay = Math.max(repeat ? 10 : 0, Math.min(Number(ms) || 0, 2147483647));
        const fire = () => {
            if (!repeat) this.timers.delete(id);
            else if (!this.timers.has(id)) return;
            this.dispatch('timer', String(id));
        };
        const handle = repeat ? setInterval(fire, delay) : setTimeout(fire, delay);
        this.timers.set(id, { handle, repeat });
        return id;
    }

    _clearTimer(id) {
        const t = this.timers.get(Number(id));
        if (!t) return;
        this.timers.delete(Number(id));
        if (t.repeat) clearInterval(t.handle); else clearTimeout(t.handle);
    }

    _fetch(id, url, optsJson) {
        const run = async () => {
            this.fetchActive++;
            let result;
            try {
                let opts = {};
                try { opts = optsJson ? JSON.parse(optsJson) : {}; } catch (_) { /* boş */ }
                result = await botFetch(url, opts, Object.assign({ userAgent: USER_AGENT }, this.options.fetch || {}));
            } finally {
                this.fetchActive--;
                const next = this.fetchQueue.shift();
                if (next) next();
            }
            if (this.status === 'stopped' && this.stopping) return;
            this.dispatch('fetch', JSON.stringify({ id, result: JSON.stringify(result) }));
        };
        if (this.fetchActive >= MAX_CONCURRENT_FETCHES) this.fetchQueue.push(run);
        else run();
    }

    _setAvatar(id, source) {
        (async () => {
            let r;
            const c = this.creds || this._resolveCreds({});
            if (!c.apiKey || !c.token) {
                r = { ok: false, code: 'unauthorized', error: 'Bot token veya API key eksik.', status: 0, retryAfter: 0, photo: '' };
            } else if (!String(source || '').trim()) {
                r = await api.uploadAvatar(this.options.apiBaseUrl, c.apiKey, c.token, null, USER_AGENT);
            } else {
                try {
                    const data = await loadAvatarSource(source, {
                        assetsDir: this.options.assetsDir,
                        fetchSettings: Object.assign({ userAgent: USER_AGENT }, this.options.fetch || {}),
                    });
                    r = await api.uploadAvatar(this.options.apiBaseUrl, c.apiKey, c.token, data, USER_AGENT);
                } catch (e) {
                    r = { ok: false, code: e.code || 'error', error: e.message, status: 0, retryAfter: 0, photo: '' };
                }
            }
            if (r.ok) this.log('info', String(source || '').trim() ? 'Avatar değiştirildi.' : 'Avatar kaldırıldı.');
            else this.log('warn', `Avatar değiştirilemedi (${r.code}): ${r.error}`);
            this.dispatch('avatar', JSON.stringify({
                id, ok: r.ok, photo: r.photo, code: r.code, error: r.error, status: r.status, retryAfter: r.retryAfter,
            }));
        })();
    }

    /**
     * Dosya eklerini yükler (iç API; discord katmanı da kullanır). Fırlatmaz.
     * @returns {Promise<{ok, files, code, error, status}>} files: msg_send data.files kayıtları
     */
    async uploadAttachments(roomKey, files, mode) {
        let r;
        const c = this.creds || this._resolveCreds({});
        if (!c.apiKey || !c.token) {
            r = { ok: false, code: 'unauthorized', error: 'Bot token veya API key eksik.', status: 0, files: [] };
        } else {
            try {
                const loaded = await loadFiles(files, {
                    assetsDir: this.options.assetsDir,
                    fetchSettings: Object.assign({ userAgent: USER_AGENT }, this.options.fetch || {}),
                });
                const fn = mode === 'v1' ? api.uploadAttachmentsV1 : api.uploadAttachments;
                r = await fn(this.options.apiBaseUrl, c.apiKey, c.token, String(roomKey), loaded, USER_AGENT);
            } catch (e) {
                r = { ok: false, code: e.code || 'error', error: e.message, status: 0, files: [] };
            }
        }
        if (!r.ok) this.log('warn', `Dosya yüklenemedi (${r.code}): ${r.error}`);
        return r;
    }

    /** sendMessage(..., { files }): yükler; sonuç 'upload' olayıyla SDK'ya döner. */
    _upload(id, roomKey, files, mode) {
        this.uploadAttachments(roomKey, files, mode).then((r) => {
            this.dispatch('upload', JSON.stringify({ id, ok: r.ok, files: r.files, code: r.code, error: r.error, status: r.status }));
        });
    }

    _voiceDriver() {
        if (this.voiceDriver) return this.voiceDriver;
        const factory = resolveVoiceFactory(this.options.voice);
        this.voiceDriver = factory({
            log: (level, text) => this.log(level, '[ses] ' + text),
            sendWs: (action, data) => this.sendAction(action, data, { counts: false, bypassAllowlist: true }),
            request: (op, data) => this.request(op, data),
            emit: (evt) => this.dispatch('voice', JSON.stringify(evt)),
            mediaRoot: path.resolve(this.options.assetsDir || process.cwd()),
            options: this.options.voice || {},
            host: this,
        });
        return this.voiceDriver;
    }

    _voice(cmd, argsJson) {
        let args = {};
        try { args = argsJson ? JSON.parse(argsJson) : {}; } catch (_) { return JSON.stringify({ ok: false, error: 'Geçersiz veri.' }); }
        try {
            const r = this._voiceDriver().command(cmd, args);
            return JSON.stringify(r && typeof r === 'object' ? r : { ok: false, error: 'Ses sürücüsü yanıt vermedi.' });
        } catch (e) {
            return JSON.stringify({ ok: false, error: e.message });
        }
    }

    // ------------------------------------------------------------------ kimlik bilgileri
    _resolveCreds(opts) {
        const o = this.options;
        let apiKey = firstDefined(opts.apiKey, opts.api_key, o.apiKey, o.api_key, process.env.VOXNUP_API_KEY);
        let token = firstDefined(opts.token, opts.botToken, opts.bot_token, o.token, o.botToken, o.bot_token,
            process.env.VOXNUP_TOKEN, process.env.VOXNUP_BOT_TOKEN);
        let source = 'seçenek/ortam değişkeni';
        if ((!apiKey || !token) && this.bot.api_key && this.bot.bot_token) {
            apiKey = apiKey || this.bot.api_key;
            token = token || this.bot.bot_token;
            source = 'bot dosyası';
        }
        return { apiKey: apiKey ? String(apiKey) : '', token: token ? String(token) : '', source };
    }

    // ------------------------------------------------------------------ yaşam döngüsü
    /** @returns {Promise<object>} ilk user_data (hazır) geldiğinde bot örneğiyle çözülür */
    login(opts) {
        opts = opts || {};
        if (this.status === 'starting' || this.status === 'running' || this.status === 'reconnecting') {
            return this._waitReady();
        }
        if (this.stopping) return Promise.reject(new Error('Bot durduruluyor.'));
        // login(...) seçenekleri bağlantı seçeneklerini de günceller (apiBaseUrl, wsUrl, stateDir...).
        const { apiKey, api_key, token, botToken, bot_token, ...rest } = opts;
        if (Object.keys(rest).length) {
            const before = this.options.logger;
            this.options = resolveOptions(this.options, rest);
            if (rest.logger !== undefined || rest.logLevel !== undefined || before !== this.options.logger) {
                this.log = createLogger(this.options.logger, this.options.logLevel, () => this.botName);
            }
        }
        const creds = this._resolveCreds({ apiKey, api_key, token, botToken, bot_token });
        if (!creds.apiKey || !creds.token) {
            return Promise.reject(new Error('Bot token veya API key eksik. login({ apiKey, token }) verin ya da VOXNUP_API_KEY / VOXNUP_TOKEN ortam değişkenlerini tanımlayın.'));
        }
        if (creds.source === 'bot dosyası') {
            this.log('warn', 'Kimlik bilgileri bot kodundan (this.api_key / this.bot_token) okundu. Kodu paylaşırken anahtarınız da gider; ortam değişkenine taşıyın.');
        }
        this.creds = creds;
        this.status = 'starting';
        const ready = this._waitReady();
        this._start().catch((e) => {
            this.status = 'failed';
            this._rejectReady(e);
        });
        return ready;
    }

    _waitReady() {
        if (this.status === 'running' && this.bot.__vx && this.bot.__vx.ready && this.isConnected && !this.readyWaiters.length) {
            return Promise.resolve(this.bot);
        }
        return new Promise((resolve, reject) => this.readyWaiters.push({ resolve, reject }));
    }

    _resolveReady() {
        const w = this.readyWaiters;
        this.readyWaiters = [];
        for (const x of w) x.resolve(this.bot);
    }

    _rejectReady(err) {
        const w = this.readyWaiters;
        this.readyWaiters = [];
        for (const x of w) x.reject(err);
    }

    async _start() {
        const o = this.options;
        this.log('info', `API login deneniyor (${o.apiBaseUrl})...`);
        const s = await api.login(o.apiBaseUrl, this.creds.apiKey, this.creds.token, USER_AGENT);
        if (this.stopping) throw new Error('Bot durduruldu.');
        this.userKey = s.userKey;
        this.nickname = s.nickname;
        this.cookieHeader = s.cookieHeader;
        this.log('info', `Login başarılı (${s.nickname}). WebSocket'e bağlanılıyor: ${o.wsUrl}`);

        this.limiter = new RateLimiter(o.rateLimit, (m) => this.log('warn', m));
        this.conn = new Connection({
            url: o.wsUrl,
            cookieHeader: s.cookieHeader,
            userAgent: USER_AGENT,
            reconnect: o.reconnect,
            relogin: () => this._relogin(),
        });
        this.conn.on('connected', () => {
            this.connectCount++;
            this.status = 'running';
            this.protocol = 0;
            this.apiInfo = null;
            this.policy.onConnected();
            this._legacy = this.core.G.__voxnup_v1.createLegacy(() => this.userKey);
            this.log('info', this.connectCount === 1 ? 'WebSocket bağlantısı açıldı.' : `Yeniden bağlanıldı (#${this.connectCount}).`);
            this.dispatch('connected', '{}');
            this.emit('connected', { count: this.connectCount });
        });
        this.conn.on('disconnected', (reason) => {
            if (this.voiceDriver) { try { this.voiceDriver.onDisconnected(); } catch (e) { this.log('warn', '[ses] ' + e.message); } }
            if (this.stopping) return;
            this.status = 'reconnecting';
            this.dispatch('disconnected', JSON.stringify({ reason }));
            this.emit('disconnected', { reason });
        });
        this.conn.on('message', (text) => this._onMessage(text));
        this.conn.on('warning', (m) => this.log('warn', m));
        this.conn.on('fatal', (m) => {
            this.status = 'failed';
            this.log('error', m);
            process.exitCode = process.exitCode || 1;
            this._rejectReady(new Error(m));
            this.stop().catch(() => { });
        });

        live.add(this);
        if (o.handleSignals) installSignalHandlers();
        this.conn.start();
    }

    async _relogin() {
        try {
            const s = await api.login(this.options.apiBaseUrl, this.creds.apiKey, this.creds.token, USER_AGENT);
            this.userKey = s.userKey;
            this.nickname = s.nickname;
            this.cookieHeader = s.cookieHeader;
            this.log('info', 'Yeniden login başarılı.');
            return s.cookieHeader;
        } catch (e) {
            this.log('error', 'Yeniden login başarısız: ' + e.message);
            return null;
        }
    }

    _onMessage(text) {
        this.log('trace', '<< ' + (text.length > 2000 ? text.slice(0, 2000) + '…' : text));
        let evt = null;
        try { evt = JSON.parse(text); } catch (_) { /* JSON değil */ }
        if (evt && evt.operation === 'user_data' && evt.data && evt.data.username) this.username = String(evt.data.username);
        if (evt) this.policy.onServerFrame(evt);
        if (evt && this.voiceDriver) {
            try { this.voiceDriver.onServerMessage(evt, text); } catch (e) { this.log('warn', '[ses] ' + e.message); }
        }
        if (evt && evt.operation === 'event') {
            // v1 olayı: 'raw' dinleyicileri (discord uyum katmanı) eski kare biçimini görür.
            this.emit('v1', evt);
            let frames = [];
            try { frames = this._legacy.translate(evt); } catch (e) { this.log('warn', 'v1 çeviri: ' + e.message); }
            for (const f of frames) this.emit('raw', f, JSON.stringify(f));
        } else if (evt && evt.operation !== 'result') {
            this.emit('raw', evt, text);
        }
        this.dispatch('ws', text);
    }

    /** Botu durdurur: onStop, bekleyen mesajlar (en çok 2 sn), WS kapanışı, logout, hafıza kaydı. */
    stop() {
        if (this.stopping) return this.stopping;
        this.stopping = (async () => {
            const wasActive = this.status !== 'stopped' && !!this.conn;
            this.dispatch('stop', '');
            if (this.limiter) await this.limiter.drain(2000);
            if (this.conn) await this.conn.stop();
            if (wasActive && this.creds && this.cookieHeader) {
                await api.logout(this.options.apiBaseUrl, this.creds.apiKey, this.cookieHeader, USER_AGENT);
            }
            if (this.voiceDriver) { try { this.voiceDriver.dispose(); } catch (_) { /* */ } }
            for (const id of Array.from(this.timers.keys())) this._clearTimer(id);
            if (this.limiter) this.limiter.dispose();
            if (this.state) this.state.dispose();
            if (this.status !== 'failed') this.status = 'stopped';
            live.delete(this);
            this._rejectReady(new Error('Bot durduruldu.'));
            if (wasActive) this.log('info', 'Bot durduruldu.');
            this.emit('stopped');
        })();
        return this.stopping;
    }
}

function installSignalHandlers() {
    if (signalsInstalled) return;
    signalsInstalled = true;
    let shuttingDown = false;
    const onSignal = () => {
        if (shuttingDown) { process.exit(130); return; }
        shuttingDown = true;
        const all = Array.from(live);
        const done = Promise.all(all.map((h) => h.stop().catch(() => { })));
        const cap = new Promise((r) => { const t = setTimeout(r, 10000); if (t.unref) t.unref(); });
        Promise.race([done, cap]).then(() => process.exit(process.exitCode || 0));
    };
    process.on('SIGINT', onSignal);
    process.on('SIGTERM', onSignal);
}

module.exports = { NodeHost, getHost, resolveOptions, ALLOWED_ACTIONS, ENVIRONMENTS, USER_AGENT };
