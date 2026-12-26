import { describe, expect, it } from "vitest";
import {
  cancelReferencePickSession,
  confirmReferencePickSession,
  confirmedReferencePickResult,
  moveReferencePickDraft,
  referencePickDraftKey,
  removeReferencePickDraft,
  selectReferencePickDraft,
  selectReferencePickNumericGeometry,
  selectReferencePickNumericProperty,
  setReferencePickHover,
  startReferencePickSession,
  type ReferencePickHover
} from "./referencePickSession";

const hover = (
  candidateElementId: string,
  base: string,
  pointKey?: string,
  numericSubgeometry?: ReferencePickHover["numericSubgeometry"]
): ReferencePickHover => ({
  candidateElementId,
  reference: { base, ...(pointKey ? { pointKey } : {}) },
  ...(numericSubgeometry ? { numericSubgeometry } : {})
});

describe("referencePickSession", () => {
  it("requires exactly two ordered endpoints for an edge target and preserves cancellation", () => {
    let session = startReferencePickSession({ expectedGeometryInterface: "point", role: "endpoint", multiplicity: "multiple", selectionCount: { min: 2, max: 2 } });
    expect(confirmReferencePickSession(session).status).toBe("active");
    session = selectReferencePickDraft(session, hover("a", "A", "end"));
    expect(confirmReferencePickSession(session).status).toBe("active");
    session = selectReferencePickDraft(session, hover("b", "B", "start"));
    const reordered = moveReferencePickDraft(session, referencePickDraftKey({ base: "B", pointKey: "start" }), 0);
    expect(confirmedReferencePickResult(confirmReferencePickSession(reordered))).toEqual([
      { base: "B", pointKey: "start" }, { base: "A", pointKey: "end" }
    ]);
    session = selectReferencePickDraft(session, hover("c", "C", "end"));
    expect(confirmReferencePickSession(session).status).toBe("active");
    expect(confirmedReferencePickResult(cancelReferencePickSession(session))).toBeNull();
  });
  it("#3005 edits existing duplicate rows by occurrence, never by a clicked geometry key",()=>{
    const initial=startReferencePickSession({
      expectedGeometryInterface:"point",role:"geometry",multiplicity:"multiple",preserveSeedOccurrences:true,
      seedReferences:[{base:"P"},{base:"Q"},{base:"P"}],seedSpellings:["P","Q","::P"]
    });
    expect(initial.draftReferences).toEqual([{base:"P"},{base:"Q"},{base:"P"}]);
    expect(initial.occurrenceDraft.rows.map(row=>row.authoredText)).toEqual(["P","Q","::P"]);
    const clicked=selectReferencePickDraft(initial,hover("p","P"));
    expect(clicked.draftReferences).toEqual(initial.draftReferences);
    expect(removeReferencePickDraft(clicked,referencePickDraftKey({base:"P"}))).toBe(clicked);
    const first=removeReferencePickDraft(clicked,"seed:0");
    const last=removeReferencePickDraft(clicked,"seed:2");
    expect(first.draftReferences).toEqual([{base:"Q"},{base:"P"}]);
    expect(last.draftReferences).toEqual([{base:"P"},{base:"Q"}]);
    expect(moveReferencePickDraft(clicked,"seed:2",0).occurrenceDraft.rows.map(row=>row.sourceOrdinal)).toEqual([2,0,1]);
    expect(confirmedReferencePickResult(confirmReferencePickSession(first))).toEqual(first.draftReferences);
    expect(confirmedReferencePickResult(cancelReferencePickSession(initial))).toBeNull();
  });

  it("tracks hover without changing the draft", () => {
    const initial = startReferencePickSession({
      expectedGeometryInterface: "point",
      role: "geometry",
      multiplicity: "single"
    });
    const next = setReferencePickHover(initial, hover("a", "A"));

    expect(next.hover).toEqual(hover("a", "A"));
    expect(next.draftReferences).toEqual([]);
    expect(initial.hover).toBeNull();
  });

  it("requires numeric property selection before a single-value draft can confirm", () => {
    const initial = startReferencePickSession({
      expectedGeometryInterface: "path",
      role: "numericPropertyBase",
      multiplicity: "single",
      numericProperty: { kind: "propertySelectionRequired" }
    });
    expect(confirmReferencePickSession(initial)).toBe(initial);

    const first = selectReferencePickNumericGeometry(initial, hover("line-a", "LineA"), ["length", "startAngleDeg"]);
    expect(first.draftReferences).toEqual([]);
    expect(first.numericProperty?.stage).toBe("propertySelection");
    expect(confirmReferencePickSession(first)).toBe(first);

    const drafted = selectReferencePickNumericProperty(first, "length");
    expect(drafted.numericProperty?.draft).toEqual({
      candidateElementId: "line-a",
      reference: { base: "LineA" },
      property: "length"
    });
    expect(confirmReferencePickSession(drafted).status).toBe("confirmed");
    expect(confirmedReferencePickResult(drafted)).toBeNull();
    expect(confirmedReferencePickResult(confirmReferencePickSession(drafted))).toBeNull();
  });

  it("always requires numeric property selection after geometry selection", () => {
    const initial = startReferencePickSession({
      expectedGeometryInterface: "path",
      role: "numericPropertyBase",
      multiplicity: "single",
      numericProperty: { kind: "propertySelectionRequired" }
    });
    const selected = selectReferencePickNumericGeometry(initial, hover("line-b", "LineB"), ["length"]);
    expect(selected.numericProperty?.stage).toBe("propertySelection");
    expect(selected.numericProperty?.draft).toBeNull();
  });

  it("distinguishes numeric subgeometry hovers that share one canonical reference", () => {
    const initial = startReferencePickSession({
      expectedGeometryInterface: "path",
      role: "numericPropertyBase",
      multiplicity: "single",
      numericProperty: { kind: "propertySelectionRequired" }
    });
    const start = hover("line", "Line", undefined, {
      kind: "point",
      anchor: { mode: "derived", elementId: "line", pointKey: "start" }
    });
    const end = hover("line", "Line", undefined, {
      kind: "point",
      anchor: { mode: "derived", elementId: "line", pointKey: "end" }
    });
    expect(start).not.toEqual(end);
    expect(setReferencePickHover(initial, start).hover).toEqual(start);
    expect(setReferencePickHover(setReferencePickHover(initial, start), end).hover).toEqual(end);
  });

  it("seeds, adds, removes, and deduplicates a multiple-value draft by authored reference", () => {
    const initial = startReferencePickSession({
      expectedGeometryInterface: "path",
      role: "geometry",
      multiplicity: "multiple",
      seedReferences: [{ base: "A" }, { base: "A" }, { base: "Curve", pointKey: "start" }]
    });
    const added = selectReferencePickDraft(initial, hover("runtime-b", "B"));
    const removed = selectReferencePickDraft(added, hover("another-runtime-a", "A"));

    expect(initial.draftReferences).toEqual([
      { base: "A" },
      { base: "Curve", pointKey: "start" }
    ]);
    expect(added.draftReferences).toEqual([
      { base: "A" },
      { base: "Curve", pointKey: "start" },
      { base: "B" }
    ]);
    expect(removed.draftReferences).toEqual([
      { base: "Curve", pointKey: "start" },
      { base: "B" }
    ]);
    expect(referencePickDraftKey({ base: "A" })).toBe(referencePickDraftKey({ base: "A" }));
  });

  it("keeps generated occurrences distinct in a multiple-value draft", () => {
    const initial = startReferencePickSession({
      expectedGeometryInterface: "point",
      role: "geometry",
      multiplicity: "multiple",
      seedReferences: [
        { base: "Mark", occurrenceIndex: 0 },
        { base: "Mark", occurrenceIndex: 1 }
      ]
    });

    expect(initial.draftReferences).toEqual([
      { base: "Mark", occurrenceIndex: 0 },
      { base: "Mark", occurrenceIndex: 1 }
    ]);
    expect(referencePickDraftKey(initial.draftReferences[0]!))
      .not.toBe(referencePickDraftKey(initial.draftReferences[1]!));
  });

  it("moves and removes multiple-reference draft entries while preserving canonical order", () => {
    const session = startReferencePickSession({
      expectedGeometryInterface: "path",
      role: "geometry",
      multiplicity: "multiple",
      seedReferences: [{ base: "A" }, { base: "B" }, { base: "C" }]
    });
    const bKey = referencePickDraftKey({ base: "B" });
    const moved = moveReferencePickDraft(session, bKey, 0);

    expect(moved.draftReferences).toEqual([{ base: "B" }, { base: "A" }, { base: "C" }]);
    expect(moveReferencePickDraft(moved, bKey, 0)).toBe(moved);
    expect(moveReferencePickDraft(moved, bKey, -1).draftReferences).toEqual([
      { base: "B" }, { base: "A" }, { base: "C" }
    ]);
    expect(moveReferencePickDraft(moved, bKey, 99).draftReferences).toEqual([
      { base: "A" }, { base: "C" }, { base: "B" }
    ]);
    expect(moveReferencePickDraft(moved, referencePickDraftKey({ base: "Missing" }), 1)).toBe(moved);

    const removed = removeReferencePickDraft(moved, referencePickDraftKey({ base: "A" }));
    expect(removed.draftReferences).toEqual([{ base: "B" }, { base: "C" }]);
    expect(removeReferencePickDraft(removed, referencePickDraftKey({ base: "Missing" }))).toBe(removed);
    const single = startReferencePickSession({
      expectedGeometryInterface: "point",
      role: "geometry",
      multiplicity: "single",
      seedReferences: [{ base: "A" }]
    });
    expect(moveReferencePickDraft(single, referencePickDraftKey({ base: "A" }), 0)).toBe(single);
    expect(removeReferencePickDraft(single, referencePickDraftKey({ base: "A" }))).toBe(single);
  });

  it("ignores invalid selections and makes confirm/cancel terminal without source ownership", () => {
    const initial = startReferencePickSession({
      expectedGeometryInterface: "point",
      role: "endpoint",
      multiplicity: "single"
    });
    expect(selectReferencePickDraft(initial, null)).toBe(initial);

    const drafted = selectReferencePickDraft(initial, hover("line", "Line", "start"));
    const confirmed = confirmReferencePickSession(drafted);
    expect(confirmed.status).toBe("confirmed");
    expect(confirmed.hover).toBeNull();
    expect(confirmedReferencePickResult(confirmed)).toEqual([{ base: "Line", pointKey: "start" }]);
    expect(selectReferencePickDraft(confirmed, hover("other", "Other"))).toBe(confirmed);
    expect(cancelReferencePickSession(confirmed)).toBe(confirmed);

    const canceled = cancelReferencePickSession(drafted);
    expect(canceled.status).toBe("canceled");
    expect(confirmedReferencePickResult(canceled)).toBeNull();
    expect(confirmReferencePickSession(canceled)).toBe(canceled);
  });
});
