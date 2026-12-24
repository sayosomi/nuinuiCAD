import { allConstructionSpecs } from "../src/dsl/dslConstructions";
import type { DslStatement } from "../src/dsl/dslTypes";
import type { CadElement } from "../src/types/geometry";
import type { InventoryRole } from "./identifierAuthoredInventory";
import { identifierConstructionProofs } from "./identifierConstructionProofs";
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
const fixtureRoles=new Set(moveConstructionReaderFixtures.flatMap(proof=>proof.roles));
const constructionInboundRole=(row:InventoryRole)=>{
  const [kind,special]=row.shape.split("/");
  return kind==="number"||kind==="boolean"||kind==="choice"||kind==="text"||kind==="reference"||kind==="lineReference"||kind==="lineReferenceList"||
    kind==="pointReferenceList"||kind==="lineEndpointReference"||special==="intermediates";
};
const provedConstruction=(evidence:string,reason:string):Disposition=>({status:"proved",evidence,reason});
export const stage34ConstructionReaderRows:readonly MoveReaderRole[]=moveReaderLedger.map(row=>{
  if(!fixtureRoles.has(row.id))return row;
  const dispositions={single:{...row.dispositions.single},namespace:{...row.dispositions.namespace}};
  for(const kind of moveKinds){
    dispositions[kind]["inside-to-outside"]=provedConstruction("construction-outgoing-"+kind,
      "Exact independently authored construction fixtures; preserve scalar and geometry readers for admitted scopes and verify existing target refusal otherwise.");
    if(constructionInboundRole(row))dispositions[kind]["outside-to-inside"]=provedConstruction("construction-inbound-"+kind,
      "Direct receiver or numeric authored-input/evaluated-value reader; independently move every geometry receiver in each fixture, including existing scope refusals.");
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
