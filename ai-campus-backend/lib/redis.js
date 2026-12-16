const { Redis } = require('@upstash/redis');

// Upstash Redis (REST) client used for caching. Credentials come only from env.
// If they are missing, caching is disabled and every lookup is a cache miss —
// the backend keeps working, it just calls the LLM / external APIs directly.
const CACHE_OP_TIMEOUT_MS = 2000; // never let a slow cache hold up a request

let redis = null;

if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
  redis = new Redis({
    url: process.env.UPSTASH_REDIS_REST_URL,
    token: process.env.UPSTASH_REDIS_REST_TOKEN,
    automaticDeserialization: false, // values are stored/returned as JSON strings, callers parse
    retry: { retries: 1 }
  });
} else {
  console.warn('Upstash Redis env vars not set — caching disabled');
}

function withTimeout(promise, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Redis ${label} timed out`)), CACHE_OP_TIMEOUT_MS);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// Returns the stored string, or null on miss. Throws on Redis errors so the
// caller can log them; callers treat errors as a cache miss.
async function getCache(key) {
  if (!redis) return null;
  return withTimeout(redis.get(key), 'get');
}

// Stores a string value with an optional TTL in seconds.
async function setCache(key, value, ttlSeconds) {
  if (!redis) return;
  const opts = ttlSeconds ? { ex: ttlSeconds } : undefined;
  await withTimeout(redis.set(key, value, opts), 'set');
}

async function pingRedis() {
  if (!redis) return false;
  return (await withTimeout(redis.ping(), 'ping')) === 'PONG';
}

module.exports = { redis, getCache, setCache, pingRedis };
