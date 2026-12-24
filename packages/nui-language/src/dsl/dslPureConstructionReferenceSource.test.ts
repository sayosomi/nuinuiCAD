import {describe,expect,it} from "vitest";
import {compileDslDocument} from "./dslDocument";
import {parseDslSnapshot} from "./dslParser";
import {queryDslReferencePickTargetResolution,pureConstructionPickTargetRequiresReceipt} from "./dslReferencePickQuery";
import {geometryPureConstructionReferenceInventory} from "./dslGeometryReferenceRole";
import {identifierConstructionBase,identifierConstructionProofs} from "../../test-support/identifierConstructionProofs";

type Witness=readonly [id:string, value:string, type:"point"|"line"|"path", role?:"endpoint", multiple?:true];
// Independent physical token and role oracle. The registry may not add
// another pure geometry operand without an explicit authored witness.
const witnesses:readonly Witness[]=[
 ["point.offset.from","P","point"],
 ["point.polar.from","P","point"],
 ["point.between.start","P","point"],
 ["point.between.end","Q","point"],
 ["point.onLine.from","Edge#start","point","endpoint"],
 ["point.intersection.line1","Edge","path"],
 ["point.intersection.line2","Cross","path"],
 ["point.tangentOffset.line","Edge","path"],
 ["point.tangentOffset.base","P","point"],
 ["point.bezierExtremePoint.source","Curve","path"],
 ["point.bezierBulgePoint.source","Curve","path"],
 ["line.segment.start","P","point"],
 ["line.segment.end","Q","point"],
 ["line.polar.start","P","point"],
 ["line.commonTangent.first","Circle","path"],
 ["line.commonTangent.second","OtherCircle","path"],
 ["line.offset.sources","[Edge,Cross]","path",undefined,true],
 ["line.join.paths","[Edge,Cross]","path",undefined,true],
 ["line.polyline.points","[P,Q,R]","point",undefined,true],
 ["curve.bezier.start","P","point"],
 ["curve.bezier.end","Q","point"],
 ["curve.bezier.intermediates","R","point"],
 ["arc.arc.center","P","point"],
 ["arc.through.point1","P","point"],
 ["arc.through.point2","Q","point"],
 ["arc.through.point3","R","point"]
];
const typeFor=(category:string)=>category==="point"?"point":category==="line"?"path":"path";
const setup=(id:string,value:string,owner:"root"|"module",marker:boolean)=>{
  const [category,construction,key]=id.split(".") as [string,string,string];
  const fixture=identifierConstructionProofs.find(f=>f.id.startsWith(`construction.${category}.${construction}.`)&&f.source.includes(key+":"))!;
  const pureType=category==="line"&&["segment","polar","commonTangent"].includes(construction)?"line":typeFor(category);
  const body=fixture.source.replace(/^[^=]+=/,`const Result:${pureType}=`);
  const base=owner==="root"?identifierConstructionBase:identifierConstructionBase.replace("nui 1","nui 1\nmodule Owner() {\nnamespace Box {");
  const before=base+"\n"+body+(owner==="module"?"\n}\n}\ninstance Draw=Owner()":"");
  // The inner knot point owns its own physical leaf. The outer argument
  // aggregate may not be silently substituted for that leaf.
  const field=key==="intermediates"?"point":key;
  const fieldStart=before.indexOf(field+":",base.length+1);
  const from=fieldStart+field.length+1;
  expect(before.slice(from,from+value.length)).toBe(value);
  const replacement=marker?"<?>":value;
  const normalizedSource=before.slice(0,from)+replacement+before.slice(from+value.length);
  const source={normalizedSource,sourceRevision:17},parsed=parseDslSnapshot(source,true,true);
  const compiled=compileDslDocument(normalizedSource,{preparsed:parsed,sourceRevision:17,stagedRootScalarReferenceRoles:true,
    namespaceTransition:true,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"pure:"+i]))});
  return {source,compiled,from,to:from+replacement.length,fieldStart,replacement};
};

