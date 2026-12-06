'use strict';
/**
 * Kurucular: EmbedBuilder (gerçek Voxnup embed'i), SlashCommandBuilder / ContextMenuCommandBuilder
 * (Voxnup komutu; alt komut, sağ tık ve otomatik tamamlama Bot API v1 ister), bileşen kurucuları
 * (düğme, metin seçim menüsü, form; Bot API v1) ve Voxnup'ta olmayanlar için açık hata veren sınıflar.
 */
const { EmbedBuilder: CoreEmbedBuilder } = require('../embed');
const {
    resolveColor, ApplicationCommandType, ApplicationCommandOptionType, ButtonStyle, TextInputStyle, ComponentType,
} = require('./util/constants');
const { PermissionsBitField } = require('./util/bitfield');
const { unsupported, compatError } = require('./util/errors');

// ------------------------------------------------------------------ embed
class EmbedBuilder extends CoreEmbedBuilder {
    setColor(color) { return this._set('color', color === null ? undefined : resolveColor(color)); }
    setAuthor(author) {
        if (author && typeof author === 'object' && !author.name) throw compatError('setAuthor: name gerekli');
        return super.setAuthor(author);
    }
    static from(data) { return new EmbedBuilder(data); }
}

/** Alınan/gönderilen mesajdaki embed (discord.js Embed: salt okunur). */
class Embed {
    constructor(data) { Object.defineProperty(this, 'data', { value: Object.assign({}, data), enumerable: false }); }
    get title() { return this.data.title ?? null; }
    get description() { return this.data.description ?? null; }
    get url() { return this.data.url ?? null; }
    get color() { return this.data.color ?? null; }
    get hexColor() { return typeof this.data.color === 'number' ? '#' + this.data.color.toString(16).padStart(6, '0') : null; }
    get timestamp() { return this.data.timestamp ?? null; }
    get fields() { return this.data.fields ?? []; }
    get author() { return this.data.author ? { name: this.data.author.name, url: this.data.author.url, iconURL: this.data.author.icon_url } : null; }
    get footer() { return this.data.footer ? { text: this.data.footer.text, iconURL: this.data.footer.icon_url } : null; }
    get image() { return this.data.image ?? null; }
    get thumbnail() { return this.data.thumbnail ?? null; }
    get video() { return null; }
    get provider() { return null; }
    get length() { return new EmbedBuilder(this.data).length; }
    equals(other) { return JSON.stringify(this.data) === JSON.stringify(other && other.data ? other.data : other); }
    toJSON() { return Object.assign({}, this.data); }
}

/** Gönderim için embed girdisi (EmbedBuilder, Embed ya da düz nesne) → düz JSON. */
function embedJSON(e) {
    if (!e) return null;
    if (typeof e.toJSON === 'function') return e.toJSON();
    if (e.data && typeof e.data === 'object' && !e.title && !e.description) return Object.assign({}, e.data);
    return Object.assign({}, e);
}

// ------------------------------------------------------------------ slash komutları
const OPT_TYPE_TO_VOX = {
    1: 'subcommand', 2: 'subcommand_group', 3: 'string', 4: 'integer', 5: 'boolean', 6: 'user', 7: 'room', 8: 'role',
    9: 'mentionable', 10: 'number', 11: 'attachment',
};
const VOX_TYPE_TO_OPT = {
    subcommand: 1, subcommand_group: 2, string: 3, integer: 4, boolean: 5, user: 6, room: 7, role: 8,
    mentionable: 9, number: 10, attachment: 11,
};
/** discord.js ChannelType → Voxnup oda tipi (oda seçeneğinin room_types süzgeci). */
const CHANNEL_TYPE_TO_ROOM = { 0: 'text', 2: 'voice', 5: 'text', 13: 'stage' };
const CMD_TYPE_TO_VOX = { 1: 'chat', 2: 'user', 3: 'message' };
const VOX_CMD_TYPE = { chat: 1, user: 2, message: 3 };

class SharedNameAndDescription {
    setName(n) { this.name = n; return this; }
    setDescription(d) { this.description = d; return this; }
    setNameLocalization(locale, value) { (this.name_localizations = this.name_localizations || {})[locale] = value; return this; }
    setNameLocalizations(map) { this.name_localizations = map || undefined; return this; }
    setDescriptionLocalization(locale, value) { (this.description_localizations = this.description_localizations || {})[locale] = value; return this; }
    setDescriptionLocalizations(map) { this.description_localizations = map || undefined; return this; }
}
const LOCALE_KEYS = ['name_localizations', 'description_localizations'];

class ApplicationCommandOptionBase extends SharedNameAndDescription {
    constructor(type) {
        super();
        this.type = type;
        this.name = undefined;
        this.description = undefined;
        this.required = false;
    }
    setRequired(r = true) { this.required = !!r; return this; }
    toJSON() {
        const o = { type: this.type, name: this.name, description: this.description, required: this.required };
        for (const k of ['choices', 'min_value', 'max_value', 'min_length', 'max_length', 'channel_types', 'autocomplete'].concat(LOCALE_KEYS)) {
            if (this[k] !== undefined) o[k] = this[k];
        }
        return o;
    }
}
const withChoices = (Base) => class extends Base {
    addChoices(...choices) {
        const list = choices.flat();
        this.choices = (this.choices || []).concat(list.map((c) => {
            const x = { name: c.name, value: c.value };
            if (c.name_localizations || c.nameLocalizations) x.name_localizations = c.name_localizations || c.nameLocalizations;
            return x;
        }));
        return this;
    }
    setChoices(...choices) { this.choices = []; return this.addChoices(...choices); }
    /** Otomatik tamamlama (Bot API v1): öneriler interactionCreate'te isAutocomplete() ile gelir. */
    setAutocomplete(on = true) { this.autocomplete = on ? true : undefined; return this; }
};
const withMinMax = (Base) => class extends Base {
    setMinValue(v) { this.min_value = v; return this; }
    setMaxValue(v) { this.max_value = v; return this; }
};

