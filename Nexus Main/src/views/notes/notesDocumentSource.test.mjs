import assert from "node:assert/strict";
import { test } from "node:test";
import { moveDocumentBlock, noteExcerpt, readMagicFence, replaceSource } from "./notesDocumentSource.ts";

test("the sidebar excerpt retains the same text after long markup prefixes", () => {
  for (const text of ["", "## Short *heading*", "#*`".repeat(9000) + "🙂".repeat(50), "Hello".repeat(30000)]) {
    assert.equal(noteExcerpt(text), text.replace(/[#*`]/g, "").slice(0, 64));
  }
});

test("editing a duplicate Magic fence updates only the selected source range", () => {
  const first = "~~~nexus-progress\r\nNotes | 30\r\n~~~~";
  const prefix = first + "\r\n\r\n";
  const source = prefix + first + "\r\n\r\nSchluss";
  const range = { start: prefix.length, end: prefix.length + first.length };
  const fence = readMagicFence(source, range);
  assert.equal(fence.body, "Notes | 30");
  assert.equal(replaceSource(source, range, fence.withBody("Notes | 50")),
    prefix + first.replace("30", "50") + "\r\n\r\nSchluss");
});

test("pasting a delimiter into a Magic block preserves the surrounding Markdown", () => {
  const source = "```nexus-callout\ninfo | Notiz\n```\n\nSchluss";
  const range = { start: 0, end: source.indexOf("\n\n") };
  const fence = readMagicFence(source, range);
  const updated = replaceSource(source, range, fence.withBody("info | Notiz\n```"));
  assert.equal(updated, "````nexus-callout\ninfo | Notiz\n```\n````\n\nSchluss");
});

test("moving a block across adjacent paragraphs keeps those paragraphs distinct", () => {
  const block = "```nexus-list\nPlan | Offen\n```";
  const source = "Eins\n" + block + "\nZwei\n\nDrei\n";
  const origin = { start: 5, end: 5 + block.length };
  const destination = { start: source.indexOf("Drei"), end: source.length - 1 };
  assert.equal(moveDocumentBlock(source, origin, destination), "Eins\n\nZwei\n\nDrei\n\n" + block + "\n");
});
