# Nexus API bundle

Unlimited, no API key. 33 endpoints (see `manifest.json`): 32 verified-alive
scraper endpoints + Lirik Motion video renderer.

## Run
```bash
npm install
npm start          # listens on PORT (default 3000)
```

## Roles
- **Gateway** (`ROLE=gateway`, default): serves UI + endpoints.
  `nexus.boxd.sh` -> About page, `api.nexus.boxd.sh` -> endpoint menu
  (hostname logic in the UI; `/` = About, `/menu` = menu on any host).
  When in-flight requests reach `ROLL_THRESHOLD` (default 25) or CPU load
  is high, excess requests are proxied weighted round-robin to `WORKERS`,
  skipping unhealthy workers (health-checked every 15s via `/health`),
  falling back to local serving on worker error.
- **Worker** (`ROLE=worker`): serves endpoints only, never proxies.
  Same bundle, same `npm start`, different env.

## Env vars
See `.env.example`: `PORT`, `ROLE`, `NODE_NAME`, `WORKERS`
(comma list, optional `@weight`), `ROLL_THRESHOLD`, `WORKER_TIMEOUT_MS`,
`RATE_LIMIT_PER_MIN` (anti-spam burst per IP, returns 429 JSON).

## Endpoints
Original paths (e.g. `/download/tiktok`) and `/api/...` aliases both work.
Meta: `GET /health`, `GET /api/status`, `GET /api/logs`, `GET /api/endpoints`.
Responses carry `creator: "Nexus API"` and header `X-Nexus-Node`.

## Lirik Motion (`GET /tools/lirik`)
Renders a 720x1280 mp4 lyric video. Params: `q` (required),
`template` 1-6 (default 1), `start`/`end` in `m:ss` or `range=0:58-1:25`
(clip 5-60s; default auto 30s). Returns `video/mp4` download; JSON errors.
One render at a time per node (429 while busy), 5-minute render timeout.
**Requires `ffmpeg` in PATH on every VM** (gateway + workers), e.g.
`sudo apt-get install -y ffmpeg`, plus the `@napi-rs/canvas` npm dependency
(installed by `npm install`). Check with `ffmpeg -version` before deploy.

## Nexus AI (`GET /ai/nexusai`)
Chat AI endpoint (`q` required). Runs a headed Chromium via Playwright
in a persistent child worker (`src/nexusai-worker.js`), serialized
queue (max 5 waiting, 429 when full), 150s request timeout, worker
auto-restarts on crash/timeout. Headless is blocked upstream, so on a
server without a display the worker is spawned under `xvfb-run`.
**Deploy-time setup required on every VM** (gateway + workers):
```bash
sudo apt-get install -y xvfb
cd /opt/nexus-api
npm install --omit=dev
npx playwright install --with-deps chromium
```
(`--with-deps` needs sudo/root for the apt libraries; if already root
it just works.) Until this is done the server still loads and every
other endpoint works; Nexus AI requests return 502 with a setup hint.

## Deploy sketch (per VM)
1. Copy bundle to `/opt/nexus-api`, `npm install --omit=dev`.
   Make sure `ffmpeg` is installed (see Lirik Motion above).
2. Write `.env` for the role (gateway lists worker URLs).
3. Install `nexus-api.service` to `/etc/systemd/system/`, enable + start.
4. Point the boxd subdomain proxy for `api` (and main domain) at `PORT`.
