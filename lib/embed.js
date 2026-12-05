'use strict';
/**
 * Mesaj embed'i kurucusu (discord.js EmbedBuilder'a benzer). Sonuç düz nesnedir:
 *   { title, description, url, color, timestamp, author{name,url,icon_url}, footer{text,icon_url},
 *     image{url}, thumbnail{url}, fields[{name,value,inline}] }
 * Sunucu sınırları (EmbedSanitizer): mesaj başına en çok 10 embed, toplam 6000 karakter,
 * 25 alan; başlık 256, açıklama 4096, alan adı 256, alan değeri 1024, alt bilgi 2048.
 * Görseller yalnız https. Kanal odasında botun "Bağlantı Yerleştir" izni olmalı.
 */
const NAMED_COLORS = {
    Default: 0x000000, White: 0xffffff, Aqua: 0x1abc9c, Green: 0x57f287, Blue: 0x3498db, Yellow: 0xfee75c,
    Purple: 0x9b59b6, Gold: 0xf1c40f, Orange: 0xe67e22, Red: 0xed4245, Grey: 0x95a5a6, Navy: 0x34495e,
    Blurple: 0x5865f2, Fuchsia: 0xeb459e, Voxnup: 0x6c5ce7,
};

function toColor(c) {
    if (c === null || c === undefined) return undefined;
    if (typeof c === 'number') return c;
    if (Array.isArray(c)) return ((c[0] & 255) << 16) | ((c[1] & 255) << 8) | (c[2] & 255);
    const s = String(c).trim();
    if (Object.prototype.hasOwnProperty.call(NAMED_COLORS, s)) return NAMED_COLORS[s];
    if (s === 'Random') return Math.floor(Math.random() * 0xffffff);
    const hex = s.replace(/^#|^0x/i, '');
    if (/^[0-9a-f]{6}$/i.test(hex)) return parseInt(hex, 16);
    if (/^[0-9a-f]{3}$/i.test(hex)) return parseInt(hex.split('').map((x) => x + x).join(''), 16);
    throw new TypeError('Geçersiz renk: ' + s);
}

const iconOf = (o) => o.icon_url || o.iconURL || o.iconUrl;

class EmbedBuilder {
    constructor(data) {
        this.data = Object.assign({}, data && typeof data.toJSON === 'function' ? data.toJSON() : data || {});
        if (this.data.fields) this.data.fields = this.data.fields.map((f) => Object.assign({}, f));
    }

    static from(data) { return new EmbedBuilder(data); }

    setTitle(title) { return this._set('title', title === null ? undefined : String(title)); }
    setDescription(text) { return this._set('description', text === null ? undefined : String(text)); }
    setURL(url) { return this._set('url', url || undefined); }
    setUrl(url) { return this.setURL(url); }
    /** Sayı (0xRRGGBB), "#rrggbb", [r,g,b] ya da ad: Red, Green, Blue, Voxnup... */
    setColor(color) { return this._set('color', toColor(color)); }
    /** Tarih, milisaniye ya da boş (şimdi). null kaldırır. */
    setTimestamp(ts) {
        if (ts === null) return this._set('timestamp', undefined);
        const d = ts === undefined ? new Date() : new Date(ts);
        return this._set('timestamp', d.toISOString());
    }
    /** setAuthor('Ad') ya da { name, url, iconURL } */
    setAuthor(author) {
        if (author === null) return this._set('author', undefined);
        const a = typeof author === 'string' ? { name: author } : author || {};
        const out = { name: String(a.name || '') };
        if (a.url) out.url = a.url;
        if (iconOf(a)) out.icon_url = iconOf(a);
        return this._set('author', out);
    }
    /** setFooter('metin') ya da { text, iconURL } */
    setFooter(footer) {
        if (footer === null) return this._set('footer', undefined);
        const f = typeof footer === 'string' ? { text: footer } : footer || {};
        const out = { text: String(f.text || '') };
        if (iconOf(f)) out.icon_url = iconOf(f);
        return this._set('footer', out);
    }
    setImage(url) { return this._set('image', url ? { url: typeof url === 'object' ? url.url : url } : undefined); }
    setThumbnail(url) { return this._set('thumbnail', url ? { url: typeof url === 'object' ? url.url : url } : undefined); }
    /** addFields({ name, value, inline }, ...) ya da addFields([...]) */
    addFields(...fields) {
        const list = fields.flat().map((f) => ({ name: String(f.name), value: String(f.value), inline: !!f.inline }));
        this.data.fields = (this.data.fields || []).concat(list);
        if (this.data.fields.length > 25) throw new RangeError('Bir embed en çok 25 alan içerebilir.');
        return this;
    }
    addField(name, value, inline) { return this.addFields({ name, value, inline }); }
    setFields(...fields) { this.data.fields = []; return this.addFields(...fields); }
    spliceFields(index, deleteCount, ...fields) {
        const list = (this.data.fields || []).slice();
        list.splice(index, deleteCount, ...fields.flat().map((f) => ({ name: String(f.name), value: String(f.value), inline: !!f.inline })));
        this.data.fields = list;
        return this;
    }

    /** Toplam metin uzunluğu (sunucu sınırı 6000, tüm embed'ler birlikte). */
    get length() {
        const d = this.data;
        const len = (s) => [...(s || '')].length;
        return len(d.title) + len(d.description) + len(d.author && d.author.name) + len(d.footer && d.footer.text)
            + (d.fields || []).reduce((n, f) => n + len(f.name) + len(f.value), 0);
    }

    toJSON() {
        const out = {};
        for (const [k, v] of Object.entries(this.data)) if (v !== undefined) out[k] = v;
        return out;
    }

    _set(key, value) {
        if (value === undefined) delete this.data[key]; else this.data[key] = value;
        return this;
    }
}

EmbedBuilder.Colors = NAMED_COLORS;

module.exports = { EmbedBuilder, Colors: NAMED_COLORS };
