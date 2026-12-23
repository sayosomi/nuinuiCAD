import { dispatchCommand } from "../commands/commands";
import {
  movePickModeDraftEntryInSession,
  removePickModeDraftEntryFromSession
} from "../commands/pickCommands";
import { findParameterDefinition } from "@nuinuicad/nui-language";
import { effectiveElements, useCadDocumentStore } from "../state/cadDocumentStore";
import { useCadUiStore } from "../state/cadUiStore";
import {
  matchingPickModeSessionForTargets,
  type PickModeDraftEntry
} from "../model/pickModeSession";
import { sourceReferenceText } from "../model/moduleSemanticCandidateBoundary";
import { canvasIdentityOwnerPathsFor } from "../model/referencePickPresentationPath";
import { useMemo } from "react";
import { pointAnchorName, canvasProgressElementName } from "./commandLineProgress";
import { CanvasModeStatus } from "./CanvasModeStatus";

export type PickModeStatusOrderedDraftEntry = {
  key: string;
  label: string;
};

export type PickModeStatusModel = {
  targetLabel: string;
  instruction: string;
  currentCandidate?: string | null;
  currentSelection?: string | null;
  currentValue?: string | null;
  orderedDraft?: {
    entries: readonly PickModeStatusOrderedDraftEntry[];
    count: number;
    onMove: (key: string, toIndex: number) => void;
    onRemove: (key: string) => void;
  };
  onFinish: () => void;
  finishLabel?: string;
  finishDisabled?: boolean;
  compactReferencePick?: boolean;
  secondaryActions?: import("./CanvasModeStatus").CanvasModeStatusModel["actions"];
  actions?: import("./CanvasModeStatus").CanvasModeStatusModel["actions"];
};

export const PickModeStatusView = ({ model }: { model: PickModeStatusModel }) => (
  <CanvasModeStatus model={{
    title: "PICK MODE",
    targetLabel: model.targetLabel,
    instruction: model.instruction,
    currentCandidate: model.currentCandidate,
    currentSelection: model.currentSelection,
    currentValue: model.currentValue,
    orderedDraft: model.orderedDraft,
    finishLabel: model.finishLabel ?? "選択を完了",
    finishDisabled: model.finishDisabled,
    compactReferencePick: model.compactReferencePick,
    secondaryActions: model.secondaryActions,
    actions: model.actions,
    finishHint: model.compactReferencePick ? "Enter で確定" : "Enter で選択を完了",
    onFinish: model.onFinish
  }} />
);

