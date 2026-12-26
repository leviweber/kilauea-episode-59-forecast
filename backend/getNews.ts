const feeds=['https://news.google.com/rss/search?q=Kilauea+volcano+when:3d&hl=en-US&gl=US&ceid=US:en','https://www.bigislandvideonews.com/feed/']
function decode(s:string){
 return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&apos;|&#39;/g,"'").replace(/&#(\d+);/g,(_,n)=>String.fromCharCode(+n)).replace(/<[^>]*>/g,'').trim()
}
function parse(xml:string){
 return Array.from(xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi),([,body])=>{
  const field=(k:string)=>decode(body.match(new RegExp('<'+k+'(?:[^>]*)>([\\s\\S]*?)</'+k+'>','i'))?.[1]||'')
  const source=field('source')||'Big Island Video News'
  const title=field('title').replace(' - '+source,'')
  return {source,title,time:Date.parse(field('pubDate')),url:field('link')}
 }).filter(({title,time,url})=>{
  const s=title.normalize('NFD').replace(/[\u0300-\u036fʻ’']/g,'').toLowerCase()
  return time&&/^https:\/\//.test(url)&&/kilauea|halemaumau/.test(s)&&/volcan|erupt|lava|episode|summit|crater|fountain|magma|inflation|tremor/.test(s)&&!/kauai|charter school|kilauea avenue|kilauea lighthouse|kilauea road/.test(s)
 })
}
export default async function getNews({params,user}:{params:unknown,user:unknown}){
 const results=await Promise.allSettled(feeds.map(async url=>{
  const response=await fetch(url,{signal:AbortSignal.timeout(10000)})
  if(!response.ok)throw Error('RSS unavailable')
  const xml=await response.text()
  if(!xml.includes('<channel'))throw Error('Invalid RSS')
  return parse(xml)
 }))
 const items=results.flatMap(r=>r.status==='fulfilled'?r.value:[]).sort((a,b)=>b.time-a.time)
 return {items:items.filter((x,i)=>items.findIndex(y=>y.title===x.title)===i).slice(0,8),failed:results.filter(r=>r.status==='rejected').length}
}
