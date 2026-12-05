'use strict';
/**
 * Testler için süreç içi sahte Voxnup sunucusu: REST (login/logout/setAvatar) + WS.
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
            ws.on('message', (data) => this._onFrame(ws, data.toString('utf8')));
            ws.send('{"status":"success","message":"Welcome to the Voxnup.."}');
            ws.send(JSON.stringify({ operation: 'user_data', data: { uid: BOT_KEY, id: BOT_KEY, nickname: 'Zar', username: 'zarbot' } }));
            this.emit('connection', ws);
        });
    }

    _onFrame(ws, raw) {
        if (!raw.startsWith('__act:')) return;
        const { action, data } = JSON.parse(raw.slice(6));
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
            case 'get_member_perms':
                send({ operation: 'member_perms', data: { room_id: data.room_id, user_id: data.user_id, is_owner: 0, is_admin: 0, is_member: 1, perms: ['manage_messages'], rank: 1 } });
                break;
            default:
                break;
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

module.exports = { FakeVoxnup, API_KEY, TOKEN, BOT_KEY };
