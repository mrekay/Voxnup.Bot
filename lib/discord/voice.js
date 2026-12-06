'use strict';
/**
 * @voxnup/bot/discord/voice — @discordjs/voice uyumlu alt küme.
 *
 *   const { joinVoiceChannel, createAudioPlayer, createAudioResource } = require('@voxnup/bot/discord/voice');
 *   // require('@discordjs/voice') yerine
 *
 * Discord'daki gibi bot sunucu (guild = Voxnup kanalı) başına bir ses bağlantısı tutar; birçok kanalda
 * aynı anda çalabilir (sunucu 'voice.multi_channel'). Altta botun SDK ses oturumları vardır
 * (client.voxnup.voice.for(kanal)): ses Voxnup'ta Opus'a kodlanıp VoxMan'a gider. Kaynak dosya yolu ya
 * da http(s) adresidir (MP3, Ogg Vorbis, WAV yerleşik; diğerleri ffmpeg kuruluysa); akış (Readable),
 * ses alma (receiver) ve ham Opus paketi desteklenmez.
 */
const { EventEmitter } = require('events');
const { unsupported } = require('./util/errors');

const VoiceConnectionStatus = Object.freeze({
    Signalling: 'signalling', Connecting: 'connecting', Ready: 'ready', Disconnected: 'disconnected', Destroyed: 'destroyed',
});
const VoiceConnectionDisconnectReason = Object.freeze({ WebSocketClose: 0, AdapterUnavailable: 1, EndpointRemoved: 2, Manual: 3 });
const AudioPlayerStatus = Object.freeze({ Idle: 'idle', Buffering: 'buffering', Paused: 'paused', Playing: 'playing', AutoPaused: 'autopaused' });
const NoSubscriberBehavior = Object.freeze({ Pause: 'pause', Play: 'play', Stop: 'stop' });
const StreamType = Object.freeze({ Arbitrary: 'arbitrary', Raw: 'raw', OggOpus: 'ogg/opus', WebmOpus: 'webm/opus', Opus: 'opus' });

/** group → Map(guildId → VoiceConnection) (@discordjs/voice ile aynı genel kayıt). */
const groups = new Map([['default', new Map()]]);
const hidden = (obj, name, value) => Object.defineProperty(obj, name, { value, enumerable: false, writable: true, configurable: true });

function getGroups() { return groups; }
function getVoiceConnections(group = 'default') { return groups.get(group); }
function getVoiceConnection(guildId, group = 'default') { const g = groups.get(group); return g ? g.get(String(guildId)) : undefined; }

function setState(obj, next) {
    const old = obj._state;
    obj._state = next;
    obj.emit('stateChange', old, next);
    if (old.status !== next.status) obj.emit(next.status, old, next);
}

// ------------------------------------------------------------------ bağlantı
class VoiceConnection extends EventEmitter {
    constructor(joinConfig, client, guildKey) {
        super();
        this.joinConfig = joinConfig;
        this.rejoinAttempts = 0;
        hidden(this, '_client', client);
        hidden(this, '_guildKey', guildKey);
        hidden(this, '_state', { status: VoiceConnectionStatus.Signalling, adapter: null });
        hidden(this, '_subscription', null);
        hidden(this, '_seq', 0);
    }
    get state() { return this._state; }
    set state(s) { setState(this, s); }
    get _handle() { return this._client._bot.voice.for(this._guildKey); }
    /** Bağlantının Voxnup oda anahtarı (joinConfig.channelId'nin karşılığı). */
    get voxnupRoomKey() { return this._client._ids.key(this.joinConfig.channelId, 'channel'); }
    get voxnupChannelKey() { return this._guildKey; }
    get receiver() { return unsupported('Ses alma (VoiceConnection.receiver; Voxnup botları yalnız ses gönderir)'); }
    get ping() { return { ws: undefined, udp: undefined }; }

    _join() {
        const seq = ++this._seq;
        const roomKey = this.voxnupRoomKey;
        setState(this, { status: VoiceConnectionStatus.Connecting });
        this._handle.join(roomKey).then(() => {
            if (seq !== this._seq || this._state.status === VoiceConnectionStatus.Destroyed) return;
            this.rejoinAttempts = 0;
            setState(this, { status: VoiceConnectionStatus.Ready });
        }, (e) => {
            if (seq !== this._seq || this._state.status === VoiceConnectionStatus.Destroyed) return;
            setState(this, { status: VoiceConnectionStatus.Disconnected, reason: VoiceConnectionDisconnectReason.WebSocketClose, closeCode: 4000, voxnupReason: e && e.reason });
            if (this.listenerCount('error')) this.emit('error', e);
        });
    }

