// @voxnup/bot — tip tanımları. Bot Manager'ın Sdk/voxbot.d.ts dosyasından uyarlandı;
// API ortak SDK çekirdeğiyle aynıdır, Node'a özgü olanlar (login, stop, seçenekler) eklendi.

export interface VoxUser {
    /** Kullanıcının benzersiz anahtarı (unique_code). */
    userKey: string;
    id: string;
    nickname: string;
    username: string;
    /** nickname || username || userKey */
    displayName: string;
    photo?: string;
    status?: number;
    activity?: number;
    presence?: { has_activity: number; presence_text: string; elapsed?: number; icon?: string } | null;
    statusText?: { text: string; color: string } | null;
    /** Yalnız ses odası kullanıcı listesinde */
    voice?: { muted: boolean; deafened: boolean; serverMuted: boolean; serverDeafened: boolean };
    /** Bot hesabı mı (olay bu bilgiyi taşıyorsa) */
    isBot?: boolean;
    raw?: any;
}

/** Mesaj embed'i (sunucu temizler: en çok 10 embed, toplam 6000 karakter, 25 alan; görseller https). */
export interface VoxEmbed {
    title?: string;
    description?: string;
    url?: string;
    /** 0xRRGGBB */
    color?: number;
    /** ISO 8601 */
    timestamp?: string;
    author?: { name: string; url?: string; icon_url?: string };
    footer?: { text: string; icon_url?: string };
    image?: { url: string };
    thumbnail?: { url: string };
    fields?: Array<{ name: string; value: string; inline?: boolean }>;
}

/** Düz embed nesnesi ya da toJSON()'lu bir nesne (EmbedBuilder). */
export type VoxEmbedLike = VoxEmbed | { toJSON(): VoxEmbed };

/**
 * Gönderilecek dosya (en çok 10, her biri 50 MB; yalnız @voxnup/bot, Bot Manager desteklemez):
 * dosya yolu (assetsDir'e göre), http(s) adresi, data: adresi, Buffer ya da
 * { name, data | path | url | attachment, contentType, encoding: 'base64' }.
 */
export type VoxFileSource = string | Uint8Array | {
    name?: string; data?: string | Uint8Array; path?: string; url?: string; attachment?: string | Uint8Array;
    contentType?: string; encoding?: 'base64' | 'utf8';
};

/** Mesaj içeriği: metin ya da { content, embeds, files }. */
export type VoxMessageContent = string | { content?: string; embeds?: VoxEmbedLike[]; files?: VoxFileSource[] };
/** Yanıt içeriği: metin ya da { content, embeds, ephemeral }. ephemeral yalnız slash yanıtında anlamlıdır. */
export type VoxReplyContent = string | { content?: string; embeds?: VoxEmbedLike[]; ephemeral?: boolean };

export interface VoxSendOptions {
    /** En çok 10 embed. Kanal odasında botun "Bağlantı Yerleştir" izni gerekir. */
    embeds?: VoxEmbedLike[];
    /** Dosya ekleri: önce REST ile yüklenir; kanal odasında "Dosya Ekle" izni gerekir. DM'de oda önceden açılmış olmalı. */
    files?: VoxFileSource[];
}

export interface VoxReplyOptions extends VoxSendOptions {
    /** Slash: yalnız komutu kullanan görür */
    ephemeral?: boolean;
}

export interface VoxMessage {
    text: string;
    messageKey: string;
    roomKey: string;
    /** Kanal odasıysa kanal anahtarı, değilse '' */
    channelKey: string;
    user: VoxUser;
    isChannel: boolean;
    isSystem: boolean;
    /** Mesajda etiketlenen kullanıcı anahtarları */
    mentions: string[];
    mentionsMe: boolean;
    mentionsEveryone: boolean;
    isSelf: boolean;
    /** Dosya ekleri (adresler herkese açık CDN bağlantısı) */
    files: VoxFile[];
    /** Yalnız mesaj geçmişinde: embed'ler, tepkiler, zamanlar, konu başlığı */
    embeds: VoxEmbed[];
    reactions: VoxReaction[];
    /** ISO 8601 (geçmişte; canlı mesajda null) */
    createdAt: string | null;
    editedAt: string | null;
    /** Konu başlığı (thread) mesajıysa ebeveyn odanın anahtarı */
    parentRoomKey: string;
    /** Bu mesajdan açılmış konu başlığının oda anahtarı */
    threadRoomKey: string;
    /** Webhook mesajıysa webhook anahtarı (gönderen 'wh-<anahtar>') */
    webhookKey: string;
    reply(content: VoxMessageContent, options?: VoxSendOptions): Promise<VoxSendResult | null>;
    delete(): boolean;
    edit(text: string): Promise<VoxSendResult | null>;
    raw: any;
}

