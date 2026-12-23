import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CadElement } from "../types/geometry";
import { dslTextForElements } from "@nuinuicad/nui-language";
import { initialCadDocumentState, useCadDocumentStore } from "./cadDocumentStore";

const seedText = (text: string) => {
  useCadDocumentStore.getState().commitText(text, "test");
  useCadDocumentStore.setState({ past: [], future: [], dirtySinceSave: false });
};

const pointId = (name: string) =>
  useCadDocumentStore.getState().elements.find((element) => element.name === name)!.id;

const onePointSource = (x = 0, y = 0) => dslTextForElements([
  { id: "a", name: "A", type: "freePoint", activity: "visible", x, y }
]);

const twoPointSource = () => dslTextForElements([
  { id: "a", name: "A", type: "freePoint", activity: "visible", x: 0, y: 0 },
  { id: "b", name: "B", type: "freePoint", activity: "visible", x: 10, y: 0 }
]);

describe("cadDocumentStore canonical text", () => {
  beforeEach(() => {
    useCadDocumentStore.setState(initialCadDocumentState());
  });

  it("never regenerates model-only text across an authored namespace or collection", () => {
    const text = ["nui 1","namespace G {","  point A = coordinate(x:0,y:0) // keep","}","group Shapes = G::*"].join("\n");
    seedText(text);
    const state = useCadDocumentStore.getState();
    expect(state.doc.document.requiresAuthoredSource).toBe(true);
    const id = pointId("A");
    state.updateElement(id, {x:3} as Partial<CadElement>);
    const changed = useCadDocumentStore.getState();
    expect(changed.elements.find(element=>element.id===id)).toMatchObject({x:3});
    expect(changed.sourceText).toContain("namespace G {");
    expect(changed.sourceText).toContain("group Shapes = G::*");
    expect(changed.sourceText).toContain("// keep");
    const before = changed.sourceText;
    const errors = vi.spyOn(console,"error").mockImplementation(()=>{});
    try {
      const result = changed.commitDocumentChange({elements: changed.elements.map(element=>({...element, enabled:false,activity:"disabled"} as CadElement))});
      expect(result.status).toBe("rejected");
      expect(useCadDocumentStore.getState().sourceText).toBe(before);
      expect(useCadDocumentStore.getState().doc).toBe(changed.doc);
    } finally { errors.mockRestore(); }
  });

  it("separates valid, warning-only, and fatal text states", () => {
    const valid = onePointSource();
    seedText(valid);
    expect(useCadDocumentStore.getState()).toMatchObject({
      sourceText: valid,
      docText: valid,
      diagnostics: []
    });

    const warning = dslTextForElements([
      { id: "b", name: "B", type: "offsetPoint", activity: "visible", fromPoint: { mode: "reference", pointId: "Missing" }, dx: 1, dy: 2 }
    ]);
    useCadDocumentStore.getState().commitText(warning, "test");
    const warningState = useCadDocumentStore.getState();
    expect(warningState.sourceText).toBe(warning);
    expect(warningState.docText).toBe(warning);
    expect(warningState.diagnostics.some((item) => item.severity === "warning")).toBe(true);
    expect(warningState.diagnostics.some((item) => item.severity === "error")).toBe(false);
    expect(warningState.doc.document.elements).toHaveLength(1);

    const lastGoodDoc = warningState.doc;
    // 意図的な構文エラー(未閉じ呼び出し)。fatal挙動の検証が目的であり、
    // 生成経由化は不可。
    const fatal = "nui 1\npoint Broken = coordinate(";
    useCadDocumentStore.getState().commitText(fatal, "test");
    const fatalState = useCadDocumentStore.getState();
    expect(fatalState.sourceText).toBe(fatal);
    expect(fatalState.docText).toBe(warning);
    expect(fatalState.doc).toBe(lastGoodDoc);
    expect(fatalState.diagnostics.some((item) => item.severity === "error")).toBe(true);
  });

  it("keeps fatal text, rejects model bridge edits, and recovers with one undo", () => {
    const valid = onePointSource();
    seedText(valid);
    // 意図的な構文エラー(未閉じ呼び出し)。
    const fatalText = "nui 1\npoint A = coordinate(";
    useCadDocumentStore.getState().commitText(fatalText, "test");
    const fatalState = useCadDocumentStore.getState();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    useCadDocumentStore.getState().commitDocumentChange({
      elements: fatalState.elements.map((element) => ({ ...element, activity: "disabled", enabled: false, visible: true }) as CadElement)
    });

    expect(useCadDocumentStore.getState().sourceText).toBe(fatalText);
    expect(useCadDocumentStore.getState().doc).toBe(fatalState.doc);
    expect(useCadDocumentStore.getState().past).toHaveLength(1);
    expect(error).toHaveBeenCalledOnce();

    useCadDocumentStore.getState().undo();
    expect(useCadDocumentStore.getState().sourceText).toBe(valid);
    expect(useCadDocumentStore.getState().docText).toBe(valid);
    expect(useCadDocumentStore.getState().diagnostics).toEqual([]);
    error.mockRestore();
  });

  it("unifies text and model commits into one alternating undo history", () => {
    seedText(twoPointSource());
    useCadDocumentStore.getState().commitText(
      dslTextForElements([
        { id: "a", name: "Renamed", type: "freePoint", activity: "visible", x: 0, y: 0 },
        { id: "b", name: "B", type: "freePoint", activity: "visible", x: 10, y: 0 }
      ]),
      "test"
    );
    const renamedId = pointId("Renamed");
    const changed = useCadDocumentStore.getState().elements.map((element) =>
      element.name === "B" ? ({ ...element, x: 12 } as CadElement) : element
    );
    useCadDocumentStore.getState().commitDocumentChange({ elements: changed });
    expect(useCadDocumentStore.getState().past).toHaveLength(2);

    useCadDocumentStore.getState().undo();
    expect(useCadDocumentStore.getState().elements.find((element) => element.name === "B")).toMatchObject({x:10});
    expect(pointId("Renamed")).toBe(renamedId);

    useCadDocumentStore.getState().undo();
    expect(pointId("A")).toBe(renamedId);
    useCadDocumentStore.getState().redo();
    useCadDocumentStore.getState().redo();
    expect(useCadDocumentStore.getState().elements.find((element) => element.name === "B")).toMatchObject({x:12});
  });

  // コメント・空行・未解決の color: 参照がモデルブリッジ編集後も保持されるかを
  // 検証する、手書きレイアウトが主題のテスト。
  it("keeps comments and dangling tokens through model bridge edits", () => {
    seedText([
      "nui 1",
      "",
      "// keep this comment",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)"
    ].join("\n"));
    const nextElements = useCadDocumentStore.getState().elements.map((element) =>
      element.name === "B" ? ({ ...element, x: 12 } as CadElement) : element
    );
    useCadDocumentStore.getState().commitDocumentChange({ elements: nextElements });
    expect(useCadDocumentStore.getState().sourceText).toContain("// keep this comment");
  });

  it("uses reconciler IDs for rename, line move, and cross-namespace move", () => {
    seedText(["nui 1","namespace G {","  point A = coordinate(x:0,y:0)","}","namespace H {","  point B = coordinate(x:10,y:0)","}"].join("\n"));
    const aId=pointId("A"), bId=pointId("B");
    useCadDocumentStore.getState().commitText(useCadDocumentStore.getState().sourceText.replace("point A","point Renamed"),"test");
    expect(pointId("Renamed")).toBe(aId);
    useCadDocumentStore.getState().commitText(["nui 1","namespace G {","}","namespace H {","  point B = coordinate(x:10,y:0)","  point Renamed = coordinate(x:0,y:0)","}"].join("\n"),"test");
    expect(pointId("Renamed")).toBe(aId);
    expect(pointId("B")).toBe(bId);
    useCadDocumentStore.getState().undo();
    expect(pointId("Renamed")).toBe(aId);
    expect(pointId("B")).toBe(bId);
  });

  it("starts each text-document load in a fresh identity domain", () => {
    const source = onePointSource();

    useCadDocumentStore.getState().replaceTextDocument(source, {
      currentFilePath: "/tmp/first.nui",
      dirtySinceSave: false
    });
    const firstId = pointId("A");

    useCadDocumentStore.getState().replaceTextDocument(source, {
      currentFilePath: "/tmp/second.nui",
      dirtySinceSave: false
    });
    const secondId = pointId("A");

    expect(secondId).not.toBe(firstId);
  });

  it("keeps bridge element object identity and ignores preview/snapshot state", () => {
    seedText(twoPointSource());
    const before = useCadDocumentStore.getState();
    const changedA = { ...before.elements[0], x: 4 } as CadElement;
    const nextElements = [changedA, before.elements[1]];
    useCadDocumentStore.getState().previewDocumentChange({
      elements: before.elements.map((element) => ({ ...element }) as CadElement)
    });
    useCadDocumentStore.getState().commitDocumentChange({ elements: nextElements });
    const after = useCadDocumentStore.getState();
    expect(after.elements[0]).toBe(changedA);
    expect(after.elements[1]).toBe(before.elements[1]);
    expect(after.previewElements).toBeNull();
    expect(after.past).toHaveLength(1);
  });

  it("caps text history at 200 and marks undo/redo dirty", () => {
    seedText(onePointSource());
    for (let index = 1; index <= 205; index += 1) {
      useCadDocumentStore.getState().commitText(onePointSource(index, 0), "test");
    }
    expect(useCadDocumentStore.getState().past).toHaveLength(200);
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
});
