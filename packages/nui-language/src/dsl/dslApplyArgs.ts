import { geometryLocalArgumentParameters, containsCallLocalArgument, parseCallLocalArgumentExpression } from "../scalars/callLocalArgumentReferences";
import { bezierKnotFields, parseBezierKnots } from "./dslBezierKnots";
import { encodeIdentityTuple } from "../document/identityTuple";
import { authoredNumericLiteralParts } from "./dslNumericLiteralMetadata";
import { numericLiteralSourceProjection } from "../scalars/expressionTokenizer";
import { makeNumericExpression, normalizeNumericExpressionInput } from "../geometry/numericExpressions";
import {
  containsScalarNamedCall,
  isScalarExpressionCandidateSource,
  isScalarNamedCallCandidateSource
} from "../scalars/expressionParser";
import { parseScalarExpression } from "../scalars/expressionParser";
import { scanScalarSourceLiteral } from "../scalars/literalScanner";
import { collectScalarExpressionReferences } from "../scalars/expressionReferenceCollector";
import { tokenizeScalarExpression } from "../scalars/expressionTokenizer";
import { typecheckScalarExpression } from "../scalars/expressionTypecheck";
import { createCadElementId } from "../model/cadIds";
import { isLineLikeElement, referenceAnchor } from "../model/pointAnchors";
import { descendantIdsForGroup } from "../model/groups";
import type { ElementNameContext } from "../model/elementNames";
import { dslValueTypeForParameterDefinition, findParameterDefinition } from "../parameters/parameterDefinitions";
import { setParameterValue } from "../parameters/parameterAccess";
import type { CadElement, ElementId, NumericValue } from "../types/geometry";
import {
  resolveAnchor as resolveAnchorFromDsl,
  resolveEndpoint as resolveEndpointFromDsl,
  resolveId as resolveIdFromDsl,
  type NameIndex,
} from "./dslReferences";
import type { RuntimeGeometryInputTarget } from "./moduleGeometryRuntimeLowering";
import { formatDslSourceReference, parseDslAuthoredConstructionInputReference, parseDslAuthoredGeometryOperandReference, parseDslSourceReference } from "./dslReferenceTokens";
import { invalidMirrorCopyGroupReference, legacyMirrorCopyGroupSelector, resolveMirrorCopyGroupReference } from "./mirrorCopyGroupReference";
import { unquoteDslString } from "./dslTokens";
import type { DslDiagnostic, DslSpan } from "./dslTypes";
import type { ScannedArg } from "./dslArgScanner";
import { commonArgSpecs, type DslArgSpec, type DslConstructionSpec } from "./dslConstructions";
import type { DslMajorVersion } from "./dslVersion";
import { canDeferSourceLineCollection, lowerSourceGeometryArrayLineReferenceList, lowerSourceGeometryArrayPointReferenceList } from "./geometryArrayRuntimeLowering";
import { parseGeometryArrayExpression } from "./geometryArrayExpression";
import { isDslOptionalValueType } from "./dslValueTypes";

export type DslApplyArgsMetadata = {
  id?: string;
  parent?: string;
  branch?: "then" | "else";
};

export type DslApplyArgsResult = {
  element: CadElement;
  diagnostics: DslDiagnostic[];
  metadata: DslApplyArgsMetadata;
};

export type DslIdResolver = (
  token: string,
  index: NameIndex,
  line: number,
  diagnostics: DslDiagnostic[],
  currentElement?: CadElement,
  sourceSpan?: DslSpan
) => ElementId;

export type DslAnchorResolver = (
  token: string,
  index: NameIndex,
  line: number,
  diagnostics: DslDiagnostic[],
  numeric: (source: string) => NumericValue,
  currentElement?: CadElement,
  sourceSpan?: DslSpan
) => NonNullable<ReturnType<typeof resolveAnchorFromDsl>> | RuntimeGeometryInputTarget;

export type DslEndpointResolver = (
  token: string,
  index: NameIndex,
  line: number,
  diagnostics: DslDiagnostic[],
  currentElement?: CadElement,
  sourceSpan?: DslSpan
) => NonNullable<ReturnType<typeof resolveEndpointFromDsl>>;

/**
 * Consumer-boundary lowering hook for a whole immutable geometry-array value.
 * Returning `null` delegates to the existing source-array/ordinary list path,
 * so Module runtime overrides can handle only instance-local values.
 */
export type DslLineReferenceListResolver = (
  token: string,
  index: NameIndex,
  line: number,
  diagnostics: DslDiagnostic[],
  currentElement?: CadElement,
  sourceSpan?: DslSpan
) => readonly (ElementId | RuntimeGeometryInputTarget)[] | RuntimeGeometryInputTarget | null;

/** Compiler/runtime sidecar target for a read-only line consumer. */
export type DslLineReferenceTargetResolver = (
  token: string,
  parameterKey: string,
  index: NameIndex,
  line: number,
  diagnostics: DslDiagnostic[],
  currentElement?: CadElement,
  sourceSpan?: DslSpan
) => RuntimeGeometryInputTarget | null;

/** Resolves a line endpoint's backing geometry input at the consumer boundary. */
export type DslLineEndpointTargetResolver = (
  token: string,
  parameterKey: string,
  index: NameIndex,
  line: number,
  diagnostics: DslDiagnostic[],
  currentElement?: CadElement,
  sourceSpan?: DslSpan
) => RuntimeGeometryInputTarget | null;

