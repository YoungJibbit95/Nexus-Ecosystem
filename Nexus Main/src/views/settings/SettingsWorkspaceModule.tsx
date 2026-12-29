import { cloudWorkspace, openMainCloud } from "../../app/cloudProfile";
import React from "react";
import {
  Command,
  Download,
  LayoutGrid,
  RotateCcw,
  Sparkles,
  TerminalSquare,
  Upload,
} from "lucide-react";
import { ModuleCard, Row } from "./SettingsPrimitives";
import { SettingsBackupRestorePanel } from "./SettingsBackupRestorePanel";
import { SettingsAssistantPlanningPanel } from "./SettingsAssistantPlanningPanel";

const actionButtonStyle = (accent?: string): React.CSSProperties => ({
  borderRadius: 11,
  border: accent ? `1px solid ${accent}55` : "1px solid rgba(255,255,255,0.12)",
  background: accent ? `${accent}18` : "rgba(255,255,255,0.04)",
  color: accent || "inherit",
  padding: "10px 11px",
  cursor: "pointer",
  fontSize: 12,
  fontWeight: 700,
  display: "flex",
  alignItems: "center",
  gap: 7,
});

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

  return (
    <>
      {(cloudWorkspace || openMainCloud) && <ModuleCard title="Nexus Cloud & ChatGPT"
        desc={cloudWorkspace ? "Verwalte Geräte, prüfe Vorschläge und ändere Freigaben." :
          "Öffnet einen eigenen Cloud-Workspace in Nexus Main. Deine lokalen Notizen bleiben auf diesem PC."}>
        <button type="button" style={actionButtonStyle("#61dfcb")} onClick={() => {
          if (cloudWorkspace) window.dispatchEvent(new Event('nexus-cloud-settings'))
          else void openMainCloud?.().then(opened => { if (!opened) toast("Das Cloud-Fenster öffnet sich bereits.") })
            .catch(() => toast("Cloud-Workspace konnte nicht geöffnet werden."))
        }}>{cloudWorkspace ? "ChatGPT und Geräte verwalten" : "Cloud-Workspace öffnen"}</button>
      </ModuleCard>}
      <ModuleCard
        title="Einstiegshilfe"
        desc="Oeffnet den Guide erneut, ohne Daten zu veraendern."
      >
        <div
          style={{
            marginBottom: 8,
            fontSize: 11,
            opacity: 0.7,
            lineHeight: 1.45,
          }}
        >
          Sicher: Oeffnet nur den Guide, kein Reset.
        </div>
        <button
          onClick={() => onOpenWalkthrough?.()}
          style={{
            borderRadius: 11,
            border: "1px solid rgba(255,255,255,0.12)",
            background: "rgba(255,255,255,0.04)",
            padding: "10px 11px",
            cursor: "pointer",
            color: "inherit",
            fontSize: 12,
            fontWeight: 700,
            display: "flex",
            alignItems: "center",
            gap: 7,
          }}
        >
          <Sparkles size={13} /> Guide erneut öffnen
        </button>
      </ModuleCard>

      <SettingsAssistantPlanningPanel />
      <SettingsBackupRestorePanel toast={toast} />

      <ModuleCard
        title="Einstellungen sichern"
        desc="Design, Layout und Leistungsoptionen als Datei sichern oder wieder laden."
      >
        <Row>
          <button onClick={onExportSettings} style={actionButtonStyle()}>
            <Download size={13} /> Settings exportieren
          </button>
          <label style={actionButtonStyle()}>
            <Upload size={13} /> Settings importieren
            <input
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) onImportSettings(file);
                event.currentTarget.value = "";
              }}
            />
          </label>
        </Row>
      </ModuleCard>

      <ModuleCard
        title="Einstellungen zurücksetzen"
        desc="Gezielte Resets, ohne Workspace-Daten oder Backups anzufassen."
      >
        <div style={{ display: "grid", gap: 8 }}>
          <button onClick={() => runWithConfirm("Appearance wirklich zurücksetzen?", onResetAppearanceSettings)} style={actionButtonStyle()}>
            <RotateCcw size={13} /> Appearance zurücksetzen
          </button>
          <button onClick={() => runWithConfirm("Layout wirklich zurücksetzen?", onResetLayoutSettings)} style={actionButtonStyle()}>
            <LayoutGrid size={13} /> Layout zurücksetzen
          </button>
          <button onClick={() => runWithConfirm("Motion wirklich zurücksetzen?", onResetMotionSettings)} style={actionButtonStyle()}>
            <RotateCcw size={13} /> Motion zurücksetzen
          </button>
          <button onClick={() => runWithConfirm("Alle Settings wirklich zurücksetzen?", onResetAllSettings)} style={actionButtonStyle("#ff453a")}>
            <RotateCcw size={13} /> Alle Settings zurücksetzen
          </button>
        </div>
      </ModuleCard>
      <ModuleCard
        title="Support"
        desc="Suchverlauf und Schnellzugriffe pruefen oder bereinigen."
      >
        <div
          style={{
            marginBottom: 8,
            fontSize: 11,
            opacity: 0.7,
            lineHeight: 1.45,
          }}
        >
          Betrifft nur Spotlight-Pins und zuletzt genutzte Suchbegriffe.
        </div>
        <Row>
          <button
            onClick={() => {
              window.dispatchEvent(
                new CustomEvent("nx-open-spotlight", {
                  detail: { query: "" },
                }),
              );
            }}
            style={{
              borderRadius: 11,
              border: "1px solid rgba(255,255,255,0.12)",
              background: "rgba(255,255,255,0.04)",
              padding: "10px 11px",
              cursor: "pointer",
              color: "inherit",
              fontSize: 12,
              fontWeight: 700,
              display: "flex",
              alignItems: "center",
              gap: 7,
            }}
          >
            <Command size={13} /> Spotlight öffnen
          </button>
          <button
            onClick={() =>
              runWithConfirm(
                "Spotlight-Pins und Recents wirklich löschen?",
                clearSpotlight,
              )
            }
            style={{
              borderRadius: 11,
              border: "1px solid rgba(255,255,255,0.12)",
              background: "rgba(255,255,255,0.04)",
              padding: "10px 11px",
              cursor: "pointer",
              color: "inherit",
              fontSize: 12,
              fontWeight: 700,
              display: "flex",
              alignItems: "center",
              gap: 7,
            }}
          >
            <RotateCcw size={13} /> Spotlight Cache löschen
          </button>
        </Row>
      </ModuleCard>

      <ModuleCard
        title="Maintenance"
        desc="Aktionen mit klarer Auswirkung auf gespeicherte Arbeitszustaende."
      >
        <div
          style={{
            marginBottom: 8,
            borderRadius: 10,
            border: "1px solid rgba(255,159,10,0.34)",
            background: "rgba(255,159,10,0.08)",
            padding: "8px 10px",
            fontSize: 11,
            lineHeight: 1.45,
          }}
        >
          Achtung: Diese Aktionen setzen gespeicherte Arbeitszustände zurück.
        </div>
        <div style={{ display: "grid", gap: 8 }}>
          <button
            onClick={() =>
              runWithConfirm(
                "Terminal-Verlauf, Makros sowie Undo/Redo wirklich zurücksetzen?",
                clearTerminalWorkspace,
              )
            }
            style={{
              borderRadius: 11,
              border: "1px solid rgba(255,255,255,0.12)",
              background: "rgba(255,255,255,0.04)",
              padding: "10px 11px",
              cursor: "pointer",
              color: "inherit",
              fontSize: 12,
              fontWeight: 700,
              display: "flex",
              alignItems: "center",
              gap: 7,
            }}
          >
            <TerminalSquare size={13} /> Terminal Verlauf & Makros zurücksetzen
          </button>
          <button
            onClick={() =>
              runWithConfirm(
                "Dashboard-Layout wirklich auf Default zurücksetzen?",
                resetDashboardLayout,
              )
            }
            style={{
              borderRadius: 11,
              border: "1px solid rgba(255,255,255,0.12)",
              background: "rgba(255,255,255,0.04)",
              padding: "10px 11px",
              cursor: "pointer",
              color: "inherit",
              fontSize: 12,
              fontWeight: 700,
              display: "flex",
              alignItems: "center",
              gap: 7,
            }}
          >
            <LayoutGrid size={13} /> Dashboard Layout zurücksetzen
          </button>
        </div>
      </ModuleCard>
    </>
  );
}
