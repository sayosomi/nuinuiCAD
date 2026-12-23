import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import type { CadElement } from "../types/geometry";
import { dslTextForElements, parseDslSnapshot } from "@nuinuicad/nui-language";
import { applyDrawingModifierBatchAssignment } from "@nuinuicad/nui-language/document";
import { initialCadDocumentState, useCadDocumentStore } from "./cadDocumentStore";

const onePointSource = () => dslTextForElements([
  { id: "a", name: "A", type: "freePoint", activity: "visible", x: 0, y: 0 }
]);

const twoPointSource = () => dslTextForElements([
  { id: "a", name: "A", type: "freePoint", activity: "visible", x: 0, y: 0 },
  { id: "b", name: "B", type: "freePoint", activity: "visible", x: 1, y: 1 }
]);

const disabledA = dslTextForElements([
  { id: "a", name: "A", type: "freePoint", activity: "disabled", enabled: false, visible: true, x: 0, y: 0 }
]);
// commitDocumentChangeが発行する差し替え行は、その文単独のシリアライズ結果と
// 一致するはず(要素の並び全体を書き直すわけではないため)。v2正準形の
// construction callは複数物理行になるため、statement全体(nuiヘッダ以降の
// 全行)を切り出す。置き換え元(A単独, 評価する状態)の行数は置き換え先
// (enabled: false が増えた分)より短いため、範囲(endLine)とreplacementLines
// は別々の文書から算出する。
const disabledALines = disabledA.split("\n").slice(1);
const enabledALineCount = twoPointSource().split("\n").findIndex((line) => line.startsWith("point B")) - 1;

