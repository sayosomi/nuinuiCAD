import { isDeepStrictEqual } from "node:util";
import { expect, it, inject } from "vitest";
import { compileDslDocument, createModuleRuntimeContext, measurementSourceOwnersFor } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildMultiDocumentImportGraph, analyzeMultiDocumentModuleSemantics, documentIdFromHost,
  savedSourceFingerprintFromHost, moduleDeclarationContributor, SavedDocumentArtifactCache } from "@nuinuicad/nui-language/workspace";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { prepareRustEvaluation } from "../geometry/rustEvaluationRunner";
import { evaluationPayloadToResult } from "../geometry/evaluationPayload";
import { evaluateElements } from "../geometry/evaluate";
import { createRustStdioParityClient } from "../../test/evaluationParitySupport";
import { referencePickCandidates } from "../model/referencePickCandidates";
import { measurementParameterExecutionReceiptFor,measurementExecutionReceiptFor, measurementReplacementMatches, measurementReplacementProposals, measurementRetainedEvaluationMatches, measurementDraftCandidateCompiled, measurementDraftTupleReceiptFor, measurementDraftReplacementProposals, measurementDraftTransitionMatches, measurementDraftCompletionRetentionMatches } from "./referencePickMeasurementReceipt";

const compileFixture = async (source: string, ids?: ReadonlyMap<number, string>, cache = new SavedDocumentArtifactCache()) => {
  const documentId = documentIdFromHost("file:///measurement-receipt/root.nui");
  const graph = await buildMultiDocumentImportGraph({
    root: { kind: "root-current", sourceRevision: ids ? 2 : 1, normalizedSource: source, documentId },
    ...(ids ? { rootStatementIdByStatementIndex: ids } : {}),
    cache, stagedAuthoredEndpoint: true, declarationContributors: [moduleDeclarationContributor],
    loader: { loadSavedDependency: async () => ({ status: "loaded", snapshot: {
      kind: "dependency-saved", documentId: documentIdFromHost("file:///measurement-receipt/lib.nui"),
      savedSourceFingerprint: savedSourceFingerprintFromHost("lib1"),
      normalizedSource: "nui 1\nexport module Mark() {\npoint Outside=coordinate(x:99,y:99)\n}"
    } }) }
  });
  const artifact = graph.nodes.get(documentId)!.artifact;
  const compiled = compileDslDocument(source, { preparsed: artifact.parsed, sourceRevision: ids ? 2 : 1,
    assignedStatementIds: artifact.statementIdByStatementIndex, stagedRootScalarReferenceRoles: true,
    moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }))
  });
  return {compiled,cache};
};
const fixture = async (source: string, ids?: ReadonlyMap<number,string>, cache?: SavedDocumentArtifactCache) => {
  const {compiled,cache:usedCache}=await compileFixture(source,ids,cache);
  expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("missing exact fixture");
  const ownerIndex = compiled.statements.findIndex(statement => statement.kind === "typedDeclaration" && statement.name === "Measure");
  expect(ownerIndex).toBeGreaterThan(0);
  const prepared = prepareRustEvaluation(compiled.document.elements, buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined }));
  expect(prepared.rustEligible).toBe(true);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string") throw new Error("need actual Rust stdio");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try { return { compiled, prepared, ownerIndex, cache: usedCache, evaluation: evaluationPayloadToResult(await rust.evaluateInput(prepared.input)) }; }
  finally { rust.dispose(); }
};

const moduleSource = (form: "direct" | "alias" | "private", path: "joined" | "bezier", offPath = false) => {
  const measurement = `const Measure:number=pathDistance(path:Parts::Rail,point1:Parts::Rail#start,point2:${offPath ? "Outside" : "Parts::Rail#end"})`;
  return ["nui 1", 'import "./lib.nui" as lib', "module Shape(base:point,len:number) {",
    "point A=from(source:base)", "point B=offset(from:A,dx:len,dy:0)", "point C=offset(from:B,dx:0,dy:5)",
    "point Outside=offset(from:A,dx:2,dy:-8)", "namespace Parts {",
    ...(path === "joined" ? ["line AB=segment(start:A,end:B)", "line BC=segment(start:B,end:C)", "line Rail=join(paths:[AB,BC],closed:false)"] :
      ["curve Rail=bezier(start:A,end:B,startAngle:20,startLength:3,endAngle:0,endLength:3)"]), "}",
    ...(form === "direct" ? [`export { ${measurement} }`] : [measurement, ...(form === "alias" ? ["export { Measure }"] : [])]), "}",
    "example {", "instance One=Shape(base:(0,0),len:10)", "instance Two=Shape(base:(30,40),len:35)",
    ...(form === "private" ? [] : ["point First=coordinate(x:One.Measure,y:1)", "point Second=coordinate(x:Two.Measure,y:2)"]),
    "instance Saved=lib::Mark()", "}"].join("\n");
};

it.each(["direct","alias","private"] as const)("checks actual independent joined path receipts for %s", async form => {
  const { compiled, prepared, ownerIndex, evaluation } = await fixture(moduleSource(form, "joined"));
  expect(evaluation.errors).toEqual([]);
  const receipt = measurementExecutionReceiptFor(compiled, ownerIndex, prepared, evaluation);
  expect(receipt?.occurrences.map(occurrence => occurrence.expectedValue)).toEqual([15,40]);
  expect(receipt?.occurrences.map(occurrence => occurrence.operands.map(operand => operand.runtimeTarget.pointKey))).toEqual([
    [undefined,"start","end"],[undefined,"start","end"]
  ]);
  expect(new Set(receipt?.occurrences.map(occurrence => occurrence.operands[0]?.runtimeTarget.statementId)).size).toBe(2);
  if (!receipt) throw new Error("missing exact receipt");
  const changed = new Map(evaluation.computedScalarBindings);
  const binding = receipt.occurrences[1]!.bindingId;
  const value = changed.get(binding)!;
  if (value.status !== "ok" || value.value.kind !== "number") throw new Error("missing scalar");
  changed.set(binding, { ...value, value: { kind: "number", value: value.value.value + 1 } });
  expect(measurementExecutionReceiptFor(compiled, ownerIndex, prepared, { ...evaluation, computedScalarBindings: changed })).toBeNull();
  const versions = prepared.input.bindingVersions!;
  const badPrepared = { ...prepared, input: { ...prepared.input, bindingVersions: { ...versions,
    versions: versions.versions.map(version => version.bindingId === binding ? { ...version, versionId: "forged" } : version) } } };
  expect(measurementExecutionReceiptFor(compiled, ownerIndex, badPrepared, evaluation)).toBeNull();
});

it("accepts actual Bezier shape and endpoint reads, not a geometry-only off-path result", async () => {
  const good = await fixture(moduleSource("direct", "bezier"));
  const receipt = measurementExecutionReceiptFor(good.compiled, good.ownerIndex, good.prepared, good.evaluation);
  expect(receipt?.occurrences).toHaveLength(2);
  expect(receipt?.occurrences[0]?.expectedValue).toBeGreaterThan(10);
  expect(receipt?.occurrences[1]?.expectedValue).toBeGreaterThan(35);
  const bad = await fixture(moduleSource("private", "bezier", true));
  expect(bad.evaluation.errors).toEqual([]);
  expect(measurementExecutionReceiptFor(bad.compiled, bad.ownerIndex, bad.prepared, bad.evaluation)).toBeNull();
  const dependent = await fixture(moduleSource("direct", "bezier", true));
  expect(dependent.evaluation.errors.length).toBeGreaterThan(0);
  expect(measurementExecutionReceiptFor(dependent.compiled, dependent.ownerIndex, dependent.prepared, dependent.evaluation)).toBeNull();
});

