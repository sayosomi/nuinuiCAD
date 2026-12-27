import {
  physicalToLogicalOffset,
  authoredReferenceSlotOwnerFor, createAuthoredRuntimeSourceOccurrencesLookup,
  createExactAuthoredRuntimeSourceOccurrenceLookup, staticModuleOccurrencesFor,
  referencePickStatementIdentityAt,
  type CompiledDslDocument,
  type DslReferencePickTarget,
  type SourceSnapshot
} from "@nuinuicad/nui-language";

import {retainedDraftSlotRoster} from "./referencePickDraftExecution";
import type { MultiDocumentImportGraph } from "@nuinuicad/nui-language/workspace";

export const sameSavedCandidateSources = (current: CompiledDslDocument, pinned: CompiledDslDocument): boolean => {
  const currentContext = current.moduleRuntimeContext;
  const pinnedContext = pinned.moduleRuntimeContext;
  if (!currentContext && !pinnedContext) return true;
  if (!currentContext?.valid || !pinnedContext?.valid ||
      currentContext.rootDocumentId !== pinnedContext.rootDocumentId) return false;
  const currentFingerprints = currentContext.graph.dependencyFingerprints;
  const pinnedFingerprints = pinnedContext.graph.dependencyFingerprints;
  return currentFingerprints.size === pinnedFingerprints.size &&
    [...pinnedFingerprints].every(([documentId, fingerprint]) => currentFingerprints.get(documentId) === fingerprint);
};


/** Host-only evidence for a private recovery graph. The original root may be
 * parser-invalid, but every saved dependency and import directive must be
 * the same compiler-owned artifact; no ordinary Canvas continuity is relaxed. */
export type TemporaryExtractGraphEvidence = {
  originalGraph: MultiDocumentImportGraph<unknown>;
  candidateGraph: MultiDocumentImportGraph<unknown>;
  /** Exact full authoring compile when the private candidate has another
   * canonical typed hole. Never serialized as an ordinary Canvas frame. */
  authoredCandidate?:CompiledDslDocument;
};
const samePrivateExtractSavedGraph = (current: CompiledDslDocument, candidate: CompiledDslDocument,
  evidence: TemporaryExtractGraphEvidence): boolean => {
  const { originalGraph: original, candidateGraph: next } = evidence;
  if (!next.valid || original.diagnostics.length || original.rootDocumentId !== next.rootDocumentId ||
    current.spans.sourceMap.source !== original.rootSource.normalizedSource ||
    current.spans.sourceMap.sourceRevision !== original.rootSource.sourceRevision ||
    candidate.moduleRuntimeContext?.graph !== next ||
    candidate.spans.sourceMap.source !== next.rootSource.normalizedSource ||
    candidate.spans.sourceMap.sourceRevision !== next.rootSource.sourceRevision ||
    original.dependencyFingerprints.size !== next.dependencyFingerprints.size ||
    original.nodes.size !== next.nodes.size || original.edges.length !== next.edges.length) return false;
  const before = original.nodes.get(original.rootDocumentId)?.artifact;
  const after = next.nodes.get(next.rootDocumentId)?.artifact;
  if (!before || !after || before.source !== original.rootSource || after.source !== next.rootSource ||
    before.statementIdByStatementIndex.size !== after.statementIdByStatementIndex.size ||
    [...before.statementIdByStatementIndex].some(([index, id]) =>
      after.statementIdByStatementIndex.get(index) !== id ||
      current.statementMap?.statementIdByStatementIndex?.get(index) !== id ||
      candidate.statementMap?.statementIdByStatementIndex?.get(index) !== id)) return false;
  for (const [id, fingerprint] of original.dependencyFingerprints) {
    const old = original.nodes.get(id)?.artifact.source, saved = next.nodes.get(id)?.artifact.source;
    if (!old || old.kind !== "dependency-saved" || !saved || saved.kind !== "dependency-saved" ||
      old.documentId !== saved.documentId || old.savedSourceFingerprint !== saved.savedSourceFingerprint ||
      old.normalizedSource !== saved.normalizedSource ||
      next.dependencyFingerprints.get(id) !== fingerprint) return false;
  }
  const key = (edge: MultiDocumentImportGraph<unknown>["edges"][number]) =>
    JSON.stringify([edge.importerDocumentId, edge.importIdentity.localIdentity, edge.importPath, edge.alias, edge.targetDocumentId]);
  const keys = new Set(original.edges.filter(e => e.status === "resolved").map(key));
  return keys.size === original.edges.length && new Set(next.edges.map(key)).size === keys.size &&
    next.edges.every(e => e.status === "resolved" && keys.has(key(e)));
};


