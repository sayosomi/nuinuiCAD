import { allConstructionSpecs } from "../src/dsl/dslConstructions";
import type { DslStatement } from "../src/dsl/dslTypes";
import type { CadElement } from "../src/types/geometry";
import type { InventoryRole } from "./identifierAuthoredInventory";
import { identifierConstructionProofs,identifierBuiltinProofs,identifierStructuredProofs,identifierAdditionalStructuredProofs,identifierIndexedAndLocalProofs } from "./identifierConstructionProofs";
import { registryLedger, structuredLedger } from "./identifierRoleLedgerRows";

/** #2946: moving a declaration and reading a declaration from a different
 * scope are separate responsibilities. Non-movable statements can still
 * contain an affected read. Keep both censuses independent of the planner's
 * offered candidates. */
type MoveKind = "single" | "namespace";
type Stage = 2 | 3 | 4 | 5 | 6;
type Disposition =
  | { status: "migration-needed"; stage: Stage; reason: string }
  | { status: "not-applicable"; reason: string }
  | { status: "proved"; reason: string; evidence: string }
  | { status: "known-unsupported"; issue: number; reason: string; evidence: string };
const pending = (stage: Stage, reason: string): Disposition => ({ status: "migration-needed", stage, reason });
const na = (reason: string): Disposition => ({ status: "not-applicable", reason });
const noTarget = na("Not an existing directly movable authored drawable or static namespace; reference readers remain separately classified.");
const target = pending(2,"Exact current authored owner, parent, physical range, supported scope and destination must be proved.");
const subtree = pending(2,"Exact existing static Module namespace subtree, full descendant roster, parent and supported adjacent destination must be proved.");
const leafInSubtree = pending(2,"Existing static named point/line/text descendant rules, no implicit scope, generated head, or control-flow owner.");
const existingLimited = pending(2,"Existing authored from admission is limited by its exact source owner, construction and current Module contract.");

export const statementMoveTargets = {
  version: [noTarget,noTarget], blockEnd: [noTarget,noTarget], blockElse: [noTarget,noTarget],
  element: [target,leafInSubtree], namespace: [noTarget,subtree],
  group: [na("Retired block Group; current drawing set is not an authored scope."),na("Retired block Group; current drawing set is not a subtree target.")],
  geometrySet: [noTarget,noTarget], geometrySetApply: [noTarget,noTarget],
  example: [noTarget,noTarget], moduleDefinition: [noTarget,noTarget], moduleInstance: [noTarget,noTarget],
  moduleExportBlock: [noTarget,noTarget], import: [noTarget,noTarget], fileReExport: [noTarget,noTarget],
  recordDefinition: [noTarget,noTarget], recordComputedField: [noTarget,noTarget],
  layerDeclaration: [noTarget,noTarget], modifierDefinition: [noTarget,noTarget],
  modifierProfileBlock: [noTarget,noTarget], modifierProperty: [noTarget,noTarget],
  sewing: [noTarget,noTarget], layout: [noTarget,noTarget], place: [noTarget,noTarget], print: [noTarget,noTarget], svg: [noTarget,noTarget],
  extract: [noTarget,noTarget], transformation: [noTarget,noTarget], typedDeclaration: [noTarget,noTarget], next: [noTarget,noTarget]
} satisfies Record<DslStatement["kind"],readonly [Disposition,Disposition]>;

const ordinary=[target,leafInSubtree] as const;
const ordinaryNotSubtree=[target,na("Existing namespace subtree admission does not include this authored category.") ] as const;
const materialized=[existingLimited,existingLimited] as const;
const prohibited=[noTarget,noTarget] as const;
export const runtimeMoveTargets = {
  freePoint: ordinary, offsetPoint: ordinary, polarOffsetPoint: ordinary, divisionPoint: ordinary,
  lineDivisionPoint: ordinary, lineTangentOffsetPoint: ordinary, intersectionPoint: ordinary,
  bezierExtremePoint: ordinary, bezierBulgePoint: ordinary, materializedPoint: materialized,
  line: ordinary, angleLengthLine: ordinary, commonTangentLine: ordinary, splitLine: ordinary,
  joinedPath: ordinary, offsetLine: ordinary, polyline: ordinary, symmetricCopyLine: ordinary,
  bezierCurve: ordinaryNotSubtree, arcLine: ordinaryNotSubtree, threePointArcLine: ordinaryNotSubtree,
  cornerRadiusArcLine: ordinaryNotSubtree, materializedLine: [existingLimited,noTarget],
  materializedPath: [existingLimited,noTarget], text: ordinary, image: ordinaryNotSubtree,
  edge: prohibited, extendTrim: prohibited, move: prohibited, symmetricMove: prohibited, pathReverse: prohibited,
  copyLine: prohibited, group: prohibited, moduleInstance: prohibited, conditionalGroup: prohibited, forGroup: prohibited
} satisfies Record<CadElement["type"],readonly [Disposition,Disposition]>;

/** Stage 2 completion receipts are produced by the independent admission
 * matrix, not by the planner's offered candidates. A new pending target
 * gets no passing receipt until its explicit positive/negative case runs. */
const withTargetProof=(axis:"statement"|"runtime",table:Record<string,readonly Disposition[]>)=>
  Object.fromEntries(Object.entries(table).map(([kind,rows])=>[kind,rows.map(row=>row.status==="migration-needed"?
    {status:"proved" as const,reason:row.reason,evidence:axis==="statement"?"target-admission-census":"target-admission:"+kind}:row)]));
export const stage2MoveTargetTables={statement:withTargetProof("statement",statementMoveTargets),
  runtime:withTargetProof("runtime",runtimeMoveTargets)};

type Direction = "inside-to-outside" | "outside-to-inside" | "inside-to-inside" | "outside-to-outside";
const directions = ["inside-to-outside","outside-to-inside","inside-to-inside","outside-to-outside"] as const;
const moveKinds = ["single","namespace"] as const;
export type MoveReaderRole = InventoryRole & { dispositions: Record<MoveKind,Record<Direction,Disposition>> };
const primitiveOrMetadata = (row:InventoryRole) =>
  row.id.startsWith("keyword.") || ["literal","delimiter","version-literal","metadata"].includes(row.shape);
const directionStatus = (row:InventoryRole,direction:Direction):Disposition =>
  ["typed.loopMember.geometry-owner","typed.loopMember.binder","typed.loopMember.index"].includes(row.id)
    ?na("Typed receipt, not a separately authored namespace move target: the physical scalar.referenceAccess receiver/index and binder declaration/member remain separately classified.")
    :primitiveOrMetadata(row)
    ? na("No separately resolved identifier at this literal, grammar token, or source metadata; nested expression and physical owner roles remain separately classified.")
    : pending(direction==="outside-to-outside"?4:3,
      direction==="outside-to-outside"
        ? "Recompile and prove unchanged reference identity, including capture and unedited physical occurrence."
        : "Independently classify affected lexical/binding/geometry identities, physical spans and legal qualification; preserve unsupported boundaries.");

