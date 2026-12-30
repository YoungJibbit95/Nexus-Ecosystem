import React, {useId,createContext,useContext,useEffect,useRef,useState} from 'react'
import {interpolate} from 'remotion/no-react'

// Load only Remotion's interpolation core in this on-demand React chunk.
// Use a damped step response with zero initial velocity for arrival badges.
// Frame zero starts when Nexus enters a new phase. No timed state changes.
const Frame=createContext(0)
const ArtworkId=createContext('nx-setup-')
const fps=30
const cyan='#66eaff', green='#71ffd0', lilac='#dda2ff'
const clamp={extrapolateLeft:'clamp',extrapolateRight:'clamp'} as const
const smooth={...clamp,easing:(t:number)=>1-(1-t)**3}
const settle=(t:number)=>1-Math.exp(-10*t)*(Math.cos(13*t)+(10/13)*Math.sin(13*t))
function Material(){
 const idPrefix=useContext(ArtworkId)
 return <defs>
  <linearGradient id={idPrefix+'glass'} x2=".28" y2="1"><stop stopColor="#285877"/><stop offset=".44" stopColor="#112c49"/><stop offset="1" stopColor="#080e24"/></linearGradient>
  <linearGradient id={idPrefix+'cloud'} x1=".1" y1="0" x2=".76" y2="1"><stop stopColor="#ecffff"/><stop offset=".27" stopColor="#91f6ff"/><stop offset=".68" stopColor="#40bcf4"/><stop offset="1" stopColor="#155aea"/></linearGradient>
  <linearGradient id={idPrefix+'prism'} x2=".8" y2="1"><stop stopColor="white"/><stop offset=".36" stopColor="#f8cfff"/><stop offset=".6" stopColor="#b583ff"/><stop offset=".99" stopColor="#824cf6"/></linearGradient>
  <linearGradient id={idPrefix+'stripe'}><stop stopColor="#155e8c"/><stop offset=".5" stopColor="#7eeaff"/><stop offset="1" stopColor="#8756fa"/></linearGradient>
  {[[cyan,'ice'],[lilac,'violet'],[green,'mint']].map(([color,id])=><radialGradient id={idPrefix+id} key={id}><stop stopColor={color} stopOpacity=".48"/><stop offset=".5" stopColor={color} stopOpacity=".16"/><stop offset="1" stopColor={color} stopOpacity="0"/></radialGradient>)}
  <pattern id={idPrefix+'grid'} width="21" height="21" patternUnits="userSpaceOnUse"><circle cx="10" cy="10" r="1.3" fill="#9adfff" opacity=".22"/></pattern>
 </defs>
}

