'use strict';
/**
 * discord.js yapıları (User, Guild, GuildMember, kanallar, Message, etkileşimler...) Voxnup
 * verisinin üstünde. Kavram eşlemesi:
 *   Discord sunucusu (guild)  = Voxnup kanalı      (channel_key)
 *   Discord kanalı (channel)  = Voxnup odası       (room_id / room key; DM ve konu başlığı dahil)
 *   kimlikler                 = Voxnup anahtarlarından türetilen snowflake'ler (util/snowflake.js)
 * İstemciye özgü işler (gönderim, sunucuya istek, önbellek) client.js'tedir; buradaki sınıflar
 * onları client._xxx üzerinden çağırır.
 */
const { EventEmitter } = require('events');
const { Collection } = require('./util/collection');
const { SnowflakeUtil } = require('./util/snowflake');
const {
    ChannelType, InteractionType, ApplicationCommandType, ApplicationCommandOptionType, MessageType, ActivityType, ComponentType, OverwriteType,
    resolveColor,
} = require('./util/constants');
const { PermissionsBitField, MessageFlagsBitField, isEphemeral, fromVoxnupPermList } = require('./util/bitfield');
const {
    Embed, VOX_TYPE_TO_OPT, toVoxnupModal, fromVoxnupComponent, wrapComponent, commandTypeOf, requiredPermOf,
} = require('./builders');
const {
    DiscordjsError, DiscordjsTypeError, compatError, unsupported, rejectUnsupported, unsupportedMethods, unsupportedGetters,
} = require('./util/errors');

const hidden = (obj, name, value) => Object.defineProperty(obj, name, { value, enumerable: false, writable: true, configurable: true });

class Base {
    constructor(client) { hidden(this, 'client', client); }
    get createdTimestamp() {
        if (this._createdTs !== undefined) return this._createdTs;
        return this.id ? SnowflakeUtil.timestampFrom(this.id) : null;
    }
    set createdTimestamp(v) { hidden(this, '_createdTs', v); }
    get createdAt() { const t = this.createdTimestamp; return t === null ? null : new Date(t); }
    valueOf() { return this.id; }
}

// ================================================================== kullanıcılar
const STATUS_TO_VOX = Object.freeze({ online: 1, idle: 2, dnd: 3, invisible: 4, offline: 4 });
const VOX_TO_STATUS = Object.freeze({ 0: 'offline', 1: 'online', 2: 'idle', 3: 'dnd', 4: 'offline', 5: 'online' });

class User extends Base {
    constructor(client, key, data) {
        super(client);
        hidden(this, '_key', key);
        this.id = client._ids.id('user', key);
        this.bot = false;
        this.system = false;
        this.discriminator = '0';
        this.username = null;
        this.globalName = null;
        this.avatar = null;
        this.banner = undefined;
        this.accentColor = undefined;
        this.flags = null;
        hidden(this, '_hasUsername', false);
        if (data) this._patch(data);
    }
    _patch(d) {
        if (d.username) { this.username = String(d.username); this._hasUsername = true; }
        else if (!this.username && (d.nickname || d.displayName)) this.username = String(d.nickname || d.displayName);
        if (d.nickname) this.globalName = String(d.nickname);
        if (d.photo) this.avatar = String(d.photo);
        if (d.is_bot !== undefined) this.bot = !!d.is_bot && d.is_bot !== '0';
        else if (d.bot !== undefined) this.bot = !!d.bot;
        if (this.username === null) this.username = this._key;
        const info = { u: this._hasUsername ? this.username : undefined, n: this.globalName || undefined };
        this.client._ids.id('user', this._key, info);
        return this;
    }
    get partial() { return !this._hasUsername && !this.globalName; }
    get displayName() { return this.globalName || this.username; }
    get tag() { return this.username; }
    get hexAccentColor() { return null; }
    get defaultAvatarURL() { return this.client._cdn('/user/' + encodeURIComponent(this._key)); }
    get dmChannel() { return this.client.channels.cache.get(this.client._ids.id('channel', this._key)) || null; }
    /** Voxnup anahtarı (kimliğin kaynağı). */
    get voxnupKey() { return this._key; }
    avatarURL() { return this.avatar; }
    displayAvatarURL() { return this.avatar || this.defaultAvatarURL; }
    bannerURL() { return null; }
    avatarDecorationURL() { return null; }
    toString() { return `<@${this.id}>`; }
    equals(u) { return !!u && u.id === this.id && u.username === this.username && u.globalName === this.globalName; }
    fetch() { return Promise.resolve(this); }
    fetchFlags() { return rejectUnsupported('Kullanıcı rozetleri (fetchFlags)'); }
    send(options) { return this.client._send({ userKey: this._key }, options); }
    createDM() { return Promise.resolve(this.client._dmChannel(this)); }
    deleteDM() { return Promise.resolve(this.dmChannel); }
    toJSON() {
        return { id: this.id, username: this.username, globalName: this.globalName, discriminator: '0', bot: this.bot, avatar: this.avatar };
    }
}

class ClientUser extends User {
    constructor(client, key, data) {
        super(client, key, data);
        this.bot = true;
        this.verified = true;
        this.mfaEnabled = false;
        hidden(this, '_presence', { status: 'online', activities: [] });
    }
    get presence() { return new Presence(this.client, { userId: this.id, status: this._presence.status, activities: this._presence.activities }); }
    setPresence(data) {
        const d = data || {};
        const bot = this.client._bot;
        if (d.status !== undefined) {
            const s = STATUS_TO_VOX[d.status];
            if (s === undefined) throw compatError('bilinmeyen durum: ' + d.status + " (online | idle | dnd | invisible)");
            bot.setStatus(s);
            this._presence.status = d.status;
        }
        if (d.activities !== undefined) {
            const list = (Array.isArray(d.activities) ? d.activities : [d.activities]).filter(Boolean);
            const a = list[0];
            const text = a ? (a.type === ActivityType.Custom ? (a.state || a.name) : a.name) : '';
            if (text) bot.setPresence(String(text)); else bot.clearPresence();
            this._presence.activities = list.map((x) => new Activity(x));
        }
        return this.presence;
    }
    setActivity(name, options) {
        if (name && typeof name === 'object') return this.setPresence({ activities: [name] });
        return this.setPresence({ activities: name ? [Object.assign({ name: String(name), type: ActivityType.Playing }, options || {})] : [] });
    }
    setStatus(status) { return this.setPresence({ status }); }
    setAFK(afk) { return this.setPresence({ status: afk === false ? 'online' : 'idle' }); }
    /** Avatar: dosya yolu, http(s) adresi, data: adresi ya da Buffer. Sınır: 10 dakikada 2. */
    setAvatar(avatar) {
        if (avatar === null) return this.client._bot.removeAvatar().then(() => this);
        const src = Buffer.isBuffer(avatar) ? avatar.toString('base64') : String(avatar || '');
        return this.client._bot.setAvatar(src).then((r) => { if (r && r.photo) this.avatar = r.photo; return this; });
    }
    edit(data) {
        const d = data || {};
        if (d.username !== undefined || d.banner !== undefined) return rejectUnsupported('Bot adını/afişini değiştirme (ClientUser.edit; developer.voxnup.com üzerinden yapılır)');
        return d.avatar !== undefined ? this.setAvatar(d.avatar) : Promise.resolve(this);
    }
}
unsupportedMethods(ClientUser.prototype, {
    setUsername: 'Bot adını değiştirme (setUsername; developer.voxnup.com üzerinden yapılır)',
    setBanner: 'Bot afişini değiştirme (setBanner)',
});

class Activity {
    constructor(a) {
        this.name = a.name || '';
        this.type = a.type === undefined ? ActivityType.Playing : a.type;
        this.url = a.url || null;
        this.state = a.state || null;
        this.details = a.details || null;
        this.createdTimestamp = Date.now();
    }
    toString() { return this.name; }
}

class Presence extends Base {
    constructor(client, d) {
        super(client);
        this.userId = d.userId;
        this.guild = d.guild || null;
        this.status = d.status || 'offline';
        this.activities = d.activities || [];
        this.clientStatus = d.status && d.status !== 'offline' ? { desktop: d.status } : null;
    }
    get user() { return this.client.users.cache.get(this.userId) || null; }
    get member() { return this.guild ? this.guild.members.cache.get(this.userId) || null : null; }
    equals(p) { return !!p && p.status === this.status && JSON.stringify(p.activities) === JSON.stringify(this.activities); }
}

// ================================================================== kanal (guild), roller, üyeler
class Guild extends Base {
    constructor(client, key, name) {
        super(client);
        hidden(this, '_key', key);
        this.id = client._ids.id('guild', key, name ? { n: name } : undefined);
        this.name = name || null;
        this.available = true;
        this.icon = null;
        this.description = null;
        this.features = [];
        this.preferredLocale = 'tr';
        this.shardId = 0;
        const M = require('./managers');
        this.members = new M.GuildMemberManager(client, this);
        this.channels = new M.GuildChannelManager(client, this);
        this.roles = new M.RoleManager(client, this);
        this.commands = new M.GuildApplicationCommandManager(client, this);
        this.bans = new M.GuildBanManager(client, this);
        this.invites = new M.GuildInviteManager(client, this);
        this.emojis = new M.GuildEmojiManager(client, this);
        this.joinedTimestamp = null;
        hidden(this, '_info', null);
    }
    /** Bot protokolü kanal bilgisi (client._applyGuild doldurur). */
    _need(what) {
        if (!this._info) {
            return unsupported(`${what}: kanal bilgisi yüklenmedi (sunucu bot protokolünü desteklemiyor olabilir; await guild.fetch() deneyin)`);
        }
        return this._info;
    }
    get memberCount() { return this._need('Guild.memberCount').memberCount; }
    /** @voxnup/bot/discord/voice joinVoiceChannel({ adapterCreator: guild.voiceAdapterCreator }) için. */
    get voiceAdapterCreator() {
        const client = this.client;
        const fn = () => ({ sendPayload: () => false, destroy: () => {} });
        hidden(fn, '_voxnupClient', client);
        hidden(fn, '_voxnupGuildKey', this._key);
        return fn;
    }
    get ownerId() { const k = this._need('Guild.ownerId').ownerKey; return k ? this.client._ids.id('user', k) : null; }
    get afkChannelId() { const k = this._info && this._info.afkRoomKey; return k ? this.client._ids.id('channel', k) : null; }
    get afkChannel() { const id = this.afkChannelId; return id ? this.client.channels.cache.get(id) || null : null; }
    get afkTimeout() { return this._info && this._info.afkTimeout > 0 ? this._info.afkTimeout : 0; }
    get systemChannelId() { const k = this._info && this._info.welcomeRoomKey; return k ? this.client._ids.id('channel', k) : null; }
    get systemChannel() { const id = this.systemChannelId; return id ? this.client.channels.cache.get(id) || null : null; }
    get nsfwLevel() { return this._info && this._info.isAgeRestricted ? 3 : 0; }
    get joinedAt() { return this.joinedTimestamp ? new Date(this.joinedTimestamp) : null; }
    _setName(name) {
        if (name && name !== this.name) { this.name = name; this.client._ids.id('guild', this._key, { n: name }); }
    }
    get voxnupKey() { return this._key; }
    get partial() { return !this.name; }
    get shard() { return { id: 0, ping: this.client.ws.ping }; }
    get nameAcronym() { return (this.name || '').split(/\s+/).map((w) => w[0] || '').join(''); }
    get large() { return false; }
    iconURL() { return (this._info && this._info.photo) || null; }
    bannerURL() { return (this._info && this._info.banner) || null; }
    splashURL() { return null; }
    toString() { return this.name || ''; }
    /** Kanal bilgisini (odalar, roller, üye sayısı) sunucudan yeniler. */
    fetch() { return this.client._refreshGuild(this._key).then(() => this); }
    fetchOwner(options) {
        const id = this.ownerId;
        return id ? this.members.fetch(Object.assign({}, options, { user: id })) : Promise.reject(compatError('kanal sahibi bilinmiyor'));
    }
    /** Denetim kaydı (Bot API v1; view_audit_log). options: { type (Voxnup kayıt türü adı), user, limit, before } */
    fetchAuditLogs(options) { return this.client._fetchAuditLogs(this, options); }
    /** Kanalın webhook'ları (Bot API v1; manage_webhooks). */
    fetchWebhooks() { return this.client._fetchWebhooks({ channelKey: this._key }); }
    /** Davetler (Bot API v1) — guild.invites.fetch() ile aynı. */
    fetchInvites() { return this.invites.fetch(); }
    toJSON() { return { id: this.id, name: this.name }; }
}
unsupportedGetters(Guild.prototype, {
    rulesChannel: 'Kurallar odası (Guild.rulesChannel)',
    stickers: 'Çıkartmalar (Guild.stickers)',
    scheduledEvents: 'Etkinlikler (Guild.scheduledEvents)',
    autoModerationRules: 'AutoMod kuralları (Guild.autoModerationRules)',
    voiceStates: 'Ses durumları listesi (Guild.voiceStates; voiceStateUpdate olayını kullanın)',
});
unsupportedMethods(Guild.prototype, {
    leave: 'Kanaldan ayrılma (Guild.leave)', edit: 'Kanal ayarlarını düzenleme (Guild.edit)',
    setName: 'Kanal adını değiştirme (Guild.setName)', setIcon: 'Kanal simgesi (Guild.setIcon)', fetchIntegrations: 'Entegrasyonlar (fetchIntegrations)',
    delete: 'Kanalı silme (Guild.delete)', fetchPreview: 'Kanal önizlemesi (fetchPreview)',
});

