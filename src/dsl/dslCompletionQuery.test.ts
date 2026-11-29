import { describe, expect, it } from "vitest";
import { compileDslDocument, type CompiledDslDocument } from "@nuinuicad/nui-language";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import {
  queryDslCompletion,
  queryDslModulePreviewParameterValueCompletion,
  type DslCompletionQueryResult
} from "@nuinuicad/nui-language";
import { createNuiLanguageSession } from "@nuinuicad/nui-language";

const compileWithIds = (source: string, sourceRevision = 7): CompiledDslDocument => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision });
  return compileDslDocument(source, {
    preparsed: parsed,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `completion-test:${index}`]))
  });
};

const exactQuery = (
  source: string,
  marker: string,
  offset = marker.length
): DslCompletionQueryResult | null => {
  const sourceRevision = 7;
  const compiled = compileWithIds(source, sourceRevision);
  const position = source.indexOf(marker) + offset;
  return queryDslCompletion({
    source: { normalizedSource: source, sourceRevision },
    position,
    semantic: { sourceRevision, compiled }
  });
};

const labels = (result: DslCompletionQueryResult | null) => result?.candidates.map((candidate) => candidate.label) ?? [];

const queryIncomplete = (source: string, position = source.length) => queryDslCompletion({
  source: { normalizedSource: source, sourceRevision: 1 },
  position
});