class SlashCommandStringOption extends withChoices(ApplicationCommandOptionBase) {
    constructor() { super(ApplicationCommandOptionType.String); }
    setMinLength(v) { this.min_length = v; return this; }
    setMaxLength(v) { this.max_length = v; return this; }
}
class SlashCommandIntegerOption extends withMinMax(withChoices(ApplicationCommandOptionBase)) {
    constructor() { super(ApplicationCommandOptionType.Integer); }
}
class SlashCommandNumberOption extends withMinMax(withChoices(ApplicationCommandOptionBase)) {
    constructor() { super(ApplicationCommandOptionType.Number); }
}
class SlashCommandBooleanOption extends ApplicationCommandOptionBase { constructor() { super(ApplicationCommandOptionType.Boolean); } }
class SlashCommandUserOption extends ApplicationCommandOptionBase { constructor() { super(ApplicationCommandOptionType.User); } }
class SlashCommandRoleOption extends ApplicationCommandOptionBase { constructor() { super(ApplicationCommandOptionType.Role); } }
class SlashCommandChannelOption extends ApplicationCommandOptionBase {
    constructor() { super(ApplicationCommandOptionType.Channel); }
    /** Bot API v1'de oda tipi süzgeci olur (metin/ses/sahne); eski sunucuda yok sayılır. */
    addChannelTypes(...types) { this.channel_types = (this.channel_types || []).concat(types.flat()); return this; }
}
/** Kullanıcı ya da rol seçeneği (Bot API v1). */
class SlashCommandMentionableOption extends ApplicationCommandOptionBase {
    constructor() { super(ApplicationCommandOptionType.Mentionable); }
}
/** Dosya seçeneği (Bot API v1). */
class SlashCommandAttachmentOption extends ApplicationCommandOptionBase {
    constructor() { super(ApplicationCommandOptionType.Attachment); }
}

/** Seçenek ekleyiciler (komut ve alt komut ortak). */
class OptionsHolder extends SharedNameAndDescription {
    _add(Cls, input) {
        const opt = typeof input === 'function' ? input(new Cls()) : (input || new Cls());
        if (!(opt instanceof ApplicationCommandOptionBase)) throw compatError('seçenek kurucusu bir seçenek döndürmeli');
        this.options.push(opt);
        return this;
    }
    addStringOption(fn) { return this._add(SlashCommandStringOption, fn); }
    addIntegerOption(fn) { return this._add(SlashCommandIntegerOption, fn); }
    addNumberOption(fn) { return this._add(SlashCommandNumberOption, fn); }
    addBooleanOption(fn) { return this._add(SlashCommandBooleanOption, fn); }
    addUserOption(fn) { return this._add(SlashCommandUserOption, fn); }
    addRoleOption(fn) { return this._add(SlashCommandRoleOption, fn); }
    addChannelOption(fn) { return this._add(SlashCommandChannelOption, fn); }
    addMentionableOption(fn) { return this._add(SlashCommandMentionableOption, fn); }
    addAttachmentOption(fn) { return this._add(SlashCommandAttachmentOption, fn); }
}

/** Alt komut (Bot API v1). */
class SlashCommandSubcommandBuilder extends OptionsHolder {
    constructor() { super(); this.name = undefined; this.description = undefined; this.options = []; }
    toJSON() {
        const o = { type: ApplicationCommandOptionType.Subcommand, name: this.name, description: this.description, options: this.options.map(plain) };
        for (const k of LOCALE_KEYS) if (this[k] !== undefined) o[k] = this[k];
        return o;
    }
}
/** Alt komut grubu (Bot API v1): içinde yalnız alt komutlar. */
class SlashCommandSubcommandGroupBuilder extends SharedNameAndDescription {
    constructor() { super(); this.name = undefined; this.description = undefined; this.options = []; }
    addSubcommand(input) {
        const sc = typeof input === 'function' ? input(new SlashCommandSubcommandBuilder()) : (input || new SlashCommandSubcommandBuilder());
        this.options.push(sc);
        return this;
    }
    toJSON() {
        const o = { type: ApplicationCommandOptionType.SubcommandGroup, name: this.name, description: this.description, options: this.options.map(plain) };
        for (const k of LOCALE_KEYS) if (this[k] !== undefined) o[k] = this[k];
        return o;
    }
}

class SlashCommandBuilder extends OptionsHolder {
    constructor() {
        super();
        this.name = undefined;
        this.description = undefined;
        this.options = [];
        this.default_member_permissions = undefined;
        this.dm_permission = undefined;
        this.nsfw = undefined;
        this.contexts = undefined;
        this.integration_types = undefined;
    }
    _add(Cls, input) { return super._add(Cls, input); }
    /** Alt komut (Bot API v1). Bir komutun seçenekleri ya hep alt komut/grup ya hep değerdir. */
    addSubcommand(input) {
        const sc = typeof input === 'function' ? input(new SlashCommandSubcommandBuilder()) : (input || new SlashCommandSubcommandBuilder());
        this.options.push(sc);
        return this;
    }
    addSubcommandGroup(input) {
        const g = typeof input === 'function' ? input(new SlashCommandSubcommandGroupBuilder()) : (input || new SlashCommandSubcommandGroupBuilder());
        this.options.push(g);
        return this;
    }
    setDefaultMemberPermissions(p) {
        this.default_member_permissions = p === null || p === undefined ? null : PermissionsBitField.resolve(p).toString();
        return this;
    }
    setDMPermission(v) { this.dm_permission = v; return this; }
    setContexts(...c) { this.contexts = c.flat(); return this; }
    setIntegrationTypes(...t) { this.integration_types = t.flat(); return this; }
    setNSFW(v = true) { this.nsfw = v; return this; }
    toJSON() {
        const o = {
            type: ApplicationCommandType.ChatInput,
            name: this.name,
            description: this.description,
            options: this.options.map(plain),
        };
        for (const k of ['default_member_permissions', 'dm_permission', 'nsfw', 'contexts', 'integration_types'].concat(LOCALE_KEYS)) {
            if (this[k] !== undefined) o[k] = this[k];
        }
        return o;
    }
}

