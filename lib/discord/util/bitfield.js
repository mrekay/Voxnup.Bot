'use strict';
/**
 * BitField, PermissionsBitField, IntentsBitField, MessageFlagsBitField ve Discord izin bitleri ↔
 * Voxnup kanal izinleri eşlemesi.
 *
 * Eşleme Voxnup PHP classes/DiscordTemplate.php (ROLE_BITS) ile aynıdır: Discord şablonu içe
 * aktarılırken izinler bu tabloyla çevrilir, burada ters yönde okunur. İzin bitleri YALNIZ BİLGİDİR
 * (member.permissions.has(...) gibi yerel kontroller); asıl yetki denetimini her istekte sunucu yapar.
 */
const { GatewayIntentBits, MessageFlags } = require('./constants');
const { DiscordjsRangeError, compatError } = require('./errors');

const bit = (n) => 1n << BigInt(n);

const PermissionFlagsBits = Object.freeze({
    CreateInstantInvite: bit(0), KickMembers: bit(1), BanMembers: bit(2), Administrator: bit(3),
    ManageChannels: bit(4), ManageGuild: bit(5), AddReactions: bit(6), ViewAuditLog: bit(7),
    PrioritySpeaker: bit(8), Stream: bit(9), ViewChannel: bit(10), SendMessages: bit(11),
    SendTTSMessages: bit(12), ManageMessages: bit(13), EmbedLinks: bit(14), AttachFiles: bit(15),
    ReadMessageHistory: bit(16), MentionEveryone: bit(17), UseExternalEmojis: bit(18), ViewGuildInsights: bit(19),
    Connect: bit(20), Speak: bit(21), MuteMembers: bit(22), DeafenMembers: bit(23),
    MoveMembers: bit(24), UseVAD: bit(25), ChangeNickname: bit(26), ManageNicknames: bit(27),
    ManageRoles: bit(28), ManageWebhooks: bit(29), ManageGuildExpressions: bit(30), ManageEmojisAndStickers: bit(30),
    UseApplicationCommands: bit(31), RequestToSpeak: bit(32), ManageEvents: bit(33), ManageThreads: bit(34),
    CreatePublicThreads: bit(35), CreatePrivateThreads: bit(36), UseExternalStickers: bit(37), SendMessagesInThreads: bit(38),
    UseEmbeddedActivities: bit(39), ModerateMembers: bit(40), ViewCreatorMonetizationAnalytics: bit(41), UseSoundboard: bit(42),
    CreateGuildExpressions: bit(43), CreateEvents: bit(44), UseExternalSounds: bit(45), SendVoiceMessages: bit(46),
    SetVoiceChannelStatus: bit(48), SendPolls: bit(49), UseExternalApps: bit(50), PinMessages: bit(51), BypassSlowmode: bit(52),
});

/** Discord izin biti → Voxnup kanal izni (get_member_perms 'perms' listesindeki adlar). */
const PERM_TO_VOXNUP = Object.freeze({
    CreateInstantInvite: 'create_invitation',
    KickMembers: 'kick_confirm_reject_members',
    BanMembers: 'block_members',
    Administrator: 'administrator',
    ManageChannels: 'manage_rooms',
    ManageGuild: 'manage_channel',
    AddReactions: 'add_reactions',
    ViewAuditLog: 'view_audit_log',
    PrioritySpeaker: 'priority_speaker',
    Stream: 'stream',
    ViewChannel: 'view_rooms',
    SendMessages: 'send_messages',
    SendTTSMessages: 'send_tts_messages',
    ManageMessages: 'manage_messages',
    EmbedLinks: 'embed_links',
    AttachFiles: 'attach_files',
    ReadMessageHistory: 'read_message_history',
    MentionEveryone: 'mention_everyone',
    ViewGuildInsights: 'view_channel_information',
    Connect: 'connect',
    Speak: 'speak',
    MuteMembers: 'mute_members',
    DeafenMembers: 'deafen_members',
    MoveMembers: 'move_members',
    ChangeNickname: 'change_nickname',
    ManageNicknames: 'manage_nicknames',
    ManageRoles: 'manage_roles',
    ManageWebhooks: 'manage_channel',
    ManageGuildExpressions: 'manage_emoticons',
    ManageEmojisAndStickers: 'manage_emoticons',
    UseApplicationCommands: 'use_application_commands',
    ManageThreads: 'manage_threads',
    CreatePublicThreads: 'create_public_threads',
    SendMessagesInThreads: 'send_messages',
    ModerateMembers: 'timeout_members',
    UseSoundboard: 'use_voice_panel',
    CreateGuildExpressions: 'create_emoticons',
    SendVoiceMessages: 'send_voice_message',
    SetVoiceChannelStatus: 'voice_channel_status',
    PinMessages: 'manage_messages',
    BypassSlowmode: 'manage_messages',
});
/**
 * Discord izin biti → Voxnup ODA izni (izin kaydı / permissionOverwrites; ops.md §6 oda düzeyi).
 * Oda izinlerinin adları kanal izinlerinden ayrıdır (view_room, manage_room, manage_permissions...).
 */
