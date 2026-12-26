import {useState,useEffect} from 'react'
import {createRoot} from 'react-dom/client'
import {Chart,clock,date,format} from './Charts'
import {Landscape} from './Landscape'
import {model,end,windows,quantile,saved,landmark,leave} from './model'
import {useFeeds,usgs,type Item} from './feeds'
import {useNews} from './useNews'
import './style.css'
import {Science} from './Science'
import {Out} from './Score'
import {TopPanel,beforeLeave} from './TopPanel'

const cameraPage='https://www.usgs.gov/volcanoes/kilauea/webcams'
const park='https://www.nps.gov/havo/planyourvisit/conditions.htm'
function Picture({name,url,tick}:{name:string,url:string,tick:number}){
 const [attempt,retry]=useState(0)
 const src=url+'?t='+tick+(attempt?'&retry='+attempt:'')
 return <a className="picture" href={src} target="_blank" rel="noopener noreferrer">{attempt===2?<div>Image unavailable · Retry ↗</div>:<img src={src} alt={name} onError={()=>retry(attempt+1)}/>}<strong>{name} ↗</strong><small>Checked {clock(tick)} HST</small></a>
}
function links(items:Item[],official=false){
 return items.map(n=><a target="_blank" rel="noopener noreferrer" className="story" key={n.url} href={n.url}><span title={n.title}>{official?n.title+' · '+new Date(n.time).toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric',timeZone:'Pacific/Honolulu'}):n.title.length>140?n.title.slice(0,139).trimEnd()+'…':n.title} ↗</span>{n.synopsis&&<small className="synopsis" title={n.synopsis}>{n.synopsis}</small>}<small>{n.source||'USGS · HVO'}　{format(n.time)} HST</small></a>)
}
function App(){
 const [now,setNow]=useState(Date.now),[tick,refresh]=useState(now)
 useEffect(()=>{
  const timer=setInterval(()=>setNow(Date.now()),15000)
  const poll=setInterval(()=>refresh(Date.now()),300000)
  return ()=>{clearInterval(timer);clearInterval(poll)}
 },[])
 const {notice:n,list}=useFeeds(tick),news=useNews(tick)
 const {anchor,status}=n,percent=Math.round(100*anchor.r/15.7)
 const live=!status&&now<end&&now>=saved.time
 const bl=beforeLeave(now,anchor,live,status)
 const hvo=n.pending?'USGS HVO · Saved (checking live…)':n.saved?'USGS HVO · Saved (live check failed)':n.offline?'USGS HVO · Stale':'USGS HVO'
 return <>
 <header><Landscape/><div className="wrap">
 <nav><span className="brand"><svg width="29" height="25" viewBox="0 0 32 26" fill="none" stroke="#ff9151" strokeWidth="2.3" strokeLinejoin="round"><path d="M1 23L12 7H20L31 23Z M8 14L13 16L17 12L23 16 M14 3L12 0 M19 3L22 0"/></svg>Kīlauea Watch</span><span>{date(now)} · {clock(now)} HST</span></nav>
 <div className="intro"><div className="eyebrow">HAWAIʻI ISLAND　/　SUMMIT ACTIVITY</div>
 <h1>Kīlauea Episode 59 Forecast</h1>
 <p>{status||(!live?'The forecast period has closed. Check the latest HVO notice.':(n.paused?'Paused at last update. ':'')+'Late December looks most likely, but it could slip into January.')}</p>
 <div className="alert"><b><span style={{background:n.color.toLowerCase()}}/>{n.level} / {n.color}</b><a target="_blank" rel="noopener noreferrer" href={n.url}>{hvo} · {format(n.time)} HST ↗</a></div></div>
 </div></header>
 <main className="wrap">
 <TopPanel now={now} anchor={anchor} live={live} status={status}/>
 <section className="summary summary-2">
 <div><label>Best estimate</label><div className="big">Tue, Dec 29</div><strong>{clock(quantile(50))} HST · 2026</strong>
 <p>Median start time from the Dec 26 forecast. Timing is uncertain by days.</p></div>
 <div><label>Before we leave</label><div className={bl.value!=null?'big':'big closed'}>{bl.value!=null?bl.value.toFixed(1)+'%':bl.text}{bl.value!=null&&<em> from now, if still paused</em>}</div><strong>Chance Episode 59 starts before<br/>Sat, Jan 2, 2027 · 6:00 AM HST</strong><p>Issued Dec 26: tilt recharge <b>{model()(landmark,leave).toFixed(1)}%</b><br/>Dec 26 issued renewal estimates · Weibull <b>58%</b> · Lognormal <b>51%</b></p></div>
 </section>
 <div className="pair">
 <section><h2>Forecast windows</h2><p>Issued Dec 26, 2026 · 9:11 AM HST</p>
 {windows.map(([v,a,b])=><div key={v} className="range"><b>{v}%</b><span><span>{date(a)}</span> <span>{clock(a)}</span></span><span className="arrow">→</span><span><span>{date(b)}</span> <span>{clock(b)}</span></span></div>)}
 <small>All times HST · These are the original onset estimates.</small></section>
 <section><h2>Summit tilt recovery</h2><p>UWD tiltmeter · Since Episode 58 ended Dec 14</p>
 <div className="meter"><strong>{anchor.r} <span>/ 15.7 µrad</span></strong><b>{percent}%</b></div>
 <progress value={anchor.r} max="15.7"/><small>{anchor===saved?'Saved reading':'HVO reading'} · {format(anchor.time)} HST</small>
 <p>Ground tilt shows how much the summit has reinflated. Full recovery doesn’t guarantee an eruption.</p></section>
 </div>
 {live&&<><h3>When could it start?</h3><p>Updated for the continuing pause · All times HST</p>
 <div className="pair"><Chart now={now} anchor={anchor}/><Chart now={now} anchor={anchor} bars/></div></>}
 <h3>Halemaʻumaʻu webcams</h3>
 <div className="actions flex flex-wrap"><a target="_blank" rel="noopener noreferrer" href={cameraPage}>USGS webcams <Out/></a><a target="_blank" rel="noopener noreferrer" href="https://www.youtube.com/usgs/live">YouTube livestream <Out/></a></div>
 <section className="cams">{['V1','V2','V3','KW','B1','F1'].map(c=><Picture key={c+tick} tick={tick} url={usgs+'/cams/'+c+'cam/images/M.jpg'} name={c+(c==='F1'?' · Thermal':c.startsWith('V')?' · Crater':c==='KW'?' · Summit':'cam')}/>)}</section>
 <div className="pair"><section><h2>Official USGS HVO Notices</h2>{!list.length&&<p>Recent list unavailable · Showing latest known notice</p>}{links(list.length?list:[{...n,source:n.saved?'USGS · HVO · Saved notice (live check failed)':n.offline?'USGS · HVO · Stale':undefined}],true)}</section>
 <section><h2>Local News</h2>{news?.items?.length?links(news.items):<p>{!news?'Checking feeds…':news.failed===2?'News unavailable. Check the official notices.':'No matching volcano stories.'}</p>}{news?.failed===1&&<small>One news feed is unavailable.</small>}</section></div>
 <section className="tips"><h2>Viewing with the family</h2><p>Drive times to Hawaiʻi Volcanoes National Park vary by starting point; allow extra time via Saddle Road (Hwy 200). Check access to Uēkahuna, Kīlauea Overlook and Keanakākoʻi before leaving. Follow park closures and alerts.</p><p>Forecasts are uncertain. An episode could start and finish before you arrive.</p><a target="_blank" rel="noopener noreferrer" href={park}>Check NPS conditions ↗</a></section>
 <section><h2>Summit tilt · Last 48 hours</h2><Picture key={tick} tick={tick} name="USGS UWD plot" url={usgs+'/vsc/captures/kilauea/UWD-TILT-2day.png'}/></section>
 <Science/>
 <footer>Independent statistical forecast · See USGS HVO for official updates<br/>Sources · <a target="_blank" rel="noopener noreferrer" href={n.url}>USGS HVO</a> · <a target="_blank" rel="noopener noreferrer" href={park}>National Park Service</a> · Google News · Big Island Video News<br/>Last refresh attempt {format(tick)} HST · Auto-refresh every 5 minutes</footer>
 </main></>
}
createRoot(document.getElementById('root')!).render(<App/>)
