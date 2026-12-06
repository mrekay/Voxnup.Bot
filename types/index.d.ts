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
export type VoxMessageContent = string | { content?: string; embeds?: VoxEmbedLike[]; files?: VoxFileSource[]; components?: VoxComponentLike[]; replyTo?: string; allowedMentions?: any; tts?: boolean; poll?: VoxPollInput | PollBuilder };

/**
 * Anket girdisi (Bot API v1; yalnız sendMessage / sendDirectMessage). Anket tek başına gider: content, embeds,
 * files, components ve tts ile birlikte verilemez. Soru 1-300, şık 2-10 adet ve 1-55 karakter (Unicode emoji
 * metnin başına eklenir), süre 1 / 4 / 8 / 24 (varsayılan) / 72 / 168 saat. discord.js biçimi de olur.
 */
export interface VoxPollInput {
    question: string | { text: string };
    answers: Array<string | { text: string; emoji?: string | { name?: string; id?: string } }>;
    /** Birden çok şık seçilebilsin (varsayılan false). allowMultiselect de olur. */
    multiple?: boolean;
    allowMultiselect?: boolean;
    /** Saat. duration_hours / duration da olur. */
    durationHours?: 1 | 4 | 8 | 24 | 72 | 168;
}
/** Mesajdaki anket. Bot oy veremez; sayımlar okunduğu andakidir (canlı: onPollVote / onPollVoteRemove). */
export interface VoxPoll {
    question: string;
    /** id 1'den başlar (şık sırası). */
    answers: Array<{ id: number; text: string; count: number }>;
    multiple: boolean;
    durationHours: number;
    expiresAt: string | null;
    /** Erken bitirildiyse ISO zaman. */
    closedAt: string | null;
    /** Oylama bitti mi (erken bitirildi ya da süresi doldu). */
    closed: boolean;
    totalVoters: number;
}
export interface VoxPollVote { messageKey: string; roomKey: string; channelKey: string; userKey: string; answerId: number }
export declare class PollBuilder {
    constructor(data?: Partial<VoxPollInput>);
    setQuestion(question: string): this;
    addAnswers(...answers: Array<string | { text: string; emoji?: string } | Array<string | { text: string; emoji?: string }>>): this;
    setAnswers(...answers: Array<string | { text: string; emoji?: string } | Array<string | { text: string; emoji?: string }>>): this;
    setMultiple(multiple?: boolean): this;
    setAllowMultiselect(multiple?: boolean): this;
    /** Saat: 1, 4, 8, 24, 72 ya da 168. */
    setDuration(hours: number): this;
    setDurationHours(hours: number): this;
    toJSON(): { question: string; answers: Array<{ text: string }>; multiple?: boolean; duration_hours?: number };
}
/** Yanıt içeriği: metin ya da { content, embeds, ephemeral }. ephemeral yalnız slash yanıtında anlamlıdır. */
export type VoxReplyContent = string | { content?: string; embeds?: VoxEmbedLike[]; ephemeral?: boolean };