/** Only a parser-owned, empty right boundary can receive Pick's temporary end.
 * This proof is intentionally separate from ordinary saved Canvas reanchoring. */
export const isEmptyExtractRightBoundary = (compiled: CompiledDslDocument, target: DslReferencePickTarget): boolean => {
  const head = compiled.statements[target.sourceAnchor.statementIndex];
  const map = compiled.spans.sourceMap;
  const logical = map.statements.find(s => s.range.from === head?.documentRange.from && s.range.to === head.documentRange.to);
  if (head?.kind !== "extract" || !logical || target.range.from !== target.range.to ||
    target.sourceAnchor.sourceRevision !== map.sourceRevision) return false;
  const offset = physicalToLogicalOffset(map, logical, target.range.from);
  return head.parts.filter(p => p.kind === "interval" && p.right === "" && p.rightSpan.start === offset && p.rightSpan.end === offset).length === 1;
};

const identityFreeStatementKinds = new Set(["version", "blockEnd", "blockElse"]);

const statementIdentityIsAbsentAt = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  inverseIndexes: ReadonlySet<number>
): boolean => referencePickStatementIdentityAt(compiled, statementIndex) === null &&
  !compiled.statementMap?.statementIdByStatementIndex?.has(statementIndex) &&
  !inverseIndexes.has(statementIndex);

const sameEnclosingStatement = (
  before: CompiledDslDocument["statements"][number],
  after: CompiledDslDocument["statements"][number]
): boolean => before.enclosing === null
  ? after.enclosing === null
  : after.enclosing !== null && before.enclosing.statementIndex === after.enclosing.statementIndex &&
    before.enclosing.branch === after.enclosing.branch;

// Extract-part statements share their Extract declaration's authored scope.
const extractFieldScopeFor = (compiled: CompiledDslDocument, index: number, stableControl = false) => {
  const statement = compiled.statements[index];
  if (!statement) return null;
  const authored = statement.kind === "element" && statement.extractPart
    ? compiled.statements[statement.extractPart.declarationIndex] : statement;
  if (!authored || (statement.kind === "element" && statement.extractPart && authored.kind !== "extract")) return null;
  return authoredReferenceSlotOwnerFor(compiled.statements, authored, stableControl);
};

const pathKey = (sourcePath: readonly string[], runtimePath: readonly string[]) =>
  JSON.stringify([sourcePath, runtimePath]);

/** Module declarations own a roster of runtime elements, not a direct root
 * element-map entry. Check both the compiler's exact roster and an independent
 * authored static-call census; an empty/partial/foreign roster proves nothing
 * about a target call. The lookup is private to this completed candidate. */
