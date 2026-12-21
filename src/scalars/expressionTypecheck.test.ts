import { afterEach, describe, expect, it, vi } from "vitest";
import { buildDslBindingAdapterSeeds } from "@nuinuicad/nui-language";
import { compileDslToElements } from "@nuinuicad/nui-language";
import { parseDsl } from "@nuinuicad/nui-language";
import type { DslStatement } from "@nuinuicad/nui-language";
import { buildBindingCatalog, type Binding, type BindingCatalog } from "@nuinuicad/nui-language";
import { resolveBindingReferenceForTests, type BindingResolution } from "@nuinuicad/nui-language";
import { parseScalarExpression } from "@nuinuicad/nui-language";
import type { ScalarExpressionAst } from "@nuinuicad/nui-language";
import { collectScalarExpressionReferences } from "@nuinuicad/nui-language";
import { typecheckScalarExpression } from "@nuinuicad/nui-language";
import { buildLexicalScopeIndex } from "@nuinuicad/nui-language";
import type {
  ScalarExpressionResolvedGeometryProperty,
  ScalarExpressionResolvedReference,
  ScalarExpressionTypecheckResult
} from "@nuinuicad/nui-language";
import type { ScalarExpressionType, ScalarType } from "@nuinuicad/nui-language";
import { builtinFunctions } from "@nuinuicad/nui-language";
import type { BuiltinFunctionDefinition, BuiltinFunctionName } from "@nuinuicad/nui-language";

// --- shared fixtures -------------------------------------------------------

const fullSpan = (source: string) => ({ start: 0, end: source.length });

const astFor = (expr: string): ScalarExpressionAst => {
  const result = parseScalarExpression(expr, fullSpan(expr));
  if (!result.ast) throw new Error(`expected a successful parse of ${JSON.stringify(expr)}, got ${JSON.stringify(result)}`);
  return result.ast;
};

const check = (
  expr: string,
  expectedType: ScalarExpressionType | null = null,
  references: readonly (BindingResolution | ScalarExpressionResolvedReference)[] = []
): ScalarExpressionTypecheckResult => typecheckScalarExpression(astFor(expr), { expectedType, references });

/** Real DSL -> scope index -> binding catalog pipeline, mirroring the
 * `catalogFor` helper already used by bindingResolution.test.ts /
 * bindingAnalysis.test.ts, so this module's tests exercise genuine
 * `BindingResolution` values rather than reinventing binding semantics. */
const catalogFor = (source: string): BindingCatalog => {
  const parsed = parseDsl(source);
  expect(parsed.diagnostics.filter((item) => item.severity === "error")).toEqual([]);
  const statements: readonly DslStatement[] = parsed.statements;
  const stableIds = new Map(statements.map((_, index) => [index, `stable-${index}`]));
  const scopeIndex = buildLexicalScopeIndex(statements, (index) => stableIds.get(index)!);
  const compiled = compileDslToElements(source, { elements: [], mode: "document", majorVersion: 1 });
  const reconciledContainers = { elements: compiled.elements, elementIdByStatementIndex: compiled.elementIdsByStatementIndex ?? new Map() };
  const adapter = buildDslBindingAdapterSeeds({ statements, scopeIndex, stableStatementIdByIndex: stableIds, reconciledContainers });
  return buildBindingCatalog({
    scopeIndex,
    stableStatementIdByIndex: stableIds,
    iterationBindings: adapter.iterationBindings,
    containerIndex: adapter.containerIndex
  });
};

const resolutionAt = (catalog: BindingCatalog, name: string, statementIndex: number, fromBindingId?: string): BindingResolution =>
  resolveBindingReferenceForTests(catalog, name, { scopeId: "root", statementIndex }, fromBindingId);

const choiceType = (options: readonly string[]): ScalarType => ({ kind: "choice", options });

/** Contract from typedExpressionAst.ts: one-way, not "iff". */
const assertInvariant = (result: ScalarExpressionTypecheckResult) => {
  if (result.type !== null) expect(result.diagnostics).toEqual([]);
  if (result.diagnostics.length > 0) expect(result.type).toBeNull();
};

const geometryResolution = (geometryType: "point" | "line" | "path"): ScalarExpressionResolvedReference => ({
  kind: "resolvedGeometry",
  target: { statementId: `stable-${geometryType}`, statementIndex: 0, geometryType }
});

const namedTestDefinition: BuiltinFunctionDefinition = {
  name: "namedTest" as BuiltinFunctionName,
  signatures: [{
    callingStyle: "named",
    parameters: [{ name: "first", type: { kind: "number" } }, { name: "second", type: { kind: "number" } }],
    returnType: { kind: "number" }
  }]
};

const withNamedTestBuiltin = () => {
  const original = builtinFunctions.getBuiltinFunctionDefinition;
  vi.spyOn(builtinFunctions, "getBuiltinFunctionDefinition").mockImplementation((name) =>
    name === "namedTest" ? namedTestDefinition : original(name)
  );
};

afterEach(() => vi.restoreAllMocks());

// --- operator cross product -------------------------------------------------

describe("typecheckScalarExpression / arithmetic operators (+ - * / % ^)", () => {
  it.each(["+", "-", "*", "/", "%", "^"])("accepts number %s number and yields number", (op) => {
    const result = check(`1 ${op} 2`);
    expect(result.type).toEqual({ kind: "number" });
    expect(result.diagnostics).toEqual([]);
    assertInvariant(result);
  });

  it.each(["-", "*", "/", "%", "^"])("rejects string %s string, flagging both operands independently", (op) => {
    const expr = `"a" ${op} "b"`;
    const result = check(expr);
    expect(result.type).toBeNull();
    expect(result.diagnostics).toHaveLength(2);
    expect(result.diagnostics.every((d) => d.code === "scalar-type-mismatch")).toBe(true);
    expect(result.diagnostics[0]).toMatchObject({ span: { start: expr.indexOf('"a"'), end: expr.indexOf('"a"') + 3 } });
    expect(result.diagnostics[1]).toMatchObject({ span: { start: expr.indexOf('"b"'), end: expr.indexOf('"b"') + 3 } });
    assertInvariant(result);
  });

  it("accepts chained string addition without changing the left associativity", () => {
    const result = check('"日本" + "" + "A"');
    expect(result.diagnostics).toEqual([]);
    expect(result.type).toEqual({ kind: "string" });
    assertInvariant(result);
  });

  it("rejects a number to the right of a string without implicit conversion", () => {
    const result = check('"a" + 1');
    expect(result.type).toBeNull();
    expect(result.diagnostics).toEqual([expect.objectContaining({
      code: "scalar-type-mismatch",
      expectedType: { kind: "string" },
      actualType: { kind: "number" },
      span: { start: 6, end: 7 }
    })]);
    assertInvariant(result);
  });

  it.each(["+", "-", "*", "/", "%", "^"])("flags only the bad operand when the other is valid", (op) => {
    const expr = `1 ${op} "a"`;
    const result = check(expr);
    expect(result.diagnostics).toHaveLength(1);
    expect(result.diagnostics[0]).toMatchObject({
      code: "scalar-type-mismatch",
      expectedType: { kind: "number" },
      actualType: { kind: "string" },
      span: { start: expr.indexOf('"a"'), end: expr.indexOf('"a"') + 3 }
    });
    assertInvariant(result);
  });

  it.each([
    ['"2" ^ 3', { kind: "string" }],
    ["5 % true", { kind: "boolean" }]
  ] as const)("does not implicitly convert non-number operands in %s", (expr, actualType) => {
    const result = check(expr);
    expect(result.type).toBeNull();
    expect(result.diagnostics).toEqual([
      expect.objectContaining({ code: "scalar-type-mismatch", actualType })
    ]);
    assertInvariant(result);
  });
});

