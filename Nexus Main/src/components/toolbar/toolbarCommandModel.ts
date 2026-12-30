import { openAgentStudio } from '@nexus/core/devtools/studioBridge'
import { mainViewLabel } from "../../app/mainViewLabel";
import {
  Bell,
  CalendarDays,
  CheckSquare,
  Cloud,
  Code2,
  FileText,
  GitBranch,
  Moon,
  Palette,
  PanelsTopLeft,
  PanelLeft,
  PanelRight,
  Search,
  Sparkles,
  Terminal,
} from "lucide-react";
import { createCaptureIntent, parseCaptureIntentFromQuery, type CaptureIntent } from "@nexus/core";
import { requestEntityNavigation } from "@nexus/core/planning/entityNavigation";
import { workspaceOperation } from "@nexus/core/storage/workspaceOperation";
import { openProductTarget } from "../../app/useProductNavigation";
import { useApp } from "../../store/appStore";
import { useCanvas } from "../../store/canvasStore";
import { PRESETS } from "../../store/themeStore";
import { VIEW_ITEMS, type ToolbarViewItem } from "./constants";
import type { CommandItem } from "./types";

const nouns = { note:"Notiz", task:"Aufgabe", reminder:"Erinnerung", event:"Termin", code:"Datei", canvas:"Canvas" };

type ThemeLike = {
  accent: string;
  accent2: string;
  mode: "dark" | "light";
  qol: { reducedMotion: boolean };
  sidebarPosition: "left" | "right";
  setMode: (mode: "dark" | "light") => void;
  setQOL: (patch: { reducedMotion?: boolean }) => void;
  setToolbar: (patch: { toolbarMode: "spotlight" | "island" | "full-width" }) => void;
  setSidebarPosition: (position: "left" | "right") => void;
  preset: (name: string) => void;
};

type TerminalLike = {
  isOpen: boolean;
  setOpen: (value: boolean) => void;
};

type ToolbarAppLike = {
  notes: Array<any>;
  tasks: Array<any>;
  codes: Array<any>;
  reminders: Array<any>;
  addNote: () => void;
  addTask: (title?: string, status?: string) => void;
  addRem: (payload: { title: string; msg: string; datetime: string; repeat: string }) => void;
  addCode: (name?: string, language?: string) => void;
};

type BuildToolbarCommandsInput = {
  cloudHub?: boolean;
  t: ThemeLike;
  terminal: TerminalLike;
  app: ToolbarAppLike;
  canvases: Array<any>;
  addCanvas: (name?: string) => void;
  runCaptureIntent: (intent: CaptureIntent) => void;
  setView?: (view: any) => void;
  viewItems?: ToolbarViewItem[];
};

