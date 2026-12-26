// iDrama metadata (search/trending/info only) — adapted for Nexus API
const API = "https://www.shuangju.ai";
const WEB = "https://idrama.app";
const HEADERS = { "User-Agent": "Dart/3.6 (dart:io)", "X-Device-Id": "android-scraper-001", Accept: "application/json" };
async function req(path) {
  const res = await fetch(API + path, { headers: HEADERS, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error("HTTP " + res.status);
  return res.json();
}
const fail=(res,msg)=>res.status(502).json({status:false,creator:"Nexus API",message:msg});
const bad=(res,msg)=>res.status(400).json({status:false,creator:"Nexus API",message:msg});

module.exports = function (app) {
  app.get("/search/idrama", async (req, res) => {
    const q = String(req.query.q || "").trim();
    if (!q) return bad(res, "Parameter 'q' wajib diisi, contoh: ?q=ceo");
    try {
      const result = await req("/v1/search?q=" + encodeURIComponent(q));
      return res.json({ status: true, creator: "Nexus API", result });
    } catch (e) { return fail(res, "Gagal mencari drama: " + e.message); }
  });
  app.get("/random/idrama-trending", async (req, res) => {
    try {
      const result = await req("/v1/search/trending");
      return res.json({ status: true, creator: "Nexus API", result });
    } catch (e) { return fail(res, "Gagal mengambil trending drama: " + e.message); }
  });
  app.get("/search/idrama-info", async (req, res) => {
    const id = String(req.query.id || "").trim();
    if (!id || !/^\d+$/.test(id)) return bad(res, "Parameter 'id' (angka) wajib diisi");
    try {
      const data = await req("/v1/dramas/" + id);
      const slug = (data.title || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      const episodes = [];
      try {
        const r = await fetch(WEB + "/show/" + slug + "-" + id + "/", { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(15000) });
        if (r.ok) {
          const html = await r.text(); const seen = new Set(); let idx = 1;
          for (const m of html.matchAll(/data-episode="(\d+)"/g)) {
            if (!seen.has(m[1])) { seen.add(m[1]); episodes.push({ episode_number: idx++, episode_id: Number(m[1]) }); }
          }
        }
      } catch {}
      return res.json({ status: true, creator: "Nexus API", result: { ...data, episodes } });
    } catch (e) { return fail(res, "Gagal mengambil info drama: " + e.message); }
  });
};
