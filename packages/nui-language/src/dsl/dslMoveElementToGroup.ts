import { mayAffectSewingOperand } from "./sewingSourceEdit";
import { bindingIdForStableStatementId } from "../scalars/bindingCatalog";
import { createTypedDependencyActivationIdentity } from "../scalars/typedDependencyActivationIdentity";
import { propertyBindingOccurrenceKey } from "../scalars/propertyBindingCompiler";
import { effectiveDrawingModifierRuntimeById } from "../model/elementActivity";
import type { TypedDependencyEndpoint } from "../scalars/typedDependencyGraph";
import { prepareSourceLexicalGraphCandidate,prepareSourceSemanticGraphCandidate } from "../document/sourceSemanticRenameCandidate";
import { sourceOperationGraphRootForSnapshot } from "../document/sourceOperationAuthority";
import { reconcileStatements,isIdentityStatement } from "../document/statementReconciler";
import { applyLineSplices, type LineSplice } from "../document/textPatch";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import { authoredConstructionInputArgument, constructionInputMetadata,moduleNumericConstructionInputSlotIdFor } from "./dslConstructionInputMetadata";
import { preservesGeometrySetSelections } from "./geometrySetSelection";
import { compileDslDocument, sourceInterpretationFor, type CompiledDslDocument } from "./dslDocument";
import { queryDslAuthoredStatementAtCaret } from "./dslNavigationQuery";
import { authoredLogicalStatementEnvelopeAtIndex, createAuthoredPhysicalClaimsLookup, createAuthoredStatementIdentityLookup, sourceAndCompiledMatch, createAuthoredRuntimeSourceOccurrencesLookup, exactMaterializedExecutionRoster, sourceOwnerForRuntimeElementId, exactAuthoredRuntimeSourceOccurrenceFor } from "./sourceOwnership";
import { parseDslSnapshot } from "./dslParser";
import { formatDslReferencePath, parseDslSourceReferenceAt, readDslReferencePathSegments, type DslReferencePath } from "./dslReferenceTokens";
import { createDslSemanticOccurrenceIndex, dslSemanticIdentityKey, type DslSemanticOccurrence } from "./dslSemanticOccurrenceIndex";
import { buildSourceLexicalNamespaceIndex,sourceAbsoluteRootScope,sourceNamedScopePath,resolveSourceLexicalPath, resolveSourceLexicalPathSegments, sourceDeclarationsInNamespace, sourceDeclarationMatchesPhysicalOwner, staticSourceOwnerForStatement, type SourceLexicalDeclaration,type SourceLexicalNamespaceIndex } from "./sourceLexicalNamespaceIndex";
import { resolvedIndexedForGroupTemplatePath,indexedForGroupTemplateNamedScope } from "./moduleSemanticAnalysis";
import { DSL_INDENT } from "./dslTokens";
import type { DslPhysicalSegment, DslPhysicalSpan, SourceSnapshot } from "./logicalStatementSourceMap";
import { modulePointArgumentMoveSites, modulePointExportMoveSites, type ModulePointMove } from "./dslMoveModulePointSites";
import type { DslDiagnostic } from "./dslTypes";
import type { OutputLayerSelector } from "../model/cadDocumentTypes";
import { authoredFromPoint, authoredFromLineOrPath, authoredFromDrawable } from "./authoredFromMove";
import { proveStaticSiblingSegmentMovePreconditions, type StaticSegmentMoveRefusal } from "./moduleSegmentMoveProof";

type OrdinaryGroup = { id: string; name: string; statementIndex: number };
type PhysicalReplacement = { from: number; to: number; text: string };

type MoveLexicalView={namespace:SourceLexicalNamespaceIndex;statements:CompiledDslDocument["statements"];ids:ReadonlyMap<number,string>};
const lexicalOrdinaryOwner=(view:MoveLexicalView,index:number)=>{
  const {namespace,statements,ids}=view,proof=staticSourceOwnerForStatement(namespace,index);
  if(!proof||proof.boundary.kind==="example")return null;
  let enclosing=statements[index]?.enclosing;
  const parents=[...proof.scopes,...(proof.boundary.kind==="module"?[proof.boundary]:[])];
  for(const parent of parents){
    const opening=parent.openingStatementIndex;
    if(opening===null||enclosing?.statementIndex!==opening||enclosing.branch!=="then")return null;
    enclosing=statements[opening]?.enclosing;
  }
  if(enclosing!==null)return null;
  const named=(statementIndex:number|null):OrdinaryGroup|null=>{
    if(statementIndex===null)return null;
    const name=statements[statementIndex]?.name,id=ids.get(statementIndex);
    return id&&name?{id,name,statementIndex}:null;
  };
  const groups=proof.scopes.map(scope=>named(scope.openingStatementIndex)).reverse();
  if(groups.some(group=>!group))return null;
  const module=proof.boundary.kind==="module"?named(proof.boundary.openingStatementIndex):null;
  if(proof.boundary.kind==="module"&&!module)return null;
  return {groups:groups.filter((group):group is OrdinaryGroup=>!!group),module};
};

/** Only ordinary Groups, terminating in the actual file root or exact
 * enclosing Module definition; Example/control-flow never becomes a root. */
const ordinaryOwner = (compiled: CompiledDslDocument, index: number) => {
  if (compiled.namespaceTransition && compiled.sourceLexicalNamespace) {
    const ids=compiled.statementMap?.statementIdByStatementIndex;
    if(!ids)return null;
    const owner=lexicalOrdinaryOwner({namespace:compiled.sourceLexicalNamespace,statements:compiled.statements,ids},index);
    if(!owner)return null;
    if(owner.module){
      const module=owner.module,context=compiled.moduleRuntimeContext;
      const definition=compiled.moduleSemanticAnalysis?.definitionsByStatementId.get(module.id);
      if(!context?.valid||definition?.identity?.documentId!==context.rootDocumentId||
        definition.statementIndex!==module.statementIndex||definition.identity.localIdentity!==module.id)return null;
    }
    return owner;
  }
  const groups: OrdinaryGroup[] = [];
  let enclosing = compiled.statements[index]?.enclosing;
  if (enclosing === undefined) return null;
  while (enclosing) {
    const statementIndex = enclosing.statementIndex;
    const owner = compiled.statements[statementIndex];
    const id = compiled.statementMap?.statementIdByStatementIndex?.get(statementIndex) ??
      compiled.sourceLexicalNamespace?.allDeclarations.find(declaration => declaration.statementIndex === statementIndex && declaration.kind === "group")?.statementId;
    if (!owner?.name || !id || enclosing.branch !== "then") return null;
    if (owner.kind === "moduleDefinition" && !owner.enclosing) {
      const context = compiled.moduleRuntimeContext;
      const definition = compiled.moduleSemanticAnalysis?.definitionsByStatementId.get(id);
      if (!context?.valid || definition?.identity?.documentId !== context.rootDocumentId ||
          definition.statementIndex !== statementIndex || definition.identity.localIdentity !== id) return null;
      return { groups: groups.reverse(), module: { id, name: owner.name, statementIndex } };
    }
    if (owner.kind !== "group") return null;
    groups.push({ id, name: owner.name, statementIndex });
    enclosing = owner.enclosing;
  }
  return { groups: groups.reverse(), module: null };
};
const runtimeGroup = (compiled: CompiledDslDocument, groups: readonly OrdinaryGroup[]) =>
  [...groups].reverse().find(group => compiled.statements[group.statementIndex]?.kind === "group");
const ordinaryGroups = (compiled: CompiledDslDocument, index: number) => {
  const owner = ordinaryOwner(compiled, index);
  return owner?.module === null ? owner.groups : null;
};

const cleanSource = (source: SourceSnapshot, compiled: CompiledDslDocument) =>
  compiled.majorVersion === 1 && compiled.document !== null &&
  sourceAndCompiledMatch(source,compiled) &&
  !compiled.diagnostics.some(item => item.severity === "error") &&
  !compiled.bindingIssueDiagnostics?.some(item => item.severity === "error");

export type MoveElementSource = {
  statementId: string;
  elementId: string;
  statementIndex: number;
  groups: readonly OrdinaryGroup[];
  module?: OrdinaryGroup;
  runtimeElementIds?: readonly string[];
  subtreeStatementIndices?: readonly number[];
};

const authoredStaticGroup = (statement: CompiledDslDocument["statements"][number]) =>
  (statement.kind === "namespace" || statement.kind === "group") && !!statement.name;

const moveGraphStatementExtentMatches=(compiled:CompiledDslDocument,authored:Extract<ReturnType<typeof sourceOperationGraphRootForSnapshot>,{status:"ready"}>["rootDocument"],index:number):boolean=>{
    const map=compiled.statementMap;if(!map)return false;
    const child=compiled.statements[index],canonical=authored.statements[index],local=map.statements[index],author=authored.statementMap.statements[index];
    return !!child&&!!canonical&&!!local&&!!author&&child.kind===canonical.kind&&child.opensBlock===canonical.opensBlock&&
      child.enclosing?.statementIndex===canonical.enclosing?.statementIndex&&child.enclosing?.branch===canonical.enclosing?.branch&&
      child.documentRange.from===canonical.documentRange.from&&child.documentRange.to===canonical.documentRange.to&&
      child.documentRange.startLine===canonical.documentRange.startLine&&child.documentRange.endLine===canonical.documentRange.endLine&&
      child.line===canonical.line&&child.endLine===canonical.endLine&&
      child.physicalSpan?.segments.length===canonical.physicalSpan?.segments.length&&
      (child.physicalSpan?.segments.every((segment,i)=>segment.from===canonical.physicalSpan?.segments[i]?.from&&segment.to===canonical.physicalSpan?.segments[i]?.to)??true)&&
      local.line===author.line&&local.endLine===author.endLine&&local.openBraceLine===author.openBraceLine&&local.closeBraceLine===author.closeBraceLine&&
      local.range.startLine===author.range.startLine&&local.range.endLine===author.range.endLine&&local.enclosing?.statementIndex===author.enclosing?.statementIndex&&local.enclosing?.branch===author.enclosing?.branch&&
      map.statementIdByStatementIndex?.get(index)===authored.statementIdByStatementIndex.get(index);
};

/** Whole-statement moves must own the whole current logical declaration,
 * unlike member operations that legitimately own a subrange. */
const moveStatementIdentity=(source:SourceSnapshot,compiled:CompiledDslDocument,index:number,identityAt:ReturnType<typeof createAuthoredStatementIdentityLookup>,graphRoot?:Extract<ReturnType<typeof sourceOperationGraphRootForSnapshot>,{status:"ready"}>["rootDocument"])=>{
  const envelope=authoredLogicalStatementEnvelopeAtIndex(source,compiled,index);
  const identity=identityAt(index);
  if(!envelope||identity.status!=="ready"||
     compiled.statementMap?.statementIdByStatementIndex?.get(index)!==identity.statementId||
     compiled.statementMap?.statementIndexByStatementId?.get(identity.statementId)!==index||
     envelope.segments.length!==envelope.logical.segments.length||
     envelope.segments.some((segment,i)=>segment.from!==envelope.logical.segments[i]?.from||segment.to!==envelope.logical.segments[i]?.to))return null;
  const statement=envelope.statement, map=compiled.statementMap!;
  const info=map.statements[index];
  const close=statement.opensBlock?staticScopeCloseLine(compiled,index):undefined;
  if(!info||map.statementRangeById.get(identity.statementId)!==info||
     info.statementIndex!==index||info.kind!==statement.kind||info.sourceRevision!==source.sourceRevision||
     info.line!==statement.line||info.line!==statement.documentRange.startLine||
     info.endLine!==statement.endLine||info.endLine!==statement.documentRange.endLine||
     info.openBraceLine!==statement.openBraceLine||info.range.startLine!==info.line||
     info.enclosing?.statementIndex!==statement.enclosing?.statementIndex||info.enclosing?.branch!==statement.enclosing?.branch||
     (statement.opensBlock?close===undefined||info.range.endLine!==close:
      info.closeBraceLine!==undefined||info.range.endLine!==info.line))return null;
  if(graphRoot){
    const authored=graphRoot.statements[index];
    if(!moveGraphStatementExtentMatches(compiled,graphRoot,index)||graphRoot.statementIdByStatementIndex.get(index)!==identity.statementId||!authored||
      authored.physicalSpan?.segments.length!==envelope.segments.length||
      envelope.segments.some((segment,i)=>segment.from!==authored.physicalSpan?.segments[i]?.from||segment.to!==authored.physicalSpan?.segments[i]?.to))return null;
  }
  return identity.statementId;
};

/** Corroborate the compiler line-splice anchor with the lexical scope's
 * actual closing statement. A forged early close may not truncate the
 * subtree or make a destination appear adjacent. */
const staticScopeCloseLine=(compiled:CompiledDslDocument,index:number)=>{
  const close=compiled.statementMap?.statements[index]?.closeBraceLine;
  const statement=compiled.statements[index],id=compiled.statementMap?.statementIdByStatementIndex?.get(index);
  const kind=statement?.kind==="moduleDefinition"?"module":statement?.kind==="namespace"||statement?.kind==="group"?statement.kind:null;
  const scope=id&&kind?compiled.sourceLexicalNamespace?.scopeIndex.scopes.get(kind+":"+id):undefined;
  if(close===undefined||!scope||scope.kind!==kind||scope.openingStatementIndex!==index)return undefined;
  const closer=compiled.statements[scope.exitStatementIndex];
  if(closer?.kind!=="blockEnd"||closer.line!==close||closer.documentRange.startLine!==close||
     compiled.sourceLexicalNamespace?.scopeIndex.scopeOfStatement.get(scope.exitStatementIndex)!==scope.id||
     compiled.spans.sourceMap.lexicalLines[close-1]?.code.trim()!=="}")return undefined;
  return close;
};

const staticSubtreeIndices = (compiled: CompiledDslDocument, index: number) => {
  const close = staticScopeCloseLine(compiled,index);
  if (close === undefined) return null;
  const indices = [index];
  const line = compiled.statements[index]!.documentRange.startLine;
  for (const [childIndex, child] of compiled.statements.entries()) {
    if (childIndex === index || child.documentRange.startLine < line || child.documentRange.startLine > close ||
        child.kind === "blockEnd") continue;
    if (child.documentRange.startLine === line || child.documentRange.startLine === close || !ordinaryOwner(compiled, childIndex)?.groups.some(group => group.statementIndex === index) ||
        !(authoredStaticGroup(child) || child.kind === "element" && !!child.name && !child.exported &&
          !child.opensBlock && !child.extractPart && child.type !== null &&
          ["point", "line", "text"].includes(child.category) &&
          (!child.type.startsWith("materialized") || authoredFromPoint(child)))) return null;
    indices.push(childIndex);
  }
  return indices;
};

