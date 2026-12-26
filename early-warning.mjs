// Episode 59 two-hour early-warning screen: a Node port of
// the verified hourly_prob.py screen (see hourly_prob.md for the rules).
// Node built-ins only. The PNG decoder, Steim-2 decoder and erfc are below.
//
// Differences from the Python run on the local box, by design:
//  * There are no local camera files (state.json, watcher.log, latest_v*.jpg) on
//    Render, so V1–V3 are always checked from the USGS M.jpg frames. The Python
//    script does the same thing when its local state is missing or stale.
//  * There is no visual_review.json on Render, so manual review is never present.
//    The Python script treats a missing file the same way. HVO-notice visual
//    evidence is used in the same way.
//  * The quiet UWE reference is the constant from forecast/second/amplitude.json
//    (max of refs[k][1]), because that file is not deployed.
//  * Raw getNotice bodies are cached by identifier for 30 min to limit requests.
//    Every notice is still re-parsed on each run with the current clock.
//  * Extra fields (paused, change_2h, change_6h, latest_ratio, informational
//    15 km quake counts) are reported for display only. They never enter the score.
import {inflateSync} from 'node:zlib'

const HST_OFFSET = -10 * 3600
const END = Date.parse('2026-12-14T04:23:00-10:00') / 1000
const ISSUE = 1798312169, RECOVERY = 13.9, LOSS = 15.7
const USGS = 'https://volcanoes.usgs.gov'
const HANS = USGS + '/hans-public/api/volcano/newestForVolcano/332010'
const RECENT = USGS + '/hans-public/api/notice/recent/hvo/7'
const STATUS = USGS + '/hans-public/api/volcano/getElevatedVolcanoes'
const DETAIL = USGS + '/hans-public/api/notice/getNotice/'
const TILT = USGS + '/vsc/captures/kilauea/UWD-TILT-2day.png'
const F1 = USGS + '/cams/F1cam/images/M.jpg'
const EQ = 'https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&latitude=19.421&longitude=-155.287&maxradiuskm=6&maxdepth=5'
const EQ_DAY = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson'
const EQ15 = 'https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&latitude=19.421&longitude=-155.287&maxradiuskm=15&eventtype=earthquake'
const WAVE = 'https://service.iris.edu/fdsnws/dataselect/1/query?net=HV&sta=UWE&loc=QC&cha=HHZ'
// forecast/second/amplitude.json: max(refs.wave[1], refs.newwave[1]) = quiet MAD (counts)
const QUIET_MAD = Math.max(837.3628657291218, 1151.2436494711862)
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 KilaueaForecast/1.0'
const HANS_TIMEOUT = 8_000, FEED_TIMEOUT = 14_000, MAX_BYTES = 5_000_000
const CACHE_TTL = 60_000, DETAIL_TTL = 30 * 60_000

