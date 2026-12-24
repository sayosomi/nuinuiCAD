import { afterAll,expect,it } from "vitest";
import { compileDslDocument,createModuleRuntimeContext,parseDslSnapshot,queryMoveElementSource,queryMoveElementDestinations,planMoveElementReferenceProof } from "@nuinuicad/nui-language";
import { analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor } from "@nuinuicad/nui-language/workspace";
import { identifierConstructionBase } from "../../packages/nui-language/test-support/identifierConstructionProofs";

// These names come from the independently authored construction fixtures,
// never from the compiler's occurrence index. In particular N appears more
// than once on many physical lines, and endpoint suffixes must stay intact.
const names=/\b(?:N|Flag|S|Side|OffsetSide|CurveSide|Direction|Tangent|P|Q|R|Edge|Cross|Curve|Circle|OtherCircle)\b/g;
import { authoredInventory } from "../../packages/nui-language/test-support/identifierAuthoredInventory";
import { moveConstructionReaderFixtures,moveConstructionScalarReaderFixtures,builtinDrawingCases,builtinNumericInbound,nonordinaryInbound,nonordinaryInboundRoles,mixedOutboundRoles,localMatchDrawingCases,builtinInternalCases,builtinInternalRoles,localMatchInternalRoleLinks,localBuiltinCases,localBuiltinRoles,moveInsideNamespaceFixtures,moveStructuredInboundReceipts,moveSingleInternalRoles,moveBuiltinReaderFixtures,moveUnrelatedReaderFixtures,stage34ConstructionReaderRows,verifyMoveReaderLedger } from "../../packages/nui-language/test-support/moveNamespaceRoleLedger";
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
const builtinReaderFixtures=moveBuiltinReaderFixtures;
const incomingCases=[...cases,...builtinReaderFixtures].flatMap(proof=>[...new Set(proof.source.match(actualGeometryNames)??[])].map(name=>({proof,name})));
// A scalar expression can read both the authored numeric input and the
// evaluated geometry. They are distinct readers of the same moved point.
const scalarCases=moveConstructionScalarReaderFixtures;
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
  for(const proof of builtinDrawingCases){
    for(const family of ["builtin-drawing-out","builtin-root-out","builtin-namespace-out"])
      expect(executed.has([family,proof.id,""].join("/")),proof.id+"/"+family).toBe(true);
    for(const role of proof.roles)for(const move of ["single","namespace"])
      add("builtin-drawing-out-"+move,role,move,"inside-to-outside");
  }
  for(const proof of builtinNumericInbound)for(const move of ["single","namespace"]){
    expect(executed.has(["builtin-numeric-in-"+move,proof.id,""].join("/")),proof.id+"/"+move).toBe(true);
    for(const role of proof.roles)add("builtin-numeric-in-"+move,role,move,"outside-to-inside");
  }
  for(const {proof,name} of nonordinaryInbound)for(const move of ["single","namespace"]){
    expect(executed.has(["nonordinary-in-"+move,proof.id,name].join("/")),proof.id+"/"+name+"/"+move).toBe(true);
    for(const role of proof.roles)if(nonordinaryInboundRoles.has(role))add("nonordinary-in-"+move,role,move,"outside-to-inside");
  }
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
  for(const proof of builtinReaderFixtures)for(const role of proof.roles)for(const move of ["single","namespace"])
    add("builtin-inbound-"+move,role,move,"outside-to-inside");
  for(const proof of unrelatedReaderCases)for(const move of ["single","namespace"]){
    expect(executed.has(["unrelated-"+move,proof.id,""].join("/")),`${proof.id}/${move}`).toBe(true);
    for(const role of proof.roles)add("unrelated-authored-"+move,role,move,"outside-to-outside");
  }
  for(const proof of insideNamespaceCases){
    expect(executed.has(["namespace-inside",proof.id,""].join("/")),proof.id).toBe(true);
    for(const role of proof.roles){
      const label=role.split(".").at(-1)!;
      const value=new RegExp(`\\b${label}\\s*:\\s*(?:\\[[^\\]]*\\]|[^,)]*)`).exec(proof.source)?.[0]??"";
      if(/\b(?:P|Q|R|Edge|Cross)\b/.test(value))add("namespace-inside",role,"namespace","inside-to-inside");
    }
  }
  for(const mode of ["module","root"])expect(executed.has(["self-name",mode,""].join("/"))).toBe(true);
  for(const fixture of localNumericCases)for(const move of ["single","namespace"])
    expect(executed.has(["local-slot-"+move,fixture.id,fixture.label].join("/")),fixture.id+"/"+fixture.label+"/"+move).toBe(true);
  for(const proof of localMatchDrawingCases)for(const move of ["single","namespace"])
    expect(executed.has(["local-match-drawing-"+move,proof.id,""].join("/")),proof.id+"/"+move).toBe(true);
  for(const proof of builtinInternalCases){
    expect(executed.has(["builtin-internal",proof.id,""].join("/")),proof.id).toBe(true);
    for(const role of proof.roles)if(builtinInternalRoles.has(role))add("builtin-internal",role,"namespace","inside-to-inside");
  }
  for(const row of localMatchInternalRoleLinks){
    add("local-match-"+row.move,row.role,row.move,"inside-to-inside");
    receiptLinks.get("namespace-inside")?.delete([row.role,row.move,"inside-to-inside"].join("/"));
  }
  for(const role of ["builtin.nameOf.0.0","lexical.geometry","semantic.element","semantic.source","module.moduleSource"])
    add("single-self-name",role,"single","inside-to-inside");
  for(const mode of ["module","root"])expect(executed.has(["self-input",mode,""].join("/"))).toBe(true);
  for(const mode of ["module","root"])expect(executed.has(["self-provenance",mode,""].join("/"))).toBe(true);
  add("single-self-provenance","builtin.sourceName.0.0","single","inside-to-inside");
  for(const proof of localBuiltinCases){
    expect(executed.has(["builtin-local-binder",proof.id,""].join("/")),proof.id).toBe(true);
    for(const role of proof.roles)if(localBuiltinRoles.has(role))add("single-builtin-local-binder",role,"single","inside-to-inside");
  }
  for(const role of ["scalar.geometryProperty.geometry-owner","typed.geometryProperty.geometry-owner"]){
    add("single-self-input",role,"single","inside-to-inside");
    add("namespace-builtin-geometry",role,"namespace","inside-to-inside");
  }
  for(const move of ["single","namespace"])expect(executed.has(["local-match-"+move,"optional",""].join("/"))).toBe(true);
  for(const move of ["single","namespace"])add("local-match-parameter-"+move,"module.moduleParameter",move,"inside-to-outside");
  for(const mode of ["module","root"])expect(executed.has(["single-inside",mode,""].join("/"))).toBe(true);
  for(const role of moveSingleInternalRoles)add("single-inside",role,"single","inside-to-inside");
  for(const [fixture,roles] of moveStructuredInboundReceipts){
    if(fixture==="module-argument-export"){
      for(const mode of ["whole","compound"])expect(executed.has(["module-arg-export",mode,""].join("/"))).toBe(true);
    }else{
      expect(executed.has(["structured-root",fixture,""].join("/"))).toBe(true);
      if(fixture!=="explicit-set-style-layout")expect(executed.has(["structured-module",fixture,""].join("/"))).toBe(true);
    }
    for(const role of roles)add("structured-inbound",role,"single","outside-to-inside");
  }
  for(const [fixture,roles] of mixedOutboundRoles)for(const move of ["single","namespace"]){
    expect(executed.has(["mixed-out-"+move,fixture,""].join("/")),fixture+"/"+move).toBe(true);
    for(const role of roles)add("mixed-out-"+move,role,move,"inside-to-outside");
  }
  // The structured fixture supersedes the construction role receipt where
  // both prove the same exact link; the tests for both still ran above.
  for(const link of receiptLinks.get("structured-inbound")??[])receiptLinks.get("construction-inbound-single")?.delete(link);
  expect(()=>verifyMoveReaderLedger(inventory,stage34ConstructionReaderRows,receiptLinks)).not.toThrow();
  const downgrade=stage34ConstructionReaderRows.map(row=>row.id==="argument.point.coordinate.x"?{...row,dispositions:{...row.dispositions,
    single:{...row.dispositions.single,"inside-to-outside":{status:"not-applicable" as const,reason:"Wrong downgrade"}}}}:row);
  expect(()=>verifyMoveReaderLedger(inventory,downgrade,receiptLinks)).toThrow("Unclaimed/mismatched move reader proof argument.point.coordinate.x/single/inside-to-outside");
});

