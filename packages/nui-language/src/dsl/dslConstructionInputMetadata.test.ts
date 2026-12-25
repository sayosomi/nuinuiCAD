import { allConstructionSpecs } from "./dslConstructions";
import { describe, expect, it } from "vitest";
import { parseDslSnapshot } from "./dslParser";
import { constructionInputMetadata } from "./dslConstructionInputMetadata";

const parse = (declaration: string) => {
  const parsed = parseDslSnapshot({ normalizedSource: ["nui 1", declaration, ""].join("\n"), sourceRevision: 1 });
  const statement = parsed.statements.find(candidate => candidate.kind === "element");
  if (!statement) throw new Error("Missing parsed geometry");
  return statement;
};

describe("compiler construction-input metadata", () => {
  it.each([
    ["point P = onLine(from: Center.end, distance: offset + 5)", "distance", "distance", "offset + 5"],
    ["point P = onLine(from: Center.end, ratio: 0.25)", "ratio", "ratio", "0.25"],
    ["point P = offset(from: A, dx: Width + 1, dy: 0)", "dx", "dx", "Width + 1"],
    ["point P = polar(from: A, angle: 30, distance: 2 * Width)", "angle", "angleDeg", "30"]
  ])("keeps the authored expression and mapped key of %s", (line, argument, parameterKey, expression) => {
    const start = line.indexOf(expression, line.indexOf(argument + ":"));
    expect(constructionInputMetadata(parse(line), argument)).toEqual({
      kind: "number", parameterKey, authored: {
        source: expression, sourceSpan: { start, end: start + expression.length }
      }
    });
  });

  it("separates omitted and unknown keys from an unsupported known gate", () => {
    const statement = parse("point P = onLine(from: Center.end, ratio: 0.5, visible: false)");
    expect(constructionInputMetadata(statement, "distance")).toEqual({ kind: "number", parameterKey: "distance" });
    expect(constructionInputMetadata(statement, "radius")).toEqual({ kind: "unknown" });
    expect(constructionInputMetadata(statement, "visible")).toEqual({ kind: "unsupported", parameterKey: "visible" });
    expect(constructionInputMetadata(undefined, "distance")).toEqual({ kind: "unknown" });
  });

  it("preserves the geometry interface and authored argument", () => {
    const line = "point P = offset(from: A, dx: 0, dy: 0)";
    const start = line.indexOf("A");
    expect(constructionInputMetadata(parse(line), "from")).toMatchObject({
      kind: "geometry", interfaceType: "point", parameterKey: "fromPoint",
      authored: { source: "A", sourceSpan: { start, end: start + 1 } }
    });
  });
});

it.each([
 ["const P: point = onLine(from: Center#end, distance: offset + 5)","distance","distance","offset + 5"],
 ["const P: point = polar(from: A, angle: 30, distance: 1)","angle","angleDeg","30"],
 ["const L: path = polar(start: A, angle: 160, length: 10)","angle","angleDeg","160"]
])("#2959 joins const input metadata to the exact original expression: %s",(source,argument,parameterKey,expression)=>{
 const parsed=parseDslSnapshot({normalizedSource:"nui 1\n"+source,sourceRevision:1},true);
 const statement=parsed.statements.find(row=>row.kind==="typedDeclaration");
 const start=source.indexOf(expression,source.indexOf(argument+":"));
 expect(constructionInputMetadata(statement,argument)).toEqual({kind:"number",parameterKey,
   authored:{source:expression,sourceSpan:{start,end:start+expression.length}}});
});
it("#2959 exposes only direct named inputs, not aliases/branches or omitted defaults",()=>{
 const get=(source:string)=>parseDslSnapshot({normalizedSource:"nui 1\n"+source,sourceRevision:1},true)
   .statements.find(row=>row.kind==="typedDeclaration");
 expect(constructionInputMetadata(get("const L: path = L0"),"angle")).toEqual({kind:"unknown"});
 expect(constructionInputMetadata(get("const L: path = if(true){polar(start:A,angle:1,length:2)}else{polar(start:A,angle:3,length:4)}"),"angle")).toEqual({kind:"unknown"});
 expect(constructionInputMetadata(get("const L: path = arc(center: A, radius: 5, start: 0, end:90)"),"direction")).toMatchObject({kind:"unsupported"});
 expect(constructionInputMetadata(get("const P: point=offset(from:A,dx:1,dy:2)"),"from")).toMatchObject({
   kind:"geometry",interfaceType:"point",authored:{source:"A"}});
});

describe("registry reflection parity for all pure-construction argument roles",()=>{
 const specs=allConstructionSpecs().filter(spec=>spec.pureValueInterface);
 const cases=specs.flatMap(spec=>spec.args.map(arg=>({spec,arg})));
 it.each(cases)("$spec.category.$spec.construction.$arg.arg",({spec,arg})=>{
   // Supply every required named argument and the independently selected
   // argument being reflected. Other alternatives in an exclusive group
   // remain omitted; this tests the parser-owned authored argument receipt.
   const args=spec.args.filter(other=>other===arg||other.required).filter(other=>
     other===arg||!spec.exclusiveGroups?.some(group=>group.includes(arg.arg)&&group.includes(other.arg)));
   const value=(key:string)=>["paths","sources","points"].includes(key)?"[A,B]":key==="intermediates"?"[]":"2";
   const call=spec.construction+"("+args.map(other=>other.arg+":"+value(other.arg)).join(",")+")";
   const source=(prefix:string)=>parseDslSnapshot({normalizedSource:"nui 1\n"+prefix+call,sourceRevision:1},true)
     .statements.find(row=>row.kind==="element"||row.kind==="typedDeclaration");
   const drawable=constructionInputMetadata(source(spec.category+" Candidate="),arg.arg);
   const immutable=constructionInputMetadata(source("const Candidate:"+spec.pureValueInterface+"="),arg.arg);
   expect(drawable.kind).not.toBe("unknown");
   expect(immutable.kind).toBe(drawable.kind);
   if(drawable.kind!=="unknown"&&immutable.kind!=="unknown")expect(immutable.parameterKey).toBe(drawable.parameterKey);
   if(immutable.kind==="number"||immutable.kind==="geometry"){
     expect(immutable.authored?.source).toBe(value(arg.arg));
     expect(drawable.kind).toBe(immutable.kind);
   }
 });
});
