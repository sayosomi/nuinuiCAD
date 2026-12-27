import { parseScalarExpression } from "../scalars/expressionParser";
import { collectScalarExpressionReferences } from "../scalars/expressionReferenceCollector";
import { typecheckScalarExpression } from "../scalars/expressionTypecheck";
import { resolveModuleLexicalPath,isModuleLookupVisibleWithinBody } from "./moduleLexicalResolution";
import { propertyBindingOccurrenceKey } from "../scalars/propertyBindingCompiler";
import { resolveGeometryPropertyMetadata } from "../scalars/typedGeometryPropertyResolution";
import { scalarExpressionChildren, type ScalarExpressionAst } from "../scalars/expressionAst";
import { resolveAuthoredSourceGeometryDeclaration } from "./sourceLexicalNamespaceIndex";
import { parseDslReferenceToken } from "./dslReferenceTokens";
import type { CompiledDslDocument } from "./dslDocument";
import type { ModuleScalarExpressionSemantic } from "./moduleSemanticTypes";
import type { ScalarExpressionType } from "../scalars/types";
import type { TypedScalarExpression,ScalarExpressionResolvedGeometryProperty } from "../scalars/typedExpressionAst";
import { bindingIdForStableStatementId } from "../scalars/bindingCatalog";
import { scalarTypeOfDslValueType,scalarExpressionTypeOfDslValueType } from "./dslValueTypes";
import { numericGeometryStaticTargetForConstruction, sourceNumericGeometryPropertyForStaticTarget } from "../geometry/numericGeometryProperties";
import { moduleOwnerIndexOf } from "./moduleSemanticAnalysis";

/** Static local Module declarations have no materialized element in an
 * incomplete document. Carry the same canonical construction-property proof
 * used for scalar operand completion, never an invented model element ID. */
const completionStaticModuleProperty=(compiled:CompiledDslDocument,statementIndex:number,node:ScalarExpressionAst):ScalarExpressionResolvedGeometryProperty|null=>{
  const namespace=compiled.sourceLexicalNamespace;
  if(!namespace||node.kind!=="referenceAccess"||node.receiver.kind!=="reference"||node.receiver.localArgumentDotSpan)return null;
  const selectors=node.postfix.flatMap(part=>part.kind==="geometry"&&!part.optional?[part.name]:[]);
  if(selectors.length!==node.postfix.length||!selectors.length)return null;
  const declaration=resolveAuthoredSourceGeometryDeclaration(namespace,statementIndex,parseDslReferenceToken(node.receiver.name));
  const owner=moduleOwnerIndexOf(compiled.statements,statementIndex);
  if(declaration?.statement.kind!=="element"||owner===null||declaration.statementIndex>=statementIndex||
     compiled.sourceElementsByStatementIndex.has(declaration.statementIndex)||moduleOwnerIndexOf(compiled.statements,declaration.statementIndex)!==owner)return null;
  const property=sourceNumericGeometryPropertyForStaticTarget(numericGeometryStaticTargetForConstruction(declaration.statement.category,declaration.statement.construction),selectors);
  return property?{kind:"pendingAuthoredModuleProperty",property,targetSourceOrder:declaration.statementIndex,type:{kind:"number"}}:null;
};

