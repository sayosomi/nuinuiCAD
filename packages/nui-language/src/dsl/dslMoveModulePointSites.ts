import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import type { CompiledDslDocument } from "./dslDocument";
import { isModuleShorthandArgument } from "./dslModuleParser";
import { parseDslSourceReference, type DslReferencePath } from "./dslReferenceTokens";
import { resolveSourceLexicalPath } from "./sourceLexicalNamespaceIndex";
import type { SourceLexicalDeclaration } from "./sourceLexicalNamespaceIndex";
import type { DslSpan } from "./dslTypes";

export type ModulePointMove = { moduleId: string; pointId: string };

type PointArgumentSite = {
  from: number;
  end: number;
  statementIndex: number;
  path: DslReferencePath;
  target: SourceLexicalDeclaration;
  terminalIdentity: string;
  typedPointArgument: true;
};

const sameSpan = (a: DslSpan | null | undefined, b: DslSpan) => a?.start === b.start && a.end === b.end;

const pointMoveAuthority = (compiled: CompiledDslDocument, move: ModulePointMove) => {
  const runtime = compiled.moduleRuntimeContext;
  const root = runtime?.documentFor(runtime.rootDocumentId);
  const analysis = compiled.moduleSemanticAnalysis;
  const { source, sourceRevision } = compiled.spans.sourceMap;
  const definition = analysis?.definitionsByStatementId.get(move.moduleId);
  if (!runtime?.valid || root?.source.kind !== "root-current" || !analysis ||
      root.source.normalizedSource !== source || root.source.sourceRevision !== sourceRevision ||
      definition?.identity?.documentId !== runtime.rootDocumentId || definition.identity.localIdentity !== move.moduleId ||
      root.statementIdByStatementIndex.get(definition.statementIndex) !== move.moduleId) return null;
  return { runtime, root, analysis, definition, source, sourceRevision };
};

/** The supplied argument binding is authoritative even where the generic
 * occurrence index does not enumerate the qualified expression as a path.
 * Prove its complete value, not the formal label or a geometry subexpression. */
