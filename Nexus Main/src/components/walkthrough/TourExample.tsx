import React, { useState } from "react";
import {
  AlarmClock, AlarmClockCheck, Bell, CalendarDays, Check, ChevronRight, Circle, CircleCheck,
  CircleDashed, ClipboardCopy, Code2, FileText, FolderOpen, Laptop, LockKeyhole, MapPin,
  Moon, Search, Sun, UserRound,
} from "lucide-react";
import { writeClipboardTextSafely } from "@nexus/core/canvas/markdownSafety";

// These controls have only component state. Switching topics discards the sample.
const examples: Record<string,[string,string,string,string]> = {
  dashboard: ["Morgen · 09:00", "Stadtführung", "Nächste Aufgabe", "Wanderroute planen"],
  notes: ["Markdown", "## Packliste\n- [x] Kamera\n- [ ] Ladekabel", "Vorschau", "Packliste"],
  tasks: ["Offen", "Fahrkarten buchen", "Erledigt", "Fahrkarten buchen"],
  reminders: ["Heute", "Blumen gießen", "15 Min. verschoben", "Blumen gießen"],
  files: ["Nexus-Inhalte", "Reiseideen · Notiz", "Ordnerdateien", "Fotos / Hafen.jpg"],
  canvas: ["Reise ans Meer", "Zugverbindung prüfen und ein Zimmer in Hafennähe suchen.", "Hotel", "Zug"],
  flux: ["Alle Hinweise", "Hotel buchen · wartet auf Reisedatum", "Handlungsfähig", "Reisedatum festlegen"],
  code: ["Archiv · 2 Dateien", "route.ts   ·   stationen.json", "route.ts", "const ziel = 'Lissabon'"],
  settings: ["Nacht", "Meine Reise", "Tag", "Meine Reise"],
  info: ["Markdown", "**Anreise** mit dem Zug", "Vorschau", "Anreise mit dem Zug"],
  "account-setup": ["Auf diesem Gerät", "Notizen · Aufgaben · Canvas", "Im Konto", "Tarif · Downloads"],
  finish: ["Spotlight", "task: Unterkunft suchen", "Aufgabenentwurf", "Unterkunft suchen"],
};
const switches: Record<string, [string,string]> = {
  dashboard:["Aufgabe zeigen","Termin zeigen"], calendar:["Zeit einplanen","Zeitblock entfernen"],
  notes:["Vorschau","Markdown"], tasks:["Abhaken","Wieder öffnen"], reminders:["15 Min. später","Zurücksetzen"],
  files:["Zum Ordner","Zu Nexus"], flux:["Handlungsfähig","Alles anzeigen"], code:["Datei lesen","Zum Archiv"],
  settings:["Hell","Dunkel"], info:["Vorschau","Markdown"], "account-setup":["Konto zeigen","Gerät zeigen"], finish:["Enter","Zurück"],
};

export function TourExample({name}:{name:string}) {
  const [mode, setMode] = useState(0);
  const [a,b,c,d] = examples[name] ?? [];
  const canvas = name === "canvas";
  const markdown = name === "notes" || name === "info";
  const [copied, setCopied] = useState("");
  const Icons = {
    dashboard: [CalendarDays, Circle], tasks: [Circle, CircleCheck], reminders: [Bell, AlarmClockCheck],
    files: [FileText, FolderOpen], flux: [LockKeyhole, CircleDashed], "account-setup": [Laptop, UserRound],
    settings: [Moon, Sun], code: [FolderOpen, Code2], finish: [Search, Circle],
  } as const;
  const Icon = Icons[name as keyof typeof Icons]?.[mode] ?? FileText;
  return <div className="nx-tour-demo">
    <div><small>Beispiel</small>
      {markdown && <button type="button" aria-label="Markdown kopieren" onClick={async () => {
        const ok = await writeClipboardTextSafely(b).catch(() => false);
        setCopied(ok ? "Kopiert" : "Kopieren fehlgeschlagen");
        if (!ok) setMode(0);
      }}><ClipboardCopy /><span role="status">{copied || "Kopieren"}</span></button>}
      {canvas ? [100,55,25].map((zoom,i)=><button type="button" key={zoom} aria-pressed={i===mode} onClick={()=>setMode(i)}>{zoom} %</button>)
        : <button type="button" onClick={()=>setMode(1-mode)}>{switches[name][mode]}<ChevronRight /></button>}
    </div>
    <div className="nx-tour-scene" aria-live="polite" aria-atomic="true" key={mode}>
      {canvas ? <>
        <div className="nx-tour-map" data-zoom={mode}>
          <div>{mode===0 && <MapPin />}<b>{a}</b>{mode!==2 && <span>{mode===0 ? b : "Zug und Unterkunft"}</span>}</div>
          <div><b>{c}</b><b>{d}</b></div>
        </div>
      </> : name === "calendar" ? <div className="nx-tour-diary">
        <div><small>Do · 14:00</small>
          {mode ? <span><AlarmClock />Route planen · 45 Min.</span> : <em>Kein Zeitblock</em>}
        </div>
        <div><small>Freitag</small><span><CalendarDays />Route planen · fällig</span></div>
      </div> : <div className="nx-tour-sample" data-topic={name} data-changed={!!mode}>
        <Icon />
        <div>
          <small>{mode ? c : a}</small>
          {markdown && !mode ? <code>{b}</code> :
            name === "notes" && mode ? <><b>{d}</b><span>☑ Kamera　☐ Ladekabel</span></> :
            name === "info" && mode ? <span><b>Anreise</b> mit dem Zug</span> :
            name === "code" && mode ? <code>{d}</code> : <span>{mode ? d : b}</span>}
        </div>
        {name === "reminders" && <time>{mode ? "17:15" : "17:00"}</time>}
        {name === "tasks" && <span className="nx-tour-progress" role="progressbar"
          aria-label="Fahrkarten buchen" aria-valuenow={mode * 100} />}
      </div>}
    </div>
  </div>;
}
