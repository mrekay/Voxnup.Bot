'use strict';
/**
 * bot.setAvatar(kaynak) için kaynağı baytlara çevirir (Bot Manager AvatarUploader.LoadAsync).
 * Sıra: data: adresi, http(s) adresi, uzun base64 metni, dosya yolu.
 *
 * Fark: Node botu tam yetkilidir; dosya yolu Bot Manager'daki gibi bots/ sanal alanına
 * kısıtlanmaz. Göreli yollar `assetsDir` seçeneğine (varsayılan: çalışma klasörü) göre çözülür.
 */
const fs = require('fs');
const path = require('path');
const { download } = require('./net/fetch');

const MAX_BYTES = 5 * 1024 * 1024;
const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp', '.gif'];
const BASE64_LIKE = /^[A-Za-z0-9+/=\s]+$/;

class AvatarSourceError extends Error {
    constructor(code, message) { super(message); this.code = code; }
}

function decodeBase64(b64) {
    b64 = b64.replace(/\s+/g, '');
    if (b64.length > (Math.floor(MAX_BYTES / 3) + 1) * 4) throw new AvatarSourceError('too_large', `Görsel en çok ${MAX_BYTES / 1024 / 1024} MB olabilir.`);
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(b64) || b64.length % 4 === 1) throw new AvatarSourceError('invalid_image', 'Geçersiz base64.');
    return Buffer.from(b64, 'base64');
}

/** @returns {Promise<Buffer>} hata: AvatarSourceError (.code) */
async function loadAvatarSource(source, { assetsDir, fetchSettings } = {}) {
    source = String(source || '').trim();
    if (!source) throw new AvatarSourceError('no_file', 'Avatar kaynağı boş.');

    if (/^data:/i.test(source)) {
        const comma = source.indexOf(',');
        if (comma < 0 || !/;base64$/i.test(source.slice(0, comma))) {
            throw new AvatarSourceError('invalid_image', 'data: adresi base64 olmalı (data:image/png;base64,...).');
        }
        return decodeBase64(source.slice(comma + 1));
    }

    if (/^https?:\/\//i.test(source)) {
        try {
            return await download(source, MAX_BYTES, fetchSettings);
        } catch (e) {
            throw new AvatarSourceError(e.code === 'VOXNUP_TOO_LARGE' ? 'too_large' : 'download_failed', e.message);
        }
    }

    if (source.length > 260 && BASE64_LIKE.test(source)) return decodeBase64(source);

    const full = path.resolve(assetsDir || process.cwd(), source);
    if (!IMAGE_EXTENSIONS.includes(path.extname(full).toLowerCase())) {
        throw new AvatarSourceError('invalid_image', 'Yalnız .png, .jpg, .jpeg, .webp ve .gif dosyaları.');
    }
    let st;
    try { st = await fs.promises.stat(full); } catch (_) { throw new AvatarSourceError('not_found', `Dosya bulunamadı: ${source}`); }
    if (!st.isFile()) throw new AvatarSourceError('not_found', `Dosya bulunamadı: ${source}`);
    if (st.size > MAX_BYTES) throw new AvatarSourceError('too_large', `Görsel en çok ${MAX_BYTES / 1024 / 1024} MB olabilir.`);
    return fs.promises.readFile(full);
}

module.exports = { loadAvatarSource, AvatarSourceError, MAX_BYTES };
