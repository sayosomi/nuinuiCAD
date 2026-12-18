import type { CompiledDslDocument } from "@nuinuicad/nui-language";
import { normalizedOffsetFromRaw, normalizedSourceFor, rawOffsetFromNormalized } from "./sourceOffsetAdapter";
import { exactStaleReferenceCompile } from "../../src/model/staleCanvasReferenceProof";
import {
  createStaleCanvasOperandEditWitness,
  type StaleCanvasOperandEdit,
  type StaleCanvasOperandEditSnapshot
} from "./staleCanvasOperandEditWitness";

type ExactCompile = NonNullable<ReturnType<typeof exactStaleReferenceCompile>>;
type Role = "start" | "end";
type Slot = Readonly<{ statementId: string; role: Role; from: number; to: number }>;

function* segmentSlots(compile: ExactCompile): Generator<Slot & { index: number }> {
  const artifact = compile.graph.nodes.get(compile.root.documentId)?.artifact;
  if (!artifact || artifact.source !== compile.root) return;
  for (const [index, statement] of artifact.parsed.statements.entries()) {
    if (statement.kind !== "element" || statement.enclosing !== null ||
        statement.type !== "line" || statement.construction !== "segment") continue;
    const statementId = artifact.statementIdByStatementIndex.get(index);
    if (!statementId) continue;
    for (const role of ["start", "end"] as const) {
      const span = statement.payloadPhysicalSpans?.[role];
      const piece = span?.segments[0];
      if (!piece || span.segments.length !== 1 || span.sourceRevision !== compile.root.sourceRevision ||
          piece.from < statement.documentRange.from || piece.to > statement.documentRange.to || piece.from >= piece.to) continue;
      yield { statementId, index, role, from: piece.from, to: piece.to };
    }
  }
}

const uniqueSegmentSlot = (
  compile: ExactCompile,
  accepts: (slot: Slot) => boolean
) => {
  let result: (Slot & { index: number }) | undefined;
  for (const slot of segmentSlots(compile)) {
    if (!accepts(slot)) continue;
    if (result) return undefined;
    result = slot;
  }
  return result;
};

export const startStaleCanvasOperandContinuity = (
  compiled: CompiledDslDocument,
  version: number,
  previousRawSource: string,
  edit: StaleCanvasOperandEdit
) => {
  const previous = exactStaleReferenceCompile(compiled);
  const change = edit.changes[0];
  if (!previous || !change || edit.isHistoryReplay || edit.changes.length !== 1 ||
      !Number.isSafeInteger(change.rangeOffset) || !Number.isSafeInteger(change.rangeLength) ||
      change.rangeOffset < 0 || change.rangeLength < 0 ||
      change.rangeOffset + change.rangeLength > previousRawSource.length ||
      normalizedSourceFor(previousRawSource) !== previous.root.normalizedSource) return null;
  const normalizedFrom = normalizedOffsetFromRaw(previousRawSource, change.rangeOffset);
  const normalizedTo = normalizedOffsetFromRaw(previousRawSource, change.rangeOffset + change.rangeLength);
  const slot = uniqueSegmentSlot(previous, slot => normalizedFrom >= slot.from && normalizedTo <= slot.to);
  if (!slot) return null;
  const elementId = previous.statementMap.elementIdByStatementIndex.get(slot.index);
  if (!elementId) return null;
  const input = compiled.geometryInputTargetsByElementId?.get(elementId)?.get(
    slot.role === "start" ? "startPoint" : "endPoint");
  if (!input || !("kind" in input) || input.kind !== "drawable" ||
      input.sourceText !== previous.root.normalizedSource.slice(slot.from, slot.to) ||
      input.stagePath?.length !== 1 || input.stagePath[0] !== "final") return null;
  const rawFrom = rawOffsetFromNormalized(previousRawSource, slot.from);
  const rawTo = rawOffsetFromNormalized(previousRawSource, slot.to);
  if (previousRawSource.slice(rawFrom, rawTo) !== input.sourceText) return null;
  const witness = createStaleCanvasOperandEditWitness({
    version, rawSource: previousRawSource, from: rawFrom, to: rawTo
  });
  if (!witness?.observe(edit)) return null;
  return { slot, witness, rawFrom };
};

export const exactStaleCanvasOperandContinuation = (
  state: NonNullable<ReturnType<typeof startStaleCanvasOperandContinuity>>,
  compiled: CompiledDslDocument,
  snapshot: StaleCanvasOperandEditSnapshot
): boolean => {
  const current = exactStaleReferenceCompile(compiled);
  if (!current || !snapshot.isCurrent() || snapshot.changes < 2 || snapshot.from !== state.rawFrom) return false;
  // The witness proves unchanged raw prefix/suffix and refuses line breaks in
  // the single operand. CRLF conversion therefore cannot change its length.
  const normalizedTo = state.slot.from + snapshot.to - snapshot.from;
  const slot = uniqueSegmentSlot(current, slot =>
    slot.statementId === state.slot.statementId && slot.role === state.slot.role &&
    slot.from === state.slot.from && slot.to === normalizedTo);
  if (!slot) return false;
  const elementId = current.statementMap.elementIdByStatementIndex.get(slot.index);
  if (elementId && compiled.geometryInputTargetsByElementId?.get(elementId)?.has(
      slot.role === "start" ? "startPoint" : "endPoint")) return false;
  const diagnoses = compiled.diagnostics.filter(diagnostic => {
    const span = diagnostic.physicalSpan;
    return diagnostic.code === "undefined-geometry-reference" && diagnostic.exactSpanOnly === true &&
      span?.sourceRevision === current.root.sourceRevision && span.segments.length === 1 &&
      span.segments[0]?.from === slot.from && span.segments[0]?.to === slot.to;
  });
  return diagnoses.length === 1;
};
