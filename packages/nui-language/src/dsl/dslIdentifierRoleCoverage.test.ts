import { statementBaseFields, statementVariantFields, scalarVariantFields, typedVariantFields, attributeFields, selectorFields, postfixFields, typedMatchArmFields, typedBuiltinArgumentFields } from "../../test-support/identifierAstFields";
import { identifierConstructionBase, identifierConstructionProofs, identifierBuiltinProofs, identifierStructuredProofs, identifierAdditionalStructuredProofs, identifierIndexedAndLocalProofs, type IdentifierConstructionProof } from "../../test-support/identifierConstructionProofs";
import { registryLedger, structuredLedger } from "../../test-support/identifierRoleLedgerRows";
import { describe, expect, it } from "vitest";
import { allConstructionSpecs, commonArgSpecs, type DslArgSpecial } from "./dslConstructions";
import { extractDeclarationArgumentsFor, generatedDeclarationKinds } from "./dslExtractDeclarationSchema";
import { dslStatementKeywords } from "./dslStatementKeywords";
import type { DslModuleArgument, DslModuleParameter, DslRecordField, DslStatement, DslExtractPart, DslModuleExportEntry, DslForCarryClause, DslModuleInstanceOption, DslModifierProperty } from "./dslTypes";
import type { SourceLexicalDeclarationKind } from "./sourceLexicalNamespaceIndex";
import type { DslSemanticIdentity } from "./dslSemanticOccurrenceIndex";
import type { ModuleSemanticTarget } from "./moduleSemanticEditor";
import type { ScalarExpressionAst, ScalarCallArgumentNode, ScalarValueMatchArmNode } from "../scalars/expressionAst";
import type { TypedScalarExpression } from "../scalars/typedExpressionAst";
import { BUILTIN_FUNCTION_DEFINITIONS } from "../scalars/builtinFunctions";
import { getParameterDefinitions, type ParameterValueKind } from "../parameters/parameterDefinitions";
import { createCadElement } from "../model/elementFactory";
import { compileDslDocument } from "./dslDocument";
import { queryDslDefinition } from "./dslDefinitionQuery";
import { queryDslReferences } from "./dslReferencesQuery";
import { parseDslSnapshot } from "./dslParser";
import { createDslSemanticOccurrenceIndex, dslSemanticIdentityKey, dslSemanticOccurrenceSet } from "./dslSemanticOccurrenceIndex";
import { analyzeModuleSemanticRename } from "../document/moduleSemanticRenameAnalysis";
import { planDslRenameEditsResult } from "./dslRenameQuery";
import { compileSourceSemanticRenameCandidate } from "../document/sourceSemanticRenameCandidate";
import { createModuleRuntimeContext } from "./moduleRuntimeContext";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, buildMultiDocumentSemanticOccurrenceIndex,
  documentIdFromHost, moduleDeclarationContributor, projectMultiDocumentModuleSemanticDocumentView, queryMultiDocumentDefinition, queryMultiDocumentReferences,
  savedSourceFingerprintFromHost, proveGraphImportAliasCandidate, createMultiDocumentModuleRenameDocumentProof, planMultiDocumentRename, querySourceIdentifierOperation, querySourceDefinitionOperationInIndex, querySourceReferencesOperationInIndex
} from "../workspace-entry";

type InventoryRole = { id: string; shape: string };
type Operation = "definition" | "references" | "rename";
type Status = "legacy-proven" | "shared-proven" | "migration-needed" | "not-applicable" | "external-gap";
type Disposition = { status: Status; reason: string; evidence: string };
type LedgerRow = InventoryRole & { operations: Record<Operation, Disposition> };

const operations = ["definition", "references", "rename"] as const;
const allOperations = (status: Status, reason: string, evidence: string): Record<Operation, Disposition> =>
  Object.fromEntries(operations.map(operation => [operation, { status, reason, evidence }])) as Record<Operation, Disposition>;

/** Stage 1 catalogues authored positions, not the output of a possibly
 * incomplete occurrence index. A type-kind addition is a compile error;
 * the runtime registries below independently detect newly added arguments.
 * Each structured subrole is distinct even when its token spelling matches. */
const statementPositions = {
  moduleExportBlock: ["public-name", "target-path", "shorthand", "direct-const", "layer-slot"],
  example: ["body"],
  namespace: ["name", "body"],
  geometrySet: ["name", "member-reference", "namespace-wildcard"],
  geometrySetApply: ["target", "layer-reference", "style-reference"],
  layerDeclaration: ["name", "configured-layer", "public-layer", "visibility"],
  layout: ["name", "placement"],
  print: ["name", "layout", "layers", "style-profile", "scale"],
  svg: ["name", "layout", "layers", "style-profile", "scale"],
  import: ["alias", "file-path"],
  fileReExport: ["import-alias", "exported-name"],
  moduleDefinition: ["name", "parameter", "body"],
  recordDefinition: ["name", "field", "computed-field"],
  recordComputedField: ["name", "initializer"],
  modifierDefinition: ["name", "property"],
  modifierProfileBlock: ["profile-name", "property"],
  modifierProperty: ["property-name", "property-expression"],
  moduleInstance: ["name", "callee", "argument-label", "argument-value", "option-value"],
  extract: ["name", "member-name", "interval-endpoints", "member-source", "layer", "style"],
  group: ["name", "layer", "style"],
  element: ["name", "argument", "style", "layer", "generated-member", "for-binder", "for-source", "carry"],
  transformation: ["target", "stage-name", "argument"],
  version: ["version-literal"],
  place: ["group-reference", "placement-expression"],
  typedDeclaration: ["name", "type", "initializer", "choice-option"],
  next: ["carry-target", "expression"],
  blockEnd: ["delimiter"],
  blockElse: ["delimiter"]
} as const satisfies Record<DslStatement["kind"], readonly string[]>;

const scalarPositions = {
  numberLiteral: ["literal"], stringLiteral: ["literal"], booleanLiteral: ["literal"], noneLiteral: ["literal"],
  unresolvedChoiceLiteral: ["choice-option"], reference: ["name-or-local-argument"], referenceAccess: ["receiver", "member", "index", "property"],
  collectionIndex: ["collection", "index"], geometryProperty: ["geometry-owner", "property", "stage", "index"],
  recordFieldCollectionIndex: ["receiver", "field", "index"], optionalMember: ["receiver", "member"],
  unary: ["operand"], binary: ["left", "right"], pointOffset: ["point", "dx", "dy"], group: ["expression"],
  call: ["callee", "named-label", "argument"], valueIf: ["condition", "then", "else"],
  valueMatch: ["scrutinee", "choice-label", "binder", "arm-expression"]
} as const satisfies Record<ScalarExpressionAst["kind"], readonly string[]>;

const typedPositions = {
  numberLiteral: ["literal"], stringLiteral: ["literal"], booleanLiteral: ["literal"], noneLiteral: ["literal"],
  choiceLiteral: ["choice-option"], reference: ["binding"], collectionIndex: ["collection", "index"],
  geometryProperty: ["geometry-owner", "property", "stage", "index"], optionalMember: ["receiver", "member"],
  unary: ["operand"], binary: ["left", "right"], group: ["expression"], call: ["callee", "parameter", "argument"],
  valueIf: ["condition", "then", "else"], valueMatch: ["scrutinee", "choice-label", "binder", "arm-expression"]
} as const satisfies Record<TypedScalarExpression["kind"], readonly string[]>;