/** Sağ tık komutu (Bot API v1): kullanıcıya ya da mesaja sağ tık → Uygulamalar. Ad 1-32 karakter, büyük harf ve boşluk olur. */
class ContextMenuCommandBuilder {
    constructor() {
        this.name = undefined;
        this.type = undefined;
        this.default_member_permissions = undefined;
        this.dm_permission = undefined;
        this.contexts = undefined;
        this.integration_types = undefined;
    }
    setName(n) { this.name = n; return this; }
    setType(t) { this.type = t; return this; }
    setNameLocalization(locale, value) { (this.name_localizations = this.name_localizations || {})[locale] = value; return this; }
    setNameLocalizations(map) { this.name_localizations = map || undefined; return this; }
    setDefaultMemberPermissions(p) {
        this.default_member_permissions = p === null || p === undefined ? null : PermissionsBitField.resolve(p).toString();
        return this;
    }
    setDMPermission(v) { this.dm_permission = v; return this; }
    setContexts(...c) { this.contexts = c.flat(); return this; }
    setIntegrationTypes(...t) { this.integration_types = t.flat(); return this; }
    toJSON() {
        const o = { type: this.type, name: this.name };
        for (const k of ['default_member_permissions', 'dm_permission', 'contexts', 'integration_types', 'name_localizations']) {
            if (this[k] !== undefined) o[k] = this[k];
        }
        return o;
    }
}

const plain = (x) => (x && typeof x.toJSON === 'function' ? x.toJSON() : x);

/**
 * discord.js komut JSON'u (ya da kurucu) → Voxnup komut tanımı (SDK registerCommands biçimi; Bot API v1'de
 * alt komut, sağ tık komutu, otomatik tamamlama ve yerelleştirme de taşınır). Voxnup biçiminde verilen
 * tanım (seçenek tipi metin) olduğu gibi geçer. Eski (v0) sunucuda v1 özellikleri kayıt sırasında reddedilir.
 */
function toVoxnupCommand(cmd, warn) {
    const j = plain(cmd);
    if (!j || typeof j !== 'object') throw compatError('geçersiz komut tanımı');
    const t = j.type === undefined ? 'chat' : (typeof j.type === 'string' ? j.type : CMD_TYPE_TO_VOX[Number(j.type)]);
    if (!t || !VOX_CMD_TYPE[t]) unsupported('Bu komut tipi (' + j.type + ')');
    if (!j.name) throw compatError('komutun adı yok (setName)');
    let out;
    if (t === 'user' || t === 'message') {
        out = { name: String(j.name).slice(0, 32), description: '', type: t, options: [] };
    } else {
        out = {
            name: String(j.name).toLowerCase(),
            description: String(j.description || j.name).slice(0, 100),
            options: (j.options || []).map((o) => toVoxnupOption(o, j.name)),
        };
    }
    for (const k of LOCALE_KEYS) {
        const v = j[k] || j[k === 'name_localizations' ? 'nameLocalizations' : 'descriptionLocalizations'];
        if (v && (k === 'name_localizations' || t === 'chat')) out[k] = v;
    }
    const perms = j.required_perms || j.requiredPerms;
    const perm = j.required_perm || j.requiredPerm;
    if (Array.isArray(perms) && perms.length) { out.required_perms = perms.slice(); out.required_perm = perms[0]; }
    else if (perm) out.required_perm = perm;
    else if (j.default_member_permissions !== undefined && j.default_member_permissions !== null) {
        out.required_perm = PermissionsBitField.toVoxnupPerm(j.default_member_permissions, warn
            ? (m) => warn(`/${out.name}: ${m}`) : undefined);
    }
    return out;
}

function toVoxnupOption(o, cmdName) {
    if (typeof o.type === 'string') {
        // zaten Voxnup biçiminde (alt komutların içi de)
        if (Array.isArray(o.options) && (o.type === 'subcommand' || o.type === 'subcommand_group')) {
            return Object.assign({}, o, { options: o.options.map((x) => toVoxnupOption(x, cmdName)) });
        }
        return o;
    }
    const t = Number(o.type);
    const where = ` (/${cmdName} ${o.name})`;
    const type = OPT_TYPE_TO_VOX[t];
    if (!type) throw compatError('bilinmeyen seçenek tipi: ' + o.type + where);
    const out = { name: String(o.name).toLowerCase(), description: String(o.description || o.name), type };
    for (const k of LOCALE_KEYS) if (o[k]) out[k] = o[k];
    if (t === 1 || t === 2) {
        out.options = (o.options || []).map((x) => toVoxnupOption(x, cmdName));
        return out;
    }
    out.required = !!o.required;
    if (o.choices && o.choices.length) {
        out.choices = o.choices.map((c) => {
            const x = { name: String(c.name), value: c.value };
            if (c.name_localizations) x.name_localizations = c.name_localizations;
            return x;
        });
    }
    if (o.min_value !== undefined) out.min = o.min_value;
    if (o.max_value !== undefined) out.max = o.max_value;
    if (o.min_length !== undefined) out.min_length = o.min_length;
    if (o.max_length !== undefined) out.max_length = o.max_length;
    if (o.autocomplete) out.autocomplete = true;
    if (Array.isArray(o.channel_types) && o.channel_types.length) {
        const rt = Array.from(new Set(o.channel_types.map((c) => CHANNEL_TYPE_TO_ROOM[c]).filter(Boolean)));
        if (rt.length) out.room_types = rt;
    }
    return out;
}

/** Komut tanımı yalnız Bot API v1'de olan bir özellik kullanıyor mu (eski sunucuda kayıt reddedilir). */
function v1OnlyFeature(def) {
    if (def.type === 'user' || def.type === 'message') return 'Sağ tık (kullanıcı/mesaj) komutları';
    const walk = (opts) => {
        for (const o of opts || []) {
            if (o.type === 'subcommand' || o.type === 'subcommand_group') return 'Alt komutlar';
            if (o.type === 'mentionable') return 'Kullanıcı-ya-da-rol (mentionable) seçeneği';
            if (o.type === 'attachment') return 'Dosya (attachment) seçeneği';
            if (o.autocomplete) return 'Otomatik tamamlama (autocomplete)';
        }
        return null;
    };
    return walk(def.options);
}