describe("typecheckScalarExpression / collection index", () => {
  it("requires a numeric index and returns the resolved element type", () => {
    const source = "marks[index + 1]";
    const result = typecheckScalarExpression(astFor(source), {
      expectedType: { kind: "number" },
      references: [
        {
          kind: "resolvedCollectionIndex",
          collectionValueId: "collection:marks",
          collectionLength: 3,
          targetSourceOrder: 1,
          type: { kind: "number" }
        },
        { kind: "resolvedType", bindingId: "binding:index", type: { kind: "number" } }
      ]
    });
    expect(result.type).toEqual({ kind: "number" });
    expect(result.diagnostics).toEqual([]);
    expect(result.typed).toMatchObject({
      kind: "collectionIndex",
      collectionValueId: "collection:marks",
      collectionLength: 3,
      index: { kind: "binary", operator: "+", left: { kind: "reference", bindingId: "binding:index" } }
    });
  });

  it("reports a type mismatch for a non-number index", () => {
    const source = "marks[label]";
    const result = typecheckScalarExpression(astFor(source), {
      expectedType: { kind: "number" },
      references: [
        {
          kind: "resolvedCollectionIndex",
          collectionValueId: "collection:marks",
          collectionLength: 1,
          targetSourceOrder: 1,
          type: { kind: "number" }
        },
        { kind: "resolvedType", bindingId: "binding:label", type: { kind: "string" } }
      ]
    });
    expect(result.type).toBeNull();
    expect(result.diagnostics).toEqual([expect.objectContaining({ code: "scalar-type-mismatch", actualType: { kind: "string" } })]);
  });
});

describe("typecheckScalarExpression / numeric comparison (< <= > >=)", () => {
  it.each(["<", "<=", ">", ">="])("accepts number %s number and yields boolean", (op) => {
    const result = check(`1 ${op} 2`);
    expect(result.type).toEqual({ kind: "boolean" });
    expect(result.diagnostics).toEqual([]);
  });

  it.each(["<", "<=", ">", ">="])("flags only the non-number side for %s", (op) => {
    const expr = `1 ${op} "a"`;
    const result = check(expr);
    expect(result.type).toBeNull();
    expect(result.diagnostics).toHaveLength(1);
    expect(result.diagnostics[0].actualType).toEqual({ kind: "string" });
  });
});

describe("typecheckScalarExpression / builtin pi number literal", () => {
  it("types pi arithmetic and comparison through the normal number path", () => {
    expect(check("2 * pi").type).toEqual({ kind: "number" });
    expect(check("pi > 3").type).toEqual({ kind: "boolean" });
  });

  it("rejects bare pi where a boolean is required", () => {
    const result = check("pi", { kind: "boolean" });
    expect(result.type).toBeNull();
    expect(result.diagnostics).toEqual([
      expect.objectContaining({ code: "scalar-type-mismatch", actualType: { kind: "number" } })
    ]);
  });

  it("does not accept uppercase PI as a builtin alias", () => {
    const catalog = catalogFor("const result: number = PI");
    const resolution = resolutionAt(catalog, "PI", 0);
    expect(resolution.kind).toBe("undefined");
    const result = check("PI", { kind: "number" }, [resolution]);
    expect(result.typed).toMatchObject({ kind: "reference", name: "PI", span: { start: 0, end: 2 }, type: null });
    expect(result.type).toBeNull();
    expect(result.diagnostics).toEqual([]);
  });
});

describe("typecheckScalarExpression / logical operators ( and   or )", () => {
  it.each([" and ", " or "])("accepts boolean %s boolean and yields boolean", (op) => {
    const result = check(`true ${op} false`);
    expect(result.type).toEqual({ kind: "boolean" });
    expect(result.diagnostics).toEqual([]);
  });

  it.each([" and ", " or "])("flags only the non-boolean left operand for %s, no evaluation/short-circuit performed", (op) => {
    const result = check(`1 ${op} true`);
    expect(result.type).toBeNull();
    expect(result.diagnostics).toHaveLength(1);
    expect(result.diagnostics[0]).toMatchObject({ expectedType: { kind: "boolean" }, actualType: { kind: "number" } });
  });
});

describe("typecheckScalarExpression / unary operators", () => {
  it("accepts ! on boolean and yields boolean", () => {
    const result = check("!true");
    expect(result.type).toEqual({ kind: "boolean" });
    expect(result.diagnostics).toEqual([]);
  });

  it("rejects ! on a non-boolean operand", () => {
    const result = check("!1");
    expect(result.type).toBeNull();
    expect(result.diagnostics).toEqual([expect.objectContaining({ code: "scalar-type-mismatch", expectedType: { kind: "boolean" } })]);
  });

  it.each(["-", "+"])("accepts unary %s on number and yields number", (op) => {
    const result = check(`${op}1`);
    expect(result.type).toEqual({ kind: "number" });
    expect(result.diagnostics).toEqual([]);
  });

  it.each(["-", "+"])("rejects unary %s on a non-number operand", (op) => {
    const result = check(`${op}true`);
    expect(result.type).toBeNull();
    expect(result.diagnostics).toEqual([expect.objectContaining({ code: "scalar-type-mismatch", expectedType: { kind: "number" } })]);
  });

  it("flags the exact nested operand span through unary + group + arithmetic wrapping", () => {
    const expr = '!(1 + "a")';
    const result = check(expr);
    // Cascade suppression: only the inner arithmetic's own mismatch is
    // reported; the group && the outer `!` both propagate `null` silently.
    expect(result.diagnostics).toHaveLength(1);
    const start = expr.indexOf('"a"');
    expect(result.diagnostics[0]).toMatchObject({ code: "scalar-type-mismatch", span: { start, end: start + 3 } });
    expect(result.type).toBeNull();
  });
});

