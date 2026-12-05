'use strict';
/**
 * Kurucular: EmbedBuilder (gerçek Voxnup embed'i), SlashCommandBuilder (Voxnup slash komutu) ve
 * henüz Voxnup'ta olmayan bileşenler (düğme, menü, form, dosya eki) için açık hata veren sınıflar.
 */
const { EmbedBuilder: CoreEmbedBuilder } = require('../embed');
const { resolveColor, ApplicationCommandType, ApplicationCommandOptionType } = require('./util/constants');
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
const OPT_TYPE_TO_VOX = { 3: 'string', 4: 'integer', 5: 'boolean', 6: 'user', 7: 'room', 8: 'role', 10: 'number' };
const VOX_TYPE_TO_OPT = { string: 3, integer: 4, boolean: 5, user: 6, room: 7, role: 8, number: 10 };

class SharedNameAndDescription {
    setName(n) { this.name = n; return this; }
    setDescription(d) { this.description = d; return this; }
    setNameLocalization(locale, value) { (this.name_localizations = this.name_localizations || {})[locale] = value; return this; }
    setNameLocalizations(map) { this.name_localizations = map || undefined; return this; }
    setDescriptionLocalization(locale, value) { (this.description_localizations = this.description_localizations || {})[locale] = value; return this; }
    setDescriptionLocalizations(map) { this.description_localizations = map || undefined; return this; }
}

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
        for (const k of ['choices', 'min_value', 'max_value', 'min_length', 'max_length', 'channel_types', 'autocomplete']) {
            if (this[k] !== undefined) o[k] = this[k];
        }
        return o;
    }
}
const withChoices = (Base) => class extends Base {
    addChoices(...choices) {
        const list = choices.flat();
        this.choices = (this.choices || []).concat(list.map((c) => ({ name: c.name, value: c.value })));
        return this;
    }
    setChoices(...choices) { this.choices = []; return this.addChoices(...choices); }
    setAutocomplete(on) { if (on) unsupported('Otomatik tamamlama (setAutocomplete)'); return this; }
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
    /** Voxnup oda seçeneği tür ayırmaz (metin/ses odası birlikte listelenir); kabul edilir, kaydedilmez. */
    addChannelTypes(...types) { this.channel_types = (this.channel_types || []).concat(types.flat()); return this; }
}
class SlashCommandMentionableOption extends ApplicationCommandOptionBase {
    constructor() { super(ApplicationCommandOptionType.Mentionable); unsupported('Kullanıcı-ya-da-rol seçeneği (SlashCommandMentionableOption)'); }
}
class SlashCommandAttachmentOption extends ApplicationCommandOptionBase {
    constructor() { super(ApplicationCommandOptionType.Attachment); unsupported('Dosya seçeneği (SlashCommandAttachmentOption)'); }
}

class SlashCommandBuilder extends SharedNameAndDescription {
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
    addMentionableOption() { return unsupported('Kullanıcı-ya-da-rol seçeneği (addMentionableOption)'); }
    addAttachmentOption() { return unsupported('Dosya seçeneği (addAttachmentOption)'); }
    addSubcommand() { return unsupported('Alt komutlar (addSubcommand)'); }
    addSubcommandGroup() { return unsupported('Alt komut grupları (addSubcommandGroup)'); }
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
            options: this.options.map((x) => (typeof x.toJSON === 'function' ? x.toJSON() : x)),
        };
        for (const k of ['default_member_permissions', 'dm_permission', 'nsfw', 'contexts', 'integration_types', 'name_localizations', 'description_localizations']) {
            if (this[k] !== undefined) o[k] = this[k];
        }
        return o;
    }
}

/**
 * discord.js komut JSON'u (ya da kurucu) → Voxnup app_commands_set tanımı.
 * Voxnup biçiminde verilen tanım (seçenek tipi metin) olduğu gibi geçer.
 */
function toVoxnupCommand(cmd, warn) {
    const j = cmd && typeof cmd.toJSON === 'function' ? cmd.toJSON() : cmd;
    if (!j || typeof j !== 'object') throw compatError('geçersiz komut tanımı');
    if (j.type !== undefined && Number(j.type) !== ApplicationCommandType.ChatInput) unsupported('Sağ tık (kullanıcı/mesaj) komutları');
    if (!j.name) throw compatError('komutun adı yok (setName)');
    const out = {
        name: String(j.name).toLowerCase(),
        description: String(j.description || j.name).slice(0, 100),
        options: (j.options || []).map((o) => toVoxnupOption(o, j.name)),
    };
    const perm = j.required_perm || j.requiredPerm;
    if (perm) out.required_perm = perm;
    else if (j.default_member_permissions !== undefined && j.default_member_permissions !== null) {
        out.required_perm = PermissionsBitField.toVoxnupPerm(j.default_member_permissions, warn
            ? (m) => warn(`/${out.name}: ${m}`) : undefined);
    }
    return out;
}

