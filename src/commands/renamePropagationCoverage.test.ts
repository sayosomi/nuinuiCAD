import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { compileDslDocument, planDslRenameEditsResult, type DslDocumentData } from "@nuinuicad/nui-language";
import { dslTextForElements } from "@nuinuicad/nui-language";
import { analyzeRename, validateRenameReferenceStability } from "@nuinuicad/nui-language/document";
import { initialCadDocumentState, useCadDocumentStore } from "../state/cadDocumentStore";
import { initialCadUiState, useCadUiStore } from "../state/cadUiStore";
import { publishTestCanvasSelectionEligibility } from "../test/canvasSelectionTestUtils";
import { isContainerElement } from "@nuinuicad/nui-language";
import { renameElementWithPropagation } from "./renameElementWithPropagation";

const seed = (sourceText: string) => {
  useCadDocumentStore.getState().commitText(sourceText, "test");
  publishTestCanvasSelectionEligibility();
  useCadDocumentStore.setState({ past: [], future: [], dirtySinceSave: false });
};

const elementId = (name: string) =>
  useCadDocumentStore.getState().elements.find((element) => element.name === name)!.id;

const changedLines = (before: string, after: string) => before.split("\n").flatMap((line, index) =>
  line === after.split("\n")[index] ? [] : [index + 1]
);

const unchangedMutationState = () => {
  const state = useCadDocumentStore.getState();
  return {
    sourceText: state.sourceText,
    past: state.past,
    sourceRevision: state.sourceRevision,
    sourceUpdate: state.sourceUpdate,
    selection: useCadUiStore.getState().selectedElementIds
  };
};

const expectRejectedWithoutMutation = (run: () => boolean) => {
  const before = unchangedMutationState();
  expect(run()).toBe(false);
  const after = unchangedMutationState();
  expect(after).toEqual(before);
};

const expectSuccessfulRename = ({
  source,
  targetName,
  newName,
  changedLineNumbers
}: {
  source: string;
  targetName: string;
  newName: string;
  changedLineNumbers: number[];
}) => {
  seed(source);
  const id = elementId(targetName);
  useCadUiStore.getState().setSelectedElementIds([id]);
  const before = useCadDocumentStore.getState();

  expect(renameElementWithPropagation(id, newName)).toBe(true);

  const after = useCadDocumentStore.getState();
  expect(changedLines(before.sourceText, after.sourceText)).toEqual(changedLineNumbers);
  expect(validateRenameReferenceStability({ before: before.doc, after: after.doc })).toEqual({ verdict: "ok" });
  expect(after.past).toHaveLength(1);
  expect(useCadUiStore.getState().selectedElementIds).toEqual(
    isContainerElement(useCadDocumentStore.getState().elements.find((element) => element.id === id)!) ? [] : [id]
  );

  useCadDocumentStore.getState().undo();
  expect(useCadDocumentStore.getState().sourceText).toBe(source);
  useCadDocumentStore.getState().redo();
  expect(useCadDocumentStore.getState().sourceText).toBe(after.sourceText);
  return after.sourceText;
};

const runPerformanceGates = (globalThis as {
  process?: { env?: Record<string, string | undefined> };
}).process?.env?.VITE_RUN_PERFORMANCE_GATES === "1";
const describePerformanceGates = runPerformanceGates ? describe : describe.skip;

// Generator-built (not hand-written): renameElementWithPropagation's dev
// assertion requires an in-place line patch, which requires every affected
// statement's source to already be in v2's canonical vertical-call shape -
// impractical to hand-write for 1000 elements, so this uses the same
// generator as regular production text (dslTextForElements).
const denseCleanSource = () => {
  const generatedReferenceCount = 992;
  const elements: DslDocumentData["elements"] = [
    { id: "target", name: "Target", type: "freePoint", activity: "visible", x: 0, y: 0 },
    { id: "front", name: "Front", type: "group", activity: "visible" },
    { id: "front-shared", name: "Shared", type: "freePoint", activity: "visible", x: 1, y: 0, parentGroupId: "front" },
    {
      id: "front-user",
      name: "FrontUser",
      type: "offsetPoint",
      activity: "visible",
      fromPoint: { mode: "reference", pointId: "target" },
      dx: 1,
      dy: 0,
      parentGroupId: "front"
    },
    { id: "back", name: "Back", type: "group", activity: "visible" },
    { id: "back-shared", name: "Shared", type: "freePoint", activity: "visible", x: 2, y: 0, parentGroupId: "back" },
    {
      id: "qualified",
      name: "Qualified",
      type: "offsetPoint",
      activity: "visible",
      fromPoint: { mode: "reference", pointId: "front-shared" },
      dx: 1,
      dy: 0,
      parentGroupId: "back"
    },
    {
      id: "target-user",
      name: "TargetUser",
      type: "offsetPoint",
      activity: "visible",
      fromPoint: { mode: "reference", pointId: "target" },
      dx: 1,
      dy: 0,
      parentGroupId: "back"
    },
    ...Array.from({ length: generatedReferenceCount }, (_, index) => ({
      id: `p${index}`,
      name: `P${index}`,
      type: "offsetPoint" as const,
      activity: "visible" as const,
      fromPoint: { mode: "reference" as const, pointId: "target" },
      dx: index + 1,
      dy: 0
    }))
  ];
  return dslTextForElements(elements);
};

