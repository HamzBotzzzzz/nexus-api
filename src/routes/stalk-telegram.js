// Telegram public profile scraper (t.me) — adapted for Nexus API
/*
 Creator: t.me/FreeScrape
 RestApis: api.ikyyxd.my.id
 
 Note: Untuk Mengambil Data Profile Seperti ( Profile, Bio, label, full_name ) Tanpa Menggunakan MTProto Sessions
*/

const DEFAULT_TIMEOUT_MS = 15000;
const DEFAULT_DELAY_MS = 800;
const USER_AGENT =
  'Mozilla/5.0 (compatible; Telestalk/1.0; +https://github.com/IkyyEzzXD)';

const USERNAME_RE = /^[A-Za-z][A-Za-z0-9_]{4,31}$/;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function decodeHtmlEntities(value) {
  if (value == null) return '';

  const named = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
    ndash: '–',
    mdash: '—',
    hellip: '…',
    copy: '©',
    reg: '®',
    trade: '™',
  };

  return String(value).replace(
    /&(#\d+|#x[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g,
    (match, entity) => {
      if (Object.prototype.hasOwnProperty.call(named, entity)) {
        return named[entity];
      }

      if (entity[0] === '#') {
        const isHex = entity[1] === 'x' || entity[1] === 'X';
        const code = isHex
          ? parseInt(entity.slice(2), 16)
          : parseInt(entity.slice(1), 10);

        if (Number.isFinite(code) && code >= 0 && code <= 0x10ffff) {
          try {
            return String.fromCodePoint(code);
          } catch {
            return match;
          }
        }
      }

      return match;
    }
  );
}

function parseAttributes(attrString) {
  const attrs = {};
  if (!attrString) return attrs;

  const re =
    /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;

  let m;
  while ((m = re.exec(attrString))) {
    const name = m[1].toLowerCase();
    const value =
      m[2] !== undefined
        ? m[2]
        : m[3] !== undefined
        ? m[3]
        : m[4] !== undefined
        ? m[4]
        : '';

    attrs[name] = value;
  }

  return attrs;
}

function getMetaContent(html, key) {
  if (!html || !key) return null;

  const wanted = String(key).toLowerCase();
  const re = /<meta\b([^>]*)>/gis;

  let m;
  while ((m = re.exec(html))) {
    const attrs = parseAttributes(m[1]);
    const metaKey = (attrs.property || attrs.name || attrs.itemprop || '')
      .toLowerCase();

    if (metaKey === wanted && attrs.content != null) {
      return attrs.content;
    }
  }
  return null;
}

function cleanText(value) {
  if (value == null) return null;
  let s = decodeHtmlEntities(String(value));
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/\r\n?/g, '\n');
  s = s.replace(/[ \t\u00A0]+/g, ' ');
  s = s.replace(/\n{3,}/g, '\n\n');
  s = s.trim();
  return s.length ? s : null;
}

function htmlToText(html) {
  if (html == null) return null;

  const withoutTags = String(html).replace(/<[^>]*>/g, ' ');
  return cleanText(withoutTags);
}

function normalizeUrl(value) {
  if (!value) return null;

  let u = decodeHtmlEntities(String(value)).trim();
  if (!u) return null;

  if (u.startsWith('//')) {
    u = 'https:' + u;
  } else if (u.startsWith('/')) {
    u = 'https://t.me' + u;
  }

  try {
    return new URL(u).toString();
  } catch {
    return u;
  }
}

function extractImageFromClass(html, className) {
  if (!html || !className) return null;

  const imgRe = /<img\b([^>]*)>/gis;
  const escapedClass = className.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const classRe = new RegExp(`(^|\\s)${escapedClass}(\\s|$)`, 'i');

  let m;
  while ((m = imgRe.exec(html))) {
    const attrs = parseAttributes(m[1]);

    if (attrs.class && classRe.test(attrs.class) && attrs.src) {
      return attrs.src;
    }
  }

  return null;
}

