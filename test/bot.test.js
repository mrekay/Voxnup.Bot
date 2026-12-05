'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { VoxBot, EmbedBuilder } = require('..');
const { FakeVoxnup, BOT_KEY } = require('./helpers/fake-server');

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'voxnup-bot-test-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function withServer(fn) {
    const server = await new FakeVoxnup().listen();
    const bots = [];
    try {
        await fn(server, (bot) => { bots.push(bot); return bot; });
    } finally {
        for (const b of bots) await b.stop();
        await server.close();
    }
}

function newMessage(text, extra) {
    return {
        operation: 'new_message',
        data: Object.assign({
            room_id: 'room1', channel_key: 'ch1', sender_id: 'user1', sender_name: 'Ayşe', sender_username: 'ayse',
            message_text: text, message_key: 'u' + Math.random().toString(36).slice(2), is_channel: 1,
        }, extra || {}),
    };
}

test('login → bağlantı → hazır (onReady, userKey, kullanıcı adı)', async () => {
    await withServer(async (server, track) => {
        let readyInfo = null;
        class Zar extends VoxBot {
            constructor() { super(server.botOptions({ stateDir: tmpDir() })); this.name = 'zar'; }
            onReady(info) { readyInfo = info; }
        }
        const bot = track(new Zar());
        const res = await bot.login();
        assert.equal(res, bot);
        assert.equal(bot.status, 'running');
        assert.equal(bot.connected, true);
        assert.equal(bot.userKey, BOT_KEY);
        assert.equal(bot.nickname, 'Zar');
        assert.ok(readyInfo);
        assert.equal(readyInfo.reconnected, false);
        assert.equal(readyInfo.user.userKey, BOT_KEY);
        assert.equal(server.logins, 1);
        assert.match([...server.clients][0].userAgent, /^VoxnupBot\//);
        // komut yoksa slash kaydı yapılmaz (başka bir yerde kayıtlı komutlar silinmesin)
        await sleep(50);
        assert.equal(server.actions.filter((a) => a.action === 'app_commands_set').length, 0);
        await bot.stop();
        assert.equal(bot.status, 'stopped');
        assert.equal(server.logouts, 1);
    });
});

test('yanlış kimlik: login reddeder', async () => {
    await withServer(async (server, track) => {
        const bot = track(new VoxBot(server.botOptions({ token: 'yanlis', stateDir: tmpDir() })));
        await assert.rejects(bot.login(), (e) => e.status === 401 && /401/.test(e.message));
    });
});

test('kimlik yoksa açık hata; ortam değişkenleri okunur', async () => {
    await withServer(async (server, track) => {
        const opts = server.botOptions({ stateDir: tmpDir() });
        delete opts.apiKey; delete opts.token;
        const save = { k: process.env.VOXNUP_API_KEY, t: process.env.VOXNUP_TOKEN };
        delete process.env.VOXNUP_API_KEY; delete process.env.VOXNUP_TOKEN;
        try {
            const a = track(new VoxBot(opts));
            await assert.rejects(a.login(), /VOXNUP_API_KEY/);
            process.env.VOXNUP_API_KEY = 'test-api-key';
            process.env.VOXNUP_TOKEN = 'test-bot-token';
            const b = track(new VoxBot(opts));
            await b.login();
            assert.equal(b.userKey, BOT_KEY);
        } finally {
            if (save.k === undefined) delete process.env.VOXNUP_API_KEY; else process.env.VOXNUP_API_KEY = save.k;
            if (save.t === undefined) delete process.env.VOXNUP_TOKEN; else process.env.VOXNUP_TOKEN = save.t;
        }
    });
});

test('mesaj → komut → yanıt (önek ve /bot:komut), onMessage, sahip kontrolü', async () => {
    await withServer(async (server, track) => {
        const seen = [];
        class Zar extends VoxBot {
            constructor() {
                super(server.botOptions({ stateDir: tmpDir(), owners: ['owner1'] }));
                this.name = 'zar';
                this.prefix = '!';
                this.command('zar', { description: 'Zar atar', aliases: ['z'] }, (ctx) => ctx.reply('🎲 ' + (ctx.args[0] || '6')));
                this.command('gizli', { ownerOnly: true }, (ctx) => ctx.reply('sahip'));
            }
            onMessage(text, user, roomKey, channelKey, msg) { seen.push({ text, user, roomKey, channelKey, msg }); }
        }
        const bot = track(new Zar());
        await bot.login();

        let since = server.mark();
        server.broadcast(newMessage('!zar 20'));
        let d = await server.waitFor('msg_send', null, 3000, since);
        assert.equal(d.room_id, 'room1');
        assert.equal(d.message, '🎲 20');
        assert.ok(d.data.temp_id);

        since = server.mark();
        server.broadcast(newMessage('/zar:z 8'));
        d = await server.waitFor('msg_send', (x) => x.message === '🎲 8', 3000, since);

        since = server.mark();
        server.broadcast(newMessage('!gizli'));
        d = await server.waitFor('msg_send', null, 3000, since);
        assert.match(d.message, /yalnız bot sahipleri/);

        since = server.mark();
        server.broadcast(newMessage('!gizli', { sender_id: 'owner1' }));
        d = await server.waitFor('msg_send', null, 3000, since);
        assert.equal(d.message, 'sahip');

        server.broadcast(newMessage('merhaba'));
        await sleep(100);
        assert.equal(seen.length, 1);
        assert.equal(seen[0].text, 'merhaba');
        assert.equal(seen[0].user.username, 'ayse');
        assert.equal(seen[0].msg.isChannel, true);

        // sendMessage Promise'i sunucunun yankısıyla (temp_id) çözülür
        const r = await bot.sendMessage('selam', 'room9');
        assert.equal(r.roomKey, 'room9');
        assert.match(r.messageKey, /^m\d+$/);
    });
});

test('slash: kayıt, etkileşim yanıtı, ephemeral, defer ve followUp', async () => {
    await withServer(async (server, track) => {
        let registered = null;
        class Zar extends VoxBot {
            constructor() {
                super(server.botOptions({ stateDir: tmpDir() }));
                this.name = 'zar';
                this.command('zar', {
                    description: 'Zar atar',
                    options: [{ name: 'yüz', type: 'integer', min: 2, max: 100 }],
                }, (ctx) => ctx.reply('🎲 ' + ctx.options['yüz']));
                this.command('gizli', { slash: true, ephemeral: true, description: 'Gizli' }, (ctx) => ctx.reply('yalnız sen'));
                this.command('uzun', { slash: true }, async (ctx) => {
                    await ctx.defer({ ephemeral: true });
                    await ctx.reply('bitti');
                    await ctx.followUp({ content: 'ek', ephemeral: false });
                });
                this.command('kim', { options: [{ name: 'kişi', type: 'user', required: true }] }, (ctx) => ctx.reply('kişi: ' + ctx.get('kişi').displayName));
            }
            onCommandsRegistered(r) { registered = r; }
        }
        const bot = track(new Zar());
        await bot.login();
        const set = await server.waitFor('app_commands_set');
        assert.deepEqual(set.commands.map((c) => c.name).sort(), ['gizli', 'kim', 'uzun', 'zar']);
        const zar = set.commands.find((c) => c.name === 'zar');
        assert.equal(zar.description, 'Zar atar');
        assert.equal(zar.options[0].name, 'yüz');
        await sleep(50);
        assert.ok(registered && registered.changed);

        const interaction = (id, name, options, resolved) => ({
            operation: 'interaction_create',
            data: {
                interaction_id: id, token: 'tok-' + id, command: { id: 'c1', name }, options: options || [], resolved: resolved || {},
                user: { uid: 'user1', nickname: 'Ayşe', username: 'ayse' }, room_id: 'room1', channel_key: 'ch1',
            },
        });

        server.broadcast(interaction('i1', 'zar', [{ name: 'yüz', type: 'integer', value: 12 }]));
        let r = await server.waitFor('interaction_respond', (x) => x.interaction_id === 'i1');
        assert.equal(r.type, 'reply');
        assert.equal(r.content, '🎲 12');
        assert.equal(r.token, 'tok-i1');
        assert.equal(r.ephemeral, undefined);

        server.broadcast(interaction('i2', 'gizli'));
        r = await server.waitFor('interaction_respond', (x) => x.interaction_id === 'i2');
        assert.equal(r.ephemeral, true);
        assert.equal(r.content, 'yalnız sen');

        server.broadcast(interaction('i3', 'uzun'));
        r = await server.waitFor('interaction_respond', (x) => x.interaction_id === 'i3' && x.type === 'defer');
        assert.equal(r.ephemeral, true);
        r = await server.waitFor('interaction_respond', (x) => x.interaction_id === 'i3' && x.type === 'reply');
        assert.equal(r.content, 'bitti');
        r = await server.waitFor('interaction_respond', (x) => x.interaction_id === 'i3' && x.type === 'followup');
        assert.equal(r.content, 'ek');
        assert.equal(r.ephemeral, undefined);

        server.broadcast(interaction('i4', 'kim', [{ name: 'kişi', type: 'user', value: 'u7' }],
            { users: { u7: { uid: 'u7', nickname: 'Mehmet', username: 'memo' } } }));
        r = await server.waitFor('interaction_respond', (x) => x.interaction_id === 'i4');
        assert.equal(r.content, 'kişi: Mehmet');

        // bilinmeyen komut: ephemeral uyarı
        server.broadcast(interaction('i5', 'yok'));
        r = await server.waitFor('interaction_respond', (x) => x.interaction_id === 'i5');
        assert.equal(r.ephemeral, true);
        assert.match(r.content, /artık yok/);
    });
});

test('embed: sendMessage, msg.reply ve ctx.reply yükü', async () => {
    await withServer(async (server, track) => {
        class Zar extends VoxBot {
            constructor() {
                super(server.botOptions({ stateDir: tmpDir() }));
                this.name = 'zar';
                this.prefix = '!';
                this.command('kart', (ctx) => ctx.reply({ content: 'kart', embeds: [new EmbedBuilder().setTitle('Başlık').setColor('Red')] }));
                this.command('slashkart', { slash: true }, (ctx) => ctx.reply({
                    embeds: [{ title: 'S', fields: [{ name: 'a', value: 'b' }] }], ephemeral: true,
                }));
            }
        }
        const bot = track(new Zar());
        await bot.login();

        let since = server.mark();
        const p = bot.sendMessage('', 'room1', { embeds: [new EmbedBuilder().setDescription('yalnız embed').setTimestamp(0)] });
        let d = await server.waitFor('msg_send', null, 3000, since);
        assert.equal(d.message, '');
        assert.deepEqual(d.embeds, [{ description: 'yalnız embed', timestamp: '1970-01-01T00:00:00.000Z' }]);
        await p;

        since = server.mark();
        server.broadcast(newMessage('!kart'));
        d = await server.waitFor('msg_send', null, 3000, since);
        assert.equal(d.message, 'kart');
        assert.deepEqual(d.embeds, [{ title: 'Başlık', color: 0xed4245 }]);

        // en çok 10 embed gönderilir
        since = server.mark();
        bot.sendMessage({ content: 'çok', embeds: Array.from({ length: 12 }, (_, i) => ({ title: 'e' + i })) }, 'room1');
        d = await server.waitFor('msg_send', null, 3000, since);
        assert.equal(d.embeds.length, 10);

        // boş mesaj reddedilir
        await assert.rejects(bot.sendMessage('', 'room1'), /boş mesaj/);

        server.broadcast({
            operation: 'interaction_create',
            data: { interaction_id: 'e1', token: 't', command: { id: 'c', name: 'slashkart' }, options: [], user: { uid: 'u1' }, room_id: 'room1' },
        });
        const r = await server.waitFor('interaction_respond', (x) => x.interaction_id === 'e1');
        assert.equal(r.content, '');
        assert.equal(r.ephemeral, true);
        assert.deepEqual(r.embeds, [{ title: 'S', fields: [{ name: 'a', value: 'b' }] }]);
    });
});

test('moderasyon: timeoutUser ve perm denetimli komut', async () => {
    await withServer(async (server, track) => {
        class Mod extends VoxBot {
            constructor() {
                super(server.botOptions({ stateDir: tmpDir() }));
                this.name = 'mod';
                this.prefix = '!';
                this.command('sustur', { perm: 'manage_messages', minArgs: 1 }, (ctx) => {
                    this.timeoutUser(ctx.roomKey, ctx.args[0], 5, 'deneme');
                    return ctx.reply('susturuldu');
                });
            }
        }
        const bot = track(new Mod());
        await bot.login();
        const since = server.mark();
        server.broadcast(newMessage('!sustur u9'));
        const perms = await server.waitFor('get_member_perms', null, 3000, since);
        assert.deepEqual(perms, { room_id: 'room1', user_id: 'user1' });
        const t = await server.waitFor('timeout_user', null, 3000, since);
        assert.deepEqual(t, { room_id: 'room1', user_id: 'u9', seconds: 60, reason: 'deneme' }); // 60 sn alt sınır
        const m = await server.waitFor('msg_send', null, 3000, since);
        assert.equal(m.message, 'susturuldu');
    });
});

test('yeniden bağlanma: kopma, onReconnected; oturum reddinde yeniden login', async () => {
    await withServer(async (server, track) => {
        const events = [];
        class Zar extends VoxBot {
            constructor() { super(server.botOptions({ stateDir: tmpDir() })); this.name = 'zar'; }
            onDisconnected(i) { events.push(['disconnected', i.reason]); }
            onReconnected(i) { events.push(['reconnected', i.count]); }
        }
        const bot = track(new Zar());
        await bot.login();

        let conn = server.waitConnection();
        server.dropAll(1006);
        await conn;
        await sleep(100);
        assert.deepEqual(events.map((e) => e[0]), ['disconnected', 'reconnected']);
        assert.equal(events[1][1], 2);
        assert.equal(server.logins, 1);

        // Oturum reddi: invalid_user + 1008 → yeniden login, sonra bağlantı
        conn = server.waitConnection();
        server.broadcast({ action: 'invalid_user', dev_data: 'revoked' });
        server.dropAll(1008);
        await conn;
        assert.equal(server.logins, 2);

        // El sıkışma 401 → yeniden login
        conn = server.waitConnection();
        server.rejectUpgrades = 1;
        server.dropAll(1006);
        await conn;
        assert.equal(server.logins, 3);
        await sleep(50);
        assert.equal(bot.status, 'running');
        assert.equal(bot.connected, true);
    });
});

test('hız sınırı: 5 sn içinde en çok N mesaj, fazlası sırada bekler; sıra dolunca reddedilir', async () => {
    await withServer(async (server, track) => {
        const bot = track(new VoxBot(server.botOptions({
            stateDir: tmpDir(),
            rateLimit: { messagesPerWindow: 3, windowSeconds: 0.4, maxQueuedMessages: 4 },
        })));
        await bot.login();
        const since = server.mark();
        const sends = [];
        for (let i = 0; i < 7; i++) sends.push(bot.sendMessage('m' + i, 'room1').catch((e) => e));
        // 7 mesaj: 4'ü sıraya girer (pompa hemen birini alır), fazlası reddedilir
        const results = await Promise.all(sends);
        const rejected = results.filter((r) => r instanceof Error);
        assert.ok(rejected.length >= 2, 'sıra dolunca mesaj reddedilmeli');
        assert.match(rejected[0].message, /mesaj sırası dolu|Bağlantı yok/);
        const got = server.actions.filter((a) => a.action === 'msg_send' && a.seq >= since);
        assert.equal(got.length, 7 - rejected.length);
        // ilk 3 hemen, 4. ve sonrası en az pencere kadar sonra
        assert.ok(got[3].at - got[0].at >= 350, `4. mesaj pencereyi beklemeli (${got[3].at - got[0].at} ms)`);
        // sıra korunur
        assert.deepEqual(got.map((a) => a.data.message), got.map((a) => a.data.message).slice().sort());
    });
});

test('RateLimiter: sıralı kuyruk, sayılmayan işlemler sınıra takılmaz', async () => {
    const { RateLimiter } = require('..');
    const out = [];
    const rl = new RateLimiter({ messagesPerWindow: 1, windowSeconds: 0.3, maxQueuedMessages: 10 });
    const t0 = Date.now();
    rl.enqueue(() => out.push(['m1', Date.now() - t0]), true);
    rl.enqueue(() => out.push(['m2', Date.now() - t0]), true);
    rl.enqueue(() => out.push(['x', Date.now() - t0]), false);
    await rl.drain(2000);
    assert.deepEqual(out.map((o) => o[0]), ['m1', 'm2', 'x']); // sıra korunur
    assert.ok(out[1][1] >= 250);
    rl.dispose();
});

test('kalıcı hafıza: dosyaya yazılır, yeni örnek okur (Bot Manager biçimi)', async () => {
    const dir = tmpDir();
    const a = new VoxBot({ name: 'sayac', stateDir: dir, handleSignals: false, logger: false });
    a.setState('n', 41, true);
    a.setState('liste', [1, 2], false, 'diger');
    a.saveState();
    const file = path.join(dir, 'sayac', 'general.json');
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { n: 41 });
    assert.ok(fs.existsSync(path.join(dir, 'sayac', 'diger.json')));
    await a.stop();

    const b = new VoxBot({ name: 'sayac', stateDir: dir, handleSignals: false, logger: false });
    assert.equal(b.getState('n'), 41);
    assert.deepEqual(b.getState('liste', 'diger'), [1, 2]);
    assert.deepEqual(b.stateKeys(), ['n']);
    b.deleteState('n');
    assert.equal(b.getState('n'), null);
    b.clearStateFile('diger');
    assert.ok(!fs.existsSync(path.join(dir, 'sayac', 'diger.json')));
    // dosya adı dizin dışına çıkamaz
    b.setState('k', 1, true, '../../kacis');
    assert.ok(fs.existsSync(path.join(dir, 'sayac', '______kacis.json')));
    await b.stop();
});

