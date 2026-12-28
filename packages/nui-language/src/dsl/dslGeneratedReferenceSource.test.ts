import { describe, expect, it } from "vitest";
import { compileDslDocument, type CompiledDslDocument } from "./dslDocument";
import { parseDslSnapshot } from "./dslParser";
import { queryDslReferencePickTarget } from "./dslReferencePickQuery";
import { generatedMemberCensus, generatedMarkerSetMatches, generatedReferenceSourceForAnchor,
  generatedReferenceSlotsInHead } from "./dslGeneratedReferenceSource";
import { extractUnassignedSlotsFor, transformCopyUnassignedSlotsFor } from "./dslUnassignedReference";

const header = ["nui 1","point A=coordinate(x:0,y:0)","point P=coordinate(x:4,y:0)",
  "point B=coordinate(x:8,y:0)","line Rail=segment(start:A,end:B)"];
const compile = (body: string) => {
  const text = [...header, body, ""].join("\n");
  const source = { normalizedSource: text, sourceRevision: 17 };
  const parsed = parseDslSnapshot(source,true);
  const ids = new Map(parsed.statements.map((_,i)=>[i,`generated:${i}`]));
  const compiled = compileDslDocument(text,{preparsed:parsed,sourceRevision:17,assignedStatementIds:ids,stagedRootScalarReferenceRoles:true});
  const index = parsed.statements.findIndex(statement=>statement.kind==="extract");
  const head = parsed.statements[index];
  if (head?.kind !== "extract") throw Error("missing authored generated head");
  const slots = generatedReferenceSlotsInHead(parsed,head);
  return {text,source,parsed,compiled,ids,index,head,slots};
};
const rows = [
  ["transformCopy Copy(\n startPoint:A,\n endPoint:B,\n parts:[Dot:P, Path:Rail, End:Rail#start]\n)",
    ["A","B","P","Rail","Rail#start"],["Dot","Path","End"],["materializedPoint","materializedPath","materializedPoint"]],
  ["extract Split(\n source:Rail,\n parts:[Left:start..P, Right:P..end]\n)",
    ["Rail","start","P","P","end"],["Left","Right"],["materializedPath","materializedPath"]]
] as const;

