'use strict';
/**
 * Voxnup anahtarları ↔ Discord "snowflake" kimlikleri.
 *
 * Voxnup bot protokolü varlıkları UUID biçimli anahtarlarla verir (kullanıcı, kanal, oda, mesaj,
 * rol, komut). discord.js botları ise kimlikleri 17-20 haneli sayısal metin bekler: BigInt(id),
 * /<@!?(\d{17,20})>/ gibi kalıplar, Snowflake'ten tarih çıkarma. Eşleme:
 *
 *   snowflake = BASE + h * 16 + tür
 *   h    = SHA-1("<tür>:<anahtar>") ilk 52 biti
 *   BASE = (2026-01-01 - Discord epoch) << 22
 *
 * - Belirlenimci: aynı anahtar her süreçte, her makinede aynı kimliği verir (config dosyasına
 *   yazılan kimlik yeniden başlatmadan sonra da geçerli).
 * - 19 hane; Discord'un çıkardığı "oluşturulma zamanı" 2026 içinde bir tarihtir (gerçek zaman
 *   nesnelerin createdTimestamp alanındadır).
 * - Tür etiketi kimlikte: bir oda kimliği kullanıcı kimliğiyle karışmaz.
 * - Ters yön (kimlik → anahtar) bir tablo ister: bu süreçte görülen her anahtar kaydedilir ve
 *   (kullanıcı/kanal/oda/rol/emoji) diske yazılır, böylece önceki oturumda görülen kimlikler de
 *   çözülür. Kimlik yerine Voxnup anahtarının kendisi de her yerde kabul edilir.
 * - Özel durum (Discord ile aynı): @everyone rolünün kimliği kanalın (guild) kimliğidir.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const DISCORD_EPOCH = 1420070400000n;
const BASE = (BigInt(Date.UTC(2026, 0, 1)) - DISCORD_EPOCH) << 22n;

const TAGS = Object.freeze({
    user: 1, guild: 2, channel: 3, role: 4, message: 5, command: 7, interaction: 8, emoji: 9, application: 10, attachment: 11, webhook: 12, audit: 13, automod: 14,
});
const NAMES = Object.fromEntries(Object.entries(TAGS).map(([k, v]) => [v, k]));
/** Diske yazılan türler (mesaj/etkileşim kimlikleri kısa ömürlü, yazılmaz). */
const PERSISTED = new Set(['user', 'guild', 'channel', 'role', 'emoji', 'command']);

/** Tür + Voxnup anahtarı → snowflake (belirlenimci). */
function encode(type, key) {
    const tag = TAGS[type];
    if (!tag) throw new TypeError('snowflake: bilinmeyen tür ' + type);
    if (key === null || key === undefined || key === '') return null;
    const h = crypto.createHash('sha1').update(type + ':' + String(key)).digest('hex').slice(0, 13);
    return (BASE + BigInt('0x' + h) * 16n + BigInt(tag)).toString();
}

/** Snowflake biçiminde mi (yalnız rakam, BASE üstü, bilinen tür). Türü döner, değilse null. */
function typeOf(sf) {
    if (typeof sf === 'bigint') sf = sf.toString();
    if (typeof sf === 'number' && Number.isSafeInteger(sf)) sf = String(sf);
    if (typeof sf !== 'string' || !/^\d{17,20}$/.test(sf)) return null;
    const n = BigInt(sf) - BASE;
    if (n < 0n) return null;
    return NAMES[Number(n % 16n)] || null;
}

const isSnowflakeLike = (v) => (typeof v === 'string' && /^\d{15,21}$/.test(v)) || typeof v === 'bigint';

/** discord.js SnowflakeUtil karşılığı (Discord epoch'u). */
let seq = 0n;
const SnowflakeUtil = Object.freeze({
    epoch: DISCORD_EPOCH,
    generate(options) {
        const o = options || {};
        const ts = o.timestamp instanceof Date ? BigInt(o.timestamp.getTime()) : BigInt(o.timestamp === undefined ? Date.now() : o.timestamp);
        seq = (seq + 1n) % 4096n;
        return ((ts - DISCORD_EPOCH) << 22n) | seq;
    },
    deconstruct(sf) {
        const n = BigInt(sf);
        return {
            timestamp: (n >> 22n) + DISCORD_EPOCH,
            workerId: (n >> 17n) & 0b11111n,
            processId: (n >> 12n) & 0b11111n,
            increment: n & 0xfffn,
            epoch: DISCORD_EPOCH,
        };
    },
    timestampFrom(sf) { return Number((BigInt(sf) >> 22n) + DISCORD_EPOCH); },
    decode(sf) { return SnowflakeUtil.deconstruct(sf); },
    compare(a, b) { const x = BigInt(a); const y = BigInt(b); return x === y ? 0 : x < y ? -1 : 1; },
});

