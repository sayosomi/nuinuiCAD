import type { CompiledDslDocument } from "./dslDocument";
import { exactPhysicalSpan, type DiagnosticSpanContext } from "./dslDiagnosticSpan";
import type { DslReferencePickSourceAnchor, DslReferencePickTarget } from "./dslReferencePickQuery";
import { stageReferenceLayoutFor } from "./dslRootStageReferenceLayout";
import type { DslSpan, DslStatement } from "./dslTypes";
import type { DslPhysicalSpan } from "./logicalStatementSourceMap";
import type { GraphUnassignedReferenceTarget } from "./moduleUnassignedReference";
import { referencePickStatementIdentityAt } from "./sourceOwnership";

type StageStatement = Extract<DslStatement, { kind: "transformation" }>;
export type StageReferenceSourceSlot = GraphUnassignedReferenceTarget & {
  phase: "stageHeader" | "stagePoint";
  ordinal: number;
  parameterKey: string;
  source: string;
  state: "hole" | "occupied";
};

/** Exact parsed leaf of a stage header or named input. Both filled and
 * placeholder spellings use the same registry type and physical source
 * mapping. Neither grants stage execution or candidate authority. */
export const stageReferenceSlotsInStatement = (
  spans: DiagnosticSpanContext, statement: StageStatement
): StageReferenceSourceSlot[] => {
  const layout = stageReferenceLayoutFor(statement.construction);
  const logical = spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
  if (!layout || !logical || statement.sourceRevision !== spans.sourceMap.sourceRevision ||
      logical.range.sourceRevision !== statement.sourceRevision || logical.range.to !== statement.documentRange.to) return [];
  const slot = (source: string, logicalSpan: DslSpan, parsedPhysical: DslPhysicalSpan | null | undefined,
    descriptor: typeof layout.headerArguments[number], phase: StageReferenceSourceSlot["phase"], ordinal: number
  ): StageReferenceSourceSlot | null => {
    const physicalSpan = exactPhysicalSpan(spans, statement, logicalSpan);
    const range = physicalSpan?.segments[0];
    if (!source || logical.logicalText.slice(logicalSpan.start, logicalSpan.end) !== source ||
        !range || physicalSpan.sourceRevision !== statement.sourceRevision || physicalSpan.segments.length !== 1 ||
        parsedPhysical?.sourceRevision !== statement.sourceRevision || parsedPhysical.segments.length !== 1 ||
        parsedPhysical.segments[0]?.from !== range.from || parsedPhysical.segments[0]?.to !== range.to ||
        spans.sourceMap.source.slice(range.from, range.to) !== source) return null;
    return {
      label: phase === "stageHeader" ? "target" : descriptor.label,
      parameterKey: descriptor.parameterKey, source, state: source === "<?>" ? "hole" : "occupied",
      logicalSpan, physicalSpan, range, phase, ordinal,
      geometryInterface: descriptor.role.expectedGeometryInterface, role: descriptor.role.role,
      ...(phase === "stageHeader" ? { stageOrdinal: ordinal } : {})
    };
  };
  const singleList = layout.headerArguments.length === 1 && layout.headerArguments[0]?.role.multiplicity === "multiple";
  const headers = statement.targets.flatMap((target, ordinal) => {
    const descriptor = layout.headerArguments[singleList ? 0 : ordinal];
    const proof = descriptor && slot(target.source, target.span, statement.targetPhysicalSpans?.[ordinal], descriptor, "stageHeader", ordinal);
    return proof ? [proof] : [];
  });
  const points = layout.pointArguments.flatMap((descriptor, ordinal) => {
    const attrs = statement.attrs.filter(attr => attr.key === descriptor.label);
    const attr = attrs.length === 1 ? attrs[0] : undefined;
    const proof = attr && slot(attr.value, { start: attr.valueStart, end: attr.valueEnd }, attr.physicalSpan, descriptor, "stagePoint", ordinal);
    return proof ? [proof] : [];
  });
  return [...headers, ...points];
};

/** Protocol anchors have only physical/index facts, rather than session-local
 * IDs. Resolve the current compiler's statement ID instead of transferring
 * an identity from another process. Local anchors additionally check theirs. */
type StageSourceAnchor = Pick<DslReferencePickSourceAnchor, "statementIndex" | "statementRange"> &
  Partial<Pick<DslReferencePickSourceAnchor, "statementId" | "sourceRevision" | "scopeId">>;
export const stageReferenceSourceForAnchor = (compiled: CompiledDslDocument, anchor: StageSourceAnchor) => {
  if (!anchor?.statementRange) return null;
  const statement = compiled.statements[anchor.statementIndex];
  const id = referencePickStatementIdentityAt(compiled, anchor.statementIndex);
  const scope = compiled.sourceLexicalNamespace?.scopeIndex.scopeOfStatement.get(anchor.statementIndex) ??
    compiled.sourceLexicalNamespace?.scopeIndex.rootScopeId;
  const map = compiled.spans.sourceMap;
  const range = statement?.documentRange;
  if (statement?.kind !== "transformation" || !range || !id ||
      range.sourceRevision !== map.sourceRevision || range.from !== anchor.statementRange.from || range.to !== anchor.statementRange.to ||
      range.startLine !== anchor.statementRange.startLine || range.endLine !== anchor.statementRange.endLine ||
      (anchor.statementId !== undefined && id !== anchor.statementId) ||
      (anchor.sourceRevision !== undefined && map.sourceRevision !== anchor.sourceRevision) ||
      (anchor.scopeId !== undefined && scope !== anchor.scopeId)) return null;
  return { statement, statementId: id, slots: stageReferenceSlotsInStatement(compiled.spans, statement) };
};

export const sameStageMarkerSource = (slot: StageReferenceSourceSlot, marker: GraphUnassignedReferenceTarget) =>
  slot.state === "hole" && slot.phase === marker.phase && slot.stageOrdinal === marker.stageOrdinal &&
  slot.label === marker.label && slot.role === marker.role && slot.geometryInterface === marker.geometryInterface &&
  slot.logicalSpan.start === marker.logicalSpan.start && slot.logicalSpan.end === marker.logicalSpan.end &&
  slot.range.from === marker.range.from && slot.range.to === marker.range.to &&
  marker.physicalSpan.sourceRevision === slot.physicalSpan.sourceRevision && marker.physicalSpan.segments.length === 1 &&
  marker.physicalSpan.segments[0]?.from === slot.range.from && marker.physicalSpan.segments[0]?.to === slot.range.to;

export type StageReferenceTarget = Pick<DslReferencePickTarget, "range" | "role" | "syntax" | "expectedGeometryInterface" | "multiplicity"> & {
  sourceAnchor: StageSourceAnchor;
};

export const stageSlotMatchesTarget = (slot: StageReferenceSourceSlot, target: StageReferenceTarget) =>
  target.multiplicity === "single" && slot.role === target.role && slot.geometryInterface === target.expectedGeometryInterface &&
  (slot.phase === "stageHeader") === (target.syntax === "transformationTarget") &&
  slot.range.from === target.range.from && slot.range.to === target.range.to;