const moduleExtractOccurrenceLookup = (compiled: CompiledDslDocument) => {
  const context = compiled.moduleRuntimeContext;
  if (!context?.valid || !compiled.statementMap || !compiled.moduleMaterialization) return null;
  const occurrences = createAuthoredRuntimeSourceOccurrencesLookup({ ...compiled, statementMap: compiled.statementMap });
  const directRootIndexes = new Set([...compiled.statementMap.byElementId.values()].map(info=>info.statementIndex));
  const callsByDefinition = new Map<string, ReturnType<typeof staticModuleOccurrencesFor>>();
  const callsFor = (definitionIndex: number) => {
    const definitionId = referencePickStatementIdentityAt(compiled, definitionIndex);
    if (!definitionId) return null;
    let calls = callsByDefinition.get(definitionId);
    if (!calls) {
      calls = staticModuleOccurrencesFor(context, { documentId: context.rootDocumentId, localIdentity: definitionId });
      callsByDefinition.set(definitionId, calls);
    }
    return calls;
  };
  const rowsFor = (index: number, definitionIndex: number) => {
    const calls = callsFor(definitionIndex);
    const rows = occurrences(index, context.rootDocumentId);
    const id = referencePickStatementIdentityAt(compiled, index);
    if (!calls || !rows || !id || rows.length !== calls.length ||
        compiled.statementMap!.elementIdByStatementIndex.has(index) ||
        compiled.statementMap!.byElementId.has(id) || directRootIndexes.has(index)) return null;
    const expected = new Set(calls.map(call => pathKey(call.sourceInstancePath, call.runtimeInstancePath)));
    if (expected.size !== calls.length) return null;
    for (const row of rows) {
      if (row.owner.kind !== "moduleBody" || row.owner.sourceDocumentId !== context.rootDocumentId ||
          row.owner.sourceStatementId !== id || row.owner.sourceStatementIndex !== index ||
          !expected.delete(pathKey(row.sourceInstancePath, row.runtimeInstancePath))) return null;
    }
    return expected.size === 0 ? rows : null;
  };
  return { callsFor, rowsFor };
};

