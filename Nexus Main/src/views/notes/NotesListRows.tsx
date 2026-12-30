import React from "react";
import { Pin, Trash2 } from "lucide-react";
import type { Note } from "../../store/appStore";
import { noteExcerpt } from "./notesDocumentSource";

type Actions = {
  onSelect: (id: string) => void;
  updateNote: (id: string, patch: Partial<Note>) => void;
  delNote: (id: string) => void;
  accent: string;
  rgb: string;
};

const actionStyle: React.CSSProperties = {
  width: 32, height: 32, padding: 0, display: "grid", placeItems: "center",
  border: "1px solid currentColor", borderRadius: 8, cursor: "pointer", background: "transparent",
};

const NoteRow = React.memo(function NoteRow({ note: n, active, onSelect, updateNote, delNote, accent, rgb }: Actions & { note: Note; active: boolean }) {
  return (
    <div
      role="group"
      aria-label={n.title || "Unbenannte Notiz"}
      className="group nx-surface-row nx-notes-list-row"
      data-active={active ? "true" : "false"}
      style={{
        padding: "13px 14px",
        borderRadius: 14,
        marginBottom: 9,
        background:
          active
            ? "rgba(255,255,255,0.1)"
            : "transparent",
        borderLeft: `2px solid ${active ? accent : "transparent"}`,
        display: "grid",
        gridTemplateColumns: "minmax(0, 1fr) auto",
        alignItems: "center",
        gap: "6px 8px",
        position: "relative",
        ["--nx-row-hover-bg" as any]: "rgba(255,255,255,0.05)",
      }}
    >
      <div
        role="button"
        title={n.title || "Unbenannte Notiz"}
        tabIndex={0}
        aria-current={active ? "true" : undefined}
        aria-label={n.title || "Unbenannte Notiz"}
        onClick={() => onSelect(n.id)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          onSelect(n.id);
        }}
        className="nx-note-select"
      >
        <div className="nx-note-entry-title">
          {n.dirty && <span aria-label="Ungespeichert" style={{ color: accent }}>● </span>}
          {n.title || "Unbenannte Notiz"}
        </div>
        <div className="nx-note-entry-summary">
          {noteExcerpt(n.content.replace(/<!-- nexus-guide-version:[^>]*-->/g, ""))}
        </div>
      </div>
      <div className="nx-notes-list-tags">
        <time dateTime={n.updated}>{new Date(n.updated).toLocaleDateString("de-DE", { day: "numeric", month: "short" })}</time>
        {n.tags.slice(0, 2).map((tag) => (
          <span
            key={tag}
            title={tag}
            style={{
              minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
              padding: "2px 7px",
              borderRadius: 10,
              background: `rgba(${rgb},0.12)`,
              color: accent,
            }}
          >
            {tag}
          </span>
        ))}
      </div>
      <div className="nx-daily-note-actions" style={{ display: "flex", gap: 4 }}>
        <button
          type="button"
          title={n.pinned ? "Lösen" : "Anheften"}
          aria-label={(n.pinned ? "Notiz lösen: " : "Notiz anheften: ") + (n.title || "Unbenannte Notiz")}
          aria-pressed={Boolean(n.pinned)}
          onClick={() => updateNote(n.id, { pinned: !n.pinned })}
          className="nx-interactive nx-bounce-target"
          style={{ ...actionStyle, color: n.pinned ? accent : "inherit" }}
        >
          <Pin size={14} fill={n.pinned ? "currentColor" : "none"} />
        </button>
        <button
          type="button"
          title="Notiz löschen"
          aria-label={"Notiz löschen: " + (n.title || "Unbenannte Notiz")}
          onClick={() => {
            if (window.confirm("„" + (n.title || "Ohne Titel") + "“ aus dem Workspace löschen?")) delNote(n.id);
          }}
          className="nx-interactive nx-bounce-target"
          style={{ ...actionStyle, color: "var(--nx-danger, #ef6868)" }}
        >
          <Trash2 size={14} />
        </button>
      </div>
    </div>
  );
});

export const NotesListRows = React.memo(function NotesListRows({ notes, activeId, ...actions }: Actions & { notes: Note[]; activeId: string | null | undefined }) {
  return <>{notes.map(note => <NoteRow key={note.id} note={note} active={note.id === activeId} {...actions} />)}</>;
});
