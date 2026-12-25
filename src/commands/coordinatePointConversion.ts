import {
  applyLineSplices,
  commitLineSplicePatch,
  type CanonicalDocumentValue,
  type LastGoodDslDocument
} from "@nuinuicad/nui-language/document";
import { mergeStatementComments } from "@nuinuicad/nui-language/document";
import type { LineSplice } from "@nuinuicad/nui-language/document";
import { matchingDslDelimiter } from "@nuinuicad/nui-language";
import type { DslReferencePickTarget } from "@nuinuicad/nui-language";
import type { CompiledDslDocument, SourceSnapshot, StatementInfo } from "@nuinuicad/nui-language";
import { parseDslCallStatement } from "@nuinuicad/nui-language";
import { authoredRuntimeSourceOccurrences,moduleParameterIndexAtPickAnchor,moduleCoordinatePointStatementAt, sourcePointConversionAvailabilityAt, planAbsolutePointConversion, sourceOwnerForRuntimeElementId,type CoordinateOffsetConversionPlan } from "@nuinuicad/nui-language";
import { referencePickCandidates,referencePickSourceIdentityAtTarget,type ReferencePickPointOption } from "../model/referencePickCandidates";
import { anchorReferenceElementId } from "../model/pointAnchors";
import { sourceReferenceText, type CanonicalGeometrySourceReference } from "../model/moduleSemanticCandidateBoundary";
import { normalizeDegrees360 } from "@nuinuicad/nui-language";
import { constantPointNumericAst, pointConversionNumericDefault } from "@nuinuicad/nui-language";
import { evaluateTypedExpression } from "../scalars/expressionEvaluator";
import { parseScalarExpression } from "@nuinuicad/nui-language";
import { typecheckScalarExpression } from "@nuinuicad/nui-language";
import type { ComputedPoint, ElementId, EvaluationResult, PointAnchor } from "../types/geometry";

/** Host-neutral input for a conversion query or source transformation. */
export type CoordinatePointConversionSnapshot = {
  document: CanonicalDocumentValue;
  evaluation: EvaluationResult;
};

export type CoordinatePointConversionMode = "xy" | "angle-distance";

export type CoordinatePointConversionSkipCode =
  | "stale-source"
  | "target-not-found"
  | "target-not-eligible"
  | "target-not-evaluated"
  | "base-not-candidate"
  | "base-is-target"
  | "base-not-evaluated"
  | "source-rewrite-failed"
  | "revalidation-failed";

export type CoordinatePointConversionSkip = {
  targetId: ElementId;
  reason: {
    code: CoordinatePointConversionSkipCode;
    message: string;
  };
};

export type CoordinatePointConversionTarget = {
  targetId: ElementId;
  sourceStatementId: string;
  sourceStatementIndex: number;
  statement: StatementInfo;
  sourceElement: Extract<LastGoodDslDocument["document"]["elements"][number], { type: "freePoint" }>;
  currentPoint: ComputedPoint;
  x: number;
  y: number;
};

export type CoordinatePointConversionTargetEligibility =
  | { eligible: true; target: CoordinatePointConversionTarget }
  | { eligible: false; targetId: ElementId; reason: CoordinatePointConversionSkip["reason"] };

export type CoordinatePointConversionBaseCandidate = {
  /** Stable source identity for an ordinary point or derived point accessor. */
  key: string;
  sourceElementId: ElementId;
  anchor: PointAnchor;
  /** Representative Canvas marker only; do not use it for Source deltas. */
  point: ComputedPoint;
  /** Each written reference must use the geometry at its own Source stage. */
  usesByTargetId: ReadonlyMap<ElementId, { reference: CanonicalGeometrySourceReference; point: ComputedPoint }>;
};

export type CoordinatePointConversionPlan = {
  mode: CoordinatePointConversionMode;
  sourceText: string;
  sourceRevision: number;
  targetIds: readonly ElementId[];
  base: CoordinatePointConversionBaseCandidate;
  classification: "all-success" | "partial-success" | "all-skipped";
  splices: readonly LineSplice[];
  successfulTargetIds: readonly ElementId[];
  successfulTargetCount: number;
  skippedTargets: readonly CoordinatePointConversionSkip[];
  skippedTargetCount: number;
  sourceBaseReference?: string;
};

export type CoordinatePointConversionApplyResult =
  | {
      status: "applied";
      plan: CoordinatePointConversionPlan;
      document: CanonicalDocumentValue;
    }
  | {
      status: "noop";
      plan: CoordinatePointConversionPlan;
    }
  | {
      status: "rejected";
      reason: CoordinatePointConversionSkip["reason"];
      plan: CoordinatePointConversionPlan;
    };

