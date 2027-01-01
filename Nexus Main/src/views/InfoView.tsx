import { InlineViewTools } from "../app/InlineViewTools";

const shortGuides: Record<string, string> = {
  dashboard: "Tagesplan und eigene Widgets anordnen.",
  calendar: "Termine und Arbeitszeit einplanen.",
  notes: "Texte schreiben und Aufgaben verknüpfen.",
  tasks: "Das Board nutzen und Fristen setzen.",
  reminders: "Zeitpunkt und Wiederholung einstellen.",
  files: "Inhalte im Workspace wiederfinden.",
  flux: "Dringende Einträge erkennen und ordnen.",
  canvas: "Ideen auf der Fläche verbinden.",
  code: "Gespeicherten Code lesen und exportieren.",
  settings: "Darstellung und Bedienung anpassen.",
};

import React, { useEffect, useRef, useState } from "react";
import { ArrowUpRight, BookOpen, Check, ChevronRight, ClipboardCopy, FileText, Keyboard, Layers, Search, ShieldCheck, Sparkles, Terminal, X, type LucideIcon } from "lucide-react";
import { writeClipboardTextSafely } from "@nexus/core/canvas/markdownSafety";
import { MAIN_VIEW_REGISTRY, type View } from "../app/mainViewRegistry";
import { guideFor, guideIds, type GuideId } from "../app/workspaceGuide";
import { NEXUS_TEMPLATE_PACKS, buildNexusTemplatePackMarkdown } from "../app/nexusTemplatePacks";
import { useTheme } from "../store/themeStore";
import { NOTES_MAGIC_DEFINITIONS_WITH_PLANNING, buildNotesMagicSnippetWithPlanning } from "./notes/notesMagicPlanning";
import { STANDARD_MARKDOWN, MAGIC_USE_CASES, TEMPLATE_NOTES } from "./info/examples";
import "./info/InfoView.css";

const Preview = React.lazy(() => import("./info/ExamplePreview"));
type Page = GuideId | "start" | "magic" | "markdown" | "templates" | "keys" | "spotlight" | "storage";
const references: [Page, string, LucideIcon][] = [
  ["markdown", "Markdown", FileText], ["magic", "Nexus Magic", Sparkles], ["templates", "Vorlagen", Layers],
  ["keys", "Tastenkürzel", Keyboard], ["spotlight", "Spotlight & Terminal", Terminal], ["storage", "Konto & Daten", ShieldCheck],
];
const extras = {
  spotlight: [
    ["Finden und öffnen", "Drücke zweimal kurz die Umschalttaste oder Strg + K. Gib einen Titel oder Befehl ein. Mit ↑ und ↓ wechselst du den Treffer, mit Enter öffnest du ihn und mit Esc schließt du die Suche."],
    ["Schnell erfassen", "Mit note: Leseliste, task: Rückruf, event: Konzert oder rem: Pflanzen gießen öffnest du einen Entwurf. Prüfe Zeit und Inhalt vor dem Speichern."],
    ["Direktbefehle", "view: Canvas wechselt die Ansicht. canvas: Reiseideen legt direkt einen Canvas an. code: beispiel.ts erzeugt eine Datei. Prüfe die ausgewählte Aktion vor Enter."],
    ["Anheften und Verlauf", "Die Stecknadel hält einen Befehl oben. Kürzlich verwendete Befehle erscheinen ebenfalls weiter vorn. In den Einstellungen kannst du Pins und Verlauf löschen."],
    ["Terminal", "Mit > help in Spotlight oder help im Terminal siehst du die eingebauten Nexus-Befehle. Mit den Pfeiltasten holst du frühere Eingaben zurück. Über die Aufnahme lassen sich Folgen von Befehlen als Makro wiederverwenden."],
  ],
  storage: [
    ["Konto und Zugang", "Dein Konto bestimmt, welche Bereiche du öffnen kannst. Der Rundgang und das Handbuch beachten dieselben Zugriffsrechte wie die Seitenleiste."],
    ["Arbeitsbereich auf diesem Gerät", "Deine Inhalte liegen lokal. Bei einem verbundenen Projektordner zeigt Dateien den Speicherort an. Die Anmeldung allein synchronisiert deine Projekte nicht mit einem anderen Gerät."],
    ["Eigene Kopie mitnehmen", "Wähle unter Einstellungen „Sichern und Zurücksetzen“. Dort kannst du ein Backup exportieren oder eine Sicherung vor der Wiederherstellung prüfen. Ein Designexport überträgt nur die Darstellung."],
    ["Externe Inhalte", "Ein Klick auf eine externe Seite oder das Anzeigen eines verlinkten Bildes kann eine Internetverbindung herstellen. Prüfe vor dem Teilen, welche Texte und Dateien enthalten sind."],
    ["Funktionsumfang", "Das Code-Archiv ist zum Lesen und Exportieren gedacht. ICS-Importe bilden Serientermine und Alarme nur eingeschränkt ab. Für Systemhinweise braucht Nexus die Erlaubnis deines Betriebssystems."],
  ],
};
const snippets = [
  ...STANDARD_MARKDOWN.map(({title, syntax, use}) => ({ id: title, group: "markdown", title, code: syntax, detail: use, tags: "" })),
  ...NOTES_MAGIC_DEFINITIONS_WITH_PLANNING.map(def => ({
    id: def.id, group: "magic", title: def.label, detail: MAGIC_USE_CASES[def.id] || def.desc,
    tags: def.fields.map(f => f.label).join(" "),
    code: buildNotesMagicSnippetWithPlanning(def.id, Object.fromEntries(def.fields.map(f => [f.key, f.placeholder]))).trim() || def.template.trim(),
  })),
];
const shortcuts = [
  { label: "Nexus", keys: [["Strg + K", "Spotlight öffnen"], ["Shift × 2", "Spotlight ein- oder ausblenden"], ["↑ / ↓", "Treffer auswählen"], ["Enter", "Ausgewählte Aktion ausführen"], ["Esc", "Suche oder Dialog schließen"]] },
  ...guideIds.map(guideFor).filter(g => g.keys),
];
const normalize = (s: string) => s.toLocaleLowerCase("de").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ß/g, "ss");

