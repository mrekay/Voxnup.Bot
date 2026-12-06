'use strict';
/**
 * @voxnup/bot/discord + Bot API v1: bileşenler (düğme, seçim menüsü), formlar, alt komutlar, sağ tık
 * komutları, otomatik tamamlama, üye/rol/oda/davet/webhook yönetimi ve denetim kaydı. Sahte sunucu:
 * test/helpers/fake-v1.js (FakeV1). Eski (v0) sunucuda bileşenler açık hata verir.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Discord = require('../lib/discord');
const { FakeV1, message, channel } = require('./helpers/fake-v1');
const { DiscordFake } = require('./helpers/discord-fake');

const {
    Client, GatewayIntentBits, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, StringSelectMenuOptionBuilder,
    ModalBuilder, TextInputBuilder, TextInputStyle, SlashCommandBuilder, ContextMenuCommandBuilder, ApplicationCommandType,
    ChannelType, PermissionFlagsBits: F, ComponentType, UserSelectMenuBuilder, RoleSelectMenuBuilder, ChannelSelectMenuBuilder,
    MentionableSelectMenuBuilder,
} = Discord;

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'voxnup-discord-v1-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const INTENTS = [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent];
const PREFIX_RE = /^Voxnup'ta henüz desteklenmiyor: /;
const ALI = { id: 'u1', username: 'ali', nickname: 'Ali', avatar_url: null, is_bot: false, webhook_id: null };
const AYSE = { id: 'u2', username: 'ayse', nickname: 'Ayşe', avatar_url: null, is_bot: false, webhook_id: null };

/** FakeV1 + bu testlerin kullandığı yönetim işlemleri. */
class DiscordV1Fake extends FakeV1 {
    constructor() {
        super();
        Object.assign(this.ops, {
            // Gerçek sunucudaki gibi @everyone rolü de listede
            'channel.list': () => ({ items: [Object.assign(channel(), { roles: [
                { id: 'role-everyone', name: '@everyone', color: 0, position: 0, is_everyone: true, hoist: false, mentionable: false, permissions: ['send_messages'] },
                ...channel().roles] })], next_cursor: null }),
            'member.permissions': () => ({ permissions: ['send_messages', 'manage_roles'], is_owner: false, is_admin: false }),
            'member.edit': (d) => ({ member: { user: ALI, channel_id: d.channel_id, nickname: d.nickname, display_name: d.nickname || 'Ali', roles: [], joined_at: null, is_owner: false, timeout_until: null } }),
            'member.timeout': (d) => ({ member: { user: ALI, channel_id: d.channel_id, nickname: null, display_name: 'Ali', roles: [], joined_at: null, is_owner: false, timeout_until: d.seconds ? new Date(Date.now() + d.seconds * 1000).toISOString() : null } }),
            'room.create': (d) => ({ room: { id: 'r-new', channel_id: d.channel_id, category_id: d.category_id || null, parent_id: null, type: d.type || 'text', name: d.name, position: 3, topic: d.topic || null, slow_mode_seconds: d.slow_mode_seconds || 0, nsfw: !!d.nsfw, user_limit: 0, bitrate: 0, permissions: [], thread: null } }),
            'room.edit': (d) => ({ room: { id: d.room_id, channel_id: 'g1', category_id: null, parent_id: null, type: 'text', name: d.name || 'destek', position: 3, topic: null, slow_mode_seconds: 0, nsfw: false, user_limit: 0, bitrate: 0, permissions: [], thread: null } }),
            'role.edit': (d) => ({ role: { id: d.role_id, name: 'VIP', color: d.color || 0, position: 1, is_everyone: false, hoist: true, mentionable: true, permissions: [] } }),
            'category.create': (d) => ({ category: { id: 'cat-new', channel_id: d.channel_id, name: d.name, position: 2 } }),
            'role.reorder': (d) => ({ items: d.role_ids.map((id, i) => ({ id, channel_id: d.channel_id, name: id, color: 0, position: d.role_ids.length - i, is_everyone: false, hoist: false, mentionable: false, permissions: [] })), next_cursor: null }),
            'pin.list': () => ({ items: [{ message_id: 'm7', room_id: 'r1', pinned_by_id: 'u1', pinned_at: null }], next_cursor: null }),
            'message.get': (d) => ({ message: message({ id: d.message_id, content: 'sabit' }) }),
            'invite.create': (d) => ({ invite: { code: 'abc123', url: 'https://voxnup.com/i/abc123', channel_id: d.channel_id, room_id: d.room_id || null, creator_id: 'bot', uses: 0, max_uses: d.max_uses || 0, max_age_seconds: d.max_age_seconds, expires_at: null, created_at: null } }),
            'webhook.create': (d) => ({ webhook: { id: 'wh1', channel_id: 'g1', room_id: d.room_id, name: d.name || 'Webhook', avatar_url: '', creator_id: 'bot', created_at: null, last_used_at: null, url: 'https://voxnup.com/api/webhooks/wh1/gizli-token' } }),
            'audit.list': () => ({ items: [{ type: 'room_deleted', type_code: 12, user_id: 'u1', target_user_id: null, reason: 'temizlik', data: { room_name: 'eski' }, created_at: '2026-12-01T10:00:00.000Z' }], next_cursor: null }),
            'message.delete_bulk': (d) => ({ changed: true, deleted_ids: d.message_ids.filter((x) => x !== 'yok') }),
            'reaction.clear': () => ({ changed: true }),
            'reaction.list': () => ({ items: [ALI, AYSE], next_cursor: null }),
            'member.search': (d) => ({ items: [{ user: AYSE, channel_id: d.channel_id, nickname: 'Ayşoş', display_name: 'Ayşoş', roles: [], joined_at: null, is_owner: false, timeout_until: null }] }),
            'emoji.list': () => ({ items: [{ id: 'em1', name: 'kedi', type: 'emoji', url: 'https://cdn.voxnup.com/channel-media/em1', animated: false, created_at: null }], next_cursor: null }),
            'interaction.respond': (d) => ({ message: d.type === 'reply' || d.type === 'update' ? message({ id: 'rep-' + d.interaction_id, author: { id: 'bot', username: 'zarbot', nickname: 'Zar', avatar_url: null, is_bot: true, webhook_id: null }, content: (d.data && d.data.content) || '', components: (d.data && d.data.components) || [], ephemeral: !!(d.data && d.data.ephemeral) }) : null }),
        });
    }
}