    /** Aynı sunucuda başka odaya geçer (ya da kopuştan sonra yeniden katılır). */
    rejoin(joinConfig) {
        if (this._state.status === VoiceConnectionStatus.Destroyed) return false;
        if (joinConfig) Object.assign(this.joinConfig, joinConfig);
        this.rejoinAttempts++;
        this._join();
        return true;
    }

    disconnect() {
        if (this._state.status === VoiceConnectionStatus.Destroyed || this._state.status === VoiceConnectionStatus.Signalling) return false;
        this._seq++;
        try { this._handle.leave(); } catch (_) { /* */ }
        setState(this, { status: VoiceConnectionStatus.Disconnected, reason: VoiceConnectionDisconnectReason.Manual });
        return true;
    }

    destroy(adapterAvailable = true) {
        if (this._state.status === VoiceConnectionStatus.Destroyed) throw new Error('Cannot destroy VoiceConnection - it has already been destroyed');
        this._seq++;
        if (adapterAvailable) { try { this._handle.leave(); } catch (_) { /* */ } }
        if (this._subscription) this._subscription.unsubscribe();
        const g = groups.get(this.joinConfig.group);
        if (g && g.get(this.joinConfig.guildId) === this) g.delete(this.joinConfig.guildId);
        setState(this, { status: VoiceConnectionStatus.Destroyed });
    }

    /** Çalıcıyı bağlar (bir bağlantıda bir çalıcı). */
    subscribe(player) {
        if (this._state.status === VoiceConnectionStatus.Destroyed) return undefined;
        if (!(player instanceof AudioPlayer)) throw new TypeError('subscribe: createAudioPlayer() ile oluşturulmuş bir çalıcı gerekli.');
        if (this._subscription) this._subscription.unsubscribe();
        const sub = new PlayerSubscription(this, player);
        this._subscription = sub;
        player._subscribe(sub);
        return sub;
    }

    setSpeaking() { return false; }
    playOpusPacket() { return unsupported('Ham Opus paketi gönderme (playOpusPacket; createAudioResource ile dosya ya da adres çalın)'); }
    configureNetworking() { return undefined; }

    /** SDK ses olayları (client başına bir dinleyici dağıtır). */
    _onVoice(type, e) {
        if (this._state.status === VoiceConnectionStatus.Destroyed) return;
        if (type === 'ready') {
            // Sunucu taşıdı (moderatör/AFK): yeni odanın kimliği
            const id = this._client._ids.id('channel', e.roomKey);
            if (id && id !== this.joinConfig.channelId) this.joinConfig.channelId = id;
            if (this._state.status !== VoiceConnectionStatus.Ready && this._state.status !== VoiceConnectionStatus.Connecting) {
                setState(this, { status: VoiceConnectionStatus.Ready });
            }
        } else if (type === 'leave' && e.reason !== 'leave') {
            if (this._state.status === VoiceConnectionStatus.Disconnected) return;
            this._seq++;
            // 4014: Discord'da atılma/taşınma kodu; yaygın yeniden bağlanma kalıpları buna bakar.
            setState(this, { status: VoiceConnectionStatus.Disconnected, reason: VoiceConnectionDisconnectReason.WebSocketClose, closeCode: e.reason === 'kicked' || e.reason === 'afk' ? 4014 : 4000, voxnupReason: e.reason });
        }
        if (this._subscription) this._subscription.player._onVoice(this, type, e);
    }
}

class PlayerSubscription {
    constructor(connection, player) { this.connection = connection; this.player = player; }
    unsubscribe() {
        if (this.connection._subscription === this) this.connection._subscription = null;
        this.player._unsubscribe(this);
    }
}

