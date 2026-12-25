import { expect,it } from "vitest";
import {valueOperationArgumentInventory,valueOperationArgumentLedger,verifyValueOperationArgumentLedger} from "../../packages/nui-language/test-support/valueOperationArgumentLedger";

it("#2949 separately classifies every compiler construction argument and operation role",()=>{
  const inventory=valueOperationArgumentInventory(),ledger=valueOperationArgumentLedger;
  expect(()=>verifyValueOperationArgumentLedger(inventory,ledger,new Map())).not.toThrow();
  expect(()=>verifyValueOperationArgumentLedger(inventory,ledger,new Map(),true)).toThrow("Unmigrated argument role");
  expect(()=>verifyValueOperationArgumentLedger([...inventory,{...inventory[0]!,id:"point.coordinate/newArg",argument:"newArg"}],ledger,new Map())).toThrow("Unclassified argument");
  expect(()=>verifyValueOperationArgumentLedger(inventory,ledger.slice(1),new Map())).toThrow("Unclassified argument");
  expect(()=>verifyValueOperationArgumentLedger(inventory,[...ledger,ledger[0]!],new Map())).toThrow("Duplicate argument");
  const falseProof=ledger.map((row,index)=>index===0?{...row,operations:{...row.operations,display:{kind:"proved" as const,reason:"pretend",evidence:"missing"}}}:row);
  expect(()=>verifyValueOperationArgumentLedger(inventory,falseProof,new Map())).toThrow("Missing execution receipt");
  expect(()=>verifyValueOperationArgumentLedger(inventory,ledger,new Map([["pretend",new Set([ledger[0]!.id+"/display"])]]))).toThrow("Unclaimed execution receipt");
});