const structuredRootCases=[
  {id:"scalar-control",lines:["const Values:number[]=[P#x,P#input#x+3]","const Index:number=P#x","const Picked:number=Values[Index]",
    "const Optional:number?=P#x","const Matched:number=match Optional { none => P#input#x some Bound => Bound+P#x }",
    "const Result:number=if(P#x==0){(-P#input#x+Picked)}else{Matched}","point Shift=offset(from:P,dx:Result+P#input#x,dy:Picked+P#x)"]},
  {id:"record-values",lines:["record Pack(value:number,label:string)",
    'const Data:Pack=Pack(value:P#x+3,label:"caption")',
    "const Count:number=Data.value+P#x","const Maybe:Pack?=Data","const Label:string?=Maybe?.label",
    "point Reader=coordinate(x:Count,y:P#x)"]},
  {id:"explicit-set-style-layout",lines:["layer Draft","style Ink {","width:2px","}",
    "line Edge=segment(start:P,end:(20,0))","group Piece=[P,Edge]","group All=[Piece]","apply All(layer:Draft,style:Ink)",
    "layout Page {","place All(at:(0,0))","}","print PrintResult(layout:Page,layers:[Draft],paper:a4,overlap:0)",
    "svg SvgResult(layout:Page,layers:[Draft],margin:0)"]}
] as const;
it.each(structuredRootCases)("#2946 structured root reader $id",({id,lines})=>{
  const raw=["nui 1","namespace Dest {","}","point P=coordinate(x:0,y:0)",...lines,""].join("\n");
  const source={normalizedSource:raw,sourceRevision:31},preparsed=parseDslSnapshot(source,true);
  const compiled=compileDslDocument(raw,{preparsed,stagedRootScalarReferenceRoles:true,sourceRevision:31,
    assignedStatementIds:new Map(preparsed.statements.map((_,i)=>[i,"move-structured:"+i]))});
  expect(compiled.diagnostics.filter(row=>row.severity==="error"),id).toEqual([]);
  const target=queryMoveElementSource(source,compiled,raw.indexOf("point P")+6)!;expect(target).not.toBeNull();
  const dest=queryMoveElementDestinations(compiled,target).find(row=>row.path.join("::")==="Dest")!;expect(dest).toBeDefined();
  const refusal:string[]=[];const plan=planMoveElementReferenceProof(source,compiled,target,dest.id,reason=>refusal.push(reason));
  if(id!=="explicit-set-style-layout"){
    // Existing ordinary root move deliberately excludes ordered programs.
    expect(compiled.bindingVersions?.requiresExecutionOrdering).toBe(true);
    expect(refusal).toEqual(["dependent-operation"]);expect(plan).toBeNull();receipt("structured-root",id);return;
  }
  const expected=["nui 1","namespace Dest {","  point P=coordinate(x:0,y:0)","}",
    ...lines.map(line=>line.replace(/\bP\b/g,"::Dest::P").replace(/:\s*::/g,": ::")),""].join("\n");
  expect(refusal,id).toEqual([]);expect(plan?.candidateSource.normalizedSource,id).toBe(expected);
  receipt("structured-root",id);
});