it("checks an exact nonfinal path stage in a file-root measurement, not the final stage", async () => {
  const source = ["nui 1", 'import "./lib.nui" as lib',
    "point A=coordinate(x:0,y:0)", "point B=coordinate(x:10,y:0)",
    "line Rail=segment(start:A,end:B)",
    "const Measure:number=pathDistance(path:Rail,point1:Rail#start,point2:Rail#end)",
    "reverse Rail()", "instance Saved=lib::Mark()"].join("\n");
  const { compiled, prepared, ownerIndex, evaluation } = await fixture(source);
  const receipt = measurementExecutionReceiptFor(compiled, ownerIndex, prepared, evaluation);
  expect(receipt?.occurrences.map(occurrence => occurrence.expectedValue)).toEqual([10]);
  expect(receipt?.occurrences[0]?.operands[0]?.runtimeTarget.stagePath).not.toEqual(["final"]);
  expect(receipt?.occurrences[0]?.operands[1]?.runtimeTarget.pointKey).toBe("start");
});


it("filters a complete shared tuple by all real candidate occurrences and matches rebuilt exact lowering", async () => {
  const source = moduleSource("direct", "joined");
  const before = await fixture(source);
  const receipt = measurementExecutionReceiptFor(before.compiled, before.ownerIndex, before.prepared, before.evaluation);
  if (!receipt) throw new Error("missing initial measurement receipt");
  const target = receipt.source.slots.find(slot => slot.ordinal === 2)!.target;
  const candidates = referencePickCandidates({ compiled: before.compiled, evaluation: before.evaluation, target,
    excludeCyclicSourceReferences: true, stagedAuthoredMembers: true });
  const proposals = measurementReplacementProposals(before.compiled, receipt, target, before.prepared, before.evaluation, candidates);
  const proposal = [...proposals.values()].find(value => value.replacement === "B");
  expect(proposal?.candidateIds.size).toBe(2);
  expect(proposal?.occurrences.map(row => row.expectedValue).sort((a,b)=>a-b)).toEqual([10,35]);
  expect([...proposals.values()].some(row => row.replacement === "Outside")).toBe(false);
  if (!proposal) throw new Error("missing B proposal");
  const edited = source.slice(0,target.range.from)+proposal.replacement+source.slice(target.range.to);
  const after = await fixture(edited, before.compiled.statementMap?.statementIdByStatementIndex, before.cache);
  const rebuilt = measurementExecutionReceiptFor(after.compiled, after.ownerIndex, after.prepared, after.evaluation);
  expect(rebuilt?.occurrences.map(o=>o.expectedValue)).toEqual([10,35]);
  expect(rebuilt && measurementReplacementMatches(receipt, proposal, rebuilt)).toBe(true);
  expect(rebuilt && measurementRetainedEvaluationMatches(before.compiled, receipt, before.prepared,before.evaluation,
    after.compiled, rebuilt,after.prepared, after.evaluation, isDeepStrictEqual)).toBe(true);
  const changedOutside = new Map(after.evaluation.computedGeometry);
  const unrelated = [...changedOutside.values()].find(value=>value.name==="Outside" && value.kind==="point");
  if (unrelated?.kind !== "point") throw new Error("missing independent point");
  changedOutside.set(unrelated.elementId, {...unrelated,x:unrelated.x+1});
  expect(rebuilt && measurementRetainedEvaluationMatches(before.compiled, receipt, before.prepared,before.evaluation,
    after.compiled, rebuilt,after.prepared, {...after.evaluation,computedGeometry:changedOutside}, isDeepStrictEqual)).toBe(false);
  expect([...after.evaluation.computedGeometry.values()].find(value=>value.name==="First")).toMatchObject({x:10,y:1});
  expect([...after.evaluation.computedGeometry.values()].find(value=>value.name==="Second")).toMatchObject({x:35,y:2});
  const one = [...proposal.candidateIds][0];
  const missing = candidates.filter(candidate => candidate.elementId !== one);
  expect([...measurementReplacementProposals(before.compiled,receipt,target,before.prepared,before.evaluation,missing).values()]
    .some(row=>row.replacement==="B")).toBe(false);
});

it("proves formal occurrences without publishing them or replacing missing Example witnesses",async()=>{
  const source=moduleSource("direct","joined")+"\ninstance Formal=Shape(base:(100,100),len:50)";
  const before=await fixture(source);
  const receipt=measurementExecutionReceiptFor(before.compiled,before.ownerIndex,before.prepared,before.evaluation);
  if(!receipt)throw Error("Missing exact formal measurement receipt");
  expect(receipt.occurrences).toHaveLength(3);
  const target=receipt.source.slots.find(slot=>slot.ordinal===2)!.target;
  const all=referencePickCandidates({compiled:before.compiled,evaluation:before.evaluation,target,
    excludeCyclicSourceReferences:true,stagedAuthoredMembers:true});
  const isFormal=(candidate:typeof all[number])=>candidate.options.some(option=>option.presentationPath?.occurrenceLabel==="Formal");
  const presented=all.filter(candidate=>!isFormal(candidate));
  expect(presented.length).toBeLessThan(all.length);
  const find=(candidates:typeof all,evaluation=before.evaluation)=>[...measurementReplacementProposals(
    before.compiled,receipt,target,before.prepared,evaluation,candidates).values()].find(row=>row.replacement==="B");
  const proposal=find(presented);
  expect(proposal?.occurrences.map(row=>row.expectedValue).sort((a,b)=>a-b)).toEqual([10,35,50]);
  expect(proposal?.candidateIds.size).toBe(2);
  expect(all.filter(isFormal).every(candidate=>!proposal?.candidateIds.has(candidate.elementId))).toBe(true);
  const missingVisible=[...proposal!.candidateIds][0]!;
  expect(find(presented.filter(candidate=>candidate.elementId!==missingVisible))).toBeUndefined();
  const formalOperand=proposal!.occurrences.find(row=>row.expectedValue===50)!.operands[2]!.runtimeTarget.statementId;
  const missingFormal=new Map(before.evaluation.computedGeometry);missingFormal.delete(formalOperand);
  expect(find(presented,{...before.evaluation,computedGeometry:missingFormal})).toBeUndefined();
  expect(find([])).toBeUndefined();
});

it.each(["direct","alias","private"] as const)("projects the exact retained shared measurement closure for %s markers",async form=>{
  const complete=moduleSource(form,"joined");
  const all=complete.replace("path:Parts::Rail,point1:Parts::Rail#start,point2:Parts::Rail#end",
    "path:<?>,point1:<?>,point2:<?>");
  const partial=all.replace("path:<?>","path:Parts::Rail").replace("point1:<?>","point1:Parts::Rail#start");
  for(const [source,count] of [[all,3],[partial,1]] as const){
    const {compiled}=await compileFixture(source);
    expect(compiled.document).toBeNull();
    const draft=compiled.unassignedReferenceDraft;
    expect(draft?.measurementSource?.slots).toHaveLength(count);
    expect(draft?.measurementSource?.fixedOperands).toHaveLength(3-count);
    expect(draft?.measurementSource?.calls).toHaveLength(2);
    const execution=draft?.compiled;
    if(!execution || !isLastGoodDslDocument(execution))throw Error("missing exact execution-only projection");
    const prepared=prepareRustEvaluation(execution.document.elements,buildEvaluationOptions({compiledDocument:execution,evaluationLimitIndex:undefined}));
    expect(prepared.rustEligible).toBe(true);
    const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
    try{
      const evaluated=evaluationPayloadToResult(await rust.evaluateInput(prepared.input));
      expect(evaluated.errors).toEqual([]);
      expect([...evaluated.computedGeometry.values()].some(value=>value.name==="First"||value.name==="Second")).toBe(false);
      expect([...evaluated.computedGeometry.values()].filter(value=>value.name?.endsWith("Outside"))).toHaveLength(3);
    }finally{rust.dispose();}
    const formal=compileDslDocument(source,{sourcePurpose:"formal-output",sourceRevision:compiled.spans.sourceMap.sourceRevision,
      preparsed:compiled.moduleRuntimeContext!.graph.nodes.get(compiled.moduleRuntimeContext!.rootDocumentId)!.artifact.parsed,
      moduleRuntimeContext:compiled.moduleRuntimeContext,stagedRootScalarReferenceRoles:true});
    expect(formal.document).toBeNull();expect(formal.unassignedReferenceDraft).toBeUndefined();
  }
});


