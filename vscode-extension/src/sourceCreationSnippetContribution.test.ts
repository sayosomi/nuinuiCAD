import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  emptyDocument,
  parseDsl
} from "@nuinuicad/nui-language";
import {
  compileCanonicalText,
  regenerateCanonicalFromModel
} from "@nuinuicad/nui-language/document";
import { evaluateElements } from "../../src/geometry/evaluate";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";

type ExtensionPackage = {
  contributes?: {
    snippets?: Array<{ language: string; path: string }>;
    commands?: Array<{ command: string }>;
    keybindings?: Array<{ command: string; key: string }>;
    menus?: Record<string, Array<{ command?: string }>>;
  };
};

const extensionRoot = resolve(process.cwd(), "vscode-extension");
const extensionPackage = JSON.parse(
  readFileSync(resolve(extensionRoot, "package.json"), "utf8")
) as ExtensionPackage;

const compileExample = (source: string) => {
  const parsed = parseDsl(source);
  expect(parsed.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);

  const result = compileCanonicalText(
    regenerateCanonicalFromModel(emptyDocument(), 1),
    source
  );
  expect(result.status).not.toBe("fatal");
  expect(result.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  expect(result.bindingIssueDiagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  return result.doc;
};

describe("retired bundled nui snippets", () => {
  it("omits the legacy snippet collection and official-copy implementation", () => {
    expect(existsSync(resolve(extensionRoot, "snippets/nui.json"))).toBe(false);
    expect(existsSync(resolve(extensionRoot, "src/officialSnippetConfiguration.ts"))).toBe(false);
    expect(extensionPackage.contributes?.snippets).toBeUndefined();
  });

  it("omits custom template insertion commands and entry points", () => {
    const contributions = extensionPackage.contributes;
    const retiredCommands = [
      "nuinuiCAD.insertTemplate",
      "nuinuiCAD.configureOfficialSnippets",
      "nuinuiCAD.sourceContext.insertTemplate"
    ];
    const commandIds = [
      ...(contributions?.commands ?? []).map(({ command }) => command),
      ...(contributions?.keybindings ?? []).map(({ command }) => command),
      ...Object.values(contributions?.menus ?? {}).flat().flatMap(({ command }) => command ? [command] : [])
    ];

    for (const command of retiredCommands) expect(commandIds).not.toContain(command);
  });

  it("keeps a canonical geometry compiler and evaluator oracle independent of snippets", () => {
    const compiled = compileExample([
      "nui 1",
      "line Base = segment(start: (0, 0), end: (10, 0))",
      "line Copy = from(source: Base)"
    ].join("\n"));
    expect(compiled.document.elements.map((element) => element.name)).toEqual(["Base", "Copy"]);

    const evaluation = evaluateElements(
      compiled.document.elements,
      buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })
    );
    expect(evaluation.errors).toEqual([]);
    const copy = compiled.document.elements.find((element) => element.name === "Copy");
    expect(copy).toBeDefined();
    expect(evaluation.computedGeometry.get(copy!.id)).toMatchObject({
      kind: "line",
      start: { x: 0, y: 0 },
      end: { x: 10, y: 0 }
    });
  });

  it("compiles the canonical choice match with bare references and marked choice arms", () => {
    const compiled = compileExample([
      "nui 1",
      "const side: choice(left, right) = @left",
      "const selected: number = match side {",
      "  @left => 1",
      "  @right => 2",
      "}"
    ].join("\n"));
    expect(compiled.document.elements).toEqual([]);
  });

  it("compiles the nui1 Record Definition fixture with typed fields", () => {
    const compiled = compileExample([
      "nui 1",
      "record Measurements(",
      "  bust: number,",
      ")",
      "const dimensions: Measurements = Measurements(bust: 95)"
    ].join("\n"));
    expect(compiled.document.elements).toEqual([]);
  });

  it("evaluates the average expression for an incomplete dy value", () => {
    const expression = "(C.y + D.y) / 2";
    const compiled = compileExample([
      "nui 1",
      "point C = coordinate(x: 100, y: 200)",
      "point D = coordinate(x: 100, y: 120)",
      "point F = coordinate(x: 200, y: 200)",
      "point G = offset(",
      "  from: F,",
      "  dx: 0,",
      `  dy: ${expression} + 5 - F.y`,
      ")"
    ].join("\n"));

    const evaluation = evaluateElements(
      compiled.document.elements,
      buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })
    );
    expect(evaluation.errors).toEqual([]);
    const point = compiled.document.elements.find((element) => element.name === "G");
    expect(point).toBeDefined();
    expect(evaluation.computedGeometry.get(point!.id)).toMatchObject({
      kind: "point",
      x: 200,
      y: 165
    });
  });

  it("keeps grouped, modular, styled, and output examples as canonical fixtures", () => {
    const examples = [
      "nui 1\ngroup G {\n  point P = coordinate(x: 1, y: 2)\n}",
      "nui 1\nmodule Panel() {\n  point Origin = coordinate(x: 0, y: 0)\n}",
      "nui 1\nstyle PatternFill {\n  fill: accent,\n}",
      "nui 1\nlayout Sheet {\n}\nprint Paper(\n  layout: Sheet,\n  layers: [default],\n  paper: a4,\n  orientation: portrait,\n  overlap: 0,\n)"
    ];
    for (const source of examples) compileExample(source);
  });
});
