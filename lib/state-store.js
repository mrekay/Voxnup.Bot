'use strict';
/**
 * Bot başına kalıcı hafıza: <stateDir>/<bot>/<dosya>.json (Bot Manager StateStore ile aynı biçim;
 * Bot Manager'ın states/<bot>/ klasörü olduğu gibi kopyalanabilir).
 * Değerler SDK ile JSON metni olarak taşınır. Kirli dosyalar dakikada bir ve kapanışta yazılır;
 * setState(..., true) hemen yazar. Yazma: önce .tmp, sonra yeniden adlandırma.
 */
const fs = require('fs');
const path = require('path');

const SAFE = /[^A-Za-z0-9_-]/g;

function sanitize(name) {
    const s = String(name === undefined || name === null || !String(name).trim() ? 'general' : name).replace(SAFE, '_');
    return s.length > 64 ? s.slice(0, 64) : s;
}

class StateStore {
    /**
     * @param {string} root   stateDir
     * @param {string} botName
     * @param {(level:string, msg:string)=>void} [log]
     * @param {number} [autoSaveMs=60000]
     */
    constructor(root, botName, log, autoSaveMs = 60000) {
        this.dir = path.join(root, sanitize(botName));
        this.log = log || (() => { });
        this.files = new Map();
        this.dirty = new Set();
        fs.mkdirSync(this.dir, { recursive: true });
        for (const f of fs.readdirSync(this.dir)) {
            if (!f.endsWith('.json')) continue;
            const full = path.join(this.dir, f);
            try {
                const obj = JSON.parse(fs.readFileSync(full, 'utf8').replace(/^﻿/, ''));
                if (obj && typeof obj === 'object' && !Array.isArray(obj)) this.files.set(f.slice(0, -5), obj);
            } catch (e) {
                this.log('warn', `[State] Bozuk dosya atlandı: ${full} (${e.message})`);
            }
        }
        this.timer = autoSaveMs > 0 ? setInterval(() => this.save(), autoSaveMs) : null;
        if (this.timer && this.timer.unref) this.timer.unref();
    }

    getJson(file, key) {
        const obj = this.files.get(sanitize(file));
        if (!obj || !Object.prototype.hasOwnProperty.call(obj, key)) return null;
        return JSON.stringify(obj[key]);
    }

    setJson(file, key, json, persist) {
        file = sanitize(file);
        let obj = this.files.get(file);
        if (!obj) { obj = {}; this.files.set(file, obj); }
        if (json === null || json === undefined || json === 'undefined') delete obj[key];
        else obj[key] = JSON.parse(json);
        this.dirty.add(file);
        if (persist) this.saveFile(file);
    }

    keysJson(file) {
        const obj = this.files.get(sanitize(file));
        return JSON.stringify(obj ? Object.keys(obj) : []);
    }

    deleteFile(file) {
        file = sanitize(file);
        this.files.delete(file);
        this.dirty.delete(file);
        try { fs.rmSync(path.join(this.dir, file + '.json'), { force: true }); } catch (_) { /* yok */ }
    }

    save() {
        let n = 0;
        for (const f of Array.from(this.dirty)) if (this.saveFile(f)) n++;
        return n;
    }

    saveFile(file) {
        const obj = this.files.get(file);
        if (!obj) return false;
        this.dirty.delete(file);
        try {
            const full = path.join(this.dir, file + '.json');
            const tmp = full + '.tmp';
            fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
            fs.renameSync(tmp, full);
            return true;
        } catch (e) {
            this.dirty.add(file);
            this.log('error', `[State] '${file}' kaydedilemedi: ${e.message}`);
            return false;
        }
    }

    dispose() {
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
        this.save();
    }
}

module.exports = { StateStore, sanitize };
