import React from "react";
import type { CanvasNode } from "../../../../store/canvasStore";

export function NodeRisk({ node }: { node: CanvasNode }) {
  const probability = Math.max(0, Math.min(100, node.progress ?? 45));
  const impact = Math.max(1, Math.min(10, node.effort ?? 7));
  const score = Math.round(probability * impact / 10);
  return <div className="nx-node-risk">
    <strong style={{ "--score": score + "%" } as React.CSSProperties}>{score}<small>/100</small></strong>
    <div><b>Risiko</b><br />{probability}% Eintritt<br />Auswirkung {impact} / 10</div>
  </div>;
}
