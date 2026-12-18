import {
  sourceOwnerForRuntimeElementId,
  typedDependencyEndpointId,
  type CompiledDslDocument,
  type TypedDependencyEndpoint
} from "@nuinuicad/nui-language";
import type { DocumentId } from "@nuinuicad/nui-language/workspace";
import { recursiveTypedDependencies } from "./typedDependencyQueries";
import type { PreparedRustEvaluation } from "../geometry/rustEvaluationRunner";
import type { CadElement, EvaluationResult, ElementId, PointAnchor } from "../types/geometry";
import { canvasReferenceCopyLeavesForCandidate, type CanvasReferenceCopyLeaf } from "../vscode/canvasReferenceCopy";
import { referencePickCandidateForSelectedElement, referencePickIdentityForSelectedElement } from "./referencePickCandidates";

/** A settled graph boundary, not a claim that current geometry evaluated. */
export const exactStaleReferenceCompile = (compiled: CompiledDslDocument) => {
  const context = compiled.moduleRuntimeContext;
  const graph = context?.graph;
  const root = graph?.rootSource;
  if (
    !compiled.document || !compiled.statementMap || !compiled.typedDependencyGraph ||
    !context?.valid || !graph?.valid || root?.kind !== "root-current" ||
    context.rootDocumentId !== graph.rootDocumentId ||
    root.documentId !== context.rootDocumentId ||
    compiled.moduleMaterialization?.rootDocumentId !== root.documentId ||
    compiled.spans.sourceMap.source !== root.normalizedSource ||
    compiled.spans.sourceMap.sourceRevision !== root.sourceRevision ||
    compiled.statementMap.sourceRevision !== root.sourceRevision ||
    compiled.diagnostics.some(diagnostic => diagnostic.severity === "error") ||
    compiled.bindingIssueDiagnostics?.some(diagnostic => diagnostic.severity === "error")
  ) return null;
  return { compiled, context, graph, root, statementMap: compiled.statementMap, dependencies: compiled.typedDependencyGraph };
};

type ExactCompile = NonNullable<ReturnType<typeof exactStaleReferenceCompile>>;

const authoredStatement = (snapshot: ExactCompile, documentId: DocumentId, index: number, identity: string) => {
  const artifact = snapshot.graph.nodes.get(documentId)?.artifact;
  const statement = artifact?.parsed.statements[index];
  if (!artifact || !statement || artifact.statementIdByStatementIndex.get(index) !== identity) return null;
  const { from, to } = statement.documentRange;
  if (from < 0 || to <= from || to > artifact.source.normalizedSource.length) return null;
  return {
    documentId,
    identity,
    fingerprint: artifact.source.kind === "dependency-saved" ? artifact.source.savedSourceFingerprint : null,
    authored: artifact.source.normalizedSource.slice(from, to)
  };
};

