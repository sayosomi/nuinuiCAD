import { describe, expect, it } from "vitest";
import { AutomationDocument } from "@nuinuicad/nui-language/document";
import { applyLineSplices } from "@nuinuicad/nui-language/document";
import { buildModuleOwnerElementPatch } from "@nuinuicad/nui-language/document";
import { buildModuleModelPatch, geometryDragSourceProofFor } from "@nuinuicad/nui-language/document";
import { sourceOwnerForRuntimeElementId } from "@nuinuicad/nui-language";
import { buildIssue1651ImportedModuleCanvasEditFixture } from "../vscode/testSupport/issue1651ImportedModuleCanvasEditFixture";
import { elementDragParameterChoicesFor, moveBezierHandleByDeltaInElements, movePointElementByDeltaInElements } from "../model/elementDragTransforms";
import type { CadElement } from "../types/geometry";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";

const ownerFixture = (source: string, name: string) => {
  const document = AutomationDocument.fromSource(source);
  const state = document.getState();
  const element = state.doc.document.elements.find((candidate) => candidate.name === name);
  if (!element) throw new Error(`missing fixture element ${name}`);
  const owner = sourceOwnerForRuntimeElementId({
    statementMap: state.doc.statementMap,
    moduleRuntimeContext: state.doc.moduleRuntimeContext
  }, element.id);
  if (!owner) throw new Error(`missing fixture owner ${name}`);
  return { document, state, element, owner };
};