it.each([[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]] as const)(
  "shared draft tuple is feasible in both occurrences for order %d %d %d",async(...order)=>{
    let source=moduleSource("direct","joined").replace("path:Parts::Rail,point1:Parts::Rail#start,point2:Parts::Rail#end","path:<?>,point1:<?>,point2:<?>");
    const picks=["Parts::Rail","Parts::Rail#start","B"];
    let ids:ReadonlyMap<number,string>|undefined,cache:SavedDocumentArtifactCache|undefined;
    for(const ordinal of order){
      const current=await compileFixture(source,ids,cache);const {compiled}=current;cache=current.cache;
      ids=compiled.statementMap?.statementIdByStatementIndex;
      const draft=compiled.unassignedReferenceDraft?.compiled;
      if(!draft || !isLastGoodDslDocument(draft))throw Error("missing draft: "+JSON.stringify(compiled.diagnostics));
      const prepared=prepareRustEvaluation(draft.document.elements,buildEvaluationOptions({compiledDocument:draft,evaluationLimitIndex:undefined}));
      const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
      try{
        const evaluation=evaluationPayloadToResult(await rust.evaluateInput(prepared.input));
        const receipt=measurementDraftTupleReceiptFor(compiled,prepared,evaluation);
        const candidateCompiled=measurementDraftCandidateCompiled(compiled);
        if(!receipt||!candidateCompiled)throw Error("missing draft tuple receipt");
        const target=receipt.source.slots.find(slot=>slot.ordinal===ordinal)!.target;
        const catalogs=new Map(receipt.source.slots.map(slot=>[slot.ordinal,referencePickCandidates({compiled:candidateCompiled,evaluation,target:slot.target,
          stagedAuthoredMembers:true,excludeCyclicSourceReferences:true})]));
        const proposals=measurementDraftReplacementProposals(candidateCompiled,receipt,target,prepared,evaluation,catalogs);
        const picked=[...proposals.values()].find(value=>value.replacement===picks[ordinal]);
        expect(picked?.candidateIds.size).toBe(2);
        if(!picked)throw Error("missing shared legal candidate");
        source=source.slice(0,target.range.from)+picked.replacement+source.slice(target.range.to);
        if(picked.completion){
          const after=await fixture(source,ids,cache);
          const actual=measurementExecutionReceiptFor(after.compiled,after.ownerIndex,after.prepared,after.evaluation);
          expect(actual?.occurrences.map(o=>o.expectedValue)).toEqual([10,35]);
          expect(actual&&measurementReplacementMatches(receipt,picked.completion,actual)).toBe(true);
          expect(actual&&measurementDraftCompletionRetentionMatches(receipt,evaluation,after.compiled,actual,after.prepared,after.evaluation,isDeepStrictEqual)).toBe(true);
          const released=[...after.evaluation.computedGeometry].filter(([id])=>!evaluation.computedGeometry.has(id));
          expect(released).toHaveLength(2);
          for(const [id,geometry] of released){
            const missing=new Map(after.evaluation.computedGeometry);missing.delete(id);
            const missingCapture=new Map(after.evaluation.preMutationGeometry);missingCapture.delete(id);
            const missingEnabled=new Set(after.evaluation.effectiveEnabledElementIds);missingEnabled.delete(id);
            const missingEvaluated=new Set(after.evaluation.evaluatedElementIds);missingEvaluated.delete(id);
            const missingVisible=new Set(after.evaluation.effectiveVisibleElementIds);missingVisible.delete(id);
            const forged=new Map(after.evaluation.computedGeometry);forged.set(id,{...geometry,elementId:"other"});
            if(geometry.kind!=="point")throw Error("expected dependent point");
            const changed=new Map(after.evaluation.computedGeometry);changed.set(id,{...geometry,x:999});
            for(const corrupt of [{computedGeometry:missing},{preMutationGeometry:missingCapture},
              {effectiveEnabledElementIds:missingEnabled},{evaluatedElementIds:missingEvaluated},
              {effectiveVisibleElementIds:missingVisible},{computedGeometry:forged},{computedGeometry:changed}]){
              expect(actual&&measurementDraftCompletionRetentionMatches(receipt,evaluation,after.compiled,actual,after.prepared,
                {...after.evaluation,...corrupt},isDeepStrictEqual)).toBe(false);
            }
          }
        }else{
          const next=await compileFixture(source,ids,cache);
          const projected=next.compiled.unassignedReferenceDraft?.compiled;
          if(!projected||!isLastGoodDslDocument(projected))throw Error("partial projection unavailable");
          const nextPrepared=prepareRustEvaluation(projected.document.elements,buildEvaluationOptions({compiledDocument:projected,evaluationLimitIndex:undefined}));
          const nextEvaluation=evaluationPayloadToResult(await rust.evaluateInput(nextPrepared.input));
          const after=measurementDraftTupleReceiptFor(next.compiled,nextPrepared,nextEvaluation);
          expect(after&&measurementDraftTransitionMatches(receipt,picked,after,evaluation,nextEvaluation,isDeepStrictEqual)).toBe(true);
        }
      }finally{rust.dispose();}
    }
  }
);

it.each(["angle","distance"].flatMap(builtin=>[1,2].flatMap(count=>[true,false].flatMap(saved=>[[0,1],[1,0]].map(order=>({builtin,count,saved,order}))))))(
 "whole $builtin $count occurrence(s), saved=$saved, order=$order",async({builtin,count,saved,order})=>{
  let source=moduleSource("direct","joined").replace("pathDistance(path:Parts::Rail,point1:Parts::Rail#start,point2:Parts::Rail#end)",builtin+"(<?>,<?>)");
  if(count===1)source=source.replace("instance Two=Shape(base:(30,40),len:35)\n","").replace("point Second=coordinate(x:Two.Measure,y:2)\n","");
  if(!saved)source=source.replace('import "./lib.nui" as lib\n',"").replace("instance Saved=lib::Mark()\n","");
  const picks=["A","C"];let ids:ReadonlyMap<number,string>|undefined,cache:SavedDocumentArtifactCache|undefined;
  for(const ordinal of order){
    const current=await compileFixture(source,ids,cache),{compiled}=current;cache=current.cache;
    ids=compiled.statementMap?.statementIdByStatementIndex;
    const draft=compiled.unassignedReferenceDraft?.compiled;if(!draft||!isLastGoodDslDocument(draft))throw Error("missing draft: "+JSON.stringify(compiled.diagnostics));
    const prepared=prepareRustEvaluation(draft.document.elements,buildEvaluationOptions({compiledDocument:draft,evaluationLimitIndex:undefined}));
    const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
    try{
      const ev=evaluationPayloadToResult(await rust.evaluateInput(prepared.input));
      const receipt=measurementDraftTupleReceiptFor(compiled,prepared,ev),candidateCompiled=measurementDraftCandidateCompiled(compiled);
      if(!receipt||!candidateCompiled)throw Error("missing shared draft receipt");
      const target=receipt.source.slots.find(slot=>slot.ordinal===ordinal)!.target;
      const catalogs=new Map(receipt.source.slots.map(slot=>[slot.ordinal,referencePickCandidates({compiled:candidateCompiled,evaluation:ev,target:slot.target,stagedAuthoredMembers:true,excludeCyclicSourceReferences:true})]));
      const proposals=measurementDraftReplacementProposals(candidateCompiled,receipt,target,prepared,ev,catalogs);
      const picked=[...proposals.values()].find(value=>value.replacement===picks[ordinal]);
      if(!picked)throw Error("missing selected "+picks[ordinal]);
      source=source.slice(0,target.range.from)+picked.replacement+source.slice(target.range.to);
      if(picked.completion){
        const after=await fixture(source,ids,cache);const actual=measurementExecutionReceiptFor(after.compiled,after.ownerIndex,after.prepared,after.evaluation);
        expect(actual?.occurrences).toHaveLength(count);
        expect(actual&&measurementReplacementMatches(receipt,picked.completion,actual)).toBe(true);
        expect(actual&&measurementDraftCompletionRetentionMatches(receipt,ev,after.compiled,actual,after.prepared,after.evaluation,isDeepStrictEqual)).toBe(true);
      }
    }finally{rust.dispose();}
  }
});