const PERM_TO_VOXNUP_ROOM = Object.freeze({
    ViewChannel: 'view_room',
    ManageChannels: 'manage_room',
    ManageRoles: 'manage_permissions',
    SendMessages: 'send_messages',
    SendMessagesInThreads: 'send_messages',
    EmbedLinks: 'embed_links',
    AttachFiles: 'attach_files',
    AddReactions: 'add_reactions',
    UseExternalEmojis: 'use_external_emojis',
    UseExternalStickers: 'use_external_stickers',
    MentionEveryone: 'mention_everyone',
    ManageMessages: 'manage_messages',
    PinMessages: 'pin_messages',
    BypassSlowmode: 'bypass_slowmode',
    ReadMessageHistory: 'read_message_history',
    SendVoiceMessages: 'send_voice_message',
    Connect: 'connect',
    Speak: 'speak',
    Stream: 'stream',
    UseSoundboard: 'use_voice_panel',
    MuteMembers: 'mute_members',
    DeafenMembers: 'deafen_members',
    MoveMembers: 'move_members',
    SendTTSMessages: 'send_tts_messages',
    PrioritySpeaker: 'priority_speaker',
    SetVoiceChannelStatus: 'voice_channel_status',
    CreatePublicThreads: 'create_public_threads',
});
/** Voxnup'ta ayrı bir izni olmayan, her üyeye açık olanlar (sunucuda taban açık). */
const OPEN_TO_MEMBERS = ['UseExternalEmojis', 'UseExternalStickers', 'UseVAD', 'RequestToSpeak'];

/** Slash komutu required_perm olarak kabul edilen adlar (sunucu PERM_NAMES: kanal + oda izinleri). */
const VOXNUP_PERM_NAMES = new Set([
    'view_rooms', 'manage_rooms', 'manage_roles', 'create_emoticons', 'manage_emoticons', 'view_audit_log',
    'view_channel_information', 'manage_channel', 'create_invitation', 'kick_confirm_reject_members', 'block_members',
    'timeout_members', 'send_messages', 'mention_everyone', 'mention_users', 'embed_links', 'attach_files',
    'add_reactions', 'manage_messages', 'read_message_history', 'send_voice_message', 'connect', 'speak', 'stream',
    'use_voice_panel', 'mute_members', 'deafen_members', 'move_members', 'administrator', 'ping', 'show_seperated',
    'send_tts_messages', 'priority_speaker', 'voice_channel_status', 'change_nickname', 'manage_nicknames',
    'create_public_threads', 'manage_threads', 'use_application_commands',
    'view_room', 'manage_room', 'manage_permissions', 'use_external_emojis', 'use_external_stickers', 'pin_messages', 'bypass_slowmode',
]);

/** default_member_permissions birden çok bit içerirse en "güçlü" olanı seçilir (Voxnup komutu tek izinle kısıtlar). */
const REQUIRED_ORDER = ['Administrator', 'ManageGuild', 'ManageRoles', 'ManageChannels', 'KickMembers', 'BanMembers',
    'ModerateMembers', 'ManageMessages', 'ManageThreads', 'ManageNicknames', 'MuteMembers', 'DeafenMembers', 'MoveMembers',
    'ManageWebhooks', 'ManageGuildExpressions', 'ViewAuditLog', 'MentionEveryone'];