async function setup(t, o = {}) {
    const server = await new (o.Server || DiscordV1Fake)().listen();
    if (o.setupServer) o.setupServer(server);
    const client = new Client(Object.assign({ intents: INTENTS, voxnup: server.botOptions({ stateDir: tmpDir() }) }, o.clientOptions || {}));
    const warns = [];
    client.on('warn', (w) => warns.push(w));
    client.on('error', (e) => { if (process.env.DBG) console.log('HATA', e); });
    if (o.before) o.before(client, server);
    t.after(async () => { await client.destroy().catch(() => { }); await server.close(); });
    await client.login();
    return { server, client, warns };
}
const req = (server, op) => server.requests.filter((r) => r.action === op).map((r) => r.data);
const lastReq = (server, op) => { const l = req(server, op); return l[l.length - 1]; };
const interaction = (o) => Object.assign({
    id: 'i1', token: 'tok', channel_id: 'g1', room_id: 'r1', user: ALI, member: null, locale: 'tr',
    created_at: '2026-12-01T10:00:00.000Z', ack_expires_at: '2026-12-01T10:00:03.000Z', expires_at: '2026-12-01T10:15:00.000Z',
}, o);
const nextInteraction = (client, ms = 2000) => new Promise((resolve, reject) => {
    const tm = setTimeout(() => reject(new Error('interactionCreate gelmedi')), ms);
    client.once('interactionCreate', (it) => { clearTimeout(tm); resolve(it); });
});

test('v1: düğme + seçim menüsü gönderimi Voxnup bileşenlerine çevrilir (message.create)', async (t) => {
    const { server, client } = await setup(t);
    assert.equal(client.voxnup.apiVersion, 1);
    const ch = await client.channels.fetch(client._ids.id('channel', 'r1'));
    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('oy:evet').setLabel('Evet').setStyle(ButtonStyle.Success).setEmoji('👍'),
        new ButtonBuilder().setLabel('Site').setURL('https://voxnup.com').setStyle(ButtonStyle.Link));
    const menu = new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('renk').setPlaceholder('Renk seç')
        .setMinValues(1).setMaxValues(2)
        .addOptions(new StringSelectMenuOptionBuilder().setLabel('Kırmızı').setValue('k').setDefault(true), { label: 'Mavi', value: 'm', description: 'deniz' }));
    const msg = await ch.send({ content: 'Seç', components: [row, menu] });
    const d = lastReq(server, 'message.create');
    assert.equal(d.room_id, 'r1');
    assert.deepEqual(d.components, [
        { type: 'action_row', components: [
            { type: 'button', style: 'success', label: 'Evet', emoji: { name: '👍' }, custom_id: 'oy:evet' },
            { type: 'button', style: 'link', label: 'Site', url: 'https://voxnup.com' }] },
        { type: 'action_row', components: [{ type: 'string_select', custom_id: 'renk', placeholder: 'Renk seç', min_values: 1, max_values: 2,
            options: [{ label: 'Kırmızı', value: 'k', default: true }, { label: 'Mavi', value: 'm', description: 'deniz' }] }] },
    ]);
    assert.ok(!server.actions.some((a) => a.action === 'msg_send'), 'v0 msg_send gönderilmez');
    // Dönen mesajın bileşenleri discord.js biçiminde
    assert.equal(msg.content, 'Seç');
    assert.equal(msg.components[0].components[0].customId, 'oy:evet');
    assert.equal(msg.components[0].components[0].style, ButtonStyle.Success);
    assert.equal(msg.components[1].components[0].type, ComponentType.StringSelect);
    assert.equal(ActionRowBuilder.from(msg.components[0]).components.length, 2);
    // Düzenleme: yalnız bileşenler (içerik korunur)
    await msg.edit({ components: [] });
    const e = lastReq(server, 'message.edit');
    assert.equal(e.message_id, msg.voxnupKey);
    assert.deepEqual(e.components, []);
    assert.equal(e.content, undefined);
});

test('v1: düğme tıklaması → ButtonInteraction (isButton, customId, message) + update', async (t) => {
    const { server, client } = await setup(t, {
        before: (c) => c.on('interactionCreate', async (it) => {
            if (!it.isButton()) return;
            await it.update({ content: 'Oy alındı: ' + it.customId, components: [] });
        }),
    });
    const since = server.mark();
    const got = nextInteraction(client);
    server.event('interaction.created', { interaction: interaction({ id: 'ib', type: 'component', component: { custom_id: 'oy:evet', type: 'button', message_id: 'm5' },
        message: message({ id: 'm5', author: ALI, components: [{ type: 'action_row', components: [{ type: 'button', style: 'primary', label: 'Evet', custom_id: 'oy:evet' }] }] }) }) });
    const it = await got;
    assert.equal(it.isButton(), true);
    assert.equal(it.isMessageComponent(), true);
    assert.equal(it.isChatInputCommand(), false);
    assert.equal(it.isRepliable(), true);
    assert.equal(it.customId, 'oy:evet');
    assert.equal(it.componentType, ComponentType.Button);
    assert.equal(it.message.voxnupKey, 'm5');
    assert.equal(it.component.label, 'Evet');
    assert.equal(it.user.username, 'ali');
    const up = await server.waitOp('interaction.respond', (d) => d.interaction_id === 'ib', 3000, since);
    assert.equal(up.type, 'update');
    assert.deepEqual(up.data, { content: 'Oy alındı: oy:evet', components: [] });
});

