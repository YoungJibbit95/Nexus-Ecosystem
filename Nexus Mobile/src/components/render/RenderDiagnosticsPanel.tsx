import React from 'react'
import { Info, Monitor, Scan, Table2 } from 'lucide-react'
import { useActiveViewCommandScope } from '../../app/ViewCommandScope'
import '../../views/settings/mobileSettings.css'
import { Toggle } from '../../views/settings/SettingsPrimitives'
import { subscribeRenderDiagnostics } from "../../render/renderRuntime";
import { SurfaceBoundsDebugOverlay } from "./SurfaceBoundsDebugOverlay";

type SurfaceDebugEntry = {
  id: string;
  mode: string;
  motionCapability: string;
  animationComplexity: string;
  visibilityState: string;
  interactionState: string;
  areaHint: number;
  priorityScore: number;
  reason: string;
};

type RenderSnapshot = {
  phase: string;
  tier: string;
  registeredSurfaces: number;
  visibleSurfaces: number;
  dynamicSurfaces: number;
  shaderSurfaces: number;
  burstSurfaces: number;
  frameBudgetMs: number;
  lagPressure: number;
  effectiveDynamicBudget: number;
  effectiveShaderBudget: number;
  effectiveBurstBudget: number;
  effectiveBackdropBudget: number;
  droppedFrameEstimate: number;
  lastCommitDurationMs: number;
  allocationDurationMs: number;
  resolveDurationMs: number;
  listenerNotifyDurationMs: number;
  invariantViolations: number;
  surfaces: SurfaceDebugEntry[];
};

const format = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 })
const number = (value?: number) => Number.isFinite(value) ? format.format(value!) : '–'
const ms = (value?: number) => Number.isFinite(value) ? number(value) + ' ms' : '–'

const wave = <svg viewBox="0 0 170 100" className="nt-wave" aria-hidden fill="none" stroke="currentColor">
  {Array.from({ length: 16 }, (_, i) =>
    <path key={i} d={'M0 ' + (93 - 3 * i) + ' C68 ' + (84 - 3 * i) + ',65 ' + (3 * i - 16) + ',174 ' + (12 + 4 * i)} />)}
</svg>

function Budget({ name, used, limit }: { name: string; used?: number; limit?: number }) {
  const fraction = limit && Number.isFinite(used) ? Math.min(1, Math.max(0, used! / limit)) : 0
  return <div className="nt-budget">
    <span>{name}</span><i aria-hidden><span style={{ transform: 'scaleX(' + fraction + ')' }}/></i>
    <strong>{number(used)} / {number(limit)}</strong>
  </div>
}

export function RenderDiagnosticsPanel({ children }: { children?: React.ReactNode }) {
  const [data, setData] = React.useState<RenderSnapshot>()
  const [table, showTable] = React.useState(false)
  const [bounds, showBounds] = React.useState(false)
  const active = useActiveViewCommandScope()
  const dev = Boolean((import.meta as any).env?.DEV)

  React.useEffect(() => {
    if (!active) return
    return subscribeRenderDiagnostics(next => setData({
      ...next, surfaces: Array.isArray(next.surfaces) ? next.surfaces : [],
    } as RenderSnapshot))
  }, [active])

  return <>
    <section className="nt-performance">
      {wave}
      <h2><Monitor size={18}/>Zeitbudget pro Bild</h2>
      <strong>{ms(data?.frameBudgetMs)}</strong>
      <dl>
        <div><dt>Auflösung</dt><dd>{ms(data?.resolveDurationMs)}</dd></div>
        <div><dt>Zuweisung</dt><dd>{ms(data?.allocationDurationMs)}</dd></div>
        <div><dt>Commit</dt><dd>{ms(data?.lastCommitDurationMs)}</dd></div>
      </dl>
    </section>
    <h2>Flächen und Effekte</h2>
    <section className="nt-budgets">
      <Budget name="Dynamisch" used={data?.dynamicSurfaces} limit={data?.effectiveDynamicBudget}/>
      <Budget name="Shader" used={data?.shaderSurfaces} limit={data?.effectiveShaderBudget}/>
      <Budget name="Burst" used={data?.burstSurfaces} limit={data?.effectiveBurstBudget}/>
    </section>
    <h2>Entwickleroptionen</h2>
    <div className="ns-list">
      {dev && <>
        <Toggle label="Flächentabelle" icon={Table2} checked={table} onChange={showTable}/>
        <Toggle label="Grenzen einblenden" icon={Scan} checked={bounds} onChange={showBounds}/>
      </>}
      {children}
    </div>
    {dev && table && <section className="nt-surfaces">
      <h2>Flächentabelle</h2>
      {!data?.surfaces.length && <p>Keine registrierten Flächen.</p>}
      {data?.surfaces.slice(0, 10).map(surface => <article key={surface.id}>
        <strong>{surface.id}</strong>
        <p>{surface.mode} · {surface.motionCapability} · Fläche {number(surface.areaHint)}</p>
        <p>{surface.reason}</p>
      </article>)}
    </section>}
    <p className="nt-caption"><Info size={17}/>{data ? 'Gemessen auf diesem Gerät. Die Balken zeigen das aktuell genutzte Budget.' : 'Noch keine Messwerte vom Gerät.'}</p>
    {data && <details className="nt-runtime-details">
      <summary>Weitere Messwerte</summary>
      <dl>
        <div><dt>Profil</dt><dd>{data.tier}</dd></div>
        <div><dt>Phase</dt><dd>{data.phase}</dd></div>
        <div><dt>Sichtbare Flächen</dt><dd>{number(data.visibleSurfaces)} / {number(data.registeredSurfaces)}</dd></div>
        <div><dt>Hintergrundbudget</dt><dd>{number(data.effectiveBackdropBudget)}</dd></div>
        <div><dt>Benachrichtigung</dt><dd>{ms(data.listenerNotifyDurationMs)}</dd></div>
        <div><dt>Verzögerung</dt><dd>{number(data.lagPressure)}</dd></div>
        <div><dt>Verlorene Bilder (geschätzt)</dt><dd>{number(data.droppedFrameEstimate)}</dd></div>
        <div><dt>Regelverstöße</dt><dd>{number(data.invariantViolations)}</dd></div>
        <div><dt>Erste Fläche</dt><dd>{data.surfaces[0]?.id ?? '–'}</dd></div>
      </dl>
    </details>}
    {dev && active && data && <SurfaceBoundsDebugOverlay enabled={bounds} surfaces={data.surfaces}/>}
  </>
}
