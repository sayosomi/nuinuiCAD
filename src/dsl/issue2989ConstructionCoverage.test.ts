import { allConstructionSpecs, queryDslCompletion, queryDslSignatureHelp, dslCompletionInsertionTextFor, createNuiLanguageSession } from "@nuinuicad/nui-language";
import { expect,it } from "vitest";

type Row={registry:readonly string[];signature:readonly string[];source?:string;reason?:string};
const ordinary=(category:string,construction:string,args:string):Row=>({
  registry:args.split(" ").filter(Boolean),signature:args.split(" ").filter(Boolean),source:`${category} P=${construction}(`
});
const transformation=(operation:string,args:string):Row=>({
  registry:[...args.split(" ").filter(Boolean),"enabled"],signature:args.split(" ").filter(Boolean),source:`${operation} A(`
});
const inactive=(args:string,reason:string):Row=>({registry:args.split(" ").filter(Boolean),signature:[],reason});
// Independent source-contract roster. Internal mutation-shaped serializer
// entries aren't declarations; condition and collection binder syntax isn't
// a construction call. Their registry rows are still classified.
const roster:Record<string,Row>={
  "point:coordinate":ordinary("point","coordinate","x y"),
  "point:from":ordinary("point","from","source"),
  "point:offset":ordinary("point","offset","from dx dy"),
  "point:polar":ordinary("point","polar","from angle distance"),
  "point:between":ordinary("point","between","start end distance ratio"),
  "point:onLine":ordinary("point","onLine","from distance ratio"),
  "point:intersection":ordinary("point","intersection","line1 line2 index extensions"),
  "point:tangentOffset":ordinary("point","tangentOffset","line base angle curveSide distance"),
  "point:bezierExtremePoint":ordinary("point","bezierExtremePoint","source segmentIndex direction"),
  "point:bezierBulgePoint":ordinary("point","bezierBulgePoint","source segmentIndex"),
  "line:segment":ordinary("line","segment","start end"),
  "line:from":ordinary("line","from","source"),
  "line:polar":ordinary("line","polar","start angle length"),
  "line:commonTangent":ordinary("line","commonTangent","first second kind side"),
  "line:offset":ordinary("line","offset","sources distance side closed suppressTrimWarnings"),
  "line:join":ordinary("line","join","paths closed"),
  "line:polyline":ordinary("line","polyline","points closed"),
  "line:split":ordinary("line","split","source at"),
  "line:mirrorCopy":ordinary("line","mirrorCopy","axis1 axis2 baseLines"),
  "path:from":ordinary("path","from","source"),
  "transformation:edge":transformation("edge","index"),
  "transformation:extend":transformation("extend","to"),
  "transformation:move":transformation("move","from to scale angleDeg mirrorX"),
  "transformation:mirrorMove":transformation("mirrorMove","axis1 axis2"),
  "transformation:reverse":transformation("reverse",""),
  "mutation:edge":inactive("end1 end2 index","internal mutation schema; Source uses transformation target then call"),
  "mutation:extend":inactive("end to","internal mutation schema; Source uses transformation target then call"),
  "mutation:move":inactive("targets from to scale angleDeg mirrorX","internal mutation schema; Source uses transformation target then call"),
  "mutation:mirrorMove":inactive("targets axis1 axis2","internal mutation schema; Source uses transformation target then call"),
  "mutation:reverse":inactive("target","internal mutation schema; Source uses transformation target then call"),
  "curve:bezier":ordinary("curve","bezier","start end startAngle startLength endAngle endLength intermediates"),
  "arc:arc":ordinary("arc","arc","center radius start end direction"),
  "arc:through":ordinary("arc","through","point1 point2 point3 start end"),
  "arc:corner":ordinary("arc","corner","end1 end2 radius index"),
  "text:label":ordinary("text","label","text anchor size angleDeg anchorPosition"),
  "image:image":ordinary("image","image","source origin naturalWidthPx naturalHeightPx sourceDpi targetPixelsPerMm scale angleDeg mirrorX"),
  "group:":inactive("","group set notation has no construction call"),
  "if:":inactive("condition","condition expression completion, not argument names or signature"),
  "for:":{registry:["variable","min","max","step"],signature:["min","max","step"],source:"for i in range("}
};
const query=(statement:string)=>{
  const normalizedSource="nui 1\n"+statement,source={normalizedSource,sourceRevision:19};
  return {source,completion:queryDslCompletion({source,position:normalizedSource.length}),
    signature:queryDslSignatureHelp({source,position:normalizedSource.length})};
};
const argumentsOf=(result:ReturnType<typeof queryDslCompletion>)=>result?.candidates.filter(row=>row.kind==="argumentName")??[];

