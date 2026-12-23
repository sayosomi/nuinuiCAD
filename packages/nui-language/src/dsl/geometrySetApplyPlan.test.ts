import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost, moduleDeclarationContributor, savedSourceFingerprintFromHost } from "../workspace-entry";
import { describe,expect,it } from "vitest";
import { compileDslDocument } from "./dslDocument";
import { createDslSemanticOccurrenceIndex } from "./dslSemanticOccurrenceIndex";
import { parseDslSnapshot } from "./dslParser";
import { DEFAULT_SOURCE_LAYER_ID } from "./sourceLexicalNamespaceIndex";

const source=[
  "nui 1","namespace Design {","namespace Inner {",
  "layer Guide","style Guide {","color: #2266cc,","}",
  "point Guide=coordinate(x:1,y:2)","group Set=[Guide]","}","}",
  "group Shared=[Design::Inner::Set]",
  "apply Shared(","  layer: ::Design::Inner::Guide,","  style: Design::Inner::Guide,",")",
  "apply Shared(layer:default)"
].join("\n");

describe("public ordered attribute apply source plan",()=>{
  it("uses separate terminal declaration families, canonical physical ranges and no extra CAD identity",()=>{
    const compiled=compileDslDocument(source,{namespaceTransition:true});
    expect(compiled.diagnostics).toEqual([]);
    const index=compiled.sourceLexicalNamespace!;
    const plans=[...index.geometrySetApplyPlans!.values()];
    expect(plans.map(plan=>plan.status)).toEqual(["ready","ready"]);
    const first=plans[0]!;
    const byId=new Map(index.allDeclarations.map(d=>[d.statementId,d]));
    expect(first.operands.map(operand=>[operand.role,byId.get(operand.declarationStatementId)?.kind,byId.get(operand.declarationStatementId)?.name])).toEqual([
      ["target","geometrySet","Shared"],["layer","layer","Guide"],["style","style","Guide"]
    ]);
    const pieces=(operand:typeof first.operands[number])=>operand.selector.segmentPhysicalSpans!.map(span=>span?.segments.map(s=>source.slice(s.from,s.to)).join(""));
    expect(pieces(first.operands[1]!)).toEqual(["Design","Inner","Guide"]);
    expect(pieces(first.operands[2]!)).toEqual(["Design","Inner","Guide"]);
    expect(plans[1]!.operands[1]).toMatchObject({role:"layer",declarationStatementId:DEFAULT_SOURCE_LAYER_ID,declarationStatementIndex:null});
    expect(compiled.document!.elements.map(e=>e.name)).toEqual(["Guide"]);
    expect(compiled.document!.elements.every(e=>!plans.some(plan=>plan.statementId===e.id))).toBe(true);
    const occurrences=createDslSemanticOccurrenceIndex(compiled).occurrences;
    const styleOffset=source.lastIndexOf("Inner::Guide")+7;
    expect(occurrences.filter(o=>o.from===styleOffset&&o.to===styleOffset+5)).toMatchObject([
      {kind:"reference",identity:{kind:"modifier",statementId:first.operands[2]!.declarationStatementId}}
    ]);
    expect(compileDslDocument(source).diagnostics).toEqual([]);
  });
  it("keeps separate scopes inside a Module and resolves the nearest defining Layer",()=>{
    const input=[
      "nui 1","layer Draft","module Piece() {","layer Draft","style Mark {","width: 3px,","}",
      "namespace Inner {","point P=coordinate(x:1,y:2)","group S=[P]","apply S(layer:Draft,style:Mark)","}","}",
      "instance I=Piece()"
    ].join("\n");
    const compiled=compileDslDocument(input,{namespaceTransition:true});
    expect(compiled.diagnostics).toEqual([]);
    const index=compiled.sourceLexicalNamespace!;
    const plan=[...index.geometrySetApplyPlans!.values()][0]!;
    expect(plan.status).toBe("ready");
    expect(plan.operands[1]!.declarationStatementIndex).toBe(index.layerDeclarations.find(d=>d.name==="Draft"&&d.statement.line===4)!.statementIndex);
    expect(compiled.document!.elements.filter(e=>e.name==="P")).toHaveLength(1);
  });
  it("retains saved-document private attribute plans without publishing private names",async()=>{
    const saved=documentIdFromHost("file:///tmp/apply/lib.nui");
    const root=documentIdFromHost("file:///tmp/apply/root.nui");
    const library=[
      "nui 1","export module Piece() {","layer Private","point P=coordinate(x:1,y:2)","group Local=[P]",
      "apply Local(layer:Private)","}"
    ].join("\n");
    const build=(normalizedSource:string)=>buildMultiDocumentImportGraph({
      root:{kind:"root-current",documentId:root,normalizedSource,sourceRevision:1},namespaceTransition:true,
      declarationContributors:[moduleDeclarationContributor],loader:{async loadSavedDependency(){return {status:"loaded",snapshot:{
        kind:"dependency-saved",documentId:saved,normalizedSource:library,savedSourceFingerprint:savedSourceFingerprintFromHost("1")
      }}}}
    });
    const input='nui 1\nimport "./lib.nui" as lib\nlayer Outer\ninstance I=lib::Piece()\ngroup G=[I]\napply G(layer:Outer)';
    const valid=await build(input);
    expect(valid.valid).toBe(true);
    expect(analyzeMultiDocumentModuleSemantics(valid).valid).toBe(true);
    const savedPlan=[...valid.nodes.get(saved)!.artifact.sourceLexicalNamespace.geometrySetApplyPlans!.values()][0]!;
    const rootPlan=[...valid.nodes.get(root)!.artifact.sourceLexicalNamespace.geometrySetApplyPlans!.values()][0]!;
    expect(savedPlan.status).toBe("ready");
    expect(rootPlan.status).toBe("ready");
    expect(savedPlan.operands[1]!.declarationStatementId).not.toBe(rootPlan.operands[1]!.declarationStatementId);
    const invalid=await build(input+"\napply G(layer:I::Private)");
    expect(invalid.valid).toBe(false);
  });
  it.each([
    "apply Shared()","apply Shared(visible:false)","apply Shared(layer:default,layer:default)",
    "apply Shared(style:<?>)","apply Shared(layer:Guide#x)","apply Shared(style:Guide[0])","apply Shared(layer:module::Draft)"
  ])("rejects invalid syntax without an apply plan: %s",line=>{
    const result=parseDslSnapshot({normalizedSource:"nui 1\n"+line,sourceRevision:7},true,true);
    expect(result.diagnostics.map(d=>d.code)).toContain("geometry-set-apply-invalid-header");
  });
  it.each([
    ["apply Design(layer:default)","target"],
    ["apply Shared(layer:Missing)","layer"],
    ["apply Shared(style:Design::Inner::Missing)","style"]
  ])("rejects unresolved/wrong role %s", (line,role)=>{
    const compiled=compileDslDocument(source+"\n"+line,{namespaceTransition:true});
    expect(compiled.document).toBeNull();
    expect(compiled.diagnostics.map(d=>d.code)).toContain("geometry-set-apply-invalid-"+role);
  });
});
