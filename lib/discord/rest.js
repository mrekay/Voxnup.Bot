'use strict';
/**
 * REST + Routes: discord.js rehberindeki deploy-commands.js kalıbı için.
 *
 *   const rest = new REST().setToken(token);
 *   await rest.put(Routes.applicationGuildCommands(clientId, guildId), { body: commands });
 *
 * Yalnız uygulama komutu yolları desteklenir; bunlar Voxnup slash komutu kaydına (app_commands_set)
 * çevrilir. Aynı süreçte giriş yapmış bir Client varsa o kullanılır; yoksa (ayrı deploy betiği)
 * geçici bir bağlantı açılır, iş bitince kapatılır. Diğer REST yolları açık hata verir.
 */
const { EventEmitter } = require('events');
const { fromVoxnupCommand } = require('./builders');
const { rejectUnsupported, compatError } = require('./util/errors');

const Routes = Object.freeze({
    applicationCommands: (appId) => `/applications/${appId}/commands`,
    applicationCommand: (appId, cmdId) => `/applications/${appId}/commands/${cmdId}`,
    applicationGuildCommands: (appId, guildId) => `/applications/${appId}/guilds/${guildId}/commands`,
    applicationGuildCommand: (appId, guildId, cmdId) => `/applications/${appId}/guilds/${guildId}/commands/${cmdId}`,
    applicationCommandPermissions: (appId, guildId, cmdId) => `/applications/${appId}/guilds/${guildId}/commands/${cmdId}/permissions`,
    guildApplicationCommandsPermissions: (appId, guildId) => `/applications/${appId}/guilds/${guildId}/commands/permissions`,
    channel: (id) => `/channels/${id}`,
    channelMessages: (id) => `/channels/${id}/messages`,
    channelMessage: (id, msgId) => `/channels/${id}/messages/${msgId}`,
    channelTyping: (id) => `/channels/${id}/typing`,
    channelBulkDelete: (id) => `/channels/${id}/messages/bulk-delete`,
    channelMessageOwnReaction: (id, msgId, emoji) => `/channels/${id}/messages/${msgId}/reactions/${emoji}/@me`,
    guild: (id) => `/guilds/${id}`,
    guildChannels: (id) => `/guilds/${id}/channels`,
    guildMember: (id, userId = '@me') => `/guilds/${id}/members/${userId}`,
    guildMembers: (id) => `/guilds/${id}/members`,
    guildRoles: (id) => `/guilds/${id}/roles`,
    guildBan: (id, userId) => `/guilds/${id}/bans/${userId}`,
    user: (id = '@me') => `/users/${id}`,
    userChannels: () => '/users/@me/channels',
    userGuilds: () => '/users/@me/guilds',
    gateway: () => '/gateway',
    gatewayBot: () => '/gateway/bot',
    oauth2CurrentApplication: () => '/oauth2/applications/@me',
    currentApplication: () => '/applications/@me',
    interactionCallback: (id, token) => `/interactions/${id}/${token}/callback`,
    webhook: (id, token) => (token ? `/webhooks/${id}/${token}` : `/webhooks/${id}`),
    webhookMessage: (id, token, msgId = '@original') => `/webhooks/${id}/${token}/messages/${msgId}`,
});

const COMMAND_ROUTE = /^\/applications\/[^/]+(?:\/guilds\/([^/]+))?\/commands(?:\/([^/]+))?\/?$/;

class REST extends EventEmitter {
    constructor(options) {
        super();
        this.options = Object.assign({ version: '10', api: 'https://discord.com/api' }, options || {});
        this.token = null;
    }
    setToken(token) { this.token = token; return this; }
    get(route, options) { return this._run('GET', route, options); }
    put(route, options) { return this._run('PUT', route, options); }
    post(route, options) { return this._run('POST', route, options); }
    patch(route, options) { return this._run('PATCH', route, options); }
    delete(route, options) { return this._run('DELETE', route, options); }
    request(options) { return this._run(String(options && options.method || 'GET').toUpperCase(), options && options.fullRoute, options); }

    _run(method, route, options) {
        const m = COMMAND_ROUTE.exec(String(route || '').split('?')[0]);
        if (!m) return rejectUnsupported(`REST isteği ${method} ${route} (yalnız uygulama komutu yolları desteklenir)`);
        if (m[1] === undefined && /\/permissions$/.test(String(route))) return rejectUnsupported('Komut izinleri (REST)');
        const guildId = m[1] ? decodeURIComponent(m[1]) : '';
        const cmdId = m[2] ? decodeURIComponent(m[2]) : '';
        const body = options && options.body !== undefined ? options.body : undefined;
        return this._withClient((client) => {
            const mgr = client.application.commands;
            const gid = guildId || undefined;
            const shape = (cmd) => fromVoxnupCommand(cmd._vox, {
                command: (k) => client._ids.id('command', k), application: client.application.id, guild: cmd.guildId,
            });
            switch (method) {
                case 'PUT':
                    if (cmdId) return rejectUnsupported('REST PUT tek komut');
                    return mgr.set(Array.isArray(body) ? body : [], gid).then((all) => all.map(shape));
                case 'GET':
                    if (cmdId) return mgr.fetch({ id: cmdId, guildId: gid }).then(shape);
                    return mgr.fetch({ guildId: gid }).then((all) => all.map(shape));
                case 'POST':
                    if (cmdId) return rejectUnsupported('REST POST komut yolu');
                    return mgr.create(body || {}, gid).then(shape);
                case 'PATCH':
                    if (!cmdId) return rejectUnsupported('REST PATCH komut listesi');
                    return mgr.edit(cmdId, body || {}, gid).then(shape);
                case 'DELETE':
                    if (!cmdId) return Promise.reject(compatError('tüm komutları silmek için put(route, { body: [] }) kullanın'));
                    return mgr.delete(cmdId, gid).then(() => undefined);
                default:
                    return rejectUnsupported('REST yöntemi ' + method);
            }
        });
    }

    /** Bağlı bir Client'la çalıştırır: kendi istemcisi > aynı süreçteki hazır istemci > geçici bağlantı. */
    _withClient(fn) {
        const { activeClients, Client } = require('./client');
        const own = this._client;
        if (own && !own._s.destroyed) {
            return (own.isReady() ? Promise.resolve() : own._whenReady()).then(() => fn(own));
        }
        for (const c of activeClients) if (c.isReady()) return fn(c);
        const vx = Object.assign({ logLevel: process.env.VOXNUP_LOG_LEVEL || 'warn' }, this.options.voxnup || {});
        const temp = new Client({ intents: [], voxnup: vx });
        // Geçici bağlantıda Discord token uyarısını bir kez ve sade ver.
        temp.on('warn', (m) => console.warn('[voxnup] ' + m));
        return temp.login(this.token || undefined)
            .then(() => fn(temp))
            .then((r) => temp.destroy().then(() => r), (e) => temp.destroy().then(() => { throw e; }, () => { throw e; }));
    }
}

module.exports = { REST, Routes };
