#!/usr/bin/env node
'use strict';
/**
 * Ortak SDK çekirdeğini (voxnup-sdk.js) Bot Manager ile eşitler.
 *
 * Tek çekirdek, iki host: Bot Manager dosyayı Jint'te, @voxnup/bot Node'da DEĞİŞTİRMEDEN çalıştırır
 * (lib/core/loader.js). Dosyanın asıl yeri Bot Manager deposudur:
 *     Voxnup.BotManager/Voxnup.BotManager/Sdk/voxnup-sdk.js
 * Bu depodaki kopya:  lib/core/voxnup-sdk.js
 *
 *   node scripts/sync-sdk.js            Bot Manager → bu depo (kopyalar)
 *   node scripts/sync-sdk.js --check    farklıysa çıkış kodu 1 (CI / yayın öncesi)
 *   node scripts/sync-sdk.js --push     bu depo → Bot Manager (değişiklik burada yapıldıysa)
 *   --bm <klasör>                       Bot Manager deposu (varsayılan: ../Voxnup.BotManager
 *                                       ya da VOXNUP_BOTMANAGER_DIR)
 * Karşılaştırmada satır sonları (CRLF/LF) yok sayılır.
 */
const fs = require('fs');
const path = require('path');

const argv = process.argv.slice(2);
const bmIdx = argv.indexOf('--bm');
const bmDir = path.resolve(bmIdx >= 0 ? argv[bmIdx + 1] : (process.env.VOXNUP_BOTMANAGER_DIR || path.join(__dirname, '..', '..', 'Voxnup.BotManager')));
const bmFile = path.join(bmDir, 'Voxnup.BotManager', 'Sdk', 'voxnup-sdk.js');
const localFile = path.join(__dirname, '..', 'lib', 'core', 'voxnup-sdk.js');

const norm = (s) => s.replace(/\r\n/g, '\n');

if (!fs.existsSync(bmFile)) {
    console.error('Bot Manager SDK dosyası bulunamadı: ' + bmFile + ' (--bm ile klasör verin)');
    process.exit(2);
}
const bm = norm(fs.readFileSync(bmFile, 'utf8'));
const local = norm(fs.readFileSync(localFile, 'utf8'));

if (argv.includes('--check')) {
    if (bm === local) { console.log('voxnup-sdk.js eşit.'); process.exit(0); }
    console.error('voxnup-sdk.js FARKLI: ' + bmFile + ' <> ' + localFile);
    console.error('Değişiklik Bot Manager\'daysa: node scripts/sync-sdk.js ; burada yapıldıysa: node scripts/sync-sdk.js --push');
    process.exit(1);
}
if (argv.includes('--push')) {
    // Bot Manager deposu CRLF tutuyor; satır sonlarını onunkine uydur.
    const crlf = /\r\n/.test(fs.readFileSync(bmFile, 'utf8'));
    fs.writeFileSync(bmFile, crlf ? local.replace(/\n/g, '\r\n') : local);
    console.log('Kopyalandı: ' + localFile + ' → ' + bmFile);
} else {
    fs.writeFileSync(localFile, bm);
    console.log('Kopyalandı: ' + bmFile + ' → ' + localFile);
}
