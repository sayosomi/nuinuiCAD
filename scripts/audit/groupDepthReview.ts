import type { FixedGroupDepthGuard } from "./groupResponsibilities";

type ReviewedGuard = FixedGroupDepthGuard & {
  classification: "implementation-limit" | "bounded-operation-proof";
  rationale: string;
};

/** Known old implementation restrictions. These are not acceptance oracles
 * for future language behavior; removing a restriction is allowed. New
 * comparisons (even duplicates of the same expression) must be classified. */
export const reviewedGroupDepthGuards: readonly ReviewedGuard[] = [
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
