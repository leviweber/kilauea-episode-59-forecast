import {useState,useRef,useEffect} from 'react'
import {day,hour,end,leave,windows,model,saved} from './model'
export function format(t:number,date=true,time=true){
 return new Date(t).toLocaleString('en-US',{timeZone:'Pacific/Honolulu',...(date?{month:'short',day:'numeric'}:{}),...(time?{hour:'numeric',minute:'2-digit'}:{})})
}
export const date=(t:number)=>format(t,true,false)
export const clock=(t:number)=>format(t,false,true)
// lead: rendered inside the top Probability Over Time panel (no own card/heading, labelled markers at each HST midnight + departure).
export function Chart({now,anchor,bars=false,lead=false}:{now:number,anchor:typeof saved,bars?:boolean,lead?:boolean}){
 const ref=useRef<HTMLDivElement>(null),[width,size]=useState(320),[hover,select]=useState<number>()
 useEffect(()=>{const o=new ResizeObserver(([e])=>size(e.contentRect.width));o.observe(ref.current!);return ()=>o.disconnect()},[])
 const w=width-50,h=166,x=(t:number)=>39+w*(t-now)/(end-now),p=model(anchor)
 const days=[now]
 for(let d=end-day;d>now;d-=day)days.splice(1,0,d)
 const daily=days.map((t,i)=>p(now,days[i+1]||end)-p(now,t))
 const peak=Math.max(...daily),top=bars?Math.ceil(peak/4)*4:100
 const y=(v:number)=>h+32-v*h/top
 const curve=Array.from({length:121},(_,i)=>{const t=now+(end-now)*i/120;return x(t)+','+y(p(now,t))}).join(' ')
 const index=Math.min(days.length-1,Math.max(0,Math.floor(((hover||now)-now)/(end-now)*days.length)))
 const count=Math.min(days.length,Math.max(2,Math.floor(w/60)))
 const ticks=Array.from({length:count},(_,i)=>Math.floor(i*(days.length-1)/Math.max(1,count-1)))
 let last=-Infinity
 const Wrap=lead?'div':'section'
 return <Wrap className={lead?'lead-chart':undefined}>{!lead&&<><h2>{bars?'Chance by day':'Cumulative chance'}</h2>
 <p>{bars?'Chance of starting on each HST calendar day.':'Chance of starting by each date, from now.'}</p></>}
 <div className="plot" ref={ref}>
 <svg width="100%" height="236" role="img" aria-label={bars?'Daily onset probability':'Cumulative onset probability'} onPointerLeave={()=>select(undefined)} onPointerMove={e=>select(now+Math.max(0,Math.min(1,(e.clientX-e.currentTarget.getBoundingClientRect().left-39)/w))*(end-now))}>
 {!bars&&windows.slice(0,2).reverse().map(([v,a,b])=><rect key={v} x={x(Math.max(now,a))} y="32" width={Math.max(0,x(b)-x(Math.max(now,a)))} height={h} fill={v===50?'#ffd6ae':'#ffeedc'}/>)}
 {[0,1,2,3,4].map(i=><g key={i}><text x="32" y={y(top*i/4)+4} textAnchor="end">{top*i/4}%</text><path stroke="#d9deda" strokeDasharray="3 3" d={`M39 ${y(top*i/4)}h${w}`}/></g>)}
 {days.map((t,i)=>{
 const left=bars?39+w*i/days.length:x(t),bw=w/days.length
 const labelX=Math.min(width-22,left+(bars?bw/2:0))
 const show=!bars&&ticks.includes(i)&&labelX-last>=46
 if(show)last=labelX
 return <g key={t}>{bars&&<rect x={left+bw*.14} y={y(daily[i])} height={Math.max(0,h+32-y(daily[i]))} width={bw*.72} rx="4" fill={daily[i]===peak?'#e56528':'#307a78'}/>}
 {bars&&<text x={left+bw/2} y="217" textAnchor="middle" style={{fontSize:12}}>{date(t).split(' ')[1]}
 {(!i||date(t).endsWith(' 1'))&&<tspan x={left+bw/2} y="232">{date(t).split(' ')[0]}</tspan>}</text>}
 {show&&<text textAnchor="middle" x={labelX} y="220">{date(t)}</text>}</g>})}
 {!bars&&<><polyline points={curve} fill="none" stroke="#cd5021" strokeWidth="3"/>{now<leave&&<g><path stroke="#253441" strokeDasharray="5 4" d={`M${x(leave)} 25v173`}/><text x={Math.min(width-32,Math.max(42,x(leave)))} y="17" textAnchor="middle">We leave</text></g>}</>}
 {lead&&!bars&&<g className="marks">{days.slice(1).map(t=><circle key={t} cx={x(t)} cy={y(p(now,t))} r="3" fill="#cd5021"/>)}
 {now<leave&&<><circle cx={x(leave)} cy={y(p(now,leave))} r="5" fill="#253441" stroke="#fff" strokeWidth="1.5"/><text x={x(leave)-9} y={Math.max(44,y(p(now,leave))-10)} textAnchor="end" style={{fontWeight:700,fill:'#253441'}}>{p(now,leave).toFixed(1)}%</text></>}</g>}
 {hover&&<path stroke="#333" d={`M${bars?39+w*(index+.5)/days.length:x(hover)} 32v166`}/>}
 </svg>
 {hover&&<output>{bars?date(days[index]):format(hover)} HST · {(bars?daily[index]:p(now,hover)).toFixed(1)}%</output>}</div>
 <small>{bars?'Peak day · '+date(days[daily.indexOf(peak)])+' ('+peak.toFixed(1)+'%) · Today includes remaining hours only.':<span className="legend"><span><i/>50% window</span><span><i className="pale"/>80% window</span><span>Issued Dec 26</span></span>}</small>
 </Wrap>
}
