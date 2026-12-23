import type { DocumentId } from "../document/multiDocumentPrimitives";
import { isGeometryDeclarationCategory } from "./dslConstructions";
import type { CompiledDslDocument,DslDocumentData } from "./dslDocument";
import type { DslDiagnostic, DslStatement } from "./dslTypes";
import type { GeometrySetSourceAtom, GeometrySetSourceMember } from "./geometrySetSelection";
import type { ModuleSemanticAnalysis, ResolvedModuleGeometryExport } from "./moduleSemanticTypes";
import type { ModuleRuntimeContext } from "./moduleRuntimeContext";
import { scopeChain } from "../scalars/lexicalScopeIndex";
import type { SourceLexicalNamespaceIndex } from "./sourceLexicalNamespaceIndex";
import { sourceOwnerByRuntimeElementId, type SourceOwner } from "./sourceOwnership";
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
export type GeometrySetTemplateMember = {
  templateElementId: ElementId;
  source: GeometrySetSourceMember;
  owner: SourceOwner;
};
export type GeometrySetTemplateSelection =
  | { status:"ready"; members:readonly GeometrySetTemplateMember[]; templateRanks:ReadonlyMap<ElementId,number> }
  | { status:"invalid"; reason:"unavailable"|"wrongContext"|"unresolvedPublicMember"|"missingTemplate"|"missingOccurrenceOrder" };

const samePath = (left:readonly string[],right:readonly string[]) =>
  left.length===right.length&&left.every((part,index)=>part===right[index]);
const pathFor = (owner:SourceOwner) => owner.origin?.runtimeInstancePath??owner.origin?.instancePath??[];

/** Expand the canonical source plan to exact runtime templates. A Module atom
 * is an aggregate of its existing descendants, not a new container. This
 * selection is intentionally independent of layer/visibility/evaluation. */
