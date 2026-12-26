import {Bar, BarChart, XAxis, YAxis} from 'recharts'
import {ExternalLink} from 'lucide-react'
export const Out=()=> <ExternalLink size={14} aria-hidden="true"/>
export function Score({value}:{value:number}){
 return <span className="score" aria-hidden="true"><BarChart layout="vertical" width={100} height={10} data={[{value}]} margin={{top:0,right:0,left:0,bottom:0}}>
 <YAxis hide type="category"/><XAxis hide type="number" domain={[0,7]}/><Bar dataKey="value" fill="#31827b" radius={3} isAnimationActive={false}/>
 </BarChart></span>
}
