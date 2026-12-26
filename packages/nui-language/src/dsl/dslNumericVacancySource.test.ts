import { expect,it } from "vitest";
import { analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor } from "../workspace-entry";
import { createModuleRuntimeContext } from "./moduleRuntimeContext";
import { compileDslDocument } from "./dslDocument";
import { numericVacancySlotsFor } from "./dslNumericVacancySource";
import { queryDslReferencePickTarget } from "./dslReferencePickQuery";
it.each(["point Reader=coordinate(x:,y:3)","const N:number="].flatMap(line=>["example","module"].map(scope=>({scope,line}))))("projects only the typed empty cell $scope $line",async ({scope,line})=>{
 const body=["point A=coordinate(x:5,y:7)",line,...(line.startsWith("const")?["point Use=coordinate(x:N,y:1)"]:[])];
 const normalizedSource=["nui 1",...(scope==="module"?["module Part() {",...body,"}","example {","instance First=Part()","instance Second=Part()","}"]:["example {",...body,"}"])].join("\n");
 const graph=await buildMultiDocumentImportGraph({root:{kind:"root-current",documentId:documentIdFromHost("file:///numeric-vacancy/root.nui"),sourceRevision:25,normalizedSource},loader:{loadSavedDependency:async()=>({status:"failed",reason:"missing"})},declarationContributors:[moduleDeclarationContributor]});
 const parsed=graph.nodes.get(graph.rootDocumentId)!.artifact.parsed;
 const context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph));
 const compiled=compileDslDocument(normalizedSource,{sourceRevision:25,moduleRuntimeContext:context,preparsed:parsed,stagedRootScalarReferenceRoles:true});
 expect(numericVacancySlotsFor(parsed,3)).toHaveLength(1);
 expect(compiled.document).toBeNull();
 expect(compiled.graphUnassignedReferenceTargets?.get(3)).toMatchObject([{numericVacancy:true,role:"numericPropertyBase"}]);
 expect(compiled.unassignedReferenceDraft?.compiled.document?.elements.map(x=>x.name)).toEqual(scope==="module"?["First","A","Second","A"]:["A"]);
});


it("unsupported numeric geometry marker cannot redirect to a sibling scalar",()=>{
  const normalizedSource="nui 1\npoint A=coordinate(x:5,y:7)\npoint Reader=coordinate(x:<?>,y:3)";
  const sourceRevision=31,compiled=compileDslDocument(normalizedSource,{sourceRevision,stagedRootScalarReferenceRoles:true});
  const source={normalizedSource,sourceRevision},semantic={compiled,sourceRevision};
  const start=normalizedSource.indexOf("<?>");
  for(let position=start;position<=start+3;position++)expect(queryDslReferencePickTarget({source,semantic,position})).toBeNull();
  const y=normalizedSource.lastIndexOf("3");
  expect(queryDslReferencePickTarget({source,semantic,position:y})).toMatchObject({role:"numericPropertyBase",range:{from:y,to:y+1}});
});

it("withholds the exact copy head, generated members and downstream reader",async()=>{
 const normalizedSource=["nui 1","point A=coordinate(x:5,y:7)","point B=coordinate(x:1,y:3)","line Rail=segment(start:A,end:B)","transformCopy Copied(startPoint:A,endPoint:B,angleDeg:,parts:[Part:Rail,Dot:A])","point Reader=from(source:Copied.Part#end)","point Keep=coordinate(x:99,y:99)"].join("\n");
 const graph=await buildMultiDocumentImportGraph({root:{kind:"root-current",documentId:documentIdFromHost("file:///numeric-vacancy/root.nui"),sourceRevision:25,normalizedSource},loader:{loadSavedDependency:async()=>({status:"failed",reason:"missing"})},declarationContributors:[moduleDeclarationContributor]});
 const parsed=graph.nodes.get(graph.rootDocumentId)!.artifact.parsed;
 const context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph));
 const compiled=compileDslDocument(normalizedSource,{sourceRevision:25,moduleRuntimeContext:context,preparsed:parsed,stagedRootScalarReferenceRoles:true});
 expect(numericVacancySlotsFor(parsed,4)).toMatchObject([{label:"angleDeg",numericVacancy:true,role:"numericPropertyBase"}]);
 expect(compiled.unassignedReferenceDraft?.compiled.document?.elements.map(x=>x.name)).toEqual(["A","B","Rail","Keep"]);
});

