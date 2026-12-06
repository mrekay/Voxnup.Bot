'use strict';
/**
 * discord.js Client'ının Voxnup karşılığı. İçeride bir VoxBot (ortak SDK çekirdeği) tutar:
 * bağlantı, yeniden bağlanma, hız sınırı ve slash etkileşimleri onunla; Voxnup WS olayları
 * host 'raw' kancasından okunup discord.js olaylarına çevrilir. Sunucuda Discord'a özgü hiçbir
 * şey yoktur; tüm çeviri buradadır.
 */
const path = require('path');
const { EventEmitter } = require('events');
const { VoxBot } = require('../bot');
const { getHost } = require('../host');
const { Collection } = require('./util/collection');
const { IdRegistry, typeOf } = require('./util/snowflake');
const { IntentsBitField, MessageFlagsBitField, toVoxnupPermList } = require('./util/bitfield');
const { ChannelType, Status, GatewayIntentBits } = require('./util/constants');
const { embedJSON, EmbedBuilder, Embed, toVoxnupComponents, v1OnlyFeature } = require('./builders');
const { EmbedBuilder: CoreEmbedBuilder } = require('../embed');
const S = require('./structures');
const M = require('./managers');
const {
    DiscordjsError, DiscordjsTypeError, DiscordAPIError, compatError, unsupported, rejectUnsupported, unsupportedMethods,
} = require('./util/errors');

const DJS_VERSION = '14.22.1';
const SEND_TIMEOUT_MS = 30000;
const PERMS_TTL_MS = 10000;
const GUILD_LOAD_TIMEOUT_MS = 8000;
const REACTION_FALLBACK_MS = 300;
const COMPONENTS_V0 = 'Düğmeler ve menüler (components; Bot API v1 sunucusu gerekir, bağlantı eski protokolü konuşuyor)';
const hidden = (obj, name, value) => Object.defineProperty(obj, name, { value, enumerable: false, writable: true, configurable: true });

/** Aynı süreçteki giriş yapmış istemciler (REST, istemcisiz deploy betiğinde bunlardan birini kullanır). */
const activeClients = new Set();

const errText = (e) => (e && e.stack) || String(e);

/** 'voxnup.<apiKey>.<token>' biçimi → kimlik. Discord token'ı ya da boş → null. */
function parseVoxnupToken(token) {
    if (typeof token !== 'string') return null;
    const m = /^voxnup\.([^.\s]+)\.(\S+)$/.exec(token.trim());
    return m ? { apiKey: m[1], token: m[2] } : null;
}

// ------------------------------------------------------------------ biçim çevirisi
const pad2 = (n) => (n < 10 ? '0' : '') + n;
const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const DAYS = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
function fmtTimestamp(secs, style) {
    const d = new Date(secs * 1000);
    if (Number.isNaN(d.getTime())) return '';
    const hm = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    const long = d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear();
    switch (style) {
        case 't': return hm;
        case 'T': return hm + ':' + pad2(d.getSeconds());
        case 'd': return pad2(d.getDate()) + '.' + pad2(d.getMonth() + 1) + '.' + d.getFullYear();
        case 'D': return long;
        case 'F': return DAYS[d.getDay()] + ', ' + long + ' ' + hm;
        case 'R': {
            const diff = Math.round((d.getTime() - Date.now()) / 1000);
            const a = Math.abs(diff);
            const [n, unit] = a < 60 ? [a, 'saniye'] : a < 3600 ? [Math.round(a / 60), 'dakika'] : a < 86400 ? [Math.round(a / 3600), 'saat']
                : a < 2592000 ? [Math.round(a / 86400), 'gün'] : a < 31536000 ? [Math.round(a / 2592000), 'ay'] : [Math.round(a / 31536000), 'yıl'];
            return n + ' ' + unit + (diff < 0 ? ' önce' : ' sonra');
        }
        default: return long + ' ' + hm;
    }
}

class ClientApplication extends S.Base {
    constructor(client) {
        super(client);
        this.commands = new M.ApplicationCommandManager(client);
        this.flags = { bitfield: 0, has: () => false };
        this.botPublic = true;
        this.description = '';
    }
    get id() { return this.client.user ? this.client.user.id : null; }
    get name() { return this.client.user ? this.client.user.username : null; }
    get owner() { return null; }
    get partial() { return false; }
    fetch() { return Promise.resolve(this); }
    iconURL() { return this.client.user ? this.client.user.avatarURL() : null; }
}
unsupportedMethods(ClientApplication.prototype, {
    edit: 'Uygulama ayarları (application.edit)', fetchRoleConnectionMetadataRecords: 'Rol bağlantıları', fetchSKUs: 'SKU', fetchEmojis: 'Uygulama emojileri',
});

class Client extends EventEmitter {
    /**
     * @param {object} options discord.js ClientOptions (intents zorunlu, partials vb. kabul edilir) +
     *   voxnup: { apiKey, token, env, apiBaseUrl, wsUrl, stateDir, logLevel, logger, prefetchPermissions,
     *             persistIds, autoDefer, name } — bkz. README "Discord botunu taşıma".
     */
    constructor(options) {
        super();
        const o = options || {};
        if (o.intents === undefined || o.intents === null) {
            throw new DiscordjsTypeError('Geçerli intents verilmeli (discord.js ClientMissingIntents): new Client({ intents: [GatewayIntentBits.Guilds, ...] })', 'ClientMissingIntents');
        }
        const vx = Object.assign({}, o.voxnup || {});
        this.options = Object.assign({ closeTimeout: 5000, waitGuildTimeout: 15000, failIfNotExists: true, partials: [], jsonTransformer: (x) => x }, o);
        this.options.intents = new IntentsBitField(o.intents).freeze();
        this.token = process.env.DISCORD_TOKEN || null;
        this.user = null;
        this.readyTimestamp = null;
        this.shard = null;
        this.ws = { ping: -1, status: Status.Idle, shards: new Collection(), gateway: null };
        this.users = new M.UserManager(this);
        this.channels = new M.ChannelManager(this);
        this.guilds = new M.GuildManager(this);
        this.application = new ClientApplication(this);
        const { REST } = require('./rest');
        this.rest = new REST({ version: '10' });
        hidden(this.rest, '_client', this);
        this.sweepers = { intervals: {}, destroy() { } };

        const prefetch = vx.prefetchPermissions === undefined ? 'auto' : vx.prefetchPermissions;
        if (!['auto', 'all', 'none', 'interactions'].includes(prefetch)) {
            throw new DiscordjsTypeError('voxnup.prefetchPermissions: auto | all | interactions | none olmalı');
        }
        hidden(this, '_cfg', { prefetch, persistIds: vx.persistIds !== false });
        hidden(this, '_ids', new IdRegistry());
        hidden(this, '_roomGuild', new Map());
        hidden(this, '_voiceRooms', new Map());
        hidden(this, '_voiceFlags', new Map());
        hidden(this, '_presences', new Map());
        hidden(this, '_messagesByKey', new Map());
        hidden(this, '_reactionSnaps', new Map());
        hidden(this, '_ownMsgKeys', new Set());
        hidden(this, '_emojiKeys', new Map());
        hidden(this, '_sends', []);
        hidden(this, '_pending', []);
        hidden(this, '_permLoads', new Map());
        hidden(this, '_watched', new Set());
        hidden(this, '_dmRooms', new Map());
        hidden(this, '_modalWaiters', []);
        hidden(this, '_s', { ready: false, connected: false, chain: Promise.resolve(), readyWaiters: [], sendSeq: 0, destroyed: false });
        hidden(this, '_selfData', null);

        const botOpts = Object.assign({}, vx, { slashSync: false, autoDefer: vx.autoDefer !== false, receiveOwnMessages: false });
        for (const k of ['prefetchPermissions', 'persistIds', 'autoDefer']) delete botOpts[k];
        if (!botOpts.name) delete botOpts.name;
        // Bot API v1 intent'leri: varsayılanlar + ayrıcalıklılar discord.js intent'lerinden
        // (GuildPresences → presence, AutoModerationExecution / GuildModeration → moderation,
        // GuildMessagePolls / DirectMessagePolls → polls).
        if (botOpts.intents === undefined) {
            const it = this.options.intents;
            const list = ['channels', 'members', 'messages', 'message_content', 'dm', 'reactions', 'typing', 'voice', 'interactions'];
            if (it.has(GatewayIntentBits.GuildPresences)) list.push('presence');
            if (it.has(GatewayIntentBits.AutoModerationExecution) || it.has(GatewayIntentBits.GuildModeration)) list.push('moderation');
            if (it.has(GatewayIntentBits.GuildMessagePolls) || it.has(GatewayIntentBits.DirectMessagePolls)) list.push('polls');
            botOpts.intents = list;
        }
        const bot = new VoxBot(botOpts);
        hidden(this, '_bot', bot);
        hidden(this, '_host', getHost(bot));
        this._wire();
    }

    /** Voxnup SDK'sının VoxBot örneği (discord.js karşılığı olmayan Voxnup API'leri: ses, hafıza...). */
    get voxnup() { return this._bot; }
    get readyAt() { return this.readyTimestamp ? new Date(this.readyTimestamp) : null; }
    get uptime() { return this.readyTimestamp ? Date.now() - this.readyTimestamp : null; }
    /** Bütün kanalların (guild.emojis.fetch() ile) yüklenmiş emojileri. */
    get emojis() {
        const out = new Collection();
        for (const g of this.guilds.cache.values()) for (const [k, e] of g.emojis.cache) out.set(k, e);
        return { cache: out, resolve: (x) => out.get(x && x.id ? x.id : String(x)) || null, resolveId: (x) => (x && x.id ? x.id : String(x)) };
    }
    get voice() { return unsupported('discord.js ses API\'si (client.voice; Voxnup sesi için client.voxnup.voice kullanın)'); }
    isReady() { return this._s.ready; }

    /**
     * Voxnup'a bağlanır. Kimlik: 'voxnup.<apiKey>.<token>' biçiminde token > voxnup seçenekleri >
     * VOXNUP_API_KEY / VOXNUP_TOKEN. Discord token'ı verilirse yok sayılır (uyarı).
     */
    login(token = this.token) {
        if (this._s.destroyed) return Promise.reject(compatError('istemci kapatıldı (destroy); yeni bir Client oluşturun'));
        const creds = parseVoxnupToken(token);
        if (token && !creds) {
            this._warn("Discord token'ı yok sayıldı: Voxnup kimliği voxnup seçeneklerinden ya da VOXNUP_API_KEY / VOXNUP_TOKEN ortam değişkenlerinden alınır (ya da 'voxnup.<apiKey>.<token>' verin).");
        }
        this.token = token || null;
        this.ws.status = Status.Connecting;
        return this._host.login(creds || {}).then(() => this._whenReady()).then(() => this.token || 'voxnup', (e) => {
            this.ws.status = Status.Disconnected;
            const err = new DiscordjsError('Voxnup girişi başarısız: ' + (e && e.message ? e.message : e), 'TokenInvalid');
            err.cause = e;
            throw err;
        });
    }

    /** Bağlantıyı kapatır ve oturumu sonlandırır. */
    destroy() {
        this._s.destroyed = true;
        this._s.ready = false;
        this.ws.status = Status.Disconnected;
        activeClients.delete(this);
        this._ids.save();
        for (const p of this._pending.splice(0)) { clearTimeout(p.timer); p.reject(compatError('istemci kapatıldı')); }
        for (const w of this._sends.splice(0)) { clearTimeout(w.timer); w.reject(compatError('istemci kapatıldı')); }
        for (const w of this._modalWaiters.splice(0)) { clearTimeout(w.timer); w.reject(compatError('istemci kapatıldı')); }
        return this._bot.stop().then(() => undefined);
    }