export type DslGeometryInputTargetRecorder = (
  elementId: ElementId,
  parameterKey: string,
  target: RuntimeGeometryInputTarget | readonly RuntimeGeometryInputTarget[]
) => void;

export type DslPointReferenceListResolver = (
  token: string,
  index: NameIndex,
  line: number,
  diagnostics: DslDiagnostic[],
  currentElement?: CadElement,
  sourceSpan?: DslSpan
) => readonly NonNullable<ReturnType<typeof resolveAnchorFromDsl>>[] | RuntimeGeometryInputTarget | null;

export type DslGeometryResolverOverrides = {
  stagedRootScalarReferenceRoles?: true;
  assignedIntermediateIds?: readonly string[];
  /** Identity namespace of a compiler-proven authored knot owner. */
  authoredBezierKnotOwner?: string;
  resolveId?: DslIdResolver;
  resolveAnchor?: DslAnchorResolver;
  resolveEndpoint?: DslEndpointResolver;
  resolveLineReferenceTarget?: DslLineReferenceTargetResolver;
  resolveLineEndpointTarget?: DslLineEndpointTargetResolver;
  recordGeometryInputTarget?: DslGeometryInputTargetRecorder;
  resolveLineReferenceList?: DslLineReferenceListResolver;
  resolvePointReferenceList?: DslPointReferenceListResolver;
};

const isDeferredGeometryInputTarget = (value: unknown): value is RuntimeGeometryInputTarget =>
  Boolean(value && typeof value === "object" && "kind" in value);

/** Dependencies supplied by the compiler skeleton when it connects P6 in C1. */
export type DslApplyArgsResolvers = DslGeometryResolverOverrides & {
  omittedBezierPointSpans?: readonly DslSpan[];
  index: NameIndex;
  line: number;
  elementsForExpressions: CadElement[];
  nameContext: ElementNameContext;
  createIntermediateId: () => ElementId;
  normalizeNumeric?: (source: string, currentElement: CadElement) => NumericValue;
  majorVersion?: DslMajorVersion;
};

const diagnostic = (
  line: number,
  message: string,
  code: string,
  parameters?: Readonly<Record<string, string | number | boolean>>
): DslDiagnostic => ({
  severity: "error",
  line,
  column: 1,
  message,
  code,
  presentation: {
    key: `diagnostic.${code}`,
    ...(parameters ? { parameters } : {})
  }
});

const booleanValue = (value: string) =>
  ["true", "1", "yes", "on"].includes(value.toLowerCase())
    ? true
    : ["false", "0", "no", "off"].includes(value.toLowerCase())
      ? false
      : null;

const referenceListItems = (value: string): Array<{ text: string; offset: number }> => {
  const trimmedStart = value.search(/\S|$/);
  const trimmedEnd = value.length - value.split("").reverse().join("").search(/\S|$/);
  const bracketed = value.trim().startsWith("[") && value.trim().endsWith("]");
  const contentStart = bracketed ? value.indexOf("[") + 1 : trimmedStart;
  const contentEnd = bracketed ? value.lastIndexOf("]") : trimmedEnd;
  const items: Array<{ text: string; offset: number }> = [];
  let itemStart = contentStart;
  let quote: string | null = null;
  let depth = 0;
  const push = (end: number) => {
    let start = itemStart;
    while (start < end && /\s/.test(value[start])) start += 1;
    let trimmedEnd = end;
    while (trimmedEnd > start && /\s/.test(value[trimmedEnd - 1])) trimmedEnd -= 1;
    if (start < trimmedEnd) items.push({ text: value.slice(start, trimmedEnd), offset: start });
  };
  for (let index = contentStart; index < contentEnd; index += 1) {
    const char = value[index];
    if ((char === '"' || char === "'") && value[index - 1] !== "\\") quote = quote === char ? null : quote ?? char;
    else if (!quote && (char === "[" || char === "(")) depth += 1;
    else if (!quote && (char === "]" || char === ")")) depth -= 1;
    else if (!quote && depth === 0 && char === ",") {
      push(index);
      itemStart = index + 1;
    }
  }
  push(contentEnd);
  return items;
};

const normalArgs = (spec: DslConstructionSpec, args: readonly ScannedArg[]) => {
  const byName = new Map<string, ScannedArg>();
  let positionalIndex = 0;
  const positional = spec.args.filter((arg) => arg.positional);
  for (const item of args) {
    if (item.key === null) {
      const target = positional[positionalIndex++];
      if (target) byName.set(target.arg, item);
    } else {
      byName.set(item.key, item);
    }
  }
  return byName;
};



export type GeometryLineConsumerPolicy = "readOnly" | "identityMutation";

/**
 * The parameter schema owns which inputs are line references. This finite
 * policy only classifies the current consumers that give those references
 * their runtime identity semantics; it is not a second parameter vocabulary.
 */
