// Same-origin replacement for the Retool getHans query.
// Returns a function resolving to {newest, recent} (plus server metadata).
export function useHans(){
 return async ()=>{
  const r=await fetch('/api/hans',{cache:'no-store',headers:{Accept:'application/json'},signal:AbortSignal.timeout(12000)})
  if(!r.ok)throw Error('HANS backend unavailable: '+r.status)
  return r.json()
 }
}
