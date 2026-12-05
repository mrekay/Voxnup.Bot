// @voxnup/bot/discord — discord.js (v14) uyumluluk modülünün tip tanımları.
// Yalnız desteklenen alt küme tanımlıdır; burada olmayan bir API ya tanımsızdır ya da
// "Voxnup'ta henüz desteklenmiyor: X" hatası fırlatır. Ayrıntı: README "Discord botunu taşıma".
//
// Kimlikler (id) discord.js gibi snowflake metinleridir; her yapının voxnupKey alanı Voxnup anahtarını verir.
import type { VoxBot, VoxBotOptions } from './index';

export type Snowflake = string;
export type Awaitable<T> = T | Promise<T>;
export type PermissionResolvable = bigint | number | string | PermissionsBitField | PermissionResolvable[];

export const version: string;
/** @voxnup/bot sürümü. */
export const voxnupVersion: string;

export class DiscordjsError extends Error {
    code: 'VOXNUP_PERMS_NOT_LOADED' | 'VOXNUP_UNKNOWN_ID' | 'VOXNUP_TIMEOUT' | 'VOXNUP_NOT_CONNECTED' | 'InteractionAlreadyReplied' | 'InteractionNotReplied' | 'MessageEmpty' | 'TokenInvalid' | string;
}
export class DiscordjsTypeError extends TypeError { code: string; }
export class DiscordjsRangeError extends RangeError { code: string; }
/** Voxnup sunucusu isteği reddetti (yetki, hız sınırı, geçersiz veri...). */
export class DiscordAPIError extends Error { code: 'VOXNUP_SERVER'; action: string; status: number; }
/** "Voxnup'ta henüz desteklenmiyor: …" — discord.js'te olup Voxnup'ta karşılığı olmayan API. */
export class VoxnupUnsupportedError extends Error { code: 'VOXNUP_UNSUPPORTED'; feature: string; }

export class Collection<K, V> extends Map<K, V> {
    first(): V | undefined; first(n: number): V[];
    firstKey(): K | undefined; firstKey(n: number): K[];
    last(): V | undefined; last(n: number): V[];
    lastKey(): K | undefined; lastKey(n: number): K[];
    at(i: number): V | undefined; keyAt(i: number): K | undefined;
    random(): V | undefined; randomKey(): K | undefined;
    find(fn: (v: V, k: K, c: this) => unknown): V | undefined;
    findKey(fn: (v: V, k: K, c: this) => unknown): K | undefined;
    filter(fn: (v: V, k: K, c: this) => unknown): Collection<K, V>;
    partition(fn: (v: V, k: K, c: this) => unknown): [Collection<K, V>, Collection<K, V>];
    map<T>(fn: (v: V, k: K, c: this) => T): T[];
    mapValues<T>(fn: (v: V, k: K, c: this) => T): Collection<K, T>;
    some(fn: (v: V, k: K, c: this) => unknown): boolean;
    every(fn: (v: V, k: K, c: this) => unknown): boolean;
    reduce<T>(fn: (acc: T, v: V, k: K, c: this) => T, initial?: T): T;
    each(fn: (v: V, k: K, c: this) => void): this;
    tap(fn: (c: this) => void): this;
    sweep(fn: (v: V, k: K, c: this) => unknown): number;
    ensure(key: K, fn: (key: K, c: this) => V): V;
    hasAll(...keys: K[]): boolean; hasAny(...keys: K[]): boolean;
    clone(): Collection<K, V>; concat(...c: Collection<K, V>[]): Collection<K, V>;
    sort(compare?: (a: V, b: V, ak: K, bk: K) => number): this;
    toJSON(): V[];
}

export class EventEmitter {
    on(event: string, fn: (...args: any[]) => Awaitable<void>): this;
    once(event: string, fn: (...args: any[]) => Awaitable<void>): this;
    off(event: string, fn: (...args: any[]) => Awaitable<void>): this;
    removeListener(event: string, fn: (...args: any[]) => Awaitable<void>): this;
    removeAllListeners(event?: string): this;
    emit(event: string, ...args: any[]): boolean;
    listenerCount(event: string): number;
}

