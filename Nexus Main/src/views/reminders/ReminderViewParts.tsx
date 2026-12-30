import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { isViewCommandScopeActive, useActiveViewCommandScope } from '../../app/ViewCommandScope';
import { createReminderTimeEdit, resolveReminderTimeEdit } from "@nexus/core/time/reminderTimeEdit";
import { executeReminderCommand, type ReminderCommandResult } from "@nexus/core/reminders/reminderDomain";
import {
  AlarmClock,

  Bell,
  BellRing,
  Check,


  Edit3,

  Trash2,
  X,
} from "lucide-react";
import { motion } from "framer-motion";
import { Glass } from "../../components/Glass";
import { InteractiveIconButton } from "../../components/render/InteractiveIconButton";

import { NexusMarkdown } from "../../components/NexusMarkdown";
import { useApp, type Reminder } from "../../store/appStore";
import { shallow } from "zustand/shallow";
import { useTheme } from "../../store/themeStore";
import { hexToRgb } from "../../lib/utils";

import { useRenderSurfaceBudget } from "../../render/useRenderSurfaceBudget";
import { useSurfaceMotionRuntime } from "../../render/useSurfaceMotionRuntime";
import {
  REMINDER_SNOOZE_PRESETS,
  formatReminderRepeat,
  type Toast,
} from "./reminderHelpers";

export function ToastCard({
  toast,
  onDone,
  onSnooze,
}: {
  toast: Toast;
  onDone: () => void;
  onSnooze: (minutes: number) => void;
}) {
  const t = useTheme();
  const rgb = hexToRgb(t.accent);
  const toastDecision = useRenderSurfaceBudget({
    id: `reminder-toast-${toast.id}`,
    surfaceClass: "utility-surface",
    effectClass: "status-highlight",
    interactionState: "active",
    visibilityState: "visible",
    budgetPriority: "high",
    areaHint: 120,
    motionClassHint: "status",
    transformOwnerHint: "surface",
    filterOwnerHint: "none",
    opacityOwnerHint: "surface",
  });
  const toastRuntime = useSurfaceMotionRuntime(toastDecision, { family: "status" });
  const toastTransition = {
    duration: Math.max(0.12, toastRuntime.timings.regularMs / 1000),
    ease: toastRuntime.timings.framerEase,
  };
  return (
    <motion.div
      initial={{ x: 340, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: 340, opacity: 0 }}
      transition={toastTransition}
      style={{ position: "fixed", top: 20, right: 20, zIndex: 9999, width: 360 }}
    >
      <Glass
        type="modal"
        glow
        style={{
          padding: 16,
          borderLeft: `3px solid ${t.accent}`,
          boxShadow: `0 16px 50px rgba(0,0,0,0.5), 0 0 24px rgba(${rgb},0.18)`,
        }}
      >
        <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
          <div
            style={{
              width: 38,
              height: 38,
              borderRadius: 10,
              background: `rgba(${rgb},0.15)`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            <BellRing size={18} style={{ color: t.accent }} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 2 }}>{toast.title}</div>
            {toast.msg && (
              <div style={{ fontSize: 12, opacity: 0.7, lineHeight: 1.45 }}>{toast.msg}</div>
            )}
          </div>
          <InteractiveIconButton
            motionId={`toast-dismiss-${toast.id}`}
            onClick={onDone}
            idleOpacity={0.4}
            radius={5}
            style={{ padding: 3, flexShrink: 0 }}
          >
            <X size={15} />
          </InteractiveIconButton>
        </div>
        <div style={{ display: "flex", gap: 6, marginTop: 12 }}>
          <button
            onClick={onDone}
            style={{
              flex: 1,
              padding: "7px 0",
              borderRadius: 8,
              background: t.accent,
              border: "none",
              color: "#fff",
              fontSize: 12,
              fontWeight: 700,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 4,
            }}
          >
            <Check size={12} /> Dismiss
          </button>
          {REMINDER_SNOOZE_PRESETS.map((minutes) => (
            <button
              key={minutes}
              onClick={() => onSnooze(minutes)}
              style={{
                padding: "7px 10px",
                borderRadius: 8,
                background: "rgba(255,255,255,0.08)",
                border: "1px solid rgba(255,255,255,0.1)",
                color: "inherit",
                fontSize: 11,
                cursor: "pointer",
              }}
            >
              {minutes < 60 ? `${minutes}m` : "1h"}
            </button>
          ))}
        </div>
      </Glass>
    </motion.div>
  );
}