class BitField {
    constructor(bits = this.constructor.DefaultBit) {
        this.bitfield = this.constructor.resolve(bits);
    }
    any(bit) { return (this.bitfield & this.constructor.resolve(bit)) !== this.constructor.DefaultBit; }
    equals(bit) { return this.bitfield === this.constructor.resolve(bit); }
    has(bit) { const b = this.constructor.resolve(bit); return (this.bitfield & b) === b; }
    missing(bits, ...hasParams) { return new this.constructor(bits).remove(this).toArray(...hasParams); }
    freeze() { return Object.freeze(this); }
    add(...bits) {
        let total = this.constructor.DefaultBit;
        for (const b of bits) total |= this.constructor.resolve(b);
        if (Object.isFrozen(this)) return new this.constructor(this.bitfield | total);
        this.bitfield |= total;
        return this;
    }
    remove(...bits) {
        let total = this.constructor.DefaultBit;
        for (const b of bits) total |= this.constructor.resolve(b);
        if (Object.isFrozen(this)) return new this.constructor(this.bitfield & ~total);
        this.bitfield &= ~total;
        return this;
    }
    serialize(...hasParams) {
        const out = {};
        for (const [k, v] of Object.entries(this.constructor.Flags)) if (Number.isNaN(Number(k))) out[k] = this.has(v, ...hasParams);
        return out;
    }
    toArray(...hasParams) {
        const out = [];
        const seen = new Set();
        for (const [k, v] of Object.entries(this.constructor.Flags)) {
            if (!Number.isNaN(Number(k)) || seen.has(v)) continue;
            if (this.has(v, ...hasParams)) { out.push(k); seen.add(v); }
        }
        return out;
    }
    toJSON() { return typeof this.bitfield === 'number' ? this.bitfield : this.bitfield.toString(); }
    valueOf() { return this.bitfield; }
    *[Symbol.iterator](...hasParams) { yield* this.toArray(...hasParams); }

    static resolve(bit) {
        const { DefaultBit } = this;
        if (bit === undefined || bit === null) return DefaultBit;
        if (typeof DefaultBit === typeof bit && bit >= DefaultBit) return bit;
        if (bit instanceof BitField) return bit.bitfield;
        if (Array.isArray(bit)) return bit.map((b) => this.resolve(b)).reduce((a, b) => a | b, DefaultBit);
        if (typeof bit === 'string') {
            if (!Number.isNaN(Number(bit)) && bit.trim() !== '') return typeof DefaultBit === 'bigint' ? BigInt(bit) : Number(bit);
            if (this.Flags[bit] !== undefined) return this.Flags[bit];
        }
        if (typeof DefaultBit === 'bigint' && typeof bit === 'number' && Number.isInteger(bit) && bit >= 0) return BigInt(bit);
        if (bit && bit.bitfield !== undefined) return this.resolve(bit.bitfield);
        throw new DiscordjsRangeError('Geçersiz bit alanı değeri: ' + String(bit), 'BitFieldInvalid');
    }
}
BitField.Flags = {};
BitField.DefaultBit = 0;

class PermissionsBitField extends BitField {
    any(permission, checkAdmin = true) {
        return (checkAdmin && super.has(PermissionFlagsBits.Administrator)) || super.any(permission);
    }
    has(permission, checkAdmin = true) {
        return (checkAdmin && super.has(PermissionFlagsBits.Administrator)) || super.has(permission);
    }
    missing(bits, checkAdmin = true) {
        return checkAdmin && this.has(PermissionFlagsBits.Administrator) ? [] : super.missing(bits, checkAdmin);
    }
    toArray() { return super.toArray(false); }

    /** Voxnup get_member_perms sonucundan ({isOwner, isAdmin, isMember, perms[]}) izin alanı. */
    static fromVoxnup(r) {
        if (!r) return new PermissionsBitField(0n).freeze();
        if (r.isOwner || r.isAdmin) return new PermissionsBitField(PermissionsBitField.All).freeze();
        if (!r.isMember && r.isMember !== undefined) return new PermissionsBitField(0n).freeze();
        const perms = new Set(r.perms || []);
        let b = 0n;
        for (const [flag, vox] of Object.entries(PERM_TO_VOXNUP)) if (perms.has(vox)) b |= PermissionFlagsBits[flag];
        for (const flag of OPEN_TO_MEMBERS) b |= PermissionFlagsBits[flag];
        return new PermissionsBitField(b).freeze();
    }

