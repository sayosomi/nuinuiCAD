import { authoredReadOnlyRangeMatches } from "./sourceOwnership";
import { queryDslLocalArgumentUse } from "./dslLocalArgumentQueries";
import { classifyDslCaretHit } from "./dslCaretTarget";
import type { BindingAnalysis } from "../scalars/bindingAnalysis";
import { parsePropertyBindingOccurrenceKey } from "../scalars/propertyBindingCompiler";
import { geometryPropertiesIn } from "../scalars/typedDependencyGraph";
import type { ScalarExpressionAst } from "../scalars/expressionAst";
import type { TypedScalarExpression } from "../scalars/typedExpressionAst";
import type { CompiledDslDocument } from "./dslDocument";
import {
  createDslSemanticOccurrenceIndex,
  dslSemanticDeclarationRange,
  dslSemanticIdentityKey,
  dslSemanticReferenceOccurrenceAt,
  type DslSemanticIdentity,
  type DslSemanticOccurrence,
  type DslSemanticOccurrenceIndex
} from "./dslSemanticOccurrenceIndex";
import type { SourceRevision, SourceSnapshot } from "./logicalStatementSourceMap";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import { numericConstructionInputReferenceAt } from "./dslConstructionInputMetadata";
import { parseDslAuthoredGeometryOperandReference, parseDslSourceReference, parseDslSourceReferenceAt, readDslReferencePathSegments } from "./dslReferenceTokens";
import { dslRequiredValueTypeOf, isDslGeometryValueType } from "./dslValueTypes";

export type DslDefinitionRange = { from: number; to: number };

export type DslDefinitionSemanticSnapshot = {
  /** Source revision that produced this semantic snapshot. */
  sourceRevision: SourceRevision;
  /** Optional exact source proof. When omitted, compiled.spans.sourceMap.source is used. */
  sourceText?: string;
  /** Production source semantics for the exact source snapshot. */
  compiled?: CompiledDslDocument;
  /** Optional explicit binding analysis for callers that already hold it. */
  bindingAnalysis?: BindingAnalysis;
};

export type DslDefinitionQueryInput = {
  source: SourceSnapshot;
  position: number;
  semantic?: DslDefinitionSemanticSnapshot;
};

export type DslDefinitionQueryResult = {
  /** Exact source range of the reference identifier, excluding surrounding syntax. */
  referenceRange: DslDefinitionRange;
  /** Exact source range of the resolved declaration identifier. */
  declarationRange: DslDefinitionRange;
};

const semanticSourceText = (semantic: DslDefinitionSemanticSnapshot) =>
  semantic.sourceText ?? semantic.compiled?.spans.sourceMap.source;

const semanticIsExact = (source: SourceSnapshot, semantic: DslDefinitionSemanticSnapshot | undefined) => {
  if (!semantic || semantic.sourceRevision !== source.sourceRevision) return false;
  if (semanticSourceText(semantic) !== source.normalizedSource) return false;
  // An explicit sourceText is useful as a proof carried beside a semantic
  // result, but it cannot make a compiled source map from a different source
  // safe for source-range projection.
  return !semantic.compiled || (
    semantic.compiled.spans.sourceMap.source === source.normalizedSource &&
    semantic.compiled.spans.sourceMap.sourceRevision === source.sourceRevision
  );
};

const exactPhysicalRange = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  span: { start: number; end: number }
): DslDefinitionRange | null => {
  const statement = compiled.statements[statementIndex];
  if (!statement) return null;
  const physical = exactPhysicalSpan(compiled.spans, statement, span);
  return physical?.segments.length === 1 ? physical.segments[0] ?? null : null;
};

const uniqueReferenceIdentityAtRange = (
  index: DslSemanticOccurrenceIndex,
  range: DslDefinitionRange
): DslSemanticIdentity | null => {
  const identities = new Map<string, DslSemanticIdentity>();
  for (const occurrence of index.occurrences) {
    if (occurrence.kind !== "reference" || occurrence.from !== range.from || occurrence.to !== range.to) continue;
    identities.set(dslSemanticIdentityKey(occurrence.identity), occurrence.identity);
  }
  return identities.size === 1 ? identities.values().next().value ?? null : null;
};

