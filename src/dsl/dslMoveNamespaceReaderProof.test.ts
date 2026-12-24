import { afterAll,expect,it } from "vitest";
import { compileDslDocument,createModuleRuntimeContext,parseDslSnapshot,queryMoveElementSource,queryMoveElementDestinations,planMoveElementReferenceProof } from "@nuinuicad/nui-language";
import { analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor } from "@nuinuicad/nui-language/workspace";
import { identifierConstructionBase } from "../../packages/nui-language/test-support/identifierConstructionProofs";

// These names come from the independently authored construction fixtures,
// never from the compiler's occurrence index. In particular N appears more
// than once on many physical lines, and endpoint suffixes must stay intact.
const names=/\b(?:N|Flag|S|Side|OffsetSide|CurveSide|Direction|Tangent|P|Q|R|Edge|Cross|Curve|Circle|OtherCircle)\b/g;
import { authoredInventory } from "../../packages/nui-language/test-support/identifierAuthoredInventory";
import { moveConstructionReaderFixtures,stage34ConstructionReaderRows,verifyMoveReaderLedger } from "../../packages/nui-language/test-support/moveNamespaceRoleLedger";
const cases=moveConstructionReaderFixtures;
const executed=new Set<string>();
const receipt=(family:string,id:string,name?:string)=>executed.add([family,id,name??""].join("/"));
it.each(cases)("#2946 ordinary outgoing reference roles $id",({id,source:authored})=>{
  const base=identifierConstructionBase.split("\n").slice(1).map(line=>"  "+line);
  const raw=["nui 1","namespace Origin {",...base,"  "+authored,"}","namespace Dest {","  point Marker=coordinate(x:100,y:100)","}",""].join("\n");
  const source={normalizedSource:raw,sourceRevision:31},preparsed=parseDslSnapshot(source,true);
  const compiled=compileDslDocument(raw,{preparsed,stagedRootScalarReferenceRoles:true,sourceRevision:31,
    assignedStatementIds:new Map(preparsed.statements.map((_,i)=>[i,"move-reader:"+i]))});
  expect(compiled.diagnostics.filter(row=>row.severity==="error"),authored).toEqual([]);
  const target=queryMoveElementSource(source,compiled,raw.indexOf("Result"));
  if(authored.includes("=from(")){
    // Root from admission is intentionally excluded by the existing contract.
    expect(target).toBeNull();receipt("root-out",id);return;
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
  receipt("root-out",id);
});

const actualGeometryNames=/\b(?:P|Q|R|Edge|Cross|Curve|Circle|OtherCircle)\b/g;
const incomingCases=cases.flatMap(proof=>[...new Set(proof.source.match(actualGeometryNames)??[])].map(name=>({proof,name})));
// A scalar expression can read both the authored numeric input and the
// evaluated geometry. They are distinct readers of the same moved point.
const scalarNames=/\b(?:N|Flag|S|Side|OffsetSide|CurveSide|Direction|Tangent)\b/g;
const choice=(left:string,right:string)=>`if(P#input#x+P#x==0){@${left}}else{@${right}}`;
const scalarReplacements:Record<string,string>={N:"(P#input#x+P#x+2)",Flag:"(P#input#x+P#x==0)",S:'if(P#input#x+P#x==0){"abc"}else{"def"}',
  Side:choice("left","right"),OffsetSide:choice("left","right"),CurveSide:choice("convex","concave"),
  Direction:choice("counterclockwise","clockwise"),Tangent:choice("external","internal")};
const scalarCases=cases.filter(proof=>/\b(?:N|Flag|S|Side|OffsetSide|CurveSide|Direction|Tangent)\b/.test(proof.source)).map(proof=>({
  ...proof,id:proof.id+".geometry-scalar",source:proof.source.replace(scalarNames,name=>scalarReplacements[name]!)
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
    expect(refusal).toEqual(["dependent-operation"]);expect(plan).toBeNull();receipt("root-in",proof.id,name);return;
  }
  const targetToken=new RegExp(`\\b${name}\\b`,"g");
  const expected=[...base.slice(0,index),"namespace Dest {","  "+targetLine,"}",
    ...tail.map(line=>line.replace(targetToken,"::Dest::"+name).replace(/:\s*::/g,": ::")),""].join("\n");
  expect(refusal,`${proof.id} ${name}`).toEqual([]);
  expect(plan?.candidateSource.normalizedSource,`${proof.id} ${name}`).toBe(expected);
  expect(plan?.candidate.statementMap?.statementIndexByStatementId?.has(target!.statementId)).toBe(true);
  receipt("root-in",proof.id,name);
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

it.each(cases)("#2946 static namespace outgoing references $id",async({id,source:authored})=>{
  const base=identifierConstructionBase.split("\n").slice(1);
  const body=base.map(line=>"  "+line),shadow=base.map(line=>"    "+line);
  const raw=["nui 1","module Pattern(X:number) {",...body,"  namespace Dest {",...shadow,"  }",
    "  namespace Moved {","    "+authored,"  }","}","instance One=Pattern(X:1)","instance Two=Pattern(X:10)",""].join("\n");
  const {source,compiled}=await compileModule(raw);
  const target=queryMoveElementSource(source,compiled,raw.indexOf("namespace Moved")+10);
  if(!/^(point|line|text) Result=/.test(authored)||authored.startsWith("line Result=from(")){
    // Existing Module namespace target admission excludes these descendants.
    expect(target).toBeNull();receipt("namespace-out",id);return;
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
  receipt("namespace-out",id);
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
  if(/^(curve|arc) /.test(targetLine)){expect(target).toBeNull();receipt("namespace-in",proof.id,name);return;}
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
  receipt("namespace-in",proof.id,name);
});

it.each(cases)("#2946 Module single outgoing reader $id",async({id,source:authored})=>{
  const base=identifierConstructionBase.split("\n").slice(1).map(line=>"    "+line);
  const raw=["nui 1","module Pattern(X:number) {","  namespace Origin {",...base,"    "+authored,"  }","  namespace Dest {","  }","}",
    "instance One=Pattern(X:1)","instance Two=Pattern(X:10)",""].join("\n");
  const {source,compiled}=await compileModule(raw);
  const target=queryMoveElementSource(source,compiled,raw.indexOf("Result"));
  if(/^(line|path) Result=from\(/.test(authored)){expect(target).toBeNull();receipt("module-out",id);return;}
  expect(target,authored).not.toBeNull();
  const dest=queryMoveElementDestinations(compiled,target!).find(row=>row.path.join("::")==="Dest");expect(dest).toBeDefined();
  const refusal:string[]=[];
  const plan=planMoveElementReferenceProof(source,compiled,target!,dest!.id,reason=>refusal.push(reason));
  const expected=["nui 1","module Pattern(X:number) {","  namespace Origin {",...base,"  }","  namespace Dest {",
    "    "+authored.replace(names,name=>"Origin::"+name),"  }","}","instance One=Pattern(X:1)","instance Two=Pattern(X:10)",""].join("\n");
  expect(refusal,authored).toEqual([]);
  expect(plan?.candidateSource.normalizedSource,authored).toBe(expected);
  expect(target!.runtimeElementIds).toHaveLength(2);
  receipt("module-out",id);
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
  receipt("module-in",proof.id,name);
});

// Executed receipt links are derived from the authored fixtures after their
// assertions ran, not from the move ledger's claimed disposition. This is
// a partial Stage 3/4 gate: non-construction roles still need independent
// classification/witnesses and the final issue gate remains incomplete.
afterAll(()=>{
  for(const proof of cases)for(const family of ["root-out","module-out","namespace-out"]){
    expect(executed.has([family,proof.id,""].join("/")),`${family}: ${proof.id}`).toBe(true);
  }
  for(const {proof,name} of allIncoming)for(const family of ["root-in","module-in","namespace-in"]){
    expect(executed.has([family,proof.id,name].join("/")),`${family}: ${proof.id}/${name}`).toBe(true);
  }
  const receiptLinks=new Map<string,Set<string>>();
  const add=(evidence:string,role:string,kind:string,direction:string)=>{
    const set=receiptLinks.get(evidence)??new Set<string>();
    set.add([role,kind,direction].join("/"));receiptLinks.set(evidence,set);
  };
  const inventory=authoredInventory(),shapes=new Map(inventory.map(row=>[row.id,row.shape]));
  for(const proof of cases)for(const role of proof.roles){
    // The fixture's explicit parameter label and authored operand family
    // govern receipt emission. Numeric cases replace every N with both
    // a numeric input and an evaluated geometry property.
    const [kind,special]=shapes.get(role)!.split("/");
    for(const move of ["single","namespace"]){
      add("construction-outgoing-"+move,role,move,"inside-to-outside");
      if(["reference","lineReference","lineReferenceList","pointReferenceList","lineEndpointReference"].includes(kind!)||special==="intermediates"){
        expect((proof.source.match(actualGeometryNames)??[]).length,role).toBeGreaterThan(0);
        add("construction-inbound-"+move,role,move,"outside-to-inside");
      }else if(["number","boolean","choice","text"].includes(kind!)){
        expect(scalarCases.some(row=>row.id===proof.id+".geometry-scalar"),role).toBe(true);
        add("construction-inbound-"+move,role,move,"outside-to-inside");
      }
    }
  }
  expect(()=>verifyMoveReaderLedger(inventory,stage34ConstructionReaderRows,receiptLinks)).not.toThrow();
  const downgrade=stage34ConstructionReaderRows.map(row=>row.id==="argument.point.coordinate.x"?{...row,dispositions:{...row.dispositions,
    single:{...row.dispositions.single,"inside-to-outside":{status:"not-applicable" as const,reason:"Wrong downgrade"}}}}:row);
  expect(()=>verifyMoveReaderLedger(inventory,downgrade,receiptLinks)).toThrow("Unclaimed/mismatched move reader proof argument.point.coordinate.x/single/inside-to-outside");
});
