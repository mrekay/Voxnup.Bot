'use strict';
/**
 * Hata türleri. discord.js'teki adlar (DiscordjsError, DiscordjsTypeError...) korunur; bot kodu
 * `err.code` ile ayırabilsin. Desteklenmeyen her API aynı önekle fırlatır:
 *   "Voxnup'ta henüz desteklenmiyor: X"   (code: VOXNUP_UNSUPPORTED)
 */
const UNSUPPORTED_PREFIX = "Voxnup'ta henüz desteklenmiyor: ";
const PREFIX = '@voxnup/bot/discord: ';

class DiscordjsError extends Error {
    constructor(message, code) {
        super(message);
        this.name = 'DiscordjsError';
        this.code = code || 'VOXNUP_COMPAT';
    }
}
class DiscordjsTypeError extends TypeError {
    constructor(message, code) {
        super(message);
        this.name = 'DiscordjsTypeError';
        this.code = code || 'VOXNUP_COMPAT';
    }
}
class DiscordjsRangeError extends RangeError {
    constructor(message, code) {
        super(message);
        this.name = 'DiscordjsRangeError';
        this.code = code || 'VOXNUP_COMPAT';
    }
}

/** Voxnup sunucusunun reddettiği istek (discord.js'teki DiscordAPIError'ın yerine). */
class DiscordAPIError extends Error {
    constructor(message, action, status) {
        super(message);
        this.name = 'DiscordAPIError';
        this.code = 'VOXNUP_SERVER';
        this.action = action || '';
        this.status = status || 400;
        this.method = 'ws';
        this.url = action ? 'voxnup:' + action : '';
    }
}

class VoxnupUnsupportedError extends DiscordjsError {
    constructor(what) {
        super(UNSUPPORTED_PREFIX + what, 'VOXNUP_UNSUPPORTED');
        this.name = 'VoxnupUnsupportedError';
        this.feature = what;
    }
}

const unsupportedError = (what) => new VoxnupUnsupportedError(what);
/** Fırlatır (eşzamanlı API'ler için). */
const unsupported = (what) => { throw new VoxnupUnsupportedError(what); };
/** Reddedilen Promise döner (asenkron API'ler için). */
const rejectUnsupported = (what) => Promise.reject(new VoxnupUnsupportedError(what));
const compatError = (message, code) => new DiscordjsError(PREFIX + message, code);

/** Prototipe, çağrılınca reddedilen Promise dönen "desteklenmiyor" metotları ekler. */
function unsupportedMethods(proto, map, sync) {
    for (const k of Object.keys(map)) {
        Object.defineProperty(proto, k, {
            value: sync ? function () { return unsupported(map[k]); } : function () { return rejectUnsupported(map[k]); },
            configurable: true, writable: true, enumerable: false,
        });
    }
}
/** Prototipe, okununca "desteklenmiyor" fırlatan erişimciler ekler. */
function unsupportedGetters(proto, map) {
    for (const k of Object.keys(map)) {
        Object.defineProperty(proto, k, {
            get() { return unsupported(map[k]); },
            configurable: true, enumerable: false,
        });
    }
}

module.exports = {
    UNSUPPORTED_PREFIX, PREFIX,
    DiscordjsError, DiscordjsTypeError, DiscordjsRangeError, DiscordAPIError, VoxnupUnsupportedError,
    unsupported, unsupportedError, rejectUnsupported, compatError, unsupportedMethods, unsupportedGetters,
};
