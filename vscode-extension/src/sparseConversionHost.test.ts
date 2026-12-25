import type * as vscode from "vscode";
import { expect, it, vi } from "vitest";
import { commandHandlerFor, mocks } from "./extensionTestFixture";
import { setupNative } from "./extensionReferencePickNativeFixture";
import * as evaluation from "../../src/geometry/evaluate";
import { evaluationPayloadToResult } from "../../src/geometry/evaluationPayload";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import * as native from "../../src/node/nativeRuntimePublication";

const coordinate = "coordinate(x:Base#x+3,y:Base#y+4)";
const offset = "offset(from: Base, dx:3,dy:4)";
const drawable = "point Subject=" + coordinate;
const constant = "const Subject: point=" + coordinate;
const shifted = "point Subject=" + offset;

function fixture(mode: string): string {
  if (mode === "local") return fixture("selected").replace("point Base=", `module Local(x:number){
  point Tip=coordinate(x:x,y:1)
  export {Tip}
}
for i in range(min:0,max:1,step:1){
  const instance Call=Local(x:i)
  point LocalReader=coordinate(x:if(i==1){Call.Tip#x}else{4},y:0)
}
point Base=`);
  const ordinary = mode === "ordinary";
  const reverse = mode === "reverse";
  const body =
    mode === "frame"
      ? `
  for i in range(min:0,max:2,step:1){
    point P=coordinate(x:if(i==1){good}else{bad},y:i)
  }
  const Len:number=P[1]#x`
      : `
  line A=segment(start:(0,0),end:(good,0))
  line B=segment(start:(0,0),end:(bad,0))
  const Selected:path[]=[A,B]
  const idx:number=if(flag){0}else{1}
  const Len:number=Selected[idx]#length`;
  return `nui 1
point Control=coordinate(x:${reverse ? -1 : 1},y:0)
const Choose:boolean=Control#x>0
module M(flag:boolean,good:number,bad:number){${body}
  export {Len}
}
${ordinary ? "" : "const "}instance I=M(flag:Choose,good:${reverse ? "1/0" : 3},bad:${reverse ? 7 : ordinary ? 9 : "1/0"})
point Reader=coordinate(x:I.Len,y:0)
point Base=coordinate(x:10,y:20)
${drawable}
point Check=offset(from:Subject,dx:1,dy:2)
`;
}

