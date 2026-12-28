import type { DslAttribute, DslGeometrySetSelector, DslStatement, DslStatementBase } from "../src/dsl/dslTypes";
import type { ScalarExpressionAst, ScalarReferenceAccessPostfix } from "../src/scalars/expressionAst";
import type { TypedScalarExpression, TypedScalarValueMatchArmNode, TypedBuiltinArgument } from "../src/scalars/typedExpressionAst";

/** Compile-time exhaustive field inventory independent of the occurrence
 * index. Each string identifies existing ledger roles or a non-identifier
 * carrier. Adding a field to an existing variant must classify that field,
 * not merely add a new discriminant to the statement-kind inventory. */
type Fields<T, Common extends PropertyKey = never> = Record<Exclude<Extract<keyof T,string>, Common>, string>;
type VariantFields<U extends { kind: string }, Common extends PropertyKey = never> = {
  [K in U["kind"]]: Fields<Extract<U,{kind:K}>, Common | "kind">
};

export const statementBaseFields = {
  line:"metadata", endLine:"metadata", name:"statement declaration name", nameSpan:"metadata",
  keywordSpan:"metadata", opensBlock:"metadata", payloadSpans:"metadata", enclosing:"metadata",
  attrs:"argument registry", sourceRevision:"metadata", documentRange:"metadata", physicalSpan:"metadata",
  namePhysicalSpan:"metadata", keywordPhysicalSpan:"metadata", payloadPhysicalSpans:"metadata",
  targetPhysicalSpans:"metadata", stageNamePhysicalSpan:"metadata", modifierNames:"style-reference",
  modifierNameSpans:"metadata", modifierNamePhysicalSpans:"metadata", layerReference:"layer-reference",
  layerReferenceSpan:"metadata", layerReferencePhysicalSpan:"metadata", openBraceLine:"metadata"
} satisfies Fields<DslStatementBase>;

export const statementVariantFields = {
  sewing:{operation:"schema",exported:"metadata",exportSpan:"metadata",members:"panel-member sewing-argument"},
  moduleExportBlock:{entries:"exportEntryField"},
  example:{}, namespace:{}, geometrySet:{selectors:"member-reference namespace-wildcard"},
  geometrySetApply:{target:"target",attributes:"layer-reference style-reference"},
  layerDeclaration:{configuration:"configured-layer visibility"}, layout:{}, print:{}, svg:{},
  import:{importPath:"file-path",importPathSpan:"metadata",alias:"alias",aliasSpan:"metadata"},
  fileReExport:{targetReference:"import-alias exported-name",targetSpan:"metadata",importAlias:"import-alias",importAliasSpan:"metadata",exportedName:"exported-name",exportedNameSpan:"metadata"},
  moduleDefinition:{parameters:"moduleParameterField",exported:"metadata",exportSpan:"metadata",exportPhysicalSpan:"metadata"},
  recordDefinition:{exported:"metadata",exportSpan:"metadata",exportPhysicalSpan:"metadata",fields:"recordField",computedFields:"computed-field"},
  recordComputedField:{initializer:"initializer"},
  modifierDefinition:{visible:"retired",widthPx:"property",lineType:"property",color:"property",fill:"property",background:"property",fillOpacity:"property",properties:"modifierPropertyField"},
  modifierProfileBlock:{profileName:"profile-name",profileNameSpan:"metadata",profileNamePhysicalSpan:"metadata",properties:"property"},
  modifierProperty:{property:"modifierPropertyField"},
  moduleInstance:{calculationOnly:"metadata",moduleName:"callee",moduleNameSpan:"metadata",moduleNamePhysicalSpan:"metadata",options:"instanceOptionField",arguments:"moduleArgumentField"},
  extract:{declaration:"generated argument registry",parts:"intervalPartField sourcePartField"},
  group:{},
  element:{type:"schema",category:"schema",construction:"argument registry",exported:"metadata",exportSpan:"metadata",exportPhysicalSpan:"metadata",extractPart:"generated-member",forSource:"for-source",forSourceSpan:"metadata",forSourcePhysicalSpan:"metadata",forCarries:"carryField"},
  transformation:{construction:"argument registry",targets:"target",targetSpan:"metadata",stageName:"stage-name",stageNameSpan:"metadata"},
  version:{value:"version-literal"}, place:{group:"group-reference"},
  typedDeclaration:{directModuleExportConst:"statement.moduleExportBlock.direct-const",bindingKind:"schema",valueType:"type",choiceOptionSpans:"choice-option",initializer:"initializer",exported:"metadata",exportSpan:"metadata",exportPhysicalSpan:"metadata"},
  next:{expression:"expression",expressionSpan:"metadata",expressionPhysicalSpan:"metadata"},
  blockEnd:{},blockElse:{}
} satisfies VariantFields<DslStatement,keyof DslStatementBase>;

