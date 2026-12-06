'use strict';
/** discord.js v14 / discord-api-types sabitleri (değerler Discord'la aynı). */
const freeze = Object.freeze;

const GatewayIntentBits = freeze({
    Guilds: 1, GuildMembers: 2, GuildModeration: 4, GuildBans: 4, GuildEmojisAndStickers: 8, GuildExpressions: 8,
    GuildIntegrations: 16, GuildWebhooks: 32, GuildInvites: 64, GuildVoiceStates: 128, GuildPresences: 256,
    GuildMessages: 512, GuildMessageReactions: 1024, GuildMessageTyping: 2048, DirectMessages: 4096,
    DirectMessageReactions: 8192, DirectMessageTyping: 16384, MessageContent: 32768, GuildScheduledEvents: 65536,
    AutoModerationConfiguration: 1048576, AutoModerationExecution: 2097152, GuildMessagePolls: 16777216, DirectMessagePolls: 33554432,
});

const Partials = freeze({ User: 0, Channel: 1, GuildMember: 2, Message: 3, Reaction: 4, GuildScheduledEvent: 5, ThreadMember: 6, Poll: 7, PollAnswer: 8, SoundboardSound: 9 });

const Events = freeze({
    ClientReady: 'clientReady', Debug: 'debug', Error: 'error', Warn: 'warn', Invalidated: 'invalidated', Raw: 'raw',
    MessageCreate: 'messageCreate', MessageUpdate: 'messageUpdate', MessageDelete: 'messageDelete', MessageBulkDelete: 'messageDeleteBulk',
    MessageReactionAdd: 'messageReactionAdd', MessageReactionRemove: 'messageReactionRemove',
    MessageReactionRemoveAll: 'messageReactionRemoveAll', MessageReactionRemoveEmoji: 'messageReactionRemoveEmoji',
    MessagePollVoteAdd: 'messagePollVoteAdd', MessagePollVoteRemove: 'messagePollVoteRemove',
    InteractionCreate: 'interactionCreate', ApplicationCommandPermissionsUpdate: 'applicationCommandPermissionsUpdate',
    GuildCreate: 'guildCreate', GuildDelete: 'guildDelete', GuildUpdate: 'guildUpdate', GuildAvailable: 'guildAvailable', GuildUnavailable: 'guildUnavailable',
    GuildMemberAdd: 'guildMemberAdd', GuildMemberRemove: 'guildMemberRemove', GuildMemberUpdate: 'guildMemberUpdate', GuildMemberAvailable: 'guildMemberAvailable',
    GuildMembersChunk: 'guildMembersChunk', GuildBanAdd: 'guildBanAdd', GuildBanRemove: 'guildBanRemove',
    GuildRoleCreate: 'roleCreate', GuildRoleDelete: 'roleDelete', GuildRoleUpdate: 'roleUpdate',
    ChannelCreate: 'channelCreate', ChannelDelete: 'channelDelete', ChannelUpdate: 'channelUpdate', ChannelPinsUpdate: 'channelPinsUpdate',
    ThreadCreate: 'threadCreate', ThreadDelete: 'threadDelete', ThreadUpdate: 'threadUpdate',
    TypingStart: 'typingStart', UserUpdate: 'userUpdate', PresenceUpdate: 'presenceUpdate', VoiceStateUpdate: 'voiceStateUpdate',
    WebhooksUpdate: 'webhooksUpdate', InviteCreate: 'inviteCreate', InviteDelete: 'inviteDelete',
    ShardDisconnect: 'shardDisconnect', ShardError: 'shardError', ShardReady: 'shardReady', ShardReconnecting: 'shardReconnecting', ShardResume: 'shardResume',
    AutoModerationActionExecution: 'autoModerationActionExecution', CacheSweep: 'cacheSweep',
});

