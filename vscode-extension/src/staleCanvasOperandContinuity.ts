import type { CompiledDslDocument } from "@nuinuicad/nui-language";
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
  edit: StaleCanvasOperandEdit
) => {
  const previous = exactStaleReferenceCompile(compiled);
  const change = edit.changes[0];
  if (!previous || !change || edit.isHistoryReplay || edit.changes.length !== 1 ||
      !Number.isSafeInteger(change.rangeOffset) || !Number.isSafeInteger(change.rangeLength) ||
      change.rangeLength < 0 ||
      /\r/.test(previous.root.normalizedSource)) return null;
  const slot = uniqueSegmentSlot(previous, slot =>
    change.rangeOffset >= slot.from && change.rangeOffset + change.rangeLength <= slot.to);
  if (!slot) return null;
  const elementId = previous.statementMap.elementIdByStatementIndex.get(slot.index);
  if (!elementId) return null;
  const input = compiled.geometryInputTargetsByElementId?.get(elementId)?.get(
    slot.role === "start" ? "startPoint" : "endPoint");
  if (!input || !("kind" in input) || input.kind !== "drawable" ||
      input.sourceText !== previous.root.normalizedSource.slice(slot.from, slot.to) ||
      input.stagePath?.length !== 1 || input.stagePath[0] !== "final") return null;
  const witness = createStaleCanvasOperandEditWitness({
    version, rawSource: previous.root.normalizedSource, from: slot.from, to: slot.to
  });
  if (!witness?.observe(edit)) return null;
  return { slot, witness };
};

export const exactStaleCanvasOperandContinuation = (
  state: NonNullable<ReturnType<typeof startStaleCanvasOperandContinuity>>,
  compiled: CompiledDslDocument,
  snapshot: StaleCanvasOperandEditSnapshot
): boolean => {
  const current = exactStaleReferenceCompile(compiled);
  if (!current || !snapshot.isCurrent() || snapshot.changes < 2) return false;
  const slot = uniqueSegmentSlot(current, slot =>
    slot.statementId === state.slot.statementId && slot.role === state.slot.role &&
    slot.from === snapshot.from && slot.to === snapshot.to);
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
