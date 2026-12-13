const test = require("node:test");
const assert = require("node:assert/strict");
const { TokenBucketLimiter, SlidingWindowLimiter } = require("../src/limiter");

test("TokenBucketLimiter enforces capacity and refills over time", async () => {
  const tb = new TokenBucketLimiter({ capacity: 3, refillPerSec: 20 });
  assert.equal(tb.consume("u1").allowed, true);
  assert.equal(tb.consume("u1").allowed, true);
  assert.equal(tb.consume("u1").allowed, true);

  const blocked = tb.consume("u1");
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec > 0);

  await new Promise((r) => setTimeout(r, 70));
  assert.equal(tb.consume("u1").allowed, true);
});

test("SlidingWindowLimiter caps requests within windowMs", async () => {
  const sw = new SlidingWindowLimiter({ maxRequests: 2, windowMs: 120 });
  assert.equal(sw.consume("ip1").allowed, true);
  assert.equal(sw.consume("ip1").allowed, true);
  assert.equal(sw.consume("ip1").allowed, false);

  await new Promise((r) => setTimeout(r, 140));
  assert.equal(sw.consume("ip1").allowed, true);
});
