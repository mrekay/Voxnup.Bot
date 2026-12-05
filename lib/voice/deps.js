'use strict';
/**
 * Ses bağımlılıklarının tembel yüklenmesi. Hepsi saf JS/WASM (derleme aracı gerekmez) ve
 * package.json'da optionalDependencies: `npm install` varsayılan olarak kurar, sesi hiç
 * kullanmayan bot onları yüklemez (yalnız voice.join/play'de require edilir). Kurulum boyutundan
 * kaçınmak isteyen `npm install --omit=optional` ile kurabilir; o zaman voice.join anlaşılır
 * bir hata verir.
 */

const INSTALL_HINT = 'Bot sesi için gereken paketler kurulu değil. Kurmak için: npm install werift opusscript mpg123-decoder @wasm-audio-decoders/ogg-vorbis';

function missing(name, e) {
    const err = new Error(`${INSTALL_HINT} (eksik: ${name})`);
    err.code = 'VOXNUP_VOICE_DEPS';
    err.cause = e;
    return err;
}

function isMissing(e, name) {
    return e && (e.code === 'MODULE_NOT_FOUND' || e.code === 'ERR_MODULE_NOT_FOUND') && String(e.message).includes(name);
}

let werift;
function loadWerift() {
    if (werift) return werift;
    try {
        // eslint-disable-next-line global-require
        werift = require('werift');
    } catch (e) {
        if (isMissing(e, 'werift')) throw missing('werift', e);
        throw e;
    }
    return werift;
}

let OpusScript;
function loadOpus() {
    if (OpusScript) return OpusScript;
    try {
        // eslint-disable-next-line global-require
        OpusScript = require('opusscript');
    } catch (e) {
        if (isMissing(e, 'opusscript')) throw missing('opusscript', e);
        throw e;
    }
    return OpusScript;
}

/** Ses bağımlılıkları kurulu mu (yüklemeden bakar). */
function voiceDepsAvailable() {
    for (const name of ['werift', 'opusscript']) {
        try { require.resolve(name); } catch (_) { return false; }
    }
    return true;
}

// mpg123-decoder ve ogg-vorbis yalnız ESM: dinamik import (Node 18+ CJS'den çalışır).
const esm = new Map();
function importEsm(name) {
    if (!esm.has(name)) {
        esm.set(name, import(name).catch((e) => {
            esm.delete(name);
            if (isMissing(e, name)) throw missing(name, e);
            throw e;
        }));
    }
    return esm.get(name);
}

module.exports = { loadWerift, loadOpus, importEsm, voiceDepsAvailable, INSTALL_HINT };
