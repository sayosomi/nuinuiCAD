import {afterAll, beforeAll, expect, inject, it} from "vitest";
import {geometryValueOccurrenceKey} from "@nuinuicad/nui-language";
import {compileFreshCanonicalText, isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildRecordImport} from "./issue1439Support";
import {createRustStdioParityClient} from "./evaluationParitySupport";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {prepareRustEvaluation} from "../src/geometry/rustEvaluationRunner";

type Scope = "root" | "example" | "module" | "saved";
const scopes = ["root", "example", "module", "saved"] as const;
const caller = ["nui 1", 'import "./lib.nui" as lib', "instance One=lib::T(N:0)", "instance Two=lib::T(N:100)"].join("\n");
const multiple = (scope: Scope) => scope === "module" || scope === "saved";
const sourceFor = (scope: Scope, body: readonly string[]) => (
  scope === "root" ? ["nui 1", "const N:number=0", ...body] :
  scope === "example" ? ["nui 1", "example {", "const N:number=0", ...body, "}"] :
  scope === "module" ? ["nui 1", "module T(N:number){", ...body, "}", "instance One=T(N:0)", "instance Two=T(N:100)"] :
  ["nui 1", "export module T(N:number){", ...body, "}"]
).join("\n");
let rust: ReturnType<typeof createRustStdioParityClient>;
beforeAll(() => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string") throw Error("Missing frozen native evaluation binary");
  rust = createRustStdioParityClient(process.cwd(), {prebuiltBinaryPath: binary});
});
afterAll(() => rust?.dispose());
const compile = async (scope: Scope, body: readonly string[]) => {
  const source = sourceFor(scope, body);
  const compiled = scope === "saved" ? (await buildRecordImport(caller, {"lib.nui": source}, undefined, true)).compiled :
    compileFreshCanonicalText(source, true, true).currentCompiled;
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw Error("Missing exact canonical document");
  const elements = compiled.document.elements;
  const options = buildEvaluationOptions({compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex});
  const prepared = prepareRustEvaluation(elements, options);
  expect(prepared.rustEligible).toBe(true);
  return {elements, options, prepared};
};
const A = "const A:point=coordinate(x:23+N,y:41)", B = "const B:point=coordinate(x:31+N,y:47)";
const C = "const C:point[]=[A,B]", I = "const I:number=1", R = "point Result=from(source:Selected)";
const S = (index = "I") => `const Selected:point=from(source:C[${index}])`;
const rows = (scope: Scope, x = 31, y = 47) => multiple(scope) ? [[x,y],[x+100,y]] : [[x,y]];
const sortPoints = (rows: number[][]) => rows.sort((a,b) => a[0]! - b[0]! || a[1]! - b[1]!);
const points = (payload: ReturnType<typeof evaluateElementsReferencePayload>) =>
  sortPoints(payload.computedGeometry.flatMap(g => g.kind === "point" && g.name === "Result" ? [[g.x,g.y]] : []));
const validate = async (scope: Scope, body: readonly string[], expected: readonly (readonly number[])[] | null, construction = "reference") => {
  const {elements, options, prepared} = await compile(scope, body);
  // A and B are coordinate programs; only the authored Selected owns this
  // reference/offset program. Join its exact occurrence keys, not equal shape values.
  const selected = (prepared.input.geometryValueProgram ?? []).filter(entry => entry.construction.kind === construction);
  expect(selected).toHaveLength(multiple(scope) ? 2 : 1);
  if (multiple(scope)) {
    expect(new Set(selected.map(entry => entry.occurrence.sourceStatementId)).size).toBe(1);
    expect(new Set(selected.map(entry => JSON.stringify(entry.occurrence.instancePath))).size).toBe(2);
  }
  const keys = new Set(selected.map(entry => geometryValueOccurrenceKey(entry.occurrence)));
  for (const [engine, payload] of [["TS", evaluateElementsReferencePayload(elements, options)], ["Rust", await rust.evaluateInput(prepared.input)]] as const) {
    const selectedValues = (payload.computedGeometryValues ?? []).filter(entry => keys.has(geometryValueOccurrenceKey(entry.occurrence)));
    if (expected) {
      expect.soft(payload.errors, engine).toEqual([]);
      expect.soft(payload.geometryValueErrors ?? [], engine).toEqual([]);
      expect.soft(points(payload), engine).toEqual(expected);
      expect.soft(new Set(selectedValues.map(entry => geometryValueOccurrenceKey(entry.occurrence))), engine).toEqual(keys);
      expect.soft(sortPoints(selectedValues.flatMap(entry => entry.value.kind === "point" ? [[entry.value.x, entry.value.y]] : [])), engine).toEqual(expected);
      expect.soft(payload.computedGeometry.some(g => g.name === "Selected" || g.name === "A" || g.name === "B"), engine).toBe(false);
    } else {
      expect.soft(points(payload), engine).toEqual([]);
      expect.soft(selectedValues, engine).toEqual([]);
      expect.soft(new Set((payload.geometryValueErrors ?? []).map(entry => geometryValueOccurrenceKey(entry.occurrence))), engine).toEqual(keys);
      expect.soft(payload.errors.filter(error => error.elementName === "Result"), engine).toHaveLength(keys.size);
    }
  }
};

