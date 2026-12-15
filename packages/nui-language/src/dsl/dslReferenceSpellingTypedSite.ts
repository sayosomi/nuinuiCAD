import { bindingIdForStableStatementId } from "../scalars/bindingCatalog";
import { resolveCurrentBindingReference } from "../scalars/bindingResolution";
import { beforeStatement, readBindingVersionAtPosition } from "../scalars/bindingVersions";
import { inheritedCallLocalArgument, type TypedScalarExpression, type TypedScalarReferenceNode } from "../scalars/typedExpressionAst";
import { classifyDslCaretHit, selectDslCaretTarget } from "./dslCaretTarget";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import type { CompiledDslDocument } from "./dslDocument";
import { parseDslSourceReference } from "./dslReferenceTokens";
import type { DslSpan } from "./dslTypes";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import { resolveSourceLexicalPath } from "./sourceLexicalNamespaceIndex";

const sameSpan = (a: DslSpan, b: DslSpan): boolean => a.start === b.start && a.end === b.end;

type LocalBinder = { name: string; parent: LocalBinder | null };
const shadows = (binder: LocalBinder | null, candidate: string): boolean => {
  for (; binder; binder = binder.parent) if (binder.name === candidate) return true;
  return false;
};

const scalarSite = (
  source: SourceSnapshot, compiled: CompiledDslDocument, useIndex: number, caret: number,
  ast: TypedScalarExpression
) => {
  const use = compiled.statements[useIndex]!;
  const length = source.normalizedSource.length;
  const hits: { node: TypedScalarReferenceNode; span: { from: number; to: number }; binder: LocalBinder | null }[] = [];
  const hit = (span: DslSpan) => {
    const physical = exactPhysicalSpan(compiled.spans, use, span);
    if (physical?.sourceRevision !== source.sourceRevision || physical.segments.length !== 1) return null;
    const range = physical.segments[0]!;
    return classifyDslCaretHit(range, caret, length) !== "none" ? range : null;
  };
  const visit = (node: TypedScalarExpression, binder: LocalBinder | null): void => {
    // A multiline ancestor can straddle gaps; the final token must project
    // to one exact fragment, but its enclosing AST need not.
    const physical = exactPhysicalSpan(compiled.spans, use, node.span);
    if (physical?.sourceRevision !== source.sourceRevision ||
        !physical.segments.some(segment => classifyDslCaretHit(segment, caret, length) !== "none")) return;
    switch (node.kind) {
      case "reference": {
        const span = hit(node.nameSpan);
        if (span && source.normalizedSource.slice(span.from, span.to) === node.name) hits.push({ node, span, binder });
        break;
      }
      case "unary": visit(node.operand, binder); break;
      case "binary": visit(node.left, binder); visit(node.right, binder); break;
      case "group":
        if (!node[inheritedCallLocalArgument]) visit(node.expression, binder);
        break;
      case "call":
        for (const arg of node.args) if (arg.kind === "scalar") visit(arg.expression, binder);
        break;
      case "valueIf":
        visit(node.condition, binder); visit(node.thenBranch, binder); visit(node.elseBranch, binder);
        break;
      case "valueMatch":
        visit(node.scrutinee, binder);
        for (const arm of node.arms) {
          visit(arm.expression, arm.binder && arm.binderId ? { name: arm.binder, parent: binder } : binder);
        }
        break;
      case "collectionIndex": visit(node.index, binder); break;
    }
  };
  visit(ast, null);
  return selectDslCaretTarget(hits, caret, length);
};

/** Source and compiler must independently agree on the current authored
 * token and its actual declaration version before any alternate is tried. */
export const typedReferenceSpellingSiteAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, useIndex: number, caret: number
) => {
  const map = compiled.statementMap;
  const namespace = compiled.sourceLexicalNamespace;
  const semantic = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const documentId = compiled.moduleRuntimeContext?.rootDocumentId ?? semantic?.documentId;
  const use = compiled.statements[useIndex];
  const catalog = compiled.bindingAnalysis?.catalog;
  const graph = compiled.bindingVersions;
  if (!catalog || !graph || !namespace || !semantic || !map || map.sourceRevision !== source.sourceRevision ||
      semantic.documentId !== documentId || use?.kind !== "typedDeclaration" || use.bindingKind !== "const" ||
      use.sourceRevision !== source.sourceRevision || use.documentRange.to < caret) return null;
  const statementId = map.statementIdByStatementIndex?.get(useIndex);
  if (!statementId || map.statementIndexByStatementId?.get(statementId) !== useIndex) return null;
  const ownerId = bindingIdForStableStatementId(statementId);
  const owner = catalog.bindingsById.get(ownerId);
  const versionFor = (bindingId: string) => {
    const ids = graph.versionIdsByBindingId.get(bindingId);
    if (ids?.length !== 1) return null;
    const version = graph.versionsById.get(ids[0]!);
    return version?.kind === "declare" && version.bindingId === bindingId &&
      version.initialState.kind === "uncomputed" && version.initializer ? version : null;
  };
  const useVersion = versionFor(ownerId);
  const site = semantic.rootScalarExpressionsByStatementId.get(statementId);
  if (!owner || owner.kind !== "typed" || owner.mutability !== "const" ||
      owner.statementIndex !== useIndex || owner.resolutionMode !== "sourceLookup" ||
      !useVersion?.initializer || !site?.expression.type || !use.payloadSpans.initializer ||
      !sameSpan(site.span, use.payloadSpans.initializer)) return null;
  const selected = scalarSite(source, compiled, useIndex, caret, useVersion.initializer);
  if (!selected?.node.bindingId || !selected.node.type || selected.node.optionalCollectionMatch) return null;
  const { node, span: range, binder } = selected;
  const parsed = parseDslSourceReference(node.name);
  if (parsed.kind !== "valid" || parsed.reference.pathText !== node.name) return null;
  const reference = parsed.reference;
  const original = resolveSourceLexicalPath(namespace, useIndex, reference.path);
  if (original.kind !== "resolved" || original.declaration.kind !== "typedDeclaration") return null;
  const { declaration } = original;
  const bindingId = bindingIdForStableStatementId(declaration.statementId);
  if (bindingId !== node.bindingId || map.statementIdByStatementIndex?.get(declaration.statementIndex) !== declaration.statementId ||
      map.statementIndexByStatementId?.get(declaration.statementId) !== declaration.statementIndex) return null;
  const sourceRefs = site.expression.references.filter(ref => ref.name === node.name && sameSpan(ref.nameSpan, node.nameSpan));
  const sourceRef = sourceRefs.length === 1 ? sourceRefs[0] : undefined;
  const target = sourceRef?.target;
  if (sourceRef?.resolution !== "resolved" || target?.kind !== "documentBinding" || target.bindingId !== bindingId ||
      target.statementId !== declaration.statementId || target.statementIndex !== declaration.statementIndex ||
      (target.identity && target.identity.documentId !== documentId)) return null;
  const binding = catalog.bindingsById.get(bindingId);
  const targetVersion = versionFor(bindingId);
  const position = beforeStatement(useVersion.sourceOrder);
  if (binding?.kind !== "typed" || binding.mutability !== "const" || binding.resolutionMode !== "sourceLookup" ||
      binding.statementIndex !== declaration.statementIndex || !targetVersion ||
      readBindingVersionAtPosition(graph, bindingId, position) !== targetVersion) return null;

  const bindingProof = (name: string): boolean => {
    if (shadows(binder, name)) return false;
    const resolved = resolveCurrentBindingReference(catalog, name, { scopeId: owner.effectiveScopeId, statementIndex: useIndex },
      { kind: "initializer", bindingId: ownerId });
    return resolved?.kind === "resolved" && resolved.binding === binding &&
      readBindingVersionAtPosition(graph, resolved.binding.id, position) === targetVersion;
  };
  return { declaration, reference, range, bindingProof };
};
