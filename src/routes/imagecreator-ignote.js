// IG Note canvas — adapted for Nexus API
let _cv; const cv=()=>_cv||(_cv=require('@napi-rs/canvas'));
const createCanvas=(...a)=>cv().createCanvas(...a);
const loadImage=(...a)=>cv().loadImage(...a);
const GlobalFonts={registerFromPath:(...a)=>cv().GlobalFonts.registerFromPath(...a)};

const THEME = {
  bg: '#000000', sheet: '#262626', bubble: '#383838', keyboard: '#2b2b2b',
  key: '#6c6c6c', keyFn: '#4b4b4b', text: '#ffffff', muted: '#a6a6a6',
  header: '#626262', dim: '#414141', cursor: '#8a8a8a'
}

async function media(src) {
  if (!src || !/^https?:/.test(src)) return src
  const fs = require('fs'), path = require('path')
  const dir = path.join(require('os').tmpdir(), 'nexus-ignote-media')
  const file = path.join(dir, path.basename(new URL(src).pathname))
  if (!fs.existsSync(file)) {
    const res = await fetch(src)
    if (!res.ok) throw new Error(`Gagal unduh ${src}: HTTP ${res.status}`)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()))
  }
  return file
}

async function igNote(opt = {}) {
  const o = {
    username: 'nexus.api', action: 'membagikan catatan', time: '21d',
    song: 'Nightmare', artist: 'Avenged Sevenfold',
    message: 'capek pura-pura kuat terus, padahal tiap malam masih tenggelam sendirian di mimpi buruk yang sama.',
    avatar: null,
    headerLeft: 'Pesan', headerRight: 'Permintaan', send: 'Kirim',
    playing: true, progress: 0.35, cursor: true, keyboard: true, grayscale: true,
    watermark: '', fontPath: null, scale: 1,
    keyboardImage: 'https://iili.io/b3zGtZiR.png',
    sendImage: 'https://iili.io/i1hUCk1J.png',
    ...opt
  }
  const c = { ...THEME, ...opt.theme }
  let family = 'Inter, "SF Pro Display", Roboto, Arial, sans-serif'
  const fontFile = o.fontPath || require('path').join(__dirname, 'SF-Pro.ttf')
  let k = 1
  if (require('fs').existsSync(fontFile)) {
    GlobalFonts.registerFromPath(fontFile, 'CustomFont')
    family = `CustomFont, ${family}`
    if (!o.fontPath) k = 1.165
  }
  const font = (size, weight = 400) => `${weight} ${size >= 50 ? size : size * k}px ${family}`

  const m = createCanvas(1, 1).getContext('2d')
  m.font = font(36)
  const lines = wrap(m, String(o.message), 820)
  const extra = Math.max(0, lines.length - 2) * 44
  const kb = o.keyboard && o.keyboardImage ? await loadImage(await media(o.keyboardImage)) : null
  const sendImg = o.sendImage ? await loadImage(await media(o.sendImage)) : null
  const kbH = kb ? Math.round(1080 * kb.height / kb.width) : 396
  const H = (o.keyboard ? 695 + kbH : 690) + extra

  const canvas = createCanvas(1080 * o.scale, H * o.scale)
  const ctx = canvas.getContext('2d')
  ctx.scale(o.scale, o.scale)

  const rect = (x, y, w, h, r, color) => {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, r)
    ctx.fill()
  }
  const text = (str, x, y, size, color, weight = 400, align = 'left') => {
    ctx.font = font(size, weight)
    ctx.fillStyle = color
    ctx.textAlign = align
    ctx.fillText(str, x, y)
    return ctx.measureText(str).width
  }
  const fit = (str, max, size, weight) => {
    ctx.font = font(size, weight)
    if (ctx.measureText(str).width <= max) return str
    const a = Array.from(str)
    while (a.length && ctx.measureText(a.join('') + '…').width > max) a.pop()
    return a.join('') + '…'
  }

  rect(0, 0, 1080, H, 0, c.bg)
  rect(0, 0, 1080, 10, 0, '#111418')
  text(o.headerLeft, 43, 91, 36, c.header, 700)
  text(o.headerRight, 1037, 90, 33, c.dim, 700, 'right')
  ctx.strokeStyle = c.dim
  ctx.lineWidth = 5
  ctx.beginPath()
  ctx.arc(113, 215, 68, Math.PI, Math.PI * 2)
  ctx.stroke()

  ctx.fillStyle = c.dim
  ctx.beginPath()
  ctx.arc(113, 215, 57, 0, Math.PI * 2)
  ctx.fill()

  rect(2, 172, 1076, H - 172, [42, 42, 0, 0], c.sheet)

  ctx.save()
  ctx.beginPath()
  ctx.arc(131, 301, 83, 0, Math.PI * 2)
  ctx.clip()
  rect(48, 218, 166, 166, 0, c.key)
  if (o.avatar) {
    const img = await loadImage(o.avatar)
    const s = Math.min(img.width, img.height)
    if (o.grayscale) ctx.filter = 'grayscale(100%)'
    ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 48, 218, 166, 166)
  }
  ctx.restore()

  const user = fit(o.username, 380, 31, 700)
  let x = 251 + text(user, 251, 242, 31.6, c.text, 700)
  text(fit(` ${o.action} · ${o.time}`, 1045 - x, 31, 400), x, 242, 31.6, c.muted)

  const ring = (r, color, part) => {
    ctx.strokeStyle = color
    ctx.lineWidth = r
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.arc(287, 323, 34, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * part)
    ctx.stroke()
  }
  ring(8, '#262626', 1)
  ring(5, '#555555', 1)
  if (o.progress > 0) ring(5, '#ffffff', Math.min(o.progress, 1))
  ctx.lineCap = 'butt'
  if (o.playing) {
    rect(277, 313, 20, 20, 3, c.text)
  } else {
    ctx.fillStyle = c.text
    ctx.beginPath()
    ctx.moveTo(278, 308)
    ctx.lineTo(303, 323)
    ctx.lineTo(278, 338)
    ctx.fill()
  }

  const song = fit(o.song, 450, 31, 700)
  x = 350 + text(song, 350, 334, 32.6, c.text, 700)
  text(fit(` · ${o.artist}`, 1045 - x, 31, 400), x, 334, 32, c.muted)

  const fullBubble = sendImg && sendImg.width / sendImg.height > 4
  if (fullBubble) ctx.drawImage(sendImg, 22, 451, 1036, 199 + extra)
  else {
    let color = c.bubble
    if (sendImg) {
      const t = createCanvas(1, 1).getContext('2d')
      t.drawImage(sendImg, 2, 2, 1, 1, 0, 0, 1, 1)
      color = `rgb(${t.getImageData(0, 0, 1, 1).data.slice(0, 3).join(',')})`
    }
    rect(22, 451, 1036, 199 + extra, 48, color)
  }
  lines.forEach((l, i) => text(l, 76, 518 + i * 44, 36, c.text))
  if (o.cursor) {
    ctx.font = font(36)
    const last = lines[lines.length - 1]
    rect(80 + ctx.measureText(last).width, 527 + (lines.length - 1) * 44 - 41, 5, 48, 2, c.cursor)
  }
  if (!sendImg) text(o.send, 1015, 606 + extra, 36, c.text, 700, 'right')
  else if (!fullBubble) {
    const w = 158, h = w * sendImg.height / sendImg.width
    ctx.drawImage(sendImg, 963 - w / 2, 593 + extra - h / 2, w, h)
  }

  if (kb) ctx.drawImage(kb, 0, 695 + extra, 1080, kbH)
  else if (o.keyboard) drawKeyboard(ctx, rect, text, c, extra)
  if (o.watermark) text(o.watermark, 1050, H - 34, 34, c.text, 500, 'right')

  return canvas.encode('png')
}

