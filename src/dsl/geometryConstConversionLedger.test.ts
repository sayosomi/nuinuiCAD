import { expect,it } from "vitest";
import {
  conversionDirections,geometryConstConstructionInventory,geometryConstConversionLedger,
  geometryConstSemanticConstructionKinds,geometryConstValueExpressionKinds,verifyGeometryConstConversionLedger
} from "../../packages/nui-language/test-support/geometryConstConversionLedger";

it("#2948 independently classifies every relevant construction and immutable expression role",()=>{
  const inventory=geometryConstConstructionInventory(),ledger=geometryConstConversionLedger;
  expect(()=>verifyGeometryConstConversionLedger(inventory,ledger,new Map())).not.toThrow();
  const applicable=ledger.filter(row=>row.directions["to-const"].kind==="pending").map(row=>row.id).sort();
  expect(applicable).toEqual(inventory.filter(row=>row.pure!==null).map(row=>row.id).sort());
  expect(Object.values(geometryConstSemanticConstructionKinds).filter(id=>!id.startsWith("excluded:")).sort()).toEqual(applicable);
  expect(Object.keys(geometryConstValueExpressionKinds).sort()).toEqual(["coalesce","construction","if","match","none","reference"]);
  for(const row of ledger)for(const direction of conversionDirections)expect(row.directions[direction].kind)
    .toBe(row.pure===null?"not-applicable":"pending");
  expect(()=>verifyGeometryConstConversionLedger(inventory,ledger,new Map(),true)).toThrow("Unmigrated direction");
  expect(()=>verifyGeometryConstConversionLedger([...inventory,{id:"point.future",runtime:"future",pure:"point"}],ledger,new Map()))
    .toThrow("Unclassified or changed construction point.future");
  expect(()=>verifyGeometryConstConversionLedger(inventory,ledger.slice(1),new Map())).toThrow("Unclassified or changed construction point.coordinate");
  expect(()=>verifyGeometryConstConversionLedger(inventory,[...ledger,ledger[0]!],new Map())).toThrow("Duplicate construction");
  const falseProof=ledger.map(row=>row.id==="point.coordinate"?{...row,directions:{...row.directions,
    "to-const":{kind:"proved" as const,reason:"Unexecuted example",evidence:"missing-example"}}}:row);
  expect(()=>verifyGeometryConstConversionLedger(inventory,falseProof,new Map())).toThrow("Missing execution receipt point.coordinate/to-const");
  expect(()=>verifyGeometryConstConversionLedger(inventory,ledger,new Map([["missing-example",new Set(["point.coordinate/to-const"])]])))
    .toThrow("Unclaimed execution receipt point.coordinate/to-const");
});