const numberType = { kind: "number" } as const;

const staleReason = (): CoordinatePointConversionSkip["reason"] => ({
  code: "stale-source",
  message: "変換対象のソースが現在のコンパイル済みソースと一致しません。"
});

const exactCurrentDocument = (snapshot: CoordinatePointConversionSnapshot): LastGoodDslDocument | null => {
  const { document } = snapshot;
  const compiled = document.doc;
  const sourceMap = compiled.spans.sourceMap;
  if (document.docText !== document.sourceText) return null;
  if (document.sourceText.includes("\r")) return null;
  if (sourceMap.source !== document.sourceText) return null;
  if (sourceMap.sourceRevision !== compiled.statementMap.sourceRevision) return null;
  if (compiled.statementMap.sourceRevision !== sourceMap.sourceRevision) return null;
  if (!compiled.document || !compiled.statementMap) return null;
  return compiled;
};

const sourceElementFor = (
  compiled: CompiledDslDocument,
  targetId: ElementId,
  statement: StatementInfo
) => {
  const sourceElement = compiled.sourceElementsByStatementIndex.get(statement.statementIndex);
  const documentElement = compiled.document?.elements.find((element) => element.id === targetId);
  if (!sourceElement || !documentElement || sourceElement.id !== targetId || documentElement.id !== targetId) return null;
  if (sourceElement !== documentElement && (sourceElement.name !== documentElement.name || sourceElement.type !== documentElement.type)) return null;
  return documentElement;
};

const evaluatedPointFor = (
  evaluation: EvaluationResult,
  targetId: ElementId
): ComputedPoint | null => {
  if (evaluation.evaluatedElementIds && !evaluation.evaluatedElementIds.has(targetId)) return null;
  const geometry = evaluation.computedGeometry.get(targetId);
  if (!geometry || geometry.kind !== "point") return null;
  if (!Number.isFinite(geometry.x) || !Number.isFinite(geometry.y)) return null;
  return geometry;
};

const logicalSourceFor = (compiled: CompiledDslDocument, statement: StatementInfo) => {
  const sourceStatement = compiled.statements[statement.statementIndex];
  if (!sourceStatement) return null;
  const logical = compiled.spans.logicalStatementByRangeFrom.get(sourceStatement.documentRange.from);
  if (!logical || logical.range.sourceRevision !== compiled.statementMap?.sourceRevision) return null;
  if (logical.range.from !== sourceStatement.documentRange.from || logical.range.to !== sourceStatement.documentRange.to) return null;
  return logical;
};


const evaluateConstantNumber = (
  logicalText: string,
  span: { start: number; end: number }
): { ok: true; value: number } | { ok: false } => {
  const parsed = parseScalarExpression(logicalText, span);
  if (!parsed.ast || parsed.diagnostics.length > 0 || !constantPointNumericAst(parsed.ast)) return { ok: false };

  let checked;
  try {
    checked = typecheckScalarExpression(parsed.ast, { expectedType: numberType, references: [] });
  } catch {
    return { ok: false };
  }
  if (checked.type?.kind !== "number" || checked.diagnostics.length > 0) return { ok: false };

  const evaluated = evaluateTypedExpression(checked.typed, {
    lookupBinding: () => {
      throw new Error("coordinate point conversion reached an unexpected scalar reference");
    }
  });
  return evaluated.status === "ok" && evaluated.value.kind === "number" && Number.isFinite(evaluated.value.value)
    ? { ok: true, value: evaluated.value.value }
    : { ok: false };
};

const sourceCoordinateTargetFor = (compiled: CompiledDslDocument, targetId: ElementId) => {
  const statementMap = compiled.statementMap;
  const statement = statementMap?.byElementId.get(targetId);
  const statementIndex = statement?.statementIndex;
  const sourceStatementId = statementIndex === undefined
    ? undefined
    : statementMap?.statementIdByStatementIndex?.get(statementIndex) ?? targetId;
  const owner = statementMap && sourceOwnerForRuntimeElementId({ ...compiled, statementMap }, targetId);
  if (!statement || statementIndex === undefined || !sourceStatementId || !owner ||
      owner.kind !== "ordinary" || owner.sourceStatementIndex !== statementIndex || owner.sourceStatementId !== sourceStatementId) {
    return {
      eligible: false as const,
      targetId,
      reason: { code: "target-not-found" as const, message: "変換対象が現在の通常のソース要素として解決できません。" }
    };
  }

  const compiledStatement = compiled.statements[statementIndex];
  const sourceElement = sourceElementFor(compiled, targetId, statement);
  const logical = logicalSourceFor(compiled, statement);
  if (!compiledStatement || compiledStatement.kind !== "element" || compiledStatement.type !== "freePoint" ||
      compiledStatement.construction !== "coordinate" || !sourceElement || sourceElement.type !== "freePoint" || !logical) {
    return {
      eligible: false as const,
      targetId,
      reason: { code: "target-not-eligible" as const, message: "座標変換できる独立した coordinate point ではありません。" }
    };
  }
  return { eligible: true as const, sourceStatementId, statementIndex, statement, sourceElement, logical };
};

