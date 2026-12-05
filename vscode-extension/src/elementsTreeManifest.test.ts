import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

type Manifest = {
  contributes?: {
    viewsContainers?: {
      activitybar?: Array<{ id: string; title: string; icon: string }>;
    };
    views?: Record<string, Array<{ id: string; name: string; type?: string }>>;
    commands?: Array<{
      command: string;
      title: string;
      shortTitle?: string;
      category?: string;
      icon?: { light: string; dark: string };
    }>;
    menus?: {
      "view/title"?: Array<{ command: string; when: string; group: string }>;
    };
  };
};

const extensionRoot = resolve(process.cwd(), "vscode-extension");
const packageNlsPath = resolve(extensionRoot, "package.nls.json");
const packageNlsJaPath = resolve(extensionRoot, "package.nls.ja.json");

const readManifest = async (): Promise<Manifest> =>
  JSON.parse(await readFile(resolve(extensionRoot, "package.json"), "utf8")) as Manifest;

describe("VS Code Outline-only manifest (#1708)", () => {
  it("does not contribute the retired Elements view, container, or menus", async () => {
    const manifest = await readManifest();
    expect(manifest.contributes?.viewsContainers?.activitybar?.map(({ id }) => id) ?? [])
      .not.toContain("nuinuiCAD-explorer");
    expect(Object.values(manifest.contributes?.views ?? {}).flat().map(({ id }) => id))
      .not.toContain("nuinuiCAD.elements");
    expect(JSON.stringify(manifest.contributes)).not.toContain("nuinuiCAD.elements");
  });

  it("retains shared surface commands and their localized names", async () => {
    const manifest = await readManifest();
    const english = JSON.parse(await readFile(packageNlsPath, "utf8")) as Record<string, string>;
    const japanese = JSON.parse(await readFile(packageNlsJaPath, "utf8")) as Record<string, string>;
    expect(Object.keys(english)).not.toContain("views.elements");
    expect(Object.keys(japanese)).not.toContain("views.elements");
    const commands = manifest.contributes?.commands ?? [];
    expect(commands.find(({ command }) => command === "nuinuiCAD.openCanvas")).toMatchObject({
      title: "%command.openCanvas.title%",
      shortTitle: "%command.openCanvas.shortTitle%",
      category: "nuinuiCAD",
      icon: { light: "media/spline.svg", dark: "media/spline.svg" }
    });
    expect(commands.find(({ command }) => command === "nuinuiCAD.openOutputPreview")).toMatchObject({
      title: "%command.openOutputPreview.title%",
      shortTitle: "%command.openOutputPreview.shortTitle%",
      category: "nuinuiCAD",
      icon: { light: "media/printer.svg", dark: "media/printer.svg" }
    });
    for (const [id, englishTitle, japaneseTitle] of [
      ["nuinuiCAD.openCanvas", "Open Canvas", "Canvasを開く"],
      ["nuinuiCAD.openOutputPreview", "Open Output Preview", "Output Previewを開く"]
    ] as const) {
      const command = commands.find(({ command }) => command === id);
      expect(command).toBeDefined();
      expect(`${command!.category}: ${english[command!.title.slice(1, -1)]}`).toBe(`nuinuiCAD: ${englishTitle}`);
      expect(`${command!.category}: ${japanese[command!.title.slice(1, -1)]}`).toBe(`nuinuiCAD: ${japaneseTitle}`);
      expect(english[command!.shortTitle!.slice(1, -1)]).toBe(englishTitle);
      expect(japanese[command!.shortTitle!.slice(1, -1)]).toBe(japaneseTitle);
    }
  });

  it("keeps the Lucide launch assets neutral and theme-aware", async () => {
    const spline = await readFile(resolve(extensionRoot, "media/spline.svg"), "utf8");
    const printer = await readFile(resolve(extensionRoot, "media/printer.svg"), "utf8");

    for (const icon of [spline, printer]) {
      expect(icon).toContain('stroke="currentColor"');
      expect(icon).not.toMatch(/#[0-9a-f]{3,8}/i);
    }
    expect(spline).toContain('<path d="M5 17A12 12 0 0 1 17 5" />');
    expect(printer).toContain('<rect x="6" y="14" width="12" height="8" rx="1" />');
  });
});
