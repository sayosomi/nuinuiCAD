import { describe, expect, it } from "vitest";
import { formatDslSourceReference, parseDslSourceReferenceAt, readDslReferencePathSegments, readDslReferencePath } from "./dslReferenceTokens";

const read = (source: string, start = 0) =>
  parseDslSourceReferenceAt(source, start, source.length, { rolePostfix: true });

describe("role-aware source reference token spans (#2320)", () => {
  it("keeps lexical qualification separate from instance/part and geometry selectors", () => {
    const source = "  face::seam::ear.center#start#x + 1.25";
    const parsed = read(source, 2);
    expect(parsed.kind).toBe("valid");
    if (parsed.kind !== "valid") return;
    const { reference } = parsed;
    expect(reference.path).toEqual({ absolute: false, segments: ["face", "seam", "ear"] });
    expect(reference.postfix?.map(part => part.kind === "index" ? [part.kind, part.expression] :
      [part.kind, source.slice(part.markerRange.start, part.markerRange.end),
        source.slice(part.nameRange.start, part.nameRange.end)])).toEqual([
      ["member", ".", "center"], ["geometry", "#", "start"], ["geometry", "#", "x"]
    ]);
    expect(source.slice(parsed.end)).toBe(" + 1.25");
    expect(formatDslSourceReference(reference)).toBe("face::seam::ear.center#start#x");
  });

  it("preserves both optional markers and the existing coalesce boundary", () => {
    const source = "::R?.outline?#length ?? 0";
    const parsed = read(source);
    expect(parsed.kind).toBe("valid");
    if (parsed.kind !== "valid") return;
    expect(parsed.reference.path.absolute).toBe(true);
    expect(parsed.reference.postfix?.map(part => part.kind === "index" ? null :
      [part.kind, part.optional, part.name])).toEqual([["member", true, "outline"], ["geometry", true, "length"]]);
    expect(source.slice(parsed.end)).toBe(" ?? 0");
    expect(formatDslSourceReference(parsed.reference)).toBe("::R?.outline?#length");
  });

  it("preserves collection and geometry-attribute indices at their actual positions", () => {
    const source = "items[i + 1].edge#intermediatePoints[1]#x";
    const parsed = read(source);
    expect(parsed.kind).toBe("valid");
    if (parsed.kind !== "valid") return;
    expect(parsed.reference.postfix?.map(part => part.kind === "index" ? [part.kind, part.expression] :
      [part.kind, part.name])).toEqual([
      ["index", "i + 1"], ["member", "edge"], ["geometry", "intermediatePoints"], ["index", "1"], ["geometry", "x"]
    ]);
    expect(formatDslSourceReference(parsed.reference)).toBe(source);
  });

  it("stops outside the receiver at color, interval, choice and arithmetic boundaries", () => {
    expect(read("#a0b1c2").kind).toBe("invalid");
    for (const source of ["items.length..3", "P#x - 1.5", "P#x + @option"]) {
      const result = read(source);
      expect(result.kind).toBe("valid");
      if (result.kind === "valid") {
        expect(result.reference.source).toBe(source.startsWith("items") ? "items.length" : "P#x");
      }
    }
    const readColorLookingName = read("P#a0b1c2");
    expect(readColorLookingName.kind === "valid" && readColorLookingName.reference.postfix?.[0]).toMatchObject({
      kind: "geometry", name: "a0b1c2"
    });
  });

  it("identifies a missing member and exact unclosed nested index; accepts incomplete caret projection only when requested", () => {
    expect(read("P#").kind).toBe("invalid");
    expect(read("items[foo[1]")).toMatchObject({ kind: "invalid", error: { code: "unterminated-index", range: { start: 5, end: 12 } } });
    const result = parseDslSourceReferenceAt("P#start#", 0, 8, { rolePostfix: true, allowIncompleteProperty: true });
    expect(result.kind).toBe("valid");
    if (result.kind === "valid") {
      expect(result.reference.postfix?.at(-1)).toMatchObject({ kind: "geometry", name: "", markerRange: { start: 7, end: 8 } });
    }
  });
});


it("reads only the compiler-owned path range before a namespace wildcard or subsequent carrier",()=>{
  for(const source of ["::Dest::Moved::*","::Dest::Moved::Another"]){
    const end="::Dest::Moved".length;
    const result=readDslReferencePathSegments(source,0,end);
    expect(result).toEqual({kind:"valid",absolute:true,segments:[
      {name:"Dest",start:2,end:6},{name:"Moved",start:8,end:13}
    ],end});
  }
  expect(readDslReferencePath("::Dest::",0,8).kind).toBe("invalid");
});
