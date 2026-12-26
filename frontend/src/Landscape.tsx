export function Landscape(){
 return <svg className="land" viewBox="0 0 900 340" preserveAspectRatio="xMaxYMax slice" aria-hidden="true">
 <defs>
 <radialGradient id="sun"><stop stopColor="#ffb34e"/><stop offset=".22" stopColor="#d95a29"/><stop offset=".58" stopColor="#79382d"/><stop offset="1" stopColor="#18222c" stopOpacity="0"/></radialGradient>
 <linearGradient id="fade"><stop stopColor="#131e28"/><stop offset=".65" stopColor="#131e28" stopOpacity="0"/></linearGradient>
 <linearGradient id="smoke" x2="0" y2="1"><stop stopColor="#644346" stopOpacity="0"/><stop offset="1" stopColor="#ff9952" stopOpacity=".65"/></linearGradient>
 <filter id="blur"><feGaussianBlur stdDeviation="8"/></filter></defs>
 <ellipse cx="610" cy="205" rx="405" ry="232" fill="url(#sun)"/>
 {Array.from({length:100},(_,i)=><circle key={i} cx={(i*433)%904} cy={(i*i*79)%184} r={i%4===0?1:.55} fill="#ffe2bd" opacity=".55"/>)}
 <path fill="url(#smoke)" filter="url(#blur)" d="M580 187Q514 158 563 134Q599 121 555 107Q457 80 489 42Q391 6 327 2H772Q819 59 713 66Q699 105 633 108Q677 140 612 154L632 191Z"/>
 <path fill="#603638" d="M0 190L380 198L435 181L480 191L601 188L725 184L799 164L843 174L900 154V340H0Z"/>
 <path fill="#352d34" d="M0 224L394 199L458 205L511 193L559 196L650 188L717 200L785 186L809 189L900 172V340H0Z"/>
 <path fill="#1b222c" d="M0 250L356 234L441 220L489 204L518 202L561 182L585 184L605 188L642 178L672 187L693 189L738 211L786 214L900 242V340H0Z"/>
 <path fill="#ff7037" d="M431 225L511 201L561 181L592 184L609 185L642 177L675 187L648 182L626 189L651 198L657 209L704 231L650 211L644 200L610 190L581 189L541 202L565 190L526 203Z"/>
 <path fill="#ffd482" d="M536 193L562 182L609 186L642 178L616 188L578 187L552 190Z"/>
 <path fill="none" stroke="#dc582b" strokeWidth="2" d="M579 187L548 205L519 211L505 225L455 244M640 181L672 199L700 205L737 223M598 187L593 201L568 221L570 226L554 241"/>
 <path fill="#101923" d="M0 223L311 209L440 241L512 233L592 254L731 220L762 225L803 208L834 209L900 187V340H0Z"/>
 <path fill="#222a32" d="M440 270L533 240L604 255L730 221L763 226L834 209L900 187L831 217L794 222L753 242L702 239L590 275Z"/>
 <rect width="900" height="340" fill="url(#fade)"/></svg>
}
