// Kīlauea Episode 59 Forecast — standalone web service.
// Node built-ins only (Node 20+). Serves the Vite bundle from ./dist and
// same-origin live data routes: /api/hans, /api/news, /api/early-warning, /api/health.
import http from 'node:http'
import {createReadStream} from 'node:fs'
import {stat} from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {getEarlyWarning, peekEarlyWarning} from './early-warning.mjs'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const DIST = path.join(ROOT, 'dist')
const PORT = Number(process.env.PORT || 3000)
const HOST = '0.0.0.0'
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 KilaueaForecast/1.0'

const HANS_BASE = 'https://volcanoes.usgs.gov/hans-public/api/'
const HANS_TTL = 60_000            // fresh-data cache
const HANS_FAIL_TTL = 15_000       // don't hammer USGS while it is failing
const HANS_LAST_GOOD_MAX = 6 * 3600_000 // serve last good live result at most this old
const NEWS_TTL = 5 * 60_000

const log = (...a) => console.log(new Date().toISOString(), ...a)

// ---------------------------------------------------------------- USGS HANS
let hansCache = null     // {payload, expires}
let hansLastGood = null  // {newest, recent, fetchedAt, latestNoticeId}
let hansInflight = null

// One retry with a 12 s timeout per attempt: USGS occasionally stalls for >10 s
// even though a normal response takes ~0.2 s.
async function readHansOnce(p) {
  const r = await fetch(HANS_BASE + p, {
    headers: {'User-Agent': UA, Accept: 'application/json'},
    signal: AbortSignal.timeout(12_000),
  })
  if (!r.ok) throw Error(`HANS ${p} HTTP ${r.status}`)
  return r.json()
}
async function readHans(p, valid) {
  try {
    const data = await readHansOnce(p)
    if (!valid(data)) throw Error(`HANS ${p}: unexpected shape`)
    return data
  } catch (e) {
    log(`hans ${p} attempt 1 failed, retrying:`, e.message)
    const data = await readHansOnce(p)
    if (!valid(data)) throw Error(`HANS ${p}: unexpected shape`)
    return data
  }
}

async function fetchHans() {
  const [newest, recent] = await Promise.all([
    readHans('volcano/newestForVolcano/332010', n => Boolean(n && typeof n === 'object' && !Array.isArray(n) && n.noticeHtml))
      .catch(e => { log('hans newest failed:', e.message); return null }),
    readHans('notice/recent/hvo/7', r => Array.isArray(r))
      .catch(e => { log('hans recent failed:', e.message); return null }),
  ])
  const fetchedAt = new Date().toISOString()
  const latestNoticeId = newest ? String(newest.noticeIdentifier || newest.noticeId || '') || null : null

  if (newest && recent) {
    hansLastGood = {newest, recent, fetchedAt, latestNoticeId}
    return {payload: {newest, recent, live: true, stale: false, source: 'usgs', fetchedAt, latestNoticeId}, ttl: HANS_TTL}
  }
  // Live fetch failed (fully or partly). Prefer the last good *live* result, clearly marked stale.
  if (hansLastGood && Date.now() - Date.parse(hansLastGood.fetchedAt) < HANS_LAST_GOOD_MAX) {
    return {
      payload: {...hansLastGood, live: true, stale: true, source: 'usgs-last-good', lastAttemptAt: fetchedAt},
      ttl: HANS_FAIL_TTL,
    }
  }
  // No usable live data: return whatever parts did come live; null parts make the
  // frontend use its own direct-USGS attempt and then its saved notice ("Saved or stale").
  return {
    payload: {
      newest, recent,
      live: Boolean(newest),
      partial: Boolean(newest || recent),
      stale: false,
      source: newest || recent ? 'usgs-partial' : 'none',
      fallback: newest ? undefined : 'saved',
      fetchedAt, latestNoticeId,
    },
    ttl: HANS_FAIL_TTL,
  }
}

