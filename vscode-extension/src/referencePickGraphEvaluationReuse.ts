import { evaluationPayloadToResult, type EvaluationPayload } from "../../src/geometry/evaluationPayload";
import type { EvaluateDocumentInput } from "../../src/geometry/rustEvaluationInput";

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
  result?: Promise<ReturnType<typeof evaluationPayloadToResult>>;
};

// One owner per Canvas session, and at most one entry for its live publication.
// The caller proves graph/source authority; object identity preserves its generation.
export class ReferencePickGraphEvaluationReuse {
  private entry?: GraphEvaluationEntry;

  observe(publication: object): void {
    if (this.entry?.publication !== publication) this.retire();
  }

  retire(): void {
    this.entry = undefined;
  }

  retireProcess(process: object): void {
    if (this.entry?.process === process) this.retire();
  }

  private retireIfCurrent(entry: GraphEvaluationEntry): void {
    if (this.entry === entry) this.retire();
  }

  request(publication: object, process: object, wire: string, send: () => Promise<EvaluationPayload>): GraphEvaluationEntry {
    const current = this.entry;
    if (current?.publication === publication && current.process === process && current.wire === wire) return current;

    // Keep Canvas' original wire response, even if its own decoder later rejects.
    // Pick decodes lazily; one bad decode cannot become a retained result.
    const entry: GraphEvaluationEntry = { publication, process, wire, payload: Promise.resolve().then(send) };
    this.entry = entry;
    void entry.payload.catch(() => this.retireIfCurrent(entry));
    return entry;
  }

  decoded(entry: GraphEvaluationEntry): Promise<ReturnType<typeof evaluationPayloadToResult>> {
    return entry.result ??= entry.payload.then(evaluationPayloadToResult).catch(error => {
      this.retireIfCurrent(entry);
      throw error;
    });
  }
}
