import type { FixedGroupDepthGuard } from "./groupResponsibilities";

type ReviewedGuard = FixedGroupDepthGuard & {
  classification: "implementation-limit" | "bounded-operation-proof" | "not-hierarchy-limit";
  rationale: string;
};

/** Known old implementation restrictions. These are not acceptance oracles
 * for future language behavior; removing a restriction is allowed. New
 * comparisons (even duplicates of the same expression) must be classified. */
export const reviewedGroupDepthGuards: readonly ReviewedGuard[] = [
  {
    path: "packages/nui-language/src/dsl/dslMoveElementToGroup.ts",
    expression: "target.groups.length > 0",
    classification: "not-hierarchy-limit",
    rationale: "Distinguishes an enclosing lexical Group from Module root; no maximum depth."
  },
  {
    path: "packages/nui-language/src/dsl/dslMoveElementToGroup.ts",
    expression: "target.groups.length>0",
    classification: "not-hierarchy-limit",
    rationale: "#2714: non-adjacent namespace promotion lists the root destination for any nonempty enclosing path. No maximum depth; the independent execution-order proof still decides whether the move is safe."
  },
  {
    path: "src/geometry/symmetricCopyLineEvaluator.ts",
    expression: "groups.length === 0",
    classification: "not-hierarchy-limit",
    rationale: "No mirrored geometry groups were produced; this is geometry cardinality, not namespace depth."
  },
  {
    path: "packages/nui-language/src/dsl/dslDocument.ts",
    expression: "parent.parentGroupId",
    classification: "bounded-operation-proof",
    rationale: "Root ordinary child-for under the ordered parent carry is admitted only when that parent has no enclosing container. #2965/#2969 must recheck generated occurrence and control proofs."
  },
  {
    path: "packages/nui-language/src/dsl/dslDocument.ts",
    expression: "parent.parentGroupId",
    classification: "bounded-operation-proof",
    rationale: "#3395 S1: nestedLiteralRecordIteration proves a direct required literal Record leaf under one actual root range or static Record parent. A deeper ancestor or inner carry needs its own execution-frame proof; this is not a general language depth limit."
  },
  {
    path: "src/geometry/evaluate.ts",
    expression: "parent.parentGroupId",
    classification: "bounded-operation-proof",
    rationale: "#3395 S1: cardinalityFrameParents derives the direct root Record parent's required frame from the canonical nested child relationship. This matches the bounded compiler admission, not a general geometry or Group hierarchy limit."
  },
  {
    path: "packages/nui-language/src/dsl/dslDocument.ts",
    expression: "parent.parentGroupId",
    classification: "bounded-operation-proof",
    rationale: "#3395 S2: staticRootLiteralRecordParent shares the actual root-literal Record parent proof with the carry-free S1 path; a nested parent has no such root proof. This is an execution-owner boundary, not a general namespace depth restriction."
  },
  {
    path: "packages/nui-language/src/dsl/dslDocument.ts",
    expression: "parent.parentGroupId",
    classification: "bounded-operation-proof",
    rationale: "#3395 S2: requiredDirectParentOwnerStatementId is issued only for the proven direct ordinary root range/Record parent and literal Record carry leaf. A deeper executable parent needs its own proof; transparent namespace/extract wrappers are not execution owners."
  },
  {
    path: "src/geometry/evaluate.ts",
    expression: "parent.parentGroupId",
    classification: "bounded-operation-proof",
    rationale: "#3395 S2: the reference validator corroborates the mandatory direct root ordinary Record parent using the actual raw parent, active owner/plan, and interval proof, matching native admission. It does not impose a general Group/namespace depth limit."
  },
  {
    path: "packages/nui-language/src/scalars/typedDependencyGraph.ts",
    expression: "parent.parentGroupId",
    classification: "implementation-limit",
    rationale: "The selected immutable geometry conditional collection dependency branch admits root or one Group only; #2964/#2965 must remove this source/runtime conflation under a graph proof."
  },
  {
    path: "src/vscode/canvasMixedPolarDrag.ts",
    expression: "group.enclosing",
    classification: "implementation-limit",
    rationale: "Legacy public mixed polar drag retains the one-Group guard until cutover. Internal namespace interpretation uses the exact static root-owned Source scope at arbitrary depth; the existing drag, numeric and evaluator proofs remain (#2970, #2971)."
  },
  {
    path: "packages/nui-language/src/dsl/dslMoveElementToGroup.ts",
    expression: "target.groups.length !== 1",
    classification: "bounded-operation-proof",
    rationale: "moduleBodyLiftAnchor proves only its one immediate parent promotion; do not generalize that edit without proving the new boundaries (#2968)."
  },
  {
    path: "packages/nui-language/src/dsl/dslRootStageUnassignedReference.ts",
    expression: "++depth <= 2",
    classification: "implementation-limit",
    rationale: "Legacy public root staged Pick retains the two-Group guard until cutover. Internal namespace interpretation uses the shared named source owner at arbitrary depth (#2968, #2971)."
  },
  {
    path: "packages/nui-language/src/dsl/dslSourceValueStepQuery.ts",
    expression: "groupDepth <= 2",
    classification: "implementation-limit",
    rationale: "Legacy public Module offset.side retains the two-Group guard until cutover. Internal namespace interpretation uses the exact static lexical owner (#2968, #2971)."
  },
  {
    path: "packages/nui-language/src/dsl/moduleAngleUnassignedReference.ts",
    expression: "++depth > 2",
    classification: "implementation-limit",
    rationale: "Legacy public Module angle draft retains the two-Group guard until cutover. Internal namespace interpretation uses shared static named scope facts (#2968, #2971)."
  },
  {
    path: "packages/nui-language/src/dsl/moduleUnassignedReference.ts",
    expression: "++depth > 2",
    classification: "implementation-limit",
    rationale: "Legacy public Module draft retains the two-Group guard until cutover. Internal namespace interpretation permits arbitrary static named depths (#2968, #2971)."
  },
  {
    path: "packages/nui-language/src/dsl/moduleUnassignedReference.ts",
    expression: "++depth > 2",
    classification: "implementation-limit",
    rationale: "Legacy public coordinate-distance draft retains the two-Group guard until cutover. Internal namespace interpretation reuses static named source owners (#2968, #2971)."
  },
  {
    path: "packages/nui-language/src/dsl/moduleUnassignedReferenceProjection.ts",
    expression: "++depth > 2",
    classification: "implementation-limit",
    rationale: "Legacy public saved Module draft retains the two-Group guard until cutover. Internal namespace interpretation reuses static named source owners (#2968, #2971)."
  },
  {
    path: "src/model/moduleSemanticCandidateBoundary.ts",
    expression: 'scopes.filter(kind => kind === "group").length > 2',
    classification: "implementation-limit",
    rationale: "Legacy public published line candidates retain the Group ceiling until cutover. Internal namespace interpretation admits arbitrary static named depth while retaining the exact runtime and export proof (#2968, #2971)."
  },
  {
    path: "src/vscode/referencePickDraftExecution.ts",
    expression: "++groupDepth > 2",
    classification: "implementation-limit",
    rationale: "Legacy public draft execution retains the two-Group guard until cutover. Internal namespace interpretation verifies the same static named scope at confirmation (#2968, #2971)."
  },
  {
    path: "vscode-extension/src/moduleMultiDocumentHost.ts",
    expression: "depth < 3",
    classification: "bounded-operation-proof",
    rationale: "Legacy public saved ordinary Example retains the three-Group guard until cutover. Internal namespace interpretation removes the depth ceiling, leaving exact independent saved-Module and occurrence proof intact (#2968, #2971)."
  }
];
