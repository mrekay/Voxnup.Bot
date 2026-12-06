'use strict';
/**
 * discord.js uyumluluk testleri için sahte sunucu: FakeVoxnup'a gerçek sunucunun discord katmanının
 * dayandığı davranışları ekler (düzenleme → message_edited, kanal anahtarlı member_perms,
 * zaman aşımı olayları, mesaj silme, tepki güncellemesi, kanal/oda bilgisi).
 */
const { FakeVoxnup, BOT_KEY, API_KEY, TOKEN } = require('./fake-server');

class DiscordFake extends FakeVoxnup {
    constructor() {
        super();
        /** channel_key → user_key → { is_owner, is_admin, is_member, perms[] } */
        this.perms = {};
        /** msg_send'e hata zarfıyla yanıt verilecek odalar */
        this.failRooms = new Set();
        this.messages = new Map();
        this.commands = {}; // channel_key ('' = genel) → kayıtlı komutlar
        this.reactions = new Map(); // message_key → [{ emoji, emoji_char, users: [] }]
    }

    setPerms(channelKey, userKey, p) {
        (this.perms[channelKey] = this.perms[channelKey] || {})[userKey] = Object.assign({ is_owner: 0, is_admin: 0, is_member: 1, perms: [] }, p);
    }

    _onFrame(ws, raw) {
        if (!raw.startsWith('__act:')) return;
        const { action, data } = JSON.parse(raw.slice(6));
        if (action === 'hello') { super._onFrame(ws, raw); return; }
        const send = (obj) => ws.send(JSON.stringify(obj));
        const OWN = ['msg_send', 'app_commands_set', 'app_commands_get', 'get_member_perms', 'timeout_user', 'remove_timeout', 'msg_delete', 'addEmoji'];
        if (!this.autoReply || !OWN.includes(action)) { super._onFrame(ws, raw); return; }
        const entry = { action, data, at: Date.now(), seq: this.actions.length };
        this.actions.push(entry);
        if (process.env.FAKE_DEBUG) console.log('ACT', action, JSON.stringify(data));
        this.emit('action', entry);
        if (action === 'msg_send') {
            if (this.failRooms.has(data.room_id)) {
                send({ status: 'error', action: 'msg_send', message: 'Bu odada mesaj gönderme yetkin yok.' });
                return;
            }
            const editing = !!data.message_key;
            const key = editing ? data.message_key : 'm' + (++this.messageSeq);
            const prev = this.messages.get(key) || {};
            const msg = Object.assign({}, prev, {
                room_id: data.room_id, channel_key: prev.channel_key || (data.room_id.startsWith('dm') ? '' : 'g1'), sender_id: BOT_KEY,
                sender_name: 'Zar', sender_username: 'zarbot', message_text: data.message, message_key: key, is_channel: data.room_id.startsWith('dm') ? 0 : 1,
            });
            this.messages.set(key, msg);
            send({ operation: editing ? 'message_edited' : 'new_message', data: Object.assign({}, msg, { temp_id: data.data && data.data.temp_id }) });
            return;
        }
        switch (action) {
            case 'app_commands_set': {
                const ck = data.channel_key || '';
                const list = data.commands.map((c) => Object.assign({ id: 'cmd-' + (ck || 'g') + '-' + c.name }, c));
                this.commands[ck] = list;
                send({ operation: 'app_commands', data: { channel_key: ck, changed: true, added: list.length, commands: list } });
                break;
            }
            case 'app_commands_get': {
                const ck = data.channel_key || '';
                send({ operation: 'app_commands', data: { channel_key: ck, commands: this.commands[ck] || [] } });
                break;
            }
            case 'get_member_perms': {
                const ck = data.channel_key || 'g1';
                const p = (this.perms[ck] && this.perms[ck][data.user_id]) || { is_owner: 0, is_admin: 0, is_member: 1, perms: [] };
                if (p.error) { send({ status: 'error', action: 'get_member_perms', message: p.error }); break; }
                send({ operation: 'member_perms', data: Object.assign({ room_id: data.room_id || '', channel_key: ck, user_id: data.user_id, rank: 1 }, p) });
                break;
            }
            case 'timeout_user':
                send({ operation: 'member_timed_out', data: { channel_key: data.channel_key, user_id: data.user_id, moderator_id: BOT_KEY, seconds: data.seconds, reason: data.reason } });
                break;
            case 'remove_timeout':
                send({ operation: 'member_timeout_removed', data: { channel_key: data.channel_key, user_id: data.user_id } });
                break;
            case 'msg_delete':
                this.broadcast({ operation: 'delete_message', data: { sender_id: BOT_KEY, room_id: 'r1', message_id: data.message_id, message_db_id: 1 } });
                break;
            case 'addEmoji': {
                const list = this.reactions.get(data.message_id) || [];
                let row = list.find((r) => r.emoji === data.emoji_id);
                if (!row) { row = { emoji: data.emoji_id, emoji_char: data.emoji_id === 'e1' ? '👍' : '?', users: [] }; list.push(row); }
                if (row.users.includes(BOT_KEY)) row.users = row.users.filter((u) => u !== BOT_KEY); else row.users.push(BOT_KEY);
                this.reactions.set(data.message_id, list);
                this.pushReactions(data.message_id, data.room_id);
                break;
            }
            default: break;
        }
    }

    /** update_message (tepki listesi) yayınlar. */
    pushReactions(messageKey, roomKey) {
        const rows = (this.reactions.get(messageKey) || []).filter((r) => r.users.length).map((r) => ({
            emoji: r.emoji, emoji_char: r.emoji_char, channel_media_key: '', is_custom: 0, reaction_count: r.users.length, reaction_user_keys: r.users.join(','),
        }));
        this.broadcast({ operation: 'update_message', data: { room_id: roomKey, message_id: messageKey, reactions: JSON.stringify({ reactions: rows }) } });
    }

    /** Kullanıcı tepkisi (sunucudaki tabloya da işler). */
    userReact(messageKey, roomKey, userKey, emoji, emojiChar) {
        const list = this.reactions.get(messageKey) || [];
        let row = list.find((r) => r.emoji === emoji);
        if (!row) { row = { emoji, emoji_char: emojiChar, users: [] }; list.push(row); }
        if (row.users.includes(userKey)) row.users = row.users.filter((u) => u !== userKey); else row.users.push(userKey);
        this.reactions.set(messageKey, list);
        this.pushReactions(messageKey, roomKey);
    }
}

let seq = 0;
/** Kanal mesajı olayı (g1 kanalı, r1 odası, Ayşe). */
function userMessage(text, extra) {
    return {
        operation: 'new_message',
        data: Object.assign({
            room_id: 'r1', channel_key: 'g1', sender_id: 'u1', sender_name: 'Ayşe', sender_username: 'ayse',
            message_text: text, message_key: 'k' + (++seq), is_channel: 1, mentions: [], mention_users: [], mention_roles: [],
        }, extra || {}),
    };
}

/** Slash etkileşimi olayı. */
function interaction(name, options, extra) {
    return {
        operation: 'interaction_create',
        data: Object.assign({
            interaction_id: 'i' + (++seq), token: 't' + seq, type: 2,
            command: { id: 'cmd-' + name, name, channel_key: 'g1' }, options: options || [],
            resolved: {}, user: { id: 'u1', uid: 'u1', nickname: 'Ayşe', username: 'ayse', is_bot: 0 },
            room_id: 'r1', channel_key: 'g1', is_thread: 0, created_at: Date.now(), expires_in: 900,
        }, extra || {}),
    };
}

module.exports = { DiscordFake, userMessage, interaction, BOT_KEY, API_KEY, TOKEN };
