import { identifierConstructionProofs, identifierBuiltinProofs, identifierStructuredProofs, identifierAdditionalStructuredProofs, identifierIndexedAndLocalProofs } from "./identifierConstructionProofs";
import { registryLedger, structuredLedger } from "./identifierRoleLedgerRows";
import type { InventoryRole } from "./identifierAuthoredInventory";

type Operation = "definition" | "references" | "rename";
type Status = "legacy-proven" | "shared-proven" | "migration-needed" | "not-applicable" | "external-gap";
type Disposition = { status: Status; reason: string; evidence: string };
export type LedgerRow = InventoryRole & { operations: Record<Operation, Disposition> };

const operations = ["definition", "references", "rename"] as const;
const allOperations = (status: Status, reason: string, evidence: string): Record<Operation, Disposition> =>
  Object.fromEntries(operations.map(operation => [operation, { status, reason, evidence }])) as Record<Operation, Disposition>;

export const ordinaryProof = "ordinary-point-source";
export const moduleParameterProof = "named-module-argument";
export const generatedProof = "generated-member-four-sites";
export const literalProof = "non-identifier";
export const censusProof = "schema-census";

// Non-identifier roles are classified separately from the nested identifiers
// that they contain. Retired spelling is never accepted as a new identity.
const retiredRoles = new Set([
  "argument.transformation.edge.enabled", "argument.transformation.extend.enabled",
  "argument.transformation.move.enabled", "argument.transformation.mirrorMove.enabled",
  "argument.transformation.reverse.enabled", "common.enabled", "common.visible",
  "generated.extract.enabled", "generated.extract.visible",
  "generated.transformCopy.enabled", "generated.transformCopy.visible",
  "statement.layerDeclaration.configured-layer", "statement.layerDeclaration.visibility",
  "statement.print.style-profile", "statement.svg.style-profile",
  "statement.modifierProfileBlock.profile-name", "statement.modifierProfileBlock.property",
  "statement.moduleInstance.option-value", "statement.group.name", "statement.group.layer",
  "statement.group.style", "statement.transformation.stage-name", "scalar.geometryProperty.stage",
  "typed.geometryProperty.stage", "lexical.group", "semantic.transformationStage",
  "instanceOptionField.name", "instanceOptionField.value"
]);
const schemaRoles = new Set([
  "argument.text.label.anchorPosition", "statement.modifierProperty.property-name",
  "statement.typedDeclaration.choice-option", "scalar.unresolvedChoiceLiteral.choice-option",
  "scalar.call.callee", "scalar.call.named-label", "scalar.valueMatch.choice-label",
  "typed.choiceLiteral.choice-option", "typed.call.callee", "typed.call.parameter",
  "typed.valueMatch.choice-label", "moduleParameterField.choiceOptionSpans",
  "recordField.choiceOptionSpans", "matchArmField.label", "namedArgField.name",
  "carryField.choiceOptionSpans", "modifierPropertyField.key"
]);
const structuralRoles = new Set([
  "common.id", "common.parent", "common.branch", "special.id", "special.parent", "special.branch",
  "statement.example.body", "statement.namespace.body", "statement.moduleDefinition.body",
  "statement.modifierDefinition.property", "statement.import.file-path",
  "lexical.conditionalGroup", "lexical.forGroup", "moduleParameterField.type", "moduleParameterField.valueType",
  "recordField.type", "carryField.typeText", "carryField.valueType"
]);
const coveredRoles: Record<string, string> = {
  "statement.moduleExportBlock.shorthand": "shorthand-backed-public",
  "statement.fileReExport.exported-name": "saved-import-alias-and-reexport",
  "module.moduleParameter": moduleParameterProof,
  "statement.moduleInstance.argument-label": moduleParameterProof,
  "moduleArgumentField.label": moduleParameterProof,
  "module.documentBinding": "structure.qualified-values-properties",
  "statement.transformation.argument": "construction.transformation.move.from-to-scale-angleDeg",
  "scalar.call.argument": "builtin.pathDistance.0", "typed.call.argument": "builtin.pathDistance.0",
  "positionalArgField.expression": "builtin.distance.0", "namedArgField.expression": "builtin.spreadAngle.0",
  "parameterKind.number": "construction.point.coordinate.x-y",
  "parameterKind.boolean": "construction.point.intersection.line1-line2-index-extensions",
  "parameterKind.choice": "construction.line.commonTangent.first-second-kind-side",
  "parameterKind.text": "construction.text.label.text-anchor-size-angleDeg",
  "parameterKind.reference": "construction.point.offset.from-dx-dy",
  "parameterKind.lineReference": "construction.line.from.source",
  "parameterKind.lineReferenceList": "construction.line.join.paths-closed",
  "parameterKind.pointReferenceList": "construction.line.polyline.points-closed",
  "parameterKind.lineEndpointReference": "construction.arc.corner.end1-end2-radius-index",
  "special.intermediates": "construction.curve.bezier.start-end-startAngle-startLength-endAngle-endLength-intermediates",
  "special.points": "construction.line.polyline.points-closed"
};