const ChannelType = freeze({
    GuildText: 0, DM: 1, GuildVoice: 2, GroupDM: 3, GuildCategory: 4, GuildAnnouncement: 5,
    AnnouncementThread: 10, PublicThread: 11, PrivateThread: 12, GuildStageVoice: 13, GuildDirectory: 14, GuildForum: 15, GuildMedia: 16,
});
const ApplicationCommandType = freeze({ ChatInput: 1, User: 2, Message: 3, PrimaryEntryPoint: 4 });
const ApplicationCommandOptionType = freeze({
    Subcommand: 1, SubcommandGroup: 2, String: 3, Integer: 4, Boolean: 5, User: 6, Channel: 7, Role: 8, Mentionable: 9, Number: 10, Attachment: 11,
});
const InteractionType = freeze({ Ping: 1, ApplicationCommand: 2, MessageComponent: 3, ApplicationCommandAutocomplete: 4, ModalSubmit: 5 });
const InteractionResponseType = freeze({
    Pong: 1, ChannelMessageWithSource: 4, DeferredChannelMessageWithSource: 5, DeferredMessageUpdate: 6, UpdateMessage: 7,
    ApplicationCommandAutocompleteResult: 8, Modal: 9, PremiumRequired: 10, LaunchActivity: 12,
});
const MessageFlags = freeze({
    Crossposted: 1, IsCrosspost: 2, SuppressEmbeds: 4, SourceMessageDeleted: 8, Urgent: 16, HasThread: 32,
    Ephemeral: 64, Loading: 128, FailedToMentionSomeRolesInThread: 256, SuppressNotifications: 4096, IsVoiceMessage: 8192,
    HasSnapshot: 16384, IsComponentsV2: 32768,
});
const MessageType = freeze({
    Default: 0, RecipientAdd: 1, RecipientRemove: 2, Call: 3, ChannelNameChange: 4, ChannelIconChange: 5, ChannelPinnedMessage: 6,
    UserJoin: 7, ThreadCreated: 18, Reply: 19, ChatInputCommand: 20, ThreadStarterMessage: 21, ContextMenuCommand: 23, AutoModerationAction: 24,
});
const ActivityType = freeze({ Playing: 0, Streaming: 1, Listening: 2, Watching: 3, Custom: 4, Competing: 5 });
const PresenceUpdateStatus = freeze({ Online: 'online', DoNotDisturb: 'dnd', Idle: 'idle', Invisible: 'invisible', Offline: 'offline' });
const InteractionContextType = freeze({ Guild: 0, BotDM: 1, PrivateChannel: 2 });
const ApplicationIntegrationType = freeze({ GuildInstall: 0, UserInstall: 1 });
const ButtonStyle = freeze({ Primary: 1, Secondary: 2, Success: 3, Danger: 4, Link: 5, Premium: 6 });
const TextInputStyle = freeze({ Short: 1, Paragraph: 2 });
const ComponentType = freeze({
    ActionRow: 1, Button: 2, StringSelect: 3, TextInput: 4, UserSelect: 5, RoleSelect: 6, MentionableSelect: 7, ChannelSelect: 8,
    Section: 9, TextDisplay: 10, Thumbnail: 11, MediaGallery: 12, File: 13, Separator: 14, Container: 17, Label: 18,
});
const Status = freeze({ Ready: 0, Connecting: 1, Reconnecting: 2, Idle: 3, Nearly: 4, Disconnected: 5, WaitingForGuilds: 6, Identifying: 7, Resuming: 8 });
const Locale = freeze({
    Turkish: 'tr', EnglishUS: 'en-US', EnglishGB: 'en-GB', German: 'de', Russian: 'ru', French: 'fr', SpanishES: 'es-ES',
});
const GuildVerificationLevel = freeze({ None: 0, Low: 1, Medium: 2, High: 3, VeryHigh: 4 });
const OverwriteType = freeze({ Role: 0, Member: 1 });

const Colors = freeze({
    Default: 0x000000, White: 0xffffff, Aqua: 0x1abc9c, Green: 0x57f287, Blue: 0x3498db, Yellow: 0xfee75c,
    Purple: 0x9b59b6, LuminousVividPink: 0xe91e63, Fuchsia: 0xeb459e, Gold: 0xf1c40f, Orange: 0xe67e22,
    Red: 0xed4245, Grey: 0x95a5a6, Navy: 0x34495e, DarkAqua: 0x11806a, DarkGreen: 0x1f8b4c, DarkBlue: 0x206694,
    DarkPurple: 0x71368a, DarkVividPink: 0xad1457, DarkGold: 0xc27c0e, DarkOrange: 0xa84300, DarkRed: 0x992d22,
    DarkGrey: 0x979c9f, DarkerGrey: 0x7f8c8d, LightGrey: 0xbcc0c0, DarkNavy: 0x2c3e50, Blurple: 0x5865f2,
    Greyple: 0x99aab5, DarkButNotBlack: 0x2c2f33, NotQuiteBlack: 0x23272a,
});

function resolveColor(c) {
    if (c === null || c === undefined) return c;
    if (typeof c === 'number') {
        if (c < 0 || c > 0xffffff || !Number.isFinite(c)) throw new RangeError('Renk 0 ile 0xFFFFFF arasında olmalı.');
        return Math.trunc(c);
    }
    if (Array.isArray(c)) return ((c[0] & 255) << 16) | ((c[1] & 255) << 8) | (c[2] & 255);
    if (typeof c === 'string') {
        if (c === 'Random') return Math.floor(Math.random() * 0xffffff);
        if (Object.prototype.hasOwnProperty.call(Colors, c)) return Colors[c];
        const hex = c.trim().replace(/^#|^0x/i, '');
        if (/^[0-9a-f]{6}$/i.test(hex)) return parseInt(hex, 16);
        if (/^[0-9a-f]{3}$/i.test(hex)) return parseInt(hex.split('').map((x) => x + x).join(''), 16);
    }
    throw new TypeError('Geçersiz renk: ' + String(c));
}

module.exports = {
    GatewayIntentBits, Partials, Events, ChannelType, ApplicationCommandType, ApplicationCommandOptionType,
    InteractionType, InteractionResponseType, MessageFlags, MessageType, ActivityType, PresenceUpdateStatus,
    InteractionContextType, ApplicationIntegrationType, ButtonStyle, TextInputStyle, ComponentType, Status, Locale,
    GuildVerificationLevel, OverwriteType, Colors, resolveColor,
};
