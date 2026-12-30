import React from "react";
import { Focus, PanelRight, Minimize2 } from "lucide-react";

type InlineTools = {
  focused: boolean;
  inspecting: boolean;
  toggleFocus: () => void;
  toggleDetails: () => void;
};

export const ViewToolContext = React.createContext<InlineTools | null>(null);

/** Views with a full toolbar keep the workspace controls in that same row. */
export function InlineViewTools() {
  const tools = React.useContext(ViewToolContext);
  if (!tools) return null;
  const label = tools.focused ? "Zurück" : "Fokus";
  return (
    <div className="nx-inline-view-tools">
      <button type="button" onClick={tools.toggleFocus} title={label}
        aria-label={label} aria-pressed={tools.focused}>
        {tools.focused ? <Minimize2 size={17} /> : <Focus size={17} />}
      </button>
      <button type="button" onClick={tools.toggleDetails} title="Details"
        aria-label="Details" aria-pressed={tools.inspecting}>
        <PanelRight size={17} />
      </button>
    </div>
  );
}
