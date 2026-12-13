import React from "react";
import { CalendarClock, Check, Circle, CircleCheck, Flag, Repeat2, UserRound } from "lucide-react";
import { useApp, type Task, type Reminder } from "../../../../store/appStore";
import { useCanvas, type CanvasNode } from "../../../../store/canvasStore";
import { NodeRisk } from "./renderNodeWidgetRiskContent";

export const statusNames = { todo: "Offen", doing: "In Arbeit", blocked: "Blockiert", done: "Erledigt" };
export const priorities = { low: "Niedrig", mid: "Mittel", high: "Hoch", critical: "Kritisch" };
const repeats = { none: "Einmalig", daily: "Täglich", weekly: "Wöchentlich", monthly: "Monatlich" };

export function formatNodeDate(value?: string) {
  if (!value) return "";
  const dayOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const date = new Date(dayOnly ? value + "T00:00:00" : value);
  if (!Number.isFinite(date.getTime())) return value;
  return date.toLocaleString("de-DE", { day: "numeric", month: "short", year: "numeric",
    ...(dayOnly ? {} : { hour: "2-digit", minute: "2-digit" }) });
}

function ReminderDate({ value }: { value: string }) {
  const dayOnly = value.length === 10;
  const date = new Date(dayOnly ? value + "T00:00:00" : value);
  if (!Number.isFinite(date.getTime())) return <span>{value}</span>;
  return <time className="nx-node-reminder-date" dateTime={value}>
    <span>
      {date.toLocaleDateString("de-DE", { month: "short" })}
      <strong>{date.getDate()}</strong>
    </span>
    <div>
      {date.toLocaleDateString("de-DE", { weekday: "long" })} · {date.getFullYear()}
      <strong>{dayOnly ? "Ganztägig" : date.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }) + " Uhr"}</strong>
    </div>
  </time>;
}

export function NodeProgress({ value, label }: { value: number; label: string }) {
  const progress = Math.round(Math.max(0, Math.min(100, value)));
  return <div className="nx-node-progress">
    <span>{label}</span><strong>{progress}%</strong>
    <div role="progressbar" aria-label={label} aria-valuenow={progress}>
      <i style={{ transform: `scaleX(${progress / 100})` }} />
    </div>
  </div>;
}

export function NodeCheck({ label, done, onToggle }: { label: string; done: boolean; onToggle: () => void }) {
  return <button type="button" className="nx-node-check" aria-pressed={done} onClick={onToggle}>
    <span>{done && <Check size={12} />}</span>
    <span>{label}</span>
  </button>;
}

export function PlanningCard({ node, task, reminder }: { node: CanvasNode; task?: Task; reminder?: Reminder }) {
  const waiting = useApp(state => Array.isArray(task?.dependsOnTaskIds) && task.dependsOnTaskIds.some(id =>
    state.tasks.some(entry => entry.id === id && entry.status !== "done")));
  const status = task ? ((task.blocked || waiting) && task.status !== "done" ? "blocked" : task.status)
    : reminder ? (reminder.done ? "done" : "todo") : node.status || "todo";
  const done = status === "done";
  const priority = task ? task.priority : node.priority;
  const deadline = task ? task.deadline : reminder ? reminder.snoozeUntil || reminder.datetime : node.dueDate;
  const items = task?.subtasks ?? [];
  const completed = items.filter(item => item.done).length;
  const description = task ? task.desc : reminder ? reminder.msg : node.content;
  const toggle = () => {
    if (task) useApp.getState().updateTask(task.id, { status: done ? "todo" : "done" });
    else if (reminder) useApp.getState().updateReminder(reminder.id, { done: !done });
    else useCanvas.getState().updateNode(node.id, { status: done ? "todo" : "done" });
  };
  const canToggle = node.type === "task" || node.type === "reminder";
  const statusLabel = node.type === "reminder" && status === "todo" ? "Geplant" : statusNames[status];
  return <div className="nx-node-planning">
    <div className="nx-node-meta">
      {canToggle ? <button type="button" onClick={toggle} aria-pressed={done}
        title={done ? "Wieder öffnen" : "Als erledigt markieren"} data-status={status}>
        {done ? <CircleCheck size={14} /> : <Circle size={14} />}{statusLabel}
      </button> : <span data-status={status}>{statusLabel}</span>}
      {priority && <span data-priority={priority}><Flag size={12} />{priorities[priority]}</span>}
      {reminder && <span><Repeat2 size={13} />{repeats[reminder.repeat]}</span>}
      {node.owner && <span><UserRound size={12} />{node.owner}</span>}
    </div>
    {deadline && (node.type === "reminder" ? <ReminderDate value={deadline} /> :
      <time className="nx-node-date" dateTime={deadline}><CalendarClock size={15} />{formatNodeDate(deadline)}</time>)}
    {node.type === "risk" ? <NodeRisk node={node} /> : items.length > 0 ?
      <NodeProgress value={100 * completed / items.length} label={`${completed} von ${items.length} Teilaufgaben`} /> :
      !task && !reminder && (node.progress != null || ["project", "goal", "milestone"].includes(node.type)) &&
        <NodeProgress value={node.progress ?? 0} label="Fortschritt" />}
    {task?.blockedReason && status === "blocked" && <p>{task.blockedReason}</p>}
    {description && <p>{description}</p>}
    {task && items.map(item => <NodeCheck key={item.id} label={item.title} done={item.done} onToggle={() =>
      useApp.getState().updateTask(task.id, { subtasks: items.map(entry =>
        entry.id === item.id ? { ...entry, done: !entry.done } : entry) })} />)}
    {Boolean((task?.tags || node.tags)?.length) && <div className="nx-node-meta">
      {(task?.tags || node.tags)?.map((tag, index) => <span key={index}>#{tag}</span>)}
    </div>}
  </div>;
}