/** The independent authored inventory is compared with the explicit shared
 * role ledger, not used to manufacture passing classifications for new roles. */
export const moveReaderLedger:readonly MoveReaderRole[] =
  [...registryLedger,...structuredLedger].map(([id,shape])=>{
    const row={id,shape};
    return {...row,dispositions:Object.fromEntries(moveKinds.map(kind=>[kind,
      Object.fromEntries(directions.map(direction=>[direction,directionStatus(row,direction)]))])) as MoveReaderRole["dispositions"]};
  });

export const verifyMoveReaderLedger = (
  inventory:readonly InventoryRole[], rows:readonly MoveReaderRole[], receipts:ReadonlyMap<string,ReadonlySet<string>>,
  complete=false
) => {
  if(new Set(inventory.map(row=>row.id)).size!==inventory.length||new Set(rows.map(row=>row.id)).size!==rows.length)
    throw Error("Duplicate move role");
  const byId=new Map(rows.map(row=>[row.id,row]));
  const expectedReceipts=new Map<string,string>();
  for(const required of inventory){
    const row=byId.get(required.id);
    if(!row||row.shape!==required.shape)throw Error("Missing/changed move reader role "+required.id);
    for(const kind of moveKinds)for(const direction of directions){
      const link=[required.id,kind,direction].join("/");
      const current=row.dispositions?.[kind]?.[direction];
      if(!current?.reason.trim())throw Error("Missing move disposition "+link);
      if(current.status==="migration-needed"&&complete)throw Error("Unmigrated move reader "+link);
      if(current.status==="proved"||current.status==="known-unsupported"){
        if(!receipts.get(current.evidence)?.has(link))throw Error("Missing exact move reader proof "+link);
        expectedReceipts.set(link,current.evidence);
      }
    }
    byId.delete(required.id);
  }
  if(byId.size)throw Error("Unknown move role "+[...byId.keys()][0]);
  for(const [evidence,links] of receipts)for(const link of links){
    if(expectedReceipts.get(link)!==evidence)throw Error("Unclaimed/mismatched move reader proof "+link);
  }
};

/** Independent authored fixture catalog, shared with the construction reader
 * tests. No query result or supported-state label generates these fixtures. */
export const moveConstructionReaderFixtures=identifierConstructionProofs.filter(proof=>
  proof.id.startsWith("construction.")&&/^(point|line|path|curve|arc|text|image) Result=/.test(proof.source));
export const moveBuiltinReaderFixtures=identifierBuiltinProofs.filter(proof=>/\b(?:P|Q|R|Edge|Cross|Curve|Circle|OtherCircle)\b/.test(proof.source));
export const moveUnrelatedReaderFixtures=[...identifierConstructionProofs,...identifierBuiltinProofs,...identifierStructuredProofs,
  ...identifierAdditionalStructuredProofs,...identifierIndexedAndLocalProofs,
  {id:"unrelated.dynamic-mirror",source:"move [Edge,Cross](from:P,to:Q,mirrorX:Flag)",roles:["argument.transformation.move.mirrorX","argument.mutation.move.mirrorX"]},
  {id:"unrelated.shorthand-local-input",base:"nui 1",source:["module Reader(){"," point A=coordinate(x:0,y:0)"," point B=coordinate(x:20,y:0)"," curve Bend=bezier(start:A,end:B,startAngle:30,startLength:5,endAngle:.startAngle,endLength:.startLength)"," export { Bend }","}","instance Other=Reader()"].join("\n"),roles:["statement.moduleExportBlock.shorthand","module.moduleElementLocalVariable"]}
];
const scalarReaderNames=/\b(?:N|Flag|S|Side|OffsetSide|CurveSide|Direction|Tangent)\b/g;
const choice=(left:string,right:string)=>`if(P#input#x+P#x==0){@${left}}else{@${right}}`;
const scalarReaderReplacements:Record<string,string>={N:"(P#input#x+P#x+2)",Flag:"(P#input#x+P#x==0)",S:'if(P#input#x+P#x==0){"abc"}else{"def"}',
  Side:choice("left","right"),OffsetSide:choice("left","right"),CurveSide:choice("convex","concave"),
  Direction:choice("counterclockwise","clockwise"),Tangent:choice("external","internal")};
export const moveConstructionScalarReaderFixtures=moveConstructionReaderFixtures.filter(proof=>/\b(?:N|Flag|S|Side|OffsetSide|CurveSide|Direction|Tangent)\b/.test(proof.source)).map(proof=>({
  ...proof,id:proof.id+".geometry-scalar",source:proof.source.replace(scalarReaderNames,name=>scalarReaderReplacements[name]!)
}));
export const builtinDrawingCases=identifierBuiltinProofs.flatMap(proof=>{
  const match=/^const Result: (number|boolean|string\??) = (.*)$/u.exec(proof.source);
  if(!match)return [];
  const [,type,expression]=match;
  const source=type==="number"?`point Result=coordinate(x:${expression},y:0)`:type==="boolean"?
    `line Result=polyline(points:[P,Q,R],closed:${expression})`:
    `text Result=label(text:${type==="string?"?`(${expression} ?? "")`:expression},anchor:P,size:3)`;
  return [{...proof,source}];
});
export const builtinNumericInbound=builtinDrawingCases.filter(row=>/\bN\b/u.test(row.source)||row.id.startsWith("builtin.string")).map(row=>({
  ...row,source:row.id.startsWith("builtin.sourceName")?row.source.replace(/\bN\b/g,"P#input#x"):
    row.id.startsWith("builtin.string")?row.source.replace(/\bSide\b/g,"if(P#x==0){Side}else{Side}"):row.source.replace(/\bN\b/g,"(P#input#x+P#x+2)")
}));
export const nonordinaryInbound=identifierConstructionProofs.filter(proof=>
  /^(mutation|generated|control|construction.transformation)\./u.test(proof.id)).flatMap(proof=>{
    const source=proof.source.replace(/\bN\b/g,"(P#input#x+P#x+2)").replace(/\bFlag\b/g,"(P#x==0)")
      .replace("mirrorX:true","mirrorX:(P#x==0)");
    const roles=[...proof.roles,...(source.startsWith("move [")?["argument.transformation.move.mirrorX","argument.mutation.move.mirrorX"]:[]),
      ...(source.startsWith("transformCopy ")?["generated.transformCopy.parts","sourcePartField.source"]:[]),
      ...(source.startsWith("extract ")?["intervalPartField.left","intervalPartField.right"]:[])];
    return [...new Set(source.match(/\b(?:P|Q|R|Edge|Cross|Curve|Circle|OtherCircle)\b/g)??[])].map(name=>({proof:{...proof,source,roles},name}));
});

