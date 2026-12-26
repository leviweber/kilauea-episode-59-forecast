import {useState,useEffect} from 'react'
import {Chart,clock,date} from './Charts'
import {model,day,end,leave,landmark,windows,quantile,saved} from './model'

type Row={key:string,label:string,state:'normal'|'watch'|'triggered'|'stale'|'unavailable',value:string,detail:string,time_hst:string|null,fresh:boolean}
export type EarlyWarning={status:'QUIET'|'ELEVATED'|'IMMINENT'|'STARTED'|'ENDED'|'UNAVAILABLE',prob_2h_pct:number|null,baseline_2h_pct:number|null,
 should_call:boolean,score_type?:string,drivers:string[],checked_at:string,checked_at_hst:string,degraded:boolean,limited_data?:string[],note:string,
 checklist:Row[],error?:string}

// Independent 60-second refresh of /api/early-warning.
export function useEarlyWarning(){
 const [state,set]=useState<{data?:EarlyWarning,error?:string,at?:number}>({})
 useEffect(()=>{
  let active=true
  async function load(){
   try{
    const r=await fetch('/api/early-warning',{cache:'no-store',headers:{Accept:'application/json'},signal:AbortSignal.timeout(45000)})
    if(!r.ok)throw Error('HTTP '+r.status)
    const data=await r.json() as EarlyWarning
    if(!data||typeof data.status!=='string'||!Array.isArray(data.checklist))throw Error('unexpected response')
    if(active)set({data,at:Date.now()})
   }catch(e){if(active)set(s=>({...s,error:e instanceof Error?e.message:'request failed',at:Date.now()}))}
  }
  load()
  const timer=setInterval(load,60000)
  return ()=>{active=false;clearInterval(timer)}
 },[])
 return state
}

const STATE_TEXT={normal:'Normal',watch:'Watch',triggered:'Triggered',stale:'Stale',unavailable:'Unavailable'}
const STATUS_TEXT={QUIET:'No precursors detected',ELEVATED:'Precursor signal detected — watch closely',IMMINENT:'Onset likely very soon',STARTED:'HVO reports Episode 59 has started',ENDED:'HVO reports Episode 59 has ended',UNAVAILABLE:'Live precursor feeds unavailable · not an all-clear'}
const weekday=(t:number)=>new Date(t).toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric',timeZone:'Pacific/Honolulu'})
const QUESTION='Early warning · Is it likely to start very soon?'

type State=ReturnType<typeof useEarlyWarning>
// Status-only polite announcement: the aria-live region contains only the status word + plain-language line,
// which change only when the status changes (age / checked-at text sits outside it).
function Banner({data,error}:State){
 const [,tick]=useState(0)
 useEffect(()=>{const t=setInterval(()=>tick(n=>n+1),15000);return ()=>clearInterval(t)},[])
 if(!data)return <div className="ew-banner ew-unavailable"><label>{QUESTION}</label>
  <div aria-live="polite"><div className="ew-status ew-small">{error?'Early warning unavailable':'Checking live feeds…'}</div></div>
  <p>{error?'The live check could not be loaded ('+error+'). This is not an all-clear. Check USGS HVO directly.':'Reading HVO notices, seismic tremor, earthquakes and tilt. This can take up to 30 seconds.'}</p></div>
 const age=Date.now()-Date.parse(data.checked_at)
 const old=!(age<5*60000)
 const unavailable=data.status==='UNAVAILABLE'
 const cls='ew-banner ew-'+(old?'unavailable':data.status.toLowerCase())
 return <div className={cls}>
  <label>{QUESTION}</label>
  <div className="ew-row" aria-live="polite">
   <div className={unavailable?'ew-status ew-small':'ew-status'}>{unavailable?'Early warning unavailable':data.status}</div>
   <strong>{data.status==='QUIET'&&data.limited_data?.length?'No precursors in available feeds':STATUS_TEXT[data.status]}</strong>
  </div>
  <p className="ew-meta">{data.status==='QUIET'?'No sign that an onset is about to begin in the live precursor feeds.':data.status==='ELEVATED'?'Unusual activity in at least one live feed. Watch HVO closely.':data.status==='IMMINENT'?'Strong precursor signals. An onset may be very close.':data.status==='UNAVAILABLE'?'Missing data cannot show that conditions are quiet.':'See the latest HVO notice.'}</p>
  <p className="ew-meta">Checked at {clock(Date.parse(data.checked_at))} HST{error?' · last refresh failed':''}{old?' · STALE: result is '+Math.round(age/60000)+' min old':''}</p>
  {data.limited_data?.length?<p className="ew-warn">Limited data: {data.limited_data.join(', ')}. Missing evidence cannot establish quiet conditions.</p>:null}
  {data.degraded&&!data.limited_data?.length?<p className="ew-warn">Degraded: {data.drivers.filter(d=>/unavailable|stale|incomplete/.test(d)).join(', ')||'see drivers'}</p>:null}
 </div>
}

