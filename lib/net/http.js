'use strict';
/**
 * Küçük HTTP istemcisi (http/https modülleri üzerinde). Global fetch yerine bunu kullanıyoruz:
 *  - Set-Cookie başlıkları dizi olarak gelir (login çerezi),
 *  - yerel ağ engeli bağlantı anında çözülen IP'ye uygulanır (lookup kancası); yönlendirme ve
 *    DNS hilesiyle aşılamaz (Bot Manager HttpManager ile aynı kural),
 *  - zaman aşımı ve yanıt boyutu sınırı.
 */
const http = require('http');
const https = require('https');
const dns = require('dns');
const net = require('net');
const zlib = require('zlib');

const PRIVATE_NETWORK_MESSAGE = 'yerel ağ adresine çıkıyor; botların yerel ağa erişimi kapalı.';

/** Bot Manager HttpManager.IsPrivate ile aynı aralıklar. */
function isPrivateAddress(ip) {
    if (typeof ip !== 'string') return true;
    let addr = ip.trim();
    if (addr.startsWith('[') && addr.endsWith(']')) addr = addr.slice(1, -1);
    const zone = addr.indexOf('%');
    if (zone >= 0) addr = addr.slice(0, zone);
    // IPv4'e eşlenmiş IPv6 (::ffff:10.0.0.1)
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(addr);
    if (mapped) addr = mapped[1];

    if (net.isIPv4(addr)) {
        const b = addr.split('.').map(Number);
        return b[0] === 10
            || b[0] === 127
            || b[0] === 0
            || (b[0] === 172 && b[1] >= 16 && b[1] <= 31)
            || (b[0] === 192 && b[1] === 168)
            || (b[0] === 169 && b[1] === 254)
            || (b[0] === 100 && b[1] >= 64 && b[1] <= 127) // CGNAT
            || b[0] >= 224; // multicast / ayrılmış
    }
    if (net.isIPv6(addr)) {
        const lower = addr.toLowerCase();
        if (lower === '::' || lower === '::1') return true;
        const first = parseInt(lower.split(':')[0] || '0', 16) || 0;
        return (first & 0xffc0) === 0xfe80 // link-local fe80::/10
            || (first & 0xffc0) === 0xfec0 // site-local fec0::/10
            || (first & 0xff00) === 0xff00 // multicast ff00::/8
            || (first & 0xfe00) === 0xfc00; // unique local fc00::/7
    }
    return true; // tanınmayan biçim: güvenli tarafta kal
}

/** dns.lookup yerine geçer: yerel ağ adreslerini eler, hiç adres kalmazsa hata verir. */
function safeLookup(hostname, options, callback) {
    if (typeof options === 'function') { callback = options; options = {}; }
    dns.lookup(hostname, Object.assign({}, options, { all: true }), (err, addresses) => {
        if (err) return callback(err);
        const ok = (addresses || []).filter((a) => !isPrivateAddress(a.address));
        if (!ok.length) {
            const e = new Error(`'${hostname}' ${PRIVATE_NETWORK_MESSAGE}`);
            e.code = 'VOXNUP_PRIVATE_NETWORK';
            return callback(e);
        }
        if (options && options.all) return callback(null, ok);
        return callback(null, ok[0].address, ok[0].family);
    });
}

/**
 * Tek istek (yönlendirmeleri izleyebilir).
 * @param {string} url
 * @param {object} [o] { method, headers, body(Buffer|string), timeoutMs, maxBytes, blockPrivate,
 *                       followRedirects(sayı), userAgent }
 * @returns {Promise<{ status, statusText, headers, body: Buffer, url }>}
 */
function request(url, o = {}) {
    const maxRedirects = o.followRedirects === undefined ? 0 : o.followRedirects;
    return requestOnce(url, o).then(function follow(res, hops = 0) {
        if (res.status >= 300 && res.status < 400 && res.headers.location && hops < maxRedirects) {
            const next = new URL(res.headers.location, res.url).toString();
            let method = o.method || 'GET';
            let body = o.body;
            if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === 'POST')) {
                method = 'GET';
                body = undefined;
            }
            return requestOnce(next, Object.assign({}, o, { method, body })).then((r) => follow(r, hops + 1));
        }
        if (res.status >= 300 && res.status < 400 && res.headers.location && maxRedirects > 0) {
            throw new Error(`Çok fazla yönlendirme (en çok ${maxRedirects}).`);
        }
        return res;
    });
}