const isGeometryTargetIdentity = (compiled: CompiledDslDocument, identity: DslSemanticIdentity): boolean => {
  if (identity.kind === "element") {
    const element = compiled.document?.elements.find((candidate) => candidate.id === identity.elementId);
    return !!element && element.type !== "group" && element.type !== "conditionalGroup" &&
      element.type !== "forGroup" && element.type !== "moduleInstance";
  }
  if (identity.kind === "typed") {
    const binding = compiled.bindingAnalysis?.catalog.bindingsById.get(identity.bindingId);
    return isDslGeometryValueType(dslRequiredValueTypeOf(binding?.declaredType));
  }
  if (identity.kind !== "module" || identity.target.kind !== "moduleSource") return false;
  const statementIndex = compiled.statementMap?.statementIndexByStatementId?.get(identity.target.statementId);
  const statement = statementIndex === undefined ? undefined : compiled.statements[statementIndex];
  return statement?.kind === "typedDeclaration" && isDslGeometryValueType(dslRequiredValueTypeOf(statement.valueType));
};

const partDeclarationKind = (compiled: CompiledDslDocument, identity: DslSemanticIdentity) => {
  if (identity.kind !== "element") return undefined;
  const statementIndex = [...(compiled.statementMap?.elementIdByStatementIndex ?? [])]
    .find(([, elementId]) => elementId === identity.elementId)?.[0];
  const statement = statementIndex === undefined ? undefined : compiled.statements[statementIndex];
  return statement?.kind === "element" ? statement.extractPart?.declaration : undefined;
};

const finalGeometryDeclarationRangeForPath = (
  compiled: CompiledDslDocument,
  index: DslSemanticOccurrenceIndex,
  pathRange: DslDefinitionRange
): DslDefinitionRange | null => {
  const source = compiled.spans.sourceMap.source;
  const path = readDslReferencePathSegments(source, pathRange.from, pathRange.to);
  if (path.kind !== "valid" || path.end !== pathRange.to) return null;

  let finalIdentity: DslSemanticIdentity | null = null;
  for (const segment of path.segments) {
    const identity = uniqueReferenceIdentityAtRange(index, { from: segment.start, to: segment.end });
    if (!identity) return null;
    finalIdentity = identity;
  }
  if (!finalIdentity || !isGeometryTargetIdentity(compiled, finalIdentity)) return null;
  return dslSemanticDeclarationRange(index, finalIdentity);
};

type GeometryPathReferenceEvidence = "resolved" | "resolvedNonNumericProperty" | "unsafe" | "none";

const hasTypedChoiceGeometryPath = (
  compiled: CompiledDslDocument,
  pathRange: DslDefinitionRange,
  elementId: string
): boolean => {
  const matchesExpression = (statementIndex: number, expression: TypedScalarExpression) =>
    geometryPropertiesIn(expression, { authoredOnly: true }).some((property) => {
      if (property.type?.kind !== "choice" || property.elementId !== elementId) return false;
      const name = exactPhysicalRange(compiled, statementIndex, property.elementNameSpan);
      return name?.from === pathRange.from && name.to === pathRange.to;
    });
  for (const [key, source] of compiled.propertyBindings ?? []) {
    const occurrence = parsePropertyBindingOccurrenceKey(key);
    if (occurrence && source.kind === "expression" && matchesExpression(occurrence.statementIndex, source.expression)) return true;
  }
  for (const [key, expression] of compiled.conditionalGroupConditions ?? []) {
    const occurrence = parsePropertyBindingOccurrenceKey(key);
    if (occurrence && matchesExpression(occurrence.statementIndex, expression)) return true;
  }
  for (const [key, template] of compiled.textTemplates ?? []) {
    const occurrence = parsePropertyBindingOccurrenceKey(key);
    if (occurrence && template.segments.some((segment) =>
      segment.kind === "hole" && segment.holeKind !== "numeric" &&
      matchesExpression(occurrence.statementIndex, segment.expression)
    )) return true;
  }
  return false;
};

