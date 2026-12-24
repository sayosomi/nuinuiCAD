import { expect,it } from "vitest";
import { authoredInventory } from "../../packages/nui-language/test-support/identifierAuthoredInventory";
import { moveReaderLedger,verifyMoveReaderLedger,statementMoveTargets,runtimeMoveTargets } from "../../packages/nui-language/test-support/moveNamespaceRoleLedger";

it("#2946 independently classifies declaration targets and reference impact in both move forms",()=>{
  const inventory=authoredInventory();
  expect(()=>verifyMoveReaderLedger(inventory,moveReaderLedger,new Map())).not.toThrow();
  // Classification is intentionally not the final migration claim.
  expect(()=>verifyMoveReaderLedger(inventory,moveReaderLedger,new Map(),true)).toThrow("Unmigrated move reader");
  expect(()=>verifyMoveReaderLedger([...inventory,{id:"future.typed.reader",shape:"reference"}],moveReaderLedger,new Map())).toThrow("Missing/changed move reader role");
  expect(()=>verifyMoveReaderLedger(inventory,moveReaderLedger.slice(1),new Map())).toThrow("Missing/changed move reader role");
  expect(()=>verifyMoveReaderLedger(inventory,[...moveReaderLedger,moveReaderLedger[0]!],new Map())).toThrow("Duplicate move role");
  const example=moveReaderLedger.find(row=>row.id==="statement.typedDeclaration.initializer")!;
  const changed=moveReaderLedger.map(row=>row===example?{...row,dispositions:{...row.dispositions,
    namespace:{...row.dispositions.namespace,"outside-to-inside":{status:"proved" as const,reason:"Pretended coverage",evidence:"missing"}}}}:row);
  expect(()=>verifyMoveReaderLedger(inventory,changed,new Map())).toThrow("Missing exact move reader proof");
  expect(statementMoveTargets.typedDeclaration[0].status).toBe("not-applicable");
  expect(example.dispositions.single["outside-to-inside"].status).toBe("migration-needed");
  expect(example.dispositions.namespace["outside-to-inside"].status).toBe("migration-needed");
  expect(statementMoveTargets.namespace.map(item=>item.status)).toEqual(["not-applicable","migration-needed"]);
  expect(statementMoveTargets.geometrySet.every(item=>item.status==="not-applicable")).toBe(true);
  expect(runtimeMoveTargets.freePoint.every(item=>item.status==="migration-needed")).toBe(true);
  expect(runtimeMoveTargets.moduleInstance.every(item=>item.status==="not-applicable")).toBe(true);
});
