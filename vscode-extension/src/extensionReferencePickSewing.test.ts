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

const dartPouch = pouch
  .replace("panel Pocket(", "line Waist = polyline(points:[(0,18),(3,10),(0,3),(-3,10)],closed:true)\npanel Pocket(internal: [fold: Waist], ")
  .replace("  chamber", "  dart Fold(diamond: Front.fold)\n  chamber");

const slitPouch = pouch
  .replace("panel Pocket(", `line Slot = segment(start: (-10, 10), end: (10, 10))
panel FaceCut(outline: [bottom: Base, top: Rim], marks: [tip: End], internal: [cut: Slot])
panel Pocket(`)
  .replace("piece Front(panel: Pocket)", "piece Front(panel: FaceCut)")
  .replace("  chamber", `  piece Tab(panel: Pocket)
  insert Pin(root: Tab.bottom, into: Front.cut, rangeMm: [0, 20])
  free [Tab.top]
  chamber`);

describe("sewing reference pick", () => {
  it.each([
    ["internal insert target", "into: ", "Front.cut", "Slot", slitPouch],
    ["internal path", "fold: ", "Waist", "Waist", dartPouch],
    ["internal member", "diamond: ", "Front.fold", "Waist", dartPouch],
    ["outline", "bottom: ", "Base", "Base"],
    ["mark", "tip: ", "End", "End"],
    ["cut", "reverse(", "Front.top", "Rim"],
    ["pair", "match: [(", "Front.tip", "End"],
  ])(
    "writes just the %s leaf through native Pick",
    async (_, prefix, expected, base, complete = pouch) => {
      const source = complete.replace(prefix + expected, prefix + "<?>");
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
          mocks.showQuickPick.mockImplementation(async (items) =>
            items.find((s: { canvas?: boolean } | string) => typeof s === "string" ? s === expected : s.canvas)
          );
          const idle = pickListenerCount(),
            request = await runAndWaitForPickStart();
          const result = request.graphSnapshot!.result;
          if (prefix === "tip: ") {
            const keys = result.candidateReferences
              .filter((ref) => ref.base === "Rim")
              .map((ref) => ref.pointKey);
            expect(keys).toContain("start");
            expect(keys).toContain("end");
            expect(keys).not.toContain("center");
          }
          const chosen = result.candidateReferences.find((ref) => ref.base === base && !ref.pointKey);
          expect(chosen, result.candidateReferences.map((r) => r.base).join(",")).toBeDefined();
          const retired = waitForPickRetirement(idle);
          await emit(result);
          const confirm = { ...result, status: "confirmed", resultKind: "geometry", references: [chosen] };
          await emit(confirm);
          await retired;
          await emit(confirm);
          expect(doc.getText(), JSON.stringify(mocks.showErrorMessage.mock.calls)).toBe(complete);
          expect(patches).toEqual([{ from, to: from + 3, text: expected }]);
          const compiled = await currentCompleted(complete);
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
          expect(doc.getText()).toBe(complete);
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
  it.each(["all ", ""])(
    "picks a Module-local texture layer with the selector '%s'",
    async (prefix) => {
      const source = pouch
        .replace(
          "assembly Pouch",
          `module Artwork() {
  layer LocalInk
  line Stroke in LocalInk = segment(start: (0,1), end: (8,1))
}
instance Drawing = Artwork()
assembly Pouch`
        )
        .replace(
          "  chamber",
          "  texture Art(target: Front, source: Drawing, layers: [" + prefix + "<?>])\n  chamber"
        );
      await setupNative(
        source,
        source.indexOf("<?>"),
        "<?>",
        async ({ doc, run }) => {
          const expected = prefix ? "LocalInk" : "all LocalInk";
          mocks.showQuickPick.mockImplementation(async (items) =>
            items.find((s: { label: string }) => s.label === expected)
          );
          await run();
          expect(doc.getText(), JSON.stringify(mocks.showErrorMessage.mock.calls)).toBe(
            source.replace("<?>", expected)
          );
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
    ["top: Guide", "Guide"],
    ["tip: Guide#end", "Guide#end"],
    ["reverse(Front.top", "Front.top"],
    ["match: [(Front.tip", "Front.tip"],
  ])(
    "keeps the captured geometry selectable by name at %s",
    async (field, name) => {
      const complete = pouch
        .replace("panel Pocket", "const Guide:path = from(source:Rim)\npanel Pocket")
        .replace("top: Rim", "top: Guide")
        .replace("tip: End", "tip: Guide#end");
      const source = complete.replace(field, field.replace(name, "<?>"));
      await setupNative(
        source,
        source.indexOf("<?>"),
        "<?>",
        async ({ doc, run }) => {
          mocks.showQuickPick.mockImplementation(async (items) =>
            items.find((s: { label: string }) => s.label === name)
          );
          await run();
          expect(doc.getText(), JSON.stringify(mocks.showErrorMessage.mock.calls)).toBe(complete);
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
const imported =
  'nui 1\nimport "./lib.nui" as lib\ninstance Left = lib::Shape()\ninstance Right = lib::Shape()\n';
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

  it.each([
    ["top: Drawing.guide", "Drawing.guide", "captured"],
    ["tip: Drawing.guide#start", "Drawing.guide#start", "captured"],
    ["reverse(Front.top", "Front.top", "captured"],
    ["match: [(Front.tip", "Front.tip", "captured"],
    ["top: Drawing.guide", "Drawing.guide", "calculation-only"],
    ["tip: Drawing.guide#start", "Drawing.guide#start", "calculation-only"],
    ["reverse(Front.top", "Front.top", "calculation-only"],
    ["match: [(Front.tip", "Front.tip", "calculation-only"],
  ])(
    "picks a saved Module's value at %s by public name %s (%s)",
    async (field, name, kind) => {
      const calculated = kind === "calculation-only";
      const saved = `nui 1
export module Shape() {
  arc Private = arc(center: (0,0), radius: 36, start: 0, end: 180)
  const Guide:path = from(source:Private)
  export { guide: ${calculated ? "Private" : "Guide"} }
}`;
      const complete =
        `nui 1
import "./lib.nui" as lib
${calculated ? "const " : ""}instance Drawing = lib::Shape()
` +
        pouch
          .slice(6)
          .replace("start: Start, end: End", "start: Drawing.guide#end, end: Drawing.guide#start")
          .replace("top: Rim", "top: Drawing.guide")
          .replace("tip: End", "tip: Drawing.guide#start");
      const source = complete.replace(field, field.replace(name, "<?>"));
      await setupNative(
        source,
        source.indexOf("<?>"),
        "<?>",
        async ({ doc, run, patches }) => {
          mocks.showQuickPick.mockImplementation(async (items) => {
            const labels = items.map((item: { label: string }) => item.label);
            expect(labels.join(" ")).not.toMatch(/Private|Guide/);
            return items.find((item: { label: string }) => item.label === name);
          });
          await run();
          expect(doc.getText(), JSON.stringify(mocks.showErrorMessage.mock.calls)).toBe(complete);
          expect(patches.map((p) => p.text)).toEqual([name]);
        },
        undefined,
        undefined,
        saved,
        undefined,
        { nativeTransition: true }
      );
    },
    60000
  );

  it("maps a public line to the right saved instance without exposing the hidden line", async () => {
    const source =
      imported +
      pouch
        .slice(6)
        .replace("panel: Pocket", "panel: Left.cut")
        .replace("panel: Pocket", "panel: Right.cut")
        .replace("Front.top", "<?>");
    await setupNative(
      source,
      source.indexOf("<?>"),
      "<?>",
      async ({ doc, runAndWaitForPickStart, emit, pickListenerCount, emitAndWaitForPickRetirement }) => {
        const idle = pickListenerCount();
        mocks.showQuickPick.mockImplementation(async (items) =>
          items.find((s: { canvas: boolean }) => s.canvas)
        );
        const result = (await runAndWaitForPickStart()).graphSnapshot!.result;
        const { referencePickAuthoredText } = await import("../../src/vscode/referencePickProtocol");
        const names = result.candidateReferences.map((ref) => referencePickAuthoredText(ref));
        expect(names).toContain("Left.side");
        expect(names).toContain("Right.side");
        expect(names.join(" ")).not.toContain("Private");
        const picked = result.candidateReferences[names.indexOf("Right.side")];
        await emit(result);
        await emitAndWaitForPickRetirement(idle, {
          ...result,
          status: "confirmed",
          resultKind: "geometry",
          references: [picked],
        });
        expect(doc.getText()).toBe(source.replace("<?>", "Back.rim"));
      },
      undefined,
      undefined,
      library,
      undefined,
      { nativeTransition: true }
    );
  }, 60000);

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

it.each(["pending", "rebuilt"])(
  "refuses a saved fabric changed during the chooser (%s)",
  async (mode) => {
    const { writeFile } = await import("node:fs/promises");
    const source = imported + pouch.slice(6).replace("fabric: Cloth", "fabric: <?>");
    await setupNative(
      source,
      source.indexOf("<?>"),
      "<?>",
      async ({ savedPath, run, doc, patches, host }) => {
        let offered = false;
        mocks.showQuickPick.mockImplementation(async (items) => {
          const item = items.find((s: { label: string }) => s.label === "lib::Linen");
          offered = !!item;
          const vscode = await import("vscode");
          const native = doc as unknown as import("vscode").TextDocument;
          const before = host.diagnosticsStateFor(native);
          if (before.status !== "current" || before.owner !== "multi-document")
            throw Error("Missing start graph");
          await writeFile(savedPath, library.replace("Linen", "Other"));
          if (mode === "rebuilt") {
            const change = mocks.savedFileWatchers[0]?.change;
            if (!change) throw Error("Missing dependency watcher");
            await new Promise<void>((resolve) => {
              const events = host.onDiagnosticsChanged(() => {
                const next = host.diagnosticsStateFor(native);
                if (
                  next.status !== "current" ||
                  next.owner !== "multi-document" ||
                  next.snapshot.graphRevision === before.snapshot.graphRevision
                )
                  return;
                events.dispose();
                resolve();
              });
              change(vscode.Uri.file(savedPath));
            });
          }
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
  },
  60000
);
