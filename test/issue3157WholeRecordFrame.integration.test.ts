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
  for(const from of ["caller","local"] as const) for(const memberKind of ["inline","named"] as const)for(const use of ["direct","alias","mixed"] as const)it(`required ${from} ${memberKind} ${use}`,async()=>{
    const members=memberKind==="inline"?"[Pair(x:2),Pair(x:8)]":"[A,B]";
    const declaration=[...(memberKind==="named"?["const A:Pair=Pair(x:2)","const B:Pair=Pair(x:8)"]:[]),`const Inputs:Pair[]=${members}`];
    await evaluate([
      ...(from==="caller"?declaration:[]),
      from==="caller"?"module Scan(items:Pair[]){":"module Scan(){",
      ...(from==="local"?declaration:[]),
      `for item in ${from==="caller"?"items":"Inputs"} {`,
      ...(use!=="direct"?["const typed:Pair=item"]:[]),
      `point Mark=coordinate(x:${use==="direct"?"item":"typed"}.x,y:${use==="mixed"?"item.x":"100"})`,"}","}",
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
  for(const where of ["root","caller","local"] as const)it(`optional direct and alias share a single roster with carry (${where})`,async()=>{
    const decl=["const A:Pair=Pair(x:7)","const B:Pair=Pair(x:23)","const Inputs:Pair?[]=[A,none,B]"];
    await evaluate([
      ...(where!=="local"?decl:[]),
      ...(where==="caller"?["module Scan(items:Pair?[]){"]:where==="local"?["module Scan(){",...decl]:[]),
      "const fallback:Pair=Pair(x:99)",
      `for item in ${where==="caller"?"items":"Inputs"} carry total:number=0 {`,
      "const typed:Pair?=item","const chosen:Pair=typed ?? fallback",
      "point Mark=coordinate(x:chosen.x,y:item?.x ?? 99)",
      where==="root"?"next total=total+1":"next total=total+chosen.x","}",
      "point MarkTotal=coordinate(x:total,y:0)",
      ...(where==="caller"?["}","instance Use=Scan(items:Inputs)"]:where==="local"?["}","instance Use=Scan()"]:[])
    ],[7,99,23,where==="root"?3:129]);
  });
  it("empty required and optional Record array frames generate no member",async()=>{
    for(const type of ["Pair","Pair?"]){
      const f=fixtureFromSource(["nui 1","record Pair(x:number)",`const Empty:${type}[]=[]`,`module Scan(items:${type}[]){`,"for item in items {",
        `const typed:${type}=item`,`point Mark=coordinate(x:${type==="Pair"?"typed.x":"typed?.x ?? 9"},y:0)`,"}","}","instance One=Scan(items:Empty)"].join("\n"),true,true),opts=optionsFor(f);
      for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
        expect(payload.errors).toEqual([]);expect(payload.forGroupGeneratedRows??[]).toEqual([]);
      }
    }
  });
  it("rejects a forged inline member ordinal even if graph and roster agree",async()=>{
    const f=fixtureFromSource(["nui 1","record Pair(x:number)","const items:Pair?[]=[Pair(x:1),none,Pair(x:2)]","for item in items {","const typed:Pair?=item","point Mark=coordinate(x:typed?.x ?? 9,y:0)","}"].join("\n"),true,true),opts=optionsFor(f),graph=opts.scalarProgram!;
    const loop=f.elements.find(e=>e.type==="forGroup");if(loop?.type!=="forGroup"||!loop.recordIterationFrame)throw Error("missing roster");
    const frame=loop.recordIterationFrame;
    const collections=graph.collectionValues!.map(node=>node.valueId===frame.literalValueId&&node.kind==="literal"?{...node,members:[node.members[2]!,node.members[1]!,node.members[0]!]}:node);
    const elements=f.elements.map(e=>e.id===loop.id?{...loop,recordIterationFrame:{...frame,memberValueIds:[frame.memberValueIds[2]!,frame.memberValueIds[1]!,frame.memberValueIds[0]!]}}:e);
    const changed={...opts,scalarProgram:{...graph,collectionValues:collections}};
    await expect(rust.evaluate(elements,changed)).rejects.toThrow(/compiled owner or members/);
    const ts=evaluateElementsReferencePayload(elements,changed);
    expect(ts.computedGeometry.filter(g=>g.kind==="point"&&g.name?.includes("Mark"))).toEqual([]);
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
    for(const recordIterationFrame of [{...proof,sourceValueId:"foreign-source"},{...proof,sourceOrder:proof.sourceOrder+0.25},{...proof,binderValueId:"foreign-owner"},{...proof,memberValueIds:[...proof.memberValueIds].reverse()}]){
      const elements=fixture.elements.map(element=>element.id===loop.id?{...loop,recordIterationFrame}:element);
      await expect(rust.evaluate(elements,opts)).rejects.toThrow(/Record iteration frame.*compiled owner or members/);
    }
  });

  it("rejects coordinated changes to the named source and ordinal roster, and enforces singleton nominal identity",async()=>{
    const f=fixtureFromSource(["nui 1","record Pair(x:number)","record Wrong(x:number)","const A:Pair=Pair(x:2)","const B:Pair=Pair(x:8)","const W:Wrong=Wrong(x:42)","const Inputs:Pair[]=[A,B]","const Foreign:Pair[]=[B,A]","for item in Inputs {","const typed:Pair=item","point Mark=coordinate(x:typed.x,y:0)","}"].join("\n"),true,true),opts=optionsFor(f),graph=opts.scalarProgram!;
    const loop=f.elements.find(e=>e.type==="forGroup");
    if(loop?.type!=="forGroup"||!loop.recordIterationFrame)throw Error("missing frame");
    const frame=loop.recordIterationFrame,source=graph.collectionValues!.find(n=>n.valueId===frame.literalValueId);
    if(source?.kind!=="literal")throw Error("missing source");
    const foreign=f.compiled?.doc.sourceLexicalNamespace?.geometryArraySemanticAnalysis?.genericValues.find(v=>v.name==="Foreign");
    const foreignNode=graph.collectionValues!.find(n=>n.valueId===foreign?.statementId);
    if(foreignNode?.kind!=="literal")throw Error("missing foreign source");
    const reject=async(elements:typeof f.elements,collectionValues:NonNullable<typeof graph.collectionValues>)=>{
      const changed={...opts,scalarProgram:{...graph,collectionValues}};
      await expect(rust.evaluate(elements,changed)).rejects.toThrow(/Record iteration frame|nominal singleton/);
      const ts=evaluateElementsReferencePayload(elements,changed);
      expect(ts.computedGeometry.filter(g=>g.kind==="point"&&g.name?.includes("Mark"))).toEqual([]);
      expect(ts.errors.length).toBeGreaterThan(0);
    };
    await reject(f.elements.map(e=>e.id===loop.id?{...loop,recordIterationFrame:{...frame,memberValueIds:[...frame.memberValueIds].reverse(),memberOrigins:[...frame.memberOrigins].reverse()}}:e),graph.collectionValues!.map(n=>n.valueId===source.valueId?{...source,members:[...source.members].reverse()}:n));
    await reject(f.elements.map(e=>e.id===loop.id?{...loop,iterationSource:"Foreign",recordIterationFrame:{...frame,sourceValueId:foreignNode.valueId,literalValueId:foreignNode.valueId,memberValueIds:[...frame.memberValueIds].reverse(),memberOrigins:[...frame.memberOrigins].reverse()}}:e),graph.collectionValues!);
    await reject(f.elements.map(e=>e.id===loop.id?{...loop,recordIterationFrame:{...frame,sourceOrder:-1.25}}:e),graph.collectionValues!);
    const nominal=f.compiled!.doc.sourceLexicalNamespace!.recordSemanticAnalysis!.definitionsByStatementIndex.get(2)!.statementId;
    await reject(f.elements,graph.collectionValues!.map(n=>n.valueId===frame.memberValueIds[0]&&n.kind==="literal"?{...n,members:n.members.map(m=>m.kind==="record"?{...m,typeIdentity:nominal}:m)}:n));
  });
  it("rejects missing empty frame receipt and forged all-none nominal identity",async()=>{
    for(const members of ["[]","[none,none]"]){
      const f=fixtureFromSource(["nui 1","record Pair(x:number)","record Wrong(x:number)",`const Inputs:Pair?[]=${members}`,"for item in Inputs {","const typed:Pair?=item","point Mark=coordinate(x:typed?.x ?? 99,y:0)","}"].join("\n"),true,true),opts=optionsFor(f);
      const loop=f.elements.find(e=>e.type==="forGroup");
      if(loop?.type!=="forGroup"||!loop.recordIterationFrame)throw Error("missing frame");
      const wrong=f.compiled!.doc.sourceLexicalNamespace!.recordSemanticAnalysis!.definitionsByStatementIndex.get(2)!.statementId;
      const elements=f.elements.map(e=>{
        if(e.id!==loop.id)return e;
        if(members==="[]"){const copy={...loop};delete copy.recordIterationFrame;return copy;}
        return {...loop,recordIterationFrame:{...loop.recordIterationFrame!,typeIdentity:wrong}};
      });
      await expect(rust.evaluate(elements,opts)).rejects.toThrow(/Record iteration frame|record iteration must match the compiled nominal element type/);
      const ts=evaluateElementsReferencePayload(elements,opts);
      expect(ts.errors.length).toBeGreaterThan(0);
      expect(ts.computedGeometry.filter(g=>g.kind==="point"&&g.name?.includes("Mark"))).toEqual([]);
    }
  });

  for(const scope of ["root","local","caller"] as const)it(`detached owner and named singleton authority (${scope})`,async()=>{
    const decl=["const A:Pair?=Pair(x:2)","const B:Pair?=Pair(x:8)","const Inputs:Pair?[]=[A,B]"];
    const f=fixtureFromSource(["nui 1","record Pair(x:number)",...(scope!=="local"?decl:[]),...(scope==="local"?["module Scan(){",...decl]:scope==="caller"?["module Scan(items:Pair?[]){"]:[]),
      "const fallback:Pair=Pair(x:99)",`for item in ${scope==="caller"?"items":"Inputs"} {`,"const typed:Pair?=item","const chosen:Pair=typed ?? fallback","point Mark=coordinate(x:chosen.x,y:0)","}",
      ...(scope==="local"?["}","instance One=Scan()"]:scope==="caller"?["}","instance One=Scan(items:Inputs)"]:[])].join("\n"),true,true);
    const opts=optionsFor(f),graph=opts.scalarProgram!;
    const loop=f.elements.find(e=>e.type==="forGroup");
    if(loop?.type!=="forGroup"||!loop.recordIterationFrame)throw Error("missing frame");
    const frame=loop.recordIterationFrame,authorities=opts.bindingVersions!.recordIterationSourceAuthority!;
    const authority=authorities.find(row=>row.ownerElementId===loop.id)!;
    expect(authority.memberValueIds).not.toBe(frame.memberValueIds);
    const nodes=graph.collectionValues!,source=nodes.find(n=>n.valueId===frame.literalValueId);
    const first=nodes.find(n=>n.valueId===frame.memberValueIds[0]),second=nodes.find(n=>n.valueId===frame.memberValueIds[1]);
    if(source?.kind!=="literal"||!first||!second)throw Error("missing source proof");
    const reject=async(elements:typeof f.elements,changed:typeof opts)=>{
      await expect(rust.evaluate(elements,changed)).rejects.toThrow(/Record iteration frame|record reference member/);
      const ts=evaluateElementsReferencePayload(elements,changed);
      expect(ts.computedGeometry.filter(g=>g.kind==="point"&&g.name?.includes("Mark"))).toEqual([]);
      expect(ts.errors.length).toBeGreaterThan(0);
    };
    // Mutate the actual receipt array in place. The immutable authority
    // must never share the same JS reference.
    (frame.memberValueIds as string[]).reverse();
    await reject(f.elements,{...opts,scalarProgram:{...graph,collectionValues:nodes.map(n=>n.valueId===source.valueId?{...source,members:[...source.members].reverse()}:n)}});
    (frame.memberValueIds as string[]).reverse();
    for(const replacement of [
      {kind:"alias" as const,valueId:first.valueId,targetValueId:second.valueId},
      {...second,valueId:first.valueId},
      {kind:"none" as const,valueId:first.valueId}
    ]){
      const elements=f.elements.map(e=>e.id===loop.id?{...loop,recordIterationFrame:{...frame,absentMemberOrdinals:replacement.kind==="none"?[0]:frame.absentMemberOrdinals}}:e);
      await reject(elements,{...opts,scalarProgram:{...graph,collectionValues:nodes.map(n=>n===first?replacement:n)}});
    }
    await reject(f.elements,{...opts,bindingVersions:{...opts.bindingVersions!,recordIterationSourceAuthority:[...authorities,authority]}});
  });

  for(const scope of ["local","caller"] as const)it(`reject invalid structure without any member reads (${scope})`,async()=>{
    const decl=["const A:Pair=Pair(x:2)","const B:Pair=Pair(x:8)","const Inputs:Pair[]=[A,B]"];
    const f=fixtureFromSource(["nui 1","record Pair(x:number)",...(scope==="local"?["module Scan(){",...decl]:[...decl,"module Scan(items:Pair[]){"]),
      `for item in ${scope==="local"?"Inputs":"items"} {`,"const typed:Pair=item","point Mark=coordinate(x:42,y:0)","}","}",
      scope==="local"?"instance One=Scan()":"instance One=Scan(items:Inputs)"].join("\n"),true,true);
    const opts=optionsFor(f),graph=opts.scalarProgram!,authorities=opts.bindingVersions!.recordIterationSourceAuthority!;
    const loop=f.elements.find(e=>e.type==="forGroup");
    if(loop?.type!=="forGroup"||!loop.recordIterationFrame)throw Error("missing frame");
    const frame=loop.recordIterationFrame,source=graph.collectionValues!.find(n=>n.valueId===frame.literalValueId);
    if(source?.kind!=="literal")throw Error("missing source");
    const good=evaluateElementsReferencePayload(f.elements,opts);
    expect(good.errors).toEqual([]);expect(good.computedGeometry.flatMap(g=>g.kind==="point"&&g.name?.includes("Mark")?[g.x]:[])).toEqual([42,42]);
    const invalidOptions=[
      {...opts,scalarProgram:{...graph,collectionValues:[{kind:"none" as const,valueId:frame.memberValueIds[0]!},...graph.collectionValues!]}},
      {...opts,scalarProgram:{...graph,collectionValues:[{...source,members:[...source.members].reverse()},...graph.collectionValues!]}},
      {...opts,scalarProgram:{...graph,collectionValues:graph.collectionValues!.map(n=>n.valueId===frame.memberValueIds[0]?{kind:"alias" as const,valueId:n.valueId,targetValueId:frame.memberValueIds[1]!}:n)}},
      {...opts,bindingVersions:{...opts.bindingVersions!,recordIterationSourceAuthority:[...authorities,{...authorities[0]!,ownerElementId:"foreign"}]}},
      {...opts,bindingVersions:{...opts.bindingVersions!,recordIterationSourceAuthority:[...authorities,authorities[0]!]}},
      {...opts,scalarProgram:{...graph,collectionValues:graph.collectionValues!.map(n=>n===source?{...source,members:[...source.members].reverse()}:n)}}
    ];
    for(const changed of invalidOptions){
      await expect(rust.evaluate(f.elements,changed)).rejects.toThrow(/Record iteration frame|collection valueId must be unique/);
      const ts=evaluateElementsReferencePayload(f.elements,changed);
      expect(ts.errors.length).toBeGreaterThan(0);expect(ts.computedGeometry.filter(g=>g.kind==="point"&&g.name?.includes("Mark"))).toEqual([]);
    }
    const missing=f.elements.map(e=>{if(e.id!==loop.id)return e;const copy={...loop};delete copy.recordIterationFrame;return copy;});
    const missingAuthority={...opts,bindingVersions:{...opts.bindingVersions!,recordIterationSourceAuthority:[]}};
    await expect(rust.evaluate(missing,missingAuthority)).rejects.toThrow(/Record iteration frame/);
    const invalid=evaluateElementsReferencePayload(missing,missingAuthority);
    expect(invalid.errors.length).toBeGreaterThan(0);
    expect(invalid.computedGeometry.filter(g=>g.kind==="point"&&g.name?.includes("Mark"))).toEqual([]);
  });

  it("missing both canonical proofs cannot publish an optional root carry result",async()=>{
    const f=fixtureFromSource(["nui 1","record Pair(x:number)","const A:Pair=Pair(x:2)","const B:Pair=Pair(x:8)","const Inputs:Pair?[]=[A,none,B]","const fallback:Pair=Pair(x:99)","for item in Inputs carry total:number=0 {","const typed:Pair?=item","const chosen:Pair=typed ?? fallback","point Mark=coordinate(x:chosen.x,y:0)","next total=total+1","}","point TotalMarker=coordinate(x:total,y:0)"].join("\n"),true,true);
    const opts=optionsFor(f),loop=f.elements.find(e=>e.type==="forGroup");
    if(loop?.type!=="forGroup"||!loop.recordIterationFrame)throw Error("missing canonical source proof");
    const missing=f.elements.map(e=>{if(e.id!==loop.id)return e;const copy={...loop};delete copy.recordIterationFrame;return copy;});
    const changed={...opts,bindingVersions:{...opts.bindingVersions!,recordIterationSourceAuthority:[]}};
    await expect(rust.evaluate(missing,changed)).rejects.toThrow(/Record iteration frame/);
    const ts=evaluateElementsReferencePayload(missing,changed);
    expect(ts.errors.length).toBeGreaterThan(0);
    expect(ts.computedGeometry.filter(g=>g.kind==="point"&&(g.name?.includes("Mark")||g.name==="TotalMarker"))).toEqual([]);
  });

});
