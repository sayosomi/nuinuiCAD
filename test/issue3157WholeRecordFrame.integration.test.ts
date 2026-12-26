import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {fixtureFromSource,optionsFor,createRustStdioParityClient} from "./evaluationParitySupport";
import {buildRecordImport} from "./issue1439Support";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {recordIterationLiteralMembers,recordValueCollectionIdFor} from "../packages/nui-language/src/scalars/recordScalarLowering";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";

describe("#3157 canonical whole-record iteration frames",()=>{
  let rust:ReturnType<typeof createRustStdioParityClient>;
  beforeAll(()=>{
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string")throw Error("missing immutable Rust stdio binary");
    rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  },120000);
  afterAll(()=>rust?.dispose());
  const evaluate=async(lines:string[],expected:number[])=>{
    const fixture=fixtureFromSource(["nui 1", "record Pair(x:number)",...lines].join("\n"),true,true),opts=optionsFor(fixture);
    const ts=evaluateElementsReferencePayload(fixture.elements,opts);
    expect.soft(ts.errors,"TS errors").toEqual([]);
    expect.soft(ts.computedGeometry.flatMap(g=>g.kind==="point"&&g.name?.includes("Mark")?[g.x]:[]),"TS x").toEqual(expected);
    const native=await rust.evaluate(fixture.elements,opts);
    expect.soft(native.errors,"Rust errors").toEqual([]);
    expect.soft(native.computedGeometry.flatMap(g=>g.kind==="point"&&g.name?.includes("Mark")?[g.x]:[]),"Rust x").toEqual(expected);
  };
  it("local Module iteration retains the resolved nominal type in its execution plan",()=>{
    const fixture=fixtureFromSource(["nui 1","record Pair(x:number)","module Scan(){","const items:Pair[]=[Pair(x:2),Pair(x:8)]","for item in items {","point Mark=coordinate(x:item.x,y:100)","}","}","instance One=Scan()"].join("\n"),true,true);
    const nominal=fixture.compiled?.doc.sourceLexicalNamespace?.recordSemanticAnalysis?.definitionsByStatementIndex.get(1)?.statementId;
    expect(nominal).toBeTruthy();
    const loop=fixture.elements.find(element=>element.type==="forGroup");
    expect(loop).toMatchObject({iterationElementValueType:{kind:"record",identity:nominal}});
  });
  it("the shared literal receipt preserves nominal named, inline, and explicit none ordinals",()=>{
    const fixture=fixtureFromSource(["nui 1","record Pair(x:number)","record Other(x:number)","const A:Pair=Pair(x:2)","const Inputs:Pair?[]=[A,none,Pair(x:8),A]","const Others:Other[]=[Other(x:2)]"].join("\n"),true,true);
    const namespace=fixture.compiled?.doc.sourceLexicalNamespace;
    const analysis=namespace?.recordSemanticAnalysis??undefined;
    const source=namespace?.geometryArraySemanticAnalysis?.genericValues.find(value=>value.name==="Inputs");
    const nominal=analysis?.definitionsByStatementIndex.get(1)?.statementId;
    expect(nominal).toBeTruthy();expect(source?.value?.kind).toBe("literal");
    if(!source||source.value?.kind!=="literal"||!nominal)throw Error("missing literal");
    const members=recordIterationLiteralMembers(source.statementId,source.value,analysis,nominal,true);
    expect(members?.map(member=>member.kind==="none"?[member.ordinal,"none"]:[member.ordinal,member.inline?"inline":"named",member.value.name])).toMatchObject([[0,"named","A"],[1,"none"],[2,"inline",expect.any(String)],[3,"named","A"]]);
    expect(recordIterationLiteralMembers(source.statementId,source.value,analysis,nominal,false)).toBeNull();
    expect(recordIterationLiteralMembers(source.statementId,source.value,analysis,analysis!.definitionsByStatementIndex.get(2)!.statementId,true)).toBeNull();
  });
  it("a nominal record member reference selects its singleton through the existing typed field evaluator",async()=>{
    const fixture=fixtureFromSource(["nui 1","record Pair(x:number)","record Wrong(x:number)","const A:Pair=Pair(x:2)","const B:Pair=Pair(x:8)","const W:Wrong=Wrong(x:91)","const Inputs:Pair[]=[A,B]","const Mapped:Pair[]=for item in Inputs { Pair(x:item.x+10) }","const Result:Pair=Mapped[1]","point Mark=coordinate(x:Result.x,y:100)"].join("\n"),true,true);
    const opts=optionsFor(fixture),program=opts.scalarProgram!;
    const namespace=fixture.compiled?.doc.sourceLexicalNamespace;
    const analysis=namespace?.recordSemanticAnalysis;
    const input=namespace?.geometryArraySemanticAnalysis?.genericValues.find(value=>value.name==="Inputs");
    const b=analysis?.valuesByStatementId;
    const A=[...(b?.values()??[])].find(value=>value.name==="A"),B=[...(b?.values()??[])].find(value=>value.name==="B"),W=[...(b?.values()??[])].find(value=>value.name==="W");
    expect(input?.statementId).toBeTruthy();expect(A?.typeIdentity).toBeTruthy();
    const nominal=A!.typeIdentity!,source=input!.statementId;
    const members=[A!,B!].map(value=>({kind:"recordReference" as const,typeIdentity:nominal,targetValueId:recordValueCollectionIdFor([],value.statementId)}));
    const replace=(roster:typeof members)=>({...opts,scalarProgram:{...program,collectionValues:program.collectionValues!.map(node=>node.valueId===source?{valueId:source,kind:"literal" as const,members:roster}:node)}});
    const options=replace(members);
    for(const payload of [evaluateElementsReferencePayload(fixture.elements,options),await rust.evaluate(fixture.elements,options)]){
      expect(payload.errors).toEqual([]);
      expect(payload.computedGeometry.find(g=>g.kind==="point"&&g.name==="Mark")).toMatchObject({x:18,y:100});
    }
    for(const targetValueId of ["unregistered-record-value",source,recordValueCollectionIdFor([],W!.statementId)]){
      await expect(rust.evaluate(fixture.elements,replace([members[0]!,{...members[1]!,targetValueId}]))).rejects.toThrow(/record reference member.*nominal singleton/);
    }
  });
  for(const from of ["caller","local"] as const) for(const memberKind of ["inline","named"] as const)for(const use of ["direct","alias"] as const)it(`required ${from} ${memberKind} ${use}`,async()=>{
    const members=memberKind==="inline"?"[Pair(x:2),Pair(x:8)]":"[A,B]";
    const declaration=[...(memberKind==="named"?["const A:Pair=Pair(x:2)","const B:Pair=Pair(x:8)"]:[]),`const Inputs:Pair[]=${members}`];
    await evaluate([
      ...(from==="caller"?declaration:[]),
      from==="caller"?"module Scan(items:Pair[]){":"module Scan(){",
      ...(from==="local"?declaration:[]),
      `for item in ${from==="caller"?"items":"Inputs"} {`,
      ...(use==="alias"?["const typed:Pair=item"]:[]),
      `point Mark=coordinate(x:${use==="alias"?"typed":"item"}.x,y:100)`,"}","}",
      from==="caller"?"instance One=Scan(items:Inputs)":"instance One=Scan()"
    ],[2,8]);
  });
  it("saved Module whole Record aliases choose each instance's actual source ordinal",async()=>{
    const lib=["nui 1","export record Pair(x:number)","export module Scan(items:Pair[]){","for item in items {","const typed:Pair=item","point Mark=coordinate(x:typed.x,y:100)","}","}"].join("\n");
    const raw=["nui 1",'import "./lib.nui" as lib',"const A:lib::Pair=lib::Pair(x:2)","const B:lib::Pair=lib::Pair(x:8)","const Left:lib::Pair[]=[A,B]","const Right:lib::Pair[]=[B,A]","instance First=lib::Scan(items:Left)","instance Second=lib::Scan(items:Right)"].join("\n");
    const {compiled,errors}=await buildRecordImport(raw,{"lib.nui":lib},undefined,true);
    expect(errors).toEqual([]);
    if(!isLastGoodDslDocument(compiled))throw Error("expected source");
    const elements=compiled.document.elements,options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
    for(const payload of [evaluateElementsReferencePayload(elements,options),await rust.evaluate(elements,options)]){
      expect(payload.errors).toEqual([]);
      expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name?.includes("Mark")?[g.x]:[])).toEqual([2,8,8,2]);
    }
  });
  for(const from of ["root","local","caller"] as const)for(const memberKind of ["inline","named"] as const)it(`optional ${from} ${memberKind} coalesce`,async()=>{
    const declaration=[...(memberKind==="named"?["const A:Pair=Pair(x:2)","const B:Pair=Pair(x:8)"]:[]),
      `const Inputs:Pair?[]=${memberKind==="inline"?"[Pair(x:2),none,Pair(x:8)]":"[A,none,B]"}`];
    await evaluate([
      ...(from!=="local"?declaration:[]),
      ...(from==="caller"?["module Scan(items:Pair?[]){"]:from==="local"?["module Scan(){",...declaration]:[]),
      "const fallback:Pair=Pair(x:99)",`for item in ${from==="caller"?"items":"Inputs"} {`,
      "const typed:Pair?=item","const resolved:Pair=typed ?? fallback","point Mark=coordinate(x:resolved.x,y:100)","}",
      ...(from==="caller"?["}","instance One=Scan(items:Inputs)"]:from==="local"?["}","instance One=Scan()"]:[])
    ],[2,99,8]);
  });
  it("rejects a forged nominal frame, reordered source, false absence, and foreign consumer",async()=>{
    const fixture=fixtureFromSource(["nui 1","record Pair(x:number)","const A:Pair=Pair(x:2)","const B:Pair=Pair(x:8)","const Inputs:Pair?[]=[A,none,B]","module Scan(items:Pair?[]){","const fallback:Pair=Pair(x:99)","for item in items {","const typed:Pair?=item","const resolved:Pair=typed ?? fallback","point Mark=coordinate(x:resolved.x,y:100)","}","}","instance One=Scan(items:Inputs)"].join("\n"),true,true);
    const opts=optionsFor(fixture),graph=opts.scalarProgram!;
    const loop=fixture.elements.find(element=>element.type==="forGroup");
    if(loop?.type!=="forGroup"||!loop.recordIterationFrame)throw Error("missing canonical receipt");
    const proof=loop.recordIterationFrame,sourceId=proof.literalValueId;
    expect(proof.explicitNoneOrdinals).toEqual([1]);
    const present=proof.memberValueIds[0]!,sourceNode=graph.collectionValues!.find(node=>node.valueId===sourceId);
    if(sourceNode?.kind!=="literal")throw Error("missing actual source");
    const variants=[
      graph.collectionValues!.map(node=>node.valueId===sourceId?{...sourceNode,members:[...sourceNode.members].reverse()}:node),
      graph.collectionValues!.map(node=>node.valueId===present?{kind:"none" as const,valueId:present}:node),
      [...graph.collectionValues!,{kind:"alias" as const,valueId:"forged-alias",targetValueId:proof.binderValueId}]
    ];
    for(const collectionValues of variants){
      const altered={...opts,scalarProgram:{...graph,collectionValues}};
      await expect(rust.evaluate(fixture.elements,altered)).rejects.toThrow(/Record iteration frame.*compiled owner or members/);
      const ts=evaluateElementsReferencePayload(fixture.elements,altered);
      expect(ts.computedGeometry.filter(g=>g.kind==="point"&&g.name?.includes("Mark"))).toEqual([]);
      expect(ts.errors.length).toBeGreaterThan(0);
    }
    for(const recordIterationFrame of [{...proof,sourceOrder:proof.sourceOrder+0.25},{...proof,binderValueId:"foreign-owner"},{...proof,memberValueIds:[...proof.memberValueIds].reverse()}]){
      const elements=fixture.elements.map(element=>element.id===loop.id?{...loop,recordIterationFrame}:element);
      await expect(rust.evaluate(elements,opts)).rejects.toThrow(/Record iteration frame.*compiled owner or members/);
    }
  });

});
