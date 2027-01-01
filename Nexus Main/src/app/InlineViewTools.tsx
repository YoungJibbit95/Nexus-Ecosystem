import React from "react";
import { Activity, Focus, PanelRight, Minimize2 } from "lucide-react";

type InlineTools = {
  focused: boolean;
  inspecting: boolean;
  toggleFocus: () => void;
  toggleDetails: () => void;
};

export const ViewToolContext = React.createContext<InlineTools | null>(null);

/** Full and embedded headers expose the same actions, in the same order. */
export function ViewDisplayTools({ tools, inline = false, diagnostic = false }: {
  tools: InlineTools;
  inline?: boolean;
  diagnostic?: boolean;
}) {
  const focusLabel = tools.focused ? "Zurück" : "Fokus";
  const detailsLabel = diagnostic ? "Diagnose" : "Details";
  const FocusIcon = tools.focused ? Minimize2 : Focus;
  const DetailsIcon = diagnostic ? Activity : PanelRight;
  const className = inline ? "nx-inline-view-tools" : "nx-v6-header-utility-actions";
  return (
    <div role="group" aria-label="Ansichtsoptionen" className={className + " nx-view-tools"}>
      <button type="button" className="nx-v6-action" onClick={tools.toggleFocus}
        title={tools.focused ? "Fokus beenden" : "Fokus"} aria-label={focusLabel} aria-pressed={tools.focused}>
        <FocusIcon size={17} aria-hidden="true" />
        {!inline && <span>{focusLabel}</span>}
      </button>
      <button type="button" className="nx-v6-action" onClick={tools.toggleDetails}
        title={diagnostic ? "Technische Diagnose der Erinnerungsansicht" : detailsLabel}
        aria-label={detailsLabel} aria-pressed={tools.inspecting}>
        <DetailsIcon size={17} aria-hidden="true" />
        {!inline && <span>{detailsLabel}</span>}
      </button>
    </div>
  );
}

export function InlineViewTools() {
  const tools = React.useContext(ViewToolContext);
  return tools ? <ViewDisplayTools tools={tools} inline /> : null;
}