describe("cadDocumentStore source updates", () => {
  beforeEach(() => {
    useCadDocumentStore.setState(initialCadDocumentState());
  });

  it("keeps exact-current compiler revisions through the #1503 fatal recovery witness", () => {
    const sources = [0, 1, 2, 3].map(index =>
      readFileSync(`test/fixtures/issue-1503/R1-${index}.nui`, "utf8"));
    useCadDocumentStore.getState().commitText(sources[0], "editor");
    const initial = useCadDocumentStore.getState();
    for (const index of [1, 2, 3]) {
      useCadDocumentStore.getState().commitText(sources[index], "editor");
      const state = useCadDocumentStore.getState();
      expect(state.currentSourceRevision).toBe(initial.currentSourceRevision + index);
      if (index < 3) {
        expect(state.doc).toBe(initial.doc);
        expect(state.compiledDocumentRevision).toBe(initial.compiledDocumentRevision);
        expect(state.diagnostics.some(d => d.code === "unclosed-call")).toBe(true);
        for (const diagnostic of state.diagnostics) {
          expect(diagnostic.physicalSpan?.sourceRevision ?? diagnostic.sourceRevision).toBe(state.currentSourceRevision);
        }
      } else {
        expect(state.docText).toBe(sources[0]);
        expect(state.diagnostics).toEqual([]);
        expect(state.doc.statementMap.sourceRevision).toBe(state.currentSourceRevision);
      }
    }
  });

  it("notifies synchronous subscribers about every source revision in order", () => {
    const received: Array<{ revision: number; kind: string }> = [];
    const unsubscribe = useCadDocumentStore.subscribe((state, previous) => {
      if (state.sourceRevision !== previous.sourceRevision) {
        received.push({ revision: state.sourceRevision, kind: state.sourceUpdate.kind });
      }
    });

    useCadDocumentStore.getState().commitText(onePointSource(), "editor");
    const changed = useCadDocumentStore.getState().elements.map((element) =>
      element.name === "A" ? ({ ...element, activity: "disabled", enabled: false, visible: true } as CadElement) : element
    );
    useCadDocumentStore.getState().commitDocumentChange({ elements: changed });
    useCadDocumentStore.getState().undo();
    unsubscribe();

    expect(received).toEqual([
      { revision: 1, kind: "editor" },
      { revision: 2, kind: "model-patch" },
      { revision: 3, kind: "reset" }
    ]);
  });

  it("publishes the actual model bridge LineSplice rather than a full source replacement", () => {
    useCadDocumentStore.getState().commitText(twoPointSource(), "test");
    const changed = useCadDocumentStore.getState().elements.map((element) =>
      element.name === "A" ? ({ ...element, activity: "disabled", enabled: false, visible: true } as CadElement) : element
    );
    useCadDocumentStore.getState().commitDocumentChange({ elements: changed });
    const update = useCadDocumentStore.getState().sourceUpdate;
    expect(update.kind).toBe("model-patch");
    if (update.kind !== "model-patch") throw new Error("expected model patch");
    expect(update.splices).toEqual([{ startLine: 2, endLine: 1 + enabledALineCount, replacementLines: disabledALines }]);
  });

  it("uses reset metadata for direct text, document replacement, and history restoration", () => {
    useCadDocumentStore.getState().commitText(onePointSource(), "test");
    expect(useCadDocumentStore.getState().sourceUpdate.kind).toBe("reset");
    useCadDocumentStore.getState().undo();
    expect(useCadDocumentStore.getState().sourceUpdate.kind).toBe("reset");
  });

  it("commitLineSplices tags model-patch (not reset) with the given splices, in one Undo step", () => {
    const source = ["nui 1", "const base: number = 1", "const derived: number = base"].join("\n");
    useCadDocumentStore.getState().commitText(source, "test");
    const pastLength = useCadDocumentStore.getState().past.length;

    const result = useCadDocumentStore.getState().commitLineSplices([
      { startLine: 2, endLine: 2, replacementLines: ["const renamed: number = 1"] },
      { startLine: 3, endLine: 3, replacementLines: ["const derived: number = renamed"] }
    ]);

    expect(result).toEqual({ status: "applied" });
    expect(useCadDocumentStore.getState().sourceText).toBe(
      ["nui 1", "const renamed: number = 1", "const derived: number = renamed"].join("\n")
    );
    const update = useCadDocumentStore.getState().sourceUpdate;
    expect(update.kind).toBe("model-patch");
    if (update.kind !== "model-patch") throw new Error("expected model patch");
    expect(update.splices).toEqual([
      { startLine: 2, endLine: 2, replacementLines: ["const renamed: number = 1"] },
      { startLine: 3, endLine: 3, replacementLines: ["const derived: number = renamed"] }
    ]);
    expect(useCadDocumentStore.getState().past.length).toBe(pastLength + 1);
  });

  it("applies anonymous Style edits in one Source history step (#1715)", () => {
    const source = ["nui 1", "style Guide {", "  width: 2px,", "}",
      "group {", "  point = coordinate(x: 0, y: 0) // preserve", "}", "point Named = coordinate(x: 4, y: 0)"
    ].join("\n");
    useCadDocumentStore.getState().commitText(source, "editor");
    const before = useCadDocumentStore.getState();
    const snapshot = { normalizedSource: before.sourceText, sourceRevision: before.currentSourceRevision };
    const parsed = parseDslSnapshot(snapshot);
    const targets = parsed.statements.flatMap((statement, sourceStatementIndex) =>
      [5, 6, 8].includes(statement.line) ? [{ sourceStatementIndex, sourceRevision: snapshot.sourceRevision }] : []
    );
    let writes = 0;
    const apply = () => applyDrawingModifierBatchAssignment({
      source: snapshot, parsed, targets, operation: { kind: "add", modifierName: "Guide" }
    }, splices => {
      expect(useCadDocumentStore.getState().sourceText).toBe(snapshot.normalizedSource);
      writes++;
      expect(useCadDocumentStore.getState().commitLineSplices(splices)).toEqual({ status: "applied" });
    });
    expect(targets).toHaveLength(3);
    expect(apply().ok).toBe(true);
    const edited = useCadDocumentStore.getState();
    expect(writes).toBe(1);
    expect(edited.past).toHaveLength(before.past.length + 1);
    expect(edited.sourceText).toBe(source.replace("group {", "namespace [Guide] {")
      .replace("point =", "point [Guide] =").replace("point Named =", "point Named [Guide] ="));
    expect(edited.diagnostics).toEqual([]);
    edited.undo();
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    useCadDocumentStore.getState().redo();
    expect(useCadDocumentStore.getState().sourceText).toBe(edited.sourceText);
  });

  it("undoes and redoes a named-instance Style batch as one exact Source edit", () => {
    const source = [
      "nui 1", "layer Finished", "module Shape() {",
      "  line Edge = segment(start: (0, 0), end: (10, 0))", "}",
      "namespace G {", "  style Ink {", "    width: 2px,", "  }",
      "  instance First(enabled: true) in Finished = Shape() // keep",
      "  instance Second = Shape()", "}"
    ].join("\n");
    useCadDocumentStore.getState().commitText(source, "editor");
    const before = useCadDocumentStore.getState();
    const snapshot = { normalizedSource: before.sourceText, sourceRevision: before.currentSourceRevision };
    const parsed = parseDslSnapshot(snapshot);
    const targets = parsed.statements.flatMap((statement, sourceStatementIndex) => statement.kind === "moduleInstance"
      ? [{ sourceStatementIndex, sourceRevision: snapshot.sourceRevision }] : []);
    let writes = 0;
    const result = applyDrawingModifierBatchAssignment({ source: snapshot, parsed, targets, operation: { kind: "add", modifierName: "Ink" } },
      splices => {
        writes++;
        expect(useCadDocumentStore.getState().commitLineSplices(splices)).toEqual({ status: "applied" });
      });
    expect(result.ok).toBe(true);
    expect(writes).toBe(1);
    const after = useCadDocumentStore.getState();
    expect(after.sourceText).toBe(source.replace("First(", "First[Ink](").replace("Second =", "Second[Ink] ="));
    expect(after.diagnostics).toEqual([]);
    expect(after.past).toHaveLength(before.past.length + 1);
    after.undo();
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    useCadDocumentStore.getState().redo();
    expect(useCadDocumentStore.getState().sourceText).toBe(after.sourceText);
  });

  it("commitLineSplices is a noop when the given splices produce identical text", () => {
    const source = ["nui 1", "const base: number = 1"].join("\n");
    useCadDocumentStore.getState().commitText(source, "test");
    const before = useCadDocumentStore.getState();

    const result = useCadDocumentStore.getState().commitLineSplices([
      { startLine: 2, endLine: 2, replacementLines: ["const base: number = 1"] }
    ]);

    expect(result).toEqual({ status: "noop" });
    expect(useCadDocumentStore.getState().past).toBe(before.past);
    expect(useCadDocumentStore.getState().sourceRevision).toBe(before.sourceRevision);
  });

  it("keeps compiledDocumentRevision independent from sourceRevision while fatal text retains last-good doc", () => {
    const valid1 = onePointSource();
    useCadDocumentStore.getState().commitText(valid1, "editor");
    const valid = useCadDocumentStore.getState();
    const compiledRevision = valid.compiledDocumentRevision;
    const sourceRevision = valid.sourceRevision;

    // 意図的な構文エラー(未閉じ呼び出し)。fatal挙動の検証が目的であり、
    // 生成経由化は不可(不正構文を要素配列で表現できない)。
    useCadDocumentStore.getState().commitText("nui 2\npoint A = coordinate(", "editor");
    const fatal = useCadDocumentStore.getState();
    expect(fatal.sourceRevision).toBe(sourceRevision + 1);
    expect(fatal.compiledDocumentRevision).toBe(compiledRevision);
    expect(fatal.docText).toBe(valid.sourceText);

    useCadDocumentStore.getState().commitText(dslTextForElements([
      { id: "b", name: "B", type: "freePoint", activity: "visible", x: 1, y: 1 }
    ]), "editor");
    expect(useCadDocumentStore.getState().compiledDocumentRevision).toBe(compiledRevision + 1);
  });
});