describe("queryDslCompletion", () => {
  it("keeps incomplete bare RHS references in the owning initializer (#1535)", () => {
    const source = "nui 1\nconst amount: number = 8\nconst result: number =\n  am";
    const result = exactQuery(source, "\n  am");
    expect(labels(result)).toContain("amount");
    expect(result?.replacementRange).toEqual({ from: source.lastIndexOf("am"), to: source.length });
  });
  it("completes place mirror literals in empty, partial, and multiline value slots only", () => {
    const partial = "nui 1\nlayout L {\n  place G(at: (0, 0), mirror: bo)\n}";
    const partialQuery = exactQuery(partial, "bo");
    expect(labels(partialQuery)).toEqual(["false", "true", "both"]);
    expect(partialQuery?.replacementRange).toEqual({ from: partial.indexOf("bo"), to: partial.indexOf("bo") + 2 });

    const empty = "nui 1\nlayout L {\n  place G(at: (0, 0), mirror: )\n}";
    const emptyPosition = empty.indexOf(")\n}");
    const emptyQuery = queryDslCompletion({ source: { normalizedSource: empty, sourceRevision: 1 }, position: emptyPosition });
    expect(labels(emptyQuery)).toEqual(["false", "true", "both"]);
    expect(emptyQuery?.replacementRange).toEqual({ from: emptyPosition, to: emptyPosition });

    const multiline = "nui 1\nlayout L {\n  place G(\n    at: (0, 0),\n    mirror: bo\n  )\n}";
    const multilineQuery = exactQuery(multiline, "bo");
    expect(labels(multilineQuery)).toEqual(["false", "true", "both"]);
    expect(multilineQuery?.replacementRange).toEqual({ from: multiline.indexOf("bo"), to: multiline.indexOf("bo") + 2 });

    const outside = [
      "nui 1",
      "const enabled: boolean = true",
      'const label: string = "both"',
      "layout L {",
      "  place G(at: (0, 0), angle: 10)",
      "  place G(at: (0, 0), mirror: both) // both",
      "}",
      "group G {",
      "  line L = mirrorCopy(axis1: (0, 0), axis2: (0, 10), baseLines: [L], mirrorX: true)",
      "}"
    ].join("\n");
    for (const marker of ["angle: 10", "enabled: boolean = true", "label: string = \"both\"", "// both", "mirrorX: true"]) {
      expect(labels(exactQuery(outside, marker)).includes("both")).toBe(false);
    }
  });
  it("offers measurement builtins and typed geometry operands in construction numbers", () => {
    for (const suffix of ["", "distance(A, B) / 3 + "]) {
      const source = `nui 1\npoint A = coordinate(x: 0, y: 0)\npoint B = coordinate(x: 30, y: 40)\npoint P = between(start: A, end: B, distance: ${suffix})`;
      const query = exactQuery(source, `distance: ${suffix}`);
      expect(labels(query)).toEqual(expect.arrayContaining(["distance", "angle", "lineDistance", "lineAngle"]));
    }
    const source = `nui 1\npoint A = coordinate(x: 0, y: 0)\nline L = segment(start: (0, 0), end: (10, 0))\npath C = polyline(points: [(0, 0), (0, 10)], closed: false)\npoint P = coordinate(x: lineDistance(A, L), y: 0)`;
    expect(labels(exactQuery(source, "lineDistance(A, ", "lineDistance(A, ".length))).toContain("L");
    expect(labels(exactQuery(source, "lineDistance(A, ", "lineDistance(A, ".length))).not.toContain("A");
    expect(labels(exactQuery(source, "lineDistance(A, ", "lineDistance(A, ".length))).not.toContain("C");
    const endpointSource = source.replace("lineDistance(A, L)", "lineAngle(L.start, L.end)");
    expect(labels(exactQuery(endpointSource, "lineAngle(L.", "lineAngle(L.".length))).toEqual(expect.arrayContaining(["start", "end"]));
    const moduleSource = `nui 1\nmodule M(p: point, l: line, c: path, n: number) {\npoint P = coordinate(x: lineDistance(p, l), y: 0)\n}`;
    const moduleOperands = labels(exactQuery(moduleSource, "lineDistance(p, "));
    expect(moduleOperands).toContain("l");
    for (const excluded of ["p", "c", "n"]) expect(moduleOperands).not.toContain(excluded);
  });
  it("returns keyword, declaration type, module parameter type, construction, and argument candidates", () => {
    expect(labels(queryIncomplete("poi", 3))).toContain("point");
    expect(labels(queryIncomplete("const value: cho"))).toEqual([
      "number", "string", "boolean", "choice",
      "number?", "string?", "boolean?",
      "number[]", "string[]", "boolean[]",
      "number?[]", "string?[]", "boolean?[]",
      "number[]?", "string[]?", "boolean[]?",
      "point", "line", "path", "point?", "line?", "path?",
      "point?[]", "line?[]", "path?[]",
      "point[]?", "line[]?", "path[]?",
      "point[]", "line[]", "path[]"
    ]);
    expect(labels(queryIncomplete("nui 1\nmodule M(input: pa"))).toContain("path");
    expect(labels(queryIncomplete("point P = co"))).toContain("coordinate");
    expect(labels(queryIncomplete("nui 1\nconst value: path = th"))).toContain("through");
    expect(labels(queryIncomplete("nui 1\nconst value: point = th"))).not.toContain("through");
    expect(labels(queryIncomplete("nui 1\nconst value: line = th"))).not.toContain("through");
    const lineConstructions = labels(queryIncomplete("line L = tran"));
    expect(lineConstructions).not.toContain("transformCopy");
    expect(lineConstructions).not.toContain("copy");
    const transformCopyArguments = labels(queryIncomplete("transformCopy C("));
    expect(transformCopyArguments).toEqual(expect.arrayContaining([
      "startPoint", "endPoint", "scale", "angleDeg", "mirrorX", "parts"
    ]));
    const argument = queryIncomplete("point P = offset(\n  d");
    expect(argument?.category).toBe("argument");
    expect(labels(argument)).toEqual(expect.arrayContaining(["dx", "dy"]));
    expect(argument?.candidates.every((candidate) => candidate.kind === "argumentName")).toBe(true);
  });

  it("exposes the value-for binder only inside its scalar body", () => {
    const source = [
      "nui 1",
      "const values: number[] = [1, 2]",
      "const doubled: number[] = for item in values { item * 2 }"
    ].join("\n");
    const inside = exactQuery(source, "{ item", "{ ".length);
    expect(inside?.candidates).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "binding", label: "item", identity: "value-for-binder:completion-test:2" })
    ]));
    const outside = exactQuery(source, "in values", "in ".length);
    expect(outside?.candidates.some((candidate) => candidate.label === "item") ?? false).toBe(false);
  });

  it("exposes a geometry value-for binder only inside its mapped body", () => {
    const source = [
      "nui 1",
      "const points: point[] = [(1, 2), (3, 4)]",
      "const mapped: point[] = for item in points { item }"
    ].join("\n");
    const inside = exactQuery(source, "{ item", "{ ".length);
    expect(inside?.candidates).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: "binding",
        label: "item",
        identity: "geometry-value-for-binder:completion-test:2",
        detail: "value-for binder: point"
      })
    ]));
    const outside = exactQuery(source, "in points", "in ".length);
    expect(outside?.candidates.some((candidate) => candidate.label === "item") ?? false).toBe(false);
  });

  it("exposes a nominal-record value-for binder only inside its mapped body", () => {
    const source = [
      "nui 1",
      "record Pair(",
      "  x: number,",
      "  label: string,",
      ")",
      "const first: Pair = Pair(x: 1, label: \"one\")",
      "const pairs: Pair[] = [first]",
      "const mapped: Pair[] = for item in pairs { Pair(x: item.x + 1, label: item.label) }"
    ].join("\n");
    const inside = exactQuery(source, "x: item.x", "x: ".length);
    expect(inside?.candidates).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: "binding",
        label: "item",
        identity: "value-for-binder:completion-test:4",
        detail: "value-for binder: record"
      })
    ]));
    const outside = exactQuery(source, "in pairs", "in ".length);
    expect(outside?.candidates.some((candidate) => candidate.label === "item") ?? false).toBe(false);
  });

  it("completes the next argument name after a comma in an incomplete call", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point P = offset(",
      "  from: A,",
      "  d",
      ")"
    ].join("\n");
    const position = source.indexOf("\n  d") + "\n  d".length;
    const result = queryIncomplete(source, position);

    expect(result?.category).toBe("argument");
    expect(labels(result)).toEqual(expect.arrayContaining(["dx", "dy"]));
    expect(result && source.slice(result.replacementRange.from, result.replacementRange.to)).toBe("d");
  });

  it("uses the builtin argument owner, including spreadAngle's named arguments", () => {
    const source = "nui 1\nconst value: number = spreadAngle(";
    const result = queryIncomplete(source);
    expect(result?.category).toBe("typedInitializer");
    expect(labels(result)).toEqual(["length", "spread"]);
    expect(result?.candidates.every((candidate) => candidate.kind === "argumentName")).toBe(true);
  });

  it("keeps construction and builtin completion active across a blank line", () => {
    const construction = "nui 1\npoint P = coordinate(\n  \n)";
    const constructionPosition = construction.indexOf("  \n") + 2;
    const constructionResult = queryIncomplete(construction, constructionPosition);
    expect(constructionResult?.category).toBe("argument");
    expect(labels(constructionResult)).toEqual(expect.arrayContaining(["x", "y"]));
    expect(constructionResult && construction.slice(constructionResult.replacementRange.from, constructionResult.replacementRange.to)).toBe("");
    expect(constructionResult?.replacementRange.from).toBe(constructionPosition);

    const builtin = "nui 1\nconst a: number = spreadAngle(\n  \n)";
    const builtinPosition = builtin.indexOf("  \n") + 2;
    const builtinResult = queryIncomplete(builtin, builtinPosition);
    expect(builtinResult?.category).toBe("typedInitializer");
    expect(labels(builtinResult)).toEqual(["length", "spread"]);
    expect(builtinResult?.replacementRange).toEqual({ from: builtinPosition, to: builtinPosition });
  });

  it("keeps a later in-call argument out of the blank-line construction slot", () => {
    const source = [
      "nui 1",
      "point P = coordinate(",
      "",
      "y: 20",
      ")"
    ].join("\n");
    const position = source.indexOf("\n\n") + 1;
    const result = queryIncomplete(source, position);

    expect(result?.category).toBe("argument");
    expect(labels(result)).toContain("x");
    expect(labels(result)).not.toContain("y");
    expect(result?.replacementRange).toEqual({ from: position, to: position });
  });

  it("recovers tolerant Module labels only when the current callee keeps its identity", () => {
    const lastGoodSource = [
      "nui 1",
      "module M(",
      "  value: number,",
      "  optional: number?,",
      ") {",
      "  const probe: number = optional ?? 0",
      "}",
      "instance Use = M(value: 1)"
    ].join("\n");
    const liveSource = lastGoodSource.replace("instance Use = M(value: 1)", "instance Use = M(\n  \n)");
    const session = createNuiLanguageSession(lastGoodSource);
    session.replaceSource(liveSource);
    const position = liveSource.indexOf("  \n") + 2;
    const result = session.completion(position);
    expect(result?.category).toBe("moduleArgumentLabel");
    expect(labels(result)).toEqual(expect.arrayContaining(["value", "optional"]));

    const changedCallee = liveSource.replace("instance Use = M(\n", "instance Use = Other(\n");
    session.replaceSource(changedCallee);
    const changedPosition = changedCallee.indexOf("  \n") + 2;
    const changed = session.completion(changedPosition);
    expect(labels(changed)).not.toContain("value");
    expect(labels(changed)).not.toContain("optional");
  });

  it("offers current-source Module labels on a cold-open incomplete call", () => {
    const source = [
      "nui 1",
      "",
      "module M(",
      "value: number,",
      "optional: number?,",
      ") {",
      "}",
      "",
      "instance Use = M(",
      "",
      ")"
    ].join("\n");
    const session = createNuiLanguageSession(source);
    const position = source.indexOf("instance Use = M(\n") + "instance Use = M(\n".length;
    const result = session.completion(position);

    expect(result?.category).toBe("moduleArgumentLabel");
    expect(labels(result)).toEqual(["value", "optional"]);

    const sameLinePosition = source.indexOf("instance Use = M(") + "instance Use = M(".length;
    const sameLine = session.completion(sameLinePosition);
    expect(sameLine?.category).toBe("moduleArgumentLabel");
    expect(labels(sameLine)).toEqual(["value", "optional"]);
    expect(sameLine?.replacementRange).toEqual({ from: sameLinePosition, to: sameLinePosition });

    const unresolvedSource = source.replace("instance Use = M(\n", "instance Use = Other(\n");
    const unresolvedSession = createNuiLanguageSession(unresolvedSource);
    const unresolvedPosition = unresolvedSource.indexOf("instance Use = Other(\n") + "instance Use = Other(\n".length;
    const unresolved = unresolvedSession.completion(unresolvedPosition);

    expect(unresolved?.category).toBe("moduleArgumentLabel");
    expect(labels(unresolved)).not.toContain("value");
    expect(labels(unresolved)).not.toContain("optional");

    const unresolvedSameLinePosition = unresolvedSource.indexOf("instance Use = Other(") + "instance Use = Other(".length;
    const unresolvedSameLine = unresolvedSession.completion(unresolvedSameLinePosition);
    expect(unresolvedSameLine?.category).toBe("moduleArgumentLabel");
    expect(labels(unresolvedSameLine)).not.toContain("value");
    expect(labels(unresolvedSameLine)).not.toContain("optional");
  });

  it("uses current-source Module parameters instead of stale last-good labels", () => {
    const lastGoodSource = [
      "nui 1",
      "module M(old: number) {",
      "}",
      "instance Use = M(old: 1)"
    ].join("\n");
    const liveSource = [
      "nui 1",
      "module M(new: number) {",
      "}",
      "instance Use = M(",
      "",
      ")"
    ].join("\n");
    const session = createNuiLanguageSession(lastGoodSource);
    session.replaceSource(liveSource);
    const position = liveSource.indexOf("\n\n") + 1;
    const result = session.completion(position);

    expect(result?.category).toBe("moduleArgumentLabel");
    expect(labels(result)).toEqual(["new"]);
    expect(labels(result)).not.toContain("old");
  });

  it("tracks current Module parameter additions and removals during tolerant recovery", () => {
    const lastGoodSource = [
      "nui 1",
      "module M(old: number) {",
      "}",
      "instance Use = M(old: 1)"
    ].join("\n");
    const cases = [
      { signature: "old: number, added: number", expected: ["old", "added"] },
      { signature: "removed: number", expected: ["removed"] },
      { signature: "", expected: [] }
    ];

    const session = createNuiLanguageSession(lastGoodSource);
    for (const { signature, expected } of cases) {
      const liveSource = [
        "nui 1",
        `module M(${signature}) {`,
        "}",
        "instance Use = M(",
        "",
        ")"
      ].join("\n");
      session.replaceSource(liveSource);
      const position = liveSource.indexOf("\n\n") + 1;
      const result = session.completion(position);

      expect(result?.category).toBe("moduleArgumentLabel");
      expect(labels(result)).toEqual(expected);
    }
  });

  it("returns typed scalar syntax candidates for numeric, boolean, string, and choice expressions", () => {
    const number = queryIncomplete("nui 1\nconst value: number = ");
    expect(labels(number)).toContain("abs");
    expect(labels(number)).toContain("pi");
    expect(number?.candidates.some((candidate) => candidate.kind === "builtin")).toBe(true);

    const boolean = queryIncomplete("nui 1\nconst value: boolean = ");
    expect(labels(boolean)).toEqual(expect.arrayContaining(["true", "false"]));
    expect(labels(boolean)).not.toContain("0");

    const string = queryIncomplete("nui 1\nconst value: string = ");
    expect(labels(string)).toContain('""');

    const choice = queryIncomplete("nui 1\nconst value: choice(left, right) = ");
    expect(labels(choice)).toEqual(expect.arrayContaining(["left", "right"]));
  });

  it("offers pi in a numeric construction field and Module scalar argument", () => {
    const construction = exactQuery(
      "nui 1\npoint P = coordinate(x: , y: 0)",
      "coordinate(x: ",
      "coordinate(x: ".length
    );
    expect(construction?.category).toBe("typedInitializer");
    expect(labels(construction)).toContain("pi");
    expect(construction?.candidates.find((candidate) => candidate.label === "pi")).toMatchObject({ kind: "literal" });

    const module = exactQuery(
      "nui 1\nmodule M(value: number) {\n}\ninstance Use = M(value: )",
      "instance Use = M(value: ",
      "instance Use = M(value: ".length
    );
    expect(module?.category).toBe("moduleArgumentValue");
    expect(labels(module)).toContain("pi");
    expect(module?.candidates.find((candidate) => candidate.label === "pi")).toMatchObject({ kind: "literal" });
  });

  it("replaces the complete bare identifier in a typed initializer", () => {
    const source = "nui 1\nconst width: number = 10\nconst value: number = width";
    const result = exactQuery(source, "= width");
    expect(result?.category).toBe("typedInitializer");
    expect(labels(result)).toContain("width");
    expect(result && source.slice(result.replacementRange.from, result.replacementRange.to)).toBe("width");
    expect(result?.candidates.find((candidate) => candidate.label === "width")?.kind).toBe("binding");
  });

  it("returns typed builtins, numeric operators, and array/list references without filtering or truncation", () => {
    const points = Array.from({ length: 12 }, (_, index) => `point P${index} = coordinate(x: ${index}, y: 0)`);
    const source = ["nui 1", ...points, "line L = segment(start: P0, end: P1)"].join("\n");
    const result = exactQuery(source, "start: P0");
    expect(result?.category).toBe("parameter");
    expect(labels(result).filter((label) => /^P\d+$/.test(label))).toHaveLength(12);
    expect(labels(result)).toContain("P11");
    expect(result?.candidates.some((candidate) => candidate.kind === "operator")).toBe(false);

    const listSource = [
      "nui 1",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "line B = segment(start: (0, 0), end: (20, 0))",
      "line L = offset(sources: [A], distance: 1, side: @left)"
    ].join("\n");
    const list = exactQuery(listSource, "[A");
    expect(list?.category).toBe("parameter");
    expect(labels(list)).toContain("A");
    expect(list?.replacementRange.from).toBe(listSource.indexOf("[A") + 1);
  });

  it("uses source geometry semantics for bare references and member properties without runtime evaluation", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "line AB = segment(start: A, end: A)",
      "const value: number = AB.length"
    ].join("\n");
    const reference = exactQuery(source, "= AB");
    expect(reference?.category).toBe("typedInitializer");
    const property = exactQuery(source, "AB.le");
    expect(property?.category).toBe("elementParameter");
    expect(labels(property)).toContain("length");
    expect(property && source.slice(property.replacementRange.from, property.replacementRange.to)).toBe("le");
    expect(property?.replacementRange.from).toBe(source.indexOf("AB.le") + "AB.".length);
  });

  it("exposes collection length only for resolved collection values", () => {
    const source = [
      "nui 1",
      "const items: number[] = [1, 2]",
      "const count: number = items.",
      "module M(values: string[]) {",
      "  const local: number = values.length",
      "}",
      "instance Use = M(values: items)"
    ].join("\n");
    expect(labels(exactQuery(source, "items.", "items.".length))).toContain("length");

    const moduleSource = [
      "nui 1",
      "module M(values: number[]) {",
      "  const count: number = values.le",
      "}",
      "const items: number[] = [1]",
      "instance Use = M(values: items)"
    ].join("\n");
    expect(labels(exactQuery(moduleSource, "values.le", "values.le".length))).toContain("length");
  });

  it("offers only exactly assignable choice geometry properties", () => {
    const source = [
      "nui 1",
      "arc A = arc(center: (0, 0), radius: 10, start: 0, end: 90, direction: @clockwise)",
      "const direction: choice(counterclockwise, clockwise) = A."
    ].join("\n");
    const property = exactQuery(source, "A.");
    expect(property?.category).toBe("elementParameter");
    expect(labels(property)).toEqual(["direction"]);

    const wrongType = source.replace("choice(counterclockwise, clockwise)", "choice(left, right)");
    expect(labels(exactQuery(wrongType, "A."))).toEqual([]);
  });

  it("uses the same typed choice-property lane for another schema choice", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "point D = between(start: A, end: B, ratio: 0.5)",
      "const mode: choice(distance, ratio) = D."
    ].join("\n");
    const result = exactQuery(source, "D.");
    expect(result?.category).toBe("elementParameter");
    expect(labels(result)).toEqual(["placementMode"]);
  });

  it("completes qualified members in the ordinary CAD namespace", () => {
    const source = [
      "nui 1",
      "group 前身頃 {",
      "  point か = coordinate(x: 0, y: 0)",
      "}",
      "point 使用 = offset(from: 前身頃::か, dx: 0, dy: 0)"
    ].join("\n");
    const result = exactQuery(source, "前身頃::か");
    expect(result?.category).toBe("moduleQualifiedMember");
    expect(labels(result)).toContain("か");
    expect(result && source.slice(result.replacementRange.from, result.replacementRange.to)).toBe("か");
    expect(result?.replacementRange.from).toBe(source.indexOf("前身頃::か") + "前身頃::".length);
  });

  it("filters ordinary CAD qualified members by the point reference parameter kind", () => {
    const source = [
      "nui 1",
      "group G {",
      "  point P = coordinate(x: 0, y: 0)",
      "  line L = segment(start: P, end: P)",
      "}",
      "point X = offset(from: G::, dx: 0, dy: 0)"
    ].join("\n");
    const result = exactQuery(source, "G::", "G::".length);
    expect(result?.context).toMatchObject({ expectedGeometryKind: "point" });
    expect(labels(result)).toEqual(["P"]);
  });

  it("filters ordinary CAD qualified members by the line reference parameter kind", () => {
    const source = [
      "nui 1",
      "group G {",
      "  point P = coordinate(x: 0, y: 0)",
      "  line L = segment(start: P, end: P)",
      "}",
      "point X = intersection(line1: G::, line2: G::, index: 0, extensions: false)"
    ].join("\n");
    const result = exactQuery(source, "G::", "G::".length);
    expect(result?.context).toMatchObject({ expectedGeometryKind: "lineReference" });
    expect(labels(result)).toEqual(["L"]);
  });

  it("filters materialized source candidates by the declaration interface", () => {
    const source = [
      "nui 1",
      "point P = coordinate(x: 0, y: 0)",
      "line L = segment(start: P, end: P)",
      "curve C = bezier(start: P, end: P)",
      "path Broad = from(source: L)",
      "line Strict = from(source: L)"
    ].join("\n");
    const broad = exactQuery(source, "path Broad = from(source: ", "path Broad = from(source: ".length);
    const strict = exactQuery(source, "line Strict = from(source: ", "line Strict = from(source: ".length);
    expect(broad?.context).toMatchObject({ parameter: { definition: { valueType: { kind: "path" } } } });
    expect(labels(broad)).toEqual(expect.arrayContaining(["L", "C"]));
    expect(labels(broad)).not.toContain("P");
    expect(strict?.context).toMatchObject({ parameter: { definition: { valueType: { kind: "line" } } } });
    expect(labels(strict)).toContain("L");
    expect(labels(strict)).not.toContain("C");
    expect(labels(strict)).not.toContain("Broad");
  });

  it("uses the canonical typed-scalar geometry property vocabulary", () => {
    const source = [
      "nui 1",
      "arc Arc = arc(center: (0, 0), radius: 10, start: 0, end: 90)",
      "const value: number = Arc.ra"
    ].join("\n");
    const result = exactQuery(source, "Arc.ra");
    expect(result?.category).toBe("elementParameter");
    expect(labels(result)).toEqual(expect.arrayContaining(["radius", "startPoint.x", "centerPoint.x"]));
    expect(result && source.slice(result.replacementRange.from, result.replacementRange.to)).toBe("ra");
  });

  it("completes the canonical intermediate Bezier handle properties for proven indexes", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 20, y: 0)",
      "point C = coordinate(x: 10, y: 10)",
      "curve Curve = bezier(start: A, end: B, startAngle: 0, startLength: 5, endAngle: 180, endLength: 5, intermediates: [knot(point: C, angle: 45, incoming: 5, outgoing: 5)])",
      "const value: number = Curve.intermediatePoints[1].incomingHandle"
    ].join("\n");
    const result = exactQuery(source, "Curve.intermediatePoints[1].incomingHandle");
    expect(labels(result)).toEqual(expect.arrayContaining([
      "intermediatePoints[1].incomingHandleAngleDeg",
      "intermediatePoints[1].incomingHandleLength"
    ]));
    expect(labels(result)).not.toContain("intermediatePoints[2].x");
  });

  it("returns choice literals for typed value expressions", () => {
    const choiceSource = "nui 1\nline L = offset(sources: [A], distance: 1, side: @le)";
    const choicePosition = choiceSource.indexOf("side: @le") + "side: @le".length;
    const choice = queryIncomplete(choiceSource, choicePosition);
    expect(choice?.category).toBe("parameter");
    expect(labels(choice)).toEqual(expect.arrayContaining(["left", "right"]));
  });

  it("returns template-hole scalar expressions and maps multiline ranges back to physical source", () => {
    const source = [
      "nui 1",
      "const width: number = 10",
      "text Label = label(text: \"width=${width}\", anchor: (0, 0))"
    ].join("\n");
    const template = exactQuery(source, "${width");
    expect(template?.category).toBe("templateHole");
    expect(labels(template)).toContain("width");
    expect(template && source.slice(template.replacementRange.from, template.replacementRange.to)).toBe("width");

    const multiline = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point P = offset(",
      "  from: A",
      "  d",
      ")"
    ].join("\n");
    const position = multiline.indexOf("\n  d") + "\n  d".length;
    const result = queryIncomplete(multiline, position);
    expect(result?.category).toBe("argument");
    expect(result && multiline.slice(result.replacementRange.from, result.replacementRange.to)).toBe("d");
    expect(result?.replacementRange.from).toBe(position - 1);
  });

  it("preserves a specific Module template-hole context inside an enclosing construction call", () => {
    const source = [
      "nui 1",
      "const outer: number = 10",
      "module M(width: number, caption: string) {",
      "  const local: number = 1",
      "  text Label = label(text: \"width=${width}\", anchor: (0, 0))",
      "  text Local = label(text: \"local=${loc}\", anchor: (0, 0))",
      "}"
    ].join("\n");
    const position = source.indexOf("${width}") + 2;
    const result = exactQuery(source, "${width}", 2);

    expect(result?.category).toBe("templateHole");
    expect(result?.candidates.map((candidate) => candidate.label)).toEqual(expect.arrayContaining(["width", "local"]));
    expect(result?.candidates.map((candidate) => candidate.label)).not.toContain("outer");
    expect(result?.replacementRange).toEqual({ from: position, to: position });

    const partialPosition = source.indexOf("${loc}") + "${loc".length;
    const partial = exactQuery(source, "${loc}", "${loc".length);
    expect(partial?.category).toBe("templateHole");
    expect(partial?.candidates.map((candidate) => candidate.label)).toEqual(expect.arrayContaining(["local"]));
    expect(partial?.candidates.map((candidate) => candidate.label)).not.toContain("outer");
    expect(partial?.replacementRange).toEqual({ from: partialPosition - 3, to: partialPosition });
  });

  it("supports Module callee, argument labels, typed filtering, geometry interfaces, and qualified members", () => {
    const source = [
      "nui 1",
      "point P = coordinate(x: 0, y: 0)",
      "line L = segment(start: P, end: P)",
      "module Producer() {",
      "  export point Public = coordinate(x: 0, y: 0)",
      "}",
      "module Strict(input: line, width: number) {",
      "}",
      "module Broad(input: path, width: number, optional: number = 0) {",
      "}",
      "instance Source = Producer()",
      "instance Use = Strict(input: )",
      "instance Call = Broad(input: L, )"
    ].join("\n");

    const calleeSource = source.replace("instance Call = Broad(input: L,", "instance Call = Br");
    const callee = exactQuery(calleeSource, "= Br", "= Br".length);
    expect(callee?.category).toBe("moduleCallee");
    expect(labels(callee)).toContain("Broad");

    const argument = exactQuery(source, "Broad(input: L, ", "Broad(input: L, ".length);
    expect(argument?.category).toBe("moduleArgumentLabel");
    expect(labels(argument)).toContain("width");

    const lineArgument = exactQuery(source, "instance Use = Strict(input: ");
    expect(lineArgument?.category).toBe("moduleArgumentValue");
    expect(labels(lineArgument)).toContain("L");
    expect(labels(lineArgument)).not.toContain("P");

    const qualifiedSource = source.replace("instance Call = Broad(input: L, )", "point X = offset(from: Source::Public, dx: 1, dy: 0)");
    const qualified = exactQuery(qualifiedSource, "Source::", "Source::".length);
    expect(qualified?.category).toBe("moduleQualifiedMember");
    expect(labels(qualified)).toEqual(["Public"]);
    expect(qualified?.replacementRange.from).toBe(qualifiedSource.indexOf("Source::") + "Source::".length);
  });

  it("completes visible nominal record types, values, constructors, and fields", () => {
    const source = [
      "nui 1",
      "record Pair(x: number, label: string)",
      "record Other(x: number, label: string)",
      'const settings: Pair = Pair(x: 3, label: "root")',
      'const otherValue: Other = Other(x: 4, label: "other")',
      'const pending: Pair = Pair(x: 1, label: "pending")',
      'const alias: Pair = settings',
      "const field: number = settings.x"
    ].join("\n");

    const type = exactQuery(source, "const pending: Pair", "const pending: Pa".length);
    expect(type?.category).toBe("declaredType");
    expect(labels(type)).toEqual(expect.arrayContaining(["Pair", "Pair[]", "Other", "Other[]"]));

    const whole = exactQuery(source, "const pending: Pair = Pair", "const pending: Pair = ".length);
    expect(whole?.category).toBe("recordInitializer");
    expect(labels(whole)).toEqual(expect.arrayContaining(["settings", "Pair"]));
    expect(labels(whole)).not.toContain("otherValue");

    const value = exactQuery(source, "const alias: Pair = settings", "const alias: Pair = ".length);
    expect(value?.category).toBe("recordInitializer");
    expect(labels(value)).toEqual(expect.arrayContaining(["settings", "pending"]));
    expect(labels(value)).not.toContain("otherValue");

    const fields = exactQuery(source, 'const pending: Pair = Pair(x: 1, label: "pending")', "const pending: Pair = Pair(x: 1, ".length);
    expect(fields?.category).toBe("recordInitializer");
    expect(labels(fields)).toEqual(["label"]);
    expect(fields?.candidates[0]?.kind).toBe("argumentName");

    const property = exactQuery(source, "settings.x");
    expect(property?.category).toBe("elementParameter");
    expect(labels(property)).toEqual(["x", "label"]);
  });

  it("keeps optional member completion on the existing member-property path", () => {
    const source = [
      "nui 1",
      "const values: number[]? = [1, 2]",
      "const count: number? = values?.le"
    ].join("\n");
    const property = exactQuery(source, "values?.le");

    expect(property?.category).toBe("elementParameter");
    expect(labels(property)).toEqual(["length"]);
    expect(property?.replacementRange).toEqual({
      from: source.indexOf("values?.") + "values?.".length,
      to: source.indexOf("values?.le") + "values?.le".length
    });
  });

  it("completes Module record parameters, guarded optional records, inline constructors, and exports", () => {
    const source = [
      "nui 1",
      "record Pair(x: number, label: string)",
      'const input: Pair = Pair(x: 1, label: "root")',
      "module Inner(input: Pair, optional: Pair?) {",
      "  const copy: Pair = input",
      "  const member: number = input.x",
      "  const guarded: Pair = optional ?? Pair(x: 0, label: \"fallback\")",
      "  const guardedField: number = optional?.x ?? 0",
      '  export const output: Pair = copy',
      "}",
      'instance Use = Inner(input: Pair(x: 5, label: "inline"))',
      "const exportedField: number = Use::output.x"
    ].join("\n");

    const bodyValue = exactQuery(source, "const copy: Pair = input", "const copy: Pair = ".length);
    expect(bodyValue?.category).toBe("recordInitializer");
    expect(labels(bodyValue)).toEqual(expect.arrayContaining(["input", "Pair"]));

    const bodyField = exactQuery(source, "input.x");
    expect(bodyField?.category).toBe("elementParameter");
    expect(labels(bodyField)).toEqual(["x", "label"]);

    const optionalValue = exactQuery(source, "const guarded: Pair = optional", "const guarded: Pair = ".length);
    expect(labels(optionalValue)).toContain("optional");
    const optionalField = exactQuery(source, "optional?.x");
    expect(labels(optionalField)).toEqual(["x", "label"]);

    const inlineFields = exactQuery(source, 'input: Pair(x: 5, label: "inline")', "input: Pair(x: 5, ".length);
    expect(inlineFields?.category).toBe("moduleArgumentValue");
    expect(labels(inlineFields)).toEqual(["label"]);

    const exportedField = exactQuery(source, "Use::output.x");
    expect(exportedField?.category).toBe("elementParameter");
    expect(labels(exportedField)).toEqual(["x", "label"]);
  });

  it("completes optional record fields through the general optional-member path", () => {
    const source = [
      "nui 1",
      "record Pair(x: number, label: string)",
      'const root: Pair = Pair(x: 1, label: "root")',
      "module Inner(required: Pair, optional: Pair?) {",
      "  const guarded: number = optional?.x ?? 0",
      "  const requiredField: number = required.x",
      "  export const output: Pair = required",
      "}",
      "const rootField: number = root.x",
      "instance Use = Inner(required: root)",
      "const qualifiedField: number = Use::output.x"
    ].join("\n");

    const unguardedSource = [
      "nui 1",
      "record Pair(x: number, label: string)",
      "module Inner(optional: Pair?) {",
      "  const unguarded: number = optional?.x ?? 0",
      "}",
      "instance Use = Inner()"
    ].join("\n");
    const unguarded = exactQuery(unguardedSource, "const unguarded: number = optional?.x", "const unguarded: number = optional?.".length);
    expect(unguarded?.category).toBe("elementParameter");
    expect(labels(unguarded)).toEqual(["x", "label"]);

    const guarded = exactQuery(source, "const guarded: number = optional?.x", "const guarded: number = optional?.".length);
    expect(labels(guarded)).toEqual(["x", "label"]);

    const required = exactQuery(source, "const requiredField: number = required.x", "const requiredField: number = required.".length);
    expect(labels(required)).toEqual(["x", "label"]);

    const root = exactQuery(source, "const rootField: number = root.x", "const rootField: number = root.".length);
    expect(labels(root)).toEqual(["x", "label"]);

    const qualified = exactQuery(source, "Use::output.x");
    expect(labels(qualified)).toEqual(["x", "label"]);
  });

  it("completes only compatible whole-record Module exports in a record declaration", () => {
    const source = [
      "nui 1",
      "record Pair(x: number, label: string)",
      "record Other(x: number, label: string)",
      "module Inner(input: Pair) {",
      "  export const output: Pair = input",
      '  export const wrong: Other = Other(x: 2, label: "other")',
      "}",
      'instance Use = Inner(input: Pair(x: 5, label: "inline"))',
      "const copy: Pair = Use::output"
    ].join("\n");

    const qualifiedRecord = exactQuery(source, "const copy: Pair = Use::output", "const copy: Pair = Use::".length);
    expect(qualifiedRecord?.category).toBe("moduleQualifiedMember");
    expect(labels(qualifiedRecord)).toEqual(["output"]);
    expect(qualifiedRecord?.candidates[0]?.kind).toBe("record");
  });

  it("offers same-name record shorthand only for exact nominal matches", () => {
    const compatible = [
      "nui 1",
      "record Pair(x: number)",
      "const input: Pair = Pair(x: 1)",
      "module Inner(input: Pair) {",
      "}",
      "instance Use = Inner()"
    ].join("\n");
    const compatibleResult = exactQuery(compatible, "Inner()", "Inner(".length);
    expect(compatibleResult?.category).toBe("moduleArgumentLabel");
    expect(compatibleResult?.candidates).toEqual([
      expect.objectContaining({ kind: "literal", label: "input", identity: "module-argument-shorthand:completion-test:3:0" }),
      { kind: "argumentName", label: "input" }
    ]);

    const incompatible = [
      "nui 1",
      "record Pair(x: number)",
      "record Other(x: number)",
      "const input: Other = Other(x: 1)",
      "module Inner(input: Pair) {",
      "}",
      "instance Use = Inner()"
    ].join("\n");
    const incompatibleResult = exactQuery(incompatible, "Inner()", "Inner(".length);
    expect(incompatibleResult?.category).toBe("moduleArgumentLabel");
    expect(labels(incompatibleResult)).toEqual(["input"]);
  });

  it("supports Japanese source identifiers and fails closed for stale semantic snapshots", () => {
    const source = [
      "nui 1",
      "point 前身頃 = coordinate(x: 0, y: 0)",
      "line 身頃線 = segment(start: 前身頃, end: 前身頃)",
      "point 後身頃 = offset(from: 前身頃, dx: 1, dy: 0)"
    ].join("\n");
    const japanese = exactQuery(source, "from: 前身頃");
    expect(labels(japanese)).toContain("前身頃");

    const oldSource = "nui 1\nconst old: number = 1\nconst value: number = old";
    const oldCompiled = compileWithIds(oldSource, 3);
    const liveSource = "nui 1\nconst renamed: number = 1\nconst value: number = ren";
    const stale = queryDslCompletion({
      source: { normalizedSource: liveSource, sourceRevision: 4 },
      position: liveSource.length,
      semantic: { sourceRevision: 3, compiled: oldCompiled }
    });
    expect(stale?.category).toBe("typedInitializer");
    expect(labels(stale)).not.toContain("old");
    expect(stale?.candidates.some((candidate) => candidate.kind === "binding")).toBe(false);

    const syntax = queryIncomplete("nui 1\nconst value: number = ");
    expect(labels(syntax)).toContain("abs");
  });

  it("returns null for unsupported CRLF input while keeping absolute LF ranges host-neutral", () => {
    expect(queryDslCompletion({
      source: { normalizedSource: "nui 1\r\npoi", sourceRevision: 1 },
      position: 9
    })).toBeNull();
  });
});

