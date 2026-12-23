import { describe, expect, it } from "vitest";
import { compileDslDocument, type CompiledDslDocument } from "@nuinuicad/nui-language";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import {
  queryDslDefinition,
  queryDslReferences,
  type DslDefinitionQueryResult
} from "@nuinuicad/nui-language";

const compileWithIds = (source: string, sourceRevision = 7, authored?: true): CompiledDslDocument => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision }, authored);
  return compileDslDocument(source, {
    preparsed: parsed,
    stagedRootScalarReferenceRoles: authored,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `definition-test:${index}`]))
  });
};

const exactQuery = (
  source: string,
  token: string,
  sourceRevision = 7,
  offset = token.length,
  authored?: true
): DslDefinitionQueryResult | null => {
  const compiled = compileWithIds(source, sourceRevision, authored);
  const position = source.indexOf(token) + offset;
  return queryDslDefinition({
    source: { normalizedSource: source, sourceRevision },
    position,
    semantic: { sourceRevision, compiled }
  });
};

const sourceSlice = (source: string, range: { from: number; to: number }) => source.slice(range.from, range.to);

describe("queryDslDefinition", () => {
  it("#2165 resolves an annotated exported const to its definition-local Layer", () => {
    const source = [
      "nui 1", "layer Ink", "module Piece() {", "  layer Ink",
      "  const Anchor: point in Ink = coordinate(x: 3, y: 4)", "  export { Anchor: Anchor }", "}",
      "instance A = Piece()", "point B = offset(from: A.Anchor, dx: 1, dy: 0)"
    ].join("\n");
    const compiled = compileWithIds(source, 7);
    expect(compiled.diagnostics).toEqual([]);
    const reference = source.indexOf("in Ink") + 3;
    const declaration = source.indexOf("  layer Ink") + "  layer ".length;
    const input = { source: { normalizedSource: source, sourceRevision: 7 }, semantic: { sourceRevision: 7, compiled }, position: reference + 1 };
    expect(queryDslDefinition(input)).toEqual({
      declarationRange: { from: declaration, to: declaration + 3 },
      referenceRange: { from: reference, to: reference + 3 }
    });
    expect(queryDslReferences(input)).toMatchObject({
      declarationRange: { from: declaration, to: declaration + 3 },
      referenceRanges: [{ from: reference, to: reference + 3 }]
    });
  });

  it("returns the exact ordinary geometry reference and declaration identifiers", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = offset(from: A, dx: 1, dy: 0)",
      "line AB = segment(start: A, end: B)"
    ].join("\n");
    const sourceRevision = 7;
    const compiled = compileWithIds(source, sourceRevision);
    const declarationStart = source.indexOf("point A") + "point ".length;

    for (const argument of ["from: A", "start: A"]) {
      const end = source.indexOf(argument) + argument.length;
      // Include the trailing boundary of the one-character bare reference.
      expect(queryDslDefinition({
        source: { normalizedSource: source, sourceRevision },
        position: end,
        semantic: { sourceRevision, compiled }
      }), argument).toEqual({
        referenceRange: { from: end - 1, to: end },
        declarationRange: { from: declarationStart, to: declarationStart + 1 }
      });
    }
  });

  it("resolves a value-for body reference to its immutable binder declaration", () => {
    const source = [
      "nui 1",
      "const values: number[] = [1, 2]",
      "const doubled: number[] = for item in values { item * 2 }"
    ].join("\n");
    const result = exactQuery(source, "{ item");
    expect(result).not.toBeNull();
    expect(sourceSlice(source, result!.referenceRange)).toBe("item");
    expect(sourceSlice(source, result!.declarationRange)).toBe("item");
    expect(result!.declarationRange.from).toBe(source.indexOf("item in"));
  });

  it("resolves a geometry value-for property body reference to its immutable binder declaration", () => {
    const source = [
      "nui 1",
      "const points: point[] = [(1, 2), (3, 4)]",
      "const mapped: point[] = for item in points { coordinate(x: item#x, y: item#y) }"
    ].join("\n");
    const result = exactQuery(source, "item#x", 7, "item".length, true);
    expect(result).not.toBeNull();
    expect(sourceSlice(source, result!.referenceRange)).toBe("item");
    expect(sourceSlice(source, result!.declarationRange)).toBe("item");
    expect(result!.declarationRange.from).toBe(source.indexOf("item in"));
  });

  it("resolves a geometry value-for builtin operand to its immutable binder declaration", () => {
    const source = [
      "nui 1",
      "point Origin = coordinate(x: 0, y: 0)",
      "const points: point[] = [(1, 2), (3, 4)]",
      "const mapped: point[] = for item in points { if (distance(item, Origin) > 0) { item } else { coordinate(x: 0, y: 0) } }"
    ].join("\n");
    const result = exactQuery(source, "distance(item");
    const origin = exactQuery(source, "distance(item, Origin");
    expect(result).not.toBeNull();
    expect(sourceSlice(source, result!.referenceRange)).toBe("item");
    expect(sourceSlice(source, result!.declarationRange)).toBe("item");
    expect(result!.declarationRange.from).toBe(source.indexOf("item in"));
    expect(origin).not.toBeNull();
    expect(sourceSlice(source, origin!.referenceRange)).toBe("Origin");
    expect(sourceSlice(source, origin!.declarationRange)).toBe("Origin");
    expect(origin!.referenceRange.from).toBe(source.indexOf(", Origin") + 2);
    expect(origin!.declarationRange.from).toBe(source.indexOf("point Origin") + "point ".length);
  });

  it("resolves a nominal-record value-for field reference to its immutable binder declaration", () => {
    const source = [
      "nui 1",
      "record Pair(",
      "  x: number,",
      "  label: string,",
      ")",
      "const first: Pair = Pair(x: 1, label: \"🧵one\")",
      "const pairs: Pair[] = [first]",
      "const mapped: Pair[] = for item in pairs { Pair(x: item.x + 1, label: item.label) }"
    ].join("\n");
    expect(compileWithIds(source).diagnostics.filter(({ severity }) => severity === "error")).toEqual([]);
    const binder = source.indexOf("item in");
    for (const field of ["x", "label"]) {
      const token = `item.${field}`;
      const receiver = source.indexOf(token);
      const fieldDeclaration = source.indexOf(`  ${field}:`) + 2;
      expect(exactQuery(source, token, 7, "item".length)).toEqual({
        referenceRange: { from: receiver, to: receiver + "item".length },
        declarationRange: { from: binder, to: binder + "item".length }
      });
      expect(exactQuery(source, token)).toEqual({
        referenceRange: { from: receiver + "item.".length, to: receiver + token.length },
        declarationRange: { from: fieldDeclaration, to: fieldDeclaration + field.length }
      });
    }
    expect(exactQuery(source.replace("[first]", "[@first]"), "item.x", 7, 1)).toBeNull();
  });

  it("resolves an ordinary qualified scalar export used by a value-for body", () => {
    const source = [
      "nui 1",
      "const values: number[] = [1, 2]",
      "module Config(offset: number) {",
      "  const value: number = offset",
      "  export { value: value }",
      "}",
      "instance A = Config(offset: 5)",
      "const mapped: number[] = for x in values { x + A.value }"
    ].join("\n");
    const referenceStart = source.indexOf("A.value");
    const result = queryDslDefinition({
      source: { normalizedSource: source, sourceRevision: 7 },
      position: referenceStart + "A.value".length,
      semantic: { sourceRevision: 7, compiled: compileWithIds(source, 7, true) }
    });
    expect(result).not.toBeNull();
    expect(sourceSlice(source, result!.referenceRange)).toBe("value");
    expect(sourceSlice(source, result!.declarationRange)).toBe("value");
    expect(result!.declarationRange.from).toBe(source.indexOf("value: value }"));
  });

  it("resolves root immutable geometry aliases to their source declaration", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "const P: point = A",
      "point Use = offset(from: P, dx: 1, dy: 0)"
    ].join("\n");
    const result = exactQuery(source, "from: P");

    expect(result).not.toBeNull();
    expect(sourceSlice(source, result!.referenceRange)).toBe("P");
    expect(sourceSlice(source, result!.declarationRange)).toBe("P");
    expect(result!.declarationRange.from).toBe(source.indexOf("const P") + "const ".length);
  });

  it("resolves a Join paths array reference to its typed declaration", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line First = segment(start: A, end: B)",
      "const parts: path[] = [First]",
      "line Joined = join(paths: parts, closed: false)"
    ].join("\n");
    const result = exactQuery(source, "paths: parts");

    expect(result).not.toBeNull();
    expect(sourceSlice(source, result!.referenceRange)).toBe("parts");
    expect(sourceSlice(source, result!.declarationRange)).toBe("parts");
  });

  it("resolves root geometry value-if scalar and branch references through ordinary identities", () => {
    const source = [
      "nui 1",
      "const flag: boolean = true",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "const Selected: point = if (flag) { A } else { B }"
    ].join("\n");
    const flag = exactQuery(source, "if (flag");
    const a = exactQuery(source, "{ A");
    const b = exactQuery(source, "{ B");

    expect(flag).not.toBeNull();
    expect(sourceSlice(source, flag!.referenceRange)).toBe("flag");
    expect(sourceSlice(source, flag!.declarationRange)).toBe("flag");
    expect(a).not.toBeNull();
    expect(sourceSlice(source, a!.declarationRange)).toBe("A");
    expect(b).not.toBeNull();
    expect(sourceSlice(source, b!.declarationRange)).toBe("B");
  });

  it("resolves root geometry value-match scrutinee and branch references", () => {
    const source = [
      "nui 1",
      "const side: choice(left, right) = @left",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "const Selected: point = match side { @left => A @right => B }"
    ].join("\n");
    const side = exactQuery(source, "match side");
    const a = exactQuery(source, "@left => A");
    const b = exactQuery(source, "@right => B");

    expect(side).not.toBeNull();
    expect(sourceSlice(source, side!.referenceRange)).toBe("side");
    expect(sourceSlice(source, side!.declarationRange)).toBe("side");
    expect(a).not.toBeNull();
    expect(sourceSlice(source, a!.declarationRange)).toBe("A");
    expect(b).not.toBeNull();
    expect(sourceSlice(source, b!.declarationRange)).toBe("B");
  });

  it("resolves references used by a constructed geometry declaration", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "const L: line = segment(start: A, end: B)"
    ].join("\n");
    const result = exactQuery(source, "start: A");

    expect(result).not.toBeNull();
    expect(sourceSlice(source, result!.referenceRange)).toBe("A");
    expect(sourceSlice(source, result!.declarationRange)).toBe("A");
  });

  it("resolves ordinary geometry from source semantics without runtime materialization", () => {
    const source = [
      "nui 1",
      "namespace Front {",
      "  point Same = coordinate(x: 0, y: 0)",
      "  point Use = offset(from: Same, dx: 1, dy: 0)",
      "}",
      "namespace Back {",
      "  point Same = coordinate(x: 10, y: 0)",
      "}"
    ].join("\n");
    const compiled = compileWithIds(source);
    const runtimeIndependent = {
      ...compiled,
      document: compiled.document ? { ...compiled.document, elements: [] } : null
    };
    const position = source.indexOf("from: Same") + "from: Same".length;
    const result = queryDslDefinition({
      source: { normalizedSource: source, sourceRevision: 7 },
      position,
      semantic: { sourceRevision: 7, compiled: runtimeIndependent }
    });

    expect(result).not.toBeNull();
    expect(sourceSlice(source, result!.declarationRange)).toBe("Same");
    expect(result!.declarationRange.from).toBe(source.indexOf("  point Same" ) + "  point ".length);
  });

  it("resolves parent references to source container declarations without runtime materialization", () => {
    const source = [
      "nui 1",
      "namespace Front {",
      "}",
      "point Child = coordinate(x: 0, y: 0, parent: Front)"
    ].join("\n");
    const compiled = compileWithIds(source);
    const runtimeIndependent = {
      ...compiled,
      document: compiled.document ? { ...compiled.document, elements: [] } : null
    };
    const referenceStart = source.indexOf("parent: Front") + "parent: ".length;
    const result = queryDslDefinition({
      source: { normalizedSource: source, sourceRevision: 7 },
      position: referenceStart + "Front".length,
      semantic: { sourceRevision: 7, compiled: runtimeIndependent }
    });

    expect(result).not.toBeNull();
    expect(sourceSlice(source, result!.referenceRange)).toBe("Front");
    expect(sourceSlice(source, result!.declarationRange)).toBe("Front");
    expect(result!.referenceRange).toEqual({ from: referenceStart, to: referenceStart + "Front".length });
    expect(result!.declarationRange).toEqual({ from: source.indexOf("group Front") + "group ".length, to: source.indexOf("group Front") + "group Front".length });

    const declarationPosition = source.indexOf("group Front") + "group ".length + 1;
    expect(queryDslDefinition({
      source: { normalizedSource: source, sourceRevision: 7 },
      position: declarationPosition,
      semantic: { sourceRevision: 7, compiled: runtimeIndependent }
    })).toBeNull();
  });

  it("resolves parent references from root group declarations", () => {
    const source = [
      "nui 1",
      "namespace Outer {",
      "}",
      "group Inner (parent: Outer) {",
      "}"
    ].join("\n");
    const compiled = compileWithIds(source);
    const runtimeIndependent = {
      ...compiled,
      document: compiled.document ? { ...compiled.document, elements: [] } : null
    };
    const referenceOffset = source.indexOf("parent: Outer") + "parent: Outer".length;
    const result = queryDslDefinition({
      source: { normalizedSource: source, sourceRevision: 7 },
      position: referenceOffset,
      semantic: { sourceRevision: 7, compiled: runtimeIndependent }
    });

    expect(result).not.toBeNull();
    expect(sourceSlice(source, result!.referenceRange)).toBe("Outer");
    expect(sourceSlice(source, result!.declarationRange)).toBe("Outer");
    expect(queryDslDefinition({
      source: { normalizedSource: source, sourceRevision: 7 },
      position: source.indexOf("group Outer") + "group ".length + 1,
      semantic: { sourceRevision: 7, compiled: runtimeIndependent }
    })).toBeNull();
  });

  it("resolves parent references from root conditional and for containers", () => {
    const source = [
      "nui 1",
      "namespace Outer {",
      "}",
      "if (true, parent: Outer) {",
      "}",
      "for i in range(min: 0, max: 0, step: 1, parent: Outer) {",
      "}"
    ].join("\n");
    const compiled = compileWithIds(source);
    const queryAt = (token: string, from = 0) => {
      const tokenOffset = source.indexOf(token, from);
      return queryDslDefinition({
        source: { normalizedSource: source, sourceRevision: 7 },
        position: tokenOffset + token.length,
        semantic: { sourceRevision: 7, compiled }
      });
    };
    const ifReference = queryAt("parent: Outer");
    const forReference = queryAt("parent: Outer", source.indexOf("for "));

    expect(ifReference).not.toBeNull();
    expect(forReference).not.toBeNull();
    expect(sourceSlice(source, ifReference!.declarationRange)).toBe("Outer");
    expect(sourceSlice(source, forReference!.declarationRange)).toBe("Outer");
  });

  it("fails closed for unresolved, ambiguous, and non-container parent references", () => {
    const unresolved = [
      "nui 1",
      "point Child = coordinate(x: 0, y: 0, parent: Missing)"
    ].join("\n");
    expect(exactQuery(unresolved, "Missing")).toBeNull();

    const ambiguous = [
      "nui 1",
      "namespace One {}",
      "namespace One {}",
      "point Child = coordinate(x: 0, y: 0, parent: One)"
    ].join("\n");
    expect(exactQuery(ambiguous, "parent: One")).toBeNull();

    const invalid = [
      "nui 1",
      "point Base = coordinate(x: 0, y: 0)",
      "point Child = coordinate(x: 0, y: 0, parent: Base)"
    ].join("\n");
    expect(exactQuery(invalid, "parent: Base")).toBeNull();

    const unresolvedContainer = [
      "nui 1",
      "group Inner (parent: Missing) {",
      "}"
    ].join("\n");
    expect(exactQuery(unresolvedContainer, "Missing")).toBeNull();
  });

  it("uses the resolved BindingId for a typed reference", () => {
    const source = [
      "nui 1",
      "const width: number = 10",
      "const result: number = width"
    ].join("\n");
    const result = exactQuery(source, "= width");

    expect(result).not.toBeNull();
    expect(sourceSlice(source, result!.referenceRange)).toBe("width");
    expect(sourceSlice(source, result!.declarationRange)).toBe("width");
    expect(result!.declarationRange.from).toBe(source.indexOf("width"));
  });

  it("follows typed-binding shadowing through the resolved identity", () => {
    const source = [
      "nui 1",
      "const value: number = 1",
      "namespace Inner {",
      "  const value: number = 2",
      "  const result: number = value",
      "}"
    ].join("\n");
    const result = exactQuery(source, "= value");

    expect(result).not.toBeNull();
    expect(sourceSlice(source, result!.declarationRange)).toBe("value");
    expect(result!.declarationRange.from).toBe(source.indexOf("  const value" ) + "  const ".length);
  });

  it("follows a resolved BindingId even when the declaration binding is invalid", () => {
    const source = [
      "nui 1",
      "const broken: number = missing",
      "const result: number = broken"
    ].join("\n");
    const result = exactQuery(source, "= broken");

    expect(result).not.toBeNull();
    expect(sourceSlice(source, result!.referenceRange)).toBe("broken");
    expect(sourceSlice(source, result!.declarationRange)).toBe("broken");
    expect(result!.declarationRange.from).toBe(source.indexOf("broken"));
  });

  it("resolves Module callees and parameters to their declarations", () => {
    const source = [
      "nui 1",
      "module Measure(width: number) {",
      "}",
      "instance Call = Measure(width: 10)"
    ].join("\n");
    const calleeOffset = source.indexOf("Measure", source.indexOf("instance Call"));
    const callee = queryDslDefinition({
      source: { normalizedSource: source, sourceRevision: 7 },
      position: calleeOffset + "Measure".length,
      semantic: { sourceRevision: 7, compiled: compileWithIds(source) }
    });
    const parameter = exactQuery(source, "width: 10", 7, "width".length);

    expect(callee && sourceSlice(source, callee.referenceRange)).toBe("Measure");
    expect(callee && sourceSlice(source, callee.declarationRange)).toBe("Measure");
    expect(parameter && sourceSlice(source, parameter.referenceRange)).toBe("width");
    expect(parameter && sourceSlice(source, parameter.declarationRange)).toBe("width");
  });

  it("resolves nominal record types, values, fields, Module parameters, and qualified exports", () => {
    const source = [
      "nui 1",
      "record Pair(x: number, label: string)",
      'const input: Pair = Pair(x: 1, label: "root")',
      "const alias: Pair = input",
      "module Inner(input: Pair) {",
      "  const copy: Pair = input",
      "  const member: number = input.x",
      "  const output: Pair = copy",
      "  export { output: output }",
      "}",
      "instance Use = Inner(input: input)",
      "const exported: number = Use.output.x",
      "const whole: Pair = Use.output",
      "const wholeX: number = whole.x"
    ].join("\n");
    const query = (needle: string, offset = needle.length) => exactQuery(source, needle, 7, offset, true);

    const type = query("Pair(x: 1", "Pair".length);
    expect(type && sourceSlice(source, type.declarationRange)).toBe("Pair");

    const field = query("Pair(x: 1", "Pair(x".length);
    expect(field && sourceSlice(source, field.declarationRange)).toBe("x");

    const value = query("const alias: Pair = input", "const alias: Pair = input".length);
    expect(value && sourceSlice(source, value.declarationRange)).toBe("input");

    const parameter = query("const copy: Pair = input", "const copy: Pair = input".length);
    expect(parameter && sourceSlice(source, parameter.declarationRange)).toBe("input");
    expect(parameter?.declarationRange.from).toBe(source.indexOf("input: Pair", source.indexOf("module Inner")));

    const qualifiedField = query("const exported: number = Use.output.x");
    expect(qualifiedField && sourceSlice(source, qualifiedField.declarationRange)).toBe("x");
    expect(qualifiedField?.declarationRange.from).toBe(source.indexOf("x: number"));
    expect(qualifiedField && sourceSlice(source, qualifiedField.referenceRange)).toBe("x");
    const instance = query("Use.output.x", "Use".length - 1);
    const member = query("Use.output.x", "Use.output".length - 1);
    expect(instance?.declarationRange.from).toBe(source.indexOf("instance Use") + "instance ".length);
    expect(member?.declarationRange.from).toBe(source.indexOf("output: output }"));
    expect(query("output: output", "output: ".length + 1)?.declarationRange.from)
      .toBe(source.indexOf("const output") + "const ".length);

    const whole = "const whole: Pair = Use.output";
    const aliasMember = query(whole, whole.length - 1);
    expect(aliasMember?.declarationRange).toEqual(member?.declarationRange);
    expect(aliasMember?.referenceRange).toEqual({
      from: source.indexOf(whole) + whole.indexOf("output"),
      to: source.indexOf(whole) + whole.length
    });
  });

  it("navigates the exact instance and public collection slot for an authored index", () => {
    const source = [
      "nui 1",
      "module Provider() {",
      "  const entries: number[] = [7, 9]",
      "  export { entries: entries }",
      "}",
      "instance Chosen = Provider()",
      "const offset: number = 1",
      "const result: number = Chosen.entries[offset]"
    ].join("\n");
    const use = "Chosen.entries[offset]";
    const instance = exactQuery(source, use, 7, 2, true);
    const member = exactQuery(source, use, 7, 9, true);
    const index = exactQuery(source, use, 7, 17, true);
    expect(instance?.declarationRange.from).toBe(source.indexOf("instance Chosen") + "instance ".length);
    expect(member?.declarationRange.from).toBe(source.indexOf("entries: entries }"));
    expect(index?.declarationRange.from).toBe(source.indexOf("const offset") + "const ".length);
    expect(member?.referenceRange).toEqual({
      from: source.indexOf(use) + "Chosen.".length,
      to: source.indexOf(use) + "Chosen.entries".length
    });
  });

  it("resolves optional record receivers and members through their existing identities", () => {
    const source = [
      "nui 1",
      "record Pair(label: string)",
      "const input: Pair? = none",
      "const output: string? = input?.label"
    ].join("\n");
    const member = exactQuery(source, "input?.label", 7, "input?.".length + 1);
    const receiver = exactQuery(source, "input?.label", 7, "input".length - 1);

    expect(member && sourceSlice(source, member.referenceRange)).toBe("label");
    expect(member && sourceSlice(source, member.declarationRange)).toBe("label");
    expect(member?.referenceRange).toEqual({
      from: source.indexOf("input?.label") + "input?.".length,
      to: source.indexOf("input?.label") + "input?.label".length
    });
    expect(receiver && sourceSlice(source, receiver.referenceRange)).toBe("input");
    expect(receiver && sourceSlice(source, receiver.declarationRange)).toBe("input");
  });

  it("resolves Module body source references by StatementIdentity", () => {
    const source = [
      "nui 1",
      "module M() {",
      "  point P = coordinate(x: 0, y: 0)",
      "  point Q = offset(from: P, dx: 1, dy: 0)",
      "}"
    ].join("\n");
    const result = exactQuery(source, "from: P");

    expect(result).not.toBeNull();
    expect(sourceSlice(source, result!.referenceRange)).toBe("P");
    expect(sourceSlice(source, result!.declarationRange)).toBe("P");
    expect(result!.declarationRange.from).toBe(source.indexOf("  point P") + "  point ".length);
  });

  it("resolves qualified Module exports without resolving the member name again", () => {
    const source = [
      "nui 1",
      "module Producer() {",
      "  point Public = coordinate(x: 0, y: 0)",
      "  export { Public: Public }",
      "}",
      "instance Source = Producer()",
      "point Use = offset(from: Source.Public, dx: 1, dy: 0)"
    ].join("\n");
    const memberOffset = source.indexOf("Public", source.indexOf("Source."));
    const result = queryDslDefinition({
      source: { normalizedSource: source, sourceRevision: 7 },
      position: memberOffset + "Public".length,
      semantic: { sourceRevision: 7, compiled: compileWithIds(source, 7, true) }
    });

    expect(result).not.toBeNull();
    expect(sourceSlice(source, result!.referenceRange)).toBe("Public");
    expect(sourceSlice(source, result!.declarationRange)).toBe("Public");
    expect(result!.declarationRange.from).toBe(source.indexOf("Public: Public }"));
  });

  it("fails closed for unresolved and ambiguous references", () => {
    const unresolved = [
      "nui 1",
      "point B = offset(from: Missing, dx: 1, dy: 0)"
    ].join("\n");
    expect(exactQuery(unresolved, "Missing")).toBeNull();

    const ambiguous = [
      "nui 1",
      "namespace One {",
      "  point Same = coordinate(x: 0, y: 0)",
      "}",
      "namespace Two {",
      "  point Same = coordinate(x: 1, y: 0)",
      "}",
      "point Use = offset(from: Same, dx: 1, dy: 0)"
    ].join("\n");
    expect(exactQuery(ambiguous, "from: Same")).toBeNull();
  });

  it("fails closed for stale revisions and same-revision source mismatches", () => {
    const oldSource = "nui 1\npoint A = coordinate(x: 0, y: 0)\npoint B = offset(from: A, dx: 1, dy: 0)";
    const oldCompiled = compileWithIds(oldSource, 3);
    const liveSource = oldSource.replace("from: A", "from: Renamed");

    expect(queryDslDefinition({
      source: { normalizedSource: liveSource, sourceRevision: 4 },
      position: liveSource.indexOf("Renamed") + "Renamed".length,
      semantic: { sourceRevision: 3, compiled: oldCompiled }
    })).toBeNull();

    expect(queryDslDefinition({
      source: { normalizedSource: liveSource, sourceRevision: 3 },
      position: liveSource.indexOf("Renamed") + "Renamed".length,
      semantic: { sourceRevision: 3, compiled: oldCompiled }
    })).toBeNull();
  });

  it("returns null on declaration identifiers, comments, literals, and punctuation", () => {
    const source = [
      "nui 1",
      "// @A in a comment",
      "point A = coordinate(x: 0, y: 0)",
      "text Label = label(text: \"@A\", anchor: (0, 0))",
      "point B = offset(from: A, dx: 1, dy: 0)"
    ].join("\n");
    const compiled = compileWithIds(source);
    const query = (position: number) => queryDslDefinition({
      source: { normalizedSource: source, sourceRevision: 7 },
      position,
      semantic: { sourceRevision: 7, compiled }
    });

    expect(query(source.indexOf("point A") + "point ".length + 1)).toBeNull();
    expect(query(source.indexOf("@A in a comment") + 1)).toBeNull();
    expect(query(source.indexOf("\"@A\"") + 2)).toBeNull();
    expect(query(source.indexOf("from: A") + "from:".length - 1)).toBeNull();
  });

  it("returns null for builtin function names and geometry property names", () => {
    const source = [
      "nui 1",
      "point Start = coordinate(x: 0, y: 0)",
      "point End = coordinate(x: 10, y: 0)",
      "line Base = segment(start: Start, end: End)",
      "const width: number = abs(Base#length)"
    ].join("\n");
    const compiled = compileWithIds(source, 7, true);
    const query = (position: number) => queryDslDefinition({
      source: { normalizedSource: source, sourceRevision: 7 },
      position,
      semantic: { sourceRevision: 7, compiled }
    });

    expect(query(source.indexOf("abs") + 1)).toBeNull();
    expect(query(source.indexOf("length"))).toBeNull();
    const base = query(source.indexOf("Base#length") + "Base".length);
    expect(base).not.toBeNull();
    const baseDeclaration = source.indexOf("line Base") + "line ".length;
    expect(base!.declarationRange).toEqual({ from: baseDeclaration, to: baseDeclaration + "Base".length });
    expect(exactQuery(source.replace("Base#length", "::Base#length"), "::Base#length", 7, 3, true)?.declarationRange)
      .toEqual(base!.declarationRange);
    const unresolved = source.replace("Base#length", "Missing#length");
    expect(exactQuery(unresolved, "Missing#length", 7, 1, true)).toBeNull();
    expect(exactQuery(unresolved, "Missing#length", 7, "Missing#length".length, true)).toBeNull();
  });

  it("resolves a qualified choice geometry property from its element path only", () => {
    const source = [
      "nui 1",
      "namespace Outer {",
      "  arc A = arc(center: (0, 0), radius: 40, start: 15, end: 155, direction: @clockwise)",
      "}",
      "const direction: choice(counterclockwise, clockwise) = Outer::A#direction"
    ].join("\n");
    const compiled = compileWithIds(source, 7, true);
    const query = (position: number) => queryDslDefinition({
      source: { normalizedSource: source, sourceRevision: 7 },
      position,
      semantic: { sourceRevision: 7, compiled }
    });
    const referenceStart = source.indexOf("Outer::A#direction");
    const declarationStart = source.indexOf("arc A = arc") + "arc ".length;
    const declarationRange = { from: declarationStart, to: declarationStart + "A".length };
    const groupStart = source.indexOf("group Outer") + "group ".length;
    const cursors = [
      { token: "Outer", position: referenceStart + 1, declaration: { from: groupStart, to: groupStart + "Outer".length } },
      { token: "A", position: referenceStart + "Outer::".length, declaration: declarationRange },
      { token: "A", position: referenceStart + "Outer::A".length, declaration: declarationRange },
      { token: "direction", position: referenceStart + "Outer::A#".length + 4, declaration: declarationRange },
      { token: "direction", position: source.length, declaration: declarationRange }
    ];

    for (const cursor of cursors) {
      const result = query(cursor.position);
      expect(result).not.toBeNull();
      expect(sourceSlice(source, result!.referenceRange)).toBe(cursor.token);
      expect(result!.declarationRange).toEqual(cursor.declaration);
    }
  });

  it("resolves choice geometry properties in Module arguments and body expressions", () => {
    const source = [
      "nui 1",
      "arc A = arc(center: (0, 0), radius: 40, start: 15, end: 155, direction: @clockwise)",
      "module M(direction: choice(counterclockwise, clockwise)) {",
      "  arc Local = arc(center: (0, 0), radius: 20, start: 10, end: 90, direction: @clockwise)",
      "  const inside: choice(counterclockwise, clockwise) = Local#direction",
      "}",
      "instance Use = M(direction: A#direction)"
    ].join("\n");
    const compiled = compileWithIds(source, 7, true);
    const query = (position: number) => queryDslDefinition({
      source: { normalizedSource: source, sourceRevision: 7 },
      position,
      semantic: { sourceRevision: 7, compiled }
    });
    const argumentStart = source.indexOf("A#direction");
    const bodyStart = source.indexOf("Local#direction");
    const argument = query(argumentStart + 1);
    const body = query(bodyStart + 2);

    expect(argument).not.toBeNull();
    expect(sourceSlice(source, argument!.referenceRange)).toBe("A");
    expect(sourceSlice(source, argument!.declarationRange)).toBe("A");
    expect(body).not.toBeNull();
    expect(sourceSlice(source, body!.referenceRange)).toBe("Local");
    expect(sourceSlice(source, body!.declarationRange)).toBe("Local");
    expect(query(argumentStart + "A#".length + 1)).toBeNull();
    expect(query(bodyStart + "Local#".length + 1)).toBeNull();
  });

  it("preserves exact Japanese and UTF-16 offsets", () => {
    const source = [
      "nui 1",
      "text Prefix = label(text: \"😀\", anchor: (0, 0))",
      "point 前身頃 = coordinate(x: 0, y: 0)",
      "point 使用 = offset(from: 前身頃, dx: 1, dy: 0)"
    ].join("\n");
    const result = exactQuery(source, "from: 前身頃");

    expect(result).not.toBeNull();
    expect(sourceSlice(source, result!.referenceRange)).toBe("前身頃");
    expect(sourceSlice(source, result!.declarationRange)).toBe("前身頃");
    expect(result!.referenceRange.from).toBe(source.indexOf("from: 前身頃") + "from: ".length);
    expect(result!.referenceRange.to).toBe(result!.referenceRange.from + "前身頃".length);
  });

  it("resolves multiline print, SVG, and qualified place source references", () => {
    const source = [
      "nui 1",
      "layer OutputLayer",
      "namespace Outer {",
      "  namespace Inner {",
      "    point Origin = coordinate(x: 0, y: 0)",
      "  }",
      "}",
      "layout Layout {",
      "  place Outer::Inner(",
      "    origin: Outer::Inner::Origin,",
      "    at: (0, 0),",
      "  )",
      "}",
      "print PrintOutput(",
      "  layout: Layout,",
      "  layers: [OutputLayer],",
      "  paper: a4,",
      "  overlap: 0,",
      ")",
      "svg SvgOutput(",
      "  layout: Layout,",
      "  layers: [OutputLayer],",
      ")"
    ].join("\n");
    const compiled = compileWithIds(source);
    const query = (offset: number) => queryDslDefinition({
      source: { normalizedSource: source, sourceRevision: 7 },
      position: offset,
      semantic: { sourceRevision: 7, compiled }
    });
    const reference = (token: string, occurrence = 0) => {
      let offset = -1;
      for (let index = 0; index <= occurrence; index += 1) offset = source.indexOf(token, offset + 1);
      if (offset < 0) throw new Error(`missing token ${token} occurrence ${occurrence}`);
      return offset;
    };
    const resolved = (referenceStart: number, referenceName: string, declarationName: string) => {
      const result = query(referenceStart + 1);
      expect(result).not.toBeNull();
      expect(sourceSlice(source, result!.referenceRange)).toBe(referenceName);
      expect(sourceSlice(source, result!.declarationRange)).toBe(declarationName);
      return result!;
    };

    resolved(reference("layout: Layout", 0) + "layout: ".length, "Layout", "Layout");
    resolved(reference("layout: Layout", 1) + "layout: ".length, "Layout", "Layout");
    resolved(reference("layers: [OutputLayer", 0) + "layers: [".length, "OutputLayer", "OutputLayer");
    resolved(reference("layers: [OutputLayer", 1) + "layers: [".length, "OutputLayer", "OutputLayer");

    const targetPath = reference("Outer::Inner");
    const targetOuter = query(targetPath + 1);
    const targetInner = query(targetPath + "Outer::".length);
    expect(targetOuter && sourceSlice(source, targetOuter.referenceRange)).toBe("Outer");
    expect(targetOuter && sourceSlice(source, targetOuter.declarationRange)).toBe("Outer");
    expect(targetInner && sourceSlice(source, targetInner.referenceRange)).toBe("Inner");
    expect(targetInner && sourceSlice(source, targetInner.declarationRange)).toBe("Inner");

    const originPath = reference("Outer::Inner::Origin");
    const originOuter = query(originPath + 1);
    const originInner = query(originPath + "Outer::".length);
    const originPoint = query(originPath + "Outer::Inner::".length);
    expect(originOuter && sourceSlice(source, originOuter.referenceRange)).toBe("Outer");
    expect(originOuter && sourceSlice(source, originOuter.declarationRange)).toBe("Outer");
    expect(originInner && sourceSlice(source, originInner.referenceRange)).toBe("Inner");
    expect(originInner && sourceSlice(source, originInner.declarationRange)).toBe("Inner");
    expect(originPoint && sourceSlice(source, originPoint.referenceRange)).toBe("Origin");
    expect(originPoint && sourceSlice(source, originPoint.declarationRange)).toBe("Origin");
  });
});