// ------------------------------------------------------------------ sabitler
export const GatewayIntentBits: Record<'Guilds' | 'GuildMembers' | 'GuildModeration' | 'GuildBans' | 'GuildEmojisAndStickers' | 'GuildExpressions' | 'GuildIntegrations' | 'GuildWebhooks' | 'GuildInvites' | 'GuildVoiceStates' | 'GuildPresences' | 'GuildMessages' | 'GuildMessageReactions' | 'GuildMessageTyping' | 'DirectMessages' | 'DirectMessageReactions' | 'DirectMessageTyping' | 'MessageContent' | 'GuildScheduledEvents' | 'AutoModerationConfiguration' | 'AutoModerationExecution' | 'GuildMessagePolls' | 'DirectMessagePolls', number>;
export class IntentsBitField { constructor(bits?: any); bitfield: number; has(b: any): boolean; add(...b: any[]): this; static Flags: typeof GatewayIntentBits; }
export const Partials: Record<'User' | 'Channel' | 'GuildMember' | 'Message' | 'Reaction' | 'GuildScheduledEvent' | 'ThreadMember' | 'Poll' | 'PollAnswer', number>;
export const Events: {
    readonly ClientReady: 'clientReady'; readonly Ready: 'ready';
    readonly MessageCreate: 'messageCreate'; readonly MessageUpdate: 'messageUpdate'; readonly MessageDelete: 'messageDelete';
    readonly MessageReactionAdd: 'messageReactionAdd'; readonly InteractionCreate: 'interactionCreate';
    readonly GuildCreate: 'guildCreate'; readonly GuildMemberAdd: 'guildMemberAdd'; readonly VoiceStateUpdate: 'voiceStateUpdate';
    readonly TypingStart: 'typingStart'; readonly Error: 'error'; readonly Warn: 'warn'; readonly Debug: 'debug';
    readonly ShardDisconnect: 'shardDisconnect'; readonly ShardResume: 'shardResume'; readonly ShardReady: 'shardReady';
    readonly MessageReactionRemove: 'messageReactionRemove'; readonly PresenceUpdate: 'presenceUpdate';
    /** Tanımlı ama Voxnup'ta üretilmez: */
    readonly GuildMemberRemove: 'guildMemberRemove'; readonly GuildDelete: 'guildDelete'; readonly ChannelCreate: 'channelCreate'; readonly ChannelDelete: 'channelDelete';
};
export const ChannelType: Record<'GuildText' | 'DM' | 'GuildVoice' | 'GroupDM' | 'GuildCategory' | 'GuildAnnouncement' | 'AnnouncementThread' | 'PublicThread' | 'PrivateThread' | 'GuildStageVoice' | 'GuildDirectory' | 'GuildForum' | 'GuildMedia', number>;
export const ApplicationCommandType: Record<'ChatInput' | 'User' | 'Message' | 'PrimaryEntryPoint', number>;
export const ApplicationCommandOptionType: Record<'Subcommand' | 'SubcommandGroup' | 'String' | 'Integer' | 'Boolean' | 'User' | 'Channel' | 'Role' | 'Mentionable' | 'Number' | 'Attachment', number>;
export const InteractionType: Record<'Ping' | 'ApplicationCommand' | 'MessageComponent' | 'ApplicationCommandAutocomplete' | 'ModalSubmit', number>;
export const MessageFlags: Record<'Crossposted' | 'IsCrosspost' | 'SuppressEmbeds' | 'SourceMessageDeleted' | 'Urgent' | 'HasThread' | 'Ephemeral' | 'Loading' | 'FailedToMentionSomeRolesInThread' | 'SuppressNotifications' | 'IsVoiceMessage' | 'IsComponentsV2', number>;
export const MessageType: Record<'Default' | 'Reply' | 'ChatInputCommand', number>;
export const ActivityType: Record<'Playing' | 'Streaming' | 'Listening' | 'Watching' | 'Custom' | 'Competing', number>;
export const PresenceUpdateStatus: Record<'Online' | 'DoNotDisturb' | 'Idle' | 'Invisible' | 'Offline', string>;
export const InteractionContextType: Record<'Guild' | 'BotDM' | 'PrivateChannel', number>;
export const ApplicationIntegrationType: Record<'GuildInstall' | 'UserInstall', number>;
export const Colors: Record<string, number>;
export const ButtonStyle: Record<string, number>;
export const TextInputStyle: Record<string, number>;
export function resolveColor(c: number | string | [number, number, number]): number;

export const PermissionFlagsBits: Record<'CreateInstantInvite' | 'KickMembers' | 'BanMembers' | 'Administrator' | 'ManageChannels' | 'ManageGuild' | 'AddReactions' | 'ViewAuditLog' | 'PrioritySpeaker' | 'Stream' | 'ViewChannel' | 'SendMessages' | 'SendTTSMessages' | 'ManageMessages' | 'EmbedLinks' | 'AttachFiles' | 'ReadMessageHistory' | 'MentionEveryone' | 'UseExternalEmojis' | 'ViewGuildInsights' | 'Connect' | 'Speak' | 'MuteMembers' | 'DeafenMembers' | 'MoveMembers' | 'UseVAD' | 'ChangeNickname' | 'ManageNicknames' | 'ManageRoles' | 'ManageWebhooks' | 'ManageGuildExpressions' | 'ManageEmojisAndStickers' | 'UseApplicationCommands' | 'RequestToSpeak' | 'ManageEvents' | 'ManageThreads' | 'CreatePublicThreads' | 'CreatePrivateThreads' | 'UseExternalStickers' | 'SendMessagesInThreads' | 'UseEmbeddedActivities' | 'ModerateMembers' | 'ViewCreatorMonetizationAnalytics' | 'UseSoundboard' | 'CreateGuildExpressions' | 'CreateEvents' | 'UseExternalSounds' | 'SendVoiceMessages' | 'SendPolls' | 'UseExternalApps', bigint>;
/** Discord izin adı → Voxnup kanal izni. Burada olmayan izinler yalnız yöneticilerde (ve herkese açık birkaç izinde) true döner. */
export const PERM_TO_VOXNUP: Readonly<Record<string, string>>;

export class PermissionsBitField {
    constructor(bits?: PermissionResolvable);
    bitfield: bigint;
    /** Yönetici (Administrator) varsayılan olarak her izni kapsar (checkAdmin=false ile kapatılır). */
    has(p: PermissionResolvable, checkAdmin?: boolean): boolean;
    any(p: PermissionResolvable, checkAdmin?: boolean): boolean;
    missing(p: PermissionResolvable, checkAdmin?: boolean): string[];
    toArray(): string[];
    serialize(): Record<string, boolean>;
    equals(p: PermissionResolvable): boolean;
    add(...p: PermissionResolvable[]): this;
    remove(...p: PermissionResolvable[]): this;
    static Flags: typeof PermissionFlagsBits;
    static All: bigint;
    static resolve(p: PermissionResolvable): bigint;
    /** Voxnup getMemberPerms sonucundan izin alanı (sahip/yönetici: tümü). */
    static fromVoxnup(r: { isOwner?: boolean; isAdmin?: boolean; isMember?: boolean; perms?: string[] }): PermissionsBitField;
    /** Slash komutu kısıtı: Voxnup tek izin destekler (Administrator, 0 ya da karşılıksız izin → 'administrator', uyarıyla). */
    static toVoxnupPerm(p: PermissionResolvable, warn?: (message: string) => void): string;
    /** Voxnup izin adı → Discord izin bitleri. */
    static fromVoxnupPerm(name: string): bigint;
}

