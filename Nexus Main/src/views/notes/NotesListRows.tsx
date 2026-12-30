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
  width: 30, height: 30, padding: 0, display: "grid", placeItems: "center",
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
        gap: 6,
        position: "relative",
        ["--nx-row-hover-bg" as any]: "rgba(255,255,255,0.05)",
      }}
    >
      <div
        role="button"
        tabIndex={0}
        aria-current={active ? "true" : undefined}
        aria-label={n.title || "Unbenannte Notiz"}
        onClick={() => onSelect(n.id)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          onSelect(n.id);
        }}
        style={{ minWidth: 0, cursor: "pointer", borderRadius: 4 }}
      >
        <div
          className="nx-notes-list-excerpt"
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            fontSize: 13,
            fontWeight: 650,
          }}
        >
          <span
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              flex: 1,
            }}
          >
            {n.dirty && (
              <span
                style={{ color: accent, fontSize: 7, flexShrink: 0 }}
              >
                ●
              </span>
            )}
            {n.title}
          </span>
        </div>
        <div
          style={{
            fontSize: 11,
            opacity: 0.54,
            marginTop: 6,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {noteExcerpt(n.content.replace(/<!-- nexus-guide-version:[^>]*-->/g, ""))}
        </div>
        <div
          className="nx-notes-list-tags"
          style={{
            display: "flex",
            gap: 5,
            marginTop: 8,
            flexWrap: "wrap",
          }}
        >
          <time dateTime={n.updated}>{new Date(n.updated).toLocaleDateString("de-DE", { day: "numeric", month: "short" })}</time>
          {n.tags.slice(0, 2).map((tag) => (
            <span
              key={tag}
              style={{
                maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                fontSize: 9.5,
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
