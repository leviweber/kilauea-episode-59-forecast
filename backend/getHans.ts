export default async function getHans({params,user}:{params:unknown,user:unknown}){
 async function read(path:string){
  const response=await fetch('https://volcanoes.usgs.gov/hans-public/api/'+path,{signal:AbortSignal.timeout(8000)})
  if(!response.ok)throw Error('HANS unavailable')
  return response.json()
 }
 const [newest,recent]=await Promise.all([
  read('volcano/newestForVolcano/332010').catch(()=>null),
  read('notice/recent/hvo/7').catch(()=>null)
 ])
 return {newest,recent}
}
