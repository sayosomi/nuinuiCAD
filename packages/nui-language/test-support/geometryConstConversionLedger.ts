import { allConstructionSpecs } from "../src/dsl/dslConstructions";
import type { ModuleGeometryConstructionSemantic, ModuleGeometryValueExpressionSemantic } from "../src/dsl/moduleSemanticTypes";

/** #2948: classify from the compiler's independent construction inventory.
 * A successful planner response is evidence, not a source of applicability. */
export const conversionDirections=["to-const","to-drawable"] as const;
type Direction=typeof conversionDirections[number];
type Disposition={kind:"pending";reason:string}|{kind:"not-applicable";reason:string}|{kind:"proved";reason:string;evidence:string};
type Row={id:string;runtime:string;pure:"point"|"line"|"path"|null;directions:Record<Direction,Disposition>};
const applicable=(reason:string):Disposition=>({kind:"pending",reason});
const excluded=(reason:string):Disposition=>({kind:"not-applicable",reason});
const both=(category:string,construction:string,runtime:string,pure:NonNullable<Row["pure"]>):Row=>({
  id:category+"."+construction,runtime,pure,directions:{
    "to-const":applicable("Direct authored drawable construction has an existing immutable geometry interface."),
    "to-drawable":applicable("Direct typed const construction has exactly one drawable category and immutable interface.")
  }
});
const drawableOnly=(category:string,construction:string,runtime:string,reason:string):Row=>({
  id:category+"."+construction,runtime,pure:null,directions:{"to-const":excluded(reason),"to-drawable":excluded("No corresponding direct immutable construction with this drawable representation.")}
});
export const geometryConstConversionLedger:readonly Row[]=[
  both("point","coordinate","freePoint","point"),
  drawableOnly("point","from","materializedPoint","Materialized alias is not itself an identity-free value construction."),
  both("point","offset","offsetPoint","point"),
  both("point","polar","polarOffsetPoint","point"),
  both("point","between","divisionPoint","point"),
  both("point","onLine","lineDivisionPoint","point"),
  both("point","intersection","intersectionPoint","point"),
  both("point","tangentOffset","lineTangentOffsetPoint","point"),
  both("point","bezierExtremePoint","bezierExtremePoint","point"),
  both("point","bezierBulgePoint","bezierBulgePoint","point"),
  both("line","segment","line","line"),
  drawableOnly("line","from","materializedLine","Materialized alias is not itself an identity-free value construction."),
  both("line","polar","angleLengthLine","line"),
  both("line","commonTangent","commonTangentLine","line"),
  both("line","offset","offsetLine","path"),
  both("line","join","joinedPath","path"),
  both("line","polyline","polyline","path"),
  drawableOnly("line","split","splitLine","Existing split is a drawable construction without the same explicit immutable interface."),
  drawableOnly("line","mirrorCopy","symmetricCopyLine","Existing mirror geometry is not a supported direct reversible declaration."),
  drawableOnly("path","from","materializedPath","Materialized alias is not itself an identity-free value construction."),
  both("curve","bezier","bezierCurve","path"),
  both("arc","arc","arcLine","path"),
  both("arc","through","threePointArcLine","path"),
  drawableOnly("arc","corner","cornerRadiusArcLine","Corner construction has no existing direct immutable interface.")
];
/** Exhaustive compiler semantic discriminants independent of planner behavior.
 * Separate direct construction, reference, and conditional expression roles. */
export const geometryConstSemanticConstructionKinds={
  coordinate:"point.coordinate",offsetPoint:"point.offset",polarPoint:"point.polar",between:"point.between",
  onLine:"point.onLine",intersection:"point.intersection",commonTangent:"line.commonTangent",
  tangentOffset:"point.tangentOffset",bezierExtremePoint:"point.bezierExtremePoint",bezierBulgePoint:"point.bezierBulgePoint",
  segment:"line.segment",polarLine:"line.polar",arc:"arc.arc",through:"arc.through",bezier:"curve.bezier",
  polyline:"line.polyline",offsetPath:"line.offset",joinedPath:"line.join",extractInterval:"excluded:extractInterval",
  transformCopy:"excluded:transformCopy",mirrorCopy:"excluded:mirrorCopy"
} satisfies Record<ModuleGeometryConstructionSemantic["kind"],string>;
export const geometryConstValueExpressionKinds={
  construction:"direct supported construction only",reference:"alias is outside current reversible declaration scope",
  none:"no drawable",coalesce:"conditional value, not direct construction",if:"conditional value, not direct construction",
  match:"conditional value, not direct construction"
} satisfies Record<ModuleGeometryValueExpressionSemantic["kind"],string>;
/** Final ledger is checked against receipts emitted only after actual native assertions. */
export const geometryConstRustEvidence = "rust-geometry-const-roundtrip";
export const completedGeometryConstLedger: readonly Row[] = geometryConstConversionLedger.map(row => {
  const complete = (d: Disposition): Disposition => d.kind === "pending"
    ? {kind:"proved",reason:d.reason,evidence:geometryConstRustEvidence} : d;
  return {...row,directions:{"to-const":complete(row.directions["to-const"]),"to-drawable":complete(row.directions["to-drawable"])}};
});
export const geometryConstConstructionInventory=():readonly Pick<Row,"id"|"runtime"|"pure">[]=>allConstructionSpecs()
  .filter(spec=>["point","line","path","curve","arc"].includes(spec.category))
  .map(spec=>({id:spec.category+"."+spec.construction,runtime:spec.elementType,pure:spec.pureValueInterface??null}));
export const verifyGeometryConstConversionLedger=(
  inventory:ReturnType<typeof geometryConstConstructionInventory>,
  ledger:readonly Row[],receipts:ReadonlyMap<string,ReadonlySet<string>>,complete=false
)=>{
  const remaining=new Map(ledger.map(row=>[row.id,row]));
  if(remaining.size!==ledger.length||new Set(inventory.map(row=>row.id)).size!==inventory.length)throw Error("Duplicate construction");
  const proofByLink=new Map<string,string>();
  for(const item of inventory){
    const row=remaining.get(item.id);
    if(!row||row.runtime!==item.runtime||row.pure!==item.pure)throw Error("Unclassified or changed construction "+item.id);
    for(const direction of conversionDirections){
      const disposition=row.directions[direction],link=item.id+"/"+direction;
      if(!disposition?.reason.trim())throw Error("Missing disposition "+link);
      if(disposition.kind==="pending"&&complete)throw Error("Unmigrated direction "+link);
      if(disposition.kind==="proved"){
        if(!receipts.get(disposition.evidence)?.has(link))throw Error("Missing execution receipt "+link);
        proofByLink.set(link,disposition.evidence);
      }
    }
    if(Object.keys(row.directions).length!==conversionDirections.length)throw Error("Unknown direction "+item.id);
    remaining.delete(item.id);
  }
  if(remaining.size)throw Error("Unknown construction "+[...remaining.keys()][0]);
  for(const [evidence,links] of receipts)for(const link of links)
    if(proofByLink.get(link)!==evidence)throw Error("Unclaimed execution receipt "+link);
};
