import { allConstructionSpecs, commonArgSpecs, type DslArgSpecial } from "../src/dsl/dslConstructions";
import { extractDeclarationArgumentsFor, generatedDeclarationKinds } from "../src/dsl/dslExtractDeclarationSchema";
import { dslStatementKeywords } from "../src/dsl/dslStatementKeywords";
import type { DslModuleArgument, DslModuleParameter, DslRecordField, DslStatement, DslExtractPart, DslModuleExportEntry, DslForCarryClause, DslModuleInstanceOption, DslModifierProperty } from "../src/dsl/dslTypes";
import type { SourceLexicalDeclarationKind } from "../src/dsl/sourceLexicalNamespaceIndex";
import type { DslSemanticIdentity } from "../src/dsl/dslSemanticOccurrenceIndex";
import type { ModuleSemanticTarget } from "../src/dsl/moduleSemanticEditor";
import type { ScalarExpressionAst, ScalarCallArgumentNode, ScalarValueMatchArmNode } from "../src/scalars/expressionAst";
import type { TypedScalarExpression } from "../src/scalars/typedExpressionAst";
import { BUILTIN_FUNCTION_DEFINITIONS } from "../src/scalars/builtinFunctions";
import { getParameterDefinitions, type ParameterValueKind } from "../src/parameters/parameterDefinitions";
import { createCadElement } from "../src/model/elementFactory";

export type InventoryRole = { id: string; shape: string };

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
  sewing: ["name", "panel-member", "sewing-argument"],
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
  loopMember: ["geometry-owner", "binder", "index"],
  numberLiteral: ["literal"], stringLiteral: ["literal"], booleanLiteral: ["literal"], noneLiteral: ["literal"],
  choiceLiteral: ["choice-option"], reference: ["binding"], collectionIndex: ["collection", "index"],
  geometryProperty: ["geometry-owner", "property", "stage", "index"], optionalMember: ["receiver", "member"],
  unary: ["operand"], binary: ["left", "right"], group: ["expression"], call: ["callee", "parameter", "argument"],
  valueIf: ["condition", "then", "else"], valueMatch: ["scrutinee", "choice-label", "binder", "arm-expression"]
} as const satisfies Record<TypedScalarExpression["kind"], readonly string[]>;

const lexicalKinds = {
  import: true, layer: true, style: true, moduleDefinition: true, moduleInstance: true,
  recordDefinition: true, recordValue: true, extract: true, group: true, namespace: true, geometrySet: true, geometry: true,
  conditionalGroup: true, forGroup: true, carry: true, typedDeclaration: true, sewing: true, layout: true, print: true, svg: true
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

export const authoredInventory = (): InventoryRole[] => [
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
