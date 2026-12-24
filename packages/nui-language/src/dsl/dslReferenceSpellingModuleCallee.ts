import { classifyDslCaretHit } from "./dslCaretTarget";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import type { CompiledDslDocument } from "./dslDocument";
import { parseDslSourceReference, type DslReferencePath } from "./dslReferenceTokens";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import { resolveModuleLexicalDeclaration } from "./moduleLexicalResolution";
import { moduleOwnerIndexOf } from "./moduleSemanticAnalysis";
import { resolveSourceLexicalDeclaration, resolveSourceLexicalPath, sameSourceLexicalDeclaration } from "./sourceLexicalNamespaceIndex";

/** Only the checked callee of this authored local instance, not its name,
 * arguments, or an alternate import. Closed Modules use relative spelling. */
export const localModuleCalleeSpellingSiteAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, useIndex: number, caret: number
) => {
  const use = compiled.statements[useIndex];
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const namespace = compiled.sourceLexicalNamespace;
  const map = compiled.statementMap;
  const ids = map?.statementIdByStatementIndex;
  const indexes = map?.statementIndexByStatementId;
  if (use?.kind !== "moduleInstance" || !use.moduleNameSpan || use.sourceRevision !== source.sourceRevision ||
      !compiled.document || compiled.moduleRuntimeContext || !analysis || !namespace || !ids || !indexes ||
      map?.sourceRevision !== source.sourceRevision) return null;
  const physical = exactPhysicalSpan(compiled.spans, use, use.moduleNameSpan);
  const range = physical?.segments[0];
  if (!range || physical?.sourceRevision !== source.sourceRevision || physical.segments.length !== 1 ||
      source.normalizedSource.slice(range.from, range.to) !== use.moduleName ||
      classifyDslCaretHit(range, caret, source.normalizedSource.length) === "none") return null;
  const id = ids.get(useIndex);
  const instance = id ? analysis.instancesByStatementId.get(id) : undefined;
  const callee = instance?.callee;
  const definition = callee ? analysis.definitionsByStatementId.get(callee.definitionStatementId) : undefined;
  if (!id || indexes.get(id) !== useIndex || instance?.statementId !== id || instance.statementIndex !== useIndex ||
      instance.calleeResolution !== "resolved" || instance.authoredCalleeImport || !callee ||
      definition?.statementId !== callee.definitionStatementId || definition.statementIndex !== callee.definitionStatementIndex ||
      definition.statementIndex >= useIndex || indexes.get(definition.statementId) !== definition.statementIndex ||
      (callee.definitionIdentity && (callee.definitionIdentity.documentId !== analysis.documentId ||
        callee.definitionIdentity.localIdentity !== definition.statementId))) return null;
  const useScope = namespace.scopeIndex.scopeOfStatement.get(useIndex);
  if (!useScope || namespace.scopeIndex.scopes.get(useScope)?.kind !== "namespace" ||
      definition.declarationScopeId !== useScope) return null;
  const ownerIndex = moduleOwnerIndexOf(compiled.statements, useIndex);
  const ownerId = ownerIndex === null ? null : ids.get(ownerIndex);
  const owner = ownerId ? analysis.definitionsByStatementId.get(ownerId) : undefined;
  if (instance.callerModuleDefinitionStatementId !== ownerId ||
      moduleOwnerIndexOf(compiled.statements, definition.statementIndex) !== ownerIndex ||
      (ownerIndex !== null && (!ownerId || owner?.statementIndex !== ownerIndex || owner.statementId !== ownerId ||
        indexes.get(ownerId) !== ownerIndex || moduleOwnerIndexOf(compiled.statements, ownerIndex) !== null))) return null;
  const closedScopeId = owner?.bodyScopeId;
  const boundaryId = closedScopeId ?? namespace.scopeIndex.rootScopeId;
  for (let scopeId = useScope; scopeId !== boundaryId;) {
    const scope = namespace.scopeIndex.scopes.get(scopeId);
    if (scope?.kind !== "namespace" || !scope.parentId) return null;
    scopeId = scope.parentId;
  }

  const parsed = parseDslSourceReference(use.moduleName);
  if (parsed.kind !== "valid" || parsed.reference.property !== null || parsed.reference.occurrenceIndex !== null ||
      parsed.reference.pathText !== use.moduleName) return null;
  const input = { sourceNamespace: namespace, stableStatementIdByIndex: ids,
    parameterOverlays: owner ? [{ bodyScopeId: owner.bodyScopeId, value: owner,
      parameters: owner.parameters.map(parameter => ({ index: parameter.parameterIndex, name: parameter.name, value: parameter })) }] : [] };
  const resolve = (path: DslReferencePath) => {
    if (path.absolute && (closedScopeId || path.segments.length === 1)) return null;
    const lookup = path.segments.length > 1
      ? resolveSourceLexicalPath(namespace, useIndex, path)
      : owner ? resolveModuleLexicalDeclaration(input, useIndex, path.segments[0]!)
        : resolveSourceLexicalDeclaration(namespace, useIndex, path.segments[0]!);
    const candidate = lookup.kind === "resolved" ? lookup.declaration : undefined;
    return candidate?.kind === "moduleDefinition" && candidate.statementId === definition.statementId &&
      candidate.statementIndex === definition.statementIndex ? candidate : null;
  };
  const declaration = resolve(parsed.reference.path);
  return declaration ? { reference: parsed.reference, declaration, range, closedScopeId, terminalNamespace: undefined,
    candidateProof: (path: DslReferencePath) => sameSourceLexicalDeclaration(resolve(path),declaration) } : null;
};