export const nonordinaryInboundRoles=new Set(nonordinaryInbound.flatMap(({proof})=>proof.roles).filter(role=>
  role!=="argument.for..variable"&&role!=="statement.element.for-binder"));
export const builtinInternalCases=[...builtinNumericInbound,...builtinDrawingCases.filter(proof=>/\b(?:P|Q|R|Edge|Cross)\b/u.test(proof.source)&&
  !/(?:\bCurve\b|\bN\b|\bSide\b)/u.test(proof.source))];
export const localMatchDrawingCases=moveConstructionReaderFixtures.filter(proof=>/\b(?:N|Flag|S|Side|OffsetSide|CurveSide|Direction|Tangent)\b/u.test(proof.source)).map(proof=>{
  const predicate="(match Optional { none => false some Bound => Bound==2 })";
  const choose=(left:string,right:string)=>`if(${predicate}){@${left}}else{@${right}}`;
  const replacements:Record<string,string>={
    N:"(match Optional { none => 2 some Bound => Bound+2 })",Flag:predicate,S:`if(${predicate}){"abc"}else{"def"}`,
    Side:choose("left","right"),OffsetSide:choose("left","right"),CurveSide:choose("convex","concave"),
    Direction:choose("counterclockwise","clockwise"),Tangent:choose("external","internal")
  };
  return {...proof,source:proof.source.replace(/\b(?:N|Flag|S|Side|OffsetSide|CurveSide|Direction|Tangent)\b/g,name=>replacements[name]!)};
});

export const builtinInternalRoles=new Set(builtinInternalCases.flatMap(proof=>proof.roles));
const scalarFieldWithBinder=(row:InventoryRole)=>["number","boolean","choice","text"].includes(row.shape.split("/")[0]!)||row.shape.split("/")[1]==="intermediates";
const localMatchFixtureRoleSet=new Set(localMatchDrawingCases.flatMap(proof=>proof.roles));
const localMatchInternalBaseRoles=["typed.reference.binding","scalar.valueMatch.arm-expression","typed.valueMatch.arm-expression","matchArmField.expression",
  "module.moduleElementLocalVariable","scalar.binary.left","scalar.binary.right"] as const;
export const localMatchInternalRoleLinks=moveReaderLedger.flatMap(row=>{
  const slot=localMatchFixtureRoleSet.has(row.id)&&scalarFieldWithBinder(row);
  const base=localMatchInternalBaseRoles.some(role=>row.id===role);
  return slot||base?moveKinds.filter(move=>!(move==="single"&&["argument.curve.bezier.endAngle","argument.curve.bezier.endLength","scalar.reference.name-or-local-argument"].includes(row.id))).map(move=>({move,role:row.id})):[];
});
const localMatchLinkSet=new Set(localMatchInternalRoleLinks.map(row=>[row.role,row.move].join("/")));
const singleSelfNameRoles=new Set(["builtin.nameOf.0.0","lexical.geometry","semantic.element","semantic.source","module.moduleSource"]);
const selfInputRoles=new Set(["scalar.referenceAccess.receiver","scalar.geometryProperty.geometry-owner","typed.geometryProperty.geometry-owner"]);
export const constructionInputReceiverRoles=["scalar.referenceAccess.receiver","lexical.geometry","semantic.element",
  "semantic.source","module.moduleSource","semantic.module"] as const;
const constructionInputReceiverRoleSet=new Set<string>(constructionInputReceiverRoles);


export const localBuiltinCases=builtinDrawingCases.filter(proof=>/\bN\b/u.test(proof.source)&&!proof.id.startsWith("builtin.sourceName")||
  proof.id.startsWith("builtin.string")).map(proof=>({
  ...proof,source:proof.id.startsWith("builtin.string")?
    proof.source.replace(/\bSide\b/g,"if(match Optional { none => false some Bound => Bound==2 }){Side}else{Side}"):
    proof.source.replace(/\bN\b/g,"(match Optional { none => 2 some Bound => Bound+2 })")
}));

export const localBuiltinRoles=new Set(localBuiltinCases.flatMap(proof=>proof.roles));
export const moveInsideNamespaceFixtures=[...moveConstructionReaderFixtures,...moveConstructionScalarReaderFixtures].filter(proof=>
  /^(point|line|text) Result=/.test(proof.source)&&!proof.source.startsWith("line Result=from("));
/** Only an actual local geometry operand (or scalar expression reading the
 * local P) in the authored fixture is evidence for an internal subtree read. */