function requestOnce(url, o) {
    return new Promise((resolve, reject) => {
        let u;
        try { u = new URL(url); } catch (_) { return reject(new Error('Geçersiz adres: ' + url)); }
        if (u.protocol !== 'http:' && u.protocol !== 'https:') {
            return reject(new Error('Geçersiz adres: yalnız http/https desteklenir.'));
        }
        const host = u.hostname.replace(/^\[|\]$/g, '');
        // IP ile verilen adreslerde lookup çağrılmaz; burada denetle.
        if (o.blockPrivate && net.isIP(host) && isPrivateAddress(host)) {
            const e = new Error(`'${host}' ${PRIVATE_NETWORK_MESSAGE}`);
            e.code = 'VOXNUP_PRIVATE_NETWORK';
            return reject(e);
        }
        if (o.blockPrivate && host.toLowerCase() === 'localhost') {
            const e = new Error(`'${host}' ${PRIVATE_NETWORK_MESSAGE}`);
            e.code = 'VOXNUP_PRIVATE_NETWORK';
            return reject(e);
        }

        const headers = Object.assign({}, o.headers || {});
        if (!Object.keys(headers).some((k) => k.toLowerCase() === 'user-agent') && o.userAgent) headers['User-Agent'] = o.userAgent;
        if (!Object.keys(headers).some((k) => k.toLowerCase() === 'accept-encoding')) headers['Accept-Encoding'] = 'gzip, deflate, br';
        let body = o.body;
        if (typeof body === 'string') body = Buffer.from(body, 'utf8');
        if (body) headers['Content-Length'] = body.length;

        const lib = u.protocol === 'https:' ? https : http;
        const req = lib.request(u, {
            method: (o.method || 'GET').toUpperCase(),
            headers,
            lookup: o.blockPrivate ? safeLookup : undefined,
            agent: false,
        });
        const timeoutMs = o.timeoutMs || 15000;
        const timer = setTimeout(() => req.destroy(Object.assign(new Error('Zaman aşımı.'), { code: 'VOXNUP_TIMEOUT' })), timeoutMs);

        req.on('error', (e) => { clearTimeout(timer); reject(e); });
        req.on('response', (res) => {
            const max = o.maxBytes || 0;
            const len = Number(res.headers['content-length']);
            if (max && len > max) {
                clearTimeout(timer);
                res.destroy();
                return reject(Object.assign(new Error(`Yanıt çok büyük (${len} bayt, sınır ${max}).`), { code: 'VOXNUP_TOO_LARGE' }));
            }
            let stream = res;
            const enc = String(res.headers['content-encoding'] || '').toLowerCase();
            if (enc === 'gzip' || enc === 'x-gzip') stream = res.pipe(zlib.createGunzip());
            else if (enc === 'deflate') stream = res.pipe(zlib.createInflate());
            else if (enc === 'br') stream = res.pipe(zlib.createBrotliDecompress());

            const chunks = [];
            let size = 0;
            stream.on('data', (c) => {
                size += c.length;
                if (max && size > max) {
                    clearTimeout(timer);
                    res.destroy();
                    stream.destroy();
                    reject(Object.assign(new Error(`Yanıt ${max} bayt sınırını aşıyor.`), { code: 'VOXNUP_TOO_LARGE' }));
                    return;
                }
                chunks.push(c);
            });
            stream.on('error', (e) => { clearTimeout(timer); reject(e); });
            stream.on('end', () => {
                clearTimeout(timer);
                resolve({
                    status: res.statusCode || 0,
                    statusText: res.statusMessage || '',
                    headers: res.headers,
                    body: Buffer.concat(chunks),
                    url: u.toString(),
                });
            });
        });
        if (body) req.write(body);
        req.end();
    });
}

module.exports = { request, isPrivateAddress, safeLookup, PRIVATE_NETWORK_MESSAGE };
