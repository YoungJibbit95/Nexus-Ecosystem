import { openAgentStudio } from '@nexus/core/devtools/studioBridge'
import { PanelsTopLeft } from 'lucide-react'
import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react'
import { Copy, Check, RefreshCw, Play, Code2, Calculator, FolderOpen, Monitor, Tablet, Smartphone, Download, Trash2, Edit3, MoreVertical, Layout, Sliders, Save } from 'lucide-react'
import {
  DEFAULT_DEVTOOLS_WEB_FILES,
  extractDevToolsCodeBundles,
  formatDevToolsArtifactKind,
  toExecutableDevToolsHtml,
  type DevToolsArtifact,
  type DevToolsArtifactKind,
  type DevToolsBuilderSubTab,
  type DevToolsFsFile,
} from '@nexus/core/devtools'
import { Glass } from '../components/Glass'
import './devtools/mobile.css'
import { writeClipboardTextSafely } from '@nexus/core/canvas/markdownSafety'
import { MobileSheet, MobileViewHeader } from '../components/mobile/MobileViewContract'
import { useTheme } from '../store/themeStore'
import { hexToRgb } from '../lib/utils'
import { useMobile } from '../lib/useMobile'
import { VisualBuilder } from './devtools/VisualBuilder'
import { DevToolsArtifactLibraryPanel } from './devtools/DevToolsArtifactLibraryPanel'
import { useDevToolsArtifactLibrary } from './devtools/useDevToolsArtifactLibrary'
import { DevToolsCalculatorSection } from './devtools/DevToolsCalculatorSection'

// ── useCopy ────────────────────────────────────────────────────────────────
function useCopy() {
  const [k, setK] = useState<string|null>(null)

  const copy = async (text: string, key: string) => {
    if (await writeClipboardTextSafely(text)) {
      setK(key)
      setTimeout(() => setK(null), 1600)
    }
  }
  return { copy, copied: k }
}

// ── Code editor textarea ────────────────────────────────────────────────────
function CodePane({ file, onChange }: { file: DevToolsFsFile; onChange: (v:string)=>void }) {
  return <div className="nd-code">
    <strong>{file.name}</strong>
    <textarea key={file.id} value={file.content} onChange={event => onChange(event.target.value)} aria-label={'Quelltext ' + file.name}
      spellCheck={false} autoCorrect="off" autoCapitalize="off" autoComplete="off" />
  </div>
}

