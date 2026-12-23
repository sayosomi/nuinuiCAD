import { describe, expect, it } from "vitest";
import { compileDslDocument, type CompiledDslDocument } from "../dsl/dslDocument";
import { createModuleRuntimeContext } from "../dsl/moduleRuntimeContext";
import { sourceOwnerForRuntimeElementId } from "../dsl/sourceOwnership";
import { untouchedBezierKnotIdsForCandidate } from "./bezierKnotReconciliation";
import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost } from "../workspace-entry";

const rootId=documentIdFromHost("root"), wrapperId=documentIdFromHost("wrapper"), leafId=documentIdFromHost("leaf");
const curve="curve Shape=bezier(start:(0,0),end:(10,0),startAngle:0,startLength:3,endAngle:0,endLength:3,intermediates:[knot(point:(5,2),angle:30,incoming:.startLength+1,outgoing:.incoming)])";
const leaf=["nui 1","export module Leaf() {",curve,"}"].join("\n");
const wrapper=["nui 1",'import "./leaf.nui" as remote',"export module Wrap() {","instance Inner=remote::Leaf()","}"].join("\n");
const root=(draft:boolean)=>["nui 1",'import "./wrapper.nui" as lib',"module Local() {",curve,
  "point Anchor=coordinate(x:3,y:2)","line Guide=polar(start:"+(draft?"<?>":"Anchor")+",angle:14,length:4)","}",
  "example {","instance LocalA=Local()","instance LocalB=Local()","instance SavedA=lib::Wrap()","instance SavedB=lib::Wrap()","}"].join("\n");
const depend=(documentId:typeof rootId,normalizedSource:string)=>({kind:"dependency-saved" as const,documentId,normalizedSource,savedSourceFingerprint:savedSourceFingerprintFromHost(documentId+":1")});
const compile=async(text:string, revision:number, previous?:Awaited<ReturnType<typeof buildMultiDocumentImportGraph>>, ids?:ReadonlyMap<number,readonly string[]>)=>{
  const graph=await buildMultiDocumentImportGraph({
    root:{kind:"root-current",documentId:rootId,normalizedSource:text,sourceRevision:revision},
    declarationContributors:[moduleDeclarationContributor],
    rootStatementIdByStatementIndex:previous?.nodes.get(rootId)?.artifact.statementIdByStatementIndex,
    savedDependencyStatementIdsForDocument:saved=>previous?.nodes.get(saved.documentId)?.artifact.statementIdByStatementIndex,
    loader:{loadSavedDependency:async (_,path)=>({status:"loaded",snapshot:path==="./wrapper.nui"?depend(wrapperId,wrapper):depend(leafId,leaf)})},
    stagedAuthoredEndpoint:true
  });
  const artifact=graph.nodes.get(rootId)!.artifact;
  const compiled=compileDslDocument(text,{
    preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,assignedIntermediateIds:ids,
    sourceRevision:revision,stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))
  });
  return {graph,compiled};
};
const knots=(compiled:CompiledDslDocument)=>{
  const execution=compiled.unassignedReferenceDraft?.compiled??compiled;
  if(!execution.document||!execution.statementMap)throw Error("Expected graph execution");
  return execution.document.elements.flatMap(element=>{
    if(element.type!=="bezierCurve")return [];
    const owner=sourceOwnerForRuntimeElementId({...execution,statementMap:execution.statementMap!},element.id);
    expect(owner).toBeTruthy();
    return [{id:element.id,source:owner?.sourceDocumentId,knotIds:element.intermediatePoints.map(k=>k.id)}];
  });
};

describe("graph-backed Bézier authored identity across compiler projections",()=>{
  it.each([false,true])("keeps a standalone root curve across independent graph compilations with import=%s",async(withImport)=>{
    const source=["nui 1",...(withImport?['import "./wrapper.nui" as lib']:[]),curve,
      "point Anchor=coordinate(x:3,y:2)"].join("\n");
    const a=await compile(source,1);
    expect(a.compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
    const initial=knots(a.compiled);
    expect(initial).toHaveLength(1);
    const b=await compile(source,2,a.graph);
    expect(knots(b.compiled)).toEqual(initial);
    const c=await compile(source.replace("x:3","x:7"),3,a.graph);
    expect(knots(c.compiled)).toEqual(initial);
  });
  it("preserves local and nested saved knot identities on independently rebuilt graphs and draft publication",async()=>{
    const a=await compile(root(false),1);
    expect(a.compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
    const initial=knots(a.compiled);
    expect(initial).toHaveLength(4);
    const local=initial.filter(row=>row.source===rootId), saved=initial.filter(row=>row.source===leafId);
    expect(local).toHaveLength(2);expect(saved).toHaveLength(2);
    expect(local[0]!.knotIds).toEqual(local[1]!.knotIds);
    expect(saved[0]!.knotIds).not.toEqual(saved[1]!.knotIds);
    expect(new Set(initial.map(row=>row.id)).size).toBe(4);
    const b=await compile(root(false),2,a.graph);
    expect(knots(b.compiled)).toEqual(initial);
    const draft=await compile(root(true),3,a.graph);
    expect(draft.compiled.unassignedReferenceDraft).toBeDefined();
    expect(knots(draft.compiled)).toEqual(initial);
    // A counterfactual from a draft uses authoritative authored source plus
    // actual surviving runtime curves, without using draft statement offsets
    // or guessing same-spelled declarations.
    const c=await compile(root(false),4,draft.graph);
    const statementIds=c.graph.nodes.get(rootId)!.artifact.statementIdByStatementIndex;
    const assigned=untouchedBezierKnotIdsForCandidate(draft.compiled,root(false),c.compiled.statements,statementIds,
      (from,to)=>to<=root(true).indexOf("<?>")?{from,to}:null);
    expect([...assigned.values()]).toEqual([local[0]!.knotIds]);
    const verified=await compile(root(false),4,draft.graph,assigned);
    expect(knots(verified.compiled)).toEqual(initial);
  });
});
