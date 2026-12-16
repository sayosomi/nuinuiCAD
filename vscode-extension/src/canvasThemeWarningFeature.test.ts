import { describe, expect, it, vi } from "vitest";
import { createNuiLanguageSession } from "@nuinuicad/nui-language";
import {
  createCanvasThemeWarningFeature,
  fixedColorContrastWarningsFor
} from "./canvasThemeWarningFeature";
import { contrastRatio, parseCssColor } from "../../src/vscode/vscodeCanvasTheme";
import { LEGACY_CANVAS_THEME } from "../../src/components/canvasTheme";

const warningsFor = (source: string, background: string, displayLanguage = "en") => {
  const session = createNuiLanguageSession(source);
  return fixedColorContrastWarningsFor({
    fixedColors: session.fixedColors(),
    background,
    displayLanguage
  });
};

const styleSource = (colors: readonly string[]): string => [
  "nui 1",
  ...colors.flatMap((color, index) => [
    `style M${index} {`,
    `  color: ${color},`,
    "}"
  ])
].join("\n");

describe("fixed-color Canvas contrast warnings", () => {
  it("localizes the warning presentation without changing its range or severity", () => {
    const source = styleSource(["#eeeeee"]);
    const english = warningsFor(source, "#ffffff", "en")[0];
    const japanese = warningsFor(source, "#ffffff", "ja-JP")[0];

    expect(english?.message).toBe("Fixed style color #eeeeee has low contrast against the current Canvas background.");
    expect(japanese?.message).toBe("固定Style色 #eeeeee は現在のCanvas背景とのコントラストが低くなっています。");
    expect(japanese).toMatchObject({
      severity: "warning",
      code: "style-fixed-color-low-contrast",
      range: english?.range
    });
  });

  it("#2281 warns only at very low-contrast stroke ranges on light and dark backgrounds", () => {
    const expectStrokeWarnings = (colors: readonly string[], background: string, warnedIndices: readonly number[]) => {
      const source = [
        "nui 1",
        ...colors.flatMap((color, index) => [
          `style M${index} {`,
          `  color: ${color},`,
          `  fill: ${color},`,
          "}"
        ])
      ].join("\n");
      expect(warningsFor(source, background).map(({ range }) => range)).toEqual(
        warnedIndices.map((index) => {
          const from = source.indexOf(colors[index]!, source.indexOf(`style M${index} {`));
          return { from, to: from + 7 };
        })
      );
    };

    // Independent sRGB ratios against #f4f4f4:
    // 2.889, 2.424, 2.590 (no warning), then 1.053, 1.100, 1.055 (warning).
    expectStrokeWarnings(["#42a357", "#23aade", "#999999", "#d0fbb2", "#ffffff", "#eeeeee"],
      "#f4f4f4", [3, 4, 5]);

    // Against black: 1.160 (warning), 1.662 and 21 (no warning).
    expectStrokeWarnings(["#161616", "#333333", "#ffffff"], "#000000", [0]);
  });

  it.each([
    { side: "below", gray: 203.0786349924194, ratio: 1.4999999846980794, warnings: 1 },
    { side: "equal", gray: 203.0786339924194, ratio: 1.5, warnings: 0 },
    { side: "above", gray: 203.0786329924194, ratio: 1.5000000153019215, warnings: 0 }
  ])("has the strict 1.5:1 boundary: $side", ({ gray, ratio, warnings }) => {
    // Solve L(bg) = (L(#f6f6f6) + 0.05) / 1.5 - 0.05, then invert sRGB.
    // The selected decimal parses to an IEEE-754 value that yields exactly 1.5.
    const backgroundValue = `rgb(${gray}, ${gray}, ${gray})`;
    const foreground = parseCssColor("#f6f6f6");
    const background = parseCssColor(backgroundValue);
    if (!foreground || !background) throw new Error("Expected test colors to parse");
    const actualRatio = contrastRatio(foreground, background);
    if (ratio === 1.5) expect(actualRatio).toBe(1.5);
    else expect(actualRatio).toBeCloseTo(ratio, 12);
    expect(warningsFor(styleSource(["#f6f6f6"]), backgroundValue)).toHaveLength(warnings);
  });

  it("evaluates fixed colors independently and excludes roles, lookalikes, malformed values, and comments", () => {
    const source = [
      "nui 1",
      "// color: #eeeeee",
      "style Low {",
      "  color: #eeeeee,",
      "}",
      "style High {",
      "  color: #0000ff,",
      "}",
      "style Role {",
      "  color: accent,",
      "}",
      'style "#eeeeee" {',
      "  color: #12345,",
      "}",
      "style Medium {",
      "  color: #f6f6f6,",
      "}"
    ].join("\n");

    const warnings = warningsFor(source, "#ffffff");
    expect(warnings).toHaveLength(2);
    const lowColorStart = source.indexOf("#eeeeee", source.indexOf("style Low"));
    expect(warnings.map((warning) => warning.range)).toEqual([
      { from: lowColorStart, to: lowColorStart + "#eeeeee".length },
      { from: source.indexOf("#f6f6f6"), to: source.indexOf("#f6f6f6") + "#f6f6f6".length }
    ]);
    expect(warnings.every((warning) => warning.severity === "warning")).toBe(true);
    expect(warnings.every((warning) => warning.code === "style-fixed-color-low-contrast")).toBe(true);
    expect(warnings.every((warning) => warning.source === "nuinuiCAD")).toBe(true);
  });

  it("warns once at a shared const's editable fixed-color literal, not at the references", () => {
    const source = [
      "nui 1",
      'const Shared: string = "#eeeeee"',
      'const Unused: string = "#f6f6f6"',
      "style Fill {", "  fill: Shared,", "}",
      "style Ink {", "  color: Shared,", "}"
    ].join("\n");
    const from = source.indexOf("#eeeeee");
    const session = createNuiLanguageSession(source);
    expect(session.sourceColorSwatches().map(({ hex }) => hex)).toEqual(["#eeeeee", "#f6f6f6"]);
    expect(warningsFor(source, "#ffffff")).toMatchObject([
      { code: "style-fixed-color-low-contrast", range: { from, to: from + 7 } }
    ]);
    expect(warningsFor(source.replace("#eeeeee", "#000000"), "#ffffff")).toEqual([]);
  });

  it("#2281 refreshes warnings, but not swatches, as a const switches between fill and color", () => {
    const source = [
      "nui 1",
      'const PaleFill: string = "#D0FBB2"',
      "style Swatch {", "  fill: PaleFill,", "}"
    ].join("\n");
    const session = createNuiLanguageSession(source);
    const from = source.indexOf("#D0FBB2");
    const range = { from, to: from + 7 };
    const expectedSwatches = [{ hex: "#D0FBB2", range,
      color: { red: 208 / 255, green: 251 / 255, blue: 178 / 255, alpha: 1 } }];
    const projected = () => fixedColorContrastWarningsFor({
      fixedColors: session.fixedColors(), background: "#F4F4F4"
    });
    expect(session.sourceColorSwatches()).toEqual(expectedSwatches);
    expect(projected()).toEqual([]);
    session.replaceSource(source.replace("fill:", "color:"));
    expect(session.sourceColorSwatches()).toEqual(expectedSwatches);
    expect(projected().map(warning => warning.range)).toEqual([range]);
    session.replaceSource(source);
    expect(session.sourceColorSwatches()).toEqual(expectedSwatches);
    expect(projected()).toEqual([]);
  });

  it("resolves a role backdrop against the active theme at a shared const's literal", () => {
    const source = [
      "nui 1",
      'const Ink: string = "#ffffff"',
      "style InkStyle {", "  color: Ink,", "}",
      "style Backdrop {", "  background: accent,", "}",
      'text Note[InkStyle, Backdrop] = label(text: "Note", anchor: (0, 0), size: 4)',
    ].join("\n");
    const fixedColors = createNuiLanguageSession(source).fixedColors();
    const background = "#ffffff";
    const from = source.indexOf("#ffffff");
    const warnings = (accent: string) => fixedColorContrastWarningsFor({
      fixedColors, background, theme: { ...LEGACY_CANVAS_THEME, background, accent },
    });
    expect(warnings("#222222")).toEqual([]);
    expect(warnings("#ffffff")).toMatchObject([
      { message: expect.stringContaining("Note"), range: { from, to: from + 7 } },
    ]);
  });

  it("uses already-resolved fixed colors and fails closed for unparseable backgrounds", () => {
    const source = styleSource(["#eeeeee"]);
    const session = createNuiLanguageSession(source);
    const fixedColors = session.fixedColors();
    expect(fixedColorContrastWarningsFor({
      fixedColors,
      background: "#ffffff"
    })).toHaveLength(1);
    expect(fixedColorContrastWarningsFor({
      fixedColors,
      background: "var(--vscode-editor-background)"
    })).toEqual([]);
  });
});