function Checklist({data,error}:State){
 if(!data)return <div className="ew-checks"><h2>Precursor checklist</h2><p>{error?'Unavailable. Not an all-clear.':'Checking…'}</p></div>
 return <div className="ew-checks"><h2>Precursor checklist</h2>
  <ul>{data.checklist.map(r=><li key={r.key} className={'ew-item ew-'+r.state}>
   <div className="ew-line"><b>{r.label}</b><span className="ew-pill">{STATE_TEXT[r.state]??r.state}</span></div>
   <div className="ew-value">{r.value}{r.time_hst?<small> · data {r.time_hst.replace(/^[A-Z][a-z]{2} \d+, /,'')}</small>:null}</div>
   <small className="ew-detail">{r.detail}</small></li>)}</ul>
  <small><b>Drivers:</b> {data.drivers.join(' · ')}</small>
  <small>{data.note} UWE amplitude is a tremor proxy. This is not an official USGS alert; follow <a target="_blank" rel="noopener noreferrer" href="https://www.usgs.gov/volcanoes/kilauea">USGS HVO</a>.</small>
 </div>
}

// Live "before we leave": same equation and anchor as the graph. Shared with the summary card in main.tsx.
export function beforeLeave(now:number,anchor:typeof saved,live:boolean,status:string){
 if(!live)return {value:null as number|null,text:status||'Forecast closed'}
 if(!(now<leave))return {value:null,text:'Departure time has passed'}
 return {value:model(anchor)(now,leave),text:''}
}

// Cumulative odds at each upcoming HST midnight (end is an HST midnight) plus the departure time.
function DailyOdds({now,anchor}:{now:number,anchor:typeof saved}){
 const p=model(anchor),rows:{t:number,leave?:boolean}[]=[]
 for(let t=end;t>now;t-=day)rows.unshift({t})
 if(now<leave)rows.push({t:leave,leave:true})
 rows.sort((a,b)=>a.t-b.t)
 return <div className="odds"><label>Chance it has started by… (live, all times HST)</label><table><tbody>{rows.map(r=><tr key={r.t+(r.leave?'L':'')} className={r.leave?'odds-leave':undefined}>
  <th scope="row">{r.leave?'We leave · ':''}{weekday(r.t)} · {clock(r.t)}{r.t===end?' (end)':''}</th><td>{p(now,r.t).toFixed(1)}%</td></tr>)}</tbody></table></div>
}

export function TopPanel({now,anchor,live,status}:{now:number,anchor:typeof saved,live:boolean,status:string}){
 const ew=useEarlyWarning()
 const median=quantile(50)
 const issued=model()(landmark,leave)
 const bl=beforeLeave(now,anchor,live,status)
 return <section className="top-panel">
  <div className="top-col top-left"><div className="pot">
   <h2>Probability over time</h2>
   <p className="pot-sub">{live?<>Chance Episode 59 has started by each date, from now ({clock(now)} HST) through Jan 6 · assumes the pause continues · {anchor===saved?'saved':'HVO'} {anchor.r} µrad tilt reading</>:<>{status||'The forecast period has closed.'} The probability-over-time forecast is no longer live; check USGS HVO.</>}</p>
   {live&&<Chart now={now} anchor={anchor} lead/>}
   </div>
  <div className="pot-more">
   <div className="pot-stats">
    <div><label>Best estimate (median)</label><div className="pot-big hot">{weekday(median)} · {clock(median)} HST</div><small>From the Dec 26 Loop 3 tilt-recharge forecast. Uncertain by days.</small></div>
    <div><label>Before we leave · Sat, Jan 2, 6:00 AM HST</label><div className="pot-big">{bl.value!=null?bl.value.toFixed(1)+'%':bl.text}</div><small>{bl.value!=null?<>Chance it starts between now and when we leave, if still paused. </>:null}Issued Dec 26: {issued.toFixed(1)}% (Weibull 58% · Lognormal 51%, Dec 26 issued estimates)</small></div>
   </div>
   {live&&<DailyOdds now={now} anchor={anchor}/>}
   <div className="when-windows"><label>Forecast windows · issued Dec 26</label>{windows.map(([v,a,b])=><div key={v}><b>{v}%</b><span>{date(a)} {clock(a)} → {date(b)} {clock(b)}</span></div>)}</div>
  </div></div>
  <div className="top-col top-right"><Banner {...ew}/>
  <Checklist {...ew}/></div>
 </section>
}