function extractLabels(html) {
  const labels = [];
  if (!html) return labels;

  const re = /<mark\b([^>]*)>([\s\S]*?)<\/mark>/gis;

  let m;
  while ((m = re.exec(html))) {
    const attrs = parseAttributes(m[1]);

    if (!attrs.class || !/\blabel\b/i.test(attrs.class)) {
      continue;
    }

    const text = htmlToText(m[2]) || '';
    const bracket = text.match(/\[\s*([^\]]+?)\s*\]/);

    const rawLabel = (bracket ? bracket[1] : text)
      .replace(/^[@#]+\s*/, '')
      .trim();

    const normalized = rawLabel.toUpperCase().replace(/\s+/g, ' ');

    if (normalized && !labels.includes(normalized)) {
      labels.push(normalized);
    }
  }

  return labels;
}

function extractUsernameFromHtml(html) {
  if (!html) return null;

  const metaKeys = [
    'al:ios:url',
    'al:android:url',
    'twitter:app:url:googleplay',
    'og:url',
  ];

  for (const key of metaKeys) {
    const value = getMetaContent(html, key);
    if (!value) continue;

    const decoded = decodeHtmlEntities(value);
    const domain = decoded.match(
      /(?:domain=|t\.me\/|telegram\.me\/)([A-Za-z0-9_]+)/i
    );

    if (domain) {
      return domain[1];
    }
  }

  const extra = html.match(
    /<div\b[^>]*class="[^"]*tgme_page_extra[^"]*"[^>]*>\s*@?([A-Za-z0-9_]+)/i
  );

  if (extra) {
    return extra[1];
  }

  const proto = html.match(
    /var\s+protoUrl\s*=\s*["']tg:\\\/\\\/resolve\?domain=([^"'\\]+)/i
  );

  if (proto) {
    return proto[1];
  }

  const proto2 = html.match(/tg:\/\/resolve\?domain=([A-Za-z0-9_]+)/i);
  if (proto2) {
    return proto2[1];
  }
  return null;
}

function splitTitle(title) {
  if (!title) {
    return {
      displayName: null,
      statusText: null,
    };
  }

  const m = title.match(/^(.*?)(?:\s+[—–-]\s+)(.*)$/);
  if (m && m[1].trim()) {
    return {
      displayName: m[1].trim(),
      statusText: m[2].trim() || null,
    };
  }
  return {
    displayName: title.trim(),
    statusText: null,
  };
}

function parseProfile(html, context = {}) {
  if (!html) {
    throw new Error('Empty HTML response');
  }
  let username = context.username || extractUsernameFromHtml(html) || null;
  const titleRaw =
    getMetaContent(html, 'og:title') || getMetaContent(html, 'twitter:title');
  const descRaw =
    getMetaContent(html, 'og:description') ||
    getMetaContent(html, 'twitter:description');
  const avatarRaw =
    getMetaContent(html, 'og:image') ||
    getMetaContent(html, 'twitter:image') ||
    extractImageFromClass(html, 'tgme_page_photo_image');
  const labels = extractLabels(html);
  const hasSignal = Boolean(titleRaw || descRaw || avatarRaw || labels.length);

  let title = cleanText(titleRaw);
  let bio = cleanText(descRaw);

  if (!bio) {
    const desc = html.match(
      /<div\b[^>]*class="[^"]*tgme_page_description[^"]*"[^>]*>([\s\S]*?)<\/div>/i
    );
    if (desc) {
      bio = htmlToText(desc[1]);
    }
  }

  const avatarUrl = normalizeUrl(avatarRaw);
  if (!hasSignal) {
    const tag = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    if (tag) {
      const pageTitle = cleanText(tag[1]);
      const contact =
        pageTitle &&
        pageTitle.match(/^Telegram:\s*Contact\s+@?([A-Za-z0-9_]+)$/i);

      if (contact && !username) {
        username = contact[1];
      }
    }
    throw new Error(
      'Unable to parse Telegram profile page (not found, private, or blocked).'
    );
  }
  if (!title) {
    const tag = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    if (tag) {
      const pageTitle = cleanText(tag[1]);
      const contact =
        pageTitle &&
        pageTitle.match(/^Telegram:\s*Contact\s+@?([A-Za-z0-9_]+)$/i);
      if (contact) {
        if (!username) {
          username = contact[1];
        }
      } else {
        title = pageTitle;
      }
    }
  }
  if (!title && username) {
    title = username;
  }

  const { displayName, statusText } = splitTitle(title);
  const label = labels[0] || null;
  const flags = {
    fake: labels.includes('FAKE'),
    scam: labels.includes('SCAM'),
  };

  const deepLink = normalizeUrl(
    getMetaContent(html, 'al:ios:url') ||
      getMetaContent(html, 'al:android:url') ||
      getMetaContent(html, 'twitter:app:url:googleplay')
  );

  const sourceUrl =
    normalizeUrl(getMetaContent(html, 'og:url')) ||
    context.sourceUrl ||
    (username ? `https://t.me/${username}` : null);

  return {
    status: true,
    creator: "Nexus API",
    username,
    display_name: displayName,
    full_title: title,
    status_text: statusText,
    bio,
    avatar_url: avatarUrl,
    labels,
    label,
    flags,
    deep_link: deepLink,
    source_url: sourceUrl,
    fetched_at: new Date().toISOString(),
  };
}

function normalizeInput(input) {
  if (input == null) {
    throw new Error(
      'Missing input. Use @username, https://t.me/username, or t.me/username.'
    );
  }

  let raw = String(input).trim();
  if (!raw) {
    throw new Error('Empty input.');
  }

  raw = raw.replace(/^@+/, '');
  raw = raw.replace(/[.,;:!?]+$/, '');
  let username = null;
  const isHttpUrl = /^https?:\/\//i.test(raw);
  const isTmeLike =
    /^(?:www\.)?(?:t\.me|telegram\.me|telegram\.org)\//i.test(raw);

  if (isHttpUrl || isTmeLike) {
    const url = new URL(isHttpUrl ? raw : `https://${raw}`);
    const host = url.hostname.toLowerCase();

    if (
      !/(^|\.)t\.me$|(^|\.)telegram\.me$|(^|\.)telegram\.org$/.test(host)
    ) {
      throw new Error(`Unsupported URL host: ${url.hostname}`);
    }

    const parts = url.pathname
      .split('/')
      .filter(Boolean)
      .map((p) => {
        try {
          return decodeURIComponent(p);
        } catch {
          return p;
        }
      });

    if (parts[0] === 's' && parts[1]) {
      username = parts[1];
    } else if (parts[0]) {
      username = parts[0];
    }
  } else {
    username = raw;
  }
  if (!username) {
    throw new Error('Cannot extract username from input.');
  }

  username = String(username).trim();
  if (!USERNAME_RE.test(username)) {
    throw new Error(
      `Invalid Telegram username: ${username}. Expected 5-32 chars, start with letter, allowed: A-Z, a-z, 0-9, _.`
    );
  }

  const sourceUrl = `https://t.me/${username}`;
  return {
    username,
    sourceUrl,
  };
}

async function fetchProfile(username, sourceUrl, options = {}) {
  const timeoutMs = Number(options.timeoutMs || DEFAULT_TIMEOUT_MS);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let res;
  try {
    res = await fetch(`https://t.me/${encodeURIComponent(username)}`, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': options.userAgent || USER_AGENT,
        Accept:
          'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'Cache-Control': 'no-cache',
        Pragma: 'no-cache',
      },
    });
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error(`Request timed out after ${timeoutMs}ms`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 404 || res.status === 400) {
    throw new Error(`Telegram profile not found or unavailable: ${username}`);
  }
  if (!res.ok) {
    throw new Error(
      `Telegram returned HTTP ${res.status}${
        res.statusText ? ` ${res.statusText}` : ''
      }`
    );
  }

  const html = await res.text();
  return parseProfile(html, {
    username,
    sourceUrl: sourceUrl || `https://t.me/${username}`,
  });
}

async function scrapeTelegramProfile(input, options = {}) {
  const target =
    typeof input === 'string' || input instanceof String
      ? normalizeInput(input)
      : input;
  if (!target || !target.username) {
    throw new Error('Invalid target');
  }
  return fetchProfile(String(target.username), target.sourceUrl, options);
}

async function scrapeTelegramProfileSafe(input, options = {}) {
  const startedAt = Date.now();
  try {
    const target =
      typeof input === 'string' || input instanceof String
        ? normalizeInput(input)
        : input;

    return await fetchProfile(target.username, target.sourceUrl, options);
  } catch (err) {
    const rawInput = typeof input === 'string' ? input : undefined;
    let username = null;
    if (typeof input === 'string') {
      username = input.replace(/^@+/, '').trim();
    } else if (input && input.username) {
      username = String(input.username);
    }

    return {
      ok: false,
      input: rawInput,
      username,
      error: err.message || String(err),
      fetched_at: new Date().toISOString(),
      duration_ms: Date.now() - startedAt,
    };
  }
}

module.exports = function (app) {
  app.get("/stalk/telegram", async (req, res) => {
    const username = String(req.query.username || req.query.user || "").trim();
    if (!username) {
      return res.status(400).json({
        status: false,
        creator: "Nexus API",
        message: "Parameter 'username' wajib diisi, contoh: ?username=telegram",
      });
    }
    try {
      const result = await scrapeTelegramProfileSafe(username);
      if (!result || result.ok === false || (!result.display_name && !result.bio && !result.avatar_url)) {
        return res.status(404).json({
          status: false,
          creator: "Nexus API",
          message: "Profil Telegram tidak ditemukan atau tidak publik.",
        });
      }
      const { status, creator, ...profile } = result;
      return res.json({ status: true, creator: "Nexus API", result: profile });
    } catch (error) {
      return res.status(502).json({
        status: false,
        creator: "Nexus API",
        message: "Gagal mengambil profil Telegram: " + error.message,
      });
    }
  });
};
