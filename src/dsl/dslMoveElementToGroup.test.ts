
import { describe, expect, it, vi } from "vitest";
import {
  authoredDrawableGroupMoveOfferAt,
  authoredStatementIdentityAt,createAuthoredStatementIdentityLookup,
  compileDslDocument,
  createModuleRuntimeContext,
  parseDslSnapshot,
  planMoveElementReferenceProof,
  queryMoveElementDestinations,
  namespaceMoveInsertionBoundaries,
  prepareNamespaceMoveAtBoundary,
  queryMoveElementSource
} from "@nuinuicad/nui-language";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost, moduleDeclarationContributor,savedSourceFingerprintFromHost
} from "@nuinuicad/nui-language/workspace";
import { applyLineSplices, type LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";

const original = [
  "nui 1",
  "point Shoulder = coordinate(x: 40, y: 50)",
  "namespace Front {",
  "  point Origin = coordinate(x: 3, y: 4)",
  "  point Shoulder = offset(from: Origin, dx: 0, dy: 0) // keep body",
  "}",
  "namespace Back {",
  "  point Origin = coordinate(x: 103, y: 104)",
  "  point Check = offset(from: Shoulder, dx: 0, dy: 0)",
  "}",
  "line Use = segment(start: Front::Shoulder, end: Shoulder)",
  "const Measure: number = Front::Shoulder#x",
  ""
].join("\n");

const before = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 31 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, stagedRootScalarReferenceRoles: true, sourceRevision: source.sourceRevision,
    assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `move-proof:${index}`]))
  });
  expect(compiled.diagnostics).toEqual([]);
  return { source, compiled };
};

