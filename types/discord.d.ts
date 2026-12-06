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
    readonly MessagePollVoteAdd: 'messagePollVoteAdd'; readonly MessagePollVoteRemove: 'messagePollVoteRemove';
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
export function toVoxnupCommand(c: SlashCommandBuilder | ContextMenuCommandBuilder | object, warn?: (message: string) => void): { name: string; description: string; type?: 'chat' | 'user' | 'message'; options: any[]; required_perm?: string; required_perms?: string[] };
/** discord.js bileşen listesi (ActionRowBuilder / JSON) → Voxnup bileşenleri (önizleme/test için). */
export function toVoxnupComponents(rows: (ActionRowBuilder | APIActionRowComponent)[], emojiKey?: (id: Snowflake) => string | null): any[];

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
    /** Bot API v1: öneriler interactionCreate'te AutocompleteInteraction olarak gelir (eski sunucuda kayıt hatası). */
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
export class SlashCommandChannelOption extends OptionBuilder { addChannelTypes(...t: number[]): this; }
export class SlashCommandMentionableOption extends OptionBuilder { }
export class SlashCommandAttachmentOption extends OptionBuilder { }

declare class OptionsHolder {
    addStringOption(fn: SlashCommandStringOption | ((o: SlashCommandStringOption) => SlashCommandStringOption)): this;
    addIntegerOption(fn: SlashCommandIntegerOption | ((o: SlashCommandIntegerOption) => SlashCommandIntegerOption)): this;
    addNumberOption(fn: SlashCommandNumberOption | ((o: SlashCommandNumberOption) => SlashCommandNumberOption)): this;
    addBooleanOption(fn: SlashCommandBooleanOption | ((o: SlashCommandBooleanOption) => SlashCommandBooleanOption)): this;
    addUserOption(fn: SlashCommandUserOption | ((o: SlashCommandUserOption) => SlashCommandUserOption)): this;
    addRoleOption(fn: SlashCommandRoleOption | ((o: SlashCommandRoleOption) => SlashCommandRoleOption)): this;
    addChannelOption(fn: SlashCommandChannelOption | ((o: SlashCommandChannelOption) => SlashCommandChannelOption)): this;
    addMentionableOption(fn: SlashCommandMentionableOption | ((o: SlashCommandMentionableOption) => SlashCommandMentionableOption)): this;
    addAttachmentOption(fn: SlashCommandAttachmentOption | ((o: SlashCommandAttachmentOption) => SlashCommandAttachmentOption)): this;
}
/** Alt komut (Bot API v1). */
export class SlashCommandSubcommandBuilder extends OptionsHolder {
    name: string; description: string; options: OptionBuilder[];
    setName(n: string): this; setDescription(d: string): this; setNameLocalizations(x: any): this; setDescriptionLocalizations(x: any): this;
    toJSON(): object;
}
/** Alt komut grubu (Bot API v1). */
export class SlashCommandSubcommandGroupBuilder {
    name: string; description: string; options: SlashCommandSubcommandBuilder[];
    setName(n: string): this; setDescription(d: string): this; setNameLocalizations(x: any): this; setDescriptionLocalizations(x: any): this;
    addSubcommand(fn: SlashCommandSubcommandBuilder | ((s: SlashCommandSubcommandBuilder) => SlashCommandSubcommandBuilder)): this;
    toJSON(): object;
}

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
    addMentionableOption(fn: SlashCommandMentionableOption | ((o: SlashCommandMentionableOption) => SlashCommandMentionableOption)): this;
    addAttachmentOption(fn: SlashCommandAttachmentOption | ((o: SlashCommandAttachmentOption) => SlashCommandAttachmentOption)): this;
    /** Bot API v1 (eski sunucuda kayıt hatası). */
    addSubcommand(fn: SlashCommandSubcommandBuilder | ((s: SlashCommandSubcommandBuilder) => SlashCommandSubcommandBuilder)): this;
    addSubcommandGroup(fn: SlashCommandSubcommandGroupBuilder | ((g: SlashCommandSubcommandGroupBuilder) => SlashCommandSubcommandGroupBuilder)): this;
    /** Voxnup'ta tek izne çevrilir (bkz. PermissionsBitField.toVoxnupPerm). */
    setDefaultMemberPermissions(p: PermissionResolvable | null): this;
    setDMPermission(on: boolean): this; setContexts(...c: any[]): this; setIntegrationTypes(...t: any[]): this; setNSFW(on: boolean): this;
    toJSON(): object;
}

// ------------------------------------------------------------------ bileşenler (Bot API v1)
export interface APIButtonComponent { type: 2; style: number; label?: string; custom_id?: string; url?: string; emoji?: { id?: string | null; name?: string | null; animated?: boolean }; disabled?: boolean; }
export interface APISelectMenuOption { label: string; value: string; description?: string; emoji?: { id?: string | null; name?: string | null }; default?: boolean; }
export interface APIStringSelectComponent { type: 3; custom_id: string; options: APISelectMenuOption[]; placeholder?: string; min_values?: number; max_values?: number; disabled?: boolean; }
export interface APITextInputComponent { type: 4; custom_id: string; label: string; style: number; min_length?: number; max_length?: number; required?: boolean; value?: string; placeholder?: string; }
export interface APIActionRowComponent { type: 1; components: (APIButtonComponent | APIStringSelectComponent | APITextInputComponent)[]; }
export interface APIModal { custom_id: string; title: string; components: APIActionRowComponent[]; }