it.each(["extract","transformCopy"].flatMap(kind=>[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]].map(order=>({kind,order}))))("whole generated retained path $kind $order",async({kind,order})=>{
  let source=moduleSource("direct","joined").replace("line Rail=join(paths:[AB,BC],closed:false)",
    "line Rail=join(paths:[AB,BC],closed:false)\n"+(kind==="extract"?"extract Gen(source:Rail,parts:[Whole:start..end])":"transformCopy Gen(startPoint:A,endPoint:C,parts:[Whole:Rail])"))
    .replace("path:Parts::Rail,point1:Parts::Rail#start,point2:Parts::Rail#end","path:<?>,point1:<?>,point2:<?>");
  const picks=["Parts::Gen.Whole","Parts::Gen.Whole#start","Parts::Gen.Whole#end"];let ids:ReadonlyMap<number,string>|undefined,cache:SavedDocumentArtifactCache|undefined;
  for(const ordinal of order){
    const current=await compileFixture(source,ids,cache),{compiled}=current;cache=current.cache;ids=compiled.statementMap?.statementIdByStatementIndex;
    const draft=compiled.unassignedReferenceDraft?.compiled;if(!draft||!isLastGoodDslDocument(draft))throw Error("missing draft "+JSON.stringify(compiled.diagnostics));
    const prepared=prepareRustEvaluation(draft.document.elements,buildEvaluationOptions({compiledDocument:draft,evaluationLimitIndex:undefined}));
    const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
    try{
      const ev=evaluationPayloadToResult(await rust.evaluateInput(prepared.input));
      const receipt=measurementDraftTupleReceiptFor(compiled,prepared,ev),candidateCompiled=measurementDraftCandidateCompiled(compiled);
      if(!receipt||!candidateCompiled)throw Error("missing generated draft receipt");
      const target=receipt.source.slots.find(slot=>slot.ordinal===ordinal)!.target;
      const catalogs=new Map(receipt.source.slots.map(slot=>[slot.ordinal,referencePickCandidates({compiled:candidateCompiled,evaluation:ev,target:slot.target,stagedAuthoredMembers:true,excludeCyclicSourceReferences:true})]));
      const proposals=measurementDraftReplacementProposals(candidateCompiled,receipt,target,prepared,ev,catalogs);
      const picked=[...proposals.values()].find(value=>value.replacement===picks[ordinal]);
      if(!picked)throw Error("missing generated "+picks[ordinal]+" from "+[...proposals.values()].map(p=>p.replacement));
      source=source.slice(0,target.range.from)+picked.replacement+source.slice(target.range.to);
      if(picked.completion){
        const after=await fixture(source,ids,cache);const actual=measurementExecutionReceiptFor(after.compiled,after.ownerIndex,after.prepared,after.evaluation);
        expect(actual?.occurrences).toHaveLength(2);expect(actual&&measurementReplacementMatches(receipt,picked.completion,actual)).toBe(true);
        expect(actual&&measurementDraftCompletionRetentionMatches(receipt,ev,after.compiled,actual,after.prepared,after.evaluation,isDeepStrictEqual)).toBe(true);
      }
    }finally{rust.dispose();}
  }
});

it("closed measurement preserves existing canonical valid scalar and candidate feasibility",async()=>{
 const source=moduleSource("direct","joined").replace("line Rail=join(paths:[AB,BC],closed:false)",
 "line CA=segment(start:C,end:A)\nline Rail=join(paths:[AB,BC,CA],closed:true)")
 .replace("point1:Parts::Rail#start,point2:Parts::Rail#end","point1:A,point2:B");
 const before=await fixture(source);
 const receipt=measurementExecutionReceiptFor(before.compiled,before.ownerIndex,before.prepared,before.evaluation);
 expect(receipt?.occurrences.map(o=>o.expectedValue)).toEqual([10,35]);
 if(!receipt)throw Error("closed canonical measurement not admitted");
 const target=receipt.source.slots.find(slot=>slot.ordinal===2)!.target;
 const candidates=referencePickCandidates({compiled:before.compiled,evaluation:before.evaluation,target,stagedAuthoredMembers:true,excludeCyclicSourceReferences:true});
 const proposals=measurementReplacementProposals(before.compiled,receipt,target,before.prepared,before.evaluation,candidates);
 const picked=[...proposals.values()].find(p=>p.replacement==="C");
 expect(picked?.occurrences[0]?.expectedValue).toBeCloseTo(Math.hypot(10,5),10);
 expect([...proposals.values()].some(p=>p.replacement==="Outside")).toBe(false);
 if(!picked)throw Error("closed valid C missing");
 const after=await fixture(source.slice(0,target.range.from)+picked.replacement+source.slice(target.range.to),before.compiled.statementMap?.statementIdByStatementIndex,before.cache);
 const actual=measurementExecutionReceiptFor(after.compiled,after.ownerIndex,after.prepared,after.evaluation);
 expect(actual&&measurementReplacementMatches(receipt,picked,actual)).toBe(true);
});

it("closed whole measurement draft uses the same canonical station membership",async()=>{
  let source=moduleSource("direct","joined").replace("line Rail=join(paths:[AB,BC],closed:false)",
    "line CA=segment(start:C,end:A)\nline Rail=join(paths:[AB,BC,CA],closed:true)")
    .replace("path:Parts::Rail,point1:Parts::Rail#start,point2:Parts::Rail#end","path:<?>,point1:<?>,point2:<?>");
  const picks=["Parts::Rail","A","C"];let ids:ReadonlyMap<number,string>|undefined,cache:SavedDocumentArtifactCache|undefined;
  for(const ordinal of [2,0,1]){
    const current=await compileFixture(source,ids,cache),{compiled}=current;cache=current.cache;ids=compiled.statementMap?.statementIdByStatementIndex;
    const draft=compiled.unassignedReferenceDraft?.compiled;if(!draft||!isLastGoodDslDocument(draft))throw Error("missing draft: "+JSON.stringify(compiled.diagnostics));
    const prepared=prepareRustEvaluation(draft.document.elements,buildEvaluationOptions({compiledDocument:draft,evaluationLimitIndex:undefined}));
    const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
    try{
      const ev=evaluationPayloadToResult(await rust.evaluateInput(prepared.input));
      const receipt=measurementDraftTupleReceiptFor(compiled,prepared,ev),candidateCompiled=measurementDraftCandidateCompiled(compiled);
      if(!receipt||!candidateCompiled)throw Error("missing closed draft receipt");
      const target=receipt.source.slots.find(slot=>slot.ordinal===ordinal)!.target;
      const catalogs=new Map(receipt.source.slots.map(slot=>[slot.ordinal,referencePickCandidates({compiled:candidateCompiled,evaluation:ev,target:slot.target,stagedAuthoredMembers:true,excludeCyclicSourceReferences:true})]));
      const proposals=measurementDraftReplacementProposals(candidateCompiled,receipt,target,prepared,ev,catalogs);
      const selected=[...proposals.values()].find(value=>value.replacement===picks[ordinal]);
      expect(selected?.candidateIds.size).toBe(2);expect([...proposals.values()].some(value=>value.replacement==="Outside")).toBe(false);
      if(!selected)throw Error("missing closed tuple");
      source=source.slice(0,target.range.from)+selected.replacement+source.slice(target.range.to);
      if(selected.completion){
        const after=await fixture(source,ids,cache);
        const actual=measurementExecutionReceiptFor(after.compiled,after.ownerIndex,after.prepared,after.evaluation);
        expect(actual?.occurrences[0]?.expectedValue).toBeCloseTo(Math.hypot(10,5),10);
        expect(actual&&measurementReplacementMatches(receipt,selected.completion,actual)).toBe(true);
      }
    }finally{rust.dispose();}
  }
});


