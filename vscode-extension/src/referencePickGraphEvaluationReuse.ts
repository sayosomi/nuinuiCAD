import { evaluationPayloadToResult, type EvaluationPayload } from "../../src/geometry/evaluationPayload";
import type { EvaluateDocumentInput } from "../../src/geometry/rustEvaluationInput";
import type { VscodeMultiDocumentCanvasRuntimeSnapshot } from "../../src/vscode/multiDocumentRuntimeTransport";

export const isReferencePickGraphRuntimeReusable = (
  runtime: VscodeMultiDocumentCanvasRuntimeSnapshot | null | undefined,
  savedDependencyCount: number
): boolean =>
  savedDependencyCount > 0 && !!runtime?.preparedRustEvaluation.rustEligible &&
  !runtime.rootOnly && !runtime.identityOnly && !runtime.evaluationOnly && !runtime.partialEvaluation && !runtime.staleForCurrent;

export const referencePickEvaluationWire = (input: EvaluateDocumentInput): string | null => {
  try {
    return JSON.stringify(input) ?? null;
  } catch {
    return null;
  }
};

type GraphEvaluationEntry = {
  publication: object;
  process: object;
  wire: string;
  payload: Promise<EvaluationPayload>;
  result: Promise<ReturnType<typeof evaluationPayloadToResult>>;
};

// One owner per Canvas session, and at most one entry for its live publication.
// The caller proves graph/source authority; object identity preserves its generation.
export class ReferencePickGraphEvaluationReuse {
  private entry?: GraphEvaluationEntry;

  private delivery?: { publication: object; accepted: boolean; result: Promise<boolean> };

  trackDelivery(publication: object, delivered: Promise<boolean> | false, isCurrent: () => boolean): void {
    if (delivered === false) {
      this.invalidateDelivery();
      return;
    }
    this.observe(publication);
    const delivery = { publication, accepted: this.wasIssued(publication), result: delivered };
    this.delivery = delivery;
    void delivered.then(accepted => {
      if (this.delivery !== delivery) return;
      try {
        delivery.accepted = accepted && isCurrent();
      } catch {
        delivery.accepted = false;
      }
      if (!delivery.accepted) this.retire();
    }, () => {
      if (this.delivery === delivery) this.invalidateDelivery();
    });
  }

  wasIssued(publication: object): boolean {
    return this.delivery?.publication === publication && this.delivery.accepted;
  }

  pendingIssue(publication: object): Promise<boolean> | undefined {
    const delivery = this.delivery;
    if (!delivery || delivery.publication !== publication || delivery.accepted) return undefined;
    return delivery.result.then(() => this.delivery === delivery && delivery.accepted, () => false);
  }

  invalidateDelivery(): void {
    this.delivery = undefined;
    this.retire();
  }

  observe(publication: object): void {
    if (this.entry?.publication !== publication) this.retire();
  }

  retire(): void {
    this.entry = undefined;
  }

  retireProcess(process: object): void {
    if (this.entry?.process === process) this.retire();
  }

  retireIfCurrent(entry: GraphEvaluationEntry): void {
    if (this.entry === entry) this.retire();
  }

  request(publication: object, process: object, wire: string, send: () => Promise<EvaluationPayload>): GraphEvaluationEntry {
    const current = this.entry;
    if (current?.publication === publication && current.process === process && current.wire === wire) return current;

    // Keep the original response for Canvas, but admit a completed cache entry
    // only if its payload can be decoded. Failure retires it even without a Pick.
    const payload = Promise.resolve().then(send);
    const result = payload.then(value => {
      try {
        if (!Array.isArray(value.errors) || !Array.isArray(value.warnings) ||
            !Array.isArray(value.evaluatedElementIds) || !Array.isArray(value.effectiveVisibleElementIds) ||
            !Array.isArray(value.effectiveEnabledElementIds) || !Number.isFinite(value.evaluationLimitIndex)) {
          throw new Error("Incomplete Rust graph evaluation payload");
        }
        return evaluationPayloadToResult(value);
      } catch (error) {
        this.retireIfCurrent(entry);
        throw error;
      }
    }, error => {
      this.retireIfCurrent(entry);
      throw error;
    });
    const entry: GraphEvaluationEntry = { publication, process, wire, payload, result };
    this.entry = entry;
    void result.catch(() => undefined);
    return entry;
  }

  decoded(entry: GraphEvaluationEntry): Promise<ReturnType<typeof evaluationPayloadToResult>> {
    return entry.result;
  }
}
