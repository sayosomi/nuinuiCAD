import { authoredLogicalStatementIndexForRange } from "../dsl/sourceOwnership";
// Task 37: thin CompiledDslDocument adapter for the pure typed-binding rename
// safety analysis in src/scalars/typedRenameAnalysis.ts. Mirrors the
// relationship src/model/typedDependencyQueries.ts already has to Task 36's
// src/scalars/typedDependencyGraph.ts - the algorithm stays decoupled from
// CompiledDslDocument, this file only adapts one to the other.
import type { CompiledDslDocument } from "../dsl/dslDocument";
import type { DslModuleArgument } from "../dsl/dslTypes";
import { isModuleShorthandArgument } from "../dsl/dslModuleParser";
import { planRecordScalarLowering } from "../scalars/recordScalarLowering";
import type { BindingId } from "../scalars/bindingCatalog";
import { analyzeTypedBindingRename, type TypedRenameAnalysis, type TypedRenameSpan } from "../scalars/typedRenameAnalysis";
import { typedRenameReferenceLeaf } from "../scalars/typedRenameOccurrences";
import { buildExactRenameSplices, projectTypedRenameEdits, type TypedRenameSpliceEntry } from "./typedRenameSplice";
import { semanticRenameOccurrencesRemainStable } from "./semanticRenameOccurrenceProof";
import { applyLineSplices } from "./textPatch";
import { compileSourceSemanticRenameCandidate } from "./sourceSemanticRenameCandidate";
import { moduleSemanticStableFingerprint } from "./moduleSemanticRenameAnalysis";
import type { ModuleScalarExpressionSemantic, ModuleGeometryReferenceSemantic } from "../dsl/moduleSemanticTypes";
import { dslRequiredValueTypeOf, isDslGeometryValueType } from "../dsl/dslValueTypes";
import type { DslArraySemanticValue, GeometryArraySemanticValue } from "../dsl/geometryArraySemantics";
import { createDslSemanticOccurrenceIndex, semanticIdentityForModuleTarget } from "../dsl/dslSemanticOccurrenceIndex";
import { moduleCollectionSourceTarget } from "../dsl/moduleSemanticEditor";
import { physicalToLogicalOffset } from "../dsl/logicalStatementSourceMap";

export type { TypedRenameAnalysis, TypedRenameAnalysisRejected, TypedRenameSpan } from "../scalars/typedRenameAnalysis";

export type AnalyzeTypedBindingRenameInDocumentInput = {
  compiled: CompiledDslDocument;
  targetBindingId: BindingId;
  newName: string;
};

