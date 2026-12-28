import type { CompiledDslDocument } from "./dslDocument";
import { createExactAuthoredRuntimeSourceOccurrenceLookup } from "./sourceOwnership";
import { resolveSourceLexicalPath, sourceNamedScopePath, staticExampleTailDeclarationPath, staticSourceOwnerForStatement } from "./sourceLexicalNamespaceIndex";
import { formatDslReferencePath } from "./dslReferenceTokens";
import type { ElementId } from "../types/geometry";

const samePath = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((part, i) => part === b[i]);

/** Read-only authority for a direct public segment of the saved Module
 * called from an authored local Module in the root Example. The two
 * contributions (exact materialized occurrence and lexical public member)
 * must both hold; neither an outer re-export nor a display name is a proof. */
export const createNestedPublicCanvasMemberLookup = (compiled: CompiledDslDocument) => {
  const context = compiled.moduleRuntimeContext, materialization = compiled.moduleMaterialization;
  const root = context?.rootDocumentId, rootDocument = context?.documentFor(root);
  const empty = () => null;
  if (!compiled.document || !compiled.statementMap || !context?.valid || !context.graph.valid ||
      !root || !rootDocument || rootDocument.source.kind !== "root-current" ||
      rootDocument.source !== context.graph.rootSource || materialization?.rootDocumentId !== root ||
      compiled.spans.sourceMap.source !== rootDocument.source.normalizedSource ||
      compiled.spans.sourceMap.sourceRevision !== rootDocument.source.sourceRevision ||
      !compiled.namespaceTransition || compiled.diagnostics.some(d => d.severity === "error") ||
      compiled.bindingIssueDiagnostics?.some(d => d.severity === "error")) return empty;
  const exact = createExactAuthoredRuntimeSourceOccurrenceLookup({...compiled,statementMap:compiled.statementMap});
  const instances = new Map<string, typeof materialization.executionStatements[number][]>();
  for (const row of materialization.executionStatements) {
    if (row.origin?.kind !== "moduleInstance" || !row.runtimeInstancePath || row.runtimeInstancePath.length > 2) continue;
    const key = JSON.stringify(row.runtimeInstancePath);
    const group = instances.get(key) ?? [];
    group.push(row); instances.set(key,group);
  }
  return (runtimeElementId: ElementId) => {
    const origin = materialization.originByRuntimeElementId.get(runtimeElementId);
    if (origin?.kind !== "moduleBody" || origin.source?.kind !== "dependency-saved" ||
        origin.instancePath.length !== 2 || origin.runtimeInstancePath?.length !== 2 ||
        !origin.moduleDefinitionIdentity || origin.moduleDefinitionIdentity.documentId !== origin.source.documentId ||
        !origin.callerModuleDefinitionIdentity || origin.callerModuleDefinitionIdentity.documentId !== root) return null;
    const occurrence = exact(runtimeElementId);
    if (!occurrence || occurrence.owner.origin !== origin || !samePath(occurrence.runtimeInstancePath,origin.runtimeInstancePath)) return null;
    const selectedPath = origin.runtimeInstancePath;
    const directRows = instances.get(JSON.stringify(selectedPath));
    const outerRows = instances.get(JSON.stringify(selectedPath.slice(0,1)));
    if (directRows?.length !== 1 || outerRows?.length !== 1) return null;
    const direct = exact(directRows[0]!.runtimeElementId), outer = exact(outerRows[0]!.runtimeElementId);
    const caller = direct?.owner, example = outer?.owner;
    if (caller?.kind !== "moduleInstance" || example?.kind !== "moduleInstance" ||
        caller.sourceDocumentId !== root || example.sourceDocumentId !== root ||
        caller.sourceIdentity?.localIdentity !== origin.instancePath[1] ||
        example.sourceIdentity?.localIdentity !== origin.instancePath[0] ||
        !caller.origin || !example.origin ||
        !samePath(caller.origin.instancePath,origin.instancePath) ||
        !samePath(example.origin.instancePath,origin.instancePath.slice(0,1))) return null;
    const instance = context.instanceFor(caller.sourceIdentity);
    const outerInstance = context.instanceFor(example.sourceIdentity);
    const parent = context.definitionFor(origin.callerModuleDefinitionIdentity);
    const definition = context.definitionFor(origin.moduleDefinitionIdentity);
    const statement = rootDocument.statements[caller.sourceStatementIndex];
    if (!instance || !outerInstance || !parent || !definition || statement?.kind !== "moduleInstance" ||
        instance.statementIndex !== caller.sourceStatementIndex || instance.calleeResolution !== "resolved" ||
        instance.callerModuleDefinitionIdentity?.documentId !== root ||
        instance.callerModuleDefinitionIdentity.localIdentity !== parent.statementId ||
        instance.callee?.definitionIdentity?.documentId !== origin.source.documentId ||
        instance.callee.definitionIdentity.localIdentity !== definition.statementId ||
        outerInstance.calleeResolution !== "resolved" || outerInstance.callee?.definitionIdentity?.documentId !== root ||
        outerInstance.callee.definitionIdentity.localIdentity !== parent.statementId ||
        !samePath(context.runtimePathForInstance([],outerInstance), selectedPath.slice(0,1)) ||
        !samePath(context.runtimePathForInstance(selectedPath.slice(0,1),instance),selectedPath) ||
        staticExampleTailDeclarationPath(rootDocument.sourceLexicalNamespace,rootDocument.statements,example.sourceStatementIndex)?.declaration.statementId !== example.sourceStatementId) return null;
    const namespace = rootDocument.sourceLexicalNamespace;
    const boundary = staticSourceOwnerForStatement(namespace,caller.sourceStatementIndex)?.boundary;
    if (boundary?.id !== parent.bodyScopeId || boundary.exitStatementIndex <= caller.sourceStatementIndex) return null;
    const names = sourceNamedScopePath(rootDocument.statements,namespace,namespace.scopeIndex.scopeOfStatement.get(caller.sourceStatementIndex),boundary.id,false);
    if (!names) return null;
    const receiver = {absolute:false,segments:[...names,instance.name]};
    const resolved = resolveSourceLexicalPath(namespace,boundary.exitStatementIndex,receiver,{authoredRolePath:true});
    if (resolved.kind !== "resolved" || resolved.declaration.kind !== "moduleInstance" ||
        resolved.declaration.statementId !== caller.sourceStatementId || resolved.declaration.statementIndex !== caller.sourceStatementIndex) return null;
    const author = context.documentFor(origin.source.documentId);
    const body = author?.statements[origin.sourceStatementIndex];
    if (!author || author.source.kind !== "dependency-saved" || author.source !== context.graph.nodes.get(author.documentId)?.artifact.source ||
        author.source.savedSourceFingerprint !== origin.source.savedSourceFingerprint ||
        context.graph.dependencyFingerprints.get(author.documentId) !== author.source.savedSourceFingerprint ||
        body?.kind !== "element" || body.type !== "line" || body.construction !== "segment" || body.extractPart || !body.name ||
        staticSourceOwnerForStatement(author.sourceLexicalNamespace,origin.sourceStatementIndex)?.boundary.id !== definition.bodyScopeId) return null;
    const bodyNames=sourceNamedScopePath(author.statements,author.sourceLexicalNamespace,author.sourceLexicalNamespace.scopeIndex.scopeOfStatement.get(origin.sourceStatementIndex),definition.bodyScopeId,false);
    if (!bodyNames) return null;
    const path=[...bodyNames,body.name];
    const operand=formatDslReferencePath({absolute:false,segments:path});
    const matches=definition.exports.filter(entry=>{
      const slot=entry.sourceSlot;
      if(entry.kind!=="geometry"||entry.interfaceType!=="line"||entry.backingTarget||
          entry.ownerModuleDefinitionStatementId!==definition.statementId||entry.exportedIdentity?.documentId!==author.documentId||
          entry.exportedIdentity.localIdentity!==origin.sourceStatementId||entry.exportedStatementIndex!==origin.sourceStatementIndex||
          !slot||slot.name!==entry.name||slot.targetStatementId!==origin.sourceStatementId||slot.targetStatementIndex!==origin.sourceStatementIndex||
          slot.moduleBodyPath||slot.directConstSpan||slot.layerKeywordSpan||slot.geometryOperand||slot.referenceOperand||
          slot.targetSegments.length!==path.length||!slot.targetSegments.every((part,i)=>part.name===path[i]))return false;
      const block=author.statements[slot.blockStatementIndex];
      const token=(span:typeof slot.namePhysicalSpan,text:string)=>span?.sourceRevision===0&&span.segments.length===1&&
        author.source.normalizedSource.slice(span.segments[0]!.from,span.segments[0]!.to)===text;
      return block?.kind==="moduleExportBlock"&&block.enclosing?.statementIndex===definition.statementIndex&&
        author.statementIdByStatementIndex.get(slot.blockStatementIndex)===slot.blockStatementId&&block.entries[slot.entryIndex]?.name===slot.name&&
        token(slot.namePhysicalSpan,slot.name)&&token(slot.targetPhysicalSpan,operand);
    });
    if(matches.length!==1)return null;
    return {runtimeElementId, receiver, memberName:matches[0]!.name, moduleDefinitionScope:parent.name,
      callerSourceStatementIndex:caller.sourceStatementIndex, callerSource:rootDocument.sourceIdentity,
      runtimeInstancePath:selectedPath, callerRuntimeElementId:caller.runtimeElementId};
  };
};
export const nestedPublicCanvasMemberFor=(compiled:CompiledDslDocument,runtimeElementId:ElementId)=>
  createNestedPublicCanvasMemberLookup(compiled)(runtimeElementId);