describe("typecheckScalarExpression / builtin calls", () => {
  it("canonicalizes reversed named arguments while preserving source reference traversal order", () => {
    withNamedTestBuiltin();
    const result = check("namedTest(second: b, first: a)", null, [
      { kind: "resolvedType", bindingId: "binding-b", type: { kind: "number" } },
      { kind: "resolvedType", bindingId: "binding-a", type: { kind: "number" } }
    ]);
    expect(result.type).toEqual({ kind: "number" });
    expect(result.diagnostics).toEqual([]);
    expect(result.typed).toMatchObject({
      kind: "call",
      args: [
        { kind: "scalar", expression: { kind: "reference", bindingId: "binding-a" } },
        { kind: "scalar", expression: { kind: "reference", bindingId: "binding-b" } }
      ]
    });
  });

  it("canonicalizes reversed production spreadAngle arguments without runtime names", () => {
    const result = check("spreadAngle(spread: b, length: a)", null, [
      { kind: "resolvedType", bindingId: "binding-b", type: { kind: "number" } },
      { kind: "resolvedType", bindingId: "binding-a", type: { kind: "number" } }
    ]);
    expect(result.type).toEqual({ kind: "number" });
    expect(result.diagnostics).toEqual([]);
    if (result.typed.kind !== "call") throw new Error("expected call");
    expect(result.typed.args).toHaveLength(2);
    expect(result.typed.args[0]).toMatchObject({ kind: "scalar", expression: { kind: "reference", bindingId: "binding-a" } });
    expect(result.typed.args[1]).toMatchObject({ kind: "scalar", expression: { kind: "reference", bindingId: "binding-b" } });
    expect(result.typed.args[0]).not.toHaveProperty("name");
    expect(result.typed.args[1]).not.toHaveProperty("name");
  });

  it.each([
    ["namedTest(third: 1, first: 2)", "unknown-function-argument"],
    ["namedTest(first: 1, first: 2)", "duplicate-function-argument"],
    ["namedTest(first: 1)", "missing-function-argument"]
  ] as const)("reports named argument diagnostic %s", (source, code) => {
    withNamedTestBuiltin();
    const result = check(source);
    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toContain(code);
    expect(result.type).toBeNull();
  });

  it("rejects positional and mixed calls for a named-only signature", () => {
    withNamedTestBuiltin();
    expect(check("namedTest(1, second: 2)").diagnostics).toEqual([
      expect.objectContaining({ code: "function-call-style-mismatch" })
    ]);
    expect(check("namedTest(1, 2)").diagnostics).toEqual([
      expect.objectContaining({ code: "function-call-style-mismatch" })
    ]);
  });

  it("rejects named calls for an existing positional-only builtin", () => {
    const result = check("atan2(y: 1, x: 0)");
    expect(result.diagnostics).toEqual([
      expect.objectContaining({ code: "function-call-style-mismatch" })
    ]);
  });

  it("checks named argument value types", () => {
    withNamedTestBuiltin();
    const result = check('namedTest(first: "wrong", second: 2)');
    expect(result.diagnostics).toEqual([
      expect.objectContaining({ code: "scalar-type-mismatch" })
    ]);
  });

  it("enforces the production spreadAngle named-only argument contract", () => {
    const positional = check("spreadAngle(100, 20)").diagnostics;
    expect(positional).toEqual([expect.objectContaining({ code: "function-call-style-mismatch" })]);
    expect(positional[0]?.message).toContain("spreadAngle は名前付き引数で呼び出してください。例: spreadAngle(length: 100, spread: 20)");
    expect(check("spreadAngle(100, spread: 20)").diagnostics).toEqual([
      expect.objectContaining({ code: "function-call-style-mismatch" })
    ]);
    expect(check("spreadAngle(width: 100, spread: 20)").diagnostics.map((diagnostic) => diagnostic.code)).toContain(
      "unknown-function-argument"
    );
    expect(check("spreadAngle(length: 100, length: 20)").diagnostics.map((diagnostic) => diagnostic.code)).toContain(
      "duplicate-function-argument"
    );
    expect(check("spreadAngle(length: 100)").diagnostics.map((diagnostic) => diagnostic.code)).toContain(
      "missing-function-argument"
    );
    expect(check('spreadAngle(length: "wrong", spread: 20)').diagnostics).toEqual([
      expect.objectContaining({ code: "scalar-type-mismatch" })
    ]);
  });

  it("keeps unknown named calls on the unknown-function diagnostic", () => {
    const result = check("unknownFunction(first: a, second: b)", null, [
      { kind: "resolvedType", bindingId: "binding-a", type: { kind: "number" } },
      { kind: "resolvedType", bindingId: "binding-b", type: { kind: "number" } }
    ]);
    expect(result.diagnostics).toEqual([
      expect.objectContaining({ code: "unknown-function" })
    ]);
    expect(result.typed).toMatchObject({
      args: [
        { expression: { kind: "reference", bindingId: "binding-a" } },
        { expression: { kind: "reference", bindingId: "binding-b" } }
      ]
    });
  });

  it.each([
    ["distance(a, b)", ["point", "point"], "number"],
    ["angle(a, b)", ["point", "point"], "number"],
    ["lineDistance(a, b)", ["point", "line"], "number"]
  ])("accepts geometry arguments for %s", (source, geometryTypes, resultKind) => {
    const result = check(source, null, geometryTypes.map((type) => geometryResolution(type as "point" | "line" | "path")));
    expect(result.type).toEqual({ kind: resultKind });
    expect(result.diagnostics).toEqual([]);
    expect(result.typed).toMatchObject({ kind: "call", type: { kind: resultKind }, args: [
      {
        kind: "geometryReference",
        expectedGeometryType: geometryTypes[0],
        target: { statementId: `stable-${geometryTypes[0]}`, statementIndex: 0, geometryType: geometryTypes[0] }
      },
      {
        kind: "geometryReference",
        expectedGeometryType: geometryTypes[1],
        target: { statementId: `stable-${geometryTypes[1]}`, statementIndex: 0, geometryType: geometryTypes[1] }
      }
    ] });
    const args = (result.typed as Extract<typeof result.typed, { kind: "call" }>).args;
    expect(args.every((argument) => argument.kind === "geometryReference" && !("name" in argument))).toBe(true);
  });

  it.each([
    ["distance(a, b)", ["line", "point"]],
    ["lineDistance(a, b)", ["point", "path"]]
  ])("fails closed for a geometry interface mismatch in %s", (source, geometryTypes) => {
    const result = check(source, null, geometryTypes.map((type) => geometryResolution(type as "point" | "line" | "path")));
    expect(result.type).toBeNull();
    expect(result.diagnostics).toEqual([]);
    expect(result.typed).toMatchObject({
      kind: "call",
      type: null,
      args: geometryTypes.map((geometryType, index) => ({
        kind: "geometryReference",
        expectedGeometryType: source.startsWith("distance") ? "point" : index === 0 ? "point" : "line",
        target: { geometryType }
      }))
    });
  });

  it("fails closed when a resolved geometry sidecar reaches a scalar parameter", () => {
    const result = check("abs(a)", null, [geometryResolution("point")]);
    expect(result.type).toBeNull();
    expect(result.diagnostics).toEqual([]);
    expect(result.typed).toMatchObject({
      args: [{ kind: "scalar", expression: { kind: "reference", bindingId: null, type: null } }]
    });
  });

  it("preserves a null target for an unresolved geometry argument", () => {
    const result = check("distance(missing, b)", null, [
      { kind: "resolvedGeometry", target: null },
      geometryResolution("point")
    ]);
    expect(result.type).toBeNull();
    expect(result.diagnostics).toEqual([]);
    expect(result.typed).toMatchObject({
      kind: "call",
      args: [
        { kind: "geometryReference", expectedGeometryType: "point", target: null },
        { kind: "geometryReference", expectedGeometryType: "point", target: { geometryType: "point" } }
      ]
    });
  });

  it("turns a resolved geometryProperty sidecar into a point geometryReference", () => {
    const source = "distance(AB.start, C)";
    const result = check(source, null, [geometryResolution("point")]);
    const start = source.indexOf("AB.start");
    const target = { statementId: "stable-AB", statementIndex: 1, geometryType: "point" as const, pointKey: "start" };
    const withSidecar = typecheckScalarExpression(astFor(source), {
      expectedType: null,
      references: [geometryResolution("point")],
      geometryBuiltinArguments: new Map([[start, target]])
    });

    expect(result.type).toBeNull();
    if (result.typed.kind !== "call") throw new Error("expected call");
    expect(result.typed.args[0]).toMatchObject({ kind: "geometryReference", target: null });
    expect(withSidecar.type).toEqual({ kind: "number" });
    if (withSidecar.typed.kind !== "call") throw new Error("expected call");
    expect(withSidecar.typed.args[0]).toMatchObject({ kind: "geometryReference", expectedGeometryType: "point", target });
  });

  it("uses compiler-supplied geometry-property metadata for a concrete scalar type and identity", () => {
    const source = "AB.length";
    const metadata: ScalarExpressionResolvedGeometryProperty = {
      elementId: "line-ab",
      property: "length",
      targetSourceOrder: 2,
      type: { kind: "number" }
    };
    const result = typecheckScalarExpression(astFor(source), {
      expectedType: { kind: "number" },
      references: [],
      geometryPropertyReferences: new Map([[0, metadata]])
    });

    expect(result.diagnostics).toEqual([]);
    expect(result.type).toEqual({ kind: "number" });
    expect(result.typed).toMatchObject({
      kind: "geometryProperty",
      elementId: "line-ab",
      property: "length",
      targetSourceOrder: 2,
      type: { kind: "number" }
    });
  });

  it("accepts a supplied non-number geometry-property type without manufacturing number", () => {
    const metadata: ScalarExpressionResolvedGeometryProperty = {
      elementId: "line-ab",
      property: "side",
      targetSourceOrder: 2,
      type: { kind: "choice", options: ["left", "right"] }
    };
    const result = typecheckScalarExpression(astFor("AB.side"), {
      expectedType: metadata.type,
      references: [],
      geometryPropertyReferences: new Map([[0, metadata]])
    });

    expect(result.diagnostics).toEqual([]);
    expect(result.type).toEqual(metadata.type);
    expect(result.typed).toMatchObject({ kind: "geometryProperty", type: metadata.type });
  });

  it("fails closed for an absent or failed geometry-property resolution", () => {
    const absent = check("AB.length", { kind: "number" });
    const failed = typecheckScalarExpression(astFor("AB.length"), {
      expectedType: { kind: "number" },
      references: [],
      geometryPropertyReferences: new Map([[0, null]])
    });

    for (const result of [absent, failed]) {
      expect(result.diagnostics).toEqual([]);
      expect(result.type).toBeNull();
      expect(result.typed).toMatchObject({ kind: "geometryProperty", elementId: null, targetSourceOrder: null, type: null });
    }
  });

  it.each([
    ["abs(-1)", "abs", "number"],
    ["min(1, 2)", "min", "number"],
    ["max(1, 2)", "max", "number"],
    ["sqrt(25)", "sqrt", "number"],
    ["round(1)", "round", "number"],
    ["round(1, 2)", "round", "number"],
    ["floor(1)", "floor", "number"],
    ["floor(1, 2)", "floor", "number"],
    ["ceil(1)", "ceil", "number"],
    ["ceil(1, 2)", "ceil", "number"],
    ["roundTo(1, 0.5)", "roundTo", "number"],
    ["isClose(1, 2, 0.5)", "isClose", "boolean"]
  ])("resolves %s to a typed builtin call", (source, name, resultKind) => {
    const result = check(source);
    expect(result.type).toEqual({ kind: resultKind });
    expect(result.diagnostics).toEqual([]);
    expect(result.typed).toMatchObject({
      kind: "call",
      name,
      target: { kind: "builtin", name },
      type: { kind: resultKind },
      args: expect.arrayContaining([expect.objectContaining({ kind: "scalar" })])
    });
    assertInvariant(result);
  });

  it("typechecks nested builtin calls and preserves argument order", () => {
    const result = check("roundTo(max(abs(1), abs(2)), 0.5)");
    expect(result.type).toEqual({ kind: "number" });
    expect(result.diagnostics).toEqual([]);
    expect(result.typed).toMatchObject({
      kind: "call",
      name: "roundTo",
      args: [
        {
          kind: "scalar",
          expression: {
            kind: "call",
            name: "max",
            args: [
              { kind: "scalar", expression: { kind: "call", name: "abs" } },
              { kind: "scalar", expression: { kind: "call", name: "abs" } }
            ]
          }
        },
        { kind: "scalar", expression: { value: 0.5 } }
      ]
    });
  });

  it("reports an unknown function at its name span while still consuming all argument references", () => {
    const source = "unknownFunction(a, b)";
    const resolution = (name: string): BindingResolution => ({ kind: "undefined", name, scopeId: "root", statementIndex: 0 });
    const result = check(source, null, [resolution("a"), resolution("b")]);
    expect(result.type).toBeNull();
    expect(result.diagnostics).toEqual([
      expect.objectContaining({ code: "unknown-function", span: { start: 0, end: "unknownFunction".length } })
    ]);
    expect(result.typed).toMatchObject({
      kind: "call",
      target: null,
      args: [
        { kind: "scalar", expression: { kind: "reference" } },
        { kind: "scalar", expression: { kind: "reference" } }
      ]
    });
    expect(collectScalarExpressionReferences(astFor(source)).map((reference) => reference.name)).toEqual(["a", "b"]);
  });

  it.each([
    "abs()",
    "abs(1, 2)",
    "min(1)",
    "max(1, 2, 3)",
    "round(1, 2, 3)",
    "isClose(1, 2)",
    "distance()",
    "angle()",
    "lineDistance()"
  ])("reports an arity mismatch for %s", (source) => {
    const result = check(source);
    expect(result.type).toBeNull();
    expect(result.diagnostics).toHaveLength(1);
    expect(result.diagnostics[0]).toMatchObject({ code: "function-arity-mismatch", span: { start: 0 } });
    assertInvariant(result);
  });

  it.each([
    ["abs(\"x\")", { start: 4, end: 7 }],
    ["min(true, 1)", { start: 4, end: 8 }],
    ["round(1, \"2\")", { start: 9, end: 12 }],
    ["isClose(1, 2, false)", { start: 14, end: 19 }]
  ])("reports scalar-type-mismatch for invalid builtin arguments in %s", (source, span) => {
    const result = check(source);
    expect(result.type).toBeNull();
    expect(result.diagnostics).toHaveLength(1);
    expect(result.diagnostics[0]).toMatchObject({ code: "scalar-type-mismatch", span });
    assertInvariant(result);
  });
});