it("#2320 separates a Module member, its receiver, and its computed selector in native definition", () => {
  const source = [
    "nui 1", "namespace G {", " line Edge = segment(start: (0, 0), end: (7, 0))", "}",
    "module Maker() {", " line Edge = segment(start: (0, 0), end: (10, 0))", "  export { Edge: Edge }", "}",
    "instance M = Maker()", "point P = coordinate(x: M.Edge#length, y: G::Edge#length)",
    "line Q = segment(start: (0, 0), end: M.Edge#end)"
  ].join("\n");
  const sourceRevision = 7;
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision });
  const compiled = compileDslDocument(source, { preparsed: parsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `authored-definition-${index}`])) });
  expect(compiled.diagnostics).toEqual([]);
  const declaration = source.indexOf("Edge:", source.indexOf("export {"));
  const groupUse = source.indexOf("G::Edge#length") + 3;
  const groupDeclaration = source.indexOf("Edge");
  const current = { normalizedSource: source, sourceRevision };
  const semantic = { sourceRevision, compiled };
  expect(queryDslDefinition({ source: current, semantic, position: groupUse + 1 }))
    .toEqual({ referenceRange: { from: groupUse, to: groupUse + 4 },
      declarationRange: { from: groupDeclaration, to: groupDeclaration + 4 } });
  expect(queryDslDefinition({ source: { ...current, sourceRevision: sourceRevision + 1 }, semantic,
    position: source.indexOf("M.Edge#length") + 3 })).toBeNull();
  for (const expression of ["M.Edge#length", "M.Edge#end"]) {
    const start = source.indexOf(expression);
    const find = (rel: number) => queryDslDefinition({ source: { normalizedSource: source, sourceRevision },
      position: start + rel, semantic: { sourceRevision, compiled } });
    expect(find(3)).toEqual({ referenceRange: { from: start + 2, to: start + 6 },
      declarationRange: { from: declaration, to: declaration + 4 } });
    const receiver = source.indexOf("M = Maker");
    expect(find(0)).toEqual({ referenceRange: { from: start, to: start + 1 },
      declarationRange: { from: receiver, to: receiver + 1 } });
    expect(find(8)).toBeNull();
    const usages = queryDslReferences({ source: { normalizedSource: source, sourceRevision },
      position: start + 3, semantic: { sourceRevision, compiled } });
    expect(usages).toEqual({
      declarationRange: { from: declaration, to: declaration + 4 },
      referenceRanges: ["M.Edge#length", "M.Edge#end"].map(text => {
        const start = source.indexOf(text) + 2;
        return { from: start, to: start + 4 };
      })
    });
  }
});


