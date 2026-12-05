'use strict';
/**
 * sendMessage(..., { files }) için dosya kaynaklarını yüklenecek baytlara çevirir.
 *
 * Kaynak biçimleri:
 *   'resim.png' / '/tam/yol.pdf'   dosya yolu (göreli yollar assetsDir'e göre)
 *   'https://...'                   indirilir (yerel ağ kapalı, fetch ayarları)
 *   'data:image/png;base64,...'     data: adresi
 *   Buffer / Uint8Array             ad: 'file' (+ uzantı türden)
 *   { name, data | path | url | attachment, contentType }   (discord.js AttachmentBuilder da olur)
 *
 * Sunucu uzantıyı dosya adından alır; ad uzantısızsa türden eklenir. Her dosya en çok 50 MB.
 */
const fs = require('fs');
const path = require('path');
const { download } = require('./net/fetch');

const MAX_BYTES = 50 * 1024 * 1024;
const MAX_FILES = 10;

const TYPES = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp',
    avif: 'image/avif', ico: 'image/x-icon',
    mp3: 'audio/mpeg', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/opus', wav: 'audio/wav', flac: 'audio/flac',
    m4a: 'audio/mp4', aac: 'audio/aac', weba: 'audio/webm',
    mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mkv: 'video/x-matroska', avi: 'video/x-msvideo',
    pdf: 'application/pdf', zip: 'application/zip', rar: 'application/vnd.rar', '7z': 'application/x-7z-compressed',
    gz: 'application/gzip', tar: 'application/x-tar',
    txt: 'text/plain', log: 'text/plain', md: 'text/markdown', csv: 'text/csv', json: 'application/json',
    xml: 'application/xml', yaml: 'application/yaml', yml: 'application/yaml', js: 'text/javascript',
    doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};
const EXT_OF = {};
for (const [ext, type] of Object.entries(TYPES)) if (!EXT_OF[type]) EXT_OF[type] = ext;

class FileSourceError extends Error {
    constructor(code, message) { super(message); this.code = code; }
}

const extOf = (name) => {
    const m = /\.([a-z0-9]{1,10})$/i.exec(String(name || ''));
    return m ? m[1].toLowerCase() : '';
};
const typeOf = (name) => TYPES[extOf(name)] || 'application/octet-stream';
const tooLarge = (name) => new FileSourceError('too_large', `${name}: dosya en çok ${MAX_BYTES / 1024 / 1024} MB olabilir.`);