// --- equality: kind pairing && choice identity/order (D07) ----------------

describe("typecheckScalarExpression / equality operand-kind pairing", () => {
  it.each([
    ["number", "1", "2"],
    ["string", '"a"', '"a"'],
    ["boolean", "true", "false"]
  ])("accepts %s == %s and != as boolean", (_label, left, right) => {
    expect(check(`${left} == ${right}`).type).toEqual({ kind: "boolean" });
    expect(check(`${left} != ${right}`).type).toEqual({ kind: "boolean" });
  });

  it("rejects a cross-kind equality, flagging the whole node span", () => {
    const expr = '1 == "a"';
    const result = check(expr);
    expect(result.type).toBeNull();
    expect(result.diagnostics).toEqual([
      expect.objectContaining({
        code: "scalar-type-mismatch",
        span: fullSpan(expr),
        expectedType: { kind: "number" },
        actualType: { kind: "string" }
      })
    ]);
  });

  it("accepts choice == choice with identical options and order", () => {
    const catalog = catalogFor(["const a: choice(right, left) = @right", "const b: choice(right, left) = @left", "const use: boolean = true"].join("\n"));
    const references = [resolutionAt(catalog, "a", 2), resolutionAt(catalog, "b", 2)];
    const result = check("a == b", null, references);
    expect(result.type).toEqual({ kind: "boolean" });
    expect(result.diagnostics).toEqual([]);
  });

  it("rejects choice == choice with the same members but different order (D07)", () => {
    const catalog = catalogFor(["const a: choice(right, left) = @right", "const b: choice(left, right) = @left", "const use: boolean = true"].join("\n"));
    const references = [resolutionAt(catalog, "a", 2), resolutionAt(catalog, "b", 2)];
    const expr = "a == b";
    const result = check(expr, null, references);
    expect(result.type).toBeNull();
    expect(result.diagnostics).toEqual([expect.objectContaining({ code: "scalar-type-mismatch", span: fullSpan(expr) })]);
  });

  it("rejects choice == choice with a different option set", () => {
    const catalog = catalogFor([
      "const a: choice(right, left) = @right",
      "const b: choice(right, left, center) = @left",
      "const use: boolean = true"
    ].join("\n"));
    const references = [resolutionAt(catalog, "a", 2), resolutionAt(catalog, "b", 2)];
    const result = check("a == b", null, references);
    expect(result.type).toBeNull();
    expect(result.diagnostics).toEqual([expect.objectContaining({ code: "scalar-type-mismatch" })]);
  });
});

