import {useState,useEffect} from 'react'
import {createRoot} from 'react-dom/client'
import {Chart,clock,date,format} from './Charts'
import {Landscape} from './Landscape'
import {end,saved} from './model'
import {useFeeds,usgs,type Item} from './feeds'
import {useNews} from './useNews'
import './style.css'
import {Science} from './Science'
import {Out} from './Score'
import {useRefresh} from './useRefresh'
import {TopPanel} from './TopPanel'

const cameraPage='https://www.usgs.gov/volcanoes/kilauea/webcams'
const park='https://www.nps.gov/havo/planyourvisit/conditions.htm'
function Picture({name,url,tick}:{name:string,url:string,tick:number}){
 const [frame,setFrame]=useState<{src?:string,at?:number,failed?:boolean}>({})
 const src=url+'?t='+tick
 useEffect(()=>{
  const image=new Image()
  let retried=false
  image.onload=()=>setFrame({src:image.src,at:tick})
  image.onerror=()=>{
   if(!retried){retried=true;image.src=src+'&retry=1'}
   else setFrame(prev=>({...prev,failed:true}))
  }
  image.src=src
  return ()=>{image.onload=image.onerror=null}
 },[src,tick])
 return <a className="picture" href={frame.failed?src:frame.src||src} target="_blank" rel="noopener noreferrer">
  {frame.src?<img src={frame.src} alt={name}/>:<div>{frame.failed?'Image unavailable · Retry ↗':'Loading…'}</div>}
  <strong>{name} ↗</strong>
  {frame.at&&<small>{frame.failed?'Stale · ':''}Loaded {format(frame.at)} HST</small>}
 </a>
}
function links(items:Item[],official=false){
 return items.map(n=><a target="_blank" rel="noopener noreferrer" className="story" key={n.url} href={n.url}><span title={n.title}>{official?n.title:n.title.length>140?n.title.slice(0,139).trimEnd()+'…':n.title} ↗</span>{n.synopsis&&<small className="synopsis" title={n.synopsis}>{n.synopsis}</small>}<small>{n.source||'USGS · HVO'}　{format(n.time)} HST</small></a>)
}
function App(){
 const now=useRefresh(15000),tick=useRefresh(300000)
 const {notice:n,list,listStale}=useFeeds(tick),news=useNews(tick)
 const {anchor,status}=n
 const live=!status&&now<end&&now>=saved.time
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
 <TopPanel now={now} anchor={anchor} live={live} notice={n}/>
 {live&&<Chart now={now} anchor={anchor} bars/>}
 <h3>Halemaʻumaʻu webcams</h3>
 <div className="actions flex flex-wrap"><a target="_blank" rel="noopener noreferrer" href={cameraPage}>USGS webcams <Out/></a><a target="_blank" rel="noopener noreferrer" href="https://www.youtube.com/usgs/live">YouTube livestream <Out/></a></div>
 <section className="cams">{['V1','V2','V3','KW','B1','F1'].map(c=><Picture key={c} tick={tick} url={usgs+'/cams/'+c+'cam/images/M.jpg'} name={c+(c==='F1'?' · Thermal':c.startsWith('V')?' · Crater':c==='KW'?' · Summit':'cam')}/>)}</section>
 <div className="pair"><section><h2>Official USGS HVO Notices</h2>{listStale&&list.length>0&&<small>Stale · Showing the last available list</small>}{!list.length&&!n.pending&&<p>Recent list unavailable · Showing latest known notice</p>}{n.pending&&!list.length?<p>Checking notices…</p>:links(list.length?list:[{...n,source:n.saved?'USGS · HVO · Saved notice (live check failed)':n.offline?'USGS · HVO · Stale':undefined}],true)}</section>
 <section><h2>Local News</h2>{news?.stale&&<small>Stale · Showing the last available stories</small>}{news?.items?.length?links(news.items):<p>{!news?'Checking feeds…':news.failed===2?'News unavailable. Check the official notices.':'No matching volcano stories.'}</p>}{news?.failed===1&&<small>Some local coverage is unavailable.</small>}</section></div>
 <section className="tips"><h2>Viewing tips</h2><p>Drive times to Hawaiʻi Volcanoes National Park vary by starting point; allow extra time via Saddle Road (Hwy 200). Check access to Uēkahuna, Kīlauea Overlook and Keanakākoʻi before leaving. Follow park closures and alerts.</p><p>An episode could start and finish before you arrive.</p><a target="_blank" rel="noopener noreferrer" href={park}>Check NPS conditions ↗</a></section>
 <section><h2>Summit tilt · Last 48 hours</h2><Picture tick={tick} name="USGS UWD plot" url={usgs+'/vsc/captures/kilauea/UWD-TILT-2day.png'}/></section>
 <Science/>
 <footer>Sources · <a target="_blank" rel="noopener noreferrer" href={n.url}>USGS HVO</a> · <a target="_blank" rel="noopener noreferrer" href={park}>National Park Service</a> · Google News · Big Island Video News<br/>Early warning checks every minute · Notices, news and images every 5 minutes · Last attempt {format(tick)} HST</footer>
 </main></>
}
createRoot(document.getElementById('root')!).render(<App/>)
