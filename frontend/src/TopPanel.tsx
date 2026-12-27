import {useState,useEffect} from 'react'
import {Chart,clock,date} from './Charts'
import {useRefresh} from './useRefresh'
import {model,dailyBreakdown,peakDay,leave,windows,quantile,saved} from './model'

type Row={key:string,label:string,state:'normal'|'watch'|'triggered'|'stale'|'unavailable',value:string,detail:string,time_hst:string|null,fresh:boolean}
export type EarlyWarning={status:'QUIET'|'ELEVATED'|'IMMINENT'|'STARTED'|'ENDED'|'UNAVAILABLE',
 should_call:boolean,score_type?:string,drivers:string[],checked_at:string,checked_at_hst:string,degraded:boolean,limited_data?:string[],note:string,
 checklist:Row[],error?:string,feeds?:{hans?:{issued?:number}}}

// Independent 60-second refresh of /api/early-warning.
export function useEarlyWarning(){
 const tick=useRefresh(60000)
 const [state,set]=useState<{data?:EarlyWarning,error?:string}>({})
 useEffect(()=>{
  let active=true
  async function load(){
   try{
    const r=await fetch('/api/early-warning',{cache:'no-store',headers:{Accept:'application/json'},signal:AbortSignal.timeout(45000)})
    if(!r.ok)throw Error('HTTP '+r.status)
    const data=await r.json() as EarlyWarning
    if(!data||!Object.hasOwn(STATUS_TEXT,data.status)||!Array.isArray(data.checklist)||!Array.isArray(data.drivers)||!Number.isFinite(Date.parse(data.checked_at)))throw Error('unexpected response')
    if(!active)return
    set(prev=>{
     const last=prev.data
     if(last && last.status!=='UNAVAILABLE' && data.status==='UNAVAILABLE')
      return {...prev,error:'Live checks unavailable'}
     const checklist=data.checklist.map(row=>{
      const prior=last?.checklist.find(item=>item.key===row.key)
      if(row.state!=='unavailable'||!prior||prior.state==='unavailable')return row
      return {...prior,state:'stale' as const,fresh:false}
     })
     return {data:{...data,checklist}}
    })
   }catch(e){if(active)set(s=>({...s,error:e instanceof Error&&e.message?e.message:'request failed'}))}
  }
  load()
  return ()=>{active=false}
 },[tick])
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
 if(!data)return <div className="ew-banner ew-unavailable"><label>{QUESTION}</label>
  <div aria-live="polite"><div className="ew-status ew-small">{error?'Early warning unavailable':'Checking live feeds…'}</div></div>
  <p>{error?'The live check could not be loaded ('+error+'). This is not an all-clear. Check USGS HVO directly.':'Reading HVO notices, seismic tremor, earthquakes and tilt. This can take up to 30 seconds.'}</p></div>
 const age=Date.now()-Date.parse(data.checked_at)
 const old=Boolean(error)||!(age<5*60000)
 const unavailable=data.status==='UNAVAILABLE'
 const cls='ew-banner ew-'+(old?'unavailable':data.status.toLowerCase())
 return <div className={cls}>
  <label>{QUESTION}</label>
  <div className="ew-row" aria-live="polite">
   <div className={unavailable||old?'ew-status ew-small':'ew-status'}>{old?'Last known · ':''}{unavailable?'Early warning unavailable':data.status}</div>
   <strong>{data.status==='QUIET'&&data.limited_data?.length?'No precursors in available feeds':STATUS_TEXT[data.status]}</strong>
  </div>
  <p className="ew-meta">Checked at {clock(Date.parse(data.checked_at))} HST{error?' · last refresh failed':''}{old?' · Stale · result is '+Math.round(age/60000)+' min old':''}</p>
  {data.limited_data?.length?<p className="ew-warn">Limited data: {data.limited_data.join(', ')}. Missing evidence cannot establish quiet conditions.</p>:null}
  {data.degraded&&!data.limited_data?.length?<p className="ew-warn">Degraded: {data.drivers.filter(d=>/unavailable|stale|incomplete/.test(d)).join(', ')||'some inputs are missing'}</p>:null}
 </div>
}

