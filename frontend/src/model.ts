import {episodeStatus} from './episode.mjs'
export const hour=36e5, day=24*hour
export const hst=(s:string)=>Date.parse(s+'-10:00')
export const stop=hst('2026-12-14T04:23'), issue=hst('2026-12-26T09:09:29'), landmark=issue+120261
export const leave=hst('2027-01-02T06:00'), end=hst('2027-01-06T00:00')
export const saved={time:issue,r:13.9}
export function model({time,r}=saved,sigma=.22){
 const m=(time-stop)*15.7/r
 // Numerical Recipes approximation to erfc
 function survival(t:number){
  const z=Math.log((t-stop)/m)/(sigma*Math.SQRT2), x=Math.abs(z), u=1/(1+.5*x)
  const p=.5*u*Math.exp(-x*x-1.26551223+u*(1.00002368+u*(.37409196+u*(.09678418+u*(-.18628806+u*(.27886807+u*(-1.13520398+u*(1.48851587+u*(-.82215223+u*.17087277)))))))))
  return z<0?1-p:p
 }
 return (now:number,t:number)=>100*(1-survival(t)/survival(now))
}
export function dailyBreakdown(anchor:typeof saved,now:number){
 const p=model(anchor)
 const rows=[]
 // HST has no daylight saving changes, and end is midnight HST.
 for(let rowEnd=end;rowEnd>now;rowEnd-=day){
  const start=Math.max(now,rowEnd-day)
  const cumProb=p(now,rowEnd)
  rows.unshift({start,end:rowEnd,dayProb:cumProb-p(now,start),cumProb})
 }
 return rows
}
export function peakDay(anchor:typeof saved,now:number){
 const rows=dailyBreakdown(anchor,now)
 return rows.length?rows.reduce((best,row)=>row.dayProb>best.dayProb?row:best):undefined
}
export function quantile(q:number,anchor=saved,fromTime=landmark){
 if(!(q>0&&q<100))throw new RangeError('Expected a percentile between 0 and 100')
 const p=model(anchor)
 // The chart ends Jan 6, but conditional probability extends beyond it.
 let a=fromTime,b=Math.max(end,fromTime+day)
 while(p(fromTime,b)<q)b+=b-fromTime
 for(let i=0;i<45;i++){const t=(a+b)/2;if(p(fromTime,t)<q)a=t;else b=t}
 return Math.max(fromTime,Math.round(a/60000)*60000)
}
export function windows(anchor=saved,fromTime=landmark){
 return [50,80,95].map(v=>[v,quantile((100-v)/2,anchor,fromTime),quantile((100+v)/2,anchor,fromTime)])
}
export function interpret(body:string,time:number,type:string,now:number){
 const s=body.toLowerCase().replace(/\s+/g,' ')
 const match=s.match(/\buwd\b[^.!?]{0,100}?(?:\d+\.\d+[^.!?]{0,110}?)?(?:total of |recovered |regained )(\d+(?:\.\d+)?) (?:microradians?|[µμ]rad)\b[^.]{0,80}since (?:the )?(?:end of )?episode 58\b/)
 const r=Number(match?.[1])
 const anchor=type==='DU'&&time>=issue&&time<=now&&now-time<=30*hour&&r>0&&r<100?{time,r}:saved
 const event=episodeStatus(s)
 return {anchor,status:event==='ENDED'?'Episode 59 ended':event==='STARTED'?'Episode 59 underway':''}
}
