#!/usr/bin/env node
const { parseArgs } = require("node:util");
const { TokenBucketLimiter, SlidingWindowLimiter, RateLimitGateway } = require("../src/limiter");

const { values } = parseArgs({
  options: {
    port: { type: "string", short: "p", default: "8100" },
    target: { type: "string", short: "t" },
    mode: { type: "string", short: "m", default: "token-bucket" },
    capacity: { type: "string", short: "c", default: "10" },
    refill: { type: "string", short: "r", default: "2" },
    limit: { type: "string", short: "l", default: "60" },
    window: { type: "string", short: "w", default: "60000" },
    help: { type: "boolean", short: "h", default: false }
  }
});

if (values.help || !values.target) {
  console.log(`Usage: nano-ratelimit --target <url> [options]

Options:
  -p, --port <number>          Gateway listen port (default: 8100)
  -t, --target <url>           Upstream target URL (required)
  -m, --mode <type>            token-bucket | sliding-window (default: token-bucket)
  -c, --capacity <tokens>      Token bucket burst capacity (default: 10)
  -r, --refill <tokens/sec>    Token bucket refill rate per second (default: 2)
  -l, --limit <requests>       Sliding window max requests (default: 60)
  -w, --window <ms>            Sliding window duration in ms (default: 60000)
  -h, --help                   Show this help message
`);
  process.exit(values.help ? 0 : 1);
}

const limiter = values.mode === "sliding-window"
  ? new SlidingWindowLimiter({ limit: Number(values.limit), windowMs: Number(values.window) })
  : new TokenBucketLimiter({ capacity: Number(values.capacity), refillPerSec: Number(values.refill) });

const gateway = new RateLimitGateway({
  port: Number(values.port),
  target: values.target,
  limiter
});

gateway.start().then((addr) => {
  console.log("nano-rate-limit listening on http://127.0.0.1:" + addr.port + " -> " + gateway.target.origin);
});

process.on("SIGINT", async () => {
  await gateway.stop();
  process.exit(0);
});
