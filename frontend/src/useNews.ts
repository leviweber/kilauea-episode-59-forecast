import {useEffect,useState} from 'react'
import type {Item} from './feeds'

async function getNews(){
 const r=await fetch('/api/news',{cache:'no-store',headers:{Accept:'application/json'},signal:AbortSignal.timeout(15000)})
 if(!r.ok)throw Error('News backend unavailable: '+r.status)
 return r.json()
}

export function useNews(tick:number){
 const [data,set]=useState<{items:Item[],failed:number}>()
 useEffect(()=>{
  let active=true
  const unavailable={items:[],failed:2}
  const timer=setTimeout(()=>{if(active)set(unavailable)},15000)
  async function refresh(){
   try{
    const result=await getNews()
    if(!Array.isArray(result?.items)||!result.items.every((item:Item)=>item&&typeof item.title==='string'&&Number.isFinite(item.time)&&/^https:\/\//.test(item.url)))throw Error()
    if(active)set(result)
   }catch{if(active)set(unavailable)}
   finally{clearTimeout(timer)}
  }
  refresh()
  return ()=>{active=false;clearTimeout(timer)}
 },[tick])
 return data
}