// ── File tree ───────────────────────────────────────────────────────────────
function FileTree({ files, activeId, onSelect, onNew, onDelete, onRename, isMobile }: {
  files: DevToolsFsFile[]; activeId: string; onSelect: (id:string)=>void
  onNew: (type:'html'|'css'|'js')=>void; onDelete: (id:string)=>void; onRename: (id:string,name:string)=>void
  isMobile?: boolean
}) {
  const t = useTheme()
  const rgb = hexToRgb(t.accent)
  const [renaming, setRenaming] = useState<string|null>(null)
  const [menu, setMenu] = useState<string|null>(null)
  const EXT_COLORS: Record<string,string> = { html:'#f97316', css:'#a78bfa', js:'#fbbf24', ts:'#60a5fa', md:'#34d399' }

  return (
    <div style={{ display:'flex', flexDirection:'column', height:'100%', overflow:'hidden' }}>
      <div style={{ padding:'10px 10px 6px', display:'flex', alignItems:'center', justifyContent:'space-between', flexShrink:0 }}>
        <span style={{ fontSize:13, fontWeight:600 }}>Neu</span>
        <div style={{ display:'flex', gap:2 }}>
          {(['html','css','js'] as const).map(type => (
            <button key={type} onClick={()=>onNew(type)} aria-label={type.toUpperCase() + " anlegen"}
              style={{ padding:'3px 6px', borderRadius:5, border:`1px solid ${EXT_COLORS[type]}33`, background:`${EXT_COLORS[type]}11`, cursor:'pointer', fontSize:9, fontWeight:800, color:EXT_COLORS[type] }}>
              +{type}
            </button>
          ))}
        </div>
      </div>
      <div style={{ flex:1, overflowY:'auto', padding:'2px 6px' }}>
        {files.map(file => {
          const isActive = file.id === activeId
          const extColor = EXT_COLORS[file.type] || '#888'
          return (
            <div key={file.id} style={{ position:'relative' }}>
              {renaming === file.id ? (
                <input autoFocus defaultValue={file.name} aria-label="Dateiname"
                  onBlur={e => { onRename(file.id, e.target.value); setRenaming(null) }}
                  onKeyDown={e => { if(e.key==='Enter'){onRename(file.id,(e.target as any).value);setRenaming(null)} if(e.key==='Escape')setRenaming(null) }}
                  style={{ width:'100%', padding:'5px 8px', borderRadius:7, background:'rgba(255,255,255,0.1)', border:`1px solid ${t.accent}`, outline:'none', fontSize:12, color:'inherit' }}/>
              ) : (
                <div
                  className="nx-surface-row"
                  data-active={isActive ? 'true' : 'false'}
                  style={{ display:'flex', alignItems:'center', gap:8, padding:'6px 8px', borderRadius:8, cursor:'pointer', background:isActive?`rgba(${rgb},0.12)`:'transparent', border:isActive?`1px solid rgba(${rgb},0.2)`:'1px solid transparent', marginBottom:2, ['--nx-row-hover-bg' as any]:'rgba(255,255,255,0.05)' }}>
                  <button className="nd-file" aria-pressed={isActive} onClick={() => onSelect(file.id)}>
                    <small style={{color:extColor}}>{file.type}</small><span>{file.name}</span>
                  </button>
                  {isMobile ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <button
                        aria-label={file.name + " umbenennen"} onClick={() => setRenaming(file.id)}
                        className="nx-interactive nx-bounce-target nx-icon-fade"
                        style={{ background:'none', border:'none', ['--nx-idle-opacity' as any]:0.28, padding:'1px 3px', color:'inherit', display:'flex', alignItems:'center', borderRadius:4 }}
                      >
                        <Edit3 size={18}/>
                      </button>
                      <button
                        disabled={files.length === 1} aria-label={file.name + " löschen"} onClick={() => onDelete(file.id)}
                        className="nx-interactive nx-bounce-target nx-icon-fade"
                        style={{ background:'none', border:'none', ['--nx-idle-opacity' as any]:0.28, padding:'1px 3px', color:'#ff453a', display:'flex', alignItems:'center', borderRadius:4 }}
                      >
                        <Trash2 size={18}/>
                      </button>
                    </div>
                  ) : (
                    <button aria-label={"Optionen für " + file.name} onClick={e=>{e.stopPropagation();setMenu(menu===file.id?null:file.id)}}
                      className="nx-interactive nx-bounce-target nx-icon-fade"
                      style={{ background:'none', border:'none', ['--nx-idle-opacity' as any]:0.28, padding:'1px 3px', color:'inherit', display:'flex', alignItems:'center', borderRadius:4 }}>
                      <MoreVertical size={11}/>
                    </button>
                  )}
                </div>
              )}
              {!isMobile && menu === file.id && (
                <div style={{ position:'absolute', right:4, top:30, zIndex:100, background:'rgba(14,14,24,0.97)', backdropFilter:'blur(16px)', borderRadius:10, padding:5, border:'1px solid rgba(255,255,255,0.1)', minWidth:130, boxShadow:'0 8px 24px rgba(0,0,0,0.4)' }} onClick={e=>e.stopPropagation()}>
                  <button onClick={()=>{setRenaming(file.id);setMenu(null)}} className="nx-interactive nx-bounce-target nx-menu-item" style={{ display:'flex', alignItems:'center', gap:8, width:'100%', padding:'6px 10px', background:'none', border:'none', borderRadius:7, fontSize:12, color:'inherit', textAlign:'left' }}>
                    <Edit3 size={11}/> Rename
                  </button>
                  <button onClick={()=>{onDelete(file.id);setMenu(null)}} className="nx-interactive nx-bounce-target" style={{ display:'flex', alignItems:'center', gap:8, width:'100%', padding:'6px 10px', background:'none', border:'none', borderRadius:7, fontSize:12, color:'#ff453a', textAlign:'left' }}>
                    <Trash2 size={11}/> Delete
                  </button>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ── Element designer ────────────────────────────────────────────────────────
interface ElemProps {
  tag: string; text: string
  width: number; widthUnit: string; height: number; heightUnit: string
  paddingX: number; paddingY: number; marginX: number; marginY: number
  fontSize: number; fontWeight: number; color: string; textAlign: string
  bgType: string; bgColor: string; bgColor2: string; bgAngle: number; bgOpacity: number
  borderRadius: number; borderWidth: number; borderColor: string; borderStyle: string
  shadowX: number; shadowY: number; shadowBlur: number; shadowSpread: number; shadowColor: string
  glowEnabled: boolean; glowColor: string; glowBlur: number; glowOpacity: number
  backdropBlur: number; display: string; overflow: string; transition: string
}

const DEFAULT_ELEM: ElemProps = {
  tag:'div', text:'Preview Element',
  width:240,widthUnit:'px',height:140,heightUnit:'px',
  paddingX:20,paddingY:16,marginX:0,marginY:0,
  fontSize:14,fontWeight:500,color:'#ffffff',textAlign:'center',
  bgType:'glass',bgColor:'#007AFF',bgColor2:'#5E5CE6',bgAngle:135,bgOpacity:10,
  borderRadius:14,borderWidth:1,borderColor:'rgba(255,255,255,0.15)',borderStyle:'solid',
  shadowX:0,shadowY:8,shadowBlur:24,shadowSpread:0,shadowColor:'rgba(0,0,0,0.4)',
  glowEnabled:true,glowColor:'#007AFF',glowBlur:20,glowOpacity:40,
  backdropBlur:16,display:'flex',overflow:'hidden',transition:'all',
}

function buildElemStyle(e: ElemProps): React.CSSProperties {
  const bg = e.bgType==='glass'?`rgba(255,255,255,${e.bgOpacity/100})`:e.bgType==='solid'?e.bgColor:e.bgType==='gradient'?`linear-gradient(${e.bgAngle}deg,${e.bgColor},${e.bgColor2})`:`radial-gradient(circle,${e.bgColor},${e.bgColor2})`
  const shadow = `${e.shadowX}px ${e.shadowY}px ${e.shadowBlur}px ${e.shadowSpread}px ${e.shadowColor}`
  const glow = e.glowEnabled ? `, 0 0 ${e.glowBlur}px ${e.glowColor}${Math.round(e.glowOpacity*2.55).toString(16).padStart(2,'0')}` : ''
  return {
    width:`${e.width}${e.widthUnit}`,height:`${e.height}${e.heightUnit}`,display:e.display,
    alignItems:'center',justifyContent:'center',
    padding:`${e.paddingY}px ${e.paddingX}px`,margin:`${e.marginY}px ${e.marginX}px`,
    borderRadius:`${e.borderRadius}px`,border:`${e.borderWidth}px ${e.borderStyle} ${e.borderColor}`,
    background:bg,backdropFilter:e.backdropBlur>0?`blur(${e.backdropBlur}px)`:undefined,
    WebkitBackdropFilter:e.backdropBlur>0?`blur(${e.backdropBlur}px)`:undefined,
    boxShadow:shadow+glow,fontSize:e.fontSize,fontWeight:e.fontWeight,
    color:e.color,textAlign:e.textAlign as any,overflow:e.overflow as any,
    transition:`${e.transition} 0.2s ease`,
  }
}

function buildElemCSS(e: ElemProps): string {
  const s = buildElemStyle(e)
  return `.element {\n${Object.entries(s).filter(([,v])=>v!==undefined).map(([k,v])=>`  ${k.replace(/([A-Z])/g,'-$1').toLowerCase().replace('webkit-','-webkit-')}: ${v};`).join('\n')}\n}`
}

function Ctrl({ label, value, min, max, step = 1, unit = '', onChange }: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  unit?: string
  onChange: (value: number) => void
}) {
  const formatted = value.toLocaleString('de-DE') + unit
  return (
    <label style={{ display: 'block', marginBottom: 6 }}>
      <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 'max(.88rem, 13px)' }}>
        <span>{label}</span>
        <b style={{ color: 'var(--nx-accent)', fontVariantNumeric: 'tabular-nums' }}>{formatted}</b>
      </span>
      <input type="range" aria-label={label} aria-valuetext={formatted}
        min={min} max={max} step={step} value={value}
        onChange={event => onChange(event.target.valueAsNumber)} style={{ width: '100%' }} />
    </label>
  )
}

function ColorCtrl({ label, value, onChange }: any) {
  return (
    <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:9 }}>
      <span style={{ fontSize:10, opacity:0.6 }}>{label}</span>
      <div style={{ display:'flex', gap:5, alignItems:'center' }}>
        <input type="color" aria-label={label} value={/^#[0-9a-f]{6}$/i.test(value)?value:'#007AFF'} onChange={e=>onChange(e.target.value)}
          style={{ width:24, height:22, borderRadius:5, border:'1px solid rgba(255,255,255,0.15)', padding:2, cursor:'pointer' }}/>
        <input aria-label={label + ' CSS'} value={value} onChange={e=>onChange(e.target.value)}
          style={{ width:78, padding:'2px 6px', borderRadius:5, background:'rgba(255,255,255,0.07)', border:'1px solid rgba(255,255,255,0.1)', outline:'none', fontSize:9, color:'inherit', fontFamily:'monospace' }}/>
      </div>
    </div>
  )
}

function SelCtrl({ label, value, options, onChange }: any) {
  const t = useTheme()
  const rgb = hexToRgb(t.accent)
  return (
    <div style={{ marginBottom:9 }}>
      {label && <div style={{ fontSize:10, opacity:0.55, marginBottom:4 }}>{label}</div>}
      <div style={{ display:'flex', flexWrap:'wrap', gap:3 }}>
        {options.map((o:string)=>(
          <button key={o} aria-pressed={value === o} onClick={()=>onChange(o)} style={{ padding:'3px 8px', borderRadius:5, border:`1px solid ${value===o?t.accent:'rgba(255,255,255,0.1)'}`, background:value===o?`rgba(${rgb},0.15)`:'transparent', cursor:'pointer', fontSize:9, fontWeight:700, color:value===o?t.accent:'inherit', textTransform:'capitalize', transition:'all 0.1s' }}>{o}</button>
        ))}
      </div>
    </div>
  )
}

const ELEM_TABS = [
  { id: 'size', label: 'Größe' },
  { id: 'spacing', label: 'Abstände' },
  { id: 'border', label: 'Rahmen' },
  { id: 'bg', label: 'Hintergrund' },
  { id: 'shadow', label: 'Schatten' },
  { id: 'glow', label: 'Leuchten' },
  { id: 'blur', label: 'Unschärfe' },
  { id: 'text', label: 'Text' },
]

function ElementDesigner() {
  const t = useTheme()
  const rgb = hexToRgb(t.accent)
  const { copy, copied } = useCopy()
  const [e, setE] = useState<ElemProps>({...DEFAULT_ELEM, bgColor:t.accent, bgColor2:t.accent2, glowColor:t.accent})
  const [tab, setTab] = useState('size')
  const [codeMode, setCodeMode] = useState<'css'|'tailwind'>('css')
  const u = (patch: Partial<ElemProps>) => setE(p=>({...p,...patch}))

  const css = buildElemCSS(e)
  const tw = useMemo(() => {
    const c: string[] = []
    c.push(e.widthUnit==='px'?`w-[${e.width}px]`:e.width===100?'w-full':`w-[${e.width}%]`)
    c.push(e.heightUnit==='px'?`h-[${e.height}px]`:`h-[${e.height}${e.heightUnit}]`)
    if(e.display==='flex')c.push('flex','items-center','justify-center')
    c.push(e.paddingX===e.paddingY?`p-[${e.paddingX}px]`:`px-[${e.paddingX}px] py-[${e.paddingY}px]`)
    const rMap:Record<number,string>={0:'rounded-none',4:'rounded',8:'rounded-lg',12:'rounded-xl',16:'rounded-2xl',24:'rounded-3xl',9999:'rounded-full'}
    c.push(rMap[e.borderRadius]??`rounded-[${e.borderRadius}px]`)
    if(e.backdropBlur>0)c.push(`backdrop-blur-[${e.backdropBlur}px]`)
    if(e.overflow==='hidden')c.push('overflow-hidden')
    return c.join(' ')
  }, [e])

  return (
    <div className="nd-designer">
      <div>
        <select value={tab} onChange={event => setTab(event.target.value)} aria-label="Eigenschaft">
          {ELEM_TABS.map(item => <option value={item.id} key={item.id}>{item.label}</option>)}
        </select>
        <div>
          {tab==='size' && <>
            <Ctrl label="Width" value={e.width} min={20} max={800} onChange={(v:number)=>u({width:v})} unit={e.widthUnit}/>
            <SelCtrl label="Width Unit" value={e.widthUnit} options={['px','%','vw','rem']} onChange={(v:string)=>u({widthUnit:v})}/>
            <Ctrl label="Height" value={e.height} min={20} max={600} onChange={(v:number)=>u({height:v})} unit={e.heightUnit}/>
            <SelCtrl label="Height Unit" value={e.heightUnit} options={['px','%','vh','rem','auto']} onChange={(v:string)=>u({heightUnit:v})}/>
            <SelCtrl label="Display" value={e.display} options={['flex','block','inline-flex','grid']} onChange={(v:string)=>u({display:v})}/>
            <SelCtrl label="Overflow" value={e.overflow} options={['hidden','visible','auto','scroll']} onChange={(v:string)=>u({overflow:v})}/>
            <SelCtrl label="HTML Tag" value={e.tag} options={['div','section','article','button','nav','header','footer','span','p','h1','h2','h3','ul','li','form','input']} onChange={(v:string)=>u({tag:v})}/>
          </>}
          {tab==='spacing' && <>
            <Ctrl label="Padding X" value={e.paddingX} min={0} max={80} onChange={(v:number)=>u({paddingX:v})} unit="px"/>
            <Ctrl label="Padding Y" value={e.paddingY} min={0} max={80} onChange={(v:number)=>u({paddingY:v})} unit="px"/>
            <Ctrl label="Margin X" value={e.marginX} min={0} max={80} onChange={(v:number)=>u({marginX:v})} unit="px"/>
            <Ctrl label="Margin Y" value={e.marginY} min={0} max={80} onChange={(v:number)=>u({marginY:v})} unit="px"/>
          </>}
          {tab==='border' && <>
            <Ctrl label="Border Radius" value={e.borderRadius} min={0} max={100} onChange={(v:number)=>u({borderRadius:v})} unit="px"/>
            <Ctrl label="Border Width" value={e.borderWidth} min={0} max={10} onChange={(v:number)=>u({borderWidth:v})} unit="px"/>
            <ColorCtrl label="Border Color" value={e.borderColor.startsWith('#')?e.borderColor:'#ffffff'} onChange={(v:string)=>u({borderColor:v})}/>
            <SelCtrl label="Border Style" value={e.borderStyle} options={['solid','dashed','dotted','none']} onChange={(v:string)=>u({borderStyle:v})}/>
          </>}
          {tab==='bg' && <>
            <SelCtrl label="Type" value={e.bgType} options={['glass','solid','gradient','radial']} onChange={(v:string)=>u({bgType:v})}/>
            <ColorCtrl label="Color 1" value={e.bgColor} onChange={(v:string)=>u({bgColor:v})}/>
            {e.bgType!=='solid'&&e.bgType!=='glass' && <ColorCtrl label="Color 2" value={e.bgColor2} onChange={(v:string)=>u({bgColor2:v})}/>}
            {e.bgType==='gradient' && <Ctrl label="Angle" value={e.bgAngle} min={0} max={360} step={15} onChange={(v:number)=>u({bgAngle:v})} unit="°"/>}
            <Ctrl label="Opacity" value={e.bgOpacity} min={0} max={100} onChange={(v:number)=>u({bgOpacity:v})} unit="%"/>
          </>}
          {tab==='shadow' && <>
            <Ctrl label="Offset X" value={e.shadowX} min={-40} max={40} onChange={(v:number)=>u({shadowX:v})} unit="px"/>
            <Ctrl label="Offset Y" value={e.shadowY} min={-40} max={60} onChange={(v:number)=>u({shadowY:v})} unit="px"/>
            <Ctrl label="Blur" value={e.shadowBlur} min={0} max={80} onChange={(v:number)=>u({shadowBlur:v})} unit="px"/>
            <Ctrl label="Spread" value={e.shadowSpread} min={-20} max={40} onChange={(v:number)=>u({shadowSpread:v})} unit="px"/>
            <ColorCtrl label="Shadow Color" value={e.shadowColor.startsWith('#')?e.shadowColor:'#000000'} onChange={(v:string)=>u({shadowColor:v})}/>
          </>}
          {tab==='glow' && <>
            <SelCtrl label="Glow" value={e.glowEnabled?'on':'off'} options={['on','off']} onChange={(v:string)=>u({glowEnabled:v==='on'})}/>
            <ColorCtrl label="Glow Color" value={e.glowColor} onChange={(v:string)=>u({glowColor:v})}/>
            <Ctrl label="Glow Blur" value={e.glowBlur} min={0} max={80} onChange={(v:number)=>u({glowBlur:v})} unit="px"/>
            <Ctrl label="Glow Opacity" value={e.glowOpacity} min={0} max={100} onChange={(v:number)=>u({glowOpacity:v})} unit="%"/>
          </>}
          {tab==='blur' && <>
            <Ctrl label="Backdrop Blur" value={e.backdropBlur} min={0} max={60} step={2} onChange={(v:number)=>u({backdropBlur:v})} unit="px"/>
          </>}
          {tab==='text' && <>
            <Ctrl label="Font Size" value={e.fontSize} min={8} max={64} onChange={(v:number)=>u({fontSize:v})} unit="px"/>
            <Ctrl label="Font Weight" value={e.fontWeight} min={100} max={900} step={100} onChange={(v:number)=>u({fontWeight:v})}/>
            <ColorCtrl label="Text Color" value={e.color} onChange={(v:string)=>u({color:v})}/>
            <SelCtrl label="Text Align" value={e.textAlign} options={['left','center','right','justify']} onChange={(v:string)=>u({textAlign:v})}/>
            <div style={{ marginBottom:9 }}>
              <div style={{ fontSize:10, opacity:0.55, marginBottom:4 }}>Preview Text</div>
              <input aria-label="Vorschautext" value={e.text} onChange={ev=>u({text:ev.target.value})}
                style={{ width:'100%', padding:'5px 8px', borderRadius:7, background:'rgba(255,255,255,0.07)', border:'1px solid rgba(255,255,255,0.1)', outline:'none', fontSize:11, color:'inherit' }}/>
            </div>
          </>}
        </div>
      </div>

      {/* Preview + code output */}
      <div style={{ flex:1, display:'flex', flexDirection:'column', gap:10, overflow:'hidden', minHeight:0 }}>
        {/* Preview */}
        <Glass style={{ flex:1, display:'flex', alignItems:'center', justifyContent:'center', background:'rgba(0,0,0,0.25)', position:'relative', overflow:'visible', minHeight:120 }}>
          <div style={{ position:'absolute', top:8, left:12, fontSize:9, opacity:0.3, fontWeight:800, textTransform:'uppercase', letterSpacing:0.5 }}>Preview — &lt;{e.tag}&gt;</div>
          <div style={{ position:'absolute', top:6, right:10, display:'flex', gap:5 }}>
            <button onClick={()=>setE({...DEFAULT_ELEM,bgColor:t.accent,bgColor2:t.accent2,glowColor:t.accent})} className="nx-interactive nx-bounce-target nx-icon-fade" style={{ background:'none', border:'none', ['--nx-idle-opacity' as any]:0.4, padding:'2px 6px', borderRadius:5, color:'inherit', fontSize:9, display:'flex', alignItems:'center', gap:3 }}>
              <RefreshCw size={9}/> Reset
            </button>
          </div>
          <div style={{...buildElemStyle(e),flexShrink:0}}>{e.text}</div>
        </Glass>

        {/* Code output */}
        <div style={{ flexShrink:0, height:190 }}>
          <div style={{ display:'flex', alignItems:'center', gap:6, marginBottom:6 }}>
            <div style={{ display:'flex', background:'rgba(255,255,255,0.06)', borderRadius:8, overflow:'hidden' }}>
              {(['css','tailwind'] as const).map(ct=>(
                <button key={ct} onClick={()=>setCodeMode(ct)} style={{ padding:'4px 10px', background:codeMode===ct?t.accent:'transparent', border:'none', cursor:'pointer', fontSize:10, fontWeight:700, color:codeMode===ct?'#fff':'inherit', opacity:codeMode===ct?1:0.5, textTransform:'uppercase' }}>{ct}</button>
              ))}
            </div>
            <button onClick={()=>copy(codeMode==='css'?css:tw,'elem')} style={{ display:'flex', alignItems:'center', gap:4, padding:'4px 10px', borderRadius:7, border:'1px solid rgba(255,255,255,0.1)', background:copied==='elem'?`rgba(${rgb},0.15)`:'rgba(255,255,255,0.06)', cursor:'pointer', fontSize:10, color:copied==='elem'?t.accent:'inherit', fontWeight:600 }}>
              {copied==='elem'?<><Check size={10}/> Copied</>:<><Copy size={10}/> Copy</>}
            </button>
          </div>
          <Glass style={{ height:130, overflow:'hidden', padding:0 }}>
            <pre style={{ margin:0, padding:12, overflow:'auto', fontSize:10.5, fontFamily:"'Fira Code',monospace", lineHeight:1.65, height:'100%', color:codeMode==='tailwind'?t.accent:'inherit' }}>
              <code>{codeMode==='css'?css:`className="${tw}"`}</code>
            </pre>
          </Glass>
        </div>
      </div>
    </div>
  )
}

// ── Web Builder (with file system) ──────────────────────────────────────────
function WebBuilder() {
  const t = useTheme()
  const rgb = hexToRgb(t.accent)
  const mob = useMobile()
  const { copy, copied } = useCopy()
  const { artifacts, saveArtifact, removeArtifact } = useDevToolsArtifactLibrary()
  const iframeRef = useRef<HTMLIFrameElement>(null)

  // The shared preview already inlines the starter script.
  const [files, setFiles] = useState<DevToolsFsFile[]>(() => DEFAULT_DEVTOOLS_WEB_FILES.map(file =>
    file.id === 'index' ? { ...file, content: file.content.replace('<script src="app.js"></script>', '') } : file))
  const [saveError, setSaveError] = useState('')
  const [activeId, setActiveId]   = useState('style')
  const [vp, setVp]               = useState<'desktop'|'tablet'|'mobile'>('desktop')
  const [autoRun, setAutoRun]     = useState(true)
  const [consoleOut, setCOut]     = useState<string[]>([])
  const [subTab, setSubTab]       = useState<DevToolsBuilderSubTab>('code')
  const [leftPane, setLeftPane]   = useState<'files'|'library'>('files')
  const [saveKind, setSaveKind]   = useState<DevToolsArtifactKind>('recipe')
  const [saveLabel, setSaveLabel] = useState('')
  const [mobileSheet, setMobileSheet] = useState<'none' | 'explorer' | 'library' | 'preview'>('none')
  const [mobileControlsSheetOpen, setMobileControlsSheetOpen] = useState(false)

  const activeFile = files.find(f=>f.id===activeId) || files[0]
  const vpWidth = vp==='desktop'?'100%':vp==='tablet'?'768px':'375px'
  const bundles = useMemo(() => extractDevToolsCodeBundles(files), [files])

  const updateFile = (id: string, content: string) =>
    setFiles(fs => fs.map(f => f.id===id ? {...f, content} : f))

  const newFile = (type: 'html'|'css'|'js') => {
    const exts = files.filter(f=>f.type===type).length
    const id = `${type}_${Date.now()}`
    const name = `file${exts+1}.${type}`
    setFiles(fs=>[...fs,{id,name,type,content:''}])
    setActiveId(id)
  }

  const deleteFile = (id: string) => {
    if (files.length === 1 || !window.confirm('Datei „' + files.find(file => file.id === id)?.name + '“ löschen?')) return
    setFiles(fs=>fs.filter(f=>f.id!==id))
    if(activeId===id) setActiveId(files.find(f=>f.id!==id)?.id||'')
  }

  const renameFile = (id: string, name: string) =>
    setFiles(fs=>fs.map(f=>f.id===id?{...f,name}:f))

  const buildSrc = useCallback(() => {
    return toExecutableDevToolsHtml({
      html: bundles.html || '<body></body>',
      css: bundles.css,
      js: bundles.js,
      includeLogBridge: true,
    })
  }, [bundles])

  useEffect(() => {
    const h = (e: MessageEvent) => {
      if (!iframeRef.current || e.source !== iframeRef.current.contentWindow || e.data?.type !== '__c__' || !Array.isArray(e.data.logs)) return
      setCOut(e.data.logs.slice(-100).map((line: { t?: string; m?: string }) =>
        (line?.t === 'err' ? '❌ ' : line?.t === 'warn' ? '⚠️ ' : '') + (typeof line?.m === 'string' ? line.m : '')))
    }
    window.addEventListener('message',h)
    return ()=>window.removeEventListener('message',h)
  },[])

  const run = useCallback(() => {
    if (mob.isMobile && !iframeRef.current) {
      setMobileSheet('preview')
    } else if (iframeRef.current) {
      setCOut([])
      iframeRef.current.srcdoc = buildSrc()
    }
  }, [buildSrc, mob.isMobile])

  // Only an explicit action opens the mobile preview. Typing must never steal focus.
  useEffect(() => {
    if (mob.isMobile && mobileSheet === 'preview') run()
  }, [mob.isMobile, mobileSheet, run])

  const applyVisualBuilderToCode = useCallback((payload: { html: string; css: string }) => {
    let nextActiveId = ''
    setFiles((prev) => {
      const next = [...prev]
      const htmlIndex = next.findIndex((file) => file.type === 'html')
      const cssIndex = next.findIndex((file) => file.type === 'css')
      if (htmlIndex >= 0) {
        next[htmlIndex] = { ...next[htmlIndex], content: payload.html }
        nextActiveId = next[htmlIndex].id
      } else {
        const htmlId = `html_${Date.now()}`
        next.unshift({ id: htmlId, name: 'index.html', type: 'html', content: payload.html })
        nextActiveId = htmlId
      }
      if (cssIndex >= 0) next[cssIndex] = { ...next[cssIndex], content: payload.css }
      else next.push({ id: `css_${Date.now()}`, name: 'style.css', type: 'css', content: payload.css })
      return next
    })
    if (nextActiveId) setActiveId(nextActiveId)
    setSubTab('code')
    if (!mob.isMobile) requestAnimationFrame(() => run())
  }, [mob.isMobile, run])

  const inferFileType = useCallback((language: string): DevToolsFsFile['type'] => {
    const normalized = language.toLowerCase()
    if (normalized.includes('css')) return 'css'
    if (normalized.includes('js') || normalized.includes('ts')) return 'js'
    return 'html'
  }, [])

  const buildArtifactDraft = useCallback((kind: DevToolsArtifactKind, titleOverride?: string) => {
    const fallbackTitle = `${formatDevToolsArtifactKind(kind)} ${new Date().toLocaleDateString()}`
    const title = titleOverride?.trim() || fallbackTitle
    const description = `Saved from DevTools ${subTab} view`
    const projectPayload = {
      type: 'project-snapshot' as const,
      files,
      activeId,
      viewport: vp,
      autoRun,
      subTab,
      source: subTab === 'visual' ? 'visual-builder' as const : 'web-builder' as const,
    }
    if (kind === 'snippet') {
      return {
        kind,
        title: titleOverride?.trim() || `${activeFile?.name ?? 'code'} snippet`,
        description,
        payload: {
          type: 'snippet' as const,
          language: activeFile?.type ?? 'html',
          fileName: activeFile?.name ?? 'snippet.txt',
          code: activeFile?.content ?? '',
        },
      }
    }
    if (kind === 'recipe') {
      return {
        kind,
        title,
        description,
        payload: {
          type: 'recipe' as const,
          html: bundles.html,
          css: bundles.css,
          js: bundles.js,
        },
      }
    }
    if (kind === 'preset') {
      return {
        kind,
        title,
        description,
        payload: {
          type: 'preset' as const,
          viewport: vp,
          autoRun,
          subTab,
        },
      }
    }
    if (kind === 'component') {
      return {
        kind,
        title,
        description,
        payload: {
          type: 'component' as const,
          html: bundles.html,
          css: bundles.css,
        },
      }
    }
    return {
      kind,
      title: titleOverride?.trim() || 'Prototype Snapshot',
      description,
      payload: projectPayload,
    }
  }, [activeFile?.content, activeFile?.name, activeFile?.type, activeId, autoRun, bundles.css, bundles.html, bundles.js, files, subTab, vp])

  const saveCurrentArtifact = useCallback(() => {
    const draft = buildArtifactDraft(saveKind, saveLabel)
    let artifact: DevToolsArtifact
    try {
      artifact = saveArtifact(draft)
    } catch {
      setSaveError('Speichern fehlgeschlagen. Prüfe den freien Speicherplatz und die Größe des Projekts.')
      return
    }
    setSaveError('')
    setMobileControlsSheetOpen(false)
    setSaveLabel('')
    setLeftPane('library')
    if (mob.isMobile) setMobileSheet('library')
    setCOut((prev) => [`Saved: ${artifact.title}`, ...prev].slice(0, 6))
  }, [buildArtifactDraft, mob.isMobile, saveKind, saveLabel, saveArtifact])

  const loadArtifact = useCallback((artifact: DevToolsArtifact) => {
    const payload = artifact.payload
    if (payload.type === 'project-snapshot') {
      setFiles(payload.files.length > 0 ? payload.files : DEFAULT_DEVTOOLS_WEB_FILES)
      setActiveId(payload.activeId)
      setVp(payload.viewport)
      setAutoRun(payload.autoRun)
      setSubTab(payload.subTab)
      if (!mob.isMobile) requestAnimationFrame(() => run())
      return
    }
    if (payload.type === 'preset') {
      setVp(payload.viewport)
      setAutoRun(payload.autoRun)
      setSubTab(payload.subTab)
      return
    }
    if (payload.type === 'snippet') {
      const type = inferFileType(payload.language)
      const id = `${type}_${Date.now()}`
      setFiles((prev) => [...prev, { id, type, name: payload.fileName || `${id}.${type}`, content: payload.code }])
      setActiveId(id)
      setSubTab('code')
      return
    }
    if (payload.type === 'recipe' || payload.type === 'component') {
      let nextActiveId = ''
      setFiles((prev) => {
        const next = [...prev]
        const htmlIndex = next.findIndex((file) => file.type === 'html')
        const cssIndex = next.findIndex((file) => file.type === 'css')
        const jsIndex = next.findIndex((file) => file.type === 'js')
        const html = payload.html
        const css = payload.css
        const js = payload.type === 'recipe' ? payload.js : (jsIndex >= 0 ? next[jsIndex].content : '')
        if (htmlIndex >= 0) {
          next[htmlIndex] = { ...next[htmlIndex], content: html }
          nextActiveId = next[htmlIndex].id
        } else {
          const htmlId = `html_${Date.now()}`
          next.unshift({ id: htmlId, name: 'index.html', type: 'html', content: html })
          nextActiveId = htmlId
        }
        if (cssIndex >= 0) next[cssIndex] = { ...next[cssIndex], content: css }
        else next.push({ id: `css_${Date.now()}`, name: 'style.css', type: 'css', content: css })
        if (payload.type === 'recipe') {
          if (jsIndex >= 0) next[jsIndex] = { ...next[jsIndex], content: js }
          else next.push({ id: `js_${Date.now()}`, name: 'app.js', type: 'js', content: js })
        }
        return next
      })
      if (nextActiveId) setActiveId(nextActiveId)
      setSubTab('code')
      if (!mob.isMobile) requestAnimationFrame(() => run())
    }
  }, [inferFileType, mob.isMobile, run])

  const copyArtifactPayload = useCallback((artifact: DevToolsArtifact) => {
    copy(JSON.stringify(artifact.payload, null, 2), `artifact-${artifact.id}`)
  }, [copy])

  const downloadArtifactJson = useCallback((artifact: DevToolsArtifact) => {
    const safeTitle = artifact.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || artifact.kind
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(artifact, null, 2)], { type: 'application/json' }))
    a.download = `nexus-${artifact.kind}-${safeTitle}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }, [])

  useEffect(() => {
    if (mob.isMobile || !autoRun) return
    const timer = window.setTimeout(run, 700)
    return () => clearTimeout(timer)
  }, [autoRun, mob.isMobile, run])

  const downloadProject = () => {
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([buildSrc()],{type:'text/html'}))
    a.download='nexus-project.html'; a.click()
    URL.revokeObjectURL(a.href)
  }

  const paneContent = leftPane === 'files' ? (
    <FileTree
      files={files}
      activeId={activeId}
      onSelect={id => { setActiveId(id); setSubTab('code'); setMobileSheet('none') }}
      onNew={type => { newFile(type); setSubTab('code'); setMobileSheet('none') }}
      onDelete={deleteFile}
      onRename={renameFile}
      isMobile={mob.isMobile}
    />
  ) : (
    <DevToolsArtifactLibraryPanel
      artifacts={artifacts}
      onLoad={artifact => { loadArtifact(artifact); setMobileSheet('none') }}
      onCopy={copyArtifactPayload}
      onDownload={downloadArtifactJson}
      onDelete={id => {
        if (!window.confirm('Diesen Bibliothekseintrag löschen?')) return
        try { removeArtifact(id) } catch { setSaveError('Löschen fehlgeschlagen.') }
      }}
    />
  )

  const previewSurface = (
    <div style={{ flex:1, overflow:'auto', display:'flex', alignItems:'center', background:'rgba(0,0,0,0.18)', padding:vp!=='desktop'?10:0 }}>
      <div style={{ width:vpWidth, marginInline:'auto', flexShrink:0, height:'100%', maxHeight:'100%', transition:'width 0.3s ease', boxShadow:vp!=='desktop'?'0 8px 40px rgba(0,0,0,0.6)':undefined, borderRadius:vp!=='desktop'?12:0, overflow:'hidden', border:'1px solid rgba(255,255,255,0.08)', background:'radial-gradient(circle at 18% 0%, rgba(56, 87, 140, 0.28), rgba(3, 6, 18, 0.95) 60%)' }}>
        <iframe ref={iframeRef} style={{ width:'100%', height:'100%', border:'none', background:'transparent', display:'block', colorScheme:'dark' }} sandbox="allow-scripts" title="Preview"/>
      </div>
    </div>
  )

  return (
    <div style={{ display:'flex', flexDirection:'column', height:'100%', overflow:'hidden' }}>
      {mob.isMobile ? (
        <div className="nd-tools">
          <select value={subTab} aria-label="Werkzeug" onChange={event => setSubTab(event.target.value as DevToolsBuilderSubTab)}>
            <option value="code">Code</option>
            <option value="designer">Designer</option>
            <option value="visual">Visual</option>
          </select>
          <button aria-label="Dateien und Bibliothek" onClick={() => { setLeftPane('files'); setMobileSheet('explorer') }}><FolderOpen size={20}/></button>
          <button aria-label="Projektoptionen" onClick={() => { setSaveError(''); setMobileControlsSheetOpen(true) }}><Sliders size={19}/></button>
          <button aria-label="Code ausführen" onClick={run}><Play size={18} fill="currentColor"/></button>
        </div>
      ) : (
      <div style={{ display:'flex', alignItems:'center', gap:8, padding:'7px 10px', borderBottom:'1px solid rgba(255,255,255,0.07)', flexShrink:0, background:'rgba(0,0,0,0.1)', flexWrap: 'wrap' }}>
        <div style={{ display:'flex', background:'rgba(255,255,255,0.06)', borderRadius:9, overflow:'hidden' }}>
          <button onClick={()=>setSubTab('code')} style={{ padding:'5px 12px', background:subTab==='code'?t.accent:'transparent', border:'none', cursor:'pointer', fontSize:11, fontWeight:700, color:subTab==='code'?'#fff':'inherit', opacity:subTab==='code'?1:0.55, display:'flex', alignItems:'center', gap:5 }}>
            <Code2 size={12}/> Code
          </button>
          <button onClick={()=>setSubTab('designer')} style={{ padding:'5px 12px', background:subTab==='designer'?t.accent:'transparent', border:'none', cursor:'pointer', fontSize:11, fontWeight:700, color:subTab==='designer'?'#fff':'inherit', opacity:subTab==='designer'?1:0.55, display:'flex', alignItems:'center', gap:5 }}>
            <Sliders size={12}/> Designer
          </button>
          <button onClick={()=>setSubTab('visual')} style={{ padding:'5px 12px', background:subTab==='visual'?t.accent:'transparent', border:'none', cursor:'pointer', fontSize:11, fontWeight:700, color:subTab==='visual'?'#fff':'inherit', opacity:subTab==='visual'?1:0.55, display:'flex', alignItems:'center', gap:5 }}>
            <Layout size={12}/> Visual
          </button>
        </div>

            <div style={{ display:'flex', background:'rgba(255,255,255,0.06)', borderRadius:8, overflow:'hidden' }}>
              {([['desktop',Monitor],['tablet',Tablet],['mobile',Smartphone]] as const).map(([v,Icon])=>(
                <button key={v} aria-pressed={vp === v} aria-label={v} onClick={()=>setVp(v)} style={{ padding:'5px 8px', background:vp===v?`rgba(${rgb},0.2)`:'transparent', border:'none', cursor:'pointer', color:vp===v?t.accent:'inherit', opacity:vp===v?1:0.45, display:'flex', alignItems:'center' }}>
                  <Icon size={13}/>
                </button>
              ))}
            </div>

            <label style={{ display:'flex', alignItems:'center', gap:4, fontSize:10, opacity:0.6, cursor:'pointer' }}>
              <input type="checkbox" checked={autoRun} onChange={e=>setAutoRun(e.target.checked)} style={{ cursor:'pointer' }}/> Auto-run
            </label>

            <div style={{ display:'flex', alignItems:'center', gap:6 }}>
              <select
                value={saveKind}
                onChange={(event) => setSaveKind(event.target.value as DevToolsArtifactKind)}
                style={{ padding:'5px 6px', borderRadius:7, background:'rgba(255,255,255,0.07)', border:'1px solid rgba(255,255,255,0.1)', color:'inherit', fontSize:10, fontWeight:700 }}
              >
                <option value="recipe">Recipe</option>
                <option value="snippet">Snippet</option>
                <option value="component">Component</option>
                <option value="preset">Preset</option>
                <option value="prototype">Prototype</option>
              </select>
              <input
                value={saveLabel}
                onChange={(event) => setSaveLabel(event.target.value)}
                placeholder="Optional name"
                style={{ width:120, padding:'5px 7px', borderRadius:7, background:'rgba(255,255,255,0.07)', border:'1px solid rgba(255,255,255,0.1)', color:'inherit', fontSize:10 }}
              />
              <button
                onClick={saveCurrentArtifact}
                style={{ display:'flex', alignItems:'center', gap:4, padding:'5px 10px', borderRadius:7, background:`rgba(${rgb},0.18)`, border:`1px solid rgba(${rgb},0.28)`, cursor:'pointer', fontSize:10, fontWeight:700, color:t.accent }}
              >
                <Save size={11}/> Save
              </button>
            </div>

            <div style={{ flex:1, minWidth: 0 }} />
            <button onClick={downloadProject} style={{ display:'flex', alignItems:'center', gap:4, padding:'5px 10px', borderRadius:7, background:'rgba(255,255,255,0.07)', border:'1px solid rgba(255,255,255,0.1)', cursor:'pointer', fontSize:10, fontWeight:600 }}>
              <Download size={11}/> Export
            </button>
            <button onClick={run} style={{ display:'flex', alignItems:'center', gap:5, padding:'5px 13px', borderRadius:8, background:t.accent, border:'none', cursor:'pointer', fontSize:11, fontWeight:700, color:'#fff', boxShadow:`0 2px 12px rgba(${rgb},0.4)` }}>
              <Play size={11} fill="currentColor"/> Run
            </button>
      </div>)}

      <div style={{ flex:1, display:'flex', flexDirection: mob.isMobile ? 'column' : 'row', overflow:'hidden', minHeight:0 }}>
        {subTab === 'code' ? (
          mob.isMobile ? (
            <div style={{ flex:1, display:'flex', flexDirection:'column', minHeight:0 }}>
              {activeFile && <CodePane file={activeFile} onChange={v=>updateFile(activeFile.id,v)} />}
              {consoleOut.length > 0 ? (
                <div style={{ flexShrink:0, maxHeight:90, overflowY:'auto', borderTop:'1px solid rgba(255,255,255,0.07)', background:'rgba(0,0,0,0.28)', padding:'5px 10px' }}>
                  {consoleOut.slice(0, 4).map((line,i)=><div key={i} style={{ fontSize:11, fontFamily:'monospace', lineHeight:1.6, color:line.startsWith('❌')?'#ff453a':line.startsWith('⚠️')?'#ffd60a':'inherit', opacity:0.85 }}>{line}</div>)}
                </div>
              ) : null}
            </div>
          ) : (
            <>
              <div style={{ width:230, flexShrink:0, borderRight:'1px solid rgba(255,255,255,0.07)', background:'rgba(0,0,0,0.12)', overflow:'hidden', display:'flex', flexDirection:'column' }}>
                <div style={{ display:'flex', padding:'8px 8px 0', gap:4 }}>
                  <button onClick={() => setLeftPane('files')} style={{ flex:1, padding:'5px 8px', borderRadius:7, border:`1px solid ${leftPane==='files'?`rgba(${rgb},0.24)`:'rgba(255,255,255,0.1)'}`, background:leftPane==='files'?`rgba(${rgb},0.12)`:'rgba(255,255,255,0.03)', color:leftPane==='files'?t.accent:'inherit', fontSize:10, fontWeight:700, cursor:'pointer' }}>
                    Files
                  </button>
                  <button onClick={() => setLeftPane('library')} style={{ flex:1, padding:'5px 8px', borderRadius:7, border:`1px solid ${leftPane==='library'?`rgba(${rgb},0.24)`:'rgba(255,255,255,0.1)'}`, background:leftPane==='library'?`rgba(${rgb},0.12)`:'rgba(255,255,255,0.03)', color:leftPane==='library'?t.accent:'inherit', fontSize:10, fontWeight:700, cursor:'pointer' }}>
                    Library ({artifacts.length})
                  </button>
                </div>
                <div style={{ flex:1, minHeight:0 }}>
                  {paneContent}
                </div>
              </div>

              <div style={{ flex:'0 0 45%', minHeight:0, display:'flex', flexDirection:'column', overflow:'hidden', borderRight:'1px solid rgba(255,255,255,0.07)' }}>
                {activeFile && <CodePane file={activeFile} onChange={v=>updateFile(activeFile.id,v)} />}
              </div>

              <div style={{ flex:1, display:'flex', flexDirection:'column', overflow:'hidden', minHeight:0 }}>
                {previewSurface}
                {consoleOut.length>0 && (
                  <div style={{ flexShrink:0, maxHeight:90, overflowY:'auto', borderTop:'1px solid rgba(255,255,255,0.07)', background:'rgba(0,0,0,0.28)', padding:'5px 12px' }}>
                    {consoleOut.map((line,i)=><div key={i} style={{ fontSize:11, fontFamily:'monospace', lineHeight:1.6, color:line.startsWith('❌')?'#ff453a':line.startsWith('⚠️')?'#ffd60a':'inherit', opacity:0.85 }}>{line}</div>)}
                  </div>
                )}
              </div>
            </>
          )
        ) : null}
        <div hidden={subTab !== 'designer'} style={{ width:mob.isMobile ? '100%' : '55%', minHeight:0, overflow:'auto', padding:'12px 10px' }}>
          <ElementDesigner/>
        </div>
        {subTab === 'designer' && !mob.isMobile && previewSurface}
        <div hidden={subTab !== 'visual'} style={{ flex:1, minHeight:0, overflow:'hidden', padding:mob.isMobile ? 0 : 12 }}>
          <VisualBuilder onApplyToCode={applyVisualBuilderToCode} />
        </div>
      </div>

      <MobileSheet
        open={mob.isMobile && mobileSheet !== 'none'}
        onClose={() => setMobileSheet('none')}
        title={
          mobileSheet === 'preview'
            ? 'Vorschau und Konsole'
            : leftPane === 'files'
              ? 'Dateien'
              : `Bibliothek (${artifacts.length})`
        }
        mode={mobileSheet === 'preview' ? 'fullscreen' : 'bottom'}
      >
        {mobileSheet === 'preview' ? (
          <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
            {previewSurface}
            <div style={{ flexShrink:0, maxHeight:120, overflowY:'auto', borderTop:'1px solid rgba(255,255,255,0.07)', background:'rgba(0,0,0,0.28)', padding:'6px 10px' }}>
              {consoleOut.length ? consoleOut.map((line,i)=><div key={i} style={{ fontSize:11, fontFamily:'monospace', lineHeight:1.6, color:line.startsWith('❌')?'#ff453a':line.startsWith('⚠️')?'#ffd60a':'inherit', opacity:0.85 }}>{line}</div>) : <div style={{ fontSize:11, opacity:0.55 }}>Keine Konsolenausgabe.</div>}
            </div>
          </div>
        ) : (
          <div style={{ height: '65dvh', display:'flex', flexDirection:'column' }}>
            <div style={{ display:'flex', padding:'8px 8px 0', gap:4 }}>
              <button onClick={() => setLeftPane('files')} style={{ flex:1, padding:'6px 8px', borderRadius:8, border:`1px solid ${leftPane==='files'?`rgba(${rgb},0.24)`:'rgba(255,255,255,0.1)'}`, background:leftPane==='files'?`rgba(${rgb},0.12)`:'rgba(255,255,255,0.03)', color:leftPane==='files'?t.accent:'inherit', fontSize:11, fontWeight:700, cursor:'pointer' }}>
                Dateien
              </button>
              <button onClick={() => setLeftPane('library')} style={{ flex:1, padding:'6px 8px', borderRadius:8, border:`1px solid ${leftPane==='library'?`rgba(${rgb},0.24)`:'rgba(255,255,255,0.1)'}`, background:leftPane==='library'?`rgba(${rgb},0.12)`:'rgba(255,255,255,0.03)', color:leftPane==='library'?t.accent:'inherit', fontSize:11, fontWeight:700, cursor:'pointer' }}>
                Bibliothek ({artifacts.length})
              </button>
            </div>
            <div style={{ flex:1, minHeight:0 }}>
              {saveError && <p role="alert">{saveError}</p>}
              {paneContent}
            </div>
          </div>
        )}
      </MobileSheet>

      <MobileSheet
        open={mob.isMobile && mobileControlsSheetOpen}
        onClose={() => setMobileControlsSheetOpen(false)}
        title="Projektoptionen"
        mode="bottom"
      >
        <div style={{ padding: '10px 10px 14px', display: 'grid', gap: 10 }}>
          <div style={{ display:'flex', background:'rgba(255,255,255,0.06)', borderRadius:8, overflow:'hidden' }}>
            {([['desktop',Monitor],['tablet',Tablet],['mobile',Smartphone]] as const).map(([v,Icon])=>(
              <button key={v} aria-pressed={vp === v} aria-label={v} onClick={()=>setVp(v)} style={{ flex:1, padding:'8px 8px', background:vp===v?`rgba(${rgb},0.2)`:'transparent', border:'none', cursor:'pointer', color:vp===v?t.accent:'inherit', opacity:vp===v?1:0.6, display:'flex', alignItems:'center', justifyContent:'center', gap:6, fontSize:11, fontWeight:700 }}>
                <Icon size={13}/> {String(v)}
              </button>
            ))}
          </div>
          <select aria-label="In der Bibliothek speichern als"
            value={saveKind}
            onChange={(event) => setSaveKind(event.target.value as DevToolsArtifactKind)}
            style={{ width: '100%', padding:'8px 10px', borderRadius:9, background:'rgba(255,255,255,0.07)', border:'1px solid rgba(255,255,255,0.1)', color:'inherit', fontSize:12, fontWeight:700 }}
          >
            <option value="recipe">Recipe</option>
            <option value="snippet">Snippet</option>
            <option value="component">Component</option>
            <option value="preset">Preset</option>
            <option value="prototype">Prototype</option>
          </select>
          <input
            value={saveLabel}
            onChange={(event) => setSaveLabel(event.target.value)}
            aria-label="Name" placeholder="Optionaler Name"
            style={{ width:'100%', padding:'8px 10px', borderRadius:9, background:'rgba(255,255,255,0.07)', border:'1px solid rgba(255,255,255,0.1)', color:'inherit', fontSize:12 }}
          />
          {saveError && <p role="alert">{saveError}</p>}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <button
              onClick={saveCurrentArtifact}
              style={{ display:'flex', alignItems:'center', justifyContent:'center', gap:6, padding:'9px 10px', borderRadius:9, background:`rgba(${rgb},0.18)`, border:`1px solid rgba(${rgb},0.28)`, cursor:'pointer', fontSize:12, fontWeight:700, color:t.accent }}
            >
              <Save size={15}/> Speichern
            </button>
            <button
              onClick={() => { downloadProject(); setMobileControlsSheetOpen(false) }}
              style={{ display:'flex', alignItems:'center', justifyContent:'center', gap:6, padding:'9px 10px', borderRadius:9, background:'rgba(255,255,255,0.07)', border:'1px solid rgba(255,255,255,0.1)', cursor:'pointer', fontSize:12, fontWeight:700, color:'inherit' }}
            >
              <Download size={15}/> Export
            </button>
          </div>
        </div>
      </MobileSheet>
    </div>
  )
}

// ── Main ───────────────────────────────────────────────────────────────────
export function DevToolsView() {
  const { isMobile } = useMobile()
  const [tab, setTab] = useState<'builder'|'calc'>('builder')

  return <section className="nd-view" data-mobile={isMobile}>
    <MobileViewHeader title="DevTools" right={<div className="nd-tabs" role="group" aria-label="Modus">
      <button type="button" aria-label="Agentenstudio öffnen" title="Agentenstudio öffnen" aria-haspopup="dialog"
        style={{ minWidth: 44, minHeight: 44 }} onClick={() => openAgentStudio()}><PanelsTopLeft size={18}/></button>
      <button aria-pressed={tab === 'builder'} onClick={() => setTab('builder')}><Code2 size={18}/>Builder</button>
      <button aria-pressed={tab === 'calc'} onClick={() => setTab('calc')}><Calculator size={18}/>Rechner</button>
    </div>} />
    <div className="nd-panel" hidden={tab !== 'builder'}><WebBuilder /></div>
    <div className="nd-panel" hidden={tab !== 'calc'}><DevToolsCalculatorSection /></div>
  </section>
}
