import { Redis } from "@upstash/redis";

/**
 * Fixed-window counters shared by every server instance through Upstash Redis.
 * Without the Upstash env vars (local dev) or when Redis is unreachable, counts are kept in memory.
 */
const redis = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL ? Redis.fromEnv() : null;

const memory = new Map<string, { count: number; resetAt: number }>();

function memoryHit(key: string, windowSec: number): number {
  const now = Date.now();
  const entry = memory.get(key);
  if (!entry || entry.resetAt <= now) {
    memory.set(key, { count: 1, resetAt: now + windowSec * 1000 });
    return 1;
  }
  entry.count++;
  return entry.count;
}

/** Counts one use of `key` and returns true when it is over `limit` for the current window. */
export async function overLimit(key: string, limit: number, windowSec: number): Promise<boolean> {
  const windowKey = `rl:${key}:${Math.floor(Date.now() / 1000 / windowSec)}`;
  if (redis) {
    try {
      const count = await redis.incr(windowKey);
      if (count === 1) await redis.expire(windowKey, windowSec);
      return count > limit;
    } catch {
      // Fall through to the in-memory counter.
    }
  }
  return memoryHit(windowKey, windowSec) > limit;
}

/** Small JSON cache in Redis. Returns null when Redis is not configured or the key is missing. */
export async function cacheGet<T>(key: string): Promise<T | null> {
  if (!redis) return null;
  try {
    return await redis.get<T>(key);
  } catch {
    return null;
  }
}

/** Which of `keys` hold a value, in order. All false when Redis is not configured. */
export async function existing(keys: string[]): Promise<boolean[]> {
  if (!redis || keys.length === 0) return keys.map(() => false);
  try {
    const values = await redis.mget<unknown[]>(...keys);
    return values.map((v) => v !== null);
  } catch {
    return keys.map(() => false);
  }
}

/** Writes `value` only if `key` is empty, with no expiry. Returns whatever is stored afterwards. */
export async function storeOnce<T>(key: string, value: T): Promise<T> {
  if (!redis) return value;
  try {
    const written = await redis.set(key, value, { nx: true });
    if (written) return value;
    return (await redis.get<T>(key)) ?? value;
  } catch {
    return value;
  }
}

export async function cacheSet(key: string, value: unknown, ttlSec: number): Promise<void> {
  if (!redis) return;
  try {
    await redis.set(key, value, { ex: ttlSec });
  } catch {}
}

export async function removeKey(key: string): Promise<void> {
  if (!redis) return;
  try {
    await redis.del(key);
  } catch {}
}