export function buildToolbarCommands({
  cloudHub = false,
  t,
  terminal,
  app,
  canvases,
  addCanvas,
  runCaptureIntent,
  setView,
  viewItems = [...VIEW_ITEMS],
}: BuildToolbarCommandsInput): CommandItem[] {
  const commands: CommandItem[] = [
    {
      id: "new-note",
      label: "Neue Notiz",
      type: "command",
      color: "#30D158",
      icon: FileText,
      hint: "Notiz als Entwurf öffnen",
      keywords: ["create", "new", "note", "quick"],
      action: () => {
        runCaptureIntent(createCaptureIntent("note"));
      },
    },
    {
      id: "new-task",
      label: "Neue Aufgabe",
      type: "command",
      color: "#FF9F0A",
      icon: CheckSquare,
      hint: "Aufgabe als Entwurf öffnen",
      keywords: ["create", "new", "task", "todo", "kanban"],
      action: () => {
        runCaptureIntent(createCaptureIntent("task"));
      },
    },
    {
      id: "new-reminder",
      label: "Neue Erinnerung",
      type: "command",
      color: "#FF453A",
      icon: Bell,
      hint: "Uhrzeit im Entwurf prüfen",
      keywords: ["create", "new", "reminder", "alarm", "notify"],
      action: () => {
        runCaptureIntent(createCaptureIntent("reminder"));
      },
    },
    {
      id: "new-event", label: "Neuer Termin", type: "command", color: "#64D2FF", icon: CalendarDays,
      hint: "Kalendertermin vorbereiten", keywords: ["create", "new", "event", "calendar"],
      action: () => runCaptureIntent(createCaptureIntent("event")),
    },
    {
      id: "agent-studio",
      label: "Agentenstudio öffnen",
      type: "command",
      color: t.accent2,
      icon: PanelsTopLeft,
      hint: "DevTools · Diagramme und Prototypen",
      keywords: ["devtools", "studio", "prototyp", "diagramm", "visualisierung"],
      action: () => { openAgentStudio(); },
    },
    {
      id: "toggle-terminal",
      label: terminal.isOpen ? "Terminal schließen" : "Terminal öffnen",
      type: "command",
      color: t.accent,
      icon: Terminal,
      hint: "Nexus-Terminal umschalten",
      keywords: ["console", "shell", "terminal"],
      action: () => terminal.setOpen(!terminal.isOpen),
    },
    {
      id: "toggle-theme",
      label: t.mode === "dark" ? "Helles Design verwenden" : "Dunkles Design verwenden",
      type: "command",
      color: t.accent2,
      icon: Moon,
      hint: "Zwischen Hell und Dunkel wechseln",
      keywords: ["theme", "light", "dark", "appearance"],
      action: () => t.setMode(t.mode === "dark" ? "light" : "dark"),
    },
    {
      id: "toggle-reduced-motion",
      label: t.qol.reducedMotion ? "Animationen aktivieren" : "Bewegung reduzieren",
      type: "command",
      color: "#64D2FF",
      icon: Sparkles,
      hint: "Animationen in der App anpassen",
      keywords: ["motion", "animation", "accessibility"],
      action: () => t.setQOL({ reducedMotion: !t.qol.reducedMotion }),
    },
    {
      id: "new-canvas",
      label: "Neuer Canvas",
      type: "command",
      color: "#64D2FF",
      icon: GitBranch,
      hint: "Leere Arbeitsfläche direkt anlegen",
      keywords: ["new", "canvas", "map", "graph", "diagram"],
      action: () => {
        runCaptureIntent(createCaptureIntent("canvas", { title: "Neue Idee", targetView: "canvas" }));
      },
    },
    {
      id: "canvas-template-mindmap",
      label: "Mindmap anlegen",
      type: "command",
      color: "#64D2FF",
      icon: GitBranch,
      hint: "Zusammenhängende Karten auf dem Canvas anlegen",
      keywords: ["canvas", "template", "mindmap", "project"],
      action: () => {
        if (!canvases.length) addCanvas("Mindmap");
        setView?.("canvas");
        window.dispatchEvent(
          new CustomEvent("nx-canvas-command", {
            detail: {
              action: "template",
              template: "mindmap",
              title: "Mindmap",
              includeNotes: true,
              includeTasks: true,
            },
          }),
        );
      },
    },
    {
      id: "canvas-template-roadmap",
      label: "Roadmap anlegen",
      type: "command",
      color: "#30D158",
      icon: GitBranch,
      hint: "Roadmap mit Meilensteinen auf dem Canvas anlegen",
      keywords: ["canvas", "template", "roadmap", "milestone"],
      action: () => {
        if (!canvases.length) addCanvas("Roadmap");
        setView?.("canvas");
        window.dispatchEvent(
          new CustomEvent("nx-canvas-command", {
            detail: {
              action: "template",
              template: "roadmap",
              title: "Roadmap",
              includeNotes: true,
              includeTasks: true,
            },
          }),
        );
      },
    },
    {
      id: "canvas-auto-layout-board",
      label: "Canvas als Board anordnen",
      type: "command",
      color: "#FF9F0A",
      icon: GitBranch,
      hint: "Karten nach Status in Spalten anordnen",
      keywords: ["canvas", "layout", "board", "snap"],
      action: () => {
        setView?.("canvas");
        window.dispatchEvent(
          new CustomEvent("nx-canvas-command", {
            detail: { action: "layout", mode: "board" },
          }),
        );
      },
    },
    {
      id: "canvas-template-ai-project",
      label: "Projektübersicht anlegen",
      type: "command",
      color: "#5E5CE6",
      icon: Sparkles,
      hint: "Projektstruktur auf dem Canvas vorbereiten",
      keywords: ["canvas", "template", "ai", "brief", "project", "generator"],
      action: () => {
        if (!canvases.length) addCanvas("Project Brief");
        setView?.("canvas");
        window.dispatchEvent(
          new CustomEvent("nx-canvas-command", {
            detail: {
              action: "template",
              template: "ai-project",
              title: "Project Brief",
              includeNotes: true,
              includeTasks: true,
            },
          }),
        );
      },
    },
    {
      id: "toolbar-spotlight",
      label: "Spotlight als Werkzeugleiste",
      type: "command",
      color: "#64D2FF",
      icon: Search,
      hint: "Nur den Suchzugang in der Werkzeugleiste zeigen",
      keywords: ["toolbar", "spotlight", "layout", "mode"],
      action: () => t.setToolbar({ toolbarMode: "spotlight" }),
    },
    {
      id: "toolbar-island",
      label: "Kompakte Werkzeugleiste",
      type: "command",
      color: t.accent,
      icon: Palette,
      hint: "Schwebende Leiste verwenden",
      keywords: ["toolbar", "island", "dock", "layout"],
      action: () => t.setToolbar({ toolbarMode: "island" }),
    },
    {
      id: "toolbar-full",
      label: "Werkzeugleiste in voller Breite",
      type: "command",
      color: "#5E5CE6",
      icon: Palette,
      hint: "Gesamte Fensterbreite nutzen",
      keywords: ["toolbar", "full", "wide", "layout"],
      action: () => t.setToolbar({ toolbarMode: "full-width" }),
    },
    {
      id: "sidebar-side",
      label:
        t.sidebarPosition === "left"
          ? "Seitenleiste nach rechts"
          : "Seitenleiste nach links",
      type: "command",
      color: "#8E8E93",
      icon: t.sidebarPosition === "left" ? PanelRight : PanelLeft,
      hint: "Position der Navigation ändern",
      keywords: ["sidebar", "left", "right", "layout"],
      action: () =>
        t.setSidebarPosition(t.sidebarPosition === "left" ? "right" : "left"),
    },
    ...(cloudHub ? [{
      id: "cloud-hub",
      label: "Cloud & Agent",
      type: "command" as const,
      color: "#64D2FF",
      icon: Cloud,
      hint: "ChatGPT im Workspace öffnen",
      keywords: ["cloud", "agent", "chatgpt", "assistent", "verbindungen", "geräte", "sync"],
      action: () => { window.dispatchEvent(new Event("nexus-cloud-hub")); },
    }] : []),
    ...viewItems.map((v) => ({
      id: `goto-${v.id}`,
      label: mainViewLabel(v.id, v.label),
      type: "command" as const,
      color: v.color,
      icon: v.icon,
      hint: "Bereich öffnen",
      keywords: ["goto", "view", "navigate", v.label.toLowerCase(), v.id],
      action: () => setView?.(v.id),
    })),
    ...PRESETS.slice(0, 12).map((name) => ({
      id: `preset-${name}`,
      label: name,
      type: "command" as const,
      color: "#7D7AFF",
      icon: Palette,
      hint: "Design anwenden",
      keywords: ["theme", "preset", "style", name.toLowerCase()],
      action: () => t.preset(name),
    })),
  ];
  const allowed = new Set<string>(viewItems.map(item => item.id));
  const destination: Record<string,string> = {
    "cloud-hub": "settings",
    "new-note":"notes", "new-task":"tasks", "new-reminder":"reminders", "new-event":"calendar", "new-canvas":"canvas",
  };
  return commands.filter(({id}) => {
    const target = id.startsWith("canvas-") ? "canvas" : destination[id];
    return !target || allowed.has(target);
  });
}

