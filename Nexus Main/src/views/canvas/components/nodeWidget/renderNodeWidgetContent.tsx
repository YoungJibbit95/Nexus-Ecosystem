import React, { useMemo, useState } from "react";
import { Copy, Check } from "lucide-react";
import { CanvasNexusCodeBlock } from "@nexus/core/canvas/CanvasMagicRenderers";
import { replaceMarkdownCodeBlockSafely, writeClipboardTextSafely } from "@nexus/core/canvas/markdownSafety";
import { NexusMarkdown } from "../../../../components/NexusMarkdown";
import { CanvasDocument } from "./CanvasDocument";
import { useApp, type Note, type CodeFile, type Reminder, type Task } from "../../../../store/appStore";
import { useCanvas, type CanvasNode } from "../../../../store/canvasStore";
import { NexusCodeBlock, NexusInlineCode } from "../../../notes/NotesMagicRenderers";
import { NodeCheck, NodeProgress, PlanningCard } from "./renderNodeWidgetTaskAndPlanningContent";
import { canvasSummary } from "../../canvasZoom";

export type NodeSource = { note?: Note; code?: CodeFile; task?: Task; reminder?: Reminder };

export function describeNode(node: CanvasNode, source: NodeSource) {
  const name = source.note?.title || source.code?.name || source.task?.title || source.reminder?.title;
  const title = node.title.trim();
  const useSourceName = !title || ["Notiz", "Code-Datei", "Task", "Reminder"].includes(title);
  const items = node.items || [];
  const content = source.note?.content ?? source.code?.content ?? source.task?.desc ?? source.reminder?.msg ?? node.content;
  const summary = node.type === "checklist" && items.length
    ? `${items.filter(item => item.done).length} von ${items.length} erledigt`
    : node.type === "image" ? "" : canvasSummary(content);
  return { title: (useSourceName && name) || title || "Ohne Titel", subtitle: !useSourceName && name !== title ? name : "", summary };
}

// Render linked Notes with the same Magic components as the editor. Only a
// local Canvas block may send changes back to its own Markdown source.
function PlanningBlock({ className, children, accent }: { className: string; children: React.ReactNode; accent: string }) {
  const tasks = useApp(state => state.tasks);
  const reminders = useApp(state => state.reminders);
  return <NexusCodeBlock className={className} accent={accent} planning={{ tasks, reminders }}>{children}</NexusCodeBlock>;
}

export const NodeDocument = React.memo(function NodeDocument({ content, accent, edit, onChecklist }: {
  content: string; accent: string; edit?: (next: string) => void; onChecklist?: (next: string) => void;
}) {
  const source = React.useRef(content);
  source.current = content;
  const components = useMemo(() => ({
    code({ node, className = "", children }: { node?: Parameters<typeof replaceMarkdownCodeBlockSafely>[0]["mdNode"]; className?: string; children?: React.ReactNode }) {
      if (!className) return <NexusInlineCode accent={accent}>{children}</NexusInlineCode>;
      if (/^language-nexus-(task|reminder)$/.test(className))
        return <PlanningBlock className={className} accent={accent}>{children}</PlanningBlock>;
      if (className === "language-nexus-badge") return <NexusInlineCode accent={accent}>{children}</NexusInlineCode>;
      const replaceBlock = (nextBlockContent: string) => {
        const result = replaceMarkdownCodeBlockSafely({ markdown: source.current, mdNode: node, className, rawChildren: children, nextBlockContent });
        if (result.replaced && result.strategy !== "first-fence") (edit ?? onChecklist)?.(result.nextMarkdown);
      };
      if (!edit || !className.startsWith("language-nexus-"))
        return <NexusCodeBlock className={className} accent={accent}
          planning={{ onToggleChecklist: onChecklist ? replaceBlock : undefined, readOnlyChecklist: !onChecklist }}>{children}</NexusCodeBlock>;
      return <CanvasNexusCodeBlock className={className} accent={accent} onChange={replaceBlock}>{children}</CanvasNexusCodeBlock>;
    },
  }), [accent, edit, onChecklist]);
  // Editable blocks need positions relative to the complete Markdown source.
  return edit || (onChecklist && content.includes("nexus-checklist"))
    ? <NexusMarkdown className="nx-node-doc" components={components} content={content} />
    : <CanvasDocument components={components} content={content} />;
});

function CodePreview({ content, lang }: { content: string; lang?: string }) {
  const [copied, setCopied] = useState(false);
  return <>
    <div className="nx-node-meta">
      <button type="button" onClick={async () => setCopied(await writeClipboardTextSafely(content))} onBlur={() => setCopied(false)}>
        {copied ? <Check size={14} /> : <Copy size={14} />}{copied ? "Kopiert" : "Kopieren"}
      </button>{lang}
    </div>
    <pre>{content}</pre>
  </>;
}

export const NodeContent = React.memo(function NodeContent({ node, note, task, reminder, code, accent }: NodeSource & {
  node: CanvasNode; accent: string;
}) {
  const content = node.content;
  const updateDocument = React.useCallback((next: string) => useCanvas.getState().updateNode(node.id, { content: next }), [node.id]);
  const empty = <p className="nx-node-placeholder">Mit dem Stift Inhalt hinzufügen</p>;
  switch (node.type) {
    case "text": return content ? <p>{content}</p> : empty;
    case "image": return content ? <img src={content} alt={node.title} loading="lazy" /> : empty;
    case "markdown":
    case "note": return (note?.content ?? content) ? <NodeDocument content={note?.content ?? content} accent={accent} onChecklist={note ? undefined : updateDocument} /> : empty;
    case "codefile":
    case "code": return (code?.content ?? content) ? <CodePreview key={code?.id} content={code?.content ?? content} lang={code?.lang || node.codeLang} /> : empty;
    case "checklist": {
      const items = node.items ?? [];
      const done = items.filter(item => item.done).length;
      return <>
        {content && <p>{content}</p>}
        {items.length ? <NodeProgress value={100 * done / items.length} label={`${done} von ${items.length} erledigt`} /> : empty}
        {items.map(item => <NodeCheck key={item.id} label={item.text} done={item.done}
          onToggle={() => useCanvas.getState().toggleChecklistItem(node.id, item.id)} />)}
      </>;
    }
    default: return <PlanningCard node={node} task={task} reminder={reminder} />;
  }
});
