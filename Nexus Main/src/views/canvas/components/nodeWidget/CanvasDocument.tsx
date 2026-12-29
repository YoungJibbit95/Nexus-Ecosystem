import React from "react";
import { NexusMarkdown } from "../../../../components/NexusMarkdown";
import { useDocumentSections } from "../../../notes/useDocumentSections";
import { cardRuns } from "../../../notes/notesDocumentSections";

type Props = Pick<React.ComponentProps<typeof NexusMarkdown>, "content" | "components">;

export function CanvasDocument({ content, components }: Props) {
  const { sections, container, shown, showAll } = useDocumentSections(content, "card");
  if (!sections || typeof IntersectionObserver === "undefined") {
    return <NexusMarkdown className="nx-node-doc" components={components} content={content} />;
  }
  return <div ref={container}>
    {cardRuns(sections, shown, showAll).map(run => {
      const { index } = run;
      const { start, end } = sections[index];
      if (run.kind === "gap") {
        return <div key={start} data-notes-section={index} data-section-until={run.until}
          data-section-height={run.height} aria-hidden="true" style={{ height: run.height }} />;
      }
      return <NexusMarkdown key={start} className="nx-node-doc" components={components}
        style={sections[index - 1]?.continuesCallouts ? calloutGap : undefined}
        content={content.slice(start, end)} />;
    })}
  </div>;
}

// Each section trims its first/last block margin. Retain the normal collapsed gap.
const calloutGap = { paddingTop: 12 };
