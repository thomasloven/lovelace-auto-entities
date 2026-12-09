import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../src/usage.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
});
const usage = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

test("counts manual usage events only by default", () => {
  const counts = usage.countUsage([
    { entity_id: "switch.a", context_user_id: "user" },
    { entity_id: "switch.a" },
    { entity_id: "switch.b", context_user_id: "user" },
  ], ["switch.a", "switch.b"]);
  assert.equal(counts.get("switch.a"), 1);
  assert.equal(counts.get("switch.b"), 1);
});

test("sorts by usage and uses name for stable ties; unused remain last", () => {
  const values = ["switch.zero", "switch.b", "switch.a"];
  const counts = new Map([["switch.b", 2], ["switch.a", 2]]);
  assert.deepEqual(
    usage.sortByUsage(values, counts, (value) => value, (value) => value.split(".")[1]),
    ["switch.a", "switch.b", "switch.zero"]
  );
});

test("empty history leaves entities in deterministic name order", () => {
  const values = ["switch.z", "switch.a"];
  assert.deepEqual(
    usage.sortByUsage(values, new Map(), (value) => value, (value) => value.split(".")[1]),
    ["switch.a", "switch.z"]
  );
});

test("logbook errors are converted to a cached fallback", async () => {
  const hass = { callWS: async () => { throw new Error("unavailable"); } };
  const ids = ["switch.test_error_path"];
  assert.equal(await usage.getUsageEvents(hass, ids), null);
  assert.equal(await usage.getUsageEvents({ callWS: () => { throw new Error("should use cache"); } }, ids), null);
});