function Device({scan}){
 const idPrefix=useContext(ArtworkId)
 const frame=useContext(Frame)
 return <g>
  <rect x="-44" y="-58" width="81" height="127" rx="18" fill="#060f22" stroke="#38799f" strokeWidth="3"/>
  <rect x="-39" y="-63" width="81" height="127" rx="18" fill={'url(#'+idPrefix+'glass)'} stroke="#a3e8ff" strokeWidth="3"/>
  <rect x="-12" y="-55" width="28" height="6" rx="3" fill="#061122"/>
  <g stroke={cyan} strokeWidth="3.3" strokeLinejoin="round" strokeLinecap="round" fill="none">
   <path d="M-19 -18 L1 -28 L22 -18 L1 -8 Z M-19 -8 L1 2 L22 -8 M-19 2 L1 12 L22 2"/>
  </g>
  {[24,34,44].map((y,i)=><rect key={y} x="-20" y={y} width={i===2?24:42} height="4" rx="2" fill={i?'#488caa':'#72ddf0'} />)}
  {scan&&<g transform={'translate(0 '+interpolate(frame%fps,[0,fps],[-48,48],clamp)+')'}>
   <ellipse rx="68" ry="17" fill={'url(#'+idPrefix+'ice)'}/><rect x="-48" y="-2" width="96" height="4" rx="2" fill="#e1ffff"/>
  </g>}
 </g>
}
function Cloud({active}){
 const idPrefix=useContext(ArtworkId)
 const frame=useContext(Frame)
 const y=active?Math.sin(frame/fps*Math.PI*2)*4:0
 return <g transform={'translate(0 '+y+')'}>
  <ellipse cx="0" cy="54" rx="58" ry="5" fill="#001426" opacity=".48"/>
  <path d="M-38 42a28 28 0 0 1-3-56a41 41 0 0 1 78-2a29 29 0 1 1 1 58Z" fill="#0f56c8" stroke="#7eaafa" strokeWidth="2"/>
  <path d="M-38 34 A28 28 0 0 1 -41 -22 A41 41 0 0 1 37 -24 A29 29 0 1 1 38 34 Z" fill={'url(#'+idPrefix+'cloud)'} stroke="#bcefff" strokeWidth="2.4"/>
  <path d="M-59 2q2-17 20-18q4-1 6-7q13-34 47-20" stroke="#fff" strokeWidth="4" opacity=".7" fill="none" strokeLinecap="round"/>
  <path d="M-52 28q72 4 107-32q6 17-11 27q-11 6-22 6" fill="#1472e2" opacity=".36"/>
 </g>
}
function Star({active}){
 const idPrefix=useContext(ArtworkId)
 const frame=useContext(Frame)
 const t=interpolate(frame,[0,1.1*fps],[-18,0],smooth)
 return <g transform={'rotate('+(active?t:0)+')'}>
  <g transform="translate(-5 5)" fill="#7643ab"><path d="M0 -63 Q6 -9 55 0 Q7 7 0 61 Q-7 7 -55 0 Q-7 -8 0 -63"/></g>
  <path d="M0 -63 Q6 -9 55 0 Q7 7 0 61 Q-7 7 -55 0 Q-7 -8 0 -63" stroke="#efd6ff" strokeWidth="2.5" fill={'url(#'+idPrefix+'prism)'}/>
  <path d="M0-50L2 0L45 0Q7-5 0-50M0 49L-1 1L-42 0Q-5 8 0 49" fill="#fff" opacity=".58"/>
  <path d="M44 -61Q47-45 60-43Q48-41 44-25Q42-41 29-43Q42-45 44-61" fill="#ffeaff"/>
 </g>
}
function Node({x,active,ready,burst,dim=false,locked=false,children,label,purple=false}){
 const idPrefix=useContext(ArtworkId)
 const frame=useContext(Frame)
 const time=frame/fps
 const emphasis=active||burst
 const k=emphasis?interpolate(frame,[0,fps],[0,1],{...clamp,easing:settle}):1
 const bloom=interpolate(frame,[0,.15*fps,.94*fps],[0,1,0],clamp)
 const color=ready?green:purple?lilac:cyan
 return <g transform={'translate('+x+' 111)'}>
  <circle r={emphasis?102+16*bloom:91} fill={ready?'url(#'+idPrefix+'mint)':purple?'url(#'+idPrefix+'violet)':'url(#'+idPrefix+'ice)'} opacity={dim ? .24 : .91}/>
  <g opacity={dim ? .4 : 1}>
   <ellipse rx="83" ry="55" transform="rotate(-36)" stroke={color} opacity=".22" fill="none" strokeWidth="1.6"/>
   {emphasis&&<g transform={'rotate('+(-36+180*time)+')'}><circle r="82" strokeDasharray="1 13.31" strokeLinecap="round" strokeWidth="3" stroke={color} fill="none" opacity=".48"/></g>}
   <g transform={'scale('+(.84+k*.16)+')'}>{children}</g>
  </g>
  {burst&&<g opacity={bloom}>{Array.from({length:11},(_,i)=><g key={i} transform={'rotate('+(i*360/11)+')'}><rect x="-2.7" y={-56-42*interpolate(frame,[0,.78*fps],[0,1],smooth)} rx="2.7" width="5.4" height={i%2===0?10:6} fill={i%2?color:'white'}/></g>)}</g>}
  {(ready||locked)&&<g transform={'translate(44 43) scale('+(burst?k:1)+')'}>
   <circle r="20" fill="#0c2332" stroke={ready?green:'#adc6e1'} strokeWidth="2.6"/>
   {ready?<path d="M-9 0l6 6 13-13" fill="none" stroke={green} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"/>:<path d="M-7 0h14v10h-14ZM-5 0v-5a5 5 0 0 1 10 0v5" fill="none" stroke="#e0e6f4" strokeWidth="2.6"/>}
  </g>}
  <text y="118" fill={dim?'#acbad0':ready?'#baf8df':'#e9f9ff'} textAnchor="middle" fontFamily="Segoe UI, sans-serif" fontSize="27" fontWeight="550">{label}</text>
 </g>
}
function Pathway({x,on,flow,paused=false}){
 const idPrefix=useContext(ArtworkId)
 const frame=useContext(Frame)
 return <g transform={'translate('+x+' 110)'}>
  <path d="M0 0H107" fill="none" stroke={on?'url(#'+idPrefix+'stripe)':'#648db0'} strokeOpacity={on ? .94 : .54} strokeWidth={on?4:3} strokeDasharray={on?undefined:'5 8'}/>
  {paused&&<g transform="translate(53 0)"><circle r="19" fill="#402a15" stroke="#f0be65" strokeWidth="2"/><path d="M-5 -7v14M5 -7v14" stroke="#fcce72" strokeWidth="4"/></g>}
  {flow&&[0,.5].map((shift,i)=>{
   const p=(frame/fps+shift)%1
   const dy=Math.sin(p*Math.PI)*-30
   const alpha=interpolate(p,[0,.15,.78,1],[0,1,1,0],clamp)
   return <g key={i} opacity={alpha} transform={'translate('+(p*138-15)+' '+dy+') rotate('+(p-.5)*53+')'}>
    <circle r="37" fill={'url(#'+idPrefix+'ice)'}/>
    {flow==='sync'?<g><rect x="-14" y="-19" width="28" height="38" rx="6" fill={i?'#ddd1ff':'#b0f2ff'}/><path d="M-7 -8h14M-7 0h14M-7 8h7" stroke="#315392" strokeWidth="3" strokeLinecap="round"/></g>:<path d="M-17 1l14-17 17 17-17 16z" fill="#dabfff" stroke="#fff" strokeWidth="2"/>}
   </g>
  })}
 </g>
}
function Artwork({state,agent,synced,linked}){
 const idPrefix=useContext(ArtworkId)
 const step=['choose','login','offline'].includes(state)?0:linked?3:synced?2:1
 const scanning=state==='check'
 const syncing=state==='sync'
 const verifying=state==='verify'
 const paused=['pause','offline'].includes(state)
 return <svg style={{display:"block",width:"100%",height:"auto"}} viewBox={agent?'0 0 680 258':'0 0 430 258'} xmlns="http://www.w3.org/2000/svg" data-phase={state}>
  <Material/>
  <rect x="0" y="12" width="680" height="169" fill={'url(#'+idPrefix+'grid)'}/>
  <Pathway x={157} on={synced} flow={syncing?'sync':''} paused={paused}/>
  {agent&&<Pathway x={416} on={linked} flow={verifying?'verify':''}/>}
  <Node x={88} ready={step>=1&&!scanning} label="Gerät" active={scanning||step===0} burst={state==='preview'}>
   <Device scan={scanning}/>
  </Node>
  <Node x={340} ready={synced} label="Cloud" dim={!synced&&!syncing&&!paused&&state!=='preview'} active={syncing} burst={['rights','synced'].includes(state)}>
   <Cloud active={syncing}/>
  </Node>
  {agent&&<Node x={592} ready={linked} label="ChatGPT" purple dim={step<2||(state==='synced')} locked={!linked} active={step===2&&!(state==='synced')} burst={state==='ready'}>
   <Star active={verifying||state==='ready'}/>
  </Node>}
 </svg>

}

// Pass the confirmed sync and permission states from the host, never infer
// them from an animation. Move the frame clock only while the scene is visible.
function MotionClock({phase,children}){
 const ref=useRef<HTMLDivElement>(null)
 const [frame,setFrame]=useState(0)
 useEffect(()=>{
  const reduce=window.matchMedia('(prefers-reduced-motion: reduce)')
  const repeat=['check','verify','sync'].includes(phase)
  let visible=false,handle=0,previous=0,seconds=0,last=-1
  function tick(now:number){
   if(previous) seconds+=Math.min(.08,(now-previous)/1000)
   previous=now
   const frame=Math.floor(seconds*fps)
   if(frame!==last){last=frame;setFrame(frame)}
   if(repeat||seconds<1.6)handle=requestAnimationFrame(tick)
  }
  function update(){
   cancelAnimationFrame(handle)
   previous=0
   if(reduce.matches){setFrame(Math.round(fps*1.7));return}
   if(!document.hidden&&visible)handle=requestAnimationFrame(tick)
  }
  if(!ref.current || typeof IntersectionObserver==='undefined'){setFrame(48);return}
  const obs=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;update()})
  obs.observe(ref.current)
  document.addEventListener('visibilitychange',update)
  reduce.addEventListener('change',update)
  return ()=>{obs.disconnect();cancelAnimationFrame(handle);document.removeEventListener('visibilitychange',update);reduce.removeEventListener('change',update)}
 },[phase])
 return <div aria-hidden="true" ref={ref} style={{width:'100%',pointerEvents:'none'}}><Frame.Provider value={frame}>{children}</Frame.Provider></div>
}

export default function SetupArt({phase,agent,synced,linked}:import('./SetupMotion').MotionProps){
 const prefix=useId().replace(/[^a-zA-Z0-9_-]/g,'')
 return <ArtworkId.Provider value={'nx-setup-'+prefix+'-'}>
   <React.Fragment key={phase}><MotionClock phase={phase}>
     <Artwork state={phase} agent={agent} synced={synced} linked={linked}/>
   </MotionClock></React.Fragment>
 </ArtworkId.Provider>
}
