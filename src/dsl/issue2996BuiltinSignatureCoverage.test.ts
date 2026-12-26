import { describe, expect, it } from "vitest";
import { BUILTIN_FUNCTION_DEFINITIONS, type BuiltinFunctionName, compileDslDocument, parseDslSnapshot,
  queryDslCompletion, queryDslSignatureHelp, queryDslReferenceNameBuiltinHoverTarget } from "@nuinuicad/nui-language";

type Oracle = { returnType: string; parameters: readonly (readonly string[])[]; names?: readonly string[] };
const number = (...arities:number[]):Oracle=>({returnType:"number",parameters:arities.map(arity=>Array.from({length:arity},()=>"number"))});
// Independent specification of each current function/overload, not rendered
// by the production type or signature formatter.
const oracles = {
  abs:number(1),min:number(2),max:number(2),sqrt:number(1),
  round:number(1,2),floor:number(1,2),ceil:number(1,2),roundTo:number(2),
  isClose:{returnType:"boolean",parameters:[["number","number","number"]]},
  sin:number(1),cos:number(1),tan:number(1),asin:number(1),acos:number(1),atan:number(1),atan2:number(2),
  spreadAngle:{returnType:"number",names:["length","spread"],parameters:[["number","number"]]},
  string:{returnType:"string",parameters:[["choice(...)"]]},
  nameOf:{returnType:"string",parameters:[["ref"]]},
  sourceName:{returnType:"string?",parameters:[["ref"]]},
  distance:{returnType:"number",parameters:[["point","point"]]},
  angle:{returnType:"number",parameters:[["point","point"]]},
  lineDistance:{returnType:"number",parameters:[["point","line"]]},
  lineAngle:{returnType:"number",parameters:[["endpoint","endpoint"]]},
  pathDistance:{returnType:"number",names:["path","point1","point2"],parameters:[["path","point","point"]]},
  tangentAngle:{returnType:"number",names:["path","point"],parameters:[["path","point"]]}
} satisfies Record<BuiltinFunctionName,Oracle>;
const sourceFor=(text:string)=>({normalizedSource:text,sourceRevision:19});
const details=(name:string,oracle:Oracle)=>oracle.parameters.map(types=>
  `${name}(${types.map((type,i)=>oracle.names?`${oracle.names[i]}: ${type}`:type).join(", ")}) -> ${oracle.returnType}`).join(" | ");
const completionFor=(text:string,position:number)=>{
  const source=sourceFor(text);
  const parsed=parseDslSnapshot(source);
  const compiled=compileDslDocument(text,{preparsed:parsed,sourceRevision:19,
    assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,`issue2996:${i}`]))});
  return queryDslCompletion({source,position,semantic:{sourceRevision:19,compiled}});
};

describe("#2996 canonical function and overload coverage",()=>{
  it("covers the complete authored registry with actual queries for each signature and completion",()=>{
    const covered=new Set<string>();
    expect(BUILTIN_FUNCTION_DEFINITIONS.map(definition=>definition.name).sort()).toEqual(Object.keys(oracles).sort());
    for(const definition of BUILTIN_FUNCTION_DEFINITIONS){
      const name=definition.name,oracle:Oracle=oracles[name];
      const prefix=`nui 1\nconst Local:${oracle.returnType} = `;
      const call=prefix+name+"(";
      const signature=queryDslSignatureHelp({source:sourceFor(call),position:call.length});
      const expected=details(name,oracle);
      expect(signature?.signatures.map(row=>({
        callingStyle:row.callingStyle,returnType:row.returnType,parameters:row.parameters.map(parameter=>({
          name:parameter.name,type:parameter.type,positional:parameter.positional
        }))
      })),name).toEqual(oracle.parameters.map(types=>({callingStyle:oracle.names?"named":"positional",returnType:oracle.returnType,
        parameters:types.map((type,index)=>({name:oracle.names?.[index]??`arg${index+1}`,type,positional:!oracle.names}))})));
      expect(completionFor(call,prefix.length)?.candidates.find(row=>row.kind==="builtin"&&row.label===name)?.detail,name).toBe(expected);
      const hover=queryDslReferenceNameBuiltinHoverTarget({source:sourceFor(call),position:prefix.length+1});
      if(name==="nameOf"||name==="sourceName")expect(hover).toEqual({name,signature:expected,range:{from:prefix.length,to:prefix.length+name.length}});
      else expect(hover,name).toBeNull(); // current hover scope deliberately not broadened
      covered.add(name);
    }
    expect([...covered].sort()).toEqual(Object.keys(oracles).sort());
  });
});