it.each([
 ["point Reader=coordinate(x:,y:Missing)","Missing", "Reader","numeric-binding-unresolved"],
 ["point Reader=coordinate(x:,y:Missing#x)","Missing#x","Reader","module-geometry-property-reference"],
 ["point Reader=coordinate(x:,y:A#garbage)","garbage","Reader","module-unknown-geometry-property"],
 ["point Reader=coordinate(x:,y:Rail#x)","x","Reader","module-unknown-geometry-property"],
 ["const N:number=\nconst M:number=N+Missing","Missing","M","undefined-binding"]
])("retains the independent authored scalar error for %s",async(line,error,owner,code)=>{
 const normalizedSource=["nui 1","point A=coordinate(x:5,y:7)","point B=coordinate(x:2,y:1)","line Rail=segment(start:A,end:B)",line,"point Trial=coordinate(x:,y:3)"].join("\n");
 const graph=await buildMultiDocumentImportGraph({root:{kind:"root-current",documentId:documentIdFromHost("file:///numeric-vacancy/root.nui"),sourceRevision:25,normalizedSource},loader:{loadSavedDependency:async()=>({status:"failed",reason:"missing"})},declarationContributors:[moduleDeclarationContributor]});
 const parsed=graph.nodes.get(graph.rootDocumentId)!.artifact.parsed;
 const context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph));
 const compiled=compileDslDocument(normalizedSource,{sourceRevision:25,moduleRuntimeContext:context,preparsed:parsed,stagedRootScalarReferenceRoles:true});
 const index=compiled.statements.findIndex(row=>row.name===owner);
 expect(compiled.unassignedReferenceDraft?.compiled.document?.elements.map(x=>x.name)).toEqual(["A","B","Rail"]);
 const diagnostics=compiled.diagnostics.filter(item=>item.statementIndex===index&&item.physicalSpan?.segments.some(span=>span.from<span.to&&error.includes(normalizedSource.slice(span.from,span.to))));
 expect(diagnostics).toEqual([expect.objectContaining({severity:"error",statementIndex:index,code})]);
 if(code==="module-unknown-geometry-property")expect(diagnostics[0]?.presentation).toMatchObject({
   key:"diagnostic.module-unknown-geometry-property",parameters:{property:error}
 });
 const segment=diagnostics[0]?.physicalSpan?.segments[0];
 expect(segment&&normalizedSource.slice(segment.from,segment.to)).toBe(error);
 expect(compiled.unassignedReferenceDraft?.withheldSourceDiagnostics).toContainEqual(diagnostics[0]);
});
it.each([
 "point Reader=coordinate(x:,y:Other#x)\npoint Other=offset(from:Reader,dx:1,dy:2)",
 "const N:number=\nconst M:number=N+M",
 "point Reader=coordinate(x:,y:Reader#x)"
])("never admits a numeric vacancy projection that hides a cycle: %s",async line=>{
 const normalizedSource=["nui 1","point A=coordinate(x:5,y:7)",line].join("\n");
 const graph=await buildMultiDocumentImportGraph({root:{kind:"root-current",documentId:documentIdFromHost("file:///numeric-vacancy/root.nui"),sourceRevision:25,normalizedSource},loader:{loadSavedDependency:async()=>({status:"failed",reason:"missing"})},declarationContributors:[moduleDeclarationContributor]});
 const parsed=graph.nodes.get(graph.rootDocumentId)!.artifact.parsed;
 const context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph));
 const compiled=compileDslDocument(normalizedSource,{sourceRevision:25,moduleRuntimeContext:context,preparsed:parsed,stagedRootScalarReferenceRoles:true});
 // Existing source errors may coexist with a safe independent projection.
 expect(!compiled.unassignedReferenceDraft||compiled.diagnostics.some(item=>item.severity==="error"&&item.code!=="unassigned-geometry-reference")).toBe(true);
});

