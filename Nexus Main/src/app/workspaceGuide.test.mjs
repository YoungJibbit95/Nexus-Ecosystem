import assert from "node:assert/strict";
import test from "node:test";
import { guideIds, guideFor } from "./workspaceGuide.ts";
import { mainViewLabel } from "./mainViewLabel.ts";
import { NEXUS_TEMPLATE_PACKS } from "./nexusTemplatePacks.ts";
import { NOTES_MAGIC_DEFINITIONS } from "../../../packages/nexus-core/src/notes/magicRegistry.ts";
import { TEMPLATE_NOTES, STANDARD_MARKDOWN, MAGIC_USE_CASES } from "../views/info/examples.ts";

test("Handbook and navigation use the same names for the user-facing views", () => {
  const views = ["dashboard", "calendar", "notes", "tasks", "reminders", "files", "canvas", "flux", "code", "settings", "info"];
  assert.deepEqual(new Set(guideIds), new Set(views));
  for (const id of views) {
    const guide = guideFor(id);
    assert.equal(mainViewLabel(id, id[0].toUpperCase() + id.slice(1)), guide.label);
    assert.ok(guide.intro.trim() && guide.topics.length >= 2, id);
    assert.equal(new Set(guide.topics.map(([name]) => name)).size, guide.topics.length);
    assert.ok(guide.topics.every(([name, text]) => name.trim() && text.trim()), id);
  }
});

test("Each pack copies editable Markdown and uses only registered Magic fences", () => {
  assert.deepEqual(new Set(Object.keys(TEMPLATE_NOTES)), new Set(NEXUS_TEMPLATE_PACKS.map(pack => pack.id)));
  const ids = new Set(NOTES_MAGIC_DEFINITIONS.map(item => item.id));
  for (const id of ids) assert.ok(MAGIC_USE_CASES[id], id);
  for (const {title, detail, code} of Object.values(TEMPLATE_NOTES)) {
    assert.ok(detail && code.startsWith("# " + title + "\n\n"), title);
    assert.doesNotMatch(code, /Payload preview|Target view:|\{\{.*?\}\}/);
    assert.equal((code.match(/^```/gm) ?? []).length % 2, 0, title);
    for (const [, id] of code.matchAll(/^```(nexus-[\w-]+)/gm)) assert.ok(ids.has(id), id);
  }
  assert.equal(new Set(STANDARD_MARKDOWN.map(item => item.title)).size, STANDARD_MARKDOWN.length);
});
