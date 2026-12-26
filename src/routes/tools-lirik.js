'use strict';
/**
 * Lirik Motion — GET /tools/lirik?q=judul+lagu&template=1&start=0:58&end=1:25
 * Renders a 720x1280 mp4 lyric video (max 60s clip) and returns it as a
 * file download. One render at a time per node; gateway rolling spreads
 * extra load to workers. Requires ffmpeg in PATH + @napi-rs/canvas.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

let rendering = false;
let lirikModule = null;

function fail(res, code, message) {
  return res.status(code).json({ status: false, creator: 'Nexus API', message });
}

// "m:ss" or plain seconds -> seconds (null if invalid)
function parseTime(v) {
  if (v === undefined || v === null || String(v).trim() === '') return null;
  const s = String(v).trim();
  const m = s.match(/^(?:(\d+):)?([0-5]?\d)$/);
  if (!m) return NaN;
  return (m[1] ? parseInt(m[1], 10) * 60 : 0) + parseInt(m[2], 10);
}
function fmtClock(sec) {
  return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
}
function slug(s) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'lirik-motion';
}

module.exports = (app) => {
  app.get('/tools/lirik', async (req, res) => {
    const q = String(req.query.q || '').trim();
    if (!q) return fail(res, 400, 'Parameter q wajib diisi, contoh: ?q=about you the 1975');

    const template = String(req.query.template || '1').trim();
    if (!/^[1-6]$/.test(template)) {
      return fail(res, 400, 'Template harus angka 1 sampai 6.');
    }

    // clip range: start/end params, or range=0:58-1:25
    let startRaw = req.query.start;
    let endRaw = req.query.end;
    if (req.query.range) {
      const parts = String(req.query.range).split('-');
      if (parts.length !== 2) return fail(res, 400, 'Format range salah, contoh: range=0:58-1:25');
      [startRaw, endRaw] = parts;
    }
    let start = parseTime(startRaw);
    let end = parseTime(endRaw);
    if (Number.isNaN(start) || Number.isNaN(end)) {
      return fail(res, 400, 'Format waktu salah, pakai m:ss ya, contoh start=0:58&end=1:25');
    }
    if (start !== null && end === null) end = start + 30;
    if (start === null && end !== null) {
      return fail(res, 400, 'Kalau pakai end, start-nya juga diisi ya, contoh start=0:58&end=1:25');
    }
    if (start !== null) {
      const len = end - start;
      if (len < 5) return fail(res, 400, 'Klipnya kependekan, minimal 5 detik ya.');
      if (len > 60) return fail(res, 400, 'Klipnya kepanjangan, maksimal 60 detik ya. Coba persempit range-nya.');
    }

    if (rendering) {
      return fail(res, 429, 'Node ini lagi render video lain, coba lagi sebentar lagi ya.');
    }

    // lazy-load so a missing native canvas dep can't block server boot
    if (!lirikModule) {
      try {
        lirikModule = require('../lirik.js');
      } catch (err) {
        return fail(res, 503, 'Fitur render belum siap di node ini: ' + err.message);
      }
    }

    rendering = true;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-lirik-'));
    const outPath = path.join(tmpDir, slug(q) + '.mp4');
    const input = start !== null ? `${q} ${fmtClock(start)}-${fmtClock(end)}` : q;
    const cleanup = () => { try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {} };

    try {
      const result = await Promise.race([
        lirikModule.runCli(['node', 'lirik', input, '-t', template, '-o', outPath]),
        new Promise((_, reject) => setTimeout(
          () => reject(new Error('Render kelamaan (lebih dari 5 menit), coba klip yang lebih pendek.')),
          5 * 60 * 1000)),
      ]);
      process.exitCode = 0; // runCli sets this on failure; don't poison the server
      if (!result || !fs.existsSync(outPath)) {
        cleanup();
        return fail(res, 502, 'Gagal bikin videonya. Coba judul yang lebih spesifik, tambahin nama artisnya.');
      }
      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Content-Disposition', `attachment; filename="${slug(q)}.mp4"`);
      return res.sendFile(outPath, (err) => {
        cleanup();
        if (err && !res.headersSent) fail(res, 500, 'Gagal ngirim file videonya.');
      });
    } catch (err) {
      process.exitCode = 0;
      cleanup();
      return fail(res, 502, 'Gagal bikin videonya: ' + (err.message || err));
    } finally {
      rendering = false;
    }
  });
};