export interface VoxSendResult { messageKey: string; roomKey: string; }

export interface VoxFile { fileId: string; name: string; size: number; contentType: string; url: string; }
export interface VoxReaction { emoji: string; emojiKey: string; custom: string | null; count: number; userKeys: string[]; me: boolean; }

// --- bot protokolü (kanallar, üyeler, mesaj geçmişi, moderasyon)
export interface VoxChannelRole {
    roleKey: string; name: string; color: string;
    /** Büyük olan üstte; @everyone 0 */
    position: number; isEveryone: boolean; hoist: boolean; perms: string[];
}
export interface VoxChannelRoom {
    roomKey: string; name: string; type: 'text' | 'voice' | 'stage'; categoryKey: string; position: number;
    topic: string; slowMode: number; nsfw: boolean; userLimit: number;
    /** Botun bu odadaki izinleri (oda katmanları uygulanmış; view_room, send_messages, attach_files...) */
    perms: string[];
}
export interface VoxChannelThread { roomKey: string; parentRoomKey: string; name: string; locked: boolean; messageCount: number; createdAt: string | null; }
export interface VoxChannel {
    channelKey: string; name: string; description: string; photo: string; banner: string | null;
    ownerKey: string; isPrivate: boolean; isAgeRestricted: boolean; createdAt: string | null;
    memberCount: number;
    /** Botun katılma zamanı ve kanal takma adı */
    joinedAt: string | null; nickname: string | null;
    afkRoomKey: string | null; afkTimeout: number; welcomeRoomKey: string | null;
    /** Botun kanal yetkileri */
    isOwner: boolean; isAdmin: boolean; rank: number; perms: string[];
    roles: VoxChannelRole[];
    /** Botun rolleri (rol anahtarları) */
    myRoles: string[];
    categories: Array<{ categoryKey: string; name: string; position: number }>;
    /** Yalnız botun görebildiği odalar (konu başlıkları hariç) */
    rooms: VoxChannelRoom[];
    /** Etkin konu başlıkları (görebildiği odalarda) */
    threads: VoxChannelThread[];
    raw: any;
}
export interface VoxMember {
    channelKey: string; userKey: string; id: string; nickname: string; username: string;
    channelNickname: string | null; displayName: string; photo: string;
    isBot: boolean; isOwner: boolean; joinedAt: string | null;
    /** Rol anahtarları (üstten alta; @everyone hariç) */
    roles: string[];
    /** Çevrimiçi durum (0 çevrimdışı; görünmez kullanıcı 0 görünür) */
    status: number; statusText: any;
    raw: any;
}
export interface VoxMemberPage { channelKey: string; total: number; members: VoxMember[]; /** sonraki sayfa imleci; null ise son sayfa */ next: string | null; }
export interface VoxMessagePage {
    roomKey: string; channelKey: string; parentRoomKey: string;
    /** En yeniden eskiye */
    messages: VoxMessage[];
    hasMore: boolean;
    /** false: odayı görüyor ama "Mesaj Geçmişini Oku" izni yok (liste boş) */
    history: boolean;
}
export interface VoxBan { userKey: string; nickname: string; username: string; reason: string; moderatorKey: string; createdAt: string | null; }
export interface VoxModerationResult { action: 'kick' | 'ban' | 'unban'; channelKey: string; userKey: string; }
export interface VoxMemberLeft {
    channelKey: string; userKey: string; user: VoxUser;
    /** 'leave' | 'kick' | 'ban' — yalnız "Denetim Kaydını Görüntüle" izni olana; değilse null */
    kind: 'leave' | 'kick' | 'ban' | null;
    moderatorKey: string | null;
}
export interface VoxMemberJoined { channelKey: string; userKey: string; user: VoxUser; joinedAt: string | null; channelNickname: string | null; roles: string[]; }
export interface VoxReactionEvent {
    roomKey: string; channelKey: string; messageKey: string; userKey: string; user: VoxUser;
    emoji: string; emojiKey: string; custom: string | null; added: boolean;
}

