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
    path: "packages/nui-language/src/scalars/typedDependencyGraph.ts",
    expression: "parent.parentGroupId",
    classification: "implementation-limit",
    rationale: "The selected immutable geometry conditional collection dependency branch admits root or one Group only; #2964/#2965 must remove this source/runtime conflation under a graph proof."
  },
  {
    path: "src/vscode/canvasMixedPolarDrag.ts",
    expression: "group.enclosing",
    classification: "implementation-limit",
    rationale: "Mixed polar drag admits one Group but refuses a Group with any enclosing statement. #2970 must preserve edit and evaluator proofs, not this one-hop ceiling."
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
    rationale: "Root staged unassigned-reference projection stops at the third ordinary Group (#2917, #2968)."
  },
  {
    path: "packages/nui-language/src/dsl/dslSourceValueStepQuery.ts",
    expression: "groupDepth <= 2",
    classification: "implementation-limit",
    rationale: "Module offset.side stepping admits only two ordinary enclosing Groups (#2917, #2968)."
  },
  {
    path: "packages/nui-language/src/dsl/moduleAngleUnassignedReference.ts",
    expression: "++depth > 2",
    classification: "implementation-limit",
    rationale: "Module angle draft source has a two-Group admission ceiling (#2968)."
  },
  {
    path: "packages/nui-language/src/dsl/moduleUnassignedReference.ts",
    expression: "++depth > 2",
    classification: "implementation-limit",
    rationale: "Module draft target admission stops beyond two Groups (#2968)."
  },
  {
    path: "packages/nui-language/src/dsl/moduleUnassignedReference.ts",
    expression: "++depth > 2",
    classification: "implementation-limit",
    rationale: "Separate coordinate-distance draft admission also stops beyond two Groups (#2968)."
  },
  {
    path: "packages/nui-language/src/dsl/moduleUnassignedReferenceProjection.ts",
    expression: "++depth > 2",
    classification: "implementation-limit",
    rationale: "Saved Module draft projection stops beyond two Groups (#2968)."
  },
  {
    path: "src/model/moduleSemanticCandidateBoundary.ts",
    expression: 'scopes.filter(kind => kind === "group").length > 2',
    classification: "implementation-limit",
    rationale: "Published line candidates have a Group ceiling distinct from point candidates (#2917, #2968)."
  },
  {
    path: "src/vscode/referencePickDraftExecution.ts",
    expression: "++groupDepth > 2",
    classification: "implementation-limit",
    rationale: "Canvas draft execution uses a two-Group limit (#2917, #2968)."
  },
  {
    path: "vscode-extension/src/moduleMultiDocumentHost.ts",
    expression: "depth < 3",
    classification: "bounded-operation-proof",
    rationale: "Saved ordinary Example draft admission was limited to three groups and one independent saved Module; consumer migration must preserve proof without a fixed ceiling (#2968)."
  }
];
