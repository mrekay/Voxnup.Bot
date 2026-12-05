'use strict';
/**
 * Günlük: SDK'nın ve host'un yazdıkları. Seviyeler: trace < info(=log) < warn < error.
 * logger seçeneği:
 *   - verilmezse: konsola "[saat] [bot] mesaj"
 *   - fonksiyon: (level, message, botName) => void
 *   - nesne: console/pino benzeri ({ trace|debug, info, log, warn, error })
 *   - false: sessiz
 * logLevel: 'trace' | 'info' | 'warn' | 'error' | 'silent' (varsayılan VOXNUP_LOG_LEVEL ya da 'info').
 */
const ORDER = { trace: 0, debug: 0, log: 1, info: 1, success: 1, warn: 2, error: 3, silent: 9 };

function createLogger(logger, logLevel, getName) {
    const min = ORDER[String(logLevel || process.env.VOXNUP_LOG_LEVEL || 'info').toLowerCase()];
    const threshold = min === undefined ? 1 : min;
    const norm = (level) => (level === 'success' ? 'info' : level === 'log' ? 'info' : level === 'debug' ? 'trace' : level);

    return function log(level, message) {
        const lv = norm(level);
        if ((ORDER[lv] === undefined ? 1 : ORDER[lv]) < threshold) return;
        if (logger === false) return;
        const text = String(message);
        if (typeof logger === 'function') { logger(lv, text, getName()); return; }
        if (logger && typeof logger === 'object') {
            const fn = (lv === 'trace' && (logger.trace || logger.debug)) || logger[lv] || logger.log || logger.info;
            if (typeof fn === 'function') fn.call(logger, `[${getName()}] ${text}`);
            return;
        }
        const t = new Date();
        const stamp = [t.getHours(), t.getMinutes(), t.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
        const line = `[${stamp}] [${getName()}] ${lv === 'info' ? '' : lv.toUpperCase() + ': '}${text}`;
        if (lv === 'error') console.error(line);
        else if (lv === 'warn') console.warn(line);
        else console.log(line);
    };
}

module.exports = { createLogger };