export class ComponentBuilder<T = any> { data: Partial<T>; toJSON(): T; }
/** Düğme. ButtonStyle.Premium desteklenmez. */
export class ButtonBuilder extends ComponentBuilder<APIButtonComponent> {
    constructor(data?: Partial<APIButtonComponent>);
    setCustomId(id: string): this; setLabel(l: string): this; setStyle(s: number): this; setURL(u: string): this;
    setEmoji(e: string | { id?: Snowflake; name?: string; animated?: boolean }): this; setDisabled(d?: boolean): this;
    static from(other: ButtonBuilder | ButtonComponent | APIButtonComponent): ButtonBuilder;
}
export class StringSelectMenuOptionBuilder {
    constructor(data?: Partial<APISelectMenuOption>); data: Partial<APISelectMenuOption>;
    setLabel(l: string): this; setValue(v: string): this; setDescription(d: string): this; setEmoji(e: string | { id?: Snowflake; name?: string }): this; setDefault(d?: boolean): this;
    toJSON(): APISelectMenuOption;
}
export class StringSelectMenuBuilder extends ComponentBuilder<APIStringSelectComponent> {
    constructor(data?: Partial<APIStringSelectComponent>);
    options: StringSelectMenuOptionBuilder[];
    setCustomId(id: string): this; setPlaceholder(p: string): this; setMinValues(n: number): this; setMaxValues(n: number): this; setDisabled(d?: boolean): this;
    addOptions(...o: (StringSelectMenuOptionBuilder | APISelectMenuOption | (StringSelectMenuOptionBuilder | APISelectMenuOption)[])[]): this;
    setOptions(...o: (StringSelectMenuOptionBuilder | APISelectMenuOption | (StringSelectMenuOptionBuilder | APISelectMenuOption)[])[]): this;
    spliceOptions(index: number, deleteCount: number, ...o: (StringSelectMenuOptionBuilder | APISelectMenuOption)[]): this;
    static from(other: StringSelectMenuBuilder | StringSelectMenuComponent | APIStringSelectComponent): StringSelectMenuBuilder;
}
export { StringSelectMenuBuilder as SelectMenuBuilder };
/** Form alanı (yalnız ModalBuilder içinde). */
export class TextInputBuilder extends ComponentBuilder<APITextInputComponent> {
    constructor(data?: Partial<APITextInputComponent>);
    setCustomId(id: string): this; setLabel(l: string): this; setStyle(s: number): this; setMinLength(n: number): this; setMaxLength(n: number): this;
    setRequired(r?: boolean): this; setValue(v: string): this; setPlaceholder(p: string): this;
}
export class ActionRowBuilder<T = any> extends ComponentBuilder<APIActionRowComponent> {
    constructor(data?: { components?: any[] });
    components: T[];
    addComponents(...c: (T | any | (T | any)[])[]): this; setComponents(...c: (T | any | (T | any)[])[]): this;
    static from(other: ActionRowBuilder | ActionRow | APIActionRowComponent): ActionRowBuilder;
}
export class ModalBuilder {
    constructor(data?: Partial<APIModal>);
    data: Partial<APIModal>; components: ActionRowBuilder<TextInputBuilder>[];
    setCustomId(id: string): this; setTitle(t: string): this;
    addComponents(...c: (ActionRowBuilder<TextInputBuilder> | APIActionRowComponent | (ActionRowBuilder<TextInputBuilder> | APIActionRowComponent)[])[]): this;
    setComponents(...c: (ActionRowBuilder<TextInputBuilder> | APIActionRowComponent | (ActionRowBuilder<TextInputBuilder> | APIActionRowComponent)[])[]): this;
    toJSON(): APIModal;
}
/** Gelen mesajdaki bileşenler (salt okunur). */
export class Component<T = any> { readonly data: T; readonly type: number; toJSON(): T; }
export class ButtonComponent extends Component<APIButtonComponent> { readonly customId: string | null; readonly label: string | null; readonly style: number; readonly url: string | null; readonly emoji: any; readonly disabled: boolean; }
export class StringSelectMenuComponent extends Component<APIStringSelectComponent> { readonly customId: string; readonly placeholder: string | null; readonly minValues: number | null; readonly maxValues: number | null; readonly options: APISelectMenuOption[]; readonly disabled: boolean; }
export class TextInputComponent extends Component<APITextInputComponent> { readonly customId: string; readonly value: string; }
export class ActionRow<T = ButtonComponent | StringSelectMenuComponent> extends Component<APIActionRowComponent> { readonly components: T[]; }
/** Varlık menüsü varsayılanı (Discord kimliği). */
export interface APISelectMenuDefaultValue { id: Snowflake; type: 'user' | 'role' | 'channel'; }
/** Varlık seçim menüleri (Bot API v1): seçenekleri Voxnup istemcisi sunucudan alır. */
declare class BaseEntitySelectMenuBuilder extends ComponentBuilder<any> {
    setCustomId(id: string): this; setPlaceholder(p: string): this; setMinValues(n: number): this; setMaxValues(n: number): this; setDisabled(d?: boolean): this;
}
export class UserSelectMenuBuilder extends BaseEntitySelectMenuBuilder {
    constructor(data?: any); addDefaultUsers(...ids: (Snowflake | Snowflake[])[]): this; setDefaultUsers(...ids: (Snowflake | Snowflake[])[]): this;
    static from(other: any): UserSelectMenuBuilder;
}
export class RoleSelectMenuBuilder extends BaseEntitySelectMenuBuilder {
    constructor(data?: any); addDefaultRoles(...ids: (Snowflake | Snowflake[])[]): this; setDefaultRoles(...ids: (Snowflake | Snowflake[])[]): this;
    static from(other: any): RoleSelectMenuBuilder;
}
/** Yalnız GuildText / GuildAnnouncement (metin), GuildVoice, GuildStageVoice tipleri Voxnup oda tiplerine geçer. */
export class ChannelSelectMenuBuilder extends BaseEntitySelectMenuBuilder {
    constructor(data?: any); addDefaultChannels(...ids: (Snowflake | Snowflake[])[]): this; setDefaultChannels(...ids: (Snowflake | Snowflake[])[]): this;
    addChannelTypes(...t: (number | number[])[]): this; setChannelTypes(...t: (number | number[])[]): this;
    static from(other: any): ChannelSelectMenuBuilder;
}
export class MentionableSelectMenuBuilder extends BaseEntitySelectMenuBuilder {
    constructor(data?: any); addDefaultUsers(...ids: (Snowflake | Snowflake[])[]): this; addDefaultRoles(...ids: (Snowflake | Snowflake[])[]): this;
    setDefaultValues(...v: (APISelectMenuDefaultValue | APISelectMenuDefaultValue[])[]): this;
    static from(other: any): MentionableSelectMenuBuilder;
}
declare class BaseSelectMenuComponent extends Component<any> {
    readonly customId: string; readonly placeholder: string | null; readonly minValues: number | null; readonly maxValues: number | null;
    readonly disabled: boolean; readonly defaultValues: APISelectMenuDefaultValue[];
}
export class UserSelectMenuComponent extends BaseSelectMenuComponent { }
export class RoleSelectMenuComponent extends BaseSelectMenuComponent { }
export class MentionableSelectMenuComponent extends BaseSelectMenuComponent { }
export class ChannelSelectMenuComponent extends BaseSelectMenuComponent { readonly channelTypes: number[]; }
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
/** Sağ tık komutu (Bot API v1). type: ApplicationCommandType.User (2) | Message (3). Ad en çok 32 karakter. */
export class ContextMenuCommandBuilder {
    name: string; type: number;
    setName(n: string): this; setType(t: number): this; setNameLocalizations(x: any): this;
    setDefaultMemberPermissions(p: PermissionResolvable | null): this; setDMPermission(on: boolean): this; setContexts(...c: any[]): this;
    toJSON(): object;
}
export class WebhookClient { constructor(...a: any[]); }
/** Anket girdisi (Bot API v1). duration saat: 1, 4, 8, 24 (varsayılan), 72, 168. Emoji yalnız Unicode (metnin başına eklenir). */
export interface PollData {
    question: { text: string } | string;
    answers: Array<{ text?: string; emoji?: string | { id?: Snowflake | null; name?: string | null } } | { poll_media: { text?: string; emoji?: any } } | string>;
    duration?: number; allowMultiselect?: boolean; layoutType?: number;
}
export class PollBuilder {
    constructor(data?: any);
    setQuestion(q: string | { text: string }): this;
    addAnswers(...answers: Array<{ text?: string; emoji?: any } | Array<{ text?: string; emoji?: any }>>): this;
    setAnswers(...answers: Array<{ text?: string; emoji?: any } | Array<{ text?: string; emoji?: any }>>): this;
    spliceAnswers(index: number, deleteCount: number, ...answers: Array<{ text?: string; emoji?: any }>): this;
    clearAnswers(): this;
    setDuration(hours: number): this; setAllowMultiselect(v?: boolean): this; setLayoutType(t: number): this;
    toJSON(): any;
}
export const PollLayoutType: { readonly Default: 1 };
/** Mesaj anketi (Bot API v1). Bot oy veremez; end() erken bitirir. Kısmi: önbellekte olmayan mesajın oy olayı. */
export class Poll {
    readonly client: Client; readonly message: Message; readonly partial: boolean;
    question: { text: string | null }; answers: Collection<number, PollAnswer>; allowMultiselect: boolean; layoutType: 1;
    expiresTimestamp: number | null; readonly expiresAt: Date | null; resultsFinalized: boolean;
    readonly messageId: Snowflake | null; readonly channelId: Snowflake | null; readonly guildId: Snowflake | null;
    /** Botun kendi anketi ya da Mesajları Yönet. */
    end(): Promise<Message>;
    fetch(): Promise<Poll>;
}
export class PollAnswer {
    readonly client: Client; readonly poll: Poll; readonly partial: boolean;
    id: number; text: string | null; emoji: null; voteCount: number;
    voters: { cache: Collection<Snowflake, User>; fetch(options?: { limit?: number }): Promise<Collection<Snowflake, User>> };
    fetchVoters(options?: { limit?: number }): Promise<Collection<Snowflake, User>>;
}

