import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { compileFreshCanonicalText, isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildRecordImport } from "./issue1439Support";
import { createRustStdioParityClient } from "./evaluationParitySupport";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";

const record = "record Pack(xs:number,other:number=5)";
const sourceFor = (lines: readonly string[]) => ["nui 1", ...lines].join("\n");
type Consumer = "point" | "text" | "const";
const consumer = (route: Consumer, expr: string) =>
  route === "text" ? 'text Marker=label(text:"${'+expr+'}",anchor:none,size:3)' :
    route === "const" ? `const N:number=${expr}\npoint Marker=coordinate(x:N,y:0)` :
      `point Marker=coordinate(x:${expr},y:0)`;

describe("#3344 ordinary scalar Record access requires the declared receiver type", () => {
  let rust: ReturnType<typeof createRustStdioParityClient>;
  beforeAll(() => {
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string") throw Error("missing native stdio");
    rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  });
  afterAll(() => rust?.dispose());

  const compile = async (source: string, graph: boolean, saved: Record<string,string> = {}) => {
    if (!graph) return compileFreshCanonicalText(source, true, true).currentCompiled;
    const result = await buildRecordImport(source, saved, undefined, true);
    return result.compiled;
  };
  const expectInvalid = async (source: string, graph: boolean, authoredAccess: string, saved: Record<string,string> = {}) => {
    const doc = await compile(source, graph, saved);
    expect(isLastGoodDslDocument(doc)).toBe(false);
    expect(doc.diagnostics.some(d => d.severity === "error")).toBe(true);
    const exact = doc.diagnostics.find(d => d.presentation?.key === "diagnostic.module-optional-value-required");
    expect(exact).toBeDefined();
    const segments = exact?.physicalSpan?.segments;
    expect(segments?.map(s => source.slice(s.from,s.to)).join("")).toBe(authoredAccess);
    // No admitted compiled consumer or scalar backing for the invalid value.
    expect(doc.document).toBeNull();
  };
  const expectValues = async (source: string, graph: boolean, expected: readonly (number|string)[], saved: Record<string,string> = {}) => {
    const doc = await compile(source, graph, saved);
    if (!isLastGoodDslDocument(doc)) throw Error(JSON.stringify(doc.diagnostics));
    const options = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex });
    const elements = doc.document.elements;
    for (const payload of [evaluateElementsReferencePayload(elements, options), await rust.evaluate(elements, options)]) {
      expect(payload.errors).toEqual([]);
      expect(payload.geometryValueErrors ?? []).toEqual([]);
      expect(payload.computedGeometry.flatMap(g => g.kind === "point" && g.name === "Marker" ? [g.x] :
        g.kind === "text" && g.name === "Marker" ? [g.text] : [])).toEqual(expected);
    }
  };

  for (const graph of [false,true]) for (const route of ["point","text"] as const)
    for (const present of [true,false]) {
      it(`rejects ordinary ${route}, graph=${graph} present=${present}`, async () => {
        const source = sourceFor([record, `const V:Pack?=${present?"Pack(xs:7)":"none"}`,
          "point Independent=coordinate(x:19,y:0)", consumer(route,"V.xs")]);
        await expectInvalid(source, graph, "V.xs");
      });
      it(`explicit optional ${route}, graph=${graph} present=${present}`, async () => {
        await expectValues(sourceFor([record, `const V:Pack?=${present?"Pack(xs:7)":"none"}`,
          consumer(route,"V?.xs ?? 0")]), graph, [route === "text" ? String(present?7:0) : present?7:0]);
      });
    }

  for (const route of ["point","text","const"] as const) for (const graph of [false,true])
    it(`ordinary required alias ${route}, graph=${graph}`, async () => {
      await expectValues(sourceFor([record,"const V:Pack=Pack(xs:7)","const W:Pack=V",consumer(route,"W.xs")]),
        graph, [route === "text" ? "7" : 7]);
    });

  for (const route of ["point","text"] as const) {
    it(`rejects optional alias ${route}`, async () => {
      await expectInvalid(sourceFor([record,"const V:Pack?=Pack(xs:7)","const W:Pack?=V",consumer(route,"W.xs")]),true,"W.xs");
    });
    it(`rejects optional namespace with an independent required neighbor ${route}`, async () => {
      const base = [record,"namespace Left {","const V:Pack?=Pack(xs:7)","}","namespace Right {","const V:Pack=Pack(xs:19)","}"];
      await expectInvalid(sourceFor([...base,consumer(route,"Left::V.xs")]),true,"Left::V.xs");
      await expectValues(sourceFor([...base,consumer(route,"Right::V.xs")]),true,[route === "text" ? "19" : 19]);
    });
    it(`does not unify independent saved nominal receiver types ${route}`, async () => {
      const base = ['import "./left.nui" as left','import "./right.nui" as right',
        "const V:left::Pack?=left::Pack(xs:7)","const V2:right::Pack=right::Pack(xs:19)"];
      const saved = {"left.nui":sourceFor(["export "+record]),"right.nui":sourceFor(["export "+record])};
      await expectInvalid(sourceFor([...base,consumer(route,"V.xs")]),true,"V.xs",saved);
      await expectValues(sourceFor([...base,consumer(route,"V2.xs")]),true,[route === "text" ? "19" : 19],saved);
      await expectValues(sourceFor([...base,consumer(route,"V?.xs ?? 0")]),true,[route === "text" ? "7" : 7],saved);
    });
    it(`conditional optional is not ordinary ${route}`, async () => {
      await expectInvalid(sourceFor([record,"const Flag:boolean=true",
        "const V:Pack?=if(Flag){Pack(xs:7)}else{none}",consumer(route,"V.xs")]),true,"V.xs");
    });
  }

  it("the catalog refuses the declared optional receiver before a present constructor field slot can be bound", async () => {
    const source = sourceFor([record,"const V:Pack?=Pack(xs:7)","const Copy:Pack?=V",
      "const R:Pack=Pack(xs:19)","point Marker=coordinate(x:V.xs,y:Copy.xs)","point Control=coordinate(x:R.xs,y:0)"]);
    const doc = await compile(source,true);
    const catalog = doc.bindingAnalysis?.catalog;
    if (!catalog?.sourceNamespaceBindingResolver) throw Error("missing canonical scalar source catalog");
    const at = doc.statements.length-1;
    const scope = catalog.scopeIndex.scopeOfStatement.get(at) ?? catalog.scopeIndex.rootScopeId;
    const values = doc.sourceLexicalNamespace?.recordSemanticAnalysis?.valuesByStatementId;
    expect(values).toBeDefined();
    for (const name of ["V","Copy"]) {
      const receiver = [...values!.values()].find(candidate => candidate.name === name)!;
      expect(receiver.declaredValueType?.kind).toBe("optional");
      expect(catalog.sourceNamespaceBindingResolver(`${name}.xs`,at,scope)).toEqual({
        kind:"blocked",reason:"optionalValueRequired",declarationKind:"recordValue",statementId:receiver.statementId
      });
    }
    const required = catalog.sourceNamespaceBindingResolver("R.xs",at,scope);
    expect(required).toMatchObject({kind:"resolved",declarationKind:"recordValue"});
    if (required?.kind !== "resolved") throw Error("missing required receiver binding");
    expect(catalog.bindingsById.get(required.bindingId)?.declaredType).toEqual({kind:"number"});
    expect(doc.numericBindings?.size ?? 0).toBe(0);
  });

  for (const route of ["condition","property"] as const)
    it(`the same catalog admission guards ${route} and preserves required reads`, async () => {
      const ordinary = route === "condition" ? ["if (V.ok) {","point Marker=coordinate(x:9,y:0)","}"] :
        ['text Marker=label(text:V.caption,anchor:none,size:3)'];
      const base = "record Pack(caption:string,ok:boolean)";
      await expectValues(sourceFor([base,'const V:Pack=Pack(caption:"hello",ok:true)',...ordinary]),
        false,[route === "condition" ? 9 : "hello"]);
      await expectInvalid(sourceFor([base,'const V:Pack?=Pack(caption:"hello",ok:true)',...ordinary]),
        false,route === "condition" ? "V.ok" : "V.caption");
    });

  for (const scope of ["local","saved"] as const) for (const route of ["point","text"] as const)
    it(`existing optional Module parameter rejection stays closed ${scope} ${route}`, async () => {
      const body = ["export "+record,"export module Read(V:Pack?){",consumer(route,"V.xs"),"}"];
      const local = scope === "local";
      const source = sourceFor(local ? [...body,"instance A=Read(V:Pack(xs:7))","instance B=Read(V:none)"] :
        ['import "./lib.nui" as lib',"instance A=lib::Read(V:lib::Pack(xs:7))","instance B=lib::Read(V:none)"]);
      const doc = await compile(source,true,local?{}:{"lib.nui":sourceFor(body)});
      expect(isLastGoodDslDocument(doc)).toBe(false);
      expect(doc.diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({
        code:local?"module-optional-value-required":"module-semantic-invalid"
      })]));
    });

  for (const graph of [true,false]) for (const present of [true,false])
    it(`typed const ordinary rejection stays rejected graph=${graph} present=${present}`, async () => {
      const doc = await compile(sourceFor([record,`const V:Pack?=${present?"Pack(xs:7)":"none"}`,consumer("const","V.xs")]),graph);
      expect(isLastGoodDslDocument(doc)).toBe(false);
      expect(doc.diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({code:"module-optional-value-required"})]));
    });
});
