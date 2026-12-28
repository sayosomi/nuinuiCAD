import { mocks } from "./extensionTestFixture";
import { describe, expect, it } from "vitest";
import { setupNative } from "./extensionReferencePickNativeFixture";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import { evaluationPayloadToResult } from "../../src/geometry/evaluationPayload";

const drawing = `nui 1
point Start = coordinate(x: -36, y: 0)
point End = coordinate(x: 36, y: 0)
line Base = segment(start: Start, end: End)
arc Rim = arc(center: (0, 0), radius: 36, start: 0, end: 180)
`;
const pouch =
  drawing +
  `const Pressure: number = 180
fabric Cloth(weftDeg:0, weftStiffness:48, warpStiffness:75, shearStiffness:25, bend:0.00003, densityKgM2:0.3, roughness:0.84)
panel Pocket(outline: [bottom: Base, top: Rim], marks: [tip: End])
assembly Pouch(fabric: Cloth, front: Front) {
  piece Front(panel: Pocket)
  piece Back(panel: Pocket)
  sew Bottom(a: [Front.bottom], b: [Back.bottom])
  sew Top(a: [reverse(Front.top)], b: [Back.top], match: [(Front.tip, Back.tip)])
  chamber Body(parts: [Front, Back], pressurePa: Pressure)
}`;

describe("sewing reference pick", () => {
  it.each([
    ["outline", "bottom: ", "Base", "Base"],
    ["mark", "tip: ", "End", "End"],
    ["cut", "reverse(", "Front.top", "Rim"],
    ["pair", "match: [(", "Front.tip", "End"],
  ])(
    "writes just the %s leaf through native Pick",
    async (_, prefix, expected, base) => {
      const source = pouch.replace(prefix + expected, prefix + "<?>");
      const from = source.indexOf("<?>");
      await setupNative(
        source,
        from,
        "<?>",
        async ({
          doc,
          runAndWaitForPickStart,
          emit,
          patches,
          pickListenerCount,
          waitForPickRetirement,
          currentCompleted,
          rust,
          undo,
          redo,
        }) => {
          mocks.showQuickPick.mockImplementation(async (items) => items.find((s: string) => s === expected));
          const idle = pickListenerCount(),
            request = await runAndWaitForPickStart();
          const result = request.graphSnapshot!.result;
          const chosen = result.candidateReferences.find((ref) => ref.base === base && !ref.pointKey);
          expect(chosen, result.candidateReferences.map((r) => r.base).join(",")).toBeDefined();
          const retired = waitForPickRetirement(idle);
          await emit(result);
          const confirm = { ...result, status: "confirmed", resultKind: "geometry", references: [chosen] };
          await emit(confirm);
          await retired;
          await emit(confirm);
          expect(doc.getText(), JSON.stringify(mocks.showErrorMessage.mock.calls)).toBe(pouch);
          expect(patches).toEqual([{ from, to: from + 3, text: expected }]);
          const compiled = await currentCompleted(pouch);
          const result2 = evaluationPayloadToResult(
            await rust.evaluate(
              compiled.document.elements,
              buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })
            )
          );
          expect(result2.errors).toEqual([]);
          await undo();
          expect(doc.getText()).toBe(source);
          await redo();
          expect(doc.getText()).toBe(pouch);
        },
        undefined,
        undefined,
        undefined,
        undefined,
        { nativeTransition: true }
      );
    },
    60000
  );
  it("picks the pressure constant without a drawing candidate", async () => {
    const source = pouch.replace("pressurePa: Pressure", "pressurePa: <?>");
    await setupNative(
      source,
      source.indexOf("<?>"),
      "<?>",
      async ({ doc, run }) => {
        mocks.showQuickPick.mockImplementation(async (items) =>
          items.find((s: { label: string }) => s.label === "Pressure")
        );
        await run();
        expect(doc.getText(), JSON.stringify(mocks.showErrorMessage.mock.calls)).toBe(pouch);
      },
      undefined,
      undefined,
      undefined,
      undefined,
      { nativeTransition: true }
    );
  }, 60000);
});

