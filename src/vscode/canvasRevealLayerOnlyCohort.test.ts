import { expect, it } from "vitest";
import { compileDslDocument, projectDslRevealRuntimeTarget, queryDslCanvasRevealSourceTarget, effectiveDrawElementIds, effectiveEvaluationElementIds } from "@nuinuicad/nui-language";
import type { CadElement } from "../types/geometry";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { indexGeneratedCanvasSelection } from "../model/generatedCanvasSelection";
import { projectCanvasLayerPresentation } from "../model/canvasLayerPresentation";
import { exactDslCanvasRevealCandidates, resolveGeneratedDeclarationReveal } from "../dsl/dslCanvasRevealRuntime";
import { canvasRevealLayerOnlyCohort } from "./canvasRevealLayerOnlyCohort";

const fixture = (source: string, hiddenNames: readonly string[]) => {
  const compiled = compileDslDocument(source);
  if (!isLastGoodDslDocument(compiled)) throw new Error(JSON.stringify(compiled.diagnostics));
  const elements = compiled.document.elements;
  const evaluation = evaluateElements(elements, buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  expect(evaluation.errors).toEqual([]);
  const moduleMaterialization = compiled.moduleMaterialization;
  const initial = projectCanvasLayerPresentation({compiledDocument:compiled,elements,evaluation,moduleMaterialization,sourceVisibility:true});
  const layers = {...initial,hiddenLayerIds:new Set(initial.layers.filter(row => hiddenNames.includes(row.label)).map(row => row.id))};
  expect(initial.layers.map(row=>row.label)).toEqual(expect.arrayContaining([...hiddenNames]));
  const generatedIndex = indexGeneratedCanvasSelection({elements,evaluation,frame:{}});
  const byName = (name:string) => elements.find(element=>element.name===name)!.id;
  const input = {
    elements,evaluation,layers,moduleMaterialization,generatedIndex,showCanvasPoints:true,
    effectiveVisibleElementIds:effectiveDrawElementIds(elements,compiled.document.modifiers ?? []),
    effectiveEnabledElementIds:effectiveEvaluationElementIds(elements,compiled.document.modifiers ?? [])
  };
  const exact = (offset:number) => {
    const query = queryDslCanvasRevealSourceTarget({
      source:{normalizedSource:source,sourceRevision:compiled.spans.sourceMap.sourceRevision},compiled,position:offset
    });
    if (query.status !== "resolved") throw new Error("Missing authored Reveal target");
    const projection = projectDslRevealRuntimeTarget({target:query.target,compiled,elements});
    return {query,projection,candidates:exactDslCanvasRevealCandidates(query.target,projection)};
  };
  return {input,byName,exact};
};

it("only includes the exact hidden semantic target, not its visible statement owner or unrelated hidden geometry", () => {
  const source = [
    "nui 1","layer Guide",
    "point A in Guide = coordinate(x: 10, y: 20)",
    "point Unrelated in Guide = coordinate(x: 90, y: 80)",
    "point Owner = from(source: A)"
  ].join("\n");
  const {input,byName,exact} = fixture(source, ["Guide"]);
  const {candidates,projection} = exact(source.lastIndexOf("A"));
  expect(candidates).toEqual([byName("A")]);
  expect(projection.ownerCandidates).toEqual([byName("Owner")]);
  const result = canvasRevealLayerOnlyCohort({...input,candidates});
  expect(result).toEqual([{id:byName("A"),visible:[],hidden:[
    {kind:"drawable",id:byName("A"),geometry:expect.objectContaining({kind:"point",x:10,y:20})}
  ]}]);
  expect(input.layers.hiddenLayerIds.size).toBe(1);
  expect(canvasRevealLayerOnlyCohort({...input,candidates,showCanvasPoints:false})).toEqual([]);
  const disabled = {...input.evaluation,effectiveEnabledElementIds:new Set([byName("Owner")])};
  expect(canvasRevealLayerOnlyCohort({...input,candidates,evaluation:disabled})).toEqual([]);
  const inactive = {...input.evaluation,conditionInactiveElementIds:new Set([byName("A")])};
  expect(canvasRevealLayerOnlyCohort({...input,candidates,evaluation:inactive})).toEqual([]);
  const unmapped = {...input.layers,unmappedModuleDrawableIds:new Set([byName("A")])};
  expect(canvasRevealLayerOnlyCohort({...input,candidates,layers:unmapped})).toEqual([]);
  const failed = {...input.evaluation,errors:[{elementId:byName("A"),elementName:"A",missingDependencyId:"missing",message:"failed"}]};
  expect(canvasRevealLayerOnlyCohort({...input,candidates,evaluation:failed})).toEqual([]);
});

it("admits only generated declaration or selected ordinal identities from the current accepted index without tokens", () => {
  const source = [
    "nui 1","layer Guide",
    "for i in range(min: 0, max: 2, step: 1) {",
    "  point P in Guide = coordinate(x: 20 + i * 30, y: 40)",
    "}"
  ].join("\n");
  const {input,exact} = fixture(source,["Guide"]);
  const template = exact(source.indexOf("point P")+6).candidates;
  const generated = [...input.generatedIndex.values()];
  expect(generated.map(row=>row.ordinal)).toEqual([0,1,2]);
  const ids = generated.map(row=>row.generatedElementId);
  const result = resolveGeneratedDeclarationReveal({candidates:template,evaluation:input.evaluation,
    index:input.generatedIndex,eligibility:new Map()});
  expect(result.members).toEqual([]);
  expect(result.roster).toEqual(ids.map(id=>({kind:"candidate",id})));
  const cohort = canvasRevealLayerOnlyCohort({...input,candidates:ids});
  expect(cohort.map(target=>target.hidden[0])).toEqual(ids.map((id,i)=>({
    kind:"drawable",id,geometry:expect.objectContaining({kind:"point",x:20+i*30,y:40})
  })));
  expect(canvasRevealLayerOnlyCohort({...input,candidates:[ids[1]!]}).map(target=>target.id)).toEqual([ids[1]]);
  expect(canvasRevealLayerOnlyCohort({...input,candidates:ids,generatedIndex:undefined})).toEqual([]);
  expect(canvasRevealLayerOnlyCohort({...input,candidates:ids,showCanvasPoints:false})).toEqual([]);
  expect(canvasRevealLayerOnlyCohort({...input,candidates:template})).toEqual([]);
  expect(generated.every(row=>row.visibilityToken===undefined)).toBe(true);
  const expired = new Map(generated.map(row=>[row.generatedElementId,{...row,frame:{},visibilityToken:{}}]));
  expect(resolveGeneratedDeclarationReveal({candidates:template,evaluation:input.evaluation,
    index:input.generatedIndex,eligibility:expired}).roster).toEqual(ids.map(()=>({kind:"omitted",cause:"runtime-target-unavailable"})));
});

it("compares exact reflection groups against owner and source layers without revealing their source lines", () => {
  const source = [
    "nui 1","layer Hide","layer Inlet",
    "line Right = segment(start: (20, 10), end: (40, 10))",
    "line HiddenSource in Inlet = segment(start: (20, 45), end: (40, 45))",
    "line Mirror = mirrorCopy(axis1: (0, 0), axis2: (0, 30), baseLines: [Right, HiddenSource])",
    "line BothHidden in Hide = mirrorCopy(axis1: (0, 0), axis2: (0, 30), baseLines: [HiddenSource])"
  ].join("\n");
  const {input,byName} = fixture(source,["Hide","Inlet"]);
  const ids = [byName("Mirror"),byName("BothHidden")];
  expect(canvasRevealLayerOnlyCohort({...input,candidates:ids})).toEqual([]);
  const result = canvasRevealLayerOnlyCohort({...input,candidates:ids,exactMirrorIds:new Set(ids)});
  expect(result.map(row=>[row.id,row.visible.length,row.hidden.length])).toEqual([[ids[0],1,1],[ids[1],0,1]]);
  for (const target of result) {
    expect(target.hidden).toEqual([{kind:"mirror",id:target.id,group:expect.objectContaining({
      sourceElementId:byName("HiddenSource"),segments:[expect.objectContaining({start:expect.objectContaining({x:-20,y:45})})]
    })}]);
  }
});

it("keeps same-name Module instances separate and overlays only hidden descendants of a mixed visible instance", () => {
  const source = [
    "nui 1","module Piece(X:number) {","  layer Guide",
    "  line HiddenEdge in Guide = segment(start: (X+10, 20), end: (X+30, 20))",
    "  line VisibleEdge = segment(start: (X+10, 40), end: (X+30, 40))",
    "  export { layer Public: layer Guide }","}",
    "instance A = Piece(X:0)","instance B = Piece(X:100)"
  ].join("\n");
  const {input,byName} = fixture(source,["::A.Public"]);
  const a = byName("A"), b = byName("B");
  const result = canvasRevealLayerOnlyCohort({...input,candidates:[a,b]});
  expect(result).toHaveLength(1);
  expect(result[0]?.id).toBe(a);
  expect(result[0]?.visible).toEqual([expect.objectContaining({kind:"drawable",geometry:expect.objectContaining({kind:"line",start:expect.objectContaining({x:10,y:40})})})]);
  expect(result[0]?.hidden).toEqual([expect.objectContaining({kind:"drawable",geometry:expect.objectContaining({kind:"line",start:expect.objectContaining({x:10,y:20})})})]);
  const descendants = input.moduleMaterialization!.instanceBaseGeometrySnapshots.find(row=>row.instanceId===a)?.descendantIds;
  expect(descendants).toContain(result[0]?.hidden[0]?.id);
  expect(descendants).toContain(result[0]?.visible[0]?.id);
  const full=canvasRevealLayerOnlyCohort({...input,candidates:[a,b],includeCurrentTargets:true});
  expect(full.map(target=>target.id)).toEqual([a,b]);
  expect(full[1]?.hidden).toEqual([]);
  expect(full[1]?.visible.map(piece=>piece.kind==="drawable"&&piece.geometry.kind==="line"?piece.geometry.start.x:null)).toEqual([110,110]);
});

it("passes through the current evaluated text receipt, while rejecting an anchorless label", () => {
  const source = [
    "nui 1", "layer Guide",
    'text Label in Guide = label(text: "Guide", anchor: (12, 34), size: 3)',
    'text MissingAnchor in Guide = label(text: "No position", anchor: none, size: 3)'
  ].join("\n");
  const {input,byName} = fixture(source,["Guide"]);
  const label=byName("Label");
  const result=canvasRevealLayerOnlyCohort({...input,candidates:[label,byName("MissingAnchor")]});
  expect(result).toEqual([{id:label,visible:[],hidden:[
    {kind:"drawable",id:label,geometry:expect.objectContaining({kind:"text",text:"Guide",anchor:expect.objectContaining({x:12,y:34})})}
  ]}]);
  expect(result[0]?.hidden[0]).toMatchObject({geometry:input.evaluation.computedGeometry.get(label)});
});

it("supports mixed generated Module declaration rosters without counting hidden occurrences as newly visible selection members", () => {
  const source = [
    "nui 1","module Piece() {","  layer Guide",
    "  for i in range(min: 0, max: 1, step: 1) {",
    "    point P in Guide = coordinate(x: 10+i*20, y: 40)","  }",
    "  export { layer Public: layer Guide }","}",
    "instance A = Piece()","instance B = Piece()"
  ].join("\n");
  const {input,exact}=fixture(source,["::A.Public"]);
  const candidates=exact(source.indexOf("point P")+6).candidates;
  expect(candidates).toHaveLength(2);
  const rows=[...input.generatedIndex.values()];
  expect(rows.map(row=>row.ordinal)).toEqual([0,1,0,1]);
  const visibleRows=rows.slice(2);
  const eligible=new Map(visibleRows.map(row=>[row.generatedElementId,{...row,visibilityToken:{}}]));
  const result=resolveGeneratedDeclarationReveal({candidates,evaluation:input.evaluation,index:input.generatedIndex,eligibility:eligible});
  expect(result.result).toMatchObject({status:"resolved",runtimeElementIds:visibleRows.map(row=>row.generatedElementId)});
  expect(result.roster).toEqual(rows.map(row=>({kind:"candidate",id:row.generatedElementId})));
  const cohort=canvasRevealLayerOnlyCohort({...input,candidates:result.roster.flatMap(entry=>entry.kind==="candidate"?[entry.id]:[])});
  expect(cohort.map(target=>target.id)).toEqual(rows.slice(0,2).map(row=>row.generatedElementId));
  expect(result.members).toHaveLength(2);
});

it.each([true,false])("generated-only instance is eligible for hidden public=%s layer without expanding other instances or Points OFF",publicLayer=>{
  const source=[
    "nui 1","module Piece() {","  layer Guide",
    "  for i in range(min: 0, max: 1, step: 1) {",
    "    point P in Guide = coordinate(x: 20+i*30, y: 40)","  }",
    ...(publicLayer?["  export { layer Public: layer Guide }"]:[]),"}",
    "instance A = Piece()","instance B = Piece()"
  ].join("\n");
  const {input,byName}=fixture(source,[publicLayer?"::A.Public":"A / Module Piece / Guide"]);
  const a=byName("A"),b=byName("B");
  const result=canvasRevealLayerOnlyCohort({...input,candidates:[a,b]});
  expect(result).toHaveLength(1);
  expect(result[0]?.id).toBe(a);
  expect(result[0]?.visible).toEqual([]);
  expect(result[0]?.hidden.map(piece=>piece.kind==="drawable"?piece.geometry:null)).toEqual([
    expect.objectContaining({kind:"point",x:20,y:40}),expect.objectContaining({kind:"point",x:50,y:40})
  ]);
  expect(canvasRevealLayerOnlyCohort({...input,candidates:[a,b],showCanvasPoints:false})).toEqual([]);
  expect(canvasRevealLayerOnlyCohort({...input,candidates:[a,b],generatedIndex:undefined})).toEqual([]);
  const inactive={...input.evaluation,conditionInactiveElementIds:new Set(result[0]!.hidden.map(piece=>piece.id))};
  expect(canvasRevealLayerOnlyCohort({...input,candidates:[a,b],evaluation:inactive})).toEqual([]);
  expect(canvasRevealLayerOnlyCohort({...input,candidates:[a,b],effectiveEnabledElementIds:new Set([b])})).toEqual([]);
});

it("includes only the exact hidden descendant of a mixed structural Group",()=>{
  const source=[
    "nui 1","layer Guide",
    "namespace Piece {","line A in Guide=segment(start:(5,10),end:(15,10))",
    "line B=segment(start:(5,20),end:(15,20))","}",
    "line Decoy in Guide=segment(start:(5,30),end:(15,30))",
    "group PieceSet=Piece::*"
  ].join("\n");
  const {input,exact,byName}=fixture(source,["Guide"]);
  // Current logical Group declaration is not a normal Source Reveal target.
  // Do not open a new Source command route in this issue.
  expect(()=>exact(source.indexOf("PieceSet"))).toThrow("Missing authored Reveal target");
  // Existing internal group-like container presentation still uses exact
  // structural membership (shared by navigation and ordinary selection).
  const id="group-fixture";
  const group={id,name:"Group",type:"group",activity:"visible"} as CadElement;
  const descendants=new Set([byName("A"),byName("B")]);
  const elements=[...input.elements.map(element=>descendants.has(element.id)?{...element,parentGroupId:id}:element),group];
  const cohort=canvasRevealLayerOnlyCohort({...input,elements,candidates:[id],
    effectiveVisibleElementIds:new Set([...input.effectiveVisibleElementIds,id]),
    effectiveEnabledElementIds:new Set([...input.effectiveEnabledElementIds,id])});
  expect(cohort).toHaveLength(1);
  expect(cohort[0]?.hidden).toEqual([{kind:"drawable",id:byName("A"),geometry:expect.objectContaining({kind:"line",start:expect.objectContaining({x:5,y:10})})}]);
  expect(cohort[0]?.visible).toEqual([{kind:"drawable",id:byName("B"),geometry:expect.objectContaining({kind:"line",start:expect.objectContaining({x:5,y:20})})}]);
});
