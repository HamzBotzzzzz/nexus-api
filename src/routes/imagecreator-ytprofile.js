// Fake YouTube profile card canvas — adapted for Nexus API
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const fsSync = require("node:fs");
let _cv; const cv=()=>_cv||(_cv=require('@napi-rs/canvas'));
const createCanvas=(...a)=>cv().createCanvas(...a);
const loadImage=(...a)=>cv().loadImage(...a);
const GlobalFonts={registerFromPath:(...a)=>cv().GlobalFonts.registerFromPath(...a)};

const FONT_DIR = process.env.FONT_DIR || path.join(os.tmpdir(), "yt-profile-fonts");
const ROBOTO_FONTS = [
  ["Roboto-Regular.ttf", "Roboto", "https://github.com/googlefonts/roboto-2/raw/main/src/hinted/Roboto-Regular.ttf"],
  ["Roboto-Medium.ttf", "Roboto Medium", "https://github.com/googlefonts/roboto-2/raw/main/src/hinted/Roboto-Medium.ttf"],
  ["Roboto-Bold.ttf", "Roboto Bold", "https://github.com/googlefonts/roboto-2/raw/main/src/hinted/Roboto-Bold.ttf"],
  ["RobotoCondensed-Bold.ttf", "Roboto Condensed", "https://github.com/googlefonts/roboto-2/raw/main/src/hinted/RobotoCondensed-Bold.ttf"],
];

let fontsReady = false;
async function ensureFonts() {
  if (fontsReady) return;
  await fs.mkdir(FONT_DIR, { recursive: true });
  await Promise.all(
    ROBOTO_FONTS.map(async ([file, family, url]) => {
      const dest = path.join(FONT_DIR, file);
      if (!fsSync.existsSync(dest)) {
        const res = await fetch(url);
        if (res.ok) await fs.writeFile(dest, Buffer.from(await res.arrayBuffer()));
      }
      if (fsSync.existsSync(dest)) GlobalFonts.registerFromPath(dest, family);
    })
  );
  const emojiPath = "/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf";
  if (fsSync.existsSync(emojiPath)) GlobalFonts.registerFromPath(emojiPath, "Noto Color Emoji");
  fontsReady = true;
}

const F_REG = `"Roboto", "Noto Color Emoji", sans-serif`;
const F_MED = `"Roboto Medium", "Roboto", "Noto Color Emoji", sans-serif`;
const F_BOLD = `"Roboto Bold", "Roboto", "Noto Color Emoji", sans-serif`;
const F_COND = `"Roboto Condensed", "Roboto Bold", "Noto Color Emoji", sans-serif`;

async function resolveImgBuffer(src) {
  if (!src) return null;
  if (/^data:/i.test(src)) {
    const b64 = src.split(",")[1];
    return b64 ? Buffer.from(b64, "base64") : null;
  }
  if (/^https?:\/\//i.test(src)) {
    const res = await fetch(src, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      },
    });
    if (!res.ok) return null;
    return Buffer.from(await res.arrayBuffer());
  }
  return fs.readFile(src);
}

async function loadImgSafe(src) {
  try {
    const buf = await resolveImgBuffer(src);
    if (!buf) return null;
    return await loadImage(buf);
  } catch {
    return null;
  }
}

async function drawSvg(ctx, svgStr, x, y, w, h) {
  const img = await loadImage(Buffer.from(svgStr));
  ctx.drawImage(img, x, y, w, h);
}

function roundRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawCover(ctx, img, x, y, w, h, r = 0) {
  ctx.save();
  if (r > 0) {
    roundRect(ctx, x, y, w, h, r);
    ctx.clip();
  }
  const iw = img.width;
  const ih = img.height;
  const scale = Math.max(w / iw, h / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  const dx = x + (w - dw) / 2;
  const dy = y + (h - dh) / 2;
  ctx.drawImage(img, dx, dy, dw, dh);
  ctx.restore();
}

function truncateLine(ctx, text, maxW, suffix = "...") {
  const s = String(text ?? "");
  if (ctx.measureText(s).width <= maxW) return s;
  let lo = 0;
  let hi = s.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(s.slice(0, mid) + suffix).width <= maxW) lo = mid;
    else hi = mid - 1;
  }
  return s.slice(0, lo).trimEnd() + suffix;
}