export const analyzeTypedBindingRenameInDocument = ({
  compiled,
  targetBindingId,
  newName
}: AnalyzeTypedBindingRenameInDocumentInput): TypedRenameAnalysis => {
  if (!compiled.bindingAnalysis) {
    return { verdict: "rejected", reason: "target-not-found", detail: { targetBindingId } };
  }
  const target = compiled.bindingAnalysis.catalog.bindingsById.get(targetBindingId);
  const shorthandCompositeSpans: Array<{ statementIndex: number; span: { start: number; end: number } }> = [];
  const moduleOccurrencesResult = compiled.moduleSemanticAnalysis
    ? moduleBindingOccurrences(compiled, targetBindingId, newName, shorthandCompositeSpans)
    : [];
  const moduleExportNameOverlapsRename = Boolean(target && compiled.moduleSemanticAnalysis?.definitions.some((definition) =>
    definition.exports.some((entry) => entry.name === target.name || entry.name === newName)
  ));
  const moduleNamespaceTouchesTarget = moduleOccurrencesResult === null ||
    moduleOccurrencesResult.length > 0 || moduleExportNameOverlapsRename;
  const namespace = compiled.sourceLexicalNamespace;
  const records = namespace?.recordSemanticAnalysis;
  const defaults = namespace && records && [...records.definitionsByStatementId.values()].some(definition =>
    definition.fields.some(field => field.defaultInitializer)
  ) ? planRecordScalarLowering({ analysis: records, sourceNamespace: namespace }) : undefined;
  const synthesizedInitializers = defaults ? new Set([
    ...defaults.initializers.filter(initializer => initializer.sourceStatementIndex !== undefined).map(initializer => initializer.bindingId),
    ...defaults.foreignDefaultSlots.map(slot => slot.bindingId)
  ]) : undefined;
  // A default's source occurrences are collected from its definition by the
  // semantic index. Runtime field copies are not authored initializers.
  const authoredScalarProgram = synthesizedInitializers?.size && compiled.scalarProgram
    ? { ...compiled.scalarProgram, statements: compiled.scalarProgram.statements.filter(statement => !synthesizedInitializers.has(statement.bindingId)) }
    : compiled.scalarProgram;
  const analysis = analyzeTypedBindingRename({
    catalog: compiled.bindingAnalysis.catalog,
    statements: compiled.statements,
    targetBindingId,
    newName,
    scalarProgram: authoredScalarProgram,
    propertyBindings: compiled.propertyBindings,
    textTemplates: compiled.textTemplates,
    numericBindings: compiled.numericBindings,
    // An unrelated Module export must not disable qualified replay. Keep the
    // conservative guard when Module semantics reference this target or export
    // its old/proposed leaf, since the pure typed catalog cannot mirror that
    // overlay.
    // The full candidate compile, Module fingerprint, and typed identity
    // comparison below remain authoritative for all replayed occurrences.
    allowQualifiedNamespaceReplay: !moduleNamespaceTouchesTarget
  });
  if (analysis.verdict === "rejected") return analysis;

  if (!moduleOccurrencesResult) {
    return {
      verdict: "rejected",
      reason: "capture",
      detail: { kind: "module-semantic", span: target?.nameSpan ?? { start: 0, end: 0 }, name: target?.name ?? "" }
    };
  }
  const moduleOccurrences = moduleOccurrencesResult;
  // Multiple typed producers can describe the same authored identifier (for
  // example a scalar initializer and a lowered numeric argument). Admit one
  // canonical edit only when their exact physical projections agree. Keep
  // conflicting evidence fail-closed; do not weaken the splice boundary.
  const byLogicalRange = new Map<string, TypedRenameSpan>();
  for (const occurrence of [...analysis.occurrences, ...moduleOccurrences]) {
    const key = `${occurrence.statementIndex}:${occurrence.span.start}:${occurrence.span.end}`;
    const prior = byLogicalRange.get(key);
    if (prior) {
      const left = projectTypedRenameEdits(compiled.spans.sourceMap.source, compiled, [prior]);
      const right = projectTypedRenameEdits(compiled.spans.sourceMap.source, compiled, [occurrence]);
      if (!left.ok || !right.ok || JSON.stringify(left.edits) !== JSON.stringify(right.edits)) {
        return { verdict: "rejected", reason: "capture", detail: {
          kind: "module-semantic", span: target?.nameSpan ?? { start: 0, end: 0 }, name: target?.name ?? ""
        }};
      }
    } else byLogicalRange.set(key, occurrence);
  }
  const occurrences = [...byLogicalRange.values()];
  // Lowered numeric inputs can carry both collection names and scalar index
  // references outside the ordinary dependency occurrences. Reuse the source
  // occurrence owner, retaining any existing shorthand expansion as a whole.
  if (target) {
    const seen = new Set(occurrences.map((entry) => `${entry.statementIndex}:${entry.span.start}:${entry.span.end}`));
    for (const occurrence of createDslSemanticOccurrenceIndex(compiled).occurrences) {
      if (occurrence.kind !== "reference" || occurrence.identity.kind !== "typed" || occurrence.identity.bindingId !== targetBindingId) continue;
      const statementIndex = authoredLogicalStatementIndexForRange({
        normalizedSource: compiled.spans.sourceMap.source,
        sourceRevision: compiled.spans.sourceMap.sourceRevision
      }, compiled, occurrence);
      if (statementIndex === null) {
        return { verdict: "rejected", reason: "capture", detail: { kind: "module-semantic", span: target.nameSpan!, name: target.name } };
      }
      const statement = compiled.statements[statementIndex];
      const logical = statement && compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
      const start = logical && physicalToLogicalOffset(compiled.spans.sourceMap, logical, occurrence.from);
      const end = logical && physicalToLogicalOffset(compiled.spans.sourceMap, logical, occurrence.to);
      if (start === undefined || start === null || end === undefined || end === null) {
        return { verdict: "rejected", reason: "capture", detail: { kind: "module-semantic", span: target.nameSpan!, name: target.name } };
      }
      const key = `${statementIndex}:${start}:${end}`;
      const coveredByShorthand = shorthandCompositeSpans.some((entry) =>
        entry.statementIndex === statementIndex && entry.span.start <= start && end <= entry.span.end
      );
      if (seen.has(key) || coveredByShorthand) continue;
      seen.add(key);
      occurrences.push({ kind: "module-semantic", statementIndex, span: { start, end }, oldName: target.name, newName });
    }
  }
  const combined = { ...analysis, occurrences };
  if (!target || !combined.declarationSpan) return combined;
  const exactEdits = projectTypedRenameEdits(compiled.spans.sourceMap.source, compiled, [
    { statementIndex: target.statementIndex, span: combined.declarationSpan, oldName: target.name, newName },
    ...combined.occurrences
  ] as readonly TypedRenameSpliceEntry[]);
  const spliceAnalysis = exactEdits.ok ? buildExactRenameSplices(compiled.spans.sourceMap.source, exactEdits.edits) : exactEdits;
  if (!exactEdits.ok || !spliceAnalysis.ok) {
    return { verdict: "rejected", reason: "capture", detail: { kind: "module-semantic", span: combined.declarationSpan, name: target.name } };
  }
  let candidateSource: string;
  try {
    candidateSource = applyLineSplices(compiled.spans.sourceMap.source, spliceAnalysis.splices);
  } catch {
    return { verdict: "rejected", reason: "capture", detail: { kind: "module-semantic", span: combined.declarationSpan, name: target.name } };
  }
  const after = compileSourceSemanticRenameCandidate(candidateSource, compiled);
  // Preserve the entire canonical occurrence set, not just the typed
  // binding identities in source order. The typed and Module fingerprints
  // still validate expression structure and runtime dependency semantics.
  if (!after || after.diagnostics.length > 0 || moduleSemanticStableFingerprint(after) !== moduleSemanticStableFingerprint(compiled) ||
      !semanticRenameOccurrencesRemainStable(compiled, after, exactEdits.edits)) {
    return { verdict: "rejected", reason: "capture", detail: { kind: "module-semantic", span: combined.declarationSpan, name: target.name } };
  }
  return combined;
};