/** Use the existing canonical member/export binding, not the typed word or
 * the runtime shape produced by a generated part. */
const adjacentFromGeometryIsProved = (
  compiled: CompiledDslDocument, statementIndex: number, statementId: string, moduleId: string
) => {
  const statement = compiled.statements[statementIndex];
  const context = compiled.moduleRuntimeContext;
  const owner = compiled.moduleSemanticAnalysis?.definitionsByStatementId.get(moduleId);
  const refs = owner?.bodyStatements.find(body => body.statementId === statementId &&
    body.statementIndex === statementIndex)?.geometryReferences.filter(ref => !ref.runtimeOnly && ref.parameterKey === "source");
  const target = refs?.length === 1 ? refs[0]?.reference.target : undefined;
  if (statement?.kind !== "element" || !context?.valid || !owner ||
      owner.exports.some(slot => slot.exportedStatementId === statementId || slot.sourceSlot?.targetStatementId === statementId) ||
      target?.kind !== "deferredModuleExport" || target.pointKey !== undefined || target.stagePath?.length ||
      target.instanceIdentity?.documentId !== context.rootDocumentId ||
      target.instanceIdentity.localIdentity !== target.instanceStatementId || !target.exportedIdentity) return false;
  const receiver = context.instanceFor(target.instanceIdentity);
  const provider = context.definitionFor(receiver?.callee?.definitionIdentity);
  if (receiver?.calleeResolution !== "resolved" || receiver.callerModuleDefinitionStatementId !== moduleId ||
      !provider?.identity || provider.identity.documentId !== target.exportedIdentity.documentId) return false;
  const exports = provider.exports.filter(slot => slot.kind === "geometry" &&
    slot.name === target.exportName && slot.interfaceType === statement.category &&
    slot.exportedStatementId === target.exportedIdentity?.localIdentity &&
    slot.exportedIdentity?.documentId === target.exportedIdentity?.documentId &&
    slot.sourceSlot?.targetStatementId === slot.exportedStatementId && slot.sourceSlot.targetSegments.length === 1);
  const slot = exports.length === 1 ? exports[0] : undefined;
  if (!slot || slot.kind !== "geometry") return false;
  const source = context.documentFor(provider.identity.documentId);
  const declared = source?.statements[slot.exportedStatementIndex];
  if (source?.statementIdByStatementIndex.get(slot.exportedStatementIndex) !== slot.exportedStatementId ||
      declared?.enclosing?.statementIndex !== provider.statementIndex || declared.enclosing.branch !== "then") return false;
  if (statement.category === "line") return declared.kind === "element" && declared.type === "line" &&
    declared.construction === "segment" && !declared.extractPart && !slot.backingTarget;
  const geometry = provider.localGeometryValues.find(value => value.statementId === slot.exportedStatementId);
  const construction = geometry?.construction;
  return construction?.kind === "polyline" && !construction.collection &&
    (!construction.closed || (construction.closed.ast?.kind === "booleanLiteral" && construction.closed.ast.value === false));
};

/** Keep the previous generic offer for ordinary elements, but use exact
 * Source admission for the authored from and static Group subtree routes. */
export const authoredDrawableGroupMoveOfferAt = (
  source: SourceSnapshot,
  compiled: CompiledDslDocument,
  caret: number
): boolean | null => {
  if (queryDslAuthoredStatementAtCaret(source, compiled, caret, statement => authoredFromDrawable(statement) || authoredStaticGroup(statement), true) === null) return null;
  return queryMoveElementSource(source, compiled, caret) !== null;
};

const authoredMoveTargetStatement = (statement: CompiledDslDocument["statements"][number]) =>
  authoredStaticGroup(statement) || statement.kind === "element" && Boolean(statement.name) && !statement.exported && !statement.extractPart &&
  statement.type !== null && (!statement.type.startsWith("materialized") || authoredFromDrawable(statement)) &&
  statement.type !== "forGroup" && statement.type !== "conditionalGroup" &&
  statement.type !== "moduleInstance" && statement.type !== "group";

const exactMoveSourceAt = (
  source:SourceSnapshot, compiled:CompiledDslDocument, statementIndex:number
):MoveElementSource|null=>{
  if(!cleanSource(source,compiled))return null;
  const authority=compiled.moduleRuntimeContext?sourceOperationGraphRootForSnapshot(compiled,source):undefined;
  if(authority&&authority.status!=="ready")return null;
  const root=authority?.rootDocument;
  const statement=compiled.statements[statementIndex],identityAt=createAuthoredStatementIdentityLookup(compiled);
  if(!statement||!authoredMoveTargetStatement(statement)||!moveStatementIdentity(source,compiled,statementIndex,identityAt,root))return null;
  const owner = ordinaryOwner(compiled, statementIndex);
  const elementId = compiled.statementMap?.elementIdByStatementIndex.get(statementIndex);
  const statementId = compiled.statementMap?.statementIdByStatementIndex?.get(statementIndex);
  const info = compiled.statementMap?.statements[statementIndex];
  const isGroup = authoredStaticGroup(compiled.statements[statementIndex]!);
  if (!owner || !statementId || !info || (!isGroup && info.closeBraceLine !== undefined) ||
      ((isGroup || authoredFromDrawable(compiled.statements[statementIndex]!)) && !owner.module) ||
      (authoredFromLineOrPath(compiled.statements[statementIndex]) &&
        (!owner.module || !adjacentFromGeometryIsProved(compiled, statementIndex, statementId, owner.module.id)))) return null;
  const subtree = isGroup ? staticSubtreeIndices(compiled, statementIndex) : undefined;
  if (isGroup && !subtree) return null;
  const { groups, module } = owner;
  // All authored enclosing owners and static descendants must agree with the
  // shared compiler identity/physical envelope, not only the selected head.
  const relevant=[...groups.map(group=>group.statementIndex),...(module?[module.statementIndex]:[]),...subtree??[]];
  for(const index of new Set(relevant)){
    if(!moveStatementIdentity(source,compiled,index,identityAt,root))return null;
  }
  if (module) {
    const context=compiled.moduleRuntimeContext,map=compiled.statementMap,materialization=compiled.moduleMaterialization;
    if(!context?.valid||!map||!materialization)return null;
    const elements=compiled.document!.elements;
    const byRuntimeId=new Map(elements.map(element=>[element.id,element]));
    if(byRuntimeId.size!==elements.length||elements.some(element=>element.type==="moduleInstance"&&
      materialization.originByRuntimeElementId.get(element.id)?.kind!=="moduleInstance"))return null;
    const exactDrawable=(entry:typeof materialization.executionStatements[number])=>{
      const element=byRuntimeId.get(entry.runtimeElementId);
      return !!element&&element.type===entry.type&&(element.parentGroupId??undefined)===(entry.parentGroupId??undefined);
    };
    const ownership={...compiled,statementMap:map};
    const occurrencesFor=createAuthoredRuntimeSourceOccurrencesLookup(ownership);
    const exactInstances=exactMaterializedExecutionRoster(materialization,origin=>origin.kind==="moduleInstance"&&
      origin.moduleDefinitionIdentity?.documentId===context.rootDocumentId&&origin.moduleDefinitionIdentity.localIdentity===module.id);
    if(!exactInstances?.length)return null;
    const instancePaths=new Set<string>();
    const pathKey=(sourcePath:readonly string[],runtimePath:readonly string[])=>JSON.stringify([sourcePath,runtimePath]);
    for(const entry of exactInstances){
      const origin=entry.origin,instanceOwner=sourceOwnerForRuntimeElementId(ownership,entry.runtimeElementId);
      const runtimeIdentity=materialization.runtimeIdentityByElementId.get(entry.runtimeElementId);
      if(!exactDrawable(entry)||origin?.kind!=="moduleInstance"||instanceOwner?.origin!==origin||runtimeIdentity?.kind!=="moduleInstance"||
         JSON.stringify(runtimeIdentity.path)!==JSON.stringify(origin.runtimeInstancePath??origin.instancePath)||
         entry.sourceStatementId!==origin.sourceStatementId||
         entry.sourceStatementIndex!==origin.sourceStatementIndex||
         pathKey(entry.instancePath,entry.runtimeInstancePath??entry.instancePath)!==pathKey(origin.instancePath,origin.runtimeInstancePath??origin.instancePath))return null;
      const key=pathKey(origin.instancePath,origin.runtimeInstancePath??origin.instancePath);
      if(instancePaths.has(key))return null;
      instancePaths.add(key);
    }
    const sourceIndices=new Set(subtree??[statementIndex]),proved=new Set<string>();
    for(const index of sourceIndices){
      const rows=occurrencesFor(index,context.rootDocumentId);
      if(!rows)return null;
      const authored=compiled.statements[index]!;
      // A pure namespace has no independent runtime drawable. Every static
      // drawable descendant must have exactly one occurrence per live
      // definition instance; a missing forward AND reverse row is not a
      // permissible partial subtree.
      if(authored.kind==="namespace"){
        if(rows.length)return null;
        continue;
      }
      if(rows.length!==instancePaths.size)return null;
      const seenPaths=new Set<string>();
      for(const row of rows){
        const origin=row.owner.origin;
        const key=pathKey(row.sourceInstancePath,row.runtimeInstancePath);
        const runtimeIdentity=materialization.runtimeIdentityByElementId.get(row.owner.runtimeElementId);
        if(origin?.kind!=="moduleBody"||origin.moduleDefinitionStatementId!==module.id||
          origin.sourceDocumentId!==context.rootDocumentId||runtimeIdentity?.kind!=="moduleBody"||
          JSON.stringify(runtimeIdentity.path)!==JSON.stringify([...row.runtimeInstancePath,origin.sourceStatementId])||
          !instancePaths.has(key)||seenPaths.has(key)||proved.has(row.owner.runtimeElementId))return null;
        seenPaths.add(key);proved.add(row.owner.runtimeElementId);
      }
    }
    const entries=materialization.executionStatements.filter(entry=>proved.has(entry.runtimeElementId));
    if(!entries.length||entries.length!==proved.size||!entries.every(exactDrawable))return null;
    const parentAuthorId = runtimeGroup(compiled, groups)?.id;
    const origins = compiled.moduleMaterialization?.originByRuntimeElementId;
    if (entries.some(entry => {
      const parent = entry.parentGroupId ? origins?.get(entry.parentGroupId) : undefined;
      return !parent || (parentAuthorId ? parent.kind !== "moduleBody" || parent.sourceStatementId !== parentAuthorId
        : parent.kind !== "moduleInstance") || JSON.stringify(parent.instancePath) !== JSON.stringify(entry.instancePath);
    })) return null;
    return { statementId, elementId: statementId, statementIndex, groups, module,
      runtimeElementIds: entries.map(entry => entry.runtimeElementId),
      ...(subtree ? { subtreeStatementIndices: subtree } : {}) };
  }
  if (!elementId) return null;
  if(compiled.moduleRuntimeContext){
    const proof=compiled.statementMap&&exactAuthoredRuntimeSourceOccurrenceFor({...compiled,statementMap:compiled.statementMap},elementId);
    if(proof?.owner.kind!=="ordinary"||proof.owner.sourceStatementId!==statementId||proof.owner.sourceStatementIndex!==statementIndex)return null;
  }
  const element = compiled.document?.elements.find(candidate => candidate.id === elementId);
  const groupId = runtimeGroup(compiled, groups)?.statementIndex;
  const parentId = groupId === undefined ? undefined : compiled.statementMap?.elementIdByStatementIndex.get(groupId);
  // Lexical and runtime ownership must describe the same ordinary declaration.
  if (!element || (groupId !== undefined && !parentId) || (element.parentGroupId ?? undefined) !== parentId) return null;
  return { statementId, elementId, statementIndex, groups };
};

export const queryMoveElementSource = (
  source: SourceSnapshot, compiled: CompiledDslDocument, caret: number
): MoveElementSource | null => {
  if(!cleanSource(source,compiled))return null;
  const index=queryDslAuthoredStatementAtCaret(source,compiled,caret,authoredMoveTargetStatement);
  return index===null?null:exactMoveSourceAt(source,compiled,index);
};

const sameMoveSource = (left:MoveElementSource,right:MoveElementSource):boolean=>{
  const sameGroup=(a:OrdinaryGroup|undefined,b:OrdinaryGroup|undefined)=>a===undefined||b===undefined?a===b:
    a.id===b.id&&a.name===b.name&&a.statementIndex===b.statementIndex;
  const sameArray=<T>(a:readonly T[]|undefined,b:readonly T[]|undefined)=>a===undefined||b===undefined?a===b:
    a.length===b.length&&a.every((item,i)=>item===b[i]);
  return left.statementIndex===right.statementIndex&&left.statementId===right.statementId&&left.elementId===right.elementId&&
    left.groups.length===right.groups.length&&left.groups.every((group,i)=>sameGroup(group,right.groups[i]))&&
    sameGroup(left.module,right.module)&&sameArray(left.runtimeElementIds,right.runtimeElementIds)&&
    sameArray(left.subtreeStatementIndices,right.subtreeStatementIndices);
};

const moduleRuntimeEntriesForSource = (compiled: CompiledDslDocument, statementId: string, moduleId: string) =>
  compiled.moduleMaterialization?.executionStatements.filter(entry => entry.origin?.kind === "moduleBody" &&
    entry.origin.sourceDocumentId === compiled.moduleRuntimeContext?.rootDocumentId &&
    entry.origin.moduleDefinitionStatementId === moduleId && entry.sourceStatementId === statementId) ?? [];

export type MoveElementDestination = { id: string | null; path: readonly string[]; moduleBody?: true; afterParent?: string };

/** One narrow promotion: cross only the old parent's own closing boundary.
 * The parser finds both closes; intervening trivia remains with the parent. */
