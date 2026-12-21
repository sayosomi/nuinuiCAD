import { describe, expect, it } from "vitest";
import type { GroupElement } from "../types/geometry";
import {
  DrawingModifierInspectionDecodeError,
  evaluationPayloadToResult,
  evaluationResultToPayload,
  type EvaluationPayload
} from "./evaluationPayload";
import { evaluateElements } from "./evaluate";
import { effectiveDrawingModifierResolutionsFromResult } from "../model/drawingModifierInspection";

const groupElement = (modifierNames: string[] = ["detail"]): GroupElement => ({
  id: "group",
  name: "group",
  type: "group",
  activity: "visible",
  modifierNames
});

describe("Drawing Modifier inspection evaluation payload", () => {
  it("round-trips winner-only metadata through the production JSON boundary", () => {
    const result = evaluateElements([groupElement()], {
      drawingModifiers: [{
        name: "detail",
        widthPx: 2,
        lineType: "dashed",
      }],
    });

    const payload = evaluationResultToPayload(result);
    expect(payload.effectiveDrawingModifierResolutions).toEqual([{
      elementId: "group",
      resolution: expect.objectContaining({
        widthPx: {
          value: 2,
          winner: {
            ownerElementId: "group",
            modifierName: "detail",
          }
        },
        lineType: {
          value: "dashed",
          winner: {
            ownerElementId: "group",
            modifierName: "detail",
          }
        }
      })
    }]);

    const decoded = evaluationPayloadToResult(payload);
    expect(effectiveDrawingModifierResolutionsFromResult(decoded).get("group")?.widthPx).toEqual({
      value: 2,
      winner: {
        ownerElementId: "group",
        modifierName: "detail"
      }
    });
  });

  it("preserves explicit zero width and rejects negative inspected widths", () => {
    const result = evaluateElements([groupElement(["zero"])], {
      drawingModifiers: [{ name: "zero", widthPx: 0 }]
    });
    const payload = evaluationResultToPayload(result);
    expect(payload.effectiveDrawingModifierResolutions?.[0]?.resolution.widthPx).toEqual({
      value: 0,
      winner: { ownerElementId: "group", modifierName: "zero" }
    });
    expect(evaluationPayloadToResult(payload).effectiveDrawingModifierResolutions?.get("group")?.widthPx.value).toBe(0);

    const invalid = structuredClone(payload);
    invalid.effectiveDrawingModifierResolutions![0]!.resolution.widthPx.value = -0.1;
    expect(() => evaluationPayloadToResult(invalid)).toThrow(DrawingModifierInspectionDecodeError);
  });

  it("fails closed on malformed Rust winner metadata", () => {
    const payload: EvaluationPayload = {
      computedGeometry: [],
      errors: [],
      warnings: [],
      evaluatedElementIds: [],
      evaluationLimitIndex: 0,
      effectiveVisibleElementIds: [],
      effectiveEnabledElementIds: [],
      effectiveDrawingModifierResolutions: [{
        elementId: "group",
        resolution: {
          visible: { value: true, winner: null },
          widthPx: {
            value: 2,
            winner: {
              ownerElementId: "group",
              modifierName: "detail",
              unexpectedProfile: "profile-print"
            }
          },
          lineType: { value: "solid", winner: null },
          color: { value: { kind: "themeRole", role: "foreground" }, winner: null },
          fill: { value: null, winner: null },
          fillOpacity: { value: 1, winner: null },
          background: { value: { kind: "none" }, winner: null }
        }
      } as never]
    };

    expect(() => evaluationPayloadToResult(payload)).toThrow(DrawingModifierInspectionDecodeError);
  });

  it("round-trips explicit no-fill, fill opacity, and their winners strictly", () => {
    const result = evaluateElements([{
      ...groupElement(),
      modifierNames: ["base", "clear"]
    }], {
      drawingModifiers: [
        { name: "base", fill: { kind: "fixed", hex: "#123456" }, fillOpacity: 0.25 },
        { name: "clear", fill: { kind: "none" } }
      ]
    });
    const payload = evaluationResultToPayload(result);
    expect(payload.effectiveDrawingModifierResolutions?.[0]?.resolution.fill).toEqual({
      value: { kind: "none" },
      winner: { ownerElementId: "group", modifierName: "clear" }
    });
    expect(payload.effectiveDrawingModifierResolutions?.[0]?.resolution.fillOpacity).toEqual({
      value: 0.25,
      winner: { ownerElementId: "group", modifierName: "base" }
    });
    expect(evaluationPayloadToResult(payload).effectiveDrawingModifierResolutions?.get("group")).toEqual(
      result.effectiveDrawingModifierResolutions?.get("group")
    );
  });

  it("rejects malformed fill colors and out-of-range fill opacity at the payload boundary", () => {
    const baseline = evaluationResultToPayload(evaluateElements([groupElement()]));
    const original = baseline.effectiveDrawingModifierResolutions![0]!.resolution;
    for (const resolution of [
      { ...original, fill: { value: { kind: "fixed" as const, hex: "#12345" }, winner: null } },
      { ...original, fillOpacity: { value: 1.1, winner: null } }
    ]) {
      expect(() => evaluationPayloadToResult({
        ...baseline,
        effectiveDrawingModifierResolutions: [{ elementId: "group", resolution }]
      })).toThrow(DrawingModifierInspectionDecodeError);
    }
  });
});