    generateInvite() { return unsupported('Davet bağlantısı üretme (generateInvite; botu VoxBotMarket ya da kanal ayarlarından ekleyin)'); }
    fetchWebhook() { return rejectUnsupported('Webhook çekme (fetchWebhook)'); }
    fetchInvite() { return rejectUnsupported('Davet çekme (fetchInvite)'); }
    fetchGuildPreview() { return rejectUnsupported('Kanal önizlemesi (fetchGuildPreview)'); }
    fetchVoiceRegions() { return rejectUnsupported('Ses bölgeleri (fetchVoiceRegions)'); }
    fetchSticker() { return rejectUnsupported('Çıkartmalar (fetchSticker)'); }
    fetchGuildTemplate() { return rejectUnsupported('Kanal şablonu (fetchGuildTemplate)'); }
    fetchGuildWidget() { return rejectUnsupported('Kanal bileşeni (fetchGuildWidget)'); }
    toJSON() { return { user: this.user ? this.user.id : null, readyTimestamp: this.readyTimestamp }; }

    // ================================================================== olay yayımı
    /** Dinleyici hataları süreci düşürmez: 'error' dinleyicisi varsa ona, yoksa konsola. */
    emit(event, ...args) {
        if (event === 'error' && this.listenerCount('error') === 0) {
            console.error('[discord] hata:', args[0] && args[0].stack ? args[0].stack : args[0]);
            return false;
        }
        const list = this.rawListeners(event);
        if (!list.length) return false;
        for (const fn of list) {
            try {
                const r = fn.apply(this, args);
                if (r && typeof r.then === 'function') r.then(undefined, (e) => this._listenerError(event, e));
            } catch (e) {
                this._listenerError(event, e);
            }
        }
        return true;
    }
    _listenerError(event, err) {
        if (event !== 'error' && this.listenerCount('error') > 0) this.emit('error', err);
        else console.error(`[discord] '${event}' dinleyicisinde hata:`, errText(err));
    }
    _warn(text) {
        if (this.listenerCount('warn') > 0) this.emit('warn', text);
        else this._host.log('warn', '[discord] ' + text);
    }
    _debug(text) {
        if (this.listenerCount('debug') > 0) this.emit('debug', '[voxnup] ' + text);
        this._host.log('trace', '[discord] ' + text);
    }
    /** Olaylar sırayla yayınlanır (yetki ön yüklemesi beklenirken sonraki olay öne geçmez). */
    _dispatch(fn) {
        this._s.chain = this._s.chain.then(() => (this._s.ready ? fn() : undefined)).then(undefined, (e) => this._listenerError('dispatch', e));
        return this._s.chain;
    }

    // ================================================================== bağlantı
    _wire() {
        const h = this._host;
        h.on('raw', (evt) => {
            try { this._onRaw(evt); } catch (e) { this._listenerError('raw', e); }
        });
        h.on('ready', ({ reconnected }) => {
            try { this._onHostReady(reconnected); } catch (e) { this._listenerError('ready', e); }
        });
        h.on('disconnected', ({ reason }) => {
            this._s.connected = false;
            this.ws.status = Status.Reconnecting;
            this.emit('shardDisconnect', { code: 1006, reason: reason || '', wasClean: false }, 0);
            this.emit('shardReconnecting', 0);
        });
        h.on('stopped', () => { this._s.connected = false; this.ws.status = Status.Disconnected; activeClients.delete(this); });
        // Slash ve sağ tık komutları (SDK'da işleyicisi olmayanlar), bileşen, form ve otomatik tamamlama (Bot API v1).
        for (const ev of ['interaction', 'component', 'modalSubmit', 'autocomplete']) {
            this._bot.on(ev, (ctx) => {
                try { this._onInteraction(ctx); } catch (e) { this._listenerError('interactionCreate', e); }
            });
        }
        // Yalnız Bot API v1'de olan olaylar (SDK olaylarından).
        const v1 = {
            messagesDeleted: '_onBulkDelete', reactionsCleared: '_onReactionsCleared', presenceUpdate: '_onPresenceV1', automodTrigger: '_onAutomod', auditLogEntry: '_onAuditEntry',
            pollVote: '_onPollVoteAdd', pollVoteRemove: '_onPollVoteRemove', pollEnd: '_onPollEnd',
        };
        for (const [ev, fn] of Object.entries(v1)) {
            this._bot.on(ev, (...a) => {
                try { this[fn](...a); } catch (e) { this._listenerError(ev, e); }
            });
        }
    }

    _onHostReady(reconnected) {
        if (this._s.destroyed) return;
        this._s.connected = true;
        this.ws.status = Status.Ready;
        if (this._s.ready) {
            if (reconnected) {
                this.emit('shardResume', 0, 0);
                this._watchGuilds(true);
                this._loadGuilds(); // kopukken eklendiği/çıkarıldığı kanallar
            }
            return;
        }
        if (this._s.loadingGuilds) return;
        this._s.loadingGuilds = true;
        const h = this._host;
        if (this._cfg.persistIds && h.userKey) {
            this._ids.attach(path.join(h.options.stateDir, 'discord-ids', h.userKey.replace(/[^\w.-]/g, '_') + '.json'));
        }
        const d = this._selfData || {};
        this.user = new S.ClientUser(this, h.userKey, { nickname: d.nickname || h.nickname, username: d.username || h.username, photo: d.photo, is_bot: true });
        this.users.cache.set(this.user.id, this.user);
        this._restoreFromRegistry();
        // discord.js gibi: ready'den önce kanallar (guild), odalar ve roller önbellekte olsun.
        this._loadGuilds().then(() => this._finishReady());
    }

    _finishReady() {
        this._s.loadingGuilds = false;
        if (this._s.destroyed || this._s.ready) return;
        this.readyTimestamp = Date.now();
        this._s.ready = true;
        activeClients.add(this);
        const waiters = this._s.readyWaiters.splice(0);
        for (const w of waiters) w();
        this.emit('clientReady', this);
        this.emit('ready', this);
        this.emit('shardReady', 0, new Set());
        this._watchGuilds(false);
    }

    _whenReady() {
        if (this._s.ready) return Promise.resolve(this);
        return new Promise((resolve) => this._s.readyWaiters.push(() => resolve(this)));
    }

    /** Önceki oturumda görülen kanal ve odaları önbelleğe geri yükler. */
    _restoreFromRegistry() {
        for (const [, e] of this._ids.entries('guild')) this._guild(e.key, e.info && e.info.n);
        for (const [, e] of this._ids.entries('channel')) {
            const i = e.info || {};
            if (i.g) this._roomGuild.set(e.key, i.g);
            if (i.g || i.t !== undefined) this._channel(e.key, { guildKey: i.g, type: i.t, name: i.n, parentKey: i.p });
        }
        for (const [, e] of this._ids.entries('emoji')) {
            if (e.key.startsWith('u:') && e.info && e.info.c) this._emojiKeys.set(e.info.c, e.key.slice(2));
        }
    }

    /** GuildVoiceStates intent'i istendiyse kanalların ses olaylarını izle (watch_channel). */
    _watchGuilds(force) {
        if (!this.options.intents.has(GatewayIntentBits.GuildVoiceStates)) return;
        if (force) this._watched.clear();
        for (const g of this.guilds.cache.values()) this._watch(g._key);
    }
    _watch(guildKey) {
        // Bot API v1'de ses olayları voice intent'iyle kendiliğinden gelir (watch_channel yok).
        if (this._v1()) return;
        if (!guildKey || this._watched.has(guildKey) || !this.options.intents.has(GatewayIntentBits.GuildVoiceStates)) return;
        if (this._host.sendAction('watch_channel', { channel_key: guildKey }, { counts: false, bypassAllowlist: true })) this._watched.add(guildKey);
    }

    /** Bağlantı Bot API v1 konuşuyor mu (v0'da eski işlemler kullanılır). */
    _v1() { return this._bot.apiVersion === 1; }

    // ================================================================== önbellek yardımcıları
    _cdn(p) { return 'https://cdn.voxnup.com' + p; }

    _user(key, data) {
        key = String(key || '');
        const id = this._ids.id('user', key);
        let u = this.users.cache.get(id);
        if (u) { if (data) u._patch(data); return u; }
        const saved = this._ids.entry(id);
        const info = saved && saved.info ? { username: saved.info.u, nickname: saved.info.n } : {};
        u = new S.User(this, key, Object.assign(info, data || {}));
        this.users.cache.set(id, u);
        return u;
    }

    _guild(key, name) {
        const id = this._ids.id('guild', key);
        let g = this.guilds.cache.get(id);
        if (g) { if (name) g._setName(name); return g; }
        const saved = this._ids.entry(id);
        g = new S.Guild(this, key, name || (saved && saved.info && saved.info.n) || null);
        this.guilds.cache.set(id, g);
        this._watch(key);
        return g;
    }

    _noteRoom(roomKey, guildKey) {
        if (!roomKey || !guildKey) return;
        if (this._roomGuild.get(roomKey) === guildKey) return;
        this._roomGuild.set(roomKey, guildKey);
        const ch = this.channels.cache.get(this._ids.id('channel', roomKey));
        if (ch && !ch.guildId && !ch.isDMBased()) {
            const g = this._guild(guildKey);
            ch.guildId = g.id;
            ch.guild = g;
            g.channels.cache.set(ch.id, ch);
        }
        this._ids.id('channel', roomKey, { g: guildKey });
    }

    /** Oda nesnesi (önbellekte yoksa oluşturur). info: { guildKey, type, name, parentKey, recipient } */
    _channel(key, info) {
        const o = info || {};
        key = String(key || '');
        const id = this._ids.id('channel', key);
        let ch = this.channels.cache.get(id);
        const guildKey = o.guildKey || this._roomGuild.get(key) || null;
        if (ch) {
            if (o.name && !ch.name && !ch.isDMBased()) { ch.name = o.name; this._ids.id('channel', key, { n: o.name }); }
            if (o.recipient && ch.isDMBased() && !ch.recipientId) ch.recipientId = o.recipient.id;
            const t = o.type;
            const upgrade = t !== undefined && t !== ch.type && ch.type === ChannelType.GuildText && t !== ChannelType.DM;
            if (!upgrade) return ch;
            // Türü sonradan öğrenildi (metin sanılan oda ses odası çıktı): doğru sınıfla yeniden kur.
            const next = this._makeChannel(key, Object.assign({ name: ch.name }, o), guildKey);
            next.messages.cache = ch.messages.cache;
            next.lastMessageId = ch.lastMessageId;
            return next;
        }
        return this._makeChannel(key, o, guildKey);
    }

    _makeChannel(key, o, guildKey) {
        const saved = this._ids.entry(this._ids.id('channel', key));
        const si = (saved && saved.info) || {};
        let type = o.type !== undefined ? o.type : si.t;
        if (type === undefined) type = guildKey ? ChannelType.GuildText : (o.recipient !== undefined ? ChannelType.DM : ChannelType.GuildText);
        const Cls = S.CHANNEL_CLASSES[type] || S.TextChannel;
        const guild = guildKey && type !== ChannelType.DM && type !== ChannelType.GroupDM ? this._guild(guildKey) : null;
        const ch = new Cls(this, key, { type, name: o.name || si.n, guild, parentKey: o.parentKey || si.p, recipient: o.recipient || undefined });
        this.channels.cache.set(ch.id, ch);
        if (guild) guild.channels.cache.set(ch.id, ch);
        const info = {};
        if (guildKey && guild) info.g = guildKey;
        if (type !== ChannelType.GuildText) info.t = type;
        if (ch.name) info.n = ch.name;
        if (o.parentKey) info.p = o.parentKey;
        this._ids.id('channel', key, Object.keys(info).length ? info : undefined);
        return ch;
    }