const constantCoordinateArgumentsFor = (logicalText: string, targetId: ElementId) => {
  const parsedCall = parseDslCallStatement(logicalText);
  const xSpan = parsedCall.statement?.payloadSpans.x;
  const ySpan = parsedCall.statement?.payloadSpans.y;
  if (!parsedCall.statement || parsedCall.diagnostics.length > 0 || parsedCall.statement.construction !== "coordinate") {
    return {
      eligible: false as const,
      targetId,
      reason: { code: "target-not-eligible" as const, message: "coordinate の x / y 引数を正確に解析できません。" }
    };
  }
  const axisValue=(key:"x"|"y",span:typeof xSpan)=>{
    if(span)return evaluateConstantNumber(logicalText,span);
    if(parsedCall.statement?.args.some(arg=>arg.key===key))return {ok:false as const};
    const value=pointConversionNumericDefault("coordinate",key);
    return value===undefined?{ok:false as const}:{ok:true as const,value};
  };
  const x=axisValue("x",xSpan),y=axisValue("y",ySpan);
  if (!x.ok || !y.ok) {
    return {
      eligible: false as const,
      targetId,
      reason: { code: "target-not-eligible" as const, message: "x / y はリテラルまたは依存関係のない定数式である必要があります。" }
    };
  }
  return { eligible: true as const, x: x.value, y: y.value };
};

export const canConvertSourceCoordinatePoint = (compiled: CompiledDslDocument, targetId: ElementId): boolean => {
  const target = sourceCoordinateTargetFor(compiled, targetId);
  return target.eligible && constantCoordinateArgumentsFor(target.logical.logicalText, targetId).eligible;
};

const targetEligibility = (
  snapshot: CoordinatePointConversionSnapshot,
  targetId: ElementId
): CoordinatePointConversionTargetEligibility => {
  const compiled = exactCurrentDocument(snapshot);
  if (!compiled) return { eligible: false, targetId, reason: staleReason() };
  const target = sourceCoordinateTargetFor(compiled, targetId);
  if (!target.eligible) return target;
  const point = evaluatedPointFor(snapshot.evaluation, targetId);
  if (!point) {
    return {
      eligible: false,
      targetId,
      reason: { code: "target-not-evaluated", message: "変換対象の現在の評価座標がありません。" }
    };
  }
  const args = constantCoordinateArgumentsFor(target.logical.logicalText, targetId);
  if (!args.eligible) return args;
  const { sourceStatementId, statementIndex, statement, sourceElement } = target;

  return {
    eligible: true,
    target: {
      targetId,
      sourceStatementId,
      sourceStatementIndex: statementIndex,
      statement,
      sourceElement,
      currentPoint: point,
      x: args.x,
      y: args.y
    }
  };
};

export const coordinatePointConversionTargetEligibility = targetEligibility;

const pointCandidateKey = (option: ReferencePickPointOption): string => {
  if (option.anchor.mode === "reference") return `reference:${option.anchor.pointId}`;
  if (option.anchor.mode === "derived") return `derived:${option.anchor.elementId}:${option.anchor.pointKey}`;
  return `coordinate:${option.point.x}:${option.point.y}`;
};

const pickTargetFor = (target: CoordinatePointConversionTarget, compiled: LastGoodDslDocument): DslReferencePickTarget | null => {
  const scopeId = compiled.sourceLexicalNamespace?.scopeIndex.scopeOfStatement.get(target.sourceStatementIndex);
  const sourceStatement = compiled.statements[target.sourceStatementIndex];
  if (!scopeId) return null;
  if (!sourceStatement) return null;
  return {
    sourceAnchor: {
      sourceRevision: compiled.statementMap.sourceRevision,
      statementId: target.sourceStatementId,
      statementIndex: target.sourceStatementIndex,
      sourceOrderIndex: target.sourceStatementIndex,
      scopeId,
      statementRange: {
        from: sourceStatement.documentRange.from,
        to: sourceStatement.documentRange.to,
        startLine: target.statement.range.startLine,
        endLine: target.statement.range.endLine
      }
    },
    expectedGeometryInterface: "point",
    role: "geometry",
    multiplicity: "single",
    range: { from: sourceStatement.documentRange.from, to: sourceStatement.documentRange.to }
  };
};

