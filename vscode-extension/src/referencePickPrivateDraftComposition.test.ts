import {compileDslDocument,createModuleRuntimeContext} from "@nuinuicad/nui-language";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost} from "@nuinuicad/nui-language/workspace";
import {buildTemporaryExtractReferencePickGraph} from "./referencePickTerminalGraph";
import {createRustStdioParityClient} from "../../test/evaluationParitySupport";
import {buildEvaluationOptions} from "../../src/geometry/productionEvaluationContext";
import {prepareRustEvaluation} from "../../src/geometry/rustEvaluationRunner";
import {evaluationPayloadToResult} from "../../src/geometry/evaluationPayload";
import {referencePickCandidates,referencePickSourceIdentityAtTarget} from "../../src/model/referencePickCandidates";
import {temporaryExtractCandidateAuthority,proveTemporarilyCompletedExtract,proveTemporaryExtractResidualCompletion} from "../../src/vscode/referencePickExtractProjectionProof";
import {projectVscodeMultiDocumentCanvasRuntime} from "../../src/vscode/multiDocumentRuntimeTransport";
import {it,inject,expect} from "vitest";

const rootId=documentIdFromHost("file:///pattern.nui");
const lib="nui 1\nexport module Mark() {\npoint Fixed=coordinate(x:31,y:41)\n}";
const modes=["root","example","module","saved","multi","nested","namespace"] as const;
const residuals=["point Unrelated=offset(from:<?>,dx:1,dy:1)","point Unrelated=offset(from:,dx:1,dy:1)",
  "point Unrelated=coordinate(x:,y:0)","extract Unrelated(source:Base,parts:[whole:start..<?>])"];
