'use strict';
/**
 * Yöneticiler (client.users/channels/guilds, guild.members/channels/roles/commands, channel.messages,
 * application.commands). Kanallar, odalar ve roller hazır olunca bot protokolüyle (bot_channels_get)
 * dolar; üyeler ve mesaj geçmişi istenince çekilir (channel_members_get, room_messages_get). Önceki
 * oturumlarda görülen kanal ve odalar kimlik tablosundan (util/snowflake.js) önbelleğe geri yüklenir.
 */
const { Collection } = require('./util/collection');
const { compatError, rejectUnsupported, unsupportedMethods, DiscordjsTypeError } = require('./util/errors');
const { toVoxnupCommand } = require('./builders');
const { ChannelType, resolveColor } = require('./util/constants');
const { toVoxnupPermList } = require('./util/bitfield');

const hidden = (obj, name, value) => Object.defineProperty(obj, name, { value, enumerable: false, writable: true, configurable: true });

const idOf = (x) => {
    if (x === null || x === undefined) return null;
    if (typeof x === 'string') return x;
    if (typeof x === 'bigint' || typeof x === 'number') return String(x);
    return x.id || null;
};

class CachingManager {
    constructor(client) {
        hidden(this, 'client', client);
        this.cache = new Collection();
    }
    resolve(x) {
        if (x === null || x === undefined) return null;
        if (typeof x === 'object' && x.id && this.cache.get(x.id) === x) return x;
        return this.cache.get(idOf(x)) || null;
    }
    resolveId(x) { return idOf(x); }
    valueOf() { return this.cache; }
}

class UserManager extends CachingManager {
    /** Kimlik (snowflake) ya da Voxnup kullanıcı anahtarı. Önbellekte yoksa kimlik tablosundan kısmi kullanıcı. */
    fetch(user) {
        const id = idOf(user);
        if (!id) return Promise.reject(new DiscordjsTypeError('@voxnup/bot/discord: kullanıcı kimliği gerekli', 'InvalidType'));
        const hit = this.cache.get(id);
        if (hit) return Promise.resolve(hit);
        const key = this.client._ids.key(id, 'user');
        if (!key) return Promise.reject(this.client._unknownId(id, 'kullanıcı'));
        return Promise.resolve(this.client._user(key));
    }
    send(user, options) { return this.fetch(user).then((u) => u.send(options)); }
    createDM(user) { return this.fetch(user).then((u) => u.createDM()); }
    deleteDM(user) { return this.fetch(user).then((u) => u.deleteDM()); }
}

class ChannelManager extends CachingManager {
    fetch(channel) {
        const id = idOf(channel);
        if (!id) return rejectUnsupported('Tüm odaları çekme (channels.fetch())');
        const hit = this.cache.get(id);
        if (hit) return Promise.resolve(hit);
        const key = this.client._ids.key(id, 'channel');
        if (!key) return Promise.reject(this.client._unknownId(id, 'oda'));
        return Promise.resolve(this.client._channel(key, {}));
    }
}

class GuildManager extends CachingManager {
    fetch(guild) {
        const id = idOf(guild);
        if (!id) return Promise.resolve(this.cache.clone());
        const hit = this.cache.get(id);
        if (hit) return Promise.resolve(hit);
        const key = this.client._ids.key(id, 'guild');
        if (!key) return Promise.reject(this.client._unknownId(id, 'kanal (sunucu)'));
        return Promise.resolve(this.client._guild(key));
    }
}
unsupportedMethods(GuildManager.prototype, { create: 'Kanal (sunucu) oluşturma (guilds.create)', widgetImageURL: 'widgetImageURL' }, false);