/** Voxnup seçeneği → Discord seçenek JSON'u (iç içe). */
function fromVoxnupOption(o) {
    const x = { type: VOX_TYPE_TO_OPT[o.type] || ApplicationCommandOptionType.String, name: o.name, description: o.description || '' };
    if (o.type === 'subcommand' || o.type === 'subcommand_group') {
        x.options = (o.options || []).map(fromVoxnupOption);
        return x;
    }
    x.required = !!o.required;
    if (o.choices) x.choices = o.choices;
    const min = o.min_value !== undefined ? o.min_value : o.min;
    const max = o.max_value !== undefined ? o.max_value : o.max;
    if (min !== undefined) x.min_value = min;
    if (max !== undefined) x.max_value = max;
    if (o.min_length !== undefined) x.min_length = o.min_length;
    if (o.max_length !== undefined) x.max_length = o.max_length;
    if (o.autocomplete) x.autocomplete = true;
    return x;
}
/** Voxnup komut tipi (v1 'chat'|'user'|'message'; v0'da yok) → ApplicationCommandType. */
const commandTypeOf = (d) => VOX_CMD_TYPE[d && d.type] || ApplicationCommandType.ChatInput;
/** Voxnup komutunun tek izni (v0 required_perm, v1 required_perms[0]). */
const requiredPermOf = (d) => (d.required_perm || (Array.isArray(d.required_perms) && d.required_perms[0]) || null);

/** Voxnup komutu → Discord uygulama komutu JSON'u (REST yanıtları ve ApplicationCommand için). */
function fromVoxnupCommand(d, ids) {
    return {
        id: ids.command(d.id || d.name),
        application_id: ids.application,
        version: ids.command(d.id || d.name),
        type: commandTypeOf(d),
        name: d.name,
        description: d.description || '',
        guild_id: ids.guild || undefined,
        default_member_permissions: PermissionsBitField.fromVoxnupPerm(requiredPermOf(d)),
        dm_permission: true,
        nsfw: !!d.nsfw,
        name_localizations: d.name_localizations || null,
        description_localizations: d.description_localizations || null,
        options: (d.options || []).map(fromVoxnupOption),
    };
}

// ------------------------------------------------------------------ bileşenler (düğme, seçim menüsü, form)
// Kurucular discord.js biçiminde (sayısal tip/stil) JSON üretir; Voxnup biçimine çeviri gönderimde
// (toVoxnupComponents) yapılır. Bileşenler Bot API v1 sunucusu gerektirir.
const BUTTON_STYLE_TO_VOX = { 1: 'primary', 2: 'secondary', 3: 'success', 4: 'danger', 5: 'link' };
const VOX_BUTTON_STYLE = { primary: 1, secondary: 2, success: 3, danger: 4, link: 5 };
const TEXT_STYLE_TO_VOX = { 1: 'short', 2: 'paragraph' };
const VOX_TEXT_STYLE = { short: 1, paragraph: 2 };

/** '👍', '<:ad:id>', 'ad:id' ya da { name, id, animated } → { name, id?, animated? } */
function parseEmoji(e) {
    if (e === null || e === undefined) return undefined;
    if (typeof e === 'object') {
        const o = {};
        if (e.id) o.id = String(e.id);
        if (e.name) o.name = String(e.name);
        if (e.animated) o.animated = true;
        return o;
    }
    const s = String(e);
    const m = /^<(a)?:(\w+):(\d+)>$/.exec(s) || /^(a)?:?(\w+):(\d+)$/.exec(s);
    if (m) return m[1] ? { animated: true, name: m[2], id: m[3] } : { name: m[2], id: m[3] };
    return { name: s };
}

class ComponentBuilder {
    constructor(data, type) {
        const d = plain(data) || {};
        this.data = Object.assign({}, d);
        if (this.data.customId !== undefined && this.data.custom_id === undefined) { this.data.custom_id = this.data.customId; delete this.data.customId; }
        if (type !== undefined) this.data.type = type;
    }
    setCustomId(v) { this.data.custom_id = String(v); return this; }
    setDisabled(v = true) { this.data.disabled = !!v; return this; }
    setId(v) { this.data.id = v; return this; }
    toJSON() { return Object.assign({}, this.data); }
}

class ButtonBuilder extends ComponentBuilder {
    constructor(data) {
        super(data, ComponentType.Button);
        if (this.data.emoji !== undefined) this.data.emoji = parseEmoji(this.data.emoji);
    }
    setLabel(v) { this.data.label = String(v); return this; }
    setStyle(v) {
        if (Number(v) === ButtonStyle.Premium) unsupported('Ücretli ürün düğmesi (ButtonStyle.Premium)');
        this.data.style = v;
        return this;
    }
    setEmoji(v) { this.data.emoji = parseEmoji(v); return this; }
    setURL(v) { this.data.url = String(v); return this; }
    setSKUId() { return unsupported('Ücretli ürün düğmesi (setSKUId)'); }
    static from(other) { return new ButtonBuilder(plain(other)); }
}

class StringSelectMenuOptionBuilder {
    constructor(data) {
        this.data = Object.assign({}, plain(data) || {});
        if (this.data.emoji !== undefined) this.data.emoji = parseEmoji(this.data.emoji);
    }
    setLabel(v) { this.data.label = String(v); return this; }
    setValue(v) { this.data.value = String(v); return this; }
    setDescription(v) { this.data.description = String(v); return this; }
    setEmoji(v) { this.data.emoji = parseEmoji(v); return this; }
    setDefault(v = true) { this.data.default = !!v; return this; }
    toJSON() { return Object.assign({}, this.data); }
}

