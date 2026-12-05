'use strict';
/**
 * bot.fetch(): Bot Manager HttpManager.FetchAsync karşılığı. Sonuç hiçbir zaman reddetmez:
 * { ok, status, statusText, headers, text, json, error }.
 */
const { request } = require('./http');

const DEFAULTS = { timeoutSeconds: 15, maxResponseKb: 2048, blockPrivateNetworks: true };

function errorResult(message) {
    return { ok: false, status: 0, statusText: 'Network Error', headers: {}, text: '', json: null, error: message };
}

/**
 * @param {string} url
 * @param {object} options { method, headers, body(string|object), auth{username,password} }
 * @param {object} settings { timeoutSeconds, maxResponseKb, blockPrivateNetworks, userAgent }
 */
async function botFetch(url, options, settings) {
    const s = Object.assign({}, DEFAULTS, settings || {});
    try {
        let u;
        try { u = new URL(String(url)); } catch (_) { return errorResult('Geçersiz adres: yalnız http/https desteklenir.'); }
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return errorResult('Geçersiz adres: yalnız http/https desteklenir.');

        const o = options && typeof options === 'object' ? options : {};
        const method = String(o.method || 'GET').toUpperCase();
        const headers = {};
        let contentType = null;
        if (o.headers && typeof o.headers === 'object') {
            for (const [k, v] of Object.entries(o.headers)) {
                if (k.toLowerCase() === 'content-type') { contentType = String(v); continue; }
                headers[k] = String(v);
            }
        }
        let body;
        if (o.body !== undefined && o.body !== null && method !== 'GET' && method !== 'HEAD') {
            const isString = typeof o.body === 'string';
            body = isString ? o.body : JSON.stringify(o.body);
            headers['Content-Type'] = (contentType || (isString ? 'text/plain' : 'application/json')) + '; charset=utf-8';
        }
        if (o.auth && typeof o.auth === 'object') {
            headers.Authorization = 'Basic ' + Buffer.from(`${o.auth.username}:${o.auth.password}`, 'utf8').toString('base64');
        }

        const res = await request(u.toString(), {
            method, headers, body,
            timeoutMs: Math.max(1, s.timeoutSeconds) * 1000,
            maxBytes: Math.max(1, s.maxResponseKb) * 1024,
            blockPrivate: s.blockPrivateNetworks !== false,
            followRedirects: 5,
            userAgent: s.userAgent,
        });

        const text = res.body.toString('utf8');
        let json = null;
        if (text.trim()) {
            try { json = JSON.parse(text); } catch (_) { /* düz metin */ }
        }
        const resHeaders = {};
        for (const [k, v] of Object.entries(res.headers)) resHeaders[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : String(v);
        return {
            ok: res.status >= 200 && res.status < 300,
            status: res.status,
            statusText: res.statusText,
            headers: resHeaders,
            text,
            json,
            error: null,
        };
    } catch (e) {
        return errorResult(e && e.message ? e.message : String(e));
    }
}

/** setAvatar için bayt indirme (aynı yerel ağ kuralı). */
async function download(url, maxBytes, settings) {
    const s = Object.assign({}, DEFAULTS, settings || {});
    const res = await request(url, {
        timeoutMs: Math.max(1, s.timeoutSeconds) * 1000,
        maxBytes,
        blockPrivate: s.blockPrivateNetworks !== false,
        followRedirects: 5,
        userAgent: s.userAgent,
    });
    if (res.status < 200 || res.status >= 300) throw new Error(`İndirilemedi: HTTP ${res.status} ${res.statusText}`);
    return res.body;
}

module.exports = { botFetch, download, FETCH_DEFAULTS: DEFAULTS };