export const proveTemporarilyCompletedExtract = ({ target, currentCompiled: current, canvasSnapshot: snapshot, graphEvidence }: {
  target: DslReferencePickTarget;
  currentCompiled: CompiledDslDocument;
  canvasSnapshot: { source: SourceSnapshot; compiled: CompiledDslDocument };
  graphEvidence?: TemporaryExtractGraphEvidence;
}): DslReferencePickTarget | null => {
  const execution=snapshot.compiled;
  const candidate=graphEvidence?.authoredCandidate??execution;
  const draft=candidate!==execution?candidate.unassignedReferenceDraft:undefined;
  const original = current.spans.sourceMap;
  if(candidate!==execution&&(!draft||candidate.document!==null||draft.compiled!==execution||!execution.document||
      !candidate.graphUnassignedReferenceTargets?.size||!draft.excludedStatementIds.size||
      execution.moduleRuntimeContext?.graph.rootSource!==candidate.moduleRuntimeContext?.graph.rootSource||
      !execution.moduleRuntimeContext?.graph.valid||
      execution.moduleRuntimeContext.rootDocumentId!==candidate.moduleRuntimeContext?.rootDocumentId||
      execution.moduleRuntimeContext.graph.dependencyFingerprints.size!==candidate.moduleRuntimeContext.graph.dependencyFingerprints.size||
      [...candidate.moduleRuntimeContext.graph.dependencyFingerprints].some(([id,fingerprint])=>
        execution.moduleRuntimeContext?.graph.dependencyFingerprints.get(id)!==fingerprint)))return null;
  if (graphEvidence ? !samePrivateExtractSavedGraph(current, candidate, graphEvidence) : !sameSavedCandidateSources(current, candidate)) return null;
  const { from, to } = target.range;
  if (!isEmptyExtractRightBoundary(current, target) || !execution.document ||
    snapshot.source.sourceRevision !== original.sourceRevision + 1 ||
    candidate.spans.sourceMap.sourceRevision !== snapshot.source.sourceRevision ||
    candidate.statementMap?.sourceRevision !== snapshot.source.sourceRevision ||
    current.statementMap?.sourceRevision !== original.sourceRevision ||
    snapshot.source.normalizedSource !== original.source.slice(0, from) + "end" + original.source.slice(to) ||
    candidate.spans.sourceMap.source !== snapshot.source.normalizedSource ||
    current.statements.length !== candidate.statements.length) return null;
  const headIndex = target.sourceAnchor.statementIndex;
  const head = current.statements[headIndex];
  const completed = candidate.statements[headIndex];
  if (head?.kind !== "extract" || completed?.kind !== "extract" ||
    referencePickStatementIdentityAt(current, headIndex) !== target.sourceAnchor.statementId ||
    current.sourceLexicalNamespace?.scopeIndex.scopeOfStatement.get(headIndex) !== target.sourceAnchor.scopeId ||
    head.parts.length !== completed.parts.length) return null;
  const moduleLookup = draft?undefined:moduleExtractOccurrenceLookup(candidate);
  const headScope = extractFieldScopeFor(candidate, headIndex);
  if (!draft&&headScope?.kind === "module") {
    const calls = moduleLookup?.callsFor(headScope.definitionIndex);
    if (!calls?.some(call => call.rootScope === "example")) return null;
  }
  const seen = new Set<string>();
  const parts = new Set<number>();
  const currentInverseIndexes = new Set(current.statementMap?.statementIndexByStatementId?.values() ?? []);
  const candidateInverseIndexes = new Set(candidate.statementMap?.statementIndexByStatementId?.values() ?? []);
  const candidateElementCounts=new Map<string,number>();
  for(const id of candidate.statementMap?.elementIdByStatementIndex.values()??[])
    candidateElementCounts.set(id,(candidateElementCounts.get(id)??0)+1);
  for (const [index, before] of current.statements.entries()) {
    const after = candidate.statements[index]!;
    const id = referencePickStatementIdentityAt(current, index);
    const nextId = referencePickStatementIdentityAt(candidate, index);
    if (before.kind !== after.kind || !sameEnclosingStatement(before, after) ||
      ('name' in before && before.name !== ('name' in after ? after.name : undefined))) return null;
    if (identityFreeStatementKinds.has(before.kind)) {
      if (!statementIdentityIsAbsentAt(current, index, currentInverseIndexes) ||
        !statementIdentityIsAbsentAt(candidate, index, candidateInverseIndexes)) return null;
    } else {
      if (!id || id !== nextId || seen.has(id) ||
        current.statementMap?.statementIdByStatementIndex?.get(index) !== id ||
        current.statementMap?.statementIndexByStatementId?.get(id) !== index ||
        candidate.statementMap?.statementIdByStatementIndex?.get(index) !== id ||
        candidate.statementMap?.statementIndexByStatementId?.get(id) !== index) return null;
      seen.add(id);
    }
    const oldScope = current.sourceLexicalNamespace?.scopeIndex.scopeOfStatement.get(index);
    const newScope = candidate.sourceLexicalNamespace?.scopeIndex.scopeOfStatement.get(index);
    const oldScopeInfo = oldScope && current.sourceLexicalNamespace?.scopeIndex.scopes.get(oldScope);
    const newScopeInfo = newScope && candidate.sourceLexicalNamespace?.scopeIndex.scopes.get(newScope);
    if (!oldScope || oldScope !== newScope || !oldScopeInfo || !newScopeInfo ||
      oldScopeInfo.kind !== newScopeInfo.kind || oldScopeInfo.parentId !== newScopeInfo.parentId) return null;
    let alias = false;
    if (before.kind === 'element' && after.kind === 'element') {
      const elementId = current.statementMap!.elementIdByStatementIndex.get(index);
      const nextElementId = candidate.statementMap!.elementIdByStatementIndex.get(index);
      // Syntax-error drafts intentionally have no runtime element map. Their
      // non-null reconciler identity above must become the candidate element ID.
      const draftRuntimeMap = current.document === null && current.statementMap!.elementIdByStatementIndex.size === 0 &&
        current.statementMap!.byElementId.size === 0;
      const scope = extractFieldScopeFor(candidate, index, true);
      if (scope?.kind === "module") {
        if (elementId !== undefined || nextElementId !== undefined || !id || !draftRuntimeMap ||
            (!draft&&!moduleLookup?.rowsFor(index, scope.definitionIndex))) return null;
      } else if (!(draft&&id&&draft.excludedStatementIds.has(id)&&nextElementId===undefined) && (!nextElementId || nextElementId !== id ||
        (!draftRuntimeMap && (elementId !== nextElementId || current.statementMap!.byElementId.get(nextElementId)?.statementIndex !== index)) ||
        candidate.statementMap!.byElementId.get(nextElementId)?.statementIndex !== index ||
        candidateElementCounts.get(nextElementId) !== 1)) return null;
      if (before.type !== after.type || before.category !== after.category ||
        JSON.stringify(before.extractPart) !== JSON.stringify(after.extractPart)) return null;
      if (before.extractPart?.declarationIndex === headIndex) {
        const part = before.extractPart.partIndex;
        if (parts.has(part) || !Number.isInteger(part) || part < 0 || part >= head.parts.length ||
          before.name !== head.parts[part]!.name || before.enclosing?.statementIndex !== headIndex ||
          after.enclosing?.statementIndex !== headIndex || before.type !== 'materializedPath' || before.category !== 'path') return null;
        parts.add(part);
        alias = true;
      }
    }
    const a = before.documentRange, b = after.documentRange;
    if (a.sourceRevision !== original.sourceRevision || b.sourceRevision !== snapshot.source.sourceRevision ||
      before.sourceRevision !== a.sourceRevision || after.sourceRevision !== b.sourceRevision) return null;
    const oldText = original.source.slice(a.from, a.to), newText = snapshot.source.normalizedSource.slice(b.from, b.to);
    if (index === headIndex || alias) {
      if (a.from !== head.documentRange.from || a.to !== head.documentRange.to ||
        b.from !== completed.documentRange.from || b.to !== completed.documentRange.to ||
        newText !== oldText.slice(0, from - a.from) + 'end' + oldText.slice(to - a.from)) return null;
    } else if (oldText !== newText || b.from !== a.from + (a.from >= to ? 3 : 0) || b.to !== a.to + (a.to > to ? 3 : 0)) return null;
  }
  if (parts.size !== head.parts.length) return null;
  if(!draft)return { ...target, sourceAnchor: { ...target.sourceAnchor, sourceRevision: snapshot.source.sourceRevision } };
  // The canonical draft owns execution-only omissions. Remap only through
  // the bidirectional authored stable ID; a shifted positional index is not
  // evidence. Every retained ID must still describe the same source range.
  const authoredMap=candidate.statementMap!,execMap=execution.statementMap;
  if(!execMap?.statementIndexByStatementId||!execMap.statementIdByStatementIndex||
     execMap.sourceRevision!==authoredMap.sourceRevision||execution.spans.sourceMap.source!==snapshot.source.normalizedSource)return null;
  for(const [index,id] of authoredMap.statementIdByStatementIndex??[]){
    const mapped=execMap.statementIndexByStatementId.get(id);
    if(draft.excludedStatementIds.has(id)){if(mapped!==undefined)return null;continue;}
    if(mapped===undefined||execMap.statementIdByStatementIndex.get(mapped)!==id)return null;
    const before=candidate.statements[index],after=execution.statements[mapped];
    if(!before||!after||before.kind!==after.kind||before.documentRange.from!==after.documentRange.from||
       before.documentRange.to!==after.documentRange.to||
       ("name" in before&&before.name!==("name" in after?after.name:undefined))||
       candidate.sourceLexicalNamespace?.scopeIndex.scopeOfStatement.get(index)!==
         execution.sourceLexicalNamespace?.scopeIndex.scopeOfStatement.get(mapped))return null;
  }
  for(const [index,id] of execMap.statementIdByStatementIndex){
    const originalIndex=authoredMap.statementIndexByStatementId?.get(id);
    if(originalIndex===undefined||authoredMap.statementIdByStatementIndex?.get(originalIndex)!==id||
      execMap.statementIndexByStatementId.get(id)!==index||draft.excludedStatementIds.has(id))return null;
  }
  const execIndex=execMap.statementIndexByStatementId.get(target.sourceAnchor.statementId);
  if(execIndex===undefined||execution.statements[execIndex]?.kind!=="extract")return null;
  const execScope=execution.sourceLexicalNamespace?.scopeIndex.scopeOfStatement.get(execIndex);
  if(!execScope)return null;
  const execTarget={...target,sourceAnchor:{...target.sourceAnchor,statementIndex:execIndex,
    sourceOrderIndex:execIndex,scopeId:execScope,sourceRevision:snapshot.source.sourceRevision}};
  return temporaryExtractCandidateAuthority(execution,execTarget)?execTarget:null;
};

