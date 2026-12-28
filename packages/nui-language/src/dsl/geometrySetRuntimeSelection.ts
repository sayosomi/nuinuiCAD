import type { DocumentId } from "../document/multiDocumentPrimitives";
import { isGeometryDeclarationCategory } from "./dslConstructions";
import { createGeneratedMemberCensusLookup } from "./dslGeneratedReferenceSource";
import type { CompiledDslDocument,DslDocumentData } from "./dslDocument";
import type { DslDiagnostic, DslStatement } from "./dslTypes";
import { namespaceDrawableSourceAtoms, type GeometrySetSourceAtom, type GeometrySetSourceMember } from "./geometrySetSelection";
import type { ModuleSemanticAnalysis, ResolvedModuleGeometryExport } from "./moduleSemanticTypes";
import type { ModuleRuntimeContext } from "./moduleRuntimeContext";
import type { ModuleOrigin, MaterializedExecutionStatement } from "./moduleMaterialization";
import { scopeChain } from "../scalars/lexicalScopeIndex";
import type { SourceLexicalNamespaceIndex, SourceLexicalDeclaration } from "./sourceLexicalNamespaceIndex";
import { createExactAuthoredRuntimeSourceOccurrenceLookup, createExactModuleDefinitionRuntimePathsLookup, exactMaterializedExecutionRoster, exactModuleDefinitionRuntimePaths, sourceOwnerByRuntimeElementId, type SourceOwner } from "./sourceOwnership";
import { runtimeChildIds } from "../model/containers";
import type { ElementId } from "../types/geometry";

type PublicMemberAtom = Extract<GeometrySetSourceAtom,{kind:"publicMember"}>;

/** A collection may name a public drawable. The regular Module semantic export
 * table proves membership; immutable values, forwarded inputs and private names
 * are not promoted to drawable identity by a matching spelling. */
export const geometrySetPublicDrawableExport = (
  atom: PublicMemberAtom, analysis: ModuleSemanticAnalysis | undefined, runtime: Pick<ModuleRuntimeContext,"definitionFor"> | undefined
): ResolvedModuleGeometryExport | null => {
  const instance = analysis?.instancesByStatementId.get(atom.statementId);
  if (!instance?.callee || instance.statementIndex !== atom.statementIndex || instance.calleeResolution !== "resolved") return null;
  const definition = runtime
    ? runtime.definitionFor(instance.callee.definitionIdentity)
    : analysis?.definitionsByStatementId.get(instance.callee.definitionStatementId);
  const matches = definition?.exports.filter(entry => entry.name === atom.memberName) ?? [];
  const exported = matches.length === 1 ? matches[0] : undefined;
  return exported?.kind === "geometry" && exported.category && !exported.backingTarget ? exported : null;
};

/** Source diagnostics exist even when the Group's Module is never instantiated. */
export const geometrySetPublicMemberDiagnostics = (
  namespace: SourceLexicalNamespaceIndex | undefined,
  statements: readonly DslStatement[],
  analysis: ModuleSemanticAnalysis | undefined,
  runtime?: Pick<ModuleRuntimeContext,"definitionFor">
): DslDiagnostic[] => {
  const diagnostics: DslDiagnostic[] = [];
  for(const plan of namespace?.geometrySetPlans?.values() ?? []) {
    const statement=statements[plan.groupStatementIndex];
    if(statement?.kind!=="geometrySet")continue;
    for(const {selector,publicMember} of plan.selectors){
      if(!publicMember||geometrySetPublicDrawableExport(publicMember,analysis,runtime))continue;
      diagnostics.push({
        severity:"error",code:"geometry-set-public-drawable-unavailable",
        message:"Moduleの公開描画図形を指定してください。非公開の名前や描画を持たない値は選択できません。",
        statementIndex:plan.groupStatementIndex,line:statement.line,column:selector.span.start+1,
        logicalSpan:selector.span,...(selector.physicalSpan?{physicalSpan:selector.physicalSpan}:{}),exactSpanOnly:true
      });
    }
  }
  return diagnostics;
};

export type GeometrySetContext = {
  documentId?: DocumentId;
  groupStatementId: string;
  /** Exact compiler materialization path of the containing Module instance;
   * empty for a top-level collection. No display names or ID string parsing. */
  instancePath: readonly string[];
};

/** Exact narrow compiler inventory; available before evaluation dependency
 * graph construction as well as from a completed document. */