class StringSelectMenuBuilder extends ComponentBuilder {
    constructor(data) {
        super(data, ComponentType.StringSelect);
        this.options = (this.data.options || []).map((o) => (o instanceof StringSelectMenuOptionBuilder ? o : new StringSelectMenuOptionBuilder(o)));
        delete this.data.options;
    }
    setPlaceholder(v) { this.data.placeholder = String(v); return this; }
    setMinValues(v) { this.data.min_values = Number(v); return this; }
    setMaxValues(v) { this.data.max_values = Number(v); return this; }
    setRequired() { return this; }
    addOptions(...list) {
        for (const o of list.flat()) this.options.push(o instanceof StringSelectMenuOptionBuilder ? o : new StringSelectMenuOptionBuilder(o));
        return this;
    }
    setOptions(...list) { this.options = []; return this.addOptions(...list); }
    spliceOptions(index, deleteCount, ...list) {
        this.options.splice(index, deleteCount, ...list.flat().map((o) => (o instanceof StringSelectMenuOptionBuilder ? o : new StringSelectMenuOptionBuilder(o))));
        return this;
    }
    toJSON() { return Object.assign({}, this.data, { options: this.options.map(plain) }); }
    static from(other) { return new StringSelectMenuBuilder(plain(other)); }
}

class TextInputBuilder extends ComponentBuilder {
    constructor(data) { super(data, ComponentType.TextInput); }
    setLabel(v) { this.data.label = String(v); return this; }
    setStyle(v) { this.data.style = v; return this; }
    setMinLength(v) { this.data.min_length = Number(v); return this; }
    setMaxLength(v) { this.data.max_length = Number(v); return this; }
    setRequired(v = true) { this.data.required = !!v; return this; }
    setValue(v) { this.data.value = String(v); return this; }
    setPlaceholder(v) { this.data.placeholder = String(v); return this; }
    static from(other) { return new TextInputBuilder(plain(other)); }
}

/** Kurucu ya da JSON → uygun kurucu (ActionRowBuilder bileşenleri için). */
function componentBuilderOf(c) {
    if (c instanceof ComponentBuilder || c instanceof ActionRowBuilder) return c;
    const j = plain(c) || {};
    switch (Number(j.type)) {
        case ComponentType.Button: return new ButtonBuilder(j);
        case ComponentType.StringSelect: return new StringSelectMenuBuilder(j);
        case ComponentType.TextInput: return new TextInputBuilder(j);
        case ComponentType.UserSelect: return new UserSelectMenuBuilder(j);
        case ComponentType.RoleSelect: return new RoleSelectMenuBuilder(j);
        case ComponentType.MentionableSelect: return new MentionableSelectMenuBuilder(j);
        case ComponentType.ChannelSelect: return new ChannelSelectMenuBuilder(j);
        default: return c;
    }
}

class ActionRowBuilder {
    constructor(data) {
        const d = plain(data) || {};
        this.data = Object.assign({}, d, { type: ComponentType.ActionRow });
        delete this.data.components;
        this.components = (d.components || []).map(componentBuilderOf);
    }
    addComponents(...list) { for (const c of list.flat()) this.components.push(componentBuilderOf(c)); return this; }
    setComponents(...list) { this.components = []; return this.addComponents(...list); }
    spliceComponents(index, deleteCount, ...list) { this.components.splice(index, deleteCount, ...list.flat().map(componentBuilderOf)); return this; }
    toJSON() { return Object.assign({}, this.data, { components: this.components.map(plain) }); }
    static from(other) { return new ActionRowBuilder(plain(other)); }
}

class ModalBuilder {
    constructor(data) {
        const d = plain(data) || {};
        this.data = { custom_id: d.custom_id !== undefined ? d.custom_id : d.customId, title: d.title };
        this.components = (d.components || []).map((c) => (Number((plain(c) || {}).type) === ComponentType.ActionRow ? ActionRowBuilder.from(c) : c));
    }
    setCustomId(v) { this.data.custom_id = String(v); return this; }
    setTitle(v) { this.data.title = String(v); return this; }
    /** ActionRowBuilder<TextInputBuilder> satırları (tek başına metin alanı da olur; kendi satırına konur). */
    addComponents(...list) { for (const c of list.flat()) this.components.push(c); return this; }
    setComponents(...list) { this.components = []; return this.addComponents(...list); }
    spliceComponents(index, deleteCount, ...list) { this.components.splice(index, deleteCount, ...list.flat()); return this; }
    addLabelComponents() { return unsupported('Form etiket bileşenleri (addLabelComponents; ActionRowBuilder + TextInputBuilder.setLabel kullanın)'); }
    addTextDisplayComponents() { return unsupported('Form metin bileşenleri (addTextDisplayComponents)'); }
    toJSON() { return { custom_id: this.data.custom_id, title: this.data.title, components: this.components.map(plain) }; }
    static from(other) { return new ModalBuilder(plain(other)); }
}

// discord.js varlık menüleri → Voxnup (Bot API v1, ops.md §11.10). Seçenekleri istemci sunucudan ister.
const SELECT_TO_VOX = { 5: 'user_select', 6: 'role_select', 7: 'mentionable_select', 8: 'room_select' };
const VOX_TO_SELECT = { user_select: 5, role_select: 6, mentionable_select: 7, room_select: 8 };
const DEFAULT_TYPE_TO_KIND = { user: 'user', role: 'role', channel: 'channel' };
// discord ChannelType → Voxnup oda tipi (room_select.room_types)
const ROOM_TO_CHANNEL_TYPE = { text: 0, voice: 2, stage: 13 };

/**
 * discord.js bileşen JSON'u (sayısal tipler) ya da kurucu → Voxnup v1 bileşeni. Zaten Voxnup biçimindeki
 * (tip metin) bileşen olduğu gibi geçer. emojiKey: Discord emoji kimliği → Voxnup emoji anahtarı.
 */