export const scalarVariantFields = {
  numberLiteral:{value:"literal"}, stringLiteral:{value:"literal",staticNameReference:"builtin.nameOf"},
  booleanLiteral:{value:"literal"}, noneLiteral:{}, unresolvedChoiceLiteral:{raw:"choice-option"},
  reference:{nameSpan:"metadata",name:"name-or-local-argument",localArgumentDotSpan:"metadata"},
  referenceAccess:{receiver:"receiver",postfix:"member index property"},
  collectionIndex:{nameSpan:"metadata",name:"collection",authoredMember:"collection",index:"index"},
  geometryProperty:{authoredStyle:"metadata",authoredIndexed:"metadata",authoredCollectionMember:"metadata",elementNameSpan:"metadata",propertySpan:"metadata",elementName:"geometry-owner",property:"property",occurrenceIndex:"index",occurrenceIndexSpan:"metadata",occurrenceRange:"metadata",endpointReceiverSpan:"metadata"},
  recordFieldCollectionIndex:{receiver:"receiver field",index:"index",indexRange:"metadata"},
  optionalMember:{receiver:"receiver",operatorSpan:"metadata",memberSpan:"metadata",member:"member"},
  unary:{operator:"schema",operand:"operand"},binary:{operator:"schema",left:"left",right:"right"},
  pointOffset:{operator:"schema",from:"point",dx:"dx",dy:"dy"},group:{expression:"expression"},
  call:{nameSpan:"metadata",name:"callee",args:"namedArgField positionalArgField"},
  valueIf:{condition:"condition",thenBranch:"then",elseBranch:"else"},
  valueMatch:{scrutinee:"scrutinee",arms:"matchArmField"}
} satisfies VariantFields<ScalarExpressionAst,"span">;

export const typedVariantFields = {
  loopMember:{source:"resolved identity",index:"index",runtime:"runtime metadata"},
  numberLiteral:{value:"literal"},stringLiteral:{value:"literal"},booleanLiteral:{value:"literal"},noneLiteral:{},choiceLiteral:{value:"choice-option"},
  reference:{nameSpan:"metadata",name:"binding",bindingId:"resolved identity",optionalCollectionMatch:"runtime metadata",optionalGeometryMatch:"runtime metadata",optionalGeometryMatchExplicitNone:"runtime metadata"},
  collectionIndex:{nameSpan:"metadata",name:"collection",collectionValueId:"resolved identity",collectionLength:"runtime metadata",targetSourceOrder:"runtime metadata",collectionSelection:"index",index:"index"},
  geometryProperty:{elementNameSpan:"metadata",propertySpan:"metadata",elementName:"geometry-owner",elementId:"resolved identity",collectionValueId:"resolved identity",collectionLength:"runtime metadata",geometryValueOccurrence:"resolved identity",geometryValuePointKey:"schema",geometryCarryBindingId:"resolved identity",geometryCarryPointKey:"schema",geometryValueBinderId:"resolved identity",forGroupOccurrenceTemplateElementId:"resolved identity",forGroupInputBindingId:"resolved identity",forGroupOccurrenceIndex:"index",forGroupOccurrencePointKey:"schema",geometryCollectionPropertyArgument:"index",geometryCollectionDeclaredMemberType:"runtime metadata",geometryCollectionPointKey:"schema",property:"property",stagePath:"stage",targetSourceOrder:"runtime metadata"},
  optionalMember:{receiverSpan:"receiver",operatorSpan:"metadata",memberSpan:"metadata",member:"member",target:"resolved identity"},
  unary:{operator:"schema",operand:"operand"},binary:{operator:"schema",left:"left",right:"right"},
  group:{expression:"expression"},call:{nameSpan:"metadata",name:"callee",target:"resolved identity",args:"parameter argument"},
  valueIf:{condition:"condition",thenBranch:"then",elseBranch:"else"},valueMatch:{scrutinee:"scrutinee",arms:"matchArmField"}
} satisfies VariantFields<TypedScalarExpression,"span"|"type">;

export const attributeFields = {
  key:"argument registry",value:"argument registry",keyStart:"metadata",valueStart:"metadata",valueEnd:"metadata",
  physicalSpan:"metadata",rawValueSpan:"metadata",structuredReferenceMarkers:"structured argument registry",
  omitStructuredReferenceMarkersInBinding:"metadata",unassignedReference:"draft marker (no identifier)"
} satisfies Fields<DslAttribute>;

export const selectorFields = {
  kind:"schema",reference:"member-reference namespace-wildcard",span:"metadata",physicalSpan:"metadata",
  pathPhysicalSpan:"metadata",segmentPhysicalSpans:"metadata"
} satisfies Fields<DslGeometrySetSelector>;

// A combined member|geometry discriminant describes the same postfix shape.
export const postfixFields = {
  member:{kind:"schema",optional:"schema",name:"member property",markerRange:"metadata",nameRange:"metadata"},
  index:{kind:"schema",range:"metadata",index:"index"}
} satisfies { member: Fields<Extract<ScalarReferenceAccessPostfix,{kind:"member"|"geometry"}>>; index: Fields<Extract<ScalarReferenceAccessPostfix,{kind:"index"}>> };

export const typedMatchArmFields = {
  label:"choice-label",labelSpan:"metadata",binder:"binder",binderSpan:"metadata",binderId:"resolved identity",binderType:"runtime metadata",expression:"arm-expression"
} satisfies Fields<TypedScalarValueMatchArmNode>;

export const typedBuiltinArgumentFields = {
  scalar:{expression:"argument"},
  geometryReference:{expectedGeometryType:"schema",target:"resolved identity"},
  geometryEndpoint:{endpointKey:"schema",target:"resolved identity"}
} satisfies VariantFields<TypedBuiltinArgument>;
