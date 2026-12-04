import { CalendarDays, ChartNoAxesColumn, CheckSquare2, ChevronRight, CircleAlert, Columns3, FileText, Grid2X2, Image, List, Search, Sparkles, X } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { NexusMarkdown } from "../../components/NexusMarkdown";
import { NexusCodeBlock, NexusInlineCode } from "./NotesMagicRenderers";
import { NOTES_MAGIC_DEFINITIONS_WITH_PLANNING, buildNotesMagicSnippetWithPlanning } from "./notesMagicPlanning";

const templateGroups = [
  { title: "Struktur", ids: ["nexus-list", "nexus-checklist", "nexus-alert", "nexus-callout", "nexus-details", "badge"] },
  { title: "Planung", ids: ["nexus-progress", "nexus-timeline", "nexus-steps", "nexus-kanban", "nexus-task", "nexus-reminder"] },
  { title: "Darstellung", ids: ["nexus-grid", "nexus-card", "nexus-metrics", "nexus-quadrant"] },
  { title: "Vorlagen", ids: ["nexus-daily-brief", "nexus-decision-log"] },
];
const icons = {
  "nexus-list": List, "nexus-checklist": CheckSquare2, "nexus-alert": CircleAlert, "nexus-callout": CircleAlert,
  "nexus-details": ChevronRight, "nexus-progress": ChartNoAxesColumn, "nexus-timeline": CalendarDays,
  "nexus-steps": List, "nexus-kanban": Columns3, "nexus-task": CheckSquare2, "nexus-reminder": CalendarDays,
  "nexus-grid": Grid2X2, "nexus-card": Image, "nexus-metrics": ChartNoAxesColumn, "nexus-quadrant": Grid2X2,
  "nexus-daily-brief": FileText, "nexus-decision-log": FileText, badge: Sparkles,
};

export interface MagicModalProps {
  accent: string;
  light: boolean;
  onClose: () => void;
  onInsert: (snippet: string) => void;
}

export function MagicElementModal({ accent, light, onClose, onInsert }: MagicModalProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState("nexus-list");
  const [valuesByType, setValuesByType] = useState<Record<string, Record<string, string>>>({});
  const results = NOTES_MAGIC_DEFINITIONS_WITH_PLANNING.filter(type =>
    (type.label + " " + type.desc + " " + type.id).toLocaleLowerCase("de").includes(query.trim().toLocaleLowerCase("de")));
  const type = results.find(item => item.id === selected) ?? results[0];
  const values = type ? valuesByType[type.id] ?? Object.fromEntries(type.fields.map(field => [field.key, field.placeholder])) : {};
  const snippet = type ? buildNotesMagicSnippetWithPlanning(type.id, values) : "";
  const preview = useDeferredValue(snippet);
  const components = useMemo(() => ({
    code: ({ className, children }: React.ComponentProps<"code">) => className
      ? <NexusCodeBlock className={className} accent={accent}>{children}</NexusCodeBlock>
      : <NexusInlineCode accent={accent}>{children}</NexusInlineCode>,
  }), [accent]);

  useEffect(() => {
    const modal = dialog.current;
    modal?.showModal();
    search.current?.focus();
    return () => { modal?.close(); };
  }, []);

  return createPortal(<dialog ref={dialog} className="nx-notes-magic-dialog nx-notes-overlay"
    data-light={light} style={{ "--notes-accent": accent } as React.CSSProperties}
    aria-labelledby="nx-notes-magic-title" onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => {
      if (event.target !== event.currentTarget) return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose();
    }}>
    <header className="nx-notes-dialog-header">
      <Sparkles size={20} aria-hidden="true" />
      <h2 id="nx-notes-magic-title">Magic-Element einfügen</h2>
      <button type="button" className="nx-notes-icon-button" onClick={onClose} aria-label="Schließen"><X size={19} /></button>
    </header>
    <div className="nx-notes-template-layout">
      <nav className="nx-notes-template-sidebar" aria-label="Magic-Vorlagen">
        <label className="nx-notes-search-field"><Search size={16} /><input type="search" ref={search} value={query}
          onChange={event => setQuery(event.target.value)} aria-label="Vorlagen suchen" placeholder="Vorlagen suchen" /></label>
        <div className="nx-notes-template-list">
          {templateGroups.map(group => {
            const entries = group.ids.flatMap(id => results.find(item => item.id === id) ?? []);
            if (!entries.length) return null;
            return <section key={group.title}>
              <h3>{group.title}</h3>
              {entries.map(item => {
                const Icon = icons[item.id] ?? Sparkles;
                return <button key={item.id} type="button" onClick={() => setSelected(item.id)}
                  aria-pressed={type?.id === item.id}><Icon size={16} /><span>{item.label}</span></button>;
              })}
            </section>;
          })}
          {!results.length && <p>Keine passende Vorlage</p>}
        </div>
      </nav>
      {type && <div className="nx-notes-template-editor" key={type.id}>
        <h3>{type.label}</h3>
        <p>{type.desc}</p>
        {type.fields.map(field => {
          const props = { value: values[field.key] ?? "", onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
            const value = event.target.value;
            setValuesByType(previous => ({ ...previous, [type.id]: { ...values, [field.key]: value } }));
          } };
          return <label key={field.key}>{field.label}{field.multiline ? <textarea rows={4} {...props} /> : <input {...props} />}</label>;
        })}
        <section className="nx-notes-template-preview" aria-label="Vorschau">
          <h4>Vorschau</h4>
          <NexusMarkdown content={preview} components={components} />
        </section>
      </div>}
    </div>
    <footer className="nx-notes-dialog-footer">
      <button type="button" className="nx-notes-button" onClick={onClose}>Abbrechen</button>
      <button type="button" className="nx-notes-button nx-notes-primary" disabled={!type}
        onClick={() => onInsert(snippet)}>Einfügen</button>
    </footer>
  </dialog>, document.body);
}