function toVoxnupComponent(c, emojiKey) {
    const j = plain(c);
    if (!j || typeof j !== 'object') throw compatError('geçersiz bileşen: ' + String(c));
    const emo = (e) => {
        const x = parseEmoji(e);
        if (!x) return undefined;
        const out = {};
        if (x.id) out.id = emojiKey ? emojiKey(x.id) : x.id;
        if (x.name) out.name = x.name;
        return out;
    };
    const cid = j.custom_id !== undefined ? j.custom_id : j.customId;
    if (typeof j.type === 'string') {
        if (j.type === 'action_row') return Object.assign({}, j, { components: (j.components || []).map((x) => toVoxnupComponent(x, emojiKey)) });
        return j;
    }
    const t = Number(j.type);
    switch (t) {
        case ComponentType.ActionRow:
            return { type: 'action_row', components: (j.components || []).map((x) => toVoxnupComponent(x, emojiKey)) };
        case ComponentType.Button: {
            const style = typeof j.style === 'string' ? j.style : BUTTON_STYLE_TO_VOX[Number(j.style)];
            if (!style) {
                if (Number(j.style) === ButtonStyle.Premium) unsupported('Ücretli ürün düğmesi (ButtonStyle.Premium)');
                throw compatError('düğmenin stili yok (setStyle)');
            }
            const out = { type: 'button', style };
            if (j.label !== undefined) out.label = String(j.label);
            if (j.emoji !== undefined) out.emoji = emo(j.emoji);
            if (style === 'link') out.url = String(j.url || '');
            else if (cid !== undefined) out.custom_id = String(cid);
            if (j.disabled) out.disabled = true;
            return out;
        }
        case ComponentType.StringSelect: {
            const out = { type: 'string_select', custom_id: String(cid || '') };
            if (j.placeholder !== undefined) out.placeholder = String(j.placeholder);
            if (j.min_values !== undefined) out.min_values = Number(j.min_values);
            if (j.max_values !== undefined) out.max_values = Number(j.max_values);
            if (j.disabled) out.disabled = true;
            out.options = (j.options || []).map((o) => {
                const x = plain(o);
                const y = { label: String(x.label), value: String(x.value) };
                if (x.description !== undefined) y.description = String(x.description);
                if (x.emoji !== undefined) y.emoji = emo(x.emoji);
                if (x.default) y.default = true;
                return y;
            });
            return out;
        }
        case ComponentType.TextInput: {
            const style = typeof j.style === 'string' ? j.style : (TEXT_STYLE_TO_VOX[Number(j.style)] || 'short');
            const out = { type: 'text_input', custom_id: String(cid || ''), label: String(j.label || ''), style };
            for (const k of ['min_length', 'max_length']) if (j[k] !== undefined) out[k] = Number(j[k]);
            if (j.required !== undefined) out.required = !!j.required;
            if (j.value !== undefined) out.value = String(j.value);
            if (j.placeholder !== undefined) out.placeholder = String(j.placeholder);
            return out;
        }
        default: {
            const vt = SELECT_TO_VOX[t];
            if (!vt) return unsupported('Bu bileşen türü (ComponentType ' + j.type + ')');
            const out = { type: vt, custom_id: String(cid || '') };
            if (j.placeholder !== undefined) out.placeholder = String(j.placeholder);
            if (j.min_values !== undefined) out.min_values = Number(j.min_values);
            if (j.max_values !== undefined) out.max_values = Number(j.max_values);
            if (j.disabled) out.disabled = true;
            if (Array.isArray(j.default_values) && j.default_values.length) {
                // Discord kimlikleri (snowflake) → Voxnup anahtarları; channel → room
                out.default_values = j.default_values.map((d) => {
                    const kind = DEFAULT_TYPE_TO_KIND[d.type] || 'user';
                    const key = emojiKey ? emojiKey(String(d.id), kind) : String(d.id);
                    return { id: String(key), type: kind === 'channel' ? 'room' : kind };
                });
            }
            if (vt === 'room_select' && Array.isArray(j.channel_types) && j.channel_types.length) {
                const rt = [];
                for (const x of j.channel_types) { const r = CHANNEL_TYPE_TO_ROOM[Number(x)]; if (r && rt.indexOf(r) < 0) rt.push(r); }
                if (rt.length) out.room_types = rt;
            }
            return out;
        }
    }
}
const toVoxnupComponents = (list, emojiKey) => (Array.isArray(list) ? list : [list]).filter(Boolean).map((c) => toVoxnupComponent(c, emojiKey));

/** discord.js modal (ModalBuilder ya da JSON) → Voxnup modalı. */
function toVoxnupModal(modal, emojiKey) {
    const j = plain(modal);
    if (!j || typeof j !== 'object') throw compatError('showModal: modal nesnesi gerekli (ModalBuilder)');
    const cid = j.custom_id !== undefined ? j.custom_id : j.customId;
    if (!cid) throw compatError('showModal: formun custom_id\'si yok (setCustomId)');
    if (!j.title) throw compatError('showModal: formun başlığı yok (setTitle)');
    return { custom_id: String(cid), title: String(j.title), components: toVoxnupComponents(j.components || [], emojiKey) };
}

/** Voxnup v1 bileşeni → discord.js JSON'u (sayısal tipler). emojiId: Voxnup emoji anahtarı → kimlik. */
function fromVoxnupComponent(c, emojiId) {
    const emo = (e) => (e ? Object.assign({}, e.name ? { name: e.name } : {}, e.id ? { id: emojiId ? emojiId(e.id) : e.id } : {}) : undefined);
    switch (c && c.type) {
        case 'action_row': return { type: ComponentType.ActionRow, components: (c.components || []).map((x) => fromVoxnupComponent(x, emojiId)) };
        case 'button': {
            const o = { type: ComponentType.Button, style: VOX_BUTTON_STYLE[c.style] || ButtonStyle.Secondary };
            if (c.label !== undefined) o.label = c.label;
            if (c.emoji) o.emoji = emo(c.emoji);
            if (c.custom_id !== undefined) o.custom_id = c.custom_id;
            if (c.url !== undefined) o.url = c.url;
            if (c.disabled) o.disabled = true;
            return o;
        }
        case 'string_select': {
            const o = { type: ComponentType.StringSelect, custom_id: c.custom_id, options: (c.options || []).map((x) => Object.assign({}, x, x.emoji ? { emoji: emo(x.emoji) } : {})) };
            for (const k of ['placeholder', 'min_values', 'max_values', 'disabled']) if (c[k] !== undefined) o[k] = c[k];
            return o;
        }
        case 'text_input': return Object.assign({}, c, { type: ComponentType.TextInput, style: VOX_TEXT_STYLE[c.style] || TextInputStyle.Short });
        case 'user_select': case 'role_select': case 'mentionable_select': case 'room_select': {
            const o = { type: VOX_TO_SELECT[c.type], custom_id: c.custom_id };
            for (const k of ['placeholder', 'min_values', 'max_values', 'disabled']) if (c[k] !== undefined) o[k] = c[k];
            if (Array.isArray(c.room_types)) o.channel_types = c.room_types.map((r) => ROOM_TO_CHANNEL_TYPE[r]).filter((x) => x !== undefined);
            if (Array.isArray(c.default_values)) o.default_values = c.default_values.map((d) => ({ id: d.id, type: d.type === 'room' ? 'channel' : d.type }));
            return o;
        }
        default: return Object.assign({}, c);
    }
}