// ------------------------------------------------------------------ yapılar
export type MessageOptions = string | {
    content?: string; embeds?: (EmbedBuilder | APIEmbed)[];
    /** Alıntılı yanıt (aynı odadaki mesaj). */ reply?: { messageReference: Message | Snowflake; failIfNotExists?: boolean };
    /** Bot API v1: { parse, users, roles, repliedUser } Voxnup allowed_mentions'a çevrilir; v0'da yok sayılır. */ allowedMentions?: any; /** Voxnup "/tts" ile sesli okunur. */ tts?: boolean;
    /** En çok 10 dosya, her biri 50 MB (kanal odasında "Dosya Ekle" izni). */ files?: AttachmentPayload[];
    /** Bot API v1 (eski sunucuda boş değilse hata). */ components?: (ActionRowBuilder | APIActionRowComponent)[];
    /** Bot API v1 anketi (tek başına: content, embeds, files, components ile olmaz; eski sunucuda hata). */ poll?: PollData | PollBuilder;
    /** Desteklenmez: boş değilse hata. */ attachments?: any[]; stickers?: any[];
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
    mentionable: boolean;
    comparePositionTo(role: Role | Snowflake): number;
    toString(): string;
    /** Bot API v1 ("Rolleri Yönet"; rol botun en üst rolünün altında). */
    edit(data: RoleData, reason?: string): Promise<Role>;
    delete(reason?: string): Promise<this>;
    setName(n: string, reason?: string): Promise<Role>; setColor(c: number | string | null, reason?: string): Promise<Role>;
    setHoist(h?: boolean, reason?: string): Promise<Role>; setMentionable(m?: boolean, reason?: string): Promise<Role>;
    setPermissions(p: PermissionResolvable, reason?: string): Promise<Role>; setPosition(position: number, options?: { reason?: string }): Promise<this>;
}
export interface RoleData { name?: string; color?: number | string | null; hoist?: boolean; mentionable?: boolean; permissions?: PermissionResolvable | null; position?: number; reason?: string; }
export type OverwriteData = { id: Snowflake | Role | GuildMember | User; type?: number; allow?: PermissionResolvable; deny?: PermissionResolvable };
export interface GuildChannelCreateOptions {
    name: string; /** ChannelType.GuildText | GuildVoice | GuildStageVoice | GuildCategory */ type?: number; parent?: Snowflake | CategoryChannel | null;
    topic?: string; nsfw?: boolean; /** 0, 5, 10, 30, 60, 300, 600, 1800, 3600 (en yakını) */ rateLimitPerUser?: number;
    userLimit?: number; /** 64000 / 80000 / 96000 (en yakını) */ bitrate?: number; permissionOverwrites?: OverwriteData[]; reason?: string;
}
export type GuildChannelEditOptions = Partial<GuildChannelCreateOptions>;
/** Oda izin kaydı. allow/deny Voxnup oda izinlerinden türetilir. */
export class PermissionOverwrites {
    id: Snowflake; type: number; allow: PermissionsBitField; deny: PermissionsBitField; readonly channel: BaseChannel;
    edit(options: Record<string, boolean | null>, reason?: string): Promise<this>; delete(reason?: string): Promise<this>;
}
export class PermissionOverwriteManager {
    /** Yalnız bu oturumda bu bot üzerinden yazılan kayıtlar (Voxnup oda bilgisi kayıtları taşımaz). */
    cache: Collection<Snowflake, PermissionOverwrites>;
    /** Kaydı tamamen yazar. options: { SendMessages: false, ViewChannel: true, ... } (null varsayılan). */
    create(target: Snowflake | Role | GuildMember | User, options: Record<string, boolean | null>, overwriteOptions?: { reason?: string; type?: number }): Promise<BaseChannel>;
    /** Bu oturumda bilinen kayıtla birleştirir. */
    edit(target: Snowflake | Role | GuildMember | User, options: Record<string, boolean | null>, overwriteOptions?: { reason?: string; type?: number }): Promise<BaseChannel>;
    delete(target: Snowflake | Role | GuildMember | User, reason?: string): Promise<BaseChannel>;
    /** Listede olmayan eski kayıtları silmez. */
    set(overwrites: OverwriteData[], reason?: string): Promise<BaseChannel>;
}
export class Invite {
    code: string; url: string; uses: number; maxUses: number; maxAge: number; temporary: false; channelId: Snowflake | null; inviterId: Snowflake | null;
    createdTimestamp: number | null; readonly expiresTimestamp: number | null; readonly expiresAt: Date | null;
    readonly guild: Guild; readonly channel: BaseChannel | null; readonly inviter: User | null;
    delete(reason?: string): Promise<this>; toString(): string;
}
export interface InviteCreateOptions {
    /** 3600 | 86400 | 604800 | 0 (süresiz); başka değer en yakına yuvarlanır (uyarı). Varsayılan 86400. */ maxAge?: number;
    /** 0 | 1 | 5 | 10 | 25 | 50 | 100; başka değer en yakına yuvarlanır (uyarı). */ maxUses?: number;
    unique?: boolean; reason?: string; /** Yok sayılır. */ temporary?: boolean;
}
/** Gelen webhook. url ve token yalnız oluşturulunca döner. send desteklenmez (adrese HTTP POST atın). */
export class Webhook {
    id: Snowflake; readonly voxnupKey: string; name: string; avatar: string | null; type: 1; channelId: Snowflake | null; guildId: Snowflake | null;
    owner: User | null; url: string | null; token: string | null; createdTimestamp: number | null; readonly channel: BaseChannel | null;
    edit(options: { name?: string; channel?: Snowflake | BaseChannel; reason?: string }): Promise<this>;
    delete(reason?: string): Promise<void>;
}
export class GuildAuditLogsEntry {
    id: Snowflake; /** Voxnup kayıt türü adı (ör. room_deleted). */ action: string; actionType: number;
    reason: string | null; executorId: Snowflake | null; executor: User | null; targetId: Snowflake | null; target: User | null;
    changes: []; /** Voxnup kayıt ayrıntısı. */ extra: any; createdTimestamp: number | null; readonly createdAt: Date | null;
}
export class GuildAuditLogs { entries: Collection<Snowflake, GuildAuditLogsEntry>; }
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
    /** @voxnup/bot/discord/voice joinVoiceChannel({ adapterCreator }) için. */
    readonly voiceAdapterCreator: (...args: any[]) => any;
    members: {
        cache: Collection<Snowflake, GuildMember>; readonly me: GuildMember | null;
        /** Üye listesi ("Kanal Bilgilerini Görüntüle" izni; sayfalar sırayla çekilir). query yüklenen listede aranır. */
        fetch(options?: { limit?: number; query?: string; force?: boolean }): Promise<Collection<Snowflake, GuildMember>>;
        fetch(options: { user: (Snowflake | User)[] }): Promise<Collection<Snowflake, GuildMember>>;
        /** Tek üye: kayıt (takma ad, katılma, roller) ve yetkiler yüklü. */
        fetch(id: Snowflake | User | { user: Snowflake | User; force?: boolean }): Promise<GuildMember>;
        fetchMe(): Promise<GuildMember>;
        list(options?: { limit?: number }): Promise<Collection<Snowflake, GuildMember>>;
        /** Bot API v1: sunucuda ad / kullanıcı adı / takma ad başı arama. */
        search(options: { query: string; limit?: number; cache?: boolean } | string): Promise<Collection<Snowflake, GuildMember>>;
        kick(user: Snowflake | User | GuildMember, reason?: string): Promise<User | GuildMember>;
        ban(user: Snowflake | User | GuildMember, options?: { reason?: string; deleteMessageSeconds?: number }): Promise<User>;
        unban(user: Snowflake | User, reason?: string): Promise<User>;
        /** Bot API v1. */
        addRole(options: { user: Snowflake | User | GuildMember; role: Snowflake | Role; reason?: string }): Promise<GuildMember>;
        removeRole(options: { user: Snowflake | User | GuildMember; role: Snowflake | Role; reason?: string }): Promise<GuildMember>;
        edit(user: Snowflake | User | GuildMember, data: { nick?: string | null; roles?: (Snowflake | Role)[]; communicationDisabledUntil?: Date | number | null; reason?: string }): Promise<GuildMember>;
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
        /** Bot API v1 ("Odaları Yönet"). İzin kayıtları odayla tek işlemde yazılır. */
        create(options: GuildChannelCreateOptions): Promise<TextChannel | VoiceChannel | CategoryChannel>;
        edit(channel: Snowflake | BaseChannel, data: GuildChannelEditOptions): Promise<TextChannel | VoiceChannel | CategoryChannel>;
        delete(channel: Snowflake | BaseChannel, reason?: string): Promise<void>;
        createWebhook(options: { channel: Snowflake | BaseChannel; name?: string; reason?: string }): Promise<Webhook>;
        fetchWebhooks(channel?: Snowflake | BaseChannel): Promise<Collection<Snowflake, Webhook>>;
    };
    roles: {
        cache: Collection<Snowflake, Role>; readonly everyone: Role; readonly highest: Role;
        fetch(): Promise<Collection<Snowflake, Role>>; fetch(id: Snowflake): Promise<Role | null>;
        /** Bot API v1. Yeni rol en alta eklenir (position verilirse taşınır). */
        create(data?: RoleData): Promise<Role>;
        edit(role: Snowflake | Role, data: RoleData): Promise<Role>;
        delete(role: Snowflake | Role, reason?: string): Promise<void>;
        /** Tüm sıra yeniden yazılır (role.reorder); verilmeyen roller göreli sıralarını korur. */
        setPositions(positions: { role: Snowflake | Role; position: number }[], options?: { reason?: string }): Promise<Guild>;
        setPosition(role: Snowflake | Role, position: number, options?: { reason?: string }): Promise<Role>;
    };
    /** Kanal emojileri (Bot API v1): cache fetch() ile dolar. */
    emojis: { cache: Collection<Snowflake, GuildEmoji>; fetch(): Promise<Collection<Snowflake, GuildEmoji>>; fetch(id: Snowflake): Promise<GuildEmoji>; resolve(x: any): GuildEmoji | null; };
    /** Davetler (Bot API v1). */
    invites: {
        cache: Collection<string, Invite>;
        create(channel: Snowflake | BaseChannel | null, options?: InviteCreateOptions): Promise<Invite>;
        fetch(): Promise<Collection<string, Invite>>; fetch(code: string | { code: string }): Promise<Invite>;
        delete(invite: string | Invite, reason?: string): Promise<void>;
    };
    /** Bot API v1 ("Denetim Kaydını Görüntüle"). type: Voxnup kayıt türü adı; sayısal AuditLogEvent uyarıyla yok sayılır. */
    fetchAuditLogs(options?: { type?: string; user?: Snowflake | User; limit?: number }): Promise<GuildAuditLogs>;
    fetchWebhooks(): Promise<Collection<Snowflake, Webhook>>;
    fetchInvites(): Promise<Collection<string, Invite>>;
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
    /** cache/highest üye kaydı yüklüyse (members.fetch, olaylar, etkileşim); add/remove/set Bot API v1. */
    readonly roles: {
        cache: Collection<Snowflake, Role>; readonly highest: Role; readonly hoist: Role | null; readonly color: Role | null;
        has(id: Snowflake | Role): boolean; resolve(id: Snowflake | Role): Role | null;
        add(roles: Snowflake | Role | (Snowflake | Role)[] | Collection<Snowflake, Role>, reason?: string): Promise<GuildMember>;
        remove(roles: Snowflake | Role | (Snowflake | Role)[] | Collection<Snowflake, Role>, reason?: string): Promise<GuildMember>;
        set(roles: (Snowflake | Role)[] | Collection<Snowflake, Role>, reason?: string): Promise<GuildMember>;
    };
    /** Zaman aşımı bitişi (üye kaydı yüklü değilse hata). */
    readonly communicationDisabledUntilTimestamp: number | null; readonly communicationDisabledUntil: Date | null;
    isCommunicationDisabled(): boolean;
    /** Bot API v1. null takma adı kaldırır. */
    setNickname(nick: string | null, reason?: string): Promise<this>;
    /** Bot API v1: nick, roles, communicationDisabledUntil (mute/deaf/channel için member.voice). */
    edit(data: { nick?: string | null; roles?: (Snowflake | Role)[]; communicationDisabledUntil?: Date | number | null; reason?: string }, reason?: string): Promise<this>;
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
        /** Bot API v1. */
        fetchPinned(): Promise<Collection<Snowflake, Message>>;
        fetchPins(): Promise<{ items: { pinnedAt: null; pinnedTimestamp: null; message: Message }[]; hasMore: false }>;
        pin(message: Snowflake | Message, reason?: string): Promise<void>;
        unpin(message: Snowflake | Message, reason?: string): Promise<void>;
    };
    /** Kanal bilgisi yüklüyse: kategori, sıra, konu, yavaş mod. */
    readonly parentId: Snowflake | null; readonly parent: CategoryChannel | TextChannel | null; readonly position: number; readonly topic: string | null;
    readonly nsfw: boolean; readonly rateLimitPerUser: number;
    /** Botun bu odadaki Voxnup izinleri (oda katmanları uygulanmış). */
    readonly voxnupPerms: string[] | null;
    /** Sayı: bu oturumda görülen son N mesaj. */
    bulkDelete(messages: number | Message[] | Collection<Snowflake, Message> | Snowflake[]): Promise<Collection<Snowflake, Message | Snowflake>>;
    permissionsFor(member: GuildMember): PermissionsBitField;
    /** Bu odadaki düğme/menü tıklamaları (Bot API v1). */
    createMessageComponentCollector(options?: InteractionCollectorOptions): InteractionCollector;
    awaitMessageComponent(options?: InteractionCollectorOptions): Promise<MessageComponentInteraction>;
}
/** Sunucu (guild) odaları ve kategoriler: yönetim Bot API v1. */
declare class GuildChannelMethods extends BaseChannel {
    readonly permissionOverwrites: PermissionOverwriteManager;
    edit(data: GuildChannelEditOptions, reason?: string): Promise<this>;
    delete(reason?: string): Promise<this>;
    setName(n: string, reason?: string): Promise<this>; setTopic(t: string | null, reason?: string): Promise<this>;
    setNSFW(on?: boolean, reason?: string): Promise<this>; setRateLimitPerUser(sec: number, reason?: string): Promise<this>;
    setParent(parent: Snowflake | CategoryChannel | null, options?: { reason?: string }): Promise<this>;
    setUserLimit(n: number, reason?: string): Promise<this>; setBitrate(b: number, reason?: string): Promise<this>;
    createInvite(options?: InviteCreateOptions): Promise<Invite>;
    fetchInvites(): Promise<Collection<string, Invite>>;
    createWebhook(options?: { name?: string; reason?: string }): Promise<Webhook>;
    fetchWebhooks(): Promise<Collection<Snowflake, Webhook>>;
}
export class TextChannel extends GuildChannelMethods { }
export class VoiceChannel extends GuildChannelMethods { readonly userLimit: number; readonly joinable: boolean; readonly speakable: boolean; readonly bitrate: number; }
export class CategoryChannel extends GuildChannelMethods { readonly children: { cache: Collection<Snowflake, TextChannel | VoiceChannel> }; }
export class ThreadChannel extends BaseChannel {
    readonly parent: TextChannel | null; locked: boolean; archived: boolean; messageCount: number | null;
    /** Bot API v1. */
    edit(data: { name?: string; archived?: boolean; locked?: boolean; autoArchiveDuration?: number; reason?: string }, reason?: string): Promise<this>;
    setArchived(on?: boolean, reason?: string): Promise<this>; setLocked(on?: boolean, reason?: string): Promise<this>; setName(n: string, reason?: string): Promise<this>;
    join(): Promise<this>; leave(): Promise<this>; delete(reason?: string): Promise<this>;
}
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
    createdTimestamp: number; editedTimestamp: number | null; tts: boolean; pinned: boolean; type: number;
    mentions: MessageMentions; embeds: Embed[]; /** Bot API v1 anketi (yoksa null). */ poll: Poll | null; reactions: { cache: Collection<string, MessageReaction>; /** Bot API v1 (Mesajları Yönet). */ removeAll(): Promise<Message> }; /** Bot API v1 bileşenleri. */ components: ActionRow[]; attachments: Collection<Snowflake, Attachment>; stickers: Collection<Snowflake, never>;
    reference: { messageId: Snowflake; channelId: Snowflake; guildId: Snowflake | null } | null;
    readonly channel: TextChannel; readonly guild: Guild | null; readonly createdAt: Date; readonly editedAt: Date | null;
    readonly editable: boolean; readonly deletable: boolean; readonly partial: boolean; readonly cleanContent: string;
    inGuild(): boolean;
    /** Aynı odaya bu mesajı alıntılayan yanıt. */
    reply(o: MessageOptions): Promise<Message>;
    /** Bot API v1: her emoji (`<:ad:id>` dahil). Eski sunucuda emoji Voxnup kimliği biliniyorsa. */
    react(emoji: string | { id?: Snowflake | null; name?: string | null }): Promise<MessageReaction>;
    /** Bot API v1 ("Mesajları Sabitle"). */
    pin(reason?: string): Promise<this>; unpin(reason?: string): Promise<this>; readonly pinnable: boolean;
    /** Bu mesajın düğme/menü tıklamaları (Bot API v1). */
    createMessageComponentCollector(options?: InteractionCollectorOptions): InteractionCollector;
    awaitMessageComponent(options?: InteractionCollectorOptions): Promise<MessageComponentInteraction>;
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
    /** Bot API v1: bu emojideki bütün tepkileri kaldırır (Mesajları Yönet). */
    remove(): Promise<this>;
    users: {
        cache: Collection<Snowflake, User>; remove(user?: User | Snowflake): Promise<MessageReaction>;
        /** Bot API v1: tepkiyi verenler sunucudan; v0'da önbellek. */
        fetch(options?: { limit?: number }): Promise<Collection<Snowflake, User>>;
    };
}
/** AutoMod tetiklenmesi. action.type: 1 BlockMessage, 2 SendAlertMessage, 3 Timeout (metadata.durationSeconds). */
export class AutoModerationActionExecution {
    guild: Guild; userId: Snowflake; ruleId: Snowflake | null; ruleTriggerType: string | null; channelId: Snowflake | null;
    messageId: null; alertSystemMessageId: null; content: string; matchedKeyword: string | null; matchedContent: string | null;
    action: { type: 1 | 2 | 3; metadata: { durationSeconds?: number } };
    voxnupAction: { blocked: boolean; timeoutSeconds: number; alert: boolean }; kind: string | null;
    readonly user: User | null; readonly member: GuildMember | null; readonly channel: TextChannel | null;
    readonly autoModerationRule: { id: string; name: string; type: string } | null;
}
export class GuildEmoji {
    id: Snowflake; name: string | null; animated: boolean; available: boolean; managed: boolean; requiresColons: boolean; guild: Guild;
    readonly url: string | null; imageURL(): string | null; readonly identifier: string; readonly createdTimestamp: number | null; readonly createdAt: Date | null;
    toString(): string;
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
    /** discord.js biçiminde iç içe seçenekler (alt komut / grup dahil). */
    data: { name: string; type: number; value?: any; focused?: boolean; options?: any[] }[];
    get(name: string, required?: boolean): { name: string; type: number; value: any; user?: User; member?: GuildMember | null; role?: Role; channel?: TextChannel; message?: Message; attachment?: Attachment } | null;
    getString(name: string, required?: boolean): string | null;
    getInteger(name: string, required?: boolean): number | null;
    getNumber(name: string, required?: boolean): number | null;
    getBoolean(name: string, required?: boolean): boolean | null;
    getUser(name: string, required?: boolean): User | null;
    /** Yetkileri yüklü değildir. */
    getMember(name: string): GuildMember | null;
    getChannel(name: string, required?: boolean): TextChannel | null;
    getRole(name: string, required?: boolean): Role | null;
    getMentionable(name: string, required?: boolean): User | GuildMember | Role | null;
    getAttachment(name: string, required?: boolean): Attachment | null;
    /** Sağ tık mesaj komutunda 'message'. */
    getMessage(name: string, required?: boolean): Message | null;
    /** Alt komut adı (Bot API v1); yoksa required=false → null, aksi halde hata. */
    getSubcommand(required?: boolean): string | null;
    getSubcommandGroup(required?: boolean): string | null;
    /** Otomatik tamamlamada odaktaki seçenek. */
    getFocused(): string | number; getFocused(getFull: true): { name: string; type: number; value: string | number; focused: true };
}