class GuildMemberManager extends CachingManager {
    constructor(client, guild) { super(client); this.guild = guild; }
    get me() { const c = this.client; return c.user ? c._member(this.guild, c.user) : null; }
    /**
     * fetch() / fetch({ limit }): üye listesi (channel_members_get, sayfalı; "Kanal Bilgilerini Görüntüle"
     * izni) → Collection. fetch(id | user | { user }): tek üye, kaydı ve yetkileri yüklenmiş.
     * fetch({ user: [id...] }): birden çok üye. query ile arama sunucuda değil, yüklenen listede yapılır.
     */
    fetch(options) {
        const o = options;
        const isObj = typeof o === 'object' && o !== null && !o.id && !(o instanceof Map);
        if (o === undefined || o === null || (isObj && o.user === undefined)) {
            const limit = isObj && o.limit ? Number(o.limit) : 0;
            const query = isObj && typeof o.query === 'string' ? o.query.toLowerCase() : '';
            return this.client._fetchMembers(this.guild, limit).then((list) => {
                if (!query) return list;
                return list.filter((m) => [m.nickname, m.user.username, m.user.globalName].some((x) => x && String(x).toLowerCase().startsWith(query)));
            });
        }
        const ref = isObj ? o.user : o;
        if (Array.isArray(ref)) {
            const keys = ref.map((x) => this.client._ids.key(idOf(x), 'user')).filter(Boolean);
            return this.client._fetchMembers(this.guild, 0, keys);
        }
        const id = idOf(ref);
        const key = this.client._ids.key(id, 'user');
        if (!key) return Promise.reject(this.client._unknownId(id, 'kullanıcı'));
        const m = this.client._member(this.guild, this.client._user(key));
        const force = isObj && o.force === true;
        return Promise.all([this.client._loadPerms(m, force), this.client._loadMemberRecord(m, force)]).then(() => {
            if (m._perms && m._perms.isMember === false) {
                const e = compatError('Unknown Member: kullanıcı bu kanalın üyesi değil', 'UnknownMember');
                e.status = 404;
                throw e;
            }
            return m;
        });
    }
    fetchMe() { return this.fetch(this.client.user); }
    /** Rol verir / alır (Bot API v1). options: { user, role, reason } */
    addRole(options) {
        const o = options || {};
        return this.fetch(o.user).then((m) => m.roles.add(o.role, o.reason));
    }
    removeRole(options) {
        const o = options || {};
        return this.fetch(o.user).then((m) => m.roles.remove(o.role, o.reason));
    }
    /** Üye düzenleme (Bot API v1): { nick, roles, communicationDisabledUntil, reason } */
    edit(user, data) { return this.fetch(user).then((m) => m.edit(data)); }
    /** Kanaldan atar (Üyeleri At izni, üst rol). */
    kick(user, reason) {
        void reason;
        const key = this.client._ids.key(idOf(user), 'user');
        if (!key) return Promise.reject(this.client._unknownId(idOf(user), 'kullanıcı'));
        return this.client._kick(this.guild, key).then(() => this.cache.get(this.client._ids.id('user', key)) || this.client._user(key));
    }
    ban(user, options) { return this.guild.bans.create(user, options); }
    unban(user, reason) { return this.guild.bans.remove(user, reason); }
    /** Bir sayfa üye (sunucu sırası: katılma). options: { limit, after } (after: önceki sayfanın son üyesinin kimliği değil, sayfa imleci). */
    list(options) {
        const o = options || {};
        return this.client._fetchMembers(this.guild, Number(o.limit) || 100, null, true);
    }
}
/** members.search({ query, limit }): sunucuda ad / kullanıcı adı / takma ad başı (Bot API v1). */
GuildMemberManager.prototype.search = function (options) {
    const o = typeof options === 'string' ? { query: options } : (options || {});
    const c = this.client;
    const no = c._needV1('Üye arama (members.search; eski sunucuda members.fetch({ query }) yüklenen listede arar)');
    if (no) return no;
    return c._v1call('member.search', (bot) => bot.searchMembers(this.guild._key, String(o.query || ''), o.limit)).then((list) => {
        const out = new Collection();
        for (const m of list) { const mm = c._applyMember(this.guild, m); out.set(mm.id, mm); }
        return out;
    });
};
unsupportedMethods(GuildMemberManager.prototype, {
    prune: 'Üye temizleme (members.prune)',
});

/** guild.emojis: kanal emojileri (emoji.list, Bot API v1). cache fetch() ile dolar. */
class GuildEmojiManager extends CachingManager {
    constructor(client, guild) { super(client); this.guild = guild; }
    fetch(id) {
        const c = this.client;
        if (id !== undefined && id !== null && this.cache.has(idOf(id))) return Promise.resolve(this.cache.get(idOf(id)));
        const no = c._needV1('Kanal emojileri (guild.emojis.fetch)');
        if (no) return no;
        const { GuildEmoji } = require('./structures');
        return c._v1call('emoji.list', (bot) => bot.getEmojis(this.guild._key)).then((items) => {
            this.cache.clear();
            for (const d of items) { const e = new GuildEmoji(c, this.guild, d); this.cache.set(e.id, e); }
            if (id === undefined || id === null) return this.cache.clone();
            const hit = this.cache.get(idOf(id));
            if (!hit) throw c._unknownId(idOf(id), 'emoji');
            return hit;
        });
    }
}
unsupportedMethods(GuildEmojiManager.prototype, { create: 'Emoji ekleme (emojis.create)', delete: 'Emoji silme (emojis.delete)', edit: 'Emoji düzenleme (emojis.edit)' });

/** guild.bans (discord.js GuildBanManager). */
class GuildBanManager extends CachingManager {
    constructor(client, guild) { super(client); this.guild = guild; }
    /** fetch(): yasaklı listesi (Üyeleri Engelle izni) → Collection<userId, GuildBan>. fetch(user): tek kayıt. */
    fetch(options) {
        const one = options && (typeof options !== 'object' || options.id || options.user) ? idOf(options.user || options) : null;
        return this.client._fetchBans(this.guild).then((list) => {
            if (!one) return list;
            const b = list.get(one);
            if (!b) { const e = compatError('Unknown Ban: kullanıcı yasaklı değil', 'UnknownBan'); e.status = 404; throw e; }
            return b;
        });
    }
    /** Yasaklar (üyeyse atılır). options: { reason } — mesaj silme (deleteMessageSeconds) yok sayılır. */
    create(user, options) {
        const key = this.client._ids.key(idOf(user), 'user');
        if (!key) return Promise.reject(this.client._unknownId(idOf(user), 'kullanıcı'));
        const reason = options && typeof options === 'object' ? options.reason : options;
        return this.client._ban(this.guild, key, reason).then(() => this.client._user(key));
    }
    remove(user, reason) {
        void reason;
        const key = this.client._ids.key(idOf(user), 'user');
        if (!key) return Promise.reject(this.client._unknownId(idOf(user), 'kullanıcı'));
        return this.client._unban(this.guild, key).then(() => this.client._user(key));
    }
}

