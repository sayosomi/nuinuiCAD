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
  layout: [noTarget,noTarget], place: [noTarget,noTarget], print: [noTarget,noTarget], svg: [noTarget,noTarget],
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
  primitiveOrMetadata(row)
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
  ...identifierAdditionalStructuredProofs,...identifierIndexedAndLocalProofs];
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
  ["module-argument-export",["statement.moduleInstance.argument-value","moduleArgumentField.value","statement.moduleExportBlock.target-path","exportEntryField.targetSegments"]]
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
export const stage34ConstructionReaderRows:readonly MoveReaderRole[]=moveReaderLedger.map(row=>{
  if(!fixtureRoles.has(row.id)&&!builtinRoles.has(row.id)&&!unrelatedRoles.has(row.id)&&!insideRoles.has(row.id)&&
    !structuredInboundRoles.has(row.id)&&!singleInternalRoles.has(row.id)&&!builtinDrawingRoles.has(row.id)&&!builtinNumericInboundRoles.has(row.id))return row;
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
    if(unrelatedRoles.has(row.id))dispositions[kind]["outside-to-outside"]=provedConstruction("unrelated-authored-"+kind,
      "Actual independently authored role fixture retained byte-for-byte while a separate live Module's declaration or namespace moves; canonical occurrence/dependency projection matches.");
  }
  if(insideRoles.has(row.id))dispositions.namespace["inside-to-inside"]=provedConstruction("namespace-inside",
    "Actual admitted subtree carries local drawable or scalar geometry readers unchanged, with outer same-spelled providers and two live instances.");
  if(singleInternalRoles.has(row.id))dispositions.single["inside-to-inside"]=provedConstruction("single-inside",
    "The local earlier argument reader stays in the same authored construction and preserves its evaluation identity.");
  if(structuredInboundRoles.has(row.id))dispositions.single["outside-to-inside"]=provedConstruction("structured-inbound",
    "Explicit typed, record, drawing-set, or Module argument/export reader witness; established ordered/compound refusal boundaries retained.");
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