describe("Source Move to Another Group proof", () => {
  it("#2638 is not root from or generated-part Move admission", () => {
    const text = [
      "nui 1",
      "point Base = coordinate(x: (10 - 3), y: 9)",
      "point RootCopy = from(source: Base)",
      "transformCopy Build(startPoint: Base, parts: [Output: Base])",
      "namespace Destination {", "  point Other = coordinate(x: 0, y: 0)", "}", ""
    ].join("\n");
    const { source, compiled } = before(text);
    const authoredRoot = text.indexOf("RootCopy");
    const generatedPart = text.indexOf("Output");
    expect(authoredDrawableGroupMoveOfferAt(source, compiled, authoredRoot)).toBe(false);
    expect(queryMoveElementSource(source, compiled, authoredRoot)).toBeNull();
    expect(authoredDrawableGroupMoveOfferAt(source, compiled, generatedPart)).toBeNull();
    expect(queryMoveElementSource(source, compiled, generatedPart)).toBeNull();
  });

  it("holds the moved declaration, both reference directions and previously shadow-free destination", () => {
    const { source, compiled } = before(original);
    const target = queryMoveElementSource(source, compiled, original.indexOf("Shoulder = offset") + 2)!;
    expect(target.statementId).toBe("move-proof:4");
    expect(queryMoveElementDestinations(compiled, target)).toEqual([
      { id: null, path: [] }, { id: "move-proof:6", path: ["Back"] }
    ]);

    const plan = planMoveElementReferenceProof(source, compiled, target, "move-proof:6")!;
    expect(plan).not.toBeNull();
    const expected = [
      "nui 1",
      "point Shoulder = coordinate(x: 40, y: 50)",
      "namespace Front {",
      "  point Origin = coordinate(x: 3, y: 4)",
      "}",
      "namespace Back {",
      "  point Origin = coordinate(x: 103, y: 104)",
      "  point Check = offset(from: ::Shoulder, dx: 0, dy: 0)",
      "  point Shoulder = offset(from: ::Front::Origin, dx: 0, dy: 0) // keep body",
      "}",
      "line Use = segment(start: ::Back::Shoulder, end: Shoulder)",
      "const Measure: number = ::Back::Shoulder#x",
      ""
    ].join("\n");
    expect(plan.candidateSource.normalizedSource).toBe(expected);
    expect(applyLineSplices(original.replaceAll("\n", "\r\n"), plan.splices)).toBe(expected.replaceAll("\n", "\r\n"));
    expect(plan.candidate.statementMap?.elementIdByStatementIndex.get(8)).toBe(target.elementId);
    for (const document of [compiled, plan.candidate]) {
      expect(document.document).not.toBeNull();
      const evaluated = evaluateElements(document.document!.elements, buildEvaluationOptions({ compiledDocument: document as LastGoodDslDocument, evaluationLimitIndex: undefined }));
      const map = document.statementMap;
      if (!map?.statementIndexByStatementId) throw new Error("expected exact statement provenance");
      const find = (index: number) => map.elementIdByStatementIndex.get(
        map.statementIndexByStatementId!.get(`move-proof:${index}`)!
      )!;
      expect(evaluated.computedGeometry.get(find(4))).toMatchObject({ kind: "point", x: 3, y: 4 });
      expect(evaluated.computedGeometry.get(find(8))).toMatchObject({ kind: "point", x: 40, y: 50 });
    }
  });

  it("moves a multiline nested declaration to root and keeps numeric input, template and anchor consumers", () => {
    const input = [
      "nui 1",
      "namespace A {",
      "  namespace Inner {",
      "    point Origin = coordinate(x: 3, y: 4)",
      "    point Tip = offset(",
      "      from: Origin, // authored origin",
      "      dx: 2,",
      "      dy: 3,",
      "    )",
      "  }",
      "}",
      "const X: number = A::Inner::Tip#x",
      "const DX: number = A::Inner::Tip#input#dx",
      'text Readout = label(text: "x=${A::Inner::Tip#x}", anchor: A::Inner::Tip)',
      ""
    ].join("\n");
    const { source, compiled } = before(input);
    const target = queryMoveElementSource(source, compiled, input.indexOf("point Tip") + 8)!;
    const rejection = vi.fn();
    const plan = planMoveElementReferenceProof(source, compiled, target, null, rejection);
    expect(rejection.mock.calls).toEqual([]);
    expect(plan?.candidateSource.normalizedSource).toBe([
      "nui 1",
      "namespace A {",
      "  namespace Inner {",
      "    point Origin = coordinate(x: 3, y: 4)",
      "  }",
      "}",
      "point Tip = offset(",
      "  from: ::A::Inner::Origin, // authored origin",
      "  dx: 2,",
      "  dy: 3,",
      ")",
      "const X: number = ::Tip#x",
      "const DX: number = ::Tip#input#dx",
      'text Readout = label(text: "x=${::Tip#x}", anchor: ::Tip)',
      ""
    ].join("\n"));
  });

  it("rewrites a line endpoint without removing the endpoint role", () => {
    const input = [
      "nui 1",
      "namespace A {",
      "  line L = segment(start: (3, 4), end: (7, 9))",
      "}",
      "namespace B {",
      "}",
      "point Read = offset(from: A::L#end, dx: 0, dy: 0)",
      ""
    ].join("\n");
    const { source, compiled } = before(input);
    const target = queryMoveElementSource(source, compiled, input.indexOf("line L") + 5)!;
    const plan = planMoveElementReferenceProof(source, compiled, target, "move-proof:4");
    expect(plan?.candidateSource.normalizedSource).toContain("point Read = offset(from: ::B::L#end, dx: 0, dy: 0)");
  });

  it("refuses a move that changes wildcard membership and a generated declaration", () => {
    const withSet = original + "group FrontGeometry = Front::*\n";
    const { source, compiled } = before(withSet);
    const target = queryMoveElementSource(source, compiled, withSet.indexOf("Shoulder = offset") + 1);
    expect(target).not.toBeNull();
    const reject = vi.fn();
    expect(planMoveElementReferenceProof(source, compiled, target!, "move-proof:6", reject)).toBeNull();
    expect(reject).toHaveBeenCalledWith("dependent-operation");

    const generated = ["nui 1", "for i in range(min: 1, max: 2, step: 1) {", "  point Generated = coordinate(x: 3, y: 4)", "}", ""].join("\n");
    const frame = before(generated);
    expect(queryMoveElementSource(frame.source, frame.compiled, generated.indexOf("Generated") + 1)).toBeNull();
  });

  it("refuses to change the drawing membership of a wildcard-based Style application", () => {
    const { source, compiled } = before([
      "nui 1", "style Ink {", "  color: #aa4455,", "}",
      "namespace A {", "  point Tip = coordinate(x: 3, y: 4)", "}", "namespace B {", "}",
      "group Shapes = A::*", "apply Shapes(style: Ink)", ""
    ].join("\n"));
    const target = queryMoveElementSource(source, compiled, source.normalizedSource.indexOf("point Tip") + 7);
    expect(target).not.toBeNull();
    const reject = vi.fn();
    const destination = queryMoveElementDestinations(compiled, target!).find(group => group.path.join(" ") === "B")!;
    expect(planMoveElementReferenceProof(source, compiled, target!, destination.id, reject)).toBeNull();
    expect(reject).toHaveBeenCalled();
  });

  it.each(["same", "fixed", "dynamic"] as const)(
    "#2834 checks reachable stroke suppliers when a Module point is lifted (%s)",
    async prior => {
      const normalizedSource = [
        "nui 1",
        "module M(color: string?, prior: string?) {",
        ...(prior === "same" ? [] : ["  style Prior {", `    color: ${prior === "fixed" ? "#aa4455" : "prior"},`, "  }"]),
        "  style Optional {", "    color: color,", "  }",
        "  namespace A {",
        `    point X[${prior === "same" ? "" : "Prior, "}Optional] = coordinate(x: 0, y: 0)`,
        "  }", "}",
        "style Outer {", "  color: #aa4455,", "}",
        "namespace Wrap {", '  instance I[Outer] = M(prior: "#aa4455")', "}", ""
      ].join("\n");
      const source = { normalizedSource, sourceRevision: 1 };
      const documentId = documentIdFromHost("file:///workspace/style-move.nui");
      const graph = await buildMultiDocumentImportGraph({
        root: { kind: "root-current", documentId, ...source },
        stagedAuthoredEndpoint: true,
        declarationContributors: [moduleDeclarationContributor],
        loader: { loadSavedDependency: async () => ({ status: "failed", reason: "missing" }) }
      });
      const artifact = graph.nodes.get(documentId)?.artifact;
      if (!artifact) throw new Error("Missing current graph artifact");
      const compiled = compileDslDocument(normalizedSource, {
        sourceRevision: source.sourceRevision, preparsed: artifact.parsed,
        assignedStatementIds: artifact.statementIdByStatementIndex, stagedRootScalarReferenceRoles: true,
        moduleRuntimeContext: createModuleRuntimeContext(graph,
          analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }))
      });
      expect(compiled.diagnostics).toEqual([]);
      const target = queryMoveElementSource(source, compiled, normalizedSource.indexOf("point X") + "point ".length);
      if (!target) throw new Error("Expected the Module point to be a valid Source target");
      const reject = vi.fn();
      const plan = planMoveElementReferenceProof(source, compiled, target, null, reject);
      expect(plan?.candidateSource.normalizedSource).toContain(prior === "same" ? "  point X[Optional]" : "  point X[Prior, Optional]");
      expect(reject).not.toHaveBeenCalled();
    }
  );

  it("preserves compiled Print and SVG Layer identities while remapping physical Source spans", () => {
    const { source, compiled } = before(original.replace("nui 1\n", "nui 1\nlayer Shared\n") + [
      "group FrontGeometry = [Front::Origin, Front::Shoulder]",
      "group BackGeometry = [Back::Origin, Back::Check]",
      "layout L {",
      "  place FrontGeometry(at: (0, 0))",
      "  place BackGeometry(at: (100, 0))",
      "}",
      "print P(layout: L, layers: [Shared], paper: a4, orientation: portrait, overlap: 0)",
      "svg S(layout: L, layers: [Shared], margin: 0)",
      ""
    ].join("\n"));
    const target = queryMoveElementSource(source, compiled, source.normalizedSource.indexOf("Shoulder = offset") + 1)!;
    const destination = queryMoveElementDestinations(compiled, target).find(group => group.path.join(" ") === "Back")!;
    const planned = planMoveElementReferenceProof(source, compiled, target, destination.id);
    expect(planned).not.toBeNull();
    for (const key of ["printOutputs", "svgOutputs"] as const) {
      const oldLayer = compiled.document?.[key][0]?.layers[0];
      const newLayer = planned?.candidate.document?.[key][0]?.layers[0];
      expect(newLayer?.identity).toBe(oldLayer?.identity);
      expect(newLayer?.name).toBe("Shared");
      expect(newLayer?.sourceSpan.start).toBeGreaterThan(oldLayer?.sourceSpan.start ?? 0);
      expect(planned?.candidateSource.normalizedSource.slice(newLayer?.sourceSpan.start, newLayer?.sourceSpan.end)).toBe("Shared");
    }
    expect(planned?.candidate.document?.layouts).toEqual(compiled.document?.layouts);
  });

  it("rejects an exact-scope collision and an out-of-date text snapshot", () => {
    const collision = original.replace("  point Check", "  point Shoulder = coordinate(x: 12, y: 13)\n  point Check");
    const { source, compiled } = before(collision);
    const target = queryMoveElementSource(source, compiled, collision.indexOf("Shoulder = offset") + 1)!;
    expect(target).not.toBeNull();
    expect(planMoveElementReferenceProof(source, compiled, target, "move-proof:6")).toBeNull();
    expect(queryMoveElementSource({ ...source, sourceRevision: 32 }, compiled, collision.indexOf("Shoulder = offset"))).toBeNull();
  });
});