function Example({id, title, detail, code}: {id:string; title:string; detail:string; code:string}) {
  const [feedback, setFeedback] = useState("");
  const [preview, setPreview] = useState(false);
  const ref = useRef<HTMLPreElement>(null);
  const allowPreview = !["nexus-card", "Links & Bilder", "Wikilinks"].includes(id);
  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(""), 2700);
    return () => clearTimeout(timer);
  }, [feedback]);
  const copy = async () => {
    if (await writeClipboardTextSafely(code).catch(() => false)) setFeedback("Kopiert");
    else if (ref.current) {
      ref.current.focus();
      window.getSelection()?.selectAllChildren(ref.current);
      setFeedback("Mit Strg + C kopieren");
    }
  };
  return <article className="nx-manual-example">
    <header><h3>{title}</h3><button type="button" onClick={copy} aria-label={title + " kopieren"}>
      {feedback === "Kopiert" ? <Check /> : <ClipboardCopy />}<span role="status">{feedback || "Kopieren"}</span>
    </button></header>
    <p>{detail}</p>
    <pre ref={ref} tabIndex={0}><code>{code}</code></pre>
    {allowPreview && <details onToggle={e => setPreview(e.currentTarget.open)}><summary>Vorschau</summary>
      {preview && <React.Suspense fallback="Vorschau wird geladen…"><Preview content={code} /></React.Suspense>}
    </details>}
  </article>;
}

