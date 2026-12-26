import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { evaluationPayloadToResult } from "../geometry/evaluationPayload";
import { evaluateWithRustOptions } from "../../test/evaluationParitySupport";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { projectCanvasLayerPresentation } from "../model/canvasLayerPresentation";
import { describe, expect, inject, it, vi } from "vitest";
import { dslDocument } from "@nuinuicad/nui-language";
import { compileDslDocument, type CompiledDslDocument } from "@nuinuicad/nui-language";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import { createDslSemanticOccurrenceIndex, dslSemanticIdentityKey } from "@nuinuicad/nui-language";
import { resolveSourceLexicalPath } from "@nuinuicad/nui-language";
import { resolveModuleLexicalPath } from "@nuinuicad/nui-language";
import type { TypedScalarExpression } from "@nuinuicad/nui-language";
import { applyLineSplices } from "@nuinuicad/nui-language/document";
import {
  planInlineModule,
  type InlineModulePolicy,
  type InlineModuleTargetIdentity
} from "@nuinuicad/nui-language/document";

const evaluateWithProvidedRust = (
  elements: Parameters<typeof evaluateWithRustOptions>[1],
  options: Parameters<typeof evaluateWithRustOptions>[2]
) => {
  const prebuiltBinaryPath = inject("rustFixtureParityBinaryPath" as never) as unknown;
  if (typeof prebuiltBinaryPath !== "string" || prebuiltBinaryPath.trim().length === 0) {
    throw new Error("rustFixtureParityBinaryPath was not provided as a non-empty path");
  }
  return evaluateWithRustOptions(process.cwd(), elements, options, { prebuiltBinaryPath });
};

const REVISION = 167;
const DEFAULT_POLICY: InlineModulePolicy = {
  includeHiddenInstances: false,
  includeDisabledInstances: false
};

const compileCurrent = (source: string, prefix = "inline", authored?: true): CompiledDslDocument => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: REVISION }, authored);
  const ids = new Map(parsed.statements.map((_, index) => [index, `${prefix}:${index}`]));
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
  expect(compiled.moduleSemanticAnalysis).toBeDefined();
  return compiled;
};

const targetFor = (compiled: CompiledDslDocument, name: string): InlineModuleTargetIdentity => {
  const index = compiled.statements.findIndex((statement) =>
    statement.kind === "moduleInstance" && statement.name === name
  );
  expect(index).toBeGreaterThanOrEqual(0);
  const statementId = compiled.statementMap?.statementIdByStatementIndex?.get(index);
  if (!statementId) throw new Error(`missing statement identity for ${name}`);
  return { documentKey: null, statementId };
};

const plan = (
  source: string,
  names: readonly string[],
  policy: Partial<InlineModulePolicy> = {}, authored?: true
) => {
  const compiled = compileCurrent(source, undefined, authored);
  const result = planInlineModule({
    source: { normalizedSource: source, sourceRevision: REVISION },
    compiled,
    targets: names.map((name) => targetFor(compiled, name)),
    policy: { ...DEFAULT_POLICY, ...policy }
  });
  return { compiled, result };
};

const geometryTargetIds = (expression: TypedScalarExpression): string[] => {
  switch (expression.kind) {
    case "group":
    case "unary":
      return geometryTargetIds(expression.kind === "group" ? expression.expression : expression.operand);
    case "binary":
      return [...geometryTargetIds(expression.left), ...geometryTargetIds(expression.right)];
    case "call":
      return expression.args.flatMap((argument) => argument.kind === "geometryReference" || argument.kind === "geometryEndpoint"
        ? argument.target ? [argument.target.statementId] : []
        : geometryTargetIds(argument.expression));
    default:
      return [];
  }
};