export interface VoxSendOptions {
    /** En çok 10 embed. Kanal odasında botun "Bağlantı Yerleştir" izni gerekir. */
    embeds?: VoxEmbedLike[];
    /** Dosya ekleri: önce REST ile yüklenir; kanal odasında "Dosya Ekle" izni gerekir. DM'de oda önceden açılmış olmalı. */
    files?: VoxFileSource[];
    /** Düğme / seçim menüsü satırları (Bot API v1) */
    components?: VoxComponentLike[];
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
    edit(text: VoxMessageContent): Promise<VoxSendResult | null>;
    /** Tepki ekler (Bot API v1) */
    react(emoji: string | VoxEmojiInput): Promise<{ changed: boolean }>;
    /** Anket (yoksa null). Bot API v1'de anketli mesajın text'i boştur. */
    poll: VoxPoll | null;
    /** Anketi erken bitirir (Bot API v1). */
    endPoll(): Promise<{ changed: boolean; poll: VoxPoll | null }>;
    /** Düğme / seçim menüsü satırları */
    components: VoxActionRow[];
    /** Yanıtlanan mesajın anahtarı */
    replyTo: string | null;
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

export interface VoxInteractionResult { type: 'reply' | 'followup' | 'defer' | 'update' | 'defer_update' | 'modal' | 'edit' | 'autocomplete'; messageKey: string; message?: VoxMessage | null; }
export interface VoxRole { id: string; name: string; color: string; everyone: boolean; }
export interface VoxRoom { id: string; name: string; type: number; }

/** Slash komutu seçeneği. Zorunlu seçenekler isteğe bağlılardan önce gelir; en çok 25. */
export interface VoxSlashOption {
    /** Küçük harf (Türkçe dahil), rakam, _ ve -; en çok 32 */
    name: string;
    description?: string;
    /** mentionable: üye ya da rol; attachment: dosya (ctx.get → { id, filename, size, content_type, url }) — Bot API v1 */
    type?: 'string' | 'integer' | 'number' | 'boolean' | 'user' | 'role' | 'room' | 'mentionable' | 'attachment';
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
    /** Odanın kanalı (bilinmiyorsa null) */
    channelKey: string | null;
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
 * Bir ses oturumu (kanal başına bir oda). Node'da werift + Opus ile; ses paketleri optionalDependencies
 * (kurulu değilse join, kurulacak paketleri söyleyen bir hatayla reddeder).
 */
export interface VoxVoiceSession {
    /** Aynı kanalda başka odadaysa oraya taşınır; başka kanaldaki odalar etkilenmez (voice.multi_channel). */
    join(roomKey: string, timeoutMs?: number): Promise<{ roomKey: string; canSpeak: boolean; channelKey: string | null }>;
    /** Bu oturumun odasından çıkar. this.voice.leave() bütün odalardan çıkar. */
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
    readonly channelKey: string | null;
}

/**
 * this.voice: varsayılan oturum (son katılınan oda; tek odalı botlar için aynı API) ve kanal başına
 * oturumlar. Sunucu 'voice.multi_channel' desteklemiyorsa bot tek odadadır (yeni katılım öncekini bırakır).
 */
export interface VoxVoice extends VoxVoiceSession {
    /** Kanalın ses oturumu: this.voice.for('kanal').join('oda'), .play(...), .leave() */
    for(channelKey: string): VoxVoiceSession;
    /** Botun bulunduğu bütün ses odaları (katılım sırasıyla). */
    readonly sessions: VoxVoiceState[];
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
    /** Bot API v1: 'auto' (varsayılan; sunucu desteklemiyorsa v0) ya da 'v0' */
    protocol?: 'auto' | 'v0';
    /** Bot API v1 intents */
    intents?: string[];
    /** Sunucu hata metinlerinin dili */
    locale?: 'tr' | 'en' | 'de' | 'ru' | 'az';
    /** hello yanıtı bekleme süresi (ms, varsayılan 5000); dolunca v0 */
    helloTimeoutMs?: number;
    /** Sunucu ilan etse de bu bot için yasak v1 işlemleri (dev.*, admin.*, self.delete zaten yasak) */
    denyOps?: string[];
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
    | 'voiceReady' | 'voiceFailed' | 'voiceStart' | 'voiceEnd' | 'voiceLeave' | 'voiceSpeakChanged'
    | 'component' | 'modalSubmit' | 'autocomplete' | 'memberUpdated' | 'voiceStateUpdate' | 'threadCreate' | 'threadUpdate'
    | 'threadDelete' | 'pinUpdate' | 'commandsChanged' | 'channelInfo' | 'interactionUnknown'
    | 'messagesDeleted' | 'reactionsCleared' | 'presenceUpdate' | 'automodTrigger' | 'auditLogEntry' | 'stageUpdate'
    | 'pollVote' | 'pollVoteRemove' | 'pollEnd';

// ------------------------------------------------------------------ Bot API v1
/** v1 hatası (ops.md §3). code ör. 'missing_permission', 'hierarchy', 'not_found', 'rate_limited', 'not_supported'. */
export declare class VoxApiError extends Error {
    name: 'VoxApiError';
    code: string;
    /** Bekleme önerisi (ms); yoksa null. rate_limited / slow_mode / unavailable'da SDK zaten en çok 3 kez dener. */
    retryAfterMs: number | null;
    retry_after_ms: number | null;
    details: Record<string, any> | null;
    /** İşlem adı (ör. 'member.role_add') */
    op: string | null;
}
export interface VoxApiInfo {
    /** 1: Bot API v1, 0: eski protokol */
    protocol: 0 | 1;
    sessionId: string | null;
    botApiMinor: number | null;
    /** Geliştirici kaydı (developer.voxnup.com) ve onaylı Bot Market ilanı; kayıt yoksa null. */
    application: { id: string; ownerKey: string; marketSlug: string | null } | null;
    intents: string[];
    capabilities: { ops: string[]; events: string[]; features: string[] } | null;
    limits: Record<string, any> | null;
}
export type VoxButtonStyle = 'primary' | 'secondary' | 'success' | 'danger' | 'link';
export interface VoxEmojiInput { name?: string; id?: string; }
export interface VoxButton { type: 'button'; style: VoxButtonStyle; label?: string; custom_id?: string; url?: string; emoji?: VoxEmojiInput; disabled?: boolean; }
export interface VoxSelectOption { label: string; value: string; description?: string; emoji?: VoxEmojiInput; default?: boolean; }
export interface VoxStringSelect { type: 'string_select'; custom_id: string; placeholder?: string; min_values?: number; max_values?: number; disabled?: boolean; options: VoxSelectOption[]; }
export interface VoxTextInput { type: 'text_input'; custom_id: string; label: string; style: 'short' | 'paragraph'; min_length?: number; max_length?: number; required?: boolean; value?: string; placeholder?: string; }
export interface VoxActionRow<T = VoxButton | VoxStringSelect> { type: 'action_row'; components: T[]; }
/** Bileşen: satır, tek bileşen (satıra kendiliğinden konur) ya da kurucu (toJSON). En çok 5 satır, satırda 5 düğme ya da 1 menü. */
export type VoxComponentLike = VoxActionRow | VoxButton | VoxStringSelect | { toJSON(): VoxActionRow | VoxButton | VoxStringSelect };
export interface VoxModal { custom_id: string; title: string; components: Array<VoxActionRow<VoxTextInput> | VoxTextInput | { toJSON(): any }>; }
export type VoxModalLike = VoxModal | { toJSON(): VoxModal };

export declare const ButtonStyle: { Primary: 'primary'; Secondary: 'secondary'; Success: 'success'; Danger: 'danger'; Link: 'link' };
export declare const TextInputStyle: { Short: 'short'; Paragraph: 'paragraph' };
export declare const ComponentType: {
    ActionRow: 'action_row'; Button: 'button'; StringSelect: 'string_select'; TextInput: 'text_input';
    UserSelect: 'user_select'; RoleSelect: 'role_select'; RoomSelect: 'room_select'; MentionableSelect: 'mentionable_select';
};
/** Varlık seçim menüsü: seçenekleri istemci sunucudan alır (kullanıcı / rol / oda / üye + rol). Satırda tek başına durur. */
export interface VoxEntitySelect {
    type: 'user_select' | 'role_select' | 'room_select' | 'mentionable_select';
    custom_id: string; placeholder?: string; min_values?: number; max_values?: number; disabled?: boolean;
    default_values?: Array<{ id: string; type: 'user' | 'role' | 'room' }>;
    /** Yalnız room_select: 'text', 'voice', 'stage'... */
    room_types?: string[];
}
declare class EntitySelectMenuBuilderBase {
    data: VoxEntitySelect;
    setCustomId(id: string): this; setPlaceholder(text: string): this; setMinValues(n: number): this; setMaxValues(n: number): this; setDisabled(disabled?: boolean): this;
    setDefaultValues(list: Array<{ id: string; type: 'user' | 'role' | 'room' }>): this;
    toJSON(): VoxEntitySelect;
}
export declare class UserSelectMenuBuilder extends EntitySelectMenuBuilderBase { constructor(data?: Partial<VoxEntitySelect>); addDefaultUsers(...ids: Array<string | string[]>): this; }
export declare class RoleSelectMenuBuilder extends EntitySelectMenuBuilderBase { constructor(data?: Partial<VoxEntitySelect>); addDefaultRoles(...ids: Array<string | string[]>): this; }
export declare class RoomSelectMenuBuilder extends EntitySelectMenuBuilderBase { constructor(data?: Partial<VoxEntitySelect>); addDefaultRooms(...ids: Array<string | string[]>): this; setRoomTypes(...types: Array<string | string[]>): this; }
export declare class MentionableSelectMenuBuilder extends EntitySelectMenuBuilderBase {
    constructor(data?: Partial<VoxEntitySelect>); addDefaultUsers(...ids: Array<string | string[]>): this; addDefaultRoles(...ids: Array<string | string[]>): this;
}
export declare class ButtonBuilder {
    constructor(data?: Partial<VoxButton>);
    data: VoxButton;
    setCustomId(id: string): this; setLabel(label: string): this; setStyle(style: VoxButtonStyle): this;
    setEmoji(emoji: string | VoxEmojiInput): this; setURL(url: string): this; setUrl(url: string): this; setDisabled(disabled?: boolean): this;
    toJSON(): VoxButton;
}
export declare class StringSelectMenuBuilder {
    constructor(data?: Partial<VoxStringSelect>);
    data: VoxStringSelect;
    setCustomId(id: string): this; setPlaceholder(text: string): this; setMinValues(n: number): this; setMaxValues(n: number): this; setDisabled(disabled?: boolean): this;
    addOptions(...options: Array<VoxSelectOption | VoxSelectOption[]>): this; setOptions(...options: Array<VoxSelectOption | VoxSelectOption[]>): this;
    toJSON(): VoxStringSelect;
}
export declare class TextInputBuilder {
    constructor(data?: Partial<VoxTextInput>);
    data: VoxTextInput;
    setCustomId(id: string): this; setLabel(label: string): this; setStyle(style: 'short' | 'paragraph'): this;
    setMinLength(n: number): this; setMaxLength(n: number): this; setRequired(required?: boolean): this; setValue(v: string): this; setPlaceholder(t: string): this;
    toJSON(): VoxTextInput;
}
export declare class ActionRowBuilder {
    constructor(data?: { components?: any[] });
    components: any[];
    addComponents(...components: any[]): this; setComponents(...components: any[]): this;
    toJSON(): VoxActionRow<any>;
}
export declare class ModalBuilder {
    constructor(data?: Partial<VoxModal>);
    setCustomId(id: string): this; setTitle(title: string): this;
    /** Satırlar ya da doğrudan metin alanları (her biri kendi satırına) */
    addComponents(...components: any[]): this; setComponents(...components: any[]): this;
    toJSON(): VoxModal;
}

/** Düğme, menü, form ve otomatik tamamlama etkileşimi (Bot API v1). */
export interface VoxInteractionContext extends VoxCommandContext {
    type: 'command' | 'component' | 'modal_submit' | 'autocomplete';
    isCommand: boolean; isComponent: boolean; isModalSubmit: boolean; isAutocomplete: boolean;
    /** 'chat' (slash), 'user' / 'message' (bağlam menüsü) */
    commandType: 'chat' | 'user' | 'message' | null;
    subcommand: string | null;
    subcommandGroup: string | null;
    /** Düğme / menü / form custom_id */
    customId: string | null;
    /** Seçim menüsünde seçilenler (varlık menülerinde kimlikler) */
    values: string[];
    /** Varlık menüsünde seçilen kullanıcılar / üyeler / roller / odalar */
    selectedUsers: VoxUser[]; selectedMembers: any[]; selectedRoles: any[]; selectedRooms: any[];
    component: { customId: string; type: string; values: string[]; messageKey: string } | null;
    messageKey: string | null;
    /** Form alanları { custom_id: metin } */
    fields: Record<string, string>;
    field(id: string): string | null;
    /** Otomatik tamamlamada yazılan seçenek */
    focused: { name: string; value: string | number; type: string } | null;
    /** Bağlam menüsü hedefi */
    targetId: string | null;
    targetUser: VoxUser | null;
    targetMember: VoxMember | null;
    targetMessage: VoxMessage | null;
    locale: string;
    readonly acked: boolean; readonly deferred: boolean; readonly replied: boolean;
    reply(content: VoxReplyContent | VoxRichContent, options?: VoxReplyOptions): Promise<VoxInteractionResult | null>;
    followUp(content: VoxReplyContent | VoxRichContent, options?: VoxReplyOptions): Promise<VoxInteractionResult>;
    defer(options?: { ephemeral?: boolean }): Promise<VoxInteractionResult | null>;
    /** Bileşenin mesajını yerinde düzenler (yalnız verilen alanlar) */
    update(content: VoxReplyContent | VoxRichContent): Promise<VoxInteractionResult | null>;
    /** Düğmenin yükleniyor göstergesini kapatır; mesaj değişmez */
    deferUpdate(): Promise<VoxInteractionResult | null>;
    /** Form açar (yalnız ilk yanıt; form gönderimine yanıt olamaz) */
    showModal(modal: VoxModalLike): Promise<VoxInteractionResult | null>;
    editReply(content: VoxReplyContent | VoxRichContent, options?: { messageKey?: string }): Promise<VoxInteractionResult | null>;
    deleteReply(messageKey?: string): Promise<boolean>;
    /** Otomatik tamamlama önerileri (en çok 25, 3 sn içinde) */
    respond(choices: Array<{ name: string; value: string | number } | string>): Promise<VoxInteractionResult | null>;
}
/** Bileşenli içerik */
export type VoxRichContent = { content?: string; embeds?: VoxEmbedLike[]; files?: VoxFileSource[]; components?: VoxComponentLike[]; ephemeral?: boolean; allowedMentions?: any; replyTo?: string };
export type VoxComponentMatch = string | RegExp;
export interface VoxPermissionOverwrite { type: 'role' | 'member'; id: string; allow?: string[]; deny?: string[]; }
export interface VoxRoomInput {
    name?: string; type?: 'text' | 'voice' | 'stage'; categoryKey?: string | null; topic?: string | null;
    slowModeSeconds?: 0 | 5 | 10 | 30 | 60 | 300 | 600 | 1800 | 3600; nsfw?: boolean; userLimit?: number; bitrate?: 64000 | 80000 | 96000;
    permissionOverwrites?: VoxPermissionOverwrite[]; reason?: string;
}
export interface VoxRoleInput { name?: string; color?: number | string; hoist?: boolean; mentionable?: boolean; permissions?: string[]; reason?: string; }
export interface VoxRoleInfo { roleKey: string; id: string; name: string; color: string; colorInt: number; position: number; isEveryone: boolean; hoist: boolean; mentionable: boolean; perms: string[]; raw: any; }
export interface VoxThread { roomKey: string; threadKey: string; parentRoomKey: string; channelKey: string; name: string; locked: boolean; archived: boolean; messageCount: number; ownerKey: string; starterMessageKey: string | null; autoArchiveMinutes: number | null; raw: any; }
export interface VoxInvite { code: string; url: string; channelKey: string; roomKey: string | null; creatorKey: string | null; uses: number; maxUses: number; maxAgeSeconds: number; expiresAt: string | null; createdAt: string | null; raw: any; }
export interface VoxWebhook { webhookKey: string; id: string; channelKey: string; roomKey: string; name: string; avatarUrl: string; creatorKey: string | null; createdAt: string | null; lastUsedAt: string | null; /** token'lı adres; yalnız createWebhook sonucunda */ url: string | null; raw: any; }
export interface VoxAuditEntry { type: string; typeCode: number; userKey: string | null; targetUserKey: string | null; reason: string; data: Record<string, any>; createdAt: string | null; raw: any; }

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
    /** Ad / kullanıcı adı / takma ad başı eşleşen üyeler (Bot API v1). */
    searchMembers(channelKey: string, query: string, limit?: number): Promise<VoxMember[]>;
    /** Kanal emojileri ya da çıkartmaları (Bot API v1). */
    getEmojis(channelKey: string, type?: 'emoji' | 'sticker'): Promise<Array<{ id: string; name: string; type: 'emoji' | 'sticker'; url: string; animated: boolean; created_at: string | null }>>;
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