const insideRoles=new Set<string>();
for(const proof of moveInsideNamespaceFixtures)for(const role of proof.roles){
  const label=role.split(".").at(-1)!;
  const value=new RegExp(`\\b${label}\\s*:\\s*(?:\\[[^\\]]*\\]|[^,)]*)`).exec(proof.source)?.[0]??"";
  if(/\b(?:P|Q|R|Edge|Cross)\b/.test(value))insideRoles.add(role);
}
export const moveStructuredInboundReceipts=[
  ["scalar-control",["statement.typedDeclaration.initializer","scalar.geometryProperty.geometry-owner","typed.geometryProperty.geometry-owner",
    "scalar.unary.operand","scalar.binary.left","scalar.binary.right","scalar.group.expression","scalar.valueIf.condition","scalar.valueIf.then",
    "scalar.valueMatch.arm-expression","typed.unary.operand","typed.binary.left","typed.binary.right","typed.group.expression",
    "typed.valueIf.condition","typed.valueIf.then","typed.valueMatch.arm-expression","matchArmField.expression"]],
  ["record-values",["statement.typedDeclaration.initializer","scalar.geometryProperty.geometry-owner","typed.geometryProperty.geometry-owner"]],
  ["explicit-set-style-layout",["statement.geometrySet.member-reference"]],
  ["module-argument-export",["statement.moduleInstance.argument-value","moduleArgumentField.value","statement.moduleExportBlock.target-path","exportEntryField.targetSegments","exportEntryField.referenceOperand","exportEntryField.moduleBodyPath"]]
] as const;
const structuredInboundRoles=new Set<string>(moveStructuredInboundReceipts.flatMap(([,roles])=>[...roles]));
export const moveSingleInternalRoles=["argument.curve.bezier.endAngle","argument.curve.bezier.endLength","scalar.reference.name-or-local-argument"] as const;
const singleInternalRoles=new Set<string>(moveSingleInternalRoles);
const fixtureRoles=new Set(moveConstructionReaderFixtures.flatMap(proof=>proof.roles));
const builtinRoles=new Set(moveBuiltinReaderFixtures.flatMap(proof=>proof.roles));
const builtinDrawingRoles=new Set(builtinDrawingCases.flatMap(proof=>proof.roles));
const builtinNumericInboundRoles=new Set(builtinNumericInbound.flatMap(proof=>proof.roles));
const unrelatedRoles=new Set(moveUnrelatedReaderFixtures.flatMap(proof=>proof.roles));
const constructionInboundRole=(row:InventoryRole)=>{
  const [kind,special]=row.shape.split("/");
  return kind==="number"||kind==="boolean"||kind==="choice"||kind==="text"||kind==="reference"||kind==="lineReference"||kind==="lineReferenceList"||
    kind==="pointReferenceList"||kind==="lineEndpointReference"||special==="intermediates";
};
const provedConstruction=(evidence:string,reason:string):Disposition=>({status:"proved",evidence,reason});
// This census is of *reader* roles. Schema wrappers, source structure and
// retired fields do not create a second reference; their actual children
// retain their independently enumerated roles. Keep these lists exact so a
// future identifier-bearing field stays pending rather than silently exempt.
export const mixedOutboundRoles=[
  ["control",["scalar.reference.name-or-local-argument","scalar.collectionIndex.collection","scalar.collectionIndex.index",
    "scalar.geometryProperty.geometry-owner","scalar.unary.operand","scalar.binary.left","scalar.binary.right","scalar.group.expression",
    "scalar.valueIf.condition","scalar.valueIf.then","scalar.valueIf.else","scalar.valueMatch.scrutinee","scalar.valueMatch.arm-expression",
    "typed.reference.binding","typed.collectionIndex.collection","typed.collectionIndex.index","typed.geometryProperty.geometry-owner",
    "typed.unary.operand","typed.binary.left","typed.binary.right","typed.group.expression","typed.valueIf.condition",
    "typed.valueIf.then","typed.valueIf.else","typed.valueMatch.scrutinee","typed.valueMatch.arm-expression",
    "lexical.geometry","lexical.namespace","lexical.typedDeclaration","semantic.typed","semantic.element","semantic.source","module.moduleSource",
    "matchArmField.expression"]],
  ["record",["scalar.referenceAccess.receiver","scalar.referenceAccess.member","scalar.optionalMember.receiver","scalar.optionalMember.member",
    "typed.optionalMember.receiver","typed.optionalMember.member","lexical.recordValue","semantic.recordValue","semantic.recordField"]],
  ["public",["lexical.moduleInstance","semantic.module","module.moduleInstance","module.moduleExportSlot"]],
  ["point-offset",["scalar.pointOffset.point","scalar.pointOffset.dx","scalar.pointOffset.dy"]],
  ["generated",["lexical.extract"]],
  ["indexed-drawing",["scalar.geometryProperty.index","typed.geometryProperty.index"]],
  ["indexed-record-drawing",["scalar.referenceAccess.index","scalar.recordFieldCollectionIndex.receiver","scalar.recordFieldCollectionIndex.field","scalar.recordFieldCollectionIndex.index"]],
  ["style-layer",["statement.element.style","statement.element.layer","lexical.style","lexical.layer","semantic.modifier"]]
] as const;
const mixedOutRoleSet=new Set<string>(mixedOutboundRoles.flatMap(([,roles])=>[...roles]));
export const savedUnrelatedGraphRoles=[
  "statement.import.file-path","statement.fileReExport.import-alias","statement.fileReExport.exported-name","lexical.import",
  "statement.moduleInstance.argument-label","moduleArgumentField.label","module.moduleParameter"
] as const;
const savedUnrelatedGraphRoleSet=new Set<string>(savedUnrelatedGraphRoles);
export const namespaceExternalReaderRoles=[
  ["explicit",["statement.geometrySet.member-reference"]],
  ["wildcard",["statement.geometrySet.namespace-wildcard","lexical.namespace"]],
  ["export",["statement.moduleExportBlock.target-path","exportEntryField.targetSegments","exportEntryField.referenceOperand","exportEntryField.moduleBodyPath"]],
  ["instance",["statement.moduleInstance.argument-value","moduleArgumentField.value"]]
] as const;
const namespaceExternalReaderRoleSet=new Set<string>(namespaceExternalReaderRoles.flatMap(([,roles])=>[...roles]));

const nonReaderMetadata=new Set([
  "common.id","common.parent","common.branch","special.id","special.parent","special.branch",
  "parameterKind.number","parameterKind.boolean","parameterKind.choice","parameterKind.text","parameterKind.reference",
  "parameterKind.lineReference","parameterKind.lineReferenceList","parameterKind.pointReferenceList","parameterKind.lineEndpointReference",
  "special.intermediates","special.points",
  "statement.example.body","statement.namespace.body","statement.moduleDefinition.body","statement.moduleExportBlock.direct-const","statement.modifierProperty.property-name",
  "lexical.conditionalGroup","lexical.forGroup","statement.element.generated-member",
  "statement.element.argument","statement.transformation.argument","statement.layout.placement",
  "statement.moduleDefinition.parameter","statement.recordDefinition.field","statement.recordDefinition.computed-field",
  "statement.modifierDefinition.property","statement.modifierProfileBlock.property","moduleParameterField.type","moduleParameterField.valueType",
  "recordField.type","carryField.typeText","carryField.valueType","instanceOptionField.name","modifierPropertyField.key",
  "scalar.valueMatch.binder","typed.valueMatch.binder","matchArmField.binder","matchArmField.label",
  "scalar.valueMatch.choice-label","typed.valueMatch.choice-label","scalar.unresolvedChoiceLiteral.choice-option","typed.choiceLiteral.choice-option",
  "scalar.call.named-label","typed.call.parameter","namedArgField.name","positionalArgField.expression","namedArgField.expression",
  "scalar.call.argument","typed.call.argument","scalar.referenceAccess.property","scalar.geometryProperty.property","typed.geometryProperty.property",
  "scalar.call.callee","typed.call.callee"
]);
const retiredReaderFields=new Set([
  "argument.transformation.edge.enabled","argument.transformation.extend.enabled","argument.transformation.move.enabled",
  "argument.transformation.mirrorMove.enabled","argument.transformation.reverse.enabled","common.enabled","common.visible",
  "generated.extract.enabled","generated.extract.visible","generated.transformCopy.enabled","generated.transformCopy.visible",
  "statement.group.name","statement.group.layer","statement.group.style","lexical.group",
  "statement.print.style-profile","statement.svg.style-profile","statement.modifierProfileBlock.profile-name","statement.transformation.stage-name",
  "scalar.geometryProperty.stage","typed.geometryProperty.stage","semantic.transformationStage",
  "statement.moduleInstance.option-value","instanceOptionField.value",
  "statement.layerDeclaration.configured-layer","statement.layerDeclaration.visibility","statement.print.scale","statement.svg.scale"
]);
const separateDeclarationRoles=new Set([
  "statement.sewing.name", "statement.sewing.panel-member", "lexical.sewing",
  "statement.namespace.name","statement.geometrySet.name","statement.layerDeclaration.name","statement.layout.name","statement.print.name",
  "statement.svg.name","statement.import.alias","statement.moduleDefinition.name","statement.recordDefinition.name","statement.recordComputedField.name",
  "statement.modifierDefinition.name","statement.moduleInstance.name","statement.extract.name","statement.extract.member-name",
  "statement.element.name","statement.element.for-binder","statement.typedDeclaration.name","statement.typedDeclaration.choice-option",
  "moduleParameterField.name","moduleParameterField.choiceOptionSpans","recordField.name","recordField.choiceOptionSpans",
  "argument.for..variable","statement.moduleExportBlock.public-name",
  "exportEntryField.name","intervalPartField.name","sourcePartField.name","carryField.name","carryField.choiceOptionSpans"
]);
const forbiddenInsideRole=(id:string)=>
  /^(argument\.(transformation|mutation|if|for)\.|generated\.|moduleParameterField\.|recordField\.|moduleArgumentField\.|exportEntryField\.|intervalPartField\.|sourcePartField\.|carryField\.|instanceOptionField\.|modifierPropertyField\.)/u.test(id)||
  id.startsWith("statement.")&&!id.startsWith("statement.element.")&&!id.startsWith("statement.namespace.");