it("#2989 every canonical construction and argument has a classified actual authoring result",()=>{
  const keys=allConstructionSpecs().map(spec=>spec.category+":"+spec.construction);
  expect([...keys].sort()).toEqual(Object.keys(roster).sort());
  const covered=new Set<string>();
  for(const spec of allConstructionSpecs()){
    const key=spec.category+":"+spec.construction,row=roster[key]!;
    expect(spec.args.map(arg=>arg.arg),key).toEqual(row.registry);
    if(row.source){
      const {source,completion,signature}=query(row.source);
      expect(argumentsOf(completion).map(candidate=>candidate.label),key).toEqual(row.signature);
      expect(signature?.signatures[0]?.parameters.map(parameter=>parameter.name),key).toEqual(row.signature);
      for(const candidate of argumentsOf(completion)){
        expect(dslCompletionInsertionTextFor(candidate,completion!.category,completion!.replacementRange,source.normalizedSource),key+":"+candidate.label).toBe(candidate.label+": ");
      }
      if(row.signature.length)expect(completion?.replacementRange).toEqual({from:source.normalizedSource.length,to:source.normalizedSource.length});
    }else{
      expect(row.reason).toBeTruthy();
      if(spec.category==="mutation"){
        const modern=roster["transformation:"+spec.construction]!;
        const {signature}=query(modern.source!);
        expect(signature?.signatures[0]?.parameters.map(parameter=>parameter.name),key).toEqual(modern.signature);
      }else{
        const nonCall=query(spec.category==="if"?"if (":"group G(");
        expect(argumentsOf(nonCall.completion)).toEqual([]);
        expect(nonCall.signature).toBeNull();
      }
    }
    covered.add(key);
  }
  expect([...covered].sort()).toEqual(Object.keys(roster).sort());
});

it("#2989 selects the exact inner call without pretending unknown or non-call operands are construction calls",()=>{
  for(const [statement,name,active] of [
    ["point P=coordinate(x:abs(","abs",0],
    ["module M(input:point) {\n point P=offset(from:input,dx: ","offset",1],
    ["point P=coordinate(x:1,y: ","coordinate",1],
    ["point P=coordinate(x:unknown(",undefined,undefined],
    ["curve C=bezier(start:A,end:B,intermediates:[knot(point: ",undefined,undefined],
    ["const P:point=coordinate(x: ",undefined,undefined]
  ] as const){
    const {signature}=query(statement);
    expect(signature?.signatures[0]?.name,statement).toBe(name);
    expect(signature?.activeParameter,statement).toBe(active);
  }
});

it("#2989 used and mutually exclusive arguments never change the canonical full signature",()=>{
  const exclusives:Record<string,readonly (readonly string[])[]>={
    "point:between":[["distance","ratio"]],"point:onLine":[["distance","ratio"]],
    "point:tangentOffset":[["angle","curveSide"]]
  };
  for(const [key,row] of Object.entries(roster)){
    if(!row.source)continue;
    for(const arg of row.signature){
      const statement=row.source+arg+": 1, ";
      const {source,completion,signature}=query(statement);
      const excluded=new Set([arg,...(exclusives[key]??[]).filter(group=>group.includes(arg)).flat()]);
      expect(argumentsOf(completion).map(candidate=>candidate.label),key+":"+arg).toEqual(row.signature.filter(name=>!excluded.has(name)));
      expect(signature?.signatures[0]?.parameters.map(parameter=>parameter.name),key+":"+arg).toEqual(row.signature);
      expect(signature?.activeParameter,key+":"+arg).toBeUndefined();
      for(const candidate of argumentsOf(completion)){
        const range=completion!.replacementRange;
        const edit=dslCompletionInsertionTextFor(candidate,completion!.category,range,source.normalizedSource);
        expect(source.normalizedSource.slice(0,range.from)+edit+source.normalizedSource.slice(range.to)).toBe(source.normalizedSource+candidate.label+": ");
      }
    }
  }
});

