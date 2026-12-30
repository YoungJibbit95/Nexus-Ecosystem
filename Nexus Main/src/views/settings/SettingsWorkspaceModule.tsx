import { cloudWorkspace, openMainCloud } from "../../app/cloudProfile";
import React, { useRef, useState } from "react";
import {
  ArrowRight, BookOpen, ChevronDown, Cloud, Command, Download, FileCog, LayoutGrid,
  Monitor, Palette, RotateCcw, Sparkles, TerminalSquare, Upload, Waves, Wrench,
} from "lucide-react";
import { PersonalChat, hasPlanChat } from "@nexus/core/cloud/PersonalChat";
import { SettingsBackupRestorePanel } from "./SettingsBackupRestorePanel";
import { SettingsAssistantPlanningPanel } from "./SettingsAssistantPlanningPanel";
import "./workspaceTools.css";

type SettingsWorkspaceModuleProps = {
  onOpenWalkthrough?: () => void;
  clearSpotlight: () => void;
  clearTerminalWorkspace: () => void;
  resetDashboardLayout: () => void;
  onExportSettings: () => void;
  onImportSettings: (file: File) => void;
  onResetAppearanceSettings: () => void;
  onResetLayoutSettings: () => void;
  onResetMotionSettings: () => void;
  onResetAllSettings: () => void;
  toast: (text: string) => void;
};

