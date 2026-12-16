import { bindingIdForStableStatementId } from "../scalars/bindingCatalog";
import { classifyDslCaretHit, selectDslCaretTarget } from "./dslCaretTarget";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import type { CompiledDslDocument } from "./dslDocument";
import { collectionValueSemanticForStatement } from "./geometryArraySemanticAnalysis";
import { moduleOwnerIndexOf } from "./moduleSemanticAnalysis";
import { isModuleShorthandArgument } from "./dslModuleParser";
import { parseDslSourceReference, type DslReferencePath } from "./dslReferenceTokens";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import { resolveSourceLexicalPathSegments } from "./sourceLexicalNamespaceIndex";

/** A directly supplied named value keeps its formal slot, authored target and
 * source order. This is path-only; shorthand and derived points are separate. */
export const localModuleSuppliedArgumentSpellingSiteAt = (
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
  const rootSupplied = useScope === namespace.scopeIndex.rootScopeId;
  if (!useScope || (!rootSupplied && namespace.scopeIndex.scopes.get(useScope)?.kind !== "group")) return null;
  const id = ids.get(useIndex);
  const instance = id ? analysis.instancesByStatementId.get(id) : undefined;
  const callee = instance?.callee;
  const definition = callee ? analysis.definitionsByStatementId.get(callee.definitionStatementId) : undefined;
  if (!id || indexes.get(id) !== useIndex || instance?.statementId !== id ||
      instance.statementIndex !== useIndex || instance.calleeResolution !== "resolved" ||
      instance.authoredCalleeImport || !callee ||
      definition?.statementId !== callee.definitionStatementId || definition.statementIndex !== callee.definitionStatementIndex ||
      indexes.get(definition.statementId) !== definition.statementIndex) return null;

  const callerId = instance.callerModuleDefinitionStatementId;
  const caller = callerId ? analysis.definitionsByStatementId.get(callerId) : undefined;
  if (callerId !== null && (!caller || caller.statementId !== callerId || indexes.get(callerId) !== caller.statementIndex ||
      moduleOwnerIndexOf(compiled.statements, useIndex) !== caller.statementIndex ||
      moduleOwnerIndexOf(compiled.statements, definition.statementIndex) !== caller.statementIndex ||
      namespace.scopeIndex.scopes.get(caller.bodyScopeId)?.openingStatementIndex !== caller.statementIndex)) return null;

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
  const value = binding?.value;
  const formalType = formal?.valueType;
  const slotType = binding?.parameterValueType;
  const optionalNumber = formal?.optional === true && formalType?.kind === "optional" &&
    formalType.valueType.kind === "number" && slotType?.kind === "optional" && slotType.valueType.kind === "number";
  const suppliedDefaultableNumber = formal?.optional === false && formalType?.kind === "number" &&
    slotType?.kind === "number" && formal.defaultValue !== null && formal.defaultSpan !== null;
  const kind = optionalNumber ? "number" : formalType?.kind;
  if (rootSupplied && (value?.kind !== "scalar" || kind !== "number")) return null;
  const same = (offset: { start: number; end: number } | null | undefined) =>
    offset?.start === arg.valueSpan.start && offset.end === arg.valueSpan.end;
  if (!binding || !formal || (!formal.required && !optionalNumber && !suppliedDefaultableNumber) ||
      (!formal.required && value?.kind !== "scalar") ||
      formal.parameterIndex !== binding.parameterIndex ||
      formal.name !== arg.label || binding.argumentLabel !== arg.label || binding.parameterName !== arg.label ||
      slotType?.kind !== formalType?.kind || binding.state !== "supplied" ||
      binding.usesDefault || !same(binding.argumentSpan)) return null;
  const parsed = parseDslSourceReference(arg.value);
  if (parsed.kind !== "valid" || parsed.reference.pathText !== arg.value || parsed.reference.property !== null ||
      parsed.reference.occurrenceIndex !== null || (caller && parsed.reference.path.absolute)) return null;
  const proof = resolveSourceLexicalPathSegments(namespace, useIndex, parsed.reference.path);
  const declaration = proof.segments.at(-1);
  if (proof.lookup.kind !== "resolved" || !declaration || declaration.scopeId !== useScope ||
      indexes.get(declaration.statementId) !== declaration.statementIndex ||
      (caller && moduleOwnerIndexOf(compiled.statements, declaration.statementIndex) !== caller.statementIndex)) return null;
  if (value?.kind === "geometry") {
    const reference = value.reference;
    const target = reference.target;
    if ((kind !== "point" && kind !== "line") || reference.resolution !== "resolved" ||
        reference.source !== arg.value || reference.coordinate !== null || !same(reference.span) || !same(reference.nameSpan) ||
        target?.kind !== "sourceGeometry" || target.pointKey !== undefined || target.geometryKind !== kind ||
        (caller && (target.stagePath?.length !== 1 || target.stagePath[0] !== "final")) ||
        reference.expectedGeometryKind !== kind || declaration.kind !== "geometry" ||
        declaration.statement.kind !== "element" || declaration.statement.extractPart ||
        declaration.statementId !== target.statementId || declaration.statementIndex !== target.statementIndex ||
        (target.identity && (target.identity.documentId !== analysis.documentId ||
          target.identity.localIdentity !== target.statementId))) return null;
  } else if (value?.kind === "collection") {
    const arrays = namespace.geometryArraySemanticAnalysis;
    const semantic = arrays ? collectionValueSemanticForStatement(arrays, declaration.statementIndex) : null;
    if (formal.valueType?.kind !== "array" || formal.valueType.elementType.kind !== "number" ||
        binding.parameterValueType?.kind !== "array" || binding.parameterValueType.elementType.kind !== "number" ||
        value.valueType.kind !== "array" || value.valueType.elementType.kind !== "number" ||
        value.source !== arg.value || !same(value.span) ||
        declaration.kind !== "typedDeclaration" || declaration.statement.kind !== "typedDeclaration" ||
        declaration.statement.bindingKind !== "const" ||
        !semantic || semantic.statementId !== declaration.statementId || semantic.statementIndex !== declaration.statementIndex ||
        semantic.ownerModuleDefinitionStatementIndex !== (caller?.statementIndex ?? null) || semantic.value?.kind !== "literal" ||
        semantic.declaredValueType?.kind !== "array" || semantic.declaredValueType.elementType.kind !== "number" ||
        value.targetValueId !== semantic.statementId) return null;
  } else if (value?.kind === "record") {
    const reference = value.reference;
    const target = reference.target;
    const identity = formal.recordTypeIdentity;
    const records = namespace.recordSemanticAnalysis;
    const record = records?.valuesByStatementIndex.get(declaration.statementIndex);
    if (kind !== "record" || !identity || reference.resolution !== "resolved" ||
        reference.constructor !== null || reference.source !== arg.value || !same(reference.span) ||
        reference.typeIdentity !== identity || target?.kind !== "recordValue" || target.typeIdentity !== identity ||
        declaration.kind !== "recordValue" || declaration.statement.kind !== "typedDeclaration" ||
        declaration.statement.bindingKind !== "const" || declaration.statementId !== target.statementId ||
        declaration.statementIndex !== target.statementIndex || record?.statementId !== target.statementId ||
        record.statementIndex !== target.statementIndex || record.typeIdentity !== identity || !record.constructor ||
        records?.valuesByStatementId.get(target.statementId) !== record ||
        (target.identity && (target.identity.documentId !== analysis.documentId ||
          target.identity.localIdentity !== target.statementId))) return null;
  } else if (value?.kind === "scalar") {
    const expression = value.expression;
    const read = expression.references.length === 1 ? expression.references[0] : undefined;
    const target = read?.target;
    if (kind !== "number" || declaration.name === formal.name || expression.type?.kind !== "number" ||
        expression.ast.kind !== "reference" || expression.ast.localArgumentDotSpan ||
        expression.ast.name !== arg.value || !same(expression.ast.span) || !same(expression.ast.nameSpan) ||
        read?.resolution !== "resolved" || read.name !== arg.value || !same(read.nameSpan) ||
        !target || (target.kind !== "documentBinding" && target.kind !== "moduleLocal") ||
        (caller ? target.kind !== "moduleLocal" || target.carryBindingId ||
          moduleOwnerIndexOf(compiled.statements, target.statementIndex) !== caller.statementIndex
          : target.kind !== "documentBinding" || target.bindingId !== bindingIdForStableStatementId(target.statementId)) ||
        declaration.kind !== "typedDeclaration" || declaration.statement.kind !== "typedDeclaration" ||
        declaration.statement.bindingKind !== "const" || declaration.statement.valueType?.kind !== "number" ||
        declaration.statementId !== target.statementId || declaration.statementIndex !== target.statementIndex ||
        (target.identity && (target.identity.documentId !== analysis.documentId ||
          target.identity.localIdentity !== target.statementId))) return null;
  } else return null;
  const logical = compiled.spans.logicalStatementByRangeFrom.get(use.documentRange.from);
  // The argument scanner cannot distinguish the label's colon from a
  // leading :: without a separator (p:::Group::Point). Do not widen the edit.
  const separated = /\s/u.test(logical?.logicalText[arg.valueSpan.start - 1] ?? "");
  const candidateProof = (path: DslReferencePath) => {
    if (path.absolute && (caller || !separated)) return false;
    const lookup = resolveSourceLexicalPathSegments(namespace, useIndex, path);
    const candidate = lookup.segments.at(-1);
    return lookup.lookup.kind === "resolved" && candidate?.kind === declaration.kind &&
      candidate.statementId === declaration.statementId;
  };
  return { reference: parsed.reference, range: span, declaration, closedScopeId: caller?.bodyScopeId, terminalNamespace: undefined, candidateProof };
};