const semanticTargetKind = (target: unknown): string | null =>
  typeof target === "object" && target !== null && "kind" in target && typeof target.kind === "string"
    ? target.kind
    : null;

const geometryPathReferenceEvidence = (
  compiled: CompiledDslDocument,
  pathRange: DslDefinitionRange
): GeometryPathReferenceEvidence => {
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  if (!analysis) return "none";
  const source = compiled.spans.sourceMap.source;
  let matched = false;
  let unsafe = false;
  let resolvedGeometryReference = false;
  let resolvedNumericProperty = false;
  let resolvedChoiceProperty = false;
  let resolvedNonNumericProperty = false;

  const consider = (
    statementIndex: number,
    nameSpan: { start: number; end: number },
    isResolved: boolean,
    hasTarget: boolean
  ) => {
    const name = exactPhysicalRange(compiled, statementIndex, nameSpan);
    if (!name || name.from !== pathRange.from || name.to !== pathRange.to) return;
    matched = true;
    if (!isResolved || !hasTarget) unsafe = true;
    else resolvedGeometryReference = true;
  };

  const considerExpression = (
    statementIndex: number,
    expression: { geometryProperties: readonly {
      elementNameSpan: { start: number; end: number };
      resolution: string;
      target: unknown;
      type: { kind: string } | null;
    }[] }
  ) => {
    for (const property of expression.geometryProperties) {
      if (semanticTargetKind(property.target) === "recordField") continue;
      const name = exactPhysicalRange(compiled, statementIndex, property.elementNameSpan);
      if (!name || name.from !== pathRange.from || name.to !== pathRange.to) continue;
      matched = true;
      if (property.resolution !== "resolved" || property.target === null) {
        unsafe = true;
      } else if (property.type?.kind === "number") {
        resolvedNumericProperty = true;
      } else if (property.type?.kind === "choice") {
        resolvedChoiceProperty = true;
      } else {
        resolvedNonNumericProperty = true;
      }
    }
  };

  const considerGeometryReference = (
    statementIndex: number,
    reference: {
      span: { start: number; end: number };
      nameSpan?: { start: number; end: number };
      resolution: string;
      target: unknown;
    }
  ) => {
    let nameSpan = reference.nameSpan;
    if (!nameSpan) {
      const full = exactPhysicalRange(compiled, statementIndex, reference.span);
      if (!full) return;
      const parsed = parseDslSourceReference(source.slice(full.from, full.to));
      if (parsed.kind !== "valid") return;
      nameSpan = {
        start: reference.span.start + parsed.reference.pathRange.start,
        end: reference.span.start + parsed.reference.pathRange.end
      };
    }
    consider(statementIndex, nameSpan, reference.resolution === "resolved", reference.target !== null);
  };

  for (const [statementId, site] of analysis.rootScalarExpressionsByStatementId) {
    const statementIndex = compiled.statementMap?.statementIndexByStatementId?.get(statementId);
    if (statementIndex !== undefined) considerExpression(statementIndex, site.expression);
  }
  for (const [statementId, sites] of analysis.rootElementScalarExpressionsByStatementId) {
    const statementIndex = compiled.statementMap?.statementIndexByStatementId?.get(statementId);
    if (statementIndex === undefined) continue;
    for (const site of sites) considerExpression(statementIndex, site.expression);
  }
  for (const [statementId, sites] of analysis.rootGeometryReferencesByStatementId) {
    const statementIndex = compiled.statementMap?.statementIndexByStatementId?.get(statementId);
    if (statementIndex === undefined) continue;
    for (const site of sites) considerGeometryReference(statementIndex, site.reference);
  }
  for (const definition of analysis.definitions) {
    for (const body of definition.bodyStatements) {
      for (const site of body.scalarExpressions) considerExpression(body.statementIndex, site.expression);
      for (const site of body.textTemplateHoles) considerExpression(body.statementIndex, site.expression);
      for (const site of body.geometryReferences) considerGeometryReference(body.statementIndex, site.reference);
    }
  }

  if (unsafe) return "unsafe";
  if (resolvedGeometryReference || resolvedNumericProperty || resolvedChoiceProperty) return "resolved";
  if (matched && resolvedNonNumericProperty) return "resolvedNonNumericProperty";
  return "none";
};