export function SettingsWorkspaceModule({
  onOpenWalkthrough,
  clearSpotlight,
  clearTerminalWorkspace,
  resetDashboardLayout,
  onExportSettings,
  onImportSettings,
  onResetAppearanceSettings,
  onResetLayoutSettings,
  onResetMotionSettings,
  onResetAllSettings,
  toast,
}: SettingsWorkspaceModuleProps) {
  const runWithConfirm = (message: string, action: () => void) => {
    if (!window.confirm(message)) return;
    action();
  };

  const settingsFile = useRef<HTMLInputElement>(null);
  const [opening, setOpening] = useState(false);

  const openConnections = async () => {
    if (cloudWorkspace) {
      window.dispatchEvent(new Event("nexus-cloud-settings"));
      return;
    }
    if (!openMainCloud || opening) return;
    setOpening(true);
    try {
      if (!await openMainCloud()) toast("Die Cloud-Auswahl wird bereits geöffnet.");
    } catch {
      toast("Cloud-Workspace konnte nicht geöffnet werden.");
    } finally { setOpening(false); }
  };

  return (
    <div className="nx-safe">
      {(cloudWorkspace || openMainCloud) && (
        <section className="nx-safe-card nx-safe-cloud">
          <div className="nx-safe-connect" aria-hidden="true">
            <Monitor size={21} />
            <span />
            <Cloud size={29} />
            <span />
            <Sparkles size={20} />
          </div>
          <div>
            <h3>Nexus Cloud &amp; ChatGPT</h3>
            <p>{cloudWorkspace
              ? "Verwalte den ganzen Workspace oder teile einzelne Notizen."
              : "Abgleich und Freigaben findest du auch unter Konto & Cloud."}</p>
          </div>
          <button type="button" className="nx-safe-primary" disabled={opening} onClick={() => void openConnections()}>
            {cloudWorkspace ? "ChatGPT und Geräte verwalten" : opening ? "Cloud wird geöffnet …" : "Cloud und ChatGPT für dieses Projekt"}
            <ArrowRight size={16} aria-hidden="true" />
          </button>
          {opening && <progress aria-label="Cloud-Workspace wird geöffnet" />}
        </section>
      )}

      {hasPlanChat() && <details className="nx-safe-card nx-safe-plans">
        <summary><span className="nx-safe-icon"><TerminalSquare size={19} /></span>
          <span><strong>ChatGPT im Terminal</strong><small>Eigenen Tarif verwenden und Konten verwalten</small></span>
          <ChevronDown size={18} />
        </summary>
        <PersonalChat settings />
      </details>}
      <SettingsBackupRestorePanel toast={toast} />

      <details className="nx-safe-card nx-safe-plans">
        <summary>
          <span className="nx-safe-icon"><Sparkles size={19} /></span>
          <span><strong>Planen mit ChatGPT oder Codex</strong>
            <small>Vorlage kopieren, Kontext auswählen oder einen Entwurf als JSON laden.</small>
          </span>
          <ChevronDown size={18} />
        </summary>
        <SettingsAssistantPlanningPanel />
      </details>

      <section className="nx-safe-card">
        <div className="nx-safe-heading">
          <span className="nx-safe-icon"><FileCog size={19} /></span>
          <div><h3>Einstellungen sichern</h3><p>Design, Layout und Leistung als separate Datei.</p></div>
        </div>
        <div className="nx-safe-actions">
          <button type="button" onClick={onExportSettings}><Download size={16} /> Einstellungen exportieren</button>
          <button type="button" onClick={() => settingsFile.current?.click()}><Upload size={16} /> Einstellungen importieren</button>
          <input ref={settingsFile} type="file" accept="application/json,.json" hidden onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) onImportSettings(file);
          }} />
        </div>
      </section>

      <section className="nx-safe-card nx-safe-shortcuts" aria-label="Einstiegshilfe und Suche">
        <button type="button" onClick={onOpenWalkthrough} disabled={!onOpenWalkthrough}>
          <BookOpen size={16} /> Guide erneut öffnen
        </button>
        <button type="button" onClick={() => window.dispatchEvent(new CustomEvent("nx-open-spotlight", { detail: { query: "" } }))}>
          <Command size={16} /> Spotlight öffnen
        </button>
      </section>

      <details className="nx-safe-card nx-safe-maintenance">
        <summary>
          <span className="nx-safe-icon"><Wrench size={18} /></span>
          <span><strong>Wartung und Zurücksetzen</strong>
            <small>Jede Änderung erfordert eine Bestätigung. Deine Backups bleiben erhalten.</small></span>
          <ChevronDown size={18} />
        </summary>
        <div className="nx-safe-group">
          <h4>Arbeitsbereich aufräumen</h4>
          <div className="nx-safe-actions">
            <button type="button" onClick={() => runWithConfirm("Angeheftete Suchen und zuletzt verwendete Suchbegriffe wirklich löschen?", clearSpotlight)}>
              <Command size={16} /> Spotlight-Verlauf und Pins löschen
            </button>
            <button type="button" onClick={() => runWithConfirm("Terminal-Verlauf, Makros sowie Undo/Redo wirklich zurücksetzen?", clearTerminalWorkspace)}>
              <TerminalSquare size={16} /> Terminal-Verlauf und Makros löschen
            </button>
            <button type="button" onClick={() => runWithConfirm("Dashboard-Layout wirklich auf die Standardwerte zurücksetzen?", resetDashboardLayout)}>
              <LayoutGrid size={16} /> Dashboard-Layout zurücksetzen
            </button>
          </div>
          <h4>Einstellungen zurücksetzen</h4>
          <div className="nx-safe-actions">
            <button type="button" onClick={() => runWithConfirm("Aussehen wirklich zurücksetzen?", onResetAppearanceSettings)}>
              <Palette size={16} /> Aussehen
            </button>
            <button type="button" onClick={() => runWithConfirm("Layout wirklich zurücksetzen?", onResetLayoutSettings)}>
              <LayoutGrid size={16} /> Layout
            </button>
            <button type="button" onClick={() => runWithConfirm("Animationen wirklich zurücksetzen?", onResetMotionSettings)}>
              <Waves size={16} /> Animationen
            </button>
            <button type="button" className="nx-safe-danger" onClick={() => runWithConfirm("Alle Einstellungen wirklich zurücksetzen?", onResetAllSettings)}>
              <RotateCcw size={16} /> Alle Einstellungen zurücksetzen
            </button>
          </div>
        </div>
      </details>
    </div>
  );
}
