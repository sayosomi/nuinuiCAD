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

import { compileDslDocument,parseDslSnapshot,queryDslCompletion,queryDslComputedRecordHoverTarget } from "../index";
const recordSource=["nui 1","record Seam(wide:number,extra:number=2) {"," const notch:number=self.wide+self.extra","}","const Seed:Seam=Seam(wide:1)","module Read(s:Seam) {"," const V:Seam=s"," export {V}","}","instance I=Read(s:Seed)","const Alias:Seam=I.V","const N:number=Seed.notch"].join("\n");
const behavioralCases={
 elementParameter:{marker:"Seed.no",candidate:"notch",candidateKind:"property"},
 declaredType:{marker:"const Alias:Se",candidate:"Seam",candidateKind:"type"},
 recordInitializer:{marker:"const Seed:Seam=Seam(",candidate:"wide",candidateKind:"argumentName"},
 moduleParameterType:{marker:"module Read(s:Se",candidate:"Seam",candidateKind:"type"},
 moduleArgumentValue:{marker:"instance I=Read(s:",candidate:"Seed",candidateKind:"record"},
 moduleQualifiedMember:{marker:"const Alias:Seam=I.",candidate:"V",candidateKind:"record"}
} as const satisfies Record<keyof typeof recordOwners,{marker:string;candidate:string;candidateKind:string}>;
const absentBehavior=(cases:Partial<typeof behavioralCases>)=>Object.keys(recordOwners).filter(role=>!(role in cases));
it("#3056 all canonical applicable contexts execute independent behavior fixtures",()=>{
 expect(absentBehavior(behavioralCases)).toEqual([]);
 const source={normalizedSource:recordSource,sourceRevision:1},preparsed=parseDslSnapshot(source,true,true);
 const compiled=compileDslDocument(recordSource,{preparsed,stagedRootScalarReferenceRoles:true,assignedStatementIds:new Map(preparsed.statements.map((_,i)=>[i,`3056-gate:${i}`]))});
 expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
 const semantic={sourceRevision:1,compiled};
 for(const [role,fixture] of Object.entries(behavioralCases)){
  const position=recordSource.lastIndexOf(fixture.marker)+fixture.marker.length;
  const result=queryDslCompletion({source,semantic,position,stagedAuthoredReferenceRoles:true});
  expect(result?.context.kind,role+JSON.stringify(result)).toBe(role);
  expect(result?.candidates,role).toContainEqual(expect.objectContaining({label:fixture.candidate,kind:fixture.candidateKind}));
 }
 const hover=queryDslComputedRecordHoverTarget({source,semantic,position:recordSource.lastIndexOf("Seed.notch")+6});expect(hover?.markdown).toContain("Seam.notch: number");expect(hover?.markdown).toContain("Read-only");
});
it("#3056 removal of each actual behavioral fixture fails coverage",()=>{
 for(const role of Object.keys(behavioralCases) as (keyof typeof behavioralCases)[]){const reduced:Partial<typeof behavioralCases>={...behavioralCases};delete reduced[role];expect(absentBehavior(reduced)).toEqual([role]);}
});