// ------------------------------------------------------------------ biçim
export function bold(s: string): string;
export function italic(s: string): string;
export function strikethrough(s: string): string;
export function spoiler(s: string): string;
export function inlineCode(s: string): string;
export function codeBlock(content: string): string;
export function codeBlock(lang: string, content: string): string;
export function userMention(id: Snowflake): string;
export function channelMention(id: Snowflake): string;
export function roleMention(id: Snowflake): string;
/** Discord biçimi "[metin](adres)"; gönderilirken Voxnup'ta "metin (adres)" olur. */
export function hyperlink(text: string, url: string): string;
export function underline(s: string): string;
export function quote(s: string): string;
export function blockQuote(s: string): string;
export function time(d?: Date | number, style?: string): string;
export const TimestampStyles: Record<string, string>;
export function heading(s: string, level?: 1 | 2 | 3): string;
export function subtext(s: string): string;
export function hideLinkEmbed(url: string): string;
export function formatEmoji(id: Snowflake, animated?: boolean): string;
export function chatInputApplicationCommandMention(name: string, id: Snowflake): string;
export function unorderedList(items: string[]): string;
export function orderedList(items: string[]): string;
export function escapeMarkdown(s: string, options?: object): string;
/** discord.js komut tanımının Voxnup karşılığı (önizleme/test için). */
export function toVoxnupCommand(c: SlashCommandBuilder | object, warn?: (message: string) => void): { name: string; description: string; options: any[]; required_perm?: string };

// ------------------------------------------------------------------ embed
export interface APIEmbed {
    title?: string; description?: string; url?: string; color?: number; timestamp?: string;
    author?: { name: string; url?: string; icon_url?: string };
    footer?: { text: string; icon_url?: string };
    image?: { url: string }; thumbnail?: { url: string };
    fields?: { name: string; value: string; inline?: boolean }[];
}
export class EmbedBuilder {
    constructor(data?: APIEmbed);
    data: APIEmbed;
    setTitle(t: string | null): this; setDescription(t: string | null): this; setURL(u: string | null): this;
    setColor(c: number | string | [number, number, number] | null): this;
    setAuthor(a: { name: string; url?: string; iconURL?: string } | null): this;
    setFooter(f: { text: string; iconURL?: string } | null): this;
    setTimestamp(t?: Date | number | null): this;
    setThumbnail(u: string | null): this;
    setImage(u: string | null): this;
    addFields(...f: { name: string; value: string; inline?: boolean }[] | { name: string; value: string; inline?: boolean }[][]): this;
    setFields(...f: { name: string; value: string; inline?: boolean }[]): this;
    spliceFields(index: number, deleteCount: number, ...f: { name: string; value: string; inline?: boolean }[]): this;
    toJSON(): APIEmbed;
    static from(other: APIEmbed | EmbedBuilder): EmbedBuilder;
}

// ------------------------------------------------------------------ komut kurucuları
declare class OptionBuilder {
    setName(n: string): this; setDescription(d: string): this; setRequired(r?: boolean): this;
    setNameLocalizations(x: any): this; setDescriptionLocalizations(x: any): this;
    addChoices(...c: { name: string; value: string | number }[]): this; setChoices(...c: { name: string; value: string | number }[]): this;
    setMinValue(v: number): this; setMaxValue(v: number): this; setMinLength(v: number): this; setMaxLength(v: number): this;
    /** true verilirse hata (otomatik tamamlama yok). */
    setAutocomplete(on: boolean): this;
    setChannelTypes(...t: number[]): this;
    toJSON(): object;
}
export class SlashCommandStringOption extends OptionBuilder { }
export class SlashCommandIntegerOption extends OptionBuilder { }
export class SlashCommandNumberOption extends OptionBuilder { }
export class SlashCommandBooleanOption extends OptionBuilder { }
export class SlashCommandUserOption extends OptionBuilder { }
export class SlashCommandRoleOption extends OptionBuilder { }
/** Voxnup'ta oda (room) seçeneği. */
export class SlashCommandChannelOption extends OptionBuilder { }

