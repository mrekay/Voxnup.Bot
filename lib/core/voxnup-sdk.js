/*!
 * Voxnup Bot SDK (Bot Manager v2)
 * Bot script'inden ÖNCE yüklenir. Host (C#) ile yalnız aşağıdaki __h_* fonksiyonları
 * üzerinden konuşur; bunlar burada yakalanıp global alandan silinir. Bot kodu .NET'e
 * erişemez (AllowClr kapalı).
 *
 * v1 uyumluluğu: v1 botları (class voxbot + globalThis.bot_instance, onMessage/onCommand,
 * sendMessage taslağı) değiştirilmeden çalışır; eksik API metotları örneğe eklenir.
 *
 * Ortak çekirdek: aynı dosya @voxnup/bot (Node) paketinde de değiştirilmeden çalışır
 * (lib/core/voxnup-sdk.js). Orada __h_* fonksiyonlarını Node host'u verir ve globalThis
 * bota özel bir nesnedir. Bu dosyayı değiştirirken iki tarafı birlikte güncelleyin.
 */
(function () {
    'use strict';

    const H = {
        log: __h_log,
        send: __h_send,
        stateGet: __h_stateGet,
        stateSet: __h_stateSet,
        stateKeys: __h_stateKeys,
        stateDelete: __h_stateDelete,
        stateSave: __h_stateSave,
        fetch: __h_fetch,
        setTimer: __h_setTimer,
        clearTimer: __h_clearTimer,
        meta: __h_meta,
        setAvatar: __h_setAvatar,
        voice: __h_voice,
        // İsteğe bağlı: dosya eki yükleme (REST). Vermeyen host'ta dosyalı mesaj açık bir hatayla reddedilir.
        upload: typeof __h_upload === 'function' ? __h_upload : null,
        // İsteğe bağlı: bağlantı hazır bildirimi (protokol sürümü, yetenekler). Node host'u kullanır.
        notify: typeof __h_notify === 'function' ? __h_notify : null,
    };
    for (const k of ['__h_log', '__h_send', '__h_stateGet', '__h_stateSet', '__h_stateKeys', '__h_stateDelete',
        '__h_stateSave', '__h_fetch', '__h_setTimer', '__h_clearTimer', '__h_meta', '__h_setAvatar', '__h_voice', '__h_upload', '__h_notify']) {
        delete globalThis[k];
    }

    // ------------------------------------------------------------------ yardımcılar
    const fmt = (v) => {
        if (typeof v === 'string') return v;
        if (v instanceof Error) {
            // Jint'in stack'i mesajı içermiyor; başa ekle.
            const head = (v.name || 'Error') + ': ' + v.message;
            return v.stack && v.stack.indexOf(head) < 0 ? head + '\n' + v.stack : (v.stack || head);
        }
        try { return JSON.stringify(v); } catch (_) { return String(v); }
    };
    const flag = (v) => !!v && v !== '0' && v !== 'false';
    /**
     * Mesaj içeriği: düz metin ya da { content, embeds, files, components, ephemeral, replyTo,
     * allowedMentions, tts }. Embed'ler (en çok 10) düz nesneye çevrilir (EmbedBuilder gibi toJSON'lu
     * nesneler de olur); temizliği sunucu yapar. İçerik nesnesindeki alan seçeneklerdekinden önce gelir.
     * hasText/hasEmbeds: düzenlemede yalnız verilen alanlar değişsin diye.
     */
    const toPayload = (message, opts) => {
        const o = opts && typeof opts === 'object' ? opts : {};
        const m = message && typeof message === 'object' && !Array.isArray(message) ? message : null;
        const pick = (k) => (m && m[k] !== undefined ? m[k] : o[k]);
        const text = m ? m.content : message;
        let embeds = pick('embeds');
        let files = pick('files');
        const components = pick('components');
        if (embeds && !Array.isArray(embeds)) embeds = [embeds];
        if (files && !Array.isArray(files)) files = [files];
        let replyTo = pick('replyTo');
        if (replyTo === undefined) replyTo = pick('reply_to');
        if (replyTo && typeof replyTo === 'object') replyTo = replyTo.messageKey || replyTo.id || null;
        const am = pick('allowedMentions') !== undefined ? pick('allowedMentions') : pick('allowed_mentions');
        return {
            text: text === undefined || text === null ? '' : String(text),
            hasText: text !== undefined && text !== null,
            embeds: embeds ? JSON.parse(JSON.stringify(embeds.slice(0, 10))) : [],
            hasEmbeds: embeds !== undefined && embeds !== null,
            files: files ? files.filter((f) => f !== undefined && f !== null) : [],
            ephemeral: !!pick('ephemeral'),
            components: components === undefined || components === null ? undefined : normComponents(components),
            replyTo: replyTo ? String(replyTo) : null,
            allowedMentions: am && typeof am === 'object' ? JSON.parse(JSON.stringify(am)) : undefined,
            tts: pick('tts') === undefined ? undefined : !!pick('tts'),
            poll: pick('poll') === undefined || pick('poll') === null ? undefined : normPoll(pick('poll')),
        };
    };
    /**
     * Anket girdisi → Bot API v1 poll: { question, answers: [{ text }], multiple?, duration_hours? }.
     * PollBuilder ya da düz nesne; şık metin ya da { text, emoji } (Unicode emoji metnin başına
     * eklenir). discord.js biçimi de olur: question.text, answers[].text/emoji, allowMultiselect,
     * duration (saat). Sınırları sunucu denetler (soru 300, 2-10 şık, şık 55, süre 1/4/8/24/72/168 saat).
     */
    function normPoll(raw) {
        const x = toPlain(raw);
        if (!x || typeof x !== 'object') throw new TypeError('poll: { question, answers } gerekli');
        const q = x.question && typeof x.question === 'object' ? x.question.text : x.question;
        const answers = (Array.isArray(x.answers) ? x.answers : []).map((a0) => {
            const a = toPlain(a0);
            if (typeof a === 'string') return { text: a };
            const m = a && a.poll_media ? a.poll_media : (a || {});
            let text = m.text === undefined || m.text === null ? '' : String(m.text);
            const e = m.emoji;
            const em = typeof e === 'string' ? e : (e && !e.id && e.name ? String(e.name) : '');
            if (em && !/^<a?:/.test(em)) text = text ? em + ' ' + text : em;
            return { text };
        });
        const out = { question: q === undefined || q === null ? '' : String(q), answers };
        const multi = [x.multiple, x.allowMultiselect, x.allow_multiselect].filter((v) => v !== undefined)[0];
        if (multi !== undefined) out.multiple = !!multi;
        const h = [x.durationHours, x.duration_hours, x.duration].filter((v) => v !== undefined && v !== null)[0];
        if (h !== undefined) out.duration_hours = Number(h);
        return out;
    }
    /**
     * Sunucunun anketi → SDK nesnesi. v1 Poll (answers[].count, total_voters) ya da v0 eki
     * (PollManager biçimi + results { counts, voters }).
     */
    function toPoll(p, results) {
        if (!p || typeof p !== 'object' || !Array.isArray(p.answers)) return null;
        const counts = (results && results.counts) || {};
        const closedAt = p.closed_at || null;
        const expiresAt = p.expires_at || null;
        const exp = Date.parse(expiresAt || '');
        return {
            question: p.question || '',
            answers: p.answers.map((a) => ({
                id: Number(a.id), text: a.text || '',
                count: a.count !== undefined ? Number(a.count) || 0 : Number(counts[a.id]) || 0,
            })),
            multiple: !!p.multiple,
            durationHours: Number(p.duration_hours) || 24,
            expiresAt,
            closedAt,
            closed: p.closed !== undefined ? !!p.closed : (!!closedAt || (exp > 0 && exp <= Date.now())),
            totalVoters: p.total_voters !== undefined ? Number(p.total_voters) || 0 : Number(results && results.voters) || 0,
        };
    }
    const toPlain = (x) => (x && typeof x.toJSON === 'function' ? x.toJSON() : x);
    /**
     * Bileşenler: action_row listesi. Satıra konmamış düğmeler 5'erli satırlara, seçim menüsü ve
     * metin alanı tek başına bir satıra yerleştirilir. Kurucu nesneler (toJSON) de olur.
     */
    function normComponents(list) {
        if (!Array.isArray(list)) list = [list];
        const rows = [];
        let cur = null;
        for (const raw of list) {
            const c = toPlain(raw);
            if (!c || typeof c !== 'object') continue;
            if (c.type === 'action_row') {
                rows.push(Object.assign({}, c, { components: (c.components || []).map(toPlain) }));
                cur = null;
            } else if (/_select$/.test(String(c.type)) || c.type === 'text_input') { // menüler satırda tek başına
                rows.push({ type: 'action_row', components: [c] });
                cur = null;
            } else {
                if (!cur || cur.components.length >= 5) { cur = { type: 'action_row', components: [] }; rows.push(cur); }
                cur.components.push(c);
            }
        }
        return JSON.parse(JSON.stringify(rows));
    }
    /** Modal: { custom_id, title, components } (ModalBuilder ya da düz nesne; metin alanları satırlara konur). */
    function normModal(modal) {
        const m = toPlain(modal);
        if (!m || typeof m !== 'object') throw new TypeError('showModal: modal nesnesi gerekli');
        const out = { custom_id: String(m.custom_id || m.customId || ''), title: String(m.title || ''), components: normComponents(m.components || []) };
        return out;
    }
    const fmtArgs = (args) => Array.prototype.map.call(args, fmt).join(' ');

    globalThis.console = {
        log: function () { H.log('log', fmtArgs(arguments)); },
        info: function () { H.log('info', fmtArgs(arguments)); },
        warn: function () { H.log('warn', fmtArgs(arguments)); },
        error: function () { H.log('error', fmtArgs(arguments)); },
        debug: function () { H.log('trace', fmtArgs(arguments)); },
    };

    const reportError = (where, err) => {
        H.log('error', where + ': ' + fmt(err));
        const bot = globalThis.bot_instance;
        if (bot && typeof bot.onError === 'function' && where !== 'onError') {
            try { bot.onError(err, where); } catch (_) { /* onError içindeki hata yutulur */ }
        }
    };

    // Handler sync ya da async olabilir; Promise reddi de yakalanır.
    const safeCall = (where, fn, thisArg, args) => {
        try {
            const r = fn.apply(thisArg, args);
            if (r && typeof r.then === 'function') r.then(undefined, (e) => reportError(where, e));
            return r;
        } catch (e) {
            reportError(where, e);
            return undefined;
        }
    };

    // ------------------------------------------------------------------ zamanlayıcılar
    const timerCallbacks = new Map();

    const addTimer = (fn, ms, repeat, args) => {
        if (typeof fn !== 'function') throw new TypeError('Zamanlayıcıya fonksiyon verilmeli.');
        const id = H.setTimer(Math.max(0, Number(ms) || 0), repeat);
        timerCallbacks.set(id, { fn, args, repeat });
        return id;
    };
    const clearTimer = (id) => {
        if (timerCallbacks.delete(id)) H.clearTimer(id);
    };

    globalThis.setTimeout = (fn, ms, ...args) => addTimer(fn, ms, false, args);
    globalThis.setInterval = (fn, ms, ...args) => addTimer(fn, ms, true, args);
    globalThis.clearTimeout = clearTimer;
    globalThis.clearInterval = clearTimer;

    // ------------------------------------------------------------------ istek/yanıt eşleme
    let reqSeq = 0;
    const fetchPending = new Map();
    const avatarPending = new Map();
    // Sunucu yanıtları istek kimliği taşımıyor; tür (+ varsa oda) bazında FIFO eşliyoruz.
    const waiters = { room_users: [], online_friends: [], user_voice_location: [], msg_send: [], member_perms: [], app_commands: [], interaction: [] };
    // getMemberPerms sonuçları kısa süre önbellekte tutulur (komut başına sunucuya gitmemek için).
    const PERMS_TTL_MS = 10000;
    const permsCache = new Map();

    const wait = (kind, match, timeoutMs, onTimeout) => new Promise((resolve, reject) => {
        const w = { match, resolve, reject, timer: 0 };
        w.timer = addTimer(() => {
            const list = waiters[kind];
            const i = list.indexOf(w);
            if (i >= 0) list.splice(i, 1);
            onTimeout ? onTimeout(resolve, reject) : reject(new Error(kind + ' zaman aşımı'));
        }, timeoutMs, false, []);
        waiters[kind].push(w);
    });

    const settle = (kind, data, ok, value) => {
        const list = waiters[kind];
        const i = list.findIndex((w) => !w.match || w.match(data));
        if (i < 0) return false;
        const w = list.splice(i, 1)[0];
        clearTimer(w.timer);
        ok ? w.resolve(value) : w.reject(value);
        return true;
    };

    // Bot protokolü işlemleri (bot_channels_get, channel_members_get, room_messages_get,
    // channel_bans_get, channel_member_kick/ban/unban) req_id taşır; yanıt aynı kimlikle döner.
    const BOT_RESULT_OPS = ['bot_channels', 'channel_members', 'room_messages', 'channel_bans', 'channel_moderation_result'];
    const botReqs = new Map();
    const botRequest = (action, data, map, timeoutMs) => new Promise((resolve, reject) => {
        const id = 'q' + (++reqSeq);
        const w = { action, resolve, reject, map, timer: 0 };
        w.timer = addTimer(() => {
            botReqs.delete(id);
            reject(new Error(action + ' zaman aşımı'));
        }, timeoutMs || 15000, false, []);
        botReqs.set(id, w);
        if (!H.send(action, JSON.stringify(Object.assign({}, data, { req_id: id })))) {
            botReqs.delete(id);
            clearTimer(w.timer);
            reject(new Error("'" + action + "' gönderilemedi: bağlantı yok ya da bu çalışma ortamı işlemi desteklemiyor."));
        }
    });
    const botResult = (d) => {
        const w = d && botReqs.get(d.req_id);
        if (!w) return;
        botReqs.delete(d.req_id);
        clearTimer(w.timer);
        if (d.ok) {
            let v;
            try { v = w.map ? w.map(d) : d; } catch (e) { w.reject(e); return; }
            w.resolve(v);
        } else {
            w.reject(new Error(d.error || (w.action + ' reddedildi')));
        }
    };
    // Sunucunun genel hata zarfı (ör. bilinmeyen işlem): o işlemi bekleyen en eski isteği reddet.
    const botRequestFailed = (action, err) => {
        for (const [id, w] of botReqs) {
            if (w.action !== action) continue;
            botReqs.delete(id);
            clearTimer(w.timer);
            w.reject(err);
            return true;
        }
        return false;
    };

    // Dosya eki yükleme (host REST ile yükler, sonuç 'upload' olayıyla döner).
    const uploadPending = new Map();
    // v1 = true: POST /api/v1/attachments (tek kullanımlık ek kimlikleri, message.create.attachments[].id).
    const uploadFiles = (roomKey, files, v1) => new Promise((resolve, reject) => {
        if (!H.upload) {
            reject(new Error('Dosya eki bu çalışma ortamında desteklenmiyor (@voxnup/bot ile çalıştırın).'));
            return;
        }
        const id = ++reqSeq;
        uploadPending.set(id, { resolve, reject });
        try {
            H.upload(id, String(roomKey), files, v1 ? 'v1' : '');
        } catch (e) { uploadPending.delete(id); reject(e); }
    });

    // ------------------------------------------------------------------ veri dönüştürme
    // Host bilgisi (userKey, owners, connectCount...) yalnız bağlantı kurulunca değişir.
    let metaCache = null;
    const meta = () => metaCache || (metaCache = JSON.parse(H.meta()));

    const toUser = (u) => {
        if (!u) return null;
        if (typeof u === 'string') return { userKey: u, id: u, nickname: '', username: '', displayName: u };
        const key = u.uid || u.id || u.user_id || u.userKey || '';
        return {
            userKey: key,
            id: key,
            nickname: u.nickname || '',
            username: u.username || '',
            displayName: u.nickname || u.username || key,
            photo: u.photo || u.avatar_url || '',
            status: u.status,
            activity: u.user_activity,
            presence: u.user_presence || null,
            statusText: u.status_text || null,
            isBot: u.is_bot === undefined ? undefined : !!u.is_bot,
            voice: u.muted === undefined ? undefined : {
                muted: !!u.muted, deafened: !!u.deafed,
                serverMuted: !!u.muted_on_server, serverDeafened: !!u.deafened_on_server,
            },
            raw: u,
        };
    };

    // Dosya eki: canlı mesajda d.files, geçmişte d.attachments (type 'file').
    const toFile = (f) => {
        const x = f && f.type === 'file' ? Object.assign({}, f.data, { url: f.url }) : (f || {});
        return {
            fileId: x.file_id || '', name: x.file_name_real || x.file_name || '', size: Number(x.file_size) || 0,
            contentType: x.file_type || 'application/octet-stream', url: x.url || '',
        };
    };
    const toReaction = (r) => ({
        emoji: r.emoji || '', emojiKey: r.emoji_key || '', custom: r.custom || null,
        count: Number(r.count) || 0, userKeys: Array.isArray(r.user_ids) ? r.user_ids : [], me: !!r.me,
    });

    const toMessage = (bot, d) => {
        const me = meta().userKey;
        const user = {
            userKey: d.sender_id || '',
            id: d.sender_id || '',
            nickname: d.sender_name || '',
            username: d.sender_username || '',
            displayName: d.sender_name || d.sender_id || '',
            photo: d.sender_photo || '',
            isBot: d.sender_is_bot === undefined ? undefined : !!d.sender_is_bot,
        };
        const atts = Array.isArray(d.attachments) ? d.attachments : [];
        const files = Array.isArray(d.files) ? d.files.map(toFile)
            : atts.filter((a) => a && a.type === 'file').map(toFile);
        const mentions = Array.isArray(d.mentions) ? d.mentions : [];
        const compAtt = atts.filter((a) => a && a.type === 'components')[0];
        const pollAtt = atts.filter((a) => a && a.type === 'poll')[0];
        const msg = {
            text: d.message_text || '',
            messageKey: d.message_key || '',
            roomKey: d.room_id || '',
            channelKey: d.channel_key || '',
            user,
            isChannel: d.is_channel == 1,
            isSystem: d.system_message == 1,
            mentions,
            mentionsMe: !!me && mentions.indexOf(me) >= 0,
            mentionsEveryone: !!d.mention_everyone,
            isSelf: !!me && d.sender_id === me,
            files,
            embeds: atts.filter((a) => a && a.type === 'embed').map((a) => a.data),
            /** Düğme / seçim menüsü satırları (action_row[]). */
            components: Array.isArray(d.components) ? d.components : (compAtt && compAtt.data && Array.isArray(compAtt.data.rows) ? compAtt.data.rows : []),
            replyTo: d.quotation_message_key || d.reply_to || null,
            interaction: d.interaction || null,
            reactions: Array.isArray(d.reactions) ? d.reactions.map(toReaction) : [],
            createdAt: d.created_at || null,
            editedAt: d.edited_at || null,
            parentRoomKey: d.parent_room_id || '',
            threadRoomKey: d.thread_room_id || '',
            webhookKey: d.webhook_key || '',
            /** Anket (yoksa null): { question, answers [{ id, text, count }], multiple, expiresAt, closedAt, closed, totalVoters }. */
            poll: d.poll ? toPoll(d.poll) : (pollAtt ? toPoll(pollAtt.data, pollAtt.results) : null),
            raw: d,
        };
        msg.reply = (text, opts) => bot.sendMessage(text, msg.roomKey, opts);
        msg.delete = () => bot.deleteMessage(msg.messageKey);
        msg.edit = (text) => bot.editMessage(msg.messageKey, text, msg.roomKey);
        /** Tepki ekler (Bot API v1; aynı tepki zaten varsa değişiklik yok). */
        msg.react = (emoji) => bot.react(msg.messageKey, emoji);
        /** Anketi erken bitirir (Bot API v1). */
        msg.endPoll = () => bot.endPoll(msg.messageKey);
        return msg;
    };

    // Bot protokolü yanıtları (sunucu alanları snake_case → SDK camelCase; ham veri raw'da).
    const toRole = (r) => ({
        roleKey: r.role_key, name: r.name || '', color: r.color || '', position: Number(r.position) || 0,
        isEveryone: !!r.is_everyone, hoist: !!r.hoist, perms: Array.isArray(r.perms) ? r.perms : [],
    });
    const toChannel = (c) => ({
        channelKey: c.channel_key, name: c.name || '', description: c.description || '',
        photo: c.photo || '', banner: c.banner || null, ownerKey: c.owner_id || '',
        isPrivate: !!c.is_private, isAgeRestricted: !!c.is_age_restricted,
        createdAt: c.created_at || null, memberCount: Number(c.member_count) || 0,
        joinedAt: c.joined_at || null, nickname: c.nickname || null,
        afkRoomKey: c.afk_room_id || null, afkTimeout: c.afk_timeout === undefined ? -1 : Number(c.afk_timeout),
        welcomeRoomKey: c.welcome_room_id || null,
        isOwner: !!c.is_owner, isAdmin: !!c.is_admin, rank: Number(c.rank) || 0,
        perms: Array.isArray(c.perms) ? c.perms : [],
        roles: (c.roles || []).map(toRole),
        myRoles: Array.isArray(c.my_roles) ? c.my_roles : [],
        categories: (c.categories || []).map((x) => ({ categoryKey: x.category_key, name: x.name || '', position: Number(x.position) || 0 })),
        rooms: (c.rooms || []).map((r) => ({
            roomKey: r.room_id, name: r.name || '', type: r.type || 'text', categoryKey: r.category_key || '',
            position: Number(r.position) || 0, topic: r.topic || '', slowMode: Number(r.slow_mode) || 0,
            nsfw: !!r.nsfw, userLimit: Number(r.user_limit) || 0, perms: Array.isArray(r.perms) ? r.perms : [],
        })),
        threads: (c.threads || []).map((t) => ({
            roomKey: t.room_id, parentRoomKey: t.parent_room_id || '', name: t.name || '', locked: !!t.locked,
            messageCount: Number(t.message_count) || 0, createdAt: t.created_at || null,
        })),
        raw: c,
    });
    const toMember = (m, channelKey) => ({
        channelKey,
        userKey: m.user_id, id: m.user_id, nickname: m.nickname || '', username: m.username || '',
        channelNickname: m.channel_nickname || null,
        displayName: m.display_name || m.channel_nickname || m.nickname || m.username || m.user_id,
        photo: m.photo || '', isBot: !!m.is_bot, isOwner: !!m.is_owner,
        joinedAt: m.joined_at || null, roles: Array.isArray(m.roles) ? m.roles : [],
        status: m.status, statusText: m.status_text || null,
        raw: m,
    });
    const toModeration = (d) => ({ action: d.action, channelKey: d.channel_key, userKey: d.user_id });
    const toMemberLeft = (d) => ({
        channelKey: d.channel_key || '', userKey: d.user_id || '', user: toUser(d.user || d.user_id),
        kind: d.kind || null, moderatorKey: d.moderator_id || null,
    });

    // ------------------------------------------------------------------ Bot API v1
    // Bağlantı açılınca sunucunun karşılaması (user_data: kimlik doğrulandı) beklenir, sonra hello {bot_api:1}
    // gönderilir. Sunucu ready ile yanıtlarsa bağlantı v1 konuşur (docs/bot-api-v1); 5 sn'de yanıt gelmezse ya da
    // hata dönerse v0 (eski sunucu hello'yu yok sayar). Bu bot daha önce v1 konuştuysa v0'a hiç düşülmez:
    // hello (resume'suz, yeni oturum) yeniden denenir.
    // Genel API iki yolda aynıdır: v1 olayları eski karelere çevrilip aynı olay hattından geçer, eski
    // çağrılar v1 işlemlerine eşlenir. this.protocol = 'v0' hello'yu hiç göndermez.

    /** v1 hatası: code ops.md §3 kataloğundan; retryAfterMs (= retry_after_ms) bekleme; details sunucu ayrıntısı. */
    // Node'da her bot kendi çekirdeğini kurar; instanceof tüm botlarda tutsun diye host ortak sınıfı verebilir.
    const VoxApiError = (typeof __voxnup_shared === 'object' && __voxnup_shared && __voxnup_shared.VoxApiError) || class VoxApiError extends Error {
        constructor(code, message, o) {
            super(message || code);
            const x = o || {};
            this.name = 'VoxApiError';
            this.code = code;
            this.retryAfterMs = typeof x.retry_after_ms === 'number' ? x.retry_after_ms : null;
            this.retry_after_ms = this.retryAfterMs;
            this.details = x.details || null;
            this.op = x.op || null;
        }
    };
    const apiError = (code, message, o) => new VoxApiError(code, message, o);

    // Sunucu varsayılanı + typing (onTyping v0'da da geliyordu).
    const DEFAULT_INTENTS = ['channels', 'members', 'messages', 'message_content', 'dm', 'reactions', 'polls', 'typing', 'voice', 'interactions'];
    const HELLO_TIMEOUT_MS = 5000;
    // Karşılama (user_data) gelmezse hello en geç bu kadar sonra gider.
    const GREETING_WAIT_MS = 2000;
    const REQUEST_TIMEOUT_MS = 15000;
    const MAX_RETRY_WAIT_MS = 30000;
    // Kod → en çok yeniden deneme (retry_after_ms kadar beklenir; işlem sunucuda çalışmamıştır).
    const RETRY_CODES = { rate_limited: 3, slow_mode: 1, unavailable: 1 };

    // everV1: bu bot bir kez v1 oturumu kurdu (artık v0'a düşmez). pendingHello: karşılama bekleyen hello.
    const proto = { version: 0, state: 'idle', helloId: '', helloTimer: 0, userData: null, ready: null, seq: 0, waiters: [], everV1: false, helloTries: 0, pendingHello: null };
    const v1Reqs = new Map();
    // Oda → kanal eşlemesi (oda anahtarı verilen eski çağrılar v1'de channel_id ister), kanal bilgisi, DM odaları.
    const cache = { roomChannel: new Map(), roomParent: new Map(), channels: new Map(), dmRooms: new Map() };
    let legacy = null;

    const isV1 = () => proto.version === 1;
    const hasOp = (op) => {
        const c = proto.ready && proto.ready.capabilities;
        return !c || !Array.isArray(c.ops) || c.ops.indexOf(op) >= 0;
    };
    const hasFeature = (f) => {
        const c = proto.ready && proto.ready.capabilities;
        return !!c && Array.isArray(c.features) && c.features.indexOf(f) >= 0;
    };

    /** Protokol belli değilken (hello bekleniyor) çağrılan işlem müzakereden sonra çalışır. */
    function onProto(v1, v0) {
        if (proto.state === 'negotiating') {
            return new Promise((resolve, reject) => proto.waiters.push(() => {
                try { resolve(proto.version === 1 ? v1() : v0()); } catch (e) { reject(e); }
            }));
        }
        return proto.version === 1 ? v1() : v0();
    }
    function flushProtoWaiters() {
        const list = proto.waiters.splice(0);
        for (const f of list) f();
    }
    const v1Only = (what) => Promise.reject(apiError('not_supported',
        what + ' Bot API v1 gerektirir; bu sunucu v0 konuşuyor (sunucu güncellenince kendiliğinden çalışır).'));

    /**
     * v1 isteği → Promise<data>. Hata: VoxApiError. rate_limited / slow_mode / unavailable'da
     * retry_after_ms kadar bekleyip (en çok 30 sn) yeniden dener.
     */
    function request(op, data, o) {
        op = String(op || '');
        if (!isV1()) return Promise.reject(apiError('not_supported', "'" + op + "' yalnız Bot API v1 sunucusunda kullanılabilir (bağlantı v0 konuşuyor).", { op }));
        if (!hasOp(op)) return Promise.reject(apiError('not_supported', "Sunucu '" + op + "' işlemini desteklemiyor.", { op }));
        return new Promise((resolve, reject) => sendRequest({
            op, data: data && typeof data === 'object' ? data : {}, resolve, reject, tries: 0,
            timeoutMs: (o && o.timeoutMs) || REQUEST_TIMEOUT_MS,
        }));
    }
    function sendRequest(w) {
        const id = 'r' + (++reqSeq);
        w.id = id;
        w.timer = addTimer(() => {
            v1Reqs.delete(id);
            w.reject(apiError('unavailable', "'" + w.op + "' zaman aşımı (sunucu yanıt vermedi).", { op: w.op, details: { reason: 'timeout' } }));
        }, w.timeoutMs, false, []);
        v1Reqs.set(id, w);
        if (!H.send(w.op, JSON.stringify(Object.assign({}, w.data, { req_id: id })))) {
            v1Reqs.delete(id);
            clearTimer(w.timer);
            w.reject(apiError('unavailable', "'" + w.op + "' gönderilemedi: bağlantı yok ya da bu çalışma ortamı işleme izin vermiyor.", { op: w.op }));
        }
    }
    function onResult(bot, evt) {
        const id = evt.req_id;
        if (id && id === proto.helloId) {
            if (proto.resuming && evt.ok && evt.data && evt.data.resumed === true) { onResumeResult(bot, evt); return; }
            if (proto.resuming) {
                // Sürdürülemedi: sunucu yeni oturum açtı (ready.invalid_session); önbellek baştan kurulur.
                proto.resuming = false;
                proto.ready = null; proto.seq = 0;
                legacy = createLegacy(() => meta().userKey);
                const why = evt.data && evt.data.invalid_session ? evt.data.invalid_session.reason : (evt.error ? evt.error.code : '');
                H.log('trace', 'Oturum sürdürülemedi (' + (why || 'bilinmiyor') + '); yeni oturum.');
            }
            onHelloResult(bot, evt);
            return;
        }
        const w = id ? v1Reqs.get(id) : null;
        if (!w) {
            // Host'un kendi istekleri (Bot Manager ses sinyalleşmesi: "host:" önekli req_id) onundur.
            if (typeof id === 'string' && id.indexOf('host:') === 0) return;
            if (!evt.ok && evt.error) {
                emit(bot, 'serverError', [{ action: '', message: evt.error.message || '', code: evt.error.code || '' }]);
            }
            return;
        }
        v1Reqs.delete(id);
        clearTimer(w.timer);
        if (evt.ok) { w.resolve(evt.data && typeof evt.data === 'object' ? evt.data : {}); return; }
        const e = evt.error || {};
        const code = typeof e.code === 'string' ? e.code : 'internal_error';
        const max = RETRY_CODES[code] || 0;
        const waitMs = typeof e.retry_after_ms === 'number' ? e.retry_after_ms : (code === 'rate_limited' ? 1000 : -1);
        if (w.tries < max && waitMs >= 0 && waitMs <= MAX_RETRY_WAIT_MS) {
            w.tries++;
            H.log('trace', w.op + ': ' + code + ', ' + waitMs + ' ms sonra yeniden deneniyor (' + w.tries + '/' + max + ')');
            addTimer(() => sendRequest(w), waitMs + 25, false, []);
            return;
        }
        w.reject(apiError(code, e.message || code, { op: w.op, retry_after_ms: e.retry_after_ms, details: e.details }));
    }

    // --- müzakere
    function startNegotiation(bot) {
        for (const w of v1Reqs.values()) {
            clearTimer(w.timer);
            w.reject(apiError('unavailable', 'Bağlantı koptu.', { op: w.op }));
        }
        v1Reqs.clear();
        clearTimer(proto.helloTimer);
        const mode = String((bot && bot.protocol) || 'auto').toLowerCase();
        // Önceki v1 oturumu sürdürülebiliyorsa (ready.capabilities.features 'resume') kaçan olaylar yeniden gelir;
        // bot kodu için kopma görünmez (onReconnected yine çağrılır).
        const canResume = !!bot && bot.resume !== false && mode !== 'v0' && mode !== '0' && proto.state === 'v1' && !!proto.ready
            && !!proto.ready.sessionId && Array.isArray(proto.ready.capabilities.features) && proto.ready.capabilities.features.indexOf('resume') >= 0;
        proto.version = 0; proto.userData = null; proto.helloId = ''; proto.resuming = false; proto.helloTries = 0; proto.pendingHello = null;
        if (canResume) { sendResume(bot); return; }
        proto.ready = null; proto.seq = 0;
        legacy = createLegacy(() => meta().userKey);
        if (!bot || mode === 'v0' || mode === '0') { proto.state = 'v0'; flushProtoWaiters(); return; }
        queueHello(bot, null);
    }
    /**
     * Hello sunucunun karşılamasından (user_data) sonra gider: sunucu kimliği doğrulamadan gelen kareyi
     * eski sürümlerde sessizce atıyordu (bot 5 sn bekleyip v0'a geçiyordu). Karşılama gelmezse en geç
     * GREETING_WAIT_MS sonra gönderilir.
     */
    function queueHello(bot, resume) {
        proto.state = 'negotiating';
        if (proto.userData) { sendHello(bot, resume); return; }
        proto.pendingHello = { resume };
        clearTimer(proto.helloTimer);
        proto.helloTimer = addTimer(() => flushPendingHello(bot), GREETING_WAIT_MS, false, []);
    }
    function flushPendingHello(bot) {
        const p = proto.pendingHello;
        if (!p || proto.state !== 'negotiating') return;
        proto.pendingHello = null;
        clearTimer(proto.helloTimer);
        sendHello(bot, p.resume);
    }
    /**
     * Oturum devamı (ops.md §15): hello'ya resume {session_id, seq} eklenir. Olursa sonuç {resumed:true},
     * ardından kaçan olaylar özgün seq'leriyle ve 'resumed' olayı gelir. Olmazsa hata yok: yeni oturum
     * (sonuç + ready, ready.invalid_session.reason) normal hello gibi işlenir.
     */
    function sendResume(bot) {
        proto.resuming = true;
        queueHello(bot, { session_id: proto.ready.sessionId, seq: proto.seq });
    }
    function onResumeResult(bot, evt) {
        clearTimer(proto.helloTimer);
        proto.resuming = false;
        proto.state = 'v1';
        proto.version = 1;
        proto.everV1 = true;
        proto.helloTries = 0;
        H.log('trace', 'Bot API v1 oturumu sürdürüldü (' + proto.ready.sessionId + ', seq ' + proto.seq + ').');
        flushProtoWaiters();
        connectionReady(bot, toUser(legacyUser(proto.ready.user)));
    }
    function sendHello(bot, resume) {
        const m = meta();
        proto.helloId = 'h' + (++reqSeq);
        const hello = {
            bot_api: 1,
            intents: Array.isArray(bot.intents) ? bot.intents.map(String) : DEFAULT_INTENTS,
            locale: ['tr', 'en', 'de', 'ru', 'az'].indexOf(bot.locale) >= 0 ? bot.locale : 'tr',
            library: {
                name: m.runtime === 'node' ? '@voxnup/bot' : 'Voxnup Bot Manager',
                version: String(m.libraryVersion || m.managerVersion || '').slice(0, 32),
            },
            req_id: proto.helloId,
        };
        if (resume) hello.resume = resume;
        proto.state = 'negotiating';
        if (!H.send('hello', JSON.stringify(hello))) {
            // Bağlantı yok: v1 konuşmuş bot yeni bağlantıyı bekler (orada yeniden müzakere edilir).
            if (proto.everV1 && !forcedV0(bot)) { proto.state = 'idle'; proto.helloId = ''; return; }
            fallbackV0(bot, 'hello gönderilemedi');
            return;
        }
        proto.helloTimer = addTimer(() => fallbackV0(bot, 'yanıt yok'), Number(bot.helloTimeoutMs) > 0 ? Number(bot.helloTimeoutMs) : HELLO_TIMEOUT_MS, false, []);
    }
    function onHelloResult(bot, evt) {
        if (proto.state !== 'negotiating') return;
        clearTimer(proto.helloTimer);
        const d = evt.data;
        if (!evt.ok || !d || d.bot_api !== 1) {
            fallbackV0(bot, evt.error ? (evt.error.code || 'hata') + ': ' + (evt.error.message || '') : 'geçersiz yanıt');
            return;
        }
        proto.state = 'v1';
        proto.version = 1;
        proto.everV1 = true;
        proto.helloTries = 0;
        applyReady(d);
        H.log('trace', 'Bot API v1 (ara sürüm ' + (d.bot_api_minor || 0) + ', oturum ' + d.session_id + ').');
        flushProtoWaiters();
        connectionReady(bot, toUser(legacyUser(d.user)));
    }
    const forcedV0 = (bot) => { const m = String((bot && bot.protocol) || 'auto').toLowerCase(); return m === 'v0' || m === '0'; };
    function fallbackV0(bot, why) {
        if (proto.state !== 'negotiating') return;
        clearTimer(proto.helloTimer);
        // Sunucu bu bota daha önce v1 konuştu: sessizce v0'a inmek yok (komut kaydı, bileşenler, olay biçimi
        // bozulur). Yeni oturumla hello yeniden denenir.
        if (proto.everV1 && !forcedV0(bot)) { retryHello(bot, why); return; }
        proto.state = 'v0';
        proto.version = 0;
        if (String(bot.protocol || '').toLowerCase() === 'v1') H.log('warn', 'Bot API v1 kurulamadı (' + why + '); v0 ile devam ediliyor.');
        else H.log('trace', 'Bot API v1 yok (' + why + '); v0 ile devam.');
        flushProtoWaiters();
        if (proto.userData) connectionReady(bot, toUser(proto.userData));
    }
    /** v1 konuşmuş bot için hello başarısız: resume bırakılır, yeni oturum için hello (artan beklemeyle). */
    function retryHello(bot, why) {
        proto.helloTries++;
        const waitMs = proto.helloTries <= 1 ? 0 : Math.min(MAX_RETRY_WAIT_MS, 1000 * Math.pow(2, proto.helloTries - 2));
        H.log('warn', 'Bot API v1 hello' + (proto.resuming ? ' (oturum devamı)' : '') + ' başarısız (' + why + '); bu bot v1 konuşuyordu, v0\'a geçilmiyor. Yeni oturumla hello '
            + (waitMs ? (waitMs / 1000) + ' sn sonra' : 'hemen') + ' yeniden deneniyor (' + proto.helloTries + '. deneme).');
        if (proto.resuming) {
            proto.resuming = false;
            proto.ready = null; proto.seq = 0;
            legacy = createLegacy(() => meta().userKey);
        }
        proto.helloId = ''; // eski hello'nun geç gelen yanıtı yok sayılır
        proto.pendingHello = { resume: null };
        proto.helloTimer = addTimer(() => flushPendingHello(bot), waitMs, false, []);
    }
    function connectionReady(bot, user) {
        const vx = bot.__vx;
        if (!vx.ready) {
            vx.ready = true;
            emit(bot, 'ready', [{ reconnected: meta().connectCount > 1, user, protocol: proto.version }]);
        } else if (meta().connectCount > 1 && !vx.readyForConnection) {
            emit(bot, 'reconnected', [{ count: meta().connectCount, protocol: proto.version }]);
        }
        if (!vx.readyForConnection) syncSlash(bot);
        vx.readyForConnection = true;
        if (H.notify) {
            try { H.notify('ready', JSON.stringify(Object.assign({ protocol: proto.version, user: user ? user.raw : null }, apiInfo()))); } catch (_) { /* host */ }
        }
    }
    function apiInfo() {
        const r = proto.ready;
        return {
            protocol: proto.version,
            sessionId: r ? r.sessionId : null,
            botApiMinor: r ? r.botApiMinor : null,
            intents: r ? r.intents.slice() : [],
            application: r && r.application ? { id: r.application.id, ownerKey: r.application.owner_id, marketSlug: r.application.market_slug || null } : null,
            capabilities: r ? JSON.parse(JSON.stringify(r.capabilities)) : null,
            limits: r ? JSON.parse(JSON.stringify(r.limits)) : null,
        };
    }
    function applyReady(d) {
        proto.ready = {
            sessionId: d.session_id || '', botApiMinor: d.bot_api_minor || 0, user: d.user || null,
            capabilities: d.capabilities || { ops: [], events: [], features: [] }, limits: d.limits || {},
            intents: Array.isArray(d.intents) ? d.intents : [],
            // Geliştirici kaydı { id, owner_id, market_slug } (yoksa null)
            application: d.application || null,
        };
        cache.roomChannel.clear(); cache.roomParent.clear(); cache.channels.clear();
        for (const c of d.channels || []) cacheChannel(c);
    }
    function cacheChannel(c) {
        if (!c || !c.id) return;
        cache.channels.set(c.id, { name: c.name || '', memberCount: Number(c.member_count) || 0 });
        for (const r of c.rooms || []) cache.roomChannel.set(r.id, c.id);
        for (const t of c.threads || []) cacheThread(t, c.id);
    }
    function cacheThread(t, channelKey) {
        if (!t || !t.id) return;
        if (channelKey || t.channel_id) cache.roomChannel.set(t.id, channelKey || t.channel_id);
        if (t.parent_id) cache.roomParent.set(t.id, t.parent_id);
    }
    /** Kanal anahtarı (anahtar kanalın kendisiyse o) ya da odanın kanalı; bilinmiyorsa null. */
    function chOf(key) {
        if (!key) return null;
        if (cache.channels.has(key)) return key;
        return cache.roomChannel.get(key) || null;
    }
    function needCh(key, what) {
        const c = chOf(key);
        if (!c) throw apiError('not_found', what + ': ' + key + ' odasının kanalı bilinmiyor (kanal anahtarını verin).', { details: { entity: 'room' } });
        return c;
    }

    // --- v1 nesneleri → eski (v0) kare biçimi. SDK'nın olay hattı ve @voxnup/bot/discord bunları okur.
    function hexColor(c) {
        if (typeof c !== 'number' || !(c > 0)) return '';
        const h = c.toString(16);
        return '#' + '000000'.slice(h.length) + h;
    }
    function legacyUser(u) {
        if (!u) return null;
        return {
            uid: u.id, id: u.id, nickname: u.nickname || '', username: u.username || '', photo: u.avatar_url || '',
            is_bot: u.is_bot ? 1 : 0, status_text: u.status_text || null, webhook_id: u.webhook_id || null,
        };
    }
    function legacyReactions(list) {
        return (list || []).map((r) => {
            const e = r.emoji || {};
            return { emoji: e.id ? '' : (e.name || ''), emoji_key: '', custom: e.id || null, name: e.name || '', count: Number(r.count) || 0, user_ids: r.user_ids || [], me: !!r.me };
        });
    }
    function legacyMessage(m) {
        const a = m.author || {};
        const atts = [];
        for (const e of m.embeds || []) atts.push({ type: 'embed', data: e });
        if (m.components && m.components.length) atts.push({ type: 'components', data: { rows: m.components } });
        const mentions = m.mentions || {};
        const out = {
            message_key: m.id || '', room_id: m.room_id || '', channel_key: m.channel_id || '', is_channel: m.channel_id ? 1 : 0,
            message_text: m.content || '',
            sender_id: a.id || '', sender_name: a.nickname || '', sender_username: a.username || '', sender_photo: a.avatar_url || '',
            sender_is_bot: a.is_bot ? 1 : 0, webhook_key: a.webhook_id || '',
            system_message: m.type === 'system' ? 1 : 0, tts: m.tts ? 1 : 0,
            mentions: mentions.users || [], mention_roles: mentions.roles || [], mention_everyone: mentions.everyone ? 1 : 0,
            files: (m.attachments || []).map((f) => ({
                file_id: f.id, file_name: f.id, file_name_real: f.filename || f.id, file_size: Number(f.size) || 0,
                file_type: f.content_type || 'application/octet-stream', url: f.url || '',
            })),
            attachments: atts,
            embeds: m.embeds || [],
            components: m.components || [],
            reactions: legacyReactions(m.reactions),
            created_at: m.created_at || null, edited_at: m.edited_at || null,
            quotation_message_key: m.reply_to || '', reply_to: m.reply_to || null,
            thread_room_id: m.thread_id || '', parent_room_id: cache.roomParent.get(m.room_id) || '',
            interaction: m.interaction || null, ephemeral: !!m.ephemeral,
            poll: m.poll || null,
        };
        if (m.nonce) out.temp_id = m.nonce;
        return out;
    }
    function legacyMember(m) {
        const u = m.user || {};
        return {
            user_id: u.id, nickname: u.nickname || '', username: u.username || '', channel_nickname: m.nickname || null,
            display_name: m.display_name || '', photo: u.avatar_url || '', is_bot: u.is_bot ? 1 : 0, is_owner: !!m.is_owner,
            joined_at: m.joined_at || null, roles: m.roles || [], timeout_until: m.timeout_until || null, status_text: u.status_text || null,
        };
    }
    function legacyRole(r) {
        return {
            role_key: r.id, name: r.name || '', color: hexColor(r.color), position: Number(r.position) || 0, is_everyone: !!r.is_everyone,
            hoist: !!r.hoist, mentionable: !!r.mentionable, perms: r.permissions || [], color_int: Number(r.color) || 0,
        };
    }
    function legacyRoom(r) {
        return {
            room_id: r.id, name: r.name || '', type: r.type || 'text', category_key: r.category_id || '', parent_room_id: r.parent_id || '',
            position: Number(r.position) || 0, topic: r.topic || '', slow_mode: Number(r.slow_mode_seconds) || 0, nsfw: !!r.nsfw,
            user_limit: Number(r.user_limit) || 0, bitrate: Number(r.bitrate) || 0, perms: r.permissions || [],
        };
    }
    function legacyChannel(c) {
        const me = c.me || {};
        return {
            channel_key: c.id, name: c.name || '', description: c.description || '', photo: c.icon_url || '', banner: c.banner_url || null,
            owner_id: c.owner_id || '', is_private: !!c.is_private, is_age_restricted: !!c.is_age_restricted, created_at: c.created_at || null,
            member_count: Number(c.member_count) || 0, joined_at: me.joined_at || null, nickname: me.nickname || null,
            afk_room_id: c.afk_room_id || null, afk_timeout: c.afk_timeout_seconds === undefined ? -1 : c.afk_timeout_seconds,
            welcome_room_id: c.welcome_room_id || null, rules_room_id: c.rules_room_id || null,
            is_owner: !!c.owner_id && c.owner_id === meta().userKey, is_admin: !!me.is_admin, rank: Number(me.rank) || 0,
            perms: me.permissions || [], my_roles: me.roles || [],
            roles: (c.roles || []).map(legacyRole),
            categories: (c.categories || []).map((x) => ({ category_key: x.id, name: x.name || '', position: Number(x.position) || 0 })),
            rooms: (c.rooms || []).map(legacyRoom),
            threads: (c.threads || []).map((t) => ({
                room_id: t.id, parent_room_id: t.parent_id || '', name: t.name || '', locked: !!(t.thread && t.thread.locked),
                archived: !!(t.thread && t.thread.archived), message_count: t.thread ? Number(t.thread.message_count) || 0 : 0,
                owner_id: t.thread ? t.thread.owner_id : '', created_at: t.created_at || null,
            })),
        };
    }
    function legacyEmoji(e) {
        e = e || {};
        return e.id ? { emoji: '', emoji_key: '', custom: e.id, name: e.name || '' } : { emoji: e.name || '', emoji_key: '', custom: null, name: e.name || '' };
    }

    /**
     * v1 olayı → eski kare(ler). Durumludur (ses odası, zaman aşımı farkı); her bağlantıda yenisi kurulur.
     * selfKey: botun anahtarını veren fonksiyon.
     */
    function createLegacy(selfKey) {
        const voice = new Map();
        const timeouts = new Map();
        const f = (operation, data) => ({ operation, data });
        return {
            message: legacyMessage, user: legacyUser, member: legacyMember, channel: legacyChannel, role: legacyRole,
            translate(evt) {
                const d = (evt && evt.d) || {};
                switch (evt && evt.t) {
                    case 'message.created': return d.message ? [f('new_message', legacyMessage(d.message))] : [];
                    case 'message.updated': return d.message ? [f('message_edited', legacyMessage(d.message))] : [];
                    case 'message.deleted': return [f('delete_message', { message_id: d.message_id, room_id: d.room_id, channel_key: d.channel_id || '' })];
                    // Botun kendi ses bağlantısı (onKicked / onMoved)
                    case 'voice.disconnected': return d.reason === 'kicked' ? [f('kicked_from_janus', { room_id: d.room_id || null })] : [];
                    case 'voice.move_requested': return d.room_id ? [f('voice_moved', { room_id: d.room_id, channel_key: d.channel_id || '', room_name: '' })] : [];
                    // Toplu silme eski olaylara her mesaj için ayrı delete_message olarak düşer.
                    case 'message.deleted_bulk':
                        return (d.message_ids || []).map((id) => f('delete_message', { message_id: id, room_id: d.room_id, channel_key: d.channel_id || '', bulk: true }));
                    case 'reaction.added':
                    case 'reaction.removed':
                        return [f('message_reaction', Object.assign({
                            room_id: d.room_id, channel_key: d.channel_id || '', message_id: d.message_id, user_id: d.user_id,
                            user: { uid: d.user_id }, added: evt.t === 'reaction.added', message_author_id: d.message_author_id || null,
                        }, legacyEmoji(d.emoji)))];
                    case 'typing.started': return [f('typing_start', { room_id: d.room_id, channel_key: d.channel_id || '', user_id: d.user_id, nickname: '' })];
                    case 'member.joined': {
                        const m = d.member || {};
                        const u = m.user || {};
                        return [f('channel_member_joined', {
                            channel_key: m.channel_id, user_id: u.id, user: legacyUser(u), joined_at: m.joined_at || null,
                            channel_nickname: m.nickname || null, roles: m.roles || [],
                        })];
                    }
                    case 'member.left':
                        return [f('channel_member_left', {
                            channel_key: d.channel_id, user_id: d.user ? d.user.id : '', user: legacyUser(d.user), kind: d.reason || null,
                            moderator_id: d.moderator_id || null,
                        })];
                    case 'member.updated': {
                        const m = d.member || {};
                        const uk = m.user ? m.user.id : '';
                        const k = m.channel_id + '|' + uk;
                        const prev = timeouts.has(k) ? timeouts.get(k) : undefined;
                        const now = m.timeout_until || null;
                        timeouts.set(k, now);
                        const until = now ? Date.parse(now) : NaN;
                        if (now && until > Date.now() && now !== prev) {
                            return [f('member_timed_out', {
                                channel_key: m.channel_id, user_id: uk, moderator_id: d.moderator_id || null, expires_at: now,
                                seconds: Math.max(0, Math.round((until - Date.now()) / 1000)), reason: '',
                            })];
                        }
                        if (!now && prev) return [f('member_timeout_removed', { channel_key: m.channel_id, user_id: uk, moderator_id: d.moderator_id || null })];
                        return [];
                    }
                    case 'voice_state.updated': {
                        const vs = d.voice_state || {};
                        const uk = vs.user_id;
                        const prev = voice.get(uk) || null;
                        const next = vs.room_id || null;
                        if (next) voice.set(uk, next); else voice.delete(uk);
                        const u = Object.assign(d.member && d.member.user ? legacyUser(d.member.user) : { uid: uk, id: uk }, {
                            muted: vs.self_mute ? 1 : 0, deafed: vs.self_deaf ? 1 : 0,
                            muted_on_server: vs.server_mute ? 1 : 0, deafened_on_server: vs.server_deaf ? 1 : 0,
                        });
                        const out = [];
                        if (prev && prev !== next) out.push(f('user_leaved_to_room', { room_id: prev, channel_key: vs.channel_id || '', user: u }));
                        if (next && next !== prev) out.push(f('user_joined_to_room', { room_id: next, channel_key: vs.channel_id || '', user: u }));
                        if (next && next === prev) {
                            out.push(f('user_voice_state', {
                                room_id: next, user_id: uk, muted: vs.self_mute, deafened: vs.self_deaf,
                                server_muted: vs.server_mute, server_deafened: vs.server_deaf,
                            }));
                        }
                        return out;
                    }
                    case 'channel.joined': {
                        const c = d.channel || {};
                        return [f('bot_added_to_channel', { channel_key: c.id, channel_name: c.name || '', by: d.by_user_id ? { uid: d.by_user_id } : null })];
                    }
                    case 'channel.updated': return d.channel ? [f('channel_updated', { channel_key: d.channel.id })] : [];
                    case 'channel.left':
                        return [f('channel_member_left', {
                            channel_key: d.channel_id, user_id: selfKey(), user: { uid: selfKey() },
                            kind: d.reason === 'deleted' || d.reason === 'leave' ? (d.reason === 'leave' ? 'leave' : null) : d.reason, moderator_id: null,
                        })];
                    case 'command.changed': return [f('app_commands_changed', { channel_key: d.channel_id || '' })];
                    default: return [];
                }
            },
        };
    }

    // --- v1 → SDK nesneleri
    function messageFromV1(bot, m) {
        const msg = toMessage(bot, legacyMessage(m));
        msg.raw = m;
        return msg;
    }
    function channelFromV1(c) {
        cacheChannel(c);
        const ch = toChannel(legacyChannel(c));
        for (const r of ch.roles) {
            const src = (c.roles || []).filter((x) => x.id === r.roleKey)[0];
            if (src) { r.mentionable = !!src.mentionable; r.colorInt = Number(src.color) || 0; }
        }
        for (const r of ch.rooms) {
            const src = (c.rooms || []).filter((x) => x.id === r.roomKey)[0];
            if (src) { r.parentRoomKey = src.parent_id || ''; r.bitrate = Number(src.bitrate) || 0; }
        }
        ch.rulesRoomKey = c.rules_room_id || null;
        ch.raw = c;
        return ch;
    }
    function memberFromV1(m, channelKey) {
        const x = toMember(legacyMember(m), m.channel_id || channelKey || '');
        x.timeoutUntil = m.timeout_until || null;
        x.voice = m.voice || null;
        x.raw = m;
        return x;
    }
    function roleFromV1(r) {
        return {
            roleKey: r.id, id: r.id, name: r.name || '', color: hexColor(r.color), colorInt: Number(r.color) || 0,
            position: Number(r.position) || 0, isEveryone: !!r.is_everyone, hoist: !!r.hoist, mentionable: !!r.mentionable,
            perms: r.permissions || [], raw: r,
        };
    }
    function threadFromV1(t) {
        const i = t.thread || {};
        return {
            roomKey: t.id, threadKey: t.id, parentRoomKey: t.parent_id || '', channelKey: t.channel_id || '', name: t.name || '',
            locked: !!i.locked, archived: !!i.archived, messageCount: Number(i.message_count) || 0, ownerKey: i.owner_id || '',
            starterMessageKey: i.starter_message_id || null, autoArchiveMinutes: i.auto_archive_minutes || null, raw: t,
        };
    }
    function voiceStateFromV1(vs, member) {
        return {
            userKey: vs.user_id, channelKey: vs.channel_id || '', roomKey: vs.room_id || null,
            selfMute: !!vs.self_mute, selfDeaf: !!vs.self_deaf, serverMute: !!vs.server_mute, serverDeaf: !!vs.server_deaf,
            streaming: !!vs.streaming, member: member ? memberFromV1(member) : null, raw: vs,
        };
    }
    function pageAll(op, data, maxPages) {
        const out = [];
        const step = (cursor, n) => request(op, Object.assign({}, data, cursor ? { cursor } : {})).then((r) => {
            for (const x of r.items || []) out.push(x);
            return r.next_cursor && n < (maxPages || 50) ? step(r.next_cursor, n + 1) : out;
        });
        return step(null, 1);
    }
    /** Emoji girdisi: '👍', { name } ya da kanal emojisi { id } / '<:ad:id>'. */
    function emojiInput(e) {
        if (e && typeof e === 'object') {
            const o = {};
            if (e.id) o.id = String(e.id);
            if (e.name) o.name = String(e.name);
            return o;
        }
        const s = String(e || '');
        const m = /^<a?:(\w+):([^>]+)>$/.exec(s);
        return m ? { name: m[1], id: m[2] } : { name: s };
    }
    /** Durum: 'online'|'idle'|'dnd'|'invisible' ya da v0 sayısı (1 çevrimiçi, 2 uzakta, 3 meşgul, 4 görünmez). */
    function statusName(s) {
        if (typeof s === 'string' && isNaN(Number(s))) return s;
        return ({ 1: 'online', 2: 'idle', 3: 'dnd', 4: 'invisible' })[Number(s)] || 'online';
    }

    // --- v1 gönderim
    /** v1 mesaj gövdesi (message.create/edit, interaction yanıtları). Dosyalar önce REST ile yüklenir. */
    function bodyV1(roomKey, p, create) {
        const body = {};
        if (p.text) body.content = p.text;
        else if (!create && p.hasText) body.content = '';
        if (p.embeds.length || (!create && p.hasEmbeds)) body.embeds = p.embeds;
        if (p.components !== undefined && (p.components.length || !create)) body.components = p.components;
        if (p.allowedMentions) body.allowed_mentions = p.allowedMentions;
        if (p.tts !== undefined && create) body.tts = p.tts;
        if (p.poll && create) body.poll = p.poll;
        if (!p.files.length) return Promise.resolve(body);
        if (!create) return Promise.reject(apiError('not_supported', 'Düzenlemede dosya eklenemez (yeni mesaj gönderin).', { details: { feature: 'message.edit.attachments' } }));
        if (p.files.length > 10) return Promise.reject(new Error('sendMessage: en çok 10 dosya eklenebilir'));
        return uploadFiles(roomKey, p.files, true).then((up) => {
            // /api/v1/attachments: { id, filename, size, content_type }; eski uç (host v1 bilmiyorsa): dosya adı kimliktir.
            body.attachments = (up || []).map((f) => (f.id ? { id: String(f.id) } : { id: String(f.file_name || f.file_id) }));
            return body;
        });
    }
    const isEmptyBody = (b) => !b.content && !b.poll && !(b.embeds && b.embeds.length) && !(b.attachments && b.attachments.length) && !(b.components && b.components.length);
    const sentResult = (bot, m) => ({ messageKey: m.id, roomKey: m.room_id, message: messageFromV1(bot, m) });
    function openDm(userKey) {
        const hit = cache.dmRooms.get(userKey);
        if (hit) return Promise.resolve(hit);
        return request('dm.create', { user_id: String(userKey) }).then((r) => {
            cache.dmRooms.set(String(userKey), r.room.id);
            return r.room.id;
        });
    }
    function sendV1(bot, p, roomKey, dmUser) {
        if (!roomKey && !dmUser) return Promise.reject(new Error('sendMessage: roomKey gerekli'));
        const go = (room) => bodyV1(room, p, true).then((body) => {
            if (isEmptyBody(body)) throw new Error('sendMessage: boş mesaj gönderilemez');
            const data = Object.assign({ room_id: room, nonce: 'vx' + (++reqSeq) + '_' + Date.now() }, body);
            if (p.replyTo) data.reply_to = p.replyTo;
            return request('message.create', data);
        }).then((r) => sentResult(bot, r.message));
        let pr;
        if (dmUser) pr = openDm(dmUser).then(go);
        else if (cache.dmRooms.has(roomKey)) pr = go(cache.dmRooms.get(roomKey));
        else {
            // v0'da kullanıcı anahtarı da oda gibi verilebiliyordu (özel mesaj): oda yoksa DM dene.
            pr = go(roomKey).then(undefined, (e) => {
                if (!(e instanceof VoxApiError) || e.code !== 'not_found' || chOf(roomKey)) throw e;
                return openDm(roomKey).then(go, () => { throw e; });
            });
        }
        pr.then(undefined, (e) => H.log('trace', 'sendMessage reddedildi: ' + fmt(e)));
        return pr;
    }
    function editV1(bot, messageKey, p) {
        const pr = bodyV1('', p, false).then((body) => request('message.edit', Object.assign({ message_id: String(messageKey) }, body)))
            .then((r) => sentResult(bot, r.message));
        pr.then(undefined, (e) => H.log('trace', 'editMessage reddedildi: ' + fmt(e)));
        return pr;
    }
    /** Sonucu beklenmeyen işlem (eski API boolean dönüyordu): hata log'a ve onServerError'a. */
    function fire(bot, op, data) {
        request(op, data).then(undefined, (e) => {
            H.log('warn', op + ': ' + ((e && e.message) || e));
            emit(bot, 'serverError', [{ action: op, message: (e && e.message) || '', code: (e && e.code) || '' }]);
        });
        return true;
    }
    // --- P1 yönetim yardımcıları
    const withReason = (data, reason) => { if (reason) data.reason = String(reason).slice(0, 512); return data; };
    function overwriteIn(o) {
        const x = o || {};
        const out = { type: x.type === 'member' ? 'member' : 'role', id: String(x.id || x.roleKey || x.userKey || '') };
        if (x.allow) out.allow = x.allow.slice();
        if (x.deny) out.deny = x.deny.slice();
        return out;
    }
    function targetOf(t) {
        if (t && typeof t === 'object') return t.categoryKey ? { category_id: String(t.categoryKey) } : { room_id: String(t.roomKey || '') };
        return { room_id: String(t || '') };
    }
    function roomFields(o, create) {
        const x = o || {};
        const out = {};
        if (x.name !== undefined) out.name = String(x.name);
        if (create && x.type) out.type = String(x.type);
        if (x.categoryKey !== undefined) out.category_id = x.categoryKey === null ? null : String(x.categoryKey);
        if (x.topic !== undefined) out.topic = x.topic === null ? null : String(x.topic);
        if (x.slowModeSeconds !== undefined) out.slow_mode_seconds = Number(x.slowModeSeconds);
        if (x.nsfw !== undefined) out.nsfw = !!x.nsfw;
        if (x.userLimit !== undefined) out.user_limit = Number(x.userLimit);
        if (x.bitrate !== undefined) out.bitrate = Number(x.bitrate);
        if (create && Array.isArray(x.permissionOverwrites)) out.permission_overwrites = x.permissionOverwrites.map(overwriteIn);
        return withReason(out, x.reason);
    }
    function colorIn(c) {
        if (typeof c === 'number') return c;
        const m = /^#?([0-9a-f]{6})$/i.exec(String(c || ''));
        return m ? parseInt(m[1], 16) : 0;
    }
    function roleFields(o) {
        const x = o || {};
        const out = {};
        if (x.name !== undefined) out.name = String(x.name);
        if (x.color !== undefined) out.color = colorIn(x.color);
        if (x.hoist !== undefined) out.hoist = !!x.hoist;
        if (x.mentionable !== undefined) out.mentionable = !!x.mentionable;
        if (x.permissions !== undefined) out.permissions = (x.permissions || []).slice();
        return withReason(out, x.reason);
    }
    function roomFromV1(r, channelKey) {
        if (!r) return null;
        if (r.channel_id || channelKey) cache.roomChannel.set(r.id, r.channel_id || channelKey);
        const x = toChannel({ channel_key: r.channel_id || channelKey || '', rooms: [legacyRoom(r)] }).rooms[0] || {};
        return Object.assign(x, { roomKey: r.id, channelKey: r.channel_id || channelKey || '', parentRoomKey: r.parent_id || '', raw: r });
    }
    const categoryFromV1 = (c) => (c ? { categoryKey: c.id, name: c.name || '', position: Number(c.position) || 0, raw: c } : null);
    const inviteFromV1 = (i) => (i ? {
        code: i.code, url: i.url, channelKey: i.channel_id, roomKey: i.room_id || null, creatorKey: i.creator_id || null,
        uses: Number(i.uses) || 0, maxUses: Number(i.max_uses) || 0, maxAgeSeconds: Number(i.max_age_seconds) || 0,
        expiresAt: i.expires_at || null, createdAt: i.created_at || null, raw: i,
    } : null);
    const webhookFromV1 = (w) => (w ? {
        webhookKey: w.id, id: w.id, channelKey: w.channel_id, roomKey: w.room_id, name: w.name || '', avatarUrl: w.avatar_url || '',
        creatorKey: w.creator_id || null, createdAt: w.created_at || null, lastUsedAt: w.last_used_at || null, url: w.url || null, raw: w,
    } : null);

    /** Atma/yasaklama: eski dönüş biçimi { action, channelKey, userKey } (+ changed). */
    function modV1(op, action, channelKey, userKey, reason) {
        const data = { channel_id: String(channelKey || ''), user_id: String(userKey || '') };
        if (reason) data.reason = String(reason).slice(0, 512);
        return request(op, data).then((r) => ({ action, channelKey: data.channel_id, userKey: data.user_id, changed: r.changed !== false }));
    }
    function fireCh(bot, roomKey, what, fn) {
        let ch;
        try { ch = needCh(roomKey, what); } catch (e) {
            H.log('warn', e.message);
            emit(bot, 'serverError', [{ action: what, message: e.message, code: e.code }]);
            return false;
        }
        return fn(ch);
    }

    // --- komut tanımı (v1 command.set biçimi)
    function v1Option(o) {
        const out = { name: String(o.name), description: String(o.description || o.name).slice(0, 100), type: o.type || 'string' };
        const copy = ['required', 'choices', 'min_length', 'max_length', 'room_types'];
        for (const k of copy) if (o[k] !== undefined) out[k] = o[k];
        // autocomplete: true ya da öneri fonksiyonu (ctx) => choices
        if (o.autocomplete) out.autocomplete = true;
        const min = o.min_value !== undefined ? o.min_value : o.min;
        const max = o.max_value !== undefined ? o.max_value : o.max;
        if (min !== undefined) out.min_value = min;
        if (max !== undefined) out.max_value = max;
        if (o.minLength !== undefined) out.min_length = o.minLength;
        if (o.maxLength !== undefined) out.max_length = o.maxLength;
        if (o.roomTypes !== undefined) out.room_types = o.roomTypes;
        const nl = o.name_localizations || o.nameLocalizations;
        const dl = o.description_localizations || o.descriptionLocalizations;
        if (nl) out.name_localizations = nl;
        if (dl) out.description_localizations = dl;
        if (Array.isArray(o.options) && (out.type === 'subcommand' || out.type === 'subcommand_group')) out.options = o.options.map(v1Option);
        return out;
    }
    function v1Command(c) {
        const menu = c.type === 'user' || c.type === 'message';
        // Bağlam menüsü komutu (sağ tık → Uygulamalar): ad büyük harf/boşluk içerebilir, açıklama ve seçenek yok.
        const out = menu ? { name: String(c.name).slice(0, 32), description: '', type: c.type, options: [] } : {
            name: String(c.name).toLowerCase(),
            description: String(c.description || c.name).slice(0, 100),
            type: 'chat',
            options: Array.isArray(c.options) ? c.options.map(v1Option) : [],
        };
        const perm = c.requiredPerm || c.required_perm || c.perm;
        const perms = c.requiredPerms || c.required_perms;
        out.required_perms = Array.isArray(perms) ? perms.slice() : (perm ? [perm] : []);
        const nl = c.name_localizations || c.nameLocalizations;
        const dl = c.description_localizations || c.descriptionLocalizations;
        if (nl) out.name_localizations = nl;
        if (dl) out.description_localizations = dl;
        if (Array.isArray(c.contexts)) out.contexts = c.contexts;
        if (c.nsfw !== undefined) out.nsfw = !!c.nsfw;
        return out;
    }
    const commandsResult = (channelKey, r) => ({ channelKey: channelKey || '', changed: true, commands: r.items || [] });

    // ------------------------------------------------------------------ bileşen kurucuları (Voxnup adlarıyla)
    // Düz nesneler de olur: { type: 'button', style: 'primary', label, custom_id } …
    const ButtonStyle = { Primary: 'primary', Secondary: 'secondary', Success: 'success', Danger: 'danger', Link: 'link' };
    const TextInputStyle = { Short: 'short', Paragraph: 'paragraph' };
    const ComponentType = {
        ActionRow: 'action_row', Button: 'button', StringSelect: 'string_select', TextInput: 'text_input',
        UserSelect: 'user_select', RoleSelect: 'role_select', RoomSelect: 'room_select', MentionableSelect: 'mentionable_select',
    };
    const emojiOf = (e) => (typeof e === 'string' ? emojiInput(e) : e);
    class ButtonBuilder {
        constructor(data) { this.data = Object.assign({ type: 'button', style: 'secondary' }, data || {}); }
        setCustomId(v) { this.data.custom_id = String(v); return this; }
        setLabel(v) { this.data.label = String(v); return this; }
        setStyle(v) { this.data.style = String(v); return this; }
        setEmoji(v) { this.data.emoji = emojiOf(v); return this; }
        setURL(v) { this.data.url = String(v); this.data.style = 'link'; return this; }
        setUrl(v) { return this.setURL(v); }
        setDisabled(v) { this.data.disabled = v === undefined ? true : !!v; return this; }
        toJSON() { return Object.assign({}, this.data); }
    }
    /** Anket kurucusu: sendMessage({ poll: new PollBuilder().setQuestion('?').addAnswers('A', 'B') }). */
    class PollBuilder {
        constructor(data) {
            const d = data ? normPoll(data) : { question: '', answers: [] };
            this.data = Object.assign({}, d, { answers: d.answers.slice() });
        }
        setQuestion(v) { this.data.question = String(v); return this; }
        /** Şıklar: metin ya da { text, emoji }. */
        addAnswers() {
            const list = Array.prototype.concat.apply([], arguments);
            for (const a of normPoll({ answers: list }).answers) this.data.answers.push(a);
            return this;
        }
        setAnswers() { this.data.answers = []; return this.addAnswers.apply(this, arguments); }
        /** Birden çok şık seçilebilsin (varsayılan tek). */
        setMultiple(v) { this.data.multiple = v === undefined ? true : !!v; return this; }
        setAllowMultiselect(v) { return this.setMultiple(v); }
        /** Süre (saat): 1, 4, 8, 24 (varsayılan), 72 ya da 168. */
        setDuration(hours) { this.data.duration_hours = Number(hours); return this; }
        setDurationHours(hours) { return this.setDuration(hours); }
        toJSON() { return Object.assign({}, this.data, { answers: this.data.answers.map((a) => Object.assign({}, a)) }); }
    }
    class StringSelectMenuBuilder {
        constructor(data) { this.data = Object.assign({ type: 'string_select', options: [] }, data || {}); this.data.options = (this.data.options || []).slice(); }
        setCustomId(v) { this.data.custom_id = String(v); return this; }
        setPlaceholder(v) { this.data.placeholder = String(v); return this; }
        setMinValues(v) { this.data.min_values = Number(v); return this; }
        setMaxValues(v) { this.data.max_values = Number(v); return this; }
        setDisabled(v) { this.data.disabled = v === undefined ? true : !!v; return this; }
        addOptions() {
            const list = Array.prototype.concat.apply([], arguments);
            for (const o of list) {
                const x = Object.assign({}, toPlain(o));
                if (typeof x.emoji === 'string') x.emoji = emojiInput(x.emoji);
                this.data.options.push(x);
            }
            return this;
        }
        setOptions() { this.data.options = []; return this.addOptions.apply(this, arguments); }
        toJSON() { return Object.assign({}, this.data, { options: this.data.options.slice() }); }
    }
    /** Kullanıcı / rol / oda / etiketlenebilir (üye + rol) seçim menüsü: seçenekleri istemci sunucudan alır. */
    class EntitySelectMenuBuilder {
        constructor(type, data) { this.data = Object.assign({ type }, data || {}); }
        setCustomId(v) { this.data.custom_id = String(v); return this; }
        setPlaceholder(v) { this.data.placeholder = String(v); return this; }
        setMinValues(v) { this.data.min_values = Number(v); return this; }
        setMaxValues(v) { this.data.max_values = Number(v); return this; }
        setDisabled(v) { this.data.disabled = v === undefined ? true : !!v; return this; }
        /** Başta seçili gelenler: [{ id, type: 'user'|'role'|'room' }] (en çok 25). */
        setDefaultValues(list) { this.data.default_values = (list || []).map((x) => ({ id: String(x.id), type: String(x.type) })); return this; }
        addDefaultValues(type, ids) {
            const cur = this.data.default_values || [];
            for (const id of Array.prototype.concat.call([], ids)) cur.push({ id: String(id), type });
            this.data.default_values = cur;
            return this;
        }
        toJSON() { return JSON.parse(JSON.stringify(this.data)); }
    }
    class UserSelectMenuBuilder extends EntitySelectMenuBuilder {
        constructor(data) { super('user_select', data); }
        addDefaultUsers() { return this.addDefaultValues('user', Array.prototype.concat.apply([], arguments)); }
    }
    class RoleSelectMenuBuilder extends EntitySelectMenuBuilder {
        constructor(data) { super('role_select', data); }
        addDefaultRoles() { return this.addDefaultValues('role', Array.prototype.concat.apply([], arguments)); }
    }
    class RoomSelectMenuBuilder extends EntitySelectMenuBuilder {
        constructor(data) { super('room_select', data); }
        addDefaultRooms() { return this.addDefaultValues('room', Array.prototype.concat.apply([], arguments)); }
        /** Listelenecek oda tipleri: 'text', 'voice', 'stage'... */
        setRoomTypes() { this.data.room_types = Array.prototype.concat.apply([], arguments).map(String); return this; }
    }
    class MentionableSelectMenuBuilder extends EntitySelectMenuBuilder {
        constructor(data) { super('mentionable_select', data); }
        addDefaultUsers() { return this.addDefaultValues('user', Array.prototype.concat.apply([], arguments)); }
        addDefaultRoles() { return this.addDefaultValues('role', Array.prototype.concat.apply([], arguments)); }
    }
    class TextInputBuilder {
        constructor(data) { this.data = Object.assign({ type: 'text_input', style: 'short' }, data || {}); }
        setCustomId(v) { this.data.custom_id = String(v); return this; }
        setLabel(v) { this.data.label = String(v); return this; }
        setStyle(v) { this.data.style = String(v); return this; }
        setMinLength(v) { this.data.min_length = Number(v); return this; }
        setMaxLength(v) { this.data.max_length = Number(v); return this; }
        setRequired(v) { this.data.required = v === undefined ? true : !!v; return this; }
        setValue(v) { this.data.value = String(v); return this; }
        setPlaceholder(v) { this.data.placeholder = String(v); return this; }
        toJSON() { return Object.assign({}, this.data); }
    }
    class ActionRowBuilder {
        constructor(data) { this.components = ((data && data.components) || []).slice(); }
        addComponents() { for (const c of Array.prototype.concat.apply([], arguments)) this.components.push(c); return this; }
        setComponents() { this.components = []; return this.addComponents.apply(this, arguments); }
        toJSON() { return { type: 'action_row', components: this.components.map(toPlain) }; }
    }
    class ModalBuilder {
        constructor(data) {
            const d = data || {};
            this.data = { custom_id: d.custom_id || d.customId, title: d.title };
            this.components = (d.components || []).slice();
        }
        setCustomId(v) { this.data.custom_id = String(v); return this; }
        setTitle(v) { this.data.title = String(v); return this; }
        /** Satırlar ya da doğrudan metin alanları (her biri kendi satırına konur). */
        addComponents() { for (const c of Array.prototype.concat.apply([], arguments)) this.components.push(c); return this; }
        setComponents() { this.components = []; return this.addComponents.apply(this, arguments); }
        toJSON() { return { custom_id: this.data.custom_id, title: this.data.title, components: normComponents(this.components) }; }
    }

    // ------------------------------------------------------------------ v1 etkileşimleri (komut, bileşen, modal)
    function flattenOptions(cmd) {
        let opts = (cmd && cmd.options) || [];
        let group = null;
        let sub = null;
        if (opts[0] && opts[0].type === 'subcommand_group') { group = opts[0].name; opts = opts[0].options || []; }
        if (opts[0] && opts[0].type === 'subcommand') { sub = opts[0].name; opts = opts[0].options || []; }
        return { group, sub, opts };
    }

    /** v1 interaction nesnesi → ctx (komut, bileşen ve modal için ortak yanıt yöntemleri). */
    function toV1Ctx(bot, it) {
        const kind = it.type || 'command';
        const st = { acked: false, deferred: false, replied: false, autoTimer: 0 };
        const base = { interaction_id: it.id, token: it.token };
        const send = (op, extra) => request(op, Object.assign({}, extra, base));
        const out = (type) => (r) => ({ type, messageKey: r && r.message ? r.message.id : '', message: r && r.message ? messageFromV1(bot, r.message) : null });
        const quiet = (p) => { p.then(undefined, (e) => H.log('trace', 'interaction yanıtı reddedildi: ' + fmt(e))); return p; };
        const first = (p) => p.then(undefined, (e) => {
            // İlk yanıt sunucuda çalışmadıysa (doğrulama vb.) yeniden denenebilsin.
            if (!(e instanceof VoxApiError) || (e.code !== 'interaction_acknowledged' && e.code !== 'interaction_expired')) {
                st.acked = false; st.replied = false; st.deferred = false;
            }
            throw e;
        });
        const body = (content, opts, create) => {
            const p = toPayload(content, opts);
            return bodyV1(it.room_id, p, create).then((b) => { if (create && p.ephemeral) b.ephemeral = true; return b; });
        };

        const cmd = it.command || null;
        const flat = flattenOptions(cmd);
        const comp0 = it.component || null;
        // Komut seçenekleri ya da varlık menüsü (user/role/room/mentionable_select) seçimleri
        const resolved = (cmd && cmd.resolved) || (comp0 && comp0.resolved) || {};
        const pick = (map, fn) => (comp0 && Array.isArray(comp0.values) && map ? comp0.values.filter((id) => map[id]).map((id) => fn(map[id], id)) : []);
        const options = {};
        const typeOf = {};
        const args = [];
        for (const o of flat.opts) {
            options[o.name] = o.value;
            typeOf[o.name] = o.type;
            const r = o.type === 'user' ? resolved.users : o.type === 'role' ? resolved.roles : o.type === 'room' ? resolved.rooms : null;
            const obj = r && r[o.value];
            if (o.type === 'user' && obj) args.push(obj.username ? '@' + obj.username : String(o.value));
            else if (obj) args.push(obj.name);
            else args.push(String(o.value));
        }
        let focused = null;
        for (const o of flat.opts) if (o.focused) focused = { name: o.name, value: o.value === undefined ? '' : o.value, type: o.type };
        const commandType = cmd ? cmd.type || 'chat' : null;
        const targetId = cmd && cmd.target_id ? cmd.target_id : null;
        const comp = it.component || null;
        const modal = it.modal || null;
        const fields = modal && modal.fields ? Object.assign({}, modal.fields) : {};
        const ctx = {
            isInteraction: true,
            type: kind,
            isCommand: kind === 'command', isComponent: kind === 'component', isModalSubmit: kind === 'modal_submit',
            interaction: { id: it.id, type: kind, commandId: cmd ? cmd.id : null, channelScoped: !!it.channel_id, raw: it },
            command: cmd ? cmd.name : '', commandType,
            subcommand: flat.sub, subcommandGroup: flat.group,
            isAutocomplete: kind === 'autocomplete', focused,
            isUserCommand: commandType === 'user', isMessageCommand: commandType === 'message',
            targetId,
            targetUser: targetId && commandType === 'user' && resolved.users && resolved.users[targetId] ? toUser(legacyUser(resolved.users[targetId])) : null,
            targetMember: targetId && commandType === 'user' && resolved.members && resolved.members[targetId] ? memberFromV1(resolved.members[targetId]) : null,
            targetMessage: targetId && commandType === 'message' && resolved.messages && resolved.messages[targetId] ? messageFromV1(bot, resolved.messages[targetId]) : null,
            args, rawArgs: args.join(' '), options, resolved,
            customId: comp ? comp.custom_id : (modal ? modal.custom_id : null),
            values: comp && Array.isArray(comp.values) ? comp.values.slice() : [],
            /** Varlık menüsünde seçilenler: kullanıcılar (VoxUser), üyeler, roller, odalar. */
            selectedUsers: pick(resolved.users, (u) => toUser(legacyUser(u))),
            selectedMembers: pick(resolved.members, (m) => memberFromV1(m)),
            selectedRoles: pick(resolved.roles, (r) => roleFromV1(r)),
            selectedRooms: pick(resolved.rooms, (r) => roomFromV1(r)),
            component: comp ? { customId: comp.custom_id, type: comp.type, values: comp.values || [], messageKey: comp.message_id } : null,
            messageKey: comp ? comp.message_id : (it.message ? it.message.id : null),
            message: it.message ? messageFromV1(bot, it.message) : null,
            fields,
            user: toUser(legacyUser(it.user)), member: it.member ? memberFromV1(it.member) : null,
            roomKey: it.room_id || '', channelKey: it.channel_id || '', locale: it.locale || 'tr', isThread: cache.roomParent.has(it.room_id),
            get acked() { return st.acked; },
            get deferred() { return st.deferred; },
            get replied() { return st.replied; },
            /** Çözülmüş seçenek: kullanıcı (toUser biçimi), rol, oda ya da değer. */
            get(name) {
                const v = options[name];
                if (v === undefined) return undefined;
                const t = typeOf[name];
                if (t === 'user') return resolved.users && resolved.users[v] ? toUser(legacyUser(resolved.users[v])) : null;
                if (t === 'role') return resolved.roles ? resolved.roles[v] || null : null;
                if (t === 'room') return resolved.rooms ? resolved.rooms[v] || null : null;
                // mentionable: üye (VoxUser) ya da rol; attachment: { id, filename, size, content_type, url }
                if (t === 'mentionable') {
                    if (resolved.users && resolved.users[v]) return toUser(legacyUser(resolved.users[v]));
                    return resolved.roles ? resolved.roles[v] || null : null;
                }
                if (t === 'attachment') return resolved.attachments ? resolved.attachments[v] || null : null;
                return v;
            },
            /** Modal alanı (metin). */
            field(id) { return fields[id] === undefined ? null : fields[id]; },
            /**
             * İlk çağrı yanıttır (opts.ephemeral: yalnız çağıran görür); defer'den sonra "düşünüyor" satırını
             * doldurur; sonrakiler takip yanıtıdır (en çok 5). İçerik: metin ya da { content, embeds, components, files }.
             */
            reply(content, opts) {
                clearTimer(st.autoTimer);
                if (!st.acked) {
                    st.acked = true; st.replied = true;
                    return quiet(first(body(content, opts, true).then((b) => send('interaction.respond', { type: 'reply', data: b, nonce: 'vi' + (++reqSeq) }))).then(out('reply')));
                }
                const fill = st.deferred && !st.replied;
                st.replied = true;
                return quiet(body(content, opts, true).then((b) => send('interaction.followup', b)).then(out(fill ? 'reply' : 'followup')));
            },
            followUp(content, opts) { return ctx.reply(content, opts); },
            /** "Bot düşünüyor…" — 15 dk içinde reply/editReply ile tamamlanır. */
            defer(opts) {
                clearTimer(st.autoTimer);
                if (st.acked) return Promise.resolve(null);
                st.acked = true; st.deferred = true;
                const data = opts && opts.ephemeral ? { ephemeral: true } : {};
                return quiet(first(send('interaction.respond', { type: 'defer', data })).then(() => ({ type: 'defer', messageKey: '' })));
            },
            /** Bileşenin mesajını yerinde düzenler (yalnız verilen alanlar değişir). deferUpdate'ten sonra da olur. */
            update(content, opts) {
                clearTimer(st.autoTimer);
                if (!st.acked) {
                    st.acked = true; st.replied = true;
                    return quiet(first(body(content, opts, false).then((b) => send('interaction.respond', { type: 'update', data: b }))).then(out('update')));
                }
                return quiet(body(content, opts, false).then((b) => send('interaction.edit_reply', b)).then(out('update')));
            },
            /** Düğmenin yükleniyor göstergesini kapatır, mesaj değişmez (sonra update ile düzenlenebilir). */
            deferUpdate() {
                clearTimer(st.autoTimer);
                if (st.acked) return Promise.resolve(null);
                st.acked = true; st.replied = true;
                return quiet(first(send('interaction.respond', { type: 'defer_update' })).then(() => ({ type: 'defer_update', messageKey: '' })));
            },
            /** Form açar (yalnız ilk yanıt olabilir; modal gönderimine ve defer'den sonra olmaz). */
            showModal(m) {
                clearTimer(st.autoTimer);
                if (st.acked) return Promise.reject(apiError('conflict', 'showModal yalnız ilk yanıt olabilir.', { details: { reason: 'acknowledged' } }));
                let data;
                try { data = normModal(m); } catch (e) { return Promise.reject(e); }
                st.acked = true; st.replied = true;
                return quiet(first(send('interaction.respond', { type: 'modal', data })).then(() => ({ type: 'modal', messageKey: '' })));
            },
            /** İlk yanıtı (ya da opts.messageKey'i) düzenler; defer'den sonra yanıtı yazar. */
            editReply(content, opts) {
                if (!st.acked) return ctx.reply(content, opts);
                const fill = st.deferred && !st.replied;
                st.replied = true;
                return quiet(body(content, opts, false).then((b) => {
                    if (opts && opts.messageKey) b.message_id = String(opts.messageKey);
                    return send('interaction.edit_reply', b);
                }).then(out(fill ? 'reply' : 'edit')));
            },
            /**
             * Otomatik tamamlama önerileri (yalnız type 'autocomplete'; 3 sn içinde, en çok 25).
             * choices: [{ name, value }] ya da metinler.
             */
            respond(choices) {
                if (st.acked) return Promise.resolve(null);
                st.acked = true; st.replied = true;
                const list = (choices || []).slice(0, 25).map((c) => (c && typeof c === 'object'
                    ? { name: String(c.name).slice(0, 100), value: c.value === undefined ? String(c.name) : c.value }
                    : { name: String(c).slice(0, 100), value: String(c) }));
                return quiet(send('interaction.respond', { type: 'autocomplete', data: { choices: list } }).then(() => ({ type: 'autocomplete', messageKey: '' })));
            },
            /** Yanıtı siler (messageKey yoksa ilk yanıt). */
            deleteReply(messageKey) {
                return quiet(send('interaction.delete_reply', messageKey ? { message_id: String(messageKey) } : {}).then((r) => !!r.changed));
            },
        };
        Object.defineProperty(ctx, '__it', { value: st, enumerable: false });
        return ctx;
    }

    function matches(m, id) {
        if (typeof m === 'function') return false;
        if (m instanceof RegExp) return m.test(id);
        const s = String(m);
        return id === s || id.indexOf(s + ':') === 0;
    }
    function routeHandlers(bot, list, ctx, where) {
        for (const h of list) {
            if (h.match === null || matches(h.match, ctx.customId || '')) {
                safeCall(where + '(' + (h.match === null ? '*' : String(h.match)) + ')', h.fn, bot, [ctx]);
                return true;
            }
        }
        return false;
    }

    function runV1Interaction(bot, it) {
        const ctx = toV1Ctx(bot, it);
        const st = ctx.__it;
        const vx = bot.__vx;
        if (ctx.type === 'command') { runInteraction(bot, ctx); return; }
        if (ctx.type === 'autocomplete') { runAutocomplete(bot, ctx); return; }
        // Uzun süren işleyici: 3 sn sınırından önce kendiliğinden ertele (mesaj değişmez).
        if (bot.autoDefer !== false) {
            st.autoTimer = addTimer(() => {
                if (st.acked) return;
                if (ctx.type === 'component' || (ctx.type === 'modal_submit' && ctx.messageKey)) ctx.deferUpdate();
                else ctx.defer();
            }, 2000, false, []);
        }
        if (ctx.type === 'component') {
            if (routeHandlers(bot, vx.components, ctx, 'component')) return;
            if (!emit(bot, 'component', [ctx])) H.log('trace', 'Bileşen için işleyici yok: ' + ctx.customId);
            return;
        }
        if (ctx.type === 'modal_submit') {
            if (routeHandlers(bot, vx.modals, ctx, 'modal')) return;
            if (!emit(bot, 'modalSubmit', [ctx])) H.log('trace', 'Form için işleyici yok: ' + ctx.customId);
            return;
        }
        // Bilinmeyen interaction türü: yanıtlanmaz (sunucu kullanıcıya "yanıt vermedi" gösterir).
        clearTimer(st.autoTimer);
        emit(bot, 'interactionUnknown', [ctx]);
    }

    /** Öneri isteği: komut seçeneğindeki autocomplete fonksiyonu, komutun autocomplete'i, autocomplete() kaydı ya da onAutocomplete. */
    function runAutocomplete(bot, ctx) {
        const vx = bot.__vx;
        const def = vx.commands.get(vx.aliases.get(ctx.command) || ctx.command);
        const fname = ctx.focused ? ctx.focused.name : '';
        const findOpt = (opts) => {
            let list = opts || [];
            if (ctx.subcommandGroup) { const g = list.filter((o) => o.name === ctx.subcommandGroup)[0]; list = g ? g.options || [] : []; }
            if (ctx.subcommand) { const sc = list.filter((o) => o.name === ctx.subcommand)[0]; list = sc ? sc.options || [] : []; }
            return list.filter((o) => o.name === fname)[0] || null;
        };
        const opt = def ? findOpt(def.options) : null;
        let fn = opt && typeof opt.autocomplete === 'function' ? opt.autocomplete : def && typeof def.autocomplete === 'function' ? def.autocomplete : null;
        if (!fn) {
            for (const h of vx.autocompletes) if (h.match === null || h.match === ctx.command) { fn = h.fn; break; }
        }
        const done = (r) => { if (Array.isArray(r)) ctx.respond(r); else if (!ctx.acked) ctx.respond([]); };
        if (fn) {
            let r;
            try { r = fn.call(bot, ctx); } catch (e) { H.log('error', 'autocomplete(' + ctx.command + '): ' + fmt(e)); done(null); return; }
            if (r && typeof r.then === 'function') r.then(done, (e) => { H.log('error', 'autocomplete(' + ctx.command + '): ' + fmt(e)); done(null); });
            else done(r);
            return;
        }
        if (!emit(bot, 'autocomplete', [ctx])) done(null);
    }

    function onV1Event(bot, evt) {
        const t = evt.t;
        const d = evt.d || {};
        if (typeof evt.seq === 'number') {
            if (t !== 'ready' && proto.seq && evt.seq !== proto.seq + 1) {
                H.log('warn', 'Bot API v1: olay sırası atladı (' + proto.seq + ' → ' + evt.seq + ').');
            }
            proto.seq = evt.seq;
        }
        emit(bot, 'rawEvent', [t, d, evt]);
        switch (t) {
            case 'ready':
                // Yeniden gelen ready (ör. sunucu oturumu yeniledi): önbellek baştan kurulur.
                if (!proto.ready || proto.ready.sessionId !== d.session_id) applyReady(d);
                return;
            case 'channel.joined': case 'channel.updated': cacheChannel(d.channel); break;
            case 'channel.left': cache.channels.delete(d.channel_id); break;
            case 'thread.created': case 'thread.updated': cacheThread(d.thread); break;
            case 'message.created':
                if (d.message && d.message.channel_id) cache.roomChannel.set(d.message.room_id, d.message.channel_id);
                break;
            case 'interaction.created':
                if (d.interaction) runV1Interaction(bot, d.interaction);
                return;
            default: break;
        }
        const frames = legacy ? legacy.translate(evt) : [];
        for (const f of frames) handleServerEvent(bot, f, true);
        // Yalnız v1'de olan olaylar.
        switch (t) {
            case 'member.updated': if (d.member) emit(bot, 'memberUpdated', [memberFromV1(d.member), { moderatorKey: d.moderator_id || null }]); break;
            case 'voice_state.updated': if (d.voice_state) emit(bot, 'voiceStateUpdate', [voiceStateFromV1(d.voice_state, d.member)]); break;
            case 'thread.created': if (d.thread) emit(bot, 'threadCreate', [threadFromV1(d.thread)]); break;
            case 'thread.updated': if (d.thread) emit(bot, 'threadUpdate', [threadFromV1(d.thread)]); break;
            case 'thread.deleted': emit(bot, 'threadDelete', [{ threadKey: d.thread_id, parentRoomKey: d.parent_id, channelKey: d.channel_id }]); break;
            case 'command.changed': emit(bot, 'commandsChanged', [{ channelKey: d.channel_id || '' }]); break;
            case 'pin.updated': emit(bot, 'pinUpdate', [{ channelKey: d.channel_id || '', roomKey: d.room_id, messageKey: d.message_id, pinned: !!d.pinned }]); break;
            case 'resumed': H.log('trace', 'Bot API v1: oturum sürdürüldü (' + (d.replayed || 0) + ' olay yeniden geldi).'); break;
            case 'channel.updated': if (d.channel) emit(bot, 'channelInfo', [channelFromV1(d.channel)]); break;
            case 'message.deleted_bulk':
                emit(bot, 'messagesDeleted', [{ roomKey: d.room_id, channelKey: d.channel_id || '', messageKeys: (d.message_ids || []).slice() }]);
                break;
            case 'reaction.cleared':
                emit(bot, 'reactionsCleared', [{ roomKey: d.room_id, channelKey: d.channel_id || '', messageKey: d.message_id, emoji: d.emoji || null }]);
                break;
            // polls intent'i: şık başına oy olayı; oyunu değiştirende önce kaldırılan gelir.
            case 'poll.vote_added': case 'poll.vote_removed':
                emit(bot, t === 'poll.vote_added' ? 'pollVote' : 'pollVoteRemove', [{
                    messageKey: d.message_id, roomKey: d.room_id, channelKey: d.channel_id || '', userKey: d.user_id, answerId: Number(d.answer_id),
                }]);
                break;
            case 'poll.ended':
                emit(bot, 'pollEnd', [{ messageKey: d.message_id, roomKey: d.room_id, channelKey: d.channel_id || '', endedBy: d.ended_by || null, poll: toPoll(d.poll) }]);
                break;
            // presence intent'i (ayrıcalıklı): başkalarının durumu
            case 'presence.updated':
                emit(bot, 'presenceUpdate', [{ userKey: d.user_id, status: d.status, activity: d.activity || null }]);
                break;
            // moderation intent'i: AutoMod ve denetim kaydı ("Denetim Kaydını Görüntüle")
            case 'automod.triggered': {
                const a = d.action || {};
                emit(bot, 'automodTrigger', [{
                    channelKey: d.channel_id, roomKey: d.room_id, userKey: d.user_id, rule: d.rule || null, matched: d.matched || '',
                    action: { blocked: !!a.blocked, timeoutSeconds: Number(a.timeout_seconds) || 0, alert: !!a.alert }, kind: d.kind || null, content: d.content || '',
                }]);
                break;
            }
            case 'audit.created': if (d.entry) emit(bot, 'auditLogEntry', [auditFromV1(d.entry), { channelKey: d.channel_id }]); break;
            case 'stage.updated':
                emit(bot, 'stageUpdate', [{ roomKey: d.room_id, channelKey: d.channel_id || '', speakers: d.speakers || [], raisedHands: d.raised_hands || [] }]);
                break;
            default: break;
        }
    }
    function auditFromV1(e) {
        return {
            type: e.type, typeCode: e.type_code, userKey: e.user_id || null, targetUserKey: e.target_user_id || null,
            reason: e.reason || '', data: e.data || {}, createdAt: e.created_at || null, raw: e,
        };
    }

    /** Host'tan gelen her WS karesi. */
    function handleWire(bot, evt) {
        if (!evt || typeof evt !== 'object') return;
        if (evt.operation === 'result') { onResult(bot, evt); return; }
        if (evt.operation === 'event') { onV1Event(bot, evt); return; }
        if (evt.status === 'error' && evt.action === 'hello' && proto.state === 'negotiating') {
            fallbackV0(bot, evt.message || 'hello reddedildi');
            return;
        }
        if (evt.operation === 'user_data' && proto.state === 'negotiating') {
            // v0 karşılama karesi hello'dan önce gelir; protokol belli olunca hazır sayılır. Bekleyen hello şimdi gider.
            proto.userData = evt.data || {};
            emit(bot, 'rawEvent', ['user_data', evt.data, evt]);
            if (proto.pendingHello && !proto.helloTries) flushPendingHello(bot);
            return;
        }
        handleServerEvent(bot, evt, false);
    }

    // ------------------------------------------------------------------ VoxBot
    const LEGACY_STUBS = ['sendMessage', 'playAudio'];

    class VoxBot {
        constructor() {
            this.name = this.name || 'unnamed-bot';
            this.version = this.version || '0.0.0';
            this.description = this.description || '';
            /** "!" gibi bir önek verilirse "!zar 6" de komut sayılır. "/botadi:zar 6" her zaman çalışır. */
            this.prefix = this.prefix || null;
            /** true ise botun kendi mesajları da onMessage'a gelir. */
            this.receiveOwnMessages = false;
            initInternals(this);
        }

        // --- kimlik
        get userKey() { return meta().userKey; }
        get nickname() { return meta().nickname; }
        isSelfMessage(user) {
            const key = user && (user.userKey || user.uid || user.id);
            return !!key && key === meta().userKey;
        }
        isOwner(user) {
            const key = user && (user.userKey || user.id);
            return !!key && meta().owners.indexOf(key) >= 0;
        }

        // --- mesajlaşma
        /**
         * Odaya mesaj gönderir. roomKey bir kullanıcı anahtarıysa özel mesaj (DM) olur. Promise<{messageKey, roomKey}>
         * message: metin ya da { content, embeds, files }; options: { embeds, files }. Embed en çok 10.
         * files (en çok 10, her biri 50 MB): dosya yolu, http(s) adresi, data: adresi, Buffer ya da
         * { name, data|path|url|attachment, contentType }. Önce REST ile yüklenir; kanal odasında
         * "Dosya Ekle" izni gerekir. Bot Manager ve @voxnup/bot (Node) destekler.
         * Yalnız embed'li ya da yalnız dosyalı mesaj da olur.
         * (3. parametre eskiden kullanılmayan channelKey'di; metin verilirse yok sayılır.)
         */
        sendMessage(message, roomKey, options) {
            const p = toPayload(message, options);
            return onProto(() => sendV1(this, p, roomKey, null), () => sendV0(this, p, roomKey, ''));
        }
        sendDirectMessage(userKey, message, options) {
            const p = toPayload(message, options);
            return onProto(() => sendV1(this, p, null, userKey), () => sendV0(this, p, userKey, ''));
        }
        /** message: metin ya da { content, embeds, components } (v1'de yalnız verilen alanlar değişir). */
        editMessage(messageKey, message, roomKey) {
            if (!messageKey) return Promise.reject(new Error('editMessage: messageKey gerekli'));
            const p = toPayload(message);
            return onProto(() => editV1(this, messageKey, p), () => sendV0(this, p, roomKey, messageKey));
        }
        deleteMessage(messageKey) { // sunucu message_id alanına message_key (unique_code) bekler
            if (!messageKey) return false;
            return onProto(() => fire(this, 'message.delete', { message_id: String(messageKey) }),
                () => H.send('msg_delete', JSON.stringify({ message_id: messageKey })));
        }
        startTyping(roomKey) {
            return onProto(() => fire(this, 'typing.start', { room_id: String(roomKey || '') }),
                () => H.send('typing_start', JSON.stringify({ room_id: roomKey })));
        }
        /** v1'de yazıyor göstergesi sunucuda kendiliğinden biter. */
        stopTyping(roomKey) { return onProto(() => true, () => H.send('typing_stop', JSON.stringify({ room_id: roomKey }))); }
        /** Tepki ekler (Bot API v1). emoji: '👍', { name } ya da kanal emojisi { id }. Zaten varsa changed:false. */
        react(messageKey, emoji) {
            return onProto(() => request('reaction.add', { message_id: String(messageKey || ''), emoji: emojiInput(emoji) }), () => v1Only('react'));
        }
        /** Tepkiyi kaldırır; userKey verilirse başkasınınkini (Mesajları Yönet izni). */
        unreact(messageKey, emoji, userKey) {
            const data = { message_id: String(messageKey || ''), emoji: emojiInput(emoji) };
            if (userKey) data.user_id = String(userKey);
            return onProto(() => request('reaction.remove', data), () => v1Only('unreact'));
        }
        /** Tepkileri temizler (Mesajları Yönet): emoji verilirse yalnız o, yoksa hepsi. */
        clearReactions(messageKey, emoji) {
            const data = { message_id: String(messageKey || '') };
            if (emoji) data.emoji = emojiInput(emoji);
            return onProto(() => request('reaction.clear', data), () => v1Only('clearReactions'));
        }
        /** Bir tepkiyi verenler (eskiden yeniye). o: { limit (≤100), all }. Promise<VoxUser[]> */
        getReactionUsers(messageKey, emoji, o) {
            const x = o || {};
            const data = { message_id: String(messageKey || ''), emoji: emojiInput(emoji) };
            if (x.limit !== undefined) data.limit = Number(x.limit);
            const conv = (items) => items.map((u) => toUser(legacyUser(u)));
            return onProto(() => (x.all ? pageAll('reaction.list', data) : request('reaction.list', data).then((r) => r.items || [])).then(conv),
                () => v1Only('getReactionUsers'));
        }
        /**
         * Anketi erken bitirir (Bot API v1): botun kendi anketi ya da Mesajları Yönet. Oylar kalır.
         * Promise<{ changed, poll }> (zaten bittiyse changed:false).
         */
        endPoll(messageKey) {
            return onProto(() => request('poll.end', { message_id: String(messageKey || '') })
                .then((r) => ({ changed: !!r.changed, poll: toPoll(r.poll) })), () => v1Only('endPoll'));
        }
        /** Bir şıkka oy verenler (Bot API v1). o: { limit (≤100), all }. Promise<VoxUser[]> */
        getPollVoters(messageKey, answerId, o) {
            const x = o || {};
            const data = { message_id: String(messageKey || ''), answer_id: Number(answerId) };
            if (x.limit !== undefined) data.limit = Number(x.limit);
            const conv = (items) => items.map((u) => toUser(legacyUser(u)));
            return onProto(() => (x.all ? pageAll('poll.voters', data) : request('poll.voters', data).then((r) => r.items || [])).then(conv),
                () => v1Only('getPollVoters'));
        }
        /**
         * Toplu silme (Mesajları Yönet; 2–100 mesaj). Bulunmayan ya da başka odanın mesajı atlanır.
         * Promise<string[]> silinen mesaj anahtarları.
         */
        deleteMessages(roomKey, messageKeys, reason) {
            const data = withReason({ room_id: String(roomKey || ''), message_ids: (messageKeys || []).map(String) }, reason);
            return onProto(() => request('message.delete_bulk', data).then((r) => r.deleted_ids || []), () => v1Only('deleteMessages'));
        }

        // --- durum
        /** status: 'online' | 'idle' | 'dnd' | 'invisible' ya da v0 sayısı (1..4). */
        setStatus(status) {
            return onProto(() => fire(this, 'presence.set', { status: statusName(status) }),
                () => H.send('usr_activity', JSON.stringify({ status: Number(status) })));
        }
        /** Etkinlik satırı ("oynuyor"). options: { type: 'playing'|'listening'|'watching'|..., iconUrl, elapsed } */
        setPresence(text, options) {
            const o = options || {};
            return onProto(() => {
                const activity = text ? { type: o.type || 'playing', text: String(text).slice(0, 128) } : null;
                if (activity && typeof o.iconUrl === 'string' && /^https:/.test(o.iconUrl)) activity.icon_url = o.iconUrl;
                return fire(this, 'presence.set', { activity });
            }, () => H.send('update_presence', JSON.stringify({
                has_activity: text ? 1 : 0,
                presence_text: String(text || '').slice(0, 128),
                elapsed: o.elapsed,
                icon_url: o.iconUrl,
            })));
        }
        clearPresence() { return this.setPresence(''); }

        // --- sorgular (Promise)
        /** Ses odasındaki aktif kullanıcılar. Oda sunucu belleğinde değilse boş liste döner. */
        getRoomUsers(roomKey, timeoutMs) {
            if (isV1()) {
                return request('voice.state_list', { room_id: String(roomKey || ''), limit: 1000 }).then((r) => (r.items || []).map((v) => toUser({
                    uid: v.user_id, muted: v.self_mute ? 1 : 0, deafed: v.self_deaf ? 1 : 0, muted_on_server: v.server_mute ? 1 : 0, deafened_on_server: v.server_deaf ? 1 : 0,
                })), () => []);
            }
            const p = wait('room_users', (d) => d && d.room_id === roomKey, timeoutMs || 5000, (res) => res([]));
            H.send('get_room_users', JSON.stringify(roomKey));
            return p;
        }
        getOnlineFriends(timeoutMs) {
            if (isV1()) return Promise.resolve([]); // v1'de bot arkadaş listesi yok
            const p = wait('online_friends', null, timeoutMs || 5000, (res) => res([]));
            H.send('get_online_friends', '{}');
            return p;
        }
        /** Kullanıcının bulunduğu ses odası. Hata: 'user_offline' | 'not_in_voice_room' | 'missing_permission' */
        findUserVoiceRoom(userKey, timeoutMs) {
            if (isV1()) {
                const key = String(userKey);
                const chans = Array.from(cache.channels.keys());
                const next = (i) => (i >= chans.length ? Promise.reject(new Error('not_in_voice_room'))
                    : request('voice.state_list', { channel_id: chans[i], limit: 1000 }).then((r) => {
                        const hit = (r.items || []).filter((v) => v.user_id === key)[0];
                        return hit && hit.room_id ? hit.room_id : next(i + 1);
                    }, () => next(i + 1)));
                const pv = next(0).then((roomKey) => { emit(this, 'voiceLocationFound', [roomKey, null]); return roomKey; },
                    (e) => { emit(this, 'voiceLocationFound', ['', e.message]); throw e; });
                pv.then(undefined, () => { });
                return pv;
            }
            const p = wait('user_voice_location', null, timeoutMs || 5000, (res, rej) => rej(new Error('timeout')));
            H.send('find_user_voice_room', JSON.stringify(String(userKey)));
            // v1 botları dönüşü onVoiceLocationFound ile alıyor; Promise'i kullanmayan çağıranda red sessiz kalsın.
            p.then(undefined, () => { });
            return p;
        }

        // --- ses odası
        /** Sessiz katılım (yalnız listede görünür, ses göndermez). Ses için this.voice.join kullanın. */
        joinRoom(roomKey) {
            return onProto(() => fire(this, 'voice.join', { room_id: String(roomKey || ''), self_mute: true, self_deaf: true }),
                () => H.send('join_room', JSON.stringify(roomKey)));
        }
        leaveRoom(roomKey) {
            // Kanal başına oda sunucusunda yalnız o oda (alansız voice.leave botun bütün odalarından çıkarır).
            const d = roomKey && hasFeature('voice.multi_channel') ? { room_id: String(roomKey) } : {};
            return onProto(() => fire(this, 'voice.leave', d), () => H.send('leave_room', JSON.stringify(roomKey)));
        }

        // --- moderasyon (yalnız kanal odaları; yetki sunucuda kontrol edilir)
        moveUser(userKey, targetRoomKey) {
            return onProto(() => fireCh(this, targetRoomKey, 'moveUser', (ch) => fire(this, 'voice.member_move', { channel_id: ch, user_id: String(userKey), room_id: String(targetRoomKey) })),
                () => H.send('move_user', JSON.stringify({ user_id: userKey, room_id: targetRoomKey })));
        }
        deafenUser(roomKey, userKey, on) {
            return onProto(() => fireCh(this, roomKey, 'deafenUser', (ch) => fire(this, 'voice.member_deafen', { channel_id: ch, user_id: String(userKey), deafened: on !== false })),
                () => H.send(on === false ? 'undeafen_user' : 'deafen_user', JSON.stringify({ room_id: roomKey, user_id: userKey })));
        }
        /** Sunucu susturması (Bot API v1). */
        muteUser(roomKey, userKey, on) {
            return onProto(() => fireCh(this, roomKey, 'muteUser', (ch) => fire(this, 'voice.member_mute', { channel_id: ch, user_id: String(userKey), muted: on !== false })),
                () => false);
        }
        kickFromRoom(roomKey, userKey, userJid) {
            return onProto(() => fireCh(this, roomKey, 'kickFromRoom', (ch) => fire(this, 'voice.member_disconnect', { channel_id: ch, user_id: String(userKey) })),
                () => H.send('kick_from_room', JSON.stringify({ room_id: roomKey, user_id: userKey, user_jid: userJid || '' })));
        }
        /** Kullanıcıyı süreli susturur (zaman aşımı). roomKey oda ya da kanal anahtarı. Hata onServerError'a düşer. */
        timeoutUser(roomKey, userKey, seconds, reason) {
            const secs = Math.min(604800, Math.max(60, Math.floor(Number(seconds) || 0))); // sunucu sınırı: 60 sn – 7 gün
            return onProto(() => fireCh(this, roomKey, 'timeoutUser', (ch) => fire(this, 'member.timeout', { channel_id: ch, user_id: String(userKey), seconds: secs, reason: String(reason || '').slice(0, 512) })),
                () => H.send('timeout_user', JSON.stringify({ room_id: roomKey, user_id: userKey, seconds: secs, reason: String(reason || '') })));
        }
        removeTimeout(roomKey, userKey) {
            return onProto(() => fireCh(this, roomKey, 'removeTimeout', (ch) => fire(this, 'member.timeout', { channel_id: ch, user_id: String(userKey), seconds: null })),
                () => H.send('remove_timeout', JSON.stringify({ room_id: roomKey, user_id: userKey })));
        }
        /** Zaman aşımı (Bot API v1, Promise<Member>). seconds null ya da 0: kaldırır. */
        timeoutMember(channelKey, userKey, seconds, reason) {
            const secs = seconds === null || !(Number(seconds) > 0) ? null : Math.min(604800, Math.max(60, Math.floor(Number(seconds))));
            const data = { channel_id: String(channelKey || ''), user_id: String(userKey || ''), seconds: secs };
            if (reason) data.reason = String(reason).slice(0, 512);
            return onProto(() => request('member.timeout', data).then((r) => memberFromV1(r.member)), () => v1Only('timeoutMember'));
        }
        /** Rol verir (Bot API v1; Rolleri Yönet izni, rol botun en üst rolünün altında). Promise<{ changed }> */
        addRole(channelKey, userKey, roleKey, reason) {
            const data = { channel_id: String(channelKey || ''), user_id: String(userKey || ''), role_id: String(roleKey || '') };
            if (reason) data.reason = String(reason).slice(0, 512);
            return onProto(() => request('member.role_add', data), () => v1Only('addRole'));
        }
        removeRole(channelKey, userKey, roleKey, reason) {
            const data = { channel_id: String(channelKey || ''), user_id: String(userKey || ''), role_id: String(roleKey || '') };
            if (reason) data.reason = String(reason).slice(0, 512);
            return onProto(() => request('member.role_remove', data), () => v1Only('removeRole'));
        }
        /** Kanal takma adı (null: kaldırır). Kendisi için Takma Ad Değiştir, başkası için Takma Adları Yönet. Promise<Member> */
        setNickname(channelKey, userKey, nickname, reason) {
            const data = { channel_id: String(channelKey || ''), user_id: String(userKey || ''), nickname: nickname === null || nickname === undefined || nickname === '' ? null : String(nickname) };
            if (reason) data.reason = String(reason).slice(0, 512);
            return onProto(() => request('member.edit', data).then((r) => (r.member ? memberFromV1(r.member) : r)), () => v1Only('setNickname'));
        }
        /** Kanal rolleri (en yüksek önce değil; position alanına bakın). Promise<Role[]> */
        getRoles(channelKey) {
            return onProto(() => request('role.list', { channel_id: String(channelKey || '') }).then((r) => (r.items || []).map(roleFromV1)),
                () => this.getChannel(channelKey).then((c) => c.roles.map((x) => Object.assign({ id: x.roleKey }, x))));
        }
        /** Özel mesaj odası açar (ortak kanal gerekir). Promise<{ roomKey }> */
        createDM(userKey) { return onProto(() => openDm(String(userKey || '')).then((roomKey) => ({ roomKey })), () => v1Only('createDM')); }
        /** Herkese açık kullanıcı bilgisi. Promise<User> */
        getUser(userKey) { return onProto(() => request('user.get', { user_id: String(userKey || '') }).then((r) => toUser(legacyUser(r.user))), () => v1Only('getUser')); }
        /** Botun genel görünen adı (2–32). */
        editProfile(o) {
            return onProto(() => request('self.edit', { nickname: String((o && o.nickname) || '') }).then((r) => toUser(legacyUser(r.user))), () => v1Only('editProfile'));
        }

        // --- kanal yönetimi (Bot API v1; yetki ve hiyerarşi sunucuda, web ile aynı kurallar)
        /**
         * Oda açar. o: { name, type: 'text'|'voice'|'stage', categoryKey, topic, slowModeSeconds, nsfw, userLimit,
         * bitrate, permissionOverwrites: [{ type: 'role'|'member', id, allow: [], deny: [] }], reason }. Promise<Room>
         */
        createRoom(channelKey, o) {
            const data = Object.assign({ channel_id: String(channelKey || '') }, roomFields(o, true));
            return onProto(() => request('room.create', data).then((r) => roomFromV1(r.room, channelKey)), () => v1Only('createRoom'));
        }
        /** Yalnız verilen alanlar değişir; categoryKey: null kategorisizlere taşır. Promise<Room> */
        editRoom(roomKey, o) {
            const data = Object.assign({ room_id: String(roomKey || '') }, roomFields(o, false));
            return onProto(() => request('room.edit', data).then((r) => roomFromV1(r.room)), () => v1Only('editRoom'));
        }
        deleteRoom(roomKey, reason) { return onProto(() => request('room.delete', withReason({ room_id: String(roomKey || '') }, reason)), () => v1Only('deleteRoom')); }
        createCategory(channelKey, name, reason) {
            return onProto(() => request('category.create', withReason({ channel_id: String(channelKey || ''), name: String(name || '') }, reason)).then((r) => categoryFromV1(r.category)), () => v1Only('createCategory'));
        }
        editCategory(categoryKey, name, reason) {
            return onProto(() => request('category.edit', withReason({ category_id: String(categoryKey || ''), name: String(name || '') }, reason)).then((r) => categoryFromV1(r.category)), () => v1Only('editCategory'));
        }
        deleteCategory(categoryKey, reason) { return onProto(() => request('category.delete', withReason({ category_id: String(categoryKey || '') }, reason)), () => v1Only('deleteCategory')); }
        /**
         * İzin kaydı (oda ya da kategori). target: roomKey ya da { roomKey } / { categoryKey }.
         * overwrite: { type: 'role'|'member', id, allow: ['send_messages'], deny: [...] } — kaydı tamamen belirler.
         */
        setPermissionOverwrite(target, overwrite, reason) {
            const ow = overwriteIn(overwrite);
            return onProto(() => request('room.set_overwrite', withReason(Object.assign(targetOf(target), ow), reason)), () => v1Only('setPermissionOverwrite'));
        }
        deletePermissionOverwrite(target, type, id, reason) {
            const data = Object.assign(targetOf(target), { type: String(type), id: String(id) });
            return onProto(() => request('room.delete_overwrite', withReason(data, reason)), () => v1Only('deletePermissionOverwrite'));
        }
        /** Rol açar (en alta). o: { name, color (sayı ya da '#rrggbb'), hoist, mentionable, permissions: [], reason }. Promise<Role> */
        createRole(channelKey, o) {
            const data = Object.assign({ channel_id: String(channelKey || '') }, roleFields(o));
            return onProto(() => request('role.create', data).then((r) => roleFromV1(r.role)), () => v1Only('createRole'));
        }
        editRole(channelKey, roleKey, o) {
            const data = Object.assign({ channel_id: String(channelKey || ''), role_id: String(roleKey || '') }, roleFields(o));
            return onProto(() => request('role.edit', data).then((r) => roleFromV1(r.role)), () => v1Only('editRole'));
        }
        deleteRole(channelKey, roleKey, reason) {
            return onProto(() => request('role.delete', withReason({ channel_id: String(channelKey || ''), role_id: String(roleKey || '') }, reason)), () => v1Only('deleteRole'));
        }
        /** Rol sırası: @everyone hariç tüm roller, üstten alta. Promise<Role[]> */
        reorderRoles(channelKey, roleKeys, reason) {
            const data = withReason({ channel_id: String(channelKey || ''), role_ids: (roleKeys || []).map(String) }, reason);
            return onProto(() => request('role.reorder', data).then((r) => (r.items || []).map(roleFromV1)), () => v1Only('reorderRoles'));
        }
        // --- sabitleme
        pinMessage(roomKey, messageKey) { return onProto(() => request('pin.add', { room_id: String(roomKey || ''), message_id: String(messageKey || '') }), () => v1Only('pinMessage')); }
        unpinMessage(roomKey, messageKey) { return onProto(() => request('pin.remove', { room_id: String(roomKey || ''), message_id: String(messageKey || '') }), () => v1Only('unpinMessage')); }
        /** Promise<{ messageKey, roomKey, pinnedBy, pinnedAt }[]> */
        getPins(roomKey) {
            return onProto(() => pageAll('pin.list', { room_id: String(roomKey || '') }).then((items) => items.map((p) => ({
                messageKey: p.message_id, roomKey: p.room_id, pinnedBy: p.pinned_by_id || null, pinnedAt: p.pinned_at || null, raw: p,
            }))), () => v1Only('getPins'));
        }
        // --- davetler
        /** o: { roomKey, maxAgeSeconds (3600|86400|604800|0), maxUses (0|1|5|10|25|50|100), unique, reason }. Promise<Invite> */
        createInvite(channelKey, o) {
            const x = o || {};
            const data = { channel_id: String(channelKey || '') };
            if (x.roomKey) data.room_id = String(x.roomKey);
            if (x.maxAgeSeconds !== undefined) data.max_age_seconds = Number(x.maxAgeSeconds);
            if (x.maxUses !== undefined) data.max_uses = Number(x.maxUses);
            if (x.unique !== undefined) data.unique = !!x.unique;
            return onProto(() => request('invite.create', withReason(data, x.reason)).then((r) => inviteFromV1(r.invite)), () => v1Only('createInvite'));
        }
        getInvites(channelKey) { return onProto(() => pageAll('invite.list', { channel_id: String(channelKey || '') }).then((items) => items.map(inviteFromV1)), () => v1Only('getInvites')); }
        deleteInvite(channelKey, code, reason) {
            return onProto(() => request('invite.delete', withReason({ channel_id: String(channelKey || ''), code: String(code || '') }, reason)), () => v1Only('deleteInvite'));
        }
        // --- webhook'lar
        /** Promise<Webhook> (url token'lı, yalnız burada döner). */
        createWebhook(roomKey, name, reason) {
            const data = { room_id: String(roomKey || '') };
            if (name) data.name = String(name);
            return onProto(() => request('webhook.create', withReason(data, reason)).then((r) => webhookFromV1(r.webhook)), () => v1Only('createWebhook'));
        }
        /** target: roomKey ya da { channelKey }. */
        getWebhooks(target) {
            const data = target && typeof target === 'object' ? { channel_id: String(target.channelKey || '') } : { room_id: String(target || '') };
            return onProto(() => pageAll('webhook.list', data).then((items) => items.map(webhookFromV1)), () => v1Only('getWebhooks'));
        }
        /** patch: { name, roomKey, reason } */
        editWebhook(webhookKey, patch) {
            const o = patch || {};
            const data = { webhook_id: String(webhookKey || '') };
            if (o.name !== undefined) data.name = String(o.name);
            if (o.roomKey) data.room_id = String(o.roomKey);
            return onProto(() => request('webhook.edit', withReason(data, o.reason)).then((r) => webhookFromV1(r.webhook)), () => v1Only('editWebhook'));
        }
        deleteWebhook(webhookKey, reason) { return onProto(() => request('webhook.delete', withReason({ webhook_id: String(webhookKey || '') }, reason)), () => v1Only('deleteWebhook')); }
        // --- denetim kaydı
        /** o: { type, userKey, limit, cursor }. Promise<{ entries, next }> (yeniden eskiye). */
        getAuditLog(channelKey, o) {
            const x = o || {};
            const data = { channel_id: String(channelKey || '') };
            if (x.type) data.type = String(x.type);
            if (x.userKey) data.user_id = String(x.userKey);
            if (x.limit) data.limit = Number(x.limit);
            if (x.cursor) data.cursor = String(x.cursor);
            return onProto(() => request('audit.list', data).then((r) => ({
                entries: (r.items || []).map(auditFromV1),
                next: r.next_cursor || null,
            })), () => v1Only('getAuditLog'));
        }

        // --- konu başlıkları (thread)
        /** options: { name, messageKey (mesajdan aç), autoArchiveMinutes (60|1440|4320|10080), reason } */
        createThread(roomKey, options) {
            const o = options || {};
            const data = { room_id: String(roomKey || '') };
            if (o.name) data.name = String(o.name);
            if (o.messageKey) data.message_id = String(o.messageKey);
            if (o.autoArchiveMinutes) data.auto_archive_minutes = Number(o.autoArchiveMinutes);
            if (o.reason) data.reason = String(o.reason);
            return onProto(() => request('thread.create', data).then((r) => { cacheThread(r.thread); return threadFromV1(r.thread); }), () => v1Only('createThread'));
        }
        /** patch: { name, locked, archived, autoArchiveMinutes, reason } */
        editThread(threadKey, patch) {
            const o = patch || {};
            const data = { thread_id: String(threadKey || '') };
            for (const k of ['name', 'locked', 'archived', 'reason']) if (o[k] !== undefined) data[k] = o[k];
            if (o.autoArchiveMinutes) data.auto_archive_minutes = Number(o.autoArchiveMinutes);
            return onProto(() => request('thread.edit', data).then((r) => threadFromV1(r.thread)), () => v1Only('editThread'));
        }
        deleteThread(threadKey, reason) {
            const data = { thread_id: String(threadKey || '') };
            if (reason) data.reason = String(reason);
            return onProto(() => request('thread.delete', data), () => v1Only('deleteThread'));
        }
        joinThread(threadKey) { return onProto(() => request('thread.join', { thread_id: String(threadKey || '') }), () => v1Only('joinThread')); }
        leaveThread(threadKey) { return onProto(() => request('thread.leave', { thread_id: String(threadKey || '') }), () => v1Only('leaveThread')); }
        /** Etkin (ya da options.archived) konu başlıkları: roomKey ya da { channelKey }. Promise<Thread[]> */
        getThreads(target, options) {
            const data = target && typeof target === 'object' ? { channel_id: String(target.channelKey || '') } : { room_id: String(target || '') };
            if (options && options.archived) data.archived = true;
            return onProto(() => pageAll('thread.list', data).then((items) => items.map(threadFromV1)), () => v1Only('getThreads'));
        }
        /**
         * Kanaldan atar (yeniden katılabilir). "Üyeleri At" izni ve kişiden yüksek rol gerekir; denetim
         * kaydına yazılır. Promise<{ action, channelKey, userKey }>; yetki yoksa reddeder.
         */
        kickMember(channelKey, userKey, reason) {
            if (isV1()) return modV1('member.kick', 'kick', channelKey, userKey, reason);
            return botRequest('channel_member_kick', { channel_key: String(channelKey || ''), user_id: String(userKey || '') }, toModeration);
        }
        /** Kanaldan yasaklar (üyeyse atılır). "Üyeleri Engelle" izni ve üst rol gerekir. reason en çok 255 karakter. */
        banMember(channelKey, userKey, reason) {
            if (isV1()) return modV1('ban.create', 'ban', channelKey, userKey, reason);
            return botRequest('channel_member_ban', {
                channel_key: String(channelKey || ''), user_id: String(userKey || ''), reason: String(reason || ''),
            }, toModeration);
        }
        /** Yasağı kaldırır ("Üyeleri Engelle" izni). */
        unbanMember(channelKey, userKey, reason) {
            if (isV1()) return modV1('ban.delete', 'unban', channelKey, userKey, reason);
            return botRequest('channel_member_unban', { channel_key: String(channelKey || ''), user_id: String(userKey || '') }, toModeration);
        }
        /** Yasaklı listesi (en yeni önce). "Üyeleri Engelle" izni gerekir. Promise<[{ userKey, nickname, username, reason, moderatorKey, createdAt }]> */
        getBans(channelKey) {
            if (isV1()) {
                return pageAll('ban.list', { channel_id: String(channelKey || ''), limit: 1000 }).then((items) => items.map((b) => ({
                    userKey: b.user ? b.user.id : '', nickname: b.user ? b.user.nickname : '', username: b.user ? b.user.username : '',
                    reason: b.reason || '', moderatorKey: b.moderator_id || '', createdAt: b.created_at || null,
                })));
            }
            return botRequest('channel_bans_get', { channel_key: String(channelKey || '') }, (d) => (d.bans || []).map((b) => ({
                userKey: b.user_id, nickname: b.nickname || '', username: b.username || '', reason: b.reason || '',
                moderatorKey: b.moderator_id || '', createdAt: b.created_at || null,
            })));
        }

        // --- kanallar, üyeler, mesaj geçmişi
        /**
         * Botun üye olduğu kanallar: görebildiği odalar (tür, kategori, sıra, oda izinleri), etkin konu
         * başlıkları, roller, botun rolleri ve izinleri, üye sayısı. Promise<Channel[]>
         */
        getChannels() {
            if (isV1()) return pageAll('channel.list', { limit: 200 }).then((items) => items.map(channelFromV1));
            return botRequest('bot_channels_get', {}, (d) => (d.channels || []).map(toChannel));
        }
        /** Tek kanal (üye değilse reddeder). Promise<Channel> */
        getChannel(channelKey) {
            if (isV1()) return request('channel.get', { channel_id: String(channelKey || '') }).then((r) => channelFromV1(r.channel));
            return botRequest('bot_channels_get', { channel_key: String(channelKey || '') }, (d) => toChannel((d.channels || [])[0] || {}));
        }
        /**
         * Kanal üyeleri, sayfalı (katılma sırasıyla). "Kanal Bilgilerini Görüntüle" izni gerekir.
         * options: { limit (1–1000, varsayılan 100), after (önceki sayfanın next değeri), userKeys (en çok 100) }
         * Promise<{ channelKey, total, members[], next }> — next null ise son sayfa.
         */
        getMembers(channelKey, options) {
            const o = options || {};
            const data = { channel_key: String(channelKey || '') };
            if (o.limit !== undefined) data.limit = Number(o.limit);
            if (o.after) data.after = String(o.after);
            if (Array.isArray(o.userKeys)) data.user_ids = o.userKeys.map(String);
            if (isV1()) {
                const q = { channel_id: data.channel_key };
                if (data.limit !== undefined) q.limit = data.limit;
                if (data.after) q.cursor = data.after;
                if (data.user_ids) q.user_ids = data.user_ids;
                return request('member.list', q).then((r) => {
                    const c = cache.channels.get(q.channel_id);
                    const members = (r.items || []).map((m) => memberFromV1(m, q.channel_id));
                    return { channelKey: q.channel_id, total: c ? c.memberCount : members.length, members, next: r.next_cursor || null };
                });
            }
            return botRequest('channel_members_get', data, (d) => ({
                channelKey: d.channel_key, total: Number(d.total) || 0,
                members: (d.members || []).map((m) => toMember(m, d.channel_key)), next: d.next || null,
            }));
        }
        /** Ad / kullanıcı adı / takma ad başı eşleşen üyeler (Bot API v1). Promise<Member[]> */
        searchMembers(channelKey, query, limit) {
            const data = { channel_id: String(channelKey || ''), query: String(query || '') };
            if (limit !== undefined) data.limit = Number(limit);
            return onProto(() => request('member.search', data).then((r) => (r.items || []).map((m) => memberFromV1(m, data.channel_id))), () => v1Only('searchMembers'));
        }
        /** Kanalın emojileri ('emoji', varsayılan) ya da çıkartmaları ('sticker'). Promise<{ id, name, type, url, animated }[]> */
        getEmojis(channelKey, type) {
            const data = { channel_id: String(channelKey || '') };
            if (type) data.type = String(type);
            return onProto(() => pageAll('emoji.list', data), () => v1Only('getEmojis'));
        }
        /** Tek üye; üye değilse null. */
        getMember(channelKey, userKey) {
            if (isV1()) {
                return request('member.get', { channel_id: String(channelKey || ''), user_id: String(userKey || '') })
                    .then((r) => memberFromV1(r.member, channelKey), (e) => { if (e && e.code === 'not_found') return null; throw e; });
            }
            return this.getMembers(channelKey, { userKeys: [String(userKey || '')] }).then((r) => r.members[0] || null);
        }
        /** Bütün üyeler (sayfaları sırayla çeker; büyük kanallarda dikkat). Promise<Member[]> */
        getAllMembers(channelKey) {
            const all = [];
            const next = (after) => this.getMembers(channelKey, { limit: 1000, after }).then((r) => {
                for (const m of r.members) all.push(m);
                return r.next ? next(r.next) : all;
            });
            return next(undefined);
        }
        /**
         * Oda mesaj geçmişi (en yeniden eskiye), şifresi çözülmüş. Odayı görme ve "Mesaj Geçmişini Oku"
         * izni gerekir (yoksa boş liste, history:false). Konu başlığı (thread) odası da olur.
         * options: { limit (1–100, varsayılan 50), before | after | around: messageKey }
         * Promise<{ roomKey, channelKey, parentRoomKey, messages[], hasMore, history }>
         */
        getMessages(roomKey, options) {
            const o = options || {};
            const data = { room_id: String(roomKey || '') };
            if (o.limit !== undefined) data.limit = Number(o.limit);
            if (o.before) data.before = String(o.before);
            else if (o.after) data.after = String(o.after);
            else if (o.around) data.around = String(o.around);
            if (isV1()) {
                return request('message.list', data).then((r) => ({
                    roomKey: data.room_id, channelKey: chOf(data.room_id) || '', parentRoomKey: cache.roomParent.get(data.room_id) || '',
                    messages: (r.items || []).map((m) => messageFromV1(this, m)), hasMore: !!r.next_cursor, history: true, next: r.next_cursor || null,
                }));
            }
            return botRequest('room_messages_get', data, (d) => ({
                roomKey: d.room_id, channelKey: d.channel_key || '', parentRoomKey: d.parent_room_id || '',
                messages: (d.messages || []).map((m) => toMessage(this, Object.assign({ is_channel: d.channel_key ? 1 : 0 }, m))),
                hasMore: !!d.has_more, history: d.history !== false,
            }));
        }
        /** Tek mesaj (geçmişte yoksa null). */
        getMessage(roomKey, messageKey) {
            if (isV1()) {
                return request('message.get', { message_id: String(messageKey || '') })
                    .then((r) => messageFromV1(this, r.message), (e) => { if (e && e.code === 'not_found') return null; throw e; });
            }
            return this.getMessages(roomKey, { around: messageKey, limit: 1 }).then((r) =>
                r.messages.filter((m) => m.messageKey === messageKey)[0] || null);
        }

        // --- yetkiler
        /** Kullanıcının odadaki yetkileri. Promise<{isOwner, isAdmin, isMember, perms[], rank}>; hata/zaman aşımında reddeder. */
        getMemberPerms(roomKey, userKey, timeoutMs) {
            if (!roomKey || !userKey) return Promise.reject(new Error('getMemberPerms: roomKey ve userKey gerekli'));
            const key = roomKey + '|' + userKey;
            const hit = permsCache.get(key);
            if (hit && hit.until > Date.now()) return Promise.resolve(hit.value);
            if (isV1()) {
                const ch = chOf(roomKey);
                if (!ch) return Promise.resolve({ isOwner: false, isAdmin: false, isMember: false, perms: [], rank: 0, roomKey, channelKey: '' });
                const q = { channel_id: ch, user_id: String(userKey) };
                if (ch !== roomKey) q.room_id = String(roomKey);
                return request('member.permissions', q).then((r) => {
                    const value = {
                        isOwner: !!r.is_owner, isAdmin: !!r.is_admin, isMember: true, perms: r.permissions || [], rank: 0,
                        roomKey: q.room_id || '', channelKey: ch, timedOut: !!r.timed_out,
                    };
                    permsCache.set(key, { value, until: Date.now() + PERMS_TTL_MS });
                    return value;
                });
            }
            // Yanıttaki room_id boş gelebilir; o durumda yalnız user_id ile eşlenir.
            const p = wait('member_perms', (d) => !d || (d.user_id === userKey && (!d.room_id || d.room_id === roomKey)), timeoutMs || 5000);
            if (!H.send('get_member_perms', JSON.stringify({ room_id: roomKey, user_id: userKey }))) {
                settle('member_perms', null, false, new Error('Bağlantı yok'));
            }
            return p.then((value) => {
                permsCache.set(key, { value, until: Date.now() + PERMS_TTL_MS });
                return value;
            });
        }
        /** ctx: komut bağlamı ya da {roomKey, user}. Sahip, yönetici ya da yetkiye sahipse true. Hata/zaman aşımında false. */
        hasPerm(ctx, perm) {
            const userKey = ctx && ctx.user ? (ctx.user.userKey || ctx.user.id) : (ctx && ctx.userKey);
            return this.getMemberPerms(ctx && ctx.roomKey, userKey).then(
                (r) => r.isOwner || r.isAdmin || r.perms.indexOf(perm) >= 0,
                () => false);
        }
        /** Etiket metni: "@username" (sunucu bunu çözer); kullanıcı adı yoksa görünen ad. */
        mention(user) {
            if (!user) return '';
            return user.username ? '@' + user.username : (user.displayName || user.nickname || user.userKey || '');
        }

        // --- kalıcı hafıza (states/<bot>/<dosya>.json)
        getState(key, fileName) {
            const j = H.stateGet(fileName || 'general', String(key));
            return j === null || j === undefined ? null : JSON.parse(j);
        }
        setState(key, value, persistent, fileName) {
            H.stateSet(fileName || 'general', String(key), value === undefined ? null : JSON.stringify(value), persistent === true);
        }
        deleteState(key, fileName) { H.stateSet(fileName || 'general', String(key), null, false); }
        stateKeys(fileName) { return JSON.parse(H.stateKeys(fileName || 'general')); }
        clearStateFile(fileName) { H.stateDelete(fileName || 'general'); }
        saveState() { H.stateSave(); }

        // --- HTTP
        /** Promise<{ok, status, statusText, headers, text, json, error}> — hata durumunda da reddetmez, ok:false döner. */
        fetch(url, options) { return globalThis.fetch(url, options); }

        // --- avatar
        /**
         * Botun avatarını değiştirir. source: bots/ klasöründe bir dosya ('avatar.png', 'img/x.webp'),
         * http(s) adresi, data:image/...;base64,... adresi ya da düz base64 metni.
         * PNG/JPG/WebP/GIF (ilk kare), en çok 5 MB; sunucu ortadan kare kırpıp 512 px yapar.
         * Sınır: 10 dakikada 2 değişiklik. Promise<{ photo }>; hata: Error (.code, .status, .retryAfter).
         */
        setAvatar(source) {
            if (typeof source !== 'string' || !source.trim()) {
                return Promise.reject(new TypeError('setAvatar: dosya yolu, adres ya da base64 metni gerekli'));
            }
            return avatarRequest(source);
        }
        /** Avatarı kaldırır (varsayılan bot avatarı atanır). setAvatar ile aynı sınır. Promise<{ photo }> */
        removeAvatar() { return avatarRequest(''); }

        // --- zamanlayıcılar
        every(ms, fn) { return setInterval(() => fn.call(this), ms); }
        after(ms, fn) { return setTimeout(() => fn.call(this), ms); }
        cancel(timerId) { clearTimer(timerId); }

        // --- komut çatısı
        /**
         * this.command('zar', { description, usage, aliases, cooldown(sn), ownerOnly, perm, minArgs, allow(ctx) }, (ctx) => {...})
         * perm: 'manage_messages' gibi bir oda yetkisi; oda sahibi ve bot sahipleri muaf.
         * ctx: { command, args[], rawArgs, user, roomKey, channelKey, message, reply(text) }
         *
         * Slash komutu: { slash: true } ya da { options: [...] } verilirse komut bağlantı kurulunca
         * Voxnup'a uygulama komutu olarak kaydedilir; kullanıcı "/" menüsünden seçer. Aynı işleyici
         * iki yoldan da çalışır. Slash çağrısında ctx.isInteraction true, ctx.options {ad: değer},
         * ctx.get(ad) çözülmüş kullanıcı/rol/oda, ctx.reply(metin, { ephemeral }), ctx.defer(), ctx.followUp().
         * Seçenek: { name, description, type: string|integer|number|boolean|user|role|room,
         *            required, choices: [{ name, value }], min, max, min_length, max_length }
         */
        command(name, options, handler) {
            initInternals(this);
            if (typeof options === 'function') { handler = options; options = {}; }
            if (typeof handler !== 'function') throw new TypeError('command(): handler fonksiyon olmalı');
            const def = Object.assign({ description: '', usage: '', aliases: [], cooldown: 0, ownerOnly: false, minArgs: 0 }, options, {
                name: String(name).toLowerCase(), handler,
            });
            this.__vx.commands.set(def.name, def);
            for (const a of def.aliases) this.__vx.aliases.set(String(a).toLowerCase(), def.name);
            return this;
        }
        get commands() { initInternals(this); return Array.from(this.__vx.commands.values()).filter((c) => c.type !== 'user' && c.type !== 'message'); }

        // --- slash (uygulama) komutları
        /** Bağlanınca kaydedilecek slash komutları (this.command ile { slash: true } ya da options verilenler). */
        get slashCommands() { initInternals(this); return slashDefs(this); }
        /**
         * Komut listesini elle kaydeder (toplu: listede olmayanlar silinir). channelKey verilirse yalnız o
         * kanalda görünür; bot o kanalın üyesi olmalı. Promise<{ channelKey, changed, commands }>
         */
        registerCommands(defs, channelKey) {
            if (isV1()) {
                return request('command.set', { channel_id: channelKey || null, commands: (defs || []).map(v1Command) })
                    .then((r) => commandsResult(channelKey, r));
            }
            const list = (defs || []).filter((d) => d.type !== 'user' && d.type !== 'message').map(toSlashDef);
            const p = wait('app_commands', (d) => !d || (d.channel_key || '') === (channelKey || ''), 15000);
            const data = { commands: list };
            if (channelKey) data.channel_key = channelKey;
            if (!H.send('app_commands_set', JSON.stringify(data))) {
                settle('app_commands', null, false, new Error('Bağlantı yok'));
            }
            return p;
        }
        /** Kayıtlı komutlar. Promise<{ channelKey, commands }> */
        getRegisteredCommands(channelKey) {
            if (isV1()) return request('command.list', { channel_id: channelKey || null }).then((r) => ({ channelKey: channelKey || '', commands: r.items || [] }));
            const p = wait('app_commands', (d) => !d || (d.channel_key || '') === (channelKey || ''), 15000);
            H.send('app_commands_get', JSON.stringify(channelKey ? { channel_key: channelKey } : {}));
            return p;
        }

        // --- olay dinleyicileri (onXxx metotlarına ek olarak)
        on(event, fn) {
            initInternals(this);
            const list = this.__vx.listeners.get(event) || [];
            list.push(fn);
            this.__vx.listeners.set(event, list);
            return this;
        }
        off(event, fn) {
            initInternals(this);
            const list = this.__vx.listeners.get(event) || [];
            this.__vx.listeners.set(event, list.filter((f) => f !== fn));
            return this;
        }

        // --- bileşenler ve formlar (Bot API v1)
        /**
         * Düğme / seçim menüsü işleyicisi. match: custom_id (tam ya da "önek:" ile başlayanlar), RegExp ya da
         * yalnız fonksiyon (hepsi). ctx: { customId, values, message, user, reply, update, deferUpdate, showModal, ... }
         * Eşleşen işleyici yoksa onComponent(ctx) / on('component') çağrılır.
         */
        component(match, handler) {
            initInternals(this);
            if (typeof match === 'function') { handler = match; match = null; }
            if (typeof handler !== 'function') throw new TypeError('component(): handler fonksiyon olmalı');
            this.__vx.components.push({ match, fn: handler });
            return this;
        }
        /** Form (modal) gönderimi işleyicisi; eşleme component() ile aynı. ctx.fields { alan: metin }, ctx.field(ad). */
        modal(match, handler) {
            initInternals(this);
            if (typeof match === 'function') { handler = match; match = null; }
            if (typeof handler !== 'function') throw new TypeError('modal(): handler fonksiyon olmalı');
            this.__vx.modals.push({ match, fn: handler });
            return this;
        }

        /**
         * Otomatik tamamlama işleyicisi (Bot API v1). command: komut adı (yalnız fonksiyon: hepsi). İşleyici öneri
         * dizisi döndürür (ya da Promise) veya ctx.respond(choices) çağırır. ctx.focused { name, value }, ctx.options.
         * Seçenekte autocomplete: (ctx) => [...] vermek de olur.
         */
        autocomplete(command, handler) {
            initInternals(this);
            if (typeof command === 'function') { handler = command; command = null; }
            if (typeof handler !== 'function') throw new TypeError('autocomplete(): handler fonksiyon olmalı');
            this.__vx.autocompletes.push({ match: command === null ? null : String(command).toLowerCase(), fn: handler });
            return this;
        }
        /**
         * Bağlam menüsü komutu (Bot API v1): kullanıcıya ya da mesaja sağ tık → Uygulamalar. type 'user' | 'message'.
         * ctx.targetId, ctx.targetUser / ctx.targetMember ya da ctx.targetMessage; yanıt yöntemleri slash ile aynı.
         * options: { ephemeral, ownerOnly, allow(ctx), cooldown, requiredPerms, nameLocalizations }
         */
        contextMenu(type, name, options, handler) {
            initInternals(this);
            if (type !== 'user' && type !== 'message') throw new TypeError("contextMenu(): type 'user' ya da 'message' olmalı");
            if (typeof options === 'function') { handler = options; options = {}; }
            if (typeof handler !== 'function') throw new TypeError('contextMenu(): handler fonksiyon olmalı');
            const def = Object.assign({ cooldown: 0, ownerOnly: false }, options, { name: String(name).slice(0, 32), type, handler, aliases: [] });
            this.__vx.commands.set(type + ':' + def.name, def);
            return this;
        }

        // --- protokol
        /**
         * Bağlantının konuştuğu protokol: 1 (Bot API v1) ya da 0 (eski). Bağlanmadan önce 0.
         * (Seçim için this.protocol = 'auto' | 'v0' alanı kullanılır.)
         */
        get apiVersion() { return proto.version; }
        /** { protocol, sessionId, intents, capabilities: { ops, events, features }, limits } (v1 değilse boş). */
        get apiInfo() { return apiInfo(); }
        /** Sunucu bu özelliği ilan etti mi (ready.capabilities.features; ör. 'modals'). */
        hasFeature(name) { return isV1() && hasFeature(String(name)); }
        /**
         * Ham v1 işlemi: bot.request('member.role_add', { channel_id, user_id, role_id }). Promise<data>;
         * hata VoxApiError { code, message, retryAfterMs, details }. Hız sınırında kendiliğinden bekleyip dener.
         */
        request(op, data, options) { return onProto(() => request(op, data, options), () => v1Only("request('" + op + "')")); }

        /**
         * Ses odasına ses gönderme. this.voice.join(roomKey) → this.voice.play(kaynak) …
         * Bot kanal başına bir odada olabilir: this.voice.for(kanalAnahtarı) o kanalın oturumu,
         * this.voice.sessions bütün odalar. Ayrıntı: docs/BOT-GELISTIRME.md "Ses gönderme".
         */
        get voice() { return voiceApi; }

        /** v1 adı: this.voice.play ile aynı. */
        playAudio(source, options) { return voiceApi.play(source, options); }
    }

    // ------------------------------------------------------------------ ses (bot sesi)
    // Host (Bot Manager BotVoiceSession / @voxnup/bot lib/voice) VoxMan'a WebRTC yayıncısı olarak
    // bağlanır ve sesi Opus'a kodlar; burada yalnız komut gönderilir ve "voice" olayları
    // Promise'lere/olaylara çevrilir. Bot kanal başına bir ses odasında bulunabilir (sunucu
    // features 'voice.multi_channel'): this.voice.for(kanal) o kanalın oturumudur; this.voice son
    // katılınan odaya gider (tek odalı botlar eskisi gibi), this.voice.leave() hepsinden çıkar.
    const voiceWait = { join: [], play: [] };
    const voiceCall = (cmd, args) => {
        const r = JSON.parse(H.voice(cmd, args === undefined ? '{}' : JSON.stringify(args)));
        if (!r.ok) throw new Error(r.error || 'Ses komutu başarısız');
        return r;
    };
    let playSeq = 0;
    // pred: yalnız bu bekleyenler; yoksa hepsi.
    const voiceSettleWhere = (kind, ok, value, pred) => {
        const list = voiceWait[kind];
        for (let i = list.length - 1; i >= 0; i--) {
            const w = list[i];
            if (pred && !pred(w)) continue;
            list.splice(i, 1);
            clearTimer(w.timer);
            ok ? w.resolve(value) : w.reject(value);
        }
    };
    // match: yalnız bu anahtarı taşıyan bekleyenler (çalma kimliği / oda); yoksa hepsi.
    const voiceSettle = (kind, ok, value, match) => voiceSettleWhere(kind, ok, value, match === undefined ? null : (w) => w.key === match);
    // scope: katılımda kanal, çalmada oda (aynı oturumun eski bekleyenlerini ayırmak için).
    const voiceWaiter = (kind, key, timeoutMs, message, scope) => new Promise((resolve, reject) => {
        const w = { resolve, reject, timer: 0, key, scope: scope || null };
        w.timer = addTimer(() => {
            const i = voiceWait[kind].indexOf(w);
            if (i >= 0) voiceWait[kind].splice(i, 1);
            reject(new Error(message));
        }, timeoutMs, false, []);
        voiceWait[kind].push(w);
    });
    /** Sunucu kanal başına ses odası destekliyor mu: v1'de features; v0'da bilinmez (host yanıttan anlar). */
    const voiceMulti = () => (isV1() ? hasFeature('voice.multi_channel') : undefined);

    /** Ses oturumu tutamacı. channelKey null: varsayılan (son katılınan oda; leave hepsinden). */
    function voiceHandle(channelKey) {
        const sel = channelKey ? { channelKey } : {};
        const args = (extra) => Object.assign({}, sel, extra || {});
        return {
            /** Ses odasına katılır. Promise<{ roomKey, canSpeak, channelKey }>; yetki yoksa/oda doluysa reddeder. */
            join(roomKey, timeoutMs) {
                const key = String(roomKey || '');
                // v1 bağlantısında VoxMan sinyalleşmesi istek/yanıtla (features 'voice.signalling'); eski sunucu
                // v1'de eski kareleri taşıyorsa ('voice.legacy_signaling') onlarla.
                const sig = !isV1() ? 'v0' : hasFeature('voice.signalling') ? 'v1' : hasFeature('voice.legacy_signaling') ? 'v0' : null;
                if (!sig) {
                    return Promise.reject(apiError('not_supported', "Bu sunucu Bot API v1 bağlantısında VoxMan sesini henüz taşımıyor. Botu protocol: 'v0' ile çalıştırın (new VoxBot({ protocol: 'v0' }) ya da this.protocol = 'v0').", { details: { feature: 'voice.signalling' } }));
                }
                const known = chOf(key);
                if (channelKey && known && known !== channelKey) {
                    return Promise.reject(apiError('validation_failed', key + ' odası ' + channelKey + ' kanalında değil.', { details: { field: 'room_id', reason: 'other_channel' } }));
                }
                const ch = channelKey || known || null;
                const multi = voiceMulti();
                const j = { roomKey: key, signalling: sig };
                if (ch) j.channelKey = ch;
                if (multi !== undefined) j.multi = multi;
                let r;
                try { r = voiceCall('join', j); } catch (e) { return Promise.reject(e); }
                // Aynı kanalın bekleyen katılımı geçersiz (tek oda sunucusunda ya da kanal bilinmiyorsa hepsi).
                voiceSettleWhere('join', false, new Error('Yeni bir voice.join çağrıldı'), (w) => multi === false || (ch ? w.scope === ch : !w.scope));
                if (r.already) {
                    const st = voiceCall('state', { roomKey: key });
                    return Promise.resolve({ roomKey: key, canSpeak: !!st.canSpeak, channelKey: st.channelKey || ch });
                }
                return voiceWaiter('join', key, timeoutMs || 45000, 'Ses odasına bağlanılamadı (zaman aşımı). Sunucu bot sesini desteklemiyor olabilir.', ch);
            },
            /** Odadan çıkar (çalan ses durur). this.voice.leave() botun bütün ses odalarından çıkar. */
            leave() { return voiceCall('leave', args()).ok; },
            /**
             * Çalar: http(s) adresi (internet radyosu dahil) ya da bots/ klasörü altındaki dosya.
             * MP3, Ogg Vorbis, WAV yerleşik; diğer biçimler ffmpeg kuruluysa.
             * options: { volume: 0..2 (1 = olduğu gibi), loop: false }
             * Promise<{ source }>: çalma başlayınca çözülür (bitince onVoiceEnd gelir).
             */
            play(source, options) {
                const o = options || {};
                const id = ++playSeq;
                let room = null;
                try {
                    room = voiceCall('state', args()).roomKey || null;
                    voiceCall('play', args({ id, source: String(source || ''), volume: o.volume === undefined ? undefined : Number(o.volume), loop: !!o.loop }));
                } catch (e) { return Promise.reject(e); }
                // Aynı odada bekleyen eski çalma geçersiz (oda bilinmiyorsa hepsi).
                voiceSettleWhere('play', false, new Error('Yeni bir çalma başladı'), (w) => !room || !w.scope || w.scope === room);
                return voiceWaiter('play', id, o.timeoutMs || 20000, 'Kaynak açılamadı (zaman aşımı).', room);
            },
            stop() { return voiceCall('stop', args()).ok; },
            pause() { return voiceCall('pause', args()).ok; },
            resume() { return voiceCall('resume', args()).ok; },
            /** 0..2 (1 = olduğu gibi). Çalarken de değişir; oda başınadır. */
            setVolume(value) { return voiceCall('volume', args({ value: Number(value) })).volume; },
            /** { roomKey, channelKey, connected, joining, canSpeak, playing, paused, source, volume } */
            get state() {
                const r = voiceCall('state', args());
                delete r.ok;
                return r;
            },
            get connected() { return this.state.connected; },
            get roomKey() { return this.state.roomKey || null; },
            get playing() { return this.state.playing; },
            /** Tutamacın kanalı (this.voice için son katılınan odanın kanalı). */
            get channelKey() { return channelKey || this.state.channelKey || null; },
        };
    }
    const voiceHandles = new Map();
    const voiceApi = voiceHandle(null);
    Object.defineProperties(voiceApi, {
        /** Kanalın ses oturumu: this.voice.for(kanal).join(oda), .play(...), .leave() … (kanal başına bir oda). */
        for: {
            value(channelKey) {
                const k = String(channelKey || '');
                if (!k) return voiceApi;
                let h = voiceHandles.get(k);
                if (!h) { h = voiceHandle(k); voiceHandles.set(k, h); }
                return h;
            },
        },
        /** Botun bulunduğu bütün ses odaları (katılım sırasıyla): [{ roomKey, channelKey, connected, … }] */
        sessions: {
            get() {
                try {
                    const r = voiceCall('list');
                    return Array.isArray(r.sessions) ? r.sessions : [];
                } catch (_) {
                    // Eski host 'list' bilmez: tek oturum
                    try {
                        const st = voiceCall('state');
                        delete st.ok;
                        return st.roomKey ? [st] : [];
                    } catch (e) { return []; }
                }
            },
        },
    });

    function handleVoiceEvent(bot, e) {
        const ch = e.channelKey || null;
        switch (e.type) {
            case 'ready':
                voiceSettle('join', true, { roomKey: e.roomKey, canSpeak: !!e.canSpeak, channelKey: ch }, e.roomKey);
                emit(bot, 'voiceReady', [{ roomKey: e.roomKey, canSpeak: !!e.canSpeak, channelKey: ch }]);
                break;
            case 'failed': {
                const err = new Error(e.error || 'Ses odasına katılınamadı');
                err.reason = e.reason; err.roomKey = e.roomKey; err.channelKey = ch;
                voiceSettle('join', false, err, e.roomKey);
                emit(bot, 'voiceFailed', [{ roomKey: e.roomKey, reason: e.reason, error: e.error || '', channelKey: ch }]);
                break;
            }
            case 'start':
                voiceSettle('play', true, { source: e.source }, e.id);
                emit(bot, 'voiceStart', [{ source: e.source, roomKey: e.roomKey, channelKey: ch }]);
                break;
            case 'end': {
                voiceSettle('play', false, e.reason === 'error' ? new Error(e.error || 'Çalınamadı') : new Error('Çalma başlamadan durduruldu'), e.id);
                emit(bot, 'voiceEnd', [{ source: e.source, roomKey: e.roomKey, reason: e.reason, error: e.error || null, channelKey: ch }]);
                break;
            }
            case 'left':
                voiceSettleWhere('play', false, new Error('Ses odasından çıkıldı'), (w) => !w.scope || !e.roomKey || w.scope === e.roomKey);
                emit(bot, 'voiceLeave', [{ roomKey: e.roomKey, reason: e.reason, channelKey: ch }]);
                break;
            case 'speak':
                emit(bot, 'voiceSpeakChanged', [{ roomKey: e.roomKey, canSpeak: !!e.canSpeak, channelKey: ch }]);
                break;
        }
    }

    function initInternals(bot) {
        if (bot.__vx) return;
        Object.defineProperty(bot, '__vx', {
            value: { commands: new Map(), aliases: new Map(), cooldowns: new Map(), listeners: new Map(), components: [], modals: [], autocompletes: [], ready: false },
            enumerable: false,
        });
    }

    // ------------------------------------------------------------------ slash komutları
    function toSlashDef(c) {
        const out = {
            name: String(c.name).toLowerCase(),
            description: String(c.description || c.name).slice(0, 100),
            options: Array.isArray(c.options) ? c.options : [],
        };
        const perm = c.requiredPerm || c.required_perm || c.perm;
        if (perm) out.required_perm = perm;
        return out;
    }

    function slashDefs(bot) {
        return Array.from(bot.__vx.commands.values())
            .filter((c) => c.slash || Array.isArray(c.options))
            .map(toSlashDef);
    }

    /** Bağlantı (yeniden) kurulunca slash komutlarını kaydet. Komut yoksa dokunma. */
    function syncSlash(bot) {
        if (bot.slashSync === false) return;
        // Ham tanımlar: registerCommands protokole göre çevirir (v1'de alt komut, yerelleştirme...).
        const defs = Array.from(bot.__vx.commands.values()).filter((c) => c.slash || Array.isArray(c.options) || c.type === 'user' || c.type === 'message');
        if (!defs.length && bot.slashSync !== true) return;
        bot.registerCommands(defs).then((r) => {
            if (r.changed) H.log('info', 'Slash komutları kaydedildi: ' + r.commands.map((c) => '/' + c.name).join(' '));
            emit(bot, 'commandsRegistered', [r]);
        }, (e) => H.log('error', 'Slash komutları kaydedilemedi: ' + e.message));
    }

    // content: metin ya da { content, embeds, ephemeral }; defer'de null.
    function respond(it, type, content, opts) {
        const body = toPayload(content, opts);
        const data = { interaction_id: it.id, token: it.token, type };
        if (content !== undefined && content !== null) data.content = body.text;
        if (body.embeds.length) data.embeds = body.embeds;
        if (body.ephemeral) data.ephemeral = true;
        const p = wait('interaction', (d) => d && d.interaction_id === it.id, 15000);
        if (!H.send('interaction_respond', JSON.stringify(data))) {
            settle('interaction', { interaction_id: it.id }, false, new Error('Bağlantı yok ya da mesaj sırası dolu'));
        }
        p.then(undefined, (e) => H.log('trace', 'interaction yanıtı reddedildi: ' + fmt(e)));
        return p;
    }

    function toInteractionCtx(bot, d) {
        const resolved = d.resolved || {};
        const options = {};
        const typeOf = {};
        const it = { id: d.interaction_id, token: d.token, acked: false, deferred: false, replied: false, autoTimer: 0 };
        const args = [];
        for (const o of d.options || []) {
            options[o.name] = o.value;
            typeOf[o.name] = o.type;
            const r = o.type === 'user' ? resolved.users : o.type === 'role' ? resolved.roles : o.type === 'room' ? resolved.rooms : null;
            const obj = r && r[o.value];
            if (o.type === 'user' && obj) args.push(obj.username ? '@' + obj.username : String(o.value));
            else if (obj) args.push(obj.name);
            else args.push(String(o.value));
        }
        const ctx = {
            isInteraction: true, type: 'command', isCommand: true, isComponent: false, isModalSubmit: false,
            subcommand: null, subcommandGroup: null, customId: null, values: [], fields: {}, field() { return null; },
            interaction: { id: d.interaction_id, commandId: d.command && d.command.id, channelScoped: !!(d.command && d.command.channel_key), raw: d },
            command: d.command ? d.command.name : '',
            args, rawArgs: args.join(' '), options, resolved,
            user: toUser(d.user), roomKey: d.room_id || '', channelKey: d.channel_key || '', isThread: !!d.is_thread,
            message: null,
            /** Çözülmüş seçenek: kullanıcı (toUser biçimi), rol {id,name,color}, oda {id,name,type} ya da değer. */
            get(name) {
                const v = options[name];
                if (v === undefined) return undefined;
                const t = typeOf[name];
                if (t === 'user') return resolved.users && resolved.users[v] ? toUser(resolved.users[v]) : null;
                if (t === 'role') return resolved.roles ? resolved.roles[v] || null : null;
                if (t === 'room') return resolved.rooms ? resolved.rooms[v] || null : null;
                return v;
            },
            /** İlk çağrı yanıttır; sonrakiler takip yanıtı. opts.ephemeral: yalnız çağıran görür. */
            reply(text, opts) {
                clearTimer(it.autoTimer);
                const type = it.replied ? 'followup' : 'reply';
                it.acked = true; it.replied = true;
                return respond(it, type, text, opts);
            },
            followUp(text, opts) { return ctx.reply(text, opts); },
            editReply(text, opts) { return ctx.reply(text, opts); },
            update() { return v1Only('update'); },
            deferUpdate() { return v1Only('deferUpdate'); },
            showModal() { return v1Only('showModal'); },
            deleteReply() { return v1Only('deleteReply'); },
            /** "Bot düşünüyor…" — 15 dk içinde reply ile tamamlanmalı. Yanıtın görünürlüğü buradan gelir. */
            defer(opts) {
                clearTimer(it.autoTimer);
                if (it.acked) return Promise.resolve(null);
                it.acked = true; it.deferred = true;
                return respond(it, 'defer', null, opts);
            },
        };
        Object.defineProperty(ctx, '__it', { value: it, enumerable: false });
        return ctx;
    }

    function runInteraction(bot, ctx) {
        const it = ctx.__it;
        const vx = bot.__vx;
        const menu = ctx.commandType === 'user' || ctx.commandType === 'message';
        const name = menu ? ctx.commandType + ':' + ctx.command : vx.aliases.get(ctx.command) || ctx.command;
        const def = vx.commands.get(name);
        const deny = (t) => ctx.reply(t, { ephemeral: true });

        // Uzun süren işleyici: sunucunun 3 sn sınırından önce kendiliğinden ertele.
        if (bot.autoDefer !== false) {
            it.autoTimer = addTimer(() => {
                if (!it.acked) ctx.defer({ ephemeral: !!(def && def.ephemeral) });
            }, 2000, false, []);
        }

        if (!def) {
            if (emit(bot, 'interaction', [ctx])) return;
            return deny('❓ Bu komut artık yok: /' + ctx.command);
        }
        if (def.ownerOnly && !bot.isOwner(ctx.user)) return deny('⛔ Bu komutu yalnız bot sahipleri kullanabilir.');
        if (typeof def.allow === 'function' && !safeCall('allow(' + name + ')', def.allow, bot, [ctx])) {
            return deny('⛔ Bu komutu kullanma yetkin yok.');
        }
        if (def.cooldown > 0) {
            const key = def.name + '|' + (ctx.user && ctx.user.userKey);
            const until = vx.cooldowns.get(key) || 0;
            const now = Date.now();
            if (until > now) return deny('⏳ Biraz bekle: ' + Math.ceil((until - now) / 1000) + ' sn.');
            vx.cooldowns.set(key, now + def.cooldown * 1000);
        }
        // def.ephemeral: işleyicinin ctx.reply(metin) çağrıları varsayılan olarak yalnız çağırana.
        if (def.ephemeral) {
            const plainReply = ctx.reply;
            ctx.reply = (t, o) => plainReply(t, Object.assign({ ephemeral: true }, o || {}));
        }
        return safeCall('command(' + name + ')', def.handler, bot, [ctx]);
    }

    /** v0 gönderimi: bileşen gibi v1 özellikleri açık hatayla reddedilir. */
    function sendV0(bot, p, roomKey, messageKey) {
        if (p.components && p.components.length) return v1Only('Düğmeler ve menüler (components)');
        if (p.poll) return v1Only('Anket (poll)');
        return sendRaw(bot, p.text, roomKey, messageKey, p.embeds, p.files);
    }

    function sendRaw(bot, text, roomKey, messageKey, embeds, files) {
        if (!roomKey) return Promise.reject(new Error('sendMessage: roomKey gerekli'));
        if (files && files.length) {
            if (files.length > 10) return Promise.reject(new Error('sendMessage: en çok 10 dosya eklenebilir'));
            // Önce yükle; sunucunun döndürdüğü kayıtlar msg_send'e data.files olarak gider.
            const up = uploadFiles(roomKey, files).then((uploaded) => sendRaw(bot, text, roomKey, messageKey, embeds, null, uploaded));
            up.then(undefined, (e) => H.log('trace', 'sendMessage reddedildi: ' + fmt(e)));
            return up;
        }
        const uploaded = arguments[6];
        if (!text && !(embeds && embeds.length) && !(uploaded && uploaded.length)) return Promise.reject(new Error('sendMessage: boş mesaj gönderilemez'));
        const tempId = 'vx' + (++reqSeq) + '_' + Date.now();
        const p = wait('msg_send', (d) => !d || !d.temp_id || d.temp_id === tempId, 15000, (res) => res(null));
        const payload = {
            room_id: roomKey,
            message: text,
            message_key: messageKey || '',
            data: { temp_id: tempId },
        };
        if (uploaded && uploaded.length) payload.data.files = uploaded;
        // Embed'ler: en çok 10; kanal odasında "Bağlantı Yerleştir" izni gerekir (sunucu temizler).
        if (embeds && embeds.length) payload.embeds = embeds;
        const queued = H.send('msg_send', JSON.stringify(payload));
        if (!queued) {
            settle('msg_send', { temp_id: tempId }, false, new Error('Bağlantı yok ya da mesaj sırası dolu'));
        }
        // Çağıran Promise'i kullanmıyorsa reddi sessizce logla.
        p.then(undefined, (e) => H.log('trace', 'sendMessage reddedildi: ' + fmt(e)));
        return p;
    }

    globalThis.VoxBot = VoxBot;
    globalThis.VoxApiError = VoxApiError;
    globalThis.ButtonBuilder = ButtonBuilder;
    globalThis.ActionRowBuilder = ActionRowBuilder;
    globalThis.StringSelectMenuBuilder = StringSelectMenuBuilder;
    globalThis.TextInputBuilder = TextInputBuilder;
    globalThis.UserSelectMenuBuilder = UserSelectMenuBuilder;
    globalThis.RoleSelectMenuBuilder = RoleSelectMenuBuilder;
    globalThis.RoomSelectMenuBuilder = RoomSelectMenuBuilder;
    globalThis.MentionableSelectMenuBuilder = MentionableSelectMenuBuilder;
    globalThis.ModalBuilder = ModalBuilder;
    globalThis.PollBuilder = PollBuilder;
    globalThis.ButtonStyle = ButtonStyle;
    globalThis.TextInputStyle = TextInputStyle;
    globalThis.ComponentType = ComponentType;
    // Host'lar (Node: discord uyum katmanı, ses) için iç giriş: v1 isteği ve v1 → eski kare çevirici.
    globalThis.__voxnup_v1 = {
        request: (op, data, o) => request(op, data, o),
        protocol: () => proto.version,
        info: () => apiInfo(),
        createLegacy: (selfKey) => createLegacy(selfKey),
        normComponents: (c) => normComponents(c),
        normModal: (m) => normModal(m),
        normPoll: (x) => normPoll(x),
        toPoll: (p, r) => toPoll(p, r),
    };
    // v1'deki soyut taban sınıfın adı (Files/voxnup.bots.js) ile de erişilebilsin.
    globalThis.voxnup = { bots: VoxBot, VoxBot };

    function avatarRequest(source) {
        const p = new Promise((resolve, reject) => {
            const id = ++reqSeq;
            avatarPending.set(id, { resolve, reject });
            H.setAvatar(id, source);
        });
        // Hata ayrıca log'a düşer (Bot Manager da yazar); Promise'i kullanmayan çağıran için.
        p.then(undefined, (e) => H.log('trace', 'setAvatar reddedildi: ' + (e && e.message)));
        return p;
    }

    globalThis.fetch = function (url, options) {
        return new Promise((resolve) => {
            const id = ++reqSeq;
            fetchPending.set(id, resolve);
            H.fetch(id, String(url), options ? JSON.stringify(options) : '{}');
        });
    };

    // CommonJS benzeri: module.exports = class/örnek desteklensin.
    globalThis.module = { exports: {} };
    globalThis.exports = globalThis.module.exports;

    // ------------------------------------------------------------------ olay dağıtımı
    function emit(bot, event, args) {
        const method = 'on' + event.charAt(0).toUpperCase() + event.slice(1);
        let handled = false;
        if (typeof bot[method] === 'function' && bot[method] !== VoxBot.prototype[method]) {
            safeCall(method, bot[method], bot, args);
            handled = true;
        }
        const list = bot.__vx && bot.__vx.listeners.get(event);
        if (list) for (const fn of list) { safeCall('on(' + event + ')', fn, bot, args); handled = true; }
        return handled;
    }

    function parseCommand(bot, text) {
        const m = meta();
        if (text.charAt(0) === '/') {
            const colon = text.indexOf(':');
            if (colon > 1) {
                const target = text.slice(1, colon).toLowerCase();
                const names = [m.botName, bot.name, m.nickname, m.username]
                    .filter(Boolean).map((s) => String(s).toLowerCase());
                if (names.indexOf(target) < 0) return null; // başka bir bota yazılmış
                return splitCommand(text.slice(colon + 1));
            }
        }
        if (bot.prefix && text.indexOf(bot.prefix) === 0) return splitCommand(text.slice(bot.prefix.length));
        return null;
    }

    function splitCommand(rest) {
        rest = rest.replace(/^\s+/, '');
        const sp = rest.search(/\s/);
        const command = (sp < 0 ? rest : rest.slice(0, sp)).toLowerCase();
        const rawArgs = sp < 0 ? '' : rest.slice(sp + 1).trim();
        // "tırnaklı argümanlar" tek argüman sayılır
        const args = [];
        const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
        let mm;
        while ((mm = re.exec(rawArgs)) !== null) args.push(mm[1] !== undefined ? mm[1] : (mm[2] !== undefined ? mm[2] : mm[3]));
        return command ? { command, rawArgs, args } : null;
    }

    function runCommand(bot, parsed, msg) {
        const vx = bot.__vx;
        const name = vx.aliases.get(parsed.command) || parsed.command;
        const found = vx.commands.get(name);
        const def = found && (found.type === 'user' || found.type === 'message') ? null : found; // bağlam menüsü yazıyla çağrılmaz
        const ctx = {
            command: parsed.command, args: parsed.args, rawArgs: parsed.rawArgs,
            user: msg.user, roomKey: msg.roomKey, channelKey: msg.channelKey, message: msg,
            reply: (t, o) => bot.sendMessage(t, msg.roomKey, o),
        };

        if (def) {
            if (def.ownerOnly && !bot.isOwner(msg.user)) return ctx.reply('⛔ Bu komutu yalnız bot sahipleri kullanabilir.');
            if (typeof def.allow === 'function' && !safeCall('allow(' + name + ')', def.allow, bot, [ctx])) {
                return ctx.reply('⛔ Bu komutu kullanma yetkin yok.');
            }
            if (def.perm && !bot.isOwner(msg.user)) {
                return bot.hasPerm(ctx, def.perm).then((ok) => ok
                    ? finishCommand(bot, def, name, parsed, msg, ctx)
                    : ctx.reply('⛔ Bu komutu kullanma yetkin yok.'));
            }
            return finishCommand(bot, def, name, parsed, msg, ctx);
        }
        return runFallback(bot, name, parsed, msg, ctx);
    }

    function finishCommand(bot, def, name, parsed, msg, ctx) {
        const vx = bot.__vx;
        if (parsed.args.length < def.minArgs) {
            return ctx.reply('Kullanım: ' + (def.usage || ('/' + meta().botName + ':' + def.name)));
        }
        if (def.cooldown > 0) {
            const key = def.name + '|' + msg.user.userKey;
            const until = vx.cooldowns.get(key) || 0;
            const now = Date.now();
            if (until > now) return ctx.reply('⏳ Biraz bekle: ' + Math.ceil((until - now) / 1000) + ' sn.');
            vx.cooldowns.set(key, now + def.cooldown * 1000);
        }
        return safeCall('command(' + name + ')', def.handler, bot, [ctx]);
    }

    function runFallback(bot, name, parsed, msg, ctx) {
        const vx = bot.__vx;
        if ((name === 'yardim' || name === 'help') && vx.commands.size > 0) {
            const prefix = bot.prefix || ('/' + meta().botName + ':');
            const lines = Array.from(vx.commands.values())
                .filter((c) => !c.hidden)
                .map((c) => '• ' + prefix + c.name + (c.usage ? ' ' + c.usage : '') + (c.description ? ' — ' + c.description : ''));
            return ctx.reply('🤖 ' + (bot.name || meta().botName) + ' komutları:\n' + lines.join('\n'));
        }

        // v1 imzası: onCommand(command, args(string), roomKey, channelKey, user)
        if (emit(bot, 'command', [parsed.command, parsed.rawArgs, msg.roomKey, msg.channelKey, msg.user, ctx])) return;
        if (vx.commands.size > 0) ctx.reply('❓ Bilinmeyen komut: ' + parsed.command + '. Komutlar için ' + (bot.prefix || ('/' + meta().botName + ':')) + 'yardim');
    }

    function handleServerEvent(bot, evt, synthetic) {
        // Hata zarfı: {status:'error', action, message} (operation yok)
        if (evt.status === 'error') {
            const err = new Error(evt.message || 'Sunucu isteği reddetti');
            err.action = evt.action;
            if (evt.action === 'msg_send') settle('msg_send', null, false, err);
            if (evt.action === 'get_member_perms') settle('member_perms', null, false, err);
            if (evt.action === 'app_commands_set' || evt.action === 'app_commands_get') settle('app_commands', null, false, err);
            botRequestFailed(evt.action, err);
            emit(bot, 'serverError', [{ action: evt.action || '', message: evt.message || '' }]);
            return;
        }

        const op = evt.operation;
        const d = evt.data;
        if (!op) return;
        if (!synthetic) emit(bot, 'rawEvent', [op, d, evt]);
        if (BOT_RESULT_OPS.indexOf(op) >= 0) { botResult(d); return; }

        switch (op) {
            case 'user_data':
                // v1 bağlantısında hazır olmak hello sonucuyla olur (onHelloResult).
                if (proto.state !== 'v1') connectionReady(bot, toUser(d));
                break;

            case 'app_commands':
                if (d) settle('app_commands', d, true, {
                    channelKey: d.channel_key || '', changed: !!d.changed,
                    added: d.added || 0, removed: d.removed || 0, updated: d.updated || 0,
                    commands: Array.isArray(d.commands) ? d.commands : [],
                });
                break;
            case 'interaction_create':
                if (d) runInteraction(bot, toInteractionCtx(bot, d));
                break;
            case 'interaction_result':
                if (d) {
                    if (d.ok) settle('interaction', d, true, { type: d.type, messageKey: d.message_key || '' });
                    else settle('interaction', d, false, new Error(d.message || 'Yanıt reddedildi'));
                }
                break;

            case 'new_message': {
                if (!d) break;
                const msg = toMessage(bot, d);
                if (msg.isSelf) {
                    if (d.temp_id) settle('msg_send', d, true, { messageKey: msg.messageKey, roomKey: msg.roomKey });
                    if (!bot.receiveOwnMessages) break;
                }
                const parsed = msg.isSelf ? null : parseCommand(bot, msg.text);
                if (parsed) runCommand(bot, parsed, msg);
                // v1 imzası: onMessage(message, user, roomKey, channelKey) — 5. parametre zengin mesaj nesnesi
                else emit(bot, 'message', [msg.text, msg.user, msg.roomKey, msg.channelKey, msg]);
                break;
            }
            case 'message_edited':
                if (d) emit(bot, 'messageEdited', [toMessage(bot, d)]);
                break;
            case 'delete_message':
                if (d) emit(bot, 'messageDeleted', [{ messageId: d.message_id, roomKey: d.room_id, senderDbId: d.sender_id }]);
                break;
            case 'msg_send_failed':
                if (d) {
                    const e = new Error('Mesaj reddedildi: ' + d.reason + (d.wait_seconds ? ' (' + d.wait_seconds + ' sn)' : ''));
                    e.reason = d.reason; e.waitSeconds = d.wait_seconds;
                    settle('msg_send', null, false, e);
                    emit(bot, 'sendFailed', [{ roomKey: d.room_id, reason: d.reason, waitSeconds: d.wait_seconds }]);
                }
                break;
            case 'typing_start':
                if (d && d.user_id !== meta().userKey) emit(bot, 'typing', [{ roomKey: d.room_id, userKey: d.user_id, nickname: d.nickname }]);
                break;

            case 'room_users':
                if (d) settle('room_users', d, true, (d.users || []).map(toUser));
                break;
            case 'member_perms':
                if (d) settle('member_perms', d, true, {
                    isOwner: flag(d.is_owner), isAdmin: flag(d.is_admin), isMember: flag(d.is_member),
                    perms: Array.isArray(d.perms) ? d.perms : [], rank: Number(d.rank) || 0,
                    roomKey: d.room_id || '', channelKey: d.channel_key || '',
                });
                break;
            case 'member_timed_out':
                if (d) emit(bot, 'memberTimedOut', [{
                    channelKey: d.channel_key, userKey: d.user_id, moderatorKey: d.moderator_id,
                    seconds: d.seconds, expiresAt: d.expires_at, reason: d.reason || '',
                }]);
                break;
            case 'member_timeout_removed':
                if (d) emit(bot, 'memberTimeoutRemoved', [{ channelKey: d.channel_key, userKey: d.user_id, moderatorKey: d.moderator_id }]);
                break;
            case 'online_friends':
                settle('online_friends', d, true, (Array.isArray(d) ? d : (d && d.users) || []).map(toUser));
                break;
            case 'user_voice_location': {
                const roomKey = d && d.room_id ? d.room_id : '';
                const error = evt.error || (d && d.error) || (roomKey ? '' : 'not_found');
                if (error) settle('user_voice_location', null, false, new Error(error));
                else settle('user_voice_location', null, true, roomKey);
                emit(bot, 'voiceLocationFound', [roomKey, error || null]); // v1 imzası
                break;
            }

            case 'user_joined_to_room':
                if (d) emit(bot, 'voiceRoomJoin', [d.room_id, '', toUser(d.user)]);
                break;
            case 'user_leaved_to_room':
                if (d) emit(bot, 'voiceRoomLeave', [d.room_id, '', toUser(d.user)]);
                break;
            case 'join_voice_room':
                if (d) emit(bot, 'joinedVoiceRoom', [{ roomKey: d.room_key, roomName: d.room_name, channelName: d.channel_name, raw: d }]);
                break;
            case 'join_room_failed':
                emit(bot, 'joinRoomFailed', [d]);
                break;
            case 'voice_moved':
                if (d) emit(bot, 'moved', [{ roomKey: d.room_id, roomName: d.room_name, channelKey: d.channel_key, by: d.by }]);
                break;
            case 'kicked_from_janus':
                emit(bot, 'kicked', [d || {}]);
                break;

            case 'channel_member_joined':
                if (d) {
                    emit(bot, 'channelJoin', [d.channel_key, '', toUser(d.user || d.user_id)]); // v1 imzası
                    emit(bot, 'memberJoined', [{
                        channelKey: d.channel_key || '', userKey: d.user_id || '', user: toUser(d.user || d.user_id),
                        joinedAt: d.joined_at || null, channelNickname: d.channel_nickname || null,
                        roles: Array.isArray(d.roles) ? d.roles : [],
                    }]);
                }
                break;
            case 'channel_member_left':
                // Ayrılma, atılma, yasaklanma (kind yalnız denetim kaydını görebilene gelir). Bot kendisi
                // çıkarılırsa da gelir (userKey === bot.userKey).
                if (d) {
                    const left = toMemberLeft(d);
                    emit(bot, 'memberLeft', [left]);
                    if (left.userKey && left.userKey === meta().userKey) emit(bot, 'removedFromChannel', [left]);
                }
                break;
            case 'message_reaction':
                if (d) {
                    const r = {
                        roomKey: d.room_id || '', channelKey: d.channel_key || '', messageKey: d.message_id || '',
                        userKey: d.user_id || '', user: toUser(d.user || d.user_id),
                        emoji: d.emoji || '', emojiKey: d.emoji_key || '', custom: d.custom || null, added: !!d.added,
                    };
                    emit(bot, r.added ? 'reactionAdd' : 'reactionRemove', [r]);
                }
                break;
            case 'bot_added_to_channel':
                // VoxBotMarket "Kanala ekle" ya da kanal ayarları > Botlar: bot yeniden bağlanmadan kanala katıldı.
                if (d) emit(bot, 'addedToChannel', [d.channel_key || '', d.channel_name || '', d.by ? toUser(d.by) : null]);
                break;
            case 'channel_updated':
                if (d) emit(bot, 'channelUpdated', [{ channelKey: d.channel_key }]);
                break;

            case 'friendship_request':
                if (d) emit(bot, 'friendRequest', [toUser(d.sender)]);
                break;
            case 'friendship_accepted':
                if (d) emit(bot, 'friendAccepted', [toUser(d.by)]);
                break;

            case 'group_joined': if (d) emit(bot, 'groupJoined', [{ roomKey: d.room_id }]); break;
            case 'group_removed': if (d) emit(bot, 'groupRemoved', [{ roomKey: d.room_id }]); break;
            case 'group_members_changed': if (d) emit(bot, 'groupMembersChanged', [{ roomKey: d.room_id }]); break;
            case 'group_updated': if (d) emit(bot, 'groupUpdated', [{ roomKey: d.room_id }]); break;

            case 'user_activity':
                if (d) emit(bot, 'presence', [{
                    userKey: d.user_id, status: d.status, statusText: d.status_text || null, presence: d.presence || null,
                }]);
                break;
        }
    }

    // Host'un tek giriş noktası. payload JSON metnidir.
    globalThis.__voxnup_dispatch = function (kind, payload) {
        const bot = globalThis.bot_instance;
        switch (kind) {
            case 'timer': {
                const id = Number(payload);
                const t = timerCallbacks.get(id);
                if (!t) return;
                if (!t.repeat) timerCallbacks.delete(id);
                safeCall('zamanlayıcı', t.fn, bot, t.args);
                return;
            }
            case 'fetch': {
                const p = JSON.parse(payload);
                const resolve = fetchPending.get(p.id);
                if (!resolve) return;
                fetchPending.delete(p.id);
                resolve(JSON.parse(p.result));
                return;
            }
            case 'avatar': {
                const p = JSON.parse(payload);
                const w = avatarPending.get(p.id);
                if (!w) return;
                avatarPending.delete(p.id);
                if (p.ok) {
                    w.resolve({ photo: p.photo });
                } else {
                    const err = new Error(p.error || 'Avatar değiştirilemedi');
                    err.code = p.code || 'error';
                    err.status = p.status || 0;
                    err.retryAfter = p.retryAfter || 0;
                    w.reject(err);
                }
                return;
            }
            case 'upload': {
                const p = JSON.parse(payload);
                const w = uploadPending.get(p.id);
                if (!w) return;
                uploadPending.delete(p.id);
                if (p.ok) w.resolve(p.files || []);
                else {
                    const err = new Error(p.error || 'Dosya yüklenemedi');
                    err.code = p.code || 'error';
                    err.status = p.status || 0;
                    w.reject(err);
                }
                return;
            }
            case 'ws':
                if (bot) handleWire(bot, JSON.parse(payload));
                return;
            case 'voice':
                if (bot) handleVoiceEvent(bot, JSON.parse(payload));
                return;
            case 'connected':
                metaCache = null;
                if (bot) bot.__vx.readyForConnection = false;
                startNegotiation(bot);
                return;
            case 'disconnected':
                clearTimer(proto.helloTimer);
                proto.pendingHello = null;
                if (proto.state === 'negotiating') { proto.state = 'idle'; }
                if (bot) emit(bot, 'disconnected', [JSON.parse(payload || '{}')]);
                return;
            case 'stop':
                if (bot) emit(bot, 'stop', []);
                return;
        }
    };

    // Bot script'i yüklendikten sonra çağrılır: örneği bulur, v1 botlarına API'yi ekler.
    globalThis.__voxnup_attach = function () {
        let bot = globalThis.bot_instance;
        const exp = globalThis.module.exports;

        if (!bot && exp && typeof exp === 'object' && Object.keys(exp).length) bot = exp;
        if (!bot && typeof exp === 'function') bot = new exp();
        if (!bot) {
            try { if (typeof voxbot === 'function') bot = new voxbot(); } catch (_) { /* v1 sınıf adı yok */ }
        }
        if (!bot || typeof bot !== 'object') {
            throw new Error("Bot örneği bulunamadı. Dosyanın sonunda 'globalThis.bot_instance = new BotSinifi();' olmalı.");
        }

        const legacy = !(bot instanceof VoxBot);
        if (legacy) {
            // v1 botu: VoxBot'u kalıtmıyor. API metotlarını ekle; taslakları (sendMessage vb.) ez.
            for (const name of Object.getOwnPropertyNames(VoxBot.prototype)) {
                if (name === 'constructor') continue;
                const desc = Object.getOwnPropertyDescriptor(VoxBot.prototype, name);
                const own = name in bot;
                if (!own || LEGACY_STUBS.indexOf(name) >= 0 || desc.get) {
                    Object.defineProperty(bot, name, desc);
                }
            }
            if (bot.receiveOwnMessages === undefined) bot.receiveOwnMessages = false;
        }
        initInternals(bot);
        globalThis.bot_instance = bot;

        return JSON.stringify({
            name: bot.name || '', version: bot.version || '0.0.0', description: bot.description || '',
            bot_token: bot.bot_token || '', api_key: bot.api_key || '',
            commands: bot.__vx.commands.size, legacy,
        });
    };

    globalThis.__voxnup_commands = function () {
        const bot = globalThis.bot_instance;
        if (!bot || !bot.__vx) return '[]';
        return JSON.stringify(Array.from(bot.__vx.commands.values()).map((c) => ({
            name: c.name, description: c.description, usage: c.usage, aliases: c.aliases, ownerOnly: c.ownerOnly, cooldown: c.cooldown, perm: c.perm || null,
            slash: !!(c.slash || Array.isArray(c.options)),
        })));
    };
})();