// Moving a drawable (or the currently admitted drawable-only namespace
// subtree) cannot relocate the declaration of these other typed names.
// References inside the containing expression are independently classified.
const outsideCannotTargetMovedDrawable=new Set([
  "lexical.import","lexical.layer","lexical.style","lexical.moduleDefinition","lexical.moduleInstance","lexical.recordDefinition",
  "lexical.recordValue","lexical.extract","lexical.geometrySet","lexical.conditionalGroup","lexical.forGroup","lexical.carry","lexical.typedDeclaration",
  "lexical.layout","lexical.print","lexical.svg","semantic.typed","semantic.recordType","semantic.recordValue","semantic.recordField",
  "semantic.modifier","module.moduleDefinition","module.moduleParameter","module.moduleInstance","module.moduleExportSlot",
  "module.moduleElementLocalVariable","module.moduleIteration","module.documentBinding",
  "statement.geometrySetApply.target","statement.geometrySetApply.layer-reference","statement.geometrySetApply.style-reference",
  "statement.layerDeclaration.configured-layer","statement.layerDeclaration.public-layer","statement.print.layout","statement.print.layers",
  "statement.print.style-profile","statement.svg.layout","statement.svg.layers","statement.svg.style-profile",
  "statement.import.file-path","statement.fileReExport.import-alias","statement.fileReExport.exported-name",
  "statement.modifierProfileBlock.profile-name","statement.modifierProperty.property-name","statement.moduleInstance.callee",
  "statement.moduleInstance.argument-label","statement.extract.layer","statement.extract.style","statement.element.style","statement.element.layer",
  "statement.place.group-reference","statement.typedDeclaration.type","statement.next.carry-target","statement.moduleExportBlock.layer-slot",
  "moduleParameterField.instanceViewReference","moduleParameterField.recordTypeReference","moduleArgumentField.label",
  "intervalPartField.modifierNames","intervalPartField.layerReference","sourcePartField.modifierNames","sourcePartField.layerReference",
  "scalar.collectionIndex.collection","typed.collectionIndex.collection","scalar.recordFieldCollectionIndex.receiver",
  "scalar.recordFieldCollectionIndex.field","scalar.optionalMember.receiver","scalar.optionalMember.member",
  "typed.optionalMember.receiver","typed.optionalMember.member",
  "scalar.referenceAccess.property"
]);
export const complexInboundRoleLinks=[
  ["indexed-array",["scalar.collectionIndex.index","typed.collectionIndex.index"]],
  ["indexed-record",["scalar.referenceAccess.index","scalar.recordFieldCollectionIndex.index"]],
  ["indexed-geometry",["scalar.geometryProperty.index","typed.geometryProperty.index"]],
  ["point-offset",["scalar.pointOffset.point"]],
  ["point-offset-direct-property-invalid",["scalar.pointOffset.dx","scalar.pointOffset.dy"]],
  ["control",["scalar.valueIf.else","typed.valueIf.else"]],
  ["match-provenance",["scalar.valueMatch.scrutinee","typed.valueMatch.scrutinee"]],
  ["collection-for",["statement.element.for-source"]],
  ["carry",["statement.element.carry","statement.next.expression","carryField.initializer"]]
] as const;
const complexInboundRoleSet=new Set<string>(complexInboundRoleLinks.flatMap(([,roles])=>[...roles]));
export const internalComplexRoleLinks=["scalar.unary.operand","scalar.group.expression","scalar.valueIf.condition","scalar.valueIf.then","scalar.valueIf.else",
  "typed.unary.operand","typed.group.expression","typed.valueIf.condition","typed.valueIf.then","typed.valueIf.else","typed.binary.left","typed.binary.right","semantic.module"] as const;
const internalComplexRoleSet=new Set<string>(internalComplexRoleLinks);
export const internalIndexesRoles=["scalar.referenceAccess.index","scalar.collectionIndex.index","typed.collectionIndex.index"] as const;
export const namespaceIndexRoles=["scalar.referenceAccess.index","scalar.recordFieldCollectionIndex.index","scalar.geometryProperty.index","typed.geometryProperty.index","lexical.namespace"] as const;
export const internalMatchScrutineeRoles=["scalar.valueMatch.scrutinee","typed.valueMatch.scrutinee"] as const;
export const internalExtraNamespaceRoles=["builtin.tangentAngle.0.0","builtin.tangentAngle.0.1","scalar.pointOffset.point"] as const;
export const declarativeInboundRoles=[["record-default",["recordField.defaultInitializer"]],["record-computed",["statement.recordComputedField.initializer"]],
  ["modifier-property",["statement.modifierProperty.property-expression","modifierPropertyField.value"]]] as const;
const declarativeRoleSet=new Set<string>(declarativeInboundRoles.flatMap(([,roles])=>[...roles]));
export const singleSelfInputIndexRoles=["scalar.recordFieldCollectionIndex.index","scalar.geometryProperty.index","typed.geometryProperty.index"] as const;

