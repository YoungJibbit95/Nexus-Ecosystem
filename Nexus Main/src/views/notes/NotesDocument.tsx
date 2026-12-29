import { ArrowDown, ArrowUp, Check, Edit3, GripVertical, Plus, Trash2 } from "lucide-react";
import React, { createContext, memo, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useDocumentSections } from "./useDocumentSections";
import type { Components } from "react-markdown";
import { NexusMarkdown } from "../../components/NexusMarkdown";
import { NexusCodeBlock, NexusInlineCode, type NotesMagicPlanningActions } from "./NotesMagicRenderers";
import { NOTES_MAGIC_DEFINITIONS_WITH_PLANNING } from "./notesMagicPlanning";
import { moveDocumentBlock, readMagicFence, replaceSource, sourceRange, type SourceRange } from "./notesDocumentSource";

type PositionedNode = Parameters<typeof sourceRange>[0];
type MarkdownNode = NonNullable<PositionedNode> & {
  type: string;
  lang?: string;
  data?: { hProperties?: Record<string, string> };
  children?: MarkdownNode[];
};

function documentPositions(offset = 0, nextHeading?: SourceRange) {
  return (tree: MarkdownNode) => {
    // Editing and drag/drop use UTF-16 offsets into the complete source, even
    // for inline badges and nested list items inside a later section.
    function rebase(node: MarkdownNode) {
      const range = sourceRange(node);
      if (range && node.position) {
        node.position = {
          start: { ...node.position.start, offset: offset + range.start },
          end: { ...node.position.end, offset: offset + range.end },
        };
      }
      node.children?.forEach(rebase);
    }
    if (offset) rebase(tree);
    const blocks = tree.children ?? [];
    blocks.forEach((block, index) => {
      const current = sourceRange(block);
      if (!current) return;
      block.data ??= {};
      block.data.hProperties = { ...block.data.hProperties, "data-notes-root": "true" };
      if (block.type !== "code" || !block.lang?.startsWith("nexus-")) return;
      const before = sourceRange(blocks[index - 1]);
      const after = index + 1 === blocks.length ? nextHeading : sourceRange(blocks[index + 1]);
      block.data.hProperties = {
        ...block.data.hProperties,
        "data-notes-range": [current.start, current.end].join(","),
        "data-notes-before": before ? [before.start, before.end].join(",") : "",
        "data-notes-after": after ? [after.start, after.end].join(",") : "",
      };
    });
  };
}

const documentPlugins = [() => documentPositions()];
const magicLabels = new Map(NOTES_MAGIC_DEFINITIONS_WITH_PLANNING.map(entry => [entry.id, entry.label]));
const rowColumns: Record<string, string[]> = {
  "nexus-list": ["Eintrag", "Detail"],
  "nexus-checklist": ["Aufgabe", "Erledigt"],
  "nexus-progress": ["Eintrag", "Prozent"],
  "nexus-timeline": ["Zeitpunkt", "Ereignis"],
  "nexus-metrics": ["Kennzahl", "Wert", "Änderung"],
  "nexus-steps": ["Schritt", "Detail"],
  "nexus-quadrant": ["Bereich", "Inhalt"],
  "nexus-kanban": ["Spalte", "Aufgabe"],
};
const headerColumns: Record<string, string[]> = {
  "nexus-alert": ["Typ"],
  "nexus-card": ["Bild-URL", "Titel", "Beschreibung"],
  "nexus-callout": ["Typ", "Titel"],
  "nexus-details": ["Titel"],
  "nexus-grid": ["Spalten"],
  "nexus-task": ["Titel", "Status", "Priorität", "Fälligkeit"],
  "nexus-reminder": ["Titel", "Zeitpunkt", "Wiederholung"],
};

export type NotesDocumentSelection = SourceRange & {
  source: string;
  blockEnd: number;
  replace?: (text: string, start: number, end: number, prefixLength: number, selectionLength: number) => void;
};
type Edit = {
  block: SourceRange;
  anchor?: string;
  source: string;
  initial: string;
  expected: string;
  value: string;
  toSource: (value: string) => string;
  lang?: string;
  label: string;
};
type DocumentProps = {
  content: string;
  accent: string;
  getDraft: () => string;
  subscribe: (listener: (value: string) => void) => () => void;
  onChange: (value: string, checkpoint?: boolean) => void;
  onSave: () => void;
  selection: React.RefObject<NotesDocumentSelection | null>;
  planning: NotesMagicPlanningActions;
  onPromoteMagic: (lang: string, content: string, source: string, range: SourceRange) => void;
};
type DocumentModel = Pick<DocumentProps, "accent" | "planning" | "selection"> & {
  source: string;
  edit: Edit | null;
  apply: (next: string) => void;
  start: (edit: Omit<Edit, "source" | "expected" | "value">) => void;
  change: (value: string) => void;
  finish: () => void;
  cancel: () => void;
  promote: (lang: string, content: string, range: SourceRange) => void;
  save: () => void;
  drag: React.RefObject<SourceRange | null>;
};
const DocumentContext = createContext<DocumentModel | null>(null);

