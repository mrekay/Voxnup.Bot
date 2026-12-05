'use strict';
/**
 * @voxnup/bot/discord — discord.js v14 uyumluluk modülü.
 *
 *   const { Client, GatewayIntentBits, Events } = require('@voxnup/bot/discord'); // require('discord.js') yerine
 *
 * discord.js API'sini Voxnup bot protokolünün üstünde taklit eder; Voxnup sunucusunda Discord API'si
 * yoktur. Desteklenmeyen her API "Voxnup'ta henüz desteklenmiyor: X" hatası verir.
 * Ayrıntı: README "Discord botunu taşıma", iç yapı: docs/INTERNALS.md.
 */
const constants = require('./util/constants');
const bitfield = require('./util/bitfield');
const formatters = require('./util/formatters');
const errors = require('./util/errors');
const { Collection } = require('./util/collection');
const { SnowflakeUtil } = require('./util/snowflake');
const builders = require('./builders');
const S = require('./structures');
const M = require('./managers');
const { Client, ClientApplication, DJS_VERSION } = require('./client');
const { REST, Routes } = require('./rest');
const pkg = require('../../package.json');

const unsupportedClass = (label) => class { constructor() { errors.unsupported(label); } };

const Discord = {
    version: DJS_VERSION,
    voxnupVersion: pkg.version,

    Client, ClientApplication, REST, Routes, Collection, SnowflakeUtil,
    // sabitler
    GatewayIntentBits: constants.GatewayIntentBits, Partials: constants.Partials, Events: constants.Events,
    ChannelType: constants.ChannelType, ApplicationCommandType: constants.ApplicationCommandType,
    ApplicationCommandOptionType: constants.ApplicationCommandOptionType, InteractionType: constants.InteractionType,
    InteractionResponseType: constants.InteractionResponseType, MessageFlags: constants.MessageFlags,
    MessageType: constants.MessageType, ActivityType: constants.ActivityType, PresenceUpdateStatus: constants.PresenceUpdateStatus,
    InteractionContextType: constants.InteractionContextType, ApplicationIntegrationType: constants.ApplicationIntegrationType,
    ButtonStyle: constants.ButtonStyle, TextInputStyle: constants.TextInputStyle, ComponentType: constants.ComponentType,
    Status: constants.Status, Locale: constants.Locale, GuildVerificationLevel: constants.GuildVerificationLevel,
    OverwriteType: constants.OverwriteType, Colors: constants.Colors, resolveColor: constants.resolveColor,
    // bit alanları
    BitField: bitfield.BitField, PermissionsBitField: bitfield.PermissionsBitField, PermissionFlagsBits: bitfield.PermissionFlagsBits,
    IntentsBitField: bitfield.IntentsBitField, MessageFlagsBitField: bitfield.MessageFlagsBitField,
    // kurucular
    EmbedBuilder: builders.EmbedBuilder, Embed: builders.Embed,
    SlashCommandBuilder: builders.SlashCommandBuilder, SlashCommandStringOption: builders.SlashCommandStringOption,
    SlashCommandIntegerOption: builders.SlashCommandIntegerOption, SlashCommandNumberOption: builders.SlashCommandNumberOption,
    SlashCommandBooleanOption: builders.SlashCommandBooleanOption, SlashCommandUserOption: builders.SlashCommandUserOption,
    SlashCommandRoleOption: builders.SlashCommandRoleOption, SlashCommandChannelOption: builders.SlashCommandChannelOption,
    SlashCommandMentionableOption: builders.SlashCommandMentionableOption, SlashCommandAttachmentOption: builders.SlashCommandAttachmentOption,
    SlashCommandSubcommandBuilder: builders.SlashCommandSubcommandBuilder, SlashCommandSubcommandGroupBuilder: builders.SlashCommandSubcommandGroupBuilder,
    ActionRowBuilder: builders.ActionRowBuilder, ButtonBuilder: builders.ButtonBuilder,
    StringSelectMenuBuilder: builders.StringSelectMenuBuilder, StringSelectMenuOptionBuilder: builders.StringSelectMenuOptionBuilder,
    UserSelectMenuBuilder: builders.UserSelectMenuBuilder, RoleSelectMenuBuilder: builders.RoleSelectMenuBuilder,
    ChannelSelectMenuBuilder: builders.ChannelSelectMenuBuilder, MentionableSelectMenuBuilder: builders.MentionableSelectMenuBuilder,
    ModalBuilder: builders.ModalBuilder, TextInputBuilder: builders.TextInputBuilder, AttachmentBuilder: builders.AttachmentBuilder,
    ContextMenuCommandBuilder: builders.ContextMenuCommandBuilder, PollBuilder: builders.PollBuilder,
    WebhookClient: unsupportedClass('WebhookClient (Voxnup webhook adresine doğrudan HTTP POST atın)'),
    ShardingManager: unsupportedClass('Parçalama (ShardingManager; Voxnup botları tek bağlantıyla çalışır)'),
    // yapılar
    Base: S.Base, User: S.User, ClientUser: S.ClientUser, Presence: S.Presence, Activity: S.Activity,
    Guild: S.Guild, Role: S.Role, GuildMember: S.GuildMember, VoiceState: S.VoiceState,
    BaseChannel: S.BaseChannel, GuildChannel: S.GuildChannelBase, BaseGuildTextChannel: S.GuildChannelBase,
    BaseGuildVoiceChannel: S.VoiceChannel, TextChannel: S.TextChannel, NewsChannel: S.NewsChannel,
    VoiceChannel: S.VoiceChannel, StageChannel: S.StageChannel, ThreadChannel: S.ThreadChannel,
    CategoryChannel: S.CategoryChannel, DMChannel: S.DMChannel,
    Message: S.Message, MessageMentions: S.MessageMentions, MessageReaction: S.MessageReaction, ReactionEmoji: S.ReactionEmoji,
    Typing: S.Typing, Collector: S.Collector, MessageCollector: S.MessageCollector, ReactionCollector: S.ReactionCollector,
    ApplicationCommand: S.ApplicationCommand, CommandInteraction: S.ChatInputCommandInteraction,
    ChatInputCommandInteraction: S.ChatInputCommandInteraction, BaseInteraction: S.ChatInputCommandInteraction,
    CommandInteractionOptionResolver: S.CommandInteractionOptionResolver, InteractionResponse: S.InteractionResponse,
    InteractionCallbackResponse: S.InteractionCallbackResponse,
    // yöneticiler
    UserManager: M.UserManager, ChannelManager: M.ChannelManager, GuildManager: M.GuildManager,
    GuildMemberManager: M.GuildMemberManager, GuildChannelManager: M.GuildChannelManager, RoleManager: M.RoleManager,
    MessageManager: M.MessageManager, ApplicationCommandManager: M.ApplicationCommandManager,
    GuildApplicationCommandManager: M.GuildApplicationCommandManager,
    // hatalar
    DiscordjsError: errors.DiscordjsError, DiscordjsTypeError: errors.DiscordjsTypeError,
    DiscordjsRangeError: errors.DiscordjsRangeError, DiscordAPIError: errors.DiscordAPIError,
    VoxnupUnsupportedError: errors.VoxnupUnsupportedError,
    DiscordjsErrorCodes: Object.freeze({
        TokenInvalid: 'TokenInvalid', ClientMissingIntents: 'ClientMissingIntents', InteractionAlreadyReplied: 'InteractionAlreadyReplied',
        InteractionNotReplied: 'InteractionNotReplied', MessageEmpty: 'MessageEmpty', VoxnupUnsupported: 'VOXNUP_UNSUPPORTED',
    }),
    // biçimlendiriciler
    Formatters: formatters.Formatters, TimestampStyles: formatters.TimestampStyles, HeadingLevel: formatters.HeadingLevel,
    escapeMarkdown: formatters.escapeMarkdown, cleanContent: formatters.cleanContent,
    bold: formatters.bold, italic: formatters.italic, strikethrough: formatters.strikethrough, spoiler: formatters.spoiler,
    underline: formatters.underline, inlineCode: formatters.inlineCode, codeBlock: formatters.codeBlock, quote: formatters.quote,
    blockQuote: formatters.blockQuote, hideLinkEmbed: formatters.hideLinkEmbed, hyperlink: formatters.hyperlink,
    userMention: formatters.userMention, channelMention: formatters.channelMention, roleMention: formatters.roleMention,
    chatInputApplicationCommandMention: formatters.chatInputApplicationCommandMention, formatEmoji: formatters.formatEmoji,
    heading: formatters.heading, subtext: formatters.subtext, unorderedList: formatters.unorderedList,
    orderedList: formatters.orderedList, time: formatters.time,
    /** Voxnup'a özgü yardımcılar (test ve önizleme). */
    toVoxnupCommand: builders.toVoxnupCommand,
    PERM_TO_VOXNUP: bitfield.PERM_TO_VOXNUP,
};
Discord.default = Discord;

module.exports = Discord;
