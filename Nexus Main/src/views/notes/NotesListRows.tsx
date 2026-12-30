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

const NoteRow = React.memo(function NoteRow({ note: n, active, onSelect, updateNote, delNote, accent, rgb }: Actions & { note: Note; active: boolean }) {
  return (
    <div
      onClick={() => {
        onSelect(n.id);
      }}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        onSelect(n.id);
      }}
      role="button"
      tabIndex={0}
      className="group nx-surface-row nx-notes-list-row"
      data-active={active ? "true" : "false"}
      style={{
        padding: "13px 14px",
        borderRadius: 14,
        cursor: "pointer",
        marginBottom: 9,
        background:
          active
            ? "rgba(255,255,255,0.1)"
            : "transparent",
        borderLeft: `2px solid ${active ? accent : "transparent"}`,
        position: "relative",
        ["--nx-row-hover-bg" as any]: "rgba(255,255,255,0.05)",
      }}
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
        {n.pinned && (
          <Pin size={9} style={{ color: "#FFCC00", flexShrink: 0 }} />
        )}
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
      {(
        <div
          className="nx-notes-list-tags"
          style={{
            display: "flex",
            gap: 5,
            marginTop: 8,
            flexWrap: "wrap",
          }}
        >
          <time dateTime={n.updated}>{new Date(n.updated).toLocaleDateString("de-DE",{day:"numeric",month:"short"})}</time>
          {n.tags.slice(0, 2).map((tag) => (
            <span
              key={tag}
              style={{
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
      )}
      <div
        style={{
          position: "absolute",
          right: 6,
          top: 6,
          display: "flex",
          gap: 2,
          opacity: 0,
          transition: "opacity 0.15s",
        }}
        className="nx-daily-note-actions"
      >
        <button aria-label={(n.pinned ? "Lösen: " : "Anheften: ") + n.title} aria-pressed={!!n.pinned}
          onClick={(e) => {
            e.stopPropagation();
            updateNote(n.id, { pinned: !n.pinned });
          }}
          className="nx-interactive nx-bounce-target"
          style={{
            padding: 3,
            borderRadius: 5,
            border: "none",
            background: "rgba(255,255,255,0.1)",
            display: "flex",
          }}
        >
          <Pin
            size={9}
            style={{ color: n.pinned ? "#FFCC00" : undefined }}
          />
        </button>
        <button aria-label={"Notiz löschen: " + n.title}
          onClick={(e) => {
            e.stopPropagation();
            if (window.confirm("„" + (n.title || "Ohne Titel") + "“ aus dem Workspace löschen?")) delNote(n.id);
          }}
          className="nx-interactive nx-bounce-target"
          style={{
            padding: 3,
            borderRadius: 5,
            border: "none",
            background: "rgba(255,69,58,0.15)",
            color: "#FF453A",
            display: "flex",
          }}
        >
          <Trash2 size={9} />
        </button>
      </div>
    </div>
  );
});

export const NotesListRows = React.memo(function NotesListRows({ notes, activeId, ...actions }: Actions & { notes: Note[]; activeId: string | null | undefined }) {
  return <>{notes.map(note => <NoteRow key={note.id} note={note} active={note.id === activeId} {...actions} />)}</>;
});
