import React, { useEffect, useMemo, useRef, useState } from "react";
import { shallow } from "zustand/shallow";
import {
  CalendarDays, ChevronDown, ChevronRight, ChevronUp, ChevronsDown,
  CircleHelp, Eraser, FileText, List, Maximize2, MessageCircle, Minimize2,
  Palette, Search, Terminal as TerminalIcon, X,
} from "lucide-react";
import { TerminalAgentPanel, useTerminalAgent } from "@nexus/core/cloud/TerminalAgentPanel";
import { useTerminal } from "../store/terminalStore";
import { useTheme } from "../store/themeStore";
import { useApp } from "../store/appStore";
import { getWorkspaceScope, usesLocalWorkspace } from "../app/workspaceScope";
import "./terminal.css";

interface NexusTerminalProps {
  setView: (v: any) => void;
  availableViews?: readonly string[];
}

const COMMAND_CATALOG = [
  "help",
  "views",
  "menu list",
  "goto dashboard",
  "goto notes",
  "goto code",
  "goto tasks",
  "goto reminders",
  "goto canvas",
  "canvas list",
  "canvas new project-map",
  "canvas template roadmap Product Launch",
  "canvas focus",
  "spotlight",
  "search ",
  "new note",
  "new task",
  "new reminder",
  "theme list",
  "theme macOS Dark",
  "profile focus",
  "profile cinematic",
  "stats",
  "today",
  "calc ",
  "macro list",
  "macro start daily-flow",
  "macro stop",
  "macro run daily-flow",
  "undo",
  "redo",
  "history",
  "clear",
];

const QUICK_COMMANDS = [
  ["help", CircleHelp],
  ["search ", Search],
  ["today", CalendarDays],
  ["theme list", Palette],
  ["menu list", List],
  ["spotlight notes", FileText],
  ["clear", Eraser],
] as const;

function backToPrompt() {
  useTerminal.setState({ agentOpen: false });
}

function dismissAgent(text: string) {
  if (!useTerminal.getState().agentOpen) return;
  backToPrompt();
  useTerminal.getState().addHistory({ type: "warn", text });
}