const moduleBodyLiftAnchor = (compiled: CompiledDslDocument, target: MoveElementSource) => {
  if (!target.subtreeStatementIndices || !target.module || target.groups.length !== 1) return null;
  const parent = target.groups[0]!;
  const owner = ordinaryOwner(compiled, parent.statementIndex);
  const parentStatement = compiled.statements[parent.statementIndex];
  const child = compiled.statements[target.statementIndex];
  const map = compiled.statementMap;
  const childClose = staticScopeCloseLine(compiled,target.statementIndex);
  const parentClose = staticScopeCloseLine(compiled,parent.statementIndex);
  const bodyClose = staticScopeCloseLine(compiled,target.module.statementIndex);
  if (!child || !authoredStaticGroup(child) || child.enclosing?.statementIndex !== parent.statementIndex ||
      child.enclosing.branch !== "then" || map?.statementIdByStatementIndex?.get(parent.statementIndex) !== parent.id ||
      !parentStatement || !authoredStaticGroup(parentStatement) || owner?.module?.id !== target.module.id ||
      owner.groups.length || childClose === undefined || parentClose === undefined || bodyClose === undefined ||
      childClose >= parentClose || parentClose >= bodyClose) return null;
  const lines = compiled.spans.sourceMap.lexicalLines;
  const braceOnly = (line: number) => lines[line - 1]?.code.trim() === "}";
  if (!braceOnly(childClose) || !braceOnly(parentClose)) return null;
  for (let line = childClose; line < parentClose - 1; line++) {
    const lexical = lines[line];
    if (!lexical || lexical.code.trim() || (lexical.text.trim() && !lexical.comments.length)) return null;
  }
  return { lineAfterParent: parentClose, parentLine: parentStatement.documentRange.startLine };
};

/** Pure namespace reparenting may cross consecutive closing braces, but
 * only when every boundary is the compiler-owned static lexical scope and
 * there is no intervening authored execution or declaration. */
const namespaceSubtreeMove=(compiled:CompiledDslDocument,target:MoveElementSource)=>
  Boolean(target.module&&target.subtreeStatementIndices&&compiled.statements[target.statementIndex]?.kind==="namespace");

const onlyPhysicalTriviaBetween=(compiled:CompiledDslDocument,previousClose:number,nextLine:number)=>{
  const lines=compiled.spans.sourceMap.lexicalLines;
  if(previousClose>=nextLine)return false;
  for(let line=previousClose;line<nextLine-1;line++){
    const lexical=lines[line];
    if(!lexical||lexical.code.trim()||lexical.text.trim()&&!lexical.comments.length)return false;
  }
  return true;
};

const contiguousNamespaceLiftAnchor=(compiled:CompiledDslDocument,target:MoveElementSource,destinationId:string|null)=>{
  if(!namespaceSubtreeMove(compiled,target)||!target.module)return null;
  const destination=destinationId===null?-1:target.groups.findIndex(group=>group.id===destinationId);
  if(destinationId!==null&&destination<0||destination>=target.groups.length-1)return null;
  const crossed=target.groups.slice(destination+1).reverse();
  let childIndex=target.statementIndex,childClose=staticScopeCloseLine(compiled,childIndex);
  if(childClose===undefined)return null;
  for(const parent of crossed){
    const child=compiled.statements[childIndex],statement=compiled.statements[parent.statementIndex],close=staticScopeCloseLine(compiled,parent.statementIndex);
    if(child?.enclosing?.statementIndex!==parent.statementIndex||child.enclosing.branch!=="then"||statement?.kind!=="namespace"||close===undefined||
      !onlyPhysicalTriviaBetween(compiled,childClose,close))return null;
    childIndex=parent.statementIndex;childClose=close;
  }
  const outer=crossed.at(-1)!,limit=staticScopeCloseLine(compiled,destination<0?target.module.statementIndex:target.groups[destination]!.statementIndex);
  if(limit===undefined||childClose>=limit)return null;
  return {lineAfterParent:childClose,parentLine:compiled.statements[outer.statementIndex]!.documentRange.startLine,parentName:outer.name};
};

const contiguousNamespacePredecessor=(compiled:CompiledDslDocument,target:MoveElementSource,owner:{groups:readonly OrdinaryGroup[]},destinationIndex:number)=>{
  if(!namespaceSubtreeMove(compiled,target)||owner.groups.length<target.groups.length||
    target.groups.some((group,index)=>owner.groups[index]?.id!==group.id))return false;
  if(compiled.statements[destinationIndex]?.kind!=="namespace")return false;
  let childIndex=destinationIndex,close=staticScopeCloseLine(compiled,childIndex);
  if(close===undefined)return false;
  for(const parent of owner.groups.slice(target.groups.length).reverse()){
    const child=compiled.statements[childIndex],parentClose=staticScopeCloseLine(compiled,parent.statementIndex);
    if(child?.enclosing?.statementIndex!==parent.statementIndex||child.enclosing.branch!=="then"||
      compiled.statements[parent.statementIndex]?.kind!=="namespace"||parentClose===undefined||!onlyPhysicalTriviaBetween(compiled,close,parentClose))return false;
    close=parentClose;childIndex=parent.statementIndex;
  }
  const sourceLine=compiled.statementMap?.statements[target.statementIndex]?.line;
  if(sourceLine===undefined||!onlyPhysicalTriviaBetween(compiled,close,sourceLine))return false;
  return !target.subtreeStatementIndices?.includes(destinationIndex);
};

const authoredFromNamespaceMove=(compiled:CompiledDslDocument,target:MoveElementSource,destinationId?:string|null)=>
  Boolean(compiled.namespaceTransition&&target.module&&destinationId!==null&&
    !target.subtreeStatementIndices&&authoredFromDrawable(compiled.statements[target.statementIndex]!));

/** Candidate physical boundaries in one exact static destination scope.
 * No execution equivalence is asserted here. The full move proof is the
 * only authority allowed to publish or apply a candidate. Lines are
 * zero-based insertion offsets between whole physical lines. */
const namespaceMoveInsertionBoundariesForCurrent=(compiled:CompiledDslDocument,target:MoveElementSource,destinationId:string|null):readonly number[]=>{
  if((!namespaceSubtreeMove(compiled,target)&&!authoredFromNamespaceMove(compiled,target,destinationId))||!target.module)return [];
  const map=compiled.statementMap,namespace=compiled.sourceLexicalNamespace;
  const revision=map?.sourceRevision;
  if(!map||!namespace||revision===undefined)return [];
  const source={normalizedSource:compiled.spans.sourceMap.source,sourceRevision:revision};
  if(destinationId===target.groups.at(-1)?.id||destinationId===null&&!target.groups.length)return [];
  const destination=destinationId===null?target.module.statementIndex:map.statementIndexByStatementId?.get(destinationId);
  if(destination===undefined||target.subtreeStatementIndices?.includes(destination))return [];
  const statement=compiled.statements[destination],owner=ordinaryOwner(compiled,destination),info=map.statements[destination];
  const close=staticScopeCloseLine(compiled,destination);
  if(!info||close===undefined||(destinationId===null?statement?.kind!=="moduleDefinition":statement?.kind!=="namespace"||owner?.module?.id!==target.module.id))return [];
  // The Module-body root is a verified definition rather than an ordinary
  // namespace child. The same stable statement and parsed brace are required.
  const authority=compiled.moduleRuntimeContext?sourceOperationGraphRootForSnapshot(compiled,source):undefined;
  if(authority?.status!=="ready"||moveStatementIdentity(source,compiled,destination,createAuthoredStatementIdentityLookup(compiled),authority.rootDocument)!==(destinationId??target.module.id))return [];
  const headEnd=info.openBraceLine??info.endLine,first=headEnd,last=close-1;
  if(first>last||!compiled.spans.sourceMap.lexicalLines[headEnd-1]?.code.trimEnd().endsWith("{"))return [];
  const moving=map.statements[target.statementIndex],movingEnd=target.subtreeStatementIndices?staticScopeCloseLine(compiled,target.statementIndex):moving?.endLine;
  if(!moving||movingEnd===undefined)return [];
  const boundaries=new Set<number>([first,last]);
  const lexical=compiled.spans.sourceMap.lexicalLines;
  const scope=namespace.scopeIndex.scopes.get(`${destinationId===null?"module":"namespace"}:${destinationId??target.module.id}`);
  if(!scope||scope.openingStatementIndex!==destination)return [];
  const authored=authority.rootDocument;
  const isDirect=(child:CompiledDslDocument["statements"][number]|undefined)=>child?.enclosing?.statementIndex===destination&&child.enclosing.branch==="then"&&child.kind!=="blockEnd"&&child.kind!=="blockElse";
  const authoredDirect=authored.statements.flatMap((child,index)=>isDirect(child)?[index]:[]);
  const localDirect=compiled.statements.flatMap((child,index)=>isDirect(child)?[index]:[]);
  if(authoredDirect.length!==localDirect.length||authoredDirect.some((index,i)=>index!==localDirect[i]))return [];
  const canonicalClosers=new Map(authored.statements.flatMap((child,index)=>child.kind==="blockEnd"?[[child.line,index] as const]:[]));
  const authoredExtents:Array<{start:number;end:number}>=[];
  for(const index of authoredDirect){
    if(!moveGraphStatementExtentMatches(compiled,authored,index))return [];
    const child=authored.statements[index]!,entry=authored.statementMap.statements[index]!;
    if(namespace.scopeIndex.scopeOfStatement.get(index)!==scope.id||entry.line<=headEnd||entry.line>=close||entry.line!==child.documentRange.startLine||entry.endLine!==child.documentRange.endLine)return [];
    const extentEnd=child.opensBlock?entry.range.endLine:entry.endLine;
    if(extentEnd<entry.endLine||extentEnd>=close)return [];
    authoredExtents.push({start:entry.line-1,end:extentEnd});
    boundaries.add(entry.line-1);
    if(!child.opensBlock){boundaries.add(entry.endLine);continue;}
    const childClose=entry.closeBraceLine;
    const closerIndex=childClose===undefined?undefined:canonicalClosers.get(childClose);
    if(childClose!==undefined&&childClose<close&&lexical[childClose-1]?.code.trim()==="}"&&closerIndex!==undefined&&authored.statements[closerIndex]?.enclosing?.statementIndex===index){
      if(!moveGraphStatementExtentMatches(compiled,authored,closerIndex))return [];
      boundaries.add(childClose);
    }
  }
  // Semantic projections may share this direct lexical owner while their
  // physical lines are inside one larger authored statement (e.g. exported
  // const fields). They are not independent source insertion boundaries.
  return [...boundaries].filter(line=>line>=first&&line<=last&&(line<moving.line-1||line>movingEnd)&&
    !authoredExtents.some(extent=>extent.start<line&&line<extent.end)).sort((a,b)=>a-b);
};

/** The public structural query validates the exact captured Source target. */
export const namespaceMoveInsertionBoundaries=(compiled:CompiledDslDocument,target:MoveElementSource,destinationId:string|null):readonly number[]=>{
  const revision=compiled.statementMap?.sourceRevision;
  if(revision===undefined)return [];
  const current=exactMoveSourceAt({normalizedSource:compiled.spans.sourceMap.source,sourceRevision:revision},compiled,target.statementIndex);
  return current&&sameMoveSource(current,target)?namespaceMoveInsertionBoundariesForCurrent(compiled,current,destinationId):[];
};

/** Moving into the first boundary of an immediately following static
 * sibling may cross its lexical header, never an intervening executable
 * statement. Full reference/execution/presentation proof remains mandatory. */
const followingNamespaceSiblingBoundary=(compiled:CompiledDslDocument,target:MoveElementSource,destinationId:string|null)=>{
  if(!namespaceSubtreeMove(compiled,target)||destinationId===null)return undefined;
  const index=compiled.statementMap?.statementIndexByStatementId?.get(destinationId);
  if(index===undefined||compiled.statements[index]?.kind!=="namespace")return undefined;
  const owner=ordinaryOwner(compiled,index),start=compiled.statementMap?.statements[index]?.line,close=staticScopeCloseLine(compiled,target.statementIndex);
  if(!owner||owner.module?.id!==target.module?.id||owner.groups.length!==target.groups.length||owner.groups.some((group,i)=>group.id!==target.groups[i]?.id)||
    start===undefined||close===undefined||!onlyPhysicalTriviaBetween(compiled,close,start))return undefined;
  return namespaceMoveInsertionBoundariesForCurrent(compiled,target,destinationId)[0];
};

/** Cheap necessary condition: moving a consecutive subtree may not cross a
 * different executed source row. A surviving position still needs every
 * existing reference, graph, execution, presentation and output proof. */
const namespaceExecutionOrderCandidateBoundaries=(compiled:CompiledDslDocument,target:MoveElementSource,destinationId:string|null)=>{
  const boundaries=namespaceMoveInsertionBoundariesForCurrent(compiled,target,destinationId);
  if(!boundaries.length)return [];
  const map=compiled.statementMap,materialization=compiled.moduleMaterialization;
  const start=map?.statements[target.statementIndex]?.line,end=target.subtreeStatementIndices?staticScopeCloseLine(compiled,target.statementIndex):map?.statements[target.statementIndex]?.endLine;
  if(!map||!materialization?.rootDocumentId||start===undefined||end===undefined)return [];
  const executedLines=new Set<number>();
  for(const entry of materialization.executionStatements){
    if(entry.origin&&entry.origin.sourceDocumentId!==materialization.rootDocumentId)continue;
    const authored=map.statements[entry.sourceStatementIndex];
    if(!authored||map.statementIdByStatementIndex?.get(entry.sourceStatementIndex)!==entry.sourceStatementId)return [];
    executedLines.add(authored.line-1);
  }
  const orderedSourceLines=[...executedLines];
  const available=boundaries.filter(insertion=>!orderedSourceLines.some(line=>insertion<start-1?line>=insertion&&line<start-1:line>=end&&line<insertion));
  const destinationIndex=destinationId===null?undefined:map.statementIndexByStatementId?.get(destinationId);
  const owner=destinationIndex===undefined?null:ordinaryOwner(compiled,destinationIndex);
  const prefer=contiguousNamespaceLiftAnchor(compiled,target,destinationId)?.lineAfterParent??
    (destinationIndex!==undefined&&owner&&contiguousNamespacePredecessor(compiled,target,owner,destinationIndex)?(staticScopeCloseLine(compiled,destinationIndex)??0)-1:undefined)??
    followingNamespaceSiblingBoundary(compiled,target,destinationId);
  const distance=(line:number)=>line<start-1?start-1-line:line-end;
  return available.sort((a,b)=>Number(b===prefer)-Number(a===prefer)||distance(a)-distance(b)||a-b);
};

/** Historical adjacent single-drawable/legacy Group admission. Pure
 * namespaces now use the general execution-boundary search and full plan. */
const legacyPrecedingSibling=(compiled:CompiledDslDocument,target:MoveElementSource,owner:{groups:readonly OrdinaryGroup[]},close:number)=>{
  const start=compiled.statementMap?.statements[target.statementIndex]?.line;
  return owner.groups.at(-1)?.id===target.groups.at(-1)?.id&&start!==undefined&&close<start&&
    !compiled.sourceLines.slice(close,start-1).some(line=>line.trim());
};

