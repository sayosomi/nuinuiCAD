import { describe,expect,it } from "vitest";
import { compileDslDocument, parseDslSnapshot } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { prepareRustEvaluation } from "../geometry/rustEvaluationRunner";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import type { PointAnchor } from "../types/geometry";
import { equalFinite } from "../geometry/staticSegmentMoveEvidence";
import { retainedStageReaderInputsMatch } from "./referencePickRuntimeRetention";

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
