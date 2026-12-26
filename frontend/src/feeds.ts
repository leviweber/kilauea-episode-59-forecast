import {useHans} from './useHans'
import {useState,useEffect} from 'react'
import {issue,interpret,saved,hour} from './model'
export const usgs='https://volcanoes.usgs.gov'
const hans=usgs+'/hans-public/'
export const fallback={title:'Daily Update',time:issue,url:hans+'notice/DOI-USGS-HVO-2026-12-26T18:45:15+00:00',level:'ADVISORY',color:'YELLOW',anchor:saved,status:'',offline:true,paused:true,saved:true,pending:false}
export type Item={title:string,time:number,url:string,source?:string,synopsis?:string}
export function useFeeds(tick:number){
 const request=useHans()
 const [listStale,markStale]=useState(false)
 const [notice,set]=useState({...fallback,pending:true}),[list,update]=useState<Item[]>([])
 useEffect(()=>{
  let active=true
  async function get(path:string){
   const r=await fetch(hans+'api/'+path,{cache:'no-store',signal:AbortSignal.timeout(12000)})
   if(!r.ok)throw Error()
   return r.json()
  }
  const backend=Promise.race([
   Promise.resolve().then(request).catch(()=>null),
   new Promise(resolve=>setTimeout(()=>resolve(null),10000))
  ])
  async function load(key:string,path:string,accept:(data:any,stale:boolean)=>void){
   const result:any=await backend
   if(!active)return
   try{
    const payload=result?.data??result
    if(payload?.[key]==null)throw Error()
    accept(payload[key],Boolean(payload.stale)||payload.source==='usgs-last-good')
   }
   catch{accept(await get(path),false)}
  }
  load('newest','volcano/newestForVolcano/332010',(n,stale)=>{
   const time=Number(n.sent_unixtime)*1000,now=Date.now()
   if(!(time>=issue&&time<=now)||!n.noticeHtml||!n.noticeHighestAlertLevel||!n.noticeHighestColorCode)throw Error()
   const text=new DOMParser().parseFromString(n.noticeHtml.replace(/<br\s*\/?>|<\/p>/gi,' '),'text/html').body.textContent||''
   const id=n.noticeIdentifier||n.noticeId
   if(!id)throw Error()
   if(active)set({...interpret(text,time,n.noticeTypeCd,now),time,title:String(n.noticeTitle||'HVO notice'),level:String(n.noticeHighestAlertLevel),color:String(n.noticeHighestColorCode),url:hans+'notice/'+id,paused:/summit eruption[^.]{0,65}is paused/i.test(text),offline:stale||now-time>30*hour,saved:false,pending:false})
  }).catch(()=>{if(active)set(prev=>({...prev,pending:false,offline:true}))})
  load('recent','notice/recent/hvo/7',(rows,stale)=>{
   const summary=(n:any)=>{
    const notice=Array.isArray(n)?n[0]:n?.notice??n
    const clean=(value:unknown)=>typeof value==='string'?new DOMParser().parseFromString(value.replace(/<[^>]*>/g,' '),'text/html').body.textContent?.replace(/\s+/g,' ').trim():''
    const explicit=[notice?.noticeSynopsis,notice?.synopsis,notice?.notice_synopsis].map(clean).find(Boolean)
    const body=clean(notice?.noticeHtml??notice?.notice_html)
    const text=explicit||body?.match(/\b(?:Synopsis|Activity Summary|Current Conditions)\s*:\s*(.+)/i)?.[1]
    return text?.split(/(?<=\.) /)[0]?.trim()||undefined
   }
   const items=rows.filter((n:any)=>n.notice_url?.startsWith(hans+'notice/')&&+n.sent_unixtime&&n.notice_type_title).map((n:any)=>({synopsis:summary(n),detail:n.notice_data,title:String(n.notice_type_title),url:n.notice_url,time:n.sent_unixtime*1000}))
   if(!items.length)throw Error()
   const latest=items.sort((a:Item,b:Item)=>b.time-a.time).slice(0,6)
   if(!active)return
   markStale(stale)
   update(old=>latest.map((item:Item)=>item.synopsis?item:{...item,synopsis:old.find(row=>row.url===item.url)?.synopsis}))
   latest.forEach(async (item:Item & {detail?:string})=>{
    if(item.synopsis||typeof item.detail!=='string'||!item.detail.startsWith(hans+'api/notice/getNotice/'))return
    const data=await get(item.detail.slice((hans+'api/').length)).catch(()=>null)
    const synopsis=summary(data)
    if(active&&synopsis)update(old=>old.map(row=>row.url===item.url?{...row,synopsis}:row))
   })
  }).catch(()=>{if(active)markStale(true)})
  return ()=>{active=false}
 },[tick])
 return {notice,list,listStale}
}
