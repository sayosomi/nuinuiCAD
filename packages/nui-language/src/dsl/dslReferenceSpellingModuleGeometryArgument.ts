import { classifyDslCaretHit, selectDslCaretTarget } from "./dslCaretTarget";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import type { CompiledDslDocument } from "./dslDocument";
import { isModuleShorthandArgument } from "./dslModuleParser";
import { parseDslSourceReference, type DslReferencePath } from "./dslReferenceTokens";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import { resolveSourceLexicalPathSegments } from "./sourceLexicalNamespaceIndex";

/** A direct supplied drawable keeps its formal slot, authored target and
 * source order. This is path-only; shorthand and derived points are separate. */
export const localModuleGeometryArgumentSpellingSiteAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, useIndex: number, caret: number
) => {
  const use = compiled.statements[useIndex];
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const namespace = compiled.sourceLexicalNamespace;
  const map = compiled.statementMap;
  const ids = map?.statementIdByStatementIndex;
  const indexes = map?.statementIndexByStatementId;
  if (use?.kind !== "moduleInstance" || use.sourceRevision !== source.sourceRevision ||
      !compiled.document || compiled.moduleRuntimeContext || !analysis || !namespace || !ids || !indexes ||
      map?.sourceRevision !== source.sourceRevision) return null;
  const useScope = namespace.scopeIndex.scopeOfStatement.get(useIndex);
  if (!useScope || namespace.scopeIndex.scopes.get(useScope)?.kind !== "group") return null;
  const id = ids.get(useIndex);
  const instance = id ? analysis.instancesByStatementId.get(id) : undefined;
  const callee = instance?.callee;
  const definition = callee ? analysis.definitionsByStatementId.get(callee.definitionStatementId) : undefined;
  if (!id || indexes.get(id) !== useIndex || instance?.statementId !== id ||
      instance.statementIndex !== useIndex || instance.calleeResolution !== "resolved" ||
      instance.callerModuleDefinitionStatementId !== null || instance.authoredCalleeImport || !callee ||
      definition?.statementId !== callee.definitionStatementId || definition.statementIndex !== callee.definitionStatementIndex ||
      indexes.get(definition.statementId) !== definition.statementIndex) return null;

  const selected = selectDslCaretTarget(use.arguments.flatMap((arg, argumentIndex) => {
    if (!arg.label || isModuleShorthandArgument(arg)) return [];
    const physical = exactPhysicalSpan(compiled.spans, use, arg.valueSpan);
    const span = physical?.segments[0];
    return span && physical?.sourceRevision === source.sourceRevision && physical.segments.length === 1 &&
      source.normalizedSource.slice(span.from, span.to) === arg.value &&
      classifyDslCaretHit(span, caret, source.normalizedSource.length) !== "none" ? [{ arg, argumentIndex, span }] : [];
  }), caret, source.normalizedSource.length);
  if (!selected) return null;

  const { arg, argumentIndex, span } = selected;
  const candidates = instance.parameterBindings.filter(binding => binding.argumentIndex === argumentIndex);
  const binding = candidates.length === 1 ? candidates[0] : undefined;
  const formal = binding ? definition.parameters[binding.parameterIndex] : undefined;
  const reference = binding?.value?.kind === "geometry" ? binding.value.reference : undefined;
  const target = reference?.target;
  const kind = formal?.valueType?.kind;
  const same = (offset: { start: number; end: number } | null | undefined) =>
    offset?.start === arg.valueSpan.start && offset.end === arg.valueSpan.end;
  if (!binding || !formal?.required || formal.parameterIndex !== binding.parameterIndex ||
      formal.name !== arg.label || binding.argumentLabel !== arg.label || binding.parameterName !== arg.label ||
      (kind !== "point" && kind !== "line") || binding.parameterValueType?.kind !== kind ||
      binding.state !== "supplied" || binding.usesDefault || !same(binding.argumentSpan) ||
      reference?.resolution !== "resolved" || reference.source !== arg.value || reference.coordinate !== null ||
      !same(reference.span) || !same(reference.nameSpan) ||
      target?.kind !== "sourceGeometry" || target.pointKey !== undefined || target.geometryKind !== kind ||
      reference.expectedGeometryKind !== kind || indexes.get(target.statementId) !== target.statementIndex ||
      (target.identity && (target.identity.documentId !== analysis.documentId || target.identity.localIdentity !== target.statementId))) return null;
  const parsed = parseDslSourceReference(arg.value);
  if (parsed.kind !== "valid" || parsed.reference.pathText !== arg.value || parsed.reference.property !== null ||
      parsed.reference.occurrenceIndex !== null) return null;
  const proof = resolveSourceLexicalPathSegments(namespace, useIndex, parsed.reference.path);
  const declaration = proof.segments.at(-1);
  if (proof.lookup.kind !== "resolved" || declaration?.kind !== "geometry" || declaration.statement.kind !== "element" ||
      declaration.statement.extractPart || declaration.scopeId !== useScope || declaration.statementId !== target.statementId ||
      declaration.statementIndex !== target.statementIndex) return null;
  const logical = compiled.spans.logicalStatementByRangeFrom.get(use.documentRange.from);
  // The argument scanner cannot distinguish the label's colon from a
  // leading :: without a separator (p:::Group::Point). Do not widen the edit.
  const separated = /\s/u.test(logical?.logicalText[arg.valueSpan.start - 1] ?? "");
  const candidateProof = (path: DslReferencePath) => {
    if (path.absolute && !separated) return false;
    const lookup = resolveSourceLexicalPathSegments(namespace, useIndex, path);
    const candidate = lookup.segments.at(-1);
    return lookup.lookup.kind === "resolved" && candidate?.kind === declaration.kind &&
      candidate.statementId === declaration.statementId;
  };
  return { reference: parsed.reference, range: span, declaration, terminalNamespace: undefined, candidateProof };
};
