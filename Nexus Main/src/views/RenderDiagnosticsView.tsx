import { InlineViewTools } from "../app/InlineViewTools";
import React from "react";
import { Activity, CircleAlert, Cpu, Pause, Play, Timer } from "lucide-react";
import { RenderDiagnosticsPanel } from "../components/render/RenderDiagnosticsPanel";
import { ToolbarPreviewMatrix } from "../components/render/ToolbarPreviewMatrix";
import { subscribeRenderDiagnostics } from "../render/renderRuntime";
import type { RenderCoordinatorDiagnostics } from "@nexus/core";
import "./ToolsWorkspace.css";

type Sample = { at: number; ms: number; heap?: number };

function RendererOverview() {
  const [paused, setPaused] = React.useState(false);
  const [range, setRange] = React.useState(1);
  const [samples, setSamples] = React.useState<Sample[]>([]);
  const [stats, setStats] = React.useState<RenderCoordinatorDiagnostics | null>(null);
  const latest = React.useRef<RenderCoordinatorDiagnostics | null>(null);

  React.useEffect(() => {
    if (paused) return;
    const unsubscribe = subscribeRenderDiagnostics(value => { latest.current = value; });
    let count = 0;
    let start = performance.now();
    let frame = 0;
    const reset = () => { count = 0; start = performance.now(); };
    const measure = (now: number) => {
      const elapsed = now - start;
      count++;
      if (elapsed >= 1000 && !document.hidden) {
        const heap = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
        const sample = { at: now, ms: elapsed / count, heap };
        setSamples(previous => [...previous.slice(-899), sample]);
        setStats(latest.current);
        count = 0;
        start = now;
      }
      frame = requestAnimationFrame(measure);
    };
    document.addEventListener("visibilitychange", reset);
    frame = requestAnimationFrame(measure);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", reset);
      unsubscribe();
    };
  }, [paused]);

  const last = samples[samples.length - 1];
  const duration = range * 60000;
  const visible = samples.filter(sample => last.at - sample.at < duration);
  const ceiling = Math.ceil(Math.max(20, ...visible.map(point => point.ms)) / 5) * 5;
  const path = visible.map((point, index) => {
    const move = !index || point.at - visible[index - 1].at > 2200;
    return (move ? "M" : "L") + (600 - (last.at - point.at) / duration * 600) + " " + (180 - point.ms / ceiling * 180);
  }).join(" ");
  const format = (n?: number) => n == null ? "–" : n.toLocaleString("de-DE", { maximumFractionDigits: 2 }) + " ms";
  const metrics = [
    { label: "Bildrate", value: last ? Math.round(1000 / last.ms) + " FPS" : "–", Icon: Activity },
    { label: "Framezeit", value: format(last?.ms), Icon: Timer },
    { label: "JS-Speicher", value: last?.heap != null ? Math.round(last.heap / 1048576) + " MiB" : "–", Icon: Cpu },
    { label: "Regelverletzungen", value: stats?.invariantViolations ?? "–", Icon: CircleAlert },
  ];

  return (
    <>
      <header className="nt-row nt-heading">
        <div><h1>Diagnostics</h1><p>Renderer · {paused ? "Messung pausiert" : "Aktuelle Sitzung"}</p></div>
        <button type="button" className="nt-action" onClick={() => setPaused(!paused)}>
          {paused ? <><Play size={16}/> Fortsetzen</> : <><Pause size={16}/> Pausieren</>}
        </button>
        <InlineViewTools />
      </header>
      <div className="nt-metrics">
        {metrics.map(({ label, value, Icon }) => (
          <section className="nt-card" key={label}>
            <div className="nt-row">{label}<Icon size={18}/></div>
            <strong>{value}</strong>
          </section>
        ))}
      </div>
      <div className="nt-grid nt-runtime">
        <section className="nt-card nt-dark">
          <div className="nt-row">
            <h2>Render Diagnostics</h2>
            <div className="nt-actions">
              {[1, 5, 15].map(value => (
                <button type="button" className="nt-action" key={value} aria-pressed={range === value} onClick={() => setRange(value)}>{value} min</button>
              ))}
            </div>
          </div>
          <div className="nt-row"><span>Mittlere Framezeit pro Sekunde</span><strong>{ceiling} ms</strong></div>
          <div className="nt-plot">
            <svg viewBox="0 0 600 180" preserveAspectRatio="none" role="img" aria-label={"Framezeit der letzten " + range + " Minuten. Zuletzt " + format(last?.ms)}>
              {[0,45,90,135,180].map(y => <line key={y} x2="600" y1={y} y2={y} stroke="var(--nt-line)"/>)}
              <path d={path} fill="none" stroke="currentColor" strokeWidth="2.5" vectorEffect="non-scaling-stroke"/>
              {last && <circle cx="597" cy={180 - last.ms / ceiling * 180} r="3" fill="currentColor"/>}
            </svg>
          </div>
          <div className="nt-row"><span>−{range} min</span><span>{paused ? "Pause" : "Jetzt"}</span></div>
          <div className="nt-row nt-reading">
            <span>Auflösung <strong>{format(stats?.resolveDurationMs)}</strong></span>
            <span>Zuweisung <strong>{format(stats?.allocationDurationMs)}</strong></span>
            <span>Commit <strong>{format(stats?.lastCommitDurationMs)}</strong></span>
          </div>
        </section>
        <section className="nt-card">
          <div className="nt-row"><h2>Status</h2><span className="nt-tag">{stats?.phase ?? "–"}</span></div>
          {[
            ["Profil", stats?.tier],
            ["Framebudget", format(stats?.frameBudgetMs)],
            ["Flächen", stats?.registeredSurfaces],
            ["Sichtbar", stats?.visibleSurfaces],
            ["Dynamisch", stats?.dynamicSurfaces],
            ["Shader", stats?.shaderSurfaces],
            ["Burst", stats?.burstSurfaces],
          ].map(([label, value]) => (
            <div className="nt-row nt-reading" key={label}><span>{label}</span><strong>{value ?? "–"}</strong></div>
          ))}
        </section>
      </div>
    </>
  );
}

export function RenderDiagnosticsView() {
  const [expanded, setExpanded] = React.useState(false);
  return (
    <section className="nx-tools-page" aria-label="Render Diagnostics">
      <RendererOverview/>
      <details className="nt-more" onToggle={event => setExpanded(event.currentTarget.open)}>
        <summary>Live-Details · Flächen, Overlay und Toolbar-Vorschau</summary>
        {expanded && <div className="nt-pair"><RenderDiagnosticsPanel/><ToolbarPreviewMatrix/></div>}
      </details>
    </section>
  );
}
