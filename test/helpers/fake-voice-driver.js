'use strict';
/**
 * Sahte ses sürücüsü (options.voice.driver): komutları kaydeder, join'i hemen "ready" ile,
 * play'i "start" ile yanıtlar; oturumlar kanal başına (lib/voice/webrtc.js ile aynı seçim kuralları).
 * finish(channelKey) çalmayı "finished" ile bitirir.
 */
function fakeVoiceDriver(calls) {
    const api = { ctx: null, sessions: new Map(), last: null };
    api.factory = (ctx) => {
        api.ctx = ctx;
        const sessions = api.sessions; // channelKey → { roomKey, volume, playing }
        const pick = (a) => (a.channelKey ? a.channelKey : a.roomKey ? [...sessions.keys()].find((k) => sessions.get(k).roomKey === a.roomKey) : api.last);
        const end = (k, s, reason) => {
            if (!s.playing) return;
            const p = s.playing;
            s.playing = null;
            ctx.emit({ type: 'end', id: p.id, source: p.source, roomKey: s.roomKey, channelKey: k, reason });
        };
        api.finish = (k) => { const s = sessions.get(k); if (s) end(k, s, 'finished'); };
        return {
            command(cmd, a) {
                a = a || {};
                calls.push({ cmd, a });
                const ch = pick(a);
                const s = ch ? sessions.get(ch) : null;
                switch (cmd) {
                    case 'join': {
                        const key = a.channelKey || 'ch-' + a.roomKey;
                        if (a.multi === false) { for (const [k, x] of sessions) if (k !== key) end(k, x, 'stopped'); sessions.clear(); }
                        const cur = sessions.get(key);
                        if (cur) end(key, cur, 'stopped');
                        sessions.set(key, { roomKey: a.roomKey, volume: cur ? cur.volume : 1, playing: null });
                        api.last = key;
                        setImmediate(() => ctx.emit({ type: 'ready', roomKey: a.roomKey, canSpeak: true, channelKey: key }));
                        return { ok: true };
                    }
                    case 'leave': {
                        const list = !a.channelKey && !a.roomKey ? [...sessions.keys()] : s ? [ch] : [];
                        for (const k of list) {
                            const x = sessions.get(k);
                            end(k, x, 'stopped');
                            sessions.delete(k);
                            ctx.emit({ type: 'left', roomKey: x.roomKey, channelKey: k, reason: 'leave' });
                        }
                        return { ok: true };
                    }
                    case 'play':
                        if (!s) return { ok: false, error: 'Bot bir ses odasına bağlı değil (önce voice.join).' };
                        end(ch, s, 'stopped');
                        if (a.volume !== undefined) s.volume = a.volume;
                        s.playing = { id: a.id, source: a.source };
                        setImmediate(() => ctx.emit({ type: 'start', id: a.id, source: a.source, roomKey: s.roomKey, channelKey: ch }));
                        return { ok: true };
                    case 'stop': if (s) end(ch, s, 'stopped'); return { ok: true };
                    case 'volume': if (s) s.volume = a.value; return { ok: true, volume: a.value };
                    case 'state': return s ? { ok: true, roomKey: s.roomKey, channelKey: ch, connected: true, playing: !!s.playing, volume: s.volume } : { ok: true, roomKey: null, channelKey: null, connected: false };
                    case 'list': return { ok: true, sessions: [...sessions].map(([k, x]) => ({ roomKey: x.roomKey, channelKey: k, connected: true, playing: !!x.playing })) };
                    default: return { ok: true };
                }
            },
            onServerMessage() {},
            onDisconnected() {},
            dispose() {},
        };
    };
    return api;
}

module.exports = { fakeVoiceDriver };
