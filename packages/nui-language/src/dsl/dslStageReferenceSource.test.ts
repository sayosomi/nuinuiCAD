import { describe, expect, it } from "vitest";
import { compileDslDocument } from "./dslDocument";
import { parseDslSnapshot } from "./dslParser";
import { stageReferenceLayoutFor, rootStageReferenceLayoutFor } from "./dslRootStageReferenceLayout";
import { stageReferenceSlotsInStatement, stageReferenceSourceForAnchor, completedRootStagePointSlotForTarget } from "./dslStageReferenceSource";
import { queryDslReferencePickTarget } from "./dslReferencePickQuery";
import { rootStageSlotForPick } from "./dslRootStageUnassignedReference";

const forms = [
  { operation: "edge", hole: "edge [<?>, <?>](index:0)", occupied: "edge [A#end, B#start](index:0)",
    headerKeys: ["endpoint1", "endpoint2"], points: [], header: "point", role: "endpoint", multiplicity: "multiple", count: {min:2,max:2} },
  { operation: "extend", hole: "extend <?>(to: <?>)", occupied: "extend A#end(to: D)",
    headerKeys: ["endpoint"], points: ["point"], header: "point", role: "endpoint", multiplicity: "single", count: {min:1,max:1} },
  { operation: "move", hole: "move <?>(from: <?>, to: <?>)", occupied: "move A(from: C, to: D)",
    headerKeys: ["baseLineIds"], points: ["startPoint","endPoint"], header: "path", role: "geometry", multiplicity: "multiple", count: {min:1} },
  { operation: "mirrorMove", hole: "mirrorMove <?>(axis1: <?>, axis2: <?>)", occupied: "mirrorMove A(axis1: C, axis2: D)",
    headerKeys: ["baseLineIds"], points: ["axisPoint1","axisPoint2"], header: "path", role: "geometry", multiplicity: "multiple", count: {min:1} },
] as const;

const fixture = (operation:string) => ["nui 1","point C=coordinate(x:0,y:0)", "point D=coordinate(x:8,y:0)",
  "line A=segment(start:(0,0),end:(5,0))", "line B=segment(start:(4,-2),end:(4,3))", operation,
  "point After=from(source:A#end)", "point Keep=coordinate(x:9,y:8)", ""].join("\n");
const compile = (source:string) => {
  const snapshot = { normalizedSource: source, sourceRevision: 17 };
  const parsed = parseDslSnapshot(snapshot, true);
  return { snapshot, parsed, compiled:compileDslDocument(source,{preparsed:parsed,sourceRevision:17,stagedRootScalarReferenceRoles:true,
    assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,`stage-role:${i}`]))}) };
};