const legalCandidatesFor = (
  snapshot: CoordinatePointConversionSnapshot,
  target: CoordinatePointConversionTarget,
  targetIds: ReadonlySet<ElementId>
): Map<string, { option: ReferencePickPointOption; sourceElementId: ElementId }> => {
  const compiled = exactCurrentDocument(snapshot);
  if (!compiled) return new Map();
  const pickTarget = pickTargetFor(target, compiled);
  if (!pickTarget) return new Map();
  return new Map(
    referencePickCandidates({ compiled, evaluation: snapshot.evaluation, target: pickTarget, includeHidden: true,
      // Convert is an authored replacement, so judge the reference that
      // will be written, not the rendered row or its x/y position.
      excludeCyclicSourceReferences: true,
      stagedAuthoredMembers: compiled.stagedRootScalarReferenceRoles })
      .flatMap((candidate) => candidate.options
        .filter((option): option is ReferencePickPointOption => option.kind === "point")
        .map((option) => [pointCandidateKey(option), { option, sourceElementId: candidate.elementId }] as const))
      .filter(([key, candidate]) => {
        const anchorElementId = anchorReferenceElementId(candidate.option.anchor);
        return anchorElementId !== target.targetId &&
          sourceReferenceText(candidate.option.reference, compiled.stagedRootScalarReferenceRoles) !== null &&
          (anchorElementId === null || !targetIds.has(anchorElementId)) &&
          Number.isFinite(candidate.option.point.x) && Number.isFinite(candidate.option.point.y) &&
          key.length > 0;
      })
  );
};

/** Returns only point references legal for every selected target. */
export const coordinatePointConversionBaseCandidates = ({
  snapshot,
  targetIds
}: {
  snapshot: CoordinatePointConversionSnapshot;
  targetIds: readonly ElementId[];
}): CoordinatePointConversionBaseCandidate[] => {
  const compiled = exactCurrentDocument(snapshot);
  if (!compiled) return [];
  const uniqueTargetIds = [...new Set(targetIds)];
  const targets = uniqueTargetIds
    .map((targetId) => targetEligibility(snapshot, targetId))
    .flatMap((result) => result.eligible ? [result.target] : []);
  if (targets.length === 0) return [];

  const targetSet = new Set(uniqueTargetIds);
  const candidateMaps = targets.map((target) => legalCandidatesFor(snapshot, target, targetSet));
  const first = candidateMaps[0]!;
  return [...first.entries()]
    .filter(([key]) => candidateMaps.every((candidateMap) => candidateMap.has(key)))
    .map(([key, firstCandidate]) => ({
      key,
      sourceElementId: firstCandidate.sourceElementId,
      anchor: firstCandidate.option.anchor,
      point: firstCandidate.option.point,
      usesByTargetId: new Map(targets.map((target, index) => {
        const { reference, point } = candidateMaps[index]!.get(key)!.option;
        return [target.targetId, { reference, point }];
      }))
    }));
};

const formatNumber = (value: number): string => Object.is(value, -0) ? "0" : String(value);

const baseHasNoCurrentCoordinate = (
  snapshot: CoordinatePointConversionSnapshot,
  base: CoordinatePointConversionBaseCandidate
) => {
  const geometry = snapshot.evaluation.computedGeometry.get(base.sourceElementId);
  return !geometry ||
    (snapshot.evaluation.evaluatedElementIds !== undefined && !snapshot.evaluation.evaluatedElementIds.has(base.sourceElementId));
};

const rawArgumentText = (logicalText: string, arg: { key: string | null; keySpan: { start: number; end: number } | null; valueSpan: { start: number; end: number } }): string | null =>
  arg.key && arg.keySpan ? logicalText.slice(arg.keySpan.start, arg.valueSpan.end).trim() : null;

const lineNumberAtOffset = (source: string, offset: number): number => {
  let line = 1;
  for (let index = 0; index < offset; index += 1) if (source[index] === "\n") line += 1;
  return line;
};

