import type { CompiledDslDocument, DslReferencePickTarget } from "@nuinuicad/nui-language";
import type { CanonicalGeometrySourceReference } from "../model/moduleSemanticCandidateBoundary";
import { referencePickSourceIdentityAtTarget } from "../model/referencePickCandidates";
import { isCanonicalReferencePickReference, referencePickAuthoredReferenceKey, referencePickReferenceKey } from "./referencePickProtocol";

const sameReferencePickSourceIdentity = (
  left: NonNullable<ReturnType<typeof referencePickSourceIdentityAtTarget>>,
  right: NonNullable<ReturnType<typeof referencePickSourceIdentityAtTarget>>
): boolean => left.declarationStatementId === right.declarationStatementId &&
  left.declarationDocumentId === right.declarationDocumentId &&
  left.moduleInstanceStatementIds.length === right.moduleInstanceStatementIds.length &&
  left.moduleInstanceStatementIds.every((statementId, index) =>
    statementId === right.moduleInstanceStatementIds[index]
  ) &&
  JSON.stringify(left.moduleInstanceIdentityKeys ?? null) ===
    JSON.stringify(right.moduleInstanceIdentityKeys ?? null);

const sameReferenceOccurrenceAndPoint = (
  left: CanonicalGeometrySourceReference,
  right: CanonicalGeometrySourceReference
): boolean => left.pointKey === right.pointKey &&
  (left.occurrenceIndex === undefined ? null : String(left.occurrenceIndex)) ===
    (right.occurrenceIndex === undefined ? null : String(right.occurrenceIndex));

export const candidateReferenceForSeed = (
  seed: CanonicalGeometrySourceReference,
  candidateReferences: readonly CanonicalGeometrySourceReference[],
  compiled: CompiledDslDocument,
  target: DslReferencePickTarget
): CanonicalGeometrySourceReference | null => {
  const seedKey = compiled.stagedRootScalarReferenceRoles ? referencePickAuthoredReferenceKey : referencePickReferenceKey;
  const exact = candidateReferences.find((candidate) => seedKey(candidate) === seedKey(seed));
  if (exact) return exact;
  if (!isCanonicalReferencePickReference(seed)) return null;
  const seedIdentity = referencePickSourceIdentityAtTarget(compiled, target, seed);
  if (!seedIdentity) return null;
  const matches = candidateReferences.filter((candidate) => {
    if (!sameReferenceOccurrenceAndPoint(seed, candidate)) return false;
    const candidateIdentity = referencePickSourceIdentityAtTarget(compiled, target, candidate);
    return candidateIdentity !== null && sameReferencePickSourceIdentity(seedIdentity, candidateIdentity);
  });
  return matches.length === 1 ? matches[0]! : null;
};

/** Immutable members are retained by per-ordinal runtime receipt, never
 * offered as new Canvas candidates. Canonicalize equivalent spellings only
 * inside this already-proved retained set, keeping original Source spelling
 * on each row. */
export const retainedReferenceForSeed = (
  seed:CanonicalGeometrySourceReference,
  retained:readonly CanonicalGeometrySourceReference[],
  compiled:CompiledDslDocument,
  target:DslReferencePickTarget
):CanonicalGeometrySourceReference|null=>{
  const exact=retained.find(ref=>referencePickAuthoredReferenceKey(ref)===referencePickAuthoredReferenceKey(seed));
  if(!exact)return null;
  const identity=referencePickSourceIdentityAtTarget(compiled,target,seed);
  if(!identity)return exact;
  return retained.find(ref=>{
    if(!sameReferenceOccurrenceAndPoint(ref,seed))return false;
    const other=referencePickSourceIdentityAtTarget(compiled,target,ref);
    return other!==null&&sameReferencePickSourceIdentity(identity,other);
  })??exact;
};
