import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { sampleDocumentData, sampleElements } from "../test/fixtures/sampleData";
import { dslTextForElements } from "@nuinuicad/nui-language";
import { commitDocumentChangeAndSelect } from "../commands/commitDocumentChangeAndSelect";
import { defaultVisibilityProfile } from "@nuinuicad/nui-language";
import { isGroupElement, isGroupExpanded } from "@nuinuicad/nui-language";
import {
  effectiveCompiledDocument,
  effectiveElements,
  effectiveEvaluationLimitIndex,
  initialCadDocumentState,
  useCadDocumentStore
} from "./cadDocumentStore";
import { useCadUiStore } from "./cadUiStore";
import { publishTestCanvasSelectionEligibility } from "../test/canvasSelectionTestUtils";
import {
  abortBenchmarkSample,
  beginBenchmarkSample,
  beginPreviewMutation,
  beginRustRoundTrip,
  beginSourceChange,
  capturePointerMoveEntry,
  claimPointerMoveEntry,
  drainCompletedBenchmarkSamples
} from "../performance/benchmarkInstrumentation";

describe("cadDocumentStore file state", () => {
  beforeEach(() => {
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadDocumentStore.getState().replaceDocument(sampleDocumentData(), null);
    publishTestCanvasSelectionEligibility();
  });

  afterEach(() => {
    abortBenchmarkSample();
    drainCompletedBenchmarkSamples();
  });

  it("starts from a canonical empty saved document", () => {
    const initial = initialCadDocumentState();

    expect(initial.elements).toEqual([]);
    expect(initial.doc.document.elements).toEqual([]);
    expect(initial.currentFilePath).toBeNull();
    expect(initial.savedSourceText).toBe(initial.sourceText);
    expect(initial.dirtySinceSave).toBe(false);
    expect(initial.past).toEqual([]);
    expect(initial.future).toEqual([]);
  });

  it("starts and binds source timing only for editor-origin commits", () => {
    beginBenchmarkSample("source-edit-v1");
    const source = dslTextForElements([
      { id: "editor-point", name: "EditorPoint", type: "freePoint", activity: "visible", x: 10, y: 0 }
    ]);

    useCadDocumentStore.getState().commitText(source, "editor");

    expect(beginSourceChange()).toBeNull();
    expect(beginRustRoundTrip(useCadDocumentStore.getState().elements)).not.toBeNull();
  });

  it("does not let a non-editor commit claim a source sample before an editor commit", () => {
    beginBenchmarkSample("source-edit-v1");
    const fileSource = dslTextForElements([
      { id: "file-point", name: "FilePoint", type: "freePoint", activity: "visible", x: 1, y: 0 }
    ]);
    const editorSource = dslTextForElements([
      { id: "editor-point", name: "EditorPoint", type: "freePoint", activity: "visible", x: 2, y: 0 }
    ]);

    useCadDocumentStore.getState().commitText(fileSource, "file");
    useCadDocumentStore.getState().commitText(editorSource, "editor");

    expect(beginSourceChange()).toBeNull();
    expect(beginRustRoundTrip(useCadDocumentStore.getState().elements)).not.toBeNull();
  });

  it("starts preview timing and binds elements only after a matching point claim", () => {
    beginBenchmarkSample("point-drag-v1");
    const firstPreviewElements = useCadDocumentStore.getState().elements.map((element) => ({ ...element }));

    expect(useCadDocumentStore.getState().previewDocumentChange({ elements: firstPreviewElements })).toEqual({
      status: "applied"
    });
    expect(beginPreviewMutation()).toBeNull();

    const pointerEntry = capturePointerMoveEntry();
    expect(claimPointerMoveEntry(pointerEntry, "point")).toBe(true);

    const matchingPreviewElements = useCadDocumentStore.getState().elements.map((element) => ({
      ...element,
      ...(element.type === "freePoint" && typeof element.x === "number" ? { x: element.x + 1 } : {})
    }));
    expect(useCadDocumentStore.getState().previewDocumentChange({ elements: matchingPreviewElements })).toEqual({
      status: "applied"
    });
    expect(beginRustRoundTrip(matchingPreviewElements)).not.toBeNull();
  });

  it("marks committed edits, undo, and redo as dirty", () => {
    useCadDocumentStore.getState().markDocumentSaved(
      "/tmp/pattern.nuinui.json",
      useCadDocumentStore.getState().sourceText
    );
    expect(useCadDocumentStore.getState().dirtySinceSave).toBe(false);

    useCadDocumentStore.getState().commitDocumentChange({
      elements: useCadDocumentStore.getState().elements.map((element, index) =>
        index === 0 && element.type === "freePoint" && typeof element.x === "number" ? { ...element, x: element.x + 1 } : element
      )
    });
    expect(useCadDocumentStore.getState().dirtySinceSave).toBe(true);

    useCadDocumentStore.getState().markDocumentSaved(
      "/tmp/pattern.nuinui.json",
      useCadDocumentStore.getState().sourceText
    );
    useCadDocumentStore.getState().undo();
    expect(useCadDocumentStore.getState().dirtySinceSave).toBe(true);

    useCadDocumentStore.getState().markDocumentSaved(
      "/tmp/pattern.nuinui.json",
      useCadDocumentStore.getState().sourceText
    );
    useCadDocumentStore.getState().redo();
    expect(useCadDocumentStore.getState().dirtySinceSave).toBe(true);
  });

  it("commits an exact authoritative UTF-16 Source insertion and keeps fatal text in Undo/Redo history", () => {
    const line = "point A = coordinate(x: 0, y: 0) // 🧵tail";
    const source = `nui 1\n${line}\npoint B = coordinate(x: 1, y: 1)`;
    useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false });
    const before = useCadDocumentStore.getState();
    const offset = "nui 1\n".length + line.indexOf("tail");
    const insertedText = "\npoint = coordinate(\n  x: 5,\n  y: 6,\n)\n";
    const expectedSource = `${source.slice(0, offset)}${insertedText}${source.slice(offset)}`;

    expect(before.commitAuthoritativeSourceInsertion(
      { sourceText: source, sourceRevision: before.sourceRevision },
      offset,
      insertedText,
      { createdElementIds: ["canvas-created-point"] }
    )).toEqual({ status: "applied" });
    const inserted = useCadDocumentStore.getState();
    expect(inserted.sourceText).toBe(expectedSource);
    expect(inserted.docText).not.toBe(expectedSource);
    expect(inserted.sourceUpdate).toMatchObject({
      kind: "text-insertion",
      originalSourceText: source,
      offset,
      insertedText
    });
    expect(inserted.sourceUpdate.kind === "text-insertion" ? inserted.sourceUpdate.editorFrom : -1)
      .toBe(source.slice(0, offset).replace(/\r\n|\r/g, "\n").length);

    inserted.undo();
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    useCadDocumentStore.getState().redo();
    expect(useCadDocumentStore.getState().sourceText).toBe(expectedSource);
  });

  it("preserves mixed Source line endings and rejects stale insertion identity, revision, and range", () => {
    const source = "nui 1\r\npoint A = coordinate(x: 0, y: 0)\npoint B = coordinate(x: 1, y: 1)\r\n";
    useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false });
    const before = useCadDocumentStore.getState();
    const offset = source.indexOf("point A") + "point A = coordinate(x: ".length;
    const insertedText = "\npoint = coordinate(\r\n  x: 12,\r\n  y: -4,\r\n)\n";
    const expectedSource = `${source.slice(0, offset)}${insertedText}${source.slice(offset)}`;

    expect(before.commitAuthoritativeSourceInsertion(
      { sourceText: source, sourceRevision: before.sourceRevision },
      offset,
      insertedText
    )).toEqual({ status: "applied" });
    expect(useCadDocumentStore.getState().sourceText).toBe(expectedSource);

    const current = useCadDocumentStore.getState();
    const unchangedSource = current.sourceText;
    const unchangedRevision = current.sourceRevision;
    expect(current.commitAuthoritativeSourceInsertion(
      { sourceText: source, sourceRevision: current.sourceRevision },
      offset,
      insertedText
    )).toMatchObject({ status: "rejected" });
    expect(current.commitAuthoritativeSourceInsertion(
      { sourceText: unchangedSource, sourceRevision: current.sourceRevision - 1 },
      offset,
      insertedText
    )).toMatchObject({ status: "rejected" });
    expect(current.commitAuthoritativeSourceInsertion(
      { sourceText: unchangedSource, sourceRevision: current.sourceRevision },
      unchangedSource.length + 1,
      insertedText
    )).toMatchObject({ status: "rejected" });
    expect(useCadDocumentStore.getState().sourceText).toBe(unchangedSource);
    expect(useCadDocumentStore.getState().sourceRevision).toBe(unchangedRevision);
  });

  it("keeps command selection admission closed until Canvas republishes after a commit", () => {
    const before = useCadDocumentStore.getState();
    const beforeSelection = {
      selectedElementId: before.elements[1].id,
      selectedElementIds: [before.elements[1].id],
      selectionAnchorElementId: before.elements[1].id
    };
    useCadUiStore.getState().applySelection(before.elements, beforeSelection);

    const afterSelection = {
      selectedElementId: before.elements[0].id,
      selectedElementIds: [before.elements[0].id],
      selectionAnchorElementId: before.elements[0].id
    };
    commitDocumentChangeAndSelect({
      elements: before.elements.map((element, index) =>
        index === 1 ? { ...element, activity: "disabled" } : element
      )
    }, afterSelection);

    expect(useCadDocumentStore.getState().past).toHaveLength(1);
    expect(useCadUiStore.getState()).toMatchObject(beforeSelection);
    publishTestCanvasSelectionEligibility(useCadDocumentStore.getState().elements);
    expect(useCadUiStore.getState()).toMatchObject({
      selectedElementId: null,
      selectedElementIds: [],
      selectionAnchorElementId: null
    });

    useCadDocumentStore.getState().undo();
    expect(useCadUiStore.getState()).toMatchObject({
      selectedElementId: null,
      selectedElementIds: [],
      selectionAnchorElementId: null
    });
    publishTestCanvasSelectionEligibility(useCadDocumentStore.getState().elements);
    expect(useCadUiStore.getState()).toMatchObject({
      selectedElementId: null,
      selectedElementIds: [],
      selectionAnchorElementId: null
    });
    useCadDocumentStore.getState().redo();
    expect(useCadUiStore.getState()).toMatchObject({
      selectedElementId: null,
      selectedElementIds: [],
      selectionAnchorElementId: null
    });
  });

  it("leaves selection unchanged when a command commit is rejected", () => {
    const state = useCadDocumentStore.getState();
    const selection = {
      selectedElementId: state.elements[1].id,
      selectedElementIds: [state.elements[1].id],
      selectionAnchorElementId: state.elements[1].id
    };
    useCadUiStore.getState().applySelection(state.elements, selection);
    // dsl2-cutover: v1-literal — 意図的な構文エラー(未閉じ括弧)。
    useCadDocumentStore.getState().commitText("nui 1\npoint A = (", "test");

    const result = commitDocumentChangeAndSelect(
      { elements: state.elements.map((element) => ({ ...element, activity: "disabled" })) },
      {
        selectedElementId: state.elements[0].id,
        selectedElementIds: [state.elements[0].id],
        selectionAnchorElementId: state.elements[0].id
      }
    );

    expect(result.status).toBe("rejected");
    expect(useCadUiStore.getState()).toMatchObject(selection);
  });

  it("replaces the document, resets history, and normalizes invalid selection", () => {
    useCadDocumentStore.getState().commitDocumentChange({
      elements: useCadDocumentStore.getState().elements.map((element, index) =>
        index === 0 && element.type === "freePoint" && typeof element.x === "number" ? { ...element, x: element.x + 1 } : element
      )
    });
    expect(useCadDocumentStore.getState().past).toHaveLength(1);

    useCadDocumentStore.getState().replaceDocument(
      {
        elements: [sampleElements[1]],
        visibilityRoles: [],
        visibilityProfiles: [defaultVisibilityProfile()],
        activeVisibilityProfileId: defaultVisibilityProfile().id,
        layouts: [],
        printOutputs: [],
        svgOutputs: [],
        evaluationLimitIndex: 999
      },
      "/tmp/loaded.nuinui.json"
    );

    expect(useCadDocumentStore.getState()).toMatchObject({
      elements: [sampleElements[1]],
      evaluationLimitIndex: undefined,
      past: [],
      future: [],
      currentFilePath: "/tmp/loaded.nuinui.json",
      dirtySinceSave: false
    });
    expect(useCadUiStore.getState()).toMatchObject({
      selectedElementId: null,
      selectedElementIds: [],
      selectionAnchorElementId: null,
    });
  });

  it("seeds every nested group collapsed on load, but never re-seeds on undo/redo", () => {
    const source = [
      "nui 1",
      "group Outer {",
      "  group Inner {",
      "    point A = coordinate(x: 0, y: 0)",
      "  }",
      "  if (true) {",
      "    point B = coordinate(x: 1, y: 1)",
      "  }",
      "}"
    ].join("\n");

    useCadDocumentStore.getState().replaceTextDocument(source, {
      currentFilePath: "/tmp/loaded.nui",
      dirtySinceSave: false
    });

    const elements = useCadDocumentStore.getState().elements;
    const groupIds = elements.filter(isGroupElement).map((element) => element.id);
    expect(groupIds).toHaveLength(3);
    const loadedFolds = useCadUiStore.getState().groupFoldById;
    // Nested groups at every depth are covered: the document element array is flat.
    expect(groupIds.every((id) => isGroupExpanded(id, loadedFolds) === false)).toBe(true);
    // Non-group elements get no entry at all.
    expect(loadedFolds.size).toBe(groupIds.length);

    const inner = elements.find((element) => element.name === "Inner")!;
    useCadUiStore.getState().setGroupFold(inner.id, { expanded: true });
    useCadDocumentStore.getState().commitText(`${source}\n// note`, "test");
    useCadDocumentStore.getState().undo();
    useCadDocumentStore.getState().redo();

    // Fold state is presentation, not document content: undo/redo must leave it alone.
    expect(isGroupExpanded(inner.id, useCadUiStore.getState().groupFoldById)).toBe(true);
  });

  it("leaves a group created after load expanded", () => {
    useCadDocumentStore.getState().replaceTextDocument("nui 1\npoint A = coordinate(x: 0, y: 0)", {
      currentFilePath: "/tmp/loaded.nui",
      dirtySinceSave: false
    });

    useCadDocumentStore.getState().commitText(
      ["nui 1", "point A = coordinate(x: 0, y: 0)", "group Fresh {", "}"].join("\n"),
      "test"
    );

    const fresh = useCadDocumentStore.getState().elements.find((element) => element.name === "Fresh")!;
    expect(useCadUiStore.getState().groupFoldById.has(fresh.id)).toBe(false);
    expect(isGroupExpanded(fresh.id, useCadUiStore.getState().groupFoldById)).toBe(true);
  });

  it("keeps file state outside the compiled document", () => {
    useCadDocumentStore.getState().markDocumentSaved(
      "/tmp/pattern.nuinui.json",
      useCadDocumentStore.getState().sourceText
    );

    expect(useCadDocumentStore.getState().doc.document).not.toHaveProperty("currentFilePath");
    expect(useCadDocumentStore.getState().doc.document).not.toHaveProperty("dirtySinceSave");
  });

  it("keeps drag previews outside the committed document, history, and shadow text", () => {
    const before = useCadDocumentStore.getState();
    const previewElements = before.elements.map((element) =>
      element.id === before.elements[0].id
        ? ({ ...element, activity: "disabled" } as typeof element)
        : element
    );

    useCadDocumentStore.getState().previewDocumentChange({ elements: previewElements });

    const after = useCadDocumentStore.getState();
    expect(after.elements).toBe(before.elements);
    expect(after.previewElements).toBe(previewElements);
    expect(effectiveElements(after)).toBe(previewElements);
    expect(after.past).toBe(before.past);
    expect(after.future).toBe(before.future);
    expect(after.dirtySinceSave).toBe(before.dirtySinceSave);
    expect(after.sourceText).toBe(before.sourceText);
    expect(after.doc).toBe(before.doc);
    expect(effectiveEvaluationLimitIndex(after)).toBe(before.evaluationLimitIndex);
  });

  it("uses a preview evaluation divider only when the preview caller supplies one", () => {
    const state = useCadDocumentStore.getState();
    useCadDocumentStore.getState().previewDocumentChange({
      elements: state.elements,
      evaluationLimitIndex: 1
    });

    expect(effectiveEvaluationLimitIndex(useCadDocumentStore.getState())).toBe(1);
    useCadDocumentStore.getState().clearPreviewDocumentChange();
    expect(useCadDocumentStore.getState().previewElements).toBeNull();
    expect(useCadDocumentStore.getState().previewEvaluationLimitIndex).toBeNull();
    expect(effectiveEvaluationLimitIndex(useCadDocumentStore.getState())).toBe(state.evaluationLimitIndex);
  });

  it("projects valid source-editor preview text without changing canonical text or history", () => {
    const source = dslTextForElements([
      { id: "a", name: "A", type: "freePoint", activity: "visible", x: 12, y: 0 }
    ]);
    useCadDocumentStore.getState().commitText(source, "test");
    const before = useCadDocumentStore.getState();

    useCadDocumentStore.getState().setSourceEditorPreviewText(dslTextForElements([
      { id: "a", name: "A", type: "freePoint", activity: "visible", x: 15, y: 0 }
    ]));

    const during = useCadDocumentStore.getState();
    expect(during.sourceText).toBe(source);
    expect(during.compiledDocumentRevision).toBe(before.compiledDocumentRevision);
    expect(during.past).toBe(before.past);
    expect(effectiveElements(during).find((element) => element.name === "A")).toMatchObject({ x: 15 });
    expect(during.previewCompiledDocument?.document.elements).toBe(during.previewElements);
    expect(effectiveCompiledDocument(during)).toBe(during.previewCompiledDocument);
    useCadDocumentStore.getState().setSourceEditorPreviewText(null);
    expect(useCadDocumentStore.getState().previewElements).toBeNull();
    expect(useCadDocumentStore.getState().previewCompiledDocument).toBeNull();
    expect(effectiveCompiledDocument(useCadDocumentStore.getState())).toBe(useCadDocumentStore.getState().doc);
  });

  it("clears previews after every completion path, including a no-op commit", () => {
    const preview = () =>
      useCadDocumentStore.getState().previewDocumentChange({
        elements: useCadDocumentStore.getState().elements.map((element) => ({ ...element }))
      });
    const expectPreviewCleared = () =>
      expect(useCadDocumentStore.getState().previewElements).toBeNull();

    preview();
    useCadDocumentStore.getState().commitDocumentChange({});
    expectPreviewCleared();
    expect(useCadDocumentStore.getState().past).toHaveLength(0);

    preview();
    useCadDocumentStore.getState().commitDocumentChange({ evaluationLimitIndex: 1 });
    expectPreviewCleared();

    preview();
    useCadDocumentStore.getState().undo();
    expectPreviewCleared();

    preview();
    useCadDocumentStore.getState().redo();
    expectPreviewCleared();

    preview();
    useCadDocumentStore.getState().replaceDocument(
      useCadDocumentStore.getState().doc.document,
      null
    );
    expectPreviewCleared();
  });

});
