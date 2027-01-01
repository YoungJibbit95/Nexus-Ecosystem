import React, { useMemo } from "react";
import { flushSync } from "react-dom";
import {
  Copy,
  LocateFixed,
  SlidersHorizontal, PenLine, Palette, CalendarClock, Link2, Check, Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { DEFAULT_NODE_SIZES, useCanvas } from "../../../store/canvasStore";
import type {
  CanvasNode,
  CanvasNodePriority,
  CanvasNodeStatus,
} from "../../../store/canvasStore";
import { CanvasImageField } from "@nexus/core/canvas/CanvasImageField";
import "./CanvasInspector.css";
import { NODE_COLORS, getWidgetPreset } from "../constants";

import { CanvasInspectorSource, InspectorChecklist, reminderLocalValue } from "./CanvasInspectorSource";
import { NodeDocument } from "./nodeWidget/renderNodeWidgetContent";
import { priorities, statusNames } from "./nodeWidget/renderNodeWidgetTaskAndPlanningContent";

type CanvasInspectorProps = {
  navigate?: (view: string) => void;
  relatedWork?: React.ReactNode;
  node: CanvasNode | null;
  mode: "dark" | "light";
  accent: string;
  rgb: string;
  onUpdateNode: (patch: Partial<CanvasNode>) => void;
  onMoveNode: (x: number, y: number) => void;
  onResizeNode: (width: number, height: number) => void;
  onDuplicateNode: () => void;
  onDeleteNode: () => void;
  onFocusNode: () => void;
  onClose: () => void;
  onPromoteNode?: () => Promise<void>;
};

const STATUS_OPTIONS: CanvasNodeStatus[] = ["todo", "doing", "blocked", "done"];
const PRIORITY_OPTIONS: CanvasNodePriority[] = ["low", "mid", "high", "critical"];

const clampNumber = (value: number, fallback: number, min: number, max: number) => {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
};

const parseTagsInput = (value: string) =>
  value
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .slice(0, 40);

const baseButtonStyle: React.CSSProperties = {
  border: "1px solid rgba(255,255,255,0.12)",
  borderRadius: 8,
  background: "rgba(255,255,255,0.06)",
  color: "inherit",
  cursor: "pointer",
  height: 32,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 7,
  padding: "0 10px",
  fontSize: 11,
  fontWeight: 800,
};

function FieldLabel({ children }: { children: React.ReactNode }) {
  return <span className="nx-canvas-field-label">{children}</span>;
}

function NumberField({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const [draft, setDraft] = React.useState<string | null>(null);
  return (
    <label>
      <FieldLabel>{label}</FieldLabel>
      <input
        type="number"
        value={draft ?? Math.round(value)}
        min={min}
        max={max}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onBlur={(event) => {
          if (draft !== null && draft.trim()) {
            const next = clampNumber(event.currentTarget.valueAsNumber, value, min, max);
            if (next !== value) onChange(next);
          }
          setDraft(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key === "Escape") setDraft(null);
        }}
        style={fieldStyle}
      />
    </label>
  );
}

const fieldStyle: React.CSSProperties = {
  width: "100%",
  border: "1px solid rgba(255,255,255,0.12)",
  borderRadius: 8,
  background: "rgba(255,255,255,0.065)",
  color: "inherit",
  padding: "8px 9px",
  fontSize: 12,
  minWidth: 0,
};

export const CanvasInspector = React.memo(function CanvasInspector({
  node: savedNode,
  mode,
  accent,
  rgb,
  onUpdateNode: savePatch,
  onMoveNode,
  onResizeNode,
  onDuplicateNode,
  onDeleteNode,
  onFocusNode,
  onClose,
  onPromoteNode,
  relatedWork,
  navigate,
}: CanvasInspectorProps) {
  // The store batches patches per animation frame. A controlled input must
  // reflect each keystroke synchronously, including paste and IME composition.
  const [pending, setPending] = React.useState<Partial<CanvasNode> | null>(null);
  React.useLayoutEffect(() => { setPending(null); }, [savedNode]);
  const node = savedNode && pending ? { ...savedNode, ...pending } : savedNode;
  const onUpdateNode = (patch: Partial<CanvasNode>) => {
    setPending(previous => ({ ...previous, ...patch }));
    savePatch(patch);
  };
  const preset = useMemo(
    () => (node ? getWidgetPreset(node.type) : null),
    [node],
  );
  const tagsValue = useMemo(() => (node?.tags || []).join(", "), [node?.tags]);

  const [tagDraft, setTagDraft] = React.useState<string | null>(null);

  const editDocument = React.useCallback((content: string) => {
    if (node) useCanvas.getState().updateNode(node.id, { content });
  }, [node?.id]);
  const contentRef = React.useRef<HTMLTextAreaElement>(null);
  const bodyRef = React.useRef<HTMLDivElement>(null);
  if (!node) return null;
  const CardIcon = preset?.icon ?? PenLine;
  const markdown = node.type === "markdown" || node.type === "note";
  const jump = (group: string) => {
    const body = bodyRef.current;
    const target = body?.querySelector<HTMLElement>("[data-group=" + group + "]");
    if (!body || !target) return;
    target.focus({ preventScroll: true });
    // Only the inspector may move. scrollIntoView also scrolls the clipped app shell.
    const inset = parseFloat(getComputedStyle(body).scrollPaddingTop) || 0;
    body.scrollTop += target.getBoundingClientRect().top - body.getBoundingClientRect().top - body.clientTop - inset;
  };
  const insert = (before: string, sample: string, after = "") => {
    const field = contentRef.current;
    if (!field) return;
    const { selectionStart: start, selectionEnd: end, value } = field;
    const text = value.slice(start, end) || sample;
    const prefix = start && value[start - 1] !== "\n" ? "\n" + before : before;
    const suffix = end < value.length && value[end] !== "\n" ? after + "\n" : after;
    flushSync(() => onUpdateNode({content: value.slice(0,start) + prefix + text + suffix + value.slice(end)}));
    field.focus();
    field.setSelectionRange(start + prefix.length, start + prefix.length + text.length);
  };
  const code = node.type === "code" || node.type === "codefile";
  const hasSource = (node.type === "note" && node.linkedNoteId) || (node.type === "task" && node.linkedTaskId) ||
    (node.type === "reminder" && node.linkedReminderId) || (node.type === "codefile" && node.linkedCodeId);
  const risk = node.type === "risk";
  const reminder = node.type === "reminder";
  const progressLabel = risk ? "Eintrittswahrscheinlichkeit" : "Fortschritt";
  const progress = node.progress ?? (risk ? 45 : 0);

  const template = DEFAULT_NODE_SIZES[node.type];
  const sizedToContent = node.autoSize ?? (node.width === template.w && node.height === template.h && (node.nodeScale ?? 1) === 1);
  const nodeAccent = node.color || preset?.accent || accent;
  const contentLabel =
    node.type === "image" ? "Bildquelle" : hasSource ? "Eigener Inhalt ohne Verknüpfung" : code ? "Code" : "Inhalt";

  return (
    <aside
      className="nx-canvas-inspector" data-node-id={node.id} aria-label="Inspector"
      style={{
        ["--nx-canvas-inspector-rgb" as any]: rgb,
        ["--nx-canvas-inspector-accent" as any]: nodeAccent,
        ["--nx-canvas-inspector-bg" as any]:
          mode === "dark" ? "rgba(8,12,24,0.9)" : "rgba(255,255,255,0.92)",
      }}
    >
      <div className="nx-canvas-inspector-header">
        <div className="nx-canvas-inspector-icon"><CardIcon size={19} /></div>
        <div className="nx-canvas-inspector-title">
          <strong>{({goal:"Ziel", milestone:"Meilenstein", decision:"Entscheidung", risk:"Risiko"} as Record<string,string>)[node.type] || preset?.label || node.type}</strong>
          <span>{node.type === "image" ? "Weblinks erst nach Bestätigung laden." : "Änderungen erscheinen direkt auf der Karte."}</span>
        </div>
        <nav className="nx-inspector-jump" aria-label="Zum Abschnitt im Inspector">
          <button type="button" onClick={() => jump("content")}><PenLine />Inhalt</button>
          <button type="button" onClick={() => jump("plan")}><CalendarClock />Planung</button>
          <button type="button" onClick={() => jump("style")}><Palette />Design</button>
          <button type="button" onClick={() => jump("links")}><Link2 />Bezüge</button>
        </nav>
        <button
          type="button"
          onClick={onClose}
          title="Inspector schließen"
          aria-label="Inspector schließen"
          style={{
            ...baseButtonStyle,
            width: 30,
            padding: 0,
            borderRadius: 9,
          }}
        >
          <X size={14} />
        </button>
      </div>

      <div className="nx-canvas-inspector-body" ref={bodyRef}>
        <div className="nx-editor-group" data-group="content" tabIndex={-1}>
        <section className="nx-canvas-inspector-section nx-canvas-inspector-section--title">
          <FieldLabel>{hasSource ? "Kartentitel · unabhängig von der Quelle" : "Titel"}</FieldLabel>
          <input
            aria-label="Titel"
            placeholder="Titel der Karte"
            value={node.title}
            onChange={(event) => onUpdateNode({ title: event.currentTarget.value })}
            style={{ ...fieldStyle, fontWeight: 800 }}
          />
        </section>

        <CanvasInspectorSource node={node} navigate={navigate} onUpdateNode={onUpdateNode} />
        {node.type === "checklist" && <InspectorChecklist node={node} onUpdateNode={onUpdateNode} />}
        <section className="nx-canvas-inspector-section nx-canvas-inspector-section--content">
          <FieldLabel>{contentLabel}</FieldLabel>
          {markdown && !hasSource && <div className="nx-inspector-insert" role="group" aria-label="Markdown einfügen">
            <button type="button" onClick={() => insert("## ", "Überschrift")}>Überschrift</button>
            <button type="button" onClick={() => insert("- [ ] ", "Eintrag")}>Checkliste</button>
            <button type="button" onClick={() => insert("```nexus-callout\ninfo | ", "Hinweis", "\nDein Text\n```")}><Sparkles />Hinweis</button>
          </div>}
          {node.type === "image" ? <CanvasImageField
            key={node.id}
            content={node.content || ""}
            change={content => onUpdateNode({ content })}
            style={{ ...fieldStyle, minHeight: 116, resize: "vertical", lineHeight: 1.45 }}
          /> : <textarea
            ref={contentRef}
            placeholder={code ? "Code einfügen…" : markdown ? "Text oder Markdown einfügen…" : "Details ergänzen…"}
            aria-label={contentLabel}
            value={node.content || ""}
            onChange={(event) => onUpdateNode({ content: event.currentTarget.value })}
            spellCheck={!code}
            onKeyDown={event => {
              if (!code || event.key !== "Tab" || event.shiftKey || event.ctrlKey) return;
              event.preventDefault();
              const field = event.currentTarget;
              const start = field.selectionStart;
              flushSync(() => onUpdateNode({ content: field.value.slice(0, start) + "  " + field.value.slice(field.selectionEnd) }));
              field.setSelectionRange(start + 2, start + 2);
            }}
            style={{
              ...fieldStyle,
              minHeight: code ? 148 : 116,
              resize: "vertical",
              fontFamily:
                code
                  ? "ui-monospace, SFMono-Regular, Menlo, monospace"
                  : undefined,
              lineHeight: 1.45,
            }}
          />}
        </section>

        {!hasSource && markdown && /`{3}nexus-/.test(node.content) &&
          <section className="nx-inspector-magic">
            <FieldLabel>Magic-Blöcke bearbeiten</FieldLabel>
            <NodeDocument content={node.content} edit={editDocument} accent={nodeAccent} />
          </section>}
        {code && (
          <section className="nx-canvas-inspector-section nx-canvas-inspector-section--language">
            <FieldLabel>Sprache</FieldLabel>
            <input
              aria-label="Sprache"
              value={node.codeLang || ""}
              placeholder="typescript"
              onChange={(event) => onUpdateNode({ codeLang: event.currentTarget.value })}
              style={fieldStyle}
            />
          </section>
        )}

        </div>
        <div className="nx-editor-group" data-group="plan" tabIndex={-1}>
        <h3><CalendarClock />Planung</h3>
        {hasSource && <small>Diese Angaben gelten für die Karte. Öffne die Quelle, um den verknüpften Eintrag zu ändern.</small>}
        {reminder && !hasSource && <small>Für eine Benachrichtigung verknüpfe eine Erinnerung. Die Uhrzeit der Karte dient zur Anzeige.</small>}
        <section
          className="nx-canvas-inspector-section nx-canvas-inspector-section--state"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
            gap: 9,
          }}
        >
          <div>
            <FieldLabel>Status</FieldLabel>
            <select
              aria-label="Status"
              value={node.status || "todo"}
              onChange={(event) =>
                onUpdateNode({ status: event.currentTarget.value as CanvasNodeStatus })
              }
              style={fieldStyle}
            >
              {STATUS_OPTIONS.map((status) => (
                <option key={status} value={status}>
                  {statusNames[status]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <FieldLabel>Priorität</FieldLabel>
            <select
              aria-label="Priorität"
              value={node.priority || "mid"}
              onChange={(event) =>
                onUpdateNode({
                  priority: event.currentTarget.value as CanvasNodePriority,
                })
              }
              style={fieldStyle}
            >
              {PRIORITY_OPTIONS.map((priority) => (
                <option key={priority} value={priority}>
                  {priorities[priority]}
                </option>
              ))}
            </select>
          </div>
        </section>

        <section className="nx-canvas-inspector-section nx-canvas-inspector-section--progress">
          <FieldLabel>{progressLabel} {Math.round(progress)}%</FieldLabel>
          <input
            type="range"
            aria-label={progressLabel}
            min={0}
            max={100}
            value={progress}
            onChange={(event) => onUpdateNode({ progress: Number(event.currentTarget.value) })}
            style={{ width: "100%", accentColor: nodeAccent }}
          />
        </section>

        {risk && <NumberField label="Auswirkung (1–10)" value={node.effort ?? 7} min={1} max={10}
          onChange={effort => onUpdateNode({ effort })} />}
        <section
          className="nx-canvas-inspector-section nx-canvas-inspector-section--owner"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
            gap: 9,
          }}
        >
          <div>
            <FieldLabel>Zuständig</FieldLabel>
            <input
              aria-label="Zuständig"
              value={node.owner || ""}
              onChange={(event) => onUpdateNode({ owner: event.currentTarget.value })}
              style={fieldStyle}
            />
          </div>
          <div>
            <FieldLabel>Fällig</FieldLabel>
            <input
              type={reminder ? "datetime-local" : "date"}
              aria-label="Fällig"
              value={reminder ? reminderLocalValue(node.dueDate) : node.dueDate?.slice(0, 10) || ""}
              onChange={(event) => {
                const value = event.currentTarget.value;
                onUpdateNode({ dueDate: value && reminder ? new Date(value).toISOString() : value || undefined });
              }}
              style={fieldStyle}
            />
          </div>
        </section>

        <section className="nx-canvas-inspector-section nx-canvas-inspector-section--tags">
          <FieldLabel>Tags · mit Kommas trennen</FieldLabel>
          <input
            aria-label="Tags"
            value={tagDraft ?? tagsValue}
            onChange={(event) => {
              setTagDraft(event.currentTarget.value);
              onUpdateNode({ tags: parseTagsInput(event.currentTarget.value) });
            }}
            onBlur={() => setTagDraft(null)}
            placeholder="Idee, Reise, Sommer"
            style={fieldStyle}
          />
        </section>

        </div>
        <div className="nx-editor-group" data-group="style" tabIndex={-1}>
        <h3><Palette />Farbe und Größe</h3>
        <section className="nx-canvas-inspector-section nx-canvas-inspector-section--color">
          <button className="nx-reset-color" type="button" onClick={() => onUpdateNode({color:preset?.accent || accent})}>Standardfarbe</button>
          <div className="nx-color-options">
            {NODE_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                onClick={() => onUpdateNode({ color })}
                title={color}
                aria-pressed={nodeAccent.toLowerCase() === color.toLowerCase()}
                aria-label={`Farbe ${color}`}
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: 999,
                  border:
                    nodeAccent.toLowerCase() === color.toLowerCase()
                      ? "2px solid white"
                      : "1px solid rgba(255,255,255,0.18)",
                  background: color,
                  cursor: "pointer",
                  boxShadow:
                    nodeAccent.toLowerCase() === color.toLowerCase()
                      ? `0 0 0 2px ${color}55`
                      : "none",
                }}
              >{nodeAccent.toLowerCase() === color.toLowerCase() && <Check size={15} strokeWidth={3} />}</button>
            ))}
          </div>
        </section>

        <section
          className="nx-canvas-inspector-section nx-canvas-inspector-section--geometry"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
            gap: 9,
          }}
        >
          <button type="button" className="nx-node-sizing" aria-pressed={sizedToContent}
            style={{ ...baseButtonStyle, gridColumn: "1 / -1" }}
            onClick={() => onUpdateNode({ autoSize: !sizedToContent, width: node.width, height: node.height })}>
            <SlidersHorizontal size={14} />Größe an Inhalt anpassen <b>{sizedToContent ? "An" : "Aus"}</b>
          </button>
          <small style={{gridColumn:"1 / -1"}}>Eigene Maße schalten die automatische Größe aus. X und Y bestimmen die Position.</small>
          <NumberField label="X" value={node.x} min={-100000} max={100000} onChange={(x) => onMoveNode(x, node.y)} />
          <NumberField label="Y" value={node.y} min={-100000} max={100000} onChange={(y) => onMoveNode(node.x, y)} />
          <NumberField label="Breite" value={node.width} min={120} max={1600} onChange={(width) => onResizeNode(width, node.height)} />
          <NumberField label="Höhe" value={node.height} min={80} max={1400} onChange={(height) => onResizeNode(node.width, height)} />
        </section>

        </div>
        <div className="nx-editor-group" data-group="links" tabIndex={-1}>
        <h3><Link2 />Verknüpfte Arbeit</h3>
        {relatedWork && <div className="nx-canvas-inspector-related">{relatedWork}</div>}
        {onPromoteNode && !node.linkedTaskId && (
          <div className="nx-canvas-inspector-related">
            <button type="button" style={baseButtonStyle} onClick={() => void onPromoteNode()}>Als Aufgabe dauerhaft übernehmen</button>
          </div>
        )}
        </div>
      </div>
      <div className="nx-canvas-inspector-actions">
          <button type="button" onClick={onFocusNode} style={baseButtonStyle}>
            <LocateFixed size={13} />
            Fokus
          </button>
          <button type="button" onClick={onDuplicateNode} style={baseButtonStyle}>
            <Copy size={13} />
            Duplizieren
          </button>
          <button
            type="button"
            onClick={onDeleteNode}
            style={{
              ...baseButtonStyle,
              color: "#FF453A",
              borderColor: "rgba(255,69,58,0.26)",
              background: "rgba(255,69,58,0.1)",
            }}
          >
            <Trash2 size={13} />
            Löschen
          </button>
      </div>
    </aside>
  );
});