export const modulePointArgumentMoveSites = (compiled: CompiledDslDocument, move: ModulePointMove): readonly PointArgumentSite[] => {
  const owner = pointMoveAuthority(compiled, move);
  const namespace = compiled.sourceLexicalNamespace;
  if (!owner || !namespace) return [];
  const { runtime, root, analysis, source, sourceRevision } = owner;
  const sites: PointArgumentSite[] = [];
  for (const instance of analysis.instances) {
    const statementIndex = instance.statementIndex;
    const use = compiled.statements[statementIndex];
    const identity = instance.callee?.definitionIdentity;
    const callee = identity && runtime.definitionFor(identity);
    const calleeDocument = identity && runtime.documentFor(identity.documentId);
    if (instance.callerModuleDefinitionStatementId !== move.moduleId ||
        instance.calleeResolution !== "resolved" || use?.kind !== "moduleInstance" ||
        instance.identity?.documentId !== runtime.rootDocumentId ||
        instance.identity.localIdentity !== instance.statementId ||
        root.statementIdByStatementIndex.get(statementIndex) !== instance.statementId ||
        !callee || !identity || callee.statementId !== instance.callee?.definitionStatementId ||
        callee.statementIndex !== instance.callee.definitionStatementIndex ||
        calleeDocument?.statementIdByStatementIndex.get(callee.statementIndex) !== callee.statementId) continue;
    for (const binding of instance.parameterBindings) {
      if (binding.argumentIndex === null || binding.state !== "supplied" || binding.usesDefault ||
          binding.value?.kind !== "geometry" || binding.parameterValueType?.kind !== "point") continue;
      const arg = use.arguments[binding.argumentIndex];
      const formal = callee.parameters[binding.parameterIndex];
      if (!arg?.label || isModuleShorthandArgument(arg) || formal?.valueType?.kind !== "point" ||
          formal.parameterIndex !== binding.parameterIndex || arg.label !== formal.name ||
          binding.argumentLabel !== arg.label || binding.parameterName !== formal.name ||
          !sameSpan(binding.argumentSpan, arg.valueSpan)) continue;
      const ref = binding.value.reference;
      const target = ref.target;
      if (ref.source !== arg.value || ref.resolution !== "resolved" || ref.expectedGeometryKind !== "point" ||
          !sameSpan(ref.span, arg.valueSpan) || ref.coordinate !== null || target?.kind !== "sourceGeometry" ||
          target.geometryKind !== "point" || target.pointKey !== undefined ||
          target.stagePath?.length !== 1 || target.stagePath[0] !== "final" ||
          target.statementId !== move.pointId || root.statementIdByStatementIndex.get(target.statementIndex) !== move.pointId) continue;
      const physical = exactPhysicalSpan(compiled.spans, use, arg.valueSpan);
      const span = physical?.segments[0];
      if (!span || physical.sourceRevision !== sourceRevision || physical.segments.length !== 1 ||
          source.slice(span.from, span.to) !== arg.value) continue;
      const parsed = parseDslSourceReference(arg.value);
      if (parsed.kind !== "valid" || parsed.reference.pathText !== arg.value ||
          parsed.reference.property !== null || parsed.reference.occurrenceRange !== null ||
          parsed.reference.path.absolute) continue;
      const path = parsed.reference.path;
      const declaration = resolveSourceLexicalPath(namespace, statementIndex, path, { moduleBodyGeometry: true });
      if (declaration.kind !== "resolved" || declaration.declaration.kind !== "geometry" ||
          declaration.declaration.statement.kind !== "element" || declaration.declaration.statement.category !== "point" ||
          declaration.declaration.statementId !== move.pointId ||
          declaration.declaration.statementIndex !== target.statementIndex) continue;
      sites.push({ from: span.from, end: span.to, statementIndex, path, target: declaration.declaration,
        terminalIdentity: JSON.stringify(["supplied-point", move.pointId, instance.statementId,
          identity.documentId, identity.localIdentity, formal.parameterIndex, formal.name]), typedPointArgument: true });
    }
  }
  return sites;
};

/** An explicit declaration-backed point export has an independent public
 * slot identity. Never treat the key, shorthand, or an operand export as the
 * replaceable backing reference. */
export const modulePointExportMoveSites = (compiled: CompiledDslDocument, move: ModulePointMove) => {
  const owner = pointMoveAuthority(compiled, move);
  if (!owner) return [];
  return (owner.definition.sourceExportEntries ?? []).flatMap(slot => {
    if (slot.targetStatementId !== move.pointId || slot.shorthand || slot.referenceOperand ||
        slot.geometryOperand || slot.layerKeywordSpan || slot.directConstSpan) return [];
    const publicPoint = owner.definition.exports.find(entry =>
      entry.kind === "geometry" && entry.interfaceType === "point" && entry.name === slot.name &&
      entry.exportedStatementId === move.pointId && entry.sourceSlot?.blockStatementId === slot.blockStatementId &&
      entry.sourceSlot.entryIndex === slot.entryIndex);
    const block = compiled.statements[slot.blockStatementIndex];
    const physical = slot.targetPhysicalSpan;
    const span = physical?.segments[0];
    if (publicPoint?.kind !== "geometry" || block?.kind !== "moduleExportBlock" || physical?.sourceRevision !== owner.sourceRevision ||
        physical.segments.length !== 1 || !span ||
        owner.root.statementIdByStatementIndex.get(slot.blockStatementIndex) !== slot.blockStatementId) return [];
    return [{ statementIndex: slot.blockStatementIndex, from: span.from, end: span.to,
      identity: JSON.stringify([slot.blockStatementId, slot.entryIndex, slot.name, move.pointId, publicPoint.interfaceType]) }];
  });
};