export interface VoxCommandContext {
    command: string;
    /** Boşluğa göre bölünmüş argümanlar ("tırnaklı ifade" tek argüman sayılır) */
    args: string[];
    /** Komuttan sonraki ham metin */
    rawArgs: string;
    user: VoxUser;
    roomKey: string;
    channelKey: string;
    /** Metin komutunda mesaj; slash komutunda null */
    message: VoxMessage | null;
    /**
     * Metin komutunda odaya mesaj gönderir. Slash komutunda interaction yanıtıdır: ilk çağrı
     * yanıt, sonrakiler takip yanıtı; { ephemeral: true } yalnız komutu kullanana görünür.
     */
    reply(content: VoxReplyContent, options?: VoxReplyOptions): Promise<VoxSendResult | VoxInteractionResult | null>;
    /** Slash komutuyla (/ menüsünden) çağrıldıysa true */
    isInteraction?: boolean;
    /** Slash: seçenek değerleri { ad: değer } (user/role/room için anahtar) */
    options?: Record<string, string | number | boolean>;
    /** Slash: çözülmüş seçenek (kullanıcı VoxUser, rol VoxRole, oda VoxRoom) ya da değer */
    get?(name: string): any;
    /** Slash: "Bot düşünüyor…" — yanıt 15 dk içinde reply ile gelmeli */
    defer?(options?: { ephemeral?: boolean }): Promise<VoxInteractionResult | null>;
    /** Slash: ek yanıt (reply ile aynı; ilk yanıttan sonra) */
    followUp?(content: VoxReplyContent, options?: VoxReplyOptions): Promise<VoxInteractionResult>;
    /** Slash: komut thread içinde kullanıldıysa true */
    isThread?: boolean;
    interaction?: { id: string; commandId: string; channelScoped: boolean; raw: any };
}

export interface VoxInteractionResult { type: 'reply' | 'followup' | 'defer'; messageKey: string; }
export interface VoxRole { id: string; name: string; color: string; everyone: boolean; }
export interface VoxRoom { id: string; name: string; type: number; }

/** Slash komutu seçeneği. Zorunlu seçenekler isteğe bağlılardan önce gelir; en çok 25. */
export interface VoxSlashOption {
    /** Küçük harf (Türkçe dahil), rakam, _ ve -; en çok 32 */
    name: string;
    description?: string;
    type?: 'string' | 'integer' | 'number' | 'boolean' | 'user' | 'role' | 'room';
    required?: boolean;
    /** string/integer/number için seçim listesi (en çok 25) */
    choices?: Array<{ name: string; value: string | number }>;
    min?: number;
    max?: number;
    min_length?: number;
    max_length?: number;
}

export interface VoxSlashCommand {
    name: string;
    description: string;
    options?: VoxSlashOption[];
    /** Komut yalnız bu izne sahip olanlara görünür (ör. 'manage_messages') */
    required_perm?: string;
}

/** Bilinen oda yetkileri; sunucu başka adlar da döndürebilir. */
export type VoxPerm = 'manage_messages' | (string & {});

export interface VoxCommandOptions {
    description?: string;
    /** Yardım listesinde gösterilir, ör. "<şehir>" */
    usage?: string;
    aliases?: string[];
    /** Kullanıcı başına bekleme süresi (saniye) */
    cooldown?: number;
    /** Yalnız `owners` listesindeki kullanıcılar */
    ownerOnly?: boolean;
    /** Bundan az argüman gelirse kullanım mesajı döner */
    minArgs?: number;
    /** Gereken oda yetkisi. Oda sahibi ve bot sahipleri muaf; yoksa "⛔ Bu komutu kullanma yetkin yok." */
    perm?: VoxPerm;
    /** false dönerse komut reddedilir */
    allow?: (ctx: VoxCommandContext) => boolean;
    /** Yardım listesinde gösterme */
    hidden?: boolean;
    /** true: bağlanınca slash komutu olarak da kaydedilir (/ menüsünde görünür) */
    slash?: boolean;
    /** Slash seçenekleri (verilirse slash: true sayılır) */
    options?: VoxSlashOption[];
    /** Slash: yanıtlar varsayılan olarak yalnız komutu kullanana görünür */
    ephemeral?: boolean;
    /** Slash: komut yalnız bu izne sahip olanlara görünür (sunucuda denetlenir) */
    requiredPerm?: string;
}

export interface VoxMemberPerms {
    /** Oda/kanal sahibi (tüm yetkilere sahip sayılır) */
    isOwner: boolean;
    isAdmin: boolean;
    isMember: boolean;
    perms: string[];
    rank: number;
    roomKey: string;
    channelKey: string;
}

export interface VoxFetchOptions {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD';
    headers?: Record<string, string>;
    /** Nesne verilirse JSON olarak gönderilir */
    body?: string | object;
    auth?: { username: string; password: string };
}

export interface VoxFetchResponse {
    ok: boolean;
    status: number;
    statusText: string;
    headers: Record<string, string>;
    text: string;
    /** Yanıt JSON ise ayrıştırılmış hali, değilse null */
    json: any;
    /** Ağ hatası, zaman aşımı, boyut sınırı, yerel ağ engeli (bu durumda ok=false, status=0) */
    error: string | null;
}