const lexicalKinds = {
  import: true, layer: true, style: true, moduleDefinition: true, moduleInstance: true,
  recordDefinition: true, recordValue: true, extract: true, group: true, namespace: true, geometrySet: true, geometry: true,
  conditionalGroup: true, forGroup: true, carry: true, typedDeclaration: true, layout: true, print: true, svg: true
} satisfies Record<SourceLexicalDeclarationKind, true>;
const semanticKinds = {
  typed: true, recordType: true, recordValue: true, recordField: true, module: true,
  element: true, modifier: true, transformationStage: true, source: true
} satisfies Record<DslSemanticIdentity["kind"], true>;
const moduleKinds = {
  moduleDefinition: true, moduleParameter: true, moduleInstance: true, moduleSource: true, moduleExportSlot: true,
  moduleElementLocalVariable: true, moduleIteration: true, documentBinding: true
} satisfies Record<ModuleSemanticTarget["kind"], true>;
const parameterKinds = {
  number: true, boolean: true, choice: true, text: true, reference: true, lineReference: true,
  lineReferenceList: true, pointReferenceList: true, lineEndpointReference: true
} satisfies Record<ParameterValueKind, true>;
const specialKinds = {
  intermediates: true, points: true, id: true, parent: true, branch: true
} satisfies Record<DslArgSpecial, true>;

// New authoring fields must be classified even if their parent discriminant
// did not change. Spans are metadata, not another identifier role.
type FieldClass = "declaration" | "reference" | "expression" | "schema" | "metadata";
const moduleParameterFields = {
  kind: "metadata", name: "declaration", nameSpan: "metadata", type: "schema", valueType: "schema",
  instanceViewReference: "reference", recordTypeReference: "reference", typeSpan: "metadata",
  choiceOptionSpans: "declaration", defaultValue: "expression", defaultSpan: "metadata",
  namePhysicalSpan: "metadata", typePhysicalSpan: "metadata", defaultPhysicalSpan: "metadata"
} as const satisfies Record<keyof DslModuleParameter, FieldClass>;
const moduleArgumentFields = {
  kind: "metadata", label: "reference", labelSpan: "metadata", value: "expression", valueSpan: "metadata",
  rawValueSpan: "metadata", labelPhysicalSpan: "metadata", valuePhysicalSpan: "metadata"
} as const satisfies Record<keyof DslModuleArgument, FieldClass>;
const recordFieldFields = {
  kind: "metadata", name: "declaration", nameSpan: "metadata", type: "schema", typeSpan: "metadata",
  choiceOptionSpans: "declaration", defaultInitializer: "expression", namePhysicalSpan: "metadata", typePhysicalSpan: "metadata"
} as const satisfies Record<keyof DslRecordField, FieldClass>;
const matchArmFields = {
  label: "reference", labelSpan: "metadata", choiceMarker: "metadata",
  binder: "declaration", binderSpan: "metadata", expression: "expression"
} as const satisfies Record<keyof ScalarValueMatchArmNode, FieldClass>;
const callArgumentFields = {
  positional: { kind: "metadata", span: "metadata", expression: "expression" },
  named: { kind: "metadata", span: "metadata", nameSpan: "metadata", name: "reference", expression: "expression" }
} as const satisfies { [K in ScalarCallArgumentNode["kind"]]: Record<keyof Extract<ScalarCallArgumentNode, { kind: K }>, FieldClass> };

const exportEntryFields = {
  optionalMarkerSpan: "metadata", optionalMarkerPhysicalSpan: "metadata", unassignedDraftExcluded: "metadata",
  shorthand: "metadata", directConstSpan: "metadata", directConstPhysicalSpan: "metadata",
  referenceOperand: "reference", moduleBodyPath: "reference", name: "declaration", nameSpan: "metadata",
  targetSpan: "metadata", targetSegments: "reference", publicLayerKeywordSpan: "metadata",
  publicLayerKeywordPhysicalSpan: "metadata", layerKeywordSpan: "metadata", layerKeywordPhysicalSpan: "metadata",
  namePhysicalSpan: "metadata", targetPhysicalSpan: "metadata", targetSegmentPhysicalSpans: "metadata"
} as const satisfies Record<keyof DslModuleExportEntry, FieldClass>;
const partCommonFields = {
  kind: "metadata", name: "declaration", nameSpan: "metadata", modifierNames: "reference",
  modifierNameSpans: "metadata", modifierNamePhysicalSpans: "metadata", layerReference: "reference",
  layerReferenceSpan: "metadata", colonSpan: "metadata", namePhysicalSpan: "metadata", colonPhysicalSpan: "metadata"
} as const satisfies Record<keyof DslExtractPart, FieldClass>;
const intervalPartFields = {
  ...partCommonFields, left: "reference", leftSpan: "metadata", right: "reference", rightSpan: "metadata",
  intervalSpan: "metadata", leftPhysicalSpan: "metadata", rightPhysicalSpan: "metadata", intervalPhysicalSpan: "metadata"
} as const satisfies Record<keyof Extract<DslExtractPart, { kind: "interval" }>, FieldClass>;
const sourcePartFields = {
  ...partCommonFields, source: "reference", sourceSpan: "metadata", sourcePhysicalSpan: "metadata"
} as const satisfies Record<keyof Extract<DslExtractPart, { kind: "source" }>, FieldClass>;
const carryFields = {
  name: "declaration", nameSpan: "metadata", typeSpan: "metadata", typeText: "schema", valueType: "schema",
  choiceOptionSpans: "declaration", initializer: "expression", initializerSpan: "metadata", carryKeywordSpan: "metadata",
  payloadSpans: "metadata", namePhysicalSpan: "metadata", typePhysicalSpan: "metadata", initializerPhysicalSpan: "metadata"
} as const satisfies Record<keyof DslForCarryClause, FieldClass>;
const instanceOptionFields = {
  kind: "metadata", name: "schema", nameSpan: "metadata", value: "expression", valueSpan: "metadata",
  rawValueSpan: "metadata", namePhysicalSpan: "metadata", valuePhysicalSpan: "metadata"
} as const satisfies Record<keyof DslModuleInstanceOption, FieldClass>;
const modifierPropertyFields = {
  key: "schema", value: "expression", keySpan: "metadata", valueSpan: "metadata", hasTrailingComma: "metadata",
  authoringTokens: "metadata", keyPhysicalSpan: "metadata", valuePhysicalSpan: "metadata"
} as const satisfies Record<keyof DslModifierProperty, FieldClass>;

const positions = (prefix: string, table: Record<string, readonly string[]>): InventoryRole[] =>
  Object.entries(table).flatMap(([kind, roles]) => roles.map(role => ({ id: [prefix, kind, role].join("."), shape: role })));
const kindRows = (prefix: string, table: Record<string, unknown>): InventoryRole[] =>
  Object.keys(table).map(kind => ({ id: [prefix, kind].join("."), shape: kind }));
