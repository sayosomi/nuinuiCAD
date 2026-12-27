import type { CompiledDslDocument } from "./dslDocument";
import { parseDslSourceReference, type DslReferencePath } from "./dslReferenceTokens";
import { parseScalarExpression } from "../scalars/expressionParser";
import type { ScalarExpressionAst } from "../scalars/expressionAst";
import type { TypedScalarExpression } from "../scalars/typedExpressionAst";
import type { ModuleDefinitionSemantic, ModuleScalarExpressionSemantic } from "./moduleSemanticTypes";
import { ascendingRangeValues } from "../scalars/rangeValues";
import { scopeChain } from "../scalars/lexicalScopeIndex";
import { propertyBindingOccurrenceKey } from "../scalars/propertyBindingCompiler";
import { indexedForGroupTemplateNamedScope, resolvedIndexedForGroupTemplatePath } from "./moduleSemanticAnalysis";
import { generatedMemberCensus } from "./dslGeneratedReferenceSource";
import { resolveSourceLexicalPath, sourceNamedScopePath, type SourceLexicalDeclaration } from "./sourceLexicalNamespaceIndex";
import { collectionLengthForValueId } from "./geometryArraySemanticAnalysis";

/** Only an actual scalar integer literal is an occurrence selector. The same
 * proof is used for typed reads and compiler-retained transformation headers. */
export const staticCopyOrdinal=(source:string):number|null=>{
  const parsed=parseScalarExpression(source,{start:0,end:source.length});
  const ast=parsed.ast;
  return !parsed.diagnostics.length&&ast?.kind==="numberLiteral"&&
    Number.isSafeInteger(ast.value)&&ast.value>=0?ast.value:null;
};


const literalRangeBound=(ast:ScalarExpressionAst|null|undefined):number|null=>
  ast?.kind==="numberLiteral"?ast.value:
  ast?.kind==="unary"&&ast.operator==="-"&&ast.operand.kind==="numberLiteral"?-ast.operand.value:null;

/** A source-only upper bound for authoring on an incomplete document.
 * Reuses the canonical literal range scheduler, without requiring the
 * evaluated map used by the stronger Copy write proof. An unknown
 * controller cannot be used to reject an otherwise typed reference. */
export const authoredLiteralOccurrenceUpperBound=(compiled:CompiledDslDocument,index:number):number|null=>{
  let count=1,hasLoop=false;const seen=new Set<number>();
  for(let parent=compiled.statements[index]?.enclosing?.statementIndex;parent!==undefined;parent=compiled.statements[parent]?.enclosing?.statementIndex){
    if(seen.has(parent))return null;seen.add(parent);
    const row=compiled.statements[parent];
    if(row?.kind!=="element"||row.type!=="forGroup")continue;
    hasLoop=true;
    if(row.forSource!==undefined)return null;
    const bounds=(["min","max","step"] as const).map(key=>{
      const matches=row.attrs.filter(attr=>attr.key===key);
      if(matches.length!==1)return null;
      const expr=matches[0]!.value,parsed=parseScalarExpression(expr,{start:0,end:expr.length});
      return parsed.diagnostics.length?null:literalRangeBound(parsed.ast);
    });
    if(bounds.some(value=>value===null))return null;
    const [min,max,step]=bounds as [number,number,number],schedule=ascendingRangeValues(min,max,step);
    if(!("values" in schedule))return 0;
    count*=schedule.values.length;
    if(!Number.isSafeInteger(count))return null;
  }
  return hasLoop?count:null;
};

/** Read only compiler-resolved immutable literal/alias declarations. This
 * is a proof of a static value, not a second scalar expression evaluator. */
const staticRootValue=(compiled:CompiledDslDocument,initial:TypedScalarExpression|undefined):number|boolean|null=>{
  let expression=initial;
  const seen=new Set<string>(),versions=compiled.bindingVersions,map=compiled.statementMap;
  while(expression?.kind==="reference"){
    const binding=expression.bindingId;
    if(!binding||seen.has(binding))return null;
    seen.add(binding);
    const ids=versions?.versionIdsByBindingId.get(binding);
    const version=ids?.length===1?versions?.versionsById.get(ids[0]!):undefined;
    const index=version&&map?.statementIndexByStatementId?.get(version.id);
    const statement=index===undefined?undefined:compiled.statements[index];
    if(!version||version.bindingId!==binding||version.initialState.kind==="poisoned"||
      statement?.kind!=="typedDeclaration"||statement.bindingKind!=="const")return null;
    expression=version.initializer;
  }
  if(expression?.kind==="numberLiteral"||expression?.kind==="booleanLiteral")return expression.value;
  if(expression?.kind==="unary"&&expression.operator==="-"&&expression.operand.kind==="numberLiteral")return -expression.operand.value;
  return null;
};