// --- sigiled choice literal resolution -----------------------------------------

describe("typecheckScalarExpression / sigiled choice literal resolution", () => {
  it("resolves a sigiled choice literal against the top-level expected choice type (plan.md example)", () => {
    const result = check("@right", choiceType(["right", "left"]));
    expect(result.type).toEqual(choiceType(["right", "left"]));
    expect(result.diagnostics).toEqual([]);
  });

  it("flags a sigiled choice literal that is not a member of the expected type", () => {
    const result = check("@up", choiceType(["right", "left"]));
    expect(result.type).toBeNull();
    expect(result.diagnostics).toEqual([expect.objectContaining({ code: "invalid-choice-literal", expectedType: choiceType(["right", "left"]) })]);
  });

  it("flags a sigiled choice literal with no expected-type context reaching it at all", () => {
    const result = check("@right", null);
    expect(result.type).toBeNull();
    expect(result.diagnostics).toEqual([expect.objectContaining({ code: "invalid-choice-literal" })]);
    expect(result.diagnostics[0].expectedType).toBeUndefined();
  });

  it("threads the expected type through nested groups", () => {
    const result = check("((@right))", choiceType(["right", "left"]));
    expect(result.type).toEqual(choiceType(["right", "left"]));
    expect(result.diagnostics).toEqual([]);
  });

  it("never propagates an expected choice type into an arithmetic/logical/unary operand position", () => {
    // `right` here has no reachable expected type (unary `!`'s operand call
    // always passes null downward), so it fails on its own terms - not
    // because of a spurious "expected boolean" complaint from `!`.
    const result = check("!(@right)", choiceType(["right", "left"]));
    expect(result.diagnostics).toHaveLength(1);
    expect(result.diagnostics[0].code).toBe("invalid-choice-literal");
  });

  it("hints a choice literal on the right from a resolved choice-typed reference on the left", () => {
    const catalog = catalogFor(["const d: choice(right, left) = @right", "const use: boolean = true"].join("\n"));
    const dResolution = resolutionAt(catalog, "d", 1);
    expect(dResolution.kind).toBe("resolved");
    const result = check("d == @left", null, [dResolution]);
    expect(result.type).toEqual({ kind: "boolean" });
    expect(result.diagnostics).toEqual([]);
  });

  it("hints a choice literal on the left from a resolved choice-typed reference on the right", () => {
    const catalog = catalogFor(["const d: choice(right, left) = @right", "const use: boolean = true"].join("\n"));
    const dResolution = resolutionAt(catalog, "d", 1);
    const result = check("@left == d", null, [dResolution]);
    expect(result.type).toEqual({ kind: "boolean" });
    expect(result.diagnostics).toEqual([]);
  });

  it("flags both sides when both are sigiled choice literals with nothing to hint each other", () => {
    const result = check("@right == @left", null);
    expect(result.type).toBeNull();
    expect(result.diagnostics.filter((d) => d.code === "invalid-choice-literal")).toHaveLength(2);
    expect(result.diagnostics.some((d) => d.code === "scalar-type-mismatch")).toBe(false);
  });
});

// --- declaration expected type ----------------------------------------------

describe("typecheckScalarExpression / declaration expected type", () => {
  it("reports a mismatch once at the whole expression span, preserving the literal's own honest type", () => {
    const expr = "5";
    const result = check(expr, { kind: "string" });
    expect(result.typed).toMatchObject({ kind: "numberLiteral", type: { kind: "number" } });
    expect(result.type).toBeNull();
    expect(result.diagnostics).toEqual([
      expect.objectContaining({
        code: "scalar-type-mismatch",
        span: fullSpan(expr),
        expectedType: { kind: "string" },
        actualType: { kind: "number" }
      })
    ]);
  });

  it("never reports a top-level mismatch when there is no expected type", () => {
    expect(check("5", null).diagnostics).toEqual([]);
  });

  it("typechecks both scalar value-if branches against the declaration type", () => {
    const result = check("if (true) { 10 } else { 20 }", { kind: "number" });
    expect(result.type).toEqual({ kind: "number" });
    expect(result.diagnostics).toEqual([]);
    expect(result.typed).toMatchObject({
      kind: "valueIf",
      condition: { kind: "booleanLiteral", type: { kind: "boolean" } },
      thenBranch: { kind: "numberLiteral", type: { kind: "number" } },
      elseBranch: { kind: "numberLiteral", type: { kind: "number" } }
    });
  });

  it("resolves sigiled choice literals in both branches from the exact declaration choice type", () => {
    const expected = choiceType(["left", "right"]);
    const result = check("if (true) { @left } else { @right }", expected);
    expect(result.type).toEqual(expected);
    expect(result.diagnostics).toEqual([]);
    expect(result.typed).toMatchObject({
      kind: "valueIf",
      thenBranch: { kind: "choiceLiteral", value: "left", type: expected },
      elseBranch: { kind: "choiceLiteral", value: "right", type: expected }
    });
  });

  it("checks the condition and reports a branch mismatch without skipping either branch", () => {
    const result = check("if (1) { 10 } else { \"twenty\" }", { kind: "number" });
    expect(result.type).toBeNull();
    expect(result.diagnostics).toEqual([
      expect.objectContaining({ code: "scalar-type-mismatch", span: { start: 4, end: 5 }, expectedType: { kind: "boolean" } }),
      expect.objectContaining({ code: "scalar-type-mismatch", span: { start: 21, end: 29 }, expectedType: { kind: "number" } })
    ]);
  });

  it("consumes condition and branch reference resolutions in source order", () => {
    const result = check(
      "if (flag) { thenValue } else { elseValue }",
      { kind: "number" },
      [
        { kind: "resolvedType", bindingId: "binding:flag", type: { kind: "boolean" } },
        { kind: "resolvedType", bindingId: "binding:then", type: { kind: "number" } },
        { kind: "resolvedType", bindingId: "binding:else", type: { kind: "number" } }
      ]
    );
    expect(result.type).toEqual({ kind: "number" });
    expect(result.diagnostics).toEqual([]);
    expect(result.typed).toMatchObject({
      condition: { kind: "reference", bindingId: "binding:flag" },
      thenBranch: { kind: "reference", bindingId: "binding:then" },
      elseBranch: { kind: "reference", bindingId: "binding:else" }
    });
  });

  it("typechecks an exhaustive choice match and resolves sigiled choice results", () => {
    const scrutineeType = choiceType(["small", "large"]);
    const expected = choiceType(["left", "right"]);
    const result = check(
      "match size { @small => @left @large => @right }",
      expected,
      [{ kind: "resolvedType", bindingId: "binding:size", type: scrutineeType }]
    );
    expect(result.type).toEqual(expected);
    expect(result.diagnostics).toEqual([]);
    expect(result.typed).toMatchObject({
      kind: "valueMatch",
      scrutinee: { kind: "reference", bindingId: "binding:size", type: scrutineeType },
      arms: [
        { label: "small", expression: { kind: "choiceLiteral", value: "left", type: expected } },
        { label: "large", expression: { kind: "choiceLiteral", value: "right", type: expected } }
      ]
    });
  });

  it("reports impossible, duplicate, and missing match cases in authored/declaration order", () => {
    const result = check(
      "match size { @small => 1 @small => 2 @extra => 3 }",
      { kind: "number" },
      [{ kind: "resolvedType", bindingId: "binding:size", type: choiceType(["small", "large"]) }]
    );
    expect(result.type).toBeNull();
    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      "duplicate-match-case",
      "impossible-match-case",
      "missing-match-case"
    ]);
  });

  it("suppresses exhaustive-case cascades when the match scrutinee is not a choice", () => {
    const result = check("match true { @yes => 1 @no => 2 }");
    expect(result.type).toBeNull();
    expect(result.diagnostics).toEqual([
      expect.objectContaining({ code: "non-choice-match-scrutinee", span: { start: 6, end: 10 } })
    ]);
  });

  it("consumes scrutinee and arm references in source order", () => {
    const expectedChoice = choiceType(["small", "large"]);
    const result = check(
      "match size { @small => small @large => large }",
      { kind: "number" },
      [
        { kind: "resolvedType", bindingId: "binding:size", type: expectedChoice },
        { kind: "resolvedType", bindingId: "binding:small", type: { kind: "number" } },
        { kind: "resolvedType", bindingId: "binding:large", type: { kind: "number" } }
      ]
    );
    expect(result.type).toEqual({ kind: "number" });
    expect(result.diagnostics).toEqual([]);
  });
});

