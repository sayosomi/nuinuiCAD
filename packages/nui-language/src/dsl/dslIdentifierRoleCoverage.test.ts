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
import { createDslSemanticOccurrenceIndex, dslSemanticIdentityKey, dslSemanticOccurrenceSet } from "./dslSemanticOccurrenceIndex";
import { analyzeModuleSemanticRename } from "../document/moduleSemanticRenameAnalysis";
import { planDslRenameEditsResult } from "./dslRenameQuery";
import { compileSourceSemanticRenameCandidate } from "../document/sourceSemanticRenameCandidate";
import { createModuleRuntimeContext } from "./moduleRuntimeContext";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, buildMultiDocumentSemanticOccurrenceIndex,
  documentIdFromHost, moduleDeclarationContributor, projectMultiDocumentModuleSemanticDocumentView, queryMultiDocumentDefinition, queryMultiDocumentReferences,
  savedSourceFingerprintFromHost, querySourceIdentifierOperation, querySourceDefinitionOperationInIndex, querySourceReferencesOperationInIndex
} from "../workspace-entry";

type InventoryRole = { id: string; shape: string };
type Operation = "definition" | "references" | "rename";
type Status = "legacy-proven" | "shared-proven" | "migration-needed" | "not-applicable";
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

const ordinary = allOperations("legacy-proven", "Existing ordinary point reference is proved by exact declaration/occurrence/edit ranges; shared receipt migration remains pending.", ordinaryProof);
const namedArgumentGap = allOperations("migration-needed", "Local and saved labels use the declaring Module slot; reference search and complete rename proof still pending.", moduleParameterProof);
const namedArgumentReadOnly = { ...namedArgumentGap,
  definition: { status: "shared-proven" as const, reason: "Shared definition query and registered Host F12 prove same-named local and saved Module input labels and distinguish the qualified RHS.", evidence: moduleParameterProof },
  references: { status: "shared-proven" as const, reason: "Shared references query and registered Shift+F12 return exactly the declaring Module input and its usages, honoring declaration inclusion and cancellation across same-named local/saved Modules.", evidence: moduleParameterProof }
};
const generatedGap = allOperations("migration-needed", "Canonical member occurrence set now includes declaration, move, mirrorCopy and scalar reader; registered command and complete candidate migration evidence still pending.", generatedProof);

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
  if (row.id === "argument.point.offset.from") return ordinary;
  if (row.id === "statement.moduleInstance.argument-label" || row.id === "moduleArgumentField.label") return namedArgumentReadOnly;
  if (row.id === "module.moduleParameter") return namedArgumentGap;
  if (row.id === "statement.extract.member-name" || row.id === "statement.transformation.target" ||
      row.id === "generated.transformCopy.parts") return generatedGap;
  return {
    definition: { status: "migration-needed", reason: "Exact declaration and registered jump are not yet proven for " + row.id, evidence: censusProof },
    references: { status: "migration-needed", reason: "Complete canonical reference set and registered search are not yet proven for " + row.id, evidence: censusProof },
    rename: { status: "migration-needed", reason: "Exact edit coverage, candidate safety and confirmed registered rename are not yet proven for " + row.id, evidence: censusProof }
  };
};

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
      if (disposition.status === "shared-proven" && disposition.evidence === censusProof) {
        throw new Error("missing operation verification: " + role.id + "." + operation);
      }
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
  expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  const index = buildMultiDocumentSemanticOccurrenceIndex({
    graph, documentViews: [projectMultiDocumentModuleSemanticDocumentView({ source, compiled })]
  });
  return { source, compiled, index, graph };
};

type Proof = { id: string; run: () => void | Promise<void> };
const proofCases: readonly Proof[] = [
  { id: censusProof, run: () => checkLedger(authoredInventory(), ledger, new Set(proofCases.map(proof => proof.id))) },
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
    // Existing locally authorized rename in the ordinary graph must retain
    // exactly three parameter occurrences. Equal document-local IDs remain
    // fail-closed at the legacy candidate compiler until Stage 6/7 migration.
    const ordinaryGraph = await fixture(text);
    const localRename = planDslRenameEditsResult({
      source: ordinaryGraph.source, semantic: { sourceRevision: 7, compiled: ordinaryGraph.compiled }
    }, local + 1, "LocalEnd");
    expect(localRename).toMatchObject({ status: "ok", plan: { edits: [
      { from: param, to: param + 9, newText: "LocalEnd" },
      { from: text.indexOf("from: centerEnd") + 6, to: text.indexOf("from: centerEnd") + 15, newText: "LocalEnd" },
      { from: local, to: local + 9, newText: "LocalEnd" }
    ] } });
    expect(planDslRenameEditsResult({ source, semantic: { sourceRevision: 7, compiled } }, local + 1, "LocalEnd"))
      .toMatchObject({ status: "rejected" });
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
    expect(() => checkLedger(inventory, ledger, ids, true)).toThrow("unmigrated role");
  });
});