describe("pure construction Source owner census (#2997 S1)",()=>{
  it("covers every pure-owner geometry role separately from the drawable inventory",()=>{
    expect(geometryPureConstructionReferenceInventory().map(row=>row.id).sort()).toEqual(witnesses.map(row=>row[0]).sort());
  });
  for(const [id,value,type,role,multiple] of witnesses){
    for(const owner of ["root","module"] as const)for(const marker of [false,true])it(`${id} ${owner} marker=${marker}`,()=>{
      const {source,compiled,from,to,fieldStart,replacement}=setup(id,value,owner,marker);
      if(!marker)expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
      for(const position of [fieldStart+1,from,Math.max(from,to-1)]){
        const result=queryDslReferencePickTargetResolution({source,position,semantic:{sourceRevision:17,compiled}});
        expect(result).toMatchObject({kind:"target",target:{
          range:{from,to},expectedGeometryInterface:type,role:role??"geometry",multiplicity:multiple?"multiple":"single"
        }});
        if(result.kind!=="target")throw Error("missing exact pure construction Source role");
        expect(compiled.statements[result.target.sourceAnchor.statementIndex]).toMatchObject({kind:"typedDeclaration",name:"Result"});
        expect(source.normalizedSource.slice(result.target.range.from,result.target.range.to)).toBe(replacement);
        // Source classification is explicitly not a native edit receipt.
        expect(pureConstructionPickTargetRequiresReceipt(compiled,result.target)).toBe(true);
      }
    });
  }
  it("does not map another argument or numeric knot field to the only visible knot point",()=>{
    const {source,compiled}=setup("curve.bezier.intermediates","R","module",false);
    const text=source.normalizedSource;
    for(const token of ["startAngle:N","endLength:N","angle:N","incoming:N"]){
      const from=text.lastIndexOf(token);
      expect(from).toBeGreaterThan(0);
      expect(queryDslReferencePickTargetResolution({source,position:from+token.length-1,semantic:{sourceRevision:17,compiled}}).kind).toBe("none");
    }
    const stale={...source,sourceRevision:18};
    expect(queryDslReferencePickTargetResolution({source:stale,position:text.lastIndexOf("point:R")+6,semantic:{sourceRevision:17,compiled}}).kind).toBe("none");
  });
});

it("keeps a zero-width missing const argument attached to its exact label",()=>{
  const text=identifierConstructionBase+"\nconst Result:point=intersection(line1:Edge,line2: )";
  const source={normalizedSource:text,sourceRevision:17},parsed=parseDslSnapshot(source,true,true);
  const compiled=compileDslDocument(text,{preparsed:parsed,sourceRevision:17,stagedRootScalarReferenceRoles:true,namespaceTransition:true,
    assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"empty:"+i]))});
  const from=text.lastIndexOf("line2:")+"line2:".length+1;
  const result=queryDslReferencePickTargetResolution({source,position:from,semantic:{sourceRevision:17,compiled}});
  expect(result).toMatchObject({kind:"target",target:{range:{from,to:from},expectedGeometryInterface:"path",role:"geometry",multiplicity:"single"}});
  if(result.kind!=="target")throw Error("missing empty target");
  expect(pureConstructionPickTargetRequiresReceipt(compiled,result.target)).toBe(true);
});

it("owns an individual marker in a pure path array without changing its completed neighbour",()=>{
  const text=identifierConstructionBase+"\nconst Result:path=join(paths:[Edge,<?>],closed:false)";
  const source={normalizedSource:text,sourceRevision:17},parsed=parseDslSnapshot(source,true,true);
  const compiled=compileDslDocument(text,{preparsed:parsed,sourceRevision:17,stagedRootScalarReferenceRoles:true,namespaceTransition:true,
    assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"array:"+i]))});
  for(const token of ["Edge","<?>"]){
    const from=text.lastIndexOf(token);
    const result=queryDslReferencePickTargetResolution({source,position:from+1,semantic:{sourceRevision:17,compiled}});
    expect(result).toMatchObject({kind:"target",target:{range:{from,to:from+token.length},expectedGeometryInterface:"path",role:"geometry",multiplicity:"single"}});
    if(result.kind!=="target")throw Error("missing exact array member");
    expect(pureConstructionPickTargetRequiresReceipt(compiled,result.target)).toBe(true);
  }
});