function getHans() {
  if (hansCache && hansCache.expires > Date.now()) return Promise.resolve(hansCache.payload)
  if (!hansInflight) {
    hansInflight = fetchHans()
      .then(({payload, ttl}) => { hansCache = {payload, expires: Date.now() + ttl}; return payload })
      .finally(() => { hansInflight = null })
  }
  return hansInflight
}

// ---------------------------------------------------------------- News (Loop 3 getNews logic)
const feeds = ['https://news.google.com/rss/search?q=Kilauea+volcano+when:3d&hl=en-US&gl=US&ceid=US:en', 'https://www.bigislandvideonews.com/feed/']
function decode(s) {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/<[^>]*>/g, '').trim()
}
function parse(xml) {
  return Array.from(xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi), ([, body]) => {
    const field = k => decode(body.match(new RegExp('<' + k + '(?:[^>]*)>([\\s\\S]*?)</' + k + '>', 'i'))?.[1] || '')
    const source = field('source') || 'Big Island Video News'
    const title = field('title').replace(' - ' + source, '')
    return {source, title, time: Date.parse(field('pubDate')), url: field('link')}
  }).filter(({title, time, url}) => {
    const s = title.normalize('NFD').replace(/[̀-ͯʻ’']/g, '').toLowerCase()
    return time && /^https:\/\//.test(url) && /kilauea|halemaumau/.test(s) && /volcan|erupt|lava|episode|summit|crater|fountain|magma|inflation|tremor/.test(s) && !/kauai|charter school|kilauea avenue|kilauea lighthouse|kilauea road/.test(s)
  })
}
async function fetchNews() {
  const results = await Promise.allSettled(feeds.map(async url => {
    const response = await fetch(url, {
      headers: {'User-Agent': UA, Accept: 'application/rss+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5'},
      signal: AbortSignal.timeout(10_000),
    })
    if (!response.ok) throw Error('RSS unavailable')
    const xml = await response.text()
    if (!xml.includes('<channel')) throw Error('Invalid RSS')
    return parse(xml)
  }))
  results.forEach((r, i) => r.status === 'rejected' && log('news feed failed:', feeds[i], r.reason?.message))
  const items = results.flatMap(r => (r.status === 'fulfilled' ? r.value : [])).sort((a, b) => b.time - a.time)
  return {items: items.filter((x, i) => items.findIndex(y => y.title === x.title) === i).slice(0, 8), failed: results.filter(r => r.status === 'rejected').length}
}

let newsCache = null // {payload, expires}
let newsInflight = null
function getNews() {
  if (newsCache && newsCache.expires > Date.now()) return Promise.resolve(newsCache.payload)
  if (!newsInflight) {
    // Count the fetch time toward the poll interval so the next five-minute check can refresh.
    const expires = Date.now() + NEWS_TTL
    newsInflight = fetchNews()
      .catch(e => { log('news failed:', e.message); return {items: [], failed: 2} })
      .then(payload => {
        if (payload.failed < feeds.length) newsCache = {payload, expires}
        return payload
      })
      .finally(() => { newsInflight = null })
  }
  return newsInflight
}

// ---------------------------------------------------------------- HTTP helpers
function sendJson(req, res, status, body) {
  const data = Buffer.from(JSON.stringify(body))
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': data.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  res.end(req.method === 'HEAD' ? undefined : data)
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.webmanifest': 'application/manifest+json',
  '.xml': 'application/xml; charset=utf-8',
}

async function fileAt(abs) {
  try { const s = await stat(abs); return s.isFile() ? s : null } catch { return null }
}

function sendFile(req, res, abs, st, cacheControl) {
  res.writeHead(200, {
    'Content-Type': TYPES[path.extname(abs).toLowerCase()] || 'application/octet-stream',
    'Content-Length': st.size,
    'Last-Modified': st.mtime.toUTCString(),
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff',
  })
  if (req.method === 'HEAD') return res.end()
  createReadStream(abs).on('error', () => res.destroy()).pipe(res)
}

async function serveStatic(req, res, pathname) {
  let rel
  try { rel = decodeURIComponent(pathname) } catch { return sendText(req, res, 400, 'Bad request') }
  if (rel.includes('\0')) return sendText(req, res, 400, 'Bad request')
  const abs = path.resolve(DIST, '.' + path.posix.normalize('/' + rel))
  if (abs !== DIST && !abs.startsWith(DIST + path.sep)) return sendText(req, res, 403, 'Forbidden')

  const indexPath = path.join(DIST, 'index.html')
  if (abs !== DIST && abs !== indexPath) {
    const st = await fileAt(abs)
    if (st) {
      const hashed = abs.startsWith(path.join(DIST, 'assets') + path.sep)
      return sendFile(req, res, abs, st, hashed ? 'public, max-age=31536000, immutable' : 'public, max-age=3600')
    }
    // Missing file-like paths (e.g. /assets/old-hash.js) get a real 404, not HTML.
    if (path.extname(abs)) return sendText(req, res, 404, 'Not found')
  }
  const st = await fileAt(indexPath)
  if (!st) return sendText(req, res, 503, 'Frontend not built. Run "npm run build".')
  return sendFile(req, res, indexPath, st, 'no-cache')
}

function sendText(req, res, status, text) {
  const data = Buffer.from(text + '\n')
  res.writeHead(status, {'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': data.length, 'Cache-Control': 'no-store'})
  res.end(req.method === 'HEAD' ? undefined : data)
}

// ---------------------------------------------------------------- Router
const server = http.createServer(async (req, res) => {
  const started = Date.now()
  res.on('finish', () => log(req.method, req.url, res.statusCode, Date.now() - started + 'ms'))
  try {
    const {pathname} = new URL(req.url || '/', 'http://localhost')
    const isApi = pathname === '/api' || pathname.startsWith('/api/')
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD')
      return isApi ? sendJson(req, res, 405, {error: 'method not allowed'}) : sendText(req, res, 405, 'Method not allowed')
    }
    if (isApi) {
      switch (pathname.replace(/\/+$/, '')) {
        case '/api/hans': return sendJson(req, res, 200, await getHans())
        case '/api/news': return sendJson(req, res, 200, await getNews())
        case '/api/early-warning': return sendJson(req, res, 200, await getEarlyWarning())
        case '/api/health': {
          const [hans, news] = await Promise.all([getHans(), getNews()])
          return sendJson(req, res, 200, {
            ok: true,
            hansLive: Boolean(hans.live && hans.newest),
            hansStale: Boolean(hans.stale),
            latestNoticeId: hans.latestNoticeId ?? null,
            newsCount: news.items.length,
            newsFailedFeeds: news.failed,
            // Last cached early-warning result only; the health check never waits for it.
            earlyWarning: (ew => ew && {status: ew.status, prob2hPct: ew.prob_2h_pct, baseline2hPct: ew.baseline_2h_pct, degraded: ew.degraded, checkedAt: ew.checked_at})(peekEarlyWarning()),
            checkedAt: new Date().toISOString(),
          })
        }
        default: return sendJson(req, res, 404, {error: 'not found'})
      }
    }
    return await serveStatic(req, res, pathname)
  } catch (e) {
    log('error', req.url, e?.stack || e)
    if (!res.headersSent) sendJson(req, res, 500, {error: 'internal error'})
    else res.destroy()
  }
})
server.keepAliveTimeout = 65_000 // longer than typical proxy idle timeouts
server.headersTimeout = 66_000

server.listen(PORT, HOST, () => {
  log(`listening on http://${HOST}:${PORT}`)
  getEarlyWarning().catch(() => {}) // warm the early-warning cache
})

function shutdown(signal) {
  log(`${signal} received, shutting down`)
  server.close(() => { log('closed'); process.exit(0) })
  server.closeIdleConnections()
  setTimeout(() => { server.closeAllConnections(); process.exit(0) }, 8000).unref()
}
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