export interface VoxAvatarResult { photo: string; }
/** code: rate_limited | invalid_image | too_large | too_small | not_found | download_failed | unauthorized | network ... */
export interface VoxAvatarError extends Error { code: string; status: number; /** rate_limited ise kaç saniye sonra */ retryAfter: number; }

export interface VoxVoiceState {
    roomKey: string | null;
    /** VoxMan bağlantısı hazır */
    connected: boolean;
    joining: boolean;
    /** Odada konuşma izni var (sahne odasında: konuşmacı) */
    canSpeak: boolean;
    playing: boolean;
    paused: boolean;
    source: string | null;
    /** 0..2 */
    volume: number;
}

/**
 * Ses gönderme (bot başına bir oda). Node'da werift + Opus ile; ses paketleri optionalDependencies
 * (kurulu değilse join, kurulacak paketleri söyleyen bir hatayla reddeder).
 */
export interface VoxVoice {
    join(roomKey: string, timeoutMs?: number): Promise<{ roomKey: string; canSpeak: boolean }>;
    leave(): boolean;
    /**
     * source: http(s) adresi (internet radyosu dahil) ya da dosya (assetsDir altında). MP3, Ogg Vorbis, WAV
     * yerleşik; diğerleri ffmpeg kuruluysa. Promise çalma başlayınca çözülür; bitince onVoiceEnd.
     */
    play(source: string, options?: { volume?: number; loop?: boolean; timeoutMs?: number }): Promise<{ source: string }>;
    stop(): boolean;
    pause(): boolean;
    resume(): boolean;
    /** 0..2 (1 = olduğu gibi). Uygulanan değeri döner. */
    setVolume(value: number): number;
    readonly state: VoxVoiceState;
    readonly connected: boolean;
    readonly roomKey: string | null;
    readonly playing: boolean;
}

export interface VoxVoiceOptions {
    /** ICE için STUN sunucuları. Varsayılan ['stun:stun.l.google.com:19302'] */
    stunServers?: string[];
    /** ffmpeg yolu (MP3/Ogg/WAV dışı biçimler için). Yoksa VOXNUP_FFMPEG, sonra PATH */
    ffmpegPath?: string;
    /** Adreslerde yerel ağ engeli. Varsayılan fetch.blockPrivateNetworks (true) */
    blockPrivateNetworks?: boolean;
    /** Dosyalar assetsDir dışına çıkamaz. Varsayılan true */
    sandbox?: boolean;
    /** Özel ses sürücüsü fabrikası (docs/INTERNALS.md) */
    driver?: (ctx: any) => any;
}

export type VoxLogLevel = 'trace' | 'info' | 'warn' | 'error';

/** Bağlantı ve çalışma seçenekleri (kurucuya ya da login()'e verilir). */
export interface VoxBotOptions {
    /** Bot alanları (alt sınıfta this.name = ... ile de verilebilir) */
    name?: string;
    version?: string;
    description?: string;
    prefix?: string | null;
    receiveOwnMessages?: boolean;
    slashSync?: boolean;
    autoDefer?: boolean;

    /** API anahtarı. Yoksa VOXNUP_API_KEY. */
    apiKey?: string;
    /** Bot token. Yoksa VOXNUP_TOKEN (ya da VOXNUP_BOT_TOKEN). */
    token?: string;
    /** 'prod' (varsayılan) ya da 'beta'; VOXNUP_ENV. apiBaseUrl/wsUrl önceliklidir. */
    env?: 'prod' | 'beta';
    /** Varsayılan https://voxnup.com (VOXNUP_API_BASE_URL) */
    apiBaseUrl?: string;
    /** Varsayılan wss://ws.voxnup.com (VOXNUP_WS_URL) */
    wsUrl?: string;
    /** Kalıcı hafıza kökü; dosyalar <stateDir>/<bot>/<dosya>.json. Varsayılan ./states (VOXNUP_STATE_DIR) */
    stateDir?: string;
    /** Otomatik kayıt aralığı (ms), varsayılan 60000 */
    stateAutoSaveMs?: number;
    /** ownerOnly komutlarını kullanabilecek kullanıcı anahtarları; VOXNUP_OWNERS (virgülle) */
    owners?: string[];
    /** Göreli dosya yollarının kökü (setAvatar, voice.play). Varsayılan çalışma klasörü. */
    assetsDir?: string;
    /** Günlük: fonksiyon (level, message, botName), console benzeri nesne ya da false (sessiz) */
    logger?: false | ((level: VoxLogLevel, message: string, botName: string) => void) | Partial<Record<'trace' | 'debug' | 'info' | 'log' | 'warn' | 'error', (msg: string) => void>>;
    /** Varsayılan 'info' (VOXNUP_LOG_LEVEL); 'trace' giden/gelen WS çerçevelerini de yazar */
    logLevel?: VoxLogLevel | 'silent';
    /** İstemci hız sınırı (varsayılan 5 sn'de 5 mesaj, sıra en çok 50) */
    rateLimit?: { messagesPerWindow?: number; windowSeconds?: number; maxQueuedMessages?: number };
    /** Yeniden bağlanma beklemesi (varsayılan 1000 → 30000 ms) */
    reconnect?: { initialDelayMs?: number; maxDelayMs?: number };
    /** bot.fetch kuralları (varsayılan 15 sn, 2048 KB, yerel ağ kapalı) */
    fetch?: { timeoutSeconds?: number; maxResponseKb?: number; blockPrivateNetworks?: boolean };
    /** Bot sesi seçenekleri */
    voice?: VoxVoiceOptions;
    /** SIGINT/SIGTERM'de botları düzgün kapat (varsayılan true) */
    handleSignals?: boolean;
    /** Komut ayrıştırmada kullanılan bot adı (/<ad>:komut). Varsayılan this.name. */
    botName?: string;
}

