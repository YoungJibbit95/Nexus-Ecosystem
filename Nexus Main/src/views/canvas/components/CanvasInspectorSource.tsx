import React, { useState } from "react";
import { ArrowUpRight, Plus, Trash2 } from "lucide-react";
import { requestEntityNavigation } from "@nexus/core/planning/entityNavigation";
import { workspaceOperation } from "@nexus/core/storage/workspaceOperation";
import { openProductTarget } from "../../../app/useProductNavigation";
import { useApp } from "../../../store/appStore";
import { useCanvas, type CanvasNode } from "../../../store/canvasStore";

type Props = {
  node: CanvasNode;
  navigate?: (view: string) => void;
  onUpdateNode: (patch: Partial<CanvasNode>) => void;
};

const sources = {
  note: { key: "linkedNoteId", label: "Notiz" },
  task: { key: "linkedTaskId", label: "Aufgabe" },
  codefile: { key: "linkedCodeId", label: "Code-Datei" },
  reminder: { key: "linkedReminderId", label: "Erinnerung" },
} as const;

export function CanvasInspectorSource({ node, navigate, onUpdateNode }: Props) {
  const { type } = node;
  const [query, setQuery] = useState("");
  const items = useApp(state => type === "note" ? state.notes : type === "task" ? state.tasks :
    type === "codefile" ? state.codes : type === "reminder" ? state.reminders : null);
  if (!items || !(type in sources)) return null;
  const { key, label } = sources[type as keyof typeof sources];
  const id = node[key];
  const found = id && items.some(item => item.id === id);
  const displayName = (item: typeof items[number]) => ("name" in item ? item.name : item.title) || "Ohne Titel";
  const choices = query.trim() ? items.filter(item => item.id === id || displayName(item).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())) : items;
  const open = () => {
    if (!id || !navigate || workspaceOperation.isActive()) return;
    if (type === "note") {
      requestEntityNavigation("main", { kind: "note", id });
      navigate("notes");
    } else if (type === "task" || type === "reminder") openProductTarget({ kind: type, id }, navigate);
  };
  return <section className="nx-node-source">
    {items.length > 10 && <input type="search" aria-label="Quelle suchen" placeholder={label + " suchen…"} value={query} onChange={event => setQuery(event.target.value)} />}
    <label>
      <span className="nx-canvas-field-label">{label} verknüpfen</span>
      <select value={id || ""} onChange={event => { onUpdateNode({ [key]: event.target.value || undefined }); setQuery(""); }}>
        <option value="">Eigener Karteninhalt</option>
        {id && !found && <option value={id}>Verknüpfung nicht verfügbar</option>}
        {choices.map(item => <option key={item.id} value={item.id}>{displayName(item)}</option>)}
      </select>
    </label>
    {query && !choices.some(item => item.id !== id) && <small role="status">Keine weiteren Treffer.</small>}
    {id && <small>{found ? "Die Karte zeigt die Quelle. Wähle „Eigener Karteninhalt“, um deinen eigenen Text wieder anzuzeigen." : "Die Quelle fehlt. Wähle einen anderen Eintrag oder deinen eigenen Inhalt."}</small>}
    {found && type !== "codefile" && navigate && <button type="button" onClick={open}>
      <ArrowUpRight size={14} />{label} öffnen
    </button>}
  </section>;
}

export function InspectorChecklist({ node, onUpdateNode }: Props) {
  const [entry, setEntry] = useState("");
  const items = node.items ?? [];
  return <section className="nx-node-source">
    <span className="nx-canvas-field-label">Checkliste · {items.filter(item => item.done).length} von {items.length} erledigt</span>
    {items.map((item, index) => <div key={item.id}>
      <input type="checkbox" checked={item.done} aria-label={`Eintrag ${index+1} erledigt`}
        onChange={() => onUpdateNode({ items: items.map(value => value.id === item.id ? { ...value, done: !value.done } : value) })} />
      <input aria-label={`Eintrag ${index + 1}`} value={item.text} onChange={event =>
        onUpdateNode({ items: items.map(value => value.id === item.id ? { ...value, text: event.target.value } : value) })} />
      <button type="button" aria-label={`Eintrag ${index + 1} löschen`} onClick={() => useCanvas.getState().deleteChecklistItem(node.id, item.id)}><Trash2 size={15} /></button>
    </div>)}
    <form onSubmit={event => {
      event.preventDefault();
      if (!entry.trim()) return;
      useCanvas.getState().addChecklistItem(node.id, entry.trim());
      setEntry("");
    }}>
      <input value={entry} onChange={event => setEntry(event.target.value)} aria-label="Neuer Eintrag" placeholder="Neuer Eintrag" />
      <button type="submit" disabled={!entry.trim()} aria-label="Eintrag hinzufügen"><Plus size={16} /></button>
    </form>
  </section>;
}

// datetime-local uses wall time. Slicing ISO strings would shift reminders by the zone offset.
export function reminderLocalValue(value?: string) {
  if (!value) return "";
  if (value.length === 10) return value + "T00:00";
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "";
}