it.each(["selected", "local", "reverse", "frame", "ordinary", "stale", "failure", "detached"])(
  "#2941 registered sparse conversion %s",
  async (mode) => {
    const source = fixture(mode);
    await setupNative(
      source,
      source.indexOf("Subject"),
      "Subject",
      async ({ doc, editor, currentCompleted, rust, undo, redo }) => {
        const read = doc.getText.bind(doc);
        doc.getText = (range?: vscode.Range) => {
          const text = read();
          return range ? text.slice(doc.offsetAt(range.start), doc.offsetAt(range.end)) : text;
        };
        mocks.activeTextEditor = editor;
        mocks.activeTabInput = new mocks.TabInputText(doc.uri);
        function select() {
          const caret = doc.positionAt(doc.getText().indexOf("Subject"));
          Object.assign(editor.selection, { anchor: caret, active: caret, start: caret, end: caret, isEmpty: true });
          editor.selections = [editor.selection];
        }
        async function observe(text: string) {
          expect(doc.getText(), JSON.stringify(mocks.showWarningMessage.mock.calls)).toBe(text);
          const compiled = await currentCompleted(text);
          const result = evaluationPayloadToResult(
            await rust.evaluate(
              compiled.document.elements,
              buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })
            )
          );
          expect(result.errors).toEqual([]);
          expect(result.geometryValueErrors ?? []).toEqual([]);
          const rows = [...result.computedGeometry.values()];
          expect(rows.find((row) => row.name === "Reader")).toMatchObject({ x: mode === "reverse" ? 7 : 3, y: 0 });
          expect(rows.find((row) => row.name === "Check")).toMatchObject({ x: 14, y: 26 });
          expect(rows.filter((row) => row.name === "Subject")).toHaveLength(text.includes(constant) ? 0 : 1);
          const hidden = rows.filter((row) => result.calculationOnlyElementIds?.has(row.elementId));
          if (mode === "local") {
            expect(rows.filter(row => row.name.endsWith(" LocalReader"))).toMatchObject([{ x: 4 }, { x: 1 }]);
            expect(hidden.filter(row => row.kind === "point")).toMatchObject([{ name: "[i=1] Tip", x: 1 }]);
            expect(result.instanceBaseGeometry?.size).toBe(1);
          }
          expect(hidden.filter(row => mode !== "local" || row.kind !== "point").map((row) => row.name)).toEqual(
            mode === "ordinary" ? [] : [mode === "frame" ? "[i=1] P" : mode === "reverse" ? "B" : "A"]
          );
          for (const row of hidden) expect(result.effectiveVisibleElementIds?.has(row.elementId)).toBe(false);
          if (mode === "frame") {
            expect(result.forGroupGeneratedRows).toHaveLength(3);
            expect(result.forGroupGeneratedRows?.[1]?.generatedElementId).toBe(hidden[0]!.elementId);
            expect(hidden[0]).toMatchObject({ x: 3, y: 1 });
          } else
            expect(rows.filter((row) => row.kind === "line").map((row) => row.name)).toEqual(
              mode === "ordinary" ? ["A", "B"] : [mode === "reverse" ? "B" : "A"]
            );
        }
        await observe(source);
        const process = mocks.actualNativeRustProcess!;
        const send = process.request.bind(process);
        const request = vi.spyOn(process, "request");
        const schedule = vi.spyOn(native, "verifiedNativeScheduleForPayload");
        const reference = vi.spyOn(evaluation, "evaluateElements");
        try {
          if (mode === "stale" || mode === "failure" || mode === "detached") {
            // Interrupt only the candidate request, after a real before-frame proof.
            request.mockImplementationOnce(send).mockImplementationOnce(async (input) => {
              if (mode === "failure") throw Error("native transport failure");
              const payload = await send(input);
              if (mode === "detached") return structuredClone(payload);
              doc.version++;
              return payload;
            });
            select();
            const command = mode === "detached" ? "convertPointToXYOffset" : "convertGeometryToConst";
            await commandHandlerFor("nuinuiCAD." + command)!();
            expect(request).toHaveBeenCalledTimes(2);
            expect(schedule.mock.results[0]?.value?.status).toBe("complete");
            if (mode === "detached") expect(schedule.mock.results.at(-1)?.value).toBeUndefined();
            expect(doc.getText()).toBe(source);
            expect(editor.edit).not.toHaveBeenCalled();
            return;
          }
          async function convert(command: string, expected: string, point: boolean) {
            const before = doc.getText();
            const writes = editor.edit.mock.calls.length;
            select();
            request.mockClear();
            schedule.mockClear();
            reference.mockClear();
            await commandHandlerFor("nuinuiCAD." + command)!();
            expect(request).toHaveBeenCalledTimes(2);
            expect(reference).toHaveBeenCalledTimes(point ? 2 : 0);
            // Both frames must be observed and then rechecked against the same live request.
            if (mode !== "ordinary") {
              for (const [index, [input]] of request.mock.calls.entries()) {
                const payload = await request.mock.results[index]!.value;
                const reads = schedule.mock.calls.flatMap(([owner, observed, result], i) =>
                  owner === process && observed === input && result === payload ? [schedule.mock.results[i]!.value] : []
                );
                expect(reads).toHaveLength(2);
                for (const receipt of reads) {
                  expect(receipt?.status).toBe("complete");
                  expect(receipt?.events).toContainEqual(
                    expect.objectContaining({
                      kind: "moduleDemand",
                      ordinal: mode === "frame" ? 1 : null,
                      selection: mode === "frame" ? "then" : mode === "reverse" ? "1" : "0"
                    })
                  );
                }
              }
            }
            await observe(expected);
            expect(editor.edit).toHaveBeenCalledTimes(writes + 1);
            await undo();
            await observe(before);
            await redo();
            await observe(expected);
          }
          await convert("convertGeometryToConst", source.replace(drawable, constant), false);
          await convert("convertConstToDrawableGeometry", source, false);
          await convert("convertPointToXYOffset", source.replace(drawable, shifted), true);
          await convert(
            "convertPointToCoordinate",
            source.replace(coordinate, "coordinate( x:Base#x + 3,y:Base#y + 4)"),
            true
          );
        } finally {
          reference.mockRestore();
          schedule.mockRestore();
          request.mockRestore();
        }
      },
      undefined,
      undefined,
      undefined,
      undefined,
      { namespaceTransition: true, nativeTransition: true, multipleReplacements: true }
    );
  },
  60000
);