describe("canonical generated head leaf and member ownership",()=>{
  it.each(rows)("shares occupied source slots and independent generated member IDs: %s",(body,values,names,types)=>{
    const {text,source,parsed,compiled,ids,index,slots}=compile(body);
    expect(compiled.document).not.toBeNull();
    expect(slots.map(slot=>slot.source)).toEqual(values);
    const census=generatedMemberCensus(parsed.statements,ids,index);
    expect(census?.id).toBe(ids.get(index));
    expect([...census!.members.values()].map(member=>member.name)).toEqual(names);
    expect([...census!.members.values()].map(member=>{
      const statement=parsed.statements[member.index];
      return statement?.kind==="element" ? statement.type : null;
    })).toEqual(types);
    expect(new Set([census!.id,...[...census!.members.values()].map(member=>member.id)]).size).toBe(names.length+1);
    for(const slot of slots){
      expect(text.slice(slot.range.from,slot.range.to)).toBe(slot.source);
      expect(slot.state).toBe("occupied");
      const target=queryDslReferencePickTarget({source,position:slot.range.from,semantic:{compiled,sourceRevision:17}});
      expect(target).toMatchObject({range:slot.range,expectedGeometryInterface:slot.geometryInterface,multiplicity:"single",
        sourceAnchor:{statementId:ids.get(index)}});
      expect(target?.copySource===true).toBe(slot.copySource===true);
      if(!target)throw Error("missing generated source target");
      expect(generatedReferenceSourceForAnchor(compiled,target.sourceAnchor)?.slots).toEqual(slots);
      expect(generatedReferenceSourceForAnchor(compiled,{...target.sourceAnchor,statementIndex:census!.members.get(0)!.index})).toBeNull();
      if(slot.copySource)expect(slot.interfaces).toEqual(["point","path"]);
    }
    const one=census!.members.get(0)!;
    const two=census!.members.get(1)!;
    expect(generatedMemberCensus(parsed.statements,new Map(ids).set(one.index,two.id),index)).toBeNull();
    expect(generatedMemberCensus(parsed.statements,new Map(ids).set(one.index,census!.id),index)).toBeNull();
    expect(generatedMemberCensus(parsed.statements,new Map(ids).set(1,one.id),index)).toBeNull();
    const member=parsed.statements[one.index]!;
    if(member.kind!=="element"||!member.extractPart)throw Error("missing real member projection");
    const swapped=parsed.statements.map((s,i)=>i===one.index?{...member,extractPart:{...member.extractPart!,partIndex:1}}:s);
    expect(generatedMemberCensus(swapped,ids,index)).toBeNull();
    expect(generatedMemberCensus(parsed.statements.map((s,i)=>i===one.index?{...member,name:"Wrong"}:s),ids,index)).toBeNull();
  });
  it.each([
    "transformCopy Copy(\n startPoint:<?>,\n endPoint:B,\n parts:[Dot:<?>, Path:Rail, End:<?>]\n)",
    "extract Split(\n source:<?>,\n parts:[Left:start..<?>, Right:<?>..end]\n)"
  ])("shares marker leaf ordinal/field and rejects forged proof: %s",body=>{
    const {parsed,compiled,head,index,slots,source}=compile(body);
    const markers=head.declaration==="extract"?extractUnassignedSlotsFor(parsed,index):transformCopyUnassignedSlotsFor(parsed,index);
    expect(markers).toHaveLength(3);
    expect(generatedMarkerSetMatches(slots,markers)).toBe(true);
    const structured=markers.find(marker=>marker.structuredSlot)!;
    expect(structured).toBeDefined();
    const forged=markers.map(marker=>marker===structured?{...marker,structuredSlot:{...structured.structuredSlot!,index:99}}:marker);
    expect(generatedMarkerSetMatches(slots,forged)).toBe(false);
    expect(generatedMarkerSetMatches(slots,[...markers,structured])).toBe(false);
    expect(generatedMarkerSetMatches(slots,markers.map(marker=>marker===structured?{...marker,structuredSlot:{...structured.structuredSlot!,name:"Other"}}:marker))).toBe(false);
    const authentic: CompiledDslDocument={...compiled,graphUnassignedReferenceTargets:new Map([[index,markers]])};
    const query=(c:CompiledDslDocument)=>queryDslReferencePickTarget({source,position:structured.range.from+1,semantic:{compiled:c,sourceRevision:17}});
    expect(query(authentic)).toMatchObject({range:structured.range,expectedGeometryInterface:structured.geometryInterface});
    expect(query({...authentic,graphUnassignedReferenceTargets:new Map([[index,forged]])})).toBeNull();
  });
  it("recognizes a zero-width boundary with exact typed draft authority without inventing source text",()=>{
    const {slots,source,compiled,parsed,index}=compile("extract Split(source:Rail,parts:[Left:start..P, Right:P..])");
    const empty=slots.find(slot=>slot.state==="empty");
    expect(empty?.structuredSlot).toEqual({index:1,name:"Right",field:"right"});
    expect(empty?.range.from).toBe(empty?.range.to);
    if(!empty)throw Error("missing empty authored leaf");
    expect(queryDslReferencePickTarget({source,position:empty.range.from,semantic:{compiled,sourceRevision:17}})).toMatchObject({range:empty.range,expectedGeometryInterface:"point"});
    const markers=extractUnassignedSlotsFor(parsed,index);
    expect(markers).toHaveLength(1);
    expect(markers[0]?.physicalSpan.segments).toEqual([]);
    expect(markers[0]?.range).toEqual(empty.range);
    expect(generatedMarkerSetMatches(slots,markers)).toBe(true);
    expect(generatedMarkerSetMatches(slots,[])).toBe(false);
    expect(generatedMarkerSetMatches(slots,[{...markers[0]!,range:{from:empty.range.from+1,to:empty.range.to+1}}])).toBe(false);
  });
  it("rejects duplicate members and admits the exact static Example Extract leaf",()=>{
    const duplicate=compile("transformCopy Copy(startPoint:A,parts:[Same:<?>, Same:Rail])");
    expect(transformCopyUnassignedSlotsFor(duplicate.parsed,duplicate.index)).toEqual([]);
    expect(generatedMemberCensus(duplicate.parsed.statements,duplicate.ids,duplicate.index)).toBeNull();
    const example=compile("example {\nextract Split(source:Rail,parts:[Left:<?>..end])\n}");
    expect(example.slots.some(slot=>slot.state==="hole")).toBe(true);
    expect(extractUnassignedSlotsFor(example.parsed,example.index).map(slot=>slot.structuredSlot)).toEqual([{index:0,field:"left",name:"Left"}]);
  });
});
