import { PickModeStatusView } from "../components/PickModeStatus";
import type { ReferencePickCandidatePreview, VscodeReferencePickCanvasSession } from "./referencePickCanvasSession";
import {
  referencePickModeStatusModelFor,
  type VSCodeReferencePickModeStatusContext
} from "./VSCodeReferencePickModeStatusModel";

export const VSCodeReferencePickModeStatus = ({
  session,
  context,
  candidatePreview,
  documentVersion,
  onFinish,
  onMoveDraftEntry,
  onRemoveDraftEntry,
  onCancel
}: {
  session: VscodeReferencePickCanvasSession;
  context: VSCodeReferencePickModeStatusContext | null;
  candidatePreview?: ReferencePickCandidatePreview | null;
  documentVersion?: number | null;
  onFinish: () => void;
  onCancel?: () => void;
  onMoveDraftEntry?: (key: string, toIndex: number) => void;
  onRemoveDraftEntry?: (key: string) => void;
}) => {
  if (!context || !session.target || session.draft.status !== "active") return null;
  const moveDraftEntry = onMoveDraftEntry ?? (() => undefined);
  const removeDraftEntry = onRemoveDraftEntry ?? (() => undefined);
  return (
    <div data-reference-pick-ui="true" style={{ display: "contents" }}>
      <PickModeStatusView model={referencePickModeStatusModelFor({
        session,
        context,
        candidatePreview: documentVersion === undefined || documentVersion === session.request.documentVersion ? candidatePreview : null,
        onFinish,
        onCancel,
        onMoveDraftEntry: moveDraftEntry,
        onRemoveDraftEntry: removeDraftEntry
      })} />
    </div>
  );
};
