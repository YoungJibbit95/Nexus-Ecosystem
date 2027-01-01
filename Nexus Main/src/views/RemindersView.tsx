import React, {
  useEffect,
  useState,
  useCallback,
  useMemo,
  useRef,
} from "react";
import { canHandleViewKeyboardEvent, hasPlainShortcutModifiers, isEditableShortcutTarget, useActiveViewCommandScope } from "../app/ViewCommandScope";
import { useProductNavigationTarget } from '../app/useProductNavigation';
import {
  Plus,
  Clock3,
  BellRing,
  CircleCheck,
  Bell,
  Calendar,
  Search,
  Settings2,
  LifeBuoy,
  ShieldCheck,
} from "lucide-react";
import { Glass } from "../components/Glass";
import { useApp, type Reminder } from "../store/appStore";
import { shallow } from "zustand/shallow";
import { useTheme } from "../store/themeStore";

import { AnimatePresence } from "framer-motion";
import {

  computeTodayLayerSummary,
} from "@nexus/core";
import {
  QUIET_HOURS_KEY,
  REMINDER_TEMPLATES,
  createReminderFromTemplate,
  type ReminderTemplateId,
  readQuietHours,
  type QuietHoursState,
} from "./reminders/reminderHelpers";
import {
  ReminderCard,
  ReminderModal,
} from "./reminders/ReminderViewParts";

import { useVisibleClock } from './useVisibleClock';
import { ReminderSlot } from './reminders/ReminderSlot';
import { indexReminders, reminderBuckets, searchReminders, groupRemindersByDay } from './reminders/reminderList';
import './reminders/ReminderWorkspace.css'
import { Sun } from 'lucide-react'
const REMINDER_FILTER_STORAGE_KEY = "nx-reminders-filter-v1";
const REMINDER_SEARCH_STORAGE_KEY = "nx-reminders-search-v1";

const templateText: Record<ReminderTemplateId, { title: string; msg: string }> = {
  standup: { title: "Tägliche Teambesprechung", msg: "Stand, Hindernisse und nächste Schritte besprechen." },
  followup: { title: "Nachfassen", msg: "Rückmeldung prüfen und nächste Schritte planen." },
  break: { title: "Pause", msg: "Kurz aufstehen, etwas trinken und durchatmen." },
  review: { title: "Wochenrückblick", msg: "Offene Aufgaben und Notizen durchgehen." },
};

const snoozeError = {
  "owner-unavailable": "Der Erinnerungsdienst ist noch nicht bereit. Versuche es gleich noch einmal.",
  "delivery-unavailable": "Die Verschiebung wurde gespeichert. Der Abgleich der Benachrichtigungen steht noch aus.",
  "storage-unavailable": "Das Speichern konnte nicht bestätigt werden. Prüfe die Erinnerungen vor dem nächsten Versuch.",
  conflict: "Die Erinnerungen haben sich geändert. Prüfe die Liste und versuche es erneut.",
  validation: "Die Dauer für die Verschiebung ist ungültig.",
};