    _dmChannel(user) { return this._channel(user._key, { type: ChannelType.DM, recipient: user }); }

    _member(guild, user) {
        let m = guild.members.cache.get(user.id);
        if (!m) { m = new S.GuildMember(this, guild, user); guild.members.cache.set(user.id, m); }
        return m;
    }

    _voiceState(member) {
        const key = member.user._key;
        const room = this._voiceRooms.get(key) || null;
        return new S.VoiceState(this, member.guild, member, room, this._voiceFlags.get(key));
    }

    _cacheMessage(m) {
        if (!m._key) return m;
        this._messagesByKey.set(m._key, m);
        if (this._messagesByKey.size > 5000) this._messagesByKey.delete(this._messagesByKey.keys().next().value);
        const ch = m.channel;
        ch.messages._add(m);
        ch.lastMessageId = m.id;
        return m;
    }

    _unknownId(id, what) {
        const e = new DiscordjsError(`@voxnup/bot/discord: bilinmeyen ${what} kimliği: ${id}. Bu kimlik bu botun gördüğü bir Voxnup varlığına ait değil `
            + '(Discord kimlikleri Voxnup\'ta geçersizdir; önbellekteki kimliği ya da Voxnup anahtarını kullanın).', 'VOXNUP_UNKNOWN_ID');
        e.status = 404;
        return e;
    }
    _roomKeyOf(channel) {
        if (!channel) return null;
        if (typeof channel === 'object') return channel._key || (channel.id ? this._ids.key(channel.id, 'channel') : null);
        return this._ids.key(channel, 'channel');
    }
    _messageKeyOf(m) {
        if (!m) return null;
        if (typeof m === 'object') return m._key || (m.id ? this._ids.key(m.id, 'message') : null);
        return this._ids.key(m, 'message');
    }
    /** Kanal (guild) kimliği → Voxnup kanal anahtarı. Bilinmeyen snowflake: uyarı + '' (genel kayıt). */
    _guildKeyFor(guildId, where) {
        const id = typeof guildId === 'object' && guildId ? guildId.id : String(guildId);
        const key = this._ids.key(id, 'guild');
        if (key) return key;
        this._warn(`${where}: bilinmeyen kanal (sunucu) kimliği ${id}; komutlar genel (botun bulunduğu tüm kanallarda) kaydedildi. `
            + 'Kanala özel kayıt için client.guilds.cache\'teki kimliği ya da Voxnup kanal anahtarını verin.');
        return '';
    }
    _serverErr(e, action) {
        if (e instanceof DiscordAPIError || e instanceof DiscordjsError) return e;
        return new DiscordAPIError((e && e.message) || String(e), (e && e.action) || action);
    }

    // ================================================================== sunucuya istekler
    /**
     * WS işlemi gönderir. Sunucu bu işleme özel bir onay göndermiyorsa (op yok) hata zarfı için kısa
     * süre beklenip null ile çözülür. op/match verilirse o olay gelince çözülür.
     */
    _request(action, data, o = {}) {
        return new Promise((resolve, reject) => {
            const p = { action, op: o.op || null, match: o.match || null, resolve, reject };
            const remove = () => { const i = this._pending.indexOf(p); if (i >= 0) this._pending.splice(i, 1); };
            p.timer = setTimeout(() => {
                remove();
                if (o.timeoutRejects) reject(compatError(`${action}: sunucu yanıt vermedi (zaman aşımı)`, 'VOXNUP_TIMEOUT'));
                else resolve(null);
            }, o.timeoutMs || (o.op ? 5000 : 1000));
            this._pending.push(p);
            if (!this._host.sendAction(action, data, { counts: false, bypassAllowlist: true })) {
                remove();
                clearTimeout(p.timer);
                reject(compatError('Voxnup bağlantısı yok', 'VOXNUP_NOT_CONNECTED'));
            }
        });
    }

    /** discord.js gönderim seçeneği → { text, embeds, files, quoteKey }. */
    _payload(options) {
        let o;
        if (options === undefined || options === null) o = {};
        else if (typeof options === 'string' || typeof options === 'number') o = { content: String(options) };
        else if (options instanceof CoreEmbedBuilder || options instanceof Embed) o = { embeds: [options] };
        else o = options;
        if (o.attachments && o.attachments.length) unsupported('Mevcut ekleri düzenleme (attachments; yeni dosya için files kullanın)');
        // files: dosya yolu, adres, Buffer, AttachmentBuilder ya da { attachment, name } (akış desteklenmez).
        const files = (o.files || []).slice();
        if (files.length > 10) throw compatError('bir mesajda en çok 10 dosya olabilir', 'FileLimit');
        for (const f of files) {
            const a = f && typeof f === 'object' && !Buffer.isBuffer(f) ? f.attachment : f;
            if (a && typeof a === 'object' && typeof a.pipe === 'function') unsupported('Akıştan dosya eki (Stream; Buffer ya da dosya yolu verin)');
        }
        // Bileşenler (düğme, seçim menüsü) Bot API v1 ister; discord.js JSON'u Voxnup biçimine çevrilir.
        let components;
        if (o.components !== undefined && o.components !== null) {
            if (!this._v1()) {
                if (o.components.length) unsupported(COMPONENTS_V0);
            } else {
                components = toVoxnupComponents(o.components, (id, kind) => this._ids.key(String(id), kind || 'emoji') || String(id));
            }
        }
        // Anket (Bot API v1): discord.js PollData / PollBuilder; çeviriyi SDK yapar (question.text, answers[].text/emoji,
        // duration saat, allowMultiselect). Anket mesajında metin, embed, dosya ve bileşen olamaz (sunucu reddeder).
        let poll;
        if (o.poll) {
            if (!this._v1()) unsupported('Anketler (poll; Bot API v1 sunucusu gerekir)');
            poll = typeof o.poll.toJSON === 'function' ? o.poll.toJSON() : o.poll;
        }
        if (o.stickers && o.stickers.length) unsupported('Çıkartma gönderme (stickers)');
        let text = o.content === undefined || o.content === null ? '' : this._convertMarkup(String(o.content));
        if (o.tts && text) text = '/tts ' + text;
        const embeds = (o.embeds || []).map(embedJSON).filter(Boolean).map((e) => this._convertEmbed(e));
        if (embeds.length > 10) throw compatError('bir mesajda en çok 10 embed olabilir', 'EmbedLimit');
        let quoteKey = null;
        const ref = o.reply && (o.reply.messageReference || o.reply.message);
        if (ref) quoteKey = this._messageKeyOf(ref);
        else if (o.messageReference) quoteKey = this._messageKeyOf(o.messageReference);
        return {
            text, embeds, files, quoteKey, components, poll, hasContent: o.content !== undefined && o.content !== null,
            hasEmbeds: o.embeds !== undefined && o.embeds !== null, allowedMentions: this._allowedMentions(o.allowedMentions, text),
        };
    }

    /**
     * discord.js allowedMentions → Voxnup allowed_mentions (yalnız v1'de gönderilir). Verilmezse
     * Discord gibi @everyone bildirim üretir (metinde @everyone/@here varsa; mention_everyone izni gerekir).
     */
    _allowedMentions(am, text) {
        if (!am || typeof am !== 'object') return /@(everyone|here)\b/.test(text || '') ? { everyone: true } : undefined;
        const parse = Array.isArray(am.parse) ? am.parse : null;
        const out = {};
        const keys = (list, kind) => list.map((x) => this._ids.key(typeof x === 'object' && x ? x.id : String(x), kind) || String(x));
        out.everyone = parse ? parse.includes('everyone') : false;
        if (Array.isArray(am.users) && am.users.length) out.users = keys(am.users, 'user');
        else out.users = parse ? parse.includes('users') : false;
        if (Array.isArray(am.roles) && am.roles.length) out.roles = keys(am.roles, 'role');
        else out.roles = parse ? parse.includes('roles') : false;
        if (am.repliedUser !== undefined) out.replied_user = !!am.repliedUser;
        return out;
    }

    /** v1 mesaj nesnesi → Message (önbelleğe girer; ephemeral ise girmez). */
    _messageFromV1(raw, extra) {
        if (!raw) return null;
        const d = this._host._legacy.message(raw);
        const hit = raw.id && !raw.ephemeral ? this._messagesByKey.get(raw.id) : null;
        if (hit && !hit.partial) { hit._patchV1(d); return hit; }
        const m = new S.Message(this, d, extra);
        if (raw.ephemeral) m.flags = new MessageFlagsBitField(64).freeze();
        else this._cacheMessage(m);
        return m;
    }
    /** SDK mesaj kaydı (m.raw v1 ya da v0 verisi) → eski kare verisi. */
    _legacyData(raw) {
        return raw && raw.author && raw.mentions && !raw.message_key ? this._host._legacy.message(raw) : raw;
    }
    /** SDK hatası (VoxApiError) → DiscordAPIError (code, retryAfter korunur). */
    _apiErr(e, op) {
        if (e instanceof DiscordAPIError || e instanceof DiscordjsError) return e;
        const err = new DiscordAPIError((e && e.message) || String(e), (e && e.op) || op);
        if (e && e.code) { err.code = e.code; err.voxnupCode = e.code; }
        const st = { not_found: 404, missing_permission: 403, hierarchy: 403, forbidden: 403, not_member: 403, rate_limited: 429, slow_mode: 429, validation_failed: 400, conflict: 409, limit_reached: 409, already_exists: 409 };
        err.status = (e && st[e.code]) || 400;
        if (e && e.details) err.details = e.details;
        if (e && typeof e.retryAfterMs === 'number') err.retryAfter = e.retryAfterMs;
        return err;
    }
    /** Bot API v1 işlemi (SDK kolaylık metodu ya da bot.request); hata DiscordAPIError. */
    _v1call(op, fn) {
        let p;
        try { p = fn(this._bot); } catch (e) { return Promise.reject(this._apiErr(e, op)); }
        return Promise.resolve(p).then((r) => r, (e) => { throw this._apiErr(e, op); });
    }
    /** v0'da olmayan özellik: açık "desteklenmiyor" hatası. */
    _needV1(what) {
        if (this._v1()) return null;
        return rejectUnsupported(what + ' (Bot API v1 sunucusu gerekir; bağlantı eski protokolü konuşuyor)');
    }

    _convertEmbed(e) {
        const c = (s) => (typeof s === 'string' ? this._convertMarkup(s) : s);
        const out = Object.assign({}, e);
        if (out.description) out.description = c(out.description);
        if (out.title) out.title = c(out.title);
        if (Array.isArray(out.fields)) out.fields = out.fields.map((f) => Object.assign({}, f, { name: c(f.name), value: c(f.value) }));
        if (out.footer && out.footer.text) out.footer = Object.assign({}, out.footer, { text: c(out.footer.text) });
        return out;
    }

