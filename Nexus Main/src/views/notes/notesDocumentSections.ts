import type { SourceRange } from "./notesDocumentSource";

export type NoteSection = SourceRange & { height: number; nextHeading?: SourceRange; continuesCallouts?: boolean };

// Split at top-level headings or between complete read-only callouts. References,
// raw HTML and ambiguous nested fences need a single Markdown parser context.
export function noteSections(source: string, firstTarget = 5_000, card = false): NoteSection[] | null {
  if (source.length < 32_000 || /\]:|\[\^|^ {0,3}<|\r(?!\n)/m.test(source)) return null;
  const sections: NoteSection[] = [];
  let start = 0;
  let height = 0;
  let blank = false;
  let fence = "";
  let callout = false;
  let at = 0;
  while (at < source.length) {
    const newline = source.indexOf("\n", at);
    const until = newline === -1 ? source.length : newline;
    const end = source.charCodeAt(until - 1) === 13 ? until - 1 : until;
    const line = source.slice(at, end);
    if (fence) {
      if (line.startsWith(fence) && /^(`+|~+)[ \t]*$/.test(line)) fence = "";
      height += 16;
    } else {
      // Only a read-only card may page between standalone callouts. Editable
      // documents need both neighbours of a movable block in the same parser.
      const nextCallout = card && /^(?:`{3,}|~{3,})nexus-callout[ \t]*$/.test(line);
      const target = !start || sections[sections.length - 1]?.continuesCallouts ? firstTarget : 5_000;
      if (blank && start === 0 && at >= firstTarget && callout && nextCallout) {
        sections.push({ start, end: at, height, continuesCallouts: true });
        start = at;
        height = 0;
      } else if (blank && at - start >= target && /^#{1,6}(?:[ \t]|$)/.test(line)) {
        sections.push({ start, end: at, height, nextHeading: { start: at, end } });
        start = at;
        height = 0;
      }
      const marker = /^(`{3,}|~{3,})/.exec(line)?.[0];
      if (card && line.trim()) callout = nextCallout;
      if (marker) {
        if (marker[0] === "`" && line.slice(marker.length).includes("`")) return null;
        fence = marker;
        height += 100;
      } else {
        if (/`{3,}|~{3,}/.test(line)) return null;
        height += line ? 24 * Math.ceil(line.length / 88) : 10;
      }
    }
    blank = !line.trim();
    at = until + 1;
  }
  if (fence || !sections.length) return null;
  sections.push({ start, end: source.length, height });
  return sections;
}