export type GeometrySetSelectionDocument = Pick<CompiledDslDocument,
  "statementMap"|"statements"|"diagnostics"|"sourceLexicalNamespace"|"moduleSemanticAnalysis"|"moduleRuntimeContext"|"moduleMaterialization"> & {
  document:Pick<DslDocumentData,"elements">|null;
};
export type NamespaceDrawableSourceMember = {
  kind:"namespace"; namespaceStatementId:string; atom:GeometrySetSourceAtom;
};
export type InstanceDrawableSourceMember = {
  kind:"instance"; instanceStatementId:string; atom:GeometrySetSourceAtom;
};
export type OperationDrawableSourceMember = {
  kind:"operation"; operationStatementId:string; atom:GeometrySetSourceAtom;
};
export type DrawableSourceMember = GeometrySetSourceMember | NamespaceDrawableSourceMember | InstanceDrawableSourceMember | OperationDrawableSourceMember;
export type DrawableTemplateOwner=Pick<SourceOwner,"runtimeElementId">;
export type DrawableTemplateMember<S extends DrawableSourceMember,O extends DrawableTemplateOwner=SourceOwner> = {
  templateElementId: ElementId;
  source:S;
  owner: O;
};
export type DrawableTemplateSelection<S extends DrawableSourceMember,O extends DrawableTemplateOwner=SourceOwner> =
  | { status:"ready"; members:readonly DrawableTemplateMember<S,O>[]; templateRanks:ReadonlyMap<ElementId,number> }
  | { status:"invalid"; reason:"unavailable"|"wrongContext"|"unresolvedPublicMember"|"missingTemplate"|"missingOccurrenceOrder" };
export type GeometrySetTemplateMember = DrawableTemplateMember<GeometrySetSourceMember>;
export type GeometrySetTemplateSelection = DrawableTemplateSelection<GeometrySetSourceMember>;
export type NamespaceTemplateSelection = DrawableTemplateSelection<NamespaceDrawableSourceMember>;
export type InstanceTemplateSelection = DrawableTemplateSelection<InstanceDrawableSourceMember>;
type DrawableSelectionContext={documentId?:DocumentId;instancePath:readonly string[]};
type SelectionSourceDocument = {
  rootId?:DocumentId; documentId?:DocumentId; foreign:boolean;
  namespace:SourceLexicalNamespaceIndex|undefined;
  analysis:ModuleSemanticAnalysis|undefined;
  statements:readonly DslStatement[];
  statementIds:ReadonlyMap<number,string>|undefined;
};
type SelectionFailure=Extract<GeometrySetTemplateSelection,{status:"invalid"}>;
const selectionSourceDocumentFor=(compiled:GeometrySetSelectionDocument, documentId?:DocumentId):
  SelectionSourceDocument|SelectionFailure=>{
  if(!compiled.document||!compiled.statementMap)return{status:"invalid",reason:"unavailable"};
  const runtime=compiled.moduleRuntimeContext;
  const rootId=runtime?.rootDocumentId??compiled.moduleMaterialization?.rootDocumentId;
  documentId??=rootId;
  if(runtime&&!runtime.valid)return{status:"invalid",reason:"unavailable"};
  const foreign=documentId!==rootId;
  const sourceDoc=foreign?runtime?.documentFor(documentId):undefined;
  if(foreign&&!sourceDoc)return{status:"invalid",reason:"wrongContext"};
  return {rootId,documentId,foreign,
    namespace:foreign?sourceDoc?.sourceLexicalNamespace:compiled.sourceLexicalNamespace,
    analysis:foreign?sourceDoc?.moduleSemanticAnalysis:compiled.moduleSemanticAnalysis,
    statements:foreign?sourceDoc!.statements:compiled.statements,
    statementIds:foreign?sourceDoc?.statementIdByStatementIndex:compiled.statementMap.statementIdByStatementIndex};
};

const samePath = (left:readonly string[],right:readonly string[]) =>
  left.length===right.length&&left.every((part,index)=>part===right[index]);
const pathFor = (owner:SourceOwner) => owner.origin?.runtimeInstancePath??owner.origin?.instancePath??[];

const originPath=(owner:SourceOwner)=>(owner.kind==="moduleInstance"?pathFor(owner).slice(0,-1):pathFor(owner));
const ownerKey=(document:DocumentId|undefined,statementId:string,statementIndex:number,path:readonly string[]) =>
  JSON.stringify([document??null,statementId,statementIndex,path]);

/** Prepared once for an explicit declaration membership request, including
 * all materialized contexts of a Module-body declaration. */
