import { describe,expect,it } from "vitest";
import { compileDslDocument } from "./dslDocument";
import { compileGeometrySetEffectiveAttributes } from "./geometrySetEffectiveAttributes";
import { DEFAULT_SOURCE_LAYER_ID } from "./sourceLexicalNamespaceIndex";

const styles=["style Thick {","width: 5px,","}","style Red {","color: #cc1122,","}","style Blue {","color: #1234ee,","}"];
const compile=(lines:string[])=>compileDslDocument(lines.join("\n"),{namespaceTransition:true});

describe("ordered apply attribute projection",()=>{
  it("merges direct and apply contributions by source order and keeps independent attributes",()=>{
    const compiled=compile([
      "nui 1","layer Draft","layer Finish",...styles,"group A=[P,Q]","apply A(layer:Draft,style:Blue)",
      "point P[Thick,Red] in Finish=coordinate(x:1,y:2)","point Q[Thick] in default=coordinate(x:3,y:4)",
      "group OnlyP=[P]","apply OnlyP(style:Blue)","apply OnlyP(layer:default)"
    ]);
    expect(compiled.diagnostics).toEqual([]);
    const result=compileGeometrySetEffectiveAttributes(compiled);
    expect(result.diagnostics).toEqual([]);
    const byName=(name:string)=>result.attributes.get(compiled.document!.elements.find(e=>e.name===name)!.id)!;
    const names=(name:string)=>byName(name).style?.map(entry=>compiled.document!.modifiers!.find(m=>m.sourceIdentity===entry.modifierSourceIdentity)?.name);
    expect(names("P")).toEqual(["Blue","Thick","Red","Blue"]);
    expect(names("Q")).toEqual(["Blue","Thick"]);
    expect(byName("P").layer?.layerIdentity).toBe(DEFAULT_SOURCE_LAYER_ID);
    expect(byName("Q").layer?.layerIdentity).toBe(DEFAULT_SOURCE_LAYER_ID);
    expect(byName("P").style?.filter(c=>c.applyStatementId)).toHaveLength(2);
  });
  it("retains source declaration and drawable identities when adding an apply",()=>{
    const baseText=["nui 1","layer Draft",...styles,
      "line P[Thick,Red]=segment(start:(1,2),end:(3,4))","group G=[P]"].join("\n");
    const baseline=compileDslDocument(baseText,{namespaceTransition:true});
    expect(baseline.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
    const assigned=baseline.statementMap!.statementIdByStatementIndex;
    const changed=compileDslDocument(baseText+"\napply G(layer:Draft,style:Blue)",{
      namespaceTransition:true,assignedStatementIds:assigned,assignedElementIds:assigned
    });
    expect(changed.diagnostics).toEqual([]);
    const old=baseline.document!.elements[0]!,next=changed.document!.elements[0]!;
    expect(next.id).toBe(old.id);
    expect(next.modifierSourceIdentities).toEqual(old.modifierSourceIdentities);
    expect(next.modifierNames).toEqual(old.modifierNames);
    expect(next.effectiveApplyLayer?.layerName).toBe("Draft");
    const {effectiveApplyLayer,orderedStyleContributions,...unchanged}=next;
    expect(effectiveApplyLayer).toBeDefined();
    expect(orderedStyleContributions).toHaveLength(3);
    expect(unchanged).toEqual(old);
    expect(changed.sourceElementsByStatementIndex.get(changed.statements.findIndex(s=>s.name==="P"))?.effectiveApplyLayer).toBeUndefined();
  });
  it("applies the outer caller's style to only its selected instance and retains inner style binding",()=>{
    const compiled=compile([
      "nui 1","layer Draft","style Blue {","color: #1234ee,","}",
      "module Piece() {","layer Private","style Thick {","width: 5px,","}",
      "style Red {","color: #cc1122,","}","point P[Thick,Red] in Private=coordinate(x:1,y:2)","group Local=[P]","}",
      "instance A=Piece()","instance B=Piece()","group Both=[A,B]","group Single=[A]","apply Single(layer:Draft,style:Blue)"
    ]);
    expect(compiled.diagnostics).toEqual([]);
    const result=compileGeometrySetEffectiveAttributes(compiled);
    expect(result.diagnostics).toEqual([]);
    const applied=[...result.attributes];
    expect(applied).toHaveLength(1);
    const [target,value]=applied[0]!;
    const source=compiled.moduleMaterialization!.originByRuntimeElementId.get(target)!;
    const a=compiled.document!.elements.find(e=>e.name==="A")!;
    expect(source.instancePath).toEqual(compiled.moduleMaterialization!.originByRuntimeElementId.get(a.id)!.instancePath);
    expect(value.style?.map(entry=>compiled.document!.modifiers!.find(m=>m.sourceIdentity===entry.modifierSourceIdentity)?.name)).toEqual(["Thick","Red","Blue"]);
    expect(value.layer).toMatchObject({layerName:"Draft",ownerInstancePath:[]});
  });
});

it("does not hide a dependent Style cycle when both winning Styles come from apply",()=>{
  const compiled=compile([
    "nui 1","style One {","color: B#style#color,","}","style Two {","color: A#style#color,","}",
    "line A=segment(start:(0,0),end:(20,0))","line B=segment(start:(0,1),end:(20,1))",
    "group GA=[A]","group GB=[B]","apply GA(style:One)","apply GB(style:Two)"
  ]);
  expect(compiled.document).toBeNull();
  expect(compiled.diagnostics.map(d=>d.code)).toContain("dependency-cycle");
  expect(compiled.diagnostics.find(d=>d.code==="dependency-cycle")?.message).toMatch(/A#style#color|B#style#color/);
});