test('v1: seçim menüsü → StringSelectMenuInteraction.values; createMessageComponentCollector', async (t) => {
    const { server, client } = await setup(t);
    const ch = await client.channels.fetch(client._ids.id('channel', 'r1'));
    const msg = await ch.send({ content: 'Renk?', components: [new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('renk').addOptions({ label: 'A', value: 'a' }))] });
    const collector = msg.createMessageComponentCollector({ componentType: ComponentType.StringSelect, time: 3000, max: 1 });
    const ended = new Promise((r) => collector.on('end', (c, reason) => r([c, reason])));
    collector.on('collect', (i) => i.deferUpdate());
    server.event('interaction.created', { interaction: interaction({ id: 'is', type: 'component', component: { custom_id: 'renk', type: 'string_select', values: ['a'], message_id: msg.voxnupKey },
        message: message({ id: msg.voxnupKey, author: { id: 'bot', username: 'zarbot', nickname: 'Zar', avatar_url: null, is_bot: true, webhook_id: null } }) }) });
    const [collected, reason] = await ended;
    assert.equal(reason, 'limit');
    const it = collected.first();
    assert.equal(it.isStringSelectMenu(), true);
    assert.equal(it.isAnySelectMenu(), true);
    assert.deepEqual(it.values, ['a']);
    const d = await server.waitOp('interaction.respond', (x) => x.interaction_id === 'is');
    assert.equal(d.type, 'defer_update');
});

test('v1: kullanıcı/rol/oda/etiketlenebilir menüleri gönderilir; seçim users/members/roles/channels ile gelir', async (t) => {
    const got = [];
    const { server, client } = await setup(t, { before: (c) => c.on('interactionCreate', (it) => { if (it.isAnySelectMenu()) { got.push(it); it.deferUpdate(); } }) });
    const ch = await client.channels.fetch(client._ids.id('channel', 'r1'));
    const uid = client._ids.id('user', 'u1');
    await ch.send({ content: 'Seç', components: [
        new ActionRowBuilder().addComponents(new UserSelectMenuBuilder().setCustomId('kim').setMaxValues(2).addDefaultUsers(uid)),
        new ActionRowBuilder().addComponents(new RoleSelectMenuBuilder().setCustomId('rol')),
        new ActionRowBuilder().addComponents(new ChannelSelectMenuBuilder().setCustomId('oda').setChannelTypes(ChannelType.GuildText, ChannelType.GuildVoice)),
        new ActionRowBuilder().addComponents(new MentionableSelectMenuBuilder().setCustomId('etiket').setPlaceholder('Kim ya da rol')),
    ] });
    const d = lastReq(server, 'message.create');
    assert.deepEqual(d.components.map((r) => r.components[0]), [
        { type: 'user_select', custom_id: 'kim', max_values: 2, default_values: [{ id: 'u1', type: 'user' }] },
        { type: 'role_select', custom_id: 'rol' },
        { type: 'room_select', custom_id: 'oda', room_types: ['text', 'voice'] },
        { type: 'mentionable_select', custom_id: 'etiket', placeholder: 'Kim ya da rol' },
    ]);
    server.event('interaction.created', { interaction: interaction({ id: 'iu', type: 'component', component: { custom_id: 'kim', type: 'user_select', values: ['u2'], message_id: 'm9',
        resolved: { users: { u2: AYSE }, members: { u2: { user: AYSE, nickname: 'Ayşoş', roles: [], joined_at: null, is_owner: false } } } }, message: message({ id: 'm9' }) }) });
    server.event('interaction.created', { interaction: interaction({ id: 'im', type: 'component', component: { custom_id: 'etiket', type: 'mentionable_select', values: ['role-mod'], message_id: 'm9',
        resolved: { roles: { 'role-mod': { id: 'role-mod', name: 'Mod', color: '#f00', position: 1, permissions: [], hoist: false, is_everyone: false } } } }, message: message({ id: 'm9' }) }) });
    server.event('interaction.created', { interaction: interaction({ id: 'io', type: 'component', component: { custom_id: 'oda', type: 'room_select', values: ['r1'], message_id: 'm9',
        resolved: { rooms: { r1: { id: 'r1', name: 'genel', type: 'text' } } } }, message: message({ id: 'm9' }) }) });
    for (let i = 0; i < 50 && got.length < 3; i++) await sleep(20);
    const [u, m, o] = got;
    assert.equal(u.isUserSelectMenu(), true);
    assert.equal(u.componentType, ComponentType.UserSelect);
    assert.deepEqual(u.values, [client._ids.id('user', 'u2')]);
    assert.equal(u.users.first().username, 'ayse');
    assert.equal(u.members.first().nickname, 'Ayşoş');
    assert.equal(m.isMentionableSelectMenu(), true);
    assert.equal(m.roles.first().name, 'Mod');
    assert.equal(o.isChannelSelectMenu(), true);
    assert.equal(o.channels.first().id, client._ids.id('channel', 'r1')); // önbellekteki oda
    assert.deepEqual(o.values, [o.channels.first().id]);
});

test('v1: showModal → ModalSubmitInteraction.fields.getTextInputValue; awaitModalSubmit', async (t) => {
    let submitted = null;
    const { server, client } = await setup(t, {
        before: (c) => c.on('interactionCreate', async (it) => {
            if (it.isButton() && it.customId === 'form') {
                await it.showModal(new ModalBuilder().setCustomId('anket').setTitle('Anket').addComponents(
                    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('fikir').setLabel('Fikrin').setStyle(TextInputStyle.Paragraph).setRequired(true))));
                submitted = await it.awaitModalSubmit({ time: 3000, filter: (m) => m.customId === 'anket' });
                await submitted.reply({ content: 'Teşekkürler: ' + submitted.fields.getTextInputValue('fikir'), ephemeral: true });
            }
        }),
    });
    const since = server.mark();
    server.event('interaction.created', { interaction: interaction({ id: 'if', type: 'component', component: { custom_id: 'form', type: 'button', message_id: 'm5' }, message: message({ id: 'm5' }) }) });
    const modal = await server.waitOp('interaction.respond', (d) => d.interaction_id === 'if', 3000, since);
    assert.equal(modal.type, 'modal');
    assert.deepEqual(modal.data, { custom_id: 'anket', title: 'Anket', components: [{ type: 'action_row', components: [
        { type: 'text_input', custom_id: 'fikir', label: 'Fikrin', style: 'paragraph', required: true }] }] });
    await sleep(50); // showModal yanıtı dönüp awaitModalSubmit kurulsun (gerçek kullanıcı formu bu kadar hızlı göndermez)
    server.event('interaction.created', { interaction: interaction({ id: 'im', type: 'modal_submit', modal: { custom_id: 'anket', fields: { fikir: 'Harika' } }, message: null }) });
    const r = await server.waitOp('interaction.respond', (d) => d.interaction_id === 'im', 3000, since);
    assert.equal(r.type, 'reply');
    assert.equal(r.data.content, 'Teşekkürler: Harika');
    assert.equal(r.data.ephemeral, true);
    assert.equal(submitted.isModalSubmit(), true);
    assert.equal(submitted.isFromMessage(), false);
    assert.equal(submitted.fields.fields.get('fikir').value, 'Harika');
    assert.throws(() => submitted.fields.getTextInputValue('yok'), (e) => e.code === 'ModalSubmitInteractionFieldNotFound');
    void client;
});

