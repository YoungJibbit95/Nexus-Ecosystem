import React from 'react'
import { Glyph } from './CloudGuide'
export function LinkPath({step,agent=true}:{step:0|1|2|3,agent?:boolean}) {
  const stages=agent?['Konto','Workspace','ChatGPT']:['Konto','Workspace']
  return <ol className="nxb-path" aria-label="Einrichtung">
    {stages.map((title,i)=>
      <li key={title} aria-current={i===step?'step':undefined} data-done={i<step}>
        <span>{i<step?<Glyph name="check" size={14}/>:i+1}</span>{title}
      </li>)}
  </ol>
}