const fieldRows = (prefix: string, table: Record<string, FieldClass>): InventoryRole[] =>
  Object.entries(table).map(([field, shape]) => ({ id: [prefix, field].join("."), shape }));

const authoredInventory = (): InventoryRole[] => [
  ...allConstructionSpecs().flatMap(spec => {
    const parameters = getParameterDefinitions(createCadElement(spec.elementType, [], { createId: () => "identifier-role-schema" }));
    return spec.args.map(arg => {
      const parameter = arg.parameterKey ?? arg.arg;
      const kind = parameters.find(p => p.key === parameter)?.kind ?? "-";
      return { id: ["argument", spec.category, spec.construction, arg.arg].join("."), shape: [kind, arg.special ?? "-", parameter].join("/") };
    });
  }),
  ...commonArgSpecs.map(arg => ({ id: "common." + arg.arg, shape: arg.special ?? "parameter" })),
  ...generatedDeclarationKinds.flatMap(kind => extractDeclarationArgumentsFor(kind).map(arg => ({
    id: ["generated", kind, arg.name].join("."),
    shape: "type" in arg ? arg.type : "geometryReference" in arg ? arg.geometryReference : arg.geometryPartFields
  }))),
  ...BUILTIN_FUNCTION_DEFINITIONS.flatMap(fn => fn.signatures.flatMap((signature, signatureIndex) =>
    signature.parameters.map((parameter, ordinal) => ({ id: ["builtin", fn.name, signatureIndex, ordinal].join("."),
      shape: typeof parameter.type === "string" ? parameter.type : parameter.type.kind })))),
  ...Object.values(dslStatementKeywords).map(keyword => ({ id: "keyword." + keyword, shape: "keyword" })),
  ...positions("statement", statementPositions), ...positions("scalar", scalarPositions), ...positions("typed", typedPositions),
  ...kindRows("lexical", lexicalKinds), ...kindRows("semantic", semanticKinds), ...kindRows("module", moduleKinds),
  ...kindRows("parameterKind", parameterKinds), ...kindRows("special", specialKinds),
  ...fieldRows("moduleParameterField", moduleParameterFields), ...fieldRows("moduleArgumentField", moduleArgumentFields),
  ...fieldRows("recordField", recordFieldFields), ...fieldRows("matchArmField", matchArmFields),
  ...fieldRows("positionalArgField", callArgumentFields.positional), ...fieldRows("namedArgField", callArgumentFields.named),
  ...fieldRows("exportEntryField", exportEntryFields), ...fieldRows("intervalPartField", intervalPartFields),
  ...fieldRows("sourcePartField", sourcePartFields), ...fieldRows("carryField", carryFields),
  ...fieldRows("instanceOptionField", instanceOptionFields), ...fieldRows("modifierPropertyField", modifierPropertyFields)
];

const ordinaryProof = "ordinary-point-source";
const moduleParameterProof = "named-module-argument";
const generatedProof = "generated-member-four-sites";
const literalProof = "non-identifier";
const censusProof = "schema-census";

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
  "positionalArgField.expression": "builtin.pathDistance.0", "namedArgField.expression": "builtin.spreadAngle.0",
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
  if (["scalar.valueMatch.binder", "typed.valueMatch.binder", "matchArmField.binder"].includes(row.id)) {
    return allOperations("external-gap", "Optional match local identity requires a separately authorized Source binder contract (#2983); the current evaluator binding is not an authored global declaration.", "structure.scalar-control-and-collection");
  }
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
bindProof(generatedProof,["statement.extract.member-name"]);
bindProof("direct-const-backed-public",["statement.moduleExportBlock.direct-const"]);
bindProof("geometry-property-schema-selector",["scalar.referenceAccess.property","scalar.geometryProperty.property","typed.geometryProperty.property"],["definition"]);
bindProof("fixed-schema-and-read-only-local",["module.moduleElementLocalVariable"],["definition"]);
bindProof("saved-import-alias-and-reexport",["statement.import.alias","lexical.import"],["definition","references"]);
bindProof("saved-import-alias-and-reexport",["statement.fileReExport.import-alias"]);
bindProof("scoped-import-alias-rename",["statement.import.alias","lexical.import"],["rename"]);

const ledger: readonly LedgerRow[] = [
  ...registryLedger.map(([id, shape]) => ({ id, shape })),
  ...structuredLedger.map(([id, shape]) => ({ id, shape }))
].map(row => ({ ...row, operations: dispositionFor(row) }));

const checkLedger = (inventory: readonly InventoryRole[], rows: readonly LedgerRow[], proofIds: ReadonlySet<string>, complete = false) => {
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

const rootId = documentIdFromHost("root"), libraryId = documentIdFromHost("library");
const dependency = [
  "nui 1", "export module Maker(centerEnd: point) {",
  "  point Out = offset(from: centerEnd, dx: 3, dy: 0)", "  export { Out }", "}"
].join("\n");

const fixture = async (text: string, sameModuleIds = false) => {
  const source = { kind: "root-current" as const, documentId: rootId, normalizedSource: text, sourceRevision: 7 };
  const graph = await buildMultiDocumentImportGraph({
    root: source, stagedAuthoredEndpoint: true, declarationContributors: [moduleDeclarationContributor],
    ...(sameModuleIds ? {
      rootStatementIdByStatementIndex: new Map([[2, "same-local-module-id"]]),
      savedDependencyStatementIdsForDocument: () => new Map([[1, "same-local-module-id"]])
    } : {}),
    loader: { loadSavedDependency: async () => ({ status: "loaded", snapshot: {
      kind: "dependency-saved", documentId: libraryId, normalizedSource: dependency,
      savedSourceFingerprint: savedSourceFingerprintFromHost("identifier-ledger-v1")
    } }) }
  });
  const root = graph.nodes.get(rootId)!.artifact;
  const compiled = compileDslDocument(text, {
    preparsed: root.parsed, assignedStatementIds: root.statementIdByStatementIndex, sourceRevision: 7,
    stagedRootScalarReferenceRoles: true, moduleRuntimeContext: createModuleRuntimeContext(graph,
      analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }))
  });
  expect(compiled.diagnostics).toEqual([]);
  const index = buildMultiDocumentSemanticOccurrenceIndex({
    graph, documentViews: [projectMultiDocumentModuleSemanticDocumentView({ source, compiled })]
  });
  return { source, compiled, index, graph };
};

type Proof = { id: string; run: () => void | Promise<void> };
/** Independently expected exact physical source ranges for every identifier in
 * a construction signature, including reused operands, scalars and list leaves. */
