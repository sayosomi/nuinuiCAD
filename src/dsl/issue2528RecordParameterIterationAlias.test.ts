import { describe, expect, it } from "vitest";
import { fixtureFromSource } from "../../test/evaluationParitySupport";
const sourceFor = (type: string, alias: string, sourceKind: "parameter" | "local" | "root", shadow = false) => {
  const optional = type.endsWith("?");
  const values = optional ? "[Pair(x:2),none,Pair(x:8)]" : "[Pair(x:2),Pair(x:8)]";
  return [
    "nui 1", "record Pair(x:number)", "record Twin(x:number)",
    ...(sourceKind === "root" ? [] : [sourceKind === "parameter" ? `module Scan(items:${type}[]){` : "module Scan() {"]),
    ...(sourceKind === "parameter" ? [] : [`const items:${type}[]=${values}`]),
    ...(shadow ? ["namespace Shadow {", "const items:number[]=[99]"] : []),
    "for item in items {", `const typed:${alias}=item`, "point Mark=coordinate(x:1,y:100)", "}",
    ...(shadow ? ["}"] : []),
    ...(sourceKind === "root" ? [] : ["}", ...(sourceKind === "parameter" ? [`const Inputs:${type}[]=${values}`, "instance One=Scan(items:Inputs)"] : ["instance One=Scan()"])])
  ].join("\n");
};
describe("#2528 nominal type and lexical iteration identity", () => {
  for (const type of ["Pair", "Pair?"]) for (const kind of ["parameter", "local", "root"] as const) {
    it(`${kind}: ${type}`, () => {
      const f = fixtureFromSource(sourceFor(type, type, kind), true, true);
      const semantic = f.compiled!.doc.sourceLexicalNamespace!.recordSemanticAnalysis!;
      const alias = [...semantic.valuesByStatementId.values()].find(value => value.name === "typed")!;
      expect(alias.reference?.name).toBe("item");
      expect(alias.reference?.iterationStatementId).toBeTruthy();
      const definition = [...semantic.definitionsByStatementId.values()].find(value => value.name === "Pair")!;
      expect(alias.typeIdentity).toBe(definition.statementId);
      expect(alias.reference?.targetTypeIdentity).toBe(definition.statementId);
      expect(alias.reference?.valueType).toEqual(type.endsWith("?")
        ? {kind:"optional",valueType:{kind:"record",name:"Pair",identity:definition.statementId}}
        : {kind:"record",name:"Pair",identity:definition.statementId});
      expect(alias.constructor).toBeNull();
      expect(alias.valueExpression).toBeNull();
    });
  }
  const assertDiagnostic = (source: string, code: string) => {
    try {
      fixtureFromSource(source, true, true);
      throw new Error("expected a compile diagnostic");
    } catch (error) {
      const text = String(error).replace(/^Error: parity source failed to compile: /, "");
      const diagnostics = JSON.parse(text) as {code:string;physicalSpan?:{segments:{from:number;to:number}[]}}[];
      const issue = diagnostics.find(diagnostic => diagnostic.code === code);
      expect(issue?.physicalSpan?.segments.map(span => source.slice(span.from, span.to))).toEqual(["item"]);
    }
  };
  it("rejects distinct nominal type at its authored operand", () => {
    assertDiagnostic(sourceFor("Pair", "Twin", "parameter"), "record-nominal-type-mismatch");
  });
  it("rejects optional to required at its authored operand", () => {
    assertDiagnostic(sourceFor("Pair?", "Pair", "parameter"), "record-reference-not-record");
  });
  it("nearest local scalar collection shadows a Record parameter", () => {
    assertDiagnostic(sourceFor("Pair", "Pair", "parameter", true), "record-reference-not-record");
  });
});
