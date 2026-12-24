/**
 * Small in-memory TTL cache used to avoid repeated remote database round-trips.
 *
 * Every cache maintains an epoch that is incremented on clear(). Writers capture
 * the epoch before producing a value and pass it to set(); stale in-flight reads
 * that started before an invalidation will therefore not repopulate the cache.
 */
export class TtlCache {
    constructor({ defaultTtlMs = 30_000, maxEntries = 500 } = {}) {
        this.defaultTtlMs = defaultTtlMs;
        this.maxEntries = maxEntries;
        this.store = new Map();
        this.epoch = 0;
    }

    get(key) {
        const entry = this.store.get(key);
        if (!entry) return undefined;

        if (Date.now() >= entry.expiresAt) {
            this.store.delete(key);
            return undefined;
        }

        return entry.value;
    }

    set(key, value, ttlMs = this.defaultTtlMs, epoch = this.epoch) {
        if (epoch !== this.epoch) return false;

        const now = Date.now();

        // Refresh insertion order so the least recently written entries are
        // evicted first when the cache is at capacity.
        if (this.store.has(key)) {
            this.store.delete(key);
        }
        this.store.set(key, {
            value,
            expiresAt: now + ttlMs
        });

        if (this.store.size > this.maxEntries) {
            for (const [entryKey, entry] of this.store) {
                if (entry.expiresAt <= now) {
                    this.store.delete(entryKey);
                }
            }

            while (this.store.size > this.maxEntries) {
                const oldestKey = this.store.keys().next().value;
                this.store.delete(oldestKey);
            }
        }

        return true;
    }

    delete(key) {
        this.store.delete(key);
    }

    clear() {
        this.store.clear();
        this.epoch += 1;
    }
}

// Cached JSON responses for GET endpoints (keyed by user + URL).
export const responseCache = new TtlCache({
    defaultTtlMs: 30_000,
    maxEntries: 1000
});

// Cached authenticated user records (keyed by user ID).
export const authUserCache = new TtlCache({
    defaultTtlMs: 30_000,
    maxEntries: 1000
});