describe("Module source owner patch", () => {
  it("#1651 ignores an unchanged external Module instance while patching a changed root point", async () => {
    const fixture = await buildIssue1651ImportedModuleCanvasEditFixture(false);
    const transportedCompiled = { ...fixture.compiled };
    delete transportedCompiled.moduleRuntimeContext;
    const current = {
      sourceText: fixture.source,
      docText: fixture.source,
      doc: transportedCompiled,
      diagnostics: [],
      bindingIssueDiagnostics: []
    };
    const instance = fixture.runtimePresentation.elements.find((element) => element.name === "S");
    const point = fixture.runtimePresentation.elements.find((element) => element.name === "A");
    expect(instance?.type).toBe("moduleInstance");
    expect(point?.type).toBe("freePoint");
    if (instance?.type !== "moduleInstance" || point?.type !== "freePoint") return;
    expect(sourceOwnerForRuntimeElementId(transportedCompiled, instance.id)).toBeNull();
    expect(sourceOwnerForRuntimeElementId(transportedCompiled, point.id)?.kind).toBe("ordinary");
    const proof = geometryDragSourceProofFor(transportedCompiled, "module");
    expect(proof(point, ["x"])).toBe(true);
    expect(proof(instance, ["x"])).toBe(false);

    const movedElements = movePointElementByDeltaInElements(
      fixture.runtimePresentation.elements,
      point.id,
      { dx: 4, dy: 0, angleLocked: false, distanceLocked: false }
    );
    expect(movedElements).not.toBeNull();
    const afterDocument = {
      ...fixture.compiled.document,
      elements: movedElements!.map((element) => {
        if (element.id === instance.id) return { ...element };
        return element;
      })
    };
    const changedInstance = afterDocument.elements.find((element) => element.id === instance.id);
    expect(changedInstance).not.toBe(instance);
    expect(changedInstance).toEqual(instance);
    const patch = buildModuleModelPatch(current, afterDocument);

    expect(patch.status).toBe("ready");
    if (patch.status !== "ready") return;
    expect(applyLineSplices(fixture.source, patch.splices)).toContain("point A = coordinate(x: 4, y: 0)");
    expect(applyLineSplices(fixture.source, patch.splices)).toContain("instance S = lib::Sample()");
  });

  it.each([
    ["enabled", { enabled: false, activity: "disabled" as const }],
    ["visible", { visible: false, activity: "hidden" as const }]
  ] as const)("refuses retired external Module instance %s gate edits", async (_gate, gateChange) => {
    const fixture = await buildIssue1651ImportedModuleCanvasEditFixture(false);
    const current = {
      sourceText: fixture.source,
      docText: fixture.source,
      doc: fixture.compiled,
      diagnostics: [],
      bindingIssueDiagnostics: []
    };
    const instance = fixture.compiled.document.elements.find((element) => element.name === "S");
    if (instance?.type !== "moduleInstance") throw new Error("missing external Module instance S");
    const afterDocument = {
      ...fixture.compiled.document,
      elements: fixture.compiled.document.elements.map((element) =>
        element.id === instance.id ? { ...element, ...gateChange } : element
      )
    };

    const patch = buildModuleModelPatch(current, afterDocument);
    expect(patch.status).toBe("unapplied");
  });

  it("detects supported nested Bezier knot edits in a Module document", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 1, y: 2)",
      "point D = coordinate(x: 12, y: 3)",
      "module Sample() {",
      "}",
      "instance S = Sample()",
      "curve Curve = bezier(start: A, end: D, startAngle: 0, startLength: 2, endAngle: 90, endLength: 3, intermediates: [knot(point: A, angle: 90, incoming: 2, outgoing: 4)])"
    ].join("\n");
    const document = AutomationDocument.fromSource(source);
    const current = document.getState();
    const curve = current.doc.document.elements.find((element) => element.type === "bezierCurve");
    if (curve?.type !== "bezierCurve") throw new Error("missing Bezier curve");
    const afterDocument = {
      ...current.doc.document,
      elements: current.doc.document.elements.map((element) =>
        element.id === curve.id && element.type === "bezierCurve"
          ? {
              ...element,
              intermediatePoints: element.intermediatePoints.map((knot) => ({
                ...knot,
                outgoingHandleLength: 7
              }))
            }
          : element
      )
    };

    const patch = buildModuleModelPatch(current, afterDocument);
    expect(patch.status).toBe("ready");
    if (patch.status !== "ready") return;
    expect(applyLineSplices(source, patch.splices)).toContain("outgoing: 7");
  });

  it("#2838 still dispatches changed output data to the normal source patcher", () => {
    const source = [
      "nui 1", "module Sample() {", "}", "instance S = Sample()",
      "namespace Whole {", "  point A = coordinate(x: 0, y: 10)", "}",
      "group WholeSet = Whole::*", "layout L {", "  place WholeSet(at: (7,8))", "}"
    ].join("\n");
    const current = AutomationDocument.fromSource(source).getState();
    expect(current.doc.diagnostics).toEqual([]);
    const original = current.doc.document;
    const layout = original.layouts[0]!;
    const placement = layout.placements[0]!;
    const changing = (candidate: typeof placement) => ({
      ...original,
      layouts: [{ ...layout, placements: [candidate] }]
    });
    const patch = buildModuleModelPatch(current, changing({ ...placement, at: { ...placement.at, y: 9 } }));
    expect(patch.status).toBe("ready");
    if (patch.status !== "ready") throw new Error("Expected an actual output edit");
    const patched = applyLineSplices(source, patch.splices);
    const recompiled = AutomationDocument.fromSource(patched).getState().doc;
    expect(recompiled.diagnostics).toEqual([]);
    expect(recompiled.document.layouts[0]?.placements[0]?.at).toEqual({ x: 7, y: 9 });

    expect(buildModuleModelPatch(current, changing({
      ...placement, origin: { kind: "point", pointId: "invalid runtime ID" }
    }))).toMatchObject({ status: "unapplied" });
  });

  it("rejects ambiguous unsupported element data instead of skipping it", async () => {
    const fixture = await buildIssue1651ImportedModuleCanvasEditFixture(false);
    const instance = fixture.compiled.document.elements.find((element) => element.name === "S");
    if (instance?.type !== "moduleInstance") throw new Error("missing external Module instance S");
    const opaqueBefore = new Map([["flag", true]]);
    const opaqueAfter = new Map([["flag", true]]);
    const currentElement = { ...instance, opaque: opaqueBefore } as unknown as CadElement;
    const afterInstance = { ...instance, opaque: opaqueAfter } as unknown as CadElement;
    const currentDocument = {
      ...fixture.compiled.document,
      elements: fixture.compiled.document.elements.map((element) =>
        element.id === instance.id ? currentElement : element
      )
    };
    const afterDocument = {
      ...fixture.compiled.document,
      elements: fixture.compiled.document.elements.map((element) =>
        element.id === instance.id ? afterInstance : element
      )
    };
    const transportedCompiled = { ...fixture.compiled };
    delete transportedCompiled.moduleRuntimeContext;
    const current = {
      sourceText: fixture.source,
      docText: fixture.source,
      doc: { ...transportedCompiled, document: currentDocument },
      diagnostics: [],
      bindingIssueDiagnostics: []
    };

    expect(buildModuleModelPatch(current, afterDocument)).toEqual({
      status: "unapplied",
      reason: "要素 S のsource ownerを解決できません。"
    });
  });

  it("produces one authored point LineSplice from the shared point transform", () => {
    const source = [
      "nui 1",
      "point P = coordinate(x: 1, y: 2)"
    ].join("\n");
    const fixture = ownerFixture(source, "P");
    const afterElements = movePointElementByDeltaInElements(
      fixture.state.doc.document.elements,
      fixture.element.id,
      { dx: 2, dy: 0 }
    );
    expect(afterElements).not.toBeNull();
    const after = afterElements!.find((element) => element.id === fixture.element.id)!;
    const patch = buildModuleOwnerElementPatch(fixture.state, fixture.owner, fixture.element, after);

    expect(patch.status).toBe("ready");
    if (patch.status !== "ready") return;
    expect(applyLineSplices(source, patch.splices)).toBe(
      "nui 1\npoint P = coordinate(x: 3, y: 2)"
    );
  });

  it("#1831 module-model point edits preserve the literal-specific suffix and its neighbor", () => {
    const source = "nui 1\npoint P = coordinate(x: 1(step: 0.25), y: 2(min: 0)) // retain";
    const fixture = ownerFixture(source, "P");
    expect(geometryDragSourceProofFor(fixture.state.doc, "module")(fixture.element, ["x"])).toBe(true);
    const afterElements = movePointElementByDeltaInElements(fixture.state.doc.document.elements, fixture.element.id, { dx: 2, dy: 0 });
    const after = afterElements!.find(element => element.id === fixture.element.id)!;
    const patch = buildModuleOwnerElementPatch(fixture.state, fixture.owner, fixture.element, after);
    if (patch.status !== "ready") throw new Error(JSON.stringify(patch));
    expect(applyLineSplices(source, patch.splices)).toBe(
      "nui 1\npoint P = coordinate(x: 3(step: 0.25), y: 2(min: 0)) // retain"
    );
  });

  it("produces one authored Bezier LineSplice from the shared handle transform", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 100, y: 0)",
      "curve C = bezier(start: A, end: B, startAngle: 0, startLength: 20, endAngle: 180, endLength: 30)"
    ].join("\n");
    const fixture = ownerFixture(source, "C");
    const afterElements = moveBezierHandleByDeltaInElements(
      fixture.state.doc.document.elements,
      fixture.element.id,
      { dx: 0, dy: 20, role: "start" }
    );
    expect(afterElements).not.toBeNull();
    const after = afterElements!.find((element) => element.id === fixture.element.id)!;
    const patch = buildModuleOwnerElementPatch(fixture.state, fixture.owner, fixture.element, after);

    expect(patch.status).toBe("ready");
    if (patch.status !== "ready") return;
    const patchedSource = applyLineSplices(source, patch.splices);
    expect(patchedSource).toContain("startAngle: 45");
    expect(patchedSource).not.toContain("startLength: 20");
  });

  it("changes a marked construction choice while preserving its comment and source owner", () => {
    const line = "arc A = arc(center: (0, 0), radius: 3, direction: @clockwise) // direction";
    const source = ["nui 1", "module M() {", "}", line].join("\n");
    const fixture = ownerFixture(source, "A");
    if (fixture.element.type !== "arcLine") throw new Error("missing arc");
    const after = { ...fixture.element, direction: "counterclockwise" as const };
    const patch = buildModuleOwnerElementPatch(fixture.state, fixture.owner, fixture.element, after);
    expect(patch).toEqual({
      status: "ready",
      splices: [{ startLine: 4, endLine: 4, replacementLines: [line.replace("@clockwise", "@counterclockwise")] }]
    });
    if (patch.status !== "ready") throw new Error("choice patch rejected");
    const result = AutomationDocument.fromSource(applyLineSplices(source, patch.splices)).getState();
    expect(result.diagnostics).toEqual([]);
    expect(result.doc.document.elements.find(element => element.id === fixture.element.id
      || element.name === "A")).toMatchObject({ name: "A", direction: "counterclockwise" });
  });

  it("rejects source-owned expressions and stale source spans without regeneration", () => {
    const source = [
      "nui 1",
      "const X: number = 1",
      "// keep this comment",
      "point P = coordinate(x: X, y: 2)"
    ].join("\n");
    const fixture = ownerFixture(source, "P");
    const after = { ...fixture.element, x: 2 } as CadElement;
    const proof = geometryDragSourceProofFor(fixture.state.doc, "module");
    expect(proof(fixture.element, ["x"])).toBe(false);
    expect(proof(fixture.element, ["y"])).toBe(true);
    const unsupported = buildModuleOwnerElementPatch(fixture.state, fixture.owner, fixture.element, after);
    expect(unsupported.status).toBe("unapplied");
    expect(fixture.document.getSource()).toBe(source);

    const stale = buildModuleOwnerElementPatch(
      { ...fixture.state, docText: `${source}\n` },
      fixture.owner,
      fixture.element,
      after
    );
    expect(stale.status).toBe("unapplied");
    expect(fixture.document.getSource()).toBe(source);
  });
});

