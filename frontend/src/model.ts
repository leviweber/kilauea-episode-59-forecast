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
export function quantile(q:number){
 let a=landmark,b=end
 const p=model()
 for(let i=0;i<45;i++){const t=(a+b)/2;if(p(landmark,t)<q)a=t;else b=t}
 return Math.round(a/60000)*60000
}
export const windows=[50,80,95].map(v=>[v,quantile((100-v)/2),quantile((100+v)/2)])
export function interpret(body:string,time:number,type:string,now:number){
 const s=body.toLowerCase().replace(/\s+/g,' ')
 const match=s.match(/\buwd\b[^.!?]{0,100}?(?:\d+\.\d+[^.!?]{0,110}?)?(?:total of |recovered |regained )(\d+(?:\.\d+)?) (?:microradians?|[µμ]rad)\b[^.]{0,80}since (?:the )?(?:end of )?episode 58\b/)
 const r=Number(match?.[1])
 const anchor=type==='DU'&&time>=issue&&time<=now&&now-time<=30*hour&&r>0&&r<100?{time,r}:saved
 // Reject hypothetical / future / negated sentences. "when" only disqualifies a sentence if it comes before
 // "episode 59" (e.g. "when Episode 59 begins"); "Episode 59 began at 3:12 AM when fountains started" is factual.
 const hypothetical=/\b(if|forecast\w*|likely|not|may|might|could|would|will|expected|anticipated|possible|possibly|whether|should|unlikely|yet|once|unless|never|hasn’t|hasn't|haven’t|haven't|isn’t|isn't|won’t|won't|didn’t|didn't)\b/
 const lines=s.split(/[.!?;]+/).filter(l=>!hypothetical.test(l)&&!/\bwhen\b.*\bepisode 59\b/.test(l))
 const ended=lines.some(l=>/episode 59 (?:of [^,]{1,70}? )?(?:has |is )?(ended|over|ceased|concluded)\b/.test(l))
 const onset=/(?:began|begun|started|underway|ongoing|in progress|commenced|resumed|occurring)\b/.source
 const began=lines.some(l=>new RegExp('episode 59 (?:of [^,]{1,70}? )?(?:(?:lava )?(?:fountaining|fountains|eruptive activity|activity|eruption) )?(?:has |have |is |are )?'+onset).test(l)
  ||/\bepisode 59\b/.test(l)&&/\b(?:lava )?fountain(?:ing|s) (?:has |have |is |are )?(?:began|begun|started|resumed|underway|occurring)\b/.test(l))
 return {anchor,status:ended?'Episode 59 ended':began?'Episode 59 underway':''}
}