it.each(["WrappedGeometry(at: (0, 0))", "Wrapped::A(origin: Wrapped::A.base, at: (0, 0))"])(
  "keeps the existing module execution guard for place %s", placement => {
    const { source, compiled } = before(original + [
      "module Part() {", "  point Base = coordinate(x: 2, y: 4)", "  export { base: Base }", "}",
      "namespace Wrapped {", "  instance A = Part()", "}", "group WrappedGeometry = Wrapped::*", "layout Sheet {", "  place " + placement, "}", ""
    ].join("\n"));
    const target = queryMoveElementSource(source, compiled, source.normalizedSource.indexOf("Shoulder = offset") + 1)!;
    const destination = queryMoveElementDestinations(compiled, target).find(group => group.path.join(" ") === "Back")!;
    const reject = vi.fn();
    expect(planMoveElementReferenceProof(source, compiled, target, destination.id, reject)).toBeNull();
    expect(reject).toHaveBeenCalledWith("dependent-operation");
  }
);

it("#2946 rejects stale logical/physical owners and forged move targets before destination or edit planning",()=>{
  const {source,compiled}=before(original);
  const caret=original.indexOf("Shoulder = offset")+2;
  const target=queryMoveElementSource(source,compiled,caret)!;
  const destination=queryMoveElementDestinations(compiled,target).find(row=>row.path.join("::")==="Back")!;
  expect(planMoveElementReferenceProof(source,compiled,target,destination.id)).not.toBeNull();
  const wrongTargets=[
    {...target,groups:[]},
    {...target,elementId:"not-the-same-drawable"},
    {...target,subtreeStatementIndices:[target.statementIndex]},
    {...target,runtimeElementIds:["not-a-runtime-id"]},
    {...target,groups:target.groups.map(group=>({...group,name:"Forged"}))}
  ];
  for(const wrong of wrongTargets){
    expect(queryMoveElementDestinations(compiled,wrong)).toEqual([]);
    const rejected=vi.fn();
    expect(planMoveElementReferenceProof(source,compiled,wrong,destination.id,rejected)).toBeNull();
    expect(rejected).toHaveBeenCalledWith("stale");
  }
  const index=target.statementIndex,statement=compiled.statements[index]!;
  const namespace=compiled.sourceLexicalNamespace!,map=compiled.statementMap!;
  const badLexical={...compiled,sourceLexicalNamespace:{...namespace,allDeclarations:namespace.allDeclarations.map(declaration=>
    declaration.statementIndex===index?{...declaration,statementId:"wrong-lexical-owner"}:declaration)}};
  const badPhysical={...compiled,statements:compiled.statements.map((row,i)=>i===index?{...statement,
    physicalSpan:{...statement.physicalSpan,segments:[{from:0,to:5}]}}:row)};
  const badReverse={...compiled,statementMap:{...map,statementIndexByStatementId:new Map(map.statementIndexByStatementId).set(target.statementId,index+1)}};
  const badMap={...compiled,spans:{...compiled.spans,sourceMap:{...compiled.spans.sourceMap,sourceRevision:source.sourceRevision+1}}};
  for(const bad of [badLexical,badPhysical,badReverse,badMap]){
    expect(queryMoveElementSource(source,bad,caret)).toBeNull();
    expect(queryMoveElementDestinations(bad,target)).toEqual([]);
    expect(planMoveElementReferenceProof(source,bad,target,destination.id)).toBeNull();
  }
  const mismatched={...source,normalizedSource:source.normalizedSource.replace("3, y: 4","8, y: 4")};
  expect(queryMoveElementSource(mismatched,compiled,caret)).toBeNull();
  expect(planMoveElementReferenceProof(mismatched,compiled,target,destination.id)).toBeNull();
});

it("#2946 refuses a lexical parent contradicting the authored parser parent",()=>{
  const raw=["nui 1","namespace A {","point Travel=coordinate(x:1,y:2)","}",
    "namespace B {","point Other=coordinate(x:2,y:3)","}"].join("\n");
  const {source,compiled}=before(raw);
  const caret=raw.indexOf("Travel"),target=queryMoveElementSource(source,compiled,caret)!;
  const namespace=compiled.sourceLexicalNamespace!,scope=namespace.scopeIndex;
  const other=compiled.statements.findIndex(row=>row.name==="Other");
  const bad={...compiled,sourceLexicalNamespace:{...namespace,scopeIndex:{...scope,
    scopeOfStatement:new Map(scope.scopeOfStatement).set(target.statementIndex,scope.scopeOfStatement.get(other)!)}}};
  expect(queryMoveElementSource(source,bad,caret)).toBeNull();
  expect(queryMoveElementDestinations(bad,target)).toEqual([]);
  expect(planMoveElementReferenceProof(source,bad,target,null)).toBeNull();
});