const drawableTemplateInventoryFor=(compiled:GeometrySetSelectionDocument)=>{
  if(!compiled.document||!compiled.statementMap)return null;
  const rootId=compiled.moduleRuntimeContext?.rootDocumentId??compiled.moduleMaterialization?.rootDocumentId;
  const elements=compiled.document.elements;
  const owners=sourceOwnerByRuntimeElementId({...compiled,statementMap:compiled.statementMap});
  const bySource=new Map<string,SourceOwner[]>();
  const instanceOwnersByPath=new Map<string,SourceOwner[]>();
  for(const owner of owners.values()){
    const key=ownerKey(owner.sourceDocumentId??rootId,owner.sourceStatementId,owner.sourceStatementIndex,originPath(owner));
    const matches=bySource.get(key);
    if(matches)matches.push(owner);else bySource.set(key,[owner]);
    if(owner.kind==="moduleInstance"){
      const key=JSON.stringify(pathFor(owner));
      const matches=instanceOwnersByPath.get(key);
      if(matches)matches.push(owner);else instanceOwnersByPath.set(key,[owner]);
    }
  }
  const executionById=new Map(compiled.moduleMaterialization?.executionStatements.map(row=>[row.runtimeElementId,row.statement] as const));
  const ordered=compiled.moduleMaterialization?.executionStatements.map(row=>row.runtimeElementId)??
    [...elements].sort((a,b)=>(owners.get(a.id)?.sourceStatementIndex??Number.MAX_SAFE_INTEGER)-
      (owners.get(b.id)?.sourceStatementIndex??Number.MAX_SAFE_INTEGER)).map(element=>element.id);
  return {owners,bySource,instanceOwnersByPath,executionById,
    childIds:runtimeChildIds(elements),rank:new Map(ordered.map((id,index)=>[id,index])),
    descendants:new Map<ElementId,readonly ElementId[]>()};
};
type DrawableTemplateInventory=NonNullable<ReturnType<typeof drawableTemplateInventoryFor>>;

/** Expand either canonical source plan through the same qualified runtime
 * template inventory. A Module atom is an aggregate of existing descendants,
 * not a new container. This stage is independent of Layer/evaluation. */
const selectDrawableTemplates = <S extends DrawableSourceMember>(
  compiled:GeometrySetSelectionDocument, context:DrawableSelectionContext,
  sourcePlanFor:(source:SelectionSourceDocument)=>{statementIndex:number;members:readonly S[]}|null,
  preparedInventory?:DrawableTemplateInventory
):DrawableTemplateSelection<S> => {
  const source=selectionSourceDocumentFor(compiled,context.documentId);
  if("status" in source)return source;
  const {rootId,documentId,foreign,namespace,analysis}=source;
  const runtime=compiled.moduleRuntimeContext;
  const plan=sourcePlanFor(source);
  if(!namespace||!plan)return{status:"invalid",reason:"unavailable"};
  const scope=namespace.scopeIndex.scopeOfStatement.get(plan.statementIndex);
  if(!scope)return{status:"invalid",reason:"wrongContext"};
  const moduleScope=scopeChain(namespace.scopeIndex,scope)
    .map(id=>namespace.scopeIndex.scopes.get(id)).find(item=>item?.kind==="module");
  const inventory=preparedInventory??drawableTemplateInventoryFor(compiled);
  if(!inventory)return{status:"invalid",reason:"unavailable"};
  const {owners,bySource,instanceOwnersByPath,executionById,childIds,rank}=inventory;
  if(moduleScope){
    const definition=analysis?.definitions.find(item=>item.statementIndex===moduleScope.openingStatementIndex);
    if(!definition||!(instanceOwnersByPath.get(JSON.stringify(context.instancePath))??[]).some(owner=>owner.kind==="moduleInstance"&&
      owner.origin?.moduleDefinitionStatementId===definition.statementId&&
      (!documentId||owner.origin.moduleDefinitionDocumentId===documentId)&&samePath(pathFor(owner),context.instancePath)))
      return{status:"invalid",reason:"wrongContext"};
  } else if(foreign||context.instancePath.length) return{status:"invalid",reason:"wrongContext"};
  const matches=(atom:GeometrySetSourceAtom)=>bySource.get(ownerKey(documentId,atom.statementId,atom.statementIndex,context.instancePath))??[];
  const drawable=(owner:SourceOwner)=>{
    const statement=executionById.get(owner.runtimeElementId)??compiled.statements[owner.sourceStatementIndex];
    return statement?.kind==="element"&&isGeometryDeclarationCategory(statement.category);
  };
  const descendantIds=(id:ElementId)=>{
    const known=inventory.descendants.get(id);
    if(known)return known;
    const visited=new Set<ElementId>([id]);
    const stack=[id];
    while(stack.length)for(const child of childIds.get(stack.pop()!)??[]){
      if(visited.has(child))continue;
      visited.add(child);stack.push(child);
    }
    visited.delete(id);
    const ordered=[...visited].sort((a,b)=>(rank.get(a)??Number.MAX_SAFE_INTEGER)-(rank.get(b)??Number.MAX_SAFE_INTEGER));
    inventory.descendants.set(id,ordered);
    return ordered;
  };
  const members:DrawableTemplateMember<S>[]=[];
  const seen=new Set<ElementId>();
  const append=(owner:SourceOwner, source:S)=>{
    if(seen.has(owner.runtimeElementId))return;
    seen.add(owner.runtimeElementId);
    members.push({templateElementId:owner.runtimeElementId,source,owner});
  };
  for(const member of plan.members){
    const atom=member.atom;
    const targets=matches(atom);
    if(targets.length!==1)return{status:"invalid",reason:"missingTemplate"};
    const target=targets[0]!;
    if(atom.kind==="drawable"){
      if(!drawable(target))return{status:"invalid",reason:"missingTemplate"};
      append(target,member);
    } else {
      if(target.kind!=="moduleInstance")return{status:"invalid",reason:"missingTemplate"};
      if(atom.kind==="moduleInstance"){
        // Materialization rank is source execution order within the call,
        // independent of when the evaluator publishes any computed geometry.
        for(const id of descendantIds(target.runtimeElementId)){
          const owner=owners.get(id);
          if(!owner)return{status:"invalid",reason:"missingTemplate"};
          if(drawable(owner))append(owner,member);
        }
      } else {
        const exported=geometrySetPublicDrawableExport(atom,analysis,runtime);
        if(!exported)return{status:"invalid",reason:"unresolvedPublicMember"};
        const identity=exported.exportedIdentity;
        const selected=(bySource.get(ownerKey(identity?.documentId??rootId,exported.exportedStatementId,
          exported.exportedStatementIndex,pathFor(target)))??[]).filter(owner=>owner.kind==="moduleBody"&&drawable(owner));
        if(selected.length!==1)return{status:"invalid",reason:"missingTemplate"};
        append(selected[0]!,member);
      }
    }
  }
  return{status:"ready",members,templateRanks:rank};
};

