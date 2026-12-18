import type { GeometryValueOccurrence } from "../model/cadDocumentTypes";
import type { ElementId, CadElement } from "../types/geometry";
import type { CompiledDslDocument } from "./dslDocument";
import type { ModuleGeometryRuntimeCompilation } from "./moduleGeometryRuntime";
import type { ModuleGeometryPropertySourceTarget, ModuleGeometrySourceTarget } from "./moduleSemanticTypes";
import type {
  DslCanvasRevealSemanticTarget,
  DslCanvasRevealSourceTarget
} from "./dslCanvasRevealQuery";

export type DslRevealRuntimeProjectionInput = {
  target: DslCanvasRevealSourceTarget;
  compiled: Pick<
    CompiledDslDocument,
    "statementMap" | "moduleSemanticAnalysis" | "sourceSemanticAnalysis" | "moduleMaterialization"
  >;
  moduleGeometryRuntime?: ModuleGeometryRuntimeCompilation;
  elements: readonly CadElement[];
};

export type DslRevealRuntimeProjection = {
  /** Raw semantic/runtime candidates, before any host presentation filtering. */
  candidates: readonly (ElementId | null)[];
  /** The authored statement-owner candidates used by Reveal fallback. */
  ownerCandidates: readonly (ElementId | null)[];
};

/** JSON-safe raw candidates for an authored statement-owner target. */
export type DslRevealRuntimeStatementOwnerProjection = Pick<DslRevealRuntimeProjection, "candidates">;

/** Exact graph-side semantic projection; Canvas still owns live revealability. */
export type DslRevealRuntimeSemanticProjection = DslRevealRuntimeProjection & {
  unresolvedCause: "ambiguous" | "unresolved";
  /** null indicates an ambiguous or incomplete immutable-line occurrence. */
  immutableLine?: GeometryValueOccurrence | null;
};

export type DslRevealRuntimeNavigationProjection =
  | DslRevealRuntimeStatementOwnerProjection
  | DslRevealRuntimeSemanticProjection;

export const isDslRevealRuntimeSemanticProjection = (
  projection: DslRevealRuntimeNavigationProjection | undefined
): projection is DslRevealRuntimeSemanticProjection => Boolean(
  projection && "ownerCandidates" in projection && Array.isArray(projection.ownerCandidates) &&
  "unresolvedCause" in projection &&
  (projection.unresolvedCause === "unresolved" || projection.unresolvedCause === "ambiguous")
);

const sameInstancePath = (left: readonly string[], right: readonly string[]) =>
  left.length === right.length && left.every((identity, index) => identity === right[index]);

const uniquePaths = (paths: readonly (readonly string[])[]) => {
  const seen = new Set<string>();
  const result: string[][] = [];
  for (const path of paths) {
    const key = JSON.stringify(path);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push([...path]);
  }
  return result;
};

const semanticInstancePaths = (
  compiled: DslRevealRuntimeProjectionInput["compiled"],
  sourceStatementIndex: number,
  exact = false
): readonly (readonly string[])[] => {
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const definition = analysis?.definitions.find((candidate) =>
    candidate.bodyStatements.some((body) => body.statementIndex === sourceStatementIndex) ||
    (exact && candidate.sourceExportEntries?.some(slot => slot.blockStatementIndex === sourceStatementIndex))
  );
  if (!definition) return [[]];

  const paths = compiled.moduleMaterialization?.executionStatements
    .filter((entry) =>
      entry.type === "moduleInstance" &&
      entry.origin?.moduleDefinitionStatementId === definition.statementId &&
      (!exact || (definition.identity
        ? entry.origin.moduleDefinitionIdentity?.documentId === definition.identity.documentId &&
          entry.origin.moduleDefinitionIdentity.localIdentity === definition.identity.localIdentity
        : analysis?.documentId === undefined || entry.origin.moduleDefinitionDocumentId === analysis.documentId))
    )
    .map((entry) => entry.instancePath) ?? [];
  return uniquePaths(paths);
};

/** Reuse the compiler's canonical lowering; never infer a value from a
 * drawable owner, definition name, or a different live instance. */
