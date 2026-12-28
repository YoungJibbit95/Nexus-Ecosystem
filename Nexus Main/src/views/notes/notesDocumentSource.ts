export type SourceRange = { start: number; end: number };

// Keep the sidebar's existing 64 UTF-16 units without cleaning an entire note.
export function noteExcerpt(content: string) {
  let text = "";
  for (let i = 0; i < content.length && text.length < 64; i++) {
    const char = content[i];
    if (char !== "#" && char !== "*" && char !== "`") text += char;
  }
  return text;
}

type PositionedNode = {
  position?: { start: { offset?: number }; end: { offset?: number } };
};

export function sourceRange(node?: PositionedNode): SourceRange | undefined {
  const start = node?.position?.start.offset;
  const end = node?.position?.end.offset;
  return start !== undefined && end !== undefined ? { start, end } : undefined;
}

export function replaceSource(source: string, range: SourceRange, value: string) {
  return source.slice(0, range.start) + value + source.slice(range.end);
}

export function moveDocumentBlock(source: string, origin: SourceRange, destination: SourceRange) {
  const towardEnd = origin.start < destination.start;
  const [first, second] = towardEnd
    ? [origin, destination]
    : [destination, origin];
  if (first.end > second.start || origin.start === destination.start) return source;
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const before = source.slice(0, first.start);
  const after = source.slice(second.end);
  const blankLine = /\n[\t ]*\r?\n/;
  const beforeGap = before.slice(before.trimEnd().length);
  const afterGap = after.slice(0, after.length - after.trimStart().length);
  const block = source.slice(origin.start, origin.end);
  const between = towardEnd
    ? source.slice(origin.end, destination.end).replace(/^(?:[\t ]*\r?\n)+/, "")
    : source.slice(destination.start, origin.start).replace(/(?:\r?\n[\t ]*)+$/, "");
  const separator = newline + newline;
  return before
    + (before.trim() && !blankLine.test(beforeGap) ? newline : "")
    + (towardEnd ? between + separator + block : block + separator + between)
    + (after.trim() && !blankLine.test(afterGap) ? newline : "")
    + after;
}

export function readMagicFence(source: string, range: SourceRange) {
  const block = source.slice(range.start, range.end);
  const open = /^(`{3,}|~{3,})[^\r\n]*(\r?\n|$)/.exec(block);
  if (!open) return;
  const marker = open[1];
  const newline = open[2] || (source.includes("\r\n") ? "\r\n" : "\n");
  const closing = new RegExp(`(?:^|\\n)([ \\t>]*)(${marker[0]}{${marker.length},})[ \\t]*$`).exec(block);
  const closingStart = closing && closing.index >= open[0].length - 1
    ? closing.index + 1
    : block.length;
  const rawBody = block.slice(open[0].length, closingStart).replace(/\r?\n$/, "");
  const lineStart = source.lastIndexOf("\n", range.start - 1) + 1;
  const indent = source.slice(lineStart, range.start);
  const continuation = indent.replace(/[^\s>]/g, " ");
  const lines = rawBody.split(/\r?\n/);
  const body = lines.map(line => line.startsWith(continuation) ? line.slice(continuation.length) : line).join("\n");
  return {
    body,
    withBody(value: string) {
      if (value === body) return block;
      const newLines = value.split(/\r?\n/);
      const markerPattern = new RegExp(`^ {0,3}(${marker[0]}{3,})[ \\t]*$`);
      const requiredLength = newLines.reduce((length, line) => {
        const run = markerPattern.exec(line)?.[1];
        return run ? Math.max(length, run.length + 1) : length;
      }, marker.length);
      const delimiter = marker[0].repeat(requiredLength);
      const opening = delimiter + open[0].slice(marker.length) + (open[2] ? "" : newline);
      const closingLine = closing
        ? block.slice(closingStart).replace(closing[2], closing[2].length >= requiredLength ? closing[2] : delimiter)
        : continuation + delimiter;
      const text = value ? newLines.map(line => continuation + line).join(newline) + newline : "";
      return opening + text + closingLine;
    },
  };
}