const verifyConstructionProof = (proof: IdentifierConstructionProof) => {
  const text = (proof.base ?? identifierConstructionBase) + "\n" + proof.source;
  const source = { normalizedSource: text, sourceRevision: 7 };
  const parsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(text, {
    preparsed: parsed, assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, "role:" + index])),
    sourceRevision: 7, stagedRootScalarReferenceRoles: true
  });
  expect(compiled.diagnostics).toEqual([]);
  const semantic = { sourceRevision: 7, sourceText: text, compiled };
  const tokens = new Set(proof.identifiers ?? [...proof.source.matchAll(/\b(?:N|Flag|S|Side|OffsetSide|CurveSide|Direction|Tangent|P|Q|R|Edge|Cross|Curve|Circle|OtherCircle|v)\b/g)].map(match => match[0]));
  expect(tokens.size).toBeGreaterThan(0);
  for (const token of tokens) {
    const ranges = [...text.matchAll(new RegExp("\\b" + token + "\\b", "g"))].map(match =>
      ({ from: match.index!, to: match.index! + token.length }));
    const [declaration, ...references] = ranges;
    if (!proof.identifiers) expect(references.length).toBeGreaterThan(0);
    if (proof.knownExternalGap?.includes(token)) {
      // Explicit independent open contract: report the absence, never use
      // this negative witness as a successful operation proof (#2983).
      for (const ref of references) expect(queryDslDefinition({source,semantic,position:ref.from})).toBeNull();
      expect(queryDslReferences({source,semantic,position:declaration!.from})).toBeNull();
      expect(planDslRenameEditsResult({source,semantic},declaration!.from,"Renamed"+token)).toMatchObject({status:"rejected"});
      continue;
    }
    for (const ref of references) {
      expect(queryDslDefinition({source, semantic, position: ref.from + Math.min(1, token.length - 1)}))
        .toEqual({ referenceRange: ref, declarationRange: declaration });
    }
    expect(queryDslReferences({source, semantic, position: declaration!.from}))
      .toEqual({ declarationRange: declaration, referenceRanges: references });
    const renamed = "Renamed" + token;
    const plan = planDslRenameEditsResult({source, semantic}, declaration!.from, renamed);
    if (proof.readOnly?.includes(token)) {
      expect(plan).toMatchObject({ status: "rejected" });
    } else {
      expect(plan).toMatchObject({
        status: "ok", plan: { edits: ranges.map(range => ({...range, expectedText: token, newText: renamed})) }
      });
    }
  }
};

