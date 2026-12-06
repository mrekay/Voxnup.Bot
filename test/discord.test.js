'use strict';
/**
 * @voxnup/bot/discord testleri: sahte Voxnup sunucusuna (test/helpers/discord-fake.js) bağlanan
 * gerçek discord.js biçimli botlar. Bot Manager'daki eski Jint katmanının 26 testinin karşılıkları +
 * embed, ESM, çok dosyalı bot, REST deploy betiği, izinler ve kimlik eşlemesi.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const Discord = require('../lib/discord');
const { DiscordFake, userMessage, interaction, BOT_KEY, API_KEY, TOKEN } = require('./helpers/discord-fake');

const {
    Client, GatewayIntentBits, Events, EmbedBuilder, SlashCommandBuilder, PermissionFlagsBits: F, PermissionsBitField,
    MessageFlags, Colors, REST, Routes, Collection, ChannelType, SnowflakeUtil,
} = Discord;

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'voxnup-discord-test-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const INTENTS = [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent];
const PREFIX_RE = /Voxnup'ta henüz desteklenmiyor: /;

async function setup(t, o = {}) {
    const server = await new DiscordFake().listen();
    const stateDir = o.stateDir || tmpDir();
    const client = new Client(Object.assign({ intents: INTENTS }, o.client || {}, {
        voxnup: server.botOptions(Object.assign({ stateDir }, o.voxnup || {})),
    }));
    const warns = [];
    const errors = [];
    client.on('warn', (w) => warns.push(w));
    client.on('error', (e) => errors.push(e));
    if (o.before) o.before(client, server);
    t.after(async () => { await client.destroy().catch(() => { }); await server.close(); });
    if (o.login !== false) await client.login();
    return { server, client, warns, errors, stateDir };
}
/** Olay zinciri ve ağ gidip gelişi bitene kadar bekle. */
async function settle(client, ms = 80) {
    await sleep(ms);
    await client._s.chain;
    await sleep(10);
}
const sent = (server, action) => server.actions.filter((a) => a.action === action).map((a) => a.data);
const last = (server, action) => { const l = sent(server, action); return l[l.length - 1]; };
const uid = (client, key) => client._ids.id('user', key);

