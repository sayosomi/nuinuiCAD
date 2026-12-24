import { expect,it } from "vitest";
import { compileDslDocument,createModuleRuntimeContext,parseDslSnapshot,queryMoveElementSource,queryMoveElementDestinations,planMoveElementReferenceProof } from "@nuinuicad/nui-language";
import { analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor } from "@nuinuicad/nui-language/workspace";
import { identifierConstructionBase,identifierConstructionProofs } from "../../packages/nui-language/test-support/identifierConstructionProofs";

// These names come from the independently authored construction fixtures,
// never from the compiler's occurrence index. In particular N appears more
// than once on many physical lines, and endpoint suffixes must stay intact.
const names=/\b(?:N|Flag|S|Side|OffsetSide|CurveSide|Direction|Tangent|P|Q|R|Edge|Cross|Curve|Circle|OtherCircle)\b/g;
const cases=identifierConstructionProofs.filter(proof=>proof.id.startsWith("construction.")&&/^(point|line|path|curve|arc|text|image) Result=/.test(proof.source));
it.each(cases)("#2946 ordinary outgoing reference roles $id",({source:authored})=>{
  const base=identifierConstructionBase.split("\n").slice(1).map(line=>"  "+line);
  const raw=["nui 1","namespace Origin {",...base,"  "+authored,"}","namespace Dest {","  point Marker=coordinate(x:100,y:100)","}",""].join("\n");
  const source={normalizedSource:raw,sourceRevision:31},preparsed=parseDslSnapshot(source,true);
  const compiled=compileDslDocument(raw,{preparsed,stagedRootScalarReferenceRoles:true,sourceRevision:31,
    assignedStatementIds:new Map(preparsed.statements.map((_,i)=>[i,"move-reader:"+i]))});
  expect(compiled.diagnostics.filter(row=>row.severity==="error"),authored).toEqual([]);
  const target=queryMoveElementSource(source,compiled,raw.indexOf("Result"));
  if(authored.includes("=from(")){
    // Root from admission is intentionally excluded by the existing contract.
    expect(target).toBeNull();return;
  }
  expect(target).not.toBeNull();
  const destination=queryMoveElementDestinations(compiled,target!).find(row=>row.path.join("::")==="Dest");
  expect(destination).toBeDefined();
  const refusal:string[]=[];
  const plan=planMoveElementReferenceProof(source,compiled,target!,destination!.id,reason=>refusal.push(reason));
  const expected=["nui 1","namespace Origin {",...base,"}","namespace Dest {","  point Marker=coordinate(x:100,y:100)",
    "  "+authored.replace(names,name=>"::Origin::"+name).replace(/:\s*::/g,": ::"),"}",""].join("\n");
  expect(refusal,authored).toEqual([]);
  expect(plan?.candidateSource.normalizedSource,authored).toBe(expected);
  expect(plan?.candidate.statementMap?.statementIndexByStatementId?.has(target!.statementId)).toBe(true);
});

const actualGeometryNames=/\b(?:P|Q|R|Edge|Cross|Curve|Circle|OtherCircle)\b/g;
const incomingCases=cases.flatMap(proof=>[...new Set(proof.source.match(actualGeometryNames)??[])].map(name=>({proof,name})));
// A scalar expression can read both the authored numeric input and the
// evaluated geometry. They are distinct readers of the same moved point.
const scalarCases=cases.filter(proof=>/\bN\b/.test(proof.source)).map(proof=>({
  ...proof,id:proof.id+".geometry-scalar",source:proof.source.replace(/\bN\b/g,"(P#input#x+P#x+2)")
}));
const scalarIncoming=scalarCases.map(proof=>({proof,name:"P"}));
const allIncoming=[...incomingCases,...scalarIncoming];
it.each(allIncoming)("#2946 ordinary inbound reader $proof.id / $name",({proof,name})=>{
  const base=identifierConstructionBase.split("\n");
  const index=base.findIndex(line=>new RegExp(`^(?:point|line|curve|arc) ${name}=`).test(line));
  expect(index).toBeGreaterThan(0);
  const targetLine=base[index]!,tail=[...base.slice(index+1),proof.source];
  const raw=[...base.slice(0,index),"namespace Dest {","}",targetLine,...tail,""].join("\n");
  const source={normalizedSource:raw,sourceRevision:31},preparsed=parseDslSnapshot(source,true);
  const compiled=compileDslDocument(raw,{preparsed,stagedRootScalarReferenceRoles:true,sourceRevision:31,
    assignedStatementIds:new Map(preparsed.statements.map((_,i)=>[i,"move-inbound:"+i]))});
  expect(compiled.diagnostics.filter(row=>row.severity==="error"),proof.source).toEqual([]);
  const target=queryMoveElementSource(source,compiled,raw.indexOf(targetLine)+targetLine.indexOf(name));
  expect(target).not.toBeNull();
  const destination=queryMoveElementDestinations(compiled,target!).find(row=>row.path.join("::")==="Dest");
  expect(destination).toBeDefined();
  const refusal:string[]=[];
  const plan=planMoveElementReferenceProof(source,compiled,target!,destination!.id,reason=>refusal.push(reason));
  if(proof.source.includes("=from(")){
    // Root materialized drawings use ordered execution, outside the existing
    // ordinary static move proof. Do not reclassify them as successful.
    expect(compiled.bindingVersions?.requiresExecutionOrdering).toBe(true);
    expect(refusal).toEqual(["dependent-operation"]);expect(plan).toBeNull();return;
  }
  const targetToken=new RegExp(`\\b${name}\\b`,"g");
  const expected=[...base.slice(0,index),"namespace Dest {","  "+targetLine,"}",
    ...tail.map(line=>line.replace(targetToken,"::Dest::"+name).replace(/:\s*::/g,": ::")),""].join("\n");
  expect(refusal,`${proof.id} ${name}`).toEqual([]);
  expect(plan?.candidateSource.normalizedSource,`${proof.id} ${name}`).toBe(expected);
  expect(plan?.candidate.statementMap?.statementIndexByStatementId?.has(target!.statementId)).toBe(true);
});