const requiredInputs = (snapshot: ExactCompile, element: CadElement) => {
  const compiled = snapshot.compiled;
  const targets = compiled.geometryInputTargetsByElementId?.get(element.id);
  const materialized = compiled.moduleGeometryRuntime?.geometryInputTargetsByRuntimeElementId.get(element.id);
  const anchorEvidence = (key: string, anchor: PointAnchor | undefined) => {
    if (!anchor) return null;
    const target = targets?.get(key) ?? materialized?.get(key);
    if (anchor.mode === "coordinate") {
      if (typeof anchor.x !== "number" || typeof anchor.y !== "number" ||
          (target && (!("kind" in target) || target.kind !== "coordinate" ||
            target.anchor.x !== anchor.x || target.anchor.y !== anchor.y))) return null;
      return anchor;
    }
    if (anchor.mode !== "reference" && anchor.mode !== "derived") return null;
    const id = anchor.mode === "reference" ? anchor.pointId : anchor.elementId;
    const pointKey = anchor.mode === "derived" ? anchor.pointKey : undefined;
    if (!compiled.document?.elements.some(candidate => candidate.id === id)) return null;
    if (target) {
      if (!("kind" in target) || target.kind !== "drawable" ||
          target.elementId !== id || target.pointKey !== pointKey ||
          JSON.stringify(target.stagePath ?? ["final"]) !== JSON.stringify(anchor.stagePath ?? ["final"])) return null;
      return { anchor, interface: target.geometryType };
    }
    // Module parameter substitution has already materialized the exact
    // authored offset anchor. It does not populate the ordinary input map.
    // Require its compiler-owned edge and concrete target, never infer from
    // a token, a similarly named element, or a missing edge.
    const origin = compiled.moduleMaterialization?.originByRuntimeElementId.get(element.id);
    if (element.type !== "offsetPoint" || origin?.kind !== "moduleBody" ||
        !(snapshot.dependencies.directByEndpointId.get("element:" + element.id) ?? []).some(edge =>
          edge.kind === "geometry" && !edge.reason && !edge.activation &&
          ((edge.to.kind === "geometry-stage" && edge.to.ownerId === id &&
              JSON.stringify(edge.to.stagePath) === JSON.stringify(anchor.stagePath ?? ["final"])) ||
            (edge.to.kind === "element" && edge.to.id === id)))) return null;
    return { anchor, interface: "materialized-offset" };
  };
  switch (element.type) {
    case "line": {
      const start = anchorEvidence("startPoint", element.startPoint);
      const end = anchorEvidence("endPoint", element.endPoint);
      return start && end ? [start, end] : null;
    }
    case "offsetPoint": {
      const origin = anchorEvidence("fromPoint", element.fromPoint ??
        (element.fromPointId ? { mode: "reference", pointId: element.fromPointId } : undefined));
      return origin && typeof element.dx === "number" && typeof element.dy === "number" ? [origin, element.dx, element.dy] : null;
    }
    case "freePoint":
      return typeof element.x === "number" && typeof element.y === "number" ? [element.x, element.y] : null;
    case "group":
    case "moduleInstance":
      // Scope owners are never drawable input proxies. The selected
      // materialized occurrence must carry its own resolved inputs above.
      return [];
    default:
      return null;
  }
};

const runtimeAuthorship = (snapshot: ExactCompile, id: string) => {
  const owner = sourceOwnerForRuntimeElementId({ ...snapshot.compiled, statementMap: snapshot.statementMap }, id);
  if (!owner) return null;
  const authored = authoredStatement(snapshot, owner.sourceDocumentId ?? snapshot.root.documentId,
    owner.sourceStatementIndex, owner.sourceStatementId);
  if (!authored) return null;
  const element = snapshot.compiled.document?.elements.find(candidate => candidate.id === id);
  const inputs = element && requiredInputs(snapshot, element);
  if (!inputs) return null;
  if (authored.documentId === snapshot.root.documentId) {
    const statement = snapshot.compiled.statements[owner.sourceStatementIndex];
    if (!statement) return null;
    const { from, to } = statement.documentRange;
    if (snapshot.compiled.diagnostics.some(diagnostic => {
      if (diagnostic.code !== "undefined-geometry-reference") return false;
      if (diagnostic.elementId === id || diagnostic.statementIndex === owner.sourceStatementIndex) return true;
      const span = diagnostic.physicalSpan;
      // An unlocated unresolved-input warning cannot prove disjointness.
      return !span || span.sourceRevision !== snapshot.root.sourceRevision ||
        span.segments.some(segment => segment.from < to && segment.to > from);
    })) return null;
  }
  const origin = owner.origin;
  if (origin?.kind === "moduleBody" && !origin.moduleDefinitionIdentity) return null;
  return {
    ...authored,
    inputs,
    ownerKind: owner.kind,
    instancePath: origin?.instancePath ?? [],
    definition: origin?.moduleDefinitionIdentity ?? null
  };
};

