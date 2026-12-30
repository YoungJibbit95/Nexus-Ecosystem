import { InlineViewTools } from "../../app/InlineViewTools";
import React, { useMemo, useRef, useState } from "react";
import { CheckCircle2, ClipboardCheck, Download, FileJson, RefreshCw, Search, Upload } from "lucide-react";
import {
  appendFeatureFlagAuditEvent,
  buildFeatureFlagEditorReport,
  createControlFeatureFlagAuditEvent,
  createDefaultControlFeatureFlagDraftState,
  createFeatureCatalogDraft,
  createReleaseRolloutPlan,
  readControlFeatureFlagDraftState,
  toggleFeatureDraft,
  updateFeatureDraft,
  validateLayoutSchemaDraft,
  writeControlFeatureFlagDraftState,
  type ControlFeatureFlagDraftState,
  type ControlFeatureFlagValidationIssue,
} from "../../app/controlFeatureFlags";
import "../ToolsWorkspace.css";

type ToastState = {
  tone: "ok" | "warn" | "error";
  message: string;
};

const safeJson = (value: unknown) => JSON.stringify(value, null, 2);

const parseJson = <T,>(value: string): T | null => {
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
};

const copyText = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.top = "-9999px";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  }
};

const downloadJson = (filename: string, payload: unknown) => {
  const blob = new Blob([safeJson(payload)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};

const issueColor = (severity: ControlFeatureFlagValidationIssue["severity"]) => {
  if (severity === "error") return "#ff453a";
  if (severity === "warning") return "#ffb340";
  return "#2bd4ff";
};

export function FeatureFlagControlPanel() {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [state, setState] = useState<ControlFeatureFlagDraftState>(() => readControlFeatureFlagDraftState());
  const [layoutText, setLayoutText] = useState(() => safeJson(readControlFeatureFlagDraftState().layoutSchema));
  const [toast, setToast] = useState<ToastState | null>(null);
  const [selectedFeatureId, setSelectedFeatureId] = useState(() => state.features[0]?.featureId || "");

  const selectedFeature = state.features.find((feature) => feature.featureId === selectedFeatureId) || state.features[0];
  const report = useMemo(() => buildFeatureFlagEditorReport(state), [state]);
  const issues = report.issues;
  const layoutIssues = useMemo(() => {
    const parsed = parseJson<ControlFeatureFlagDraftState["layoutSchema"]>(layoutText);
    return parsed ? validateLayoutSchemaDraft(parsed) : [{ severity: "error" as const, scope: "layout" as const, target: "json", message: "Das JSON im Layout ist ungültig." }];
  }, [layoutText]);

  const persist = (nextState: ControlFeatureFlagDraftState, message: string, tone: ToastState["tone"] = "ok") => {
    const saved = writeControlFeatureFlagDraftState(nextState);
    setState(saved);
    if (!saved.features.some((feature) => feature.featureId === selectedFeatureId)) {
      setSelectedFeatureId(saved.features[0]?.featureId || "");
    }
    if (nextState.layoutSchema !== state.layoutSchema) setLayoutText(safeJson(saved.layoutSchema));
    setToast({ tone, message });
  };

  const commitState = (nextState: ControlFeatureFlagDraftState) => {
    const saved = writeControlFeatureFlagDraftState(nextState);
    setState(saved);
    if (!saved.features.some((feature) => feature.featureId === selectedFeatureId)) {
      setSelectedFeatureId(saved.features[0]?.featureId || "");
    }
  };

  const validateAndSave = () => {
    const parsedLayout = parseJson<ControlFeatureFlagDraftState["layoutSchema"]>(layoutText);
    if (!parsedLayout || layoutIssues.some(issue => issue.severity === "error") || issues.some(issue => issue.severity === "error" && issue.scope !== "layout")) {
      setToast({ tone: "error", message: "Bitte behebe die Fehler in Katalog oder Layout vor dem Speichern." });
      return;
    }
    const nextState = appendFeatureFlagAuditEvent(
      {
        ...state,
        layoutSchema: parsedLayout,
        catalog: createFeatureCatalogDraft(state.features),
        rolloutPlan: createReleaseRolloutPlan(state.features),
      },
      createControlFeatureFlagAuditEvent("validate", "catalog+layout", "Draft validated and saved locally."),
    );
    persist(nextState, "Draft validiert und lokal gespeichert.");
  };

  const toggle = (featureId: string) => {
    const next = toggleFeatureDraft(state, featureId);
    persist(next, "Feature-Draft aktualisiert.");
  };

  const updateSelected = (patch: Partial<typeof selectedFeature>) => {
    if (!selectedFeature) return;
    const next = updateFeatureDraft(state, selectedFeature.featureId, patch);
    commitState(next);
  };

  const saveSelected = () => {
    if (!selectedFeature) return;
    const next = appendFeatureFlagAuditEvent(
      state,
      createControlFeatureFlagAuditEvent("save", selectedFeature.featureId, "Feature draft saved locally."),
    );
    persist(next, "Feature gespeichert.");
  };

  const exportReport = () => downloadJson(`nexus-control-feature-draft-${new Date().toISOString().slice(0, 10)}.json`, report);

  const copyReport = async () => {
    const ok = await copyText(safeJson(report));
    setToast({ tone: ok ? "ok" : "error", message: ok ? "Report kopiert." : "Kopieren fehlgeschlagen." });
  };

  const resetDraft = () => {
    const reset = appendFeatureFlagAuditEvent(
      createDefaultControlFeatureFlagDraftState(),
      createControlFeatureFlagAuditEvent("reset", "draft", "Local feature draft reset to Nexus v6 defaults."),
    );
    persist(reset, "Draft auf v6 Defaults zurueckgesetzt.", "warn");
    setSelectedFeatureId(reset.features[0]?.featureId || "");
  };

  const importDraft = async (file: File | null) => {
    if (!file) return;
    const text = await file.text();
    const parsed = parseJson<Partial<ControlFeatureFlagDraftState>>(text);
    if (!parsed) {
      setToast({ tone: "error", message: "Import JSON ist ungültig." });
      return;
    }
    const imported = appendFeatureFlagAuditEvent(
      {
        ...createDefaultControlFeatureFlagDraftState(),
        ...parsed,
        features: Array.isArray(parsed.features) ? parsed.features as any : createDefaultControlFeatureFlagDraftState().features,
      },
      createControlFeatureFlagAuditEvent("import", file.name, "Feature draft imported from JSON."),
    );
    persist(imported, "Draft importiert.");
    setSelectedFeatureId(imported.features[0]?.featureId || "");
  };

  const [filter, setFilter] = useState("");
  const [schema, setSchema] = useState(false);
  const matches = state.features.filter(feature =>
    (feature.name + " " + feature.featureId).toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase())
  );
  const problems = schema ? layoutIssues : issues;

  return (
    <section className="nx-tools-page" aria-label="Feature Flags">
      <header className="nt-row nt-heading">
        <div>
          <h1>Feature Flags</h1>
          <p>Lokaler Katalogentwurf · Nur für die Entwicklung · {state.features.length} Funktionen · {report.summary.beta} in Beta</p>
        </div>
        <div className="nt-actions">
          <button type="button" className="nt-action" aria-pressed={schema} onClick={() => setSchema(!schema)}>
            <FileJson size={16}/>{schema ? "Zur Funktion" : "Layout-Schema"}
          </button>
          <button type="button" className="nt-action" onClick={exportReport}><Download size={16}/> Exportieren</button>
        </div>
        <InlineViewTools />
      </header>
      <div className="nt-grid nt-flags">
        <section className="nt-card">
          <div className="nt-row"><h2>Katalog</h2><span className="nt-tag">{matches.length}</span></div>
          <label className="nt-search">
            <Search size={16}/>
            <input aria-label="Funktionen suchen" type="search" placeholder="Funktion suchen" value={filter} onChange={event => setFilter(event.target.value)}/>
          </label>
          <small>{report.summary.enabled} aktiv · {state.features.length - report.summary.enabled} inaktiv</small>
          <div className="nt-scroll custom-scrollbar">
            {matches.map(feature => (
              <button type="button" className="nt-item" key={feature.featureId}
                aria-pressed={!schema && selectedFeature?.featureId === feature.featureId}
                onClick={() => { setSelectedFeatureId(feature.featureId); setSchema(false); setToast(null); }}>
                <span>{feature.name}<small>{feature.featureId}</small></span>
                <small className={feature.enabled ? "nt-ok" : ""}>{feature.enabled ? "An" : "Aus"}</small>
              </button>
            ))}
            {!matches.length && <p>Keine passenden Funktionen.</p>}
          </div>
          <input ref={inputRef} type="file" accept="application/json,.json" hidden onChange={event => {
            void importDraft(event.target.files?.[0] || null);
            event.target.value = "";
          }}/>
          <button type="button" className="nt-action" onClick={() => inputRef.current?.click()}><Upload size={15}/> Importieren</button>
        </section>
        <section className="nt-card nt-dark">
          <div className="nt-scroll nt-fields custom-scrollbar">
            {schema ? (
              <label>Layout-Schema · JSON
                <textarea rows={16} value={layoutText} onChange={event => setLayoutText(event.target.value)} spellCheck={false}/>
              </label>
            ) : selectedFeature ? (
              <>
                <div className="nt-row">
                  <h2>{selectedFeature.name}</h2>
                  <button type="button" className="nt-switch" role="switch" aria-checked={selectedFeature.enabled}
                    aria-label={selectedFeature.name} onClick={() => toggle(selectedFeature.featureId)}>
                    {selectedFeature.enabled ? "Aktiv" : "Inaktiv"} <span/>
                  </button>
                </div>
                <p>{selectedFeature.description}</p>
                <div className="nt-pair">
                  <label>Rollout
                    <select value={selectedFeature.rollout} onChange={event => updateSelected({ rollout: event.target.value as typeof selectedFeature.rollout })}>
                      <option value="stable">Stabil</option><option value="beta">Beta</option><option value="disabled">Deaktiviert</option>
                    </select>
                  </label>
                  <label>Risiko
                    <select value={selectedFeature.risk} onChange={event => updateSelected({ risk: event.target.value as typeof selectedFeature.risk })}>
                      <option value="low">Niedrig</option><option value="medium">Mittel</option><option value="high">Hoch</option>
                    </select>
                  </label>
                </div>
                <label>Rollout-Anteil
                  <span className="nt-row">
                    <progress max={100} value={selectedFeature.rolloutPercent}/>
                    <input type="number" min={0} max={100} value={selectedFeature.rolloutPercent}
                      onChange={event => updateSelected({ rolloutPercent: Number(event.target.value) })}/> %
                  </span>
                </label>
                <label>Hinweis
                  <textarea rows={3} value={selectedFeature.note} onChange={event => updateSelected({ note: event.target.value })}/>
                </label>
              </>
            ) : <p>Keine Funktion ausgewählt.</p>}
            <details open={problems.length > 0}>
              <summary>{problems.length ? "Prüfhinweise (" + problems.length + ")" : "Keine Prüfhinweise"}</summary>
              {problems.map((issue, index) => (
                <p key={index}><strong style={{ color: issueColor(issue.severity) }}>{issue.severity}</strong> · {issue.target} · {issue.message}</p>
              ))}
            </details>
            <details>
              <summary>Rollout-Plan</summary>
              {state.rolloutPlan.map(stage => <p key={stage.id}><strong>{stage.label} · {stage.percent}%</strong><small>{stage.gates.join(" / ")}</small></p>)}
            </details>
          </div>
          <span role="status">{toast?.message}</span>
          <div className="nt-row">
            <button type="button" className="nt-action" onClick={resetDraft}><RefreshCw size={15}/> Entwurf zurücksetzen</button>
            {!schema && <button type="button" className="nt-action" onClick={validateAndSave} title="Katalog und Layout prüfen und lokal speichern">Validieren</button>}
            <button type="button" className="nt-action nt-primary" disabled={!schema && !selectedFeature} onClick={schema ? validateAndSave : saveSelected}>
              <CheckCircle2 size={16}/> {schema ? "Prüfen und speichern" : "Speichern"}
            </button>
          </div>
        </section>
        <section className="nt-card">
          <div className="nt-row"><h2>Verlauf</h2><span className="nt-tag">Lokal</span></div>
          <div className="nt-scroll custom-scrollbar">
            {state.auditLog.map(event => (
              <div className="nt-event" key={event.id}>
                <strong>{event.action} · {event.target}</strong>
                <small>{new Date(event.at).toLocaleString()}</small>
                <p>{event.detail}</p>
              </div>
            ))}
            {!state.auditLog.length && <p>Noch keine Änderungen protokolliert.</p>}
          </div>
          <p className="nt-note">Änderungen bleiben auf diesem Gerät und werden nicht veröffentlicht.</p>
          <button type="button" className="nt-action" onClick={copyReport}><ClipboardCheck size={15}/> Bericht kopieren</button>
        </section>
      </div>
    </section>
  );
}
