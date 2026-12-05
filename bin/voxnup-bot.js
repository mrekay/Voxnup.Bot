#!/usr/bin/env node
'use strict';
/**
 * voxnup-bot: Bot Manager biçimindeki tek dosyalı botları Node'da çalıştırır.
 *
 *   npx voxnup-bot zar.js [--config zar.json] [--env beta] [--state-dir states] [--log-level trace]
 *
 * Bot dosyası global VoxBot'u kullanabilir ve sonunda `globalThis.bot_instance = new Zar();`
 * yazabilir (Bot Manager'daki gibi); module.exports = Zar (sınıf ya da örnek) da olur.
 * Kimlik: --config dosyası (Bot Manager'ın bots/<ad>.json biçimi: bot_token, api_key, owners)
 * ya da VOXNUP_API_KEY / VOXNUP_TOKEN ortam değişkenleri.
 */
const fs = require('fs');
const path = require('path');
const lib = require('../lib/index.js');

const { VoxBot } = lib;

function usage(code) {
    console.log('Kullanım: voxnup-bot <bot.js> [--config <kimlik.json>] [--env prod|beta] [--state-dir <klasör>] [--log-level trace|info|warn|error]');
    process.exit(code);
}

function parseArgs(argv) {
    const out = { file: null };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        const next = () => { if (i + 1 >= argv.length) usage(2); return argv[++i]; };
        if (a === '-h' || a === '--help') usage(0);
        else if (a === '-v' || a === '--version') { console.log(lib.version); process.exit(0); }
        else if (a === '--config' || a === '-c') out.config = next();
        else if (a === '--env') out.env = next();
        else if (a === '--state-dir') out.stateDir = next();
        else if (a === '--log-level') out.logLevel = next();
        else if (a === '--api-base-url') out.apiBaseUrl = next();
        else if (a === '--ws-url') out.wsUrl = next();
        else if (!out.file) out.file = a;
        else usage(2);
    }
    if (!out.file) usage(2);
    return out;
}

async function main() {
    const args = parseArgs(process.argv.slice(2));
    const file = path.resolve(args.file);
    if (!fs.existsSync(file)) { console.error('Bot dosyası bulunamadı: ' + file); process.exit(1); }

    // Bot Manager ortamı: global VoxBot ve voxnup.bots.
    globalThis.VoxBot = VoxBot;
    globalThis.voxnup = { bots: VoxBot, VoxBot };

    // eslint-disable-next-line global-require, import/no-dynamic-require
    const exp = require(file);
    let bot = globalThis.bot_instance;
    if (!bot && exp instanceof VoxBot) bot = exp;
    if (!bot && typeof exp === 'function' && exp.prototype instanceof VoxBot) bot = new exp(); // eslint-disable-line new-cap
    if (!bot && exp && exp.default instanceof VoxBot) bot = exp.default;
    if (!(bot instanceof VoxBot)) {
        console.error("Bot örneği bulunamadı. Dosyanın sonunda 'globalThis.bot_instance = new BotSinifi();' ya da 'module.exports = BotSinifi;' olmalı (sınıf VoxBot'tan türemeli).");
        process.exit(1);
    }

    const opts = {};
    if (args.config) {
        const c = JSON.parse(fs.readFileSync(path.resolve(args.config), 'utf8').replace(/^\uFEFF/, ''));
        if (c.api_key) opts.apiKey = c.api_key;
        if (c.bot_token) opts.token = c.bot_token;
        if (Array.isArray(c.owners)) opts.owners = c.owners;
    }
    for (const k of ['env', 'stateDir', 'logLevel', 'apiBaseUrl', 'wsUrl']) if (args[k]) opts[k] = args[k];
    if (!opts.assetsDir) opts.assetsDir = path.dirname(file);

    try {
        await bot.login(opts);
    } catch (e) {
        console.error('Bot başlatılamadı: ' + e.message);
        process.exit(1);
    }
}

main();
