const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { TokenBucketLimiter, SlidingWindowLimiter, RateLimitGateway } = require("../src/limiter");

const execFileAsync = promisify(execFile);

test("TokenBucketLimiter enforces burst capacity and refills over time", () => {
  const limiter = new TokenBucketLimiter({ capacity: 2, refillPerSec: 1 });
  assert.equal(limiter.consume("user-1", 1, 1000).allowed, true);
  assert.equal(limiter.consume("user-1", 1, 1000).allowed, true);
  const blocked = limiter.consume("user-1", 1, 1000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterSec, 1);
  assert.equal(limiter.consume("user-1", 1, 2000).allowed, true);
});

test("SlidingWindowLimiter tracks rolling timestamps per client key", () => {
  const limiter = new SlidingWindowLimiter({ limit: 2, windowMs: 1000 });
  assert.equal(limiter.consume("ip-a", 1000).allowed, true);
  assert.equal(limiter.consume("ip-a", 1400).allowed, true);
  assert.equal(limiter.consume("ip-a", 1800).allowed, false);
  assert.equal(limiter.consume("ip-a", 2100).allowed, true);
});

test("RateLimitGateway proxies allowed requests and returns 429 with RateLimit headers when throttled", async () => {
  const upstream = http.createServer((req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
  });
  await new Promise((r) => upstream.listen(0, r));
  const upPort = upstream.address().port;

  const gateway = new RateLimitGateway({
    port: 0,
    target: "http://127.0.0.1:" + upPort,
    limiter: new TokenBucketLimiter({ capacity: 2, refillPerSec: 0.1 })
  });
  const gwAddr = await gateway.start();
  const base = "http://127.0.0.1:" + gwAddr.port;

  const r1 = await fetch(base + "/data", { headers: { "x-api-key": "alpha" } });
  assert.equal(r1.status, 200);
  assert.equal(r1.headers.get("ratelimit-remaining"), "1");

  const r2 = await fetch(base + "/data", { headers: { "x-api-key": "alpha" } });
  assert.equal(r2.status, 200);
  assert.equal(r2.headers.get("ratelimit-remaining"), "0");

  const r3 = await fetch(base + "/data", { headers: { "x-api-key": "alpha" } });
  assert.equal(r3.status, 429);
  assert.ok(Number(r3.headers.get("retry-after")) >= 1);

  const statsRes = await fetch(base + "/_ratelimit/stats");
  const statsData = await statsRes.json();
  assert.equal(statsData.stats.allowed, 2);
  assert.equal(statsData.stats.throttled, 1);

  await gateway.stop();
  upstream.closeAllConnections();
  await new Promise((r) => upstream.close(r));
});

test("CLI --help exits 0 and prints usage", async () => {
  const { stdout } = await execFileAsync(process.execPath, ["bin/cli.js", "--help"], { encoding: "utf8" });
  assert.match(stdout, /Usage: nano-ratelimit/);
});