export function InfoView({ onOpenWalkthrough, onOpenView }: { onOpenWalkthrough?: () => void; onOpenView?: (view: View) => void }) {
  const theme = useTheme();
  const [page, setPage] = useState<Page>("start");
  const [query, setQuery] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const words = normalize(query.trim()).split(/\s+/).filter(Boolean);
  const searching = words.length > 0;
  const matches = (...text: string[]) => words.every(word => normalize(text.join(" ")).includes(word));
  const select = (next: Page) => { setPage(next); setQuery(""); if (body.current) body.current.scrollTop = 0; };
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey ||
        (e.target as HTMLElement)?.closest("input,textarea,select,[contenteditable=true],[role=dialog]") ||
        !root.current?.getClientRects().length || root.current.closest("[inert]") ||
        document.querySelector('dialog[open],[aria-modal="true"]:not([aria-hidden="true"])')) return;
      e.preventDefault(); field.current?.focus();
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, []);

  useEffect(() => {
    const current = root.current?.querySelector<HTMLElement>('nav [aria-current="page"]');
    const menu = current?.parentElement;
    if (!current || !menu) return;
    const observer = new ResizeObserver(() => {
      const row = current.getBoundingClientRect();
      const bounds = menu.getBoundingClientRect();
      if (row.top < bounds.top || row.bottom > bounds.bottom) {
        menu.scrollTop += row.top - bounds.top - 7;
      }
    });
    observer.observe(menu);
    return () => observer.disconnect();
  }, [page, searching]);

  const nav = (id: Page, title: string, Icon: LucideIcon) => <button key={id} type="button" aria-current={!searching && page === id ? "page" : undefined} onClick={() => select(id)}><Icon />{title}</button>;
  const examples = snippets.filter(item => (searching || item.group === page) && matches(item.title, item.code, item.detail, item.tags, item.group, item.id));
  const packs = (searching || page === "templates") ? NEXUS_TEMPLATE_PACKS.filter(pack => {
    const example = TEMPLATE_NOTES[pack.id];
    return matches("Vorlagen", pack.title, pack.summary, ...pack.tags, example?.title ?? "", example?.detail ?? "", example?.code ?? "");
  }) : [];
  const keys = (searching || page === "keys") ? shortcuts.map(group => ({...group, keys: group.keys?.filter(pair => matches("Tastenkürzel", group.label, ...pair))})).filter(group => group.keys?.length) : [];
  const sections = [...guideIds.map(id => ({ id, ...guideFor(id) })), ...(["spotlight", "storage"] as const).map(id => ({
    id, label: references.find(([key]) => key === id)![1], title: "", intro: "", topics: extras[id],
  }))].filter(group => searching || group.id === page).map(group => ({ ...group,
    topics: group.topics.filter(row => matches(group.id, group.label, group.title, group.intro, ...row)),
  })).filter(group => group.topics.length);
  const empty = !sections.length && !examples.length && !packs.length && !keys.length;
  const home = !searching && page === "start";
  return <div className="nx-info-root" ref={root} style={{"--ink":theme.accent, "--iris":theme.accent2} as React.CSSProperties}>
    <header className="nx-manual-top">
      <h1><BookOpen />Nexus Handbuch</h1>
      <div className="nx-manual-search"><Search /><input ref={field} aria-label="Handbuch durchsuchen" aria-keyshortcuts="/" placeholder="Im Handbuch suchen…" value={query} onChange={e => {setQuery(e.target.value); if (body.current) body.current.scrollTop = 0;}} onKeyDown={e => { if (e.key === "Escape") {e.preventDefault(); e.stopPropagation(); setQuery("");} }} />
        {query ? <button type="button" aria-label="Suche leeren" onClick={() => {setQuery("");field.current?.focus();}}><X /></button> : <kbd aria-hidden="true">/</kbd>}</div>
      {onOpenWalkthrough && <button type="button" onClick={onOpenWalkthrough} title="Rundgang starten" aria-label="Rundgang"><Sparkles /><span>Rundgang</span></button>}
      <a href="https://nexusproject.dev" target="_blank" rel="noreferrer" aria-label="Nexus Website" title="Nexus Website öffnen"><span>Website</span> <ArrowUpRight /></a>
      <InlineViewTools />
    </header>
    <div className="nx-manual-body">
      <nav aria-label="Handbuch">
        {nav("start", "Übersicht", BookOpen)}
        <strong>Nachschlagen</strong>
        {references.map(row => nav(...row))}
        <strong>Bereiche</strong>
        {guideIds.map(id => nav(id, guideFor(id).label, MAIN_VIEW_REGISTRY[id].icon))}
      </nav>
      <main ref={body} tabIndex={-1}>
        {home && <>
          <div className="nx-manual-welcome"><h2>Was möchtest du ausprobieren?</h2>
            <p>Wähle einen Bereich oder nimm ein Beispiel direkt mit in deine Notizen.</p>
            <div>{references.slice(0,3).map(([id,title,Icon],i) =>
              <button type="button" key={id} onClick={() => select(id)}><Icon />{[STANDARD_MARKDOWN.length,NOTES_MAGIC_DEFINITIONS_WITH_PLANNING.length,NEXUS_TEMPLATE_PACKS.length][i]} {["Markdown-Beispiele","Magic-Elemente",title][i]}<ChevronRight /></button>)}</div>
          </div>
          <div className="nx-manual-directory">{guideIds.map(id => {
            const item = MAIN_VIEW_REGISTRY[id], guide = guideFor(id);
            return <button key={id} type="button" onClick={() => select(id)} style={{"--tone":item.color} as React.CSSProperties}>
              <item.icon /><span><b>{guide.label}</b>{shortGuides[id] ?? guide.intro}</span><ChevronRight /></button>;
          })}</div>
        </>}
        {searching && <h2 role="status">{empty ? "Keine Treffer" : "Ergebnisse"} für „{query.trim()}“</h2>}
        {empty && searching && <p>Probiere „Zeit planen“, „Checkliste“ oder „Zoom“.</p>}
        {sections.map(group => <section key={group.id} className="nx-manual-guide">
          <header><h2>{group.label}</h2>
            {searching ? <button type="button" onClick={() => select(group.id)}>Zum Kapitel <ChevronRight /></button> :
              group.id !== "info" && group.id !== "spotlight" && group.id !== "storage" && onOpenView &&
              <button type="button" onClick={() => onOpenView(group.id as GuideId)}>{group.label} öffnen <ArrowUpRight /></button>}
          </header>
          {!searching && group.intro && <p>{group.intro}</p>}
          <dl>{group.topics.map(([title,text]) => <div key={title}><dt>{title}</dt><dd>{text}</dd></div>)}</dl>
          {group.id === "storage" && <a href="https://nexusproject.dev/?page=account" target="_blank" rel="noreferrer">Konto auf der Website öffnen <ArrowUpRight /></a>}
        </section>)}
        {examples.length > 0 && <section>
          <h2>{page === "magic" && !searching ? "Nexus Magic" : searching ? "Kopierbare Beispiele" : "Markdown"}</h2>
          <p>In einer Notiz zur Bearbeitung wechseln, den gesamten Block einfügen und die Vorschau öffnen. Senkrechte Striche trennen die Felder.</p>
          <div className="nx-manual-examples">{examples.map(item => <Example key={item.id} {...item} />)}</div>
        </section>}
        {packs.length > 0 && <section className="nx-info-template-strip" aria-label="Template Packs">
          <h2>Projektvorlagen</h2>
          <p>Kopiere ein Beispiel in eine Notiz und passe den Text an. Boards und Checklisten bleiben in dieser Notiz. Deine Aufgaben und Projekte ändern sich dadurch nicht.</p>
          <div className="nx-manual-examples">{packs.map(pack => {
            const example = TEMPLATE_NOTES[pack.id] ?? {
              title: pack.title, detail: pack.summary, code: buildNexusTemplatePackMarkdown(pack),
            };
            return <Example key={pack.id} id={pack.id} {...example} />;
          })}</div>
        </section>}
        {keys.length > 0 && <section><h2>Tastenkürzel</h2><p>Die Kürzel hängen vom aktiven Bereich ab. Beim Schreiben haben die Textfelder Vorrang. Auf dem Mac kannst du meist ⌘ für Strg verwenden.</p>
          <div className="nx-manual-examples">{keys.map(group => <article key={group.label}><h3>{group.label}</h3>{group.keys?.map(([key,text]) => <p className="nx-manual-key" key={key}><kbd>{key}</kbd>{text}</p>)}</article>)}</div>
        </section>}
      </main>
    </div>
  </div>;
}
