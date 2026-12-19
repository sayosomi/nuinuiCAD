import { splitDslTopLevelSpans } from "./dslParameterSpanScanner";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import type { CompiledDslDocument } from "./dslDocument";
import { constructionFor, isGeometryDeclarationCategory } from "./dslConstructions";
import { rootCompiledGeometryPropertyOccurrences } from "./dslCompiledGeometryProperty";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import type {
  ModuleGeometryPropertyReference,
  ModuleGeometryReferenceSemantic,
  ModuleGeometryReferenceSite,
  ModuleScalarExpressionSemantic,
  ModuleSemanticAnalysis
} from "./moduleSemanticTypes";
import { isDslOptionalValueType } from "./dslValueTypes";

export type DslAuthoredGeometrySemanticTarget =
  | {
      kind: "geometry-reference";
      sourceStatementIndex: number;
      reference: ModuleGeometryReferenceSemantic;
      referenceText: string;
      exactOccurrence?: "argument-label" | "export-entry";
      /** Existing value-side hit paired with an exact named geometry argument. */
      pairedArgumentValue?: true;
    }
  | {
      kind: "geometry-property";
      sourceStatementIndex: number;
      reference: ModuleGeometryPropertyReference;
      referenceText: string;
    };

type SourceRange = { from: number; to: number };
export type SemanticCandidate = DslAuthoredGeometrySemanticTarget & { range: SourceRange };

export const sourceAndCompiledMatch = (source: SourceSnapshot, compiled: CompiledDslDocument): boolean =>
  !source.normalizedSource.includes("\r") &&
  compiled.spans.sourceMap.source === source.normalizedSource &&
  compiled.spans.sourceMap.sourceRevision === source.sourceRevision &&
  compiled.statementMap?.sourceRevision === source.sourceRevision;

export const exactAuthoredGeometryRange = (
  source: SourceSnapshot,
  compiled: CompiledDslDocument,
  statementIndex: number,
  span: { start: number; end: number }
): SourceRange | null => {
  const statement = compiled.statements[statementIndex];
  if (!statement || statement.sourceRevision !== source.sourceRevision) return null;
  const physical = exactPhysicalSpan(compiled.spans, statement, span);
  if (physical?.sourceRevision !== source.sourceRevision || physical.segments.length !== 1) return null;
  const range = physical.segments[0];
  if (
    !range ||
    !Number.isInteger(range.from) ||
    !Number.isInteger(range.to) ||
    range.from < 0 ||
    range.to <= range.from ||
    range.to > source.normalizedSource.length
  ) return null;
  return range;
};

const statementIndexForId = (compiled: CompiledDslDocument, statementId: string): number | null =>
  compiled.statementMap?.statementIndexByStatementId?.get(statementId) ?? null;

const addExpressionCandidates = (
  source: SourceSnapshot,
  compiled: CompiledDslDocument,
  result: SemanticCandidate[],
  statementIndex: number,
  expression: ModuleScalarExpressionSemantic
) => {
  for (const reference of expression.geometryProperties) {
    const range = exactAuthoredGeometryRange(source, compiled, statementIndex, reference.span);
    if (!range) continue;
    result.push({
      kind: "geometry-property",
      sourceStatementIndex: statementIndex,
      reference,
      referenceText: source.normalizedSource.slice(range.from, range.to),
      range
    });
  }
  for (const argument of expression.geometryBuiltinArguments) {
    const range = exactAuthoredGeometryRange(source, compiled, statementIndex, argument.reference.span);
    if (!range) continue;
    result.push({
      kind: "geometry-reference",
      sourceStatementIndex: statementIndex,
      reference: argument.reference,
      referenceText: source.normalizedSource.slice(range.from, range.to),
      range
    });
  }
};

const addRootCompiledGeometryPropertyCandidates = (
  source: SourceSnapshot,
  compiled: CompiledDslDocument,
  result: SemanticCandidate[]
) => {
  for (const occurrence of rootCompiledGeometryPropertyOccurrences(compiled)) {
    const targetStatement = compiled.statements[occurrence.targetSourceOrder];
    const targetStatementId = compiled.statementMap?.statementIdByStatementIndex?.get(occurrence.targetSourceOrder);
    if (
      targetStatement?.kind !== "element" ||
      !isGeometryDeclarationCategory(targetStatement.category) ||
      !targetStatementId
    ) continue;
    const reference: ModuleGeometryPropertyReference = {
      geometryName: occurrence.elementName,
      property: occurrence.property,
      elementNameSpan: occurrence.elementNameSpan,
      propertySpan: occurrence.propertySpan,
      span: occurrence.span,
      target: {
        kind: "sourceGeometryProperty",
        statementId: targetStatementId,
        statementIndex: occurrence.targetSourceOrder,
        category: targetStatement.category,
        property: occurrence.property
      },
      type: isDslOptionalValueType(occurrence.type) ? null : occurrence.type,
      resolution: "resolved"
    };
    const range = exactAuthoredGeometryRange(source, compiled, occurrence.statementIndex, reference.span);
    if (!range) continue;
    result.push({
      kind: "geometry-property",
      sourceStatementIndex: occurrence.statementIndex,
      reference,
      referenceText: source.normalizedSource.slice(range.from, range.to),
      range
    });
  }
};