const internalNamespaceIdentityRoles=["lexical.geometry","semantic.element","semantic.source","module.moduleSource","scalar.reference.name-or-local-argument"] as const;
export { internalNamespaceIdentityRoles };
const internalNamespaceIdentityRoleSet=new Set<string>(internalNamespaceIdentityRoles);
const classifyPendingDirection=(row:InventoryRole,kind:MoveKind,direction:Direction):Disposition|undefined=>{
  if(row.id==="statement.sewing.sewing-argument" && direction==="outside-to-inside")
    return {status:"known-unsupported",issue:3325,evidence:"sewing-move",reason:"Sewing references have no automatic requalification yet. Refuse moves of their receivers."};
  if(row.id==="statement.sewing.sewing-argument" && direction==="outside-to-outside")
    return {status:"proved",evidence:"sewing-move",reason:"Unrelated panel references survive moves of other drawables or groups."};
  if(retiredReaderFields.has(row.id))return na("Retired block/visibility form in current nui 1; no live separately resolved reference.");
  if(nonReaderMetadata.has(row.id))return na("Schema or structural container, not an independent reader; the nested authored operands and statement roster have their own roles.");
  if(separateDeclarationRoles.has(row.id))return na("Declaration name rather than a reader; exact declaration/parent and unedited identity are covered by the separately checked target roster and candidate bijection.");
  if(row.id==="argument.text.label.anchorPosition")return na("Current label anchor position accepts authored choice literals, not a separately resolved drawing/scalar reference.");
  if(direction==="outside-to-inside"&&kind==="namespace"&&["statement.moduleExportBlock.shorthand","statement.place.placement-expression"].includes(row.id))
    return na("An externally authored Module shorthand has only a simple public/backing name; a private namespace child requires an explicit target path. Root output placement cannot directly read a private Module drawing; the public slot is separately classified.");
  if((direction==="outside-to-inside"||direction==="inside-to-inside")&&row.id==="scalar.referenceAccess.member")
    return na("The raw dot member role is a Record field, public instance slot or generated part; it cannot itself name an ordinary movable drawing or a carried namespace. Geometry #input#x and #x use geometry postfixes, whose receiver/property identities have separate proofs.");
  if(direction==="outside-to-inside"&&["scalar.reference.name-or-local-argument","typed.reference.binding"].includes(row.id))
    return na("A plain scalar binding or local argument is not a movable drawing; authored construction-input and evaluated geometry properties use distinct receiver/property identities, proved separately.");
  if(direction==="outside-to-inside"&&(outsideCannotTargetMovedDrawable.has(row.id)||
    kind==="single"&&(row.id==="lexical.namespace"||row.id==="statement.geometrySet.namespace-wildcard")))
    return na("This independently resolved identity belongs to a declaration category not relocatable by this move, or is a namespace-only selector. Any geometry operand inside the field is classified separately.");

  if(direction==="inside-to-inside"){
    if(kind==="single"&&row.id==="scalar.pointOffset.point")return na("A single ordinary drawable cannot use its own evaluated point as its offset base without a cycle; internal namespace reads are separate.");
    if(["scalar.pointOffset.dx","scalar.pointOffset.dy"].includes(row.id))return na("Inline point-offset pair supports scalar names, not direct evaluated geometry property expressions (independent invalid-source-reference witness). Local named scalar declarations are excluded from the carried drawing-only subtree.");
    if(outsideCannotTargetMovedDrawable.has(row.id)||["statement.element.style","statement.element.layer",
      "module.moduleParameter","module.moduleDefinition","lexical.import","lexical.typedDeclaration","semantic.typed",
      "statement.element.generated-member","statement.element.for-source","statement.element.carry"].includes(row.id))
      return na("Its resolved declaration is outside the currently admitted moved drawable(s); only local expression binders/slots, drawable identities and carried namespaces are internal.");
    if(row.id.startsWith("argument.")){
      const [type,special]=row.shape.split("/");
      if(kind==="single"&&["reference","lineReference","lineReferenceList","pointReferenceList","lineEndpointReference"].includes(type!)&&special!=="intermediates")
        return na("A single drawable's direct geometry operand must refer to a different valid geometry; a direct self geometry dependency is a cycle. Self name/input and local scalar children are separately covered.");
      if(kind==="namespace"&&/^argument\.(curve|arc|image)\./u.test(row.id))
        return na("Current static movable namespace excludes curve/arc/image declarations, including their own arguments; Stage 2 verifies this boundary.");
      if(kind==="namespace"&&["argument.line.from.source","argument.path.from.source","argument.line.commonTangent.first",
        "argument.line.commonTangent.second","argument.point.bezierExtremePoint.source","argument.point.bezierBulgePoint.source"].includes(row.id))
        return na("Current static subtree cannot carry the required ordinary curve/arc/from-path provider or this from declaration; valid external reads are separately checked.");
    }
    if(kind==="single"&&row.id.startsWith("builtin.")&&["point","line","path","geometryEndpoint"].includes(row.shape))
      return na("A geometry-measuring builtin cannot consume the same drawable's own evaluated geometry without a cycle; nameOf and authored input provenance have separate proofs.");
    if(kind==="single"&&["lexical.namespace","semantic.transformationStage","scalar.geometryProperty.stage","typed.geometryProperty.stage"].includes(row.id))
      return na("A single drawable owns neither the surrounding namespace nor an independently authored transformation checkpoint.");
    if(kind==="namespace"&&["semantic.transformationStage","scalar.geometryProperty.stage","typed.geometryProperty.stage"].includes(row.id))
      return na("The existing movable namespace excludes transformation declarations; stage readers can only point outside it.");
  }
  if(direction==="inside-to-outside"||direction==="inside-to-inside"){
    if(direction==="inside-to-outside"&&["module.moduleElementLocalVariable","module.moduleIteration"].includes(row.id))
      return na("A local construction-argument binding is internal to the same drawing; an iteration binder can only be used in its excluded control-flow frame.");
    if(["lexical.moduleDefinition","module.moduleDefinition","lexical.recordDefinition","semantic.recordType","lexical.geometrySet","lexical.layout","lexical.print","lexical.svg"].includes(row.id))
      return na("Nominal Module/Record constructors, drawing-set and output-product selectors belong to separately authored instance, typed or product statements, not the admitted drawable's scalar/geometry inputs. Their value and public-slot readers are classified separately.");
    if(["statement.element.for-source","statement.element.carry"].includes(row.id))
      return na("The admitted move owns ordinary drawable declarations rather than the control-flow producer; for source and carry belong to an unadmitted statement.");
    if(forbiddenInsideRole(row.id))return na("This reader belongs to a statement/owner not admitted inside a moved ordinary drawable or existing static Module namespace; Stage 2 independently verifies the exclusion.");
    if(kind==="single"&&row.id.startsWith("statement.namespace."))return na("A single drawable cannot contain an authored namespace declaration.");
  }
  return undefined;
};