const structuralMoveElementDestinations = (
  compiled: CompiledDslDocument,
  target: MoveElementSource
): MoveElementDestination[] => {
  const currentId = target.groups.at(-1)?.id ?? null;
  const identityAt=createAuthoredStatementIdentityLookup(compiled);
  const sourceRevision=compiled.statementMap?.sourceRevision;
  if(sourceRevision===undefined)return [];
  const source={normalizedSource:compiled.spans.sourceMap.source,sourceRevision};
  const authority=compiled.moduleRuntimeContext?sourceOperationGraphRootForSnapshot(compiled,source):undefined;
  if(authority&&authority.status!=="ready")return [];
  const pureNamespace=namespaceSubtreeMove(compiled,target);
  const fromMove=authoredFromNamespaceMove(compiled,target);
  const lift = pureNamespace?contiguousNamespaceLiftAnchor(compiled,target,null):moduleBodyLiftAnchor(compiled, target);
  const adjacentFrom = authoredFromLineOrPath(compiled.statements[target.statementIndex]);
  if (adjacentFrom && (!target.module ||
      !adjacentFromGeometryIsProved(compiled, target.statementIndex, target.statementId, target.module.id))) return [];
  const destinations: MoveElementDestination[] =
    (currentId !== null && !target.subtreeStatementIndices && !adjacentFrom) || lift || pureNamespace&&target.groups.length>0 ? [{ id: null, path: [],
      ...(target.module ? { moduleBody: true } : {}), ...(lift ? { afterParent: target.groups[0]!.name } : {}) }] : [];
  for (const declaration of compiled.sourceLexicalNamespace?.allDeclarations ?? []) {
    if ((declaration.kind !== "group" && !(compiled.namespaceTransition && declaration.kind === "namespace")) ||
        declaration.statementId === currentId) continue;
    const owner = ordinaryOwner(compiled, declaration.statementIndex);
    const close=staticScopeCloseLine(compiled,declaration.statementIndex);
    if (!owner || owner.module?.id !== target.module?.id || close===undefined||
      moveStatementIdentity(source,compiled,declaration.statementIndex,identityAt,authority?.rootDocument)!==declaration.statementId) continue;
    if(pureNamespace){
      const promotion=contiguousNamespaceLiftAnchor(compiled,target,declaration.statementId);
      if(promotion){destinations.push({id:declaration.statementId,path:[...owner.groups.map(group=>group.name),declaration.name],afterParent:promotion.parentName});continue;}
      if(compiled.statements[declaration.statementIndex]?.kind!=="namespace"||target.subtreeStatementIndices?.includes(declaration.statementIndex))continue;
    }else if(fromMove){
      if(compiled.statements[declaration.statementIndex]?.kind!=="namespace")continue;
    }else if (target.subtreeStatementIndices || adjacentFrom) {
      if(!legacyPrecedingSibling(compiled,target,owner,close)||
         adjacentFrom&&compiled.spans.sourceMap.lexicalLines[close-1]?.code.trim()!=="}")continue;
    }
    destinations.push({ id: declaration.statementId, path: [...owner.groups.map(group => group.name), declaration.name] });
  }
  return destinations;
};

/** Invoked command only. A body lift or adjacent authored line/path move
 * must pass the same semantic proof again on confirmation. */
export const queryMoveElementDestinations = (
  compiled: CompiledDslDocument,
  target: MoveElementSource,
  onDestinationRefusal?: (destination: MoveElementDestination, reason: MoveElementRefusal, detail?: MoveElementRefusalDetail) => void
): MoveElementDestination[] => {
  const revision=compiled.statementMap?.sourceRevision;
  const source=revision===undefined?null:{normalizedSource:compiled.spans.sourceMap.source,sourceRevision:revision};
  const current=source&&exactMoveSourceAt(source,compiled,target.statementIndex);
  if(!current||!sameMoveSource(current,target))return [];
  return structuralMoveElementDestinations(compiled, current).filter(destination => {
  const parent = destination.afterParent;
  const fromMove=authoredFromNamespaceMove(compiled,target,destination.id);
  if (!parent&&!fromMove&&!namespaceSubtreeMove(compiled,target)&&!authoredFromLineOrPath(compiled.statements[target.statementIndex])) return true;
  if(!source)return false;
  let refusal:{reason:MoveElementRefusal;detail?:MoveElementRefusalDetail}|undefined;
  const report=(reason:MoveElementRefusal,detail?:MoveElementRefusalDetail)=>{refusal={reason,detail};};
  if(planMoveElementReferenceProof(source,compiled,target,destination.id,report))return true;
  if(fromMove&&destination.id!==null&&prepareStaticSegmentOrderChange(source,compiled,target,destination.id,report))return true;
  if(refusal)onDestinationRefusal?.(destination,refusal.reason,refusal.detail);
  return false;
  });
};

type AuthoredLine = { oldIndex: number; text: string; offsetChanges: readonly { at: number; delta: number }[] };

const lineOffsets = (lines: readonly string[]) => {
  let start = 0;
  return lines.map(line => {
    const offset = start;
    start += line.length + 1;
    return offset;
  });
};

const positionLine = (starts: readonly number[], offset: number) => {
  let low = 0;
  let high = starts.length;
  while (low + 1 < high) {
    const middle = Math.floor((low + high) / 2);
    if (starts[middle]! <= offset) low = middle;
    else high = middle;
  }
  return low;
};

/** Carry source provenance through the actual move and the path replacements.
 * A rewritten spelling must retain its terminal authored segment; all other
 * rewritten code is mapped by the original physical line, never by name. */
const projectMove = (
  source: SourceSnapshot,
  compiled: CompiledDslDocument,
  target: MoveElementSource,
  destinationId: string | null,
  replacements: readonly PhysicalReplacement[],
  discoveryOnly = false,
  namespaceInsertion?:number
) => {
  const map = compiled.statementMap;
  const info = map?.statements[target.statementIndex];
  const ids = map?.statementIdByStatementIndex;
  if (!map || !ids || !info) return null;
  const original = source.normalizedSource.split("\n");
  const start = info.line - 1;
  const end = target.subtreeStatementIndices ? info.closeBraceLine : info.endLine;
  if (end === undefined) return null;
  const sourceIndent = original[start]?.match(/^[ \t]*/)?.[0];
  if (sourceIndent === undefined) return null;
  const destinationIndex = destinationId === null ? null : map.statementIndexByStatementId?.get(destinationId);
  const groupInfo = destinationIndex == null ? undefined : map.statements[destinationIndex];
  const outer = target.groups[0];
  const outerInfo = outer && map.statements[outer.statementIndex];
  const pureNamespace=namespaceSubtreeMove(compiled,target);
  const lift = namespaceInsertion!==undefined?null:pureNamespace?contiguousNamespaceLiftAnchor(compiled,target,destinationId):
    destinationId === null && target.subtreeStatementIndices ? moduleBodyLiftAnchor(compiled, target) : null;
  if (namespaceInsertion===undefined && destinationId === null && target.subtreeStatementIndices && !lift) return null;
  const insertion = namespaceInsertion ?? lift?.lineAfterParent ?? (destinationId === null ? outerInfo?.closeBraceLine :
    groupInfo?.closeBraceLine === undefined ? undefined : groupInfo.closeBraceLine - 1);
  if (insertion === undefined || (start <= insertion && insertion <= end) || pureNamespace&&namespaceInsertion===undefined&&!namespaceMoveInsertionBoundariesForCurrent(compiled,target,destinationId).includes(insertion)) return null;
  const moduleInfo = target.module && map.statements[target.module.statementIndex];
  const moduleBodyIndent = moduleInfo
    ? (original[moduleInfo.line - 1]?.match(/^[ \t]*/)?.[0] ?? "") + DSL_INDENT : "";
  const destinationIndent = lift ? (original[lift.parentLine - 1]?.match(/^[ \t]*/)?.[0] ?? moduleBodyIndent) : destinationId === null
    ? moduleBodyIndent :
    (original[(groupInfo?.line ?? 0) - 1]?.match(/^[ \t]*/)?.[0] ?? "") + DSL_INDENT;

  const oldStarts = lineOffsets(original);
  const byLine = new Map<number, PhysicalReplacement[]>();
  for (const edit of replacements) {
    if (edit.from < 0 || edit.to <= edit.from || edit.to > source.normalizedSource.length || /[\r\n]/.test(edit.text)) return null;
    const line = positionLine(oldStarts, edit.from);
    if (edit.to > oldStarts[line]! + original[line]!.length) return null;
    const edits = byLine.get(line) ?? [];
    edits.push(edit);
    byLine.set(line, edits);
  }
  const authored: AuthoredLine[] = [];
  for (const [oldIndex, oldLine] of original.entries()) {
    let text = "";
    let cursor = 0;
    const offsetChanges: { at: number; delta: number }[] = [];
    for (const edit of (byLine.get(oldIndex) ?? []).sort((a, b) => a.from - b.from)) {
      const from = edit.from - oldStarts[oldIndex]!;
      const to = edit.to - oldStarts[oldIndex]!;
      if (from < cursor) return null;
      text += oldLine.slice(cursor, from) + edit.text;
      cursor = to;
      offsetChanges.push({ at: to, delta: edit.text.length - (to - from) });
    }
    text += oldLine.slice(cursor);
    if (oldIndex >= start && oldIndex < end && text.trim()) {
      if (!text.startsWith(sourceIndent)) {
        // A brace-owned internal comment need not match the Group's indent.
        // Carry its physical bytes, but never exempt DSL code or edited text
        // (including quoted strings which merely look like comments).
        const lexical = compiled.spans.sourceMap.lexicalLines[oldIndex];
        if (!target.subtreeStatementIndices || oldIndex <= start || oldIndex >= end - 1 ||
            text !== oldLine || lexical?.text !== oldLine || !lexical.comments.length ||
            lexical.code.trim()) return null;
      } else {
        text = destinationIndent + text.slice(sourceIndent.length);
        offsetChanges.unshift({ at: sourceIndent.length, delta: destinationIndent.length - sourceIndent.length });
      }
    }
    authored.push({ oldIndex, text, offsetChanges });
  }

  const block = authored.slice(start, end);
  const projected = [
    ...authored.slice(0, insertion).filter(line => line.oldIndex < start || line.oldIndex >= end),
    ...block,
    ...authored.slice(insertion).filter(line => line.oldIndex < start || line.oldIndex >= end)
  ];
  const projectedLines = projected.map(line => line.text);
  const newStarts = lineOffsets(projectedLines);
  const newIndexByOldLine = new Map(projected.map((line, index) => [line.oldIndex, index]));
  const editsAtInsertion = authored[insertion];
  const replacesInsertionLine = editsAtInsertion !== undefined && editsAtInsertion.text !== original[insertion];
  const splices: LineSplice[] = [
    { startLine: start + 1, endLine: end, replacementLines: [] },
    { startLine: insertion + 1, endLine: replacesInsertionLine ? insertion + 1 : insertion, replacementLines: [
      ...block.map(line => line.text), ...(replacesInsertionLine ? [editsAtInsertion.text] : [])
    ] },
    ...authored.flatMap(line => line.oldIndex !== insertion && (line.oldIndex < start || line.oldIndex >= end) &&
      original[line.oldIndex] !== line.text
      ? [{ startLine: line.oldIndex + 1, endLine: line.oldIndex + 1, replacementLines: [line.text] }] : [])
  ].sort((a, b) => a.startLine - b.startLine || a.endLine - b.endLine);
  const normalizedSource = projectedLines.join("\n");
  if (applyLineSplices(source.normalizedSource, splices) !== normalizedSource) return null;
  const hasGraph=Boolean(compiled.moduleRuntimeContext);
  const candidateSource = { ...source, normalizedSource, sourceRevision: source.sourceRevision + (hasGraph ? 1 : 0) };
  const authoredRoles = compiled.stagedRootScalarReferenceRoles;
  const parsed = parseDslSnapshot(candidateSource, authoredRoles, compiled.namespaceTransition);
  if (parsed.diagnostics.length || parsed.statements.length !== compiled.statements.length) return null;

  const mapOffset = (offset: number) => {
    const oldIndex = positionLine(oldStarts, offset);
    const newIndex = newIndexByOldLine.get(oldIndex);
    if (newIndex === undefined) return null;
    const column = offset - oldStarts[oldIndex]!;
    const delta = authored[oldIndex]!.offsetChanges.reduce((sum, change) =>
      change.at <= column ? sum + change.delta : sum, 0);
    return newStarts[newIndex]! + column + delta;
  };
  // Parser projections can share one physical line (direct export constants,
  // carry declarations, generated parts). Prove the complete carried code
  // envelope and canonical statement role for every projection, rather than
  // assuming that one source line owns exactly one statement.
  const physicalOwnerKey=(statement:CompiledDslDocument["statements"][number],rebase:boolean)=>{
    const part=statement.kind==="element"?statement.extractPart:undefined;
    const segments=statement.physicalSpan?.segments;
    if(!segments?.length)return null;
    const ranges=segments.map(segment=>rebase?{from:mapOffset(segment.from),to:mapOffset(segment.to)}:segment);
    if(ranges.some(range=>range.from===null||range.to===null||range.from>=range.to))return null;
    return JSON.stringify([statement.kind,statement.name,part?.declaration??null,part?.partIndex??null,
      ranges.map(range=>[range.from,range.to])]);
  };
  const oldIndexByOwner=new Map<string,number>();
  for(const [oldIndex,statement] of compiled.statements.entries()){
    const key=physicalOwnerKey(statement,true);
    if(!key||oldIndexByOwner.has(key)||(!ids.has(oldIndex)&&isIdentityStatement(statement)))return null;
    oldIndexByOwner.set(key,oldIndex);
  }
  const assigned = new Map<number, string>();
  const newStatementIndexByOld = new Map<number, number>();
  const used = new Set<number>();
  for(const [index,statement] of parsed.statements.entries()){
    const key=physicalOwnerKey(statement,false),oldIndex=key===null?undefined:oldIndexByOwner.get(key);
    if(oldIndex===undefined||used.has(oldIndex))return null;
    used.add(oldIndex);
    const statementId=ids.get(oldIndex);
    if(statementId)assigned.set(index,statementId);
    newStatementIndexByOld.set(oldIndex,index);
  }
  if(used.size!==oldIndexByOwner.size)return null;
  for (const [oldIndex, newIndex] of newStatementIndexByOld) {
    if (oldIndex === target.statementIndex) continue;
    const oldStatement = compiled.statements[oldIndex];
    const newStatement = parsed.statements[newIndex];
    const oldPart = oldStatement?.kind === "element" ? oldStatement.extractPart : undefined;
    const newPart = newStatement?.kind === "element" ? newStatement.extractPart : undefined;
    if (oldPart ? !newPart || oldPart.declaration !== newPart.declaration || oldPart.partIndex !== newPart.partIndex ||
        newStatementIndexByOld.get(oldPart.declarationIndex) !== newPart.declarationIndex : newPart !== undefined) return null;
    const oldParent = compiled.statements[oldIndex]!.enclosing;
    const newParent = parsed.statements[newIndex]!.enclosing;
    if (oldParent ? !newParent || newParent.branch !== oldParent.branch ||
        newParent.statementIndex !== newStatementIndexByOld.get(oldParent.statementIndex) : newParent !== null) return null;
  }
  if (!discoveryOnly) {
    // The native edit is consumed by the normal Source reconciler, not by
    // our hypothetical candidate compiler. Prove it assigns the same IDs
    // for this concrete edit as well as for the inverse text (Undo).
    const forward = reconcileStatements({
      namespaceTransition: compiled.namespaceTransition,
      oldStatements: compiled.statements, oldLines: original,
      oldElementIds: map.elementIdByStatementIndex, oldStatementIds: ids,
      newStatements: parsed.statements, newLines: projectedLines
    });
    for(const [index,statement] of parsed.statements.entries())
      if(isIdentityStatement(statement)&&(!assigned.has(index)||forward.assignedIds.get(index)!==assigned.get(index)))return null;
    for (const [index, id] of forward.assignedIds)
      if (assigned.get(index) !== id) return null;
    const inverse = reconcileStatements({
      namespaceTransition: compiled.namespaceTransition,
      oldStatements: parsed.statements, oldLines: projectedLines,
      oldElementIds: forward.assignedIds, oldStatementIds: forward.assignedIds,
      newStatements: compiled.statements, newLines: original
    });
    for(const [index,statement] of compiled.statements.entries())
      if(isIdentityStatement(statement)&&(!ids.has(index)||inverse.assignedIds.get(index)!==ids.get(index)))return null;
    for (const [index, id] of inverse.assignedIds)
      if (ids.get(index) !== id) return null;
  }
  if(discoveryOnly){
    const lexical=hasGraph?prepareSourceLexicalGraphCandidate(normalizedSource,compiled,assigned):null;
    if(hasGraph&&(!lexical||lexical.sourceRevision!==candidateSource.sourceRevision))return null;
    const namespace=lexical?.namespace??buildSourceLexicalNamespaceIndex(parsed.statements,assigned,{
      namespaceTransition:parsed.namespaceTransition,stagedAuthoredEndpoint:authoredRoles
    });
    const view={namespace,statements:lexical?.parsed.statements??parsed.statements,ids:assigned};
    return {kind:"lexical" as const,view,newStatementIndexByOld};
  }
  const graphCandidate = hasGraph ? prepareSourceSemanticGraphCandidate(normalizedSource, compiled, assigned) : null;
  if (hasGraph && (!graphCandidate || graphCandidate.sourceRevision !== candidateSource.sourceRevision)) return null;
  if (hasGraph && !discoveryOnly && !graphCandidate?.context.valid) return null;
  const candidateCompile = compileDslDocument(normalizedSource, {
    ...sourceInterpretationFor(compiled), sourceRevision: candidateSource.sourceRevision, assignedStatementIds: assigned, preparsed: graphCandidate?.parsed ?? parsed,
    stagedRootScalarReferenceRoles: authoredRoles, ...(graphCandidate ? { moduleRuntimeContext: graphCandidate.context } : {})
  });
  const candidate=candidateCompile;
  if (!discoveryOnly && !cleanSource(candidateSource, candidate)) return null;
  const moved = candidate.statementMap?.statementIndexByStatementId?.get(target.statementId);
  if (!discoveryOnly) {
    if (moved === undefined) return null;
    const nextOwner = ordinaryOwner(candidate, moved);
    if (!nextOwner || nextOwner.module?.id !== target.module?.id || (nextOwner.groups.at(-1)?.id ?? null) !== destinationId) return null;
    if (target.module) {
      // A lexical namespace has no drawable row. The complete set of moved
      // descendant occurrences is proved by moduleMoveRuntimeRefusal below.
      if (compiled.statements[target.statementIndex]?.kind === "namespace") {
        if (candidate.statements[moved]?.kind !== "namespace" || !target.subtreeStatementIndices?.length) return null;
      } else if (!moduleRuntimeEntriesForSource(candidate, target.statementId, target.module.id).length) return null;
    } else if (candidate.statementMap?.elementIdByStatementIndex.get(moved) !== target.elementId) return null;
  }

  return { kind:"compiled" as const,splices, candidateSource, candidate, mapOffset, newStatementIndexByOld };
};