export class SlashCommandBuilder {
    name: string; description: string; options: OptionBuilder[]; default_member_permissions?: string | null;
    setName(n: string): this; setDescription(d: string): this;
    setNameLocalizations(x: any): this; setDescriptionLocalizations(x: any): this;
    addStringOption(fn: SlashCommandStringOption | ((o: SlashCommandStringOption) => SlashCommandStringOption)): this;
    addIntegerOption(fn: SlashCommandIntegerOption | ((o: SlashCommandIntegerOption) => SlashCommandIntegerOption)): this;
    addNumberOption(fn: SlashCommandNumberOption | ((o: SlashCommandNumberOption) => SlashCommandNumberOption)): this;
    addBooleanOption(fn: SlashCommandBooleanOption | ((o: SlashCommandBooleanOption) => SlashCommandBooleanOption)): this;
    addUserOption(fn: SlashCommandUserOption | ((o: SlashCommandUserOption) => SlashCommandUserOption)): this;
    addRoleOption(fn: SlashCommandRoleOption | ((o: SlashCommandRoleOption) => SlashCommandRoleOption)): this;
    addChannelOption(fn: SlashCommandChannelOption | ((o: SlashCommandChannelOption) => SlashCommandChannelOption)): this;
    /** Desteklenmez (hata fırlatır). */
    addSubcommand(fn: any): never; addSubcommandGroup(fn: any): never; addMentionableOption(fn: any): never; addAttachmentOption(fn: any): never;
    /** Voxnup'ta tek izne çevrilir (bkz. PermissionsBitField.toVoxnupPerm). */
    setDefaultMemberPermissions(p: PermissionResolvable | null): this;
    setDMPermission(on: boolean): this; setContexts(...c: any[]): this; setIntegrationTypes(...t: any[]): this; setNSFW(on: boolean): this;
    toJSON(): object;
}

/** Desteklenmez: oluşturulunca "Voxnup'ta henüz desteklenmiyor" hatası fırlatır (mesaj bileşenleri yakında Voxnup'ın kendi özelliği olarak gelecek). */
export class ActionRowBuilder<T = any> { constructor(...a: any[]); }
export class ButtonBuilder { constructor(...a: any[]); }
export class StringSelectMenuBuilder { constructor(...a: any[]); }
export class UserSelectMenuBuilder { constructor(...a: any[]); }
export class RoleSelectMenuBuilder { constructor(...a: any[]); }
export class ChannelSelectMenuBuilder { constructor(...a: any[]); }
export class ModalBuilder { constructor(...a: any[]); }
export class TextInputBuilder { constructor(...a: any[]); }
/** Gönderilecek dosya: yol, adres, data: adresi ya da Buffer (akış yok). Açıklama/spoiler yok sayılır. */
export class AttachmentBuilder {
    constructor(attachment: string | Uint8Array, data?: { name?: string; description?: string });
    attachment: string | Uint8Array; name?: string; description?: string;
    setFile(attachment: string | Uint8Array, name?: string): this; setName(name: string): this;
    setDescription(d: string): this; setSpoiler(s?: boolean): this; toJSON(): any;
}
/** Gelen dosya eki; url Voxnup CDN adresi. */
export class Attachment { id: Snowflake; name: string; size: number; contentType: string | null; url: string; proxyURL: string; readonly spoiler: false; }
export type AttachmentPayload = string | Uint8Array | AttachmentBuilder | { attachment: string | Uint8Array; name?: string; contentType?: string };
export class ContextMenuCommandBuilder { constructor(...a: any[]); }
export class WebhookClient { constructor(...a: any[]); }

// ------------------------------------------------------------------ yapılar
export type MessageOptions = string | {
    content?: string; embeds?: (EmbedBuilder | APIEmbed)[];
    /** Alıntılı yanıt (aynı odadaki mesaj). */ reply?: { messageReference: Message | Snowflake; failIfNotExists?: boolean };
    /** Yok sayılır. */ allowedMentions?: any; /** Voxnup "/tts" ile sesli okunur. */ tts?: boolean;
    /** En çok 10 dosya, her biri 50 MB (kanal odasında "Dosya Ekle" izni). */ files?: AttachmentPayload[];
    /** Desteklenmez: boş değilse hata. */ components?: any[]; attachments?: any[]; poll?: any; stickers?: any[];
};
export type InteractionReplyOptions = MessageOptions | {
    content?: string; embeds?: (EmbedBuilder | APIEmbed)[]; ephemeral?: boolean; flags?: number | string | (number | string)[];
    fetchReply?: boolean; withResponse?: boolean;
};

export class User {
    readonly client: Client;
    id: Snowflake; /** Voxnup kullanıcı anahtarı. */ readonly voxnupKey: string; username: string; globalName: string | null; bot: boolean; system: boolean; discriminator: '0'; avatar: string | null;
    readonly displayName: string; readonly tag: string; readonly partial: false;
    avatarURL(): string | null; displayAvatarURL(): string;
    /** "<@id>"; gönderilirken "@kullanıcıadı" olur. */
    toString(): string;
    equals(u: User): boolean; fetch(): Promise<this>;
    /** Özel mesaj. */
    send(o: MessageOptions): Promise<Message>;
    createDM(): Promise<TextChannel>;
}
export class ClientUser extends User {
    setActivity(name?: string, options?: { type?: number; url?: string; state?: string }): any;
    /** status: online | idle | dnd | invisible → Voxnup durumu; activities[0].name → Voxnup etkinlik metni. */
    setPresence(p: { status?: 'online' | 'idle' | 'dnd' | 'invisible' | 'offline'; activities?: { name: string; type?: number; state?: string }[] }): any;
    setStatus(s: 'online' | 'idle' | 'dnd' | 'invisible' | 'offline'): any;
    /** Buffer, dosya yolu, adres ya da base64; null avatarı kaldırır. */ setAvatar(a: any): Promise<this>;
    /** Desteklenmez. */ setUsername(n: string): Promise<never>;
}
export class Role {
    id: Snowflake; readonly voxnupKey: string; name: string; color: number; readonly hexColor: string; guild: Guild | null; hoist: boolean;
    /** Voxnup rol sırası (büyük olan üstte; @everyone 0). */ readonly position: number;
    readonly permissions: PermissionsBitField;
    /** Önbellekteki (yüklenmiş) üyelerden bu role sahip olanlar. */ readonly members: Collection<Snowflake, GuildMember>;
    comparePositionTo(role: Role | Snowflake): number;
    toString(): string;
}
export class GuildBan { guild: Guild; user: User; reason: string | null; partial: boolean; fetch(): Promise<this>; }

