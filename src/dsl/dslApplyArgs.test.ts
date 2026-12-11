import { describe, expect, it } from "vitest";
import { compileDslDocument, numericLiteralSourceProjection, createElementNameContext } from "@nuinuicad/nui-language";
import { createCadElement } from "@nuinuicad/nui-language";
import { derivedAnchor, referenceAnchor } from "../model/pointAnchors";
import { getParameterValue } from "@nuinuicad/nui-language";
import { findParameterDefinition } from "@nuinuicad/nui-language";
import type { CadElement, CadElementType } from "../types/geometry";
import { scanCallArgs, type ScannedArg } from "@nuinuicad/nui-language";
import { applyArgs, geometryLineConsumerPolicyFor, type DslApplyArgsResolvers } from "@nuinuicad/nui-language";
import { constructionFor, type DslConstructionSpec } from "@nuinuicad/nui-language";
import { createNameIndex } from "@nuinuicad/nui-language";

const references: CadElement[] = [
  { id: "p1", name: "A", type: "freePoint", activity: "visible", x: 0, y: 0 },
  { id: "p2", name: "B", type: "freePoint", activity: "visible", x: 10, y: 0 },
  { id: "p3", name: "C", type: "freePoint", activity: "visible", x: 20, y: 0 },
  { id: "l1", name: "AB", type: "line", activity: "visible", startPoint: referenceAnchor("p1"), endPoint: referenceAnchor("p2") },
  { id: "l2", name: "CD", type: "line", activity: "visible", startPoint: referenceAnchor("p2"), endPoint: referenceAnchor("p3") },
];

const index = createNameIndex(references);
const resolvers: DslApplyArgsResolvers = {
  index,
  line: 7,
  elementsForExpressions: references,
  nameContext: createElementNameContext(references),

  createIntermediateId: () => "generated-mid",
};

const sample = (type: CadElementType) =>
  createCadElement(type, [], { createId: (elementType) => `${elementType}-id`, referenceElements: references });

const arg = (key: string | null, value: string): ScannedArg => ({
  key,
  keySpan: key ? { start: 0, end: key.length } : null,
  value,
  valueSpan: { start: key ? key.length + 2 : 0, end: key ? key.length + value.length + 2 : value.length },
});

const valueFor = (element: CadElement, parameterKey: string) => {
  const definition = findParameterDefinition(element, parameterKey)!;
  switch (definition.kind) {
    case "number": return "12";
    case "boolean": return "true";
    case "reference": return "A";
    case "lineEndpointReference": return "AB.end";
    case "lineReference": return "AB";
    case "lineReferenceList": return "[AB, CD]";
    case "pointReferenceList": return "[A, B]";
    case "text": return '"a value"';
    case "choice": return `@${definition.choiceOptions![0]}`;
  }
};

it("preserves an incomplete arithmetic field for evaluation", () => {
  const spec = constructionFor("line", "polar")!;
  const result = applyArgs(
    sample("angleLengthLine"),
    spec,
    [arg("start", "A"), arg("length", "20"), arg("angle", "90 +")],
    resolvers
  );
  expect(result.diagnostics).toEqual([]);
  expect(result.element).toMatchObject({ angleDeg: { kind: "expression", expression: "90 +" } });
});