/** Prove that the selected authored edit retained the same independent
 * canonical draft. Compare the existing typed slot roster, omitted owner
 * identities and diagnostic facts, not a repaired/evaluated whole drawing. */
export const proveTemporaryExtractResidualCompletion=(
  before:CompiledDslDocument,after:CompiledDslDocument,edit:{range:{from:number;to:number};replacement:string}
):boolean=>{
  const old=before.unassignedReferenceDraft,next=after.unassignedReferenceDraft;
  const original=before.moduleRuntimeContext?.graph,candidate=after.moduleRuntimeContext?.graph;
  if(!old||!next||!original||!candidate||!samePrivateExtractSavedGraph(before,after,{originalGraph:original,candidateGraph:candidate})||
    before.document!==null||after.document!==null||!old.compiled.document||!next.compiled.document||
    edit.range.to-edit.range.from!==3||original.rootSource.normalizedSource.slice(edit.range.from,edit.range.to)!=="end"||
    candidate.rootSource.normalizedSource!==original.rootSource.normalizedSource.slice(0,edit.range.from)+edit.replacement+
      original.rootSource.normalizedSource.slice(edit.range.to)||
    old.excludedStatementIds.size!==next.excludedStatementIds.size||[...old.excludedStatementIds].some(id=>!next.excludedStatementIds.has(id)))return false;
  const retained=retainedDraftSlotRoster(before,edit),actual=retainedDraftSlotRoster(after);
  if(!retained.length||new Set(retained).size!==retained.length||JSON.stringify(retained)!==JSON.stringify(actual))return false;
  // The physical source of every independent diagnostic remains identical.
  // Only offsets after the literal replacement can move.
  const shift=edit.replacement.length-3;
  const diagnostics=(doc:CompiledDslDocument,sourceSide:boolean,entries:readonly import("@nuinuicad/nui-language").DslDiagnostic[])=>{
    const rows:string[]=[];
    for(const diagnostic of entries){
      const owner=diagnostic.statementIndex===undefined?undefined:doc.statementMap?.statementIdByStatementIndex?.get(diagnostic.statementIndex);
      const statement=diagnostic.statementIndex===undefined?undefined:doc.statements[diagnostic.statementIndex];
      if(!owner||!statement||sourceSide&&statement.documentRange.from<edit.range.to&&statement.documentRange.to>edit.range.from)return null;
      const physical=diagnostic.physicalSpan;
      if(physical&&physical.segments.some(segment=>sourceSide&&segment.from<edit.range.to&&segment.to>edit.range.from))return null;
      const {statementIndex,sourceRevision,physicalSpan,...fact}=diagnostic;
      void statementIndex;void sourceRevision;void physicalSpan;
      rows.push(JSON.stringify([owner,fact,physical?.segments.map(segment=>sourceSide&&segment.from>=edit.range.to?
        {from:segment.from+shift,to:segment.to+shift}:segment)]));
    }
    return rows.sort();
  };
  const oldFacts=diagnostics(before,true,[...before.diagnostics,...before.bindingIssueDiagnostics??[]]);
  const newFacts=diagnostics(after,false,[...after.diagnostics,...after.bindingIssueDiagnostics??[]]);
  const oldWithheld=diagnostics(before,true,old.withheldSourceDiagnostics??[]);
  const newWithheld=diagnostics(after,false,next.withheldSourceDiagnostics??[]);
  return !!oldFacts&&!!newFacts&&!!oldWithheld&&!!newWithheld&&
    JSON.stringify(oldFacts)===JSON.stringify(newFacts)&&JSON.stringify(oldWithheld)===JSON.stringify(newWithheld);
};

