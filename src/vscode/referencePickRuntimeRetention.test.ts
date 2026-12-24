import { describe,expect,it } from "vitest";
import { compileDslDocument, parseDslSnapshot } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { prepareRustEvaluation } from "../geometry/rustEvaluationRunner";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import type { PointAnchor } from "../types/geometry";
import { equalFinite } from "../geometry/runtimePublicationEquality";
import { affectedRuntimeFromSeeds } from "./referencePickRuntimeRetention";
import { retainedStageReaderInputsMatch } from "../geometry/runtimePublicationOwners";

describe("occupied stage header reader input transition",()=>{
  it("admits only compiler-proved prefix rebindings for changed owner geometry",()=>{
    const source=["nui 1","line A=segment(start:(0,0),end:(10,0))","line C=segment(start:(0,2),end:(10,2))",
      "point PreA=offset(from:A#end,dx:0,dy:0)","point PreC=offset(from:C#end,dx:0,dy:0)",
      "move A(from:(0,0),to:(1,0))","point PostA=offset(from:A#end,dx:0,dy:0)",
      "point PostC=offset(from:C#end,dx:0,dy:0)","point Keep=coordinate(x:99,y:1)"].join("\n");
    const compile=(text:string)=>{
      const parsed=parseDslSnapshot({normalizedSource:text,sourceRevision:17},true);
      const compiled=compileDslDocument(text,{preparsed:parsed,stagedRootScalarReferenceRoles:true,
        assignedStatementIds:new Map(parsed.statements.map((_,index)=>[index,"stage-reader:"+index]))});
      if(!isLastGoodDslDocument(compiled))throw Error(JSON.stringify(compiled.diagnostics));
      return compiled;
    };
    const before=compile(source),after=compile(source.replace("move A(","move C("));
    const prepare=(compiled:typeof before)=>prepareRustEvaluation(compiled.document.elements,
      buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
    const oldRows=prepare(before).input.elements,newRows=prepare(after).input.elements;
    expect(equalFinite(oldRows,newRows)).toBe(false);
    const ids=new Set(before.document.elements.filter(row=>row.name==="A"||row.name==="C").map(row=>row.id));
    const matches=(rows:typeof newRows,owners=ids,afterCompiler=after)=>
      retainedStageReaderInputsMatch(before,afterCompiler,oldRows,rows,owners,equalFinite);
    expect(matches(newRows)).toBe(true);
    expect(matches(newRows,new Set())).toBe(false);
    expect(matches(newRows,ids,before)).toBe(false);
    const changed=(name:string,change:(row:typeof newRows[number])=>typeof newRows[number])=>
      newRows.map(row=>row.name===name?change(row):row);
    const retarget=(row:typeof newRows[number],forge:(anchor:Extract<PointAnchor,{mode:"derived"}>)=>Extract<PointAnchor,{mode:"derived"}>)=>{
      if(row.type!=="offsetPoint"||row.fromPoint?.mode!=="derived")throw Error("missing fixture point anchor");
      return {...row,fromPoint:forge(row.fromPoint)};
    };
    expect(matches(changed("PreA",row=>retarget(row,anchor=>({...anchor,stagePath:["forged-stage"]}))))).toBe(false);
    expect(matches(changed("PreA",row=>retarget(row,anchor=>({...anchor,elementId:[...ids].find(id=>id!==anchor.elementId)!}))))).toBe(false);
    expect(matches(changed("PreA",row=>row.type==="offsetPoint"?{...row,dx:7}:row))).toBe(false);
    expect(matches(changed("Keep",row=>row.type==="freePoint"?{...row,x:7}:row))).toBe(false);
  });
});

it("seeds an actual new recipe and reaches coupled outputs and a later recipe through a reader, not a prior checkpoint",()=>{
  const source=["nui 1","line A=segment(start:(0,0),end:(10,0))","line B=segment(start:(5,-10),end:(5,10))",
    "move A(from:(0,0),to:(0,1))","point Pre=onLine(from:A#start,distance:1)",
    "move A(from:(0,0),to:(0,2))","edge [A#end,B#start](index:0)",
    "point Post=onLine(from:B#start,distance:1)","line C=segment(start:(30,30),end:(40,30))",
    "move C(from:Post,to:(5,4))","point Keep=coordinate(x:99,y:99)"].join("\n");
  const parsed=parseDslSnapshot({normalizedSource:source,sourceRevision:20},true);
  const compiled=compileDslDocument(source,{preparsed:parsed,stagedRootScalarReferenceRoles:true,
    assignedStatementIds:new Map(parsed.statements.map((_,index)=>[index,"recipe-closure:"+index]))});
  if(!isLastGoodDslDocument(compiled))throw Error(JSON.stringify(compiled.diagnostics));
  const recipes=compiled.transformationRecipes!;
  expect(recipes).toHaveLength(4);
  const changed=affectedRuntimeFromSeeds(compiled,{recipes:[recipes[1]!.id]});
  expect(changed).not.toBeNull();
  expect(changed?.recipes).toEqual(new Set(recipes.slice(1).map(recipe=>recipe.id)));
  expect([...changed!.elements].map(id=>compiled.document.elements.find(element=>element.id===id)?.name).sort()).toEqual(["A","B","C","Post"]);
  expect(affectedRuntimeFromSeeds(compiled,{recipes:["not-an-authored-recipe"]})).toBeNull();
});