/** discord.js Embed (salt okunur). */
export class Embed { readonly data: APIEmbed; readonly title: string | null; readonly description: string | null; readonly color: number | null; readonly fields: { name: string; value: string; inline?: boolean }[]; toJSON(): APIEmbed; }

export class InteractionResponse {
    id: string; interaction: RepliableInteraction; fetch(): Promise<Message>; edit(o: InteractionReplyOptions): Promise<Message>; delete(): Promise<void>;
    /** Yanıt mesajının düğme/menü tıklamaları (Bot API v1). */
    createMessageComponentCollector(options?: InteractionCollectorOptions): InteractionCollector;
    awaitMessageComponent(options?: InteractionCollectorOptions): Promise<MessageComponentInteraction>;
}

export type InteractionUpdateOptions = string | { content?: string | null; embeds?: (EmbedBuilder | APIEmbed)[]; components?: (ActionRowBuilder | APIActionRowComponent)[]; allowedMentions?: any; fetchReply?: boolean; withResponse?: boolean };

export class BaseInteraction {
    readonly client: Client;
    id: string; type: number; channelId: Snowflake; guildId: Snowflake | null; applicationId: Snowflake; locale: string; guildLocale: string | null;
    token: string; createdTimestamp: number; user: User; member: GuildMember | null;
    readonly guild: Guild | null; readonly channel: TextChannel; readonly createdAt: Date;
    readonly memberPermissions: PermissionsBitField | null;
    inGuild(): boolean; inCachedGuild(): boolean; inRawGuild(): boolean;
    isRepliable(): this is RepliableInteraction;
    isCommand(): this is CommandInteraction; isChatInputCommand(): this is ChatInputCommandInteraction;
    isContextMenuCommand(): this is ContextMenuCommandInteraction;
    isUserContextMenuCommand(): this is UserContextMenuCommandInteraction; isMessageContextMenuCommand(): this is MessageContextMenuCommandInteraction;
    isAutocomplete(): this is AutocompleteInteraction;
    isMessageComponent(): this is MessageComponentInteraction; isButton(): this is ButtonInteraction;
    isStringSelectMenu(): this is StringSelectMenuInteraction; isSelectMenu(): this is AnySelectMenuInteraction; isAnySelectMenu(): this is AnySelectMenuInteraction;
    isUserSelectMenu(): this is UserSelectMenuInteraction; isRoleSelectMenu(): this is RoleSelectMenuInteraction;
    isChannelSelectMenu(): this is ChannelSelectMenuInteraction; isMentionableSelectMenu(): this is MentionableSelectMenuInteraction;
    isModalSubmit(): this is ModalSubmitInteraction;
}
export class RepliableInteraction extends BaseInteraction {
    ephemeral: boolean | null; readonly replied: boolean; readonly deferred: boolean;
    reply(o: InteractionReplyOptions & { fetchReply: true }): Promise<Message>;
    reply(o: InteractionReplyOptions): Promise<InteractionResponse>;
    deferReply(o?: { ephemeral?: boolean; flags?: number }): Promise<InteractionResponse>;
    /** Ertelenmişse yanıtı gönderir, aksi halde yanıtı düzenler (Bot API v1'de gizli yanıt da). */
    editReply(o: InteractionReplyOptions): Promise<Message>;
    followUp(o: InteractionReplyOptions): Promise<Message>;
    fetchReply(): Promise<Message>;
    deleteReply(): Promise<void>;
    /** Form açar (Bot API v1; yanıt verilmeden önce). */
    showModal(modal: ModalBuilder | APIModal): Promise<void>;
    /** Aynı kullanıcının form gönderimi; süre dolarsa InteractionCollectorError. */
    awaitModalSubmit(options: { time: number; filter?: (i: ModalSubmitInteraction) => boolean | Promise<boolean> }): Promise<ModalSubmitInteraction>;
}
export class CommandInteraction extends RepliableInteraction {
    commandType: number; commandName: string; commandId: Snowflake; commandGuildId: Snowflake | null;
    options: CommandInteractionOptionResolver; readonly command: ApplicationCommand | null;
}
export class ChatInputCommandInteraction extends CommandInteraction { toString(): string; }
export class ContextMenuCommandInteraction extends CommandInteraction { targetId: Snowflake; }
export class UserContextMenuCommandInteraction extends ContextMenuCommandInteraction { readonly targetUser: User; readonly targetMember: GuildMember | null; }
export class MessageContextMenuCommandInteraction extends ContextMenuCommandInteraction { readonly targetMessage: Message; }
export class AutocompleteInteraction extends BaseInteraction {
    commandType: number; commandName: string; commandId: Snowflake | null; options: CommandInteractionOptionResolver; responded: boolean;
    /** En çok 25 öneri. */
    respond(choices: { name: string; value: string | number; nameLocalizations?: any }[]): Promise<void>;
}
export class MessageComponentInteraction extends RepliableInteraction {
    customId: string; componentType: number; message: Message; readonly component: ButtonComponent | StringSelectMenuComponent | null;
    /** Bileşenin mesajını yerinde düzenler. */
    update(o: InteractionUpdateOptions): Promise<InteractionResponse | Message>;
    /** Mesaj değişmeden onaylar. */
    deferUpdate(o?: { fetchReply?: boolean }): Promise<InteractionResponse>;
}
export class ButtonInteraction extends MessageComponentInteraction { }
export class StringSelectMenuInteraction extends MessageComponentInteraction { values: string[]; }
/** Varlık menüsü seçimi: values Discord kimlikleri; nesneler koleksiyonlarda. */
declare class EntitySelectMenuInteraction extends MessageComponentInteraction {
    values: Snowflake[];
    users: Collection<Snowflake, User>; members: Collection<Snowflake, GuildMember>;
    roles: Collection<Snowflake, Role>; channels: Collection<Snowflake, TextChannel | VoiceChannel>;
}
export class UserSelectMenuInteraction extends EntitySelectMenuInteraction { }
export class RoleSelectMenuInteraction extends EntitySelectMenuInteraction { }
export class ChannelSelectMenuInteraction extends EntitySelectMenuInteraction { }
export class MentionableSelectMenuInteraction extends EntitySelectMenuInteraction { }
export type AnySelectMenuInteraction = StringSelectMenuInteraction | UserSelectMenuInteraction | RoleSelectMenuInteraction
    | ChannelSelectMenuInteraction | MentionableSelectMenuInteraction;