describe("planInlineModule Checkpoint 1", () => {
  it("preserves caller Style and Layer via an explicit set and copied callee-local Style", () => {
    const source = [
      "nui 1", "layer Finished", "style Ink {", "  color: #6F2F00,", "}",
      "module Shape() {", "  style Ink {", "    width: 2px,", "  }",
      "  line Edge[Ink] = segment(start: (0, 0), end: (10, 0))", "}",
      "instance Copy[Ink] in Finished = Shape() // keep this note"
    ].join("\n");
    const before = plan(source, ["Copy"]);
    expect(before.result.status, before.result.status === "rejected" ? before.result.message : undefined).toBe("planned");
    if (before.result.status !== "planned") return;
    const changed = applyLineSplices(source, before.result.splices);
    expect(changed).toContain("namespace Copy { // keep this note");
    const next = compileCurrent(changed);
    const scope = next.statements.findIndex(stmt => stmt.kind === "namespace" && stmt.name === "Copy");
    const drawable = next.statements.findIndex(stmt => stmt.kind === "element" && stmt.enclosing?.statementIndex === scope);
    const index = next.sourceLexicalNamespace!;
    const operands = [...index.geometrySetApplyPlans!.values()].flatMap(plan => plan.operands);
    expect(operands.filter(item => item.role === "style")).toHaveLength(1);
    expect(operands.filter(item => item.role === "layer")).toHaveLength(1);
    expect(index.styleSelectorsByStatementIndex.get(drawable)?.[0]?.declaration?.statement.enclosing?.statementIndex).toBe(scope);
    const edge = next.document!.elements.find(e => e.name === "Edge")!;
    expect(edge.effectiveApplyLayer).toBeDefined();
  });

  it("preserves assigned instance Layer even when its Module has a different direct Layer", () => {
    const source = [
      "nui 1", "layer Finished", "module Shape() {", "  namespace Inner {",
      "    line Edge in default = segment(start: (0, 0), end: (10, 0))", "  }", "}",
      "instance Copy in Finished = Shape()"
    ].join("\n");
    const visibleLayer = (compiled: CompiledDslDocument) => {
      const elements = compiled.document!.elements;
      const edge = elements.find(element => element.name === "Edge");
      if (!edge) throw new Error("missing materialized Edge");
      return projectCanvasLayerPresentation({
        compiledDocument: compiled, elements, evaluation: evaluateElements(elements),
        ...(compiled.moduleMaterialization ? { moduleMaterialization: compiled.moduleMaterialization } : {})
      }).layerIdByElementId.get(edge.id);
    };
    const attempted = plan(source, ["Copy"]);
    expect(visibleLayer(attempted.compiled)).toBe("source-layer:builtin:default");
    expect(attempted.result.status, attempted.result.status === "rejected" ? attempted.result.message : undefined).toBe("planned");
    if (attempted.result.status === "planned") {
      const actual = compileCurrent(applyLineSplices(source, attempted.result.splices));
      expect(visibleLayer(actual)).toBe(visibleLayer(attempted.compiled));
    }
  });

  it("inlines a parameterless local instance as a same-named group and preserves source layout", () => {
    const source = [
      "nui 1",
      "module Stamp() {",
      "  /// Anchor documentation",
      "  // keep this body note",
      "",
      "  point Anchor = coordinate(x: 0, y: 0)",
      "  point Other = offset(from: Anchor, dx: 1, dy: 0)",
      "  export { Anchor: Anchor }",
      "}",
      "instance Copy = Stamp() // keep instance note",
      "point User = offset(from: Copy.Anchor, dx: 1, dy: 0)"
    ].join("\n");
    const { result } = plan(source, ["Copy"], {}, true);

    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    expect(result.targets).toMatchObject([
      {
        status: "inlined",
        instanceName: "Copy",
        moduleDefinitionStatementId: "inline:1",
        activity: "visible",
        generatedGroupName: "Copy"
      }
    ]);
    expect(result.splices.map(splice => [splice.startLine, splice.endLine])).toEqual([[10, 10], [11, 11]]);

    const next = applyLineSplices(source, result.splices);
    expect(next).toBe([
      "nui 1",
      "module Stamp() {",
      "  /// Anchor documentation",
      "  // keep this body note",
      "",
      "  point Anchor = coordinate(x: 0, y: 0)",
      "  point Other = offset(from: Anchor, dx: 1, dy: 0)",
      "  export { Anchor: Anchor }",
      "}",
      "namespace Copy { // keep instance note",
      "  /// Anchor documentation",
      "  // keep this body note",
      "",
      "  point Anchor = coordinate(x: 0, y: 0)",
      "  point Other = offset(from: Anchor, dx: 1, dy: 0)",
      "}",
      "point User = offset(from: Copy::Anchor, dx: 1, dy: 0)"
    ].join("\n"));
    expect(next.match(/export { Anchor: Anchor }/g)).toHaveLength(1);
  });

  it("rejects retired activity attributes before Inline, without synthesizing them", () => {
    const source = [
      "nui 1", "module Stamp() {", "  point Anchor = coordinate(x: 0, y: 0)", "}",
      "instance Hidden(visible: false) = Stamp()", "instance Disabled(enabled: false) = Stamp()"
    ].join("\n");
    const compiled = compileDslDocument(source);
    expect(compiled.document).toBeNull();
    expect(compiled.diagnostics.map(d => d.code)).toEqual(expect.arrayContaining([
      "retired-activity-moduleInstance-visible", "retired-activity-moduleInstance-enabled"
    ]));
  });

  it("deduplicates targets and reports in deterministic authored order", () => {
    const source = [
      "nui 1",
      "module Stamp() {",
      "  point Anchor = coordinate(x: 0, y: 0)",
      "}",
      "instance First = Stamp()",
      "instance Second = Stamp()"
    ].join("\n");
    const compiled = compileCurrent(source);
    const first = targetFor(compiled, "First");
    const second = targetFor(compiled, "Second");
    const result = planInlineModule({
      source: { normalizedSource: source, sourceRevision: REVISION },
      compiled,
      targets: [second, first, second],
      policy: DEFAULT_POLICY
    });

    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    expect(result.targets.map((target) => target.instanceName)).toEqual(["First", "Second"]);
    expect(result.splices.map((splice) => splice.startLine)).toEqual([5, 6]);
    const next = applyLineSplices(source, result.splices);
    expect(next).toContain("namespace First {");
    expect(next).toContain("namespace Second {");
  });

  it("rejects stale source snapshots before constructing a mutation", () => {
    const source = [
      "nui 1",
      "module Stamp() {",
      "  point P = coordinate(x: 0, y: 0)",
      "}",
      "instance Copy = Stamp()"
    ].join("\n");
    const compiled = compileCurrent(source);
    const result = planInlineModule({
      source: { normalizedSource: `${source}\n`, sourceRevision: REVISION + 1 },
      compiled,
      targets: [targetFor(compiled, "Copy")],
      policy: DEFAULT_POLICY
    });

    expect(result).toMatchObject({ status: "rejected", code: "stale-semantic-snapshot" });
    expect("splices" in result).toBe(false);
  });

  it("rejects a candidate compile failure without returning an applicable mutation", () => {
    const source = [
      "nui 1",
      "module Stamp() {",
      "  point P = coordinate(x: 0, y: 0)",
      "}",
      "instance Copy = Stamp()"
    ].join("\n");
    const compiled = compileCurrent(source);
    const originalCompile = dslDocument.compileDslDocument;
    const compileSpy = vi.spyOn(dslDocument, "compileDslDocument").mockImplementationOnce((...args) => ({
      ...originalCompile(...args),
      diagnostics: [{ severity: "error", line: 1, column: 1, message: "forced candidate compile failure" }]
    }));

    try {
      const result = planInlineModule({
        source: { normalizedSource: source, sourceRevision: REVISION },
        compiled,
        targets: [targetFor(compiled, "Copy")],
        policy: DEFAULT_POLICY
      });

      expect(result).toMatchObject({ status: "rejected", code: "unsafe-rewrite" });
      expect("splices" in result).toBe(false);
    } finally {
      compileSpy.mockRestore();
    }
  });

  it("rejects an atomic target batch when one target has an unsafe geometry rewrite", () => {
    const source = [
      "nui 1",
      "point Anchor = coordinate(x: 0, y: 0)",
      "module Safe(anchor: point) {",
      "  point P = offset(from: anchor, dx: 1, dy: 0)",
      "}",
      "module Unsafe(anchor: point) {",
      "  const x: number = anchor#x",
      "}",
      "instance Good = Safe(anchor: Anchor)",
      "instance Bad = Unsafe(anchor: (0, 0))"
    ].join("\n");
    const { result } = plan(source, ["Good", "Bad"], {}, true);

    expect(result).toMatchObject({
      status: "rejected",
      code: "unsafe-rewrite",
      target: { statementId: "inline:9" }
    });
    expect("splices" in result).toBe(false);
  });

  it("rejects invalid local authored identities and never guesses materialized or stale targets", () => {
    const source = [
      "nui 1",
      "module Stamp() {",
      "  point P = coordinate(x: 0, y: 0)",
      "}",
      "instance Copy = Stamp()"
    ].join("\n");
    const compiled = compileCurrent(source);
    const result = planInlineModule({
      source: { normalizedSource: source, sourceRevision: REVISION },
      compiled,
      targets: [{ documentKey: null, statementId: "materialized:Copy:P" }],
      policy: DEFAULT_POLICY
    });

    expect(result).toMatchObject({ status: "rejected", code: "invalid-target" });
    expect("splices" in result).toBe(false);
  });

  it("returns a structured skip for non-local document-qualified targets", () => {
    const source = [
      "nui 1",
      "module Stamp() {",
      "  point P = coordinate(x: 0, y: 0)",
      "}",
      "instance Copy = Stamp()"
    ].join("\n");
    const compiled = compileCurrent(source);
    const result = planInlineModule({
      source: { normalizedSource: source, sourceRevision: REVISION },
      compiled,
      targets: [{ documentKey: "library.nui", statementId: targetFor(compiled, "Copy").statementId }],
      policy: DEFAULT_POLICY
    });

    expect(result).toMatchObject({
      status: "planned",
      splices: [],
      targets: [{ status: "skipped", code: "non-local-target", statementIndex: null }]
    });
  });

  it("#1831 carries authored actual numeric options into the inlined declaration", () => {
    const source = [
      "nui 1",
      "module Width(width: number) {",
      "  point P = coordinate(x: width, y: 0)",
      "}",
      "instance Copy = Width(width: 10(step: 5, max: 200))"
    ].join("\n");
    const planned = plan(source, ["Copy"]).result;
    expect(planned.status).toBe("planned");
    if (planned.status !== "planned") return;
    expect(applyLineSplices(source, planned.splices)).toContain("const width: number = 10(step: 5, max: 200)");
  });

  it("lowers required supplied scalar parameters in callee order and preserves authored types", () => {
    const source = [
      "nui 1",
      "module Scalars(width: number, label: string, enabled: boolean, side: choice(right, left)) {",
      "  point P = coordinate(x: width, y: 0)",
      "  const bodyLabel: string = label",
      "  const bodyEnabled: boolean = enabled",
      "  const bodySide: choice(right, left) = side",
      "}",
      "instance Copy = Scalars(width: 10(max: 200, step: 5, min: 0), label: \"front\", enabled: true, side: @left)"
    ].join("\n");
    const planned = plan(source, ["Copy"]).result;
    expect(planned.status).toBe("planned");
    if (planned.status !== "planned") return;
    const nextSource = applyLineSplices(source, planned.splices);
    expect(nextSource).toContain("const width: number = 10(max: 200, step: 5, min: 0)");
    expect(nextSource).toContain("const label: string = \"front\"");
    expect(nextSource).toContain("const enabled: boolean = true");
    expect(nextSource).toContain("const side: choice(right, left) = @left");
    const next = compileCurrent(nextSource, "inline-next");
    const groupIndex = next.statements.findIndex((statement) => statement.kind === "namespace" && statement.name === "Copy");
    expect(groupIndex).toBeGreaterThanOrEqual(0);
    const generated = next.statements.filter((statement) =>
      statement.kind === "typedDeclaration" && statement.enclosing?.statementIndex === groupIndex
    );
    expect(generated.slice(0, 4).map((statement) => statement.name)).toEqual([
      "width",
      "label",
      "enabled",
      "side"
    ]);
    const afterIndex = createDslSemanticOccurrenceIndex(next);
    for (const [bodyName, parameterName] of [["bodyLabel", "label"], ["bodyEnabled", "enabled"], ["bodySide", "side"]] as const) {
      const bodyIndex = next.statements.findIndex((statement) =>
        statement.name === bodyName && statement.enclosing?.statementIndex === groupIndex
      );
      const parameterIndex = generated.findIndex((statement) => statement.name === parameterName);
      expect(bodyIndex).toBeGreaterThanOrEqual(0);
      expect(parameterIndex).toBeGreaterThanOrEqual(0);
      const parameterStatement = generated[parameterIndex]!;
      const parameterDeclaration = afterIndex.occurrences.find((occurrence) =>
        occurrence.kind === "declaration" &&
        occurrence.from >= parameterStatement.documentRange.from &&
        occurrence.to <= parameterStatement.documentRange.to &&
        nextSource.slice(occurrence.from, occurrence.to) === parameterName
      );
      const bodyStatement = next.statements[bodyIndex]!;
      const bodyReferences = afterIndex.occurrences.filter((occurrence) =>
        occurrence.kind === "reference" &&
        occurrence.from >= bodyStatement.documentRange.from &&
        occurrence.to <= bodyStatement.documentRange.to &&
        nextSource.slice(occurrence.from, occurrence.to) === parameterName
      );
      expect(parameterDeclaration).toBeDefined();
      expect(bodyReferences.length).toBeGreaterThan(0);
      if (parameterDeclaration && bodyReferences.length > 0) {
        expect(bodyReferences.some((reference) =>
          dslSemanticIdentityKey(reference.identity) === dslSemanticIdentityKey(parameterDeclaration.identity)
        )).toBe(true);
      }
    }
  });

  it("lowers defaulted scalar parameters in parameter order and remaps earlier defaults to generated consts", () => {
    const source = [
      "nui 1",
      "module Defaults(width: number, depth: number = width + 5) {",
      "  point P = coordinate(x: width, y: depth)",
      "}",
      "instance Copy = Defaults(width: 10)"
    ].join("\n");
    const { result } = plan(source, ["Copy"]);

    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const nextSource = applyLineSplices(source, result.splices);
    expect(nextSource).toContain("const width: number = 10");
    expect(nextSource).toContain("const depth: number = width + 5");
    expect(nextSource.indexOf("const width")).toBeLessThan(nextSource.indexOf("const depth"));
    const next = compileCurrent(nextSource, "inline-next");
    const groupIndex = next.statements.findIndex((statement) => statement.kind === "namespace" && statement.name === "Copy");
    const declarations = next.statements.filter((statement) =>
      statement.kind === "typedDeclaration" && statement.enclosing?.statementIndex === groupIndex
    );
    const occurrenceIndex = createDslSemanticOccurrenceIndex(next);
    const declarationFor = (statement: typeof declarations[number]) => occurrenceIndex.occurrences.find((occurrence) =>
      occurrence.kind === "declaration" &&
      occurrence.from >= statement.documentRange.from &&
      occurrence.to <= statement.documentRange.to
    );
    const widthDeclaration = declarationFor(declarations.find((statement) => statement.name === "width")!);
    const depthDeclaration = declarationFor(declarations.find((statement) => statement.name === "depth")!);
    const depthStatement = declarations.find((statement) => statement.name === "depth")!;
    const depthReferences = occurrenceIndex.occurrences.filter((occurrence) =>
      occurrence.kind === "reference" &&
      occurrence.from >= depthStatement.documentRange.from &&
      occurrence.to <= depthStatement.documentRange.to
    );
    const bodyIndex = next.statements.findIndex((statement) => statement.name === "P" && statement.enclosing?.statementIndex === groupIndex);
    const bodyReferences = occurrenceIndex.occurrences.filter((occurrence) =>
      occurrence.kind === "reference" &&
      occurrence.from >= next.statements[bodyIndex]!.documentRange.from &&
      occurrence.to <= next.statements[bodyIndex]!.documentRange.to
    );
    expect(widthDeclaration).toBeDefined();
    expect(depthDeclaration).toBeDefined();
    expect(depthReferences.some((occurrence) =>
      dslSemanticIdentityKey(occurrence.identity) === dslSemanticIdentityKey(widthDeclaration!.identity)
    )).toBe(true);
    expect(bodyReferences.some((occurrence) =>
      dslSemanticIdentityKey(occurrence.identity) === dslSemanticIdentityKey(depthDeclaration!.identity)
    )).toBe(true);
  });

  it("inlines omitted, explicit-none, supplied, and defaulted optional scalar values", () => {
    const source = [
      "nui 1",
      "module Values(value: number?, fallback: number? = 10) {",
      "  const valueOrZero: number = value ?? 0",
      "  const fallbackValue: number = fallback ?? 0",
      "  point P = coordinate(x: valueOrZero, y: fallbackValue)",
      "}",
      "instance Supplied = Values(value: 4, fallback: 6)",
      "instance ExplicitNone = Values(value: none, fallback: none)",
      "instance Omitted = Values()"
    ].join("\n");
    const { result } = plan(source, ["Supplied", "ExplicitNone", "Omitted"]);

    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const nextSource = applyLineSplices(source, result.splices);
    expect(nextSource).toContain("const value: number? = 4");
    expect(nextSource).toContain("const fallback: number? = 6");
    expect(nextSource).toContain("const value: number? = none");
    expect(nextSource).toContain("const fallback: number? = none");
    expect(nextSource).toContain("const fallback: number? = 10");
    expect(compileCurrent(nextSource, "inline-optional-values-next").diagnostics).toEqual([]);
  });

  it("preserves optional match semantics through inline expansion", () => {
    const source = [
      "nui 1",
      "module Match(value: number?) {",
      "  const selected: number = match value { none => 0 some present => present }",
      "  point P = coordinate(x: selected, y: 0)",
      "}",
      "instance Omitted = Match()",
      "instance ExplicitNone = Match(value: none)",
      "instance Supplied = Match(value: 8)"
    ].join("\n");
    const { result } = plan(source, ["Omitted", "ExplicitNone", "Supplied"]);

    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const nextSource = applyLineSplices(source, result.splices);
    expect(nextSource).toContain("match value { none => 0 some present => present }");
    expect(compileCurrent(nextSource, "inline-optional-match-next").diagnostics).toEqual([]);
  });

  it("#2983 preserves distinct nested same-name optional binders through two body copies", () => {
    const source = [
      "nui 1",
      "module Match(value: number?) {",
      "  const selected: number = match value { none => 0 some present => present + (match value { none => 0 some present => present * 2 }) }",
      "  point P = coordinate(x: selected, y: 0)",
      "}",
      "instance First = Match(value: 3)",
      "instance Second = Match(value: 5)"
    ].join("\n");
    const { compiled, result } = plan(source, ["First", "Second"], {}, true);
    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const edited = compileCurrent(applyLineSplices(source, result.splices), "inline-nested-match", true);
    for (const current of [compiled, edited]) {
      if (!isLastGoodDslDocument(current)) throw new Error("expected valid optional-match Source");
      const { elements, evaluationLimitIndex } = current.document;
      const options = buildEvaluationOptions({ compiledDocument: current, evaluationLimitIndex });
      for (const value of [evaluateElements(elements, options), evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
        expect(value.errors).toEqual([]);
        expect(elements.filter(element => element.name === "P").map(element => value.computedGeometry.get(element.id)))
          .toEqual([expect.objectContaining({ kind: "point", x: 9, y: 0 }), expect.objectContaining({ kind: "point", x: 15, y: 0 })]);
      }
    }
  });

  it.each([[false,undefined],[true,undefined],[false,true],[true,true]] as const)("#2983 preserves two separately owned match initializer slots through Inline (default=%s,authored=%s)", (defaulted, authored) => {
    const expr = "match Input {none=>0 some Item=>Item+1}";
    const source = defaulted
      ? ["nui 1", `module Match(Input:number?=2,x:number=${expr},y:number=${expr}) {`, "point P=coordinate(x:x,y:y)", "}", "instance One=Match()"].join("\n")
      : ["nui 1", "const Input:number?=2", "module Match(x:number,y:number) {", "point P=coordinate(x:x,y:y)", "}", `instance One=Match(x:${expr},y:${expr})`].join("\n");
    const { compiled, result } = plan(source,["One"],{},authored);
    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const edited=compileCurrent(applyLineSplices(source,result.splices),"inline-match-initializer",authored);
    for(const current of [compiled,edited]){
      if(!isLastGoodDslDocument(current))throw new Error("expected valid initializer");
      const {elements,evaluationLimitIndex}=current.document;
      const options=buildEvaluationOptions({compiledDocument:current,evaluationLimitIndex});
      for(const value of [evaluateElements(elements,options),evaluationPayloadToResult(evaluateWithProvidedRust(elements,options))]){
        expect(value.errors).toEqual([]);
        expect(value.computedGeometry.get(elements.find(row=>row.name==="P")!.id)).toMatchObject({kind:"point",x:3,y:3});
      }
    }
  });

  it("preserves optional geometry member access through inline expansion", () => {
    const source = [
      "nui 1",
      "point SourceAnchor = coordinate(x: 7, y: 3)",
      "module Geometry(inputPoint: point?) {",
      "  const x: number = inputPoint?#x ?? 0",
      "  point P = coordinate(x: x, y: 0)",
      "}",
      "instance Omitted = Geometry()",
      "instance Explicit = Geometry(inputPoint: none)",
      "instance Supplied = Geometry(inputPoint: SourceAnchor)"
    ].join("\n");
    const { result, compiled } = plan(source, ["Omitted", "Supplied"], {}, true);

    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const nextSource = applyLineSplices(source, result.splices);
    expect(nextSource).toContain("const inputPoint: point? = none");
    expect(nextSource).toContain("const inputPoint: point? = SourceAnchor");
    const next = compileCurrent(nextSource, "inline-optional-geometry-next", true);
    for (const current of [compiled, next]) {
      if (!isLastGoodDslDocument(current)) throw new Error("expected valid optional geometry Source");
      const { elements, evaluationLimitIndex } = current.document;
      const options = buildEvaluationOptions({ compiledDocument: current, evaluationLimitIndex });
      const rust = evaluationPayloadToResult(evaluateWithProvidedRust(elements, options));
      for (const result of [evaluateElements(elements, options), rust]) {
        expect(result.errors).toEqual([]);
        expect(elements.filter(element => element.name === "P").map(element =>
          result.computedGeometry.get(element.id))).toEqual([
          expect.objectContaining({ kind: "point", x: 0, y: 0 }),
          expect.objectContaining({ kind: "point", x: 0, y: 0 }),
          expect.objectContaining({ kind: "point", x: 7, y: 0 })
        ]);
      }
    }
  });

  it("preserves optional record and collection coalescing through inline expansion", () => {
    const source = [
      "nui 1",
      "record Pair(x: number)",
      "const sourcePair: Pair = Pair(x: 7)",
      "const sourcePoints: point[] = [(1, 2)]",
      "module Mixed(settings: Pair?, points: point[]?) {",
      "  const x: number = settings?.x ?? 0",
      "  const resolved: Pair = settings ?? Pair(x: 0)",
      "  const selected: point[] = points ?? []",
      "  point P = coordinate(x: x, y: 0)",
      "}",
      "instance Omitted = Mixed()",
      "instance ExplicitNone = Mixed(settings: none, points: none)",
      "instance Supplied = Mixed(settings: sourcePair, points: sourcePoints)"
    ].join("\n");
    const { result } = plan(source, ["Omitted", "ExplicitNone", "Supplied"]);

    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const nextSource = applyLineSplices(source, result.splices);
    expect(nextSource).toContain("const settings: Pair? = none");
    expect(nextSource).toContain("const points: point[]? = none");
    expect(nextSource).toContain("const settings: Pair? = sourcePair");
    expect(nextSource).toContain("const points: point[]? = sourcePoints");
    expect(compileCurrent(nextSource, "inline-optional-immutable-next").diagnostics).toEqual([]);
  });

  it("rejects an omitted optional reference that could otherwise capture an outer same-name binding", () => {
    const source = [
      "nui 1",
      "const value: number = 99",
      "module Unsafe(value: number?) {",
      "  point P = coordinate(x: value, y: 0)",
      "}",
      "instance Omitted = Unsafe()"
    ].join("\n");
    const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: REVISION });
    const ids = new Map(parsed.statements.map((_, index) => [index, `inline-unsafe:${index}`]));
    const compiled = compileDslDocument(source, {
      preparsed: parsed,
      sourceRevision: REVISION,
      assignedElementIds: ids,
      assignedStatementIds: ids
    });
    const cleanSource = source.replace("coordinate(x: value, y: 0)", "coordinate(x: 0, y: 0)");
    const cleanParsed = parseDslSnapshot({ normalizedSource: cleanSource, sourceRevision: REVISION });
    const cleanCompiled = compileDslDocument(cleanSource, {
      preparsed: cleanParsed,
      sourceRevision: REVISION,
      assignedElementIds: ids,
      assignedStatementIds: ids
    });
    expect(cleanCompiled.statementMap).not.toBeNull();
    const analysis = compiled.moduleSemanticAnalysis!;
    const cleanAnalysis = { ...analysis, diagnostics: [] };
    const omittedIndex = compiled.statements.findIndex((statement) => statement.kind === "moduleInstance" && statement.name === "Omitted");
    const target = { documentKey: null, statementId: ids.get(omittedIndex)! } satisfies InlineModuleTargetIdentity;
    const result = planInlineModule({
      source: { normalizedSource: source, sourceRevision: REVISION },
      compiled: {
        ...compiled,
        diagnostics: [],
        bindingIssueDiagnostics: [],
        statementMap: cleanCompiled.statementMap,
        moduleSemanticAnalysis: cleanAnalysis
      },
      targets: [target],
      policy: DEFAULT_POLICY
    });

    expect(result).toMatchObject({ status: "rejected", code: "unsafe-rewrite" });
    expect("splices" in result).toBe(false);
  });

  it("treats explicit and SAY-12 shorthand bindings equivalently and preserves safe same-name references", () => {
    const source = [
      "nui 1",
      "const width: number = 50",
      "module Box(width: number) {",
      "  point P = coordinate(x: width, y: 0)",
      "}",
      "instance Explicit = Box(width: width)",
      "instance Shorthand = Box(width)"
    ].join("\n");
    const compiled = compileCurrent(source);
    const explicit = compiled.moduleSemanticAnalysis!.instances.find((instance) => instance.name === "Explicit")!;
    const shorthand = compiled.moduleSemanticAnalysis!.instances.find((instance) => instance.name === "Shorthand")!;
    expect(explicit.parameterBindings[0]).toMatchObject({ parameterIndex: 0, argumentIndex: 0, argumentLabel: "width" });
    expect(shorthand.parameterBindings[0]).toMatchObject({ parameterIndex: 0, argumentIndex: 0, argumentLabel: "width" });

    const result = planInlineModule({
      source: { normalizedSource: source, sourceRevision: REVISION },
      compiled,
      targets: [targetFor(compiled, "Explicit"), targetFor(compiled, "Shorthand")],
      policy: DEFAULT_POLICY
    });
    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const nextSource = applyLineSplices(source, result.splices);
    expect(nextSource.match(/const width: number = ::width/g)).toHaveLength(2);
    const next = compileCurrent(nextSource, "inline-next");
    const rootWidth = createDslSemanticOccurrenceIndex(next).occurrences.find((occurrence) =>
      occurrence.kind === "declaration" && nextSource.slice(occurrence.from, occurrence.to) === "width" &&
      next.statements.find((statement) => statement.documentRange.from <= occurrence.from && occurrence.to <= statement.documentRange.to)?.enclosing === null
    );
    expect(rootWidth).toBeDefined();
    const nextIndex = createDslSemanticOccurrenceIndex(next);
    const generatedGroupIndexes = new Set(next.statements.flatMap((statement, statementIndex) =>
      statement.kind === "namespace" ? [statementIndex] : []
    ));
    const generatedWidths = next.statements.filter((statement) =>
      statement.kind === "typedDeclaration" && statement.name === "width" &&
      generatedGroupIndexes.has(statement.enclosing?.statementIndex ?? -1)
    );
    expect(generatedWidths).toHaveLength(2);
    if (rootWidth) {
      const rootWidthIdentity = dslSemanticIdentityKey(rootWidth.identity);
      for (const generated of generatedWidths) {
        expect(nextIndex.occurrences.some((occurrence) =>
          occurrence.kind === "reference" &&
          occurrence.from >= generated.documentRange.from &&
          occurrence.to <= generated.documentRange.to &&
          dslSemanticIdentityKey(occurrence.identity) === rootWidthIdentity
        )).toBe(true);
      }
    }
    expect(result.targets.filter((target) => target.status === "inlined")).toHaveLength(2);
  });

  it("canonicalizes only a moved cross-parameter reference captured by an earlier generated const", () => {
    const source = [
      "nui 1",
      "const a: number = 50",
      "module Pair(a: number, b: number) {",
      "  point P = coordinate(x: a, y: b)",
      "}",
      "instance Copy = Pair(a: 1, b: a)"
    ].join("\n");
    const { result } = plan(source, ["Copy"]);

    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const nextSource = applyLineSplices(source, result.splices);
    expect(nextSource).toContain("const a: number = 1");
    expect(nextSource).toContain("const b: number = ::a");
    expect(nextSource.match(/::a/g)).toHaveLength(1);
    expect(nextSource).toContain("point P = coordinate(x: a, y: b)");

    const next = compileCurrent(nextSource, "inline-next");
    const nextIndex = createDslSemanticOccurrenceIndex(next);
    const groupIndex = next.statements.findIndex((statement) => statement.kind === "namespace" && statement.name === "Copy");
    const generated = next.statements.filter((statement) =>
      statement.kind === "typedDeclaration" && statement.enclosing?.statementIndex === groupIndex
    );
    const generatedA = generated.find((statement) => statement.name === "a");
    const generatedB = generated.find((statement) => statement.name === "b");
    const copiedPoint = next.statements.find((statement) =>
      statement.kind === "element" && statement.name === "P" && statement.enclosing?.statementIndex === groupIndex
    );
    const rootA = next.statements.find((statement, statementIndex) =>
      statementIndex < groupIndex && statement.kind === "typedDeclaration" && statement.name === "a" && statement.enclosing === null
    );
    expect(generatedA).toBeDefined();
    expect(generatedB).toBeDefined();
    expect(copiedPoint).toBeDefined();
    expect(rootA).toBeDefined();
    if (!generatedA || !generatedB || !copiedPoint || !rootA) return;

    const typedDeclarationIdentity = (statement: typeof generatedA) => {
      const occurrence = nextIndex.occurrences.find((candidate) =>
        candidate.kind === "declaration" && candidate.identity.kind === "typed" &&
        candidate.from >= statement.documentRange.from && candidate.to <= statement.documentRange.to
      );
      return occurrence ? dslSemanticIdentityKey(occurrence.identity) : null;
    };
    const generatedAIdentity = typedDeclarationIdentity(generatedA);
    const generatedBIdentity = typedDeclarationIdentity(generatedB);
    const rootAIdentity = nextIndex.occurrences.find((candidate) =>
      candidate.kind === "declaration" && candidate.identity.kind === "typed" &&
      candidate.from >= rootA.documentRange.from && candidate.to <= rootA.documentRange.to
    );
    expect(generatedAIdentity).not.toBeNull();
    expect(generatedBIdentity).not.toBeNull();
    expect(rootAIdentity).toBeDefined();
    if (!generatedAIdentity || !generatedBIdentity || !rootAIdentity) return;

    const referencesIn = (statement: typeof copiedPoint) => nextIndex.occurrences.filter((candidate) =>
      candidate.kind === "reference" &&
      candidate.from >= statement.documentRange.from && candidate.to <= statement.documentRange.to
    );
    const bInitializerReferences = nextIndex.occurrences.filter((candidate) =>
      candidate.kind === "reference" &&
      candidate.from >= generatedB.documentRange.from && candidate.to <= generatedB.documentRange.to
    );
    const bodyReferences = referencesIn(copiedPoint);
    expect(bInitializerReferences.some((candidate) =>
      dslSemanticIdentityKey(candidate.identity) === dslSemanticIdentityKey(rootAIdentity.identity)
    )).toBe(true);
    expect(bodyReferences.some((candidate) => dslSemanticIdentityKey(candidate.identity) === generatedAIdentity)).toBe(true);
    expect(bodyReferences.some((candidate) => dslSemanticIdentityKey(candidate.identity) === generatedBIdentity)).toBe(true);
  });

  it("keeps default parameter remapping local for multiple instances of one Module", () => {
    const source = [
      "nui 1",
      "module Defaults(width: number, depth: number = width + 5) {",
      "  point P = coordinate(x: width, y: depth)",
      "}",
      "instance First = Defaults(width: 10)",
      "instance Second = Defaults(width: 20)"
    ].join("\n");
    const { result } = plan(source, ["First", "Second"]);

    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    expect(result.targets.filter((target) => target.status === "inlined")).toHaveLength(2);

    const nextSource = applyLineSplices(source, result.splices);
    expect(nextSource).toContain("namespace First {");
    expect(nextSource).toContain("namespace Second {");
    expect(nextSource).toContain("const width: number = 10");
    expect(nextSource).toContain("const width: number = 20");
    expect(nextSource.match(/const depth: number = width \+ 5/g)).toHaveLength(2);
    expect(nextSource).not.toContain("const depth: number = ::width + 5");

    const next = compileCurrent(nextSource, "inline-multi-target-default-next");
    const nextIndex = createDslSemanticOccurrenceIndex(next);
    const statementsForGroup = (name: string) => {
      const groupIndex = next.statements.findIndex(
        (statement) => statement.kind === "namespace" && statement.name === name
      );
      expect(groupIndex).toBeGreaterThanOrEqual(0);
      const group = next.statements[groupIndex];
      if (!group || group.kind !== "namespace") throw new Error(`Missing group ${name}`);

      const typedDeclarations = next.statements.filter((statement) =>
        statement.kind === "typedDeclaration" &&
        statement.enclosing?.statementIndex === groupIndex
      );
      const width = typedDeclarations.find((statement) => statement.name === "width");
      const depth = typedDeclarations.find((statement) => statement.name === "depth");
      const point = next.statements.find((statement) =>
        statement.kind === "element" &&
        statement.name === "P" &&
        statement.enclosing?.statementIndex === groupIndex
      );
      expect(width).toBeDefined();
      expect(depth).toBeDefined();
      expect(point).toBeDefined();
      if (
        !width || width.kind !== "typedDeclaration" ||
        !depth || depth.kind !== "typedDeclaration" ||
        !point || point.kind !== "element"
      ) {
        throw new Error(`Missing generated statements for ${name}`);
      }
      return { width, depth, point };
    };
    const typedDeclarationKey = (statement: (typeof next.statements)[number]) => {
      const occurrence = nextIndex.occurrences.find((candidate) =>
        candidate.kind === "declaration" &&
        candidate.identity.kind === "typed" &&
        candidate.from >= statement.documentRange.from &&
        candidate.to <= statement.documentRange.to
      );
      expect(occurrence).toBeDefined();
      if (!occurrence || occurrence.identity.kind !== "typed") {
        throw new Error(`Missing typed declaration identity for ${statement.name}`);
      }
      return dslSemanticIdentityKey(occurrence.identity);
    };
    const referenceKeys = (statement: (typeof next.statements)[number]) =>
      nextIndex.occurrences
        .filter((candidate) =>
          candidate.kind === "reference" &&
          candidate.from >= statement.documentRange.from &&
          candidate.to <= statement.documentRange.to
        )
        .map((candidate) => dslSemanticIdentityKey(candidate.identity));

    const first = statementsForGroup("First");
    const second = statementsForGroup("Second");
    const firstWidthKey = typedDeclarationKey(first.width);
    const firstDepthKey = typedDeclarationKey(first.depth);
    const secondWidthKey = typedDeclarationKey(second.width);
    const secondDepthKey = typedDeclarationKey(second.depth);

    const firstDepthReferences = referenceKeys(first.depth);
    const secondDepthReferences = referenceKeys(second.depth);
    expect(firstDepthReferences).toContain(firstWidthKey);
    expect(firstDepthReferences).not.toContain(secondWidthKey);
    expect(secondDepthReferences).toContain(secondWidthKey);
    expect(secondDepthReferences).not.toContain(firstWidthKey);

    const firstBodyReferences = referenceKeys(first.point);
    const secondBodyReferences = referenceKeys(second.point);
    expect(firstBodyReferences).toContain(firstWidthKey);
    expect(firstBodyReferences).toContain(firstDepthKey);
    expect(firstBodyReferences).not.toContain(secondWidthKey);
    expect(firstBodyReferences).not.toContain(secondDepthKey);
    expect(secondBodyReferences).toContain(secondWidthKey);
    expect(secondBodyReferences).toContain(secondDepthKey);
    expect(secondBodyReferences).not.toContain(firstWidthKey);
    expect(secondBodyReferences).not.toContain(firstDepthKey);
  });

  it("does not rewrite a caller expression whose owner remains valid after moving", () => {
    const source = [
      "nui 1",
      "const base: number = 50",
      "module Box(width: number) {",
      "  point P = coordinate(x: width, y: 0)",
      "}",
      "instance Copy = Box(width: base)"
    ].join("\n");
    const { result } = plan(source, ["Copy"]);
    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const nextSource = applyLineSplices(source, result.splices);
    expect(nextSource).toContain("const width: number = base");
    expect(nextSource).not.toContain("const width: number = ::base");
  });

  it("supports a singular point parameter without a geometry alias const", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "module Box(anchor: point) {",
      "  point P = offset(from: anchor, dx: 1, dy: 0)",
      "}",
      "instance Copy = Box(anchor: A)"
    ].join("\n");
    const { result } = plan(source, ["Copy"]);
    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    expect(result.targets).toMatchObject([{ status: "inlined" }]);
    const next = applyLineSplices(source, result.splices);
    expect(next).toContain("point P = offset(from: A, dx: 1, dy: 0)");
    expect(next).not.toContain("const anchor");
    const compiledNext = compileCurrent(next, "inline-point-next");
    const point = compiledNext.statements.find((statement) => statement.kind === "element" && statement.name === "P");
    expect(point).toBeDefined();
    if (!point) return;
    const pointIndex = compiledNext.statements.indexOf(point);
    const resolved = resolveSourceLexicalPath(compiledNext.sourceLexicalNamespace!, pointIndex, {
      absolute: false,
      segments: ["A"]
    });
    expect(resolved.kind).toBe("resolved");
    if (resolved.kind !== "resolved") return;
    expect(resolved.declaration.statementId).toBe("inline-point-next:1");
  });

  it("lowers a required record parameter from an inline constructor as one typed local", () => {
    const source = [
      "nui 1",
      "record Pair(x: number)",
      "module Box(settings: Pair) {",
      "  point P = coordinate(x: settings.x, y: 0)",
      "}",
      "instance Copy = Box(settings: Pair(x: 1))"
    ].join("\n");
    const { result } = plan(source, ["Copy"]);
    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const next = applyLineSplices(source, result.splices);
    expect(next).toContain("const settings: Pair = Pair(x: 1)");
    expect(next).toContain("point P = coordinate(x: settings.x, y: 0)");
    const compiledNext = compileCurrent(next, "inline-record-constructor-next");
    const groupIndex = compiledNext.statements.findIndex((statement) =>
      statement.kind === "namespace" && statement.name === "Copy"
    );
    expect(compiledNext.statements.filter((statement) =>
      statement.kind === "typedDeclaration" && statement.name === "settings" && statement.enclosing?.statementIndex === groupIndex
    )).toHaveLength(1);
    expect(compiledNext.sourceLexicalNamespace?.recordSemanticAnalysis?.valuesByStatementIndex.get(
      compiledNext.statements.findIndex((statement) =>
        statement.kind === "typedDeclaration" && statement.name === "settings" && statement.enclosing?.statementIndex === groupIndex
      )
    )?.typeIdentity).toBe("inline-record-constructor-next:1");
  });

  it("lowers a required record parameter from an ordinary source record value", () => {
    const source = [
      "nui 1",
      "record Pair(x: number)",
      "const sourcePair: Pair = Pair(x: 1)",
      "module Box(settings: Pair) {",
      "  point P = coordinate(x: settings.x, y: 0)",
      "}",
      "instance Copy = Box(settings: sourcePair)"
    ].join("\n");
    const { result } = plan(source, ["Copy"]);
    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const next = applyLineSplices(source, result.splices);
    expect(next).toContain("const settings: Pair = sourcePair");
    expect(compileCurrent(next, "inline-record-source-next").diagnostics).toEqual([]);
  });

  it("preserves a caller Module record parameter and local record source through Inline", () => {
    const source = [
      "nui 1",
      "record Pair(x: number)",
      "module Outer(input: Pair) {",
      "  const local: Pair = Pair(x: 2)",
      "  module Inner(settings: Pair) {",
      "    point P = coordinate(x: settings.x, y: 0)",
      "  }",
      "  instance FromParameter = Inner(settings: input)",
      "  instance FromLocal = Inner(settings: local)",
      "}",
      "const root: Pair = Pair(x: 7)",
      "instance Top = Outer(input: root)"
    ].join("\n");
    const { result } = plan(source, ["FromParameter", "FromLocal"]);
    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const next = applyLineSplices(source, result.splices);
    expect(next).toContain("const settings: Pair = input");
    expect(next).toContain("const settings: Pair = local");
    expect(compileCurrent(next, "inline-record-caller-next").diagnostics).toEqual([]);
  });

  it("keeps record, scalar, and geometry-array locals in authored parameter order", () => {
    const source = [
      "nui 1",
      "record Pair(x: number)",
      "point Anchor = coordinate(x: 0, y: 0)",
      "module Mixed(width: number, settings: Pair, points: point[]) {",
      "  point P = coordinate(x: width + settings.x, y: 0)",
      "  line Path = polyline(points: points)",
      "}",
      "instance Copy = Mixed(width: 2, settings: Pair(x: 3), points: [Anchor])"
    ].join("\n");
    const { result } = plan(source, ["Copy"]);
    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const next = applyLineSplices(source, result.splices);
    const groupStart = next.indexOf("namespace Copy {");
    const generated = [
      "const width: number = 2",
      "const settings: Pair = Pair(x: 3)",
      "const points: point[] = [Anchor]"
    ];
    expect(generated.every((line, index) => next.indexOf(line, groupStart) < next.indexOf(generated[index + 1] ?? "point P", groupStart))).toBe(true);
    expect(compileCurrent(next, "inline-record-composition-next").diagnostics).toEqual([]);
  });

  it("fails closed for a tampered nominal record owner", () => {
    const source = [
      "nui 1",
      "record Pair(x: number)",
      "module Box(settings: Pair) {",
      "  point P = coordinate(x: settings.x, y: 0)",
      "}",
      "instance Copy = Box(settings: Pair(x: 1))"
    ].join("\n");
    const compiled = compileCurrent(source);
    const analysis = compiled.moduleSemanticAnalysis!;
    const instance = analysis.instances.find((candidate) => candidate.name === "Copy")!;
    const definition = analysis.definitions.find((candidate) => candidate.name === "Box")!;
    const tamperedParameter = {
      ...definition.parameters[0]!,
      recordTypeIdentity: "tampered-record-owner"
    };
    const definitions = analysis.definitions.map((candidate) => candidate === definition
      ? { ...candidate, parameters: [tamperedParameter] }
      : candidate);
    const tamperedAnalysis = {
      ...analysis,
      definitions,
      definitionsByStatementId: new Map(definitions.map((candidate) => [candidate.statementId, candidate])),
      instancesByStatementId: new Map(analysis.instances.map((candidate) => [candidate.statementId, candidate]))
    };
    const target = targetFor(compiled, "Copy");
    const result = planInlineModule({
      source: { normalizedSource: source, sourceRevision: REVISION },
      compiled: { ...compiled, moduleSemanticAnalysis: tamperedAnalysis },
      targets: [target],
      policy: DEFAULT_POLICY
    });
    expect(result).toMatchObject({ status: "rejected", code: "unsafe-rewrite", target });
    expect("splices" in result).toBe(false);
    expect(instance.parameterBindings[0]?.value?.kind).toBe("record");
  });

  it("lowers a compatible qualified Module record export as one whole-record local", () => {
    const source = [
      "nui 1",
      "record Pair(x: number)",
      "module Provider() {",
      "  const output: Pair = Pair(x: 3)",
      "  export { output: output }",
      "}",
      "module Consumer(settings: Pair) {",
      "  point P = coordinate(x: settings.x, y: 0)",
      "}",
      "instance Source = Provider()",
      "instance Copy = Consumer(settings: Source.output)"
    ].join("\n");
    const { result } = plan(source, ["Copy"], {}, true);
    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const next = applyLineSplices(source, result.splices);
    expect(next).toContain("const settings: Pair = Source.output");
    expect(next).toContain("point P = coordinate(x: settings.x, y: 0)");

    const compiledNext = compileCurrent(next, "inline-qualified-record-export-next", true);
    const groupIndex = compiledNext.statements.findIndex((statement) =>
      statement.kind === "namespace" && statement.name === "Copy"
    );
    const generated = compiledNext.statements.filter((statement) =>
      statement.kind === "typedDeclaration" &&
      statement.name === "settings" &&
      statement.enclosing?.statementIndex === groupIndex
    );
    expect(generated).toHaveLength(1);
    const generatedIndex = compiledNext.statements.indexOf(generated[0]!);
    expect(compiledNext.sourceLexicalNamespace?.recordSemanticAnalysis?.valuesByStatementIndex.get(generatedIndex)?.typeIdentity)
      .toBe("inline-qualified-record-export-next:1");

    const sourceInstance = compiledNext.moduleSemanticAnalysis!.instances.find((instance) => instance.name === "Source")!;
    const definition = compiledNext.moduleSemanticAnalysis!.definitionsByStatementId.get(sourceInstance.callee!.definitionStatementId)!;
    const exported = definition.exports.find((entry) => entry.kind === "record" && entry.name === "output");
    if (!exported || exported.kind !== "record") throw new Error("missing record export");
    const index = createDslSemanticOccurrenceIndex(compiledNext);
    const referenceStart = next.indexOf("Source.output", next.indexOf("namespace Copy"));
    const sourceReference = index.occurrences.find((occurrence) =>
      occurrence.kind === "reference" &&
      occurrence.from === referenceStart &&
      occurrence.to === referenceStart + "Source".length
    );
    const exportReference = index.occurrences.find((occurrence) =>
      occurrence.kind === "reference" &&
      occurrence.from === referenceStart + "Source.".length &&
      occurrence.to === referenceStart + "Source.output".length
    );
    expect(sourceReference).toBeDefined();
    expect(exportReference).toBeDefined();
    expect(sourceReference && dslSemanticIdentityKey(sourceReference.identity)).toBe(
      `module:moduleInstance:${sourceInstance.statementId}`
    );
    expect(exported.sourceSlot?.targetStatementId).toBe(exported.exportedStatementId);
    expect(exportReference?.identity).toEqual({ kind: "module", target: {
      kind: "moduleExportSlot", statementId: exported.sourceSlot!.blockStatementId,
      moduleStatementId: definition.statementId, entryIndex: 0
    } });
  });

  it("composes a qualified record export with scalar, singular geometry, and array lowering", () => {
    const source = [
      "nui 1",
      "record Pair(x: number)",
      "point Anchor = coordinate(x: 1, y: 2)",
      "point A = coordinate(x: 3, y: 4)",
      "module Provider() {",
      "  const output: Pair = Pair(x: 7)",
      "  export { output: output }",
      "}",
      "module Mixed(width: number, anchor: point, points: point[], settings: Pair) {",
      "  namespace G {",
      "    line P = polyline(points: points, closed: false)",
      "    point Q = offset(from: anchor, dx: width + settings.x, dy: 0)",
      "  }",
      "}",
      "instance Source = Provider()",
      "instance Use = Mixed(width: 2, anchor: Anchor, points: [A], settings: Source.output)"
    ].join("\n");
    const { result } = plan(source, ["Use"], {}, true);
    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;

    const nextSource = applyLineSplices(source, result.splices);
    const groupStart = nextSource.indexOf("namespace Use {");
    const widthStart = nextSource.indexOf("const width: number = 2", groupStart);
    const pointsStart = nextSource.indexOf("const points: point[] = [A]", groupStart);
    const settingsStart = nextSource.indexOf("const settings: Pair = Source.output", groupStart);
    expect(widthStart).toBeGreaterThanOrEqual(0);
    expect(pointsStart).toBeGreaterThan(widthStart);
    expect(settingsStart).toBeGreaterThan(pointsStart);
    expect(nextSource.match(/const settings: Pair = Source.output/g)).toHaveLength(1);
    expect(nextSource).toContain("point Q = offset(from: Anchor, dx: width + settings.x, dy: 0)");

    const next = compileCurrent(nextSource, "inline-qualified-record-mix-next", true);
    const groupIndex = next.statements.findIndex((statement) => statement.kind === "namespace" && statement.name === "Use");
    const settings = next.statements.find((statement) =>
      statement.kind === "typedDeclaration" &&
      statement.name === "settings" &&
      statement.enclosing?.statementIndex === groupIndex
    );
    expect(settings).toBeDefined();
    if (!settings) return;
    const settingsIndex = next.statements.indexOf(settings);
    const settingsValue = next.sourceLexicalNamespace?.recordSemanticAnalysis?.valuesByStatementIndex.get(settingsIndex);
    expect(settingsValue?.typeIdentity).toBe("inline-qualified-record-mix-next:1");

    const sourceInstance = next.moduleSemanticAnalysis!.instances.find((instance) => instance.name === "Source")!;
    const definition = next.moduleSemanticAnalysis!.definitionsByStatementId.get(sourceInstance.callee!.definitionStatementId)!;
    const exported = definition.exports.find((entry) => entry.kind === "record" && entry.name === "output");
    if (!exported || exported.kind !== "record") throw new Error("missing record export");
    const index = createDslSemanticOccurrenceIndex(next);
    const qualifiedStart = nextSource.indexOf("Source.output", groupStart);
    const sourceReference = index.occurrences.find((occurrence) =>
      occurrence.kind === "reference" &&
      occurrence.from === qualifiedStart &&
      occurrence.to === qualifiedStart + "Source".length
    );
    const exportReference = index.occurrences.find((occurrence) =>
      occurrence.kind === "reference" &&
      occurrence.from === qualifiedStart + "Source.".length &&
      occurrence.to === qualifiedStart + "Source.output".length
    );
    expect(sourceReference && dslSemanticIdentityKey(sourceReference.identity)).toBe(
      `module:moduleInstance:${sourceInstance.statementId}`
    );
    expect(exported.sourceSlot?.targetStatementId).toBe(exported.exportedStatementId);
    expect(exportReference?.identity).toEqual({ kind: "module", target: {
      kind: "moduleExportSlot", statementId: exported.sourceSlot!.blockStatementId,
      moduleStatementId: definition.statementId, entryIndex: 0
    } });

  });

  it("substitutes repeated direct uses of one singular geometry parameter independently", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "module Box(anchor: point) {",
      "  line L = segment(start: anchor, end: anchor)",
      "}",
      "instance Copy = Box(anchor: A)"
    ].join("\n");
    const { result } = plan(source, ["Copy"]);
    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const next = applyLineSplices(source, result.splices);
    expect(next).toContain("line L = segment(start: A, end: A)");
    expect(compileCurrent(next, "inline-repeated-geometry-next").diagnostics).toEqual([]);
  });

  it("preserves nested groups as ordinary copied structure", () => {
    const source = [
      "nui 1",
      "module Stamp() {",
      "  namespace Inner {",
      "    point P = coordinate(x: 0, y: 0)",
      "  }",
      "}",
      "instance Copy = Stamp()"
    ].join("\n");
    const { result } = plan(source, ["Copy"]);

    expect(result).toMatchObject({
      status: "planned",
      targets: [{ status: "inlined" }]
    });
    if (result.status !== "planned") return;
    const nextSource = applyLineSplices(source, result.splices);
    expect(nextSource).toContain("namespace Copy {\n  namespace Inner {\n    point P = coordinate(x: 0, y: 0)\n  }\n}");
    const next = compileCurrent(nextSource, "inline-nested-group-next");
    const copyIndex = next.statements.findIndex((statement) => statement.kind === "namespace" && statement.name === "Copy");
    const innerIndex = next.statements.findIndex((statement) =>
      statement.kind === "namespace" && statement.name === "Inner" && statement.enclosing?.statementIndex === copyIndex
    );
    const pointIndex = next.statements.findIndex((statement) =>
      statement.kind === "element" && statement.name === "P" && statement.enclosing?.statementIndex === innerIndex
    );
    expect(copyIndex).toBeGreaterThanOrEqual(0);
    expect(innerIndex).toBeGreaterThanOrEqual(0);
    expect(pointIndex).toBeGreaterThanOrEqual(0);
  });

  it("preserves nested group owners while lowering an outer geometry parameter", () => {
    const source = [
      "nui 1",
      "point Outside = coordinate(x: 10, y: 0)",
      "module M(anchor: point) {",
      "  namespace G {",
      "    point Local = coordinate(x: 0, y: 0)",
      "    namespace Nested {",
      "      point FromLocal = offset(from: Local, dx: 1, dy: 0)",
      "      point FromAnchor = offset(from: anchor, dx: 2, dy: 0)",
      "    }",
      "  }",
      "}",
      "instance Use = M(anchor: Outside)"
    ].join("\n");
    const { result } = plan(source, ["Use"]);
    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;

    const nextSource = applyLineSplices(source, result.splices);
    const next = compileCurrent(nextSource, "inline-nested-groups-next");
    const index = createDslSemanticOccurrenceIndex(next);
    const useIndex = next.statements.findIndex((statement) => statement.kind === "namespace" && statement.name === "Use");
    const groupIndex = next.statements.findIndex((statement) =>
      statement.kind === "namespace" && statement.name === "G" && statement.enclosing?.statementIndex === useIndex
    );
    const nestedIndex = next.statements.findIndex((statement) =>
      statement.kind === "namespace" && statement.name === "Nested" && statement.enclosing?.statementIndex === groupIndex
    );
    const localIndex = next.statements.findIndex((statement) =>
      statement.kind === "element" && statement.name === "Local" && statement.enclosing?.statementIndex === groupIndex
    );
    const fromLocalIndex = next.statements.findIndex((statement) =>
      statement.kind === "element" && statement.name === "FromLocal" && statement.enclosing?.statementIndex === nestedIndex
    );
    const fromAnchorIndex = next.statements.findIndex((statement) =>
      statement.kind === "element" && statement.name === "FromAnchor" && statement.enclosing?.statementIndex === nestedIndex
    );
    const outsideIndex = next.statements.findIndex((statement) => statement.kind === "element" && statement.name === "Outside");
    expect(groupIndex).toBeGreaterThanOrEqual(0);
    expect(nestedIndex).toBeGreaterThanOrEqual(0);
    expect(localIndex).toBeGreaterThanOrEqual(0);
    expect(fromLocalIndex).toBeGreaterThanOrEqual(0);
    expect(fromAnchorIndex).toBeGreaterThanOrEqual(0);
    expect(outsideIndex).toBeGreaterThanOrEqual(0);
    if (localIndex < 0 || fromLocalIndex < 0 || fromAnchorIndex < 0 || outsideIndex < 0) return;

    const declarationIdentity = (statementIndex: number) => {
      const statement = next.statements[statementIndex]!;
      return index.occurrences.find((occurrence) =>
        occurrence.kind === "declaration" &&
        occurrence.from >= statement.documentRange.from &&
        occurrence.to <= statement.documentRange.to
      )?.identity;
    };
    const referenceIdentity = (statementIndex: number, token: string) => {
      const statement = next.statements[statementIndex]!;
      return index.occurrences.find((occurrence) =>
        occurrence.kind === "reference" &&
        nextSource.slice(occurrence.from, occurrence.to) === token &&
        occurrence.from >= statement.documentRange.from &&
        occurrence.to <= statement.documentRange.to
      )?.identity;
    };
    const localIdentity = declarationIdentity(localIndex);
    const outsideIdentity = declarationIdentity(outsideIndex);
    const localReference = referenceIdentity(fromLocalIndex, "Local");
    const outsideReference = referenceIdentity(fromAnchorIndex, "Outside");
    expect(localIdentity).toBeDefined();
    expect(outsideIdentity).toBeDefined();
    expect(localReference).toBeDefined();
    expect(outsideReference).toBeDefined();
    if (!localIdentity || !outsideIdentity || !localReference || !outsideReference) return;
    expect(dslSemanticIdentityKey(localReference)).toBe(dslSemanticIdentityKey(localIdentity));
    expect(dslSemanticIdentityKey(outsideReference)).toBe(dslSemanticIdentityKey(outsideIdentity));
  });

  it("preserves conditional branch ownership inside nested groups and loops", () => {
    const source = [
      "nui 1",
      "module M(flag: boolean) {",
      "  namespace G {",
      "    for i in range(min: 0, max: 1, step: 1) {",
      "      if (flag) {",
      "        point Then = coordinate(x: i, y: 0)",
      "      } else {",
      "        point Else = coordinate(x: i, y: 1)",
      "      }",
      "    }",
      "  }",
      "}",
      "instance Use = M(flag: true)"
    ].join("\n");
    const { result } = plan(source, ["Use"]);
    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const next = compileCurrent(applyLineSplices(source, result.splices), "inline-nested-conditional-next");
    const useIndex = next.statements.findIndex((statement) => statement.kind === "namespace" && statement.name === "Use");
    const groupIndex = next.statements.findIndex((statement) =>
      statement.kind === "namespace" && statement.name === "G" && statement.enclosing?.statementIndex === useIndex
    );
    const loopIndex = next.statements.findIndex((statement) =>
      statement.kind === "element" && statement.type === "forGroup" && statement.enclosing?.statementIndex === groupIndex
    );
    const conditionalIndex = next.statements.findIndex((statement) =>
      statement.kind === "element" && statement.type === "conditionalGroup" && statement.enclosing?.statementIndex === loopIndex
    );
    const thenIndex = next.statements.findIndex((statement) =>
      statement.kind === "element" && statement.name === "Then" && statement.enclosing?.statementIndex === conditionalIndex
    );
    const elseIndex = next.statements.findIndex((statement) =>
      statement.kind === "element" && statement.name === "Else" && statement.enclosing?.statementIndex === conditionalIndex
    );
    expect(groupIndex).toBeGreaterThanOrEqual(0);
    expect(loopIndex).toBeGreaterThanOrEqual(0);
    expect(conditionalIndex).toBeGreaterThanOrEqual(0);
    expect(thenIndex).toBeGreaterThanOrEqual(0);
    expect(elseIndex).toBeGreaterThanOrEqual(0);
    expect(next.statements[thenIndex]?.enclosing?.branch).toBe("then");
    expect(next.statements[elseIndex]?.enclosing?.branch).toBe("else");
    if (thenIndex < 0 || elseIndex < 0 || loopIndex < 0) return;
    const stableIds = next.statementMap!.statementIdByStatementIndex!;
    const thenLookup = resolveModuleLexicalPath(
      { sourceNamespace: next.sourceLexicalNamespace!, stableStatementIdByIndex: stableIds },
      thenIndex,
      { absolute: false, segments: ["i"] }
    );
    const elseLookup = resolveModuleLexicalPath(
      { sourceNamespace: next.sourceLexicalNamespace!, stableStatementIdByIndex: stableIds },
      elseIndex,
      { absolute: false, segments: ["i"] }
    );
    const loopId = stableIds.get(loopIndex);
    expect(thenLookup).toMatchObject({ kind: "iteration", statementId: loopId });
    expect(elseLookup).toMatchObject({ kind: "iteration", statementId: loopId });
  });

  it("preserves nested-loop iteration owners with same-name shadowing", () => {
    const source = [
      "nui 1",
      "module M() {",
      "  for i in range(min: 0, max: 1, step: 1) {",
      "    point Outer = coordinate(x: i, y: 0)",
      "    for i in range(min: 0, max: 1, step: 1) {",
      "      point Inner = coordinate(x: i, y: i)",
      "    }",
      "  }",
      "}",
      "instance Use = M()"
    ].join("\n");
    const { result } = plan(source, ["Use"]);
    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const next = compileCurrent(applyLineSplices(source, result.splices), "inline-nested-loops-next");
    const useIndex = next.statements.findIndex((statement) => statement.kind === "namespace" && statement.name === "Use");
    const loops = next.statements
      .map((statement, statementIndex) => ({ statement, statementIndex }))
      .filter(({ statement, statementIndex }) =>
        statementIndex > useIndex && statement.kind === "element" && statement.type === "forGroup"
      );
    expect(loops).toHaveLength(2);
    const outerLoop = loops.find(({ statement }) => statement.enclosing?.statementIndex === useIndex);
    const innerLoop = loops.find(({ statement }) => outerLoop && statement.enclosing?.statementIndex === outerLoop.statementIndex);
    const outerPoint = next.statements.findIndex((statement) =>
      statement.kind === "element" && statement.name === "Outer" && outerLoop && statement.enclosing?.statementIndex === outerLoop.statementIndex
    );
    const innerPoint = next.statements.findIndex((statement) =>
      statement.kind === "element" && statement.name === "Inner" && innerLoop && statement.enclosing?.statementIndex === innerLoop.statementIndex
    );
    expect(outerLoop).toBeDefined();
    expect(innerLoop).toBeDefined();
    expect(outerPoint).toBeGreaterThanOrEqual(0);
    expect(innerPoint).toBeGreaterThanOrEqual(0);
    if (!outerLoop || !innerLoop || outerPoint < 0 || innerPoint < 0) return;
    const stableIds = next.statementMap!.statementIdByStatementIndex!;
    const outerLookup = resolveModuleLexicalPath(
      { sourceNamespace: next.sourceLexicalNamespace!, stableStatementIdByIndex: stableIds },
      outerPoint,
      { absolute: false, segments: ["i"] }
    );
    const innerLookup = resolveModuleLexicalPath(
      { sourceNamespace: next.sourceLexicalNamespace!, stableStatementIdByIndex: stableIds },
      innerPoint,
      { absolute: false, segments: ["i"] }
    );
    expect(outerLookup).toMatchObject({ kind: "iteration", statementId: stableIds.get(outerLoop.statementIndex) });
    expect(innerLookup).toMatchObject({ kind: "iteration", statementId: stableIds.get(innerLoop.statementIndex) });
    expect(innerLookup).not.toMatchObject({ statementId: stableIds.get(outerLoop.statementIndex) });
  });

  it("keeps a copied nested Module's parameter, local, export, and callee identities", () => {
    const source = [
      "nui 1",
      "module Outer() {",
      "  module Inner(p: number) {",
      "    const q: number = p + 1",
      "    point P = coordinate(x: q, y: 0)",
      "    export { P: P }",
      "  }",
      "  instance Child = Inner(p: 1)",
      "}",
      "instance Use = Outer()"
    ].join("\n");
    const { result } = plan(source, ["Use"]);
    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const nextSource = applyLineSplices(source, result.splices);
    expect(nextSource).toContain("point P = coordinate(x: q, y: 0)");
    expect(nextSource).toContain("export { P: P }");
    const next = compileCurrent(nextSource, "inline-nested-module-next");
    const index = createDslSemanticOccurrenceIndex(next);
    const useIndex = next.statements.findIndex((statement) => statement.kind === "namespace" && statement.name === "Use");
    const nestedDefinitionIndex = next.statements.findIndex((statement) =>
      statement.kind === "moduleDefinition" && statement.name === "Inner" && statement.enclosing?.statementIndex === useIndex
    );
    const nestedInstanceIndex = next.statements.findIndex((statement) =>
      statement.kind === "moduleInstance" && statement.name === "Child" && statement.enclosing?.statementIndex === useIndex
    );
    const localIndex = next.statements.findIndex((statement) =>
      statement.kind === "typedDeclaration" && statement.name === "q" && statement.enclosing?.statementIndex === nestedDefinitionIndex
    );
    const pointIndex = next.statements.findIndex((statement) =>
      statement.kind === "element" && statement.name === "P" && statement.enclosing?.statementIndex === nestedDefinitionIndex
    );
    expect(nestedDefinitionIndex).toBeGreaterThanOrEqual(0);
    expect(nestedInstanceIndex).toBeGreaterThanOrEqual(0);
    expect(localIndex).toBeGreaterThanOrEqual(0);
    expect(pointIndex).toBeGreaterThanOrEqual(0);
    if (nestedDefinitionIndex < 0 || nestedInstanceIndex < 0 || localIndex < 0 || pointIndex < 0) return;

    const stableIds = next.statementMap!.statementIdByStatementIndex!;
    const nestedDefinitionId = stableIds.get(nestedDefinitionIndex);
    const nestedInstanceId = stableIds.get(nestedInstanceIndex);
    const pointId = stableIds.get(pointIndex);
    expect(nestedDefinitionId).toBeDefined();
    expect(nestedInstanceId).toBeDefined();
    expect(pointId).toBeDefined();
    const nestedDefinition = next.moduleSemanticAnalysis!.definitionsByStatementId.get(nestedDefinitionId!);
    const nestedInstance = next.moduleSemanticAnalysis!.instancesByStatementId.get(nestedInstanceId!);
    expect(nestedDefinition?.parameters[0]).toMatchObject({ parameterIndex: 0, definitionStatementId: nestedDefinitionId });
    expect(nestedDefinition?.exports).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "P", exportedStatementId: pointId })
    ]));
    expect(nestedInstance?.callee).toMatchObject({ definitionStatementId: nestedDefinitionId, name: "Inner" });

    const localDeclaration = index.occurrences.find((occurrence) =>
      occurrence.kind === "declaration" &&
      occurrence.from >= next.statements[localIndex]!.documentRange.from &&
      occurrence.to <= next.statements[localIndex]!.documentRange.to
    );
    const localReference = index.occurrences.find((occurrence) =>
      occurrence.kind === "reference" &&
      nextSource.slice(occurrence.from, occurrence.to) === "q" &&
      occurrence.from >= next.statements[pointIndex]!.documentRange.from &&
      occurrence.to <= next.statements[pointIndex]!.documentRange.to
    );
    const parameterReference = index.occurrences.find((occurrence) =>
      occurrence.kind === "reference" &&
      occurrence.identity.kind === "module" &&
      nextSource.slice(occurrence.from, occurrence.to) === "p" &&
      occurrence.from >= next.statements[localIndex]!.documentRange.from &&
      occurrence.to <= next.statements[localIndex]!.documentRange.to
    );
    expect(localDeclaration).toBeDefined();
    expect(localReference).toBeDefined();
    expect(parameterReference).toBeDefined();
    if (!localDeclaration || !localReference || !parameterReference) return;
    expect(dslSemanticIdentityKey(localReference.identity)).toBe(dslSemanticIdentityKey(localDeclaration.identity));
    expect(parameterReference.identity).toMatchObject({
      kind: "module",
      target: { kind: "moduleParameter", slot: { definitionStatementId: nestedDefinitionId, parameterIndex: 0 } }
    });
  });

  it("inlines a selected local Module instance at its enclosing Module scope", () => {
    const source = [
      "nui 1",
      "module Inner() {",
      "  point P = coordinate(x: 1, y: 0)",
      "  export { P: P }",
      "}",
      "module Outer() {",
      "  point Before = coordinate(x: 0, y: 0)",
      "  instance Child = Inner()",
      "  point After = offset(from: Child.P, dx: 1, dy: 0)",
      "}",
      "instance Use = Outer()"
    ].join("\n");
    const { result } = plan(source, ["Child"], {}, true);
    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const nextSource = applyLineSplices(source, result.splices);
    const next = compileCurrent(nextSource, "inline-local-instance-next", true);
    const outerIndex = next.statements.findIndex((statement) => statement.kind === "moduleDefinition" && statement.name === "Outer");
    const childGroupIndex = next.statements.findIndex((statement) =>
      statement.kind === "namespace" && statement.name === "Child" && statement.enclosing?.statementIndex === outerIndex
    );
    const pointIndex = next.statements.findIndex((statement) =>
      statement.kind === "element" && statement.name === "P" && statement.enclosing?.statementIndex === childGroupIndex
    );
    const afterIndex = next.statements.findIndex((statement) =>
      statement.kind === "element" && statement.name === "After" && statement.enclosing?.statementIndex === outerIndex
    );
    expect(childGroupIndex).toBeGreaterThanOrEqual(0);
    expect(pointIndex).toBeGreaterThanOrEqual(0);
    expect(afterIndex).toBeGreaterThanOrEqual(0);
    if (childGroupIndex < 0 || pointIndex < 0 || afterIndex < 0) return;
    const index = createDslSemanticOccurrenceIndex(next);
    const childDeclaration = index.occurrences.find((occurrence) =>
      occurrence.kind === "declaration" &&
      occurrence.from >= next.statements[childGroupIndex]!.documentRange.from &&
      occurrence.to <= next.statements[childGroupIndex]!.documentRange.to
    );
    const pointDeclaration = index.occurrences.find((occurrence) =>
      occurrence.kind === "declaration" &&
      occurrence.from >= next.statements[pointIndex]!.documentRange.from &&
      occurrence.to <= next.statements[pointIndex]!.documentRange.to
    );
    const childReference = index.occurrences.find((occurrence) =>
      occurrence.kind === "reference" &&
      nextSource.slice(occurrence.from, occurrence.to) === "Child" &&
      occurrence.from >= next.statements[afterIndex]!.documentRange.from &&
      occurrence.to <= next.statements[afterIndex]!.documentRange.to
    );
    const pointReference = index.occurrences.find((occurrence) =>
      occurrence.kind === "reference" &&
      nextSource.slice(occurrence.from, occurrence.to) === "P" &&
      occurrence.from >= next.statements[afterIndex]!.documentRange.from &&
      occurrence.to <= next.statements[afterIndex]!.documentRange.to
    );
    expect(childDeclaration).toBeDefined();
    expect(pointDeclaration).toBeDefined();
    expect(childReference).toBeDefined();
    expect(pointReference).toBeDefined();
    if (!childDeclaration || !pointDeclaration || !childReference || !pointReference) return;
    expect(dslSemanticIdentityKey(childReference.identity)).toBe(dslSemanticIdentityKey(childDeclaration.identity));
    expect(dslSemanticIdentityKey(pointReference.identity)).toBe(dslSemanticIdentityKey(pointDeclaration.identity));
  });

  it("composes scalar, singular geometry, and geometry-array lowering inside nested structure", () => {
    const source = [
      "nui 1",
      "point Anchor = coordinate(x: 1, y: 2)",
      "point A = coordinate(x: 3, y: 4)",
      "module M(width: number, anchor: point, points: point[]) {",
      "  namespace G {",
      "    line P = polyline(points: points, closed: false)",
      "    point Q = offset(from: anchor, dx: width, dy: 0)",
      "  }",
      "}",
      "instance Use = M(width: 3, anchor: Anchor, points: [A])"
    ].join("\n");
    const { result } = plan(source, ["Use"]);
    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const next = applyLineSplices(source, result.splices);
    expect(next).toContain("const width: number = 3");
    expect(next).toContain("const points: point[] = [A]");
    expect(next).toContain("line P = polyline(points: points, closed: false)");
    expect(next).toContain("point Q = offset(from: Anchor, dx: width, dy: 0)");
    expect(compileCurrent(next, "inline-nested-lowering-next").diagnostics).toEqual([]);
  });

  it("preserves external instance-member resolution to the generated group member", () => {
    const source = [
      "nui 1",
      "module Stamp(width: number) {",
      "  point Anchor = coordinate(x: width, y: 0)",
      "  export { Anchor: Anchor }",
      "}",
      "instance Copy = Stamp(width: 10)",
      "point User = offset(from: Copy.Anchor, dx: 1, dy: 0)",
      "const Observed: number = Copy.Anchor#x + 2"
    ].join("\n");
    const { result } = plan(source, ["Copy"], {}, true);

    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const nextSource = applyLineSplices(source, result.splices);
    expect(nextSource).toContain("point User = offset(from: Copy::Anchor, dx: 1, dy: 0)");
    expect(nextSource).toContain("const Observed: number = Copy::Anchor#x + 2");
    const next = compileCurrent(nextSource, "inline-next", true);

    const afterIndex = createDslSemanticOccurrenceIndex(next);
    const statementRange = (statementIndex: number) => next.statements[statementIndex]!.documentRange;
    const occurrenceFor = (
      statementIndex: number,
      token: string,
      kind: "declaration" | "reference"
    ) => afterIndex.occurrences.find((occurrence) => {
      const range = statementRange(statementIndex);
      return occurrence.kind === kind &&
        nextSource.slice(occurrence.from, occurrence.to) === token &&
        occurrence.from >= range.from &&
        occurrence.to <= range.to;
    });

    const copyGroupIndex = next.statements.findIndex((statement) =>
      statement.kind === "namespace" && statement.name === "Copy"
    );
    const anchorIndex = next.statements.findIndex((statement) =>
      statement.name === "Anchor" && statement.enclosing?.statementIndex === copyGroupIndex
    );
    const userIndex = next.statements.findIndex((statement) => statement.name === "User");
    expect(copyGroupIndex).toBeGreaterThanOrEqual(0);
    expect(anchorIndex).toBeGreaterThanOrEqual(0);
    expect(userIndex).toBeGreaterThanOrEqual(0);

    const copyDeclaration = occurrenceFor(copyGroupIndex, "Copy", "declaration");
    const anchorDeclaration = occurrenceFor(anchorIndex, "Anchor", "declaration");
    const copyReference = occurrenceFor(userIndex, "Copy", "reference");
    const anchorReference = occurrenceFor(userIndex, "Anchor", "reference");
    expect(copyDeclaration).toBeDefined();
    expect(anchorDeclaration).toBeDefined();
    expect(copyReference).toBeDefined();
    expect(anchorReference).toBeDefined();
    if (!copyDeclaration || !anchorDeclaration || !copyReference || !anchorReference) return;

    expect(dslSemanticIdentityKey(copyReference.identity)).toBe(dslSemanticIdentityKey(copyDeclaration.identity));
    expect(dslSemanticIdentityKey(anchorReference.identity)).toBe(dslSemanticIdentityKey(anchorDeclaration.identity));
    expect(result.targets[0]).toMatchObject({ status: "inlined", generatedGroupName: "Copy" });
  });

  it("fails closed when the supplied semantic callee is deliberately made to drift from authored source", () => {
    const source = [
      "nui 1",
      "module First() {",
      "  point A = coordinate(x: 0, y: 0)",
      "}",
      "module Second() {",
      "  point B = coordinate(x: 1, y: 0)",
      "}",
      "instance Copy = First()"
    ].join("\n");
    const compiled = compileCurrent(source);
    const copyIndex = compiled.statements.findIndex((statement) => statement.name === "Copy");
    const secondIndex = compiled.statements.findIndex((statement) => statement.name === "Second");
    const copyId = compiled.statementMap!.statementIdByStatementIndex!.get(copyIndex)!;
    const secondId = compiled.statementMap!.statementIdByStatementIndex!.get(secondIndex)!;
    const second = compiled.moduleSemanticAnalysis!.definitionsByStatementId.get(secondId)!;
    const originalInstance = compiled.moduleSemanticAnalysis!.instancesByStatementId.get(copyId)!;
    const driftedInstance = {
      ...originalInstance,
      callee: { definitionStatementId: secondId, definitionStatementIndex: secondIndex, name: second.name }
    };
    const driftedInstances = new Map(compiled.moduleSemanticAnalysis!.instancesByStatementId);
    driftedInstances.set(copyId, driftedInstance);
    const driftedAnalysis = {
      ...compiled.moduleSemanticAnalysis!,
      instancesByStatementId: driftedInstances,
      instances: compiled.moduleSemanticAnalysis!.instances.map((instance) =>
        instance.statementId === copyId ? driftedInstance : instance
      )
    };
    const result = planInlineModule({
      source: { normalizedSource: source, sourceRevision: REVISION },
      compiled: { ...compiled, moduleSemanticAnalysis: driftedAnalysis },
      targets: [{ documentKey: null, statementId: copyId }],
      policy: DEFAULT_POLICY
    });

    expect(result).toMatchObject({ status: "planned", splices: [] });
    if (result.status !== "planned") return;
    expect(result.targets).toMatchObject([
      { status: "skipped", code: "unresolved-callee" }
    ]);
  });

  it("substitutes geometry builtin operands with exact caller targets", () => {
    const source = [
      "nui 1",
      "point Origin = coordinate(x: 0, y: 0)",
      "point P = coordinate(x: 3, y: 4)",
      "line Baseline = segment(start: (0, 0), end: (10, 0))",
      "module Measures(origin: point, p: point, baseline: line) {",
      "  const radius: number = distance(origin, p)",
      "  const direction: number = angle(origin, p)",
      "  const height: number = lineDistance(p, baseline)",
      "}",
      "instance Use = Measures(origin: Origin, p: P, baseline: Baseline)"
    ].join("\n");
    const { result } = plan(source, ["Use"]);
    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const nextSource = applyLineSplices(source, result.splices);
    const next = compileCurrent(nextSource, "inline-builtins-next");
    const targetsFor = (name: string) => {
      const binding = next.bindingAnalysis?.catalog.bindings.find((candidate) => candidate.name === name);
      const statement = binding
        ? next.scalarProgram?.statements.find((candidate) => candidate.bindingId === binding.id)
        : undefined;
      return statement ? geometryTargetIds(statement.declaration.initializer) : [];
    };
    expect(targetsFor("radius")).toEqual(["inline-builtins-next:1", "inline-builtins-next:2"]);
    expect(targetsFor("direction")).toEqual(["inline-builtins-next:1", "inline-builtins-next:2"]);
    expect(targetsFor("height")).toEqual(["inline-builtins-next:2", "inline-builtins-next:3"]);
    expect(nextSource).toContain("distance(Origin, P)");
    expect(nextSource).toContain("angle(Origin, P)");
    expect(nextSource).toContain("lineDistance(P, Baseline)");
  });

  it("substitutes a line geometry property without evaluating it", () => {
    const source = [
      "nui 1",
      "line Baseline = segment(start: (0, 0), end: (10, 0))",
      "module Measure(lineA: line) {",
      "  const length: number = lineA#length",
      "}",
      "instance Use = Measure(lineA: Baseline)"
    ].join("\n");
    const { result } = plan(source, ["Use"], {}, true);
    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const nextSource = applyLineSplices(source, result.splices);
    expect(nextSource).toContain("const length: number = Baseline#length");
    const next = compileCurrent(nextSource, "inline-property-next", true);
    const binding = next.bindingAnalysis?.catalog.bindings.find((candidate) => candidate.name === "length");
    const declaration = binding
      ? next.scalarProgram?.statements.find((candidate) => candidate.bindingId === binding.id)?.declaration.initializer
      : undefined;
    expect(declaration?.kind).toBe("geometryProperty");
    if (declaration?.kind !== "geometryProperty") return;
    expect(declaration.elementId).toBe("inline-property-next:1");
  });

  it("canonicalizes only a substituted geometry reference captured by a copied local", () => {
    const source = [
      "nui 1",
      "point Input = coordinate(x: 1, y: 2)",
      "module M(anchor: point) {",
      "  point Input = coordinate(x: 9, y: 9)",
      "  point Copy = offset(from: anchor, dx: 1, dy: 0)",
      "}",
      "instance Use = M(anchor: Input)"
    ].join("\n");
    const { result } = plan(source, ["Use"]);
    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const nextSource = applyLineSplices(source, result.splices);
    const generated = nextSource.slice(nextSource.indexOf("namespace Use {"));
    expect(generated).toContain("point Copy = offset(from: ::Input, dx: 1, dy: 0)");
    expect(generated).not.toContain("point Copy = offset(from: Input, dx: 1, dy: 0)");
    expect(compileCurrent(nextSource, "inline-capture-next").diagnostics).toEqual([]);
  });

  it("preserves a coordinate geometry argument in a supported direct geometry role", () => {
    const source = [
      "nui 1",
      "module M(anchor: point) {",
      "  point P = offset(from: anchor, dx: 1, dy: 0)",
      "}",
      "instance Use = M(anchor: (0, 0))"
    ].join("\n");
    const { result } = plan(source, ["Use"]);
    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const nextSource = applyLineSplices(source, result.splices);
    expect(nextSource).toContain("point P = offset(from: (0, 0), dx: 1, dy: 0)");
    const generated = nextSource.slice(nextSource.indexOf("namespace Use {"));
    expect(generated).not.toContain("anchor");
    expect(nextSource).not.toContain("const anchor");
    expect(compileCurrent(nextSource, "inline-coordinate-next").diagnostics).toEqual([]);
  });

  it("fails closed when a coordinate argument would need an unsynthesized property source", () => {
    const source = [
      "nui 1",
      "module M(anchor: point) {",
      "  const x: number = anchor#x",
      "}",
      "instance Use = M(anchor: (0, 0))"
    ].join("\n");
    const { result } = plan(source, ["Use"], {}, true);
    expect(result).toMatchObject({ status: "rejected", code: "unsafe-rewrite" });
    expect("splices" in result).toBe(false);
  });

  it("keeps public path parameters path-typed while using the broad line runtime source", () => {
    const source = [
      "nui 1",
      "arc A = arc(center: (0, 0), radius: 5, start: 0, end: 90)",
      "module M(path: path) {",
      "  point P = onLine(from: path#end, ratio: 0.5)",
      "}",
      "instance Use = M(path: A)"
    ].join("\n");
    const { compiled, result } = plan(source, ["Use"], {}, true);
    const definition = compiled.moduleSemanticAnalysis?.definitions.find((candidate) => candidate.name === "M");
    expect(definition?.parameters[0]?.type?.kind).toBe("path");
    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const nextSource = applyLineSplices(source, result.splices);
    expect(nextSource).toContain("point P = onLine(from: A#end, ratio: 0.5)");
    expect(nextSource).not.toContain("const path");
    expect(compileCurrent(nextSource, "inline-path-next", true).diagnostics).toEqual([]);
  });

  it("lowers mixed scalar and singular geometry parameters independently", () => {
    const source = [
      "nui 1",
      "point Input = coordinate(x: 1, y: 2)",
      "module Mixed(width: number, anchor: point) {",
      "  point P = offset(from: anchor, dx: width, dy: 0)",
      "}",
      "instance Use = Mixed(width: 3, anchor: Input)"
    ].join("\n");
    const { result } = plan(source, ["Use"]);
    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const nextSource = applyLineSplices(source, result.splices);
    expect(nextSource).toContain("const width: number = 3");
    expect(nextSource).toContain("point P = offset(from: Input, dx: width, dy: 0)");
    expect(nextSource).not.toContain("const anchor");
    expect(compileCurrent(nextSource, "inline-mixed-next").diagnostics).toEqual([]);
  });

  it("keeps two instances of one Module geometry-local to their own caller targets", () => {
    const source = [
      "nui 1",
      "point FirstInput = coordinate(x: 1, y: 0)",
      "point SecondInput = coordinate(x: 2, y: 0)",
      "module M(anchor: point) {",
      "  point P = offset(from: anchor, dx: 1, dy: 0)",
      "}",
      "instance First = M(anchor: FirstInput)",
      "instance Second = M(anchor: SecondInput)"
    ].join("\n");
    const { result } = plan(source, ["First", "Second"]);
    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const nextSource = applyLineSplices(source, result.splices);
    const first = nextSource.slice(nextSource.indexOf("namespace First {"), nextSource.indexOf("namespace Second {"));
    const second = nextSource.slice(nextSource.indexOf("namespace Second {"));
    expect(first).toContain("from: FirstInput");
    expect(first).not.toContain("from: SecondInput");
    expect(second).toContain("from: SecondInput");
    expect(second).not.toContain("from: FirstInput");
    expect(compileCurrent(nextSource, "inline-multi-next").diagnostics).toEqual([]);
  });
});