it("#2320 gives writable member targets separate exact receiver and member definitions", () => {
  const source = [
    "nui 1", "module Maker() {", "  line Edge = segment(start: (0, 0), end: (10, 0))", "  export { Edge: Edge }", "}",
    "instance M = Maker()", "namespace G {",
    "  line Edge = segment(start: (0, 0), end: (18, 0))",
    "  extract Cut(source: Edge, parts: [Part: start..end])", "}",
    "extend M.Edge#end(to: (15, 0))", "reverse G::Cut.Part()"
  ].join("\n");
  const sourceRevision = 19;
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision }, true);
  const compiled = compileDslDocument(source, { preparsed: parsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `writable-definition-${index}`])) });
  expect(compiled.diagnostics).toEqual([]);
  const find = (at: number) => queryDslDefinition({ source: { normalizedSource: source, sourceRevision },
    semantic: { sourceRevision, compiled }, position: at });
  for (const [token, offset, name, authoredDeclaration] of [
    ["M.Edge#end", 0, "M", "M = Maker"],
    ["M.Edge#end", 2, "Edge", "Edge: Edge"],
    ["G::Cut.Part", 0, "G", "G {"],
    ["G::Cut.Part", 3, "Cut", "Cut(source:"],
    ["G::Cut.Part", 7, "Part", "Part: start"]
  ] as const) {
    const from = source.indexOf(token) + offset;
    const declaration = source.indexOf(authoredDeclaration);
    expect(find(from + (name.length > 1 ? 1 : 0))).toEqual({
      referenceRange: { from, to: from + name.length },
      declarationRange: { from: declaration, to: declaration + name.length }
    });
  }
  expect(find(source.indexOf("M.Edge#end") + 8)).toBeNull();
});

