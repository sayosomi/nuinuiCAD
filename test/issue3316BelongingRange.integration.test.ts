import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {compileFreshCanonicalText,isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildRecordImport} from "./issue1439Support";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {evaluationPayloadToResult} from "../src/geometry/evaluationPayload";
import {createRustStdioParityClient} from "./evaluationParitySupport";
import {belongingRangeChoiceItems,createBelongingRangeSelectionIndex,type BelongingRangeSubject} from "../src/model/belongingRangeSelection";
import {indexGeneratedCanvasSelection} from "../src/model/generatedCanvasSelection";
import {projectCanvasLayerPresentation} from "../src/model/canvasLayerPresentation";
import {selectContainerDeclarationTemplates} from "@nuinuicad/nui-language";
import {resolveContainerMembershipFrames} from "../src/model/containerRevealMembership";
import type {EvaluationResult} from "../src/types/geometry";

const scopeSource=[
 "nui 1","point Loose=coordinate(x:0,y:0)","point Free=coordinate(x:20,y:0)",
 "namespace Outer {","line C=segment(start:(3,0),end:(4,0))","namespace Inner {",
 "line A=segment(start:(1,0),end:(2,0))","line B=segment(start:(1,1),end:(2,1))","}",
 "const Hidden:point=coordinate(x:10,y:0)","}","group First=[Outer::Inner::A]","group Both=Outer::Inner::*",
 "group Overlap=[Outer::Inner::A,Loose]","group All=[Both,Outer::C]"
].join("\n");
const leafBody=[
 "module Leaf(X:number){","namespace Local {","line Mark=segment(start:(X,0),end:(X+1,0))",
 "line Peer=segment(start:(X+2,0),end:(X+3,0))","}","line Own=segment(start:(X+4,0),end:(X+5,0))","}",
 "export module Parent(X:number){","instance Child=Leaf(X:X)","line Other=segment(start:(X+6,0),end:(X+7,0))","}"
];
const calls=["instance One=Parent(X:10)","for i in range(min:1,max:2,step:1){","instance Gen=Parent(X:i*100)","}"];