export interface VoxLoginOptions extends Omit<VoxBotOptions, 'name' | 'version' | 'description' | 'prefix' | 'receiveOwnMessages' | 'slashSync' | 'autoDefer'> {
    /** Bot Manager adları da kabul edilir */
    api_key?: string;
    bot_token?: string;
    botToken?: string;
}

export type VoxBotStatus = 'stopped' | 'starting' | 'running' | 'reconnecting' | 'failed';

export type VoxEventName =
    | 'ready' | 'message' | 'command' | 'messageEdited' | 'messageDeleted' | 'sendFailed' | 'typing'
    | 'voiceRoomJoin' | 'voiceRoomLeave' | 'joinedVoiceRoom' | 'joinRoomFailed' | 'moved' | 'kicked'
    | 'channelJoin' | 'channelUpdated' | 'addedToChannel' | 'friendRequest' | 'friendAccepted'
    | 'memberJoined' | 'memberLeft' | 'removedFromChannel' | 'reactionAdd' | 'reactionRemove'
    | 'groupJoined' | 'groupRemoved' | 'groupMembersChanged' | 'groupUpdated' | 'presence'
    | 'memberTimedOut' | 'memberTimeoutRemoved' | 'serverError' | 'voiceLocationFound'
    | 'disconnected' | 'reconnected' | 'rawEvent' | 'stop' | 'error' | 'interaction' | 'commandsRegistered'
    | 'voiceReady' | 'voiceFailed' | 'voiceStart' | 'voiceEnd' | 'voiceLeave' | 'voiceSpeakChanged';

export declare class VoxBot {
    constructor(options?: VoxBotOptions);

    name: string;
    version: string;
    description: string;
    /** "!" verilirse "!zar" da komut sayılır. "/botadi:zar" her zaman çalışır. */
    prefix: string | null;
    /** true ise botun kendi mesajları da onMessage'a gelir (varsayılan false). */
    receiveOwnMessages: boolean;

    // --- Node'a özgü
    /** Bağlanır; ilk "hazır" olayında bot örneğiyle çözülür. Kimlik: login() > kurucu > VOXNUP_API_KEY/VOXNUP_TOKEN. */
    login(options?: VoxLoginOptions): Promise<this>;
    /** onStop, bekleyen mesajlar (en çok 2 sn), WS kapanışı, oturum kapatma, hafıza kaydı. Durdurulan bot yeniden login olamaz. */
    stop(): Promise<void>;
    /** stop() ile aynı */
    destroy(): Promise<void>;
    readonly status: VoxBotStatus;
    readonly connected: boolean;

    // --- kimlik
    readonly userKey: string;
    readonly nickname: string;
    isSelfMessage(user: VoxUser): boolean;
    isOwner(user: VoxUser): boolean;

    // --- mesajlaşma (hız sınırlı: varsayılan 5 sn'de 5 mesaj, fazlası sıraya alınır)
    /** roomKey bir kullanıcı anahtarıysa özel mesaj (DM) gider. Yalnız embed'li mesaj için metin '' olabilir. */
    sendMessage(content: VoxMessageContent, roomKey: string, options?: VoxSendOptions): Promise<VoxSendResult | null>;
    sendDirectMessage(userKey: string, content: VoxMessageContent, options?: VoxSendOptions): Promise<VoxSendResult | null>;
    editMessage(messageKey: string, content: VoxMessageContent, roomKey: string): Promise<VoxSendResult | null>;
    /** Dönüş yalnız isteğin kuyruğa alındığını belirtir; hatalar onServerError'a düşer. */
    deleteMessage(messageKey: string): boolean;
    startTyping(roomKey: string): boolean;
    stopTyping(roomKey: string): boolean;

