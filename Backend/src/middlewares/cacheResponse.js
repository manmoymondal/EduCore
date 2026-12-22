import { responseCache } from "../utils/cache.js";

const DEFAULT_TTL_MS = 30_000;

/**
 * Caches successful JSON responses for GET requests.
 *
 * Must run after authenticate/authorize so that access checks still run for
 * every request and cached entries are scoped to the authenticated user.
 * Mutating requests clear the response cache in app.js before replying.
 */
export const cacheResponse = (ttlMs = DEFAULT_TTL_MS) => (req, res, next) => {
    if (req.method !== "GET") {
        return next();
    }

    const scope = req.user?.id ?? "public";
    const key = `${scope}:${req.originalUrl}`;
    const epoch = responseCache.epoch;
    const cached = responseCache.get(key);

    if (cached !== undefined) {
        res.set("X-Cache", "HIT");
        return res.status(cached.status).json(cached.body);
    }

    const originalJson = res.json.bind(res);

    res.json = (body) => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
            responseCache.set(
                key,
                { status: res.statusCode, body },
                ttlMs,
                epoch
            );
        }

        return originalJson(body);
    };

    return next();
};