/** Alınan mesajdaki bileşen (discord.js ActionRow, ButtonComponent, StringSelectMenuComponent; salt okunur). */
class Component {
    constructor(data) { Object.defineProperty(this, 'data', { value: data, enumerable: false }); }
    get type() { return this.data.type; }
    get id() { return this.data.id === undefined ? null : this.data.id; }
    toJSON() { return JSON.parse(JSON.stringify(this.data)); }
    equals(other) { return JSON.stringify(this.data) === JSON.stringify(plain(other)); }
}
class ActionRow extends Component {
    constructor(data) { super(data); this.components = (data.components || []).map(wrapComponent); }
    toJSON() { return Object.assign({}, this.data, { components: this.components.map(plain) }); }
}
class ButtonComponent extends Component {
    get style() { return this.data.style; }
    get label() { return this.data.label === undefined ? null : this.data.label; }
    get emoji() { return this.data.emoji || null; }
    get disabled() { return !!this.data.disabled; }
    get customId() { return this.data.custom_id === undefined ? null : this.data.custom_id; }
    get url() { return this.data.url === undefined ? null : this.data.url; }
    get skuId() { return null; }
}
class StringSelectMenuComponent extends Component {
    get customId() { return this.data.custom_id; }
    get placeholder() { return this.data.placeholder === undefined ? null : this.data.placeholder; }
    get minValues() { return this.data.min_values === undefined ? null : this.data.min_values; }
    get maxValues() { return this.data.max_values === undefined ? null : this.data.max_values; }
    get disabled() { return !!this.data.disabled; }
    get options() { return this.data.options || []; }
}
class BaseSelectMenuComponent extends Component {
    get customId() { return this.data.custom_id; }
    get placeholder() { return this.data.placeholder === undefined ? null : this.data.placeholder; }
    get minValues() { return this.data.min_values === undefined ? null : this.data.min_values; }
    get maxValues() { return this.data.max_values === undefined ? null : this.data.max_values; }
    get disabled() { return !!this.data.disabled; }
    get defaultValues() { return this.data.default_values || []; }
}
class UserSelectMenuComponent extends BaseSelectMenuComponent { }
class RoleSelectMenuComponent extends BaseSelectMenuComponent { }
class MentionableSelectMenuComponent extends BaseSelectMenuComponent { }
class ChannelSelectMenuComponent extends BaseSelectMenuComponent { get channelTypes() { return this.data.channel_types || []; } }
class TextInputComponent extends Component {
    get customId() { return this.data.custom_id; }
    get value() { return this.data.value === undefined ? null : this.data.value; }
}
function wrapComponent(j) {
    switch (Number(j && j.type)) {
        case ComponentType.ActionRow: return new ActionRow(j);
        case ComponentType.Button: return new ButtonComponent(j);
        case ComponentType.StringSelect: return new StringSelectMenuComponent(j);
        case ComponentType.UserSelect: return new UserSelectMenuComponent(j);
        case ComponentType.RoleSelect: return new RoleSelectMenuComponent(j);
        case ComponentType.MentionableSelect: return new MentionableSelectMenuComponent(j);
        case ComponentType.ChannelSelect: return new ChannelSelectMenuComponent(j);
        case ComponentType.TextInput: return new TextInputComponent(j);
        default: return new Component(j || {});
    }
}

// ------------------------------------------------------------------ henüz Voxnup'ta olmayanlar
const unsupportedClass = (label) => class { constructor() { unsupported(label); } };
/** discord.js BaseSelectMenuBuilder (varlık menüleri). Varsayılan değerler Discord kimlikleridir. */
class EntitySelectMenuBuilder extends ComponentBuilder {
    setPlaceholder(v) { this.data.placeholder = String(v); return this; }
    setMinValues(v) { this.data.min_values = Number(v); return this; }
    setMaxValues(v) { this.data.max_values = Number(v); return this; }
    _defaults(type, ids, replace) {
        const keep = replace ? (this.data.default_values || []).filter((d) => d.type !== type) : (this.data.default_values || []);
        this.data.default_values = keep.concat(ids.flat().map((id) => ({ id: String(id), type })));
        return this;
    }
}
class UserSelectMenuBuilder extends EntitySelectMenuBuilder {
    constructor(data) { super(data, ComponentType.UserSelect); }
    addDefaultUsers(...ids) { return this._defaults('user', ids, false); }
    setDefaultUsers(...ids) { return this._defaults('user', ids, true); }
    static from(other) { return new UserSelectMenuBuilder(plain(other)); }
}
class RoleSelectMenuBuilder extends EntitySelectMenuBuilder {
    constructor(data) { super(data, ComponentType.RoleSelect); }
    addDefaultRoles(...ids) { return this._defaults('role', ids, false); }
    setDefaultRoles(...ids) { return this._defaults('role', ids, true); }
    static from(other) { return new RoleSelectMenuBuilder(plain(other)); }
}
class ChannelSelectMenuBuilder extends EntitySelectMenuBuilder {
    constructor(data) { super(data, ComponentType.ChannelSelect); }
    addDefaultChannels(...ids) { return this._defaults('channel', ids, false); }
    setDefaultChannels(...ids) { return this._defaults('channel', ids, true); }
    /** Yalnız GuildText / GuildVoice / GuildStageVoice (GuildAnnouncement = metin) Voxnup'a geçer. */
    addChannelTypes(...types) { this.data.channel_types = (this.data.channel_types || []).concat(types.flat().map(Number)); return this; }
    setChannelTypes(...types) { this.data.channel_types = types.flat().map(Number); return this; }
    static from(other) { return new ChannelSelectMenuBuilder(plain(other)); }
}
class MentionableSelectMenuBuilder extends EntitySelectMenuBuilder {
    constructor(data) { super(data, ComponentType.MentionableSelect); }
    addDefaultUsers(...ids) { return this._defaults('user', ids, false); }
    addDefaultRoles(...ids) { return this._defaults('role', ids, false); }
    setDefaultValues(...list) { this.data.default_values = list.flat().map((d) => ({ id: String(d.id), type: d.type })); return this; }
    static from(other) { return new MentionableSelectMenuBuilder(plain(other)); }
}
/**
 * Gönderilecek dosya (discord.js AttachmentBuilder). attachment: dosya yolu, http(s) adresi, data:
 * adresi ya da Buffer (akış desteklenmez). Voxnup'ta açıklama ve spoiler yok; yok sayılır.
 */
