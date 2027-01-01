import { describe, expect, it } from "vitest";
import { occurrenceStyleProperties, resolveOccurrenceStyles } from "./occurrenceStyle";
import { effectiveDrawingModifierRuntimeById } from "./elementActivity";
import type { OccurrenceStyleApplication, OccurrenceStyleBody } from "./occurrenceStyle";

const application = (style:string,instancePath:readonly string[],order:number):OccurrenceStyleApplication =>
  ({site:style+"-"+order,style,instancePath,order});
const body = (id:string,instancePath:readonly string[],applications:readonly OccurrenceStyleApplication[]):OccurrenceStyleBody =>
  ({id,type:"line",instancePath,applications});
const styles = [
  {id:"internal",name:"seam",properties:{widthPx:2,lineType:"dashed",color:"#Aa00ff",fill:"accent",fillOpacity:.75}},
  {id:"caller",name:"outer",properties:{color:"warning",widthPx:0}},
  {id:"clear",name:"clear",properties:{fill:"none",fillOpacity:0,color:undefined}},
  {id:"late",name:"late",properties:{color:"info"}},
];

describe("verified occurrence style attributes",()=>{
  it("uses the existing canonical property resolver with definition before caller and later within a scope",()=>{
    const bodies=[
      body("left.outline.top",["left"],[
        application("caller",[],1),application("internal",["left"],8),application("clear",[],3),application("late",[],2)
      ]),
      body("right.outline.top",["right"],[application("internal",["right"],8)])
    ];
    const actual=resolveOccurrenceStyles(bodies,styles)!;
    const canonical=effectiveDrawingModifierRuntimeById([
      {id:"left.outline.top",type:"line",activity:"visible",orderedStyleContributions:["internal","caller","late","clear"].map(modifierSourceIdentity=>({modifierSourceIdentity,ownerElementId:"left.outline.top"}))},
      {id:"right.outline.top",type:"line",activity:"visible",orderedStyleContributions:[{modifierSourceIdentity:"internal",ownerElementId:"right.outline.top"}]}
    ],[
      {name:"seam",sourceIdentity:"internal",widthPx:2,lineType:"dashed",color:{kind:"fixed",hex:"#aa00ff"},fill:{kind:"themeRole",role:"accent"},fillOpacity:.75},
      {name:"outer",sourceIdentity:"caller",color:{kind:"themeRole",role:"warning"},widthPx:0},
      {name:"clear",sourceIdentity:"clear",fill:{kind:"none"},fillOpacity:0},
      {name:"late",sourceIdentity:"late",color:{kind:"themeRole",role:"info"}}
    ]);
    expect(actual).toEqual(canonical);
    const left=actual.get("left.outline.top")!.resolution,right=actual.get("right.outline.top")!.resolution;
    expect(left.widthPx.value).toBe(0);
    expect(left.lineType.value).toBe("dashed");
    expect(left.color.value).toEqual({kind:"themeRole",role:"info"});
    expect(left.fill.value).toEqual({kind:"none"});
    expect(left.fillOpacity.value).toBe(0);
    expect(right.widthPx.value).toBe(2);
    expect(right.fillOpacity.value).toBe(.75);
  });
  it("keeps an inherited fill when only stroke is suppressed and keeps text background separate",()=>{
    const definitions=[...styles,{id:"label",name:"label",properties:{background:"muted"}}];
    const resolved=resolveOccurrenceStyles([
      body("outline",["left"],[application("caller",[],2),application("internal",["left"],1)]),
      {id:"caption",type:"text",instancePath:["left"],applications:[application("label",[],3)]}
    ],definitions)!;
    const line=resolved.get("outline")!.resolution;
    expect(line.widthPx.value).toBe(0);
    expect(line.fill.value).toEqual({kind:"themeRole",role:"accent"});
    expect(resolved.get("caption")!.resolution.background.value).toEqual({kind:"themeRole",role:"muted"});
  });
  it("rejects unknown styles, conflicting scope and duplicate occurrence/application evidence",()=>{
    const left=body("left",["left"],[application("internal",["left"],0)]);
    for(const bodies of [
      [left,left],
      [body("left",["left"],[application("internal",["right"],0)])],
      [body("left",["left"],[application("missing",[],0)])],
      [body("left",["left"],[application("internal",[],0),application("late",[],0)])],
      [body("left",["left"],[application("internal",[],0),application("internal",[],0)])]
    ])expect(resolveOccurrenceStyles(bodies,styles)).toBeUndefined();
    expect(resolveOccurrenceStyles([left],[styles[0]!,styles[0]!])).toBeUndefined();
  });
  it("recognizes only shared valid style values with omission distinct from none",()=>{
    expect(occurrenceStyleProperties({widthPx:0,fillOpacity:1,color:"#ABCDEF",fill:"none",lineType:"dotted",background:undefined}))
      .toEqual({widthPx:0,fillOpacity:1,color:{kind:"fixed",hex:"#abcdef"},fill:{kind:"none"},lineType:"dotted"});
    for(const value of [
      null,[],{widthPx:-1},{widthPx:Infinity},{widthPx:"1px"},{fillOpacity:1.1},{fillOpacity:NaN},{color:"#fff"},{color:"none"},
      {fill:"unknown"},{lineType:"thick"},{visible:"yes"},{enabled:false},{extra:1},{[Symbol()]:1},{get color(){throw new Error("not read")}}
    ])expect(occurrenceStyleProperties(value)).toBeUndefined();
  });
});