describe("canonical stage reference role and physical leaf ownership", () => {
  it.each(forms)("uses registry mutation inputs for $operation", row => {
    const layout = stageReferenceLayoutFor(row.operation);
    expect(layout).toMatchObject({headerRole: row.role,headerGeometryInterface:row.header,
      multiplicity:row.multiplicity,selectionCount:row.count});
    expect(layout?.headerArguments.map(arg=>arg.parameterKey)).toEqual(row.headerKeys);
    expect(layout?.pointArguments.map(arg=>arg.parameterKey)).toEqual(row.points);
    expect(rootStageReferenceLayoutFor(row.operation)).toBe(layout);
  });

  it("classifies Reverse without granting a new marker stage", () => {
    expect(stageReferenceLayoutFor("reverse")).toMatchObject({headerRole:"geometry",headerGeometryInterface:"path",
      multiplicity:"single",selectionCount:{min:1,max:1},headerArguments:[{parameterKey:"targetLineId"}]});
    expect(rootStageReferenceLayoutFor("reverse")).toBeUndefined();
  });

  it.each(forms.flatMap(row=>[false,true].map(hole=>({row,hole}))))("projects the same $row.operation leaf roles, hole=$hole",({row,hole})=>{
    const text=fixture(hole?row.hole:row.occupied);
    const {parsed,compiled,snapshot}=compile(text);
    const statement=parsed.statements.find(s=>s.kind==="transformation");
    if(statement?.kind!=="transformation")throw Error("missing stage");
    const slots=stageReferenceSlotsInStatement(parsed,statement);
    expect(slots.map(s=>s.parameterKey)).toEqual([...row.headerKeys,...row.points]);
    for(const slot of slots){
      expect(slot.state).toBe(hole?"hole":"occupied");
      expect(text.slice(slot.range.from,slot.range.to)).toBe(slot.source);
      expect(slot.physicalSpan).toEqual({sourceRevision:17,segments:[slot.range]});
      expect(slot.geometryInterface).toBe(slot.phase==="stageHeader"?row.header:"point");
      expect(slot.role).toBe(slot.phase==="stageHeader"?row.role:"geometry");
      if(hole){
        const target=queryDslReferencePickTarget({source:snapshot,position:slot.range.from,semantic:{compiled,sourceRevision:17}});
        expect(target).toMatchObject({range:slot.range,expectedGeometryInterface:slot.geometryInterface,role:slot.role,multiplicity:"single"});
        if(!target)throw Error("missing target");
        expect(stageReferenceSourceForAnchor(compiled,target.sourceAnchor)?.slots).toEqual(slots);
        const draft=compiled.unassignedReferenceDraft;
        const phase=draft?.rootStagePhase;
        if(!draft || !phase)throw Error("missing real stage projection");
        {
          expect(rootStageSlotForPick(compiled,target)).toMatchObject({range:slot.range,phase:slot.phase});
          expect(rootStageSlotForPick(compiled,{...target,expectedGeometryInterface:"line"})).toBeUndefined();
          expect(rootStageSlotForPick(compiled,{...target,multiplicity:"multiple"})).toBeUndefined();
          expect(rootStageSlotForPick(compiled,{...target,sourceAnchor:{...target.sourceAnchor,statementIndex:0}})).toBeUndefined();
          expect(rootStageSlotForPick(compiled,{...target,sourceAnchor:{...target.sourceAnchor,statementId:"forged"}})).toBeUndefined();
          expect(rootStageSlotForPick(compiled,{...target,sourceAnchor:{...target.sourceAnchor,sourceRevision:16}})).toBeUndefined();
          const forged={...compiled,unassignedReferenceDraft:{...draft,rootStagePhase:{...phase,
            slots:phase.slots.map(marker=>marker.range.from===slot.range.from?
              {...marker,physicalSpan:{...marker.physicalSpan,sourceRevision:16}}:marker)}}};
          expect(rootStageSlotForPick(forged,target)).toBeUndefined();
          const marker=phase.slots.find(marker=>marker.range.from===slot.range.from)!;
          const duplicated={...compiled,unassignedReferenceDraft:{...draft,rootStagePhase:{...phase,slots:[...phase.slots,marker]}}};
          expect(rootStageSlotForPick(duplicated,target)).toBeUndefined();
        }
      } else {
        const target=queryDslReferencePickTarget({source:snapshot,position:slot.range.from,semantic:{compiled,sourceRevision:17}});
        if(!target)throw Error("missing completed stage owner");
        if(slot.phase==="stagePoint"){
          expect(target).toMatchObject({range:slot.range,expectedGeometryInterface:"point",role:"geometry",multiplicity:"single"});
          const receipt=completedRootStagePointSlotForTarget(compiled,target);
          expect(receipt?.slot).toEqual(slot);
          expect(completedRootStagePointSlotForTarget(compiled,{...target,sourceAnchor:{...target.sourceAnchor,statementId:"forged"}})).toBeNull();
          expect(completedRootStagePointSlotForTarget(compiled,{...target,range:{from:slot.range.from,to:slot.range.to+1}})).toBeNull();
          const recipe=receipt?.source.recipe;
          if(!recipe)throw Error("missing canonical recipe");
          const wrongPlan={...compiled,typedDependencyGraph:{...compiled.typedDependencyGraph!,
            transformationPlans:compiled.typedDependencyGraph!.transformationPlans.map(plan=>plan.recipeId===recipe.id?{...plan,argumentDependencies:[]}:plan)}};
          expect(completedRootStagePointSlotForTarget(wrongPlan,target)).toBeNull();
        }else{
          expect(target).toMatchObject({expectedGeometryInterface:row.header,role:row.role,multiplicity:row.multiplicity,selectionCount:row.count,
            syntax:"transformationTarget"});
        }
        expect(stageReferenceSourceForAnchor(compiled,target.sourceAnchor)?.slots).toEqual(slots);
      }
    }
  });
});
