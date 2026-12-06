'use strict';
/**
 * Bot API v1 konuşan sahte sunucu (docs/bot-api-v1/ops.md): hello → ready (sonuç + ready olayı),
 * zarf {operation:'result', req_id, ok, data|error}, olaylar {operation:'event', t, seq, d}, oturum devamı
 * (hello {resume}, ops.md §15: tampondaki olaylar özgün seq'leriyle + 'resumed'; olmazsa ready.invalid_session),
 * POST /api/v1/attachments. İşlemler this.ops[op] = (data, ws) => sonuç | { error } ile tanımlanır.
 * v1 bağlantısında v0 adı → unknown_op (gerçek Gateway gibi).
 */
const { FakeVoxnup, BOT_KEY, API_KEY, TOKEN } = require('./fake-server');

const BOT_USER = { id: BOT_KEY, username: 'zarbot', nickname: 'Zar', avatar_url: null, is_bot: true, webhook_id: null };
const ALL_OPS = [
    'hello', 'self.get', 'self.edit', 'user.get', 'presence.set', 'channel.list', 'channel.get',
    'room.list', 'room.get', 'thread.list', 'thread.create', 'thread.edit', 'thread.delete', 'thread.join', 'thread.leave',
    'member.list', 'member.get', 'member.permissions', 'member.edit', 'member.role_add', 'member.role_remove', 'role.list',
    'member.timeout', 'member.kick', 'ban.list', 'ban.create', 'ban.delete', 'message.list', 'message.get', 'message.create',
    'message.edit', 'message.delete', 'typing.start', 'reaction.add', 'reaction.remove', 'dm.create', 'voice.state_list',
    'voice.join', 'voice.leave', 'voice.member_move', 'voice.member_mute', 'voice.member_deafen', 'voice.member_disconnect',
    'command.set', 'command.list', 'interaction.respond', 'interaction.followup', 'interaction.edit_reply', 'interaction.delete_reply',
    'room.create', 'room.edit', 'room.delete', 'category.create', 'category.edit', 'category.delete', 'room.set_overwrite',
    'room.delete_overwrite', 'role.create', 'role.edit', 'role.delete', 'role.reorder', 'pin.add', 'pin.remove', 'pin.list',
    'invite.create', 'invite.list', 'invite.delete', 'webhook.create', 'webhook.list', 'webhook.edit', 'webhook.delete', 'audit.list',
    'message.delete_bulk', 'reaction.clear', 'reaction.list', 'member.search', 'emoji.list', 'poll.end', 'poll.voters',
    'dev.eval',
];

function channel() {
    return {
        id: 'g1', name: 'Lonca', description: '', icon_url: null, banner_url: null, owner_id: 'owner1', is_private: false,
        is_age_restricted: false, member_count: 3, created_at: '2026-01-01T00:00:00.000Z',
        me: { joined_at: null, nickname: null, roles: ['role-mod'], permissions: ['send_messages'], rank: 1, is_admin: false },
        roles: [{ id: 'role-mod', name: 'Mod', color: 0xff0000, position: 5, is_everyone: false, hoist: true, mentionable: false, permissions: ['kick_members'] }],
        categories: [{ id: 'cat1', name: 'Genel', position: 0 }],
        rooms: [
            { id: 'r1', channel_id: 'g1', category_id: 'cat1', parent_id: null, type: 'text', name: 'sohbet', position: 0, permissions: [], slow_mode_seconds: 0 },
            { id: 'v1', channel_id: 'g1', category_id: 'cat1', parent_id: null, type: 'voice', name: 'Ses', position: 1, permissions: [] },
        ],
        threads: [],
    };
}

/** message.create {poll} → v1 Poll (sayımlar 0). */
function poll(p, o) {
    return Object.assign({
        question: p.question, answers: p.answers.map((a, i) => ({ id: i + 1, text: a.text, count: 0 })),
        multiple: !!p.multiple, duration_hours: p.duration_hours || 24, expires_at: '2026-12-02T10:00:00.000Z',
        closed_at: null, closed: false, total_voters: 0,
    }, o || {});
}

