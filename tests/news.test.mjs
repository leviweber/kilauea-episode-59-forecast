import test from 'node:test'
import assert from 'node:assert/strict'
import {parseFeed, mergeNews, createNewsReader} from '../news.mjs'

const rss = (title='Kīlauea erupts', source='') => `<rss version="2.0"><channel><item>
<title><![CDATA[${title}]]></title>${source}<pubDate>2026-12-25T00:00:00Z</pubDate>
<link>https://example.org/story?utm_source=rss&amp;id=2#top</link></item></channel></rss>`

test('RSS attribution, publisher suffix and tracking cleanup', () => {
  const [item] = parseFeed(rss('Kīlauea erupts - AP','<source>AP</source>'))
  assert.equal(item.source,'AP')
  assert.equal(item.title,'Kīlauea erupts')
  assert.equal(item.url,'https://example.org/story?id=2')
  assert.equal(parseFeed(rss(),'Big Island Now')[0].source,'Big Island Now')
})

test('Atom alternate link and updated date', () => {
  const [item] = parseFeed(`<feed xmlns="http://www.w3.org/2005/Atom"><entry>
    <title>Halemaʻumaʻu lava &amp; gas</title><updated>2026-12-26T01:00:00Z</updated>
    <link href="https://example.org/article"/><link rel="self" href="https://example.org/feed"/>
    </entry></feed>`, 'USGS')
  assert.equal(item.url,'https://example.org/article')
  assert.equal(item.time, Date.parse('2026-12-26T01:00:00Z'))
  assert.equal(item.title,'Halemaʻumaʻu lava & gas')
})

test('rejects broken XML, HTML and unrelated headlines', () => {
  for (const xml of ['<html/>',rss().slice(0,-3)]) assert.throws(() => parseFeed(xml))
  for (const title of ['Kīlauea Ave. lava exhibit','Kīlauea volcano tour on Kauaʻi','Kilauea charter school summit','Kilauea weather','Mauna Loa erupts'])
    assert.deepEqual(parseFeed(rss(title)),[])
})

test('keeps newest distinct titles and URLs up to 12', () => {
  const stories = Array.from({length:15},(_,i)=>({title:'Kilauea eruption '+i,url:'https://example.org/'+i,time:i}))
  const items = mergeNews([...stories,{...stories[14],time:16,title:'Update'}, {title:'Kīlauea eruption 13!',url:'https://example.org/other',time:15}])
  assert.deepEqual(items.map(i=>i.time),[16,15,12,11,10,9,8,7,6,5,4,3])
})

test('minority and Google failures are quiet, local outages warn, cached stories survive', async () => {
  let offline = false
  const read = createNewsReader('test', async url => {
    if (url.includes('google')) return new Response('',{status:429})
    if (url.includes('bigislandnow')) return new Response('<html/>')
    if (offline || url.includes('kitv')) throw Error()
    return new Response(rss())
  })
  const first = await read()
  assert.equal(first.failed,0)
  assert.equal(first.feeds.find(f=>f.name==='Google News').status,429)
  assert.equal(first.feeds.find(f=>f.name==='Big Island Now').ok,false)
  assert.equal(first.items.length,1)
  offline = true
  const next = await read()
  assert.equal(next.failed,2)
  assert.equal(next.stale,true)
  assert.deepEqual(next.items,first.items)
})

test('primary outage with Google available is partial',async () => {
  const read = createNewsReader('test',async url=>new Response(rss(),{status:url.includes('google')?200:503}))
  assert.equal((await read()).failed,1)
})

test('direct feeds retry 403 once within one deadline, Google feeds stay optional', async () => {
  const calls = new Map()
  const read = createNewsReader('test', async (url, options) => {
    const first = calls.get(url)
    if (!first) {
      calls.set(url, options)
      return new Response('', {status:403})
    }
    assert.equal(options.signal, first.signal)
    assert.equal(options.headers['User-Agent'], undefined)
    return new Response(url.includes('/tag/') ? rss() : '<rss><channel/></rss>')
  })
  const result = await read()
  assert.equal(result.feeds.filter(f=>f.primary && f.ok).length,10)
  assert.equal(result.feeds.filter(f=>!f.primary && f.status===403).length,2)
  assert.equal(new Set(result.feeds.map(f=>f.name)).size,12)
  assert.equal(result.items[0].source,'Big Island Now')
  assert.ok([...calls.keys()].some(url=>new URL(url).searchParams.get('q')==='Kilauea "Episode 59" when:7d'))
})

test('only a strict majority of direct failures triggers a partial warning', async () => {
  for (const failures of [0,1,2,5,6,9]) {
    let count = 0
    const read = createNewsReader('test',async url=>new Response(rss(),{
      status:url.includes('google') || ++count <= failures ? 503 : 200
    }))
    assert.equal((await read()).failed,failures>5 ? 1 : 0)
  }
})

test('short summaries identify activity without importing article content', () => {
  const summary = 'Kīlauea is erupting again at Halemaʻumaʻu crater.'
  for (const key of ['description','summary']) {
    const xml = rss('Episode 59 begins', `<${key}><![CDATA[<p>${summary}</p>]]></${key}>`)
    assert.equal(parseFeed(xml).length,1)
  }
  for (const title of ['Daily weather forecast','Kilauea Road closure','Kīlauea town summit','School opens on Kilauea Avenue'])
    assert.deepEqual(parseFeed(rss(title,`<description>${summary}</description>`)),[])
  assert.deepEqual(parseFeed(rss('New restaurant opens','<description>Visitors can also see lava at Kilauea.</description>')),[])
  assert.deepEqual(parseFeed(rss('Episode 59 begins',`<content:encoded>${summary}</content:encoded>`)),[])
})

test('publisher beats newer Google duplicate while retaining date order', () => {
  const direct = {title:'Kīlauea erupts',url:'https://example.org/story',time:1}
  const other = {title:'Lava fountains',url:'https://example.org/other',time:2}
  assert.deepEqual(mergeNews([{...direct,url:'https://news.google.com/articles/1',time:3},other,direct]),[other,direct])
})
