import {
  elementTypeCategories,
  sourceOwnerByRuntimeElementId,
  type CompiledDslDocument
} from "@nuinuicad/nui-language";
import {
  createGeometryHoverPresenter
} from "../geometry/geometryHoverPresentation";
import type { EvaluationEngineState } from "../geometry/useEvaluationEngine";
import type { CadElement, EvaluationResult } from "../types/geometry";
import type { VscodeMultiDocumentCanvasRuntimeSnapshot } from "./multiDocumentRuntimeTransport";
import type {
  CanvasHoverEvaluationAuthority,
  CanvasHoverSourceAuthority,
  CanvasHoverStatus,
  CanvasHoverTarget,
  VscodeCanvasHoverPublication,
  VscodeCanvasHoverReceipt
} from "./canvasHoverProtocol";

const eligible = (element: CadElement) => element.name.trim() !== "" &&
  (elementTypeCategories[element.type] === "point" || elementTypeCategories[element.type] === "line");

const uniqueOwners = (entries: Iterable<readonly [string, string]>) => {
  const owners = new Map<string, string>();
  const seen = new Map<string, string | null>();
  for (const [id, key] of entries) {
    if (seen.has(key)) {
      const prior = seen.get(key);
      if (prior !== null && prior !== undefined) owners.delete(prior);
      seen.set(key, null);
    } else {
      seen.set(key, id);
      owners.set(id, key);
    }
  }
  return owners;
};

/** Local IDs are private to each compiler. Cross only the exact authored
 * statement location, geometry type and materialized path in this Source. */
export const localCanvasHoverOwners = (compiled: CompiledDslDocument): ReadonlyMap<string, string> => {
  if (!compiled.statementMap || !compiled.document) return new Map();
  const { statementMap, moduleMaterialization, statements } = compiled;
  const owners = sourceOwnerByRuntimeElementId({ statementMap, moduleMaterialization, statements });
  return uniqueOwners(compiled.document.elements.flatMap(element => {
    const owner = owners.get(element.id);
    const statement = owner && statements[owner.sourceStatementIndex];
    if (!eligible(element) || !owner || !statement ||
        (owner.sourceDocumentId && owner.sourceDocumentId !== compiled.moduleRuntimeContext?.rootDocumentId)) return [];
    const path: (readonly [number, number, number, string])[] = [];
    if (owner.kind !== "ordinary") {
      const identity = moduleMaterialization?.runtimeIdentityByElementId.get(element.id);
      if (!identity || identity.kind !== owner.kind || identity.path.length === 0) return [];
      for (const id of identity.path) {
        const index = statementMap.statementIndexByStatementId?.get(id);
        const item = index === undefined ? undefined : statements[index];
        if (index === undefined || !item || statementMap.statementIdByStatementIndex?.get(index) !== id) return [];
        path.push([index, item.documentRange.from, item.documentRange.to, item.kind]);
      }
    }
    return [[element.id, JSON.stringify([owner.kind, owner.sourceStatementIndex,
      statement.documentRange.from, statement.documentRange.to, element.type, path])] as const];
  }));
};

/** Graph IDs originate in the same Host-produced canonical Rust input. Bind
 * them to its already-qualified Source owners, never to a local compiler ID. */
export const graphCanvasHoverOwners = (snapshot: VscodeMultiDocumentCanvasRuntimeSnapshot): ReadonlyMap<string, string> => {
  const eligibleElements = new Map(snapshot.preparedRustEvaluation.input.elements
    .filter(eligible).map(element => [element.id, element.type] as const));
  return uniqueOwners((snapshot.modulePresentation.sourceOwnership?.owners ?? []).flatMap(owner => {
    const type = eligibleElements.get(owner.runtimeElementId);
    if (!type) return [];
    return [[owner.runtimeElementId, JSON.stringify([
      owner.runtimeElementId, owner.kind, owner.sourceDocumentId ?? snapshot.rootDocumentId,
      owner.sourceStatementIndex, owner.statement.range.startLine, owner.statement.range.endLine, type
    ])] as const];
  }));
};