const endpointAuthorship = (snapshot: ExactCompile, endpoint: TypedDependencyEndpoint) => {
  if (endpoint.kind === "element") return runtimeAuthorship(snapshot, endpoint.id);
  if (endpoint.kind === "geometry-stage" && endpoint.occurrenceIndex === undefined) {
    const owner = runtimeAuthorship(snapshot, endpoint.ownerId);
    return owner ? { ...owner, stagePath: endpoint.stagePath } : null;
  }
  // Other endpoint classes remain refused until their exact authored owner
  // can be established, rather than treating a runtime index as a root span.
  return null;
};

/** Compare the canonical typed closure of a selected drawable. Unknown or
 * conditional runtime provenance is a refusal, not equivalence by omission. */
const dependencyEvidence = (snapshot: ExactCompile, elementId: string) => {
  const owner = runtimeAuthorship(snapshot, elementId);
  const document = snapshot.compiled.document;
  const element = document?.elements.find(candidate => candidate.id === elementId);
  if (!owner || !element) return null;
  const root: TypedDependencyEndpoint = { kind: "element", id: elementId, name: element.name, statementIndex: 0 };
  const edges = recursiveTypedDependencies(snapshot.dependencies, root);
  const nodes = new Map<string, ReturnType<typeof endpointAuthorship>>([[typedDependencyEndpointId(root), owner]]);
  const facts: string[] = [];
  for (const edge of edges) {
    if (edge.reason || edge.requiredness === "conditional" || edge.activation) return null;
    const from = typedDependencyEndpointId(edge.from);
    const to = typedDependencyEndpointId(edge.to);
    for (const [key, endpoint] of [[from, edge.from], [to, edge.to]] as const) {
      if (!nodes.has(key)) nodes.set(key, endpointAuthorship(snapshot, endpoint));
      if (!nodes.get(key)) return null;
    }
    facts.push(JSON.stringify([from, to, edge.kind]));
  }
  // The caller and namespace scopes may be semantically significant without
  // being geometric prerequisites. Retain their actual authored statements.
  const parents: unknown[] = [];
  const seen = new Set([elementId]);
  let cursor = element.parentGroupId;
  while (cursor) {
    if (seen.has(cursor)) return null;
    seen.add(cursor);
    const parent = document?.elements.find(candidate => candidate.id === cursor);
    const parentOwner = runtimeAuthorship(snapshot, cursor);
    if (!parent || !parentOwner || parent.visible === false || parent.enabled === false) return null;
    parents.push(parentOwner);
    cursor = parent.parentGroupId;
  }
  return JSON.stringify({ nodes: [...nodes].sort(([a], [b]) => a.localeCompare(b)), edges: facts.sort(), parents });
};

export const hasUnchangedStaleReferenceDependencies = (
  oldCompile: ExactCompile, currentCompile: ExactCompile, elementId: string
): boolean => {
  const old = dependencyEvidence(oldCompile, elementId);
  return old !== null && old === dependencyEvidence(currentCompile, elementId);
};

/** Issued against observed Source transitions by the Host owner.
 * The callback is passive and retires on any further transition or observation.
 * Binding the Rust response itself to its request is a separate transport gate.
 */
export type StaleReferenceContinuity = {
  readonly oldCompiled: CompiledDslDocument;
  readonly currentCompiled: CompiledDslDocument;
  readonly oldPrepared: PreparedRustEvaluation;
  readonly sourceTransition?: Readonly<{
    kind: "witnessed-root-segment-operand";
    previousSourceRevision: number;
    currentSourceRevision: number;
    witness: Readonly<{ changes: number; isCurrent: () => boolean }>;
  }>;
  readonly isCurrent: () => boolean;
};

type Refusal = "stale-proof" | "invalid-compile" | "old-evaluation" | "contradicted-reference";
export type StaleCanvasReferenceProof =
  | { status: "unverified"; leaves: readonly CanvasReferenceCopyLeaf[] }
  | { status: "refused"; reason: Refusal };