/**
 * Bir botun kimlik tablosu: snowflake ↔ { type, key, info }. `info` önbelleği yeniden kurmak için
 * kısa bilgiler (ad, kanal anahtarı, oda türü) taşır.
 */
class IdRegistry {
    constructor() {
        this.bySf = new Map();
        this.file = '';
        this.dirty = false;
        this.timer = null;
    }

    /** Anahtarın kimliğini döner ve tabloya kaydeder. */
    id(type, key, info) {
        if (key === null || key === undefined || key === '') return null;
        key = String(key);
        const sf = encode(type, key);
        const cur = this.bySf.get(sf);
        if (!cur) {
            this.bySf.set(sf, { type, key, info: info ? Object.assign({}, info) : undefined });
            if (PERSISTED.has(type)) this._touch();
        } else if (info) {
            const next = Object.assign({}, cur.info || {}, info);
            if (JSON.stringify(next) !== JSON.stringify(cur.info || {})) {
                cur.info = next;
                if (PERSISTED.has(type)) this._touch();
            }
        }
        return sf;
    }

    /** Snowflake ya da Voxnup anahtarı → anahtar. Bilinmeyen snowflake: null. */
    key(idOrKey, type) {
        if (idOrKey === null || idOrKey === undefined || idOrKey === '') return null;
        const s = typeof idOrKey === 'bigint' ? idOrKey.toString() : String(idOrKey);
        const hit = this.bySf.get(s);
        if (hit) return !type || hit.type === type || (type === 'role' && hit.type === 'guild') ? hit.key : null;
        // Snowflake biçiminde ama tanınmıyor: başka bir Discord kimliği ya da hiç görülmemiş.
        if (/^\d{15,21}$/.test(s)) return null;
        return s; // Voxnup anahtarı doğrudan verildi
    }

    entry(sf) { return this.bySf.get(String(sf)) || null; }

    entries(type) {
        const out = [];
        for (const [sf, e] of this.bySf) if (!type || e.type === type) out.push([sf, e]);
        return out;
    }

    /** Kalıcı dosyayı bağlar ve okur. */
    attach(file) {
        if (this.file === file) return;
        this.file = file;
        try {
            const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
            for (const [sf, e] of Object.entries(raw.ids || {})) {
                if (!this.bySf.has(sf) && e && e.t && e.k && encode(e.t, e.k) === sf) {
                    this.bySf.set(sf, { type: e.t, key: e.k, info: e.i || undefined });
                }
            }
        } catch (_) { /* dosya yok ya da bozuk: boş başla */ }
        if (this.dirty) this._schedule();
    }

    _touch() {
        this.dirty = true;
        if (this.file) this._schedule();
    }

    _schedule() {
        if (this.timer) return;
        this.timer = setTimeout(() => { this.timer = null; this.save(); }, 2000);
        if (this.timer.unref) this.timer.unref();
    }

    save() {
        if (this.timer) { clearTimeout(this.timer); this.timer = null; }
        if (!this.file || !this.dirty) return;
        const ids = {};
        for (const [sf, e] of this.bySf) {
            if (!PERSISTED.has(e.type)) continue;
            ids[sf] = e.info ? { t: e.type, k: e.key, i: e.info } : { t: e.type, k: e.key };
        }
        try {
            fs.mkdirSync(path.dirname(this.file), { recursive: true });
            const tmp = this.file + '.tmp';
            fs.writeFileSync(tmp, JSON.stringify({ version: 1, ids }, null, 1));
            fs.renameSync(tmp, this.file);
            this.dirty = false;
        } catch (_) { /* yazılamadı: bir sonraki değişiklikte yeniden denenir */ }
    }
}

module.exports = { encode, typeOf, isSnowflakeLike, SnowflakeUtil, IdRegistry, TAGS, BASE, DISCORD_EPOCH };
