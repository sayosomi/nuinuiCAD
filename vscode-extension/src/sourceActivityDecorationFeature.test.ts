import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { evaluateElementsReference } from "../../src/geometry/evaluationEngine";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import { createElementPresentationStatusIndex } from "../../src/model/elementPresentationStatus";
import { createLanguageAnalysisSession } from "./languageAnalysisSession";

const activitySource = [
  "nui 1",
  "point Ordinary = coordinate(x: 7, y: 8)",
  "role seam (name: \"seam\")",
  "view Draft (default: false, seam: false)",
  "activeView Draft",
  "point HiddenSelf = coordinate(x: 0, y: 0, visible: false)",
  "point DisabledSelf = coordinate(x: 1, y: 1, enabled: false)",
  "group HiddenGroup (visible: false) {",
  "  point HiddenByGroup = coordinate(x: 2, y: 2)",
  "}",
  "group DisabledGroup (enabled: false) {",
  "  point DisabledByGroup = coordinate(x: 3, y: 3)",
  "}",
  "group ProfileGroup (roles: [seam]) {",
  "  point HiddenByProfile = coordinate(x: 4, y: 4)",
  "}",
  "if (false) {",
  "  point ConditionInactive = coordinate(x: 5, y: 5)",
  "}",
  "point MultiHidden = coordinate(",
  "  x: 0,",
  "  y: 0,",
  "  visible: false",
  ")"
].join("\n");

describe("#1840 controls for native Source fade removal", () => {
  it("preserves shared authored, inherited, view and conditional activity", () => {
    const snapshot = createLanguageAnalysisSession(activitySource).runtimeEvaluationSnapshot();
    if (!snapshot) throw new Error("expected exact-current compiled Source");
    const { compiled } = snapshot;
    const { document } = compiled;
    const evaluation = evaluateElementsReference(document.elements, buildEvaluationOptions({
      compiledDocument: compiled, evaluationLimitIndex: document.evaluationLimitIndex
    }));
    const statuses = createElementPresentationStatusIndex({
      elements: document.elements,
      evaluation,
      groupFoldById: new Map(),
      visibilityProfiles: document.visibilityProfiles,
      activeVisibilityProfileId: document.activeVisibilityProfileId
    });
    const statusFor = (name: string) => {
      const element = document.elements.find(item => item.name === name);
      if (!element) throw new Error(`missing fixture element ${name}`);
      const status = statuses.get(element.id);
      if (!status) throw new Error(`missing fixture status ${name}`);
      return status;
    };

    expect(statusFor("HiddenSelf")).toMatchObject({ hiddenSelf: true, disabledSelf: false });
    expect(statusFor("HiddenByGroup")).toMatchObject({ hiddenByGroup: true, disabledByGroup: false });
    expect(statusFor("HiddenByProfile")).toMatchObject({ hiddenByProfile: true });
    expect(statusFor("MultiHidden")).toMatchObject({ hiddenSelf: true });
    expect(statusFor("DisabledSelf")).toMatchObject({ disabledSelf: true, isEvaluated: false });
    expect(statusFor("DisabledByGroup")).toMatchObject({ disabledByGroup: true, isEvaluated: false });
    expect(statusFor("ConditionInactive")).toMatchObject({ conditionInactive: true, isEvaluated: false });
    const ordinary = statusFor("Ordinary");
    expect(ordinary).toMatchObject({ hiddenSelf: false, disabledSelf: false, isEvaluated: true });
    expect(evaluation.computedGeometry.get(ordinary.elementId)).toMatchObject({ kind: "point", x: 7, y: 8 });
    expect(evaluation.errors).toEqual([]);
  });

  it("does not declare obsolete Source activity color contributions", async () => {
    const manifest = JSON.parse(await readFile(resolve(process.cwd(), "vscode-extension/package.json"), "utf8")) as {
      contributes?: { colors?: unknown };
    };
    expect(manifest.contributes).toBeDefined();
    expect(manifest.contributes).not.toHaveProperty("colors");
  });
});