test('v1: alt komut tanımı (addSubcommand / grup) command.set; çağrıda getSubcommand / getSubcommandGroup', async (t) => {
    const { server, client } = await setup(t);
    await client.application.commands.set([
        new SlashCommandBuilder().setName('bilet').setDescription('Bilet').setNameLocalizations({ 'en-US': 'ticket' })
            .addSubcommand((s) => s.setName('ac').setDescription('Aç').addStringOption((o) => o.setName('konu').setDescription('Konu').setRequired(true).setAutocomplete(true)))
            .addSubcommandGroup((g) => g.setName('ayar').setDescription('Ayar').addSubcommand((s) => s.setName('oda').setDescription('Oda').addChannelOption((o) => o.setName('hedef').setDescription('Hedef').addChannelTypes(ChannelType.GuildText)))),
        new ContextMenuCommandBuilder().setName('Profili Gör').setType(ApplicationCommandType.User),
        new ContextMenuCommandBuilder().setName('Alıntıla').setType(ApplicationCommandType.Message),
    ]);
    const set = lastReq(server, 'command.set');
    const bilet = set.commands.find((c) => c.name === 'bilet');
    assert.equal(bilet.type, 'chat');
    assert.deepEqual(bilet.name_localizations, { 'en-US': 'ticket' });
    assert.equal(bilet.options[0].type, 'subcommand');
    assert.equal(bilet.options[0].options[0].autocomplete, true);
    assert.equal(bilet.options[1].type, 'subcommand_group');
    assert.equal(bilet.options[1].options[0].options[0].type, 'room');
    assert.deepEqual(bilet.options[1].options[0].options[0].room_types, ['text']);
    assert.deepEqual(set.commands.filter((c) => c.type !== 'chat').map((c) => [c.name, c.type]), [['Profili Gör', 'user'], ['Alıntıla', 'message']]);

    const got = nextInteraction(client);
    server.event('interaction.created', { interaction: interaction({ id: 'ic', type: 'command', command: { id: 'c0', name: 'bilet', type: 'chat', resolved: { rooms: { r1: { id: 'r1', name: 'sohbet', type: 'text' } } },
        options: [{ name: 'ayar', type: 'subcommand_group', options: [{ name: 'oda', type: 'subcommand', options: [{ name: 'hedef', type: 'room', value: 'r1' }] }] }] } }) });
    const it = await got;
    assert.equal(it.isChatInputCommand(), true);
    assert.equal(it.commandName, 'bilet');
    assert.equal(it.options.getSubcommandGroup(), 'ayar');
    assert.equal(it.options.getSubcommand(), 'oda');
    assert.equal(it.options.getChannel('hedef').name, 'sohbet');
    assert.equal(it.options.data[0].type, 1 + 1); // grup (SubcommandGroup = 2)
    assert.equal(String(it), '/bilet ayar oda');
    await it.reply('tamam');
});

test('v1: sağ tık komutları → UserContextMenuCommandInteraction / MessageContextMenuCommandInteraction', async (t) => {
    const { server, client } = await setup(t);
    let got = nextInteraction(client);
    server.event('interaction.created', { interaction: interaction({ id: 'iu', type: 'command', command: { id: 'c1', name: 'Profili Gör', type: 'user', target_id: 'u2', options: [],
        resolved: { users: { u2: AYSE }, members: { u2: { user: AYSE, channel_id: 'g1', nickname: 'Ayşoş', display_name: 'Ayşoş', roles: ['role-mod'], joined_at: null, is_owner: false, timeout_until: null } } } } }) });
    let it = await got;
    assert.equal(it.isUserContextMenuCommand(), true);
    assert.equal(it.isContextMenuCommand(), true);
    assert.equal(it.isChatInputCommand(), false);
    assert.equal(it.commandType, ApplicationCommandType.User);
    assert.equal(it.targetId, client._ids.id('user', 'u2'));
    assert.equal(it.targetUser.username, 'ayse');
    assert.equal(it.targetMember.nickname, 'Ayşoş');
    assert.equal(it.targetMember.roles.cache.size, 2);
    assert.equal(it.options.getUser('user').id, it.targetId);
    await it.reply({ content: 'ok', ephemeral: true });

    got = nextInteraction(client);
    server.event('interaction.created', { interaction: interaction({ id: 'imc', type: 'command', command: { id: 'c2', name: 'Alıntıla', type: 'message', target_id: 'm9', options: [],
        resolved: { messages: { m9: message({ id: 'm9', content: 'alıntılanacak' }) } } } }) });
    it = await got;
    assert.equal(it.isMessageContextMenuCommand(), true);
    assert.equal(it.commandType, ApplicationCommandType.Message);
    assert.equal(it.targetMessage.content, 'alıntılanacak');
    assert.equal(it.targetId, client._ids.id('message', 'm9'));
    assert.equal(it.options.getMessage('message').content, 'alıntılanacak');
});

