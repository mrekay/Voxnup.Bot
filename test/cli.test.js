'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const { FakeVoxnup, API_KEY, TOKEN } = require('./helpers/fake-server');

const ROOT = path.join(__dirname, '..');

test('ESM ve CommonJS girişleri aynı sınıfı verir', () => {
    const out = execFileSync(process.execPath, ['--input-type=module', '-e',
        "import { VoxBot, EmbedBuilder } from '@voxnup/bot'; import { createRequire } from 'module';"
        + " const req = createRequire(import.meta.url); process.stdout.write(String(VoxBot === req('@voxnup/bot').VoxBot) + ' ' + typeof EmbedBuilder);"], { cwd: ROOT }).toString().trim();
    assert.equal(out, 'true function');
});

test('@voxnup/bot/discord paket adıyla yüklenir (discord.js uyumluluk modülü)', () => {
    const D = require('@voxnup/bot/discord');
    assert.equal(typeof D.Client, 'function');
    assert.equal(D.version, '14.22.1');
});

test('voxnup-bot: Bot Manager biçimindeki dosya değişmeden çalışır', async () => {
    const server = await new FakeVoxnup().listen();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voxnup-cli-'));
    // Bot Manager şablonundaki biçim: global VoxBot, sonda globalThis.bot_instance = new ...
    fs.writeFileSync(path.join(dir, 'selam.js'), `
class Selam extends VoxBot {
    constructor() {
        super();
        this.name = "selam";
        this.prefix = "!";
        this.command("selam", { description: "Selam verir" }, (ctx) => ctx.reply(\`Selam \${ctx.user.displayName}!\`));
        this.command("zar", { description: "Zar", options: [{ name: "yüz", type: "integer" }] }, (ctx) => ctx.reply("6"));
    }
    onReady(info) { console.info("hazır " + this.userKey); }
}
globalThis.bot_instance = new Selam();
`);
    fs.writeFileSync(path.join(dir, 'selam.json'), JSON.stringify({ bot_token: TOKEN, api_key: API_KEY, owners: [] }));
    const child = spawn(process.execPath, [path.join(ROOT, 'bin', 'voxnup-bot.js'), path.join(dir, 'selam.js'),
        '--config', path.join(dir, 'selam.json'), '--api-base-url', server.apiBaseUrl, '--ws-url', server.wsUrl,
        '--state-dir', path.join(dir, 'states')], { cwd: dir });
    let stdout = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stdout += d; });
    try {
        const set = await server.waitFor('app_commands_set', null, 8000);
        assert.deepEqual(set.commands.map((c) => c.name), ['zar']);
        const since = server.mark();
        server.broadcast({ operation: 'new_message', data: { room_id: 'r1', sender_id: 'u1', sender_name: 'Ayşe', message_text: '!selam', message_key: 'k1' } });
        const m = await server.waitFor('msg_send', null, 3000, since);
        assert.equal(m.message, 'Selam Ayşe!');
        assert.match(stdout, /hazır bot-user-key/);
    } finally {
        child.kill();
        await server.close();
    }
});

test('SIGINT/SIGTERM: onStop, oturum kapatma ve temiz çıkış', async () => {
    const server = await new FakeVoxnup().listen();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voxnup-sig-'));
    const script = path.join(dir, 'bot.js');
    fs.writeFileSync(script, `
const { VoxBot } = require(${JSON.stringify(path.join(ROOT, 'lib', 'index.js'))});
class B extends VoxBot { onStop() { console.log('onStop'); this.setState('kapanis', 1); } }
const bot = new B({ name: 'sig', stateDir: ${JSON.stringify(path.join(dir, 'states'))}, logger: false,
    apiBaseUrl: process.env.T_API, wsUrl: process.env.T_WS, apiKey: ${JSON.stringify(API_KEY)}, token: ${JSON.stringify(TOKEN)} });
bot.login().then(() => { console.log('ready'); process.emit('SIGINT'); });
`);
    try {
        const { code, out } = await new Promise((resolve) => {
            const child = spawn(process.execPath, [script], { env: Object.assign({}, process.env, { T_API: server.apiBaseUrl, T_WS: server.wsUrl }) });
            let o = '';
            child.stdout.on('data', (d) => { o += d; });
            child.stderr.on('data', (d) => { o += d; });
            const t = setTimeout(() => child.kill(), 8000);
            child.on('exit', (c) => { clearTimeout(t); resolve({ code: c, out: o }); });
        });
        assert.equal(code, 0, out);
        assert.match(out, /ready[\s\S]*onStop/);
        assert.equal(server.logouts, 1);
        const saved = JSON.parse(fs.readFileSync(path.join(dir, 'states', 'sig', 'general.json'), 'utf8'));
        assert.deepEqual(saved, { kapanis: 1 });
    } finally {
        await server.close();
    }
});