it.each(["visible","hidden","disabled","conditional-selected","conditional-inactive","dynamic-hidden","dynamic-disabled"] as const)("completes a real shared dependent scalar and drawable with %s activity",async activity=>{
  const hidden=activity.endsWith("hidden");
  const inactive=activity.endsWith("disabled")||activity==="conditional-inactive";
  const point=`point First${hidden?" in HiddenLayer":""}=coordinate(x:Next,y:1)`;
  const gate=activity==="dynamic-disabled"?"Next<0":inactive?"false":activity==="conditional-selected"?"true":null;
  const source=moduleSource("direct","joined").replace("point2:Parts::Rail#end","point2:<?>")
    .replace("point First=coordinate(x:One.Measure,y:1)",`const Next:number=One.Measure*2\n${hidden?"layer HiddenLayer\n":""}${gate?`if (${gate}) {\n${point}\n}`:point}`);
  const {compiled,cache}=await compileFixture(source);
  const draft=compiled.unassignedReferenceDraft?.compiled;
  // A dependent dynamic control changes the occurrence schedule. The existing
  // measurement draft contract deliberately refuses this until there is an
  // exact control-schedule proof; a completed authored condition still works.
  if(activity==="dynamic-disabled"){
    expect(draft).toBeUndefined();
    expect(compiled.document).toBeNull();
    const complete=await fixture(source.replace("point2:<?>","point2:Parts::Rail#end"),compiled.statementMap?.statementIdByStatementIndex,cache);
    const element=complete.compiled.document.elements.find(element=>element.name==="First")!;
    expect(complete.evaluation.conditionInactiveElementIds?.has(element.id)).toBe(true);
    expect(complete.evaluation.computedGeometry.has(element.id)).toBe(false);
    return;
  }
  if(!draft||!isLastGoodDslDocument(draft))throw Error("missing draft: "+JSON.stringify(compiled.diagnostics));
  const prepared=prepareRustEvaluation(draft.document.elements,buildEvaluationOptions({compiledDocument:draft,evaluationLimitIndex:undefined}));
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const evaluation=evaluationPayloadToResult(await rust.evaluateInput(prepared.input));
    const receipt=measurementDraftTupleReceiptFor(compiled,prepared,evaluation);
    if(!receipt)throw Error("missing draft receipt");
    const final=await fixture(source.replace("point2:<?>","point2:Parts::Rail#end"),compiled.statementMap?.statementIdByStatementIndex,cache);
    const actual=measurementExecutionReceiptFor(final.compiled,final.ownerIndex,final.prepared,final.evaluation);
    const element=final.compiled.document.elements.find(element=>element.name==="First")!;
    expect(final.evaluation.computedGeometry.has(element.id)).toBe(!inactive);
    expect(final.evaluation.conditionInactiveElementIds?.has(element.id)).toBe(inactive);
    expect(final.evaluation.effectiveVisibleElementIds?.has(element.id)).toBe(true);
    expect(actual&&measurementDraftCompletionRetentionMatches(receipt,evaluation,final.compiled,actual,final.prepared,final.evaluation,isDeepStrictEqual)).toBe(true);
    const reader=final.prepared.input.bindingVersions?.versions.find(version=>version.versionId===final.compiled.statementMap?.statementIdByStatementIndex?.get(final.compiled.statements.findIndex(statement=>statement.kind==="typedDeclaration"&&statement.name==="Next")));
    if(!reader||typeof reader.bindingId!=="string")throw Error("missing dependent scalar owner");
    const omitted=new Map(final.evaluation.computedScalarBindings);expect(omitted.delete(reader.bindingId)).toBe(true);
    const invalid=new Map(final.evaluation.computedScalarBindings);
    invalid.set(reader.bindingId,{status:"error",type:{kind:"number"},issueCode:"forged"});
    const nonfinite=new Map(final.evaluation.computedScalarBindings);
    nonfinite.set(reader.bindingId,{status:"ok",type:{kind:"number"},value:{kind:"number",value:NaN}});
    for(const result of [omitted,invalid,nonfinite])expect(actual&&measurementDraftCompletionRetentionMatches(receipt,evaluation,final.compiled,actual,final.prepared,{...final.evaluation,computedScalarBindings:result},isDeepStrictEqual)).toBe(false);
  }finally{rust.dispose();}
});


it("requires each released same-authored drawable occurrence and its construction capture",async()=>{
  const source=moduleSource("alias","joined").replace("point2:Parts::Rail#end","point2:<?>")
    .replace("export { Measure }","point Reader=coordinate(x:Measure,y:0)\nline Reading=segment(start:A,end:Reader)\nexport { Measure }");
  const {compiled,cache}=await compileFixture(source);
  const draft=compiled.unassignedReferenceDraft?.compiled;
  if(!draft||!isLastGoodDslDocument(draft))throw Error("missing draft: "+JSON.stringify(compiled.diagnostics));
  const prepared=prepareRustEvaluation(draft.document.elements,buildEvaluationOptions({compiledDocument:draft,evaluationLimitIndex:undefined}));
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const evaluation=evaluationPayloadToResult(await rust.evaluateInput(prepared.input));
    const receipt=measurementDraftTupleReceiptFor(compiled,prepared,evaluation);
    if(!receipt)throw Error("missing draft receipt");
    const final=await fixture(source.replace("point2:<?>","point2:Parts::Rail#end"),compiled.statementMap?.statementIdByStatementIndex,cache);
    const actual=measurementExecutionReceiptFor(final.compiled,final.ownerIndex,final.prepared,final.evaluation);
    const retained=(result:typeof final.evaluation)=>actual&&measurementDraftCompletionRetentionMatches(receipt,evaluation,final.compiled,actual,final.prepared,result,isDeepStrictEqual);
    expect(retained(final.evaluation)).toBe(true);
    const lines=[...final.evaluation.computedGeometry].filter(([id,geometry])=>!evaluation.computedGeometry.has(id)&&geometry.name.endsWith("Reading"));
    expect(lines).toHaveLength(2);
    const [first,second]=lines;
    for(const [id,value] of lines){
      const missing=new Map(final.evaluation.computedGeometry);missing.delete(id);
      expect(retained({...final.evaluation,computedGeometry:missing})).toBe(false);
      const forged=new Map(final.evaluation.preMutationGeometry);forged.set(id,{...(id===first![0]?second![1]:first![1]),elementId:id,name:value.name});
      expect(retained({...final.evaluation,preMutationGeometry:forged})).toBe(false);
    }
  }finally{rust.dispose();}
});

const staticDocumentMeasurement=(owner:"file"|"example",builtin:"angle"|"distance"|"pathDistance",depth:number,saved:boolean)=>{
  const body=[...Array.from({length:depth},(_,i)=>`namespace G${i} {`),
    "point A=coordinate(x:0,y:0)","point B=coordinate(x:12,y:0)","point C=coordinate(x:12,y:5)",
    "line AB=segment(start:A,end:B)","line BC=segment(start:B,end:C)","line Rail=join(paths:[AB,BC],closed:false)",
    `const Measure:number=${builtin==="pathDistance"?"pathDistance(path:<?>,point1:<?>,point2:<?>)":builtin+"(<?>,<?>)"}`,
    "const Twice:number=Measure*2","point Reader=coordinate(x:Twice,y:1)","point Independent=coordinate(x:99,y:99)",
    ...Array.from({length:depth},()=>"}")];
  return ["nui 1",...(saved?['import "./lib.nui" as lib']:[]),...(owner==="example"?["example {"]:[]),...body,
    ...(saved?["instance Saved=lib::Mark()"]:[]),...(owner==="example"?["}"]:[])].join("\n");
};