export const PickModeStatus = () => {
  const elements = useCadDocumentStore(effectiveElements);
  const compiled=useCadDocumentStore(state=>state.currentCompiled);
  const owners=useMemo(()=>canvasIdentityOwnerPathsFor(compiled),[compiled]);
  const pointTarget = useCadUiStore((state) => state.activePointPickTarget);
  const numericTarget = useCadUiStore((state) => state.activeNumericReferencePickTarget);
  const lineTarget = useCadUiStore((state) => state.activeLinePickTarget);
  const pickModeSession = useCadUiStore((state) => matchingPickModeSessionForTargets(state.activePickModeSession, {
    point: state.activePointPickTarget,
    numericReference: state.activeNumericReferencePickTarget,
    line: state.activeLinePickTarget
  }));
  const target = pickModeSession?.kind === "point"
    ? pointTarget
    : pickModeSession?.kind === "numeric-reference"
      ? numericTarget
      : pickModeSession?.kind === "line"
        ? lineTarget
        : null;
  if (!pickModeSession) return null;

  const targetElementId = target?.elementId ?? pickModeSession.targetElementId;
  const targetParameterKey = target?.parameterKey ?? pickModeSession.targetParameterKey;
  const element = targetElementId ? elements.find((candidate) => candidate.id === targetElementId) : null;
  const definition = element
    ? findParameterDefinition(element, targetParameterKey)
    : null;
  const isLineList = pickModeSession.kind === "line" && pickModeSession.selectionCardinality === "ordered-multiple";
  const isPointList = pickModeSession.kind === "point" && pickModeSession.selectionCardinality === "ordered-multiple";
  const draft = pickModeSession?.draft ?? [];
  const selectedLineNames = draft
    .filter((entry): entry is Extract<typeof draft[number], { kind: "line" }> => entry.kind === "line")
    .map((entry) => sourceReferenceText(entry.sourceReference ?? null) ?? canvasProgressElementName(entry.lineId,elements,owners));
  const selectedPointNames = draft
    .filter((entry): entry is Extract<typeof draft[number], { kind: "point" }> => entry.kind === "point")
    .map((entry) => sourceReferenceText(entry.sourceReference ?? null) ?? pointAnchorName(entry.anchor, elements, owners));
  const singlePointEntry = !isPointList
    ? draft.find((entry): entry is Extract<PickModeDraftEntry, { kind: "point" }> => entry.kind === "point")
    : undefined;
  const singleLineEntry = !isLineList
    ? draft.find((entry): entry is Extract<PickModeDraftEntry, { kind: "line" }> => entry.kind === "line")
    : undefined;
  const numericReferenceEntry = pickModeSession.kind === "numeric-reference"
    ? draft.find((entry): entry is Extract<PickModeDraftEntry, { kind: "numeric-reference" }> => entry.kind === "numeric-reference")
    : undefined;
  const pointDraftLabel = singlePointEntry
    ? sourceReferenceText(singlePointEntry.sourceReference ?? null) ?? pointAnchorName(singlePointEntry.anchor, elements, owners)
    : null;
  const lineDraftLabel = singleLineEntry
    ? sourceReferenceText(singleLineEntry.sourceReference ?? null) ??
      canvasProgressElementName(singleLineEntry.lineId,elements,owners)
    : null;
  const selectedCount = selectedLineNames.length;
  const selectedPointCount = selectedPointNames.length;
  const instruction = pickModeSession.kind === "point"
    ? isPointList
      ? `点を順番に仮選択中（${selectedPointCount}件）。Canvas上で追加できます。`
      : "Canvasから点を選択"
    : pickModeSession.kind === "numeric-reference"
      ? "線・曲線を選び、使用する値を明示的に選択"
      : isLineList
        ? `線を仮選択中（${selectedCount}件）。Canvas上で追加・解除できます。`
        : "Canvasから線を選択";
  const finish = () => dispatchCommand("finishPickMode");
  const moveDraftEntry = (key: string, toIndex: number) => {
    movePickModeDraftEntryInSession(key, toIndex);
  };
  const removeDraftEntry = (key: string) => {
    removePickModeDraftEntryFromSession(key);
  };
  return (
    <PickModeStatusView
      model={{
        targetLabel: pickModeSession.targetDisplayLabel ??
          `${element?.name ?? targetElementId ?? "Preview"} / ${definition?.label ?? targetParameterKey}`,
        instruction,
        currentSelection: pointDraftLabel ?? lineDraftLabel,
        currentValue: numericReferenceEntry?.expression,
        orderedDraft: isLineList ? {
          entries: draft
            .filter((entry): entry is Extract<typeof draft[number], { kind: "line" }> => entry.kind === "line")
            .map((entry) => ({
              key: entry.key,
              label: sourceReferenceText(entry.sourceReference ?? null) ?? canvasProgressElementName(entry.lineId,elements,owners)
            })),
          count: selectedCount,
          onMove: moveDraftEntry,
          onRemove: removeDraftEntry
        } : isPointList ? {
          entries: draft
            .filter((entry): entry is Extract<typeof draft[number], { kind: "point" }> => entry.kind === "point")
            .map((entry) => ({ key: entry.key, label: sourceReferenceText(entry.sourceReference ?? null) ?? pointAnchorName(entry.anchor, elements, owners) })),
          count: selectedPointCount,
          onMove: moveDraftEntry,
          onRemove: removeDraftEntry
        } : undefined,
        onFinish: finish
      }}
    />
  );
};