it.each([
 ["Flag","numeric-binding-type-mismatch"],["Flag+1","numeric-binding-type-mismatch"],["Txt","numeric-binding-type-mismatch"],
 ["A#x+true","scalar-type-mismatch"],["distance(A,3)","builtin-geometry-argument-invalid"],
 ["distance(A,A,A)","function-arity-mismatch"],["Flag#x","numeric-binding-unresolved"],
 ["N+3",undefined],["distance(A,A)",undefined],["A#x+2",undefined],['"x"',undefined]
])("validates an occupied sibling through the canonical numeric compiler: %s",async(sibling,code)=>{
 const normalizedSource=["nui 1","point A=coordinate(x:5,y:7)","const Flag:boolean=true","const Txt:string=\"abc\"","const N:number=2",
   `point Reader=coordinate(x:,y:${sibling})`,"point Trial=coordinate(x:,y:3)"].join("\n");
 const graph=await buildMultiDocumentImportGraph({root:{kind:"root-current",documentId:documentIdFromHost("file:///numeric-vacancy/root.nui"),sourceRevision:25,normalizedSource},loader:{loadSavedDependency:async()=>({status:"failed",reason:"missing"})},declarationContributors:[moduleDeclarationContributor]});
 const parsed=graph.nodes.get(graph.rootDocumentId)!.artifact.parsed;
 const context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph));
 const compiled=compileDslDocument(normalizedSource,{sourceRevision:25,moduleRuntimeContext:context,preparsed:parsed,stagedRootScalarReferenceRoles:true});
 expect(compiled.unassignedReferenceDraft?.compiled.document?.elements.map(element=>element.name)).toEqual(["A"]);
 const diagnostics=compiled.diagnostics.filter(issue=>issue.code!=="unassigned-geometry-reference");
 if(!code)expect(diagnostics).toEqual([]);
 else expect(diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({code,statementIndex:5,physicalSpan:expect.objectContaining({sourceRevision:25})})]));
});

it("validates dependent scalar typing without pretending that the vacant binding is a runtime value",async ()=>{
 const normalizedSource=["nui 1","point A=coordinate(x:5,y:7)","const N:number=","const Good:number=N+3","const Bad:number=N+true","point Trial=coordinate(x:,y:3)"].join("\n");
 const graph=await buildMultiDocumentImportGraph({root:{kind:"root-current",documentId:documentIdFromHost("file:///numeric-vacancy/root.nui"),sourceRevision:25,normalizedSource},loader:{loadSavedDependency:async()=>({status:"failed",reason:"missing"})},declarationContributors:[moduleDeclarationContributor]});
 const parsed=graph.nodes.get(graph.rootDocumentId)!.artifact.parsed;
 const context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph));
 const compiled=compileDslDocument(normalizedSource,{sourceRevision:25,moduleRuntimeContext:context,preparsed:parsed,stagedRootScalarReferenceRoles:true});
 expect(compiled.unassignedReferenceDraft?.compiled.document?.elements.map(element=>element.name)).toEqual(["A"]);
 expect(compiled.diagnostics.filter(issue=>issue.code!=="unassigned-geometry-reference")).toEqual(expect.arrayContaining([expect.objectContaining({code:"scalar-type-mismatch",statementIndex:4})]));
 expect(compiled.diagnostics.some(issue=>issue.statementIndex===3&&issue.code!=="unassigned-geometry-reference")).toBe(false);
});

