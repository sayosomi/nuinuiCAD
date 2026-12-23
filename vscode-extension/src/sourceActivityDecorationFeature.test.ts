import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { evaluateElementsReference } from "../../src/geometry/evaluationEngine";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import { createElementPresentationStatusIndex } from "../../src/model/elementPresentationStatus";
import { createLanguageAnalysisSession } from "./languageAnalysisSession";

const retiredActivitySource = [
  "nui 1","point Hidden = coordinate(x:0,y:0,visible:false)","point Disabled = coordinate(x:1,y:1,enabled:false)"
].join("\n");
const activitySource = [
  "nui 1","point Ordinary = coordinate(x:7,y:8)",
  "namespace Scope {","point VisibleInNamespace=coordinate(x:2,y:2)","}",
  "if (false) {","point ConditionInactive=coordinate(x:5,y:5)","}",
  "if (true) {","point ConditionActive=coordinate(x:6,y:6)","}"
].join("\n");

describe("#1840 controls for native Source fade removal", () => {
  it("rejects retired Source gates and preserves actual conditional activity", () => {
    expect(createLanguageAnalysisSession(retiredActivitySource).runtimeEvaluationSnapshot()).toBeNull();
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


    });
    const statusFor = (name: string) => {
      const element = document.elements.find(item => item.name === name);
      if (!element) throw new Error(`missing fixture element ${name}`);
      const status = statuses.get(element.id);
      if (!status) throw new Error(`missing fixture status ${name}`);
      return status;
    };

    expect(statusFor("VisibleInNamespace")).toMatchObject({hiddenSelf:false,disabledSelf:false,isEvaluated:true});
    expect(statusFor("ConditionActive")).toMatchObject({conditionInactive:false,isEvaluated:true});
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