class Role extends Base {
    constructor(client, guild, key, data) {
        super(client);
        const d = data || {};
        this.guild = guild;
        hidden(this, '_key', key);
        const everyone = !!d.everyone || key === '@everyone';
        this.id = everyone && guild ? guild.id : client._ids.id('role', key, d.name ? { n: d.name, g: guild && guild._key } : undefined);
        this.name = everyone ? '@everyone' : (d.name || null);
        this.color = typeof d.color === 'number' ? d.color : (/^#?[0-9a-f]{6}$/i.test(String(d.color || '')) ? parseInt(String(d.color).replace('#', ''), 16) : 0);
        this.managed = false;
        this.mentionable = d.mentionable !== undefined ? !!d.mentionable : !everyone;
        this.hoist = !!d.hoist;
        this.icon = null;
        this.unicodeEmoji = null;
        hidden(this, '_position', typeof d.position === 'number' ? d.position : null);
        hidden(this, '_perms', Array.isArray(d.perms) ? d.perms : null);
    }
    _patch(d) {
        if (d.name && this.id !== (this.guild && this.guild.id)) this.name = d.name;
        if (d.color !== undefined) this.color = /^#?[0-9a-f]{6}$/i.test(String(d.color || '')) ? parseInt(String(d.color).replace('#', ''), 16) : 0;
        if (d.hoist !== undefined) this.hoist = !!d.hoist;
        if (d.mentionable !== undefined) this.mentionable = !!d.mentionable;
        if (typeof d.position === 'number') this._position = d.position;
        if (Array.isArray(d.perms)) this._perms = d.perms;
        return this;
    }
    get hexColor() { return '#' + this.color.toString(16).padStart(6, '0'); }
    get editable() { return false; }
    /** Voxnup rol sırası (büyük olan üstte; @everyone 0). */
    get position() { return this._position === null ? unsupported('Rol sırası (Role.position; kanal bilgisi yüklenmedi)') : this._position; }
    get rawPosition() { return this.position; }
    get permissions() {
        if (!this._perms) return unsupported('Rol izinleri (Role.permissions; kanal bilgisi yüklenmedi)');
        return PermissionsBitField.fromVoxnup({ isAdmin: this._perms.includes('administrator'), perms: this._perms });
    }
    /** Önbellekteki (yüklenmiş) üyelerden bu role sahip olanlar. */
    get members() {
        const out = new Collection();
        if (!this.guild) return out;
        const everyone = this.id === this.guild.id;
        for (const m of this.guild.members.cache.values()) if (everyone || (m._roleKeys && m._roleKeys.includes(this._key))) out.set(m.id, m);
        return out;
    }
    comparePositionTo(role) {
        const other = role && typeof role === 'object' ? role : this.guild.roles.cache.get(role);
        return this.position - (other ? other.position : 0);
    }
    toString() { return this.id === (this.guild && this.guild.id) ? '@everyone' : `<@&${this.id}>`; }
    toJSON() { return { id: this.id, name: this.name, color: this.color }; }
    /** Rolü düzenler (Bot API v1; manage_roles, rol botun en üst rolünün altında). data: { name, color, hoist, mentionable, permissions, position } */
    edit(data, reason) { return this.guild.roles.edit(this, Object.assign({}, data, reason !== undefined ? { reason } : {})); }
    delete(reason) { return this.guild.roles.delete(this, reason).then(() => this); }
    setName(name, reason) { return this.edit({ name }, reason); }
    setColor(color, reason) { return this.edit({ color }, reason); }
    setColors(colors, reason) { return this.edit({ color: colors && colors.primaryColor !== undefined ? colors.primaryColor : colors }, reason); }
    setHoist(hoist = true, reason) { return this.edit({ hoist }, reason); }
    setMentionable(mentionable = true, reason) { return this.edit({ mentionable }, reason); }
    setPermissions(permissions, reason) { return this.edit({ permissions }, reason); }
    setPosition(position, options) { return this.guild.roles.setPositions([{ role: this, position }], options).then(() => this); }
}
unsupportedMethods(Role.prototype, { setIcon: 'Rol simgesi (setIcon)', setUnicodeEmoji: 'Rol emojisi (setUnicodeEmoji)' });

class GuildMember extends Base {
    constructor(client, guild, user) {
        super(client);
        this.guild = guild;
        this.user = user;
        this.nickname = null;
        this.avatar = null;
        this.pending = false;
        this.joinedTimestamp = null;
        this.premiumSinceTimestamp = null;
        hidden(this, '_perms', null);
        hidden(this, '_permsAt', 0);
        hidden(this, '_roleKeys', null);
    }
    /** Bot protokolü üye kaydı (channel_members / channel_member_joined). */
    _patch(m) {
        if (!m) return this;
        if (m.channel_nickname !== undefined || m.channelNickname !== undefined) this.nickname = m.channel_nickname || m.channelNickname || null;
        const j = m.joined_at || m.joinedAt;
        if (j) { const t = Date.parse(j); if (!isNaN(t)) this.joinedTimestamp = t; }
        if (Array.isArray(m.roles)) this._roleKeys = m.roles.slice();
        hidden(this, '_isOwner', !!(m.is_owner || m.isOwner));
        const tu = m.timeout_until !== undefined ? m.timeout_until : m.timeoutUntil;
        if (tu !== undefined) hidden(this, '_timeoutUntil', tu ? Date.parse(tu) || null : null);
        return this;
    }
    get id() { return this.user.id; }
    get createdTimestamp() { return this.user.createdTimestamp; }
    get displayName() { return this.nickname || this.user.displayName; }
    get partial() { return false; }
    get joinedAt() { return this.joinedTimestamp ? new Date(this.joinedTimestamp) : null; }
    get premiumSince() { return null; }
    get displayColor() {
        const r = this._roleKeys ? this.roles.color : null;
        return r ? r.color : 0;
    }
    get displayHexColor() { return '#' + this.displayColor.toString(16).padStart(6, '0'); }
    /**
     * Roller (discord.js GuildMemberRoleManager). cache/highest için üye kaydı yüklenmiş olmalı
     * (etkileşimde hazır; yoksa 'await guild.members.fetch(id)'). add/remove/set Bot API v1 ister.
     */
    get roles() { return new MemberRoles(this); }
    /** Botun bu üyeyi atıp atamayacağı (izin + rol sırası; kanal ve üye bilgisi yüklenmiş olmalı). */
    get kickable() { return this._canModerate('kick_confirm_reject_members'); }
    get bannable() { return this._canModerate('block_members'); }
    get manageable() { return this._canModerate(null); }
    get moderatable() { return this._canModerate('timeout_members'); }
    _canModerate(perm) {
        const g = this.guild;
        const info = g._info;
        const me = this.client.user;
        if (!info || !me || this.id === me.id || this._isOwner || (info.ownerKey && info.ownerKey === this.user._key)) return false;
        if (perm && !(info.isOwner || info.isAdmin || info.perms.includes(perm))) return false;
        if (info.isOwner) return true;
        const top = this._roleKeys ? Math.max(0, ...this._roleKeys.map((k) => { const r = g.roles._byKey(k); return r && r._position !== null ? r._position : 0; })) : null;
        return top !== null && info.rank > top;
    }
    /**
     * Eşzamanlı izin alanı. Etkileşimlerde ve komuta benzeyen mesajlarda önceden yüklenir; diğer
     * olaylarda önce `await member.fetch()` gerekir (Voxnup üye yetkilerini olayla göndermez).
     */
    get permissions() {
        if (!this._perms) {
            throw new DiscordjsError(
                "@voxnup/bot/discord: üye yetkileri bu olay için yüklenmedi. Önce 'await member.fetch()' çağırın "
                + "ya da Client seçeneklerine voxnup: { prefetchPermissions: 'all' } ekleyin.", 'VOXNUP_PERMS_NOT_LOADED');
        }
        return PermissionsBitField.fromVoxnup(this._perms);
    }
    get voice() { return this.client._voiceState(this); }
    get presence() { return this.client._presences.get(this.user._key) || null; }
    get dmChannel() { return this.user.dmChannel; }
    avatarURL() { return null; }
    displayAvatarURL() { return this.user.displayAvatarURL(); }
    /** Yetkileri sunucudan yükler (get_member_perms). */
    fetch() { return this.client._loadPerms(this, true).then(() => this); }
    send(o) { return this.user.send(o); }
    createDM() { return this.user.createDM(); }
    deleteDM() { return this.user.deleteDM(); }
    permissionsIn() { return this.permissions; }
    toString() { return `<@${this.id}>`; }
    equals(m) { return !!m && m.id === this.id && m.guild === this.guild; }
    /** Süreli susturma (Voxnup zaman aşımı: 60 sn – 7 gün). null/0 kaldırır. */
    timeout(ms, reason) {
        if (ms === null || ms === undefined || ms === 0) return this.client._removeTimeout(this, reason).then(() => this);
        return this.client._timeout(this, Number(ms), reason).then(() => this);
    }
    disableCommunicationUntil(until, reason) {
        if (until === null || until === undefined) return this.timeout(null, reason);
        const ts = until instanceof Date ? until.getTime() : Number(until);
        return this.timeout(ts - Date.now(), reason);
    }
    /** Kanaldan atar (Üyeleri At izni ve üst rol). */
    kick(reason) { void reason; return this.client._kick(this.guild, this.user._key).then(() => this); }
    /** Kanaldan yasaklar (Üyeleri Engelle izni ve üst rol). options: { reason } (mesaj silme yok sayılır). */
    ban(options) { return this.guild.bans.create(this.user, options).then(() => this); }
    toJSON() { return { guildId: this.guild.id, userId: this.id, nickname: this.nickname, displayName: this.displayName }; }
}

/** GuildMember.roles (discord.js GuildMemberRoleManager). */
class MemberRoles {
    constructor(member) {
        hidden(this, 'member', member);
        hidden(this, 'guild', member.guild);
        hidden(this, 'client', member.client);
    }
    /** Üyenin rolleri (@everyone dahil). Üye kaydı yüklenmemişse hata. */
    get cache() {
        const member = this.member;
        if (!member._roleKeys) {
            return unsupported("Üye rolleri (GuildMember.roles): üye kaydı yüklenmedi; önce 'await guild.members.fetch(id)' çağırın");
        }
        const c = new Collection();
        const ev = member.guild.roles.everyone;
        for (const k of member._roleKeys) { const r = member.guild.roles._byKey(k); if (r && r !== ev) c.set(r.id, r); }
        c.set(ev.id, ev);
        return c;
    }
    get highest() {
        let best = null;
        for (const r of this.cache.values()) if (!best || (r._position || 0) > (best._position || 0)) best = r;
        return best;
    }
    get hoist() { let b = null; for (const r of this.cache.values()) if (r.hoist && (!b || (r._position || 0) > (b._position || 0))) b = r; return b; }
    get color() { let b = null; for (const r of this.cache.values()) if (r.color && (!b || (r._position || 0) > (b._position || 0))) b = r; return b; }
    get icon() { return null; }
    resolve(x) { return this.cache.get(typeof x === 'object' && x ? x.id : x) || null; }
    has(x) { return this.cache.has(typeof x === 'object' && x ? x.id : x); }
    valueOf() { return this.cache; }
    /** Rol(ler) → Voxnup rol anahtarları (Role, kimlik, Voxnup anahtarı, dizi ya da Collection). */
    _keys(roles) {
        const list = roles instanceof Map ? Array.from(roles.values()) : (Array.isArray(roles) ? roles.flat() : [roles]);
        const out = [];
        for (const r of list) {
            const key = this.guild.roles._keyOf(r);
            if (!key) throw this.client._unknownId(typeof r === 'object' && r ? r.id : r, 'rol');
            out.push(key);
        }
        return out;
    }
    _change(roles, add, reason) {
        const c = this.client;
        const need = c._needV1(add ? 'Rol verme (member.roles.add)' : 'Rol alma (member.roles.remove)');
        if (need) return need;
        let keys;
        try { keys = this._keys(roles); } catch (e) { return Promise.reject(e); }
        const m = this.member;
        const op = add ? 'member.role_add' : 'member.role_remove';
        return keys.reduce((p, key) => p.then(() => c._v1call(op, (bot) => (add ? bot.addRole : bot.removeRole).call(bot, this.guild._key, m.user._key, key, reason)).then(() => {
            if (!m._roleKeys) return;
            const i = m._roleKeys.indexOf(key);
            if (add && i < 0) m._roleKeys.push(key);
            if (!add && i >= 0) m._roleKeys.splice(i, 1);
        })), Promise.resolve()).then(() => m);
    }
    /** Rol verir (Bot API v1; manage_roles ve rol botun en üst rolünün altında). */
    add(roles, reason) { return this._change(roles, true, reason); }
    remove(roles, reason) { return this._change(roles, false, reason); }
    /** Rolleri bu listeye eşitler (üye kaydı yüklenmiş olmalı; fark kadar role_add/role_remove). */
    set(roles, reason) {
        const m = this.member;
        const need = this.client._needV1('Rolleri değiştirme (member.roles.set)');
        if (need) return need;
        const load = m._roleKeys ? Promise.resolve() : this.client._loadMemberRecord(m, true);
        return load.then(() => {
            const want = this._keys(roles).filter((k) => k !== this.guild.roles._everyoneKey());
            const have = (m._roleKeys || []).slice();
            const add = want.filter((k) => !have.includes(k));
            const del = have.filter((k) => !want.includes(k));
            const toRole = (k) => this.guild.roles._byKey(k) || k;
            return this.add(add.map(toRole), reason).then(() => this.remove(del.map(toRole), reason));
        });
    }
}
Object.defineProperties(GuildMember.prototype, {
    /** Zaman aşımı bitişi (Bot API v1 üye kaydından; bilinmiyorsa hata). */
    communicationDisabledUntilTimestamp: {
        get() {
            if (this._timeoutUntil === undefined) return unsupported("GuildMember.communicationDisabledUntilTimestamp (üye kaydı yüklenmedi; 'await guild.members.fetch(id)')");
            return this._timeoutUntil;
        },
        configurable: true,
    },
    communicationDisabledUntil: {
        get() { const t = this.communicationDisabledUntilTimestamp; return t ? new Date(t) : null; },
        configurable: true,
    },
});
GuildMember.prototype.isCommunicationDisabled = function () {
    const t = this.communicationDisabledUntilTimestamp;
    return !!t && t > Date.now();
};
/** Kanal takma adı (Bot API v1; kendisi için change_nickname, başkası için manage_nicknames). null kaldırır. */
GuildMember.prototype.setNickname = function (nick, reason) { return this.edit({ nick }, reason); };
/**
 * Üye düzenleme (Bot API v1). data: { nick, roles, communicationDisabledUntil, reason }.
 * Voxnup'ta olmayanlar (mute/deaf/channel/flags) açık hata verir; ses için member.voice kullanın.
 */
GuildMember.prototype.edit = function (data, reasonArg) {
    const d = data || {};
    const c = this.client;
    const need = c._needV1('Üye düzenleme (GuildMember.edit / setNickname)');
    if (need) return need;
    for (const k of ['mute', 'deaf', 'channel', 'flags']) if (d[k] !== undefined) return rejectUnsupported(`Üye düzenleme: ${k} (ses için member.voice.setMute / setDeaf / setChannel)`);
    const reason = d.reason !== undefined ? d.reason : reasonArg;
    let p = Promise.resolve();
    if (d.nick !== undefined) {
        p = p.then(() => c._v1call('member.edit', (bot) => bot.setNickname(this.guild._key, this.user._key, d.nick, reason))).then((m) => {
            this.nickname = m && m.channelNickname !== undefined ? m.channelNickname || null : (d.nick || null);
        });
    }
    if (d.roles !== undefined) p = p.then(() => this.roles.set(d.roles, reason));
    if (d.communicationDisabledUntil !== undefined) p = p.then(() => this.disableCommunicationUntil(d.communicationDisabledUntil, reason));
    return p.then(() => this);
};

class VoiceState extends Base {
    constructor(client, guild, member, roomKey, flags) {
        super(client);
        const f = flags || {};
        this.guild = guild;
        this.id = member ? member.id : null;
        hidden(this, '_member', member);
        hidden(this, '_roomKey', roomKey || null);
        this.channelId = roomKey ? client._ids.id('channel', roomKey) : null;
        this.selfMute = f.muted === undefined ? null : !!f.muted;
        this.selfDeaf = f.deafed === undefined ? null : !!f.deafed;
        this.serverMute = f.muted_on_server === undefined ? null : !!f.muted_on_server;
        this.serverDeaf = f.deafened_on_server === undefined ? null : !!f.deafened_on_server;
        this.streaming = false;
        this.selfVideo = false;
        this.suppress = false;
        this.sessionId = null;
        this.requestToSpeakTimestamp = null;
    }
    get member() { return this._member; }
    get mute() { return !!(this.selfMute || this.serverMute); }
    get deaf() { return !!(this.selfDeaf || this.serverDeaf); }
    get channel() { return this._roomKey ? this.client._channel(this._roomKey, { type: ChannelType.GuildVoice }) : null; }
    /** Ses odasındaki üyeyi başka odaya taşır (move_user). null: odadan çıkarır. */
    setChannel(channel) {
        if (channel === null || channel === undefined) return this.disconnect();
        const roomKey = this.client._roomKeyOf(channel);
        if (!roomKey) return Promise.reject(compatError('hedef oda bilinmiyor: ' + String(channel && channel.id ? channel.id : channel)));
        if (this.client._v1()) return this._v1op('voice.member_move', { room_id: roomKey });
        return this.client._request('move_user', { user_id: this._member.user._key, room_id: roomKey }).then(() => this._member);
    }
    /** Üyeyi ses odasından çıkarır (kick_from_room). */
    disconnect() {
        if (this.client._v1()) return this._v1op('voice.member_disconnect', {});
        if (!this._roomKey) return Promise.reject(compatError('üye bir ses odasında değil (ya da bot bunu görmedi)'));
        return this.client._request('kick_from_room', { room_id: this._roomKey, user_id: this._member.user._key, user_jid: '' }).then(() => this._member);
    }
    /** Bot API v1 ses işlemi (member_target: kanal + kullanıcı). */
    _v1op(op, data) {
        const m = this._member;
        const body = Object.assign({ channel_id: m.guild._key, user_id: m.user._key }, data);
        return this.client._v1call(op, (bot) => bot.request(op, body)).then(() => m);
    }
    setDeaf(deaf = true) {
        if (this.client._v1()) return this._v1op('voice.member_deafen', { deafened: !!deaf });
        if (!this._roomKey) return Promise.reject(compatError('üye bir ses odasında değil (ya da bot bunu görmedi)'));
        return this.client._request(deaf ? 'deafen_user' : 'undeafen_user', { room_id: this._roomKey, user_id: this._member.user._key }).then(() => this._member);
    }
    setMute(mute = true) {
        if (this.client._v1()) return this._v1op('voice.member_mute', { muted: !!mute });
        if (!this._roomKey) return Promise.reject(compatError('üye bir ses odasında değil (ya da bot bunu görmedi)'));
        return this.client._request(mute ? 'mute_user' : 'unmute_user', { room_id: this._roomKey, user_id: this._member.user._key }).then(() => this._member);
    }
}
unsupportedMethods(VoiceState.prototype, {
    setRequestToSpeak: 'Sahnede söz isteme (setRequestToSpeak)', setSuppressed: 'Sahne konuşmacısı (setSuppressed)',
});

// ================================================================== odalar (Discord kanalları)
class BaseChannel extends Base {
    constructor(client, key, info) {
        super(client);
        const o = info || {};
        hidden(this, '_key', key);
        this.id = client._ids.id('channel', key);
        this.type = o.type !== undefined ? o.type : ChannelType.GuildText;
        this.flags = { bitfield: 0, has: () => false };
        const M = require('./managers');
        this.messages = new M.MessageManager(client, this);
        this.lastMessageId = null;
    }
    get voxnupKey() { return this._key; }
    get partial() { return false; }
    get url() { return ''; }
    isTextBased() { return true; } // Voxnup ses odalarında da yazışma var
    isVoiceBased() { return this.type === ChannelType.GuildVoice || this.type === ChannelType.GuildStageVoice; }
    isDMBased() { return this.type === ChannelType.DM || this.type === ChannelType.GroupDM; }
    isThread() { return this.type === ChannelType.PublicThread || this.type === ChannelType.PrivateThread || this.type === ChannelType.AnnouncementThread; }
    isThreadOnly() { return false; }
    isSendable() { return true; }
    inGuild() { return !!this.guildId; }
    toString() { return `<#${this.id}>`; }
    fetch() { return Promise.resolve(this); }
    get lastMessage() { return this.lastMessageId ? this.messages.cache.get(this.lastMessageId) || null : null; }