it("#2946 matches independent same-line occurrences without capturing the untouched shadow declaration",()=>{
  const raw=["nui 1","namespace Dest {","}","point P=coordinate(x:3,y:4)","namespace Shadow {",
    "point P=coordinate(x:7,y:8)","point Reader=coordinate(x: ::P#input#x+P#input#x,y: ::P#y+P#y)","}",""].join("\n");
  const source={normalizedSource:raw,sourceRevision:31},preparsed=parseDslSnapshot(source,true);
  const compiled=compileDslDocument(raw,{preparsed,stagedRootScalarReferenceRoles:true,sourceRevision:31,
    assignedStatementIds:new Map(preparsed.statements.map((_,i)=>[i,"move-shadow:"+i]))});
  expect(compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  const target=queryMoveElementSource(source,compiled,raw.indexOf("point P")+6)!;
  const dest=queryMoveElementDestinations(compiled,target).find(row=>row.path.join("::")==="Dest")!;
  const plan=planMoveElementReferenceProof(source,compiled,target,dest.id);
  expect(plan?.candidateSource.normalizedSource).toBe(["nui 1","namespace Dest {","  point P=coordinate(x:3,y:4)","}","namespace Shadow {",
    "point P=coordinate(x:7,y:8)","point Reader=coordinate(x: ::Dest::P#input#x+P#input#x,y: ::Dest::P#y+P#y)","}",""].join("\n"));
});

it.each(structuredRootCases.filter(row=>row.id!=="explicit-set-style-layout"))("#2946 structured Module reader $id",async({id,lines})=>{
  const definitions=lines.filter(line=>line.startsWith("record "));
  const body=lines.filter(line=>!line.startsWith("record "));
  const head=["nui 1",...definitions,"module Pattern(X:number) {","  namespace Dest {"];
  const end=["}","instance One=Pattern(X:1)","instance Two=Pattern(X:10)",""];
  const raw=[...head,"  }","  point P=coordinate(x:0,y:0)",...body.map(line=>"  "+line),...end].join("\n");
  const {source,compiled}=await compileModule(raw);
  const target=queryMoveElementSource(source,compiled,raw.indexOf("point P")+6)!;expect(target).not.toBeNull();
  const dest=queryMoveElementDestinations(compiled,target).find(row=>row.path.join("::")==="Dest")!;expect(dest).toBeDefined();
  const refusal:string[]=[];const plan=planMoveElementReferenceProof(source,compiled,target,dest.id,reason=>refusal.push(reason));
  const expected=[...head,"    point P=coordinate(x:0,y:0)","  }",...body.map(line=>"  "+line.replace(/\bP\b/g,"Dest::P")),...end].join("\n");
  expect(refusal,id).toEqual([]);expect(plan?.candidateSource.normalizedSource,id).toBe(expected);
  expect(target.runtimeElementIds).toHaveLength(2);
  receipt("structured-module",id);
});

const unrelatedReaderCases=moveUnrelatedReaderFixtures;
const unrelatedMoves=unrelatedReaderCases.flatMap(proof=>["single","namespace"].map(move=>({proof,move})));
it.each(unrelatedMoves)("#2946 unrelated authored roles $proof.id / $move",async({proof,move})=>{
  const outside=[proof.base??identifierConstructionBase,proof.source].join("\n").trimEnd();
  const head=[outside,"module MoveWitness() {","  point MoveWitnessBase=coordinate(x:17,y:19)","  namespace MoveWitnessDest {",
    "    point MoveWitnessOther=coordinate(x:100,y:100)"];
  const end=["}","instance MoveWitnessOne=MoveWitness()","instance MoveWitnessTwo=MoveWitness()",""];
  const raw=[...head,"  }","  namespace MoveWitnessOrigin {","    point MoveWitnessPoint=offset(from:MoveWitnessBase,dx:2,dy:0)","  }",...end].join("\n");
  const {source,compiled}=await compileModule(raw);
  const caret=move==="single"?raw.indexOf("point MoveWitnessPoint")+6:raw.indexOf("namespace MoveWitnessOrigin")+10;
  const target=queryMoveElementSource(source,compiled,caret);expect(target,proof.id).not.toBeNull();
  const dest=queryMoveElementDestinations(compiled,target!).find(row=>row.path.join("::")==="MoveWitnessDest");expect(dest).toBeDefined();
  const refusal:string[]=[];const plan=planMoveElementReferenceProof(source,compiled,target!,dest!.id,reason=>refusal.push(reason));
  const expected=move==="single"?[...head,"    point MoveWitnessPoint=offset(from:MoveWitnessBase,dx:2,dy:0)","  }","  namespace MoveWitnessOrigin {","  }",...end].join("\n"):
    [...head,"    namespace MoveWitnessOrigin {","      point MoveWitnessPoint=offset(from:MoveWitnessBase,dx:2,dy:0)","    }","  }",...end].join("\n");
  expect(refusal,`${proof.id}/${move}`).toEqual([]);expect(plan?.candidateSource.normalizedSource,`${proof.id}/${move}`).toBe(expected);
  receipt("unrelated-"+move,proof.id);
});

const insideNamespaceCases=moveInsideNamespaceFixtures;
it.each(insideNamespaceCases)("#2946 internal namespace reader $id",async({id,source:authored})=>{
  const base=identifierConstructionBase.split("\n").slice(1);
  const local=base.filter(line=>/^(point|line) /.test(line));
  // Curves/arcs cannot be inside the existing movable static subtree; the
  // fixture keeps these providers outside while local point/line names shadow
  // the outer ones. Moving the subtree must not change either binding.
  const head=["nui 1","module Pattern(X:number) {",...base.map(line=>"  "+line),"  namespace Dest {","    point Marker=coordinate(x:80,y:80)"];
  const end=["}","instance One=Pattern(X:1)","instance Two=Pattern(X:10)",""];
  const raw=[...head,"  }","  namespace Moved {",...local.map(line=>"    "+line),"    "+authored,"  }",...end].join("\n");
  const {source,compiled}=await compileModule(raw);
  const target=queryMoveElementSource(source,compiled,raw.indexOf("namespace Moved")+10)!;expect(target).not.toBeNull();
  const dest=queryMoveElementDestinations(compiled,target).find(row=>row.path.join("::")==="Dest")!;expect(dest).toBeDefined();
  const refusal:string[]=[];const plan=planMoveElementReferenceProof(source,compiled,target,dest.id,reason=>refusal.push(reason));
  const expected=[...head,"    namespace Moved {",...local.map(line=>"      "+line),"      "+authored,"    }","  }",...end].join("\n");
  expect(refusal,id).toEqual([]);expect(plan?.candidateSource.normalizedSource,id).toBe(expected);
  expect(target.runtimeElementIds).toHaveLength(2*(local.length+1));
  receipt("namespace-inside",id);
});

it.each([false,true])("#2946 preserves a moved curve's own local argument readers (Module=%s)",async module=>{
  const declaration="curve Bend=bezier(start:A,end:B,startAngle:30,startLength:5,endAngle:.startAngle,endLength:.startLength)";
  const head=["nui 1",...(module?["module Pattern() {"]:[]),"point A=coordinate(x:0,y:0)","point B=coordinate(x:20,y:0)","namespace Origin {"];
  const end=["}",...(module?["}","instance One=Pattern()","instance Two=Pattern()"]:[]),""];
  const raw=[...head,declaration,"}","namespace Dest {",...end].join("\n");
  const source={normalizedSource:raw,sourceRevision:31};
  const pre=parseDslSnapshot(source,true);
  const compiled=module?(await compileModule(raw)).compiled:compileDslDocument(raw,{preparsed:pre,sourceRevision:31,stagedRootScalarReferenceRoles:true,
    assignedStatementIds:new Map(pre.statements.map((_,index)=>[index,"move-local:"+index]))});
  expect(compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  const target=queryMoveElementSource(source,compiled,raw.indexOf("Bend"))!;expect(target).not.toBeNull();
  const dest=queryMoveElementDestinations(compiled,target).find(row=>row.path.join("::")==="Dest")!;expect(dest).toBeDefined();
  const refusal:string[]=[];const plan=planMoveElementReferenceProof(source,compiled,target,dest.id,reason=>refusal.push(reason));
  expect(refusal).toEqual([]);expect(plan?.candidateSource.normalizedSource).toBe([...head,"}","namespace Dest {","  "+declaration,...end].join("\n"));
  receipt("single-inside",module?"module":"root");
});

it.each(["whole","compound"] as const)("#2946 Module public/export and supplied argument reader %s",async mode=>{
  const arg=mode==="whole"?"Origin::P":"Origin::P+(1,0)";
  const raw=["nui 1","module Reader(Base:point) {","point Out=offset(from:Base,dx:2,dy:0)","export { Result: Out }","}",
    "module Pattern(X:number) {","namespace Origin {","point P=coordinate(x:X,y:2)","}",`instance Child=Reader(Base: ${arg})`,
    "export { Public: Origin::P }","}","instance One=Pattern(X:1)","instance Two=Pattern(X:20)",""].join("\n");
  const {source,compiled}=await compileModule(raw);
  const target=queryMoveElementSource(source,compiled,raw.indexOf("point P")+6)!;expect(target).not.toBeNull();
  const refusal:{reason:string;detail?:unknown}[]=[];
  const plan=planMoveElementReferenceProof(source,compiled,target,null,(reason,detail)=>refusal.push({reason,detail}));
  if(mode==="compound"){
    expect(plan).toBeNull();expect(refusal[0]?.reason).toBe("reference");
    expect(refusal[0]?.detail).toMatchObject({kind:"compound-point-argument",label:"Base"});receipt("module-arg-export",mode);return;
  }
  expect(refusal).toEqual([]);
  expect(plan?.candidateSource.normalizedSource).toBe(raw.replace("point P=coordinate(x:X,y:2)\n}","}\n  point P=coordinate(x:X,y:2)")
    .replace("Base: Origin::P","Base: P").replace("Public: Origin::P","Public: P"));
  expect(target.runtimeElementIds).toHaveLength(2);
  receipt("module-arg-export",mode);
});

// Independently authored builtin signatures inside a movable drawing, rather
// than only in a const consumer outside the moved range.
it.each(builtinDrawingCases)("#2946 builtin in moved drawing $id",async({id,source:authored})=>{
  const base=identifierConstructionBase.split("\n").slice(1),head=["nui 1","module Pattern() {","  namespace Origin {",
    ...base.map(line=>"    "+line)],end=["  }","}","instance One=Pattern()","instance Two=Pattern()",""];
  const raw=[...head,"    "+authored,"  }","  namespace Dest {",...end].join("\n");
  const {source,compiled}=await compileModule(raw);
  const target=queryMoveElementSource(source,compiled,raw.indexOf("Result"))!;
  expect(target,id).not.toBeNull();
  const dest=queryMoveElementDestinations(compiled,target).find(row=>row.path.join("::")==="Dest")!;
  expect(dest,id).toBeDefined();
  const refusal:string[]=[];
  const plan=planMoveElementReferenceProof(source,compiled,target,dest.id,reason=>refusal.push(reason));
  const expected=[...head,"  }","  namespace Dest {","    "+authored.replace(names,name=>"Origin::"+name),...end].join("\n");
  expect(refusal,id).toEqual([]);
  expect(plan?.candidateSource.normalizedSource,id).toBe(expected);
  receipt("builtin-drawing-out",id);
});

it.each(builtinDrawingCases)("#2946 builtin in moved namespace $id",async({id,source:authored})=>{
  const base=identifierConstructionBase.split("\n").slice(1),body=base.map(line=>"  "+line),shadow=base.map(line=>"    "+line);
  const head=["nui 1","module Pattern() {",...body,"  namespace Dest {",...shadow];
  const end=["}","instance One=Pattern()","instance Two=Pattern()",""];
  const raw=[...head,"  }","  namespace Moved {","    "+authored,"  }",...end].join("\n");
  const {source,compiled}=await compileModule(raw);
  const target=queryMoveElementSource(source,compiled,raw.indexOf("namespace Moved")+10)!;expect(target,id).not.toBeNull();
  const dest=queryMoveElementDestinations(compiled,target).find(row=>row.path.join("::")==="Dest")!;expect(dest,id).toBeDefined();
  const refusal:string[]=[];
  const plan=planMoveElementReferenceProof(source,compiled,target,dest.id,reason=>refusal.push(reason));
  const expected=[...head,"    namespace Moved {","      "+authored.replace(names,name=>"::"+name).replace(/:\s*::/g,": ::"),"    }","  }",...end].join("\n");
  expect(refusal,id).toEqual([]);expect(plan?.candidateSource.normalizedSource,id).toBe(expected);
  receipt("builtin-namespace-out",id);
});
it.each(builtinNumericInbound.flatMap(proof=>["single","namespace"].map(move=>({proof,move}))))(
  "#2946 builtin numeric reader of moved P $proof.id / $move",async({proof,move})=>{
  const base=identifierConstructionBase.split("\n").slice(1),targetLine=base.find(line=>line.startsWith("point P="))!;
  const index=base.indexOf(targetLine),tail=[...base.slice(index+1),proof.source],head=["nui 1","module Pattern() {",...base.slice(0,index).map(line=>"  "+line),"  namespace Dest {"];
  const end=["}","instance One=Pattern()","instance Two=Pattern()",""];
  const external=(line:string,path:string)=>line.replace(/\bP\b/g,path);
  const raw=move==="single"?[...head,"  }","  "+targetLine,...tail.map(line=>"  "+line),...end].join("\n"):
    [...head,"  }","  namespace Moved {","    "+targetLine,"  }",...tail.map(line=>"  "+external(line,"Moved::P")),...end].join("\n");
  const {source,compiled}=await compileModule(raw);
  const caret=move==="single"?raw.indexOf("point P")+6:raw.indexOf("namespace Moved")+10;
  const target=queryMoveElementSource(source,compiled,caret)!;expect(target).not.toBeNull();
  const dest=queryMoveElementDestinations(compiled,target).find(row=>row.path.join("::")==="Dest")!;expect(dest).toBeDefined();
  const refusal:string[]=[];const plan=planMoveElementReferenceProof(source,compiled,target,dest.id,reason=>refusal.push(reason));
  const expected=move==="single"?[...head,"    "+targetLine,"  }",...tail.map(line=>"  "+external(line,"Dest::P")),...end].join("\n"):
    [...head,"    namespace Moved {","      "+targetLine,"    }","  }",...tail.map(line=>"  "+external(line,"Dest::Moved::P")),...end].join("\n");
  expect(refusal,proof.id).toEqual([]);expect(plan?.candidateSource.normalizedSource,proof.id).toBe(expected);
  receipt("builtin-numeric-in-"+move,proof.id);
});

it.each(builtinDrawingCases)("#2946 builtin in moved root drawing $id",({id,source:authored})=>{
  const base=identifierConstructionBase.split("\n").slice(1).map(line=>"  "+line);
  const head=["nui 1","namespace Origin {",...base],end=["}",""];
  const raw=[...head,"  "+authored,"}","namespace Dest {",...end].join("\n");
  const source={normalizedSource:raw,sourceRevision:31},preparsed=parseDslSnapshot(source,true);
  const compiled=compileDslDocument(raw,{preparsed,sourceRevision:31,stagedRootScalarReferenceRoles:true,
    assignedStatementIds:new Map(preparsed.statements.map((_,i)=>[i,"move-builtin:"+i]))});
  expect(compiled.diagnostics.filter(row=>row.severity==="error"),id).toEqual([]);
  const target=queryMoveElementSource(source,compiled,raw.indexOf("Result"))!;expect(target,id).not.toBeNull();
  const dest=queryMoveElementDestinations(compiled,target).find(row=>row.path.join("::")==="Dest")!;expect(dest,id).toBeDefined();
  const refusal:string[]=[];const plan=planMoveElementReferenceProof(source,compiled,target,dest.id,reason=>refusal.push(reason));
  expect(refusal,id).toEqual([]);
  expect(plan?.candidateSource.normalizedSource,id).toBe([...head,"}","namespace Dest {","  "+authored.replace(names,name=>"::Origin::"+name).replace(/:\s*::/g,": ::"),...end].join("\n"));
  receipt("builtin-root-out",id);
});

it.each(["single","namespace"] as const)("#2946 owns a local optional match binder during a move: %s",async move=>{
  const drawing="point Reader=coordinate(x:match Optional { none => P#x some Bound => Bound+P#x },y:P#input#x)";
  const head=["nui 1","module Pattern(Optional:number?) {","  point P=coordinate(x:2,y:3)","  namespace Dest {",
    "    point P=coordinate(x:20,y:30)"];
  const end=["}","instance One=Pattern(Optional:1)","instance Two=Pattern(Optional:2)",""];
  const raw=[...head,"  }","  namespace Moved {","    "+drawing,"  }",...end].join("\n");
  const {source,compiled}=await compileModule(raw);
  const target=queryMoveElementSource(source,compiled,move==="single"?raw.indexOf("point Reader")+6:raw.indexOf("namespace Moved")+10)!;
  expect(target).not.toBeNull();
  const dest=queryMoveElementDestinations(compiled,target).find(row=>row.path.join("::")==="Dest")!;expect(dest).toBeDefined();
  const refusal:string[]=[];
  const plan=planMoveElementReferenceProof(source,compiled,target,dest.id,reason=>refusal.push(reason));
  const moved=drawing.replace(/\bP\b/g,"::P").replace(/:\s*::/g,": ::");
  const expected=move==="single"?[...head,"    "+moved,"  }","  namespace Moved {","  }",...end].join("\n"):
    [...head,"    namespace Moved {","      "+moved,"    }","  }",...end].join("\n");
  expect(refusal).toEqual([]);expect(plan?.candidateSource.normalizedSource).toBe(expected);
  receipt("local-match-"+move,"optional");
});

it.each(nonordinaryInbound.flatMap(item=>["single","namespace"].map(move=>({...item,move}))))(
  "#2946 nonordinary consumer $proof.id / $name / $move",async({proof,name,move})=>{
  const base=identifierConstructionBase.split("\n").slice(1),index=base.findIndex(line=>new RegExp(`^(?:point|line|curve|arc) ${name}=`).test(line));
  const targetLine=base[index]!,tail=[...base.slice(index+1),proof.source],head=["nui 1","module Pattern() {",...base.slice(0,index).map(line=>"  "+line),"  namespace Dest {"];
  const end=["}","instance One=Pattern()","instance Two=Pattern()",""];
  const external=(line:string,path:string)=>line.replace(new RegExp(`\\b${name}\\b`,"g"),path);
  const raw=move==="single"?[...head,"  }","  "+targetLine,...tail.map(line=>"  "+line),...end].join("\n"):
    [...head,"  }","  namespace Moved {","    "+targetLine,"  }",...tail.map(line=>"  "+external(line,"Moved::"+name)),...end].join("\n");
  const {source,compiled}=await compileModule(raw);
  const caret=move==="single"?raw.indexOf(targetLine)+targetLine.indexOf(name):raw.indexOf("namespace Moved")+10;
  const target=queryMoveElementSource(source,compiled,caret);expect(target).not.toBeNull();
  const dest=queryMoveElementDestinations(compiled,target!).find(row=>row.path.join("::")==="Dest")!;
  const refusal:string[]=[];const plan=planMoveElementReferenceProof(source,compiled,target!,dest?.id??null,reason=>refusal.push(reason));
  // These existing nonordinary producers do not acquire a new move
  // admission. The one existing exception is rewriting an extract's whole
  // source path for a single ordinary Module line.
  if(proof.id==="generated.extract"&&name==="Edge"&&move==="single"){
    expect(refusal).toEqual([]);expect(plan?.candidateSource.normalizedSource).toBe(
      [...head,"    "+targetLine,"  }",...tail.map(line=>"  "+external(line,"Dest::"+name)),...end].join("\n"));
  }else{
    expect(plan).toBeNull();
    expect(refusal[0]).toMatch(/^(dependent-operation|reference|module-execution)$/u);
  }
  receipt("nonordinary-in-"+move,proof.id,name);
});

const scalarOutgoingFixtures=[
  {id:"control",body:["const Flag:boolean=true","const Optional:number?=7","const Values:number[]=[3,5,7]","const Index:number=1",
    "point P=coordinate(x:2,y:3)"],
    drawing:"point Result=coordinate(x:if(Flag){(-Values[Index]+P#input#x)}else{match Optional { none => P#x some Bound => Bound+P#y }},y:Values[Index])",
    tokens:/\b(?:Flag|Optional|Values|Index|P)\b/g},
  {id:"record",body:['const Data:Pack=Pack(values:[2,3],label:"caption")',"const Maybe:Pack?=Data","const Index:number=1","point P=coordinate(x:2,y:3)"],
    drawing:'text Result=label(text:(Maybe?.label ?? "unknown"),anchor:P,size:Data.width,angleDeg:Index)',
    tokens:/\b(?:Maybe|Data|P|Index)\b/g},
  {id:"public",body:["instance Child=Provider()","point P=coordinate(x:2,y:3)"],
    drawing:"point Result=offset(from:Child.Public,dx:Child.Width,dy:P#x)",
    tokens:/\b(?:Child|P)\b/g},
  {id:"style-layer",body:["layer Draft","style Ink {","width:2px","}","point P=coordinate(x:2,y:3)"],
    drawing:"line Result[Ink] in Draft=segment(start:P,end:(20,0))",
    tokens:/\bP\b/g}
] as const;
it.each(scalarOutgoingFixtures.flatMap(fixture=>["single","namespace"].map(move=>({fixture,move}))))(
  "#2946 mixed outgoing reference roles $fixture.id / $move",async({fixture,move})=>{
  const definitions=["nui 1","record Pack(values:number[],label:string,width:number=3)","module Provider() {","point Out=coordinate(x:8,y:9)",
    "const N:number=2","export { Public:Out, Width:N }","}","module Pattern() {"];
  const head=[...definitions,...(fixture.id==="style-layer"?fixture.body.slice(0,4).map(line=>"  "+line):[]),"  namespace Origin {",...(fixture.id==="style-layer"?fixture.body.slice(4):fixture.body).map(line=>"    "+line)];
  const end=["  }","}","instance One=Pattern()","instance Two=Pattern()",""];
  const raw=move==="single"?[...head,"    "+fixture.drawing,"  }","  namespace Dest {",...end].join("\n"):
    [...head,"  }","  namespace Dest {","  }","  namespace Moved {","    "+fixture.drawing.replace(fixture.tokens,label=>"Origin::"+label),"  }",...end.slice(1)].join("\n");
  const {source,compiled}=await compileModule(raw);
  const target=queryMoveElementSource(source,compiled,move==="single"?raw.indexOf("Result"):raw.indexOf("namespace Moved")+10)!;
  expect(target).not.toBeNull();
  const dest=queryMoveElementDestinations(compiled,target).find(row=>row.path.join("::")==="Dest")!;expect(dest).toBeDefined();
  const refusal:string[]=[];const plan=planMoveElementReferenceProof(source,compiled,target,dest.id,reason=>refusal.push(reason));
  const authored=fixture.drawing.replace(fixture.tokens,label=>"Origin::"+label);
  const expected=move==="single"?[...head,"  }","  namespace Dest {","    "+authored,...end].join("\n"):
    [...head,"  }","  namespace Dest {","    namespace Moved {","      "+authored,"    }","  }",...end.slice(1)].join("\n");
  expect(refusal,fixture.id).toEqual([]);expect(plan?.candidateSource.normalizedSource,fixture.id).toBe(expected);
  receipt("mixed-out-"+move,fixture.id);
});

it.each([false,true])("#2946 named drawing can read its own static name (Module=%s)",async module=>{
  const head=["nui 1",...(module?["module Pattern() {"]:[]),"namespace Origin {"];
  const declaration='text Result=label(text:nameOf(Result),anchor:(0,0),size:3)';
  const end=["}",...(module?["}","instance One=Pattern()","instance Two=Pattern()"]:[]),""];
  const raw=[...head,"  "+declaration,"}","namespace Dest {",...end].join("\n");
  const source={normalizedSource:raw,sourceRevision:31},preparsed=parseDslSnapshot(source,true);
  const compiled=module?(await compileModule(raw)).compiled:compileDslDocument(raw,{preparsed,sourceRevision:31,stagedRootScalarReferenceRoles:true,
    assignedStatementIds:new Map(preparsed.statements.map((_,i)=>[i,"move-name:"+i]))});
  expect(compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  const target=queryMoveElementSource(source,compiled,raw.indexOf("Result"))!;expect(target).not.toBeNull();
  const dest=queryMoveElementDestinations(compiled,target).find(row=>row.path.join("::")==="Dest")!;
  const refusal:string[]=[];const plan=planMoveElementReferenceProof(source,compiled,target,dest.id,reason=>refusal.push(reason));
  expect(refusal).toEqual([]);expect(plan?.candidateSource.normalizedSource).toBe([...head,"}","namespace Dest {","  "+declaration,...end].join("\n"));
  receipt("self-name",module?"module":"root");
});

// All authored numeric positions with an independently supplied peer can
// read that earlier local slot. Reorder only the test fixture's named
// arguments where necessary; the operation itself must leave them intact.
const localNumericCases=cases.flatMap(proof=>{
  const plain=proof.source.split("intermediates:")[0]!;
  const numeric=[...plain.matchAll(/\b([A-Za-z][A-Za-z0-9]*):N\b/g)];
  if(numeric.length<2)return [];
  return numeric.map((target,index)=>{
    const other=numeric[index===0?1:0]!,label=target[1]!,peer=other[1]!;
    let authored=proof.source;
    if(index===0){
      // Swap the two independently named argument tokens, no commas or
      // other nested arguments need to be regenerated.
      const a=target.index!,b=other.index!;
      authored=authored.slice(0,a)+other[0]+authored.slice(a+target[0].length,b)+target[0]+authored.slice(b+other[0].length);
    }
    authored=authored.replace(new RegExp(`\\b${label}:N\\b`),`${label}:.${peer}`);
    return {id:proof.id,label,peer,authored};
  });
});
it.each(localNumericCases.flatMap(fixture=>["single","namespace"].map(move=>({fixture,move}))))(
  "#2946 local numeric slot $fixture.id / $fixture.label / $move",async({fixture,move})=>{
  const {id,label,authored}=fixture;
  const base=identifierConstructionBase.split("\n").slice(1),head=["nui 1","module Pattern() {",...base.map(line=>"  "+line),
    "  namespace Dest {"],end=["}","instance One=Pattern()","instance Two=Pattern()",""];
  const raw=[...head,"  }","  namespace Moved {","    "+authored,"  }",...end].join("\n");
  const {source,compiled}=await compileModule(raw);
  const target=queryMoveElementSource(source,compiled,move==="single"?raw.indexOf("Result"):raw.indexOf("namespace Moved")+10);
  if(move==="namespace"&&!/^(point|line|text) Result=/u.test(authored)){expect(target).toBeNull();receipt("local-slot-"+move,id,label);return;}
  expect(target).not.toBeNull();
  const dest=queryMoveElementDestinations(compiled,target!).find(row=>row.path.join("::")==="Dest")!;
  const refusal:string[]=[];const plan=planMoveElementReferenceProof(source,compiled,target!,dest.id,reason=>refusal.push(reason));
  const expected=move==="single"?[...head,"    "+authored,"  }","  namespace Moved {","  }",...end].join("\n"):
    [...head,"    namespace Moved {","      "+authored,"    }","  }",...end].join("\n");
  expect(refusal,authored).toEqual([]);expect(plan?.candidateSource.normalizedSource,authored).toBe(expected);
  receipt("local-slot-"+move,id,label);
});

it.each(builtinInternalCases)("#2946 builtin reads internal geometry of moved namespace $id",async({id,source:authored})=>{
  const base=identifierConstructionBase.split("\n").slice(1),local=base.filter(line=>/^(point|line) /u.test(line));
  const head=["nui 1","module Pattern() {",...base.map(line=>"  "+line),"  namespace Dest {"];
  const end=["}","instance One=Pattern()","instance Two=Pattern()",""];
  const raw=[...head,"  }","  namespace Moved {",...local.map(line=>"    "+line),"    "+authored,"  }",...end].join("\n");
  const {source,compiled}=await compileModule(raw);
  const target=queryMoveElementSource(source,compiled,raw.indexOf("namespace Moved")+10)!;expect(target).not.toBeNull();
  const dest=queryMoveElementDestinations(compiled,target).find(row=>row.path.join("::")==="Dest")!;
  const refusal:string[]=[];const plan=planMoveElementReferenceProof(source,compiled,target,dest.id,reason=>refusal.push(reason));
  expect(refusal,id).toEqual([]);expect(plan?.candidateSource.normalizedSource,id).toBe([...head,"    namespace Moved {",
    ...local.map(line=>"      "+line),"      "+authored,"    }","  }",...end].join("\n"));
  receipt("builtin-internal",id);
});

it.each(localMatchDrawingCases.flatMap(proof=>["single","namespace"].map(move=>({proof,move}))))(
  "#2946 local binder reader in ordinary construction $proof.id / $move",async({proof,move})=>{
  const base=identifierConstructionBase.split("\n").slice(1),head=["nui 1","module Pattern(Optional:number?) {",
    ...base.map(line=>"  "+line),"  namespace Dest {"],end=["}","instance One=Pattern(Optional:2)","instance Two=Pattern(Optional:3)",""];
  const raw=[...head,"  }","  namespace Moved {","    "+proof.source,"  }",...end].join("\n");
  const {source,compiled}=await compileModule(raw);
  const target=queryMoveElementSource(source,compiled,move==="single"?raw.indexOf("Result"):raw.indexOf("namespace Moved")+10);
  if(move==="namespace"&&!/^(point|line|text) Result=/u.test(proof.source)){expect(target).toBeNull();receipt("local-match-drawing-"+move,proof.id);return;}
  expect(target).not.toBeNull();
  const dest=queryMoveElementDestinations(compiled,target!).find(row=>row.path.join("::")==="Dest")!;
  const refusal:string[]=[];const plan=planMoveElementReferenceProof(source,compiled,target!,dest.id,reason=>refusal.push(reason));
  const expected=move==="single"?[...head,"    "+proof.source,"  }","  namespace Moved {","  }",...end].join("\n"):
    [...head,"    namespace Moved {","      "+proof.source,"    }","  }",...end].join("\n");
  expect(refusal,proof.id).toEqual([]);expect(plan?.candidateSource.normalizedSource,proof.id).toBe(expected);
  receipt("local-match-drawing-"+move,proof.id);
});

it.each([false,true])("#2946 absolute self authored input reads (Module=%s)",async module=>{
  const head=["nui 1",...(module?["module Pattern() {"]:[]),"namespace Origin {"];
  const declaration="point Result=coordinate(x:2,y:Result#input#x)";
  const end=["}",...(module?["}","instance One=Pattern()","instance Two=Pattern()"]:[]),""];
  const raw=[...head,"  "+declaration,"}","namespace Dest {",...end].join("\n");
  const source={normalizedSource:raw,sourceRevision:31},preparsed=parseDslSnapshot(source,true);
  const compiled=module?(await compileModule(raw)).compiled:compileDslDocument(raw,{preparsed,sourceRevision:31,stagedRootScalarReferenceRoles:true,
    assignedStatementIds:new Map(preparsed.statements.map((_,i)=>[i,"move-self-input:"+i]))});
  expect(compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  const target=queryMoveElementSource(source,compiled,raw.indexOf("Result"))!;expect(target).not.toBeNull();
  const dest=queryMoveElementDestinations(compiled,target).find(row=>row.path.join("::")==="Dest")!;
  const refusal:string[]=[];const plan=planMoveElementReferenceProof(source,compiled,target,dest.id,reason=>refusal.push(reason));
  expect(refusal).toEqual([]);expect(plan?.candidateSource.normalizedSource).toBe([...head,"}","namespace Dest {","  "+declaration,...end].join("\n"));
  receipt("self-input",module?"module":"root");
});

it.each(localBuiltinCases)("#2946 local binder inside builtin arguments $id",async({id,source:authored})=>{
  const base=identifierConstructionBase.split("\n").slice(1),head=["nui 1","module Pattern(Optional:number?) {",...base.map(line=>"  "+line),
    "  namespace Dest {"],end=["}","instance One=Pattern(Optional:2)","instance Two=Pattern(Optional:3)",""];
  const raw=[...head,"  }","  namespace Moved {","    "+authored,"  }",...end].join("\n");
  const {source,compiled}=await compileModule(raw);
  const target=queryMoveElementSource(source,compiled,raw.indexOf("Result"))!;expect(target).not.toBeNull();
  const dest=queryMoveElementDestinations(compiled,target).find(row=>row.path.join("::")==="Dest")!;
  const refusal:string[]=[];const plan=planMoveElementReferenceProof(source,compiled,target,dest.id,reason=>refusal.push(reason));
  expect(refusal,id).toEqual([]);expect(plan?.candidateSource.normalizedSource,id).toBe([...head,"    "+authored,"  }","  namespace Moved {","  }",...end].join("\n"));
  receipt("builtin-local-binder",id);
});
it.each([false,true])("#2946 self input provenance reader (Module=%s)",async module=>{
  const head=["nui 1",...(module?["module Pattern() {"]:[]),"const Size:number=3","namespace Origin {"];
  const declaration='text Result=label(text:(sourceName(Result#input#size) ?? ""),anchor:(0,0),size:Size)';
  const end=["}",...(module?["}","instance One=Pattern()","instance Two=Pattern()"]:[]),""];
  const raw=[...head,"  "+declaration,"}","namespace Dest {",...end].join("\n");
  const source={normalizedSource:raw,sourceRevision:31},preparsed=parseDslSnapshot(source,true);
  const compiled=module?(await compileModule(raw)).compiled:compileDslDocument(raw,{preparsed,sourceRevision:31,stagedRootScalarReferenceRoles:true,
    assignedStatementIds:new Map(preparsed.statements.map((_,i)=>[i,"move-provenance:"+i]))});
  if(!module){
    // Existing root text-template compiler rejects this self provenance
    // access before move admission. Do not invent a passing move or change
    // the DSL evaluator as a side effect of its namespace proof.
    expect(compiled.diagnostics.some(row=>row.code==="text-template-hole-invalid"&&row.severity==="error")).toBe(true);
    expect(queryMoveElementSource(source,compiled,raw.indexOf("Result"))).toBeNull();
    receipt("self-provenance","root");return;
  }
  expect(compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  const target=queryMoveElementSource(source,compiled,raw.indexOf("Result"))!;expect(target).not.toBeNull();
  const dest=queryMoveElementDestinations(compiled,target).find(row=>row.path.join("::")==="Dest")!;
  const refusal:string[]=[];const plan=planMoveElementReferenceProof(source,compiled,target,dest.id,reason=>refusal.push(reason));
  expect(refusal).toEqual([]);expect(plan?.candidateSource.normalizedSource).toBe([...head,"}","namespace Dest {","  "+declaration,...end].join("\n"));
  receipt("self-provenance",module?"module":"root");
});