const compileModule=async(raw:string)=>{
  const source={normalizedSource:raw,sourceRevision:31};
  const graph=await buildMultiDocumentImportGraph({root:{...source,kind:"root-current",documentId:documentIdFromHost("file:///reader-move/root.nui")},
    stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>({status:"failed",reason:"missing"})}});
  const artifact=graph.nodes.get(graph.rootDocumentId)!.artifact;
  const compiled=compileDslDocument(raw,{preparsed:artifact.parsed,sourceRevision:31,assignedStatementIds:artifact.statementIdByStatementIndex,
    stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
  expect(compiled.diagnostics.filter(row=>row.severity==="error"),raw).toEqual([]);
  return {source,compiled};
};

it.each(cases)("#2946 static namespace outgoing references $id",async({source:authored})=>{
  const base=identifierConstructionBase.split("\n").slice(1);
  const body=base.map(line=>"  "+line),shadow=base.map(line=>"    "+line);
  const raw=["nui 1","module Pattern(X:number) {",...body,"  namespace Dest {",...shadow,"  }",
    "  namespace Moved {","    "+authored,"  }","}","instance One=Pattern(X:1)","instance Two=Pattern(X:10)",""].join("\n");
  const {source,compiled}=await compileModule(raw);
  const target=queryMoveElementSource(source,compiled,raw.indexOf("namespace Moved")+10);
  if(!/^(point|line|text) Result=/.test(authored)||authored.startsWith("line Result=from(")){
    // Existing Module namespace target admission excludes these descendants.
    expect(target).toBeNull();return;
  }
  expect(target,authored).not.toBeNull();
  const destination=queryMoveElementDestinations(compiled,target!).find(row=>row.path.join("::")==="Dest");
  expect(destination,authored).toBeDefined();
  const refusal:string[]=[];
  const plan=planMoveElementReferenceProof(source,compiled,target!,destination!.id,reason=>refusal.push(reason));
  const expected=["nui 1","module Pattern(X:number) {",...body,"  namespace Dest {",...shadow,
    "    namespace Moved {","      "+authored.replace(names,name=>"::"+name).replace(/:\s*::/g,": ::"),"    }","  }","}",
    "instance One=Pattern(X:1)","instance Two=Pattern(X:10)",""].join("\n");
  expect(refusal,authored).toEqual([]);
  expect(plan?.candidateSource.normalizedSource,authored).toBe(expected);
  expect(target!.runtimeElementIds).toHaveLength(2);
  expect(plan?.candidate.document?.elements.filter(row=>target!.runtimeElementIds?.includes(row.id))).toHaveLength(2);
});

it.each(allIncoming)("#2946 static namespace inbound reader $proof.id / $name",async({proof,name})=>{
  const base=identifierConstructionBase.split("\n").slice(1);
  const index=base.findIndex(line=>new RegExp(`^(?:point|line|curve|arc) ${name}=`).test(line));
  const targetLine=base[index]!,tail=[...base.slice(index+1),proof.source];
  const token=new RegExp(`\\b${name}\\b`,"g");
  const beforeTail=tail.map(line=>"  "+line.replace(token,"Moved::"+name));
  const head=["nui 1","module Pattern(X:number) {",...base.slice(0,index).map(line=>"  "+line),"  namespace Dest {","    point Marker=coordinate(x:100,y:100)"];
  const end=["}","instance One=Pattern(X:1)","instance Two=Pattern(X:10)",""];
  const raw=[...head,"  }","  namespace Moved {","    "+targetLine,"  }",...beforeTail,...end].join("\n");
  const {source,compiled}=await compileModule(raw);
  const target=queryMoveElementSource(source,compiled,raw.indexOf("namespace Moved")+10);
  if(/^(curve|arc) /.test(targetLine)){expect(target).toBeNull();return;}
  expect(target).not.toBeNull();
  const dest=queryMoveElementDestinations(compiled,target!).find(row=>row.path.join("::")==="Dest");
  expect(dest).toBeDefined();
  const refused:string[]=[];
  const plan=planMoveElementReferenceProof(source,compiled,target!,dest!.id,reason=>refused.push(reason));
  const expected=[...head,"    namespace Moved {","      "+targetLine,"    }","  }",
    ...tail.map(line=>"  "+line.replace(token,"Dest::Moved::"+name)),...end].join("\n");
  expect(refused,`${proof.id} ${name}`).toEqual([]);
  expect(plan?.candidateSource.normalizedSource,`${proof.id} ${name}`).toBe(expected);
  expect(target!.runtimeElementIds).toHaveLength(2);
});

it.each(cases)("#2946 Module single outgoing reader $id",async({source:authored})=>{
  const base=identifierConstructionBase.split("\n").slice(1).map(line=>"    "+line);
  const raw=["nui 1","module Pattern(X:number) {","  namespace Origin {",...base,"    "+authored,"  }","  namespace Dest {","  }","}",
    "instance One=Pattern(X:1)","instance Two=Pattern(X:10)",""].join("\n");
  const {source,compiled}=await compileModule(raw);
  const target=queryMoveElementSource(source,compiled,raw.indexOf("Result"));
  if(/^(line|path) Result=from\(/.test(authored)){expect(target).toBeNull();return;}
  expect(target,authored).not.toBeNull();
  const dest=queryMoveElementDestinations(compiled,target!).find(row=>row.path.join("::")==="Dest");expect(dest).toBeDefined();
  const refusal:string[]=[];
  const plan=planMoveElementReferenceProof(source,compiled,target!,dest!.id,reason=>refusal.push(reason));
  const expected=["nui 1","module Pattern(X:number) {","  namespace Origin {",...base,"  }","  namespace Dest {",
    "    "+authored.replace(names,name=>"Origin::"+name),"  }","}","instance One=Pattern(X:1)","instance Two=Pattern(X:10)",""].join("\n");
  expect(refusal,authored).toEqual([]);
  expect(plan?.candidateSource.normalizedSource,authored).toBe(expected);
  expect(target!.runtimeElementIds).toHaveLength(2);
});

it.each(allIncoming)("#2946 Module single inbound reader $proof.id / $name",async({proof,name})=>{
  const base=identifierConstructionBase.split("\n").slice(1);
  const index=base.findIndex(line=>new RegExp(`^(?:point|line|curve|arc) ${name}=`).test(line));
  const targetLine=base[index]!,tail=[...base.slice(index+1),proof.source];
  const head=["nui 1","module Pattern(X:number) {",...base.slice(0,index).map(line=>"  "+line),"  namespace Dest {"];
  const end=["}","instance One=Pattern(X:1)","instance Two=Pattern(X:10)",""];
  const raw=[...head,"  }","  "+targetLine,...tail.map(line=>"  "+line),...end].join("\n");
  const {source,compiled}=await compileModule(raw);
  const target=queryMoveElementSource(source,compiled,raw.indexOf(targetLine)+targetLine.indexOf(name));expect(target).not.toBeNull();
  const dest=queryMoveElementDestinations(compiled,target!).find(row=>row.path.join("::")==="Dest");expect(dest).toBeDefined();
  const refusal:string[]=[];
  const plan=planMoveElementReferenceProof(source,compiled,target!,dest!.id,reason=>refusal.push(reason));
  const token=new RegExp(`\\b${name}\\b`,"g");
  const expected=[...head,"    "+targetLine,"  }",...tail.map(line=>"  "+line.replace(token,"Dest::"+name)),...end].join("\n");
  expect(refusal,`${proof.id} ${name}`).toEqual([]);
  expect(plan?.candidateSource.normalizedSource,`${proof.id} ${name}`).toBe(expected);
  expect(target!.runtimeElementIds).toHaveLength(2);
});
