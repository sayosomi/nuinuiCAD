import { projectCanvasLayerPresentation, canvasLayerVisibleElementIds } from "../src/model/canvasLayerPresentation";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { effectiveDrawingModifierResolutionsFromResult } from "../src/model/drawingModifierInspection";
import { isFillEligibleClosedPath } from "../src/geometry/linePaths";
import {
  createRustStdioParityClient,
  evaluateWithRustFixture,
  fixtureFromSource,
  isRustEligibleFixture,
  normalizeParityPayload,
  optionsFor,
  readParityFixture
} from "./evaluationParitySupport";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const runRustParity = import.meta.env.VITE_RUN_RUST_PARITY === "1";

describe.skipIf(!runRustParity)("Drawing Modifier inspection Rust parity", () => {
  it("preserves ordered instance gates, lexical isolation and per-property winners in TS and Rust", () => {
    const source = [
      "nui 1", "layer Finished", "layer HiddenLayer",
      "style Dash {", "  lineType: dashed,", "}",
      "style Ink {", "  width: 8px,", "  color: #6F2F00,", "}",
      "style Accent {", "  color: #34743C,", "}",
      "module Leaf() {",
      "  style Ink {", "    width: 2px,", "  }",
      "  line Inherited = segment(start: (1, 2), end: (11, 2))",
      "  line Weighted[Ink] = segment(start: (1, 4), end: (11, 4))", "}",
      "module Envelope() {", "  instance Nested = Leaf()", "}",
      "group WrapperSet = Wrapper::*", "apply WrapperSet(style: Dash)", "namespace Wrapper {",
      "  instance First[Ink, Accent] in Finished = Envelope()",
      "  instance Second[Accent, Ink] in Finished = Envelope()",
      "  instance Hidden[Ink, Accent] in HiddenLayer = Envelope()",
      "  if (false) {", "    instance Disabled[Ink, Accent] in Finished = Envelope()", "  }", "}"
    ].join("\n");
    const fixture = fixtureFromSource(source);
    const doc = fixture.compiled!.doc;
    expect(doc.diagnostics).toEqual([]);
    const binding = (line: string) => {
      const authoredLine = source.split("\n").indexOf(line) + 1;
      const declaration = doc.sourceLexicalNamespace?.styleDeclarations.find(style => style.statement.line === authoredLine);
      if (!declaration) throw new Error(`Missing Style on line ${authoredLine}`);
      return `source-style:0:${declaration.statementId.length}:${declaration.statementId}`;
    };
    const dash = binding("style Dash {"), callerInk = binding("style Ink {"),
      accent = binding("style Accent {"), calleeInk = binding("  style Ink {");
    expect(new Set([dash, callerInk, accent, calleeInk]).size).toBe(4);
    const element = (name: string, parentGroupId?: string) => {
      const found = fixture.elements.find(item => item.name === name && (parentGroupId === undefined || item.parentGroupId === parentGroupId));
      if (!found) throw new Error(`Missing ${name}`);
      return found;
    };
    expect(fixture.elements.some(element=>element.name==="Wrapper")).toBe(false);
    const layer = doc.sourceLexicalNamespace!.layerDeclarations.find(item => item.name === "Finished")!;
    const rows = [
      ["First", true, true, "#34743c", "Accent", accent, [callerInk, accent]],
      ["Second", true, true, "#6f2f00", "Ink", callerInk, [accent, callerInk]],
      ["Hidden", true, true, "#34743c", "Accent", accent, [callerInk, accent]],
      ["Disabled", false, true, "#34743c", "Accent", accent, [callerInk, accent]]
    ] as const;
    const results = [
      evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, optionsFor(fixture))),
      evaluationPayloadToResult(evaluateWithRustFixture(repoRoot, fixture))
    ];
    expect(isRustEligibleFixture(fixture)).toBe(true);
    for (const [name, enabled, visible, hex, colorName, colorIdentity, ids] of rows) {
      const instance = element(name);
      const nested = element("Nested", instance.id);
      const inherited = element("Inherited", nested.id), weighted = element("Weighted", nested.id);
      expect(instance.modifierSourceIdentities).toEqual(ids);
      const instanceIndex = doc.statements.findIndex(statement => statement.kind === "moduleInstance" && statement.name === name);
      const membership = doc.sourceLexicalNamespace?.layerMembershipsByStatementIndex.get(instanceIndex);
      const expectedLayer = name === "Hidden" ? doc.sourceLexicalNamespace!.layerDeclarations.find(item=>item.name==="HiddenLayer")! : layer;
      expect(membership).toMatchObject({ layerIdentity: expectedLayer.statementId, layerName: expectedLayer.name, explicit: true });
      expect(doc.document.sourceLayerMembershipsBySourceStatementId?.get(membership!.sourceStatementId)).toMatchObject({
        layerIdentity: expectedLayer.statementId, layerName: expectedLayer.name, explicit: true
      });
      expect(weighted.modifierSourceIdentities).toEqual([calleeInk]);
      for (const result of results) {
        expect(result.errors).toEqual([]);
        const resolution = effectiveDrawingModifierResolutionsFromResult(result);
        for (const [drawing, y, width, owner, widthIdentity] of [
          [inherited, 2, 8, instance.id, callerInk], [weighted, 4, 8, instance.id, callerInk]
        ] as const) {
          expect(result.effectiveEnabledElementIds?.has(drawing.id)).toBe(enabled);
          expect(result.effectiveVisibleElementIds?.has(drawing.id)).toBe(visible);
          if (name === "Hidden") {
            const presentation = projectCanvasLayerPresentation({ compiledDocument: doc, moduleMaterialization: doc.moduleMaterialization, elements: fixture.elements, evaluation: result, sourceVisibility: true });
            const hidden = presentation.layers.find(row=>row.name==="HiddenLayer")!;
            const hiddenPresentation = projectCanvasLayerPresentation({ compiledDocument: doc, moduleMaterialization: doc.moduleMaterialization, elements: fixture.elements, evaluation: result, sourceVisibility: true,
              viewOverrides: new Map([[hidden.id,{rowId:hidden.id,sourceVisible:true,visible:false}]]) });
            expect(canvasLayerVisibleElementIds(new Set(result.computedGeometry.keys()),hiddenPresentation).has(drawing.id)).toBe(false);
          }
          if (enabled) {
            expect(result.computedGeometry.get(drawing.id)).toMatchObject({
              kind: "line", start: { x: 1, y }, end: { x: 11, y }
            });
          } else {
            expect(result.computedGeometry.has(drawing.id)).toBe(false);
          }
          expect(resolution.get(drawing.id)).toMatchObject({
            widthPx: { value: width, winner: { ownerElementId: owner, modifierName: "Ink", modifierSourceIdentity: widthIdentity } },
            lineType: { value: "dashed", winner: { ownerElementId: drawing.id, modifierName: "Dash", modifierSourceIdentity: dash } },
            color: { value: { kind: "fixed", hex }, winner: { ownerElementId: instance.id, modifierName: colorName, modifierSourceIdentity: colorIdentity } }
          });
        }
      }
    }
  }, 30000);

  it("matches independent winners for equal Style names in three scopes", () => {
    const fixture = fixtureFromSource([
      "nui 1", "style Ink {", "  width: 1px,", "}",
      "namespace Left {", "  style Ink {", "    width: 2px,", "  }",
      "  point A[Ink] = coordinate(x: 0, y: 0)", "}",
      "namespace Right {", "  point B[Ink] = coordinate(x: 1, y: 0)",
      "  style Ink {", "    width: 3px,", "  }", "}",
      "point C[Ink] = coordinate(x: 2, y: 0)"
    ].join("\n"));
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, optionsFor(fixture));
    const rustPayload = evaluateWithRustFixture(repoRoot, fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    const definitions = fixture.compiled?.doc.document.modifiers;
    const identities = [2, 3, 1].map(width => definitions?.find(style => style.widthPx === width)?.sourceIdentity);
    expect(identities.every(Boolean)).toBe(true);
    expect(new Set(identities).size).toBe(3);
    for (const payload of [tsPayload, rustPayload]) {
      const resolved = effectiveDrawingModifierResolutionsFromResult(evaluationPayloadToResult(payload));
      for (const [index, name] of ["A", "B", "C"].entries()) {
        const element = fixture.elements.find(candidate => candidate.name === name)!;
        expect(resolved.get(element.id)?.widthPx).toEqual({
          value: [2, 3, 1][index],
          winner: { ownerElementId: element.id, modifierName: "Ink", modifierSourceIdentity: identities[index] }
        });
      }
    }
  }, 30000);

  it("emits the same ordinary Style winner metadata from TS and Rust", () => {
    const fixture = readParityFixture(repoRoot, "nui1-drawing-modifier-cascade.nui");
    const styled = fixture.elements.find((element) => element.name === "Styled");
    if (!styled) throw new Error("Styled element was not compiled");

    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustFixture(repoRoot, fixture);

    expect(isRustEligibleFixture(fixture)).toBe(true);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    const tsResolution = effectiveDrawingModifierResolutionsFromResult(
      evaluationPayloadToResult(tsPayload)
    ).get(styled.id);
    const rustResolution = effectiveDrawingModifierResolutionsFromResult(
      evaluationPayloadToResult(rustPayload)
    ).get(styled.id);

    expect(tsResolution).toBeDefined();
    expect(rustResolution).toEqual(tsResolution);
    expect(tsResolution?.widthPx).toEqual({
      value: 0.5,
      winner: { ownerElementId: styled.id, modifierName: "Guide", modifierSourceIdentity: styled.modifierSourceIdentities?.[0] }
    });
  }, 30000);

  it("preserves zero width, winners, closed fill eligibility, and geometry in production Rust", () => {
    const fixture = readParityFixture(repoRoot, "nui1-style-zero-width.nui");
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, optionsFor(fixture));
    const rustPayload = evaluateWithRustFixture(repoRoot, fixture);
    const tsResult = evaluationPayloadToResult(tsPayload);
    const rustResult = evaluationPayloadToResult(rustPayload);
    const resolutions = effectiveDrawingModifierResolutionsFromResult(tsResult);
    const rustResolutions = effectiveDrawingModifierResolutionsFromResult(rustResult);
    const element = (name: string) => {
      const found = fixture.elements.find((candidate) => candidate.name === name);
      if (!found) throw new Error(`missing fixture element ${name}`);
      return found;
    };
    const inherited = element("Inherited");
    const joined = element("Joined");
    const poly = element("Poly");
    const offset = element("Offset");
    const zeroNoFill = element("UnfilledZero");
    const positive = element("PositiveWithFill");
    const laterPositive = element("LaterPositiveWins");
    const defaultWidth = element("DefaultWidth");

    expect(isRustEligibleFixture(fixture)).toBe(true);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    expect(resolutions.get(inherited.id)?.widthPx).toEqual({
      value: 0,
      winner: { ownerElementId: inherited.id, modifierName: "FillOnly", modifierSourceIdentity: inherited.orderedStyleContributions?.[0]?.modifierSourceIdentity }
    });
    expect(resolutions.get(zeroNoFill.id)?.widthPx).toEqual({
      value: 0,
      winner: { ownerElementId: zeroNoFill.id, modifierName: "PlainZero", modifierSourceIdentity: zeroNoFill.modifierSourceIdentities?.[0] }
    });
    expect(resolutions.get(positive.id)?.widthPx).toEqual({
      value: 1.5,
      winner: { ownerElementId: positive.id, modifierName: "PositiveFill", modifierSourceIdentity: positive.modifierSourceIdentities?.[0] }
    });
    expect(resolutions.get(laterPositive.id)?.widthPx).toEqual({
      value: 2.5,
      winner: { ownerElementId: laterPositive.id, modifierName: "Positive", modifierSourceIdentity: laterPositive.modifierSourceIdentities?.[0] }
    });
    expect(resolutions.get(defaultWidth.id)?.widthPx).toEqual({ value: 1, winner: null });
    expect(rustResolutions.get(inherited.id)?.widthPx).toEqual(resolutions.get(inherited.id)?.widthPx);
    expect(rustResolutions.get(defaultWidth.id)?.widthPx).toEqual({ value: 1, winner: null });

    for (const name of ["Joined", "Poly", "Offset"]) {
      const path = element(name);
      expect(tsResult.computedGeometry.has(path.id)).toBe(true);
      expect(tsResult.effectiveVisibleElementIds).toContain(path.id);
      expect(tsResult.effectiveEnabledElementIds).toContain(path.id);
      expect(rustResult.computedGeometry.has(path.id)).toBe(true);
    }
    const joinedGeometry = tsResult.computedGeometry.get(joined.id);
    if (joinedGeometry?.kind !== "joinedPath") throw new Error("Joined geometry was not preserved");
    expect(joinedGeometry.pathIds).toEqual(["A", "B", "C", "D"].map((name) => element(name).id));
    expect(joinedGeometry.length).toBeCloseTo(140, 10);
    expect(joinedGeometry.segments.reduce((sum, segment) => sum + segment.length, 0)).toBeCloseTo(140, 10);

    const polyGeometry = tsResult.computedGeometry.get(poly.id);
    if (polyGeometry?.kind !== "polyline") throw new Error("Poly geometry was not preserved");
    expect(polyGeometry.length).toBeCloseTo(140, 10);
    expect(polyGeometry.segments.reduce((sum, segment) => sum + segment.length, 0)).toBeCloseTo(140, 10);

    const offsetGeometry = tsResult.computedGeometry.get(offset.id);
    if (offsetGeometry?.kind !== "offsetLine") throw new Error("Offset geometry was not preserved");
    expect(offsetGeometry.baseLineIds).toEqual([poly.id]);
    expect(offsetGeometry.length).toBeGreaterThan(0);
    expect(offsetGeometry.segments.reduce((sum, segment) => sum + segment.length, 0)).toBeCloseTo(offsetGeometry.length, 10);

    expect(isFillEligibleClosedPath(tsResult.computedGeometry.get(element("Joined").id))).toBe(true);
    expect(isFillEligibleClosedPath(tsResult.computedGeometry.get(element("Poly").id))).toBe(true);
    expect(isFillEligibleClosedPath(tsResult.computedGeometry.get(element("Offset").id))).toBe(true);
    expect(isFillEligibleClosedPath(tsResult.computedGeometry.get(element("Open").id))).toBe(false);
    expect(tsResult.effectiveDrawingModifierResolutions?.get(zeroNoFill.id)?.fill.value).toEqual({ kind: "none" });
    expect(tsResult.effectiveDrawingModifierResolutions?.get(positive.id)?.fillOpacity.value).toBe(0.5);
  }, 30000);
});