type PathSite = {
  from: number;
  end: number;
  statementIndex: number;
  path: DslReferencePath;
  typedPointArgument?: true;
  indexedTemplate?: true;
  target: SourceLexicalDeclaration;
  terminalIdentity: string;
};

const occurrenceKey = (occurrence: DslSemanticOccurrence) => dslSemanticIdentityKey(occurrence.identity);

const provedMoveOccurrences = (compiled: CompiledDslDocument): readonly DslSemanticOccurrence[] =>
  createDslSemanticOccurrenceIndex(compiled).occurrences;

/** Collect only path sites corroborated by both the physical semantic index
 * and the compiler lexical resolution for every token. Other index entries
 * remain in the exact unrewritten comparison; they are never rewritten. */
const pathSites = (
  compiled: CompiledDslDocument, occurrences: readonly DslSemanticOccurrence[],
  pointArguments: readonly PathSite[] = []
): PathSite[] | null => {
  const namespace = compiled.sourceLexicalNamespace;
  if (!namespace) return [];
  const source = compiled.spans.sourceMap.source;
  const snapshot={normalizedSource:source,sourceRevision:compiled.spans.sourceMap.sourceRevision};
  const authority=compiled.moduleRuntimeContext?sourceOperationGraphRootForSnapshot(compiled,snapshot):undefined;
  if(authority&&authority.status!=="ready")return null;
  const claimsFor=createAuthoredPhysicalClaimsLookup(snapshot,compiled);
  const identityAt=createAuthoredStatementIdentityLookup(compiled);
  const physicalOwner=(from:number,to:number)=>{
    const claim=claimsFor({from,to});
    if(claim.status!=="ready")return null;
    // A projected extract header and its named parts can share exact
    // authored bytes. Only the explicitly represented source header owns
    // edits there; other competing claims remain ambiguous.
    const index=claim.claimIndices.length===1?claim.claimIndices[0]:claim.claimIndices.find(i=>{
      const statement=compiled.statements[i];
      return statement?.kind==="extract"&&claim.claimIndices.every(other=>other===i||
        compiled.statements[other]?.kind==="element"&&compiled.statements[other].extractPart?.declarationIndex===i);
    });
    if(index===undefined)return null;
    const identity=identityAt(index),envelope=authoredLogicalStatementEnvelopeAtIndex(snapshot,compiled,index);
    if(identity.status!=="ready"||!envelope||compiled.statementMap?.statementIndexByStatementId?.get(identity.statementId)!==index||
      !envelope.segments.some(segment=>segment.from<=from&&to<=segment.to))return null;
    const root=authority?.rootDocument;
    if(root){
      const graphStatement=root.statements[index];
      if(root.statementIdByStatementIndex.get(index)!==identity.statementId||!graphStatement||
        graphStatement.documentRange.from!==envelope.statement.documentRange.from||graphStatement.documentRange.to!==envelope.statement.documentRange.to||
        !graphStatement.physicalSpan?.segments.some(segment=>segment.from<=from&&to<=segment.to))return null;
    }
    return index;
  };
  const refs = occurrences.filter(item => item.kind === "reference");
  const byFrom = new Map<number, DslSemanticOccurrence[]>();
  const byTo = new Map<number, DslSemanticOccurrence[]>();
  for (const ref of refs) {
    byFrom.set(ref.from, [...(byFrom.get(ref.from) ?? []), ref]);
    byTo.set(ref.to, [...(byTo.get(ref.to) ?? []), ref]);
  }
  // The occurrence index is already sorted by source position. An overlap
  // query must include independently resolved roles even if their range
  // has no unique editable owner (e.g. argument labels in a shorthand).
  const refEndPrefix:number[]=[];
  for(const ref of refs)refEndPrefix.push(Math.max(refEndPrefix.at(-1)??0,ref.to));
  // A numeric construction input retains its own scalar-slot identity
  // over the whole `P#input#x` expression, in addition to the geometry
  // receiver's path tokens. Only a compiler-proved shared receiver may
  // overlap a re-spelling; the longer scalar occurrence is still compared
  // independently after projection (it is not hidden as a path token).
  type InputReceiver={statementIndex:number;ownerStatementId:string;receiver:{from:number;to:number}};
  let inputSlots:Map<string,InputReceiver|null> | undefined;
  const inputSlotOverlap=(other:DslSemanticOccurrence,from:number,to:number,statementIndex:number,target:SourceLexicalDeclaration)=>{
    if(other.from!==from||other.to<=to||other.identity.kind!=="module"||other.identity.target.kind!=="moduleSource")return false;
    if(!authority?.rootDocument||other.identity.target.documentId&&other.identity.target.documentId!==authority.rootDocument.documentId)return false;
    if(!inputSlots){
      inputSlots=new Map();
      for(const site of compiled.numericConstructionInputReferences?.values()??[]){
        const {receiverRange:receiver,referenceRange,sourceStatementIndex,ownerStatementIndex}=site;
        if(physicalOwner(receiver.from,referenceRange.to)!==sourceStatementIndex||physicalOwner(receiver.from,receiver.to)!==sourceStatementIndex||
          source.slice(receiver.to,referenceRange.from)!==(compiled.stagedRootScalarReferenceRoles?"#input#":".input."))continue;
        const owner=compiled.statements[ownerStatementIndex],identity=identityAt(ownerStatementIndex);
        if(identity.status!=="ready"||compiled.statementMap?.statementIndexByStatementId?.get(identity.statementId)!==ownerStatementIndex||
          authority.rootDocument.statementIdByStatementIndex.get(ownerStatementIndex)!==identity.statementId)continue;
        const metadata=constructionInputMetadata(owner,site.argument);
        if(metadata.kind!=="number"||!metadata.authored||metadata.authored.source!==site.authoredSource)continue;
        const arg=authoredConstructionInputArgument(owner,site.argument);
        const span=arg&&exactPhysicalSpan(compiled.spans,owner!,arg.keySpan);
        if(span?.segments.length!==1||span.segments[0]!.from!==site.declarationRange.from||span.segments[0]!.to!==site.declarationRange.to)continue;
        const key=JSON.stringify([receiver.from,referenceRange.to,moduleNumericConstructionInputSlotIdFor(identity.statementId,metadata.parameterKey)]);
        const next={statementIndex:sourceStatementIndex,ownerStatementId:identity.statementId,receiver};
        const prior=inputSlots.get(key);
        if(prior===undefined)inputSlots.set(key,next);
        else if(!prior||prior.statementIndex!==next.statementIndex||prior.ownerStatementId!==next.ownerStatementId||
          prior.receiver.from!==next.receiver.from||prior.receiver.to!==next.receiver.to)inputSlots.set(key,null);
      }
    }
    const slot=inputSlots.get(JSON.stringify([other.from,other.to,other.identity.target.statementId]));
    return !!slot&&slot.statementIndex===statementIndex&&slot.ownerStatementId===target.statementId&&slot.receiver.from===from&&slot.receiver.to===to;
  };
  const hasUnwitnessedOverlap=(from:number,to:number,witnessed:ReadonlySet<string>,statementIndex:number,target:SourceLexicalDeclaration)=>{
    let low=0,high=refs.length;
    while(low<high){const mid=(low+high)>>>1;if(refs[mid]!.from<to)low=mid+1;else high=mid;}
    for(let i=low-1;i>=0&&refEndPrefix[i]!>from;i--){
      const other=refs[i]!;
      if(other.to>from&&!witnessed.has(JSON.stringify([other.from,other.to,occurrenceKey(other)]))&&
        !inputSlotOverlap(other,from,to,statementIndex,target))return true;
    }
    return false;
  };
  const matchesDeclaration = (actual: DslSemanticOccurrence["identity"], target: SourceLexicalDeclaration) => {
    if (actual.kind === "source") return actual.statementId === target.statementId;
    if (actual.kind === "element") return actual.elementId === compiled.statementMap?.elementIdByStatementIndex.get(target.statementIndex);
    if (actual.kind === "typed") return target.kind === "carry"
      ? actual.bindingId === bindingIdForStableStatementId(target.statementId)
      : compiled.bindingAnalysis?.catalog.bindingsById.get(actual.bindingId)?.statementIndex === target.statementIndex;
    if(actual.kind==="recordValue"||actual.kind==="recordType")return actual.statementId===target.statementId&&
      target.kind===(actual.kind==="recordValue"?"recordValue":"recordDefinition");
    if(actual.kind==="modifier")return target.kind==="style"&&actual.statementId===target.statementId;
    if(actual.kind==="module"&&actual.target.kind==="moduleInstance")return target.kind==="moduleInstance"&&actual.target.statementId===target.statementId;
    if(actual.kind==="module"&&actual.target.kind==="moduleDefinition")return target.kind==="moduleDefinition"&&actual.target.statementId===target.statementId&&
      (!actual.target.documentId||actual.target.documentId===compiled.moduleRuntimeContext?.rootDocumentId);
    if (actual.kind !== "module" || actual.target.kind !== "moduleSource" ||
        actual.target.statementId !== target.statementId) return false;
    const owner = ordinaryOwner(compiled, target.statementIndex);
    return !!owner?.module && (!actual.target.documentId ||
      actual.target.documentId === compiled.moduleRuntimeContext?.rootDocumentId);
  };
  const result = new Map<string, PathSite>();
  for (const ref of refs) {
    // A namespace member followed by another witnessed namespace segment
    // is not the terminal; its identity must not be compared as the value.
    if (source.slice(ref.to, ref.to + 2) === "::" && byFrom.has(ref.to + 2)) continue;
    let from = ref.from;
    while (source.slice(from - 2, from) === "::") {
      const prefixes = byTo.get(from - 2);
      from = prefixes?.length ? Math.max(...prefixes.map(prefix => prefix.from)) : from - 2;
      if (!prefixes?.length) break;
    }
    const parsed = readDslReferencePathSegments(source, from, ref.to);
    if (parsed.kind !== "valid" || parsed.end !== ref.to) continue;
    const statementIndex=physicalOwner(from,ref.to);
    if(statementIndex===null)continue;
    const path = { absolute: parsed.absolute, segments: parsed.segments.map(segment => segment.name) };
    const lexical = resolveSourceLexicalPathSegments(namespace, statementIndex, path);
    let target=lexical.lookup.kind==="resolved"?lexical.lookup.declaration:undefined;
    let segments=lexical.segments;
    let indexedTemplate:true|undefined;
    if(!target&&lexical.lookup.kind==="undefined"&&ref.identity.kind==="module"&&ref.identity.target.kind==="moduleSource"){
      const token=parseDslSourceReferenceAt(source,from,compiled.statements[statementIndex]!.documentRange.to,{rolePostfix:true});
      if(token.kind==="valid"&&token.reference.pathRange.end===ref.to&&token.reference.postfix?.[0]?.kind==="index"){
        const proof=resolvedIndexedForGroupTemplatePath(namespace,compiled.statements,statementIndex,path,ref.identity.target.statementId);
        if(proof&&(!ref.identity.target.documentId||ref.identity.target.documentId===compiled.moduleRuntimeContext?.rootDocumentId)){
          target=proof.at(-1);segments=[...proof];indexedTemplate=true;
        }
      }
    }
    if(!target||segments.length!==parsed.segments.length||(!indexedTemplate&&!matchesDeclaration(ref.identity,target)))continue;
    const witnessed = new Set<string>();
    let complete = true;
    for (const [index, segment] of parsed.segments.entries()) {
      const matching = (byFrom.get(segment.start) ?? []).filter(candidate => candidate.to === segment.end &&
        (index + 1 === parsed.segments.length ? occurrenceKey(candidate) === occurrenceKey(ref)
          : matchesDeclaration(candidate.identity, segments[index]!)));
      if (!matching.length) { complete = false; break; }
      for (const occurrence of matching) witnessed.add(JSON.stringify([segment.start, segment.end, occurrenceKey(occurrence)]));
    }
    if (!complete) continue;
    // Some carriers witness both the complete path and its terminal token.
    // Never hide an independent semantic occurrence under a rewritten path.
    witnessed.add(JSON.stringify([from, ref.to, occurrenceKey(ref)]));
    if(hasUnwitnessedOverlap(from,ref.to,witnessed,statementIndex,target))continue;
    const site = { from, end: ref.to, statementIndex, path, target, ...(indexedTemplate?{indexedTemplate}:{}), terminalIdentity: occurrenceKey(ref) };
    result.set(`${site.from}:${site.end}:${site.terminalIdentity}`, site);
  }
  const pointArgumentKeys=new Set(pointArguments.map(site=>JSON.stringify([site.from,site.end,site.target.statementId])));
  // One physical argument gets one proof even when the generic index also
  // witnessed the whole path. Index once, rather than rescan per argument.
  if(pointArgumentKeys.size)for(const [key,existing] of result){
    if(pointArgumentKeys.has(JSON.stringify([existing.from,existing.end,existing.target.statementId])))result.delete(key);
  }
  const pointIdentities=new Set<string>();
  for(const site of pointArguments){
    if(pointIdentities.has(site.terminalIdentity)||pointArgumentKeys.size!==pointArguments.length)return null;
    pointIdentities.add(site.terminalIdentity);result.set(site.terminalIdentity,site);
  }
  return [...result.values()];
};