describe("#2178 drawable exponent literals", () => {
  const applyX = (source: string) =>
    applyArgs(sample("freePoint"), constructionFor("point", "coordinate")!,
      [arg("x", source), arg("y", "0")], resolvers);

  it.each([
    ["5e-08", 0.00000005], ["2e-08", 0.00000002], ["2e+1", 20],
    ["1.25E-1", 0.125], [".5E+2", 50], ["2e1", 20],
    ["5e-08(step: 1e-2, min: 0, max: 1)", 0.00000005],
  ] as const)("preserves existing numeric lowering for %s", (source, expected) => {
    const result = applyX(source);
    expect(result.diagnostics).toEqual([]);
    expect(getParameterValue(result.element, "x")).toBe(expected);
  });

  it.each(["5e-", "5e-08+1", "2e+999", "5e-08xyz", "-5e-08", "+2e1",
    "5e-08(min: -1)", "5e-08(step: +1)"])("does not admit %s as a drawable exponent literal", source => {
    const result = applyX(source);
    expect(result.diagnostics.map(diagnostic => diagnostic.code)).toContain("trailing-token");
    expect(getParameterValue(result.element, "x")).toBe(getParameterValue(sample("freePoint"), "x"));
  });

  it("keeps exponent annotation options and projects their raw Source spans", () => {
    const raw = "5e-08(step: 1e-2, min: 0, max: 1)";
    const source = "nui 1\npoint P = coordinate(x: " + raw + ", y: 0)";
    const compiled = compileDslDocument(source);
    expect(compiled.diagnostics).toEqual([]);
    const owner = compiled.statements.find(statement => statement.name === "P");
    const arg = owner?.attrs.find(attribute => attribute.key === "x");
    expect(arg?.value).toBe(raw);
    const origin = source.indexOf(raw);
    expect(arg?.physicalSpan?.segments).toEqual([{ from: origin, to: origin + raw.length }]);
    const annotation = numericLiteralSourceProjection(arg!.value);
    expect(annotation.error).toBeNull();
    expect(annotation.annotations).toHaveLength(1);
    expect(annotation.annotations[0]).toMatchObject({ span: { start: 5, end: raw.length },
      options: { step: 0.01, min: 0, max: 1 } });
    expect(annotation.annotations[0].optionSpans.map(option => [
      source.slice(origin + option.keySpan.start, origin + option.keySpan.end),
      source.slice(origin + option.valueSpan.start, origin + option.valueSpan.end)
    ])).toEqual([["step", "1e-2"], ["min", "0"], ["max", "1"]]);
  });

  it("preserves the invalid numeric metadata diagnostic without lowering its prefix", () => {
    const result = applyX("5e-08(step=1)");
    expect(result.diagnostics.map(diagnostic => diagnostic.code)).toEqual(["invalid-number-literal-options"]);
    expect(getParameterValue(result.element, "x")).toBe(getParameterValue(sample("freePoint"), "x"));
  });
});

const populatedArgs = (spec: DslConstructionSpec, element: CadElement) =>
  spec.args.flatMap((definition) => {
    if (definition.special === "intermediates") return [arg(definition.arg, "[knot(point: C, angle: 45, incoming: 20, outgoing: 25)]")];
    if (definition.special) return [];
    if (definition.arg === "ratio" && spec.exclusiveGroups?.some((group) => group.includes("distance"))) return [];
    return [arg(definition.positional ? null : definition.arg, valueFor(element, definition.parameterKey ?? definition.arg))];
  });

const specs = [
  ["point", "coordinate"], ["point", "offset"], ["point", "polar"], ["point", "between"],
  ["point", "onLine"], ["point", "intersection"], ["point", "tangentOffset"], ["line", "segment"],
  ["line", "polar"], ["line", "offset"], ["line", "split"],
  ["line", "mirrorCopy"],
  ["mutation", "extend"], ["mutation", "move"], ["mutation", "mirrorMove"], ["mutation", "edge"],
  ["mutation", "reverse"],
  ["curve", "bezier"], ["arc", "arc"], ["arc", "through"], ["arc", "corner"], ["text", "label"],
  ["image", "image"], ["group", ""], ["if", ""], ["for", ""],
] as const;

