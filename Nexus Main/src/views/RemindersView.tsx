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
import { hexToRgb } from "../lib/utils";
import { AnimatePresence } from "framer-motion";
import {
  calculateNexusViewQuality,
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

const REMINDER_FILTER_STORAGE_KEY = "nx-reminders-filter-v1";
const REMINDER_SEARCH_STORAGE_KEY = "nx-reminders-search-v1";

// Updating the text field or opening the editor doesn't change the list.
const ReminderRows = React.memo(function ReminderRows({ filtered, byDay, now, onEdit, setView }: {
  filtered: Reminder[];
  byDay: boolean;
  now: Date;
  onEdit: (id: string) => void;
  setView?: (viewId: string) => void;
}) {
  const grouped = useMemo(
    () => byDay ? groupRemindersByDay(filtered, now) : null,
    [filtered, byDay, now],
  );
  const firstPage = useMemo(() => new Set(filtered.slice(0, 8)), [filtered]);
  const renderReminder = (r: Reminder) => (
    <ReminderSlot key={r.id} label={r.title} eager={filtered.length <= 12 || firstPage.has(r)}
      last={r === filtered[filtered.length - 1]}>
      <ReminderCard r={r} now={now} onEdit={onEdit} setView={setView} />
    </ReminderSlot>
  );
  return grouped ? (
    Array.from(grouped.entries()).map(([day, items]) => (
      <div key={day} style={{ marginBottom: 20 }}>
        <div
          style={{
            fontSize: 11,
            fontWeight: 800,
            opacity: 0.4,
            textTransform: "uppercase",
            letterSpacing: 1,
            marginBottom: 8,
            display: "flex",
            alignItems: "center",
            gap: 8,
          }}
        >
          <Calendar size={10} /> {day}
          <div
            style={{
              flex: 1,
              height: 1,
              background: "rgba(255,255,255,0.07)",
              marginLeft: 4,
            }}
          />
          <span style={{ opacity: 0.6 }}>{items.length}</span>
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
  const rgb = hexToRgb(t.accent);
  const { reminders, tasks, updateReminder, delRem, addRem, snoozeRem } = useApp(s => ({
    reminders: s.reminders, tasks: s.tasks, updateReminder: s.updateReminder,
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
  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (search.trim()) count += 1;
    if (filter !== "upcoming") count += 1;
    return count;
  }, [filter, search]);

  const staleDoneCount = useMemo(() => {
    const cutoff = now.getTime() - 14 * 24 * 60 * 60 * 1000;
    return done.filter(
      ({ reminder }) => Date.parse(reminder.datetime) < cutoff,
    ).length;
  }, [done, now]);

  const reminderQuality = useMemo(
    () =>
      calculateNexusViewQuality({
        totalItems: reminders.length,
        visibleItems: filtered.length,
        searchActive: Boolean(search.trim()),
        filtersActive: activeFilterCount,
        overdueItems: overdue.length,
        staleItems: staleDoneCount,
        synced: notifyAvailable,
      }),
    [
      activeFilterCount,
      filtered.length,
      notifyAvailable,
      overdue.length,
      reminders.length,
      search,
      staleDoneCount,
    ],
  );

  const resetReminderView = useCallback(() => {
    setSearch("");
    setFilter("upcoming");
  }, []);

  const runHealthCheck = useCallback(() => {
    setLastHealthCheckAt(new Date().toISOString());
    setControlMsg(
      notifyAvailable
        ? "Notification bridge verfügbar"
        : "Notification bridge nicht verfügbar",
    );
    window.setTimeout(() => setControlMsg(""), 2800);
  }, [notifyAvailable]);

  const snoozeAllOverdue = useCallback(
    async (minutes: number) => {
      const overdueItems = reminders.filter(
        (r) => !r.done && new Date(r.snoozeUntil || r.datetime) < now,
      );
      for (const reminder of overdueItems) {
        const result = await snoozeRem(reminder.id, minutes);
        if (result.ok === false) { setControlMsg(result.message); return; }
      }
      setLastRescheduleAt(new Date().toISOString());
      setLastRescheduleReason(
        overdueItems.length > 0
          ? `manual-overdue-${minutes}m`
          : "no-overdue-reminders",
      );
    },
    [reminders, now, snoozeRem],
  );

  const clearDone = useCallback(() => {
    const doneItems = reminders.filter((r) => r.done);
    doneItems.forEach((r) => delRem(r.id));
    setControlMsg(
      doneItems.length > 0
        ? "Erledigte Reminder gelöscht"
        : "Keine erledigten Reminder",
    );
    window.setTimeout(() => setControlMsg(""), 2600);
  }, [reminders, delRem]);

  const createTemplateReminder = useCallback(
    (templateId: ReminderTemplateId) => {
      const created = createReminderFromTemplate(templateId, new Date());
      if (!created) {
        setControlMsg("Template nicht verfugbar");
        window.setTimeout(() => setControlMsg(""), 2400);
        return;
      }
      addRem({
        title: created.title,
        msg: created.msg,
        datetime: created.datetime,
        repeat: created.repeat,
      });
      setControlMsg(`Template erstellt: ${created.template.label}`);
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
      <div
        className="nx-reminders-toolbar nx-release-toolbar"
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "10px 14px",
          borderBottom: "1px solid rgba(255,255,255,0.07)",
          flexShrink: 0,
          background: "rgba(0,0,0,0.1)",
        }}
      >
        <div style={{ position: "relative", flex: 1, maxWidth: 520 }}>
          <Search
            size={13}
            style={{
              position: "absolute",
              left: 10,
              top: "50%",
              transform: "translateY(-50%)",
              opacity: 0.4,
            }}
          />
          <input
            ref={searchInputRef}
            aria-label="Erinnerungen durchsuchen"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search reminders…"
            style={{
              width: "100%",
              padding: "7px 10px 7px 32px",
              borderRadius: 9,
              background: "rgba(255,255,255,0.07)",
              border: "1px solid rgba(255,255,255,0.1)",
              outline: "none",
              fontSize: 12,
              color: "inherit",
            }}
          />
        </div>
        <button
          onClick={() => setNewOpen(true)}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            padding: "7px 14px",
            borderRadius: 9,
            background: t.accent,
            border: "none",
            cursor: "pointer",
            color: "#fff",
            fontSize: 12,
            fontWeight: 700,
            boxShadow: `0 2px 14px rgba(${rgb},0.4)`,
            flexShrink: 0,
          }}
        >
          <Plus size={15} /> Erinnerung erstellen
        </button>
      </div>

      <div className="nx-reminders-stats nx-release-strip" role="group" aria-label="Erinnerungen nach Status">
        {([
          { id: "all", label: "Alle", val: reminders.length, color: t.accent, Icon: Bell },
          { id: "upcoming", label: "Anstehend", val: upcoming.length, color: t.accent, Icon: Calendar },
          { id: "soon", label: "Nächste 30 Min.", val: soonCount, color: "#ffad39", Icon: Clock3 },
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
            Zu Tasks
          </button>
          <button
            onClick={() => setControlOpen((open) => !open)}
            style={{
              padding: "6px 10px",
              borderRadius: 8,
              border: "1px solid rgba(255,255,255,0.14)",
              background: controlOpen
                ? `rgba(${rgb},0.12)`
                : "rgba(255,255,255,0.06)",
              color: controlOpen ? t.accent : "inherit",
              cursor: "pointer",
              fontSize: 11,
              fontWeight: 700,
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
            }}
          >
            <ShieldCheck size={12} /> Control Center
          </button>
        </div>
      </div>

      {controlOpen ? (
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
                  Notification Control Center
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
                  {notifyAvailable ? "Bridge verfügbar" : "Bridge fehlt"}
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
                  Open: <b>{openReminderCount}</b>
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
                Nächster Reminder:{" "}
                <b>
                  {nextReminder
                    ? new Date(nextReminder).toLocaleString()
                    : "keiner"}
                </b>
              </span>
              <span style={{ fontSize: 11, opacity: 0.72 }}>
                Letzter Reschedule:{" "}
                <b>
                  {lastRescheduleAt
                    ? new Date(lastRescheduleAt).toLocaleString()
                    : "noch keiner"}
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
                <Settings2 size={11} /> Health prüfen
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
                Snooze Overdue +15m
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
                Snooze Overdue +1h
              </button>
              <button
                onClick={clearDone}
                style={{
                  padding: "6px 10px",
                  borderRadius: 8,
                  border: "1px solid rgba(255,255,255,0.14)",
                  background: "rgba(255,255,255,0.06)",
                  color: "inherit",
                  cursor: "pointer",
                  fontSize: 11,
                  fontWeight: 700,
                  opacity: 0.9,
                }}
              >
                Clear Done
              </button>
              <button
                onClick={() =>
                  setControlMsg(
                    "Fallback: lokaler Polling-Checker läuft alle 15s.",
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
                <LifeBuoy size={11} /> Fallback erklären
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
                  Quiet Hours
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
                  start
                  <input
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
                  ende
                  <input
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
                {REMINDER_TEMPLATES.map((template) => (
                  <button
                    key={template.id}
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
                    Template: {template.label}
                  </button>
                ))}
              </div>
            </div>
            {controlMsg || lastRescheduleReason || lastHealthCheckAt ? (
              <div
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
                    Reschedule-Status: {lastRescheduleReason}
                  </span>
                ) : null}
                {lastHealthCheckAt ? (
                  <span style={{ fontSize: 10, opacity: 0.62 }}>
                    Health Check: {new Date(lastHealthCheckAt).toLocaleString()}
                  </span>
                ) : null}
              </div>
            ) : null}
          </Glass>
        </div>
      ) : null}

      {/* ── List ── */}
      <div data-reminder-list="" style={{ flex: 1, overflowY: "auto", padding: "12px 14px" }}>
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
          <ReminderRows filtered={filtered} byDay={filter === "all" || filter === "upcoming"}
            now={now} onEdit={setEditId} setView={setView} />
        )}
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