    // --- durum
    /** 0..5 */
    setStatus(status: number): boolean;
    setPresence(text: string, options?: { elapsed?: number; iconUrl?: string }): boolean;
    clearPresence(): boolean;

    // --- sorgular
    getRoomUsers(roomKey: string, timeoutMs?: number): Promise<VoxUser[]>;
    getOnlineFriends(timeoutMs?: number): Promise<VoxUser[]>;
    /** Hata mesajı: 'user_offline' | 'not_in_voice_room' | 'missing_permission' | 'timeout' */
    findUserVoiceRoom(userKey: string, timeoutMs?: number): Promise<string>;

    // --- ses odası
    readonly voice: VoxVoice;
    playAudio(source: string, options?: { volume?: number; loop?: boolean }): Promise<{ source: string }>;
    /** Sessiz katılım: listede görünür, ses göndermez. */
    joinRoom(roomKey: string): boolean;
    leaveRoom(roomKey: string): boolean;

    // --- moderasyon (kanal odaları; yetki sunucuda kontrol edilir)
    moveUser(userKey: string, targetRoomKey: string): boolean;
    deafenUser(roomKey: string, userKey: string, on?: boolean): boolean;
    kickFromRoom(roomKey: string, userKey: string, userJid?: string): boolean;
    /** Süreli susturma; seconds 60..604800 aralığına sıkıştırılır. Hatalar onServerError'a düşer. */
    timeoutUser(roomKey: string, userKey: string, seconds: number, reason?: string): boolean;
    removeTimeout(roomKey: string, userKey: string): boolean;
    /** Kanaldan atar ("Üyeleri At" izni, kişiden yüksek rol; denetim kaydına yazılır). Reddederse Error. */
    kickMember(channelKey: string, userKey: string): Promise<VoxModerationResult>;
    /** Yasaklar (üyeyse atılır; "Üyeleri Engelle" izni, üst rol). reason en çok 255 karakter. */
    banMember(channelKey: string, userKey: string, reason?: string): Promise<VoxModerationResult>;
    unbanMember(channelKey: string, userKey: string): Promise<VoxModerationResult>;
    /** Yasaklı listesi ("Üyeleri Engelle" izni). */
    getBans(channelKey: string): Promise<VoxBan[]>;

    // --- kanallar, üyeler, mesaj geçmişi (bot protokolü; Bot Manager 3.x'te henüz yok)
    /** Botun kanalları: odalar, roller, izinler, üye sayısı. */
    getChannels(): Promise<VoxChannel[]>;
    getChannel(channelKey: string): Promise<VoxChannel>;
    /** Sayfalı üye listesi ("Kanal Bilgilerini Görüntüle" izni). limit 1–1000 (100). */
    getMembers(channelKey: string, options?: { limit?: number; after?: string; userKeys?: string[] }): Promise<VoxMemberPage>;
    getMember(channelKey: string, userKey: string): Promise<VoxMember | null>;
    /** Bütün sayfaları sırayla çeker. */
    getAllMembers(channelKey: string): Promise<VoxMember[]>;
    /** Oda geçmişi (en yeniden eskiye; limit 1–100, 50). Konu başlığı odası da olur. */
    getMessages(roomKey: string, options?: { limit?: number; before?: string; after?: string; around?: string }): Promise<VoxMessagePage>;
    getMessage(roomKey: string, messageKey: string): Promise<VoxMessage | null>;

    // --- yetkiler (sonuç 10 sn önbellekte)
    getMemberPerms(roomKey: string, userKey: string, timeoutMs?: number): Promise<VoxMemberPerms>;
    hasPerm(ctx: { roomKey: string; user: VoxUser } | { roomKey: string; userKey: string }, perm: VoxPerm): Promise<boolean>;
    /** "@username" (sunucu etiketi çözer); username yoksa displayName. */
    mention(user: VoxUser): string;

    // --- kalıcı hafıza (<stateDir>/<bot>/<dosya>.json) — değerler JSON'a çevrilebilir olmalı
    getState<T = any>(key: string, fileName?: string): T | null;
    /** persistent=true: hemen diske yazar (yoksa dakikada bir ve kapanışta) */
    setState(key: string, value: any, persistent?: boolean, fileName?: string): void;
    deleteState(key: string, fileName?: string): void;
    stateKeys(fileName?: string): string[];
    clearStateFile(fileName?: string): void;
    saveState(): void;