it("#2401 proves root expression offsets but not module expression rewrites before computing a patch", async () => {
  const { compileFreshCanonicalText, commitModelBridge } = await import("@nuinuicad/nui-language/document");
  const root = compileFreshCanonicalText([
    "nui 1", "const X: number = 10", "point P = coordinate(",
    "  x: X, // keep x", "  y: 20, // keep y", ")", ""
  ].join("\n"));
  expect(root.status).toBe("valid");
  const point = root.doc.document.elements[0]!;
  expect(geometryDragSourceProofFor(root.doc, "root")(point, ["x", "y"])).toBe(true);
  expect(geometryDragSourceProofFor(root.doc, "module")(point, ["x", "y"])).toBe(false);
  expect(geometryDragSourceProofFor(root.doc, "module")(point, ["y"])).toBe(true);
  const moved = movePointElementByDeltaInElements(root.doc.document.elements, point.id, { dx: 5 });
  expect(moved).not.toBeNull();
  const commit = commitModelBridge(root, { ...root.doc.document, elements: moved! });
  expect(commit.status).toBe("committed");
  if (commit.status !== "committed") throw new Error("Expected exact root source commit");
  expect(commit.value.sourceText).toContain("const X: number = 10");
  expect(commit.value.sourceText).toMatch(/x: \(?X\)? \+ 5/);
  expect(commit.value.sourceText).toContain("// keep x");
  expect(commit.value.sourceText).toContain("// keep y");

  const lib = await buildIssue1651ImportedModuleCanvasEditFixture(true);
  const imported = lib.compiled.document.elements.find(element => element.name === "Imported");
  const caller = lib.compiled.document.elements.find(element => element.name === "A");
  expect(imported).toBeDefined();
  expect(caller).toBeDefined();
  const moduleProof = geometryDragSourceProofFor(lib.compiled, "module");
  expect(moduleProof(imported!, ["x", "y"])).toBe(false);
  expect(moduleProof(caller!, ["x", "y"])).toBe(true);
});