describe("Canvas theme warning observation lifecycle", () => {
  it("accepts only fresh current-session observations and reevaluates on invalidation", () => {
    const onDiagnosticsChanged = vi.fn();
    const onPreviewThemeChanged = vi.fn();
    let currentGeneration = 4;
    const feature = createCanvasThemeWarningFeature({
      onDiagnosticsChanged,
      currentThemeGeneration: () => currentGeneration,
      onPreviewThemeChanged
    });
    const sessionToken = {};
    const otherSessionToken = {};
    const source = styleSource(["#eeeeee"]);
    const session = createNuiLanguageSession(source);
    const fixedColors = session.fixedColors();
    const publication = {
      sessionToken,
      sessionDocumentUri: "file:///tmp/pattern.nui",
      sessionIsCurrent: true,
      currentDocumentVersion: 4,
      documentVersion: 4,
      generation: 4,
      theme: { ...LEGACY_CANVAS_THEME, background: "#ffffff" }
    };

    expect(feature.acceptCanvasThemePublication(publication)).toBe(true);
    expect(onDiagnosticsChanged).toHaveBeenCalledWith(publication.sessionDocumentUri);
    expect(feature.currentCanvasTheme()).toEqual(publication.theme);
    expect(feature.warningsFor({
      sessionToken,
      documentUri: publication.sessionDocumentUri,
      documentVersion: 4,
      fixedColors
    })).toHaveLength(1);
    expect(feature.acceptCanvasThemePublication({
      ...publication,
      documentVersion: 3,
      currentDocumentVersion: 3
    })).toBe(false);
    expect(feature.acceptCanvasThemePublication({
      ...publication,
      sessionToken: otherSessionToken
    })).toBe(false);
    expect(feature.acceptCanvasThemePublication({
      ...publication,
      sessionIsCurrent: false
    })).toBe(false);

    currentGeneration = 5;
    feature.invalidateCanvasThemeGeneration(currentGeneration);
    expect(feature.currentCanvasTheme()).toBeNull();
    expect(onPreviewThemeChanged).toHaveBeenCalledTimes(2);
    expect(onDiagnosticsChanged).toHaveBeenLastCalledWith(publication.sessionDocumentUri);

    expect(feature.acceptCanvasThemePublication({
      ...publication,
      generation: 4
    })).toBe(false);
    expect(feature.acceptCanvasThemePublication({
      ...publication,
      generation: 5,
      theme: { ...publication.theme, accent: "#123456" }
    })).toBe(true);
    expect(feature.currentCanvasTheme()).toEqual({ ...publication.theme, accent: "#123456" });

    feature.invalidateCanvasSession({
      sessionToken,
      sessionDocumentUri: publication.sessionDocumentUri
    });
    expect(feature.currentCanvasTheme()).toBeNull();
    expect(onPreviewThemeChanged).toHaveBeenCalledTimes(4);
    expect(JSON.parse(JSON.stringify(publication))).toEqual(publication);
    feature.dispose();
  });

  it("leaves no preview theme after the last current Canvas observation is removed", () => {
    const currentGeneration = 1;
    const feature = createCanvasThemeWarningFeature({
      onDiagnosticsChanged: vi.fn(),
      currentThemeGeneration: () => currentGeneration,
      onPreviewThemeChanged: vi.fn()
    });
    const firstToken = {};
    const secondToken = {};
    const theme = { ...LEGACY_CANVAS_THEME, background: "#ffffff" };
    const publication = (sessionToken: object, documentUri: string) => ({
      sessionToken,
      sessionDocumentUri: documentUri,
      sessionIsCurrent: true,
      currentDocumentVersion: 1,
      documentVersion: 1,
      generation: currentGeneration,
      theme
    });

    expect(feature.acceptCanvasThemePublication(publication(firstToken, "file:///first.nui"))).toBe(true);
    expect(feature.acceptCanvasThemePublication(publication(secondToken, "file:///second.nui"))).toBe(true);
    feature.removeCanvasSession({ sessionToken: firstToken, sessionDocumentUri: "file:///first.nui" });
    expect(feature.currentCanvasTheme()).toEqual(theme);
    feature.removeCanvasSession({ sessionToken: secondToken, sessionDocumentUri: "file:///second.nui" });
    expect(feature.currentCanvasTheme()).toBeNull();
    feature.dispose();
  });
});

