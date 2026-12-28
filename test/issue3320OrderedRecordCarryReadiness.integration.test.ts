import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { buildRecordImport } from "./issue1439Support";
import { createRustStdioParityClient, fixtureFromSource, optionsFor } from "./evaluationParitySupport";

type Scope = "root" | "example" | "module" | "saved";
type Member = "literal" | "named" | "dependent" | "named-alias";
type Mode = "body" | "direct" | "copy" | "warm" | "dummy";
const members = (kind: Member) => kind === "named-alias"
  ? ["const A:R=R(v:3+N)", "const B:R=R(v:7+N)", "const AAlias:R=A", "const Items:R[]=[AAlias,B]"] : kind === "named"
  ? ["const A:R=R(v:3+N)", "const B:R=R(v:7+N)", "const Items:R[]=[A,B]"]
  : [kind === "literal" ? "const Items:R[]=[R(v:3),R(v:7)]" : "const Items:R[]=[R(v:3+N),R(v:7+N)]"];
const body = (kind: Member, mode: Mode) => [
  ...members(kind),
  ...(mode === "warm" ? ["point Warm=coordinate(x:N,y:0)"] : []),
  "for j in Items carry total:number=0 {",
  "point Follow=coordinate(x:j.v,y:total)",
  ...(mode === "copy" ? ["const V:number=j.v"] : mode === "dummy" ? ["const Dummy:number=4"] : []),
  `next total=total+${mode === "body" ? "1" : mode === "copy" ? "V" : "j.v"}`,
  "}", "point Final=coordinate(x:total,y:0)"
];
const source = (scope: Scope, body: readonly string[], twoFields = false) => ["nui 1", twoFields ? "record R(v:number,w:number)" : "record R(v:number)", ...(
  scope === "root" ? ["const N:number=0", ...body] :
  scope === "example" ? ["example {", "const N:number=0", ...body, "}"] :
  scope === "saved" ? ["export module T(N:number){", ...body, "}"] :
  ["module T(N:number){", ...body, "}", "instance One=T(N:0)", "instance Two=T(N:100)"]
)].join("\n");
const points = (out: ReturnType<typeof evaluateElementsReferencePayload>, name: string) =>
  out.computedGeometry.flatMap(g => g.kind === "point" && g.name.endsWith(name) ? [[g.x, g.y]] : []);