/** Discord sunucusu = Voxnup kanalı. */
export class Guild {
    readonly client: Client;
    id: Snowflake; /** Voxnup kanal anahtarı. */ readonly voxnupKey: string; name: string | null; available: boolean;
    description: string | null; joinedTimestamp: number | null; readonly joinedAt: Date | null;
    /** Kanal bilgisi hazır olunca (ready öncesi yüklenir). */
    readonly memberCount: number; readonly ownerId: Snowflake | null;
    readonly afkChannelId: Snowflake | null; readonly afkChannel: TextChannel | null; readonly afkTimeout: number;
    /** Karşılama odası */ readonly systemChannelId: Snowflake | null; readonly systemChannel: TextChannel | null;
    members: {
        cache: Collection<Snowflake, GuildMember>; readonly me: GuildMember | null;
        /** Üye listesi ("Kanal Bilgilerini Görüntüle" izni; sayfalar sırayla çekilir). query yüklenen listede aranır. */
        fetch(options?: { limit?: number; query?: string; force?: boolean }): Promise<Collection<Snowflake, GuildMember>>;
        fetch(options: { user: (Snowflake | User)[] }): Promise<Collection<Snowflake, GuildMember>>;
        /** Tek üye: kayıt (takma ad, katılma, roller) ve yetkiler yüklü. */
        fetch(id: Snowflake | User | { user: Snowflake | User; force?: boolean }): Promise<GuildMember>;
        fetchMe(): Promise<GuildMember>;
        list(options?: { limit?: number }): Promise<Collection<Snowflake, GuildMember>>;
        kick(user: Snowflake | User | GuildMember, reason?: string): Promise<User | GuildMember>;
        ban(user: Snowflake | User | GuildMember, options?: { reason?: string; deleteMessageSeconds?: number }): Promise<User>;
        unban(user: Snowflake | User, reason?: string): Promise<User>;
    };
    /** Yasaklar ("Üyeleri Engelle" izni). */
    bans: {
        cache: Collection<Snowflake, GuildBan>;
        fetch(): Promise<Collection<Snowflake, GuildBan>>;
        fetch(user: Snowflake | User | { user: Snowflake | User }): Promise<GuildBan>;
        create(user: Snowflake | User | GuildMember, options?: { reason?: string; deleteMessageSeconds?: number }): Promise<User>;
        remove(user: Snowflake | User, reason?: string): Promise<User>;
    };
    channels: {
        cache: Collection<Snowflake, TextChannel | VoiceChannel | CategoryChannel | ThreadChannel>;
        fetch(): Promise<Collection<Snowflake, TextChannel | VoiceChannel | CategoryChannel | ThreadChannel>>;
        fetch(id: Snowflake): Promise<TextChannel>;
        fetchActiveThreads(): Promise<{ threads: Collection<Snowflake, ThreadChannel>; members: Collection<Snowflake, never> }>;
    };
    roles: {
        cache: Collection<Snowflake, Role>; readonly everyone: Role; readonly highest: Role;
        fetch(): Promise<Collection<Snowflake, Role>>; fetch(id: Snowflake): Promise<Role | null>;
    };
    commands: ApplicationCommandManager;
    iconURL(): string | null; bannerURL(): string | null; toString(): string;
    /** Kanal bilgisini (odalar, roller, üye sayısı) sunucudan yeniler. */
    fetch(): Promise<this>;
    fetchOwner(): Promise<GuildMember>;
}

export class GuildMember {
    readonly client: Client;
    guild: Guild; user: User; id: Snowflake; /** Kanal takma adı */ nickname: string | null; pending: boolean;
    joinedTimestamp: number | null; readonly joinedAt: Date | null;
    readonly displayName: string; readonly displayColor: number; readonly displayHexColor: string;
    /** Üye kaydı yüklüyse (members.fetch, olaylar) rolleri; salt okunur. */
    readonly roles: { cache: Collection<Snowflake, Role>; readonly highest: Role; readonly hoist: Role | null; readonly color: Role | null; has(id: Snowflake | Role): boolean; resolve(id: Snowflake | Role): Role | null };
    /** İzin + rol sırası (kanal bilgisi ve üye kaydı yüklü olmalı). */
    readonly kickable: boolean; readonly bannable: boolean; readonly manageable: boolean; readonly moderatable: boolean;
    /** Kanaldan atar ("Üyeleri At" izni, üst rol). */
    kick(reason?: string): Promise<this>;
    /** Kanaldan yasaklar ("Üyeleri Engelle" izni, üst rol). */
    ban(options?: { reason?: string; deleteMessageSeconds?: number }): Promise<this>;
    /** Senkron. Komut gibi mesajlarda ve etkileşimlerde önceden yüklenir; değilse önce await member.fetch(). */
    readonly permissions: PermissionsBitField;
    readonly voice: VoiceState;
    /** Yetkileri sunucudan yükler. */
    fetch(): Promise<this>;
    /** Voxnup zaman aşımı (60 sn – 7 gün); null kaldırır. */
    timeout(ms: number | null, reason?: string): Promise<this>;
    disableCommunicationUntil(until: Date | number | null, reason?: string): Promise<this>;
    permissionsIn(ch: any): PermissionsBitField;
    send(o: MessageOptions): Promise<Message>;
    displayAvatarURL(): string; avatarURL(): string | null; toString(): string;
}