describe("queryDslModulePreviewParameterValueCompletion", () => {
  const previewQuery = (
    source: string,
    value: string,
    caller: { statementIndex: number; scopeId: string; sourceOrderIndex: number },
    parameterTypeOverride?: "point" | "line" | "path" | "number" | "boolean" | "choice"
  ) => {
    const sourceRevision = 12;
    const compiled = compileWithIds(source, sourceRevision);
    const definition = compiled.moduleSemanticAnalysis!.definitions.find((candidate) => candidate.name === "Preview")!;
    const parameter = definition.parameters[0]!;
    const type = parameterTypeOverride
      ? parameterTypeOverride === "choice"
        ? { kind: "choice" as const, options: ["left", "right"] }
        : { kind: parameterTypeOverride as "point" | "line" | "path" | "number" | "boolean" }
      : parameter.type;
    return queryDslModulePreviewParameterValueCompletion({
      source: { normalizedSource: source, sourceRevision },
      semantic: { sourceRevision, compiled },
      target: {
        definitionStatementId: definition.statementId,
        definitionStatementIndex: definition.statementIndex
      },
      parameter: {
        definitionStatementId: parameter.definitionStatementId,
        parameterIndex: parameter.parameterIndex,
        type,
        recordTypeIdentity: parameter.recordTypeIdentity
      },
      caller,
      value,
      selectionStart: value.length,
      selectionEnd: value.length
    });
  };

  it("returns exact caller-scope point candidates and uses bare insertion text", () => {
    const source = [
      "nui 1",
      "point R = coordinate(x: 0, y: 0)",
      "line L = segment(start: R, end: R)",
      "group Hidden {",
      "  point Out = coordinate(x: 1, y: 1)",
      "}",
      "point Forward = coordinate(x: 2, y: 2)",
      "module Preview(input: point) {",
      "}"
    ].join("\n");
    const compiled = compileWithIds(source, 12);
    const rootCaller = {
      statementIndex: compiled.statements.length,
      scopeId: compiled.sourceLexicalNamespace!.scopeIndex.rootScopeId,
      sourceOrderIndex: compiled.statements.length
    };
    const result = previewQuery(source, "R", rootCaller);
    expect(result?.replacementRange).toEqual({ from: 0, to: 1 });
    expect(result?.candidates.map((candidate) => candidate.label)).toEqual([
      "R", "L.start", "L.end", "Forward"
    ]);
    expect(result?.candidates.find((candidate) => candidate.label === "R")?.insertionText).toBe("R");
    expect(result?.candidates.some((candidate) => candidate.label === "Out")).toBe(false);
  });

  it("anchors Preview Value references at the owning Module declaration site", () => {
    const source = [
      "nui 1",
      "point RootA = coordinate(x: 0, y: 0)",
      "point RootB = coordinate(x: 1, y: 0)",
      "module Preview(anchor: point, scale: number) {",
      "}",
      "point Forward = coordinate(x: 2, y: 0)"
    ].join("\n");
    const compiled = compileWithIds(source, 12);
    const definition = compiled.moduleSemanticAnalysis!.definitions.find((candidate) => candidate.name === "Preview")!;
    const caller = {
      statementIndex: definition.statementIndex,
      scopeId: definition.declarationScopeId,
      sourceOrderIndex: definition.statementIndex
    };
    const result = previewQuery(source, "R", caller);

    expect(result?.replacementRange).toEqual({ from: 0, to: 1 });
    expect(result?.candidates.map((candidate) => candidate.label)).toEqual(["RootA", "RootB", "Forward"]);
    expect(result?.candidates.some((candidate) => candidate.label === "Forward")).toBe(true);
  });

  it("applies caller order and existing line/path assignability", () => {
    const source = [
      "nui 1",
      "line L = segment(start: (0, 0), end: (10, 0))",
      "module Preview(input: path) {",
      "}"
    ].join("\n");
    const compiled = compileWithIds(source, 12);
    const caller = {
      statementIndex: compiled.statements.length,
      scopeId: compiled.sourceLexicalNamespace!.scopeIndex.rootScopeId,
      sourceOrderIndex: compiled.statements.length
    };
    const pathResult = previewQuery(source, "", caller);
    expect(pathResult?.candidates.map((candidate) => candidate.label)).toContain("L");

    const lineSource = source.replace("input: path", "input: line");
    const lineResult = previewQuery(lineSource, "", {
      ...caller,
      statementIndex: compiled.statements.length
    });
    expect(lineResult?.candidates.map((candidate) => candidate.label)).toContain("L");

    const forwardOnly = previewQuery(source, "", {
      ...caller,
      sourceOrderIndex: 1
    });
    expect(forwardOnly?.candidates.map((candidate) => candidate.label)).toContain("L");
  });

  it("reuses scalar boolean and choice candidates with language-owned ordering", () => {
    const source = [
      "nui 1",
      "const answer: boolean = true",
      "module Preview(flag: boolean) {",
      "}"
    ].join("\n");
    const compiled = compileWithIds(source, 12);
    const caller = {
      statementIndex: compiled.statements.length,
      scopeId: compiled.sourceLexicalNamespace!.scopeIndex.rootScopeId,
      sourceOrderIndex: compiled.statements.length
    };
    const booleanResult = previewQuery(source, "", caller);
    expect(booleanResult?.candidates.map((candidate) => candidate.label).slice(0, 2)).toEqual(["true", "false"]);
    expect(booleanResult?.candidates.map((candidate) => candidate.label)).toEqual(expect.arrayContaining(["isClose", "answer", "!"]));

    const choiceSource = source.replace("flag: boolean", "flag: choice(left, right)");
    const choiceResult = previewQuery(choiceSource, "", caller, "choice");
    expect(choiceResult?.candidates.map((candidate) => candidate.label)).toEqual(["left", "right"]);
  });

  it("returns a Value-local range for partial references in larger expressions", () => {
    const source = [
      "nui 1",
      "const width: number = 10",
      "module Preview(input: number) {",
      "}"
    ].join("\n");
    const compiled = compileWithIds(source, 12);
    const caller = {
      statementIndex: compiled.statements.length,
      scopeId: compiled.sourceLexicalNamespace!.scopeIndex.rootScopeId,
      sourceOrderIndex: compiled.statements.length
    };
    const value = "1 + wid";
    const result = previewQuery(source, value, caller);
    expect(result?.replacementRange).toEqual({ from: 4, to: 7 });
    expect(result?.candidates.find((candidate) => candidate.label === "width")?.insertionText).toBe("width");
  });
});