describe("rename propagation reference-form coverage", () => {
  beforeEach(() => {
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
  });

  afterEach(() => {
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
  });

  it("propagates direct, start/end, point-key, and typed-property references", () => {
    // Canonical nui 1 vertical-call shape throughout (see the in-place-patch
    // note in renameElementWithPropagation.test.ts).
    const source = [
      "nui 1",
      "// unchanged comment",
      "point A = coordinate(",
      "  x: 0,",
      "  y: 0,",
      ")",
      "point B = coordinate(",
      "  x: 10,",
      "  y: 0,",
      ")",
      "line L = segment(",
      "  start: A,",
      "  end: B,",
      ") // target comment",
      "",
      "point StartUser = offset(",
      "  from: L#start,",
      "  dx: 1,",
      "  dy: 0,",
      ")",
      "point EndUser = offset(",
      "  from: L#end,",
      "  dx: 1,",
      "  dy: 0,",
      ")",
      "point OnUser = onLine(",
      "  from: L#end,",
      "  distance: 1,",
      ")",
      "point PropertyUser = offset(",
      "  from: A,",
      "  dx: L#length,",
      "  dy: 0,",
      ")",
      "// untouched tail"
    ].join("\n");
    useCadDocumentStore.setState({ stagedRootScalarReferenceRoles: true });
    const after = expectSuccessfulRename({
      source,
      targetName: "L",
      newName: "Seam",
      changedLineNumbers: [11, 17, 22, 27, 32]
    });

    expect(after).toContain("// unchanged comment");
    expect(after).toContain("// untouched tail");
    expect(after).toContain("from: Seam#start,");
    expect(after.match(/from: Seam#end,/g)).toHaveLength(2);
    expect(after).toContain("dx: Seam#length,");
  });

  it("propagates qualified group references and place while preserving Layer and Style declarations", () => {
    const source = [
      "nui 1",
      "layer seam",
      "style Draft {",
      "  width: 1px,",
      "}",
      "",
      "namespace G {",
      "  point P [Draft] in seam = coordinate(",
      "    x: 0,",
      "    y: 0,",
      "    )",
      "}",
      "namespace Consumer {",
      "  point User = offset(",
      "    from: G::P,",
      "    dx: 1,",
      "    dy: 0,",
      "  )",
      "}",
      "group Piece = G::*",
      "layout Layout {",
      "  place Piece(",
      "    at: (0, 0),",
      "    angle: 0,",
      "    mirror: false,",
      "    )",
      "}"
    ].join("\n");
    seed(source);
    const current=useCadDocumentStore.getState();
    const revision=current.doc.spans.sourceMap.sourceRevision;
    const result=planDslRenameEditsResult({source:{normalizedSource:source,sourceRevision:revision},semantic:{sourceRevision:revision,compiled:current.doc}},source.indexOf("namespace G")+10,"Pattern");
    expect(result.status).toBe("ok");
    if(result.status!=="ok")return;
    const after=[...result.plan.edits].sort((a,b)=>b.from-a.from).reduce((text,edit)=>text.slice(0,edit.from)+edit.newText+text.slice(edit.to),source);
    expect(after).toBe(source.replace("namespace G","namespace Pattern").replace("from: G::P","from: Pattern::P").replace("= G::*","= Pattern::*"));
    expect(compileDslDocument(after).diagnostics).toEqual([]);

  });

  it("names an explicit-id unnamed element, propagates its raw reference, and reloads cleanly", () => {
    const source = [
      "nui 1",
      "point = coordinate(",
      "  x: 0,",
      "  y: 0,",
      "  id: unnamed",
      ")",
      "point User = offset(",
      "  from: unnamed,",
      "  dx: 1,",
      "  dy: 0",
      ")"
    ].join("\n");
    seed(source);
    const unnamed = useCadDocumentStore.getState().elements.find((element) => element.name === "")!;
    const before = useCadDocumentStore.getState();

    expect(renameElementWithPropagation(unnamed.id, "Named")).toBe(true);

    const after = useCadDocumentStore.getState().sourceText;
    // The id: arg only exists to persist a stable identity for the unnamed
    // element; a first-ever name makes it redundant, so the statement's own
    // line count shrinks and everything after it shifts up by one line.
    expect(after).toContain("point Named = coordinate(");
    expect(after).toContain("from: Named");
    expect(after).not.toContain("id: unnamed");
    expect(validateRenameReferenceStability({ before: before.doc, after: useCadDocumentStore.getState().doc }))
      .toEqual({ verdict: "ok" });

    const reloaded = compileDslDocument(after);
    expect(reloaded.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(reloaded.document?.elements.find((element) => element.name === "Named")).toBeDefined();
  });

  it("keeps the absolute path on its original target across a same-name declaration in an inner group", () => {
    const source = [
      "nui 1",
      "namespace A {",
      "  point Target = coordinate(x: 0, y: 0)",
      "}",
      "namespace B {",
      "  namespace A {",
      "    point Renamed = coordinate(x: 1, y: 0)",
      "  }",
      "  point User = offset(from: ::A::Target, dx: 1, dy: 0)",
      "}"
    ].join("\n");
    seed(source);

    const before = useCadDocumentStore.getState();
    const target = elementId("Target");
    expect(renameElementWithPropagation(target, "Renamed")).toBe(true);
    const after = useCadDocumentStore.getState();
    expect(after.sourceText).toBe(source.replace("point Target", "point Renamed").replace("::A::Target", "::A::Renamed"));
    expect(after.doc.document.elements.find(element => element.id === target)?.name).toBe("Renamed");
    expect(validateRenameReferenceStability({ before: before.doc, after: after.doc })).toEqual({ verdict: "ok" });
    useCadDocumentStore.getState().undo();
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
  });

  it("rejects same-scope explicit-id duplicates even though the DSL parser accepts them", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0, id: a1)",
      "point A = coordinate(x: 1, y: 0, id: a2)",
      "point B = coordinate(x: 2, y: 0, id: b)"
    ].join("\n");
    expect(compileDslDocument(source).diagnostics).toEqual([]);
    seed(source);

    expectRejectedWithoutMutation(() => renameElementWithPropagation(elementId("B"), "A"));
    expect(useCadUiStore.getState().commandErrorMessage).toContain("同じ名前");
  });

  it("qualifies a shadowing rename through the shared planner and rejects an invalid name without mutation", () => {
    const source = [
      "nui 1",
      "point Outer = coordinate(x: 0, y: 0)",
      "namespace G {",
      "  point Inner = coordinate(x: 1, y: 0)",
      "  point User = offset(from: Outer, dx: 1, dy: 0)",
      "}"
    ].join("\n");
    seed(source);
    expect(renameElementWithPropagation(elementId("Inner"), "Outer")).toBe(true);
    expect(useCadDocumentStore.getState().sourceText).toBe(source.replace("point Inner", "point Outer").replace("from: Outer", "from: ::Outer"));
    expect(useCadDocumentStore.getState().past).toHaveLength(1);
    useCadDocumentStore.getState().undo();
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    useCadDocumentStore.getState().redo();
    expect(useCadDocumentStore.getState().sourceText).toBe(source.replace("point Inner", "point Outer").replace("from: Outer", "from: ::Outer"));

    seed("nui 1\npoint A = coordinate(x: 0, y: 0)");
    expectRejectedWithoutMutation(() => renameElementWithPropagation(elementId("A"), "A::B"));
    expect(useCadUiStore.getState().commandErrorMessage).toContain("`::`");
  });

  it("rejects an existing dangling document at the clean-source gate", () => {
    const source = "nui 1\npoint A = coordinate(x: 0, y: 0)\npoint User = offset(from: Missing, dx: 1, dy: 0)";
    seed(source);
    expect(useCadDocumentStore.getState().diagnostics).toEqual([
      expect.objectContaining({ severity: "warning", message: expect.stringContaining("参照先が見つかりません") })
    ]);

    expectRejectedWithoutMutation(() => renameElementWithPropagation(elementId("A"), "Renamed"));
    expect(useCadUiStore.getState().commandErrorMessage).toContain("未解決参照");
  });

  it("rejects dangling capture in 5d analysis before bridge execution", () => {
    const source = "nui 1\npoint A = coordinate(x: 0, y: 0)\npoint User = offset(from: NewName, dx: 1, dy: 0)";
    const compiled = compileDslDocument(source);
    const target = compiled.document!.elements.find((element) => element.name === "A")!;

    expect(analyzeRename({ sourceText: source, compiled, targetElementId: target.id, newName: "NewName" }))
      .toMatchObject({ verdict: "rejected", reason: "resolution-change" });
  });

  describePerformanceGates("rename propagation performance regression guard", () => {
    it("renames a clean, reference-dense 1,000-element document within the loose command guard", () => {
      seed(denseCleanSource());
      const before = useCadDocumentStore.getState();
      expect(before.elements).toHaveLength(1000);
      const startedAt = performance.now();

      expect(renameElementWithPropagation(elementId("Target"), "Renamed")).toBe(true);

      const elapsed = performance.now() - startedAt;
      const after = useCadDocumentStore.getState();
      expect(elapsed).toBeLessThan(5000);
      expect(validateRenameReferenceStability({ before: before.doc, after: after.doc })).toEqual({ verdict: "ok" });
      expect(after.sourceText).toContain("point P991 = offset(\n  from: Renamed,\n  dx: 992,\n  dy: 0,\n)");
    });
  });
});