describe.skipIf(!runRustParity)("example Style", () => {
  it.each([false, true])("example Style affects direct authored geometry only (selector=%s)", async header => {
    const source = [
      "nui 1",
      ...(header ? ["style Guide {", "  color: muted,", "  width: 0.8px,", "}"] : []),
      "style Emphasis {", "  color: accent,", "  width: 2px,", "}",
      "layer HiddenLayer",
      "module Panel() {", "  line Outline = segment(start: (0, 10), end: (30, 10))", "  export { Outline: Outline }", "}",
      "line RootLine = segment(start: (0, 15), end: (30, 15))",
      header ? "example [Guide] {" : "example {",
      "  line Base = segment(start: (0, 0), end: (30, 0))",
      "  line Mark[Emphasis] = segment(start: (0, 5), end: (30, 5))",
      "  line Hidden in HiddenLayer = segment(start: (0, 6), end: (30, 6))",
      "  extract Sections(source: Base, parts: [Part: start..end])",
      "  namespace Holder {",
      "    instance Sample = Panel()",
      "    line Reflected = mirrorCopy(axis1: (0, 0), axis2: (0, 20), baseLines: [Base, Sample.Outline])",
      "    line Overridden[Emphasis] = mirrorCopy(axis1: (0, 0), axis2: (0, 20), baseLines: [Sample.Outline])",
      "    for i in range(min: 0, max: 1, step: 1) {",
      "      point Dot = coordinate(x: i, y: 9)",
      "    }", "  }", "}"
    ].join("\n");
    const fixture = fixtureFromSource(source, true);
    const doc = fixture.compiled!.doc;
    expect(doc.diagnostics).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const named = (name: string) => fixture.elements.find(element => element.name === name)!;
    const guide = doc.document.modifiers?.find(style => style.name === "Guide")?.sourceIdentity;
    const emphasis = doc.document.modifiers?.find(style => style.name === "Emphasis")?.sourceIdentity;
    const openerIndex = doc.statements.findIndex(statement => statement.kind === "example");
    const opener = doc.statementMap.statementIdByStatementIndex!.get(openerIndex)!;
    const identity = `source-example:0:${opener.length}:${opener}`;
    expect(named("Base").exampleDrawingStyle).toEqual({
      sourceIdentity: identity, modifierSourceIdentities: header ? [guide] : []
    });
    for (const name of ["Outline", "Sample", "RootLine"]) {
      expect(named(name).exampleDrawingStyle).toBeUndefined();
    }
    const options = optionsFor(fixture), rust = createRustStdioParityClient(repoRoot);
    try {
      for (const payload of [evaluateElementsReferencePayload(fixture.elements, options),
        await rust.evaluate(fixture.elements, options)]) {
        const result = evaluationPayloadToResult(payload);
        expect(result.errors).toEqual([]);
        const stroke = (id: string) => result.effectiveDrawingModifierStrokes?.get(id);
        for (const name of ["Outline", "RootLine"]) {
          expect(result.computedGeometry.get(named(name).id)?.kind).toBe("line");
          expect(stroke(named(name).id)).toBeUndefined();
        }
        const base = named("Base").id, mark = named("Mark").id;
        const builtIn = { color: { kind: "themeRole", role: "muted" }, widthPx: header ? 0.8 : 1, style: "solid" };
        expect(stroke(base)).toMatchObject(builtIn);
        expect(stroke(mark)).toMatchObject({ color: { kind: "themeRole", role: "accent" }, widthPx: 2 });
        expect(stroke(named("Part").id)).toMatchObject(builtIn);
        expect(result.computedGeometry.get(named("Part").id)).toMatchObject({ kind: "joinedPath", length: 30 });
        expect(result.effectiveVisibleElementIds?.has(named("Hidden").id)).toBe(true);
        expect(result.effectiveEnabledElementIds?.has(named("Hidden").id)).toBe(true);
        expect(result.computedGeometry.get(named("Hidden").id)?.kind).toBe("line");
        const reflected = result.mirrorCopyPreviews?.get(named("Reflected").id)?.groups;
        expect(reflected?.map(group => [group.sourceElementId, group.stroke])).toEqual([
          [base, builtIn],
          [named("Outline").id, { color: { kind: "themeRole", role: "foreground" }, widthPx: 1, style: "solid" }]
        ]);
        expect(result.mirrorCopyPreviews?.get(named("Overridden").id)?.groups[0]?.stroke)
          .toEqual({ color: { kind: "themeRole", role: "accent" }, widthPx: 2, style: "solid" });
        const resolutions = effectiveDrawingModifierResolutionsFromResult(result);
        const exampleWinner = header ? { ownerExampleSourceIdentity: identity,
          modifierName: "Guide", modifierSourceIdentity: guide } : null;
        expect(resolutions.get(base)?.color.winner).toEqual(exampleWinner);
        expect(resolutions.get(mark)?.widthPx.winner).toEqual({
          ownerElementId: mark, modifierName: "Emphasis", modifierSourceIdentity: emphasis
        });
        const generated = result.forGroupGeneratedRows!.filter(row => row.templateElementId === named("Dot").id);
        expect(generated).toHaveLength(2);
        for (const row of generated) {
          expect(stroke(row.generatedElementId)).toMatchObject(builtIn);
          expect(resolutions.get(row.generatedElementId)?.color.winner).toEqual(exampleWinner);
        }
      }
    } finally { await rust.dispose(); }
  }, 120000);
});

