import {useEffect,useState} from 'react'

export function useRefresh(interval:number){
 const [tick,setTick]=useState(Date.now)
 useEffect(()=>{
  const refresh=()=>setTick(Date.now())
  const resume=()=>{if(document.visibilityState==='visible')refresh()}
  const timer=setInterval(refresh,interval)
  document.addEventListener('visibilitychange',resume)
  return ()=>{
   clearInterval(timer)
   document.removeEventListener('visibilitychange',resume)
  }
 },[interval])
 return tick
}