// ------------------------------------------------------------------ çalıcı ve kaynak
class AudioResource {
    constructor(source, options) {
        const o = options || {};
        this.playStream = null;
        this.metadata = o.metadata;
        this.started = false;
        this.ended = false;
        this.silencePaddingFrames = o.silencePaddingFrames ?? 5;
        this.silenceRemaining = -1;
        hidden(this, '_source', source);
        hidden(this, '_startedAt', 0);
        hidden(this, '_player', null);
        this.volume = o.inlineVolume ? new VolumeTransformer(this) : undefined;
    }
    /** Çalmanın başlangıcından bu yana geçen süre (ms). */
    get playbackDuration() { return this._startedAt ? Date.now() - this._startedAt : 0; }
    get readable() { return !this.ended; }
    /** Voxnup'ta çalınan kaynak (dosya yolu ya da adres). */
    get voxnupSource() { return this._source; }
}

class VolumeTransformer {
    constructor(resource) { hidden(this, '_resource', resource); this.volume = 1; }
    setVolume(v) {
        this.volume = Math.max(0, Number(v) || 0);
        const p = this._resource._player;
        if (p) p._setVolume(this.volume);
    }
    setVolumeLogarithmic(v) { this.setVolume(Math.pow(Number(v) || 0, 1.660964)); }
    setVolumeDecibels(db) { this.setVolume(Math.pow(10, (Number(db) || 0) / 20)); }
    get volumeLogarithmic() { return Math.pow(this.volume, 1 / 1.660964); }
    get volumeDecibels() { return Math.log10(this.volume) * 20; }
}

function createAudioResource(input, options) {
    if (typeof input !== 'string') {
        return unsupported('Akıştan ses kaynağı (createAudioResource(Readable); dosya yolu ya da http(s) adresi verin)');
    }
    if (!input.trim()) throw new TypeError('createAudioResource: kaynak (dosya yolu ya da adres) gerekli.');
    return new AudioResource(input, options);
}

class AudioPlayer extends EventEmitter {
    constructor(options) {
        super();
        const o = options || {};
        this.behaviors = Object.assign({ noSubscriber: NoSubscriberBehavior.Pause, maxMissedFrames: 5 }, o.behaviors || {});
        this.subscribers = [];
        hidden(this, '_state', { status: AudioPlayerStatus.Idle });
        hidden(this, '_active', new Set()); // çalan bağlantılar
        hidden(this, '_skipEnds', new Map()); // bağlantı → yok sayılacak 'end' sayısı (yeni çalma eskisini durdurur)
    }
    get state() { return this._state; }
    set state(s) { setState(this, s); }
    get playable() { return this.subscribers.map((s) => s.connection).filter((c) => c.state.status === VoiceConnectionStatus.Ready); }

    _subscribe(sub) {
        if (!this.subscribers.includes(sub)) this.subscribers.push(sub);
        const r = this._state.resource;
        if (r && (this._state.status === AudioPlayerStatus.AutoPaused || this._state.status === AudioPlayerStatus.Buffering)
            && sub.connection.state.status === VoiceConnectionStatus.Ready) this._start(sub.connection, r);
    }
    _unsubscribe(sub) {
        const i = this.subscribers.indexOf(sub);
        if (i >= 0) this.subscribers.splice(i, 1);
        if (this._active.has(sub.connection)) {
            this._active.delete(sub.connection);
            try { sub.connection._handle.stop(); } catch (_) { /* */ }
            this._skip(sub.connection);
            this._afterEnd(null);
        }
    }
    _skip(conn) { this._skipEnds.set(conn, (this._skipEnds.get(conn) || 0) + 1); }

    play(resource) {
        if (!(resource instanceof AudioResource)) throw new TypeError('play: createAudioResource() ile oluşturulmuş bir kaynak gerekli.');
        if (resource.ended) throw new Error('Cannot play a resource that has already ended.');
        if (resource._player && resource._player !== this) throw new Error('Resource is already being played by another audio player.');
        resource._player = this;
        const old = this._state.resource;
        if (old && old !== resource) { old.ended = true; old._player = null; }
        for (const c of this._active) this._skip(c);
        this._active.clear();
        const targets = this.playable;
        setState(this, { status: targets.length ? AudioPlayerStatus.Buffering : AudioPlayerStatus.AutoPaused, resource });
        for (const c of targets) this._start(c, resource);
    }

