'use strict';
/**
 * Voxnup REST API: bot girişi, çıkışı ve avatar (Bot Manager ApiManager + AvatarUploader).
 *   POST {apiBaseUrl}/api/v1/login?api_key=...      gövde: bot_token (form)
 *   POST {apiBaseUrl}/api/v1/logout?api_key=...     (oturum çereziyle)
 *   POST {apiBaseUrl}/api/v1/setAvatar?api_key=...  çok parçalı: bot_token + avatar
 *   POST {apiBaseUrl}/api/v1/removeAvatar?api_key=... gövde: bot_token
 *   POST {apiBaseUrl}/api/v1/uploadAttachment?api_key=... çok parçalı: bot_token + room_key + files[]
 */
const crypto = require('crypto');
const { request } = require('./http');

class LoginError extends Error {
    constructor(message, status, code) {
        super(message);
        this.name = 'VoxnupLoginError';
        this.status = status || 0;
        this.code = code || 'login_failed';
    }
}

function parseCookies(setCookie) {
    const list = Array.isArray(setCookie) ? setCookie : (setCookie ? [setCookie] : []);
    const jar = new Map();
    for (const line of list) {
        const pair = String(line).split(';')[0];
        const eq = pair.indexOf('=');
        if (eq <= 0) continue;
        const name = pair.slice(0, eq).trim();
        const value = pair.slice(eq + 1).trim();
        if (!value || value === 'deleted') { jar.delete(name); continue; }
        jar.set(name, value);
    }
    return jar;
}

/**
 * @returns {Promise<{ userKey, nickname, cookieHeader }>}
 */
async function login(apiBaseUrl, apiKey, botToken, userAgent) {
    const url = `${apiBaseUrl}/api/v1/login?api_key=${encodeURIComponent(apiKey)}`;
    let res;
    try {
        res = await request(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
            body: 'bot_token=' + encodeURIComponent(botToken),
            timeoutMs: 20000,
            userAgent,
        });
    } catch (e) {
        throw new LoginError('Login isteği gönderilemedi: ' + e.message, 0, 'network');
    }
    if (res.status < 200 || res.status >= 300) {
        throw new LoginError(res.status === 401
            ? '401 Unauthorized: bot token veya API key hatalı ya da bu API key botun sahibine ait değil.'
            : `HTTP ${res.status} ${res.statusText}`, res.status, res.status === 401 ? 'unauthorized' : 'http_' + res.status);
    }
    let json;
    try { json = JSON.parse(res.body.toString('utf8')); } catch (_) {
        throw new LoginError('Sunucu JSON yerine beklenmeyen bir yanıt döndü.', res.status, 'bad_response');
    }
    const you = (json && json.data && json.data.you_are) || {};
    // WS sunucusu yalnız imzalı "<önek>usr_data" çerezini okur (prod: vnuusr_data, beta: vnbusr_data).
    const jar = parseCookies(res.headers['set-cookie']);
    const hasAuthCookie = Array.from(jar.keys()).some((n) => n.endsWith('usr_data'));
    const userKey = you.user_key ? String(you.user_key) : '';
    if (!userKey || !hasAuthCookie) {
        throw new LoginError('Login başarılı ama oturum çerezi ya da bot kullanıcı anahtarı alınamadı.', res.status, 'no_session');
    }
    return {
        userKey,
        nickname: you.nickname ? String(you.nickname) : '',
        cookieHeader: Array.from(jar.entries()).map(([k, v]) => `${k}=${v}`).join('; '),
    };
}

/** Sunucudaki oturum kaydını kapatır. Hata olursa sessizce geçer. */
async function logout(apiBaseUrl, apiKey, cookieHeader, userAgent) {
    try {
        await request(`${apiBaseUrl}/api/v1/logout?api_key=${encodeURIComponent(apiKey)}`, {
            method: 'POST',
            headers: { Cookie: cookieHeader || '', 'Content-Type': 'application/x-www-form-urlencoded' },
            body: '',
            timeoutMs: 5000,
            userAgent,
        });
    } catch (_) { /* önemsiz */ }
}

function multipart(fields, file) {
    const boundary = '----voxnup' + crypto.randomBytes(12).toString('hex');
    const parts = [];
    for (const [name, value] of Object.entries(fields)) {
        parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`, 'utf8'));
    }
    const files = Array.isArray(file) ? file : (file ? [file] : []);
    for (const f of files) {
        // Ad başlıkta tırnak içinde: tırnak ve satır sonu taşıyamaz.
        const filename = String(f.filename).replace(/["\r\n]/g, '_');
        parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${f.name}"; filename="${filename}"\r\n`
            + `Content-Type: ${f.contentType || 'application/octet-stream'}\r\n\r\n`, 'utf8'));
        parts.push(f.data);
        parts.push(Buffer.from('\r\n', 'utf8'));
    }
    parts.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
    return { body: Buffer.concat(parts), contentType: 'multipart/form-data; boundary=' + boundary };
}

/**
 * Avatarı yükler (data null ise kaldırır). Fırlatmaz.
 * @returns {Promise<{ok, photo, code, error, status, retryAfter}>}
 */
