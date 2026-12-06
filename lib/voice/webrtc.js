'use strict';
/**
 * Bot sesi sürücüsü: botun ses odası bağlantısı (bot başına en çok bir oda; kullanıcılar gibi).
 * Bot Manager Core/Voice/BotVoiceSession.cs'in Node karşılığı; komutlar, olaylar ve dönüşler aynı.
 *
 * Akış: SDK voice.join(roomKey) → WS bot_voice_join → sunucu yetkiyi kullanıcıyla aynı yoldan
 * denetler → bot_voice_ready {url, janus_room, pin, display, can_speak, bitrate} → VoxMan'a
 * yayıncı olarak katıl → WS joined_janus_room (sunucu "Konuş" izni yoksa VoxMan'da susturur)
 * → konuşabiliyorsa ses yayınını kur → SDK'ya "ready".
 *
 * Bot API v1 (ready.capabilities.features 'voice.signalling'): aynı akış istek/yanıtla —
 * voice.join → {server:{url, room, pin, display, bitrate}, can_speak} → VoxMan → voice.connected
 * {publisher_id, private_id}; voice.activity, voice.leave; olaylar voice.disconnected,
 * voice.move_requested, voice.speak_updated.
 *
 * Ağır bağımlılıklar (werift, opusscript, çözücüler) yalnız katılım/çalma anında yüklenir.
 */
const { VoxManPublisher } = require('./voxman');
const { VoicePlayer } = require('./player');
const { openSource } = require('./sources');
const { VoiceFormat, clampVolume } = require('./format');
const { loadWerift, loadOpus } = require('./deps');
const pkg = require('../../package.json');

const DEFAULT_STUN = ['stun:stun.l.google.com:19302']; // web istemcisiyle aynı; TURN yok (platformda da yok)
const USER_AGENT = `VoxnupBot/${pkg.version} (@voxnup/bot; node ${process.versions.node})`;

// Ses dışı mesajlarda JSON ayrıştırmamak için hızlı süzgeç.
const VOICE_HINT = /bot_voice|janus|speak|stage_|afk_|voice_moved|"voice\./;

