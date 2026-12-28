import { commandHandlerFor, documentFor, editorFor, mocks, setup, testUri } from "./extensionTestFixture";
import type * as vscode from "vscode";
import { expect, inject, it, vi } from "vitest";
import { realpathSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { RustEvaluationProcess } from "../../src/node/rustEvaluationProcess";
import { createVscodeModuleMultiDocumentHost } from "./moduleMultiDocumentHost";

const fabric =
  "fabric Fabric(weftDeg:0, weftStiffness:48, warpStiffness:65, shearStiffness:25, bend:0.00003, densityKgM2:0.3, roughness:0.8)";
const panel = `line Base = segment(start:(-20,0),end:(20,0))
arc Rim = arc(center:(0,0),radius:20,start:0,end:180)
panel Shape(outline:[base:Base, rim:Rim])`;
const assembly = (name: string, pressure: number, material = "Fabric", shape = "Shape") =>
  `assembly ${name}(fabric:${material},front:Front) {
  piece Front(panel:${shape})
  piece Back(panel:${shape})
  sew Bottom(a:[Front.base],b:[Back.base])
  sew Top(a:[Front.rim],b:[Back.rim])
  chamber Main(parts:[Front,Back],pressurePa:${pressure})
}`;
const local = ["nui 1", fabric, panel, assembly("First", 135)].join("\n");
const library = `nui 1
export ${fabric}
export module Cut() {
  ${panel.replaceAll("\n", "\n  ")}
  export { Shape }
}`;
const imported = `nui 1
import "./cut.nui" as lib
instance A = lib::Cut()
${assembly("Single", 180, "lib::Fabric", "A.Shape")}`;

async function run(
  source: string,
  action: (ctx: {
    folder: string;
    target: string;
    invoke: () => Promise<void>;
    doc: ReturnType<typeof documentFor>;
  }) => Promise<void>
) {
  const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-sewing-"));
  const file = join(folder, "root.nui"),
    target = join(folder, "model.sewing.json");
  const doc = documentFor(file, "file://" + file, source);
  doc.languageId = "nui";
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string") throw Error("Missing native evaluator");
  const native = new RustEvaluationProcess(binary);
  const host = createVscodeModuleMultiDocumentHost();
  try {
    await writeFile(file, source);
    await writeFile(join(folder, "cut.nui"), library);
    mocks.actualNativeRustProcess = native;
    setup(false, editorFor(doc), [doc], undefined, () => host.start());
    if (source.includes("import ")) {
      const snapshot = await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument);
      expect(snapshot?.compiled.document, JSON.stringify(snapshot?.compiled.diagnostics)).toBeTruthy();
    }
    const command = commandHandlerFor("nuinuiCAD.exportSewingJson");
    expect(command).toBeTypeOf("function");
    expect(mocks.showSaveDialog).not.toHaveBeenCalled();
    mocks.showSaveDialog.mockResolvedValue(testUri("file://" + target, target, "file"));
    await action({
      folder,
      target,
      doc,
      invoke: async () => {
        await command!();
      }
    });
  } finally {
    host.dispose();
    native.dispose();
    mocks.actualNativeRustProcess = undefined;
    vi.unstubAllGlobals();
    await rm(folder, { recursive: true, force: true });
  }
}

it.each([local, imported])("exports a saved source via the registered command and real Rust", async (source) => {
  await run(source, async ({ invoke, target }) => {
    await invoke();
    expect(mocks.showErrorMessage.mock.calls).toEqual([]);
    expect(mocks.showQuickPick).not.toHaveBeenCalled();
    expect(mocks.showSaveDialog).toHaveBeenCalledTimes(1);
    const data = JSON.parse(await readFile(target, "utf8"));
    expect(data.pieces.Front.outline[1].lengthMm).toBeCloseTo(20 * Math.PI, 7);
    expect(data.chambers.Main.pressurePa).toBe(source === local ? 135 : 180);
    expect(Object.keys(data.seams)).toEqual(["Bottom", "Top"]);
  });
});
it("asks which assembly to export and saves only the selected one", async () => {
  await run(local + "\n" + assembly("Second", 208), async ({ invoke, target }) => {
    mocks.showQuickPick.mockResolvedValue("Second");
    await invoke();
    expect(mocks.showQuickPick.mock.calls[0][0]).toEqual(["First", "Second"]);
    expect(JSON.parse(await readFile(target, "utf8"))).toMatchObject({
      name: "Second",
      chambers: { Main: { pressurePa: 208 } }
    });
  });
});
it("explains a missing assembly without opening a save dialog", async () => {
  await run("nui 1\n" + panel, async ({ invoke }) => {
    await invoke();
    expect(mocks.showErrorMessage.mock.calls.flat().join(" ")).toMatch(/assembly/);
    expect(mocks.showSaveDialog).not.toHaveBeenCalled();
  });
});
it.each(["cancel", "root", "dependency", "dirty"])("keeps the previous output on %s", async (reason) => {
  await run(imported, async ({ invoke, folder, target, doc }) => {
    await writeFile(target, "untouched");
    mocks.showSaveDialog.mockImplementation(async () => {
      if (reason === "cancel") return;
      if (reason === "dependency") await writeFile(join(folder, "cut.nui"), library.replace("48", "51"));
      if (reason === "root") await writeFile(doc.fileName, imported.replace("180", "200"));
      if (reason === "dirty") doc.isDirty = true;
      return testUri("file://" + target, target, "file");
    });
    await invoke();
    expect(mocks.showSaveDialog).toHaveBeenCalledTimes(1);
    if (reason !== "cancel") expect(mocks.showErrorMessage).toHaveBeenCalled();
    expect(await readFile(target, "utf8")).toBe("untouched");
  });
});

it("embeds only selected artwork as a PNG and preserves the panel coordinates", async () => {
  const art = `layer color
namespace Art {
  line Slash in color = segment(start:(-8,5),end:(-5,10))
}
group Paint = Art::*
`;
  const text = local
    .replace("assembly First", art + "assembly First")
    .replace("  chamber Main", "  texture ArtFront(target:Front,source:Paint,layers:[all color])\n  chamber Main");
  await run(text, async ({ invoke, target }) => {
    vi.stubGlobal(
      "__NUI_RESVG_WASM__",
      (await readFile("node_modules/@resvg/resvg-wasm/index_bg.wasm")).toString("base64")
    );
    await invoke();
    expect(mocks.showErrorMessage.mock.calls).toEqual([]);
    const data = JSON.parse(await readFile(target, "utf8"));
    expect(data.pieces.Front.texture).toMatchObject({
      image: "ArtFront",
      side: "outside",
      originMm: [-21, -1],
      uMm: [42, 0],
      vMm: [0, 22]
    });
    expect(data.pieces.Back.texture).toBeUndefined();
    expect(Buffer.from(data.images.ArtFront.dataBase64, "base64").subarray(0, 8).toString("hex")).toBe(
      "89504e470d0a1a0a"
    );
  });
});
