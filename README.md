# nano-rate-limit

Zero-dependency token-bucket and sliding-window rate limiter library and HTTP reverse proxy gateway for Node.js.

## Features
- **Token Bucket & Sliding Window Algorithms**: Choose burst-friendly token buckets or strict rolling time windows.
- **IETF RateLimit Headers**: Emits `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`, and `Retry-After` on `429 Too Many Requests`.
- **Per-Client Keying**: Automatically partitions limits by `x-api-key`, `x-forwarded-for`, or client IP.
- **Live Stats Endpoint**: Monitor total, allowed, and throttled requests at `GET /_ratelimit/stats`.

## Usage
```bash
node bin/cli.js --port 8100 --target http://127.0.0.1:3000 --mode token-bucket --capacity 10 --refill 2
```

## Testing
```bash
npm test
```