const fixture=(mode:typeof modes[number],hole:string,after:boolean)=>{
  const module=!(mode==="root"||mode==="example"),saved=mode==="saved";
  return ["nui 1",...(saved?['import "./lib.nui" as lib']:[]),...(module?["module Shape(dx:number) {"]:mode==="example"?["example {"]:[]),
    ...(mode==="namespace"?["namespace Outer {","namespace Inner {"]:[]),
    "line Base=segment(start:(0,0),end:(200,0))","point Cut40=coordinate(x:40,y:0)","point Cut100=coordinate(x:100,y:0)",
    ...(!after?[hole]:[]),"extract E(source:Base,parts:[lower:start..Cut40,upper:Cut40..,])",
    "move E.upper(from:(0,0),to:(0,10))","path Dependent=from(source:E.upper)",...(after?[hole]:[]),
    ...(mode==="namespace"?["}","}"]:[]),...(module?["}",...(mode==="nested"?["module Outer(){","instance Child=Shape(dx:0)","}"]:[]),
    "example {",mode==="nested"?"instance One=Outer()":"instance One=Shape(dx:0)",...(mode==="multi"?["instance Two=Shape(dx:300)"]:[]),
    ...(saved?["instance Other=lib::Mark()"]:[]),"}"]:mode==="example"?["}"]:[])].join("\n");
};
const compile=async(text:string,revision=21,ids?:ReadonlyMap<number,string>)=>{
  const graph=await buildMultiDocumentImportGraph({root:{kind:"root-current",documentId:rootId,sourceRevision:revision,normalizedSource:text},
    declarationContributors:[moduleDeclarationContributor],stagedAuthoredEndpoint:true,rootStatementIdByStatementIndex:ids,
    loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///lib.nui"),
      savedSourceFingerprint:savedSourceFingerprintFromHost("saved-lib-1"),normalizedSource:lib}})}});
  const artifact=graph.nodes.get(rootId)!.artifact;
  const compiled=compileDslDocument(text,{preparsed:artifact.parsed,sourceRevision:revision,assignedStatementIds:artifact.statementIdByStatementIndex,
    stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
  return {graph,compiled};
};
it("#3247 retains a complete canonical residual roster through the private authored/execution boundary",async()=>{
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  let accepted=0;
  try{
    for(const mode of modes)for(const after of [false,true])for(const [ordinal,hole] of residuals.entries()){
      const label=JSON.stringify({mode,after,ordinal}),source=fixture(mode,hole,after),offset=source.indexOf("Cut40..,")+"Cut40..".length;
      const {graph}=await compile(source);
      const recovery=await buildTemporaryExtractReferencePickGraph({originalGraph:graph,normalizedSourceOffset:offset,
        declarationContributors:[moduleDeclarationContributor],stagedRootScalarReferenceRoles:true});
      if(!recovery)throw Error("Missing private parser recovery "+label);
      const candidateGraph=recovery.candidateGraph;
      const auth=await compile(candidateGraph.rootSource.normalizedSource,22,candidateGraph.nodes.get(rootId)!.artifact.statementIdByStatementIndex);
      const authored=auth.compiled,execution=authored.unassignedReferenceDraft?.compiled;

      if(!execution||!isLastGoodDslDocument(execution))throw Error("Missing canonical retained execution "+label);
      const graphEvidence={originalGraph:graph,candidateGraph:auth.graph,authoredCandidate:authored};
      const remapped=proveTemporarilyCompletedExtract({target:recovery.target,currentCompiled:recovery.compiled,
        canvasSnapshot:{source:auth.graph.rootSource,compiled:execution},graphEvidence});
      expect(remapped,label).not.toBeNull();
      const authority=temporaryExtractCandidateAuthority(execution,remapped!);
      expect(authority,label).not.toBeNull();
      const runtime=projectVscodeMultiDocumentCanvasRuntime({graph:auth.graph,compiled:authored,graphRevision:5,privatePickRecovery:true});
      if(!runtime)throw Error("Missing canonical private draft projection "+label);
      expect(runtime.preparedRustEvaluation.rustEligible,label).toBe(true);
      expect(runtime,label).toMatchObject({partialEvaluation:true,evaluationOnly:true,unassignedReferenceDraft:true});
      expect(runtime.modulePresentation.sourceEditing,label).toBeUndefined();
      const expectedPrepared=prepareRustEvaluation(execution.document.elements,buildEvaluationOptions({
        compiledDocument:execution,evaluationLimitIndex:execution.document.evaluationLimitIndex,purpose:"canvas-authoring"}));
      expect(JSON.stringify(runtime.preparedRustEvaluation),label).toBe(JSON.stringify(expectedPrepared));
      const payload=await rust.evaluateInput(runtime.preparedRustEvaluation.input);
      const independent=await rust.evaluate(execution.document.elements,buildEvaluationOptions({compiledDocument:execution,evaluationLimitIndex:undefined}));
      expect(payload,label).toEqual(independent);
      const result=evaluationPayloadToResult(payload);
      expect(projectVscodeMultiDocumentCanvasRuntime({graph:{...auth.graph},compiled:authored,graphRevision:5,privatePickRecovery:true}),label).toBeNull();
      const executionContext=execution.moduleRuntimeContext;
      if(!executionContext)throw Error("Missing retained execution context "+label);
      if(!authored.unassignedReferenceDraft)throw Error("Missing authored retained draft "+label);
      const foreignExecution={...execution,moduleRuntimeContext:{...executionContext,graph:{...executionContext.graph,
        dependencyFingerprints:new Map(executionContext.graph.dependencyFingerprints)}}};
      const foreignDraft={...authored,unassignedReferenceDraft:{...authored.unassignedReferenceDraft,compiled:foreignExecution}};
      expect(projectVscodeMultiDocumentCanvasRuntime({graph:auth.graph,compiled:foreignDraft,graphRevision:5,privatePickRecovery:true}),label).toBeNull();
      expect(result.errors,label).toEqual([]);
      const refs=referencePickCandidates({compiled:execution,evaluation:result,target:remapped!,excludeCyclicSourceReferences:true,stagedAuthoredMembers:true})
        .filter(row=>authority!.permits(row.elementId));
      const cut=refs.filter(c=>c.options.some(o=>o.reference.base==="Cut100"&&!o.reference.pointKey));
      expect(cut,label).toHaveLength(mode==="multi"?2:1);
      expect(refs.some(r=>r.options.some(o=>o.reference.base.includes("Dependent")||o.reference.base.includes("E.upper")||o.reference.base.includes("E.lower"))),label).toBe(false);
      const option=cut[0]!.options.find(o=>o.reference.base==="Cut100")!;
      const selectedOwner=referencePickSourceIdentityAtTarget(execution,remapped!,option.reference);
      expect(selectedOwner?.declarationStatementId,label).toBe(referencePickSourceIdentityAtTarget(authored,{...recovery.target,sourceAnchor:{...recovery.target.sourceAnchor,sourceRevision:22}},option.reference)?.declarationStatementId);
      const completedGraph=await recovery.complete("Cut100");
      if(!completedGraph)throw Error("Missing exact completed graph "+label);
      const completed=await compile(completedGraph.rootSource.normalizedSource,22,completedGraph.nodes.get(rootId)!.artifact.statementIdByStatementIndex);
      expect(proveTemporaryExtractResidualCompletion(authored,completed.compiled,{range:{from:offset,to:offset+3},replacement:"Cut100"}),label).toBe(true);
      expect(completed.graph.rootSource.normalizedSource,label).toBe(source.slice(0,offset)+"Cut100"+source.slice(offset));
      const finalExec=completed.compiled.unassignedReferenceDraft?.compiled;
      if(!finalExec||!isLastGoodDslDocument(finalExec))throw Error("No retained execution after edit");
      const final=evaluationPayloadToResult(await rust.evaluate(finalExec.document.elements,buildEvaluationOptions({compiledDocument:finalExec,evaluationLimitIndex:undefined})));
      expect(final.errors,label).toEqual([]);
      const dependents=[...final.computedGeometry.values()].filter(row=>row.name==="Dependent");
      expect(dependents,label).toHaveLength(mode==="multi"?2:1);
      expect(dependents,label).toMatchObject(Array.from({length:mode==="multi"?2:1},()=>({start:{x:40,y:10},end:{x:100,y:10},length:60})));
      if(mode==="root"&&!after&&ordinal===0){
        expect(proveTemporarilyCompletedExtract({target:recovery.target,currentCompiled:recovery.compiled,
          canvasSnapshot:{source:auth.graph.rootSource,compiled:execution},graphEvidence:{...graphEvidence,authoredCandidate:{...authored,unassignedReferenceDraft:{...authored.unassignedReferenceDraft!,excludedStatementIds:new Set()}}}})).toBeNull();
        expect(proveTemporaryExtractResidualCompletion(authored,{...completed.compiled,graphUnassignedReferenceTargets:new Map()},
          {range:{from:offset,to:offset+3},replacement:"Cut100"})).toBe(false);
      }
      accepted++;
    }
    expect(accepted).toBe(56);
  }finally{rust.dispose();}
},30000);

it("#3247 refuses malformed, dependent, omitted and mismatched recovery authority",async()=>{
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    for(const mode of ["root","module","saved"] as const)for(const control of ["malformed","candidate-withheld","target-withheld","wrong-index","two-extract-blanks"] as const){
      let source=fixture(mode,residuals[0]!,false);
      if(control==="malformed")source=source.replace("from:<?>","from:<?>x");
      if(control==="candidate-withheld")source=source.replace("point Cut100=coordinate(x:100,y:0)","point Cut100=offset(from:<?>,dx:1,dy:1)");
      if(control==="target-withheld")source=source.replace("line Base=segment(start:(0,0),end:(200,0))","line Base=segment(start:<?>,end:Cut100)");
      if(control==="two-extract-blanks")source=source.replace(residuals[0]!,"extract Unrelated(source:Base,parts:[whole:start..,])");
      const label=mode+":"+control,offset=source.indexOf("Cut40..,")+"Cut40..".length,{graph}=await compile(source);
      const recovery=await buildTemporaryExtractReferencePickGraph({originalGraph:graph,normalizedSourceOffset:offset,
        declarationContributors:[moduleDeclarationContributor],stagedRootScalarReferenceRoles:true});
      if(!recovery){expect(["malformed","two-extract-blanks","target-withheld"],label).toContain(control);continue;}
      const cg=recovery.candidateGraph,auth=await compile(cg.rootSource.normalizedSource,22,cg.nodes.get(rootId)!.artifact.statementIdByStatementIndex);
      const execution=auth.compiled.unassignedReferenceDraft?.compiled;
      if(!execution||!isLastGoodDslDocument(execution)){
        expect(["malformed","two-extract-blanks","target-withheld"],label).toContain(control);continue;
      }
      const graphEvidence={originalGraph:graph,candidateGraph:auth.graph,authoredCandidate:auth.compiled};
      const remapped=proveTemporarilyCompletedExtract({target:recovery.target,currentCompiled:recovery.compiled,
        canvasSnapshot:{source:auth.graph.rootSource,compiled:execution},graphEvidence});
      if(control==="malformed"||control==="target-withheld"||control==="two-extract-blanks"){expect(remapped,label).toBeNull();continue;}
      if(!remapped)throw Error("No valid private target before negative tamper "+label);
      if(control==="wrong-index"){
        expect(temporaryExtractCandidateAuthority(execution,{...remapped,sourceAnchor:{...remapped.sourceAnchor,
          statementIndex:recovery.target.sourceAnchor.statementIndex}}),label).toBeNull();
        continue;
      }
      const authority=temporaryExtractCandidateAuthority(execution,remapped)!;
      const evaluation=evaluationPayloadToResult(await rust.evaluate(execution.document.elements,buildEvaluationOptions({compiledDocument:execution,evaluationLimitIndex:undefined})));
      const refs=referencePickCandidates({compiled:execution,evaluation,target:remapped,excludeCyclicSourceReferences:true,stagedAuthoredMembers:true})
        .filter(row=>authority.permits(row.elementId));
      expect(refs.some(row=>row.options.some(option=>option.reference.base==="Cut100")),label).toBe(false);
    }
  }finally{rust.dispose();}
},30000);