describe("planInlineModule Checkpoint 5 geometry-array parameters", () => {
  it("lowers a required point[] literal to one exact typed local const", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "module Outline(points: point[]) {",
      "  line P = polyline(points: points, closed: false)",
      "}",
      "instance Use = Outline(points: [A, B])"
    ].join("\n");
    const { result } = plan(source, ["Use"]);
    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const next = applyLineSplices(source, result.splices);
    expect(next).toContain("const points: point[] = [A, B]");
    expect(next.match(/const points: point\[\]/g)).toHaveLength(1);
    expect(next).toContain("line P = polyline(points: points, closed: false)");
    expect(next).not.toContain("polyline(points: [A, B]");
    expect(compileCurrent(next, "inline-array-point-next").diagnostics).toEqual([]);
  });

  it("preserves a required line[] source-array reference and its authored type", () => {
    const source = [
      "nui 1",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "const sourceLines: line[] = [A]",
      "module Outline(lines: line[]) {",
      "  line P = offset(sources: lines, distance: 1, side: @left, closed: false)",
      "}",
      "instance Use = Outline(lines: sourceLines)"
    ].join("\n");
    const { result } = plan(source, ["Use"]);
    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const next = applyLineSplices(source, result.splices);
    expect(next).toContain("const lines: line[] = sourceLines");
    expect(next).toContain("offset(sources: lines, distance: 1");
    expect(next).not.toContain("const lines: line[] = [A]");
    expect(compileCurrent(next, "inline-array-line-next").diagnostics).toEqual([]);
  });

  it("preserves line[] to path[] covariance through the existing array semantics", () => {
    const source = [
      "nui 1",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "const lines: line[] = [A]",
      "module Outline(paths: path[]) {",
      "  line P = offset(sources: paths, distance: 1, side: @left, closed: false)",
      "}",
      "instance Use = Outline(paths: lines)"
    ].join("\n");
    const { result } = plan(source, ["Use"]);
    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const next = applyLineSplices(source, result.splices);
    expect(next).toContain("const paths: path[] = lines");
    expect(compileCurrent(next, "inline-array-path-next").diagnostics).toEqual([]);
  });

  it("preserves a whole geometry-array export through an earlier Module instance", () => {
    const source = [
      "nui 1",
      "module Producer() {",
      "  line Edge = segment(start: (0, 0), end: (10, 0))",
      "  const exportedPaths: path[] = [Edge]",
      "  export { PublicPaths: exportedPaths }",
      "}",
      "module Consumer(paths: path[]) {",
      "}",
      "instance producer = Producer()",
      "instance Use = Consumer(paths: producer.PublicPaths)"
    ].join("\n");
    const { compiled, result } = plan(source, ["Use"], {}, true);
    const exported = compiled.sourceLexicalNamespace?.geometryArraySemanticAnalysis?.values.find((value) =>
      value.name === "exportedPaths"
    );
    expect(exported?.type.elementType).toBe("path");
    expect(compiled.moduleSemanticAnalysis?.definitions.find(def => def.name === "Producer")?.exports)
      .toEqual([expect.objectContaining({ kind: "collection", name: "PublicPaths",
        exportedStatementId: exported?.statementId, sourceSlot: expect.objectContaining({ entryIndex: 0 }) })]);
    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;

    const nextSource = applyLineSplices(source, result.splices);
    expect(nextSource).toContain("const paths: path[] = producer.PublicPaths");
    expect(nextSource.match(/const paths: path\[\] = producer.PublicPaths/g)).toHaveLength(1);
    const next = compileCurrent(nextSource, "inline-array-export-next", true);
    const groupIndex = next.statements.findIndex((statement) => statement.kind === "namespace" && statement.name === "Use");
    const generated = next.statements.find((statement) =>
      statement.kind === "typedDeclaration" &&
      statement.name === "paths" &&
      statement.enclosing?.statementIndex === groupIndex
    );
    expect(generated).toBeDefined();
    if (!generated) return;
    const arrayValue = next.sourceLexicalNamespace?.geometryArraySemanticAnalysis?.valuesByStatementIndex.get(
      next.statements.indexOf(generated)
    );
    expect(arrayValue?.type.elementType).toBe("path");
    expect(arrayValue?.value?.kind).toBe("alias");
    if (!arrayValue?.value || arrayValue.value.kind !== "alias") return;
    const producerIndex = next.statements.findIndex((statement) =>
      statement.kind === "moduleInstance" && statement.name === "producer"
    );
    const producerId = next.statementMap?.statementIdByStatementIndex?.get(producerIndex);
    expect(producerId).toBeDefined();
    expect(arrayValue.value.targetValueId).toBe(JSON.stringify(["module-array-export", producerId, "PublicPaths"]));
    const producer = producerId
      ? next.moduleSemanticAnalysis?.instancesByStatementId.get(producerId)
      : undefined;
    const publicEntry = producer?.callee && next.moduleSemanticAnalysis?.definitionsByStatementId
      .get(producer.callee.definitionStatementId)?.exports.find(entry => entry.name === "PublicPaths");
    const resolvedExport = publicEntry && next.sourceLexicalNamespace?.geometryArraySemanticAnalysis
      ?.valuesByStatementId.get(publicEntry.exportedStatementId);
    expect(publicEntry?.sourceSlot?.targetStatementId).toBe(resolvedExport?.statementId);
    expect(resolvedExport?.name).toBe("exportedPaths");
    expect(resolvedExport?.statementId).toBeDefined();
    expect(resolvedExport?.type.elementType).toBe("path");
  });

  it("canonicalizes only a capture-changing source-array reference", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 1, y: 2)",
      "const points: point[] = [A]",
      "module M(points: point[]) {",
      "  line P = polyline(points: points, closed: false)",
      "}",
      "instance Use = M(points: points)"
    ].join("\n");
    const { result } = plan(source, ["Use"]);
    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const next = applyLineSplices(source, result.splices);
    expect(next).toContain("const points: point[] = ::points");
    expect(next).not.toContain("const points: point[] = points");
    expect(compileCurrent(next, "inline-array-capture-next").diagnostics).toEqual([]);
  });

  it("keeps caller geometry-array ownership when the Module has a same-name local", () => {
    const source = [
      "nui 1",
      "point Input = coordinate(x: 1, y: 2)",
      "module M(points: point[]) {",
      "  point Input = coordinate(x: 9, y: 9)",
      "  line P = polyline(points: points, closed: false)",
      "}",
      "instance Use = M(points: [Input])"
    ].join("\n");
    const compiled = compileCurrent(source);
    const result = planInlineModule({
      source: { normalizedSource: source, sourceRevision: REVISION },
      compiled,
      targets: [targetFor(compiled, "Use")],
      policy: DEFAULT_POLICY
    });
    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const next = applyLineSplices(source, result.splices);
    expect(next).toContain("const points: point[] = [::Input]");
    expect(compileCurrent(next, "inline-array-shadow-next").diagnostics).toEqual([]);
  });

  it("lowers mixed scalar, singular geometry, and geometry-array parameters in callee order", () => {
    const source = [
      "nui 1",
      "point Anchor = coordinate(x: 1, y: 2)",
      "point A = coordinate(x: 3, y: 4)",
      "module Mixed(width: number, anchor: point, points: point[]) {",
      "  line P = polyline(points: points, closed: false)",
      "  point Q = offset(from: anchor, dx: width, dy: 0)",
      "}",
      "instance Use = Mixed(width: 3, anchor: Anchor, points: [A])"
    ].join("\n");
    const { result } = plan(source, ["Use"]);
    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const next = applyLineSplices(source, result.splices);
    expect(next.indexOf("const width: number = 3")).toBeLessThan(next.indexOf("const points: point[] = [A]"));
    expect(next).toContain("const points: point[] = [A]");
    expect(next).toContain("polyline(points: points, closed: false)");
    expect(next).toContain("offset(from: Anchor, dx: width, dy: 0)");
    expect(next).not.toContain("const anchor");
    expect(compileCurrent(next, "inline-array-mixed-next").diagnostics).toEqual([]);
  });

  it("keeps geometry-array locals and caller sources target-local for multiple instances", () => {
    const source = [
      "nui 1",
      "point FirstPoint = coordinate(x: 1, y: 0)",
      "point SecondPoint = coordinate(x: 2, y: 0)",
      "module M(points: point[]) {",
      "  line P = polyline(points: points, closed: false)",
      "}",
      "instance First = M(points: [FirstPoint])",
      "instance Second = M(points: [SecondPoint])"
    ].join("\n");
    const { result } = plan(source, ["First", "Second"]);
    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const next = applyLineSplices(source, result.splices);
    const first = next.slice(next.indexOf("namespace First {"), next.indexOf("namespace Second {"));
    const second = next.slice(next.indexOf("namespace Second {"));
    expect(first).toContain("const points: point[] = [FirstPoint]");
    expect(first).not.toContain("SecondPoint");
    expect(second).toContain("const points: point[] = [SecondPoint]");
    expect(second).not.toContain("FirstPoint");
    expect(compileCurrent(next, "inline-array-multi-next").diagnostics).toEqual([]);
  });

  it("proves generated array locals and copied body references through semantic owners", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "module M(points: point[]) {",
      "  line P = polyline(points: points, closed: false)",
      "}",
      "instance Use = M(points: [A])"
    ].join("\n");
    const { result } = plan(source, ["Use"]);
    expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
    if (result.status !== "planned") return;
    const nextSource = applyLineSplices(source, result.splices);
    const next = compileCurrent(nextSource, "inline-array-proof-next");
    const groupIndex = next.statements.findIndex((statement) => statement.kind === "namespace" && statement.name === "Use");
    const generated = next.statements.find((statement) =>
      statement.kind === "typedDeclaration" &&
      statement.name === "points" &&
      statement.enclosing?.statementIndex === groupIndex
    );
    const bodyIndex = next.statements.findIndex((statement) =>
      statement.kind === "element" && statement.name === "P" && statement.enclosing?.statementIndex === groupIndex
    );
    expect(generated).toBeDefined();
    expect(bodyIndex).toBeGreaterThanOrEqual(0);
    if (!generated || bodyIndex < 0) return;
    const arrayValue = next.sourceLexicalNamespace?.geometryArraySemanticAnalysis?.valuesByStatementIndex.get(next.statements.indexOf(generated));
    expect(arrayValue?.type.elementType).toBe("point");
    const resolved = resolveSourceLexicalPath(next.sourceLexicalNamespace!, bodyIndex, {
      absolute: false,
      segments: ["points"]
    });
    expect(resolved.kind).toBe("resolved");
    if (resolved.kind !== "resolved") return;
    expect(resolved.declaration.statementId).toBe(next.statementMap?.statementIdByStatementIndex?.get(next.statements.indexOf(generated)));
  });
});