it.each(["file","example"].flatMap(owner=>["angle","distance","pathDistance"].flatMap(builtin=>[0,1,2].flatMap(depth=>[true,false].map(saved=>({owner,builtin,depth,saved}))))))(
  "static $owner whole $builtin Group depth $depth saved=$saved shares draft receipt", async({owner,builtin,depth,saved})=>{
    let source=staticDocumentMeasurement(owner as "file"|"example",builtin as "angle"|"distance"|"pathDistance",depth,saved);
    const picks=builtin==="pathDistance"?["Rail","Rail#start","B"]:["A","C"];
    let ids:ReadonlyMap<number,string>|undefined,cache:SavedDocumentArtifactCache|undefined;
    const order=builtin==="pathDistance"?[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]][depth*2+(saved?0:1)]!:(saved?[0,1]:[1,0]);
    for(const ordinal of order){
      const current=await compileFixture(source,ids,cache);cache=current.cache;const {compiled}=current;ids=compiled.statementMap?.statementIdByStatementIndex;
      expect(compiled.document).toBeNull();const projected=compiled.unassignedReferenceDraft?.compiled;
      if(!projected||!isLastGoodDslDocument(projected))throw Error("missing common document measurement projection");
      const prepared=prepareRustEvaluation(projected.document.elements,buildEvaluationOptions({compiledDocument:projected,evaluationLimitIndex:undefined}));
      const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
      try{
        const evaluation=evaluationPayloadToResult(await rust.evaluateInput(prepared.input));
        const receipt=measurementDraftTupleReceiptFor(compiled,prepared,evaluation);
        const candidate=measurementDraftCandidateCompiled(compiled);
        if(!receipt||!candidate)throw Error("missing shared draft receipt");
        expect(receipt.occurrences).toHaveLength(1);expect(receipt.occurrences[0]?.runtimeInstancePath).toEqual([]);
        const target=receipt.source.slots.find(slot=>slot.ordinal===ordinal)!.target;
        const catalogs=new Map(receipt.source.slots.map(slot=>[slot.ordinal,referencePickCandidates({compiled:candidate,evaluation,target:slot.target,
          stagedAuthoredMembers:true,excludeCyclicSourceReferences:true})]));
        const proposals=measurementDraftReplacementProposals(candidate,receipt,target,prepared,evaluation,catalogs);
        const selected=[...proposals.values()].find(row=>row.replacement===picks[ordinal]);
        if(!selected)throw Error(`missing candidate ${picks[ordinal]}`);
        source=source.slice(0,target.range.from)+selected.replacement+source.slice(target.range.to);
        if(selected.completion){
          const after=await fixture(source,ids,cache);
          const actual=measurementExecutionReceiptFor(after.compiled,after.ownerIndex,after.prepared,after.evaluation);
          expect(actual?.occurrences[0]?.expectedValue).toBeCloseTo(builtin==="pathDistance"?12:builtin==="angle"?Math.atan2(5,12)*180/Math.PI:13,10);
          if(!actual)throw Error("missing exact native declaration receipt");
          const binding=actual.occurrences[0]!.bindingId;
          const forged=new Map(after.evaluation.computedScalarBindings),value=forged.get(binding);
          if(value?.status!=="ok"||value.value.kind!=="number")throw Error("missing native scalar publication");
          forged.set(binding,{...value,value:{kind:"number",value:value.value.value+1}});
          expect(measurementExecutionReceiptFor(after.compiled,after.ownerIndex,after.prepared,{...after.evaluation,computedScalarBindings:forged})).toBeNull();
          expect(actual&&measurementReplacementMatches(receipt,selected.completion,actual)).toBe(true);
          expect(actual&&measurementDraftCompletionRetentionMatches(receipt,evaluation,after.compiled,actual,after.prepared,after.evaluation,isDeepStrictEqual)).toBe(true);
          const reader=[...after.evaluation.computedGeometry.values()].find(value=>value.name==="Reader");
          expect(reader?.kind).toBe("point");if(reader?.kind==="point")expect(reader.x).toBeCloseTo(actual!.occurrences[0]!.expectedValue*2,10);
          const lost=new Map(after.evaluation.computedGeometry);if(!reader)throw Error("missing reader");lost.delete(reader.elementId);
          expect(actual&&measurementDraftCompletionRetentionMatches(receipt,evaluation,after.compiled,actual,after.prepared,{...after.evaluation,computedGeometry:lost},isDeepStrictEqual)).toBe(false);
        }else{
          const next=await compileFixture(source,ids,cache);const execution=next.compiled.unassignedReferenceDraft?.compiled;
          if(!execution||!isLastGoodDslDocument(execution))throw Error("missing next partial execution");
          const nextPrepared=prepareRustEvaluation(execution.document.elements,buildEvaluationOptions({compiledDocument:execution,evaluationLimitIndex:undefined}));
          const after=evaluationPayloadToResult(await rust.evaluateInput(nextPrepared.input));
          const actual=measurementDraftTupleReceiptFor(next.compiled,nextPrepared,after);
          expect(actual&&measurementDraftTransitionMatches(receipt,selected,actual,evaluation,after,isDeepStrictEqual)).toBe(true);
        }
      }finally{rust.dispose();}
    }
  });