test('fetch: yerel ağ engeli, izin verilince çalışır, sonuç biçimi', async () => {
    await withServer(async (server) => {
        const blocked = new VoxBot({ name: 'f', stateDir: tmpDir(), handleSignals: false, logger: false });
        let r = await blocked.fetch(`${server.apiBaseUrl}/hello`);
        assert.equal(r.ok, false);
        assert.equal(r.status, 0);
        assert.match(r.error, /yerel ağ/);
        r = await blocked.fetch(`http://localhost:${server.port}/hello`);
        assert.match(r.error, /yerel ağ/);
        r = await blocked.fetch('http://[::1]:1/');
        assert.match(r.error, /yerel ağ/);
        r = await blocked.fetch('http://192.168.1.116/');
        assert.match(r.error, /yerel ağ/);
        r = await blocked.fetch('ftp://example.com/');
        assert.match(r.error, /yalnız http/);
        await blocked.stop();

        const open = new VoxBot({ name: 'f2', stateDir: tmpDir(), handleSignals: false, logger: false, fetch: { blockPrivateNetworks: false } });
        r = await open.fetch(`${server.apiBaseUrl}/hello`, { method: 'POST', body: { a: 1 } });
        assert.equal(r.ok, true);
        assert.equal(r.status, 200);
        assert.deepEqual(r.json, { hello: 'world' });
        assert.equal(r.headers['content-type'], 'application/json');
        await open.stop();
    });
});

