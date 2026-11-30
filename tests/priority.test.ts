import { test } from "node:test";
import assert from "node:assert/strict";
import { comparePriority, hkDay } from "../lib/planning.ts";
test("Hong Kong midnight uses the next civil date", () => {
  assert.equal(hkDay(new Date("2026-11-30T16:00:00Z")), "2026-12-01");
});
test("equal priorities sort by deadline with missing dates last, then immutable id", () => {
  const items = [
    ["d", "P2", ""],
    ["b", "P2", "2026-12-01"],
    ["a", "P2", "2026-12-01"],
    ["c", "P0", ""],
  ].map(([id, priority, due]) => ({ id, priority, due }));
  assert.deepEqual(
    items.sort(comparePriority).map((t) => t.id),
    ["c", "a", "b", "d"],
  );
});