const staticModuleValue=(compiled:CompiledDslDocument,definition:ModuleDefinitionSemantic,initial:ModuleScalarExpressionSemantic|undefined):number|boolean|null=>{
  let expression=initial;
  const seen=new Set<string>(),map=compiled.statementMap;
  while(expression?.ast.kind==="reference"){
    const reads=expression.references;
    const read=reads.length===1?reads[0]:undefined,target=read?.target;
    if(read?.resolution!=="resolved"||target?.kind!=="moduleLocal"||target.carryBindingId||
      seen.has(target.statementId)||map?.statementIdByStatementIndex?.get(target.statementIndex)!==target.statementId||
      target.identity&&(target.identity.localIdentity!==target.statementId||target.identity.documentId!==definition.identity?.documentId))return null;
    seen.add(target.statementId);
    const declaration=compiled.statements[target.statementIndex];
    const body=definition.bodyStatements.filter(row=>row.statementId===target.statementId&&row.statementIndex===target.statementIndex);
    const initializer=body.length===1?body[0]!.scalarExpressions.filter(site=>site.parameterKey===null):[];
    if(declaration?.kind!=="typedDeclaration"||declaration.bindingKind!=="const"||initializer.length!==1)return null;
    expression=initializer[0]!.expression;
  }
  const ast=expression?.ast;
  return ast?.kind==="booleanLiteral"?ast.value:literalRangeBound(ast);
};

/** Exact authored control ancestry is not an occurrence census. Any
 * compiler-resolved caller control may consume a completed provider.
 * Only provider-exclusive static numeric loops may contribute rows; never
 * enumerate collection/carry providers or infer a binder target here. */
