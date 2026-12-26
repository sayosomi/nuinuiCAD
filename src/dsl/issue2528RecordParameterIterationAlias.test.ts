import { describe, expect, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext } from "@nuinuicad/nui-language";
import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost, moduleDeclarationContributor, savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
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

describe("#2528 saved nominal parameter aliases", () => {
  it.each([
    ["Pair", "Pair", true], ["Pair?", "Pair?", true], ["Pair", "Pair?", true],
    ["Pair?", "Pair", false], ["Pair", "Twin", false]
  ] as const)("%s -> %s", async (parameter, alias, valid) => {
    const library = [
      "nui 1", "export record Pair(x:number)", "export record Twin(x:number)",
      `export module Scan(items:${parameter}[]){`,
      "for item in items {", `const typed:${alias}=item`, "}", "}"
    ].join("\n");
    const source = [
      "nui 1", 'import "./provider.nui" as lib',
      parameter.endsWith("?") ? "const Inputs:lib::Pair?[]=[lib::Pair(x:2),none]" : "const Inputs:lib::Pair[]=[lib::Pair(x:2)]",
      "instance One=lib::Scan(items:Inputs)"
    ].join("\n");
    const root = { kind: "root-current" as const, sourceRevision: 7, normalizedSource: source, documentId: documentIdFromHost("file:///2528/root.nui") };
    const dependency = documentIdFromHost("file:///2528/provider.nui");
    const graph = await buildMultiDocumentImportGraph({
      root, stagedAuthoredEndpoint: true, declarationContributors:[moduleDeclarationContributor],
      loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",documentId:dependency,
        savedSourceFingerprint:savedSourceFingerprintFromHost("2528-provider"),normalizedSource:library}})}
    });
    const artifact = graph.nodes.get(root.documentId)!.artifact;
    const provider = graph.nodes.get(dependency)!.artifact;
    const context = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }));
    const compiled = compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:7,
      moduleRuntimeContext:context,namespaceTransition:true,stagedRootScalarReferenceRoles:true});
    expect(context.valid).toBe(valid);
    const semantic = provider.sourceLexicalNamespace.recordSemanticAnalysis!;
    if (valid) {
      expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
      const typed = [...semantic.valuesByStatementId.values()].find(value => value.name === "typed")!;
      const pair = [...semantic.definitionsByStatementId.values()].find(value => value.name === "Pair")!;
      expect(typed.typeIdentity).toBe(pair.statementId);
      expect(typed.reference?.targetTypeIdentity).toBe(pair.statementId);
      expect(typed.reference?.iterationStatementId).toBeTruthy();
    } else {
      const code = alias === "Twin" ? "record-nominal-type-mismatch" : "record-reference-not-record";
      const issue = semantic.diagnostics.find(d => d.code === code);
      expect(issue?.physicalSpan?.segments.map(span => library.slice(span.from,span.to))).toEqual(["item"]);
    }
  });
});
