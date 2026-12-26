// TemplateViral Protocol v2 (HPKE private JSON) + export — adapted for Nexus API
const fs = require("fs");
const crypto = require("crypto");
const zlib = require("zlib");
const os = require("os");
const path = require("path");

const BASE = "https://templateviral.web.id";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const HPKE_V1 = Buffer.from("HPKE-v1");
const SUITE_KEM = Buffer.concat([Buffer.from("KEM"), Buffer.from([0x00, 0x10])]);
const SUITE_HPKE = Buffer.concat([
  Buffer.from("HPKE"),
  Buffer.from([0x00, 0x10, 0x00, 0x01, 0x00, 0x02]),
]);
const TV_INFO = Buffer.from("TemplateViral private JSON v2");

function hkdfExtract(salt, ikm) {
  return crypto.createHmac("sha256", salt.length ? salt : Buffer.alloc(32)).update(ikm).digest();
}

function hkdfExpand(prk, info, len) {
  const blocks = [];
  let prev = Buffer.alloc(0);
  for (let i = 1; Buffer.concat(blocks).length < len; i++) {
    prev = crypto.createHmac("sha256", prk).update(Buffer.concat([prev, info, Buffer.from([i])])).digest();
    blocks.push(prev);
  }
  return Buffer.concat(blocks).subarray(0, len);
}

function labeledExtract(suite, salt, label, ikm) {
  return hkdfExtract(salt, Buffer.concat([HPKE_V1, suite, Buffer.from(label), ikm]));
}

function labeledExpand(suite, prk, label, info, len) {
  const l = Buffer.alloc(2);
  l.writeUInt16BE(len, 0);
  return hkdfExpand(prk, Buffer.concat([l, HPKE_V1, suite, Buffer.from(label), info]), len);
}

function deriveKemSecret(dh, kemContext) {
  const prk = labeledExtract(SUITE_KEM, Buffer.alloc(0), "eae_prk", dh);
  return labeledExpand(SUITE_KEM, prk, "shared_secret", kemContext, 32);
}

function keySchedule(sharedSecret, info) {
  const pskIdHash = labeledExtract(SUITE_HPKE, Buffer.alloc(0), "psk_id_hash", Buffer.alloc(0));
  const infoHash = labeledExtract(SUITE_HPKE, Buffer.alloc(0), "info_hash", info);
  const ksCtx = Buffer.concat([Buffer.from([0x00]), pskIdHash, infoHash]);
  const secret = labeledExtract(SUITE_HPKE, sharedSecret, "secret", Buffer.alloc(0));
  const key = labeledExpand(SUITE_HPKE, secret, "key", ksCtx, 32);
  const baseNonce = labeledExpand(SUITE_HPKE, secret, "base_nonce", ksCtx, 12);
  return { key, baseNonce };
}

function createReplyKeypair() {
  const ecdh = crypto.createECDH("prime256v1");
  ecdh.generateKeys();
  const pub = ecdh.getPublicKey();
  const x = pub.subarray(1, 33).toString("base64url");
  const y = pub.subarray(33, 65).toString("base64url");
  return { ecdh, pub, publicId: `${x}.${y}` };
}

function publicIdToRaw(publicId) {
  const [x, y] = String(publicId).split(".");
  return Buffer.concat([Buffer.from([0x04]), Buffer.from(x, "base64url"), Buffer.from(y, "base64url")]);
}

function hpkeOpen(ecdh, encPub, aad, ciphertextWithTag) {
  const dh = ecdh.computeSecret(encPub);
  const kemContext = Buffer.concat([encPub, ecdh.getPublicKey()]);
  const sharedSecret = deriveKemSecret(dh, kemContext);
  const { key, baseNonce } = keySchedule(sharedSecret, TV_INFO);
  const tag = ciphertextWithTag.subarray(ciphertextWithTag.length - 16);
  const ct = ciphertextWithTag.subarray(0, ciphertextWithTag.length - 16);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, baseNonce);
  decipher.setAAD(aad);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]);
}

function hpkeSeal(serverPubRaw, aad, plaintext) {
  const eph = crypto.createECDH("prime256v1");
  eph.generateKeys();
  const encPub = eph.getPublicKey();
  const dh = eph.computeSecret(serverPubRaw);
  const kemContext = Buffer.concat([encPub, serverPubRaw]);
  const sharedSecret = deriveKemSecret(dh, kemContext);
  const { key, baseNonce } = keySchedule(sharedSecret, TV_INFO);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, baseNonce);
  cipher.setAAD(aad);
  const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([encPub, ct, cipher.getAuthTag()]);
}

