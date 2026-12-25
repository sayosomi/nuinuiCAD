import { expect,it } from "vitest";
import { collectionCardinalityUpperBound } from "./collectionCardinality";
import type { ScalarProgramCollection } from "./scalarProgram";
import type { GeometryInputCollectionNode } from "../types/geometry";

it("visits shared scalar descriptor diamonds and carry cycles once",()=>{
  const values=new Map<string,ScalarProgramCollection>();
  values.set("seed",{kind:"literal",valueId:"seed",members:[{kind:"literal",type:{kind:"number"},value:{kind:"number",value:2}}]});
  let prior="carry";const condition={kind:"booleanLiteral",span:{start:0,end:1},type:{kind:"boolean"},value:true} as const;
  for(let i=0;i<100;i++){
    const valueId=`d${i}`;values.set(valueId,{kind:"if",valueId,condition,sourceOrder:i,thenValueId:prior,elseValueId:prior});prior=valueId;
  }
  let reads=0;
  const result=collectionCardinalityUpperBound({kind:"scalar",id:"carry"},{scalar:id=>{reads++;return values.get(id);},geometry:()=>undefined,
    scalarCarry:id=>id==="carry"?{bindingId:"a",collectionValueId:"carry",initializerValueId:"seed",nextValueId:prior,declaredType:{kind:"array",elementType:{kind:"number"}},nextSourceOrder:0}:undefined,geometryCarry:()=>undefined});
  expect(result).toBe(1);expect(reads).toBe(101);
});

it("visits shared geometry descriptor nodes and scalar source leaves once",()=>{
  let value:GeometryInputCollectionNode={kind:"leaf",targets:[{kind:"drawable",elementId:"P",geometryType:"point"},{kind:"drawable",elementId:"Q",geometryType:"point"}]};
  const condition={kind:"booleanLiteral",span:{start:0,end:1},type:{kind:"boolean"},value:true} as const;
  for(let i=0;i<100;i++)value={kind:"if",condition,sourceOrder:i,thenBranch:value,elseBranch:value};
  let reads=0;
  const result=collectionCardinalityUpperBound({kind:"geometry",id:"root"},{scalar:()=>undefined,geometry:id=>{reads++;return id==="root"?value:undefined;},scalarCarry:()=>undefined,geometryCarry:()=>undefined});
  expect(result).toBe(2);expect(reads).toBe(1);
});