class AttachmentBuilder {
    constructor(attachment, data) {
        const d = data || {};
        this.attachment = attachment;
        this.name = d.name || (typeof attachment === 'string' ? attachment.split(/[\\/]/).pop().split('?')[0] : undefined);
        this.description = d.description;
    }
    setFile(attachment, name) { this.attachment = attachment; if (name !== undefined) this.name = name; return this; }
    setName(name) { this.name = name; return this; }
    setDescription(description) { this.description = description; return this; }
    setSpoiler() { return this; }
    get spoiler() { return false; }
    toJSON() { return { attachment: this.attachment, name: this.name, description: this.description }; }
    static from(other) { return new AttachmentBuilder(other.attachment, { name: other.name, description: other.description }); }
}
/**
 * discord.js PollBuilder (@discordjs/builders): soru, 2-10 şık, süre (saat), çoklu seçim. Voxnup'ta
 * şık emojisi yalnız Unicode olur ve metnin başına eklenir; düzen tipi (layoutType) yok sayılır.
 */
class PollBuilder {
    constructor(data) {
        const d = data || {};
        this.data = {
            question: d.question ? Object.assign({}, typeof d.question === 'string' ? { text: d.question } : d.question) : { text: '' },
            answers: (d.answers || []).map(pollAnswer),
            duration: d.duration,
            allow_multiselect: d.allow_multiselect !== undefined ? !!d.allow_multiselect : (d.allowMultiselect !== undefined ? !!d.allowMultiselect : undefined),
        };
    }
    setQuestion(q) { this.data.question = typeof q === 'string' ? { text: q } : Object.assign({}, q); return this; }
    addAnswers(...list) { for (const a of list.flat()) this.data.answers.push(pollAnswer(a)); return this; }
    setAnswers(...list) { this.data.answers = []; return this.addAnswers(...list); }
    spliceAnswers(index, deleteCount, ...list) { this.data.answers.splice(index, deleteCount, ...list.flat().map(pollAnswer)); return this; }
    clearAnswers() { this.data.answers = []; return this; }
    /** Saat: Voxnup 1, 4, 8, 24, 72 ya da 168 kabul eder. */
    setDuration(hours) { this.data.duration = Number(hours); return this; }
    setAllowMultiselect(v = true) { this.data.allow_multiselect = !!v; return this; }
    setLayoutType() { return this; }
    toJSON() {
        const out = { question: Object.assign({}, this.data.question), answers: this.data.answers.map((a) => ({ poll_media: Object.assign({}, a.poll_media) })) };
        if (this.data.duration !== undefined) out.duration = this.data.duration;
        if (this.data.allow_multiselect !== undefined) out.allow_multiselect = this.data.allow_multiselect;
        return out;
    }
}
function pollAnswer(a) {
    if (typeof a === 'string') return { poll_media: { text: a } };
    const m = a && a.poll_media ? a.poll_media : (a || {});
    const media = { text: m.text };
    if (m.emoji) media.emoji = typeof m.emoji === 'string' ? (parseEmoji(m.emoji) || { name: m.emoji }) : m.emoji;
    return { poll_media: media };
}

module.exports = {
    EmbedBuilder, Embed, embedJSON,
    SlashCommandBuilder, SlashCommandStringOption, SlashCommandIntegerOption, SlashCommandNumberOption,
    SlashCommandBooleanOption, SlashCommandUserOption, SlashCommandRoleOption, SlashCommandChannelOption,
    SlashCommandMentionableOption, SlashCommandAttachmentOption, SlashCommandSubcommandBuilder, SlashCommandSubcommandGroupBuilder,
    ContextMenuCommandBuilder,
    toVoxnupCommand, fromVoxnupCommand, fromVoxnupOption, v1OnlyFeature, commandTypeOf, requiredPermOf, OPT_TYPE_TO_VOX, VOX_TYPE_TO_OPT,
    ActionRowBuilder, ButtonBuilder, StringSelectMenuBuilder, StringSelectMenuOptionBuilder, UserSelectMenuBuilder,
    RoleSelectMenuBuilder, ChannelSelectMenuBuilder, MentionableSelectMenuBuilder, ModalBuilder, TextInputBuilder,
    ComponentBuilder, Component, ActionRow, ButtonComponent, StringSelectMenuComponent, TextInputComponent,
    UserSelectMenuComponent, RoleSelectMenuComponent, MentionableSelectMenuComponent, ChannelSelectMenuComponent,
    toVoxnupComponents, toVoxnupModal, fromVoxnupComponent, wrapComponent, parseEmoji,
    AttachmentBuilder, PollBuilder,
};
