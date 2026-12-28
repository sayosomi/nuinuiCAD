import {expect,it} from "vitest";
import {parseNativeScheduleReceipt} from "./nativeScheduleReceipt";
const enter={kind:"loopEnter",invocationId:0,templateForGroupId:"L",runtimeForGroupId:"L",ancestorOccurrencePath:[],iterationBindingId:"binding:iteration:L",
  source:{kind:"collection",valueId:"values",elementValueType:{kind:"optional",valueType:{kind:"point"}}},members:[
    {ordinal:0,variableValue:0,value:{kind:"explicitNone"}},{ordinal:1,variableValue:1,value:{kind:"unavailable"}}
  ]};
const frames=[0,1].flatMap(ordinal=>[{kind:"frameEnter",invocationId:0,ordinal},{kind:"frameExit",invocationId:0,ordinal,completed:true}]);
const exit={kind:"loopExit",invocationId:0,completed:true};
const complete={schemaVersion:1,status:"complete",coverage:["loopInvocation","iterationFrame","scalarVersion","scalarCarry","geometryValue","geometryControl","transformation","localScalar","typedCarry","generatedRow","recordFields","moduleDemand"],events:[enter,...frames,exit]};
it("#3046 distinguishes a complete receipt from an overflow or an unfinished capture",()=>{
  expect(parseNativeScheduleReceipt(complete)?.status).toBe("complete");
  expect(parseNativeScheduleReceipt({...complete,events:[enter]})).toBeUndefined();
  expect(parseNativeScheduleReceipt({...complete,status:"overflow",events:[enter]})?.status).toBe("overflow");
  expect(parseNativeScheduleReceipt({...complete,schemaVersion:2})).toBeUndefined();
  expect(parseNativeScheduleReceipt({...complete,coverage:["loopInvocation"]})).toBeUndefined();
});
it("#3046 rejects invalid order, duplicate runtime invocation and noncanonical member ordinals",()=>{
  expect(parseNativeScheduleReceipt({...complete,events:[exit,enter]})).toBeUndefined();
  expect(parseNativeScheduleReceipt({...complete,events:[enter,...frames,exit,{...enter,invocationId:6},...frames.map(frame=>({...frame,invocationId:6})),{...exit,invocationId:6}]})).toBeUndefined();
  expect(parseNativeScheduleReceipt({...complete,events:[{...enter,members:[enter.members[1],enter.members[0]]},...frames,exit]})).toBeUndefined();
  expect(parseNativeScheduleReceipt({...complete,events:[{...enter,ancestorOccurrencePath:[{templateForGroupId:"Other",iterationIndex:0}]},...frames,exit]})).toBeUndefined();
});

it("#3046 refuses a malformed coordinate target even inside a valid receipt",()=>{
  const changed={...enter,members:[{ordinal:0,variableValue:0,value:{kind:"coordinate",anchor:{completelyWrong:true}}},enter.members[1]]};
  expect(parseNativeScheduleReceipt({...complete,events:[changed,...frames,exit]})).toBeUndefined();
  const valid={...changed,members:[{ordinal:0,variableValue:0,value:{kind:"coordinate",anchor:{mode:"coordinate",x:2,y:3}}},enter.members[1]]};
  expect(parseNativeScheduleReceipt({...complete,events:[valid,...frames,exit]})).toBeDefined();
});

it("#2941 rejects noncanonical, conflicting or misplaced demand facts",()=>{
  const fact={kind:"moduleDemand",owner:"L",ordinal:1,key:"module-index:selector",selection:"0"};
  const parse=(...events:unknown[])=>parseNativeScheduleReceipt({...complete,events:[...complete.events,...events]});
  expect(parse(fact)).toBeDefined();
  for(const selection of ["","1.0","-1","0.5","01","9007199254740992","NaN"])
    expect(parse({...fact,selection})).toBeUndefined();
  for(const invalid of [{owner:null},{owner:""},{ordinal:-1},{ordinal:1.5},{key:"module-index:"},{extra:true}])
    expect(parse({...fact,...invalid})).toBeUndefined();
  expect(parse(fact,{...fact,selection:"1"})).toBeUndefined();
  expect(parseNativeScheduleReceipt({...complete,events:[enter,fact,...frames,exit]})).toBeUndefined();
});