it("#1967 sends public use to its slot and each table target segment to its internal declaration", () => {
  const source = [
    "nui 1", "module Maker() {", "  namespace Inner {",
    "    line Edge = segment(start: (0, 0), end: (10, 0))", "  }",
    "  export { PublicEdge: Inner::Edge }", "}", "instance M = Maker()",
    "point P = coordinate(x: M.PublicEdge#length, y: 0)",
    "line Q = segment(start: (0, 0), end: M.PublicEdge#end)"
  ].join("\n");
  const sourceRevision = 27;
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision });
  const compiled = compileDslDocument(source, { preparsed: parsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `export-definition-${index}`])) });
  expect(compiled.diagnostics.filter(row => row.severity === "error")).toEqual([]);
  const publicDeclaration = source.indexOf("PublicEdge:");
  const innerDeclaration = source.indexOf("Inner {");
  const edgeDeclaration = source.indexOf("Edge =");
  const publicUse = source.indexOf("M.PublicEdge#length") + 2;
  const endpointUse = source.indexOf("M.PublicEdge#end") + 2;
  const rhs = source.indexOf("Inner::Edge");
  const range = (from: number, token: string) => ({ from, to: from + token.length });
  const semantic = { sourceRevision, compiled };
  const current = { normalizedSource: source, sourceRevision };
  const definition = (from: number) => queryDslDefinition({ source: current, semantic, position: from + 1 });
  expect(definition(publicUse)).toEqual({
    referenceRange: range(publicUse, "PublicEdge"), declarationRange: range(publicDeclaration, "PublicEdge")
  });
  expect(definition(rhs)).toEqual({
    referenceRange: range(rhs, "Inner"), declarationRange: range(innerDeclaration, "Inner")
  });
  expect(definition(rhs + "Inner::".length)).toEqual({
    referenceRange: range(rhs + "Inner::".length, "Edge"), declarationRange: range(edgeDeclaration, "Edge")
  });
  expect(queryDslReferences({ source: current, semantic, position: publicUse + 1 })).toEqual({
    declarationRange: range(publicDeclaration, "PublicEdge"),
    referenceRanges: [range(publicUse, "PublicEdge"), range(endpointUse, "PublicEdge")]
  });
  expect(queryDslDefinition({ source: { ...current, sourceRevision: sourceRevision + 1 }, semantic,
    position: publicUse + 1 })).toBeNull();
});