describe("#3316 canonical belonging-range selection",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{const binary=inject("rustStdioParityBinaryPath" as never) as unknown;if(typeof binary!=="string")throw Error("Expected exact native binary");rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});});
 afterAll(()=>rust?.dispose());
 const verify=async(source:string,check:(f:{
   c:ReturnType<typeof compileFreshCanonicalText>["doc"];ev:EvaluationResult;frame:object;
   index:ReturnType<typeof createBelongingRangeSelectionIndex>;templates:ReturnType<typeof indexGeneratedCanvasSelection>;
   id:(name:string)=>string;names:(subjects:readonly BelongingRangeSubject[])=>string[];
   marks:(subject:BelongingRangeSubject)=>number[]
 })=>void,saved?:Record<string,string>)=>{
   const compiled=saved?(await buildRecordImport(source,saved,undefined,true)).compiled:compileFreshCanonicalText(source,true,true).doc;
   expect(compiled.diagnostics).toEqual([]);
   if(!isLastGoodDslDocument(compiled))throw Error("Missing formal source");
   const elements=compiled.document.elements,opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined});
   for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
     expect(payload.errors).toEqual([]);
     const ev=evaluationPayloadToResult(payload),frame={},index=createBelongingRangeSelectionIndex({compiled,evaluation:ev,frameToken:frame,showCanvasPoints:true});
     const templates=indexGeneratedCanvasSelection({elements,evaluation:ev,frame});
     const id=(name:string)=>{const hits=elements.filter(e=>e.name===name);expect(hits).toHaveLength(1);return hits[0]!.id;};
     const names=(subjects:readonly BelongingRangeSubject[])=>subjects.map(s=>s.name);
     const marks=(subject:BelongingRangeSubject)=>subject.visibleMemberIds.map(id=>{
       const g=ev.computedGeometry.get(id);if(g?.kind!=="line")throw Error("Expected line");return g.start.x;
     });
     check({c:compiled,ev,frame,index,templates,id,names,marks});
   }
 };
 it("distinguishes same-name overlapping group choices in both languages",async()=>{
   const text=["nui 1","line Shared=segment(start:(0,0),end:(10,0))",
     "namespace Left {","group Set=[::Shared]","}",
     "namespace Right {","group Set=[::Shared]","}"].join("\n");
   await verify(text,({index,id})=>{
     const result=index.resolve({kind:"drawables",ordinaryIds:[id("Shared")],generated:[]});
     if(result.status!=="ready")throw Error(result.reason);
     expect(result.candidates.map(subject=>subject.name)).toEqual(["Set","Set"]);
     for(const japanese of [false,true]){
       const items=belongingRangeChoiceItems(result.candidates,japanese);
       expect(items.map(item=>item.label)).toEqual(["Set","Set"]);
       expect(new Set(items.map(item=>item.description)).size).toBe(2);
       expect(items.map(item=>item.description)).toEqual([expect.stringContaining("Left::Set"),expect.stringContaining("Right::Set")]);
       expect(items.every(item=>item.description.includes(japanese?"1 図形":"1 drawable"))).toBe(true);
     }
   });
 });
 it("nearest lexical ancestry and explicit group overlaps do not invent a tree",async()=>{
   await verify(scopeSource,({index,id,names})=>{
     const select=(...ordinaryIds:string[])=>index.resolve({kind:"drawables",ordinaryIds,generated:[]});
     const ready=(value:ReturnType<typeof select>)=>{expect(value.status).toBe("ready");return value.status==="ready"?value.candidates:[];};
     const candidates=ready(select(id("A")));
     expect(names(candidates)).toEqual(["Inner","First","Both","Overlap","All"]);
     const inner=candidates[0]!;
     expect(inner.visibleMemberIds).toEqual([id("A"),id("B")]);
     expect(inner.membership.owner).toBeUndefined();
     expect(names(ready(index.resolve({kind:"range",subject:inner})))).toEqual(["Outer","All"]);
     const outer=ready(index.resolve({kind:"range",subject:inner}))[0]!;
     expect(outer.visibleMemberIds).toEqual([id("C"),id("A"),id("B")]);
     expect(ready(index.resolve({kind:"range",subject:outer}))).toEqual([]);
     expect(names(ready(select(id("A"),id("B"))))).toEqual(["Inner","Both","All"]);
     expect(names(ready(select(id("A"),id("Loose"))))).toEqual(["Overlap"]);
     expect(ready(select(id("Free")))).toEqual([]);
     expect(select(id("A"),id("A")).status).toBe("invalid");
     expect(select("made-up")).toMatchObject({status:"invalid"});
   });
 });
 for(const saved of [false,true])it(`actual static/nested/generated Module memberships are distinct (${saved?"saved":"local"})`,async()=>{
   const local=["nui 1",...leafBody,...calls].join("\n");
   const source=saved?["nui 1",'import "./lib.nui" as lib',...calls.map(s=>s.replace("=Parent(","=lib::Parent("))].join("\n"):local;
   await verify(source,({c,ev,index,templates,names,marks})=>{
     const matches=[...ev.computedGeometry.values()].filter(g=>g.kind==="line"&&[10,100,200].includes(g.start.x)).map(g=>g.elementId);
     expect(matches).toHaveLength(3);
     for(const [i,elementId] of matches.entries()){
       const token=templates.get(elementId);
       const result=index.resolve({kind:"drawables",ordinaryIds:token?[]:[elementId],generated:token?[token]:[]});
       expect(result.status).toBe("ready");
       if(result.status!=="ready")continue;
       expect(names(result.candidates)).toEqual(["Local"]);
       const local=result.candidates[0]!,expected=[10,100,200][i]!;
       expect(marks(local)).toEqual([expected,expected+2]);
       expect(local.membership.owner?.runtimeElementId).toBeDefined();
       if(token)expect(local.membership.owner?.generatedOccurrence?.occurrencePath).toEqual(token.occurrencePath);
       const child=index.resolve({kind:"range",subject:local});
       expect(child.status).toBe("ready");
       if(child.status!=="ready")continue;
       expect(names(child.candidates)).toEqual(["Child"]);
       expect(marks(child.candidates[0]!)).toEqual([expected,expected+2,expected+4]);
       const parent=index.resolve({kind:"range",subject:child.candidates[0]!});
       if(i===0){
         const ordinary=index.resolve({kind:"drawables",ordinaryIds:[child.candidates[0]!.membership.owner!.runtimeElementId],generated:[]});
         expect(ordinary).toEqual(parent);
       }
       expect(parent.status).toBe("ready");
       if(parent.status!=="ready")continue;
       expect(names(parent.candidates)).toEqual([i===0?"One":"Gen"]);
       expect(marks(parent.candidates[0]!)).toEqual([expected,expected+2,expected+4,expected+6]);
       expect(index.resolve({kind:"range",subject:parent.candidates[0]!})).toEqual({status:"ready",candidates:[]});
     }
     const two=matches.slice(1).map(elementId=>templates.get(elementId)!);
     expect(index.resolve({kind:"drawables",ordinaryIds:[],generated:two})).toEqual({status:"ready",candidates:[]});
     expect(index.resolve({kind:"drawables",ordinaryIds:[],generated:[{...two[0]!,frame:{}}]})).toMatchObject({status:"invalid",reason:"stale"});
     expect(c.document!.elements.some(e=>e.id===matches[1])).toBe(false);
   },saved?{"lib.nui":["nui 1",...leafBody].join("\n")}:undefined);
 });
 it("operation heads own only actual generated parts, never their source input",async()=>{
   const source=["nui 1","line Rail=segment(start:(0,3),end:(3,3))","line Other=segment(start:(0,4),end:(3,4))",
    "namespace Scope {","line Anchor=segment(start:(0,7),end:(3,7))",
    "extract Cut(source:Rail,parts:[Piece:start..end,Piece2:start..end])",
    "transformCopy Copies(startPoint:(0,3),endPoint:(5,3),parts:[Piece:Rail,Piece2:Other])","}"].join("\n");
   await verify(source,({index,c,names,id})=>{
     const rows=c.document!.elements.filter(e=>e.type==="materializedPath"&&e.name==="Piece");
     expect(rows).toHaveLength(2);
     for(const [i,row] of rows.entries()){
       const result=index.resolve({kind:"drawables",ordinaryIds:[row.id],generated:[]});
       expect(result.status).toBe("ready");if(result.status!=="ready")continue;
       expect(names(result.candidates)).toEqual([i===0?"Cut":"Copies"]);
       const subject=result.candidates[0]!;
       expect(subject.declaration.kind).toBe(i===0?"extract":"transformCopy");
       expect(subject.canonicalMemberIds).toHaveLength(2);
       expect(subject.canonicalMemberIds).not.toContain(id("Rail"));
       expect(subject.membership.owner).toBeUndefined();
       const outer=index.resolve({kind:"range",subject});
       expect(outer.status==="ready"&&names(outer.candidates)).toEqual(["Scope"]);
     }
     expect(index.resolve({kind:"drawables",ordinaryIds:[id("Rail")],generated:[]})).toEqual({status:"ready",candidates:[]});
   });
 });
 it("iteration-local namespace and Groups do not select sibling iterations (Reveal remains declaration-wide)",async()=>{
   const source=["nui 1","line Rail=segment(start:(0,0),end:(1,0))","namespace Outer {",
      "for i in range(min:1,max:2,step:1){","namespace Local {",
      "line A=segment(start:(i*10,0),end:(i*10+1,0))","line B=segment(start:(i*10+2,0),end:(i*10+3,0))","}",
      "group Both=Local::*","group WithStatic=[Local::A,::Rail]","}","}"].join("\n");
   await verify(source,({c,ev,index,templates,marks,names,id})=>{
     const local=index.subjects.filter(s=>s.name==="Local");
     expect(local).toHaveLength(2);
     expect(local.map(marks)).toEqual([[10,12],[20,22]]);
     const both=index.subjects.filter(s=>s.name==="Both");
     expect(both.map(marks)).toEqual([[10,12],[20,22]]);
     const scoped=index.subjects.filter(s=>s.name==="WithStatic");
     expect(scoped).toHaveLength(2);
     expect(scoped.map(s=>s.visibleMemberIds.includes(id("Rail")))).toEqual([true,true]);
     for(const subject of local){
       const token=templates.get(subject.visibleMemberIds[0]!)!;
       const result=index.resolve({kind:"drawables",ordinaryIds:[],generated:[token]});
       expect(result.status==="ready"&&names(result.candidates)).toEqual(["Local","Both","WithStatic"]);
       if(result.status==="ready")expect(result.candidates[0]).toBe(subject);
       const repeat=index.resolve({kind:"range",subject});
       expect(repeat.status==="ready"&&names(repeat.candidates)).toEqual(["Outer"]);
     }
     expect(index.resolve({kind:"drawables",ordinaryIds:[],generated:local.map(s=>templates.get(s.visibleMemberIds[0]!)!)})).toMatchObject({status:"ready",candidates:[expect.objectContaining({name:"Outer"})]});
     const declaration=local[0]!.declaration;
     const reveal=resolveContainerMembershipFrames(selectContainerDeclarationTemplates(c,declaration),c.document!.elements,ev);
     expect(reveal.status==="ready"&&reveal.frames.map(f=>f.members.length)).toEqual([4]);
   });
 });
 for(const saved of [false,true])it(`generated operation scope partitions actual output paths (${saved?"saved nested":"root"})`,async()=>{
   const body=["line Rail=segment(start:(0,3),end:(3,3))","for j in range(min:1,max:2,step:1){",
      "extract Cut(source:Rail,parts:[P:start..end,Q:start..end])",
      "transformCopy Copies(startPoint:(0,3),endPoint:(j*10,3),parts:[P:Rail,Q:Rail])","}"];
   const root=saved?["nui 1",'import "./lib.nui" as lib',"instance One=lib::T()","instance Two=lib::T()"].join("\n"):["nui 1",...body].join("\n");
   await verify(root,({index,templates,names,ev})=>{
     const expected=saved?4:2;
     for(const name of ["Cut","Copies"]){
       const subjects=index.subjects.filter(s=>s.name===name);
       expect(subjects).toHaveLength(expected);
       const all=new Set<string>();
       for(const subject of subjects){
         expect(subject.visibleMemberIds).toHaveLength(2);
         expect(subject.membership.operationOccurrencePath).toHaveLength(1);
         for(const member of subject.visibleMemberIds){
           expect(all.has(member)).toBe(false);all.add(member);
           const token=templates.get(member)!;
           const result=index.resolve({kind:"drawables",ordinaryIds:[],generated:[token]});
           expect(result.status==="ready"&&names(result.candidates)).toEqual([name]);
           if(result.status==="ready")expect(result.candidates[0]).toBe(subject);
           expect(ev.computedGeometry.has(member)).toBe(true);
         }
         if(saved){
           expect(subject.membership.owner?.runtimeElementId).toBeDefined();
           expect(subject.membership.owner?.generatedOccurrence).toBeUndefined();
           const outer=index.resolve({kind:"range",subject});
           expect(outer.status).toBe("ready");
           if(outer.status==="ready")expect(["One","Two"]).toContain(outer.candidates[0]?.name);
         }
       }
       expect(all.size).toBe(expected*2);
     }
   },saved?{"lib.nui":["nui 1","export module T(){",...body,"}"].join("\n")}:undefined);
 });
 it("visible selection gate, const exclusion, stale range and inactive members",async()=>{
   const source=["nui 1","layer Hide","namespace N {","line A=segment(start:(0,0),end:(2,0))",
      "line B in Hide=segment(start:(3,5),end:(4,5))","point P=coordinate(x:8,y:9)",
      "const C:point=coordinate(x:90,y:91)","if(false){","line Dormant=segment(start:(0,3),end:(2,3))","}","}","group G=N::*"].join("\n");
   await verify(source,({c,ev,index,id})=>{
     const elements=c.document!.elements;
     const presentation=projectCanvasLayerPresentation({compiledDocument:c,elements,evaluation:ev,sourceVisibility:true});
     const layers={...presentation,hiddenLayerIds:new Set(presentation.layers.filter(row=>row.label==="Hide").map(row=>row.id))};
     expect(layers.hiddenLayerIds.size).toBe(1);
     const hidden=createBelongingRangeSelectionIndex({compiled:c,evaluation:ev,frameToken:{},showCanvasPoints:false,canvasLayerPresentation:layers});
     const selected=hidden.resolve({kind:"drawables",ordinaryIds:[id("A")],generated:[]});
     expect(selected.status).toBe("ready");
     if(selected.status!=="ready")return;
     const subject=selected.candidates.find(s=>s.name==="N")!;
     expect(subject.visibleMemberIds).toEqual([id("A")]);
     expect(subject.canonicalMemberIds).toEqual([id("A"),id("B"),id("P")]);
     expect(hidden.resolve({kind:"drawables",ordinaryIds:[id("B")],generated:[]})).toMatchObject({status:"invalid"});
     expect(hidden.resolve({kind:"drawables",ordinaryIds:[id("P")],generated:[]})).toMatchObject({status:"invalid"});
     expect(hidden.resolve({kind:"drawables",ordinaryIds:[id("Dormant")],generated:[]})).toMatchObject({status:"invalid"});
     expect(index.resolve({kind:"range",subject})).toMatchObject({status:"invalid",reason:"stale"});
     // Equal roster Group is not a parent and no hidden geometry is selected.
     expect(hidden.resolve({kind:"range",subject})).toEqual({status:"ready",candidates:[]});
     const sameFrameReplacement=createBelongingRangeSelectionIndex({compiled:c,evaluation:ev,frameToken:subject.frameToken,showCanvasPoints:true});
     expect(sameFrameReplacement.resolve({kind:"range",subject})).toMatchObject({status:"invalid",reason:"stale"});
   });
 });
 it("ambiguous or forged generated identities and paths fail closed",async()=>{
   const source=["nui 1","namespace N {","for i in range(min:1,max:2,step:1){","line A=segment(start:(i*10,0),end:(i*10+1,0))","}","}"].join("\n");
   await verify(source,({c,ev,frame,index,templates})=>{
     const token=[...templates.values()][0]!;
     expect(index.resolve({kind:"drawables",ordinaryIds:[],generated:[{...token,ordinal:token.ordinal+1}]})).toMatchObject({status:"invalid"});
     expect(index.resolve({kind:"drawables",ordinaryIds:[],generated:[{...token,occurrencePath:[{...token.occurrencePath[0]!,iterationIndex:99}]}]})).toMatchObject({status:"invalid"});
     const retired={...token,visibilityToken:{}},current={...token,visibilityToken:{}};
     const issued=createBelongingRangeSelectionIndex({compiled:c,evaluation:ev,frameToken:frame,showCanvasPoints:true,
       generatedSelectionTokens:new Map([[token.generatedElementId,current]])});
     expect(issued.resolve({kind:"drawables",ordinaryIds:[],generated:[retired]})).toMatchObject({status:"invalid",reason:"stale"});
     expect(issued.resolve({kind:"drawables",ordinaryIds:[],generated:[{...current}]})).toMatchObject({status:"ready"});
     const rows=ev.forGroupGeneratedRows!;
     const duplicate={...ev,forGroupGeneratedRows:[...rows,rows[0]!]};
     const bad=createBelongingRangeSelectionIndex({compiled:c,evaluation:duplicate,frameToken:frame,showCanvasPoints:true});
     expect(bad.resolve({kind:"drawables",ordinaryIds:[],generated:[token]})).toMatchObject({status:"invalid"});
   });
 });

 it("one prepared reverse inventory serves repeated queries over many concrete frames",async()=>{
   const source=["nui 1","for i in range(min:0,max:199,step:1){","namespace Local {",
     "line A=segment(start:(i*10,0),end:(i*10+1,0))","line B=segment(start:(i*10+2,0),end:(i*10+3,0))","}",
     "group Pair=Local::*","}"].join("\n");
   await verify(source,({index,templates,names})=>{
     expect(index.subjects).toHaveLength(400);
     const locals=index.subjects.filter(s=>s.name==="Local");
     const seen=new Set<string>();
     for(const local of locals){
       expect(local.visibleMemberIds).toHaveLength(2);
       const token=templates.get(local.visibleMemberIds[0]!)!;
       const query={kind:"drawables" as const,ordinaryIds:[],generated:[token]};
       const first=index.resolve(query),second=index.resolve(query);
       expect(first.status==="ready"&&names(first.candidates)).toEqual(["Local","Pair"]);
       expect(first.status==="ready"&&first.candidates[0]).toBe(local);
       expect(second.status==="ready"&&second.candidates[0]).toBe(local);
       expect(seen.has(local.key)).toBe(false);seen.add(local.key);
       expect(index.resolve({kind:"range",subject:local})).toEqual({status:"ready",candidates:[]});
     }
     expect(seen.size).toBe(200);
   });
 });

});