// ------------------------------------------------------------------ helpers
const pad = n => String(n).padStart(2, '0')
function iso(t, offset) {
  const d = new Date((Math.floor(t) + offset) * 1000)
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`
}
export const hst = t => iso(t, HST_OFFSET) + '-10:00'
const utc = t => iso(t, 0)
const nowSec = () => Date.now() / 1000

class Reject extends Error { constructor(m) { super(m); this.name = 'ValueError' } }
function require(ok, reason) { if (!ok) throw new Reject(reason) }

function safe(fn) {
  try { return fn() } catch (e) { return {fresh: false, error: `${e?.name || 'Error'}: ${e?.message ?? e}`.slice(0, 220)} }
}
async function safeAsync(fn) {
  try { return await fn() } catch (e) { return {fresh: false, error: `${e?.name || 'Error'}: ${e?.message ?? e}`.slice(0, 220)} }
}

// curl -fsSL equivalent: follow redirects, fail on HTTP >= 400, 5 MB cap.
async function fetchRaw(url, timeout) {
  const r = await fetch(url, {headers: {'User-Agent': UA}, redirect: 'follow', signal: AbortSignal.timeout(timeout)})
  if (r.status >= 400) throw new Reject(`HTTP ${r.status}`)
  const len = Number(r.headers.get('content-length'))
  if (len > MAX_BYTES) throw new Reject('response too large')
  const data = Buffer.from(await r.arrayBuffer())
  if (data.length > MAX_BYTES) throw new Reject('response too large')
  return {data, headers: r.headers}
}

// erfc with ~1e-15 relative accuracy: Taylor series for |x|<2, continued fraction beyond.
function erfc(x) {
  if (x < 0) return 2 - erfc(-x)
  if (x < 2) {
    let term = x, sum = x
    for (let n = 1; n < 200; n++) {
      term *= -x * x / n
      const add = term / (2 * n + 1)
      sum += add
      if (Math.abs(add) < 1e-17 * Math.abs(sum)) break
    }
    return 1 - 2 / Math.sqrt(Math.PI) * sum
  }
  // Lentz evaluation of erfc(x) = exp(-x²)/√π · 1/(x + (1/2)/(x + 1/(x + (3/2)/(x + …))))
  const tiny = 1e-300
  let f = x, C = x, D = 0
  for (let n = 1; n < 500; n++) {
    const a = n / 2
    D = x + a * D; if (D === 0) D = tiny; D = 1 / D
    C = x + a / C; if (C === 0) C = tiny
    const delta = C * D
    f *= delta
    if (Math.abs(delta - 1) < 1e-16) break
  }
  return Math.exp(-x * x) / Math.sqrt(Math.PI) / f
}

function survival(t, issued, recovery) {
  const m = (issued - END) * LOSS / recovery
  return erfc(Math.log((t - END) / m) / (0.22 * Math.SQRT2)) / 2
}
export function baseline(now, issued, recovery) {
  require(END < issued && issued <= now && 0 < recovery && recovery < 100, 'invalid recharge snapshot')
  const v = 100 * (1 - survival(now + 7200, issued, recovery) / survival(now, issued, recovery))
  if (!Number.isFinite(v)) throw new RangeError('math domain error')
  return v
}

// html.unescape for the entities HANS uses (plus common named/numeric ones).
const ENTITIES = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', micro: 'µ', mu: 'μ', deg: '°', ndash: '–', mdash: '—',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…', ordm: 'º', ordf: 'ª', plusmn: '±', times: '×', middot: '·', bull: '•',
  eacute: 'é', okina: 'ʻ', sup2: '²', sup3: '³', frac12: '½', frac14: '¼', frac34: '¾', minus: '−', le: '≤', ge: '≥', asymp: '≈', copy: '©', reg: '®'}
function unescape(s) {
  return s.replace(/&(#\d+|#[xX][0-9a-fA-F]+|[A-Za-z][A-Za-z0-9]*);?/g, (m, e) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '�'
    }
    return Object.hasOwn(ENTITIES, e) ? ENTITIES[e] : m
  })
}
const collapse = s => s.split(/\s+/).filter(Boolean).join(' ')
function toInt(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return Math.trunc(v)
  const s = String(v).trim()
  require(/^[+-]?\d+$/.test(s), `invalid literal for int(): '${String(v).slice(0, 40)}'`)
  return Number(s)
}
const str = (v, name) => { require(typeof v === 'string', `missing ${name}`); return v }

// ------------------------------------------------------------------ HANS notice()
const HEDGE = /\b(if|unless|might|may|could|would|will|when|forecast\w*|expected|possible|likely|not|no|never|whether|should|before|until|once|anticipate\w*|potential|predict\w*|hypothetical|unconfirmed|rumor|false|incorrect|assuming|possibly|scenario|anticipated|couldn|expected|prior to|in case|in the event|preparations)\b|n['’]t\b/

export function notice(d, now) {
  if (d && typeof d === 'object' && 'notice_html' in d) {
    d = {noticeHtml: d.notice_html, noticeTitle: d.notice_title, noticeTypeCd: d.notice_type_cd, obs: d.obs_abbr,
      sent_unixtime: d.sent_unixtime, noticeHighestAlertLevel: d.highest_alert_level, noticeHighestColorCode: d.highest_color_code}
  }
  require(d && typeof d === 'object', 'invalid notice')
  const body = collapse(unescape(str(d.noticeHtml, 'noticeHtml').replace(/<[^>]+>/g, ' ')).toLowerCase())
  const vnums = [...body.matchAll(/vnum\s*#?\s*(\d+)/g)].map(m => m[1])
  require(str(d.obs, 'obs').toLowerCase() === 'hvo' && vnums.length === 1 && vnums[0] === '332010', 'unverified volcano')
  const t = toInt(d.sent_unixtime)
  const title = str(d.noticeTitle, 'noticeTitle')
  let alert = str(d.noticeHighestAlertLevel, 'alert').toUpperCase(), color = str(d.noticeHighestColorCode, 'color').toUpperCase()
  require(['NORMAL', 'ADVISORY', 'WATCH', 'WARNING'].includes(alert) && ['GREEN', 'YELLOW', 'ORANGE', 'RED'].includes(color), 'unknown alert status')
  // A VAN can list both previous and current levels.
  const currentAlert = body.match(/current volcano alert level:\s*(\w+)/)
  const currentColor = body.match(/current aviation color code:\s*(\w+)/)
  if (currentAlert && currentColor) {
    alert = currentAlert[1].toUpperCase(); color = currentColor[1].toUpperCase()
  } else if (currentAlert || currentColor) {
    require((!currentAlert || currentAlert[1].toUpperCase() === alert) && (!currentColor || currentColor[1].toUpperCase() === color), 'conflicting current alert')
  }
  let text = title.toLowerCase() + '. ' + body.replace(/current aviation color code: \w+/g, '. ')
  text = text.replace(/\b([ap])\.m\./g, '$1m')
  require(END < t && t <= now, 'outside screening period')
  const sentences = text.split(/[.!?]\s+|;\s+/)
  const context = /\bepisode 59\b/.test(text) && !/\bepisode (?:[6-9]\d|\d{3,})\b/.test(text)
  let ended = false, onset = false, elevated = false
  const paused = /episode 59 (?:has not|has yet to|hasn[’']t|is not)|eruption (?:is|remains) paused/.test(text)
  let visual = null
  for (const s of sentences) {
    if (HEDGE.test(s)) continue
    if (/\bepisode 59\b/.test(s)) {
      if (/episode 59 (?:began|started|has begun).{0,100}\b(?:has )?ended\b/.test(s)) ended = true
      ended ||= /episode 59 (?:of .{1,65}? )?(?:has |had |is |was )?(?:ended|over|ceased|stopped|concluded|finished|paused)\b|(?:end|cessation) of episode 59\b/.test(s)
      ended ||= /episode 59\b[^.;]{0,160}\b(?:ended|ceased|concluded|stopped)\b/.test(s) && !s.includes('episode 58')
      onset ||= /episode 59 (?:of [^,.;]{1,70}? )?(?:has |is )?(?:begun|began|started|continues|underway|ongoing|in progress|erupting|commenced)\b|(?:sustained )?(?:lava )?fountaining (?:for |of )?episode 59 (?:has )?(?:begun|started|began)/.test(s)
      elevated ||= /\b(?:watch|orange|warning|red|raised|upgraded|escalating|imminent|underway|ongoing)\b/.test(s) && !/episode (?!59\b)\d+|previous|historical/.test(s)
      if (/(?:multiple|two|three|several) (?:web)?cams?\b|(?:multiple|two|three|several) (?:web)?cameras?\b/.test(s) && /\b(show|confirm|reveal|are showing)\b/.test(s)) {
        if (/(?:sustained|continuous) (?:lava )?fountaining/.test(s)) visual = 'fountains'
        else if (s.includes('continuous') && s.includes('overflow') && /increas|escalat|intensif/.test(s)) visual = 'overflow'
      }
    }
    ended ||= /episode (?:[6-9]\d|\d{3,}) (?:of .{1,70}? )?(?:has |is )?(?:begun|began|started|ended|ongoing|underway|continues|in progress)/.test(s)
  }
  if (onset && /\b(?:the episode|it|fountaining) (?:has )?(?:ended|ceased|stopped)\b/.test(text)) ended = true
  // A notice about another episode cannot authorize a live instrument call.
  const downgrade = /lowered|downgrad/.test(text) || (alert === 'WATCH' && /previous volcano alert level: warning|previous aviation color code: red/.test(text))
  const generic = !/\bepisode \d+|\b(?:ended|ceased|paused|stopped)\b/.test(text)
  const raised = sentences.some(s => !/\b(if|could|would|may|might|not|will|previously)\b/.test(s) && /\b(?:raised|upgraded|raising|increased to watch|increased to warning)\b/.test(s))
  if (!context) { visual = null; onset = elevated = false }
  const previousEnd = /episode 58\b.{0,90}?\b(?:ended|ceased|stopped)\b/.test(text) && !context
  const genericEnd = !context && /\b(?:episode|eruption|fountaining) (?:has )?(?:ended|ceased|stopped)\b/.test(text)
  const structured = d.noticeTypeCd === 'VAN' || Boolean(currentAlert && currentColor)
  elevated = Boolean((elevated || generic || raised || onset || structured) && !(previousEnd || genericEnd || downgrade || ended || paused))
  const match = body.match(/\buwd\b[^.!?]{0,100}?(?:\d+\.\d+[^.!?]{0,110}?)?(?:total of |recovered |regained )([0-9]+(?:\.\d+)?) (?:microradians?|[µμ]rad)\b[^.]{0,80}since (?:the )?(?:end of )?episode 58\b/)
  const pair = alert + '/' + color
  return {
    fresh: now - t <= 30 * 3600, issued: t, issued_hst: hst(t), title, episode59_context: context, alert, color, ended,
    onset: onset && !(paused || ended || downgrade),
    elevated: elevated && !paused && (pair === 'WATCH/ORANGE' || pair === 'WARNING/RED'),
    visual: !paused && now - t >= 0 && now - t <= 1800 ? visual : null,
    recovery_urad: match && d.noticeTypeCd === 'DU' ? Number(match[1]) : null,
    paused, // display only (not returned by the Python notice())
  }
}

// ------------------------------------------------------------------ PNG decoder (8-bit / palette, non-interlaced)
export function decodePng(buf) {
  require(buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), 'not a PNG')
  let pos = 8, width, height, depth, type, interlace, palette
  const idat = []
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos), kind = buf.toString('latin1', pos + 4, pos + 8)
    const data = buf.subarray(pos + 8, pos + 8 + len)
    require(data.length === len, 'truncated PNG')
    pos += 12 + len
    if (kind === 'IHDR') { width = data.readUInt32BE(0); height = data.readUInt32BE(4); depth = data[8]; type = data[9]; interlace = data[12] }
    else if (kind === 'PLTE') palette = data
    else if (kind === 'IDAT') idat.push(data)
    else if (kind === 'IEND') break
  }
  const channels = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}[type]
  require(width > 0 && height > 0 && width * height <= 4e6 && channels && interlace === 0 && (depth === 8 || (type === 3 && [1, 2, 4].includes(depth))), 'unsupported PNG format')
  require(type !== 3 || palette, 'missing PNG palette')
  const raw = inflateSync(Buffer.concat(idat))
  const bpp = Math.max(1, (channels * depth) >> 3), stride = Math.ceil(width * channels * depth / 8)
  require(raw.length >= height * (stride + 1), 'truncated PNG data')
  const px = Buffer.alloc(height * stride)
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, row = y * stride, prev = row - stride
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? px[row + i - bpp] : 0, b = y ? px[prev + i] : 0, c = y && i >= bpp ? px[prev + i - bpp] : 0
      let v = raw[src + i]
      if (f === 1) v += a
      else if (f === 2) v += b
      else if (f === 3) v += (a + b) >> 1
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c }
      else require(f === 0, 'bad PNG filter')
      px[row + i] = v & 255
    }
  }
  const rgb = new Uint8Array(width * height * 3)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const o = (y * width + x) * 3, row = y * stride
    if (type === 3) {
      const bitpos = x * depth, idx = depth === 8 ? px[row + x] : (px[row + (bitpos >> 3)] >> (8 - depth - (bitpos & 7))) & ((1 << depth) - 1)
      rgb[o] = palette[idx * 3] ?? 0; rgb[o + 1] = palette[idx * 3 + 1] ?? 0; rgb[o + 2] = palette[idx * 3 + 2] ?? 0
    } else if (type === 0 || type === 4) {
      rgb[o] = rgb[o + 1] = rgb[o + 2] = px[row + x * channels]
    } else {
      const i = row + x * channels
      rgb[o] = px[i]; rgb[o + 1] = px[i + 1]; rgb[o + 2] = px[i + 2]
    }
  }
  return {width, height, rgb}
}

// ------------------------------------------------------------------ tilt()
const modified = headers => {
  const v = headers.get('last-modified')
  require(v, 'no Last-Modified header')
  const t = Date.parse(v) / 1000
  require(Number.isFinite(t), 'bad Last-Modified header')
  return t
}
const median = arr => { const s = [...arr].sort((a, b) => a - b), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2 }

export function tilt(data, headers, now, [a, r]) {
  const t = modified(headers)
  const {width, height, rgb} = decodePng(data)
  require(height === 300 && width === 900, 'plot layout changed')
  const xs = [], ys = []
  for (let y = 0; y < 300; y++) for (let x = 0; x < 900; x++) {
    const o = (y * 900 + x) * 3
    if (rgb[o + 2] > 200 && rgb[o] < 70 && rgb[o + 1] < 70) { xs.push(x); ys.push(y) }
  }
  // Reject a changed vertical scale (pass 2 grid spacing 37.5 px).
  for (const row of [57, 94, 132, 169, 206]) {
    let n = 0
    for (let x = 300; x < 800; x++) if (rgb[(row * 900 + x) * 3] < 240) n++
    require(n > 60, 'unrecognized tilt grid')
  }
  const at = k => {
    const pts = []
    for (let i = 0; i < xs.length; i++) if (Math.abs(xs[i] - k) <= 5 && ys[i] > 20 && ys[i] < 244) pts.push(ys[i])
    require(pts.length >= 5, 'gap in UWD trace')
    return median(pts)
  }
  const last = at(819)
  const change = Object.fromEntries([1, 2, 6].map(h => [h, (at(819 - h * 750 / 48) - last) / 75]))
  let recovery = null
  if (0 < r && r < 100 && 0 <= t - a && t - a <= 30 * 3600) recovery = r + (at(Math.min(819, 825 - (t - a) / 3600 * 750 / 48)) - last) / 75
  return {
    fresh: 0 <= now - t && now - t <= 1200, modified_hst: hst(t), relative_urad: (132 - last) / 75,
    estimated_recovery_urad: recovery, slope_2h: change[2] / 2, slope_6h: change[6] / 6,
    change_1h: change[1], rollover: Math.min(change[1], change[2]) < -0.4,
    peak_recovery_pct: recovery === null ? null : 100 * (recovery - Math.min(0, change[1], change[2])) / LOSS,
    change_2h: change[2], change_6h: change[6], // display only
  }
}

// ------------------------------------------------------------------ waveform: Steim-2 decode()
const STEIM2 = {'2,1': [1, 30], '2,2': [2, 15], '2,3': [3, 10], '3,0': [5, 6], '3,1': [6, 5], '3,2': [7, 4]}
export function decodeSteim2(data) {
  const samples = []
  let start = null
  for (let pos = 0; pos < data.length; pos += 512) {
    const r = data.subarray(pos, pos + 512)
    require(r.length === 512 && r[52] === 11 && r[53] === 1 && r[54] === 9, 'invalid Steim-2 record')
    if (r.toString('latin1', 13, 15) !== 'QC') continue
    require(r.toString('latin1', 8, 20) === 'UWE  QCHHZHV' && r.readInt16BE(32) === 100 && r.readInt16BE(34) === 1 && r[44] === 0 && r[45] === 0x40, 'unexpected waveform metadata')
    const yr = r.readUInt16BE(20), day = r.readUInt16BE(22), h = r[24], m = r[25], s = r[26], frac = r.readUInt16BE(28), ct = r.readUInt16BE(30)
    const t = Date.UTC(yr, 0, 1) / 1000 + (day - 1) * 86400 + h * 3600 + m * 60 + s + frac / 10000
    if (start === null) start = t
    require(Math.abs(start + samples.length / 100 - t) < 0.005, 'waveform gap/overlap')
    let a = r.readInt32BE(68)
    const b = r.readInt32BE(72)
    const ds = []
    for (let i = 64; i < 512; i += 64) {
      const w0 = r.readUInt32BE(i)
      for (let j = 1; j < 16; j++) {
        const v = r.readUInt32BE(i + 4 * j)
        const c = (w0 >>> (30 - 2 * j)) & 3
        if (c === 0) continue
        const spec = c === 1 ? [4, 8] : STEIM2[c + ',' + (v >>> 30)]
        require(spec, `KeyError: (${c}, ${v >>> 30})`)
        const [n, bits] = spec, mask = bits === 32 ? -1 : (1 << bits) - 1, sign = 1 << (bits - 1)
        for (let k = n - 1; k >= 0; k--) ds.push((((v >>> (bits * k)) & mask) ^ sign) - sign)
      }
    }
    require(0 < ct && ct <= ds.length, 'bad sample count')
    samples.push(a)
    for (let i = 1; i < ct; i++) { a += ds[i]; samples.push(a) }
    require(a === b, 'reverse integration mismatch')
  }
  require(samples.length, 'no QC samples')
  return {start, samples}
}

function amplitude(z, from = 0, to = z.length) {
  const n = to - from
  let mean = 0
  for (let i = from; i < to; i++) mean += z[i]
  mean /= n
  let mad = 0, sq = 0
  for (let i = from; i < to; i++) { const d = z[i] - mean; mad += Math.abs(d); sq += d * d }
  return [mad / n, Math.sqrt(sq / n)]
}

export function waveform(data, now) {
  const {start, samples: z} = decodeSteim2(data)
  const end = start + (z.length - 1) / 100
  require(z.length >= 60000 && z.length <= 72001, 'need 10–12 continuous minutes')
  // Conservative reference: higher of the two quiet Dec 26 pass-2 minutes.
  const ref = QUIET_MAD
  const [mad, rms] = amplitude(z)
  const ratios = []
  for (let i = z.length - 12000; i >= 0; i -= 12000) ratios.push(amplitude(z, i, i + 12000)[0] / ref)
  const sustained = Math.min(...ratios.slice(0, 5))
  return {
    fresh: 0 <= now - end && now - end <= 300, start_hst: hst(start), end_hst: hst(end), samples: z.length,
    mad, rms, quiet_mad: ref, ratio: mad / ref, sustained_ratio: sustained, doubled: sustained >= 2, surge: sustained >= 2.5,
    latest_ratio: ratios[0], // display only: most recent 2-minute window
  }
}

// ------------------------------------------------------------------ earthquakes()
function distanceKm(lat, lon) {
  const a = (lat - 19.421) * Math.PI / 180, b = (lon + 155.287) * Math.PI / 180
  return 12742 * Math.asin(Math.sqrt(Math.sin(a / 2) ** 2 + Math.cos(lat * Math.PI / 180) * Math.cos(19.421 * Math.PI / 180) * Math.sin(b / 2) ** 2))
}
export function earthquakes(data, now) {
  const d = JSON.parse(data.toString('utf8'))
  const t = d.metadata.generated / 1000
  require(Number.isFinite(t), 'bad catalog metadata')
  const ages = new Map()
  for (const f of d.features) {
    const [lon, lat, depth] = f.geometry.coordinates
    const age = now - f.properties.time / 1000
    if (distanceKm(lat, lon) <= 6 && depth <= 5 && age >= 0 && age <= 21600 && f.properties.type === 'earthquake') ages.set(f.id, age)
  }
  const list = [...ages.values()]
  return {fresh: -30 <= now - t && now - t <= 300, generated_hst: hst(t), count_1h: list.filter(a => a <= 3600).length, count_6h: list.length}
}
// Informational only: 15 km radius, any depth, last 24 h / 2 h. Never used in the score.
function quakes15(data, now) {
  const d = JSON.parse(data.toString('utf8'))
  const t = d.metadata.generated / 1000
  const ages = new Map()
  for (const f of d.features) {
    const [lon, lat] = f.geometry.coordinates
    const age = now - f.properties.time / 1000
    if (distanceKm(lat, lon) <= 15 && age >= 0 && age <= 86400 && f.properties.type === 'earthquake') ages.set(f.id, age)
  }
  const list = [...ages.values()]
  return {fresh: -30 <= now - t && now - t <= 300, generated_hst: hst(t), radius_km: 15, count_2h: list.filter(a => a <= 7200).length, count_24h: list.length,
    note: 'informational only (15 km, all depths); not used in the score'}
}

// ------------------------------------------------------------------ thermal() for F1 / V1–V3 (integrity + Last-Modified only)
function thermal(data, headers, now) {
  const t = modified(headers)
  require(data.length > 4 && data[0] === 0xff && data[1] === 0xd8, 'cannot identify image file')
  let size = null
  for (let i = 2; i + 9 < data.length;) {
    if (data[i] !== 0xff) { i++; continue }
    const mk = data[i + 1]
    if (mk === 0xd8 || mk === 0x01 || (mk >= 0xd0 && mk <= 0xd7) || mk === 0xff) { i += mk === 0xff ? 1 : 2; continue }
    const len = data.readUInt16BE(i + 2)
    if (mk >= 0xc0 && mk <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mk)) { size = [data.readUInt16BE(i + 7), data.readUInt16BE(i + 5)]; break }
    i += 2 + len
  }
  require(size && size[0] > 0 && size[1] > 0, 'truncated or invalid JPEG')
  let tail = data.length - 1
  while (tail > 0 && data[tail] === 0) tail--
  require(data[tail - 1] === 0xff && data[tail] === 0xd9, 'image file is truncated')
  return {fresh: 0 <= now - t && now - t <= 900, modified_hst: hst(t), size, interpretation: 'single frame, unverified'}
}

// ------------------------------------------------------------------ HANS history
function history(data, now) {
  const rows = JSON.parse(data.toString('utf8'))
  require(Array.isArray(rows) && rows.every(r => r && typeof r === 'object' && !Array.isArray(r)), 'invalid recent list')
  return rows.filter(r => r.volcano_cds_csv === 'hi3' && END < toInt(r.sent_unixtime) && toInt(r.sent_unixtime) <= now)
}
function status(data) {
  const row = JSON.parse(data.toString('utf8')).find(r => String(r?.vnum) === '332010' && r?.obs_abbr === 'hvo')
  if (!row) { const e = new Error(''); e.name = 'StopIteration'; throw e }
  return row
}
function combine(notices, incomplete, latest = 0) {
  const valid = notices.filter(n => 'issued' in n)
  if (!valid.length) return {fresh: false, error: 'no verified HVO notice', history_incomplete: true}
  const result = {...valid.reduce((m, n) => (n.issued > m.issued ? n : m))}
  result.history_incomplete = incomplete
  if (latest > result.issued) Object.assign(result, {fresh: false, history_incomplete: true, error: 'newer HANS text unavailable'})
  for (const n of [...valid].sort((a, b) => b.issued - a.issued)) {
    if (n.ended) Object.assign(result, {ended: true, ended_notice_hst: n.issued_hst})
    if (n.recovery_urad != null && n.issued >= ISSUE && !('daily' in result)) result.daily = {issued: n.issued, issued_hst: n.issued_hst, recovery_urad: n.recovery_urad}
  }
  return result
}

const detailCache = new Map() // id -> {raw, expires}
async function hansRequest(url, parser, cacheKey) {
  let result
  for (let attempt = 0; attempt < 2; attempt++) {
    const cached = cacheKey && detailCache.get(cacheKey)
    result = await safeAsync(async () => {
      const raw = cached && cached.expires > Date.now() ? cached.raw : (await fetchRaw(url, HANS_TIMEOUT)).data
      const out = parser(raw)
      if (cacheKey && raw !== cached?.raw) detailCache.set(cacheKey, {raw, expires: Date.now() + DETAIL_TTL})
      return out
    })
    if (!('error' in result)) break
    if (cacheKey) detailCache.delete(cacheKey)
  }
  result.url = url
  return result
}
function hansNotice(data) {
  const raw = JSON.parse(data.toString('utf8'))
  const result = notice(raw, nowSec())
  result.identifier = raw.noticeId || raw.notice_identifier
  return result
}
function snapshot(feeds) {
  const h = feeds.hans || {}
  const daily = h.daily || h
  if ((daily.issued || 0) >= ISSUE && daily.recovery_urad != null) return [daily.issued, daily.recovery_urad]
  return [ISSUE, RECOVERY]
}
const best = results => results.reduce((m, v) => {
  const k = x => (x.fresh ? 2 : 0) + ('error' in x ? 0 : 1)
  return k(v) > k(m) ? v : m
})

// ------------------------------------------------------------------ report()
const round5 = x => Math.round(x * 1e5) / 1e5
function report(feeds, now) {
  const live = Object.fromEntries(Object.entries(feeds).filter(([, v]) => v.fresh))
  const h = live.hans || {}, w = live.wave || {}, u = live.tilt || {}, q = live.quakes || {}
  const hLive = Boolean(live.hans)
  const [a, r] = snapshot(feeds)
  const drivers = []
  let base
  try { base = round5(baseline(now, a, r)) } catch (e) { base = null; drivers.push('baseline unavailable: ' + e.message) }
  let score = base, kind = 'conditional model assuming continued pause'
  const ratio = w.sustained_ratio ?? 0
  const triad = Boolean(u.rollover && (u.peak_recovery_pct || 0) >= 85)
  const visual = live.review?.classification || h.visual
  if (feeds.hans?.ended) { score = 0; kind = 'Episode 59 ended or superseded' }
  else if (h.onset) { score = 99; kind = 'HVO Episode 59 onset already reported, deduplicate externally' }
  else if (h.elevated) { score = 95; kind = 'HVO current elevated alert' }
  else if (ratio >= 2.5 && ((triad && (!hLive || h.episode59_context)) || visual === 'fountains')) {
    score = 92
    kind = 'sustained surge + ' + (visual === 'fountains' ? 'multi-camera fountains' : 'high recovery and rollover')
  } else {
    const signals = []
    if (ratio >= 2) signals.push('sustained amplitude ≥2×')
    if ((q.count_1h || 0) >= 6) signals.push('≥6 shallow quakes/h')
    if (visual === 'overflow' || visual === 'fountains') signals.push('multi-camera ' + visual)
    if (signals.length) { score = signals.length > 1 ? 75 : ratio >= 3 ? 50 : 25; kind = signals.join(', ') }
  }
  const override = score != null && score > 0 && score !== base
  drivers.unshift(kind)
  if (hLive && !h.ended && score != null && !override) drivers.push(`${h.alert}/${h.color}, no verified escalation`)
  if (a === ISSUE && feeds.hans?.recovery_urad == null) drivers.push('using Dec 26 UWD snapshot')
  else if (a !== h.issued) drivers.push('daily UWD snapshot ' + hst(a))
  const issues = Object.entries(feeds).filter(([, v]) => !v.fresh).map(([k, v]) => k + (v.error ? ' unavailable' : ' stale'))
  for (const [key, v] of Object.entries(feeds.cameras?.views || {})) if (!v.fresh) issues.push(key + ('error' in v ? ' unavailable' : ' stale'))
  if (feeds.hans?.history_incomplete) issues.push('HANS history incomplete')
  drivers.push(...issues)
  const call = score != null && score >= 90
  const label = override ? 'heuristic operational score, uncalibrated' : score === base ? 'conditional baseline' : score === 0 ? 'closed' : 'unresolved'
  const pct = x => (x == null ? 'unavailable' : x.toFixed(2) + '%')
  const line = `${hst(now).slice(0, 16)} HST | 2h ${pct(score)} (${label}) | baseline ${pct(base)} | should_call=${call ? 'True' : 'False'}`
  return {
    checked_at_hst: hst(now), prob_2h_pct: score, baseline_2h_pct: base, should_call: call, drivers, feeds, summary_line: line, score_type: label,
    model_snapshot: {issued_hst: hst(a), recovery_urad: r}, degraded: Boolean(issues.length || base == null || score == null),
    note: kind + '. Overrides are uncalibrated operational scores. Camera pixels never verify lava. UWE amplitude is a tremor proxy.' + (issues.length ? ' ' + issues.join(', ') + '.' : ''),
    _override: override, _hLive: hLive,
  }
}

// ------------------------------------------------------------------ run()
const readJob = async (url, job, parser) => {
  const res = await safeAsync(async () => { const {data, headers} = await job; return parser(data, headers) })
  res.url = url
  return res
}

async function run() {
  const start = Math.floor(nowSec())
  const stop = start - 90
  const wave = WAVE + `&starttime=${utc(stop - 720)}&endtime=${utc(stop)}`
  const quake = EQ + `&starttime=${utc(start - 21600)}&endtime=${utc(start)}`
  const quake15 = EQ15 + `&starttime=${utc(start - 86400)}&endtime=${utc(start)}`
  const job = (url, timeout = FEED_TIMEOUT) => { const p = fetchRaw(url, timeout); p.catch(() => {}); return p }

  const newestP = hansRequest(HANS, hansNotice)
  const recentP = hansRequest(RECENT, d => ({rows: history(d, nowSec())}))
  const elevatedP = hansRequest(STATUS, status)
  const plot = job(TILT), frame = job(F1)
  const waves = [wave, wave.replace('service.iris.edu', 'service.earthscope.org')].map(u => [u, job(u)])
  const eqMain = job(quake)
  const eq15 = job(quake15)
  // Render has no local camera state, so V1–V3 frames are always checked (as hourly_prob does when local state is missing).
  const images = Object.fromEntries(['V1', 'V2', 'V3'].map(k => [k, job(F1.replace('F1', k))]))

  const [index, current, first] = await Promise.all([recentP, elevatedP, newestP])
  const rows = [...(index.rows || [])].sort((x, y) => toInt(y.sent_unixtime) - toInt(x.sent_unixtime))
  // Reserve slots for recovery even during a burst of activity notices.
  const daily = rows.filter(x => x.notice_type_cd === 'DU').slice(0, 2)
  const listed = [current, ...rows.slice(0, 1), ...daily, ...rows]
  let ids = [...new Set(listed.map(x => String(x.notice_identifier ?? 'None')))]
  ids = ids.filter(i => /^DOI-USGS-HVO-[0-9T:+-]+$/.test(i) && i !== first.identifier)
  const capacity = 32
  const details = await Promise.all(ids.slice(0, capacity).map(i => hansRequest(DETAIL + i, hansNotice, i)))
  const now = nowSec()
  const notices = [first, ...details]
  // Recheck age after detail retries, especially the visual evidence window.
  if ('issued' in first) {
    const age = now - first.issued
    first.fresh = age <= 30 * 3600
    if (age > 1800) first.visual = null
  }
  const incomplete = !rows.length || ids.length > capacity || notices.slice(1).some(n => 'error' in n)
  const latest = Math.max(0, ...listed.map(x => String(x.sent_unixtime)).filter(s => /^[0-9]{10}$/.test(s)).map(Number).filter(t => t <= now))
  const feeds = {hans: combine(notices, incomplete, latest)}
  feeds.hans.history_checked = notices.filter(n => 'issued' in n).length
  if (incomplete) {
    feeds.hans.history_errors = notices.slice(1).filter(n => 'error' in n)
    if ('error' in index) feeds.hans.history_errors.push({url: RECENT, error: index.error})
  }
  feeds.tilt = await readJob(TILT, plot, (d, hd) => tilt(d, hd, now, snapshot(feeds)))
  feeds.wave = best(await Promise.all(waves.map(([u, j]) => readJob(u, j, d => waveform(d, now)))))
  let eq = await readJob(quake, eqMain, d => earthquakes(d, now))
  // The all_day summary is the fallback; it can only win when the primary query is not fresh and valid.
  if (!(eq.fresh && !('error' in eq))) eq = best([eq, await readJob(EQ_DAY, job(EQ_DAY), d => earthquakes(d, now))])
  feeds.quakes = eq
  feeds.f1 = await readJob(F1, frame, (d, hd) => thermal(d, hd, now))
  const views = {}
  for (const [k, j] of Object.entries(images)) views[k] = await readJob(F1.replace('F1', k), j, (d, hd) => thermal(d, hd, now))
  const local = {fresh: Object.values(views).every(v => v.fresh), views}
  if (Object.values(views).some(v => 'error' in v)) local.error = 'missing live camera'
  feeds.cameras = local
  const result = report(feeds, now)
  result.informational = {quakes_15km: await readJob(quake15, eq15, d => quakes15(d, now))}
  return finish(result, now)
}

// ------------------------------------------------------------------ banner + checklist (presentation only)
const fmt = (x, d = 2) => (x == null || !Number.isFinite(x) ? '–' : x.toFixed(d))
const timeOf = s => (s ? s.slice(11, 16) : null)
const dayTime = s => {
  if (!s) return null
  const d = new Date(s)
  return d.toLocaleString('en-US', {timeZone: 'Pacific/Honolulu', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}) + ' HST'
}
function feedState(f) { return !f || f.error ? 'unavailable' : f.fresh ? null : 'stale' }

function finish(r, now) {
  const {feeds} = r
  const override = r._override, hLive = r._hLive
  delete r._override; delete r._hLive
  const h = feeds.hans, w = feeds.wave, u = feeds.tilt, q = feeds.quakes, q15 = r.informational.quakes_15km
  let status
  if (h.ended) status = 'ENDED'
  else if (hLive && h.onset) status = 'STARTED'
  else if (r.prob_2h_pct != null && r.prob_2h_pct >= 90) status = 'IMMINENT'
  else if (override) status = 'ELEVATED'
  else if (r.prob_2h_pct == null) status = 'UNAVAILABLE'
  else status = 'QUIET'
  const critical = {hans: 'HVO notices', wave: 'seismic tremor', tilt: 'tilt', quakes: 'earthquake catalog'}
  const limited = Object.entries(critical).filter(([k]) => !feeds[k]?.fresh).map(([k, label]) => label + (feeds[k]?.error ? ' unavailable' : ' stale'))
  // Missing evidence cannot establish quiet conditions: with no live precursor feed at all, do not say QUIET.
  if (status === 'QUIET' && limited.length === Object.keys(critical).length) status = 'UNAVAILABLE'

  const checklist = []
  // HVO status
  {
    let state = feedState(h)
    if (!state) state = h.onset || h.elevated ? 'triggered' : 'normal'
    const flags = h.error && !h.issued ? h.error : [
      `Episode 59 context ${h.episode59_context ? 'yes' : 'no'}`, `paused ${h.paused ? 'yes' : 'no'}`, `onset ${h.onset ? 'YES' : 'no'}`,
      `elevated ${h.elevated ? 'YES' : 'no'}`, h.ended ? 'Episode 59 ENDED' : null, h.visual ? 'HVO multi-camera ' + h.visual : null,
      `${h.history_checked ?? 0} notices checked${h.history_incomplete ? ' (history incomplete)' : ''}`,
    ].filter(Boolean).join(' · ')
    checklist.push({key: 'hvo', label: 'HVO status', state,
      value: h.alert ? `${h.alert} / ${h.color}` + (h.ended ? ' · Episode 59 ended' : h.onset ? ' · Episode 59 onset reported' : h.paused ? ' · paused' : '') : 'unavailable',
      detail: flags + (h.error && h.issued ? ` · ${h.error}` : ''), time_hst: dayTime(h.issued_hst), fresh: Boolean(h.fresh)})
  }
  // Summit earthquakes
  {
    let state = feedState(q)
    if (!state) state = q.count_1h >= 6 ? 'triggered' : q.count_1h >= 3 ? 'watch' : 'normal'
    const extra = q15 && !q15.error ? ` · 15 km, informational: ${q15.count_2h} in 2 h, ${q15.count_24h} in 24 h` : ' · 15 km informational counts unavailable'
    checklist.push({key: 'quakes', label: 'Summit earthquakes', state,
      value: q.error ? 'unavailable' : `${q.count_1h} in last hour · ${q.count_6h} in 6 h`,
      detail: (q.error ? q.error + ' · ' : '') + 'Shallow (≤5 km deep) within 6 km of the summit. Swarm trigger ≥6/h; watch ≥3/h is display-only' + extra,
      time_hst: dayTime(q.generated_hst), fresh: Boolean(q.fresh)})
  }
  // Tremor
  {
    let state = feedState(w)
    if (!state) state = w.sustained_ratio >= 2 ? 'triggered' : w.sustained_ratio >= 1.5 ? 'watch' : 'normal'
    checklist.push({key: 'tremor', label: 'Seismic tremor (UWE)', state,
      value: w.error ? 'unavailable' : `${fmt(w.sustained_ratio)}× quiet (sustained 10 min)` + (w.surge ? ' · SURGE ≥2.5×' : w.doubled ? ' · DOUBLED ≥2×' : ''),
      detail: (w.error ? w.error + ' · ' : `Latest 2-min ${fmt(w.latest_ratio)}× · 12-min ${fmt(w.ratio)}× · `) +
        'HV.UWE.QC.HHZ mean absolute amplitude vs quiet Dec 26 reference (a tremor proxy). Scored at ≥2× and ≥2.5×; watch ≥1.5× is display-only',
      time_hst: dayTime(w.end_hst), fresh: Boolean(w.fresh)})
  }
  // Tilt
  {
    let state = feedState(u)
    if (!state) state = u.rollover ? 'triggered' : (u.peak_recovery_pct ?? 0) >= 85 ? 'watch' : 'normal'
    const rec = u.estimated_recovery_urad
    checklist.push({key: 'tilt', label: 'Tilt recovery / rollover (UWD)', state,
      value: u.error ? 'unavailable' : (rec != null ? `≈${fmt(rec)} µrad · ${Math.round(100 * rec / LOSS)}% of 15.7` : `relative ${fmt(u.relative_urad)} µrad (no recent anchor)`) + (u.rollover ? ' · ROLLOVER' : ''),
      detail: (u.error ? u.error + ' · ' : `1 h ${u.change_1h >= 0 ? '+' : ''}${fmt(u.change_1h)} µrad · 2 h ${u.change_2h >= 0 ? '+' : ''}${fmt(u.change_2h)} µrad · peak recovery ${fmt(u.peak_recovery_pct, 0)}% · `) +
        'Rollover = drop >0.4 µrad over 1 or 2 h. Watch = peak recovery ≥85% (one half of the tilt trigger). Read from the USGS plot image',
      time_hst: dayTime(u.modified_hst), fresh: Boolean(u.fresh)})
  }
  const camerasOk = feeds.f1?.fresh && feeds.cameras?.fresh
  return {
    status,
    prob_2h_pct: r.prob_2h_pct, baseline_2h_pct: r.baseline_2h_pct, should_call: r.should_call, score_type: r.score_type,
    drivers: r.drivers, summary_line: r.summary_line,
    checked_at: new Date(now * 1000).toISOString(), checked_at_hst: r.checked_at_hst,
    degraded: r.degraded, limited_data: limited,
    note: r.note + ' Not an official USGS alert.',
    checklist,
    feeds_summary: Object.fromEntries(Object.entries(feeds).map(([k, v]) => [k, {fresh: Boolean(v.fresh), error: v.error ?? null}])),
    cameras_fresh: Boolean(camerasOk),
    model_snapshot: r.model_snapshot,
    informational: r.informational,
    feeds,
    source: 'Node port of hourly_prob.py',
  }
}

// ------------------------------------------------------------------ cache
let cache = null, inflight = null
const SERVE_STALE_MAX = 10 * 60_000 // serve an expired result (with its own checked_at) while refreshing
function refresh() {
  if (!inflight) {
    inflight = run()
      .catch(e => ({status: 'UNAVAILABLE', error: 'early warning computation failed: ' + (e?.message || e), prob_2h_pct: null, baseline_2h_pct: null,
        should_call: false, degraded: true, checked_at: new Date().toISOString(), checked_at_hst: hst(nowSec()), checklist: [], drivers: [],
        note: 'Early warning unavailable. Not an official USGS alert.'}))
      .then(payload => {
        // Never let a failed run replace a recent good result; the client flags results older than 5 min.
        if (!payload.error || !cache || cache.payload.error || Date.now() - cache.at > SERVE_STALE_MAX) cache = {payload, at: Date.now(), expires: Date.now() + (payload.error ? 15_000 : CACHE_TTL)}
        else cache.expires = Date.now() + 15_000
        return cache.payload
      })
      .finally(() => { inflight = null })
  }
  return inflight
}
export function getEarlyWarning() {
  if (cache && cache.expires > Date.now()) return Promise.resolve(cache.payload)
  const pending = refresh()
  if (cache && Date.now() - cache.at < SERVE_STALE_MAX) return Promise.resolve(cache.payload)
  return pending
}
export const peekEarlyWarning = () => cache?.payload ?? null

// Exposed for offline differential tests against hourly_prob.py (not used by the server).
export const _internals = {report, combine, snapshot, earthquakes, thermal, ISSUE, END}
