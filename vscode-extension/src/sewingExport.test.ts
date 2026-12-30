import { openPanelFor, messageHandlerFor, trackMock, commandHandlerFor, emitDocumentChange, type TestPanel, documentFor, editorFor, mocks, setup, testUri } from "./extensionTestFixture";
import { act, render } from "@testing-library/react";
import { createElement } from "react";
import type { ExtensionToVscodeMessage, VscodeWebviewApi } from "../../src/vscode/protocol";
import { setVscodeWebviewApi, vscodeWebviewApi } from "../../src/vscode/vscodeWebviewApiContext";
import { initialCadDocumentState, useCadDocumentStore } from "../../src/state/cadDocumentStore";
import { initialCadUiState, useCadUiStore } from "../../src/state/cadUiStore";
import type { SeamLengthRow } from "../../src/output/sewingMeasurements";
import { runInNewContext } from "node:vm";
import type * as vscode from "vscode";
import { expect, inject, it, vi } from "vitest";
import { Resvg } from "@resvg/resvg-wasm";
import { readdir } from "node:fs/promises";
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
point Notch = coordinate(x:-10,y:0)
panel Shape(outline:[base:Base, rim:Rim],marks:[notch:Notch])`;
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
export module Cut(offset:number) {
  ${panel.replace("x:-10", "x:offset-10").replaceAll("\n", "\n  ")}
  export { Shape }
}`;
const imported = `nui 1
import "./cut.nui" as lib
instance A = lib::Cut(offset:0)
${assembly("Single", 180, "lib::Fabric", "A.Shape")}`;