describe("#3320 ordered Record member readiness", () => {
  let rust: ReturnType<typeof createRustStdioParityClient>;
  beforeAll(() => {
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string") throw Error("Missing immutable Rust evaluator");
    rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  });
  afterAll(() => rust?.dispose());
  const evaluate = async (scope: Scope, statements: readonly string[], twoFields = false) => {
    const text = source(scope, statements, twoFields);
    let elements: ReturnType<typeof fixtureFromSource>["elements"], opts: ReturnType<typeof optionsFor>;
    if (scope === "saved") {
      const caller = ["nui 1", 'import "./lib.nui" as lib', "instance One=lib::T(N:0)", "instance Two=lib::T(N:100)"].join("\n");
      const { compiled, errors } = await buildRecordImport(caller, { "lib.nui": text }, undefined, true);
      expect(errors).toEqual([]);
      if (!isLastGoodDslDocument(compiled)) throw Error("Missing canonical saved document");
      elements = compiled.document.elements;
      opts = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex });
    } else {
      const fixture = fixtureFromSource(text, true, true);
      elements = fixture.elements;
      opts = optionsFor(fixture);
    }
    // The authored loop plan must use the same discrete entry as the
    // scalar versions and generated body; a guessed nearest-declaration
    // midpoint may precede the selected Record member versions.
    if (scope === "root" || scope === "example") {
      for (const element of elements) {
        if (element.type !== "forGroup" || !element.carries?.length) continue;
        const owner = opts.forGroupMutationOwnerByElementId?.get(element.id);
        const plan = owner && opts.bindingVersions?.immutableForGroups?.get(owner.ownerStatementId);
        expect(plan?.executionOwner?.entrySourceOrder).toBe(opts.scalarExecutionPositionByElementId?.get(element.id));
      }
    }
    const prepared = prepareRustEvaluation(elements, opts);
    expect(prepared.rustEligible).toBe(true);
    return [evaluateElementsReferencePayload(elements, opts), await rust.evaluateInput(prepared.input)] as const;
  };

  for (const scope of ["root", "example"] as const) {
    for (const kind of ["literal", "named", "dependent", "named-alias"] as const) {
      for (const mode of ["body", "direct"] as const) it(`${scope} ${kind} ${mode} needs no preceding drawable or local const`, async () => {
        for (const [engine, out] of (await evaluate(scope, body(kind, mode))).entries()) {
          expect.soft(out.errors, engine ? "Rust" : "TS").toEqual([]);
          expect.soft(points(out, "Follow"), engine ? "Rust" : "TS").toEqual([[3, 0], [7, mode === "body" ? 1 : 3]]);
          expect.soft(points(out, "Final"), engine ? "Rust" : "TS").toEqual([[mode === "body" ? 2 : 10, 0]]);
        }
      });
    }
    for (const mode of ["copy", "warm", "dummy"] as const) it(`${scope} ${mode} remains an equivalent control`, async () => {
      for (const out of await evaluate(scope, body("dependent", mode))) {
        expect(out.errors).toEqual([]);
        expect(points(out, "Follow")).toEqual([[3, 0], [7, 3]]);
        expect(points(out, "Final")).toEqual([[10, 0]]);
      }
    });
    it(`${scope} prepares each selected field before entry and preserves lazy alternatives`, async () => {
      for (const out of await evaluate(scope, [
        "const Items:R[]=[R(v:if(N==0){3}else{1/0},w:100),R(v:7,w:200)]",
        "for j in Items carry total:number=0 {",
        "point Follow=coordinate(x:j.v,y:total+j.w)",
        "next total=total+j.v", "}", "point Final=coordinate(x:total,y:0)"
      ], true)) {
        expect(out.errors).toEqual([]);
        expect(points(out, "Follow")).toEqual([[3, 100], [7, 203]]);
        expect(points(out, "Final")).toEqual([[10, 0]]);
      }
    });
    it(`${scope} each sequential loop uses its own entry after escaped carry`, async () => {
      for (const out of await evaluate(scope, [
        "const Items:R[]=[R(v:3+N,w:100),R(v:7+N,w:200)]",
        "for j in Items carry first:number=0 {",
        "point Follow=coordinate(x:j.v,y:first)", "next first=first+j.v", "}",
        "const Mid:number=first",
        "const Next:R[]=[R(v:Mid+1,w:1000),R(v:Mid+2,w:2000)]",
        "for j in Next carry second:number=0 {",
        "point Later=coordinate(x:j.v,y:second+j.w)", "next second=second+j.v", "}",
        "point Final=coordinate(x:first,y:second)"
      ], true)) {
        expect(out.errors).toEqual([]);
        expect(points(out, "Follow")).toEqual([[3, 0], [7, 3]]);
        expect(points(out, "Later")).toEqual([[11, 1000], [12, 2011]]);
        expect(points(out, "Final")).toEqual([[10, 23]]);
      }
    });
    it(`${scope} empty Record source preserves the seed`, async () => {
      for (const out of await evaluate(scope, ["const Items:R[]=[]", "for j in Items carry total:number=5 {",
        "point Follow=coordinate(x:j.v,y:total)", "next total=total+j.v", "}", "point Final=coordinate(x:total,y:0)"])) {
        expect(out.errors).toEqual([]);
        expect(points(out, "Follow")).toEqual([]);
        expect(points(out, "Final")).toEqual([[5, 0]]);
      }
    });
    it(`${scope} inactive loop cannot evaluate its poisoned local Record source`, async () => {
      for (const out of await evaluate(scope, ["if(false){", "const Items:R[]=[R(v:1/0)]",
        "for j in Items carry total:number=0 {", "point Follow=coordinate(x:j.v,y:total)",
        "next total=total+j.v", "}", "}", "point Survivor=coordinate(x:42,y:0)"])) {
        expect(out.errors).toEqual([]);
        expect(points(out, "Follow")).toEqual([]);
        expect(points(out, "Survivor")).toEqual([[42, 0]]);
      }
    });
    it(`${scope} poisoned selected field is not replaced by another member`, async () => {
      for (const out of await evaluate(scope, ["const Items:R[]=[R(v:1/0)]", "for j in Items carry total:number=0 {",
        "point Follow=coordinate(x:j.v,y:total)", "next total=total+j.v", "}", "point Final=coordinate(x:total,y:0)"])) {
        expect(out.errors.length).toBeGreaterThan(0);
        expect(points(out, "Follow")).toEqual([]);
        expect(points(out, "Final")).toEqual([]);
      }
    });
  }
  for (const scope of ["module", "saved"] as const) it(`${scope} static independent frames preserve direct field and escaped carry`, async () => {
    for (const out of await evaluate(scope, body("dependent", "direct"))) {
      expect(out.errors).toEqual([]);
      expect(points(out, "Follow")).toEqual([[3, 0], [7, 3], [103, 0], [107, 103]]);
      expect(points(out, "Final")).toEqual([[10, 0], [210, 0]]);
    }
  });
  it("Root ordinary no-carry Record field projection unchanged", async () => {
    for (const out of await evaluate("root", [...members("dependent"), "for j in Items {", "point Follow=coordinate(x:j.v,y:0)", "}"])) {
      expect(out.errors).toEqual([]);
      expect(points(out, "Follow")).toEqual([[3, 0], [7, 0]]);
    }
  });
});