export class VoiceState {
    readonly client: Client;
    member: GuildMember; id: Snowflake; guild: Guild | null; channelId: Snowflake | null;
    readonly channel: TextChannel | null;
    setChannel(ch: Snowflake | TextChannel | null): Promise<GuildMember>;
    disconnect(): Promise<GuildMember>;
    setDeaf(on?: boolean): Promise<GuildMember>;
    setMute(on?: boolean): Promise<GuildMember>;
}

/** Discord kanalı = Voxnup odası. Metin, ses, DM ve konu başlıkları. */
export class BaseChannel {
    readonly client: Client;
    id: Snowflake; /** Voxnup oda anahtarı. */ readonly voxnupKey: string; type: number; name: string | null; guildId: Snowflake | null; readonly guild: Guild | null;
    recipient?: User;
    isTextBased(): boolean; isVoiceBased(): boolean; isDMBased(): boolean; isThread(): boolean; isSendable(): boolean; inGuild(): boolean;
    toString(): string; fetch(): Promise<this>;
    send(o: MessageOptions): Promise<Message>;
    sendTyping(): Promise<void>;
    messages: {
        cache: Collection<Snowflake, Message>;
        /** Tek mesaj (önbellekte yoksa sunucudan). */
        fetch(id: Snowflake | { message: Snowflake; force?: boolean }): Promise<Message>;
        /** Geçmiş (en yeniden eskiye; limit en çok 100). Odayı görme + "Mesaj Geçmişini Oku" izni. */
        fetch(options: { limit?: number; before?: Snowflake; after?: Snowflake; around?: Snowflake }): Promise<Collection<Snowflake, Message>>;
        delete(id: Snowflake | Message): Promise<void>;
    };
    /** Kanal bilgisi yüklüyse: kategori, sıra, konu, yavaş mod. */
    readonly parentId: Snowflake | null; readonly parent: CategoryChannel | TextChannel | null; readonly position: number; readonly topic: string | null;
    readonly nsfw: boolean; readonly rateLimitPerUser: number;
    /** Botun bu odadaki Voxnup izinleri (oda katmanları uygulanmış). */
    readonly voxnupPerms: string[] | null;
    /** Sayı: bu oturumda görülen son N mesaj. */
    bulkDelete(messages: number | Message[] | Collection<Snowflake, Message> | Snowflake[]): Promise<Collection<Snowflake, Message | Snowflake>>;
    permissionsFor(member: GuildMember): PermissionsBitField;
}
export class TextChannel extends BaseChannel { }
export class VoiceChannel extends BaseChannel { readonly userLimit: number; readonly joinable: boolean; readonly speakable: boolean; }
export class CategoryChannel extends BaseChannel { readonly children: { cache: Collection<Snowflake, TextChannel | VoiceChannel> }; }
export class ThreadChannel extends BaseChannel { readonly parent: TextChannel | null; locked: boolean; messageCount: number | null; }
export class DMChannel extends BaseChannel { recipientId: Snowflake | null; }

export class MessageMentions {
    users: Collection<Snowflake, User>; members: Collection<Snowflake, GuildMember> | null;
    roles: Collection<Snowflake, Role>; channels: Collection<Snowflake, TextChannel>;
    everyone: boolean; repliedUser: null;
    has(target: Snowflake | User | GuildMember | Role, options?: { ignoreEveryone?: boolean; ignoreRoles?: boolean }): boolean;
}

export class Message {
    readonly client: Client;
    id: Snowflake; /** Voxnup mesaj anahtarı. */ readonly voxnupKey: string; channelId: Snowflake; guildId: Snowflake | null;
    content: string; author: User; member: GuildMember | null; webhookId: Snowflake | null; system: boolean;
    createdTimestamp: number; editedTimestamp: number | null; tts: boolean; pinned: false; type: number;
    mentions: MessageMentions; embeds: Embed[]; reactions: { cache: Collection<string, MessageReaction> }; components: []; attachments: Collection<Snowflake, Attachment>; stickers: Collection<Snowflake, never>;
    reference: { messageId: Snowflake; channelId: Snowflake; guildId: Snowflake | null } | null;
    readonly channel: TextChannel; readonly guild: Guild | null; readonly createdAt: Date; readonly editedAt: Date | null;
    readonly editable: boolean; readonly deletable: boolean; readonly partial: boolean; readonly cleanContent: string;
    inGuild(): boolean;
    /** Aynı odaya bu mesajı alıntılayan yanıt. */
    reply(o: MessageOptions): Promise<Message>;
    /** Emoji Voxnup kimliği biliniyorsa (biri o emojiyle tepki verdiyse) tepki ekler. */
    react(emoji: string | { id?: Snowflake | null; name?: string | null }): Promise<MessageReaction>;
    /** Yalnız botun kendi mesajları. */
    edit(o: MessageOptions): Promise<Message>;
    delete(): Promise<this>;
    /** Kısmi mesajı sunucudan tamamlar (force: yeniden okur). */
    fetch(force?: boolean): Promise<this>;
    fetchReference(): Promise<Message>;
}

export class MessageReaction {
    message: Message; emoji: { name: string; id: string | null; animated: boolean }; count: number | null; me: boolean;
    readonly partial: boolean; fetch(): Promise<this>;
    users: { cache: Collection<Snowflake, User>; remove(user?: User | Snowflake): Promise<MessageReaction> };
}
export class Typing { channel: TextChannel; user: User; member: GuildMember | null; startedTimestamp: number; readonly guild: Guild | null; inGuild(): boolean; }

