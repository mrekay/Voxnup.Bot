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
    ChannelType, InteractionType, ApplicationCommandType, ApplicationCommandOptionType, MessageType, ActivityType,
} = require('./util/constants');
const { PermissionsBitField, MessageFlagsBitField, isEphemeral } = require('./util/bitfield');
const { Embed, VOX_TYPE_TO_OPT } = require('./builders');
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
    toJSON() { return { id: this.id, name: this.name }; }
}
unsupportedGetters(Guild.prototype, {
    rulesChannel: 'Kurallar odası (Guild.rulesChannel)',
    invites: 'Davetler (Guild.invites)',
    emojis: 'Kanal emojileri (Guild.emojis)',
    stickers: 'Çıkartmalar (Guild.stickers)',
    scheduledEvents: 'Etkinlikler (Guild.scheduledEvents)',
    autoModerationRules: 'AutoMod kuralları (Guild.autoModerationRules)',
    voiceStates: 'Ses durumları listesi (Guild.voiceStates; voiceStateUpdate olayını kullanın)',
});
unsupportedMethods(Guild.prototype, {
    leave: 'Kanaldan ayrılma (Guild.leave)', edit: 'Kanal ayarlarını düzenleme (Guild.edit)',
    setName: 'Kanal adını değiştirme (Guild.setName)', setIcon: 'Kanal simgesi (Guild.setIcon)', fetchAuditLogs: 'Denetim kaydı (fetchAuditLogs)',
    fetchWebhooks: 'Webhook listesi (fetchWebhooks)', fetchInvites: 'Davet listesi (fetchInvites)', fetchIntegrations: 'Entegrasyonlar (fetchIntegrations)',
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
        this.mentionable = !everyone;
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
}
unsupportedMethods(Role.prototype, {
    edit: 'Rol düzenleme (Role.edit)', delete: 'Rol silme (Role.delete)', setName: 'Rol düzenleme (setName)', setColor: 'Rol düzenleme (setColor)',
    setPermissions: 'Rol izinleri (setPermissions)', setPosition: 'Rol sırası (setPosition)',
});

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
    /** Rolleri (discord.js GuildMemberRoleManager benzeri, salt okunur). Üye kaydı yüklenmiş olmalı. */
    get roles() {
        if (!this._roleKeys) {
            return unsupported("Üye rolleri (GuildMember.roles): üye kaydı yüklenmedi; önce 'await guild.members.fetch(id)' çağırın");
        }
        return new MemberRoles(this);
    }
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
        if (ms === null || ms === undefined || ms === 0) return this.client._removeTimeout(this).then(() => this);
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

/** GuildMember.roles (salt okunur). */
class MemberRoles {
    constructor(member) {
        hidden(this, 'member', member);
        hidden(this, 'guild', member.guild);
        const c = new Collection();
        const ev = member.guild.roles.everyone;
        for (const k of member._roleKeys) { const r = member.guild.roles._byKey(k); if (r && r !== ev) c.set(r.id, r); }
        c.set(ev.id, ev);
        this.cache = c;
    }
    get highest() {
        let best = null;
        for (const r of this.cache.values()) if (!best || (r._position || 0) > (best._position || 0)) best = r;
        return best;
    }
    get hoist() { let b = null; for (const r of this.cache.values()) if (r.hoist && (!b || (r._position || 0) > (b._position || 0))) b = r; return b; }
    get color() { let b = null; for (const r of this.cache.values()) if (r.color && (!b || (r._position || 0) > (b._position || 0))) b = r; return b; }
    resolve(x) { return this.cache.get(typeof x === 'object' && x ? x.id : x) || null; }
    has(x) { return this.cache.has(typeof x === 'object' && x ? x.id : x); }
    valueOf() { return this.cache; }
    add() { return rejectUnsupported('Rol verme (member.roles.add)'); }
    remove() { return rejectUnsupported('Rol alma (member.roles.remove)'); }
    set() { return rejectUnsupported('Rolleri değiştirme (member.roles.set)'); }
}
unsupportedGetters(GuildMember.prototype, {
    communicationDisabledUntil: 'GuildMember.communicationDisabledUntil',
    communicationDisabledUntilTimestamp: 'GuildMember.communicationDisabledUntilTimestamp',
});
unsupportedMethods(GuildMember.prototype, {
    setNickname: 'Takma ad değiştirme (setNickname)',
    edit: 'Üye düzenleme (GuildMember.edit)',
});
GuildMember.prototype.isCommunicationDisabled = function () { return unsupported('GuildMember.isCommunicationDisabled'); };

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
        return this.client._request('move_user', { user_id: this._member.user._key, room_id: roomKey }).then(() => this._member);
    }
    /** Üyeyi ses odasından çıkarır (kick_from_room). */
    disconnect() {
        if (!this._roomKey) return Promise.reject(compatError('üye bir ses odasında değil (ya da bot bunu görmedi)'));
        return this.client._request('kick_from_room', { room_id: this._roomKey, user_id: this._member.user._key, user_jid: '' }).then(() => this._member);
    }
    setDeaf(deaf = true) {
        if (!this._roomKey) return Promise.reject(compatError('üye bir ses odasında değil (ya da bot bunu görmedi)'));
        return this.client._request(deaf ? 'deafen_user' : 'undeafen_user', { room_id: this._roomKey, user_id: this._member.user._key }).then(() => this._member);
    }
    setMute(mute = true) {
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
        this.client._host.sendAction('typing_start', { room_id: this._key }, { counts: false, bypassAllowlist: true });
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
    createMessageComponentCollector() { return unsupported('Bileşen toplayıcı (createMessageComponentCollector)'); }
    awaitMessageComponent() { return rejectUnsupported('Bileşen bekleme (awaitMessageComponent)'); }
    toJSON() { return { id: this.id, type: this.type, name: this.name || null, guildId: this.guildId || null }; }
}
unsupportedMethods(BaseChannel.prototype, {
    delete: 'Oda silme (channel.delete)', edit: 'Oda düzenleme (channel.edit)', setName: 'Oda adını değiştirme (setName)',
    setTopic: 'Oda konusunu değiştirme (setTopic)', clone: 'Oda kopyalama (clone)', createInvite: 'Davet oluşturma (createInvite)',
    setRateLimitPerUser: 'Yavaş mod (setRateLimitPerUser)', createWebhook: 'Webhook oluşturma (createWebhook)', fetchWebhooks: 'Webhook listesi (fetchWebhooks)',
    setParent: 'Kategori değiştirme (setParent)', setPosition: 'Oda sırası (setPosition)', lockPermissions: 'İzin eşitleme (lockPermissions)',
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
    get permissionOverwrites() { return unsupported('Oda izinleri (permissionOverwrites)'); }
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
    get bitrate() { return 96000; }
    get userLimit() { return this._need('Oda kişi sınırı (userLimit)').userLimit || 0; }
    get joinable() { return !this._info || this._info.perms.includes('connect'); }
    get speakable() { return !this._info || this._info.perms.includes('speak'); }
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
    join() { return rejectUnsupported('Konu başlığına katılma (thread.join)'); }
    leave() { return rejectUnsupported('Konu başlığından ayrılma (thread.leave)'); }
    setArchived() { return rejectUnsupported('Konu başlığını arşivleme (setArchived)'); }
    setLocked() { return rejectUnsupported('Konu başlığını kilitleme (setLocked)'); }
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
        this.attachments = new Collection();
        const files = Array.isArray(d.files) ? d.files
            : atts.filter((a) => a && a.type === 'file' && a.data).map((a) => Object.assign({}, a.data, { url: a.url }));
        for (const f of files) { const at = new Attachment(client, f); this.attachments.set(at.id, at); }
        this.stickers = new Collection();
        this.position = null;
        this.flags = new MessageFlagsBitField(0).freeze();
        this.activity = null;
        this.poll = null;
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
    get pinnable() { return false; }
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
    pin: 'Mesaj sabitleme (message.pin)', unpin: 'Sabitlemeyi kaldırma (message.unpin)',
    startThread: 'Mesajdan konu başlığı açma (message.startThread)', crosspost: 'Duyuru yayınlama (crosspost)',
    suppressEmbeds: 'Embed gizleme (suppressEmbeds)', removeAttachments: 'Ek kaldırma (removeAttachments)',
    forward: 'Mesaj iletme (message.forward)', awaitMessageComponent: 'Bileşen bekleme (awaitMessageComponent)',
});
Message.prototype.createMessageComponentCollector = function () { return unsupported('Bileşen toplayıcı (createMessageComponentCollector)'); };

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
    remove() { return rejectUnsupported('Başkalarının tepkisini kaldırma (reaction.remove)'); }
    react() { return this.message.react(this.emoji); }
    toJSON() { return { emoji: this.emoji.toJSON(), count: this._count }; }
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
        this.type = ApplicationCommandType.ChatInput;
        this.version = this.id;
        this.nsfw = false;
        this.dmPermission = true;
        this.nameLocalizations = null;
        this.descriptionLocalizations = null;
        this.defaultMemberPermissions = d.required_perm
            ? new PermissionsBitField(BigInt(PermissionsBitField.fromVoxnupPerm(d.required_perm))).freeze() : null;
        this.options = (d.options || []).map((o) => ({
            type: VOX_TYPE_TO_OPT[o.type] || ApplicationCommandOptionType.String, name: o.name, description: o.description || '',
            required: !!o.required, choices: o.choices, minValue: o.min, maxValue: o.max, minLength: o.min_length, maxLength: o.max_length,
        }));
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

