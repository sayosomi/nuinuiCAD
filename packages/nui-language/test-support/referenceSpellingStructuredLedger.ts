/** Direction/owner evidence for structured authored positions, separate from
 * identifier navigation/rename dispositions. A wrapper/declaration has no
 * independent reference path, even when a nested expression has one. */
export type SpellingDisposition =
  | {kind:"proved"; evidence:string}
  | {kind:"not-a-path"; reason:string}
  | {kind:"shorten-only"; reason:string; evidence:string}
  | {kind:"gap"; issue:number; evidence:string};
type RoleEvidence = {roles:readonly string[]; owner:string; shorten:SpellingDisposition; expand:SpellingDisposition};
const both=(roles:string,owner:string,evidence:string):RoleEvidence=>({
  roles:roles.split(/\s+/),owner,shorten:{kind:"proved",evidence},expand:{kind:"proved",evidence}
});
const noPath=(roles:string,reason:string):RoleEvidence=>({
  roles:roles.split(/\s+/),owner:"authored grammar",shorten:{kind:"not-a-path",reason},expand:{kind:"not-a-path",reason}
});
const shortenOnly=(roles:string,owner:string,evidence:string):RoleEvidence=>({
  roles:roles.split(/\s+/),owner,shorten:{kind:"proved",evidence},
  expand:{kind:"shorten-only",reason:"Existing static Module operation intentionally offers only a proved shortening; no expansion admission.",evidence}
});
const exportRoles="statement.moduleExportBlock.target-path statement.moduleExportBlock.shorthand statement.moduleExportBlock.layer-slot exportEntryField.referenceOperand exportEntryField.moduleBodyPath exportEntryField.targetSegments";
export const structuredSpellingEvidence:readonly RoleEvidence[]=[
  shortenOnly("argument.text.label.anchor","static Module label anchor","vscode-extension/src/extensionMutation.test.ts"),
  shortenOnly("argument.line.segment.start argument.line.segment.end","static Module ordinary segment endpoints","vscode-extension/src/extensionMutation.test.ts"),
  shortenOnly("argument.point.offset.from argument.point.polar.from","saved static Module offset/polar from","vscode-extension/src/extensionMutation.test.ts"),
  shortenOnly("argument.point.intersection.line1","saved static Module intersection line1","vscode-extension/src/extensionMutation.test.ts"),
  {roles:exportRoles.split(" "),owner:"same-name explicit Module export entry",
    shorten:{kind:"proved",evidence:"dslReferenceSpellingModuleExport.test.ts"},
    expand:{kind:"not-a-path",reason:"same-name shorthand is already collapsed; explicit qualified-target positions are separately classified"}},
  both(exportRoles,"legal ordinary/qualified Module export target","structured:qualified-export"),
  both("statement.geometrySet.member-reference statement.geometrySet.namespace-wildcard statement.geometrySetApply.target statement.geometrySetApply.layer-reference statement.geometrySetApply.style-reference",
    "geometry set selection/apply","structured:selection"),
  both("statement.layout.placement statement.place.group-reference statement.place.placement-expression statement.print.layout statement.print.layers statement.svg.layout statement.svg.layers",
    "ordinary layout/print/svg numeric and layer paths","structured:structure.namespace-sets-output"),
  both("statement.layout.placement statement.place.placement-expression","formal numeric output/placement slots","dslReferenceSpellingOutputNumeric.test.ts"),
  both("statement.print.layers statement.svg.layers","saved Module public Layer receiver","dslReferenceSpellingSavedPublicLayer.test.ts"),
  both("statement.moduleInstance.callee","local qualified Module callee","dslReferenceSpellingModuleCallee.test.ts"),
  both("statement.moduleInstance.callee","saved import callee","dslReferenceSpellingImportedCallee.test.ts"),
  both("statement.moduleInstance.argument-value moduleArgumentField.value","geometry/scalar/Record/collection supplied value and shorthand","dslReferenceSpellingModuleValueShorthand.test.ts"),
  both("statement.moduleInstance.argument-value moduleArgumentField.value","geometry supplied value","dslReferenceSpellingModuleGeometryShorthand.test.ts"),
  both("moduleParameterField.defaultValue","closed Module default-expression occurrence","dslReferenceSpellingModuleDefault.test.ts"),
  both("recordField.defaultInitializer","Record default expression","structured:structure.record-default"),
  both("statement.recordComputedField.initializer","computed field expression","dslReferenceSpellingTypedSite.test.ts"),
  both("statement.extract.interval-endpoints intervalPartField.left intervalPartField.right",
    "generated interval endpoint","structured:structure.extract-style-layer"),
  both("statement.extract.member-source sourcePartField.source","generated recipe source leaf","registry:construction-builtin"),
  both("statement.transformation.target","ordinary recipe target in named static scope","dslReferenceSpellingRecipeHeader.test.ts"),
  both("statement.transformation.target statement.transformation.argument","file-root recipe named target/point","structured:root-recipe"),
  both("statement.element.for-source","collection source and iteration ownership","dslReferenceSpellingCollectionForSource.test.ts"),
  both("statement.element.carry carryField.initializer statement.next.expression","immutable carry initializer and next expression","dslReferenceSpellingCarryInitializer.test.ts"),
  both("statement.typedDeclaration.initializer scalar.reference.name-or-local-argument typed.reference.binding scalar.unary.operand scalar.binary.left scalar.binary.right scalar.group.expression typed.unary.operand typed.binary.left typed.binary.right typed.group.expression scalar.valueIf.condition scalar.valueIf.then scalar.valueIf.else typed.valueIf.condition typed.valueIf.then typed.valueIf.else scalar.valueMatch.scrutinee scalar.valueMatch.arm-expression typed.valueMatch.scrutinee typed.valueMatch.arm-expression matchArmField.expression",
    "typed immutable expression, including grouped/conditional/match outer reads","structured:structure.scalar-control-and-collection"),
  both("scalar.collectionIndex.collection scalar.collectionIndex.index typed.collectionIndex.collection typed.collectionIndex.index",
    "collection owner and index expression","structured:structure.indexed-record-field"),
  both("scalar.referenceAccess.receiver scalar.optionalMember.receiver typed.optionalMember.receiver",
    "qualified geometry/Record receiver","structured:structure.qualified-values-properties"),
  both("scalar.referenceAccess.receiver",
    "closed Module Record and public Record receiver","dslReferenceSpellingModuleRecordField.test.ts"),
  both("scalar.recordFieldCollectionIndex.receiver","nominal Record collection receiver","dslReferenceSpellingTypedSite.test.ts"),
  both("scalar.referenceAccess.index scalar.recordFieldCollectionIndex.index","indexed Record operand and index expression","structured:structure.indexed-record-field"),
  both("scalar.geometryProperty.geometry-owner typed.geometryProperty.geometry-owner",
    "geometry property receiver","structured:structure.qualified-values-properties"),
  noPath("typed.loopMember.geometry-owner typed.loopMember.binder typed.loopMember.index","Typed loop-member receipt is not a separately authored path. The authored receiver and ordinal expression have their own scalar.referenceAccess roles; the binder is a member, not a namespace path."),
  both("scalar.geometryProperty.index typed.geometryProperty.index","generated geometry index in its qualified lexical owner","dslReferenceSpellingGeneratedIndex.test.ts"),
  both("scalar.pointOffset.point scalar.pointOffset.dx scalar.pointOffset.dy","point-offset expression leaves","structured:structure.scalar-control-and-collection"),
  both("statement.modifierProperty.property-expression modifierPropertyField.value","public Style expression receiver","dslReferenceSpellingPalette.test.ts"),
  both("scalar.call.argument typed.call.argument positionalArgField.expression namedArgField.expression","builtin signature and exact ordinal","registry:construction-builtin"),
  both("statement.element.argument statement.transformation.argument","concrete construction and typed argument role","registry:construction-builtin"),
  noPath("statement.moduleExportBlock.public-name statement.moduleExportBlock.direct-const exportEntryField.name",
    "public name/direct declaration, not its backing reference; initializer is separately classified"),
  noPath("statement.sewing.name statement.sewing.panel-member", "Sewing declaration and local section or mark name."),
  { roles: ["statement.sewing.sewing-argument"], owner: "sewing reference operands",
    shorten: { kind: "gap", issue: 3325, evidence: "structured:sewing-operand" },
    expand: { kind: "gap", issue: 3325, evidence: "structured:sewing-operand" } },
  noPath("statement.namespace.name statement.geometrySet.name statement.layerDeclaration.name statement.layout.name statement.print.name statement.svg.name statement.import.alias statement.moduleDefinition.name statement.recordDefinition.name statement.recordComputedField.name statement.modifierDefinition.name statement.moduleInstance.name statement.extract.name statement.extract.member-name statement.element.name statement.element.for-binder statement.typedDeclaration.name",
    "declaration name, not a reference spelling"),
  noPath("statement.moduleDefinition.parameter statement.recordDefinition.field statement.recordDefinition.computed-field",
    "declaration wrapper; type, default and initializer roles separately classified"),
  noPath("statement.example.body statement.namespace.body statement.moduleDefinition.body statement.modifierDefinition.property",
    "structural container, not an independently editable path"),
  noPath("statement.layerDeclaration.configured-layer statement.layerDeclaration.public-layer statement.layerDeclaration.visibility statement.print.style-profile statement.svg.style-profile statement.print.scale statement.svg.scale statement.modifierProfileBlock.profile-name statement.modifierProfileBlock.property statement.moduleInstance.option-value statement.group.name statement.group.layer statement.group.style statement.transformation.stage-name scalar.geometryProperty.stage typed.geometryProperty.stage",
    "retired public activity/profile/legacy Group or stage spelling; not a live standalone path"),
  noPath("statement.import.file-path","literal saved-file locator, not a lexical identifier path"),
  noPath("statement.fileReExport.import-alias statement.fileReExport.exported-name","fixed re-export form alias::Name; no independent path for its individual components"),
  noPath("statement.modifierProperty.property-name statement.moduleInstance.argument-label moduleArgumentField.label statement.typedDeclaration.choice-option scalar.unresolvedChoiceLiteral.choice-option scalar.call.callee scalar.call.named-label scalar.valueMatch.choice-label typed.choiceLiteral.choice-option typed.call.callee typed.call.parameter typed.valueMatch.choice-label matchArmField.label namedArgField.name modifierPropertyField.key",
    "schema label, builtin or choice name; independently authored operand/shorthand is separately tested"),
  noPath("statement.extract.layer statement.extract.style statement.element.style statement.element.layer intervalPartField.modifierNames intervalPartField.layerReference sourcePartField.modifierNames sourcePartField.layerReference",
    "bare drawing selector syntax, not a qualified path; apply/output Layer paths are classified independently"),
  noPath("statement.element.generated-member scalar.referenceAccess.member scalar.referenceAccess.property scalar.geometryProperty.property scalar.recordFieldCollectionIndex.field scalar.optionalMember.member typed.geometryProperty.property typed.optionalMember.member",
    "member/property suffix has no standalone path; preserve exact member while qualifying the receiver"),
  noPath("statement.typedDeclaration.type moduleParameterField.recordTypeReference",
    "nominal Record type syntax; not an ordinary expression path"),
  both("moduleParameterField.instanceViewReference","qualified Module instance-view type","structured:instance-view"),
  noPath("statement.next.carry-target","local mutation target name; next-expression reference is separately covered"),
  noPath("scalar.valueMatch.binder typed.valueMatch.binder matchArmField.binder","local binder declaration, not a qualified path"),
  noPath("statement.version.version-literal statement.blockEnd.delimiter statement.blockElse.delimiter scalar.numberLiteral.literal scalar.stringLiteral.literal scalar.booleanLiteral.literal scalar.noneLiteral.literal typed.numberLiteral.literal typed.stringLiteral.literal typed.booleanLiteral.literal typed.noneLiteral.literal",
    "syntax delimiter or primitive literal, no independently resolved reference path"),
  noPath("special.id special.parent special.branch","source identity/owner metadata; not a spelling path"),
  noPath("special.intermediates special.points parameterKind.number parameterKind.boolean parameterKind.choice parameterKind.text parameterKind.reference parameterKind.lineReference parameterKind.lineReferenceList parameterKind.pointReferenceList parameterKind.lineEndpointReference",
    "registry category, not a separately authored position; all concrete arguments and aggregate leaves have direction witnesses"),
  noPath("instanceOptionField.value","retired instance option, no supported path")
];

