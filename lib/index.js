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
const pkg = require('../package.json');

module.exports = {
    VoxBot,
    EmbedBuilder,
    Colors,
    RateLimiter,
    LoginError,
    Environments: ENVIRONMENTS,
    version: pkg.version,
};
// Bot Manager'daki v1 adı (voxnup.bots) ile de erişilebilsin.
module.exports.bots = VoxBot;
module.exports.default = module.exports;