it("inverts exact diagnostic spans after several privately typed vacancies, including continuation lines",async()=>{
 const normalizedSource=["nui 1","point A=coordinate(x:5,y:7)","const N:number=","const M:number=",
   "const Bad:number=N+M+true","point Trial=coordinate("," x:"," y:3",")"].join("\n");
 // A real comma keeps the multi-line call's authored argument ownership.
 const source=normalizedSource.replace(" x:\n"," x:,\n");
 const graph=await buildMultiDocumentImportGraph({root:{kind:"root-current",documentId:documentIdFromHost("file:///numeric-vacancy/root.nui"),sourceRevision:25,normalizedSource:source},loader:{loadSavedDependency:async()=>({status:"failed",reason:"missing"})},declarationContributors:[moduleDeclarationContributor]});
 const parsed=graph.nodes.get(graph.rootDocumentId)!.artifact.parsed;
 const context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph));
 const compiled=compileDslDocument(source,{sourceRevision:25,moduleRuntimeContext:context,preparsed:parsed,stagedRootScalarReferenceRoles:true});
 const before=source.indexOf("true");
 expect(compiled.graphUnassignedReferenceTargets?.size).toBe(3);
 expect(compiled.unassignedReferenceDraft?.compiled.spans.sourceMap.source).toBe(source);
 expect(compiled.unassignedReferenceDraft?.compiled.document?.elements.map(element=>element.name)).toEqual(["A"]);
 expect(compiled.diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({
   code:"scalar-type-mismatch",statementIndex:4,physicalSpan:{sourceRevision:25,segments:[{from:before,to:before+4}]}
 })]));
});

it.each(["<?>",""].flatMap(marker=>["separate","same"].map(mode=>({marker,mode}))))(
 "composes numeric and ordinary typed vacancies $mode marker=$marker",async({marker,mode})=>{
 const lines=mode==="separate"?["point Trial=coordinate(x:,y:3)",`line Reader=segment(start:${marker},end:B)`]:
  [`point Reader=offset(from:${marker},dx:,dy:2)`];
 const normalizedSource=["nui 1","point A=coordinate(x:5,y:7)","point B=coordinate(x:20,y:3)",...lines].join("\n");
 const graph=await buildMultiDocumentImportGraph({root:{kind:"root-current",documentId:documentIdFromHost("file:///numeric-vacancy/root.nui"),sourceRevision:25,normalizedSource},loader:{loadSavedDependency:async()=>({status:"failed",reason:"missing"})},declarationContributors:[moduleDeclarationContributor]});
 const parsed=graph.nodes.get(graph.rootDocumentId)!.artifact.parsed;
 const context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph));
 const compiled=compileDslDocument(normalizedSource,{sourceRevision:25,moduleRuntimeContext:context,preparsed:parsed,stagedRootScalarReferenceRoles:true});
 expect(compiled.unassignedReferenceDraft?.compiled.document?.elements.map(element=>element.name)).toEqual(["A","B"]);
 expect([...compiled.graphUnassignedReferenceTargets??[]].flatMap(([,slots])=>slots.map(slot=>slot.role)).sort()).toEqual(["geometry","numericPropertyBase"]);
});

const moduleNumericDraftFixture=async(type:string,expression:string)=>{
  const normalizedSource=["nui 1","point A=coordinate(x:5,y:7)","module Part(X:"+type+") {",
    "point Keep=coordinate(x:2,y:3)","}","instance I=Part(X:"+expression+")"].join("\n");
  const source={kind:"root-current" as const,documentId:documentIdFromHost("file:///numeric-vacancy/formal.nui"),sourceRevision:25,normalizedSource};
  const graph=await buildMultiDocumentImportGraph({root:source,loader:{loadSavedDependency:async()=>({status:"failed",reason:"missing"})},declarationContributors:[moduleDeclarationContributor]});
  const artifact=graph.nodes.get(graph.rootDocumentId)!.artifact;
  const context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}));
  const compiled=compileDslDocument(normalizedSource,{sourceRevision:25,preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,moduleRuntimeContext:context,stagedRootScalarReferenceRoles:true});
  return {source,compiled,context,parsed:artifact.parsed,index:artifact.parsed.statements.findIndex(row=>row.kind==="moduleInstance")};
};