/** Every row has an explicit per-operation disposition. Stage 1 does not
 * pretend that classifying an argument proves the registered command path.
 * Later stages replace migration-needed rows with actual fixture evidence. */
const dispositionFor = (row: InventoryRole): LedgerRow["operations"] => {
  if (row.id.startsWith("keyword.") || row.shape === "delimiter" || row.shape === "version-literal") {
    return allOperations("not-applicable", "Grammar keyword, version, or structural delimiter has no declaration identity.", literalProof);
  }
  if (row.id.startsWith("scalar.") && row.shape === "literal" || row.id.startsWith("typed.") && row.shape === "literal") {
    return allOperations("not-applicable", "Primitive literal is a value, not a lexical declaration or reference; template holes and choice options have separate roles.", literalProof);
  }
  if (row.shape === "metadata") return allOperations("not-applicable", "Span/source metadata describes a token; the identifier role is classified separately.", censusProof);
  if (row.id === "statement.extract.member-name")
    return allOperations("shared-proven", "Generated member declaration and exact move/mirrorCopy/scalar reference set; canonical candidate proof.", generatedProof);
  if (row.id === "statement.moduleExportBlock.direct-const")
    return allOperations("shared-proven", "Direct export syntax can express separate backing/public identities through a proved relocation.", "direct-const-backed-public");
  const constructionProof = [...identifierConstructionProofs, ...identifierBuiltinProofs, ...identifierStructuredProofs, ...identifierAdditionalStructuredProofs, ...identifierIndexedAndLocalProofs].find(proof => proof.roles.includes(row.id));
  if (constructionProof) {
    const proven = allOperations("shared-proven", "Canonical occurrence and candidate proof with independently authored construction ranges.", constructionProof.id);
    if (row.id === "argument.for..variable" || row.id === "statement.element.for-binder" || row.id === "module.moduleIteration") {
      proven.rename = { status: "not-applicable", reason: "Statement iteration binders have read-only definition and search; existing rename policy excludes them.", evidence: constructionProof.id };
    }
    return proven;
  }
  if (row.id === "lexical.sewing" || row.id.startsWith("statement.sewing."))
    return allOperations("shared-proven", "Sewing operands use lexical identities and panel-owned section or mark slots.", "sewing-source-identities");
  if (row.id === "argument.transformation.move.mirrorX" || row.id === "argument.mutation.move.mirrorX")
    return allOperations("external-gap", "The move recipe currently loses a scalar reflection input before Source analysis (#2949).", "move-reflection-owner-gap");
  if (retiredRoles.has(row.id))
    return allOperations("not-applicable", "Legacy public DSL removed by #2962; no standalone identifier in the current grammar.", "retired-public-authoring");
  if (schemaRoles.has(row.id))
    return allOperations("not-applicable", "Fixed schema key, option or function label; not an authored declaration in the supported rename/navigation contract.", "fixed-schema-and-read-only-local");
  if (structuralRoles.has(row.id))
    return allOperations("not-applicable", "Container or serialization metadata has no independent identifier; authored nested names and expressions have separate rows.", censusProof);
  if (["scalar.referenceAccess.property","scalar.geometryProperty.property","typed.geometryProperty.property","module.moduleElementLocalVariable"].includes(row.id)) {
    const evidence = row.id === "module.moduleElementLocalVariable" ? "fixed-schema-and-read-only-local" : "geometry-property-schema-selector";
    const result = allOperations("not-applicable", "Schema selector has no separate searchable or renamable authored identity.", evidence);
    result.definition = {status:"shared-proven",reason:"Definition resolves the owning geometry or earlier construction argument, not a fictitious property declaration.",evidence};
    return result;
  }
  if (["statement.import.alias","statement.fileReExport.import-alias","lexical.import"].includes(row.id)) {
    const result = allOperations("shared-proven", "Canonical document-qualified alias definition and complete references.", "saved-import-alias-and-reexport");
    result.rename = {status:"shared-proven",reason:"Graph-owned aliases use the existing workspace rename authority; root and Example candidates preserve their exact identities, including dependencies and re-export paths.",evidence:row.id==="statement.fileReExport.import-alias"?"saved-import-alias-and-reexport":"scoped-import-alias-rename"};
    return result;
  }
  if (coveredRoles[row.id])
    return allOperations("shared-proven", "Exact authored role verified by the explicitly registered fixture and canonical operation proof.", coveredRoles[row.id]!);
  return {
    definition: { status: "migration-needed", reason: "Exact declaration and registered jump are not yet proven for " + row.id, evidence: censusProof },
    references: { status: "migration-needed", reason: "Complete canonical reference set and registered search are not yet proven for " + row.id, evidence: censusProof },
    rename: { status: "migration-needed", reason: "Exact edit coverage, candidate safety and confirmed registered rename are not yet proven for " + row.id, evidence: censusProof }
  };
};

