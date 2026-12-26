import {SaxesParser} from 'saxes'

const direct = [
  ['Big Island Video News', 'https://www.bigislandvideonews.com/feed/'],
  ['Big Island Now', 'https://bigislandnow.com/feed/'],
  ['Big Island Now (Kilauea)', 'https://bigislandnow.com/tag/kilauea/feed/', 'Big Island Now'],
  ['Hawaii News Now', 'https://www.hawaiinewsnow.com/arc/outboundfeeds/rss/?outputType=xml'],
  ['KHON2', 'https://www.khon2.com/feed/'],
  ['KITV', 'https://www.kitv.com/search/?f=rss&t=article&l=50&s=start_time&sd=desc&k=kilauea'],
  ['Honolulu Star-Advertiser', 'https://www.staradvertiser.com/feed/'],
  ['Honolulu Civil Beat', 'https://www.civilbeat.org/feed/'],
  ['Hawaii Tribune-Herald', 'https://www.hawaiitribune-herald.com/feed/'],
  ['West Hawaii Today', 'https://www.westhawaiitoday.com/feed/'],
]
const google = query => `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`
const sources = [
  ...direct.map(([name,url,outlet=name]) => ({name,url,outlet})),
  {name:'Google News', url:google('Kilauea volcano when:3d')},
  {name:'Google News (Episode 59)', url:google('Kilauea "Episode 59" when:7d')},
]
const normalize = s => s.normalize('NFD').replace(/[\p{M}ʻ‘’ʼ']/gu, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ').trim()

function story(fields, outlet) {
  let title = fields.title?.trim() || ''
  const publisher = fields.source?.trim() || title.split(' - ').at(-1)
  const source = outlet || (publisher !== title && publisher) || 'Google News'
  if (title.endsWith(' - ' + source)) title = title.slice(0, -source.length - 3)
  const s = normalize(title)
  const excerpt = (fields.description || fields.summary || '').replace(/<[^>]*>/g, ' ').slice(0, 400)
  const summary = normalize(excerpt)
  if (!s || /\b(kauai|charter school|kilauea (ave|avenue|lighthouse|road|rd|primary school|elementary school|school|town)|town of kilauea)\b/.test(s+' '+summary)) return
  if (/\b(weather|daily forecast|surf report|trade winds|rainfall|school|lighthouse)\b/.test(s)) return
  const named = /\b(kilauea|halemaumau)\b/
  const activity = /\b(erupt|lava\b|episode\b|fountain|magma|inflation|tremor|degassing|seismic|volcanic activity|unrest|vog\b)/
  if (named.test(s)) {
    if (!activity.test(s) && !/\b(volcan|summit|crater|halemaumau)/.test(s) && !activity.test(summary)) return
  } else {
    // Require activity close to the volcano name in the same sentence.
    const relevant = excerpt
      .split(/[.!?]/).some(sentence => {
        const text = normalize(sentence)
        const index = text.search(named)
        return index >= 0 && activity.test(text.slice(Math.max(0,index-80),index+90))
      })
    if (!relevant || (!activity.test(s) && !/\b(volcano|volcanic|summit|crater|hvo|usgs|ash|vents?|glow|caldera)\b/.test(s)
        && !/^(the |a |an )?(kilauea|halemaumau|eruption|lava|episode|usgs|hvo|scientists|geologists|new eruption|hawaiian volcano observatory)\b/.test(summary))) return
  }
  const time = Date.parse(fields.pubDate || fields.published || fields.updated)
  if (!Number.isFinite(time) || !URL.canParse(fields.link)) return
  const url = new URL(fields.link)
  if (url.protocol !== 'https:') return
  url.hash = ''
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key)
  }
  url.searchParams.sort()
  return {title, source, time, url: url.href}
}

export function parseFeed(xml, outlet) {
  const parser = new SaxesParser()
  const stack = [], items = []
  let fields, valid = false
  parser.on('opentag', ({name, attributes}) => {
    stack.push(name)
    const path = stack.join('/')
    if (path === 'rss/channel' || path === 'feed') valid = true
    if (path === 'rss/channel/item' || path === 'feed/entry') fields = Object.create(null)
    if (path === 'feed/entry/link' && (!attributes.rel || attributes.rel === 'alternate'))
      fields.link = attributes.href
  })
  function append(value) {
    if (!fields || stack.length !== (stack[0] === 'rss' ? 4 : 3)) return
    const key = stack.at(-1)
    if (key === 'link' && stack[0] === 'feed') return
    if (['title','source','pubDate','link','published','updated','description','summary'].includes(key))
      fields[key] = (fields[key] || '') + value
  }
  parser.on('text', append)
  parser.on('cdata', append)
  parser.on('closetag', () => {
    if (fields && stack.length === (stack[0] === 'rss' ? 3 : 2)) {
      const item = story(fields, outlet)
      if (item) items.push(item)
      fields = null
    }
    stack.pop()
  })
  parser.write(xml).close()
  if (!valid) throw Error('Invalid feed')
  return items
}

export function mergeNews(items) {
  const titles = new Set(), urls = new Set()
  const googleLink = item => /^https:\/\/news\.google\.com\//i.test(item.url)
  return items.sort((a,b) => googleLink(a) - googleLink(b) || b.time - a.time).filter(item => {
    const title = normalize(item.title)
    const url = item.url.replace(/\/$/, '')
    if (titles.has(title) || urls.has(url)) return false
    titles.add(title)
    urls.add(url)
    return true
  }).sort((a,b) => b.time - a.time).slice(0, 12)
}

export function createNewsReader(userAgent, request = fetch) {
  let previous = []
  return async function readNews() {
    const results = await Promise.all(sources.map(async ({name,url,outlet}) => {
      const start = Date.now()
      const primary = Boolean(outlet)
      let status
      try {
        const signal = AbortSignal.timeout(3500)
        const Accept = 'application/rss+xml, application/atom+xml, application/xml, text/xml'
        let response = await request(url, {headers:{'User-Agent':userAgent, Accept}, signal})
        if (primary && response.status === 403) {
          await response.body?.cancel()
          response = await request(url, {headers:{Accept}, signal})
        }
        status = response.status
        if (status !== 200) {
          await response.body?.cancel()
          throw Error('HTTP')
        }
        const xml = await response.text()
        const items = parseFeed(xml, outlet)
        return {name, primary, status, ok:true, ms:Date.now()-start, items}
      } catch (e) {
        const error = e.name === 'TimeoutError' ? 'timeout' : status === 200 ? 'invalid XML/feed' : status ? 'HTTP' : 'network'
        return {name, primary, status, ok:false, ms:Date.now()-start, error, items:[]}
      }
    }))
    const feeds = results.map(({items,...info}) => ({...info, matches:items.length}))
    const stale = !feeds.some(f => f.ok)
    const failed = stale ? 2 : feeds.filter(f => f.primary && !f.ok).length > direct.length / 2 ? 1 : 0
    previous = mergeNews([...results.flatMap(r => r.items), ...previous])
    return {items:previous, failed, stale, feeds}
  }
}
