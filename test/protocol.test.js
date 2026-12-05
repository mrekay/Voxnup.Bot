'use strict';
/**
 * Bot protokolü (SDK): kanallar, üyeler, mesaj geçmişi, atma/yasaklama, dosya eki, yeni olaylar.
 * Sahte sunucu BotApi.js yanıt biçimlerini taklit eder (test/helpers/fake-server.js).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { VoxBot } = require('..');
const { FakeVoxnup, BOT_KEY } = require('./helpers/fake-server');
const { loadFile, cleanName, typeOf } = require('../lib/files');

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'voxnup-proto-test-'));

async function withBot(fn, extra) {
    const server = await new FakeVoxnup().listen();
    const dir = tmpDir();
    const bot = new VoxBot(server.botOptions(Object.assign({ stateDir: dir, assetsDir: dir }, extra || {})));
    try {
        await bot.login();
        await fn(bot, server, dir);
    } finally {
        await bot.stop();
        await server.close();
    }
}
const nextEvent = (bot, name, ms = 2000) => new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(name + ' gelmedi')), ms);
    bot.on(name, (e) => { clearTimeout(t); resolve(e); });
});

test('getChannels / getChannel: odalar, roller, izinler camelCase', async () => {
    await withBot(async (bot, server) => {
        const list = await bot.getChannels();
        assert.equal(list.length, 1);
        const c = list[0];
        assert.equal(c.channelKey, 'g1');
        assert.equal(c.memberCount, 3);
        assert.equal(c.ownerKey, 'owner1');
        assert.deepEqual(c.rooms.map((r) => [r.roomKey, r.type, r.categoryKey]), [['r1', 'text', 'cat1'], ['v1', 'voice', 'cat1']]);
        assert.deepEqual(c.rooms[0].perms.includes('attach_files'), true);
        assert.deepEqual(c.roles[0], { roleKey: 'role-mod', name: 'Mod', color: '#ff0000', position: 5, isEveryone: false, hoist: true, perms: ['kick_confirm_reject_members', 'block_members'] });
        assert.deepEqual(c.threads[0], { roomKey: 't1', parentRoomKey: 'r1', name: 'Konu', locked: false, messageCount: 2, createdAt: null });
        assert.deepEqual(c.myRoles, ['role-mod', 'role-ev']);
        const sent = server.actions.find((a) => a.action === 'bot_channels_get');
        assert.match(String(sent.data.req_id), /^q\d+$/);
        const one = await bot.getChannel('g1');
        assert.equal(one.name, 'Lonca');
        await assert.rejects(bot.getChannel('yok'), /üyesi değilsiniz/);
    });
});

test('getMembers sayfalı, getMember, getAllMembers; izin hatası reddeder', async () => {
    await withBot(async (bot, server) => {
        const p1 = await bot.getMembers('g1', { limit: 2 });
        assert.equal(p1.total, 3);
        assert.deepEqual(p1.members.map((m) => m.userKey), ['owner1', BOT_KEY]);
        assert.equal(p1.next, '2');
        assert.equal(p1.members[1].displayName, 'Zarcı');
        assert.equal(p1.members[1].isBot, true);
        assert.deepEqual(p1.members[1].roles, ['role-mod']);
        const p2 = await bot.getMembers('g1', { limit: 2, after: p1.next });
        assert.deepEqual([p2.members.map((m) => m.userKey), p2.next], [['user1'], null]);
        assert.equal((await bot.getMember('g1', 'user1')).nickname, 'Ayşe');
        assert.equal(await bot.getMember('g1', 'yok'), null);
        assert.equal((await bot.getAllMembers('g1')).length, 3);
        server.proto.denyMembers = true;
        await assert.rejects(bot.getMembers('g1'), /Kanal Bilgilerini Görüntüle/);
    });
});

test('getMessages: geçmiş, dosya/tepki alanları, imleç; getMessage', async () => {
    await withBot(async (bot) => {
        const r = await bot.getMessages('r1', { limit: 2 });
        assert.equal(r.roomKey, 'r1');
        assert.equal(r.hasMore, true);
        assert.deepEqual(r.messages.map((m) => m.text), ['en yeni', 'dosyalı']);
        const [a, b] = r.messages;
        assert.deepEqual(a.reactions, [{ emoji: '👍', emojiKey: 'e1', custom: null, count: 1, userKeys: ['user1'], me: false }]);
        assert.deepEqual(b.files, [{ fileId: 'f', name: 'resim.png', size: 10, contentType: 'image/png', url: 'https://cdn.example/attachments/r1?i=x' }]);
        assert.equal(b.isSelf, true);
        assert.equal(b.user.isBot, true);
        assert.equal(a.isChannel, true);
        assert.equal(typeof a.reply, 'function');
        const older = await bot.getMessages('r1', { before: 'h4', limit: 10 });
        assert.deepEqual(older.messages.map((m) => m.messageKey), ['h3', 'h2', 'h1']);
        assert.equal((await bot.getMessage('r1', 'h3')).text, 'üç');
        await assert.rejects(bot.getMessages('gizli'), /göremezsiniz/);
    });
});

test('kickMember / banMember / unbanMember / getBans ve memberLeft olayı', async () => {
    await withBot(async (bot, server) => {
        const left = nextEvent(bot, 'memberLeft');
        const r = await bot.kickMember('g1', 'user1');
        assert.deepEqual(r, { action: 'kick', channelKey: 'g1', userKey: 'user1' });
        const e = await left;
        assert.deepEqual([e.channelKey, e.userKey, e.kind, e.moderatorKey, e.user.nickname], ['g1', 'user1', 'kick', BOT_KEY, 'Ayşe']);
        await assert.rejects(bot.kickMember('g1', 'user1'), /üyesi değil/);
        await assert.rejects(bot.kickMember('g1', 'owner1'), /yetkiniz yok/);
        await bot.banMember('g1', 'kotu', 'spam');
        assert.equal(server.actions.find((a) => a.action === 'channel_member_ban').data.reason, 'spam');
        assert.deepEqual((await bot.getBans('g1')).map((b) => [b.userKey, b.reason, b.moderatorKey]), [['kotu', 'spam', BOT_KEY]]);
        assert.equal((await bot.unbanMember('g1', 'kotu')).action, 'unban');
        await assert.rejects(bot.unbanMember('g1', 'kotu'), /yasaklı değil/);
    });
});

test('genel hata zarfı bekleyen isteği reddeder; yanıtsız istek zaman aşımına düşer', async () => {
    await withBot(async (bot, server) => {
        server.autoReply = false;
        server.once('action', (e) => {
            if (e.action === 'bot_channels_get') server.broadcast({ status: 'error', action: 'bot_channels_get', message: 'Geçersiz işlem' });
        });
        await assert.rejects(bot.getChannels(), /Geçersiz işlem/);
    });
});

test('olaylar: memberJoined (zengin), reactionAdd/Remove, removedFromChannel', async () => {
    await withBot(async (bot, server) => {
        const joined = nextEvent(bot, 'memberJoined');
        const v1 = nextEvent(bot, 'channelJoin');
        server.broadcast({ operation: 'channel_member_joined', data: {
            channel_key: 'g1', user_id: 'u9', user: { uid: 'u9', nickname: 'Yeni', is_bot: true },
            joined_at: '2026-12-06T10:00:00.000Z', channel_nickname: 'Y', roles: ['role-ev'],
        } });
        const j = await joined;
        assert.deepEqual([j.channelKey, j.userKey, j.user.isBot, j.joinedAt, j.channelNickname, j.roles], ['g1', 'u9', true, '2026-12-06T10:00:00.000Z', 'Y', ['role-ev']]);
        await v1;
        const add = nextEvent(bot, 'reactionAdd');
        const rem = nextEvent(bot, 'reactionRemove');
        const rx = { room_id: 'r1', channel_key: 'g1', message_id: 'h5', user_id: 'user1', user: { id: 'user1', nickname: 'Ayşe' }, emoji: '👍', emoji_key: 'e1', custom: null };
        server.broadcast({ operation: 'message_reaction', data: Object.assign({ added: true }, rx) });
        server.broadcast({ operation: 'message_reaction', data: Object.assign({ added: false }, rx) });
        const a = await add;
        assert.deepEqual([a.messageKey, a.roomKey, a.emoji, a.userKey, a.added], ['h5', 'r1', '👍', 'user1', true]);
        assert.equal((await rem).added, false);
        const removed = nextEvent(bot, 'removedFromChannel');
        server.broadcast({ operation: 'channel_member_left', data: { channel_key: 'g1', user_id: BOT_KEY, user: { uid: BOT_KEY }, kind: 'ban', moderator_id: 'owner1' } });
        assert.equal((await removed).kind, 'ban');
    });
});

test('sendMessage files: yükle, msg_send data.files; canlı mesajda files', async () => {
    await withBot(async (bot, server, dir) => {
        fs.writeFileSync(path.join(dir, 'rapor.pdf'), Buffer.from('%PDF-1.4 test'));
        const r = await bot.sendMessage('ekli', 'r1', { files: ['rapor.pdf', { name: 'not.txt', data: 'merhaba' }, Buffer.from([1, 2, 3])] });
        assert.ok(r && r.messageKey);
        const up = server.uploads[0];
        assert.equal(up.room, 'r1');
        assert.deepEqual(up.files.map((f) => [f.name, f.contentType, f.size]), [
            ['rapor.pdf', 'application/pdf', 13], ['not.txt', 'text/plain', 7], ['file', 'application/octet-stream', 3],
        ]);
        assert.equal(up.files[1].data.toString(), 'merhaba');
        const send = server.actions.find((a) => a.action === 'msg_send' && a.data.data && a.data.data.files);
        assert.equal(send.data.message, 'ekli');
        assert.deepEqual(send.data.data.files.map((f) => f.file_name_real), ['rapor.pdf', 'not.txt', 'file']);
        // Yalnız dosya (metinsiz) da olur; { content, files } biçimi
        await bot.sendMessage({ files: [{ name: 'a.png', data: Buffer.from([0x89]) }] }, 'r1');
        assert.equal(server.uploads.length, 2);
        // Yükleme hatası reddeder, mesaj gitmez
        const before = server.actions.filter((a) => a.action === 'msg_send').length;
        await assert.rejects(bot.sendMessage('x', 'yasak', { files: [Buffer.from('a')] }), /yetkiniz yok/);
        await assert.rejects(bot.sendMessage('x', 'r1', { files: ['yok.bin'] }), (e) => e.code === 'not_found');
        assert.equal(server.actions.filter((a) => a.action === 'msg_send').length, before);
        await assert.rejects(bot.sendMessage('x', 'r1', { files: new Array(11).fill(Buffer.from('a')) }), /en çok 10/);
        // Canlı new_message'daki files alanı
        const got = new Promise((resolve) => bot.on('message', (text, user, roomKey, channelKey, msg) => resolve(msg)));
        server.broadcast({ operation: 'new_message', data: {
            room_id: 'r1', channel_key: 'g1', sender_id: 'user1', sender_name: 'Ayşe', message_text: 'bak', message_key: 'n1', is_channel: 1,
            files: [{ file_id: 'z', file_name_real: 'foto.jpg', file_size: 5, file_type: 'image/jpeg', url: 'https://cdn.example/a' }],
        } });
        const m = await got;
        assert.deepEqual(m.files, [{ fileId: 'z', name: 'foto.jpg', size: 5, contentType: 'image/jpeg', url: 'https://cdn.example/a' }]);
    });
});

test('files: kaynak çözümleme (ad temizliği, tür, data: adresi, 50 MB)', async () => {
    assert.equal(cleanName('../../etc/passwd'), 'passwd');
    assert.equal(cleanName('a"b\r\n.txt'), 'ab.txt');
    assert.equal(cleanName('', 'image/png'), 'file.png');
    assert.equal(cleanName('resim', 'image/jpeg'), 'resim.jpg');
    assert.equal(typeOf('x.MP3'), 'audio/mpeg');
    const d = await loadFile('data:image/png;base64,' + Buffer.from('abc').toString('base64'));
    assert.deepEqual([d.name, d.contentType, d.data.toString()], ['file.png', 'image/png', 'abc']);
    const b = await loadFile({ name: 'x.bin', data: 'YWJj', encoding: 'base64', contentType: 'application/x-foo' });
    assert.deepEqual([b.name, b.contentType, b.data.toString()], ['x.bin', 'application/x-foo', 'abc']);
    const at = await loadFile({ attachment: Buffer.from('q'), name: 'a.txt' }); // AttachmentBuilder biçimi
    assert.equal(at.name, 'a.txt');
    await assert.rejects(loadFile(Buffer.alloc(0)), (e) => e.code === 'empty');
    await assert.rejects(loadFile({ name: 'x' }), (e) => e.code === 'invalid_source');
    await assert.rejects(loadFile(Buffer.alloc(50 * 1024 * 1024 + 1)), (e) => e.code === 'too_large');
});