it("#2320 inlines a Record provider by exact receiver and export identities", () => {
  const source = [
    "nui 1", "record Pair(x: number)",
    "module Provider(input: number) {", "  const output: Pair = Pair(x: input)", "  export { output: output }", "}",
    "instance Source = Provider(input: 3)",
    "instance Other = Provider(input: 8)",
    "const Local: Pair = Pair(x: 17)",
    "point P = coordinate(x: Source.output.x, y: 0) // keep this",
    "point Q = coordinate(x: Other.output.x, y: Local.x)"
  ].join("\n");
  const { compiled, result } = plan(source, ["Source"]);
  expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
  if (result.status !== "planned") return;
  const next = applyLineSplices(source, result.splices);
  expect(next).toContain("point P = coordinate(x: Source::output.x, y: 0) // keep this");
  expect(next).toContain("point Q = coordinate(x: Other.output.x, y: Local.x)");
  const edited = compileCurrent(next, "inline-record-provider-after");
  const groupIndex = edited.statements.findIndex(statement => statement.kind === "namespace" && statement.name === "Source");
  const recordIndex = edited.statements.findIndex(statement => statement.kind === "typedDeclaration" &&
    statement.name === "output" && statement.enclosing?.statementIndex === groupIndex);
  expect(groupIndex).toBeGreaterThanOrEqual(0);
  expect(recordIndex).toBeGreaterThan(groupIndex);
  const groupId = edited.statementMap!.statementIdByStatementIndex!.get(groupIndex);
  expect(groupId).toBeDefined();
  expect(edited.statementMap!.elementIdByStatementIndex!.get(groupIndex)).toBeUndefined();
  const recordId = edited.statementMap!.statementIdByStatementIndex!.get(recordIndex);
  const start = next.indexOf("Source::output.x");
  const occurrences = createDslSemanticOccurrenceIndex(edited).occurrences;
  const identityAt = (from: number, to: number) => occurrences.filter(item =>
    item.kind === "reference" && item.from === from && item.to === to).map(item => dslSemanticIdentityKey(item.identity));
  expect(identityAt(start, start + "Source".length)).toContain(`source:${groupId}`);
  expect(identityAt(start + "Source::".length, start + "Source::output".length)).toContain(`recordValue:${recordId}`);
  for (const document of [compiled, edited]) {
    if (!isLastGoodDslDocument(document)) throw new Error("Expected a valid document");
    const elements = document.document.elements;
    const options = buildEvaluationOptions({ compiledDocument: document, evaluationLimitIndex: document.document.evaluationLimitIndex });
    for (const evaluated of [evaluateElements(elements, options),
      evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
      expect(evaluated.errors).toEqual([]);
      const point = (name: string) => evaluated.computedGeometry.get(elements.find(item => item.name === name)!.id);
      expect(point("P")).toMatchObject({ kind: "point", x: 3, y: 0 });
      expect(point("Q")).toMatchObject({ kind: "point", x: 8, y: 17 });
    }
  }
});

it("#1967 inlines a grouped public alias to its proven internal path and retains entry comments", () => {
  const source = [
    "nui 1", "module Maker() {", "  namespace Frame {",
    "    line Edge = segment(start: (0, 0), end: (8, 0))", "  }",
    "  export {", "    // Keep this authored note.", "    Visible: Frame::Edge, // Keep this trailing note.",
    "  }", "}", "instance Part = Maker()",
    "point P = offset(from: Part.Visible#end, dx: 1, dy: 0)"
  ].join("\n");
  const { result } = plan(source, ["Part"], {}, true);
  expect(result.status, result.status === "rejected" ? result.message : undefined).toBe("planned");
  if (result.status !== "planned") return;
  const next = applyLineSplices(source, result.splices);
  expect(next).toContain("namespace Part {");
  expect(next).toContain("offset(from: Part::Frame::Edge#end, dx: 1, dy: 0)");
  expect(next.match(/export \{/gu)).toHaveLength(1);
  expect(next.match(/Keep this authored note\./gu)).toHaveLength(2);
  expect(next.match(/Keep this trailing note\./gu)).toHaveLength(2);
  const compiled = compileCurrent(next, "inlined-export-slot", true);
  if (!isLastGoodDslDocument(compiled)) throw new Error("expected exact compiled inline result");
  const point = compiled.document.elements.find(element => element.name === "P");
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex });
  expect(point).toBeDefined();
  expect(evaluateElements(compiled.document.elements, options).computedGeometry.get(point!.id))
    .toMatchObject({ kind: "point", x: 9, y: 0 });
});