function message(o) {
    return Object.assign({
        id: 'm1', room_id: 'r1', channel_id: 'g1', author: { id: 'u1', username: 'ali', nickname: 'Ali', avatar_url: null, is_bot: false, webhook_id: null },
        content: '', created_at: '2026-12-01T10:00:00.000Z', edited_at: null, type: 'default', reply_to: null,
        mentions: { users: [], roles: [], everyone: false }, attachments: [], embeds: [], components: [], reactions: [],
        interaction: null, thread_id: null, tts: false, ephemeral: false, nonce: null,
    }, o || {});
}

class FakeV1 extends FakeVoxnup {
    constructor() {
        super();
        this.v1 = true;            // false: hello'yu yok say (eski prod)
        this.sessionSeq1 = 0;
        this.seq = 0;
        this.resumeMode = 'ok';    // 'ok' | 'fail' (fail: ready.invalid_session)
        this.helloFilter = null;   // (data) => 'ignore' | 'error' | null
        this.buffer = [];          // oturum olay tamponu
        this.requests = [];        // { op, data, reqId, raw }
        this.attachmentUploads = [];
        this.capabilities = { ops: ALL_OPS.slice(), events: [], features: ['components', 'modals', 'subcommands', 'autocomplete', 'resume'] };
        this.msgSeq = 100;
        this.ops = {
            'message.create': (d) => ({ message: message({ id: 'm' + (++this.msgSeq), room_id: d.room_id, author: BOT_USER, content: d.content || '', components: d.components || [], nonce: d.nonce || null, embeds: d.embeds || [], ...(d.poll ? { poll: poll(d.poll) } : {}) }) }),
            'message.edit': (d) => ({ message: message({ id: d.message_id, author: BOT_USER, content: d.content || '', components: d.components || [] }) }),
            'command.set': (d) => ({ items: d.commands.map((c, i) => Object.assign({ id: 'c' + i }, c)), next_cursor: null }),
            'interaction.respond': () => ({ message: null }),
            'interaction.followup': (d) => ({ message: message({ id: 'f' + (++this.msgSeq), author: BOT_USER, content: d.content || '' }) }),
            'interaction.edit_reply': (d) => ({ message: message({ id: 'e1', author: BOT_USER, content: d.content || '', components: d.components || [] }) }),
            'channel.list': () => ({ items: [channel()], next_cursor: null }),
            'member.role_add': () => ({ changed: true }),
            'reaction.add': () => ({ changed: true }),
            'role.create': (d) => ({ role: { id: 'role-new', name: d.name, color: d.color || 0, position: 1, is_everyone: false, hoist: !!d.hoist, mentionable: !!d.mentionable, permissions: d.permissions || [] } }),
            'dm.create': (d) => ({ room: { id: 'dm-' + d.user_id, channel_id: null, type: 'dm', name: '' } }),
        };
    }

    readyData() {
        return {
            bot_api: 1, bot_api_minor: 0, session_id: 'sess' + this.sessionSeq1, user: BOT_USER,
            intents: ['channels', 'messages', 'interactions'], capabilities: this.capabilities,
            limits: { message_content: 4000 }, channels: [channel()],
        };
    }

    /** v1 olayı yayar (seq artar). Bağlı istemci yoksa yalnız tampona yazılır (resume'da yeniden gelir). */
    event(t, d, ws) {
        const evt = { operation: 'event', t, seq: ++this.seq, d };
        this.buffer.push(evt);
        const frame = JSON.stringify(evt);
        if (ws) ws.send(frame); else for (const c of this.clients) if (c.readyState === 1) c.send(frame);
    }

    waitOp(op, predicate, timeoutMs = 3000, since = 0) {
        return this.waitFor(op, predicate, timeoutMs, since);
    }