describe("typecheckScalarExpression / optional values and coalescing", () => {
  const optionalNumber: ScalarExpressionType = { kind: "optional", valueType: { kind: "number" } };

  it("accepts none only when an expected optional scalar establishes its type", () => {
    const valid = check("none", optionalNumber);
    expect(valid.type).toEqual(optionalNumber);
    expect(valid.diagnostics).toEqual([]);
    expect(valid.typed).toMatchObject({ kind: "noneLiteral", type: optionalNumber });

    const invalid = check("none", { kind: "number" });
    expect(invalid.type).toBeNull();
    expect(invalid.diagnostics).toEqual([expect.objectContaining({ code: "none-requires-optional-type", span: fullSpan("none") })]);
  });

  it.each([
    { kind: "number" },
    { kind: "string" },
    { kind: "boolean" },
    choiceType(["left", "right"])
  ] as const)("uses the other operand’s optional $kind type for equality with none", valueType => {
    const type = { kind: "optional", valueType } as const;
    const reference = { kind: "resolvedType", bindingId: "binding:value", type } as const;
    for (const source of ["value != none", "none == value", "(none) != value", "value == ((none))"]) {
      const checked = check(source, null, [reference]);
      expect(checked.diagnostics, source).toEqual([]);
      expect(checked.type, source).toEqual({ kind: "boolean" });
      const ast = checked.typed;
      if (ast.kind !== "binary") throw new Error("Expected equality");
      let literal = source.startsWith("value") ? ast.right : ast.left;
      while (literal.kind === "group") literal = literal.expression;
      expect(literal, source).toMatchObject({ kind: "noneLiteral", type });
    }
  });

  it("does not infer an absence type outside a typed optional scalar equality pair", () => {
    const reference = (type: ScalarExpressionType) => ({ kind: "resolvedType", bindingId: "binding:value", type } as const);
    for (const [source, refs] of [
      ["1 != none", []],
      ["none == none", []],
      ["value < none", [reference(optionalNumber)]],
      ["value == none", [reference({ kind: "optional", valueType: { kind: "array", elementType: { kind: "number" } } })]],
      ["none != value", [reference({ kind: "optional", valueType: { kind: "record", name: "Inks", identity: "record:Inks" } })]]
    ] as const) {
      const checked = check(source, null, refs);
      expect(checked.type, source).toBeNull();
      expect(checked.diagnostics, source).toContainEqual(expect.objectContaining({ code: "none-requires-optional-type" }));
    }
    const mixed = check("a == b", null, [
      { kind: "resolvedType", bindingId: "binding:a", type: optionalNumber },
      { kind: "resolvedType", bindingId: "binding:b", type: { kind: "optional", valueType: { kind: "string" } } }
    ]);
    expect(mixed.type).toBeNull();
    expect(mixed.diagnostics).toContainEqual(expect.objectContaining({ code: "scalar-type-mismatch" }));
  });

  it("widens a present value to an optional declaration type", () => {
    const result = check("10", optionalNumber);
    expect(result.type).toEqual({ kind: "number" });
    expect(result.diagnostics).toEqual([]);
  });

  it("allows an omitted value-if else only for an optional expected result", () => {
    const result = check("if (true) { 10 }", optionalNumber);
    expect(result.type).toEqual(optionalNumber);
    expect(result.diagnostics).toEqual([]);
    expect(result.typed).toMatchObject({ kind: "valueIf", elseBranch: { kind: "noneLiteral", type: optionalNumber } });
    const invalid = check("if (true) { 10 }", { kind: "number" });
    expect(invalid.type).toBeNull();
    expect(invalid.diagnostics).toEqual([expect.objectContaining({ code: "scalar-type-mismatch" })]);
  });

  it("typechecks optional match arms with an arbitrary branch-local non-optional binder", () => {
    const optionalString: ScalarExpressionType = { kind: "optional", valueType: { kind: "string" } };
    const result = check(
      "match note { none => \"no\" some value => value }",
      { kind: "string" },
      [{ kind: "resolvedType", bindingId: "binding:note", type: optionalString }]
    );
    expect(result.type).toEqual({ kind: "string" });
    expect(result.diagnostics).toEqual([]);
    expect(result.typed).toMatchObject({ kind: "valueMatch" });
    expect((result.typed as Extract<typeof result.typed, { kind: "valueMatch" }>).arms[1]).toMatchObject({
      label: "some", binder: "value", binderType: { kind: "string" }, expression: { type: { kind: "string" } }
    });
    const someExpression = (result.typed as Extract<typeof result.typed, { kind: "valueMatch" }>).arms[1]!.expression;
    expect(someExpression).toMatchObject({ kind: "reference", bindingId: expect.stringContaining("optional-match-binder:") });
  });

  it("keeps optional collection match binders out of scalar values while preserving their identity", () => {
    const optionalNumbers: ScalarExpressionType = {
      kind: "optional",
      valueType: { kind: "array", elementType: { kind: "number" } }
    };
    const checkBinder = (binder: string) => check(
      `match items { none => 0 some ${binder} => 7 }`,
      { kind: "number" },
      [{
        kind: "resolvedOptionalCollectionMatch",
        type: optionalNumbers,
        valueType: { kind: "array", elementType: { kind: "number" } },
        collectionValueId: "collection:items",
        collectionLength: 1,
        targetSourceOrder: 0
      }]
    );

    const unused = checkBinder("unused");
    const renamed = checkBinder("collection");
    expect(unused.type).toEqual({ kind: "number" });
    expect(unused.diagnostics).toEqual([]);
    expect(unused.typed).toMatchObject({ kind: "valueMatch", arms: [
      { label: "none" },
      { label: "some", binder: "unused", expression: { kind: "numberLiteral", value: 7 } }
    ] });
    if (unused.typed.kind !== "valueMatch" || renamed.typed.kind !== "valueMatch") throw new Error("expected valueMatch expressions");
    expect(unused.typed.arms[1]).not.toHaveProperty("binderType");
    expect(unused.typed.arms[1]?.binderId).toMatch(/^optional-match-binder:/);
    expect(renamed.typed.arms[1]?.binderId).toBe(unused.typed.arms[1]?.binderId);
  });

  describe("#2237 nested optional match binder scope", () => {
    const numeric = { kind: "number" } as const;
    const optionalNumber = { kind: "optional", valueType: numeric } as const;
    const external = (name: string) => ({ kind: "resolvedType", bindingId: `binding:${name}`, type: optionalNumber } as const);

    const authoredBinder = (source: string, match: string, binder: string) => {
      const matchStart = source.indexOf(`match ${match}`);
      const labelStart = source.indexOf(`some ${binder} =>`, matchStart);
      expect(matchStart).toBeGreaterThanOrEqual(0);
      expect(labelStart).toBeGreaterThan(matchStart);
      return `optional-match-binder:${matchStart}:${labelStart}:${labelStart + 5}`;
    };

    it.each(["x", "inner"] as const)("resolves the nested %s and later outer x by authored span", (binder) => {
      const source = `match left { none => 0 some x => (match right { none => 0 some ${binder} => ${binder} }) + x }`;
      const result = check(source, numeric, [external("left"), external("right")]);
      const outerId = authoredBinder(source, "left", "x");
      const innerId = authoredBinder(source, "right", binder);
      const innerUse = source.indexOf(`=> ${binder} })`) + 3;
      const outerUse = source.lastIndexOf("x");
      expect(innerId).not.toBe(outerId);
      expect(result.diagnostics).toEqual([]);
      expect(result.type).toEqual(numeric);
      expect(result.typed).toMatchObject({ kind: "valueMatch", arms: [
        { label: "none" },
        { label: "some", binderId: outerId, expression: { kind: "binary", left: {
          kind: "group", expression: { kind: "valueMatch", arms: [
            { label: "none" },
            { label: "some", binderId: innerId, expression: {
              kind: "reference", bindingId: innerId, span: { start: innerUse, end: innerUse + binder.length }
            } }
          ] }
        }, right: { kind: "reference", bindingId: outerId, span: { start: outerUse, end: outerUse + 1 } } } }
      ] });
    });

    it("keeps the outer binder in an inner none arm and scrutinee, then restores the root reference", () => {
      const source = "(match left { none => x some x => (match (if (x > 0) { right } else { fallback }) { none => x some x => x }) + x }) + x";
      const root = { kind: "resolvedType", bindingId: "binding:root-x", type: numeric } as const;
      const result = check(source, numeric, [external("left"), root, external("right"), external("fallback"), root]);
      const outerId = authoredBinder(source, "left", "x");
      const innerId = authoredBinder(source, "(if", "x");
      const ref = (bindingId: string) => ({ kind: "reference", bindingId });
      expect(result.diagnostics).toEqual([]);
      expect(result.typed).toMatchObject({ kind: "binary", right: ref("binding:root-x"), left: {
        kind: "group", expression: { kind: "valueMatch", arms: [
          { label: "none", expression: ref("binding:root-x") },
          { label: "some", binderId: outerId, expression: { kind: "binary", right: ref(outerId), left: {
            kind: "group", expression: {
              kind: "valueMatch",
              scrutinee: { kind: "group", expression: { condition: { left: ref(outerId) } } },
              arms: [
                { label: "none", expression: ref(outerId) },
                { label: "some", binderId: innerId, expression: ref(innerId) }
              ]
            }
          } } }
        ] }
      } });
    });

    it("restores three nested same-name binders in LIFO order", () => {
      const source = "match one { none => 0 some x => (match two { none => 0 some x => (match three { none => 0 some x => x }) + x }) + x }";
      const result = check(source, numeric, ["one", "two", "three"].map(external));
      const [one, two, three] = ["one", "two", "three"].map((name) => authoredBinder(source, name, "x"));
      expect(new Set([one, two, three]).size).toBe(3);
      const ref = (bindingId: string) => ({ kind: "reference", bindingId });
      const some = (binderId: string, expression: object): object => ({
        kind: "valueMatch", arms: [{ label: "none" }, { label: "some", binderId, expression }]
      });
      const after = (inner: object, bindingId: string): object => ({
        kind: "binary", left: { kind: "group", expression: inner }, right: ref(bindingId)
      });
      expect(result.diagnostics).toEqual([]);
      expect(result.typed).toMatchObject(some(one, after(some(two, after(some(three, ref(three)), two)), one)));
    });

    it("restores scalar and collection entries without coalescing their types", () => {
      const collection = {
        kind: "resolvedOptionalCollectionMatch",
        type: { kind: "optional", valueType: { kind: "array", elementType: numeric } },
        valueType: { kind: "array", elementType: numeric },
        collectionValueId: "collection:items",
        collectionLength: 1,
        targetSourceOrder: 0
      } as const;
      const scalarSource = "match scalar { none => 0 some x => (match items { none => 0 some x => 7 }) + x }";
      const scalar = check(scalarSource, numeric, [external("scalar"), collection]);
      expect(scalar.diagnostics).toEqual([]);
      expect(scalar.typed).toMatchObject({ arms: [{ label: "none" }, { expression: {
        right: { bindingId: authoredBinder(scalarSource, "scalar", "x"), type: numeric }
      } }] });

      const collectionSource = "match items { none => 0 some x => (match scalar { none => 0 some x => x }) + x }";
      const collectionResult = check(collectionSource, numeric, [collection, external("scalar")]);
      const use = collectionSource.lastIndexOf("x");
      expect(collectionResult.type).toBeNull();
      expect(collectionResult.diagnostics).toContainEqual(expect.objectContaining({
        code: "scalar-type-mismatch", span: { start: use, end: use + 1 }
      }));
    });
  });

  it("rejects incomplete optional match coverage and non-optional scrutinees", () => {
    const optionalNumber: ScalarExpressionType = { kind: "optional", valueType: { kind: "number" } };
    const missing = check("match value { some x => x }", { kind: "number" }, [{ kind: "resolvedType", bindingId: "binding:value", type: optionalNumber }]);
    expect(missing.diagnostics.some((diagnostic) => diagnostic.code === "optional-match-missing-none")).toBe(true);
    const plain = check("match value { none => 0 some => 1 }", { kind: "number" }, [{ kind: "resolvedType", bindingId: "binding:value", type: { kind: "number" } }]);
    expect(plain.diagnostics.some((diagnostic) => diagnostic.code === "non-choice-match-scrutinee")).toBe(true);
  });

  it("unwraps an optional left side and types ?? as its non-optional value", () => {
    const result = check("value ?? 10", null, [
      { kind: "resolvedType", bindingId: "binding:value", type: optionalNumber }
    ]);
    expect(result.type).toEqual({ kind: "number" });
    expect(result.diagnostics).toEqual([]);
    expect(result.typed).toMatchObject({
      kind: "binary",
      operator: "??",
      type: { kind: "number" },
      left: { kind: "reference", type: optionalNumber },
      right: { kind: "numberLiteral", type: { kind: "number" } }
    });
  });

  it("keeps the type optional for a same-type optional fallback before unwrapping", () => {
    const references = [
      { kind: "resolvedType", bindingId: "binding:first", type: optionalNumber },
      { kind: "resolvedType", bindingId: "binding:second", type: optionalNumber }
    ] as const;
    expect(check("first ?? second", null, [...references])).toMatchObject({ type: optionalNumber, diagnostics: [] });
    expect(check("first ?? second ?? 10", null, [...references])).toMatchObject({ type: { kind: "number" }, diagnostics: [] });
    expect(check("first ?? second", null, [
      references[0], { ...references[1], type: { kind: "optional", valueType: { kind: "string" } } }
    ]).diagnostics).toContainEqual(expect.objectContaining({ code: "coalesce-rhs-type-mismatch" }));
  });

  it("rejects plain left operands and mismatched RHS values for ??", () => {
    const plain = check("10 ?? 20");
    expect(plain.type).toBeNull();
    expect(plain.diagnostics).toContainEqual(expect.objectContaining({ code: "coalesce-left-not-optional" }));

    const mismatch = check("value ?? \"text\"", null, [
      { kind: "resolvedType", bindingId: "binding:value", type: optionalNumber }
    ]);
    expect(mismatch.type).toBeNull();
    expect(mismatch.diagnostics).toContainEqual(expect.objectContaining({ code: "coalesce-rhs-type-mismatch" }));
  });
});