export class ApplicationCommand { id: Snowflake; name: string; description: string; guildId: Snowflake | null; options: any[]; }
export class ApplicationCommandManager {
    cache: Collection<Snowflake, ApplicationCommand>;
    /** Toplu kayıt (listede olmayanlar silinir). guildId = kanal anahtarı (yalnız o kanalda). Bağlantı kurulana kadar bekler. */
    set(commands: (SlashCommandBuilder | object)[], guildId?: Snowflake): Promise<Collection<Snowflake, ApplicationCommand>>;
    fetch(options?: { guildId?: Snowflake; id?: Snowflake }): Promise<Collection<Snowflake, ApplicationCommand>>;
    fetch(id: Snowflake, options?: { guildId?: Snowflake }): Promise<ApplicationCommand | null>;
    create(command: SlashCommandBuilder | object, guildId?: Snowflake): Promise<ApplicationCommand>;
    edit(id: Snowflake, command: SlashCommandBuilder | object, guildId?: Snowflake): Promise<Collection<Snowflake, ApplicationCommand>>;
    delete(id: Snowflake, guildId?: Snowflake): Promise<ApplicationCommand | null>;
}

export class CommandInteractionOptionResolver {
    data: { name: string; type: number; value: any }[];
    get(name: string, required?: boolean): { name: string; type: number; value: any; user?: User; member?: GuildMember | null; role?: Role; channel?: TextChannel } | null;
    getString(name: string, required?: boolean): string | null;
    getInteger(name: string, required?: boolean): number | null;
    getNumber(name: string, required?: boolean): number | null;
    getBoolean(name: string, required?: boolean): boolean | null;
    getUser(name: string, required?: boolean): User | null;
    /** Yetkileri yüklü değildir. */
    getMember(name: string): GuildMember | null;
    getChannel(name: string, required?: boolean): TextChannel | null;
    getRole(name: string, required?: boolean): Role | null;
    getMentionable(name: string, required?: boolean): User | Role | null;
    /** required=false → null; aksi halde hata (alt komut yok). */
    getSubcommand(required?: boolean): string | null;
    getSubcommandGroup(required?: boolean): string | null;
}

/** discord.js Embed (salt okunur). */
export class Embed { readonly data: APIEmbed; readonly title: string | null; readonly description: string | null; readonly color: number | null; readonly fields: { name: string; value: string; inline?: boolean }[]; toJSON(): APIEmbed; }

export class InteractionResponse { id: string; interaction: ChatInputCommandInteraction; fetch(): Promise<Message>; edit(o: InteractionReplyOptions): Promise<Message>; delete(): Promise<void>; }

export class ChatInputCommandInteraction {
    readonly client: Client;
    id: string; type: number; commandType: number; commandName: string; commandId: Snowflake; commandGuildId: Snowflake | null;
    channelId: Snowflake; guildId: Snowflake | null; applicationId: Snowflake; locale: string; guildLocale: string | null;
    token: string; createdTimestamp: number; ephemeral: boolean | null;
    user: User; member: GuildMember | null; options: CommandInteractionOptionResolver;
    readonly replied: boolean; readonly deferred: boolean;
    readonly guild: Guild | null; readonly channel: TextChannel; readonly createdAt: Date;
    readonly memberPermissions: PermissionsBitField | null;
    isChatInputCommand(): this is ChatInputCommandInteraction; isCommand(): boolean; isRepliable(): boolean;
    isAutocomplete(): false; isButton(): false; isStringSelectMenu(): false; isAnySelectMenu(): false; isModalSubmit(): false;
    isMessageComponent(): false; isContextMenuCommand(): false; isUserContextMenuCommand(): false; isMessageContextMenuCommand(): false;
    inGuild(): boolean; inCachedGuild(): boolean;
    reply(o: InteractionReplyOptions & { fetchReply: true }): Promise<Message>;
    reply(o: InteractionReplyOptions): Promise<InteractionResponse>;
    deferReply(o?: { ephemeral?: boolean; flags?: number }): Promise<InteractionResponse>;
    /** Ertelenmişse yanıtı gönderir; gizli olmayan yanıtı düzenler. Gizli yanıtı düzenleme desteklenmez. */
    editReply(o: InteractionReplyOptions): Promise<Message>;
    followUp(o: InteractionReplyOptions): Promise<Message>;
    fetchReply(): Promise<Message>;
    deleteReply(): Promise<void>;
}
export { ChatInputCommandInteraction as CommandInteraction };
export type Interaction = ChatInputCommandInteraction;