it("#2989 active argument follows its authored name rather than definition or typing order",()=>{
  for(const [key,row] of Object.entries(roster)){
    if(!row.source)continue;
    for(const [index,arg] of row.signature.entries()){
      const previous=row.signature.filter(name=>name!==arg).reverse().map(name=>name+": 1").join(",\n ");
      const statement=row.source+(previous?previous+",\n ":"")+arg+": ";
      const {signature}=query(statement);
      expect(signature?.activeParameter,key+":"+arg).toBe(index);
      expect(signature?.signatures[0]?.parameters[index]?.name,key+":"+arg).toBe(arg);
    }
    const {signature}=query(row.source+"notADeclaredArgument: ");
    expect(signature?.activeParameter,key).toBeUndefined();
    expect(signature?.signatures[0]?.parameters.map(row=>row.name),key).toEqual(row.signature);
  }
});

it("#2989 signature metadata preserves required references, default values, choices and structural lists",()=>{
  const metadata=(statement:string)=>{
    const {signature}=query(statement);
    return signature?.signatures[0]?.parameters.map(({name,type,optional,defaultValue,allowedValues})=>[name,type,optional,defaultValue,allowedValues]);
  };
  expect(metadata("point P=between(")).toEqual([
    ["start","point",false,undefined,undefined],["end","point",false,undefined,undefined],
    ["distance","number",true,undefined,undefined],["ratio","number",true,"0.5",undefined]
  ]);
  expect(metadata("line L=offset(")).toEqual([
    ["sources",undefined,false,undefined,undefined],["distance","number",true,"10",undefined],
    ["side","choice(right, left)",true,"right",["right","left"]],
    ["closed","boolean",true,"false",["true","false"]],["suppressTrimWarnings","boolean",true,"false",["true","false"]]
  ]);
  expect(metadata("point P=coordinate(")).toEqual([
    ["x","number",true,"0",undefined],["y","number",true,"0",undefined]
  ]);
  expect(metadata("transformCopy T(")).toEqual([
    ["startPoint","point",false,undefined,undefined],["endPoint","point",true,"startPoint",undefined],
    ["scale","number",true,"1",undefined],["angleDeg","number",true,"0",undefined],
    ["mirrorX","boolean",true,"false",undefined],["parts",undefined,false,undefined,undefined]
  ]);
  expect(query("transformCopy T(parts: ").signature?.activeParameter).toBe(5);
  expect(query("transformCopy T(parts:[Part: A], angleDeg: ").signature?.activeParameter).toBe(3);
  expect(query("transformCopy T(unknown: ").signature?.activeParameter).toBeUndefined();
});

it("#2989 local argument completion, definition, signature and hover share the authored call",()=>{
  const raw=["nui 1","// 🧵", "namespace Outer {","namespace Inner {",
    "curve First=bezier(start:(0,0),end:(9,0),startLength:99,endLength:.startLength)",
    "curve Second=bezier(start:(0,0),end:(9,0),",
    "startLength: 6, endAngle: 45, endLength: .startLength)",
    "}", "}"].join("\n");
  const session=createNuiLanguageSession(raw),from=raw.lastIndexOf(".startLength")+1,to=from+11;
  const label=raw.lastIndexOf("startLength:");
  expect(session.completion(from+4)?.candidates.map(item=>item.label)).toEqual(["startLength"]);
  expect(session.definition(from+4)).toEqual({referenceRange:{from,to},declarationRange:{from:label,to:label+11}});
  expect(session.signatureHelp(from+4)?.activeParameter).toBe(5);
  expect(session.localArgumentHover(from+4)).toMatchObject({range:{from,to},markdown:expect.stringContaining("`.startLength` · `number`")});
  expect(session.localArgumentHover(from-1)).toBeNull();
  const changed=raw.replace("startLength: 6, endAngle: 45, endLength: .startLength","endLength: .startLength, startLength: 6, endAngle: 45");
  session.replaceSource(changed);
  const next=changed.lastIndexOf(".startLength")+1;
  expect(session.localArgumentHover(next+4)).toBeNull();
  expect(session.definition(next+4)).toBeNull();
  expect(session.completion(next+4)?.candidates.map(item=>item.label)??[]).not.toContain("startLength");
});

