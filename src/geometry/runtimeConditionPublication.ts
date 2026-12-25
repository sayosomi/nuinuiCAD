import type { ScalarEvaluation, TypedScalarExpression } from "@nuinuicad/nui-language";
import type { ConditionEvaluationTrace, ConditionEvaluationTraceChildRole } from "../scalars/conditionEvaluationTrace";
import { scalarValuesEqual } from "../scalars/expressionEvaluator";
import { equalFinite } from "./runtimePublicationEquality";

/** Match a native condition receipt to the compiler-owned expression and
 * its reached child roles. Arithmetic is not re-evaluated: Rust owns the
 * values. Literal / branch shape and every reached node must be accounted
 * for, so a missing or substituted condition cannot shrink the census. */
export const conditionTraceMatchesExpression = (
  expression: TypedScalarExpression, trace: ConditionEvaluationTrace, bindings: ReadonlyMap<string,ScalarEvaluation>|undefined, lookupProperty: (node:Extract<TypedScalarExpression,{kind:"geometryProperty"}>)=>ScalarEvaluation
): boolean => {
  const visited=new Set<number>();
  const same=equalFinite;
  const visit=(ast:TypedScalarExpression,index:number):boolean=>{
    const node=trace.nodes[index];
    if(!node||visited.has(index)||node.kind!==ast.kind||!same(node.span,ast.span)||
       node.evaluation.status!=="ok"||!same(node.evaluation.type,ast.type))return false;
    visited.add(index);
    if((ast.kind==="unary"||ast.kind==="binary")?node.operator!==ast.operator:node.operator!==undefined)return false;
    const used=new Set<number>();
    const child=(role:ConditionEvaluationTraceChildRole,expected:TypedScalarExpression,argumentIndex?:number)=>{
      const hits=node.children.filter(row=>row.role===role&&row.argumentIndex===argumentIndex);
      if(hits.length!==1||used.has(hits[0]!.nodeIndex)||hits[0]!.nodeIndex>=index)return null;
      const selected=hits[0]!.nodeIndex;
      used.add(selected);
      return visit(expected,selected)?trace.nodes[selected]!.evaluation:null;
    };
    const ok=(result:ScalarEvaluation|null):result is Extract<ScalarEvaluation,{status:"ok"}>=>result?.status==="ok";
    switch(ast.kind){
      case "numberLiteral":case "stringLiteral":case "booleanLiteral":case "choiceLiteral":
        if(node.evaluation.value.kind!==(ast.kind==="numberLiteral"?"number":ast.kind==="stringLiteral"?"string":ast.kind==="booleanLiteral"?"boolean":"choice")||
           !("value" in node.evaluation.value)||!Object.is(node.evaluation.value.value,ast.value))return false;
        break;
      case "noneLiteral":if(node.evaluation.value.kind!=="none")return false;break;
      case "reference":{
        const binding=ast.bindingId&&bindings?.get(ast.bindingId);
        if(!binding||binding.status!=="ok"||!same(binding,node.evaluation))return false;
        break;
      }
      case "geometryProperty":if(!same(lookupProperty(ast),node.evaluation))return false;break;
      case "unary":{
        const operand=child("operand",ast.operand);
        if(!ok(operand))return false;
        if(ast.operator==="!"&&(operand.value.kind!=="boolean"||node.evaluation.value.kind!=="boolean"||
          node.evaluation.value.value===operand.value.value))return false;
        break;
      }
      case "group":{
        const value=child("expression",ast.expression);
        if(!ok(value)||!same(value,node.evaluation))return false;
        break;
      }
      case "binary":{
        const left=child("left",ast.left);if(!ok(left))return false;
        const short=(ast.operator==="&&"&&left.value.kind==="boolean"&&!left.value.value)||
          (ast.operator==="||"&&left.value.kind==="boolean"&&left.value.value)||
          (ast.operator==="??"&&left.value.kind!=="none");
        if(short){if(!same(node.evaluation.value,left.value))return false;}
        else {
          const right=child("right",ast.right);if(!ok(right))return false;
          const l=left.value,r=right.value,actual=node.evaluation.value;
          const comparison=["==","!=","<","<=",">",">="].includes(ast.operator);
          if(comparison){
            if(!same(node.comparisonOperands,{left:l,right:r})||actual.kind!=="boolean")return false;
            let expected:boolean;
            if(ast.operator==="=="||ast.operator==="!=")expected=scalarValuesEqual(l,r)===(ast.operator==="==");
            else {
              if(l.kind!=="number"||r.kind!=="number")return false;
              expected=ast.operator==="<"?l.value<r.value:ast.operator==="<="?l.value<=r.value:ast.operator===">"?l.value>r.value:l.value>=r.value;
            }
            if(actual.value!==expected)return false;
          }else if(ast.operator==="&&"||ast.operator==="||"||ast.operator==="??"){
            if(!same(actual,r))return false;
          }
        }
        break;
      }
      case "valueIf":{
        const condition=child("condition",ast.condition);
        if(!ok(condition)||condition.value.kind!=="boolean")return false;
        const branch=condition.value.value?child("then",ast.thenBranch):child("else",ast.elseBranch);
        if(!ok(branch)||!same(node.evaluation.value,branch.value))return false;
        break;
      }
      case "valueMatch":{
        const scrutinee=child("scrutinee",ast.scrutinee);
        if(!ok(scrutinee))return false;
        const label=ast.scrutinee.type?.kind==="optional"?(scrutinee.value.kind==="none"?"none":"some"):
          scrutinee.value.kind==="choice"?scrutinee.value.value:null;
        const matches=ast.arms.flatMap((arm,i)=>arm.label===label?[i]:[]);
        if(matches.length!==1)return false;
        const i=matches[0]!,branch=child("arm",ast.arms[i]!.expression,i);
        if(!ok(branch)||!same(node.evaluation.value,branch.value))return false;break;
      }
      case "call":
        for(const [i,arg] of ast.args.entries())if(arg.kind==="scalar"&&!ok(child("argument",arg.expression,i)))return false;
        break;
      default:return false;
    }
    return used.size===node.children.length;
  };
  const root=trace.nodes[trace.rootNodeIndex];
  return !!root&&same(root.evaluation,trace.finalEvaluation)&&visit(expression,trace.rootNodeIndex)&&visited.size===trace.nodes.length;
};