it.each(["file","example"] as const)("document whole-hole %s stays separate from formal output",async owner=>{
  const source=staticDocumentMeasurement(owner,"pathDistance",1,true);
  const {compiled}=await compileFixture(source);
  expect(compiled.document).toBeNull();expect(compiled.unassignedReferenceDraft?.measurementSource).toBeDefined();
  const root=compiled.moduleRuntimeContext!.graph.rootSource;
  const graph=await buildMultiDocumentImportGraph({root,rootPurpose:"formal-output",stagedAuthoredEndpoint:true,
    rootStatementIdByStatementIndex:compiled.statementMap?.statementIdByStatementIndex,
    declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>{
      const saved=[...compiled.moduleRuntimeContext!.graph.nodes.values()].find(node=>node.artifact.source.kind==="dependency-saved")?.artifact.source;
      return saved?.kind==="dependency-saved"?{status:"loaded",snapshot:saved}:{status:"failed",reason:"stale"};
    }}});
  const formal=compileDslDocument(source,{sourcePurpose:"formal-output",preparsed:graph.nodes.get(graph.rootDocumentId)!.artifact.parsed,
    assignedStatementIds:graph.nodes.get(graph.rootDocumentId)!.artifact.statementIdByStatementIndex,sourceRevision:root.sourceRevision,
    moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
  expect(formal.unassignedReferenceDraft).toBeUndefined();
  if(owner==="file")expect(formal.document).toBeNull();
  else{
    expect(formal.document?.elements).toEqual([]);
    expect(formal.scalarProgram?.statements??[]).toEqual([]);
  }
});


it.each(["file","example"] as const)("rekeys only proved retained anonymous stage publications in %s",async owner=>{
  const raw=staticDocumentMeasurement(owner,"pathDistance",1,true)
    .replace("line Rail=join(paths:[AB,BC],closed:false)","line Rail=join(paths:[AB,BC],closed:false)\nreverse Rail()")
    .replace("pathDistance(path:<?>,point1:<?>,point2:<?>)","pathDistance(path:Rail,point1:Rail#start,point2:<?>)\nreverse Rail()");
  const {compiled,cache}=await compileFixture(raw);
  const execution=compiled.unassignedReferenceDraft?.compiled;
  if(!execution||!isLastGoodDslDocument(execution))throw Error("missing private stage execution");
  const prepared=prepareRustEvaluation(execution.document.elements,buildEvaluationOptions({compiledDocument:execution,evaluationLimitIndex:undefined}));
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const evaluation=evaluationPayloadToResult(await rust.evaluateInput(prepared.input));
    const receipt=measurementDraftTupleReceiptFor(compiled,prepared,evaluation);
    const candidate=measurementDraftCandidateCompiled(compiled);
    if(!receipt||!candidate)throw Error("missing exact draft stage receipt");
    const slot=receipt.source.slots.find(slot=>slot.state==="hole")!;
    const catalogs=new Map(receipt.source.slots.map(s=>[s.ordinal,referencePickCandidates({compiled:candidate,evaluation,target:s.target,stagedAuthoredMembers:true,excludeCyclicSourceReferences:true})]));
    const proposal=[...measurementDraftReplacementProposals(candidate,receipt,slot.target,prepared,evaluation,catalogs).values()].find(p=>p.replacement==="Rail#end")?.completion;
    if(!proposal)throw Error("no exact endpoint proposal");
    const after=await fixture(raw.replace("point2:<?>","point2:Rail#end"),compiled.statementMap?.statementIdByStatementIndex,cache);
    const actual=measurementExecutionReceiptFor(after.compiled,after.ownerIndex,after.prepared,after.evaluation);
    if(!actual)throw Error("missing native final stage scalar");
    expect(actual.occurrences[0]?.expectedValue).toBe(17);
    expect(measurementReplacementMatches(receipt,proposal,actual)).toBe(true);
    const retained=(result:typeof after.evaluation)=>measurementDraftCompletionRetentionMatches(receipt,evaluation,after.compiled,actual,after.prepared,result,isDeepStrictEqual);
    expect(retained(after.evaluation)).toBe(true);
    const shifted=[...after.evaluation.transformationStageGeometry??[]].find(([key])=>!evaluation.transformationStageGeometry?.has(key));
    if(!shifted)throw Error("expected actual physical checkpoint renumbering");
    const missing=new Map(after.evaluation.transformationStageGeometry);missing.delete(shifted[0]);
    expect(retained({...after.evaluation,transformationStageGeometry:missing})).toBe(false);
    const forged=new Map(after.evaluation.transformationStageGeometry);forged.set(shifted[0],{...shifted[1],elementId:"unproved-owner"});
    expect(retained({...after.evaluation,transformationStageGeometry:forged})).toBe(false);
    const extra=new Map(after.evaluation.transformationStageGeometry);extra.set(shifted[0]+".unknown",shifted[1]);
    expect(retained({...after.evaluation,transformationStageGeometry:extra})).toBe(false);
  }finally{rust.dispose();}
});

it.each(["file","example","module"] as const)("rejects actual declared scalar type forgery in %s occupied replacement",async owner=>{
  const source=owner==="module"?moduleSource("direct","joined"):
    staticDocumentMeasurement(owner,"angle",0,owner==="example").replace("angle(<?>,<?>)","angle(A,C)");
  const before=await fixture(source);
  if(owner==="file")expect(before.prepared.input.bindingVersions).toBeUndefined();
  else expect(before.prepared.input.bindingVersions).toBeDefined();
  const prior=measurementExecutionReceiptFor(before.compiled,before.ownerIndex,before.prepared,before.evaluation);
  if(!prior)throw Error("missing prior exact receipt");
  const target=prior.source.slots[owner==="module"?2:0]!.target;
  const candidates=referencePickCandidates({compiled:before.compiled,evaluation:before.evaluation,target,stagedAuthoredMembers:true,excludeCyclicSourceReferences:true});
  const proposal=[...measurementReplacementProposals(before.compiled,prior,target,before.prepared,before.evaluation,candidates).values()].find(row=>row.replacement==="B");
  if(!proposal)throw Error("missing B proposal");
  const after=await fixture(source.slice(0,target.range.from)+proposal.replacement+source.slice(target.range.to),before.compiled.statementMap?.statementIdByStatementIndex,before.cache);
  const genuine=measurementExecutionReceiptFor(after.compiled,after.ownerIndex,after.prepared,after.evaluation);
  if(!genuine)throw Error("missing genuine receipt");
  expect(measurementReplacementMatches(prior,proposal,genuine)).toBe(true);
  for(const occurrence of genuine.occurrences){
    const value=after.evaluation.computedScalarBindings?.get(occurrence.bindingId);
    if(value?.status!=="ok"||value.value.kind!=="number")throw Error("missing native numeric publication");
    for(const type of [{kind:"optional",valueType:{kind:"number"}},{kind:"boolean"}] as const){
      const changed=new Map(after.evaluation.computedScalarBindings);
      changed.set(occurrence.bindingId,{...value,type});
      expect(measurementExecutionReceiptFor(after.compiled,after.ownerIndex,after.prepared,{...after.evaluation,computedScalarBindings:changed})).toBeNull();
    }
  }
  if(owner!=="module"){
    const dependent=[...after.evaluation.computedScalarBindings??[]].find(([id,row])=>
      id!==genuine.occurrences[0]!.bindingId&&row.status==="ok"&&row.value.kind==="number"&&row.value.value===180);
    if(!dependent||dependent[1].status!=="ok")throw Error("missing actual dependent scalar");
    const altered=new Map(after.evaluation.computedScalarBindings);
    altered.set(dependent[0],{...dependent[1],type:{kind:"optional",valueType:{kind:"number"}}});
    const corrupted={...after.evaluation,computedScalarBindings:altered};
    expect(measurementExecutionReceiptFor(after.compiled,after.ownerIndex,after.prepared,corrupted)).not.toBeNull();
    expect(measurementRetainedEvaluationMatches(before.compiled,prior,before.prepared,before.evaluation,
      after.compiled,genuine,after.prepared,after.evaluation,isDeepStrictEqual)).toBe(true);
    expect(measurementRetainedEvaluationMatches(before.compiled,prior,before.prepared,before.evaluation,
      after.compiled,genuine,after.prepared,corrupted,isDeepStrictEqual)).toBe(false);
  }

});

const expressionParameterFixture=(owner:"file"|"example"|"module",field:"startAngle"|"endAngle"|"x"|"y",builtin:"angle"|"distance"|"pathDistance")=>{
  const origin=owner==="module"?"X":"0",width=owner==="module"?"Width":"12";
  const call=builtin==="pathDistance"?"pathDistance(path:Rail,point1:Rail#start,point2:Rail#end)":`${builtin}(A,C)`;
  const value=call+"+3";
  const body=[`point A=coordinate(x:${origin},y:0)`,`point B=coordinate(x:${origin}+${width},y:0)`,
    `point C=coordinate(x:${origin}+${width},y:5)`,"line AB=segment(start:A,end:B)","line BC=segment(start:B,end:C)",
    "line Rail=join(paths:[AB,BC],closed:false)",
    ...(field==="x"||field==="y"?[`point Target=coordinate(x:${field==="x"?value:"2"},y:${field==="y"?value:"2"})`]:
      [`curve Target=bezier(start:A,end:B,startAngle:${field==="startAngle"?value:"0"},endAngle:${field==="endAngle"?value:"0"},startLength:2,endLength:3)`])];
  return ["nui 1",...(owner==="module"?['import "./lib.nui" as lib',"module Shape(X:number,Width:number) {","namespace G {"]:
    owner==="example"?["example {","namespace G {"]:[]),...body,
    ...(owner==="module"?["}","}","example {","instance One=Shape(X:0,Width:12)","instance Two=Shape(X:30,Width:35)","instance Saved=lib::Mark()","}"]:
      owner==="example"?["}","}"]:[])].join("\n");
};