type GeometryPropertyDefinitionAt =
  | { matched: false }
  | { matched: true; hit: "inside" | "terminal"; result: DslDefinitionQueryResult | null };

const geometryPropertyDefinitionAt = (
  compiled: CompiledDslDocument,
  index: DslSemanticOccurrenceIndex,
  position: number
): GeometryPropertyDefinitionAt => {
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  if (!analysis) return { matched: false };
  const source = compiled.spans.sourceMap.source;
  const results = new Map<string, DslDefinitionQueryResult>();
  const matched = { rank: 0 };

  const considerProperty = (
    statementIndex: number,
    nameSpan: { start: number; end: number },
    propertySpan: { start: number; end: number },
    propertyName: string | null,
    propertyType: { kind: string } | null,
    resolved: boolean,
    hasTarget: boolean,
    standalone: boolean,
    referenceRange?: DslDefinitionRange
  ) => {
    if (!propertyName || (
      propertyName !== "start" && propertyName !== "end" && propertyName !== "length" &&
      propertyType?.kind !== "number" && propertyType?.kind !== "choice"
    )) return;
    const property = exactPhysicalRange(compiled, statementIndex, propertySpan);
    if (!property) return;
    const hit = classifyDslCaretHit(property, position, source.length);
    const rank = hit === "inside" ? 2 : hit === "terminal" ? 1 : 0;
    if (rank === 0 || rank < matched.rank) return;
    const name = exactPhysicalRange(compiled, statementIndex, nameSpan);
    if (!name) return;
    const path = readDslReferencePathSegments(source, name.from, name.to);
    if (path.kind !== "valid") return;
    // An embedded numeric member on a single-segment receiver is a value
    // operand. Standalone property access and qualified paths can navigate.
    if (!standalone && propertyType?.kind === "number" && path.segments.length === 1) return;
    const finalSegment = path.segments[path.segments.length - 1];
    const finalIdentity = finalSegment
      ? uniqueReferenceIdentityAtRange(index, { from: finalSegment.start, to: finalSegment.end })
      : null;
    if (!finalIdentity || (!isGeometryTargetIdentity(compiled, finalIdentity) && partDeclarationKind(compiled, finalIdentity) === undefined)) return;
    if (rank > matched.rank) {
      results.clear();
      matched.rank = rank;
    }
    if (!resolved || !hasTarget) return;
    const declarationRange = finalGeometryDeclarationRangeForPath(compiled, index, name);
    if (!declarationRange) return;
    const reference = referenceRange ?? property;
    results.set(`${reference.from}:${reference.to}:${declarationRange.from}:${declarationRange.to}`, {
      referenceRange: reference,
      declarationRange
    });
  };

  const considerScalarExpression = (statementIndex: number, expression: { ast: ScalarExpressionAst; geometryProperties: readonly {
    elementNameSpan: { start: number; end: number };
    propertySpan: { start: number; end: number };
    property: string;
    resolution: string;
    target: unknown;
    type: { kind: string } | null;
  }[] }) => {
    const finalPostfix = expression.ast.kind === "referenceAccess" ? expression.ast.postfix.at(-1) : undefined;
    for (const property of expression.geometryProperties) {
      const standalone = expression.ast.kind === "geometryProperty" ||
        (finalPostfix?.kind === "geometry" && !finalPostfix.optional &&
          expression.ast.span.start === property.elementNameSpan.start &&
          finalPostfix.nameRange.end === property.propertySpan.end);
      let receiverSpan = property.elementNameSpan;
      if (analysis.stagedRootScalarReferenceRoles && property.resolution === "resolved" &&
          semanticTargetKind(property.target) === "sourceGeometryProperty") {
        const name = exactPhysicalRange(compiled, statementIndex, receiverSpan);
        const parsed = name && parseDslSourceReferenceAt(source, name.from, name.to, { rolePostfix: true });
        const suffix = parsed?.kind === "valid" && parsed.end === name?.to ? parsed.reference.postfix : undefined;
        const member = suffix?.length === 1 ? suffix[0] : undefined;
        if (name && member?.kind === "member" && !member.optional) {
          const identity = uniqueReferenceIdentityAtRange(index, { from: member.nameRange.start, to: member.nameRange.end });
          if (identity && partDeclarationKind(compiled, identity)) {
            receiverSpan = {
              start: receiverSpan.start + member.nameRange.start - name.from,
              end: receiverSpan.start + member.nameRange.end - name.from
            };
          }
        }
      }
      considerProperty(
        statementIndex,
        receiverSpan,
        property.propertySpan,
        property.property,
        property.type,
        property.resolution === "resolved",
        property.target !== null && semanticTargetKind(property.target) !== "recordField",
        standalone
      );
    }
  };

  for (const [statementId, site] of analysis.rootScalarExpressionsByStatementId) {
    const statementIndex = compiled.statementMap?.statementIndexByStatementId?.get(statementId);
    if (statementIndex !== undefined) considerScalarExpression(statementIndex, site.expression);
  }
  for (const [statementId, sites] of analysis.rootElementScalarExpressionsByStatementId) {
    const statementIndex = compiled.statementMap?.statementIndexByStatementId?.get(statementId);
    if (statementIndex === undefined) continue;
    for (const site of sites) considerScalarExpression(statementIndex, site.expression);
  }
  const considerGeometryReference = (
    statementIndex: number, reference: import("./moduleSemanticTypes").ModuleGeometryReferenceSemantic
  ) => {
    const full = exactPhysicalRange(compiled, statementIndex, reference.span);
    if (!full) return;
    const text = source.slice(full.from, full.to);
    const authored = analysis.stagedRootScalarReferenceRoles ? parseDslAuthoredGeometryOperandReference(text) : null;
    const parsed = authored ? { kind: "valid" as const, reference: authored } : parseDslSourceReference(text);
    if (parsed.kind !== "valid" || !parsed.reference.propertyRange) return;
    const toLogical = (range: { start: number; end: number }) => ({
      start: reference.span.start + range.start, end: reference.span.start + range.end
    });
    const member = authored?.postfix?.[0];
    const receiver = member?.kind === "member" ? toLogical(member.nameRange) :
      reference.nameSpan ?? toLogical(parsed.reference.pathRange);
    considerProperty(
      statementIndex,
      receiver,
      toLogical(parsed.reference.propertyRange),
      parsed.reference.property,
      null,
      reference.resolution === "resolved" || (authored !== null && reference.resolution === "deferred"),
      reference.target !== null,
      true,
      { from: full.from + parsed.reference.propertyRange.start, to: full.from + parsed.reference.propertyRange.end }
    );
  };

  for (const definition of analysis.definitions) {
    for (const body of definition.bodyStatements) {
      for (const site of body.scalarExpressions) considerScalarExpression(body.statementIndex, site.expression);
      for (const site of body.textTemplateHoles) considerScalarExpression(body.statementIndex, site.expression);
      for (const site of body.geometryReferences) considerGeometryReference(body.statementIndex, site.reference);
    }
  }
  for (const [statementId, references] of analysis.rootGeometryReferencesByStatementId) {
    const statementIndex = compiled.statementMap?.statementIndexByStatementId?.get(statementId);
    if (statementIndex === undefined) continue;
    for (const site of references) considerGeometryReference(statementIndex, site.reference);
  }

  if (!matched.rank) return { matched: false };
  return { matched: true, hit: matched.rank === 2 ? "inside" : "terminal",
    result: results.size === 1 ? results.values().next().value ?? null : null };
};

