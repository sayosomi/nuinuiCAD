import { describe, expect, it } from "vitest";
import { createNuiLanguageSession } from "@nuinuicad/nui-language";
import { currentCompiledSemanticSnapshotFor } from "@nuinuicad/nui-language/workspace";
import { queryDslSignatureHelp, queryDslCompletion, type DslValueType } from "@nuinuicad/nui-language";

const source = [
  "nui 1",
  "/// @ja",
  "/// ポケットを作る。",
  "/// @en",
  "/// Creates a pocket.",
  "module Pocket(",
  "  /// @ja",
  "  /// 幅。",
  "  /// @en",
  "  /// Width.",
  "  width: number",
  ") {",
  "}",
  "instance Use = Pocket(width: 1)"
].join("\n");

const query = () => {
  const session = createNuiLanguageSession(source);
  const snapshot = { normalizedSource: source, sourceRevision: session.getSourceRevision() };
  const position = source.indexOf("instance Use") + "instance Use = Pocket(width: ".length;
  return {
    session,
    snapshot,
    position,
    semantic: currentCompiledSemanticSnapshotFor(session)
  };
};

describe("Module Signature Help authored documentation", () => {
  it("carries definition and parameter locale variants without changing signature semantics", () => {
    const { snapshot, position, semantic } = query();
    const result = queryDslSignatureHelp({ source: snapshot, position, semantic });

    const signature = result?.signatures[0];
    expect(signature?.name).toBe("Pocket");
    expect(signature?.authoredDocumentation?.variants).toEqual([
      { locale: "ja", markdown: "ポケットを作る。" },
      { locale: "en", markdown: "Creates a pocket." }
    ]);
    expect(signature?.parameters[0]?.authoredDocumentation?.variants).toEqual([
      { locale: "ja", markdown: "幅。" },
      { locale: "en", markdown: "Width." }
    ]);
    expect(result?.activeSignature).toBe(0);
    expect(result?.activeParameter).toBe(0);
  });

  it("fails closed when the semantic source proof is stale", () => {
    const { snapshot, position, semantic } = query();
    if (!semantic) throw new Error("semantic snapshot missing");
    const stale = { ...snapshot, normalizedSource: `${source}\n` };
    expect(queryDslSignatureHelp({ source: stale, position, semantic })).toBeNull();
  });
});

it("#3054 canonical Module parameter types include Record, arrays and optional element types",()=>{
 const rows=["n:number=1",'s:string="x"',"b:boolean=false","c:choice(left,right)=@left","p:point?","l:line?","g:path?","r:R?","nums:number[]?","points:point[]?","labels:string?[]"];
 const raw=["nui 1","record R(x:number)","module M(",
   ...rows.flatMap((row,index)=>[" /// @en"," /// Input "+row.split(":")[0]," "+row+(index===rows.length-1?"":",")]),
   ") {","}","instance I=M(labels:[], n: 2, ",")"].join("\n");
 const session=createNuiLanguageSession(raw),semantic=currentCompiledSemanticSnapshotFor(session);
 const source={normalizedSource:raw,sourceRevision:session.getSourceRevision()},at=raw.indexOf("n: 2")+3;
 expect(semantic?.compiled.diagnostics).toEqual([]);
 const signature=queryDslSignatureHelp({source,position:at,semantic});
 expect(signature?.activeParameter).toBe(0);
 // Canonical type census is recursively checked on the actual semantic
 // parameter types. New types cannot silently become unclassified.
 const applicability={
   number:"argument label + number signature; no parameter-label Hover",
   string:"argument label + string signature; no parameter-label Hover",
   boolean:"argument label + boolean signature; no parameter-label Hover",
   choice:"argument label + choices; no parameter-label Hover",
   point:"argument label + point signature; no parameter-label Hover",
   line:"argument label + line signature; no parameter-label Hover",
   path:"argument label + path signature; no parameter-label Hover",
   record:"argument label + nominal type; no parameter-label Hover",
   array:"argument label + element type; no parameter-label Hover",
   optional:"argument label + optional flag; no parameter-label Hover",
   instanceView:"separate typed-instance fixture below; no parameter-label Hover"
 } as const satisfies Record<DslValueType["kind"]|"instanceView",string>;
 const kinds=(value:DslValueType):string[]=>[value.kind,...(value.kind==="optional"?kinds(value.valueType):value.kind==="array"?kinds(value.elementType):[])];
 const encountered=new Set(semantic!.compiled.moduleSemanticAnalysis!.definitions[0]!.parameters.flatMap(parameter=>parameter.valueType?kinds(parameter.valueType):[]));
 expect([...encountered,"instanceView"].sort()).toEqual(Object.keys(applicability).sort());
 expect(signature?.signatures[0]?.parameters.map(p=>p.authoredDocumentation?.variants[0]?.markdown)).toEqual(rows.map(row=>"Input "+row.split(":")[0]));
 const blank=raw.indexOf("n: 2, ")+ "n: 2, ".length;
 const remaining=queryDslCompletion({source,position:blank,semantic})?.candidates.filter(c=>c.kind==="argumentName")??[];
 expect(remaining.map(c=>c.label)).toEqual(rows.map(row=>row.split(":")[0]).filter(name=>name!=="n"&&name!=="labels"));
 for(const candidate of remaining)expect(candidate.documentation?.variants[0]?.markdown).toBe("Input "+candidate.label);
 expect(signature?.signatures[0]?.parameters.map(({name,type,optional,defaultValue,allowedValues})=>[name,type,optional,defaultValue,allowedValues])).toEqual([
  ["n","number",false,"1",undefined],["s","string",false,'"x"',undefined],["b","boolean",false,"false",["true","false"]],
  ["c","choice(left, right)",false,"@left",["left","right"]],["p","point",true,undefined,undefined],
  ["l","line",true,undefined,undefined],["g","path",true,undefined,undefined],["r","R",true,undefined,undefined],
  ["nums","number[]",true,undefined,undefined],["points","point[]",true,undefined,undefined],["labels","string?[]",false,undefined,undefined]
 ]);
});

it("#3054 typed instance-view parameter shows the exact authored definition path",()=>{
 const raw=["nui 1","namespace G {","module Maker() {"," point P=coordinate(x:0,y:0)"," export { P }","}","}",
  "module Read("," /// @en"," /// Input instance."," source: instance G::Maker",") {","}",
  "instance Provided=G::Maker()","instance Use=Read(source: Provided)"].join("\n");
 const session=createNuiLanguageSession(raw),semantic=currentCompiledSemanticSnapshotFor(session);
 expect(semantic?.compiled.diagnostics).toEqual([]);
 const at=raw.indexOf("Read(source: Provided)")+ "Read(source: ".length;
 const source={normalizedSource:raw,sourceRevision:session.getSourceRevision()};
 expect(queryDslSignatureHelp({source,position:at,semantic})?.signatures[0]?.parameters[0]).toMatchObject({
  name:"source",type:"instance G::Maker",optional:false,authoredDocumentation:{variants:[{locale:"en",markdown:"Input instance."}]}
 });
 const editing=raw.replace("Read(source: Provided)","Read()");
 const editingSession=createNuiLanguageSession(editing);
 const labelAt=editing.lastIndexOf("Read(")+"Read(".length;
 const label=editingSession.completion(labelAt)?.candidates.find(candidate=>candidate.kind==="argumentName"&&candidate.label==="source");
 expect(label).toBeDefined();
 expect(label?.documentation).toEqual({variants:[{locale:"en",markdown:"Input instance."}]});
});
