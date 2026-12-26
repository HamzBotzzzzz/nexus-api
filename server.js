'use strict';
try { process.loadEnvFile(); } catch { /* panel/systemd may inject env instead */ }
/**
 * Nexus API — gateway / worker bundle.
 * ROLE=gateway (default): serves UI + endpoints locally; when in-flight
 *   requests exceed ROLL_THRESHOLD (or CPU load is high) excess requests
 *   are proxied round-robin (weighted) to WORKERS.
 * ROLE=worker: serves endpoints only, never proxies.
 * No API key, no daily limit. Generous per-IP anti-spam burst limit only.
 */
const express = require('express');
const cors = require('cors');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = parseInt(process.env.PORT || '3000', 10);
const ROLE = (process.env.ROLE || 'gateway').toLowerCase();
const NODE_NAME = process.env.NODE_NAME || os.hostname();
const ROLL_THRESHOLD = parseInt(process.env.ROLL_THRESHOLD || '25', 10);
const RATE_LIMIT_PER_MIN = parseInt(process.env.RATE_LIMIT_PER_MIN || '300', 10);
const WORKER_TIMEOUT_MS = parseInt(process.env.WORKER_TIMEOUT_MS || '30000', 10);
const STARTED_AT = Date.now();

// globals expected by the original /api/status route
global.totalreq = 0;
global.creator = 'Nexus API';
global.fetchJson = async (url, options = {}) => {
  const r = await fetch(url, { ...options, headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36', ...(options.headers || {}) } });
  return r.json();
};
global.runtime = (s) => {
  s = Math.floor(s);
  const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
  return `${d}d ${h}h ${m}m ${x}s`;
};

const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'manifest.json'), 'utf8'));
const ALLOWED_PATHS = new Set(manifest.endpoints.map((e) => e.path));

// WORKERS="https://worker1.example,https://worker2.example@2" (@weight optional)
const workers = (process.env.WORKERS || '')
  .split(',').map((s) => s.trim()).filter(Boolean)
  .map((entry) => {
    const m = entry.match(/^(https?:\/\/.+?)(?:@(\d+(?:\.\d+)?))?$/);
    return m ? { url: m[1].replace(/\/$/, ''), weight: parseFloat(m[2] || '1'), inFlight: 0, lastOkAt: 0, lastFailAt: 0 } : null;
  }).filter(Boolean);

const app = express();
app.enable('trust proxy');
app.set('json spaces', 2);
app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false }));

// ---- request log ring buffer (no IPs stored) ----
const logs = [];
function pushLog(entry) {
  logs.push(entry);
  if (logs.length > 200) logs.splice(0, logs.length - 200);
}

// ---- anti-spam: generous per-IP burst limit ----
const hits = new Map();
function rateLimit(req, res, next) {
  const now = Date.now();
  const key = req.ip || 'unknown';
  const arr = (hits.get(key) || []).filter((t) => now - t < 60000);
  arr.push(now);
  hits.set(key, arr);
  if (arr.length > RATE_LIMIT_PER_MIN) {
    return res.status(429).json({ status: false, creator: 'Nexus API', message: 'Terlalu banyak request, santai dulu sebentar ya.' });
  }
  next();
}
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (!v.length || now - v[v.length - 1] > 60000) hits.delete(k); }, 60000).unref();

// ---- creator wrapper + node header + logging ----
let inFlight = 0;
app.use((req, res, next) => {
  global.totalreq++;
  const start = Date.now();
  res.setHeader('X-Nexus-Node', NODE_NAME);
  const origJson = res.json.bind(res);
  res.json = (data) => {
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      data = { status: data.status !== undefined ? data.status : res.statusCode < 400, creator: 'Nexus API', ...data };
      data.creator = 'Nexus API';
    }
    return origJson(data);
  };
  res.on('finish', () => {
    if (!req.path.startsWith('/api/logs')) {
      pushLog({ method: req.method, path: req.path, status: res.statusCode, ms: Date.now() - start, at: new Date().toISOString(), node: res.getHeader('X-Nexus-Node') || NODE_NAME });
    }
  });
  next();
});

// ---- meta endpoints ----
app.get('/health', (req, res) => res.json({
  status: true, service: 'Nexus API', role: ROLE, node: NODE_NAME,
  uptime: Math.floor((Date.now() - STARTED_AT) / 1000),
  startedAt: new Date(STARTED_AT).toISOString(),
  endpoints: manifest.endpoints.length, inFlight,
  workers: workers.map((w) => ({ url: w.url, weight: w.weight, state: workerState(w), inFlight: w.inFlight, lastOkAt: w.lastOkAt ? new Date(w.lastOkAt).toISOString() : null })),
}));
app.get('/api/endpoints', (req, res) => res.json({ status: true, total: manifest.endpoints.length, endpoints: manifest.endpoints }));
app.get('/api/logs', (req, res) => res.json({ status: true, total: logs.length, logs: logs.slice(-50).reverse() }));

// ---- gateway rolling (hibernate-friendly) ----
// No periodic health checks: pinging workers would keep hibernating VMs
// awake and billing. A worker's health is proven passively by real user
// requests. Prefer workers already awake; wake the next one only when the
// awake ones are saturated, so idle workers can hibernate.
const AWAKE_TTL_MS = parseInt(process.env.AWAKE_TTL_MS || '900000', 10); // 15 min
const WAKE_TIMEOUT_MS = parseInt(process.env.WAKE_TIMEOUT_MS || '120000', 10);
const WORKER_CAPACITY = parseInt(process.env.WORKER_CAPACITY || '10', 10); // concurrent per weight

