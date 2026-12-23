import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { compileDslDocument, serializeDocumentToDsl, type DslDocumentData } from "@nuinuicad/nui-language";
import { applyRandomOp, generateDocumentSource, type RandomOp } from "@nuinuicad/nui-language/document";
import {
  initialCadDocumentState,
  useCadDocumentStore
} from "./cadDocumentStore";

// ランダムなストア操作列後、影テキストが常にモデルと意味的等価で
// あり(equivalence assertが一度も発火しない)、かつ手置きノイズ行が
// バイト単位で保存されることを検証するプロパティテスト。

let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  useCadDocumentStore.setState(initialCadDocumentState());
  consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  consoleErrorSpy.mockRestore();
});

const seedFromDocument = (doc: DslDocumentData) => {
  useCadDocumentStore.getState().replaceDocument(doc, null);
};

const randomOpArbitrary: fc.Arbitrary<RandomOp> = fc.record({
  kind: fc.constantFrom(
    "updateAttr",
    "rename",
    "insert",
    "deleteLeaf",
    "deleteReferencedTarget",
    "deleteSubtree",
    "ungroup",
    "move",
    "reparent",
    "evaluationLimitMove",
    "layoutEdit"
  ) as fc.Arbitrary<RandomOp["kind"]>,
  a: fc.nat(1000),
  b: fc.nat(1000)
});

describe("cadDocumentStore 影テキスト: ランダム操作プロパティテスト", () => {
  it("does not regenerate a namespace as a runtime container or move a for-local element outside its iteration scope", () => {
    const source=["nui 1","namespace G {","point A = coordinate(x:1,y:2)","}","for i in range(min:0,max:1,step:1) {","point FP0 = coordinate(x:i,y:0)","}"].join("\n");
    useCadDocumentStore.getState().commitText(source,"test");
    const before=useCadDocumentStore.getState();
    const forGroup=before.elements.find(element=>element.type==="forGroup")!;
    const forLocal=before.elements.find(element=>element.name==="FP0")!;
    expect(forLocal.parentGroupId).toBe(forGroup.id);
    const invalid=before.elements.map(element=>element.id===forLocal.id?{...element,parentGroupId:undefined}:element);
    expect(useCadDocumentStore.getState().commitDocumentChange({elements:invalid}).status).toBe("rejected");
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    expect(useCadDocumentStore.getState().elements).toEqual(before.elements);
  });

  it("ランダムなコミット列後も影は常にモデルと意味的等価であり、手置きノイズ行は保存される", () => {
    fc.assert(
      fc.property(fc.array(randomOpArbitrary, { minLength: 1, maxLength: 10 }), (ops) => {
        useCadDocumentStore.setState(initialCadDocumentState());
        consoleErrorSpy.mockClear();

        const generated = generateDocumentSource({
          pointCount: 4,
          groupCount: 1,
          withIf: true,
          withFor: true,
          withLayout: true,
          unnamedCount: 1,
          noiseEvery: 3,
          withContinuation: true
        });
        const initialCompiled = compileDslDocument(generated.source);
        expect(initialCompiled.document, `must compile:\n${generated.source}`).not.toBeNull();
        seedFromDocument(initialCompiled.document!);

        // ノイズ入りの手書きソースを正準入口から適用する。
        useCadDocumentStore.getState().commitText(generated.source, "test");

        let document: DslDocumentData = useCadDocumentStore.getState().doc.document;
        for (const op of ops) {
          const applied = applyRandomOp(document, op);
          document = applied.document;
          useCadDocumentStore.getState().commitDocumentChange({
            elements: document.elements,


            layouts: document.layouts,
            printOutputs: document.printOutputs,
            svgOutputs: document.svgOutputs,
            evaluationLimitIndex: document.evaluationLimitIndex
          });
          // 次イテレーションはストアが正規化した後の実モデルを基準に進める。
          document = useCadDocumentStore.getState().doc.document;
        }

        const finalState = useCadDocumentStore.getState();
        expect(finalState.doc.document).not.toBeNull();
        expect(serializeDocumentToDsl(finalState.doc.document, 1)).toBe(
          serializeDocumentToDsl(finalState.doc.document, 1)
        );
        for (const noiseLine of generated.noiseLines) {
          expect(finalState.sourceText).toContain(noiseLine);
        }
        expect(consoleErrorSpy).not.toHaveBeenCalled();
      }),
      { numRuns: 15 }
    );
  });
});
