'use strict';
/**
 * Bot API v1: el sıkışma, istek/yanıt zarfı, bileşenler, modal, alt komutlar, otomatik tamamlama,
 * bağlam menüsü, hız sınırında yeniden deneme, resume, ek kimliği, P1 yönetim işlemleri ve v0'a düşüş.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { VoxBot, VoxApiError, ButtonBuilder, ActionRowBuilder, ModalBuilder, TextInputBuilder, ButtonStyle, TextInputStyle, StringSelectMenuBuilder } = require('..');
const { FakeV1, BOT_KEY, message } = require('./helpers/fake-v1');

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'voxnup-v1-test-'));
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

async function withBot(fn, opts) {
    const o = opts || {};
    const server = await new FakeV1().listen();
    if (o.setup) o.setup(server);
    const dir = tmpDir();
    const bot = new VoxBot(server.botOptions(Object.assign({ stateDir: dir, assetsDir: dir }, o.bot || {})));
    if (o.before) o.before(bot);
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
    bot.on(name, (...a) => { clearTimeout(t); resolve(a.length > 1 ? a : a[0]); });
});
const interaction = (o) => Object.assign({
    id: 'i1', token: 'tok-0123456789abcdef', channel_id: 'g1', room_id: 'r1',
    user: { id: 'u1', username: 'ali', nickname: 'Ali', avatar_url: null, is_bot: false, webhook_id: null },
    member: null, locale: 'tr', created_at: '2026-12-01T10:00:00.000Z', ack_expires_at: '2026-12-01T10:00:03.000Z', expires_at: '2026-12-01T10:15:00.000Z',
}, o);

test('hello {bot_api:1}: req_id zarfta, intents ve kütüphane; protocol 1, ready bir kez', async () => {
    let readies = 0;
    await withBot(async (bot, server) => {
        const hello = server.requests.find((r) => r.action === 'hello');
        assert.equal(hello.data.bot_api, 1);
        assert.ok(hello.data.intents.includes('interactions'));
        assert.equal(hello.data.library.name, '@voxnup/bot');
        assert.match(hello.reqId, /^h\d+$/);
        assert.equal(hello.data.req_id, undefined, 'req_id veride değil zarfta');
        assert.equal(bot.apiVersion, 1);
        assert.equal(bot.apiInfo.sessionId, 'sess1');
        assert.ok(bot.hasFeature('modals'));
        await delay(50);
        assert.equal(readies, 1);
    }, { before: (bot) => bot.on('ready', () => readies++) });
});

test('sendMessage + bileşenler (kurucular ve düz nesne): message.create, nonce, satırlar', async () => {
    await withBot(async (bot, server) => {
        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('oy:evet').setLabel('Evet').setStyle(ButtonStyle.Success),
            new ButtonBuilder().setLabel('Site').setURL('https://voxnup.com'));
        const sent = await bot.sendMessage({ content: 'Oy ver', components: [row] }, 'r1');
        assert.equal(sent.messageKey, 'm101');
        const req = server.requests.find((r) => r.action === 'message.create');
        assert.equal(req.data.content, 'Oy ver');
        assert.match(req.data.nonce, /^vx/);
        assert.deepEqual(req.data.components, [{ type: 'action_row', components: [
            { type: 'button', style: 'success', custom_id: 'oy:evet', label: 'Evet' },
            { type: 'button', style: 'link', label: 'Site', url: 'https://voxnup.com' },
        ] }]);
        // Satırsız düz bileşenler kendiliğinden satıra konur; seçim menüsü kendi satırında.
        await bot.sendMessage({ content: 'x', components: [{ type: 'button', style: 'primary', label: 'A', custom_id: 'a' },
            new StringSelectMenuBuilder().setCustomId('s').addOptions({ label: 'Bir', value: '1' })] }, 'r1');
        const req2 = server.requests.filter((r) => r.action === 'message.create')[1];
        assert.equal(req2.data.components.length, 2);
        assert.equal(req2.data.components[1].components[0].type, 'string_select');
        // msg_send gönderilmez (v1 bağlantısında v0 adı yasak).
        assert.ok(!server.actions.some((a) => a.action === 'msg_send'));
    });
});

test('v1 olayları: message.created → onMessage (bileşenler, tepki), reaction, member.updated', async () => {
    await withBot(async (bot, server) => {
        const got = nextEvent(bot, 'message');
        server.event('message.created', { message: message({ id: 'm9', content: 'merhaba', components: [{ type: 'action_row', components: [{ type: 'button', style: 'primary', label: 'A', custom_id: 'a' }] }] }) });
        const msg = (await got)[4];
        assert.equal(msg.text, 'merhaba');
        assert.equal(msg.messageKey, 'm9');
        assert.equal(msg.channelKey, 'g1');
        assert.equal(msg.user.userKey, 'u1');
        assert.equal(msg.components[0].components[0].custom_id, 'a');
        await msg.react('👍');
        const r = await server.waitOp('reaction.add');
        assert.deepEqual(r.emoji, { name: '👍' });
        const upd = nextEvent(bot, 'memberUpdated');
        server.event('member.updated', { member: { user: { id: 'u1', username: 'ali', nickname: 'Ali', avatar_url: null, is_bot: false, webhook_id: null }, channel_id: 'g1', nickname: 'A', display_name: 'A', roles: [], joined_at: null, is_owner: false, timeout_until: null } });
        const m = (await upd)[0];
        assert.equal(m.channelNickname, 'A');
    });
});

test('düğme: component(match) yönlendirir; update ve showModal → modal gönderimi fields', async () => {
    await withBot(async (bot, server) => {
        bot.component('oy', async (ctx) => {
            assert.equal(ctx.customId, 'oy:evet');
            await ctx.update({ content: 'Oy alındı', components: [] });
        });
        bot.component(/^form/, (ctx) => ctx.showModal(new ModalBuilder().setCustomId('anket').setTitle('Anket')
            .addComponents(new TextInputBuilder().setCustomId('fikir').setLabel('Fikrin').setStyle(TextInputStyle.Paragraph))));
        bot.modal('anket', (ctx) => ctx.reply('Teşekkürler: ' + ctx.field('fikir'), { ephemeral: true }));

        const since = server.mark();
        server.event('interaction.created', { interaction: interaction({ id: 'i1', type: 'component', component: { custom_id: 'oy:evet', type: 'button', message_id: 'm5' }, message: message({ id: 'm5' }) }) });
        const up = await server.waitOp('interaction.respond', (d) => d.interaction_id === 'i1', 3000, since);
        assert.equal(up.type, 'update');
        assert.equal(up.token, 'tok-0123456789abcdef');
        assert.deepEqual(up.data, { content: 'Oy alındı', components: [] });

        server.event('interaction.created', { interaction: interaction({ id: 'i2', type: 'component', component: { custom_id: 'form-ac', type: 'button', message_id: 'm5' } }) });
        const modal = await server.waitOp('interaction.respond', (d) => d.interaction_id === 'i2');
        assert.equal(modal.type, 'modal');
        assert.equal(modal.data.custom_id, 'anket');
        assert.deepEqual(modal.data.components, [{ type: 'action_row', components: [{ type: 'text_input', style: 'paragraph', custom_id: 'fikir', label: 'Fikrin' }] }]);

        server.event('interaction.created', { interaction: interaction({ id: 'i3', type: 'modal_submit', modal: { custom_id: 'anket', fields: { fikir: 'güzel' } } }) });
        const rep = await server.waitOp('interaction.respond', (d) => d.interaction_id === 'i3');
        assert.equal(rep.type, 'reply');
        assert.equal(rep.data.content, 'Teşekkürler: güzel');
        assert.equal(rep.data.ephemeral, true);
    });
});

test('eşleşmeyen bileşen onComponent / on("component")a düşer; işleyici yoksa 2 sn sonra deferUpdate', async () => {
    await withBot(async (bot, server) => {
        const seen = nextEvent(bot, 'component');
        server.event('interaction.created', { interaction: interaction({ id: 'i7', type: 'component', component: { custom_id: 'x', type: 'string_select', values: ['1', '2'], message_id: 'm5' } }) });
        const ctx = await seen;
        assert.deepEqual(ctx.values, ['1', '2']);
        const d = await server.waitOp('interaction.respond', (x) => x.interaction_id === 'i7', 4000);
        assert.equal(d.type, 'defer_update');
    });
});

test('varlık menüleri (user/role/room/mentionable_select) satırda tek; seçim selectedUsers/Roles/Rooms; mentionable ve attachment seçenekleri', async () => {
    await withBot(async (bot, server) => {
        const { UserSelectMenuBuilder, RoomSelectMenuBuilder } = require('../lib');
        await bot.sendMessage({ content: 'Seç', components: [
            new UserSelectMenuBuilder().setCustomId('kim').setMaxValues(2).addDefaultUsers('u1'),
            new RoomSelectMenuBuilder().setCustomId('oda').setRoomTypes('text', 'voice'),
        ] }, 'r1');
        const req = server.requests.filter((r) => r.action === 'message.create').pop();
        assert.deepEqual(req.data.components, [
            { type: 'action_row', components: [{ type: 'user_select', custom_id: 'kim', max_values: 2, default_values: [{ id: 'u1', type: 'user' }] }] },
            { type: 'action_row', components: [{ type: 'room_select', custom_id: 'oda', room_types: ['text', 'voice'] }] },
        ]);
        const seen = nextEvent(bot, 'component');
        server.event('interaction.created', { interaction: interaction({ id: 'i8', type: 'component', component: { custom_id: 'kim', type: 'user_select', values: ['u2', 'role-x'], message_id: 'm5',
            resolved: { users: { u2: { id: 'u2', username: 'ayse', nickname: 'Ayşe', avatar_url: null, is_bot: false, webhook_id: null } }, roles: { 'role-x': { id: 'role-x', name: 'X', color: '', position: 1, permissions: [], hoist: false, is_everyone: false } } } } }) });
        const ctx = await seen;
        assert.deepEqual(ctx.values, ['u2', 'role-x']);
        assert.equal(ctx.selectedUsers[0].username, 'ayse');
        assert.equal(ctx.selectedRoles[0].name, 'X');

        server.event('interaction.created', { interaction: interaction({ id: 'i9', type: 'command', command: { id: 'c1', name: 'dosya', type: 'chat', options: [
            { name: 'kim', type: 'mentionable', value: 'role-x' }, { name: 'ek', type: 'attachment', value: 'f1' }],
            resolved: { roles: { 'role-x': { id: 'role-x', name: 'X' } }, attachments: { f1: { id: 'f1', filename: 'a.png', size: 3, content_type: 'image/png', url: 'https://cdn/a.png' } } } } }) });
        const rep = await server.waitOp('interaction.respond', (d) => d.interaction_id === 'i9');
        assert.equal(rep.data.content, 'X a.png');
    }, {
        before: (bot) => {
            bot.command('dosya', { description: 'Dosya', options: [{ name: 'kim', type: 'mentionable', description: 'Kim' }, { name: 'ek', type: 'attachment', description: 'Ek' }] },
                (ctx) => ctx.reply(ctx.get('kim').name + ' ' + ctx.get('ek').filename));
        },
    });
});

test('alt komutlar: tanım iç içe command.set; çağrıda ctx.subcommandGroup / subcommand / options', async () => {
    await withBot(async (bot, server) => {
        const reg = await server.waitOp('command.set');
        assert.equal(reg.channel_id, null);
        const ayar = reg.commands.find((c) => c.name === 'ayar');
        assert.equal(ayar.options[0].type, 'subcommand_group');
        assert.equal(ayar.options[0].options[0].options[0].min_value, 1);
        assert.deepEqual(ayar.name_localizations, { en: 'settings' });
        assert.deepEqual(ayar.required_perms, ['manage_channel']);
        const menu = reg.commands.find((c) => c.type === 'user');
        assert.deepEqual(menu, { name: 'Profili Gör', description: '', type: 'user', options: [], required_perms: [] });

        server.event('interaction.created', { interaction: interaction({ id: 'i4', type: 'command', command: { id: 'c0', name: 'ayar', type: 'chat', resolved: {}, options: [
            { name: 'kanal', type: 'subcommand_group', options: [{ name: 'yavas', type: 'subcommand', options: [{ name: 'sn', type: 'integer', value: 30 }] }] }] } }) });
        const rep = await server.waitOp('interaction.respond', (d) => d.interaction_id === 'i4');
        assert.equal(rep.data.content, 'kanal/yavas 30');
    }, {
        before: (bot) => {
            bot.command('ayar', {
                description: 'Ayarlar', nameLocalizations: { en: 'settings' }, requiredPerm: 'manage_channel',
                options: [{ name: 'kanal', type: 'subcommand_group', description: 'Kanal', options: [
                    { name: 'yavas', type: 'subcommand', description: 'Yavaş mod', options: [{ name: 'sn', type: 'integer', description: 'Saniye', min: 1, required: true }] }] }],
            }, (ctx) => ctx.reply(ctx.subcommandGroup + '/' + ctx.subcommand + ' ' + ctx.options.sn));
            bot.contextMenu('user', 'Profili Gör', (ctx) => ctx.reply('Hedef: ' + ctx.targetUser.username));
        },
    });
});

test('bağlam menüsü: target_id ve resolved; otomatik tamamlama seçenek fonksiyonundan', async () => {
    await withBot(async (bot, server) => {
        server.event('interaction.created', { interaction: interaction({ id: 'i5', type: 'command', command: { id: 'c1', name: 'Profili Gör', type: 'user', target_id: 'u2', options: [],
            resolved: { users: { u2: { id: 'u2', username: 'veli', nickname: 'Veli', avatar_url: null, is_bot: false, webhook_id: null } } } } }) });
        const rep = await server.waitOp('interaction.respond', (d) => d.interaction_id === 'i5');
        assert.equal(rep.data.content, 'Hedef: veli');

        server.event('interaction.created', { interaction: interaction({ id: 'i6', type: 'autocomplete', command: { id: 'c0', name: 'hava', type: 'chat', resolved: {}, options: [{ name: 'sehir', type: 'string', value: 'iz', focused: true }] } }) });
        const ac = await server.waitOp('interaction.respond', (d) => d.interaction_id === 'i6');
        assert.equal(ac.type, 'autocomplete');
        assert.deepEqual(ac.data.choices, [{ name: 'İzmir', value: 'izm' }]);
        const reg = await server.waitOp('command.set');
        assert.equal(reg.commands.find((c) => c.name === 'hava').options[0].autocomplete, true);
    }, {
        before: (bot) => {
            bot.contextMenu('user', 'Profili Gör', (ctx) => ctx.reply('Hedef: ' + ctx.targetUser.username));
            const cities = [{ name: 'İstanbul', value: 'ist' }, { name: 'İzmir', value: 'izm' }];
            bot.command('hava', { description: 'Hava', options: [{ name: 'sehir', description: 'Şehir', autocomplete: (ctx) => cities.filter((c) => c.value.startsWith(ctx.focused.value) && c.value !== 'ist') }] },
                (ctx) => ctx.reply('ok'));
        },
    });
});

test('rate_limited: retry_after_ms kadar bekleyip yeniden dener; kalıcı hata VoxApiError', async () => {
    await withBot(async (bot, server) => {
        let n = 0;
        server.ops['member.role_add'] = () => (++n < 2 ? { error: { code: 'rate_limited', message: 'yavaş', retry_after_ms: 40, details: { bucket: 'moderation' } } } : { changed: true });
        const r = await bot.addRole('g1', 'u1', 'role-mod');
        assert.equal(r.changed, true);
        assert.equal(n, 2);
        server.ops['member.role_remove'] = () => ({ error: { code: 'hierarchy', message: 'Rol botun üstünde.', details: { role_id: 'role-mod' } } });
        await assert.rejects(bot.removeRole('g1', 'u1', 'role-mod'), (e) => e instanceof VoxApiError && e.code === 'hierarchy' && e.details.role_id === 'role-mod');
        await assert.rejects(bot.request('dev.eval', {}), (e) => e instanceof VoxApiError && e.code === 'unavailable');
    });
});

test('ek: v1 bağlantısında POST /api/v1/attachments, message.create.attachments[].id', async () => {
    await withBot(async (bot, server, dir) => {
        fs.writeFileSync(path.join(dir, 'not.txt'), 'abc');
        await bot.sendMessage({ content: 'dosya', files: ['not.txt'] }, 'r1');
        assert.equal(server.attachmentUploads.length, 1);
        assert.equal(server.attachmentUploads[0].room, 'r1');
        const req = server.requests.find((r) => r.action === 'message.create');
        assert.deepEqual(req.data.attachments, [{ id: 'att0' }]);
    });
});

test('P1: rol, oda (izin kaydıyla), sabitleme, davet, webhook, denetim kaydı', async () => {
    await withBot(async (bot, server) => {
        const role = await bot.createRole('g1', { name: 'Yeni', color: '#00ff00', mentionable: true, permissions: ['send_messages'] });
        assert.equal(role.roleKey, 'role-new');
        assert.equal(server.requests.find((r) => r.action === 'role.create').data.color, 0x00ff00);
        server.ops['room.create'] = (d) => ({ room: { id: 'r9', channel_id: d.channel_id, category_id: d.category_id || null, parent_id: null, type: d.type, name: d.name, position: 3, permissions: [] } });
        const room = await bot.createRoom('g1', { name: 'duyuru', type: 'text', categoryKey: 'cat1', slowModeSeconds: 10,
            permissionOverwrites: [{ type: 'role', id: 'role-ev', deny: ['send_messages'] }] });
        assert.equal(room.roomKey, 'r9');
        const rc = server.requests.find((r) => r.action === 'room.create').data;
        assert.deepEqual(rc.permission_overwrites, [{ type: 'role', id: 'role-ev', deny: ['send_messages'] }]);
        assert.equal(rc.slow_mode_seconds, 10);
        await bot.setPermissionOverwrite({ categoryKey: 'cat1' }, { type: 'member', id: 'u1', allow: ['view_room'] }, 'test');
        assert.deepEqual(server.requests.find((r) => r.action === 'room.set_overwrite').data, { category_id: 'cat1', type: 'member', id: 'u1', allow: ['view_room'], reason: 'test' });
        await bot.pinMessage('r1', 'm1');
        server.ops['pin.list'] = () => ({ items: [{ message_id: 'm1', room_id: 'r1', pinned_by_id: BOT_KEY, pinned_at: null }], next_cursor: null });
        assert.equal((await bot.getPins('r1'))[0].messageKey, 'm1');
        server.ops['invite.create'] = (d) => ({ invite: { code: 'abc', url: 'https://voxnup.com/i/abc', channel_id: d.channel_id, room_id: null, creator_id: BOT_KEY, uses: 0, max_uses: d.max_uses, max_age_seconds: d.max_age_seconds, expires_at: null, created_at: null } });
        const inv = await bot.createInvite('g1', { maxAgeSeconds: 3600, maxUses: 5 });
        assert.equal(inv.url, 'https://voxnup.com/i/abc');
        server.ops['webhook.create'] = (d) => ({ webhook: { id: 'w1', channel_id: 'g1', room_id: d.room_id, name: d.name, avatar_url: '', creator_id: BOT_KEY, created_at: null, last_used_at: null, url: 'https://voxnup.com/api/webhooks/w1/tok' } });
        assert.match((await bot.createWebhook('r1', 'Kanca')).url, /webhooks/);
        server.ops['audit.list'] = () => ({ items: [{ type: 'member_kick', type_code: 3, user_id: BOT_KEY, target_user_id: 'u1', reason: 'r', data: {}, created_at: null }], next_cursor: 'n2' });
        const log = await bot.getAuditLog('g1', { type: 'member_kick' });
        assert.equal(log.entries[0].targetUserKey, 'u1');
        assert.equal(log.next, 'n2');
    });
});

test('P1 ek: deleteMessages, clearReactions, getReactionUsers, searchMembers, getEmojis', async () => {
    await withBot(async (bot, server) => {
        const U = { id: 'u2', username: 'ayse', nickname: 'Ayşe', avatar_url: null, is_bot: false, webhook_id: null };
        Object.assign(server.ops, {
            'message.delete_bulk': (d) => ({ changed: true, deleted_ids: d.message_ids.slice(0, 1) }),
            'reaction.list': () => ({ items: [U], next_cursor: null }),
            'member.search': (d) => ({ items: [{ user: U, channel_id: d.channel_id, nickname: null, display_name: 'Ayşe', roles: [], joined_at: null, is_owner: false, timeout_until: null }] }),
            'emoji.list': () => ({ items: [{ id: 'em1', name: 'kedi', type: 'emoji', url: 'u', animated: false, created_at: null }], next_cursor: null }),
        });
        assert.deepEqual(await bot.deleteMessages('r1', ['m1', 'm2'], 'temizlik'), ['m1']);
        assert.deepEqual(server.requests.find((r) => r.action === 'message.delete_bulk').data.reason, 'temizlik');
        await bot.clearReactions('m1');
        await bot.clearReactions('m1', '👍');
        const cl = server.requests.filter((r) => r.action === 'reaction.clear').map((r) => r.data.emoji);
        assert.deepEqual(cl, [undefined, { name: '👍' }]);
        const users = await bot.getReactionUsers('m1', '👍', { limit: 10 });
        assert.equal(users[0].username, 'ayse');
        const members = await bot.searchMembers('g1', 'ay');
        assert.equal(members[0].userKey || members[0].user.userKey, 'u2');
        assert.equal((await bot.getEmojis('g1'))[0].name, 'kedi');
    });
});

test('v1 olayları: message.deleted_bulk, reaction.cleared, presence.updated, automod.triggered, audit.created', async () => {
    await withBot(async (bot, server) => {
        const deletes = [];
        bot.on('messageDeleted', (x) => deletes.push(x));
        const bulk = nextEvent(bot, 'messagesDeleted');
        server.event('message.deleted_bulk', { message_ids: ['m1', 'm2'], room_id: 'r1', channel_id: 'g1' });
        assert.deepEqual(await bulk, { roomKey: 'r1', channelKey: 'g1', messageKeys: ['m1', 'm2'] });
        const cleared = nextEvent(bot, 'reactionsCleared');
        server.event('reaction.cleared', { message_id: 'm3', room_id: 'r1', channel_id: 'g1', emoji: null });
        assert.equal((await cleared).messageKey, 'm3');
        const pres = nextEvent(bot, 'presenceUpdate');
        server.event('presence.updated', { user_id: 'u2', status: 'idle', activity: { type: 'playing', text: 'Satranç' } });
        assert.deepEqual(await pres, { userKey: 'u2', status: 'idle', activity: { type: 'playing', text: 'Satranç' } });
        const am = nextEvent(bot, 'automodTrigger');
        server.event('automod.triggered', { channel_id: 'g1', room_id: 'r1', user_id: 'u2', rule: { id: 'k1', name: 'Küfür', type: 'keyword' }, matched: 'kötü',
            action: { blocked: true, timeout_seconds: 60, alert: false }, kind: 'message', content: 'çok kötü' });
        const x = await am;
        assert.equal(x.rule.name, 'Küfür');
        assert.deepEqual(x.action, { blocked: true, timeoutSeconds: 60, alert: false });
        const au = nextEvent(bot, 'auditLogEntry');
        server.event('audit.created', { channel_id: 'g1', entry: { type: 'member_kicked', type_code: 3, user_id: 'u1', target_user_id: 'u2', reason: 'kural', data: {}, created_at: '2026-12-06T10:00:00.000Z' } });
        const [entry, meta] = await au;
        assert.equal(entry.type, 'member_kicked');
        assert.equal(entry.targetUserKey, 'u2');
        assert.equal(meta.channelKey, 'g1');
        assert.equal(deletes.length, 2, 'toplu silme eski onMessageDeleted olayına mesaj başına düşer');
    }, { bot: { intents: ['messages', 'reactions', 'presence', 'moderation'] } });
});

test('resume: hello {resume} ile oturum sürer, kaçan olaylar özgün seq ile gelir; olmazsa yeni oturum', async () => {
    let readies = 0;
    const texts = [];
    await withBot(async (bot, server) => {
        server.event('message.created', { message: message({ id: 'm20', content: 'önce' }) });
        await delay(50);
        const recon = nextEvent(bot, 'reconnected', 3000);
        const since = server.mark();
        server.dropAll();
        server.event('message.created', { message: message({ id: 'm21', content: 'koptuğunda' }) }); // yalnız tampona
        await recon;
        const hello = await server.waitOp('hello', null, 3000, since);
        assert.equal(hello.resume.session_id, 'sess1');
        assert.equal(hello.resume.seq, 2); // ready (1) + 'önce' (2)
        await delay(50);
        assert.deepEqual(texts, ['önce', 'koptuğunda']);
        await bot.addRole('g1', 'u1', 'role-mod'); // yetenekler geri geldi (izin listesi)
        assert.equal(readies, 1);
        assert.equal(bot.apiInfo.sessionId, 'sess1');

        server.resumeMode = 'fail';
        const since2 = server.mark();
        server.dropAll();
        const h2 = await server.waitOp('hello', null, 3000, since2);
        assert.ok(h2.resume);
        await delay(100);
        assert.equal(bot.apiVersion, 1);
        assert.equal(bot.apiInfo.sessionId, 'sess2');
        await bot.addRole('g1', 'u1', 'role-mod');
    }, { before: (bot) => { bot.on('ready', () => readies++); bot.on('message', (t) => texts.push(t)); } });
});

test('hello karşılamadan (user_data) sonra gider: doğrulamadan önce gelen kareyi atan sunucuda ilk bağlantı ve resume v1', async () => {
    const texts = [];
    const started = Date.now();
    await withBot(async (bot, server) => {
        assert.equal(bot.apiVersion, 1);
        assert.ok(Date.now() - started < 2500, 'hello zaman aşımı beklenmedi');
        assert.equal(server.droppedBeforeAuth || 0, 0, 'hello doğrulamadan önce gitmedi');
        const recon = nextEvent(bot, 'reconnected', 4000);
        const since = server.mark();
        server.dropAll();
        server.event('message.created', { message: message({ id: 'm31', content: 'koptuğunda' }) });
        const info = await recon;
        assert.equal(info.protocol, 1);
        const hello = await server.waitOp('hello', null, 3000, since);
        assert.equal(hello.resume.session_id, 'sess1');
        await delay(50);
        assert.deepEqual(texts, ['koptuğunda']);
        assert.equal(bot.apiInfo.sessionId, 'sess1');
        assert.equal(server.droppedBeforeAuth || 0, 0);
    }, { setup: (s) => { s.authDelayMs = 120; }, before: (bot) => bot.on('message', (t) => texts.push(t)) });
});

test('v1 konuşmuş bot v0\'a düşmez: resume hello yanıtsız ya da hatalıysa resume\'suz yeni hello, v1 sürer', async () => {
    const recons = [];
    await withBot(async (bot, server) => {
        assert.equal(bot.apiVersion, 1);
        const v0Frames = () => server.actions.filter((a) => a.action !== 'hello' && a.action.indexOf('.') < 0);
        const before = v0Frames().length;

        // 1) Devam hello'su yanıtsız (canlı hatadaki gibi): süre dolunca yeni oturum.
        server.helloFilter = (d) => (d.resume ? 'ignore' : null);
        let since = server.mark();
        server.dropAll();
        let fresh = await server.waitOp('hello', (d) => !d.resume, 3000, since);
        assert.equal(fresh.resume, undefined);
        await delay(100);
        assert.equal(bot.apiVersion, 1);
        assert.equal(bot.apiInfo.sessionId, 'sess2');

        // 2) Devam hello'su hata dönerse de: yeni hello.
        server.helloFilter = (d) => (d.resume ? 'error' : null);
        since = server.mark();
        server.dropAll();
        fresh = await server.waitOp('hello', (d) => !d.resume, 3000, since);
        await delay(100);
        assert.equal(bot.apiVersion, 1);
        assert.equal(bot.apiInfo.sessionId, 'sess3');

        // 3) Sunucu bir süre hiç yanıt vermez: denemeler sürer, v0'a inilmez; yanıt gelince v1.
        server.helloFilter = () => 'ignore';
        since = server.mark();
        server.dropAll();
        await delay(700);
        const tries = server.requests.filter((r) => r.action === 'hello' && r.seq >= since).length;
        assert.ok(tries >= 2, 'hello yeniden denendi (' + tries + ')');
        server.helloFilter = null;
        await server.waitOp('hello', (d) => !d.resume, 3000, server.mark());
        await delay(100);
        assert.equal(bot.apiVersion, 1);
        assert.equal(bot.apiInfo.sessionId, 'sess4');

        assert.equal(v0Frames().length, before, 'v0 karesi (msg_send, app_commands_set…) gitmedi');
        assert.ok(recons.length >= 3 && recons.every((r) => r.protocol === 1), JSON.stringify(recons));
    }, { bot: { helloTimeoutMs: 150 }, before: (bot) => bot.on('reconnected', (i) => recons.push(i)) });
});

test('v0 düşüş: sunucu hello\'yu yok sayarsa süre dolunca v0 (msg_send), bileşen açık hatayla reddedilir', async () => {
    await withBot(async (bot, server) => {
        assert.equal(bot.apiVersion, 0);
        assert.equal(server.hellos, 1);
        await bot.sendMessage('selam', 'r1');
        assert.ok(server.actions.some((a) => a.action === 'msg_send'));
        await assert.rejects(bot.sendMessage({ content: 'x', components: [new ButtonBuilder().setCustomId('a').setLabel('A')] }, 'r1'),
            (e) => e instanceof VoxApiError && e.code === 'not_supported');
        await assert.rejects(bot.addRole('g1', 'u1', 'r'), /Bot API v1/);
    }, { setup: (s) => { s.v1 = false; s.helloMode = 'ignore'; }, bot: { helloTimeoutMs: 150 } });
});

test("protocol: 'v0' hello göndermez", async () => {
    await withBot(async (bot, server) => {
        assert.equal(bot.apiVersion, 0);
        assert.ok(!server.actions.some((a) => a.action === 'hello'));
    }, { bot: { protocol: 'v0' } });
});

test('eski yöntemler v1 işlemlerine eşlenir (oda anahtarından kanal bulunur)', async () => {
    await withBot(async (bot, server) => {
        const ops = () => server.requests.map((r) => r.action);
        server.ops['member.list'] = () => ({ items: [], next_cursor: null });
        server.ops['message.list'] = () => ({ items: [message({ id: 'm3' })], next_cursor: null });
        server.ops['channel.get'] = () => ({ channel: require('./helpers/fake-v1').channel() });
        server.ops['member.timeout'] = (d) => ({ member: { user: { id: d.user_id, username: 'ali', nickname: 'Ali', avatar_url: null, is_bot: false, webhook_id: null }, channel_id: d.channel_id, nickname: null, display_name: 'Ali', roles: [], joined_at: null, is_owner: false, timeout_until: null } });
        server.ops['member.edit'] = server.ops['member.timeout'];
        server.ops['thread.create'] = (d) => ({ thread: { id: 't9', channel_id: 'g1', parent_id: d.room_id, type: 'text', name: d.name, thread: { locked: false, archived: false, message_count: 0, owner_id: BOT_KEY } } });
        server.ops['ban.list'] = () => ({ items: [], next_cursor: null });
        bot.timeoutUser('r1', 'u1', 120, 'spam');
        bot.removeTimeout('r1', 'u1');
        bot.moveUser('u1', 'v1');
        bot.setStatus(3);
        bot.setPresence('Satranç', { type: 'playing' });
        bot.startTyping('r1');
        bot.deleteMessage('m1');
        await bot.editMessage('m1', { content: 'yeni', components: [] }, 'r1');
        await bot.getMembers('g1', { limit: 10 });
        const page = await bot.getMessages('r1', { limit: 5, before: 'm9' });
        assert.equal(page.messages[0].messageKey, 'm3');
        assert.equal((await bot.getChannel('g1')).rooms.length, 2);
        await bot.setNickname('g1', 'u1', 'Yeni Ad');
        await bot.timeoutMember('g1', 'u1', 600);
        await bot.createThread('r1', { name: 'Konu', messageKey: 'm1' });
        await bot.kickMember('g1', 'u1', 'kural');
        await bot.banMember('g1', 'u2', 'spam');
        await bot.getBans('g1');
        await bot.sendDirectMessage('u7', 'selam');
        await delay(50);
        for (const op of ['member.timeout', 'voice.member_move', 'presence.set', 'typing.start', 'message.delete', 'message.edit', 'member.list',
            'message.list', 'channel.get', 'member.edit', 'thread.create', 'member.kick', 'ban.create', 'ban.list', 'dm.create']) {
            assert.ok(ops().includes(op), op);
        }
        const to = server.requests.find((r) => r.action === 'member.timeout').data;
        assert.deepEqual(to, { channel_id: 'g1', user_id: 'u1', seconds: 120, reason: 'spam' });
        assert.equal(server.requests.filter((r) => r.action === 'presence.set')[0].data.status, 'dnd');
        assert.equal(server.requests.find((r) => r.action === 'message.create').data.room_id, 'dm-u7');
    });
});

test('etkileşim: defer → reply defer satırını doldurur, followUp, editReply, deleteReply', async () => {
    await withBot(async (bot, server) => {
        server.event('interaction.created', { interaction: interaction({ id: 'i8', type: 'command', command: { id: 'c0', name: 'uzun', type: 'chat', resolved: {}, options: [] } }) });
        await server.waitOp('interaction.delete_reply', null, 3000);
        const seq = server.requests.filter((r) => r.data.interaction_id === 'i8').map((r) => r.action + (r.data.type ? ':' + r.data.type : ''));
        assert.deepEqual(seq, ['interaction.respond:defer', 'interaction.followup', 'interaction.followup', 'interaction.edit_reply', 'interaction.delete_reply']);
    }, {
        before: (bot) => bot.command('uzun', { slash: true, description: 'Uzun' }, async (ctx) => {
            await ctx.defer({ ephemeral: true });
            await ctx.reply('bitti');
            await ctx.followUp('ek');
            await ctx.editReply('düzeltildi');
            await ctx.deleteReply();
        }),
    });
});

test('anket: sendMessage({ poll }) / PollBuilder → message.create.poll; msg.poll, endPoll, getPollVoters; poll.* olayları', async () => {
    const { PollBuilder } = require('..');
    const { poll } = require('./helpers/fake-v1');
    await withBot(async (bot, server) => {
        const hello = server.requests.find((r) => r.action === 'hello');
        assert.ok(hello.data.intents.includes('polls'), 'varsayılan intent\'lerde polls');
        const sent = await bot.sendMessage({ poll: { question: 'Ne oynayalım?', answers: ['Okey', { text: 'Pişti', emoji: '🃏' }], multiple: true, durationHours: 72 } }, 'r1');
        const req = server.requests.find((r) => r.action === 'message.create');
        assert.deepEqual(req.data.poll, { question: 'Ne oynayalım?', answers: [{ text: 'Okey' }, { text: '🃏 Pişti' }], multiple: true, duration_hours: 72 });
        assert.equal(req.data.content, undefined, 'anketle içerik gitmez');
        assert.equal(sent.message.poll.question, 'Ne oynayalım?');
        assert.deepEqual(sent.message.poll.answers.map((a) => [a.id, a.count]), [[1, 0], [2, 0]]);
        assert.equal(sent.message.poll.closed, false);

        await bot.sendMessage({ poll: new PollBuilder().setQuestion('Evet mi?').addAnswers('Evet', 'Hayır').setDuration(1) }, 'r1');
        const req2 = server.requests.filter((r) => r.action === 'message.create')[1];
        assert.deepEqual(req2.data.poll, { question: 'Evet mi?', answers: [{ text: 'Evet' }, { text: 'Hayır' }], duration_hours: 1 });

        Object.assign(server.ops, {
            'poll.end': (d) => ({ changed: true, poll: poll({ question: 'Ne oynayalım?', answers: [{ text: 'Okey' }, { text: 'Pişti' }] }, { closed: true, closed_at: '2026-12-01T11:00:00.000Z', total_voters: 1, answers: [{ id: 1, text: 'Okey', count: 1 }, { id: 2, text: 'Pişti', count: 0 }] }) }),
            'poll.voters': () => ({ items: [{ id: 'u2', username: 'ayse', nickname: 'Ayşe', avatar_url: null, is_bot: false, webhook_id: null }], next_cursor: null }),
        });
        const ended = await sent.message.endPoll();
        assert.equal(server.requests.find((r) => r.action === 'poll.end').data.message_id, sent.messageKey);
        assert.deepEqual([ended.changed, ended.poll.closed, ended.poll.totalVoters, ended.poll.answers[0].count], [true, true, 1, 1]);
        const voters = await bot.getPollVoters(sent.messageKey, 1, { limit: 10 });
        assert.deepEqual(server.requests.find((r) => r.action === 'poll.voters').data, { message_id: sent.messageKey, answer_id: 1, limit: 10 });
        assert.equal(voters[0].username, 'ayse');

        const v = nextEvent(bot, 'pollVote');
        server.event('poll.vote_added', { message_id: 'm7', room_id: 'r1', channel_id: 'g1', user_id: 'u2', answer_id: 2 });
        assert.deepEqual(await v, { messageKey: 'm7', roomKey: 'r1', channelKey: 'g1', userKey: 'u2', answerId: 2 });
        const vr = nextEvent(bot, 'pollVoteRemove');
        server.event('poll.vote_removed', { message_id: 'm7', room_id: 'r1', channel_id: 'g1', user_id: 'u2', answer_id: 2 });
        assert.equal((await vr).answerId, 2);
        const pe = nextEvent(bot, 'pollEnd');
        server.event('poll.ended', { message_id: 'm7', room_id: 'r1', channel_id: 'g1', ended_by: 'u1', poll: poll({ question: 'q', answers: [{ text: 'a' }, { text: 'b' }] }, { closed: true }) });
        const e = await pe;
        assert.deepEqual([e.messageKey, e.endedBy, e.poll.closed, e.poll.answers.length], ['m7', 'u1', true, 2]);

        const got = nextEvent(bot, 'message');
        server.event('message.created', { message: message({ id: 'm8', poll: poll({ question: 'Gelen', answers: [{ text: 'x' }, { text: 'y' }] }) }) });
        const msg = (await got)[4];
        assert.equal(msg.poll.question, 'Gelen');
        assert.equal(typeof msg.endPoll, 'function');
    });
});

test('anket v0 (eski sunucu): sendMessage({ poll }) açık hatayla reddedilir; v0 eki msg.poll olur', async () => {
    const server = await new FakeV1().listen();
    server.v1 = false;
    const dir = tmpDir();
    const bot = new VoxBot(server.botOptions({ stateDir: dir, assetsDir: dir, helloTimeoutMs: 200 }));
    try {
        await bot.login();
        await delay(300);
        await assert.rejects(bot.sendMessage({ poll: { question: 'q', answers: ['a', 'b'] } }, 'r1'), (e) => e.code === 'not_supported');
        await assert.rejects(bot.endPoll('m1'), (e) => e.code === 'not_supported');
        // v0 mesajında anket eki (PollManager biçimi + results) msg.poll olur.
        const got = nextEvent(bot, 'message');
        server.broadcast({ operation: 'new_message', data: {
            room_id: 'r1', channel_key: 'g1', sender_id: 'u1', sender_name: 'Ali', message_text: '📊 q', message_key: 'm5', is_channel: 1,
            attachments: [{ type: 'poll', data: { question: 'q', answers: [{ id: 1, text: 'a' }, { id: 2, text: 'b' }], multiple: false, duration_hours: 24,
                expires_at: '2020-01-01T00:00:00.000Z', closed_at: null }, results: { counts: { 2: 3 }, voters: 3 } }],
        } });
        const msg = (await got)[4];
        assert.deepEqual([msg.poll.answers.map((a) => a.count), msg.poll.totalVoters, msg.poll.closed], [[0, 3], 3, true]);
    } finally {
        await bot.stop();
        await server.close();
    }
});
