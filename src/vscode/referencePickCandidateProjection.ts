import { referencePickDraftExecutionFor } from "./referencePickDraftExecution";
import {
  compileDslDocument, sourceInterpretationFor,
  parseDslSnapshot,
  parseDslAuthoredTransformationTarget,
  parseDslSourceReference,
  queryDslReferencePickTarget,
  type CompiledDslDocument,
  type SourceSnapshot
} from "@nuinuicad/nui-language";
import { isLastGoodDslDocument, reconcileStatements, type LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { isEmptyExtractRightBoundary, proveTemporarilyCompletedExtract } from "./referencePickExtractProjectionProof";
import { proveTerminalTangentLineHole } from "./referencePickTerminalGeometryHole";
import { reanchorInsertedReferencePickTargetToCanvasSnapshot } from "./referencePickCanvasSession";
import { referencePickSeedReferences, referencePickTargetMatchesProof, type VscodeReferencePickStartRequest } from "./referencePickProtocol";

/** A Pick-only execution artifact. The current Source remains target and edit
 * authority; neither the canonical document nor its history is changed here. */
export const terminalGeometryHoleForPickRequest = ({ source, compiled, request }: {
  source: SourceSnapshot;
  compiled: CompiledDslDocument;
  request: VscodeReferencePickStartRequest;
}) => {
  if (request.mode === "browse" || !request.targetProof) return null;
  const target = queryDslReferencePickTarget({
    source, position: request.normalizedSourceOffset, semantic: {
      sourceRevision: source.sourceRevision, sourceText: source.normalizedSource, compiled
    }
  });
  return target && referencePickTargetMatchesProof(source.normalizedSource, target, request.targetProof)
    ? proveTerminalTangentLineHole(source, compiled, target) : null;
};

export const hasUnassignedReferenceDiagnostics = (compiled: CompiledDslDocument): boolean =>
  compiled.diagnostics.some(diagnostic => diagnostic.code === "unassigned-geometry-reference");

export const projectIncompleteReferencePickCandidate = ({
  source, compiled, request
}: {
  source: SourceSnapshot;
  compiled: CompiledDslDocument;
  request: VscodeReferencePickStartRequest;
}): LastGoodDslDocument | null => {
  if (
    !request.targetProof ||
    !compiled.statementMap ||
    compiled.spans.sourceMap.source !== source.normalizedSource ||
    compiled.spans.sourceMap.sourceRevision !== source.sourceRevision ||
    compiled.statementMap.sourceRevision !== source.sourceRevision
  ) return null;
  const authoredRoles = compiled.stagedRootScalarReferenceRoles;
  const target = queryDslReferencePickTarget({
    source, position: request.normalizedSourceOffset,
    semantic: { sourceRevision: source.sourceRevision, sourceText: source.normalizedSource, compiled }
  });
  if (!target ||
    !referencePickTargetMatchesProof(source.normalizedSource, target, request.targetProof)) return null;
  if (hasUnassignedReferenceDiagnostics(compiled)) {
    const provisional = referencePickDraftExecutionFor(compiled, target);
    return provisional && isLastGoodDslDocument(provisional) ? provisional : null;
  }
  const tangentLine = proveTerminalTangentLineHole(source, compiled, target);
  if (tangentLine) {
    // Import graphs must be recovered by the Host with exact saved dependencies.
    if (compiled.statements.some(statement => statement.kind === "import")) return null;
    return compileCandidateProjection(tangentLine.prefix, source, compiled, target);
  }
  if (compiled.document) return null;
  const statement = compiled.statements[target.sourceAnchor.statementIndex];
  if (!statement || (statement.kind !== "transformation" && statement.kind !== "extract")) return null;
  if (statement.kind === "transformation" && target.syntax !== "transformationTarget") return null;
  const targetText = source.normalizedSource.slice(target.range.from, target.range.to);
  const unfinishedTargetList = statement.kind === "transformation" && statement.targets.length === 0 &&
    targetText.startsWith("[") && targetText.endsWith(",") &&
    source.normalizedSource.slice(target.range.to, statement.documentRange.to).trim() === "" &&
    (referencePickSeedReferences(request.targetProof, authoredRoles)?.length ?? 0) > 0;
  const targetDiagnostic = (diagnostic: CompiledDslDocument["diagnostics"][number]) => {
    if (statement.kind === "extract") {
      if (diagnostic.code !== "extract-point-boundary-required") return false;
      const span = diagnostic.physicalSpan;
      return span?.sourceRevision === source.sourceRevision && span.segments.every(segment =>
        segment.from >= target.range.from && segment.to <= target.range.to);
    }
    if (diagnostic.code === "missing-construction-argument" || diagnostic.code === "missing-attribute-value") return true;
    if (unfinishedTargetList && (diagnostic.code === "unclosed-call" || diagnostic.code === "missing-transformation-call-open")) return true;
    if (diagnostic.code !== "malformed-transformation-target" &&
      diagnostic.code !== "transformation-target-kind-incompatible") return false;
    if (!diagnostic.physicalSpan) return diagnostic.code === "transformation-target-kind-incompatible" ||
      (diagnostic.statementIndex === target.sourceAnchor.statementIndex && diagnostic.logicalSpan !== undefined &&
        diagnostic.logicalSpan.start >= statement.targetSpan.start && diagnostic.logicalSpan.end <= statement.targetSpan.end);
    if (diagnostic.physicalSpan.sourceRevision !== source.sourceRevision) return false;
    return diagnostic.physicalSpan.segments.every(segment =>
      (segment.from >= target.range.from && segment.to <= target.range.to) ||
      ((target.range.from === target.range.to || diagnostic.code === "transformation-target-kind-incompatible") &&
        statement.keywordPhysicalSpan?.segments.some(keyword =>
          segment.from >= keyword.from && segment.to <= keyword.to))
    );
  };
  if ([...compiled.diagnostics, ...(compiled.bindingIssueDiagnostics ?? [])].some(diagnostic =>
    diagnostic.severity === "error" && diagnostic.line >= statement.line &&
    diagnostic.line <= statement.endLine && !targetDiagnostic(diagnostic)
  )) return null;
  // A complete canonical selector is source-owned selection state, not a
  // recoverable hole. Malformed legacy/quoted paths must not be projected as
  // if their existing selection were empty.
  if (statement.kind === "transformation" &&
    statement.targets.some(item => !(authoredRoles && parseDslAuthoredTransformationTarget(item.source)) &&
      parseDslSourceReference(item.source).kind !== "valid")) return null;
  const incomplete = statement.kind === "extract"
    ? target.range.from === target.range.to || parseDslSourceReference(source.normalizedSource.slice(target.range.from, target.range.to)).kind !== "valid"
    : statement.targets.length < (target.selectionCount?.min ?? 1) ||
    compiled.diagnostics.some(item => item.code === "malformed-transformation-target" &&
      item.line >= statement.line && item.line <= statement.endLine);
  if (!incomplete) return null;
  const { from, to, sourceRevision } = statement.documentRange;
  if (sourceRevision !== source.sourceRevision || from < 0 || to <= from || to > source.normalizedSource.length) return null;
  const temporaryEnd = isEmptyExtractRightBoundary(compiled, target);
  const candidateText = temporaryEnd
    ? source.normalizedSource.slice(0, target.range.from) + "end" + source.normalizedSource.slice(target.range.to)
    : source.normalizedSource.slice(0, from) + source.normalizedSource.slice(to);
  return compileCandidateProjection(candidateText, source, compiled, target, temporaryEnd);
};

const compileCandidateProjection = (
  candidateText: string,
  source: SourceSnapshot,
  compiled: CompiledDslDocument,
  target: NonNullable<ReturnType<typeof queryDslReferencePickTarget>>,
  temporaryEnd = false
): LastGoodDslDocument | null => {
  if (!compiled.statementMap) return null;
  const authoredRoles = compiled.stagedRootScalarReferenceRoles;
  const candidateSource = { normalizedSource: candidateText, sourceRevision: source.sourceRevision + 1 };
  const parsed = parseDslSnapshot(candidateSource, authoredRoles, compiled.namespaceTransition);
  const reconciled = reconcileStatements({
    namespaceTransition: compiled.namespaceTransition, oldStatements: compiled.statements,
    oldLines: compiled.sourceLines,
    oldElementIds: compiled.statementMap.elementIdByStatementIndex,
    oldStatementIds: compiled.statementMap.statementIdByStatementIndex,
    newStatements: parsed.statements,
    newLines: candidateText.split("\n")
  });
  const candidate = compileDslDocument(candidateText, {
    preparsed: parsed,
    ...sourceInterpretationFor(compiled),
    sourceRevision: candidateSource.sourceRevision,
    assignedElementIds: reconciled.assignedIds,
    assignedStatementIds: reconciled.assignedIds
  });
  if (!isLastGoodDslDocument(candidate) ||
    [...candidate.diagnostics, ...(candidate.bindingIssueDiagnostics ?? [])].some(item => item.severity === "error") ||
    !(temporaryEnd ? proveTemporarilyCompletedExtract : reanchorInsertedReferencePickTargetToCanvasSnapshot)({
      target, currentCompiled: compiled,
      canvasSnapshot: { source: candidateSource, compiled: candidate }
    })) return null;
  return candidate;
};