test('v1: otomatik tamamlama → AutocompleteInteraction.getFocused + respond', async (t) => {
    const { server, client } = await setup(t, {
        before: (c) => c.on('interactionCreate', (it) => {
            if (!it.isAutocomplete()) return;
            const v = it.options.getFocused();
            it.respond(['izmir', 'istanbul', 'ankara'].filter((x) => x.startsWith(v)).map((x) => ({ name: x, value: x })));
        }),
    });
    const since = server.mark();
    server.event('interaction.created', { interaction: interaction({ id: 'ia', type: 'autocomplete', command: { id: 'c0', name: 'hava', type: 'chat', resolved: {}, options: [{ name: 'sehir', type: 'string', value: 'i', focused: true }] } }) });
    const d = await server.waitOp('interaction.respond', (x) => x.interaction_id === 'ia', 3000, since);
    assert.equal(d.type, 'autocomplete');
    assert.deepEqual(d.data.choices, [{ name: 'izmir', value: 'izmir' }, { name: 'istanbul', value: 'istanbul' }]);
    void client;
});

test('v1: roles.add / roles.remove, setNickname, timeout, react, user.send, delete', async (t) => {
    const { server, client } = await setup(t);
    const guild = client.guilds.cache.get(client._ids.id('guild', 'g1'));
    const member = await guild.members.fetch(client._ids.id('user', 'u1')).catch(() => client._member(guild, client._user('u1')));
    const mod = guild.roles.cache.find((r) => r.name === 'Mod');
    await member.roles.add(mod, 'terfi');
    assert.deepEqual(lastReq(server, 'member.role_add'), { channel_id: 'g1', user_id: 'u1', role_id: 'role-mod', reason: 'terfi' });
    await member.roles.remove(mod.id);
    assert.deepEqual(lastReq(server, 'member.role_remove'), { channel_id: 'g1', user_id: 'u1', role_id: 'role-mod' });
    await member.setNickname('Ali Usta', 'düzen');
    assert.deepEqual(lastReq(server, 'member.edit'), { channel_id: 'g1', user_id: 'u1', nickname: 'Ali Usta', reason: 'düzen' });
    assert.equal(member.nickname, 'Ali Usta');
    await member.timeout(5 * 60 * 1000, 'spam');
    assert.deepEqual(lastReq(server, 'member.timeout'), { channel_id: 'g1', user_id: 'u1', seconds: 300, reason: 'spam' });
    assert.equal(member.isCommunicationDisabled(), true);
    await member.timeout(null);
    assert.equal(lastReq(server, 'member.timeout').seconds, null);
    assert.ok(!server.actions.some((a) => ['timeout_user', 'remove_timeout', 'get_member_perms', 'watch_channel'].includes(a.action)));

    const ch = await client.channels.fetch(client._ids.id('channel', 'r1'));
    const msg = await ch.send('selam');
    const r = await msg.react('🎉');
    assert.deepEqual(lastReq(server, 'reaction.add'), { message_id: msg.voxnupKey, emoji: { name: '🎉' } });
    assert.equal(r.me, true);
    await msg.react('<:kedi:123456789012345678>');
    assert.deepEqual(lastReq(server, 'reaction.add').emoji, { name: 'kedi', id: '123456789012345678' });
    await r.users.remove();
    assert.deepEqual(lastReq(server, 'reaction.remove'), { message_id: msg.voxnupKey, emoji: { name: '🎉' } });

    const dm = await client._user('u2').send({ content: 'Merhaba', embeds: [new Discord.EmbedBuilder().setTitle('DM')] });
    assert.deepEqual(lastReq(server, 'dm.create'), { user_id: 'u2' });
    const dmSend = lastReq(server, 'message.create');
    assert.equal(dmSend.room_id, 'dm-u2');
    assert.equal(dmSend.content, 'Merhaba');
    assert.equal(dmSend.embeds[0].title, 'DM');
    assert.ok(dm.id);

    await msg.delete();
    assert.deepEqual(lastReq(server, 'message.delete'), { message_id: msg.voxnupKey });
    // member.fetch() → member.permissions
    const m2 = await member.fetch();
    assert.equal(m2.permissions.has(F.ManageRoles), true);
    assert.equal(lastReq(server, 'member.permissions').user_id, 'u1');
});

test('v1: channels.create (izin kayıtlarıyla), edit, permissionOverwrites, delete', async (t) => {
    const { server, client, warns } = await setup(t);
    const guild = client.guilds.cache.get(client._ids.id('guild', 'g1'));
    const mod = guild.roles.cache.find((r) => r.name === 'Mod');
    const cat = guild.channels.cache.find((c) => c.type === ChannelType.GuildCategory);
    const ch = await guild.channels.create({
        name: 'destek', type: ChannelType.GuildText, parent: cat, topic: 'Yardım', rateLimitPerUser: 7, nsfw: false,
        permissionOverwrites: [
            { id: guild.id, deny: [F.ViewChannel] },
            { id: mod, allow: [F.ViewChannel, F.SendMessages, F.ManageMessages] },
            { id: client._ids.id('user', 'u1'), type: 1, allow: ['ViewChannel'], deny: F.AddReactions },
        ],
        reason: 'bilet',
    });
    const d = lastReq(server, 'room.create');
    assert.equal(d.channel_id, 'g1');
    assert.equal(d.name, 'destek');
    assert.equal(d.type, 'text');
    assert.equal(d.category_id, 'cat1');
    assert.equal(d.topic, 'Yardım');
    assert.equal(d.slow_mode_seconds, 5, '7 sn en yakın izinli değere (5) yuvarlanır');
    assert.match(warns.join('\n'), /rateLimitPerUser/);
    assert.equal(d.reason, 'bilet');
    assert.deepEqual(d.permission_overwrites, [
        { type: 'role', id: 'role-everyone', allow: [], deny: ['view_room'] },
        { type: 'role', id: 'role-mod', allow: ['view_room', 'send_messages', 'manage_messages'], deny: [] },
        { type: 'member', id: 'u1', allow: ['view_room'], deny: ['add_reactions'] },
    ]);
    assert.equal(ch.name, 'destek');
    assert.equal(ch.type, ChannelType.GuildText);
    assert.equal(ch.voxnupKey, 'r-new');
    assert.equal(ch.parentId, cat.id);
    assert.equal(guild.channels.cache.get(ch.id), ch);
    assert.equal(ch.permissionOverwrites.cache.get(mod.id).allow.has(F.SendMessages), true);

    // edit birleştirir (bu oturumda yazılan kayıtla)
    await ch.permissionOverwrites.edit(mod, { SendMessages: false, AttachFiles: true });
    const ow = lastReq(server, 'room.set_overwrite');
    assert.equal(ow.room_id, 'r-new');
    assert.equal(ow.type, 'role');
    assert.equal(ow.id, 'role-mod');
    assert.deepEqual(ow.allow.sort(), ['attach_files', 'manage_messages', 'view_room']);
    assert.deepEqual(ow.deny, ['send_messages']);
    await ch.permissionOverwrites.delete(mod);
    assert.deepEqual(lastReq(server, 'room.delete_overwrite'), { room_id: 'r-new', type: 'role', id: 'role-mod' });

    await ch.setName('destek-2');
    assert.deepEqual(lastReq(server, 'room.edit'), { room_id: 'r-new', name: 'destek-2' });
    await ch.delete('bitti');
    assert.deepEqual(lastReq(server, 'room.delete'), { room_id: 'r-new', reason: 'bitti' });
    assert.equal(guild.channels.cache.has(ch.id), false);

    const voice = await guild.channels.create({ name: 'Ses 2', type: ChannelType.GuildVoice, bitrate: 128000 });
    assert.equal(lastReq(server, 'room.create').type, 'voice');
    assert.equal(lastReq(server, 'room.create').bitrate, 96000);
    assert.equal(voice.type, ChannelType.GuildVoice);
    const category = await guild.channels.create({ name: 'Biletler', type: ChannelType.GuildCategory });
    assert.deepEqual(lastReq(server, 'category.create'), { channel_id: 'g1', name: 'Biletler' });
    assert.equal(category.type, ChannelType.GuildCategory);
});