export const projectDslRevealImmutableLine = (
  { target, compiled, moduleGeometryRuntime }: Omit<DslRevealRuntimeProjectionInput, "elements">
): GeometryValueOccurrence | null | undefined => {
  if (target.kind !== "semantic" || target.semantic.kind !== "geometry-reference") return undefined;
  const reference = target.semantic.reference;
  const destination = reference.target;
  if (!destination || !["resolved", "deferred"].includes(reference.resolution)) return undefined;
  if (reference.expectedGeometryKind !== "line") return undefined;
  const lowered = semanticInstancePaths(compiled, target.semantic.sourceStatementIndex, true)
    .map(path => moduleGeometryRuntime?.resolveBuiltinTarget(destination, path, "line"));
  if (!lowered.some(item => item?.kind === "geometryValue")) {
    // A known non-drawable line with no live occurrence is not permission
    // to reveal its containing intersection as if it were the same value.
    return destination.kind === "geometryValue" && destination.declaredInterfaceType === "line" &&
      !destination.backingTarget ? null : undefined;
  }
  const only = lowered[0];
  return lowered.length === 1 && only?.kind === "geometryValue" && !only.pointKey && (!only.stagePath || (only.stagePath.length === 1 && only.stagePath[0] === "final"))
    ? only.occurrence : null;
};

const runtimeElementIdForSourceGeometry = (
  compiled: DslRevealRuntimeProjectionInput["compiled"],
  statementIndex: number,
  instancePath: readonly string[]
): ElementId | null => {
  if (instancePath.length === 0) {
    return compiled.moduleMaterialization?.elementIdBySourceStatementIndex.get(statementIndex) ??
      compiled.statementMap?.elementIdByStatementIndex.get(statementIndex) ??
      null;
  }
  return compiled.moduleMaterialization?.executionStatements.find((entry) =>
    entry.sourceStatementIndex === statementIndex &&
    sameInstancePath(entry.instancePath, instancePath)
  )?.runtimeElementId ?? null;
};

const directGeometryTargetId = (
  compiled: DslRevealRuntimeProjectionInput["compiled"],
  target: ModuleGeometrySourceTarget,
  instancePath: readonly string[],
  exact = false
): ElementId | null => {
  if (target.kind !== "sourceGeometry") return null;
  if (!exact) return runtimeElementIdForSourceGeometry(compiled, target.statementIndex, instancePath);
  const materialization = compiled.moduleMaterialization;
  const rootId = materialization?.rootDocumentId ??
    (compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis)?.documentId;
  if (target.identity && (target.identity.localIdentity !== target.statementId ||
    target.identity.documentId !== rootId)) return null;
  if (compiled.statementMap?.statementIdByStatementIndex?.get(target.statementIndex) !== target.statementId) return null;
  if (instancePath.length === 0) {
    return compiled.statementMap?.elementIdByStatementIndex.get(target.statementIndex) ?? null;
  }
  const entries = materialization?.executionStatements.filter(entry =>
    entry.sourceStatementIndex === target.statementIndex && entry.sourceStatementId === target.statementId &&
    sameInstancePath(entry.instancePath, instancePath) &&
    (rootId === undefined || (entry.origin?.sourceDocumentId === rootId &&
      entry.origin.sourceIdentity?.documentId === rootId &&
      entry.origin.sourceIdentity.localIdentity === target.statementId))
  ) ?? [];
  return entries.length === 1 ? entries[0]!.runtimeElementId : null;
};

const directPropertyTargetId = (
  compiled: DslRevealRuntimeProjectionInput["compiled"],
  target: ModuleGeometryPropertySourceTarget,
  instancePath: readonly string[]
): ElementId | null => target.kind === "sourceGeometryProperty"
  ? runtimeElementIdForSourceGeometry(compiled, target.statementIndex, instancePath)
  : null;