function useDocument() {
  return useContext(DocumentContext)!;
}

function readRange(value: unknown): SourceRange | undefined {
  if (typeof value !== "string" || !value) return;
  const [start, end] = value.split(",").map(Number);
  return Number.isInteger(start) && Number.isInteger(end) ? { start, end } : undefined;
}

function isInteractive(target: EventTarget | null) {
  return target instanceof Element && target.closest("a, button, input, textarea, select, summary");
}

function blockDrop(document: DocumentModel, range: SourceRange, enabled: boolean) {
  if (!enabled) return {};
  return {
    onDragOver(event: React.DragEvent) {
      if (!document.drag.current) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
    },
    onDrop(event: React.DragEvent) {
      const origin = document.drag.current;
      if (!origin) return;
      event.preventDefault();
      event.stopPropagation();
      document.drag.current = null;
      if (origin.start !== range.start) document.apply(moveDocumentBlock(document.source, origin, range));
    },
  };
}

function setColumn(row: string, index: number, value: string) {
  const columns = row.split("|");
  while (columns.length <= index) columns.push("");
  const padding = columns[index].startsWith(" ") ? " " : "";
  columns[index] = padding + value.replace(/\|/g, "｜");
  return columns.join("|");
}

function MagicFields({ lang, value, onChange }: { lang: string; value: string; onChange: (value: string) => void }) {
  const rows = value.split("\n");
  const columns = rowColumns[lang] ?? headerColumns[lang];
  if (!columns) {
    return <label>Inhalt<textarea autoFocus value={value} rows={5} onChange={event => onChange(event.target.value)} /></label>;
  }
  const isTable = Boolean(rowColumns[lang]);
  const fields = isTable ? rows : rows.slice(0, 1);
  function changeRow(index: number, row: string) {
    onChange(rows.map((item, rowIndex) => rowIndex === index ? row : item).join("\n"));
  }
  return <>
    {fields.map((row, rowIndex) => (
      <div className="nx-notes-magic-fields" key={rowIndex}>
        {columns.map((label, index) => (
          <label key={label}>
            {label}
            <input autoFocus={rowIndex === 0 && index === 0}
              aria-label={isTable ? label + " " + (rowIndex + 1) : label}
              inputMode={label === "Prozent" || label === "Spalten" ? "numeric" : undefined}
              value={row.split("|")[index]?.replace(/^ /, "") ?? ""}
              onChange={event => changeRow(rowIndex, setColumn(row, index, event.target.value))} />
          </label>
        ))}
        {isTable && <button type="button" className="nx-notes-icon-button" title="Zeile entfernen"
          aria-label={"Zeile " + (rowIndex + 1) + " entfernen"}
          onClick={() => onChange(rows.filter((_, index) => index !== rowIndex).join("\n"))}><Trash2 size={15} /></button>}
      </div>
    ))}
    {isTable && <button type="button" className="nx-notes-button" onClick={() => onChange(value + "\n")}>
      <Plus size={15} /> Zeile hinzufügen
    </button>}
    {!isTable && lang !== "nexus-card" && <label>{lang === "nexus-grid" ? "Zellen (eine pro Zeile)" : "Text"}
      <textarea rows={4} value={rows.slice(1).join("\n")} onChange={event => onChange(rows[0] + "\n" + event.target.value)} />
    </label>}
  </>;
}