const rewriteStatement = (
  snapshot: CoordinatePointConversionSnapshot,
  target: CoordinatePointConversionTarget,
  basePoint: ComputedPoint,
  baseReference: CanonicalGeometrySourceReference,
  mode: CoordinatePointConversionMode
): LineSplice | null => {
  const compiled = exactCurrentDocument(snapshot);
  if (!compiled) return null;
  const logical = logicalSourceFor(compiled, target.statement);
  const sourceStatement = compiled.statements[target.sourceStatementIndex];
  if (!logical) return null;
  if (!sourceStatement) return null;
  const parsed = parseDslCallStatement(logical.logicalText);
  const constructionSpan = parsed.statement?.constructionSpan;
  if (!parsed.statement || parsed.diagnostics.length > 0 || parsed.statement.construction !== "coordinate" || !constructionSpan) return null;

  let open = constructionSpan.end;
  while (/\s/.test(logical.logicalText[open] ?? "")) open += 1;
  if (logical.logicalText[open] !== "(") return null;
  const close = matchingDslDelimiter(logical.logicalText, open);
  if (close < 0) return null;

  const preservedArgs = parsed.statement.args
    .filter((arg) => arg.key !== null && arg.key !== "x" && arg.key !== "y")
    .map((arg) => ({ key: arg.key!, text: rawArgumentText(logical.logicalText, arg)! }))
    .filter((arg): arg is { key: string; text: string } => Boolean(arg.text));
  const reference = sourceReferenceText(baseReference, compiled.stagedRootScalarReferenceRoles);
  if (!reference) return null;
  const dx = target.currentPoint.x - basePoint.x;
  const dy = target.currentPoint.y - basePoint.y;
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;
  const replacementArgs = mode === "xy"
    ? [
        { key: "from", text: `from: ${reference}` },
        { key: "dx", text: `dx: ${formatNumber(dx)}` },
        { key: "dy", text: `dy: ${formatNumber(dy)}` }
      ]
    : [
        { key: "from", text: `from: ${reference}` },
        { key: "angle", text: `angle: ${formatNumber(dx === 0 && dy === 0 ? 0 : normalizeDegrees360(Math.atan2(dy, dx) * 180 / Math.PI))}` },
        { key: "distance", text: `distance: ${formatNumber(Math.hypot(dx, dy))}` }
      ];
  const next = {
    header: `${logical.logicalText.slice(0, constructionSpan.start)}${mode === "xy" ? "offset" : "polar"}(`,
    args: [...replacementArgs, ...preservedArgs],
    close: ")" as const,
    argumentSeparator: "comma" as const
  };

  const startLine = target.statement.line;
  const endLine = Math.max(target.statement.endLine, target.statement.range.endLine);
  const oldLines = compiled.sourceLines.slice(startLine - 1, endLine);
  if (oldLines.length === 0) return null;
  const oldArgLineByKey = new Map<string, number>();
  for (const attr of sourceStatement.attrs) {
    const physical = attr.physicalSpan?.segments[0];
    if (physical) oldArgLineByKey.set(attr.key, lineNumberAtOffset(compiled.spans.sourceMap.source, physical.from) - startLine);
  }
  const indent = oldLines[0]!.match(/^\s*/)?.[0] ?? "";
  const replacementLines = mergeStatementComments({
    oldLines,
    oldArgLineByKey,
    next,
    indent,
    lexicalLines: compiled.spans.sourceMap.lexicalLines.slice(startLine - 1, endLine)
  });
  return { startLine, endLine, replacementLines };
};

export const moduleAbsoluteCoordinateAt = (
  compiled: CompiledDslDocument, source: SourceSnapshot, position: number,anchor=position
) => {
  const available=sourcePointConversionAvailabilityAt(source,compiled,position,anchor);
  if(!available?.absolute||!available.moduleDefinitionId||(!available.toOffset&&!available.toPolar))return null;
  const owner = moduleCoordinatePointStatementAt(source, compiled, position,anchor);
  if (!owner) return null;
  const args = constantCoordinateArgumentsFor(owner.logicalText, owner.statementId);
  return args.eligible ? { ...owner, x: args.x, y: args.y } : null;
};

type ModuleAbsoluteCoordinate = NonNullable<ReturnType<typeof moduleAbsoluteCoordinateAt>>;
type ModuleCoordinateBase = { text:string;reference:CanonicalGeometrySourceReference;point:ComputedPoint;sourceIdentity:string };

