const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const RateLimitBucket = require("../models/RateLimitBucket");

// Atomic token bucket in MongoDB (replaces the Redis Lua script).
// A single findOneAndUpdate with an aggregation pipeline refills the bucket,
// takes a token if one is available, and records whether it was allowed.
async function takeToken(key, capacity, refillRate, now, requested) {
  const doc = await RateLimitBucket.collection.findOneAndUpdate(
    { _id: key },
    [
      {
        $set: {
          _refilled: {
            $min: [
              capacity,
              {
                $add: [
                  { $ifNull: ["$tokens", capacity] },
                  {
                    $multiply: [
                      { $max: [0, { $subtract: [now, { $ifNull: ["$lastRefill", now] }] }] },
                      refillRate
                    ]
                  }
                ]
              }
            ]
          }
        }
      },
      {
        $set: {
          allowed: { $gte: ["$_refilled", requested] },
          tokens: {
            $cond: [
              { $gte: ["$_refilled", requested] },
              { $subtract: ["$_refilled", requested] },
              "$_refilled"
            ]
          },
          lastRefill: now,
          expiresAt: new Date(now * 1000 + 3600 * 1000)
        }
      },
      { $unset: "_refilled" }
    ],
    { upsert: true, returnDocument: "after" }
  );

  return [doc.allowed ? 1 : 0, doc.tokens];
}

// prefix keeps each limiter's bucket keys separate, so e.g. the strict "auth"
// limiter and the generous "general" limiter never share or steal tokens
function getClientKey(req, prefix) {
  const authHeader = req.headers["authorization"];
  if (authHeader && authHeader.startsWith("Bearer ")) {
    try {
      const token = authHeader.split(" ")[1];
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      return `ratelimit:${prefix}:user:${decoded.userId}`;
    } catch (err) {
      // invalid/expired token — fall through to IP
    }
  }
  return `ratelimit:${prefix}:ip:${req.ip}`;
}

// Factory — call this once per limiter you want (e.g. one strict for auth,
// one generous for everything else), each with its own capacity/refill.
function createRateLimiter({ capacity, refillPerMinute, prefix }) {
  const refillRate = refillPerMinute / 60; // tokens per second

  return async function rateLimiter(req, res, next) {
    const key = getClientKey(req, prefix);
    const now = Date.now() / 1000;

    // MongoDB temporarily unavailable (e.g. reconnecting) — fail open quietly
    if (mongoose.connection.readyState !== 1) {
      console.warn("Rate limiter skipped: MongoDB not connected");
      return next();
    }

    try {
      const result = await takeToken(
        key,
        capacity,
        refillRate,
        now,
        1 // tokens requested per request
      );

      const [allowed, tokensLeft] = result;

      res.setHeader("X-RateLimit-Remaining", Math.floor(tokensLeft));

      if (allowed === 1) {
        next();
      } else {
        res.status(429).json({ error: "Too many requests. Please slow down." });
      }
    } catch (err) {
      console.error("Rate limiter error:", err.message);
      next(); // fail open — don't block traffic if MongoDB is down
    }
  };
}

module.exports = { createRateLimiter };