class CommandInteractionOptionResolver {
    constructor(client, interaction, raw, resolved) {
        hidden(this, 'client', client);
        hidden(this, '_it', interaction);
        hidden(this, '_resolved', resolved || {});
        this.data = (raw || []).map((o) => this._wrap(o));
        this.resolved = resolved || null;
    }
    _wrap(o) {
        const type = VOX_TYPE_TO_OPT[o.type] || ApplicationCommandOptionType.String;
        const out = { name: o.name, type, value: o.value };
        const r = this._resolved;
        if (type === ApplicationCommandOptionType.User) {
            const u = this.client._user(String(o.value), r.users && r.users[o.value]);
            out.user = u;
            out.value = u.id;
            if (this._it.guild) out.member = this.client._member(this._it.guild, u);
        } else if (type === ApplicationCommandOptionType.Channel) {
            const room = r.rooms && r.rooms[o.value];
            const t = room ? ({ 1: ChannelType.GuildVoice, 2: ChannelType.GuildStageVoice }[Number(room.type)] ?? ChannelType.GuildText) : undefined;
            out.channel = this.client._channel(String(o.value), { name: room && room.name, type: t, guildKey: this._it.guild && this._it.guild._key });
            out.value = out.channel.id;
        } else if (type === ApplicationCommandOptionType.Role) {
            const g = this._it.guild;
            out.role = g ? g.roles._add(String(o.value), r.roles && r.roles[o.value]) : null;
            out.value = out.role ? out.role.id : o.value;
        }
        return out;
    }
    _get(name, required) {
        const o = this.data.find((x) => x.name === name);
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
    getUser(name, required) { return this._typed(name, [ApplicationCommandOptionType.User], 'user', required); }
    getMember(name) { const o = this._get(name, false); return o && o.member ? o.member : null; }
    getChannel(name, required, channelTypes) {
        const ch = this._typed(name, [ApplicationCommandOptionType.Channel], 'channel', required);
        if (ch && Array.isArray(channelTypes) && channelTypes.length && !channelTypes.includes(ch.type)) {
            throw new DiscordjsTypeError(`@voxnup/bot/discord: "${name}" seçeneğindeki oda türü beklenmiyor`, 'CommandInteractionOptionInvalidChannelType');
        }
        return ch;
    }
    getRole(name, required) { return this._typed(name, [ApplicationCommandOptionType.Role], 'role', required); }
    getMentionable(name, required) {
        const o = this._get(name, required);
        if (!o) return null;
        return o.member || o.user || o.role || null;
    }
    getSubcommand(required = true) { if (!required) return null; return unsupported('Alt komutlar (getSubcommand)'); }
    getSubcommandGroup(required = false) { if (!required) return null; return unsupported('Alt komut grupları (getSubcommandGroup)'); }
    getAttachment() { return unsupported('Dosya seçeneği (getAttachment)'); }
    getFocused() { return unsupported('Otomatik tamamlama (getFocused)'); }
    getMessage() { return unsupported('Mesaj komutları (getMessage)'); }
}

class InteractionResponse {
    constructor(interaction, messageKey) {
        hidden(this, 'interaction', interaction);
        hidden(this, 'client', interaction.client);
        this.id = messageKey ? interaction.client._ids.id('message', messageKey) : interaction.id;
    }
    fetch() { return this.interaction.fetchReply(); }
    edit(o) { return this.interaction.editReply(o); }
    delete() { return this.interaction.deleteReply(); }
    createMessageComponentCollector() { return unsupported('Bileşen toplayıcı (createMessageComponentCollector)'); }
    awaitMessageComponent() { return rejectUnsupported('Bileşen bekleme (awaitMessageComponent)'); }
}

class ChatInputCommandInteraction extends Base {
    /** ctx: SDK etkileşim bağlamı (reply/defer/followUp); raw: interaction_create verisi. */
    constructor(client, ctx) {
        super(client);
        const raw = (ctx.interaction && ctx.interaction.raw) || {};
        hidden(this, '_ctx', ctx);
        hidden(this, '_raw', raw);
        hidden(this, '_state', { replied: false, deferred: false, messageKey: '', ephemeral: false });
        this.id = client._ids.id('interaction', raw.interaction_id || ctx.interaction.id);
        this.type = InteractionType.ApplicationCommand;
        this.commandType = ApplicationCommandType.ChatInput;
        this.commandName = ctx.command;
        this.commandId = raw.command && raw.command.id ? client._ids.id('command', raw.command.id) : null;
        hidden(this, '_roomKey', raw.room_id || ctx.roomKey || '');
        hidden(this, '_guildKey', raw.channel_key || ctx.channelKey || '');
        this.commandGuildId = raw.command && raw.command.channel_key ? client._ids.id('guild', raw.command.channel_key) : null;
        this.channelId = this._roomKey ? client._ids.id('channel', this._roomKey) : null;
        this.guildId = this._guildKey ? client._ids.id('guild', this._guildKey) : null;
        this.applicationId = client.application ? client.application.id : null;
        this.token = raw.token || '';
        this.version = 1;
        this.locale = 'tr';
        this.guildLocale = this.guildId ? 'tr' : null;
        this.createdTimestamp = raw.created_at ? (Number(raw.created_at) > 1e12 ? Number(raw.created_at) : Number(raw.created_at) * 1000) : Date.now();
        this.webhook = { id: this.applicationId };
        this.entitlements = new Collection();
        this.authorizingIntegrationOwners = {};
        this.context = this.guildId ? 0 : 1;
        const u = raw.user || {};
        this.user = client._user(u.uid || u.id || (ctx.user && ctx.user.userKey) || '', Object.assign({}, u, { is_bot: !!u.is_bot }));
        if (this._guildKey && this._roomKey) client._noteRoom(this._roomKey, this._guildKey);
        this.member = this.guild ? client._member(this.guild, this.user) : null;
        this.options = new CommandInteractionOptionResolver(client, this, raw.options, raw.resolved);
    }
    get replied() { return this._state.replied; }
    get deferred() { return this._state.deferred; }
    get ephemeral() { return this._state.replied || this._state.deferred ? this._state.ephemeral : null; }
    get guild() { return this._guildKey ? this.client._guild(this._guildKey) : null; }
    get channel() {
        return this.client._channel(this._roomKey, this._raw.is_thread ? { type: ChannelType.PublicThread, guildKey: this._guildKey } : { guildKey: this._guildKey });
    }
    get createdAt() { return new Date(this.createdTimestamp); }
    get memberPermissions() { return this.member ? this.member.permissions : null; }
    get appPermissions() { return new PermissionsBitField(PermissionsBitField.All).freeze(); }
    get command() { return this.client.application.commands.cache.get(this.commandId) || null; }
    isChatInputCommand() { return true; }
    isCommand() { return true; }
    isRepliable() { return true; }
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
    toString() { return '/' + this.commandName; }

