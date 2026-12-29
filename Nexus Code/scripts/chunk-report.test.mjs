import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import test from "node:test";
import config from "../vite.config.js";

const plugin = config({ command: "build" }).plugins.find(
  (candidate) => candidate.name === "nexus-code-chunk-report",
);

function render(reverse) {
  const chunks = ["c", "a", "b"].map((name) => ({
    type: "chunk",
    name,
    fileName: name + ".js",
    facadeModuleId: fileURLToPath(new URL("../src/" + name + ".js", import.meta.url)),
    code: "export default 1;",
  }));
  const assets = ["z", "x"].map((name) => ({
    type: "asset", fileName: name + ".css", source: "body{}",
  }));
  const entries = [...chunks, ...assets].map((entry) => [entry.fileName, entry]);
  const output = [];
  plugin.generateBundle.call(
    { emitFile: (value) => output.push(value), info() {}, warn() {} },
    {},
    Object.fromEntries(reverse ? entries.reverse() : entries),
  );
  assert.equal(output.length, 1);
  assert.equal(output[0].fileName, "chunk-report.json");
  return output[0].source;
}

test("chunk report is stable across clocks, build roots and equal-size output order", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1000 });
  const first = render(false);
  t.mock.timers.tick(60_000);
  assert.equal(render(true), first);
  const report = JSON.parse(first);
  assert.equal(Object.hasOwn(report, "generatedAt"), false);
  assert.deepEqual(report.chunks.map((c) => c.facadeModuleId), ["src/a.js", "src/b.js", "src/c.js"]);
  assert.deepEqual(report.topAssets.map((a) => a.fileName), ["x.css", "z.css"]);
  assert.equal(report.chunkCount, 3);
  assert.equal(report.assetCount, 2);
});