it.skipIf(!runRustParity)("#2416 resolves background defaults, independent paint and winner in actual TS and Rust", () => {
  const source = [
    "nui 1", 'const slate: string = "#223344"',
    "style Base {", "  background: slate,", "  color: muted,", "  fill: accent,", "}",
    "style Clear {", "  background: none,", "}",
    "group FrameSet = Frame::*", "apply FrameSet(style: Base)", "namespace Frame {",
    '  text A = label(text: "A", anchor: (2, 3), size: 4)',
    '  text B[Clear] = label(text: "B", anchor: (20, 3), size: 4)',
    "}",
    'text C = label(text: "C", anchor: (30, 3), size: 4)',
    "for i in range(min: 0, max: 1, step: 1) {",
    "  group RepeatedSet = Repeated::*", "  apply RepeatedSet(style: Base)", "  namespace Repeated {",
    '    text Repeat = label(text: "R", anchor: (40, 3), size: 4)',
    "  }",
    "}"
  ].join("\n");
  const fixture = fixtureFromSource(source, true);
  expect(fixture.compiled?.doc.diagnostics).toEqual([]);
  expect(isRustEligibleFixture(fixture)).toBe(true);
  const ts = evaluateElementsReferencePayload(fixture.elements, optionsFor(fixture));
  const rust = evaluateWithRustFixture(repoRoot, fixture);
  expect(normalizeParityPayload(rust)).toEqual(normalizeParityPayload(ts));
  const owner = (name: string) => fixture.elements.find(item => item.name === name)!;
  for (const payload of [ts, rust]) {
    const result = evaluationPayloadToResult(payload);
    expect(result.errors).toEqual([]);
    const resolution = effectiveDrawingModifierResolutionsFromResult(result);
    expect(resolution.get(owner("A").id)?.background).toMatchObject({
      value: { kind:"fixed", hex:"#223344" }, winner: { ownerElementId:owner("A").id, modifierName:"Base" }
    });
    expect(resolution.get(owner("A").id)?.fill.value).toEqual({kind:"themeRole", role:"accent"});
    expect(resolution.get(owner("B").id)?.background).toMatchObject({
      value: { kind:"none" }, winner: { ownerElementId:owner("B").id, modifierName:"Clear" }
    });
    expect(resolution.get(owner("C").id)?.background).toEqual({value:{kind:"none"}, winner:null});
    const generated = (result.forGroupGeneratedRows ?? []).filter(row=>row.templateElementId===owner("Repeat").id);
    expect(generated.map(row=>row.iterationIndex)).toEqual([0,1]);
    for (const row of generated) {
      // Generated drawable IDs still report the winning authored container in
      // Style provenance, as the existing fill property already does.
      expect(result.computedGeometry.get(row.generatedElementId)).toMatchObject({kind:"text",text:"R"});
      const style = resolution.get(row.generatedElementId);
      const winner = {ownerElementId:owner("Repeat").id,modifierName:"Base"};
      expect(style?.background).toMatchObject({value:{kind:"fixed",hex:"#223344"},winner});
      expect(style?.fill).toMatchObject({value:{kind:"themeRole",role:"accent"},winner});
    }
  }
}, 30000);
