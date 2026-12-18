import { describe, expect, it } from "vitest";
import { createStaleCanvasOperandEditWitness, type StaleCanvasOperandEdit } from "./staleCanvasOperandEditWitness";

const prefix = "line Probe = segment(start: ";
const original = "Visible#start";
const suffix = ", end: (120, 0))\npoint Base = coordinate(x: 0, y: 0)\n";
const sourceFor = (operand: string) => prefix + operand + suffix;
const from = prefix.length;

const witness = () => createStaleCanvasOperandEditWitness({
  version: 6, rawSource: sourceFor(original), from, to: from + original.length
})!;
const edit = (version: number, before: string, after: string): StaleCanvasOperandEdit => ({
  version, source: sourceFor(after), isHistoryReplay: false,
  changes: [{ rangeOffset: from, rangeLength: before.length, text: after }]
});

describe("Host-local stale Canvas operand edit witness", () => {
  it("replays deletion, insertion and a partial range edit; retires snapshots when the slot advances", () => {
    const slot = witness();
    expect(slot.snapshot(6, sourceFor(original))).toBeNull();
    expect(slot.observe(edit(7, original, ""))).toBe(true);
    const deleted = slot.snapshot(7, sourceFor(""))!;
    expect(deleted).toMatchObject({ from, to: from, initialVersion: 6, version: 7, changes: 1 });
    expect(slot.observe(edit(8, "", "MissingX"))).toBe(true);
    expect(deleted.isCurrent()).toBe(false);
    expect(slot.observe({
      ...edit(9, "MissingX", "Missing"),
      changes: [{ rangeOffset: from + 7, rangeLength: 1, text: "" }]
    })).toBe(true);
    expect(slot.snapshot(9, sourceFor("Missing"))).toMatchObject({ from, to: from + 7, changes: 3 });
    expect(slot.snapshot(9, sourceFor("Different"))).toBeNull();
    const final = slot.snapshot(9, sourceFor("Missing"))!;
    slot.retire();
    expect(final.isCurrent()).toBe(false);
    expect(slot.snapshot(9, sourceFor("Missing"))).toBeNull();
  });

  it.each<[string, (change: StaleCanvasOperandEdit) => StaleCanvasOperandEdit]>([
    ["noncontiguous version", change => ({ ...change, version: 8 })],
    ["Undo/Redo", change => ({ ...change, isHistoryReplay: true })],
    ["missing range", change => ({ ...change, changes: [] })],
    ["multiple ranges", change => ({ ...change, changes: [...change.changes, ...change.changes] })],
    ["out-of-slot change", change => ({
      ...change, changes: [{ rangeOffset: from - 1, rangeLength: 1, text: "M" }]
    })],
    ["bad UTF-16 offset", change => ({
      ...change, changes: [{ ...change.changes[0], rangeOffset: from + .5 }]
    })],
    ["shape and live text disagree", change => ({ ...change, source: sourceFor("Different") })],
    ["trailing newline", change => ({
      ...change, source: sourceFor("Missing\n"), changes: [{ ...change.changes[0], text: "Missing\n" }]
    })],
    ["out-of-slot grammar", change => ({
      ...change, source: sourceFor("Missing, end: (2, 2)"), changes: [{ ...change.changes[0], text: "Missing, end: (2, 2)" }]
    })],
    ["operand budget exceeded", change => ({
      ...change, source: sourceFor("M".repeat(513)), changes: [{ ...change.changes[0], text: "M".repeat(513) }]
    })]
  ])("permanently refuses %s", (_reason, breakObservation) => {
    const slot = witness();
    expect(slot.observe(breakObservation(edit(7, original, "Missing")))).toBe(false);
    expect(slot.observe(edit(7, original, "Missing"))).toBe(false);
    expect(slot.snapshot(7, sourceFor("Missing"))).toBeNull();
  });

  it("allows the exact maximum until the first further edit", () => {
    const slot = witness();
    let previous = original;
    for (let n = 1; n <= 32; n += 1) {
      const next = n % 2 === 1 ? "M".repeat(512) : "Missing";
      expect(slot.observe(edit(6 + n, previous, next))).toBe(true);
      previous = next;
    }
    const full = slot.snapshot(38, sourceFor(previous))!;
    expect(full.changes).toBe(32);
    expect(slot.observe(edit(39, previous, ""))).toBe(false);
    expect(full.isCurrent()).toBe(false);
  });
});