const semanticCandidates = ({
  semantic,
  compiled,
  moduleGeometryRuntime,
  elements
}: {
  semantic: DslCanvasRevealSemanticTarget;
  compiled: DslRevealRuntimeProjectionInput["compiled"];
  moduleGeometryRuntime?: ModuleGeometryRuntimeCompilation;
  elements: readonly CadElement[];
}): readonly (ElementId | null)[] => {
  const exact = semantic.kind === "geometry-reference" && !!semantic.exactOccurrence;
  const paths = semanticInstancePaths(compiled, semantic.sourceStatementIndex, exact);
  if (paths.length === 0 || (exact && paths.length !== 1)) return [null];
  const elementsById = new Map(elements.map((element) => [element.id, element]));

  if (semantic.kind === "geometry-reference") {
    const target = semantic.reference.target;
    if (!target || !["resolved", "deferred"].includes(semantic.reference.resolution)) return [null];
    return paths.map((instancePath) => {
      const direct = directGeometryTargetId(compiled, target, instancePath, exact);
      if (direct || (exact && target.kind === "sourceGeometry")) return direct;
      const lowered = moduleGeometryRuntime?.resolveBuiltinTarget(
        target,
        instancePath,
        semantic.reference.expectedGeometryKind
      );
      return lowered?.kind === "drawable" ? lowered.elementId : null;
    });
  }

  const target = semantic.reference.target;
  if (!target || !["resolved", "deferred"].includes(semantic.reference.resolution)) return [null];
  return paths.map((instancePath) => {
    const direct = directPropertyTargetId(compiled, target, instancePath);
    if (direct) return direct;
    const runtime = moduleGeometryRuntime?.resolvePropertyTarget(target, instancePath, elementsById);
    return runtime?.kind === "runtime" ? runtime.elementId : null;
  });
};

const ownerCandidates = (
  compiled: DslRevealRuntimeProjectionInput["compiled"],
  sourceStatementIndex: number | null,
  authoredSourceDocumentId?: string
): readonly (ElementId | null)[] => {
  if (sourceStatementIndex === null) return [];
  const materialized = compiled.moduleMaterialization?.executionStatements
    .filter((entry) => entry.sourceStatementIndex === sourceStatementIndex)
    .filter((entry) => authoredSourceDocumentId === undefined ||
      String(entry.origin?.sourceDocumentId) === authoredSourceDocumentId)
    .map((entry) => entry.runtimeElementId) ?? [];
  if (materialized.length > 0) return materialized;
  if (authoredSourceDocumentId !== undefined) return [];
  const direct = compiled.statementMap?.elementIdByStatementIndex.get(sourceStatementIndex);
  return direct ? [direct] : [];
};

/**
 * Projects one authored statement-owner target through the exact current
 * module materialization. Hosts may transport this plain-data result without
 * requiring a local compiled document.
 */
export const projectDslRevealRuntimeStatementOwner = (
  compiled: Pick<DslRevealRuntimeProjectionInput["compiled"], "statementMap" | "moduleMaterialization">,
  sourceStatementIndex: number,
  authoredSourceDocumentId?: string
): DslRevealRuntimeStatementOwnerProjection => ({
  candidates: ownerCandidates(compiled, sourceStatementIndex, authoredSourceDocumentId)
});

/**
 * Expands a Canvas-compatible Reveal source target into raw current runtime
 * identities. Hosts decide separately how those identities are presented.
 */
export const projectDslRevealRuntimeTarget = (
  input: DslRevealRuntimeProjectionInput
): DslRevealRuntimeProjection => {
  if (input.target.kind === "statement-owner") {
    const candidates = projectDslRevealRuntimeStatementOwner(
      input.compiled,
      input.target.sourceStatementIndex
    ).candidates;
    return { candidates, ownerCandidates: candidates };
  }

  return {
    candidates: semanticCandidates({
      semantic: input.target.semantic,
      compiled: input.compiled,
      moduleGeometryRuntime: input.moduleGeometryRuntime,
      elements: input.elements
    }),
    ownerCandidates: input.target.semantic.kind === "geometry-reference" && input.target.semantic.exactOccurrence
      ? [] : ownerCandidates(input.compiled, input.target.ownerSourceStatementIndex)
  };
};
