import { describe,expect,it } from "vitest";
import { parseDslSnapshot } from "./dslParser";
import { buildSourceLexicalNamespaceIndex, resolveSourceLexicalPath, sourceNamespaceScopeIdForDeclaration } from "./sourceLexicalNamespaceIndex";
import { reconcileStatements } from "../document/statementReconciler";

const parse=(source:string,transition?:true)=>{
  const parsed=parseDslSnapshot({normalizedSource:source,sourceRevision:2},true,transition);
  const ids=reconcileStatements({oldStatements:[],oldLines:[],oldStatementIds:new Map(),oldElementIds:new Map(),newStatements:parsed.statements,newLines:source.split("\n")}).assignedIds;
  const namespace=buildSourceLexicalNamespaceIndex(parsed.statements,ids,{namespaceTransition:parsed.namespaceTransition});
  const plan=(name:string)=>{
    const row=namespace.allDeclarations.find(d=>d.name===name&&d.kind==="geometrySet")!;
    return namespace.geometrySetPlans!.get(row.statementId)!;
  };
  return {parsed,ids,namespace,plan};
};

describe("public nui1 ordered geometry selection",()=>{
  it("uses public Group selection without creating a lexical scope",()=>{
    const source=["nui 1","point P = coordinate(x:1,y:2)","group S = [P]"].join("\n");
    expect(parse(source).parsed.diagnostics).toEqual([]);
    const {parsed,namespace,plan}=parse(source,true);
    expect(parsed.diagnostics).toEqual([]);
    expect(namespace.diagnostics).toEqual([]);
    const row=namespace.allDeclarations.find(d=>d.name==="S")!;
    expect(row.kind).toBe("geometrySet");
    expect(sourceNamespaceScopeIdForDeclaration(row)).toBeNull();
    expect(namespace.scopeIndex.scopes.size).toBe(1);
    expect(resolveSourceLexicalPath(namespace,row.statementIndex,{absolute:false,segments:["S","P"]}).kind).toBe("invalidTraversal");
    expect(plan("S").members.map(m=>parsed.statements[m.atom.statementIndex]?.name)).toEqual(["P"]);
    const legacy="nui 1\ngroup G (visible: 1 == 1) {\npoint P = coordinate(x:1,y:2)\n}";
    expect(parse(legacy,true).parsed.diagnostics).toMatchObject([{code:"retired-activity-group-visible",severity:"error"},{code:"namespace-group-block-retired",severity:"error"}]);
    const block="nui 1\ngroup G {\npoint P=coordinate(x:1,y:2)\n}";
    expect(parse(block,true).parsed.diagnostics).toMatchObject([{code:"namespace-group-block-retired",severity:"error",line:2,physicalSpan:{segments:[{from:6,to:11}]}}]);
    expect(parse(legacy).parsed.diagnostics.map(d=>d.code)).toContain("namespace-group-block-retired");
  });
  it.each([1,2,3,4,5])("enumerates wildcard authoring members at depth %i, including anonymous draws and instance heads",depth=>{
    const names=Array.from({length:depth},(_,i)=>"N"+i);
    const source=[
      "nui 1","module M() {","point Hidden = coordinate(x:1,y:2)","}","point P = coordinate(x:99,y:99)",
      ...names.map(n=>"namespace "+n+" {"),"point P = coordinate(x:1,y:2)",
      "line = segment(start:P,end:(3,2))","const C: line = segment(start:(0,0),end:(10,0))",
      "instance I = M()","if (false) {","point Inactive = coordinate(x:1,y:2)","}",
      "for i in range(min:0,max:1,step:1) {","point Loop = coordinate(x:i,y:2)","}",
      "transformCopy E(startPoint:(0,0),parts:[Part:P])",
      ...names.map(()=>"}"),"group Set = ::N0::*",
      "group Explicit = ["+["P","I","E.Part"].map(n=>"::"+names.join("::")+"::"+n).join(", ")+"]"
    ].join("\n");
    const {parsed,namespace,plan}=parse(source,true);
    expect(parsed.diagnostics).toEqual([]);
    expect(namespace.diagnostics).toEqual([]);
    const memberNames=(name:string)=>plan(name).members.map(m=>[m.atom.kind,parsed.statements[m.atom.statementIndex]!.name]);
    expect(memberNames("Set")).toEqual([["drawable","P"],["drawable",""],["moduleInstance","I"],["drawable","Inactive"],["drawable","Loop"],["drawable","Part"]]);
    expect(memberNames("Explicit")).toEqual([["drawable","P"],["moduleInstance","I"],["drawable","Part"]]);
    expect(plan("Set").status).toBe("ready");
    expect(plan("Set").selectors[0]?.segmentStatements).toEqual([namespace.allDeclarations.find(d=>d.kind==="namespace"&&d.name==="N0")!.statementId]);
  });
  it("composes, deduplicates by declaration identity, retains first authored order and nested provenance",()=>{
    const source=[
      "nui 1","namespace One {","point P = coordinate(x:1,y:2)","}","namespace Two {","point P = coordinate(x:2,y:2)","}",
      "group Both = [Later, ::One::P, Empty, ::Two::P]","group Later = [::Two::P, ::One::P, ::Two::P]","group Empty = []"
    ].join("\n");
    const {parsed,namespace,plan}=parse(source,true);
    expect(parsed.diagnostics).toEqual([]);
    expect(namespace.diagnostics).toEqual([]);
    const both=plan("Both"),later=plan("Later");
    expect(both.status).toBe("ready");
    expect(both.members.map(m=>m.atom.statementId)).toEqual(later.members.map(m=>m.atom.statementId));
    expect(both.members).toHaveLength(2);
    expect(both.members[0]?.via).toEqual([{groupStatementId:both.groupStatementId,selectorIndex:0},{groupStatementId:later.groupStatementId,selectorIndex:0}]);
    expect(plan("Empty").members).toEqual([]);
    expect(plan("Empty").status).toBe("ready");
    const group=parsed.statements.find(s=>s.name==="Later")!;
    if(group.kind!=="geometrySet")throw Error("missing selection declaration");
    const sel=group.selectors[0]!;
    expect(sel.segmentPhysicalSpans?.map(span=>span?.segments.map(s=>source.slice(s.from,s.to)).join(""))).toEqual(["Two","P"]);
  });
  it("resolves deep compositions and reports deep cycles without recursive call frames",()=>{
    const depth=256;
    const source=["nui 1","point P=coordinate(x:1,y:2)",
      ...Array.from({length:depth},(_,i)=>`group G${i}=[G${i+1}]`),
      `group G${depth}=[P]`,
      ...Array.from({length:depth},(_,i)=>`group C${i}=[C${i+1}]`),
      `group C${depth}=[C0]`
    ].join("\n");
    const {plan,namespace}=parse(source,true);
    expect(plan("G0").members[0]?.via).toHaveLength(depth+1);
    expect(plan("C0").status).toBe("invalid");
    expect(namespace.diagnostics.filter(d=>d.code==="geometry-set-cycle")).toHaveLength(1);
  });
  it("isolates cycles and invalid selections without a partial plan, while retaining independent groups",()=>{
    const source=[
      "nui 1","point P = coordinate(x:1,y:2)","const Value: point = from(source:P)","namespace N {","point Q = coordinate(x:1,y:2)","}",
      "group A = [P, B]","group B = [A]","group Good = [P]","group Const = [Value]","group Ns = [N]","group Missing = [MissingRef]","group Empty = []"
    ].join("\n");
    const {parsed,namespace,plan}=parse(source,true);
    expect(parsed.diagnostics).toEqual([]);
    expect(plan("Good").members).toHaveLength(1);
    expect(plan("Empty").status).toBe("ready");
    for(const name of ["A","B","Const","Ns","Missing"]){
      expect(plan(name).status).toBe("invalid");
      expect(plan(name).members).toEqual([]);
    }
    expect(namespace.diagnostics.map(d=>d.code).sort()).toEqual([
      "geometry-set-cycle","geometry-set-invalidDependency","geometry-set-undefined","geometry-set-wrongKind","geometry-set-wrongKind"
    ]);
  });
  it("keeps public members as exact deferred receiver proof, not an admitted private drawable",()=>{
    const source=[
      "nui 1","module M() {","point Public = coordinate(x:1,y:2)","point Private = coordinate(x:2,y:3)","export { Public }","}",
      "instance I=M()","group S=[I.Public]","group Bad=[I::Private]"
    ].join("\n");
    const {parsed,plan}=parse(source,true);
    expect(parsed.diagnostics).toEqual([]);
    expect(plan("S").status).toBe("requiresPublicProof");
    expect(plan("S").members[0]?.atom).toMatchObject({kind:"publicMember",memberName:"Public"});
    expect(plan("Bad").status).toBe("invalid");
  });
});