export const selectGeometrySetTemplates = (
  compiled:GeometrySetSelectionDocument, context:GeometrySetContext
):GeometrySetTemplateSelection => {
  // A recoverable error outside this selection does not invalidate its owner
  // identities. Consumers decide whether their selected dependencies carry
  // errors; the plan and exact template matches below must still be proven.
  if(!compiled.document || !compiled.statementMap)
    return {status:"invalid",reason:"unavailable"};
  const runtime=compiled.moduleRuntimeContext;
  const rootId=runtime?.rootDocumentId ?? compiled.moduleMaterialization?.rootDocumentId;
  const documentId=context.documentId??rootId;
  if(runtime&&!runtime.valid)return{status:"invalid",reason:"unavailable"};
  const foreign=documentId!==rootId;
  const sourceDoc=foreign?runtime?.documentFor(documentId):undefined;
  if(foreign&&!sourceDoc)return{status:"invalid",reason:"wrongContext"};
  const namespace=sourceDoc?.sourceLexicalNamespace??compiled.sourceLexicalNamespace;
  const analysis=sourceDoc?.moduleSemanticAnalysis??compiled.moduleSemanticAnalysis;
  const plan=namespace?.geometrySetPlans?.get(context.groupStatementId);
  if(!namespace||!plan||plan.status==="invalid")return{status:"invalid",reason:"unavailable"};
  const scope=namespace.scopeIndex.scopeOfStatement.get(plan.groupStatementIndex);
  if(!scope)return{status:"invalid",reason:"wrongContext"};
  const moduleScope=scopeChain(namespace.scopeIndex,scope)
    .map(id=>namespace.scopeIndex.scopes.get(id)).find(item=>item?.kind==="module");
  const elements=compiled.document.elements;
  const owners=sourceOwnerByRuntimeElementId({...compiled,statementMap:compiled.statementMap});
  const originPath=(owner:SourceOwner)=>(owner.kind==="moduleInstance"?pathFor(owner).slice(0,-1):pathFor(owner));
  const ownerKey=(document:DocumentId|undefined,statementId:string,statementIndex:number,path:readonly string[]) =>
    JSON.stringify([document??null,statementId,statementIndex,path]);
  const bySource=new Map<string,SourceOwner[]>();
  for(const owner of owners.values()){
    const key=ownerKey(owner.sourceDocumentId??rootId,owner.sourceStatementId,owner.sourceStatementIndex,originPath(owner));
    const matches=bySource.get(key);
    if(matches)matches.push(owner);else bySource.set(key,[owner]);
  }
  if(moduleScope){
    const definition=analysis?.definitions.find(item=>item.statementIndex===moduleScope.openingStatementIndex);
    if(!definition||![...owners.values()].some(owner=>owner.kind==="moduleInstance"&&
      owner.origin?.moduleDefinitionStatementId===definition.statementId&&
      (!documentId||owner.origin.moduleDefinitionDocumentId===documentId)&&samePath(pathFor(owner),context.instancePath)))
      return{status:"invalid",reason:"wrongContext"};
  } else if(foreign||context.instancePath.length) return{status:"invalid",reason:"wrongContext"};
  const matches=(atom:GeometrySetSourceAtom)=>bySource.get(ownerKey(documentId,atom.statementId,atom.statementIndex,context.instancePath))??[];
  const executionById=new Map(compiled.moduleMaterialization?.executionStatements.map(row=>[row.runtimeElementId,row.statement] as const));
  const drawable=(owner:SourceOwner)=>{
    const statement=executionById.get(owner.runtimeElementId)??compiled.statements[owner.sourceStatementIndex];
    return statement?.kind==="element"&&isGeometryDeclarationCategory(statement.category);
  };
  const ordered=compiled.moduleMaterialization?.executionStatements.map(row=>row.runtimeElementId)??
    [...elements].sort((a,b)=>(owners.get(a.id)?.sourceStatementIndex??Number.MAX_SAFE_INTEGER)-
      (owners.get(b.id)?.sourceStatementIndex??Number.MAX_SAFE_INTEGER)).map(element=>element.id);
  const childIds=runtimeChildIds(elements);
  const rank=new Map(ordered.map((id,index)=>[id,index]));
  const descendantIds=(id:ElementId)=>{
    const visited=new Set<ElementId>([id]);
    const stack=[id];
    while(stack.length)for(const child of childIds.get(stack.pop()!)??[]){
      if(visited.has(child))continue;
      visited.add(child);stack.push(child);
    }
    visited.delete(id);
    return [...visited].sort((a,b)=>(rank.get(a)??Number.MAX_SAFE_INTEGER)-(rank.get(b)??Number.MAX_SAFE_INTEGER));
  };
  const members:GeometrySetTemplateMember[]=[];
  const seen=new Set<ElementId>();
  const append=(owner:SourceOwner, source:GeometrySetSourceMember)=>{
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
export type GeometrySetOccurrence = GeometrySetTemplateMember & {
  elementId:ElementId;
  /** The exact evaluator-owned ancestry for a repeated drawable. */
  generatedOccurrence?:GeometrySetGeneratedOccurrence;
};
export const selectGeometrySetOccurrences = (
  selection:GeometrySetTemplateSelection, inventory:GeometrySetEvaluationInventory
): {status:"ready"; members:readonly GeometrySetOccurrence[]} | Extract<GeometrySetTemplateSelection,{status:"invalid"}> => {
  if(selection.status==="invalid")return selection;
  const rows=new Map<ElementId,GeometrySetGeneratedOccurrence[]>();
  for(const row of inventory.forGroupGeneratedRows??[]){
    const values=rows.get(row.templateElementId);
    if(values)values.push(row);else rows.set(row.templateElementId,[row]);
  }
  const members:GeometrySetOccurrence[]=[];
  const seen=new Set<ElementId>();
  type RankedOccurrence={occurrence:GeometrySetOccurrence; order:readonly number[]};
  let block:RankedOccurrence[]=[];
  let blockKey:string|undefined;
  const orderFor=(member:GeometrySetTemplateMember,generated?:GeometrySetGeneratedOccurrence):readonly number[]|null=>{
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
  const append=(member:GeometrySetTemplateMember,elementId:ElementId,generatedOccurrence?:GeometrySetGeneratedOccurrence)=>{
    if(seen.has(elementId)||(!inventory.computedGeometry.has(elementId)&&!inventory.mirrorCopyPreviews?.has(elementId)))return true;
    const order=orderFor(member,generatedOccurrence);
    if(!order)return false;
    block.push({order,occurrence:{...member,elementId,...(generatedOccurrence?{generatedOccurrence}:{})}});
    return true;
  };
  for(const member of selection.members){
    const key=JSON.stringify(member.source.via);
    if(key!==blockKey){flush();blockKey=key;}
    if(!append(member,member.templateElementId))return{status:"invalid",reason:"missingOccurrenceOrder"};
    for(const row of rows.get(member.templateElementId)??[])
      if(!append(member,row.generatedElementId,row))return{status:"invalid",reason:"missingOccurrenceOrder"};
  }
  flush();
  return{status:"ready",members};
};