    /** Discord'a özgü işaretleri Voxnup karşılığına çevirir (kod blokları olduğu gibi kalır). */
    _convertMarkup(text) {
        const segs = String(text).split(/(```[\s\S]*?```|`[^`\n]*`)/);
        for (let i = 0; i < segs.length; i += 2) {
            segs[i] = segs[i]
                .replace(/<@!?(\d{15,21})>/g, (m, id) => {
                    const u = this.users.cache.get(id);
                    if (!u) return m;
                    return u._hasUsername ? '@' + u.username : (u.globalName || u.username);
                })
                .replace(/<@&(\d{15,21})>/g, (m, id) => {
                    for (const g of this.guilds.cache.values()) {
                        if (g.id === id) return '@everyone';
                        const r = g.roles.cache.get(id);
                        if (r && r.name) return '@' + r.name;
                    }
                    return m;
                })
                .replace(/<#(\d{15,21})>/g, (m, id) => { const ch = this.channels.cache.get(id); return ch ? '#' + (ch.name || 'oda') : m; })
                .replace(/<\/([\w-]+(?: [\w-]+){0,2}):\d+>/g, '/$1')
                .replace(/<a?:(\w+):\d+>/g, ':$1:')
                .replace(/<t:(-?\d+)(?::([tTdDfFR]))?>/g, (m, s, style) => fmtTimestamp(Number(s), style))
                .replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)(?: "[^"]*")?\)/g, '$1 ($2)')
                .replace(/^#{1,3} +(.+)$/gm, '**$1**')
                .replace(/^-# +/gm, '');
        }
        return segs.join('');
    }

    /** target: { roomKey } ya da { userKey } (özel mesaj). */
    _send(target, options) {
        let p;
        try { p = this._payload(options); } catch (e) { return Promise.reject(e); }
        if (!p.text && !p.poll && !p.embeds.length && !p.files.length && !(p.components && p.components.length)) return Promise.reject(compatError('boş mesaj gönderilemez', 'MessageEmpty'));
        const roomKey = target.roomKey || target.userKey;
        if (!roomKey) return Promise.reject(compatError('hedef oda bilinmiyor'));
        if (this._v1()) return this._sendV1(target.roomKey ? { roomKey } : { userKey: target.userKey }, p, '');
        return this._sendRaw(roomKey, p, '');
    }

    _edit(message, options) {
        let p;
        try { p = this._payload(options); } catch (e) { return Promise.reject(e); }
        // v1: verilmeyen alanlar korunur (yalnız bileşen düzenlemesi geçerli); boşluğu sunucu denetler.
        const partial = this._v1() && (p.components !== undefined || p.hasContent || p.hasEmbeds || p.files.length > 0);
        if (!partial && !p.text && !p.embeds.length && !p.files.length) return Promise.reject(compatError('mesaj boş bırakılamaz', 'MessageEmpty'));
        p.quoteKey = null;
        if (this._v1()) return this._sendV1({ roomKey: message._roomKey }, p, message._key);
        return this._sendRaw(message._roomKey, p, message._key);
    }

    /** discord.js gönderim yükü → SDK sendMessage/editMessage gövdesi. Düzenlemede yalnız verilen alanlar. */
    _bodyV1(p, edit) {
        const body = {};
        if (!edit || p.hasContent) body.content = p.text;
        if (!edit || p.hasEmbeds) body.embeds = p.embeds;
        if (p.components !== undefined) body.components = p.components;
        if (p.files && p.files.length) body.files = p.files;
        if (p.allowedMentions) body.allowedMentions = p.allowedMentions;
        if (!edit && p.quoteKey) body.replyTo = p.quoteKey;
        if (!edit && p.poll) body.poll = p.poll;
        return body;
    }

    /** Bot API v1 gönderimi: message.create / message.edit (DM: dm.create + message.create). */
    _sendV1(target, p, messageKey) {
        const t0 = Date.now();
        const body = this._bodyV1(p, !!messageKey);
        return this._v1call(messageKey ? 'message.edit' : 'message.create', (bot) => {
            if (messageKey) return bot.editMessage(messageKey, body);
            if (target.userKey) return bot.sendDirectMessage(target.userKey, body);
            return bot.sendMessage(body, target.roomKey);
        }).then((r) => {
            this.ws.ping = Date.now() - t0;
            const raw = r && r.message && r.message.raw;
            if (!raw) return this._messagesByKey.get(r && r.messageKey) || null;
            if (target.userKey && raw.room_id) this._dmRooms.set(raw.room_id, target.userKey);
            const old = messageKey ? this._messagesByKey.get(messageKey) : null;
            if (old) { old._patchV1(this._host._legacy.message(raw)); old.editedTimestamp = Date.now(); return old; }
            return this._messageFromV1(raw);
        });
    }

    _sendRaw(roomKey, payload, messageKey) {
        if (payload.files && payload.files.length) {
            // Önce REST ile yükle; dönen kayıtlar msg_send'e data.files olarak gider.
            return this._host.uploadAttachments(roomKey, payload.files).then((r) => {
                if (!r.ok) {
                    const e = new DiscordAPIError(r.error || 'Dosya yüklenemedi', 'uploadAttachment');
                    e.status = r.status || 0;
                    e.code = r.code;
                    throw e;
                }
                return this._sendRaw(roomKey, Object.assign({}, payload, { files: [], uploaded: r.files }), messageKey);
            });
        }
        const tempId = 'dj' + (++this._s.sendSeq) + '_' + Date.now();
        const data = { room_id: roomKey, message: payload.text, message_key: messageKey || '', data: { temp_id: tempId } };
        if (payload.quoteKey) data.data.quotation_message_key = payload.quoteKey;
        if (payload.embeds.length) data.embeds = payload.embeds;
        if (payload.uploaded && payload.uploaded.length) data.data.files = payload.uploaded;
        return new Promise((resolve, reject) => {
            const w = { tempId, roomKey, editKey: messageKey || '', payload, resolve, reject, t0: Date.now() };
            w.timer = setTimeout(() => {
                const i = this._sends.indexOf(w);
                if (i >= 0) this._sends.splice(i, 1);
                reject(compatError('mesaj onayı gelmedi (zaman aşımı)', 'VOXNUP_TIMEOUT'));
            }, SEND_TIMEOUT_MS);
            this._sends.push(w);
            if (!this._host.sendAction('msg_send', data, { counts: true, bypassAllowlist: true })) {
                this._sends.splice(this._sends.indexOf(w), 1);
                clearTimeout(w.timer);
                reject(compatError('Voxnup bağlantısı yok ya da mesaj sırası dolu', 'VOXNUP_NOT_CONNECTED'));
            }
        });
    }

    _deleteMessage(key, reason) {
        if (this._v1()) {
            return this._v1call('message.delete', (bot) => bot.request('message.delete', reason ? { message_id: key, reason: String(reason) } : { message_id: key })).then(() => {
                const m = this._messagesByKey.get(key);
                if (m) m._deleted = true;
            });
        }
        return this._request('msg_delete', { message_id: key }, {
            op: 'delete_message', match: (d) => d && d.message_id === key, timeoutMs: 5000,
        }).then(() => {
            const m = this._messagesByKey.get(key);
            if (m) m._deleted = true;
        });
    }

    /** Tepki ekler (remove: kaldırır). Voxnup tepkisi aç/kapa: zaten varsa tekrar gönderilmez. */
    _react(message, emoji, remove, userKey) {
        if (!message._key) return Promise.reject(compatError('mesajın kimliği yok'));
        if (this._v1()) return this._reactV1(message, emoji, remove, userKey);
        let mediaKey = null;
        let emojiKey = null;
        let name = null;
        if (emoji && typeof emoji === 'object') {
            if (emoji.id) mediaKey = this._ids.key(emoji.id, 'emoji');
            else name = emoji.name;
        } else {
            const s = String(emoji || '');
            const m = /^<a?:(\w+):(\d+)>$/.exec(s) || /^(\w+):(\d+)$/.exec(s);
            if (m) { mediaKey = this._ids.key(m[2], 'emoji'); name = m[1]; } else if (/^\d{15,21}$/.test(s)) mediaKey = this._ids.key(s, 'emoji');
            else name = s;
        }
        if (!mediaKey && name) emojiKey = this._emojiKeys.get(name) || null;
        if (!mediaKey && !emojiKey) {
            return rejectUnsupported(`Tepki ekleme (message.react): "${name || emoji}" emojisinin Voxnup kimliği henüz bilinmiyor `
                + '(bot bir emojiyi, biri o emojiyle bir mesaja tepki verdikten sonra kullanabilir)');
        }
        const snapId = mediaKey ? 'c:' + mediaKey : 'u:' + emojiKey;
        const snap = message._reactionSnap || this._reactionSnaps.get(message._key);
        const mine = !!(snap && snap.get(snapId) && snap.get(snapId).users.includes(this._host.userKey));
        const reaction = () => message.reactions.cache.find((r) => (mediaKey ? r.emoji._mediaKey === mediaKey : r.emoji.name === name))
            || new S.MessageReaction(this, message, new S.ReactionEmoji(this, { key: emojiKey, mediaKey, name }), null);
        if (mine !== !!remove) return Promise.resolve(reaction());
        const data = { message_id: message._key, room_id: message._roomKey, emoji_id: emojiKey || '' };
        if (mediaKey) data.channel_media_key = mediaKey;
        return this._request('addEmoji', data, {
            op: 'update_message', match: (d) => d && d.message_id === message._key, timeoutMs: 4000,
        }).then(() => reaction());
    }

    /**
     * Bot API v1 tepkisi: reaction.add / reaction.remove (idempotent; aç/kapa değil). Her emoji olur:
     * '👍', '<:ad:id>' (kanal emojisi; kimlik ya da Voxnup anahtarı), ReactionEmoji ya da { name, id }.
     */
    _reactV1(message, emoji, remove, userKey) {
        let input;
        if (emoji && typeof emoji === 'object') {
            input = {};
            const mk = emoji._mediaKey || (emoji.id ? this._ids.key(String(emoji.id), 'emoji') || String(emoji.id) : null);
            if (mk) input.id = mk;
            if (emoji.name) input.name = emoji.name;
        } else {
            const s = String(emoji || '');
            const m = /^<a?:(\w+):([^>]+)>$/.exec(s) || /^(\w+):(\d{15,21})$/.exec(s);
            if (m) input = { name: m[1], id: this._ids.key(m[2], 'emoji') || m[2] };
            else if (/^\d{15,21}$/.test(s)) input = { id: this._ids.key(s, 'emoji') || s };
            else input = { name: s };
        }
        if (!input.id && !input.name) return Promise.reject(compatError('emoji gerekli'));
        const op = remove ? 'reaction.remove' : 'reaction.add';
        return this._v1call(op, (bot) => (remove ? bot.unreact(message._key, input, userKey) : bot.react(message._key, input))).then(() => {
            const match = (r) => (input.id ? r.emoji._mediaKey === input.id : r.emoji.name === input.name);
            let reaction = message.reactions.cache.find(match);
            if (!reaction) {
                if (input.id) this._ids.id('emoji', input.id, input.name ? { n: input.name } : undefined);
                reaction = new S.MessageReaction(this, message, new S.ReactionEmoji(this, { mediaKey: input.id || null, name: input.name || null }), []);
                message.reactions.cache.set(reaction.emoji.id || reaction.emoji.name, reaction);
            }
            const me = this.user;
            if (me && !userKey) {
                if (remove) reaction.users.cache.delete(me.id); else reaction.users.cache.set(me.id, me);
            }
            return reaction;
        });
    }

    _timeout(member, ms, reason) {
        let secs = Math.ceil(ms / 1000);
        if (!Number.isFinite(secs) || secs <= 0) return this._removeTimeout(member);
        if (secs > 604800) return Promise.reject(compatError('Voxnup zaman aşımı en çok 7 gün olabilir', 'VOXNUP_RANGE'));
        if (secs < 60) { this._warn(`timeout: Voxnup zaman aşımı en az 60 saniye; ${secs} sn yerine 60 sn uygulandı.`); secs = 60; }
        const key = member.user._key;
        const gk = member.guild._key;
        if (this._v1()) {
            return this._v1call('member.timeout', (bot) => bot.timeoutMember(gk, key, secs, reason)).then((m) => {
                if (m && m.timeoutUntil !== undefined) member._timeoutUntil = m.timeoutUntil ? Date.parse(m.timeoutUntil) || null : null;
                return m;
            });
        }
        return this._request('timeout_user', { channel_key: gk, user_id: key, seconds: secs, reason: String(reason || '') }, {
            op: 'member_timed_out', match: (d) => d && d.user_id === key && (!d.channel_key || d.channel_key === gk),
        });
    }
    _removeTimeout(member, reason) {
        const key = member.user._key;
        const gk = member.guild._key;
        if (this._v1()) {
            return this._v1call('member.timeout', (bot) => bot.timeoutMember(gk, key, null, reason)).then((m) => { member._timeoutUntil = null; return m; });
        }
        return this._request('remove_timeout', { channel_key: gk, user_id: key }, {
            op: 'member_timeout_removed', match: (d) => d && d.user_id === key && (!d.channel_key || d.channel_key === gk),
        });
    }

    /** Üyenin kanal yetkilerini yükler (get_member_perms, kanal anahtarıyla). */
    _loadPerms(member, force) {
        if (!force && member._perms && Date.now() - member._permsAt < PERMS_TTL_MS) return Promise.resolve(member);
        const key = member.user._key;
        const gk = member.guild._key;
        const k = gk + '|' + key;
        const inflight = this._permLoads.get(k);
        if (inflight) return inflight;
        const load = this._v1()
            ? this._bot.request('member.permissions', { channel_id: gk, user_id: key }).then((r) => ({
                is_owner: r.is_owner, is_admin: r.is_admin, is_member: true, perms: r.permissions || [], rank: 0, timed_out: !!r.timed_out,
            }), (e) => {
                if (e && (e.code === 'not_member' || e.code === 'not_found')) return { is_owner: false, is_admin: false, is_member: false, perms: [], rank: 0 };
                throw this._apiErr(e, 'member.permissions');
            })
            : this._request('get_member_perms', { channel_key: gk, room_id: '', user_id: key }, {
                op: 'member_perms', match: (d) => d && d.user_id === key && (!d.channel_key || d.channel_key === gk), timeoutRejects: true,
            });
        const p = load.then((d) => {
            const flag = (v) => !!v && v !== '0' && v !== 'false';
            member._perms = { isOwner: flag(d.is_owner), isAdmin: flag(d.is_admin), isMember: flag(d.is_member), perms: Array.isArray(d.perms) ? d.perms : [], rank: Number(d.rank) || 0 };
            member._permsAt = Date.now();
            return member;
        }, (e) => {
            member._perms = { isOwner: false, isAdmin: false, isMember: false, perms: [], rank: -1, error: e };
            member._permsAt = Date.now();
            this._debug('üye yetkileri alınamadı (' + key + '): ' + (e && e.message));
            if (force) throw this._serverErr(e, 'get_member_perms');
            return member;
        }).finally(() => this._permLoads.delete(k));
        this._permLoads.set(k, p);
        return p;
    }

    _wantsPerms(kind, msg) {
        const p = this._cfg.prefetch;
        if (p === 'none') return false;
        if (kind === 'interaction') return true;
        if (p === 'interactions') return false;
        if (!msg.guild || !msg.author || msg.webhookId || (this.user && msg.author.id === this.user.id)) return false;
        if (p === 'all') return true;
        // auto: komuta benzeyen mesajlar (!ban, .kick, ?yardım, -sil...) ya da botu etiketleyenler
        const c = (msg.content || '').charAt(0);
        return (!!c && !/[\p{L}\p{N}\s]/u.test(c)) || (!!this.user && msg.mentions.users.has(this.user.id));
    }

    _registerCommands(defs, guildKey) {
        return this._whenReady().then(() => {
            if (!this._v1()) {
                for (const d of defs) {
                    const f = v1OnlyFeature(d);
                    if (f) unsupported(`${f} (/${d.name}; Bot API v1 sunucusu gerekir, bağlantı eski protokolü konuşuyor)`);
                }
            }
            return this._bot.registerCommands(defs, guildKey || '');
        }).then((r) => {
            if (r.changed) this._debug('Slash komutları kaydedildi: ' + (r.commands || []).map((x) => '/' + x.name).join(' '));
            return r;
        }, (e) => { throw e && e.code === 'VOXNUP_UNSUPPORTED' ? e : this._serverErr(e, 'app_commands_set'); });
    }
    _fetchCommands(guildKey) {
        return this._whenReady().then(() => this._bot.getRegisteredCommands(guildKey || ''))
            .then((r) => r, (e) => { throw this._serverErr(e, 'app_commands_get'); });
    }

    // ================================================================== bot protokolü (kanallar, üyeler, geçmiş, moderasyon)
    /** Botun kanallarını yükler; hata/zaman aşımında (eski sunucu) sessizce geçer. Promise<boolean> */
    _loadGuilds() {
        const timeout = new Promise((resolve) => { const t = setTimeout(() => resolve(null), GUILD_LOAD_TIMEOUT_MS); if (t.unref) t.unref(); });
        const load = this._bot.getChannels().then((list) => {
            const seen = new Set();
            for (const info of list) { this._applyGuild(info); seen.add(info.channelKey); }
            // Artık üyesi olmadığı kanallar önbellekten düşer.
            for (const g of Array.from(this.guilds.cache.values())) if (g._info && !seen.has(g._key)) this._dropGuild(g);
            return true;
        }, (e) => {
            this._debug('kanal listesi alınamadı (sunucu bot protokolünü desteklemiyor olabilir): ' + (e && e.message));
            return false;
        });
        return Promise.race([load, timeout]).then((r) => !!r);
    }

    _refreshGuild(guildKey) {
        return this._whenReady().then(() => this._bot.getChannel(guildKey)).then((info) => this._applyGuild(info), (e) => {
            throw this._serverErr(e, 'bot_channels_get');
        });
    }

    /** SDK kanal bilgisi (bot.getChannels) → Guild + odalar + kategoriler + roller. */
    _applyGuild(info) {
        const g = this._guild(info.channelKey, info.name);
        hidden(g, '_info', info);
        g.description = info.description || null;
        g.joinedTimestamp = info.joinedAt ? Date.parse(info.joinedAt) || null : null;
        for (const r of info.roles) g.roles._apply(r);
        const keepRooms = new Set();
        for (const c of info.categories) {
            const ch = this._channel(c.categoryKey, { type: ChannelType.GuildCategory, name: c.name, guildKey: g._key });
            ch.name = c.name;
            hidden(ch, '_info', { categoryKey: '', position: c.position, topic: '', nsfw: false, slowMode: 0, userLimit: 0, perms: [] });
            keepRooms.add(ch.id);
        }
        for (const r of info.rooms) {
            const type = r.type === 'voice' ? ChannelType.GuildVoice : r.type === 'stage' ? ChannelType.GuildStageVoice : ChannelType.GuildText;
            this._noteRoom(r.roomKey, g._key);
            const ch = this._channel(r.roomKey, { type, name: r.name, guildKey: g._key });
            if (r.name && ch.name !== r.name) { ch.name = r.name; this._ids.id('channel', r.roomKey, { n: r.name }); }
            hidden(ch, '_info', r);
            keepRooms.add(ch.id);
        }
        for (const t of info.threads) {
            this._noteRoom(t.roomKey, g._key);
            const ch = this._channel(t.roomKey, { type: ChannelType.PublicThread, name: t.name, parentKey: t.parentRoomKey, guildKey: g._key });
            ch.locked = !!t.locked;
            ch.messageCount = t.messageCount;
            keepRooms.add(ch.id);
        }
        // Görünmeyen (izni kalkan / silinen) odalar kanal önbelleğinden çıkar.
        for (const ch of Array.from(g.channels.cache.values())) if (ch._info && !keepRooms.has(ch.id)) g.channels.cache.delete(ch.id);
        // Botun kendi üye kaydı
        if (this.user) {
            const me = this._member(g, this.user);
            me._patch({ channel_nickname: info.nickname, joined_at: info.joinedAt, roles: info.myRoles, is_owner: info.isOwner });
            me._perms = { isOwner: info.isOwner, isAdmin: info.isAdmin, isMember: true, perms: info.perms, rank: info.rank };
            me._permsAt = Date.now();
        }
        return g;
    }

    _dropGuild(g) {
        this.guilds.cache.delete(g.id);
        for (const ch of g.channels.cache.values()) this.channels.cache.delete(ch.id);
        this._watched.delete(g._key);
        return g;
    }

    /** SDK üye kaydı → GuildMember (önbellekte). */
    _applyMember(guild, m) {
        const u = this._user(m.userKey, { nickname: m.nickname, username: m.username, photo: m.photo, is_bot: m.isBot });
        return this._member(guild, u)._patch(m);
    }

    _fetchMembers(guild, limit, keys, onePage) {
        const gk = guild._key;
        const out = new Collection();
        const add = (list) => { for (const m of list) { const mm = this._applyMember(guild, m); out.set(mm.id, mm); } };
        const fail = (e) => { throw this._serverErr(e, 'channel_members_get'); };
        if (keys) return this._bot.getMembers(gk, { userKeys: keys }).then((r) => { add(r.members); return out; }, fail);
        const page = (after) => this._bot.getMembers(gk, { limit: limit ? Math.min(1000, limit - out.size) : 1000, after }).then((r) => {
            if (guild._info) guild._info.memberCount = r.total;
            add(r.members);
            if (!r.next || onePage || (limit && out.size >= limit)) return out;
            return page(r.next);
        }, fail);
        return page(undefined);
    }

    /** Tek üyenin kaydını (takma ad, katılma, roller) yükler; yoksa/izin yoksa sessiz. */
    _loadMemberRecord(member, force) {
        if (!force && member._roleKeys) return Promise.resolve(member);
        return this._bot.getMember(member.guild._key, member.user._key).then((m) => {
            if (m) this._applyMember(member.guild, m);
            return member;
        }, (e) => { this._debug('üye kaydı alınamadı: ' + (e && e.message)); return member; });
    }

    _fetchBans(guild) {
        return this._bot.getBans(guild._key).then((list) => {
            const out = new Collection();
            for (const b of list) {
                const u = this._user(b.userKey, { nickname: b.nickname, username: b.username });
                out.set(u.id, { guild, user: u, reason: b.reason || null, partial: false, fetch() { return Promise.resolve(this); } });
            }
            guild.bans.cache = out;
            return out.clone();
        }, (e) => { throw this._serverErr(e, 'channel_bans_get'); });
    }

    _kick(guild, userKey) {
        return this._bot.kickMember(guild._key, userKey).then((r) => r, (e) => { throw this._serverErr(e, 'channel_member_kick'); });
    }
    _ban(guild, userKey, reason) {
        return this._bot.banMember(guild._key, userKey, reason || '').then((r) => {
            const u = this._user(userKey);
            guild.bans.cache.set(u.id, { guild, user: u, reason: reason || null, partial: false, fetch() { return Promise.resolve(this); } });
            return r;
        }, (e) => { throw this._serverErr(e, 'channel_member_ban'); });
    }
    _unban(guild, userKey) {
        return this._bot.unbanMember(guild._key, userKey).then((r) => {
            guild.bans.cache.delete(this._ids.id('user', userKey));
            return r;
        }, (e) => { throw this._serverErr(e, 'channel_member_unban'); });
    }

    /** Oda geçmişi → Collection<id, Message> (en yeniden eskiye); mesajlar önbelleğe girer. */
    _fetchMessages(channel, opts) {
        return this._whenReady().then(() => this._bot.getMessages(channel._key, opts)).then((r) => {
            const out = new Collection();
            for (const m of r.messages) {
                const d = Object.assign({}, this._legacyData(m.raw), { room_id: r.roomKey, channel_key: r.channelKey });
                if (r.parentRoomKey) { d.parent_room_id = r.parentRoomKey; d.thread_name = channel.name || ''; }
                let msg = this._messagesByKey.get(m.messageKey);
                if (!msg || msg.partial) {
                    msg = new S.Message(this, d);
                    this._cacheMessage(msg);
                }
                this._applyHistoryReactions(msg, m.reactions);
                out.set(msg.id, msg);
            }
            return out;
        }, (e) => { throw this._serverErr(e, 'room_messages_get'); });
    }

    _applyHistoryReactions(msg, list) {
        if (!list || !list.length) return;
        msg.reactions.cache.clear();
        for (const r of list) {
            if (r.emoji && r.emojiKey && !this._emojiKeys.has(r.emoji)) {
                this._emojiKeys.set(r.emoji, r.emojiKey);
                this._ids.id('emoji', 'u:' + r.emojiKey, { c: r.emoji });
            }
            const emoji = new S.ReactionEmoji(this, r.custom ? { mediaKey: r.custom } : { key: r.emojiKey, name: r.emoji });
            const reaction = new S.MessageReaction(this, msg, emoji, r.userKeys);
            msg.reactions.cache.set(emoji.id || emoji.name, reaction);
        }
    }

    // ================================================================== Bot API v1 yönetim yardımcıları (P1)
    /** Değeri izin verilen en yakın değere yuvarlar (değiştiyse uyarı). keepZero: 0 kendisi kalır. */
    _nearest(v, allowed, label, keepZero) {
        if (!Number.isFinite(v) || v < 0) throw compatError(`${label}: geçersiz değer (${v}); Voxnup değerleri: ${allowed.join(', ')}`, 'VOXNUP_RANGE');
        if (keepZero && v === 0) return 0;
        const list = keepZero ? allowed.filter((x) => x !== 0) : allowed;
        let best = list[0];
        for (const x of list) if (Math.abs(x - v) < Math.abs(best - v) || (Math.abs(x - v) === Math.abs(best - v) && x > best)) best = x;
        if (best !== v) this._warn(`${label}: Voxnup ${allowed.join(' / ')} değerlerini kabul eder; ${v} yerine ${best} kullanıldı.`);
        return best;
    }

    /** discord.js oda alanları → SDK createRoom/editRoom alanları. */
    _roomFields(guild, d, create) {
        const out = {};
        if (d.name !== undefined) out.name = String(d.name);
        if (d.topic !== undefined) out.topic = d.topic;
        if (d.nsfw !== undefined) out.nsfw = !!d.nsfw;
        if (d.rateLimitPerUser !== undefined && d.rateLimitPerUser !== null) {
            out.slowModeSeconds = this._nearest(Number(d.rateLimitPerUser), [0, 5, 10, 30, 60, 300, 600, 1800, 3600], 'rateLimitPerUser', true);
        }
        if (d.userLimit !== undefined && d.userLimit !== null) out.userLimit = Math.max(0, Math.min(99, Number(d.userLimit) || 0));
        if (d.bitrate !== undefined && d.bitrate !== null) out.bitrate = this._nearest(Number(d.bitrate), [64000, 80000, 96000], 'bitrate', false);
        if (d.parent !== undefined) {
            if (d.parent === null) out.categoryKey = null;
            else {
                const key = this._roomKeyOf(d.parent);
                if (!key) throw this._unknownId(typeof d.parent === 'object' ? d.parent.id : d.parent, 'kategori');
                out.categoryKey = key;
            }
        }
        if (d.position !== undefined && create) this._warn('channels.create: position Voxnup\'ta yok; oda kategorinin sonuna eklendi.');
        if (d.reason !== undefined) out.reason = d.reason;
        void guild;
        return out;
    }

    /**
     * discord.js izin kaydı ({ id, type, allow, deny }) → SDK kaydı { type: 'role'|'member', id: Voxnup anahtarı,
     * djsId, allow: [oda izinleri], deny }. id: Role, GuildMember, User, kimlik ya da Voxnup anahtarı.
     */
    _overwriteIn(guild, x) {
        const o = x || {};
        const target = o.id;
        const tid = target && typeof target === 'object' ? target.id : String(target || '');
        let type = o.type === undefined || o.type === null ? null : (o.type === 'member' || Number(o.type) === 1 ? 'member' : 'role');
        if (!type) {
            if (target instanceof S.Role || (guild && guild.roles.cache.has(tid))) type = 'role';
            else if (target instanceof S.GuildMember || target instanceof S.User || this._ids.key(tid, 'user')) type = 'member';
            else type = 'role';
        }
        let key;
        if (type === 'role') key = guild.roles._keyOf(target);
        else key = target && target.user ? target.user._key : (target && target._key) || this._ids.key(tid, 'user');
        if (!key) {
            if (typeof target === 'string' && !/^\d{15,21}$/.test(target)) key = target;
            else throw this._unknownId(tid, type === 'role' ? 'rol' : 'kullanıcı');
        }
        const warn = (miss) => this._warn(`permissionOverwrites: Voxnup'ta oda izni karşılığı yok (${miss.join(', ')}); atlandı.`);
        const conv = (v) => (v === undefined || v === null ? [] : toVoxnupPermList([v], 'room', warn));
        return { type, id: key, djsId: type === 'role' && tid === guild.id ? guild.id : (type === 'role' ? (guild.roles._byKey(key) || {}).id || tid : this._ids.id('user', key)), allow: conv(o.allow), deny: conv(o.deny) };
    }

    /** SDK oda kaydı (createRoom/editRoom) → kanal önbelleği. */
    _applyRoom(guild, room) {
        const type = S.roomTypeOf(room.type);
        this._noteRoom(room.roomKey, guild._key);
        const ch = this._channel(room.roomKey, { type, name: room.name, guildKey: guild._key, parentKey: undefined });
        if (room.name) { ch.name = room.name; this._ids.id('channel', room.roomKey, { n: room.name }); }
        hidden(ch, '_info', room);
        if (guild._info) {
            const list = guild._info.rooms;
            const i = list.findIndex((r) => r.roomKey === room.roomKey);
            if (i >= 0) list[i] = room; else list.push(room);
        }
        return ch;
    }
    _applyCategory(guild, cat) {
        const ch = this._channel(cat.categoryKey, { type: ChannelType.GuildCategory, name: cat.name, guildKey: guild._key });
        ch.name = cat.name;
        this._ids.id('channel', cat.categoryKey, { n: cat.name });
        hidden(ch, '_info', { categoryKey: '', position: cat.position, topic: '', nsfw: false, slowMode: 0, userLimit: 0, perms: [] });
        return ch;
    }

    _webhook(w) { return new S.Webhook(this, w); }
    _createWebhook(channel, options) {
        const need = this._needV1('Webhook oluşturma (createWebhook)');
        if (need) return need;
        const o = options || {};
        if (o.avatar) this._warn('createWebhook: Voxnup webhook\'unda avatar yok; yok sayıldı.');
        return this._v1call('webhook.create', (bot) => bot.createWebhook(channel._key, o.name, o.reason)).then((w) => this._webhook(w));
    }
    /** target: oda anahtarı ya da { channelKey } → Collection<id, Webhook> */
    _fetchWebhooks(target) {
        const need = this._needV1('Webhook listesi (fetchWebhooks)');
        if (need) return need;
        return this._v1call('webhook.list', (bot) => bot.getWebhooks(target)).then((list) => {
            const out = new Collection();
            for (const w of list) { const x = this._webhook(w); out.set(x.id, x); }
            return out;
        });
    }
    _editWebhook(webhook, options) {
        const o = options || {};
        const patch = { reason: o.reason };
        if (o.name !== undefined) patch.name = o.name;
        if (o.channel !== undefined) patch.roomKey = this._roomKeyOf(o.channel);
        if (o.avatar !== undefined) this._warn('webhook.edit: Voxnup webhook\'unda avatar yok; yok sayıldı.');
        return this._v1call('webhook.edit', (bot) => bot.editWebhook(webhook._key, patch)).then((w) => {
            const x = this._webhook(w);
            webhook.name = x.name;
            webhook.channelId = x.channelId;
            return webhook;
        });
    }
    /** Denetim kaydı (Bot API v1). options: { type (Voxnup kayıt türü adı), user, limit, before } */
    _fetchAuditLogs(guild, options) {
        const need = this._needV1('Denetim kaydı (fetchAuditLogs)');
        if (need) return need;
        const o = options || {};
        const q = {};
        if (typeof o.type === 'string') q.type = o.type;
        else if (o.type !== undefined && o.type !== null) this._warn('fetchAuditLogs: sayısal AuditLogEvent Voxnup\'ta yok; tür süzgeci için Voxnup kayıt türü adını verin (ör. \'room_deleted\').');
        if (o.user) {
            const key = this._ids.key(typeof o.user === 'object' ? o.user.id : String(o.user), 'user');
            if (!key) return Promise.reject(this._unknownId(typeof o.user === 'object' ? o.user.id : o.user, 'kullanıcı'));
            q.userKey = key;
        }
        if (o.limit) q.limit = Math.min(100, Math.max(1, Number(o.limit) || 50));
        if (o.before || o.after) this._warn('fetchAuditLogs: before/after desteklenmiyor; en yeni kayıtlar döndü.');
        return this._v1call('audit.list', (bot) => bot.getAuditLog(guild._key, q)).then((r) => new S.GuildAuditLogs(this, guild, r.entries));
    }

    // ================================================================== Voxnup olayları → discord.js olayları
    _onRaw(evt) {
        if (!evt) return;
        if (evt.status === 'error') { this._onServerError(evt); return; }
        const op = evt.operation;
        const d = evt.data;
        if (!op) return;
        if (op === 'user_data') { this._selfData = d || null; return; }
        // Bekleyen isteklerin onayı
        for (let i = 0; i < this._pending.length; i++) {
            const p = this._pending[i];
            if (p.op === op && (!p.match || p.match(d))) {
                this._pending.splice(i, 1);
                clearTimeout(p.timer);
                p.resolve(d);
                break;
            }
        }
        if (!d) return;
        switch (op) {
            case 'new_message': this._onNewMessage(d, false); break;
            case 'message_edited': this._onNewMessage(d, true); break;
            case 'delete_message': this._onDelete(d); break;
            case 'update_message': this._onReactions(d); break;
            case 'reaction_added': this._onReactionAdded(d); break;
            case 'msg_send_failed': this._onSendFailed(d); break;
            case 'typing_start': this._onTyping(d); break;
            case 'user_joined_to_room': this._onVoice(d.room_id, d.user, true); break;
            case 'user_leaved_to_room': this._onVoice(d.room_id, d.user, false); break;
            case 'bot_added_to_channel': {
                if (!d.channel_key) break;
                const g = this._guild(d.channel_key, d.channel_name);
                // Odalar ve roller yüklensin (eski sunucuda hata: olay yine yayınlanır).
                const ready = this._bot.getChannel(d.channel_key).then((info) => this._applyGuild(info), () => g);
                this._dispatch(() => ready.then(() => this.emit('guildCreate', g)));
                break;
            }
            case 'channel_member_joined': {
                const key = d.user_id || (d.user && (d.user.uid || d.user.id));
                if (!d.channel_key || !key || key === this._host.userKey) break;
                const u = this._user(key, d.user || undefined);
                const g = this._guild(d.channel_key);
                const m = this._member(g, u);
                if (d.joined_at || d.roles) m._patch({ joined_at: d.joined_at, channel_nickname: d.channel_nickname, roles: d.roles });
                if (g._info) g._info.memberCount++;
                this._dispatch(() => this.emit('guildMemberAdd', m));
                break;
            }
            case 'channel_member_left': this._onMemberLeft(d); break;
            case 'message_reaction': this._onMessageReaction(d); break;
            case 'user_activity': this._onPresence(d); break;
            default: break;
        }
    }

    _onMemberLeft(d) {
        const key = d.user_id || (d.user && (d.user.uid || d.user.id));
        if (!d.channel_key || !key) return;
        const g = this.guilds.cache.get(this._ids.id('guild', d.channel_key));
        if (key === this._host.userKey) {
            // Bot kanaldan ayrıldı / atıldı / yasaklandı.
            if (!g) return;
            this._dropGuild(g);
            this._dispatch(() => this.emit('guildDelete', g));
            return;
        }
        const guild = g || this._guild(d.channel_key);
        const u = this._user(key, d.user || undefined);
        const member = guild.members.cache.get(u.id) || new S.GuildMember(this, guild, u);
        guild.members.cache.delete(u.id);
        if (guild._info && guild._info.memberCount > 0) guild._info.memberCount--;
        if (d.kind === 'ban') guild.bans.cache.set(u.id, { guild, user: u, reason: null, partial: true, fetch() { return guild.bans.fetch(u); } });
        hidden(member, '_leaveKind', d.kind || null);
        this._dispatch(() => this.emit('guildMemberRemove', member));
        if (d.kind === 'ban') this._dispatch(() => this.emit('guildBanAdd', { guild, user: u, reason: null, partial: true }));
    }

    /** Sunucunun bota özel tepki olayı (kim, hangi emoji, eklendi/kaldırıldı). */
    _onMessageReaction(d) {
        if (!d.message_id) return;
        this._s.rxSeen = true;
        const userKey = d.user_id || (d.user && (d.user.id || d.user.uid));
        if (!userKey) return;
        if (d.emoji && d.emoji_key && !this._emojiKeys.has(d.emoji)) {
            this._emojiKeys.set(d.emoji, d.emoji_key);
            this._ids.id('emoji', 'u:' + d.emoji_key, { c: d.emoji });
        }
        if (d.custom) this._ids.id('emoji', d.custom);
        const msg = this._messagesByKey.get(d.message_id)
            || new S.Message(this, { message_key: d.message_id, room_id: d.room_id || '', channel_key: d.channel_key || '' }, { partial: true });
        const emoji = new S.ReactionEmoji(this, d.custom ? { mediaKey: d.custom } : { key: d.emoji_key || null, name: d.emoji || null });
        const reaction = msg.reactions.cache.find((r) => (d.custom ? r.emoji._mediaKey === d.custom : r.emoji.name === d.emoji))
            || new S.MessageReaction(this, msg, emoji, null);
        const user = this._user(userKey, d.user ? { nickname: d.user.nickname, username: d.user.username, is_bot: d.user.is_bot } : undefined);
        this._dispatch(() => this.emit(d.added ? 'messageReactionAdd' : 'messageReactionRemove', reaction, user, { type: 0, burst: false }));
    }

    _onServerError(evt) {
        const action = evt.action || '';
        const err = new DiscordAPIError(evt.message || 'Sunucu isteği reddetti', action);
        if (action === 'msg_send') {
            const w = this._sends.shift();
            if (w) { clearTimeout(w.timer); w.reject(err); return; }
        }
        const i = this._pending.findIndex((p) => p.action === action);
        if (i >= 0) {
            const p = this._pending.splice(i, 1)[0];
            clearTimeout(p.timer);
            p.reject(err);
            return;
        }
        // SDK'nın kendi istekleri (slash kaydı, etkileşim yanıtı) bunları kendisi reddeder.
        if (['app_commands_set', 'app_commands_get', 'interaction_respond'].includes(action)) return;
        this._warn(`Voxnup sunucusu isteği reddetti (${action || '?'}): ${evt.message || ''}`);
    }

    _onSendFailed(d) {
        const i = this._sends.findIndex((w) => !d.room_id || w.roomKey === d.room_id);
        const w = this._sends.splice(i >= 0 ? i : 0, 1)[0];
        const err = new DiscordAPIError('Mesaj reddedildi: ' + d.reason + (d.wait_seconds ? ` (${d.wait_seconds} sn bekleyin)` : ''), 'msg_send');
        err.reason = d.reason;
        err.retryAfter = d.wait_seconds || 0;
        if (w) { clearTimeout(w.timer); w.reject(err); } else this._warn(err.message);
    }

    _onNewMessage(d, edited) {
        const me = this._host.userKey;
        const self = !!me && d.sender_id === me;
        let w = null;
        if (self && d.temp_id) {
            const i = this._sends.findIndex((x) => x.tempId === d.temp_id);
            if (i >= 0) { w = this._sends.splice(i, 1)[0]; clearTimeout(w.timer); }
        }
        if (edited) {
            const cached = this._messagesByKey.get(d.message_key);
            let old;
            let now;
            if (cached) {
                old = Object.create(Object.getPrototypeOf(cached), Object.getOwnPropertyDescriptors(cached));
                cached.content = d.message_text === undefined || d.message_text === null ? cached.content : String(d.message_text);
                if (w && w.payload.embeds.length) cached.embeds = w.payload.embeds.map((e) => new Embed(e));
                else if (Array.isArray(d.embeds)) cached.embeds = d.embeds.map((e) => new Embed(e));
                if (Array.isArray(d.components)) cached._setComponents(d.components);
                cached.editedTimestamp = Date.now();
                now = cached;
            } else {
                now = new S.Message(this, d, { editedTimestamp: Date.now(), embeds: w ? w.payload.embeds : undefined });
                old = new S.Message(this, Object.assign({}, d, { message_text: undefined }), { partial: true });
                this._cacheMessage(now);
            }
            if (w) { this.ws.ping = Date.now() - w.t0; w.resolve(now); }
            this._dispatch(() => this.emit('messageUpdate', old, now));
            return;
        }
        // v1: botun kendi mesajı gönderim sonucuyla önbelleğe girmiş olabilir (aynı nesne kullanılır).
        const known = self ? this._messagesByKey.get(d.message_key) : null;
        const msg = known && !known.partial ? known : new S.Message(this, d, w ? { embeds: w.payload.embeds, quoteKey: w.payload.quoteKey } : undefined);
        if (msg !== known) this._cacheMessage(msg);
        if (w) { this.ws.ping = Date.now() - w.t0; w.resolve(msg); }
        this._dispatch(() => {
            const member = msg.member;
            const pre = member && this._wantsPerms('message', msg) ? this._loadPerms(member, false) : null;
            return Promise.resolve(pre).then(() => this.emit('messageCreate', msg));
        });
    }

    /** Bot API v1 toplu silme → messageDeleteBulk (discord.js gibi tek tek messageDelete yayınlanmaz). */
    _onBulkDelete(x) {
        const out = new Collection();
        for (const key of x.messageKeys) {
            let msg = this._messagesByKey.get(key);
            if (msg) {
                this._messagesByKey.delete(key);
                const c = this.channels.cache.get(msg.channelId);
                if (c) c.messages.cache.delete(msg.id);
            } else msg = new S.Message(this, { message_key: key, room_id: x.roomKey || '' }, { partial: true });
            msg._deleted = true;
            out.set(msg.id, msg);
        }
        const ch = this._channel(x.roomKey, { guildKey: x.channelKey || undefined });
        this._dispatch(() => this.emit('messageDeleteBulk', out, ch));
    }

    /** poll.vote_added → messagePollVoteAdd(answer, userId); önbellekteki anketin sayımı güncellenir. */
    _onPollVoteAdd(x) { this._onPollVote(x, true); }
    _onPollVoteRemove(x) { this._onPollVote(x, false); }
    _onPollVote(x, added) {
        if (!x.messageKey || !x.userKey) return;
        const msg = this._messagesByKey.get(x.messageKey)
            || new S.Message(this, { message_key: x.messageKey, room_id: x.roomKey || '', channel_key: x.channelKey || '' }, { partial: true });
        if (!msg.poll) msg.poll = new S.Poll(this, msg, null);
        let answer = msg.poll.answers.get(x.answerId);
        if (answer) answer.voteCount = Math.max(0, answer.voteCount + (added ? 1 : -1));
        else answer = new S.PollAnswer(this, msg.poll, { id: x.answerId, text: null, count: null });
        const userId = this._user(x.userKey).id;
        this._dispatch(() => this.emit(added ? 'messagePollVoteAdd' : 'messagePollVoteRemove', answer, userId));
    }
    /** poll.ended → messageUpdate (Discord'da anketin bitişi mesaj güncellemesiyle gelir; poll.resultsFinalized true). */
    _onPollEnd(x) {
        if (!x.messageKey || !x.poll) return;
        const cached = this._messagesByKey.get(x.messageKey);
        let old;
        let now;
        if (cached) {
            old = Object.create(Object.getPrototypeOf(cached), Object.getOwnPropertyDescriptors(cached));
            if (cached.poll) {
                const p = cached.poll;
                old.poll = new S.Poll(this, old, {
                    question: p.question.text, answers: p.answers.map((a) => ({ id: a.id, text: a.text, count: a.voteCount })),
                    multiple: p.allowMultiselect, expires_at: p.expiresAt ? p.expiresAt.toISOString() : null, closed: p.resultsFinalized,
                });
                p._patch(x.poll);
            } else cached.poll = new S.Poll(this, cached, x.poll);
            now = cached;
        } else {
            const d = { message_key: x.messageKey, room_id: x.roomKey || '', channel_key: x.channelKey || '' };
            old = new S.Message(this, d, { partial: true });
            now = new S.Message(this, d, { partial: true });
            now.poll = new S.Poll(this, now, x.poll);
        }
        this._dispatch(() => this.emit('messageUpdate', old, now));
    }

    /** reaction.cleared → messageReactionRemoveAll (emoji yoksa) ya da messageReactionRemoveEmoji. */
    _onReactionsCleared(x) {
        const msg = this._messagesByKey.get(x.messageKey) || new S.Message(this, { message_key: x.messageKey, room_id: x.roomKey || '' }, { partial: true });
        if (!x.emoji) {
            const removed = msg.reactions.cache.clone();
            msg.reactions.cache.clear();
            this._dispatch(() => this.emit('messageReactionRemoveAll', msg, removed));
            return;
        }
        const e = x.emoji;
        const match = (r) => (e.id ? r.emoji._mediaKey === e.id : r.emoji.name === e.name);
        let reaction = msg.reactions.cache.find(match);
        if (reaction) msg.reactions.cache.delete(reaction.emoji.id || reaction.emoji.name);
        else reaction = new S.MessageReaction(this, msg, new S.ReactionEmoji(this, { mediaKey: e.id || null, name: e.name || null }), []);
        this._dispatch(() => this.emit('messageReactionRemoveEmoji', reaction));
    }

    /** presence.updated (presence intent'i; discord.js GatewayIntentBits.GuildPresences). */
    _onPresenceV1(p) {
        if (!p.userKey) return;
        const u = this._user(p.userKey);
        const old = this._presences.get(p.userKey) || null;
        const a = p.activity;
        const activities = [];
        if (a && a.text) {
            if (a.type === 'custom') activities.push(new S.Activity({ name: 'Custom Status', type: 4, state: a.text }));
            else activities.push(new S.Activity({ name: a.text, type: a.type === 'listening' ? 2 : 0 }));
        }
        const next = new S.Presence(this, { userId: u.id, status: p.status || 'offline', activities });
        this._presences.set(p.userKey, next);
        this._dispatch(() => this.emit('presenceUpdate', old, next));
    }

    /** automod.triggered → autoModerationActionExecution (moderation intent'i). */
    _onAutomod(x) {
        const guild = this._guild(x.channelKey);
        const exec = new S.AutoModerationActionExecution(this, guild, x);
        this._dispatch(() => this.emit('autoModerationActionExecution', exec));
    }

    /** audit.created → guildAuditLogEntryCreate (moderation intent'i). */
    _onAuditEntry(entry, x) {
        const guild = this._guild(x.channelKey);
        const e = new S.GuildAuditLogsEntry(this, guild, entry, Date.now() % 100000);
        this._dispatch(() => this.emit('guildAuditLogEntryCreate', e, guild));
    }

    _onDelete(d) {
        const key = d.message_id;
        if (!key || d.bulk) return;
        let msg = this._messagesByKey.get(key);
        if (msg) {
            msg._deleted = true;
            this._messagesByKey.delete(key);
            const ch = this.channels.cache.get(msg.channelId);
            if (ch) ch.messages.cache.delete(msg.id);
        } else {
            msg = new S.Message(this, { message_key: key, room_id: d.room_id || '' }, { partial: true });
            msg._deleted = true;
        }
        this._dispatch(() => this.emit('messageDelete', msg));
    }

    _onTyping(d) {
        if (!d.user_id || d.user_id === this._host.userKey || !d.room_id) return;
        const u = this._user(d.user_id, { nickname: d.nickname });
        const ch = this._channel(d.room_id, {});
        this._dispatch(() => this.emit('typingStart', new S.Typing(this, ch, u)));
    }

    _onVoice(roomKey, user, joined) {
        if (!user || !roomKey) return;
        const key = user.uid || user.id || user.user_id;
        if (!key) return;
        const guildKey = this._roomGuild.get(roomKey);
        if (!guildKey) {
            this._debug(`ses olayı atlandı: odanın kanalı (guild) bilinmiyor (${roomKey})`);
            return;
        }
        const guild = this._guild(guildKey);
        const u = this._user(key, user);
        const member = this._member(guild, u);
        this._channel(roomKey, { type: ChannelType.GuildVoice, guildKey });
        const prev = this._voiceRooms.get(key) || null;
        const next = joined ? roomKey : (prev === roomKey ? null : prev);
        const prevFlags = this._voiceFlags.get(key);
        if (next) {
            this._voiceRooms.set(key, next);
            if (user.muted !== undefined) this._voiceFlags.set(key, { muted: user.muted, deafed: user.deafed, muted_on_server: user.muted_on_server, deafened_on_server: user.deafened_on_server });
        } else {
            this._voiceRooms.delete(key);
            this._voiceFlags.delete(key);
        }
        if (prev === next) return;
        const oldState = new S.VoiceState(this, guild, member, prev, prevFlags);
        const newState = new S.VoiceState(this, guild, member, next, this._voiceFlags.get(key));
        this._dispatch(() => this.emit('voiceStateUpdate', oldState, newState));
    }

    _onPresence(d) {
        if (!d.user_id) return;
        const u = this._user(d.user_id);
        const old = this._presences.get(d.user_id) || null;
        const p = d.presence || null;
        const activities = p && p.has_activity && p.presence_text ? [new S.Activity({ name: p.presence_text, type: 0 })] : [];
        if (d.status_text && d.status_text.text && Number(d.status) !== 5) activities.push(new S.Activity({ name: 'Custom Status', type: 4, state: d.status_text.text }));
        const next = new S.Presence(this, { userId: u.id, status: S.VOX_TO_STATUS[Number(d.status)] || 'offline', activities });
        this._presences.set(d.user_id, next);
        this._dispatch(() => this.emit('presenceUpdate', old, next));
    }

    // --- tepkiler
    _learnEmoji(row) {
        if (!row) return;
        if (Number(row.is_custom) === 1 && row.channel_media_key) this._ids.id('emoji', row.channel_media_key);
        else if (row.emoji && row.emoji_char && !this._emojiKeys.has(row.emoji_char)) {
            this._emojiKeys.set(row.emoji_char, row.emoji);
            this._ids.id('emoji', 'u:' + row.emoji, { c: row.emoji_char });
        }
    }

    _onReactions(d) {
        const key = d.message_id;
        if (!key) return;
        let rows = [];
        try { rows = (typeof d.reactions === 'string' ? JSON.parse(d.reactions) : d.reactions || {}).reactions || []; } catch (_) { rows = []; }
        const snap = new Map();
        for (const r of rows) {
            this._learnEmoji(r);
            const custom = Number(r.is_custom) === 1;
            const id = custom ? 'c:' + r.channel_media_key : 'u:' + r.emoji;
            snap.set(id, { row: r, custom, users: String(r.reaction_user_keys || '').split(',').filter(Boolean) });
        }
        const msg = this._messagesByKey.get(key);
        let prev;
        if (msg) prev = msg._reactionSnap || new Map();
        else {
            prev = this._reactionSnaps.get(key);
            this._reactionSnaps.set(key, snap);
            if (this._reactionSnaps.size > 2000) this._reactionSnaps.delete(this._reactionSnaps.keys().next().value);
            if (!prev) return; // ilk görüş: fark çıkarılamaz
        }
        const target = msg || new S.Message(this, { message_key: key, room_id: d.room_id || '' }, { partial: true });
        if (msg) msg._reactionSnap = snap;
        const emojiOf = (e) => new S.ReactionEmoji(this, e.custom ? { mediaKey: e.row.channel_media_key, name: e.row.emoji_name || null } : { key: e.row.emoji, name: e.row.emoji_char || null });
        // Önbellekteki tepkileri güncelle
        target.reactions.cache.clear();
        for (const e of snap.values()) {
            const r = new S.MessageReaction(this, target, emojiOf(e), e.users);
            target.reactions.cache.set(r.emoji.id || r.emoji.name, r);
        }
        const skipAdds = !msg && this._ownMsgKeys.has(key); // botun eski mesajı: eklemeler reaction_added ile geldi
        const events = [];
        for (const [id, e] of snap) {
            const before = prev.get(id);
            const beforeUsers = before ? before.users : [];
            if (!skipAdds) for (const u of e.users) if (!beforeUsers.includes(u)) events.push(['messageReactionAdd', e, u]);
        }
        for (const [id, e] of prev) {
            const after = snap.get(id);
            const afterUsers = after ? after.users : [];
            for (const u of e.users) if (!afterUsers.includes(u)) events.push(['messageReactionRemove', e, u]);
        }
        this._fallbackReactionEvents(() => {
            for (const [name, e, userKey] of events) {
                const reaction = target.reactions.cache.find((r) => (e.custom ? r.emoji._mediaKey === e.row.channel_media_key : r.emoji._key === e.row.emoji))
                    || new S.MessageReaction(this, target, emojiOf(e), []);
                const user = this._user(userKey);
                this._dispatch(() => this.emit(name, reaction, user, { type: 0, burst: false }));
            }
        });
    }

    /**
     * Eski yol (update_message farkı / reaction_added): yeni sunucu her tepki için message_reaction
     * gönderir; o görüldüyse eski yoldan olay yayınlanmaz (çift olay olmasın). Henüz görülmediyse kısa
     * süre beklenir: aynı tepkinin message_reaction'ı update_message'tan hemen sonra gelir.
     */
    _fallbackReactionEvents(fn) {
        if (this._s.rxSeen) return;
        const t = setTimeout(() => { if (!this._s.rxSeen && !this._s.destroyed) fn(); }, REACTION_FALLBACK_MS);
        if (t.unref) t.unref();
    }

    /** Yalnız mesaj sahibine (bota) gelir: önbellekte olmayan (eski) bot mesajlarına tepki. */
    _onReactionAdded(d) {
        const key = d.message_id;
        if (!key || this._messagesByKey.has(key)) return;
        this._ownMsgKeys.add(key);
        if (this._ownMsgKeys.size > 2000) this._ownMsgKeys.delete(this._ownMsgKeys.values().next().value);
        const msg = new S.Message(this, { message_key: key, room_id: d.room_id || '', channel_key: d.channel_key || '', sender_id: this._host.userKey }, { partial: true });
        const custom = d.custom || null;
        const emoji = new S.ReactionEmoji(this, custom
            ? { mediaKey: custom.key || custom.media_key || null, name: custom.name || null }
            : { name: d.emoji || null, key: this._emojiKeys.get(d.emoji) || null });
        const userKey = d.user && (d.user.key || d.user.uid || d.user.id);
        if (!userKey) return;
        const user = this._user(userKey, { nickname: d.user.nickname, photo: d.user.photo });
        const reaction = new S.MessageReaction(this, msg, emoji, null);
        this._fallbackReactionEvents(() => this._dispatch(() => this.emit('messageReactionAdd', reaction, user, { type: 0, burst: false })));
    }

    // --- etkileşimler
    /**
     * SDK etkileşim bağlamı → discord.js etkileşimi (ChatInputCommandInteraction, sağ tık komutları,
     * ButtonInteraction, StringSelectMenuInteraction, ModalSubmitInteraction, AutocompleteInteraction).
     */
    _onInteraction(ctx) {
        const it = S.createInteraction(this, ctx);
        const kind = ctx.type || 'command';
        const waiting = kind === 'modal_submit' && this._modalWaiters.length > 0;
        if (this.listenerCount('interactionCreate') === 0 && !waiting) {
            if (kind === 'autocomplete') ctx.respond([]);
            else if (kind === 'component') ctx.deferUpdate();
            else if (kind === 'modal_submit') ctx.reply('❓ Bu bot bu formu karşılamıyor.', { ephemeral: true });
            else ctx.reply('❓ Bu bot /' + ctx.command + ' komutunu karşılamıyor.', { ephemeral: true });
            return;
        }
        this._dispatch(() => {
            const pre = it.member && kind !== 'autocomplete' && this._wantsPerms('interaction') ? this._loadPerms(it.member, false) : null;
            return Promise.resolve(pre).then(() => {
                if (kind === 'modal_submit') this._settleModalWaiters(it);
                this.emit('interactionCreate', it);
            });
        });
    }

    /** awaitModalSubmit bekleyicisi: aynı kullanıcıdan süzgeçten geçen ilk form gönderimi. */
    _awaitModal(userId, options) {
        const o = options || {};
        return new Promise((resolve, reject) => {
            const w = { userId, filter: typeof o.filter === 'function' ? o.filter : null, resolve, reject, timer: null };
            if (o.time) {
                w.timer = setTimeout(() => {
                    const i = this._modalWaiters.indexOf(w);
                    if (i >= 0) this._modalWaiters.splice(i, 1);
                    reject(new DiscordjsError('Collector received no interactions before ending with reason: time', 'InteractionCollectorError'));
                }, o.time);
                if (w.timer.unref) w.timer.unref();
            }
            this._modalWaiters.push(w);
        });
    }
    _settleModalWaiters(it) {
        for (const w of this._modalWaiters.slice()) {
            if (w.userId !== it.user.id) continue;
            let ok = true;
            if (w.filter) { try { ok = !!w.filter(it); } catch (e) { ok = false; this._listenerError('awaitModalSubmit', e); } }
            if (!ok) continue;
            this._modalWaiters.splice(this._modalWaiters.indexOf(w), 1);
            clearTimeout(w.timer);
            w.resolve(it);
        }
    }
}

module.exports = { Client, ClientApplication, activeClients, parseVoxnupToken, DJS_VERSION, EmbedBuilder };