export { StringSelectMenuInteraction as SelectMenuInteraction };
export class ModalSubmitFields {
    fields: Collection<string, { customId: string; type: number; value: string }>;
    getField(customId: string, type?: number): { customId: string; type: number; value: string };
    getTextInputValue(customId: string): string;
}
export class ModalSubmitInteraction extends RepliableInteraction {
    customId: string; fields: ModalSubmitFields; message: Message | null;
    isFromMessage(): boolean;
    /** Yalnız mesajdaki bileşenden açılan formda. */
    update(o: InteractionUpdateOptions): Promise<InteractionResponse | Message>;
    deferUpdate(o?: { fetchReply?: boolean }): Promise<InteractionResponse>;
}
export type Interaction = ChatInputCommandInteraction | UserContextMenuCommandInteraction | MessageContextMenuCommandInteraction
    | AutocompleteInteraction | ButtonInteraction | AnySelectMenuInteraction | ModalSubmitInteraction;

export interface InteractionCollectorOptions {
    filter?: (i: MessageComponentInteraction) => boolean | Promise<boolean>; time?: number; idle?: number; max?: number;
    /** ComponentType.Button | StringSelect */ componentType?: number;
}
export class InteractionCollector extends EventEmitter {
    collected: Collection<string, MessageComponentInteraction>; users: Collection<Snowflake, User>; total: number; ended: boolean;
    messageId: Snowflake | null; channelId: Snowflake | null; guildId: Snowflake | null; componentType: number | null;
    stop(reason?: string): void; resetTimer(options?: { time?: number; idle?: number }): void;
    on(event: 'collect', fn: (i: MessageComponentInteraction) => void): this;
    on(event: 'end', fn: (collected: Collection<string, MessageComponentInteraction>, reason: string) => void): this;
    on(event: string, fn: (...a: any[]) => void): this;
}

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
    /** Bot API v1, GuildPresences intent'i. */
    presenceUpdate: [oldPresence: any, newPresence: any];
    /** Bot API v1 toplu silme (tek tek messageDelete gelmez). */
    messageDeleteBulk: [messages: Collection<Snowflake, Message>, channel: TextChannel];
    messageReactionRemoveAll: [message: Message, reactions: Collection<string, MessageReaction>];
    messageReactionRemoveEmoji: [reaction: MessageReaction];
    /** Bot API v1, GuildMessagePolls / DirectMessagePolls intent'i. Önbellekteki anketin voteCount'u güncellenir; yoksa şık kısmi. Anketin bitişi messageUpdate ile gelir (poll.resultsFinalized). */
    messagePollVoteAdd: [pollAnswer: PollAnswer, userId: Snowflake];
    messagePollVoteRemove: [pollAnswer: PollAnswer, userId: Snowflake];
    /** Bot API v1, AutoModerationExecution (ya da GuildModeration) intent'i. */
    autoModerationActionExecution: [execution: AutoModerationActionExecution];
    /** Bot API v1, GuildModeration (ya da AutoModerationExecution) intent'i; "Denetim Kaydını Görüntüle" izni. */
    guildAuditLogEntryCreate: [entry: any, guild: Guild];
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
    /** guild.emojis.fetch() ile yüklenmiş bütün kanal emojileri. */
    readonly emojis: { cache: Collection<Snowflake, GuildEmoji>; resolve(x: any): GuildEmoji | null; resolveId(x: any): Snowflake };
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