const qualifiedPathDefinitionRangeAt = (
  compiled: CompiledDslDocument,
  index: DslSemanticOccurrenceIndex,
  occurrence: DslSemanticOccurrence
): { qualified: boolean; declarationRange: DslDefinitionRange | null } => {
  const source = compiled.spans.sourceMap.source;
  // A wildcard's trailing ::* is a selector operator, not an incomplete
  // qualified name. The compiled set proof already owns each exact segment.
  if (occurrence.identity.kind === "source") {
    const identity = occurrence.identity.statementId;
    for (const plan of compiled.sourceLexicalNamespace?.geometrySetPlans?.values() ?? []) {
      for (const selection of plan.selectors) {
        if (selection.selector.kind !== "namespaceWildcard") continue;
        const spans=selection.selector.segmentPhysicalSpans;
        if(spans?.length!==selection.segmentStatements.length)continue;
        if(spans.some((span,ordinal)=>span?.sourceRevision===compiled.spans.sourceMap.sourceRevision&&
          span.segments.length===1&&span.segments[0]?.from===occurrence.from&&span.segments[0]?.to===occurrence.to&&
          selection.segmentStatements[ordinal]===identity)){
          return {qualified:true,declarationRange:dslSemanticDeclarationRange(index,occurrence.identity)};
        }
      }
    }
  }
  const references = index.occurrences.filter((candidate) => candidate.kind === "reference");
  let pathStart = occurrence.from;
  let qualified = source.slice(occurrence.to, occurrence.to + 2) === "::";

  while (source.slice(pathStart - 2, pathStart) === "::") {
    qualified = true;
    const separator = pathStart - 2;
    const previous = references.filter((candidate) => candidate.to === separator && candidate.from < candidate.to);
    const ranges = new Map(previous.map((candidate) => [`${candidate.from}:${candidate.to}`, candidate]));
    if (ranges.size === 0) {
      // The Module-root prefix is syntax, not an occurrence. The terminal
      // occurrence already carries the exact typed compiler binding.
      const rootStart = pathStart - "module::".length;
      const beforeRoot = source[rootStart - 1];
      if (rootStart >= 0 && source.startsWith("module::", rootStart) &&
          (!beforeRoot || (/\s/u.test(beforeRoot) || "=(,+*/<>!&|?;{[-".includes(beforeRoot)) ||
            (beforeRoot === ":" && source[rootStart - 2] !== ":"))) {
        return { qualified: true, declarationRange: dslSemanticDeclarationRange(index, occurrence.identity) };
      }
      const before = source[separator - 1];
      if (before && !/\s/u.test(before) && !"=(,+*/<>!&|?:;{[-".includes(before)) return { qualified: true, declarationRange: null };
      pathStart = separator;
      break;
    }
    if (ranges.size !== 1) return { qualified: true, declarationRange: null };
    const previousRange = ranges.values().next().value;
    if (!previousRange || !uniqueReferenceIdentityAtRange(index, previousRange)) {
      return { qualified: true, declarationRange: null };
    }
    pathStart = previousRange.from;
  }
  if (!qualified) return { qualified: false, declarationRange: null };
  const parsed = parseDslSourceReferenceAt(source, pathStart, source.length, { allowIncompleteProperty: true });
  if (parsed.kind !== "valid" || parsed.reference.property === "") return { qualified: true, declarationRange: null };
  const propertyName = parsed.reference.property;
  const path = readDslReferencePathSegments(source, pathStart, parsed.reference.pathRange.end);
  if (path.kind !== "valid") return { qualified: true, declarationRange: null };
  const currentSegment = path.segments.find((segment) => segment.start === occurrence.from && segment.end === occurrence.to);
  if (!currentSegment) return { qualified: true, declarationRange: null };
  const pathRange = { from: pathStart, to: path.end };
  const finalSegment = path.segments[path.segments.length - 1];
  const finalIdentity = finalSegment
    ? uniqueReferenceIdentityAtRange(index, { from: finalSegment.start, to: finalSegment.end })
    : null;
  if (!finalIdentity) return { qualified: true, declarationRange: null };
  if (finalIdentity.kind === "module" && finalIdentity.target.kind === "moduleSource" &&
      finalIdentity.target.documentId !== undefined) {
    // The foreign member has no local range. Caller-side segments can
    // navigate to their own declarations only when the whole path is proved.
    const allSegmentsResolved = path.segments.every(segment =>
      uniqueReferenceIdentityAtRange(index, { from: segment.start, to: segment.end }));
    return {
      qualified: true,
      declarationRange: allSegmentsResolved && currentSegment !== finalSegment
        ? dslSemanticDeclarationRange(index, occurrence.identity)
        : null
    };
  }
  const geometryTarget = isGeometryTargetIdentity(compiled, finalIdentity);
  const partDeclaration = partDeclarationKind(compiled, finalIdentity);
  const geometryEvidence = geometryPathReferenceEvidence(compiled, pathRange);
  if (propertyName) {
    if (!geometryTarget && !partDeclaration) return { qualified: false, declarationRange: null };
    if (geometryEvidence === "resolvedNonNumericProperty") return { qualified: false, declarationRange: null };
    if (geometryEvidence !== "resolved" && (
      geometryEvidence !== "none" || finalIdentity.kind !== "element" ||
      !hasTypedChoiceGeometryPath(compiled, pathRange, finalIdentity.elementId)
    )) return { qualified: true, declarationRange: null };
  } else if (!partDeclaration && (!geometryTarget || geometryEvidence !== "resolved")) {
    return { qualified: false, declarationRange: null };
  }
  const declarationRange = finalGeometryDeclarationRangeForPath(compiled, index, pathRange);
  if (!declarationRange) {
    // A fully resolved non-geometry path keeps its established definition
    // target. Missing or ambiguous segments are unsafe and must not fall
    // back to an ancestor declaration.
    if (finalIdentity && !isGeometryTargetIdentity(compiled, finalIdentity)) {
      return { qualified: false, declarationRange: null };
    }
    return { qualified: true, declarationRange: null };
  }
  return {
    qualified: true,
    declarationRange: partDeclaration === "transformCopy" ? declarationRange : dslSemanticDeclarationRange(index, occurrence.identity)
  };
};

