import React from "react";
import { NexusMarkdown } from "../../../../components/NexusMarkdown";
import { useDocumentSections } from "../../../notes/useDocumentSections";

type Props = Pick<React.ComponentProps<typeof NexusMarkdown>, "content" | "components">;

export function CanvasDocument({ content, components }: Props) {
  const { sections, container, shown, showAll } = useDocumentSections(content, "card");
  if (!sections || typeof IntersectionObserver === "undefined") {
    return <NexusMarkdown className="nx-node-doc" components={components} content={content} />;
  }
  return <div ref={container}>
    {sections.map(({ start, end, height }, index) => shown.has(index) || showAll
      ? <NexusMarkdown key={start} className="nx-node-doc" components={components}
          style={sections[index - 1]?.continuesCallouts ? calloutGap : undefined}
          content={content.slice(start, end)} />
      : <div key={start} data-notes-section={index} aria-hidden="true" style={{ height }} />)}
  </div>;
}

// Each section trims its first/last block margin. Retain the normal collapsed gap.
const calloutGap = { paddingTop: 12 };