import {nativeFrameLedger} from "../geometry/nativeFrameLedger";
import type {EvaluateDocumentInput} from "../geometry/rustEvaluationInput";
import type {EvaluationResult} from "../geometry/evaluationTypes";

const retainedFixture=()=>{
  const one={source:{kind:"range",min:0,max:0,step:1},members:[{ordinal:0,variableValue:0,value:{kind:"ordinal"}}]};
  const two={source:{kind:"range",min:0,max:1,step:1},members:[...one.members,{ordinal:1,variableValue:1,value:{kind:"ordinal"}}]};
  const version={versionId:"v",statementId:"statement",bindingId:"N",status:"executed",
    evaluation:{status:"ok",type:{kind:"number"},value:{kind:"number",value:12}}};
  const rootPath=[{templateForGroupId:"R",iterationIndex:0}];
  const outerPath=(ordinal:number)=>[...rootPath,{templateForGroupId:"O",iterationIndex:ordinal}];
  const module="M@R:0",outer="O@R:0",inner="L@O@R:0:0",producer="P@L@O@R:0:0:0";
  const rootCount={kind:"scopedLoopCount",proof:{scope:module,scopeTemplate:"M",templateLoop:"O",runtimeLoop:outer,
    parentTemplateLoop:null,parentRuntimeLoop:null,parentOrdinal:null,count:2,reason:"prepared",ownedTemplates:["L","C"],occurrencePath:rootPath}};
  const childCount={kind:"scopedLoopCount",proof:{scope:module,scopeTemplate:"M",templateLoop:"L",runtimeLoop:inner,
    parentTemplateLoop:"O",parentRuntimeLoop:outer,parentOrdinal:0,count:1,reason:"prepared",ownedTemplates:["P"],occurrencePath:outerPath(0)}};
  const settledCount={kind:"scopedLoopCount",proof:{...childCount.proof,runtimeLoop:"L@O@R:0:1",parentOrdinal:1,count:0,reason:"inactive",occurrencePath:outerPath(1)}};
  const admission={kind:"retainedEventAdmit",guardSelections:[],additionalWaits:[],tokenId:0,invocationId:6,ordinal:0,sourceOrder:4,
    endpoint:{kind:"bindingVersion",versionId:"v",bindingId:"N"},scope:module,targetTemplate:"P",producer};
  const begin={kind:"retainedEventBegin",tokenId:0,receipt:{scope:module,template:"P",count:1},additionalReceipts:[]};
  const end={kind:"retainedEventEnd",tokenId:0,completed:true};
  const events:Record<string,unknown>[]=[
    {kind:"loopEnter",invocationId:0,templateForGroupId:"R",runtimeForGroupId:"R",ancestorOccurrencePath:[],iterationBindingId:"i",...one},
    {kind:"frameEnter",invocationId:0,ordinal:0},
    {kind:"generatedRow",invocationId:0,ordinal:0,generatedElementId:module,templateElementId:"M"},
    {kind:"loopEnter",invocationId:3,templateForGroupId:"O",runtimeForGroupId:outer,ancestorOccurrencePath:rootPath,iterationBindingId:"n",...two},
    rootCount,
    {kind:"frameEnter",invocationId:3,ordinal:0},
    {kind:"loopEnter",invocationId:6,templateForGroupId:"L",runtimeForGroupId:inner,ancestorOccurrencePath:outerPath(0),iterationBindingId:"j",...one},
    childCount,
    {kind:"frameEnter",invocationId:6,ordinal:0},
    {kind:"generatedRow",invocationId:6,ordinal:0,generatedElementId:producer,templateElementId:"P"},
    {kind:"generatedElementOutcome",invocationId:6,ordinal:0,runtimeElementId:producer,templateElementId:"P",outcome:"computed",branch:null},
    admission,
    {kind:"frameExit",invocationId:6,ordinal:0,completed:true},
    {kind:"loopExit",invocationId:6,completed:true},
    {kind:"frameExit",invocationId:3,ordinal:0,completed:true},
    {kind:"frameEnter",invocationId:3,ordinal:1},
    {kind:"generatedElementOutcome",invocationId:3,ordinal:1,runtimeElementId:"C@O@R:0:1",templateElementId:"C",outcome:"condition",branch:"else"},
    settledCount,
    begin,
    {kind:"bindingVersion",invocationId:6,ordinal:0,version},
    end,
    {kind:"frameExit",invocationId:3,ordinal:1,completed:true},
    {kind:"loopExit",invocationId:3,completed:true},
    {kind:"frameExit",invocationId:0,ordinal:0,completed:true},
    {kind:"loopExit",invocationId:0,completed:true},
  ];
  const input={
    elements:[{id:"R",type:"forGroup"},{id:"M",type:"moduleInstance",parentGroupId:"R"},{id:"O",type:"forGroup",parentGroupId:"M"},{id:"C",type:"conditionalGroup",parentGroupId:"O"},{id:"L",type:"forGroup",parentGroupId:"C",conditionalBranch:"then"},{id:"P",type:"freePoint",parentGroupId:"L"}],
    bindingVersions:{
      versions:[{versionId:"v",statementId:"statement",bindingId:"N",sourceOrder:4,kind:"declare",declaredType:{kind:"number"},
        control:{ownerChain:[{kind:"forGroup",ownerStatementId:"Lowner"}]}}],
      forGroupOwners:[{elementId:"R",ownerStatementId:"Rowner",iterationBindingId:"i"},{elementId:"O",ownerStatementId:"Oowner",iterationBindingId:"n"},{elementId:"L",ownerStatementId:"Lowner",iterationBindingId:"j"}],
      conditionalOwners:[],elementSourceOrders:[{elementId:"P",sourceOrder:3}],
    },
    scalarExpressionPayload:{numericBindings:[],conditionalDependencyGraph:{edges:[
      {kind:"read",from:{kind:"binding",id:"N"},to:{kind:"element",id:"P",name:"P",statementIndex:3},span:null,requiredness:"required"}
    ]}}
  } as unknown as EvaluateDocumentInput;
  const native={computedGeometry:new Map(),errors:[],warnings:[],conditionInactiveElementIds:new Set(["L@O@R:0:1"]),conditionEvaluationTraces:new Map([["C@O@R:0:1",{finalEvaluation:{status:"ok",type:{kind:"boolean"},value:{kind:"boolean",value:false}}}]])} as unknown as EvaluationResult;
  return {wire:{...complete,events},input,native,admission,begin,end,version,inner,outer,rootCount,childCount,settledCount,producer};
};

