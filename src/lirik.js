#!/usr/bin/env node
/**
 *  LYRICS MOTION — CLI
 *
 *  Original Source:
 *  Author     : Jeselynn
 *  WA Channel : https://whatsapp.com/channel/0029VbCGZBo2UPBAypTlCh2L
 *  Telegram   : t.me/jeselynn
 *  GitHub     : https://github.com/Bludpahri
 *  WA Group   : https://chat.whatsapp.com/CI1uGjhBEelBMFqkOxbmzT?s=cl&p=a&iam=2
 *
 *  Recode by  : Kyuu
 *  WA Channel : https://whatsapp.com/channel/0029VbDO8tI2phHLTSN2ed0U
 *  Note       : udh ga singkron 😡 lirik nya acak 😡😡
 */

const fs = require("fs");
const path = require("path");
const os = require("os");
const { createCanvas } = require("@napi-rs/canvas");

const getTempFile = (name, type, ext) =>
  path.join(os.tmpdir(), `${name}-${type}-${process.pid}-${Date.now()}.${ext}`);
const safeUnlink = (file) => {
  try { fs.unlinkSync(file); } catch {}
};

const WIDTH = 720;
const HEIGHT = 1280;
const FPS = 60;
const MAX_CLIP_SECONDS = 60;
const MIN_CLIP_SECONDS = 5;

const FONT_FAMILY =
  '"JetBrains Mono", "Roboto Mono", "DejaVu Sans Mono", "Liberation Mono", Menlo, Consolas, monospace';
const FONT_SIZE = 54;
const LINE_H = 92;
const PAD_X = 48;
const ROTATION = -0.045;
const ANCHOR_Y = 0.48;
const CARET_X = 0.76;
const BLUR_SHIFT = 1800;

const COLORS = {
  fn: "#7aa2f7",
  id: "#ff9e64",
  str: "#9ece6a",
  p: "#c0caf5",
  kw: "#bb9af7",
  type: "#e0af68",
  cm: "#565f89",
  plain: "#c0caf5",
};

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function hashString(text) {
  let h = 5381;
  for (let i = 0; i < text.length; i += 1) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0;
  return h;
}