class GuildChannelManager extends CachingManager {
    constructor(client, guild) { super(client); this.guild = guild; }
    /** fetch(): kanalın odalarını sunucudan yeniler → Collection. fetch(id): tek oda. */
    fetch(id) {
        if (!id) return this.guild.fetch().then(() => this.cache.clone());
        return this.client.channels.fetch(id);
    }
    /** Etkin konu başlıkları (kanal bilgisinden). */
    fetchActiveThreads() {
        return this.guild.fetch().then(() => ({ threads: this.cache.filter((c) => c.isThread()), members: new Collection() }));
    }
    _resolve(channel) {
        const ch = typeof channel === 'object' && channel && channel._key ? channel : this.cache.get(idOf(channel)) || this.client.channels.cache.get(idOf(channel));
        if (!ch) throw this.client._unknownId(idOf(channel), 'oda');
        return ch;
    }
    /**
     * Oda ya da kategori açar (Bot API v1; manage_rooms). options: { name, type (GuildText | GuildVoice |
     * GuildStageVoice | GuildCategory), parent, topic, rateLimitPerUser, nsfw, userLimit, bitrate,
     * permissionOverwrites: [{ id, type, allow, deny }], reason }. İzin kayıtları odayla tek işlemde yazılır.
     */
    create(nameOrOptions, maybe) {
        const c = this.client;
        const need = c._needV1('Oda oluşturma (channels.create)');
        if (need) return need;
        const o = typeof nameOrOptions === 'string' ? Object.assign({ name: nameOrOptions }, maybe || {}) : Object.assign({}, nameOrOptions || {});
        if (!o.name) return Promise.reject(compatError('channels.create: name gerekli'));
        const type = o.type === undefined || o.type === null ? ChannelType.GuildText : Number(o.type);
        const gk = this.guild._key;
        let overwrites;
        try { overwrites = (o.permissionOverwrites ? Array.from(o.permissionOverwrites instanceof Map ? o.permissionOverwrites.values() : o.permissionOverwrites) : []).map((x) => c._overwriteIn(this.guild, x)); } catch (e) { return Promise.reject(e); }
        if (type === ChannelType.GuildCategory) {
            return c._v1call('category.create', (bot) => bot.createCategory(gk, o.name, o.reason)).then((cat) => {
                const ch = c._applyCategory(this.guild, cat);
                return overwrites.reduce((p, ow) => p.then(() => c._v1call('room.set_overwrite', (bot) => bot.setPermissionOverwrite({ categoryKey: cat.categoryKey }, ow, o.reason))
                    .then(() => ch.permissionOverwrites._remember(ow))), Promise.resolve()).then(() => ch);
            });
        }
        const roomType = { [ChannelType.GuildText]: 'text', [ChannelType.GuildVoice]: 'voice', [ChannelType.GuildStageVoice]: 'stage', [ChannelType.GuildAnnouncement]: 'text' }[type];
        if (!roomType) return rejectUnsupported('Bu oda türü (ChannelType ' + o.type + '; Voxnup\'ta metin, ses, sahne odası ve kategori var)');
        if (type === ChannelType.GuildAnnouncement) c._warn('channels.create: Voxnup\'ta duyuru odası yok; metin odası açıldı.');
        let fields;
        try { fields = c._roomFields(this.guild, o, true); } catch (e) { return Promise.reject(e); }
        fields.type = roomType;
        fields.permissionOverwrites = overwrites;
        return c._v1call('room.create', (bot) => bot.createRoom(gk, fields)).then((room) => {
            const ch = c._applyRoom(this.guild, room);
            for (const ow of overwrites) ch.permissionOverwrites._remember(ow);
            return ch;
        });
    }
    /** Oda/kategori düzenler (Bot API v1). data: { name, topic, nsfw, rateLimitPerUser, userLimit, bitrate, parent, permissionOverwrites, reason } */
    edit(channel, data) {
        const c = this.client;
        const need = c._needV1('Oda düzenleme (channel.edit)');
        if (need) return need;
        let ch;
        try { ch = this._resolve(channel); } catch (e) { return Promise.reject(e); }
        const d = data || {};
        for (const k of ['position', 'lockPermissions', 'defaultAutoArchiveDuration', 'rtcRegion', 'videoQualityMode', 'type']) {
            if (d[k] !== undefined) c._warn(`channel.edit: ${k} Voxnup'ta yok; yok sayıldı.`);
        }
        let p;
        if (ch.type === ChannelType.GuildCategory) {
            p = d.name === undefined ? Promise.resolve(ch)
                : c._v1call('category.edit', (bot) => bot.editCategory(ch._key, d.name, d.reason)).then((cat) => (cat ? c._applyCategory(this.guild, cat) : ch));
        } else {
            let fields;
            try { fields = c._roomFields(this.guild, d, false); } catch (e) { return Promise.reject(e); }
            const keys = Object.keys(fields).filter((k) => k !== 'reason');
            p = keys.length ? c._v1call('room.edit', (bot) => bot.editRoom(ch._key, fields)).then((room) => (room ? c._applyRoom(this.guild, room) : ch)) : Promise.resolve(ch);
        }
        if (d.permissionOverwrites) {
            const list = Array.from(d.permissionOverwrites instanceof Map ? d.permissionOverwrites.values() : d.permissionOverwrites);
            p = p.then((x) => x.permissionOverwrites.set(list, d.reason).then(() => x));
        }
        return p;
    }
    /** Odayı ya da kategoriyi siler (Bot API v1). */
    delete(channel, reason) {
        const c = this.client;
        const need = c._needV1('Oda silme (channel.delete)');
        if (need) return need;
        let ch;
        try { ch = this._resolve(channel); } catch (e) { return Promise.reject(e); }
        const cat = ch.type === ChannelType.GuildCategory;
        return c._v1call(cat ? 'category.delete' : 'room.delete', (bot) => (cat ? bot.deleteCategory(ch._key, reason) : bot.deleteRoom(ch._key, reason))).then(() => {
            this.cache.delete(ch.id);
            c.channels.cache.delete(ch.id);
        });
    }
    createWebhook(options) {
        const o = options || {};
        let ch;
        try { ch = this._resolve(o.channel); } catch (e) { return Promise.reject(e); }
        return this.client._createWebhook(ch, o);
    }
    fetchWebhooks(channel) {
        if (channel === undefined) return this.client._fetchWebhooks({ channelKey: this.guild._key });
        let ch;
        try { ch = this._resolve(channel); } catch (e) { return Promise.reject(e); }
        return this.client._fetchWebhooks(ch._key);
    }
}
unsupportedMethods(GuildChannelManager.prototype, {
    setPosition: 'Oda sırası (channels.setPosition)', setPositions: 'Oda sırası (channels.setPositions)',
});

