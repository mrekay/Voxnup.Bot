'use strict';
/**
 * @voxnup/bot — Voxnup botlarını Node.js'te yazmak için resmi kütüphane.
 *   const { VoxBot, EmbedBuilder } = require('@voxnup/bot');
 */
const { VoxBot } = require('./bot');
const { EmbedBuilder, Colors } = require('./embed');
const { RateLimiter } = require('./rate-limiter');
const { LoginError } = require('./net/api');
const { ENVIRONMENTS } = require('./host');
const { probeCore } = require('./core/loader');
const pkg = require('../package.json');

// SDK çekirdeğinin sınıfları (Bot Manager'daki globallerle aynı): bileşen kurucuları ve VoxApiError.
const G = probeCore().G;

module.exports = {
    VoxBot,
    EmbedBuilder,
    Colors,
    RateLimiter,
    LoginError,
    Environments: ENVIRONMENTS,
    VoxApiError: G.VoxApiError,
    ButtonBuilder: G.ButtonBuilder,
    ActionRowBuilder: G.ActionRowBuilder,
    StringSelectMenuBuilder: G.StringSelectMenuBuilder,
    TextInputBuilder: G.TextInputBuilder,
    UserSelectMenuBuilder: G.UserSelectMenuBuilder,
    RoleSelectMenuBuilder: G.RoleSelectMenuBuilder,
    RoomSelectMenuBuilder: G.RoomSelectMenuBuilder,
    MentionableSelectMenuBuilder: G.MentionableSelectMenuBuilder,
    ModalBuilder: G.ModalBuilder,
    PollBuilder: G.PollBuilder,
    ButtonStyle: G.ButtonStyle,
    TextInputStyle: G.TextInputStyle,
    ComponentType: G.ComponentType,
    version: pkg.version,
};
// Bot Manager'daki v1 adı (voxnup.bots) ile de erişilebilsin.
module.exports.bots = VoxBot;
module.exports.default = module.exports;
