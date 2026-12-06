'use strict';
/**
 * Testler için süreç içi sahte Voxnup sunucusu: REST (login/logout/setAvatar/uploadAttachment) + WS
 * (bot protokolü: bot_channels_get, channel_members_get, room_messages_get, kick/ban/unban).
 * Gerçek sunucunun davranışından yalnız testlerin ihtiyacı olan kadarını taklit eder.
 */
const http = require('http');
const { EventEmitter } = require('events');
const { WebSocketServer } = require('ws');

const API_KEY = 'test-api-key';
const TOKEN = 'test-bot-token';
const BOT_KEY = 'bot-user-key';

class FakeVoxnup extends EventEmitter {
    constructor() {
        super();
        this.sessions = new Set();
        this.sessionSeq = 0;
        this.logins = 0;
        this.logouts = 0;
        this.avatars = [];
        this.actions = [];
        this.clients = new Set();
        this.rejectUpgrades = 0; // >0 ise sonraki N el sıkışmayı 401 ile reddet
        this.autoReply = true;
        this.messageSeq = 0;
        this.uploads = [];
        this.proto = defaultProto();
        this.http = http.createServer((req, res) => this._onHttp(req, res));
        this.wss = new WebSocketServer({ noServer: true });
        this.http.on('upgrade', (req, socket, head) => this._onUpgrade(req, socket, head));
    }

    listen() {
        return new Promise((resolve) => this.http.listen(0, '127.0.0.1', () => {
            const { port } = this.http.address();
            this.port = port;
            this.apiBaseUrl = `http://127.0.0.1:${port}`;
            this.wsUrl = `ws://127.0.0.1:${port}`;
            resolve(this);
        }));
    }

    close() {
        for (const c of this.clients) { try { c.terminate(); } catch (_) { /* */ } }
        return new Promise((resolve) => { this.wss.close(); this.http.close(() => resolve()); this.http.closeAllConnections && this.http.closeAllConnections(); });
    }

    botOptions(extra) {
        return Object.assign({
            apiBaseUrl: this.apiBaseUrl, wsUrl: this.wsUrl, apiKey: API_KEY, token: TOKEN,
            handleSignals: false, logger: false, reconnect: { initialDelayMs: 30, maxDelayMs: 200 },
            // Varsayılan (5 sn'de 5) sınır çok adımlı testleri yavaşlatır; hız sınırı testi kendi değerini verir.
            rateLimit: { messagesPerWindow: 100, windowSeconds: 1, maxQueuedMessages: 50 },
        }, extra || {});
    }

