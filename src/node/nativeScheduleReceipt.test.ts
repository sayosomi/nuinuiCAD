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

const retainedFixture=()=>{
  const one={source:{kind:"range",min:0,max:0,step:1},members:[{ordinal:0,variableValue:0,value:{kind:"ordinal"}}]};
  const version={versionId:"v",statementId:"statement",bindingId:"N",status:"executed",
    evaluation:{status:"ok",type:{kind:"number"},value:{kind:"number",value:12}}};
  const admission={kind:"retainedEventAdmit",tokenId:0,invocationId:3,ordinal:0,sourceOrder:4,
    endpoint:{kind:"bindingVersion",versionId:"v",bindingId:"N"},scope:"M:0",targetTemplate:"P",producer:"P:0"};
  const begin={kind:"retainedEventBegin",tokenId:0,receipt:{scope:"M:0",template:"P",count:1}};
  const end={kind:"retainedEventEnd",tokenId:0,completed:true};
  const events=[
    {kind:"loopEnter",invocationId:0,templateForGroupId:"R",runtimeForGroupId:"R",ancestorOccurrencePath:[],iterationBindingId:"i",...one},
    {kind:"frameEnter",invocationId:0,ordinal:0},
    {kind:"generatedRow",invocationId:0,ordinal:0,generatedElementId:"M:0",templateElementId:"M"},
    {kind:"loopEnter",invocationId:3,templateForGroupId:"L",runtimeForGroupId:"L:0",ancestorOccurrencePath:[{templateForGroupId:"R",iterationIndex:0}],iterationBindingId:"j",...one},
    {kind:"frameEnter",invocationId:3,ordinal:0},
    {kind:"generatedRow",invocationId:3,ordinal:0,generatedElementId:"P:0",templateElementId:"P"},
    admission,
    {kind:"frameExit",invocationId:3,ordinal:0,completed:true},
    {kind:"loopExit",invocationId:3,completed:true},
    begin,
    {kind:"bindingVersion",invocationId:3,ordinal:0,version},
    end,
    {kind:"frameExit",invocationId:0,ordinal:0,completed:true},
    {kind:"loopExit",invocationId:0,completed:true},
  ];
  const input={
    elements:[{id:"R",type:"forGroup"},{id:"M",type:"moduleInstance",parentGroupId:"R"},{id:"L",type:"forGroup",parentGroupId:"M"},{id:"P",type:"freePoint",parentGroupId:"L"}],
    bindingVersions:{
      versions:[{versionId:"v",statementId:"statement",bindingId:"N",sourceOrder:4,kind:"declare",declaredType:{kind:"number"},
        control:{ownerChain:[{kind:"forGroup",ownerStatementId:"Lowner"}]}}],
      forGroupOwners:[{elementId:"R",ownerStatementId:"Rowner",iterationBindingId:"i"},{elementId:"L",ownerStatementId:"Lowner",iterationBindingId:"j"}],
      conditionalOwners:[],elementSourceOrders:[{elementId:"P",sourceOrder:3}],
    }
  } as unknown as EvaluateDocumentInput;
  return {wire:{...complete,events},input,admission,begin,end,version};
};

it("#3287 retains the actual closed invocation/ordinal rather than the new active frame",()=>{
  const {wire,input}=retainedFixture();
  const parsed=parseNativeScheduleReceipt(wire);
  expect(parsed).toBeDefined();
  if(!parsed)return;
  const ledger=nativeFrameLedger(input,parsed);
  expect(ledger?.frameBindings("L:0",0)?.get("N")).toEqual({status:"ok",type:{kind:"number"},value:{kind:"number",value:12}});
  expect(ledger?.frameBindings("R",0)?.has("N")).toBe(false);
});
it("#3287 refuses absent, foreign, duplicate, wrong-endpoint and unfinished retained releases",()=>{
  const {wire,admission,begin,end,version}=retainedFixture();
  const replace=(i:number,event:unknown)=>({...wire,events:wire.events.map((row,index)=>index===i?event:row)});
  const omit=(i:number)=>({...wire,events:wire.events.filter((_,index)=>index!==i)});
  for(const invalid of [
    omit(6),omit(9),omit(10),omit(11),
    replace(6,{...admission,invocationId:0}),replace(6,{...admission,producer:"missing"}),
    replace(9,{...begin,tokenId:1}),replace(9,{...begin,receipt:{...begin.receipt,scope:"foreign"}}),
    replace(11,{...end,tokenId:1}),replace(10,{...wire.events[10],invocationId:0}),
    replace(10,{...wire.events[10],version:{...version,"versionId":"incorrect"}}),
    replace(10,{kind:"frameEnter",invocationId:0,ordinal:0}),
    {...wire,events:[...wire.events.slice(0,12),begin,...wire.events.slice(12)]},
  ])expect(parseNativeScheduleReceipt(invalid)).toBeUndefined();
});
it("#3287 checks compiler owner/order and exact producer after shape decoding",()=>{
  const {wire,input,admission,begin}=retainedFixture();
  for(const edit of [
    {...admission,sourceOrder:5},
    {...admission,producer:"M:0"},
    {...admission,scope:"P:0"},
  ]){
    const parsed=parseNativeScheduleReceipt({...wire,events:wire.events.map((row,index)=>index===6?edit:index===9?{...begin,receipt:{...begin.receipt,scope:edit.scope}}:row)});
    expect(parsed).toBeDefined();
    expect(parsed&&nativeFrameLedger(input,parsed)).toBeUndefined();
  }
});

it("#3287 rejects a terminal count inconsistent with actual prepared native loop members",()=>{
  const {wire,input,begin}=retainedFixture();
  const parsed=parseNativeScheduleReceipt({...wire,events:wire.events.map((row,index)=>index===9?{...begin,receipt:{...begin.receipt,count:2}}:row)});
  expect(parsed).toBeDefined();
  expect(parsed&&nativeFrameLedger(input,parsed)).toBeUndefined();
});
