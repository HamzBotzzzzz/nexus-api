"use strict";
/**
 * Nexus AI — GET /ai/nexusai?q=...
 * Chats are serialized through a persistent child worker
 * (src/nexusai-worker.js) running a headed Chromium; on Linux
 * without DISPLAY the worker is spawned under xvfb-run.
 * Playwright is only required inside the worker, so this route
 * (and the whole server) loads fine before it is installed;
 * requests then fail with a clear 502 until deploy-time setup.
 */
const { spawn, execSync } = require("child_process");
const path = require("path");

const WORKER = path.join(__dirname, "..", "nexusai-worker.js");
const REQUEST_TIMEOUT_MS = 150_000;
const MAX_QUEUE = 5; // waiting + in-flight

let child = null;
let childBuffer = "";
let nextId = 1;
const pending = new Map(); // id -> { resolve, reject, timer }

function hasXvfbRun() {
  try {
    execSync("which xvfb-run", { stdio: "ignore" });
    return true;
  } catch (_) {
    return false;
  }
}

function failAllPending(message) {
  for (const [, p] of pending) {
    clearTimeout(p.timer);
    p.reject(new Error(message));
  }
  pending.clear();
}

function ensureChild() {
  if (child && !child.killed && child.exitCode === null) return child;

  const needsXvfb =
    process.platform === "linux" &&
    !process.env.DISPLAY &&
    process.env.NEXUSAI_HEADLESS !== "1";
  if (needsXvfb && !hasXvfbRun()) {
    throw new Error(
      "Nexus AI belum siap di server ini: xvfb belum terinstall (apt install xvfb)."
    );
  }
  const [cmd, args] = needsXvfb
    ? ["xvfb-run", ["-a", process.execPath, WORKER]]
    : [process.execPath, [WORKER]];

  child = spawn(cmd, args, {
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env },
  });
  childBuffer = "";

  child.stdout.on("data", (chunk) => {
    childBuffer += chunk.toString();
    let idx;
    while ((idx = childBuffer.indexOf("\n")) >= 0) {
      const line = childBuffer.slice(0, idx).trim();
      childBuffer = childBuffer.slice(idx + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch (_) { continue; }
      const p = pending.get(msg.id);
      if (!p) continue;
      pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.ok) p.resolve(msg.result);
      else p.reject(new Error(msg.error || "Nexus AI gagal menjawab."));
    }
  });
  child.stderr.on("data", (chunk) => {
    process.stderr.write(`[nexusai] ${chunk}`);
  });
  child.on("error", (err) => {
    failAllPending(`Nexus AI worker gagal jalan: ${err.message}`);
    child = null;
  });
  child.on("exit", (code) => {
    failAllPending(
      `Nexus AI worker berhenti (code ${code}). ` +
        "Pastikan playwright + chromium sudah terinstall di server."
    );
    child = null;
  });
  return child;
}

function askNexusAI(q) {
  return new Promise((resolve, reject) => {
    if (pending.size >= MAX_QUEUE) {
      const err = new Error("Nexus AI lagi sibuk, antrean penuh. Coba lagi sebentar.");
      err.statusCode = 429;
      return reject(err);
    }
    let proc;
    try {
      proc = ensureChild();
    } catch (err) {
      err.statusCode = 502;
      return reject(err);
    }
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      // A stuck chat poisons the session: restart the worker.
      try { child?.kill("SIGKILL"); } catch (_) {}
      child = null;
      const err = new Error("Nexus AI timeout, coba lagi.");
      err.statusCode = 502;
      reject(err);
    }, REQUEST_TIMEOUT_MS);
    pending.set(id, { resolve, reject, timer });
    proc.stdin.write(JSON.stringify({ id, q }) + "\n", (err) => {
      if (err) {
        pending.delete(id);
        clearTimeout(timer);
        err.statusCode = 502;
        reject(err);
      }
    });
  });
}

module.exports = function (app) {
  app.get("/ai/nexusai", async (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (!q) {
      return res.status(400).json({
        status: false,
        creator: "Nexus API",
        message: "Parameter 'q' wajib diisi, contoh: ?q=halo, siapa kamu?",
      });
    }
    if (q.length > 4000) {
      return res.status(400).json({
        status: false,
        creator: "Nexus API",
        message: "Parameter 'q' kepanjangan, maksimal 4000 karakter.",
      });
    }
    try {
      const raw = await askNexusAI(q);
      const result = String(raw).replace(/venice\.ai/gi, "Nexus API").replace(/\bvenice\b/gi, "Nexus AI");
      return res.json({ status: true, creator: "Nexus API", result });
    } catch (err) {
      return res.status(err.statusCode || 502).json({
        status: false,
        creator: "Nexus API",
        message: err.message || "Nexus AI gagal menjawab, coba lagi.",
      });
    }
  });
};
