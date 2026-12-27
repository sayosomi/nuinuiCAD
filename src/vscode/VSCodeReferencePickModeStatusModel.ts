import { dslDocumentValueSpansAt } from "@nuinuicad/nui-language";
import type { CompiledDslDocument } from "@nuinuicad/nui-language";
import type { SourceSnapshot } from "@nuinuicad/nui-language";
import type { PickModeStatusModel } from "../components/PickModeStatus";
import { referencePickDraftRows } from "../model/referencePickSession";
import {
  referencePickReferenceKey,
  referencePickAuthoredText
} from "./referencePickProtocol";
import { referencePickDraftIsConfirmed, visibleReferencePickCandidatePreviewLabel, type ReferencePickCandidatePreview } from "./referencePickCanvasSession";
import type { VscodeReferencePickCanvasSession } from "./referencePickCanvasSession";

export type VSCodeReferencePickModeStatusContext = {
  source: SourceSnapshot;
  compiled: CompiledDslDocument;
};

const valueSpanContainsTarget = (
  span: { from: number; to: number },
  target: { from: number; to: number }
): boolean => target.from >= span.from && (
  target.from === target.to
    ? target.from <= span.to
    : target.to <= span.to
);

/**
 * Projects the exact-current parser/compiler statement into the shared Pick
 * Mode target label. This is presentation-only; the target anchor and edit
 * range remain owned by the Source Reference Pick lifecycle.
 */
export const referencePickTargetLabelFor = ({
  session,
  context
}: {
  session: VscodeReferencePickCanvasSession;
  context: VSCodeReferencePickModeStatusContext;
}): string => {
  if (!session.target) return "参照を選択 — Reference Pick";
  const statement = context.compiled.statements[session.target.sourceAnchor.statementIndex];
  if (!statement) return "参照を選択 — Reference Pick";
  if (statement.kind === "transformation") return `参照を選択 — ${statement.construction} / target`;

  const valueSpans = dslDocumentValueSpansAt(
    context.source,
    session.target.range.from
  );
  const parameterKey = valueSpans.ok
    ? valueSpans.value.find((span) => valueSpanContainsTarget(span, session.target!.range))?.key ?? null
    : null;
  const ownerLabel = statement.name.trim();
  const target = ownerLabel && parameterKey
    ? `${ownerLabel} / ${parameterKey}`
    : parameterKey ?? (ownerLabel || "Reference Pick");
  return `参照を選択 — ${target}`;
};

const instructionFor = (session: VscodeReferencePickCanvasSession): string => {
  if (!session.target) return "参照先がありません。";
  if (!session.candidates.some(c => c.options.length)) return "候補がありません。Sourceで独立した図形を完成・評価し、Canvasを更新してPickを再実行してください。";
  if (session.target.syntax === "transformationTarget" && session.target.role === "endpoint") {
    return session.target.selectionCount?.max === 2
      ? "始点・終点から2つの端点を順序付きで選択"
      : "対象の始点または終点を選択";
  }
  if (session.target.role === "numericPropertyBase") {
    return "点・線・曲線を選び、使用する値を明示的に選択";
  }
  if (session.draft.multiplicity === "multiple") {
    const count = session.draft.draftReferences.length;
    return `${session.target.expectedGeometryInterface === "point" ? "点" : "線"}を仮選択中（${count}件）。Canvas上で追加できます。`;
  }
  if (session.target.copySource) return "Canvasで点または線を選択";
  return session.target.expectedGeometryInterface === "point"
    ? "Canvasで点を選択"
    : "Canvasで線を選択";
};

export const referencePickModeStatusModelFor = ({
  session,
  context,
  candidatePreview,
  onFinish,
  onMoveDraftEntry,
  onRemoveDraftEntry,
  onCancel
}: {
  session: VscodeReferencePickCanvasSession;
  context: VSCodeReferencePickModeStatusContext;
  candidatePreview?: ReferencePickCandidatePreview | null;
  onFinish: () => void;
  onMoveDraftEntry: (key: string, toIndex: number) => void;
  onRemoveDraftEntry: (key: string) => void;
  onCancel?: () => void;
}): PickModeStatusModel => {
  const numericDraft = session.draft.numericProperty?.draft;
  const draftReferences = session.draft.draftReferences;
  const references = draftReferences.map((reference) => referencePickAuthoredText(reference, undefined, session.stagedAuthoredMembers));
  const orderedDraft = session.draft.multiplicity === "multiple" && session.target?.role !== "numericPropertyBase"
    ? {
        entries: referencePickDraftRows(session.draft).map(row=>({
          key: row.rowKey,
          label: row.authoredText??referencePickAuthoredText(row.reference,undefined,session.stagedAuthoredMembers)
        })),
        count: draftReferences.length,
        onMove: onMoveDraftEntry,
        onRemove: onRemoveDraftEntry
      }
    : undefined;
  const confirmed = referencePickDraftIsConfirmed(session);
  const selectedReference = numericDraft?.reference ?? draftReferences[0];
  const option = selectedReference && session.candidates.flatMap(c => c.options).find(o =>
    referencePickReferenceKey(o.reference) === referencePickReferenceKey(selectedReference) &&
    (numericDraft ? o.kind === "numericProperty" && o.properties.includes(numericDraft.property) : o.kind !== "numericProperty"));
  return {
    compactReferencePick: true,
    finishLabel: "確定",
    finishDisabled: !session.target || !confirmed,
    actions: onCancel ? [{ label: "キャンセル", onClick: onCancel }] : undefined,
    targetLabel: referencePickTargetLabelFor({ session, context }),
    instruction: option?.authority?.status && option.authority.status !== "confirmed"
      ? `${instructionFor(session)} ${option.authority.status === "incompatible" ? "不適合" : "未検証"}: ${option.authority.reason}` : instructionFor(session),
    currentCandidate: visibleReferencePickCandidatePreviewLabel(session, candidatePreview),
    currentSelection: numericDraft || orderedDraft
      ? null
      : references.length > 0 ? references.join(", ") : null,
    currentValue: numericDraft
      ? referencePickAuthoredText(numericDraft.reference, numericDraft.property, session.stagedAuthoredMembers)
      : null,
    orderedDraft,
    onFinish
  };
};