async function uploadAvatar(apiBaseUrl, apiKey, botToken, data, userAgent) {
    try {
        const action = data ? 'setAvatar' : 'removeAvatar';
        const form = multipart({ bot_token: botToken }, data ? { name: 'avatar', filename: 'avatar', data } : null);
        const res = await request(`${apiBaseUrl}/api/v1/${action}?api_key=${encodeURIComponent(apiKey)}`, {
            method: 'POST',
            headers: { 'Content-Type': form.contentType, Accept: 'application/json' },
            body: form.body,
            timeoutMs: 30000,
            userAgent,
        });
        let json = null;
        try { json = JSON.parse(res.body.toString('utf8')); } catch (_) { /* JSON değil */ }
        if (res.status >= 200 && res.status < 300) {
            return { ok: true, status: res.status, photo: (json && json.data && json.data.photo) || '', code: '', error: '', retryAfter: 0 };
        }
        const retry = Number(json && json.data && json.data.retry_after) || Number(res.headers['retry-after']) || 0;
        const code = (json && json.devcode) || (res.status === 401 ? 'unauthorized' : 'http_' + res.status);
        return {
            ok: false, status: res.status, photo: '', retryAfter: retry, code: String(code),
            error: (json && json.message) || `HTTP ${res.status} ${res.statusText}`,
        };
    } catch (e) {
        return { ok: false, status: 0, photo: '', retryAfter: 0, code: 'network', error: e.message };
    }
}

/**
 * Sohbet eklerini yükler (sunucu: Messages::UploadForUser — oda erişimi, Dosya Ekle izni, 10 × 50 MB).
 * roomKey oda anahtarı ya da açık bir DM'nin karşı kullanıcı anahtarı. Fırlatmaz.
 * @param {{ name: string, data: Buffer, contentType: string }[]} files
 * @returns {Promise<{ok, files, code, error, status}>} files: msg_send data.files kayıtları
 */
async function uploadAttachments(apiBaseUrl, apiKey, botToken, roomKey, files, userAgent) {
    try {
        const form = multipart({ bot_token: botToken, room_key: roomKey },
            files.map((f) => ({ name: 'files[]', filename: f.name, data: f.data, contentType: f.contentType })));
        const res = await request(`${apiBaseUrl}/api/v1/uploadAttachment?api_key=${encodeURIComponent(apiKey)}`, {
            method: 'POST',
            headers: { 'Content-Type': form.contentType, Accept: 'application/json' },
            body: form.body,
            timeoutMs: 120000,
            userAgent,
        });
        let json = null;
        try { json = JSON.parse(res.body.toString('utf8')); } catch (_) { /* JSON değil */ }
        const list = json && Array.isArray(json.data) ? json.data : null;
        if (res.status >= 200 && res.status < 300 && list) {
            return { ok: true, status: res.status, files: list, code: '', error: '' };
        }
        // PHP returnErrorMessage bazı yollarda 200 ile döner; liste yoksa hata sayılır.
        const code = (json && json.devcode) || (res.status === 401 ? 'unauthorized' : res.status === 413 ? 'too_large' : 'http_' + res.status);
        return {
            ok: false, status: res.status, files: [], code: String(code),
            error: (json && json.message) || (res.status === 413 ? 'Dosya sunucunun sınırını aşıyor.' : `HTTP ${res.status} ${res.statusText}`),
        };
    } catch (e) {
        return { ok: false, status: 0, files: [], code: 'network', error: e.message };
    }
}

/**
 * Bot API v1 ek yüklemesi: POST {apiBaseUrl}/api/v1/attachments?api_key=... (bot_token, room_id, files[]).
 * 201 { ok, data: { items: [{ id, filename, size, content_type, expires_at }] } }. id tek kullanımlık (1 sa).
 * @returns {Promise<{ok, files, code, error, status}>} files: items
 */
async function uploadAttachmentsV1(apiBaseUrl, apiKey, botToken, roomKey, files, userAgent) {
    try {
        const form = multipart({ bot_token: botToken, room_id: roomKey },
            files.map((f) => ({ name: 'files[]', filename: f.name, data: f.data, contentType: f.contentType })));
        const res = await request(`${apiBaseUrl}/api/v1/attachments?api_key=${encodeURIComponent(apiKey)}`, {
            method: 'POST',
            headers: { 'Content-Type': form.contentType, Accept: 'application/json' },
            body: form.body,
            timeoutMs: 120000,
            userAgent,
        });
        let json = null;
        try { json = JSON.parse(res.body.toString('utf8')); } catch (_) { /* JSON değil */ }
        const items = json && json.ok && json.data && Array.isArray(json.data.items) ? json.data.items : null;
        if (res.status >= 200 && res.status < 300 && items) return { ok: true, status: res.status, files: items, code: '', error: '' };
        const err = (json && json.error) || {};
        return {
            ok: false, status: res.status, files: [],
            code: String(err.code || (res.status === 404 ? 'not_supported' : res.status === 413 ? 'too_large' : 'http_' + res.status)),
            error: err.message || (res.status === 413 ? 'Dosya sunucunun sınırını aşıyor.' : `HTTP ${res.status} ${res.statusText}`),
        };
    } catch (e) {
        return { ok: false, status: 0, files: [], code: 'network', error: e.message };
    }
}

module.exports = { login, logout, uploadAvatar, uploadAttachments, uploadAttachmentsV1, multipart, parseCookies, LoginError };