// Updating the text field or opening the editor doesn't change the list.
const ReminderRows = React.memo(function ReminderRows({ filtered, byDay, now, onEdit, selectedId }: {
  filtered: Reminder[];
  byDay: boolean;
  now: Date;
  onEdit: (id: string) => void;
  selectedId?: string;
}) {
  const grouped = useMemo(
    () => byDay ? groupRemindersByDay(filtered, now) : null,
    [filtered, byDay, now],
  );
  const firstPage = useMemo(() => new Set(filtered.slice(0, 8)), [filtered]);
  const renderReminder = (r: Reminder) => (
    <ReminderSlot key={r.id} label={r.title} eager={filtered.length <= 12 || firstPage.has(r)}
      last={r === filtered[filtered.length - 1]}>
      <button className="rm-row" aria-pressed={r.id === selectedId} onClick={() => onEdit(r.id)}
        data-state={r.done ? 'done' : Date.parse(r.snoozeUntil || r.datetime) < now.getTime() ? 'late' : 'active'}>
        {r.done ? <CircleCheck size={19}/> : <Bell size={19}/>}
        <span>{r.title}<small>{new Date(r.snoozeUntil || r.datetime).toLocaleString('de-DE',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}</small></span>
        <small>{r.done ? 'Erledigt' : Date.parse(r.snoozeUntil || r.datetime) < now.getTime() ? 'Überfällig' : r.snoozeUntil ? 'Verschoben' : 'Anstehend'}</small>
      </button>
    </ReminderSlot>
  );
  return grouped ? (
    Array.from(grouped.entries()).map(([day, items]) => (
      <div key={day} style={{ marginBottom: 20 }}>
        <div className="rm-heading">
          {day === 'Today' ? <Sun size={18}/> : <Calendar size={18}/>}
          {day === 'Today' ? 'Heute' : day === 'Tomorrow' ? 'Morgen' : day}
          <span>{items.length}</span>
        </div>
        <AnimatePresence>
          {items.map(renderReminder)}
        </AnimatePresence>
      </div>
    ))
  ) : (
    <AnimatePresence>
      {filtered.map(renderReminder)}
    </AnimatePresence>
  );
});

export function RemindersView({
  setView,
}: { setView?: (viewId: string) => void } = {}) {
  const activeCommandScope = useActiveViewCommandScope();
  const t = useTheme();
  const { reminders, tasks, delRem, addRem, snoozeRem } = useApp(s => ({
    reminders: s.reminders, tasks: s.tasks,
    delRem: s.delRem, addRem: s.addRem, snoozeRem: s.snoozeRem,
  }), shallow);

  const now = useVisibleClock(30_000);
  const [search, setSearch] = useState(() => {
    if (typeof window === "undefined") return "";
    return window.localStorage.getItem(REMINDER_SEARCH_STORAGE_KEY) || "";
  });
  const [filter, setFilter] = useState<
    "all" | "upcoming" | "overdue" | "soon" | "done"
  >(() => {
    if (typeof window === "undefined") return "upcoming";
    const saved = window.localStorage.getItem(REMINDER_FILTER_STORAGE_KEY);
    return (["all", "upcoming", "overdue", "soon", "done"] as const).includes(
      saved as any,
    )
      ? (saved as "all" | "upcoming" | "overdue" | "soon" | "done")
      : "upcoming";
  });
  const [newOpen, setNewOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [controlOpen, setControlOpen] = useState(false);
  const [controlMsg, setControlMsg] = useState("");
  const [quietHours, setQuietHours] = useState<QuietHoursState>(() =>
    readQuietHours(),
  );
  const [lastHealthCheckAt, setLastHealthCheckAt] = useState<string | null>(
    null,
  );
  const [lastRescheduleAt, setLastRescheduleAt] = useState<string | null>(null);
  const [lastRescheduleReason, setLastRescheduleReason] = useState<
    string | null
  >(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const navigationMessage = useProductNavigationTarget('reminder', target => {
    if (!useApp.getState().reminders.some(reminder => reminder.id === target.id)) return false;
    searchInputRef.current?.focus();
    setNewOpen(false);
    setEditId(target.id);
    return true;
  });

  useEffect(() => {
    try {
      localStorage.setItem(QUIET_HOURS_KEY, JSON.stringify(quietHours));
    } catch {}
  }, [quietHours]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(REMINDER_FILTER_STORAGE_KEY, filter);
  }, [filter]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(REMINDER_SEARCH_STORAGE_KEY, search);
  }, [search]);

  const editReminder = editId ? reminders.find((r) => r.id === editId) : undefined;

  const index = useMemo(() => indexReminders(reminders), [reminders]);
  const buckets = useMemo(() => reminderBuckets(index, now.getTime()), [index, now]);
  const { overdue, upcoming, done } = buckets;
  const { nextReminder } = index;
  const soonCount = buckets.soon.length;
  const openReminderCount = index.open.length;
  const notifyAvailable = Boolean((window as any).api?.notify);
  const query = React.useDeferredValue(search);
  const filtered = useMemo(() => searchReminders(buckets[filter], query), [buckets, filter, query]);
  const todaySummary = useMemo(
    () => computeTodayLayerSummary(tasks, reminders, now),
    [tasks, reminders, now],
  );




  const runHealthCheck = useCallback(() => {
    setLastHealthCheckAt(new Date().toISOString());
    setControlMsg(
      notifyAvailable
        ? "Nexus kann Systembenachrichtigungen anfordern."
        : "Systembenachrichtigungen sind nicht verfügbar. Öffne Nexus, um Hinweise in der App zu sehen.",
    );
    window.setTimeout(() => setControlMsg(""), 2800);
  }, [notifyAvailable]);

  const snoozeAllOverdue = useCallback(
    async (minutes: number) => {
      const overdueItems = reminders.filter(
        (r) => !r.done && new Date(r.snoozeUntil || r.datetime) < now,
      );
      setLastRescheduleReason(null);
      for (const reminder of overdueItems) {
        const result = await snoozeRem(reminder.id, minutes);
        if (result.ok === false) {
          setLastRescheduleReason(snoozeError[result.code]);
          return;
        }
      }
      if (overdueItems.length) setLastRescheduleAt(new Date().toISOString());
      const count = overdueItems.length;
      setLastRescheduleReason(count
        ? `${count} ${count === 1 ? "Erinnerung" : "Erinnerungen"} verschoben. Erneuter Hinweis in ${minutes} Minuten.`
        : "Keine überfälligen Erinnerungen."
      );
    },
    [reminders, now, snoozeRem],
  );

  const clearDone = useCallback(() => {
    const doneItems = reminders.filter((r) => r.done);
    if (!doneItems.length) return;
    const count = doneItems.length;
    const affected = count === 1 ? "Eine erledigte Erinnerung" : `${count} erledigte Erinnerungen`;
    if (!window.confirm(`${affected} im gesamten Workspace löschen? Auch Erinnerungen außerhalb des aktuellen Filters werden gelöscht. Offene Erinnerungen bleiben erhalten.`)) return;
    doneItems.forEach((r) => delRem(r.id));
    setControlMsg(`${affected} gelöscht.`);
    window.setTimeout(() => setControlMsg(""), 2600);
  }, [reminders, delRem]);

  const createTemplateReminder = useCallback(
    (templateId: ReminderTemplateId) => {
      const created = createReminderFromTemplate(templateId, new Date());
      if (!created) {
        setControlMsg("Vorlage nicht verfügbar.");
        window.setTimeout(() => setControlMsg(""), 2400);
        return;
      }
      addRem({
        ...templateText[templateId],
        datetime: created.datetime,
        repeat: created.repeat,
      });
      setControlMsg(`Erinnerung „${templateText[templateId].title}“ erstellt.`);
      window.setTimeout(() => setControlMsg(""), 2400);
    },
    [addRem],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!canHandleViewKeyboardEvent(event, activeCommandScope) || isEditableShortcutTarget(event.target) || newOpen) return;
      const key = event.key.toLowerCase();
      const cmd = event.metaKey || event.ctrlKey;

      if (cmd && !event.altKey && !event.shiftKey && key === "f") {
        event.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      if (hasPlainShortcutModifiers(event)) return;

      if (key === "n") {
        event.preventDefault();
        setNewOpen(true);
        return;
      }
      if (key === "1") {
        event.preventDefault();
        setFilter("upcoming");
        return;
      }
      if (key === "2") {
        event.preventDefault();
        setFilter("soon");
        return;
      }
      if (key === "3") {
        event.preventDefault();
        setFilter("overdue");
        return;
      }
      if (key === "4") {
        event.preventDefault();
        setFilter("all");
        return;
      }
      if (key === "5") {
        event.preventDefault();
        setFilter("done");
        return;
      }
      if (key === "c") {
        event.preventDefault();
        setControlOpen((open) => !open);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeCommandScope, newOpen]);
  const [pickedId, setPickedId] = useState('')
  const picked = filtered.find(item => item.id === pickedId) ?? filtered[0]
  return (
    <div
      className="nx-reminders-v6 nx-release-view"
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        overflow: "hidden",
      }}
    >
      {/* ── Header ── */}
      {navigationMessage && <p role="alert">{navigationMessage}</p>}
      <div className="rm-toolbar" role="group" aria-label="Erinnerungswerkzeuge">
      <div className="rm-filters" role="group" aria-label="Erinnerungen nach Status">
        {([
          { id: "all", label: "Alle", val: reminders.length, color: t.accent, Icon: Bell },
          { id: "upcoming", label: "Anstehend", val: upcoming.length, color: t.accent, Icon: Calendar },
          { id: "soon", label: "In 30 Min.", val: soonCount, color: "#ffad39", Icon: Clock3 },
          { id: "overdue", label: "Überfällig", val: overdue.length, color: "#ff657d", Icon: BellRing },
          { id: "done", label: "Erledigt", val: done.length, color: "#30d58a", Icon: CircleCheck },
        ] as const).map(({ id, Icon, color, label, val }) => (
          <button key={id} type="button" aria-pressed={filter === id}
            style={{ "--reminder-tone": color } as React.CSSProperties}
            onClick={() => setFilter(filter === id ? "all" : id)}>
            <Icon size={17} aria-hidden="true" /><span>{label}</span><strong>{val}</strong>
          </button>
        ))}
      </div>
        <label><Search size={16} /><input ref={searchInputRef} aria-label="Erinnerungen durchsuchen" type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Erinnerungen suchen" /></label>
        <button aria-expanded={controlOpen} onClick={() => setControlOpen(!controlOpen)} aria-label="Benachrichtigungen verwalten" title="Benachrichtigungen verwalten"><Settings2 size={17}/></button>
        <button className="rm-main" title="Erinnerung erstellen" onClick={() => setNewOpen(true)}><Plus size={16} aria-hidden="true"/><span>Erinnerung erstellen</span></button>
      </div>
      {controlOpen ? <div className="rm-settings" role="region" aria-label="Benachrichtigungen">
      <div
        className="nx-reminders-today-strip nx-release-strip"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          padding: "8px 14px",
          borderBottom: "1px solid rgba(255,255,255,0.06)",
          background: "rgba(0,0,0,0.05)",
          flexWrap: "wrap",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <span
            style={{
              fontSize: 10,
              opacity: 0.55,
              fontWeight: 700,
              letterSpacing: 0.4,
              textTransform: "uppercase",
            }}
          >
            Heute
          </span>
          <span style={{ fontSize: 11, opacity: 0.72 }}>
            Offen <b>{todaySummary.openTaskCount}</b>
          </span>
          <span style={{ fontSize: 11, opacity: 0.72 }}>
            Heute fällig <b>{todaySummary.dueTodayCount}</b>
          </span>
          <span
            style={{
              fontSize: 11,
              opacity: 0.72,
              color: todaySummary.overdueCount > 0 ? "#ff453a" : "inherit",
            }}
          >
            Überfällig <b>{todaySummary.overdueCount}</b>
          </span>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button
            onClick={() => setView?.("tasks")}
            style={{
              padding: "6px 10px",
              borderRadius: 8,
              border: "1px solid rgba(255,255,255,0.14)",
              background: "rgba(255,255,255,0.06)",
              color: "inherit",
              cursor: "pointer",
              fontSize: 11,
              fontWeight: 700,
            }}
          >
            Zu Aufgaben
          </button>
        </div>
      </div>
        <div
          style={{
            padding: "8px 14px",
            borderBottom: "1px solid rgba(255,255,255,0.06)",
            background: "rgba(0,0,0,0.04)",
            flexShrink: 0,
          }}
        >
          <Glass style={{ padding: "10px 12px" }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
                flexWrap: "wrap",
                marginBottom: 10,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <ShieldCheck size={13} style={{ color: t.accent }} />
                <span style={{ fontSize: 12, fontWeight: 800 }}>
                  Benachrichtigungen
                </span>
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  flexWrap: "wrap",
                }}
              >
                <span
                  style={{
                    fontSize: 10,
                    padding: "3px 8px",
                    borderRadius: 999,
                    border: notifyAvailable
                      ? "1px solid rgba(48,209,88,0.35)"
                      : "1px solid rgba(255,69,58,0.35)",
                    background: notifyAvailable
                      ? "rgba(48,209,88,0.12)"
                      : "rgba(255,69,58,0.12)",
                    color: notifyAvailable ? "#30d158" : "#ff453a",
                    fontWeight: 700,
                  }}
                >
                  {notifyAvailable ? "Systemanbindung verfügbar" : "Keine Systemanbindung"}
                </span>
                <span
                  style={{
                    fontSize: 10,
                    padding: "3px 8px",
                    borderRadius: 999,
                    border: "1px solid rgba(255,255,255,0.14)",
                    background: "rgba(255,255,255,0.05)",
                  }}
                >
                  Offen <b>{openReminderCount}</b>
                </span>
                <span
                  style={{
                    fontSize: 10,
                    padding: "3px 8px",
                    borderRadius: 999,
                    border: "1px solid rgba(255,255,255,0.14)",
                    background: "rgba(255,255,255,0.05)",
                  }}
                >
                  Überfällig <b>{overdue.length}</b>
                </span>
              </div>
            </div>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
                flexWrap: "wrap",
                marginBottom: 10,
              }}
            >
              <span style={{ fontSize: 11, opacity: 0.72 }}>
                Nächste offene Erinnerung ·{" "}
                <b>
                  {nextReminder
                    ? new Date(nextReminder).toLocaleString("de-DE")
                    : "keine"}
                </b>
              </span>
              <span style={{ fontSize: 11, opacity: 0.72 }}>
                Zuletzt verschoben ·{" "}
                <b>
                  {lastRescheduleAt
                    ? new Date(lastRescheduleAt).toLocaleString("de-DE")
                    : "noch nie"}
                </b>
              </span>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <button
                onClick={runHealthCheck}
                style={{
                  padding: "6px 10px",
                  borderRadius: 8,
                  border: "1px solid rgba(255,255,255,0.14)",
                  background: "rgba(255,255,255,0.06)",
                  color: "inherit",
                  cursor: "pointer",
                  fontSize: 11,
                  fontWeight: 700,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <Settings2 size={11} /> Systemanbindung prüfen
              </button>
              <button
                onClick={() => snoozeAllOverdue(15)}
                style={{
                  padding: "6px 10px",
                  borderRadius: 8,
                  border: "1px solid rgba(255,159,10,0.24)",
                  background: "rgba(255,159,10,0.1)",
                  color: "#ff9f0a",
                  cursor: "pointer",
                  fontSize: 11,
                  fontWeight: 700,
                }}
              >
                Alle überfälligen Erinnerungen in 15 Min. erneut melden
              </button>
              <button
                onClick={() => snoozeAllOverdue(60)}
                style={{
                  padding: "6px 10px",
                  borderRadius: 8,
                  border: "1px solid rgba(255,159,10,0.24)",
                  background: "rgba(255,159,10,0.08)",
                  color: "#ff9f0a",
                  cursor: "pointer",
                  fontSize: 11,
                  fontWeight: 700,
                }}
              >
                Alle überfälligen Erinnerungen in 1 Std. erneut melden
              </button>
              <button
                onClick={clearDone}
                disabled={!done.length}
                style={{
                  padding: "6px 10px",
                  borderRadius: 8,
                  border: "1px solid rgba(255,255,255,0.14)",
                  background: "rgba(255,255,255,0.06)",
                  color: "inherit",
                  cursor: "pointer",
                  fontSize: 11,
                  fontWeight: 700,
                  opacity: done.length ? 1 : 0.5,
                }}
              >
                Alle erledigten Erinnerungen löschen ({done.length})
              </button>
              <button
                onClick={() =>
                  setControlMsg(
                    "Solange Nexus geöffnet ist, prüft die App alle 15 Sekunden, welche Erinnerungen fällig sind. In der Ruhezeit pausieren die Hinweise.",
                  )
                }
                style={{
                  padding: "6px 10px",
                  borderRadius: 8,
                  border: "1px solid rgba(120,180,255,0.22)",
                  background: "rgba(120,180,255,0.1)",
                  color: "#7eb6ff",
                  cursor: "pointer",
                  fontSize: 11,
                  fontWeight: 700,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <LifeBuoy size={11} /> Hinweise in der App erklären
              </button>
            </div>
            <div
              style={{
                marginTop: 10,
                paddingTop: 10,
                borderTop: "1px solid rgba(255,255,255,0.07)",
                display: "flex",
                flexDirection: "column",
                gap: 8,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  flexWrap: "wrap",
                }}
              >
                <span style={{ fontSize: 11, fontWeight: 700 }}>
                  Ruhezeit
                </span>
                <label
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    fontSize: 11,
                    opacity: 0.82,
                  }}
                >
                  <input
                    type="checkbox"
                    aria-label="Ruhezeit aktiv"
                    checked={quietHours.enabled}
                    onChange={(event) =>
                      setQuietHours((prev) => ({
                        ...prev,
                        enabled: event.target.checked,
                      }))
                    }
                  />
                  aktiv
                </label>
              </div>
              <div
                style={{
                  display: "flex",
                  gap: 8,
                  flexWrap: "wrap",
                  alignItems: "center",
                }}
              >
                <label
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    fontSize: 11,
                    opacity: 0.8,
                  }}
                >
                  Beginn
                  <input aria-label="Beginn der Ruhezeit"
                    type="time"
                    value={quietHours.start}
                    onChange={(event) =>
                      setQuietHours((prev) => ({
                        ...prev,
                        start: event.target.value,
                      }))
                    }
                    style={{
                      borderRadius: 6,
                      border: "1px solid rgba(255,255,255,0.15)",
                      background: "rgba(255,255,255,0.05)",
                      color: "inherit",
                      padding: "3px 6px",
                      fontSize: 11,
                    }}
                  />
                </label>
                <label
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    fontSize: 11,
                    opacity: 0.8,
                  }}
                >
                  Ende
                  <input aria-label="Ende der Ruhezeit"
                    type="time"
                    value={quietHours.end}
                    onChange={(event) =>
                      setQuietHours((prev) => ({
                        ...prev,
                        end: event.target.value,
                      }))
                    }
                    style={{
                      borderRadius: 6,
                      border: "1px solid rgba(255,255,255,0.15)",
                      background: "rgba(255,255,255,0.05)",
                      color: "inherit",
                      padding: "3px 6px",
                      fontSize: 11,
                    }}
                  />
                </label>
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <span style={{ width: "100%", fontSize: 11, fontWeight: 700 }}>Erinnerung aus Vorlage erstellen</span>
                {REMINDER_TEMPLATES.map((template) => (
                  <button
                    key={template.id}
                    aria-label={`Erinnerung „${templateText[template.id].title}“ erstellen`}
                    onClick={() => createTemplateReminder(template.id)}
                    style={{
                      padding: "5px 8px",
                      borderRadius: 8,
                      border: "1px solid rgba(255,255,255,0.14)",
                      background: "rgba(255,255,255,0.05)",
                      color: "inherit",
                      cursor: "pointer",
                      fontSize: 11,
                      fontWeight: 700,
                    }}
                  >
                    {templateText[template.id].title}
                  </button>
                ))}
              </div>
            </div>
            {controlMsg || lastRescheduleReason || lastHealthCheckAt ? (
              <div role="status"
                style={{
                  marginTop: 10,
                  paddingTop: 10,
                  borderTop: "1px solid rgba(255,255,255,0.07)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 4,
                }}
              >
                {controlMsg ? (
                  <span style={{ fontSize: 11, color: t.accent }}>
                    {controlMsg}
                  </span>
                ) : null}
                {lastRescheduleReason ? (
                  <span style={{ fontSize: 10, opacity: 0.62 }}>
                    {lastRescheduleReason}
                  </span>
                ) : null}
                {lastHealthCheckAt ? (
                  <span style={{ fontSize: 10, opacity: 0.62 }}>
                    Letzte Prüfung am {new Date(lastHealthCheckAt).toLocaleString("de-DE")}
                  </span>
                ) : null}
              </div>
            ) : null}
          </Glass>
        </div>
      </div> : null}

      {/* ── List ── */}
      <div className="rm-split" data-empty={!picked}>
      <div data-reminder-list="" className="rm-list">
        {filtered.length === 0 ? (
          <div className="nx-reminders-empty">
            <Bell size={34} aria-hidden="true" />
            <h2>{search.trim() ? "Keine Treffer" : {
              overdue: "Nichts überfällig",
              done: "Noch keine erledigten Erinnerungen",
              soon: "In den nächsten 30 Minuten steht nichts an",
              upcoming: "Keine anstehenden Erinnerungen",
              all: "Noch keine Erinnerungen",
            }[filter]}</h2>
            {reminders.length > 0 && <button type="button" onClick={() => { setSearch(""); setFilter("all"); }}>
              Alle Erinnerungen anzeigen
            </button>}
          </div>
        ) : (
          <ReminderRows filtered={filtered} byDay now={now} onEdit={setPickedId} selectedId={picked?.id} />
        )}
      </div>
      {picked && <aside key={picked.id} className="rm-detail" aria-label="Erinnerungsdetails">
        <ReminderCard r={picked} now={now} onEdit={setEditId} setView={setView} />
      </aside>}
      </div>

      {/* Modals */}
      <AnimatePresence>
        {newOpen && (
          <ReminderModal
            key="new"
            onClose={() => setNewOpen(false)}
            setView={setView}
          />
        )}
        {editId && (
          <ReminderModal
            key={editId}
            reminder={editReminder}
            onClose={() => setEditId(null)}
            setView={setView}
          />
        )}
      </AnimatePresence>

    </div>
  );
}