    // --- metin kanalı API'si
    send(options) { return this.client._send({ roomKey: this._key, channel: this }, options); }
    sendTyping() {
        this.client._bot.startTyping(this._key);
        return Promise.resolve();
    }
    /**
     * Mesajları siler. Dizi/Collection: her birini siler. Sayı: bu oturumda görülen son N mesaj
     * (Voxnup'ta geçmiş okuma yok; daha azı görüldüyse uyarı verilir).
     */
    bulkDelete(messages, filterOld) {
        void filterOld;
        let list;
        if (typeof messages === 'number') {
            list = Array.from(this.messages.cache.values()).filter((m) => !m._deleted).slice(-messages);
            if (list.length < messages) {
                this.client.emit('warn', `bulkDelete(${messages}): bu oturumda görülen yalnız ${list.length} mesaj silinebildi (Voxnup'ta mesaj geçmişi okunamıyor).`);
            }
        } else if (messages instanceof Map) list = Array.from(messages.values());
        else list = Array.from(messages || []);
        const out = new Collection();
        const keys = list.map((m) => this.client._messageKeyOf(m)).filter(Boolean);
        if (this.client._v1() && keys.length >= 2) {
            // Bot API v1: tek istekte (100'lük parçalar), Mesajları Yönet izni.
            const parts = [];
            for (let i = 0; i < keys.length; i += 100) parts.push(keys.slice(i, i + 100));
            const one = (part) => (part.length < 2
                ? this.client._deleteMessage(part[0]).then(() => part)
                : this.client._v1call('message.delete_bulk', (bot) => bot.deleteMessages(this._key, part)));
            return parts.reduce((p, part) => p.then(() => one(part).then((done) => {
                for (const key of done) {
                    const id = this.client._ids.id('message', key);
                    const m = list.find((x) => this.client._messageKeyOf(x) === key);
                    out.set(id, typeof m === 'object' && m ? m : this.messages.cache.get(id) || id);
                }
            })), Promise.resolve()).then(() => out);
        }
        const jobs = list.map((m) => {
            const key = this.client._messageKeyOf(m);
            if (!key) return Promise.resolve();
            return this.client._deleteMessage(key).then(() => {
                const id = this.client._ids.id('message', key);
                out.set(id, typeof m === 'object' && m ? m : this.messages.cache.get(id) || id);
            });
        });
        return Promise.all(jobs).then(() => out);
    }
    createMessageCollector(options) { return new MessageCollector(this, options); }
    awaitMessages(options) { return awaitCollector(this.createMessageCollector(options), options); }
    /** Bu odadaki düğme/menü tıklamaları. */
    createMessageComponentCollector(options) { return new InteractionCollector(this.client, Object.assign({}, options, { channelId: this.id })); }
    awaitMessageComponent(options) { return awaitInteraction(this.createMessageComponentCollector(Object.assign({}, options, { max: 1 }))); }
    toJSON() { return { id: this.id, type: this.type, name: this.name || null, guildId: this.guildId || null }; }
}
unsupportedMethods(BaseChannel.prototype, {
    delete: 'Oda silme (channel.delete)', edit: 'Oda düzenleme (channel.edit)', setName: 'Oda adını değiştirme (setName)',
    setTopic: 'Oda konusunu değiştirme (setTopic)', clone: 'Oda kopyalama (clone)', createInvite: 'Davet oluşturma (createInvite)',
    setRateLimitPerUser: 'Yavaş mod (setRateLimitPerUser)', createWebhook: 'Webhook oluşturma (createWebhook)', fetchWebhooks: 'Webhook listesi (fetchWebhooks)',
    setParent: 'Kategori değiştirme (setParent)', setPosition: 'Oda sırası (setPosition)', lockPermissions: 'İzin eşitleme (lockPermissions)',
    fetchInvites: 'Davet listesi (fetchInvites)',
    setNSFW: 'Yaş sınırı (setNSFW)',
});

class GuildChannelBase extends BaseChannel {
    constructor(client, key, info) {
        super(client, key, info);
        const o = info || {};
        this.name = o.name || null;
        this.guildId = o.guild ? o.guild.id : null;
        hidden(this, 'guild', o.guild || null);
        hidden(this, '_info', null); // bot protokolü oda kaydı (client._applyGuild)
    }
    get partial() { return !this.name; }
    get viewable() { return true; }
    get members() { return unsupported('Odadaki üyeler (channel.members)'); }
    /**
     * Oda izin kayıtları (Bot API v1; discord.js PermissionOverwriteManager). Voxnup oda bilgisi izin
     * kayıtlarını taşımaz: cache yalnız bu oturumda bu bot üzerinden yazılanları içerir.
     */
    get permissionOverwrites() {
        if (!this._overwriteManager) {
            const M = require('./managers');
            hidden(this, '_overwriteManager', new M.PermissionOverwriteManager(this.client, this));
        }
        return this._overwriteManager;
    }
    /** Kategori ise { categoryKey }, oda ise oda anahtarı (izin kaydı hedefi). */
    get _target() { return this.type === ChannelType.GuildCategory ? { categoryKey: this._key } : this._key; }
    /** Odayı ya da kategoriyi düzenler (Bot API v1; manage_room / manage_rooms). */
    edit(data, reason) { return this.guild.channels.edit(this, Object.assign({}, data, reason !== undefined && (!data || data.reason === undefined) ? { reason } : {})); }
    delete(reason) { return this.guild.channels.delete(this, reason).then(() => this); }
    setName(name, reason) { return this.edit({ name }, reason); }
    setTopic(topic, reason) { return this.edit({ topic }, reason); }
    setNSFW(nsfw = true, reason) { return this.edit({ nsfw }, reason); }
    setRateLimitPerUser(rateLimitPerUser, reason) { return this.edit({ rateLimitPerUser }, reason); }
    setParent(parent, options) { return this.edit({ parent }, options && options.reason); }
    setUserLimit(userLimit, reason) { return this.edit({ userLimit }, reason); }
    setBitrate(bitrate, reason) { return this.edit({ bitrate }, reason); }
    /** Bu odaya davet (Bot API v1; create_invitation). options: { maxAge, maxUses, unique, reason } */
    createInvite(options) { return this.guild.invites.create(this, options); }
    fetchInvites() { return this.guild.invites.fetch().then((all) => all.filter((i) => i.channelId === this.id)); }
    /** Gelen webhook (Bot API v1; manage_webhooks). options: { name, reason } (avatar yok sayılır). */
    createWebhook(options) { return this.client._createWebhook(this, options); }
    fetchWebhooks() { return this.client._fetchWebhooks(this._key); }
    _need(what) {
        if (!this._info) return unsupported(`${what}: oda bilgisi yüklenmedi (await guild.fetch() deneyin)`);
        return this._info;
    }
    get parentId() { const k = this._need('Üst kategori (channel.parentId)').categoryKey; return k ? this.client._ids.id('channel', k) : null; }
    get parent() { const id = this.parentId; return id ? this.client.channels.cache.get(id) || null : null; }
    get position() { return this._need('Oda sırası (channel.position)').position; }
    get rawPosition() { return this.position; }
    get topic() { return this._need('Oda konusu (channel.topic)').topic || null; }
    get nsfw() { return !!(this._info && this._info.nsfw); }
    get rateLimitPerUser() { return (this._info && this._info.slowMode) || 0; }
    /** Botun bu odadaki Voxnup izinleri (oda izin katmanları uygulanmış). */
    get voxnupPerms() { return this._info ? this._info.perms.slice() : null; }
    /** Kanal düzeyi üye izinleri (odaya özel izin kayıtları bot tarafından görülemez). */
    permissionsFor(memberOrRole) {
        const m = memberOrRole;
        if (m instanceof GuildMember) return m.permissions;
        if (m instanceof User || typeof m === 'string') {
            const member = this.guild && this.guild.members.cache.get(typeof m === 'string' ? m : m.id);
            if (member) return member.permissions;
        }
        return unsupported('Bu nesneye göre oda izinleri (permissionsFor; yetkileri yüklenmiş bir GuildMember verin)');
    }
    get threads() { return unsupported('Konu başlığı yönetimi (channel.threads)'); }
}
class TextChannel extends GuildChannelBase { }
class NewsChannel extends GuildChannelBase { }
class VoiceChannel extends GuildChannelBase {
    get userLimit() { return this._need('Oda kişi sınırı (userLimit)').userLimit || 0; }
    get joinable() { return !this._info || this._info.perms.includes('connect'); }
    get speakable() { return !this._info || this._info.perms.includes('speak'); }
    get bitrate() { return (this._info && this._info.bitrate) || 64000; }
    get full() { return unsupported('Oda doluluğu (full)'); }
}
class StageChannel extends VoiceChannel { }
class ThreadChannel extends GuildChannelBase {
    constructor(client, key, info) {
        super(client, key, info);
        const o = info || {};
        hidden(this, '_parentKey', o.parentKey || null);
        this.archived = false;
        this.locked = false;
        this.messageCount = null;
    }
    get topic() { return null; }
    get position() { return 0; }
    get parentId() { return this._parentKey ? this.client._ids.id('channel', this._parentKey) : null; }
    get parent() { return this._parentKey ? this.client._channel(this._parentKey, { guildKey: this.guild && this.guild._key }) : null; }
    get ownerId() { return unsupported('Konu başlığı sahibi (ownerId)'); }
    get members() { return unsupported('Konu başlığı üyeleri (thread.members)'); }
    _thread(what, op, fn) {
        const c = this.client;
        return c._needV1(what) || c._v1call(op, fn);
    }
    join() { return this._thread('Konu başlığına katılma (thread.join)', 'thread.join', (bot) => bot.joinThread(this._key)).then(() => this); }
    leave() { return this._thread('Konu başlığından ayrılma (thread.leave)', 'thread.leave', (bot) => bot.leaveThread(this._key)).then(() => this); }
    /** Konu başlığını düzenler (Bot API v1). data: { name, archived, locked, autoArchiveDuration, reason } */
    edit(data, reason) {
        const d = data || {};
        const patch = { name: d.name, archived: d.archived, locked: d.locked, autoArchiveMinutes: d.autoArchiveDuration, reason: d.reason !== undefined ? d.reason : reason };
        return this._thread('Konu başlığı düzenleme (thread.edit)', 'thread.edit', (bot) => bot.editThread(this._key, patch)).then((t) => {
            if (t && t.name) this.name = t.name;
            if (t) { this.locked = !!t.locked; this.archived = !!t.archived; }
            return this;
        });
    }
    setArchived(archived = true, reason) { return this.edit({ archived }, reason); }
    setLocked(locked = true, reason) { return this.edit({ locked }, reason); }
    setName(name, reason) { return this.edit({ name }, reason); }
    delete(reason) { return this._thread('Konu başlığı silme (thread.delete)', 'thread.delete', (bot) => bot.deleteThread(this._key, reason)).then(() => this); }
}
class CategoryChannel extends GuildChannelBase {
    get parentId() { return null; }
    get topic() { return null; }
    get children() {
        const out = new Collection();
        if (!this.guild) return { cache: out };
        for (const ch of this.guild.channels.cache.values()) if (ch !== this && ch._info && ch._info.categoryKey === this._key) out.set(ch.id, ch);
        return { cache: out };
    }
    isTextBased() { return false; }
    send() { return rejectUnsupported('Kategoriye mesaj'); }
}
class DMChannel extends BaseChannel {
    constructor(client, key, info) {
        super(client, key, Object.assign({}, info, { type: ChannelType.DM }));
        const o = info || {};
        this.recipientId = o.recipient ? o.recipient.id : null;
        this.guildId = null;
        hidden(this, 'guild', null);
    }
    get recipient() { return this.recipientId ? this.client.users.cache.get(this.recipientId) || null : null; }
    get name() { return null; }
    get partial() { return !this.recipientId; }
}

const CHANNEL_CLASSES = {
    [ChannelType.GuildText]: TextChannel, [ChannelType.GuildAnnouncement]: NewsChannel, [ChannelType.GuildVoice]: VoiceChannel,
    [ChannelType.GuildStageVoice]: StageChannel, [ChannelType.PublicThread]: ThreadChannel, [ChannelType.PrivateThread]: ThreadChannel,
    [ChannelType.DM]: DMChannel, [ChannelType.GroupDM]: DMChannel, [ChannelType.GuildCategory]: CategoryChannel,
};

// ================================================================== izin kaydı, davet, webhook, denetim kaydı (Bot API v1)
/** Oda/kategori izin kaydı (discord.js PermissionOverwrites). allow/deny oda izinlerinden türetilir. */
class PermissionOverwrites {
    constructor(channel, d) {
        hidden(this, 'channel', channel);
        hidden(this, 'client', channel.client);
        hidden(this, '_voxType', d.type);
        hidden(this, '_voxId', d.voxId);
        this.id = d.id;
        this.type = d.type === 'member' ? OverwriteType.Member : OverwriteType.Role;
        hidden(this, '_allow', (d.allow || []).slice());
        hidden(this, '_deny', (d.deny || []).slice());
        this.allow = fromVoxnupPermList(this._allow, 'room').freeze();
        this.deny = fromVoxnupPermList(this._deny, 'room').freeze();
    }
    edit(options, reason) { return this.channel.permissionOverwrites.edit(this.id, options, { reason, type: this.type }).then(() => this); }
    delete(reason) { return this.channel.permissionOverwrites.delete(this.id, reason).then(() => this); }
    toJSON() { return { id: this.id, type: this.type, allow: this.allow.bitfield.toString(), deny: this.deny.bitfield.toString() }; }
}

/** Kanal daveti (discord.js Invite). maxAge saniye (0 süresiz), maxUses (0 sınırsız). */
class Invite extends Base {
    constructor(client, guild, i) {
        super(client);
        this.guild = guild;
        this.code = i.code;
        this.url = i.url || '';
        this.uses = i.uses || 0;
        this.maxUses = i.maxUses || 0;
        this.maxAge = i.maxAgeSeconds || 0;
        this.temporary = false;
        this.channelId = i.roomKey ? client._ids.id('channel', i.roomKey) : null;
        this.inviterId = i.creatorKey ? client._ids.id('user', i.creatorKey) : null;
        const t = i.createdAt ? Date.parse(i.createdAt) : NaN;
        this.createdTimestamp = isNaN(t) ? null : t;
        const e = i.expiresAt ? Date.parse(i.expiresAt) : NaN;
        hidden(this, '_expires', isNaN(e) ? null : e);
    }
    get id() { return this.code; }
    get channel() { return this.channelId ? this.client.channels.cache.get(this.channelId) || null : null; }
    get inviter() { return this.inviterId ? this.client.users.cache.get(this.inviterId) || null : null; }
    get expiresTimestamp() { return this._expires; }
    get expiresAt() { return this._expires ? new Date(this._expires) : null; }
    get deletable() { return true; }
    delete(reason) { return this.guild.invites.delete(this.code, reason).then(() => this); }
    toString() { return this.url; }
    toJSON() { return { code: this.code, url: this.url, uses: this.uses, maxUses: this.maxUses, maxAge: this.maxAge, channelId: this.channelId }; }
}

/** Gelen webhook (discord.js Webhook). url (token'lı) yalnız oluşturulduğunda döner. */
class Webhook extends Base {
    constructor(client, w) {
        super(client);
        hidden(this, '_key', w.webhookKey || w.id);
        this.id = client._ids.id('webhook', this._key);
        this.name = w.name || '';
        this.avatar = w.avatarUrl || null;
        this.type = 1;
        this.applicationId = null;
        this.channelId = w.roomKey ? client._ids.id('channel', w.roomKey) : null;
        this.guildId = w.channelKey ? client._ids.id('guild', w.channelKey) : null;
        this.owner = w.creatorKey ? client._user(w.creatorKey) : null;
        this.url = w.url || null;
        const m = w.url ? /\/([^/?#]+)\/?(?:[?#].*)?$/.exec(w.url) : null;
        this.token = m ? m[1] : null;
        const t = w.createdAt ? Date.parse(w.createdAt) : NaN;
        this.createdTimestamp = isNaN(t) ? null : t;
    }
    get voxnupKey() { return this._key; }
    get channel() { return this.channelId ? this.client.channels.cache.get(this.channelId) || null : null; }
    avatarURL() { return this.avatar; }
    /** options: { name, channel, reason } (avatar Voxnup webhook'unda yok; yok sayılır). */
    edit(options) { return this.client._editWebhook(this, options); }
    delete(reason) { return this.client._v1call('webhook.delete', (bot) => bot.deleteWebhook(this._key, reason)).then(() => undefined); }
    isIncoming() { return true; }
    isChannelFollower() { return false; }
    isApplicationCreated() { return false; }
    toJSON() { return { id: this.id, name: this.name, channelId: this.channelId, guildId: this.guildId }; }
}
unsupportedMethods(Webhook.prototype, {
    send: "Webhook ile gönderme (webhook.send; Voxnup webhook adresine doğrudan HTTP POST atın)",
    editMessage: 'Webhook mesajı düzenleme', deleteMessage: 'Webhook mesajı silme', fetchMessage: 'Webhook mesajı çekme',
});

/** Denetim kaydı girdisi (discord.js GuildAuditLogsEntry). action: Voxnup kayıt türü adı (ör. room_deleted). */
class GuildAuditLogsEntry {
    constructor(client, guild, e, index) {
        hidden(this, 'client', client);
        const t = e.createdAt ? Date.parse(e.createdAt) : NaN;
        this.createdTimestamp = isNaN(t) ? null : t;
        this.id = client._ids.id('audit', guild._key + ':' + (e.createdAt || '') + ':' + e.type + ':' + (e.userKey || '') + ':' + index);
        this.action = e.type;
        this.actionType = e.typeCode;
        this.targetType = e.targetUserKey ? 'User' : 'Unknown';
        this.reason = e.reason || null;
        this.executorId = e.userKey ? client._ids.id('user', e.userKey) : null;
        this.executor = e.userKey ? client._user(e.userKey) : null;
        this.targetId = e.targetUserKey ? client._ids.id('user', e.targetUserKey) : null;
        this.target = e.targetUserKey ? client._user(e.targetUserKey) : null;
        this.changes = [];
        this.extra = e.data || null;
    }
    get createdAt() { return this.createdTimestamp ? new Date(this.createdTimestamp) : null; }
    toJSON() { return { id: this.id, action: this.action, executorId: this.executorId, targetId: this.targetId, reason: this.reason }; }
}
/** AutoMod tetiklenmesi (discord.js AutoModerationActionExecution; Voxnup kural tipleri metin). */
class AutoModerationActionExecution {
    constructor(client, guild, x) {
        hidden(this, 'client', client);
        this.guild = guild;
        const u = client._user(x.userKey);
        this.userId = u.id;
        this.ruleId = x.rule ? client._ids.id('automod', guild._key + ':' + x.rule.id) : null;
        this.ruleTriggerType = x.rule ? x.rule.type : null;
        hidden(this, '_rule', x.rule || null);
        const ch = x.roomKey ? client._channel(x.roomKey, { guildKey: guild._key }) : null;
        this.channelId = ch ? ch.id : null;
        this.messageId = null;
        this.alertSystemMessageId = null;
        this.content = x.content || '';
        this.matchedKeyword = x.matched || null;
        this.matchedContent = x.matched || null;
        const a = x.action || {};
        // discord.js AutoModerationActionType: 1 BlockMessage, 2 SendAlertMessage, 3 Timeout
        this.action = a.blocked ? { type: 1, metadata: {} } : a.timeoutSeconds ? { type: 3, metadata: { durationSeconds: a.timeoutSeconds } }
            : { type: 2, metadata: {} };
        this.voxnupAction = a;
        this.kind = x.kind || null;
    }
    get user() { return this.client.users.cache.get(this.userId) || null; }
    get member() { return this.guild.members.cache.get(this.userId) || null; }
    get channel() { return this.channelId ? this.client.channels.cache.get(this.channelId) || null : null; }
    /** Voxnup kuralı { id, name, type }. */
    get autoModerationRule() { return this._rule; }
}

class GuildAuditLogs {
    constructor(client, guild, entries) {
        this.entries = new Collection();
        (entries || []).forEach((e, i) => { const x = new GuildAuditLogsEntry(client, guild, e, i); this.entries.set(x.id, x); });
        this.applicationCommands = new Collection();
        this.webhooks = new Collection();
        this.integrations = new Collection();
        this.guildScheduledEvents = new Collection();
        this.autoModerationRules = new Collection();
    }
    toJSON() { return { entries: this.entries.map((e) => e.toJSON()) }; }
}

// ================================================================== mesajlar
class MessageMentions {
    constructor(message, d) {
        const client = message.client;
        hidden(this, 'client', client);
        const guild = message.guild;
        this.everyone = !!d.mention_everyone;
        this.users = new Collection();
        this.roles = new Collection();
        this.channels = new Collection();
        this.crosspostedChannels = new Collection();
        this.repliedUser = null;
        hidden(this, '_members', null);
        hidden(this, '_guild', guild);
        // mention_users: doğrudan @kullanıcı etiketleri; mentions @everyone/@rol ile hedeflenenleri de içerir.
        const keys = Array.isArray(d.mention_users) ? d.mention_users : (Array.isArray(d.mentions) && !d.mention_everyone ? d.mentions : []);
        for (const k of keys) {
            const u = client._user(k);
            this.users.set(u.id, u);
        }
        for (const k of Array.isArray(d.mention_roles) ? d.mention_roles : []) {
            if (guild) { const r = guild.roles._add(k); this.roles.set(r.id, r); }
        }
    }
    get members() {
        if (!this._guild) return null;
        if (!this._members) {
            this._members = new Collection();
            for (const u of this.users.values()) this._members.set(u.id, this.client._member(this._guild, u));
        }
        return this._members;
    }
    get parsedUsers() { return this.users; }
    has(target, options) {
        const o = options || {};
        if (!o.ignoreEveryone && this.everyone) return true;
        const id = typeof target === 'string' ? target : target && target.id;
        if (!id) return false;
        if (!o.ignoreRepliedUser && this.repliedUser && this.repliedUser.id === id) return true;
        if (this.users.has(id) || this.channels.has(id)) return true;
        return !o.ignoreRoles && this.roles.has(id);
    }
    toJSON() { return { everyone: this.everyone, users: Array.from(this.users.keys()), roles: Array.from(this.roles.keys()) }; }
}
MessageMentions.EveryonePattern = /@(everyone|here)/;
MessageMentions.UsersPattern = /<@!?(?<id>\d{17,20})>/;
MessageMentions.RolesPattern = /<@&(?<id>\d{17,20})>/;
MessageMentions.ChannelsPattern = /<#(?<id>\d{17,20})>/;
MessageMentions.GlobalUsersPattern = /<@!?(?<id>\d{17,20})>/g;
MessageMentions.GlobalRolesPattern = /<@&(?<id>\d{17,20})>/g;
MessageMentions.GlobalChannelsPattern = /<#(?<id>\d{17,20})>/g;

class Message extends Base {
    /**
     * d: Voxnup new_message verisi (message_key, room_id, channel_key, sender_*, message_text...).
     * extra: { partial, embeds, quoteKey, createdTimestamp }
     */
    constructor(client, d, extra) {
        super(client);
        const x = extra || {};
        hidden(this, '_key', d.message_key || '');
        hidden(this, '_roomKey', d.room_id || '');
        hidden(this, '_guildKey', d.channel_key || client._roomGuild.get(d.room_id) || '');
        hidden(this, '_partial', !!x.partial);
        hidden(this, '_deleted', false);
        hidden(this, '_reactionSnap', null);
        hidden(this, '_raw', d);
        this.id = this._key ? client._ids.id('message', this._key) : null;
        this.channelId = this._roomKey ? client._ids.id('channel', this._roomKey) : null;
        this.guildId = this._guildKey ? client._ids.id('guild', this._guildKey) : null;
        const ts = (v) => { const t = v ? Date.parse(v) : NaN; return isNaN(t) ? null : t; };
        this.createdTimestamp = x.createdTimestamp || ts(d.created_at) || Date.now();
        this.editedTimestamp = x.editedTimestamp || ts(d.edited_at) || null;
        this.content = x.partial && d.message_text === undefined ? null : String(d.message_text === undefined || d.message_text === null ? '' : d.message_text);
        this.system = d.system_message == 1;
        this.tts = d.tts == 1;
        this.nonce = d.temp_id || null;
        this.pinned = false;
        this.webhookId = typeof d.sender_id === 'string' && d.sender_id.indexOf('wh-') === 0 ? client._ids.id('user', d.sender_id) : null;
        this.applicationId = null;
        const atts = Array.isArray(d.attachments) ? d.attachments : [];
        const embeds = x.embeds || atts.filter((a) => a && a.type === 'embed' && a.data).map((a) => a.data);
        this.embeds = embeds.map((e) => new Embed(e));
        this.components = [];
        if (Array.isArray(d.components) && d.components.length) this._setComponents(d.components);
        this.attachments = new Collection();
        const files = Array.isArray(d.files) ? d.files
            : atts.filter((a) => a && a.type === 'file' && a.data).map((a) => Object.assign({}, a.data, { url: a.url }));
        for (const f of files) { const at = new Attachment(client, f); this.attachments.set(at.id, at); }
        this.stickers = new Collection();
        this.position = null;
        this.flags = new MessageFlagsBitField(0).freeze();
        this.activity = null;
        // Anket: v1'de d.poll (Poll nesnesi), v0'da 'poll' eki (+ results).
        const pollAtt = atts.filter((a) => a && a.type === 'poll' && a.data)[0];
        const pollRaw = d.poll || (pollAtt ? Object.assign({}, pollAtt.data, { results: pollAtt.results }) : null);
        this.poll = pollRaw ? new Poll(client, this, pollRaw) : null;
        this.thread = null;
        this.call = null;
        this.reference = null;
        this.type = MessageType.Default;
        const quoteKey = x.quoteKey || d.quotation_message_key || null;
        if (quoteKey) {
            this.type = MessageType.Reply;
            this.reference = { messageId: client._ids.id('message', quoteKey), channelId: this.channelId, guildId: this.guildId, type: 0 };
        }
        if (d.interaction && d.interaction.id) {
            this.type = MessageType.ChatInputCommand;
            const invoker = d.interaction.user_key ? client._user(d.interaction.user_key, { nickname: d.interaction.nickname, username: d.interaction.username }) : null;
            this.interactionMetadata = { id: client._ids.id('interaction', d.interaction.id), type: InteractionType.ApplicationCommand, user: invoker, commandName: d.interaction.command || '' };
            this.interaction = { id: this.interactionMetadata.id, type: InteractionType.ApplicationCommand, commandName: this.interactionMetadata.commandName, user: invoker };
        } else {
            this.interactionMetadata = null;
            this.interaction = null;
        }
        if (d.sender_id) {
            const me = client._host.userKey;
            this.author = client._user(d.sender_id, {
                nickname: d.sender_name || undefined, username: d.sender_username || undefined,
                is_bot: (!!me && d.sender_id === me) || !!this.webhookId || undefined,
            });
        } else {
            this.author = null;
        }
        const M = require('./managers');
        this.reactions = new M.ReactionManager(client, this);
        if (this._guildKey && this._roomKey) client._noteRoom(this._roomKey, this._guildKey);
        this.mentions = new MessageMentions(this, d);
        if (d.parent_room_id) hidden(this, '_thread', { parent: d.parent_room_id, name: d.thread_name || '' });
    }
    get voxnupKey() { return this._key; }
    get partial() { return this._partial; }
    /** Voxnup bileşenleri (v1) → discord.js ActionRow listesi. */
    _setComponents(list) {
        const emojiId = (key) => this.client._ids.id('emoji', key);
        this.components = (list || []).map((c) => wrapComponent(fromVoxnupComponent(c, emojiId)));
    }
    /** Bot API v1 mesaj kaydıyla günceller (gönderim/düzenleme sonucu, interaction yanıtı). */
    _patchV1(d) {
        if (d.message_text !== undefined && d.message_text !== null) this.content = String(d.message_text);
        if (Array.isArray(d.embeds)) this.embeds = d.embeds.map((e) => new Embed(e));
        if (Array.isArray(d.components)) this._setComponents(d.components);
        if (d.edited_at) { const t = Date.parse(d.edited_at); if (!isNaN(t)) this.editedTimestamp = t; }
        if (d.poll) { if (this.poll) this.poll._patch(d.poll); else this.poll = new Poll(this.client, this, d.poll); }
        hidden(this, '_raw', d);
        return this;
    }
    get channel() {
        const c = this.client;
        if (!this._guildKey) {
            const me = c.user && this.author && this.author.id === c.user.id;
            return c._channel(this._roomKey, { type: ChannelType.DM, recipient: me ? null : this.author });
        }
        return c._channel(this._roomKey, this._thread
            ? { type: ChannelType.PublicThread, name: this._thread.name, parentKey: this._thread.parent, guildKey: this._guildKey }
            : { guildKey: this._guildKey });
    }
    get guild() { return this._guildKey ? this.client._guild(this._guildKey) : null; }
    get member() {
        const g = this.guild;
        return g && this.author && !this.webhookId ? this.client._member(g, this.author) : null;
    }
    get createdAt() { return new Date(this.createdTimestamp); }
    get editedAt() { return this.editedTimestamp ? new Date(this.editedTimestamp) : null; }
    get url() { return ''; }
    get cleanContent() { return this.content; }
    get editable() { return !!this.client.user && !!this.author && this.author.id === this.client.user.id && !this._deleted; }
    get deletable() { return !this._deleted && !!this._key; }
    get bulkDeletable() { return this.deletable; }
    get pinnable() { return !this._deleted && !!this._key && !!this._guildKey; }
    get crosspostable() { return false; }
    get hasThread() { return false; }
    inGuild() { return !!this._guildKey; }
    toString() { return this.content || ''; }

    /** Alıntılayarak yanıtlar (Voxnup alıntı + aynı odaya mesaj). */
    reply(options) {
        const opts = typeof options === 'string' || typeof options === 'number' ? { content: String(options) } : Object.assign({}, options);
        if (options && typeof options.toJSON === 'function' && !(options.content || options.embeds)) return this.channel.send(options);
        if (opts.reply === undefined) opts.reply = { messageReference: this };
        return this.channel.send(opts);
    }
    edit(options) {
        if (!this.editable) return Promise.reject(compatError('yalnız botun kendi mesajları düzenlenebilir', 'MessageNotEditable'));
        return this.client._edit(this, options);
    }
    delete() {
        if (!this._key) return Promise.reject(compatError('mesajın kimliği yok (gönderim onayı gelmedi)'));
        return this.client._deleteMessage(this._key).then(() => this);
    }
    react(emoji) { return this.client._react(this, emoji); }
    /** Mesajı sunucudan yeniden okur (kısmi mesaj da tamamlanır). */
    fetch(force) {
        if (!this._partial && force !== true) return Promise.resolve(this);
        return this.channel.messages.fetch({ message: this.id, force: true });
    }
    fetchReference() {
        if (!this.reference) return Promise.reject(compatError('bu mesaj bir yanıt değil', 'MessageReferenceMissing'));
        return this.channel.messages.fetch(this.reference.messageId);
    }
    /** Sabitler (Bot API v1; pin_messages izni). */
    pin(reason) {
        void reason;
        const c = this.client;
        return c._needV1('Mesaj sabitleme (message.pin)') || c._v1call('pin.add', (bot) => bot.pinMessage(this._roomKey, this._key)).then(() => { this.pinned = true; return this; });
    }
    unpin(reason) {
        void reason;
        const c = this.client;
        return c._needV1('Sabitlemeyi kaldırma (message.unpin)') || c._v1call('pin.remove', (bot) => bot.unpinMessage(this._roomKey, this._key)).then(() => { this.pinned = false; return this; });
    }
    /** Bu mesajın düğme/menü tıklamaları. options: { filter, time, max, idle, componentType } */
    createMessageComponentCollector(options) { return new InteractionCollector(this.client, Object.assign({}, options, { message: this })); }
    awaitMessageComponent(options) { return awaitInteraction(this.createMessageComponentCollector(Object.assign({}, options, { max: 1 }))); }
    createReactionCollector(options) { return new ReactionCollector(this, options); }
    awaitReactions(options) { return awaitCollector(this.createReactionCollector(options), options); }
    equals(m) { return !!m && m.id === this.id && m.content === this.content; }
    toJSON() {
        return {
            id: this.id, channelId: this.channelId, guildId: this.guildId, content: this.content,
            authorId: this.author ? this.author.id : null, createdTimestamp: this.createdTimestamp, embeds: this.embeds.map((e) => e.toJSON()),
        };
    }
}
unsupportedMethods(Message.prototype, {
    startThread: 'Mesajdan konu başlığı açma (message.startThread)', crosspost: 'Duyuru yayınlama (crosspost)',
    suppressEmbeds: 'Embed gizleme (suppressEmbeds)', removeAttachments: 'Ek kaldırma (removeAttachments)',
    forward: 'Mesaj iletme (message.forward)',
});

/** Gelen dosya eki (discord.js Attachment). url: Voxnup CDN adresi. */
class Attachment {
    constructor(client, f) {
        hidden(this, 'client', client);
        hidden(this, '_key', f.file_id || f.fileId || f.file_name || '');
        this.id = client._ids.id('attachment', this._key || String(Math.random()));
        this.name = f.file_name_real || f.name || f.file_name || 'file';
        this.size = Number(f.file_size || f.size) || 0;
        this.contentType = f.file_type || f.contentType || null;
        this.url = f.url || '';
        this.proxyURL = this.url;
        this.description = null;
        this.height = null;
        this.width = null;
        this.ephemeral = false;
        this.duration = null;
        this.waveform = null;
        this.flags = { bitfield: 0, has: () => false };
    }
    get spoiler() { return false; }
    toJSON() { return { id: this.id, name: this.name, size: this.size, contentType: this.contentType, url: this.url }; }
}

class ReactionEmoji {
    constructor(client, d) {
        hidden(this, 'client', client);
        hidden(this, '_key', d.key || null);
        hidden(this, '_mediaKey', d.mediaKey || null);
        this.name = d.name || null;
        this.id = d.mediaKey ? client._ids.id('emoji', d.mediaKey, d.name ? { n: d.name } : undefined) : null;
        this.animated = false;
    }
    get identifier() { return this.id ? `${this.name || '_'}:${this.id}` : encodeURIComponent(this.name || ''); }
    get imageURL() { return null; }
    toString() { return this.id ? `<:${this.name || '_'}:${this.id}>` : (this.name || ''); }
    toJSON() { return { id: this.id, name: this.name, animated: false }; }
}

/**
 * discord.js Poll (Bot API v1 anketi). Bot oy veremez; end() ile erken bitirir. answers: Collection<id, PollAnswer>
 * (id 1'den başlar). Kısmi anket (önbellekte olmayan mesajın oy olayı): partial true, answers boş.
 */
class Poll extends Base {
    constructor(client, message, p) {
        super(client);
        hidden(this, 'message', message);
        hidden(this, '_partial', !p);
        this.answers = new Collection();
        this.question = { text: null };
        this.allowMultiselect = false;
        this.layoutType = 1;
        this.expiresTimestamp = null;
        this.resultsFinalized = false;
        if (p) this._patch(p);
    }
    /** v1 Poll (snake_case), SDK anketi (camelCase) ya da v0 eki (+ results). */
    _patch(p) {
        const counts = (p.results && p.results.counts) || {};
        this.question = { text: String(p.question || '') };
        for (const a of p.answers || []) {
            const n = a.count !== undefined ? Number(a.count) || 0 : Number(counts[a.id]) || 0;
            const hit = this.answers.get(Number(a.id));
            if (hit) { hit.text = String(a.text || ''); hit.voteCount = n; } else this.answers.set(Number(a.id), new PollAnswer(this.client, this, { id: a.id, text: a.text, count: n }));
        }
        this.allowMultiselect = !!p.multiple;
        const exp = Date.parse(p.expires_at || p.expiresAt || '');
        this.expiresTimestamp = isNaN(exp) ? null : exp;
        const closedAt = p.closed_at || p.closedAt || null;
        this.resultsFinalized = p.closed !== undefined ? !!p.closed : (!!closedAt || (this.expiresTimestamp !== null && this.expiresTimestamp <= Date.now()));
        hidden(this, '_partial', false);
        return this;
    }
    get partial() { return this._partial; }
    get expiresAt() { return this.expiresTimestamp === null ? null : new Date(this.expiresTimestamp); }
    get messageId() { return this.message ? this.message.id : null; }
    get channelId() { return this.message ? this.message.channelId : null; }
    get guildId() { return this.message ? this.message.guildId : null; }
    get channel() { return this.message ? this.message.channel : null; }
    /** Anketi erken bitirir (Bot API v1: botun kendi anketi ya da Mesajları Yönet). Promise<Message> */
    end() {
        const c = this.client;
        const no = c._needV1('Anketi bitirme (poll.end)');
        if (no) return no;
        return c._v1call('poll.end', (bot) => bot.endPoll(this.message._key)).then((r) => {
            if (r && r.poll) this._patch(r.poll);
            return this.message;
        });
    }
    fetch() { return this.message && this.message.fetch ? this.message.fetch().then((m) => m.poll || this) : Promise.resolve(this); }
    toJSON() {
        return {
            question: this.question, answers: this.answers.map((a) => a.toJSON()), allowMultiselect: this.allowMultiselect,
            expiresTimestamp: this.expiresTimestamp, resultsFinalized: this.resultsFinalized,
        };
    }
}

/** Bir şıkkı oylayanlar (Bot API v1 poll.voters). */
class PollAnswerVoterManager {
    constructor(answer) {
        hidden(this, 'answer', answer);
        this.cache = new Collection();
    }
    get client() { return this.answer.client; }
    /** options: { limit (≤100) }; yoksa hepsi. Promise<Collection<id, User>> */
    fetch(options) {
        const c = this.client;
        const no = c._needV1('Oy verenler (poll.voters)');
        if (no) return no;
        const o = options || {};
        const msg = this.answer.poll && this.answer.poll.message;
        return c._v1call('poll.voters', (bot) => bot.getPollVoters(msg ? msg._key : '', this.answer.id, o.limit ? { limit: o.limit } : { all: true })).then((list) => {
            const out = new Collection();
            for (const u of list) {
                const user = c._user(u.userKey, { nickname: u.nickname, username: u.username, photo: u.photo, is_bot: u.isBot });
                this.cache.set(user.id, user);
                out.set(user.id, user);
            }
            return out;
        });
    }
}

class PollAnswer extends Base {
    constructor(client, poll, a) {
        super(client);
        hidden(this, 'poll', poll);
        this.id = Number(a.id);
        this.text = a.text === undefined || a.text === null ? null : String(a.text);
        this.emoji = null;
        this.voteCount = a.count === undefined || a.count === null ? 0 : Number(a.count) || 0;
        this.voters = new PollAnswerVoterManager(this);
    }
    get partial() { return !this.poll || this.poll.partial; }
    get pollMedia() { return { text: this.text, emoji: null }; }
    /** discord.js: fetchVoters({ limit }) → Collection<id, User>. */
    fetchVoters(options) { return this.voters.fetch(options); }
    toJSON() { return { id: this.id, text: this.text, voteCount: this.voteCount }; }
}

class MessageReaction {
    constructor(client, message, emoji, userKeys) {
        hidden(this, 'client', client);
        this.message = message;
        this.emoji = emoji;
        this.burstColors = [];
        const M = require('./managers');
        this.users = new M.ReactionUserManager(client, this);
        for (const k of userKeys || []) { const u = client._user(k); this.users.cache.set(u.id, u); }
        hidden(this, '_count', userKeys ? userKeys.length : null);
    }
    get count() { return this._count; }
    get me() { return !!this.client.user && this.users.cache.has(this.client.user.id); }
    get partial() { return this._count === null; }
    get countDetails() { return { burst: 0, normal: this._count || 0 }; }
    fetch() { return Promise.resolve(this); }
    /** Bu emojideki bütün tepkileri kaldırır (Bot API v1; Mesajları Yönet). */
    remove() {
        const c = this.client;
        const no = c._needV1('Bir emojideki tüm tepkileri kaldırma (reaction.remove)');
        if (no) return no;
        const e = this.emoji;
        const input = e._mediaKey ? { id: e._mediaKey } : { name: e.name };
        return c._v1call('reaction.clear', (bot) => bot.clearReactions(this.message._key, input)).then(() => {
            this.message.reactions.cache.delete(e.id || e.name);
            return this;
        });
    }
    react() { return this.message.react(this.emoji); }
    toJSON() { return { emoji: this.emoji.toJSON(), count: this._count }; }
}

/** Kanal emojisi / çıkartması (emoji.list; discord.js GuildEmoji). */
class GuildEmoji {
    constructor(client, guild, d) {
        hidden(this, 'client', client);
        hidden(this, '_mediaKey', d.id);
        this.guild = guild;
        this.name = d.name || null;
        this.id = client._ids.id('emoji', d.id, d.name ? { n: d.name } : undefined);
        this.animated = !!d.animated;
        this.available = true;
        this.managed = false;
        this.requiresColons = true;
        hidden(this, '_url', d.url || null);
        hidden(this, '_created', d.created_at ? Date.parse(d.created_at) : null);
    }
    get url() { return this._url; }
    imageURL() { return this._url; }
    get identifier() { return `${this.name || '_'}:${this.id}`; }
    get createdTimestamp() { return this._created; }
    get createdAt() { return this._created ? new Date(this._created) : null; }
    toString() { return `<${this.animated ? 'a' : ''}:${this.name || '_'}:${this.id}>`; }
    toJSON() { return { id: this.id, name: this.name, animated: this.animated, guildId: this.guild ? this.guild.id : null }; }
}

class Typing extends Base {
    constructor(client, channel, user) {
        super(client);
        this.channel = channel;
        this.user = user;
        this.startedTimestamp = Date.now();
    }
    get guild() { return this.channel.guild || null; }
    get member() { return this.guild ? this.client._member(this.guild, this.user) : null; }
    get startedAt() { return new Date(this.startedTimestamp); }
    inGuild() { return !!this.channel.guildId; }
}

// ================================================================== toplayıcılar
class Collector extends EventEmitter {
    constructor(client, options) {
        super();
        const o = options || {};
        hidden(this, 'client', client);
        this.filter = typeof o.filter === 'function' ? o.filter : () => true;
        this.options = o;
        this.collected = new Collection();
        this.ended = false;
        this.endReason = null;
        hidden(this, '_timeout', null);
        hidden(this, '_idle', null);
        hidden(this, '_processed', 0);
        if (o.time) this._timeout = setTimeout(() => this.stop('time'), o.time);
        if (o.idle) this._idle = setTimeout(() => this.stop('idle'), o.idle);
    }
    async _handle(key, item, ...args) {
        if (this.ended) return;
        this._processed++;
        let ok = false;
        try { ok = await this.filter(item, ...args, this.collected); } catch (e) { this.client.emit('error', e); }
        if (this.ended) return;
        if (ok) {
            this.collected.set(key, item);
            this.emit('collect', item, ...args);
            if (this._idle) { clearTimeout(this._idle); this._idle = setTimeout(() => this.stop('idle'), this.options.idle); }
        }
        this.checkEnd();
    }
    checkEnd() {
        const o = this.options;
        if (o.max && this.collected.size >= o.max) this.stop('limit');
        else if (o.maxProcessed && this._processed >= o.maxProcessed) this.stop('processedLimit');
        return this.ended;
    }
    resetTimer(opts) {
        const o = opts || {};
        if (this._timeout) { clearTimeout(this._timeout); this._timeout = setTimeout(() => this.stop('time'), o.time || this.options.time); }
        if (this._idle) { clearTimeout(this._idle); this._idle = setTimeout(() => this.stop('idle'), o.idle || this.options.idle); }
    }
    stop(reason = 'user') {
        if (this.ended) return;
        this.ended = true;
        this.endReason = reason;
        clearTimeout(this._timeout);
        clearTimeout(this._idle);
        this._detach();
        this.emit('end', this.collected, reason);
    }
    get next() {
        return new Promise((resolve, reject) => {
            if (this.ended) { reject(this.collected); return; }
            const done = () => { this.off('collect', onCollect); this.off('end', onEnd); };
            const onCollect = (item) => { done(); resolve(item); };
            const onEnd = () => { done(); reject(this.collected); };
            this.on('collect', onCollect);
            this.on('end', onEnd);
        });
    }
    async *[Symbol.asyncIterator]() {
        const queue = [];
        const onCollect = (item) => queue.push(item);
        this.on('collect', onCollect);
        try {
            while (queue.length || !this.ended) {
                if (queue.length) yield queue.shift();
                else await new Promise((r) => { const f = () => { this.off('collect', f); this.off('end', f); r(); }; this.once('collect', f); this.once('end', f); });
            }
        } finally { this.off('collect', onCollect); }
    }
    _detach() { }
}

class MessageCollector extends Collector {
    constructor(channel, options) {
        super(channel.client, options);
        this.channel = channel;
        const onMsg = (m) => { if (m.channelId === channel.id) this._handle(m.id, m); };
        const onDel = (m) => { if (this.collected.delete(m.id)) this.emit('dispose', m); };
        hidden(this, '_listeners', [['messageCreate', onMsg], ['messageDelete', onDel]]);
        for (const [e, f] of this._listeners) this.client.on(e, f);
    }
    _detach() { for (const [e, f] of this._listeners) this.client.off(e, f); }
}

class ReactionCollector extends Collector {
    constructor(message, options) {
        super(message.client, options);
        this.message = message;
        this.users = new Collection();
        this.total = 0;
        const onAdd = (r, user) => {
            if (r.message.id !== message.id) return;
            this.total++;
            this.users.set(user.id, user);
            this._handle(r.emoji.id || r.emoji.name, r, user);
        };
        const onRemove = (r, user) => {
            if (r.message.id !== message.id) return;
            this.total = Math.max(0, this.total - 1);
            this.emit('remove', r, user);
        };
        hidden(this, '_listeners', [['messageReactionAdd', onAdd], ['messageReactionRemove', onRemove]]);
        for (const [e, f] of this._listeners) this.client.on(e, f);
    }
    _detach() { for (const [e, f] of this._listeners) this.client.off(e, f); }
}

/**
 * Etkileşim toplayıcı (discord.js InteractionCollector): mesaj, oda ya da kanal kapsamındaki düğme/menü
 * tıklamaları (interactionType: ModalSubmit ise form gönderimleri). Olaylar: collect, end.
 */
class InteractionCollector extends Collector {
    constructor(client, options) {
        const o = options || {};
        super(client, o);
        const msg = o.message || null;
        this.messageId = msg ? msg.id : (o.messageKey ? client._ids.id('message', o.messageKey) : null);
        this.channelId = msg ? msg.channelId : (o.channel ? o.channel.id : o.channelId || null);
        this.guildId = msg ? msg.guildId : (o.guild ? o.guild.id : o.guildId || null);
        this.interactionType = o.interactionType || InteractionType.MessageComponent;
        this.componentType = o.componentType || null;
        this.users = new Collection();
        this.total = 0;
        const onIt = (it) => {
            if (it.type !== this.interactionType) return;
            if (this.componentType && it.componentType !== this.componentType) return;
            if (this.messageId && (!it.message || it.message.id !== this.messageId)) return;
            if (!this.messageId && this.channelId && it.channelId !== this.channelId) return;
            if (!this.messageId && !this.channelId && this.guildId && it.guildId !== this.guildId) return;
            this.total++;
            this.users.set(it.user.id, it.user);
            this._handle(it.id, it);
        };
        hidden(this, '_listeners', [['interactionCreate', onIt]]);
        for (const [e, f] of this._listeners) this.client.on(e, f);
    }
    _detach() { for (const [e, f] of this._listeners) this.client.off(e, f); }
}

/** İlk toplanan etkileşimle çözülür; süre dolarsa reddeder (discord.js awaitMessageComponent). */
function awaitInteraction(collector) {
    return new Promise((resolve, reject) => {
        collector.once('end', (collected, reason) => {
            const first = collected.first();
            if (first) resolve(first);
            else reject(new DiscordjsError('Collector received no interactions before ending with reason: ' + reason, 'InteractionCollectorError'));
        });
    });
}

function awaitCollector(collector, options) {
    const errors = (options && options.errors) || [];
    return new Promise((resolve, reject) => {
        collector.once('end', (collected, reason) => {
            if (errors.includes(reason)) reject(collected);
            else resolve(collected);
        });
    });
}

// ================================================================== uygulama komutları ve etkileşimler
class ApplicationCommand extends Base {
    constructor(client, d, guild) {
        super(client);
        hidden(this, '_vox', d);
        hidden(this, '_guild', guild || null);
        this.id = client._ids.id('command', d.id || d.name);
        this.applicationId = client.application ? client.application.id : null;
        this.guildId = guild ? guild.id : null;
        this.name = d.name;
        this.description = d.description || '';
        this.type = commandTypeOf(d);
        this.version = this.id;
        this.nsfw = !!d.nsfw;
        this.dmPermission = true;
        this.nameLocalizations = d.name_localizations || null;
        this.descriptionLocalizations = d.description_localizations || null;
        const perm = requiredPermOf(d);
        this.defaultMemberPermissions = perm ? new PermissionsBitField(BigInt(PermissionsBitField.fromVoxnupPerm(perm))).freeze() : null;
        const camel = (o) => {
            const out = { type: VOX_TYPE_TO_OPT[o.type] || ApplicationCommandOptionType.String, name: o.name, description: o.description || '' };
            if (o.type === 'subcommand' || o.type === 'subcommand_group') { out.options = (o.options || []).map(camel); return out; }
            return Object.assign(out, {
                required: !!o.required, choices: o.choices, minValue: o.min_value !== undefined ? o.min_value : o.min,
                maxValue: o.max_value !== undefined ? o.max_value : o.max, minLength: o.min_length, maxLength: o.max_length, autocomplete: !!o.autocomplete,
            });
        };
        this.options = (d.options || []).map(camel);
    }
    get guild() { return this._guild; }
    get manager() { return this._guild ? this._guild.commands : this.client.application.commands; }
    edit(data) { return this.manager.edit(this, data); }
    delete() { return this.manager.delete(this); }
    setName(name) { return this.edit({ name }); }
    setDescription(description) { return this.edit({ description }); }
    toString() { return `</${this.name}:${this.id}>`; }
    toJSON() { return { id: this.id, name: this.name, description: this.description, options: this.options }; }
}

/** Voxnup oda tipi (v1 metin ya da v0 sayı) → ChannelType. */
const roomTypeOf = (t) => {
    if (t === 'voice' || Number(t) === 1) return ChannelType.GuildVoice;
    if (t === 'stage' || Number(t) === 2) return ChannelType.GuildStageVoice;
    return ChannelType.GuildText;
};
/** v1 kullanıcı nesnesi → User._patch verisi. */
const v1UserData = (u) => ({ uid: u.id, id: u.id, nickname: u.nickname || undefined, username: u.username || undefined, photo: u.avatar_url || undefined, is_bot: !!u.is_bot });
/** v1 üye kaydı → GuildMember._patch verisi. */
const v1MemberData = (m) => ({ channel_nickname: m.nickname || null, joined_at: m.joined_at || null, roles: m.roles || [], is_owner: !!m.is_owner, timeout_until: m.timeout_until });

/** İç içe v1 seçenekleri → { group, sub, opts } (SDK flattenOptions ile aynı). */
function flattenV1(options) {
    let opts = options || [];
    let group = null;
    let sub = null;
    if (opts[0] && opts[0].type === 'subcommand_group') { group = opts[0].name; opts = opts[0].options || []; }
    if (opts[0] && opts[0].type === 'subcommand') { sub = opts[0].name; opts = opts[0].options || []; }
    return { group, sub, opts };
}

/**
 * SDK etkileşim bağlamı (v0 interaction_create ya da Bot API v1 interaction) → ortak biçim.
 * resolved: users/rooms/roles v0 biçiminde; members/messages/attachments v1 ham nesneleri.
 */
function interactionData(ctx) {
    const raw = (ctx.interaction && ctx.interaction.raw) || {};
    if (typeof raw.type === 'string') {
        const cmd = raw.command || null;
        const flat = flattenV1(cmd ? cmd.options : []);
        const r = (cmd && cmd.resolved) || {};
        const resolved = { users: {}, rooms: {}, roles: {}, members: r.members || {}, messages: r.messages || {}, attachments: r.attachments || {} };
        for (const [k, u] of Object.entries(r.users || {})) resolved.users[k] = v1UserData(u);
        for (const [k, x] of Object.entries(r.rooms || {})) resolved.rooms[k] = { name: x.name, type: x.type };
        for (const [k, x] of Object.entries(r.roles || {})) {
            resolved.roles[k] = { name: x.name, color: x.color, position: x.position, perms: x.permissions, hoist: x.hoist, everyone: x.is_everyone };
        }
        const u = raw.user || {};
        const t = Date.parse(raw.created_at);
        return {
            v1: true, kind: raw.type, id: raw.id || ctx.interaction.id, token: raw.token || '',
            roomKey: raw.room_id || ctx.roomKey || '', guildKey: raw.channel_id || ctx.channelKey || '',
            userKey: u.id || (ctx.user && ctx.user.userKey) || '', user: v1UserData(u), member: raw.member || null,
            createdTs: isNaN(t) ? Date.now() : t, locale: raw.locale || 'tr', isThread: !!ctx.isThread,
            command: cmd ? { id: cmd.id || null, name: cmd.name, type: cmd.type || 'chat', channelKey: null, targetId: cmd.target_id || null } : null,
            options: flat.opts, subcommand: flat.sub, group: flat.group, resolved,
            component: raw.component || null, modal: raw.modal || null, message: raw.message || null, raw,
        };
    }
    const u = raw.user || {};
    return {
        v1: false, kind: 'command', id: raw.interaction_id || ctx.interaction.id, token: raw.token || '',
        roomKey: raw.room_id || ctx.roomKey || '', guildKey: raw.channel_key || ctx.channelKey || '',
        userKey: u.uid || u.id || (ctx.user && ctx.user.userKey) || '', user: Object.assign({}, u, { is_bot: !!u.is_bot }), member: null,
        createdTs: raw.created_at ? (Number(raw.created_at) > 1e12 ? Number(raw.created_at) : Number(raw.created_at) * 1000) : Date.now(),
        locale: 'tr', isThread: !!raw.is_thread,
        command: { id: raw.command && raw.command.id ? raw.command.id : null, name: ctx.command, type: 'chat', channelKey: raw.command ? raw.command.channel_key : null, targetId: null },
        options: raw.options || [], subcommand: null, group: null, resolved: raw.resolved || {},
        component: null, modal: null, message: null, raw,
    };
}

class CommandInteractionOptionResolver {
    constructor(client, interaction, raw, resolved, extra) {
        const x = extra || {};
        hidden(this, 'client', client);
        hidden(this, '_it', interaction);
        hidden(this, '_resolved', resolved || {});
        hidden(this, '_group', x.group || null);
        hidden(this, '_subcommand', x.subcommand || null);
        hidden(this, '_hoistedOptions', (raw || []).map((o) => this._wrap(o)).concat(x.extra || []));
        // discord.js gibi: alt komut varsa data iç içe ({ name: alt, type: 1, options }).
        let data = this._hoistedOptions;
        if (this._subcommand) data = [{ name: this._subcommand, type: ApplicationCommandOptionType.Subcommand, options: data }];
        if (this._group) data = [{ name: this._group, type: ApplicationCommandOptionType.SubcommandGroup, options: data }];
        this.data = data;
        this.resolved = resolved || null;
    }
    _wrap(o) {
        const type = VOX_TYPE_TO_OPT[o.type] || ApplicationCommandOptionType.String;
        const out = { name: o.name, type, value: o.value };
        if (o.focused) out.focused = true;
        const r = this._resolved;
        const g = this._it.guild;
        const userOf = (key) => {
            const u = this.client._user(String(key), r.users && r.users[key]);
            out.user = u;
            out.value = u.id;
            if (g) {
                out.member = this.client._member(g, u);
                const m = r.members && r.members[key];
                if (m && m.user) out.member._patch(v1MemberData(m));
            }
        };
        const roleOf = (key) => {
            out.role = g ? g.roles._add(String(key), r.roles && r.roles[key]) : null;
            out.value = out.role ? out.role.id : key;
        };
        if (o.value === undefined || o.value === null || o.focused) return out;
        if (type === ApplicationCommandOptionType.User) userOf(o.value);
        else if (type === ApplicationCommandOptionType.Channel) {
            const room = r.rooms && r.rooms[o.value];
            out.channel = this.client._channel(String(o.value), { name: room && room.name, type: room ? roomTypeOf(room.type) : undefined, guildKey: g && g._key });
            out.value = out.channel.id;
        } else if (type === ApplicationCommandOptionType.Role) roleOf(o.value);
        else if (type === ApplicationCommandOptionType.Mentionable) {
            if (r.users && r.users[o.value]) userOf(o.value); else roleOf(o.value);
        } else if (type === ApplicationCommandOptionType.Attachment) {
            const a = r.attachments && r.attachments[o.value];
            out.attachment = new Attachment(this.client, a ? { file_id: a.id, file_name_real: a.filename, file_size: a.size, file_type: a.content_type, url: a.url } : { file_id: String(o.value) });
            out.value = out.attachment.id;
        }
        return out;
    }
    _get(name, required) {
        const o = this._hoistedOptions.find((x) => x.name === name);
        if (!o) {
            if (required) throw new DiscordjsTypeError(`@voxnup/bot/discord: zorunlu seçenek "${name}" bulunamadı`, 'CommandInteractionOptionNotFound');
            return null;
        }
        return o;
    }
    _typed(name, types, prop, required) {
        const o = this._get(name, required);
        if (!o) return null;
        if (!types.includes(o.type)) {
            throw new DiscordjsTypeError(`@voxnup/bot/discord: "${name}" seçeneğinin tipi ${o.type}; beklenen ${types.join('/')}`, 'CommandInteractionOptionType');
        }
        return o[prop] === undefined ? null : o[prop];
    }
    get(name, required = false) { return this._get(name, required); }
    getString(name, required) { const v = this._typed(name, [ApplicationCommandOptionType.String], 'value', required); return v === null ? null : String(v); }
    getInteger(name, required) { const v = this._typed(name, [ApplicationCommandOptionType.Integer], 'value', required); return v === null ? null : Math.trunc(Number(v)); }
    getNumber(name, required) { const v = this._typed(name, [ApplicationCommandOptionType.Number], 'value', required); return v === null ? null : Number(v); }
    getBoolean(name, required) {
        const v = this._typed(name, [ApplicationCommandOptionType.Boolean], 'value', required);
        return v === null ? null : (v === true || v === 1 || v === 'true' || v === '1');
    }
    getUser(name, required) { return this._typed(name, [ApplicationCommandOptionType.User, ApplicationCommandOptionType.Mentionable], 'user', required); }
    getMember(name) { const o = this._get(name, false); return o && o.member ? o.member : null; }
    getChannel(name, required, channelTypes) {
        const ch = this._typed(name, [ApplicationCommandOptionType.Channel], 'channel', required);
        if (ch && Array.isArray(channelTypes) && channelTypes.length && !channelTypes.includes(ch.type)) {
            throw new DiscordjsTypeError(`@voxnup/bot/discord: "${name}" seçeneğindeki oda türü beklenmiyor`, 'CommandInteractionOptionInvalidChannelType');
        }
        return ch;
    }
    getRole(name, required) { return this._typed(name, [ApplicationCommandOptionType.Role, ApplicationCommandOptionType.Mentionable], 'role', required); }
    getMentionable(name, required) {
        const o = this._get(name, required);
        if (!o) return null;
        return o.member || o.user || o.role || null;
    }
    getAttachment(name, required) { return this._typed(name, [ApplicationCommandOptionType.Attachment], 'attachment', required); }
    /** Alt komut adı (Bot API v1). required (varsayılan true) ve alt komut yoksa hata. */
    getSubcommand(required = true) {
        if (required && !this._subcommand) throw new DiscordjsTypeError('@voxnup/bot/discord: bu komutta alt komut seçilmedi', 'CommandInteractionOptionNoSubcommand');
        return this._subcommand;
    }
    getSubcommandGroup(required = false) {
        if (required && !this._group) throw new DiscordjsTypeError('@voxnup/bot/discord: bu komutta alt komut grubu seçilmedi', 'CommandInteractionOptionNoSubcommandGroup');
        return this._group;
    }
    /** Otomatik tamamlamada yazılan seçenek: değeri (full: { name, type, value, focused }). */
    getFocused(full = false) {
        const o = this._hoistedOptions.find((x) => x.focused);
        if (!o) throw new DiscordjsTypeError('@voxnup/bot/discord: odaklı seçenek yok (yalnız otomatik tamamlamada)', 'AutocompleteInteractionOptionNoFocusedOption');
        return full ? { name: o.name, type: o.type, value: o.value === undefined ? '' : o.value, focused: true } : (o.value === undefined ? '' : o.value);
    }
    /** Mesaja sağ tık komutunda hedef mesaj (seçenek adı 'message'). */
    getMessage(name, required) { return this._typed(name, [MESSAGE_OPTION], 'message', required); }
}
const MESSAGE_OPTION = -1; // sağ tık mesaj hedefi için iç tip

class InteractionResponse {
    constructor(interaction, messageKey) {
        hidden(this, 'interaction', interaction);
        hidden(this, 'client', interaction.client);
        hidden(this, '_messageKey', messageKey || '');
        this.id = messageKey ? interaction.client._ids.id('message', messageKey) : interaction.id;
    }
    fetch() { return this.interaction.fetchReply(); }
    edit(o) { return this.interaction.editReply(o); }
    delete() { return this.interaction.deleteReply(); }
    createMessageComponentCollector(options) {
        const it = this.interaction;
        const msg = it.message && !this._messageKey ? it.message : null;
        return new InteractionCollector(this.client, Object.assign({}, options, msg ? { message: msg } : this._messageKey ? { messageKey: this._messageKey } : { channelId: it.channelId }));
    }
    awaitMessageComponent(options) { return awaitInteraction(this.createMessageComponentCollector(Object.assign({}, options, { max: 1 }))); }
}

/** Tüm etkileşimlerin ortak alanları (discord.js BaseInteraction). */
class BaseInteraction extends Base {
    /** ctx: SDK etkileşim bağlamı (reply/defer/update/showModal...); d: interactionData(ctx). */
    constructor(client, ctx, d) {
        super(client);
        const data = d || interactionData(ctx);
        hidden(this, '_ctx', ctx);
        hidden(this, '_d', data);
        hidden(this, '_raw', data.raw);
        hidden(this, '_state', { replied: false, deferred: false, messageKey: '', ephemeral: false, update: false });
        this.id = client._ids.id('interaction', data.id);
        this.type = InteractionType.ApplicationCommand;
        hidden(this, '_roomKey', data.roomKey);
        hidden(this, '_guildKey', data.guildKey);
        this.channelId = this._roomKey ? client._ids.id('channel', this._roomKey) : null;
        this.guildId = this._guildKey ? client._ids.id('guild', this._guildKey) : null;
        this.applicationId = client.application ? client.application.id : null;
        this.token = data.token;
        this.version = 1;
        this.locale = data.locale;
        this.guildLocale = this.guildId ? 'tr' : null;
        this.createdTimestamp = data.createdTs;
        this.webhook = { id: this.applicationId };
        this.entitlements = new Collection();
        this.authorizingIntegrationOwners = {};
        this.context = this.guildId ? 0 : 1;
        this.user = client._user(data.userKey, data.user);
        if (this._guildKey && this._roomKey) client._noteRoom(this._roomKey, this._guildKey);
        this.member = this.guild ? client._member(this.guild, this.user) : null;
        if (this.member && data.member) this.member._patch(v1MemberData(data.member));
    }
    get replied() { return this._state.replied; }
    get deferred() { return this._state.deferred; }
    get ephemeral() { return this._state.replied || this._state.deferred ? this._state.ephemeral : null; }
    get guild() { return this._guildKey ? this.client._guild(this._guildKey) : null; }
    get channel() {
        return this.client._channel(this._roomKey, this._d.isThread ? { type: ChannelType.PublicThread, guildKey: this._guildKey } : { guildKey: this._guildKey });
    }
    get createdAt() { return new Date(this.createdTimestamp); }
    get memberPermissions() { return this.member ? this.member.permissions : null; }
    get appPermissions() { return new PermissionsBitField(PermissionsBitField.All).freeze(); }
    isChatInputCommand() { return false; }
    isCommand() { return false; }
    isRepliable() { return false; }
    isAutocomplete() { return false; }
    isButton() { return false; }
    isStringSelectMenu() { return false; }
    isAnySelectMenu() { return false; }
    isSelectMenu() { return false; }
    isUserSelectMenu() { return false; }
    isRoleSelectMenu() { return false; }
    isChannelSelectMenu() { return false; }
    isMentionableSelectMenu() { return false; }
    isModalSubmit() { return false; }
    isMessageComponent() { return false; }
    isContextMenuCommand() { return false; }
    isUserContextMenuCommand() { return false; }
    isMessageContextMenuCommand() { return false; }
    isPrimaryEntryPointCommand() { return false; }
    inGuild() { return !!this._guildKey; }
    inCachedGuild() { return !!this._guildKey; }
    inRawGuild() { return false; }
}

/** Yanıtlanabilen etkileşimler: reply, deferReply, editReply, followUp, deleteReply, fetchReply (+ v1: update, showModal). */
class RepliableInteraction extends BaseInteraction {
    isRepliable() { return true; }
    _alreadyErr() {
        return new DiscordjsError('@voxnup/bot/discord: bu etkileşim zaten yanıtlandı ya da ertelendi; editReply ya da followUp kullanın.', 'InteractionAlreadyReplied');
    }
    _notRepliedErr() {
        return new DiscordjsError('@voxnup/bot/discord: etkileşim henüz yanıtlanmadı ya da ertelenmedi.', 'InteractionNotReplied');
    }
    _asMessage(payload, key, ephemeral, raw) {
        const c = this.client;
        if (raw) return c._messageFromV1(raw);
        const d = {
            message_key: key || '', room_id: this._roomKey, channel_key: this._guildKey, message_text: payload.text,
            sender_id: c._host.userKey, sender_name: c.user ? c.user.globalName : '', sender_username: c.user ? c.user.username : '',
            interaction: { id: this._d.id, command: this.commandName || '', user_key: this.user._key },
        };
        if (key) { const cached = c._messagesByKey.get(key); if (cached) return cached; }
        const m = new Message(c, d, { embeds: payload.embeds });
        if (ephemeral) m.flags = new MessageFlagsBitField(64).freeze();
        if (key) c._cacheMessage(m);
        return m;
    }
    /** discord.js yanıt seçeneği → SDK yanıt gövdesi (bileşen ve dosya yalnız v1). */
    _body(payload, eph) {
        const body = { content: payload.text, embeds: payload.embeds, ephemeral: eph };
        if (this._d.v1) {
            if (payload.components !== undefined) body.components = payload.components;
            if (payload.files && payload.files.length) body.files = payload.files;
            if (payload.allowedMentions) body.allowedMentions = payload.allowedMentions;
        }
        return body;
    }
    _respond(kind, options) {
        let payload;
        try { payload = this.client._payload(options); } catch (e) { return Promise.reject(e); }
        const eph = isEphemeral(options);
        const body = this._body(payload, eph);
        const p = kind === 'followup' ? this._ctx.followUp(body) : this._ctx.reply(body);
        return p.then((r) => ({ payload, key: (r && r.messageKey) || '', eph, raw: r && r.message && r.message.raw }), (e) => { throw this.client._serverErr(this.client._apiErr(e, 'interaction.respond'), 'interaction_respond'); });
    }
    reply(options) {
        const st = this._state;
        if (st.replied || st.deferred) return Promise.reject(this._alreadyErr());
        st.replied = true;
        st.ephemeral = isEphemeral(options);
        return this._respond('reply', options).then(({ payload, key, eph, raw }) => {
            if (key && !eph) st.messageKey = key;
            const o = options && typeof options === 'object' ? options : {};
            const msg = () => this._asMessage(payload, key, eph, raw);
            if (o.fetchReply) return msg();
            if (o.withResponse) return new InteractionCallbackResponse(this, msg());
            return new InteractionResponse(this, key);
        }, (e) => { st.replied = false; throw e; });
    }
    deferReply(options) {
        const st = this._state;
        if (st.replied || st.deferred) return Promise.reject(this._alreadyErr());
        st.deferred = true;
        st.ephemeral = isEphemeral(options);
        return this._ctx.defer({ ephemeral: st.ephemeral }).then(() => {
            const o = options || {};
            if (o.withResponse) return new InteractionCallbackResponse(this, null);
            return new InteractionResponse(this);
        }, (e) => { st.deferred = false; throw this.client._serverErr(this.client._apiErr(e, 'interaction.respond'), 'interaction_respond'); });
    }
    _editOptions(options) {
        if (typeof options === 'object' && options && typeof options.toJSON === 'function') return { embeds: [options] };
        if (typeof options === 'object' && options) return options;
        return { content: options };
    }
    editReply(options) {
        const st = this._state;
        if (!st.replied && !st.deferred) return Promise.reject(this._notRepliedErr());
        if (this._d.v1) {
            // Bot API v1: interaction.edit_reply (ertelenmiş yanıtı doldurur, gizli yanıtı da düzenler).
            const o = this._editOptions(options);
            let payload;
            try { payload = this.client._payload(o); } catch (e) { return Promise.reject(e); }
            const body = this.client._bodyV1(payload, true);
            const target = o.message && o.message !== '@original' ? this.client._messageKeyOf(o.message) : null;
            st.replied = true;
            return this._ctx.editReply(body, target ? { messageKey: target } : undefined).then((r) => {
                const raw = r && r.message && r.message.raw;
                if (raw && !raw.ephemeral && !target && !st.update && !st.messageKey) st.messageKey = raw.id;
                return raw ? this.client._messageFromV1(raw) : this._asMessage(payload, (r && r.messageKey) || '', st.ephemeral);
            }, (e) => { throw this.client._apiErr(e, 'interaction.edit_reply'); });
        }
        if (!st.replied) {
            // Ertelenmiş yanıtı tamamla: görünürlük deferReply'dan gelir.
            st.replied = true;
            const o = typeof options === 'object' && options && !(typeof options.toJSON === 'function')
                ? Object.assign({}, options, { ephemeral: st.ephemeral, flags: undefined }) : { content: options, ephemeral: st.ephemeral };
            if (typeof options === 'object' && options && typeof options.toJSON === 'function') { o.content = undefined; o.embeds = [options]; }
            return this._respond('reply', o).then(({ payload, key, eph, raw }) => {
                if (key && !eph) st.messageKey = key;
                return this._asMessage(payload, key, eph, raw);
            });
        }
        if (st.messageKey) {
            const m = this._asMessage({ text: '', embeds: [] }, st.messageKey, false);
            return this.client._edit(m, options);
        }
        return rejectUnsupported('Gizli (ephemeral) yanıtı düzenleme (editReply)');
    }
    followUp(options) {
        const st = this._state;
        if (!st.replied && !st.deferred) return Promise.reject(this._notRepliedErr());
        const first = !st.replied;
        st.replied = true;
        return this._respond(first ? 'reply' : 'followup', first && typeof options === 'object' && options
            ? Object.assign({}, options, { ephemeral: st.ephemeral || isEphemeral(options) }) : options).then(({ payload, key, eph, raw }) => {
            if (first && key && !eph && !st.update) st.messageKey = key;
            return this._asMessage(payload, key, eph, raw);
        });
    }
    fetchReply() {
        if (!this._state.messageKey) return rejectUnsupported('Gizli ya da henüz gönderilmemiş yanıtı çekme (fetchReply)');
        return Promise.resolve(this._asMessage({ text: '', embeds: [] }, this._state.messageKey, false));
    }
    deleteReply(message) {
        const key = message && message !== '@original' ? this.client._messageKeyOf(message) : this._state.messageKey;
        if (this._d.v1) {
            return this._ctx.deleteReply(key || undefined).then(() => {
                const m = key && this.client._messagesByKey.get(key);
                if (m) m._deleted = true;
            }, (e) => { throw this.client._apiErr(e, 'interaction.delete_reply'); });
        }
        if (!key) return rejectUnsupported('Gizli yanıtı silme (deleteReply)');
        return this.client._deleteMessage(key).then(() => undefined);
    }
    /** Form açar (Bot API v1; yalnız ilk yanıt olabilir, ertelemeden sonra olmaz). */
    showModal(modal) {
        if (!this._d.v1) return rejectUnsupported('Formlar (showModal; Bot API v1 sunucusu gerekir)');
        const st = this._state;
        if (st.replied || st.deferred) return Promise.reject(this._alreadyErr());
        let data;
        try { data = toVoxnupModal(modal, (id) => this.client._ids.key(String(id), 'emoji') || String(id)); } catch (e) { return Promise.reject(e); }
        st.replied = true;
        return this._ctx.showModal(data).then(() => undefined, (e) => { st.replied = false; throw this.client._apiErr(e, 'interaction.respond'); });
    }
    /** Bu kullanıcının bir sonraki form gönderimini bekler. options: { filter, time } (süre dolarsa reddeder). */
    awaitModalSubmit(options) { return this.client._awaitModal(this.user.id, options); }
    /** Bileşenin mesajını yerinde düzenler (düğme/menü ya da mesajdan açılmış form). */
    update(options) {
        if (!this._d.v1 || !this._d.message && !this._d.component) return rejectUnsupported('Mesajı güncelleme (interaction.update; yalnız düğme, menü ya da mesajdan açılan form)');
        const st = this._state;
        if (st.replied || st.deferred) return Promise.reject(this._alreadyErr());
        let payload;
        try { payload = this.client._payload(this._editOptions(options)); } catch (e) { return Promise.reject(e); }
        st.replied = true;
        st.update = true;
        return this._ctx.update(this.client._bodyV1(payload, true)).then((r) => {
            const raw = r && r.message && r.message.raw;
            const msg = raw ? this.client._messageFromV1(raw) : this.message;
            const o = options && typeof options === 'object' ? options : {};
            if (o.fetchReply) return msg;
            if (o.withResponse) return new InteractionCallbackResponse(this, msg);
            return new InteractionResponse(this, msg && msg._key);
        }, (e) => { st.replied = false; st.update = false; throw this.client._apiErr(e, 'interaction.respond'); });
    }
    /** Düğmenin yükleniyor göstergesini kapatır; mesaj sonra editReply ile düzenlenebilir. */
    deferUpdate(options) {
        if (!this._d.v1 || !this._d.message && !this._d.component) return rejectUnsupported('Bileşen güncelleme (deferUpdate)');
        const st = this._state;
        if (st.replied || st.deferred) return Promise.reject(this._alreadyErr());
        st.deferred = true;
        st.update = true;
        return this._ctx.deferUpdate().then(() => {
            const o = options || {};
            if (o.withResponse) return new InteractionCallbackResponse(this, null);
            return new InteractionResponse(this, this.message && this.message._key);
        }, (e) => { st.deferred = false; st.update = false; throw this.client._apiErr(e, 'interaction.respond'); });
    }
}
unsupportedMethods(RepliableInteraction.prototype, { sendPremiumRequired: 'sendPremiumRequired', launchActivity: 'Etkinlik başlatma (launchActivity)' });

/** Uygulama komutu etkileşimi (slash ve sağ tık; discord.js CommandInteraction). */
class CommandInteraction extends RepliableInteraction {
    constructor(client, ctx, d) {
        super(client, ctx, d);
        const data = this._d;
        const cmd = data.command || {};
        this.type = InteractionType.ApplicationCommand;
        this.commandType = ApplicationCommandType.ChatInput;
        this.commandName = cmd.name || ctx.command;
        this.commandId = cmd.id ? client._ids.id('command', cmd.id) : null;
        this.commandGuildId = cmd.channelKey ? client._ids.id('guild', cmd.channelKey) : null;
        this.options = new CommandInteractionOptionResolver(client, this, data.options, data.resolved, { subcommand: data.subcommand, group: data.group });
    }
    get command() { return this.client.application.commands.cache.get(this.commandId) || null; }
    isCommand() { return true; }
    toString() { return '/' + this.commandName; }
}
unsupportedMethods(CommandInteraction.prototype, { update: 'Komutta mesaj güncelleme (interaction.update; yalnız bileşenlerde)', deferUpdate: 'Komutta deferUpdate (yalnız bileşenlerde)' });

class ChatInputCommandInteraction extends CommandInteraction {
    isChatInputCommand() { return true; }
    toString() {
        const o = this.options;
        return '/' + [this.commandName, o._group, o._subcommand].filter(Boolean).join(' ');
    }
}

/** Sağ tık komutu (Bot API v1). targetId: hedef kullanıcının ya da mesajın kimliği. */
class ContextMenuCommandInteraction extends CommandInteraction {
    constructor(client, ctx, d) {
        super(client, ctx, d);
        hidden(this, '_targetKey', (this._d.command && this._d.command.targetId) || null);
    }
    isContextMenuCommand() { return true; }
}
class UserContextMenuCommandInteraction extends ContextMenuCommandInteraction {
    constructor(client, ctx, d) {
        super(client, ctx, d);
        this.commandType = ApplicationCommandType.User;
        const key = this._targetKey;
        const r = this._d.resolved;
        this.targetId = key ? client._ids.id('user', key) : null;
        const extra = { name: 'user', type: ApplicationCommandOptionType.User, value: this.targetId };
        if (key) {
            extra.user = this.targetUser;
            const m = this.targetMember;
            if (m) extra.member = m;
        }
        this.options = new CommandInteractionOptionResolver(client, this, [], r, { extra: key ? [extra] : [] });
        void r;
    }
    get targetUser() { return this._targetKey ? this.client._user(this._targetKey, this._d.resolved.users[this._targetKey]) : null; }
    get targetMember() {
        const g = this.guild;
        if (!g || !this._targetKey) return null;
        const m = this.client._member(g, this.targetUser);
        const raw = this._d.resolved.members && this._d.resolved.members[this._targetKey];
        if (raw) m._patch(v1MemberData(raw));
        return m;
    }
    isUserContextMenuCommand() { return true; }
}
class MessageContextMenuCommandInteraction extends ContextMenuCommandInteraction {
    constructor(client, ctx, d) {
        super(client, ctx, d);
        this.commandType = ApplicationCommandType.Message;
        const key = this._targetKey;
        this.targetId = key ? client._ids.id('message', key) : null;
        const tm = this.targetMessage;
        this.options = new CommandInteractionOptionResolver(client, this, [], this._d.resolved, { extra: tm ? [{ name: 'message', type: MESSAGE_OPTION, value: tm.id, message: tm }] : [] });
    }
    get targetMessage() {
        const raw = this._targetKey && this._d.resolved.messages && this._d.resolved.messages[this._targetKey];
        if (raw) return this.client._messageFromV1(raw);
        return this._targetKey ? this.client._messagesByKey.get(this._targetKey) || null : null;
    }
    isMessageContextMenuCommand() { return true; }
}

/** Otomatik tamamlama isteği (Bot API v1): options.getFocused() + respond(choices) (3 sn içinde, en çok 25). */
class AutocompleteInteraction extends BaseInteraction {
    constructor(client, ctx, d) {
        super(client, ctx, d);
        const data = this._d;
        const cmd = data.command || {};
        this.type = InteractionType.ApplicationCommandAutocomplete;
        this.commandType = ApplicationCommandType.ChatInput;
        this.commandName = cmd.name || ctx.command;
        this.commandId = cmd.id ? client._ids.id('command', cmd.id) : null;
        this.commandGuildId = null;
        this.responded = false;
        this.options = new CommandInteractionOptionResolver(client, this, data.options, data.resolved, { subcommand: data.subcommand, group: data.group });
    }
    get command() { return this.client.application.commands.cache.get(this.commandId) || null; }
    isAutocomplete() { return true; }
    respond(choices) {
        if (this.responded) return Promise.reject(new DiscordjsError('@voxnup/bot/discord: otomatik tamamlamaya zaten yanıt verildi.', 'InteractionAlreadyReplied'));
        this.responded = true;
        const list = (choices || []).map((c) => (c && typeof c === 'object' ? { name: String(c.name), value: c.value } : { name: String(c), value: String(c) }));
        return this._ctx.respond(list).then(() => undefined, (e) => { throw this.client._apiErr(e, 'interaction.respond'); });
    }
}

/** Düğme ya da seçim menüsü tıklaması (Bot API v1; discord.js MessageComponentInteraction). */
class MessageComponentInteraction extends RepliableInteraction {
    constructor(client, ctx, d) {
        super(client, ctx, d);
        const c = this._d.component || {};
        this.type = InteractionType.MessageComponent;
        this.customId = c.custom_id || ctx.customId || '';
        this.componentType = COMPONENT_TYPE_OF[c.type] || ComponentType.Button;
        hidden(this, '_messageKey', c.message_id || (this._d.message && this._d.message.id) || '');
        hidden(this, '_message', null);
    }
    /** Bileşenin bulunduğu mesaj. */
    get message() {
        if (this._message) return this._message;
        const raw = this._d.message;
        let m = raw ? this.client._messageFromV1(raw) : this.client._messagesByKey.get(this._messageKey);
        if (!m && this._messageKey) m = new Message(this.client, { message_key: this._messageKey, room_id: this._roomKey, channel_key: this._guildKey }, { partial: true });
        this._message = m || null;
        return this._message;
    }
    /** Tıklanan bileşen (mesajdaki). */
    get component() {
        const m = this.message;
        if (!m) return null;
        for (const row of m.components) for (const c of row.components || []) if (c.customId === this.customId) return c;
        return null;
    }
    isMessageComponent() { return true; }
}
class ButtonInteraction extends MessageComponentInteraction { isButton() { return true; } }
class StringSelectMenuInteraction extends MessageComponentInteraction {
    constructor(client, ctx, d) {
        super(client, ctx, d);
        this.values = ((this._d.component && this._d.component.values) || ctx.values || []).slice();
    }
    isStringSelectMenu() { return true; }
    isAnySelectMenu() { return true; }
    isSelectMenu() { return true; }
}

const COMPONENT_TYPE_OF = {
    button: ComponentType.Button, string_select: ComponentType.StringSelect, user_select: ComponentType.UserSelect,
    role_select: ComponentType.RoleSelect, mentionable_select: ComponentType.MentionableSelect, room_select: ComponentType.ChannelSelect,
};
/**
 * Varlık menüsü seçimi (ops.md §11.10): values Voxnup kimlikleri → Discord kimlikleri; users/members/roles/channels
 * koleksiyonları component.resolved'dan.
 */
class EntitySelectMenuInteraction extends MessageComponentInteraction {
    constructor(client, ctx, d) {
        super(client, ctx, d);
        const comp = this._d.component || {};
        const r = comp.resolved || {};
        const g = this.guild;
        this.users = new Collection();
        this.members = new Collection();
        this.roles = new Collection();
        this.channels = new Collection();
        const ids = [];
        for (const key of (comp.values || ctx.values || [])) {
            const k = String(key);
            if (r.users && r.users[k]) {
                const u = client._user(k, v1UserData(r.users[k]));
                this.users.set(u.id, u);
                if (g) {
                    const m = client._member(g, u);
                    if (r.members && r.members[k] && r.members[k].user) m._patch(v1MemberData(r.members[k]));
                    this.members.set(u.id, m);
                }
                ids.push(u.id);
            } else if (r.roles && r.roles[k]) {
                const x = r.roles[k];
                const role = g ? g.roles._add(k, { name: x.name, color: x.color, position: x.position, perms: x.permissions, hoist: x.hoist, everyone: x.is_everyone }) : null;
                if (role) this.roles.set(role.id, role);
                ids.push(role ? role.id : k);
            } else if (r.rooms && r.rooms[k]) {
                const x = r.rooms[k];
                const ch = client._channel(k, { name: x.name, type: roomTypeOf(x.type), guildKey: g && g._key });
                this.channels.set(ch.id, ch);
                ids.push(ch.id);
            } else ids.push(k);
        }
        this.values = ids;
    }
    isAnySelectMenu() { return true; }
    isSelectMenu() { return true; }
}
class UserSelectMenuInteraction extends EntitySelectMenuInteraction { isUserSelectMenu() { return true; } }
class RoleSelectMenuInteraction extends EntitySelectMenuInteraction { isRoleSelectMenu() { return true; } }
class ChannelSelectMenuInteraction extends EntitySelectMenuInteraction { isChannelSelectMenu() { return true; } }
class MentionableSelectMenuInteraction extends EntitySelectMenuInteraction { isMentionableSelectMenu() { return true; } }
const SELECT_INTERACTION = {
    user_select: UserSelectMenuInteraction, role_select: RoleSelectMenuInteraction,
    room_select: ChannelSelectMenuInteraction, mentionable_select: MentionableSelectMenuInteraction,
};

/** Form alanları (discord.js ModalSubmitFields). */
class ModalSubmitFields {
    constructor(fields) {
        this.fields = new Collection();
        for (const [k, v] of Object.entries(fields || {})) this.fields.set(k, { customId: k, type: ComponentType.TextInput, value: String(v === null || v === undefined ? '' : v) });
        this.components = [];
    }
    getField(customId, type) {
        const f = this.fields.get(customId);
        if (!f) throw new DiscordjsTypeError(`@voxnup/bot/discord: formda "${customId}" alanı yok`, 'ModalSubmitInteractionFieldNotFound');
        if (type !== undefined && f.type !== type) throw new DiscordjsTypeError(`@voxnup/bot/discord: "${customId}" alanının tipi ${f.type}`, 'ModalSubmitInteractionFieldType');
        return f;
    }
    getTextInputValue(customId) { return this.getField(customId, ComponentType.TextInput).value; }
}

/** Form gönderimi (Bot API v1). Mesajdaki bileşenden açıldıysa message dolu, update/deferUpdate olur. */
class ModalSubmitInteraction extends RepliableInteraction {
    constructor(client, ctx, d) {
        super(client, ctx, d);
        const m = this._d.modal || {};
        this.type = InteractionType.ModalSubmit;
        this.customId = m.custom_id || ctx.customId || '';
        this.fields = new ModalSubmitFields(m.fields || ctx.fields);
        this.components = [];
        hidden(this, '_message', null);
    }
    get message() {
        if (this._message) return this._message;
        const raw = this._d.message;
        this._message = raw ? this.client._messageFromV1(raw) : null;
        return this._message;
    }
    isFromMessage() { return !!this._d.message; }
    isModalSubmit() { return true; }
}

/** SDK bağlamı → uygun discord.js etkileşim sınıfı. */
function createInteraction(client, ctx) {
    const d = interactionData(ctx);
    const kind = d.v1 ? d.kind : 'command';
    if (kind === 'component') {
        const t = (d.component && d.component.type) || (ctx.component && ctx.component.type);
        if (SELECT_INTERACTION[t]) return new SELECT_INTERACTION[t](client, ctx, d);
        return t === 'string_select' ? new StringSelectMenuInteraction(client, ctx, d) : new ButtonInteraction(client, ctx, d);
    }
    if (kind === 'modal_submit') return new ModalSubmitInteraction(client, ctx, d);
    if (kind === 'autocomplete') return new AutocompleteInteraction(client, ctx, d);
    const ct = d.command && d.command.type;
    if (ct === 'user') return new UserContextMenuCommandInteraction(client, ctx, d);
    if (ct === 'message') return new MessageContextMenuCommandInteraction(client, ctx, d);
    return new ChatInputCommandInteraction(client, ctx, d);
}

class InteractionCallbackResponse {
    constructor(interaction, message) {
        hidden(this, 'client', interaction.client);
        this.interaction = { id: interaction.id, type: interaction.type, responseMessageId: message ? message.id : null, responseMessageEphemeral: !!interaction.ephemeral };
        this.resource = message ? { type: 4, message } : { type: 5, message: null };
    }
}

module.exports = {
    Base, User, ClientUser, Presence, Activity, Guild, Role, GuildMember, VoiceState,
    BaseChannel, GuildChannelBase, TextChannel, NewsChannel, VoiceChannel, StageChannel, ThreadChannel, CategoryChannel, DMChannel,
    CHANNEL_CLASSES, MessageMentions, Message, Attachment, MemberRoles, ReactionEmoji, MessageReaction, Typing,
    Poll, PollAnswer, PollAnswerVoterManager,
    Collector, MessageCollector, ReactionCollector,
    InteractionCollector, awaitInteraction,
    ApplicationCommand, CommandInteractionOptionResolver, InteractionResponse, InteractionCallbackResponse,
    BaseInteraction, RepliableInteraction, CommandInteraction, ChatInputCommandInteraction, ContextMenuCommandInteraction,
    UserContextMenuCommandInteraction, MessageContextMenuCommandInteraction, AutocompleteInteraction, MessageComponentInteraction,
    ButtonInteraction, StringSelectMenuInteraction, GuildEmoji, AutoModerationActionExecution, UserSelectMenuInteraction, RoleSelectMenuInteraction,
    ChannelSelectMenuInteraction, MentionableSelectMenuInteraction, ModalSubmitInteraction, ModalSubmitFields, createInteraction, interactionData,
    PermissionOverwrites, Invite, Webhook, GuildAuditLogs, GuildAuditLogsEntry, roomTypeOf,
    STATUS_TO_VOX, VOX_TO_STATUS,
};