export const copyControlOwner=(compiled:CompiledDslDocument,index:number)=>{
  const ns=compiled.sourceLexicalNamespace,map=compiled.statementMap;
  const start=ns?.scopeIndex.scopeOfStatement.get(index);
  if(!ns||!map||!start)return null;
  const chain=scopeChain(ns.scopeIndex,start).map(id=>ns.scopeIndex.scopes.get(id));
  const boundaryIndex=chain.findIndex(scope=>scope?.kind==="root"||scope?.kind==="module"||scope?.kind==="example");
  const boundary=chain[boundaryIndex];
  if(!boundary)return null;
  const analysis=compiled.moduleSemanticAnalysis??compiled.sourceSemanticAnalysis;
  const definition=boundary.kind==="module"?analysis?.definitions.find(row=>row.bodyScopeId===boundary.id):undefined;
  if(boundary.kind==="module"&&!definition)return null;
  const loopIndices:number[]=[];
  const loopCounts:(number|null)[]=[];
  let unknownCondition=false;
  let inactive=false;
  let staticProviderControls=true;
  for(const scope of chain.slice(0,boundaryIndex)){
    if(!scope)return null;
    if(scope.kind==="namespace"||scope.kind==="group")continue;
    const headerIndex=scope.openingStatementIndex;
    if(scope.kind==="extract"){
      const member=compiled.statements[index],ids=map.statementIdByStatementIndex;
      const part=member?.kind==="element"?member.extractPart:undefined;
      const census=headerIndex!==null&&ids?generatedMemberCensus(compiled.statements,ids,headerIndex):null;
      if(!part||part.declarationIndex!==headerIndex||census?.members.get(part.partIndex)?.index!==index)return null;
      continue;
    }
    if(headerIndex===null)return null;
    const header=compiled.statements[headerIndex],headerId=map.statementIdByStatementIndex?.get(headerIndex);
    if(!headerId||map.statementIndexByStatementId?.get(headerId)!==headerIndex||
      header?.kind!=="element"||!header.opensBlock||
      ns.scopeIndex.scopeOfStatement.get(headerIndex)!==scope.parentId)return null;
    const sourceElement=compiled.sourceElementsByStatementIndex.get(headerIndex);
    const body=definition?.bodyStatements.filter(row=>row.statementId===headerId&&row.statementIndex===headerIndex);
    if(!definition?(!sourceElement||map.elementIdByStatementIndex.get(headerIndex)!==sourceElement.id||
      map.byElementId.get(sourceElement.id)?.statementIndex!==headerIndex):body?.length!==1)return null;
    const moduleExpression=(key:string)=>{
      const sites=body?.[0]?.scalarExpressions.filter(site=>site.parameterKey===key);
      return sites?.length===1?sites[0]!.expression:undefined;
    };
    if(scope.kind==="then"||scope.kind==="else"){
      if(header.type!=="conditionalGroup"||header.category!=="if")return null;
      const conditions=header.attrs.filter(attr=>attr.key==="condition");
      if(conditions.length!==1)return null;
      const attr=conditions[0]!,parsed=parseScalarExpression(attr.value,{start:0,end:attr.value.length},{rolePostfix:compiled.stagedRootScalarReferenceRoles,allowOpaqueNamedCalls:!!definition});
      if(parsed.diagnostics.length||!parsed.ast||!definition&&sourceElement?.type!=="conditionalGroup")return null;
      const moduleCondition=definition?moduleExpression("condition"):undefined;
      const rootCondition=compiled.conditionalGroupConditions?.get(propertyBindingOccurrenceKey(headerIndex,"condition"));
      if((definition?moduleCondition:rootCondition)?.type?.kind!=="boolean")return null;
      const value=definition?staticModuleValue(compiled,definition,moduleCondition):staticRootValue(compiled,rootCondition);
      if(parsed.ast.kind==="booleanLiteral"&&parsed.ast.value!==value)return null;
      if(value===null){unknownCondition=true;continue;}
      if(typeof value!=="boolean")return null;
      if(value!==(scope.kind==="then"))inactive=true;
      continue;
    }
    if(scope.kind!=="forGroup"||header.type!=="forGroup"||header.category!=="for")return null;
    const iteration=ns.scopeIndex.forGroupIterationSlots.get(scope.id);
    if(!iteration||iteration.scopeId!==scope.id||iteration.statementIndex!==headerIndex||!iteration.valueType||
      compiled.diagnostics.some(diagnostic=>diagnostic.severity==="error"&&diagnostic.statementIndex===headerIndex))return null;
    loopIndices.unshift(headerIndex);
    if(!definition&&(sourceElement?.type!=="forGroup"||sourceElement.iterationSource!==header.forSource||
      (sourceElement.carries?.length??0)!==(header.forCarries?.length??0)))return null;
    if(header.forCarries?.length)staticProviderControls=false;
    if(header.forSource!==undefined){
      // Valid typed collection control proves the caller ancestry, not a
      // numerical provider schedule. Its count is immaterial for an already
      // completed independent provider.
      staticProviderControls=false;
      const source=parseDslSourceReference(header.forSource);
      const lookup=source.kind==="valid"?resolveSourceLexicalPath(ns,headerIndex,source.reference.path):null;
      const valueId=sourceElement?.type==="forGroup"?sourceElement.iterationSourceValueId:undefined;
      const collectionId=valueId??(lookup?.kind==="resolved"?lookup.declaration.statementId:undefined);
      if(collectionId&&ns.geometryArraySemanticAnalysis&&collectionLengthForValueId(ns.geometryArraySemanticAnalysis,collectionId)===0)
        inactive=true;
      loopCounts.unshift(null);
      continue;
    }
    const bounds=(["min","max","step"] as const).map(key=>{
      const matches=header.attrs.filter(attr=>attr.key===key);
      if(matches.length!==1)return undefined;
      const attr=matches[0]!,parsed=parseScalarExpression(attr.value,{start:0,end:attr.value.length},{rolePostfix:compiled.stagedRootScalarReferenceRoles,allowOpaqueNamedCalls:!!definition});
      if(parsed.diagnostics.length||!parsed.ast)return undefined;
      const authoredLiteral=literalRangeBound(parsed.ast);
      if(definition){
        const expression=moduleExpression(key);
        if(expression?.type?.kind!=="number")return undefined;
        const value=staticModuleValue(compiled,definition,expression);
        if(authoredLiteral!==null&&authoredLiteral!==value)return undefined;
        return value===null||typeof value==="number"?value:undefined;
      }
      const stored=sourceElement?.type==="forGroup"?sourceElement[key]:undefined;
      if(typeof stored==="number")return authoredLiteral===stored?stored:undefined;
      const binding=compiled.numericBindings?.get(propertyBindingOccurrenceKey(headerIndex,key));
      if(!stored||stored.kind!=="expression"||!binding||stored.expression!==binding.expression||binding.typedExpression?.type?.kind!=="number")return undefined;
      const value=staticRootValue(compiled,binding.typedExpression);
      if(authoredLiteral!==null&&authoredLiteral!==value)return undefined;
      return value===null||typeof value==="number"?value:undefined;
    });
    if(bounds.some(value=>value===undefined))return null;
    if(bounds.some(value=>value===null)){loopCounts.unshift(null);continue;}
    const [min,max,step]=bounds as [number,number,number];
    const schedule=ascendingRangeValues(min,max,step);
    if(!("values" in schedule))return null;
    loopCounts.unshift(schedule.values.length);
    if(!schedule.values.length)inactive=true;
  }
  return {boundary,loopIndices,loopCounts,unknownCondition,inactive,staticProviderControls};
};

