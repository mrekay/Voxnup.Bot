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
    };
    for (const k of ['__h_log', '__h_send', '__h_stateGet', '__h_stateSet', '__h_stateKeys', '__h_stateDelete',
        '__h_stateSave', '__h_fetch', '__h_setTimer', '__h_clearTimer', '__h_meta', '__h_setAvatar', '__h_voice', '__h_upload']) {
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
     * Mesaj içeriği: düz metin ya da { content, embeds, ephemeral }. Embed'ler (en çok 10) düz
     * nesneye çevrilir (EmbedBuilder gibi toJSON'lu nesneler de olur); temizliği sunucu yapar.
     * ephemeral: içerik nesnesindeki değer, seçeneklerdekinden önce gelir.
     */
    const toPayload = (message, opts) => {
        const o = opts && typeof opts === 'object' ? opts : {};
        let text = message;
        let embeds = o.embeds;
        let ephemeral = o.ephemeral;
        if (message && typeof message === 'object') {
            text = message.content;
            if (message.embeds !== undefined) embeds = message.embeds;
            if (message.ephemeral !== undefined) ephemeral = message.ephemeral;
        }
        let files = o.files;
        if (message && typeof message === 'object' && message.files !== undefined) files = message.files;
        if (embeds && !Array.isArray(embeds)) embeds = [embeds];
        if (files && !Array.isArray(files)) files = [files];
        return {
            text: text === undefined || text === null ? '' : String(text),
            embeds: embeds ? JSON.parse(JSON.stringify(embeds.slice(0, 10))) : [],
            files: files ? files.filter((f) => f !== undefined && f !== null) : [],
            ephemeral: !!ephemeral,
        };
    };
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
    const uploadFiles = (roomKey, files) => new Promise((resolve, reject) => {
        if (!H.upload) {
            reject(new Error('Dosya eki bu çalışma ortamında desteklenmiyor (@voxnup/bot ile çalıştırın).'));
            return;
        }
        const id = ++reqSeq;
        uploadPending.set(id, { resolve, reject });
        try { H.upload(id, String(roomKey), files); } catch (e) { uploadPending.delete(id); reject(e); }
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
            photo: u.photo || '',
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
            reactions: Array.isArray(d.reactions) ? d.reactions.map(toReaction) : [],
            createdAt: d.created_at || null,
            editedAt: d.edited_at || null,
            parentRoomKey: d.parent_room_id || '',
            threadRoomKey: d.thread_room_id || '',
            webhookKey: d.webhook_key || '',
            raw: d,
        };
        msg.reply = (text, opts) => bot.sendMessage(text, msg.roomKey, opts);
        msg.delete = () => bot.deleteMessage(msg.messageKey);
        msg.edit = (text) => bot.editMessage(msg.messageKey, text, msg.roomKey);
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
            return sendRaw(this, p.text, roomKey, '', p.embeds, p.files);
        }
        sendDirectMessage(userKey, message, options) {
            const p = toPayload(message, options);
            return sendRaw(this, p.text, userKey, '', p.embeds, p.files);
        }
        editMessage(messageKey, message, roomKey) {
            if (!messageKey) return Promise.reject(new Error('editMessage: messageKey gerekli'));
            const p = toPayload(message);
            return sendRaw(this, p.text, roomKey, messageKey, p.embeds, p.files);
        }
        deleteMessage(messageKey) { // sunucu message_id alanına message_key (unique_code) bekler
            if (!messageKey) return false;
            return H.send('msg_delete', JSON.stringify({ message_id: messageKey }));
        }
        startTyping(roomKey) { return H.send('typing_start', JSON.stringify({ room_id: roomKey })); }
        stopTyping(roomKey) { return H.send('typing_stop', JSON.stringify({ room_id: roomKey })); }

        // --- durum
        /** status: 0..5 (sunucudaki usr_activity değerleri) */
        setStatus(status) { return H.send('usr_activity', JSON.stringify({ status: Number(status) })); }
        setPresence(text, options) {
            const o = options || {};
            return H.send('update_presence', JSON.stringify({
                has_activity: text ? 1 : 0,
                presence_text: String(text || '').slice(0, 128),
                elapsed: o.elapsed,
                icon_url: o.iconUrl,
            }));
        }
        clearPresence() { return this.setPresence(''); }

        // --- sorgular (Promise)
        /** Ses odasındaki aktif kullanıcılar. Oda sunucu belleğinde değilse boş liste döner. */
        getRoomUsers(roomKey, timeoutMs) {
            const p = wait('room_users', (d) => d && d.room_id === roomKey, timeoutMs || 5000, (res) => res([]));
            H.send('get_room_users', JSON.stringify(roomKey));
            return p;
        }
        getOnlineFriends(timeoutMs) {
            const p = wait('online_friends', null, timeoutMs || 5000, (res) => res([]));
            H.send('get_online_friends', '{}');
            return p;
        }
        /** Kullanıcının bulunduğu ses odası. Hata: 'user_offline' | 'not_in_voice_room' | 'missing_permission' */
        findUserVoiceRoom(userKey, timeoutMs) {
            const p = wait('user_voice_location', null, timeoutMs || 5000, (res, rej) => rej(new Error('timeout')));
            H.send('find_user_voice_room', JSON.stringify(String(userKey)));
            // v1 botları dönüşü onVoiceLocationFound ile alıyor; Promise'i kullanmayan çağıranda red sessiz kalsın.
            p.then(undefined, () => { });
            return p;
        }

        // --- ses odası
        /** Sessiz katılım (yalnız listede görünür, ses göndermez). Ses için this.voice.join kullanın. */
        joinRoom(roomKey) { return H.send('join_room', JSON.stringify(roomKey)); }
        leaveRoom(roomKey) { return H.send('leave_room', JSON.stringify(roomKey)); }

        // --- moderasyon (yalnız kanal odaları; yetki sunucuda kontrol edilir)
        moveUser(userKey, targetRoomKey) {
            return H.send('move_user', JSON.stringify({ user_id: userKey, room_id: targetRoomKey }));
        }
        deafenUser(roomKey, userKey, on) {
            return H.send(on === false ? 'undeafen_user' : 'deafen_user', JSON.stringify({ room_id: roomKey, user_id: userKey }));
        }
        kickFromRoom(roomKey, userKey, userJid) {
            return H.send('kick_from_room', JSON.stringify({ room_id: roomKey, user_id: userKey, user_jid: userJid || '' }));
        }
        /** Kullanıcıyı odada süreli susturur (zaman aşımı). Yetki sunucuda kontrol edilir; hata onServerError'a düşer. */
        timeoutUser(roomKey, userKey, seconds, reason) {
            return H.send('timeout_user', JSON.stringify({
                room_id: roomKey, user_id: userKey,
                seconds: Math.min(604800, Math.max(60, Math.floor(Number(seconds) || 0))), // sunucu sınırı: 60 sn – 7 gün
                reason: String(reason || ''),
            }));
        }
        removeTimeout(roomKey, userKey) {
            return H.send('remove_timeout', JSON.stringify({ room_id: roomKey, user_id: userKey }));
        }
        /**
         * Kanaldan atar (yeniden katılabilir). "Üyeleri At" izni ve kişiden yüksek rol gerekir; denetim
         * kaydına yazılır. Promise<{ action, channelKey, userKey }>; yetki yoksa reddeder.
         */
        kickMember(channelKey, userKey) {
            return botRequest('channel_member_kick', { channel_key: String(channelKey || ''), user_id: String(userKey || '') }, toModeration);
        }
        /** Kanaldan yasaklar (üyeyse atılır). "Üyeleri Engelle" izni ve üst rol gerekir. reason en çok 255 karakter. */
        banMember(channelKey, userKey, reason) {
            return botRequest('channel_member_ban', {
                channel_key: String(channelKey || ''), user_id: String(userKey || ''), reason: String(reason || ''),
            }, toModeration);
        }
        /** Yasağı kaldırır ("Üyeleri Engelle" izni). */
        unbanMember(channelKey, userKey) {
            return botRequest('channel_member_unban', { channel_key: String(channelKey || ''), user_id: String(userKey || '') }, toModeration);
        }
        /** Yasaklı listesi (en yeni önce). "Üyeleri Engelle" izni gerekir. Promise<[{ userKey, nickname, username, reason, moderatorKey, createdAt }]> */
        getBans(channelKey) {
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
            return botRequest('bot_channels_get', {}, (d) => (d.channels || []).map(toChannel));
        }
        /** Tek kanal (üye değilse reddeder). Promise<Channel> */
        getChannel(channelKey) {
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
            return botRequest('channel_members_get', data, (d) => ({
                channelKey: d.channel_key, total: Number(d.total) || 0,
                members: (d.members || []).map((m) => toMember(m, d.channel_key)), next: d.next || null,
            }));
        }
        /** Tek üye; üye değilse null. */
        getMember(channelKey, userKey) {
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
            return botRequest('room_messages_get', data, (d) => ({
                roomKey: d.room_id, channelKey: d.channel_key || '', parentRoomKey: d.parent_room_id || '',
                messages: (d.messages || []).map((m) => toMessage(this, Object.assign({ is_channel: d.channel_key ? 1 : 0 }, m))),
                hasMore: !!d.has_more, history: d.history !== false,
            }));
        }
        /** Tek mesaj (geçmişte yoksa null). */
        getMessage(roomKey, messageKey) {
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
        get commands() { initInternals(this); return Array.from(this.__vx.commands.values()); }

        // --- slash (uygulama) komutları
        /** Bağlanınca kaydedilecek slash komutları (this.command ile { slash: true } ya da options verilenler). */
        get slashCommands() { initInternals(this); return slashDefs(this); }
        /**
         * Komut listesini elle kaydeder (toplu: listede olmayanlar silinir). channelKey verilirse yalnız o
         * kanalda görünür; bot o kanalın üyesi olmalı. Promise<{ channelKey, changed, commands }>
         */
        registerCommands(defs, channelKey) {
            const list = (defs || []).map(toSlashDef);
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

        /**
         * Ses odasına ses gönderme. this.voice.join(roomKey) → this.voice.play(kaynak) …
         * Ayrıntı: docs/BOT-GELISTIRME.md "Ses gönderme".
         */
        get voice() { return voiceApi; }

        /** v1 adı: this.voice.play ile aynı. */
        playAudio(source, options) { return voiceApi.play(source, options); }
    }

    // ------------------------------------------------------------------ ses (bot sesi)
    // C# tarafı (BotVoiceSession) VoxMan'a WebRTC yayıncısı olarak bağlanır ve sesi Opus'a
    // kodlar; burada yalnız komut gönderilir ve "voice" olayları Promise'lere/olaylara çevrilir.
    const voiceWait = { join: [], play: [] };
    const voiceCall = (cmd, args) => {
        const r = JSON.parse(H.voice(cmd, args === undefined ? '{}' : JSON.stringify(args)));
        if (!r.ok) throw new Error(r.error || 'Ses komutu başarısız');
        return r;
    };
    let playSeq = 0;
    // match: yalnız bu anahtarı taşıyan bekleyenler (çalma kimliği / oda); yoksa hepsi.
    const voiceSettle = (kind, ok, value, match) => {
        const list = voiceWait[kind];
        for (let i = list.length - 1; i >= 0; i--) {
            const w = list[i];
            if (match !== undefined && w.key !== match) continue;
            list.splice(i, 1);
            clearTimer(w.timer);
            ok ? w.resolve(value) : w.reject(value);
        }
    };
    const voiceWaiter = (kind, key, timeoutMs, message) => new Promise((resolve, reject) => {
        const w = { resolve, reject, timer: 0, key };
        w.timer = addTimer(() => {
            const i = voiceWait[kind].indexOf(w);
            if (i >= 0) voiceWait[kind].splice(i, 1);
            reject(new Error(message));
        }, timeoutMs, false, []);
        voiceWait[kind].push(w);
    });

    const voiceApi = {
        /** Ses odasına katılır. Promise<{ roomKey, canSpeak }>; yetki yoksa/oda doluysa reddeder. */
        join(roomKey, timeoutMs) {
            const key = String(roomKey || '');
            let r;
            try { r = voiceCall('join', { roomKey: key }); } catch (e) { return Promise.reject(e); }
            voiceSettle('join', false, new Error('Yeni bir voice.join çağrıldı'));
            if (r.already) return Promise.resolve({ roomKey: key, canSpeak: this.state.canSpeak });
            return voiceWaiter('join', key, timeoutMs || 45000, 'Ses odasına bağlanılamadı (zaman aşımı). Sunucu bot sesini desteklemiyor olabilir.');
        },
        /** Odadan çıkar (çalan ses durur). */
        leave() { return voiceCall('leave').ok; },
        /**
         * Çalar: http(s) adresi (internet radyosu dahil) ya da bots/ klasörü altındaki dosya.
         * MP3, Ogg Vorbis, WAV yerleşik; diğer biçimler ffmpeg kuruluysa.
         * options: { volume: 0..2 (1 = olduğu gibi), loop: false }
         * Promise<{ source }>: çalma başlayınca çözülür (bitince onVoiceEnd gelir).
         */
        play(source, options) {
            const o = options || {};
            const id = ++playSeq;
            try {
                voiceCall('play', { id, source: String(source || ''), volume: o.volume === undefined ? undefined : Number(o.volume), loop: !!o.loop });
            } catch (e) { return Promise.reject(e); }
            voiceSettle('play', false, new Error('Yeni bir çalma başladı'));
            return voiceWaiter('play', id, o.timeoutMs || 20000, 'Kaynak açılamadı (zaman aşımı).');
        },
        stop() { return voiceCall('stop').ok; },
        pause() { return voiceCall('pause').ok; },
        resume() { return voiceCall('resume').ok; },
        /** 0..2 (1 = olduğu gibi). Çalarken de değişir. */
        setVolume(value) { return voiceCall('volume', { value: Number(value) }).volume; },
        /** { roomKey, connected, joining, canSpeak, playing, paused, source, volume } */
        get state() {
            const r = voiceCall('state');
            delete r.ok;
            return r;
        },
        get connected() { return this.state.connected; },
        get roomKey() { return this.state.roomKey || null; },
        get playing() { return this.state.playing; },
    };

    function handleVoiceEvent(bot, e) {
        switch (e.type) {
            case 'ready':
                voiceSettle('join', true, { roomKey: e.roomKey, canSpeak: !!e.canSpeak }, e.roomKey);
                emit(bot, 'voiceReady', [{ roomKey: e.roomKey, canSpeak: !!e.canSpeak }]);
                break;
            case 'failed': {
                const err = new Error(e.error || 'Ses odasına katılınamadı');
                err.reason = e.reason; err.roomKey = e.roomKey;
                voiceSettle('join', false, err, e.roomKey);
                emit(bot, 'voiceFailed', [{ roomKey: e.roomKey, reason: e.reason, error: e.error || '' }]);
                break;
            }
            case 'start':
                voiceSettle('play', true, { source: e.source }, e.id);
                emit(bot, 'voiceStart', [{ source: e.source, roomKey: e.roomKey }]);
                break;
            case 'end': {
                voiceSettle('play', false, e.reason === 'error' ? new Error(e.error || 'Çalınamadı') : new Error('Çalma başlamadan durduruldu'), e.id);
                emit(bot, 'voiceEnd', [{ source: e.source, roomKey: e.roomKey, reason: e.reason, error: e.error || null }]);
                break;
            }
            case 'left':
                voiceSettle('play', false, new Error('Ses odasından çıkıldı'));
                emit(bot, 'voiceLeave', [{ roomKey: e.roomKey, reason: e.reason }]);
                break;
            case 'speak':
                emit(bot, 'voiceSpeakChanged', [{ roomKey: e.roomKey, canSpeak: !!e.canSpeak }]);
                break;
        }
    }

    function initInternals(bot) {
        if (bot.__vx) return;
        Object.defineProperty(bot, '__vx', {
            value: { commands: new Map(), aliases: new Map(), cooldowns: new Map(), listeners: new Map(), ready: false },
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
        const defs = slashDefs(bot);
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
            isInteraction: true,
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

    function runInteraction(bot, d) {
        const ctx = toInteractionCtx(bot, d);
        const it = ctx.__it;
        const vx = bot.__vx;
        const name = vx.aliases.get(ctx.command) || ctx.command;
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
        const def = vx.commands.get(name);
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

    function handleServerEvent(bot, evt) {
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
        emit(bot, 'rawEvent', [op, d, evt]);
        if (BOT_RESULT_OPS.indexOf(op) >= 0) { botResult(d); return; }

        switch (op) {
            case 'user_data':
                if (!bot.__vx.ready) {
                    bot.__vx.ready = true;
                    emit(bot, 'ready', [{ reconnected: meta().connectCount > 1, user: toUser(d) }]);
                } else if (meta().connectCount > 1 && !bot.__vx.readyForConnection) {
                    emit(bot, 'reconnected', [{ count: meta().connectCount }]);
                }
                if (!bot.__vx.readyForConnection) syncSlash(bot);
                bot.__vx.readyForConnection = true;
                break;

            case 'app_commands':
                if (d) settle('app_commands', d, true, {
                    channelKey: d.channel_key || '', changed: !!d.changed,
                    added: d.added || 0, removed: d.removed || 0, updated: d.updated || 0,
                    commands: Array.isArray(d.commands) ? d.commands : [],
                });
                break;
            case 'interaction_create':
                if (d) runInteraction(bot, d);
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
                if (bot) handleServerEvent(bot, JSON.parse(payload));
                return;
            case 'voice':
                if (bot) handleVoiceEvent(bot, JSON.parse(payload));
                return;
            case 'connected':
                metaCache = null;
                if (bot) bot.__vx.readyForConnection = false;
                return;
            case 'disconnected':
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
