const http = require("node:http");
const { URL } = require("node:url");

class TokenBucketLimiter {
  constructor(opts = {}) {
    this.capacity = Math.max(1, Number(opts.capacity ?? 10));
    this.refillPerSec = Math.max(0.001, Number(opts.refillPerSec ?? 2));
    this.buckets = new Map();
  }

  consume(key = "default", tokens = 1, now = Date.now()) {
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = { tokens: this.capacity, lastRefill: now };
      this.buckets.set(key, bucket);
    }

    const elapsedSec = Math.max(0, (now - bucket.lastRefill) / 1000);
    if (elapsedSec > 0) {
      bucket.tokens = Math.min(this.capacity, bucket.tokens + elapsedSec * this.refillPerSec);
      bucket.lastRefill = now;
    }

    if (bucket.tokens >= tokens) {
      bucket.tokens -= tokens;
      const resetSec = Math.ceil((this.capacity - bucket.tokens) / this.refillPerSec);
      return {
        allowed: true,
        limit: this.capacity,
        remaining: Math.floor(bucket.tokens),
        resetSec,
        retryAfterSec: 0
      };
    }

    const deficit = tokens - bucket.tokens;
    const retryAfterSec = Math.max(1, Math.ceil(deficit / this.refillPerSec));
    return {
      allowed: false,
      limit: this.capacity,
      remaining: 0,
      resetSec: retryAfterSec,
      retryAfterSec
    };
  }

  reset(key) {
    if (key) this.buckets.delete(key);
    else this.buckets.clear();
  }
}

class SlidingWindowLimiter {
  constructor(opts = {}) {
    this.limit = Math.max(1, Number(opts.limit ?? 60));
    this.windowMs = Math.max(100, Number(opts.windowMs ?? 60000));
    this.hits = new Map();
  }

  consume(key = "default", now = Date.now()) {
    const cutoff = now - this.windowMs;
    let timestamps = this.hits.get(key) || [];
    timestamps = timestamps.filter((ts) => ts > cutoff);

    if (timestamps.length < this.limit) {
      timestamps.push(now);
      this.hits.set(key, timestamps);
      const oldest = timestamps[0] ?? now;
      const resetSec = Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000));
      return {
        allowed: true,
        limit: this.limit,
        remaining: this.limit - timestamps.length,
        resetSec,
        retryAfterSec: 0
      };
    }

    this.hits.set(key, timestamps);
    const oldest = timestamps[0];
    const retryAfterSec = Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000));
    return {
      allowed: false,
      limit: this.limit,
      remaining: 0,
      resetSec: retryAfterSec,
      retryAfterSec
    };
  }

  reset(key) {
    if (key) this.hits.delete(key);
    else this.hits.clear();
  }
}

class RateLimitGateway {
  constructor(opts = {}) {
    if (!opts.target) throw new Error("target URL is required");
    this.target = new URL(opts.target);
    this.port = Number(opts.port ?? 8100);
    this.limiter = opts.limiter || new TokenBucketLimiter({
      capacity: opts.capacity ?? 10,
      refillPerSec: opts.refillPerSec ?? 2
    });
    this.stats = { total: 0, allowed: 0, throttled: 0 };
    this.server = http.createServer((req, res) => this.#handle(req, res));
  }

  #extractKey(req) {
    const apiKey = req.headers["x-api-key"];
    if (typeof apiKey === "string" && apiKey.trim()) return "key:" + apiKey.trim();
    const forwarded = req.headers["x-forwarded-for"];
    if (typeof forwarded === "string" && forwarded.trim()) {
      return "ip:" + forwarded.split(",")[0].trim();
    }
    return "ip:" + (req.socket.remoteAddress || "unknown");
  }

  #handle(req, res) {
    if (req.url === "/_ratelimit/stats" && req.method === "GET") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ target: this.target.origin, stats: this.stats }));
      return;
    }

    this.stats.total += 1;
    const clientKey = this.#extractKey(req);
    const verdict = this.limiter.consume(clientKey);

    const rateHeaders = {
      "ratelimit-limit": String(verdict.limit),
      "ratelimit-remaining": String(verdict.remaining),
      "ratelimit-reset": String(verdict.resetSec)
    };

    if (!verdict.allowed) {
      this.stats.throttled += 1;
      res.writeHead(429, {
        ...rateHeaders,
        "retry-after": String(verdict.retryAfterSec),
        "content-type": "application/json"
      });
      res.end(JSON.stringify({
        error: "Too Many Requests",
        retryAfterSec: verdict.retryAfterSec
      }));
      return;
    }

    this.stats.allowed += 1;
    const upstreamUrl = new URL(req.url || "/", this.target);
    const proxyReq = http.request({
      hostname: upstreamUrl.hostname,
      port: upstreamUrl.port || 80,
      path: upstreamUrl.pathname + upstreamUrl.search,
      method: req.method,
      headers: { ...req.headers, host: this.target.host }
    }, (proxyRes) => {
      res.writeHead(proxyRes.statusCode || 502, {
        ...proxyRes.headers,
        ...rateHeaders
      });
      proxyRes.pipe(res);
    });

    proxyReq.on("error", (err) => {
      if (!res.headersSent) {
        res.writeHead(502, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "Upstream error", message: err.message }));
      }
    });

    req.pipe(proxyReq);
  }

  start() {
    return new Promise((resolve) => {
      this.server.listen(this.port, () => resolve(this.server.address()));
    });
  }

  stop() {
    return new Promise((resolve) => {
      this.server.closeAllConnections?.();
      this.server.close(() => resolve());
    });
  }
}

module.exports = { TokenBucketLimiter, SlidingWindowLimiter, RateLimitGateway };