    /**
     * İzin alanı → Voxnup slash komutu required_perm (Voxnup bir komutu tek izinle kısıtlar).
     * 0 → administrator (Discord: yalnız yöneticiler). Karşılığı olmayan izin → administrator + uyarı
     * (komut herkese açılmasın). warn: uyarı fonksiyonu.
     */
    static toVoxnupPerm(perm, warn) {
        const b = PermissionsBitField.resolve(perm);
        if (b === 0n) return 'administrator';
        const names = new PermissionsBitField(b).toArray();
        const mapped = REQUIRED_ORDER.filter((n) => names.includes(n))
            .concat(names.filter((n) => !REQUIRED_ORDER.includes(n)))
            .filter((n) => PERM_TO_VOXNUP[n] && VOXNUP_PERM_NAMES.has(PERM_TO_VOXNUP[n]));
        if (!mapped.length) {
            if (warn) warn(`Voxnup'ta karşılığı olmayan izin (${names.join(', ')}) ile kısıtlanan komut yalnız yöneticilere açıldı.`);
            return 'administrator';
        }
        if (mapped.length > 1 && warn) {
            warn(`Voxnup komutları tek izinle kısıtlanır; ${names.join(', ')} yerine yalnız ${mapped[0]} kullanıldı.`);
        }
        return PERM_TO_VOXNUP[mapped[0]];
    }

    /** Voxnup required_perm → default_member_permissions metni. */
    static fromVoxnupPerm(name) {
        if (!name) return null;
        for (const [flag, vox] of Object.entries(PERM_TO_VOXNUP)) if (vox === name) return PermissionFlagsBits[flag].toString();
        return PermissionsBitField.Flags.Administrator.toString();
    }
}
/**
 * İzin girdisi → Voxnup izin adları. level: 'channel' (rol izinleri) | 'room' (izin kayıtları).
 * Dizideki küçük harfli Voxnup adları ('send_messages') olduğu gibi geçer. Karşılığı olmayan
 * Discord izinleri atlanır; warn(liste) ile bildirilir. Administrator yalnız kanal düzeyinde vardır.
 */
function toVoxnupPermList(perms, level, warn) {
    const map = level === 'room' ? PERM_TO_VOXNUP_ROOM : PERM_TO_VOXNUP;
    const out = new Set();
    const missing = [];
    const raw = [];
    const list = Array.isArray(perms) ? perms.flat(Infinity) : [perms];
    const bits = [];
    for (const p of list) {
        if (p === null || p === undefined) continue;
        if (typeof p === 'string' && /^[a-z][a-z_]*$/.test(p) && !PermissionFlagsBits[p]) raw.push(p);
        else bits.push(p);
    }
    const names = bits.length ? new PermissionsBitField(PermissionsBitField.resolve(bits)).toArray() : [];
    for (const n of names) {
        if (map[n]) out.add(map[n]);
        else if (!OPEN_TO_MEMBERS.includes(n)) missing.push(n);
    }
    for (const r of raw) out.add(r);
    if (missing.length && warn) warn(missing);
    return Array.from(out);
}
/** Voxnup izin adları (kanal ya da oda düzeyi) → izin alanı. */
function fromVoxnupPermList(names, level) {
    const map = level === 'room' ? PERM_TO_VOXNUP_ROOM : PERM_TO_VOXNUP;
    const set = new Set(names || []);
    let b = 0n;
    for (const [flag, vox] of Object.entries(map)) if (set.has(vox)) b |= PermissionFlagsBits[flag];
    return new PermissionsBitField(b);
}

PermissionsBitField.Flags = PermissionFlagsBits;
PermissionsBitField.All = Object.values(PermissionFlagsBits).reduce((a, b) => a | b, 0n);
PermissionsBitField.Default = 104324673n;
PermissionsBitField.StageModerator = PermissionFlagsBits.ManageChannels | PermissionFlagsBits.MuteMembers | PermissionFlagsBits.MoveMembers;
PermissionsBitField.DefaultBit = 0n;

class IntentsBitField extends BitField { }
IntentsBitField.Flags = GatewayIntentBits;
IntentsBitField.DefaultBit = 0;

class MessageFlagsBitField extends BitField { }
MessageFlagsBitField.Flags = MessageFlags;
MessageFlagsBitField.DefaultBit = 0;

/** Gönderim seçeneklerinde gizli (ephemeral) bayrağı var mı. */
function isEphemeral(o) {
    if (!o || typeof o !== 'object') return false;
    if (o.ephemeral) return true;
    if (o.flags === undefined || o.flags === null) return false;
    try {
        return (MessageFlagsBitField.resolve(o.flags) & MessageFlags.Ephemeral) !== 0;
    } catch (_) {
        throw compatError('geçersiz mesaj bayrağı (flags): ' + String(o.flags), 'BitFieldInvalid');
    }
}

module.exports = {
    BitField, PermissionsBitField, IntentsBitField, MessageFlagsBitField, PermissionFlagsBits,
    PERM_TO_VOXNUP, PERM_TO_VOXNUP_ROOM, VOXNUP_PERM_NAMES, isEphemeral, toVoxnupPermList, fromVoxnupPermList,
};