/** Exact pre-existing regression witnesses retained in their owning suites.
 * Removing the named proof without updating the direction ledger is drift. */
export const structuredRegressionWitnesses:Readonly<Record<string,readonly string[]>>={
  "vscode-extension/src/extensionMutation.test.ts":[
    "#2709 registered Shorten Reference: $fixture",
    "#2709 registered Shorten Reference for a segment endpoint: $fixture",
    "#2709 registered Shorten Reference for $construction from: $fixture",
    "#2709 saved intersection line1 $fixture"
  ],
  "dslReferenceSpellingCarryInitializer.test.ts":["preserves the exact %s source and immutable carry owner","preserves %s of a numeric collection loop"],
  "dslReferenceSpellingCollectionForSource.test.ts":["preserves the collection selected by for when changing %s","keeps the same Module collection for %s (%s, %s, materialized %s)"],
  "dslReferenceSpellingGeneratedIndex.test.ts":["changes only the selected immutable index reference: %s","spells a proven root zero index in a nested loop: %s"],
  "dslReferenceSpellingImportedCallee.test.ts":["keeps the exact saved callee and authored import: $direction","does not offer the edit when the saved dependency is unavailable"],
  "dslReferenceSpellingModuleCallee.test.ts":["preserves the exact local callee and its argument: $nested $spelling"],
  "dslReferenceSpellingModuleDefault.test.ts":["keeps the declaration-site Group binding: $direction","preserves the declaration-site %s default and its formal slot"],
  "dslReferenceSpellingModuleExport.test.ts":["shortens only the selected export entry: $shorthand","does not offer an explicit mapping without a genuinely more qualified internal target"],
  "dslReferenceSpellingModuleGeometryShorthand.test.ts":["touches only the same-name point argument %s","touches only the same-name line argument %s"],
  "dslReferenceSpellingModuleRecordField.test.ts":["uses the exact closed-Module nominal Record field (instance = %s)","preserves a %s field's exact nominal Record receiver"],
  "dslReferenceSpellingModuleValueShorthand.test.ts":["keeps the exact supplied %s identity when expanding shorthand"],
  "dslReferenceSpellingOutputNumeric.test.ts":["spells only the selected formal output numeric slot %s (%s)","fails closed when the compiled placement for the selected authored site is missing"],
  "dslReferenceSpellingPalette.test.ts":["preserves compiled fill and its public slot while editing only %s"],
  "dslReferenceSpellingRecipeHeader.test.ts":["keeps the selected reverse header and composed source prefix: %s","does not offer a header edit without the selected exact root stage"],
  "dslReferenceSpellingSavedPublicLayer.test.ts":["keeps the exact saved public Layer for %s"],
  "dslReferenceSpellingTypedSite.test.ts":["spells an external const in unused record definition templates without touching self","spells only the collection base or the index in a nominal record collection field"]
};