it("#2401 excludes unreachable Module drag write sets and proves the existing Shift handle path", () => {
  const source = [
    "nui 1", "const Fixed: number = 20", "const Direction: number = 0",
    "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 100, y: 0)",
    "point Polar = polar(from: A, angle: 90, distance: Fixed)",
    "curve Blocked = bezier(start: A, end: B, startAngle: 0, startLength: Fixed, endAngle: 0, endLength: 30)",
    "curve Shiftable = bezier(start: A, end: B, startAngle: Direction, startLength: 20, endAngle: 0, endLength: 30)"
  ].join("\n");
  const blocked = ownerFixture(source, "Blocked");
  const shiftable = ownerFixture(source, "Shiftable");
  const polar = ownerFixture(source, "Polar");
  for (const fixture of [blocked, shiftable, polar]) {
    expect(fixture.state.diagnostics).toEqual([]);
  }
  const forFixture = (fixture: ReturnType<typeof ownerFixture>) => {
    const elements = fixture.state.doc.document.elements;
    const evaluation = evaluateElements(elements, buildEvaluationOptions({
      compiledDocument: fixture.state.doc, evaluationLimitIndex: undefined
    }));
    expect(evaluation.errors).toEqual([]);
    const choices = elementDragParameterChoicesFor(elements, evaluation);
    const proof = geometryDragSourceProofFor(fixture.state.doc, "module");
    const write = (next: CadElement[] | null) => {
      expect(next).not.toBeNull();
      const after = next!.find(element => element.id === fixture.element.id)!;
      return buildModuleOwnerElementPatch(fixture.state, fixture.owner, fixture.element, after);
    };
    return { elements, evaluation, choices, proof, write };
  };
  const b = forFixture(blocked);
  const start = (element: CadElement) => ({ kind: "bezier" as const, role: "start" as const, elementId: element.id });
  expect(b.proof(blocked.element, ["startHandleAngleDeg"])).toBe(true);
  expect(b.choices(start(blocked.element)).some(keys => b.proof(blocked.element, keys))).toBe(false);
  for (const angleLocked of [false, true]) {
    expect(b.write(moveBezierHandleByDeltaInElements(b.elements, blocked.element.id, {
      dx: 7, dy: 5, role: "start", angleLocked, distanceLocked: false, baseEvaluation: b.evaluation
    })).status).toBe("unapplied");
  }
  const h = forFixture(shiftable);
  expect(h.choices(start(shiftable.element)).some(keys => h.proof(shiftable.element, keys))).toBe(true);
  const shift = h.write(moveBezierHandleByDeltaInElements(h.elements, shiftable.element.id, {
    dx: 7, dy: 5, role: "start", angleLocked: true, distanceLocked: false, baseEvaluation: h.evaluation
  }));
  if (shift.status !== "ready") throw new Error(JSON.stringify(shift));
  expect(applyLineSplices(source, shift.splices)).toBe(source.replace("startAngle: Direction, startLength: 20", "startAngle: Direction, startLength: 27"));
  const p = forFixture(polar);
  expect(p.choices({ kind: "point", elementId: polar.element.id }).some(keys => p.proof(polar.element, keys))).toBe(false);
  expect(p.write(movePointElementByDeltaInElements(p.elements, polar.element.id, {
    dx: 5, dy: 7, angleLocked: false, distanceLocked: false, baseEvaluation: p.evaluation
  })).status).toBe("unapplied");
});