export const stage34ConstructionReaderRows:readonly MoveReaderRole[]=moveReaderLedger.map(row=>{
  const dispositions={single:{...row.dispositions.single},namespace:{...row.dispositions.namespace}};
  for(const kind of moveKinds){
    if(fixtureRoles.has(row.id)){
      dispositions[kind]["inside-to-outside"]=provedConstruction("construction-outgoing-"+kind,
        "Exact independently authored construction fixtures; preserve scalar and geometry readers for admitted scopes and verify existing target refusal otherwise.");
      if(constructionInboundRole(row))dispositions[kind]["outside-to-inside"]=provedConstruction("construction-inbound-"+kind,
        "Direct receiver or numeric authored-input/evaluated-value reader; independently move every geometry receiver in each fixture, including existing scope refusals.");
    }
    if(builtinRoles.has(row.id))dispositions[kind]["outside-to-inside"]=provedConstruction("builtin-inbound-"+kind,
      "Move each independently authored geometry builtin receiver, preserve call argument and endpoint roles, and verify static subtree exclusions.");
    if(builtinDrawingRoles.has(row.id))dispositions[kind]["inside-to-outside"]=provedConstruction("builtin-drawing-out-"+kind,
      "Each signature in an authored drawing, including name/provenance queries; exact single and static namespace requalification.");
    if(builtinNumericInboundRoles.has(row.id))dispositions[kind]["outside-to-inside"]=provedConstruction("builtin-numeric-in-"+kind,
      "Each numeric/provenance/choice consumer of the moved point, using the independently authored input/evaluated property or conditional reader.");
    if(nonordinaryInboundRoles.has(row.id))dispositions[kind]["outside-to-inside"]=provedConstruction("nonordinary-in-"+kind,
      "Existing nonordinary consumer references are explicitly exercised; refuse the unadmitted rewrite, preserving the existing single Module extract whole-source success.");
    if(constructionInputReceiverRoleSet.has(row.id))dispositions[kind]["outside-to-inside"]=provedConstruction("construction-input-receiver-"+kind,
      "Actual qualified authored-input and evaluated-property readers of the moved P, including root and multiple Module runtime occurrences; exact receiver and slot identities retained.");
    if(complexInboundRoleSet.has(row.id))dispositions[kind]["outside-to-inside"]=provedConstruction("complex-in-"+kind,
      "Explicit independent index, point offset, control or carry consumer; verify exact requalification or existing compiler/move refusal.");
    if(mixedOutRoleSet.has(row.id))dispositions[kind]["inside-to-outside"]=provedConstruction("mixed-out-"+kind,
      "Actual moved typed control/collection, record, public Module or Style/Layer readers with independently specified output and identical compiler owner proofs.");
    if(unrelatedRoles.has(row.id))dispositions[kind]["outside-to-outside"]=provedConstruction("unrelated-authored-"+kind,
      "Actual independently authored role fixture retained byte-for-byte while a separate live Module's declaration or namespace moves; canonical occurrence/dependency projection matches.");
    if(savedUnrelatedGraphRoleSet.has(row.id))dispositions[kind]["outside-to-outside"]=provedConstruction("saved-unrelated-"+kind,
      "Actual saved dependency, public re-export, and Module argument binding remain byte-identical with the same saved artifact during the move.");
  }
  if(insideRoles.has(row.id))dispositions.namespace["inside-to-inside"]=provedConstruction("namespace-inside",
    "Actual admitted subtree carries local drawable or scalar geometry readers unchanged, with outer same-spelled providers and two live instances.");
  if(builtinInternalRoles.has(row.id))dispositions.namespace["inside-to-inside"]=provedConstruction("builtin-internal",
    "Builtin reads actual local geometry/inputs of the moved namespace; the controlled subtree carries these sources without capturing outside declarations.");
  for(const move of moveKinds)if(localMatchLinkSet.has([row.id,move].join("/")))
    dispositions[move]["inside-to-inside"]=provedConstruction("local-match-"+move,
      "Actual local argument or match-bound reader stays inside the moved drawing; preserve its typed dependency and authored expression. Static subtree exclusions are explicit.");
  if(singleSelfNameRoles.has(row.id))dispositions.single["inside-to-inside"]=provedConstruction("single-self-name",
    "Static nameOf(self) reads the drawing's own declaration without an evaluation cycle; root and Module single moves preserve it.");
  if(localBuiltinRoles.has(row.id))dispositions.single["inside-to-inside"]=provedConstruction("single-builtin-local-binder",
    "Actual numeric or choice builtin argument includes an internal optional match binder; its identity and evaluation survive the moved drawing.");
  if(row.id==="builtin.sourceName.0.0")dispositions.single["inside-to-inside"]=provedConstruction("single-self-provenance",
    "Root and Module self-authored-input provenance remains bound after a namespace move.");
  if(selfInputRoles.has(row.id))dispositions.single["inside-to-inside"]=provedConstruction("single-self-input",
    "Root and Module drawing's own explicitly authored numeric-input read remains distinct from an evaluated self dependency.");
  if(selfInputRoles.has(row.id))dispositions.namespace["inside-to-inside"]=provedConstruction("namespace-builtin-geometry",
    "An internal point's authored and evaluated properties are independently read in numeric builtin arguments within a moved subtree.");
  if(row.id==="module.moduleParameter")for(const move of moveKinds)
    dispositions[move]["inside-to-outside"]=provedConstruction("local-match-parameter-"+move,
      "Actual optional Module argument read in a match stays bound when the drawing or subtree moves.");
  if(row.id==="module.documentBinding")for(const kind of moveKinds)
    dispositions[kind]["inside-to-outside"]=kind==="single"?provedConstruction("root-document-binding","Root numeric construction references resolve to current document binding; independently qualified moved drawing fixture."):
      na("Current movable namespace subtree is Module-only; root scalar capture inside Module is disallowed, Module-local bindings are independently classified.");
  if(singleInternalRoles.has(row.id))dispositions.single["inside-to-inside"]=provedConstruction("single-inside",
    "The local earlier argument reader stays in the same authored construction and preserves its evaluation identity.");
  if(structuredInboundRoles.has(row.id))dispositions.single["outside-to-inside"]=provedConstruction("structured-inbound",
    "Explicit typed, record, drawing-set, or Module argument/export reader witness; established ordered/compound refusal boundaries retained.");
  if(structuredInboundRoles.has(row.id)&&moveStructuredInboundReceipts.slice(0,2).some(([,roles])=>roles.some(role=>role===row.id)))
    dispositions.namespace["outside-to-inside"]=provedConstruction("structured-namespace-inbound",
      "External typed/control and record readers of a moved namespace point keep exact identities after requalification.");
  if(namespaceExternalReaderRoleSet.has(row.id))dispositions.namespace["outside-to-inside"]=provedConstruction("namespace-external",
    "Explicit/wildcard selection keeps the exact existing ordered membership, while unadmitted nested Module export/argument rewrite refuses without edit.");
  for(const kind of moveKinds)if(internalComplexRoleSet.has(row.id)&&dispositions[kind]["inside-to-inside"].status==="migration-needed")
    dispositions[kind]["inside-to-inside"]=provedConstruction("internal-complex-"+kind,"Exact self-input or internal point reader in conditional and grouped unary/binary expressions, kept with the moved construct.");
  if(internalNamespaceIdentityRoleSet.has(row.id)&&dispositions.namespace["inside-to-inside"].status==="migration-needed")
    dispositions.namespace["inside-to-inside"]=provedConstruction("internal-complex-namespace","Actual carried geometry declarations and local bound values retain their compiler identities.");
  if(row.id==="statement.place.placement-expression")dispositions.single["outside-to-inside"]=provedConstruction("root-layout-inbound","Existing output placement reader requires an unadmitted rewrite; Source unchanged.");
  if(row.id==="statement.moduleExportBlock.shorthand")dispositions.single["outside-to-inside"]=provedConstruction("export-shorthand-inbound","Existing Module shorthand public slot refuses an unadmitted requalification; Source unchanged.");
  if(row.id==="lexical.import")for(const kind of moveKinds)
    dispositions[kind]["inside-to-outside"]=provedConstruction("direct-saved-scalar-no-admission","Direct saved exported scalar is not currently a legal numeric drawing operand (root and Module compiler no-admission); imported Module public value through local instance is separately proved.");
  if(row.id==="lexical.carry"){
    dispositions.single["inside-to-outside"]=provedConstruction("carry-provider-single","Distinct carry-slot identity requalifies the unqualified scalar carry to its original namespace.");
    dispositions.namespace["inside-to-outside"]=provedConstruction("carry-provider-namespace","Already qualified external carry provider remains identical when its reader namespace moves. Required requalification through shadowed carry preserves the original slot (#3035).");
  }
  if(declarativeRoleSet.has(row.id))for(const kind of moveKinds)
    dispositions[kind]["outside-to-inside"]=provedConstruction("declarative-in-"+kind,"Actual root or Module-private Style paint reader and Record declaration default/computed forms: preserve existing refusal for unadmitted rewrite or compiler admission failure.");
  if(row.id==="moduleParameterField.defaultValue")for(const kind of moveKinds)
    dispositions[kind]["outside-to-inside"]=provedConstruction("nested-module-default-no-admission","Nested Module default reading outer geometry is precisely diagnosed without a compiler exception. Source move remains unadmitted.");
  if(internalIndexesRoles.some(role=>row.id===role))for(const kind of moveKinds)
    dispositions[kind]["inside-to-inside"]=provedConstruction("internal-indexes-"+kind,"Local numeric match binder or carried point property appears as the actual collection index and remains bound.");
  if(namespaceIndexRoles.some(role=>row.id===role))
    dispositions.namespace["inside-to-inside"]=provedConstruction("internal-indexes-namespace","Actual nested namespace qualifier and carried point property used as record and generated geometry indices; identities preserved.");
  if(singleSelfInputIndexRoles.some(role=>row.id===role))
    dispositions.single["inside-to-inside"]=provedConstruction("single-self-input-index","Actual independently indexed Record/geometry reads preserve self-input and local match binder identity. Undefined index operands remain independently refused.");
  if(internalMatchScrutineeRoles.some(role=>row.id===role))for(const kind of moveKinds)
    dispositions[kind]["inside-to-inside"]=provedConstruction("internal-match-scrutinee-"+kind,"Optional match scrutinee directly reads the moved drawing's own or carried authored input via sourceName.");
  if(internalExtraNamespaceRoles.some(role=>row.id===role))
    dispositions.namespace["inside-to-inside"]=provedConstruction("internal-extra-namespace","Carried straight path and point serve as tangentAngle operands; the inline point-offset base is the carried point.");
  for(const kind of moveKinds)for(const direction of directions)
    if(dispositions[kind][direction].status==="migration-needed"){
      const classification=classifyPendingDirection(row,kind,direction);
      if(classification)dispositions[kind][direction]=classification;
    }
  return {...row,dispositions};
});