export const moduleCoordinateConversionFor = (
  snapshot: CoordinatePointConversionSnapshot,owner:ModuleAbsoluteCoordinate,mode:CoordinatePointConversionMode="xy"
) => {
  const compiled = exactCurrentDocument(snapshot);
  const materialized = compiled?.moduleMaterialization;
  if (!compiled || !materialized) return null;
  const targets=authoredRuntimeSourceOccurrences(compiled,owner.statementIndex,materialized.rootDocumentId);
  if(!targets?.length)return null;
  const occurrences=targets.map(entry=>{
    const sourceOwner=entry.owner,id=sourceOwner.runtimeElementId;
    if(sourceOwner.kind!=="moduleBody"||sourceOwner.origin?.moduleDefinitionStatementId!==owner.moduleDefinitionId||
      sourceOwner.sourceDocumentId!==materialized.rootDocumentId)return null;
    const runtimePath=entry.runtimeInstancePath;
    const element = compiled.document.elements.find(item => item.id === id);
    const point = snapshot.evaluation.preMutationGeometry?.get(id) ?? evaluatedPointFor(snapshot.evaluation, id);
    if (sourceOwner?.kind !== "moduleBody" || sourceOwner.sourceStatementIndex !== owner.statementIndex ||
        sourceOwner.sourceStatementId !== owner.statementId || !runtimePath.length ||
        element?.type !== "freePoint" || point?.kind !== "point" ||
        !Object.is(point.x, owner.x) || !Object.is(point.y, owner.y) ||
        snapshot.evaluation.errors.some(error => error.elementId === id) ||
        snapshot.evaluation.forGroupGeneratedRows?.some(row => row.templateElementId === id)) return null;
    const target: CoordinatePointConversionTarget = {
      targetId: id, sourceStatementId: owner.statementId, sourceStatementIndex: owner.statementIndex,
      statement: owner.statement, sourceElement: element, currentPoint: point, x: owner.x, y: owner.y
    };
    return { runtimePath, target };
  });
  if (!occurrences.length || occurrences.some(item => item === null)) return null;
  const all = occurrences.filter(item => item !== null);
  if (new Set(all.map(row => JSON.stringify(row.runtimePath))).size !== all.length) return null;
  const pickTarget = pickTargetFor(all[0]!.target, compiled);
  if (!pickTarget) return null;
  const options = referencePickCandidates({
    compiled, evaluation: snapshot.evaluation, target: pickTarget, includeHidden: true,
    excludeCyclicSourceReferences: true, stagedAuthoredMembers: compiled.stagedRootScalarReferenceRoles,
    retainModuleParameterBindings: true
  });
  const currentTargets = new Set(targets.map(row => row.owner.runtimeElementId));
  const maps = all.map(({ runtimePath }) => {
    const candidates = new Map<string, ModuleCoordinateBase>();
    const admittedIdentity = new Map<string, string>();
    const ambiguous = new Set<string>();
    for (const candidate of options) {
      for (const option of candidate.options) {
        if (option.kind !== "point") continue;
        const anchorId = anchorReferenceElementId(option.anchor);
        if (!anchorId || currentTargets.has(anchorId)) continue;
        const origin = materialized.originByRuntimeElementId.get(anchorId);
        // An authored parameter belongs to its receiving occurrence even
        // when the point itself is evaluated in the caller's scope.
        const parameter = option.moduleParameterBinding;
        const basePath = parameter?.instancePath ?? origin?.runtimeInstancePath ?? origin?.instancePath;
        if (!basePath || (parameter ? basePath.length !== runtimePath.length : basePath.length < runtimePath.length) ||
            !runtimePath.every((part, index) => basePath[index] === part)) continue;
        const text = sourceReferenceText(option.reference, compiled.stagedRootScalarReferenceRoles);
        if (!text || !Number.isFinite(option.point.x) || !Number.isFinite(option.point.y)) continue;
        const parameterIndex=parameter?moduleParameterIndexAtPickAnchor(compiled,pickTarget.sourceAnchor,owner.moduleDefinitionId,option.reference.base):null;
        const sourceIdentity=parameter
          ?parameterIndex===null?null:JSON.stringify(["formal",owner.moduleDefinitionId,parameterIndex,option.reference.pointKey??null,
            option.reference.occurrenceIndex??null,parameter.stagePath??null])
          :(()=>{
            const identity=referencePickSourceIdentityAtTarget(compiled,pickTarget,option.reference);
            return identity?JSON.stringify(["authored",identity,option.reference.pointKey??null,option.reference.occurrenceIndex??null]):null;
          })();
        if(!sourceIdentity)continue;
        const key = JSON.stringify([sourceIdentity,pointCandidateKey(option), option.moduleParameterBinding?.stagePath ?? null]);
        const admitted = admittedIdentity.get(text);
        if (admitted && admitted !== key) ambiguous.add(text);
        else {
          admittedIdentity.set(text, key);
          candidates.set(text, { text, point: option.point, reference: option.reference,sourceIdentity });
        }
      }
    }
    for (const text of ambiguous) candidates.delete(text);
    return candidates;
  });
  const first = maps[0]!;
  const bases = [...first.values()].filter(({text,point,sourceIdentity}) =>
    Number.isFinite(owner.x-point.x)&&Number.isFinite(owner.y-point.y)&&maps.every(map=>{
      const other=map.get(text);
      return other?.sourceIdentity===sourceIdentity&&Object.is(owner.x-point.x,owner.x-other.point.x)&&
        Object.is(owner.y-point.y,owner.y-other.point.y);
    }));
  return {
    bases,
    plan(baseText: string) {
      const base = bases.find(({ text }) => text === baseText);
      if (!base) return null;
      const start=compiled.statements[owner.statementIndex]?.namePhysicalSpan?.segments[0]?.from;
      if(start===undefined)return null;
      const source={normalizedSource:snapshot.document.sourceText,sourceRevision:compiled.statementMap.sourceRevision};
      const proposal=planAbsolutePointConversion(source,compiled,start,start,mode==="xy"?"offset":"polar",baseText,
        owner.x-base.point.x,owner.y-base.point.y);
      if(proposal.status!=="planned")return null;
      const splice=sourcePointConversionSplice(proposal.plan);
      return splice?{splice,proof:proposal.plan}:null;
    }
  };
};

