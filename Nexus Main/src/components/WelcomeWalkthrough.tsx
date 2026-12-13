import React, { useEffect, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, ChevronRight, Compass, RotateCcw, Search, ShieldCheck, X } from "lucide-react";
import { Glass } from "./Glass";
import { useTheme } from "../store/themeStore";
import { buildMotionRuntime } from "../lib/motionEngine";
import { MAIN_VIEW_REGISTRY, type View } from "../app/mainViewRegistry";
import { guideFor, type GuideId } from "../app/workspaceGuide";
import { TourExample } from "./walkthrough/TourExample";
import "./walkthrough/WelcomeWalkthrough.css";

type TourStep = { id: string; view: GuideId; exercise?: string; topics?: number[] };
type PersistedTour = { index: number; completed: string[]; tasks: string[] };
const TOUR_STORAGE_KEY = "nx-main-guided-tour-v2";

// Keep the chapter order and optional exercise IDs stable for returning users.
const STEPS: TourStep[] = [
  {
    id: "welcome",
    view: "dashboard",
  },
  {
    id: "account-setup",
    view: "settings", exercise: "account-checked",
  },
  {
    id: "dashboard",
    view: "dashboard", exercise: "dashboard-seen", topics: [0,3],
  },
  {
    id: "calendar",
    view: "calendar", exercise: "calendar-seen",
  },
  {
    id: "notes",
    view: "notes", exercise: "first-note",
  },
  {
    id: "tasks",
    view: "tasks", exercise: "first-task",
  },
  {
    id: "reminders",
    view: "reminders", exercise: "reminder-seen",
  },
  {
    id: "files",
    view: "files", exercise: "workspace-understood",
  },
  {
    id: "canvas",
    view: "canvas", exercise: "first-canvas-node", topics: [1,4,5],
  },
  {
    id: "flux",
    view: "flux", exercise: "flux-seen",
  },
  {
    id: "code",
    view: "code",
  },
  {
    id: "settings",
    view: "settings", exercise: "theme-chosen", topics: [0,3],
  },
  {
    id: "info",
    view: "info", exercise: "handbook-found",
  },
  {
    id: "finish",
    view: "dashboard",
  },
];

const clampIndex = (n: number) => Number.isInteger(n) ? Math.min(STEPS.length - 1, Math.max(0, n)) : 0;
function readProgress(): PersistedTour {
  try {
    const {index,completed,tasks} = JSON.parse(localStorage.getItem(TOUR_STORAGE_KEY) || "{}");
    return { index: clampIndex(index),
      completed: STEPS.filter(s => Array.isArray(completed) && completed.includes(s.id)).map(s => s.id),
      tasks: STEPS.flatMap(s => s.exercise && Array.isArray(tasks) && tasks.includes(s.exercise) ? [s.exercise] : []),
    };
  } catch { return {index:0,completed:[],tasks:[]}; }
}
function writeProgress(value: PersistedTour) {
  try { localStorage.setItem(TOUR_STORAGE_KEY, JSON.stringify(value)); } catch { /* Optional local history. */ }
}

const chapter = (item: TourStep) => {
  if (item.id === "welcome") return {label:"Entdecken", icon:Compass, color:"#44d9fc"};
  if (item.id === "account-setup") return {label:"Konto & Daten",icon:ShieldCheck,color:"#49ddbc"};
  if (item.id === "finish") return {label:"Spotlight",icon:Search,color:"#bea0ff"};
  return {...MAIN_VIEW_REGISTRY[item.view],label:guideFor(item.view).label};
};
const routes: [GuideId,string][] = [
  ["notes","Ideen festhalten"], ["calendar","Zeit einteilen"], ["canvas","Zusammenhänge sehen"], ["tasks","Aufgaben ordnen"],
];
const account = [
  ["Dein Konto","Deine Anmeldung regelt den Zugang zu den einzelnen Bereichen. Auf der Website findest du deinen Tarif und die Downloads."],
  ["Deine Projekte","Notizen, Aufgaben und Canvas bleiben auf deinem Gerät. Unter Dateien siehst du den aktiven Arbeitsbereich. In den Einstellungen kannst du eine Sicherung exportieren."],
];
const search = [
  ["Suchen","Drücke zweimal kurz Shift oder Strg + K. Tippe den Titel einer Notiz, einer Aufgabe oder eines Canvas. Mit den Pfeiltasten wählst du einen Treffer, Enter öffnet ihn."],
  ["Etwas anlegen","Mit „task: Unterkunft suchen“ öffnest du einen Aufgabenentwurf. Die Stecknadel neben einem Befehl hält ihn für später griffbereit."],
];