describe("#2771 exact source station token",()=>{
  it.each(["root","namespace","module"] as const)("proves between/onLine only at exact editable literal sites: %s",async scope=>{
    const {compileFreshCanonicalText,relativePathStationSourceProofFor}=await import("@nuinuicad/nui-language/document");
    const body=["point A = coordinate(x: 0,y: 0)","point B = coordinate(x: 20,y: 0)",
      "line Rail = segment(start: A,end: B)","const Fixed:number = 5",
      "point Along = onLine(from: Rail#end,distance: -2.5)","point Across = between(start: A,end: B,ratio: 0.5)",
      "point FixedAlong = onLine(from: Rail#start,distance: Fixed)","point FixedAcross = between(start: A,end: B,ratio: 1 / 2)"];
    const source=["nui 1",...(scope==="root"?body:scope==="namespace"?["namespace Outer {","namespace Deep {",...body,"}","}"]:
      ["module Pattern(){",...body,"}","instance One = Pattern()","instance Two = Pattern()"])].join("\n");
    const compiled=compileFreshCanonicalText(source,{stagedRootScalarReferenceRoles:true,namespaceTransition:true});
    expect(compiled.status).toBe("valid");
    if(compiled.status==="fatal")throw Error("must compile");
    const doc=compiled.doc,proof=relativePathStationSourceProofFor(doc);
    for(const [name,key,value] of [["Along","distance",-2.5],["Across","ratio",0.5]] as const){
      const elements=doc.document.elements.filter(element=>element.name===name);
      expect(elements).toHaveLength(scope==="module"?2:1);
      const results=elements.map(proof);
      for(const result of results){
        expect(result).toMatchObject({parameterKey:key,value,ownerKind:scope==="module"?"moduleBody":"ordinary"});
        expect(source.slice(result!.tokenFrom,result!.tokenTo)).toBe(String(value));
      }
      expect(new Set(results.map(result=>result?.sourceStatementId)).size).toBe(1);
      expect(new Set(results.map(result=>result?.tokenFrom)).size).toBe(1);
    }
    expect(doc.document.elements.filter(element=>element.name.startsWith("Fixed")).every(element=>!proof(element))).toBe(true);
    expect(proof(doc.document.elements.find(element=>element.name==="A")!)).toBeNull();
  });
  it("rejects dynamic source scopes without inferring a writable occurrence",async()=>{
    const {compileFreshCanonicalText,relativePathStationSourceProofFor}=await import("@nuinuicad/nui-language/document");
    const source=["nui 1","line Rail = segment(start: (0,0),end: (20,0))",
      "for i in range(min:0,max:1,step:1){","point Along = onLine(from: Rail#start,distance: 2)","}"].join("\n");
    const compiled=compileFreshCanonicalText(source,{stagedRootScalarReferenceRoles:true,namespaceTransition:true});
    expect(compiled.status).toBe("valid");
    if(compiled.status==="fatal")throw Error("must compile");
    const along=compiled.doc.document.elements.find(element=>element.name==="Along");
    expect(along).toBeTruthy();
    expect(relativePathStationSourceProofFor(compiled.doc)(along!)).toBeNull();
  });
});