test('v1: roles.create / edit / setPositions / delete', async (t) => {
    const { server, client } = await setup(t);
    const guild = client.guilds.cache.get(client._ids.id('guild', 'g1'));
    const role = await guild.roles.create({ name: 'VIP', color: 'Gold', hoist: true, mentionable: true, permissions: [F.SendMessages, F.KickMembers], reason: 'yeni' });
    assert.deepEqual(lastReq(server, 'role.create'), {
        channel_id: 'g1', name: 'VIP', color: 0xf1c40f, hoist: true, mentionable: true, permissions: ['kick_confirm_reject_members', 'send_messages'], reason: 'yeni',
    });
    assert.equal(role.name, 'VIP');
    assert.equal(guild.roles.cache.get(role.id), role);
    assert.equal(role.permissions.has(F.KickMembers), true);
    await role.setColor('#00ff00');
    assert.deepEqual(lastReq(server, 'role.edit'), { channel_id: 'g1', role_id: 'role-new', color: 0x00ff00 });
    await guild.roles.setPositions([{ role, position: 10 }]);
    assert.deepEqual(lastReq(server, 'role.reorder').role_ids, ['role-new', 'role-mod']);
    await role.delete('gerek yok');
    assert.deepEqual(lastReq(server, 'role.delete'), { channel_id: 'g1', role_id: 'role-new', reason: 'gerek yok' });
    assert.equal(guild.roles.cache.has(role.id), false);
});

test('v1: pin/unpin + fetchPinned, createInvite (yuvarlama), createWebhook, fetchAuditLogs', async (t) => {
    const { server, client, warns } = await setup(t);
    const guild = client.guilds.cache.get(client._ids.id('guild', 'g1'));
    const ch = await client.channels.fetch(client._ids.id('channel', 'r1'));
    const msg = await ch.send('önemli');
    await msg.pin();
    assert.deepEqual(lastReq(server, 'pin.add'), { room_id: 'r1', message_id: msg.voxnupKey });
    assert.equal(msg.pinned, true);
    await msg.unpin();
    assert.deepEqual(lastReq(server, 'pin.remove'), { room_id: 'r1', message_id: msg.voxnupKey });
    const pins = await ch.messages.fetchPinned();
    assert.equal(pins.size, 1);
    assert.equal(pins.first().content, 'sabit');

    const inv = await ch.createInvite({ maxAge: 7200, maxUses: 3, unique: true, reason: 'davet' });
    assert.deepEqual(lastReq(server, 'invite.create'), { channel_id: 'g1', room_id: 'r1', max_age_seconds: 3600, max_uses: 5, unique: true, reason: 'davet' });
    assert.match(warns.join('\n'), /maxAge/);
    assert.equal(inv.code, 'abc123');
    assert.equal(inv.url, 'https://voxnup.com/i/abc123');
    assert.equal(String(inv), 'https://voxnup.com/i/abc123');
    await guild.invites.create(ch, { maxAge: 0 });
    assert.equal(lastReq(server, 'invite.create').max_age_seconds, 0);

    const wh = await ch.createWebhook({ name: 'Duyurular', reason: 'rss' });
    assert.deepEqual(lastReq(server, 'webhook.create'), { room_id: 'r1', name: 'Duyurular', reason: 'rss' });
    assert.equal(wh.name, 'Duyurular');
    assert.equal(wh.token, 'gizli-token');
    assert.equal(wh.channelId, ch.id);

    const logs = await guild.fetchAuditLogs({ type: 'room_deleted', user: client._ids.id('user', 'u1'), limit: 10 });
    assert.deepEqual(lastReq(server, 'audit.list'), { channel_id: 'g1', type: 'room_deleted', user_id: 'u1', limit: 10 });
    const e = logs.entries.first();
    assert.equal(e.action, 'room_deleted');
    assert.equal(e.reason, 'temizlik');
    assert.equal(e.executor.id, client._ids.id('user', 'u1'));
    assert.equal(e.extra.room_name, 'eski');
});