async function run<T>(
  source: string,
  action: (ctx: {
    host: ReturnType<typeof createVscodeModuleMultiDocumentHost>;
    folder: string;
    target: string;
    invoke: () => Promise<void>;
    doc: ReturnType<typeof documentFor>;
  }) => Promise<T>,
  savedCut = library
) {
  mocks.showSaveDialog.mockReset();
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
    await writeFile(join(folder, "cut.nui"), savedCut);
    await writeFile(join(folder, "other.nui"), library.replace("48", "51"));
    mocks.actualNativeRustProcess = native;
    setup(false, editorFor(doc), [doc], undefined, () => host.start());
    if (source.includes("import ")) {
      // Wait for the imported graph even when the source is invalid.
      await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument);
      expect(host.diagnosticsStateFor(doc as unknown as vscode.TextDocument).status).toBe("current");
    }
    const command = commandHandlerFor("nuinuiCAD.exportSewingJson");
    expect(command).toBeTypeOf("function");
    expect(mocks.showSaveDialog).not.toHaveBeenCalled();
    mocks.showSaveDialog.mockResolvedValue(testUri("file://" + target, target, "file"));
    return await action({
      host,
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
it("exports both sides of a saved ease example with updated notch stations", async () => {
  const source = await readFile("examples/sewing-ease.nui", "utf8");
  for (const mark of [34, 33]) {
    await run(source.replace("= 34", "= " + mark), async ({ invoke, target }) => {
      await invoke();
      expect(mocks.showErrorMessage.mock.calls).toEqual([]);
      const data = JSON.parse(await readFile(target, "utf8"));
      expect(data).toMatchObject({ version: "0.3", simulation: { profile: "newton-style3d-2" } });
      for (const side of ["L", "R"]) {
        const seam = data.seams["Rim." + side];
        expect(seam).toMatchObject({ ease: "aIntoB", matchMm: [[expect.closeTo(mark, 8), 30]] });
        expect(seam.a.sections[0].reverse).toBe(side === "R");
      }
    });
  }
});

it("reports a reversed ease interval before replacing an existing export", async () => {
  const source = await readFile("examples/sewing-ease.nui", "utf8");
  await run(source.replace("= 55", "= 52").replace("= 34", "= 33"), async ({ invoke, target }) => {
    await writeFile(target, "previous");
    await invoke();
    expect(mocks.showSaveDialog).not.toHaveBeenCalled();
    expect(await readFile(target, "utf8")).toBe("previous");
    expect(mocks.showErrorMessage.mock.calls.flat().join(" ")).toMatch(/Rim.*第2区間.*19\.0000 mm.*20\.0000 mm.*@aIntoB/);
  });
});

it("keeps imported panel marks instance-local and refreshes the saved fabric before a new export", async () => {
  const reference = await run(local, async ({ invoke, target }) => {
    await invoke();
    return JSON.parse(await readFile(target, "utf8")).pieces.Front;
  });
  const source = imported
    .replace("assembly Single", "instance B = lib::Cut(offset:4)\nassembly Single")
    .replace("piece Back(panel:A.Shape)", "piece Back(panel:B.Shape)")
    .replace("sew Bottom(", "sew Bottom(match:[(Front.notch,Back.notch)],toleranceMm:4,");
  await run(source, async ({ invoke, folder, target, host, doc }) => {
    await invoke();
    expect(mocks.showErrorMessage.mock.calls).toEqual([]);
    const original = JSON.parse(await readFile(target, "utf8"));
    const { Front, Back } = original.pieces;
    expect(Front).toEqual({ ...reference, fabric: "lib.Fabric" });
    expect(Front.marks).toEqual({ notch: [-10, 0] });
    expect(Back.marks).toEqual({ notch: [-6, 0] });
    expect(original.seams.Bottom.matchMm).toEqual([[10, 14]]);
    expect(original.fabrics[Front.fabric].weftStiffness).toBe(48);

    await writeFile(join(folder, "cut.nui"), library.replace("48", "55"));
    await invoke();
    expect(mocks.showSaveDialog).toHaveBeenCalledTimes(1);
    expect(mocks.showErrorMessage).toHaveBeenCalledTimes(1);
    expect(JSON.parse(await readFile(target, "utf8"))).toEqual(original);
    expect(await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument)).toBeTruthy();
    await invoke();
    expect(mocks.showSaveDialog).toHaveBeenCalledTimes(2);
    expect(mocks.showErrorMessage).toHaveBeenCalledTimes(1);
    const updated = JSON.parse(await readFile(target, "utf8"));
    expect(updated.fabrics[Front.fabric].weftStiffness).toBe(55);
    expect(updated.pieces).toEqual(original.pieces);
  });
});

it.each([
  ["const Pressure:number=Pressure", "Pressure", "const Pressure:number=135", "const Pressure"],
  ["piece Back(panel:Missing)", "Back", "piece Back(panel:Shape)", "piece Back"],
  ["sew Again(a:[Front.base],b:[Back.base])", "Again", "sew Top(a:[Front.rim],b:[Back.rim])", "sew Again"],
  ["free [Front.rim,Back.rim]", "Front", "sew Top(a:[Front.rim],b:[Back.rim])", "piece Front"]
])("shows a source location for %s and preserves the previous file", async (replacement, owner, before, anchor) => {
  const source = local
    .replace("assembly First", "const Pressure:number=135\nassembly First")
    .replace("pressurePa:135", "pressurePa:Pressure")
    .replace(before, replacement);
  const line = source.split("\n").findIndex(row => row.trim().startsWith(anchor)) + 1;
  await run(source, async ({ invoke, target }) => {
    await writeFile(target, "previous");
    await invoke();
    expect(mocks.showSaveDialog).not.toHaveBeenCalled();
    expect(await readFile(target, "utf8")).toBe("previous");
    const message = mocks.showErrorMessage.mock.calls.flat().join(" ");
    expect(message).toContain(owner);
    expect(message).toContain("root.nui:" + line + ":");
  });
});

it("reports a private panel reference against the importing source", async () => {
  const source = imported.replace("panel:A.Shape", "panel:A.Base");
  await run(source, async ({ invoke }) => {
    await invoke();
    expect(mocks.showSaveDialog).not.toHaveBeenCalled();
    const message = mocks.showErrorMessage.mock.calls.flat().join(" ");
    expect(message).toContain("root.nui:5:");
    expect(message).toContain("A.Base");
  });
});

it("locates a bad assembly reference in the saved dependency before offering to save", async () => {
  const saved = library + `
assembly Broken(
  fabric:Fabric,
  front:Missing,
) {
}`;
  await run(imported, async ({ invoke, target }) => {
    await writeFile(target, "previous");
    await invoke();
    expect(mocks.showSaveDialog).not.toHaveBeenCalled();
    expect(await readFile(target, "utf8")).toBe("previous");
    const message = mocks.showErrorMessage.mock.calls.flat().join(" ");
    expect(message).toContain("cut.nui:12:9 ");
    expect(message).toContain("Missing");
  }, saved);
});

it("rejects a dart-only assembly before opening the save dialog", async () => {
  const disk = `nui 1
${fabric}
arc Upper=arc(center:(0,0),radius:20,start:0,end:180)
arc Lower=arc(center:(0,0),radius:20,start:180,end:360)
panel Disk(outline:[top:Upper,bottom:Lower])
assembly Solo(fabric:Fabric,front:Only) {
  piece Only(panel:Disk)
  dart Fold(left:Only.top,right:Only.bottom)
  chamber Main(parts:[Only],pressurePa:150)
}`;
  await run(disk, async ({ invoke, target }) => {
    await writeFile(target, "previous");
    await invoke();
    expect(mocks.showErrorMessage.mock.calls.flat().join(" ")).toMatch(/6 行目 Solo.*sew/);
    expect(mocks.showSaveDialog).not.toHaveBeenCalled();
    expect(await readFile(target, "utf8")).toBe("previous");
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

it("does not replace a file if saved graph verification is superseded before commit", async () => {
  await run(imported, async ({ invoke, folder, target, host }) => {
    await writeFile(target, "previous");
    let changed = false;
    const verify = host.isSavedGraphSnapshotCurrent.bind(host);
    const check = vi.spyOn(host, "isSavedGraphSnapshotCurrent").mockImplementation(async (...args) => {
      const current = await verify(...args);
      if (!changed && current && (await readdir(folder)).some((n) => n.startsWith(".nui-sewing-"))) {
        await writeFile(join(folder, "cut.nui"), library.replace("48", "82"));
        // The dependency becomes stale after the check completed but before
        // the command resumes. Trigger the host's real invalidation path.
        changed = !(await verify(...args));
      }
      return current;
    });
    try {
      await invoke();
    } finally {
      check.mockRestore();
    }
    expect(changed).toBe(true);
    expect(await readFile(target, "utf8")).toBe("previous");
    expect(mocks.showErrorMessage).toHaveBeenCalled();
    expect((await readdir(folder)).some((n) => n.startsWith(".nui-sewing-"))).toBe(false);
  });
});
const withSecondFabric = imported
  .replace(
    "instance A",
    `import "./other.nui" as second
instance A`
  )
  .replace("piece Back(", "piece Back(fabric:second::Fabric,");
it("keeps same-named fabrics from two libraries distinct", async () => {
  await run(withSecondFabric, async ({ invoke, target }) => {
    await invoke();
    expect(mocks.showErrorMessage.mock.calls).toEqual([]);
    const { fabrics, pieces } = JSON.parse(await readFile(target, "utf8"));
    expect(Object.keys(fabrics)).toHaveLength(2);
    expect(fabrics[pieces.Front.fabric].weftStiffness).toBe(48);
    expect(fabrics[pieces.Back.fabric].weftStiffness).toBe(51);
  });
});
it("shares a fabric reached through two aliases of the same document", async () => {
  await run(withSecondFabric.replace("other.nui", "cut.nui"), async ({ invoke, target }) => {
    await invoke();
    expect(mocks.showErrorMessage.mock.calls).toEqual([]);
    const { fabrics, pieces } = JSON.parse(await readFile(target, "utf8"));
    expect(Object.keys(fabrics)).toHaveLength(1);
    expect(pieces.Front.fabric).toBe(pieces.Back.fabric);
  });
});

const pattern = (rows: string) =>
  local
    .replace(
      "assembly First",
      `layer base
layer detail
style Red {
  color: #ff0000,
  width: 4px,
}
style Blue {
  color: #0000ff,
  width: 4px,
}
namespace Art {
  line Under[Red] in base = segment(start:(-8,10),end:(8,10))
  line Over[Blue] in detail = segment(start:(0,5),end:(0,15))
}
group Paint = Art::*
assembly First`
    )
    .replace("  chamber Main", rows + "\n  chamber Main");
const under = "  texture Underlay(target:Front,source:Paint,layers:[base])";
const over = "  texture Accent(target:Front,source:Paint,layers:[detail])";
async function imageSupport() {
  vi.stubGlobal(
    "__NUI_RESVG_WASM__",
    (await readFile("node_modules/@resvg/resvg-wasm/index_bg.wasm")).toString("base64")
  );
}
it.each([
  [under.replace("Paint", "Paint[999]"), /source/],
  [under.replace("[base]", "[base[999]]"), /レイヤー/],
  [under.replace("target:", "order:[Art::Under[999]],target:"), /描画順/],
  [under, /範囲内/]
] as const)("rejects indexed references and art outside the semicircle (%s)", async (row, reason) => {
  const text = pattern(row).replace("(-8,10),end:(8,10)", "(17,17),end:(18,18)");
  await run(text, async ({ invoke }) => {
    await imageSupport();
    await invoke();
    expect(mocks.showErrorMessage.mock.calls.flat().join(" ")).toMatch(reason);
    expect(mocks.showSaveDialog).not.toHaveBeenCalled();
  });
});
// The 20 mm semicircle occupies [-21, 21] × [-1, 21] including the
// 1 mm border. The PNG starts at the upper left and has 24 pixels per mm.
function pouchPixels(png: string, points: [number, number][]) {
  const renderer = new Resvg(
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1008" height="528"><image width="1008" height="528" xlink:href="data:image/png;base64,${png}"/></svg>`
  );
  try {
    const raster = renderer.render();
    try {
      const pixels = raster.pixels;
      return points.map(([x, y]) => {
        const offset = 4 * ((21 - y) * 24 * 1008 + (x + 21) * 24);
        return Array.from(pixels.slice(offset, offset + 4));
      });
    } finally {
      raster.free();
    }
  } finally {
    renderer.free();
  }
}

it.each([
  [over + "\n" + under, [0, 0, 255, 255]],
  [under.replace("[base]", "[base,detail]"), [0, 0, 255, 255]],
  [under.replace("[base]", "[base,detail],order:[Art::Over,Art::Under]"), [255, 0, 0, 255]]
] as const)("composites the crossing in drawing order or explicit order (%s)", async (rows, rgba) => {
  await run(pattern(rows), async ({ invoke, target }) => {
    await imageSupport();
    await invoke();
    expect(mocks.showErrorMessage.mock.calls).toEqual([]);
    const { images, pieces } = JSON.parse(await readFile(target, "utf8"));
    const png = images[pieces.Front.texture.image].dataBase64;
    expect(pouchPixels(png, [[0, 10]])).toEqual([rgba]);
  });
});

it.each([
  [over.replace("[detail]", "[all base[999],detail]"), /レイヤー/],
  [over.replace("[detail]", "[all Art::base,detail]"), /レイヤー/],
  [over.replace("Paint", "Paint[1]"), /source/],
  [over, /範囲内/]
] as const)("identifies the failing texture by its own name and line (%s)", async (second, reason) => {
  const text = pattern(under + "\n" + second).replace("(0,5),end:(0,15)", "(17,17),end:(18,18)");
  const line = text.split("\n").indexOf(second) + 1;
  await run(text, async ({ invoke }) => {
    await imageSupport();
    await invoke();
    const message = mocks.showErrorMessage.mock.calls.flat().join(" ");
    expect(message).toContain(line + " 行目 Accent");
    expect(message).not.toContain("Underlay");
    expect(message).toMatch(reason);
    expect(mocks.showSaveDialog).not.toHaveBeenCalled();
  });
});

async function exportArtwork(source: string) {
  return run(source, async ({ invoke, target }) => {
    await imageSupport();
    await invoke();
    expect(mocks.showErrorMessage.mock.calls).toEqual([]);
    return JSON.parse(await readFile(target, "utf8"));
  });
}

it("reflects asymmetric artwork with each cut in pattern millimeters", async () => {
  const source = pattern("").split("assembly First")[0].replace("(0,5),end:(0,15)", "(-5,5),end:(-5,15)") +
    `assembly Pair(fabric:Fabric,front:Half.L) {
  bothSides {
    piece Half(panel:Shape)
    texture Ink(target:Half,source:Paint,layers:[base,detail])
  }
  sew Bottom(a:[Half.L.base],b:[Half.R.base])
  sew Top(a:[Half.L.rim],b:[Half.R.rim])
  chamber Main(parts:[Half],pressurePa:135)
}`;
  const { images, pieces } = await exportArtwork(source);
  for (const [side, x] of [["L", -5], ["R", 5]] as const) {
    const mapping = pieces["Half." + side].texture;
    expect(mapping).toEqual({
      image: "Ink." + side, side: "outside", originMm: [-21, -1], uMm: [42, 0], vMm: [0, 22]
    });
    expect(pouchPixels(images[mapping.image].dataBase64, [[x, 10], [-x, 10], [x, 7], [-x, 7]])).toEqual([
      [0, 0, 255, 255], [255, 0, 0, 255], [0, 0, 255, 255], [0, 0, 0, 0]
    ]);
  }
});

it("isolates the texture side, ink and print placement from the sewing result", async () => {
  const source = pattern(under + "\n" + over);
  const original = await exportArtwork(source);
  const inside = await exportArtwork(source.replaceAll("target:Front", "target:Front,side:@inside"));
  expect(inside.pieces.Front.texture.side).toBe("inside");
  expect(original.pieces.Front.texture.side).toBe("outside");
  inside.pieces.Front.texture.side = "outside";
  expect(inside).toEqual(original);
  const recolored = await exportArtwork(source.replace("#ff0000", "#00ff00"));
  expect(recolored.images).not.toEqual(original.images);
  expect({ ...recolored, images: original.images }).toEqual(original);
  const layout = `
layout Paper(scale:1.4) {
  place Paint(at:(181,75))
}
print Print(layout:Paper,layers:[base,detail],paper:a4,orientation:portrait,overlap:10)
svg Copy(layout:Paper,layers:[base,detail],margin:5)`;
  expect(await exportArtwork(source + layout)).toEqual(original);
});

it("refuses conflicting texture sides before opening a file picker", async () => {
  const text = pattern(under + "\n" + over.replace("target:", "side:@inside,target:"));
  await run(text, async ({ invoke }) => {
    await invoke();
    expect(mocks.showSaveDialog).not.toHaveBeenCalled();
    expect(mocks.showErrorMessage.mock.calls.flat().join(" ")).toMatch(/Accent.*side.*両面/);
  });
});

it("exports the private path of each saved panel instance without exposing it to the caller", async () => {
  const cut = library.replace("panel Shape(", `line Waist = polyline(points:[(offset,15),(offset+2,9),(offset,4),(offset-2,9)],closed:true)
  panel Shape(internal:[fold:Waist],`);
  const text = imported
    .replace("assembly Single", "instance B = lib::Cut(offset:4)\nassembly Single")
    .replace("piece Back(panel:A.Shape)", "piece Back(panel:B.Shape)")
    .replace("sew Bottom(", "sew Bottom(match:[(Front.notch,Back.notch)],toleranceMm:4,")
    .replace("  chamber", "  dart First(diamond:Front.fold)\n  dart Second(diamond:Back.fold)\n  chamber");
  await run(text, async ({ invoke, target }) => {
    await invoke();
    expect(mocks.showErrorMessage.mock.calls).toEqual([]);
    const { darts } = JSON.parse(await readFile(target, "utf8"));
    expect(darts.First).toMatchObject({ piece: "Front", diamond: { start: [0, 15] } });
    expect(darts.Second).toMatchObject({ piece: "Back", diamond: { start: [4, 15] } });
  }, cut);
  const privateRef = text
    .replace("assembly Single", "line Leak = from(source:A.Waist)\nassembly Single");
  await run(privateRef, async ({ invoke, target }) => {
    await writeFile(target, "previous");
    await invoke();
    expect(mocks.showErrorMessage).toHaveBeenCalled();
    expect(await readFile(target, "utf8")).toBe("previous");
  }, cut);
});

it("preserves the previous export when the diamond crosses the panel outline", async () => {
  const text = local.replace("panel Shape(", `line Waist = polyline(points:[(0,22),(3,9),(0,2),(-3,9)],closed:true)
panel Shape(internal:[waist:Waist],`).replace("  chamber", "  dart Fold(diamond:Front.waist)\n  chamber");
  await run(text, async ({ invoke, target }) => {
    await writeFile(target, "previous");
    await invoke();
    expect(mocks.showSaveDialog).not.toHaveBeenCalled();
    expect(await readFile(target, "utf8")).toBe("previous");
    expect(mocks.showErrorMessage.mock.calls.flat().join(" ")).toMatch(/Fold.*外周/);
  });
});

type LengthFrame = { generation: number; assembly: string; rows?: SeamLengthRow[]; status: string };
const lastFrame = (panel: TestPanel) => panel.webview.postMessage.mock.calls.at(-1)?.[0] as LengthFrame;
async function ready(panel: TestPanel, after = 0) {
  await vi.waitFor(() => {
    const frame = lastFrame(panel);
    expect(frame?.generation).toBeGreaterThan(after);
    expect(frame.rows, frame.status).toBeDefined();
  }, { timeout: 3000 });
  return lastFrame(panel);
}

function edit(doc: ReturnType<typeof documentFor>, text: string) {
  doc.isDirty = true;
  doc.version++;
  doc.setSourceText(text);
  emitDocumentChange(doc);
}

async function showLengths() {
  await commandHandlerFor("nuinuiCAD.showSeamLengths")!();
  const panel = mocks.panels.find(p => p.viewType === "nuinuiCAD.seamLengths");
  expect(panel, JSON.stringify(mocks.showErrorMessage.mock.calls)).toBeDefined();
  return panel!;
}

function lengthView(panel: TestPanel) {
  const html = new DOMParser().parseFromString(panel.webview.html, "text/html");
  let publish!: (e: { data: LengthFrame }) => void;
  const postMessage = vi.fn();
  runInNewContext(html.querySelector("script")!.textContent!, {
    document: html, acquireVsCodeApi: () => ({ postMessage }),
    window: { addEventListener: (_: string, callback: typeof publish) => { publish = callback; } }
  });
  return { html, publish, postMessage };
}

it.each(["ja", "en"])("displays current dart legs and drops an unresolved difference in %s", async language => {
  const text = await readFile("examples/sewing-dart-ease.nui", "utf8");
  await run(text, async ({ doc }) => {
    mocks.displayLanguage = language;
    const panel = await showLengths();
    const { html, publish, postMessage } = lengthView(panel);
    const first = await ready(panel);
    publish({ data: first });
    const summary = (name: string) => Array.from(html.querySelectorAll("summary"))
      .find(node => node.querySelector("strong")?.textContent === name)!;
    const amounts = () => Array.from(summary("FoldFront").querySelectorAll(".amount"), n => n.textContent);
    const left = language === "ja" ? "左脚" : "Left leg";
    const right = language === "ja" ? "右脚" : "Right leg";
    expect(summary("FoldFront").textContent).toContain(left + "  Front.E3");
    expect(summary("FoldFront").textContent).toContain(right + "  Front.E4");
    expect(summary("FoldBack").textContent).toContain("Back.E3");
    expect(amounts()).toEqual(["32 mm", "30 mm", "2 mm"]);
    expect(summary("FoldFront").querySelector(".difference")?.textContent).toContain(left);
    html.querySelector<HTMLButtonElement>("#toggle")!.click();
    summary("FoldFront").click();
    expect(postMessage.mock.calls.at(-1)![0].type).toBe("clear");
    expect(html.querySelector<HTMLButtonElement>("#fit")!.disabled).toBe(true);

    // The tip is (32, 37) and the mouth lies on y = 65.
    const plain = text.replaceAll(", ease: @leftIntoRight", "");
    const withLeft = (mm: number) => plain.replaceAll("47.491933384829665", String(32 + Math.sqrt(mm ** 2 - 28 ** 2)));
    const changed = withLeft(29);
    edit(doc, changed);
    publish({ data: lastFrame(panel) });
    expect(summary("FoldFront")).toBeUndefined();
    const next = await ready(panel, first.generation);
    publish({ data: next });
    expect(amounts()).toEqual(["29 mm", "30 mm", "1 mm"]);
    expect(summary("FoldFront").querySelector(".difference")?.textContent).toContain(right);
    edit(doc, changed.replace("right: Front.E4", "right: Front.missing"));
    const missing = await ready(panel, next.generation);
    publish({ data: missing });
    publish({ data: first });
    expect(amounts()).toEqual(["29 mm", "—", "—"]);
    expect(summary("FoldFront").querySelector(".difference")).toBeNull();
    expect(summary("FoldBack").textContent).toContain("30 mm");
    edit(doc, withLeft(30));
    publish({ data: await ready(panel, missing.generation) });
    expect(amounts()).toEqual(["30 mm", "30 mm", "0 mm"]);
    expect(summary("FoldFront").querySelector(".difference")).toBeNull();
    panel.dispose();
  });
});

it("shows current unsaved intervals through the registered command, preserves the selected assembly and navigates by revision", async () => {
  const example = (await readFile("examples/sewing-ease.nui", "utf8"))
    .replace("= 55", "= 50").replace("= 34", "= 32").replace("@aIntoB", "@stretchShorter");
  const text = example + "\n" + example.slice(example.indexOf("assembly Pouch")).replace("Pouch", "Second");
  await run(text, async ({ doc, invoke }) => {
    mocks.showQuickPick.mockResolvedValue("Second");
    const panel = await showLengths();
    expect(mocks.showQuickPick.mock.calls[0][0]).toEqual(["Pouch", "Second"]);
    const panelMessage = panel.webview.onDidReceiveMessage.mock.calls[0][0];
    const first = await ready(panel);
    expect(first.assembly).toBe("Second");
    const index = first.rows!.findIndex(r => r.name === "Rim.R");
    const row = first.rows![index];
    expect(row.total.difference).toBeCloseTo(0);
    expect(row.intervals?.map(i => [i.longer, i.difference])).toEqual([["a", expect.closeTo(2)], ["b", expect.closeTo(2)]]);
    // Run the exact script from the registered webview against the test DOM.
    const { html, publish, postMessage } = lengthView(panel);
    publish({ data: first });
    const item = html.querySelectorAll("details")[index];
    item.querySelector("summary")!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(item.open).toBe(true);
    expect(item.querySelectorAll(".interval")).toHaveLength(2);
    expect(item.textContent).toContain("2 mm");
    item.querySelector("button")!.click();
    const go = postMessage.mock.calls.at(-1)![0];
    await panelMessage(go);
    expect(mocks.showTextDocument.mock.calls.at(-1)?.[1].selection.start).toMatchObject(doc.positionAt(text.lastIndexOf("Rim(")));
    mocks.showTextDocument.mockClear();
    edit(doc, text.replace("= 32", "= 30"));
    const pending = lastFrame(panel);
    publish({ data: pending });
    expect(html.querySelectorAll("details")).toHaveLength(0);
    expect(pending.status).toMatch(/更新待ち|Updating/);
    await panelMessage(go);
    expect(mocks.showTextDocument).not.toHaveBeenCalled();
    const next = await ready(panel, first.generation);
    expect(next.rows![index].intervals?.map(p => p.difference)).toEqual([expect.closeTo(0), expect.closeTo(0)]);
    publish({ data: next });
    publish({ data: first });
    expect(html.querySelectorAll("details")[index].querySelector(".interval")?.textContent).not.toContain("2 mm");
    await invoke();
    expect(mocks.showSaveDialog).not.toHaveBeenCalled();
    expect(await readFile(doc.fileName, "utf8")).toBe(text);
    mocks.showQuickPick.mockResolvedValue("Pouch");
    expect(await showLengths()).toBe(panel);
    expect((await ready(panel, next.generation)).assembly).toBe("Pouch");
    panel.dispose();
    const posts = panel.webview.postMessage.mock.calls.length;
    edit(doc, text);
    expect(panel.webview.postMessage).toHaveBeenCalledTimes(posts);
  });
});

it("withholds missing sections, keeps valid rows and clears draft errors on repair", async () => {
  await run(local, async ({ doc }) => {
    const panel = await showLengths();
    const original = await ready(panel);
    edit(doc, local.replace("Front.base", "Front.missing"));
    const bad = await ready(panel, original.generation);
    expect(bad.rows![0].issue).toMatch(/missing/);
    expect(bad.rows![0].total.a).toBeUndefined();
    expect(bad.rows![0].total.b).toBeCloseTo(40);
    expect(bad.rows![1].total.a).toBeCloseTo(20 * Math.PI);
    edit(doc, "nui 1\nassembly Bad(");
    await vi.waitFor(() => expect(lastFrame(panel).status).not.toMatch(/更新待ち|Updating/));
    expect(lastFrame(panel).rows).toBeUndefined();
    edit(doc, local);
    expect((await ready(panel, bad.generation)).rows![0].issue).toBeUndefined();
    panel.dispose();
  });
});

it("recomputes the open panel for a refreshed imported panel without switching documents", async () => {
  await run(imported, async ({ folder }) => {
    const panel = await showLengths();
    const start = await ready(panel);
    expect(start.rows![0].total.a).toBeCloseTo(40);
    await writeFile(join(folder, "cut.nui"), library.replaceAll("20", "25"));
    const file = join(folder, "cut.nui");
    for (const watcher of mocks.savedFileWatchers) watcher.change?.(testUri("file://" + file, file, "file"));
    expect(lastFrame(panel).rows).toBeUndefined();
    const next = await ready(panel, start.generation);
    expect(next.rows![0].total.a).toBeCloseTo(50);
    panel.dispose();
  });
});

it("ignores completed native requests after a newer result or disposal", async () => {
  await run(local, async ({ doc }) => {
    const panel = await showLengths();
    const first = await ready(panel);
    const native = mocks.actualNativeRustProcess!;
    const real = native.request.bind(native);
    const request = vi.spyOn(native, "request");
    const hold = () => {
      let release!: () => void;
      const gate = new Promise<void>(resolve => { release = resolve; });
      request.mockImplementationOnce(async input => {
        const value = await real(input);
        await gate;
        return value;
      });
      return release;
    };
    const release = hold();
    edit(doc, local.replaceAll("20", "25"));
    await vi.waitFor(() => expect(request).toHaveBeenCalled());
    edit(doc, local.replaceAll("20", "27"));
    const current = await ready(panel, first.generation);
    expect(current.rows![0].total.a).toBeCloseTo(54);
    release();
    await request.mock.results[0].value;
    expect(lastFrame(panel)).toBe(current);
    const count = request.mock.calls.length;
    const close = hold();
    edit(doc, local);
    await vi.waitFor(() => expect(request.mock.calls.length).toBeGreaterThan(count));
    panel.dispose();
    const posts = panel.webview.postMessage.mock.calls.length;
    close();
    await request.mock.results[count].value;
    expect(panel.webview.postMessage).toHaveBeenCalledTimes(posts);
    request.mockRestore();
  });
});

it.each(["base", "missing"])("checks saved dependencies before displaying an imported bank opposite Front.%s", async member => {
  await run(imported.replace("Front.base", "Front." + member), async ({ folder }) => {
    // Change the dependency after compilation but before the file watcher fires.
    await writeFile(join(folder, "cut.nui"), library.replaceAll("20", "25"));
    const panel = await showLengths();
    try {
      const frame = await ready(panel);
      expect(frame.rows![0].total.b).toBeCloseTo(50);
      expect(frame.rows![0].total.a).toBe(member === "base" ? 50 : undefined);
      for (const [message] of panel.webview.postMessage.mock.calls)
        expect(message.rows?.[0].total.b).not.toBe(40);
    } finally {
      panel.dispose();
    }
  });
});

it("never labels an incomplete list of sections as the full bank", async () => {
  const text = local.replace("  sew Bottom", "  piece Ghost(panel:Missing)\n  sew Bottom")
    .replace("[Front.base]", "[Front.base,Ghost.base]");
  await run(text, async ({ invoke }) => {
    const panel = await showLengths();
    try {
      const [bottom, top] = (await ready(panel)).rows!;
      expect(bottom.total).toMatchObject({ a: undefined, b: 40, difference: undefined });
      expect(bottom.a).toContain("Ghost.base");
      expect(bottom.issue).toMatch(/Ghost/);
      expect(bottom.intervals).toBeUndefined();
      expect(top.total.b).toBeCloseTo(20 * Math.PI);
      await invoke();
      expect(mocks.showSaveDialog).not.toHaveBeenCalled();
    } finally {
      panel.dispose();
    }
  });
});

it("isolates a missing match coordinate to its intervals without losing either outline", async () => {
  const text = local.replace("sew Bottom(", "sew Bottom(match:[(Front.notch,Back.notch)],");
  await run(text.replace("notch:Notch", "notch:Missing"), async ({ doc, invoke }) => {
    const panel = await showLengths();
    try {
      const first = await ready(panel);
      const [bottom, top] = first.rows!;
      expect(bottom.issue).toMatch(/Missing/);
      expect(bottom.total).toMatchObject({ a: 40, b: 40, difference: 0 });
      expect(bottom.intervals).toBeUndefined();
      expect(top.issue).toBeUndefined();
      for (const length of [top.total.a, top.total.b]) expect(length).toBeCloseTo(20 * Math.PI);
      await invoke();
      expect(mocks.showSaveDialog).not.toHaveBeenCalled();
      edit(doc, text);
      const repaired = (await ready(panel, first.generation)).rows![0];
      expect(repaired.issue).toBeUndefined();
      expect(repaired.intervals?.map(i => i.a)).toEqual([10,30]);
    } finally {
      panel.dispose();
    }
  });
});

it.each(["q", "t", "A"])("keeps the finished length unknown until tuck mark %s resolves", async (mark) => {
  const text = await readFile("examples/sewing-tuck.nui", "utf8");
  await run(text.replace("EarFront." + mark, "EarFront.Missing"), async ({ doc, invoke }) => {
    const panel = await showLengths();
    try {
      const first = await ready(panel);
      const upper = first.rows!.find(row => row.name === "Upper")!;
      expect(upper.total).toMatchObject({ a: undefined, b: 8, difference: undefined });
      expect(upper.intervals).toBeUndefined();
      expect(upper.issue).toMatch(/Pinch.*Missing/);
      const lower = first.rows!.find(row => row.name === "Lower")!;
      expect(lower.total).toMatchObject({ a: 10, b: 10, difference: 0 });
      expect(lower.issue).toBeUndefined();
      await invoke();
      expect(mocks.showSaveDialog).not.toHaveBeenCalled();
      edit(doc, text);
      const fixed = (await ready(panel, first.generation)).rows!.find(row => row.name === "Upper")!;
      expect(fixed.total).toMatchObject({ a: 8, b: 8, difference: 0 });
      expect(fixed.issue).toBeUndefined();
    } finally {
      panel.dispose();
    }
  });
});

it.each(["local", "imported", "escape", "switch"])("follows list keyboard selection on the matching %s Canvas and retires old geometry", async mode => {
  const example = await readFile("examples/sewing-highlight.nui", "utf8");
  const second = example.slice(example.indexOf("assembly Pouch")).replace("Pouch", "Second")
    .replace("a: [Front.side], b: [reverse(Back.side)]", "a: [reverse(Front.side)], b: [Back.side]");
  const source = mode === "imported" ? imported : mode === "switch" ? example + "\n" + second : example;
  await run(source, async ({ doc, folder }) => {
    if (mode === "switch") mocks.showQuickPick.mockResolvedValue("Pouch");
    const list = await showLengths();
    const first = await ready(list);
    const receive = list.webview.onDidReceiveMessage.mock.calls[0][0];
    const html = new DOMParser().parseFromString(list.webview.html, "text/html");
    const pending = new Set<Promise<unknown>>();
    const errors: unknown[] = [];
    const send = (request: Promise<unknown>) => {
      pending.add(request);
      void request.catch(e => errors.push(e)).finally(() => pending.delete(request));
    };
    let publish!: (e: { data: unknown }) => void;
    runInNewContext(html.querySelector("script")!.textContent!, {
      document: html, acquireVsCodeApi: () => ({ postMessage: (msg: unknown) => send(receive(msg)) }),
      window: { addEventListener: (_: string, callback: typeof publish) => { publish = callback; } }
    });
    const held: unknown[] = [];
    let pauseList = false;
    list.webview.postMessage.mockImplementation((data: unknown) => {
      if (pauseList) held.push(data);
      else publish({ data });
      return Promise.resolve(true);
    });
    publish({ data: first });
    const button = (id: string) => html.querySelector<HTMLButtonElement>("#" + id)!;
    button("toggle").click();
    await vi.waitFor(() => expect(button("hint").textContent).toMatch(/Open|開いて/));
    button("open").click();
    const panel = mocks.panels.find(p => p.viewType === "nuinuiCAD.canvas")!;
    expect(panel.documentUri).toEqual(doc.uri);
    const handle = messageHandlerFor(panel);
    const previous = vscodeWebviewApi();
    const width = trackMock(vi.spyOn(HTMLElement.prototype, "clientWidth", "get")).mockReturnValue(500);
    const height = trackMock(vi.spyOn(HTMLElement.prototype, "clientHeight", "get")).mockReturnValue(400);
    const dimensions = trackMock(vi.spyOn(HTMLElement.prototype, "getBoundingClientRect"))
      .mockReturnValue({ width: 500, height: 400, x: 0, y: 0, left: 0, top: 0, right: 500, bottom: 400 } as DOMRect);
    const ctx = new Proxy({}, {
      get: (_, key) => key === "measureText" ? (value: string) => ({ width: value.length * 6 }) : () => undefined,
      set: () => true
    }) as CanvasRenderingContext2D;
    const mockCanvas = trackMock(vi.spyOn(HTMLCanvasElement.prototype, "getContext")).mockReturnValue(ctx);
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
    const queued: (() => void)[] = [];
    let pauseCanvas = false;
    let mounted: ReturnType<typeof render> | undefined;
    try {
      panel.webview.postMessage.mockImplementation((message: ExtensionToVscodeMessage) => {
        const data = JSON.parse(JSON.stringify(message));
        const deliver = () => act(() => window.dispatchEvent(new MessageEvent("message", { data })));
        if (pauseCanvas && message.type !== "canvasSeamHighlight") queued.push(deliver);
        else queueMicrotask(deliver);
        return Promise.resolve(true);
      });
      const api: VscodeWebviewApi = { postMessage: message => send(handle(JSON.parse(JSON.stringify(message)))) };
      setVscodeWebviewApi(api);
      useCadDocumentStore.setState(initialCadDocumentState());
      useCadUiStore.setState(initialCadUiState());
      const { VSCodeApp } = await vi.importActual<typeof import("../../src/vscode/VSCodeApp")>("../../src/vscode/VSCodeApp.tsx?sewing");
      mounted = render(createElement(VSCodeApp, { api }));
      const overlay = () => mounted!.container.querySelector("[data-sewing-highlight]");
      const wait = (fn: () => void) => vi.waitFor(fn, { timeout: 6000 });
      if (mode === "imported") {
        await wait(() => expect(overlay()?.textContent).toContain("Front.base"));
        const previous = overlay()!.querySelector("polyline")!.getAttribute("points");
        const file = join(folder, "cut.nui");
        await writeFile(file, library.replaceAll("20", "25"));
        await act(async () => {
          for (const watcher of mocks.savedFileWatchers) watcher.change?.(testUri("file://" + file, file, "file"));
        });
        await wait(() => expect(overlay()).toBeNull());
        await wait(() => expect(overlay()?.textContent).toContain("Front.base"));
        expect(overlay()!.querySelector("polyline")!.getAttribute("points")).not.toBe(previous);
        expect(doc.getText()).toBe(imported);
        panel.dispose();
        await wait(() => expect(button("hint").textContent).toMatch(/Open|開いて/));
        list.dispose();
        return;
      }
      await wait(() => expect(overlay()?.textContent).toContain("Front.L.side"));
      expect(overlay()!.querySelectorAll("polygon")).toHaveLength(2);
      expect(overlay()!.querySelectorAll("polyline[stroke-dasharray]")).toHaveLength(1);
      const start = useCadUiStore.getState();
      const press = (key: string) => html.querySelector('[aria-current="true"]')!
        .dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
      const frames = () => panel.webview.postMessage.mock.calls.flatMap(([value]) => {
        const msg = value as ExtensionToVscodeMessage;
        return msg.type === "canvasSeamHighlight" && msg.display ? [msg.display] : [];
      });
      if (mode === "switch") {
        expect(frames().at(-1)!.traces[0].paths[0][0]).toEqual([40, 30]);
        mocks.showQuickPick.mockResolvedValue("Second");
        expect(await showLengths()).toBe(list);
        await wait(() => expect(overlay()).toBeNull());
        await wait(() => expect(frames().at(-1)?.traces[0].paths[0][0]).toEqual([40, 0]));
        expect(html.querySelector("h1")!.textContent).toContain("Second");
        const other = documentFor(join(folder, "different.nui"), "file://" + join(folder, "different.nui"), example);
        other.languageId = "nui";
        const otherPanel = openPanelFor(editorFor(other));
        expect(otherPanel).not.toBe(panel);
        press("ArrowDown");
        await wait(() => expect(overlay()?.textContent).toContain("Front.R.side"));
        const native = mocks.actualNativeRustProcess!;
        const evaluate = native.request.bind(native);
        const request = vi.spyOn(native, "request");
        let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        // Delay only the older list evaluation. Deliver the Canvas
        // update after the inspector has started its real Rust request.
        request.mockImplementationOnce(async input => {
          const result = await evaluate(input);
          await gate;
          return result;
        });
        try {
          pauseCanvas = true;
          await act(async () => edit(doc, source.replaceAll("40", "42")));
          await wait(() => expect(overlay()).toBeNull());
          await wait(() => expect(request).toHaveBeenCalled());
          pauseCanvas = false;
          for (const deliver of queued) deliver();
          const latest = source.replaceAll("40", "44");
          await act(async () => edit(doc, latest));
          await wait(() => expect(frames().at(-1)?.traces[0].paths[0][0]).toEqual([44, 0]));
          await wait(() => expect(overlay()?.textContent).toContain("Front.R.side"));
          const latestCount = frames().length;
          await act(async () => { release(); await request.mock.results[0].value; });
          expect(frames().slice(latestCount).every(f => f.frame.documentVersion === doc.version)).toBe(true);
          expect(frames().some(f => f.traces[0].paths[0][0][0] === 42)).toBe(false);
          expect(frames().at(-1)?.traces[0].paths[0]).toEqual([[44, 0], [44, 30]]);
          expect(otherPanel.webview.postMessage.mock.calls.flat().some(m => m.type === "canvasSeamHighlight")).toBe(false);
          expect(doc.getText()).toBe(latest);
          expect(other.getText()).toBe(example);
          expect(useCadUiStore.getState().canvasViewport).toEqual(start.canvasViewport);
          expect(useCadUiStore.getState().selectedElementIds).toEqual(start.selectedElementIds);
          expect(errors).toEqual([]);
        } finally {
          release();
          request.mockRestore();
          otherPanel.dispose();
          list.dispose();
        }
        return;
      }
      press("ArrowDown");
      await wait(() => expect(overlay()?.textContent).toContain("Front.R.side"));
      if (mode === "escape") {
        const before = frames().length;
        pauseList = true;
        await act(async () => { edit(doc, source + "\n"); });
        expect(held.length).toBeGreaterThan(0);
        press("Escape");
        expect(button("toggle").getAttribute("aria-pressed")).toBe("false");
        pauseList = false;
        for (const data of held) publish({ data });
        await wait(() => expect(html.querySelectorAll("summary")).toHaveLength(first.rows!.length));
        await wait(() => expect(panel.webview.postMessage.mock.calls.some(([msg]) =>
          msg.type === "canvasLayerViewRestore" && msg.frame.documentVersion === doc.version)).toBe(true));
        await act(async () => { await Promise.all([...pending]); });
        expect(overlay()).toBeNull();
        expect(frames()).toHaveLength(before);
        list.dispose();
        return;
      }
      press("ArrowDown");
      await wait(() => expect(overlay()?.textContent).toContain("Front.L.top"));
      press("ArrowDown");
      await wait(() => expect(overlay()?.textContent).toContain("Ear.L.root"));
      expect(html.querySelector('[aria-current="true"]')!.textContent).toMatch(/12 mm.*5 mm.*23 mm/);
      expect(overlay()!.querySelectorAll("polygon")).toHaveLength(0);
      expect(overlay()!.querySelectorAll("circle")).toHaveLength(3);
      const side = html.querySelector<HTMLSelectElement>("#side")!;
      side.value = "first";
      side.dispatchEvent(new Event("change"));
      await wait(() => expect(overlay()?.querySelectorAll("polyline")).toHaveLength(1));
      expect(overlay()?.textContent).toContain("Ear.L.root");
      expect(useCadUiStore.getState().canvasViewport).toEqual(start.canvasViewport);
      expect(useCadUiStore.getState().selectedElementIds).toEqual(start.selectedElementIds);
      button("fit").click();
      await wait(() => expect(useCadUiStore.getState().canvasViewport).not.toEqual(start.canvasViewport));
      const previousFrame = panel.webview.postMessage.mock.calls.map(([m]) => m as ExtensionToVscodeMessage)
        .findLast(m => m.type === "canvasSeamHighlight" && m.display);
      await act(async () => { edit(doc, source.replace("[5, 17]", "[36, 48]")); });
      await wait(() => expect(overlay()).toBeNull());
      await wait(() => expect(html.querySelector(".insert .problem")?.textContent).toMatch(/範囲外/));
      act(() => window.dispatchEvent(new MessageEvent("message", { data: previousFrame })));
      expect(overlay()).toBeNull();
      await act(async () => { edit(doc, source); });
      await wait(() => expect(overlay()?.textContent).toContain("Ear.L.root"));
      press("Escape");
      await wait(() => expect(overlay()).toBeNull());
      button("toggle").click();
      await wait(() => expect(overlay()?.textContent).toContain("Ear.L.root"));
      list.dispose();
      await wait(() => expect(overlay()).toBeNull());
      expect(doc.getText()).toBe(source);
      expect(mocks.showTextDocument).not.toHaveBeenCalled();
      expect(errors).toEqual([]);
    } finally {
      await act(async () => { mounted?.unmount(); await Promise.all([...pending]); });
      if (mode !== "imported") panel.dispose();
      setVscodeWebviewApi(previous);
      dimensions.mockRestore();
      width.mockRestore();
      height.mockRestore();
      mockCanvas.mockRestore();
      vi.unstubAllEnvs();
    }
  });
}, 45000);