export const canvasHoverCompletionIsCurrent = (state: EvaluationEngineState, revision: number): boolean =>
  !state.isStale && state.evaluationRevision === revision &&
  (state.status === "ready" || state.source === "reference" || state.source === "fallback" && state.status === "failed");

export const canvasHoverTargets = (
  elements: readonly CadElement[],
  evaluation: EvaluationResult,
  owners: ReadonlyMap<string, string>,
  restrictToEvaluatedGeometry: boolean
): CanvasHoverTarget[] => {
  const present = createGeometryHoverPresenter(evaluation);
  return elements.flatMap(element => {
    const ownerKey = owners.get(element.id);
    if (!ownerKey || restrictToEvaluatedGeometry && !evaluation.computedGeometry.has(element.id)) return [];
    const { statuses, availability } = present(element);
    return [{
      ownerKey,
      statuses: statuses as CanvasHoverStatus[],
      availability: availability.kind === "geometry" ? {
        ...availability,
        rows: availability.rows.map(row => row.kind === "value" ? row : {
          ...row,
          references: row.references.map(({ elementId, label }) => {
            const referenceOwner = owners.get(elementId);
            return { label, ...(referenceOwner ? { ownerKey: referenceOwner } : {}) };
          })
        })
      } : availability
    }];
  });
};

type Completion = {
  result: EvaluationResult;
  artifact: object;
  evaluation: CanvasHoverEvaluationAuthority;
  targets(): CanvasHoverTarget[];
};

/** One publication per distinct accepted result and exact authority. Paint,
 * selection and pointer updates do not call the row producer. */
export const createCanvasHoverPublisher = (post: (message: VscodeCanvasHoverPublication) => void) => {
  let stored: {
    source: CanvasHoverSourceAuthority;
    result: WeakRef<EvaluationResult>;
    artifact: WeakRef<object>;
    evaluation: string;
    builtAt: number;
    unconfirmedTargets?: CanvasHoverTarget[];
  } | undefined;
  let readable = false;
  let sequence = 0;
  const publish = (source: CanvasHoverSourceAuthority | undefined, completion: Completion | undefined): void => {
    if (!source || !completion) {
      if (stored && readable) {
        post({ ...stored.source, type: "canvasHoverPublication", sequence: ++sequence, status: "revoked" });
        readable = false;
      }
      return;
    }
    const evaluation = JSON.stringify(completion.evaluation);
    if (stored && stored.source.documentVersion === source.documentVersion &&
        stored.source.incarnationId === source.incarnationId && stored.result.deref() === completion.result &&
        stored.artifact.deref() === completion.artifact && stored.evaluation === evaluation) {
      const newAuthority = stored.source.sourceGeneration !== source.sourceGeneration;
      if (readable && !newAuthority) return;
      stored.source = source;
      readable = true;
      // If the first send crossed a hide/challenge boundary it may not have
      // been admitted. Recover once in the new authority without rebuilding
      // the rows. A receipt makes subsequent requalification proof-only.
      if (newAuthority && stored.unconfirmedTargets) {
        stored.builtAt = ++sequence;
        post({ ...source, type: "canvasHoverPublication", sequence, status: "current",
          evaluation: completion.evaluation, targets: stored.unconfirmedTargets });
      } else {
        post({ ...source, type: "canvasHoverPublication", sequence: ++sequence,
          status: "requalified", builtAt: stored.builtAt });
      }
      return;
    }
    const targets = completion.targets();
    stored = { source, result: new WeakRef(completion.result), artifact: new WeakRef(completion.artifact),
      evaluation, builtAt: ++sequence, unconfirmedTargets: targets };
    readable = true;
    post({ ...source, type: "canvasHoverPublication", sequence, status: "current",
      evaluation: completion.evaluation, targets });
  };
  const acknowledge = (message: VscodeCanvasHoverReceipt): void => {
    if (stored && stored.source.sourceGeneration === message.sourceGeneration &&
        stored.source.documentVersion === message.documentVersion &&
        stored.source.incarnationId === message.incarnationId && stored.builtAt === message.builtAt) {
      stored.unconfirmedTargets = undefined;
    }
  };
  return { publish, acknowledge };
};