test('v1: bulkDelete tek istek (message.delete_bulk), reactions.removeAll / remove / users.fetch, members.search, guild.emojis', async (t) => {
    const { server, client } = await setup(t);
    const ch = await client.channels.fetch(client._ids.id('channel', 'r1'));
    const ids = ['m1', 'm2', 'yok'].map((k) => client._ids.id('message', k));
    const deleted = await ch.bulkDelete(ids);
    assert.deepEqual(lastReq(server, 'message.delete_bulk'), { room_id: 'r1', message_ids: ['m1', 'm2', 'yok'] });
    assert.deepEqual(Array.from(deleted.keys()), [ids[0], ids[1]]);
    assert.ok(!req(server, 'message.delete').length, 'tek tek silinmez');

    const msg = client._messageFromV1(message({ id: 'm3', content: 'tepkili' }));
    await msg.react('👍');
    const reaction = msg.reactions.cache.first();
    const users = await reaction.users.fetch();
    assert.deepEqual(lastReq(server, 'reaction.list').emoji, { name: '👍' });
    assert.deepEqual(users.map((u) => u.username), ['ali', 'ayse']);
    await reaction.remove();
    assert.deepEqual(lastReq(server, 'reaction.clear'), { message_id: 'm3', emoji: { name: '👍' } });
    await msg.reactions.removeAll();
    assert.deepEqual(lastReq(server, 'reaction.clear'), { message_id: 'm3' });

    const guild = client.guilds.cache.first();
    const found = await guild.members.search({ query: 'ay', limit: 5 });
    assert.deepEqual(lastReq(server, 'member.search'), { channel_id: 'g1', query: 'ay', limit: 5 });
    assert.equal(found.first().nickname, 'Ayşoş');
    const emojis = await guild.emojis.fetch();
    assert.equal(emojis.first().name, 'kedi');
    assert.equal(emojis.first().url, 'https://cdn.voxnup.com/channel-media/em1');
    assert.match(emojis.first().toString(), /^<:kedi:\d+>$/);
    assert.equal(client.emojis.cache.size, 1);
});

test('v1 olayları: messageDeleteBulk, messageReactionRemoveAll/Emoji, presenceUpdate, autoModerationActionExecution, guildAuditLogEntryCreate', async (t) => {
    const got = {};
    const on = (c, ev) => c.on(ev, (...a) => { got[ev] = a; });
    let helloIntents = null;
    const { server, client } = await setup(t, {
        before: (c, srv) => {
            for (const ev of ['messageDelete', 'messageDeleteBulk', 'messageReactionRemoveAll', 'messageReactionRemoveEmoji', 'presenceUpdate', 'autoModerationActionExecution', 'guildAuditLogEntryCreate']) on(c, ev);
            srv.on('action', (e) => { if (e.action === 'hello') helloIntents = e.data.intents; });
        },
        clientOptions: { intents: [...INTENTS, GatewayIntentBits.GuildPresences, GatewayIntentBits.AutoModerationExecution] },
    });
    assert.ok(helloIntents.includes('presence') && helloIntents.includes('moderation'), 'ayrıcalıklı intentler hello içinde');
    server.event('message.deleted_bulk', { message_ids: ['m1', 'm2'], room_id: 'r1', channel_id: 'g1' });
    server.event('reaction.cleared', { message_id: 'm3', room_id: 'r1', channel_id: 'g1', emoji: null });
    server.event('reaction.cleared', { message_id: 'm3', room_id: 'r1', channel_id: 'g1', emoji: { name: '👍', id: null } });
    server.event('presence.updated', { user_id: 'u2', status: 'dnd', activity: { type: 'listening', text: 'Müzik' } });
    server.event('automod.triggered', { channel_id: 'g1', room_id: 'r1', user_id: 'u2', rule: { id: 'k1', name: 'Küfür', type: 'keyword' }, matched: 'kötü',
        action: { blocked: false, timeout_seconds: 300, alert: true }, kind: 'message', content: 'çok kötü' });
    server.event('audit.created', { channel_id: 'g1', entry: { type: 'member_kicked', type_code: 3, user_id: 'u1', target_user_id: 'u2', reason: 'kural', data: {}, created_at: '2026-12-06T10:00:00.000Z' } });
    for (let i = 0; i < 50 && !got.guildAuditLogEntryCreate; i++) await sleep(20);
    assert.equal(got.messageDelete, undefined, 'toplu silmede tek tek messageDelete yok');
    const [bulk, ch] = got.messageDeleteBulk;
    assert.equal(bulk.size, 2);
    assert.equal(ch.id, client._ids.id('channel', 'r1'));
    assert.ok(got.messageReactionRemoveAll);
    assert.equal(got.messageReactionRemoveEmoji[0].emoji.name, '👍');
    const [, pres] = got.presenceUpdate;
    assert.equal(pres.status, 'dnd');
    assert.equal(pres.activities[0].type, 2);
    const [ex] = got.autoModerationActionExecution;
    assert.equal(ex.action.type, 3);
    assert.equal(ex.action.metadata.durationSeconds, 300);
    assert.equal(ex.content, 'çok kötü');
    assert.equal(ex.guild.id, client._ids.id('guild', 'g1'));
    const [entry, guild] = got.guildAuditLogEntryCreate;
    assert.equal(guild.id, client._ids.id('guild', 'g1'));
    assert.equal(entry.reason, 'kural');
});

test('v0 (eski sunucu): bileşenler, alt komutlar ve v1 yönetim işlemleri açık Türkçe hata verir', async (t) => {
    const { client } = await setup(t, { Server: DiscordFake, setupServer: (s) => { s.autoReply = true; } });
    assert.equal(client.voxnup.apiVersion, 0);
    const ch = await client.channels.fetch(client._ids.id('channel', 'r1')).catch(() => client._channel('r1', { guildKey: 'g1' }));
    const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('a').setLabel('A').setStyle(ButtonStyle.Primary));
    await assert.rejects(ch.send({ content: 'x', components: [row] }), (e) => PREFIX_RE.test(e.message) && /Bot API v1/.test(e.message) && e.code === 'VOXNUP_UNSUPPORTED');
    await assert.rejects(client.application.commands.set([new SlashCommandBuilder().setName('x').setDescription('x').addSubcommand((s) => s.setName('a').setDescription('a'))]),
        (e) => PREFIX_RE.test(e.message) && /Alt komutlar/.test(e.message));
    const guild = client._guild('g1');
    const unsup = (e) => e.code === 'VOXNUP_UNSUPPORTED' && PREFIX_RE.test(e.message) && /Bot API v1/.test(e.message);
    await assert.rejects(guild.roles.create({ name: 'x' }), unsup);
    await assert.rejects(guild.channels.create({ name: 'x' }), unsup);
    await assert.rejects(ch.createInvite(), unsup);
    await assert.rejects(ch.send({ poll: { question: { text: 'q' }, answers: [{ text: 'a' }, { text: 'b' }] } }), unsup);
    await sleep(10);
});