/** The existing Group contract and order/provenance remain unchanged. */
export const selectGeometrySetTemplates=(
  compiled:GeometrySetSelectionDocument,context:GeometrySetContext
):GeometrySetTemplateSelection=>selectDrawableTemplates<GeometrySetSourceMember>(compiled,context,source=>{
  const plan=source.namespace?.geometrySetPlans?.get(context.groupStatementId);
  return plan&&plan.status!=="invalid"?{statementIndex:plan.groupStatementIndex,members:plan.members}:null;
});

const exactSourceDeclaration=(source:SelectionSourceDocument,kind:SourceLexicalDeclaration["kind"],statementId:string,
  statementIndex?:number):SourceLexicalDeclaration|null=>{
  const statement=statementIndex===undefined?undefined:source.statements[statementIndex];
  const scope=statementIndex===undefined?undefined:source.namespace?.scopeIndex.scopeOfStatement.get(statementIndex);
  const candidates=scope&&statement?.name
    ?source.namespace?.declarationsByScopeAndName.get(scope)?.get(statement.name)
    :source.namespace?.allDeclarations;
  const rows=candidates?.filter(d=>d.statementId===statementId&&d.kind===kind&&
    (statementIndex===undefined||d.statementIndex===statementIndex))??[];
  if(rows.length!==1)return null;
  const declaration=rows[0]!;
  const ownedStatement=source.statements[declaration.statementIndex];
  return source.statementIds?.get(declaration.statementIndex)===declaration.statementId&&
    ownedStatement===declaration.statement&&ownedStatement.kind===kind&&ownedStatement.name===declaration.name&&
    declaration.nameSpan&&ownedStatement.nameSpan&&declaration.nameSpan.start===ownedStatement.nameSpan.start&&
    declaration.nameSpan.end===ownedStatement.nameSpan.end?declaration:null;
};

const namespaceMembershipSourcePlan=(source:SelectionSourceDocument,declaration:SourceLexicalDeclaration)=>{
  if(!source.namespace||!source.statementIds)return null;
  const atoms=namespaceDrawableSourceAtoms(source.statements,source.statementIds,source.namespace,declaration);
  return atoms?{statementIndex:declaration.statementIndex,members:atoms.map(atom=>({
    kind:"namespace" as const,namespaceStatementId:declaration.statementId,atom}))}:null;
};
const instanceMembershipSourcePlan=(declaration:SourceLexicalDeclaration)=>
  declaration.statement.kind==="moduleInstance"&&!declaration.statement.calculationOnly?{
    statementIndex:declaration.statementIndex,members:[{
      kind:"instance" as const,instanceStatementId:declaration.statementId,
      atom:{kind:"moduleInstance" as const,statementId:declaration.statementId,statementIndex:declaration.statementIndex}
    }]
  }:null;

/** Direct Namespace membership uses its own lexical identity, never a fake
 * Group declaration/selector. Its one order block is the wildcard's real
 * recursive source order, shared with authored Group namespace selectors. */
export const selectNamespaceTemplates=(
  compiled:GeometrySetSelectionDocument,context:DrawableSelectionContext&{namespaceStatementId:string}
):NamespaceTemplateSelection=>selectDrawableTemplates<NamespaceDrawableSourceMember>(compiled,context,source=>{
  const declaration=exactSourceDeclaration(source,"namespace",context.namespaceStatementId);
  return declaration?namespaceMembershipSourcePlan(source,declaration):null;
});

export const selectInstanceDeclarationTemplates=(
  compiled:GeometrySetSelectionDocument,context:DrawableSelectionContext&{instanceStatementId:string}
):InstanceTemplateSelection=>selectDrawableTemplates<InstanceDrawableSourceMember>(compiled,context,source=>{
  const declaration=exactSourceDeclaration(source,"moduleInstance",context.instanceStatementId);
  return declaration?instanceMembershipSourcePlan(declaration):null;
});