function createVoiceDriver(ctx) {
    const log = (level, text) => { try { ctx.log(level, text); } catch (_) { /* */ } };
    const opts = ctx.options || {};
    const stunServers = Array.isArray(opts.stunServers) ? opts.stunServers.map(String) : DEFAULT_STUN;
    const hostFetch = (ctx.host && ctx.host.options && ctx.host.options.fetch) || {};
    const sourceOptions = {
        mediaRoot: ctx.mediaRoot,
        sandbox: opts.sandbox !== false,
        blockPrivateNetworks: opts.blockPrivateNetworks !== undefined ? opts.blockPrivateNetworks !== false : hostFetch.blockPrivateNetworks !== false,
        ffmpegPath: opts.ffmpegPath,
        userAgent: USER_AGENT,
    };

    let pendingRoom = null; // bot_voice_join gönderildi, yanıt bekleniyor
    let roomKey = null;     // bağlı (ya da bağlanıyor) olunan oda
    let pub = null;
    let player = null;
    let source = null;
    let canSpeak = false;
    let bitrate = VoiceFormat.defaultBitrate;
    let volume = 1;
    let generation = 0;     // eski bağlantının geç gelen olaylarını ayırmak için
    let disposed = false;
    let v1 = false;         // Bot API v1 sinyalleşmesi (join'de SDK söyler)

    const ok = (extra) => Object.assign({ ok: true }, extra || {});
    const err = (message) => ({ ok: false, error: message });
    const emit = (type, data) => { if (!disposed) ctx.emit(Object.assign({ type }, data)); };
    const send = (action, data) => { try { return ctx.sendWs(action, data); } catch (e) { log('warn', e.message); return false; } };
    /** v1 isteği; hata günlüğe yazılır ve yeniden fırlatılır. */
    const request = (op, data) => {
        if (typeof ctx.request !== 'function') return Promise.reject(new Error('Bu host Bot API v1 isteği desteklemiyor.'));
        return Promise.resolve().then(() => ctx.request(op, data));
    };
    const quiet = (pr) => { pr.catch((e) => log('trace', (e && e.message) || String(e))); };
    const sendLeave = (room) => {
        if (v1) quiet(request('voice.leave', {}));
        else send('leave_room', { room_id: room });
    };
    const sendActivity = (room) => {
        if (v1) { quiet(request('voice.activity', { room_id: room })); return true; }
        return send('voice_activity', { room_id: room });
    };

    // ------------------------------------------------------------------ komutlar
    function join(key, useV1) {
        if (!key || !String(key).trim()) return err('roomKey gerekli.');
        if (useV1 !== undefined) v1 = !!useV1;
        key = String(key);
        if (roomKey === key && pub) return ok({ already: true });
        // Bağımlılıklar burada denetlenir: eksikse anlaşılır hata, sunucuya hiç gidilmez.
        try { loadWerift(); loadOpus(); } catch (e) { return err(e.message); }
        tearDown(); // başka odadaysa önce oradan çık (sunucu da eski odadan düşürür)
        roomKey = null;
        pendingRoom = key;
        generation++;
        if (v1) {
            const gen = generation;
            request('voice.join', { room_id: key, self_deaf: true }).then((r) => {
                if (generation !== gen || pendingRoom !== key) return;
                const sv = (r && r.server) || {};
                onReady({ room_id: key, can_speak: !!r.can_speak, bitrate: sv.bitrate, url: sv.url, janus_room: sv.room, pin: sv.pin, display: sv.display });
            }, (e) => {
                if (generation !== gen || pendingRoom !== key) return;
                pendingRoom = null;
                const code = e && e.code;
                const full = code === 'conflict' && e.details && e.details.reason === 'room_full';
                emit('failed', { roomKey: key, reason: full ? 'room_full' : (code === 'missing_permission' ? 'denied' : 'failed'), error: (e && e.message) || 'Ses odasına katılınamadı.' });
            });
            return ok();
        }
        if (!send('bot_voice_join', { room_id: key })) {
            pendingRoom = null;
            return err('Voxnup bağlantısı yok.');
        }
        return ok();
    }

    function leave(reason) {
        const room = roomKey || pendingRoom;
        pendingRoom = null;
        roomKey = null;
        generation++;
        tearDown();
        if (!room) return ok({ wasConnected: false });
        sendLeave(room);
        emit('left', { roomKey: room, reason });
        return ok();
    }

    function play(src, vol, loop, id) {
        if (!src || !String(src).trim()) return err('Çalınacak kaynak (dosya ya da adres) gerekli.');
        if (!pub || !roomKey) return err('Bot bir ses odasına bağlı değil (önce voice.join).');
        if (!canSpeak || !pub.publishing) return err('Bu odada konuşma iznin yok.');
        const p = pub;
        const room = roomKey;
        stopPlayer();
        if (vol !== undefined && vol !== null && Number.isFinite(Number(vol))) volume = clampVolume(vol);
        const pl = new VoicePlayer({
            open: (signal) => openSource(src, Object.assign({ signal }, sourceOptions)),
            sendOpus: (packet) => p.sendOpus(packet),
            setSpeaking: (on) => p.setSpeaking(on),
            activity: () => sendActivity(room),
            bitrate,
            volume,
            loop,
        });
        pl.onStarted = () => { if (player === pl) emit('start', { id, source: src, roomKey: room }); };
        pl.onEnded = (reason, error) => {
            if (player === pl) { player = null; source = null; }
            const e = { id, source: src, roomKey: room, reason };
            if (error) e.error = error;
            emit('end', e);
        };
        player = pl;
        source = src;
        pl.start();
        return ok();
    }

    function setPaused(on) {
        if (!player) return err('Çalan bir şey yok.');
        player.paused = on;
        return ok();
    }

    function setVolume(v) {
        const n = Number(v);
        if (v === undefined || v === null || !Number.isFinite(n)) return err('Ses düzeyi 0 ile 2 arasında bir sayı olmalı.');
        volume = clampVolume(n);
        if (player) player.volume = volume;
        return ok({ volume });
    }

    function state() {
        return ok({
            roomKey,
            joining: pendingRoom !== null || (roomKey !== null && pub === null),
            connected: pub !== null,
            canSpeak,
            playing: !!player && !player.paused,
            paused: !!player && player.paused,
            source,
            volume,
        });
    }

    // ------------------------------------------------------------------ sunucu olayları
    function onServerMessage(evt, text) {
        if (disposed) return;
        if (typeof text === 'string' && !VOICE_HINT.test(text)) return;
        if (!evt || typeof evt !== 'object') return;
        if (evt.operation === 'event') { onV1Event(evt.t, evt.d || {}); return; }

        if (evt.status === 'error' && evt.action === 'bot_voice_join') {
            const room = pendingRoom;
            pendingRoom = null;
            if (room) emit('failed', { roomKey: room, reason: 'denied', error: evt.message || 'Katılım reddedildi.' });
            return;
        }
        const d = evt.data && typeof evt.data === 'object' ? evt.data : null;
        switch (evt.operation) {
            case 'bot_voice_ready':
                if (d) onReady(d);
                break;
            case 'bot_voice_failed': {
                const room = pendingRoom;
                if (room && d && d.room_id === room) {
                    pendingRoom = null;
                    emit('failed', { roomKey: room, reason: d.reason || 'failed', error: d.reason === 'room_full' ? 'Oda dolu.' : 'Ses odasına katılınamadı.' });
                }
                break;
            }
            case 'kicked_from_janus':
            case 'afk_kicked':
                // Oda değiştirirken sunucu eski bağlantıya da kicked_from_janus yollar; bekleyen katılım varsa yok sayılır.
                if (pendingRoom !== null || roomKey === null) break;
                drop('kicked');
                break;
            case 'voice_speak_denied':
            case 'stage_demoted':
                if (d && d.room_id === roomKey) speakChanged(false);
                break;
            case 'stage_promoted':
                if (d && d.room_id === roomKey) speakChanged(true);
                break;
            case 'voice_moved':
            case 'afk_moved': {
                // Moderatör ya da AFK süpürmesi başka odaya taşıdı: istemciler gibi bot da varış odasına
                // kendisi katılır (sunucu VoxMan bağlantısını taşıyamaz). Çalan ses durur.
                const to = d && d.room_id;
                if (roomKey !== null && to && to !== roomKey) {
                    emit('moving', { roomKey: to, reason: evt.operation === 'afk_moved' ? 'afk' : 'moved' });
                    join(to);
                }
                break;
            }
            default:
                break;
        }
    }

    /** Bot API v1 ses olayları (botun kendi bağlantısı; intent'siz gelir). */
    function onV1Event(t, d) {
        switch (t) {
            case 'voice.disconnected':
                if (pendingRoom !== null || roomKey === null) break;
                if (d.room_id && d.room_id !== roomKey) break;
                drop(d.reason === 'afk' ? 'afk' : 'kicked');
                break;
            case 'voice.speak_updated':
                if (d.room_id === roomKey) speakChanged(!!d.can_speak);
                break;
            case 'voice.move_requested': {
                const to = d.room_id;
                if (roomKey !== null && to && to !== roomKey) {
                    emit('moving', { roomKey: to, reason: d.reason === 'afk' ? 'afk' : 'moved' });
                    join(to);
                }
                break;
            }
            default: break;
        }
    }

    /** Voxnup WS koptu: sunucu bizi sesli odadan zaten çıkardı. */
    function onDisconnected() {
        const room = roomKey;
        if (room === null && pendingRoom === null) return;
        pendingRoom = null;
        roomKey = null;
        generation++;
        tearDown();
        if (room) emit('left', { roomKey: room, reason: 'disconnected' });
    }

    function onReady(d) {
        const room = d.room_id;
        if (!room || room !== pendingRoom) return; // eski/istenmemiş yanıt
        pendingRoom = null;
        roomKey = room;
        canSpeak = !!d.can_speak;
        bitrate = Number(d.bitrate) > 0 ? Number(d.bitrate) : VoiceFormat.defaultBitrate;
        const gen = generation;
        connect(gen, room, String(d.url || ''), Number(d.janus_room) || 0, d.pin != null ? String(d.pin) : room,
            typeof d.display === 'string' ? d.display : JSON.stringify(d.display || {}));
    }

    async function connect(gen, room, url, janusRoom, pin, display) {
        const p = new VoxManPublisher(log);
        p.on('lost', (reason) => {
            if (generation === gen && pub === p) {
                log('warn', 'Ses bağlantısı düştü: ' + reason);
                drop('lost');
            }
        });
        try {
            if (!/^wss?:\/\//i.test(url)) throw new Error('Sunucu geçerli bir VoxMan adresi vermedi.');
            log('info', `VoxMan'a bağlanılıyor (${room})...`);
            const joined = await withDeadline(p.join(url, janusRoom, pin, display), 45000);
            if (generation !== gen) { await p.dispose(); return; }
            // Tarayıcıyla aynı: sunucu yayıncı kimliğini öğrenir (atma, susturma, sahne bunu kullanır).
            if (v1) {
                const data = { room_id: room, publisher_id: Number(joined && joined.id) || 0 };
                if (joined && joined.private_id != null) data.private_id = Number(joined.private_id) || 0;
                await withDeadline(request('voice.connected', data), 15000);
                if (generation !== gen) { await p.dispose(); return; }
            } else send('joined_janus_room', { room_key: room, janus_data: joined });
            const speak = canSpeak;
            if (speak) await withDeadline(p.publish(stunServers), 45000);
            if (generation !== gen) { await p.dispose(); return; }
            pub = p;
            log('info', `Ses odasına katılındı (${room})${speak ? '' : ' — konuşma izni yok, yalnız dinleyici'}.`);
            emit('ready', { roomKey: room, canSpeak: speak });
        } catch (e) {
            try { await p.dispose(); } catch (_) { /* */ }
            if (generation !== gen) return;
            roomKey = null;
            generation++;
            sendLeave(room);
            emit('failed', { roomKey: room, reason: 'voxman', error: (e && e.message) || String(e) });
        }
    }

    function speakChanged(on) {
        if (canSpeak === on) return;
        canSpeak = on;
        if (!on) stopPlayer();
        const p = pub;
        const gen = generation;
        if (on && p && !p.publishing) {
            withDeadline(p.publish(stunServers), 30000).then(() => {
                if (generation === gen) emit('speak', { roomKey, canSpeak: true });
            }, (e) => log('warn', 'Yayın başlatılamadı: ' + e.message));
            return;
        }
        emit('speak', { roomKey, canSpeak: on });
    }

    function drop(reason) {
        const room = roomKey;
        if (room === null) return;
        roomKey = null;
        generation++;
        tearDown();
        // Sunucu tarafı da temizlensin (kick/AFK'da zaten çıkarılmıştır; tekrar zararsız).
        sendLeave(room);
        emit('left', { roomKey: room, reason });
    }

    // ------------------------------------------------------------------ yardımcılar
    function stopPlayer() {
        const p = player;
        player = null;
        source = null;
        if (p) p.stop();
    }

    function tearDown() {
        stopPlayer();
        const p = pub;
        pub = null;
        canSpeak = false;
        if (p) p.dispose().catch(() => {});
    }

    return {
        command(cmd, args) {
            const a = args && typeof args === 'object' ? args : {};
            if (disposed) return err('Bot durduruldu.');
            switch (cmd) {
                case 'join': return join(a.roomKey, a.signalling === 'v1');
                case 'leave': return leave('leave');
                case 'play': return play(a.source == null ? '' : String(a.source), a.volume, !!a.loop, Number(a.id) || 0);
                case 'stop': stopPlayer(); return ok();
                case 'pause': return setPaused(true);
                case 'resume': return setPaused(false);
                case 'volume': return setVolume(a.value);
                case 'state': return state();
                default: return err('Bilinmeyen ses komutu: ' + cmd);
            }
        },
        onServerMessage,
        onDisconnected,
        dispose() {
            if (disposed) return;
            const room = roomKey || pendingRoom;
            generation++;
            pendingRoom = null;
            roomKey = null;
            tearDown();
            if (room) sendLeave(room);
            disposed = true;
        },
        /** Tanılama (testler ve canlı denetim için): yayın istatistikleri. */
        get stats() {
            return pub ? { packetsSent: pub.packetsSent, bytesSent: pub.bytesSent, publishing: pub.publishing } : null;
        },
    };
}

function withDeadline(promise, ms) {
    let t;
    return Promise.race([
        promise,
        new Promise((_, reject) => { t = setTimeout(() => reject(new Error('VoxMan zaman aşımı.')), ms); }),
    ]).finally(() => clearTimeout(t));
}

module.exports = { createVoiceDriver };