test('isPrivateAddress: Bot Manager aralıkları', () => {
    const { isPrivateAddress } = require('../lib/net/http');
    for (const ip of ['10.1.2.3', '127.0.0.1', '0.0.0.0', '172.16.0.1', '172.31.255.255', '192.168.0.1', '169.254.1.1',
        '100.64.0.1', '224.0.0.1', '::1', '::', 'fe80::1', 'fc00::1', 'fd12::1', 'ff02::1', '::ffff:10.0.0.1']) {
        assert.equal(isPrivateAddress(ip), true, ip);
    }
    for (const ip of ['8.8.8.8', '172.32.0.1', '100.128.0.1', '2606:4700::1111', '::ffff:1.1.1.1']) {
        assert.equal(isPrivateAddress(ip), false, ip);
    }
});

test('avatar: dosyadan yükleme ve kaldırma', async () => {
    await withServer(async (server, track) => {
        const dir = tmpDir();
        fs.writeFileSync(path.join(dir, 'avatar.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]));
        const bot = track(new VoxBot(server.botOptions({ stateDir: dir, assetsDir: dir })));
        const r = await bot.setAvatar('avatar.png');
        assert.equal(r.photo, 'https://cdn.example/avatar.png?v=1');
        assert.equal(server.avatars[0].path, '/api/v1/setAvatar');
        assert.match(server.avatars[0].contentType, /^multipart\/form-data; boundary=/);
        await bot.removeAvatar();
        assert.equal(server.avatars[1].path, '/api/v1/removeAvatar');
        await assert.rejects(bot.setAvatar('yok.png'), (e) => e.code === 'not_found');
        await assert.rejects(bot.setAvatar('dosya.txt'), (e) => e.code === 'invalid_image');
    });
});

test('zamanlayıcılar ve olay dinleyicileri (işlevsel kullanım)', async () => {
    await withServer(async (server, track) => {
        const bot = track(new VoxBot(server.botOptions({ name: 'fn', prefix: '!', stateDir: tmpDir() })));
        let ticks = 0;
        const id = bot.every(20, () => { ticks++; });
        bot.command('ping', (ctx) => ctx.reply('pong'));
        const readyP = new Promise((r) => bot.on('ready', r));
        await bot.login();
        await readyP;
        const since = server.mark();
        server.broadcast(newMessage('!ping'));
        const d = await server.waitFor('msg_send', null, 3000, since);
        assert.equal(d.message, 'pong');
        await sleep(90);
        bot.cancel(id);
        const n = ticks;
        assert.ok(n >= 2, 'every çalışmalı');
        await sleep(60);
        assert.equal(ticks, n, 'cancel sonrası durmalı');
    });
});

test('onStop çağrılır, hatalar onError\'a düşer', async () => {
    await withServer(async (server, track) => {
        const calls = [];
        class B extends VoxBot {
            constructor() {
                super(server.botOptions({ stateDir: tmpDir() }));
                this.name = 'b'; this.prefix = '!';
                this.command('patla', () => { throw new Error('bum'); });
            }
            onError(err, where) { calls.push(['error', err.message, where]); this.lastErr = err; }
            onStop() { calls.push(['stop']); }
        }
        const bot = track(new B());
        await bot.login();
        server.broadcast(newMessage('!patla'));
        await sleep(100);
        assert.deepEqual(calls[0], ['error', 'bum', 'command(patla)']);
        assert.ok(bot.lastErr instanceof Error, 'SDK hataları aynı realm içinde (instanceof Error)');
        await bot.stop();
        assert.deepEqual(calls[1], ['stop']);
    });
});

test('birden çok bot aynı süreçte birbirinden bağımsız', async () => {
    await withServer(async (server, track) => {
        const a = track(new VoxBot(server.botOptions({ name: 'a', prefix: '!', stateDir: tmpDir() })));
        const b = track(new VoxBot(server.botOptions({ name: 'b', prefix: '?', stateDir: tmpDir() })));
        a.command('x', (ctx) => ctx.reply('a'));
        b.command('x', (ctx) => ctx.reply('b'));
        await Promise.all([a.login(), b.login()]);
        assert.equal(a.commands.length, 1);
        const since = server.mark();
        server.broadcast(newMessage('?x'));
        const d = await server.waitFor('msg_send', null, 3000, since);
        assert.equal(d.message, 'b');
        await sleep(100);
        assert.equal(server.actions.filter((x) => x.action === 'msg_send' && x.seq >= since).length, 1);
    });
});