// ================================================================== bağlantı
test('ready/clientReady yalnız login sonrası; client.user dolu; Discord token yok sayılır', async (t) => {
    const events = [];
    const { client, warns, server } = await setup(t, {
        login: false,
        before: (c) => {
            c.on('ready', (cl) => events.push('ready:' + cl.user.tag));
            c.on(Events.ClientReady, (cl) => events.push('clientReady:' + cl.user.id));
        },
    });
    await sleep(30);
    assert.deepEqual(events, []);
    assert.equal(client.isReady(), false);
    const r = await client.login('MTA5ODc2NTQzMjE.discord.token');
    assert.equal(typeof r, 'string');
    assert.deepEqual(events, ['clientReady:' + client.user.id, 'ready:zarbot']);
    assert.equal(client.user.bot, true);
    assert.equal(client.user.voxnupKey, BOT_KEY);
    assert.equal(client.isReady(), true);
    assert.ok(client.readyAt instanceof Date);
    assert.match(warns.join('\n'), /Discord token'ı yok sayıldı/);
    assert.equal(server.logins, 1);
});

test("'voxnup.<apiKey>.<token>' biçimli token kimlik olarak kullanılır; intents zorunlu", async (t) => {
    const server = await new DiscordFake().listen();
    const opts = server.botOptions({ stateDir: tmpDir() });
    delete opts.apiKey; delete opts.token;
    const save = { k: process.env.VOXNUP_API_KEY, t: process.env.VOXNUP_TOKEN };
    delete process.env.VOXNUP_API_KEY; delete process.env.VOXNUP_TOKEN;
    const client = new Client({ intents: [], voxnup: opts });
    t.after(async () => {
        await client.destroy(); await server.close();
        if (save.k !== undefined) process.env.VOXNUP_API_KEY = save.k;
        if (save.t !== undefined) process.env.VOXNUP_TOKEN = save.t;
    });
    await assert.rejects(new Client({ intents: [], voxnup: opts }).login(), (e) => e.code === 'TokenInvalid' && /VOXNUP_API_KEY/.test(e.message));
    await client.login(`voxnup.${API_KEY}.${TOKEN}`);
    assert.equal(client.user.voxnupKey, BOT_KEY);
    assert.throws(() => new Client({}), (e) => e.code === 'ClientMissingIntents');
});

// ================================================================== mesajlar
test('messageCreate → reply → edit (ping kalıbı): alıntı, düzenleme, messageUpdate', async (t) => {
    const upd = [];
    const { client, server } = await setup(t, {
        before: (c) => {
            c.on('messageCreate', async (m) => {
                if (m.author.bot || m.content !== '!ping') return;
                const s = await m.reply('Ölçülüyor...');
                await s.edit(`🏓 Pong! ${s.createdTimestamp - m.createdTimestamp} ms`);
            });
            c.on('messageUpdate', (o, n) => upd.push([o.content, n.content]));
        },
    });
    server.broadcast(userMessage('!ping', { message_key: 'M1' }));
    await settle(client, 200);
    const sends = sent(server, 'msg_send');
    assert.equal(sends.length, 2);
    assert.equal(sends[0].room_id, 'r1');
    assert.equal(sends[0].message, 'Ölçülüyor...');
    assert.equal(sends[0].message_key, '');
    assert.equal(sends[0].data.quotation_message_key, 'M1');
    assert.match(sends[1].message, /^🏓 Pong! \d+ ms$/);
    assert.ok(sends[1].message_key, 'düzenleme mevcut mesajın anahtarını taşımalı');
    assert.equal(sends[1].data.quotation_message_key, undefined);
    assert.deepEqual(upd, [['Ölçülüyor...', sends[1].message]]);
});

test('mesaj nesnesi: yazar, üye, kanal, sunucu, etiketler, DM, kendi mesajı', async (t) => {
    const got = [];
    const { client, server } = await setup(t, { before: (c) => c.on('messageCreate', (m) => got.push(m)) });
    server.broadcast(userMessage('merhaba @Zar', { mention_users: [BOT_KEY], mentions: [BOT_KEY, 'u9'] }));
    server.broadcast(userMessage('benim mesajım', { sender_id: BOT_KEY, sender_name: 'Zar', sender_username: 'zarbot' }));
    server.broadcast(userMessage('dm', { room_id: 'dm1', channel_key: '', is_channel: 0 }));
    await settle(client);
    const [m, self, dm] = got;
    assert.equal(m.author.id, uid(client, 'u1'));
    assert.equal(m.author.voxnupKey, 'u1');
    assert.equal(m.author.username, 'ayse');
    assert.equal(m.author.displayName, 'Ayşe');
    assert.equal(m.author.bot, false);
    assert.equal(m.guild.voxnupKey, 'g1');
    assert.equal(m.guildId, m.guild.id);
    assert.equal(m.member.displayName, 'Ayşe');
    assert.equal(m.member.guild, m.guild);
    assert.equal(m.channel.voxnupKey, 'r1');
    assert.equal(m.channel.type, ChannelType.GuildText);
    assert.equal(m.channel.guild, m.guild);
    assert.equal(m.inGuild(), true);
    assert.equal(m.mentions.users.size, 1);
    assert.equal(m.mentions.has(client.user), true);
    assert.equal(m.channel.messages.cache.get(m.id), m);
    assert.equal(self.author.bot, true);
    assert.equal(self.author, client.user);
    assert.equal(dm.guild, null);
    assert.equal(dm.channel.isDMBased(), true);
    assert.equal(dm.channel.type, ChannelType.DM);
    assert.equal(client.guilds.cache.get(m.guild.id), m.guild);
    assert.equal(client.channels.cache.get(m.channel.id), m.channel);
});

test('gönderirken <@id> → @kullanıcıadı, <#id>, <t:..>, maskeli bağlantı ve başlık çevrilir; kod olduğu gibi kalır', async (t) => {
    const { client, server } = await setup(t, {
        before: (c) => c.on('messageCreate', (m) => {
            if (m.author.bot) return;
            m.channel.send(`Selam ${m.author} — [site](https://voxnup.com)\n# Başlık\n\`<@${m.author.id}>\`\n-# alt yazı\n<t:0:d>`);
        }),
    });
    server.broadcast(userMessage('hey'));
    await settle(client);
    const d = new Date(0);
    const pad = (n) => String(n).padStart(2, '0');
    const uidv = uid(client, 'u1');
    assert.equal(last(server, 'msg_send').message,
        `Selam @ayse — site (https://voxnup.com)\n**Başlık**\n\`<@${uidv}>\`\nalt yazı\n${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`);
});

test('messageUpdate / messageDelete / guildCreate / guildMemberAdd / voiceStateUpdate / typingStart', async (t) => {
    const ev = [];
    const { client, server } = await setup(t, {
        client: { intents: [...INTENTS, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessageTyping] },
        before: (c) => {
            c.on('messageUpdate', (o, n) => ev.push(['upd', o.partial, n.content]));
            c.on('messageDelete', (m) => ev.push(['del', m.voxnupKey, m.channel.voxnupKey, m.partial]));
            c.on('guildCreate', (g) => ev.push(['guild', g.voxnupKey, g.name]));
            c.on('guildMemberAdd', (m) => ev.push(['join', m.guild.voxnupKey, m.user.username]));
            c.on('voiceStateUpdate', (o, n) => ev.push(['voice', o.channel && o.channel.voxnupKey, n.channel && n.channel.voxnupKey, n.member.user.voxnupKey, n.channel ? n.channel.type : null]));
            c.on('typingStart', (ty) => ev.push(['typing', ty.user.voxnupKey, ty.channel.voxnupKey]));
        },
    });
    server.broadcast(userMessage('ilk')); // oda → kanal eşlemesi öğrenilsin
    server.broadcast({ operation: 'message_edited', data: { sender_id: 'u1', sender_name: 'Ayşe', room_id: 'r1', channel_key: 'g1', message_key: 'M5', message_text: 'yeni' } });
    server.broadcast({ operation: 'delete_message', data: { message_id: 'M5', room_id: 'r1' } });
    server.broadcast({ operation: 'bot_added_to_channel', data: { channel_key: 'g2', channel_name: 'Oyun Kanalı' } });
    server.broadcast({ operation: 'channel_member_joined', data: { channel_key: 'g1', user_id: 'u2', user: { uid: 'u2', nickname: 'Mehmet', username: 'mehmet' } } });
    server.broadcast({ operation: 'user_joined_to_room', data: { room_id: 'r1', user: { uid: 'u2', nickname: 'Mehmet' } } });
    server.broadcast({ operation: 'user_leaved_to_room', data: { room_id: 'r1', user: { uid: 'u2', nickname: 'Mehmet' } } });
    server.broadcast({ operation: 'typing_start', data: { room_id: 'r1', user_id: 'u1', nickname: 'Ayşe' } });
    await settle(client);
    assert.deepEqual(ev, [
        ['upd', true, 'yeni'],
        ['del', 'M5', 'r1', false],
        ['guild', 'g2', 'Oyun Kanalı'],
        ['join', 'g1', 'mehmet'],
        ['voice', null, 'r1', 'u2', ChannelType.GuildVoice],
        ['voice', 'r1', null, 'u2', null],
        ['typing', 'u1', 'r1'],
    ]);
    // GuildVoiceStates: bilinen kanallar izlenir (ses giriş olayları yalnız izleyenlere gelir)
    assert.deepEqual(sent(server, 'watch_channel').map((d) => d.channel_key).sort(), ['g1', 'g2']);
});

test('ses: member.voice.setChannel / disconnect → move_user / kick_from_room', async (t) => {
    const { client, server } = await setup(t, { client: { intents: [...INTENTS, GatewayIntentBits.GuildVoiceStates] } });
    server.broadcast(userMessage('x'));
    server.broadcast({ operation: 'user_joined_to_room', data: { room_id: 'r1', user: { uid: 'u2', nickname: 'Mehmet' } } });
    await settle(client);
    const guild = client.guilds.cache.find((g) => g.voxnupKey === 'g1');
    const member = guild.members.cache.get(uid(client, 'u2'));
    assert.equal(member.voice.channel.voxnupKey, 'r1');
    const target = client.channels.cache.find((c) => c.voxnupKey === 'r1');
    await member.voice.setChannel(target);
    await member.voice.disconnect();
    assert.deepEqual(last(server, 'move_user'), { user_id: 'u2', room_id: 'r1' });
    assert.equal(last(server, 'kick_from_room').user_id, 'u2');
});

test('gönderim hatası DiscordAPIError olarak reddedilir; boş mesaj ve bulunamayan dosya açık hata', async (t) => {
    const out = [];
    const { client, server } = await setup(t, {
        before: (c) => c.on('messageCreate', async (m) => {
            if (m.author.bot) return;
            for (const f of [() => m.channel.send('selam'), () => m.channel.send(''), () => m.channel.send({ files: ['a.png'] })]) {
                try { await f(); out.push('ok'); } catch (e) { out.push(e.name + ': ' + e.message); }
            }
        }),
    });
    server.failRooms.add('r1');
    server.broadcast(userMessage('x'));
    await settle(client, 200);
    assert.equal(out[0], 'DiscordAPIError: Bu odada mesaj gönderme yetkin yok.');
    assert.match(out[1], /boş mesaj/);
    assert.equal(out[2], 'DiscordAPIError: Dosya bulunamadı: a.png');
});

test('message.delete / channel.bulkDelete → msg_delete', async (t) => {
    const del = [];
    const { client, server } = await setup(t, {
        before: (c) => {
            c.on('messageDelete', (m) => del.push(m.voxnupKey));
            c.on('messageCreate', async (m) => {
                if (m.author.bot || m.content !== '!sil') return;
                await m.delete();
                const n = await m.channel.bulkDelete(1);
                del.push('bulk:' + n.size);
            });
        },
    });
    server.broadcast(userMessage('önceki', { message_key: 'A1' }));
    server.broadcast(userMessage('!sil', { message_key: 'A2' }));
    await settle(client, 250);
    assert.deepEqual(sent(server, 'msg_delete').map((d) => d.message_id), ['A2', 'A1']);
    assert.ok(del.includes('A2') && del.includes('A1') && del.includes('bulk:1'), JSON.stringify(del));
});

// ================================================================== embed
test('EmbedBuilder → gerçek Voxnup embed\'i (renk, alanlar, zaman, işaret çevirisi)', async (t) => {
    const replies = [];
    const { client, server } = await setup(t, {
        before: (c) => c.on('messageCreate', async (m) => {
            if (m.author.bot) return;
            const e = new EmbedBuilder()
                .setColor(Colors.Blurple).setTitle('Merhaba!').setURL('https://voxnup.com')
                .setAuthor({ name: 'Yazar' }).setDescription('deneme yazısı')
                .addFields({ name: 'Yazan', value: `${m.author}`, inline: true }, { name: 'Oda', value: `${m.channel}`, inline: true })
                .setImage('https://cdn.voxnup.com/x.png').setFooter({ text: 'alt bilgi' }).setTimestamp(0);
            replies.push(await m.channel.send({ content: 'üst', embeds: [e, { title: 'Düz nesne', color: 0xff0000 }] }));
        }),
    });
    server.broadcast(userMessage('!embed'));
    await settle(client, 200);
    const s = last(server, 'msg_send');
    assert.equal(sent(server, 'msg_send').length, 1, 'tek mesaj');
    assert.equal(s.message, 'üst');
    assert.equal(s.embeds.length, 2);
    const [e] = s.embeds;
    assert.equal(e.title, 'Merhaba!');
    assert.equal(e.url, 'https://voxnup.com');
    assert.equal(e.color, Colors.Blurple);
    assert.equal(e.author.name, 'Yazar');
    assert.deepEqual(e.fields, [{ name: 'Yazan', value: '@ayse', inline: true }, { name: 'Oda', value: '#genel', inline: true }]); // oda adı kanal bilgisinden
    assert.equal(e.image.url, 'https://cdn.voxnup.com/x.png');
    assert.equal(e.footer.text, 'alt bilgi');
    assert.equal(e.timestamp, new Date(0).toISOString());
    assert.equal(s.embeds[1].color, 0xff0000);
    // Dönen mesaj embed'leri taşır
    assert.equal(replies[0].embeds.length, 2);
    assert.equal(replies[0].embeds[0].title, 'Merhaba!');
    assert.equal(replies[0].embeds[0].data.color, Colors.Blurple);
});

test('EmbedBuilder API: setColor biçimleri, sınırlar, toJSON', () => {
    assert.equal(new EmbedBuilder().setColor('Red').toJSON().color, Colors.Red);
    assert.equal(new EmbedBuilder().setColor('#00ff00').toJSON().color, 0x00ff00);
    assert.equal(new EmbedBuilder().setColor([0, 0, 255]).toJSON().color, 255);
    assert.equal(new EmbedBuilder().setColor(null).toJSON().color, undefined);
    assert.throws(() => new EmbedBuilder().setColor('olmayan-renk'));
    const e = new EmbedBuilder({ title: 'a' }).setFields({ name: 'x', value: 'y' }).spliceFields(0, 1, { name: 'z', value: 'w' });
    assert.deepEqual(e.toJSON().fields.map((f) => [f.name, f.value]), [['z', 'w']]);
    assert.equal(EmbedBuilder.from({ title: 'b' }).data.title, 'b');
});

// ================================================================== slash komutları
test('SlashCommandBuilder → app_commands_set eşlemesi (ready içinde application.commands.set)', async (t) => {
    const cmds = [
        new SlashCommandBuilder().setName('zar').setDescription('Zar atar')
            .addIntegerOption((o) => o.setName('yuz').setDescription('Yüz sayısı').setMinValue(2).setMaxValue(1000)),
        new SlashCommandBuilder().setName('bilgi').setDescription('Kart').addUserOption((o) => o.setName('kisi').setDescription('Kullanıcı')),
        new SlashCommandBuilder().setName('temizle').setDescription('Yönetici').setDefaultMemberPermissions(F.ManageMessages),
    ];
    let result;
    const { client, server } = await setup(t, { before: (c) => c.once(Events.ClientReady, async (cl) => { result = await cl.application.commands.set(cmds); }) });
    await settle(client, 100);
    const set = last(server, 'app_commands_set');
    assert.equal(set.channel_key, undefined);
    assert.deepEqual(set.commands.map((c) => [c.name, c.required_perm || null, c.options.map((o) => [o.name, o.type, o.min, o.max])]), [
        ['zar', null, [['yuz', 'integer', 2, 1000]]],
        ['bilgi', null, [['kisi', 'user', undefined, undefined]]],
        ['temizle', 'manage_messages', []],
    ]);
    assert.ok(result instanceof Collection);
    assert.deepEqual([...result.values()].map((c) => c.name), ['zar', 'bilgi', 'temizle']);
    const fetched = await client.application.commands.fetch();
    assert.equal(fetched.size, 3);
    assert.equal(fetched.find((c) => c.name === 'zar').options[0].type, 4);
});

test('seçenek tipleri, choices, uzunluk sınırları ve yetki → Voxnup komutu', () => {
    const cmd = new SlashCommandBuilder().setName('Ayar').setDescription('Ayar')
        .addStringOption((o) => o.setName('mod').setDescription('Mod').setRequired(true).addChoices({ name: 'Açık', value: 'on' }, { name: 'Kapalı', value: 'off' }).setMaxLength(10))
        .addNumberOption((o) => o.setName('oran').setDescription('Oran').setMinValue(0.5))
        .addBooleanOption((o) => o.setName('gizli').setDescription('Gizli'))
        .addRoleOption((o) => o.setName('rol').setDescription('Rol'))
        .addChannelOption((o) => o.setName('oda').setDescription('Oda').addChannelTypes(ChannelType.GuildText))
        .setDefaultMemberPermissions(F.Administrator);
    const v = Discord.toVoxnupCommand(cmd.toJSON());
    assert.equal(v.name, 'ayar');
    assert.equal(v.required_perm, 'administrator');
    assert.deepEqual(v.options.map((o) => [o.name, o.type, o.required]), [
        ['mod', 'string', true], ['oran', 'number', false], ['gizli', 'boolean', false], ['rol', 'role', false], ['oda', 'room', false],
    ]);
    assert.deepEqual(v.options[0].choices, [{ name: 'Açık', value: 'on' }, { name: 'Kapalı', value: 'off' }]);
    assert.equal(v.options[0].max_length, 10);
    assert.equal(v.options[1].min, 0.5);
    assert.equal(Discord.toVoxnupCommand(new SlashCommandBuilder().setName('m').setDescription('m').setDefaultMemberPermissions(F.ModerateMembers)).required_perm, 'timeout_members');
});

test('Voxnup\'ta olmayan bileşenler ve sınıflar açık Türkçe hata verir; v1 kurucuları çalışır', () => {
    // Alt komut, otomatik tamamlama ve sağ tık komutu Voxnup tanımına çevrilir (eski sunucuda kayıtta reddedilir).
    const sub = Discord.toVoxnupCommand(new SlashCommandBuilder().setName('x').setDescription('x').addSubcommand((s) => s.setName('alt').setDescription('alt')));
    assert.equal(sub.options[0].type, 'subcommand');
    assert.equal(Discord.toVoxnupCommand({ name: 'Profili Gör', type: 2 }).type, 'user');
    for (const C of ['WebhookClient']) {
        assert.throws(() => new Discord[C](), (e) => e.code === 'VOXNUP_UNSUPPORTED' && PREFIX_RE.test(e.message), C);
    }
    assert.throws(() => new Discord.ButtonBuilder().setStyle(Discord.ButtonStyle.Premium), PREFIX_RE);
    for (const C of ['ButtonBuilder', 'ActionRowBuilder', 'StringSelectMenuBuilder', 'ModalBuilder', 'TextInputBuilder',
        'UserSelectMenuBuilder', 'RoleSelectMenuBuilder', 'ChannelSelectMenuBuilder', 'MentionableSelectMenuBuilder', 'PollBuilder']) assert.ok(new Discord[C](), C);
});

test('REST + Routes deploy betiği: istemci yokken geçici bağlantıyla kaydeder, kanal kapsamı ve bilinmeyen kimlik', async (t) => {
    const server = await new DiscordFake().listen();
    const save = { ...process.env };
    t.after(async () => { process.env = save; await server.close(); });
    Object.assign(process.env, {
        VOXNUP_API_KEY: API_KEY, VOXNUP_TOKEN: TOKEN, VOXNUP_API_BASE_URL: server.apiBaseUrl, VOXNUP_WS_URL: server.wsUrl, VOXNUP_STATE_DIR: tmpDir(),
    });
    const commands = [new SlashCommandBuilder().setName('ping').setDescription('Pong!').toJSON()];
    const rest = new REST({ version: '10' }).setToken('discord-token-yok-sayilir');
    const origWarn = console.warn;
    const warned = [];
    console.warn = (...a) => warned.push(a.join(' '));
    let data;
    let data2;
    try {
        // Voxnup kanal anahtarı doğrudan verilebilir
        data = await rest.put(Routes.applicationGuildCommands('123', 'g7'), { body: commands });
        // Botun bilmediği (Discord) sunucu kimliği: uyarı + genel kayıt
        data2 = await rest.put(Routes.applicationGuildCommands('123', '1098765432109876543'), { body: commands });
    } finally { console.warn = origWarn; }
    assert.deepEqual(sent(server, 'app_commands_set').map((d) => d.channel_key), ['g7', undefined]);
    assert.equal(data.length, 1);
    assert.equal(data[0].name, 'ping');
    assert.equal(data[0].type, 1);
    assert.match(data[0].id, /^\d{17,20}$/);
    assert.equal(data2[0].guild_id, undefined);
    assert.match(warned.join('\n'), /bilinmeyen kanal \(sunucu\) kimliği 1098765432109876543/);
    assert.equal(server.logins, 2);
    assert.equal(server.logouts, 2, 'geçici bağlantı kapatılmalı');
    const got = await rest.get(Routes.applicationGuildCommands('123', 'g7'));
    assert.deepEqual(got.map((c) => c.name), ['ping']);
    await assert.rejects(rest.get(Routes.channelMessages('1')), PREFIX_RE);
});

test('REST: aynı süreçteki hazır Client kullanılır (ek giriş yok); client.rest de çalışır', async (t) => {
    const { client, server } = await setup(t);
    server.broadcast(userMessage('x'));
    await settle(client);
    const guild = client.guilds.cache.first();
    const body = [new SlashCommandBuilder().setName('a').setDescription('a').toJSON()];
    const r = await new REST().setToken('x').put(Routes.applicationGuildCommands(client.user.id, guild.id), { body });
    await client.rest.put(Routes.applicationCommands(client.application.id), { body });
    assert.equal(server.logins, 1);
    assert.deepEqual(sent(server, 'app_commands_set').map((d) => d.channel_key), ['g1', undefined]);
    assert.equal(r[0].guild_id, guild.id);
    assert.equal(guild.commands.cache.size, 1);
});

// ================================================================== etkileşimler
test('interaction.reply + seçenekler; ephemeral: flags: MessageFlags.Ephemeral ve getUser', async (t) => {
    const { client, server } = await setup(t, {
        before: (c) => c.on(Events.InteractionCreate, async (i) => {
            if (!i.isChatInputCommand()) return;
            if (i.commandName === 'zar') {
                const faces = i.options.getInteger('yuz') ?? 6;
                await i.reply(`🎲 ${Math.floor(Math.random() * faces) + 1} (1-${faces})`);
            } else if (i.commandName === 'bilgi') {
                const user = i.options.getUser('kisi') ?? i.user;
                await i.reply({ embeds: [new EmbedBuilder().setTitle(user.displayName).addFields({ name: 'Kullanıcı adı', value: user.username })], flags: MessageFlags.Ephemeral });
            }
        }),
    });
    server.broadcast(interaction('zar', [{ name: 'yuz', type: 'integer', value: 20 }]));
    await settle(client);
    let r = last(server, 'interaction_respond');
    assert.equal(r.type, 'reply');
    assert.equal(r.ephemeral, undefined);
    assert.match(r.content, /^🎲 \d+ \(1-20\)$/);
    server.broadcast(interaction('bilgi', [{ name: 'kisi', type: 'user', value: 'u7' }], {
        resolved: { users: { u7: { id: 'u7', nickname: 'Zeynep', username: 'zeynep', is_bot: 0 } } },
    }));
    await settle(client);
    r = last(server, 'interaction_respond');
    assert.equal(r.ephemeral, true);
    assert.equal(r.embeds[0].title, 'Zeynep');
    assert.equal(r.embeds[0].fields[0].value, 'zeynep');
});

test('deferReply({ ephemeral }) + editReply → defer sonra reply', async (t) => {
    const { client, server } = await setup(t, {
        before: (c) => c.on('interactionCreate', async (i) => {
            await i.deferReply({ ephemeral: true });
            await i.editReply('🧹 tamam');
        }),
    });
    server.broadcast(interaction('temizle'));
    await settle(client);
    const rs = sent(server, 'interaction_respond');
    assert.deepEqual(rs.map((x) => [x.type, !!x.ephemeral]), [['defer', true], ['reply', true]]);
    assert.equal(rs[1].content, '🧹 tamam');
});

test('interaction durum kuralları: çift reply hata, followUp, editReply, options getter\'ları', async (t) => {
    const out = {};
    const { client, server } = await setup(t, {
        before: (c) => c.on('interactionCreate', async (i) => {
            out.str = i.options.getString('metin');
            out.int = i.options.getInteger('sayi');
            out.bool = i.options.getBoolean('evet');
            out.missing = i.options.getString('yok');
            out.room = i.options.getChannel('oda').name;
            out.role = i.options.getRole('rol').name;
            try { i.options.getString('yok', true); } catch (e) { out.reqErr = e.message; }
            out.guild = i.guild.voxnupKey; out.channel = i.channel.voxnupKey; out.user = i.user.username;
            out.isCmd = i.isChatInputCommand() && !i.isButton() && i.isRepliable();
            try { await i.editReply('erken'); } catch (e) { out.notReplied = e.code; }
            await i.reply({ content: 'ilk' });
            try { await i.reply('ikinci'); } catch (e) { out.dupErr = e.code; }
            await i.followUp({ content: 'takip', ephemeral: true });
            await i.editReply('düzenlendi');
            out.replied = i.replied;
        }),
    });
    server.broadcast(interaction('test', [
        { name: 'metin', type: 'string', value: 'abc' }, { name: 'sayi', type: 'integer', value: 7 },
        { name: 'evet', type: 'boolean', value: true }, { name: 'oda', type: 'room', value: 'r5' }, { name: 'rol', type: 'role', value: 'R1' },
    ], { resolved: { roles: { R1: { id: 'R1', name: 'Moderatör', color: '#ff0000' } }, rooms: { r5: { id: 'r5', name: 'genel', type: 0 } } } }));
    await settle(client, 200);
    assert.deepEqual(out, {
        str: 'abc', int: 7, bool: true, missing: null, room: 'genel', role: 'Moderatör',
        reqErr: '@voxnup/bot/discord: zorunlu seçenek "yok" bulunamadı',
        guild: 'g1', channel: 'r1', user: 'ayse', isCmd: true, notReplied: 'InteractionNotReplied', dupErr: 'InteractionAlreadyReplied', replied: true,
    });
    const rs = sent(server, 'interaction_respond');
    assert.deepEqual(rs.map((x) => [x.type, x.content, !!x.ephemeral]), [['reply', 'ilk', false], ['followup', 'takip', true]]);
    const edit = last(server, 'msg_send');
    assert.equal(edit.message, 'düzenlendi');
    assert.equal(edit.message_key, 'im1');
});

test('dinleyici yoksa etkileşim gizli hata yanıtı alır', async (t) => {
    const { client, server } = await setup(t);
    server.broadcast(interaction('yok'));
    await settle(client);
    const r = last(server, 'interaction_respond');
    assert.equal(r.ephemeral, true);
    assert.match(r.content, /karşılamıyor/);
});

// ================================================================== yetkiler
test('izin eşlemesi: Voxnup perms → PermissionFlagsBits ve geri', () => {
    const p = PermissionsBitField.fromVoxnup({ perms: ['manage_messages', 'timeout_members', 'block_members'] });
    assert.equal(p.has(F.ManageMessages), true);
    assert.equal(p.has(F.ModerateMembers), true);
    assert.equal(p.has(F.BanMembers), true);
    assert.equal(p.has('BanMembers'), true);
    assert.equal(p.has(F.KickMembers), false);
    assert.equal(p.has([F.ManageMessages, F.KickMembers]), false);
    assert.equal(p.any([F.ManageMessages, F.KickMembers]), true);
    assert.equal(p.has(F.Administrator), false);
    assert.deepEqual(p.missing([F.ManageMessages, F.KickMembers]), ['KickMembers']);
    const admin = PermissionsBitField.fromVoxnup({ isAdmin: true, perms: [] });
    assert.equal(admin.has(F.KickMembers), true);
    assert.equal(admin.has(F.UseExternalEmojis), true);
    const owner = PermissionsBitField.fromVoxnup({ isOwner: true });
    assert.equal(owner.has(F.Administrator), true);
    assert.equal(PermissionsBitField.fromVoxnup({ isMember: false, perms: ['manage_messages'] }).bitfield, 0n);
    assert.equal(PermissionsBitField.toVoxnupPerm(F.ModerateMembers), 'timeout_members');
    assert.equal(PermissionsBitField.toVoxnupPerm(F.KickMembers), 'kick_confirm_reject_members');
    assert.equal(PermissionsBitField.toVoxnupPerm(F.KickMembers | F.Administrator), 'administrator');
    const w = [];
    assert.equal(PermissionsBitField.toVoxnupPerm(F.UseExternalEmojis, (m) => w.push(m)), 'administrator');
    assert.match(w[0], /yalnız yöneticilere/);
    assert.equal(new PermissionsBitField([F.SendMessages, 'ViewChannel']).toArray().sort().join(), 'SendMessages,ViewChannel');
});

test('komut gibi mesajda üye yetkileri önceden yüklenir (!yetki)', async (t) => {
    const out = [];
    const { client, server } = await setup(t, {
        before: (c, s) => {
            s.setPerms('g1', 'u1', { perms: ['manage_messages'] });
            s.setPerms('g1', 'u2', { perms: ['send_messages'] });
            c.on('messageCreate', (m) => { if (!m.author.bot) out.push(m.member.permissions.has(F.ManageMessages)); });
        },
    });
    server.broadcast(userMessage('!yetki'));
    server.broadcast(userMessage('!yetki', { sender_id: 'u2', sender_name: 'Mehmet', sender_username: 'mehmet' }));
    await settle(client, 150);
    assert.deepEqual(out, [true, false]);
    assert.deepEqual(sent(server, 'get_member_perms').map((d) => [d.channel_key, d.user_id]), [['g1', 'u1'], ['g1', 'u2']]);
});

test('düz sohbet mesajında yetki yüklenmez; permissions açık hata, member.fetch() yükler', async (t) => {
    const out = {};
    const { client, server } = await setup(t, {
        before: (c, s) => {
            s.setPerms('g1', 'u1', { perms: ['kick_confirm_reject_members'] });
            c.on('messageCreate', async (m) => {
                if (m.author.bot) return;
                try { m.member.permissions; } catch (e) { out.err = e.code; }
                await m.member.fetch();
                out.has = m.member.permissions.has(F.KickMembers);
                const other = await m.guild.members.fetch(uid(c, 'u1'));
                out.same = other === m.member;
            });
        },
    });
    server.broadcast(userMessage('merhaba herkese'));
    await settle(client, 150);
    assert.deepEqual(out, { err: 'VOXNUP_PERMS_NOT_LOADED', has: true, same: true });
    assert.equal(sent(server, 'get_member_perms').length, 1, 'yetkiler kısa süre önbellekte tutulur');
});

test('prefetchPermissions: all / none', async (t) => {
    const a = await setup(t, { voxnup: { prefetchPermissions: 'all' } });
    a.server.broadcast(userMessage('düz mesaj'));
    await settle(a.client);
    assert.equal(sent(a.server, 'get_member_perms').length, 1);
    const b = await setup(t, { voxnup: { prefetchPermissions: 'none' } });
    b.server.broadcast(userMessage('!komut'));
    await settle(b.client);
    assert.equal(sent(b.server, 'get_member_perms').length, 0);
});

test('etkileşimde memberPermissions hazır; yetki hatası boş izin sayılır', async (t) => {
    const out = [];
    const { client, server } = await setup(t, {
        before: (c, s) => {
            s.setPerms('g1', 'u1', { is_owner: 1 });
            s.setPerms('g1', 'u3', { error: 'Yetki yok' });
            c.on('interactionCreate', (i) => { out.push(i.memberPermissions.has(F.ManageGuild)); i.reply('ok'); });
        },
    });
    server.broadcast(interaction('a'));
    server.broadcast(interaction('b', [], { user: { uid: 'u3', id: 'u3', nickname: 'X', username: 'x' } }));
    await settle(client, 150);
    assert.deepEqual(out, [true, false]);
});

// ================================================================== moderasyon, durum
test('setPresence / setActivity → usr_activity + update_presence; timeout → timeout_user (kanal anahtarıyla)', async (t) => {
    const results = [];
    const { client, server } = await setup(t, {
        before: (c) => {
            c.once('ready', () => { c.user.setPresence({ status: 'dnd', activities: [{ name: 'Satranç' }] }); });
            c.on('messageCreate', async (m) => {
                if (m.author.bot) return;
                const r = await m.member.timeout(5 * 60 * 1000, 'spam');
                results.push(r === m.member);
                await m.member.timeout(null);
                results.push('kaldırıldı');
            });
        },
    });
    await settle(client);
    assert.deepEqual(last(server, 'usr_activity'), { status: 3 });
    assert.equal(last(server, 'update_presence').presence_text, 'Satranç');
    server.broadcast(userMessage('spam'));
    await settle(client, 150);
    assert.deepEqual(last(server, 'timeout_user'), { channel_key: 'g1', user_id: 'u1', seconds: 300, reason: 'spam' });
    assert.deepEqual(last(server, 'remove_timeout'), { channel_key: 'g1', user_id: 'u1' });
    assert.deepEqual(results, [true, 'kaldırıldı']);
});

test('desteklenmeyen API\'ler "Voxnup\'ta henüz desteklenmiyor: …" ile reddeder', async (t) => {
    const out = [];
    const { client, server } = await setup(t, {
        before: (c) => c.on('messageCreate', async (m) => {
            if (m.author.bot) return;
            const calls = [
                () => m.react('🎉'), () => m.guild.members.search({ query: 'a' }), () => m.member.setNickname('x'), () => m.guild.fetchAuditLogs(),
                () => m.guild.members.prune(), () => m.pin(), () => m.guild.invites.fetch(), () => m.guild.rulesChannel,
                () => m.channel.send({ components: [{}] }), () => c.user.setUsername('x'),
            ];
            for (const f of calls) {
                try { await f(); out.push('ok'); } catch (e) { out.push(e.message); }
            }
        }),
    });
    server.broadcast(userMessage('x'));
    await settle(client, 150);
    assert.equal(out.length, 10);
    for (const msg of out) assert.match(msg, /^Voxnup'ta henüz desteklenmiyor: /);
    assert.match(out[1], /members\.fetch\(\{ query \}\)/);
});

test('Collection yardımcıları', () => {
    const c = new Collection([['a', 1], ['b', 2], ['c', 3]]);
    assert.equal(c.first(), 1);
    assert.deepEqual(c.first(2), [1, 2]);
    assert.equal(c.last(), 3);
    assert.deepEqual([...c.filter((v) => v > 1).keys()], ['b', 'c']);
    assert.ok(c.filter(() => true) instanceof Collection);
    assert.deepEqual(c.map((v) => v * 2), [2, 4, 6]);
    assert.equal(c.find((v) => v === 2), 2);
    assert.equal(c.reduce((a, v) => a + v, 0), 6);
    assert.equal(c.at(-1), 3);
    const [even, odd] = c.partition((v) => v % 2 === 0);
    assert.deepEqual([[...even.values()], [...odd.values()]], [[2], [1, 3]]);
    assert.equal(c.ensure('d', () => 4), 4);
    assert.ok(new Collection() instanceof Map);
});

test('formatters Discord ile aynı çıktıyı verir', () => {
    assert.equal(Discord.bold('a'), '**a**');
    assert.equal(Discord.userMention('1'), '<@1>');
    assert.equal(Discord.time(new Date(1000), 'R'), '<t:1:R>');
    assert.equal(Discord.codeBlock('js', 'x'), '```js\nx\n```');
    assert.equal(Discord.hyperlink('a', 'https://b'), '[a](https://b)');
});

// ================================================================== tepkiler
test('tepkiler (eski sunucu, message_reaction yok): update_message farkı, reaction_added, react() öğrenilen emojiyle', async (t) => {
    const ev = [];
    let ownMsg;
    const { client, server } = await setup(t, {
        client: { intents: [...INTENTS, GatewayIntentBits.GuildMessageReactions] },
        before: (c) => {
            c.on('messageReactionAdd', (r, u) => ev.push(['add', r.emoji.name, r.message.voxnupKey, r.message.partial, u.voxnupKey]));
            c.on('messageReactionRemove', (r, u) => ev.push(['rem', r.emoji.name, r.message.voxnupKey, u.voxnupKey]));
            c.on('messageCreate', async (m) => { if (!m.author.bot && m.content === 'oy') ownMsg = await m.channel.send('Oylama'); });
        },
    });
    server.broadcast(userMessage('oy', { message_key: 'Q1' }));
    await settle(client, 150);
    // Bilinmeyen emoji: açık hata
    await assert.rejects(ownMsg.react('👍'), PREFIX_RE);
    // Eski yol yeni sunucunun message_reaction'ını kısa süre bekler (çift olay olmasın).
    server.userReact('Q1', 'r1', 'u2', 'e1', '👍');
    await settle(client, 400);
    server.userReact('Q1', 'r1', 'u2', 'e1', '👍');
    await settle(client, 400);
    // Önbellekte olmayan (eski) bot mesajı: yalnız sahibine gelen reaction_added
    server.broadcast({ operation: 'reaction_added', data: { room_id: 'r1', channel_key: 'g1', message_id: 'OLD1', emoji: '🎉', custom: null, user: { key: 'u1', nickname: 'Ayşe' } } });
    await settle(client, 400);
    assert.deepEqual(ev, [
        ['add', '👍', 'Q1', false, 'u2'],
        ['rem', '👍', 'Q1', 'u2'],
        ['add', '🎉', 'OLD1', true, 'u1'],
    ]);
    // 👍'nin Voxnup anahtarı (e1) öğrenildi: bot artık tepki verebilir
    const reaction = await ownMsg.react('👍');
    assert.deepEqual(last(server, 'addEmoji'), { message_id: ownMsg.voxnupKey, room_id: 'r1', emoji_id: 'e1' });
    assert.equal(reaction.emoji.name, '👍');
    await settle(client);
    assert.equal(ownMsg.reactions.cache.first().count, 1);
    assert.equal(ownMsg.reactions.cache.first().me, true);
});

// ================================================================== bot protokolü (kanallar, üyeler, geçmiş, moderasyon)
test('ready öncesi kanallar dolu: odalar, kategoriler, roller, memberCount, ownerId, kendi üye kaydı', async (t) => {
    const { client } = await setup(t);
    const g = client.guilds.cache.find((x) => x.voxnupKey === 'g1');
    assert.ok(g, 'g1 önbellekte');
    assert.equal(g.name, 'Lonca');
    assert.equal(g.memberCount, 3);
    assert.equal(g.ownerId, uid(client, 'owner1'));
    const text = g.channels.cache.find((c) => c.voxnupKey === 'r1');
    const voice = g.channels.cache.find((c) => c.voxnupKey === 'v1');
    const cat = g.channels.cache.find((c) => c.voxnupKey === 'cat1');
    const thread = client.channels.cache.find((c) => c.voxnupKey === 't1');
    assert.deepEqual([text.type, text.name, text.topic, text.position, text.parentId], [ChannelType.GuildText, 'genel', 'konu', 0, cat.id]);
    assert.deepEqual([voice.type, voice.userLimit, voice.joinable], [ChannelType.GuildVoice, 10, true]);
    assert.equal(cat.type, ChannelType.GuildCategory);
    assert.deepEqual(cat.children.cache.map((c) => c.voxnupKey).sort(), ['r1', 'v1']);
    assert.deepEqual([thread.isThread(), thread.parentId, thread.messageCount], [true, text.id, 2]);
    const mod = g.roles.cache.find((r) => r.name === 'Mod');
    assert.deepEqual([mod.position, mod.hoist, mod.hexColor], [5, true, '#ff0000']);
    assert.ok(mod.permissions.has(F.KickMembers) && mod.permissions.has(F.BanMembers) && !mod.permissions.has(F.ManageMessages));
    assert.equal(g.roles.everyone.position, 0);
    assert.equal(g.roles.highest, mod);
    const me = g.members.me;
    assert.ok(me.roles.cache.has(mod.id) && me.roles.cache.has(g.id));
    assert.equal(me.roles.highest, mod);
    assert.ok(me.permissions.has(F.KickMembers));
});

test('members.fetch(): sayfalı liste, tek üye kaydı (takma ad, katılma, roller), kickable', async (t) => {
    const { client, server } = await setup(t);
    server.proto.members.push(...Array.from({ length: 1205 }, (_, i) => ({ user_id: 'x' + i, nickname: 'X' + i, username: 'x' + i, display_name: 'X' + i,
        channel_nickname: null, photo: '', is_bot: false, is_owner: false, joined_at: null, roles: [], status: 0, status_text: '' })));
    const g = client.guilds.cache.find((x) => x.voxnupKey === 'g1');
    const all = await g.members.fetch();
    assert.equal(all.size, 1208);
    assert.equal(sent(server, 'channel_members_get').length, 2, '1000 + 208');
    assert.equal(g.memberCount, 1208);
    const zar = all.get(uid(client, BOT_KEY));
    assert.equal(zar.displayName, 'Zarcı');
    const sahip = all.get(uid(client, 'owner1'));
    assert.equal(sahip.joinedAt.toISOString(), '2025-01-01T00:00:00.000Z');
    assert.equal(sahip.kickable, false, 'sahip atılamaz');
    const x1 = all.get(uid(client, 'x1'));
    assert.equal(x1.kickable, true);
    assert.equal(x1.bannable, true);
    // query: yüklenen listede arama
    const found = await g.members.fetch({ query: 'x12' });
    assert.ok(found.size >= 1 && found.every((m) => m.user.username.startsWith('x12')));
    // tek üye: yetki + kayıt
    const one = await g.members.fetch(uid(client, BOT_KEY));
    assert.deepEqual(one.roles.cache.map((r) => r.name).sort(), ['@everyone', 'Mod']);
    server.proto.denyMembers = true;
    await assert.rejects(g.members.fetch({ force: true, limit: 5 }), (e) => e.name === 'DiscordAPIError' && /Kanal Bilgilerini Görüntüle/.test(e.message));
});

test('channel.messages.fetch: limit/before, tek mesaj, ekler ve tepkiler; message.fetch()', async (t) => {
    const { client } = await setup(t);
    const ch = client.channels.cache.find((c) => c.voxnupKey === 'r1');
    const list = await ch.messages.fetch({ limit: 2 });
    assert.deepEqual(list.map((m) => m.content), ['en yeni', 'dosyalı']);
    const [a, b] = [list.first(), list.at(1)];
    assert.equal(a.author.username, 'ayse');
    assert.equal(a.createdAt.toISOString(), '2026-06-01T00:05:00.000Z');
    assert.equal(a.reactions.cache.first().count, 1);
    assert.equal(b.attachments.first().name, 'resim.png');
    assert.equal(b.attachments.first().url, 'https://cdn.example/attachments/r1?i=x');
    assert.equal(b.attachments.first().contentType, 'image/png');
    assert.equal(b.author.id, client.user.id);
    const older = await ch.messages.fetch({ before: b.id, limit: 10 });
    assert.deepEqual(older.map((m) => m.content), ['üç', 'iki', 'bir']);
    const one = await ch.messages.fetch(older.first().id);
    assert.equal(one, older.first(), 'önbellekten');
    const fresh = await ch.messages.fetch({ message: older.first().id, force: true });
    assert.equal(fresh.content, 'üç');
    assert.ok(ch.messages.cache.size >= 5);
});

test('kick / ban / unban / bans.fetch; guildMemberRemove ve guildBanAdd; bot çıkarılınca guildDelete', async (t) => {
    const ev = [];
    const { client, server } = await setup(t, {
        client: { intents: [...INTENTS, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildModeration] },
        before: (c) => {
            c.on('guildMemberRemove', (m) => ev.push(['remove', m.user.voxnupKey, m.guild.voxnupKey]));
            c.on('guildBanAdd', (b) => ev.push(['banAdd', b.user.voxnupKey]));
            c.on('guildDelete', (g) => ev.push(['guildDelete', g.voxnupKey]));
        },
    });
    const g = client.guilds.cache.find((x) => x.voxnupKey === 'g1');
    const user1 = await g.members.fetch(uid(client, 'user1'));
    await user1.kick('kural');
    assert.deepEqual(last(server, 'channel_member_kick'), { channel_key: 'g1', user_id: 'user1', req_id: last(server, 'channel_member_kick').req_id });
    await settle(client);
    assert.deepEqual(ev.shift(), ['remove', 'user1', 'g1']);
    assert.equal(g.memberCount, 2);
    assert.equal(g.members.cache.has(uid(client, 'user1')), false);
    await assert.rejects(g.members.kick(uid(client, 'owner1')), (e) => e.name === 'DiscordAPIError' && /yetkiniz yok/.test(e.message));
    await g.members.ban(uid(client, 'u1'), { reason: 'spam', deleteMessageSeconds: 60 });
    assert.equal(last(server, 'channel_member_ban').reason, 'spam');
    const bans = await g.bans.fetch();
    assert.deepEqual(bans.map((b) => [b.user.voxnupKey, b.reason]), [['u1', 'spam']]);
    assert.equal((await g.bans.fetch(uid(client, 'u1'))).reason, 'spam');
    await g.bans.remove(uid(client, 'u1'));
    assert.equal(last(server, 'channel_member_unban').user_id, 'u1');
    await assert.rejects(g.bans.fetch(uid(client, 'u1')), (e) => e.code === 'UnknownBan');
    // atılan üye (kanal üyesi değilse olay yok); başka biri yasaklanınca guildMemberRemove + guildBanAdd
    server.broadcast({ operation: 'channel_member_left', data: { channel_key: 'g1', user_id: 'u9', user: { uid: 'u9', nickname: 'Dokuz' }, kind: 'ban', moderator_id: 'owner1' } });
    await settle(client);
    assert.deepEqual(ev.splice(0), [['remove', 'u9', 'g1'], ['banAdd', 'u9']]);
    // bot kanaldan çıkarıldı
    server.broadcast({ operation: 'channel_member_left', data: { channel_key: 'g1', user_id: BOT_KEY, kind: 'kick' } });
    await settle(client);
    assert.deepEqual(ev, [['guildDelete', 'g1']]);
    assert.equal(client.guilds.cache.has(g.id), false);
});

test('dosya eki: channel.send({ files }) ve AttachmentBuilder; yükleme hatası DiscordAPIError', async (t) => {
    const dir = tmpDir();
    fs.writeFileSync(path.join(dir, 'rapor.txt'), 'rapor içeriği');
    const { client, server } = await setup(t, { voxnup: { assetsDir: dir } });
    const ch = client.channels.cache.find((c) => c.voxnupKey === 'r1');
    const m = await ch.send({ content: 'ekler', files: ['rapor.txt', new Discord.AttachmentBuilder(Buffer.from('abc'), { name: 'veri.bin' }), { attachment: Buffer.from('x'), name: 'a.png' }] });
    assert.equal(m.content, 'ekler');
    const up = server.uploads[0];
    assert.equal(up.room, 'r1');
    assert.deepEqual(up.files.map((f) => [f.name, f.contentType]), [['rapor.txt', 'text/plain'], ['veri.bin', 'application/octet-stream'], ['a.png', 'image/png']]);
    assert.deepEqual(last(server, 'msg_send').data.files.map((f) => f.file_name_real), ['rapor.txt', 'veri.bin', 'a.png']);
    // yalnız dosya (metinsiz)
    await ch.send({ files: [new Discord.AttachmentBuilder(Buffer.from('z')).setName('z.txt')] });
    assert.equal(server.uploads[1].files[0].name, 'z.txt');
    server.uploads.length = 0;
    const yasak = client._channel('yasak', { guildKey: 'g1' });
    await assert.rejects(yasak.send({ files: [Buffer.from('a')] }), (e) => e.name === 'DiscordAPIError' && /yetkiniz yok/.test(e.message));
    // gelen mesajın ekleri (canlı new_message files alanı)
    let got;
    client.on('messageCreate', (x) => { if (!x.author.bot) got = x; });
    server.broadcast(userMessage('bak', { files: [{ file_id: 'z9', file_name_real: 'foto.jpg', file_size: 5, file_type: 'image/jpeg', url: 'https://cdn.example/f' }] }));
    await settle(client);
    assert.deepEqual([got.attachments.size, got.attachments.first().name, got.attachments.first().url], [1, 'foto.jpg', 'https://cdn.example/f']);
});

test('tepkiler (yeni sunucu): message_reaction kim/ne bilgisiyle; update_message farkı çift olay üretmez', async (t) => {
    const ev = [];
    const { client, server } = await setup(t, {
        client: { intents: [...INTENTS, GatewayIntentBits.GuildMessageReactions] },
        before: (c) => {
            c.on('messageReactionAdd', (r, u) => ev.push(['add', r.emoji.name, r.message.voxnupKey, u.voxnupKey]));
            c.on('messageReactionRemove', (r, u) => ev.push(['rem', r.emoji.name, r.message.voxnupKey, u.voxnupKey]));
        },
    });
    server.broadcast(userMessage('oy', { message_key: 'Q2' }));
    await settle(client);
    const rx = (added) => ({ operation: 'message_reaction', data: { room_id: 'r1', channel_key: 'g1', message_id: 'Q2', user_id: 'u2',
        user: { id: 'u2', nickname: 'Mehmet', username: 'mehmet', is_bot: false }, emoji: '👍', emoji_key: 'e1', custom: null, added } });
    server.userReact('Q2', 'r1', 'u2', 'e1', '👍'); // update_message (önce)
    server.broadcast(rx(true));                     // sonra message_reaction
    await settle(client, 400);
    server.userReact('Q2', 'r1', 'u2', 'e1', '👍');
    server.broadcast(rx(false));
    // eski (önbellekte olmayan) mesaja tepki: kısmi mesaj
    server.broadcast({ operation: 'message_reaction', data: { room_id: 'r1', channel_key: 'g1', message_id: 'ESKI', user_id: 'u3', user: { id: 'u3' }, emoji: '🎉', emoji_key: 'e2', custom: null, added: true } });
    await settle(client, 400);
    assert.deepEqual(ev, [['add', '👍', 'Q2', 'u2'], ['rem', '👍', 'Q2', 'u2'], ['add', '🎉', 'ESKI', 'u3']]);
    assert.equal(client._emojiKeys.get('🎉'), 'e2', 'emoji anahtarı öğrenildi');
});

// ================================================================== kimlik eşlemesi
test('kimlik eşlemesi: belirlenimci 19 haneli snowflake, tür etiketi, kalıcı tablo ve ham anahtar', async (t) => {
    const stateDir = tmpDir();
    const { client, server } = await setup(t, { stateDir });
    server.broadcast(userMessage('x'));
    server.broadcast({ operation: 'bot_added_to_channel', data: { channel_key: 'g2', channel_name: 'Oyun' } });
    await settle(client);
    const u = uid(client, 'u1');
    assert.match(u, /^\d{19}$/);
    assert.equal(u, new (require('../lib/discord/util/snowflake').IdRegistry)().id('user', 'u1'), 'aynı anahtar her zaman aynı kimlik');
    assert.notEqual(new (require('../lib/discord/util/snowflake').IdRegistry)().id('guild', 'u1'), u, 'tür kimliğe karışır');
    assert.equal(require('../lib/discord/util/snowflake').typeOf(u), 'user');
    assert.ok(SnowflakeUtil.timestampFrom(u) >= Date.UTC(2026, 0, 1));
    const g1 = client.guilds.cache.find((g) => g.voxnupKey === 'g1');
    assert.equal(g1.roles.everyone.id, g1.id);
    // ham Voxnup anahtarı da kabul edilir
    assert.equal((await client.channels.fetch('r1')).id, client.channels.cache.find((c) => c.voxnupKey === 'r1').id);
    assert.equal((await client.users.fetch(u)).username, 'ayse');
    await assert.rejects(client.users.fetch('1098765432109876543'), (e) => e.code === 'VOXNUP_UNKNOWN_ID');
    // Kalıcı tablo: yeni oturumda kanallar ve odalar önbelleğe geri gelir
    await client.destroy();
    const c2 = new Client({ intents: INTENTS, voxnup: server.botOptions({ stateDir }) });
    t.after(() => c2.destroy());
    await c2.login();
    assert.deepEqual(c2.guilds.cache.map((g) => [g.voxnupKey, g.name]).sort(), [['g1', 'Lonca'], ['g2', 'Oyun']]);
    const room = c2.channels.cache.find((c) => c.voxnupKey === 'r1');
    assert.equal(room.guild.voxnupKey, 'g1');
    assert.equal((await c2.users.fetch(u)).username, 'ayse');
});

// ================================================================== ESM, çok dosyalı bot
test('ESM: import aynı modülü verir (adlandırılmış + varsayılan dışa aktarım)', async () => {
    const esm = await import('../lib/discord/index.mjs');
    assert.equal(esm.Client, Client);
    assert.equal(esm.default, Discord);
    assert.equal(esm.version, '14.22.1');
    for (const k of Object.keys(Discord)) if (k !== 'default') assert.ok(k in esm, 'ESM dışa aktarımında eksik: ' + k);
    // Paket adıyla (exports) içe aktarma
    const out = await new Promise((resolve, reject) => {
        const p = spawn(process.execPath, ['--input-type=module', '-e',
            "import { Client, EmbedBuilder } from '@voxnup/bot/discord'; import D from '@voxnup/bot/discord'; console.log([typeof Client, D.Client === Client, new EmbedBuilder().setTitle('x').data.title].join(' '))"],
        { cwd: path.join(__dirname, '..') });
        let s = '';
        p.stdout.on('data', (d) => { s += d; });
        p.stderr.on('data', (d) => { s += d; });
        p.on('exit', (code) => (code === 0 ? resolve(s.trim()) : reject(new Error(s))));
    });
    assert.equal(out, 'function true x');
});

function runNode(file, env, onLine) {
    const p = spawn(process.execPath, [file], { cwd: path.dirname(file), env: Object.assign({}, process.env, env) });
    let out = '';
    const on = (d) => {
        out += d;
        if (onLine) for (const l of String(d).split(/\r?\n/)) if (l) onLine(l);
    };
    p.stdout.on('data', on);
    p.stderr.on('data', on);
    p.done = new Promise((resolve) => p.on('exit', (code) => resolve({ code, out })));
    return p;
}

test('çok dosyalı rehber botu (examples/discord): deploy-commands.js + index.js ayrı süreçlerde', async (t) => {
    const server = await new DiscordFake().listen();
    const dir = path.join(__dirname, '..', 'examples', 'discord');
    const env = {
        VOXNUP_API_KEY: API_KEY, VOXNUP_TOKEN: TOKEN, VOXNUP_API_BASE_URL: server.apiBaseUrl, VOXNUP_WS_URL: server.wsUrl,
        VOXNUP_STATE_DIR: tmpDir(), VOXNUP_LOG_LEVEL: 'warn', GUILD_ID: 'g1', DISCORD_TOKEN: '',
    };
    let bot;
    t.after(async () => { if (bot && bot.exitCode === null) bot.kill(); await server.close(); });
    const deploy = await runNode(path.join(dir, 'deploy-commands.js'), env).done;
    assert.equal(deploy.code, 0, deploy.out);
    assert.match(deploy.out, /4 komut kaydedildi: \/bilgi \/ping \/sustur \/zar/);
    assert.deepEqual(last(server, 'app_commands_set').commands.map((c) => c.name).sort(), ['bilgi', 'ping', 'sustur', 'zar']);
    assert.equal(last(server, 'app_commands_set').channel_key, 'g1');
    assert.equal(last(server, 'app_commands_set').commands.find((c) => c.name === 'sustur').required_perm, 'timeout_members');

    let readyLine;
    const ready = new Promise((resolve) => {
        bot = runNode(path.join(dir, 'index.js'), env, (l) => { if (/^Hazır:/.test(l)) { readyLine = l; resolve(); } });
    });
    await Promise.race([ready, bot.done.then((r) => { throw new Error('bot kapandı: ' + r.out); })]);
    assert.match(readyLine, /Hazır: zarbot/);
    server.setPerms('g1', 'u1', { perms: ['timeout_members'] });
    server.broadcast(interaction('zar', [{ name: 'yuz', type: 'integer', value: 12 }]));
    await server.waitFor('interaction_respond', (d) => /^🎲 \d+ \(1-12\)$/.test(d.content), 5000);
    server.broadcast(interaction('sustur', [{ name: 'kisi', type: 'user', value: 'u2' }, { name: 'dakika', type: 'integer', value: 10 }], {
        resolved: { users: { u2: { id: 'u2', nickname: 'Mehmet', username: 'mehmet', is_bot: 0 } } },
    }));
    await server.waitFor('timeout_user', (d) => d.user_id === 'u2' && d.seconds === 600 && d.channel_key === 'g1', 5000);
    await server.waitFor('interaction_respond', (d) => d.type === 'reply' && /@mehmet 10 dakika susturuldu/.test(d.content || ''), 5000);
    server.broadcast(userMessage('!ping'));
    await server.waitFor('msg_send', (d) => /^🏓 Pong! \d+ ms$/.test(d.message), 5000);
    bot.kill();
});