const proofCases: readonly Proof[] = [
  ...[...identifierConstructionProofs, ...identifierBuiltinProofs, ...identifierStructuredProofs, ...identifierAdditionalStructuredProofs, ...identifierIndexedAndLocalProofs].map(proof => ({ id: proof.id, run: () => verifyConstructionProof(proof) })),

  { id: "direct-const-backed-public", run: () => {
    const proof = identifierAdditionalStructuredProofs.find(item => item.id === "structure.public-layer-and-direct-const")!;
    const text = proof.base + "\n" + proof.source;
    const source = {normalizedSource:text, sourceRevision:7};
    const parsed = parseDslSnapshot(source,true);
    const compiled = compileDslDocument(text,{sourceRevision:7,preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"direct:"+i])),stagedRootScalarReferenceRoles:true});
    expect(compiled.diagnostics).toEqual([]);
    const semantic = {sourceRevision:7,sourceText:text,compiled};
    const decl=text.indexOf("Count"), use=text.lastIndexOf("Count");
    expect(queryDslDefinition({source,semantic,position:use+1})).toEqual({referenceRange:{from:use,to:use+5},declarationRange:{from:decl,to:decl+5}});
    expect(queryDslReferences({source,semantic,position:decl+1})).toEqual({declarationRange:{from:decl,to:decl+5},referenceRanges:[]});
    expect(queryDslReferences({source,semantic,position:use+1})).toEqual({declarationRange:{from:decl,to:decl+5},referenceRanges:[{from:use,to:use+5}]});
    for (const [at,name,alias,consumer] of [[decl,"RenamedCount","Count: RenamedCount","Shape.Count"],[use,"Count","RenamedCount: Count","Shape.RenamedCount"]] as const) {
      const plan=planDslRenameEditsResult({source,semantic},at+1,"RenamedCount");
      expect(plan.status).toBe("ok");
      if(plan.status !=="ok") throw Error("rename rejected");
      const result=[...plan.plan.edits].sort((a,b)=>b.from-a.from).reduce((value,edit)=>value.slice(0,edit.from)+edit.newText+value.slice(edit.to),text);
      expect(result).toBe(text.replace("const Count:number=Width",alias).replace("  export {","  const "+name+":number=Width\n  export {").replace("Shape.Count",consumer));
    }
  } },
  { id: "fixed-schema-and-read-only-local", run: () => {
    const text = ["nui 1","const N:number=2","const Result:number=spreadAngle(length:N,spread:N)",
      "const Mode:choice(left,right)=@left","const Choice:number=match Mode { @left=>1 @right=>2 }",
      "style Ink {"," width:2px,", "}",
      "module M() {"," point P=coordinate(x:2,y:.x)","}",
      "instance Use=M()", "text Caption[Ink]=label(text:\"x\",anchor:(0,0),anchorPosition:@topLeft)"].join("\n");
    const source={normalizedSource:text,sourceRevision:7};
    const parsed=parseDslSnapshot(source,true);
    const compiled=compileDslDocument(text,{preparsed:parsed,sourceRevision:7,
      assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"schema:"+i])),stagedRootScalarReferenceRoles:true});
    expect(compiled.diagnostics).toEqual([]);
    const semantic={sourceRevision:7,sourceText:text,compiled};
    for (const [word,position] of [["spreadAngle",text.indexOf("spreadAngle")],["length",text.indexOf("length:")],
      ["left",text.indexOf("@left")+1],["left",text.lastIndexOf("@left")+1],["left",text.indexOf("choice(left")+7],
      ["width",text.indexOf("width:")],["topLeft",text.indexOf("@topLeft")+1]] as const) {
      expect(text.slice(position,position+word.length)).toBe(word);
      expect(queryDslDefinition({source,semantic,position})).toBeNull();
      expect(queryDslReferences({source,semantic,position})).toBeNull();
      expect(planDslRenameEditsResult({source,semantic},position,"Renamed")).toMatchObject({status:"rejected"});
    }
    const pos=text.indexOf(".x")+1,decl=text.indexOf("coordinate(x:")+"coordinate(".length;
    expect(queryDslDefinition({source,semantic,position:pos})).toEqual({referenceRange:{from:pos,to:pos+1},declarationRange:{from:decl,to:decl+1}});
    expect(queryDslReferences({source,semantic,position:pos})).toBeNull();
    expect(planDslRenameEditsResult({source,semantic},pos,"Renamed")).toMatchObject({status:"rejected"});
  } },
  { id: "geometry-property-schema-selector", run: () => {
    const proof=identifierIndexedAndLocalProofs.find(item=>item.id==="structure.indexed-geometry")!;
    const text=proof.base+"\n"+proof.source,source={normalizedSource:text,sourceRevision:7};
    const parsed=parseDslSnapshot(source,true);
    const compiled=compileDslDocument(text,{preparsed:parsed,sourceRevision:7,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"selector:"+i])),stagedRootScalarReferenceRoles:true});
    expect(compiled.diagnostics).toEqual([]);
    const semantic={sourceRevision:7,compiled,sourceText:text},position=text.lastIndexOf("#x")+1,declaration=text.indexOf("Mark");
    expect(queryDslDefinition({source,semantic,position})).toEqual({referenceRange:{from:position,to:position+1},declarationRange:{from:declaration,to:declaration+4}});
    expect(queryDslReferences({source,semantic,position})).toBeNull();
    expect(planDslRenameEditsResult({source,semantic},position,"Renamed")).toMatchObject({status:"rejected"});
  } },
  { id: "move-reflection-owner-gap", run: () => {
    const text=identifierConstructionBase+"\nmove Edge(from:P,to:Q,mirrorX:Flag)";
    const source={normalizedSource:text,sourceRevision:7},parsed=parseDslSnapshot(source,true);
    const compiled=compileDslDocument(text,{preparsed:parsed,sourceRevision:7,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"reflection:"+i])),stagedRootScalarReferenceRoles:true});
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.transformationRecipes).toEqual(expect.arrayContaining([expect.objectContaining({operation:expect.objectContaining({kind:"move",mirrorX:false})})]));
    const position=text.lastIndexOf("Flag"),semantic={sourceRevision:7,compiled,sourceText:text};
    expect(queryDslDefinition({source,semantic,position})).toBeNull();
    expect(queryDslReferences({source,semantic,position})).toBeNull();
    expect(planDslRenameEditsResult({source,semantic},position,"Changed")).toMatchObject({status:"rejected"});
  } },
  { id: "retired-public-authoring", run: () => {
    const cases=["nui 1\ngroup Old {\npoint P=coordinate(x:0,y:0)\n}",
      "nui 1\npoint P=coordinate(x:0,y:0,enabled:true)",
      "nui 1\npoint P=coordinate(x:0,y:0,visible:true)",
      "nui 1\npoint P=coordinate(x:0,y:0)\nline L=segment(start:P,end:(2,0))\nmove L as Stage(from:P,to:P)"];
    for (const text of cases) {
      const source={normalizedSource:text,sourceRevision:8};
      const parsed=parseDslSnapshot(source,true);
      const compiled=compileDslDocument(text,{preparsed:parsed,sourceRevision:8,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"retired:"+i])),stagedRootScalarReferenceRoles:true});
      expect(compiled.diagnostics.some(d=>d.severity==="error")).toBe(true);
    }
  } },
  { id: "scoped-import-alias-rename", run: async () => {
    // The existing VS Code #2351 test separately verifies scoped alias
    // edits and capture rejection; this Core proof verifies the exact
    // graph identity of the same admitted scope (including a Record type).
    for(const scoped of [false,true]){
    const text=["nui 1",...(scoped?["example {"]:[]),'  import "./lib.nui" as sample',
      "  const Value:sample::Options=sample::Options(width:2)","  point P=coordinate(x:Value.width,y:0)",...(scoped?["}"]:[])].join("\n");
    const lib="nui 1\nexport record Options(width:number)";
    const source={kind:"root-current" as const,documentId:rootId,normalizedSource:text,sourceRevision:7};
    const graph=await buildMultiDocumentImportGraph({root:source,stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],
      loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",documentId:libraryId,normalizedSource:lib,savedSourceFingerprint:savedSourceFingerprintFromHost("scoped-import-record")}})}});
    const node=graph.nodes.get(rootId)!.artifact;
    const compiled=compileDslDocument(text,{sourceRevision:7,preparsed:node.parsed,assignedStatementIds:node.statementIdByStatementIndex,
      stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
    expect(compiled.diagnostics).toEqual([]);
    const index=buildMultiDocumentSemanticOccurrenceIndex({graph,documentViews:[projectMultiDocumentModuleSemanticDocumentView({source,compiled})]});
    const aliases=[...text.matchAll(/\bsample\b/g)].map(match=>match.index!);
    for(const from of aliases.slice(1)){
      const def=querySourceDefinitionOperationInIndex({source,compiled,index,position:from+1});
      expect(def?.target.range).toEqual({from:aliases[0],to:aliases[0]!+6});
      const member=querySourceDefinitionOperationInIndex({source,compiled,index,position:from+8});
      expect(member?.target).toMatchObject({source:{documentId:libraryId},range:{from:lib.indexOf("Options"),to:lib.indexOf("Options")+7}});
    }
    expect(querySourceReferencesOperationInIndex({source,compiled,index,position:aliases[1]!+1})?.references.map(location=>location.range))
      .toEqual(aliases.slice(1).map(from=>({from,to:from+6})));
    const edits=aliases.map(from=>({from,to:from+6,expectedText:"sample",newText:"preview"}));
    const changed=(selected:readonly typeof edits[number][])=>[...selected].reverse().reduce((value,edit)=>
      value.slice(0,edit.from)+edit.newText+value.slice(edit.to),text);
    const statementId=node.imports[0]!.identity.localIdentity;
    expect(proveGraphImportAliasCandidate({compiled,statementId,name:"preview",edits,candidateSource:changed(edits)})).toBe(true);
    expect(proveGraphImportAliasCandidate({compiled,statementId,name:"preview",edits:edits.slice(0,2),candidateSource:changed(edits.slice(0,2))})).toBe(false);
    }
  } },
  { id: "saved-import-alias-and-reexport", run: async () => {
    const text=["nui 1",'import "./library.nui" as Library',"export Library::Maker",
      "point Anchor=coordinate(x:0,y:0)","instance Use=Library::Maker(centerEnd:Anchor)"].join("\n");
    const {source,compiled,index,graph}=await fixture(text);
    const alias=text.indexOf("Library"), occurrences=[text.indexOf("Library::"),text.lastIndexOf("Library::")];
    for(const from of occurrences) {
      const d=querySourceDefinitionOperationInIndex({source,compiled,index,position:from+1});
      expect(d?.target).toMatchObject({source:{documentId:rootId},range:{from:alias,to:alias+7}});
    }
    const refs=querySourceReferencesOperationInIndex({source,compiled,index,position:alias+1});
    expect(refs?.references.map(location=>location.range)).toEqual(occurrences.map(from=>({from,to:from+7})));
    expect(planDslRenameEditsResult({source,semantic:{sourceRevision:7,compiled}},alias+1,"Renamed")).toMatchObject({status:"rejected"});
    const aliasEdits=[alias,...occurrences].map(from=>({from,to:from+7,expectedText:"Library",newText:"Renamed"}));
    const candidate=aliasEdits.reduceRight((value,edit)=>value.slice(0,edit.from)+edit.newText+value.slice(edit.to),text);
    expect(proveGraphImportAliasCandidate({compiled,statementId:graph.nodes.get(rootId)!.artifact.imports[0]!.identity.localIdentity,
      name:"Renamed",edits:aliasEdits,candidateSource:candidate})).toBe(true);
    const maker=dependency.indexOf("Maker");
    const libraryRoot={kind:"root-current" as const,documentId:libraryId,normalizedSource:dependency,sourceRevision:8};
    const libraryGraph=await buildMultiDocumentImportGraph({root:libraryRoot,
      declarationContributors:[moduleDeclarationContributor],stagedAuthoredEndpoint:true,
      rootStatementIdByStatementIndex:graph.nodes.get(libraryId)!.artifact.statementIdByStatementIndex,
      loader:{loadSavedDependency:async()=>({status:"failed",reason:"missing"})}});
    const artifact=libraryGraph.nodes.get(libraryId)!.artifact;
    const libCompiled=compileDslDocument(dependency,{sourceRevision:8,preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,
      stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(libraryGraph,analyzeMultiDocumentModuleSemantics(libraryGraph))});
    const libraryIndex=buildMultiDocumentSemanticOccurrenceIndex({graph:libraryGraph,documentViews:[
      projectMultiDocumentModuleSemanticDocumentView({source:libraryRoot,compiled:libCompiled})
    ]});
    const proveDocument=createMultiDocumentModuleRenameDocumentProof({graph,analysis:compiled.moduleRuntimeContext!.analysis,
      compiledByDocument:new Map([[rootId,compiled],[libraryId,libCompiled]])});
    const makerReferences=[text.indexOf("::Maker")+2,text.lastIndexOf("::Maker")+2];
    for(const from of makerReferences) {
      expect(querySourceDefinitionOperationInIndex({source,compiled,index,position:from+1})?.target)
        .toMatchObject({source:{documentId:libraryId},range:{from:maker,to:maker+5}});
      const reverseImporters={status:"complete" as const,indexes:[libraryIndex]};
      const refs=querySourceReferencesOperationInIndex({source,compiled,index,position:from+1,reverseImporters,
        compilerForSource: snapshot => snapshot.documentId===libraryId ? libCompiled : compiled});
      expect(refs?.references.filter(location=>location.source.documentId===rootId).map(location=>location.range))
        .toEqual(makerReferences.map(from=>({from,to:from+5})));
      const plan=planMultiDocumentRename({index,documentId:rootId,position:from+1,proveDocument,reverseImporters,newName:"Changed"});
      expect(plan.status).toBe("ok");
      if(plan.status!=="ok")throw Error("public rename was not proved");
      expect(plan.plan.documents).toEqual(expect.arrayContaining([
        expect.objectContaining({source:expect.objectContaining({documentId:rootId}),edits:makerReferences.map(from=>({from,to:from+5,expectedText:"Maker",newText:"Changed"}))}),
        expect.objectContaining({source:expect.objectContaining({documentId:libraryId}),edits:[{from:maker,to:maker+5,expectedText:"Maker",newText:"Changed"}]})
      ]));
    }
  } },
  { id: "shorthand-backed-public", run: () => {
    const text=["nui 1","module Maker() {","  point Origin=coordinate(x:2,y:3)","  export { Origin }","}",
      "instance Use=Maker()","point Read=offset(from:Use.Origin,dx:1,dy:2)"].join("\n");
    const source={normalizedSource:text,sourceRevision:7},parsed=parseDslSnapshot(source,true);
    const compiled=compileDslDocument(text,{preparsed:parsed,sourceRevision:7,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"short:"+i])),stagedRootScalarReferenceRoles:true});
    expect(compiled.diagnostics).toEqual([]);
    const semantic={sourceRevision:7,compiled,sourceText:text};
    const [backing, slot, use]=[...text.matchAll(/\bOrigin\b/g)].map(match=>match.index!);
    expect(queryDslDefinition({source,semantic,position:use!+1})?.declarationRange).toEqual({from:slot,to:slot!+6});
    expect(queryDslReferences({source,semantic,position:use!+1})?.referenceRanges).toEqual([{from:use,to:use!+6}]);
    for(const [position,expected] of [[backing,text.replace("point Origin","point Renamed").replace("export { Origin }","export { Origin: Renamed }")],
      [use,text.replace("export { Origin }","export { Renamed: Origin }").replace("Use.Origin","Use.Renamed")]] as const) {
      const plan=planDslRenameEditsResult({source,semantic},position!+1,"Renamed");
      expect(plan.status).toBe("ok");
      if(plan.status!=="ok")throw Error("rename rejected");
      expect([...plan.plan.edits].sort((a,b)=>b.from-a.from).reduce((s,e)=>s.slice(0,e.from)+e.newText+s.slice(e.to),text)).toBe(expected);
    }
  } },
  { id: censusProof, run: () => checkLedger(authoredInventory(), ledger, new Set(proofCases.map(proof => proof.id)), true) },
  { id: ordinaryProof, run: async () => {
    const text = "nui 1\npoint Base = coordinate(x: 4, y: 2)\npoint Use = offset(from: Base, dx: 1, dy: 0)";
    const { source, compiled, index } = await fixture(text);
    const declaration = text.indexOf("Base ="), reference = text.indexOf("from: Base") + "from: ".length;
    const input = { index, documentId: rootId, position: reference + 1 };
    expect(queryMultiDocumentDefinition(input)).toMatchObject({
      target: { range: { from: declaration, to: declaration + 4 } }, reference: { range: { from: reference, to: reference + 4 } }
    });
    expect(queryMultiDocumentReferences(input)).toMatchObject({
      declaration: { range: { from: declaration, to: declaration + 4 } },
      references: [{ range: { from: reference, to: reference + 4 } }]
    });
    expect(planDslRenameEditsResult({ source, semantic: { sourceRevision: 7, compiled } }, reference + 1, "Renamed"))
      .toMatchObject({ status: "ok", plan: { edits: [
        { from: declaration, to: declaration + 4, newText: "Renamed" },
        { from: reference, to: reference + 4, newText: "Renamed" }
      ] } });
  } },
  { id: moduleParameterProof, run: async () => {
    const text = [
      "nui 1", 'import "./lib.nui" as lib', "module Maker(centerEnd: point) {",
      "  point LocalOut = offset(from: centerEnd, dx: 1, dy: 0)", "  export { LocalOut }", "}",
      "module Caller() {", "  point center_bottom = coordinate(x:10,y:20)", "  namespace G {",
      "    instance Local = Maker(centerEnd: ::center_bottom)",
      "    instance Remote = lib::Maker(centerEnd: ::center_bottom)", "  }", "}", "instance Use = Caller()"
    ].join("\n");
    const { source, compiled, index, graph } = await fixture(text, true);
    const local = text.indexOf("Local = Maker(centerEnd") + "Local = Maker(".length;
    const remote = text.indexOf("Remote = lib::Maker(centerEnd") + "Remote = lib::Maker(".length;
    const param = text.indexOf("Maker(centerEnd") + "Maker(".length;
    const base = text.indexOf("center_bottom =");
    const at = (position: number) => querySourceDefinitionOperationInIndex({ index, compiled,source,position });
    // A matching revision number alone never proves that the same authored
    // Source and current compiler/index graph own this read-only result.
    expect(querySourceDefinitionOperationInIndex({ index,compiled,source:{...source,normalizedSource:text.replace("LocalOut","OtherOut")},position:local+1 })).toBeNull();
    expect(querySourceDefinitionOperationInIndex({ index,compiled,source:{...source,sourceRevision:8},position:local+1 })).toBeNull();
    const dependencyParam = dependency.indexOf("Maker(centerEnd") + "Maker(".length;
    const slotId = "module:parameter:same-local-module-id:0";
    const librarySource = { kind: "root-current" as const, documentId: libraryId, normalizedSource: dependency, sourceRevision: 8 };
    const libraryGraph = await buildMultiDocumentImportGraph({
      root: librarySource, declarationContributors: [moduleDeclarationContributor], stagedAuthoredEndpoint: true,
      rootStatementIdByStatementIndex: graph.nodes.get(libraryId)!.artifact.statementIdByStatementIndex,
      loader: { loadSavedDependency: async () => ({ status: "failed", reason: "missing" }) }
    });
    const libArtifact = libraryGraph.nodes.get(libraryId)!.artifact;
    const libCompiled = compileDslDocument(dependency, { preparsed: libArtifact.parsed,
      assignedStatementIds: libArtifact.statementIdByStatementIndex, sourceRevision: 8, stagedRootScalarReferenceRoles: true,
      moduleRuntimeContext: createModuleRuntimeContext(libraryGraph, analyzeMultiDocumentModuleSemantics(libraryGraph, { stagedRootScalarReferenceRoles: true })) });
    const libraryIndex = buildMultiDocumentSemanticOccurrenceIndex({ graph: libraryGraph,
      documentViews: [projectMultiDocumentModuleSemanticDocumentView({ source: librarySource, compiled: libCompiled })] });
    // A compiler for another current root is not a substitute for the root
    // containing the selected occurrence, even when the parameter spelling
    // and its stable local slot ID coincide.
    expect(querySourceDefinitionOperationInIndex({index,compiled,source,position:remote+1,compilerForSource:()=>libCompiled})).toBeNull();

    for (const [offset, owner, ownerText, expectedFrom] of [
      [local, rootId, text, param], [remote, libraryId, dependency, dependencyParam]
    ] as const) {
      const expectedIdentity = { documentId: owner, localIdentity: slotId };
      expect(at(offset + 1)).toMatchObject({ identity: expectedIdentity, target: {
        source: { documentId: owner }, range: { from: expectedFrom, to: expectedFrom + 9 }
      } });
      expect(querySourceIdentifierOperation({ compiled, source, position: offset + 1 })).toMatchObject({
        status: "ready", identifier: { identity: expectedIdentity,
          occurrence: { source: { documentId: rootId }, range: { from: offset, to: offset + 9 } },
          declaration: { source: { documentId: owner }, range: { from: expectedFrom, to: expectedFrom + 9 } } }
      });
      const body = ownerText.indexOf("from: centerEnd") + "from: ".length;
      const refs = querySourceReferencesOperationInIndex({ index, compiled, source, position: offset + 1,
        reverseImporters: { status: "complete", indexes: [libraryIndex] },
        compilerForSource:target=>target.kind==="root-current"&&target.documentId===libraryId?libCompiled:compiled });
      expect(refs?.identity).toEqual(expectedIdentity);
      expect(refs?.references.map(ref => ({ documentId: ref.source.documentId, ...ref.range }))).toEqual(
        [{ documentId: rootId, from: offset, to: offset + 9 }, { documentId: owner, from: body, to: body + 9 }]
          .sort((a,b) => a.documentId.localeCompare(b.documentId) || a.from - b.from)
      );
      const rhs = offset + "centerEnd: ::".length;
      expect(at(rhs + 1)).toMatchObject({ target: { source: { documentId: rootId }, range: { from: base, to: base + 13 } } });
    }
    // Existing locally authorized rename must retain exactly three
    // parameter occurrences, even when the saved owner has the same
    // document-local statement identity. The runtime path is qualified.
    const ordinaryGraph = await fixture(text);
    const localRename = planDslRenameEditsResult({
      source: ordinaryGraph.source, semantic: { sourceRevision: 7, compiled: ordinaryGraph.compiled }
    }, local + 1, "LocalEnd");
    expect(localRename).toMatchObject({ status: "ok", plan: { edits: [
      { from: param, to: param + 9, newText: "LocalEnd" },
      { from: text.indexOf("from: centerEnd") + 6, to: text.indexOf("from: centerEnd") + 15, newText: "LocalEnd" },
      { from: local, to: local + 9, newText: "LocalEnd" }
    ] } });
    const collisionPlan=planDslRenameEditsResult({ source, semantic: { sourceRevision: 7, compiled } }, local + 1, "LocalEnd");
    expect(collisionPlan).toMatchObject({ status: "ok", plan: { edits: [
      { from: param, to: param + 9, newText: "LocalEnd" },
      { from: text.indexOf("from: centerEnd") + 6, to: text.indexOf("from: centerEnd") + 15, newText: "LocalEnd" },
      { from: local, to: local + 9, newText: "LocalEnd" }
    ] } });
  } },
  { id: generatedProof, run: async () => {
    const text = [
      "nui 1", "module Piece() {", "  line dart = segment(start:(0,0),end:(10,0))",
      "  transformCopy open(startPoint:(0,0),endPoint:(20,0),parts:[upper:dart,Other:dart])",
      "  move [open.upper](from:(0,0),to:(0,5))",
      "  point Axis1 = coordinate(x:0,y:0)", "  point Axis2 = coordinate(x:0,y:30)",
      "  line Ref = mirrorCopy(axis1:Axis1,axis2:Axis2,baseLines:[open.upper])",
      "  const L: number = open.upper#length", "}", "instance Use = Piece()"
    ].join("\n");
    const { compiled, source } = await fixture(text);
    const starts = [text.indexOf("upper:dart"), text.indexOf("move [open.upper") + "move [open.".length,
      text.indexOf("baseLines:[open.upper") + "baseLines:[open.".length, text.indexOf("= open.upper#length") + "= open.".length];
    const index = createDslSemanticOccurrenceIndex(compiled);
    const declared = index.occurrences.find(occurrence => occurrence.kind === "declaration" && occurrence.from === starts[0]);
    if (!declared || declared.identity.kind !== "module") throw new Error("missing generated declaration");
    const same = index.occurrences.filter(occurrence => dslSemanticIdentityKey(occurrence.identity) === dslSemanticIdentityKey(declared.identity));
    expect(same.map(({ from, to }) => ({ from, to }))).toEqual(starts.map(from => ({ from, to: from + 5 })));
    expect(dslSemanticOccurrenceSet(index, declared.identity)).toMatchObject({
      status: "ready", declaration: { from: starts[0], to: starts[0]! + 5 },
      occurrences: starts.map(from => ({ from, to: from + 5 }))
    });
    for(const from of starts.slice(1)){
      expect(queryDslDefinition({source,position:from+1,semantic:{compiled,sourceRevision:source.sourceRevision}})).toEqual({
        referenceRange:{from,to:from+5},declarationRange:{from:starts[0]!,to:starts[0]!+5}
      });
    }
    const duplicate = { ...index, occurrences: [...index.occurrences, same[1]!] };
    expect(dslSemanticOccurrenceSet(duplicate, declared.identity)).toEqual({ status: "ambiguous" });
    const missing = { ...index, occurrences: index.occurrences.filter(item => item !== declared) };
    expect(dslSemanticOccurrenceSet(missing, declared.identity)).toEqual({ status: "missing" });
    for (const name of ["NewUpper", "dart"]) {
      let actualCandidate = "";
      const rename = analyzeModuleSemanticRename(text, compiled, declared.identity.target, name, {
        compileCandidate: (candidate, before) => {
          actualCandidate = candidate;
          return compileSourceSemanticRenameCandidate(candidate, before);
        }
      });
      const complete = starts.reduceRight((next, offset) => next.slice(0, offset) + name + next.slice(offset + 5), text);
      expect(rename).toMatchObject({ verdict: "ok" });
      expect(actualCandidate).toBe(complete);
      expect(actualCandidate).toContain("line dart =");
      expect(actualCandidate).toContain("Other:dart");
      const plan = planDslRenameEditsResult({ source, semantic: { sourceRevision: 7, compiled } }, starts[0]! + 1, name);
      expect(plan).toMatchObject({ status: "ok", plan: { edits: starts.map(from => ({ from, to: from + 5, expectedText: "upper", newText: name })) } });
    }
    expect(planDslRenameEditsResult({ source, semantic: { sourceRevision: 7, compiled } }, starts[0]! + 1, "Other"))
      .toMatchObject({ status: "rejected", rejection: { reason: "same-scope-collision" } });
  } },
  { id: literalProof, run: async () => {
    const text = "nui 1\npoint Base = coordinate(x: 4, y: 2)";
    const { source, compiled, index } = await fixture(text);
    for (const position of [text.indexOf("point") + 1, text.indexOf("4,")]) {
      expect(queryMultiDocumentDefinition({ index, documentId: rootId, position })).toBeNull();
      expect(queryMultiDocumentReferences({ index, documentId: rootId, position })).toBeNull();
      expect(planDslRenameEditsResult({ source, semantic: { sourceRevision: 7, compiled } }, position, "No")).toMatchObject({ status: "rejected" });
    }
  } }
];