    // --- Bot API v1 (eski sunucuda bu yöntemler VoxApiError 'not_supported' ile reddeder)
    /** Protokol seçimi: 'auto' (varsayılan; v1 yoksa v0) ya da 'v0' (hello gönderilmez). */
    protocol?: 'auto' | 'v0';
    /** hello intents (varsayılan: channels, members, messages, message_content, dm, reactions, polls, typing, voice, interactions) */
    intents?: string[];
    /** Sunucu hata metinlerinin dili */
    locale?: 'tr' | 'en' | 'de' | 'ru' | 'az';
    /** false: kopunca oturumu sürdürme (resume), baştan hello */
    resume?: boolean;
    /** Bağlantının konuştuğu protokol: 1 ya da 0 */
    readonly apiVersion: 0 | 1;
    readonly apiInfo: VoxApiInfo;
    hasFeature(name: string): boolean;
    /** Ham v1 işlemi (ops.md). Hata: VoxApiError. */
    request<T = any>(op: string, data?: Record<string, any>, options?: { timeoutMs?: number }): Promise<T>;
    /** Düğme / seçim menüsü işleyicisi. match: tam custom_id, "önek" ("önek:..." ile başlayanlar), RegExp ya da yalnız fonksiyon (hepsi). */
    component(match: VoxComponentMatch, handler: (ctx: VoxInteractionContext) => any): this;
    component(handler: (ctx: VoxInteractionContext) => any): this;
    /** Form (modal) gönderimi işleyicisi */
    modal(match: VoxComponentMatch, handler: (ctx: VoxInteractionContext) => any): this;
    modal(handler: (ctx: VoxInteractionContext) => any): this;
    /** Otomatik tamamlama: öneri dizisi döndür ya da ctx.respond(...) */
    autocomplete(command: string, handler: (ctx: VoxInteractionContext) => any): this;
    autocomplete(handler: (ctx: VoxInteractionContext) => any): this;
    /** Bağlam menüsü komutu (sağ tık → Uygulamalar) */
    contextMenu(type: 'user' | 'message', name: string, handler: (ctx: VoxInteractionContext) => any): this;
    contextMenu(type: 'user' | 'message', name: string, options: { ephemeral?: boolean; ownerOnly?: boolean; cooldown?: number; requiredPerms?: string[]; nameLocalizations?: Record<string, string>; allow?(ctx: VoxInteractionContext): boolean }, handler: (ctx: VoxInteractionContext) => any): this;
    react(messageKey: string, emoji: string | VoxEmojiInput): Promise<{ changed: boolean }>;
    unreact(messageKey: string, emoji: string | VoxEmojiInput, userKey?: string): Promise<{ changed: boolean }>;
    /** Tepkileri temizler (Bot API v1; Mesajları Yönet): emoji verilirse yalnız o. */
    clearReactions(messageKey: string, emoji?: string | VoxEmojiInput): Promise<{ changed: boolean }>;
    /** Tepkiyi verenler (Bot API v1). all: bütün sayfalar. */
    getReactionUsers(messageKey: string, emoji: string | VoxEmojiInput, options?: { limit?: number; all?: boolean }): Promise<VoxUser[]>;
    /** Anketi erken bitirir (Bot API v1): botun kendi anketi ya da Mesajları Yönet. Zaten bittiyse changed:false. */
    endPoll(messageKey: string): Promise<{ changed: boolean; poll: VoxPoll | null }>;
    /** Bir şıkka oy verenler (Bot API v1). all: bütün sayfalar. */
    getPollVoters(messageKey: string, answerId: number, options?: { limit?: number; all?: boolean }): Promise<VoxUser[]>;
    /** Toplu silme (Bot API v1; 2–100 mesaj, Mesajları Yönet). Silinen anahtarlar. */
    deleteMessages(roomKey: string, messageKeys: string[], reason?: string): Promise<string[]>;
    muteUser(roomKey: string, userKey: string, on?: boolean): boolean;
    timeoutMember(channelKey: string, userKey: string, seconds: number | null, reason?: string): Promise<VoxMember>;
    addRole(channelKey: string, userKey: string, roleKey: string, reason?: string): Promise<{ changed: boolean }>;
    removeRole(channelKey: string, userKey: string, roleKey: string, reason?: string): Promise<{ changed: boolean }>;
    setNickname(channelKey: string, userKey: string, nickname: string | null, reason?: string): Promise<VoxMember>;
    getRoles(channelKey: string): Promise<VoxRoleInfo[]>;
    createDM(userKey: string): Promise<{ roomKey: string }>;
    getUser(userKey: string): Promise<VoxUser>;
    editProfile(o: { nickname: string }): Promise<VoxUser>;
    createThread(roomKey: string, options?: { name?: string; messageKey?: string; autoArchiveMinutes?: 60 | 1440 | 4320 | 10080; reason?: string }): Promise<VoxThread>;
    editThread(threadKey: string, patch: { name?: string; locked?: boolean; archived?: boolean; autoArchiveMinutes?: number; reason?: string }): Promise<VoxThread>;
    deleteThread(threadKey: string, reason?: string): Promise<any>;
    joinThread(threadKey: string): Promise<any>;
    leaveThread(threadKey: string): Promise<any>;
    getThreads(target: string | { channelKey: string }, options?: { archived?: boolean }): Promise<VoxThread[]>;
    createRoom(channelKey: string, room: VoxRoomInput): Promise<any>;
    editRoom(roomKey: string, patch: VoxRoomInput): Promise<any>;
    deleteRoom(roomKey: string, reason?: string): Promise<any>;
    createCategory(channelKey: string, name: string, reason?: string): Promise<{ categoryKey: string; name: string; position: number; raw: any }>;
    editCategory(categoryKey: string, name: string, reason?: string): Promise<{ categoryKey: string; name: string; position: number; raw: any }>;
    deleteCategory(categoryKey: string, reason?: string): Promise<any>;
    setPermissionOverwrite(target: string | { roomKey: string } | { categoryKey: string }, overwrite: VoxPermissionOverwrite, reason?: string): Promise<any>;
    deletePermissionOverwrite(target: string | { roomKey: string } | { categoryKey: string }, type: 'role' | 'member', id: string, reason?: string): Promise<any>;
    createRole(channelKey: string, role: VoxRoleInput): Promise<VoxRoleInfo>;
    editRole(channelKey: string, roleKey: string, patch: VoxRoleInput): Promise<VoxRoleInfo>;
    deleteRole(channelKey: string, roleKey: string, reason?: string): Promise<any>;
    /** @everyone hariç tüm roller, üstten alta */
    reorderRoles(channelKey: string, roleKeys: string[], reason?: string): Promise<VoxRoleInfo[]>;
    pinMessage(roomKey: string, messageKey: string): Promise<{ changed: boolean }>;
    unpinMessage(roomKey: string, messageKey: string): Promise<{ changed: boolean }>;
    getPins(roomKey: string): Promise<Array<{ messageKey: string; roomKey: string; pinnedBy: string | null; pinnedAt: string | null }>>;
    createInvite(channelKey: string, options?: { roomKey?: string; maxAgeSeconds?: 3600 | 86400 | 604800 | 0; maxUses?: 0 | 1 | 5 | 10 | 25 | 50 | 100; unique?: boolean; reason?: string }): Promise<VoxInvite>;
    getInvites(channelKey: string): Promise<VoxInvite[]>;
    deleteInvite(channelKey: string, code: string, reason?: string): Promise<any>;
    createWebhook(roomKey: string, name?: string, reason?: string): Promise<VoxWebhook>;
    getWebhooks(target: string | { channelKey: string }): Promise<VoxWebhook[]>;
    editWebhook(webhookKey: string, patch: { name?: string; roomKey?: string; reason?: string }): Promise<VoxWebhook>;
    deleteWebhook(webhookKey: string, reason?: string): Promise<any>;
    getAuditLog(channelKey: string, options?: { type?: string; userKey?: string; limit?: number; cursor?: string }): Promise<{ entries: VoxAuditEntry[]; next: string | null }>;
    onComponent?(ctx: VoxInteractionContext): void;
    onModalSubmit?(ctx: VoxInteractionContext): void;
    onAutocomplete?(ctx: VoxInteractionContext): void;
    onMemberUpdated?(member: VoxMember, info: { moderatorKey: string | null }): void;
    onVoiceStateUpdate?(state: { userKey: string; channelKey: string; roomKey: string | null; selfMute: boolean; selfDeaf: boolean; serverMute: boolean; serverDeaf: boolean; streaming: boolean; member: VoxMember | null; raw: any }): void;
    onThreadCreate?(thread: VoxThread): void;
    onThreadUpdate?(thread: VoxThread): void;
    onThreadDelete?(info: { threadKey: string; parentRoomKey: string; channelKey: string }): void;
    onPinUpdate?(info: { channelKey: string; roomKey: string; messageKey: string; pinned: boolean }): void;
    /** Toplu silme (Bot API v1; eski onMessageDeleted de mesaj başına çağrılır). */
    onMessagesDeleted?(info: { roomKey: string; channelKey: string; messageKeys: string[] }): void;
    /** Tepkiler temizlendi (emoji null: hepsi). */
    onReactionsCleared?(info: { roomKey: string; channelKey: string; messageKey: string; emoji: { name: string | null; id: string | null } | null }): void;
    /** Ankete oy verildi (intents'te 'polls'; şık başına bir olay). */
    onPollVote?(vote: VoxPollVote): void;
    /** Anket oyu geri alındı (oyunu değiştirende önce bu gelir). */
    onPollVoteRemove?(vote: VoxPollVote): void;
    /** Anket erken bitirildi (süresi kendiliğinden dolunca olay yok: poll.expiresAt). */
    onPollEnd?(info: { messageKey: string; roomKey: string; channelKey: string; endedBy: string | null; poll: VoxPoll | null }): void;
    /** Başkasının durumu (intents'te 'presence'; ayrıcalıklı). */
    onPresenceUpdate?(p: { userKey: string; status: 'online' | 'idle' | 'dnd' | 'offline'; activity: { type: 'playing' | 'listening' | 'custom'; text: string; icon_url?: string } | null }): void;
    /** AutoMod tetiklendi (intents'te 'moderation'). */
    onAutomodTrigger?(x: { channelKey: string; roomKey: string; userKey: string; rule: { id: string; name: string; type: string } | null; matched: string; action: { blocked: boolean; timeoutSeconds: number; alert: boolean }; kind: string | null; content: string }): void;
    /** Yeni denetim kaydı (intents'te 'moderation'; "Denetim Kaydını Görüntüle"). */
    onAuditLogEntry?(entry: { type: string; typeCode: number; userKey: string | null; targetUserKey: string | null; reason: string; data: Record<string, any>; createdAt: string | null }, info: { channelKey: string }): void;
    /** Sahne konuşmacıları / el kaldıranlar değişti. */
    onStageUpdate?(x: { roomKey: string; channelKey: string; speakers: string[]; raisedHands: string[] }): void;
    onCommandsChanged?(info: { channelKey: string }): void;
    onChannelInfo?(channel: VoxChannel): void;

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
    onVoiceReady?(info: { roomKey: string; canSpeak: boolean; channelKey: string | null }): void;
    onVoiceFailed?(info: { roomKey: string; reason: string; error: string; channelKey: string | null }): void;
    onVoiceStart?(info: { source: string; roomKey: string; channelKey: string | null }): void;
    onVoiceEnd?(info: { source: string; roomKey: string; reason: 'finished' | 'stopped' | 'error'; error: string | null; channelKey: string | null }): void;
    onVoiceLeave?(info: { roomKey: string; reason: 'leave' | 'kicked' | 'afk' | 'lost' | 'disconnected'; channelKey: string | null }): void;
    onVoiceSpeakChanged?(info: { roomKey: string; canSpeak: boolean; channelKey: string | null }): void;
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
    VoxApiError: typeof VoxApiError;
    ButtonBuilder: typeof ButtonBuilder;
    ActionRowBuilder: typeof ActionRowBuilder;
    StringSelectMenuBuilder: typeof StringSelectMenuBuilder;
    TextInputBuilder: typeof TextInputBuilder;
    ModalBuilder: typeof ModalBuilder;
    PollBuilder: typeof PollBuilder;
    ButtonStyle: typeof ButtonStyle;
    TextInputStyle: typeof TextInputStyle;
    ComponentType: typeof ComponentType;
};
export default _default;
