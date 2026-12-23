# Group responsibility migration: baseline (#2963)

This is a working handoff for #2962 and its dependent stages, not a new language
specification. The published nui 1 contract remains
[Groups and computation/presentation gates](../nui1/spec.md#groups-and-computationpresentation-gates).
Do not use old implementation limits as the acceptance contract of the new
architecture. Retire this handoff when #2972 has completed the re-audit.

## Reproduce the inventory

Run from an authorized checkout:

```sh
node --import tsx scripts/audit/groupResponsibilities.ts > /tmp/group-responsibilities.ndjson
npm test -- scripts/audit/groupResponsibilities.test.ts
```

The census enumerates tracked files (including compressed JSON fixtures) rather
than restricting the search to current examples. It records a search row with
file/physical line and candidate role(s), or an exclusion with reason. It
extracts complete static TypeScript/JavaScript strings and literal array joins,
JSON strings and static source arrays, explicit nui documentation fences, and
Rust raw-string documents, separately from search matches. Generator expressions,
dynamic templates, partial snippets, other raw text and diagnostics are not
silently counted as proven canonical usages. Their search rows are review inputs.
Archived log data is excluded as history, not implementation.

Parsed rows reuse the canonical nui AST and exact physical ranges. A syntax
diagnostic is **partial**, not success; successfully parsed statements are still
listed. Qualified standalone operands use the canonical reference reader; scalar
expressions use the canonical scalar AST (including geometry receivers, local binders and indexed operands). Invalid or
unsupported fragments remain candidates until semantic analysis. Tracked .nui files additionally run the existing saved import graph,
semantic compiler and occurrence index with a loader restricted to tracked
saved .nui files. Rows contain diagnostic status, graph documents, lexical
declaration IDs/ranges, occurrence identities/ranges, and the compiler's
materialized element IDs and origins. Opaque IDs are current-run values; compare
subsequent runs by document, physical range, kind and occurrence correspondence,
not random allocations. An invalid or non-executable historical fixture is not
a product PASS. Embedded sources have no invented saved import context.

The 69 actual manifest commands and 54 native registration sites are enumerated with their enablement and palette
declarations. The migration ledger classifies them by responsibility; the
manifest owns contributed commands. Native command/provider calls and access
aliases not represented in the manifest are enumerated directly from TypeScript
AST and independently classified by source site. The test detects missing/extra
classification in both ledgers, newly introduced explicit Group-depth
comparisons including repeated ones, and a missing saved dependency. The
narrow Group-depth guard catches exact comparisons in TS production ASTs.
The broader search inventory includes path-length checks, physical-span checks,
Rust code, and parent chains for the subsequent inspection. Do not mistake e.g.
a one-physical-span safety guard for a limit on name lookup.

Observed on the #2963 candidate (before this handoff text was added):
586 tracked nui files (including the two new fixtures), 586 semantic-document
rows, 425 valid import graphs, 161 executable documents; 12,931 statically
extractable parsed inputs (including historical and partial examples), of
which 3,904 had parse diagnostics. The 34,415 lexical declaration rows, 25,103
semantic occurrence rows and 4,587 materialized element rows are a census,
not counts of unique declarations or passing cases. No inventory processing
exception was observed. There are 15 explicit Group-depth/one-hop comparison candidates (including 2 non-hierarchy cardinality checks) in the narrow
ledger. Raw candidate totals are intentionally not a compliance verdict.

## Responsibility / operation migration map

| Responsibility or registered operation | Existing authoritative input / producer | Current consumer / migration |
| --- | --- | --- |
| Ordinary, qualified and absolute lexical names; closed Module; import/public/export | `sourceLexicalNamespaceIndex.ts`, `lexicalScopeIndex.ts`, `moduleLexicalResolution.ts`, `multiDocumentImportGraph.ts` | canonical Source occurrence index, `dslDefinitionQuery.ts`, `dslRenameQuery.ts`, `dslReferencesQuery.ts`, `dslCompletionQuery.ts`; native `registerDefinitionProvider`, `registerRenameProvider`, `registerReferenceProvider`, completion/signature provider in `extension.ts`. #2964/#2968; do not use materialized parent IDs to resolve source names. |
| Source version, declaration/physical range, runtime origin | #2944 `sourceOperationAuthority.ts`, `sourceOwnership.ts`, `moduleMaterialization.ts`, graph runtime context | new read-only declaration-facts join returns exact qualified owner plus lexical chain. Registered baseline compares actual saved and root source ranges, distinct runtime IDs. |
| Runtime containment and generated execution | compiler materialization and evaluator `ForGroupGeneratedRow` (template, generated element, occurrence path); Rust evaluator and TS reference | `model/containers.ts` structural runtime query, `runtimeOccurrence.ts` row projection; no source scope or drawable claim from containment. #2965/#2970. |
| Enable/visible, effective style and layer | `elementActivity.ts`, `sourceLexicalNamespaceIndex.ts` memberships/style selectors, effective drawable layer | Group ancestors affect Source computations and drawing; Canvas layer view is separate. #2966/#2969. |
| Draw selection, parent/instance selection, duplicate/copy/reveal, drag | `referencePickCandidates.ts`, `moduleSemanticCandidateBoundary.ts`, `dslCanvasRevealQuery.ts`, `canvasReferenceCopy.ts`, `canvasMixedPolarDrag.ts`, `selectionCommands.ts` | Registered commands + webview and tree events; runtime IDs and exact source ownership; #2968/#2970. |
| Pick, shorten/expand, conversion, step, replace geometry references | `dslStructuredReferenceSource.ts`, `dslReferenceSpellingTypedSite.ts`, `dslCoordinateOffsetConversionQuery.ts`, `dslGeometryConstConversionQuery.ts`, `dslSourceValueStepQuery.ts` | Registered Source actions, CodeAction provider and Canvas candidate/receipt proof. #2968; #2916 and paused #2943 evidence for later re-audit only. |
| UI lexical and runtime hierarchy | `groups.ts`, Outline/fold state, document symbol and folding providers | Outline, select parent, Group move; #2970. UI fold state is not evaluation state. |
| Placement and formal output | `outputCore.ts` validates ownership, output-selected Layers, placement and evaluator visibility | Output Preview reveal/drag/snap, native SVG/PDF; uses ordered structural runtime descendants rather than interpreting a lexical name. #2967. |

**Known boundaries:** the exact explicit depth guards and their classifications
are in `scripts/audit/groupDepthReview.ts`. In addition, #2917's direct evidence
includes `canvasMixedPolarDrag.ts` rejecting a Group whose own statement has an
enclosing scope (one-hop restriction), and `sourceLexicalNamespaceIndex.ts`'s
special `module::` path admission. The former is an implementation limitation,
not a future contract; the latter is an **explicit current specification**.
One-segment physical range checks in source write proof remain legitimate.
The manifest ledger does not assert that all commands succeed at all depths.
The graph-backed named Canvas navigation path now consumes the declaration-facts query, preserving separate anonymous and imported-caller policies. Generated parts can share a statement envelope with their head and siblings; the read-only exact name query uses distinct parser-owned physical name spans and the same graph identity proof. It does not loosen the general statement-envelope mutation proof.
The registered baseline demonstrates supported behavior, not absence of other
bugs. The wider #2917 and #2943 cases must be checked against their actual
owners during stages 6–9.

## Independent baseline oracle

`test/fixtures/group-responsibility-baseline/{root,lib}.nui` is anonymous and
independent of the user's patterns. The registered Host test in
`vscode-extension/src/groupResponsibilityBaseline.test.ts` fixes the following
expectations in authored coordinates:

- Root plus nested Group depths 1, 2, 3, 4 have separate shadowing `P` points:
  (51,52), (1,2), (2,4), (3,6), (4,8). The five corresponding lines end ten
  millimetres further right. The two imported occurrences share declaration
  identity in the saved library but have separate runtime IDs at (5,12) and
  (5,14). Exact source name ranges and lexical scope kinds are asserted.
- Hidden line evaluates but is not drawn; disabled line has no evaluation.
  Switching the existing drafting Layer off hides eligible Canvas lines but
  does not change formal output. Inheritance of Ink remains #123456.
- Placement uses the Pattern origin (1,2) at (20,30), translation (+19,+28).
  There are six placed lines (the root, hidden and disabled lines are excluded).
  Both TS and Rust plans are compared with the independent coordinates.
  Native SVG and PDF are read back: six strokes, exact writer-precision
  coordinates and expected ink. Overlap 0 avoids unrelated page-guide strokes.
- Separate nested Group/if/for fixture expects two generated occurrences with
  iteration paths [0], [1] at (1,10) and (2,20); inactive else is not evaluated.
  Generated occurrences share template identity, not runtime ID; Layer hiding
  acts on both. The registered ordinary root Pick can start and cancel without
  source edits. These are supported controls; do not freeze a pre-existing
  unsupported operation as desired behavior.

The baseline product path was run against protected main
`7ffb4bf5dcd74ba98e1289069dcba5059ad37164` (existing containment and generated
row projections; no new declaration-facts query in the old checkout) and the
candidate. Both passed the two registered Host/Rust/Canvas/output oracles.
Native writer uses three decimal places; artifact expectations account for that
serialization, not a geometric epsilon policy.

## Migration decision handoff to parent #2962

| Existing case | Migration safety boundary |
| --- | --- |
| Named ordinary Group without gates | Namespace is a structural candidate, only after comparing current qualified binding targets; add explicit selected collection for old placement/line-list consumers and attribute application as needed. |
| Same `::P` bytes inside Module | Current spec means file root; new accepted proposal means defining Module root. Old `module::P` is explicitly detectable; old absolute spelling can be indistinguishable from new intent without known prior-version source and a binding proof. Refuse ambiguous migration; don't mechanically replace tokens. |
| `namespace` or `apply` as existing declaration, argument, field or exported name | Parser/semantic owner must distinguish identifiers from the new grammar. Reserved-name changes need explicit collision mapping and public/import reference proof; the fixture census is not proof that real external patterns contain none. |
| Anonymous Group, conditional/for and generated parts | Anonymous lexical ownership, branch and iteration identities, transform ownership, and generated drawables cannot be replaced with a textual list or namespace-only change. Need the exact occurrence census, not an arbitrary depth limit. |
| `enabled:false` or expression-dependent gate | Not equivalent to visibility or removing an attribute; dependencies become unavailable and computation may not execute. Ordinary if/for or explicit user choice is required where a semantically equivalent rewrite cannot be proven. |
| `visible:false`, including Style | Still evaluates, but not drawn/printed. Canvas-only Layer toggles do not automatically exclude output. Preserve direct, inherited and computed contracts or report non-equivalence for explicit handling. |
| `mirrorCopy.baseLines:[Group, ...]` | Current spec admits recursive ordered line-like descendants only at the inline mirrorCopy call, not arbitrary path[] values. New set/wildcard expansion must preserve effective order/membership and document duplicate behavior (#2965). |
| `place Group`, direct Module place, public origin, explicit Layer selection | Select actual evaluated drawable occurrences; origin is a separate point dependency, not part-count proof. Existing same-scope and same-instance restrictions are current spec; migration needs exact caller/public binding and geometry equivalence (#2967). |
| Direct/inherited Style or Layer and repeated apply | Existing lexical Layer and Style namespaces are separate; nearest explicit Group and Module inheritance and per-property Style cascade must be compared against proposed source-order apply semantics. A rewrite is not safe solely because selected element names match. |

The initial #2963 inventory introduced no grammar, compatibility parser or
per-command migration. Subsequent stages preserve the baseline as a
comparison, not as a list of desired implementation limits. No live user
pattern is modified.

### Stage 6 source operation handoff

Internal canonical documents and saved graphs now retain their interpretation
through both successful and fatal edited revisions and every private candidate
compile. The exact named lexical path does not depend on a Group drawable.
Registered tests exercise F2, F12/Shift+F12, spelling edits and Undo; Step
Value at depth 0/1/5, source point conversion, completion/signature, ordinary
namespace movement, const conversion, calculation display, cross-namespace
Pick, occupied and draft construction Pick, parameter measurement and staged
transform Pick. The selected-set negative controls require no edit when
moving a drawable or converting it to a const would change wildcard membership.
Tests use actual independent coordinates and separate saved Module instances
where those are involved.

The original public Group ceilings are explicitly retained behind the old
interpretation until #2971. The internal interpretation admits arbitrary
static named nesting, without changing the existing dynamic-control,
generated occurrence, visibility, native evaluation, saved dependency or
exact physical edit proofs. The census must still track the legacy guards for
removal at cutover. Canvas tree, copy/reveal and interaction ownership beyond
the Source Pick transaction are #2970; cross-stage migration and public
compatibility are #2971. Inline/Extract Module reconstructions and their
contract-specific edits must not be inferred safe from a namespace move;
re-audit those independently when the final public language is available.
