import { expect,it } from "vitest";
import { createTypedDependencyActivationIdentity } from "./typedDependencyActivationIdentity";
import type { TypedDependencyActivation,TypedDependencyEdge } from "./typedDependencyGraph";
import type { TypedScalarExpression } from "./typedExpressionAst";

const number={kind:"number" as const},boolean={kind:"boolean" as const};
const pointRead=(name:string,offset:number):TypedScalarExpression=>({kind:"geometryProperty",elementName:name,elementId:"exact-point",property:"x",stagePath:["final"],targetSourceOrder:4,
  span:{start:offset,end:offset+name.length+2},elementNameSpan:{start:offset,end:offset+name.length},propertySpan:{start:offset+name.length+1,end:offset+name.length+2},type:number});
const guard=(start:number,name:string,n=7):TypedDependencyActivation=>({guards:[{controllerId:`binding:Reader\u0000scalar:${start}`,branch:"then",
  controllerExpression:{kind:"binary",operator:"==",left:pointRead(name,start),right:{kind:"numberLiteral",span:{start:start+10,end:start+11},value:n,type:number},span:{start,end:start+11},type:boolean}}]});
const endpoint={kind:"element" as const,id:"Reader",name:"Reader",statementIndex:1};
const signature=(activations:readonly TypedDependencyActivation[])=>{
  const edges:TypedDependencyEdge[]=activations.map(activation=>({kind:"geometry-property",from:endpoint,to:endpoint,span:null,requiredness:"conditional",activation}));
  const proof=createTypedDependencyActivationIdentity({edges});return activations.map(proof);
};
it("#2946 controller identity survives physical relocation and qualified source spelling, not semantic changes",()=>{
  const original=guard(12,"P"),moved=guard(32,"Dest::P");
  expect(signature([original])).toEqual(signature([moved]));
  expect(signature([original])).not.toEqual(signature([guard(32,"Dest::P",8)]));
  expect(signature([original])).not.toEqual(signature([{guards:[{...moved.guards[0]!,branch:"else"}]}]));
  const expression=moved.guards[0]!.controllerExpression;
  if(expression?.kind!=="binary"||expression.left.kind!=="geometryProperty")throw Error("invalid witness");
  expect(signature([original])).not.toEqual(signature([{guards:[{...moved.guards[0]!,controllerExpression:{...expression,left:{...expression.left,stagePath:["base"]}}}]}]));
  expect(signature([original])).not.toEqual(signature([{guards:[{...moved.guards[0]!,controllerId:"binding:Other\u0000scalar:32"}]}]));
  const second=guard(50,"P",7),secondMoved=guard(110,"Dest::P",7);
  const before=signature([original,second]),after=signature([moved,secondMoved]);
  expect(before).toEqual(after);expect(before[0]).not.toEqual(before[1]);
  expect(signature([moved,moved])).not.toEqual(after);
});

it("#2946 only normalizes a positional binder tied to the correct match controller and branch",()=>{
  const match=(offset:number,binder:string):TypedDependencyActivation=>({guards:[{controllerId:`binding:Reader\u0000scalar:${offset}`,branch:"match:some",controllerBinderId:binder,
    controllerExpression:{kind:"reference",name:"Optional",bindingId:"optional-binding",nameSpan:{start:offset,end:offset+8},span:{start:offset,end:offset+8},type:{kind:"optional",valueType:number}}},
    {controllerId:`binding:Reader\u0000scalar:${offset+50}`,branch:"then",controllerExpression:{kind:"reference",name:"Bound",bindingId:binder,nameSpan:{start:offset+68,end:offset+73},span:{start:offset+68,end:offset+73},type:number}}]});
  const before=match(10,"optional-match-binder:10:30:36"),after=match(20,"optional-match-binder:20:40:46");
  expect(signature([before])).toEqual(signature([after]));
  expect(signature([before])).not.toEqual(signature([match(20,"ordinary-binding")]));
  expect(signature([before])).not.toEqual(signature([match(20,"optional-match-binder:10:40:46")]));
});
