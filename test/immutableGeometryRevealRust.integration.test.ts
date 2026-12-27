// @vitest-environment node
import { expect,inject,it } from "vitest";
import { compileFreshCanonicalText,isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { projectDslRevealImmutableGeometry,queryDslCanvasRevealSourceTarget } from "@nuinuicad/nui-language";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { currentImmutableRevealGeometry,immutableRevealGeometryBounds } from "../src/vscode/canvasImmutableGeometryReveal";
import { createRustStdioParityClient } from "./evaluationParitySupport";

it("#3041 uses exact authored immutable snapshots, optional presence and separate Module instances",async()=>{
  const text=["nui 1","point Origin=coordinate(x:100,y:200)","namespace A {","namespace B {",
    "const Snapshot:point=::Origin","const Maybe:point?=coordinate(x:11,y:12)","const Absent:point?=none",
    "}","}","module M(dx:number) {"," const Local:path=arc(center:(dx,0),radius:5,start:0,end:180)",
    " export { Out: Local }","}","instance One=M(dx:20)","instance Two=M(dx:80)",
    "point OneStart=from(source:One.Out#start)","point TwoStart=from(source:Two.Out#start)","const Length:number=One.Out#length",
    "const L:line=segment(start:(0,0),end:(10,0))","line Right=segment(start:(10,0),end:(10,10))",
    "const Turn:number=lineAngle(L#end,Right#start)",
    "module Alias(dx:number){"," point P=coordinate(x:dx,y:0)"," line E=segment(start:(dx,0),end:(dx+10,0))",
    " const SavedPoint:point=P"," const SavedLine:line=E"," export { OutPoint: SavedPoint, OutLine: SavedLine }","}",
    "instance AliasOne=Alias(dx:0)","instance AliasTwo=Alias(dx:80)",
    "point AliasPoint=from(source:AliasOne.OutPoint)","point AliasOther=from(source:AliasTwo.OutPoint)",
    "point AliasEnd=from(source:AliasOne.OutLine#end)","const AliasLength:number=AliasOne.OutLine#length",
    "const AliasTurn:number=lineAngle(AliasOne.OutLine#end,Right#start)",
    "module Wrapper(dx:number){"," instance Child=Alias(dx:dx)"," export { OutPoint: Child.OutPoint, OutLine: Child.OutLine }","}",
    "module Wrapper2(dx:number){"," instance Child=Wrapper(dx:dx)"," export { OutPoint: Child.OutPoint, OutLine: Child.OutLine }","}",
    "instance OuterOne=Wrapper2(dx:0)","instance OuterTwo=Wrapper2(dx:80)",
    "point OuterPoint=from(source:OuterOne.OutPoint)","point OuterOther=from(source:OuterTwo.OutPoint)",
    "point OuterEnd=from(source:OuterTwo.OutLine#end)","const OuterLength:number=OuterOne.OutLine#length",
    "const OuterTurn:number=lineAngle(OuterOne.OutLine#end,Right#start)",
    "module View(Via:instance Alias){"," line Right=segment(start:(10,0),end:(10,10))",
    " const Rotation:number=lineAngle(Via.OutLine#end,Right#start)"," const Size:number=Via.OutLine#length",
    " export { Out: Via.OutLine }","}","instance Viewer=View(Via:AliasOne)",
    "point ViewEnd=from(source:Viewer.Out#end)",
    "line Backing=segment(start:(0,0),end:(10,0))","const LAlias:line=Backing",
    "module Param(Via:line){"," line R=segment(start:(10,0),end:(10,10))",
    " const Rotation:number=lineAngle(Via#end,R#start)"," point Read=from(source:Via#end)",
    " const Size:number=Via#length"," export { Read }","}","instance ParamOne=Param(Via:LAlias)",
    "record Rec(rail:line)","const Record:Rec=Rec(rail:LAlias)","const RecordAngle:number=lineAngle(Record.rail#end,Right#start)"].join("\n");
  const result=compileFreshCanonicalText(text,true);
  expect(result.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  if(!result.doc||!isLastGoodDslDocument(result.doc))throw Error("No complete compiled document");
  const compiled=result.doc,elements=compiled.document.elements;
  const prepared=prepareRustEvaluation(elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown as string;
  expect(typeof binary).toBe("string");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try{
    const evaluated=evaluationPayloadToResult(await rust.evaluateInput(prepared.input));
    expect(evaluated.errors).toEqual([]);expect(evaluated.geometryValueErrors??[]).toEqual([]);
    const project=(fragment:string,offset=1)=>{
      const hit=queryDslCanvasRevealSourceTarget({source:{normalizedSource:text,sourceRevision:compiled.spans.sourceMap.sourceRevision},
        compiled,position:text.indexOf(fragment)+offset});
      expect(hit.status,fragment).toBe("resolved");
      if(hit.status!=="resolved")throw Error("No target "+fragment);
      return projectDslRevealImmutableGeometry({target:hit.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime});
    };
    const snapshot=project("Snapshot:point"),maybe=project("Maybe:point?"),absent=project("Absent:point?");
    expect(snapshot&&currentImmutableRevealGeometry(evaluated,snapshot)).toEqual({kind:"point",point:{x:100,y:200},displayName:"A::B::Snapshot"});
    const sourceTarget=queryDslCanvasRevealSourceTarget({source:{normalizedSource:text,sourceRevision:compiled.spans.sourceMap.sourceRevision},
      compiled,position:text.indexOf("Snapshot:point")+1});
    if(sourceTarget.status!=="resolved")throw Error("Missing snapshot target");
    const unnamed=projectDslRevealImmutableGeometry({target:sourceTarget.target,compiled:{...compiled,sourceLexicalNamespace:undefined},
      elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime});
    expect(unnamed&&currentImmutableRevealGeometry(evaluated,unnamed)).toEqual({kind:"point",point:{x:100,y:200}});
    expect(maybe&&currentImmutableRevealGeometry(evaluated,maybe)).toEqual({kind:"point",point:{x:11,y:12},displayName:"A::B::Maybe"});
    expect(absent).not.toBeNull();expect(absent&&currentImmutableRevealGeometry(evaluated,absent)).toBeNull();
    expect(project("Local:path")).toBeNull(); // two realizations; never choose the first
    const one=project("One.Out#start"),two=project("Two.Out#start");
    expect(one?.occurrence.instancePath).not.toEqual(two?.occurrence.instancePath);
    expect(one&&currentImmutableRevealGeometry(evaluated,one)).toEqual({kind:"point",point:{x:25,y:0},displayName:"One::Local.start"});
    expect(two&&currentImmutableRevealGeometry(evaluated,two)).toEqual({kind:"point",point:{x:85,y:0},displayName:"Two::Local.start"});
    const whole=project("One.Out#length"),path=whole&&currentImmutableRevealGeometry(evaluated,whole);
    expect(path&&immutableRevealGeometryBounds(path)).toEqual({minX:15,maxX:25,minY:0,maxY:5});
    const endpoint=project("L#end");
    expect(endpoint&&currentImmutableRevealGeometry(evaluated,endpoint)).toEqual({kind:"point",point:{x:10,y:0},displayName:"L.end"});
    const aliasOne=project("AliasOne.OutPoint"),aliasTwo=project("AliasTwo.OutPoint");
    expect(aliasOne?.occurrence.instancePath).not.toEqual(aliasTwo?.occurrence.instancePath);
    expect(aliasOne&&currentImmutableRevealGeometry(evaluated,aliasOne)).toEqual({kind:"point",point:{x:0,y:0},displayName:"AliasOne::SavedPoint"});
    expect(aliasTwo&&currentImmutableRevealGeometry(evaluated,aliasTwo)).toEqual({kind:"point",point:{x:80,y:0},displayName:"AliasTwo::SavedPoint"});
    const aliasEnd=project("AliasOne.OutLine#end");
    expect(aliasEnd&&currentImmutableRevealGeometry(evaluated,aliasEnd)).toEqual({kind:"point",point:{x:10,y:0},displayName:"AliasOne::SavedLine.end"});
    const aliasLength=project("AliasOne.OutLine#length");
    expect(aliasLength&&immutableRevealGeometryBounds(currentImmutableRevealGeometry(evaluated,aliasLength)!))
      .toEqual({minX:0,maxX:10,minY:0,maxY:0});
    const aliasBuiltin=project("lineAngle(AliasOne.OutLine#end",11);
    expect(aliasBuiltin&&currentImmutableRevealGeometry(evaluated,aliasBuiltin)).toEqual({kind:"point",point:{x:10,y:0},displayName:"AliasOne::SavedLine.end"});
    const outerOne=project("OuterOne.OutPoint"),outerTwo=project("OuterTwo.OutPoint");
    expect(outerOne?.occurrence.instancePath).toHaveLength(3);
    expect(outerOne?.occurrence.instancePath).not.toEqual(outerTwo?.occurrence.instancePath);
    expect(outerOne&&currentImmutableRevealGeometry(evaluated,outerOne)).toEqual({kind:"point",point:{x:0,y:0},displayName:"OuterOne::Child::Child::SavedPoint"});
    expect(outerTwo&&currentImmutableRevealGeometry(evaluated,outerTwo)).toEqual({kind:"point",point:{x:80,y:0},displayName:"OuterTwo::Child::Child::SavedPoint"});
    const outerEnd=project("OuterTwo.OutLine#end");
    expect(outerEnd&&currentImmutableRevealGeometry(evaluated,outerEnd)).toEqual({kind:"point",point:{x:90,y:0},displayName:"OuterTwo::Child::Child::SavedLine.end"});
    const outerLength=project("OuterOne.OutLine#length");
    expect(outerLength&&immutableRevealGeometryBounds(currentImmutableRevealGeometry(evaluated,outerLength)!))
      .toEqual({minX:0,maxX:10,minY:0,maxY:0});
    const exactOuter=queryDslCanvasRevealSourceTarget({source:{normalizedSource:text,sourceRevision:compiled.spans.sourceMap.sourceRevision},
      compiled,position:text.indexOf("OuterOne.OutPoint")+1});
    if(exactOuter.status!=="resolved")throw Error("Missing forwarded source target");
    expect(projectDslRevealImmutableGeometry({target:exactOuter.target,
      compiled:{...compiled,geometryValueProgram:compiled.geometryValueProgram?.filter(entry=>
        !(outerOne&&entry.occurrence.sourceStatementId===outerOne.occurrence.sourceStatementId&&
          JSON.stringify(entry.occurrence.instancePath)===JSON.stringify(outerOne.occurrence.instancePath)))},
      elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime})).toBeNull();
        const outerBuiltin=project("lineAngle(OuterOne.OutLine#end",11);
    expect(outerBuiltin&&currentImmutableRevealGeometry(evaluated,outerBuiltin)).toEqual({kind:"point",point:{x:10,y:0},displayName:"OuterOne::Child::Child::SavedLine.end"});
    const viewBuiltin=project("Via.OutLine#end"),viewLength=project("Via.OutLine#length");
    expect(viewBuiltin&&currentImmutableRevealGeometry(evaluated,viewBuiltin)).toEqual({kind:"point",point:{x:10,y:0},displayName:"AliasOne::SavedLine.end"});
    expect(viewLength&&immutableRevealGeometryBounds(currentImmutableRevealGeometry(evaluated,viewLength)!))
      .toEqual({minX:0,maxX:10,minY:0,maxY:0});
    const viewEnd=project("Viewer.Out#end");
    expect(viewEnd&&currentImmutableRevealGeometry(evaluated,viewEnd)).toEqual({kind:"point",point:{x:10,y:0},displayName:"AliasOne::SavedLine.end"});
    const paramBuiltin=project("Via#end"),paramLength=project("Via#length"),recordEnd=project("Record.rail#end");
    expect(paramBuiltin&&currentImmutableRevealGeometry(evaluated,paramBuiltin)).toEqual({kind:"point",point:{x:10,y:0},displayName:"LAlias.end"});
    expect(paramLength&&immutableRevealGeometryBounds(currentImmutableRevealGeometry(evaluated,paramLength)!))
      .toEqual({minX:0,maxX:10,minY:0,maxY:0});
    expect(recordEnd&&currentImmutableRevealGeometry(evaluated,recordEnd)).toEqual({kind:"point",point:{x:10,y:0},displayName:"LAlias.end"});
    expect(elements.some(row=>["Snapshot","Maybe","Absent","Local"].includes(row.name))).toBe(false);
    expect([...evaluated.computedGeometry.values()].some(row=>["Snapshot","Maybe","Absent","Local"].includes(row.name))).toBe(false);
  }finally{await rust.dispose();}
},60_000);

it("#3076 does not broaden immutable Reveal to an unsupported mapped-member source role",()=>{
  const text=["nui 1","namespace A {","const points:point[]=[(1,2),(3,4)]",
    "const mapped:point[]=for item in points { coordinate(x:item#x+10,y:item#y) }",
    "line Selected=segment(start:mapped[0],end:mapped[1])","}"].join("\n");
  const compile=compileFreshCanonicalText(text,true,true);
  expect(compile.diagnostics).toEqual([]);
  const compiled=compile.doc;if(!isLastGoodDslDocument(compiled))throw Error("invalid mapped fixture");
  for(const index of [0,1]){
    const target=queryDslCanvasRevealSourceTarget({source:{normalizedSource:text,sourceRevision:compiled.spans.sourceMap.sourceRevision},
      compiled,position:text.indexOf(`mapped[${index}]`)+1});
    expect(target.status).toBe("resolved");
    if(target.status!=="resolved")throw Error("mapped target not resolved");
    expect(projectDslRevealImmutableGeometry({target:target.target,compiled,elements:compiled.document.elements,
      moduleGeometryRuntime:compiled.moduleGeometryRuntime})).toBeUndefined();
  }
});

it.each([
  {name:"conditional",body:["if (true) {","instance I=M(x:7)","point Read=from(source:I.Out)","}"],label:"I::Local",x:7},
  {name:"namespace conditional",body:["namespace Outer {","if (true) {","instance I=M(x:7)","point Read=from(source:I.Out)","}","}"],label:"Outer::I::Local",x:7},
  {name:"single repeated instance",body:["const values:number[]=[1]","for i in values {","instance I=M(x:i)","point Read=from(source:I.Out)","}"],label:"I[0]::Local",x:1},
  {name:"nested repeated instance",body:["namespace Outer {","for i in range(min:1,max:1,step:1){","for j in range(min:5,max:5,step:1){","instance I=M(x:i+j)","point Read=from(source:I.Out)","}","}","}"],label:"Outer::I[0]::Local",x:6},
  {name:"ambiguous repeated instance",body:["const values:number[]=[1,5]","for i in values {","instance I=M(x:i)","point Read=from(source:I.Out)","}"],label:undefined,x:5}
])("#3076 $name uses actual native generated identity or remains unnamed",async({body,label,x})=>{
  const text=["nui 1","module M(x:number){","const Local:point=coordinate(x:x,y:2)","export {Out:Local}","}",...body].join("\n");
  const compile=compileFreshCanonicalText(text,true,true);expect(compile.diagnostics).toEqual([]);
  const compiled=compile.doc;if(!isLastGoodDslDocument(compiled))throw Error("invalid control fixture");
  const elements=compiled.document.elements;
  const prepared=prepareRustEvaluation(elements,buildEvaluationOptions({compiledDocument:compiled}));
  expect(prepared.rustEligible).toBe(true);
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown as string;
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try {
    const evaluated=evaluationPayloadToResult(await rust.evaluateInput(prepared.input));
    expect(evaluated.errors).toEqual([]);
    for(const token of ["Local:point","I.Out"]){
      const target=queryDslCanvasRevealSourceTarget({source:{normalizedSource:text,sourceRevision:compiled.spans.sourceMap.sourceRevision},
        compiled,position:text.indexOf(token)+1});
      expect(target.status).toBe("resolved");if(target.status!=="resolved")throw Error("missing control target");
      const projected=projectDslRevealImmutableGeometry({target:target.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime});
      expect(projected).not.toBeNull();expect(projected).not.toBeUndefined();
      if(!projected)throw Error("missing immutable projection");
      const expected={kind:"point",point:{x,y:2},...(label?{displayName:label}:{})};
      expect(currentImmutableRevealGeometry(evaluated,projected,elements)).toEqual(expected);
      if (projected.generatedDisplayName) {
        expect(currentImmutableRevealGeometry({...evaluated,forGroupGeneratedRows:[]},projected,elements)).toEqual({kind:"point",point:{x,y:2}});
        const owner=projected.generatedDisplayName.parts.findLast(part=>part.generatedOwnerId)?.generatedOwnerId;
        const row=evaluated.forGroupGeneratedRows?.find(candidate=>candidate.templateElementId===owner);
        expect(row).toBeDefined();
        const duplicate={...evaluated,forGroupGeneratedRows:[...evaluated.forGroupGeneratedRows??[],row!]};
        expect(currentImmutableRevealGeometry(duplicate,projected,elements)).toEqual({kind:"point",point:{x,y:2}});
        const invalid={...evaluated,forGroupGeneratedRows:evaluated.forGroupGeneratedRows?.map(candidate=>
          candidate.templateElementId===owner?{...candidate,generatedElementId:"unproved"}:candidate)};
        expect(currentImmutableRevealGeometry(invalid,projected,elements)).toEqual({kind:"point",point:{x,y:2}});
      }
    }
  } finally {await rust.dispose();}
});

it("#3277 inherited generated Module ownership cannot Reveal a lexical-loop const or an earlier undemanded-frame value",async()=>{
  const text=["nui 1","module M(x:number){",
    "const Local:point=coordinate(x:x,y:2)",
    "if(x==1){","point Read=from(source:Local)","}",
    "for j in range(min:1,max:1,step:1){",
    "point Anchor=coordinate(x:j,y:4)","const Lexical:point=Anchor","}","}",
    "for i in range(min:1,max:2,step:1){","instance I=M(x:i)","}"].join("\n");
  const compile=compileFreshCanonicalText(text,true,true);
  expect(compile.diagnostics).toEqual([]);
  const compiled=compile.doc;if(!isLastGoodDslDocument(compiled))throw Error("invalid frame fixture");
  const elements=compiled.document.elements;
  const project=(token:string)=>{
    const target=queryDslCanvasRevealSourceTarget({source:{normalizedSource:text,sourceRevision:compiled.spans.sourceMap.sourceRevision},
      compiled,position:text.indexOf(token)+1});
    expect(target.status).toBe("resolved");if(target.status!=="resolved")throw Error("missing frame target");
    return projectDslRevealImmutableGeometry({target:target.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime});
  };
  const local=project("Local:point");expect(local?.generatedDisplayName).toBeDefined();
  expect(project("Lexical:point")).toBeNull();
  if(!local)throw Error("missing generated projection");
  const prepared=prepareRustEvaluation(elements,buildEvaluationOptions({compiledDocument:compiled}));
  expect(prepared.rustEligible).toBe(true);
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const reference=evaluateElementsReferencePayload(elements,buildEvaluationOptions({compiledDocument:compiled}));
    for(const payload of [reference,await rust.evaluateInput(prepared.input)]){
      const evaluated=evaluationPayloadToResult(payload);
      expect(evaluated.errors).toEqual([]);
      const reads=[...evaluated.computedGeometry.values()].filter(row=>row.kind==="point"&&row.name?.endsWith("Read"));
      expect(reads.map(row=>row.kind==="point"?row.x:null)).toEqual([1]);
      expect(currentImmutableRevealGeometry(evaluated,local,elements)).toBeNull();
    }
  }finally{await rust.dispose();}
});
