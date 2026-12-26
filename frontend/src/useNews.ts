import {useEffect,useState} from 'react'
import type {Item} from './feeds'

async function getNews(){
 const r=await fetch('/api/news',{cache:'no-store',headers:{Accept:'application/json'},signal:AbortSignal.timeout(15000)})
 if(!r.ok)throw Error('News backend unavailable: '+r.status)
 return r.json()
}

export function useNews(tick:number){
 const [data,set]=useState<{items:Item[],failed:number,stale?:boolean}>()
 useEffect(()=>{
  let active=true
  const unavailable={items:[],failed:2}
  const failed=()=>set(prev=>prev?.items.length?{...prev,failed:2,stale:true}:unavailable)
  async function refresh(){
   try{
    const result=await getNews()
    if(!Array.isArray(result?.items)||!result.items.every((item:Item)=>item&&typeof item.title==='string'&&Number.isFinite(item.time)&&/^https:\/\//.test(item.url)))throw Error()
    if(active){if(result.failed===2||(result.failed&&result.items.length===0))failed();else set(result)}
   }catch{if(active)failed()}
  }
  refresh()
  return ()=>{active=false}
 },[tick])
 return data
}