    _onHttp(req, res) {
        const url = new URL(req.url, 'http://x');
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
            const body = Buffer.concat(chunks);
            const json = (status, obj, headers) => {
                res.writeHead(status, Object.assign({ 'Content-Type': 'application/json' }, headers || {}));
                res.end(JSON.stringify(obj));
            };
            if (url.pathname === '/api/v1/login' && req.method === 'POST') {
                const form = new URLSearchParams(body.toString('utf8'));
                if (url.searchParams.get('api_key') !== API_KEY || form.get('bot_token') !== TOKEN) {
                    return json(401, { status: 'error', message: 'Unauthorized' });
                }
                this.logins++;
                const sid = 'S' + (++this.sessionSeq);
                this.sessions.add(sid);
                return json(200, { status: 'success', data: { you_are: { user_key: BOT_KEY, nickname: 'Zar' } } }, {
                    'Set-Cookie': [`vnbusr_data=${sid}; path=/; HttpOnly`, 'other=1; path=/'],
                });
            }
            if (url.pathname === '/api/v1/logout') {
                this.logouts++;
                return json(200, { status: 'success', data: [] });
            }
            if (url.pathname === '/api/v1/setAvatar' || url.pathname === '/api/v1/removeAvatar') {
                this.avatars.push({ path: url.pathname, size: body.length, contentType: req.headers['content-type'] });
                return json(200, { status: 'success', data: { photo: 'https://cdn.example/avatar.png?v=1' } });
            }
            if (url.pathname === '/api/v1/uploadAttachment') {
                const text = body.toString('latin1');
                const field = (n) => { const m = new RegExp('name="' + n + '"\r\n\r\n([^\r]*)').exec(text); return m ? m[1] : ''; };
                if (url.searchParams.get('api_key') !== API_KEY || field('bot_token') !== TOKEN) return json(401, { message: 'Unauthorized' });
                const files = [];
                const re = /name="files\[\]"; filename="([^"]*)"\r\nContent-Type: ([^\r]*)\r\n\r\n/g;
                let m;
                while ((m = re.exec(text)) !== null) {
                    const start = m.index + m[0].length;
                    const end = text.indexOf('\r\n--', start);
                    files.push({ name: Buffer.from(m[1], 'latin1').toString('utf8'), contentType: m[2], size: end - start, data: body.subarray(start, end) });
                }
                const room = field('room_key');
                this.uploads.push({ room, files });
                if (room === 'yasak') return json(400, { message: 'Bu odada dosya gönderme yetkiniz yok.' });
                return json(200, { message: 'Uploaded', data: files.map((f, i) => ({
                    file_id: 'f' + i, file_name: '0123456789ab' + i + '.' + (f.name.split('.').pop()), file_name_real: f.name,
                    file_name_d: '', file_size: f.size, file_type: f.contentType,
                })) });
            }
            if (url.pathname === '/hello') return json(200, { hello: 'world' });
            res.writeHead(404); res.end();
        });
    }

    _onUpgrade(req, socket, head) {
        const m = /(?:^|;\s*)vnbusr_data=([^;]+)/.exec(req.headers.cookie || '');
        if (this.rejectUpgrades > 0 || !m || !this.sessions.has(m[1])) {
            if (this.rejectUpgrades > 0) this.rejectUpgrades--;
            socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
            socket.destroy();
            return;
        }
        this.wss.handleUpgrade(req, socket, head, (ws) => {
            ws.session = m[1];
            ws.userAgent = req.headers['user-agent'];
            this.clients.add(ws);
            ws.on('close', () => this.clients.delete(ws));
            // authDelayMs: kimlik doğrulaması (DB) bu kadar sürer; o arada gelen kare eski sunucudaki gibi düşer.
            const authDelay = this.authDelayMs || 0;
            ws.authed = !authDelay;
            ws.on('message', (data) => { if (ws.authed) this._onFrame(ws, data.toString('utf8')); else this.droppedBeforeAuth = (this.droppedBeforeAuth || 0) + 1; });
            const greet = () => {
                if (ws.readyState !== 1) return;
                ws.authed = true;
                ws.send('{"status":"success","message":"Welcome to the Voxnup.."}');
                ws.send(JSON.stringify({ operation: 'user_data', data: { uid: BOT_KEY, id: BOT_KEY, nickname: 'Zar', username: 'zarbot' } }));
            };
            if (authDelay) setTimeout(greet, authDelay); else greet();
            this.emit('connection', ws);
        });
    }

    _onFrame(ws, raw) {
        if (!raw.startsWith('__act:')) return;
        const { action, data } = JSON.parse(raw.slice(6));
        // Bot API v1 el sıkışması: bu sahte sunucu v0'dır. 'reject' (varsayılan, testler hızlı olsun) hata
        // zarfıyla reddeder; 'ignore' bugünkü prod gibi hiç yanıt vermez (SDK 5 sn sonra v0'a düşer).
        if (action === 'hello') {
            this.hellos = (this.hellos || 0) + 1;
            if (this.helloMode !== 'ignore') ws.send(JSON.stringify({ status: 'error', action: 'hello', message: 'Unknown action' }));
            return;
        }
        const entry = { action, data, at: Date.now(), seq: this.actions.length };
        this.actions.push(entry);
        if (process.env.FAKE_DEBUG) console.log('ACT', action, JSON.stringify(data));
        this.emit('action', entry);
        if (!this.autoReply) return;
        const send = (obj) => ws.send(JSON.stringify(obj));
        switch (action) {
            case 'msg_send':
                send({
                    operation: 'new_message',
                    data: {
                        room_id: data.room_id, sender_id: BOT_KEY, sender_name: 'Zar', message_text: data.message,
                        message_key: 'm' + (++this.messageSeq), temp_id: data.data && data.data.temp_id,
                    },
                });
                break;
            case 'app_commands_set':
                send({
                    operation: 'app_commands',
                    data: {
                        channel_key: data.channel_key || '', changed: true, added: data.commands.length,
                        commands: data.commands.map((c, i) => Object.assign({ id: 'c' + i }, c)),
                    },
                });
                break;
            case 'interaction_respond':
                send({ operation: 'interaction_result', data: { interaction_id: data.interaction_id, ok: true, type: data.type, message_key: data.type === 'defer' ? '' : 'im1' } });
                break;
            case 'bot_channels_get':
            case 'channel_members_get':
            case 'room_messages_get':
            case 'channel_bans_get':
            case 'channel_member_kick':
            case 'channel_member_ban':
            case 'channel_member_unban':
                this._proto(action, data, send);
                break;
            case 'get_member_perms':
                send({ operation: 'member_perms', data: { room_id: data.room_id, user_id: data.user_id, is_owner: 0, is_admin: 0, is_member: 1, perms: ['manage_messages'], rank: 1 } });
                break;
            default:
                break;
        }
    }

    /** Bot protokolü taklidi (sunucu BotApi.js'in yanıt biçimleri). */
    _proto(action, data, send) {
        const P = this.proto;
        const reply = (op, payload) => send({ operation: op, data: Object.assign({ req_id: data.req_id }, payload) });
        const fail = (op, error) => reply(op, { ok: false, error });
        const ch = P.channels.find((c) => c.channel_key === data.channel_key);
        switch (action) {
            case 'bot_channels_get': {
                const list = data.channel_key ? P.channels.filter((c) => c.channel_key === data.channel_key) : P.channels;
                if (data.channel_key && !list.length) return fail('bot_channels', 'Bu kanalın üyesi değilsiniz');
                return reply('bot_channels', { ok: true, channels: list });
            }
            case 'channel_members_get': {
                if (!ch) return fail('channel_members', 'Kanal bulunamadı');
                if (P.denyMembers) return fail('channel_members', 'Üye listesini görme yetkiniz yok (Kanal Bilgilerini Görüntüle)');
                const all = P.members.filter((m) => !P.removed.has(m.user_id));
                if (Array.isArray(data.user_ids)) {
                    return reply('channel_members', { ok: true, channel_key: ch.channel_key, total: all.length, members: all.filter((m) => data.user_ids.includes(m.user_id)), next: null });
                }
                const start = data.after ? Number(data.after) : 0;
                const limit = Math.min(1000, Number(data.limit) || 100);
                const page = all.slice(start, start + limit);
                const next = start + limit < all.length ? String(start + limit) : null;
                return reply('channel_members', { ok: true, channel_key: ch.channel_key, total: all.length, members: page, next });
            }
            case 'room_messages_get': {
                const list = P.messages[data.room_id];
                if (!list) return fail('room_messages', 'Bu odayı göremezsiniz');
                let i = 0;
                if (data.before) i = list.findIndex((m) => m.message_key === data.before) + 1;
                if (data.around) i = Math.max(0, list.findIndex((m) => m.message_key === data.around));
                const limit = Math.min(100, Number(data.limit) || 50);
                const page = list.slice(i, i + limit);
                return reply('room_messages', { ok: true, room_id: data.room_id, channel_key: 'g1', parent_room_id: '', messages: page, has_more: i + limit < list.length, history: true });
            }
            case 'channel_bans_get':
                if (!ch) return fail('channel_bans', 'Kanal bulunamadı');
                return reply('channel_bans', { ok: true, channel_key: ch.channel_key, bans: P.bans });
            case 'channel_member_kick':
            case 'channel_member_ban':
            case 'channel_member_unban': {
                const kind = action.slice('channel_member_'.length);
                if (!ch) return fail('channel_moderation_result', 'Kanal bulunamadı');
                if (P.protected.has(data.user_id)) return fail('channel_moderation_result', 'Bu kullanıcı üzerinde yetkiniz yok');
                if (kind === 'unban') {
                    const i = P.bans.findIndex((b) => b.user_id === data.user_id);
                    if (i < 0) return fail('channel_moderation_result', 'Kullanıcı yasaklı değil');
                    P.bans.splice(i, 1);
                } else {
                    const member = P.members.find((m) => m.user_id === data.user_id && !P.removed.has(m.user_id));
                    if (kind === 'kick' && !member) return fail('channel_moderation_result', 'Kullanıcı bu kanalın üyesi değil');
                    if (kind === 'ban') P.bans.unshift({ user_id: data.user_id, nickname: '', username: '', reason: data.reason || '', moderator_id: BOT_KEY, created_at: null });
                    if (member) {
                        P.removed.add(data.user_id);
                        this.broadcast({ operation: 'channel_member_left', data: { channel_key: ch.channel_key, user_id: data.user_id,
                            user: { uid: data.user_id, id: data.user_id, nickname: member.nickname, username: member.username, is_bot: member.is_bot },
                            kind, moderator_id: BOT_KEY } });
                    }
                }
                return reply('channel_moderation_result', { ok: true, action: kind, channel_key: ch.channel_key, user_id: data.user_id });
            }
            default:
                return undefined;
        }
    }

    /** Tüm bağlı istemcilere olay gönderir. */
    broadcast(obj) {
        const text = typeof obj === 'string' ? obj : JSON.stringify(obj);
        for (const c of this.clients) c.send(text);
    }

    /** Belirtilen işlemi bekler. since: server.mark() ile alınan sıra numarası (öncekiler sayılmaz). */
    mark() { return this.actions.length; }


    waitFor(action, predicate, timeoutMs = 3000, since = 0) {
        const match = (e) => e.action === action && e.seq >= since && (!predicate || predicate(e.data));
        const found = this.actions.find(match);
        if (found) return Promise.resolve(found.data);
        return new Promise((resolve, reject) => {
            const t = setTimeout(() => { this.off('action', on); reject(new Error(`'${action}' beklenirken zaman aşımı`)); }, timeoutMs);
            const on = (e) => { if (match(e)) { clearTimeout(t); this.off('action', on); resolve(e.data); } };
            this.on('action', on);
        });
    }

    waitConnection(timeoutMs = 3000) {
        return new Promise((resolve, reject) => {
            const t = setTimeout(() => reject(new Error('bağlantı beklenirken zaman aşımı')), timeoutMs);
            this.once('connection', (ws) => { clearTimeout(t); resolve(ws); });
        });
    }

    dropAll(code = 1006, reason = '') {
        for (const c of this.clients) {
            if (code === 1006) c.terminate(); else c.close(code, reason);
        }
    }
}

