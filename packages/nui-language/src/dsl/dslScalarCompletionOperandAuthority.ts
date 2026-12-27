import type { CompiledDslDocument } from "./dslDocument";
import type { ModuleScalarExpressionSemantic } from "./moduleSemanticTypes";
import type { ScalarExpressionType } from "../scalars/types";
import type { TypedScalarExpression } from "../scalars/typedExpressionAst";
import { bindingIdForStableStatementId } from "../scalars/bindingCatalog";
import { scalarTypeOfDslValueType } from "./dslValueTypes";

/** Exact current compiler receipts for non-bare scalar operands. The type
 * proof never infers a geometry/record receiver's type from its spelling. */
export const scalarCompletionResolvedOperandTypes = (compiled:CompiledDslDocument,statementIndex:number):ReadonlyMap<string,ScalarExpressionType> => {
  const types=new Map<string,ScalarExpressionType>();
  const add=(span:{start:number;end:number},type:ScalarExpressionType|null)=>{if(type)types.set(`${span.start}:${span.end}`,type);};
  const typed=(node:TypedScalarExpression):void=>{
    add(node.span,node.type);
    switch(node.kind){
      case "group":typed(node.expression);break;
      case "unary":typed(node.operand);break;
      case "binary":typed(node.left);typed(node.right);break;
      case "valueIf":typed(node.condition);typed(node.thenBranch);if(node.elseBranch)typed(node.elseBranch);break;
      case "valueMatch":typed(node.scrutinee);node.arms.forEach(arm=>typed(arm.expression));break;
      case "call":node.args.forEach(arg=>{if(arg.kind==="scalar")typed(arg.expression);});break;
      default:break;
    }
  };
  const semantic=(expression:ModuleScalarExpressionSemantic|null|undefined)=>{
    if(!expression)return;
    add(expression.ast.span,expression.type);
    for(const property of expression.geometryProperties)if(property.resolution==="resolved")add(property.span,property.type);
    for(const member of expression.optionalMembers??[])if(member.resolution==="resolved"&&scalarTypeOfDslValueType(member.memberType))add(member.span,{kind:"optional",valueType:scalarTypeOfDslValueType(member.memberType)!});
  };
  const id=compiled.statementMap?.statementIdByStatementIndex?.get(statementIndex);
  if(id){
    const program=compiled.scalarProgram?.statements.find(row=>row.bindingId===bindingIdForStableStatementId(id));
    if(program?.declaration.initializer)typed(program.declaration.initializer);
    const analysis=compiled.moduleSemanticAnalysis;
    semantic(analysis?.rootScalarExpressionsByStatementId.get(id)?.expression);
    for(const site of analysis?.rootElementScalarExpressionsByStatementId.get(id)??[])semantic(site.expression);
    for(const site of analysis?.rootOptionalTextHolesByStatementId?.get(id)??[])semantic(site.expression);
    for(const parameter of analysis?.instancesByStatementId.get(id)?.parameterBindings??[])if(parameter.value?.kind==="scalar")semantic(parameter.value.expression);
    for(const definition of analysis?.definitions??[]){
      semantic(definition.localScalars.find(row=>row.statementId===id)?.initializer);
      const body=definition.bodyStatements.find(row=>row.statementId===id);
      for(const site of body?.scalarExpressions??[])semantic(site.expression);
      for(const site of body?.textTemplateHoles??[])semantic(site.expression);
    }
  }
  return types;
};
