import {expect,it} from "vitest";
import {compileDslDocument,effectiveDrawElementIds,effectiveEvaluationElementIds,
  queryDslCanvasRevealSourceTarget,containerMembershipDeclarationFor,selectContainerDeclarationTemplates} from "@nuinuicad/nui-language";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {evaluateElements} from "../geometry/evaluate";
import {buildEvaluationOptions} from "../geometry/productionEvaluationContext";
import {projectCanvasLayerPresentation} from "../model/canvasLayerPresentation";
import {resolveContainerMembershipFrames} from "../model/containerRevealMembership";
import {projectLogicalContainerReveal} from "./logicalContainerReveal";

it("frames exact current members only, with layer-only projection and Points/error/activity negatives",()=>{
  const source=["nui 1","layer Hide","namespace N {",
    "line A=segment(start:(0,0),end:(10,0))","line B in Hide=segment(start:(20,10),end:(30,10))",
    "point P in Hide=coordinate(x:700,y:800)","const C:point=coordinate(x:900,y:900)","}",
    "line Decoy in Hide=segment(start:(500,500),end:(510,510))","group G=N::*","group OnlyPoint=[N::P]"].join("\n");
  const compiled=compileDslDocument(source,{namespaceTransition:true});
  if(!isLastGoodDslDocument(compiled))throw Error(JSON.stringify(compiled.diagnostics));
  const elements=compiled.document.elements;
  const evaluation=evaluateElements(elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  expect(evaluation.errors).toEqual([]);
  const initial=projectCanvasLayerPresentation({compiledDocument:compiled,elements,evaluation,sourceVisibility:true});
  const layers={...initial,hiddenLayerIds:new Set(initial.layers.filter(row=>row.label==="Hide").map(row=>row.id))};
  expect(layers.hiddenLayerIds.size).toBe(1);
  const visible=effectiveDrawElementIds(elements,[]),enabled=effectiveEvaluationElementIds(elements,[]);
  const project=(fragment:string,offset:number,showCanvasPoints:boolean,ev=evaluation,active=enabled,layerView=layers)=>{
    const target=queryDslCanvasRevealSourceTarget({source:{normalizedSource:source,sourceRevision:compiled.spans.sourceMap.sourceRevision},
      compiled,position:source.indexOf(fragment)+offset});
    if(target.status!=="resolved"||target.target.kind!=="container-declaration")throw Error("No authored logical target");
    const membership=resolveContainerMembershipFrames(selectContainerDeclarationTemplates(compiled,containerMembershipDeclarationFor(target.target)),elements,ev);
    if(membership.status!=="ready")throw Error(membership.reason);
    return projectLogicalContainerReveal({membership,name:target.target.name,elements,evaluation:ev,layers:layerView,
      showCanvasPoints,effectiveVisibleElementIds:visible,effectiveEnabledElementIds:active});
  };
  const mixed=project("group G",6,false);
  expect(mixed?.presentation.frames).toHaveLength(1);
  expect(mixed?.bounds).toEqual({minX:0,minY:0,maxX:30,maxY:10});
  expect(mixed?.presentation.shapes.map(shape=>shape.kind)).toEqual(["path"]);
  expect(mixed?.omittedCount).toBe(1); // Points OFF, not a layer-only omission.
  const complete=project("namespace N",10,true);
  expect(complete?.bounds).toEqual({minX:0,minY:0,maxX:700,maxY:800});
  expect(complete?.presentation.shapes.map(shape=>shape.kind)).toEqual(["path","point"]);
  expect(complete?.omittedCount).toBe(0);
  const allVisible=project("group G",6,true,evaluation,enabled,{...layers,hiddenLayerIds:new Set()});
  expect(allVisible?.bounds).toEqual(complete?.bounds);
  expect(allVisible?.presentation.shapes).toEqual([]);
  expect(project("group OnlyPoint",6,false)).toBeNull();
  const b=elements.find(e=>e.name==="B")!.id;
  const inactive={...evaluation,conditionInactiveElementIds:new Set([b])};
  expect(project("group G",6,false,inactive)?.bounds).toEqual({minX:0,minY:0,maxX:10,maxY:0});
  const error={...evaluation,errors:[{elementId:b,elementName:"B",missingDependencyId:"missing",message:"missing"}]};
  expect(project("group G",6,false,error)?.presentation.shapes).toEqual([]);
  expect(project("group G",6,false,evaluation,new Set([...enabled].filter(id=>id!==b)))?.presentation.shapes).toEqual([]);
  expect(layers.hiddenLayerIds.size).toBe(1);
});

it("ordinary Instance frame and Reveal Fit use the same currently drawn bounds when Points are off",async()=>{
  const {moduleInstanceSelectionFrameOverlays}=await import("../components/moduleInstanceSelectionFrame");
  const {canvasNavigationContainerTarget}=await import("./canvasNavigationContainerTarget");
  const source=["nui 1","module M() {",
    "line L=segment(start:(0,0),end:(10,10))","point Far=coordinate(x:500,y:500)","}",
    "instance A=M()"].join("\n");
  const compiled=compileDslDocument(source,{namespaceTransition:true});
  if(!isLastGoodDslDocument(compiled))throw Error(JSON.stringify(compiled.diagnostics));
  const elements=compiled.document.elements;
  const evaluation=evaluateElements(elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  expect(evaluation.errors).toEqual([]);
  const instance=elements.find(e=>e.type==="moduleInstance")!;
  const input={elements,evaluation,moduleMaterialization:compiled.moduleMaterialization};
  const size={width:200,height:100},viewport={panX:0,panY:0,zoom:1};
  for(const showCanvasPoints of [true,false]){
    const navigation=canvasNavigationContainerTarget({...input,runtimeElementIds:[instance.id],evaluationIsCurrent:true,showCanvasPoints});
    expect(navigation).toMatchObject({status:"ready",bounds:{minX:0,minY:0,maxX:showCanvasPoints?500:10,maxY:showCanvasPoints?500:10}});
    const frame=moduleInstanceSelectionFrameOverlays({...input,selectedElementIds:[instance.id],viewportSize:size,canvasViewport:viewport,showCanvasPoints});
    expect(frame).toEqual([{instanceId:instance.id,name:"A",left:92,top:42-(showCanvasPoints?500:10),
      width:(showCanvasPoints?500:10)+16,height:(showCanvasPoints?500:10)+16}]);
  }
});

it("frames a logical set's exact render-only mirror rather than the source or an unrelated hidden mirror",()=>{
  const source=["nui 1","layer Hide","line Base=segment(start:(20,10),end:(40,10))","namespace N {",
    "line Reflection in Hide=mirrorCopy(axis1:(0,0),axis2:(0,30),baseLines:[::Base])","}",
    "line Decoy in Hide=mirrorCopy(axis1:(100,0),axis2:(100,30),baseLines:[Base])","group G=N::*"].join("\n");
  const compiled=compileDslDocument(source,{namespaceTransition:true});
  if(!isLastGoodDslDocument(compiled))throw Error(JSON.stringify(compiled.diagnostics));
  const elements=compiled.document.elements;
  const evaluation=evaluateElements(elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  expect(evaluation.errors).toEqual([]);
  const snapshot={normalizedSource:source,sourceRevision:compiled.spans.sourceMap.sourceRevision};
  const target=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf("group G")+6});
  if(target.status!=="resolved"||target.target.kind!=="container-declaration")throw Error("No Group");
  const membership=resolveContainerMembershipFrames(selectContainerDeclarationTemplates(compiled,containerMembershipDeclarationFor(target.target)),elements,evaluation);
  if(membership.status!=="ready")throw Error(membership.reason);
  const initial=projectCanvasLayerPresentation({compiledDocument:compiled,elements,evaluation,sourceVisibility:true});
  const layers={...initial,hiddenLayerIds:new Set(initial.layers.filter(row=>row.label==="Hide").map(row=>row.id))};
  const projected=projectLogicalContainerReveal({membership,name:"G",elements,evaluation,layers,showCanvasPoints:true,
    effectiveVisibleElementIds:effectiveDrawElementIds(elements,[]),effectiveEnabledElementIds:effectiveEvaluationElementIds(elements,[])});
  expect(projected?.bounds).toEqual({minX:-40,minY:10,maxX:-20,maxY:10});
  expect(projected?.presentation.shapes.map(shape=>shape.kind)).toEqual(["path"]);
  expect(projected?.omittedCount).toBe(0);
});