it("#2946 does not steal a parent comment or accept a forged physical insertion anchor",()=>{
  const raw=["nui 1","point Base=coordinate(x:1,y:2)","namespace Origin {",
    "  // belongs to Origin","  point Travel=offset(from:Base,dx:1,dy:0)","}",
    "namespace Dest {","  point Mark=coordinate(x:7,y:8)","}"].join("\n");
  const {source,compiled}=before(raw);
  const caret=raw.indexOf("Travel"),target=queryMoveElementSource(source,compiled,caret)!;
  const dest=queryMoveElementDestinations(compiled,target).find(row=>row.path.join("::")==="Dest")!;
  const healthy=planMoveElementReferenceProof(source,compiled,target,dest.id);
  expect(healthy?.candidateSource.normalizedSource).toBe(["nui 1","point Base=coordinate(x:1,y:2)","namespace Origin {",
    "  // belongs to Origin","}","namespace Dest {","  point Mark=coordinate(x:7,y:8)",
    "  point Travel=offset(from:Base,dx:1,dy:0)","}"].join("\n"));
  const map=compiled.statementMap!;
  const mutate=(index:number,edit:(row:typeof map.statements[number])=>typeof map.statements[number])=>{
    const next=edit(map.statements[index]!);
    const id=map.statementIdByStatementIndex!.get(index)!;
    return {...compiled,statementMap:{...map,statements:map.statements.map((row,i)=>i===index?next:row),
      statementRangeById:new Map(map.statementRangeById).set(id,next)}};
  };
  for(const bad of [mutate(target.statementIndex,row=>({...row,line:row.line-1})),
    mutate(target.statementIndex,row=>({...row,endLine:row.endLine+1})),
    mutate(target.statementIndex,row=>({...row,range:{...row.range,startLine:row.line-1}})),
    mutate(target.groups[0]!.statementIndex,row=>({...row,closeBraceLine:9,range:{...row.range,endLine:9}}))]){
    expect(queryMoveElementSource(source,bad,caret)).toBeNull();
    expect(queryMoveElementDestinations(bad,target)).toEqual([]);
    expect(planMoveElementReferenceProof(source,bad,target,dest.id)).toBeNull();
    expect(planMoveElementReferenceProof(source,bad,target,null)).toBeNull();
  }
});

it("#2946 proves the complete static namespace subtree, parent and exact destination closing boundary",async()=>{
  const normalizedSource=["nui 1","module Pattern(X:number) {","  point Base=coordinate(x:X,y:0)",
    "  namespace Destination {","    point Mark=coordinate(x:X,y:5) // destination comment","  }",
    "  namespace Moved {","    namespace Inner {","      point P=offset(from:Base,dx:2,dy:0) // moved comment","    }","    point Q=offset(from:Inner::P,dx:1,dy:0)","  }",
    "  point Use=offset(from:Moved::Inner::P,dx:0,dy:1)","}","instance One=Pattern(X:1)","instance Two=Pattern(X:30)"].join("\n");
  const source={normalizedSource,sourceRevision:31};
  const graph=await buildMultiDocumentImportGraph({root:{...source,kind:"root-current",documentId:documentIdFromHost("file:///move-subtree/root.nui")},
    stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>({status:"failed",reason:"missing"})}});
  const artifact=graph.nodes.get(graph.rootDocumentId)!.artifact;
  const compiled=compileDslDocument(normalizedSource,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:31,
    stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
  expect(compiled.diagnostics).toEqual([]);
  const caret=normalizedSource.indexOf("namespace Moved")+10;
  const target=queryMoveElementSource(source,compiled,caret)!;
  expect(target).not.toBeNull();
  expect(target.subtreeStatementIndices?.map(index=>compiled.statements[index]!.name)).toEqual(["Moved","Inner","P","Q"]);
  expect(target.runtimeElementIds).toHaveLength(4);
  const destination=queryMoveElementDestinations(compiled,target).find(row=>row.path.join("::")==="Destination")!;
  expect(destination).toBeDefined();
  expect(queryMoveElementDestinations(compiled,target).some(row=>row.path.includes("Moved")||row.path.includes("Inner"))).toBe(false);
  const plan=planMoveElementReferenceProof(source,compiled,target,destination.id);
  const expected=["nui 1","module Pattern(X:number) {","  point Base=coordinate(x:X,y:0)",
    "  namespace Destination {","    point Mark=coordinate(x:X,y:5) // destination comment",
    "    namespace Moved {","      namespace Inner {","        point P=offset(from:Base,dx:2,dy:0) // moved comment","      }",
    "      point Q=offset(from:Inner::P,dx:1,dy:0)","    }","  }",
    "  point Use=offset(from:Destination::Moved::Inner::P,dx:0,dy:1)","}","instance One=Pattern(X:1)","instance Two=Pattern(X:30)"].join("\n");
  expect(plan?.candidateSource.normalizedSource).toBe(expected);
  expect(applyLineSplices(normalizedSource,plan!.splices)).toBe(expected);
  for(const id of target.runtimeElementIds!)expect(plan!.candidate.document!.elements.some(row=>row.id===id)).toBe(true);
  for(const wrong of [{...target,subtreeStatementIndices:target.subtreeStatementIndices!.slice(0,3)},
    {...target,runtimeElementIds:target.runtimeElementIds!.slice(0,3)}]){
    expect(queryMoveElementDestinations(compiled,wrong)).toEqual([]);
    expect(planMoveElementReferenceProof(source,compiled,wrong,destination.id)).toBeNull();
  }
  const map=compiled.statementMap!;
  const brokenClose=(index:number)=>({...compiled,statementMap:{...map,statements:map.statements.map((row,i)=>i===index?{...row,closeBraceLine:row.line+1}:row)}});
  const truncated=brokenClose(target.statementIndex);
  expect(queryMoveElementSource(source,truncated,caret)).toBeNull();
  expect(planMoveElementReferenceProof(source,truncated,target,destination.id)).toBeNull();
  const destIndex=map.statementIndexByStatementId!.get(destination.id!)!;
  expect(queryMoveElementDestinations(brokenClose(destIndex),target).some(row=>row.id===destination.id)).toBe(false);
  const mixed={...compiled,moduleSemanticAnalysis:{...compiled.moduleSemanticAnalysis!}};
  expect(queryMoveElementSource(source,mixed,caret)).toBeNull();
  expect(queryMoveElementDestinations(mixed,target)).toEqual([]);
  expect(planMoveElementReferenceProof(source,mixed,target,destination.id)).toBeNull();
  const materialization=compiled.moduleMaterialization!,runtimeId=target.runtimeElementIds![0]!;
  const doc=compiled.document!,live=doc.elements.find(row=>row.id===runtimeId)!;
  for(const elements of [doc.elements.filter(row=>row.id!==runtimeId),
    doc.elements.map(row=>row.id===runtimeId?{...row,parentGroupId:"wrong-parent"}:row),[...doc.elements,live]]){
    const broken={...compiled,document:{...doc,elements}};
    expect(queryMoveElementSource(source,broken,caret)).toBeNull();
    expect(queryMoveElementDestinations(broken,target)).toEqual([]);
    expect(planMoveElementReferenceProof(source,broken,target,destination.id)).toBeNull();
  }
  const selected=materialization.executionStatements.find(row=>row.runtimeElementId===runtimeId)!;
  const retired=selected.instancePath[0]!;
  const withoutInstanceRows=materialization.executionStatements.filter(row=>row.instancePath[0]!==retired);
  const withoutInstanceOrigins=new Map([...materialization.originByRuntimeElementId].filter(([,origin])=>origin.instancePath[0]!==retired));
  const damaged=[
    {...materialization,executionStatements:materialization.executionStatements.filter(row=>row.runtimeElementId!==runtimeId)},
    {...materialization,executionStatements:materialization.executionStatements.filter(row=>row.runtimeElementId!==runtimeId),
      originByRuntimeElementId:new Map([...materialization.originByRuntimeElementId].filter(([id])=>id!==runtimeId))},
    {...materialization,executionStatements:withoutInstanceRows,originByRuntimeElementId:withoutInstanceOrigins},
    {...materialization,runtimeIdentityByElementId:new Map([...materialization.runtimeIdentityByElementId].filter(([id])=>id!==runtimeId))},
    {...materialization,executionStatements:[...materialization.executionStatements,selected]},
    {...materialization,executionStatements:materialization.executionStatements.map(row=>row.runtimeElementId===runtimeId?{...row,runtimeInstancePath:["other"]}:row)},
    {...materialization,originByRuntimeElementId:new Map([...materialization.originByRuntimeElementId].filter(([id])=>id!==runtimeId))}
  ];
  for(const corruption of damaged){
    const current={...compiled,moduleMaterialization:corruption};
    expect(queryMoveElementSource(source,current,caret)).toBeNull();
    expect(queryMoveElementDestinations(current,target)).toEqual([]);
    expect(planMoveElementReferenceProof(source,current,target,destination.id)).toBeNull();
  }
});

