import { describe, expect, it } from "vitest";
import { dslStatementKeywords, isTemplateHoleRecoveryBoundary } from "../../packages/nui-language/src/dsl/dslStatementKeywords";
import { quoteDslString, scanDslSource, splitDslTerms, unquoteDslString } from "@nuinuicad/nui-language";

describe("DSL string escaping", () => {
  it("round-trips newlines and other escaped control characters", () => {
    const value = "first\\second\nthird\rfourth\tfifth\"sixth";
    expect(quoteDslString(value)).toBe('"first\\\\second\\nthird\\rfourth\\tfifth\\"sixth"');
    expect(unquoteDslString(quoteDslString(value))).toBe(value);
  });

  it("does not strip quotes from a qualified reference with quoted segments", () => {
    expect(unquoteDslString('"Outer name"::"Inner name"')).toBe('"Outer name"::"Inner name"');
  });
});

describe("splitDslTerms", () => {
  it("splits whitespace-separated terms with spans", () => {
    const line = "point A = (0, 0)";
    expect(splitDslTerms(line)).toEqual([
      { text: "point", start: 0, end: 5 },
      { text: "A", start: 6, end: 7 },
      { text: "=", start: 8, end: 9 },
      { text: "(0, 0)", start: 10, end: 16 }
    ]);
  });

  it("keeps quoted terms with spaces as one term", () => {
    const line = "const 'バスト 寸法' = 840";
    const terms = splitDslTerms(line);
    expect(terms.map((term) => term.text)).toEqual(["const", "'バスト 寸法'", "=", "840"]);
    expect(terms[1]).toMatchObject({ start: 6, end: 14 });
  });

  it("keeps bracketed lists and parenthesized expressions as one term", () => {
    const terms = splitDslTerms("line seam = offset [AB, BC] distance=-(bust / 4)");
    expect(terms.map((term) => term.text)).toEqual([
      "line",
      "seam",
      "=",
      "offset",
      "[AB, BC]",
      "distance=-(bust / 4)"
    ]);
  });

  it("splits bare braces into standalone structural terms", () => {
    expect(splitDslTerms("group 前身頃 roles=[外周] {").map((term) => term.text)).toEqual([
      "group",
      "前身頃",
      "roles=[外周]",
      "{"
    ]);
    expect(splitDslTerms("} else {")).toEqual([
      { text: "}", start: 0, end: 1 },
      { text: "else", start: 2, end: 6 },
      { text: "{", start: 7, end: 8 }
    ]);
    expect(splitDslTerms("}").map((term) => term.text)).toEqual(["}"]);
  });

  it("splits braces adjacent to other terms", () => {
    expect(splitDslTerms("namespace A{").map((term) => term.text)).toEqual(["namespace", "A", "{"]);
  });

  it("keeps braces inside quotes as part of the term", () => {
    expect(splitDslTerms("text label = \"a { b }\" at=A").map((term) => term.text)).toEqual([
      "text",
      "label",
      "=",
      "\"a { b }\"",
      "at=A"
    ]);
  });

  it("keeps attribute values with quoted strings intact", () => {
    const terms = splitDslTerms("color main \"#ff0000\" name=\"本体 色\" default");
    expect(terms.map((term) => term.text)).toEqual([
      "color",
      "main",
      "\"#ff0000\"",
      "name=\"本体 色\"",
      "default"
    ]);
  });

  it("records spans for terms separated by repeated whitespace", () => {
    const terms = splitDslTerms("const   x  =  5");
    expect(terms).toEqual([
      { text: "const", start: 0, end: 5 },
      { text: "x", start: 8, end: 9 },
      { text: "=", start: 11, end: 12 },
      { text: "5", start: 14, end: 15 }
    ]);
  });
});

describe("nui comment lexical foundation", () => {
  it("recognizes line and non-nesting block comments while leaving hashes in code", () => {
    const source = [
      "point A = coordinate(x: 0, y: 0) // trailing",
      "/* block { [ (",
      "   still block */ point B = coordinate(x: 1, y: 1)",
      "stroke: 1px dotted #ff3355,"
    ].join("\n");
    const scanned = scanDslSource(source);
    expect(scanned.unterminatedBlockComment).toBeNull();
    expect(scanned.lines[0]?.codeText).toBe("point A = coordinate(x: 0, y: 0) ");
    expect(scanned.lines[1]?.codeText).toBe("");
    expect(scanned.lines[2]?.codeText).toContain("point B = coordinate(x: 1, y: 1)");
    expect(scanned.lines[3]?.codeText).toContain("#ff3355");
  });

  it("does not recognize comment markers inside quoted strings", () => {
    const scanned = scanDslSource('text T = label(text: "// /* # */", anchor: none)');
    expect(scanned.lines[0]?.comments).toEqual([]);
    expect(scanned.lines[0]?.codeText).toContain("// /* # */");
  });

  it("reports an unterminated block comment at its opening position", () => {
    expect(scanDslSource("point A = coordinate(x: 0, y: 0)\n  /* not closed").unterminatedBlockComment)
      .toEqual({ line: 2, column: 3 });
  });
});

it("#2924 lexical recovery does not misread keyword-shaped scalar operand punctuation as a declaration",()=>{
  for(const keyword of Object.values(dslStatementKeywords)){
    for(const tail of [" ,"," [0]"," +"," -"," #length"," == 3"," : 3", "?.x"," and (true)"," or true"]){
      expect(isTemplateHoleRecoveryBoundary(keyword+tail,()=>[], '"'),keyword+tail).toBe(false);
    }
  }
});

it.each(["point Later=coordinate(x:1,y:2)","const X: number = 7","line '名前' = segment(start:A,end:B)",
  "namespace G {","module M(x:number) {","if(true) { // comment","for x in range(1,2) {","example {",
  "point P in draft = coordinate(x:1,y:2)","extend AB#end(to:(30,0))","move G::AB(from:(0,0),to:(10,0))","example [Guide] {","edge [A#start,B#end](index:0)","export { Out:A }",'import "./lib.nui" as lib',"layer Mark"])
("#2924 lexical recovery recognizes a positive independent statement header %s",line=>{
  expect(isTemplateHoleRecoveryBoundary(line,()=>[], '"')).toBe(true);
});