it("keeps a blank knot point and completed endpoints as independent pure slots",()=>{
  const text=identifierConstructionBase+"\nconst Result:path=bezier(start:P,end:Q,startAngle:1,startLength:1,endAngle:1,endLength:1,intermediates:[knot(point: ,angle:1,incoming:1,outgoing:1)])";
  const source={normalizedSource:text,sourceRevision:17},parsed=parseDslSnapshot(source,true,true);
  const compiled=compileDslDocument(text,{preparsed:parsed,sourceRevision:17,stagedRootScalarReferenceRoles:true,namespaceTransition:true,
    assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"empty-knot:"+i]))});
  for(const [label,value] of [["start:","P"],["end:","Q"],["point:",""]] as const){
    const labelStart=text.lastIndexOf(label);
    const from=labelStart+label.length+(value===""?1:0);
    for(const position of [labelStart+1,from]){
      const result=queryDslReferencePickTargetResolution({source,position,semantic:{sourceRevision:17,compiled}});
      expect(result).toMatchObject({kind:"target",target:{range:{from,to:from+value.length},expectedGeometryInterface:"point",role:"geometry",multiplicity:"single"}});
      if(result.kind!=="target")throw Error("missing exact point target");
      expect(pureConstructionPickTargetRequiresReceipt(compiled,result.target)).toBe(true);
    }
  }
  expect(queryDslReferencePickTargetResolution({source,position:text.lastIndexOf("incoming:1")+9,semantic:{sourceRevision:17,compiled}}).kind).toBe("none");
});

it("does not infer a target from an invalid missing array member or a numeric knot hole",()=>{
  for(const [expression,caret] of [
    ["join(paths:[Edge, ,Edge],closed:false)",", ,"],
    ["bezier(start:P,end:Q,startAngle:1,startLength:1,endAngle:1,endLength:1,intermediates:[knot(point:R,angle: ,incoming:1,outgoing:1)])","angle: "]
  ] as const){
    const text=identifierConstructionBase+"\nconst Result:path="+expression;
    const source={normalizedSource:text,sourceRevision:17},parsed=parseDslSnapshot(source,true,true);
    const compiled=compileDslDocument(text,{preparsed:parsed,sourceRevision:17,stagedRootScalarReferenceRoles:true,namespaceTransition:true,
      assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"invalid:"+i]))});
    expect(queryDslReferencePickTargetResolution({source,position:text.lastIndexOf(caret)+caret.length-1,semantic:{sourceRevision:17,compiled}}).kind).toBe("none");
  }
});


it("#2997 S6 index and extensions keys and values never identify an intersection line slot",()=>{
  const text=identifierConstructionBase+"\nconst Result:point=intersection(line1:Edge,line2:Cross,index:0,extensions:true)";
  const source={normalizedSource:text,sourceRevision:17},parsed=parseDslSnapshot(source,true,true);
  const compiled=compileDslDocument(text,{preparsed:parsed,sourceRevision:17,stagedRootScalarReferenceRoles:true,namespaceTransition:true,
    assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"intersection-option:"+i]))});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  for(const [key,value] of [["index","0"],["extensions","true"]]){
    const at=text.lastIndexOf(key+":"+value);
    for(const position of [at+1,at+key.length+1])
      expect(queryDslReferencePickTargetResolution({source,position,semantic:{sourceRevision:17,compiled}}).kind).toBe("none");
  }
});