export function WelcomeWalkthrough({ open, onClose, onOpenView, availableViews=[] }: {
  open:boolean; onClose:()=>void; onOpenView:(view:View)=>void; availableViews?:View[];
}) {
  const theme = useTheme();
  const runtime = useMemo(() => buildMotionRuntime(theme), [theme]);
  const still = useReducedMotion() || runtime.reduced;
  const [progress,setProgress] = useState(readProgress);
  const [exploring,setExploring] = useState<View|null>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLElement>(null);
  const {index,completed,tasks} = progress;
  const step = STEPS[index];
  const guide = guideFor(step.view);
  const {icon:Icon,label,color} = chapter(step);
  const availableSet = useMemo(() => new Set(availableViews), [availableViews]);
  const canOpenStep = Boolean(step.view && (availableViews.length === 0 || availableSet.has(step.view)));
  const home = step.id === "welcome", setup = step.id === "account-setup", spotlight = step.id === "finish";
  const topics = setup ? account : spotlight ? search : (step.topics ?? [0,1]).map(i => guide.topics[i]);
  const style = {"--tone":color, "--iris":theme.accent2, "--nx-walkthrough-accent":color,
    "--nx-walkthrough-accent2":theme.accent2, "--guide-fg":theme.mode === "light" ? "#162036":"#f2f6ff",
    "--guide-bg":theme.mode === "light" ? "#f5f8ff":"#0b1326", "--guide-speed":still ? "0ms" : runtime.quickMs + "ms"} as React.CSSProperties;
  useEffect(() => { if (open) writeProgress(progress); else setExploring(null); }, [open,progress]);
  useEffect(() => {
    if (!open || exploring) return;
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.focus({preventScroll:true});
    return () => { if (previous?.isConnected && !document.querySelector(".nx-guided-tour-dock")) previous.focus({preventScroll:true}); };
  },[open,exploring]);
  useEffect(() => {
    if (!open || exploring) return;
    if (!dialog.current?.contains(document.activeElement)) {
      dialog.current?.focus({preventScroll:true});
    }
    content.current?.scrollTo(0,0);
    dialog.current?.querySelector('[aria-current="page"]')?.scrollIntoView({block:"nearest"});
  },[open, index,exploring]);
  const choose = (next:number) => setProgress(p => ({...p,index:clampIndex(next),
    completed:[...new Set([...p.completed,STEPS[clampIndex(next)].id])]}));
  const startExploring = (view: View) => {
    if (availableViews.length && !availableSet.has(view)) return;
    onOpenView(view);
    setExploring(view);
  };
  const reset = () => setProgress({index:0,completed:[],tasks:[]});
  if (!open) return null;
  if (exploring) return <aside className="nx-guided-tour-dock" style={style} aria-label="Rundgang pausiert">
    <Icon /><span><b>{label}</b>Deine Arbeitsdaten werden vom Rundgang nicht verändert. Eigene Änderungen bleiben erhalten.</span>
    <button type="button" onClick={()=>setExploring(null)}><ArrowLeft />Zum Rundgang</button>
    <button type="button" aria-label="Rundgang schließen" onClick={onClose}><X /></button>
  </aside>;

  return <div className="nx-walkthrough-overlay nx-guided-tour-overlay" style={style}
    onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <Glass glow disablePulse type="modal" className="nx-guided-tour-modal">
      <div ref={dialog} className="nx-guided-tour-dialog" tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="nx-tour-title"
        onKeyUp={e => e.stopPropagation()}
        onKeyDown={e => {
          e.stopPropagation();
          if (e.key === "Escape") {e.preventDefault();onClose();}
          if (e.key !== "Tab") return;
          const items = e.currentTarget.querySelectorAll<HTMLElement>("button:enabled, a[href], input:enabled");
          const first = items[0], last = items[items.length-1];
          if (e.shiftKey && (e.target === first || e.target === dialog.current)) {e.preventDefault();last?.focus();}
          else if (!e.shiftKey && e.target === last) {e.preventDefault();first?.focus();}
        }}>
        <header><Compass /><strong>Nexus entdecken</strong>
          <button type="button" onClick={reset} title="Gelesene Themen und Übungen zurücksetzen" aria-label="Rundgang zurücksetzen"><RotateCcw /></button>
          <button type="button" onClick={onClose} aria-label="Rundgang schließen"><X /></button>
        </header>
        <div className="nx-tour-columns">
          <nav aria-label="Themen des Rundgangs">{STEPS.map((item,i) => {
            const entry = chapter(item);
            return <button type="button" key={item.id} onClick={()=>choose(i)} aria-current={i===index?"page":undefined}
              style={{"--swatch":entry.color} as React.CSSProperties}>
              <entry.icon />{entry.label}{completed.includes(item.id) && <Check aria-label="Angesehen" />}</button>;
          })}</nav>
          <main ref={content}>
            <motion.section key={step.id} initial={still ? false : {opacity:0.65,y:5}} animate={{opacity:1,y:0}}
              transition={{duration:still?0:Math.min(runtime.regularMs/1000,.22),ease:[.16,1,.3,1]}}>
              <div className="nx-tour-label"><Icon />{label}</div>
              <h2 id="nx-tour-title" aria-live="polite">{home?"Wofür möchtest du Nexus nutzen?":setup?"Was gehört zu deinem Konto?":spotlight?"Ein Suchfeld für den ganzen Arbeitsbereich":guide.title}</h2>
              {home ? <>
                <p>Such dir ein Thema aus. Die Beispiele kannst du hier ausprobieren, ohne etwas in deinem Projekt anzulegen.</p>
                <div className="nx-tour-choices">{routes.map(([id,text]) => {
                  const item = MAIN_VIEW_REGISTRY[id];
                  return <button key={id} type="button" style={{"--swatch":item.color} as React.CSSProperties} onClick={()=>choose(STEPS.findIndex(s=>s.id===id))}>
                    <item.icon /><b>{text}</b><span>{guideFor(id).label}<ChevronRight /></span></button>;
                })}</div>
                <p>Alle Themen sind frei wählbar. Du kannst den Rundgang jederzeit schließen und im Handbuch wieder öffnen.</p>
              </> : <>
                {!setup && !spotlight && <p>{guide.intro}</p>}
                <TourExample name={step.id} />
                <dl>{topics.map(([title,text])=><div key={title}><dt>{title}</dt><dd>{text}</dd></div>)}</dl>
                <div className="nx-tour-open">
                  {setup && <a href="https://nexusproject.dev/?page=account" target="_blank" rel="noreferrer">Konto aufrufen <ArrowUpRight /></a>}
                  {spotlight ? <button type="button" onClick={()=>{onClose(); window.dispatchEvent(new CustomEvent("nx-open-spotlight"));}}>Spotlight öffnen <Search /></button> :
                  <button type="button" disabled={!canOpenStep} onClick={()=>startExploring(step.view)}>{canOpenStep ? guide.label + " öffnen" : "Dieser Bereich ist nicht verfügbar"} <ArrowUpRight /></button>}
                  {step.exercise && <label><input type="checkbox" checked={tasks.includes(step.exercise)} onChange={()=>setProgress(p=>({...p,
                    tasks:p.tasks.includes(step.exercise!)?p.tasks.filter(id=>id!==step.exercise):[...p.tasks,step.exercise!]}))} />Ausprobiert</label>}
                </div>
              </>}
            </motion.section>
          </main>
        </div>
        <footer>
          {!home && <button type="button" onClick={()=>choose(0)}><ArrowLeft />Themen</button>}
          <button type="button" onClick={onClose}>{home ? "Selbst erkunden" : "Schließen"}</button>
          {!spotlight && <button type="button" onClick={()=>choose(index+1)}>{chapter(STEPS[index+1]).label}<ArrowRight /></button>}
        </footer>
      </div>
    </Glass>
  </div>;
}