    _onHttp(req, res) {
        const url = new URL(req.url, 'http://x');
        if (url.pathname !== '/api/v1/attachments') { super._onHttp(req, res); return; }
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
            const text = Buffer.concat(chunks).toString('latin1');
            const field = (n) => { const m = new RegExp('name="' + n + '"\r\n\r\n([^\r]*)').exec(text); return m ? m[1] : ''; };
            const names = [];
            const re = /name="files\[\]"; filename="([^"]*)"/g;
            let m;
            while ((m = re.exec(text)) !== null) names.push(m[1]);
            this.attachmentUploads.push({ room: field('room_id'), token: field('bot_token'), apiKey: url.searchParams.get('api_key'), names });
            res.writeHead(201, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true, data: { items: names.map((n, i) => ({ id: 'att' + i, filename: n, size: 3, content_type: 'text/plain', expires_at: null })) } }));
        });
    }

    _onFrame(ws, raw) {
        if (!raw.startsWith('__act:')) return;
        const env = JSON.parse(raw.slice(6));
        const { action, data } = env;
        if (action === 'hello' && !this.v1) { super._onFrame(ws, raw); return; }
        if (action !== 'hello' && !ws.botApi) { super._onFrame(ws, raw); return; }
        const entry = { action, data, reqId: env.req_id, at: Date.now(), seq: this.actions.length, envelope: env };
        this.actions.push(entry);
        this.requests.push(entry);
        // Sözleşme denetimi için: FAKE_V1_DUMP=dosya → her isteği JSON satırı olarak yaz.
        if (process.env.FAKE_V1_DUMP) require('fs').appendFileSync(process.env.FAKE_V1_DUMP, JSON.stringify({ op: action, data }) + '\n');
        const result = (ok, payload) => ws.send(JSON.stringify(ok
            ? { operation: 'result', req_id: env.req_id || null, ok: true, data: payload }
            : { operation: 'result', req_id: env.req_id || null, ok: false, error: payload }));
        if (action === 'hello') {
            // helloFilter(data) → 'ignore' (yanıt yok) | 'error' (ok:false) | başka: normal.
            const f = this.helloFilter ? this.helloFilter(data) : null;
            if (f === 'ignore') { this.emit('action', entry); return; }
            if (f === 'error') { result(false, { code: 'internal_error', message: 'sahte hata' }); this.emit('action', entry); return; }
            ws.botApi = true;
            const r = data.resume;
            if (r && this.resumeMode === 'ok' && r.session_id === 'sess' + this.sessionSeq1 && r.seq <= this.seq) {
                result(true, { resumed: true, session_id: r.session_id, seq: r.seq });
                const replay = this.buffer.filter((e) => e.seq > r.seq);
                for (const e of replay) ws.send(JSON.stringify(e));
                const ev = { operation: 'event', t: 'resumed', seq: ++this.seq, d: { session_id: r.session_id, replayed: replay.length } };
                this.buffer.push(ev);
                ws.send(JSON.stringify(ev));
                this.emit('action', entry);
                return;
            }
            this.sessionSeq1++;
            this.seq = 1;
            this.buffer = [];
            const d = this.readyData();
            if (r) d.invalid_session = { reason: 'unknown_session' };
            result(true, d);
            ws.send(JSON.stringify({ operation: 'event', t: 'ready', seq: 1, d }));
            this.emit('action', entry);
            return;
        }
        if (!env.req_id) { result(false, { code: 'invalid_request', message: 'req_id gerekli' }); this.emit('action', entry); return; }
        if (action.indexOf('.') < 0) {
            result(false, { code: 'unknown_op', message: 'v0 adı', details: { v1: '?' } });
            this.emit('action', entry);
            return;
        }
        const h = this.ops[action];
        let r = h ? h(data, ws, entry) : { changed: true };
        if (r && r.error) result(false, r.error);
        else result(true, r || {});
        this.emit('action', entry);
    }
}

module.exports = { FakeV1, BOT_KEY, BOT_USER, API_KEY, TOKEN, message, channel, poll, ALL_OPS };