for (const scope of scopes) for (const forward of [true,false]) for (const index of ["I", "1", "I+2", "I+0.5"])
  it(`#3312 ${scope} producer order forward=${forward} index=${index}`, async () => {
    const body = forward ? [S(index),R,A,B,C,I] : [A,B,C,I,S(index),R];
    await validate(scope, body, index === "I+2" || index === "I+0.5" ? null : rows(scope));
  });

for (const scope of scopes) for (const [name,body] of [
  ["collection-prior", [A,B,C,S(),R,I]],
  ["index-prior", [I,S(),R,A,B,C]],
  ["reader-first", [R,I,S(),A,B,C]],
  ["reader-first-value-prior-to-index", [R,S(),A,B,C,I]],
  ["reader-later", [S(),A,B,C,I,R]],
] as const) it(`#3312 ${scope} ${name}`, async () => validate(scope,body,rows(scope)));

for (const scope of ["root","module","saved"] as const) {
  it(`#3312 ${scope} aliased collection and independently selected sibling indices`, async () => {
    const different = multiple(scope);
    const index = different ? "const I:number=if(N==0){0}else{1}" : I;
    await validate(scope, [S(),R,A,B,"const D:point[]=[A,B]","const C:point[]=D",index], different ? [[23,41],[131,47]] : rows(scope));
  });
  it(`#3312 ${scope} immutable offset construction with a selected geometry input`, async () => {
    await validate(scope,["const Selected:point=offset(from:C[I],dx:2,dy:3)",R,A,B,C,I],rows(scope,33,50),"offsetPoint");
  });
  for (const forward of [true,false]) it(`#3312 ${scope} conditional collection keeps an unselected poison branch lazy, forward=${forward}`, async () => {
    const decls = [A,B,"const Flag:boolean=true","const C:point[]=if(Flag){[A,B]}else{[(1/0,47)]}",I];
    await validate(scope,forward?[S(),R,...decls]:[...decls,S(),R],rows(scope));
  });
}

for (const scope of ["root","module"] as const) {
  it(`#3312 ${scope} selected poison is never a successful value`, async () => {
    const {elements, options, prepared} = await compile(scope,[S(),R,A,B,"const Flag:boolean=false","const C:point[]=if(Flag){[A,B]}else{[(1/0,47)]}","const I:number=0"]);
    // The existing TS evaluator may throw the precise failed materialization
    // request for this selected inline coordinate. It is not a successful row.
    try {
      const reference = evaluateElementsReferencePayload(elements,options);
      expect(reference.errors.length + (reference.geometryValueErrors?.length ?? 0)).toBeGreaterThan(0);
      expect(points(reference)).toEqual([]);
    } catch (error) {
      expect(error).toMatchObject({target:{kind:"geometryValue",occurrence:{sourceStatementId:expect.stringContaining(":inline-collection-coordinate:")},geometryType:"point"}});
    }
    const native = await rust.evaluateInput(prepared.input);
    expect(native.errors.length + (native.geometryValueErrors?.length ?? 0)).toBeGreaterThan(0);
    expect(points(native)).toEqual([]);
    const selected = (prepared.input.geometryValueProgram ?? []).filter(entry => entry.construction.kind === "reference");
    const selectedKeys = new Set(selected.map(entry => geometryValueOccurrenceKey(entry.occurrence)));
    expect((native.computedGeometryValues ?? []).some(value => selectedKeys.has(geometryValueOccurrenceKey(value.occurrence)))).toBe(false);
  });
  it(`#3312 ${scope} selector cycle remains a compiler error`, () => {
    const result = compileFreshCanonicalText(sourceFor(scope,[S(),R,A,B,C,"const I:number=Selected#x"]),true,true);
    expect(result.status).toBe("fatal");
    expect(result.currentCompiled.diagnostics.some(d => d.code === "dependency-cycle")).toBe(true);
  });
}
