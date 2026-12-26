"use strict";
/**
 * Nexus AI worker — persistent child process managed by
 * src/routes/ai-nexusai.js. Protocol: one JSON line per request on
 * stdin  { id, q }  -> one JSON line per reply on stdout
 * { id, ok, result } / { id, ok:false, error }. Logs go to stderr.
 *
 * Drives a real headed Chromium (Playwright) against the upstream
 * guest chat UI; headless gets blocked by Cloudflare, so the parent
 * route spawns this under xvfb-run when there is no DISPLAY.
 * A fresh browser context per request keeps chats stateless between
 * callers while the browser process itself is reused.
 */
const readline = require("readline");

const CHAT_URL = "https://venice.ai/chat/classic";
const SEND_TIMEOUT_MS = 120_000;

let browser = null;

async function ensureBrowser() {
  if (browser && browser.isConnected()) return browser;
  const { chromium } = require("playwright"); // lazy: only needed here
  browser = await chromium.launch({
    headless: process.env.NEXUSAI_HEADLESS === "1",
    args: ["--disable-blink-features=AutomationControlled", "--no-sandbox"],
  });
  browser.on("disconnected", () => { browser = null; });
  return browser;
}

function cleanReply(text) {
  return String(text || "").replace(/^Venice\s*\n+/, "").trim();
}

async function ask(q) {
  const b = await ensureBrowser();
  const ctx = await b.newContext({
    viewport: { width: 1366, height: 850 },
    locale: "en-US",
  });
  try {
    const page = await ctx.newPage();
    await page.goto(CHAT_URL, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await page.waitForSelector("textarea", { timeout: 90_000 });
    await page.waitForTimeout(5_000); // let Cloudflare/session settle

    const readMessages = () =>
      page.evaluate(() => {
        const c = document.querySelector(".chat-messages-content");
        if (!c) return [];
        return [...c.children]
          .map((e) => (e.innerText || "").trim())
          .filter(Boolean);
      });

    const countBefore = (await readMessages()).length;
    await page.locator("textarea").first().fill(q);
    await page.keyboard.press("Enter");

    const deadline = Date.now() + SEND_TIMEOUT_MS;
    let lastText = "";
    let stableSince = 0;
    while (Date.now() < deadline) {
      await page.waitForTimeout(700);
      const now = await readMessages();
      if (now.length > countBefore) {
        const clean = cleanReply(now[now.length - 1]);
        if (/couldn't be sent/i.test(clean)) {
          throw new Error("Pesan gagal terkirim ke upstream, coba lagi sebentar.");
        }
        if (clean && clean === lastText) {
          if (Date.now() - stableSince > 1_800) return clean; // stream done
        } else {
          lastText = clean;
          stableSince = Date.now();
        }
      }
    }
    throw new Error("Timeout menunggu jawaban Nexus AI.");
  } finally {
    try { await ctx.close(); } catch (_) {}
  }
}

const rl = readline.createInterface({ input: process.stdin });
let chain = Promise.resolve(); // serialize: one chat at a time

rl.on("line", (line) => {
  let msg;
  try { msg = JSON.parse(line); } catch (_) { return; }
  chain = chain.then(async () => {
    try {
      const result = await ask(String(msg.q || ""));
      process.stdout.write(JSON.stringify({ id: msg.id, ok: true, result }) + "\n");
    } catch (err) {
      process.stderr.write(`[nexusai-worker] ${err.message}\n`);
      process.stdout.write(
        JSON.stringify({ id: msg.id, ok: false, error: err.message }) + "\n"
      );
    }
  });
});

process.on("SIGTERM", async () => {
  try { await browser?.close(); } catch (_) {}
  process.exit(0);
});