const library = `nui 1
export fabric Linen(weftDeg:0, weftStiffness:48, warpStiffness:75, shearStiffness:25, bend:0.00003, densityKgM2:0.3, roughness:0.84)
export module Shape() {
  line Private = segment(start: (0,0),end: (8,0))
  line Visible = segment(start: (0,0),end: (0,8))
  panel Inside(outline: [base: Private, rim: Visible])
  export { cut: Inside, side: Visible }
}`;
const imported = 'nui 1\nimport "./lib.nui" as lib\ninstance Left = lib::Shape()\ninstance Right = lib::Shape()\n';
describe("sewing reference pick authority", () => {
  it.each([
    [
      "same Module",
      "nui 1\nmodule Shape() {\n" +
        drawing.slice(6) +
        "panel Pocket(outline: [bottom: <?>, top: Rim])\nexport { Pocket }\n}\ninstance Item = Shape()",
      "Base",
    ],
    ["symmetry endpoint", drawing + "panel Half(symmetry: [<?>, End], outline: [top: Rim])", "Base#start"],
    [
      "namespace",
      "nui 1\nnamespace Shape {\n" + drawing.slice(6) + "}\npanel Pocket(outline: [top: <?>])",
      "Shape::Rim",
    ],
    ["saved instance", imported + "panel Pocket(outline: [a: <?>])", "Right.side"],
    [
      "multiple holes",
      pouch.replace("bottom: Base", "bottom: <?>").replace("Front.top", "<?>").replace("Back.top", "<?>"),
      "Rim",
    ],
    [
      "saved seam",
      imported + pouch.slice(6).replace("bottom: Base", "bottom: <?>").replace("Front.top", "<?>"),
      "Base",
    ],
    ["occupied", drawing + "panel Pocket(outline: [bottom: Base])", "Rim"],
  ])(
    "applies the exact %s reference",
    async (label, source, expected) => {
      const old = label === "occupied" ? "Base" : "<?>";
      const from = old === "Base" ? source.lastIndexOf(old) : source.indexOf(old);
      await setupNative(
        source,
        from,
        old,
        async ({ runAndWaitForPickStart, emit, doc, pickListenerCount, emitAndWaitForPickRetirement }) => {
          const idle = pickListenerCount(),
            request = await runAndWaitForPickStart();
          const result = request.graphSnapshot!.result;
          const { referencePickAuthoredText } = await import("../../src/vscode/referencePickProtocol");
          const names = result.candidateReferences.map((ref) => referencePickAuthoredText(ref));
          if (label === "saved instance") expect(names.join(" ")).not.toContain("Private");
          const chosen = result.candidateReferences[names.indexOf(expected)];
          expect(chosen, names.join(",")).toBeDefined();
          await emit(result);
          await emitAndWaitForPickRetirement(idle, {
            ...result,
            status: "confirmed",
            resultKind: "geometry",
            references: [chosen],
          });
          expect(doc.getText(), JSON.stringify(mocks.showErrorMessage.mock.calls)).toBe(
            source.slice(0, from) + expected + source.slice(from + old.length)
          );
        },
        undefined,
        undefined,
        library,
        undefined,
        { nativeTransition: true, namespaceTransition: true }
      );
    },
    60000
  );

  it.each(["cancel", "stale", "forged", "retired"] as const)(
    "does not edit on %s confirmation",
    async (mode) => {
      const source = pouch.replace("Front.top", "<?>");
      await setupNative(
        source,
        source.indexOf("<?>"),
        "<?>",
        async ({
          doc,
          runAndWaitForPickStart,
          emit,
          patches,
          pickListenerCount,
          emitAndWaitForPickRetirement,
        }) => {
          const idle = pickListenerCount(),
            request = await runAndWaitForPickStart();
          const result = request.graphSnapshot!.result;
          const chosen = result.candidateReferences.find((ref) => ref.base === "Rim")!;
          expect(chosen).toBeDefined();
          mocks.showQuickPick.mockImplementation(async () => {
            if (mode === "stale") doc.version++;
            if (mode === "retired") mocks.actualNativeRustProcess!.dispose();
            return mode === "cancel" ? undefined : "Front.top";
          });
          await emit(result);
          await emitAndWaitForPickRetirement(idle, {
            ...result,
            status: "confirmed",
            resultKind: "geometry",
            references: [mode === "forged" ? { ...chosen, base: "Unknown" } : chosen],
          });
          expect(patches).toEqual([]);
          expect(doc.getText()).toBe(source);
        },
        undefined,
        undefined,
        undefined,
        undefined,
        { nativeTransition: true }
      );
    },
    60000
  );

  it.each([
    ["fabric: Cloth", "lib::Linen"],
    ["panel: Pocket", "Right.cut"],
  ])(
    "selects the public name for %s",
    async (field, expected) => {
      const prefix = field.split(" ")[0] + " ";
      const source = imported + pouch.slice(6).replace(field, prefix + "<?>");
      await setupNative(
        source,
        source.indexOf("<?>"),
        "<?>",
        async ({ run, doc }) => {
          mocks.showQuickPick.mockImplementation(async (items) =>
            items.find((s: { label: string }) => s.label === expected)
          );
          await run();
          expect(
            doc.getText(),
            JSON.stringify([mocks.showQuickPick.mock.calls, mocks.showErrorMessage.mock.calls])
          ).toBe(source.replace("<?>", expected));
        },
        undefined,
        undefined,
        library,
        undefined,
        { nativeTransition: true }
      );
    },
    60000
  );
});

it("refuses a saved fabric whose declaration changed during the chooser", async () => {
  const { writeFile } = await import("node:fs/promises");
  const source = imported + pouch.slice(6).replace("fabric: Cloth", "fabric: <?>");
  await setupNative(
    source,
    source.indexOf("<?>"),
    "<?>",
    async ({ savedPath, run, doc, patches }) => {
      let offered = false;
      mocks.showQuickPick.mockImplementation(async (items) => {
        const item = items.find((s: { label: string }) => s.label === "lib::Linen");
        offered = !!item;
        await writeFile(savedPath, library.replace("Linen", "Other"));
        return item;
      });
      await run();
      expect(offered).toBe(true);
      expect(patches).toEqual([]);
      expect(doc.getText()).toBe(source);
    },
    undefined,
    undefined,
    library,
    undefined,
    { nativeTransition: true }
  );
}, 60000);
