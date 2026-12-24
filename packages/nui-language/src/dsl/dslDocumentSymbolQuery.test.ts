import { describe, expect, it } from "vitest";
import { parseDslSnapshot } from "../index";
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
            name: "if (true)", detail: "", kind: "namespace",
            range: { from: 46, to: 233 }, selectionRange: { from: 50, to: 52 },
            children: [
              {
                name: "THEN", detail: "", kind: "namespace",
                range: { from: 46, to: 161 }, selectionRange: { from: 50, to: 52 },
                children: [{
                  name: "for i", detail: "", kind: "namespace",
                  range: { from: 62, to: 160 }, selectionRange: { from: 68, to: 71 },
                  children: [{
                    name: "Top", detail: "point", kind: "property",
                    range: { from: 110, to: 152 }, selectionRange: { from: 124, to: 127 },
                    children: []
                  }]
                }]
              },
              {
                name: "ELSE", detail: "", kind: "namespace",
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
    // Preserve the independent original full-tree oracle except the two
    // explicitly approved display-only kind labels.
    const oldDetail=(nodes:typeof symbols):typeof symbols=>nodes.map(node=>{
      if(node.kind==="module")expect(node.detail).toBe("module");
      if(node.kind==="object")expect(node.detail).toBe("instance");
      return {...node,detail:node.kind==="module"||node.kind==="object"?"":node.detail,children:oldDetail(node.children)};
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
        {name:"if (true)",detail:"",kind:"namespace",range:{from:24,to:56},selectionRange:{from:26,to:28},children:[
          {name:"THEN",detail:"",kind:"namespace",range:{from:24,to:56},selectionRange:{from:26,to:28},children:[]}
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
