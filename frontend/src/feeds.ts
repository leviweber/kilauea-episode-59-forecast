import {useHans} from './useHans'
import {useState,useEffect} from 'react'
import {issue,interpret,saved,hour} from './model'
export const usgs='https://volcanoes.usgs.gov'
const hans=usgs+'/hans-public/'
export const fallback={title:'Daily Update',time:issue,url:hans+'notice/DOI-USGS-HVO-2026-12-26T18:45:15+00:00',level:'ADVISORY',color:'YELLOW',anchor:saved,status:'',offline:true,paused:true,saved:true,pending:false}
export type Item={title:string,time:number,url:string,source?:string,synopsis?:string}
export function useFeeds(tick:number){
 const request=useHans()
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
  async function load(key:string,path:string,accept:(data:any)=>void){
   const result:any=await backend
   if(!active)return
   try{
    const payload=result?.data??result
    if(payload?.[key]==null)throw Error()
    accept(payload[key])
   }
   catch{accept(await get(path))}
  }
  load('newest','volcano/newestForVolcano/332010',n=>{
   const time=Number(n.sent_unixtime)*1000,now=Date.now()
   if(!(time>=issue&&time<=now)||!n.noticeHtml||!n.noticeHighestAlertLevel||!n.noticeHighestColorCode)throw Error()
   const text=new DOMParser().parseFromString(n.noticeHtml.replace(/<br\s*\/?>|<\/p>/gi,' '),'text/html').body.textContent||''
   const id=n.noticeIdentifier||n.noticeId
   if(!id)throw Error()
   if(active)set({...interpret(text,time,n.noticeTypeCd,now),time,title:String(n.noticeTitle||'HVO notice'),level:String(n.noticeHighestAlertLevel),color:String(n.noticeHighestColorCode),url:hans+'notice/'+id,paused:/summit eruption[^.]{0,65}is paused/i.test(text),offline:now-time>30*hour,saved:false,pending:false})
  }).catch(()=>{if(active)set(prev=>({...fallback,status:prev.status}))})
  load('recent','notice/recent/hvo/7',rows=>{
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
   update(latest)
   latest.forEach(async (item:Item & {detail?:string})=>{
    if(item.synopsis||typeof item.detail!=='string'||!item.detail.startsWith(hans+'api/notice/getNotice/'))return
    const data=await get(item.detail.slice((hans+'api/').length)).catch(()=>null)
    const synopsis=summary(data)
    if(active&&synopsis)update(old=>old.map(row=>row===item?{...row,synopsis}:row))
   })
  }).catch(()=>{if(active)update([])})
  return ()=>{active=false}
 },[tick])
 return {notice,list}
}