export function ReminderModal({
  reminder,
  onClose,
  setView,
}: {
  reminder?: Reminder;
  onClose: () => void;
  setView?: (viewId: string) => void;
}) {
  const t = useTheme();
  const rgb = hexToRgb(t.accent);
  const { addRem, updateReminder, tasks, notes: noteEntries, openNote, setNote } = useApp(s => ({
    addRem: s.addRem, updateReminder: s.updateReminder, tasks: s.tasks,
    notes: s.notes, openNote: s.openNote, setNote: s.setNote,
  }), shallow);
  const active = useActiveViewCommandScope(), dialogRef = useRef<HTMLDivElement>(null), titleId = useId();
  const openerRef = useRef(document.activeElement as HTMLElement | null);
  const closeRef = useRef(onClose); closeRef.current = onClose;
  useEffect(() => {
    if (!active) return;
    const opener = openerRef.current;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const controls = () => [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]')].filter(item => item.checkVisibility());
    controls().find(item => item.tagName === 'INPUT')?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (!isViewCommandScopeActive(active) || event.defaultPrevented || event.isComposing) return;
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeRef.current(); }
      if (event.key === 'Tab') {
        const items = controls(), first = items[0], last = items[items.length - 1];
        if (!first) { event.preventDefault(); dialog.focus(); }
        else if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener('keydown', keydown, true);
    return () => { window.removeEventListener('keydown', keydown, true); if (opener?.isConnected && opener.checkVisibility() && !dialog.contains(opener)) opener.focus(); };
  }, [active]);

  const [timeEdit] = useState(() => createReminderTimeEdit(reminder?.datetime));
  const [title, setTitle] = useState(reminder?.title ?? "");
  const [msg, setMsg] = useState(reminder?.msg ?? "");
  const [datetime, setDatetime] = useState(timeEdit.initialLocal);
  const [occurrence, setOccurrence] = useState("");
  const timeResolution = useMemo(
    () => resolveReminderTimeEdit(timeEdit, datetime, occurrence),
    [timeEdit, datetime, occurrence],
  );
  const [repeat, setRepeat] = useState<Reminder["repeat"]>(reminder?.repeat ?? "none");
  const [linkedTaskId, setLinkedTaskId] = useState(reminder?.linkedTaskId ?? "");
  const [linkedNoteId, setLinkedNoteId] = useState(reminder?.linkedNoteId ?? "");
  const [tab, setTab] = useState<"basic" | "notes">("basic");
  const [reminderNotes, setReminderNotes] = useState((reminder as any)?.notes ?? "");
  const linkedTask = linkedTaskId ? tasks.find((task) => task.id === linkedTaskId) ?? null : null;
  const linkedNote = linkedNoteId ? noteEntries.find((note) => note.id === linkedNoteId) ?? null : null;

  const modalDecision = useRenderSurfaceBudget({
    id: `reminders-modal-${reminder?.id ?? "new"}`,
    surfaceClass: "modal-surface",
    effectClass: "backdrop",
    interactionState: "active",
    visibilityState: "visible",
    budgetPriority: "high",
    areaHint: 220,
    motionClassHint: "sheet",
    transformOwnerHint: "surface",
    filterOwnerHint: "surface",
    opacityOwnerHint: "surface",
  });
  const modalRuntime = useSurfaceMotionRuntime(modalDecision, { family: "sheet" });
  const overlayTransition = {
    duration: Math.max(0.12, modalRuntime.timings.quickMs / 1000),
    ease: modalRuntime.timings.framerEase,
  };
  const panelTransition = {
    duration: Math.max(0.16, modalRuntime.timings.regularMs / 1000),
    ease: modalRuntime.timings.framerEase,
  };
  const panelInitial =
    modalRuntime.allowEntry && modalRuntime.capability !== "static-safe"
      ? { scale: 0.94, y: 16, opacity: 0.78 }
      : { scale: 0.985, y: 6, opacity: 0.9 };

  const repeats: { id: Reminder["repeat"]; label: string }[] = [
    { id: "none", label: "Once" },
    { id: "daily", label: "Daily" },
    { id: "weekly", label: "Weekly" },
    { id: "monthly", label: "Monthly" },
  ];

  const save = () => {
    if (!title.trim() || timeResolution.ok === false) return;
    if (reminder) {
      updateReminder(
        reminder.id,
        {
          title,
          msg,
          datetime: timeResolution.instant,
          repeat,
          linkedTaskId: linkedTaskId || undefined,
          linkedNoteId: linkedNoteId || undefined,
          notes: reminderNotes,
        } as any,
      );
    } else {
      addRem({
        title,
        msg,
        datetime: timeResolution.instant,
        repeat,
        linkedTaskId: linkedTaskId || undefined,
        linkedNoteId: linkedNoteId || undefined,
      });
    }
    onClose();
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={overlayTransition}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.6)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 100,
        backdropFilter: "blur(6px)",
      }}
      onClick={onClose}
    >
      <motion.div
        initial={panelInitial}
        ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}
        animate={{ scale: 1, y: 0, opacity: 1 }}
        exit={panelInitial}
        transition={panelTransition}
        onClick={(event) => event.stopPropagation()}
        style={{ width: 440, maxWidth: 'calc(100vw - 24px)', maxHeight: "85vh", display: "flex", flexDirection: "column" }}
      >
        <Glass type="modal" className="nx-entity-sheet" glow style={{ padding: 0, display: "flex", flexDirection: "column", maxHeight: "85vh" }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "16px 20px 12px",
              borderBottom: "1px solid rgba(255,255,255,0.08)",
              flexShrink: 0,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <div
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 9,
                  background: `rgba(${rgb},0.15)`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Bell size={15} style={{ color: t.accent }} />
              </div>
              <span id={titleId} style={{ fontSize: 15, fontWeight: 800 }}>
                {reminder ? "Edit Reminder" : "New Reminder"}
              </span>
            </div>
            <button
              onClick={onClose}
              aria-label="Erinnerung schließen"
              style={{
                background: "none",
                border: "none",
                cursor: "pointer",
                opacity: 0.4,
                color: "inherit",
              }}
            >
              <X size={16} />
            </button>
          </div>

          <div
            style={{
              display: "flex",
              padding: "0 20px",
              borderBottom: "1px solid rgba(255,255,255,0.07)",
              flexShrink: 0,
            }}
          >
            {(["basic", "notes"] as const).map((nextTab) => (
              <button
                key={nextTab}
                onClick={() => setTab(nextTab)}
                style={{
                  padding: "8px 14px",
                  background: "none",
                  border: "none",
                  cursor: "pointer",
                  fontSize: 11,
                  fontWeight: 700,
                  textTransform: "uppercase",
                  letterSpacing: 0.5,
                  color: tab === nextTab ? t.accent : "inherit",
                  opacity: tab === nextTab ? 1 : 0.45,
                  borderBottom: `2px solid ${tab === nextTab ? t.accent : "transparent"}`,
                  marginBottom: -1,
                }}
              >
                {nextTab}
              </button>
            ))}
          </div>

          <div className="nx-entity-fields" style={{ flex: 1, overflowY: "auto" }}>
            {tab === "basic" && (
              <div style={{ padding: "16px 20px" }}>
                <input
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  aria-label="Reminder title" placeholder="Reminder title…"
                  style={{
                    width: "100%",
                    padding: "9px 12px",
                    borderRadius: 9,
                    background: "rgba(255,255,255,0.07)",
                    border: "1px solid rgba(255,255,255,0.12)",
                    outline: "none",
                    fontSize: 14,
                    fontWeight: 600,
                    color: "inherit",
                    marginBottom: 12,
                  }}
                />
                <textarea
                  value={msg}
                  onChange={(event) => setMsg(event.target.value)}
                  aria-label="Additional details" placeholder="Additional details… (optional)"
                  rows={2}
                  style={{
                    width: "100%",
                    padding: "9px 12px",
                    borderRadius: 9,
                    background: "rgba(255,255,255,0.06)",
                    border: "1px solid rgba(255,255,255,0.1)",
                    outline: "none",
                    fontSize: 13,
                    color: "inherit",
                    resize: "none",
                    fontFamily: "inherit",
                    marginBottom: 14,
                  }}
                />
                <input
                  type="datetime-local"
                  aria-label="Reminder date and time"
                  value={datetime}
                  onChange={(event) => { setDatetime(event.target.value); setOccurrence(""); }}
                  style={{
                    width: "100%",
                    padding: "9px 12px",
                    borderRadius: 9,
                    background: "rgba(255,255,255,0.06)",
                    border: "1px solid rgba(255,255,255,0.1)",
                    outline: "none",
                    fontSize: 13,
                    color: "inherit",
                    colorScheme: t.mode === "dark" ? "dark" : "light",
                    marginBottom: 12,
                  }}
                />
                <div style={{ fontSize: 11, opacity: 0.8, marginBottom: 8 }}>
                  Time zone: <strong>{timeEdit.timeZone}</strong>
                </div>
                {timeResolution.choices.length > 1 && (
                  <label style={{ display: "grid", gap: 4, fontSize: 12, marginBottom: 8 }}>
                    This time occurs twice
                    <select
                      aria-label="Repeated time occurrence"
                      value={timeResolution.selectedOccurrence}
                      onChange={(event) => setOccurrence(event.target.value)}
                      style={{ padding: "7px 9px", borderRadius: 8, background: "rgba(255,255,255,0.07)", color: "inherit", border: "1px solid rgba(255,255,255,0.2)" }}
                    >
                      <option value="">Choose earlier or later</option>
                      {timeResolution.choices.map((choice, index) => (
                        <option key={choice.instant} value={choice.instant}>{index === 0 ? "Earlier" : "Later"} ({choice.offsetLabel})</option>
                      ))}
                    </select>
                  </label>
                )}
                {timeResolution.ok === false && (
                  <div role="alert" style={{ color: "#ff9f0a", fontSize: 12, marginBottom: 12 }}>{timeResolution.message}</div>
                )}
                <div style={{ display: "flex", gap: 6 }}>
                  {repeats.map((entry) => (
                    <button
                      key={entry.id}
                      onClick={() => setRepeat(entry.id)}
                      style={{
                        flex: 1,
                        padding: "8px 0",
                        borderRadius: 8,
                        border: `1px solid ${repeat === entry.id ? t.accent : "rgba(255,255,255,0.1)"}`,
                        background:
                          repeat === entry.id
                            ? `rgba(${rgb},0.15)`
                            : "rgba(255,255,255,0.05)",
                        cursor: "pointer",
                        fontSize: 11,
                        fontWeight: 700,
                        color: repeat === entry.id ? t.accent : "inherit",
                        transition: "background-color 120ms ease, color 120ms ease, border-color 120ms ease",
                      }}
                    >
                      {entry.label}
                    </button>
                  ))}
                </div>
                {repeat !== "none" && <p style={{fontSize:11,opacity:0.75}}>Repeats in UTC. Monthly dates clamp to the last day and retain the original anchor day. Local civil-time recurrence is unavailable.</p>}
                <div style={{ marginTop: 12, display: "grid", gap: 8 }}>
                  <label style={{ display: "grid", gap: 4, fontSize: 11, opacity: 0.8 }}>
                    Verknüpfte Aufgabe
                    <select
                      value={linkedTaskId}
                      onChange={(event) => setLinkedTaskId(event.target.value)}
                      style={{
                        borderRadius: 8,
                        border: "1px solid rgba(255,255,255,0.12)",
                        background: "rgba(255,255,255,0.05)",
                        color: "inherit",
                        padding: "7px 9px",
                        fontSize: 12,
                      }}
                    >
                      <option value="">Keine Aufgabe</option>
                      {tasks.map((task) => (
                        <option key={task.id} value={task.id}>
                          {task.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label style={{ display: "grid", gap: 4, fontSize: 11, opacity: 0.8 }}>
                    Verknüpfte Notiz
                    <select
                      value={linkedNoteId}
                      onChange={(event) => setLinkedNoteId(event.target.value)}
                      style={{
                        borderRadius: 8,
                        border: "1px solid rgba(255,255,255,0.12)",
                        background: "rgba(255,255,255,0.05)",
                        color: "inherit",
                        padding: "7px 9px",
                        fontSize: 12,
                      }}
                    >
                      <option value="">Keine Notiz</option>
                      {noteEntries.map((note) => (
                        <option key={note.id} value={note.id}>
                          {note.title}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {linkedTask || linkedNote ? (
                  <div style={{ marginTop: 8, display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {linkedTask ? (
                      <button
                        onClick={() => setView?.("tasks")}
                        style={{
                          padding: "4px 9px",
                          borderRadius: 7,
                          border: "1px solid rgba(255,255,255,0.14)",
                          background: "rgba(255,255,255,0.06)",
                          cursor: "pointer",
                          fontSize: 10,
                          fontWeight: 700,
                          color: "inherit",
                        }}
                      >
                        Open Task
                      </button>
                    ) : null}
                    {linkedNote ? (
                      <button
                        onClick={() => {
                          openNote(linkedNote.id);
                          setNote(linkedNote.id);
                          setView?.("notes");
                        }}
                        style={{
                          padding: "4px 9px",
                          borderRadius: 7,
                          border: "1px solid rgba(255,255,255,0.14)",
                          background: "rgba(255,255,255,0.06)",
                          cursor: "pointer",
                          fontSize: 10,
                          fontWeight: 700,
                          color: "inherit",
                        }}
                      >
                        Open Note
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            )}
            {tab === "notes" && (
              <div style={{ display: "flex", flexDirection: "column", height: 280 }}>
                <textarea
                  value={reminderNotes}
                  onChange={(event) => setReminderNotes(event.target.value)}
                  placeholder="Markdown notes…"
                  style={{
                    flex: 1,
                    padding: "14px 20px",
                    background: "transparent",
                    border: "none",
                    outline: "none",
                    fontSize: 13,
                    color: "inherit",
                    resize: "none",
                    fontFamily: "'Fira Code',monospace",
                    lineHeight: 1.6,
                  }}
                />
              </div>
            )}
          </div>

          <div
            style={{
              display: "flex",
              gap: 8,
              padding: "12px 20px 16px",
              borderTop: "1px solid rgba(255,255,255,0.07)",
              flexShrink: 0,
            }}
          >
            <button
              onClick={onClose}
              style={{
                flex: 1,
                padding: 9,
                borderRadius: 9,
                background: "rgba(255,255,255,0.07)",
                border: "1px solid rgba(255,255,255,0.1)",
                cursor: "pointer",
                fontSize: 13,
                color: "inherit",
              }}
            >
              Cancel
            </button>
            <button
              onClick={save}
              disabled={!title.trim() || !timeResolution.ok}
              style={{
                flex: 2,
                padding: 9,
                borderRadius: 9,
                background: t.accent,
                border: "none",
                cursor: "pointer",
                opacity: timeResolution.ok ? 1 : 0.5,
                fontSize: 13,
                fontWeight: 700,
                color: "#fff",
                boxShadow: `0 2px 14px rgba(${rgb},0.4)`,
              }}
            >
              {reminder ? "Save Changes" : "Create Reminder"}
            </button>
          </div>
        </Glass>
      </motion.div>
    </motion.div>
  );
}

type LinkTarget = { id: string; title: string };
const linkIndexes = new WeakMap<readonly LinkTarget[], Map<string, LinkTarget>>();

// Each immutable store snapshot needs just one lookup table across all cards.
function linkedEntry(entries: readonly LinkTarget[], id?: string) {
  if (!id) return;
  let index = linkIndexes.get(entries);
  if (!index) {
    index = new Map<string, LinkTarget>();
    for (const entry of entries) if (!index.has(entry.id)) index.set(entry.id, entry);
    linkIndexes.set(entries, index);
  }
  return index.get(id);
}

type CardProps = {
  r: Reminder;
  onEdit: (id: string) => void;
  now: Date;
  setView?: (viewId: string) => void;
};

// A clock tick changes only cards crossing a time or day boundary.
export function ReminderCard({ now, ...props }: CardProps) {
  const { r } = props;
  const dt = new Date(r.snoozeUntil || r.datetime);
  const isPast = dt < now && !r.done;
  const isSoon = !isPast && dt.getTime() - now.getTime() <= 30 * 60000;
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const day = dt.toDateString();
  const dayLabel = day === now.toDateString() ? "Heute" : day === tomorrow.toDateString() ? "Morgen" : "";
  return <ReminderCardContent {...props} isPast={isPast} isSoon={isSoon} dayLabel={dayLabel} />;
}

const ReminderCardContent = React.memo(function ReminderCardContent({
  r, onEdit, setView, isPast, isSoon, dayLabel,
}: Omit<CardProps, "now"> & { isPast: boolean; isSoon: boolean; dayLabel: string }) {
  const [snoozeOpen, setSnoozeOpen] = useState(false);
  const { doneRem, delRem, snoozeRem, linkedTask, linkedNote, openNote, setNote } = useApp(s => ({
    doneRem: s.doneRem, delRem: s.delRem, snoozeRem: s.snoozeRem,
    linkedTask: linkedEntry(s.tasks, r.linkedTaskId),
    linkedNote: linkedEntry(s.notes, r.linkedNoteId),
    openNote: s.openNote, setNote: s.setNote,
  }), shallow);
  const [commandMessage, setCommandMessage] = useState("");
  const runCommand = async (pending:Promise<ReminderCommandResult>) => { const result=await pending; setCommandMessage(result.ok===false?result.message:result.skipped?`${result.skipped} vergangene Termine übersprungen.`:""); };

  const timeLabel = useMemo(() => {
    const date = new Date(r.snoozeUntil || r.datetime);
    const time = date.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
    return `${dayLabel || date.toLocaleDateString("de-DE", { month: "short", day: "numeric" })} ${time}`;
  }, [r.datetime, r.snoozeUntil, dayLabel]);

  const openLinkedNote = () => {
    if (!linkedNote) return;
    openNote(linkedNote.id);
    setNote(linkedNote.id);
    setView?.("notes");
  };

  return <>
    <header>
      <Bell size={19} aria-hidden="true"/><strong>Erinnerungsdetails</strong>
      <button aria-label="Erinnerung bearbeiten" onClick={() => onEdit(r.id)}><Edit3 size={16}/></button>
      <button aria-label="Erinnerung löschen" onClick={() => delRem(r.id)}><Trash2 size={16}/></button>
    </header>
    <time dateTime={r.snoozeUntil || r.datetime}><AlarmClock size={16}/>{timeLabel}</time>
    <h2>{r.title}</h2>
    {r.msg && <p>{r.msg}</p>}
    <dl>
      <dt>Wiederholung</dt><dd>{r.repeat === 'none' ? 'Keine' : formatReminderRepeat(r.repeat) + ' (UTC)'}</dd>
      <dt>Status</dt><dd>{r.done ? 'Erledigt' : isPast ? 'Überfällig' : r.snoozeUntil ? 'Verschoben' : isSoon ? 'In den nächsten 30 Minuten' : 'Anstehend'}</dd>
    </dl>
    {linkedTask && <button onClick={() => setView?.('tasks')}>Aufgabe · {linkedTask.title}</button>}
    {linkedNote && <button onClick={openLinkedNote}>Notiz · {linkedNote.title}</button>}
    {r.notes && <details><summary>Notizen</summary><NexusMarkdown content={r.notes}/></details>}
    {!r.done && <footer>
      <button className="rm-main" onClick={() => {void runCommand(doneRem(r.id))}}><Check size={16}/>Erledigt</button>
      <button onClick={() => isPast ? setSnoozeOpen(!snoozeOpen) : onEdit(r.id)}><AlarmClock size={16}/>Verschieben</button>
    </footer>}
    {isPast && !r.done && snoozeOpen && <footer>
      {REMINDER_SNOOZE_PRESETS.map(minutes => <button key={minutes} onClick={() => {void runCommand(snoozeRem(r.id, minutes))}}>+{minutes} Min.</button>)}
      <button onClick={() => onEdit(r.id)}>Datum wählen</button>
    </footer>}
          {r.repeat !== "none" && !r.done && <button onClick={()=>{void runCommand(executeReminderCommand('main',{kind:'stop',id:r.id}))}} style={{marginTop:8}}>Serie beenden</button>}
          {commandMessage && <div role="status" style={{fontSize:12,marginTop:8}}>{commandMessage}</div>}
  </>;
})