it("#1967 follows typed public scalar, Record and collection selectors to their authored left slots", () => {
  const source = [
    "nui 1", "record Box(x: number)",
    "module Maker(n: number) {", "  const PrivateNumber: number = n + 1",
    "  const PrivateBox: Box = Box(x: n)", "  const PrivateList: number[] = [n, n + 1]",
    "  export { Amount: PrivateNumber, Data: PrivateBox, Values: PrivateList }", "}",
    "instance M = Maker(n: 9)",
    "const A: number = M.Amount", "const R: Box = M.Data",
    "const X: number = M.Data.x",
    "const Y: number = M.Values[0]", "const L: number = M.Values.length"
  ].join("\n");
  const sourceRevision = 18;
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision });
  const compiled = compileDslDocument(source, { preparsed: parsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `typed-slot-${index}`])) });
  expect(compiled.diagnostics.filter(row => row.severity === "error")).toEqual([]);
  const semantic = { sourceRevision, compiled };
  const current = { normalizedSource: source, sourceRevision };
  const definition = (from: number) => queryDslDefinition({ source: current, semantic, position: from + 1 });
  const ref = (from: number, token: string) => ({ from, to: from + token.length });
  for (const [selector, publicName] of [
    ["M.Amount", "Amount"], ["M.Data\n", "Data"], ["M.Data.x", "Data"], ["M.Values[0]", "Values"], ["M.Values.length", "Values"]
  ] as const) {
    const from = source.indexOf(selector) + 2;
    expect.soft(definition(from), selector).toEqual({
      referenceRange: ref(from, publicName), declarationRange: ref(source.indexOf(publicName + ":"), publicName)
    });
  }
  for (const name of ["PrivateNumber", "PrivateBox", "PrivateList"]) {
    expect.soft(definition(source.lastIndexOf(name)), name).toEqual({
      referenceRange: ref(source.lastIndexOf(name), name),
      declarationRange: ref(source.indexOf(name), name)
    });
  }
});