it("#2989 numeric input Hover describes the exact construction and authored expression, not another name or computed value",()=>{
  const raw=["nui 1","point Base=coordinate(x:0,y:0)","namespace Outer {",
    "namespace One {","point Shift=offset(from:::Base,dx:2+3,dy:0)","}",
    "namespace Two {","point Shift=offset(from:::Base,dx:7+8,dy:0)","}",
    "const X:number=One::Shift#input#dx","const Y:number=Two::Shift#input#dx","}"].join("\n").replaceAll("from:::Base","from: ::Base");
  const session=createNuiLanguageSession(raw,{stagedRootScalarReferenceRoles:true});
  const first=raw.indexOf("#input#dx")+7,second=raw.lastIndexOf("#input#dx")+7;
  for(const [from,expected] of [[first,"2+3"],[second,"7+8"]] as const){
    expect(session.numericConstructionInputHover(from+1)).toMatchObject({
      range:{from,to:from+2},markdown:expect.stringContaining("dx: "+expected)
    });
  }
  const updated=raw.replace("dx:7+8","dx:11");
  session.replaceSource(updated);
  const at=updated.lastIndexOf("#input#dx")+7;
  expect(session.numericConstructionInputHover(at+1)?.markdown).toContain("dx: 11");
  expect(session.numericConstructionInputHover(at+1)?.markdown).not.toContain("7+8");
});

// Independent signature contract by argument order: type, required/optional,
// and registered default. A dash means no established single nui1 type.
// Choice options are checked as a distinct list, never only label text.
const signatureMetadataRoster:Record<string,string>={
 "point:coordinate":"number?=0|number?=0",
 "point:from":"point!",
 "point:offset":"point!|number?=0|number?=0",
 "point:polar":"point!|number?=0|number?=0",
 "point:between":"point!|point!|number?|number?=0.5",
 "point:onLine":"-!|number?|number?=0.5",
 "point:intersection":"line!|line!|number?=0|boolean?=true",
 "point:tangentOffset":"line!|point!|number?=0|choice(convex, concave)?|number?=0",
 "point:bezierExtremePoint":"line!|number?=0|number!=0",
 "point:bezierBulgePoint":"line!|number?=0",
 "line:segment":"point!|point!",
 "line:from":"line!",
 "line:polar":"point!|number?=0|number?=100",
 "line:commonTangent":"line!|line!|choice(external, internal)!=external|choice(left, right)!=left",
 "line:offset":"-!|number?=10|choice(right, left)?=right|boolean?=false|boolean?=false",
 "line:join":"path[]!|boolean?=false",
 "line:polyline":"point[]!|boolean?=false",
 "line:split":"line!|point!",
 "line:mirrorCopy":"point!|point!|-!",
 "path:from":"line!",
 "transformation:edge":"number?=0",
 "transformation:extend":"point!",
 "transformation:move":"point!|point?|number?=1|number?=0|boolean?=false",
 "transformation:mirrorMove":"point!|point!",
 "transformation:reverse":"",
 "curve:bezier":"point!|point!|number?=0|number?=30|number?=0|number?=30|-?",
 "arc:arc":"point!|number?=30|number?=0|number?=90|choice(counterclockwise, clockwise)?=counterclockwise",
 "arc:through":"point!|point!|point!|number?=0|number?=90",
 "arc:corner":"-!|-!|number?=10|number?=0",
 "text:label":"string!|point?|number?=3|number?|choice(topLeft, bottomLeft, topRight, bottomRight, topCenter, bottomCenter)?",
 "image:image":"string!|point!|number?=1|number?=1|number?=300|number?=11.811023622047244|number?=1|number?=0|boolean?=false",
 "for:":"number!=0|number!=2|number!=1"
};
it("#2989 full signature metadata census matches the independently specified types and defaults",()=>{
 expect(Object.keys(signatureMetadataRoster).sort()).toEqual(Object.keys(roster).filter(key=>roster[key]!.source).sort());
 for(const [key,value] of Object.entries(signatureMetadataRoster)){
  const params=query(roster[key]!.source!).signature!.signatures[0]!.parameters;
  expect(params.map(p=>(p.type??"-")+(p.optional?"?":"!")+(p.defaultValue===undefined?"":"="+p.defaultValue)).join("|"),key).toBe(value);
  for(const p of params){
   const expected=p.type==="boolean"?["true","false"]:p.type?.startsWith("choice(")?p.type.slice(7,-1).split(", "):undefined;
   expect(p.allowedValues,key+":"+p.name).toEqual(expected);
  }
 }
});