it.each(["","10 +","10+","-","(2+3)*","2 ^","A#x /","distance(A,A) -"])(
  "binds only the final missing numeric operand of a resolved Module formal: %s",async expression=>{
  const {source,compiled,context,parsed,index}=await moduleNumericDraftFixture("number",expression);
  const from=source.normalizedSource.lastIndexOf("X:")+2+expression.length;
  expect(numericVacancySlotsFor(parsed,index,context)).toMatchObject([{label:"X",range:{from,to:from}}]);
  expect(compiled.graphUnassignedReferenceTargets?.get(index)).toMatchObject([{numericVacancy:true,role:"numericPropertyBase",range:{from,to:from}}]);
  expect(queryDslReferencePickTarget({source,position:from,semantic:{compiled,sourceRevision:source.sourceRevision}})).toMatchObject({role:"numericPropertyBase",range:{from,to:from}});
});

it.each(["point","boolean","string","number[]","number?"].flatMap(type=>["","10 +"].map(expression=>({type,expression}))))(
  "does not treat an unproved formal as number: $type $expression",async({type,expression})=>{
  const {compiled,context,parsed,index}=await moduleNumericDraftFixture(type,expression);
  expect(numericVacancySlotsFor(parsed,index,context)).toEqual([]);
  expect(compiled.graphUnassignedReferenceTargets?.get(index)?.some(slot=>slot.numericVacancy)??false).toBe(false);
  expect(compiled.unassignedReferenceDraft).toBeUndefined();
});

it.each(["10 + )","distance(A,","1 + *","<?>","10 + <?>"])(
  "does not reinterpret unrelated malformed expressions or unsupported markers as typed numeric vacancies: %s",async expression=>{
  const {compiled,context,parsed,index}=await moduleNumericDraftFixture("number",expression);
  expect(numericVacancySlotsFor(parsed,index,context)).toEqual([]);
  expect(compiled.graphUnassignedReferenceTargets?.get(index)?.some(slot=>slot.numericVacancy)??false).toBe(false);
  expect(compiled.unassignedReferenceDraft).toBeUndefined();
});

it("does not hide an occupied type error adjacent to a valid missing operand",async()=>{
  const {compiled,index}=await moduleNumericDraftFixture("number","true +");
  expect(compiled.diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({severity:"error",statementIndex:index})]));
  expect(compiled.diagnostics.some(row=>row.severity==="error"&&row.code!=="unassigned-geometry-reference")).toBe(true);
});

it("#3063 keeps two authored type failures when independent numeric vacancies are present",async()=>{
  const rows=["nui 1","// 日本語😀","point A=coordinate(x:5,y:7)","const N:number=","const M:number=",
    "const Bad1:number=N+true","const Bad2:number=M+true","point Trial=coordinate(x:,y:3)"];
  const compile=async(normalizedSource:string,sourceRevision:number)=>{
    const graph=await buildMultiDocumentImportGraph({root:{kind:"root-current",documentId:documentIdFromHost("file:///numeric-vacancy/root.nui"),sourceRevision,normalizedSource},
      loader:{loadSavedDependency:async()=>({status:"failed",reason:"missing"})},declarationContributors:[moduleDeclarationContributor]});
    const parsed=graph.nodes.get(graph.rootDocumentId)!.artifact.parsed;
    const context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph));
    return compileDslDocument(normalizedSource,{sourceRevision,moduleRuntimeContext:context,preparsed:parsed,stagedRootScalarReferenceRoles:true});
  };
  for(const [index,source] of [rows.join("\n"),rows.join("\n").replace("N+true","N+1"),
    rows.join("\n").replace("N+true","N+1").replace("M+true","M+2")].entries()){
    const revision=41+index;
    const compiled=await compile(source,revision);
    const expected=[...source.matchAll(/true/g)].map(match=>({from:match.index!,to:match.index!+4}));
    const issues=compiled.diagnostics.filter(row=>row.code==="scalar-type-mismatch");
    expect(issues.map(row=>row.physicalSpan?.segments[0])).toEqual(expected);
    expect(issues.every(row=>row.physicalSpan?.sourceRevision===revision)).toBe(true);
    expect(compiled.unassignedReferenceDraft?.compiled.document?.elements.map(element=>element.name)).toEqual(["A"]);
    expect(compiled.unassignedReferenceDraft?.compiled.spans.sourceMap.source).toBe(source);
  }
});
