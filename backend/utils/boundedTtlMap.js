'use strict';

/**
 * Bounded, TTL-aware Map for temporary in-memory caches and ephemeral sessions.
 * Uses unref()'d sweep timers so cleanup never prevents Node.js or Jest from exiting.
 * Never use for persistent business records (orders, shipments, payments).
 */
class BoundedTtlMap {
  constructor(options = {}) {
    this.maxEntries = Number.isFinite(options.maxEntries) && options.maxEntries > 0
      ? Math.floor(options.maxEntries)
      : 500;
    this.defaultTtlMs = Number.isFinite(options.ttlMs) && options.ttlMs > 0
      ? Math.floor(options.ttlMs)
      : 30 * 60 * 1000; // 30 minutes default
    this.sweepIntervalMs = Number.isFinite(options.sweepIntervalMs) && options.sweepIntervalMs > 0
      ? Math.floor(options.sweepIntervalMs)
      : 5 * 60 * 1000;
    this.evictActiveOnFull = options.evictActiveOnFull !== false;
    this.store = new Map();
    this.stats = {
      sets: 0,
      hits: 0,
      misses: 0,
      expirations: 0,
      evictions: 0
    };

    if (this.sweepIntervalMs > 0) {
      this._timer = setInterval(() => this.sweepExpired(), this.sweepIntervalMs);
      if (typeof this._timer.unref === 'function') {
        this._timer.unref();
      }
    }
  }

  get size() {
    return this.store.size;
  }

  has(key) {
    const entry = this.store.get(key);
    if (!entry) return false;
    if (entry.expiresAt !== null && Date.now() > entry.expiresAt) {
      this.store.delete(key);
      this.stats.expirations++;
      return false;
    }
    return true;
  }

  get(key) {
    const entry = this.store.get(key);
    if (!entry) {
      this.stats.misses++;
      return undefined;
    }
    if (entry.expiresAt !== null && Date.now() > entry.expiresAt) {
      this.store.delete(key);
      this.stats.expirations++;
      this.stats.misses++;
      return undefined;
    }
    // Refresh LRU order on read
    this.store.delete(key);
    this.store.set(key, entry);
    this.stats.hits++;
    return entry.value;
  }

  set(key, value, customExpiresAt = null) {
    this.stats.sets++;
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      this.sweepExpired();
      if (this.store.size >= this.maxEntries && this.evictActiveOnFull) {
        const oldestKey = this.store.keys().next().value;
        if (oldestKey !== undefined) {
          this.store.delete(oldestKey);
          this.stats.evictions++;
        }
      }
    }

    const expiresAt = typeof customExpiresAt === 'number'
      ? customExpiresAt
      : (this.defaultTtlMs > 0 ? Date.now() + this.defaultTtlMs : null);
    this.store.set(key, { value, expiresAt });
    return this;
  }

  delete(key) {
    return this.store.delete(key);
  }

  clear() {
    this.store.clear();
  }

  sweepExpired(now = Date.now()) {
    let removed = 0;
    for (const [k, entry] of this.store.entries()) {
      if (entry.expiresAt !== null && now > entry.expiresAt) {
        this.store.delete(k);
        this.stats.expirations++;
        removed++;
      }
    }
    return removed;
  }

  getStats() {
    return {
      size: this.store.size,
      maxEntries: this.maxEntries,
      defaultTtlMs: this.defaultTtlMs,
      ...this.stats
    };
  }

  destroy() {
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
    this.store.clear();
  }
}

module.exports = { BoundedTtlMap };
