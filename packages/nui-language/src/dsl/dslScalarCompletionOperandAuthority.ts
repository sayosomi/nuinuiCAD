import { propertyBindingOccurrenceKey } from "../scalars/propertyBindingCompiler";
import { resolveGeometryPropertyMetadata } from "../scalars/typedGeometryPropertyResolution";
import { scalarExpressionChildren, type ScalarExpressionAst } from "../scalars/expressionAst";
import { resolveAuthoredSourceGeometryDeclaration } from "./sourceLexicalNamespaceIndex";
import { parseDslReferenceToken } from "./dslReferenceTokens";
import type { CompiledDslDocument } from "./dslDocument";
import type { ModuleScalarExpressionSemantic } from "./moduleSemanticTypes";
import type { ScalarExpressionType } from "../scalars/types";
import type { TypedScalarExpression } from "../scalars/typedExpressionAst";
import { bindingIdForStableStatementId } from "../scalars/bindingCatalog";
import { scalarTypeOfDslValueType } from "./dslValueTypes";
import { numericGeometryStaticTargetForConstruction, sourceNumericGeometryPropertyForStaticTarget } from "../geometry/numericGeometryProperties";
import { moduleOwnerIndexOf } from "./moduleSemanticAnalysis";

/** Exact current compiler receipts for non-bare scalar operands. The type
 * proof never infers a geometry/record receiver's type from its spelling. */
export const scalarCompletionResolvedOperandTypes = (compiled:CompiledDslDocument,statementIndex:number,probeAst?:ScalarExpressionAst):ReadonlyMap<string,ScalarExpressionType> => {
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
  const template=compiled.textTemplates?.get(propertyBindingOccurrenceKey(statementIndex,"text"));
  for(const segment of template?.segments??[])if(segment.kind==="hole"&&"expression" in segment)typed(segment.expression);
  // A vacant operand may prevent the full scalar program from being emitted.
  // The compiler still retains exact authored geometry products. Use its own
  // static property resolver on the scratch AST and original lexical owner.
  if(probeAst&&compiled.sourceLexicalNamespace){
    const namespace=compiled.sourceLexicalNamespace;
    const elements=[...compiled.sourceElementsByStatementIndex.values()];
    const orders=new Map([...compiled.sourceElementsByStatementIndex].map(([index,element])=>[element.id,index] as const));
    const properties=resolveGeometryPropertyMetadata(probeAst,elements,orders,{
      currentSourceOrder:statementIndex,
      resolveAuthoredGeometryReceiver:(receiver,member)=>{
        const declaration=resolveAuthoredSourceGeometryDeclaration(namespace,statementIndex,parseDslReferenceToken(receiver.name),member?.name);
        return declaration?compiled.sourceElementsByStatementIndex.get(declaration.statementIndex)?.id??null:null;
      }
    }).geometryPropertyReferences;
    const visit=(node:ScalarExpressionAst)=>{
      const property=properties.get(node.span.start);
      if(property?.type&&(node.kind==="referenceAccess"||node.kind==="geometryProperty"))add(node.span,property.type);
      // Module definitions need not have any runtime instances. Use the same
      // authored lexical declaration and static construction property catalog
      // as property completion, without inventing a materialized geometry ID.
      else if(node.kind==="referenceAccess"&&node.receiver.kind==="reference"&&!node.receiver.localArgumentDotSpan){
        const selectors=node.postfix.flatMap(part=>part.kind==="geometry"&&!part.optional?[part.name]:[]);
        if(selectors.length===node.postfix.length&&selectors.length){
          const declaration=resolveAuthoredSourceGeometryDeclaration(namespace,statementIndex,parseDslReferenceToken(node.receiver.name));
          const owner=moduleOwnerIndexOf(compiled.statements,statementIndex);
          if(declaration?.statement.kind==="element"&&owner!==null&&declaration.statementIndex<statementIndex&&
             !compiled.sourceElementsByStatementIndex.has(declaration.statementIndex)&&
             moduleOwnerIndexOf(compiled.statements,declaration.statementIndex)===owner&&
             sourceNumericGeometryPropertyForStaticTarget(numericGeometryStaticTargetForConstruction(declaration.statement.category,declaration.statement.construction),selectors)){
            add(node.span,{kind:"number"});
          }
        }
      }
      for(const child of scalarExpressionChildren(node))visit(child);
    };
    visit(probeAst);
  }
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