/** Exact candidate authority for the completed private snapshot. All parts in
 * all proved calls seed the typed reverse closure. The original Source is
 * still the edit authority; a generated body must never be admitted because
 * of the same-spelled name in a different call. */
export const temporaryExtractCandidateAuthority = (compiled: CompiledDslDocument, target: DslReferencePickTarget) => {
  if (!compiled.statementMap || !compiled.typedDependencyGraph ||
      compiled.statementMap.sourceRevision!==target.sourceAnchor.sourceRevision||
      referencePickStatementIdentityAt(compiled,target.sourceAnchor.statementIndex)!==target.sourceAnchor.statementId||
      compiled.sourceLexicalNamespace?.scopeIndex.scopeOfStatement.get(target.sourceAnchor.statementIndex)!==target.sourceAnchor.scopeId) return null;
  const head = compiled.statements[target.sourceAnchor.statementIndex];
  if (head?.kind !== "extract") return null;
  const scope = extractFieldScopeFor(compiled, target.sourceAnchor.statementIndex);
  const lookup = moduleExtractOccurrenceLookup(compiled);
  const calls = scope?.kind === "module" ? lookup?.callsFor(scope.definitionIndex) : undefined;
  if (scope?.kind === "module" && !calls?.some(call => call.rootScope === "example")) return null;
  const reached = new Set<string>();
  const seenParts = new Set<number>();
  for (const [index, statement] of compiled.statements.entries()) {
    if (statement.kind !== "element" || statement.extractPart?.declarationIndex !== target.sourceAnchor.statementIndex) continue;
    const part = statement.extractPart.partIndex;
    if (seenParts.has(part)) return null;
    seenParts.add(part);
    if (scope?.kind === "module") {
      const rows = lookup?.rowsFor(index, scope.definitionIndex);
      if (!rows?.length) return null;
      for (const row of rows) reached.add(`element:${row.owner.runtimeElementId}`);
    } else {
      const id = compiled.statementMap.elementIdByStatementIndex.get(index);
      if (!id) return null;
      reached.add(`element:${id}`);
    }
  }
  if (seenParts.size !== head.parts.length) return null;
  const reverse = new Map<string, string[]>();
  const endpointOwners = new Map<string, string>();
  for (const edge of compiled.typedDependencyGraph.edges) {
    const key = `${edge.to.kind}:${edge.to.id}`, from = `${edge.from.kind}:${edge.from.id}`;
    reverse.set(key, [...reverse.get(key) ?? [], from]);
    for (const endpoint of [edge.to, edge.from]) {
      if (endpoint.kind === "geometry-stage" || endpoint.kind === "transformation-recipe")
        endpointOwners.set(`${endpoint.kind}:${endpoint.id}`, endpoint.ownerId);
    }
  }
  const queue = [...reached];
  for (let i = 0; i < queue.length; i++) for (const id of reverse.get(queue[i]!) ?? []) {
    if (!reached.has(id)) { reached.add(id); queue.push(id); }
  }
  const excluded = new Set([...reached].flatMap(id => id.startsWith("element:") ? [id.slice(8)] :
    calls && endpointOwners.has(id) ? [endpointOwners.get(id)!] : []));
  const exactOccurrence = calls && createExactAuthoredRuntimeSourceOccurrenceLookup({ ...compiled, statementMap: compiled.statementMap });
  return {
    calls,
    permits: (elementId: string) => !excluded.has(elementId) && (exactOccurrence
      ? exactOccurrence(elementId) !== null
      : compiled.statementMap!.byElementId.has(elementId) && !compiled.moduleMaterialization?.originByRuntimeElementId.has(elementId))
  };
};
