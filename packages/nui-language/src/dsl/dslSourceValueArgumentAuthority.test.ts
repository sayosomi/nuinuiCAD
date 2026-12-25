import { expect,it } from "vitest";
import { compileDslDocument } from "./dslDocument";
import { parseDslSnapshot } from "./dslParser";
import { queryDslSourceValueStepIntent } from "./dslSourceValueStepQuery";
import { currentSourceValueOwnerAtIndex } from "./dslSourceValueArgumentAuthority";

it("#2949 binds each equal-valued coordinate to the compiler owner's own physical argument",()=>{
  const normalizedSource="nui 1\nnamespace N {\n point P = coordinate(\n   x: 8, // left\n   y: 8)\n}";
  const source={normalizedSource,sourceRevision:8};
  const parsed=parseDslSnapshot(source,true,true);
  const compiled=compileDslDocument(normalizedSource,{preparsed:parsed,stagedRootScalarReferenceRoles:true,namespaceTransition:true,
    assignedStatementIds:new Map(parsed.statements.map((_,index)=>[index,"owner:"+index]))});
  const index=compiled.statements.findIndex(statement=>statement.name==="P");
  const owner=currentSourceValueOwnerAtIndex(source,compiled,index);
  const x=normalizedSource.indexOf("8"),y=normalizedSource.lastIndexOf("8");
  expect(owner?.byParameter("x")).toMatchObject({segments:[{from:x,to:x+1}],target:{parameterKey:"x"},value:8});
  expect(owner?.atSelection({start:y,end:y})).toMatchObject({segments:[{from:y,to:y+1}],target:{parameterKey:"y"},value:8});
  const statement=compiled.statements[index]!;
  const forged={...compiled,statements:compiled.statements.map((row,i)=>i===index?{...row,payloadSpans:{...statement.payloadSpans,x:statement.payloadSpans.y!}}:row)};
  expect(currentSourceValueOwnerAtIndex(source,forged,index)).toBeNull();
  expect(queryDslSourceValueStepIntent({source,semantic:{compiled:forged,sourceRevision:source.sourceRevision},
    selections:[{start:y,end:y}],direction:1})).toEqual({kind:"none"});
});