it("#3287 retains the actual closed invocation/ordinal rather than the new active frame",()=>{
  const {wire,input,native,inner,outer}=retainedFixture();
  const parsed=parseNativeScheduleReceipt(wire);
  expect(parsed).toBeDefined();
  if(!parsed)return;
  const ledger=nativeFrameLedger(input,parsed,undefined,undefined,native);
  expect(ledger?.frameBindings(inner,0)?.get("N")).toEqual({status:"ok",type:{kind:"number"},value:{kind:"number",value:12}});
  expect(ledger?.frameBindings(outer,1)?.has("N")).toBe(false);
});
it("#3287 rejects early begin before actual future empty receipt, absent and foreign receipt, duplicate and pending-at-admit violations",()=>{
  const {wire,admission,begin,end,version,settledCount,rootCount}=retainedFixture();
  const replace=(i:number,event:unknown)=>({...wire,events:wire.events.map((row,index)=>index===i?event:row)});
  const omit=(i:number)=>({...wire,events:wire.events.filter((_,index)=>index!==i)});
  const early=[...wire.events];early.splice(17,2,begin,settledCount);
  const alreadyKnown=wire.events.filter((_,index)=>![15,16,17,21].includes(index)).map((row,index)=>
    index===3?{...row,source:{kind:"range",min:0,max:0,step:1},members:[{ordinal:0,variableValue:0,value:{kind:"ordinal"}}]}:
      index===4?{...rootCount,proof:{...rootCount.proof,count:1}}:row);

  for(const invalid of [
    { ...wire,events:early},{...wire,events:alreadyKnown},omit(11),omit(17),omit(18),omit(19),omit(20),omit(10),
    replace(11,{...admission,invocationId:0}),replace(11,{...admission,producer:"missing"}),
    replace(18,{...begin,tokenId:1}),replace(18,{...begin,receipt:{...begin.receipt,scope:"foreign"}}),
    replace(20,{...end,tokenId:1}),replace(19,{...wire.events[19],invocationId:0}),
    replace(19,{...wire.events[19],version:{...version,"versionId":"incorrect"}}),
    replace(19,{kind:"frameEnter",invocationId:3,ordinal:1}),
    replace(17,{...settledCount,proof:{...settledCount.proof,parentRuntimeLoop:"foreign"}}),
    replace(17,{...settledCount,proof:{...settledCount.proof,count:null,reason:"failed"}}),
    replace(4,{...rootCount,proof:{...rootCount.proof,count:1}}),
    {...wire,events:[...wire.events.slice(0,18),settledCount,...wire.events.slice(18)]},
    {...wire,events:[...wire.events.slice(0,21),begin,...wire.events.slice(21)]},
  ])expect(parseNativeScheduleReceipt(invalid)).toBeUndefined();
});
it("#3287 checks compiler source order and selected dependency after chronological decoding",()=>{
  const {wire,input,native,admission}=retainedFixture();
  const wrongOrder=parseNativeScheduleReceipt({...wire,events:wire.events.map((row,index)=>index===11?{...admission,sourceOrder:5}:row)});
  expect(wrongOrder).toBeDefined();
  expect(wrongOrder&&nativeFrameLedger(input,wrongOrder,undefined,undefined,native)).toBeUndefined();
  const parsed=parseNativeScheduleReceipt(wire);
  expect(parsed).toBeDefined();
  if(!parsed)return;
  const unrelated={...input,scalarExpressionPayload:{...input.scalarExpressionPayload!,conditionalDependencyGraph:{edges:[]}}};
  expect(nativeFrameLedger(unrelated,parsed,undefined,undefined,native)).toBeUndefined();
});
it("#3287 rejects a claimed terminal count inconsistent with prior scoped loop receipts",()=>{
  const {wire,begin}=retainedFixture();
  const parsed=parseNativeScheduleReceipt({...wire,events:wire.events.map((row,index)=>index===18?{...begin,receipt:{...begin.receipt,count:2}}:row)});
  expect(parsed).toBeUndefined();
});

