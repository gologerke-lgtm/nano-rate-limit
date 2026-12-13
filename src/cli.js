#!/usr/bin/env node
const http = require("node:http");
const { TokenBucketLimiter, SlidingWindowLimiter } = require("./limiter");

const args = process.argv.slice(2);
let port = Number(process.env.PORT || 5100);
let capacity = 10;
let refillPerSec = 2;
let upstream = "";

for (let i = 0; i < args.length; i++) {
  if (args[i] === "--port" || a === "-p") port = Number(args[++i]);
  else if (args[i] === "--capacity" || args[i] === "-c") capacity = Number(args[++i]);
  else if (args[i] === "--refill" || args[i] === "-r") refillPerSec = Number(args[++i]);
  else if (args[i] === "--upstream" || args[i] === "-u") upstream = args[++i];
}

let mode = "token-bucket";
let tokenLimiter = new TokenBucketLimiter({ capacity, refillPerSec });
let windowLimiter = new SlidingWindowLimiter({ maxRequests: capacity, windowMs: 10000 });
const stats = { total: 0, allowed: 0, blocked: 0, clients: {} };

const UI_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>NanoRateLimit — API Guard & Traffic Simulator</title>
  <style>
    :root { --bg: #0f172a; --card: #1e293b; --accent: #f43f5e; --ok: #10b981; --warn: #f59e0b; --text: #f8fafc; --muted: #94a3b8; }
    * { box-sizing: border-box; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    body { margin: 0; background: var(--bg); color: var(--text); padding: 20px; max-width: 960px; margin-inline: auto; }
    header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 18px; }
    h1 { margin: 0; font-size: 1.25rem; color: var(--accent); }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; margin-bottom: 16px; }
    .card { background: var(--card); border: 1px solid #334155; border-radius: 12px; padding: 14px; margin-bottom: 14px; }
    .label { font-size: 0.7rem; color: var(--muted); text-transform: uppercase; margin-bottom: 6px; }
    .val { font-size: 1.3rem; font-weight: 700; color: var(--ok); }
    .row { display: flex; gap: 8px; flex-wrap: wrap; }
    input, select, button { padding: 9px 12px; border-radius: 8px; border: 1px solid #334155; background: #020617; color: var(--text); font-size: 0.85rem; }
    button { background: var(--accent); color: #fff1f2; font-weight: 700; border: none; cursor: pointer; }
    button.sec { background: #334155; color: var(--text); }
    pre { margin: 8px 0 0; background: #020617; padding: 12px; border-radius: 8px; overflow-x: auto; font-size: 0.8rem; color: #e2e8f0; }
  </style>
</head>
<body>
  <header>
    <h1>NanoRateLimit</h1>
    <span style="font-size:0.8rem;color:var(--muted);">Protected Endpoint: GET /protected</span>
  </header>

  <div class="grid">
    <div class="card"><div class="label">Total Requests</div><div class="val" id="totVal" style="color:var(--text);">0</div></div>
    <div class="card"><div class="label">Allowed (200 OK)</div><div class="val" id="okVal">0</div></div>
    <div class="card"><div class="label">Blocked (429)</div><div class="val" id="blkVal" style="color:var(--accent);">0</div></div>
    <div class="card"><div class="label">Algorithm</div><div class="val" id="modeVal" style="font-size:0.95rem;color:var(--warn);">token-bucket</div></div>
  </div>

  <div class="card">
    <div class="label">Burst Traffic Simulator & Algorithm Switcher</div>
    <div class="row">
      <input id="clientKey" value="client-nairobi-1" placeholder="Client API Key / IP" />
      <button onclick="fireBurst(1)">Send 1 Req</button>
      <button onclick="fireBurst(15)">Fire Burst (15 Reqs)</button>
      <button class="sec" onclick="toggleAlgo()">Switch Algorithm</button>
      <button class="sec" onclick="resetAll()">Reset</button>
    </div>
    <pre id="outBox">Click "Fire Burst (15 Reqs)" to test 429 rate-limit enforcement...</pre>
  </div>

  <script>
    async function refresh() {
      const s = await fetch("/_stats").then(r => r.json());
      document.getElementById("totVal").textContent = s.total;
      document.getElementById("okVal").textContent = s.allowed;
      document.getElementById("blkVal").textContent = s.blocked;
      document.getElementById("modeVal").textContent = s.mode;
    }

    async function fireBurst(n) {
      const key = document.getElementById("clientKey").value.trim() || "guest";
      const calls = Array.from({ length: n }, () =>
        fetch("/protected", { headers: { "X-Api-Key": key } }).then(async r => ({
          status: r.status,
          remaining: r.headers.get("X-RateLimit-Remaining"),
          retryAfter: r.headers.get("Retry-After")
        }))
      );
      const results = await Promise.all(calls);
      const ok = results.filter(x => x.status === 200).length;
      const blocked = results.filter(x => x.status === 429).length;
      document.getElementById("outBox").textContent = JSON.stringify({ burstSize: n, ok200: ok, blocked429: blocked, sample: results.slice(0, 5) }, null, 2);
      refresh();
    }

    async function toggleAlgo() {
      await fetch("/_toggle", { method: "POST" });
      refresh();
    }

    async function resetAll() {
      await fetch("/_reset", { method: "POST" });
      document.getElementById("outBox").textContent = "Buckets and counters cleared.";
      refresh();
    }

    refresh();
  </script>
</body>
</html>`;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);

  if (req.method === "GET" && url.pathname === "/") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(UI_HTML);
  }

  if (req.method === "GET" && url.pathname === "/_stats") {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ mode, ...stats }));
  }

  if (req.method === "POST" && url.pathname === "/_toggle") {
    mode = mode === "token-bucket" ? "sliding-window" : "token-bucket";
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ mode }));
  }

  if (req.method === "POST" && url.pathname === "/_reset") {
    tokenLimiter.reset();
    windowLimiter.reset();
    stats.total = 0;
    stats.allowed = 0;
    stats.blocked = 0;
    stats.clients = {};
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ ok: true }));
  }

  const clientKey = req.headers["x-api-key"] || req.socket.remoteAddress || "anonymous";
  const verdict = mode === "token-bucket" ? tokenLimiter.consume(clientKey) : windowLimiter.consume(clientKey);

  stats.total++;
  if (!stats.clients[clientKey]) stats.clients[clientKey] = { allowed: 0, blocked: 0 };

  res.setHeader("X-RateLimit-Limit", String(verdict.limit));
  res.setHeader("X-RateLimit-Remaining", String(verdict.remaining));

  if (!verdict.allowed) {
    stats.blocked++;
    stats.clients[clientKey].blocked++;
    res.setHeader("Retry-After", String(verdict.retryAfterSec));
    res.writeHead(429, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ error: "Too Many Requests", retryAfterSec: verdict.retryAfterSec }));
  }

  stats.allowed++;
  stats.clients[clientKey].allowed++;

  if (upstream) {
    try {
      const target = new URL(url.pathname + url.search, upstream);
      const fwd = await fetch(target, { method: req.method });
      const text = await fwd.text();
      res.writeHead(fwd.status, { "Content-Type": fwd.headers.get("content-type") || "application/json" });
      return res.end(text);
    } catch (err) {
      res.writeHead(502, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ error: "Bad Gateway: " + err.message }));
    }
  }

  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ ok: true, clientKey, mode, remaining: verdict.remaining }));
});

server.listen(port, () => console.log(`NanoRateLimit running on http://localhost:${port}`));