function formatClock(sec) {
  const total = Math.max(0, Math.round(sec));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

const TIME = "\\d+(?::\\d{1,2}){0,2}(?:\\.\\d+)?";
const RANGE_RE = new RegExp(`(?:^|\\s)(${TIME})\\s*(?:-|–|—|\\bto\\b)\\s*(${TIME})\\s*$`, "i");

function parseTimeToken(token) {
  const parts = String(token || "").trim().split(":");
  if (!parts.length || parts.length > 3) return NaN;
  let total = 0;
  for (const part of parts) {
    if (!/^\d+(?:\.\d+)?$/.test(part)) return NaN;
    total = total * 60 + Number(part);
  }
  return total;
}

function parseClipRange(input) {
  const text = String(input || "").trim();
  const match = text.match(RANGE_RE);
  if (!match) return { query: text, start: null, end: null };
  const start = parseTimeToken(match[1]);
  const end = parseTimeToken(match[2]);
  if (Number.isNaN(start) || Number.isNaN(end)) return { query: text, start: null, end: null };
  return { query: text.slice(0, match.index).trim(), start, end };
}

function checkClipLength(start, end) {
  if (!(end > start)) return "The end time must be later than the start time.";
  const length = end - start;
  if (length > MAX_CLIP_SECONDS + 1e-6) {
    return `The video can be at most ${MAX_CLIP_SECONDS} seconds long, but you asked for ${Math.round(length)} seconds.`;
  }
  if (length < MIN_CLIP_SECONDS - 1e-6) {
    return `The video must be at least ${MIN_CLIP_SECONDS} seconds long.`;
  }
  return "";
}

const slug = (text) =>
  String(text || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

function selectLyricLines(parsedLrc, startSec, endSec) {
  const duration = endSec - startSec;
  const startMs = startSec * 1000;
  const endMs = endSec * 1000;
  const lines = [];
  const fallback = [];
  for (let i = 0; i < parsedLrc.length; i += 1) {
    const { text, timeStamp } = parsedLrc[i];
    if (!slug(text)) continue;
    const nextStamp = i + 1 < parsedLrc.length ? parsedLrc[i + 1].timeStamp : endMs;

    if (nextStamp <= startMs + 300 || timeStamp >= endMs) continue;
    const start = Math.max(0, (timeStamp - startMs) / 1000);
    const end = Math.min(duration, Math.max(nextStamp - startMs, timeStamp - startMs + 500) / 1000);
    if (end - start < 0.2) continue;
    const entry = { text: String(text).trim(), start, end };
    if (timeStamp < startMs - 600) {
      fallback.push(entry);
    } else {
      lines.push(entry);
    }
  }
  return lines.length ? lines : fallback;
}

const T = (text, type) => ({ text, type });

function lyricToCode(text, index = 0) {
  let w = asciiWords(text).slice(0, 14);
  if (!w.length) {

    if (!slug(text)) return [];
    w = ["lyric", `line${index + 1}`];
  }
  const j = (arr) => arr.join("_");
  const h = (hashString(text) + index * 3) % 10;

  if (w.length === 1) {
    return [{ indent: 1, tokens: [T(w[0], "fn"), T("()", "p"), T(";", "p")] }];
  }
  if (w.length === 2) {
    if (h % 2 === 0) {
      return [{ indent: 1, tokens: [T("return", "kw"), T(" ", "plain"), T(w[0], "id"), T(".", "p"), T(w[1], "fn"), T("()", "p"), T(";", "p")] }];
    }
    return [{ indent: 1, tokens: [T(w[0], "id"), T(".", "p"), T(w[1], "fn"), T("()", "p"), T(";", "p")] }];
  }
  if (h === 1 && w.length >= 5) {
    return [
      { indent: 1, tokens: [T(w[0], "id"), T(".", "p"), T(w[1], "fn"), T("(", "p"), T(w[2], "id"), T(")", "p")] },
      { indent: 2, tokens: [T(".", "p"), T(w[3], "fn"), T("(", "p"), T(`"${j(w.slice(4))}"`, "str"), T(")", "p"), T(";", "p")] },
    ];
  }
  if (h === 2) {
    return [
      { indent: 1, tokens: [T(w[0], "id"), T(".", "p"), T(w[1], "fn"), T("(", "p")] },
      { indent: 2, tokens: [T(`"${j(w.slice(2))}"`, "str"), T(",", "p")] },
      { indent: 1, tokens: [T(")", "p"), T(";", "p")] },
    ];
  }
  if (h === 3) {
    if (w.length >= 6) {
      return [
        { indent: 1, tokens: [T("let", "kw"), T(" ", "plain"), T(j(w.slice(0, 2)), "id"), T(" =", "p")] },
        { indent: 2, tokens: [T(`"${w.slice(2).join(" ")}"`, "str"), T(";", "p")] },
      ];
    }
    return [
      {
        indent: 1,
        tokens: [T("let", "kw"), T(" ", "plain"), T(j(w.slice(0, 2)), "id"), T(" = ", "p"), T(`"${w.slice(2).join(" ")}"`, "str"), T(";", "p")],
      },
    ];
  }
  if (h === 4 && w.length >= 4) {
    if (w.length >= 6) {
      return [
        { indent: 1, tokens: [T(w[0], "id"), T(".", "p"), T(w[1], "fn"), T("(", "p"), T(j(w.slice(2, 4)), "id"), T(")", "p")] },
        { indent: 2, tokens: [T(".", "p"), T(w[4], "fn"), T("(", "p"), T(j(w.slice(5)), "id"), T(").", "p"), T("await", "kw"), T(";", "p")] },
      ];
    }
    return [
      {
        indent: 1,
        tokens: [
          T(w[0], "id"), T(".", "p"), T(w[1], "fn"), T("(", "p"), T(j(w.slice(2)), "id"), T(")", "p"),
          T(".", "p"), T("await", "kw"), T(";", "p"),
        ],
      },
    ];
  }
  if (h === 5 && w.length >= 4) {
    return [
      { indent: 1, tokens: [T("if", "kw"), T(" ", "plain"), T(w[0], "id"), T(".", "p"), T(w[1], "fn"), T("() {", "p")] },
      { indent: 2, tokens: [T(w[2], "fn"), T("(", "p"), T(`"${w.slice(3).join(" ")}"`, "str"), T(");", "p")] },
      { indent: 1, tokens: [T("}", "p")] },
    ];
  }
  if (h === 6 && w.length >= 4) {
    return [
      {
        indent: 1,
        tokens: [
          T("match", "kw"), T(" ", "plain"), T(w[0], "id"), T(" { ", "p"),
          T(w[1], "type"), T(" => ", "p"), T(j(w.slice(2)), "fn"), T("() }", "p"),
        ],
      },
    ];
  }
  if (h === 7 && w.length >= 4) {
    if (w.length >= 6) {
      return [
        { indent: 1, tokens: [T("emit!", "type"), T("(", "p"), T(w[0], "id"), T(",", "p")] },
        { indent: 2, tokens: [T(`"${w.slice(1).join(" ")}"`, "str"), T(");", "p")] },
      ];
    }
    return [
      {
        indent: 1,
        tokens: [
          T("emit!", "type"), T("(", "p"), T(w[0], "id"), T(", ", "p"),
          T(`"${w.slice(1).join(" ")}"`, "str"), T(");", "p"),
        ],
      },
    ];
  }
  if (h === 8 && w.length >= 5) {
    if (w.length >= 6) {
      return [
        { indent: 1, tokens: [T("return", "kw"), T(" ", "plain"), T("Ok", "type"), T("(", "p"), T(w[0], "id"), T(".", "p"), T(w[1], "fn"), T("(", "p")] },
        { indent: 2, tokens: [T(`"${w.slice(2).join(" ")}"`, "str"), T("));", "p")] },
      ];
    }
    return [
      {
        indent: 1,
        tokens: [
          T("return", "kw"), T(" ", "plain"), T("Ok", "type"), T("(", "p"),
          T(w[0], "id"), T(".", "p"), T(w[1], "fn"), T("(", "p"), T(j(w.slice(2)), "id"), T("));", "p"),
        ],
      },
    ];
  }
  if (h === 9 && w.length >= 4) {
    if (w.length >= 6) {
      return [
        { indent: 1, tokens: [T("const", "kw"), T(" ", "plain"), T(w[0].toUpperCase(), "type"), T(": ", "p"), T("str", "type"), T(" =", "p")] },
        { indent: 2, tokens: [T(`"${w.slice(1).join(" ")}"`, "str"), T(";", "p")] },
      ];
    }
    return [
      {
        indent: 1,
        tokens: [
          T("const", "kw"), T(" ", "plain"), T(w[0].toUpperCase(), "type"), T(": ", "p"),
          T("str", "type"), T(" = ", "p"), T(`"${w.slice(1).join(" ")}"`, "str"), T(";", "p"),
        ],
      },
    ];
  }

  const methodWords = w.length >= 5 ? 2 : 1;
  const method = w.slice(1, 1 + methodWords);
  const rest = w.slice(1 + methodWords);
  return [
    {
      indent: 1,
      tokens: [T(w[0], "id"), T(".", "p"), T(j(method), "fn"), T("(", "p"), T(j(rest), "id"), T(")", "p"), T(";", "p")],
    },
  ];
}

function buildScript({ lyrics, title, artist, durationSec, template = "1" }) {
  const tplRaw = String(template || "1").toLowerCase();
  const isIde = tplRaw === "4" || tplRaw === "ide";
  const fnName = asciiWords(title).slice(0, 5).join("_") || "lyrics";
  const comment = `// ${[toDisplay(title), toDisplay(artist)].filter(Boolean).join(" - ")}`.slice(0, 60);
  const lines = isIde
    ? [
        { header: true, indent: 0, tokens: [T(`"use client"`, "str"), T(";", "p")] },
        { header: true, indent: 0, tokens: [T("import", "kw"), T(" { useEffect, useState } ", "p"), T("from", "kw"), T(" ", "plain"), T(`"react"`, "str"), T(";", "p")] },
        { header: true, indent: 0, tokens: [T("import", "kw"), T(" { syncChorus } ", "p"), T("from", "kw"), T(" ", "plain"), T(`"@/lib/timing"`, "str"), T(";", "p")] },
        { header: true, indent: 0, tokens: [T("// Chorus vocal progression - synced to beat", "cm")] },
        { header: true, indent: 0, tokens: [T("export", "kw"), T(" ", "plain"), T("function", "kw"), T(" ", "plain"), T(fnName, "fn"), T("() {", "p")] },
      ]
    : [
        { header: true, indent: 0, tokens: [T("use", "kw"), T(" lyrics::{", "p"), T("Song", "type"), T(", ", "p"), T("Artist", "type"), T("};", "p")] },
        { header: true, indent: 0, tokens: [T(comment, "cm")] },
        {
          header: true,
          indent: 0,
          tokens: [
            T("async", "kw"), T(" ", "plain"), T("fn", "kw"), T(" ", "plain"), T(fnName, "fn"), T("()", "p"),
            T(" -> ", "p"), T("Result", "type"), T("<()> {", "p"),
          ],
        },
      ];



  const zoomEnd = durationSec - 0.3;
  const plannedZoom = clamp(durationSec * 0.07, 1.0, 1.8);
  const plannedZoomStart = Math.max(0.5, zoomEnd - plannedZoom);
  const typingDeadline = plannedZoomStart - 0.4;

  const entries = [];
  for (let idx = 0; idx < lyrics.length; idx += 1) {
    const lyric = lyrics[idx];
    const code = lyricToCode(lyric.text, idx);
    if (!code.length) continue;
    const first = lines.length;
    for (const line of code) lines.push({ header: false, ...line });
    const total = code.reduce((n, l) => n + l.tokens.reduce((c, t) => c + t.text.length, 0), 0);
    const gap = Math.max(0.25, lyric.end - lyric.start);

    let typeSeconds = clamp(gap * 0.85, Math.min(0.6, gap * 0.92), 6);
    if (lyric.start + typeSeconds > typingDeadline) {
      typeSeconds = Math.max(0.35, Math.min(typeSeconds, typingDeadline - lyric.start));
    }
    entries.push({ first, last: lines.length - 1, total, start: lyric.start, typeSeconds });
  }

  const closeIndex = lines.length;
  lines.push({ header: false, indent: 0, tokens: [T("}", "p")] });
  const lastDone = entries.length ? Math.max(...entries.map((e) => e.start + e.typeSeconds)) : 0;

  for (const line of lines) {
    line.text = line.tokens.map((t) => t.text).join("");
    line.length = line.text.length;
  }

  const enterTimes = lines.map(() => -Infinity);
  const linePacing = lines.map(() => ({ typeSeconds: 2.0, charsPerSec: 16 }));
  for (const entry of entries) {
    let offset = 0;
    const cps = entry.total / Math.max(0.25, entry.typeSeconds);
    for (let L = entry.first; L <= entry.last; L += 1) {
      enterTimes[L] = entry.start + entry.typeSeconds * (offset / entry.total);
      linePacing[L] = { typeSeconds: entry.typeSeconds, charsPerSec: cps };
      offset += lines[L].length;
    }
  }
  const closeTime = Math.max(lastDone + 0.15, plannedZoomStart - 0.3);
  const zoomStart = Math.max(closeTime + 0.3, plannedZoomStart);
  const zoomSeconds = Math.max(0.6, zoomEnd - zoomStart);
  enterTimes[closeIndex] = closeTime;

  return { lines, entries, enterTimes, linePacing, closeIndex, closeTime, zoomStart, zoomSeconds, durationSec, title, artist, fnName,
    lyricLines: lyrics.map((l) => ({ text: toDisplay(l.text), start: l.start, end: l.end })).filter((l) => l.text) };
}

function revealedAt(script, t) {
  const { lines, entries, closeIndex, closeTime } = script;
  const revealed = lines.map((l) => (l.header ? l.length : 0));
  for (const entry of entries) {
    if (t < entry.start) continue;
    const progress = clamp((t - entry.start) / entry.typeSeconds, 0, 1);
    let remaining = Math.min(entry.total, 1 + Math.floor(progress * entry.total));
    for (let L = entry.first; L <= entry.last && remaining > 0; L += 1) {
      revealed[L] = Math.min(lines[L].length, remaining);
      remaining -= revealed[L];
    }
  }
  revealed[closeIndex] = t >= closeTime ? 1 : 0;
  return revealed;
}

function activeLineAt(script, t) {
  let active = 0;
  for (let L = 0; L < script.lines.length; L += 1) {
    if (script.enterTimes[L] <= t) active = L;
  }
  return active;
}

function rgba(hex, alpha) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

function lerpColor(hexA, hexB, t) {
  const a = parseInt(hexA.slice(1), 16);
  const b = parseInt(hexB.slice(1), 16);
  const r = Math.round(lerp((a >> 16) & 255, (b >> 16) & 255, t));
  const g = Math.round(lerp((a >> 8) & 255, (b >> 8) & 255, t));
  const bl = Math.round(lerp(a & 255, b & 255, t));
  return `rgb(${r},${g},${bl})`;
}

const smoothstep = (t) => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};
const smootherstep = (t) => {
  const x = clamp(t, 0, 1);
  return x * x * x * (x * (x * 6 - 15) + 10);
};

class Smoother {
  constructor(value = 0) {
    this.x = value;
    this.v = 0;
  }
  snap(value) {
    this.x = value;
    this.v = 0;
    return value;
  }
  update(target, smoothTime, dt) {
    const st = Math.max(0.0001, smoothTime);
    const omega = 2 / st;
    const k = omega * dt;
    const decay = 1 / (1 + k + 0.48 * k * k + 0.235 * k * k * k);
    const change = this.x - target;
    const temp = (this.v + omega * change) * dt;
    this.v = (this.v - omega * temp) * decay;
    let out = target + (change + temp) * decay;
    if (target - this.x > 0 === out > target) {
      out = target;
      this.v = 0;
    }
    this.x = out;
    return out;
  }
}

class Follower {
  constructor(value = 0) {
    this.x = value;
  }
  update(target, attack, release, dt) {
    const tau = Math.max(1e-4, target > this.x ? attack : release);
    this.x += (target - this.x) * (1 - Math.exp(-dt / tau));
    return this.x;
  }
}

function toDisplay(text, fallback = "") {
  const s = String(text ?? "")
    .replace(/[\u2018\u2019\u201A\u2032`]/g, "'")
    .replace(/[\u201C\u201D\u201E\u2033]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/[\u00B7\u2022\u2027\u2219]/g, "|")
    .replace(/[^\x20-\x7E\u00C0-\u017F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return s || fallback;
}

function asciiWords(text) {
  return slug(text)
    .split(" ")
    .map((w) => w.replace(/[^a-z0-9\u00DF-\u00FF\u0100-\u017F]/g, ""))
    .filter(Boolean);
}

function rr(ctx, x, y, w, h, r) {
  const rad = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function makeFitter(ctx) {
  const cache = new Map();
  return (font, text, maxW) => {
    const key = `${font}|${maxW}|${text}`;
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    ctx.font = font;
    let s = String(text);
    if (ctx.measureText(s).width > maxW) {
      while (s.length > 1 && ctx.measureText(`${s}...`).width > maxW) s = s.slice(0, -1);
      s = `${s.trimEnd()}...`;
    }
    if (cache.size > 400) cache.clear();
    cache.set(key, s);
    return s;
  };
}

function iconCheck(ctx, x, y, s, color, lw = 2.4) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(x - s * 0.42, y + s * 0.02);
  ctx.lineTo(x - s * 0.1, y + s * 0.34);
  ctx.lineTo(x + s * 0.46, y - s * 0.34);
  ctx.stroke();
  ctx.restore();
}
function iconCross(ctx, x, y, s, color, lw = 2) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x - s * 0.35, y - s * 0.35);
  ctx.lineTo(x + s * 0.35, y + s * 0.35);
  ctx.moveTo(x + s * 0.35, y - s * 0.35);
  ctx.lineTo(x - s * 0.35, y + s * 0.35);
  ctx.stroke();
  ctx.restore();
}
function iconChevron(ctx, x, y, s, color, dir = "r", lw = 2) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  if (dir === "d") {
    ctx.moveTo(x - s * 0.35, y - s * 0.18);
    ctx.lineTo(x, y + s * 0.18);
    ctx.lineTo(x + s * 0.35, y - s * 0.18);
  } else {
    ctx.moveTo(x - s * 0.18, y - s * 0.35);
    ctx.lineTo(x + s * 0.18, y);
    ctx.lineTo(x - s * 0.18, y + s * 0.35);
  }
  ctx.stroke();
  ctx.restore();
}
function iconTriangle(ctx, x, y, s, color) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y - s * 0.5);
  ctx.lineTo(x + s * 0.5, y + s * 0.4);
  ctx.lineTo(x - s * 0.5, y + s * 0.4);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}
function iconRing(ctx, x, y, r, color, lw = 2) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function rgbToRgba(rgbStr, alpha) {
  return String(rgbStr).replace(/^rgb\(/, "rgba(").replace(/\)$/, `,${alpha})`);
}

function energyToPalette(energy) {
  const e = clamp(energy, 0, 1);
  const stops = [
    { bg: "#071126", accent: "#38bdf8", glow: "#0284c7", caret: "#38bdf8" },
    { bg: "#180d2e", accent: "#a855f7", glow: "#9333ea", caret: "#c084fc" },
    { bg: "#2b0916", accent: "#fb7185", glow: "#f97316", caret: "#fbbf24" },
  ];
  const pos = e * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(pos));
  const k = smoothstep(pos - i);
  const a = stops[i];
  const b = stops[i + 1];
  return {
    bg: lerpColor(a.bg, b.bg, k),
    accent: lerpColor(a.accent, b.accent, k),
    glow: lerpColor(a.glow, b.glow, k),
    caret: lerpColor(a.caret, b.caret, k),
  };
}

function extractAudioEnvelope(audioPath, startSec, durationSec, fps = FPS) {
  const { execFileSync } = require("child_process");
  const sampleRate = 8000;
  try {
    const raw = execFileSync(
      "ffmpeg",
      [
        "-hide_banner", "-loglevel", "error",
        "-ss", String(startSec), "-t", String(durationSec), "-i", audioPath,
        "-ac", "1", "-ar", String(sampleRate), "-f", "s16le", "pipe:1",
      ],
      { maxBuffer: 128 * 1024 * 1024 },
    );
    const totalSamples = Math.floor(raw.length / 2);
    const totalFrames = Math.max(1, Math.round(durationSec * fps));
    const hop = sampleRate / fps;
    const rms = new Array(totalFrames).fill(0);
    for (let f = 0; f < totalFrames; f += 1) {
      const center = f * hop;
      const from = Math.max(0, Math.floor(center - hop));
      const to = Math.min(totalSamples, Math.ceil(center + hop));
      let sum = 0;
      for (let s = from; s < to; s += 1) {
        const v = raw.readInt16LE(s * 2) / 32768;
        sum += v * v;
      }
      rms[f] = to > from ? Math.sqrt(sum / (to - from)) : 0;
    }
    const sorted = [...rms].sort((a, b) => a - b);
    const ref = Math.max(1e-5, sorted[Math.floor(sorted.length * 0.95)] || sorted[sorted.length - 1] || 1e-5);
    const norm = rms.map((r) => Math.pow(clamp(r / ref, 0, 1), 0.85));


    let level = 0;
    const follow = norm.map((n) => {
      level += (n - level) * (n > level ? 0.38 : 0.1);
      return level;
    });
    return follow.map((_, i) => {
      let acc = 0;
      let wsum = 0;
      for (let k = -2; k <= 2; k += 1) {
        const w = 3 - Math.abs(k);
        const v = follow[clamp(i + k, 0, follow.length - 1)];
        acc += v * w;
        wsum += w;
      }
      return acc / wsum;
    });
  } catch (_) {
    return [];
  }
}

function createIdeRenderer(ctx, script, { width, height, titleText, wmText }) {
  const { lines, durationSec } = script;
  const zoomStart = script.zoomStart;
  const zoomDur = script.zoomSeconds;
  const fit = makeFitter(ctx);

  const cleanWinTitle =
    titleText
      .replace(/\s*\|.*$/, "")
      .replace(/\(.*?\)|\[.*?\]/g, " ")
      .replace(/^.+?\s+[-]\s+/, "")
      .trim() || titleText;
  const fnName = asciiWords(cleanWinTitle).slice(0, 4).join("_") || "lyrics";
  const tsFile = `${fnName.slice(0, 20)}.ts`;


  const winW = 704;
  const winH = 1168;
  const topBarH = 40;
  const tabBarH = 44;
  const crumbH = 30;
  const actW = 46;
  const gutterColW = 66;
  const statusH = 28;
  const termH = 304;
  const edX = actW;
  const edY = topBarH + tabBarH + crumbH;
  const edW = winW - actW;
  const edH = winH - edY - termH - statusH;
  const termY = winH - statusH - termH;
  const fontSize = 28;
  const lineH = 50;
  const codeFont = `600 ${fontSize}px ${FONT_FAMILY}`;
  const uiFont = (w, px) => `${w} ${px}px ${FONT_FAMILY}`;

  ctx.font = codeFont;
  const charW = ctx.measureText("M").width || 17;
  const codeLeft = edX + gutterColW;
  const codeW = edW - gutterColW;
  const visW = codeW - 28;
  const anchorLines = Math.max(3, Math.floor((edH * 0.58) / lineH));

  const COL = {
    fn: "#dcdcaa", id: "#9cdcfe", str: "#ce9178", p: "#d4d4d4",
    kw: "#c586c0", type: "#4ec9b0", cm: "#6a9955", plain: "#d4d4d4",
  };


  const termItems = [
    { at: 0.15, kind: "brand", text: "Next.js 14.2.35" },
    { at: 0.35, kind: "dim", text: "- Local:        http://localhost:3000" },
    { at: 0.55, kind: "dim", text: "- Environments: .env.local" },
    { at: 0.85, kind: "ok", text: "Starting..." },
    { at: 1.3, kind: "ok", text: "Ready in 2.4s" },
  ];
  for (const en of script.entries) {
    const ms = 38 + (hashString(`${en.first}:${en.start.toFixed(2)}`) % 170);
    const rng = en.first === en.last ? `${en.first + 1}` : `${en.first + 1}-${en.last + 1}`;
    termItems.push({
      at: Math.max(1.4, en.start),
      doneAt: Math.max(1.4, en.start) + Math.max(0.25, en.typeSeconds) + 0.1,
      warn: `Compiling /studio/${fnName} (L${rng}) ...`,
      ok: `Compiled L${rng} in ${ms}ms`,
    });
  }
  termItems.push({ at: script.closeTime, kind: "ok", text: "Compiled successfully | 0 errors" });
  termItems.sort((a, b) => a.at - b.at);

  const camLine = new Smoother(0);
  const camX = new Smoother(0);
  let started = false;

  function drawFrame(t, dt = 1 / FPS) {
    const revealed = revealedAt(script, t);
    const active = activeLineAt(script, t);
    const line = lines[active];
    const typing = revealed[active] < line.length;
    const pace = script.linePacing?.[active] || { typeSeconds: 2.0, charsPerSec: 16 };

    if (!started) {
      camLine.snap(active);
      camX.snap(0);
      started = true;
    }
    const cl = camLine.update(active, clamp(0.26 + pace.typeSeconds * 0.02, 0.28, 0.42), dt);

    const caretChars = line.indent * 2 + revealed[active];
    const caretXw = caretChars * charW;
    const lead = typing ? Math.min(line.length - revealed[active], pace.charsPerSec * 0.35) * charW : 0;
    const minX = caretXw + lead - visW * 0.72;
    const maxX = Math.max(minX, caretXw - visW * 0.25);
    const wanted = Math.max(0, clamp(camX.x, minX, maxX));
    let cxs = camX.update(wanted, camX.x < minX ? 0.12 : 0.4, dt);
    cxs = Math.max(0, cxs, caretXw - visW * 0.92);
    camX.x = cxs;


    const zin = smootherstep(t / 0.9);
    const zout = t > zoomStart ? smootherstep((t - zoomStart) / zoomDur) : 0;
    const fullZoom = Math.min(width / (winW + 6), height / (winH + 30));
    const zoom = lerp(lerp(fullZoom * 0.76, fullZoom, zin), fullZoom * 0.8, zout);
    const shiftY = (1 - zin) * 26 - zout * 18;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.shadowColor = "rgba(0,0,0,0)";
    ctx.shadowBlur = 0;
    const bg = ctx.createRadialGradient(width / 2, height * 0.45, 40, width / 2, height / 2, height * 0.8);
    bg.addColorStop(0, "#0a0f1c");
    bg.addColorStop(1, "#000000");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.translate(width / 2, height / 2 + shiftY);
    ctx.scale(zoom, zoom);
    ctx.translate(-winW / 2, -winH / 2);


    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.7)";
    ctx.shadowBlur = 44;
    ctx.shadowOffsetY = 14;
    ctx.fillStyle = "#0c0e14";
    rr(ctx, 0, 0, winW, winH, 16);
    ctx.fill();
    ctx.restore();

    ctx.save();
    rr(ctx, 0, 0, winW, winH, 16);
    ctx.clip();
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";


    ctx.fillStyle = "#18181b";
    ctx.fillRect(0, 0, winW, topBarH);
    ctx.fillStyle = "#27272a";
    ctx.fillRect(0, topBarH - 1, winW, 1);
    ["#ef4444", "#eab308", "#22c55e"].forEach((c, i) => {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.arc(22 + i * 20, topBarH / 2, 5.5, 0, Math.PI * 2);
      ctx.fill();
    });
    const winHeader = fit(uiFont(600, 14), [`${tsFile} - Antigravity IDE`, wmText].filter(Boolean).join("  |  "), winW - 190);
    ctx.font = uiFont(600, 14);
    ctx.fillStyle = "#a1a1aa";
    ctx.fillText(winHeader, (winW - ctx.measureText(winHeader).width) / 2, topBarH / 2 + 1);


    ctx.fillStyle = "#101219";
    ctx.fillRect(0, topBarH, actW, winH - topBarH - statusH);
    ctx.fillStyle = "#27272a";
    ctx.fillRect(actW - 1, topBarH, 1, winH - topBarH - statusH);
    ctx.fillStyle = "#3b82f6";
    ctx.fillRect(0, topBarH + 14, 3, 34);
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 2;
    rr(ctx, 14, topBarH + 22, 14, 18, 2);
    ctx.stroke();
    rr(ctx, 19, topBarH + 17, 14, 18, 2);
    ctx.stroke();
    ctx.strokeStyle = "#71717a";
    ctx.beginPath();
    ctx.arc(22, topBarH + 82, 7, 0, Math.PI * 2);
    ctx.moveTo(27, topBarH + 87);
    ctx.lineTo(33, topBarH + 93);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(17, topBarH + 130, 3, 0, Math.PI * 2);
    ctx.arc(29, topBarH + 120, 3, 0, Math.PI * 2);
    ctx.arc(29, topBarH + 140, 3, 0, Math.PI * 2);
    ctx.moveTo(17, topBarH + 127);
    ctx.lineTo(17, topBarH + 120);
    ctx.lineTo(26, topBarH + 120);
    ctx.moveTo(26, topBarH + 140);
    ctx.lineTo(17, topBarH + 134);
    ctx.stroke();


    ctx.fillStyle = "#14161d";
    ctx.fillRect(edX, topBarH, edW, tabBarH);
    ctx.fillStyle = "#27272a";
    ctx.fillRect(edX, topBarH + tabBarH - 1, edW, 1);
    const tabFile = fit(uiFont(500, 15), tsFile, 190);
    ctx.font = uiFont(500, 15);
    const tabW = ctx.measureText(tabFile).width + 76;
    ctx.fillStyle = "#0c0e14";
    ctx.fillRect(edX, topBarH, tabW, tabBarH);
    ctx.fillStyle = "#3b82f6";
    ctx.fillRect(edX, topBarH, tabW, 2.5);
    ctx.font = uiFont(700, 12);
    ctx.fillStyle = "#38bdf8";
    ctx.fillText("TS", edX + 14, topBarH + tabBarH / 2 + 1);
    ctx.font = uiFont(500, 15);
    ctx.fillStyle = "#f8fafc";
    ctx.fillText(tabFile, edX + 42, topBarH + tabBarH / 2 + 1);
    iconCross(ctx, edX + tabW - 20, topBarH + tabBarH / 2, 12, "#71717a", 1.8);
    ctx.font = uiFont(700, 12);
    ctx.fillStyle = "#38bdf8";
    ctx.fillText("TSX", edX + tabW + 16, topBarH + tabBarH / 2 + 1);
    ctx.font = uiFont(500, 15);
    ctx.fillStyle = "#71717a";
    ctx.fillText("page.tsx", edX + tabW + 50, topBarH + tabBarH / 2 + 1);


    const crumbY = topBarH + tabBarH;
    ctx.fillStyle = "#0c0e14";
    ctx.fillRect(edX, crumbY, edW, crumbH);
    ctx.fillStyle = "#1e2029";
    ctx.fillRect(edX, crumbY + crumbH - 1, edW, 1);
    ctx.font = uiFont(500, 13);
    ctx.fillStyle = "#8b8b95";
    let bx = edX + 16;
    for (const seg of ["src", "app", "studio", fit(uiFont(500, 13), tsFile, 170), `${fnName.slice(0, 18)}()`]) {
      const sw = ctx.measureText(seg).width;
      if (bx + sw + 30 > winW - 10) break;
      ctx.fillText(seg, bx, crumbY + crumbH / 2 + 1);
      bx += sw + 16;
      iconChevron(ctx, bx - 4, crumbY + crumbH / 2, 11, "#52525b", "r", 1.6);
      bx += 12;
    }


    ctx.fillStyle = "#0c0e14";
    ctx.fillRect(edX, edY, edW, edH);
    const scrollY = Math.max(0, (cl - anchorLines) * lineH);
    const lineCY = (L) => edY + 32 + L * lineH - scrollY;
    const activeBandY = lineCY(active) - lineH / 2;

    ctx.save();
    ctx.beginPath();
    ctx.rect(edX, edY, edW, edH);
    ctx.clip();
    ctx.fillStyle = "rgba(59,130,246,0.11)";
    ctx.fillRect(edX, activeBandY, edW, lineH);
    ctx.fillStyle = "rgba(96,165,250,0.35)";
    ctx.fillRect(edX, activeBandY, 3, lineH);


    ctx.save();
    ctx.beginPath();
    ctx.rect(codeLeft, edY, codeW, edH);
    ctx.clip();
    const originX = codeLeft + 14 - cxs;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.font = codeFont;
    for (let L = 0; L < lines.length; L += 1) {
      if (revealed[L] <= 0) continue;
      const ly = lineCY(L);
      if (ly < edY - lineH || ly > edY + edH + lineH) continue;
      const d = Math.abs(L - cl);
      ctx.globalAlpha = L === active ? 1 : clamp(0.86 - d * 0.035, 0.55, 0.86);
      let tx = originX + lines[L].indent * 2 * charW;
      let left = revealed[L];
      for (const tok of lines[L].tokens) {
        if (left <= 0) break;
        const shown = tok.text.slice(0, left);
        left -= shown.length;
        ctx.fillStyle = COL[tok.type] || COL.plain;
        ctx.fillText(shown, tx, ly);
        tx += shown.length * charW;
      }
    }
    ctx.globalAlpha = 1;

    const blinkOn = typing || Math.floor(t * 2) % 2 === 0;
    if (blinkOn) {
      const cx = originX + caretChars * charW + 1;
      ctx.fillStyle = "#ffffff";
      ctx.shadowColor = "rgba(255,255,255,0.55)";
      ctx.shadowBlur = 8;
      ctx.fillRect(cx, lineCY(active) - fontSize * 0.52, 3, fontSize * 1.04);
      ctx.shadowBlur = 0;
      ctx.shadowColor = "rgba(0,0,0,0)";
    }
    ctx.restore();


    const fadeL = ctx.createLinearGradient(codeLeft, 0, codeLeft + 22, 0);
    fadeL.addColorStop(0, "rgba(12,14,20,1)");
    fadeL.addColorStop(1, "rgba(12,14,20,0)");
    ctx.fillStyle = fadeL;
    ctx.fillRect(codeLeft, edY, 22, edH);
    const fadeR = ctx.createLinearGradient(edX + edW - 26, 0, edX + edW, 0);
    fadeR.addColorStop(0, "rgba(12,14,20,0)");
    fadeR.addColorStop(1, "rgba(12,14,20,1)");
    ctx.fillStyle = fadeR;
    ctx.fillRect(edX + edW - 26, edY, 26, edH);
    ctx.fillStyle = "rgba(59,130,246,0.11)";
    ctx.fillRect(codeLeft, activeBandY, 22, lineH);


    ctx.fillStyle = "#0c0e14";
    ctx.fillRect(edX, edY, gutterColW, edH);
    ctx.fillStyle = "rgba(59,130,246,0.11)";
    ctx.fillRect(edX, activeBandY, gutterColW, lineH);
    ctx.fillStyle = "#1e2029";
    ctx.fillRect(edX + gutterColW - 1, edY, 1, edH);
    ctx.textAlign = "right";
    ctx.font = uiFont(500, 18);
    for (let L = 0; L < lines.length; L += 1) {
      if (revealed[L] <= 0) continue;
      const ly = lineCY(L);
      if (ly < edY - lineH || ly > edY + edH + lineH) continue;
      ctx.fillStyle = L === active ? "#e2e8f0" : "#52525b";
      ctx.fillText(String(L + 1), edX + gutterColW - 16, ly);
    }
    ctx.textAlign = "left";
    ctx.restore();


    ctx.fillStyle = "#090b10";
    ctx.fillRect(edX, termY, edW, termH);
    ctx.fillStyle = "#27272a";
    ctx.fillRect(edX, termY, edW, 1);
    ctx.font = uiFont(700, 13);
    let tabX = edX + 18;
    for (const name of ["PROBLEMS", "OUTPUT", "TERMINAL", "PORTS"]) {
      const tw = ctx.measureText(name).width;
      const on = name === "TERMINAL";
      ctx.fillStyle = on ? "#f8fafc" : "#71717a";
      ctx.fillText(name, tabX, termY + 24);
      if (on) {
        ctx.fillStyle = "#3b82f6";
        ctx.fillRect(tabX, termY + 36, tw, 2);
      }
      tabX += tw + 26;
    }
    ctx.fillStyle = "#71717a";
    const nodeTag = "node";
    ctx.font = uiFont(500, 13);
    ctx.fillText(nodeTag, edX + edW - ctx.measureText(nodeTag).width - 16, termY + 24);

    const rowH = 25;
    const bodyY = termY + 62;
    const cap = Math.max(1, Math.floor((termH - 62 - 12) / rowH));
    const shown = termItems.filter((it) => it.at <= t).slice(-cap);
    ctx.save();
    ctx.beginPath();
    ctx.rect(edX, termY + 44, edW, termH - 44);
    ctx.clip();
    shown.forEach((it, idx) => {
      const appear = smoothstep((t - it.at) / 0.22);
      const y = bodyY + idx * rowH + (1 - appear) * 8;
      ctx.globalAlpha = appear;
      const done = it.doneAt === undefined || t >= it.doneAt;
      let text = it.text;
      let color = "#94a3b8";
      let x = edX + 22;
      if (it.kind === "brand") {
        iconTriangle(ctx, edX + 28, y, 11, "#f8fafc");
        color = "#f8fafc";
        x = edX + 46;
      } else if (it.kind === "ok" || (it.doneAt !== undefined && done)) {
        iconCheck(ctx, edX + 28, y, 12, "#4ade80", 2.2);
        color = "#4ade80";
        x = edX + 46;
        text = it.ok || it.text;
      } else if (it.doneAt !== undefined) {
        iconRing(ctx, edX + 28, y, 5, "#fbbf24", 2);
        color = "#fbbf24";
        x = edX + 46;
        text = it.warn;
      }
      ctx.font = uiFont(500, 16);
      ctx.fillStyle = color;
      ctx.fillText(fit(uiFont(500, 16), text, edW - (x - edX) - 16), x, y);
    });
    ctx.globalAlpha = 1;
    ctx.restore();


    ctx.fillStyle = "#1d4ed8";
    ctx.fillRect(0, winH - statusH, winW, statusH);
    ctx.font = uiFont(600, 13);
    ctx.fillStyle = "#e0e7ff";
    ctx.textAlign = "left";
    ctx.fillText("main  |  0 errors", 14, winH - statusH / 2 + 1);
    ctx.textAlign = "right";
    ctx.fillText(`Ln ${active + 1}, Col ${caretChars + 1}   UTF-8   TSX`, winW - 14, winH - statusH / 2 + 1);
    ctx.textAlign = "left";

    ctx.restore();
    ctx.strokeStyle = "#27272a";
    ctx.lineWidth = 2;
    rr(ctx, 0, 0, winW, winH, 16);
    ctx.stroke();
    ctx.restore();

    const fadeIn = t < 0.35 ? 1 - t / 0.35 : 0;
    const fadeOut = t > durationSec - 0.55 ? clamp((t - (durationSec - 0.55)) / 0.55, 0, 1) : 0;
    const fade = Math.max(fadeIn, fadeOut);
    if (fade > 0.001) {
      ctx.globalAlpha = fade;
      ctx.fillStyle = "#000000";
      ctx.fillRect(0, 0, width, height);
      ctx.globalAlpha = 1;
    }
  }

  return { drawFrame, charW, finalZoom: 1 };
}

const TYPE_FONT = '"Inter", "Arial Black", "Helvetica Neue", Arial, "Liberation Sans", "DejaVu Sans", sans-serif';
const TYPE_ACCENTS = ["#ff4d3d", "#ffd23f", "#3ddc97", "#5b8cff", "#ff6bd6", "#ff9f1c"];
const easeInCubic = (t) => t * t * t;
const easeOutBack = (t, s = 1.5) => {
  const x = clamp(t, 0, 1) - 1;
  return 1 + (s + 1) * x * x * x + s * x * x;
};

function createTypeRenderer(ctx, script, { width, height, titleText, artistText, wmText, audioEnvelope }) {
  const { durationSec } = script;
  const fit = makeFitter(ctx);
  const LEFT = 56;
  const MAXW = width - LEFT * 2 - 8;
  const CENTER_Y = height * 0.49;


  const raw = Array.isArray(script.lyricLines) ? script.lyricLines : [];
  const items = raw
    .map((l, i) => ({
      words: toDisplay(l.text).toUpperCase().split(" ").filter(Boolean),
      start: l.start,
      end: Math.min(durationSec, Math.max(l.end, l.start + 0.5)),
      accent: TYPE_ACCENTS[i % TYPE_ACCENTS.length],
    }))
    .filter((it) => it.words.length);
  items.forEach((it, i) => {
    it.idx = i;
    it.enter = Math.max(0, it.start - 0.14);
  });
  items.forEach((it, i) => {
    const nextEnter = i + 1 < items.length ? items[i + 1].enter : Infinity;
    const exitEnd = Math.max(it.enter + 0.5, Math.min(it.end, nextEnter));
    it.exitStart = Math.max(it.enter + 0.45, exitEnd - 0.2);
    it.exitDur = Math.max(0.1, exitEnd - it.exitStart);
    it.exitEnd = it.exitStart + it.exitDur;
    const span = Math.max(0.4, it.end - it.start) * 0.82;
    const weights = it.words.map((w) => w.length + 1);
    const total = weights.reduce((a, b) => a + b, 0);
    let acc = 0;
    it.wordTimes = weights.map((w) => {
      const wt = it.start + span * (acc / total);
      acc += w;
      return wt;
    });
  });


  function layoutWords(words, maxSize, maxBlockH) {
    const attempt = (size) => {
      ctx.font = `800 ${size}px ${TYPE_FONT}`;
      const space = ctx.measureText(" ").width;
      const rows = [];
      let row = { w: 0, words: [] };
      let ok = true;
      words.forEach((text, i) => {
        const ww = ctx.measureText(text).width;
        if (ww > MAXW) ok = false;
        if (row.words.length && row.w + space + ww > MAXW) {
          rows.push(row);
          row = { w: 0, words: [] };
        }
        const x = row.words.length ? row.w + space : 0;
        row.words.push({ text, i, w: ww, x });
        row.w = x + ww;
      });
      rows.push(row);
      return { ok, rows, size, lh: size * 1.04, blockH: rows.length * size * 1.04 };
    };
    for (let size = maxSize; size >= 44; size -= 4) {
      const r = attempt(size);
      if (r.ok && r.blockH <= maxBlockH && r.rows.length <= 5) return r;
    }
    ctx.font = `800 44px ${TYPE_FONT}`;
    const longest = Math.max(...words.map((w) => ctx.measureText(w).width));
    return attempt(Math.max(20, Math.floor((44 * MAXW) / Math.max(1, longest))));
  }
  const layoutOf = (it) => it.layout || (it.layout = layoutWords(it.words, 176, 640));
  const titleWords = toDisplay(titleText).toUpperCase().split(" ").filter(Boolean);
  const titleLayout = titleWords.length ? layoutWords(titleWords, 124, 520) : null;

  const pulse = new Follower(0.35);
  let started = false;
  const envAt = (t) => {
    if (!audioEnvelope || !audioEnvelope.length) return 0.4;
    const f = clamp(t * FPS, 0, audioEnvelope.length - 1);
    const i = Math.floor(f);
    return lerp(audioEnvelope[i], audioEnvelope[Math.min(audioEnvelope.length - 1, i + 1)], f - i);
  };

  function dirOf(idx) {
    return [[-110, 0], [0, 90], [110, 0], [0, -90]][idx % 4];
  }

  function drawItem(it, t, accent) {
    const lay = layoutOf(it);
    const enterP = easeOutCubic(clamp((t - it.enter) / 0.34, 0, 1));
    const exitP = easeInCubic(clamp((t - it.exitStart) / it.exitDur, 0, 1));
    const [dx, dy] = dirOf(it.idx);
    const ox = (1 - enterP) * dx + exitP * -dx * 0.45;
    const oy = (1 - enterP) * dy + exitP * -dy * 0.45;
    const alpha = enterP * (1 - exitP);
    if (alpha <= 0.003) return;
    const cur = it.wordTimes.reduce((c, wt, i) => (wt <= t ? i : c), -1);
    const top = CENTER_Y - lay.blockH / 2;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(ox, oy);
    ctx.textBaseline = "alphabetic";
    ctx.font = `800 ${lay.size}px ${TYPE_FONT}`;
    lay.rows.forEach((row, r) => {
      const base = top + r * lay.lh + lay.size * 0.82;
      for (const w of row.words) {
        const x = LEFT + w.x;
        const wt = it.wordTimes[w.i];
        const age = t - wt;
        if (age < 0) {

          ctx.lineWidth = Math.max(1.5, lay.size * 0.018);
          ctx.strokeStyle = "rgba(255,255,255,0.26)";
          ctx.lineJoin = "round";
          ctx.strokeText(w.text, x, base);
          continue;
        }
        const isCur = w.i === cur;
        if (isCur) {
          const bw = (w.w + 26) * easeOutCubic(clamp(age / 0.16, 0, 1));
          ctx.fillStyle = accent;
          rr(ctx, x - 13, base - lay.size * 0.84, bw, lay.size * 0.98, Math.min(10, lay.size * 0.08));
          ctx.fill();
          const pop = 0.9 + 0.1 * easeOutBack(age / 0.26);
          ctx.save();
          ctx.translate(x + w.w / 2, base - lay.size * 0.34);
          ctx.scale(pop, pop);
          ctx.fillStyle = "#0b0b0e";
          ctx.fillText(w.text, -w.w / 2, lay.size * 0.34);
          ctx.restore();
        } else {
          ctx.fillStyle = "#f5f5f7";
          ctx.fillText(w.text, x, base);
        }
      }
    });
    ctx.restore();
  }

  function drawSmall(text, y, alpha, label, accent) {
    if (!text || alpha <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.textBaseline = "alphabetic";
    const lf = `700 15px ${TYPE_FONT}`;
    ctx.font = lf;
    ctx.fillStyle = accent;
    ctx.fillText(label, LEFT, y - 30);
    const f = `700 28px ${TYPE_FONT}`;
    ctx.font = f;
    ctx.fillStyle = "rgba(245,245,247,0.5)";
    ctx.fillText(fit(f, text, MAXW), LEFT, y);
    ctx.restore();
  }

  function drawFrame(t, dt = 1 / FPS) {
    if (!started) {
      pulse.x = envAt(t);
      started = true;
    }
    const pulseE = pulse.update(envAt(t), 0.05, 0.22, dt);

    let curIdx = -1;
    for (let i = 0; i < items.length; i += 1) if (items[i].enter <= t) curIdx = i;
    const curItem = curIdx >= 0 ? items[curIdx] : null;
    const accent = (curItem || items[0] || { accent: TYPE_ACCENTS[0] }).accent;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.shadowColor = "rgba(0,0,0,0)";
    ctx.shadowBlur = 0;


    ctx.fillStyle = "#0b0b0e";
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = "rgba(255,255,255,0.045)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    const drift = (t * 6) % 80;
    for (let x = -drift; x < width; x += 80) {
      ctx.moveTo(Math.round(x) + 0.5, 0);
      ctx.lineTo(Math.round(x) + 0.5, height);
    }
    for (let y = 0; y < height; y += 80) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(width, y + 0.5);
    }
    ctx.stroke();
    const vg = ctx.createRadialGradient(width / 2, height / 2, height * 0.25, width / 2, height / 2, height * 0.8);
    vg.addColorStop(0, "rgba(0,0,0,0)");
    vg.addColorStop(1, "rgba(0,0,0,0.65)");
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, width, height);


    const counter = String((curIdx < 0 ? 1 : curIdx + 1)).padStart(2, "0");
    ctx.save();
    ctx.textBaseline = "alphabetic";
    ctx.font = `900 400px ${TYPE_FONT}`;
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(255,255,255,0.07)";
    ctx.lineJoin = "round";
    ctx.strokeText(counter, width - 24 - ctx.measureText(counter).width, height - 120);
    ctx.restore();


    const lineP = curItem ? clamp((t - curItem.enter) / 0.6, 0, 1) : 1;
    const scale = 1 + 0.012 * pulseE + (1 - easeOutCubic(lineP)) * 0.02;
    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.scale(scale, scale);
    ctx.translate(-width / 2, -height / 2);

    const firstEnter = items.length ? items[0].enter : Infinity;
    if (titleLayout && firstEnter > 0.9 && t < firstEnter) {

      const a = clamp(t / 0.35, 0, 1) * clamp((firstEnter - t) / 0.3, 0, 1);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.textBaseline = "alphabetic";
      ctx.font = `800 ${titleLayout.size}px ${TYPE_FONT}`;
      const top = CENTER_Y - titleLayout.blockH / 2 + (1 - a) * 24;
      titleLayout.rows.forEach((row, r) => {
        const base = top + r * titleLayout.lh + titleLayout.size * 0.82;
        for (const w of row.words) {
          ctx.fillStyle = "#f5f5f7";
          ctx.fillText(w.text, LEFT + w.x, base);
        }
      });
      if (artistText) {
        const af = `700 26px ${TYPE_FONT}`;
        ctx.font = af;
        ctx.fillStyle = accent;
        ctx.fillText(fit(af, artistText.toUpperCase(), MAXW), LEFT, top + titleLayout.blockH + 34);
      }
      ctx.restore();
    }

    if (curIdx > 0) drawItem(items[curIdx - 1], t, items[curIdx - 1].accent);
    if (curItem) drawItem(curItem, t, curItem.accent);


    if (curItem) {
      const vis = easeOutCubic(clamp((t - curItem.enter) / 0.34, 0, 1)) * (1 - easeInCubic(clamp((t - curItem.exitStart) / curItem.exitDur, 0, 1)));
      if (curIdx > 0) drawSmall(items[curIdx - 1].words.join(" "), 232, vis, "PREV", accent);
      if (curIdx + 1 < items.length) drawSmall(items[curIdx + 1].words.join(" "), height - 246, vis, "NEXT", accent);
    }
    ctx.restore();


    const prog = clamp(t / Math.max(0.1, durationSec), 0, 1);
    ctx.save();
    ctx.textBaseline = "alphabetic";
    const hf = `700 18px ${TYPE_FONT}`;
    ctx.font = hf;
    ctx.fillStyle = "rgba(245,245,247,0.86)";
    const counterTxt = `${String(Math.max(1, curIdx + 1)).padStart(2, "0")} / ${String(Math.max(1, items.length)).padStart(2, "0")}`;
    const cW = ctx.measureText(counterTxt).width;
    ctx.fillText(fit(hf, titleText.toUpperCase(), width - LEFT * 2 - cW - 30), LEFT, 74);
    ctx.fillStyle = accent;
    ctx.fillText(counterTxt, width - LEFT - cW, 74);
    ctx.fillStyle = "rgba(255,255,255,0.14)";
    ctx.fillRect(LEFT, 94, width - LEFT * 2, 2);
    ctx.fillStyle = accent;
    ctx.fillRect(LEFT, 94, (width - LEFT * 2) * prog, 2);

    const ff = `600 16px ${TYPE_FONT}`;
    ctx.font = ff;
    ctx.fillStyle = "rgba(245,245,247,0.55)";
    const timeTxt = `${formatClock(t)} / ${formatClock(durationSec)}`;
    const tW = ctx.measureText(timeTxt).width;
    ctx.fillText(fit(ff, (artistText || "SYNCED LYRICS").toUpperCase(), width - LEFT * 2 - tW - 30), LEFT, height - 74);
    ctx.fillText(timeTxt, width - LEFT - tW, height - 74);
    if (wmText) {
      const wf = `600 14px ${TYPE_FONT}`;
      ctx.font = wf;
      ctx.fillStyle = "rgba(245,245,247,0.4)";
      const wm = fit(wf, wmText, width - 112);
      ctx.fillText(wm, (width - ctx.measureText(wm).width) / 2, height - 40);
    }
    ctx.restore();

    const fadeCol = "#0b0b0e";
    if (t < 0.4) {
      ctx.globalAlpha = 1 - t / 0.4;
      ctx.fillStyle = fadeCol;
      ctx.fillRect(0, 0, width, height);
      ctx.globalAlpha = 1;
    } else if (t > durationSec - 0.6) {
      ctx.globalAlpha = clamp((t - (durationSec - 0.6)) / 0.6, 0, 1);
      ctx.fillStyle = fadeCol;
      ctx.fillRect(0, 0, width, height);
      ctx.globalAlpha = 1;
    }
  }

  return { drawFrame, charW: 0, finalZoom: 1 };
}

function colorA(color, alpha) {
  return String(color).startsWith("#") ? rgba(color, alpha) : rgbToRgba(color, alpha);
}

function createRenderer(ctx, script, options = {}) {
  const width = options.width || WIDTH;
  const height = options.height || HEIGHT;
  const blurEnabled = options.blur !== false;
  const templateRaw = String(options.template || options.ui || "1").toLowerCase();
  const tpl = templateRaw === "2" || templateRaw === "neon" ? 2 : templateRaw === "3" || templateRaw === "ember" ? 3 : templateRaw === "4" || templateRaw === "ide" ? 4 : templateRaw === "5" || templateRaw === "3d" ? 5 : templateRaw === "6" || templateRaw === "type" || templateRaw === "typo" || templateRaw === "typography" ? 6 : 1;
  const audioEnvelope = Array.isArray(options.audioEnvelope) ? options.audioEnvelope : [];
  const { lines, durationSec } = script;


  const titleText = toDisplay(script.title, "Lyrics Motion");
  const artistText = toDisplay(script.artist, "");
  const wmText = toDisplay(options.watermark ?? process.env.LYRICS_MOTION_WM ?? "", "");
  const fileSlug = `${asciiWords(titleText).slice(0, 4).join("_") || "lyrics"}.js`;

  if (tpl === 4) return createIdeRenderer(ctx, script, { width, height, titleText, wmText });
  if (tpl === 6) return createTypeRenderer(ctx, script, { width, height, titleText, artistText, wmText, audioEnvelope });

  const zoomStart = Number.isFinite(script.zoomStart) ? script.zoomStart : durationSec - script.zoomSeconds;
  const zoomDur = Math.max(0.4, script.zoomSeconds);
  const fit = makeFitter(ctx);


  ctx.font = `bold ${FONT_SIZE}px ${FONT_FAMILY}`;
  const charW = ctx.measureText("M").width || FONT_SIZE * 0.6;
  const NUM_SIZE = 30;
  const numFont = `600 ${NUM_SIZE}px ${FONT_FAMILY}`;
  ctx.font = numFont;
  const numCharW = ctx.measureText("0").width || NUM_SIZE * 0.6;
  const digits = Math.max(2, String(lines.length).length);
  const numW = digits * numCharW;
  const gutterW = Math.round(numW + 50);
  const textX = (chars) => PAD_X + gutterW + chars * charW;
  const lineY = (L) => L * LINE_H;
  const maxChars = Math.max(...lines.map((l) => l.indent * 4 + l.length));
  const docW = PAD_X * 2 + gutterW + maxChars * charW;
  const finalZoom = Math.min((width * 0.9) / docW, (height * 0.78) / (lines.length * LINE_H), 0.6);

  const allFnSet = new Set();
  for (const line of lines) for (const tok of line.tokens) if (tok.type === "fn") allFnSet.add(tok.text);
  const allFnWords = [...allFnSet];


  const THEME = {
    1: { band: "rgba(122,162,247,0.10)", edge: "rgba(187,154,247,0.35)", bar: "#bb9af7", caret: "#9ece6a", caretW: 7, glow: "rgba(158,206,106,0.85)", numOn: "#7aa2f7", numOff: "#414868", panel: "rgba(5,7,13,0.70)", popup: "rgba(122,162,247,0.32)" },
    2: { band: "rgba(255,46,99,0.09)", edge: "rgba(255,46,99,0.35)", bar: "#ff2e63", caret: "#ff2e63", caretW: 12, glow: "#ff2e63", numOn: "#ff6b8e", numOff: "#4d3a47", panel: "rgba(4,5,9,0.74)", popup: "rgba(255,46,99,0.32)" },
    3: { band: "rgba(251,191,36,0.10)", edge: "rgba(251,191,36,0.38)", bar: "#fbbf24", caret: "#fbbf24", caretW: 12, glow: "#fbbf24", numOn: "#fbbf24", numOff: "#6e5430", panel: "rgba(10,6,3,0.62)", popup: "rgba(251,191,36,0.34)" },
    5: { band: "rgba(122,162,247,0.10)", edge: "rgba(187,154,247,0.35)", bar: "#bb9af7", caret: "#bb9af7", caretW: 8, glow: "#bb9af7", numOn: "#c0caf5", numOff: "#3d4468", panel: "rgba(4,6,12,0.72)", popup: "rgba(122,162,247,0.32)" },
  }[tpl];


  const win = { x: 28, y: 206, w: width - 56, h: height - 206 - 150, hdr: 52, r: 24 };
  const VIEW = tpl === 3
    ? {
        left: win.x + 14, right: win.x + win.w - 14, top: win.y + win.hdr + 8, bottom: win.y + win.h - 14,
        margin: 12, caretFrac: 0.8, loFrac: 0.3, baseZoom: 0.64, minZoom: 0.46, rot: 0, anchor: 0.6,
        safeTop: win.y + win.hdr + 8, safeBottom: win.y + win.h - 14,
      }
    : {
        left: 0, right: width, top: -80, bottom: height + 80,
        margin: 18, caretFrac: 0.78, loFrac: 0.28, baseZoom: 1, minZoom: 0.46, rot: ROTATION, anchor: ANCHOR_Y,
        safeTop: 250, safeBottom: height - 170,
      };
  const viewW = VIEW.right - VIEW.left;


  const bgGradient = ctx.createRadialGradient(width / 2, height * 0.44, 60, width / 2, height * 0.5, height * 0.85);
  if (tpl === 2) {
    bgGradient.addColorStop(0, "#0d121c"); bgGradient.addColorStop(0.55, "#05070b"); bgGradient.addColorStop(1, "#010203");
  } else if (tpl === 3) {
    bgGradient.addColorStop(0, "#1d1208"); bgGradient.addColorStop(0.55, "#0c0704"); bgGradient.addColorStop(1, "#020101");
  } else {
    bgGradient.addColorStop(0, "#131728"); bgGradient.addColorStop(0.55, "#090c15"); bgGradient.addColorStop(1, "#04060b");
  }
  const glowGradient = ctx.createRadialGradient(width * 0.5, height * 0.46, 20, width * 0.5, height * 0.46, width * 0.7);
  if (tpl === 2) {
    glowGradient.addColorStop(0, "rgba(255,46,99,0.14)"); glowGradient.addColorStop(0.5, "rgba(56,189,248,0.06)"); glowGradient.addColorStop(1, "rgba(0,0,0,0)");
  } else if (tpl === 3) {
    glowGradient.addColorStop(0, "rgba(251,191,36,0.18)"); glowGradient.addColorStop(0.5, "rgba(239,68,68,0.08)"); glowGradient.addColorStop(1, "rgba(0,0,0,0)");
  } else {
    glowGradient.addColorStop(0, "rgba(122,162,247,0.16)"); glowGradient.addColorStop(0.45, "rgba(187,154,247,0.08)"); glowGradient.addColorStop(1, "rgba(0,0,0,0)");
  }
  const topVignette = ctx.createLinearGradient(0, 0, 0, 300);
  topVignette.addColorStop(0, "rgba(2,3,7,0.96)"); topVignette.addColorStop(0.62, "rgba(2,3,7,0.72)"); topVignette.addColorStop(1, "rgba(2,3,7,0)");
  const botVignette = ctx.createLinearGradient(0, height - 300, 0, height);
  botVignette.addColorStop(0, "rgba(2,3,7,0)"); botVignette.addColorStop(1, "rgba(2,3,7,0.96)");

  const embers = tpl >= 2
    ? Array.from({ length: 24 }, (_, i) => ({
        x: (i * 193 + 47) % width, y: (i * 271 + 83) % height,
        r: 1.5 + (i % 4) * 1.1, vy: 22 + (i % 5) * 9, ph: i * 0.7,
      }))
    : [];


  const camLine = new Smoother(0);
  const camX = new Smoother(0);
  const fitZoom = new Smoother(1);
  const mood = new Smoother(0.35);
  const pulse = new Follower(0.35);
  const eq = [new Follower(0.3), new Follower(0.3), new Follower(0.3), new Follower(0.3)];
  const WAVE_BARS = 27;
  const wave = Array.from({ length: WAVE_BARS }, () => new Follower(0.1));
  let started = false;
  let M = { a: 1, b: 0, c: 0, d: 1 };

  const envAt = (t) => {
    if (!audioEnvelope.length) return clamp(0.42 + 0.2 * Math.sin(t * 1.7) * Math.sin(t * 0.55 + 1.2), 0, 1);
    const f = clamp(t * FPS, 0, audioEnvelope.length - 1);
    const i = Math.floor(f);
    return lerp(audioEnvelope[i], audioEnvelope[Math.min(audioEnvelope.length - 1, i + 1)], f - i);
  };





  function drawText(text, x, y, color, alpha, blur, z) {
    if (blur > 0.4) {
      const D = BLUR_SHIFT / z;
      ctx.shadowColor = colorA(color, Math.min(1, alpha * 1.15));
      ctx.shadowBlur = blur * z;
      ctx.shadowOffsetX = M.c * D;
      ctx.shadowOffsetY = M.d * D;
      ctx.fillStyle = color;
      ctx.fillText(text, x, y - D);
      ctx.shadowColor = "rgba(0,0,0,0)";
      ctx.shadowBlur = 0;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
    } else {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.fillText(text, x, y);
      ctx.globalAlpha = 1;
    }
  }

  function drawCodeLine(L, shown, blur, alpha, z, squiggle, depthColor) {
    const line = lines[L];
    const baseline = lineY(L) + FONT_SIZE * 0.34;
    ctx.font = `bold ${FONT_SIZE}px ${FONT_FAMILY}`;
    let x = textX(line.indent * 4);
    let left = shown;
    for (const token of line.tokens) {
      if (left <= 0) break;
      const part = token.text.slice(0, left);
      left -= part.length;
      if (depthColor && blur < 0.4) drawText(part, x + 4, y2(baseline), depthColor, alpha * 0.32, 0, z);
      drawText(part, x, baseline, COLORS[token.type] || COLORS.plain, alpha, blur, z);
      if (token.type === "str" && squiggle && blur < 1) {
        const y0 = baseline + 16;
        ctx.globalAlpha = alpha * 0.9;
        ctx.strokeStyle = "#ef4444";
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        const end = x + part.length * charW;
        for (let sx = x, k = 0; sx < end; sx += 9, k += 1) {
          const sy = y0 + (k % 2 ? 5 : 0);
          if (sx === x) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      x += part.length * charW;
    }
  }
  const y2 = (baseline) => baseline + 5;

  function drawPopup(line, L, revealedN, strength, rightLimit, accent) {
    let pos = 0;
    let target = null;
    for (const token of line.tokens) {
      if (revealedN > pos && revealedN < pos + token.text.length && (token.type === "fn" || token.type === "id")) {
        target = { token, typed: revealedN - pos, start: pos };
      }
      pos += token.text.length;
    }
    if (!target || target.typed < 2 || strength <= 0.01) return;
    const suffix = target.token.type === "fn" ? "()" : "";
    const decoyPool = allFnWords.filter((word) => word !== target.token.text);
    const decoy = decoyPool.length ? decoyPool[hashString(target.token.text) % decoyPool.length] : "let_go";
    const rows = [target.token.text + suffix, decoy + (suffix || "()")];
    const popupFont = Math.round(FONT_SIZE * 0.5);
    ctx.font = `${popupFont}px ${FONT_FAMILY}`;
    const rowH = 64;
    const innerW = Math.max(...rows.map((r) => ctx.measureText(r).width));
    const w = innerW + 100;
    const x = Math.max(PAD_X, Math.min(textX(line.indent * 4 + target.start) - 8, rightLimit - w));
    const y = lineY(L) + LINE_H * 0.5 + 6;

    ctx.globalAlpha = strength;
    ctx.shadowColor = "rgba(0,0,0,0.7)";
    ctx.shadowBlur = 26;
    ctx.shadowOffsetY = 10;
    ctx.fillStyle = "#161b2e";
    rr(ctx, x, y, w, rowH * 2 + 12, 14);
    ctx.fill();
    ctx.shadowColor = "rgba(0,0,0,0)";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    rr(ctx, x, y, w, rowH * 2 + 12, 14);
    ctx.stroke();
    ctx.fillStyle = "rgba(122,162,247,0.18)";
    rr(ctx, x + 6, y + 6, w - 12, rowH, 10);
    ctx.fill();
    rows.forEach((row, i) => {
      const ry = y + 6 + i * rowH;
      ctx.fillStyle = i === 0 ? "#7aa2f7" : "#565f89";
      rr(ctx, x + 24, ry + rowH / 2 - 9, 18, 18, 5);
      ctx.fill();
      ctx.fillStyle = i === 0 ? "#ffffff" : "#9aa5ce";
      ctx.fillText(row, x + 58, ry + rowH / 2 + popupFont * 0.34);
    });
    ctx.globalAlpha = 1;
  }


  function drawPlayerCard(t, prog, pal) {
    const accent = pal ? pal.accent : "#7aa2f7";
    const accent2 = pal ? pal.caret : "#bb9af7";
    const cardX = 32;
    const cardY = 52;
    const cardW = width - 64;
    const cardH = 118;
    const pad = 24;

    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.55)";
    ctx.shadowBlur = 30;
    ctx.shadowOffsetY = 12;
    ctx.fillStyle = "rgba(16,20,36,0.88)";
    rr(ctx, cardX, cardY, cardW, cardH, 26);
    ctx.fill();
    ctx.shadowColor = "rgba(0,0,0,0)";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.save();
    rr(ctx, cardX, cardY, cardW, cardH, 26);
    ctx.clip();
    const sheen = ctx.createLinearGradient(0, cardY, 0, cardY + 46);
    sheen.addColorStop(0, "rgba(255,255,255,0.07)");
    sheen.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = sheen;
    ctx.fillRect(cardX, cardY, cardW, 46);
    ctx.restore();
    ctx.strokeStyle = pal ? colorA(accent, 0.55) : "rgba(122,162,247,0.30)";
    ctx.lineWidth = 2;
    rr(ctx, cardX, cardY, cardW, cardH, 26);
    ctx.stroke();


    const tile = 58;
    const tileX = cardX + pad;
    const tileY = cardY + pad - 4;
    ctx.fillStyle = pal ? colorA(accent, 0.14) : "rgba(122,162,247,0.12)";
    rr(ctx, tileX, tileY, tile, tile, 16);
    ctx.fill();
    const eqCols = pal ? [pal.accent, pal.caret, pal.glow, "#ffffff"] : ["#7aa2f7", "#bb9af7", "#9ece6a", "#ff9e64"];
    const barW = 6;
    const barGap = 5;
    const eqW = 4 * barW + 3 * barGap;
    const eqX = tileX + (tile - eqW) / 2;
    for (let b = 0; b < 4; b += 1) {
      const bh = Math.max(6, Math.round(34 * eq[b].x));
      ctx.fillStyle = eqCols[b];
      rr(ctx, eqX + b * (barW + barGap), tileY + tile / 2 - bh / 2, barW, bh, 3);
      ctx.fill();
    }


    const timeLabel = `${formatClock(t)} / ${formatClock(durationSec)}`;
    ctx.font = `bold 16px ${FONT_FAMILY}`;
    const tlW = ctx.measureText(timeLabel).width;
    const badgeW = tlW + 26;
    const badgeH = 30;
    const badgeX = cardX + cardW - pad - badgeW;
    const badgeY = cardY + 20;
    ctx.fillStyle = pal ? colorA(accent, 0.16) : "rgba(122,162,247,0.16)";
    rr(ctx, badgeX, badgeY, badgeW, badgeH, 15);
    ctx.fill();
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#c0caf5";
    ctx.fillText(timeLabel, badgeX + 13, badgeY + badgeH / 2 + 1);

    const textLeft = tileX + tile + 18;
    const maxTextW = badgeX - 16 - textLeft;
    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 24px ${FONT_FAMILY}`;
    ctx.fillText(fit(`bold 24px ${FONT_FAMILY}`, titleText, maxTextW), textLeft, cardY + 36);
    ctx.font = `500 17px ${FONT_FAMILY}`;
    ctx.fillStyle = "#9aa5ce";
    ctx.fillText(fit(`500 17px ${FONT_FAMILY}`, artistText || "Synced Lyrics", maxTextW), textLeft, cardY + 63);


    const pX = cardX + pad;
    const pY = cardY + cardH - 26;
    const pW = cardW - pad * 2;
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    rr(ctx, pX, pY, pW, 6, 3);
    ctx.fill();
    const fillW = Math.max(6, pW * prog);
    const grad = ctx.createLinearGradient(pX, 0, pX + pW, 0);
    if (pal) {
      grad.addColorStop(0, pal.accent);
      grad.addColorStop(1, pal.caret);
    } else {
      grad.addColorStop(0, "#7aa2f7");
      grad.addColorStop(0.55, "#bb9af7");
      grad.addColorStop(1, "#9ece6a");
    }
    ctx.shadowColor = pal ? colorA(accent, 0.8) : "rgba(122,162,247,0.8)";
    ctx.shadowBlur = 12;
    ctx.fillStyle = grad;
    rr(ctx, pX, pY, fillW, 6, 3);
    ctx.fill();
    ctx.shadowColor = pal ? colorA(accent2, 0.9) : "rgba(187,154,247,0.9)";
    ctx.shadowBlur = 14;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(pX + fillW, pY + 3, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowColor = "rgba(0,0,0,0)";
    ctx.shadowBlur = 0;

    if (wmText) {
      ctx.font = `600 16px ${FONT_FAMILY}`;
      const wm = fit(`600 16px ${FONT_FAMILY}`, wmText, width - 120);
      const wmW = ctx.measureText(wm).width;
      const wmX = (width - wmW) / 2;
      const wmY = cardY + cardH + 26;
      ctx.fillStyle = "rgba(16,20,36,0.6)";
      rr(ctx, wmX - 16, wmY - 15, wmW + 32, 30, 15);
      ctx.fill();
      ctx.strokeStyle = "rgba(122,162,247,0.2)";
      ctx.lineWidth = 1.5;
      rr(ctx, wmX - 16, wmY - 15, wmW + 32, 30, 15);
      ctx.stroke();
      ctx.fillStyle = "rgba(192,202,245,0.8)";
      ctx.fillText(wm, wmX, wmY + 1);
    }
    ctx.restore();
  }


  function drawNeonChrome(t, prog) {
    const accent = "#ff2e63";
    ctx.save();
    ctx.textBaseline = "middle";

    const pillFont = `600 18px ${FONT_FAMILY}`;
    const file = fit(pillFont, fileSlug, width - 96 - 72);
    ctx.font = pillFont;
    const fileW = ctx.measureText(file).width;
    const pillH = 44;
    const pillW = 22 + 16 + fileW + 26;
    const pillX = (width - pillW) / 2;
    const pillY = 44;
    ctx.fillStyle = "rgba(20,24,34,0.86)";
    rr(ctx, pillX, pillY, pillW, pillH, 22);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.14)";
    ctx.lineWidth = 1.5;
    rr(ctx, pillX, pillY, pillW, pillH, 22);
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.shadowColor = accent;
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(pillX + 24, pillY + pillH / 2, 5 + 0.7 * Math.sin(t * 3), 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowColor = "rgba(0,0,0,0)";
    ctx.fillStyle = "#f1f5f9";
    ctx.fillText(file, pillX + 42, pillY + pillH / 2 + 1);

    let y = pillY + pillH + 30;
    const subFont = `500 17px ${FONT_FAMILY}`;
    const sub = fit(subFont, artistText || titleText, width - 96);
    ctx.font = subFont;
    ctx.fillStyle = "rgba(203,213,225,0.78)";
    ctx.fillText(sub, (width - ctx.measureText(sub).width) / 2, y);
    if (wmText) {
      y += 28;
      const wmFont = `600 14px ${FONT_FAMILY}`;
      const wm = fit(wmFont, wmText, width - 96);
      ctx.font = wmFont;
      ctx.fillStyle = "rgba(148,163,184,0.66)";
      ctx.fillText(wm, (width - ctx.measureText(wm).width) / 2, y);
    }


    const pitch = 11;
    const bw = 4;
    const totalW = (WAVE_BARS - 1) * pitch + bw;
    const startX = (width - totalW) / 2;
    const baseY = height - 132;
    for (let b = 0; b < WAVE_BARS; b += 1) {
      const val = wave[b].x;
      const bh = 8 + 56 * val;
      ctx.globalAlpha = 0.5 + 0.5 * val;
      if (b % 3 === 0) {
        ctx.fillStyle = accent;
        ctx.shadowColor = accent;
        ctx.shadowBlur = 8;
      } else {
        ctx.fillStyle = "#e2e8f0";
      }
      rr(ctx, startX + b * pitch, baseY - bh / 2, bw, bh, 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.shadowColor = "rgba(0,0,0,0)";
    }
    ctx.globalAlpha = 1;


    const slW = 380;
    const slX = (width - slW) / 2;
    const slY = height - 80;
    ctx.font = `600 15px ${FONT_FAMILY}`;
    ctx.fillStyle = "rgba(226,232,240,0.78)";
    const tCur = formatClock(t);
    ctx.fillText(tCur, slX - 18 - ctx.measureText(tCur).width, slY + 3);
    ctx.fillStyle = "rgba(148,163,184,0.7)";
    ctx.fillText(formatClock(durationSec), slX + slW + 18, slY + 3);
    ctx.fillStyle = "rgba(255,255,255,0.18)";
    rr(ctx, slX, slY, slW, 6, 3);
    ctx.fill();
    const fillW = Math.max(6, slW * prog);
    ctx.shadowColor = "rgba(255,46,99,0.7)";
    ctx.shadowBlur = 10;
    ctx.fillStyle = accent;
    rr(ctx, slX, slY, fillW, 6, 3);
    ctx.fill();
    ctx.shadowColor = "rgba(255,46,99,0.9)";
    ctx.shadowBlur = 14;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(slX + fillW, slY + 3, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowColor = "rgba(0,0,0,0)";
    ctx.restore();
  }


  function drawEmberHeader() {
    ctx.save();
    ctx.textBaseline = "middle";
    const tFont = `bold 34px ${FONT_FAMILY}`;
    ctx.font = tFont;
    ctx.fillStyle = "#fef3c7";
    ctx.fillText(fit(tFont, titleText, width - 80), 40, 66);
    const aFont = `500 20px ${FONT_FAMILY}`;
    ctx.font = aFont;
    ctx.fillStyle = "rgba(251,191,36,0.82)";
    ctx.fillText(fit(aFont, artistText || "Synced Lyrics", width - 80), 40, 106);
    if (wmText) {
      const wFont = `600 16px ${FONT_FAMILY}`;
      ctx.font = wFont;
      ctx.fillStyle = "rgba(253,224,71,0.7)";
      ctx.fillText(fit(wFont, wmText, width - 80), 40, 142);
    }
    ctx.restore();
  }

  function drawEmberWindow() {
    ctx.save();
    ctx.fillStyle = "rgba(18,12,8,0.86)";
    rr(ctx, win.x, win.y, win.w, win.h, win.r);
    ctx.fill();
    ctx.save();
    rr(ctx, win.x, win.y, win.w, win.h, win.r);
    ctx.clip();
    ctx.fillStyle = "rgba(255,255,255,0.045)";
    ctx.fillRect(win.x, win.y, win.w, win.hdr);
    ctx.fillStyle = "rgba(251,191,36,0.14)";
    ctx.fillRect(win.x, win.y + win.hdr - 1, win.w, 1);
    ctx.restore();
    ctx.strokeStyle = "rgba(251,191,36,0.26)";
    ctx.lineWidth = 2;
    rr(ctx, win.x, win.y, win.w, win.h, win.r);
    ctx.stroke();
    ["#ff5f56", "#ffbd2e", "#27c93f"].forEach((col, i) => {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(win.x + 30 + i * 24, win.y + win.hdr / 2, 7, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.textBaseline = "middle";
    const tf = `600 16px ${FONT_FAMILY}`;
    const title = fit(tf, `~/lyrics/${fileSlug}`, win.w - 220);
    ctx.font = tf;
    ctx.fillStyle = "rgba(251,191,36,0.88)";
    ctx.fillText(title, win.x + (win.w - ctx.measureText(title).width) / 2, win.y + win.hdr / 2 + 1);
    ctx.restore();
  }

  function drawEmberBar(t, prog) {
    ctx.save();
    const barX = 40;
    const barW = width - 80;
    const segs = 30;
    const gap = 6;
    const segW = (barW - gap * (segs - 1)) / segs;
    const segH = 8;
    const segY = height - 90;
    const filled = prog * segs;
    for (let s = 0; s < segs; s += 1) {
      const x = barX + s * (segW + gap);
      ctx.fillStyle = "rgba(251,191,36,0.16)";
      rr(ctx, x, segY, segW, segH, 4);
      ctx.fill();
      const frac = clamp(filled - s, 0, 1);
      if (frac > 0.001) {
        const isHead = frac < 1;
        if (isHead) {
          ctx.shadowColor = "rgba(251,191,36,0.9)";
          ctx.shadowBlur = 10;
        }
        ctx.fillStyle = "#fbbf24";
        rr(ctx, x, segY, Math.max(4, segW * frac), segH, 4);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.shadowColor = "rgba(0,0,0,0)";
      }
    }
    ctx.textBaseline = "middle";
    ctx.font = `bold 18px ${FONT_FAMILY}`;
    ctx.fillStyle = "#fef3c7";
    ctx.fillText(formatClock(t), barX, segY - 26);
    const total = formatClock(durationSec);
    ctx.fillStyle = "rgba(254,243,199,0.68)";
    ctx.fillText(total, barX + barW - ctx.measureText(total).width, segY - 26);
    ctx.restore();
  }


  function drawFrame(t, dt = 1 / FPS) {
    const revealed = revealedAt(script, t);
    const active = activeLineAt(script, t);
    const line = lines[active];
    const typing = revealed[active] < line.length;
    const pace = script.linePacing?.[active] || { typeSeconds: 2.0, charsPerSec: 16 };

    const env = envAt(t);
    if (!started) {
      camLine.snap(active);
      camX.snap(0);
      mood.snap(env);
      pulse.x = env;
      started = true;
      fitZoom.snap(1);
    }
    const moodE = mood.update(env, 0.9, dt);
    const pulseE = pulse.update(env, 0.05, 0.22, dt);
    const pal = tpl === 5 ? energyToPalette(moodE) : null;


    for (let b = 0; b < 4; b += 1) {
      const osc = 0.5 + 0.5 * Math.sin(t * (2.1 + b * 0.75) + b * 1.3);
      eq[b].update(0.26 + 0.74 * osc * (0.3 + 0.7 * pulseE), 0.05, 0.18, dt);
    }
    if (tpl === 2) {
      for (let b = 0; b < WAVE_BARS; b += 1) {
        const cd = 1 - Math.abs(b - (WAVE_BARS - 1) / 2) / ((WAVE_BARS - 1) / 2);
        const shape = 0.2 + 0.8 * Math.pow(cd, 0.85);
        const motion = 0.5 + 0.5 * (0.6 * Math.sin(t * (1.6 + 0.11 * b) + b * 0.9) + 0.4 * Math.sin(t * (2.9 + 0.07 * b) + b * 1.7));
        const drive = clamp(0.12 + 0.88 * pulseE, 0, 1);
        wave[b].update(shape * clamp(0.14 + 0.86 * drive * (0.5 + 0.5 * motion), 0, 1), 0.05, 0.2, dt);
      }
    }


    const e = t <= zoomStart ? 0 : smootherstep((t - zoomStart) / zoomDur);
    const intro = lerp(1.05, 1, easeOutCubic(clamp(t / 1.0, 0, 1)));
    const beat = tpl === 5 ? 0.985 + 0.02 * moodE + 0.01 * pulseE : 1;


    let needR = 0;
    for (let L = Math.max(0, active - 2); L <= Math.min(lines.length - 2, active + 1); L += 1) needR = Math.max(needR, textX(lines[L].indent * 4 + lines[L].length) + 28);
    const rawFit = (viewW - VIEW.margin * 2) / (needR - (PAD_X - 16));
    const fitsAtMin = rawFit >= VIEW.minZoom;
    const fitTarget = clamp(rawFit, VIEW.minZoom, VIEW.baseZoom);
    if (!fitZoom.init) {
      fitZoom.snap(fitTarget);
      fitZoom.init = true;
    }
    const fitZ = fitZoom.update(fitTarget, fitTarget < fitZoom.x ? 0.35 : 1.1, dt);
    const zoomBase = fitZ * intro * beat;

    const blockTop = Math.max(0, active - 8);
    const blockBot = Math.min(lines.length - 1, active + 1);
    let rightMax = 0;
    for (let L = blockTop; L <= blockBot; L += 1) rightMax = Math.max(rightMax, textX(lines[L].indent * 4 + lines[L].length));
    const blockL = PAD_X - 16;
    const blockR = rightMax + 28;
    const fitW = (viewW - VIEW.margin * 2) / (blockR - blockL);
    const fitH = ((VIEW.safeBottom - VIEW.safeTop) * 0.84) / ((blockBot - blockTop + 1.6) * LINE_H);
    const endZoom = clamp(Math.min(fitW, fitH), 0.4, VIEW.baseZoom * 0.92);

    const endVisW = (viewW - VIEW.margin * 2) / endZoom;
    const cxEnd = blockR - blockL > endVisW ? blockL - 4 + endVisW / 2 : (blockL + blockR) / 2;
    const zoom = Math.exp(lerp(Math.log(zoomBase), Math.log(endZoom), e));

    const lineTime = clamp(0.28 + pace.typeSeconds * 0.02, 0.3, 0.46);
    const cl = camLine.update(active, lineTime, dt);

    const caretWorld = textX(line.indent * 4 + revealed[active]);
    const lead = typing ? Math.min(line.length - revealed[active], pace.charsPerSec * 0.35) * charW : 0;
    const visWorld = viewW / zoomBase;
    const minX = caretWorld + lead + 12 - visWorld * VIEW.caretFrac;
    const maxX = Math.max(minX, caretWorld - visWorld * VIEW.loFrac);

    const wanted = fitsAtMin ? 0 : Math.max(0, clamp(camX.x, minX, maxX));
    let cxs = camX.update(wanted, fitsAtMin ? 0.5 : camX.x < minX ? 0.14 : 0.42, dt);
    cxs = fitsAtMin ? Math.max(0, cxs) : Math.max(0, cxs, caretWorld + 12 - visWorld * 0.94);
    camX.x = cxs;

    const sx = (VIEW.left + VIEW.right) / 2;
    const syStart = tpl === 3 ? VIEW.top + VIEW.anchor * (VIEW.bottom - VIEW.top) : height * ANCHOR_Y;
    const sy = lerp(syStart, (VIEW.safeTop + VIEW.safeBottom) / 2, e);
    const cx = lerp(cxs + viewW / (2 * zoomBase), cxEnd, e);
    const cy = lerp(lineY(cl), lineY((blockTop + active) / 2), e);
    const focus = 1 - e * 0.55;

    let rot;
    let skew = 0;
    if (tpl === 3) rot = 0;
    else if (tpl === 5) {
      rot = lerp(-0.052 + Math.sin(t * 0.45) * 0.004, -0.018, e);
      skew = lerp(-0.11 + Math.sin(t * 0.45 + 1) * 0.008, -0.03, e);
    } else rot = VIEW.rot * (0.35 + 0.65 * focus);

    const cosr = Math.cos(rot);
    const sinr = Math.sin(rot);
    M = { a: zoom * cosr, b: zoom * sinr, c: zoom * (skew * cosr - sinr), d: zoom * (skew * sinr + cosr) };
    const det = M.a * M.d - M.b * M.c;
    const toWorld = (xs, ys) => {
      const dx = xs - sx;
      const dy = ys - sy;
      return { x: cx + (M.d * dx - M.c * dy) / det, y: cy + (-M.b * dx + M.a * dy) / det };
    };

    const numsLeftScreen = VIEW.left + VIEW.margin;
    const gutterX = (wy) => Math.max(PAD_X, cx + (numsLeftScreen - sx - M.c * (wy - cy)) / M.a);
    const panelRight = (wy) => gutterX(wy) + numW + 16;


    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.shadowColor = "rgba(0,0,0,0)";
    ctx.shadowBlur = 0;
    if (tpl === 5 && pal) {
      const dynBg = ctx.createRadialGradient(width / 2, height * 0.46, 40, width / 2, height * 0.5, height * 0.85);
      dynBg.addColorStop(0, pal.bg);
      dynBg.addColorStop(0.6, "#080a12");
      dynBg.addColorStop(1, "#030408");
      ctx.fillStyle = dynBg;
      ctx.fillRect(0, 0, width, height);
      const dynGlow = ctx.createRadialGradient(width * 0.5, height * 0.48, 20, width * 0.5, height * 0.48, width * 0.72);
      dynGlow.addColorStop(0, colorA(pal.glow, 1));
      dynGlow.addColorStop(1, colorA(pal.glow, 0));
      ctx.globalAlpha = 0.2 + 0.2 * moodE + 0.08 * pulseE;
      ctx.fillStyle = dynGlow;
      ctx.fillRect(0, 0, width, height);
      ctx.globalAlpha = 1;
    } else {
      ctx.fillStyle = bgGradient;
      ctx.fillRect(0, 0, width, height);
      ctx.globalAlpha = 0.75 + 0.25 * Math.sin(t * 0.9);
      ctx.fillStyle = glowGradient;
      ctx.fillRect(0, 0, width, height);
      ctx.globalAlpha = 1;
    }

    for (const p of embers) {
      const py = (p.y - t * p.vy + height * 8) % height;
      const px = p.x + Math.sin(t * 1.1 + p.ph) * 16;
      ctx.fillStyle = tpl === 3 ? "rgba(251,191,36,0.48)" : tpl === 5 && pal ? colorA(pal.accent, 0.22) : "rgba(255,46,99,0.24)";
      ctx.beginPath();
      ctx.arc(px, py, p.r, 0, Math.PI * 2);
      ctx.fill();
    }

    if (tpl === 3) drawEmberWindow();


    ctx.save();
    if (tpl === 3) {
      rr(ctx, VIEW.left, VIEW.top, viewW, VIEW.bottom - VIEW.top, 10);
      ctx.clip();
    }
    ctx.translate(sx, sy);
    ctx.rotate(rot);
    if (skew) ctx.transform(1, 0, skew, 1, 0, 0);
    ctx.scale(zoom, zoom);
    ctx.translate(-cx, -cy);
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";

    const topW = toWorld(0, VIEW.top).y - LINE_H;
    const botW = toWorld(0, VIEW.bottom).y + LINE_H;
    const edgeScreenR = tpl === 3 ? VIEW.right : width + 200;
    const accentBand = tpl === 5 && pal ? pal.accent : THEME.edge;
    const barCol = tpl === 5 && pal ? pal.caret : THEME.bar;


    if (focus > 0.01) {
      const bandY = lineY(cl) - LINE_H * 0.5;
      ctx.globalAlpha = focus;
      ctx.fillStyle = tpl === 5 && pal ? colorA(pal.accent, 0.1) : THEME.band;
      ctx.fillRect(cx - 4000, bandY, 8000, LINE_H);
      ctx.fillStyle = tpl === 5 && pal ? colorA(pal.accent, 0.4) : THEME.edge;
      ctx.fillRect(cx - 4000, bandY, 8000, 2);
      ctx.fillRect(cx - 4000, bandY + LINE_H - 2, 8000, 2);
      ctx.globalAlpha = 1;
    }


    ctx.save();
    ctx.beginPath();
    const samples = 10;
    for (let i = 0; i <= samples; i += 1) {
      const wy = lerp(topW, botW, i / samples);
      if (i === 0) ctx.moveTo(panelRight(wy), wy);
      else ctx.lineTo(panelRight(wy), wy);
    }
    const rBot = toWorld(edgeScreenR, VIEW.bottom);
    const rTop = toWorld(edgeScreenR, VIEW.top);
    ctx.lineTo(rBot.x, botW);
    ctx.lineTo(rTop.x, topW);
    ctx.closePath();
    ctx.clip();

    const halfLines = (Math.max(VIEW.bottom, height) - Math.min(VIEW.top, 0)) / 2 / (LINE_H * zoom) + 2;
    const depthColor = tpl === 5 && pal ? pal.glow : null;
    for (let L = 0; L < lines.length; L += 1) {
      if (revealed[L] <= 0) continue;
      const d = Math.abs(L - cl);
      if (d > halfLines + 2) continue;
      const blurMax = tpl === 3 ? 3.5 : tpl === 5 ? 6 : 5;
      const blur = blurEnabled ? clamp((d - 0.85) * 2.2, 0, blurMax) * focus : 0;
      const alpha = lerp(1, clamp(1 - d * 0.12, 0.5, 1), focus);
      drawCodeLine(L, revealed[L], blur, alpha, zoom, true, d < 0.6 ? depthColor : null);
    }

    if (focus > 0.01) {

      const flipY = lineY(cl) + LINE_H * 0.5;
      ctx.save();
      ctx.beginPath();
      ctx.rect(cx - 3000, flipY, 6000, LINE_H * 0.85);
      ctx.clip();
      ctx.translate(0, flipY);
      ctx.scale(1, -1);
      ctx.translate(0, -flipY);
      drawCodeLine(active, revealed[active], 0, 0.12 * focus, zoom, false, null);
      ctx.restore();

      drawPopup(line, active, revealed[active], focus, toWorld(VIEW.right - 16, sy).x, THEME.popup);

      const blinkA = typing ? 1 : smoothstep(0.5 + 0.8 * Math.cos(Math.PI * 2 * t));
      if (blinkA > 0.02) {
        ctx.save();
        const cCol = tpl === 5 && pal ? pal.caret : THEME.caret;
        ctx.fillStyle = cCol;
        ctx.shadowColor = tpl === 5 && pal ? pal.caret : THEME.glow;
        ctx.shadowBlur = 16;
        ctx.globalAlpha = focus * blinkA;
        rr(ctx, caretWorld + 2, lineY(active) - FONT_SIZE * 0.62, THEME.caretW, FONT_SIZE * 1.02, THEME.caretW / 2);
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.restore();


    ctx.save();
    ctx.beginPath();
    for (let i = 0; i <= samples; i += 1) {
      const wy = lerp(topW, botW, i / samples);
      const x = gutterX(wy) - 3000;
      if (i === 0) ctx.moveTo(x, wy);
      else ctx.lineTo(x, wy);
    }
    for (let i = samples; i >= 0; i -= 1) {
      const wy = lerp(topW, botW, i / samples);
      ctx.lineTo(panelRight(wy), wy);
    }
    ctx.closePath();
    ctx.fillStyle = THEME.panel;
    ctx.fill();
    ctx.restore();

    const midY = lineY(cl);
    const fx0 = panelRight(midY);
    const fade = ctx.createLinearGradient(fx0, 0, fx0 + 34, 0);
    const panelBase = tpl === 3 ? "10,6,3" : tpl === 2 ? "4,5,9" : "5,7,13";
    fade.addColorStop(0, `rgba(${panelBase},0.72)`);
    fade.addColorStop(1, `rgba(${panelBase},0)`);
    ctx.fillStyle = fade;
    ctx.fillRect(fx0, topW, 34, botW - topW);

    ctx.textBaseline = "alphabetic";
    ctx.font = numFont;
    for (let L = 0; L < lines.length; L += 1) {
      if (revealed[L] <= 0) continue;
      const d = Math.abs(L - cl);
      if (d > halfLines + 2) continue;
      const blurMax = tpl === 3 ? 3.5 : tpl === 5 ? 6 : 5;
      const blur = blurEnabled ? clamp((d - 0.85) * 2.2, 0, blurMax) * focus : 0;
      const alpha = lerp(1, clamp(1 - d * 0.12, 0.5, 1), focus);
      const isActive = L === active;
      const wy = lineY(L);
      ctx.font = numFont;
      drawText(
        String(L + 1).padStart(digits, "0"),
        gutterX(wy),
        wy + FONT_SIZE * 0.34 - (FONT_SIZE - NUM_SIZE) * 0.06,
        isActive ? THEME.numOn : THEME.numOff,
        alpha * (isActive ? 1 : 0.8),
        blur,
        zoom,
      );
    }
    if (focus > 0.01) {
      const bandY = lineY(cl) - LINE_H * 0.5;
      ctx.globalAlpha = focus;
      ctx.fillStyle = barCol;
      rr(ctx, gutterX(lineY(cl)) - 14, bandY + 14, 5, LINE_H - 28, 2.5);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.restore();


    if (tpl === 3) {
      ctx.save();
      rr(ctx, VIEW.left, VIEW.top, viewW, VIEW.bottom - VIEW.top, 10);
      ctx.clip();
      const fr = ctx.createLinearGradient(VIEW.right - 30, 0, VIEW.right, 0);
      fr.addColorStop(0, "rgba(17,11,7,0)");
      fr.addColorStop(1, "rgba(17,11,7,0.96)");
      ctx.fillStyle = fr;
      ctx.fillRect(VIEW.right - 30, VIEW.top, 30, VIEW.bottom - VIEW.top);
      const ft = ctx.createLinearGradient(0, VIEW.top, 0, VIEW.top + 26);
      ft.addColorStop(0, "rgba(17,11,7,0.95)");
      ft.addColorStop(1, "rgba(17,11,7,0)");
      ctx.fillStyle = ft;
      ctx.fillRect(VIEW.left, VIEW.top, viewW, 26);
      const fb = ctx.createLinearGradient(0, VIEW.bottom - 26, 0, VIEW.bottom);
      fb.addColorStop(0, "rgba(17,11,7,0)");
      fb.addColorStop(1, "rgba(17,11,7,0.95)");
      ctx.fillStyle = fb;
      ctx.fillRect(VIEW.left, VIEW.bottom - 26, viewW, 26);
      ctx.restore();
    }


    const prog = clamp(t / Math.max(0.1, durationSec), 0, 1);
    if (tpl === 2) {
      ctx.fillStyle = topVignette;
      ctx.fillRect(0, 0, width, 300);
      ctx.fillStyle = botVignette;
      ctx.fillRect(0, height - 300, width, 300);
      drawNeonChrome(t, prog);
    } else if (tpl === 3) {
      drawEmberHeader();
      drawEmberBar(t, prog);
    } else {
      ctx.fillStyle = topVignette;
      ctx.fillRect(0, 0, width, 300);
      ctx.fillStyle = botVignette;
      ctx.fillRect(0, height - 220, width, 220);
      drawPlayerCard(t, prog, pal);
    }
    if (tpl !== 3) {
      const fr = ctx.createLinearGradient(width - 30, 0, width, 0);
      fr.addColorStop(0, "rgba(3,4,9,0)");
      fr.addColorStop(1, "rgba(3,4,9,0.8)");
      ctx.fillStyle = fr;
      ctx.fillRect(width - 30, 0, 30, height);
      ctx.fillStyle = "rgba(0,0,0,0)";
    }

    const fadeCol = "#04060b";
    if (t < 0.4) {
      ctx.globalAlpha = 1 - t / 0.4;
      ctx.fillStyle = fadeCol;
      ctx.fillRect(0, 0, width, height);
      ctx.globalAlpha = 1;
    } else if (t > durationSec - 0.6) {
      ctx.globalAlpha = clamp((t - (durationSec - 0.6)) / 0.6, 0, 1);
      ctx.fillStyle = fadeCol;
      ctx.fillRect(0, 0, width, height);
      ctx.globalAlpha = 1;
    }
  }

  return { drawFrame, charW, finalZoom };
}

function rawPixels(canvas, ctx) {
  if (typeof canvas.data === "function") {
    const data = canvas.data();
    return Buffer.isBuffer(data) ? data : Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  }
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return Buffer.from(image.data.buffer, image.data.byteOffset, image.data.byteLength);
}

async function renderLyricsVideo({ createCanvas, audioPath, outputPath, startSec, durationSec, script, blur = true, template = "1", timeoutMs = 6 * 60 * 1000 }) {
  const { spawn } = require("child_process");
  const canvas = createCanvas(WIDTH, HEIGHT);
  const ctx = canvas.getContext("2d");
  const tplLow = String(template || "1").toLowerCase();
  const wantsEnvelope = ["1", "tokyo", "2", "neon", "5", "3d", "6", "type", "typo", "typography"].includes(tplLow);
  const audioEnvelope = wantsEnvelope ? extractAudioEnvelope(audioPath, startSec, durationSec, FPS) : [];
  const renderer = createRenderer(ctx, script, { blur, template, audioEnvelope });
  const totalFrames = Math.round(durationSec * FPS);
  const fadeOutStart = Math.max(0, durationSec - 1);

  const ffmpeg = spawn(
    "ffmpeg",
    [
      "-hide_banner", "-loglevel", "error", "-y",
      "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${WIDTH}x${HEIGHT}`, "-r", String(FPS), "-i", "pipe:0",
      "-ss", String(startSec), "-t", String(durationSec), "-i", audioPath,
      "-map", "0:v:0", "-map", "1:a:0",
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
      "-c:a", "aac", "-b:a", "128k",
      "-af", `afade=t=in:d=0.3,afade=t=out:st=${fadeOutStart}:d=1`,
      "-t", String(durationSec), "-movflags", "+faststart", outputPath,
    ],
    { stdio: ["pipe", "ignore", "pipe"] },
  );

  let stderr = "";
  let ffmpegExited = false;
  ffmpeg.stderr.on("data", (chunk) => {
    stderr = (stderr + chunk).slice(-4000);
  });
  const finished = new Promise((resolve, reject) => {
    ffmpeg.on("error", (err) => {
      ffmpegExited = true;
      if (err?.code === "ENOENT") {
        reject(new Error("ffmpeg is not installed or not in PATH"));
      } else {
        reject(err);
      }
    });
    ffmpeg.on("close", (code) => {
      ffmpegExited = true;
      return code === 0 ? resolve() : reject(new Error(`ffmpeg exited with code ${code}: ${stderr.trim()}`));
    });
  });
  finished.catch(() => {});
  ffmpeg.stdin.on("error", () => {});

  const timer = setTimeout(() => ffmpeg.kill("SIGKILL"), timeoutMs);
  try {
    for (let i = 0; i < totalFrames; i += 1) {
      if (ffmpegExited) break;
      renderer.drawFrame(i / FPS, 1 / FPS);
      if (!ffmpeg.stdin.write(rawPixels(canvas, ctx))) {
        await Promise.race([new Promise((resolve) => ffmpeg.stdin.once("drain", resolve)), finished]);
      }
      if (i % 20 === 19) await new Promise((resolve) => setImmediate(resolve));
    }
    if (!ffmpegExited) ffmpeg.stdin.end();
    await finished;
  } catch (err) {
    ffmpeg.kill("SIGKILL");
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

const motion = {
  WIDTH, HEIGHT, FPS, MAX_CLIP_SECONDS, MIN_CLIP_SECONDS, formatClock, parseClipRange,
  checkClipLength, selectLyricLines, buildScript, renderLyricsVideo,
};

const DEFAULT_CLIP_SECONDS = 30;
const LYRICS_LOOKUP_TIMEOUT = 25_000;

const play = (() => {
const axios = require("axios");
const crypto = require("crypto");
const logger = console;

const YT_URL_RE = /(?:youtube\.com\/(?:watch\?v=|shorts\/)|youtu\.be\/)([\w-]{11})/i;

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const SEARCH_TIMEOUT = 15_000;

const PROVIDER_TIMEOUT = 40_000;

const DOWNLOAD_TIMEOUT = 60_000;

const RETRY_COUNT = 2;

const RETRY_DELAY = 900;

const MAX_DURATION_SECONDS = 22 * 60;

const LYRICS_TIMEOUT = 10_000;

const LYRICS_AUDIO_TOLERANCE = 2;

const LYRICS_END_SLACK_SECONDS = 3;

const LRCLIB_URL = "https://lrclib.net/api";

const YTM_URL = "https://music.youtube.com/youtubei/v1";

const YTM_HL = process.env.YTM_HL || "en";

const YTM_GL = process.env.YTM_GL || "US";

const YTM_COOKIE = process.env.YTM_COOKIE || "";

const BETTERLYRICS_URL = "https://lyrics-api.boidu.dev/getLyrics";

const UNISON_URL = "https://unison.boidu.dev/lyrics";

const LYRICS_PROVIDER_TIMEOUT = 15_000;

const SAVETUBE_AES_KEY = "C5D58EF67A7584E4A29F6C35BBC4EB12";

const http = axios.create({
  headers: { "user-agent": UA },
});

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function durationToSeconds(text) {
  if (!text) return null;
  const parts = text.split(":").map(Number);
  if (!parts.length || parts.some((n) => Number.isNaN(n))) return null;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

function normalizeForMatch(text) {
  return String(text || "")
    .normalize("NFKD")
    .toLocaleLowerCase()
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\(.*?\)|\[.*?\]/g, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function withRetry(fn, signal, retries = RETRY_COUNT) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (signal?.aborted) throw new Error("aborted");
    try {
      return await fn(signal);
    } catch (err) {
      lastErr = err;
      if (signal?.aborted) throw err;
      if (attempt < retries) await sleep(RETRY_DELAY * (attempt + 1));
    }
  }
  throw lastErr;
}

function normalizeSearchMatch(text) {
  return String(text || "")
    .normalize("NFKD")
    .toLocaleLowerCase()
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[‘’'`]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function editDistanceAtMostOne(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 5) return false;

  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {

      if (i + 1 < a.length && j + 1 < b.length &&
          a[i] === b[j + 1] && a[i + 1] === b[j]) {
        i += 2;
        j += 2;
      } else {
        i++;
        j++;
      }
    }
  }
  if (i < a.length || j < b.length) edits++;
  return edits <= 1;
}

function hasMatchingToken(token, tokens) {
  return tokens.some((item) => editDistanceAtMostOne(token, item));
}

function scoreSearchCandidate(query, candidate) {

  const q = normalizeSearchMatch(query);
  const rawTitle = normalizeSearchMatch(candidate?.title || "");
  const title = rawTitle;
  const artist = normalizeSearchMatch(candidate?.artist || candidate?.channel || "");
  if (!q || !title) return -1;

  const qTokens = [...new Set(q.split(" ").filter((x) => x.length > 1))];
  const titleTokens = [...new Set(title.split(" ").filter(Boolean))];
  const allTokens = [...new Set(`${title} ${artist}`.split(" ").filter(Boolean))];
  if (!qTokens.length) return -1;

  const titleHits = qTokens.filter((token) => hasMatchingToken(token, titleTokens)).length;
  const allHits = qTokens.filter((token) => hasMatchingToken(token, allTokens)).length;
  const titleCoverage = titleHits / qTokens.length;
  const totalCoverage = allHits / qTokens.length;

  if (titleCoverage < 0.50 || totalCoverage < 0.95) return -1;

  const exactTitle = title === q ? 1 : 0;
  const artistBonus = artist && qTokens.some((token) => hasMatchingToken(token, artist.split(" "))) ? 0.08 : 0;
  const durationBonus = candidate?.durationSec ? 0.01 : 0;
  return totalCoverage * 0.7 + titleCoverage * 0.2 + exactTitle * 0.09 + artistBonus + durationBonus;
}

async function searchYoutube(query, signal, returnAll = false) {
  const directId = query.match(YT_URL_RE)?.[1];
  if (directId) {
    return {
      id: directId,
      url: `https://www.youtube.com/watch?v=${directId}`,
      title: null,
      channel: null,
      duration: null,
      thumbnail: null,
    };
  }

  const { data: html } = await http.get("https://www.youtube.com/results", {
    params: { search_query: query, hl: "en", gl: "US" },
    timeout: SEARCH_TIMEOUT,
    signal,
    headers: {
      accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
      "accept-language": "en-US,en;q=0.9",
      cookie: "CONSENT=YES+1; PREF=hl=en&gl=US;",
    },
  });

  const match =
    html.match(/var ytInitialData\s*=\s*(\{.+?\});\s*<\/script>/s) ||
    html.match(/var ytInitialData\s*=\s*(\{.+?\});/s) ||
    html.match(/window\["ytInitialData"\]\s*=\s*(\{.+?\});/s);

  if (!match) {
    if (/consent\.youtube\.com|Before you continue/i.test(html)) {
      throw new Error("blocked by YouTube consent page");
    }
    throw new Error("failed to load YouTube search results");
  }

  let json;
  try {
    json = JSON.parse(match[1]);
  } catch {
    throw new Error("failed to parse YouTube search results");
  }

  const contents =
    json?.contents?.twoColumnSearchResultsRenderer?.primaryContents
      ?.sectionListRenderer?.contents?.[0]?.itemSectionRenderer?.contents || [];

  const candidates = [];
  for (const c of contents) {
    const d = c?.videoRenderer;
    if (!d?.videoId) continue;
    const title = d.title?.runs?.map((r) => r.text).join("") || "";
    candidates.push({
      id: d.videoId,
      url: `https://www.youtube.com/watch?v=${d.videoId}`,
      title: title || null,
      channel: d.ownerText?.runs?.[0]?.text || null,
      duration: d.lengthText?.simpleText || null,
      thumbnail: d.thumbnail?.thumbnails?.slice(-1)[0]?.url || null,
    });
    if (candidates.length >= 10) break;
  }

  if (!candidates.length) {
    throw new Error(`no YouTube results found for "${query}"`);
  }

  const withinLimit = candidates.filter((c) => {
    const seconds = durationToSeconds(c.duration);
    return seconds === null || seconds <= MAX_DURATION_SECONDS;
  });

  if (!withinLimit.length) {
    throw new Error(`all results exceed duration limit`);
  }

  const ranked = withinLimit
    .map((candidate) => ({ candidate, score: scoreSearchCandidate(query, candidate) }))
    .filter((item) => item.score >= 0)
    .sort((a, b) => b.score - a.score);

  if (!ranked.length) {
    throw new Error(`no confidently matching YouTube result for "${query}"`);
  }
  return returnAll ? ranked.slice(0, 8).map((item) => item.candidate) : ranked[0].candidate;
}

function ytmPageType(run) {
  return run?.navigationEndpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs
    ?.browseEndpointContextMusicConfig?.pageType;
}

function parseYtmItem(item) {
  const runsOf = (col) => col?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
  const flex = item.flexColumns || [];
  const titleRuns = runsOf(flex[0]);
  const title = titleRuns.map((r) => r.text).join("").trim();

  const videoId =
    item.playlistItemData?.videoId ||
    titleRuns.find((r) => r.navigationEndpoint?.watchEndpoint?.videoId)?.navigationEndpoint
      .watchEndpoint.videoId ||
    item.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer
      ?.playNavigationEndpoint?.watchEndpoint?.videoId;
  if (!videoId || !title) return null;

  const metaRuns = flex.slice(1).flatMap(runsOf);
  const artists = metaRuns
    .filter((r) => ["MUSIC_PAGE_TYPE_ARTIST", "MUSIC_PAGE_TYPE_USER_CHANNEL"].includes(ytmPageType(r)))
    .map((r) => r.text.trim())
    .filter(Boolean);
  const album = metaRuns.find((r) => ytmPageType(r) === "MUSIC_PAGE_TYPE_ALBUM")?.text?.trim() || null;

  if (!artists.length) {
    const first = [];
    for (const r of metaRuns) {
      if (/^\s*[•·‧]\s*$/.test(r.text)) break;
      first.push(r.text);
    }
    const text = first.join("").trim();
    if (text && !/^(song|video|episode)$/i.test(text)) artists.push(...text.split(/\s*(?:,|&)\s*/).filter(Boolean));
  }

  const durationText =
    [...metaRuns].reverse().map((r) => r.text.trim()).find((t) => /^\d{1,2}:\d{2}(?::\d{2})?$/.test(t)) || null;

  let thumbnail =
    item.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails?.slice(-1)[0]?.url || null;
  if (thumbnail && /googleusercontent\.com|ggpht\.com/.test(thumbnail)) {
    thumbnail = thumbnail.replace(/=w\d+-h\d+[^/]*$/, "=w544-h544-l90-rj");
  }

  return {
    id: videoId,
    url: `https://www.youtube.com/watch?v=${videoId}`,
    title,
    channel: artists.join(", ") || null,
    artist: artists[0] || null,
    album,
    duration: durationText,
    durationSec: durationText ? durationToSeconds(durationText) : null,
    thumbnail,
    source: "ytmusic",
  };
}

const YTM_ARTIST_PAGES = ["MUSIC_PAGE_TYPE_ARTIST", "MUSIC_PAGE_TYPE_USER_CHANNEL"];

function ytmRunsText(runs) {
  return (runs || []).map((r) => r.text).join("").trim();
}

function ytmSections(json) {
  return (
    json?.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer
      ?.contents ||
    json?.contents?.sectionListRenderer?.contents ||
    []
  );
}

function ytmNavPageType(nav) {
  return nav?.browseEndpoint?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig
    ?.pageType;
}

function ytmCardNav(card) {
  return card?.onTap || card?.title?.runs?.[0]?.navigationEndpoint;
}

function ytmCardIsArtist(card) {
  return YTM_ARTIST_PAGES.includes(ytmNavPageType(ytmCardNav(card)));
}

function ytmThumb(url) {
  if (url && /googleusercontent\.com|ggpht\.com/.test(url)) {
    return url.replace(/=w\d+-h\d+[^/]*$/, "=w544-h544-l90-rj");
  }
  return url || null;
}

function parseYtmCard(card) {
  const title = ytmRunsText(card.title?.runs);
  const videoId = ytmCardNav(card)?.watchEndpoint?.videoId;
  if (!videoId || !title) return null;

  const runs = card.subtitle?.runs || [];
  const artists = runs
    .filter((r) => YTM_ARTIST_PAGES.includes(ytmPageType(r)))
    .map((r) => r.text.trim())
    .filter(Boolean);
  const album = runs.find((r) => ytmPageType(r) === "MUSIC_PAGE_TYPE_ALBUM")?.text?.trim() || null;

  if (!artists.length) {

    const segments = [[]];
    for (const r of runs) {
      if (/^\s*[•·‧]\s*$/.test(r.text)) segments.push([]);
      else segments[segments.length - 1].push(r.text);
    }
    const guess = (segments[1] || []).join("").trim();
    if (guess && !/^\d{1,2}:\d{2}/.test(guess)) artists.push(...guess.split(/\s*(?:,|&)\s*/).filter(Boolean));
  }

  const durationText =
    [...runs].reverse().map((r) => r.text.trim()).find((t) => /^\d{1,2}:\d{2}(?::\d{2})?$/.test(t)) || null;
  const thumbnail = ytmThumb(
    card.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails?.slice(-1)[0]?.url,
  );

  return {
    id: videoId,
    url: `https://www.youtube.com/watch?v=${videoId}`,
    title,
    channel: artists.join(", ") || null,
    artist: artists[0] || null,
    album,
    duration: durationText,
    durationSec: durationText ? durationToSeconds(durationText) : null,
    thumbnail,
    source: "ytmusic",
  };
}

function ytmSearchHeaders() {
  const headers = {
    "content-type": "application/json",
    origin: "https://music.youtube.com",
    referer: "https://music.youtube.com/",
    "x-origin": "https://music.youtube.com",
    cookie: "CONSENT=YES+1; SOCS=CAI",
  };
  if (YTM_COOKIE) {
    const sapisid =
      YTM_COOKIE.match(/(?:^|;\s*)SAPISID=([^;]+)/)?.[1] ||
      YTM_COOKIE.match(/(?:^|;\s*)__Secure-3PAPISID=([^;]+)/)?.[1];
    headers.cookie = YTM_COOKIE;
    if (sapisid) {
      const ts = Math.floor(Date.now() / 1000);
      const hash = crypto
        .createHash("sha1")
        .update(`${ts} ${sapisid} https://music.youtube.com`)
        .digest("hex");
      headers.authorization = `SAPISIDHASH ${ts}_${hash}`;
      headers["x-goog-authuser"] = "0";
    }
  }
  return headers;
}

function findStringByKey(node, key) {
  if (Array.isArray(node)) {
    for (const n of node) {
      const r = findStringByKey(n, key);
      if (r) return r;
    }
  } else if (node && typeof node === "object") {
    for (const [k, v] of Object.entries(node)) {
      if (k === key && typeof v === "string") return v;
      const r = findStringByKey(v, key);
      if (r) return r;
    }
  }
  return null;
}

function ytmItemKind(entry, shelfTitle) {
  if (/^(songs?|tracks?)$/i.test(shelfTitle)) return "song";
  if (/^videos?$/i.test(shelfTitle)) return "video";
  if (shelfTitle) return null;
  const label = entry?.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.[0]?.text?.trim();
  if (/^song$/i.test(label || "")) return "song";
  if (/^video$/i.test(label || "")) return "video";
  const type = findStringByKey(entry, "musicVideoType") || "";
  if (/_ATV$/.test(type)) return "song";
  if (/_(OMV|UGC|OFFICIAL_SOURCE_MUSIC)$/.test(type)) return "video";
  return null;
}

async function searchYtMusic(query, signal) {
  const d = new Date(Date.now() - 24 * 3600 * 1000);
  const pad = (n) => String(n).padStart(2, "0");
  const clientVersion = `1.${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}.01.00`;

  const { data: json } = await http.post(
    `${YTM_URL}/search`,
    {
      context: { client: { clientName: "WEB_REMIX", clientVersion, hl: YTM_HL, gl: YTM_GL }, user: {} },
      query,
    },
    {
      params: { prettyPrint: false },
      timeout: SEARCH_TIMEOUT,
      signal,
      headers: ytmSearchHeaders(),
    },
  );

  const songsShelf = [];
  const videosShelf = [];
  const cardRelated = [];
  let topCard = null;

  const walk = (node, shelfTitle = "") => {
    if (Array.isArray(node)) return node.forEach((n) => walk(n, shelfTitle));
    if (!node || typeof node !== "object") return undefined;
    for (const [key, value] of Object.entries(node)) {
      if (key === "musicCardShelfRenderer") {
        const top = parseYtmCard(value);
        if (top) topCard = { ...top, pickedFrom: "top-card" };
        const cardArtist = ytmCardIsArtist(value) ? ytmRunsText(value.title?.runs) : null;
        for (const entry of value.contents || []) {
          const item = parseYtmItem(entry?.musicResponsiveListItemRenderer || {});
          if (!item) continue;

          if (!item.artist && cardArtist) {
            item.artist = cardArtist;
            item.channel = cardArtist;
          }
          cardRelated.push({ ...item, pickedFrom: "top-related" });
        }
      } else if (key === "musicShelfRenderer") {
        walk(value?.contents, ytmRunsText(value?.title?.runs));
      } else if (key === "musicResponsiveListItemRenderer") {
        const kind = ytmItemKind(value, shelfTitle);
        const item = kind ? parseYtmItem(value) : null;
        if (item) {
          const list = kind === "song" ? songsShelf : videosShelf;
          list.push({ ...item, pickedFrom: `${kind === "song" ? "songs" : "videos"}-shelf #${list.length + 1}` });
        }
      } else {
        walk(value, shelfTitle);
      }
    }
    return undefined;
  };
  walk(ytmSections(json));

  if (!songsShelf.length) {
    throw new Error(`no matching item in the YouTube Music Tracks shelf for "${query}"`);
  }
  logger.debug(
    `[play] YT Music layout: sections=[${ytmSections(json).map((x) => Object.keys(x || {})[0]).join(",")}] ` +
      `songs=${songsShelf.length} related=${cardRelated.length} card=${topCard ? 1 : 0} videos=${videosShelf.length}`,
  );
  const candidates = [
    ...(topCard?.id ? [topCard] : []),
    ...songsShelf,
    ...cardRelated,
  ];

  const seen = new Set();
  const playable = candidates
    .filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)))
    .filter((c) => c.durationSec === null || c.durationSec <= MAX_DURATION_SECONDS)
    .map((candidate) => {
      let score = scoreSearchCandidate(query, candidate);
      if (score >= 0 && candidate.pickedFrom === "top-card") score += 0.15;
      return { candidate, score };
    })
    .filter((item) => item.score >= 0)
    .sort((a, b) => b.score - a.score);

  if (!playable.length) throw new Error(`no confidently matching YouTube Music Tracks item for "${query}"`);

  logger.debug(
    "[play] YT Music matched candidates:",
    playable.slice(0, 5).map(({ candidate, score }) => `${candidate.pickedFrom} [${score.toFixed(2)}]: ${candidate.channel || "?"} - ${candidate.title}`).join(" | "),
  );

  return playable.slice(0, 8).map(({ candidate }) => candidate);
}

async function getYoutubeSuggestions(query, signal) {
  try {
    const { data } = await http.get("https://suggestqueries.google.com/complete/search", {
      params: { client: "firefox", ds: "yt", q: query }, timeout: 5000, signal,
    });
    return Array.isArray(data?.[1]) ? data[1].filter((x) => typeof x === "string" && x.trim()).slice(0, 4) : [];
  } catch (_) { return []; }
}

async function searchYtMusicCandidates(query, signal) {
  const noiseRe = /\b(live|karaoke|instrumental|cover|sped up|slowed|reverb|nightcore|remix|8d)\b/i;
  const userWantsNoise = noiseRe.test(query);
  const suggestions = (await getYoutubeSuggestions(query, signal))
    .filter((s) => userWantsNoise || !noiseRe.test(s))
    .slice(0, 2);
  const queries = [...new Set([query, ...suggestions, `${query} lyrics`])].slice(0, 4);
  const unique = new Map();
  for (const q of queries) {
    try {
      const items = await searchYtMusic(q, signal);
      for (const item of items) if (!unique.has(item.id)) unique.set(item.id, { ...item, searchQuery: q });
    } catch (e) {
      logger.debug(`[play] YT Music candidate search skipped (${q}): ${e.message}`);
    }
  }
  for (const q of queries.slice(1, 3)) {
    try {
      const items = await searchYoutube(q, signal, true);
      for (const item of items) if (item?.id && !unique.has(item.id)) {
        unique.set(item.id, { ...item, artist: item.channel || null, source: "youtube-search", pickedFrom: "YouTube suggestion search", searchQuery: q });
      }
    } catch (e) {
      logger.debug(`[play] YouTube suggestion search skipped (${q}): ${e.message}`);
    }
  }
  return [...unique.values()]
    .map((candidate) => ({ candidate, score: Math.max(scoreSearchCandidate(query, candidate), scoreSearchCandidate(`${query} lyrics`, candidate)) }))
    .filter((x) => x.score >= 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .map((x) => x.candidate);
}

async function azbryRequest(rawQuery, signal) {
  const { data: json } = await http.get(
    "https://api.azbry.com/api/download/ytplay2",
    {
      params: { q: rawQuery },
      timeout: PROVIDER_TIMEOUT,
      signal,
    },
  );

  if (!json?.status || !json?.result?.download) {
    throw new Error(json?.result?.message || json?.message || "no result");
  }

  const r = json.result;
  return {
    title: r.title || null,
    channel: r.channel || null,
    thumbnail: r.thumbnail || null,
    duration: r.duration || null,
    downloadUrl: r.download,
    format: r.format || "mp3",
  };
}

function azbryProvider(rawQuery, signal) {
  return withRetry((s) => azbryRequest(rawQuery, s), signal);
}

function decryptSavetube(base64) {
  const raw = Buffer.from(base64, "base64");
  const iv = raw.subarray(0, 16);
  const encrypted = raw.subarray(16);
  const key = Buffer.from(SAVETUBE_AES_KEY, "hex");
  const decipher = crypto.createDecipheriv("aes-128-cbc", key, iv);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return JSON.parse(decrypted.toString("utf8"));
}

async function savetubeRequest(videoUrl, signal, quality = "128") {
  const { data: cdnData } = await http.get(
    "https://media.savetube.vip/api/random-cdn",
    { timeout: SEARCH_TIMEOUT, signal },
  );
  const cdn = cdnData?.cdn;
  if (!cdn) throw new Error("no CDN available");

  const { data: infoRes } = await http.post(
    `https://${cdn}/v2/info`,
    { url: videoUrl },
    { timeout: PROVIDER_TIMEOUT, signal },
  );
  if (!infoRes?.status) throw new Error(infoRes?.message || "failed to fetch info");

  const info = decryptSavetube(infoRes.data);

  const { data: dl } = await http.post(
    `https://${cdn}/download`,
    { downloadType: "audio", quality, key: info.key },
    { timeout: PROVIDER_TIMEOUT, signal },
  );

  const downloadUrl = dl?.data?.downloadUrl;
  if (!downloadUrl) throw new Error("no download URL returned");

  return {
    title: info.title || null,
    thumbnail: info.thumbnail || null,
    duration: info.durationLabel || null,
    downloadUrl,
    format: "mp3",
  };
}

function savetubeProvider(videoUrl, signal) {
  return withRetry((s) => savetubeRequest(videoUrl, s), signal);
}

async function ytmp3ingRequest(videoUrl, signal) {
  const homeRes = await http.get("https://ytmp3.ing/", {
    timeout: SEARCH_TIMEOUT,
    signal,
    validateStatus: () => true,
  });
  if (homeRes.status !== 200) {
    throw new Error(`homepage returned status ${homeRes.status}`);
  }

  const cookie = (homeRes.headers["set-cookie"] || []).join("; ");
  const csrf = homeRes.data.match(/value="([^"]+)"/)?.[1];
  if (!csrf) throw new Error("failed to get CSRF token");

  const boundary = "----WebKitFormBoundaryAzbry";
  const body = `${boundary}\r\nContent-Disposition: form-data; name="url"\r\n\r\n${videoUrl}\r\n${boundary}--\r\n`;

  const audioRes = await http.post("https://ytmp3.ing/audio", body, {
    headers: {
      "content-type": `multipart/form-data; boundary=${boundary}`,
      "x-csrftoken": csrf,
      cookie,
    },
    timeout: PROVIDER_TIMEOUT,
    signal,
    validateStatus: () => true,
  });

  if (audioRes.status !== 200) {
    throw new Error(`/audio endpoint status ${audioRes.status}`);
  }

  const res = audioRes.data;
  if (!res?.url) throw new Error("no result returned");
  const downloadUrl = Buffer.from(res.url, "base64").toString("utf-8");

  return {
    title: res.filename || null,
    downloadUrl,
    format: "mp3",
  };
}

function ytmp3ingProvider(videoUrl, signal) {
  return withRetry((s) => ytmp3ingRequest(videoUrl, s), signal);
}

async function raceProviders(tasks) {
  if (!tasks.length) throw new Error("no providers available");

  const controllers = tasks.map((task) => task.controller || new AbortController());
  const errors = [];
  let settledIndex = -1;

  const attempts = tasks.map((task, i) =>
    task
      .fn(controllers[i].signal)
      .then((result) => {
        if (!result?.downloadUrl) throw new Error("empty download URL");
        if (settledIndex === -1) {
          settledIndex = i;
          controllers.forEach((c, j) => {
            if (j !== i) c.abort();
          });
        }
        return { provider: task.name, ...result };
      })
      .catch((err) => {
        errors.push(`${task.name}: ${err.message}`);
        throw err;
      }),
  );

  try {
    return await Promise.any(attempts);
  } catch {
    throw new Error(`All providers failed:\n- ${errors.join("\n- ")}`);
  }
}

function toSeconds(value) {
  if (value == null) return null;
  if (typeof value === "number") return Number.isFinite(value) ? Math.round(value) : null;
  const text = String(value).trim();
  if (text.includes(":")) return durationToSeconds(text);
  const n = Number(text);
  return Number.isFinite(n) ? Math.round(n) : null;
}

function cleanTrackText(text) {
  return (text || "")
    .replace(/\s*\|.*$/, "")
    .replace(/\(.*?\)|\[.*?\]|【.*?】/g, " ")
    .replace(/\b(official|lyrics?|lyric video|music video|video|audio|mv|hd|4k|visualizer)\b/gi, " ")
    .replace(/\s+(?:feat|ft)\.?\s.*$/i, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function guessArtistAndTrack(rawTitle, channel) {
  const cleanedTitle = cleanTrackText(rawTitle);
  const cleanChannel = (channel || "")
    .replace(/\s*-\s*Topic$/i, "")
    .replace(/VEVO$/i, "")
    .replace(/\s*official$/i, "")
    .trim();

  const m = cleanedTitle.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (m) return { artist: m[1].trim(), track: m[2].trim() };
  return { artist: cleanChannel === "-" ? "" : cleanChannel, track: cleanedTitle };
}

function lyricsHaveContent(item) {
  return !!item && !item.instrumental && !!(item.syncedLyrics || item.plainLyrics);
}

function lyricsCoreTitle(value) {
  return normalizeForMatch(
    String(value || "")
      .replace(/[\(\[]\s*(?:feat\.?|ft\.?|featuring|with)\b[^)\]]*[)\]]/gi, " ")
      .replace(/\s+\b(?:feat\.?|ft\.?|featuring)\b.*$/i, " ")
      .replace(/\s+-\s+(?:remaster(?:ed)?|live|acoustic|radio edit|extended mix).*$/i, " ")
  );
}

function splitArtistTokens(value) {
  return normalizeForMatch(value)
    .split(/[,/&+]|\b(?:feat\.?|ft\.?|featuring|with|and|x)\b/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function lyricsArtistMatches(target, candidate) {
  const a = normalizeForMatch(target);
  const b = normalizeForMatch(candidate);
  if (!a) return true;
  if (!b) return false;
  if (a === b) return true;
  const left = splitArtistTokens(target);
  const right = splitArtistTokens(candidate);
  return left.some((x) => right.some((y) =>
    x === y || (x.length >= 4 && y.length >= 4 && (x.includes(y) || y.includes(x)))
  ));
}

function lyricsTitleMatches(target, candidate) {
  const a = normalizeForMatch(target);
  const b = normalizeForMatch(candidate);
  if (!a || !b) return false;
  return a === b || (!!lyricsCoreTitle(target) && lyricsCoreTitle(target) === lyricsCoreTitle(candidate));
}

function pickBestLyrics(list, durationSec, opts = {}) {
  const { track = null, artist = null, album = null } = opts;
  const candidates = (list || []).filter((item) => {
    if (!lyricsHaveContent(item) || item.instrumental) return false;
    const candidateTitle = item.trackName || item.name || "";
    const candidateArtist = item.artistName || "";
    if (track && !lyricsTitleMatches(track, candidateTitle)) return false;
    if (artist && !lyricsArtistMatches(artist, candidateArtist)) return false;
    if (durationSec) {
      if (typeof item.duration !== "number" || !Number.isFinite(item.duration)) return false;
      const toleranceSec = Number.isFinite(opts.toleranceSec) ? opts.toleranceSec : LYRICS_AUDIO_TOLERANCE;
      if (Math.abs(item.duration - durationSec) > toleranceSec) return false;
    }
    return true;
  });
  candidates.sort((a, b) => {
    const titleA = normalizeForMatch(a.trackName || a.name) === normalizeForMatch(track || "");
    const titleB = normalizeForMatch(b.trackName || b.name) === normalizeForMatch(track || "");
    if (titleA !== titleB) return titleA ? -1 : 1;
    const artistA = normalizeForMatch(a.artistName) === normalizeForMatch(artist || "");
    const artistB = normalizeForMatch(b.artistName) === normalizeForMatch(artist || "");
    if (artistA !== artistB) return artistA ? -1 : 1;
    const albumA = album && normalizeForMatch(a.albumName) === normalizeForMatch(album);
    const albumB = album && normalizeForMatch(b.albumName) === normalizeForMatch(album);
    if (albumA !== albumB) return albumA ? -1 : 1;
    const syncedDiff = Number(!!b.syncedLyrics) - Number(!!a.syncedLyrics);
    if (syncedDiff !== 0) return syncedDiff;
    const diffA = durationSec && typeof a.duration === "number" ? Math.abs(a.duration - durationSec) : 0;
    const diffB = durationSec && typeof b.duration === "number" ? Math.abs(b.duration - durationSec) : 0;
    return diffA - diffB;
  });
  return candidates[0] || null;
}

function syncedFitsAudio(synced, audioSec) {
  if (!synced || !audioSec) return true;
  const lines = parseLrc(synced);
  if (!lines.length) return true;
  const lastSec = Math.max(...lines.map((l) => l.timeStamp)) / 1000;
  if (lastSec > audioSec + LYRICS_END_SLACK_SECONDS) return false;
  if (audioSec >= 60 && lastSec < audioSec * 0.45) return false;
  return true;
}

function formatLrcTime(ms) {
  const totalCs = Math.round(ms / 10);
  const cs = totalCs % 100;
  const totalSec = Math.floor(totalCs / 100);
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(Math.floor(totalSec / 60))}:${pad(totalSec % 60)}.${pad(cs)}`;
}

function parseLrc(lrc) {
  const out = [];
  const offsetTags = [...String(lrc || "").matchAll(/^[ \t]*\[offset:[ \t]*([+-]?\d+)[ \t]*\][ \t]*\r?$/gim)];
  const offsetMs = offsetTags.length ? Number(offsetTags[offsetTags.length - 1][1]) : 0;
  for (const line of String(lrc || "").split(/\r?\n/)) {
    const stamps = [...line.matchAll(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
    if (!stamps.length) continue;
    const text = line.replace(/\[[^\]]*\]/g, "").trim();
    for (const m of stamps) {
      const frac = m[3] ? Number(m[3].padEnd(3, "0").slice(0, 3)) : 0;
      const base = (Number(m[1]) * 60 + Number(m[2])) * 1000 + frac;
      out.push({ text, timeStamp: Math.max(0, base + offsetMs) });
    }
  }
  return out.sort((a, b) => a.timeStamp - b.timeStamp);
}

async function fetchLrcLib({ title, channel, duration, artist: knownArtist, track: knownTrack, album, tolerance }) {
  try {
    const exact = !!(knownArtist && knownTrack);
    const guess = exact ? null : guessArtistAndTrack(title, channel);
    const artist = exact ? knownArtist : guess.artist;
    const track = exact ? knownTrack : guess.track;
    const durationSec = toSeconds(duration);
    const request = (path, params) => http.get(`${LRCLIB_URL}/${path}`, {
      params,
      timeout: LYRICS_TIMEOUT,
      headers: { "user-agent": "play-bot (LrcLib client)" },
      validateStatus: (status) => status === 200 || status === 404
    });

    const variants = [...new Set([track, cleanTrackText(track)].filter(Boolean))];
    let hit = null;

    for (const candidateTitle of variants) {
      const params = {
        track_name: candidateTitle,
        ...(artist ? { artist_name: artist } : {}),
        ...(exact && album ? { album_name: album } : {}),
        ...(durationSec ? { duration: durationSec } : {})
      };
      try {
        const res = await request("search", params);
        if (res.status === 200 && Array.isArray(res.data)) {
          hit = pickBestLyrics(res.data, durationSec, {
            track: candidateTitle,
            artist,
            album: exact ? album : null,
            toleranceSec: tolerance ?? LYRICS_AUDIO_TOLERANCE
          });
          if (hit) break;
        }
      } catch (_) {}
    }

    if (!hit) {
      const qFallback = exact ? `${track} ${splitArtistTokens(artist)[0] || artist}`.trim() : (cleanTrackText(title) || track);
      try {
        const res = await request("search", {
          q: qFallback,
          ...(durationSec ? { duration: durationSec } : {})
        });
        if (res.status === 200 && Array.isArray(res.data)) {
          hit = pickBestLyrics(res.data, durationSec, {
            track,
            artist,
            toleranceSec: tolerance ?? LYRICS_AUDIO_TOLERANCE
          });
        }
      } catch (_) {}
    }

    if (!hit) return null;
    const synced = hit.syncedLyrics || null;
    const plain = hit.plainLyrics ||
      (synced ? parseLrc(synced).map((line) => line.text).join("\\n") : null);
    return { synced, plain, source: "LrcLib" };
  } catch (e) {
    logger.error("[play] lyrics lookup failed:", e.message);
    return null;
  }
}

function decodeXmlEntities(text) {
  return text.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (m, e) => {
    const l = e.toLowerCase();
    if (l === "amp") return "&";
    if (l === "lt") return "<";
    if (l === "gt") return ">";
    if (l === "quot") return '"';
    if (l === "apos") return "'";
    const code = l[1] === "x" ? parseInt(l.slice(2), 16) : parseInt(l.slice(1), 10);
    return Number.isFinite(code) ? String.fromCodePoint(code) : m;
  });
}

function parseTtmlTime(value) {
  const t = String(value || "").trim();
  const num = (x) => (Number.isFinite(parseFloat(x)) ? parseFloat(x) : 0);
  const c1 = t.indexOf(":");
  if (c1 !== -1) {
    const c2 = t.lastIndexOf(":");
    return c1 === c2
      ? (parseInt(t.slice(0, c1), 10) || 0) * 60 + num(t.slice(c1 + 1))
      : (parseInt(t.slice(0, c1), 10) || 0) * 3600 +
          (parseInt(t.slice(c1 + 1, c2), 10) || 0) * 60 +
          num(t.slice(c2 + 1));
  }
  if (t.endsWith("ms")) return num(t) / 1000;
  const v = num(t.replace(/[smh]$/, ""));
  return t.endsWith("m") ? v * 60 : t.endsWith("h") ? v * 3600 : v;
}

function ttmlAttr(attrs, name) {
  const m = attrs.match(new RegExp(`(?:^|\\s)(?:[\\w-]+:)?${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`));
  return m ? (m[1] ?? m[2] ?? "") : "";
}

function ttmlToLyrics(ttml) {
  const offset = parseFloat((String(ttml).match(/lyricOffset\s*=\s*"([^"]*)"/) || [])[1]) || 0;
  const bodyAt = String(ttml).search(/<body[\s>]/i);
  const src = bodyAt >= 0 ? String(ttml).slice(bodyAt) : String(ttml);

  const lines = [];
  const plainParts = [];
  const tokenRe = /<(\/?)([A-Za-z][\w:.-]*)([^>]*?)(\/?)>|([^<]+)/g;
  let cur = null;

  const finish = () => {
    if (cur && !cur.skipAll) {
      const text = decodeXmlEntities(cur.text).replace(/\s+/g, " ").trim();
      if (text) {
        plainParts.push(text);
        const begin = cur.begin || cur.firstSpan;
        if (begin) {
          lines.push({ timeStamp: Math.max(0, Math.round((parseTtmlTime(begin) + offset) * 1000)), text });
        }
      }
    }
    cur = null;
  };

  let m;
  while ((m = tokenRe.exec(src))) {
    if (m[5] !== undefined) {
      if (cur && cur.skipDepth === 0) cur.text += m[5];
      continue;
    }
    const closing = m[1] === "/";
    const name = m[2].replace(/^.*:/, "").toLowerCase();
    const attrs = m[3] || "";
    const selfClose = m[4] === "/";

    if (name === "p") {
      if (!closing) {
        finish();
        cur = {
          begin: ttmlAttr(attrs, "begin"),
          firstSpan: "",
          text: "",
          skipDepth: 0,
          skipAll: ttmlAttr(attrs, "role") === "x-bg",
        };
        if (selfClose) finish();
      } else {
        finish();
      }
      continue;
    }
    if (!cur) continue;

    if (name === "span") {
      if (!closing) {
        if (!cur.firstSpan) cur.firstSpan = ttmlAttr(attrs, "begin");
        if (cur.skipDepth > 0) {
          if (!selfClose) cur.skipDepth++;
        } else if (["x-bg", "x-translation", "x-roman"].includes(ttmlAttr(attrs, "role"))) {
          if (!selfClose) cur.skipDepth = 1;
        }
      } else if (cur.skipDepth > 0) {
        cur.skipDepth--;
      }
    } else if (name === "br" && cur.skipDepth === 0) {
      cur.text += " ";
    }
  }
  finish();

  lines.sort((a, b) => a.timeStamp - b.timeStamp);
  return {
    synced: lines.length ? lines.map((l) => `[${formatLrcTime(l.timeStamp)}]${l.text}`).join("\n") : null,
    plain: plainParts.length ? plainParts.join("\n") : null,
  };
}

function lrcToPlain(lrc) {
  return parseLrc(lrc).map((l) => l.text).join("\n");
}

async function lyricsApiGet(url, params) {
  const res = await http.get(url, {
    params,
    timeout: LYRICS_TIMEOUT,
    headers: { accept: "application/json", "user-agent": "play-bot (lyrics client)" },
    maxContentLength: 1024 * 1024,
    validateStatus: (status) => status >= 200 && status < 500,
  });
  if (res.status !== 200) return null;
  if (typeof res.data === "string") {
    try {
      return JSON.parse(res.data);
    } catch (_) {
      return null;
    }
  }
  return res.data;
}

async function fetchBetterLyrics({ title, artist, durationSec, album }) {
  if (!title) return null;
  for (const alb of album ? [album, null] : [null]) {
    try {
      const data = await lyricsApiGet(BETTERLYRICS_URL, {
        s: title,
        a: artist || "",
        ...(durationSec ? { d: durationSec } : {}),
        ...(alb ? { al: alb } : {}),
      });
      if (data?.ttml) {
        const { synced, plain } = ttmlToLyrics(data.ttml);
        if (synced || plain) return { synced, plain, source: "BetterLyrics" };
      }
    } catch (_) {}
  }
  return null;
}

function unisonResult(data) {
  const body = data?.data;
  const text = body?.lyrics;
  if (!data?.success || !text || !String(text).trim()) return null;
  const format = String(body.format || "").toLowerCase();
  if (format === "ttml") {
    const { synced, plain } = ttmlToLyrics(text);
    return synced || plain ? { synced, plain, source: "Unison" } : null;
  }
  if (format === "lrc" || /\[\d{1,2}:\d{2}/.test(text)) {
    const synced = parseLrc(text).length ? text : null;
    const plain = synced ? lrcToPlain(text) : String(text).trim();
    return { synced, plain, source: "Unison" };
  }
  return { synced: null, plain: String(text).trim(), source: "Unison" };
}

async function fetchUnison({ title, artist, durationSec, album, videoId }) {
  if (videoId) {
    try {
      const r = unisonResult(await lyricsApiGet(UNISON_URL, { v: videoId }));
      if (r) return r;
    } catch (_) {}
  }
  if (title) {
    try {
      return unisonResult(
        await lyricsApiGet(UNISON_URL, {
          song: title,
          ...(artist ? { artist } : {}),
          ...(album ? { album } : {}),
          ...(durationSec ? { duration: durationSec } : {}),
        }),
      );
    } catch (_) {}
  }
  return null;
}

let scrapeYtmLyrics = async () => null;
try { ({ scrapeYtmLyrics } = require("/scrape/ytm-lyrics.js")); } catch (_) { /* optional provider unavailable on this host */ }

async function fetchYtmTimedLyrics(videoId) {
  if (!videoId) return null;
  try {
    const res = await scrapeYtmLyrics(videoId);
    if (!res || (!res.lrc && !res.plain)) return null;
    const src = res.source ? `YTM (${res.source.replace(/^Source:\s*/i, "")})` : "YouTube Music";
    return { synced: res.lrc || null, plain: res.plain || null, source: src };
  } catch (_) {
    return null;
  }
}

async function fetchLyrics(ctx) {
  try {
    const { title, channel, duration, artist: knownArtist, track: knownTrack, album, artists, videoId, audioSec } = ctx;
    const exact = !!(knownArtist && knownTrack);
    const guess = exact ? null : guessArtistAndTrack(title, channel);
    const shared = {
      title: exact ? knownTrack : guess.track,
      artist: exact ? artists || knownArtist : guess.artist,
      durationSec: audioSec || toSeconds(duration),
      album: exact ? album : null,
      videoId: videoId || null
    };

    const providers = [
      () => fetchYtmTimedLyrics(videoId),
      () => fetchBetterLyrics(shared),
      () => fetchUnison(shared),
      () => fetchLrcLib(audioSec
        ? { ...ctx, duration: audioSec, tolerance: LYRICS_AUDIO_TOLERANCE }
        : ctx)
    ];

    const results = await Promise.all(providers.map(async (fetchProvider) => {
      try {
        return await Promise.race([
          fetchProvider(),
          sleep(LYRICS_PROVIDER_TIMEOUT).then(() => null),
        ]);
      } catch (_) {
        return null;
      }
    }));

    const syncedMatch = results.find((result) =>
      result?.synced && syncedFitsAudio(result.synced, audioSec)
    );
    if (syncedMatch) return syncedMatch;

    const plainMatch = results.find((result) => result?.plain);
    return plainMatch ? { ...plainMatch, synced: null } : null;
  } catch (e) {
    logger.error("[play] lyrics lookup failed:", e.message);
    return null;
  }
}

function lyricsContextForCandidate(candidate) {
  const rawTitle = cleanTrackText(candidate.title || "");
  const isYoutubeVideo = candidate.source === "youtube-search";
  const channel = isYoutubeVideo ? "-" : (candidate.channel || candidate.artist || "-");
  const suffix = ` - ${candidate.channel || ""}`;
  const trackTitle = isYoutubeVideo && candidate.channel &&
    rawTitle.toLowerCase().endsWith(suffix.toLowerCase())
      ? rawTitle.slice(0, -suffix.length).trim()
      : rawTitle;
  return {
    title: trackTitle,
    channel,
    artist: isYoutubeVideo ? null : (candidate.artist || null),
    track: isYoutubeVideo ? null : (trackTitle || null),
    album: isYoutubeVideo ? null : (candidate.album || null),
    artists: isYoutubeVideo ? null : (candidate.channel || candidate.artist || null),
    videoId: candidate.id || null,
    duration: candidate.duration || null,
  };
}

function normalizeChosenCandidate(candidate) {
  if (!candidate || candidate.source !== "youtube-search") return candidate;
  const context = lyricsContextForCandidate(candidate);
  return { ...candidate, title: context.title, uploader: candidate.channel || candidate.uploader || null, channel: null, artist: null, album: null };
}

const NON_LATIN_RE = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\u0400-\u04ff\u0600-\u06ff]/;
const hasNonLatinScript = (text) => NON_LATIN_RE.test(String(text || ""));

async function findBestCandidateWithLyrics(candidates, maxConcurrent = 3, query = "") {
  const queue = (candidates || []).slice(0, 8);
  if (!queue.length) return { candidate: null, lyrics: null };
  const preferLatin = !hasNonLatinScript(query);
  const results = new Array(queue.length);
  let cursor = 0;
  const worker = async () => {
    while (cursor < queue.length) {
      const index = cursor++;
      const candidate = queue[index];
      try {
        const lyrics = await fetchLyrics(lyricsContextForCandidate(candidate));
        results[index] = { candidate, lyrics };
        logger.debug(`[play] lyric candidate ${index + 1}/${queue.length}: ${candidate.artist || candidate.channel || "?"} - ${candidate.title}: ${lyrics ? `${lyrics.source}/${lyrics.synced ? "synced" : "plain"}` : "no lyrics"}`);
      } catch (_) { results[index] = { candidate, lyrics: null }; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(maxConcurrent, queue.length) }, worker));
  const withLyrics = results.map((x, index) => ({ ...x, index }))
    .filter((x) => x.lyrics && (x.lyrics.synced || x.lyrics.plain))
    .sort((a, b) => {
      const syncDiff = Number(!!b.lyrics.synced) - Number(!!a.lyrics.synced);
      if (syncDiff !== 0) return syncDiff;
      if (preferLatin) {
        const aLatin = !hasNonLatinScript(a.lyrics.synced || a.lyrics.plain);
        const bLatin = !hasNonLatinScript(b.lyrics.synced || b.lyrics.plain);
        if (aLatin !== bLatin) return bLatin ? 1 : -1;
      }
      return a.index - b.index;
    });
  if (withLyrics.length) return { candidate: normalizeChosenCandidate(withLyrics[0].candidate), lyrics: withLyrics[0].lyrics };
  return { candidate: normalizeChosenCandidate(results[0]?.candidate || queue[0]), lyrics: null };
}

function mp3DurationSeconds(buf) {
  try {
    let pos = 0;
    if (buf.length > 10 && buf.toString("latin1", 0, 3) === "ID3") {
      pos = 10 + (((buf[6] & 0x7f) << 21) | ((buf[7] & 0x7f) << 14) | ((buf[8] & 0x7f) << 7) | (buf[9] & 0x7f));
    }
    const limit = Math.min(buf.length - 4, pos + 65536);
    for (; pos < limit; pos++) {
      if (buf[pos] !== 0xff || (buf[pos + 1] & 0xe0) !== 0xe0) continue;
      const verBits = (buf[pos + 1] >> 3) & 3;
      const layer = (buf[pos + 1] >> 1) & 3;
      const brIdx = buf[pos + 2] >> 4;
      const srIdx = (buf[pos + 2] >> 2) & 3;
      if (verBits === 1 || layer !== 1 || brIdx === 0 || brIdx === 15 || srIdx === 3) continue;
      const mpeg1 = verBits === 3;
      const bitrate = (mpeg1
        ? [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
        : [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160])[brIdx] * 1000;
      const sampleRate = ({ 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] })[verBits][srIdx];
      const spf = mpeg1 ? 1152 : 576;
      const mono = ((buf[pos + 3] >> 6) & 3) === 3;
      const tagAt = pos + 4 + (mpeg1 ? (mono ? 17 : 32) : mono ? 9 : 17);
      const marker = buf.toString("latin1", tagAt, tagAt + 4);
      if ((marker === "Xing" || marker === "Info") && buf.readUInt32BE(tagAt + 4) & 1) {
        return (buf.readUInt32BE(tagAt + 8) * spf) / sampleRate;
      }
      return ((buf.length - pos) * 8) / bitrate;
    }
  } catch (_) {}
  return null;
}

async function downloadBuffer(url, signal, timeout = DOWNLOAD_TIMEOUT) {
  const res = await http.get(url, {
    responseType: "arraybuffer",
    timeout,
    maxContentLength: 50 * 1024 * 1024,
    signal,
  });
  const contentType = String(res.headers?.["content-type"] || "").toLowerCase();
  if (contentType.includes("text/html")) {
    throw new Error("provider returned HTML instead of audio");
  }
  const buf = Buffer.from(res.data);
  if (!buf.length) throw new Error("downloaded audio is empty");
  return buf;
}

async function resolveSource(input) {
  const isUrl = YT_URL_RE.test(input);
  let found = null;
  let selectedLyrics = null;
  let ytmError = null;

  if (!isUrl) {
    try {
      const candidates = await withRetry((signal) => searchYtMusicCandidates(input, signal), undefined, 1);
      if (candidates.length) {
        const picked = await findBestCandidateWithLyrics(candidates, 3, input);
        found = picked.candidate;
        selectedLyrics = picked.lyrics;
      }
    } catch (e) {
      logger.error("[play] YouTube Music candidate search failed:", e.message);
      ytmError = String(e.message || e).split("\n")[0].slice(0, 80);
    }
  } else {
    found = await searchYoutube(input);
  }
  if (!found && !isUrl) {
    try { found = await withRetry((signal) => searchYoutube(input, signal), undefined, 1); }
    catch (_) { found = null; }
  }

  let result;
  let exactError = null;
  if (found?.url) {
    try {
      result = await raceProviders([
        { name: "savetube", fn: (signal) => savetubeProvider(found.url, signal) },
        { name: "ytmp3ing", fn: (signal) => ytmp3ingProvider(found.url, signal) },
      ]);
    } catch (err) {
      exactError = err;
      logger.error("[play] exact-video providers failed, trying azbry:", err.message);
    }
  }

  if (!result) {
    try {
      if (isUrl) {
        throw new Error("exact-video download providers failed; refusing a text search that could download a different video");
      }
      const r = await azbryProvider(input);
      if (scoreSearchCandidate(input, r) < 0) {
        throw new Error(`result did not match requested song: ${r.title || "unknown title"} - ${r.channel || "unknown artist"}`);
      }
      result = { provider: "azbry-verified", ...r };
      found = { ...r, source: "azbry-verified", id: null, pickedFrom: "verified azbry result" };
      selectedLyrics = null;
    } catch (err) {
      throw new Error(exactError ? `${exactError.message}\n- azbry: ${err.message}` : `azbry: ${err.message}`);
    }
  }

  return { found, result, selectedLyrics, ytmError };
}

function describeTrack(found, result) {
  const useFound = !!found;
  const sources = useFound ? [found, result] : [result];
  const pickMeta = (key) => sources.map((src) => src?.[key]).find(Boolean) || null;

  const title = pickMeta("title") || "Audio Track";
  let channel = pickMeta("channel") || "-";
  if (channel === "-") {
    const uploader = found?.uploader || found?.channel || result?.uploader || result?.channel || null;
    if (uploader) channel = String(uploader).trim();
  }
  const official = useFound && found?.source === "ytmusic";
  return {
    useFound,
    title,
    channel,
    official,
    thumbnailUrl: pickMeta("thumbnail"),
    durationText: pickMeta("duration"),
    officialSec: useFound ? toSeconds(found?.duration) : null,
  };
}

async function resolveLyrics({ found, result, useFound, audioBuffer, selectedLyrics }) {
  const { title, channel, official, durationText } = describeTrack(found, result);
  const audioSec = mp3DurationSeconds(audioBuffer);
  const candidateSec = toSeconds(durationText);
  const preflightMatchesAudio = !!selectedLyrics &&
    (!audioSec || !candidateSec || Math.abs(audioSec - candidateSec) <= LYRICS_AUDIO_TOLERANCE);

  let lyrics = preflightMatchesAudio
    ? selectedLyrics
    : await Promise.race([
        fetchLyrics({
          title,
          channel,
          artist: official ? (found.artist || channel) : (channel !== "-" ? channel : null),
          track: official ? found.title : title,
          album: official ? found.album : null,
          artists: official ? (found.channel || channel) : (channel !== "-" ? channel : null),
          videoId: useFound ? found?.id : null,
          duration: durationText,
          ...(audioSec ? { audioSec } : {}),
        }),
        sleep(25_000).then(() => null),
      ]);
  if (lyrics?.synced && !syncedFitsAudio(lyrics.synced, audioSec)) {
    lyrics = lyrics.plain ? { ...lyrics, synced: null } : null;
  }
  return { lyrics, audioSec, lyricsRematched: !!audioSec && !preflightMatchesAudio };
}

return { YT_URL_RE, resolveSource, describeTrack, resolveLyrics, downloadBuffer, parseLrc, fetchLrcLib, cleanTrackText, syncedFitsAudio, toSeconds, sleep };
})();
const getPlay = () => play;

class UserError extends Error {}

async function resolveTrack(query) {
  const play = getPlay();

  let source;
  try {
    source = await play.resolveSource(query);
  } catch (err) {
    throw new UserError(`Could not get the song:\n${err.message || err}`);
  }
  const { found, result, selectedLyrics } = source;
  const info = play.describeTrack(found, result);

  let audio;
  try {
    audio = await play.downloadBuffer(result.downloadUrl);
  } catch (err) {
    throw new UserError(`Could not download the song audio from ${result.provider}: ${err.message || err}`);
  }

  let { lyrics, audioSec } = await play.resolveLyrics({ found, result, useFound: info.useFound, audioBuffer: audio, selectedLyrics });
  const artist = info.official ? found.artist || info.channel : info.channel !== "-" ? info.channel : "";

  if (!lyrics?.synced) {
    const retry = await Promise.race([
      play.fetchLrcLib({
        title: play.cleanTrackText(info.title),
        channel: artist,
        duration: audioSec || info.durationText,
        tolerance: 8,
      }),
      play.sleep(LYRICS_LOOKUP_TIMEOUT).then(() => null),
    ]);
    if (retry?.synced && play.syncedFitsAudio(retry.synced, audioSec)) lyrics = retry;
  }
  if (!lyrics?.synced) {
    throw new UserError(`I found "${info.title}", but no time-synced lyrics exist for this version. Try adding the artist name.`);
  }

  return { title: info.title, artist, audio, audioSec, lyrics, parsedLrc: play.parseLrc(lyrics.synced) };
}

function parseCliArgs(argv) {
  const args = argv.slice(2);
  let output = "";
  let template = "1";
  let blur = String(process.env.LYRICS_MOTION_BLUR || "").toLowerCase() !== "off";
  let help = false;
  const rest = [];

  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === "-h" || a === "--help") {
      help = true;
    } else if (a === "--no-blur") {
      blur = false;
    } else if (a === "-o" || a === "--output") {
      output = args[i + 1] || "";
      i += 1;
    } else if (a.startsWith("--output=")) {
      output = a.slice("--output=".length);
    } else if (a === "-t" || a === "--template" || a === "--ui") {
      template = args[i + 1] || "1";
      i += 1;
    } else if (a.startsWith("--template=")) {
      template = a.slice("--template=".length);
    } else if (a.startsWith("--ui=")) {
      template = a.slice("--ui=".length);
    } else {
      rest.push(a);
    }
  }

  return { input: rest.join(" ").trim(), output, template, blur, help };
}

function printHelp() {
  console.log(
    `LYRICS MOTION CLI (Recode by Kyuu)\n\n` +
      `Usage:\n` +
      `  node lyricsmotion.js "<song title> [start-end]" [-t 1|2|3|4|5|6] [-o output.mp4] [--no-blur]\n\n` +
      `Templates:\n` +
      `  1 / tokyo : Tokyo Night Floating Card (default)\n` +
      `  2 / neon  : Neon Crimson Code + Top Pill + Bottom Waveform\n` +
      `  3 / ember : Mac Terminal Window + Segmented Golden Bar\n` +
      `  4 / ide   : Antigravity IDE + Next.js Terminal + Zoom In/Out\n` +
      `  5 / 3d    : 3D Skewed Macro + Audio-Reactive Dynamic Colors\n` +
      `  6 / type  : Kinetic Typography (big bold lyrics, one line at a time)\n\n` +
      `Examples:\n` +
      `  node lyricsmotion.js "seize the day avenged sevenfold 0:58-1:25" -t 4\n` +
      `  node lyricsmotion.js "about you the 1975" 1:00-1:30 -t 2 -o about-you.mp4`,
  );
}

async function runCli(argv = process.argv) {
  const { input, output, template, blur, help } = parseCliArgs(argv);
  if (help || !input) {
    printHelp();
    process.exitCode = help ? 0 : 1;
    return null;
  }

  const { query, start, end } = motion.parseClipRange(input);
  if (!query) {
    printHelp();
    process.exitCode = 1;
    return null;
  }

  if (start !== null) {
    const lengthError = motion.checkClipLength(start, end);
    if (lengthError) {
      console.error(`[error] ${lengthError}`);
      process.exitCode = 1;
      return null;
    }
  }

  const audioPath = getTempFile("lyricsmotion", "audio", "mp3");
  try {
    console.log(`[search] ${query}`);
    const track = await resolveTrack(query);

    let clipStart = start;
    let clipEnd = end;
    if (clipStart === null) {
      const first = track.parsedLrc.find((line) => /[\p{L}\p{N}]/u.test(line.text));
      clipStart = Math.max(0, Math.floor((first ? first.timeStamp : 0) / 1000 - 0.5));
      if (track.audioSec) {
        const maxAutoStart = Math.max(0, Math.floor(track.audioSec) - DEFAULT_CLIP_SECONDS);
        clipStart = Math.min(clipStart, maxAutoStart);
      }
      clipEnd = clipStart + DEFAULT_CLIP_SECONDS;
    }
    if (track.audioSec) {
      if (clipStart >= track.audioSec - motion.MIN_CLIP_SECONDS) {
        throw new UserError(`That start time is past the end of the song (${motion.formatClock(track.audioSec)} long).`);
      }
      clipEnd = Math.min(clipEnd, Math.floor(track.audioSec));
    }
    const lengthError = motion.checkClipLength(clipStart, clipEnd);
    if (lengthError) throw new UserError(lengthError);

    let lyrics = motion.selectLyricLines(track.parsedLrc, clipStart, clipEnd);
    if (!lyrics.length) {
      const hasText = (line) => /[\p{L}\p{N}]/u.test(line.text);
      const next = track.parsedLrc.find((line) => hasText(line) && line.timeStamp / 1000 >= clipStart) ||
        track.parsedLrc.find(hasText);
      if (next) {
        const length = clipEnd - clipStart;
        clipStart = Math.max(0, Math.floor(next.timeStamp / 1000 - 0.5));
        clipEnd = clipStart + length;
        if (track.audioSec) clipEnd = Math.min(clipEnd, Math.floor(track.audioSec));
        if (clipEnd - clipStart < motion.MIN_CLIP_SECONDS) clipStart = Math.max(0, clipEnd - length);
        lyrics = motion.selectLyricLines(track.parsedLrc, clipStart, clipEnd);
        console.log("[note] no lyrics in requested range, clip moved automatically");
      }
    }
    if (!lyrics.length) {
      throw new UserError("I couldn't find any lyric lines to show for this song.");
    }

    const duration = clipEnd - clipStart;
    const safeName = (slug(track.title) || "lyricsmotion").replace(/\s+/g, "-").slice(0, 48);
    const outPath = path.resolve(output || `${safeName}.mp4`);
    const script = motion.buildScript({ lyrics, title: track.title, artist: track.artist, durationSec: duration, template });

    console.log(`[track] ${track.title}${track.artist ? ` - ${track.artist}` : ""}`);
    console.log(`[clip] ${motion.formatClock(clipStart)} - ${motion.formatClock(clipEnd)} (${Math.round(duration)}s) | lyrics: ${track.lyrics.source || "synced"}`);
    console.log(`[render] writing ${outPath} ...`);

    await fs.promises.writeFile(audioPath, track.audio);
    await motion.renderLyricsVideo({
      createCanvas,
      audioPath,
      outputPath: outPath,
      startSec: clipStart,
      durationSec: duration,
      script,
      blur,
      template,
    });

    const stat = await fs.promises.stat(outPath);
    console.log(`[done] ${outPath} (${stat.size} bytes)`);
    return outPath;
  } catch (err) {
    const message = err instanceof UserError ? err.message : (err?.message || String(err));
    console.error(`[error] ${message}`);
    process.exitCode = 1;
    return null;
  } finally {
    safeUnlink(audioPath);
  }
}

if (require.main === module) {
  runCli(process.argv);
}

module.exports = {
  runCli,
  resolveTrack,
  parseCliArgs,
  _getPlay: getPlay,
  _motion: { ...motion, lyricToCode, revealedAt, activeLineAt, createRenderer, parseTimeToken },
};