it.each([" ",""])("#2946 preserves the saved graph when an ordinary root declaration crosses a namespace (delimiter %j)",async space=>{
  const raw=["nui 1",'import "./lib.nui" as lib',"point Other=coordinate(x:30,y:2)",
    "point Base=coordinate(x:1,y:2)","namespace Dest {","point Unrelated=coordinate(x:5,y:2)","}",
    "namespace Origin {","point Travel=offset(from:Base,dx:2,dy:0)","}",
    `line Read=segment(start:${space}Origin::Travel,end:Other)`,""].join("\n");
  const saved=["nui 1","export module Shape(X:number) {","point P=coordinate(x:X,y:2)","export { Out:P }","}"].join("\n");
  const source={normalizedSource:raw,sourceRevision:31};
  const dependency={kind:"dependency-saved" as const,documentId:documentIdFromHost("file:///move-root/lib.nui"),
    normalizedSource:saved,savedSourceFingerprint:savedSourceFingerprintFromHost(saved)};
  const graph=await buildMultiDocumentImportGraph({root:{...source,kind:"root-current",documentId:documentIdFromHost("file:///move-root/root.nui")},
    stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:dependency})}});
  const artifact=graph.nodes.get(graph.rootDocumentId)!.artifact;
  const compiled=compileDslDocument(raw,{preparsed:artifact.parsed,sourceRevision:31,assignedStatementIds:artifact.statementIdByStatementIndex,
    stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
  expect(compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  const target=queryMoveElementSource(source,compiled,raw.indexOf("Travel"))!;
  expect(target).not.toBeNull();
  const dest=queryMoveElementDestinations(compiled,target).find(row=>row.path.join("::")==="Dest")!;
  const refused=vi.fn();
  const plan=planMoveElementReferenceProof(source,compiled,target,dest.id,refused);
  expect(refused.mock.calls).toEqual([]);
  expect(plan?.candidateSource.normalizedSource).toBe(["nui 1",'import "./lib.nui" as lib',"point Other=coordinate(x:30,y:2)",
    "point Base=coordinate(x:1,y:2)","namespace Dest {","point Unrelated=coordinate(x:5,y:2)","  point Travel=offset(from:Base,dx:2,dy:0)","}",
    "namespace Origin {","}","line Read=segment(start: ::Dest::Travel,end:Other)",""].join("\n"));
  expect(plan?.candidate.moduleRuntimeContext?.graph.dependencyFingerprints.get(dependency.documentId)).toBe(dependency.savedSourceFingerprint);
  expect(plan?.candidate.moduleRuntimeContext?.graph.rootSource.sourceRevision).toBe(32);
  expect(plan?.candidate.moduleRuntimeContext?.documentFor(dependency.documentId)?.source).toEqual(dependency);
});

it.each([50,100])("#2946 keeps destination proof linear for %i independent named scopes",count=>{
  const raw=["nui 1","point Base=coordinate(x:1,y:2)","line Travel=segment(start:Base,end:(10,2))",
    ...Array.from({length:count},(_,i)=>["namespace Dest"+i+" {","point P=coordinate(x:0,y:0)","}"]).flat()].join("\n");
  const {compiled,source}=before(raw);
  const namespace=compiled.sourceLexicalNamespace!,declarations=namespace.allDeclarations;
  const exact=createAuthoredStatementIdentityLookup(compiled);
  for(const index of compiled.statements.keys())expect(exact(index)).toEqual(authoredStatementIdentityAt(compiled,index));
  const chosen=declarations.find(row=>row.name==="Travel")!;
  const forged={...compiled,sourceLexicalNamespace:{...namespace,allDeclarations:[...declarations,{...chosen,statementId:"ambiguous-move-owner"}]}};
  const lookup=createAuthoredStatementIdentityLookup(forged);
  expect(lookup(chosen.statementIndex)).toEqual(authoredStatementIdentityAt(forged,chosen.statementIndex));
  expect(lookup(chosen.statementIndex).status).toBe("ambiguous");
  const target=queryMoveElementSource(source,compiled,raw.indexOf("Travel"))!;
  expect(target).not.toBeNull();
  let reads=0;
  const counted=new Proxy(declarations,{get(array,property,receiver){
    if(property===Symbol.iterator)return function*(){for(const row of array){reads++;yield row;}};
    if(property==="filter")return (...args:Parameters<typeof array.filter>)=>{reads+=array.length;return array.filter(...args);};
    return Reflect.get(array,property,receiver);
  }});
  const current={...compiled,sourceLexicalNamespace:{...namespace,allDeclarations:counted}};
  const choices=queryMoveElementDestinations(current,target);
  expect(choices.map(row=>row.path.join("::"))).toEqual(Array.from({length:count},(_,i)=>"Dest"+i));
  expect(reads).toBeLessThanOrEqual(declarations.length*6);
});

const contiguousNamespaceFixture=async(lines:readonly string[])=>{
 const normalizedSource=["nui 1","module Pattern(X:number) {","  point Base=coordinate(x:X,y:0)",...lines,"}","instance One=Pattern(X:1)","instance Two=Pattern(X:30)"].join("\n");
 const source={normalizedSource,sourceRevision:31};
 const graph=await buildMultiDocumentImportGraph({root:{...source,kind:"root-current",documentId:documentIdFromHost("file:///move-contiguous/root.nui")},stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>({status:"failed",reason:"missing"})}});
 const artifact=graph.nodes.get(graph.rootDocumentId)!.artifact;
 const compiled=compileDslDocument(normalizedSource,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:31,stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
 expect(compiled.diagnostics).toEqual([]);
 const target=queryMoveElementSource(source,compiled,normalizedSource.indexOf("namespace Moved")+10)!;
 expect(target).not.toBeNull();
 return {source,compiled,target};
};
it("#2714 stage1 preceding sibling's final static descendants are contiguous destinations",async()=>{
 const {source,compiled,target}=await contiguousNamespaceFixture([
  "  namespace Dest {","    point Earlier=coordinate(x:X,y:1)","    namespace Mid {","      namespace Last {","        point Seed=coordinate(x:X,y:2)","      } // Last", "    } // Mid","  } // Dest",
  "  namespace Moved {","    // owned","    point P=offset(from:Base,dx:2,dy:0)","  }", "  point Read=offset(from:Moved::P,dx:1,dy:0)"
 ]);
 const candidates=queryMoveElementDestinations(compiled,target);
 expect(candidates.map(row=>row.path.join("::"))).toEqual(["Dest","Dest::Mid","Dest::Mid::Last"]);
 for(const dest of candidates){
  const plan=planMoveElementReferenceProof(source,compiled,target,dest.id);expect(plan,dest.path.join("::")).not.toBeNull();
  const lines=plan!.candidateSource.normalizedSource.split("\n"),marker=lines.findIndex(line=>line.includes("namespace Moved"));
  expect(lines[marker]).toBe("  ".repeat(dest.path.length+1)+"namespace Moved {");
  expect(lines[marker+1]).toContain("// owned");
  expect(lines.filter(line=>/\/\/ (Dest|Mid|Last)$/.test(line))).toEqual(["      } // Last","    } // Mid","  } // Dest"]);
  expect(lines.find(line=>line.includes("point Read"))).toContain(`from:${dest.path.join("::")}::Moved::P`);
  expect(applyLineSplices(source.normalizedSource,plan!.splices)).toBe(plan!.candidateSource.normalizedSource);
 }
});
it("#2714 stage1 lift across consecutive ancestor closes into ancestor or Module body",async()=>{
 const {source,compiled,target}=await contiguousNamespaceFixture([
  "  namespace Outer {","    namespace Mid {","      namespace Inner {","        point Earlier=coordinate(x:X,y:1)","        namespace Moved {","          // owned","          point P=offset(from:Base,dx:2,dy:0)","        }", "      } // Inner", "    } // Mid", "  } // Outer", "  point Read=offset(from:Outer::Mid::Inner::Moved::P,dx:1,dy:0)"
 ]);
 const candidates=queryMoveElementDestinations(compiled,target);
 expect(candidates.map(row=>row.path.join("::"))).toEqual(["","Outer","Outer::Mid"]);
 for(const dest of candidates){
  const plan=planMoveElementReferenceProof(source,compiled,target,dest.id);expect(plan,dest.path.join("::")).not.toBeNull();
  const lines=plan!.candidateSource.normalizedSource.split("\n"),marker=lines.findIndex(line=>line.includes("namespace Moved"));
  expect(lines[marker]).toBe("  ".repeat(dest.path.length+1)+"namespace Moved {");
  expect(lines[marker-1]).toContain(["// Outer","// Mid","// Inner"][dest.path.length]);
  expect(lines.find(line=>line.includes("point Read"))).toContain(`from:${[...dest.path,"Moved","P"].join("::")}`);
  expect(applyLineSplices(source.normalizedSource,plan!.splices)).toBe(plan!.candidateSource.normalizedSource);
 }
});
it("#2714 stage1 cannot cross a later execution or unrelated namespace closing boundary",async()=>{
 const {compiled,target}=await contiguousNamespaceFixture([
  "  namespace Dest {","    namespace Last {","      point Seed=coordinate(x:X,y:2)","    }","    point Later=coordinate(x:X,y:3)","  }",
  "  namespace Moved {","    point P=offset(from:Base,dx:2,dy:0)","  }"
 ]);
 expect(queryMoveElementDestinations(compiled,target).map(row=>row.path.join("::"))).toEqual(["Dest"]);
 const lift=await contiguousNamespaceFixture(["  namespace Outer {","    namespace Inner {","      namespace Moved {","        point P=offset(from:Base,dx:2,dy:0)","      }","      point Later=coordinate(x:X,y:3)","    }","  }"]);
 const alternatives=queryMoveElementDestinations(lift.compiled,lift.target);
 expect(alternatives.map(row=>row.path.join("::"))).toEqual(["","Outer"]);
 for(const destination of alternatives){
  const plan=planMoveElementReferenceProof(lift.source,lift.compiled,lift.target,destination.id)!;
  expect(plan.candidateSource.normalizedSource.indexOf("namespace Moved")).toBeLessThan(plan.candidateSource.normalizedSource.indexOf("point Later"));
 }
});
it("#2714 stage1 new trivia-separated sibling is offered only with complete collision-free proof",async()=>{
 const {compiled,target}=await contiguousNamespaceFixture([
  "  namespace Dest {","    namespace Moved {","      point Decoy=coordinate(x:900,y:0)","    }","  }","  // separate trivia",
  "  namespace Moved {","    point P=offset(from:Base,dx:2,dy:0)","  }"
 ].map((line,index)=>index===1?line.replace("Moved","Same"):line));
 // Choose the source by its exact owner; the collision uses a distinct
 // nested declaration reached by a candidate owner, not name-only matching.
 expect(queryMoveElementDestinations(compiled,target).map(row=>row.path.join("::"))).toEqual(["Dest","Dest::Same"]);
 const collision=await contiguousNamespaceFixture([
  "  namespace Dest {","    namespace Moved {","      point Decoy=coordinate(x:900,y:0)","    }","  }","  // separate trivia",
  "  namespace Moved {","    point P=offset(from:Base,dx:2,dy:0)","  }"
 ]);
 const exact=queryMoveElementSource(collision.source,collision.compiled,collision.source.normalizedSource.lastIndexOf("namespace Moved")+10)!;
 expect(queryMoveElementDestinations(collision.compiled,exact).map(row=>row.path.join("::"))).toEqual(["Dest::Moved"]);
});
it("#2714 stage2 enumerates only exact whole-statement boundaries in static destination, never nested body lines",async()=>{
 const {source,compiled,target}=await contiguousNamespaceFixture([
  "  namespace Dest {", "    point First=coordinate(x:X,y:1)","    namespace Child {","      point Nested=coordinate(x:X,y:2)","    } // child","    point Last=coordinate(x:X,y:3)","  }",
  "  namespace Moved {","    point P=offset(from:Base,dx:2,dy:0)","  }",
  "  namespace After {","    point A=coordinate(x:X,y:4)","    point B=coordinate(x:X,y:5)","  }"
 ]);
 const byName=(name:string)=>compiled.sourceLexicalNamespace!.allDeclarations.find(row=>row.kind==="namespace"&&row.name===name)!.statementId;
 const lines=source.normalizedSource.split("\n"),at=(text:string)=>lines.findIndex(line=>line.includes(text));
 expect(namespaceMoveInsertionBoundaries(compiled,target,byName("Dest"))).toEqual([at("point First"),at("namespace Child"),at("point Last"),at("  namespace Moved")-1]);
 expect(namespaceMoveInsertionBoundaries(compiled,target,byName("After"))).toEqual([at("point A="),at("point B="),at("point B=")+1]);
 expect(namespaceMoveInsertionBoundaries(compiled,target,byName("Moved"))).toEqual([]);
 expect(namespaceMoveInsertionBoundaries(compiled,target,null)).toEqual([]);
 expect(queryMoveElementDestinations(compiled,target).map(row=>row.path.join("::"))).toEqual(["Dest","After"]);
});
it("#2714 stage2 control boundaries remain outside dynamic bodies and reject forged destination ownership",async()=>{
 const {source,compiled,target}=await contiguousNamespaceFixture([
  "  namespace Dest {","    for i in range(min:0,max:2,step:1) {","      point Item=coordinate(x:i,y:X)","    }","    point AfterLoop=coordinate(x:X,y:2)","  }",
  "  namespace Moved {","    point P=offset(from:Base,dx:2,dy:0)","  }"
 ]);
 const declaration=compiled.sourceLexicalNamespace!.allDeclarations.find(row=>row.kind==="namespace"&&row.name==="Dest")!;
 const lines=source.normalizedSource.split("\n"),at=(text:string)=>lines.findIndex(line=>line.includes(text));
 expect(namespaceMoveInsertionBoundaries(compiled,target,declaration.statementId)).toEqual([at("for i"),at("point AfterLoop"),at("point AfterLoop")+1]);
 const map=compiled.statementMap!,forged={...compiled,statementMap:{...map,statements:map.statements.map((info,index)=>index===declaration.statementIndex?{...info,closeBraceLine:info.line+1}:info)}};
 expect(namespaceMoveInsertionBoundaries(forged,target,declaration.statementId)).toEqual([]);
 expect(namespaceMoveInsertionBoundaries(compiled,{...target,runtimeElementIds:[]},declaration.statementId)).toEqual([]);
});
it("#2714 stage3 following sibling start can prove identical executable order, unlike its end",async()=>{
 const {source,compiled,target}=await contiguousNamespaceFixture([
  "  namespace Moved {","    point P=offset(from:Base,dx:2,dy:0)","  }",
  "  namespace After {","    point Seed=coordinate(x:X,y:2)","    point Use=offset(from:Moved::P,dx:1,dy:0)","  }",
  "  point Read=offset(from:Moved::P,dx:0,dy:3)"
 ]);
 const dest=compiled.sourceLexicalNamespace!.allDeclarations.find(row=>row.kind==="namespace"&&row.name==="After")!.statementId;
 const boundaries=namespaceMoveInsertionBoundaries(compiled,target,dest);
 expect(boundaries).toHaveLength(3);
 const plan=prepareNamespaceMoveAtBoundary(source,compiled,target,dest,boundaries[0]!);
 expect(plan).not.toBeNull();
 expect(plan!.candidateSource.normalizedSource).toContain("  namespace After {\n    namespace Moved {\n      point P=offset(from:Base,dx:2,dy:0)\n    }");
 expect(plan!.candidateSource.normalizedSource).toContain("from:After::Moved::P,dx:0,dy:3");
 const execution=(document:typeof compiled)=>document.moduleMaterialization!.executionStatements.map(row=>[row.runtimeElementId,row.sourceStatementId,row.parentGroupId,row.sourceBlockChild,document.moduleMaterialization!.sourceExecutionPositionByRuntimeElementId.get(row.runtimeElementId)]);
 expect(execution(plan!.candidate)).toEqual(execution(compiled));
 const options=(document:typeof compiled)=>buildEvaluationOptions({compiledDocument:document as LastGoodDslDocument,evaluationLimitIndex:document.document!.evaluationLimitIndex});
 const result=(document:typeof compiled)=>evaluateElements(document.document!.elements,options(document));
 expect(result(plan!.candidate).errors).toEqual([]);expect(result(plan!.candidate).computedGeometry).toEqual(result(compiled).computedGeometry);
 const reasons:string[]=[];
 expect(prepareNamespaceMoveAtBoundary(source,compiled,target,dest,boundaries[1]!,reason=>reasons.push(reason))).toBeNull();
 expect(prepareNamespaceMoveAtBoundary(source,compiled,target,dest,boundaries[2]!)).toBeNull();
 expect(reasons.length).toBe(1);
 // Stage 4 admits precisely the sibling start verified by the shared plan.
 expect(queryMoveElementDestinations(compiled,target).map(row=>row.path.join("::"))).toEqual(["After"]);
 expect(planMoveElementReferenceProof(source,compiled,target,dest)?.candidateSource.normalizedSource).toBe(plan!.candidateSource.normalizedSource);
});
it("#2714 stage2 mutually forged local child ranges cannot split a multiline actual declaration",async()=>{
 const {compiled,target}=await contiguousNamespaceFixture([
  "  namespace Dest {","    point A=coordinate(","      x:X,","      y:1,","    )","    point B=coordinate(x:X,y:2)","  }",
  "  namespace Moved {","    point P=offset(from:Base,dx:2,dy:0)","  }"
 ]);
 const dest=compiled.sourceLexicalNamespace!.allDeclarations.find(row=>row.kind==="namespace"&&row.name==="Dest")!.statementId;
 const index=compiled.statements.findIndex(row=>row.name==="A"),child=compiled.statements[index]!,map=compiled.statementMap!;
 expect(namespaceMoveInsertionBoundaries(compiled,target,dest)).toEqual([child.line-1,child.endLine,child.endLine+1]);
 const falseEnd=child.line+1;
 const forged={...compiled,statements:compiled.statements.map((row,i)=>i===index?{...row,endLine:falseEnd,documentRange:{...row.documentRange,endLine:falseEnd}}:row),statementMap:{...map,statements:map.statements.map((row,i)=>i===index?{...row,endLine:falseEnd}:row)}};
 expect(namespaceMoveInsertionBoundaries(forged,target,dest)).toEqual([]);
});
it.each(["forward","backward"] as const)("#2714 stage5 nonadjacent branch %s is admitted only at unchanged execution cut",async(direction)=>{
 const moved=["    namespace Moved {","      // owned comment","      point P=offset(from:Base,dx:2,dy:0)","    }"];
 const lines=direction==="forward"?["  namespace Left {","    point Before=coordinate(x:X,y:1)",...moved,"  } // left","  namespace Gap {","  } // gap","  namespace Right {","    namespace Deep {","      point After=coordinate(x:X,y:2)","    }","  }"]:
 ["  namespace Left {","    namespace Deep {","      point Before=coordinate(x:X,y:1)","    }","  } // left","  namespace Gap {","  } // gap","  namespace Right {",...moved,"    point After=coordinate(x:X,y:2)","  }"];
 const {source,compiled,target}=await contiguousNamespaceFixture([...lines,`  point Read=offset(from:${direction==="forward"?"Left":"Right"}::Moved::P,dx:1,dy:0)`]);
 const path=direction==="forward"?"Right::Deep":"Left::Deep";
 const destination=queryMoveElementDestinations(compiled,target).find(row=>row.path.join("::")===path);expect(destination).toBeDefined();
 const plan=planMoveElementReferenceProof(source,compiled,target,destination!.id)!;expect(plan).not.toBeNull();
 expect(plan.candidateSource.normalizedSource).toContain(`from:${path}::Moved::P`);
 expect(plan.candidateSource.normalizedSource.indexOf("point Before")).toBeLessThan(plan.candidateSource.normalizedSource.indexOf("namespace Moved"));
 expect(plan.candidateSource.normalizedSource.indexOf("namespace Moved")).toBeLessThan(plan.candidateSource.normalizedSource.indexOf("point After"));
 for(const token of ["// left","// gap","// owned comment"])expect(plan.candidateSource.normalizedSource).toContain(token);
 expect(planMoveElementReferenceProof(source,compiled,target,destination!.id)?.candidateSource.normalizedSource).toBe(plan.candidateSource.normalizedSource);
 expect(planMoveElementReferenceProof({...source,sourceRevision:source.sourceRevision+1},compiled,target,destination!.id)).toBeNull();
 const execution=(document:typeof compiled)=>document.moduleMaterialization!.executionStatements.map(row=>[row.runtimeElementId,row.sourceStatementId,row.parentGroupId,row.sourceBlockChild,document.moduleMaterialization!.sourceExecutionPositionByRuntimeElementId.get(row.runtimeElementId)]);
 expect(execution(plan.candidate)).toEqual(execution(compiled));
});


it("#2714 stage2 excludes projected declaration boundaries inside one direct authored export envelope",async()=>{
  const {source,compiled,target}=await contiguousNamespaceFixture([
    "  namespace Outer {","    namespace Moved {","      point P=offset(from:Base,dx:2,dy:0)","    }","  }",
    "  export {","    const A:number=1,","    const B:point=coordinate(x:2,y:3)","  }",
    "  point Later=coordinate(x:4,y:0)"
  ]);
  const lines=source.normalizedSource.split("\n"),at=(s:string)=>lines.findIndex(line=>line.includes(s));
  const boundaries=namespaceMoveInsertionBoundaries(compiled,target,null);
  expect(boundaries).toContain(at("export {"));
  expect(boundaries).toContain(at("point Later"));
  expect(boundaries.filter(line=>line>at("export {")&&line<at("point Later"))).toEqual([]);
});

it.each(["layer","style"] as const)("#2714 stage4 returns the actual rejected namespace and proof reason for %s",async kind=>{
 const {source,compiled,target}=await contiguousNamespaceFixture([
  ...(kind==="layer"?["  layer Mark"]:["  style Mark {","    width:2px,","  }"]),
  "  group DestSet=Dest::*",`  apply DestSet(${kind}:Mark)`,
  "  namespace Moved {","    point P=offset(from:Base,dx:2,dy:0)","  }",
  "  namespace Dest {","    point Tail=coordinate(x:3,y:0)","  }"
 ]);
 const id=compiled.sourceLexicalNamespace!.allDeclarations.find(d=>d.kind==="namespace"&&d.name==="Dest")!.statementId;
 const direct:string[]=[],reported:unknown[]=[];
 expect(planMoveElementReferenceProof(source,compiled,target,id,reason=>direct.push(reason))).toBeNull();
 expect(direct).toEqual([kind==="layer"?"dependent-operation":"drawing-gate"]);
 expect(queryMoveElementDestinations(compiled,target,(destination,reason)=>reported.push({destination,reason}))).toEqual([]);
 expect(reported).toEqual([{destination:{id,path:["Dest"]},reason:direct[0]}]);
});
