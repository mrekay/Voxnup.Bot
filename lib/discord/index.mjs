// @voxnup/bot/discord — ESM girişi: aynı CommonJS modülünü yeniden dışa aktarır (tek örnek).
// import { Client, GatewayIntentBits } from '@voxnup/bot/discord';
import cjs from './index.js';

export const {
    version, voxnupVersion, Client, ClientApplication, REST, Routes, Collection, SnowflakeUtil,
    GatewayIntentBits, Partials, Events, ChannelType, ApplicationCommandType, ApplicationCommandOptionType,
    InteractionType, InteractionResponseType, MessageFlags, MessageType, ActivityType, PresenceUpdateStatus,
    InteractionContextType, ApplicationIntegrationType, ButtonStyle, TextInputStyle, ComponentType, Status,
    Locale, GuildVerificationLevel, OverwriteType, Colors, resolveColor, BitField, PermissionsBitField,
    PermissionFlagsBits, IntentsBitField, MessageFlagsBitField, EmbedBuilder, Embed, SlashCommandBuilder,
    SlashCommandStringOption, SlashCommandIntegerOption, SlashCommandNumberOption, SlashCommandBooleanOption,
    SlashCommandUserOption, SlashCommandRoleOption, SlashCommandChannelOption, SlashCommandMentionableOption,
    SlashCommandAttachmentOption, SlashCommandSubcommandBuilder, SlashCommandSubcommandGroupBuilder,
    ActionRowBuilder, ButtonBuilder, StringSelectMenuBuilder, StringSelectMenuOptionBuilder,
    UserSelectMenuBuilder, RoleSelectMenuBuilder, ChannelSelectMenuBuilder, MentionableSelectMenuBuilder,
    ModalBuilder, TextInputBuilder, AttachmentBuilder, ContextMenuCommandBuilder, PollBuilder, WebhookClient,
    ShardingManager, Base, User, ClientUser, Presence, Activity, Guild, Role, GuildMember, VoiceState,
    BaseChannel, GuildChannel, BaseGuildTextChannel, BaseGuildVoiceChannel, TextChannel, NewsChannel,
    VoiceChannel, StageChannel, ThreadChannel, CategoryChannel, DMChannel, Message, MessageMentions,
    MessageReaction, ReactionEmoji, Typing, Collector, MessageCollector, ReactionCollector,
    ApplicationCommand, CommandInteraction, ChatInputCommandInteraction, BaseInteraction,
    CommandInteractionOptionResolver, InteractionResponse, InteractionCallbackResponse, UserManager,
    ChannelManager, GuildManager, GuildMemberManager, GuildChannelManager, RoleManager, MessageManager,
    ApplicationCommandManager, GuildApplicationCommandManager, DiscordjsError, DiscordjsTypeError,
    DiscordjsRangeError, DiscordAPIError, VoxnupUnsupportedError, DiscordjsErrorCodes, Formatters,
    TimestampStyles, HeadingLevel, escapeMarkdown, cleanContent, bold, italic, strikethrough, spoiler,
    underline, inlineCode, codeBlock, quote, blockQuote, hideLinkEmbed, hyperlink, userMention,
    channelMention, roleMention, chatInputApplicationCommandMention, formatEmoji, heading, subtext,
    unorderedList, orderedList, time, toVoxnupCommand, PERM_TO_VOXNUP,
    ComponentBuilder, Component, ActionRow, ButtonComponent, StringSelectMenuComponent, TextInputComponent,
    InteractionCollector, ContextMenuCommandInteraction, UserContextMenuCommandInteraction,
    MessageContextMenuCommandInteraction, AutocompleteInteraction, MessageComponentInteraction, ButtonInteraction,
    StringSelectMenuInteraction, SelectMenuInteraction, ModalSubmitInteraction, ModalSubmitFields,
    PermissionOverwrites, Invite, Webhook, GuildAuditLogs, GuildAuditLogsEntry, GuildBanManager,
    GuildInviteManager, PermissionOverwriteManager, toVoxnupComponents, PERM_TO_VOXNUP_ROOM,
} = cjs;
export default cjs;