const completionGeometryOperandResolution=(compiled:CompiledDslDocument,statementIndex:number,ast:ScalarExpressionAst)=>{
  const namespace=compiled.sourceLexicalNamespace!;
  const elements=[...compiled.sourceElementsByStatementIndex.values()];
  const orders=new Map([...compiled.sourceElementsByStatementIndex].map(([index,element])=>[element.id,index] as const));
  const staticProperties=new Map<number,ScalarExpressionResolvedGeometryProperty>();
  const visit=(node:ScalarExpressionAst)=>{
    const proof=completionStaticModuleProperty(compiled,statementIndex,node);
    if(proof)staticProperties.set(node.span.start,proof);
    for(const child of scalarExpressionChildren(node))visit(child);
  };
  visit(ast);
  const resolved=resolveGeometryPropertyMetadata(ast,elements,orders,{
    currentSourceOrder:statementIndex,skipPropertySpanStarts:new Set(staticProperties.keys()),
    resolveAuthoredGeometryReceiver:(receiver,member)=>{
      const declaration=resolveAuthoredSourceGeometryDeclaration(namespace,statementIndex,parseDslReferenceToken(receiver.name),member?.name);
      return declaration?compiled.sourceElementsByStatementIndex.get(declaration.statementIndex)?.id??null:null;
    }
  });
  return {...resolved,geometryPropertyReferences:new Map([...resolved.geometryPropertyReferences,...staticProperties])};
};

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
    const properties=completionGeometryOperandResolution(compiled,statementIndex,probeAst).geometryPropertyReferences;
    const visit=(node:ScalarExpressionAst)=>{
      const property=properties.get(node.span.start);
      if(property?.type&&(node.kind==="referenceAccess"||node.kind==="geometryProperty"))add(node.span,property.type);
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

/** Validate the authored numeric selector, not the spelling of its owner.
 * The common lexical resolver and scalar checker remain authoritative even
 * when the following property name is still unfinished. No evaluation or
 * candidate-specific document compilation is needed. */
export const scalarCompletionOccurrenceOperandValid=(compiled:CompiledDslDocument,statementIndex:number,source:string):boolean=>{
  const namespace=compiled.sourceLexicalNamespace;
  const parsed=parseScalarExpression(source,{start:0,end:source.length},{rolePostfix:compiled.stagedRootScalarReferenceRoles});
  if(!namespace||!parsed.ast||parsed.diagnostics.length)return false;
  const ids=compiled.statementMap?.statementIdByStatementIndex??new Map(namespace.allDeclarations.map(row=>[row.statementIndex,row.statementId]));
  const ownerIndex=moduleOwnerIndexOf(compiled.statements,statementIndex),header=ownerIndex===null?undefined:compiled.statements[ownerIndex];
  const ownerScope=ownerIndex===null?undefined:[...namespace.scopeIndex.scopes.values()].find(scope=>scope.kind==="module"&&scope.openingStatementIndex===ownerIndex);
  const overlays=header?.kind==="moduleDefinition"&&ownerScope?[{bodyScopeId:ownerScope.id,value:header,parameters:header.parameters.map((value,index)=>({index,name:value.name,value}))}]:[];
  const resolve=(name:string):ScalarExpressionType|null=>{
    const lookup=resolveModuleLexicalPath({sourceNamespace:namespace,stableStatementIdByIndex:ids,parameterOverlays:overlays},statementIndex,parseDslReferenceToken(name));
    if(lookup.kind==="invalidOverlayTraversal"||ownerScope&&!isModuleLookupVisibleWithinBody(namespace,lookup,ownerScope.id))return null;
    if(lookup.kind==="parameter")return scalarExpressionTypeOfDslValueType(lookup.parameter.value.valueType);
    if(lookup.kind==="iteration")return lookup.valueType?scalarExpressionTypeOfDslValueType(lookup.valueType):{kind:"number"};
    if(lookup.kind==="resolved"&&lookup.declaration.statementIndex<statementIndex&&lookup.declaration.statement.kind==="typedDeclaration")return scalarExpressionTypeOfDslValueType(lookup.declaration.statement.valueType);
    return null;
  };
  try{
    const refs=collectScalarExpressionReferences(parsed.ast,{authoredReceiversAreBoundSeparately:true});
    const types=refs.map(ref=>resolve(ref.name));
    if(types.some(type=>!type))return false;
    const geometry=completionGeometryOperandResolution(compiled,statementIndex,parsed.ast);
    if(geometry.issues.length)return false;
    const checked=typecheckScalarExpression(parsed.ast,{expectedType:{kind:"number"},references:types.map(type=>({kind:"resolvedType" as const,bindingId:null,type})),geometryPropertyReferences:geometry.geometryPropertyReferences});
    return checked.type?.kind==="number"&&checked.diagnostics.length===0;
  }catch{return false;}
};
