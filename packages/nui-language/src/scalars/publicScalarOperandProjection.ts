import type { ModuleScalarExpressionSemantic } from "../dsl/moduleSemanticTypes";
import { remapTypedExpressionSourceOrders } from "./scalarProgram";
import type { TypedScalarExpression,TypedBuiltinArgument,TypedScalarCallExpressionNode } from "./typedExpressionAst";

const spanKey=(span:{start:number;end:number})=>JSON.stringify([span.start,span.end]);
const callKey=(call:TypedScalarCallExpressionNode,ordinal:number)=>JSON.stringify([call.name,call.span.start,call.span.end,ordinal]);
const sameType=(a:TypedScalarExpression,b:TypedScalarExpression)=>a.type&&b.type&&JSON.stringify(a.type)===JSON.stringify(b.type);

/** The authored frontend owns ordinary checked scalar/record/binder nodes.
 * Copy only compiler-proved public geometry operands from the materialized
 * tree; other nodes keep their existing source-order and binding authority.
 * Both trees use the same remap traversal, not a second expression evaluator. */
export const projectPublicScalarOperands=(source:TypedScalarExpression,runtime:TypedScalarExpression,
  semantic:ModuleScalarExpressionSemantic,sourceOrderFor:(order:number)=>number):TypedScalarExpression|null=>{
  const publicProperties=semantic.geometryProperties.filter(ref=>ref.target?.kind==="deferredModuleExportProperty");
  const publicArgs=semantic.geometryBuiltinArguments.filter(arg=>arg.reference.target?.kind==="deferredModuleExport");
  const properties=new Map(publicProperties.map(ref=>[spanKey(ref.span),ref]));
  const args=new Map(publicArgs.map(arg=>[JSON.stringify([arg.builtinName,arg.callSpan.start,arg.callSpan.end,arg.argumentIndex]),arg]));
  if(properties.size!==publicProperties.length||args.size!==publicArgs.length)return null;
  const runtimeProperties=new Map<string,TypedScalarExpression[]>();
  const runtimeArgs=new Map<string,TypedBuiltinArgument[]>();
  remapTypedExpressionSourceOrders(runtime,order=>order,{
    projectExpression(node){
      const key=spanKey(node.span),property=properties.get(key);
      if(property&&(node.kind!=="geometryProperty"||node.property===property.property)){
        const rows=runtimeProperties.get(key)??[];rows.push(node);runtimeProperties.set(key,rows);
        return node;
      }
      return undefined;
    },
    projectGeometryArgument(call,ordinal){
      const key=callKey(call,ordinal),argument=call.args[ordinal];
      if(args.has(key)&&argument&&argument.kind!=="scalar"){
        const rows=runtimeArgs.get(key)??[];rows.push(argument);runtimeArgs.set(key,rows);
        return argument;
      }
      return undefined;
    }
  });
  const consumed=new Set<string>();
  let invalid=false;
  const result=remapTypedExpressionSourceOrders(source,sourceOrderFor,{
    projectExpression(node){
      const key=spanKey(node.span),property=properties.get(key);
      if(!property||node.kind!=="geometryProperty"||node.property!==property.property)return undefined;
      const rows=runtimeProperties.get(key),replacement=rows?.[0];
      if(rows?.length!==1||!replacement||!sameType(node,replacement)||consumed.has(key)){invalid=true;return undefined;}
      consumed.add(key);return replacement;
    },
    projectGeometryArgument(call,ordinal){
      const key=callKey(call,ordinal),semanticArg=args.get(key);
      if(!semanticArg)return undefined;
      const original=call.args[ordinal],rows=runtimeArgs.get(key),replacement=rows?.[0];
      if(rows?.length!==1||!replacement||!original||original.kind==="scalar"||replacement.kind==="scalar"||
        original.kind!==replacement.kind||!replacement.target||
        (original.kind==="geometryEndpoint"?replacement.kind!=="geometryEndpoint"||original.endpointKey!==replacement.endpointKey:
         replacement.kind!=="geometryReference"||original.expectedGeometryType!==replacement.expectedGeometryType)||consumed.has(key)){
        invalid=true;return undefined;
      }
      consumed.add(key);return replacement;
    }
  });
  return !invalid&&consumed.size===properties.size+args.size?result:null;
};