export type ContainerMembershipDeclaration = {
  kind:"geometrySet"|"namespace"|"moduleInstance"|"extract"|"transformCopy";
  documentId?:DocumentId;
  statementId:string;
  statementIndex:number;
};
export type ContainerTemplateMembershipContext<O extends DrawableTemplateOwner=SourceOwner> = {
  /** Containing authored Module template path, not an evaluated occurrence. */
  instancePath:readonly string[];
  /** Actual compiler Module instance template; absent for a root logical set.
   * The evaluator occurrence projection may split it into concrete calls. */
  frameOwnerTemplateId?:ElementId;
  selection:Extract<DrawableTemplateSelection<DrawableSourceMember,O>,{status:"ready"}>;
};
export type ContainerTemplateMembershipSelection<O extends DrawableTemplateOwner=SourceOwner> =
  | {status:"ready";declaration:ContainerMembershipDeclaration;contexts:readonly ContainerTemplateMembershipContext<O>[]}
  | SelectionFailure;

type ContainingInvocation={instancePath:readonly string[];frameOwnerTemplateId?:ElementId};
const containingInvocationsForDeclaration=(
  compiled:GeometrySetSelectionDocument,source:SelectionSourceDocument,
  declaration:SourceLexicalDeclaration,inventory:DrawableTemplateInventory,
  definitionPaths?:ReturnType<typeof createExactModuleDefinitionRuntimePathsLookup>
):readonly ContainingInvocation[]|null=>{
  const namespace=source.namespace;
  if(!namespace)return null;
  const scope=namespace.scopeIndex.scopeOfStatement.get(declaration.statementIndex);
  if(!scope)return null;
  const moduleScope=scopeChain(namespace.scopeIndex,scope).map(id=>namespace.scopeIndex.scopes.get(id))
    .find(item=>item?.kind==="module");
  if(!moduleScope)return source.foreign?null:[{instancePath:[]}];
  const definitions=source.analysis?.definitions.filter(d=>d.statementIndex===moduleScope.openingStatementIndex)??[];
  const definition=definitions.length===1?definitions[0]:undefined;
  if(!definition||source.statementIds?.get(definition.statementIndex)!==definition.statementId)return null;
  const matchesDefinition=(owner:SourceOwner)=>owner.kind==="moduleInstance"&&
    owner.origin?.moduleDefinitionStatementId===definition.statementId&&
    (source.documentId===undefined||owner.origin.moduleDefinitionDocumentId===source.documentId);
  const invocations:ContainingInvocation[]=[];
  const seen=new Set<string>();
  const append=(path:readonly string[],expectedId?:ElementId)=>{
    const key=JSON.stringify(path);
    const owners=(inventory.instanceOwnersByPath.get(key)??[]).filter(matchesDefinition);
    if(owners.length!==1||seen.has(key)||expectedId!==undefined&&owners[0]!.runtimeElementId!==expectedId)return false;
    seen.add(key);
    invocations.push({instancePath:path,frameOwnerTemplateId:owners[0]!.runtimeElementId});
    return true;
  };
  const runtime=compiled.moduleRuntimeContext;
  if(runtime){
    if(!definition.identity||definition.identity.documentId!==source.documentId||!compiled.statementMap)return null;
    const paths=definitionPaths?definitionPaths(definition.identity):
      exactModuleDefinitionRuntimePaths({...compiled,statementMap:compiled.statementMap},definition.identity);
    if(!paths)return null;
    for(const path of paths)if(!append(path.runtime))return null;
  }else{
    // The local compiler's execution roster owns materialization order. An
    // origin that has no matching owner, or a duplicated path, fails closed.
    const materialization=compiled.moduleMaterialization;
    const expected=[...inventory.owners.values()].filter(matchesDefinition);
    const matchesOrigin=(origin:ModuleOrigin)=>origin.kind==="moduleInstance"&&
      origin.moduleDefinitionStatementId===definition.statementId&&
      (source.documentId===undefined||origin.moduleDefinitionDocumentId===source.documentId);
    const roster=materialization?exactMaterializedExecutionRoster(materialization,matchesOrigin):[];
    if(!roster)return null;
    for(const row of roster){
      const origin=row.origin,owner=inventory.owners.get(row.runtimeElementId);
      if(row.type!=="moduleInstance"||!origin||!owner||owner.origin!==origin||
        row.sourceStatementId!==owner.sourceStatementId||row.sourceStatementIndex!==owner.sourceStatementIndex||
        !samePath(row.instancePath,origin.instancePath)||!samePath(row.runtimeInstancePath??row.instancePath,pathFor(owner))||
        !append(pathFor(owner),row.runtimeElementId))return null;
    }
    if(invocations.length!==expected.length)return null;
  }
  return invocations;
};

/** New Canvas membership additionally proves each runtime owner against the
 * current authored execution roster. The existing output selection API is
 * still the same ordered projection; source qualification is not inferred
 * from a matching element name or a partial materialization. */