    _start(conn, resource) {
        const o = {};
        if (resource.volume) o.volume = Math.min(2, resource.volume.volume);
        this._active.add(conn);
        conn._handle.play(resource._source, o).then(() => {
            if (this._state.resource !== resource || !this._active.has(conn)) return;
            if (!resource.started) { resource.started = true; resource._startedAt = Date.now(); }
            if (this._state.status === AudioPlayerStatus.Buffering || this._state.status === AudioPlayerStatus.AutoPaused) {
                setState(this, { status: AudioPlayerStatus.Playing, resource, missedFrames: 0, playbackDuration: 0 });
            }
        }, (e) => {
            if (this._state.resource !== resource) return;
            this._active.delete(conn);
            this._fail(resource, e);
        });
    }

    _fail(resource, e) {
        const err = Object.assign(e instanceof Error ? e : new Error(String(e)), { resource });
        if (this.listenerCount('error')) this.emit('error', err);
        if (!this._active.size) this._idle(resource);
    }

    _idle(resource) {
        if (this._state.status === AudioPlayerStatus.Idle) return;
        if (resource) { resource.ended = true; resource._player = null; }
        setState(this, { status: AudioPlayerStatus.Idle });
    }

    _afterEnd(resource) {
        if (this._active.size) return;
        const r = resource || this._state.resource;
        if (this._state.status === AudioPlayerStatus.AutoPaused && !this.playable.length) return;
        this._idle(r);
    }

    _setVolume(v) {
        for (const c of this._active) { try { c._handle.setVolume(Math.min(2, v)); } catch (_) { /* */ } }
    }

    /** SDK ses olayı (bağlantı yoluyla). */
    _onVoice(conn, type, e) {
        const r = this._state.resource;
        if (type === 'ready') {
            if (r && (this._state.status === AudioPlayerStatus.AutoPaused || this._state.status === AudioPlayerStatus.Buffering) && !this._active.has(conn)) this._start(conn, r);
            return;
        }
        if (type === 'end') {
            const skip = this._skipEnds.get(conn) || 0;
            if (skip > 0) { this._skipEnds.set(conn, skip - 1); return; }
            if (!this._active.has(conn)) return;
            this._active.delete(conn);
            if (e.reason === 'stopped' && r) {
                // Bizim istemediğimiz durdurma: oturum kapandı (başka odaya geçiş, atılma, çıkış).
                // Discord'daki gibi beklenir; bağlantı yeniden hazır olunca kaldığı kaynakla sürer.
                if (!this._active.size) {
                    if (this.behaviors.noSubscriber === NoSubscriberBehavior.Stop) this._idle(r);
                    else setState(this, { status: AudioPlayerStatus.AutoPaused, resource: r });
                }
                return;
            }
            if (e.reason === 'error' && r) { this._fail(r, new Error(e.error || 'Çalınamadı')); return; }
            this._afterEnd(r);
            return;
        }
        if (type === 'leave') {
            if (!this._active.delete(conn)) return;
            if (!this._active.size && r) {
                if (this.behaviors.noSubscriber === NoSubscriberBehavior.Stop) this._idle(r);
                else setState(this, { status: AudioPlayerStatus.AutoPaused, resource: r });
            }
        }
    }

    stop(force = false) {
        if (this._state.status === AudioPlayerStatus.Idle) return false;
        void force;
        const r = this._state.resource;
        for (const c of this._active) { this._skip(c); try { c._handle.stop(); } catch (_) { /* */ } }
        this._active.clear();
        this._idle(r);
        return true;
    }

    pause(interpolateSilence = true) {
        void interpolateSilence;
        if (this._state.status !== AudioPlayerStatus.Playing) return false;
        for (const c of this._active) { try { c._handle.pause(); } catch (_) { /* */ } }
        setState(this, Object.assign({}, this._state, { status: AudioPlayerStatus.Paused }));
        return true;
    }

    unpause() {
        if (this._state.status !== AudioPlayerStatus.Paused) return false;
        for (const c of this._active) { try { c._handle.resume(); } catch (_) { /* */ } }
        setState(this, Object.assign({}, this._state, { status: AudioPlayerStatus.Playing }));
        return true;
    }

    checkPlayable() { return this._state.status !== AudioPlayerStatus.Idle && !this._state.resource?.ended; }
}

function createAudioPlayer(options) { return new AudioPlayer(options); }