it("#2941 registered inspection and Reveal request omitted members without writing Source", async () => {
  // A materialized saved call supplies the current graph required by Module body Reveal.
  const source = `nui 1
import "./lib.nui" as lib
instance Foreign=lib::Mark()
module M(x:number,bad:number){
 const Size:number=x+2
 point Extra=coordinate(x:x+4,y:8)
 point Broken=coordinate(x:bad,y:0)
 export {Size,Extra,Broken}
}
const instance I=M(x:3,bad:1/0)
point Reader=coordinate(x:8,y:0)`;
  await setupNative(
    source,
    source.indexOf("Size"),
    "Size",
    async ({ doc, editor, currentCompleted, rust, replies }) => {
      mocks.activeTextEditor = editor;
      mocks.activeTabInput = new mocks.TabInputText(doc.uri);
      function select(name: string) {
        const caret = doc.positionAt(source.indexOf(name) + 1);
        Object.assign(editor.selection, { anchor: caret, active: caret, start: caret, end: caret, isEmpty: true });
        editor.selections = [editor.selection];
      }
      const ordinary = async () => {
        const compiled = await currentCompleted(source);
        const result = evaluationPayloadToResult(
          await rust.evaluate(
            compiled.document.elements,
            buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })
          )
        );
        expect(result.errors).toEqual([]);
        const rows = [...result.computedGeometry.values()];
        expect(rows.find((row) => row.name === "Reader")).toMatchObject({ x: 8, y: 0 });
        expect(rows.filter((row) => row.name === "Extra" || row.name === "Broken")).toEqual([]);
        return result.computedGeometry;
      };
      const before = await ordinary();
      const disposable = () => ({ dispose: () => undefined });
      const picker = {
        items: [] as readonly vscode.QuickPickItem[],
        selectedItems: [] as readonly vscode.QuickPickItem[],
        accept: undefined as (() => unknown) | undefined,
        show: () => undefined,
        hide: () => undefined,
        dispose: () => undefined,
        onDidAccept(listener: () => unknown) {
          picker.accept = listener;
          return disposable();
        },
        onDidHide: disposable
      };
      mocks.createEvaluationResultPicker = () => picker as unknown as vscode.QuickPick<vscode.QuickPickItem>;
      select("Size");
      await commandHandlerFor("nuinuiCAD.showEvaluationResult")!();
      expect(picker.items, JSON.stringify(picker.items)).toMatchObject([{ label: "5", description: "= x+2" }]);
      picker.selectedItems = [picker.items[0]!];
      await picker.accept!();
      expect(mocks.writeReferenceClipboard).toHaveBeenCalledExactlyOnceWith("5");
      select("Extra");
      await commandHandlerFor("nuinuiCAD.revealInCanvas")!();

      await vi.waitFor(
        () =>
          expect(
            replies().find((row) => row.type === "canvasNavigationRequest"),
            JSON.stringify([
              mocks.showWarningMessage.mock.calls,
              mocks.showErrorMessage.mock.calls,
              mocks.showInformationMessage.mock.calls
            ])
          ).toMatchObject({
            type: "canvasNavigationRequest",
            documentVersion: doc.version,
            calculationOnlyReveal: { kind: "point", point: { x: 7, y: 8 } }
          }),
        { timeout: 3000 }
      );
      expect(doc.getText()).toBe(source);
      expect(await ordinary()).toEqual(before);
      expect(editor.edit).not.toHaveBeenCalled();
    },
    undefined,
    undefined,
    undefined,
    undefined,
    { namespaceTransition: true, nativeTransition: true }
  );
}, 20000);