const exactMembershipOwnerFor=(compiled:GeometrySetSelectionDocument,inventory:DrawableTemplateInventory)=>{
  if(!compiled.document||!compiled.statementMap)return null;
  const statementMap=compiled.statementMap,materialization=compiled.moduleMaterialization;
  const elementsById=new Map(compiled.document.elements.map(element=>[element.id,element]));
  if(elementsById.size!==compiled.document.elements.length)return null;
  const ownerFor=(id:ElementId)=>inventory.owners.get(id);
  if(compiled.moduleRuntimeContext){
    const lookup=createExactAuthoredRuntimeSourceOccurrenceLookup({...compiled,statementMap});
    return (id:ElementId)=>{
      const owner=ownerFor(id),exact=lookup(id)?.owner;
      return !!owner&&!!exact&&elementsById.has(id)&&owner.sourceStatementId===exact.sourceStatementId&&
        owner.sourceStatementIndex===exact.sourceStatementIndex&&owner.origin===exact.origin;
    };
  }
  const rowsById=new Map<ElementId,MaterializedExecutionStatement|null>();
  if(materialization){
    if(!exactMaterializedExecutionRoster(materialization,()=>true))return null;
    for(const row of materialization.executionStatements)
      rowsById.set(row.runtimeElementId,rowsById.has(row.runtimeElementId)?null:row);
  }
  return (id:ElementId)=>{
    const owner=ownerFor(id),element=elementsById.get(id);
    if(!owner||!element)return false;
    if(!materialization)return owner.kind==="ordinary"&&
      statementMap.elementIdByStatementIndex.get(owner.sourceStatementIndex)===id&&
      statementMap.statementIdByStatementIndex?.get(owner.sourceStatementIndex)===owner.sourceStatementId;
    const row=rowsById.get(id);
    return !!row&&row.type===element.type&&row.sourceStatementId===owner.sourceStatementId&&
      row.sourceStatementIndex===owner.sourceStatementIndex&&row.origin===owner.origin&&
      (!owner.origin||samePath(row.instancePath,owner.origin.instancePath)&&samePath(row.runtimeInstancePath??row.instancePath,pathFor(owner)));
  };
};

/** Prove a container's authored declaration, then obtain exact ordered
 * membership for each containing materialization context. No runtime Group is
 * created. Saved-source contexts use the existing qualified graph census. */
export const createContainerDeclarationTemplatesLookup=(compiled:GeometrySetSelectionDocument)=>{
  const inventory=drawableTemplateInventoryFor(compiled);
  const operationCensuses=new Map<readonly DslStatement[],ReturnType<typeof createGeneratedMemberCensusLookup>>();
  const exactOwner=inventory&&exactMembershipOwnerFor(compiled,inventory);
  const definitionPaths=compiled.moduleRuntimeContext&&compiled.statementMap
    ?createExactModuleDefinitionRuntimePathsLookup({...compiled,statementMap:compiled.statementMap}):undefined;
  return (target:ContainerMembershipDeclaration):ContainerTemplateMembershipSelection=>{
  const source=selectionSourceDocumentFor(compiled,target.documentId);
  if("status" in source)return source;
  const declaration=exactSourceDeclaration(source,target.kind==="transformCopy"?"extract":target.kind,target.statementId,target.statementIndex);
  if(!declaration||!source.namespace||!source.statementIds)return{status:"invalid",reason:"unavailable"};
  if(!inventory)return{status:"invalid",reason:"unavailable"};
  if(!exactOwner)return{status:"invalid",reason:"missingTemplate"};
  const invocations=containingInvocationsForDeclaration(compiled,source,declaration,inventory,definitionPaths);
  if(!invocations)return{status:"invalid",reason:"wrongContext"};
  let members:readonly DrawableSourceMember[];
  switch(target.kind){
    case "geometrySet": {
      const plan=source.namespace.geometrySetPlans?.get(target.statementId);
      if(!plan||plan.status==="invalid"||plan.groupStatementIndex!==target.statementIndex)return{status:"invalid",reason:"unavailable"};
      members=plan.members;
      break;
    }
    case "namespace": {
      const plan=namespaceMembershipSourcePlan(source,declaration);
      if(!plan)return{status:"invalid",reason:"unavailable"};
      members=plan.members;
      break;
    }
    case "moduleInstance": {
      const plan=instanceMembershipSourcePlan(declaration);
      if(!plan)return{status:"invalid",reason:"unavailable"};
      members=plan.members;
      break;
    }
    case "extract": case "transformCopy": {
      // The parser's generated-part census already proves exact ordinal,
      // source owner and distinct member identities. No operation head is
      // ever materialized as a fake drawable or inferred by part spelling.
      if(declaration.statement.kind!=="extract"||declaration.statement.declaration!==target.kind)return{status:"invalid",reason:"unavailable"};
      let lookup=operationCensuses.get(source.statements);
      if(!lookup){lookup=createGeneratedMemberCensusLookup(source.statements,source.statementIds);operationCensuses.set(source.statements,lookup);}
      const census=lookup(declaration.statementIndex);
      if(!census||census.id!==declaration.statementId)return{status:"invalid",reason:"unavailable"};
      members=declaration.statement.parts.map((_,ordinal)=>{
        const member=census.members.get(ordinal)!;
        return {kind:"operation" as const,operationStatementId:declaration.statementId,
          atom:{kind:"drawable" as const,statementId:member.id,statementIndex:member.index}};
      });
      break;
    }
  }
  const contexts:ContainerTemplateMembershipContext[]=[];
  for(const invocation of invocations){
    const selection=selectDrawableTemplates<DrawableSourceMember>(compiled,{
      documentId:source.documentId,instancePath:invocation.instancePath
    },()=>({statementIndex:declaration.statementIndex,members}),inventory);
    if(selection.status!=="ready")return selection;
    let frameOwnerTemplateId=invocation.frameOwnerTemplateId;
    if(target.kind==="moduleInstance"){
      const owners=inventory.bySource.get(ownerKey(source.documentId,target.statementId,target.statementIndex,invocation.instancePath))??[];
      if(owners.length!==1||owners[0]!.kind!=="moduleInstance")return{status:"invalid",reason:"missingTemplate"};
      frameOwnerTemplateId=owners[0]!.runtimeElementId;
    }
    if(frameOwnerTemplateId!==undefined&&!exactOwner(frameOwnerTemplateId)||
      selection.members.some(member=>!exactOwner(member.templateElementId)))return{status:"invalid",reason:"missingTemplate"};
    contexts.push({...invocation,frameOwnerTemplateId,selection});
  }
  return {status:"ready",declaration:{...target,documentId:source.documentId},contexts};
  };
};

