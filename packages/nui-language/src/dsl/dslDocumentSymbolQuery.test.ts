import { describe, expect, it } from "vitest";
import { allConstructionSpecs, parseDslSnapshot } from "../index";
import { queryDslDocumentSymbols } from "./dslDocumentSymbolQuery";

const snapshotFor = (normalizedSource: string, sourceRevision = 7) => ({
  normalizedSource,
  sourceRevision
});

const queryFor = (normalizedSource: string) => {
  const source = snapshotFor(normalizedSource);
  const parsed = parseDslSnapshot(source);
  return {
    parsed,
    symbols: queryDslDocumentSymbols({ source, statements: parsed.statements, sourceMap: parsed.sourceMap })
  };
};

const fingerprint = (value: unknown): string => {
  const serialized = JSON.stringify(value);
  if (serialized === undefined) throw new Error("Expected a JSON-serializable symbol oracle");
  let hash = 0xcbf29ce484222325n;
  for (let index = 0; index < serialized.length; index += 1) {
    hash ^= BigInt(serialized.charCodeAt(index));
    hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return hash.toString(16).padStart(16, "0");
};

const longNestedSource = (moduleCount: number): string => {
  const lines = ["nui 1"];
  for (let index = 0; index < moduleCount; index += 1) {
    lines.push(
      `module M${index}() {`,
      `  group G${index} {`,
      "    if (true) {",
      `      for i in range(min: 0, max: 1, step: 1) {`,
      `        point P${index} = coordinate(x: 0, y: 0)`,
      "      }",
      "    } else {",
      `      line L${index} = segment(start: (0, 0), end: (1, 1))`,
      "    }",
      "  }",
      "}",
      `instance I${index} = M${index}()`
    );
  }
  lines.push("# edit:");
  return lines.join("\n");
};

describe("DSL document symbol query", () => {
  it("matches the independent Base oracle for nested Module, group, THEN/ELSE, for, and leaf ranges", () => {
    const source = [
      "nui 1",
      "# é😀",
      "module Sleeve() {",
      "  group Panel {",
      "    if (true) {",
      "      for i in range(min: 0, max: 1, step: 1) {",
      "        point Top = coordinate(x: 0, y: 0)",
      "      }",
      "    } else {",
      "      line Seam = segment(start: (0, 0), end: (1, 1))",
      "    }",
      "  }",
      "}",
      "instance Cut = Sleeve()"
    ].join("\n");

    expect(queryFor(source).symbols).toEqual([
      {
        name: "Sleeve", detail: "module", kind: "module",
        range: { from: 12, to: 239 }, selectionRange: { from: 19, to: 25 },
        children: [{
          name: "Panel", detail: "group", kind: "namespace",
          range: { from: 30, to: 237 }, selectionRange: { from: 38, to: 43 },
          children: [{
            name: "if (true)", detail: "if", kind: "namespace",
            range: { from: 46, to: 233 }, selectionRange: { from: 50, to: 52 },
            children: [
              {
                name: "THEN", detail: "then", kind: "namespace",
                range: { from: 46, to: 161 }, selectionRange: { from: 50, to: 52 },
                children: [{
                  name: "for i", detail: "for", kind: "namespace",
                  range: { from: 62, to: 160 }, selectionRange: { from: 68, to: 71 },
                  children: [{
                    name: "Top", detail: "point", kind: "property",
                    range: { from: 110, to: 152 }, selectionRange: { from: 124, to: 127 },
                    children: []
                  }]
                }]
              },
              {
                name: "ELSE", detail: "else", kind: "namespace",
                range: { from: 161, to: 233 }, selectionRange: { from: 161, to: 173 },
                children: [{
                  name: "Seam", detail: "line", kind: "field",
                  range: { from: 174, to: 227 }, selectionRange: { from: 185, to: 189 },
                  children: []
                }]
              }
            ]
          }]
        }]
      },
      {
        name: "Cut", detail: "instance", kind: "object",
        range: { from: 240, to: 263 }, selectionRange: { from: 249, to: 252 }, children: []
      }
    ]);
  });

  it("preserves the complete independent Base symbol tree for a 1,502-line nested source", () => {
    const source = longNestedSource(125);
    const { parsed, symbols } = queryFor(source);
    const nodeCount = (nodes: typeof symbols): number =>
      nodes.reduce((count, node) => count + 1 + nodeCount(node.children), 0);

    expect(source.split("\n")).toHaveLength(1502);
    expect(parsed.statements).toHaveLength(1501);
    expect(symbols).toHaveLength(250);
    expect(nodeCount(symbols)).toBe(1125);
    // Preserve the independent original full-tree oracle except the
    // explicitly approved display-only kind labels.
    const oldDetail=(nodes:typeof symbols):typeof symbols=>nodes.map(node=>{
      if(node.kind==="module")expect(node.detail).toBe("module");
      if(node.kind==="object")expect(node.detail).toBe("instance");
      const branch=node.name==="THEN"?"then":node.name==="ELSE"?"else":node.name.startsWith("if (")?"if":node.name.startsWith("for ")?"for":null;
      if(branch)expect(node.detail).toBe(branch);
      return {...node,detail:node.kind==="module"||node.kind==="object"||branch?"":node.detail,children:oldDetail(node.children)};
    });
    expect(fingerprint(oldDetail(symbols))).toBe("1aa914991657f1ee");
  });

  it("matches independent Base oracles for empty and partially invalid input", () => {
    const empty = queryFor("nui 1\n");
    const partial = queryFor("nui 1\nnamespace Draft {\n  if (true) {\n    point Broken =");

    expect(empty.symbols).toEqual([]);
    expect(fingerprint(empty.symbols)).toBe("09612b07b5ecb5a5");
    expect(partial.parsed.statements).toHaveLength(3);
    expect(partial.symbols).toHaveLength(1);
    expect(partial.symbols).toEqual([{name:"Draft",detail:"namespace",kind:"namespace",
      range:{from:6,to:56},selectionRange:{from:16,to:21},children:[
        {name:"if (true)",detail:"if",kind:"namespace",range:{from:24,to:56},selectionRange:{from:26,to:28},children:[
          {name:"THEN",detail:"then",kind:"namespace",range:{from:24,to:56},selectionRange:{from:26,to:28},children:[]}
        ]}
      ]}]);
  });

  it("rejects a source map or statement set from a different revision", () => {
    const source = snapshotFor("nui 1\nnamespace G {\n  point P = coordinate(x: 0, y: 0)\n}");
    const parsed = parseDslSnapshot(source);

    expect(queryDslDocumentSymbols({
      source: { ...source, sourceRevision: source.sourceRevision + 1 },
      statements: parsed.statements,
      sourceMap: parsed.sourceMap
    })).toEqual([]);
  });
});

it.each([0,1,2,4,5])("projects namespace ownership at depth %i and never duplicates set members",depth=>{
  const names=Array.from({length:depth},(_,i)=>"N"+i),path=depth?names.join("::")+"::":"";
  const text=["nui 1","point Root=coordinate(x:9,y:9)",...names.map(name=>"namespace "+name+" {"),
    "point Tip=coordinate(x:1,y:2)","line Edge=segment(start:Tip,end:(4,2))",...names.map(()=>"}"),
    "group One=["+path+"Edge]","group Two=[One,"+path+"Edge]"].join("\n");
  const source=snapshotFor(text),parsed=parseDslSnapshot(source,true,true);
  expect(parsed.diagnostics).toEqual([]);
  const symbols=queryDslDocumentSymbols({source,statements:parsed.statements,sourceMap:parsed.sourceMap});
  const setNodes=symbols.slice(-2);
  expect(setNodes.map(node=>[node.name,node.kind,node.children])).toEqual([["One","constant",[]],["Two","constant",[]]]);
  if(depth){
    let node=symbols[1]!;
    for(const [i,name] of names.entries()){
      expect(node).toMatchObject({name,kind:"namespace",detail:"namespace"});
      expect(text.slice(node.selectionRange.from,node.selectionRange.to)).toBe(name);
      expect(text.slice(node.range.from,node.range.to).trimEnd().endsWith("}")).toBe(true);
      if(i===depth-1)expect(node.children.map(child=>child.name)).toEqual(["Tip","Edge"]);
      else {expect(node.children).toHaveLength(1);node=node.children[0]!;}
    }
  }else expect(symbols.map(node=>node.name)).toEqual(["Root","Tip","Edge","One","Two"]);
});

it("identifies namespace versus instance and both generated declaration heads without duplicating members",()=>{
  const text=["nui 1","module Maker() {"," point Origin=coordinate(x:0,y:0)"," export { Origin }","}",
    "namespace Same {"," point A=coordinate(x:0,y:0)"," point B=coordinate(x:10,y:0)",
    " line Rail=segment(start:A,end:B)","}",
    "namespace Instances {"," instance Same=Maker()","}","namespace Extracts {",
    " extract Same(source: ::Same::Rail,parts:[Part: ::Same::A..::Same::B])","}","namespace Copies {",
    " transformCopy Same(startPoint:(0,0),endPoint:(10,0),parts:[Part: ::Same::Rail])","}",
    "group Set=[Same::Rail]"].join("\n");
  const source=snapshotFor(text),parsed=parseDslSnapshot(source,true,true);
  expect(parsed.diagnostics).toEqual([]);
  const symbols=queryDslDocumentSymbols({source,statements:parsed.statements,sourceMap:parsed.sourceMap});
  const heads=[symbols.find(n=>n.name==="Same")!,...["Instances","Extracts","Copies"].map(name=>symbols.find(n=>n.name===name)!.children.find(n=>n.name==="Same")!)];
  expect(heads.map(head=>[head.name,head.detail,head.kind])).toEqual([
    ["Same","namespace","namespace"],["Same","instance","object"],["Same","extract","object"],["Same","transformCopy","object"]
  ]);
  for(const head of heads)expect(text.slice(head.selectionRange.from,head.selectionRange.to)).toBe("Same");
  expect(symbols.find(n=>n.name==="Maker")?.detail).toBe("module");
  expect(symbols.find(n=>n.name==="Set")?.detail).toBe("group (geometry set)");
  for(const head of heads.slice(2))expect(head.children.map(n=>n.name)).toEqual(["Part"]);
});

it("#2990 parsed statement-kind census and every displayed detail cover modern and retained diagnostic-only syntax",()=>{
  const current=[
    "nui 1",'import "./lib.nui" as lib',"export lib::Pocket","record R(x:number) {","const C:number=x+1","}",
    "style Ink {","width:2px,","}","layer Draft","namespace N {","point A=coordinate(x:0,y:0)","}",
    "group Set=[N::A]","apply Set(style:Ink)","panel Cut(outline:[A: Rail])","layout Paper {","place Set(at:(0,0))","}",
    "svg S(layout:Paper,layers:[Draft])","print P(layout:Paper,layers:[Draft],paper:a4,overlap:0)",
    "module M() {","const N:number=2","point A=coordinate(x:0,y:0)","export { A }","}",
    "instance I=M()","const instance J=M()","example {","point P=coordinate(x:0,y:0)","}",
    "for i in range(min:0,max:1,step:1) carry count:number=0 {","next count=count+1","}",
    "if (true) {","point Then=coordinate(x:1,y:1)","} else {","point Else=coordinate(x:2,y:2)","}",
    "point A=coordinate(x:0,y:0)","point B=coordinate(x:10,y:0)","line Rail=segment(start:A,end:B)",
    "curve Bezier=bezier(start:A,end:B)","arc Round=arc(center:A,radius:3,start:0,end:90)",
    'text Label=label(text:"x",anchor:A)','image Image=image(source:"image.png",origin:A)',
    "path Plain=from(source:Rail)","point = coordinate(x:0,y:0)",
    "extract E(source:Rail,parts:[Part:A..B])","transformCopy T(startPoint:A,endPoint:B,parts:[Part:Rail])","move A(from:A,to:B)"
  ].join("\n");
  const retained="nui 1\ngroup G {\npoint P=coordinate(x:0,y:0)\n}\nstyle Ink {\nfor @Print {\nwidth:2px,\n}\n}";
  const source=snapshotFor(current),parsed=parseDslSnapshot(source,true,true);
  const legacy=queryFor(retained);
  const census={
    version:"hidden",import:"hidden",fileReExport:"hidden",recordDefinition:"hidden",recordComputedField:"hidden",
    modifierDefinition:"style",modifierProperty:"hidden",modifierProfileBlock:"hidden",layerDeclaration:"hidden",
    namespace:"namespace",element:"dynamic",geometrySet:"group (geometry set)",geometrySetApply:"hidden",
    sewing:"hidden",layout:"hidden",place:"hidden",svg:"hidden",print:"hidden",moduleDefinition:"module",typedDeclaration:"const",
    moduleExportBlock:"hidden",moduleInstance:"instance / const instance",example:"example",next:"hidden",
    extract:"extract / transformCopy",transformation:"hidden",blockEnd:"hidden",blockElse:"hidden",group:"group"
  } as const satisfies Record<import("./dslTypes").DslStatement["kind"],string>;
  expect([...new Set([...parsed.statements,...legacy.parsed.statements].map(row=>row.kind))].sort()).toEqual(Object.keys(census).sort());
  const flatten=(nodes:ReturnType<typeof queryDslDocumentSymbols>,parent=""):string[]=>nodes.flatMap(node=>{
    expect(node.detail.trim(),parent+node.name).not.toBe("");
    expect(node.range.from).toBeLessThanOrEqual(node.selectionRange.from);
    expect(node.range.to).toBeGreaterThanOrEqual(node.selectionRange.to);
    const path=parent+node.name;
    return [path+" — "+node.detail,...flatten(node.children,path+"/")];
  });
  expect(flatten(queryDslDocumentSymbols({source,statements:parsed.statements,sourceMap:parsed.sourceMap}))).toEqual([
    "Ink — style","N — namespace","N/A — point","Set — group (geometry set)","M — module","M/N — const","M/A — point",
    "I — instance","J — const instance","example — example","example/P — point","for i — for",
    "if (true) — if","if (true)/THEN — then","if (true)/THEN/Then — point","if (true)/ELSE — else","if (true)/ELSE/Else — point",
    "A — point","B — point","Rail — line","Bezier — curve","Round — arc","Label — text","Image — image",
    "E — extract","E/Part — path","T — transformCopy","T/Part — path"
  ]);
  expect(flatten(legacy.symbols)).toEqual(["G — group","G/P — point","Ink — style"]);
});

it("#2990 canonical construction categories each have an independent visibility/identity classification",()=>{
  const examples:Record<import("./dslConstructions").DslConstructionCategory,{source:string;details:string[];reason?:string}>={
    point:{source:"point P=coordinate(x:0,y:0)",details:["point"]},
    line:{source:"line L=segment(start:(0,0),end:(1,1))",details:["line"]},
    curve:{source:"curve C=bezier(start:(0,0),end:(1,1))",details:["curve"]},
    arc:{source:"arc A=arc(center:(0,0),radius:1,start:0,end:90)",details:["arc"]},
    text:{source:'text T=label(text:"X",anchor:(0,0))',details:["text"]},
    image:{source:'image I=image(source:"x.png",origin:(0,0))',details:["image"]},
    path:{source:"path P=from(source:Rail)",details:[],reason:"maintain current path-category declaration visibility; generated path members have authored heads"},
    group:{source:"group G=[Rail]",details:["group (geometry set)"]},
    if:{source:"if (true) {\n} else {\n}",details:["if"]},
    for:{source:"for i in range(min:0,max:1,step:1) {\n}",details:["for"]},
    transformation:{source:"move Rail(from:(0,0),to:(1,1))",details:[],reason:"no independent declaration"},
    mutation:{source:"edge(end1:Rail#end,end2:Rail#start)",details:[],reason:"retired bare mutation schema, not independent declaration"}
  };
  expect([...new Set(allConstructionSpecs().map(spec=>spec.category))].sort()).toEqual(Object.keys(examples).sort());
  for(const [key,row] of Object.entries(examples)){
    const source=snapshotFor("nui 1\n"+row.source),parsed=parseDslSnapshot(source,true,true);
    const actual=queryDslDocumentSymbols({source,statements:parsed.statements,sourceMap:parsed.sourceMap});
    expect(actual.map(symbol=>symbol.detail),key).toEqual(row.details);
    if(!row.details.length)expect(row.reason,key).toBeTruthy();
  }
});

it("#2990 Symbol display keeps authored Unicode selections and safe partial structure independently of version errors",()=>{
  for(const prefix of ["nui 1\n","nui 2\n","nui 1\nnui 2\n",""]){
    const source=prefix+"namespace Å {\n style 日本語 {\n width:1px,\n }\n point 雪=coordinate(x:0,y:0)\n}";
    const {symbols}=queryFor(source);
    const namespace=symbols[0]!;
    expect(namespace).toMatchObject({name:"Å",detail:"namespace"});
    expect(namespace.children.map(node=>[node.name,node.detail])).toEqual([["日本語","style"],["雪","point"]]);
    for(const node of [namespace,...namespace.children]){
      expect(node.selectionRange).toEqual({from:source.indexOf(node.name),to:source.indexOf(node.name)+node.name.length});
    }
    expect(queryFor(prefix).symbols).toEqual([]);
  }
});