// Evidence is bound to its authored roles rather than merely being an ID
// that happens to name a passing test. Manual, multi-document proofs have
// explicit role lists in addition to the construction proof registry.
const proofRoleOperations = new Map<string,Set<string>>();
const bindProof = (proof:string, roles:readonly string[], supported:readonly Operation[]=operations) => {
  const allowed=proofRoleOperations.get(proof)??new Set<string>();
  for(const role of roles) for(const operation of supported) allowed.add(role+"."+operation);
  proofRoleOperations.set(proof,allowed);
};
const readOnlyIterationRoles = new Set(["argument.for..variable","statement.element.for-binder","module.moduleIteration"]);
for(const proof of [...identifierConstructionProofs,...identifierBuiltinProofs,...identifierStructuredProofs,...identifierAdditionalStructuredProofs,...identifierIndexedAndLocalProofs]) {
  bindProof(proof.id,proof.roles.filter(role=>!readOnlyIterationRoles.has(role)));
  bindProof(proof.id,proof.roles.filter(role=>readOnlyIterationRoles.has(role)),["definition","references"]);
}
for(const [role,proof] of Object.entries(coveredRoles)) bindProof(proof,[role]);
bindProof("sewing-source-identities", ["lexical.sewing", "statement.sewing.name", "statement.sewing.panel-member", "statement.sewing.sewing-argument"]);
bindProof(generatedProof,["statement.extract.member-name"]);
bindProof("direct-const-backed-public",["statement.moduleExportBlock.direct-const"]);
bindProof("geometry-property-schema-selector",["scalar.referenceAccess.property","scalar.geometryProperty.property","typed.geometryProperty.property"],["definition"]);
bindProof("fixed-schema-and-read-only-local",["module.moduleElementLocalVariable"],["definition"]);
bindProof("saved-import-alias-and-reexport",["statement.import.alias","lexical.import"],["definition","references"]);
bindProof("saved-import-alias-and-reexport",["statement.fileReExport.import-alias"]);
bindProof("scoped-import-alias-rename",["statement.import.alias","lexical.import"],["rename"]);

export const ledger: readonly LedgerRow[] = [
  ...registryLedger.map(([id, shape]) => ({ id, shape })),
  ...structuredLedger.map(([id, shape]) => ({ id, shape }))
].map(row => ({ ...row, operations: dispositionFor(row) }));

export const checkLedger = (inventory: readonly InventoryRole[], rows: readonly LedgerRow[], proofIds: ReadonlySet<string>, complete = false) => {
  for (const [name, roleRows] of [["inventory", inventory], ["ledger", rows]] as const) {
    if (new Set(roleRows.map(row => row.id)).size !== roleRows.length) throw new Error("duplicate " + name + " role");
  }
  const byId = new Map(rows.map(row => [row.id, row]));
  for (const role of inventory) {
    const row = byId.get(role.id);
    if (!row) throw new Error("missing role: " + role.id);
    if (role.shape !== row.shape) throw new Error("changed role: " + role.id);
    for (const operation of operations) {
      const disposition = row.operations[operation];
      if (!disposition || !disposition.reason.trim()) throw new Error("missing operation disposition: " + role.id + "." + operation);
      if (!proofIds.has(disposition.evidence)) throw new Error("missing verification: " + role.id + "." + operation);
      if (disposition.status === "shared-proven" && !proofRoleOperations.get(disposition.evidence)?.has(role.id+"."+operation)) {
        throw new Error("missing operation verification: " + role.id + "." + operation);
      }
      if (disposition.status === "external-gap" && !/#\d+/.test(disposition.reason)) throw new Error("untracked external gap: " + role.id);
      if (complete && (disposition.status === "migration-needed" || disposition.status === "legacy-proven")) {
        throw new Error("unmigrated role: " + role.id + "." + operation);
      }
    }
    byId.delete(role.id);
  }
  if (byId.size) throw new Error("unknown role: " + byId.keys().next().value);
};