/** channel.permissionOverwrites (Bot API v1: room.set_overwrite / room.delete_overwrite). */
class PermissionOverwriteManager extends CachingManager {
    constructor(client, channel) { super(client); this.channel = channel; }
    _remember(ow) {
        const { PermissionOverwrites } = require('./structures');
        const po = new PermissionOverwrites(this.channel, { id: ow.djsId, voxId: ow.id, type: ow.type, allow: ow.allow, deny: ow.deny });
        this.cache.set(po.id, po);
        return po;
    }
    /**
     * Kaydı TAMAMEN yazar (verilmeyen izinler varsayılana döner). options: { SendMessages: false, ViewChannel: true, ... }
     * (true izin, false yasak, null varsayılan). overwriteOptions: { reason, type }
     */
    create(userOrRole, options, overwriteOptions) { return this._write(userOrRole, options, overwriteOptions, false); }
    /** Var olan kaydı günceller. Bu oturumda yazılmamış kayıt bilinmez: yalnız verilen izinler yazılır. */
    edit(userOrRole, options, overwriteOptions) { return this._write(userOrRole, options, overwriteOptions, true); }
    _write(target, options, oo, merge) {
        const c = this.client;
        const need = c._needV1('Oda izinleri (permissionOverwrites)');
        if (need) return need;
        const x = oo || {};
        let ow;
        try { ow = c._overwriteIn(this.channel.guild, { id: target, type: x.type }); } catch (e) { return Promise.reject(e); }
        const prev = merge ? this.cache.get(ow.djsId) : null;
        const allow = new Set(prev ? prev._allow : []);
        const deny = new Set(prev ? prev._deny : []);
        for (const [flag, v] of Object.entries(options || {})) {
            const names = toVoxnupPermList([flag], 'room', (miss) => c._warn(`permissionOverwrites: Voxnup'ta oda izni karşılığı yok (${miss.join(', ')}); atlandı.`));
            for (const n of names) {
                allow.delete(n); deny.delete(n);
                if (v === true) allow.add(n); else if (v === false) deny.add(n);
            }
        }
        ow.allow = Array.from(allow);
        ow.deny = Array.from(deny);
        return c._v1call('room.set_overwrite', (bot) => bot.setPermissionOverwrite(this.channel._target, ow, x.reason)).then(() => {
            this._remember(ow);
            return this.channel;
        });
    }
    delete(userOrRole, reason) {
        const c = this.client;
        const need = c._needV1('Oda izinleri (permissionOverwrites.delete)');
        if (need) return need;
        let ow;
        try { ow = c._overwriteIn(this.channel.guild, { id: userOrRole }); } catch (e) { return Promise.reject(e); }
        return c._v1call('room.delete_overwrite', (bot) => bot.deletePermissionOverwrite(this.channel._target, ow.type, ow.id, reason)).then(() => {
            this.cache.delete(ow.djsId);
            return this.channel;
        });
    }
    /** Verilen kayıtları yazar (discord.js set'in aksine listede olmayan eski kayıtlar silinmez: Voxnup oda bilgisi onları göstermez). */
    set(overwrites, reason) {
        const c = this.client;
        const need = c._needV1('Oda izinleri (permissionOverwrites.set)');
        if (need) return need;
        let list;
        try { list = Array.from(overwrites || []).map((x) => c._overwriteIn(this.channel.guild, x)); } catch (e) { return Promise.reject(e); }
        return list.reduce((p, ow) => p.then(() => c._v1call('room.set_overwrite', (bot) => bot.setPermissionOverwrite(this.channel._target, ow, reason)).then(() => this._remember(ow))), Promise.resolve())
            .then(() => this.channel);
    }
}