const movePathResolvesTo=(view:MoveLexicalView,useIndex:number,path:DslReferencePath,target:SourceLexicalDeclaration,indexedTemplate?:true,typedPointArgument?:true)=>{
  const lookup=resolveSourceLexicalPath(view.namespace,useIndex,path,typedPointArgument?{moduleBodyGeometry:true}:{});
  if(lookup.kind==="resolved")return !indexedTemplate&&lookup.declaration.statementId===target.statementId;
  if(!indexedTemplate||lookup.kind!=="undefined")return false;
  return !!resolvedIndexedForGroupTemplatePath(view.namespace,view.statements,useIndex,path,target.statementId);
};

const pathTo = (
  view:MoveLexicalView, useIndex: number, target: SourceLexicalDeclaration,
  moduleId?: string, typedPointArgument?: true,indexedTemplate?:true
): string | null => {
  const namespace=view.namespace,scope=sourceAbsoluteRootScope(namespace,useIndex);
  if(!scope||lexicalOrdinaryOwner(view,useIndex)?.module?.id!==moduleId)return null;
  // A reference provider need not itself be a movable ordinary declaration.
  // Generated collections expose a compiler-owned lexical declaration in
  // their named scope; derive its spelling from that scope, not its physical
  // control-flow parent. The exact resolver still has to accept the path.
  const names=sourceNamedScopePath(view.statements,namespace,indexedTemplate?indexedForGroupTemplateNamedScope(namespace,target):target.scopeId,scope,false);
  if(!names||!sourceDeclarationMatchesPhysicalOwner(target,view.ids.get(target.statementIndex)))return null;
  const parts=[...names,target.name];
  try {
    if(!moduleId){
      const path={absolute:true,segments:parts};
      return movePathResolvesTo(view,useIndex,path,target,indexedTemplate)?formatDslReferencePath(path):null;
    }
    for (let from = parts.length - 1; from >= 0; from -= 1) {
      const path = { absolute: false, segments: parts.slice(from) };
      if(movePathResolvesTo(view,useIndex,path,target,indexedTemplate))return formatDslReferencePath(path);
    }
    if (namespace.namespaceTransition) {
      const path = { absolute: true, segments: parts };
      if(movePathResolvesTo(view,useIndex,path,target,indexedTemplate))return formatDslReferencePath(path);
    }
    // The new scope root is legal only in the already-proven whole point
    // argument. It is not a general fallback for an unproved reference.
    if (typedPointArgument && parts.length === 1) {
      const shadow = resolveSourceLexicalPath(namespace, useIndex, { absolute: false, segments: parts });
      if (shadow.kind === "resolved" && shadow.declaration.kind === "moduleInstance") {
        const path = { absolute: false, moduleBody: true as const, segments: ["module", target.name] };
        const proof = resolveSourceLexicalPath(namespace, useIndex, path, { moduleBodyGeometry: true });
        if (proof.kind === "resolved" && proof.declaration.statementId === target.statementId &&
            proof.declaration.statement.kind === "element" && proof.declaration.statement.category === "point") {
          return formatDslReferencePath(path);
        }
      }
    }
  } catch {
    return null;
  }
  return null;
};

const graphProof = (compiled: CompiledDslDocument, materialized: boolean) => {
  const graph = compiled.typedDependencyGraph;
  const ids = compiled.statementMap?.statementIdByStatementIndex;
  if (!graph || !ids || graph.cycles.length) return null;
  const owner = (endpoint: TypedDependencyEndpoint) => {
    const { statementIndex, ...stable } = endpoint;
    // In a materialized graph the flat runtime endpoints may report zero
    // (no authored root position). Source ownership and execution identity
    // are proved separately by moduleMoveRuntimeMatches.
    if (materialized) return stable.kind === "missing" ? null : stable;
    const statementId = ids.get(statementIndex);
    return statementId ? { statementId, stable } : null;
  };
  const result: string[] = [];
  const activationIdentity=createTypedDependencyActivationIdentity(graph);
  for (const edge of graph.edges) {
    const from = owner(edge.from);
    const to = owner(edge.to);
    if (!from || !to || edge.reason) return null;
    // Physical site coverage is checked separately below; never discard
    // endpoint identity, geometry stage, edge multiplicity or activation.
    result.push(JSON.stringify([edge.kind, from, to, edge.requiredness, activationIdentity(edge.activation)]));
  }
  return result.sort();
};

const moduleMoveRuntimeRefusal = (
  before: CompiledDslDocument,
  next: CompiledDslDocument,
  target: MoveElementSource,
  destinationId: string | null
): "module-execution" | "drawing-gate" | null => {
  const old = before.document, after = next.document, module = target.module;
  const oldPlan = before.moduleMaterialization, newPlan = next.moduleMaterialization;
  if (!old || !after || !oldPlan || !newPlan || !module || !target.runtimeElementIds?.length ||
      oldPlan.rootDocumentId !== newPlan.rootDocumentId || old.elements.length !== after.elements.length || old.elements.some((element, index) =>
        element.id !== after.elements[index]?.id || element.type !== after.elements[index]?.type)) return "module-execution";
  const moved = new Set(target.runtimeElementIds);
  const signature = (table: typeof oldPlan) => table.executionStatements.map(entry => JSON.stringify([
    entry.runtimeElementId, entry.sourceStatementId, entry.type, entry.instancePath, entry.runtimeInstancePath,
    entry.conditionalBranch, (before.statements[target.statementIndex]?.kind !== "namespace" && moved.has(entry.runtimeElementId)) ? null : [entry.parentGroupId, entry.sourceBlockChild],
    table.sourceExecutionPositionByRuntimeElementId.get(entry.runtimeElementId),
    entry.origin?.sourceIdentity, entry.origin?.moduleDefinitionIdentity, entry.origin?.callerModuleDefinitionIdentity
  ]));
  const namespaceSubtree = before.statements[target.statementIndex]?.kind === "namespace";
  const sourceIds = new Set((target.subtreeStatementIndices ?? [target.statementIndex]).flatMap(index => {
    const id = before.statementMap?.statementIdByStatementIndex?.get(index);
    return id ? [id] : [];
  }));
  const resultingEntries = namespaceSubtree ? newPlan.executionStatements.filter(entry =>
    sourceIds.has(entry.sourceStatementId) && entry.origin?.kind === "moduleBody" &&
    entry.origin.sourceDocumentId === newPlan.rootDocumentId && entry.origin.moduleDefinitionStatementId === module.id)
    : moduleRuntimeEntriesForSource(next, target.statementId, module.id);
  const bodyLift = !namespaceSubtree && Boolean(target.subtreeStatementIndices) && destinationId === null;
  if (bodyLift && (oldPlan.executionStatements.some(entry => moved.has(entry.runtimeElementId) && !entry.sourceBlockChild) ||
      resultingEntries.some(entry => entry.sourceBlockChild))) return "module-execution";
  if (resultingEntries.some(entry => {
    const parent = entry.parentGroupId ? newPlan.originByRuntimeElementId.get(entry.parentGroupId) : undefined;
    const movedIndex = next.statementMap?.statementIndexByStatementId?.get(target.statementId);
    const destinationOwner = movedIndex === undefined ? null : ordinaryOwner(next, movedIndex);
    const destinationRuntimeGroup = destinationOwner ? runtimeGroup(next, destinationOwner.groups)?.id ?? null : destinationId;
    return !parent || (destinationRuntimeGroup !== null
      ? parent.kind !== "moduleBody" || parent.sourceStatementId !== destinationRuntimeGroup ||
        parent.sourceDocumentId !== newPlan.rootDocumentId || parent.moduleDefinitionStatementId !== module.id
      : parent.kind !== "moduleInstance" || parent.moduleDefinitionStatementId !== module.id) ||
      JSON.stringify(parent.runtimeInstancePath) !== JSON.stringify(entry.runtimeInstancePath);
  })) return "module-execution";
  if (JSON.stringify(signature(oldPlan)) !== JSON.stringify(signature(newPlan)) ||
      JSON.stringify(oldPlan.instanceBaseGeometrySnapshots) !== JSON.stringify(newPlan.instanceBaseGeometrySnapshots) ||
      JSON.stringify(resultingEntries.map(entry => entry.runtimeElementId)) !==
        JSON.stringify(target.runtimeElementIds)) return "module-execution";
  const beforeStyle = effectiveDrawingModifierRuntimeById(old.elements, old.modifiers);
  const afterStyle = effectiveDrawingModifierRuntimeById(after.elements, after.modifiers);
  const presentation = (item: ReturnType<typeof beforeStyle.get>) => {
    if (!item) return null;
    const properties = Object.entries(item.resolution);
    // The supplier Group can change without changing the bound Style.
    // Conversely, equal present values do not make different declarations
    // equivalent: changing one Style later must still affect the same figure.
    if (properties.some(([, property]) => property.winner && !property.winner.modifierSourceIdentity)) return null;
    const colorRead = item.paintReads.color;
    const mayUsePriorColor = colorRead !== undefined && colorRead.read.kind !== "geometryProperty";
    const preceding = mayUsePriorColor ? item.previousColorPaints ?? [] : [];
    const base = mayUsePriorColor ? item.colorBaseWinner : null;
    if ((base && !base.modifierSourceIdentity) ||
        preceding.some(({ winner }) => winner && !winner.modifierSourceIdentity)) return null;
    // A none result can expose a prior paint or base: compare those
    // suppliers too, still ignoring the owner Group of each Style.
    const priorColor = mayUsePriorColor ? [base?.modifierSourceIdentity ?? null,
      preceding.map(({ cell, winner }) => [cell, winner?.modifierSourceIdentity ?? null])] : null;
    return [item.activity, properties.map(([key, property]) =>
      [key, property.value, property.winner?.modifierSourceIdentity ?? null]), item.scalarSources, item.paintReads, priorColor];
  };
  const subtreeRuntimeIds = target.subtreeStatementIndices?.flatMap(index => {
    const id = before.statementMap?.statementIdByStatementIndex?.get(index);
    return id ? moduleRuntimeEntriesForSource(before, id, module.id).map(entry => entry.runtimeElementId) : [];
  });
  return (subtreeRuntimeIds ?? target.runtimeElementIds).every(id => {
    const oldPresentation = presentation(beforeStyle.get(id));
    const newPresentation = presentation(afterStyle.get(id));
    return oldPresentation && newPresentation && JSON.stringify(oldPresentation) === JSON.stringify(newPresentation);
  }) ? null : "drawing-gate";
};