function workerState(w) {
  const now = Date.now();
  if (w.lastFailAt > w.lastOkAt && now - w.lastFailAt < 120000) return 'down';
  if (w.lastOkAt && now - w.lastOkAt < AWAKE_TTL_MS) return 'awake';
  return 'sleeping';
}
function orderedWorkers() {
  const awake = workers.filter((w) => workerState(w) === 'awake')
    .sort((a, b) => (a.inFlight / (a.weight * WORKER_CAPACITY)) - (b.inFlight / (b.weight * WORKER_CAPACITY)));
  const sleeping = workers.filter((w) => workerState(w) === 'sleeping');
  const down = workers.filter((w) => workerState(w) === 'down');
  const withRoom = awake.filter((w) => w.inFlight < w.weight * WORKER_CAPACITY);
  // awake with room first; wake one sleeper only if awake ones are full;
  // remaining workers are fallbacks if the chosen one fails.
  return [...withRoom, ...sleeping, ...awake.filter((w) => !withRoom.includes(w)), ...down];
}

function isEndpointPath(p) {
  const bare = p.startsWith('/api/') && !['/api/status', '/api/logs', '/api/endpoints'].includes(p) ? p.slice(4) : p;
  return ALLOWED_PATHS.has(bare) || ALLOWED_PATHS.has(p);
}

app.use(rateLimit, async (req, res, next) => {
  if (!isEndpointPath(req.path)) return next();
  inFlight++;
  res.on('finish', () => { inFlight = Math.max(0, inFlight - 1); });
  if (ROLE !== 'gateway' || !workers.length) return next();
  const loadPerCpu = os.loadavg()[0] / Math.max(1, os.cpus().length);
  const overloaded = (inFlight - 1) >= ROLL_THRESHOLD || loadPerCpu > 0.9;
  if (!overloaded) return next();
  const isLirik = req.path.endsWith('/tools/lirik');
  const isNexusAI = req.path.endsWith('/ai/nexusai');
  const baseTimeout = isLirik ? 330000 : isNexusAI ? 180000 : WORKER_TIMEOUT_MS;
  for (const worker of orderedWorkers()) {
    const waking = workerState(worker) !== 'awake';
    worker.inFlight++;
    try {
      const upstream = await fetch(worker.url + req.originalUrl, {
        method: req.method,
        headers: { accept: '*/*', 'x-nexus-gateway': NODE_NAME },
        signal: AbortSignal.timeout(baseTimeout + (waking ? WAKE_TIMEOUT_MS : 0)),
      });
      const body = Buffer.from(await upstream.arrayBuffer());
      worker.lastOkAt = Date.now();
      res.setHeader('X-Nexus-Node', new URL(worker.url).host);
      res.status(upstream.status);
      const ct = upstream.headers.get('content-type');
      if (ct) res.setHeader('content-type', ct);
      const cd = upstream.headers.get('content-disposition');
      if (cd) res.setHeader('content-disposition', cd);
      return res.send(body);
    } catch {
      worker.lastFailAt = Date.now(); // try the next worker; this request is the health check
    } finally {
      worker.inFlight = Math.max(0, worker.inFlight - 1);
    }
  }
  return next(); // all workers failed: fall back to local serving
});

// ---- endpoint routes (whitelist: only the manifest paths; also under /api) ----
const routesDir = path.join(__dirname, 'src', 'routes');
let loaded = 0;
const GATEWAY_ONLY = process.env.GATEWAY_ONLY === '1'; // slim gateway: no endpoint routes/deps
for (const file of (GATEWAY_ONLY ? [] : fs.readdirSync(routesDir)).filter((f) => f.endsWith('.js')).sort()) {
  try {
    const register = require(path.join(routesDir, file));
    if (typeof register !== 'function') continue;
    const shim = {
      get _router() { return app._router; },
      get(p, ...handlers) {
        if (!ALLOWED_PATHS.has(p)) return; // drop extra/dead sub-routes
        app.get(p, ...handlers);
        if (!p.startsWith('/api/')) app.get('/api' + p, ...handlers);
        loaded++;
      },
      post() { /* no POST endpoints in the alive set */ },
      use() {},
    };
    register(shim, () => '');
  } catch (err) {
    console.error(`[nexus] failed to load ${file}: ${err.message}`);
  }
}

// ---- UI ----
app.use(express.static(path.join(__dirname, 'public'), { index: false }));
app.get(['/', '/menu'], (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

app.use((req, res) => res.status(404).json({ status: false, creator: 'Nexus API', message: 'Endpoint tidak ditemukan. Cek daftarnya di /api/endpoints' }));
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => res.status(500).json({ status: false, creator: 'Nexus API', message: 'Server error: ' + err.message }));

app.listen(PORT, () => {
  console.log(`[nexus] ${ROLE} "${NODE_NAME}" listening on :${PORT} — ${loaded} endpoint routes, ${workers.length} worker(s), roll threshold ${ROLL_THRESHOLD}`);
});