function InlineEditor({ edit }: { edit: Edit }) {
  const document = useDocument();
  const [value, setValue] = useState(edit.value);
  const change = (next: string) => {
    document.change(next);
    setValue(next);
  };
  function remember(input: HTMLTextAreaElement) {
    const textStart = edit.block.end === edit.source.length && edit.block.start === edit.block.end
      ? document.edit!.expected.length - input.value.length : edit.block.start;
    document.selection.current = {
      start: textStart + input.selectionStart,
      end: textStart + input.selectionEnd,
      blockEnd: textStart + input.value.length,
      source: document.edit!.expected,
      replace(text, start, end, prefixLength, selectionLength) {
        if (!input.isConnected) return;
        const from = start - textStart;
        const to = end - textStart;
        change(input.value.slice(0, from) + text + input.value.slice(to));
        requestAnimationFrame(() => {
          if (!input.isConnected) return;
          input.focus();
          input.setSelectionRange(from + prefixLength, from + prefixLength + selectionLength);
          remember(input);
        });
      },
    };
  }
  return <section className="nx-notes-inline-editor" aria-label={edit.label + " bearbeiten"}
    onKeyDown={event => {
      if (event.nativeEvent.isComposing) return;
      if (event.key === "Escape") { event.stopPropagation(); document.cancel(); }
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        event.preventDefault();
        document.finish();
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        document.save();
      }
    }}>
    <div className="nx-notes-inline-heading">
      <strong>{edit.label}</strong>
      <button type="button" className="nx-notes-button" onClick={document.finish}><Check size={15} /> Fertig</button>
    </div>
    {edit.lang
      ? <MagicFields lang={edit.lang} value={value} onChange={change} />
      : <textarea autoFocus aria-label={edit.label} rows={Math.min(12, Math.max(2, value.split("\n").length))}
          value={value} onFocus={event => remember(event.currentTarget)} onSelect={event => remember(event.currentTarget)}
          onChange={event => { change(event.currentTarget.value); remember(event.currentTarget); }} />}
  </section>;
}