/** Keep the existing host line-splice boundary; the plan owns all text
 * changes and both compiled statement identities. */
export const sourcePointConversionSplice=(plan:CoordinateOffsetConversionPlan):LineSplice|null=>{
  const before=plan.before.statements[plan.statementIndex],after=plan.candidate.statements[plan.statementIndex];
  if(!before||!after||plan.before.statementMap.statementIdByStatementIndex?.get(plan.statementIndex)!==plan.statementId||
    plan.candidate.statementMap.statementIdByStatementIndex?.get(plan.statementIndex)!==plan.statementId)return null;
  const splice={startLine:before.line,endLine:before.endLine,replacementLines:plan.candidate.sourceLines.slice(after.line-1,after.endLine)};
  return applyLineSplices(plan.before.spans.sourceMap.source,[splice])===plan.candidate.spans.sourceMap.source?splice:null;
};

/** Shared Source-origin absolute conversion, used by both native and Canvas
 * base selection. The host must still prove the resulting runtime transition. */
export const planSourceAbsolutePointFromBase=(snapshot:CoordinatePointConversionSnapshot,targetId:ElementId,
  base:CoordinatePointConversionBaseCandidate,mode:CoordinatePointConversionMode)=>{
  const compiled=exactCurrentDocument(snapshot),eligibility=targetEligibility(snapshot,targetId);
  const use=base.usesByTargetId.get(targetId);
  if(!compiled||!eligibility.eligible||!use)return null;
  const reference=sourceReferenceText(use.reference,compiled.stagedRootScalarReferenceRoles);
  const position=compiled.statements[eligibility.target.sourceStatementIndex]?.namePhysicalSpan?.segments[0]?.from;
  if(!reference||position===undefined)return null;
  const source={normalizedSource:snapshot.document.sourceText,sourceRevision:compiled.statementMap.sourceRevision};
  const proposal=planAbsolutePointConversion(source,compiled,position,position,mode==="xy"?"offset":"polar",reference,
    eligibility.target.currentPoint.x-use.point.x,eligibility.target.currentPoint.y-use.point.y);
  if(proposal.status!=="planned")return null;
  const splice=sourcePointConversionSplice(proposal.plan);
  return splice?{splice,proof:proposal.plan,reference}:null;
};

const sameSplices = (left: readonly LineSplice[], right: readonly LineSplice[]) =>
  left.length === right.length && left.every((splice, index) => {
    const other = right[index];
    return other && splice.startLine === other.startLine && splice.endLine === other.endLine &&
      splice.replacementLines.length === other.replacementLines.length &&
      splice.replacementLines.every((line, lineIndex) => line === other.replacementLines[lineIndex]);
  });

const classificationFor = (successful: readonly ElementId[], skipped: readonly CoordinatePointConversionSkip[]) =>
  successful.length === 0 ? "all-skipped" as const : skipped.length === 0 ? "all-success" as const : "partial-success" as const;

