import { allConstructionSpecs } from "../src/dsl/dslConstructions";
import type { CadElementType } from "../src/types/geometry";

/** #2918: the authored construction inventory, not the current action
 * provider, is the independent population. A new point constructor must
 * receive an intentional disposition in every destination column. */
export const pointConversionDestinations=["coordinate","offset","polar"] as const;
export type PointConversionDestination=typeof pointConversionDestinations[number];
type PointForm={construction:string;runtime:CadElementType;valueInterface:string|null};
type DirectionDisposition=
  |{status:"migration-needed";reason:string}
  |{status:"not-applicable";reason:string}
  |{status:"proved";reason:string;evidence:string};
export type PointConversionDirectionRow=PointForm&{
  direction:Record<PointConversionDestination,DirectionDisposition>;
};
const pending=(reason:string):DirectionDisposition=>({status:"migration-needed",reason});
const na=(reason:string):DirectionDisposition=>({status:"not-applicable",reason});
const unchanged=na("Same authored construction; no conversion or Source edit is offered.");
const excluded=na("This point construction is outside the approved coordinate/offset/polar conversion family.");
const excludedDirections={coordinate:excluded,offset:excluded,polar:excluded};
const row=(construction:string,runtime:CadElementType,valueInterface:string|null,direction:PointConversionDirectionRow["direction"]):PointConversionDirectionRow=>
  ({construction,runtime,valueInterface,direction});

/** Individually authored destination dispositions. All six transformations
 * start pending; an existing partial path is not a migration receipt. */
export const pointConversionDirectionLedger:readonly PointConversionDirectionRow[]=[
  row("coordinate","freePoint","point",{coordinate:unchanged,offset:pending("Retain an existing proved common base or explicitly select a new base for an absolute coordinate."),polar:pending("Retain an existing proved base or explicitly select a new base; prove finite displacement." )}),
  row("offset","offsetPoint","point",{coordinate:pending("Keep the same base identity and write matching relative coordinate expressions."),offset:unchanged,polar:pending("Keep the same base and convert proved finite XY displacement to angle and distance.")}),
  row("polar","polarOffsetPoint","point",{coordinate:pending("Keep the same base and write relative coordinate expressions from the proved finite displacement."),offset:pending("Keep the same base and write the proved finite XY displacement."),polar:unchanged}),
  row("from","materializedPoint",null,excludedDirections),
  row("between","divisionPoint","point",excludedDirections),
  row("onLine","lineDivisionPoint","point",excludedDirections),
  row("intersection","intersectionPoint","point",excludedDirections),
  row("tangentOffset","lineTangentOffsetPoint","point",excludedDirections),
  row("bezierExtremePoint","bezierExtremePoint","point",excludedDirections),
  row("bezierBulgePoint","bezierBulgePoint","point",excludedDirections)
];

/** Final dispositions are separate from the original Stage 1 inventory.
 * A proof is issued by the registered Host matrix after every required
 * scope has passed exact Source, Rust geometry, and Undo/Redo assertions. */
export const registeredPointConversionEvidence="registered-source-six-directions";
export const completedPointConversionDirectionLedger:readonly PointConversionDirectionRow[]=pointConversionDirectionLedger.map(row=>{
  const direction={...row.direction};
  for(const to of pointConversionDestinations)if(direction[to].status==="migration-needed")
    direction[to]={status:"proved",reason:direction[to].reason,evidence:registeredPointConversionEvidence};
  return {...row,direction};
});

export const pointConversionConstructionInventory=():readonly PointForm[]=>allConstructionSpecs()
  .filter(spec=>spec.category==="point")
  .map(spec=>({construction:spec.construction,runtime:spec.elementType,valueInterface:spec.pureValueInterface??null}));

export const verifyPointConversionDirections=(
  inventory:readonly PointForm[],rows:readonly PointConversionDirectionRow[],
  receipts:ReadonlyMap<string,ReadonlySet<string>>,complete=false
)=>{
  const byConstruction=new Map(rows.map(row=>[row.construction,row]));
  if(byConstruction.size!==rows.length||new Set(inventory.map(form=>form.construction)).size!==inventory.length)
    throw Error("Duplicate point construction");
  const requiredReceipts=new Map<string,string>();
  for(const form of inventory){
    const row=byConstruction.get(form.construction);
    if(!row||row.runtime!==form.runtime||row.valueInterface!==form.valueInterface)
      throw Error("Missing/changed point construction "+form.construction);
    for(const destination of pointConversionDestinations){
      const direction=row.direction[destination],link=form.construction+"->"+destination;
      if(!direction?.reason.trim())throw Error("Missing point conversion disposition "+link);
      if(direction.status==="migration-needed"&&complete)throw Error("Unmigrated point conversion "+link);
      if(direction.status==="proved"){
        if(!receipts.get(direction.evidence)?.has(link))throw Error("Missing point conversion proof "+link);
        requiredReceipts.set(link,direction.evidence);
      }
    }
    if(Object.keys(row.direction).length!==pointConversionDestinations.length)
      throw Error("Unknown point conversion destination "+form.construction);
    byConstruction.delete(form.construction);
  }
  if(byConstruction.size)throw Error("Unknown point construction "+[...byConstruction.keys()][0]);
  for(const [evidence,links] of receipts)for(const link of links)
    if(requiredReceipts.get(link)!==evidence)throw Error("Unclaimed point conversion proof "+link);
};
