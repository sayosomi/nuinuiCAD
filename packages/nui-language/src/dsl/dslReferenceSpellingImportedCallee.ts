import { referenceSpellingCandidateEdits } from "./dslReferenceSpellingCandidates";
import { sourceOperationGraphContext, sourceOperationGraphDocument } from "../document/sourceOperationAuthority";
import { classifyDslCaretHit } from "./dslCaretTarget";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import type { CompiledDslDocument } from "./dslDocument";
import { parseDslSourceReference } from "./dslReferenceTokens";
import { referenceSpellingGroupPath } from "./dslReferenceSpellingSite";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import { resolveSourceLexicalPath } from "./sourceLexicalNamespaceIndex";

/** Borrow the exact current caller and its existing saved definition.
 * This doesn't enumerate aliases or acquire a graph. */
export const proveImportedModuleCallee = (
  source: SourceSnapshot, compiled: CompiledDslDocument, useIndex: number
) => {
  const authority=sourceOperationGraphContext(compiled);
  if(authority.status!=="ready")return null;
  const runtime=authority.context;
  const analysis = compiled.moduleSemanticAnalysis;
  const use = compiled.statements[useIndex];
  const namespace = compiled.sourceLexicalNamespace;
  const map = compiled.statementMap;
  const ids = map?.statementIdByStatementIndex;
  const indexes = map?.statementIndexByStatementId;
  if (!runtime?.valid || !compiled.document || !analysis || !namespace || !ids || !indexes ||
      use?.kind !== "moduleInstance" || !use.moduleNameSpan || use.sourceRevision !== source.sourceRevision ||
      map?.sourceRevision !== source.sourceRevision || analysis.documentId !== runtime.rootDocumentId) return null;
  const rootScope = namespace.scopeIndex.rootScopeId;
  const useScope = namespace.scopeIndex.scopeOfStatement.get(useIndex);
  if (!useScope) return null;
  if (referenceSpellingGroupPath(compiled, namespace, useScope, rootScope, false) === null) {
    const scope = namespace.scopeIndex.scopes.get(useScope);
    const opening = use.enclosing?.statementIndex;
    const openingId = opening === undefined ? undefined : ids.get(opening);
    if (scope?.kind !== "example" || scope.parentId !== rootScope ||
        opening === undefined || scope.openingStatementIndex !== opening ||
        !openingId || scope.id !== `example:${openingId}` || indexes.get(openingId) !== opening ||
        compiled.statements[opening]?.kind !== "example") return null;
  }
  const rootOwner=sourceOperationGraphDocument(runtime,runtime.rootDocumentId);
  if(rootOwner.status!=="ready")return null;
  const root=rootOwner.document;
  if (root?.source.kind !== "root-current" || root.source.normalizedSource !== source.normalizedSource ||
      root.source.sourceRevision !== source.sourceRevision) return null;
  const id = ids.get(useIndex);
  const instance = id ? analysis.instancesByStatementId.get(id) : undefined;
  const imported = instance?.authoredCalleeImport;
  const callee = instance?.callee;
  const identity = callee?.definitionIdentity;
  if (!id || indexes.get(id) !== useIndex || root.statementIdByStatementIndex.get(useIndex) !== id ||
      instance?.statementId !== id || instance.statementIndex !== useIndex ||
      instance.callerModuleDefinitionStatementId !== null || instance.calleeResolution !== "resolved" ||
      instance.documentId !== root.documentId || !imported || !callee || !identity || identity.documentId === root.documentId ||
      identity.localIdentity !== callee.definitionStatementId || identity.documentId !== callee.definitionDocumentId ||
      imported.span.start !== use.moduleNameSpan.start || imported.span.end !== use.moduleNameSpan.end) return null;
  const savedOwner=sourceOperationGraphDocument(runtime,identity.documentId);
  if(savedOwner.status!=="ready")return null;
  const owner=savedOwner.document;
  const definition = runtime.definitionFor(identity);
  if (owner.source.kind !== "dependency-saved" ||
      definition?.statementId !== callee.definitionStatementId || definition.statementIndex !== callee.definitionStatementIndex ||
      owner.statementIdByStatementIndex.get(definition.statementIndex) !== definition.statementId ||
      owner.statements[definition.statementIndex]?.kind !== "moduleDefinition") return null;
  const alias = compiled.statements[imported.statementIndex];
  if (alias?.kind !== "import" || indexes.get(imported.statementId) !== imported.statementIndex ||
      root.statementIdByStatementIndex.get(imported.statementIndex) !== imported.statementId ||
      alias.sourceRevision !== source.sourceRevision) return null;

  const parsed = parseDslSourceReference(use.moduleName);
  if (parsed.kind !== "valid" || parsed.reference.pathText !== use.moduleName || parsed.reference.property !== null ||
      parsed.reference.occurrenceIndex !== null || parsed.reference.path.segments.length !== 2 ||
      parsed.reference.path.segments[0] !== alias.alias || parsed.reference.path.segments[1] !== imported.memberName) return null;
  return { use, namespace, imported, alias, parsed, definition };
};

/** Both spellings must retain the same authored import prefix and member. */
export const importedModuleCalleeSpellingEdits = (
  source: SourceSnapshot, compiled: CompiledDslDocument, useIndex: number, caret: number
) => {
  const use = compiled.statements[useIndex];
  if (use?.kind !== "moduleInstance" || !use.moduleNameSpan || !compiled.moduleRuntimeContext?.valid) return null;
  const physical = exactPhysicalSpan(compiled.spans, use, use.moduleNameSpan);
  const range = physical?.segments[0];
  if (!range || physical?.sourceRevision !== source.sourceRevision || physical.segments.length !== 1 ||
      source.normalizedSource.slice(range.from, range.to) !== use.moduleName ||
      classifyDslCaretHit(range, caret, source.normalizedSource.length) === "none") return null;
  const proof = proveImportedModuleCallee(source, compiled, useIndex);
  if (!proof) return null;
  const { namespace, imported, alias, parsed } = proof;
  for (const absolute of [false, true]) {
    const lookup = resolveSourceLexicalPath(namespace, useIndex, { absolute, segments: [alias.alias] });
    if (lookup.kind !== "resolved" || lookup.declaration.kind !== "import" ||
        lookup.declaration.statementId !== imported.statementId || lookup.declaration.statementIndex !== imported.statementIndex) return null;
  }
  const segments=parsed.reference.path.segments;
  return referenceSpellingCandidateEdits({
    source,range,expectedText:use.moduleName,segments,expansionAbsolute:true,
    proveCandidate:candidate=>candidate.segments.length===segments.length&&candidate.segments.every((segment,i)=>segment===segments[i]),
    formatCandidate:candidate=>{
      if(candidate.segments.length!==segments.length)return null;
      const relative=parsed.reference.path.absolute?use.moduleName.slice(2):use.moduleName;
      return candidate.absolute?"::"+relative:relative;
    }
  });
};