function toVoxnupOption(o, cmdName) {
    if (typeof o.type === 'string') return o; // zaten Voxnup biçiminde
    const t = Number(o.type);
    const where = ` (/${cmdName} ${o.name})`;
    if (t === 1 || t === 2) unsupported('Alt komutlar' + where);
    if (t === 9) unsupported('Kullanıcı-ya-da-rol (mentionable) seçeneği' + where);
    if (t === 11) unsupported('Dosya (attachment) seçeneği' + where);
    if (o.autocomplete) unsupported('Otomatik tamamlama (autocomplete)' + where);
    const type = OPT_TYPE_TO_VOX[t];
    if (!type) throw compatError('bilinmeyen seçenek tipi: ' + o.type + where);
    const out = { name: String(o.name).toLowerCase(), description: String(o.description || o.name), type, required: !!o.required };
    if (o.choices && o.choices.length) out.choices = o.choices.map((c) => ({ name: String(c.name), value: c.value }));
    if (o.min_value !== undefined) out.min = o.min_value;
    if (o.max_value !== undefined) out.max = o.max_value;
    if (o.min_length !== undefined) out.min_length = o.min_length;
    if (o.max_length !== undefined) out.max_length = o.max_length;
    return out;
}

/** Voxnup komutu → Discord uygulama komutu JSON'u (REST yanıtları ve ApplicationCommand için). */
function fromVoxnupCommand(d, ids) {
    return {
        id: ids.command(d.id || d.name),
        application_id: ids.application,
        version: ids.command(d.id || d.name),
        type: ApplicationCommandType.ChatInput,
        name: d.name,
        description: d.description || '',
        guild_id: ids.guild || undefined,
        default_member_permissions: PermissionsBitField.fromVoxnupPerm(d.required_perm),
        dm_permission: true,
        nsfw: false,
        options: (d.options || []).map((o) => {
            const x = { type: VOX_TYPE_TO_OPT[o.type] || ApplicationCommandOptionType.String, name: o.name, description: o.description || '', required: !!o.required };
            if (o.choices) x.choices = o.choices;
            if (o.min !== undefined) x.min_value = o.min;
            if (o.max !== undefined) x.max_value = o.max;
            if (o.min_length !== undefined) x.min_length = o.min_length;
            if (o.max_length !== undefined) x.max_length = o.max_length;
            return x;
        }),
    };
}

// ------------------------------------------------------------------ henüz Voxnup'ta olmayanlar
const unsupportedClass = (label) => class { constructor() { unsupported(label); } };
const COMPONENTS = 'mesaj bileşenleri yakında Voxnup\'ın kendi özelliği olarak gelecek';
const ActionRowBuilder = unsupportedClass(`Düğmeler ve menüler (ActionRowBuilder; ${COMPONENTS})`);
const ButtonBuilder = unsupportedClass(`Düğmeler (ButtonBuilder; ${COMPONENTS})`);
const StringSelectMenuBuilder = unsupportedClass(`Seçim menüleri (StringSelectMenuBuilder; ${COMPONENTS})`);
const StringSelectMenuOptionBuilder = unsupportedClass(`Seçim menüleri (StringSelectMenuOptionBuilder; ${COMPONENTS})`);
const UserSelectMenuBuilder = unsupportedClass(`Seçim menüleri (UserSelectMenuBuilder; ${COMPONENTS})`);
const RoleSelectMenuBuilder = unsupportedClass(`Seçim menüleri (RoleSelectMenuBuilder; ${COMPONENTS})`);
const ChannelSelectMenuBuilder = unsupportedClass(`Seçim menüleri (ChannelSelectMenuBuilder; ${COMPONENTS})`);
const MentionableSelectMenuBuilder = unsupportedClass(`Seçim menüleri (MentionableSelectMenuBuilder; ${COMPONENTS})`);
const ModalBuilder = unsupportedClass('Formlar (ModalBuilder)');
const TextInputBuilder = unsupportedClass('Formlar (TextInputBuilder)');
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
const ContextMenuCommandBuilder = unsupportedClass('Sağ tık komutları (ContextMenuCommandBuilder)');
const SlashCommandSubcommandBuilder = unsupportedClass('Alt komutlar (SlashCommandSubcommandBuilder)');
const SlashCommandSubcommandGroupBuilder = unsupportedClass('Alt komut grupları (SlashCommandSubcommandGroupBuilder)');
const PollBuilder = unsupportedClass('Anketler (PollBuilder)');

module.exports = {
    EmbedBuilder, Embed, embedJSON,
    SlashCommandBuilder, SlashCommandStringOption, SlashCommandIntegerOption, SlashCommandNumberOption,
    SlashCommandBooleanOption, SlashCommandUserOption, SlashCommandRoleOption, SlashCommandChannelOption,
    SlashCommandMentionableOption, SlashCommandAttachmentOption, SlashCommandSubcommandBuilder, SlashCommandSubcommandGroupBuilder,
    toVoxnupCommand, fromVoxnupCommand, OPT_TYPE_TO_VOX, VOX_TYPE_TO_OPT,
    ActionRowBuilder, ButtonBuilder, StringSelectMenuBuilder, StringSelectMenuOptionBuilder, UserSelectMenuBuilder,
    RoleSelectMenuBuilder, ChannelSelectMenuBuilder, MentionableSelectMenuBuilder, ModalBuilder, TextInputBuilder,
    AttachmentBuilder, ContextMenuCommandBuilder, PollBuilder,
};