// ------------------------------------------------------------------ katılım
const wired = new WeakSet();
/** Client başına bir kez: SDK ses olaylarını kanalın bağlantısına dağıt. */
function wire(client) {
    if (wired.has(client)) return;
    wired.add(client);
    const route = (type) => (e) => {
        if (!e || !e.channelKey) return;
        for (const g of groups.values()) {
            for (const c of g.values()) if (c._client === client && c._guildKey === e.channelKey) c._onVoice(type, e);
        }
    };
    const bot = client._bot;
    bot.on('voiceReady', route('ready'));
    bot.on('voiceStart', route('start'));
    bot.on('voiceEnd', route('end'));
    bot.on('voiceLeave', route('leave'));
}

/**
 * Sesli odaya katılır. options: { channelId, guildId, adapterCreator: guild.voiceAdapterCreator, group, selfDeaf, selfMute }.
 * Aynı sunucuda (guildId) bağlantı varsa o bağlantı yeni odaya geçer; başka sunuculardaki bağlantılar sürer.
 */
function joinVoiceChannel(options) {
    const o = options || {};
    const client = o.adapterCreator && o.adapterCreator._voxnupClient;
    if (!client) throw new TypeError('joinVoiceChannel: adapterCreator olarak guild.voiceAdapterCreator verin (@voxnup/bot/discord Client\'ından).');
    const guildKey = client._ids.key(o.guildId, 'guild');
    if (!guildKey) throw new TypeError('joinVoiceChannel: guildId tanınmadı (' + o.guildId + ').');
    if (!client._ids.key(o.channelId, 'channel')) throw new TypeError('joinVoiceChannel: channelId tanınmadı (' + o.channelId + ').');
    wire(client);
    const group = o.group || 'default';
    if (!groups.has(group)) groups.set(group, new Map());
    const g = groups.get(group);
    const guildId = String(o.guildId);
    const cfg = { channelId: String(o.channelId), guildId, selfDeaf: o.selfDeaf ?? true, selfMute: o.selfMute ?? false, group };
    let conn = g.get(guildId);
    if (conn && conn.state.status !== VoiceConnectionStatus.Destroyed) {
        conn.rejoin(cfg);
        return conn;
    }
    conn = new VoiceConnection(cfg, client, guildKey);
    g.set(guildId, conn);
    conn._join();
    return conn;
}

/** target.state.status bu duruma gelince çözülür; süre (ms) ya da AbortSignal dolarsa reddeder. */
function entersState(target, status, timeoutOrSignal) {
    if (target.state.status === status) return Promise.resolve(target);
    return new Promise((resolve, reject) => {
        let timer = null;
        const signal = typeof timeoutOrSignal === 'number' ? null : timeoutOrSignal;
        const done = () => { clearTimeout(timer); target.off(status, onState); if (signal) signal.removeEventListener('abort', onAbort); };
        const onState = () => { done(); resolve(target); };
        const onAbort = () => { done(); reject(Object.assign(new Error('The operation was aborted'), { name: 'AbortError', code: 'ABORT_ERR' })); };
        target.on(status, onState);
        if (signal) { if (signal.aborted) onAbort(); else signal.addEventListener('abort', onAbort); } else timer = setTimeout(onAbort, timeoutOrSignal);
    });
}

function generateDependencyReport() {
    return [
        '--------------------------------------------------',
        'Voxnup Voice (@voxnup/bot/discord/voice)',
        '- ses Voxnup\'ta kodlanır (Opus, werift); harici şifreleme/Opus paketi gerekmez',
        '- akış kaynağı, ses alma ve ham Opus desteklenmez',
        '--------------------------------------------------',
    ].join('\n');
}

const unsupportedFn = (label) => () => unsupported(label);

module.exports = {
    joinVoiceChannel, getVoiceConnection, getVoiceConnections, getGroups, entersState,
    createAudioPlayer, createAudioResource, generateDependencyReport,
    AudioPlayer, AudioResource, VoiceConnection, PlayerSubscription, VolumeTransformer,
    VoiceConnectionStatus, VoiceConnectionDisconnectReason, AudioPlayerStatus, NoSubscriberBehavior, StreamType,
    demuxProbe: unsupportedFn('demuxProbe (akış kaynakları; dosya yolu ya da adres verin)'),
    createDefaultAudioReceiveStreamOptions: unsupportedFn('Ses alma (receiver)'),
    EndBehaviorType: Object.freeze({ Manual: 0, AfterSilence: 1, AfterInactivity: 2 }),
    version: require('../../package.json').version,
};