    _alreadyErr() {
        return new DiscordjsError('@voxnup/bot/discord: bu etkileşim zaten yanıtlandı ya da ertelendi; editReply ya da followUp kullanın.', 'InteractionAlreadyReplied');
    }
    _notRepliedErr() {
        return new DiscordjsError('@voxnup/bot/discord: etkileşim henüz yanıtlanmadı ya da ertelenmedi.', 'InteractionNotReplied');
    }
    _asMessage(payload, key, ephemeral) {
        const c = this.client;
        const d = {
            message_key: key || '', room_id: this._roomKey, channel_key: this._guildKey, message_text: payload.text,
            sender_id: c._host.userKey, sender_name: c.user ? c.user.globalName : '', sender_username: c.user ? c.user.username : '',
            interaction: { id: this._raw.interaction_id, command: this.commandName, user_key: this.user._key },
        };
        if (key) { const cached = c._messagesByKey.get(key); if (cached) return cached; }
        const m = new Message(c, d, { embeds: payload.embeds });
        if (ephemeral) m.flags = new MessageFlagsBitField(64).freeze();
        if (key) c._cacheMessage(m);
        return m;
    }
    _respond(kind, options) {
        let payload;
        try { payload = this.client._payload(options); } catch (e) { return Promise.reject(e); }
        const eph = isEphemeral(options);
        const body = { content: payload.text, embeds: payload.embeds, ephemeral: eph };
        const p = kind === 'followup' ? this._ctx.followUp(body) : this._ctx.reply(body);
        return p.then((r) => ({ payload, key: (r && r.messageKey) || '', eph }), (e) => { throw this.client._serverErr(e, 'interaction_respond'); });
    }
    reply(options) {
        const st = this._state;
        if (st.replied || st.deferred) return Promise.reject(this._alreadyErr());
        st.replied = true;
        st.ephemeral = isEphemeral(options);
        return this._respond('reply', options).then(({ payload, key, eph }) => {
            if (key && !eph) st.messageKey = key;
            const o = options && typeof options === 'object' ? options : {};
            const msg = () => this._asMessage(payload, key, eph);
            if (o.fetchReply) return msg();
            if (o.withResponse) return new InteractionCallbackResponse(this, msg());
            return new InteractionResponse(this, key);
        });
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
        }, (e) => { throw this.client._serverErr(e, 'interaction_respond'); });
    }
    editReply(options) {
        const st = this._state;
        if (!st.replied && !st.deferred) return Promise.reject(this._notRepliedErr());
        if (!st.replied) {
            // Ertelenmiş yanıtı tamamla: görünürlük deferReply'dan gelir.
            st.replied = true;
            const o = typeof options === 'object' && options && !(typeof options.toJSON === 'function')
                ? Object.assign({}, options, { ephemeral: st.ephemeral, flags: undefined }) : { content: options, ephemeral: st.ephemeral };
            if (typeof options === 'object' && options && typeof options.toJSON === 'function') { o.content = undefined; o.embeds = [options]; }
            return this._respond('reply', o).then(({ payload, key, eph }) => {
                if (key && !eph) st.messageKey = key;
                return this._asMessage(payload, key, eph);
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
            ? Object.assign({}, options, { ephemeral: st.ephemeral || isEphemeral(options) }) : options).then(({ payload, key, eph }) => {
            if (first && key && !eph) st.messageKey = key;
            return this._asMessage(payload, key, eph);
        });
    }
    fetchReply() {
        if (!this._state.messageKey) return rejectUnsupported('Gizli ya da henüz gönderilmemiş yanıtı çekme (fetchReply)');
        return Promise.resolve(this._asMessage({ text: '', embeds: [] }, this._state.messageKey, false));
    }
    deleteReply(message) {
        const key = message && message !== '@original' ? this.client._messageKeyOf(message) : this._state.messageKey;
        if (!key) return rejectUnsupported('Gizli yanıtı silme (deleteReply)');
        return this.client._deleteMessage(key).then(() => undefined);
    }
}
unsupportedMethods(ChatInputCommandInteraction.prototype, {
    showModal: 'Formlar (showModal)', awaitModalSubmit: 'Formlar (awaitModalSubmit)', sendPremiumRequired: 'sendPremiumRequired',
    launchActivity: 'Etkinlik başlatma (launchActivity)', update: 'Bileşen güncelleme (interaction.update)', deferUpdate: 'Bileşen güncelleme (deferUpdate)',
});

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
    Collector, MessageCollector, ReactionCollector,
    ApplicationCommand, CommandInteractionOptionResolver, ChatInputCommandInteraction, InteractionResponse, InteractionCallbackResponse,
    STATUS_TO_VOX, VOX_TO_STATUS,
};
