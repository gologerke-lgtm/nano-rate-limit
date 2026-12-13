# nano-rate-limit

Zero-dependency Node.js **Token-Bucket & Sliding-Window Rate Limiter, Reverse-Proxy Guard & Live Traffic Simulator**.

## Quick Start

```bash
# Start live traffic simulator & rate-limit guard on http://localhost:5100
node src/cli.js --port 5100 --capacity 10 --refill 2

# Guard an upstream API service
node src/cli.js --port 5100 --upstream http://localhost:4900
```

## Run Tests

```bash
npm test
```
