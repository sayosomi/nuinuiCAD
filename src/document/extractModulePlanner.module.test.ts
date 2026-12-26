import { describe, expect, it } from "vitest";
import { compileDslDocument, type CompiledDslDocument } from "@nuinuicad/nui-language";
import { createDslSemanticOccurrenceIndex, dslSemanticIdentityKey } from "@nuinuicad/nui-language";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import { planExtractModule } from "@nuinuicad/nui-language/document";
import { applyLineSplices } from "@nuinuicad/nui-language/document";

const REVISION = 98;

const compileCurrent = (source: string, idPrefix = "extract-module", authored?: true): CompiledDslDocument => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: REVISION }, authored);
  const ids = new Map(parsed.statements.map((_, index) => [index, `${idPrefix}:${index}`]));
  const compiled = compileDslDocument(source, {
    preparsed: parsed,
    stagedRootScalarReferenceRoles: authored,
    sourceRevision: REVISION,
    assignedElementIds: ids,
    assignedStatementIds: ids
  });
  expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  expect(compiled.bindingIssueDiagnostics?.filter((diagnostic) => diagnostic.severity === "error") ?? []).toEqual([]);
  expect(compiled.statementMap).not.toBeNull();
  return compiled;
};

const statementIdAt = (compiled: CompiledDslDocument, index: number): string => {
  const id = compiled.statementMap?.statementIdByStatementIndex?.get(index);
  if (!id) throw new Error(`missing statement id at ${index}`);
  return id;
};

const planAt = (
  source: string,
  index: number,
  names: { moduleName?: string; instanceName?: string; authored?: true } = {}
) => {
  const compiled = compileCurrent(source, undefined, names.authored);
  return {
    compiled,
    result: planExtractModule({
      source: { normalizedSource: source, sourceRevision: REVISION },
      compiled,
      statementIds: [statementIdAt(compiled, index)],
      moduleName: names.moduleName ?? "Extracted",
      instanceName: names.instanceName ?? "Part"
    })
  };
};

const expectRejectedWithoutPatch = (result: ReturnType<typeof planAt>["result"], code?: string) => {
  expect(result.status).toBe("rejected");
  if (result.status !== "rejected") return;
  if (code) expect(result.code).toBe(code);
  expect("splices" in result).toBe(false);
};

const expectCleanTransformedSource = (
  source: string,
  result: ReturnType<typeof planAt>["result"]
): string => {
  expect(result.status).toBe("planned");
  if (result.status !== "planned") return source;
  const transformed = applyLineSplices(source, result.splices);
  compileCurrent(transformed, "extract-module-transformed");
  return transformed;
};