it("#3287 does not let a retained element token complete without its exact observed outcome",()=>{
  const {wire,admission,inner}=retainedFixture();
  const runtime=`C@${inner}:0`;
  const events=wire.events.map((row,index)=>index===11?{...admission,endpoint:{kind:"element",templateElementId:"C",runtimeElementId:runtime}}:
    index===19?{kind:"generatedElementOutcome",invocationId:6,ordinal:0,runtimeElementId:runtime,templateElementId:"C",outcome:"condition",branch:"then"}:row);
  expect(parseNativeScheduleReceipt({...wire,events})).toBeDefined();
  expect(parseNativeScheduleReceipt({...wire,events:events.filter((_,index)=>index!==19)})).toBeUndefined();
  expect(parseNativeScheduleReceipt({...wire,events:events.map((row,index)=>index===19?{...row,runtimeElementId:"foreign"}:row)})).toBeUndefined();
  expect(parseNativeScheduleReceipt({...wire,events:events.map((row,index)=>index===20?{...row,completed:false}:row)})).toBeUndefined();
});

it("#3287 cannot accept forged inactive zero without exact native condition outcome",()=>{
  const {wire,input,native}=retainedFixture();
  const parsed=parseNativeScheduleReceipt(wire);
  expect(parsed).toBeDefined();
  if(!parsed)return;
  expect(nativeFrameLedger(input,parsed,undefined,undefined,{...native,conditionInactiveElementIds:new Set()})).toBeUndefined();
  expect(nativeFrameLedger(input,parsed,undefined,undefined,{...native,conditionInactiveElementIds:new Set(["L@O@R:0:0"])})).toBeUndefined();
  expect(nativeFrameLedger(input,parsed,undefined,undefined,{...native,conditionEvaluationTraces:new Map()})).toBeUndefined();
  const missingOutcome=parseNativeScheduleReceipt({...wire,events:wire.events.filter((_,index)=>index!==16)});
  expect(missingOutcome).toBeDefined();
  expect(missingOutcome&&nativeFrameLedger(input,missingOutcome,undefined,undefined,native)).toBeUndefined();
});
