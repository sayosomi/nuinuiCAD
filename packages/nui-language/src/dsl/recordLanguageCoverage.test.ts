import { describe, expect, it } from "vitest";
import type { DslCompletionContext } from "./dslCompletionContext";
import type { AuthoredRecordImportUse } from "./recordSemanticAnalysis";
import type { DslStatement } from "./dslTypes";

// The canonical context discriminant, not the list of successful result
// candidates, is the inventory. A new context requires an explicit decision.
const classification={
  layerReference:"layer",layerVisibilityOperand:"layer",publicLayerMember:"layer",exportLayerTarget:"layer",
  knotArgument:"geometry",transformCopyArgument:"geometry",keyword:"keyword",construction:"geometry",argument:"construction label",parameter:"construction parameter",
  elementParameter:"member/self",declaredType:"nominal type",typedInitializer:"scalar operand",geometryValueInitializer:"geometry",recordInitializer:"value/constructor/field",
  geometryArrayValue:"geometry array",conditionExpression:"scalar operand",numericLiteralOption:"literal",propertyScalarValue:"property value",templateHole:"scalar operand",
  moduleCallee:"module name",moduleParameterType:"nominal type",moduleArgumentLabel:"module label",moduleArgumentValue:"value/constructor/field",
  moduleQualifiedMember:"qualified member",moduleReference:"module reference",transformationTarget:"geometry",transformationAs:"transformation label",
  transformationStageName:"transformation label",transformationStageReference:"geometry stage",modifierReference:"style",modifierProperty:"style",modifierValue:"style"
} as const satisfies Record<NonNullable<DslCompletionContext>["kind"],string>;
const importRoles={type:"nominal type",constructor:"value/constructor/field"} as const satisfies Record<AuthoredRecordImportUse["role"],string>;
const declarationRoles={recordDefinition:"nominal type/field",recordComputedField:"member/self/computed hover"} as const satisfies Record<Extract<DslStatement["kind"],`record${string}`>,string>;
const recordOwners={elementParameter:"member/self",declaredType:"nominal type",recordInitializer:"value/constructor/field",moduleParameterType:"nominal type",moduleArgumentValue:"value/constructor/field",moduleQualifiedMember:"qualified member"} as const;
function missingOwners(table:Partial<typeof classification>){return Object.entries(recordOwners).filter(([key,value])=>table[key as keyof typeof recordOwners]!==value).map(([key])=>key);}
describe("#3056 canonical Record language coverage inventory",()=>{
  it("maps existing Record completion and computed Hover owners to independent expected categories",()=>{
    expect(missingOwners(classification)).toEqual([]);
    expect(importRoles).toEqual({type:"nominal type",constructor:"value/constructor/field"});
    expect(declarationRoles).toEqual({recordDefinition:"nominal type/field",recordComputedField:"member/self/computed hover"});
  });
  it("detects removal of each Record completion classification",()=>{
    for(const owner of Object.keys(recordOwners) as (keyof typeof recordOwners)[]){const reduced:Partial<typeof classification>={...classification};delete reduced[owner];expect(missingOwners(reduced)).toEqual([owner]);}
  });
});
