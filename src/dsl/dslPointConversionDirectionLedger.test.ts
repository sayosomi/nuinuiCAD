import { expect,it } from "vitest";
import { pointConversionConstructionInventory,pointConversionDestinations,pointConversionDirectionLedger,verifyPointConversionDirections } from "../../packages/nui-language/test-support/pointConversionDirectionLedger";

it("#2918 independently classifies every point construction and all six directed conversions",()=>{
  const inventory=pointConversionConstructionInventory(),rows=pointConversionDirectionLedger;
  expect(()=>verifyPointConversionDirections(inventory,rows,new Map())).not.toThrow();
  expect(rows.flatMap(row=>pointConversionDestinations.filter(to=>row.direction[to].status==="migration-needed").map(to=>row.construction+"->"+to)).sort()).toEqual([
    "coordinate->offset","coordinate->polar","offset->coordinate","offset->polar","polar->coordinate","polar->offset"
  ]);
  expect(()=>verifyPointConversionDirections(inventory,rows,new Map(),true)).toThrow("Unmigrated point conversion");
  expect(()=>verifyPointConversionDirections(inventory,[...rows,rows[0]!],new Map())).toThrow("Duplicate point construction");
  expect(()=>verifyPointConversionDirections(inventory,rows.filter(row=>row.construction!=="from"),new Map())).toThrow("Missing/changed point construction from");
  expect(()=>verifyPointConversionDirections([...inventory,{construction:"futurePoint",runtime:"freePoint",valueInterface:"point"}],rows,new Map()))
    .toThrow("Missing/changed point construction futurePoint");
  const pretend=rows.map(row=>row.construction==="coordinate"?{...row,direction:{...row.direction,
    polar:{status:"proved" as const,reason:"No actual test",evidence:"unexecuted"}}}:row);
  expect(()=>verifyPointConversionDirections(inventory,pretend,new Map())).toThrow("Missing point conversion proof coordinate->polar");
  expect(()=>verifyPointConversionDirections(inventory,rows,new Map([["unexecuted",new Set(["coordinate->polar"])]])))
    .toThrow("Unclaimed point conversion proof coordinate->polar");
});
