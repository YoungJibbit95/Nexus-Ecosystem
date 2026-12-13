import assert from "node:assert/strict";
import { test } from "node:test";
import { noteSections } from "./notesDocumentSections.ts";

test("card previews can start smaller without changing note offsets or splitting a fence", () => {
  const first = "# Card\n" + "a".repeat(950) + "\n\n```txt\n\n# inside\n```\n\n";
  const source = first + "# Next\n" + "b".repeat(33000);
  const sections = noteSections(source, 900);
  assert.equal(sections.length, 2);
  assert.equal(sections[1].start, first.length);
  assert.equal(sections.map(s => source.slice(s.start, s.end)).join(""), source);
  assert.equal(noteSections(source), null);
});

test("lazy preview keeps the exact UTF-16 offsets of headings after multiline fences", () => {
  for (const nl of ["\n", "\r\n"]) {
    const join = lines => lines.join(nl);
    const start = join(["# 👋", "", "abc".repeat(2000), "", "~~~~nexus-details", "", "## Fake", "~~~~~", "", ""]);
    const heading = "## Actual 👋";
    const source = start + join([heading, "x".repeat(27000), "", "### Last", ""]);
    const parts = noteSections(source);
    assert.equal(parts.length, 3);
    assert.equal(parts.map(part => source.slice(part.start, part.end)).join(""), source);
    assert.equal(parts[1].start, start.length);
    assert.deepEqual(parts[0].nextHeading, { start: start.length, end: start.length + heading.length });
    assert.equal(source.slice(parts[2].start), "### Last" + nl);
    assert.ok(parts.every(part => part.height > 0));
  }
});

test("small notes and ambiguous Markdown stay with the full document parser", () => {
  const large = "foo".repeat(13000) + "\n\n## Heading";
  assert.equal(noteSections("# Short"), null);
  assert.equal(noteSections("a".repeat(40000)), null);
  for (const prefix of ["[url]: https://example.test", "[^foot]", "<pre>", "  ~~~", "~~~~", "> ~~~"]) {
    assert.equal(noteSections(prefix + "\n" + large), null);
  }
});

test("a closing fence has to match its opener and cannot split a code sample", () => {
  const middle = ["````example", "z".repeat(33000), "```", "~~~", "", "# Fake", "````", "", ""].join("\n");
  const parts = noteSections(middle + "# Actual\n");
  assert.equal(parts.length, 2);
  assert.equal(parts[1].start, middle.length);
});
