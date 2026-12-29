import React from "react";
import { NexusMarkdown } from "../../components/NexusMarkdown";
import { NexusCodeBlock, NexusInlineCode } from "../notes/NotesMagicRenderers";
import { useTheme } from "../../store/themeStore";

// Only authored, bundled examples. Previews never receive actions that
// create or modify linked workspace entities.
export default function ExamplePreview({ content }: {content:string}) {
  const accent = useTheme(state => state.accent);
  return <NexusMarkdown content={content} components={{
    code({className = "", children}: {className?:string;children?:React.ReactNode}) {
      return className ? <NexusCodeBlock className={className} accent={accent} planning={{readOnlyChecklist:true}}>{children}</NexusCodeBlock>
        : <NexusInlineCode accent={accent}>{children}</NexusInlineCode>;
    },
  }} />;
}