describe("#2943 independent identifier role inventory and migration ledger", () => {
  for (const proof of proofCases) it(proof.id, proof.run);
  it("binds every AST field classification to an existing role or an explicit non-identifier carrier", () => {
    const rows = authoredInventory(), ids = new Set(rows.map(row=>row.id));
    const nonIdentifiers = new Set(["metadata","runtime metadata","resolved identity","schema","retired","draft marker (no identifier)"]);
    const registryCarriers: Record<string,string[]> = {
      "statement declaration name":["statement.element.name","statement.typedDeclaration.name","statement.moduleDefinition.name","statement.geometrySet.name"],
      "style-reference":["statement.element.style","statement.geometrySetApply.style-reference"],
      "layer-reference":["statement.element.layer","statement.geometrySetApply.layer-reference"],
      "argument registry":["argument."],"generated argument registry":["generated."],"structured argument registry":["special."],
      "exportEntryField":["exportEntryField."],"moduleParameterField":["moduleParameterField."],"recordField":["recordField."],
      "modifierPropertyField":["modifierPropertyField."],"instanceOptionField":["instanceOptionField."],"moduleArgumentField":["moduleArgumentField."],
      "intervalPartField":["intervalPartField."],"sourcePartField":["sourcePartField."],"carryField":["carryField."],
      "matchArmField":["matchArmField."],"namedArgField":["namedArgField."],"positionalArgField":["positionalArgField."],
      "builtin.nameOf":["builtin.nameOf."]
    };
    const hasRole=(role:string)=>ids.has(role)||(role.endsWith(".")&&rows.some(row=>row.id.startsWith(role)));
    const classify=(prefix:string,field:string,value:string)=>{
      if(nonIdentifiers.has(value))return;
      const carriers=registryCarriers[value];
      if(carriers&&carriers.every(hasRole))return;
      for(const role of value.split(" ")){
        if(registryCarriers[role]?.every(hasRole))continue;
        if(!ids.has(role)&&!ids.has(prefix+"."+role))throw Error("unclassified AST field: "+prefix+"."+field+" -> "+role);
      }
    };
    const check=(prefix:string,table:Record<string,string>)=>Object.entries(table).forEach(([field,role])=>classify(prefix,field,role));
    for(const [family,variants] of [["statement",statementVariantFields],["scalar",scalarVariantFields],["typed",typedVariantFields]] as const)
      for(const [kind,fields] of Object.entries(variants))check(family+"."+kind,fields);
    check("statement",statementBaseFields);
    check("argument",attributeFields);
    check("statement.geometrySet",selectorFields);
    check("scalar.referenceAccess",postfixFields.member);
    check("scalar.referenceAccess",postfixFields.index);
    check("typed.valueMatch",typedMatchArmFields);
    for(const fields of Object.values(typedBuiltinArgumentFields))check("typed.call",fields);
    expect(()=>classify("scalar.call","future","missingRole")).toThrow("unclassified AST field");
  });
  it("detects additions, changes, omissions, and unregistered evidence instead of inheriting a passing family", () => {
    const inventory = authoredInventory(), ids = new Set(proofCases.map(proof => proof.id));
    expect(new Set(proofCases.map(proof => proof.id)).size).toBe(proofCases.length);
    expect(() => checkLedger([...inventory, { id: "argument.point.coordinate.future", shape: "number/-/future" }], ledger, ids)).toThrow("missing role");
    expect(() => checkLedger([...inventory, { id: "moduleArgumentField.future", shape: "reference" }], ledger, ids)).toThrow("missing role");
    expect(() => checkLedger(inventory, ledger.slice(1), ids)).toThrow("missing role");
    expect(() => checkLedger(inventory, [...ledger, ledger[0]!], ids)).toThrow("duplicate ledger role");
    expect(() => checkLedger(inventory.map((role, i) => i === 0 ? { ...role, shape: "new" } : role), ledger, ids)).toThrow("changed role");
    expect(() => checkLedger(inventory, ledger, new Set([...ids].filter(id => id !== generatedProof)))).toThrow("missing verification");
    expect(() => checkLedger(inventory, ledger.map((row, i) => i === 0 ? {
      ...row, operations: { ...row.operations, rename: { ...row.operations.rename, reason: "" } }
    } : row), ids)).toThrow("missing operation disposition");
    expect(() => checkLedger(inventory, ledger.map((row, i) => i === 0 ? {
      ...row, operations: { ...row.operations, rename: { status: "shared-proven", reason: "not actually tested", evidence: censusProof } }
    } : row), ids)).toThrow("missing operation verification");
    expect(() => checkLedger(inventory, ledger.map((row,i)=>i===0?{
      ...row,operations:{...row.operations,rename:{status:"shared-proven",reason:"unrelated passing proof",evidence:generatedProof}}
    }:row),ids)).toThrow("missing operation verification");
    expect(() => checkLedger(inventory, ledger.map(row=>row.id==="statement.element.for-binder"?{
      ...row,operations:{...row.operations,rename:{status:"shared-proven",reason:"a read-only occurrence test does not authorize rename",evidence:"control.for"}}
    }:row),ids)).toThrow("missing operation verification");
    expect(() => checkLedger(inventory, ledger, ids, true)).not.toThrow();
    expect(() => checkLedger(inventory, ledger.map((row, i) => i === 0 ? { ...row, operations: { ...row.operations, rename: { ...row.operations.rename, status: "migration-needed" } } } : row), ids, true)).toThrow("unmigrated role");
  });
});