type BuildToolbarSuggestionsInput = {
  search: string;
  commands: CommandItem[];
  app: ToolbarAppLike;
  canvases: Array<any>;
  setView?: (view: any) => void;
  viewItems?: ToolbarViewItem[];
  runCaptureIntent: (intent: CaptureIntent) => void;
  runTerminalCommand: (command: string) => void;
};

export function buildToolbarSuggestions({
  search,
  commands,
  app,
  canvases,
  setView,
  viewItems = [...VIEW_ITEMS],
  runCaptureIntent,
  runTerminalCommand,
}: BuildToolbarSuggestionsInput) {
  const raw = search.trim();
  if (!raw) return [] as CommandItem[];
  const q = raw.toLowerCase();
  const items: CommandItem[] = [];

  const gotoMatch = raw.match(/^(goto:|view:)\s*(.+)$/i);
  const terminalMatch = raw.match(/^(>|cmd:|term:)\s*(.+)$/i);
  const captureIntent = parseCaptureIntentFromQuery(raw);
  const allowed = new Set<string>(viewItems.map(view => view.id));
  const targets = { note:"notes", task:"tasks", event:"calendar", reminder:"reminders", code:"code", canvas:"canvas" };
  if (captureIntent && allowed.has(targets[captureIntent.type])) {
    const captureLabel = captureIntent.title?.trim() || "Ohne Titel";
    const iconByType = {
      note: FileText,
      task: CheckSquare,
      event: CalendarDays,
      reminder: Bell,
      code: Code2,
      canvas: GitBranch,
    } as const;
    const colorByType = {
      note: "#30D158",
      task: "#FF9F0A",
      event: "#64D2FF",
      reminder: "#FF453A",
      code: "#BF5AF2",
      canvas: "#64D2FF",
    } as const;
    items.push({
      id: `capture-${captureIntent.type}-${captureLabel.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      label: `${nouns[captureIntent.type]} · ${captureLabel}`,
      type: "command",
      color: colorByType[captureIntent.type],
      icon: iconByType[captureIntent.type],
      hint: ["canvas","code"].includes(captureIntent.type) ? "Direkt anlegen" : "Als Entwurf öffnen",
      action: () => runCaptureIntent(captureIntent),
    });
  }

  if (gotoMatch?.[2]?.trim()) {
    const targetQ = gotoMatch[2].trim().toLowerCase();
    const target = viewItems.find(
      (view) => view.id.includes(targetQ) || view.label.toLowerCase().includes(targetQ) || mainViewLabel(view.id, view.label).toLowerCase().includes(targetQ),
    );
    if (target) {
      items.push({
        id: `goto-direct-${target.id}`,
        label: mainViewLabel(target.id, target.label),
        type: "command",
        color: target.color,
        icon: target.icon,
        hint: "Bereich öffnen",
        action: () => setView?.(target.id),
      });
    }
  }

  if (terminalMatch?.[2]?.trim()) {
    const terminalCommand = terminalMatch[2].trim();
    const terminalCommandId =
      terminalCommand
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, "-")
        .slice(0, 48) || "run";
    items.push({
      id: `terminal-cmd-${terminalCommandId}`,
      label: `> ${terminalCommand}`,
      type: "command",
      color: "#64D2FF",
      icon: Terminal,
      hint: "Nexus-Befehl direkt ausführen",
      action: () => runTerminalCommand(terminalCommand),
    });
  }

  if (allowed.has("notes")) app.notes
    .filter((note) => note.title.toLowerCase().includes(q))
    .slice(0, 4)
    .forEach((note) => {
      items.push({
        id: `note-${note.id}`,
        label: note.title || "Ohne Titel",
        type: "note",
        color: "#30D158",
        icon: FileText,
        hint: "In Notizen öffnen",
        action: () => {
          if (!setView || workspaceOperation.isActive()) return;
          requestEntityNavigation("main", { kind: "note", id: note.id });
          setView("notes");
        },
      });
    });

  if (allowed.has("tasks")) app.tasks
    .filter((task) => task.title.toLowerCase().includes(q))
    .slice(0, 4)
    .forEach((task) => {
      items.push({
        id: `task-${task.id}`,
        label: task.title,
        type: "task",
        color: "#FF9F0A",
        icon: CheckSquare,
        hint: "Im Aufgabenboard öffnen",
        action: () => openProductTarget({kind:"task", id:task.id}, setView),
      });
    });

  if (allowed.has("code")) app.codes
    .filter((code) => code.name.toLowerCase().includes(q))
    .slice(0, 4)
    .forEach((code) => {
      items.push({
        id: `code-${code.id}`,
        label: code.name,
        type: "code",
        color: "#BF5AF2",
        icon: Code2,
        hint: "Im Code-Archiv öffnen",
        action: () => {
          if (workspaceOperation.isActive()) return;
          useApp.getState().setCode(code.id);
          setView?.("code");
        },
      });
    });

  if (allowed.has("reminders")) app.reminders
    .filter((reminder) => reminder.title.toLowerCase().includes(q))
    .slice(0, 4)
    .forEach((reminder) => {
      items.push({
        id: `rem-${reminder.id}`,
        label: reminder.title,
        type: "reminder",
        color: "#FF453A",
        icon: Bell,
        hint: "In Erinnerungen öffnen",
        action: () => openProductTarget({kind:"reminder", id:reminder.id}, setView),
      });
    });

  if (allowed.has("canvas")) canvases
    .filter((canvas) => canvas.name.toLowerCase().includes(q))
    .slice(0, 3)
    .forEach((canvas) => {
      items.push({
        id: `canvas-${canvas.id}`,
        label: canvas.name,
        type: "canvas",
        color: "#64D2FF",
        icon: GitBranch,
        hint: "In Canvas öffnen",
        action: () => {
          if (workspaceOperation.isActive()) return;
          const state = useCanvas.getState();
          if (state.activeCanvasId !== canvas.id) state.setActiveCanvas(canvas.id);
          setView?.("canvas");
        },
      });
    });

  const terms = q.split(/\s+/);
  commands
    .filter((command) => terms.every(term =>
      [command.label, command.hint || "", ...(command.keywords || [])]
        .join(" ")
        .toLowerCase()
        .includes(term)),
    )
    .sort((a,b) => Number(b.label.toLowerCase() === q) - Number(a.label.toLowerCase() === q))
    .slice(0, 10)
    .forEach((command) => items.push(command));

  const deduped: CommandItem[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    deduped.push(item);
  }

  return deduped.sort((a,b) => Number(b.label.toLowerCase() === q) - Number(a.label.toLowerCase() === q)).slice(0, 14);
}
