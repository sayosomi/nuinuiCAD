import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {fixtureFromSource,optionsFor,createRustStdioParityClient} from "./evaluationParitySupport";
import {compileDslDocument,createModuleRuntimeContext} from "@nuinuicad/nui-language";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost} from "@nuinuicad/nui-language/workspace";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";

const provider=["module M(I:number) {","line Plain=segment(start:(0,0),end:(7,0))",
  "for i in range(min:0,max:2,step:1) {","line L=segment(start:(i*10,0),end:(i*10,10+i))","}",
  "export { Dynamic:L[I],Fixed:L[2],Plain }","}"];
describe("#3264 public geometry scalar carry canonical execution",()=>{
  let rust:ReturnType<typeof createRustStdioParityClient>;
  beforeAll(()=>{
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string")throw Error("missing prebuilt Rust evaluator");
    rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  },120000);
  afterAll(()=>rust?.dispose());
  const wrap=(scope:string,body:string[])=>["nui 1",...provider,...(scope==="root"?body:
    [scope==="module"?"module Consumer(){":"example {",...body,"}",...(scope==="module"?["instance A=Consumer()"]:[])])].join("\n");
  for(const scope of ["root","example","module"]) for(const [operand,value] of [
    ["A.Dynamic#length",11],["A.Plain#length",7],["A.Fixed#end#y",12],["distance(A.Plain#start,A.Plain#end)",7]
  ] as const) for(const phase of ["seed","next","alias"] as const)it(`${scope} ${phase} ${operand}`,async()=>{
    const body=["instance A=M(I:1)",...(phase==="alias"?[`const Seed:number=${operand}`]:[]),
      `for j in range(min:0,max:1,step:1) carry Total:number=${phase==="seed"?operand:phase==="alias"?"Seed":"0"} {`,
      `next Total=Total${phase==="next"?"+"+operand:""}`,"}","point Read=coordinate(x:Total,y:900)"];
    const f=fixtureFromSource(wrap(scope,body),true,true),opts=optionsFor(f);
    for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
      expect(payload.errors).toEqual([]);
      expect(payload.computedGeometry.find(g=>g.kind==="point"&&g.name==="Read")).toMatchObject({x:phase==="next"?2*value:value,y:900});
    }
  });
  for(const scope of ["root","example","module"])it(`${scope} multiple phases, distinct source slots, zero iterations`,async()=>{
    const body=["instance A=M(I:0)","instance B=M(I:2)","const Empty:number[]=[]",
      "for j in Empty carry Left:number=A.Dynamic#length carry Right:number=B.Dynamic#length {",
      "next Left=Left+B.Plain#length","next Right=Right+A.Plain#length","}",
      "point Read=coordinate(x:Left,y:Right)"];
    const f=fixtureFromSource(wrap(scope,body),true,true),opts=optionsFor(f);
    for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
      expect(payload.errors).toEqual([]);
      expect(payload.computedGeometry.find(g=>g.kind==="point"&&g.name==="Read")).toMatchObject({x:10,y:12});
    }
  });
  it("saved provider, nested next and distinct carry slots",async()=>{
    const source=["nui 1",'import "./lib.nui" as lib',"instance A=lib::M(I:0)","instance B=lib::M(I:2)",
      "for j in range(min:0,max:1,step:1) carry Left:number=A.Dynamic#length carry Right:number=B.Dynamic#length {",
      "for k in range(min:0,max:0,step:1) carry Inner:number=B.Fixed#end#y {",
      "next Inner=Inner+A.Plain#length","}","next Left=Left+Inner","next Right=Right+A.Dynamic#length",
      "}","point Read=coordinate(x:Left,y:Right)"].join("\n");
    const id=documentIdFromHost("file:///carry/root.nui");
    const graph=await buildMultiDocumentImportGraph({root:{kind:"root-current",documentId:id,sourceRevision:9,normalizedSource:source},
      stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{
        kind:"dependency-saved",documentId:documentIdFromHost("file:///carry/lib.nui"),savedSourceFingerprint:savedSourceFingerprintFromHost("lib:1"),
        normalizedSource:["nui 1",...provider.map((line,index)=>index===0?"export "+line:line)].join("\n")}})}});
    const artifact=graph.nodes.get(id)!.artifact;
    const compiled=compileDslDocument(source,{preparsed:artifact.parsed,sourceRevision:9,assignedStatementIds:artifact.statementIdByStatementIndex,
      stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
    expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
    if(!isLastGoodDslDocument(compiled))throw Error("Missing saved graph");
    const opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined});
    for(const payload of [evaluateElementsReferencePayload(compiled.document.elements,opts),await rust.evaluate(compiled.document.elements,opts)]){
      expect(payload.errors).toEqual([]);
      expect(payload.computedGeometry.find(g=>g.kind==="point"&&g.name==="Read")).toMatchObject({x:48,y:32});
    }
  });
  for(const scope of ["root","example","module"])it(`${scope} next mixes ordinary Record and public generated geometry`,async()=>{
    const body=["instance A=M(I:1)","for item in range(min:0,max:1,step:1) carry Total:number=0 {",
      "const typed:Pair?=Pair(v:item)","const chosen:Pair=typed ?? Pair(v:99)",
      "next Total=Total+chosen.v+A.Dynamic#length","}","point Read=coordinate(x:Total,y:900)"];
    const f=fixtureFromSource(wrap(scope,body).replace("nui 1","nui 1\nrecord Pair(v:number)"),true,true),opts=optionsFor(f);
    for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
      expect(payload.errors).toEqual([]);
      expect(payload.computedGeometry.find(g=>g.kind==="point"&&g.name==="Read")).toMatchObject({x:23,y:900});
    }
  });
  for(const scope of ["root","example"])it(`${scope} public operand does not legalize future Record carry reference`,async()=>{
    const body=["instance A=M(I:1)","for item in range(min:0,max:1,step:1) carry Total:number=0 {",
      "const typed:Pair?=Pair(v:item)","next Total=Total+chosen.v+A.Dynamic#length",
      "const chosen:Pair=typed ?? Pair(v:99)","}","point Read=coordinate(x:Total,y:900)"];
    const f=fixtureFromSource(wrap(scope,body).replace("nui 1","nui 1\nrecord Pair(v:number)"),true,true),opts=optionsFor(f);
    const payload=await rust.evaluate(f.elements,opts);
    expect(payload.errors.length).toBeGreaterThan(0);
    expect(payload.computedGeometry.find(g=>g.kind==="point"&&g.name==="Read")).toBeUndefined();
  });
  for(const scope of ["root","example","module"])it(`${scope} rejects unknown public property`,()=>{
    const body=["instance A=M(I:1)","for j in range(min:0,max:1,step:1) carry Total:number=A.Dynamic#unknown {",
      "next Total=Total","}","point Read=coordinate(x:Total,y:900)"];
    expect(()=>fixtureFromSource(wrap(scope,body),true,true)).toThrow(/parity source failed to compile/);
  });
});
