'use strict';
/**
 * Yöneticiler (client.users/channels/guilds, guild.members/channels/roles/commands, channel.messages,
 * application.commands). Önbellekler yalnız görülen varlıklarla dolar: Voxnup bot protokolünde
 * "kanal listesi / üye listesi / mesaj geçmişi" sorgusu yok. Önceki oturumlarda görülen kanal ve
 * odalar kimlik tablosundan (util/snowflake.js) önbelleğe geri yüklenir.
 */
const { Collection } = require('./util/collection');
const { compatError, rejectUnsupported, unsupportedMethods, DiscordjsTypeError } = require('./util/errors');
const { toVoxnupCommand } = require('./builders');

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
    /** Tek üye: yetkileri yüklenmiş GuildMember (get_member_perms). Üye listesi çekme yok. */
    fetch(options) {
        if (options === undefined || options === null || (typeof options === 'object' && !options.id && !options.user)) {
            return rejectUnsupported('Kanalın tüm üyelerini çekme (members.fetch())');
        }
        const ref = typeof options === 'object' && options.user !== undefined ? options.user : options;
        const id = idOf(ref);
        const key = this.client._ids.key(id, 'user');
        if (!key) return Promise.reject(this.client._unknownId(id, 'kullanıcı'));
        const m = this.client._member(this.guild, this.client._user(key));
        const force = typeof options === 'object' && options.force === true;
        return this.client._loadPerms(m, force).then((mm) => {
            if (mm._perms && mm._perms.isMember === false) {
                const e = compatError('Unknown Member: kullanıcı bu kanalın üyesi değil', 'UnknownMember');
                e.status = 404;
                throw e;
            }
            return mm;
        });
    }
    fetchMe() { return this.fetch(this.client.user); }
    /** Ses odasından çıkarır değil: Voxnup'ta kanaldan atma bot protokolünde yok. */
    kick() { return rejectUnsupported('Kanaldan atma (members.kick; ses odasından çıkarmak için member.voice.disconnect())'); }
}
unsupportedMethods(GuildMemberManager.prototype, {
    ban: 'Yasaklama (members.ban)', unban: 'Yasak kaldırma (members.unban)', search: 'Üye arama (members.search)',
    list: 'Üye listesi (members.list)', prune: 'Üye temizleme (members.prune)', edit: 'Üye düzenleme (members.edit)',
    addRole: 'Rol verme (members.addRole)', removeRole: 'Rol alma (members.removeRole)',
});

class GuildChannelManager extends CachingManager {
    constructor(client, guild) { super(client); this.guild = guild; }
    fetch(id) {
        if (!id) return rejectUnsupported('Kanalın tüm odalarını çekme (guild.channels.fetch())');
        return this.client.channels.fetch(id);
    }
}
unsupportedMethods(GuildChannelManager.prototype, {
    create: 'Oda oluşturma (channels.create)', delete: 'Oda silme (channels.delete)', edit: 'Oda düzenleme (channels.edit)',
    setPosition: 'Oda sırası (channels.setPosition)', createWebhook: 'Webhook oluşturma (createWebhook)', fetchWebhooks: 'Webhook listesi',
    fetchActiveThreads: 'Konu başlığı listesi (fetchActiveThreads)',
});

class RoleManager extends CachingManager {
    constructor(client, guild) { super(client); this.guild = guild; }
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
    fetch(id) {
        if (!id) return rejectUnsupported('Rol listesini çekme (roles.fetch())');
        const hit = this.cache.get(idOf(id));
        return hit ? Promise.resolve(hit) : rejectUnsupported('Rol bilgisini sunucudan çekme (roles.fetch(id); rol bu oturumda görülmedi)');
    }
    get highest() { return rejectUnsupported('Rol sırası (roles.highest)'); }
}
unsupportedMethods(RoleManager.prototype, {
    create: 'Rol oluşturma (roles.create)', delete: 'Rol silme (roles.delete)', edit: 'Rol düzenleme (roles.edit)',
    setPosition: 'Rol sırası (roles.setPosition)', setPositions: 'Rol sırası (roles.setPositions)',
});

const MESSAGE_CACHE_LIMIT = 200;

class MessageManager extends CachingManager {
    constructor(client, channel) { super(client); this.channel = channel; }
    _add(message) {
        this.cache.set(message.id, message);
        if (this.cache.size > MESSAGE_CACHE_LIMIT) this.cache.delete(this.cache.firstKey());
        return message;
    }
    /** Yalnız bu oturumda görülen mesajlar (Voxnup'ta mesaj geçmişi okuma yok). */
    fetch(options) {
        const id = typeof options === 'object' && options !== null && !options.id ? options.message : options;
        if (id === undefined || id === null || (typeof options === 'object' && options && options.limit !== undefined)) {
            return rejectUnsupported('Mesaj geçmişi okuma (messages.fetch)');
        }
        const hit = this.cache.get(idOf(id));
        return hit ? Promise.resolve(hit) : rejectUnsupported('Mesaj geçmişi okuma (messages.fetch; mesaj bu oturumda görülmedi)');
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
unsupportedMethods(MessageManager.prototype, {
    fetchPinned: 'Sabitlenen mesajlar (fetchPinned)', fetchPins: 'Sabitlenen mesajlar (fetchPins)', pin: 'Mesaj sabitleme (messages.pin)',
    unpin: 'Sabitlemeyi kaldırma (messages.unpin)', crosspost: 'Duyuru yayınlama (crosspost)',
});

class ReactionManager extends CachingManager {
    constructor(client, message) { super(client); this.message = message; }
    removeAll() { return rejectUnsupported('Tüm tepkileri kaldırma (reactions.removeAll)'); }
}
class ReactionUserManager extends CachingManager {
    constructor(client, reaction) { super(client); this.reaction = reaction; }
    fetch() { return Promise.resolve(this.cache.clone()); }
    remove(user) {
        const c = this.client;
        if (!c.user || idOf(user || c.user) !== c.user.id) return rejectUnsupported('Başkasının tepkisini kaldırma (reaction.users.remove)');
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
    CachingManager, UserManager, ChannelManager, GuildManager, GuildMemberManager, GuildChannelManager, RoleManager,
    MessageManager, ReactionManager, ReactionUserManager, ApplicationCommandManager, GuildApplicationCommandManager,
};