    // --- HTTP (Bot Manager ile aynı kurallar: yerel ağ kapalı, 15 sn, 2 MB). Node'un global fetch'i ayrıca kullanılabilir.
    fetch(url: string, options?: VoxFetchOptions): Promise<VoxFetchResponse>;

    // --- avatar (10 dakikada en çok 2 değişiklik)
    /** source: dosya yolu (assetsDir'e göre), http(s) adresi, data:image/...;base64,... ya da düz base64. */
    setAvatar(source: string): Promise<VoxAvatarResult>;
    removeAvatar(): Promise<VoxAvatarResult>;

    // --- zamanlayıcılar (bot durunca temizlenir)
    every(ms: number, fn: (this: this) => void): number;
    after(ms: number, fn: (this: this) => void): number;
    cancel(timerId: number): void;

    // --- komutlar
    command(name: string, handler: (ctx: VoxCommandContext) => any): this;
    command(name: string, options: VoxCommandOptions, handler: (ctx: VoxCommandContext) => any): this;
    readonly commands: Array<VoxCommandOptions & { name: string }>;

    // --- slash komutları
    readonly slashCommands: VoxSlashCommand[];
    /** false: bağlanınca otomatik kayıt yapılmaz. true: slash komutu yoksa da (boş liste) kaydeder */
    slashSync?: boolean;
    /** false: 2 sn'de yanıt vermeyen işleyici kendiliğinden ertelenmez */
    autoDefer?: boolean;
    registerCommands(commands: VoxSlashCommand[], channelKey?: string): Promise<{ channelKey: string; changed: boolean; commands: Array<VoxSlashCommand & { id: string }> }>;
    getRegisteredCommands(channelKey?: string): Promise<{ channelKey: string; commands: Array<VoxSlashCommand & { id: string }> }>;

    // --- olay dinleyicileri (onXxx metotlarına alternatif)
    on(event: VoxEventName | (string & {}), fn: (...args: any[]) => any): this;
    off(event: VoxEventName | (string & {}), fn: (...args: any[]) => any): this;

    // --- olaylar: ihtiyacın olanı override et
    onReady?(info: { reconnected: boolean; user: VoxUser }): void;
    onMessage?(text: string, user: VoxUser, roomKey: string, channelKey: string, msg: VoxMessage): void;
    onCommand?(command: string, args: string, roomKey: string, channelKey: string, user: VoxUser, ctx: VoxCommandContext): void;
    onInteraction?(ctx: VoxCommandContext): void;
    onCommandsRegistered?(info: { channelKey: string; changed: boolean; commands: Array<VoxSlashCommand & { id: string }> }): void;
    onMessageEdited?(msg: VoxMessage): void;
    onMessageDeleted?(info: { messageId: string; roomKey: string; senderDbId?: string }): void;
    onSendFailed?(info: { roomKey: string; reason: 'slow_mode' | 'timeout' | (string & {}); waitSeconds?: number }): void;
    onTyping?(info: { roomKey: string; userKey: string; nickname: string }): void;
    onVoiceRoomJoin?(roomKey: string, channelKey: string, user: VoxUser): void;
    onVoiceRoomLeave?(roomKey: string, channelKey: string, user: VoxUser): void;
    onJoinedVoiceRoom?(info: { roomKey: string; roomName: string; channelName: string; raw: any }): void;
    onJoinRoomFailed?(data: any): void;
    onMoved?(info: { roomKey: string; roomName: string; channelKey: string; by: string }): void;
    onKicked?(data: any): void;
    onVoiceReady?(info: { roomKey: string; canSpeak: boolean }): void;
    onVoiceFailed?(info: { roomKey: string; reason: string; error: string }): void;
    onVoiceStart?(info: { source: string; roomKey: string }): void;
    onVoiceEnd?(info: { source: string; roomKey: string; reason: 'finished' | 'stopped' | 'error'; error: string | null }): void;
    onVoiceLeave?(info: { roomKey: string; reason: 'leave' | 'kicked' | 'lost' | 'disconnected' }): void;
    onVoiceSpeakChanged?(info: { roomKey: string; canSpeak: boolean }): void;
    onChannelJoin?(channelKey: string, channelName: string, user: VoxUser): void;
    /** channelJoin'in zengin hâli (katılma zamanı, takma ad, roller, isBot) */
    onMemberJoined?(info: VoxMemberJoined): void;
    /** Ayrılma / atılma / yasaklanma (bot kendisi de olabilir) */
    onMemberLeft?(info: VoxMemberLeft): void;
    /** Bot kanaldan çıkarıldı ya da ayrıldı */
    onRemovedFromChannel?(info: VoxMemberLeft): void;
    /** Görebildiği odalardaki her mesaja eklenen / kaldırılan tepki */
    onReactionAdd?(info: VoxReactionEvent): void;
    onReactionRemove?(info: VoxReactionEvent): void;
    onAddedToChannel?(channelKey: string, channelName: string, by: VoxUser | null): void;
    onChannelUpdated?(info: { channelKey: string }): void;
    onFriendRequest?(user: VoxUser): void;
    onFriendAccepted?(user: VoxUser): void;
    onGroupJoined?(info: { roomKey: string }): void;
    onGroupRemoved?(info: { roomKey: string }): void;
    onGroupMembersChanged?(info: { roomKey: string }): void;
    onGroupUpdated?(info: { roomKey: string }): void;
    onMemberTimedOut?(info: { channelKey: string; userKey: string; moderatorKey: string; seconds: number; expiresAt: any; reason: string }): void;
    onMemberTimeoutRemoved?(info: { channelKey: string; userKey: string; moderatorKey: string }): void;
    onPresence?(info: { userKey: string; status: number; statusText: any; presence: any }): void;
    onServerError?(info: { action: string; message: string }): void;
    onVoiceLocationFound?(roomKey: string, error: string | null): void;
    onDisconnected?(info: { reason: string }): void;
    onReconnected?(info: { count: number }): void;
    onRawEvent?(operation: string, data: any, event: any): void;
    onError?(error: any, where: string): void;
    onStop?(): void;
}