const inheritedPresentationMatches = (
  old: CompiledDslDocument,
  next: CompiledDslDocument,
  target: MoveElementSource,
  moved: number
) => {
  if (!old.document || !next.document) return false;
  const nextGroups = ordinaryGroups(next, moved);
  if (!nextGroups) return false;
  const oldGroupIds = new Set(target.groups.map(group => group.id));
  const nextGroupIds = new Set(nextGroups.map(group => group.id));
  for (const [compiled, groups, stableGroups] of [
    [old, target.groups, nextGroupIds], [next, nextGroups, oldGroupIds]
  ] as const) {
    for (const group of groups) {
      if (stableGroups.has(group.id) || compiled.namespaceTransition && compiled.statements[group.statementIndex]?.kind === "namespace") continue;
      const data = compiled.document;
      const groupElementId = compiled.statementMap?.elementIdByStatementIndex.get(group.statementIndex);
      const groupElement = data?.elements.find(element => element.id === groupElementId);
      // The runtime ordered evaluation may compute these capabilities. Do
      // not use static booleans to infer equality across a different owner.
      if (!groupElement || ["enabled", "visible"].some(parameter => {
        const key = propertyBindingOccurrenceKey(group.statementIndex, parameter);
        return compiled.propertyBindings?.has(key) || compiled.numericBindings?.has(key);
      })) return false;
    }
  }
  const before = effectiveDrawingModifierRuntimeById(old.document.elements, old.document.modifiers).get(target.elementId);
  const after = effectiveDrawingModifierRuntimeById(next.document.elements, next.document.modifiers).get(target.elementId);
  if (!before || !after ||
      JSON.stringify(before.activity) !== JSON.stringify(after.activity) ||
      before.resolution.visible.value !== after.resolution.visible.value) return false;
  const oldScope = old.sourceLexicalNamespace;
  const newScope = next.sourceLexicalNamespace;
  const oldLayer = oldScope?.layerMembershipsByStatementIndex.get(target.statementIndex);
  const newLayer = newScope?.layerMembershipsByStatementIndex.get(moved);
  if (oldLayer?.explicit !== newLayer?.explicit || (oldLayer?.explicit && oldLayer.layerIdentity !== newLayer?.layerIdentity)) return false;
  const authoredStyleIds = (compiled: CompiledDslDocument, index: number) =>
    compiled.sourceLexicalNamespace?.styleSelectorsByStatementIndex.get(index)?.map(selector => selector.declaration?.statementId ?? null) ?? [];
  return JSON.stringify(authoredStyleIds(old, target.statementIndex)) === JSON.stringify(authoredStyleIds(next, moved));
};

const occurrenceSignature = (item: DslSemanticOccurrence, from: number, to: number) =>
  JSON.stringify([item.kind, occurrenceKey(item), from, to]);

/** Whole indexed Source coverage: compare all non-path sites exactly; for
 * explicitly rewritten paths compare their terminal semantic identity and
 * allow only the namespace segments established by the candidate resolver. */
const occurrencesMatch = (
  before: readonly DslSemanticOccurrence[],
  after: readonly DslSemanticOccurrence[],
  rewritten: readonly PathSite[],
  projected: MoveProjection,
  pointMove?: ModulePointMove
) => {
  const afterSitesByEnd = new Map<string, PathSite[]>();
  const pointArguments = pointMove && modulePointArgumentMoveSites(projected.candidate, pointMove).whole;
  const candidateSites=pathSites(projected.candidate,after,pointArguments);
  if(!candidateSites)return false;
  for (const site of candidateSites) {
    const key = JSON.stringify([site.end, site.terminalIdentity]);
    const candidates = afterSitesByEnd.get(key) ?? [];
    candidates.push(site);
    afterSitesByEnd.set(key, candidates);
  }
  const rewrittenAfter: PathSite[] = [];
  const distinctAfter=new Set<PathSite>();
  for (const old of rewritten) {
    const end = projected.mapOffset(old.end);
    const matches = afterSitesByEnd.get(JSON.stringify([end, old.terminalIdentity]));
    if(matches?.length!==1||distinctAfter.has(matches[0]!))return false;
    distinctAfter.add(matches[0]!);rewrittenAfter.push(matches[0]!);
  }
  const byStart = (sites: readonly PathSite[]) => [...sites].sort((a, b) => a.from - b.from);
  const beforeHidden = byStart(rewritten);
  const afterHidden = byStart(rewrittenAfter);
  const includes = (entry: DslSemanticOccurrence, hidden: readonly PathSite[]) => {
    if (entry.kind !== "reference" || hidden.length === 0 || entry.from < hidden[0]!.from) return true;
    let first = 0;
    let last = hidden.length;
    while (first + 1 < last) {
      const middle = Math.floor((first + last) / 2);
      if (hidden[middle]!.from <= entry.from) first = middle;
      else last = middle;
    }
    return entry.to > hidden[first]!.end;
  };
  const expected = new Set<string>();
  const rewrittenByStart=new Map(rewritten.map((site,index)=>[site.from,{old:site,next:rewrittenAfter[index]!}]));
  for (const entry of before) {
    if (!includes(entry, beforeHidden)) continue;
    const coOwned=entry.kind==="reference"?rewrittenByStart.get(entry.from):undefined;
    // A longer compiler-proved carrier remains an independent occurrence.
    // Its start follows the rewritten receiver, including a necessary
    // delimiter separator; the unchanged suffix retains normal mapping.
    const from=coOwned&&entry.to>coOwned.old.end?coOwned.next.from:projected.mapOffset(entry.from);
    const to = projected.mapOffset(entry.to);
    if (from === null || to === null) return false;
    const signature=occurrenceSignature(entry,from,to);
    if(expected.has(signature))return false;
    expected.add(signature);
  }
  const actual=after.filter(entry=>includes(entry,afterHidden));
  if(expected.size!==actual.length)return false;
  // Consume each expected exact occurrence once; a duplicated actual row
  // cannot compensate for a missing independently resolved reader.
  return actual.every(entry=>expected.delete(occurrenceSignature(entry,entry.from,entry.to)))&&expected.size===0;
};

type MoveProjection=Extract<NonNullable<ReturnType<typeof projectMove>>,{kind:"compiled"}>;

/** Rebase only proven, byte-identical physical source locations. Semantic
 * owner identity is compared separately; a coordinate shift is not a
 * change in the owner. */
const rebaseUntouchedSpan = (
  before: string, after: string, mapOffset: MoveProjection["mapOffset"], { from, to }: DslPhysicalSegment
): DslPhysicalSegment | null => {
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || from >= to || to > before.length) return null;
  const newFrom = mapOffset(from);
  const newTo = mapOffset(to);
  return newFrom !== null && newTo !== null && newFrom >= 0 && newTo <= after.length &&
    newTo - newFrom === to - from && before.slice(from, to) === after.slice(newFrom, newTo)
    ? { from: newFrom, to: newTo } : null;
};

const preservesOutputOwners = (before: CompiledDslDocument, projected: MoveProjection): boolean => {
  const oldData = before.document;
  const newData = projected.candidate.document;
  if (!oldData || !newData) return false;
  const remap = <Output extends { layers: OutputLayerSelector[] }>(outputs: readonly Output[]): Output[] | null => {
    const mapped: Output[] = [];
    for (const output of outputs) {
      const layers: OutputLayerSelector[] = [];
      for (const layer of output.layers) {
        const range = rebaseUntouchedSpan(before.spans.sourceMap.source, projected.candidateSource.normalizedSource,
          projected.mapOffset, { from: layer.sourceSpan.start, to: layer.sourceSpan.end });
        if (!range) return null;
        layers.push({ ...layer, sourceSpan: { start: range.from, end: range.to } });
      }
      mapped.push({ ...output, layers });
    }
    return mapped;
  };
  const prints = remap(oldData.printOutputs);
  const svgs = remap(oldData.svgOutputs);
  return prints !== null && svgs !== null &&
    JSON.stringify([oldData.layouts, prints, svgs]) === JSON.stringify([newData.layouts, newData.printOutputs, newData.svgOutputs]);
};

const diagnosticsForMove = (compiled: CompiledDslDocument) =>
  [...compiled.diagnostics, ...(compiled.bindingIssueDiagnostics ?? [])];

const physicalDiagnostic = (compiled: CompiledDslDocument, diagnostic: DslDiagnostic): DslPhysicalSpan | null => {
  if (diagnostic.physicalSpan) return diagnostic.physicalSpan;
  if (!diagnostic.logicalSpan || diagnostic.statementIndex === undefined) return null;
  const statement = compiled.statements[diagnostic.statementIndex];
  return statement ? exactPhysicalSpan(compiled.spans, statement, diagnostic.logicalSpan) : null;
};

/** Permit an existing diagnostic only outside the affected authored sites,
 * and preserve its owner, exact location, meaning, and related locations. */
const preservesDiagnostics = (
  old: CompiledDslDocument, projected: MoveProjection, affected: ReadonlySet<number>
): boolean => {
  const oldText = old.spans.sourceMap.source;
  const newText = projected.candidateSource.normalizedSource;
  const affectedLines = [...affected].flatMap(index => {
    const info = old.statementMap?.statements[index];
    if (!info) return [];
    // A non-block statement's structural range can be its opening line only.
    // Include its full authored continuation, and keep full container ranges.
    return [{ startLine: info.range.startLine, endLine: Math.max(info.endLine, info.range.endLine) }];
  });
  const oldStarts = lineOffsets(oldText.split("\n"));
  const touchesAffectedSite = (segment: DslPhysicalSegment) => affectedLines.some(range =>
    oldStarts[range.startLine - 1]! < segment.to &&
    (oldStarts[range.endLine] ?? oldText.length) > segment.from);
  const keys = (compiled: CompiledDslDocument, rebase: boolean): string[] | null => {
    const output: string[] = [];
    const spanKey = (span: DslPhysicalSpan | null | undefined) => {
      if (!span || span.sourceRevision !== compiled.spans.sourceMap.sourceRevision || !span.segments.length ||
          (rebase && span.segments.some(touchesAffectedSite))) return null;
      const ranges = span.segments.map(range => rebase
        ? rebaseUntouchedSpan(oldText, newText, projected.mapOffset, range)
        : rebaseUntouchedSpan(newText, newText, offset => offset, range));
      return ranges.every(Boolean) ? ranges : null;
    };
    for (const diagnostic of diagnosticsForMove(compiled)) {
      const physical = physicalDiagnostic(compiled, diagnostic);
      const span = spanKey(physical);
      if (!span) return null;
      const { statementIndex, relatedInformation, navigationTarget } = diagnostic;
      const owner = statementIndex === undefined ? null : compiled.statementMap?.statementIdByStatementIndex?.get(statementIndex);
      if (statementIndex !== undefined && !owner) return null;
      const related = relatedInformation?.map(info => ({
        message: info.message, presentation: info.presentation, span: spanKey(info.physicalSpan)
      }));
      if (related?.some(info => !info.span)) return null;
      const navigation = navigationTarget?.kind === "sourceSpan"
        ? { kind: navigationTarget.kind, span: spanKey(navigationTarget.physicalSpan) }
        : navigationTarget;
      if (navigation?.kind === "sourceSpan" && !navigation.span) return null;
      output.push(JSON.stringify([
        owner, span, diagnostic.severity, diagnostic.code, diagnostic.message, diagnostic.presentation,
        diagnostic.expectedType, diagnostic.actualType, diagnostic.bindingId, diagnostic.elementId,
        diagnostic.propertyKey, diagnostic.origin, diagnostic.exactSpanOnly, diagnostic.isolatedExtractPart,
        related, navigation
      ]));
    }
    return output.sort();
  };
  const before = keys(old, true);
  const after = keys(projected.candidate, false);
  return before !== null && after !== null && before.length === after.length &&
    before.every((key, index) => key === after[index]);
};

export type MoveElementRefusal = "stale" | "collision" | "source-boundary" | "reference" | "drawing-gate" | "module-execution" | "dependent-operation" | "diagnostic";

export type MoveElementRefusalDetail =
  | { kind: "segment-order-proof"; reason: StaticSegmentMoveRefusal; from: number; label: string }
  | { kind: "compound-point-argument" | "point-argument"; from: number; label: string }
  | { kind: "public-point-reference"; from: number };