/** Adı güvenli hale getirir (yol ve denetim karakterleri atılır), uzantısızsa türden uzantı ekler. */
function cleanName(name, contentType) {
    let n = path.basename(String(name || '').replace(/\\/g, '/')).replace(/[\u0000-\u001f"\r\n]/g, '').trim();
    if (!n || n === '.' || n === '..') n = 'file';
    if (n.length > 200) n = n.slice(-200);
    if (!extOf(n) && contentType && EXT_OF[contentType]) n += '.' + EXT_OF[contentType];
    return n;
}

function fromDataUrl(src) {
    const comma = src.indexOf(',');
    const head = comma < 0 ? '' : src.slice(5, comma);
    if (comma < 0 || !/;base64$/i.test(head)) throw new FileSourceError('invalid_source', 'data: adresi base64 olmalı (data:...;base64,...).');
    const b64 = src.slice(comma + 1).replace(/\s+/g, '');
    if (b64.length > (Math.floor(MAX_BYTES / 3) + 1) * 4) throw tooLarge('data:');
    return { data: Buffer.from(b64, 'base64'), contentType: head.replace(/;base64$/i, '').toLowerCase() || '' };
}

async function fromPath(p, assetsDir) {
    const full = path.resolve(assetsDir || process.cwd(), p);
    let st;
    try { st = await fs.promises.stat(full); } catch (_) { throw new FileSourceError('not_found', `Dosya bulunamadı: ${p}`); }
    if (!st.isFile()) throw new FileSourceError('not_found', `Dosya bulunamadı: ${p}`);
    if (st.size > MAX_BYTES) throw tooLarge(path.basename(full));
    return { data: await fs.promises.readFile(full), name: path.basename(full) };
}

async function fromUrl(url, fetchSettings) {
    try {
        const data = await download(url, MAX_BYTES, fetchSettings);
        let name = '';
        try { name = decodeURIComponent(path.posix.basename(new URL(url).pathname)); } catch (_) { /* adsız */ }
        return { data, name };
    } catch (e) {
        if (e.code === 'VOXNUP_TOO_LARGE') throw tooLarge(url);
        throw new FileSourceError('download_failed', e.message);
    }
}

async function fromString(src, opts) {
    if (/^data:/i.test(src)) return fromDataUrl(src);
    if (/^https?:\/\//i.test(src)) return fromUrl(src, opts.fetchSettings);
    return fromPath(src, opts.assetsDir);
}

/**
 * @returns {Promise<{ name: string, data: Buffer, contentType: string }>}
 */
/** Kaynak → { data, name?, contentType? } (tür yalnız açıkça biliniyorsa: data: adresi ya da verilen). */
async function loadRaw(src, opts) {
    if (src === null || src === undefined) throw new FileSourceError('invalid_source', 'Dosya kaynağı boş.');
    let r;
    let name = '';
    let contentType = '';
    if (typeof src === 'string') {
        if (!src.trim()) throw new FileSourceError('invalid_source', 'Dosya kaynağı boş.');
        r = await fromString(src.trim(), opts);
    } else if (Buffer.isBuffer(src) || src instanceof Uint8Array) {
        r = { data: Buffer.from(src) };
    } else if (typeof src === 'object') {
        // { name, data|attachment|path|url, contentType } — discord.js AttachmentBuilder: { attachment, name }
        name = src.name || src.filename || '';
        contentType = src.contentType || src.content_type || src.type || '';
        if (typeof src.data === 'string') {
            // { name: 'a.txt', data: 'metin' } ya da { data: '...', encoding: 'base64' }; data:/http(s) adresi de olur.
            if (/^data:|^https?:\/\//i.test(src.data)) r = await fromString(src.data, opts);
            else r = { data: Buffer.from(src.data, src.encoding === 'base64' ? 'base64' : 'utf8') };
        } else if (src.data !== undefined && src.data !== null) {
            r = await loadRaw(src.data, opts);
        } else if (src.attachment !== undefined && src.attachment !== null) {
            r = await loadRaw(src.attachment, opts);
        } else if (typeof src.path === 'string') {
            r = await fromPath(src.path, opts.assetsDir);
        } else if (typeof src.url === 'string') {
            r = await fromString(src.url, opts);
        } else {
            throw new FileSourceError('invalid_source', 'Dosya nesnesinde data, attachment, path ya da url olmalı.');
        }
    } else {
        throw new FileSourceError('invalid_source', 'Desteklenmeyen dosya kaynağı.');
    }
    return { data: r.data, name: name || r.name || '', contentType: contentType || r.contentType || '' };
}

async function loadFile(src, opts = {}) {
    const r = await loadRaw(src, opts);
    const name = r.name;
    let contentType = r.contentType;
    if (r.data.length > MAX_BYTES) throw tooLarge(name || 'file');
    if (r.data.length === 0) throw new FileSourceError('empty', `${name || 'file'}: dosya boş.`);
    contentType = String(contentType || '').toLowerCase();
    const finalName = cleanName(name || 'file', contentType || null);
    if (!contentType || !/^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/.test(contentType)) contentType = typeOf(finalName);
    return { name: finalName, data: r.data, contentType };
}

async function loadFiles(list, opts = {}) {
    const arr = Array.isArray(list) ? list : [list];
    if (arr.length > MAX_FILES) throw new FileSourceError('too_many', `En çok ${MAX_FILES} dosya eklenebilir.`);
    const out = [];
    for (const f of arr) out.push(await loadFile(f, opts));
    return out;
}

module.exports = { loadFile, loadFiles, FileSourceError, MAX_BYTES, MAX_FILES, typeOf, cleanName };