export const selectContainerDeclarationTemplates=(
  compiled:GeometrySetSelectionDocument,target:ContainerMembershipDeclaration
):ContainerTemplateMembershipSelection=>createContainerDeclarationTemplatesLookup(compiled)(target);

/** A narrow view of the evaluator's exact occurrence rows, not a new model.
 * Consumers supply their current evaluation, and keep fresh/stale guards. */
export type GeometrySetGeneratedOccurrence = {
  templateElementId:ElementId;
  generatedElementId:ElementId;
  occurrencePath:readonly {templateForGroupId:ElementId;iterationIndex:number}[];
};
export type GeometrySetEvaluationInventory = {
  computedGeometry:ReadonlyMap<ElementId,unknown>;
  mirrorCopyPreviews?:ReadonlyMap<ElementId,unknown>;
  forGroupGeneratedRows?:readonly GeometrySetGeneratedOccurrence[];
};
export type DrawableSelectionOccurrence<S extends DrawableSourceMember,O extends DrawableTemplateOwner=SourceOwner> = DrawableTemplateMember<S,O> & {
  elementId:ElementId;
  /** The exact evaluator-owned ancestry for a repeated drawable. */
  generatedOccurrence?:GeometrySetGeneratedOccurrence;
};
export type GeometrySetOccurrence=DrawableSelectionOccurrence<GeometrySetSourceMember>;

/** One evaluation-owned inventory for all template contexts. Ordinals are
 * assigned before filtering by geometry or selection. Keep the exact row
 * objects, and distinguish duplicated generated identities for consumers that
 * must prove concrete ownership. */