export interface ClientEvents {
    ready: [client: Client]; clientReady: [client: Client];
    messageCreate: [message: Message];
    /** Önbellekte olmayan mesajın eski hâli kısmi (partial, content null). */
    messageUpdate: [oldMessage: Message, newMessage: Message];
    /** Önbellekte yoksa kısmi (partial) mesaj. */
    messageDelete: [message: Message];
    /** Görebildiği odalardaki her mesaj (önbellekte yoksa mesaj kısmi; message.fetch() tamamlar). */
    messageReactionAdd: [reaction: MessageReaction, user: User, details: { type: number; burst: boolean }];
    messageReactionRemove: [reaction: MessageReaction, user: User, details: { type: number; burst: boolean }];
    presenceUpdate: [oldPresence: any, newPresence: any];
    interactionCreate: [interaction: Interaction];
    /** Bot bir kanala eklendiğinde (VoxBotMarket "Kanala ekle" / kanal ayarları). */
    guildCreate: [guild: Guild];
    guildMemberAdd: [member: GuildMember];
    /** Ayrılma, atılma ya da yasaklanma. */
    guildMemberRemove: [member: GuildMember];
    guildBanAdd: [ban: GuildBan];
    /** Bot kanaldan çıkarıldı ya da ayrıldı. */
    guildDelete: [guild: Guild];
    /** GuildVoiceStates intent'i verilirse girişler de gelir (kanal izlenir). */
    voiceStateUpdate: [oldState: VoiceState, newState: VoiceState];
    typingStart: [typing: Typing];
    error: [error: Error]; warn: [message: string]; debug: [message: string];
    shardDisconnect: [event: { code: number; reason: string }, shardId: number]; shardResume: [shardId: number, replayed: number]; shardReconnecting: [shardId: number]; shardReady: [shardId: number, unavailable: Set<string>];
}

export interface ClientOptions {
    intents?: any; partials?: any; presence?: any; allowedMentions?: any;
    /** Voxnup'a özgü ayarlar (VoxBot seçenekleri: apiKey, token, env, apiBaseUrl, wsUrl, stateDir, logLevel, logger ...). */
    voxnup?: Partial<VoxBotOptions> & {
        /**
         * member.permissions için yetki ön yüklemesi:
         * 'auto' (varsayılan): etkileşimler + harf/rakamla başlamayan (komut gibi) ya da botu etiketleyen mesajlar
         * 'all': kanal mesajlarının hepsi, 'interactions': yalnız etkileşimler, 'none': hiçbiri (await member.fetch()).
         */
        prefetchPermissions?: 'auto' | 'all' | 'interactions' | 'none';
        /** Etkileşim 2 sn içinde yanıtlanmazsa kendiliğinden ertele (varsayılan true). */
        autoDefer?: boolean;
        /** Görülen kanal/oda/kullanıcı kimliklerini <stateDir>/discord-ids/ altında sakla (varsayılan true). */
        persistIds?: boolean;
    };
}

export class Client extends EventEmitter {
    constructor(options?: ClientOptions);
    options: ClientOptions;
    user: ClientUser | null;
    token: string | null;
    readyTimestamp: number | null;
    readonly readyAt: Date | null; readonly uptime: number | null;
    application: { readonly id: Snowflake; readonly name: string; commands: ApplicationCommandManager; fetch(): Promise<any> };
    users: { cache: Collection<Snowflake, User>; fetch(id: Snowflake): Promise<User>; send(id: Snowflake, o: MessageOptions): Promise<Message> };
    channels: { cache: Collection<Snowflake, TextChannel>; fetch(id: Snowflake): Promise<TextChannel> };
    guilds: { cache: Collection<Snowflake, Guild>; fetch(id: Snowflake): Promise<Guild> };
    /** ping: son mesaj gönderiminin gidiş-dönüş süresi (ms); ölçülmediyse -1. */
    ws: { ping: number; status: number };
    rest: REST;
    /** Voxnup SDK'sının VoxBot örneği: discord.js karşılığı olmayan Voxnup API'leri (ses, kalıcı hafıza, fetch ...). */
    readonly voxnup: VoxBot;
    isReady(): boolean;
    /**
     * Voxnup'a bağlanır. Kimlik: 'voxnup.<apiKey>.<token>' biçimindeki token > voxnup seçenekleri >
     * VOXNUP_API_KEY / VOXNUP_TOKEN. Discord token'ı verilirse uyarıyla yok sayılır.
     */
    login(token?: string): Promise<string>;
    /** Bağlantıyı kapatır, oturumu sonlandırır. */
    destroy(): Promise<void>;
    on<K extends keyof ClientEvents>(event: K, fn: (...args: ClientEvents[K]) => Awaitable<void>): this;
    once<K extends keyof ClientEvents>(event: K, fn: (...args: ClientEvents[K]) => Awaitable<void>): this;
    off<K extends keyof ClientEvents>(event: K, fn: (...args: ClientEvents[K]) => Awaitable<void>): this;
}

/** Yalnız uygulama komutu rotaları (deploy-commands.js kalıbı). Giriş yapmış Client yoksa geçici bağlantı açar. */
export class REST {
    constructor(options?: any);
    setToken(token: string): this;
    put(route: string, options: { body: any[] }): Promise<{ id: string; name: string; description: string }[]>;
    get(route: string): Promise<{ id: string; name: string; description: string }[]>;
    post(route: string, options: { body: any }): Promise<ApplicationCommand>;
    patch(route: string, options: { body: any }): Promise<object>;
    delete(route: string): Promise<void>;
}
export const Routes: {
    applicationCommands(appId: string): string;
    /** guildId: client.guilds.cache kimliği ya da Voxnup kanal anahtarı; bilinmeyen kimlik → uyarı + genel kayıt. */
    applicationGuildCommands(appId: string, guildId: string): string;
    applicationCommand(appId: string, cmdId: string): string;
    applicationGuildCommand(appId: string, guildId: string, cmdId: string): string;
    [route: string]: (...args: string[]) => string;
};

export const SnowflakeUtil: {
    generate(options?: { timestamp?: number | Date }): Snowflake;
    deconstruct(id: Snowflake): { timestamp: bigint; workerId: bigint; processId: bigint; increment: bigint };
    timestampFrom(id: Snowflake): number;
};

declare const Discord: typeof import('./discord');
export default Discord;
