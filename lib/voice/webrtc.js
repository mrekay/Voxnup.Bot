'use strict';
/**
 * Bot sesi sürücüsü: botun ses odası bağlantıları. Kullanıcı aynı anda tek odadadır; bot ise
 * kanal başına bir odada bulunabilir (sunucu features 'voice.multi_channel'): her oda ayrı bir
 * oturumdur (kendi VoxMan bağlantısı, çalıcısı, ses düzeyi ve durumu). Tek bir radyo botu böylece
 * birçok kanalda aynı anda çalar. Bot Manager Core/Voice/BotVoiceSession.cs'in Node karşılığı;
 * komutlar, olaylar ve dönüşler aynı.
 *
 * Akış (oda başına): SDK voice.join(roomKey) → WS bot_voice_join → sunucu yetkiyi kullanıcıyla aynı
 * yoldan denetler → bot_voice_ready {url, janus_room, pin, display, can_speak, bitrate, channel_id}
 * → VoxMan'a yayıncı olarak katıl → WS joined_janus_room (sunucu "Konuş" izni yoksa VoxMan'da
 * susturur) → konuşabiliyorsa ses yayınını kur → SDK'ya "ready".
 *
 * Bot API v1 (ready.capabilities.features 'voice.signalling'): aynı akış istek/yanıtla —
 * voice.join → {voice_state, server:{url, room, pin, display, bitrate}, can_speak} → VoxMan →
 * voice.connected {room_id, publisher_id, private_id}; voice.activity, voice.leave {channel_id};
 * olaylar voice.disconnected, voice.move_requested, voice.speak_updated (room_id / channel_id taşır).
 * v1 bağlantısı koparsa odalar bırakılmaz (sunucu oturumu 2 dk tutar): 'resumed' gelirse sürer,
 * yeni oturum ('ready') açılırsa odalardan çıkılır.
 *
 * Oturum seçimi: komutlar (play, stop, state…) args.channelKey ya da args.roomKey ile oturum seçer;
 * yoksa son katılınan oturuma gider (tek odalı botlar eskisi gibi çalışır). join'de channelKey
 * bilinirse aynı kanaldaki oturum yeni odaya taşınır; bilinmezse sunucunun yanıtındaki kanalla
 * eşlenir. Sunucu tek oda destekliyorsa (multi:false ya da yanıtta kanal yok) katılım öteki
 * oturumları kapatır (eski davranış).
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

// Ses dışı mesajlarda JSON ayrıştırmamak için hızlı süzgeç (v1 ready/resumed: kopuş sonrası).
const VOICE_HINT = /bot_voice|janus|speak|stage_|afk_|voice_moved|"voice\.|"t":"(ready|resumed)"/;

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

    /** Oturumlar (oda başına; katılım sırasıyla). */
    const sessions = [];
    let order = 0;
    let disposed = false;
    let v1 = false;         // Bot API v1 sinyalleşmesi (join'de SDK söyler)
    let multi = null;       // sunucu kanal başına oda destekliyor mu (null: bilinmiyor, yanıttan anlaşılır)
    let suspended = false;  // v1 bağlantısı koptu, oturum sürdürülebilir

    const ok = (extra) => Object.assign({ ok: true }, extra || {});
    const err = (message) => ({ ok: false, error: message });
    const emit = (type, s, data) => {
        if (disposed) return;
        const e = Object.assign({ type }, data);
        if (s && s.channelKey && e.channelKey === undefined) e.channelKey = s.channelKey;
        ctx.emit(e);
    };
    const send = (action, data) => { try { return ctx.sendWs(action, data); } catch (e) { log('warn', e.message); return false; } };
    /** v1 isteği; hata günlüğe yazılır ve yeniden fırlatılır. */
    const request = (op, data) => {
        if (typeof ctx.request !== 'function') return Promise.reject(new Error('Bu host Bot API v1 isteği desteklemiyor.'));
        return Promise.resolve().then(() => ctx.request(op, data));
    };
    const quiet = (pr) => { pr.catch((e) => log('trace', (e && e.message) || String(e))); };
    const sendLeave = (s, room) => {
        // Kanal başına oda sunucusunda yalnız bu oturum; eski sunucuda alansız (tek oda).
        if (v1) quiet(request('voice.leave', multi !== true ? {} : s.channelKey ? { channel_id: s.channelKey } : { room_id: room }));
        else send('leave_room', { room_id: room });
    };
    const sendActivity = (room) => {
        if (v1) { quiet(request('voice.activity', { room_id: room })); return true; }
        return send('voice_activity', { room_id: room });
    };

    // ------------------------------------------------------------------ oturumlar
    function newSession(channelKey) {
        const s = {
            channelKey: channelKey || null,
            pendingRoom: null, // katılım istendi, yanıt bekleniyor
            roomKey: null,     // bağlı (ya da bağlanıyor) olunan oda
            pub: null, player: null, source: null, canSpeak: false,
            bitrate: VoiceFormat.defaultBitrate, volume: 1,
            generation: 0,     // eski bağlantının geç gelen olaylarını ayırmak için
            order: 0,
        };
        sessions.push(s);
        return s;
    }
    function removeSession(s) {
        const i = sessions.indexOf(s);
        if (i >= 0) sessions.splice(i, 1);
    }
    const byRoom = (room) => (room ? sessions.find((s) => s.roomKey === room) || null : null);
    const byPending = (room) => (room ? sessions.find((s) => s.pendingRoom === room) || null : null);
    const byChannel = (ch) => (ch ? sessions.find((s) => s.channelKey === ch) || null : null);
    /** Son katılınan oturum (tek odalı botların varsayılanı). */
    const latest = () => sessions.reduce((a, s) => (!a || s.order > a.order ? s : a), null);
    /** Komutun oturumu: channelKey / roomKey; ikisi de yoksa son katılınan. */
    function pick(a) {
        if (a.channelKey) return byChannel(String(a.channelKey));
        if (a.roomKey) return byRoom(String(a.roomKey)) || byPending(String(a.roomKey));
        return latest();
    }

    // ------------------------------------------------------------------ komutlar
    function join(key, channelKey, useV1, useMulti) {
        if (!key || !String(key).trim()) return err('roomKey gerekli.');
        if (useV1 !== undefined) v1 = !!useV1;
        if (useMulti !== undefined && useMulti !== null) multi = !!useMulti;
        key = String(key);
        channelKey = channelKey ? String(channelKey) : null;
        const cur = byRoom(key);
        if (cur && cur.pub) { cur.order = ++order; return ok({ already: true }); }
        // Bağımlılıklar burada denetlenir: eksikse anlaşılır hata, sunucuya hiç gidilmez.
        try { loadWerift(); loadOpus(); } catch (e) { return err(e.message); }
        // Oturum: aynı oda (bağlanıyor) > aynı kanal (sunucu taşır) > tek oda sunucusunda son oturum > yeni.
        let s = cur || byPending(key) || byChannel(channelKey);
        if (!s && multi === false) s = latest();
        if (!s) s = newSession(channelKey);
        if (channelKey) s.channelKey = channelKey;
        tearDown(s); // aynı kanalda başka odadaysa önce oradan çık (sunucu da eski odadan düşürür)
        s.roomKey = null;
        s.pendingRoom = key;
        s.order = ++order;
        s.generation++;
        if (v1) {
            const gen = s.generation;
            request('voice.join', { room_id: key, self_deaf: true }).then((r) => {
                if (s.generation !== gen || s.pendingRoom !== key) return;
                const sv = (r && r.server) || {};
                const vs = (r && r.voice_state) || {};
                onReady({ room_id: key, channel_id: vs.channel_id, can_speak: !!r.can_speak, bitrate: sv.bitrate, url: sv.url, janus_room: sv.room, pin: sv.pin, display: sv.display });
            }, (e) => {
                if (s.generation !== gen || s.pendingRoom !== key) return;
                s.pendingRoom = null;
                if (!s.roomKey) removeSession(s);
                const code = e && e.code;
                const full = code === 'conflict' && e.details && e.details.reason === 'room_full';
                const reason = full ? 'room_full' : code === 'missing_permission' ? 'denied' : code === 'limit_reached' ? 'limit' : 'failed';
                emit('failed', s, { roomKey: key, reason, error: (e && e.message) || 'Ses odasına katılınamadı.' });
            });
            return ok();
        }
        if (!send('bot_voice_join', { room_id: key })) {
            s.pendingRoom = null;
            removeSession(s);
            return err('Voxnup bağlantısı yok.');
        }
        return ok();
    }

    /** Oturumdan çık. s yoksa hepsinden (alansız leave). */
    function leave(s, reason) {
        const list = s ? [s] : sessions.slice();
        let any = false;
        for (const x of list) {
            const room = x.roomKey || x.pendingRoom;
            x.pendingRoom = null;
            x.roomKey = null;
            x.generation++;
            tearDown(x);
            removeSession(x);
            if (!room) continue;
            any = true;
            sendLeave(x, room);
            emit('left', x, { roomKey: room, reason });
        }
        return any ? ok() : ok({ wasConnected: false });
    }

    function play(s, src, vol, loop, id) {
        if (!src || !String(src).trim()) return err('Çalınacak kaynak (dosya ya da adres) gerekli.');
        if (!s || !s.pub || !s.roomKey) return err('Bot bir ses odasına bağlı değil (önce voice.join).');
        if (!s.canSpeak || !s.pub.publishing) return err('Bu odada konuşma iznin yok.');
        const p = s.pub;
        const room = s.roomKey;
        stopPlayer(s);
        if (vol !== undefined && vol !== null && Number.isFinite(Number(vol))) s.volume = clampVolume(vol);
        const pl = new VoicePlayer({
            open: (signal) => openSource(src, Object.assign({ signal }, sourceOptions)),
            sendOpus: (packet) => p.sendOpus(packet),
            setSpeaking: (on) => p.setSpeaking(on),
            activity: () => sendActivity(room),
            bitrate: s.bitrate,
            volume: s.volume,
            loop,
        });
        pl.onStarted = () => { if (s.player === pl) emit('start', s, { id, source: src, roomKey: room }); };
        pl.onEnded = (reason, error) => {
            if (s.player === pl) { s.player = null; s.source = null; }
            const e = { id, source: src, roomKey: room, reason };
            if (error) e.error = error;
            emit('end', s, e);
        };
        s.player = pl;
        s.source = src;
        pl.start();
        return ok();
    }

    function setPaused(s, on) {
        if (!s || !s.player) return err('Çalan bir şey yok.');
        s.player.paused = on;
        return ok();
    }

    function setVolume(s, v) {
        const n = Number(v);
        if (v === undefined || v === null || !Number.isFinite(n)) return err('Ses düzeyi 0 ile 2 arasında bir sayı olmalı.');
        if (!s) return ok({ volume: clampVolume(n) }); // oturum yok: bir sonraki katılımı etkilemez
        s.volume = clampVolume(n);
        if (s.player) s.player.volume = s.volume;
        return ok({ volume: s.volume });
    }

    function stateOf(s) {
        if (!s) return { roomKey: null, channelKey: null, joining: false, connected: false, canSpeak: false, playing: false, paused: false, source: null, volume: 1 };
        return {
            roomKey: s.roomKey,
            channelKey: s.channelKey,
            joining: s.pendingRoom !== null || (s.roomKey !== null && s.pub === null),
            connected: s.pub !== null,
            canSpeak: s.canSpeak,
            playing: !!s.player && !s.player.paused,
            paused: !!s.player && s.player.paused,
            source: s.source,
            volume: s.volume,
        };
    }

    // ------------------------------------------------------------------ sunucu olayları
    function onServerMessage(evt, text) {
        if (disposed) return;
        if (typeof text === 'string' && !VOICE_HINT.test(text)) return;
        if (!evt || typeof evt !== 'object') return;
        if (evt.operation === 'event') { onV1Event(evt.t, evt.d || {}); return; }

        if (evt.status === 'error' && evt.action === 'bot_voice_join') {
            // Hangi odanın reddi olduğu bilinmez: en son bekleyen katılım.
            const s = sessions.filter((x) => x.pendingRoom !== null).sort((a, b) => b.order - a.order)[0];
            if (s) {
                const room = s.pendingRoom;
                s.pendingRoom = null;
                if (!s.roomKey) removeSession(s);
                emit('failed', s, { roomKey: room, reason: 'denied', error: evt.message || 'Katılım reddedildi.' });
            }
            return;
        }
        const d = evt.data && typeof evt.data === 'object' ? evt.data : null;
        switch (evt.operation) {
            case 'bot_voice_ready':
                if (d) onReady(d);
                break;
            case 'bot_voice_failed': {
                const s = d && byPending(d.room_id);
                if (s) {
                    s.pendingRoom = null;
                    if (!s.roomKey) removeSession(s);
                    emit('failed', s, { roomKey: d.room_id, reason: d.reason || 'failed', error: d.reason === 'room_full' ? 'Oda dolu.' : 'Ses odasına katılınamadı.' });
                }
                break;
            }
            case 'kicked_from_janus':
            case 'afk_kicked':
                kicked(d && d.room_id, 'kicked');
                break;
            case 'voice_speak_denied':
            case 'stage_demoted': {
                const s = d && byRoom(d.room_id);
                if (s) speakChanged(s, false);
                break;
            }
            case 'stage_promoted': {
                const s = d && byRoom(d.room_id);
                if (s) speakChanged(s, true);
                break;
            }
            case 'voice_moved':
            case 'afk_moved':
                // Moderatör ya da AFK süpürmesi aynı kanalda başka odaya taşıdı: istemciler gibi bot da varış
                // odasına kendisi katılır (sunucu VoxMan bağlantısını taşıyamaz). O odada çalan ses durur.
                if (d) moved(d.room_id, d.channel_key, evt.operation === 'afk_moved' ? 'afk' : 'moved');
                break;
            default:
                break;
        }
    }

    /** Bot API v1 olayları: kendi ses bağlantısı (intent'siz) ve kopuş sonrası ready/resumed. */
    function onV1Event(t, d) {
        switch (t) {
            case 'voice.disconnected':
                kicked(d.room_id, d.reason === 'afk' ? 'afk' : 'kicked');
                break;
            case 'voice.speak_updated': {
                const s = byRoom(d.room_id);
                if (s) speakChanged(s, !!d.can_speak);
                break;
            }
            case 'voice.move_requested':
                moved(d.room_id, d.channel_id, d.reason === 'afk' ? 'afk' : 'moved');
                break;
            case 'resumed':
                suspended = false; // odalar yeni bağlantıya geçti, VoxMan bağlantıları sürüyor
                break;
            case 'ready':
                // Kopuştan sonra yeni oturum: sunucu eski odalardan çıkarıyor; VoxMan bağlantıları kapanır.
                if (suspended) {
                    suspended = false;
                    dropAll('disconnected', false);
                }
                break;
            default: break;
        }
    }

    /** Atıldı (ya da AFK): odası belliyse o oturum; değilse (eski sunucu) bekleyen katılım yoksa hepsi. */
    function kicked(room, reason) {
        if (room) {
            const s = byRoom(room);
            if (!s || s.pendingRoom !== null) return;
            // Kanalı bilinmeyen bir katılım sürerken gelen atılma, sunucunun aynı kanaldaki taşıması olabilir:
            // yeni odanın yanıtı eski oturumu zaten kapatır.
            if (sessions.some((x) => x !== s && x.pendingRoom !== null && (!x.channelKey || x.channelKey === s.channelKey))) return;
            drop(s, reason);
            return;
        }
        // Oda değiştirirken eski sunucu eski bağlantıya da kicked_from_janus yollar: bekleyen katılım varsa yok sayılır.
        if (sessions.some((s) => s.pendingRoom !== null)) return;
        for (const s of sessions.slice()) if (s.roomKey !== null) drop(s, reason);
    }

    function moved(to, channelKey, reason) {
        if (!to) return;
        let s = byChannel(channelKey);
        if (!s && sessions.length === 1) s = sessions[0];
        if (s && s.roomKey !== null && to !== s.roomKey) {
            if (!s.channelKey && channelKey) s.channelKey = String(channelKey);
            emit('moving', s, { roomKey: to, reason });
            join(to, s.channelKey);
        }
    }

    /** Voxnup WS koptu. v0: sunucu bizi sesli odalardan çıkardı. v1: oturum sürdürülebilir, odalar korunur. */
    function onDisconnected() {
        if (!sessions.length) return;
        if (v1) {
            suspended = true;
            // Yanıtı gelmemiş katılımlar düşer (istek kopuşla öldü).
            for (const s of sessions.slice()) {
                if (s.pendingRoom === null) continue;
                const room = s.pendingRoom;
                s.pendingRoom = null;
                s.generation++;
                if (!s.roomKey) removeSession(s);
                emit('failed', s, { roomKey: room, reason: 'disconnected', error: 'Voxnup bağlantısı koptu.' });
            }
            return;
        }
        dropAll('disconnected', false);
    }

    /** Bütün oturumları kapat; sendToServer false ise sunucuya leave gitmez. */
    function dropAll(reason, sendToServer) {
        for (const s of sessions.slice()) {
            const room = s.roomKey;
            s.pendingRoom = null;
            s.roomKey = null;
            s.generation++;
            tearDown(s);
            removeSession(s);
            if (room && sendToServer) sendLeave(s, room);
            if (room) emit('left', s, { roomKey: room, reason });
        }
    }

    function onReady(d) {
        const room = d.room_id;
        const s = byPending(room);
        if (!s) return; // eski/istenmemiş yanıt
        s.pendingRoom = null;
        s.roomKey = room;
        if (d.channel_id) s.channelKey = String(d.channel_id);
        // Sunucu kanal başına oda destekliyor mu: v1'de features (SDK join'de söyler); v0'da yanıt kanal taşır.
        const isMulti = multi !== null ? multi : !!d.channel_id;
        // Sunucunun bıraktırdığı oturumlar sessizce kapanır: tek oda sunucusunda hepsi, yoksa aynı kanaldaki.
        for (const o of sessions.slice()) {
            if (o === s) continue;
            if (isMulti && !(s.channelKey && o.channelKey === s.channelKey)) continue;
            o.generation++;
            o.pendingRoom = null;
            o.roomKey = null;
            tearDown(o);
            removeSession(o);
        }
        s.canSpeak = !!d.can_speak;
        s.bitrate = Number(d.bitrate) > 0 ? Number(d.bitrate) : VoiceFormat.defaultBitrate;
        connect(s, s.generation, room, String(d.url || ''), Number(d.janus_room) || 0, d.pin != null ? String(d.pin) : room,
            typeof d.display === 'string' ? d.display : JSON.stringify(d.display || {}));
    }

    async function connect(s, gen, room, url, janusRoom, pin, display) {
        const p = new VoxManPublisher(log);
        p.on('lost', (reason) => {
            if (s.generation === gen && s.pub === p) {
                log('warn', 'Ses bağlantısı düştü (' + room + '): ' + reason);
                drop(s, 'lost');
            }
        });
        try {
            if (!/^wss?:\/\//i.test(url)) throw new Error('Sunucu geçerli bir VoxMan adresi vermedi.');
            log('info', `VoxMan'a bağlanılıyor (${room})...`);
            const joined = await withDeadline(p.join(url, janusRoom, pin, display), 45000);
            if (s.generation !== gen) { await p.dispose(); return; }
            // Tarayıcıyla aynı: sunucu yayıncı kimliğini öğrenir (atma, susturma, sahne bunu kullanır).
            if (v1) {
                const data = { room_id: room, publisher_id: Number(joined && joined.id) || 0 };
                if (joined && joined.private_id != null) data.private_id = Number(joined.private_id) || 0;
                await withDeadline(request('voice.connected', data), 15000);
                if (s.generation !== gen) { await p.dispose(); return; }
            } else send('joined_janus_room', { room_key: room, janus_data: joined });
            const speak = s.canSpeak;
            if (speak) await withDeadline(p.publish(stunServers), 45000);
            if (s.generation !== gen) { await p.dispose(); return; }
            s.pub = p;
            log('info', `Ses odasına katılındı (${room})${speak ? '' : ' — konuşma izni yok, yalnız dinleyici'}.`);
            emit('ready', s, { roomKey: room, canSpeak: speak });
        } catch (e) {
            try { await p.dispose(); } catch (_) { /* */ }
            if (s.generation !== gen) return;
            s.roomKey = null;
            s.generation++;
            removeSession(s);
            sendLeave(s, room);
            emit('failed', s, { roomKey: room, reason: 'voxman', error: (e && e.message) || String(e) });
        }
    }

    function speakChanged(s, on) {
        if (s.canSpeak === on) return;
        s.canSpeak = on;
        if (!on) stopPlayer(s);
        const p = s.pub;
        const gen = s.generation;
        if (on && p && !p.publishing) {
            withDeadline(p.publish(stunServers), 30000).then(() => {
                if (s.generation === gen) emit('speak', s, { roomKey: s.roomKey, canSpeak: true });
            }, (e) => log('warn', 'Yayın başlatılamadı: ' + e.message));
            return;
        }
        emit('speak', s, { roomKey: s.roomKey, canSpeak: on });
    }

    function drop(s, reason) {
        const room = s.roomKey;
        if (room === null) return;
        s.roomKey = null;
        s.generation++;
        tearDown(s);
        removeSession(s);
        // Sunucu tarafı da temizlensin (kick/AFK'da zaten çıkarılmıştır; tekrar zararsız).
        sendLeave(s, room);
        emit('left', s, { roomKey: room, reason });
    }

    // ------------------------------------------------------------------ yardımcılar
    function stopPlayer(s) {
        const p = s.player;
        s.player = null;
        s.source = null;
        if (p) p.stop();
    }

    function tearDown(s) {
        stopPlayer(s);
        const p = s.pub;
        s.pub = null;
        s.canSpeak = false;
        if (p) p.dispose().catch(() => {});
    }

    return {
        command(cmd, args) {
            const a = args && typeof args === 'object' ? args : {};
            if (disposed) return err('Bot durduruldu.');
            switch (cmd) {
                case 'join': return join(a.roomKey, a.channelKey, a.signalling === undefined ? undefined : a.signalling === 'v1', a.multi);
                case 'leave': {
                    if (!a.channelKey && !a.roomKey) return leave(null, 'leave');
                    const s = pick(a);
                    return s ? leave(s, 'leave') : ok({ wasConnected: false });
                }
                case 'play': return play(pick(a), a.source == null ? '' : String(a.source), a.volume, !!a.loop, Number(a.id) || 0);
                case 'stop': { const s = pick(a); if (s) stopPlayer(s); return ok(); }
                case 'pause': return setPaused(pick(a), true);
                case 'resume': return setPaused(pick(a), false);
                case 'volume': return setVolume(pick(a), a.value);
                case 'state': return ok(stateOf(pick(a)));
                case 'list': return ok({ sessions: sessions.slice().sort((x, y) => x.order - y.order).map(stateOf) });
                default: return err('Bilinmeyen ses komutu: ' + cmd);
            }
        },
        onServerMessage,
        onDisconnected,
        dispose() {
            if (disposed) return;
            for (const s of sessions.slice()) {
                const room = s.roomKey || s.pendingRoom;
                s.generation++;
                s.pendingRoom = null;
                s.roomKey = null;
                tearDown(s);
                if (room) sendLeave(s, room);
            }
            sessions.length = 0;
            disposed = true;
        },
        /** Tanılama (testler ve canlı denetim için): son oturumun yayın istatistikleri. */
        get stats() {
            const s = latest();
            return s && s.pub ? { packetsSent: s.pub.packetsSent, bytesSent: s.pub.bytesSent, publishing: s.pub.publishing } : null;
        },
        /** Tanılama: oda başına yayın istatistikleri. */
        get allStats() {
            return sessions.map((s) => ({ roomKey: s.roomKey, channelKey: s.channelKey, ...(s.pub ? { packetsSent: s.pub.packetsSent, bytesSent: s.pub.bytesSent, publishing: s.pub.publishing } : {}) }));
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