export const planCoordinatePointConversion = ({
  snapshot,
  targetIds,
  base,
  mode,
  sourceOrigin=false
}: {
  snapshot: CoordinatePointConversionSnapshot;
  targetIds: readonly ElementId[];
  base: CoordinatePointConversionBaseCandidate;
  mode: CoordinatePointConversionMode;
  sourceOrigin?:boolean;
}): CoordinatePointConversionPlan => {
  const compiled = exactCurrentDocument(snapshot);
  const sourceRevision = compiled?.statementMap.sourceRevision ?? -1;
  const uniqueTargetIds = [...new Set(targetIds)];
  const skippedTargets: CoordinatePointConversionSkip[] = [];
  const successfulTargetIds: ElementId[] = [];
  const splices: LineSplice[] = [];
  let sourceBaseReference:string|undefined;
  const candidates = coordinatePointConversionBaseCandidates({ snapshot, targetIds: uniqueTargetIds });
  const currentBase = candidates.find((candidate) => candidate.key === base.key);
  const selectedBaseElementId = anchorReferenceElementId(base.anchor);

  for (const targetId of uniqueTargetIds) {
    const eligibility = targetEligibility(snapshot, targetId);
    if (!eligibility.eligible) {
      skippedTargets.push({ targetId, reason: eligibility.reason });
      continue;
    }
    if (selectedBaseElementId === targetId) {
      skippedTargets.push({ targetId, reason: { code: "base-is-target", message: "対象点自身を基準点にはできません。" } });
      continue;
    }
    if (!currentBase) {
      skippedTargets.push({
        targetId,
        reason: baseHasNoCurrentCoordinate(snapshot, base)
          ? { code: "base-not-evaluated", message: "基準点の現在の評価座標がありません。" }
          : { code: "base-not-candidate", message: "選択した基準点は全対象に共通する合法な候補ではありません。" }
      });
      continue;
    }
    const anchorElementId = anchorReferenceElementId(currentBase.anchor);
    if (anchorElementId === targetId) {
      skippedTargets.push({ targetId, reason: { code: "base-is-target", message: "対象点自身を基準点にはできません。" } });
      continue;
    }
    const use = currentBase.usesByTargetId.get(targetId);
    if (!use || !Number.isFinite(use.point.x) || !Number.isFinite(use.point.y)) {
      skippedTargets.push({ targetId, reason: { code: "base-not-evaluated", message: "基準点の現在の評価座標がありません。" } });
      continue;
    }
    const sourcePlan=sourceOrigin&&uniqueTargetIds.length===1?planSourceAbsolutePointFromBase(snapshot,targetId,currentBase,mode):null;
    const splice = sourceOrigin?sourcePlan?.splice:rewriteStatement(snapshot, eligibility.target, use.point, use.reference, mode);
    if(sourcePlan)sourceBaseReference=sourcePlan.reference;
    if (!splice) {
      skippedTargets.push({ targetId, reason: { code: "source-rewrite-failed", message: "対象 statement を安全に書き換えられません。" } });
      continue;
    }
    successfulTargetIds.push(targetId);
    splices.push(splice);
  }

  splices.sort((left, right) => left.startLine - right.startLine);
  const planBase = currentBase ?? base;
  return {
    mode,
    sourceText: snapshot.document.sourceText,
    sourceRevision,
    targetIds: uniqueTargetIds,
    base: planBase,
    classification: classificationFor(successfulTargetIds, skippedTargets),
    splices,
    successfulTargetIds,
    successfulTargetCount: successfulTargetIds.length,
    skippedTargets,
    skippedTargetCount: skippedTargets.length,
    ...(sourceBaseReference?{sourceBaseReference}:{})
  };
};

/** Revalidates source identity, target legality, base legality, and evaluation before committing. */
export const applyCoordinatePointConversionPlan = (
  plan: CoordinatePointConversionPlan,
  snapshot: CoordinatePointConversionSnapshot
): CoordinatePointConversionApplyResult => {
  const compiled = exactCurrentDocument(snapshot);
  if (!compiled || snapshot.document.sourceText !== plan.sourceText || compiled.statementMap.sourceRevision !== plan.sourceRevision) {
    return { status: "rejected", reason: staleReason(), plan };
  }
  const revalidated = planCoordinatePointConversion({
    snapshot,
    targetIds: plan.targetIds,
    base: plan.base,
    mode: plan.mode,
    sourceOrigin:plan.sourceBaseReference!==undefined
  });
  if (!sameSplices(plan.splices, revalidated.splices) ||
      plan.successfulTargetIds.length !== revalidated.successfulTargetIds.length ||
      plan.successfulTargetIds.some((id, index) => id !== revalidated.successfulTargetIds[index])) {
    return {
      status: "rejected",
      reason: { code: "revalidation-failed", message: "再検証時に対象、基準点、評価結果、または source span が変化しました。" },
      plan: revalidated
    };
  }
  if (revalidated.splices.length === 0) return { status: "noop", plan: revalidated };
  const createdElementIds = [...revalidated.successfulTargetIds].sort((left, right) => {
    const leftIndex = compiled.statementMap.byElementId.get(left)?.statementIndex ?? Number.MAX_SAFE_INTEGER;
    const rightIndex = compiled.statementMap.byElementId.get(right)?.statementIndex ?? Number.MAX_SAFE_INTEGER;
    return leftIndex - rightIndex;
  });
  const committed = commitLineSplicePatch(snapshot.document, revalidated.splices, { createdElementIds });
  if (committed.status !== "committed") {
    return {
      status: "rejected",
      reason: { code: "revalidation-failed", message: committed.status === "failed" ? committed.reason : "変換対象に変更がありません。" },
      plan: revalidated
    };
  }
  return { status: "applied", plan: revalidated, document: committed.value };
};
