'use strict';
/**
 * @voxnup/bot/discord/voice: @discordjs/voice uyumlu katılım ve çalma; sunucu (guild) başına bir
 * bağlantı, birçok sunucuda aynı anda. Sürücü sahte (test/helpers/fake-voice-driver.js).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Client, GatewayIntentBits } = require('../lib/discord');
const V = require('../lib/discord/voice');
const { DiscordFake, userMessage } = require('./helpers/discord-fake');
const { fakeVoiceDriver } = require('./helpers/fake-voice-driver');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function setup(t) {
    const server = await new DiscordFake().listen();
    const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'voxnup-dvoice-test-'));
    const calls = [];
    const drv = fakeVoiceDriver(calls);
    const client = new Client({
        intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.GuildVoiceStates],
        voxnup: server.botOptions({ stateDir, voice: { driver: drv.factory } }),
    });
    t.after(async () => {
        for (const c of [...V.getVoiceConnections().values()]) { try { c.destroy(); } catch (_) { /* */ } }
        await client.destroy().catch(() => {});
        await server.close();
        fs.rmSync(stateDir, { recursive: true, force: true });
    });
    await client.login();
    server.broadcast(userMessage('x'));
    await sleep(80);
    const g1 = client.guilds.cache.find((g) => g.voxnupKey === 'g1');
    const g2 = client._guild('g2', 'İkinci');
    const room = (key, guild) => client._channel(key, { type: 2, name: key, guildKey: guild.voxnupKey });
    return { client, server, calls, drv, g1, g2, room };
}

test('joinVoiceChannel: sunucu başına bağlantı, iki sunucuda aynı anda; getVoiceConnection; aynı sunucuda oda değişimi', async (t) => {
    const { calls, g1, g2, room } = await setup(t);
    const v1 = room('v1', g1);
    const x9 = room('x9', g2);
    const c1 = V.joinVoiceChannel({ channelId: v1.id, guildId: g1.id, adapterCreator: g1.voiceAdapterCreator });
    assert.equal(c1.state.status, V.VoiceConnectionStatus.Connecting);
    await V.entersState(c1, V.VoiceConnectionStatus.Ready, 2000);
    const c2 = V.joinVoiceChannel({ channelId: x9.id, guildId: g2.id, adapterCreator: g2.voiceAdapterCreator });
    await V.entersState(c2, V.VoiceConnectionStatus.Ready, 2000);
    assert.equal(V.getVoiceConnection(g1.id), c1);
    assert.equal(V.getVoiceConnection(g2.id), c2);
    assert.equal(c1.state.status, V.VoiceConnectionStatus.Ready, 'ikinci sunucu birinciyi bırakmaz');
    assert.deepEqual(calls.filter((c) => c.cmd === 'join').map((c) => [c.a.roomKey, c.a.channelKey]), [['v1', 'g1'], ['x9', 'g2']]);

    // Aynı sunucuda başka oda: aynı bağlantı taşınır
    const v2 = room('v2', g1);
    const again = V.joinVoiceChannel({ channelId: v2.id, guildId: g1.id, adapterCreator: g1.voiceAdapterCreator });
    assert.equal(again, c1);
    await V.entersState(c1, V.VoiceConnectionStatus.Ready, 2000);
    assert.equal(c1.joinConfig.channelId, v2.id);
    assert.equal(c1.voxnupRoomKey, 'v2');

    // Birini yok etmek ötekini korur
    c1.destroy();
    assert.equal(c1.state.status, V.VoiceConnectionStatus.Destroyed);
    assert.equal(V.getVoiceConnection(g1.id), undefined);
    assert.equal(c2.state.status, V.VoiceConnectionStatus.Ready);
    assert.deepEqual(calls.filter((c) => c.cmd === 'leave').map((c) => c.a), [{ channelKey: 'g1' }]);
    assert.throws(() => c1.destroy(), /already been destroyed/);
});