function Checklist({data,error}:State){
 if(!data?.checklist.length)return null
 return <div className="ew-checks"><h2>Precursor checklist{error||Date.now()-Date.parse(data.checked_at)>=300000?' · Stale':''}</h2>
  <ul>{data.checklist.map(r=><li key={r.key} className={'ew-item ew-'+r.state}>
   <div className="ew-line"><b>{r.label}</b><span className="ew-pill">{STATE_TEXT[r.state]??r.state}</span></div>
   <div className="ew-value">{r.value}{r.time_hst?<small> · data {r.time_hst}</small>:null}</div>
   <small className="ew-detail">{r.detail}</small></li>)}</ul>
  <small>Warning thresholds are uncalibrated. Camera images alone cannot confirm lava. Follow <a target="_blank" rel="noopener noreferrer" href="https://www.usgs.gov/volcanoes/kilauea">USGS HVO</a> for official alerts.</small>
 </div>
}

function DailyOdds({now,anchor}:{now:number,anchor:typeof saved}){
 return <div className="odds"><table>
  <caption>Chance of onset by day (HST) · *Remaining hours today only</caption>
  <thead><tr><th scope="col">Day</th><th scope="col">That day</th><th scope="col">By end of day</th></tr></thead>
  <tbody>{dailyBreakdown(anchor,now).map(({start,dayProb,cumProb},i)=><tr key={start}>
   <th scope="row">{weekday(start)}{i===0&&'*'}</th>
   <td>{dayProb.toFixed(1)}%</td><td>{cumProb.toFixed(1)}%</td>
  </tr>)}</tbody></table></div>
}

export function TopPanel({now,anchor,live,notice}:{now:number,anchor:typeof saved,live:boolean,notice:{status:string,time:number,offline:boolean}}){
 const ew=useEarlyWarning()
 // The notice and instrument endpoints refresh independently.
 const confirmed=notice.status==='Episode 59 underway'?'STARTED':notice.status==='Episode 59 ended'?'ENDED':null
 const useNotice=confirmed&&notice.time>=(ew.data?.feeds?.hans?.issued??0)*1000
 const peak=live?peakDay(anchor,now):undefined
 const median=live?quantile(50,anchor,now):quantile(50)
 const intervals=live?windows(anchor,now):windows()
 const departure=live&&now<leave?model(anchor)(now,leave):null
 return <section className="top-panel">
  <div className="top-col top-left"><div className="pot">
   <h2>Probability over time</h2>
   <p className="pot-sub">{live?<>Chance Episode 59 has started by each date, from now ({clock(now)} HST) through Jan 6 · assumes the pause continues · {anchor===saved?'saved':'HVO'} tilt reading</>:'Original forecast · Live estimates have stopped.'}</p>
   {live&&<Chart now={now} anchor={anchor}/>}
   </div>
  <div className="pot-more">
   <div className="pot-stats">
    {peak&&<div><label>Peak single day</label><div className="pot-big">{weekday(peak.start)} · {peak.dayProb.toFixed(1)}%</div></div>}
    <div><label>50/50 midpoint (median)</label><div className="pot-big hot">{weekday(median)} · {clock(median)} HST</div><small>{live?'Live conditional estimate · updates with time & HVO tilt':'Dec 26 tilt forecast'} · Timing is uncertain by days.</small></div>
    {live&&<div><label>Before we leave · Sat, Jan 2, 6:00 AM HST</label><div className="pot-big">{departure==null?'Departure time has passed':departure.toFixed(1)+'%'}</div></div>}
   </div>
   {peak&&<small>A long tail of later dates can put the 50/50 midpoint after the peak day.</small>}
   {live&&<DailyOdds now={now} anchor={anchor}/>}
   <div className="when-windows"><label>{live?'Live forecast windows':'Forecast windows · issued Dec 26'} · HST</label>{intervals.map(([v,a,b])=><div key={v}><b>{v}%</b><span>{date(a)} {clock(a)} → {date(b)} {clock(b)}</span></div>)}</div>
  </div></div>
  <div className="top-col top-right">{useNotice&&confirmed?<div className={'ew-banner ew-'+(notice.offline?'unavailable':confirmed.toLowerCase())}>
   <label>{QUESTION}</label>
   <div className="ew-row" aria-live="polite"><div className="ew-status">{confirmed}</div><strong>{STATUS_TEXT[confirmed]}</strong></div>
   <p className="ew-meta">HVO notice · {date(notice.time)} {clock(notice.time)} HST{notice.offline?' · Stale':''}</p>
  </div>:<Banner {...ew}/>}
  <Checklist {...ew}/></div>
 </section>
}