/** Bot protokolü için örnek kanal: g1 "Lonca" (metin r1, ses v1, konu başlığı t1), 3 rol, 3 üye. */
function defaultProto() {
    const member = (user_id, nickname, extra) => Object.assign({
        user_id, nickname, username: nickname.toLowerCase(), channel_nickname: null, display_name: nickname, photo: '',
        is_bot: false, is_owner: false, joined_at: '2026-01-01T00:00:00.000Z', roles: [], status: 1, status_text: '',
    }, extra || {});
    const msg = (n, sender, text, extra) => Object.assign({
        message_key: 'h' + n, room_id: 'r1', channel_key: 'g1', parent_room_id: '', sender_id: sender, sender_name: sender === 'user1' ? 'Ayşe' : 'Zar',
        sender_username: sender === 'user1' ? 'ayse' : 'zarbot', sender_is_bot: sender === BOT_KEY, sender_photo: '', webhook_key: '',
        message_text: text, system_message: 0, created_at: new Date(Date.UTC(2026, 5, 1, 0, n)).toISOString(), created_at_time: 0,
        edited_at: null, quotation_message_key: '', forward_count: 0, attachments: [], reactions: [], thread_room_id: '',
    }, extra || {});
    return {
        channels: [{
            channel_key: 'g1', name: 'Lonca', description: 'açıklama', photo: 'https://cdn.example/channel/g1', banner: null,
            owner_id: 'owner1', is_private: false, is_age_restricted: false, created_at: '2025-01-01T00:00:00.000Z', member_count: 3,
            joined_at: '2026-02-01T00:00:00.000Z', nickname: null, afk_room_id: null, afk_timeout: -1, welcome_room_id: null,
            is_owner: false, is_admin: false, rank: 5, perms: ['view_rooms', 'send_messages', 'kick_confirm_reject_members', 'block_members', 'view_channel_information'],
            roles: [
                { role_key: 'role-mod', name: 'Mod', color: '#ff0000', position: 5, is_everyone: false, hoist: true, perms: ['kick_confirm_reject_members', 'block_members'] },
                { role_key: 'role-ev', name: '@everyone', color: '', position: 0, is_everyone: true, hoist: false, perms: ['view_rooms', 'send_messages'] },
            ],
            my_roles: ['role-mod', 'role-ev'],
            categories: [{ category_key: 'cat1', name: 'Sohbet', position: 0 }],
            rooms: [
                { room_id: 'r1', name: 'genel', type: 'text', category_key: 'cat1', position: 0, topic: 'konu', slow_mode: 0, nsfw: false, user_limit: 0, perms: ['view_room', 'send_messages', 'attach_files', 'read_message_history'] },
                { room_id: 'v1', name: 'Sesli', type: 'voice', category_key: 'cat1', position: 1, topic: '', slow_mode: 0, nsfw: false, user_limit: 10, perms: ['view_room', 'connect', 'speak'] },
            ],
            threads: [{ room_id: 't1', parent_room_id: 'r1', name: 'Konu', locked: false, message_count: 2, created_at: null }],
        }],
        members: [
            member('owner1', 'Sahip', { is_owner: true, joined_at: '2025-01-01T00:00:00.000Z' }),
            member(BOT_KEY, 'Zar', { is_bot: true, roles: ['role-mod'], channel_nickname: 'Zarcı', display_name: 'Zarcı' }),
            member('user1', 'Ayşe', { roles: [] }),
        ],
        messages: {
            r1: [
                msg(5, 'user1', 'en yeni', { reactions: [{ emoji: '👍', emoji_key: 'e1', custom: null, count: 1, user_ids: ['user1'], me: false }] }),
                msg(4, BOT_KEY, 'dosyalı', { attachments: [{ type: 'file', data: { file_id: 'f', file_name: '0123456789abc.png', file_name_real: 'resim.png', file_size: 10, file_type: 'image/png' }, room_id: 'r1', url: 'https://cdn.example/attachments/r1?i=x' }] }),
                msg(3, 'user1', 'üç'), msg(2, 'user1', 'iki'), msg(1, 'user1', 'bir'),
            ],
        },
        bans: [],
        removed: new Set(),
        protected: new Set(['owner1']),
        denyMembers: false,
    };
}

module.exports = { FakeVoxnup, API_KEY, TOKEN, BOT_KEY, defaultProto };