// --- reference binding ID attachment ----------------------------------------

describe("typecheckScalarExpression / reference binding ID attachment", () => {
  it("attaches a typed binding's declared type and stable ID", () => {
    const catalog = catalogFor(["const width: number = 12", "const use: number = width"].join("\n"));
    const resolution = resolutionAt(catalog, "width", 1);
    expect(resolution.kind).toBe("resolved");
    const result = check("width", { kind: "number" }, [resolution]);
    expect(result.type).toEqual({ kind: "number" });
    expect(result.typed).toMatchObject({ kind: "reference", bindingId: "binding:stable-0", type: { kind: "number" } });
  });

  it("infers an implicit number type for a resolved iteration binding (null declaredType)", () => {
    const catalog = catalogFor(["for i in range(min: 0, max: 1, step: 1) {", "  const use: number = i", "}"].join("\n"));
    const resolution = resolveBindingReferenceForTests(catalog, "i", { scopeId: "for:stable-0", statementIndex: 1 });
    expect(resolution.kind).toBe("resolved");
    if (resolution.kind === "resolved") expect(resolution.binding.kind).toBe("iteration");
    const result = check("i", { kind: "number" }, [resolution]);
    expect(result.type).toEqual({ kind: "number" });
    expect(result.diagnostics).toEqual([]);
  });

  it("resolves interleaved references across a tree in correct left-to-right order", () => {
    const catalog = catalogFor([
      "for a in range(min: 0, max: 0, step: 1) {",
      "  for b in range(min: 0, max: 0, step: 1) {",
      "    for c in range(min: 0, max: 0, step: 1) {",
      "      const use: number = a",
      "    }",
      "  }",
      "}"
    ].join("\n"));
    const site = { scopeId: "for:stable-2", statementIndex: 3 };
    const [aRes, bRes, cRes] = [
      resolveBindingReferenceForTests(catalog, "a", site),
      resolveBindingReferenceForTests(catalog, "b", site),
      resolveBindingReferenceForTests(catalog, "c", site)
    ];
    const result = check("a + b * c", { kind: "number" }, [aRes, bRes, cRes]);
    expect(result.type).toEqual({ kind: "number" });
    expect(result.diagnostics).toEqual([]);
    if (result.typed.kind !== "binary" || result.typed.right.kind !== "binary") throw new Error("expected + over (b * c)");
    expect(result.typed.left).toMatchObject({ name: "a", bindingId: "binding:iteration:stable-0" });
    expect(result.typed.right.left).toMatchObject({ name: "b", bindingId: "binding:iteration:stable-1" });
    expect(result.typed.right.right).toMatchObject({ name: "c", bindingId: "binding:iteration:stable-2" });
  });
});

