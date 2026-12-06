'use strict';
/**
 * SDK ses API'si, kanal başına oda (features 'voice.multi_channel'): this.voice.for(kanal),
 * this.voice.sessions, varsayılan this.voice; sürücüye giden komutlar ve olayların kanalı.
 * Sürücü sahte (options.voice.driver); gerçek VoxMan akışı test/voice.test.js'de.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { VoxBot } = require('..');
const { FakeV1 } = require('./helpers/fake-v1');
const { fakeVoiceDriver } = require('./helpers/fake-voice-driver');

async function withBot(features, fn) {
    const server = await new FakeV1().listen();
    server.capabilities.features.push(...features);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voxnup-vm-test-'));
    const calls = [];
    const bot = new VoxBot(server.botOptions({ stateDir: dir, assetsDir: dir, voice: { driver: fakeVoiceDriver(calls).factory } }));
    try {
        await bot.login();
        await fn(bot, calls);
    } finally {
        await bot.stop();
        await server.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

test('this.voice.for(kanal): katılım kanalı ve multi sürücüye gider; iki kanal aynı anda, leave tek kanaldan', async () => {
    await withBot(['voice.signalling', 'voice.multi_channel'], async (bot, calls) => {
        const ready = [];
        bot.on('voiceReady', (e) => ready.push(e));
        // v1 odası g1'de (önbellek): kanal SDK'dan gelir
        const r1 = await bot.voice.join('v1');
        assert.deepEqual(r1, { roomKey: 'v1', canSpeak: true, channelKey: 'g1' });
        assert.deepEqual(calls.find((c) => c.cmd === 'join').a, { roomKey: 'v1', signalling: 'v1', channelKey: 'g1', multi: true });
        // Önbellekte olmayan kanal: for() ile verilir
        const r2 = await bot.voice.for('g2').join('x9');
        assert.equal(r2.channelKey, 'g2');
        assert.deepEqual(bot.voice.sessions.map((s) => s.channelKey + ':' + s.roomKey), ['g1:v1', 'g2:x9']);
        assert.equal(bot.voice.for('g2').roomKey, 'x9');
        assert.equal(bot.voice.for('g1').roomKey, 'v1');
        assert.equal(bot.voice.roomKey, 'x9', 'this.voice son katılınan');
        assert.equal(bot.voice.for('g2'), bot.voice.for('g2'), 'tutamaç önbellekte');
        assert.equal(bot.voice.for('g1').channelKey, 'g1');

        // Ses düzeyi kanal başına
        bot.voice.for('g1').setVolume(0.4);
        assert.deepEqual(calls.filter((c) => c.cmd === 'volume').map((c) => c.a), [{ channelKey: 'g1', value: 0.4 }]);
        assert.equal(bot.voice.for('g1').state.volume, 0.4);
        assert.equal(bot.voice.for('g2').state.volume, 1);

        // Yanlış kanal: oda başka kanalda
        await assert.rejects(bot.voice.for('g2').join('v1'), (e) => e.code === 'validation_failed');

        const left = [];
        bot.on('voiceLeave', (e) => left.push(e));
        bot.voice.for('g1').leave();
        assert.deepEqual(left, [{ roomKey: 'v1', reason: 'leave', channelKey: 'g1' }]);
        assert.deepEqual(bot.voice.sessions.map((s) => s.channelKey), ['g2']);
        bot.voice.leave();
        assert.deepEqual(bot.voice.sessions, []);
        assert.deepEqual(ready.map((e) => e.channelKey), ['g1', 'g2']);
    });
});

test('Tek oda sunucusu (voice.multi_channel yok): join multi:false gönderir', async () => {
    await withBot(['voice.signalling'], async (bot, calls) => {
        await bot.voice.join('v1');
        await bot.voice.for('g2').join('x9');
        assert.deepEqual(calls.filter((c) => c.cmd === 'join').map((c) => c.a.multi), [false, false]);
        assert.deepEqual(bot.voice.sessions.map((s) => s.roomKey), ['x9']);
    });
});

test('Aynı kanalda iki join: önceki bekleyen reddedilir, öteki kanalınki etkilenmez', async () => {
    await withBot(['voice.signalling', 'voice.multi_channel'], async (bot) => {
        const a = bot.voice.for('g1').join('v1');
        const b = bot.voice.for('g2').join('x9');
        const c = bot.voice.for('g1').join('v1b');
        await assert.rejects(a, /Yeni bir voice.join/);
        assert.equal((await b).roomKey, 'x9');
        assert.equal((await c).roomKey, 'v1b');
    });
});