describe("DSL nui 1 compiler argument application", () => {
  it("classifies the complete current line consumer matrix once at the apply boundary", () => {
    const expected: Array<[CadElementType, string, "readOnly" | "identityMutation"]> = [
      ["intersectionPoint", "line1Id", "readOnly"],
      ["intersectionPoint", "line2Id", "readOnly"],
      ["lineTangentOffsetPoint", "baseLineId", "readOnly"],
      ["bezierExtremePoint", "baseLineId", "readOnly"],
      ["bezierBulgePoint", "baseLineId", "readOnly"],
      ["splitLine", "baseLineId", "identityMutation"],
      ["commonTangentLine", "firstLineId", "readOnly"],
      ["commonTangentLine", "secondLineId", "readOnly"],
      ["pathReverse", "targetLineId", "identityMutation"],
      ["offsetLine", "baseLineIds", "readOnly"],
      ["copyLine", "baseLineIds", "readOnly"],
      ["symmetricCopyLine", "baseLineIds", "readOnly"],
      ["move", "baseLineIds", "identityMutation"],
      ["symmetricMove", "baseLineIds", "identityMutation"],
      ["lineDivisionPoint", "endpoint", "readOnly"],
      ["cornerRadiusArcLine", "endpoint1", "identityMutation"],
      ["cornerRadiusArcLine", "endpoint2", "identityMutation"],
      ["edge", "endpoint1", "identityMutation"],
      ["edge", "endpoint2", "identityMutation"],
      ["extendTrim", "endpoint", "identityMutation"],
    ];

    expect(expected.every(([type, key, policy]) => geometryLineConsumerPolicyFor(type, key) === policy)).toBe(true);
    expect(geometryLineConsumerPolicyFor("offsetLine", "offset")).toBeUndefined();
  });

  it("applies populated and minimal arguments for every registry construction", () => {
    for (const [category, construction] of specs) {
      const spec = constructionFor(category, construction)!;
      const base = sample(spec.elementType);
      const prepared = { ...base, ...spec.preset } as CadElement;
      const minimal = applyArgs(base, spec, [], resolvers);
      expect(minimal.diagnostics).toEqual([]);
      expect(minimal.element).toMatchObject({ ...base, ...spec.preset });

      const applied = applyArgs(base, spec, populatedArgs(spec, prepared), resolvers);
      expect(applied.diagnostics).toEqual([]);
      expect(applied.element).toMatchObject({ type: spec.elementType, ...spec.preset });
      for (const definition of spec.args.filter((item) => !item.special)) {
        // The exclusive-group non-selected side (ratio, when distance is the
        // populated arg) has no value under the DivisionPlacement union -- it's
        // not a gap, it's the point of the union (see dslApplyArgs.ts::05).
        if (definition.arg === "ratio" && spec.exclusiveGroups?.some((group) => group.includes("distance"))) continue;
        const parameterKey = definition.parameterKey ?? definition.arg;
        const value = getParameterValue(applied.element, parameterKey);
        expect(value).not.toBeUndefined();
      }
    }
  });

  it("uses parameter kinds, placement selection, and special arguments deterministically", () => {
    const division = sample("divisionPoint");
    const between = applyArgs(division, constructionFor("point", "between")!, [
      arg("start", "A"), arg("end", "B"), arg("ratio", "0.25"),
      arg("enabled", "false"),
    ], resolvers);
    expect(between.element).toMatchObject({
      startPoint: referenceAnchor("p1"), endPoint: referenceAnchor("p2"),
      placement: { kind: "ratio", value: 0.25 }, enabled: false, visible: true, activity: "disabled",
    });

    const curve = applyArgs(sample("bezierCurve"), constructionFor("curve", "bezier")!, [
      arg("start", "A"), arg("end", "B"), arg("intermediates", "[knot(point: C, angle: 45, incoming: 20, outgoing: 25)]"),
    ], resolvers);
    expect(curve.element).toMatchObject({
      intermediatePoints: [expect.objectContaining({ id: "generated-mid", point: referenceAnchor("p3"), handleAngleDeg: 45 })],
    });

  });

  it("characterizes DivisionPlacement: applyArgs resolves both distance/ratio to distance in isolation", () => {
    // 04: exclusivityの「同時に指定できません」診断はdslCallParser.ts側だけが出す。applyArgs単体は
    // 診断を出さず、group.find(["distance","ratio"]の並び順)でdistanceを選ぶ。ただしv2の
    // フル文書compileはこの診断がある時点でapplyArgsへ到達せず即座にdocument:nullとなる
    // (dslCompiler.test.tsのDivisionPlacement characterizationを参照)。この2つの事実は
    // 別レイヤーの挙動であり矛盾ではない。
    const between = applyArgs(sample("divisionPoint"), constructionFor("point", "between")!, [
      arg("start", "A"), arg("end", "B"), arg("distance", "7"), arg("ratio", "0.9"),
    ], resolvers);

    expect(between.element).toMatchObject({ placement: { kind: "distance", value: 7 } });
    expect(between.diagnostics).toEqual([]);

    const onLine = applyArgs(sample("lineDivisionPoint"), constructionFor("point", "onLine")!, [
      arg("from", "AB.end"), arg("distance", "3"), arg("ratio", "0.4"),
    ], resolvers);

    expect(onLine.element).toMatchObject({ placement: { kind: "distance", value: 3 } });
    expect(onLine.diagnostics).toEqual([]);
  });

  it("ignores a color argument on a mutation-category type with no color parameter definition", () => {
    // Defence in depth: dslCallParser.ts's validateArgs already rejects
    // color: on a mutation statement at parse time (color-unsupported); this
    // only exercises applyArgs's own guard for a caller that skips that gate.
    const edge = sample("edge");
    expect(findParameterDefinition(edge, "colorId")).toBeUndefined();
    const result = applyArgs(edge, constructionFor("mutation", "edge")!, [arg("color", "cut-red")], resolvers);
    expect(result.diagnostics).toEqual([]);
    expect(result.element).not.toHaveProperty("colorId");
  });

  it("resolves each reference, endpoint, list, choice, text, and coordinate kind", () => {
    const offset = applyArgs(sample("offsetPoint"), constructionFor("point", "offset")!, [
      arg("from", "A"), arg("dx", "width * 2"), arg("dy", "-5"),
    ], resolvers);
    expect(offset.element).toMatchObject({
      fromPoint: referenceAnchor("p1"), dx: { kind: "expression", expression: "width * 2" }, dy: -5,
    });

    const onLine = applyArgs(sample("lineDivisionPoint"), constructionFor("point", "onLine")!, [
      arg("from", "AB.end"), arg("distance", "20"),
    ], resolvers);
    expect(onLine.element).toMatchObject({
      endpoint: { lineId: "l1", endpointKey: "end" },
      placement: { kind: "distance", value: 20 },
    });

    const offsetLine = applyArgs(sample("offsetLine"), constructionFor("line", "offset")!, [
      arg("sources", "[AB, CD]"), arg("side", "@right"), arg("closed", "true"),
    ], resolvers);
    expect(offsetLine.element).toMatchObject({ baseLineIds: ["l1", "l2"], side: "right", closed: true });

    const label = applyArgs(sample("text"), constructionFor("text", "label")!, [
      arg("text", '"前身頃"'), arg("anchor", "none"), arg("size", "4"),
    ], resolvers);
    expect(label.element).toMatchObject({ text: "前身頃", anchor: null, fontSize: 4 });

    const image = applyArgs(sample("image"), constructionFor("image", "image")!, [
      arg("source", '"front.png"'), arg("origin", "(10, 20)"),
    ], resolvers);
    expect(image.element).toMatchObject({
      sourcePath: "front.png", originPoint: { mode: "coordinate", x: 10, y: 20 },
    });
  });

  it("accepts none only for parameters projected as optional values", () => {
    const label = applyArgs(sample("text"), constructionFor("text", "label")!, [
      arg("anchor", "none")
    ], resolvers);
    expect(label.diagnostics).toEqual([]);
    expect(label.element).toMatchObject({ anchor: null });

    const offset = applyArgs(sample("offsetPoint"), constructionFor("point", "offset")!, [
      arg("from", "none")
    ], resolvers);
    expect(offset.diagnostics).toEqual([
      expect.objectContaining({
        code: "optional-value-required",
        logicalSpan: expect.any(Object),
        presentation: { key: "diagnostic.optional-value-required" }
      })
    ]);
    expect(offset.element).toMatchObject({ fromPoint: referenceAnchor("p1") });
  });

  it("does not coerce a comparison result into a numeric construction argument", () => {
    const result = applyArgs(sample("freePoint"), constructionFor("point", "coordinate")!, [
      arg("x", "1 < 2")
    ], resolvers);
    expect(result.diagnostics).toEqual([
      expect.objectContaining({ code: "scalar-type-mismatch" })
    ]);
    expect(result.element.type).toBe("freePoint");
    if (result.element.type === "freePoint") expect(result.element.x).toBe(0);
  });

  it("rejects a point inside a line-reference array", () => {
    const result = applyArgs(sample("offsetLine"), constructionFor("line", "offset")!, [
      arg("sources", "[A]")
    ], resolvers);
    expect(result.element.type).toBe("offsetLine");
    if (result.element.type === "offsetLine") expect(result.element.baseLineIds).toEqual(["p1"]);
    expect(result.diagnostics).toEqual([
      expect.objectContaining({ code: "geometry-reference-type-mismatch" })
    ]);
  });

  it("returns compiler-owned metadata and retains unresolved references with warnings", () => {
    const result = applyArgs(sample("offsetLine"), constructionFor("line", "offset")!, [
      arg("sources", "[missing]"), arg("id", "line-id"), arg("parent", "parent-token"), arg("branch", "else"),
    ], resolvers);
    expect(result.metadata).toEqual({ id: "line-id", parent: "parent-token", branch: "else" });
    expect(result.element).toMatchObject({ baseLineIds: ["missing"] });
    expect(result.diagnostics).toEqual([expect.objectContaining({ severity: "warning", message: "参照先が見つかりません: missing" })]);
  });

  it("rejects properties in lineReference and lineReferenceList roles without dropping them", () => {
    const validList = applyArgs(sample("offsetLine"), constructionFor("line", "offset")!, [
      arg("sources", "[AB]")
    ], resolvers);
    expect(validList.element).toMatchObject({ baseLineIds: ["l1"] });
    expect(validList.diagnostics).toEqual([]);

    const invalidList = applyArgs(sample("offsetLine"), constructionFor("line", "offset")!, [
      arg("sources", "[AB.end]")
    ], resolvers);
    expect(invalidList.element).toMatchObject({ baseLineIds: ["AB.end"] });
    expect(invalidList.diagnostics).toEqual([
      expect.objectContaining({
        code: "invalid-source-reference",
        severity: "error",
        message: expect.stringContaining("property")
      })
    ]);
    expect(invalidList.diagnostics[0].logicalSpan).toEqual({ start: 13, end: 16 });

    const invalidSingle = applyArgs(sample("splitLine"), constructionFor("line", "split")!, [
      arg("source", "AB.length"), arg("at", "AB.start")
    ], resolvers);
    expect(invalidSingle.element).toMatchObject({ baseLineId: "AB.length", splitPoint: derivedAnchor("l1", "start") });
    expect(invalidSingle.diagnostics).toEqual([
      expect.objectContaining({ code: "invalid-source-reference", severity: "error" })
    ]);
  });

  it("preserves structured diagnostics for empty join paths", () => {
    const result = applyArgs(sample("joinedPath"), constructionFor("line", "join")!, [
      arg("paths", "[]")
    ], resolvers);

    expect(result.element).toMatchObject({ type: "joinedPath", pathIds: [] });
    expect(result.diagnostics).toEqual([
      expect.objectContaining({
        severity: "error",
        code: "join-empty-paths",
        presentation: { key: "diagnostic.join-empty-paths" },
        message: "join の paths には少なくとも1つの path を指定してください。"
      })
    ]);
  });

  it("rejects immutable geometry mutation targets through the resolver boundary", () => {
    const target = {
      kind: "geometryValue" as const,
      occurrence: { sourceStatementId: "value-statement", instancePath: [] },
      geometryType: "line" as const
    };
    const result = applyArgs(sample("splitLine"), constructionFor("line", "split")!, [
      arg("source", "Value"), arg("at", "AB.start")
    ], {
      ...resolvers,
      resolveLineReferenceTarget: () => target
    });

    expect(result.element).toMatchObject({ baseLineId: "Value", splitPoint: derivedAnchor("l1", "start") });
    expect(result.diagnostics).toEqual([
      expect.objectContaining({
        severity: "error",
        code: "geometry-value-mutation-target-unsupported",
        presentation: { key: "diagnostic.geometry-value-mutation-target-unsupported" },
        message: "immutable geometry value は mutation target にできません。"
      })
    ]);
  });

  it("retains the canonical selected snapshot while keeping split publication on the drawable owner", () => {
    const target = {
      kind: "drawable" as const,
      elementId: "l1",
      geometryType: "line" as const,
      stagePath: ["base"]
    };
    const recorded = new Map<string, unknown>();
    const result = applyArgs(sample("splitLine"), constructionFor("line", "split")!, [
      arg("source", "AB.base"), arg("at", "AB.start")
    ], {
      ...resolvers,
      resolveLineReferenceTarget: () => target,
      recordGeometryInputTarget: (_elementId, parameterKey, selected) => recorded.set(parameterKey, selected)
    });

    expect(result.element).toMatchObject({ baseLineId: "l1" });
    expect(recorded.get("baseLineId")).toEqual(target);
    expect(result.diagnostics).toEqual([]);
  });

  it("consumes P2 scanned argument output without depending on parser wiring", () => {
    const source = "point A = coordinate(x: 10,y: -5)";
    const open = source.indexOf("(");
    const scanned = scanCallArgs(source, { start: open + 1, end: source.length - 1 });
    const result = applyArgs(sample("freePoint"), constructionFor("point", "coordinate")!, scanned.args, resolvers);
    expect(result).toMatchObject({ element: { x: 10, y: -5 }, diagnostics: [] });
  });
});