describe("planExtractModule checkpoint 8 Module structures", () => {
  const namespaceFixture = (sameNames: boolean, ordinary?: string) => [
    "nui 1", "record Config(amount: number)", "module Outer(config: Config) {",
    `  style ${sameNames ? "Extracted" : "Ink"} {`, "    width: 2px,", "  }",
    `  layer ${sameNames ? "Part" : "Seam"}`,
    `  layer ${sameNames ? "config__extract" : "GuideLayer"}`,
    `  line Guide[${sameNames ? "Extracted" : "Ink"}] in ${sameNames ? "Part" : "Seam"} = segment(start: (0, 0), end: (8, 0))`,
    ...(ordinary ? [`  const ${ordinary}: number = 2`] : []),
    "  const inside: number = config.amount + 1", "}"
  ].join("\n");

  const planNamespaceFixture = (source: string) => {
    const prepared = compileCurrent(source, undefined, true);
    const selection = prepared.statements.findIndex(statement => statement.name === "inside");
    expect(selection).toBeGreaterThan(0);
    return planAt(source, selection, { authored: true });
  };

  it.each([
    ["distinct names", false, undefined, "config__extract"],
    ["same Style and Layer names", true, undefined, "config__extract"],
    ["same names plus an ordinary parameter-name occupant", true, "config__extract", "config__extract2"]
  ] as const)("#2040 generates exact Module, instance and Record parameter identities with %s",
    (_case, sameNames, ordinary, parameter) => {
      const source = namespaceFixture(sameNames, ordinary);
      const { compiled, result } = planNamespaceFixture(source);
      if (result.status !== "planned") throw new Error(JSON.stringify(result));
      const outer = compiled.statements.findIndex(statement => statement.kind === "moduleDefinition" && statement.name === "Outer");
      const outerSlot = { kind: "module", target: { kind: "moduleParameter", slot: {
        definitionStatementId: statementIdAt(compiled, outer), parameterIndex: 0
      } } } as const;
      const record = compiled.statements.findIndex(statement => statement.name === "Config");
      expect(result.dependencies).toEqual([expect.objectContaining({
        name: "config", typeText: "Config", argumentSource: "config", identityKey: dslSemanticIdentityKey(outerSlot),
        recordTypeIdentity: statementIdAt(compiled, record)
      })]);
      expect(result.generatedInstance).toMatchObject({ name: "Part", moduleName: "Extracted" });
      const transformed = applyLineSplices(source, result.splices);
      expect(transformed).toBe(source.replace("  const inside: number = config.amount + 1", [
        `  module Extracted(${parameter}: Config) {`,
        `    const inside: number = ${parameter}.amount + 1`,
        "  }",
        `  instance Part = Extracted(${parameter}: config)`
      ].join("\n")));
      const next = compileCurrent(transformed, "extract-2040-next", true);
      const nextOuter = next.statements.findIndex(statement => statement.kind === "moduleDefinition" && statement.name === "Outer");
      const nextExtracted = next.statements.findIndex(statement => statement.kind === "moduleDefinition" && statement.name === "Extracted");
      const occurrences = createDslSemanticOccurrenceIndex(next).occurrences;
      const configArg = transformed.lastIndexOf(": config)") + ": ".length;
      const fieldOwner = transformed.indexOf(`${parameter}.amount`);
      expect(occurrences.find(item => item.kind === "reference" && item.from === configArg)?.identity)
        .toEqual({ ...outerSlot, target: { ...outerSlot.target, slot: {
          definitionStatementId: statementIdAt(next, nextOuter), parameterIndex: 0
        } } });
      expect(occurrences.find(item => item.kind === "reference" && item.from === fieldOwner)?.identity)
        .toEqual({ ...outerSlot, target: { ...outerSlot.target, slot: {
          definitionStatementId: statementIdAt(next, nextExtracted), parameterIndex: 0
        } } });
    }
  );

  it.each(["Extracted", "Part"])("#2040 refuses ordinary occupancy of generated name %s", (ordinary) => {
    const { result } = planNamespaceFixture(namespaceFixture(true, ordinary));
    expectRejectedWithoutPatch(result, "name-collision");
  });

  it("extracts a complete root module definition without leaking its parameters or public interface", () => {
    const source = [
      "nui 1",
      "module Outer(input: number) {",
      "  const publicValue: number = input",
      "  module Inner() {",
      "    const local: number = 1",
      "  }",
      "  instance nested = Inner()",
      "  export { publicValue: publicValue }",
      "}"
    ].join("\n");
    const { result } = planAt(source, 1);

    expect(result.status).toBe("planned");
    if (result.status !== "planned") return;
    expect(result.dependencies).toEqual([]);
    expect(result.exports).toEqual([]);
    expect(applyLineSplices(source, result.splices)).toBe([
      "nui 1",
      "module Extracted() {",
      "  module Outer(input: number) {",
      "    const publicValue: number = input",
      "    module Inner() {",
      "      const local: number = 1",
      "    }",
      "    instance nested = Inner()",
      "    export { publicValue: publicValue }",
      "  }",
      "}",
      "instance Part = Extracted()"
    ].join("\n"));
  });

  it("extracts a root module instance, parameterizes ordinary arguments, and keeps its earlier external callee authored", () => {
    const source = [
      "nui 1",
      "module M(anchor: point, width: number) {",
      "  const result: number = width",
      "  export { result: result }",
      "}",
      "point Base = coordinate(x: 0, y: 0)",
      "const width: number = 10",
      "instance Source = M(anchor: Base, width: width)"
    ].join("\n");
    const { result } = planAt(source, 7);

    expect(result.status).toBe("planned");
    if (result.status !== "planned") return;
    expect(result.dependencies.map((dependency) => [dependency.name, dependency.typeText])).toEqual([
      ["Base", "point"],
      ["width", "number"]
    ]);
    expect(result.dependencies.some((dependency) => dependency.name === "M")).toBe(false);
    expect(result.exports).toEqual([]);
    expect(applyLineSplices(source, result.splices)).toContain([
      "module Extracted(Base: point, width: number) {",
      "  instance Source = M(anchor: Base, width: width)",
      "}",
      "instance Part = Extracted(Base: Base, width: width)"
    ].join("\n"));
  });

  it("keeps an immutable geometry-array argument on the existing generated-parameter path", () => {
    const source = [
      "nui 1",
      "module M(lines: line[]) {",
      "}",
      "line Base = segment(start: (0, 0), end: (10, 0))",
      "const lines: line[] = [Base]",
      "instance Source = M(lines: lines)"
    ].join("\n");
    const { result } = planAt(source, 5);

    expect(result.status).toBe("planned");
    if (result.status !== "planned") return;
    expect(result.dependencies.map((dependency) => [dependency.name, dependency.typeText, dependency.argumentSource])).toEqual([
      ["lines", "line[]", "lines"]
    ]);
    expect(applyLineSplices(source, result.splices)).toContain([
      "module Extracted(lines: line[]) {",
      "  instance Source = M(lines: lines)",
      "}",
      "instance Part = Extracted(lines: lines)"
    ].join("\n"));
  });

  it.each([false,true])("#3103 extracts two collection arguments referring to one canonical array exactly once (authored=%s)",authored=>{
    const source=[
      "nui 1","module M(first:line[],second:line[]) {","}",
      "line Base=segment(start:(0,0),end:(10,0))",
      "const lines:line[]=[Base]",
      "instance Source=M(first: lines,second: lines)"
    ].join("\n");
    const {result}=planAt(source,5,{authored:authored?true:undefined});
    expect(result.status,JSON.stringify(result)).toBe("planned");
    if(result.status!=="planned")return;
    expect(result.dependencies.map(dependency=>[dependency.typeText,dependency.argumentSource])).toEqual([["line[]","lines"]]);
    const transformed=applyLineSplices(source,result.splices);
    expect(transformed).toContain("instance Source=M(first: lines,second: lines)");
    expect(transformed).toContain("instance Part = Extracted(lines: lines)");
    expect(compileCurrent(transformed,"3103-two-args",authored?true:undefined).diagnostics).toEqual([]);
  });

  it.each([false,true].flatMap(authored=>["root","two","forward"].map(kind=>({authored,kind}))))(
    "#3103 captures both shorthand caller values and distinct callee labels ($kind, authored=$authored)",({authored,kind})=>{
      const source=kind==="forward"?[
        "nui 1","module M(lines:line[]) {","}","module Outer(lines:line[]) {","  instance Source=M(lines)","}",
        "line L=segment(start:(0,0),end:(10,0))","const lines:line[]=[L]","instance Owner=Outer(lines: lines)"
      ].join("\n"):kind==="two"?[
        "nui 1","module M(first:line[],second:line[]) {","}",
        "line L=segment(start:(0,0),end:(10,0))","const first:line[]=[L]","const second:line[]=[L,L]",
        "instance Source=M(first,second)"
      ].join("\n"):[
        "nui 1","module M(lines:line[]) {","}","line L=segment(start:(0,0),end:(10,0))",
        "const lines:line[]=[L]","instance Source=M(lines)"
      ].join("\n");
      const mode=authored?true:undefined;
      const compiled=compileCurrent(source,undefined,mode);
      const at=compiled.statements.findIndex(statement=>statement.kind==="moduleInstance"&&statement.name==="Source");
      const {result}=planAt(source,at,{authored:mode});
      expect(result.status,JSON.stringify(result)).toBe("planned");
      if(result.status!=="planned")return;
      const expected=kind==="two"?[["first","line[]","first"],["second","line[]","second"]]:[["lines","line[]","lines"]];
      expect(result.dependencies.map(dependency=>[dependency.name,dependency.typeText,dependency.argumentSource])).toEqual(expected);
      const transformed=applyLineSplices(source,result.splices);
      expect(transformed).toContain(kind==="two"?"instance Part = Extracted(first: first, second: second)":"instance Part = Extracted(lines: lines)");
      expect(transformed).toContain(kind==="two"?"instance Source=M(first,second)":"instance Source=M(lines)");
      expect(compileCurrent(transformed,"3103-shorthand",mode).diagnostics).toEqual([]);
    });

  it("preserves nested Module definitions, instances, and loop iteration identities inside a moved Module", () => {
    const source = [
      "nui 1",
      "module Outer(count: number) {",
      "  module Inner() {",
      "    for i in range(min: 0, max: 1, step: 1) {",
      "      const local: number = i",
      "    }",
      "  }",
      "  instance nested = Inner()",
      "}"
    ].join("\n");
    const { result } = planAt(source, 1);

    expect(result.status).toBe("planned");
    if (result.status !== "planned") return;
    expect(result.dependencies).toEqual([]);
    expect(result.exports).toEqual([]);
    const transformed = applyLineSplices(source, result.splices);
    expect(transformed).toContain("module Inner() {");
    expect(transformed).toContain("instance nested = Inner()");
    expect(transformed).toContain("const local: number = i");

    const next = compileCurrent(transformed, "extract-module-next");
    const nextFor = next.statements.findIndex((statement) =>
      statement.kind === "element" && statement.type === "forGroup"
    );
    expect(nextFor).toBeGreaterThanOrEqual(0);
    const nextForId = statementIdAt(next, nextFor);
    expect(createDslSemanticOccurrenceIndex(next).occurrences.filter((occurrence) =>
      occurrence.kind === "reference" &&
      occurrence.identity.kind === "module" &&
      occurrence.identity.target.kind === "moduleIteration" &&
      occurrence.identity.target.statementId === nextForId
    )).toHaveLength(1);
  });

  it.each([
    ["group", [
      "namespace G {",
      "  instance Inside = M()",
      "}"
    ]],
    ["if", [
      "if (true) {",
      "  instance Inside = M()",
      "} else {",
      "}"
    ]],
    ["for", [
      "for i in range(min: 0, max: 1, step: 1) {",
      "  instance Inside = M()",
      "}"
    ]]
  ] as const)("moves Module descendants under selected %s structures", (_label, structure) => {
    const source = ["nui 1", "module M() {", "}", ...structure].join("\n");
    const compiled = compileCurrent(source);
    const index = compiled.statements.findIndex((statement) =>
      (_label === "group" && statement.kind === "namespace") ||
      (_label === "if" && statement.kind === "element" && statement.type === "conditionalGroup") ||
      (_label === "for" && statement.kind === "element" && statement.type === "forGroup")
    );
    expect(index).toBeGreaterThanOrEqual(0);
    const result = planExtractModule({
      source: { normalizedSource: source, sourceRevision: REVISION },
      compiled,
      statementIds: [statementIdAt(compiled, index)],
      moduleName: "Extracted",
      instanceName: "Part"
    });
    expect(result.status).toBe("planned");
    if (result.status !== "planned") return;
    expect(result.dependencies).toEqual([]);
    expect(result.exports).toEqual([]);
    expect(applyLineSplices(source, result.splices)).toContain("instance Inside = M()");
  });

  it("rejects outside references to moved Module definitions and instances atomically", () => {
    const definitionSource = [
      "nui 1",
      "module M() {",
      "}",
      "instance Use = M()"
    ].join("\n");
    expectRejectedWithoutPatch(planAt(definitionSource, 1).result, "unrepresentable-export");

    const instanceSource = [
      "nui 1",
      "module M() {",
      "  const value: number = 1",
      "  export { value: value }",
      "}",
      "instance Use = M()",
      "const outside: number = Use.value"
    ].join("\n");
    expectRejectedWithoutPatch(planAt(instanceSource, 5, { authored: true }).result, "unrepresentable-export");
  });

  it("rejects generated names colliding with moved Module declarations", () => {
    const source = [
      "nui 1",
      "namespace G {",
      "  module Inner() {",
      "  }",
      "  instance Child = Inner()",
      "}"
    ].join("\n");
    expectRejectedWithoutPatch(planAt(source, 1, { moduleName: "Inner" }).result, "name-collision");
    expectRejectedWithoutPatch(planAt(source, 1, { instanceName: "Child" }).result, "name-collision");
  });

  it("accepts a moved Module definition with a record-valued parameter", () => {
    const source = [
      "nui 1",
      "record Config(amount: number)",
      "module M(config: Config) {",
      "}"
    ].join("\n");
    const { result } = planAt(source, 2);
    expect(result.status).toBe("planned");
    if (result.status !== "planned") return;
    expect(result.dependencies).toEqual([]);
    const transformed = expectCleanTransformedSource(source, result);
    expect(transformed).toContain([
      "module Extracted() {",
      "  module M(config: Config) {",
      "  }",
      "}",
      "instance Part = Extracted()"
    ].join("\n"));
  });

  it("extracts a direct nested Module target inside an existing Module", () => {
    const source = [
      "nui 1",
      "module Outer() {",
      "  module Inner() {",
      "  }",
      "}"
    ].join("\n");
    const { result } = planAt(source, 2);
    expect(result.status).toBe("planned");
    if (result.status !== "planned") return;
    expect(result.dependencies).toEqual([]);
    expect(result.exports).toEqual([]);
    const transformed = applyLineSplices(source, result.splices);
    expect(transformed).toBe([
      "nui 1",
      "module Outer() {",
      "  module Extracted() {",
      "    module Inner() {",
      "    }",
      "  }",
      "  instance Part = Extracted()",
      "}"
    ].join("\n"));
    const next = compileCurrent(transformed, "extract-module-candidate");
    const outerIndex = next.statements.findIndex((statement) =>
      statement.kind === "moduleDefinition" && statement.name === "Outer"
    );
    const extractedIndex = next.statements.findIndex((statement) =>
      statement.kind === "moduleDefinition" && statement.name === "Extracted"
    );
    const partIndex = next.statements.findIndex((statement) =>
      statement.kind === "moduleInstance" && statement.name === "Part"
    );
    const outerId = statementIdAt(next, outerIndex);
    const extractedId = statementIdAt(next, extractedIndex);
    const partId = statementIdAt(next, partIndex);
    expect(next.moduleSemanticAnalysis?.instancesByStatementId.get(partId)).toMatchObject({
      callerModuleDefinitionStatementId: outerId,
      calleeResolution: "resolved",
      callee: { definitionStatementId: extractedId }
    });
  });
});