const geometryLineConsumerPolicies: ReadonlyMap<string, GeometryLineConsumerPolicy> = new Map([
  ["intersectionPoint.line1Id", "readOnly"],
  ["intersectionPoint.line2Id", "readOnly"],
  ["lineTangentOffsetPoint.baseLineId", "readOnly"],
  ["bezierExtremePoint.baseLineId", "readOnly"],
  ["bezierBulgePoint.baseLineId", "readOnly"],
  ["splitLine.baseLineId", "identityMutation"],
  ["commonTangentLine.firstLineId", "readOnly"],
  ["commonTangentLine.secondLineId", "readOnly"],
  ["pathReverse.targetLineId", "identityMutation"],
  ["offsetLine.baseLineIds", "readOnly"],
  ["copyLine.baseLineIds", "readOnly"],
  ["symmetricCopyLine.baseLineIds", "readOnly"],
  ["joinedPath.pathIds", "readOnly"],
  ["move.baseLineIds", "identityMutation"],
  ["symmetricMove.baseLineIds", "identityMutation"],
  ["lineDivisionPoint.endpoint", "readOnly"],
  ["cornerRadiusArcLine.endpoint1", "identityMutation"],
  ["cornerRadiusArcLine.endpoint2", "identityMutation"],
  ["edge.endpoint1", "identityMutation"],
  ["edge.endpoint2", "identityMutation"],
  ["extendTrim.endpoint", "identityMutation"]
]);

export const geometryLineConsumerPolicyFor = (
  elementType: CadElement["type"] | string | undefined,
  parameterKey: string
): GeometryLineConsumerPolicy | undefined =>
  elementType ? geometryLineConsumerPolicies.get(`${elementType}.${parameterKey}`) : undefined;

/**
 * Applies already-scanned nui 1 arguments without parsing statements || assigning
 * document ownership. `metadata` is deliberately returned for the C1 compiler
 * skeleton to handle IDs && explicit parent/branch fallback rules.
 */