describe("nui 1 enabled/visible gate lowering", () => {
  it("lowers direct visible and enabled gates to the derived status projection", () => {
    const visible = applyArgs(sample("freePoint"), constructionFor("point", "coordinate")!, [arg("visible", "false")], resolvers);
    expect(visible.diagnostics).toEqual([]);
    expect(visible.element).toMatchObject({ enabled: true, visible: false, activity: "hidden" });

    const hidden = applyArgs(sample("freePoint"), constructionFor("point", "coordinate")!, [arg("enabled", "false")], resolvers);
    expect(hidden.diagnostics).toEqual([]);
    expect(hidden.element).toMatchObject({ enabled: false, visible: true, activity: "disabled" });
  });

  it("fails closed on an invalid gate literal", () => {
    const input: CadElement = { ...sample("freePoint"), activity: "hidden" };
    const result = applyArgs(input, constructionFor("point", "coordinate")!, [arg("enabled", '"maybe"')], resolvers);
    expect(result.diagnostics).toEqual([
      expect.objectContaining({
        severity: "error",
        code: "invalid-boolean-parameter-value",
        presentation: { key: "diagnostic.invalid-boolean-parameter-value", parameters: { parameter: "enabled" } },
        message: "enabled は true/false で指定してください。"
      }),
    ]);
    expect(result.element).toMatchObject({ enabled: false, activity: "disabled" });
  });
});