function drawKeyboard(ctx, rect, text, c, dy) {
  rect(0, 695 + dy, 1080, 396, 0, c.keyboard)
  const rows = [
    { keys: 'qwertyuiop', x: 11, y: 714 },
    { keys: 'asdfghjkl', x: 65, y: 860 },
    { keys: 'zxcvbnm', x: 175, y: 1006 }
  ]
  for (const r of rows) {
    Array.from(r.keys).forEach((k, i) => {
      const x = r.x + i * 107.3
      rect(x, r.y + dy + 3, 92, 117, 14, '#111111')
      rect(x, r.y + dy, 92, 117, 14, c.key)
      text(k, x + 46, r.y + 75 + dy, 54, c.text, 600, 'center')
    })
  }
  rect(11, 1006 + dy, 117, 117, 14, c.keyFn)
  rect(953, 1006 + dy, 117, 117, 14, c.keyFn)

  ctx.strokeStyle = c.text
  ctx.lineWidth = 4
  ctx.lineJoin = 'round'
  const path = pts => {
    ctx.beginPath()
    pts.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](x, y + dy))
    ctx.closePath()
    ctx.stroke()
  }
  path([[70, 1044], [94, 1068], [82, 1068], [82, 1084], [59, 1084], [59, 1068], [46, 1068]])
  path([[986, 1064], [1003, 1046], [1036, 1046], [1036, 1082], [1003, 1082]])
  text('×', 1018, 1075 + dy, 36, c.text, 400, 'center')
}

function wrap(ctx, str, max) {
  const out = []
  for (const para of str.split('\n')) {
    let line = ''
    for (const word of para.split(' ')) {
      const test = line ? `${line} ${word}` : word
      if (ctx.measureText(test).width <= max) { line = test; continue }
      if (line) out.push(line)
      line = ''
      for (const ch of word) {
        if (ctx.measureText(line + ch).width > max) { out.push(line); line = '' }
        line += ch
      }
    }
    out.push(line)
  }
  return out
}

const fail=(res,msg)=>res.status(502).json({status:false,creator:"Nexus API",message:msg});
const bad=(res,msg)=>res.status(400).json({status:false,creator:"Nexus API",message:msg});

module.exports = function (app) {
  app.get("/imagecreator/ignote", async (req, res) => {
    const username = String(req.query.username || "").trim();
    if (!username) return bad(res, "Parameter 'username' wajib diisi, contoh: ?username=nexus.api&message=halo");
    try {
      const buf = await igNote({
        username,
        message: req.query.message || undefined,
        song: req.query.song || undefined,
        artist: req.query.artist || undefined,
        avatar: req.query.avatar || null,
        time: req.query.time || undefined,
      });
      res.setHeader("Content-Type", "image/png");
      return res.send(Buffer.from(buf));
    } catch (e) { return fail(res, "Gagal bikin IG Note: " + e.message); }
  });
};