let cachedReplyKey = null;
let cachedServerKey = null;
let cachedCookie = "";
// Mutex serializing session bootstrap / key rotation / cookie updates so
// parallel requests cannot race the shared session state.
let sessionChain = Promise.resolve();
function withSessionLock(fn) {
  const run = sessionChain.then(fn, fn);
  sessionChain = run.then(() => {}, () => {});
  return run;
}

function extractCookie(res, existing = "") {
  const map = new Map();
  for (const part of existing.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k) map.set(k, v.join("="));
  }
  const setCookies = res.headers.getSetCookie
    ? res.headers.getSetCookie()
    : [res.headers.get("set-cookie")].filter(Boolean);
  for (const c of setCookies) {
    const pair = c.split(";")[0]?.trim();
    if (!pair) continue;
    const [k, ...v] = pair.split("=");
    if (k) map.set(k, v.join("="));
  }
  return [...map.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}

async function getServerKey(force = false) {
  if (cachedServerKey && cachedCookie && !force) return cachedServerKey;
  return withSessionLock(async () => {
    if (cachedServerKey && cachedCookie && !force) return cachedServerKey;
    return bootstrapServerKey();
  });
}

async function bootstrapServerKey() {
  const res = await fetch(`${BASE}/api/watermark/key`, {
    headers: { "User-Agent": UA, Referer: `${BASE}/`, "x-tv-proto": "2" },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`Get server key failed: HTTP ${res.status}`);
  cachedCookie = extractCookie(res, cachedCookie);
  const publicId = (await res.text()).trim();
  cachedServerKey = { publicId, raw: publicIdToRaw(publicId) };
  return cachedServerKey;
}

async function fetchJson(urlOrPath, opts = {}) {
  const u = new URL(urlOrPath, BASE);
  if (u.pathname === "/api/templates") u.searchParams.set("_tv", "2");
  const reqPath = u.pathname + u.search;
  const method = (opts.method || "GET").toUpperCase();
  const isBodyMethod = ["POST", "PUT", "PATCH"].includes(method);

  if (!cachedReplyKey) cachedReplyKey = createReplyKeypair();
  if (!cachedCookie) await getServerKey();
  const reqId = crypto.randomUUID();
  const aadBase = `${reqId}|${method}|${reqPath}|${cachedReplyKey.publicId}`;

  const headers = {
    "User-Agent": UA,
    Referer: `${BASE}/`,
    Origin: BASE,
    ...(cachedCookie ? { Cookie: cachedCookie } : {}),
    ...(opts.headers || {}),
    "x-tv-proto": "2",
    "x-tv-reply": cachedReplyKey.publicId,
    "x-tv-request": reqId,
    "x-tv-compress": "gzip",
  };

  let body = opts.body;
  if (isBodyMethod) {
    const srv = await getServerKey();
    headers["x-tv-key"] = srv.publicId;
    headers["content-type"] = "application/octet-stream";
    const plainBuf = Buffer.isBuffer(body) ? body : Buffer.from(body || "{}");
    body = hpkeSeal(srv.raw, Buffer.from(aadBase), plainBuf);
  }

  const res = await fetch(BASE + reqPath, { method, headers, body, signal: opts.signal || AbortSignal.timeout(30000) });
  const srvKeyHdr = res.headers.get("x-tv-key");
  await withSessionLock(async () => {
    cachedCookie = extractCookie(res, cachedCookie);
    if (srvKeyHdr && srvKeyHdr !== cachedServerKey?.publicId) {
      try {
        cachedServerKey = { publicId: srvKeyHdr, raw: publicIdToRaw(srvKeyHdr) };
      } catch {}
    }
  });

  const ctype = (res.headers.get("content-type") || "").split(";")[0];
  if (ctype !== "application/octet-stream") {
    const txt = await res.text();
    let data;
    try {
      data = JSON.parse(txt);
    } catch {
      data = { raw: txt };
    }
    if (!res.ok) throw new Error(data?.error || `HTTP ${res.status} for ${u.toString()}`);
    return data;
  }

  const rawBuf = Buffer.from(await res.arrayBuffer());
  if (rawBuf.length <= 65) throw new Error(`Incomplete encrypted response (HTTP ${res.status})`);
  const encPub = rawBuf.subarray(0, 65);
  const ct = rawBuf.subarray(65);
  const dec = hpkeOpen(cachedReplyKey.ecdh, encPub, Buffer.from(`${aadBase}|${res.status}`), ct);
  const plain = dec[0] === 0x1f && dec[1] === 0x8b ? zlib.gunzipSync(dec) : dec;
  const parsed = JSON.parse(plain.toString("utf8"));
  if (!res.ok) throw new Error(parsed?.error || `HTTP ${res.status}`);
  return parsed;
}

function formatTemplate(item) {
  const id = encodeURIComponent(item.id);
  const pv = item.preview_v ? `?v=${encodeURIComponent(item.preview_v)}` : "";
  return {
    id: item.id,
    title: item.title,
    app: item.app,
    tier: item.tier,
    ai: Boolean(item.ai),
    ratio: item.ratio,
    width: item.width,
    height: item.height,
    duration_s: item.duration_s,
    slots: item.slots,
    like_key: item.like_key || null,
    tiktokUsername: item.tiktokUsername || null,
    author: item.author || null,
    songs: item.songs || [],
    page_url: `${BASE}/t/${id}`,
    cover_url: `${BASE}/api/t/${id}/cover.webp`,
    preview_mp4: item.preview ? `${BASE}/api/t/${id}/preview.mp4${pv}` : null,
    tiktok_video_url: item.tiktok ? `${BASE}/api/t/${id}/tiktok-video` : null,
  };
}

function buildListQuery({ limit = 20, offset = 0, app, ratio, slots, sort, ai, tier, q } = {}) {
  const qs = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  if (q) qs.set("q", String(q).trim());
  if (app) qs.set("app", app);
  if (ratio) qs.set("ratio", ratio);
  if (slots != null) qs.set("slots", String(slots));
  if (sort) qs.set("sort", sort);
  if (ai != null) qs.set("ai", String(ai));
  if (tier) qs.set("tier", tier);
  return qs;
}

async function home(opts = {}) {
  const qs = buildListQuery(opts);
  const data = await fetchJson(`/api/templates?${qs}`);
  return {
    counts: data.counts || null,
    next: data.next != null ? Number(data.next) : null,
    items: (data.items || []).map(formatTemplate),
  };
}

async function search(query, opts = {}) {
  if (!query || !String(query).trim()) {
    throw new Error("Query search wajib diisi");
  }
  const qs = buildListQuery({ ...opts, q: query });
  const data = await fetchJson(`/api/templates?${qs}`);
  return {
    query: String(query).trim(),
    counts: data.counts || null,
    next: data.next != null ? Number(data.next) : null,
    items: (data.items || []).map(formatTemplate),
  };
}

async function detail(templateId) {
  if (!templateId) throw new Error("templateId wajib diisi");
  const id = encodeURIComponent(templateId);
  const [info, job] = await Promise.all([
    fetchJson(`/api/t/${id}`),
    fetchJson(`/api/t/${id}/job`).catch(() => null),
  ]);

  const base = formatTemplate(info);
  return {
    ...base,
    engine: job?.engine || null,
    assetVersion: job?.assetVersion || null,
    scene: job?.scene
      ? {
          width: job.scene.width,
          height: job.scene.height,
          fps: job.scene.fps,
          frames: job.scene.frames,
          audio: job.scene.audio || [],
          shaders: Object.keys(job.scene.shaders || {}),
          layers_count: job.scene.root?.layers?.length ?? 0,
        }
      : null,
    slot_details: (job?.slots || []).map((s, idx) => ({
      index: idx + 1,
      key: s.key,
      am_key: s.am_key || null,
      type: s.type,
      width: s.width,
      height: s.height,
      start_us: s.start_us ?? 0,
    })),
    texts: job?.texts || [],
    related: (info.related || []).map(formatTemplate),
  };
}

async function related(templateId) {
  if (!templateId) throw new Error("templateId wajib diisi");
  const info = await fetchJson(`/api/t/${encodeURIComponent(templateId)}`);
  return {
    id: info.id,
    title: info.title,
    items: (info.related || []).map(formatTemplate),
  };
}

async function resolveLink(url) {
  if (!url || !String(url).trim()) throw new Error("URL wajib diisi");
  return fetchJson(`/api/resolve-link`, {
    method: "POST",
    body: JSON.stringify({ url: String(url).trim() }),
  });
}

function resolveOutputConfig(jobInfo, { res = 1080, width, height, fps, bitrate, audioBitrate = 192_000 } = {}) {
  const scene = jobInfo.scene || jobInfo.meta || {};
  const srcW = Number(scene.width) || 720;
  const srcH = Number(scene.height) || 1280;
  const srcFps = Number(scene.fps) || 60;
  const targetRes = typeof res === "string" ? Number(res.replace(/[^0-9]/g, "")) : Number(res);
  const shortSide = Math.min(srcW, srcH);
  const scale = targetRes && (targetRes < shortSide || jobInfo.engine === "am") ? targetRes / shortSide : 1;
  const outW = width || Math.max(2, Math.round(srcW * scale) & ~1);
  const outH = height || Math.max(2, Math.round(srcH * scale) & ~1);
  const outFps = fps === "source" || !fps ? srcFps : Number(fps);
  const autoBitrate = Math.round(outW * outH * outFps * 0.14);
  const vBitrate = bitrate ? Number(bitrate) : Math.max(1_500_000, Math.min(20_000_000, autoBitrate));
  return {
    width: outW,
    height: outH,
    fps: outFps,
    bitrate: vBitrate,
    audioBitrate: Number(audioBitrate) || 192_000,
  };
}

async function exportTemplate(
  templateId,
  photoPaths,
  {
    outputPath = `/scrape/export-${templateId}.mp4`,
    res = 1080,
    width,
    height,
    fps,
    bitrate,
    audioBitrate = 192_000,
    texts = {},
    timeoutMs = 180_000,
  } = {}
) {
  if (!templateId) throw new Error("templateId wajib diisi");
  if (!Array.isArray(photoPaths) || !photoPaths.length) {
    throw new Error("photoPaths wajib diisi minimal 1 path file foto");
  }
  for (const p of photoPaths) {
    if (!fs.existsSync(p)) throw new Error(`File foto tidak ditemukan: ${p}`);
  }

  const jobInfo = await fetchJson(`${BASE}/api/t/${encodeURIComponent(templateId)}/job`);
  const slotDefs = jobInfo.slots || [];
  if (!slotDefs.length) {
    throw new Error(`Template ${templateId} tidak memiliki slot foto`);
  }

  const files = photoPaths.map((p) => {
    const buf = fs.readFileSync(p);
    const sha = crypto.createHash("sha256").update(buf).digest("hex");
    const ext = path.extname(p).toLowerCase();
    const type =
      ext === ".png"
        ? "image/png"
        : ext === ".webp"
        ? "image/webp"
        : ext === ".mp4"
        ? "video/mp4"
        : "image/jpeg";
    return { path: p, name: path.basename(p), buf, sha, type };
  });

  const uniqueHashes = [...new Set(files.map((f) => f.sha))];
  const { missing = [] } = await fetchJson(`${BASE}/api/render/blobs/check`, {
    method: "POST",
    body: JSON.stringify({ hashes: uniqueHashes }),
  });

  for (const sha of missing) {
    const f = files.find((x) => x.sha === sha);
    // Blob PUT: raw binary with session headers; if upstream rejects raw,
    // retry once with HPKE-sealed body through the v2 transport.
    await getServerKey();
    const up = await fetch(`${BASE}/api/render/blobs/${sha}`, {
      method: "PUT",
      headers: {
        "content-type": "application/octet-stream",
        "User-Agent": UA,
        Referer: `${BASE}/`,
        Origin: BASE,
        ...(cachedCookie ? { Cookie: cachedCookie } : {}),
      },
      body: f.buf,
      signal: AbortSignal.timeout(60000),
    });
    if (!up.ok) {
      const rawStatus = up.status;
      try {
        await fetchJson(`/api/render/blobs/${sha}`, { method: "PUT", body: f.buf, signal: AbortSignal.timeout(60000) });
      } catch (e) {
        throw new Error(`Upload blob gagal (${sha}): raw HTTP ${rawStatus}, sealed: ${e.message}`);
      }
    }
  }

  const slotsPayload = {};
  for (let i = 0; i < slotDefs.length; i++) {
    const s = slotDefs[i];
    const f = files[i % files.length];
    slotsPayload[s.key] = {
      sha: f.sha,
      kind: "image",
      info: { kind: "image" },
      crop: null,
      trimStartSec: 0,
      type: f.type,
      name: f.name,
    };
  }

  const output = resolveOutputConfig(jobInfo, { res, width, height, fps, bitrate, audioBitrate });
  const job = await fetchJson(`${BASE}/api/render/jobs`, {
    method: "POST",
    body: JSON.stringify({
      templateId: String(templateId),
      mode: "export",
      output,
      slots: slotsPayload,
      texts,
    }),
  });

  const start = Date.now();
  let finalState = null;
  while (Date.now() - start < timeoutMs) {
    const st = await fetchJson(`${BASE}/api/render/jobs/${job.id}`);
    if (st.state === "done") {
      finalState = st;
      break;
    }
    if (st.state === "failed") {
      throw new Error(st.error || "Cloud render failed");
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  if (!finalState) throw new Error("Render timeout");

  await getServerKey();
  const mp4Res = await fetch(`${BASE}/api/render/jobs/${job.id}/result`, {
    headers: {
      "User-Agent": UA,
      Referer: `${BASE}/`,
      Origin: BASE,
      ...(cachedCookie ? { Cookie: cachedCookie } : {}),
    },
    signal: AbortSignal.timeout(120000),
  });
  if (!mp4Res.ok) throw new Error(`Download result gagal: HTTP ${mp4Res.status}`);
  const outBuf = Buffer.from(await mp4Res.arrayBuffer());
  fs.writeFileSync(outputPath, outBuf);

  return {
    jobId: job.id,
    templateId: String(templateId),
    slots_used: slotDefs.length,
    uploaded_blobs: missing.length,
    reused_blobs: uniqueHashes.length - missing.length,
    outputPath,
    size_bytes: outBuf.length,
    meta: finalState.meta || null,
  };
}


const fail = (res, msg) => res.status(502).json({ status: false, creator: "Nexus API", message: msg });
const bad = (res, msg) => res.status(400).json({ status: false, creator: "Nexus API", message: msg });

let exporting = false;
module.exports = function (app) {
  app.get("/search/templateviral", async (req, res) => {
    try {
      const q = String(req.query.q || "").trim();
      const opts = {
        limit: Math.min(Number(req.query.limit) || 20, 50),
        offset: Number(req.query.offset) || 0,
        app: req.query.app, ratio: req.query.ratio, slots: req.query.slots,
        sort: req.query.sort, ai: req.query.ai, tier: req.query.tier,
      };
      const result = q ? await search(q, opts) : await home(opts);
      return res.json({ status: true, creator: "Nexus API", result });
    } catch (e) { return fail(res, "Gagal mengambil template: " + e.message); }
  });
  app.get("/search/templateviral-detail", async (req, res) => {
    const id = String(req.query.id || "").trim();
    if (!id) return bad(res, "Parameter 'id' wajib diisi (ID template dari hasil search)");
    try {
      const result = await detail(id);
      return res.json({ status: true, creator: "Nexus API", result });
    } catch (e) { return fail(res, "Gagal mengambil detail template: " + e.message); }
  });
  app.get("/search/templateviral-related", async (req, res) => {
    const id = String(req.query.id || "").trim();
    if (!id) return bad(res, "Parameter 'id' wajib diisi (ID template dari hasil search)");
    try {
      const result = await related(id);
      return res.json({ status: true, creator: "Nexus API", result });
    } catch (e) { return fail(res, "Gagal mengambil template terkait: " + e.message); }
  });
  app.get("/tools/templateviral/resolve", async (req, res) => {
    const url = String(req.query.url || "").trim();
    if (!url) return bad(res, "Parameter 'url' wajib diisi (link templateviral/capcut)");
    try {
      const result = await resolveLink(url);
      return res.json({ status: true, creator: "Nexus API", result });
    } catch (e) { return fail(res, "Gagal resolve link: " + e.message); }
  });
  app.get("/tools/templateviral/export", async (req, res) => {
    const id = String(req.query.id || "").trim();
    const photos = String(req.query.photo || "").split(",").map((s) => s.trim()).filter(Boolean);
    if (!id || !photos.length) return bad(res, "Parameter 'id' dan 'photo' (URL foto, pisah koma kalau banyak) wajib diisi");
    if (exporting) return res.status(429).json({ status: false, creator: "Nexus API", message: "Lagi ada export yang jalan, coba lagi sebentar ya" });
    exporting = true;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-tv-"));
    try {
      const paths = [];
      for (let i = 0; i < photos.length; i++) {
        const r = await fetch(photos[i], { signal: AbortSignal.timeout(30000) });
        if (!r.ok) throw new Error("Gagal unduh foto: HTTP " + r.status);
        const p = path.join(dir, "photo" + i + ".jpg");
        fs.writeFileSync(p, Buffer.from(await r.arrayBuffer()));
        paths.push(p);
      }
      const out = path.join(dir, "result.mp4");
      await exportTemplate(id, paths, { outputPath: out, res: Number(req.query.res) || 1080 });
      res.setHeader("Content-Type", "video/mp4");
      res.setHeader("Content-Disposition", 'attachment; filename="templateviral-' + id + '.mp4"');
      return res.send(fs.readFileSync(out));
    } catch (e) { return fail(res, "Gagal export template: " + e.message); }
    finally { exporting = false; fs.rmSync(dir, { recursive: true, force: true }); }
  });
};
