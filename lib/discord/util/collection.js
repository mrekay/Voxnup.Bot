'use strict';
/** @discordjs/collection karşılığı: Map + dizi benzeri yardımcılar. */
class Collection extends Map {
    static get [Symbol.species]() { return Collection; }

    ensure(key, fn) { if (this.has(key)) return this.get(key); const v = fn(key, this); this.set(key, v); return v; }
    hasAll(...keys) { return keys.every((k) => this.has(k)); }
    hasAny(...keys) { return keys.some((k) => this.has(k)); }
    first(n) {
        if (n === undefined) return this.values().next().value;
        const vals = Array.from(this.values());
        return n < 0 ? vals.slice(n) : vals.slice(0, n);
    }
    firstKey(n) {
        if (n === undefined) return this.keys().next().value;
        const keys = Array.from(this.keys());
        return n < 0 ? keys.slice(n) : keys.slice(0, n);
    }
    last(n) {
        const vals = Array.from(this.values());
        if (n === undefined) return vals[vals.length - 1];
        if (n < 0) return this.first(-n);
        return n ? vals.slice(-n) : [];
    }
    lastKey(n) {
        const keys = Array.from(this.keys());
        if (n === undefined) return keys[keys.length - 1];
        if (n < 0) return this.firstKey(-n);
        return n ? keys.slice(-n) : [];
    }
    at(i) { const vals = Array.from(this.values()); return vals[Math.trunc(i) < 0 ? vals.length + Math.trunc(i) : Math.trunc(i)]; }
    keyAt(i) { const keys = Array.from(this.keys()); return keys[Math.trunc(i) < 0 ? keys.length + Math.trunc(i) : Math.trunc(i)]; }
    random(n) {
        const vals = Array.from(this.values());
        if (n === undefined) return vals[Math.floor(Math.random() * vals.length)];
        const out = [];
        const pool = vals.slice();
        while (out.length < n && pool.length) out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
        return out;
    }
    randomKey(n) {
        const keys = Array.from(this.keys());
        if (n === undefined) return keys[Math.floor(Math.random() * keys.length)];
        const out = [];
        const pool = keys.slice();
        while (out.length < n && pool.length) out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
        return out;
    }
    reverse() {
        const entries = Array.from(this.entries()).reverse();
        this.clear();
        for (const [k, v] of entries) this.set(k, v);
        return this;
    }
    find(fn, thisArg) { if (thisArg !== undefined) fn = fn.bind(thisArg); for (const [k, v] of this) if (fn(v, k, this)) return v; return undefined; }
    findKey(fn, thisArg) { if (thisArg !== undefined) fn = fn.bind(thisArg); for (const [k, v] of this) if (fn(v, k, this)) return k; return undefined; }
    findLast(fn, thisArg) { if (thisArg !== undefined) fn = fn.bind(thisArg); const e = Array.from(this.entries()); for (let i = e.length - 1; i >= 0; i--) if (fn(e[i][1], e[i][0], this)) return e[i][1]; return undefined; }
    findLastKey(fn, thisArg) { if (thisArg !== undefined) fn = fn.bind(thisArg); const e = Array.from(this.entries()); for (let i = e.length - 1; i >= 0; i--) if (fn(e[i][1], e[i][0], this)) return e[i][0]; return undefined; }
    sweep(fn, thisArg) { if (thisArg !== undefined) fn = fn.bind(thisArg); let n = 0; for (const [k, v] of this) if (fn(v, k, this)) { this.delete(k); n++; } return n; }
    filter(fn, thisArg) { if (thisArg !== undefined) fn = fn.bind(thisArg); const out = new this.constructor[Symbol.species](); for (const [k, v] of this) if (fn(v, k, this)) out.set(k, v); return out; }
    partition(fn, thisArg) {
        if (thisArg !== undefined) fn = fn.bind(thisArg);
        const a = new this.constructor[Symbol.species](); const b = new this.constructor[Symbol.species]();
        for (const [k, v] of this) (fn(v, k, this) ? a : b).set(k, v);
        return [a, b];
    }
    flatMap(fn, thisArg) { const colls = this.map(fn, thisArg); return new this.constructor[Symbol.species]().concat(...colls); }
    map(fn, thisArg) { if (thisArg !== undefined) fn = fn.bind(thisArg); const out = []; for (const [k, v] of this) out.push(fn(v, k, this)); return out; }
    mapValues(fn, thisArg) { if (thisArg !== undefined) fn = fn.bind(thisArg); const out = new this.constructor[Symbol.species](); for (const [k, v] of this) out.set(k, fn(v, k, this)); return out; }
    some(fn, thisArg) { if (thisArg !== undefined) fn = fn.bind(thisArg); for (const [k, v] of this) if (fn(v, k, this)) return true; return false; }
    every(fn, thisArg) { if (thisArg !== undefined) fn = fn.bind(thisArg); for (const [k, v] of this) if (!fn(v, k, this)) return false; return true; }
    reduce(fn, initial) {
        let acc = initial; let first = arguments.length < 2;
        for (const [k, v] of this) {
            if (first) { acc = v; first = false; continue; }
            acc = fn(acc, v, k, this);
        }
        if (first) throw new TypeError('Reduce of empty collection with no initial value');
        return acc;
    }
    reduceRight(fn, initial) {
        const e = Array.from(this.entries());
        let acc = initial; let first = arguments.length < 2;
        for (let i = e.length - 1; i >= 0; i--) {
            if (first) { acc = e[i][1]; first = false; continue; }
            acc = fn(acc, e[i][1], e[i][0], this);
        }
        if (first) throw new TypeError('Reduce of empty collection with no initial value');
        return acc;
    }
    each(fn, thisArg) { this.forEach(fn, thisArg); return this; }
    tap(fn, thisArg) { fn.call(thisArg, this); return this; }
    clone() { return new this.constructor[Symbol.species](this); }
    concat(...colls) { const out = this.clone(); for (const c of colls) for (const [k, v] of c) out.set(k, v); return out; }
    equals(other) {
        if (!other) return false;
        if (this === other) return true;
        if (this.size !== other.size) return false;
        for (const [k, v] of this) if (!other.has(k) || v !== other.get(k)) return false;
        return true;
    }
    sort(compare = Collection.defaultSort) {
        const entries = Array.from(this.entries());
        entries.sort((a, b) => compare(a[1], b[1], a[0], b[0]));
        this.clear();
        for (const [k, v] of entries) this.set(k, v);
        return this;
    }
    toSorted(compare = Collection.defaultSort) { return this.clone().sort(compare); }
    toReversed() { return this.clone().reverse(); }
    intersection(other) { const out = new this.constructor[Symbol.species](); for (const [k, v] of this) if (other.has(k)) out.set(k, v); return out; }
    difference(other) { const out = new this.constructor[Symbol.species](); for (const [k, v] of this) if (!other.has(k)) out.set(k, v); return out; }
    union(other) { return this.concat(other); }
    toJSON() { return Array.from(this.values()); }

    static defaultSort(a, b) { return Number(a > b) || Number(a === b) - 1; }
    static combineEntries(entries, combine) {
        const out = new Collection();
        for (const [k, v] of entries) out.set(k, out.has(k) ? combine(out.get(k), v, k) : v);
        return out;
    }
}

module.exports = { Collection };