function prose(Tag: "p" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "li", label: string) {
  return function EditableProse({ node, children, ...props }: { node?: PositionedNode; children?: React.ReactNode }) {
    const document = useDocument();
    const range = sourceRange(node);
    if (!range) return <Tag {...props}>{children}</Tag>;
    const anchor = Tag + "-" + range.start;
    if (document.edit?.anchor === anchor) {
      return Tag === "li" ? <li><InlineEditor edit={document.edit} /></li> : <InlineEditor edit={document.edit} />;
    }
    const start = () => {
      const original = document.source.slice(range.start, range.end);
      const marker = Tag === "li" ? /^(?:[-+*]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/.exec(original)?.[0]
        : Tag.startsWith("h") ? /^#{1,6}[\t ]+/.exec(original)?.[0] : "";
      const textRange = { ...range, start: range.start + (marker?.length ?? 0) };
      document.start({ block: textRange, initial: document.source.slice(textRange.start, textRange.end),
        toSource: value => value, label, anchor });
    };
    return <Tag {...props} {...blockDrop(document, range, Boolean(props["data-notes-root"]))}
      className="nx-notes-editable-prose" data-notes-heading={Tag.startsWith("h") ? range.start : undefined}
      onClick={event => {
        if (isInteractive(event.target) || window.getSelection()?.toString()) return;
        if ((event.target as Element).closest(".nx-notes-editable-prose") === event.currentTarget) start();
      }}>
      {children}
      <button type="button" className="nx-notes-prose-edit" aria-label={label + " bearbeiten"}
        title={label + " bearbeiten"} onClick={start}><Edit3 size={14} /></button>
    </Tag>;
  };
}

function InlineBadge({ children, range }: { children: React.ReactNode; range: SourceRange }) {
  const document = useDocument();
  const anchor = "badge-" + range.start;
  const definition = String(children).slice(2);
  const [values, setValues] = useState(definition);
  if (document.edit?.anchor === anchor) {
    const [label, variant = "magic"] = values.split("|");
    const update = (value: string) => { setValues(value); document.change(value); };
    return <span className="nx-notes-badge-editor" onKeyDown={event => {
      if (event.nativeEvent.isComposing) return;
      if (event.key === "Escape") { event.stopPropagation(); document.cancel(); }
      if (event.key === "Enter") { event.preventDefault(); document.finish(); }
    }}>
      <input autoFocus aria-label="Badge-Text" value={label}
        onChange={event => update(event.target.value.replace(/\|/g, "｜") + "|" + variant)} />
      <select aria-label="Badge-Farbe" value={variant} onChange={event => update(label + "|" + event.target.value)}>
        {!["magic", "info", "success", "warning", "error"].includes(variant) && <option value={variant}>{variant}</option>}
        <option value="magic">Akzent</option><option value="info">Info</option><option value="success">Erfolg</option>
        <option value="warning">Warnung</option><option value="error">Fehler</option>
      </select>
      <button type="button" className="nx-notes-icon-button" aria-label="Badge-Bearbeitung abschließen" onClick={document.finish}><Check size={14} /></button>
    </span>;
  }
  return <button type="button" className="nx-notes-inline-badge" title="Badge bearbeiten" onClick={() => {
    setValues(definition);
    document.start({
      anchor, block: range, initial: definition, label: "Badge",
      toSource: value => {
        const length = Math.max(1, ...(value.match(/`+/g) ?? []).map(run => run.length + 1));
        const fence = "`".repeat(length);
        return fence + "b:" + value + fence;
      },
    });
  }}><NexusInlineCode accent={document.accent}>{children}</NexusInlineCode></button>;
}

function DocumentCode({ node, className, children, ...props }: { node?: PositionedNode; className?: string; children?: React.ReactNode }) {
  const document = useDocument();
  const lang = className?.replace("language-", "") ?? "";
  const range = readRange(props["data-notes-range"]) ?? sourceRange(node);
  if (!lang) return range && String(children).startsWith("b:")
    ? <InlineBadge range={range}>{children}</InlineBadge>
    : <NexusInlineCode accent={document.accent}>{children}</NexusInlineCode>;
  const fence = range && lang.startsWith("nexus-") ? readMagicFence(document.source, range) : undefined;
  const rendered = (planning?: React.ComponentProps<typeof NexusCodeBlock>["planning"], body?: string) =>
    <NexusCodeBlock className={className} accent={document.accent} planning={planning}>{body === undefined ? children : body + "\n"}</NexusCodeBlock>;
  if (!range || !fence) return rendered(document.planning);
  if (document.edit?.lang && document.edit.block.start === range.start) return <InlineEditor edit={document.edit} />;
  const previous = readRange(props["data-notes-before"]);
  const next = readRange(props["data-notes-after"]);
  const label = magicLabels.get(lang) ?? "Magic-Element";
  const begin = () => document.start({
    block: range, initial: fence.body, toSource: fence.withBody, lang, label,
  });
  const move = (destination: SourceRange) => document.apply(moveDocumentBlock(document.source, range, destination));
  const planning = lang === "nexus-task" || lang === "nexus-reminder" ? {
    ...document.planning,
    onCreateTask: (content: string) => document.promote(lang, content, range),
    onCreateReminder: (content: string) => document.promote(lang, content, range),
  } : lang === "nexus-checklist" ? {
    onToggleChecklist: (body: string) => document.apply(replaceSource(document.source, range, fence.withBody(body))),
  } : undefined;
  return <section className="nx-notes-magic-block" aria-label={label} {...blockDrop(document, range, Boolean(previous || next))}
    onClick={event => { if (!isInteractive(event.target) && !window.getSelection()?.toString()) begin(); }}>
    <div className="nx-notes-magic-block-tools">
      {(previous || next) && <span className="nx-notes-drag-handle" draggable title="Magic-Element ziehen"
        onDragStart={event => {
          document.drag.current = range;
          event.dataTransfer.setData("text/plain", label);
          event.dataTransfer.effectAllowed = "move";
        }} onDragEnd={() => { document.drag.current = null; }}><GripVertical size={15} /></span>}
      <span>{label}</span>
      <button type="button" className="nx-notes-icon-button" aria-label={label + " bearbeiten"} title="Bearbeiten" onClick={begin}><Edit3 size={15} /></button>
      {previous && <button type="button" className="nx-notes-icon-button" aria-label={label + " nach oben verschieben"} title="Nach oben" onClick={() => move(previous)}><ArrowUp size={15} /></button>}
      {next && <button type="button" className="nx-notes-icon-button" aria-label={label + " nach unten verschieben"} title="Nach unten" onClick={() => move(next)}><ArrowDown size={15} /></button>}
    </div>
    {rendered(planning)}
  </section>;
}

const components: Components = {
  code: DocumentCode,
  p: prose("p", "Absatz"),
  li: prose("li", "Listeneintrag"),
  h1: prose("h1", "Überschrift"),
  h2: prose("h2", "Überschrift"),
  h3: prose("h3", "Überschrift"),
  h4: prose("h4", "Überschrift"),
  h5: prose("h5", "Überschrift"),
  h6: prose("h6", "Überschrift"),
};

const SectionMarkdown = memo(function SectionMarkdown({ content, offset, nextEnd }: {
  content: string; offset: number; nextEnd?: number;
}) {
  const plugins = useMemo(() => [
    () => documentPositions(offset, nextEnd === undefined ? undefined : { start: offset + content.length, end: nextEnd }),
  ], [offset, content.length, nextEnd]);
  return <NexusMarkdown content={content} components={components} remarkPlugins={plugins} />;
});

const DocumentSections = memo(function DocumentSections({ source }: { source: string }) {
  const { sections, container, shown, showAll, show } = useDocumentSections(source, "note");

  if (!sections || typeof IntersectionObserver === "undefined") {
    return <NexusMarkdown content={source} components={components} remarkPlugins={documentPlugins} />;
  }
  return <div ref={container} className="nx-notes-sections" style={{ display: "contents" }}>
    {sections.map(({ start, end, nextHeading, height }, index) => shown.has(index) || showAll
      ? <SectionMarkdown key={index} content={source.slice(start, end)} offset={start} nextEnd={nextHeading?.end} />
      : <button key={index} type="button" aria-label="Notizabschnitt anzeigen"
          data-notes-section={index} data-section-start={start} data-section-end={end}
          style={{ display: "block", width: "100%", height, border: 0, background: "transparent" }}
          onClick={() => show(index)} />)}
  </div>;
});

export function scrollToNoteHeading(root: HTMLElement | null, index: number) {
  if (!root) return;
  const selector = '[data-notes-heading="' + index + '"]';
  if (!root.querySelector(selector)) {
    for (const placeholder of root.querySelectorAll<HTMLButtonElement>("[data-notes-section]")) {
      if (Number(placeholder.dataset.sectionStart) <= index && index < Number(placeholder.dataset.sectionEnd)) {
        placeholder.click();
        break;
      }
    }
  }
  const heading = root.querySelector(selector);
  if (!heading) return;
  // Keep the jump local to the preview. The menu closes during this same
  // click, so measure after its final layout instead of scrolling the shell.
  requestAnimationFrame(() => {
    if (!heading.isConnected) return;
    root.scrollTop += heading.getBoundingClientRect().top - root.getBoundingClientRect().top - root.clientTop;
  });
}

export const NotesDocument = memo(function NotesDocument({
  content, accent, getDraft, subscribe, onChange, onSave, selection, planning, onPromoteMagic,
}: DocumentProps) {
  const editRef = useRef<Edit | null>(null);
  const [, refresh] = useState(0);
  const drag = useRef<SourceRange | null>(null);
  const liveSource = useRef<string | null>(null);
  const end = () => { editRef.current = null; refresh(value => value + 1); };
  useEffect(() => subscribe(value => {
    liveSource.current = value;
    if (editRef.current && editRef.current.expected !== value) {
      selection.current = null;
      end();
    }
  }), [selection, subscribe]);
  // Use the debounced source until a visual edit needs immediate feedback.
  const source = editRef.current?.source ?? (liveSource.current === getDraft() ? liveSource.current : content);
  const apply = (next: string) => {
    if (getDraft() !== source || next === source) return;
    liveSource.current = next;
    onChange(next, true);
    end();
  };
  const model: DocumentModel = {
    source, edit: editRef.current, drag, accent, planning, selection, apply, save: onSave,
    start(next) {
      if (getDraft() !== source) return;
      selection.current = { source, start: next.block.end, end: next.block.end, blockEnd: next.block.end };
      editRef.current = { ...next, source, expected: source, value: next.initial };
      refresh(value => value + 1);
    },
    change(value) {
      const edit = editRef.current;
      if (!edit || edit.expected !== getDraft()) return;
      edit.value = value;
      edit.expected = replaceSource(edit.source, edit.block, edit.toSource(value));
      onChange(edit.expected);
    },
    finish() {
      if (selection.current?.replace) {
        const { blockEnd, source } = selection.current;
        selection.current = { source, blockEnd, start: blockEnd, end: blockEnd };
      }
      end();
    },
    cancel() {
      const edit = editRef.current;
      if (edit && edit.expected === getDraft() && edit.expected !== edit.source) onChange(edit.source, true);
      selection.current = null;
      end();
    },
    promote(lang, body, range) {
      if (source === getDraft()) onPromoteMagic(lang, body, source, range);
    },
  };
  const appending = editRef.current?.block.start === source.length && editRef.current?.block.end === source.length;
  return <DocumentContext.Provider value={model}>
    <DocumentSections source={source} />
    {appending ? <InlineEditor edit={editRef.current!} /> : <button type="button" className="nx-notes-button nx-notes-add-paragraph"
      onClick={() => {
        const separator = source.trim() && !/\n\s*\n$/.test(source) ? source.endsWith("\n") ? "\n" : "\n\n" : "";
        model.start({ block: { start: source.length, end: source.length }, initial: "", label: "Absatz",
          toSource: value => value ? separator + value : "" });
      }}><Plus size={16} /> {source.trim() ? "Absatz hinzufügen" : "Notiz schreiben"}</button>}
  </DocumentContext.Provider>;
});