export const applyArgs = (
  element: CadElement,
  spec: DslConstructionSpec,
  args: readonly ScannedArg[],
  resolvers: DslApplyArgsResolvers,
): DslApplyArgsResult => {
  const diagnostics: DslDiagnostic[] = [];
  const byName = normalArgs(spec, args);
  const definitions = new Map<string, DslArgSpec>(
    [...spec.args, ...commonArgSpecs].map((arg) => [arg.arg, arg]),
  );
  const resolveId = resolvers.resolveId ?? resolveIdFromDsl;
  const resolveAnchor = resolvers.resolveAnchor ?? resolveAnchorFromDsl;
  const resolveEndpoint = resolvers.resolveEndpoint ?? resolveEndpointFromDsl;
  let next = { ...element, ...spec.preset } as CadElement;
  let localArgumentSlots: ReturnType<typeof geometryLocalArgumentParameters> | undefined;

  const rejectMirrorCopyPreviewReference = (targetId: ElementId | null, sourceSpan?: DslSpan) => {
    const target = targetId ? resolvers.index.elementsById.get(targetId) : undefined;
    if (target?.type !== "symmetricCopyLine") return false;
    diagnostics.push({
      severity: "error",
      line: resolvers.line,
      column: (sourceSpan?.start ?? 0) + 1,
      code: "mirror-copy-preview-not-referenceable",
      message: `mirrorCopy preview「${target.name}」はgeometry referenceとして利用できません。`,
      presentation: { key: "diagnostic.mirror-copy-preview-not-referenceable", parameters: { target: target.name } },
      ...(sourceSpan ? { logicalSpan: sourceSpan } : {})
    });
    return true;
  };

  const numeric = (source: string) =>
    resolvers.normalizeNumeric?.(source, next) ?? makeNumericExpression(
      normalizeNumericExpressionInput(
        source,
        resolvers.elementsForExpressions,
        next,
        resolvers.nameContext,
      ),
    );
  const anchor = (source: string, parameterKeyOrSpan?: string | DslSpan, sourceSpan?: DslSpan) => {
    const parameterKey = typeof parameterKeyOrSpan === "string" ? parameterKeyOrSpan : undefined;
    const actualSpan = typeof parameterKeyOrSpan === "string" ? sourceSpan : parameterKeyOrSpan;
    if (parameterKey && materializationSource(parameterKey)) {
      const probeDiagnostics: DslDiagnostic[] = [];
      const lowered = resolvers.resolveAnchor?.(
        source,
        resolvers.index,
        resolvers.line,
        probeDiagnostics,
        numeric,
        next,
        actualSpan
      );
      if (lowered && isDeferredGeometryInputTarget(lowered)) {
        resolvers.recordGeometryInputTarget?.(next.id, parameterKey, lowered);
      }
      return referenceAnchor(source.trim());
    }
    const resolved = resolveAnchor(source, resolvers.index, resolvers.line, diagnostics, numeric, next, actualSpan,
      resolvers.stagedRootScalarReferenceRoles
        ? parseDslAuthoredConstructionInputReference(source) ?? parseDslAuthoredGeometryOperandReference(source) : null);
    if (isDeferredGeometryInputTarget(resolved)) {
      resolvers.recordGeometryInputTarget?.(next.id, parameterKey ?? "", resolved);
      return referenceAnchor(source.trim());
    }
    const targetId = resolved.mode === "reference"
      ? resolved.pointId
      : resolved.mode === "derived"
        ? resolved.elementId
        : null;
    if (rejectMirrorCopyPreviewReference(targetId, actualSpan)) return referenceAnchor("");
    return resolved;
  };
  const lineConsumerPolicy = (parameterKey: string) =>
    geometryLineConsumerPolicyFor(next.type, parameterKey);
  const materializationSource = (parameterKey: string) =>
    parameterKey === "source" &&
    (next.type === "materializedPoint" || next.type === "materializedLine" || next.type === "materializedPath");
  const retainsSelectedGeometryInput = (parameterKey: string) =>
    lineConsumerPolicy(parameterKey) === "readOnly" ||
    materializationSource(parameterKey) ||
    // A split reads the selected snapshot but keeps the drawable owner ID in
    // baseLineId so publication still replaces that owner's near side.
    (next.type === "splitLine" && parameterKey === "baseLineId");
  const rejectImmutableMutationTarget = (target: RuntimeGeometryInputTarget, parameterKey: string, sourceSpan?: DslSpan) => {
    if (target.kind === "collectionIndex") return false;
    if (target.kind !== "geometryValue" || lineConsumerPolicy(parameterKey) !== "identityMutation") return false;
    diagnostics.push({
      severity: "error",
      line: resolvers.line,
      column: (sourceSpan?.start ?? 0) + 1,
      code: "geometry-value-mutation-target-unsupported",
      message: "immutable geometry value は mutation target にできません。",
      presentation: { key: "diagnostic.geometry-value-mutation-target-unsupported" },
      ...(sourceSpan ? { logicalSpan: sourceSpan } : {})
    });
    return true;
  };
  // `lineReference` && `lineReferenceList` are path-only roles. Endpoint &&
  // derived-point roles use the dedicated resolvers below, where the shared
  // source-reference parser's property is meaningful.
  const lineReferenceId = (
    source: string,
    parameterKey: string,
    sourceSpan?: DslSpan,
    collectedTargets?: RuntimeGeometryInputTarget[]
  ) =>
    (() => {
      const lowered = resolvers.resolveLineReferenceTarget?.(
        source,
        parameterKey,
        resolvers.index,
        resolvers.line,
        diagnostics,
        next,
        sourceSpan
      );
      if (lowered) {
        if (rejectImmutableMutationTarget(lowered, parameterKey, sourceSpan)) return source.trim();
        if (retainsSelectedGeometryInput(parameterKey)) {
          if (collectedTargets) collectedTargets.push(lowered);
          else resolvers.recordGeometryInputTarget?.(next.id, parameterKey, lowered);
        }
        if (lowered.kind === "drawable") return lowered.elementId;
        // Preserve authored source text only as compiler data. The runtime
        // sidecar above is authoritative and prevents this token from being
        // interpreted as an ElementId.
        return source.trim();
      }
      // Materialization source compatibility is owned by the shared Module
      // geometry interface analysis. Do not let the legacy ElementId lookup
      // turn an optional, broad-path, or forward source into an unrelated
      // invalid-source-reference diagnostic before that authority runs.
      const authoredPostfix = resolvers.stagedRootScalarReferenceRoles
        ? parseDslAuthoredGeometryOperandReference(source)?.postfix : undefined;
      // An authored `.center` may be a line export, not a derived point.
      // Preserve the member token for the role-specific semantic resolver.
      if (materializationSource(parameterKey) ||
          (resolvers.stagedRootScalarReferenceRoles && parseDslAuthoredConstructionInputReference(source)) ||
          (authoredPostfix?.some(part => part.kind === "member" || part.kind === "geometry"))) return source.trim();
      const resolvedId = resolveId(source, resolvers.index, resolvers.line, diagnostics, next, sourceSpan);
      const target = resolvers.index.elementsById.get(resolvedId);
      if (rejectMirrorCopyPreviewReference(target?.id ?? null, sourceSpan)) return "";
      if (target && !isLineLikeElement(target)) {
        diagnostics.push({
          severity: "error",
          line: resolvers.line,
          column: (sourceSpan?.start ?? 0) + 1,
          code: "geometry-reference-type-mismatch",
          message: "参照先「" + target.name + "」は線・曲線ではありません。",
          presentation: {
            key: "diagnostic.geometry-reference-type-mismatch",
            parameters: { target: target.name }
          },
          ...(sourceSpan ? { logicalSpan: sourceSpan } : {})
        });
      }
      return resolvedId;
    })();
  const mirrorCopyGroupReferenceList = (value: string, sourceSpan: DslSpan): string[] | null => {
    if (next.type !== "symmetricCopyLine") return null;
    const items = referenceListItems(value);
    const lexical = resolvers.index.sourceLexicalResolution;
    const statementIndex = lexical?.statementIndexByElementId.get(next.id);
    const groups = items.map(({ text }) => lexical && statementIndex !== undefined
      ? resolveMirrorCopyGroupReference(lexical.sourceNamespace, statementIndex, text)
      : null);
    if (!groups.some(Boolean) && !items.some(item => item.text.trim().startsWith("@"))) return null;
    const ids: string[] = [];
    const targets: RuntimeGeometryInputTarget[] = [];
    let hasInputTargets = false;
    const appendDrawable = (id: string) => {
      ids.push(id);
      targets.push({ kind: "drawable", elementId: id, geometryType: "line" });
    };
    for (const [index, item] of items.entries()) {
      const selector = item.text.trim();
      const itemSpan = {
        start: sourceSpan.start + item.offset,
        end: sourceSpan.start + item.offset + item.text.length
      };
      const group = groups[index];
      if (selector.startsWith("@") || (group && !group.bare)) {
        diagnostics.push({
          ...(group && !group.bare ? invalidMirrorCopyGroupReference : legacyMirrorCopyGroupSelector),
          severity: "error",
          line: resolvers.line,
          column: itemSpan.start + 1,
          logicalSpan: itemSpan
        });
        continue;
      }
      if (!group) {
        const collection = resolvers.resolveLineReferenceList?.(
          selector, resolvers.index, resolvers.line, diagnostics, next, itemSpan
        ) ?? lowerSourceGeometryArrayLineReferenceList(selector, resolvers.index, next);
        if (Array.isArray(collection)) {
          for (const target of collection) {
            if (typeof target === "string") appendDrawable(target);
            else {
              targets.push(target);
              ids.push(target.kind === "drawable" ? target.elementId : "");
              hasInputTargets = true;
            }
          }
          continue;
        }
        if (collection && isDeferredGeometryInputTarget(collection)) {
          targets.push(collection);
          ids.push(collection.kind === "drawable" ? collection.elementId : "");
          hasInputTargets = true;
          continue;
        }
        if (canDeferSourceLineCollection(selector, resolvers.index, next)) continue;
        const first = targets.length;
        const id = lineReferenceId(item.text, "baseLineIds", itemSpan, targets);
        if (targets.length === first) appendDrawable(id);
        else {
          ids.push(id);
          hasInputTargets = true;
        }
        continue;
      }
      const groupId = lexical?.elementIdByStatementIndex.get(group.declaration.statementIndex);
      if (!groupId || !resolvers.index.elementsById.has(groupId)) {
        diagnostics.push({
          severity: "error",
          line: resolvers.line,
          column: itemSpan.start + 1,
          code: "mirror-copy-group-unavailable",
          message: `mirrorCopy group「${selector}」のcompiled membershipを取得できません。`,
          presentation: { key: "diagnostic.mirror-copy-group-unavailable", parameters: { name: selector } },
          logicalSpan: itemSpan
        });
        continue;
      }
      const members = descendantIdsForGroup(resolvers.index.elements, groupId).flatMap((memberId) => {
        const element = resolvers.index.elementsById.get(memberId);
        return element && element.type !== "symmetricCopyLine" && isLineLikeElement(element) ? [memberId] : [];
      });
      if (members.length === 0) {
        diagnostics.push({
          severity: "error",
          line: resolvers.line,
          column: itemSpan.start + 1,
          code: "mirror-copy-group-empty",
          message: `mirrorCopy group「${selector}」にline-like geometry declarationがありません。`,
          presentation: { key: "diagnostic.mirror-copy-group-empty", parameters: { name: selector } },
          logicalSpan: itemSpan
        });
        continue;
      }
      for (const member of members) appendDrawable(member);
    }
    if (hasInputTargets) resolvers.recordGeometryInputTarget?.(next.id, "baseLineIds", targets);
    return ids;
  };
  const rejectUntypedNumericExpression = (source: string, sourceSpan: DslSpan): boolean => {
    // Named/geometry references are resolved by the later numeric binding
    // compiler. Keep incomplete && unresolved reference text available to
    // the normal source-editing path; only reference-free ASTs are safe to
    // classify at this point.
    const stagedRoleCandidate = resolvers.stagedRootScalarReferenceRoles && source.includes("#");
    if (source.includes("@") || (!stagedRoleCandidate && !isScalarExpressionCandidateSource(source))) return false;
    // A complete drawable decimal can contain an exponent sign without
    // becoming scalar arithmetic. Preserve the old unsigned mantissa/option
    // admission here; a leading sign still belongs to the scalar route.
    if (source.includes("e") || source.includes("E")) {
      const literal = authoredNumericLiteralParts(source);
      const startsWithSign = (at: number) => source[at] === "+" || source[at] === "-";
      if (literal && (literal.raw.includes("e") || literal.raw.includes("E")) &&
          !startsWithSign(0) && !literal.metadata?.optionSpans.some(({ valueSpan }) => startsWithSign(valueSpan.start)) &&
          Number.isFinite(Number(literal.raw))) return false;
    }
    // Named calls remain owned by the legacy numeric expression path until
    // the follow-up task supplies call resolution and typing. This also
    // preserves legacy call arguments that are not scalar-expression syntax,
    // such as `line:start` endpoint spellings.
    if (isScalarNamedCallCandidateSource(source)) return false;
    const span = { start: 0, end: source.length };
    const parsed = parseScalarExpression(source, span, { rolePostfix: stagedRoleCandidate });
    if (!parsed.ast) {
      const issue = parsed.diagnostics[0];
      // An unfinished arithmetic field stays in the model so both
      // evaluators can report it while the rest of the document evaluates.
      if (issue?.code === "missing-operand" && issue.span.start === span.end &&
        /[+*/%^-]\s*$/.test(source)) return false;
      if (issue) diagnostics.push({
        severity: "error",
        line: resolvers.line,
        column: sourceSpan.start + issue.span.start + 1,
        code: issue.code,
        message: issue.message,
        presentation: { key: `diagnostic.${issue.code}` },
        logicalSpan: { start: sourceSpan.start + issue.span.start, end: sourceSpan.start + issue.span.end }
      });
      return true;
    }
    if (containsScalarNamedCall(parsed.ast) || collectScalarExpressionReferences(parsed.ast).length > 0) return false;
    const { tokens } = tokenizeScalarExpression(source, span);
    if (tokens.some((token) => token.kind === "geometryProperty" || token.kind === "postfixProperty")) return false;
    const checked = typecheckScalarExpression(parsed.ast, {
      expectedType: { kind: "number" },
      references: []
    });
    for (const issue of checked.diagnostics) diagnostics.push({
      severity: "error",
      line: resolvers.line,
      column: sourceSpan.start + issue.span.start + 1,
      code: issue.code,
      message: issue.message,
      presentation: issue.presentation ?? { key: `diagnostic.${issue.code}` },
      logicalSpan: { start: sourceSpan.start + issue.span.start, end: sourceSpan.start + issue.span.end }
    });
    return checked.diagnostics.length > 0 || checked.type === null;
  };

  for (const [argName, scanned] of byName) {
    const definition = definitions.get(argName);
    if (!definition || definition.special) continue;
    const parameterKey = definition.parameterKey ?? definition.arg;
    const parameter = findParameterDefinition(next, parameterKey);
    const value = scanned.value;
    if (!parameter) continue;
    if (
      value.trim() === "none" &&
      ["reference", "lineEndpointReference", "lineReference", "lineReferenceList", "pointReferenceList"].includes(parameter.kind)
    ) {
      const valueType = dslValueTypeForParameterDefinition(parameter);
      if (!isDslOptionalValueType(valueType)) {
        diagnostics.push({
          severity: "error",
          line: resolvers.line,
          column: scanned.valueSpan.start + 1,
          code: "optional-value-required",
          message: "none は expected optional value type がある場合にのみ使用できます。",
          presentation: { key: "diagnostic.optional-value-required" },
          logicalSpan: scanned.valueSpan
        });
      }
      next = setParameterValue(
        next,
        parameterKey,
        parameter.kind === "lineReferenceList" || parameter.kind === "pointReferenceList" ? [] : null
      );
      continue;
    }
    switch (parameter.kind) {
      case "boolean": {
        const parsed = booleanValue(value);
        // A `@name` value is a Task 22 property binding attempt, not a
        // malformed literal - src/scalars/propertyBindingCompiler.ts owns
        // its diagnostics (not-supported/unresolved/invalid/type-mismatch);
        // this stays silent here so a valid binding doesn't also get a
        // spurious "must be true/false" error. Any other unparseable value
        // still gets this diagnostic exactly as before.
        const scalarCandidate = parsed === null &&
          (isScalarExpressionCandidateSource(value) || parseDslSourceReference(value.trim()).kind === "valid");
        if (parsed === null && !scalarCandidate) {
          diagnostics.push(diagnostic(
            resolvers.line,
            `${parameterKey} は true/false で指定してください。`,
            "invalid-boolean-parameter-value",
            { parameter: parameterKey }
          ));
        }
        next = setParameterValue(next, parameterKey, parsed ?? false);
        if (parameterKey === "enabled" || parameterKey === "visible") {
          const enabled = parameterKey === "enabled" ? parsed ?? false : next.enabled !== false;
          const visible = parameterKey === "visible" ? parsed ?? false : next.visible !== false;
          next = {
            ...next,
            enabled,
            visible,
            activity: !enabled ? "disabled" : !visible ? "hidden" : "visible"
          } as CadElement;
          if (parameterKey === "visible") {
            if (scalarCandidate) next.visibleFromScalar = true;
            else delete next.visibleFromScalar;
          }
        }
        break;
      }
      case "number": {
        const { error } = numericLiteralSourceProjection(value);
        if (error?.code === "invalid-number-literal-options") {
          diagnostics.push({
            ...diagnostic(resolvers.line, error.message, error.code),
            logicalSpan: { start: scanned.valueSpan.start + error.span.start, end: scanned.valueSpan.start + error.span.end }
          });
          break;
        }
        // distance/ratio on divisionPoint/lineDivisionPoint are resolved together below
        // (exclusiveGroups), not written per-arg here, so that "distance wins when both
        // are given" doesn't depend on which of the two args was scanned last.
        if (
          (parameterKey === "distance" || parameterKey === "ratio") &&
          (next.type === "divisionPoint" || next.type === "lineDivisionPoint")
        ) {
          break;
        }
        const inspected = value.includes(".") ? parseCallLocalArgumentExpression(value, undefined, resolvers.stagedRootScalarReferenceRoles) : null;
        const usesLocalArgument = inspected && containsCallLocalArgument(inspected);
        const admitsLocalArgument = usesLocalArgument && scanned.key &&
          (localArgumentSlots ??= geometryLocalArgumentParameters(spec, next)).get(scanned.key) === parameterKey;
        if (usesLocalArgument && !admitsLocalArgument) {
          const relative = (inspected.ast && collectScalarExpressionReferences(inspected.ast, { includeCallLocalArguments: true })
            .find(reference => reference.callLocalArgument && !reference.nestedCallLocalArgument)?.span) ?? inspected.diagnostics[0]?.span;
          const span = relative
            ? { start: scanned.valueSpan.start + relative.start, end: scanned.valueSpan.start + relative.end }
            : scanned.valueSpan;
          diagnostics.push({
            ...diagnostic(resolvers.line, "同じ図形構築の数値引数内でのみ .name を参照できます。", "local-argument-unavailable"),
            column: span.start + 1, logicalSpan: span
          });
          break;
        }
        if (parameterKey !== "condition" && !usesLocalArgument &&
            rejectUntypedNumericExpression(value, scanned.valueSpan)) break;
        next = setParameterValue(next, parameterKey, numeric(value));
        break;
      }
      case "reference":
        next = setParameterValue(next, parameterKey, value === "none" ? null : anchor(value, parameterKey, scanned.valueSpan));
        break;
      case "lineEndpointReference":
        {
          const lowered = resolvers.resolveLineEndpointTarget?.(
            value,
            parameterKey,
            resolvers.index,
            resolvers.line,
            diagnostics,
            next,
            scanned.valueSpan
          );
          if (lowered) {
            if (rejectImmutableMutationTarget(lowered, parameterKey, scanned.valueSpan)) {
              next = setParameterValue(next, parameterKey, resolveEndpoint(value, resolvers.index, resolvers.line, diagnostics, next, scanned.valueSpan, resolvers.stagedRootScalarReferenceRoles));
              break;
            }
            if (lineConsumerPolicy(parameterKey) === "readOnly") {
              resolvers.recordGeometryInputTarget?.(next.id, parameterKey, lowered);
              if (resolvers.recordGeometryInputTarget && lowered.kind === "geometryValue" &&
                  (lowered.geometryType === "line" || lowered.geometryType === "path") &&
                  (lowered.pointKey === "start" || lowered.pointKey === "end")) {
                const reference = parseDslAuthoredGeometryOperandReference(value);
                if (reference?.postfix?.length === 1 && reference.property === lowered.pointKey) {
                  // The sidecar already proves the immutable endpoint. Keep
                  // its source spelling, but do not look for a drawable ID.
                  next = setParameterValue(next, parameterKey, {
                    lineId: formatDslSourceReference({ path: reference.path, occurrenceIndex: null, property: null }),
                    endpointKey: lowered.pointKey
                  });
                  break;
                }
              }
            }
          }
          next = setParameterValue(next, parameterKey, resolveEndpoint(value, resolvers.index, resolvers.line, diagnostics, next, scanned.valueSpan, resolvers.stagedRootScalarReferenceRoles));
        }
        break;
      case "lineReference":
        next = setParameterValue(next, parameterKey, lineReferenceId(value, parameterKey, scanned.valueSpan));
        break;
      case "lineReferenceList":
        {
          const moduleLowered = resolvers.resolveLineReferenceList?.(
            value,
            resolvers.index,
            resolvers.line,
            diagnostics,
            next,
            scanned.valueSpan
          ) ?? null;
          if (Array.isArray(moduleLowered) && moduleLowered.some(isDeferredGeometryInputTarget)) {
            const targets = moduleLowered.filter(isDeferredGeometryInputTarget) as RuntimeGeometryInputTarget[];
            resolvers.recordGeometryInputTarget?.(next.id, parameterKey, targets);
            next = setParameterValue(next, parameterKey, moduleLowered.map((target) =>
              typeof target === "string" ? target : target.kind === "drawable" ? target.elementId : ""
            ));
            break;
          }
          const mirrorCopyGroups = moduleLowered === null
            ? mirrorCopyGroupReferenceList(value, scanned.valueSpan)
            : null;
          if (mirrorCopyGroups) {
            next = setParameterValue(next, parameterKey, mirrorCopyGroups);
            break;
          }
          if (moduleLowered && isDeferredGeometryInputTarget(moduleLowered)) {
            resolvers.recordGeometryInputTarget?.(next.id, parameterKey, moduleLowered);
            next = setParameterValue(next, parameterKey, []);
            break;
          }
          const sourceLowered = moduleLowered ?? lowerSourceGeometryArrayLineReferenceList(value, resolvers.index, next);
          if (sourceLowered && isDeferredGeometryInputTarget(sourceLowered)) {
            resolvers.recordGeometryInputTarget?.(next.id, parameterKey, sourceLowered);
            next = setParameterValue(next, parameterKey, []);
            break;
          }
          // The document prepass has the collection type. Its selected members
          // are lowered on the subsequent pass with the scalar/Module context.
          if (sourceLowered === null && canDeferSourceLineCollection(value, resolvers.index, next)) {
            next = setParameterValue(next, parameterKey, []);
            break;
          }
          const targets: RuntimeGeometryInputTarget[] = [];
          const refs = sourceLowered ?? referenceListItems(value).map((item) => {
            const itemSpan = { start: scanned.valueSpan.start + item.offset, end: scanned.valueSpan.start + item.offset + item.text.length };
            return lineReferenceId(item.text, parameterKey, itemSpan, targets);
          });
          if (!sourceLowered && targets.length > 0 && targets.length === refs.length) {
            resolvers.recordGeometryInputTarget?.(next.id, parameterKey, targets);
          }
          if (next.type === "joinedPath" && refs.length === 0) {
            diagnostics.push({
              severity: "error",
              line: resolvers.line,
              column: scanned.valueSpan.start + 1,
              code: "join-empty-paths",
              message: "join の paths には少なくとも1つの path を指定してください。",
              presentation: { key: "diagnostic.join-empty-paths" },
              logicalSpan: scanned.valueSpan
            });
          }
          next = setParameterValue(next, parameterKey, [...refs]);
        }
        break;
      case "pointReferenceList":
        {
          const sourceLowered = lowerSourceGeometryArrayPointReferenceList(value, resolvers.index, next);
          const refs = sourceLowered ?? referenceListItems(value).map((item) => {
            const itemSpan = { start: scanned.valueSpan.start + item.offset, end: scanned.valueSpan.start + item.offset + item.text.length };
            return anchor(item.text, parameterKey, itemSpan);
          });
          next = setParameterValue(next, parameterKey, [...refs]);
        }
        break;
      case "text":
        next = setParameterValue(next, parameterKey, unquoteDslString(value));
        break;
      case "choice": {
        const literal = scanScalarSourceLiteral(value);
        if (next.type === "text" && parameterKey === "anchorPosition" &&
            (literal?.kind !== "choice" || !parameter.choiceOptions?.includes(literal.raw))) {
          diagnostics.push({
            severity: "error", line: resolvers.line, column: scanned.valueSpan.start + 1,
            code: "invalid-choice-literal",
            message: "anchorPosition には @topLeft、@bottomLeft、@topRight、@bottomRight、@topCenter、@bottomCenter のいずれかを指定してください。",
            logicalSpan: scanned.valueSpan
          });
          break;
        }
        if (literal?.kind === "choice") next = setParameterValue(next, parameterKey, literal.raw);
        break;
      }
    }
  }

  const intermediates = byName.get("intermediates");
  if (intermediates && next.type === "bezierCurve") {
    const parsed = parseBezierKnots(intermediates.value, { start: 0, end: intermediates.value.length });
    for (const issue of parsed.diagnostics) diagnostics.push({
      severity: "error", line: resolvers.line, column: intermediates.valueSpan.start + issue.span.start + 1,
      message: issue.message, code: issue.code,
      logicalSpan: { start: intermediates.valueSpan.start + issue.span.start, end: intermediates.valueSpan.start + issue.span.end }
    });
    const owner = resolvers.authoredBezierKnotOwner;
    const knotFields = owner && parsed.diagnostics.length === 0
      ? parsed.knots.map(knot => encodeIdentityTuple(bezierKnotFields.map(field =>
          knot.args.find(arg => arg.key === field)?.value ?? "")))
      : [];
    const haveUniqueAuthoredKnots = owner !== undefined && knotFields.length === parsed.knots.length &&
      new Set(knotFields).size === knotFields.length;
    next = {
      ...next,
      intermediatePoints: parsed.knots.flatMap((knot, knotIndex) => {
        const value = (key: string) => knot.args.find(arg => arg.key === key);
        const point = value("point");
        if (point && resolvers.omittedBezierPointSpans?.some(span =>
          span.start === intermediates.valueSpan.start + point.valueSpan.start &&
          span.end === intermediates.valueSpan.start + point.valueSpan.end)) return [];
        return [{
          id: resolvers.assignedIntermediateIds?.[knotIndex] ?? (haveUniqueAuthoredKnots
            ? `saved-bezier-knot:${encodeIdentityTuple([owner, String(knotIndex), knotFields[knotIndex]!])}`
            : resolvers.createIntermediateId()),
          point: anchor(point?.value ?? "", point ? { start: intermediates.valueSpan.start + point.valueSpan.start, end: intermediates.valueSpan.start + point.valueSpan.end } : undefined),
          handleAngleDeg: numeric(value("angle")?.value ?? ""),
          incomingHandleLength: numeric(value("incoming")?.value ?? ""),
          outgoingHandleLength: numeric(value("outgoing")?.value ?? ""),
        }];
      }),
    };
  }

  const pointsArg = byName.get("points");
  if (pointsArg && next.type === "polyline") {
    if (pointsArg.value.trim() === "") {
      next = { ...next, points: [] };
    } else {
      const moduleLowered = resolvers.resolvePointReferenceList?.(
        pointsArg.value,
        resolvers.index,
        resolvers.line,
        diagnostics,
        next,
        pointsArg.valueSpan
      ) ?? null;
      if (moduleLowered && isDeferredGeometryInputTarget(moduleLowered)) {
        resolvers.recordGeometryInputTarget?.(next.id, "points", moduleLowered);
        next = { ...next, points: [] };
      } else {
        const sourceLowered = moduleLowered ?? lowerSourceGeometryArrayPointReferenceList(pointsArg.value, resolvers.index, next);
        if (sourceLowered) {
          next = { ...next, points: [...sourceLowered] };
        } else {
          const parsed = parseGeometryArrayExpression(pointsArg.value);
          for (const issue of parsed.diagnostics) {
            diagnostics.push({
              severity: "error",
              line: resolvers.line,
              column: pointsArg.valueSpan.start + issue.span.start + 1,
              code: issue.code,
              message: issue.message,
              presentation: { key: `diagnostic.${issue.code}` },
              logicalSpan: {
                start: pointsArg.valueSpan.start + issue.span.start,
                end: pointsArg.valueSpan.start + issue.span.end
              }
            });
          }
          if (parsed.expression?.kind === "literal" && parsed.diagnostics.length === 0) {
            next = {
              ...next,
              points: parsed.expression.members.map((member, index) => {
                const span = {
                  start: pointsArg.valueSpan.start + member.span.start,
                  end: pointsArg.valueSpan.start + member.span.end
                };
                return anchor(member.text, `points:${index}`, span);
              })
            };
          }
        }
      }
    }
  }

  const metadata: DslApplyArgsMetadata = {
    ...(byName.get("id") ? { id: unquoteDslString(byName.get("id")!.value) } : {}),
    ...(byName.get("parent") ? { parent: byName.get("parent")!.value } : {}),
    ...(byName.get("branch") ? { branch: byName.get("branch")!.value === "else" ? "else" : "then" } : {}),
  };
  for (const group of spec.exclusiveGroups ?? []) {
    const selected = group.find((arg) => byName.has(arg));
    if (selected && (next.type === "divisionPoint" || next.type === "lineDivisionPoint")) {
      next = {
        ...next,
        placement: { kind: selected as "distance" | "ratio", value: numeric(byName.get(selected)!.value) },
      };
    }
  }
  return { element: next, diagnostics, metadata };
};

/** Default C1 resolver for intermediate records; exposed to keep test injection deterministic. */
export const createDefaultIntermediateId = () => createCadElementId("bezierCurve");