const shorthandTypedRenameSpan = (
  statementIndex: number,
  argument: DslModuleArgument,
  reference: Pick<ModuleScalarExpressionSemantic["references"][number],"nameSpan">,
  newName: string
): TypedRenameSpan | null => {
  if (!isModuleShorthandArgument(argument) ||
    argument.valueSpan.start !== reference.nameSpan.start ||
    argument.valueSpan.end !== reference.nameSpan.end) return null;

  return {
    kind: "module-semantic",
    statementIndex,
    span: argument.valueSpan,
    oldName: argument.value,
    newName: `${argument.value}: ${newName}`
  };
};

const moduleBindingOccurrences = (
  compiled: CompiledDslDocument,
  bindingId: BindingId,
  newName: string,
  shorthandCompositeSpans: Array<{ statementIndex: number; span: { start: number; end: number } }>
): TypedRenameSpan[] | null => {
  // The explicit local array below keeps this adapter's output type inferred
  // from the reviewed typed-rename span contract without introducing a second
  // Binding resolver for inert module bodies.
  const result: TypedRenameSpan[] = [];
  const seen = new Set<string>();
  let unpatchableReference = false;
  const addExpression = (
    statementIndex: number,
    expression: ModuleScalarExpressionSemantic | null,
    argument?: DslModuleArgument
  ) => {
    if (!expression) return;
    for (const reference of expression.references) {
      if (reference.target?.kind !== "documentBinding" || reference.target.bindingId !== bindingId) continue;
      const leaf = typedRenameReferenceLeaf(reference.name, reference.nameSpan);
      if (!leaf) {
        unpatchableReference = true;
        continue;
      }
      const shorthand = argument
        ? shorthandTypedRenameSpan(statementIndex, argument, reference, newName)
        : null;
      const span = shorthand?.span ?? leaf.span;
      const key = `${statementIndex}:${span.start}:${span.end}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (shorthand) shorthandCompositeSpans.push({ statementIndex, span: shorthand.span });
      result.push(shorthand ?? {
        kind: "module-semantic",
        statementIndex,
        span: leaf.span,
        oldName: leaf.leafName,
        newName
      });
    }
  };
  const addGeometry = (statementIndex: number, reference: ModuleGeometryReferenceSemantic) => {
    addExpression(statementIndex, reference.coordinate?.x ?? null);
    addExpression(statementIndex, reference.coordinate?.y ?? null);
  };
  const analysis = compiled.moduleSemanticAnalysis;
  if (!analysis) return result;
  for (const definition of analysis.definitions) {
    for (const parameter of definition.parameters) addExpression(definition.statementIndex, parameter.defaultExpression);
    for (const body of definition.bodyStatements) {
      for (const site of body.scalarExpressions) addExpression(body.statementIndex, site.expression);
      for (const site of body.textTemplateHoles) addExpression(body.statementIndex, site.expression);
      for (const site of body.geometryReferences) addGeometry(body.statementIndex, site.reference);
    }
  }
  for (const instance of analysis.instances) {
    const statement = compiled.statements[instance.statementIndex];
    for (const binding of instance.parameterBindings) {
      if (binding.argumentIndex === null) continue;
      const argument = statement?.kind === "moduleInstance"
        ? statement.arguments[binding.argumentIndex]
        : undefined;
      if (binding.value?.kind === "scalar") addExpression(instance.statementIndex, binding.value.expression, argument);
      else if (binding.value?.kind === "geometry") addGeometry(instance.statementIndex, binding.value.reference);
      else if (binding.value?.kind === "collection" && argument && isModuleShorthandArgument(argument)) {
        const target=moduleCollectionSourceTarget(compiled,binding.value.targetValueId);
        const identity=target&&semanticIdentityForModuleTarget(compiled,target);
        if(identity?.kind==="typed"&&identity.bindingId===bindingId){
          const shorthand=shorthandTypedRenameSpan(instance.statementIndex,argument,{nameSpan:binding.value.span},newName);
          if(!shorthand){unpatchableReference=true;continue;}
          shorthandCompositeSpans.push({statementIndex:instance.statementIndex,span:shorthand.span});
          result.push(shorthand);
        }
      }
    }
  }
  for (const [statementId, sites] of analysis.rootGeometryReferencesByStatementId) {
    const statement = compiled.statementMap?.statementIndexByStatementId?.get(statementId);
    if (statement === undefined) continue;
    for (const site of sites) addGeometry(statement, site.reference);
  }
  for (const [statementId, site] of analysis.rootScalarExpressionsByStatementId) {
    const statementIndex = compiled.statementMap?.statementIndexByStatementId?.get(statementId);
    const statement = statementIndex === undefined ? undefined : compiled.statements[statementIndex];
    if (statementIndex === undefined || statement?.kind !== "typedDeclaration" || !isDslGeometryValueType(dslRequiredValueTypeOf(statement.valueType))) continue;
    addExpression(statementIndex, site.expression);
  }
  const addCollectionControlFlow = (
    statementIndex: number,
    value: DslArraySemanticValue<unknown> | GeometryArraySemanticValue<unknown>
  ): void => {
    if (value.kind === "if") {
      addExpression(statementIndex, value.condition ?? null);
      addCollectionControlFlow(statementIndex, value.thenValue);
      addCollectionControlFlow(statementIndex, value.elseValue);
      return;
    }
    if (value.kind === "match") {
      addExpression(statementIndex, value.scrutinee ?? null);
      for (const arm of value.arms) addCollectionControlFlow(statementIndex, arm.value);
    }
  };
  const collectionAnalysis = compiled.sourceLexicalNamespace?.geometryArraySemanticAnalysis;
  for (const value of collectionAnalysis?.genericValues ?? []) {
    const statementIndex = compiled.statementMap?.statementIndexByStatementId?.get(value.statementId);
    if (statementIndex !== undefined && value.value) addCollectionControlFlow(statementIndex, value.value);
  }
  for (const value of collectionAnalysis?.values ?? []) {
    const statementIndex = compiled.statementMap?.statementIndexByStatementId?.get(value.statementId);
    if (statementIndex !== undefined && value.value) addCollectionControlFlow(statementIndex, value.value);
  }
  return unpatchableReference ? null : result;
};