/** Davetler (discord.js GuildInviteManager; Bot API v1). */
class GuildInviteManager extends CachingManager {
    constructor(client, guild) { super(client); this.guild = guild; }
    _wrap(i) {
        const { Invite } = require('./structures');
        const inv = new Invite(this.client, this.guild, i);
        this.cache.set(inv.code, inv);
        return inv;
    }
    /**
     * Davet açar. options: { maxAge (sn; Voxnup 3600 | 86400 | 604800 | 0 süresiz — en yakını seçilir),
     * maxUses (0 | 1 | 5 | 10 | 25 | 50 | 100 — en yakını), unique, reason }. temporary yok sayılır.
     */
    create(channel, options) {
        const c = this.client;
        const need = c._needV1('Davet oluşturma (createInvite)');
        if (need) return need;
        const o = options || {};
        const roomKey = channel ? c._roomKeyOf(channel) : null;
        if (o.temporary) c._warn('createInvite: Voxnup\'ta geçici üyelik yok; temporary yok sayıldı.');
        const maxAge = o.maxAge === undefined ? 86400 : c._nearest(Number(o.maxAge), [0, 3600, 86400, 604800], 'createInvite maxAge', true);
        const maxUses = o.maxUses === undefined ? 0 : c._nearest(Number(o.maxUses), [0, 1, 5, 10, 25, 50, 100], 'createInvite maxUses', true);
        return c._v1call('invite.create', (bot) => bot.createInvite(this.guild._key, { roomKey: roomKey || undefined, maxAgeSeconds: maxAge, maxUses, unique: !!o.unique, reason: o.reason }))
            .then((i) => this._wrap(i));
    }
    /** fetch(): kanalın davetleri → Collection<code, Invite>; fetch(code): tek davet. */
    fetch(options) {
        const c = this.client;
        const need = c._needV1('Davet listesi (invites.fetch)');
        if (need) return need;
        const code = typeof options === 'string' ? options : options && (options.code || null);
        return c._v1call('invite.list', (bot) => bot.getInvites(this.guild._key)).then((list) => {
            this.cache.clear();
            const out = new Collection();
            for (const i of list) { const inv = this._wrap(i); out.set(inv.code, inv); }
            if (!code) return out;
            const hit = out.get(String(code).replace(/^.*\//, ''));
            if (!hit) { const e = compatError('Unknown Invite: davet bulunamadı', 'UnknownInvite'); e.status = 404; throw e; }
            return hit;
        });
    }
    delete(invite, reason) {
        const c = this.client;
        const need = c._needV1('Davet silme (invites.delete)');
        if (need) return need;
        const code = typeof invite === 'object' && invite ? invite.code : String(invite || '').replace(/^.*\//, '');
        return c._v1call('invite.delete', (bot) => bot.deleteInvite(this.guild._key, code, reason)).then(() => { this.cache.delete(code); });
    }
}

class RoleManager extends CachingManager {
    constructor(client, guild) { super(client); this.guild = guild; hidden(this, '_keys', new Map()); }
    /** Sunucu rol anahtarı → Role (@everyone dahil). */
    _byKey(key) { return this._keys.get(key) || null; }
    /** Bot protokolü rol kaydı. */
    _apply(r) {
        const role = this._add(r.roleKey, { everyone: r.isEveryone, name: r.name, color: r.color, hoist: r.hoist, position: r.position, perms: r.perms });
        role._patch({ color: r.color, hoist: r.hoist, position: r.position, perms: r.perms });
        this._keys.set(r.roleKey, role);
        return role;
    }
    /** @everyone rolü (kimliği kanalın kimliğiyle aynı). */
    get everyone() {
        let r = this.cache.get(this.guild.id);
        if (!r) {
            const { Role } = require('./structures');
            r = new Role(this.client, this.guild, '@everyone', { everyone: true });
            this.cache.set(r.id, r);
        }
        return r;
    }
    _add(key, data) {
        const { Role } = require('./structures');
        const d = data || {};
        const r = new Role(this.client, this.guild, d.everyone ? '@everyone' : key, d);
        const cur = this.cache.get(r.id);
        if (cur) { if (d.name && !d.everyone) cur.name = d.name; return cur; }
        this.cache.set(r.id, r);
        return r;
    }
    /** fetch(): rolleri sunucudan yeniler → Collection. fetch(id): tek rol (yoksa null). */
    fetch(id) {
        return this.guild.fetch().then(() => (id ? this.cache.get(idOf(id)) || null : this.cache.clone()));
    }
    get highest() {
        let best = null;
        for (const r of this.cache.values()) if (!best || (r._position || 0) > (best._position || 0)) best = r;
        return best || this.everyone;
    }
    comparePositions(a, b) { return this.resolve(a).position - this.resolve(b).position; }
    /** @everyone rolünün Voxnup anahtarı (kanal bilgisinden). */
    _everyoneKey() {
        const info = this.guild._info;
        const r = info && info.roles.find((x) => x.isEveryone);
        return r ? r.roleKey : null;
    }
    /** Role / kimlik / Voxnup anahtarı → Voxnup rol anahtarı (bilinmiyorsa null). */
    _keyOf(role) {
        if (role === null || role === undefined) return null;
        const id = idOf(role);
        const r = typeof role === 'object' && role._key !== undefined ? role : this.cache.get(id);
        if (r) return r.id === this.guild.id ? this._everyoneKey() : r._key;
        if (this._keys.has(String(role))) return String(role);
        return this.client._ids.key(id, 'role') || null;
    }
    _apiFields(data) {
        const d = data || {};
        const out = {};
        if (d.name !== undefined) out.name = d.name;
        const color = d.colors && d.colors.primaryColor !== undefined ? d.colors.primaryColor : d.color;
        if (color !== undefined) out.color = color === null ? 0 : resolveColor(color);
        if (d.hoist !== undefined) out.hoist = !!d.hoist;
        if (d.mentionable !== undefined) out.mentionable = !!d.mentionable;
        if (d.permissions !== undefined) {
            out.permissions = toVoxnupPermList(d.permissions === null ? [] : [d.permissions], 'channel',
                (miss) => this.client._warn(`roles: Voxnup'ta karşılığı olmayan izinler atlandı (${miss.join(', ')}).`));
        }
        if (d.icon !== undefined || d.unicodeEmoji !== undefined) this.client._warn('roles: Voxnup rollerinde simge/emoji yok; yok sayıldı.');
        if (d.reason !== undefined) out.reason = d.reason;
        return out;
    }
    _applyV1(r) {
        return this._apply({ roleKey: r.roleKey, isEveryone: r.isEveryone, name: r.name, color: r.color, hoist: r.hoist, position: r.position, perms: r.perms, mentionable: r.mentionable });
    }
    /** Rol açar (Bot API v1; en alta eklenir). data: { name, color, hoist, mentionable, permissions, position, reason } */
    create(data) {
        const c = this.client;
        const need = c._needV1('Rol oluşturma (roles.create)');
        if (need) return need;
        const d = data || {};
        const fields = this._apiFields(Object.assign({ name: 'new role' }, d));
        return c._v1call('role.create', (bot) => bot.createRole(this.guild._key, fields)).then((r) => {
            const role = this._applyV1(r);
            if (d.position !== undefined) return this.setPositions([{ role, position: d.position }], { reason: d.reason }).then(() => role);
            return role;
        });
    }
    edit(role, data) {
        const c = this.client;
        const need = c._needV1('Rol düzenleme (roles.edit)');
        if (need) return need;
        const key = this._keyOf(role);
        if (!key) return Promise.reject(c._unknownId(idOf(role), 'rol'));
        const d = data || {};
        const fields = this._apiFields(d);
        const keys = Object.keys(fields).filter((k) => k !== 'reason');
        let p = keys.length ? c._v1call('role.edit', (bot) => bot.editRole(this.guild._key, key, fields)).then((r) => this._applyV1(r)) : Promise.resolve(this._byKey(key) || this.resolve(role));
        if (d.position !== undefined) p = p.then((r) => this.setPositions([{ role: r, position: d.position }], { reason: d.reason }).then(() => r));
        return p;
    }
    delete(role, reason) {
        const c = this.client;
        const need = c._needV1('Rol silme (roles.delete)');
        if (need) return need;
        const key = this._keyOf(role);
        if (!key) return Promise.reject(c._unknownId(idOf(role), 'rol'));
        return c._v1call('role.delete', (bot) => bot.deleteRole(this.guild._key, key, reason)).then(() => {
            const r = this._byKey(key);
            if (r) this.cache.delete(r.id);
            this._keys.delete(key);
        });
    }
    /**
     * Rol sırası (Bot API v1: role.reorder, tüm liste üstten alta). [{ role, position }] — position büyük olan
     * üstte (@everyone 0). Verilmeyen roller göreli sıralarını korur.
     */
    setPositions(rolePositions, options) {
        const c = this.client;
        const need = c._needV1('Rol sırası (roles.setPositions)');
        if (need) return need;
        const everyone = this._everyoneKey();
        const roles = Array.from(this._keys.entries()).filter(([k, r]) => k !== everyone && r.id !== this.guild.id);
        const want = new Map();
        for (const x of rolePositions || []) {
            const key = this._keyOf(x.role);
            if (!key) return Promise.reject(c._unknownId(idOf(x.role), 'rol'));
            want.set(key, Number(x.position));
        }
        // Önce mevcut sıraya göre (üstten alta) diz, sonra istenenleri hedef konuma taşı.
        const order = roles.sort((a, b) => (b[1]._position || 0) - (a[1]._position || 0)).map(([k]) => k).filter((k) => !want.has(k));
        const n = order.length + want.size;
        for (const [k, pos] of Array.from(want.entries()).sort((a, b) => b[1] - a[1])) {
            const idx = Math.max(0, Math.min(order.length, n - Math.max(1, pos)));
            order.splice(idx, 0, k);
        }
        const reason = options && options.reason;
        return c._v1call('role.reorder', (bot) => bot.reorderRoles(this.guild._key, order, reason)).then((list) => {
            for (const r of list || []) this._applyV1(r);
            return this.guild;
        });
    }
    setPosition(role, position, options) { return this.setPositions([{ role, position }], options).then(() => this.resolve(role)); }
}

const MESSAGE_CACHE_LIMIT = 200;

class MessageManager extends CachingManager {
    constructor(client, channel) { super(client); this.channel = channel; }
    _add(message) {
        this.cache.set(message.id, message);
        if (this.cache.size > MESSAGE_CACHE_LIMIT) this.cache.delete(this.cache.firstKey());
        return message;
    }
    /**
     * fetch(id) → Message (önbellekte yoksa sunucudan). fetch({ limit, before, after, around }) →
     * Collection (en yeniden eskiye; limit en çok 100). Odayı görme ve Mesaj Geçmişini Oku izni gerekir.
     */
    fetch(options) {
        const o = options;
        const single = o !== undefined && o !== null && (typeof o !== 'object' || o.id || o.message !== undefined);
        if (single) {
            const id = idOf(typeof o === 'object' && o.message !== undefined ? o.message : o);
            const force = typeof o === 'object' && (o.force === true || o.cache === false);
            const hit = this.cache.get(id);
            if (hit && !hit.partial && !force) return Promise.resolve(hit);
            const key = this.client._ids.key(id, 'message');
            if (!key) return Promise.reject(this.client._unknownId(id, 'mesaj'));
            return this.client._fetchMessages(this.channel, { around: key, limit: 1 }).then((list) => {
                const m = list.find((x) => x._key === key);
                if (!m) { const e = compatError('Unknown Message: mesaj bulunamadı', 'UnknownMessage'); e.status = 404; throw e; }
                return m;
            });
        }
        const q = o || {};
        const ref = (x) => (x ? this.client._messageKeyOf(x) || undefined : undefined);
        return this.client._fetchMessages(this.channel, {
            limit: q.limit === undefined ? 50 : Math.min(100, Math.max(1, Number(q.limit) || 50)),
            before: ref(q.before), after: ref(q.after), around: ref(q.around),
        });
    }
    delete(message) {
        const key = this.client._messageKeyOf(message);
        if (!key) return Promise.reject(this.client._unknownId(idOf(message), 'mesaj'));
        return this.client._deleteMessage(key);
    }
    edit(message, options) {
        const m = this.cache.get(idOf(message));
        if (!m) return Promise.reject(this.client._unknownId(idOf(message), 'mesaj'));
        return m.edit(options);
    }
    react(message, emoji) {
        const m = this.cache.get(idOf(message));
        if (!m) return Promise.reject(this.client._unknownId(idOf(message), 'mesaj'));
        return m.react(emoji);
    }
}
/** Sabitlenen mesajlar (Bot API v1) → Collection<id, Message>. */
MessageManager.prototype.fetchPinned = function () {
    const c = this.client;
    const need = c._needV1('Sabitlenen mesajlar (fetchPinned)');
    if (need) return need;
    const roomKey = this.channel._key;
    return c._v1call('pin.list', (bot) => bot.getPins(roomKey)).then((pins) => Promise.all(pins.map((p) => c._v1call('message.get', (bot) => bot.getMessage(roomKey, p.messageKey))
        .then((m) => {
            if (!m) return null;
            const msg = c._messageFromV1(m.raw);
            msg.pinned = true;
            return msg;
        })))).then((list) => {
        const out = new Collection();
        for (const m of list) if (m) out.set(m.id, m);
        return out;
    });
};
/** discord.js 14.20+: fetchPins() → { items: [{ pinnedAt, message }], hasMore } */
MessageManager.prototype.fetchPins = function () {
    return this.fetchPinned().then((all) => ({ items: all.map((message) => ({ pinnedTimestamp: null, pinnedAt: null, message })), hasMore: false }));
};
MessageManager.prototype.pin = function (message, reason) {
    const m = this.cache.get(idOf(message)) || (typeof message === 'object' ? message : null);
    if (!m || !m.pin) return Promise.reject(this.client._unknownId(idOf(message), 'mesaj'));
    return m.pin(reason).then(() => undefined);
};
MessageManager.prototype.unpin = function (message, reason) {
    const m = this.cache.get(idOf(message)) || (typeof message === 'object' ? message : null);
    if (!m || !m.unpin) return Promise.reject(this.client._unknownId(idOf(message), 'mesaj'));
    return m.unpin(reason).then(() => undefined);
};
unsupportedMethods(MessageManager.prototype, { crosspost: 'Duyuru yayınlama (crosspost)' });

class ReactionManager extends CachingManager {
    constructor(client, message) { super(client); this.message = message; }
    /** Mesajdaki bütün tepkileri kaldırır (Bot API v1; Mesajları Yönet). */
    removeAll() {
        const c = this.client;
        const no = c._needV1('Tüm tepkileri kaldırma (reactions.removeAll)');
        if (no) return no;
        return c._v1call('reaction.clear', (bot) => bot.clearReactions(this.message._key)).then(() => { this.cache.clear(); return this.message; });
    }
}
class ReactionUserManager extends CachingManager {
    constructor(client, reaction) { super(client); this.reaction = reaction; }
    /** v1: tepkiyi verenler sunucudan (options.limit ≤ 100); v0: önbellek. */
    fetch(options) {
        const c = this.client;
        if (!c._v1()) return Promise.resolve(this.cache.clone());
        const e = this.reaction.emoji;
        const input = e._mediaKey ? { id: e._mediaKey } : { name: e.name };
        const o = options || {};
        return c._v1call('reaction.list', (bot) => bot.getReactionUsers(this.reaction.message._key, input, o.limit ? { limit: o.limit } : { all: true })).then((list) => {
            const out = new Collection();
            for (const u of list) {
                const user = c._user(u.userKey, { nickname: u.nickname, username: u.username, photo: u.photo, is_bot: u.isBot });
                this.cache.set(user.id, user);
                out.set(user.id, user);
            }
            return out;
        });
    }
    remove(user) {
        const c = this.client;
        const own = !user || (c.user && idOf(user) === c.user.id);
        if (!own) {
            // Bot API v1: başkasının tepkisi (Mesajları Yönet izni).
            if (!c._v1()) return rejectUnsupported('Başkasının tepkisini kaldırma (reaction.users.remove; Bot API v1 sunucusu gerekir)');
            const key = c._ids.key(idOf(user), 'user');
            if (!key) return Promise.reject(c._unknownId(idOf(user), 'kullanıcı'));
            return c._react(this.reaction.message, this.reaction.emoji, true, key).then(() => { this.cache.delete(idOf(user)); return this.reaction; });
        }
        return c._react(this.reaction.message, this.reaction.emoji, true).then(() => this.reaction);
    }
}

// ------------------------------------------------------------------ uygulama (slash) komutları
class ApplicationCommandManager extends CachingManager {
    constructor(client, guild) { super(client); hidden(this, '_guild', guild || null); }
    get guild() { return this._guild; }
    _guildKey(guildId) {
        if (this._guild) return this._guild._key;
        if (guildId === undefined || guildId === null || guildId === '') return '';
        return this.client._guildKeyFor(guildId, 'application.commands');
    }
    _wrap(r, guildKey) {
        const { ApplicationCommand } = require('./structures');
        const guild = guildKey ? this.client._guild(guildKey) : null;
        const out = new Collection();
        for (const d of r.commands || []) {
            const cmd = new ApplicationCommand(this.client, d, guild);
            out.set(cmd.id, cmd);
        }
        const target = guild ? guild.commands : this.client.application.commands;
        if (target === this || !guild) { this.cache.clear(); for (const [k, v] of out) this.cache.set(k, v); }
        else { guild.commands.cache.clear(); for (const [k, v] of out) guild.commands.cache.set(k, v); }
        return out;
    }
    /** Toplu kayıt: listede olmayanlar silinir. guildId verilirse yalnız o kanalda görünür. */
    set(commands, guildId) {
        let defs;
        const c = this.client;
        try { defs = Array.from(commands || []).map((x) => toVoxnupCommand(x, (m) => c.emit('warn', m))); } catch (e) { return Promise.reject(e); }
        let gk;
        try { gk = this._guildKey(guildId); } catch (e) { return Promise.reject(e); }
        return c._registerCommands(defs, gk).then((r) => this._wrap(r, gk));
    }
    fetch(idOrOptions, maybe) {
        const o = idOrOptions && typeof idOrOptions === 'object' && !idOrOptions.name ? idOrOptions : Object.assign({ id: idOrOptions }, maybe || {});
        let gk;
        try { gk = this._guildKey(o.guildId); } catch (e) { return Promise.reject(e); }
        return this.client._fetchCommands(gk).then((r) => {
            const all = this._wrap(r, gk);
            if (!o.id) return all;
            const id = idOf(o.id);
            const hit = all.get(id) || all.find((x) => x.name === id);
            if (!hit) { const e = compatError('Unknown application command: ' + id, 'UnknownApplicationCommand'); e.status = 404; throw e; }
            return hit;
        });
    }
    create(command, guildId) {
        let def;
        try { def = toVoxnupCommand(command, (m) => this.client.emit('warn', m)); } catch (e) { return Promise.reject(e); }
        return this.fetch({ guildId }).then((all) => {
            const list = all.map((x) => x._vox).filter((x) => x.name !== def.name).concat([def]);
            return this.set(list, guildId);
        }).then((all) => all.find((x) => x.name === def.name));
    }
    edit(command, data, guildId) {
        return this.fetch({ guildId }).then((all) => {
            const id = idOf(command);
            const old = all.get(id) || all.find((x) => x.name === id);
            if (!old) throw compatError('komut bulunamadı: ' + id, 'UnknownApplicationCommand');
            const patch = data && typeof data.toJSON === 'function' ? data.toJSON() : (data || {});
            const def = toVoxnupCommand(Object.assign({}, old._vox, patch.options ? {} : { options: old._vox.options }, patch), (m) => this.client.emit('warn', m));
            return this.set(all.map((x) => (x === old ? def : x._vox)), guildId).then((res) => res.find((x) => x.name === def.name));
        });
    }
    delete(command, guildId) {
        return this.fetch({ guildId }).then((all) => {
            const id = idOf(command);
            const target = all.get(id) || all.find((x) => x.name === id);
            if (!target) return null;
            return this.set(all.filter((x) => x !== target).map((x) => x._vox), guildId).then(() => target);
        });
    }
    get permissions() { return { fetch: () => rejectUnsupported('Komut izinleri (commands.permissions)'), set: () => rejectUnsupported('Komut izinleri (commands.permissions)') }; }
}
class GuildApplicationCommandManager extends ApplicationCommandManager {
    constructor(client, guild) { super(client, guild); }
}

module.exports = {
    GuildBanManager, GuildInviteManager, PermissionOverwriteManager, GuildEmojiManager,
    CachingManager, UserManager, ChannelManager, GuildManager, GuildMemberManager, GuildChannelManager, RoleManager,
    MessageManager, ReactionManager, ReactionUserManager, ApplicationCommandManager, GuildApplicationCommandManager,
};