it.each((["file","example","module"] as const).flatMap(owner=> (["startAngle","endAngle","x","y"] as const).flatMap((field,i)=>
  (field==="startAngle"||field==="endAngle"?[false,true]:[false]).map(drawlessAnchor=>
    ({owner,field,drawlessAnchor,builtin:(["angle","angle","distance","pathDistance"] as const)[i]!})))))(
  "checks typed field publication and complete numeric expression $owner $field $builtin drawlessAnchor=$drawlessAnchor",async({owner,field,builtin,drawlessAnchor})=>{
    const ordinary=expressionParameterFixture(owner,field,builtin);
    const raw=drawlessAnchor?ordinary.replace("curve Target=bezier(start:A,","const Anchor:point=from(source:A)\ncurve Target=bezier(start:Anchor,"):ordinary;
    const {compiled}=await compileFixture(raw);
    if(!isLastGoodDslDocument(compiled))throw Error(JSON.stringify(compiled.diagnostics));
    const index=compiled.statements.findIndex(statement=>statement.kind==="element"&&statement.name==="Target");
    const sources=measurementSourceOwnersFor(compiled,index);
    expect(sources).toHaveLength(1);
    const source=sources[0]!;
    const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
    const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
    try{
      const native=evaluationPayloadToResult(await rust.evaluateInput(prepared.input));
      expect(native.errors).toEqual([]);
      const receipt=measurementParameterExecutionReceiptFor(compiled,source,prepared,native);
      if(!receipt)throw Error("missing parameter runtime receipt");
      expect(receipt.occurrences).toHaveLength(owner==="module"?2:1);
      // The same anchor converter and Bézier kernel are used by the normal
      // TS evaluator, not a bespoke Pick-only geometry path.
      const reference=drawlessAnchor?evaluateElements(compiled.document.elements,buildEvaluationOptions({
        compiledDocument:compiled,evaluationLimitIndex:undefined})):undefined;
      if(reference)expect(reference.errors).toEqual([]);
      for(const [i,row] of receipt.occurrences.entries()){
        const width=i===0?12:35;
        const expected=builtin==="angle"?Math.atan2(5,width)*180/Math.PI:builtin==="distance"?Math.hypot(width,5):width+5;
        expect(row.expectedValue).toBeCloseTo(expected,10);expect(row.expressionValue).toBeCloseTo(expected+3,10);
        const capture=native.preMutationGeometry?.get(row.elementId),final=native.computedGeometry.get(row.elementId);
        if(!capture||!final)throw Error("missing actual native capture and final");
        for(const key of ["preMutationGeometry","computedGeometry"] as const){
          const publications=new Map(native[key]);publications.set(row.elementId,{...publications.get(row.elementId)!,[row.parameterKey]:row.expressionValue+1});
          expect(measurementParameterExecutionReceiptFor(compiled,source,prepared,{...native,[key]:publications})).toBeNull();
        }
        if(drawlessAnchor){
          if(capture.kind!=="bezierCurve"||final.kind!=="bezierCurve")throw Error("missing actual drawless-anchor curve");
          const referenceCurve=reference?.computedGeometry.get(row.elementId);
          if(referenceCurve?.kind!=="bezierCurve")throw Error("missing ordinary TS receiver");
          expect(referenceCurve.segments.map(segment=>[segment.start,segment.end])).toEqual(final.segments.map(segment=>[segment.start,segment.end]));
          for(const [index,segment] of referenceCurve.segments.entries()){
            expect(segment.control1.x).toBeCloseTo(final.segments[index]!.control1.x,10);
            expect(segment.control1.y).toBeCloseTo(final.segments[index]!.control1.y,10);
            expect(segment.control2.x).toBeCloseTo(final.segments[index]!.control2.x,10);
            expect(segment.control2.y).toBeCloseTo(final.segments[index]!.control2.y,10);
          }
          const target=prepared.input.geometryInputTargets?.find(entry=>entry.elementId===row.elementId)?.parameters.find(item=>item.parameterKey==="startPoint")?.target;
          if(owner==="module")expect(target).toBeUndefined();
          else {
            expect(target).toMatchObject({kind:"geometryValue",geometryType:"point"});
            expect(capture.startPointId).toBeNull();expect(capture.segments[0]!.start.elementId).toBe(row.elementId+":start");
          }
          // Native capture and final cannot jointly manufacture a distinct
          // static anchor, even with the selected handle angle unchanged.
          const forge=(curve:typeof capture)=>({...curve,segments:curve.segments.map((segment,i)=>i===0?
            {...segment,start:{...segment.start,x:segment.start.x+1}}:segment)});
          const captures=new Map(native.preMutationGeometry);captures.set(row.elementId,forge(capture));
          const finals=new Map(native.computedGeometry);finals.set(row.elementId,forge(final));
          expect(measurementParameterExecutionReceiptFor(compiled,source,prepared,{...native,preMutationGeometry:captures,computedGeometry:finals})).toBeNull();
          if(target&&"kind" in target&&target.kind==="geometryValue"){
            const badTargets=prepared.input.geometryInputTargets?.map(input=>input.elementId===row.elementId?
              {...input,parameters:input.parameters.map(parameter=>parameter.parameterKey==="startPoint"?
                {...parameter,target:{...target,occurrence:{...target.occurrence,sourceStatementId:"wrong-owner"}}}:parameter)}:input);
            expect(measurementParameterExecutionReceiptFor(compiled,source,{...prepared,input:{...prepared.input,geometryInputTargets:badTargets}},native)).toBeNull();
          }
        }
      }
      const entries=prepared.input.scalarExpressionPayload!.numericBindings;
      const bad={...prepared,input:{...prepared.input,scalarExpressionPayload:{...prepared.input.scalarExpressionPayload!,
        numericBindings:entries.filter(row=>row.elementId!==receipt.occurrences[0]!.elementId||row.parameterKey!==receipt.occurrences[0]!.parameterKey)}}};
      expect(measurementParameterExecutionReceiptFor(compiled,source,bad,native)).toBeNull();
    }finally{rust.dispose();}
  });


it("refuses an actual transformed receiver without a transformation publication proof",async()=>{
  const raw=expressionParameterFixture("file","startAngle","angle")+"\nmove Target(from:A,to:B)";
  const {compiled}=await compileFixture(raw);
  if(!isLastGoodDslDocument(compiled))throw Error(JSON.stringify(compiled.diagnostics));
  const index=compiled.statements.findIndex(statement=>statement.kind==="element"&&statement.name==="Target");
  const source=measurementSourceOwnersFor(compiled,index)[0]!;
  const target=compiled.sourceElementsByStatementIndex.get(index)!;
  expect(compiled.typedDependencyGraph?.transformationPlans.some(plan=>plan.ownerIds.includes(target.id))).toBe(true);
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const native=evaluationPayloadToResult(await rust.evaluateInput(prepared.input));
    expect(native.errors).toEqual([]);
    const original=native.preMutationGeometry?.get(target.id),final=native.computedGeometry.get(target.id);
    expect(original?.kind).toBe("bezierCurve");expect(final?.kind).toBe("bezierCurve");
    if(original?.kind!=="bezierCurve"||final?.kind!=="bezierCurve")throw Error("missing actual transformed curve");
    expect(original.startHandleAngleDeg).toBeCloseTo(Math.atan2(5,12)*180/Math.PI+3,10);
    expect(original.segments[0]!.start.x).toBe(0);
    expect(final.segments[0]!.start.x).toBe(12);
    expect(measurementParameterExecutionReceiptFor(compiled,source,prepared,native)).toBeNull();
    const capture=native.preMutationGeometry!.get(target.id)!;
    const forged=new Map(native.computedGeometry);forged.set(target.id,capture);
    expect(measurementParameterExecutionReceiptFor(compiled,source,prepared,{...native,computedGeometry:forged})).toBeNull();
  }finally{rust.dispose();}
});