describe("#2416 label contrast uses the effective background", () => {
  const source = (color: string, backdrop: string, shapes: readonly string[]) => [
    "nui 1", "style Ink {", "  color: " + color + ",", "}",
    "style Plate {", "  background: " + backdrop + ",", "}",
    "style Clear {", "  background: none,", "}", ...shapes,
  ].join("\n");
  const backed = 'text Backed[Ink, Plate] = label(text: "AB", anchor: (0, 0), size: 4)';
  const bare = 'text Bare[Ink, Plate, Clear] = label(text: "AB", anchor: (10, 0), size: 4)';
  const line = 'line Ordinary[Ink, Plate] = segment(start: (0, 0), end: (10, 0))';
  it("does not warn white on dark even when the surrounding Canvas is light", () => {
    expect(warningsFor(source("#FFFFFF", "#333333", [backed]), "#FFFFFF")).toEqual([]);
    expect(warningsFor(source("#FFFFFF", "#333333", [backed]), "#222222")).toEqual([]);
  });
  it("warns white on a white text background even when the Canvas is dark", () => {
    const warning = warningsFor(source("#FFFFFF", "#FFFFFF", [backed]), "#222222")[0];
    expect(warning?.message).toContain("Backed");
    const text = source("#FFFFFF", "#FFFFFF", [backed]);
    expect(text.slice(warning?.range.from, warning?.range.to)).toBe("#FFFFFF");
  });
  it("reports the failing backdrop-less text when the same Style also has a good use", () => {
    const warnings = warningsFor(source("#FFFFFF", "#333333", [backed, bare]), "#FFFFFF");
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.message).toContain("Bare");
    expect(warnings[0]?.message).not.toContain("Backed");
  });
  it("keeps the legacy Canvas warning when the fixed color is also applied to a non-text drawable", () => {
    const warnings = warningsFor(source("#FFFFFF", "#333333", [backed, line]), "#FFFFFF");
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.message).toContain("current Canvas background");
  });
});