/** Embed kurucusu; sonuç düz VoxEmbed nesnesidir (toJSON). */
export declare class EmbedBuilder {
    constructor(data?: VoxEmbed | { toJSON(): VoxEmbed });
    static from(data: VoxEmbed | { toJSON(): VoxEmbed }): EmbedBuilder;
    readonly data: VoxEmbed;
    setTitle(title: string | null): this;
    setDescription(text: string | null): this;
    setURL(url: string | null): this;
    setUrl(url: string | null): this;
    /** 0xRRGGBB, "#rrggbb", [r, g, b] ya da Colors adı ('Red', 'Voxnup', ...) */
    setColor(color: number | string | [number, number, number] | null): this;
    /** Tarih/ms; boşsa şimdi, null kaldırır */
    setTimestamp(ts?: Date | number | string | null): this;
    setAuthor(author: string | { name: string; url?: string; iconURL?: string; icon_url?: string } | null): this;
    setFooter(footer: string | { text: string; iconURL?: string; icon_url?: string } | null): this;
    setImage(url: string | { url: string } | null): this;
    setThumbnail(url: string | { url: string } | null): this;
    addFields(...fields: Array<{ name: string; value: string; inline?: boolean } | Array<{ name: string; value: string; inline?: boolean }>>): this;
    addField(name: string, value: string, inline?: boolean): this;
    setFields(...fields: Array<{ name: string; value: string; inline?: boolean } | Array<{ name: string; value: string; inline?: boolean }>>): this;
    spliceFields(index: number, deleteCount: number, ...fields: Array<{ name: string; value: string; inline?: boolean }>): this;
    /** Toplam metin uzunluğu (sunucu sınırı tüm embed'ler için 6000) */
    readonly length: number;
    toJSON(): VoxEmbed;
    static Colors: Record<string, number>;
}

export declare const Colors: Record<string, number>;

/** İstemci tarafı hız sınırlayıcı (Bot Manager RateLimiter ile aynı). */
export declare class RateLimiter {
    constructor(options?: { messagesPerWindow?: number; windowSeconds?: number; maxQueuedMessages?: number }, warn?: (message: string) => void);
    readonly pending: number;
    enqueue(send: () => any, counts?: boolean): boolean;
    drain(timeoutMs?: number): Promise<boolean>;
    dispose(): void;
}

export declare class LoginError extends Error {
    status: number;
    /** unauthorized | http_<kod> | network | bad_response | no_session */
    code: string;
}

export declare const Environments: Record<'prod' | 'beta', { apiBaseUrl: string; wsUrl: string }>;
export declare const version: string;
/** Bot Manager v1 adı */
export declare const bots: typeof VoxBot;

declare const _default: {
    VoxBot: typeof VoxBot;
    EmbedBuilder: typeof EmbedBuilder;
    Colors: typeof Colors;
    RateLimiter: typeof RateLimiter;
    LoginError: typeof LoginError;
    Environments: typeof Environments;
    version: string;
    bots: typeof VoxBot;
};
export default _default;