/** A direct copy-part export reads one member, even when F12 starts on its receiver. */
const directCopyPartExportDefinitionAt = (
  compiled: CompiledDslDocument, index: DslSemanticOccurrenceIndex, position: number
): DslDefinitionQueryResult | null => {
  const { source, sourceRevision } = compiled.spans.sourceMap;
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  for (const definition of analysis?.definitions ?? []) {
    for (const slot of definition.sourceExportEntries ?? []) {
      const physical = slot.targetPhysicalSpan;
      const range = physical?.segments[0];
      if (!range || physical.sourceRevision !== sourceRevision || physical.segments.length !== 1 ||
          position < range.from || position >= range.to) continue;
      const operand = slot.geometryOperand;
      const target = operand?.target;
      if (operand?.resolution !== "resolved" || target?.kind !== "sourceGeometry" ||
          !definition.bodyStatementIds.includes(target.statementId) ||
          compiled.statementMap?.statementIdByStatementIndex?.get(target.statementIndex) !== target.statementId) continue;
      const statement = compiled.statements[target.statementIndex];
      if (statement?.kind !== "element" || statement.extractPart?.declaration !== "transformCopy") continue;

      const parsed = parseDslAuthoredGeometryOperandReference(source.slice(range.from, range.to));
      const member = parsed?.postfix?.[0];
      if (member?.kind !== "member" || member.optional) continue;
      const referenceRange = { from: range.from, to: range.from + member.nameRange.end };
      if (position >= referenceRange.to) continue;

      // Reuse the precise member occurrence so this is purely a Definition origin
      // expansion, not a new reference binding for Rename or Find References.
      const occurrence = dslSemanticReferenceOccurrenceAt(compiled, index, range.from + member.nameRange.start, source.length);
      if (!occurrence || occurrence.kind !== "reference" ||
          occurrence.from !== range.from + member.nameRange.start || occurrence.to !== referenceRange.to) continue;
      const declarationRange = dslSemanticDeclarationRange(index, occurrence.identity);
      if (declarationRange) return { referenceRange, declarationRange };
    }
  }
  return null;
};