function wrapLines(ctx, text, maxW, maxLines = 2) {
  const words = String(text ?? "").split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = "";
  for (let i = 0; i < words.length; i++) {
    const test = cur ? `${cur} ${words[i]}` : words[i];
    if (ctx.measureText(test).width <= maxW) {
      cur = test;
    } else {
      if (cur) lines.push(cur);
      cur = words[i];
      if (lines.length === maxLines - 1) {
        const rest = [cur, ...words.slice(i + 1)].join(" ");
        lines.push(truncateLine(ctx, rest, maxW));
        return lines;
      }
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines;
}

async function scrapeYtChannel(channelOrHandle, { lang = "id-ID,id;q=0.9,en-US;q=0.8" } = {}) {
  let target = String(channelOrHandle || "").trim();
  if (!target) throw new Error("Channel handle atau URL wajib diisi");
  if (!/^https?:\/\//i.test(target)) {
    target = `https://www.youtube.com/${target.startsWith("@") ? target : `@${target}`}`;
  }
  target = target.replace(/\/+$/, "");
  if (!/\/videos$/i.test(target)) target += "/videos";

  const res = await fetch(target, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      "Accept-Language": lang,
    },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} untuk ${target}`);
  const html = await res.text();
  const m = html.match(/var ytInitialData = (\{[\s\S]*?\});<\/script>/);
  if (!m) throw new Error("ytInitialData tidak ditemukan");
  const d = JSON.parse(m[1]);

  const hdr = d.header?.pageHeaderRenderer?.content?.pageHeaderViewModel;
  const meta = d.metadata?.channelMetadataRenderer;
  const name = meta?.title || hdr?.title?.dynamicTextViewModel?.text?.content || target;
  const vanity = meta?.vanityChannelUrl || "";
  const handle = vanity.includes("@")
    ? "@" + vanity.split("@")[1]
    : hdr?.metadata?.contentMetadataViewModel?.metadataRows?.[0]?.metadataParts?.[0]?.text?.content || "";

  const rawAvatar = hdr?.image?.decoratedAvatarViewModel?.avatar?.avatarViewModel?.image?.sources?.slice(-1)?.[0]?.url || null;
  const avatar = rawAvatar ? rawAvatar.replace(/=s\d+(-|$)/, "=s900$1") : null;
  const rawBanner = hdr?.banner?.imageBannerViewModel?.image?.sources?.slice(-1)?.[0]?.url || null;
  const banner = rawBanner ? rawBanner.replace(/=w\d+(-|$)/, "=w2560$1") : null;
  const bio = meta?.description || hdr?.description?.descriptionPreviewViewModel?.description?.content || "";

  let subscribers = "";
  let videosCount = "";
  const rows = hdr?.metadata?.contentMetadataViewModel?.metadataRows || [];
  for (const r of rows) {
    for (const part of r.metadataParts || []) {
      const acc = part.accessibilityLabel || "";
      const txt = part.text?.content || "";
      if (/subscriber/i.test(acc)) {
        const parts = acc.split(",").map((s) => s.trim());
        subscribers = parts[0] || "";
        if (parts[1]) videosCount = parts[1];
      } else if (/subscriber/i.test(txt)) {
        subscribers = txt;
      } else if (/video/i.test(txt)) {
        videosCount = txt;
      }
    }
  }

  const tabs = d.contents?.twoColumnBrowseResultsRenderer?.tabs || [];
  const sel = tabs.find((t) => t.tabRenderer?.selected) || tabs[1] || tabs[0];
  const rawItems = sel?.tabRenderer?.content?.richGridRenderer?.contents || [];
  const videos = [];
  for (const item of rawItems) {
    const vm = item.richItemRenderer?.content?.lockupViewModel;
    if (vm) {
      const lm = vm.metadata?.lockupMetadataViewModel;
      const metaParts = lm?.metadata?.contentMetadataViewModel?.metadataRows?.[0]?.metadataParts || [];
      const durBadge =
        vm.contentImage?.thumbnailViewModel?.overlays?.[0]?.thumbnailBottomOverlayViewModel?.badges?.[0]?.thumbnailBadgeViewModel?.text || "";
      videos.push({
        title: lm?.title?.content || "Untitled",
        views: metaParts[0]?.text?.content || "",
        age: metaParts[1]?.text?.content || "",
        duration: durBadge,
        thumb: vm.contentImage?.thumbnailViewModel?.image?.sources?.slice(-1)?.[0]?.url || null,
      });
      continue;
    }
    const vr = item.richItemRenderer?.content?.videoRenderer;
    if (vr) {
      videos.push({
        title: vr.title?.runs?.[0]?.text || "Untitled",
        views: vr.shortViewCountText?.simpleText || vr.viewCountText?.simpleText || "",
        age: vr.publishedTimeText?.simpleText || "",
        duration: vr.lengthText?.simpleText || "",
        thumb: vr.thumbnail?.thumbnails?.slice(-1)?.[0]?.url || null,
      });
    }
  }

  const verified = Boolean(
    hdr?.title?.dynamicTextViewModel?.rendererContext?.accessibilityContext?.label?.includes("Verified") ||
      d.header?.c4TabbedHeaderRenderer?.badges?.length
  );
  return { name, handle, verified, subscribers, videosCount, bio, avatar, banner, videos };
}

async function renderYtProfile({
  mode = "desktop",
  theme = "dark",
  name = "Nexus API",
  handle = "@nexusapi",
  verified = true,
  subscribers = "1.24M subscribers",
  videosCount = "342 videos",
  bio = "Coding, automation, reverse engineering & web scrapers.",
  link = "nexus.boxd.sh",
  moreLinks = "and 2 more links",
  avatar = null,
  banner = null,
  subscribed = false,
  isOwn = false,
  showJoin = true,
  activeTab = "Videos",
  tabs = ["Home", "Videos", "Shorts", "Live", "Playlists", "Posts"],
  sortChips = ["Latest", "Popular", "Oldest"],
  activeChip = "Latest",
  showTopbar = true,
  videos = [],
  out = "./yt-profile-vs2.png",
} = {}) {
  await ensureFonts();
  const isDark = theme === "dark";
  const bg = isDark ? "#0f0f0f" : "#ffffff";
  const fg = isDark ? "#f1f1f1" : "#0f0f0f";
  const muted = isDark ? "#aaaaaa" : "#606060";
  const border = isDark ? "rgba(255,255,255,0.14)" : "rgba(0,0,0,0.12)";
  const btnBg = subscribed
    ? isDark
      ? "rgba(255,255,255,0.12)"
      : "rgba(0,0,0,0.06)"
    : isDark
      ? "#f1f1f1"
      : "#0f0f0f";
  const btnFg = subscribed ? fg : isDark ? "#0f0f0f" : "#ffffff";
  const secBtnBg = isDark ? "rgba(255,255,255,0.1)" : "rgba(0,0,0,0.05)";
  const linkColor = isDark ? "#3ea6ff" : "#065fd4";
  const iconStroke = isDark ? "#f5f5f5" : fg;

  const isMobile = String(mode).toLowerCase() === "mobile";
  const pageWidth = isMobile ? 412 : 1200;
  const dpr = isMobile ? 4 : 2;

  const resolvedTabs =
    isMobile && isOwn && tabs.join(",") === "Home,Videos,Shorts,Live,Playlists,Posts"
      ? ["Video", "Shorts", "Playlist", "Postingan"]
      : tabs;
  const resolvedActiveTab = isMobile && isOwn && activeTab === "Videos" ? "Video" : activeTab;
  const resolvedChips =
    isMobile && isOwn && sortChips.join(",") === "Latest,Popular,Oldest"
      ? ["Terbaru", "Populer", "Terlama"]
      : sortChips;
  const resolvedActiveChip = isMobile && isOwn && activeChip === "Latest" ? "Terbaru" : activeChip;

  const vidList = (videos || []).slice(0, 3);
  const [avatarImg, bannerImg, ...thumbImgs] = await Promise.all([
    loadImgSafe(avatar),
    loadImgSafe(banner),
    ...vidList.map((v) => loadImgSafe(v.thumb)),
  ]);

  // Pre-calculate total height
  let totalH = 0;
  if (isMobile) {
    totalH += showTopbar ? 48 : 0;
    totalH += 102 + 14; // banner
    totalH += 72 + 12; // header
    if (bio) totalH += 18 + 10;
    if (link) totalH += 18 + 12;
    totalH += isOwn ? 36 + 8 + 36 + 10 : 36 + 10; // actions
    totalH += 42; // tabs
    if (vidList.length > 0 && ["videos", "video"].includes(String(resolvedActiveTab).toLowerCase()) && resolvedChips.length) {
      totalH += 12 + 30;
    }
    if (vidList.length > 0) {
      totalH += 14 + vidList.length * 83 + (vidList.length - 1) * 12;
    }
    totalH += 18 + 52 + 10; // bottom nav + bottom padding
  } else {
    totalH = 840;
  }

  const canvas = createCanvas(pageWidth * dpr, totalH * dpr);
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);
  ctx.textBaseline = "top";

  // Background
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, pageWidth, totalH);

  // Common SVGs
  const verifiedSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${muted}"><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10 10-4.5 10-10S17.5 2 12 2zm-1.9 14.7L6 12.6l1.5-1.5 2.6 2.6 6.4-6.4 1.5 1.5-7.9 7.9z"/></svg>`;
  const searchSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${fg}"><path d="m20.87 20.17-5.59-5.59A6.96 6.96 0 0 0 17 10c0-3.87-3.13-7-7-7s-7 3.13-7 7 3.13 7 7 7a6.96 6.96 0 0 0 4.58-1.72l5.59 5.59.7-.7zM10 16c-3.31 0-6-2.69-6-6s2.69-6 6-6 6 2.69 6 6-2.69 6-6 6z"/></svg>`;
  const dotsSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${muted}"><path d="M12 16.5c.83 0 1.5.67 1.5 1.5s-.67 1.5-1.5 1.5-1.5-.67-1.5-1.5.67-1.5 1.5-1.5zM10.5 12c0 .83.67 1.5 1.5 1.5s1.5-.67 1.5-1.5-.67-1.5-1.5-1.5-1.5.67-1.5 1.5zm0-6c0 .83.67 1.5 1.5 1.5s1.5-.67 1.5-1.5-.67-1.5-1.5-1.5-1.5.67-1.5 1.5z"/></svg>`;
  const hDotsSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${muted}"><path d="M6 10c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm12 0c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm-6 0c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z"/></svg>`;
  const analyticsSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${fg}" stroke-width="1.6"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M8 16v-5M12 16V8M16 16v-3" stroke-linecap="round"/></svg>`;
  const pencilSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${fg}" stroke-width="1.6" stroke-linejoin="round"><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>`;
  const commSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${fg}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="3.5"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a3.5 3.5 0 0 1 0 6.75"/></svg>`;
  const playMetaSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${muted}" stroke-width="1.5" stroke-linejoin="round"><polygon points="6,4 19,12 6,20"/></svg>`;
  const globeSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="98 70 168 166" fill="none" stroke="${iconStroke}" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"><circle cx="182" cy="153" r="68"/><ellipse cx="182" cy="153" rx="28" ry="68"/><path d="M114 153H250"/></svg>`;
  const likeSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="332 72 152 158" fill="none" stroke="${iconStroke}" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"><path d="M349 171Q350 159 363 158L376 156L396 93Q400 83 410 88Q427 96 426 112L418 138L452 141Q470 143 469 160L461 198Q457 214 440 215Q408 219 380 208L358 201Q348 198 348 189Z"/></svg>`;
  const commentSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="696 78 158 156" fill="none" stroke="${iconStroke}" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"><path d="M724 93H824Q838 93 838 107V188Q838 202 824 202H779L752 219L745 202H724Q710 202 710 188V107Q710 93 724 93Z"/><path d="M741 132H806M741 161H779"/></svg>`;

  if (isMobile) {
    let y = 0;

    // Mobile Topbar
    if (showTopbar) {
      const backSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${fg}"><path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/></svg>`;
      const castSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${fg}"><path d="M1 18v3h3c0-1.66-1.34-3-3-3zm0-4v2c2.76 0 5 2.24 5 5h2c0-3.87-3.13-7-7-7zm0-4v2a9 9 0 0 1 9 9h2c0-6.08-4.93-11-11-11zm20-7H3c-1.1 0-2 .9-2 2v3h2V5h18v14h-7v2h7c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2z"/></svg>`;
      const dotsFgSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${fg}"><path d="M12 16.5c.83 0 1.5.67 1.5 1.5s-.67 1.5-1.5 1.5-1.5-.67-1.5-1.5.67-1.5 1.5-1.5zM10.5 12c0 .83.67 1.5 1.5 1.5s1.5-.67 1.5-1.5-.67-1.5-1.5-1.5-1.5.67-1.5 1.5zm0-6c0 .83.67 1.5 1.5 1.5s1.5-.67 1.5-1.5-.67-1.5-1.5-1.5-1.5.67-1.5 1.5z"/></svg>`;
      await drawSvg(ctx, backSvg, 16, 13, 22, 22);
      if (!isOwn) await drawSvg(ctx, castSvg, pageWidth - 16 - 22 - 18 - 20 - 18 - 22, 13, 22, 22);
      await drawSvg(ctx, searchSvg, pageWidth - 16 - 18 - 18 - 20, 14, 20, 20);
      await drawSvg(ctx, dotsFgSvg, pageWidth - 16 - 18, 15, 18, 18);
      y += 48;
    }

    // Banner
    if (bannerImg) {
      drawCover(ctx, bannerImg, 16, y, pageWidth - 32, 102, 12);
    } else {
      const grad = ctx.createLinearGradient(16, y, pageWidth - 16, y + 102);
      grad.addColorStop(0, "#1e1b4b");
      grad.addColorStop(0.45, "#312e81");
      grad.addColorStop(1, "#7c3aed");
      ctx.fillStyle = grad;
      roundRect(ctx, 16, y, pageWidth - 32, 102, 12);
      ctx.fill();
    }
    y += 102 + 14;

    // Header (Avatar + Info)
    if (avatarImg) {
      drawCover(ctx, avatarImg, 16, y, 72, 72, 36);
    } else {
      ctx.fillStyle = "#27272a";
      roundRect(ctx, 16, y, 72, 72, 36);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.font = `28px ${F_BOLD}`;
      ctx.textAlign = "center";
      ctx.fillText((name || "Y").slice(0, 1).toUpperCase(), 52, y + 20);
      ctx.textAlign = "left";
    }

    const infoX = 16 + 72 + 14;
    const infoMaxW = pageWidth - 16 - infoX;
    ctx.fillStyle = fg;
    ctx.font = `24px ${F_COND}`;
    const cnameW = Math.min(ctx.measureText(name).width, infoMaxW - (verified ? 22 : 0));
    const displayCname = truncateLine(ctx, name, infoMaxW - (verified ? 22 : 0));
    ctx.fillText(displayCname, infoX, y + 4);
    if (verified) {
      await drawSvg(ctx, verifiedSvg, infoX + cnameW + 6, y + 8, 16, 16);
    }

    ctx.fillStyle = fg;
    ctx.font = `13px ${F_REG}`;
    ctx.fillText(handle, infoX, y + 34);

    ctx.fillStyle = muted;
    ctx.font = `13px ${F_REG}`;
    ctx.fillText(`${subscribers} • ${videosCount}`, infoX, y + 52);

    y += 72 + 12;

    // Bio
    if (bio) {
      const moreText = isOwn ? "...selengkapnya" : "...more";
      ctx.font = `13px ${F_MED}`;
      const moreW = ctx.measureText(moreText).width;
      ctx.font = `13px ${F_REG}`;
      const bioMaxW = Math.min(245, pageWidth - 32 - moreW - 6);
      const bioTxt = truncateLine(ctx, bio, bioMaxW, "");
      const bioW = ctx.measureText(bioTxt).width;
      ctx.fillStyle = muted;
      ctx.fillText(bioTxt, 16, y);
      ctx.fillStyle = fg;
      ctx.font = `13px ${F_MED}`;
      ctx.fillText(moreText, 16 + bioW + 2, y);
      y += 18 + 10;
    }

    // Links
    if (link) {
      ctx.font = `12.5px ${F_MED}`;
      ctx.fillStyle = linkColor;
      ctx.fillText(link, 16, y);
      const lw = ctx.measureText(link).width;
      if (moreLinks) {
        ctx.fillStyle = fg;
        ctx.fillText(` ${moreLinks}`, 16 + lw + 2, y);
      }
      y += 18 + 12;
    }

    // Actions
    if (isOwn) {
      const halfW = (pageWidth - 32 - 8) / 2;
      ctx.textBaseline = "middle";
      for (const [idx, item] of [
        { label: "Analytics", svg: analyticsSvg, sw: 18 },
        { label: "Edit channel", svg: pencilSvg, sw: 17 },
      ].entries()) {
        const bx = 16 + idx * (halfW + 8);
        ctx.fillStyle = secBtnBg;
        roundRect(ctx, bx, y, halfW, 36, 18);
        ctx.fill();
        ctx.font = `14px ${F_MED}`;
        const tw = ctx.measureText(item.label).width;
        const startX = bx + (halfW - (item.sw + 7 + tw)) / 2;
        await drawSvg(ctx, item.svg, startX, y + (36 - item.sw) / 2, item.sw, item.sw);
        ctx.fillStyle = fg;
        ctx.fillText(item.label, startX + item.sw + 7, y + 18.5);
      }
      y += 36 + 8;

      ctx.fillStyle = secBtnBg;
      roundRect(ctx, 16, y, pageWidth - 32, 36, 18);
      ctx.fill();
      ctx.font = `14px ${F_MED}`;
      const kw = ctx.measureText("Komunitas").width;
      const kStartX = 16 + (pageWidth - 32 - (18 + 7 + kw)) / 2;
      await drawSvg(ctx, commSvg, kStartX, y + 9, 18, 18);
      ctx.fillStyle = fg;
      ctx.fillText("Komunitas", kStartX + 25, y + 18.5);
      ctx.textBaseline = "top";
      y += 36 + 10;
    } else {
      ctx.textBaseline = "middle";
      const subLabel = subscribed ? "Subscribed" : "Subscribe";
      const subW = showJoin ? pageWidth - 32 - 8 - 80 : pageWidth - 32;
      ctx.fillStyle = btnBg;
      roundRect(ctx, 16, y, subW, 36, 18);
      ctx.fill();
      ctx.fillStyle = btnFg;
      ctx.font = `14px ${F_MED}`;
      const sw = ctx.measureText(subLabel).width;
      ctx.fillText(subLabel, 16 + (subW - sw) / 2, y + 18.5);
      if (showJoin) {
        ctx.fillStyle = secBtnBg;
        roundRect(ctx, 16 + subW + 8, y, 80, 36, 18);
        ctx.fill();
        ctx.fillStyle = fg;
        const jw = ctx.measureText("Join").width;
        ctx.fillText("Join", 16 + subW + 8 + (80 - jw) / 2, y + 18.5);
      }
      ctx.textBaseline = "top";
      y += 36 + 10;
    }

    // Tabs
    y += 4;
    let tx = 16;
    for (const t of resolvedTabs) {
      const isAct = t.toLowerCase() === String(resolvedActiveTab).toLowerCase();
      ctx.font = `14px ${F_MED}`;
      const tw = ctx.measureText(t).width;
      ctx.fillStyle = isAct ? fg : muted;
      ctx.fillText(t, tx + 2, y + 10);
      if (isAct) {
        ctx.fillStyle = fg;
        roundRect(ctx, tx, y + 35.5, tw + 4, 2.5, 1.25);
        ctx.fill();
      }
      tx += tw + 4 + 20;
    }
    ctx.fillStyle = border;
    ctx.fillRect(0, y + 38, pageWidth, 1);
    y += 39;

    // Sort Chips
    if (vidList.length > 0 && ["videos", "video"].includes(String(resolvedActiveTab).toLowerCase()) && resolvedChips.length) {
      y += 12;
      let cx = 16;
      ctx.font = `13px ${F_MED}`;
      ctx.textBaseline = "middle";
      for (const c of resolvedChips) {
        const isAct = c === resolvedActiveChip;
        const cw = ctx.measureText(c).width + 22;
        ctx.fillStyle = isAct ? fg : secBtnBg;
        roundRect(ctx, cx, y, cw, 28, 8);
        ctx.fill();
        ctx.fillStyle = isAct ? bg : fg;
        ctx.fillText(c, cx + 11, y + 14.5);
        cx += cw + 8;
      }
      ctx.textBaseline = "top";
      y += 28;
    }

    // Video Rows
    if (vidList.length > 0) {
      y += 14;
      for (let i = 0; i < vidList.length; i++) {
        const v = vidList[i];
        const tImg = thumbImgs[i];
        if (tImg) {
          drawCover(ctx, tImg, 16, y, 148, 83, 8);
        } else {
          ctx.fillStyle = "#222222";
          roundRect(ctx, 16, y, 148, 83, 8);
          ctx.fill();
        }
        if (v.duration) {
          ctx.font = `11px ${F_MED}`;
          const dw = ctx.measureText(v.duration).width + 10;
          ctx.fillStyle = "rgba(0,0,0,0.82)";
          roundRect(ctx, 16 + 148 - 6 - dw, y + 83 - 6 - 17, dw, 17, 4);
          ctx.fill();
          ctx.fillStyle = "#ffffff";
          ctx.fillText(v.duration, 16 + 148 - 6 - dw + 5, y + 83 - 6 - 14.5);
        }

        const rx = 16 + 148 + 12;
        const rMaxW = pageWidth - 16 - 18 - 6 - rx;
        ctx.fillStyle = fg;
        ctx.font = `13.5px ${F_REG}`;
        const lines = wrapLines(ctx, v.title || "Untitled Video", rMaxW, 2);
        let ty = y + 1;
        for (const ln of lines) {
          ctx.fillText(ln, rx, ty);
          ty += 17;
        }
        ty += 2;

        // Meta line
        ctx.font = `12px ${F_REG}`;
        ctx.fillStyle = muted;
        if (isOwn) {
          await drawSvg(ctx, playMetaSvg, rx, ty + 1, 13, 13);
          ctx.textBaseline = "middle";
          const viewsStr = v.views || "876";
          const ageStr = v.age || "1 bln lalu";
          ctx.fillText(viewsStr, rx + 19, ty + 7.5);
          const vw = ctx.measureText(viewsStr).width;
          ctx.fillText(ageStr, rx + 19 + vw + 6, ty + 7.5);
          ty += 19;

          // Stats row (Globe, Like, Comment)
          await drawSvg(ctx, globeSvg, rx, ty, 16, 16);
          await drawSvg(ctx, likeSvg, rx + 24, ty, 15, 16);
          const likesStr = String(v.likes ?? "30");
          ctx.fillStyle = muted;
          ctx.fillText(likesStr, rx + 24 + 15 + 7, ty + 8.5);
          const lsw = ctx.measureText(likesStr).width;
          const comX = rx + 24 + 15 + 7 + lsw + 9;
          await drawSvg(ctx, commentSvg, comX, ty, 16, 16);
          ctx.fillText(String(v.comments ?? "9"), comX + 16 + 7, ty + 8.5);
          ctx.textBaseline = "top";
        } else {
          ctx.fillText(`${v.views || "12K views"} • ${v.age || "2 days ago"}`, rx, ty);
        }

        await drawSvg(ctx, isOwn ? hDotsSvg : dotsSvg, pageWidth - 16 - 18, y + 1, 18, 18);
        y += 83 + (i < vidList.length - 1 ? 12 : 0);
      }
    }

    // Bottom Nav
    y += 18;
    ctx.fillStyle = border;
    ctx.fillRect(0, y, pageWidth, 1);
    const navHome = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${fg}" stroke-width="1.6" stroke-linejoin="round"><path d="M4 10v10h5.5v-6h5v6H20V10l-8-6.5L4 10z"/></svg>`;
    const navShorts = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${fg}" stroke-width="1.6" stroke-linejoin="round"><path d="M10 14.65v-5.3L15 12l-5 2.65zm7.77-4.33-1.2-.5L18 9.06c1.84-.96 2.53-3.23 1.56-5.06s-3.24-2.53-5.07-1.56L6 6.94c-1.29.68-2.07 2.04-2 3.49.07 1.42.93 2.67 2.22 3.25.03.01 1.2.5 1.2.5L6 14.93c-1.83.97-2.53 3.24-1.56 5.07.97 1.83 3.24 2.53 5.07 1.56l8.5-4.5c1.29-.68 2.06-2.04 1.99-3.49-.07-1.42-.94-2.68-2.23-3.25z"/></svg>`;
    const navPlus = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${fg}"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/></svg>`;
    const colW = pageWidth / 4;
    await drawSvg(ctx, navHome, colW * 0.5 - 12, y + 14, 24, 24);
    await drawSvg(ctx, navShorts, colW * 1.5 - 12, y + 14, 24, 24);
    ctx.fillStyle = secBtnBg;
    roundRect(ctx, colW * 2.5 - 18, y + 8, 36, 36, 18);
    ctx.fill();
    await drawSvg(ctx, navPlus, colW * 2.5 - 11, y + 15, 22, 22);
    const avX = colW * 3.5 - 11;
    const avY = y + 15;
    if (avatarImg) {
      drawCover(ctx, avatarImg, avX, avY, 22, 22, 11);
    } else {
      ctx.fillStyle = "#3f3f46";
      roundRect(ctx, avX, avY, 22, 22, 11);
      ctx.fill();
    }
    ctx.strokeStyle = fg;
    ctx.lineWidth = 1.5;
    roundRect(ctx, avX, avY, 22, 22, 11);
    ctx.stroke();
  } else {
    // Desktop layout
    const padL = 14;
    const padR = 24;
    const mainX = showTopbar ? padL + 68 + 16 : padL;
    const mainW = pageWidth - mainX - padR - 16;
    let y = 0;

    if (showTopbar) {
      const menuSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${fg}"><path d="M21 6H3V5h18v1zm0 5H3v1h18v-1zm0 6H3v1h18v-1z"/></svg>`;
      const ytSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 20"><rect width="28" height="20" rx="5" fill="#FF0000"/><path d="M11 6l8 4-8 4V6z" fill="#fff"/></svg>`;
      const micSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${fg}"><path d="M12 3c-1.66 0-3 1.37-3 3.07v5.86c0 1.7 1.34 3.07 3 3.07s3-1.37 3-3.07V6.07C15 4.37 13.66 3 12 3zm6.5 9h-1c0 3.03-2.47 5.5-5.5 5.5S6.5 15.03 6.5 12h-1c0 3.31 2.49 6.03 5.75 6.44V21h1.5v-2.56c3.26-.41 5.75-3.13 5.75-6.44z"/></svg>`;
      const bellTopSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${fg}"><path d="M10 20h4c0 1.1-.9 2-2 2s-2-.9-2-2zm10-2.65V19H4v-1.65l2-1.88v-5.15C6 7.4 7.56 5.1 10 4.34v-.38c0-1.42 1.49-2.5 2.99-1.76.65.32 1.01 1.03 1.01 1.76v.39c2.44.75 4 3.06 4 5.98v5.15l2 1.87zm-1.1-.85-1.1-1.03V10.5c0-2.43-1.41-4.53-3.5-5.22V4.9c0-.72-.58-1.3-1.3-1.3s-1.3.58-1.3 1.3v.38C8.61 5.97 7.2 8.07 7.2 10.5v4.97l-1.1 1.03H18.9z"/></svg>`;
      await drawSvg(ctx, menuSvg, padL + 8, 17, 22, 22);
      await drawSvg(ctx, ytSvg, padL + 48, 18, 28, 20);
      ctx.fillStyle = fg;
      ctx.font = `20px ${F_COND}`;
      ctx.fillText("YouTube", padL + 81, 17);

      const sbX = (pageWidth - 440 - 50) / 2;
      ctx.save();
      roundRect(ctx, sbX, 9, 440, 38, 19);
      ctx.clip();
      ctx.fillStyle = isDark ? "#121212" : "#ffffff";
      ctx.fillRect(sbX, 9, 440, 38);
      ctx.fillStyle = secBtnBg;
      ctx.fillRect(sbX + 440 - 56, 9, 56, 38);
      ctx.fillStyle = border;
      ctx.fillRect(sbX + 440 - 56, 9, 1, 38);
      ctx.restore();
      ctx.strokeStyle = border;
      ctx.lineWidth = 1;
      roundRect(ctx, sbX, 9, 440, 38, 19);
      ctx.stroke();
      ctx.fillStyle = muted;
      ctx.font = `14px ${F_REG}`;
      ctx.textBaseline = "middle";
      ctx.fillText("Search", sbX + 16, 28.5);
      ctx.textBaseline = "top";
      await drawSvg(ctx, searchSvg, sbX + 440 - 38, 18, 20, 20);

      ctx.fillStyle = secBtnBg;
      roundRect(ctx, sbX + 452, 9, 38, 38, 19);
      ctx.fill();
      await drawSvg(ctx, micSvg, sbX + 461, 18, 20, 20);

      ctx.fillStyle = secBtnBg;
      roundRect(ctx, pageWidth - padR - 178, 11, 84, 34, 17);
      ctx.fill();
      ctx.fillStyle = fg;
      ctx.font = `13.5px ${F_MED}`;
      ctx.textBaseline = "middle";
      ctx.fillText("+ Create", pageWidth - padR - 163, 28.5);
      ctx.textBaseline = "top";
      await drawSvg(ctx, bellTopSvg, pageWidth - padR - 78, 17, 22, 22);
      if (avatarImg) drawCover(ctx, avatarImg, pageWidth - padR - 32, 12, 32, 32, 16);

      // Sidebar
      const sbItems = [
        { lbl: "Home", svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${fg}"><path d="M4 10v11h6v-6h4v6h6V10l-8-7-8 7z"/></svg>` },
        { lbl: "Shorts", svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${fg}"><path d="M10 14.65v-5.3L15 12l-5 2.65zm7.77-4.33-1.2-.5L18 9.06c1.84-.96 2.53-3.23 1.56-5.06s-3.24-2.53-5.07-1.56L6 6.94c-1.29.68-2.07 2.04-2 3.49.07 1.42.93 2.67 2.22 3.25.03.01 1.2.5 1.2.5L6 14.93c-1.83.97-2.53 3.24-1.56 5.07.97 1.83 3.24 2.53 5.07 1.56l8.5-4.5c1.29-.68 2.06-2.04 1.99-3.49-.07-1.42-.94-2.68-2.23-3.25z"/></svg>` },
        { lbl: "Subscriptions", svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${fg}"><path d="M10 18v-6l5 3-5 3zm7-15H7v1h10V3zm3 3H4v1h16V6zm2 3H2v12h20V9zM3 10h18v10H3V10z"/></svg>` },
        { lbl: "You", svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${fg}"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 3c1.66 0 3 1.34 3 3s-1.34 3-3 3-3-1.34-3-3 1.34-3 3-3zm0 14.2c-2.5 0-4.71-1.28-6-3.22.03-1.99 4-3.08 6-3.08 1.99 0 5.97 1.09 6 3.08-1.29 1.94-3.5 3.22-6 3.22z"/></svg>` },
      ];
      let sy = 72;
      for (const it of sbItems) {
        await drawSvg(ctx, it.svg, padL + 23, sy, 22, 22);
        ctx.fillStyle = fg;
        ctx.font = `10px ${F_REG}`;
        const sw = ctx.measureText(it.lbl).width;
        ctx.fillText(it.lbl, padL + 34 - sw / 2, sy + 27);
        sy += 60;
      }
      y += 66;
    }

    // Banner
    if (bannerImg) {
      drawCover(ctx, bannerImg, mainX, y, mainW, 175, 14);
    } else {
      const grad = ctx.createLinearGradient(mainX, y, mainX + mainW, y + 175);
      grad.addColorStop(0, "#1e1b4b");
      grad.addColorStop(1, "#7c3aed");
      ctx.fillStyle = grad;
      roundRect(ctx, mainX, y, mainW, 175, 14);
      ctx.fill();
    }
    y += 175 + 24;

    // Header
    if (avatarImg) drawCover(ctx, avatarImg, mainX, y, 160, 160, 80);
    const ix = mainX + 184;
    ctx.fillStyle = fg;
    ctx.font = `36px ${F_BOLD}`;
    ctx.fillText(name, ix, y + 4);
    if (verified) await drawSvg(ctx, verifiedSvg, ix + ctx.measureText(name).width + 8, y + 14, 20, 20);

    ctx.font = `14px ${F_REG}`;
    ctx.fillStyle = fg;
    ctx.fillText(handle, ix, y + 50);
    const hw = ctx.measureText(handle).width;
    ctx.fillStyle = muted;
    ctx.fillText(` • ${subscribers} • ${videosCount}`, ix + hw, y + 50);

    if (bio) {
      const moreTxt = "...more";
      ctx.font = `14px ${F_MED}`;
      const mw = ctx.measureText(moreTxt).width;
      ctx.font = `14px ${F_REG}`;
      const bTxt = truncateLine(ctx, bio, mainW - 220 - mw - 6, "");
      ctx.fillStyle = muted;
      ctx.fillText(bTxt, ix, y + 74);
      const bw = ctx.measureText(bTxt).width;
      ctx.fillStyle = fg;
      ctx.font = `14px ${F_MED}`;
      ctx.fillText(moreTxt, ix + bw + 2, y + 74);
    }
    if (link) {
      ctx.fillStyle = linkColor;
      ctx.font = `14px ${F_MED}`;
      ctx.fillText(link, ix, y + 98);
      if (moreLinks) {
        const lw = ctx.measureText(link).width;
        ctx.fillStyle = fg;
        ctx.fillText(` ${moreLinks}`, ix + lw + 2, y + 98);
      }
    }

    // Action buttons
    ctx.textBaseline = "middle";
    ctx.font = `14px ${F_MED}`;
    if (isOwn) {
      let bx = ix;
      for (const lbl of ["Customize channel", "Manage videos"]) {
        const bw = ctx.measureText(lbl).width + 32;
        ctx.fillStyle = secBtnBg;
        roundRect(ctx, bx, y + 124, bw, 36, 18);
        ctx.fill();
        ctx.fillStyle = fg;
        ctx.fillText(lbl, bx + 16, y + 142.5);
        bx += bw + 10;
      }
    } else {
      const actLbl = subscribed ? "Subscribed" : "Subscribe";
      const subW = ctx.measureText(actLbl).width + 32;
      ctx.fillStyle = btnBg;
      roundRect(ctx, ix, y + 124, subW, 36, 18);
      ctx.fill();
      ctx.fillStyle = btnFg;
      ctx.fillText(actLbl, ix + 16, y + 142.5);
      if (showJoin) {
        const joinW = ctx.measureText("Join").width + 32;
        ctx.fillStyle = secBtnBg;
        roundRect(ctx, ix + subW + 10, y + 124, joinW, 36, 18);
        ctx.fill();
        ctx.fillStyle = fg;
        ctx.fillText("Join", ix + subW + 10 + 16, y + 142.5);
      }
    }
    ctx.textBaseline = "top";

    y += 160 + 20;

    // Tabs
    let tx = mainX;
    for (const t of tabs) {
      const isAct = t.toLowerCase() === String(activeTab).toLowerCase();
      ctx.font = `16px ${F_MED}`;
      const tw = ctx.measureText(t).width;
      ctx.fillStyle = isAct ? fg : muted;
      ctx.fillText(t, tx + 2, y + 12);
      if (isAct) {
        ctx.fillStyle = fg;
        roundRect(ctx, tx, y + 40, tw + 4, 2.5, 1.25);
        ctx.fill();
      }
      tx += tw + 30;
    }
    await drawSvg(ctx, searchSvg, tx + 4, y + 11, 20, 20);
    ctx.fillStyle = border;
    ctx.fillRect(mainX, y + 43, mainW, 1);
    y += 44;

    // Desktop sort chips
    if (vidList.length > 0 && ["videos", "video"].includes(String(activeTab).toLowerCase()) && sortChips?.length) {
      y += 14;
      let cx = mainX;
      ctx.font = `13.5px ${F_MED}`;
      ctx.textBaseline = "middle";
      for (const c of sortChips) {
        const isAct = c === activeChip;
        const cw = ctx.measureText(c).width + 24;
        ctx.fillStyle = isAct ? fg : secBtnBg;
        roundRect(ctx, cx, y, cw, 30, 8);
        ctx.fill();
        ctx.fillStyle = isAct ? bg : fg;
        ctx.fillText(c, cx + 12, y + 15.5);
        cx += cw + 8;
      }
      ctx.textBaseline = "top";
      y += 30 + 20;
    } else {
      y += 20;
    }

    // 3-column video grid
    const colW = (mainW - 32) / 3;
    const thumbH = Math.round((colW * 9) / 16);
    for (let i = 0; i < vidList.length; i++) {
      const v = vidList[i];
      const vx = mainX + i * (colW + 16);
      if (thumbImgs[i]) drawCover(ctx, thumbImgs[i], vx, y, colW, thumbH, 12);
      if (v.duration) {
        ctx.font = `12px ${F_MED}`;
        const dw = ctx.measureText(v.duration).width + 12;
        ctx.fillStyle = "rgba(0,0,0,0.82)";
        roundRect(ctx, vx + colW - 6 - dw, y + thumbH - 6 - 19, dw, 19, 4);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.fillText(v.duration, vx + colW - 6 - dw + 6, y + thumbH - 6 - 16);
      }
      ctx.fillStyle = fg;
      ctx.font = `15px ${F_MED}`;
      const lines = wrapLines(ctx, v.title || "Untitled", colW - 24, 2);
      lines.forEach((ln, li) => ctx.fillText(ln, vx, y + thumbH + 8 + li * 20));
      await drawSvg(ctx, dotsSvg, vx + colW - 18, y + thumbH + 8, 18, 18);
      ctx.fillStyle = muted;
      ctx.font = `13px ${F_REG}`;
      ctx.fillText(`${v.views || "12K views"} • ${v.age || "2 days ago"}`, vx, y + thumbH + 54);
    }
  }

  await fs.writeFile(out, canvas.toBuffer("image/png"));
  return out;
}
const fail=(res,msg)=>res.status(502).json({status:false,creator:"Nexus API",message:msg});
const bad=(res,msg)=>res.status(400).json({status:false,creator:"Nexus API",message:msg});

module.exports = function (app) {
  app.get("/imagecreator/ytprofile", async (req, res) => {
    const channel = String(req.query.channel || "").trim();
    if (!channel) return bad(res, "Parameter 'channel' wajib diisi, contoh: ?channel=@YouTube");
    const out = path.join(os.tmpdir(), "nexus-ytprofile-" + Date.now() + "-" + Math.random().toString(36).slice(2) + ".png");
    try {
      const data = await scrapeYtChannel(channel);
      await renderYtProfile({ ...data, mode: req.query.mode || "desktop", theme: req.query.theme || "dark", out });
      res.setHeader("Content-Type", "image/png");
      return res.send(fsSync.readFileSync(out));
    } catch (e) { return fail(res, "Gagal bikin kartu profil YouTube: " + e.message); }
    finally { fsSync.rmSync(out, { force: true }); }
  });
};