it("decodes exactly one example Style owner with its required definition identity", () => {
  const template = evaluationResultToPayload(evaluateElements([groupElement()], {
    drawingModifiers: [{ name: "detail", widthPx: 2 }],
  }));
  const owner = { ownerExampleSourceIdentity: "source-example:0:5:trial", modifierName: "detail",
    modifierSourceIdentity: "source-style:0:6:detail" };
  const withWinner = (winner: unknown) => {
    const payload = structuredClone(template);
    const resolution = payload.effectiveDrawingModifierResolutions![0]!.resolution;
    Object.assign(resolution.widthPx, { winner });
    return payload;
  };
  expect(evaluationPayloadToResult(withWinner(owner)).effectiveDrawingModifierResolutions?.get("group")?.widthPx.winner).toEqual(owner);
  for (const winner of [
    { ...owner, ownerElementId: "group" },
    { ...owner, ownerExampleSourceIdentity: "" },
    { ...owner, modifierSourceIdentity: "" },
    { ownerExampleSourceIdentity: owner.ownerExampleSourceIdentity, modifierName: "detail" },
    { modifierName: "detail", modifierSourceIdentity: owner.modifierSourceIdentity }
  ]) {
    expect(() => evaluationPayloadToResult(withWinner(winner))).toThrow(DrawingModifierInspectionDecodeError);
  }
});

it("#2416 requires exact background paint and winner on the inspection wire", () => {
  const payload = evaluationResultToPayload(evaluateElements([groupElement()], {
    drawingModifiers: [{ name:"detail", background:{ kind:"fixed", hex:"#333333" } }]
  }));
  const resolved = evaluationPayloadToResult(payload).effectiveDrawingModifierResolutions?.get("group");
  expect(resolved?.background).toEqual({
    value: { kind:"fixed", hex:"#333333" }, winner: { ownerElementId:"group", modifierName:"detail" }
  });
  const missing = structuredClone(payload);
  const unresolved = missing.effectiveDrawingModifierResolutions![0]!.resolution;
  Reflect.deleteProperty(unresolved, "background");
  expect(() => evaluationPayloadToResult(missing)).toThrow(/malformed resolution/);
  for (const value of [null, { kind:"fixed", hex:"#1234" }, { kind:"none", ignored:true }, { kind:"themeRole", role:"unknown" }]) {
    const malformed = structuredClone(payload);
    Object.assign(malformed.effectiveDrawingModifierResolutions![0]!.resolution.background, { value });
    expect(() => evaluationPayloadToResult(malformed)).toThrow(/resolution\.background/);
  }
});

it("keeps an auto-contrast recipe in the text backdrop slot only", () => {
  const recipe = { kind: "autoContrast", foreground: "DMC300" } as const;
  const payload = evaluationResultToPayload(evaluateElements([groupElement()], {
    drawingModifiers: [{ name: "detail", background: recipe }]
  }));
  expect(evaluationPayloadToResult(JSON.parse(JSON.stringify(payload))).effectiveDrawingModifierResolutions?.get("group")?.background)
    .toEqual({ value: recipe, winner: { ownerElementId: "group", modifierName: "detail" } });
  const badFill = structuredClone(payload);
  Object.assign(badFill.effectiveDrawingModifierResolutions![0]!.resolution.fill, { value: recipe });
  expect(() => evaluationPayloadToResult(badFill)).toThrow(DrawingModifierInspectionDecodeError);
  const badBackground = structuredClone(payload);
  Object.assign(badBackground.effectiveDrawingModifierResolutions![0]!.resolution.background, {
    value: { ...recipe, foreground: null }
  });
  expect(() => evaluationPayloadToResult(badBackground)).toThrow(DrawingModifierInspectionDecodeError);
});
