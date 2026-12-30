import React from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowDown, ArrowUp, Clock, CornerDownLeft, Pin, Search, X, Sparkles } from "lucide-react";
import { Glass } from "../Glass";
import { getMotionFamilyRuntime, type MotionRuntime } from "../../lib/motionEngine";
import type { CommandItem } from "./types";
import "./CommandPanel.css";

const prefixes = [
  ["Notiz","note: ","notes"],["Aufgabe","task: ","tasks"],["Termin","event: ","calendar"],["Erinnerung","rem: ","reminders"],
  ["Canvas","canvas: ","canvas"],["Terminal","> "],
];
const types = {note:"Notiz", task:"Aufgabe", canvas:"Canvas", reminder:"Erinnerung", code:"Code",command:"Befehl"};
const typeLabel = (item: CommandItem) => item.id.startsWith("goto-") ? "Ansicht" :
  item.id.startsWith("preset-") ? "Theme" : item.id.startsWith("capture-") ? "Erstellen" : types[item.type];

export function CommandPanel({
  t, rgb, runtime, views, search, setSearch, list, selIdx, setSelIdx, onClose, onKeyDown,
  inputRef, onSelectItem, onTogglePin, isPinned, pinnedCommands, recentCommands,
}: {
  t: {accent:string;accent2:string;mode:string};
  rgb: string;
  runtime: MotionRuntime;
  search: string;
  setSearch: (v:string)=>void;
  views: string[];
  list: CommandItem[];
  selIdx: number;
  setSelIdx: (v:number)=>void;
  onClose: ()=>void;
  onKeyDown: (e:React.KeyboardEvent<HTMLInputElement>)=>void;
  inputRef: React.RefObject<HTMLInputElement>;
  onSelectItem: (item:CommandItem)=>void;
  onTogglePin: (id:string)=>void;
  isPinned: (id:string)=>boolean;
  pinnedCommands: CommandItem[];
  recentCommands: CommandItem[];
}) {
  const panel = React.useRef<HTMLDialogElement>(null);
  const results = React.useRef<HTMLDivElement>(null);
  const uid = React.useId();
  const recent = new Set(recentCommands.slice(0,6).map(item=>item.id));
  const selected = list[selIdx];
  const reduced = useReducedMotion() || runtime.reduced;
  const command = getMotionFamilyRuntime(runtime, "command");
  const input = (value:string) => {
    setSelIdx(0);
    setSearch(value);
    inputRef.current?.focus({preventScroll:true});
  };
  React.useLayoutEffect(() => {
    const el = panel.current!;
    el.showModal();
    inputRef.current?.focus({preventScroll:true});
    return () => el.close();
  },[inputRef]);
  React.useLayoutEffect(() => {
    const row = results.current?.children[selIdx] as HTMLElement | undefined;
    if (row && document.activeElement === inputRef.current) row.scrollIntoView({block:"nearest"});
  },[inputRef,selIdx,search,selected?.id]);
  const pin = (item:CommandItem) => {
    onTogglePin(item.id);
    inputRef.current?.focus({preventScroll:true});
    if (!search.trim()) setSelIdx(0);
  };
  const accent = selected?.color || t.accent;
  const heading = search.trim() ? "Treffer" : pinnedCommands.length ? "Angeheftet und Vorschläge" : "Vorschläge";
  return <motion.dialog ref={panel} aria-label="Spotlight" className="nx-spotlight"
    style={{"--tint":t.accent,"--secondary":t.accent2,"--focus-ink":accent,
      "--speed":reduced?"0ms":runtime.quickMs+"ms"} as React.CSSProperties}
    initial={reduced ? false : {opacity:0, y:-9, scale:0.985}}
    animate={{opacity:1,y:0,scale:1}}
    exit={reduced ? {opacity:0} : {opacity:0,y:-4,scale:.99}}
    transition={reduced ? {duration:0} : {...command.transition,opacity:{duration:.13}}}
    onCancel={event=>{event.preventDefault();onClose();}}
    onClick={event=>{if(event.target===event.currentTarget) onClose();}}
    onKeyDown={event=>{
      if(event.key==="Shift") return;
      event.stopPropagation();
      if (event.nativeEvent.isComposing) return;
      if (event.key==="Escape") {event.preventDefault();onClose();}
      if ((event.ctrlKey||event.metaKey) && event.key.toLowerCase()==="k") {event.preventDefault();inputRef.current?.select();}
    }}>
    <Glass type="modal" className="nx-command-panel" glow disablePulse performanceProfile="balanced" style={{
      borderRadius:22,border:`1px solid rgba(${rgb},.38)`,
      boxShadow:`0 30px 100px #02061b80, 0 0 38px rgba(${rgb},.18)`,
    }}>
      <div className="nx-finder">
        <header><Search />
          <input ref={inputRef} role="combobox" aria-expanded="true" aria-controls={uid}
            aria-autocomplete="list" aria-activedescendant={selected ? uid + selIdx : undefined}
            aria-label="Workspace durchsuchen und Befehle öffnen" autoComplete="off" spellCheck={false}
            placeholder="Suchen und Befehle…" value={search} onChange={e=>input(e.target.value)} onKeyDown={onKeyDown} />
          {search && <button type="button" aria-label="Suchtext löschen" onClick={()=>input("")}><X /></button>}
          <button type="button" aria-label="Suche schließen" onClick={onClose}>Esc</button>
        </header>
        <div className="nx-finder-fast" role="group" aria-label="Schnelleingabe">
          {prefixes.filter(([, ,view])=> !view || views.includes(view)).map(([label,value])=><button type="button" key={label} title={value.trim() + " …"}
            onClick={()=>input(value)} aria-pressed={search.startsWith(value)}>
            {label==="Terminal"?">":"+"} {label}
          </button>)}
        </div>
        <div className="nx-finder-meta"><span>{heading}</span>
          <span role="status">{list.length} Treffer{pinnedCommands.length ? " · " + pinnedCommands.length + " angeheftet" : ""}</span>
        </div>
        <div id={uid} role="listbox" aria-label="Suchergebnisse" ref={results} className="nx-command-results">
          {list.map((item,i)=>{
            const Icon=item.icon;
            const canPin=item.type==="command" && !/^(capture-|terminal-cmd-|goto-direct-)/.test(item.id);
            return <div key={item.id} className="nx-command-result" style={{"--hue":item.color||t.accent} as React.CSSProperties}>
              <button type="button" className="nx-finder-option" id={uid+i} role="option" aria-selected={i===selIdx}
                tabIndex={-1} title={item.label} onClick={()=>onSelectItem(item)}>
                <span className="nx-finder-icon"><Icon /></span>
                <span className="nx-finder-text">
                  <span>{item.label}</span>
                  {item.hint && item.hint !== item.label && <small>{item.hint}</small>}
                </span>
                {recent.has(item.id) && <Clock aria-label="Kürzlich verwendet" />}
                <small>{typeLabel(item)}</small>
              </button>
              {canPin && <button type="button" aria-label={item.label + (isPinned(item.id) ? " lösen" : " anheften")}
                className="nx-finder-pin" tabIndex={i===selIdx ? 0 : -1} title={isPinned(item.id)?"Lösen":"Anheften"} aria-pressed={isPinned(item.id)}
                onClick={()=>pin(item)}><Pin fill={isPinned(item.id)?"currentColor":"none"} /></button>}
            </div>;
          })}
        </div>
        {!list.length && <div className="nx-finder-empty"><Search /><b>Keine Treffer</b>
          <span>{/^(>|cmd:|term:)\s*$/.test(search) ? "Gib einen Befehl ein, zum Beispiel > help." : "Probiere einen kürzeren Titel oder wähle oben eine Aktion."}</span>
          <button type="button" onClick={()=>input("")}>Suche zurücksetzen</button>
        </div>}
        <footer><span><Sparkles />{selected?.hint || "Spotlight"}</span>
          {selected && <><kbd><ArrowUp/><ArrowDown/></kbd><button type="button" onClick={()=>onSelectItem(selected)}>
            {selected.type!=="command" || selected.id.startsWith("goto-") ? "Öffnen":"Ausführen"} <CornerDownLeft />
          </button></>}
        </footer>
      </div>
    </Glass>
  </motion.dialog>;
}