/** F12 on the local argument use is a jump to that call's authored label,
 * not the Module parameter declaration. Reuse this single typed role
 * projection for native graph and local definitions. */
export const queryDslLocalArgumentDefinition = (source: SourceSnapshot,position:number,compiled:CompiledDslDocument):DslDefinitionQueryResult|null=>{
  const local=queryDslLocalArgumentUse(source,position,compiled);
  return local&&authoredReadOnlyRangeMatches(source,compiled,local.referenceRange)&&
    authoredReadOnlyRangeMatches(source,compiled,local.declarationRange)?
    {referenceRange:local.referenceRange,declarationRange:local.declarationRange}:null;
};

/** Query a resolved DSL reference without importing host APIs or CodeMirror. */
const queryDslDefinitionTarget = ({ source, position, semantic }: DslDefinitionQueryInput): DslDefinitionQueryResult | null => {
  if (source.normalizedSource.includes("\r") || position < 0 || position > source.normalizedSource.length) return null;
  if (!semanticIsExact(source, semantic) || !semantic?.compiled) return null;

  const local = queryDslLocalArgumentDefinition(source, position, semantic.compiled);
  if (local) return local;
  const length = source.normalizedSource.length;
  const input = numericConstructionInputReferenceAt(
    semantic.compiled.numericConstructionInputReferences, source.normalizedSource, position, "caret"
  );
  const inputResult = input && { referenceRange: input.referenceRange, declarationRange: input.declarationRange };
  if (input && classifyDslCaretHit(input.referenceRange, position, length) === "inside") return inputResult;

  const occurrenceIndex = createDslSemanticOccurrenceIndex(
    semantic.compiled,
    semantic.bindingAnalysis ?? semantic.compiled.bindingAnalysis
  );
  const directCopyPart = directCopyPartExportDefinitionAt(semantic.compiled, occurrenceIndex, position);
  if (directCopyPart) return directCopyPart;
  const propertyDefinition = geometryPropertyDefinitionAt(semantic.compiled, occurrenceIndex, position);
  if (propertyDefinition.matched && propertyDefinition.hit === "inside") return propertyDefinition.result;
  const occurrence = dslSemanticReferenceOccurrenceAt(semantic.compiled, occurrenceIndex, position, length);
  const regularDefinition = (): DslDefinitionQueryResult | null => {
    if (!occurrence || occurrence.kind !== "reference") return null;
    const qualified = qualifiedPathDefinitionRangeAt(semantic.compiled!, occurrenceIndex, occurrence);
    const declarationRange = qualified.qualified
      ? qualified.declarationRange
      : dslSemanticDeclarationRange(occurrenceIndex, occurrence.identity);
    if (!declarationRange || (!qualified.qualified &&
        declarationRange.from === occurrence.from && declarationRange.to === occurrence.to)) return null;
    return { referenceRange: { from: occurrence.from, to: occurrence.to }, declarationRange };
  };
  if (!inputResult && !propertyDefinition.matched) return regularDefinition();
  if (occurrence && classifyDslCaretHit(occurrence, position, length) === "inside") {
    const result = regularDefinition();
    if (result) return result;
  }
  return inputResult ?? (propertyDefinition.matched ? propertyDefinition.result : null);
};

/** Navigation uses a canonical semantic target and the same physical
 * source-claim fence as graph-backed definitions. Read-only partial
 * semantic locations do not constitute an edit receipt. */
export const queryDslDefinition = (input:DslDefinitionQueryInput):DslDefinitionQueryResult|null => {
  const result=queryDslDefinitionTarget(input);
  const compiled=input.semantic?.compiled;
  return compiled&&result&&authoredReadOnlyRangeMatches(input.source,compiled,result.referenceRange)&&
    authoredReadOnlyRangeMatches(input.source,compiled,result.declarationRange)?result:null;
};

export type { SourceRevision, SourceSnapshot } from "./logicalStatementSourceMap";