const safeSelectedIdentity = (compiled: CompiledDslDocument, elementId: ElementId, authoredRoles?: true) => {
  try {
    return referencePickIdentityForSelectedElement(compiled, elementId, authoredRoles);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    // Permissive editing snapshots can contain names the canonical reference
    // formatter rightly refuses. They cannot witness this read-only proof.
    return null;
  }
};

/** Only vouches for old, unchanged reference text. Never authorizes edits or
 * asserts that the current graph has evaluated the selection. */
export const proveStaleCanvasReference = ({
  continuity, accepted, elementId, oldCanvasEligibleElementIds
}: {
  continuity: StaleReferenceContinuity;
  accepted: { prepared: PreparedRustEvaluation; evaluation: EvaluationResult };
  elementId: ElementId;
  oldCanvasEligibleElementIds: ReadonlySet<ElementId>;
}): StaleCanvasReferenceProof => {
  const refuse = (reason: Refusal): StaleCanvasReferenceProof => ({ status: "refused", reason });
  if (!continuity.isCurrent()) return refuse("stale-proof");
  const old = exactStaleReferenceCompile(continuity.oldCompiled);
  const current = exactStaleReferenceCompile(continuity.currentCompiled);
  if (!old || !current || old.root.documentId !== current.root.documentId) return refuse("invalid-compile");
  const transition = continuity.sourceTransition;
  if (transition ? (transition.kind !== "witnessed-root-segment-operand" ||
      transition.previousSourceRevision !== old.root.sourceRevision ||
      transition.currentSourceRevision !== current.root.sourceRevision ||
      current.root.sourceRevision <= old.root.sourceRevision ||
      transition.witness.changes < 2 || !transition.witness.isCurrent())
    : old.root.sourceRevision + 1 !== current.root.sourceRevision) return refuse("invalid-compile");
  const oldDocument = old.compiled.document;
  const currentDocument = current.compiled.document;
  if (!oldDocument || !currentDocument) return refuse("contradicted-reference");
  if (accepted.prepared !== continuity.oldPrepared || !accepted.prepared.rustEligible ||
      accepted.evaluation.errors.length !== 0 || (accepted.evaluation.geometryValueErrors?.length ?? 0) !== 0 ||
      accepted.evaluation.forGroupGeneratedRows?.some(row => row.generatedElementId === elementId)) {
    return refuse("old-evaluation");
  }
  const element = currentDocument.elements.find(candidate => candidate.id === elementId);
  if (!element || element.visible === false || element.enabled === false) return refuse("contradicted-reference");
  const authoredRoles = old.compiled.stagedRootScalarReferenceRoles;
  const nextAuthoredRoles = current.compiled.stagedRootScalarReferenceRoles;
  if (authoredRoles !== nextAuthoredRoles) return refuse("contradicted-reference");
  const oldIdentity = safeSelectedIdentity(old.compiled, elementId, authoredRoles);
  const nextIdentity = safeSelectedIdentity(current.compiled, elementId, authoredRoles);
  if (!oldIdentity || !nextIdentity ||
      oldIdentity.actualGeometryInterface !== nextIdentity.actualGeometryInterface ||
      oldIdentity.reference.base !== nextIdentity.reference.base ||
      oldIdentity.reference.authoredMember?.receiver !== nextIdentity.reference.authoredMember?.receiver ||
      oldIdentity.reference.authoredMember?.name !== nextIdentity.reference.authoredMember?.name ||
      !hasUnchangedStaleReferenceDependencies(old, current, elementId)) return refuse("contradicted-reference");
  const oldCandidate = referencePickCandidateForSelectedElement({
    compiled: old.compiled, evaluation: accepted.evaluation, selectedElementId: elementId,
    canvasEligibleElementIds: oldCanvasEligibleElementIds, stagedAuthoredMembers: authoredRoles
  });
  if (!oldCandidate) return refuse("old-evaluation");
  const leaves = canvasReferenceCopyLeavesForCandidate(oldCandidate, authoredRoles);
  if (!continuity.isCurrent()) return refuse("stale-proof");
  return leaves.length ? { status: "unverified", leaves } : refuse("contradicted-reference");
};