test('v1: anket gönderimi (PollData / PollBuilder) message.create.poll; message.poll, answers.fetchVoters, poll.end', async (t) => {
    const { poll } = require('./helpers/fake-v1');
    let helloIntents = null;
    const { server, client } = await setup(t, {
        before: (c, srv) => srv.on('action', (e) => { if (e.action === 'hello') helloIntents = e.data.intents; }),
        clientOptions: { intents: [...INTENTS, GatewayIntentBits.GuildMessagePolls] },
        setupServer: (srv) => Object.assign(srv.ops, {
            'poll.voters': () => ({ items: [AYSE], next_cursor: null }),
            'poll.end': () => ({ changed: true, poll: poll({ question: 'Ne oynayalım?', answers: [{ text: 'Okey' }, { text: '🃏 Pişti' }] }, { closed: true, closed_at: '2026-12-01T11:00:00.000Z', answers: [{ id: 1, text: 'Okey', count: 2 }, { id: 2, text: '🃏 Pişti', count: 1 }], total_voters: 3 }) }),
        }),
    });
    assert.ok(helloIntents.includes('polls'), 'GuildMessagePolls → polls');
    const ch = await client.channels.fetch(client._ids.id('channel', 'r1'));
    const msg = await ch.send({ poll: { question: { text: 'Ne oynayalım?' }, answers: [{ text: 'Okey' }, { text: 'Pişti', emoji: '🃏' }], duration: 72, allowMultiselect: true } });
    assert.deepEqual(lastReq(server, 'message.create').poll, { question: 'Ne oynayalım?', answers: [{ text: 'Okey' }, { text: '🃏 Pişti' }], multiple: true, duration_hours: 72 });
    assert.equal(msg.content, '');
    assert.equal(msg.poll.question.text, 'Ne oynayalım?');
    assert.equal(msg.poll.allowMultiselect, true);
    assert.deepEqual(msg.poll.answers.map((a) => [a.id, a.text, a.voteCount]), [[1, 'Okey', 0], [2, '🃏 Pişti', 0]]);
    assert.equal(msg.poll.resultsFinalized, false);
    assert.ok(msg.poll.expiresAt instanceof Date);

    await ch.send({ poll: new Discord.PollBuilder().setQuestion({ text: 'Evet mi?' }).addAnswers({ text: 'Evet' }, { text: 'Hayır' }).setDuration(1) });
    assert.deepEqual(lastReq(server, 'message.create').poll, { question: 'Evet mi?', answers: [{ text: 'Evet' }, { text: 'Hayır' }], duration_hours: 1 });
    await assert.rejects(ch.send({}), (e) => e.code === 'MessageEmpty');

    const voters = await msg.poll.answers.get(1).fetchVoters();
    assert.deepEqual(lastReq(server, 'poll.voters'), { message_id: msg.voxnupKey, answer_id: 1 });
    assert.deepEqual(voters.map((u) => u.username), ['ayse']);

    const out = await msg.poll.end();
    assert.equal(out, msg);
    assert.deepEqual(lastReq(server, 'poll.end'), { message_id: msg.voxnupKey });
    assert.equal(msg.poll.resultsFinalized, true);
    assert.deepEqual(msg.poll.answers.map((a) => a.voteCount), [2, 1]);
});

test('v1 olayları: messagePollVoteAdd / messagePollVoteRemove (önbellekte sayım), poll.ended → messageUpdate', async (t) => {
    const { poll } = require('./helpers/fake-v1');
    const got = { add: [], remove: [] };
    const { server, client } = await setup(t, {
        before: (c) => {
            c.on('messagePollVoteAdd', (a, uid) => got.add.push([a, uid]));
            c.on('messagePollVoteRemove', (a, uid) => got.remove.push([a, uid]));
            c.on('messageUpdate', (o, n) => { got.update = [o, n]; });
        },
        clientOptions: { intents: [...INTENTS, GatewayIntentBits.GuildMessagePolls] },
    });
    const msg = client._messageFromV1(message({ id: 'm40', poll: poll({ question: 'q', answers: [{ text: 'a' }, { text: 'b' }] }) }));
    server.event('poll.vote_added', { message_id: 'm40', room_id: 'r1', channel_id: 'g1', user_id: 'u2', answer_id: 2 });
    server.event('poll.vote_added', { message_id: 'm99', room_id: 'r1', channel_id: 'g1', user_id: 'u2', answer_id: 1 });
    server.event('poll.vote_removed', { message_id: 'm40', room_id: 'r1', channel_id: 'g1', user_id: 'u2', answer_id: 2 });
    server.event('poll.ended', { message_id: 'm40', room_id: 'r1', channel_id: 'g1', ended_by: 'u1',
        poll: poll({ question: 'q', answers: [{ text: 'a' }, { text: 'b' }] }, { closed: true, answers: [{ id: 1, text: 'a', count: 4 }, { id: 2, text: 'b', count: 0 }] }) });
    for (let i = 0; i < 50 && !got.update; i++) await sleep(20);
    const [a1, uid] = got.add[0];
    assert.equal(a1.id, 2);
    assert.equal(a1.poll.message, msg);
    assert.equal(uid, client._ids.id('user', 'u2'));
    assert.equal(got.add[1][0].partial, true, 'önbellekte olmayan mesaj: kısmi şık');
    assert.equal(got.remove[0][0].voteCount, 0, 'ekle + kaldır → 0');
    const [old, now] = got.update;
    assert.equal(now, msg);
    assert.equal(old.poll.resultsFinalized, false);
    assert.equal(now.poll.resultsFinalized, true);
    assert.equal(now.poll.answers.get(1).voteCount, 4);
});