test('createAudioPlayer: iki sunucuda ayrı çalıcılar; bitince Idle; stop/pause; inlineVolume', async (t) => {
    const { calls, drv, g1, g2, room } = await setup(t);
    const c1 = V.joinVoiceChannel({ channelId: room('v1', g1).id, guildId: g1.id, adapterCreator: g1.voiceAdapterCreator });
    const c2 = V.joinVoiceChannel({ channelId: room('x9', g2).id, guildId: g2.id, adapterCreator: g2.voiceAdapterCreator });
    await V.entersState(c1, 'ready', 2000);
    await V.entersState(c2, 'ready', 2000);
    const p1 = V.createAudioPlayer();
    const p2 = V.createAudioPlayer();
    c1.subscribe(p1);
    c2.subscribe(p2);
    const r1 = V.createAudioResource('https://radyo.example/a.mp3', { inlineVolume: true, metadata: { title: 'A' } });
    r1.volume.setVolume(0.5);
    p1.play(r1);
    p2.play(V.createAudioResource('b.mp3'));
    await V.entersState(p1, V.AudioPlayerStatus.Playing, 2000);
    await V.entersState(p2, V.AudioPlayerStatus.Playing, 2000);
    assert.deepEqual(calls.filter((c) => c.cmd === 'play').map((c) => [c.a.channelKey, c.a.source, c.a.volume]),
        [['g1', 'https://radyo.example/a.mp3', 0.5], ['g2', 'b.mp3', undefined]]);
    assert.equal(p1.state.resource.metadata.title, 'A');

    r1.volume.setVolume(0.8);
    assert.deepEqual(calls.filter((c) => c.cmd === 'volume').map((c) => c.a), [{ channelKey: 'g1', value: 0.8 }]);

    assert.equal(p2.pause(), true);
    assert.equal(p2.state.status, V.AudioPlayerStatus.Paused);
    assert.equal(p2.unpause(), true);

    // g1 biter: yalnız p1 boşa düşer
    const idle = V.entersState(p1, V.AudioPlayerStatus.Idle, 2000);
    drv.finish('g1');
    await idle;
    assert.equal(r1.ended, true);
    assert.equal(p2.state.status, V.AudioPlayerStatus.Playing);

    // Yeni kaynak eskisini durdurur, durdurma 'end' olayı yeni çalmayı bitirmez
    p2.play(V.createAudioResource('c.mp3'));
    await sleep(20);
    assert.equal(p2.state.status, V.AudioPlayerStatus.Playing);
    assert.equal(p2.stop(), true);
    assert.equal(p2.state.status, V.AudioPlayerStatus.Idle);

    // Akış desteklenmez
    assert.throws(() => V.createAudioResource(fs.createReadStream(__filename)), /desteklenmiyor/);
});

test('bağlantısız çalıcı AutoPaused bekler; abone olunca çalar; sunucudan atılınca Disconnected (4014)', async (t) => {
    const { drv, g1, room } = await setup(t);
    const p = V.createAudioPlayer();
    p.play(V.createAudioResource('a.mp3'));
    assert.equal(p.state.status, V.AudioPlayerStatus.AutoPaused);
    const c = V.joinVoiceChannel({ channelId: room('v1', g1).id, guildId: g1.id, adapterCreator: g1.voiceAdapterCreator });
    c.subscribe(p);
    await V.entersState(p, V.AudioPlayerStatus.Playing, 2000);
    const disc = V.entersState(c, V.VoiceConnectionStatus.Disconnected, 2000);
    // gerçek sürücü gibi: önce çalma durur, sonra odadan çıkılır
    drv.sessions.get('g1').playing = null;
    drv.sessions.delete('g1');
    drv.ctx.emit({ type: 'end', id: 1, source: 'a.mp3', roomKey: 'v1', channelKey: 'g1', reason: 'stopped' });
    drv.ctx.emit({ type: 'left', roomKey: 'v1', reason: 'kicked', channelKey: 'g1' });
    await disc;
    assert.equal(c.state.closeCode, 4014);
    assert.equal(c.state.voxnupReason, 'kicked');
    assert.equal(p.state.status, V.AudioPlayerStatus.AutoPaused);
    assert.throws(() => V.joinVoiceChannel({ channelId: '1', guildId: g1.id }), /adapterCreator/);
});
