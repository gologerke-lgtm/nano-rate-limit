class TokenBucketLimiter {
  constructor({ capacity = 10, refillPerSec = 2 } = {}) {
    this.capacity = Math.max(1, Number(capacity));
    this.refillPerSec = Math.max(0.1, Number(refillPerSec));
    this.buckets = new Map();
  }

  consume(key = "default", cost = 1) {
    const now = Date.now();
    let entry = this.buckets.get(key);
    if (!entry) {
      entry = { tokens: this.capacity, lastRefill: now };
      this.buckets.set(key, entry);
    }

    const elapsedSec = (now - entry.lastRefill) / 1000;
    entry.tokens = Math.min(this.capacity, entry.tokens + elapsedSec * this.refillPerSec);
    entry.lastRefill = now;

    if (entry.tokens >= cost) {
      entry.tokens -= cost;
      return {
        allowed: true,
        remaining: Math.floor(entry.tokens),
        limit: this.capacity,
        retryAfterSec: 0
      };
    }

    const needed = cost - entry.tokens;
    return {
      allowed: false,
      remaining: 0,
      limit: this.capacity,
      retryAfterSec: Number((needed / this.refillPerSec).toFixed(2))
    };
  }

  reset() {
    this.buckets.clear();
  }
}

class SlidingWindowLimiter {
  constructor({ maxRequests = 10, windowMs = 10000 } = {}) {
    this.maxRequests = Math.max(1, Number(maxRequests));
    this.windowMs = Math.max(100, Number(windowMs));
    this.logs = new Map();
  }

  consume(key = "default") {
    const now = Date.now();
    const cutoff = now - this.windowMs;
    let timestamps = this.logs.get(key) || [];
    timestamps = timestamps.filter((t) => t > cutoff);

    if (timestamps.length < this.maxRequests) {
      timestamps.push(now);
      this.logs.set(key, timestamps);
      return {
        allowed: true,
        remaining: this.maxRequests - timestamps.length,
        limit: this.maxRequests,
        retryAfterSec: 0
      };
    }

    this.logs.set(key, timestamps);
    const oldest = timestamps[0];
    const retryAfterSec = Number(((oldest + this.windowMs - now) / 1000).toFixed(2));
    return {
      allowed: false,
      remaining: 0,
      limit: this.maxRequests,
      retryAfterSec: Math.max(0.01, retryAfterSec)
    };
  }

  reset() {
    this.logs.clear();
  }
}

module.exports = { TokenBucketLimiter, SlidingWindowLimiter };
