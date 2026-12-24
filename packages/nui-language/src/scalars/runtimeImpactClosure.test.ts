import { describe, expect, it } from "vitest";
import { typedRuntimeImpactClosure, typedDependencyTopologyChangedSources } from "./runtimeImpactClosure";
import { typedDependencyEndpointId, type TypedDependencyGraph, type TypedDependencyEdge, type TypedDependencyEndpoint } from "./typedDependencyGraph";

const element=(id:string):TypedDependencyEndpoint=>({kind:"element",id,name:id,statementIndex:0});
const stage=(id:string,path:string):TypedDependencyEndpoint=>({kind:"geometry-stage",id:`${id}\u0000*\u0000${path}`,ownerId:id,name:id,statementIndex:0,stagePath:[path]});
const edge=(from:TypedDependencyEndpoint,to:TypedDependencyEndpoint,extras:Partial<TypedDependencyEdge>={}):TypedDependencyEdge=>
  ({kind:"geometry",from,to,span:null,requiredness:"required",...extras});
const graph=(edges:TypedDependencyEdge[]):TypedDependencyGraph=>{
  const directByEndpointId=new Map<string,TypedDependencyEdge[]>(),reverseByEndpointId=new Map<string,TypedDependencyEdge[]>();
  for(const row of edges){
    for(const [table,id] of [[directByEndpointId,typedDependencyEndpointId(row.from)],[reverseByEndpointId,typedDependencyEndpointId(row.to)]] as const){
      const group=table.get(id)??[];group.push(row);table.set(id,group);
    }
  }
  return {edges,directByEndpointId,reverseByEndpointId,evaluationOrder:[],cycles:[],transformationPlans:[],
    geometryValueExecutionPositionByOccurrence:new Map()};
};

describe("compiler runtime impact closure",()=>{
  it("does not turn a changed stage checkpoint into a whole-owner seed",()=>{
    const before=stage("Rail","base"),after=stage("Rail","final");
    const oldReader=element("OldReader"),newReader=element("NewReader");
    const g=graph([edge(before,element("Rail")),edge(after,before),edge(oldReader,before),edge(newReader,after)]);
    const impact=typedRuntimeImpactClosure(g,{endpoints:[after]});
    if(impact.status!=="impact")throw Error(impact.status);
    expect([...impact.closure.elements].sort()).toEqual(["NewReader","Rail"]);
    expect(impact.closure.endpointIds.has(typedDependencyEndpointId(before))).toBe(false);
    expect(impact.closure.endpointIds.has("element:OldReader")).toBe(false);
  });

  it("distinguishes known inactive, known active and unproved dynamic branches",()=>{
    const dependency=element("Point"),reader=element("ConditionalReader");
    const guard={controllerId:"controller",branch:"then",controllerExpression:{kind:"booleanLiteral",type:{kind:"boolean"},value:true,span:{start:0,end:1}}} as const;
    const g=graph([edge(reader,dependency,{requiredness:"conditional",activation:{guards:[guard]}})]);
    expect(typedRuntimeImpactClosure(g,{elements:["Point"]}).status).toBe("unproved-edge");
    expect(typedRuntimeImpactClosure(g,{elements:["Point"]},new Map([["controller","forged"]]))).toEqual({status:"unproved-controller",endpointId:"controller"});
    const active=typedRuntimeImpactClosure(g,{elements:["Point"]},new Map([["controller","then"]]));
    const inactive=typedRuntimeImpactClosure(g,{elements:["Point"]},new Map([["controller","else"]]));
    if(active.status!=="impact"||inactive.status!=="impact")throw Error("Known guard not admitted");
    expect(active.closure.elements.has("ConditionalReader")).toBe(true);
    expect(inactive.closure.elements.has("ConditionalReader")).toBe(false);
    expect(typedRuntimeImpactClosure(g,{endpoints:[element("Nonexistent")]}).status).toBe("unproved-endpoint");
  });

  it("topology delta uses compiler identity, not transient physical spans or display names",()=>{
    const a=edge(element("Reader"),element("A"));
    const before=graph([a]);
    const relocated=graph([{...a,from:{...a.from,name:"Renamed",statementIndex:42} as TypedDependencyEndpoint,span:{start:10,end:20}}]);
    expect([...typedDependencyTopologyChangedSources(before,relocated)]).toEqual([]);
    const after=graph([edge(element("Reader"),element("B"))]);
    expect([...typedDependencyTopologyChangedSources(before,after)]).toEqual(["element:Reader"]);
    expect([...typedDependencyTopologyChangedSources(before,graph([{...a,requiredness:"conditional"}]))]).toEqual(["element:Reader"]);
  });
});
