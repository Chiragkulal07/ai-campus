const mongoose = require('mongoose');

// Token bucket state per client key (replaces the Redis hash used by the rate limiter).
const rateLimitBucketSchema = new mongoose.Schema({
  _id: { type: String }, // the limiter key, e.g. ratelimit:general:ip:1.2.3.4
  tokens: { type: Number },
  lastRefill: { type: Number },
  allowed: { type: Boolean },
  expiresAt: { type: Date }
}, { versionKey: false });

rateLimitBucketSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('RateLimitBucket', rateLimitBucketSchema);
