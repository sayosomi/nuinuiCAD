// @vitest-environment node
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRustStdioParityClient, fixtureFromSource, optionsFor } from "./evaluationParitySupport";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { generateStandaloneSnapshot, snapshotShapesFor } from "../src/commands/standaloneSnapshot";
import { queryDslReferencePickTarget, compileDslDocument, createModuleRuntimeContext } from "@nuinuicad/nui-language";
import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost, moduleDeclarationContributor, savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { saveStandaloneSnapshot } from "../vscode-extension/src/standaloneSnapshotSave";
import { initialCadDocumentState, useCadDocumentStore } from "../src/state/cadDocumentStore";
import { coordinatePointConversionBaseCandidates, planCoordinatePointConversion, applyCoordinatePointConversionPlan } from "../src/commands/coordinatePointConversion";
import { referencePickCandidates } from "../src/model/referencePickCandidates";
import { referencePickTargetProofFor } from "../src/vscode/referencePickProtocol";
import { planVscodeReferencePickSourceEdit } from "../src/vscode/referencePickSourceEdit";
import { primitivesForGeometry } from "../src/commands/bakeGeometry";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("standalone snapshot generation (#3221)", () => {
  let rust: ReturnType<typeof createRustStdioParityClient>;
  it.each([
    ["transformCopy C(startPoint:Base,parts:[in:Base])","in","in_2"],
    ["extract E(source:Rail,parts:[in:start..end])","in","in_2"],
    ["transformCopy C(startPoint:Base,parts:[as:Base])","as","as"]
  ] as const)("serializes generated part names as legal standalone drawable heads: %s",async(declaration,name,expectedName)=>{
    const fixture=fixtureFromSource(["nui 1","point Base=coordinate(x:0,y:0)","line Rail=segment(start:(0,0),end:(10,0))",declaration].join("\n"),true,true);
    expect(fixture.compiled!.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
    const before=evaluationPayloadToResult(await rust.evaluate(fixture.elements,optionsFor(fixture)));
    expect(before.errors).toEqual([]);
    const geometry=[...before.computedGeometry.values()].filter(row=>row.name===name);
    expect(geometry).toHaveLength(1);
    const generated=generateStandaloneSnapshot(snapshotShapesFor(fixture.compiled!.doc,geometry));
    if(generated.status!=="generated")throw Error("snapshot rejected");
    const standalone=fixtureFromSource(generated.sourceText,true,true);
    expect(standalone.compiled!.diagnostics.filter(d=>d.severity==="error"),generated.sourceText).toEqual([]);
    const after=evaluationPayloadToResult(await rust.evaluate(standalone.elements,optionsFor(standalone)));
    expect(after.errors).toEqual([]);expect([...after.computedGeometry.values()].map(row=>row.name)).toEqual([expectedName]);
  });

  beforeAll(() => {
    const path = inject("rustStdioParityBinaryPath");
    if (typeof path !== "string" || !path) throw new Error("Expected exact production Rust stdio");
    rust = createRustStdioParityClient(repoRoot, { prebuiltBinaryPath: path });
  });
  afterAll(() => rust?.dispose());

  it("preserves source names, instance and namespace paths, independent geometry and microscopic handles", async () => {
    const source = [
      "nui 1",
      "module SleeveDefinition(dx: number) {",
      "  namespace Inside {",
      "    point A = coordinate(x: dx, y: 2)",
      "  }",
      "}",
      "namespace Left {",
      "  instance Sleeve = SleeveDefinition(dx: 10)",
      "  point A = coordinate(x: 3, y: 4)",
      "}",
      "namespace Right {",
      "  instance Sleeve = SleeveDefinition(dx: 20)",
      "  point A = coordinate(x: 5, y: 6)",
      "}",
      "point Left_A = coordinate(x: 7, y: 8)",
      "point B = coordinate(x: 9, y: 11)",
      "curve 左曲線 = bezier(start: (0, 0), end: (10, 0), startAngle: 90, startLength: 0.00000005, endAngle: 0, endLength: 3)",
      "arc Circle = arc(center: (100, 20), radius: 13, start: 230, end: 20, direction: @clockwise)",
      "curve Split = bezier(start: (0, 0), end: (10, 0), startAngle: 0, startLength: 3, endAngle: 180, endLength: 4, intermediates: [knot(point: (5, 4), angle: 90, incoming: 2, outgoing: 1)])"
    ].join("\n");
    const fixture = fixtureFromSource(source, true, true);
    expect(fixture.compiled!.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const evalOriginal = evaluationPayloadToResult(await rust.evaluate(fixture.elements, optionsFor(fixture)));
    expect(evalOriginal.errors).toEqual([]);
    const geometry = [...evalOriginal.computedGeometry.values()];
    const shapes = snapshotShapesFor(fixture.compiled!.doc, geometry);
    expect(shapes.filter(shape => shape.name === "A").map(shape => shape.ownerPath.join("::")).sort())
      .toEqual(["Left", "Left::Sleeve::Inside", "Right", "Right::Sleeve::Inside"]);
    const generated = generateStandaloneSnapshot(shapes);
    expect(generated.status).toBe("generated");
    expect(generateStandaloneSnapshot([...shapes].reverse())).toEqual(generated);
    if (generated.status !== "generated") throw new Error("generation rejected");
    expect(generated.sourceText).not.toMatch(/\d[eE][+-]?\d/);
    const standalone = fixtureFromSource(generated.sourceText, true, true);
    expect(standalone.compiled!.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const actual = evaluationPayloadToResult(await rust.evaluate(standalone.elements, optionsFor(standalone)));
    expect(actual.errors).toEqual([]);
    const points = new Map([...actual.computedGeometry.values()].filter(g => g.kind === "point").map(g => [g.name, [g.x,g.y]]));
    expect(points).toEqual(new Map([
      ["Left_Sleeve_Inside_A", [10,2]], ["Right_Sleeve_Inside_A",[20,2]], ["Left_A_2",[3,4]],
      ["Right_A",[5,6]], ["Left_A",[7,8]], ["B",[9,11]]
    ]));
    const curve = [...actual.computedGeometry.values()].find(g => g.name === "左曲線");
    expect(curve?.kind).toBe("bezierCurve");
    if (curve?.kind !== "bezierCurve") throw new Error("curve missing");
    expect(curve.segments[0]!.control1.x).toBeCloseTo(0, 15);
    expect(curve.segments[0]!.control1.y).toBeCloseTo(0.00000005, 15);
    const counts = (values: typeof geometry) => values.flatMap(g => {
      const c = primitivesForGeometry(g);
      if (c.status !== "ok") throw new Error("unsupported fixture geometry");
      return c.primitives.map(p => p.kind);
    }).sort();
    expect(counts([...actual.computedGeometry.values()])).toEqual(counts(geometry));
    const flatten = (values: typeof geometry) => values.flatMap(g => {
      const c = primitivesForGeometry(g);
      if (c.status !== "ok") throw new Error("unsupported fixture geometry");
      return c.primitives.map(p => {
        const xy = (v: { x: number; y: number }) => [v.x,v.y];
        if (p.kind === "point") return [p.kind,xy(p.point)];
        if (p.kind === "line") return [p.kind,xy(p.start),xy(p.end)];
        if (p.kind === "arc") return [p.kind,xy(p.center),p.radius,p.startAngleDeg,p.endAngleDeg,p.direction];
        return [p.kind,xy(p.start),xy(p.control1),xy(p.control2),xy(p.end)];
      });
    });
    const expected = flatten(geometry);
    const remaining = flatten([...actual.computedGeometry.values()]);
    const equivalent = (a: unknown,b: unknown): boolean => {
      if (typeof a === "number" && typeof b === "number") return Math.abs(a-b) <= 1e-12;
      if (a && b && typeof a === "object" && typeof b === "object") {
        const aa = Object.entries(a);
        const bb = Object.fromEntries(Object.entries(b));
        return aa.length === Object.keys(bb).length && aa.every(([key,value]) => equivalent(value, bb[key]));
      }
      return a === b;
    };
    for (const primitive of expected) {
      const index = remaining.findIndex(candidate => equivalent(primitive, candidate));
      expect(index, JSON.stringify(primitive)).toBeGreaterThanOrEqual(0);
      remaining.splice(index,1);
    }
    expect(remaining).toEqual([]);
    expect([...actual.computedGeometry.values()].map(g=>g.name)).toEqual(expect.arrayContaining(["Split", "Split_2", "Circle"]));
  });
  it("uses exact saved Module ownership, without retaining imported dependencies", async () => {
    const library = [
      "nui 1", "export module Tile(x: number) {", "namespace Inner {",
      "line Edge = segment(start: (x, 0), end: (x+10, 4))", "}", "}"
    ].join("\n");
    const source = [
      "nui 1", 'import "./lib.nui" as lib',
      "namespace Outer {", "namespace Deep {",
      "instance Left = lib::Tile(x: 1)", "instance Right = lib::Tile(x: 100)", "}", "}"
    ].join("\n");
    const rootId = documentIdFromHost("file:///tmp/snapshot/root.nui");
    const libId = documentIdFromHost("file:///tmp/snapshot/lib.nui");
    const graph = await buildMultiDocumentImportGraph({
      namespaceTransition: true, declarationContributors: [moduleDeclarationContributor],
      root: { kind: "root-current", documentId: rootId, normalizedSource: source, sourceRevision: 1 },
      loader: { async loadSavedDependency() {
        return { status: "loaded", snapshot: { kind: "dependency-saved", documentId: libId,
          normalizedSource: library, savedSourceFingerprint: savedSourceFingerprintFromHost("1") } };
      } }
    });
    expect(graph.valid).toBe(true);
    const context = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph));
    expect(context.valid).toBe(true);
    const artifact = graph.nodes.get(rootId)!.artifact;
    const compiled = compileDslDocument(source, { namespaceTransition: true, sourceRevision: 1,
      preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex, moduleRuntimeContext: context });
    expect(compiled.diagnostics).toEqual([]);
    if (!isLastGoodDslDocument(compiled)) throw new Error("invalid source");
    const { elements, evaluationLimitIndex } = compiled.document;
    const original = evaluationPayloadToResult(await rust.evaluate(elements, buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex })));
    expect(original.errors).toEqual([]);
    const shapes = snapshotShapesFor(compiled, [...original.computedGeometry.values()]);
    expect(shapes.map(shape => shape.ownerPath.join("::")).sort()).toEqual(["Outer::Deep::Left::Inner","Outer::Deep::Right::Inner"]);
    const generated = generateStandaloneSnapshot(shapes);
    if (generated.status !== "generated") throw Error("generation rejected");
    expect(generated.sourceText).not.toMatch(/import|namespace|instance|::/);
    const standalone = fixtureFromSource(generated.sourceText, true, true);
    expect(standalone.compiled!.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
    const actual = evaluationPayloadToResult(await rust.evaluate(standalone.elements, optionsFor(standalone)));
    expect(actual.errors).toEqual([]);
    expect([...actual.computedGeometry.values()].map(g => g.kind === "line" ? [g.name,g.start.x,g.start.y,g.end.x,g.end.y] : null).sort()).toEqual([
      ["Outer_Deep_Left_Inner_Edge",1,0,11,4], ["Outer_Deep_Right_Inner_Edge",100,0,110,4]
    ]);
  });

  it("reopens the actual saved file and reconnects only chosen geometry using Offset refactor and endpoint Pick", async () => {
    const originalSource = [
      "nui 1", "point Base=coordinate(x:0,y:0)", "point Tip=coordinate(x:10,y:0)",
      "line Rail=segment(start:Base,end:Tip)", "line Independent=segment(start:(50,0),end:(60,0))"
    ].join("\n");
    const original=fixtureFromSource(originalSource,true,true);
    const opening=evaluationPayloadToResult(await rust.evaluate(original.elements,optionsFor(original)));
    expect(opening.errors).toEqual([]);
    const generated=generateStandaloneSnapshot(snapshotShapesFor(original.compiled!.doc,[...opening.computedGeometry.values()]));
    if(generated.status!=="generated")throw Error("generation rejected");
    const folder=await mkdtemp(join(tmpdir(),"snapshot-reconnect-"));
    const originalPath=join(folder,"original.nui");
    try{
      await writeFile(originalPath,originalSource);
      const saved=await saveStandaloneSnapshot({
        sourcePath:originalPath,sourceText:generated.sourceText,isCurrent:()=>true,
        revalidateDependencies:async()=>true,openPaths:()=>[originalPath],
        chooseDestination:async fsPath=>({scheme:"file",fsPath}),openSource:async()=>{}
      });
      if(saved.status!=="saved")throw Error(JSON.stringify(saved));
      let source=await readFile(saved.path,"utf8");
      useCadDocumentStore.getState().replaceTextDocument(source,{currentFilePath:saved.path,dirtySinceSave:false});
      const state=useCadDocumentStore.getState();
      const evaluation=evaluationPayloadToResult(await rust.evaluate(state.elements,buildEvaluationOptions({compiledDocument:state.doc,evaluationLimitIndex:undefined})));
      const base=state.elements.find(e=>e.name==="Base")!,tip=state.elements.find(e=>e.name==="Tip")!;
      const snapshot={document:state,evaluation};
      const candidate=coordinatePointConversionBaseCandidates({snapshot,targetIds:[tip.id]}).find(b=>b.sourceElementId===base.id);
      expect(candidate).toBeDefined();
      const plan=planCoordinatePointConversion({snapshot,targetIds:[tip.id],base:candidate!,mode:"xy"});
      expect(plan.successfulTargetCount).toBe(1);
      const converted=applyCoordinatePointConversionPlan(plan,snapshot);
      if(converted.status!=="applied")throw Error("Offset refactor rejected");
      source=converted.document.sourceText;
      for(const [argument,pointName] of [["start","Base"],["end","Tip"]] as const){
        const fixture=fixtureFromSource(source,true,true);
        const compiled=fixture.compiled!.doc;
        const formal=evaluationPayloadToResult(await rust.evaluate(fixture.elements,optionsFor(fixture)));
        const railAt=source.indexOf("line Rail ");
        const position=source.indexOf(argument+":",railAt)+argument.length+2;
        const stamp={normalizedSource:source,sourceRevision:compiled.spans.sourceMap.sourceRevision};
        const target=queryDslReferencePickTarget({source:stamp,position,
          semantic:{sourceRevision:stamp.sourceRevision,sourceText:source,compiled}});
        expect(target,argument).toBeTruthy();
        if(!target)throw Error("missing Pick target");
        const point=fixture.elements.find(e=>e.name===pointName)!;
        const option=referencePickCandidates({compiled,evaluation:formal,target,stagedAuthoredMembers:true})
          .find(c=>c.elementId===point.id)?.options.find(o=>o.kind==="point"&&o.reference.base===pointName);
        expect(option).toBeDefined();
        if(!option)throw Error("missing Pick candidate");
        const edit=planVscodeReferencePickSourceEdit({source:stamp,compiled,normalizedSourceOffset:position,
          targetProof:referencePickTargetProofFor(source,target)!, references:[option.reference],allowedCandidateReferences:[option.reference]});
        expect(edit?.replacement).toBe(pointName);
        if(!edit)throw Error("Pick refused");
        source=source.slice(0,edit.range.from)+edit.replacement+source.slice(edit.range.to);
      }
      expect(source).toContain("segment(start: Base, end: Tip)");
      const changed=fixtureFromSource(source.replace("point Base = coordinate(x: 0, y: 0)","point Base = coordinate(x: 3, y: 4)"),true,true);
      const result=evaluationPayloadToResult(await rust.evaluate(changed.elements,optionsFor(changed)));
      expect(result.errors).toEqual([]);
      const geom=(name:string)=>result.computedGeometry.get(changed.elements.find(e=>e.name===name)!.id);
      expect(geom("Rail")).toMatchObject({start:{x:3,y:4},end:{x:13,y:4}});
      expect(geom("Independent")).toMatchObject({start:{x:50,y:0},end:{x:60,y:0}});
      expect(await readFile(originalPath,"utf8")).toBe(originalSource);
    }finally{
      useCadDocumentStore.setState(initialCadDocumentState());
      await rm(folder,{recursive:true,force:true});
    }
  });

});
