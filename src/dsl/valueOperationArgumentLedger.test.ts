import { expect,it } from "vitest";
import {valueOperationArgumentInventory,valueOperationArgumentLedger,verifyValueOperationArgumentLedger} from "../../packages/nui-language/test-support/valueOperationArgumentLedger";

it("#2949 separately classifies every compiler construction argument and operation role",()=>{
  const inventory=valueOperationArgumentInventory(),ledger=valueOperationArgumentLedger;
  const rootReceipts=new Map<string,Set<string>>();
  for(const row of ledger)for(const operation of ["display","step","point-drag","bezier-drag"] as const){
    const disposition=row.operations[operation];
    if(disposition.kind!=="proved"||!disposition.evidence)continue;
    const set=rootReceipts.get(disposition.evidence)??new Set<string>();set.add(row.id+"/"+operation);rootReceipts.set(disposition.evidence,set);
  }
  // Structural ledger admission independently checks root case claims. The
  // actual execution suite checks its earned role receipts.
  expect(()=>verifyValueOperationArgumentLedger(inventory,ledger,rootReceipts)).not.toThrow();
  expect(()=>verifyValueOperationArgumentLedger(inventory,ledger,rootReceipts,true)).not.toThrow();
  const pending=ledger.map((row,index)=>index===0?{...row,operations:{...row.operations,display:{kind:"pending" as const,reason:"unmigrated"}}}:row);
  expect(()=>verifyValueOperationArgumentLedger(inventory,pending,rootReceipts,true)).toThrow("Unmigrated argument role");
  expect(()=>verifyValueOperationArgumentLedger([...inventory,{...inventory[0]!,id:"point.coordinate/newArg",argument:"newArg"}],ledger,rootReceipts)).toThrow("Unclassified argument");
  expect(()=>verifyValueOperationArgumentLedger(inventory,ledger.slice(1),rootReceipts)).toThrow("Unclassified argument");
  expect(()=>verifyValueOperationArgumentLedger(inventory,[...ledger,ledger[0]!],rootReceipts)).toThrow("Duplicate argument");
  const falseProof=ledger.map((row,index)=>index===0?{...row,operations:{...row.operations,display:{kind:"proved" as const,reason:"pretend",evidence:"missing"}}}:row);
  expect(()=>verifyValueOperationArgumentLedger(inventory,falseProof,rootReceipts)).toThrow("Missing execution receipt");
  expect(()=>verifyValueOperationArgumentLedger(inventory,ledger,new Map([...rootReceipts,["pretend",new Set([ledger[0]!.id+"/display"])]]))).toThrow("Unclaimed execution receipt");
});
