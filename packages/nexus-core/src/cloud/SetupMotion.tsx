import React, {lazy,Suspense} from 'react'

export type Phase='choose'|'login'|'check'|'preview'|'sync'|'pause'|'offline'|'synced'|'rights'|'verify'|'ready'
export type MotionProps={phase:Phase,agent?:boolean,synced?:boolean,linked?:boolean}

// Local-only workspaces never pay the cost of loading the motion library.
// A blocked lazy chunk must never block sign-in or consent.
const Art=lazy(()=>import('./SetupArt').catch(()=>({default:()=>null})))

export function SetupMotion({phase,agent=false,synced=false,linked=false}:MotionProps){
  return <div aria-hidden="true" className="nxb-motion" style={{
    width:'100%',maxWidth:agent?318:196,aspectRatio:agent?'680/258':'430/258',
    margin:'0 auto',pointerEvents:'none',contain:'layout paint',
  }}>
    <Suspense fallback={null}><Art phase={phase} agent={agent} synced={synced} linked={linked}/></Suspense>
  </div>
}