/** The compiler's construction registry and independently authored statement
 * position inventory supply the target census. Non-construction runtime
 * containers/drafts are explicit and the typed disposition map is exhaustive. */
export const requiredMoveTargetKinds=(inventory:readonly InventoryRole[])=>({
  statement:[...new Set(inventory.filter(row=>row.id.startsWith("statement.")).map(row=>row.id.split(".")[1]!))],
  runtime:[...new Set([...allConstructionSpecs().map(spec=>spec.elementType),"group","moduleInstance","copyLine"])]
});
export const verifyMoveTargetLedger=(
  inventory:readonly InventoryRole[],
  tables:{statement:Record<string,readonly Disposition[]>;runtime:Record<string,readonly Disposition[]>},
  receipts:ReadonlyMap<string,ReadonlySet<string>>, complete=false
)=>{
  const required=requiredMoveTargetKinds(inventory);
  const expectedReceipts=new Map<string,string>();
  for(const axis of ["statement","runtime"] as const){
    const current=tables[axis];
    for(const key of required[axis]){
      const row=current[key];
      if(!row||row.length!==2)throw Error("Missing move target "+axis+"."+key);
      for(const [index,kind] of moveKinds.entries()){
        const status=row[index]!,link=["target",axis,key,kind].join("/");
        if(!status?.reason.trim())throw Error("Missing move target disposition "+link);
        if(complete&&status.status==="migration-needed")throw Error("Unmigrated move target "+link);
        if(status.status==="proved"||status.status==="known-unsupported"){
          if(!receipts.get(status.evidence)?.has(link))throw Error("Missing exact move target proof "+link);
          expectedReceipts.set(link,status.evidence);
        }
      }
    }
    const requiredKeys=new Set<string>(required[axis]);
    const unknown=Object.keys(current).filter(key=>!requiredKeys.has(key));
    if(unknown.length)throw Error("Unknown move target "+axis+"."+unknown[0]);
  }
  for(const [evidence,links] of receipts)for(const link of links){
    if(expectedReceipts.get(link)!==evidence)throw Error("Unclaimed/mismatched move target proof "+link);
  }
};