export type DrawableOccurrenceInventory<R extends GeometrySetGeneratedOccurrence=GeometrySetGeneratedOccurrence> = {
  readonly evaluation:GeometrySetEvaluationInventory;
  readonly rowsByTemplate:ReadonlyMap<ElementId,readonly {row:R;ordinal:number}[]>;
  readonly rowsByGeneratedId:ReadonlyMap<ElementId,R|null>;
  readonly malformedRows:boolean;
};
export const prepareDrawableOccurrenceInventory=<R extends GeometrySetGeneratedOccurrence>(
  evaluation:GeometrySetEvaluationInventory & {forGroupGeneratedRows?:readonly R[]}
):DrawableOccurrenceInventory<R>=>{
  const rowsByTemplate=new Map<ElementId,{row:R;ordinal:number}[]>();
  const rowsByGeneratedId=new Map<ElementId,R|null>();
  let malformedRows=false;
  for(const row of evaluation.forGroupGeneratedRows??[]){
    if(!row||typeof row.generatedElementId!=="string"||typeof row.templateElementId!=="string"){
      malformedRows=true;continue;
    }
    if(!row.generatedElementId||!row.templateElementId)malformedRows=true;
    const rows=rowsByTemplate.get(row.templateElementId)??[];
    const ordinal=rows.length;
    rows.push({row,ordinal});
    if(ordinal===0)rowsByTemplate.set(row.templateElementId,rows);
    rowsByGeneratedId.set(row.generatedElementId,rowsByGeneratedId.has(row.generatedElementId)?null:row);
  }
  return{evaluation,rowsByTemplate,rowsByGeneratedId,malformedRows};
};
const selectDrawableOccurrences = <S extends DrawableSourceMember,O extends DrawableTemplateOwner>(
  selection:DrawableTemplateSelection<S,O>, prepared:DrawableOccurrenceInventory,
  orderBlockFor:(source:S)=>string
): {status:"ready"; members:readonly DrawableSelectionOccurrence<S,O>[]} | SelectionFailure => {
  if(selection.status==="invalid")return selection;
  const {evaluation:inventory,rowsByTemplate}=prepared;
  const members:DrawableSelectionOccurrence<S,O>[]=[];
  const seen=new Set<ElementId>();
  type RankedOccurrence={occurrence:DrawableSelectionOccurrence<S,O>; order:readonly number[]};
  let block:RankedOccurrence[]=[];
  let blockKey:string|undefined;
  const orderFor=(member:DrawableTemplateMember<S,O>,generated?:GeometrySetGeneratedOccurrence):readonly number[]|null=>{
    const rank=selection.templateRanks.get(member.templateElementId);
    if(rank===undefined)return null;
    const order:number[]=[];
    for(const step of generated?.occurrencePath??[]){
      const loopRank=selection.templateRanks.get(step.templateForGroupId);
      if(loopRank===undefined||!Number.isInteger(step.iterationIndex))return null;
      order.push(loopRank,step.iterationIndex);
    }
    order.push(rank);
    return order;
  };
  const compare=(left:RankedOccurrence,right:RankedOccurrence)=>{
    for(let i=0;i<Math.min(left.order.length,right.order.length);i++){
      const difference=left.order[i]!-right.order[i]!;
      if(difference)return difference;
    }
    return left.order.length-right.order.length;
  };
  const flush=()=>{
    // Within one wildcard or aggregate selector, interleave siblings in
    // canonical source/iteration order. Never reorder separate authored
    // selectors (including separate selectors inherited via composition).
    for(const {occurrence} of block.sort(compare)){
      if(seen.has(occurrence.elementId))continue;
      seen.add(occurrence.elementId);
      members.push(occurrence);
    }
    block=[];
  };
  const append=(member:DrawableTemplateMember<S,O>,elementId:ElementId,generatedOccurrence?:GeometrySetGeneratedOccurrence)=>{
    if(seen.has(elementId)||(!inventory.computedGeometry.has(elementId)&&!inventory.mirrorCopyPreviews?.has(elementId)))return true;
    const order=orderFor(member,generatedOccurrence);
    if(!order)return false;
    block.push({order,occurrence:{...member,elementId,...(generatedOccurrence?{generatedOccurrence}:{})}});
    return true;
  };
  for(const member of selection.members){
    const key=orderBlockFor(member.source);
    if(key!==blockKey){flush();blockKey=key;}
    if(!append(member,member.templateElementId))return{status:"invalid",reason:"missingOccurrenceOrder"};
    for(const {row} of rowsByTemplate.get(member.templateElementId)??[])
      if(!append(member,row.generatedElementId,row))return{status:"invalid",reason:"missingOccurrenceOrder"};
  }
  flush();
  return{status:"ready",members};
};


export const selectGeometrySetOccurrences=(
  selection:GeometrySetTemplateSelection,inventory:GeometrySetEvaluationInventory
)=>selection.status==="invalid"?selection:selectDrawableOccurrences(selection,prepareDrawableOccurrenceInventory(inventory),source=>JSON.stringify(source.via));
export const selectNamespaceOccurrences=(
  selection:NamespaceTemplateSelection,inventory:GeometrySetEvaluationInventory
)=>selection.status==="invalid"?selection:selectDrawableOccurrences(selection,prepareDrawableOccurrenceInventory(inventory),source=>JSON.stringify(["namespace",source.namespaceStatementId]));
export const selectInstanceDeclarationOccurrences=(
  selection:InstanceTemplateSelection,inventory:GeometrySetEvaluationInventory
)=>selection.status==="invalid"?selection:selectDrawableOccurrences(selection,prepareDrawableOccurrenceInventory(inventory),source=>JSON.stringify(["instance",source.instanceStatementId]));

/** Canvas aggregate membership shares the same ordered occurrence expansion
 * as existing Group output; its additional runtime frame partition is a
 * presentation consumer, not another language resolver. */
export const selectContainerMembershipOccurrences=<O extends DrawableTemplateOwner>(
  selection:DrawableTemplateSelection<DrawableSourceMember,O>,inventory:DrawableOccurrenceInventory
)=>selectDrawableOccurrences(selection,inventory,source=>"via" in source?JSON.stringify(source.via):
  source.kind==="namespace"?JSON.stringify(["namespace",source.namespaceStatementId]):
  source.kind==="operation"?JSON.stringify(["operation",source.operationStatementId]):
    JSON.stringify(["instance",source.instanceStatementId]));
