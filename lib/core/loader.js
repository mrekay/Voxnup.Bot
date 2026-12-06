'use strict';
/**
 * Ortak SDK çekirdeğini (voxnup-sdk.js, Bot Manager'la birebir aynı dosya) Node'da çalıştırır.
 *
 * Bot Manager dosyayı Jint motorunda, __h_* host fonksiyonları global alandayken çalıştırır;
 * SDK de globalThis'e VoxBot, setTimeout, fetch, __voxnup_dispatch... yazar. Node'da gerçek
 * global alanı kirletmemek ve aynı süreçte birden çok bot çalıştırabilmek için dosya her bot
 * için ayrı bir "global" nesnenin (G) içinde çalıştırılır:
 *
 *     new Function('G', 'with (G) { <sdk> }')(G)
 *
 * G.globalThis === G olduğundan SDK'nın globalThis.X yazımları G'ye gider; bare setTimeout /
 * setInterval gibi adlar da önce G'de aranır. G'de olmayan adlar (JSON, Promise, Map, Error...)
 * gerçek Node global'inden gelir; böylece hatalar ve Promise'ler aynı "realm"de kalır
 * (vm.createContext'teki `instanceof Error` sorunları yok).
 */
const fs = require('fs');
const path = require('path');

const SDK_PATH = path.join(__dirname, 'voxnup-sdk.js');
const HOST_FUNCTIONS = ['__h_log', '__h_send', '__h_stateGet', '__h_stateSet', '__h_stateKeys', '__h_stateDelete',
    '__h_stateSave', '__h_fetch', '__h_setTimer', '__h_clearTimer', '__h_meta', '__h_setAvatar', '__h_voice', '__h_upload', '__h_notify'];

let compiled = null;
// İlk çekirdeğin ortak sınıfları (VoxApiError): instanceof bütün botlarda aynı sınıfı görsün.
let shared = null;

function compile() {
    if (compiled) return compiled;
    const source = fs.readFileSync(SDK_PATH, 'utf8');
    // Sonda "//# sourceURL" hata yığınlarında dosya adını gösterir.
    // eslint-disable-next-line no-new-func
    compiled = new Function('G', 'with (G) {\n' + source + '\n}\n//# sourceURL=voxnup-sdk.js');
    return compiled;
}

/**
 * Bir bot için yeni SDK çekirdeği oluşturur.
 * @param {object} host  __h_* karşılıkları: { log, send, stateGet, stateSet, stateKeys, stateDelete,
 *                       stateSave, fetch, setTimer, clearTimer, meta, setAvatar, voice, upload }
 * @returns {{ G: object, VoxBot: Function, dispatch: Function, commands: Function }}
 */
function createCore(host) {
    const G = Object.create(null);
    G.globalThis = G;
    for (const name of HOST_FUNCTIONS) {
        const key = name.slice(4); // __h_log → log
        const fn = host[key];
        if (typeof fn !== 'function') throw new TypeError('SDK host fonksiyonu eksik: ' + key);
        G[name] = fn;
    }
    if (shared) G.__voxnup_shared = shared;
    compile()(G);
    if (!shared) shared = { VoxApiError: G.VoxApiError };
    if (typeof G.VoxBot !== 'function' || typeof G.__voxnup_dispatch !== 'function') {
        throw new Error('voxnup-sdk.js beklenen API\'yi kurmadı (VoxBot / __voxnup_dispatch).');
    }
    return {
        G,
        VoxBot: G.VoxBot,
        dispatch: G.__voxnup_dispatch,
        commands: G.__voxnup_commands,
    };
}

/** Yalnız prototip adlarını öğrenmek için (Node VoxBot'un iletici metotları). */
function probeCore() {
    const noop = () => { };
    const host = {};
    for (const name of HOST_FUNCTIONS) host[name.slice(4)] = noop;
    host.meta = () => '{}';
    host.stateKeys = () => '[]';
    host.voice = () => '{"ok":true}';
    return createCore(host);
}

module.exports = { createCore, probeCore, SDK_PATH, HOST_FUNCTIONS };