// Complete authored constructions (not invented runtime defaults). Numeric
// #input Hover applies to ordinary authored numeric inputs only. An alternate
// fixture is supplied where two exclusive arguments cannot coexist.
const hoverFixtures:Record<string,{args:string;numeric:Record<string,string>}[]>={
 "point:coordinate":[{args:"x:2+3,y:7",numeric:{x:"2+3",y:"7"}}],
 "point:from":[{args:"source:A",numeric:{}}],
 "point:offset":[{args:"from:A,dx:2+3,dy:7",numeric:{dx:"2+3",dy:"7"}}],
 "point:polar":[{args:"from:A,angle:30,distance:7",numeric:{angle:"30",distance:"7"}}],
 "point:between":[{args:"start:A,end:B,distance:2",numeric:{distance:"2"}},{args:"start:A,end:B,ratio:0.5",numeric:{ratio:"0.5"}}],
 "point:onLine":[{args:"from:L1,distance:2",numeric:{distance:"2"}},{args:"from:L1,ratio:0.5",numeric:{ratio:"0.5"}}],
 "point:intersection":[{args:"line1:L1,line2:L2,index:0,extensions:true",numeric:{index:"0"}}],
 "point:tangentOffset":[{args:"line:Curve,base:A,angle:30,distance:3",numeric:{angle:"30",distance:"3"}},{args:"line:Curve,base:A,curveSide:@convex,distance:3",numeric:{distance:"3"}}],
 "point:bezierExtremePoint":[{args:"source:Curve,segmentIndex:0,direction:10",numeric:{segmentIndex:"0",direction:"10"}}],
 "point:bezierBulgePoint":[{args:"source:Curve,segmentIndex:0",numeric:{segmentIndex:"0"}}],
 "line:segment":[{args:"start:A,end:B",numeric:{}}],
 "line:from":[{args:"source:L1",numeric:{}}],
 "line:polar":[{args:"start:A,angle:30,length:6",numeric:{angle:"30",length:"6"}}],
 "line:commonTangent":[{args:"first:Circ,second:Circ2,kind:@external,side:@left",numeric:{}}],
 "line:offset":[{args:"sources:[L1],distance:6,side:@left,closed:false,suppressTrimWarnings:false",numeric:{distance:"6"}}],
 "line:join":[{args:"paths:[L1,L2],closed:false",numeric:{}}],
 "line:polyline":[{args:"points:[A,B,C],closed:false",numeric:{}}],
 "line:split":[{args:"source:L1,at:A",numeric:{}}],
 "line:mirrorCopy":[{args:"axis1:A,axis2:B,baseLines:[L1]",numeric:{}}],
 "path:from":[{args:"source:L1",numeric:{}}],
 "curve:bezier":[{args:"start:A,end:B,startAngle:0,startLength:3,endAngle:10,endLength:4,intermediates:[]",numeric:{startAngle:"0",startLength:"3",endAngle:"10",endLength:"4"}}],
 "arc:arc":[{args:"center:A,radius:6,start:0,end:90,direction:@counterclockwise",numeric:{radius:"6",start:"0",end:"90"}}],
 "arc:through":[{args:"point1:A,point2:B,point3:C,start:0,end:90",numeric:{start:"0",end:"90"}}],
 "arc:corner":[{args:"end1:L1#end,end2:L2#start,radius:3,index:0",numeric:{radius:"3",index:"0"}}],
 "text:label":[{args:'text:"test",anchor:A,size:3,angleDeg:10,anchorPosition:@topLeft',numeric:{size:"3",angleDeg:"10"}}],
 "image:image":[{args:'source:"guide.png",origin:A,naturalWidthPx:10,naturalHeightPx:20,sourceDpi:300,targetPixelsPerMm:10,scale:2,angleDeg:10,mirrorX:false',numeric:{naturalWidthPx:"10",naturalHeightPx:"20",sourceDpi:"300",targetPixelsPerMm:"10",scale:"2",angleDeg:"10"}}]
};
const hoverPrelude=["nui 1","point A=coordinate(x:0,y:0)","point B=coordinate(x:20,y:0)","point C=coordinate(x:20,y:20)",
 "line L1=segment(start:A,end:B)","line L2=segment(start:B,end:C)",
 "curve Curve=bezier(start:A,end:B,startAngle:0,startLength:3,endAngle:0,endLength:3)",
 "arc Circ=arc(center:A,radius:3,start:0,end:180)","arc Circ2=arc(center:B,radius:3,start:0,end:180)"].join("\n");