/** Only a provider with fully static control/cardinality has an occurrence
 * census. Nested ranges multiply; an unknown provider is never enumerated. */
const staticCopyControlCensus=(owner:NonNullable<ReturnType<typeof copyControlOwner>>)=>{
  if(!owner.staticProviderControls||owner.inactive||owner.unknownCondition||!owner.loopCounts.every((count):count is number=>count!==null))return null;
  const count=owner.loopCounts.reduce((total,size)=>total*size,1);
  return Number.isSafeInteger(count)?{...owner,count,loopCounts:owner.loopCounts}:null;
};

const staticCopyLoopOwner=(compiled:CompiledDslDocument,index:number)=>{
  const owner=copyControlOwner(compiled,index);
  return owner&&staticCopyControlCensus(owner);
};

export const proveStaticCopyOccurrence=(compiled:CompiledDslDocument,declaration:SourceLexicalDeclaration,ordinal:number)=>{
  const ns=compiled.sourceLexicalNamespace,map=compiled.statementMap;
  if(!ns||!map||declaration.kind!=="geometry"||declaration.statement.kind!=="element"||
     map.statementIdByStatementIndex?.get(declaration.statementIndex)!==declaration.statementId||
     map.statementIndexByStatementId?.get(declaration.statementId)!==declaration.statementIndex)return null;
  const loop=staticCopyLoopOwner(compiled,declaration.statementIndex);
  if(!loop?.loopIndices.length||ordinal>=loop.count)return null;
  // The named path omits the anonymous repeat frame, but only after the
  // unique static schedule and template identity have been established.
  const namedScope=indexedForGroupTemplateNamedScope(ns,declaration);
  const groups=namedScope?sourceNamedScopePath(compiled.statements,ns,namedScope,loop.boundary.id,false,true):null;
  if(!groups)return null;
  return {loop,groups};
};

/** The compiler owns completed-iteration lookup. Do not scan names or
 * infer a generated ordinal from an element ID. */
export const resolveStaticCopyOccurrencePath=(compiled:CompiledDslDocument,useIndex:number,path:DslReferencePath,statementId:string)=>
  compiled.sourceLexicalNamespace&&resolvedIndexedForGroupTemplatePath(compiled.sourceLexicalNamespace,compiled.statements,useIndex,path,statementId)?.at(-1);

/** The compiler-resolved declaration and caller expose their exact controller
 * chains. At the earliest admissible shared iteration, no previous iteration
 * is available. Only provider-exclusive loops completed before the caller
 * contribute all their rows. A provider in the same frame contributes its
 * current row, not the final loop census. */
export const proveCompletedCopyPrefix=(compiled:CompiledDslDocument,providerIndex:number,useIndex:number,
  provider:NonNullable<ReturnType<typeof staticCopyLoopOwner>>,caller:NonNullable<ReturnType<typeof copyControlOwner>>,
  ordinal:number):boolean=>{
  if(!provider.count||caller.inactive||providerIndex>=useIndex)return false;
  let shared=0;
  while(shared<provider.loopIndices.length&&shared<caller.loopIndices.length&&
    provider.loopIndices[shared]===caller.loopIndices[shared])shared++;
  const scopes=compiled.sourceLexicalNamespace?.scopeIndex.scopes;
  if(!scopes)return false;
  const exclusive=provider.loopIndices.slice(shared);
  for(const header of exclusive){
    const matches=[...scopes.values()].filter(scope=>scope.kind==="forGroup"&&scope.openingStatementIndex===header);
    if(matches.length!==1||matches[0]!.exitStatementIndex>useIndex)return false;
  }
  const available=provider.loopCounts.slice(shared).reduce((count,size)=>count*size,1);
  return Number.isSafeInteger(available)&&ordinal<available;
};