export const authoredGeometrySemanticCandidates = (
  source: SourceSnapshot,
  compiled: CompiledDslDocument,
  analysis: ModuleSemanticAnalysis,
  includeExactSites: boolean,
  selection: "reveal" | "reference-copy" = "reveal"
): readonly SemanticCandidate[] => {
  const result: SemanticCandidate[] = [];
  const seen = new Set<string>();
  const addReference = (
    statementIndex: number,
    reference: ModuleGeometryReferenceSemantic,
    span = reference.span,
    exactOccurrence?: "argument-label" | "export-entry",
    pairedArgumentValue?: true
  ) => {
    const range = exactAuthoredGeometryRange(source, compiled, statementIndex, span);
    if (!range) return;
    result.push({
      kind: "geometry-reference",
      sourceStatementIndex: statementIndex,
      reference,
      referenceText: source.normalizedSource.slice(range.from, range.to),
      ...(exactOccurrence ? { exactOccurrence } : {}),
      ...(pairedArgumentValue ? { pairedArgumentValue } : {}),
      range
    });
  };
  const resolvedAuthoredReference = (reference: ModuleGeometryReferenceSemantic) =>
    reference.target && (reference.resolution === "resolved" || reference.resolution === "deferred");

  const addGeometrySite = (statementIndex: number, site: ModuleGeometryReferenceSite, siblings: readonly ModuleGeometryReferenceSite[]) => {
    if (site.runtimeOnly) return;
    const statement = compiled.statements[statementIndex];
    const containingArgs = includeExactSites && site.parameterKey && site.reference.role !== "lineReferenceList" &&
      resolvedAuthoredReference(site.reference) && statement?.kind === "element"
      // Match the compiler's whole typed operand span to the authored attribute,
      // not its parameter spelling (some public labels map to internal keys).
      ? statement.attrs.filter(attr => attr.valueStart === site.span.start &&
        attr.valueEnd === site.span.end && attr.keyStart + attr.key.length < attr.valueStart)
      : [];
    const listArg = selection === "reference-copy" && includeExactSites && site.reference.role === "lineReferenceList" &&
      site.parameterKey && resolvedAuthoredReference(site.reference) && statement?.kind === "element"
      ? constructionFor(statement.category, statement.construction)?.args.find(arg =>
        (arg.parameterKey ?? arg.arg) === site.parameterKey) : undefined;
    const singletonAttrs = listArg && siblings.filter(other => !other.runtimeOnly &&
      other.parameterKey === site.parameterKey).length === 1 && statement?.kind === "element"
      ? statement.attrs.filter(attr => {
        if (attr.key !== listArg.arg) return false;
        const text = compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from)?.logicalText;
        if (!text || text[attr.valueStart] !== "[" || text[attr.valueEnd - 1] !== "]") return false;
        const members = splitDslTopLevelSpans(text, { start: attr.valueStart + 1, end: attr.valueEnd - 1 }, ",");
        if (members.at(-1)?.start === members.at(-1)?.end) members.pop();
        return members.length === 1 && members[0]!.start === site.reference.span.start &&
          members[0]!.end === site.reference.span.end;
      }) : [];
    const attr = containingArgs.length === 1 ? containingArgs[0]
      : singletonAttrs.length === 1 ? singletonAttrs[0] : undefined;
    addReference(statementIndex, site.reference, site.reference.span, undefined, attr ? true : undefined);
    if (attr) {
      addReference(statementIndex, site.reference, { start: attr.keyStart, end: attr.keyStart + attr.key.length }, "argument-label");
    }
  };
  const addExpression = (statementIndex: number, expression: ModuleScalarExpressionSemantic) =>
    addExpressionCandidates(source, compiled, result, statementIndex, expression);

  for (const [statementId, sites] of analysis.rootGeometryReferencesByStatementId) {
    const statementIndex = statementIndexForId(compiled, statementId);
    if (statementIndex === null) continue;
    // Evaluator-only self references can share the exact authored operand span.
    for (const site of sites) addGeometrySite(statementIndex, site, sites);
  }
  for (const [statementId, site] of analysis.rootScalarExpressionsByStatementId) {
    const statementIndex = statementIndexForId(compiled, statementId);
    if (statementIndex !== null) addExpression(statementIndex, site.expression);
  }
  addRootCompiledGeometryPropertyCandidates(source, compiled, result);
  for (const definition of analysis.definitions) {
    if (includeExactSites) {
      for (const exported of definition.exports) {
        const slot = exported.sourceSlot;
        if (exported.kind !== "geometry" || !slot || slot.layerKeywordSpan || slot.directConstSpan ||
            definition.sourceExportEntries?.[slot.entryIndex] !== slot ||
            statementIndexForId(compiled, slot.blockStatementId) !== slot.blockStatementIndex ||
            (definition.documentId && definition.documentId !== analysis.documentId) ||
            (exported.exportedIdentity && (exported.exportedIdentity.documentId !== analysis.documentId ||
              exported.exportedIdentity.localIdentity !== exported.exportedStatementId))) continue;
        const block = compiled.statements[slot.blockStatementIndex];
        if (block?.kind !== "moduleExportBlock" || block.enclosing?.statementIndex !== definition.statementIndex) continue;
        if (slot.geometryOperand) {
          // A direct export has a public slot identity, not a drawable. Use its
          // compiler-resolved operand, including any qualified instance path.
          if (resolvedAuthoredReference(slot.geometryOperand)) {
            addReference(slot.blockStatementIndex, slot.geometryOperand, slot.nameSpan, "export-entry");
            addReference(slot.blockStatementIndex, slot.geometryOperand, slot.targetSpan, "export-entry");
          }
          continue;
        }
        const destination = compiled.statements[slot.targetStatementIndex];
        if (slot.declarationStatementIds.length !== slot.targetSegments.length ||
            slot.targetStatementId !== exported.exportedStatementId ||
            slot.declarationStatementIds.at(-1) !== exported.exportedStatementId ||
            statementIndexForId(compiled, exported.exportedStatementId) !== slot.targetStatementIndex ||
            destination?.kind !== "element" || !isGeometryDeclarationCategory(destination.category)) continue;
        const geometryKind = destination.category === "point" ? "point" : "line";
        const reference: ModuleGeometryReferenceSemantic = {
          source: slot.name,
          span: slot.targetSpan,
          expectedGeometryKind: geometryKind,
          role: geometryKind === "point" ? "pointReference" : "lineReference",
          target: {
            kind: "sourceGeometry",
            statementId: exported.exportedStatementId,
            statementIndex: slot.targetStatementIndex,
            geometryKind,
            category: destination.category,
            ...(exported.exportedIdentity ? { identity: exported.exportedIdentity } : {})
          },
          coordinate: null,
          resolution: "resolved"
        };
        addReference(slot.blockStatementIndex, reference, slot.nameSpan, "export-entry");
        addReference(slot.blockStatementIndex, reference, slot.targetSpan, "export-entry");
      }
    }
    for (const body of definition.bodyStatements) {
      for (const site of body.geometryReferences) addGeometrySite(body.statementIndex, site, body.geometryReferences);
      for (const site of body.scalarExpressions) addExpression(body.statementIndex, site.expression);
      for (const hole of body.textTemplateHoles) addExpression(body.statementIndex, hole.expression);
    }
  }
  for (const instance of analysis.instancesByStatementId.values()) {
    for (const binding of instance.parameterBindings) {
      if (!binding.value) continue;
      if (binding.value.kind === "geometry") {
        const reference = binding.value.reference;
        const statement = compiled.statements[instance.statementIndex];
        const argument = statement?.kind === "moduleInstance" && binding.argumentIndex !== null
          ? statement.arguments[binding.argumentIndex] : undefined;
        const label = includeExactSites && argument?.label === binding.argumentLabel &&
          binding.state === "supplied" && resolvedAuthoredReference(reference) ? argument?.labelSpan : undefined;
        addReference(instance.statementIndex, reference, reference.span, undefined, label ? true : undefined);
        if (label) addReference(instance.statementIndex, reference, label, "argument-label");
      } else if (binding.value.kind === "scalar") addExpression(instance.statementIndex, binding.value.expression);
    }
  }

  if (selection === "reference-copy") return result;
  return result.filter((candidate) => {
    const key = `${candidate.kind}:${candidate.sourceStatementIndex}:${candidate.range.from}:${candidate.range.to}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