// --- poisoned/invalid reference propagation ---------------------------------

describe("typecheckScalarExpression / poisoned or unresolved references", () => {
  it("propagates an undefined reference as invalid without a new diagnostic, and cascades silently", () => {
    const catalog = catalogFor("const a: number = 1");
    const resolution = resolutionAt(catalog, "missing", 0);
    expect(resolution.kind).toBe("undefined");
    const result = check("missing + 1", null, [resolution]);
    expect(result.diagnostics).toEqual([]);
    expect(result.type).toBeNull();
    if (result.typed.kind !== "binary") throw new Error("expected binary");
    expect(result.typed.left).toMatchObject({ kind: "reference", bindingId: null, type: null });
  });

  it("does not infer a type for none opposite an unresolved reference", () => {
    const resolution = resolutionAt(catalogFor("const a: number = 1"), "Missing", 0);
    expect(resolution.kind).toBe("undefined");
    for (const source of ["Missing == none", "(none) != Missing"]) {
      const checked = check(source, null, [resolution]);
      const offset = source.indexOf("none");
      expect(checked.type).toBeNull();
      expect(checked.diagnostics).toEqual([expect.objectContaining({
        code: "none-requires-optional-type", span: { start: offset, end: offset + "none".length }
      })]);
      if (checked.typed.kind !== "binary") throw new Error("Expected an equality expression");
      expect(source.startsWith("Missing") ? checked.typed.left : checked.typed.right)
        .toMatchObject({ kind: "reference", bindingId: null, type: null });
    }
  });

  it("accepts a later reference without a new diagnostic", () => {
    const catalog = catalogFor(["const a: number = b", "const b: number = 1"].join("\n"));
    const resolution = resolutionAt(catalog, "b", 0);
    expect(resolution.kind).toBe("resolved");
    const result = check("b + 1", null, [resolution]);
    expect(result.diagnostics).toEqual([]);
    expect(result.type).toMatchObject({ kind: "number" });
  });

  it("propagates a self-initialization reference as invalid without a new diagnostic", () => {
    const catalog = catalogFor("const x: number = x");
    const resolution = resolutionAt(catalog, "x", 0, "binding:stable-0");
    expect(resolution.kind).toBe("self");
    const result = check("missing + 1", null, [resolution]);
    expect(result.diagnostics).toEqual([]);
    expect(result.type).toBeNull();
  });

  it("propagates a duplicate reference as invalid without a new diagnostic", () => {
    const catalog = catalogFor(["const x: number = 1", "const x: number = 2", "const use: number = x"].join("\n"));
    const resolution = resolutionAt(catalog, "x", 2);
    expect(resolution.kind).toBe("duplicate");
    const result = check("missing + 1", null, [resolution]);
    expect(result.diagnostics).toEqual([]);
    expect(result.type).toBeNull();
  });

  it("propagates a resolved typed binding with a null declaredType (malformed annotation) as invalid, without a new diagnostic", () => {
    const binding: Binding = {
      id: "binding:malformed",
      kind: "typed",
      name: "bad",
      nameSpan: null,
      statementIndex: 0,
      effectiveScopeId: "root",
      visibility: { kind: "typed", scopeId: "root" },
      mutability: "const",
      declaredType: null,
      rank: 0
    };
    const resolution: BindingResolution = { kind: "resolved", binding };
    const result = check("bad", null, [resolution]);
    expect(result.diagnostics).toEqual([]);
    expect(result.type).toBeNull();
    expect(result.typed).toMatchObject({ kind: "reference", bindingId: "binding:malformed", type: null });
  });

  it("cascades nested poisoning through group/arithmetic/equality without diagnostic pileup", () => {
    const catalog = catalogFor("const a: number = 1");
    const resolution = resolutionAt(catalog, "missing", 0);
    const result = check("(missing + 1) == 2", null, [resolution]);
    expect(result.diagnostics).toEqual([]);
    expect(result.type).toBeNull();
  });
});

// --- reference cursor contract ----------------------------------------------

describe("typecheckScalarExpression / reference cursor contract", () => {
  it("throws when fewer BindingResolutions are supplied than reference nodes", () => {
    expect(() => typecheckScalarExpression(astFor("a + b"), { expectedType: null, references: [] })).toThrow(/expressionTypecheck/);
  });

  it("throws when more BindingResolutions are supplied than reference nodes", () => {
    const resolution: BindingResolution = { kind: "undefined", name: "a", scopeId: "root", statementIndex: 0 };
    expect(() => typecheckScalarExpression(astFor("a"), { expectedType: null, references: [resolution, resolution] })).toThrow(/expressionTypecheck/);
  });
});

// --- invariant --------------------------------------------------------------

describe("typecheckScalarExpression / type-vs-diagnostics invariant", () => {
  it("type !== null implies zero diagnostics", () => {
    assertInvariant(check("1 + 2"));
  });

  it("diagnostics.length > 0 implies type === null", () => {
    assertInvariant(check('1 + "a"'));
  });

  it("allows type === null with zero diagnostics for silent binding-invalidity propagation", () => {
    const catalog = catalogFor("const a: number = 1");
    const resolution = resolutionAt(catalog, "missing", 0);
    const result = check("missing", null, [resolution]);
    expect(result.type).toBeNull();
    expect(result.diagnostics).toEqual([]);
  });
});
