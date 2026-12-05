'use strict';
/**
 * Bot sesi sürücü arayüzü (ayrıntı: docs/INTERNALS.md "Ses sürücüsü").
 *
 * SDK çekirdeği ses için yalnız __h_voice(cmd, argsJson) çağırır (eşzamanlı, JSON döner) ve
 * sonuçları "voice" olaylarıyla bekler. Node host'u bu çağrıları bir sürücüye iletir:
 *
 *   createVoiceDriver(ctx) → driver
 *     ctx.log(level, text)            'trace' | 'info' | 'warn' | 'error'
 *     ctx.sendWs(action, data) → bool  ses sinyalleşmesi (bot_voice_join, joined_janus_room,
 *                                      leave_room, voice_activity); hız sınırına sayılmaz
 *     ctx.emit(event)                  { type: 'ready'|'failed'|'start'|'end'|'left'|'speak'|'moving', ... }
 *     ctx.mediaRoot                    göreli dosya yollarının kökü
 *     ctx.options                      kullanıcının `voice` seçenekleri (ör. stunServers, ffmpegPath)
 *
 *   driver.command(cmd, args) → { ok: true, ... } | { ok: false, error }
 *       cmd: join {roomKey} | leave | play {id, source, volume?, loop} | stop | pause | resume
 *            | volume {value} → {volume} | state → {roomKey, connected, joining, canSpeak, playing, paused, source, volume}
 *   driver.onServerMessage(evt, text)  her WS olayı (SDK'dan ÖNCE çağrılır)
 *   driver.onDisconnected()            Voxnup WS koptu
 *   driver.dispose()                   bot durdu
 *
 * Gerçek sürücü lib/voice/webrtc.js'tedir (werift + Opus; kendiliğinden kullanılır). Başka bir sürücü
 * `new VoxBot({ voice: { driver: fabrika } })` ile verilebilir. Boş sürücü yalnız webrtc.js yoksa devreye girer.
 */

const NOT_AVAILABLE = 'Bot sesi bu @voxnup/bot sürümünde henüz yok (yakında). Ses için şimdilik Bot Manager kullanın.';

function createNullVoiceDriver() {
    return {
        command(cmd) {
            switch (cmd) {
                case 'state':
                    return { ok: true, roomKey: null, connected: false, joining: false, canSpeak: false, playing: false, paused: false, source: null, volume: 1 };
                case 'leave':
                    return { ok: true, wasConnected: false };
                default:
                    return { ok: false, error: NOT_AVAILABLE };
            }
        },
        onServerMessage() { },
        onDisconnected() { },
        dispose() { },
    };
}

/** Kullanılacak sürücü fabrikası: seçenek > lib/voice/webrtc.js > boş sürücü. */
function resolveVoiceFactory(voiceOptions) {
    if (voiceOptions && typeof voiceOptions.driver === 'function') return voiceOptions.driver;
    try {
        // eslint-disable-next-line global-require
        const mod = require('./webrtc');
        if (mod && typeof mod.createVoiceDriver === 'function') return mod.createVoiceDriver;
    } catch (e) {
        if (e.code !== 'MODULE_NOT_FOUND' || !String(e.message).includes('webrtc')) throw e;
    }
    return createNullVoiceDriver;
}

module.exports = { createNullVoiceDriver, resolveVoiceFactory, VOICE_NOT_AVAILABLE: NOT_AVAILABLE };
