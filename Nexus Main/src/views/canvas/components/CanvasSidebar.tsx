import React, { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, FileText, Link2, Plus, Search, Trash2, X } from "lucide-react";
import { Glass } from "../../../components/Glass";
import type { Canvas } from "../../../store/canvasStore";

export function CanvasSidebar({
  visible,
  mode,
  accent,
  rgb,
  canvases,
  activeCanvasId,
  addCanvas,
  setActiveCanvas,
  deleteCanvas,
  onClose,
}: {
  visible: boolean;
  mode: "dark" | "light";
  accent: string;
  rgb: string;
  canvases: Canvas[];
  activeCanvasId: string | null;
  addCanvas: () => void;
  setActiveCanvas: (id: string) => void;
  deleteCanvas: (id: string) => void;
  onClose: () => void;
}) {
  const [canvasQuery, setCanvasQuery] = useState("");

  const canvasStats = useMemo(() => {
    return new Map(
      canvases.map((entry) => {
        const done = entry.nodes.filter((node) => node.status === "done").length;
        const blocked = entry.nodes.filter((node) => node.status === "blocked").length;
        const critical = entry.nodes.filter((node) => node.priority === "critical").length;
        return [entry.id, { done, blocked, critical }];
      }),
    );
  }, [canvases]);

  const filteredCanvases = useMemo(() => {
    const query = canvasQuery.trim().toLowerCase();
    if (!query) return canvases;

    return canvases.filter((entry) => {
      const searchable = [
        entry.name,
        ...entry.nodes.flatMap((node) => [
          node.title,
          node.type,
          node.status,
          node.priority,
          node.owner,
          ...(node.tags || []),
        ]),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return searchable.includes(query);
    });
  }, [canvasQuery, canvases]);

  const totalNodes = canvases.reduce((sum, entry) => sum + entry.nodes.length, 0);
  const totalLinks = canvases.reduce((sum, entry) => sum + entry.connections.length, 0);

  if (!visible) return null;

  return (
    <Glass
      type="panel"
      className="nx-canvas-sidebar shrink-0"
      style={{
        height: "100%",
        display: "flex",
        flexDirection: "column",
        borderRight: `1px solid ${
          mode === "dark" ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.06)"
        }`,
        borderRadius: 0,
        ["--nx-canvas-sidebar-rgb" as any]: rgb,
        ["--nx-canvas-sidebar-accent" as any]: accent,
      }}
    >
      <div className="nx-canvas-sidebar-shell">
        <header className="nx-canvas-sidebar-header">
          <div className="nx-canvas-sidebar-title">
            <FileText size={14} />
            <span>Canvas-Bibliothek</span>
          </div>
          <button
            type="button"
            onClick={addCanvas}
            className="nx-interactive nx-bounce-target nx-canvas-sidebar-add"
            title="Neues Canvas"
            aria-label="Neues Canvas erstellen"
          >
            <Plus size={14} />
            <span>Neu</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="nx-canvas-sidebar-close"
            title="Bibliothek schließen"
            aria-label="Bibliothek schließen"
          >
            <X size={17} />
          </button>
        </header>

        <div className="nx-canvas-sidebar-overview">
          <span>
            <strong>{canvases.length}</strong>
            <small>Canvas</small>
          </span>
          <span>
            <strong>{totalNodes}</strong>
            <small>Karten</small>
          </span>
          <span>
            <strong>{totalLinks}</strong>
            <small>Links</small>
          </span>
        </div>

        <label className="nx-canvas-sidebar-search">
          <Search size={13} />
          <input
            value={canvasQuery}
            onChange={(event) => setCanvasQuery(event.target.value)}
            placeholder="Canvas suchen"
            aria-label="Canvas-Bibliothek durchsuchen"
          />
        </label>

        <div className="nx-canvas-sidebar-list">
          {filteredCanvases.length === 0 ? (
            <div className="nx-canvas-sidebar-empty">No canvases match.</div>
          ) : (
            filteredCanvases.map((entry) => {
            const active = entry.id === activeCanvasId;
            const stats = canvasStats.get(entry.id);
            return (
              <div
                key={entry.id}
                role="button"
                tabIndex={0}
                onClick={() => setActiveCanvas(entry.id)}
                onKeyDown={(event) => {
                  if (event.target !== event.currentTarget) return;
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setActiveCanvas(entry.id);
                  }
                }}
                className="nx-surface-row nx-canvas-sidebar-item"
                data-active={active ? "true" : "false"}
                title={entry.name}
                style={{
                  ["--nx-row-hover-bg" as any]: `rgba(${rgb},0.1)`,
                }}
              >
                <span className="nx-canvas-sidebar-item-main">
                  <strong>{entry.name || "Ohne Titel"}</strong>
                  <span className="nx-canvas-sidebar-status-row">
                    <span title="Erledigt">
                      <CheckCircle2 size={10} />
                      {stats?.done ?? 0}
                    </span>
                    {(stats?.blocked ?? 0) > 0 ? (
                      <span title="Blockiert" data-tone="danger">
                        <AlertTriangle size={10} />
                        {stats?.blocked}
                      </span>
                    ) : null}
                    {(stats?.critical ?? 0) > 0 ? (
                      <span title="Critical priority" data-tone="warning">
                        Kritisch {stats?.critical}
                      </span>
                    ) : null}
                    {entry.connections.length > 0 ? (
                      <span title="Links">
                        <Link2 size={10} />
                        {entry.connections.length}
                      </span>
                    ) : null}
                  </span>
                </span>
                <span className="nx-canvas-sidebar-count" title="Karten">{entry.nodes.length}</span>
                <button
                  type="button"
                  className="nx-interactive nx-bounce-target nx-canvas-sidebar-delete"
                  onClick={(event) => {
                    event.stopPropagation();
                    if (confirm(`Canvas "${entry.name}" löschen?`)) deleteCanvas(entry.id);
                  }}
                  aria-label={`${entry.name} löschen`}
                  title="Canvas löschen"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            );
          })
          )}
        </div>

      </div>
    </Glass>
  );
}
