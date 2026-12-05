#!/usr/bin/env node
'use strict';
/**
 * Canlı duman testi: gerçek sunucuya login olur, "hazır" olayını bekler, bot kullanıcısını
 * yazar ve çıkar. Mesaj göndermez, slash komutu kaydetmez (komut tanımlı değil).
 *
 *   node scripts/smoke.js --config <kimlik.json> [--env beta|prod]
 *   VOXNUP_API_KEY=... VOXNUP_TOKEN=... node scripts/smoke.js --env beta
 *
 * Kimlik dosyası Bot Manager biçimindedir (bot_token, api_key). Depoya KOYMAYIN.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { VoxBot } = require('..');

const argv = process.argv.slice(2);
const arg = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };

(async () => {
    const opts = {
        env: arg('--env') || 'beta',
        stateDir: fs.mkdtempSync(path.join(os.tmpdir(), 'voxnup-smoke-')),
        logLevel: arg('--log-level') || 'info',
    };
    const config = arg('--config');
    if (config) {
        const c = JSON.parse(fs.readFileSync(path.resolve(config), 'utf8').replace(/^\uFEFF/, ''));
        opts.apiKey = c.api_key;
        opts.token = c.bot_token;
    }
    const bot = new VoxBot(Object.assign({ name: 'smoke', slashSync: false }, opts));
    const timer = setTimeout(() => { console.error('Zaman aşımı: 30 sn içinde hazır olunmadı.'); process.exit(2); }, 30000);
    try {
        const started = Date.now();
        let readyUser = null;
        bot.on('ready', (info) => { readyUser = info.user; });
        await bot.login();
        const u = readyUser || {};
        console.log(`HAZIR (${Date.now() - started} ms): userKey=${bot.userKey} nickname=${u.nickname || bot.nickname} username=${u.username || '-'}`);
    } catch (e) {
        console.error('BAŞARISIZ: ' + e.message);
        process.exitCode = 1;
    } finally {
        clearTimeout(timer);
        await bot.stop();
    }
})();