const prepareMoveElement = (
  source: SourceSnapshot,
  compiled: CompiledDslDocument,
  target: MoveElementSource,
  destinationId: string | null,
  permitSegmentCandidate: boolean,
  onRefusal?: (reason: MoveElementRefusal, detail?: MoveElementRefusalDetail) => void,
  namespaceInsertion?:number
) => {
  const reject = (reason: MoveElementRefusal, detail?: MoveElementRefusalDetail): null => {
    if (detail) onRefusal?.(reason, detail);
    else onRefusal?.(reason);
    return null;
  };
  const current=exactMoveSourceAt(source,compiled,target.statementIndex);
  if(!current||!sameMoveSource(current,target))return reject("stale");
  if(namespaceInsertion!==undefined){
    if(!namespaceMoveInsertionBoundariesForCurrent(compiled,current,destinationId).includes(namespaceInsertion))return reject("source-boundary");
  }else if(!structuralMoveElementDestinations(compiled,current).some(destination=>destination.id===destinationId))return reject("stale");
  // Identical static edges cannot prove the order of an executed root program.
  // The ordinary Source planner deliberately does not simulate ordered execution.
  if (!target.module && compiled.bindingVersions?.requiresExecutionOrdering) return reject("dependent-operation");
  const movedStatements = new Set(target.subtreeStatementIndices ?? [target.statementIndex]);
  if (mayAffectSewingOperand(compiled.statements, new Set([...movedStatements].map(i => compiled.statements[i].name).filter(Boolean)))) {
    return reject("reference");
  }
  const affectedStatements = new Set([...movedStatements, ...target.groups.map(group => group.statementIndex)]);
  for (const edge of compiled.typedDependencyGraph?.edges ?? []) {
    if (movedStatements.has(edge.from.statementIndex)) affectedStatements.add(edge.to.statementIndex);
    if (movedStatements.has(edge.to.statementIndex)) affectedStatements.add(edge.from.statementIndex);
  }
  const affectedOwners = new Set([...(target.subtreeStatementIndices ?? []).flatMap(index => {
    const id = compiled.statementMap?.statementIdByStatementIndex?.get(index);
    return id && target.module ? [id, ...moduleRuntimeEntriesForSource(compiled, id, target.module.id)
      .map(entry => entry.runtimeElementId)] : [];
  }), target.elementId, ...target.groups.flatMap(group => {
    const id = compiled.statementMap?.elementIdByStatementIndex.get(group.statementIndex);
    return id ? [id] : [];
  })]);
  const destinationIndex = destinationId === null ? undefined : compiled.statementMap?.statementIndexByStatementId?.get(destinationId);
  const namespaceBefore = compiled.sourceLexicalNamespace;
  const name = compiled.statements[target.statementIndex]?.name;
  const destinationScopeId = destinationIndex === undefined
    ? target.module ? `module:${target.module.id}` : namespaceBefore?.scopeIndex.rootScopeId
    : [...namespaceBefore?.scopeIndex.scopes.values() ?? []]
      .find(scope => (scope.kind === "group" || compiled.namespaceTransition && scope.kind === "namespace") && scope.openingStatementIndex === destinationIndex)?.id;
  if (!destinationScopeId || !name) return reject("source-boundary");
  const destinationDeclarations = namespaceBefore?.declarationsByScopeAndName.get(destinationScopeId)?.get(name) ?? [];
  if (sourceDeclarationsInNamespace(destinationDeclarations).length > 0) return reject("collision");
  if (destinationIndex !== undefined) {
    for (const index of [destinationIndex, ...(ordinaryOwner(compiled, destinationIndex)?.groups ?? []).map(group => group.statementIndex)]) {
      affectedStatements.add(index);
      const id = compiled.statementMap?.elementIdByStatementIndex.get(index);
      if (id) affectedOwners.add(id);
    }
  }
  if (compiled.typedDependencyGraph?.transformationPlans.some(plan =>
    plan.ownerIds.some(id => affectedOwners.has(id)))) return reject("dependent-operation");
  const before = provedMoveOccurrences(compiled);
  const selectedNamespaceInsertion=namespaceInsertion??followingNamespaceSiblingBoundary(compiled,target,destinationId);
  const provisional = projectMove(source, compiled, target, destinationId, [], true,selectedNamespaceInsertion);
  if(provisional?.kind!=="lexical")return reject("source-boundary");
  const namespace=provisional.view.namespace;
  const movedStatement = compiled.statements[target.statementIndex];
  const pointMove = target.module && destinationId === null && target.groups.length > 0 &&
    movedStatement?.kind === "element" && movedStatement.category === "point" && !authoredFromPoint(movedStatement)
    ? { moduleId: target.module.id, pointId: target.statementId } : undefined;
  const exportSites = pointMove ? modulePointExportMoveSites(compiled, pointMove) : [];
  const argumentSites = pointMove && modulePointArgumentMoveSites(compiled, pointMove);
  if (pointMove && argumentSites) for (const site of argumentSites.compound) {
    const useIndex = provisional.newStatementIndexByOld.get(site.statementIndex);
    const proof = useIndex === undefined ? null
      : resolveSourceLexicalPath(namespace, useIndex, site.basePath, { moduleBodyGeometry: true });
    if (proof?.kind !== "resolved" || proof.declaration.statementId !== pointMove.pointId) {
      return reject("reference", { kind: "compound-point-argument", from: site.from, label: site.label });
    }
  }
  const oldSites = pathSites(compiled, before, argumentSites?.whole);
  if(!oldSites)return reject("reference");
  let rewritesModulePointSite = false;
  const declarationsById = new Map(namespace.allDeclarations.map(declaration => [declaration.statementId, declaration]));
  const rewritten: PathSite[] = [];
  const edits: PhysicalReplacement[] = [];
  for (const site of oldSites) {
    const useIndex = provisional.newStatementIndexByOld.get(site.statementIndex);
    if (useIndex === undefined) return reject("source-boundary");
    const targetDeclaration = declarationsById.get(site.target.statementId);
    if(targetDeclaration&&movePathResolvesTo(provisional.view,useIndex,site.path,targetDeclaration,site.indexedTemplate,site.typedPointArgument))continue;
    if (!targetDeclaration) return reject("reference");
    // Do not re-spell inside a nonordinary producer (Module, transform,
    // generated scope, or output); unproved impacted consumers block the plan.
    const siteStatement = compiled.statements[site.statementIndex];
    const extractPart = target.module && siteStatement?.kind === "element" ? siteStatement.extractPart : undefined;
    if (target.subtreeStatementIndices && (extractPart || siteStatement?.kind === "extract" ||
        siteStatement?.kind === "transformation" || siteStatement?.kind === "moduleExportBlock")) {
      return reject("dependent-operation");
    }
    const authoredUseIndex = extractPart?.declarationIndex ?? site.statementIndex;
    const use = compiled.statements[authoredUseIndex];
    const useOwner = ordinaryOwner(compiled, authoredUseIndex);
    const exportReference = use?.kind === "moduleExportBlock" && site.target.statementId === pointMove?.pointId
      ? { kind: "public-point-reference" as const, from: site.from } : undefined;
    const exportBacking = exportReference &&
      exportSites.some(slot => slot.statementIndex === authoredUseIndex && slot.from === site.from && slot.end === site.end);
    if (!useOwner || useOwner.module?.id !== target.module?.id ||
        (!exportBacking && !site.typedPointArgument &&
          !["element", "typedDeclaration", ...(compiled.namespaceTransition ? ["geometrySet"] : []), ...(target.module ? ["extract"] : [])].includes(use?.kind ?? ""))) return reject("dependent-operation", exportReference);
    if (use?.kind === "extract") {
      const sourceSpan = use.declaration === "extract" ? use.payloadSpans.source : undefined;
      const physical = sourceSpan ? exactPhysicalSpan(compiled.spans, use, sourceSpan) : null;
      const segment = physical?.segments[0];
      if (physical?.segments.length !== 1 || segment?.from !== site.from || segment.to < site.end)
        return reject("dependent-operation");
    }
    const authoredNewIndex = provisional.newStatementIndexByOld.get(authoredUseIndex);
    if (authoredNewIndex === undefined) return reject("source-boundary");
    const text = pathTo(provisional.view, authoredNewIndex, targetDeclaration, target.module?.id, site.typedPointArgument,site.indexedTemplate);
    if (!text) {
      const argument = site.typedPointArgument && argumentSites
        ? argumentSites.whole.find(value => value.terminalIdentity === site.terminalIdentity) : undefined;
      return reject("reference", argument
        ? { kind: "point-argument", from: argument.from, label: argument.label }
        : exportReference);
    }
    rewritesModulePointSite ||= exportBacking || site.typedPointArgument === true;
    affectedStatements.add(site.statementIndex);
    affectedStatements.add(site.target.statementIndex);
    rewritten.push(site);
    // An absolute path directly after an unspaced argument delimiter
    // would produce `key:::Name`, which the grammar cannot distinguish.
    // The separator belongs to this replacement, not the surrounding text.
    const replacement=text.startsWith("::")&&source.normalizedSource[site.from-1]===":"?" "+text:text;
    edits.push({ from: site.from, to: site.end, text:replacement });
  }
  const projected = projectMove(source, compiled, target, destinationId, edits,false,selectedNamespaceInsertion);
  if(projected?.kind!=="compiled")return reject("reference");
  if (!target.module && projected.candidate.bindingVersions?.requiresExecutionOrdering) return reject("dependent-operation");
  const moved = projected.candidate.statementMap?.statementIndexByStatementId?.get(target.statementId);
  if (moved === undefined) return reject("source-boundary");
  const runtimeRefusal = target.module
    ? moduleMoveRuntimeRefusal(compiled, projected.candidate, target, destinationId)
    : inheritedPresentationMatches(compiled, projected.candidate, target, moved) ? null : "drawing-gate";
  // All admitted drawables use the shared compiler/native order proof. The
  // authored-from lane is enabled only at a canonical static namespace boundary.
  const adjacentFrom = authoredFromLineOrPath(compiled.statements[target.statementIndex]);
  const fromMove=authoredFromNamespaceMove(compiled,target,destinationId);
  const segmentCandidate = (!adjacentFrom||fromMove) && permitSegmentCandidate && (runtimeRefusal === "module-execution" || fromMove && runtimeRefusal === null) &&
      target.module && destinationId !== null && target.runtimeElementIds && !target.subtreeStatementIndices
    ? proveStaticSiblingSegmentMovePreconditions(compiled, projected.candidate, {
        statementId: target.statementId, destinationId, moduleId: target.module.id, movedRuntimeIds: target.runtimeElementIds
      }) : undefined;
  const runtimeProofRequired = segmentCandidate?.kind === "requires-runtime-proof" ? segmentCandidate : undefined;
  if (runtimeRefusal && !runtimeProofRequired) {
    const authored = compiled.statements[target.statementIndex];
    return reject(runtimeRefusal, segmentCandidate?.kind === "rejected" && authored?.name ? {
      kind: "segment-order-proof", reason: segmentCandidate.reason,
      from: authored.documentRange.from, label: authored.name
    } : undefined);
  }
  if (target.subtreeStatementIndices || adjacentFrom || fromMove) {
    const layer = (document: CompiledDslDocument, index: number) => {
      const memberships = document.sourceLexicalNamespace?.layerMembershipsByStatementIndex;
      const owners = ordinaryOwner(document,index);
      if (!memberships || !owners) return undefined;
      for (const item of [index, ...owners.groups.map(group => group.statementIndex).reverse()]) {
        const membership = memberships.get(item);
        if (membership?.explicit) return membership.layerIdentity;
      }
      return null;
    };
    for (const index of target.subtreeStatementIndices ?? [target.statementIndex]) {
      const nextIndex = projected.newStatementIndexByOld.get(index);
      const oldLayer = layer(compiled,index);
      if (nextIndex === undefined || oldLayer === undefined ||
          oldLayer !== layer(projected.candidate,nextIndex)) return reject("drawing-gate");
    }
  }
  // The newly admitted public/typed point move must not change its Layer.
  // Check authored identities too: an unmaterialized Module Layer must not
  // be mistaken for an equal default in the host presentation projection.
  if (rewritesModulePointSite) {
    const prior = compiled.sourceLexicalNamespace?.layerMembershipsByStatementIndex;
    const current = projected.candidate.sourceLexicalNamespace?.layerMembershipsByStatementIndex;
    const priorPoint = prior?.get(target.statementIndex);
    const nextPoint = current?.get(moved);
    if (!priorPoint || !nextPoint || priorPoint.explicit !== nextPoint.explicit ||
        (priorPoint.explicit ? priorPoint.layerIdentity !== nextPoint.layerIdentity
          : target.groups.some(group => prior?.get(group.statementIndex)?.explicit))) return reject("drawing-gate");
  }
  const oldGraph = graphProof(compiled, Boolean(target.module));
  const newGraph = graphProof(projected.candidate, Boolean(target.module));
  // The narrow segment evidence matches every dependency and its concrete
  // transformation producer by stable identity. The ordinary order-sensitive
  // graph must still match for every other move.
  if (!runtimeProofRequired && (!oldGraph || !newGraph || oldGraph.length !== newGraph.length ||
      oldGraph.some((edge, index) => edge !== newGraph[index]))) return reject("dependent-operation");
  if (!preservesGeometrySetSelections(compiled.sourceLexicalNamespace, projected.candidate.sourceLexicalNamespace)) return reject("dependent-operation");
  if (!preservesOutputOwners(compiled, projected)) return reject("dependent-operation");
  if (!preservesDiagnostics(compiled, projected, affectedStatements)) return reject("diagnostic");
  if (pointMove) {
    const projectedExports = modulePointExportMoveSites(projected.candidate, pointMove);
    const changedExport = exportSites.find((site, index) => site.identity !== projectedExports[index]?.identity);
    if (changedExport || exportSites.length !== projectedExports.length) {
      return reject("reference", changedExport && { kind: "public-point-reference", from: changedExport.from });
    }
  }
  const after = provedMoveOccurrences(projected.candidate);
  return occurrencesMatch(before, after, rewritten, projected, pointMove)
    ? { projected, runtimeProofRequired } : reject("reference");
};

export const planMoveElementReferenceProof = (
  source: SourceSnapshot,
  compiled: CompiledDslDocument,
  target: MoveElementSource,
  destinationId: string | null,
  onRefusal?: (reason: MoveElementRefusal, detail?: MoveElementRefusalDetail) => void
) => {
  if(!namespaceSubtreeMove(compiled,target)&&!authoredFromNamespaceMove(compiled,target,destinationId))return prepareMoveElement(source,compiled,target,destinationId,false,onRefusal)?.projected??null;
  const current=exactMoveSourceAt(source,compiled,target.statementIndex);
  if(!current||!sameMoveSource(current,target)){onRefusal?.("stale");return null;}
  // Stable destination ID plus the exact current Source deterministically
  // selects the same proven boundary during candidate presentation and commit.
  const positions=namespaceExecutionOrderCandidateBoundaries(compiled,current,destinationId);
  let firstRefusal:{reason:MoveElementRefusal;detail?:MoveElementRefusalDetail}|undefined;
  for(const position of positions){
    const plan=prepareMoveElement(source,compiled,current,destinationId,false,(reason,detail)=>{firstRefusal??={reason,detail};},position)?.projected;
    if(plan)return plan;
  }
  onRefusal?.(firstRefusal?.reason??"source-boundary",firstRefusal?.detail);
  return null;
};

/** Internal explicit placement proof used to compare lexical movement with
 * unchanged executable order. The command continues to use its admitted
 * destinations until the registered presentation/output coverage is ready. */
export const prepareNamespaceMoveAtBoundary=(
  source:SourceSnapshot,compiled:CompiledDslDocument,target:MoveElementSource,destinationId:string|null,insertion:number,
  onRefusal?:(reason:MoveElementRefusal,detail?:MoveElementRefusalDetail)=>void
)=>prepareMoveElement(source,compiled,target,destinationId,false,onRefusal,insertion)?.projected??null;

/** A candidate that still needs native runtime, presentation, output, and
 * freshness evidence. It is not a plan that permits applying the edit. */
export const prepareStaticSegmentOrderChange = (
  source: SourceSnapshot, compiled: CompiledDslDocument, target: MoveElementSource, destinationId: string,
  onRefusal?: (reason: MoveElementRefusal, detail?: MoveElementRefusalDetail) => void
) => {
  const declaration = compiled.statements[target.statementIndex];
  const fromMove=authoredFromNamespaceMove(compiled,target,destinationId);
  if (!target.module||declaration?.kind!=="element"||declaration.extractPart||declaration.opensBlock||
    (!fromMove&&(declaration.type!=="line"||declaration.construction!=="segment")))return null;
  if(!fromMove){
    const candidate=prepareMoveElement(source,compiled,target,destinationId,true,onRefusal);
    return candidate?.runtimeProofRequired?{...candidate.projected,preconditions:candidate.runtimeProofRequired}:null;
  }
  const moving=compiled.statementMap?.statements[target.statementIndex];
  if(!moving)return null;
  const distance=(line:number)=>line<moving.line-1?moving.line-1-line:line-moving.endLine;
  const positions=[...namespaceMoveInsertionBoundariesForCurrent(compiled,target,destinationId)].sort((a,b)=>distance(a)-distance(b)||a-b);
  let firstRefusal:{reason:MoveElementRefusal;detail?:MoveElementRefusalDetail}|undefined;
  for(const position of positions){
    const candidate=prepareMoveElement(source,compiled,target,destinationId,true,(reason,detail)=>{firstRefusal??={reason,detail};},position);
    if(candidate?.runtimeProofRequired)return {...candidate.projected,preconditions:candidate.runtimeProofRequired};
  }
  onRefusal?.(firstRefusal?.reason??"source-boundary",firstRefusal?.detail);
  return null;
};