export function NexusTerminal({ setView, availableViews }: NexusTerminalProps) {
  const {
    isOpen, agentOpen, history, executeCommand, setOpen, clearHistory,
    macros, recordingMacro, undoStack, redoStack,
  } = useTerminal();
  const [mode, reducedMotion] = useTheme((t) => [t.mode, t.qol.reducedMotion] as const, shallow);
  const [input, setInput] = useState("");
  const [historyIdx, setHistoryIdx] = useState(-1);
  const [isMinimized, setMinimized] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [more, setMore] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const beforeHistory = useRef("");
  const { available, showChat } = useTerminalAgent(
    isOpen && agentOpen,
    !!availableViews?.includes("settings"),
    typeof (window as any).api?.planChat === 'function',
    dismissAgent,
  );
  const inputHistory = useMemo(() => history.filter(line => line.type === "input")
    .map(line => line.text).reverse(), [history]);
  const suggestions = useMemo(() => {
    const query = input.trim().replace(/^\/+/, "").toLowerCase();
    if (!query) return [];
    const commands = available ? ["agent", ...COMMAND_CATALOG] : COMMAND_CATALOG;
    return commands.filter(cmd => cmd.toLowerCase().startsWith(query) && cmd !== query).slice(0, 4);
  }, [input, available]);
  const visibleHistory = useMemo(() => history.slice(-120).map(line => ({
    ...line, time: new Date(line.timestamp).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }),
  })), [history]);

  useEffect(() => {
    const log = scrollRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [history, isOpen, isMinimized, showChat, more, expanded]);

  useEffect(() => {
    if (isOpen && !isMinimized && !showChat) inputRef.current?.focus({ preventScroll: true });
  }, [isOpen, isMinimized, showChat]);

  function change(text: string) {
    setInput(text);
    setHistoryIdx(-1);
    beforeHistory.current = "";
  }

  function run(command: string) {
    if (!command.trim()) return;
    if (!command.endsWith(" ")) {
      executeCommand(command, {
        setView, t: useTheme.getState(), app: useApp.getState(), agentAvailable: available,
      });
      change("");
    } else change(command);
    inputRef.current?.focus();
  }

  function keyboard(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      if (event.altKey || event.shiftKey || !inputHistory.length) return;
      event.preventDefault();
      if (historyIdx === -1) beforeHistory.current = input;
      const next = Math.max(-1, Math.min(inputHistory.length - 1, historyIdx + (event.key === "ArrowUp" ? 1 : -1)));
      setHistoryIdx(next);
      setInput(next < 0 ? beforeHistory.current : inputHistory[next]);
    } else if (event.key === "Tab" && !event.shiftKey && suggestions[0]) {
      event.preventDefault();
      change(suggestions[0]);
    } else if ((event.ctrlKey || event.metaKey) && ["l", "k"].includes(event.key.toLowerCase())) {
      event.preventDefault();
      event.stopPropagation();
      clearHistory();
      change("");
    }
  }

  if (!isOpen) return null;
  const workspace = getWorkspaceScope();
  const macroNames = Object.keys(macros);
  const size = isMinimized ? "mini" : showChat ? "chat" : expanded ? "large" : "default";
  return (
    <section className="nxt-console" data-size={size} data-mode={mode} data-reduced={reducedMotion}
      aria-label="Nexus Terminal" onKeyDown={event => {
        if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        if (more) setMore(false);
        else setOpen(false);
      }}>
      {showChat && !isMinimized ? (
        <TerminalAgentPanel mode={mode} onBack={backToPrompt} onMinimize={() => setMinimized(true)} onClose={() => setOpen(false)}/>
      ) : <>
        <header className="nxt-head">
          <button type="button" className="nxt-title" onClick={() => setMinimized(!isMinimized)}
            aria-label={isMinimized ? "Terminal öffnen" : "Nexus Terminal minimieren"} title={isMinimized ? "Terminal öffnen" : "Minimieren"}>
            <TerminalIcon size={17}/>{showChat ? "Agentenchat" : "Nexus Terminal"}
            {isMinimized && <ChevronUp size={16}/>}
          </button>
          <span className="nxt-badge" title={workspace.name}>{usesLocalWorkspace() ? "Lokal" : workspace.name}</span>
          <span className="nxt-count">{inputHistory.length} {inputHistory.length === 1 ? "Befehl" : "Befehle"}</span>
          {recordingMacro && <button className="nxt-record" title="Aufnahme stoppen" onClick={() => run("macro stop")}>● {recordingMacro}</button>}
          <span className="nxt-space"/>
          {!isMinimized && <>
            <button type="button" className="nxt-clear" title="Verlauf leeren" aria-label="Verlauf leeren"
              onClick={() => { clearHistory(); change(""); inputRef.current?.focus(); }}>
              <Eraser size={16}/><span>Leeren</span>
            </button>
            <button type="button" title="Minimieren" aria-label="Minimieren" onClick={() => setMinimized(true)}><ChevronsDown size={17}/></button>
            <button type="button" aria-label={expanded ? "Verkleinern" : "Vergrößern"} title={expanded ? "Verkleinern" : "Vergrößern"}
              onClick={() => setExpanded(!expanded)}>{expanded ? <Minimize2 size={16}/> : <Maximize2 size={16}/>}</button>
          </>}
          <button type="button" title="Schließen" aria-label="Schließen" onClick={() => setOpen(false)}><X size={18}/></button>
        </header>
        {!isMinimized && <>
          <div className="nxt-log" ref={scrollRef} role="log" aria-live="polite" aria-label="Terminalausgabe" tabIndex={0}>
            {visibleHistory.map((line, i) => {
              const intro = line.type === "output" && i === 0 && line.text.startsWith("Nexus Terminal ·");
              const hint = line.type === "output" && i === 1 && line.text.startsWith("Gib help ");
              return <div key={line.timestamp + i} data-kind={line.type} className="nxt-line">
                {intro && <span className="nxt-dot"/>}
                {line.type === "input" && <ChevronRight size={16}/>}
                {line.type === "error" && <b>×</b>}
                {line.type === "warn" && <b>!</b>}
                {line.type === "success" && <b>✓</b>}
                <span>{hint ? <>Gib <button type="button" onClick={() => run("help")}>help</button> ein, um alle Befehle zu sehen.</> : line.text}</span>
                {!hint && <time dateTime={line.timestamp}>{line.time}</time>}
              </div>;
            })}
          </div>
          {more && <div className="nxt-chips nxt-macros" aria-label="Weitere Kurzbefehle" role="group">
            <button onClick={() => run("undo")}>undo · {undoStack.length}</button>
            <button onClick={() => run("redo")}>redo · {redoStack.length}</button>
            <button onClick={() => run("calc ")}>calc</button>
            <button onClick={() => run("calc 12*7")}>calc 12*7</button>
            <button onClick={() => run("macro list")}>Makros · {macroNames.length}</button>
            <button onClick={() => run(recordingMacro ? "macro stop" : "macro start quick-flow")}>
              {recordingMacro ? "Aufnahme stoppen" : "Makro aufnehmen"}
            </button>
            {macroNames.map(name => <button key={name} onClick={() => run("macro run " + name)}>▶ {name}</button>)}
          </div>}
          <div className="nxt-quick">
            <strong>Kurzbefehle</strong>
            <div className="nxt-chips" role="group" aria-label="Kurzbefehle">
              {available && <button type="button" className="nxt-agent" title="Agentenchat öffnen" onClick={() => run("agent")}><MessageCircle size={15}/>agent</button>}
              {QUICK_COMMANDS.map(([command, Icon]) =>
                <button key={command} type="button" onClick={() => run(command)}><Icon size={15}/>{command.trim()}</button>)}
            </div>
            <button type="button" aria-expanded={more} onClick={() => setMore(!more)}>
              {more ? <ChevronDown size={15}/> : <ChevronUp size={15}/>}{more ? "Weniger" : "Mehr"}
            </button>
          </div>
          {suggestions.length > 0 && <div className="nxt-chips" role="group" aria-label="Vorschläge">
            {suggestions.map(cmd => <button key={cmd} type="button" onClick={() => {
              change(cmd);
              inputRef.current?.focus();
            }}>{cmd}</button>)}
          </div>}
          <form className="nxt-prompt" onSubmit={event => { event.preventDefault(); run(input.trim()); }}>
            <ChevronRight size={18}/>
            <input ref={inputRef} value={input} onChange={event => change(event.target.value)} onKeyDown={keyboard}
              aria-label="Befehl" autoComplete="off" autoCorrect="off" spellCheck={false} autoCapitalize="off"
              placeholder="Befehl eingeben"/>
            <button type="submit" disabled={!input.trim()} aria-label="Befehl ausführen">Eingabe ↵</button>
          </form>
        </>}
      </>}
    </section>
  );
}