it("#2989 every drawable argument is classified for existing authored numeric input Hover",()=>{
 const nonDraw=/^(transformation|mutation|group|if|for):/;
 expect(Object.keys(hoverFixtures).sort()).toEqual(Object.keys(roster).filter(key=>!nonDraw.test(key)).sort());
 for(const [key,fixtures] of Object.entries(hoverFixtures)){
  const row=roster[key]!;
  const numericFromSignature=signatureMetadataRoster[key]!.split("|").flatMap((type,index)=>type.startsWith("number")?[row.signature[index]!]:[]);
  expect([...new Set(fixtures.flatMap(f=>Object.keys(f.numeric)))].sort(),key).toEqual([...numericFromSignature].sort());
  for(const fixture of fixtures){
   for(const arg of row.signature){
    const raw=hoverPrelude+"\n"+row.source+fixture.args+")\nconst Read:number=P#input#"+arg;
    const state=createNuiLanguageSession(raw,{stagedRootScalarReferenceRoles:true});
    const from=raw.lastIndexOf("#input#")+7;
    const result=state.numericConstructionInputHover(from+1);
    const expected=fixture.numeric[arg];
    if(expected!==undefined)expect(result,key+":"+arg+" / "+fixture.args).toMatchObject({range:{from,to:from+arg.length},markdown:expect.stringContaining(arg+": "+expected)});
    else expect(result,key+":"+arg+" / "+fixture.args).toBeNull();
   }
  }
 }
});

// A local numeric reference is not a new Hover feature: it requires two
// compatible numeric cells in the same invocation, with the producer first.
// One-slot calls and mutually exclusive distance/ratio pairs are not applicable.
it("#2989 local numeric input Hover covers every compatible producer cell, with non-applicable calls classified",()=>{
 for(const [key,fixtures] of Object.entries(hoverFixtures)){
  const eligible=new Set<string>();
  for(const fixture of fixtures){
   const names=Object.keys(fixture.numeric);
   if(names.length<2){
    // A sole numeric cell cannot read itself, and an exclusive alternative
    // that is not written cannot be resolved as an earlier cell.
    for(const name of names){
     const raw=hoverPrelude+"\n"+roster[key]!.source+fixture.args.replace(name+":"+fixture.numeric[name],name+":."+name)+")";
     const at=raw.lastIndexOf("."+name)+1,state=createNuiLanguageSession(raw,{stagedRootScalarReferenceRoles:true});
     expect(state.localArgumentHover(at+1),key+":"+name+" self").toBeNull();
     expect(state.completion(at+1)?.candidates.map(candidate=>candidate.label)??[]).not.toContain(name);
    }
    continue;
   }
   for(const producer of names){
    const reader=names.find(name=>name!==producer)!;
    const producerValue=fixture.numeric[producer]!,readerValue=fixture.numeric[reader]!;
    const escape=(value:string)=>value.replace(/[.*+?^$${}()|[\]\\]/g,"\\$&");
    const withoutProducer=fixture.args.replace(new RegExp("(^|,)"+producer+":"+escape(producerValue)+"(?=,|$)"),"").replace(/^,/,"");
    const args=producer+":"+producerValue+","+withoutProducer.replace(new RegExp("(^|,)"+reader+":"+escape(readerValue)+"(?=,|$)"),"$1"+reader+":."+producer);
    const raw=hoverPrelude+"\n"+roster[key]!.source+args+")";
    const at=raw.lastIndexOf("."+producer)+1;
    const state=createNuiLanguageSession(raw,{stagedRootScalarReferenceRoles:true});
    expect(state.completion(at+1)?.candidates.map(candidate=>candidate.label),key+":"+producer).toContain(producer);
    expect(state.localArgumentHover(at+1),key+":"+producer+" -> "+reader).toMatchObject({range:{from:at,to:at+producer.length},markdown:expect.stringContaining("`number`")});
    eligible.add(producer);
   }
  }
  const expected=[...new Set(fixtures.filter(f=>Object.keys(f.numeric).length>=2).flatMap(f=>Object.keys(f.numeric)))].sort();
  expect([...eligible].sort(),key).toEqual(expected);
 }
});
