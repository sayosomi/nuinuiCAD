import { describe, expect, it } from "vitest";
import {
  compileDslDocument,
  createNuiLanguageSession,
  dslCompletionInsertionTextFor,
  parseDslSnapshot,
  parseDslAuthoredConstructionInputReference,
  queryDslCompletion,
  queryDslDefinition,
  queryDslReferences,
  serializeDocumentToDsl,
  type CompiledDslDocument
} from "@nuinuicad/nui-language";

const compile = (source: string, authored?: true): CompiledDslDocument => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 7 }, authored);
  return compileDslDocument(source, {
    preparsed: parsed,
    stagedRootScalarReferenceRoles: authored,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `say357:${index}`]))
  });
};

const errorCodes = (compiled: CompiledDslDocument) =>
  compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error").map((diagnostic) => diagnostic.code);

const elementByName = (compiled: CompiledDslDocument, name: string) => {
  const element = compiled.document?.elements.find((candidate) => candidate.name === name);
  if (!element) throw new Error(`missing element ${name}`);
  return element;
};

const targetFor = (compiled: CompiledDslDocument, elementName: string, parameterKey: string) => {
  const element = elementByName(compiled, elementName);
  return compiled.geometryInputTargetsByElementId?.get(element.id)?.get(parameterKey);
};

const completionLabels = (source: string, token: string, offset = token.length, authored?: true) => {
  return completionResult(source, token, offset, authored)?.candidates.map((candidate) => candidate.label) ?? [];
};

const completionResult = (source: string, token: string, offset = token.length, authored?: true) => {
  const compiled = compile(source, authored);
  const position = source.indexOf(token) + offset;
  return queryDslCompletion({
    source: { normalizedSource: source, sourceRevision: 7 },
    position,
    semantic: { sourceRevision: 7, compiled }
  });
};

const applyCompletion = (source: string, result: NonNullable<ReturnType<typeof completionResult>>, label: string) => {
  const candidate = result.candidates.find((entry) => entry.label === label);
  if (!candidate) throw new Error(`missing completion candidate ${label}`);
  const insertion = dslCompletionInsertionTextFor(candidate, result.category, result.replacementRange, source);
  return source.slice(0, result.replacementRange.from) + insertion + source.slice(result.replacementRange.to);
};

const compileAuthored = (source: string) => compile(source, true);
const authoredResult = (source: string, token: string, offset = token.length) => completionResult(source, token, offset, true);
const authoredLabels = (source: string, token: string, offset = token.length) => completionLabels(source, token, offset, true);

describe("numeric construction-input completion", () => {
  const source = [
    "nui 1",
    "line Guide = segment(start: (0, 0), end: (100, 0))",
    "point Lower = onLine(from: Guide#end, distance: 5)",
    "point Omitted = onLine(from: Guide#end, ratio: 0.5)",
    "const Chosen: number = Lower#input#distance",
    "const Ratio: number = Omitted#input#ratio",
    "point Next = onLine(from: Guide#end, distance: Lower#input#distance + 1)",
    "point Geo = offset(from: Lower#input#from, dx: 1, dy: 0)"
  ].join("\n");

  it("offers authored number inputs in numeric contexts without polluting geometry completions", () => {
    expect(authoredLabels(source, "Lower#input#distance", "Lower#".length)).toContain("input");
    const result = authoredResult(source, "Lower#input#distance", "Lower#input#".length);
    expect(result?.candidates.map(c => c.label)).toEqual(["distance"]);
    if (!result) throw new Error("Missing numeric input completion");
    const partial = source.replace("Lower#input#distance", "Lower#input#di");
    const partialResult = authoredResult(partial, "Lower#input#di");
    if (!partialResult) throw new Error("Missing partial numeric input completion");
    expect(applyCompletion(partial, partialResult, "distance")).toContain("const Chosen: number = Lower#input#distance");
    expect(authoredLabels(source, "Omitted#input#ratio", "Omitted#input#".length)).toEqual(["ratio"]);
    expect(authoredLabels(source, "Lower#input#from", "Lower#input#".length)).toEqual(["from"]);
  });

  it("offers indexed numeric inputs on visible generated owners", () => {
    const indexed = [
      "nui 1",
      "point Origin = coordinate(x: 0, y: 0)",
      "for i in range(min: 0, max: 1, step: 1) {",
      "  point Mark = offset(from: Origin, dx: i + 5, dy: 0)",
      "}",
      "point Result = coordinate(x: Mark[0]#input#dx, y: 0)"
    ].join("\n");
    const result = authoredResult(indexed, "Mark[0]#input#dx", "Mark[0]#input#".length);
    expect(result?.candidates.map(c => c.label)).toEqual(["dx", "dy"]);
  });
  it("offers nested branch and example inputs without exporting example declarations", () => {
    const source = [
      "nui 1",
      "if (true) {",
      "  point Branch = coordinate(x: 5, y: 0)",
      "  point Child = coordinate(x: Branch#input#x, y: 0)",
      "}",
      "example {",
      "  point Sample = coordinate(x: 6, y: 0)",
      "  point Trial = coordinate(x: Sample#input#x, y: 0)",
      "}",
      "point Formal = coordinate(x: 50, y: 0)"
    ].join("\n");
    for (const token of ["Branch#input#x", "Sample#input#x"]) {
      expect(authoredLabels(source, token, token.length - 1)).toEqual(["x", "y"]);
    }
    const outside = source + "\nconst Invalid: number = Sample#input#x";
    const token = "Sample#input#x";
    expect(authoredLabels(outside.replace("x: Sample#input#x", "x: 6"), token, token.length - 1)).toEqual([]);
    const formal = compileDslDocument(source, { sourcePurpose: "formal-output", stagedRootScalarReferenceRoles: true });
    expect(errorCodes(formal)).toEqual([]);
    expect(formal.document?.elements.map(element => element.name)).not.toContain("Trial");
    expect(formal.document?.elements.map(element => element.name)).toContain("Formal");
  });

  it("completes authored number inputs inside their declaring Module only", () => {
    const local = [
      "nui 1",
      "module M() {",
      "  point Origin = coordinate(x: 0, y: 0)",
      "  namespace G {",
      "    point Lower = offset(from: Origin, dx: 5, dy: 0)",
      "  }",
      "  const Pick: number = G::Lower#input#dx",
      "  point Result = coordinate(x: G::Lower#input#dy, y: Pick)",
      "  export { Result: Result }",
      "}",
      "instance I = M()",
      "const Outside: number = I.Result#input#x"
    ].join("\n");
    expect(authoredLabels(local, "G::Lower#input#dx", "G::Lower#".length)).toContain("input");
    expect(authoredLabels(local, "G::Lower#input#dy", "G::Lower#input#".length)).toEqual(["dx", "dy"]);
    const partial = local.replace("G::Lower#input#dx", "G::Lower#input#d");
    const result = authoredResult(partial, "G::Lower#input#d");
    if (!result) throw new Error("Missing Module numeric input completion");
    expect(applyCompletion(partial, result, "dx")).toBe(local);
    expect(authoredLabels(local, "I.Result#input#x", "I.Result#input#".length)).toEqual([]);
  });

  it.each(["Lower", "G::Lower"])("does not offer numeric input members through optional traversal of %s", (owner) => {
    const source = [
      "nui 1",
      "module M() {",
      "  line Guide = segment(start: (0, 0), end: (100, 0))",
      "  point Lower = onLine(from: Guide#end, distance: 5)",
      "  namespace G {",
      "    point Lower = onLine(from: Guide#end, distance: 7)",
      "  }",
      `  const Use: number = ${owner}?#input#d ?? 0`,
      "  point Pick = coordinate(x: Use, y: 0)",
      "  export { Pick: Pick }",
      "}",
      "instance I = M()"
    ].join("\n");
    expect(authoredLabels(source, `${owner}?#input#d`)).toEqual([]);
    expect(authoredLabels(source, `${owner}?#input#d`, owner.length + 2)).not.toContain("input");
    const optional = source.replace(`${owner}?#input#d`, `${owner}?#input#distance`);
    expect(errorCodes(compileAuthored(optional))).toContain("module-geometry-property-reference");
    const ordinary = source.replace(`${owner}?#input#d ?? 0`, `${owner}#input#distance + 1`);
    expect(errorCodes(compileAuthored(ordinary))).toEqual([]);
    expect(authoredLabels(ordinary, `${owner}#input#distance`, owner.length + 7)).toEqual(["distance"]);
  });

  it("completes and navigates same-frame inputs inside a Module", () => {
    const source = [
      "nui 1",
      "module M() {",
      "  for i in range(min: 1, max: 2, step: 1) {",
      "    namespace G {",
      "      point Lower = coordinate(x: i + 5, y: 0)",
      "    }",
      "    point Use = coordinate(x: G::Lower#input#x, y: 0)",
      "  }",
      "  point Anchor = coordinate(x: 0, y: 0)",
      "  export { Anchor: Anchor }",
      "}",
      "instance I = M()"
    ].join("\n");
    const compiled = compileAuthored(source);
    expect(errorCodes(compiled)).toEqual([]);
    const token = "G::Lower#input#x";
    expect(authoredLabels(source, token, token.length - 1)).toEqual(["x", "y"]);
    const definition = queryDslDefinition({
      source: { normalizedSource: source, sourceRevision: 7 },
      position: source.indexOf(token) + token.length - 1,
      semantic: { sourceRevision: 7, compiled }
    });
    const authoredKey = source.indexOf("x: i + 5");
    expect(definition?.declarationRange).toEqual({ from: authoredKey, to: authoredKey + 1 });
  });

  it("completes and navigates an indexed Module input without exposing private templates", () => {
    const source = [
      "nui 1",
      "module M() {",
      "  const Pick: number = 1",
      "  for i in range(min: 1, max: 2, step: 1) {",
      "    point Mark = coordinate(x: i + 5, y: 0)",
      "  }",
      "  point Anchor = coordinate(x: Mark[Pick]#input#x, y: 0)",
      "  export { Anchor: Anchor }",
      "}",
      "instance I = M()"
    ].join("\n");
    const compiled = compileAuthored(source);
    expect(errorCodes(compiled)).toEqual([]);
    const token = "Mark[Pick]#input#x";
    const result = authoredResult(source, token, token.length - 1);
    expect(result?.candidates.map(c => c.label)).toEqual(["x", "y"]);
    if (!result) throw new Error("Missing indexed Module input completion");
    expect(applyCompletion(source, result, "y")).toBe(source.replace(token, "Mark[Pick]#input#y"));
    const definition = queryDslDefinition({
      source: { normalizedSource: source, sourceRevision: 7 },
      position: source.indexOf(token) + token.length - 1,
      semantic: { sourceRevision: 7, compiled }
    });
    const authoredKey = source.indexOf("x: i + 5");
    expect(definition?.declarationRange).toEqual({ from: authoredKey, to: authoredKey + 1 });

    const privateToken = "I.Mark[0]#input#x";
    const outside = source + `\nconst Outside: number = ${privateToken}`;
    expect(errorCodes(compileAuthored(outside)).length).toBeGreaterThan(0);
    expect(authoredLabels(outside, privateToken, privateToken.length - 1)).toEqual([]);
    const badIndex = source.replace(token, 'Mark["no"]#input#x');
    expect(errorCodes(compileAuthored(badIndex))).toContain("module-collection-index-type");
    const unknown = source.replace(token, "Mark[Pick]#input#nope");
    expect(errorCodes(compileAuthored(unknown))).toContain("construction-input-unknown");
  });

  it("does not capture outer input metadata or invent parameters for Module interfaces", () => {
    const source = [
      "nui 1",
      "point Outer = coordinate(x: 5, y: 0)",
      "module M(P: point) {",
      "  const Bad: number = Outer#input#x",
      "  point Result = coordinate(x: P#input#x, y: 0)",
      "  export { Result: Result }",
      "}",
      "instance I = M(P: Outer)"
    ].join("\n");
    expect(authoredLabels(source, "Outer#input#x", "Outer#input#".length)).toEqual([]);
    expect(authoredLabels(source, "P#input#x", "P#input#".length)).toEqual([]);
  });

  it("uses the lexical owner of a qualified input and does not expose Module exports", () => {
    const qualified = [
      "nui 1",
      "point Origin = coordinate(x: 0, y: 0)",
      "namespace G {",
      "  point Lower = offset(from: Origin, dx: 5, dy: 0)",
      "}",
      "const Read: number = G::Lower#input#dx"
    ].join("\n");
    const result = authoredResult(qualified, "G::Lower#input#dx", "G::Lower#input#".length);
    expect(result?.candidates.map(c => c.label)).toEqual(["dx", "dy"]);
    if (!result) throw new Error("Missing qualified numeric input completion");
    const memberStart = qualified.indexOf("input#dx") + "input#".length;
    const memberRange = { from: memberStart, to: memberStart + "dx".length };
    expect(result.replacementRange).toEqual(memberRange);
    expect(applyCompletion(qualified, result, "dy")).toBe(qualified.replace("input#dx", "input#dy"));

    const inside = authoredResult(qualified, "G::Lower#input#dx", "G::Lower#input#d".length);
    expect(inside?.replacementRange).toEqual(memberRange);
    expect(inside?.candidates.map(candidate => candidate.label)).toEqual(["dx", "dy"]);
    if (!inside) throw new Error("Missing numeric member-prefix completion");
    expect(applyCompletion(qualified, inside, "dy")).toBe(qualified.replace("input#dx", "input#dy"));

    const exported = [
      "nui 1",
      "module M() {",
      "  point Private = coordinate(x: 5, y: 0)",
      "  export { Private: Private }",
      "}",
      "instance I = M()",
      "const Read: number = I.Private#input#x"
    ].join("\n");
    expect(authoredLabels(exported, "I.Private#input#x", "I.Private#input#".length)).toEqual([]);
  });

});

describe("numeric construction-input source navigation", () => {
  it.each([
    [
      [
        "point Origin = coordinate(x: 0, y: 0)",
        "namespace G {",
        "  point Mark = offset(from: Origin, dx: 5, dy: 0)",
        "}",
        "const Read: number = G::Mark#input#dx + 1"
      ],
      "G::Mark#input#dx"
    ],
    [
      [
        "point Origin = coordinate(x: 0, y: 0)",
        "point Mark = offset(",
        "  from: Origin,",
        "  dx: 5,",
        "  dy: 0",
        ")",
        "point Read = coordinate(",
        "  x: Mark#input#dx + 1,",
        "  y: 0",
        ")"
      ],
      "Mark#input#dx"
    ],
    [
      [
        "module Pattern(width: number) {",
        "  point Origin = coordinate(x: 0, y: 0)",
        "  point Mark = offset(from: Origin, dx: width * 2, dy: 0)",
        "  point Read = coordinate(x: Mark#input#dx, y: 0)",
        "  export { Read: Read }",
        "}",
        "instance I = Pattern(width: 5)"
      ],
      "Mark#input#dx"
    ],
    [
      [
        "point Origin = coordinate(x: 0, y: 0)",
        "for i in range(min: 0, max: 1, step: 1) {",
        "  point Mark = offset(from: Origin, dx: i + 5, dy: 0)",
        "}",
        "point Read = coordinate(x: Mark[0]#input#dx, y: 0)"
      ],
      "Mark[0]#input#dx"
    ]
  ])("jumps from the argument member to its authored key (%s)", (lines, token) => {
    const source = ["nui 1", ...lines].join("\n");
    const compiled = compileAuthored(source);
    expect(errorCodes(compiled)).toEqual([]);
    const referenceFrom = source.indexOf(token) + token.length - "dx".length;
    const declarationFrom = source.indexOf("dx: ");
    const query = { source: { normalizedSource: source, sourceRevision: 7 }, position: referenceFrom + 1, semantic: { sourceRevision: 7, compiled } };
    expect(queryDslDefinition(query)).toEqual({
      referenceRange: { from: referenceFrom, to: referenceFrom + 2 },
      declarationRange: { from: declarationFrom, to: declarationFrom + 2 }
    });
    expect(queryDslDefinition({ ...query, position: referenceFrom + 2 })).toEqual(queryDslDefinition(query));
    expect(queryDslDefinition({ ...query, source: { ...query.source, sourceRevision: 8 } })).toBeNull();
    expect(queryDslDefinition({ ...query, source: { ...query.source, normalizedSource: source.replace("dx: ", "dy: ") } })).toBeNull();
  });

  it("#2946 publishes every numeric input receiver in nonnumeric scalar properties",()=>{
    const source=["nui 1","namespace G {","point P=coordinate(x:7,y:0)","}",
      "line Loop=polyline(points:[(0,0),(10,0),(10,10)],closed:(G::P#input#x==7 && G::P#input#x>0))",
      'text Label=label(text:if(G::P#input#x==7){"yes"}else{"no"},anchor:(0,0),size:3)',
      "arc Turn=arc(center:(0,0),radius:5,start:0,end:90,direction:if(G::P#input#x==7){@counterclockwise}else{@clockwise})"].join("\n");
    const compiled=compileAuthored(source),snapshot={normalizedSource:source,sourceRevision:7};
    expect(errorCodes(compiled)).toEqual([]);
    const positions=[...source.matchAll(/G::P#input#x/g)].map(match=>match.index+"G::".length);
    expect(positions).toHaveLength(4);
    const references=queryDslReferences({source:snapshot,position:source.indexOf("point P")+7,semantic:{sourceRevision:7,sourceText:source,compiled}});
    expect(references?.referenceRanges).toEqual(positions.map(from=>({from,to:from+1})));
    for(const from of positions){
      expect(queryDslDefinition({source:snapshot,position:from,semantic:{sourceRevision:7,compiled}})?.declarationRange)
        .toEqual({from:source.indexOf("point P")+6,to:source.indexOf("point P")+7});
      const argument=from+"P#input#".length,owner=source.indexOf("x:7");
      expect(queryDslDefinition({source:snapshot,position:argument,semantic:{sourceRevision:7,compiled}})?.declarationRange).toEqual({from:owner,to:owner+1});
    }
  });

  it("does not navigate to an exported geometry's private input or an omitted input", () => {
    const source = [
      "nui 1",
      "module Pattern() {",
      "  point Private = coordinate(x: 5, y: 0)",
      "  export { Private: Private }",
      "}",
      "instance I = Pattern()",
      "line Guide = segment(start: (0, 0), end: (100, 0))",
      "point Lower = onLine(from: Guide#end, ratio: 0.5)",
      "const Leaked: number = I.Private#input#x",
      "const Omitted: number = Lower#input#distance"
    ].join("\n");
    const compiled = compileAuthored(source);
    for (const member of ["input#x", "input#distance"]) {
      expect(queryDslDefinition({
        source: { normalizedSource: source, sourceRevision: 7 },
        position: source.indexOf(member) + "input#".length,
        semantic: { sourceRevision: 7, compiled }
      })).toBeNull();
    }
  });
});

describe("SAY-357 construction-input references", () => {
  it("parses input as a member after an optional generated occurrence", () => {
    expect(parseDslAuthoredConstructionInputReference("B[0]#input#from")).toMatchObject({
      pathText: "B",
      occurrenceIndex: "0",
      property: "input.from",
      postfix: [{ kind: "index" }, { kind: "geometry", name: "input" }, { kind: "geometry", name: "from" }]
    });
  });

  it("lowers a direct point alias and preserves the authored source spelling", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = offset(from: A, dx: 1, dy: 0)",
      "point C = offset(from: B#input#from, dx: 2, dy: 0)"
    ].join("\n");
    const compiled = compileAuthored(source);
    const target = targetFor(compiled, "C", "fromPoint");

    expect(errorCodes(compiled)).toEqual([]);
    expect(target).toMatchObject({
      kind: "drawable",
      elementId: elementByName(compiled, "A").id,
      geometryType: "point",
      stagePath: ["final"],
      sourceText: "B#input#from"
    });
    expect(serializeDocumentToDsl(compiled.document!, 1)).toContain("from: B#input#from");
  });

  it("keeps strict line and broad path input interfaces distinct", () => {
    const source = [
      "nui 1",
      "line L = segment(start: (0, 0), end: (10, 0))",
      "line B = from(source: L)",
      "path P = from(source: L)",
      "line C = from(source: B#input#source)",
      "path Q = from(source: P#input#source)"
    ].join("\n");
    const compiled = compileAuthored(source);

    expect(errorCodes(compiled)).toEqual([]);
    expect(targetFor(compiled, "C", "source")).toMatchObject({
      kind: "drawable",
      elementId: elementByName(compiled, "L").id,
      geometryType: "line",
      sourceText: "B#input#source"
    });
    expect(targetFor(compiled, "Q", "source")).toMatchObject({
      kind: "drawable",
      elementId: elementByName(compiled, "L").id,
      geometryType: "path",
      sourceText: "P#input#source"
    });
  });

  it("rejects incomplete, unknown, scalar, and invalid input dependencies with focused diagnostics", () => {
    const cases = [
      ["A#input", "module-incomplete-construction-input"],
      ["A#input#nope", "module-unknown-construction-input"],
      ["A#input#x", "module-unsupported-construction-input"]
    ] as const;
    for (const [reference, code] of cases) {
      const source = [
        "nui 1",
        "point A = coordinate(x: 0, y: 0)",
        `point C = offset(from: ${reference}, dx: 1, dy: 0)`
      ].join("\n");
      const compiled = compileAuthored(source);
      const diagnostic = compiled.diagnostics.find((candidate) => candidate.code === code);
      expect(diagnostic, `${reference} should report ${code}`).toBeDefined();
      const memberName = reference === "A#input" ? "input" : reference.slice(reference.lastIndexOf("#") + 1);
      expect(diagnostic?.physicalSpan?.segments[0]).toMatchObject({
        from: source.indexOf(memberName, source.indexOf(reference))
      });
    }

    const invalid = compileAuthored([
      "nui 1",
      "point B = offset(from: Missing, dx: 1, dy: 0)",
      "point C = offset(from: B#input#from, dx: 1, dy: 0)"
    ].join("\n"));
    expect(errorCodes(invalid)).toContain("module-invalid-construction-input");
  });

  it("retains stage, immutable-value, inline-coordinate, and transformation semantics", () => {
    const source = [
      "nui 1",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "move A(from: (0, 0), to: (10, 0))",
      "const A_moved: line = A",
      "line B = from(source: A_moved)",
      "reverse B ()",
      "line C = from(source: B#input#source)",
      "const Value: point = coordinate(x: 5, y: 5)",
      "point V = offset(from: Value, dx: 1, dy: 0)",
      "point W = offset(from: V#input#from, dx: 1, dy: 0)",
      "line InlineLine = segment(start: (2, 3), end: (4, 3))",
      "point InlineConsumer = offset(from: InlineLine#input#start, dx: 1, dy: 0)"
    ].join("\n");
    const compiled = compileAuthored(source);

    expect(errorCodes(compiled)).toEqual([]);
    expect(targetFor(compiled, "C", "source")).toMatchObject({
      kind: "geometryValue",
      occurrence: { sourceStatementId: compiled.statements.findIndex(statement => statement.kind === "typedDeclaration" && statement.name === "A_moved") >= 0
        ? "say357:3" : "missing", instancePath: [] },
      geometryType: "line",
      sourceText: "B#input#source"
    });
    expect(targetFor(compiled, "W", "fromPoint")).toMatchObject({
      kind: "geometryValue",
      geometryType: "point",
      sourceText: "V#input#from"
    });
    expect(targetFor(compiled, "InlineConsumer", "fromPoint")).toMatchObject({
      kind: "coordinate",
      geometryType: "point",
      sourceText: "InlineLine#input#start"
    });
  });

  it("supports generated occurrence owners and schedules input cycles in the canonical graph", () => {
    const generated = compileAuthored([
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "for i in range(min: 0, max: 1, step: 1) {",
      "  point B = offset(from: A, dx: 1, dy: 0)",
      "}",
      "point C = offset(from: B[0]#input#from, dx: 2, dy: 0)"
    ].join("\n"));
    expect(errorCodes(generated)).toEqual([]);
    expect(targetFor(generated, "C", "fromPoint")).toMatchObject({
      kind: "drawable",
      elementId: elementByName(generated, "A").id,
      geometryType: "point",
      sourceText: "B[0]#input#from"
    });

    const cycle = compileAuthored([
      "nui 1",
      "point A = offset(from: B#input#from, dx: 1, dy: 0)",
      "point B = offset(from: C, dx: 1, dy: 0)",
      "point C = offset(from: A, dx: 1, dy: 0)"
    ].join("\n"));
    expect(errorCodes(cycle)).toContain("dependency-cycle");
  });

  it("reserves input as a transformation stage and keeps Module inputs private", () => {
    const reserved = compileAuthored([
      "nui 1",
      "line A = segment(start: (0, 0), end: (1, 0))",
      "move A(from: (0, 0), to: (1, 0))",
      "reverse A as input()"
    ].join("\n"));
    expect(errorCodes(reserved)).toContain("malformed-transformation-target");

    const privateInput = compileAuthored([
      "nui 1",
      "module M() {",
      "  point P = coordinate(x: 0, y: 0)",
      "  line L = segment(start: P, end: (10, 0))",
      "  export { L: L }",
      "}",
      "instance I = M()",
      "point Root = offset(from: I.L#input#start, dx: 1, dy: 0)"
    ].join("\n"));
    // Member receivers cannot enter the lexical construction-input grammar.
    expect(errorCodes(privateInput)).toEqual(["invalid-source-reference"]);
    expect(privateInput.document).toBeNull();

    const localInput = compileAuthored([
      "nui 1",
      "module M() {",
      "  point A = coordinate(x: 0, y: 0)",
      "  point B = offset(from: A, dx: 1, dy: 0)",
      "  point C = offset(from: B#input#from, dx: 2, dy: 0)",
      "}"
    ].join("\n"));
    expect(errorCodes(localInput)).not.toContain("module-construction-input-inaccessible");
    const localBody = localInput.moduleSemanticAnalysis?.definitions[0].bodyStatements.find((statement) => statement.statementIndex === 4);
    expect(localBody?.geometryReferences[0]?.reference).toMatchObject({
      resolution: "resolved",
      target: {
        kind: "constructionInput",
        argument: "from",
        sourceTarget: { kind: "sourceGeometry" }
      }
    });

    const localGenerated = compileAuthored([
      "nui 1",
      "module M() {",
      "  point A = coordinate(x: 0, y: 0)",
      "  for i in range(min: 0, max: 1, step: 1) {",
      "    point B = offset(from: A, dx: 1, dy: 0)",
      "  }",
      "  point C = offset(from: B[0]#input#from, dx: 2, dy: 0)",
      "}"
    ].join("\n"));
    expect(errorCodes(localGenerated)).toEqual([]);
    const localGeneratedBody = localGenerated.moduleSemanticAnalysis?.definitions[0].bodyStatements.find((statement) =>
      statement.geometryReferences.some((site) => site.reference.source.includes("B[0]#input#from"))
    );
    expect(localGeneratedBody?.geometryReferences[0]?.reference).toMatchObject({
      resolution: "resolved",
      target: {
        kind: "constructionInput",
        sourceTarget: expect.any(Object)
      }
    });
  });

  it("does not complete unresolved or private indexed construction inputs", () => {
    const unresolved = [
      "nui 1",
      "point B = offset(from: Missing, dx: 1, dy: 0)",
      "point C = offset(from: B#input#from, dx: 2, dy: 0)"
    ].join("\n");
    expect(authoredLabels(unresolved, "B#input#from", "B#".length)).not.toContain("input");
    expect(authoredLabels(unresolved, "B#input#from", "B#input".length)).not.toContain("input");
    expect(authoredLabels(unresolved, "B#input#from", "B#input#".length)).not.toContain("from");

    const privateGenerated = [
      "nui 1",
      "module M() {",
      "  point A = coordinate(x: 0, y: 0)",
      "  for i in range(min: 0, max: 1, step: 1) {",
      "    point PrivateGenerated = offset(from: A, dx: 1, dy: 0)",
      "  }",
      "}",
      "instance I = M()",
      "point Root = offset(from: PrivateGenerated[0]#input#from, dx: 2, dy: 0)"
    ].join("\n");
    const privateCompiled = compileAuthored(privateGenerated);
    expect(errorCodes(privateCompiled)).toContain("module-undefined-construction-input-owner");
    expect(authoredLabels(privateGenerated, "PrivateGenerated[0]#input#from", "PrivateGenerated[0]#input#".length)).not.toContain("from");
    expect(authoredLabels(privateGenerated, "PrivateGenerated[0]#input#from", "PrivateGenerated[0]#".length)).not.toContain("input");
  });

  it("scopes indexed generated owners before uniqueness and preserves same-owner ambiguity", () => {
    const rootCollision = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "for i in range(min: 0, max: 1, step: 1) {",
      "  point B = offset(from: A, dx: 1, dy: 0)",
      "}",
      "module M() {",
      "  point A = coordinate(x: 10, y: 0)",
      "  for i in range(min: 0, max: 1, step: 1) {",
      "    point B = offset(from: A, dx: 1, dy: 0)",
      "  }",
      "}",
      "instance I = M()",
      "point C = offset(from: B[0]#input#from, dx: 2, dy: 0)"
    ].join("\n");
    const rootCompiled = compileAuthored(rootCollision);
    expect(errorCodes(rootCompiled)).not.toContain("module-ambiguous-construction-input-owner");
    expect(errorCodes(rootCompiled)).not.toContain("module-outer-capture");
    expect(targetFor(rootCompiled, "C", "fromPoint")).toMatchObject({
      kind: "drawable",
      elementId: elementByName(rootCompiled, "A").id,
      sourceText: "B[0]#input#from"
    });
    expect(authoredLabels(rootCollision, "B[0]#input#from", "B[0]#input#".length)).toEqual(["from"]);

    const moduleCollision = compileAuthored([
      "nui 1",
      "module M() {",
      "  point A = coordinate(x: 0, y: 0)",
      "  for i in range(min: 0, max: 1, step: 1) {",
      "    point B = offset(from: A, dx: 1, dy: 0)",
      "  }",
      "  point C = offset(from: B[0]#input#from, dx: 2, dy: 0)",
      "}",
      "module N() {",
      "  point A = coordinate(x: 10, y: 0)",
      "  for i in range(min: 0, max: 1, step: 1) {",
      "    point B = offset(from: A, dx: 1, dy: 0)",
      "  }",
      "}",
      "instance MInstance = M()",
      "instance NInstance = N()"
    ].join("\n"));
    const moduleCollisionBody = moduleCollision.moduleSemanticAnalysis?.definitions[0].bodyStatements.find((statement) =>
      statement.geometryReferences.some((site) => site.reference.source.includes("B[0]#input#from"))
    );
    expect(errorCodes(moduleCollision)).not.toContain("module-ambiguous-construction-input-owner");
    expect(errorCodes(moduleCollision)).not.toContain("module-outer-capture");
    expect(moduleCollisionBody?.geometryReferences[0]?.reference).toMatchObject({
      resolution: "resolved",
      target: { kind: "constructionInput", sourceTarget: expect.any(Object) }
    });

    const ambiguous = compileAuthored([
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "for i in range(min: 0, max: 1, step: 1) {",
      "  point B = offset(from: A, dx: 1, dy: 0)",
      "}",
      "for j in range(min: 0, max: 1, step: 1) {",
      "  point B = offset(from: A, dx: 2, dy: 0)",
      "}",
      "point C = offset(from: B[0]#input#from, dx: 3, dy: 0)"
    ].join("\n"));
    expect(errorCodes(ambiguous)).toContain("module-ambiguous-construction-input-owner");
  });

  it("completes authored construction input points without offering them as line endpoints", () => {
    const endpointSource = [
      "nui 1",
      "line B = segment(start: (0, 0), end: (20, 0))",
      "point C = onLine(from: B#end, distance: 1)"
    ].join("\n");
    expect(errorCodes(compileAuthored(endpointSource))).toEqual([]);
    const endpoint = authoredResult(endpointSource, "B#end", "B#".length);
    expect(endpoint?.candidates.map(candidate => candidate.label)).toEqual(["B#start", "B#end"]);
    expect(applyCompletion(endpointSource, endpoint!, "B#start")).toBe(endpointSource.replace("B#end", "B#start"));
    expect(errorCodes(compileAuthored(endpointSource.replace("B#end", "B#input#start")))).not.toEqual([]);

    for (const start of ["Anchor", "(0, 0)"]) {
      const inputSource = [
        "nui 1",
        "point Anchor = coordinate(x: 0, y: 0)",
        `line B = segment(start: ${start}, end: (20, 0))`,
        "point C = offset(from: B#input#start, dx: 1, dy: 0)"
      ].join("\n");
      expect(errorCodes(compileAuthored(inputSource))).toEqual([]);
      expect(completionLabels(inputSource, "B#input#start", "B#".length, true)).toContain("input");
      expect(completionLabels(inputSource, "B#input#start", "B#input#".length, true)).toEqual(["start"]);
    }
  });

  it("adds input to existing member completion and preserves source-stable insertion", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = offset(from: A, dx: 1, dy: 0)",
      "point C = offset(from: B#input#from, dx: 2, dy: 0)"
    ].join("\n");
    const ownerPrefixSource = source.replace("B#input#from", "B#");
    const ownerCompletion = authoredResult(source, "B#input#from", "B#".length);
    expect(authoredLabels(source, "B#input#from", "B#".length)).toContain("input");
    expect(applyCompletion(ownerPrefixSource, ownerCompletion!, "input")).toContain("from: B#input,");

    const inputNamespaceSource = source.replace("B#input#from", "B#input#");
    const inputNamespaceCompletion = authoredResult(source, "B#input#from", "B#input#".length);
    expect(authoredLabels(source, "B#input#from", "B#input#".length)).toEqual(["from"]);
    expect(applyCompletion(inputNamespaceSource, inputNamespaceCompletion!, "from")).toContain("from: B#input#from,");

    const indexedSource = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "for i in range(min: 0, max: 1, step: 1) {",
      "  point B = offset(from: A, dx: 1, dy: 0)",
      "}",
      "point C = offset(from: B[0]#input#from, dx: 2, dy: 0)"
    ].join("\n");
    const indexedCompletion = authoredResult(indexedSource, "B[0]#input#from", "B[0]#input#".length);
    expect(authoredLabels(indexedSource, "B[0]#input#from", "B[0]#input#".length)).toEqual(["from"]);
    const indexedInputSource = indexedSource.replace("B[0]#input#from", "B[0]#input#");
    expect(applyCompletion(indexedInputSource, indexedCompletion!, "from")).toContain("from: B[0]#input#from,");

    const compiled = compileAuthored(source);
    const aliasPosition = source.indexOf("B#input#from") + "B".length;
    const references = queryDslReferences({
      source: { normalizedSource: source, sourceRevision: 7 },
      position: aliasPosition,
      semantic: { sourceRevision: 7, sourceText: source, compiled }
    });
    expect(references).not.toBeNull();
    expect(source.slice(references!.declarationRange.from, references!.declarationRange.to)).toBe("B");
    expect(references!.referenceRanges.map((range) => source.slice(range.from, range.to))).toEqual(["B"]);

    const sourceReference = queryDslReferences({
      source: { normalizedSource: source, sourceRevision: 7 },
      position: source.indexOf("from: A") + "from: A".length,
      semantic: { sourceRevision: 7, sourceText: source, compiled }
    });
    expect(sourceReference).not.toBeNull();
    expect(sourceReference!.referenceRanges.map((range) => source.slice(range.from, range.to))).toEqual(["A"]);

    const definition = queryDslDefinition({
      source: { normalizedSource: source, sourceRevision: 7 },
      position: aliasPosition,
      semantic: { sourceRevision: 7, sourceText: source, compiled }
    });
    expect(definition).not.toBeNull();
    expect(source.slice(definition!.declarationRange.from, definition!.declarationRange.to)).toBe("B");
  });
});

describe("#1648 deleted numeric construction-input member with a remaining operand", () => {
  it.each([false, true])("preserves the arithmetic suffix in core and live Source (multiline=%s)", multiline => {
    const tail = multiline
      ? "point Upper = onLine(\n  from: Center#end,\n  distance: Lower#input#distance + 28\n)"
      : "point Upper = onLine(from: Center#end, distance: Lower#input#distance + 28)";
    const complete = ["nui 1", "line Center = segment(start: (0, 0), end: (100, 0))",
      "point Lower = onLine(from: Center#end, distance: 10)", tail].join("\n");
    const incomplete = complete.replace("Lower#input#distance + 28", "Lower#input# + 28");
    const caret = incomplete.indexOf("Lower#input#") + "Lower#input#".length;
    const result = authoredResult(incomplete, "Lower#input#");
    const live = createNuiLanguageSession(complete, { stagedRootScalarReferenceRoles: true });
    expect(live.completion(caret)?.candidates.map(item => item.label)).toContain("distance");
    live.replaceSource(incomplete);
    const inSession = live.completion(caret);
    for (const completion of [result, inSession, createNuiLanguageSession(incomplete, { stagedRootScalarReferenceRoles: true }).completion(caret)]) {
      expect(completion).not.toBeNull();
      if (!completion) throw new Error("No exact numeric input completion");
      expect(completion.candidates.map(item => item.label)).toEqual(["distance"]);
      expect(completion.candidates[0]?.detail).toBe("number");
      expect(completion.replacementRange).toEqual({ from: caret, to: caret });
      expect(applyCompletion(incomplete, completion, "distance")).toBe(complete);
    }
  });
});

it("#2320 completes authored construction-input operands in their original lexical scope", () => {
  const source = `nui 1
point Origin = coordinate(x: 0, y: 0)
namespace G {
  point Holder = offset(from: Origin, dx: 5, dy: 0)
}
const Read: number = G::Holder#input#dx
point ReadPoint = offset(from: G::Holder#input#from, dx: 2, dy: 0)
for i in range(min: 0, max: 1, step: 1) {
  point Mark = offset(from: Origin, dx: 10, dy: 1)
}
const Indexed: number = Mark[0]#input#dx`;
  const preparsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 7 }, true);
  const compiled = compileDslDocument(source, { preparsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `authored-input-completion:${index}`])) });
  expect(errorCodes(compiled)).toEqual([]);
  const query = (position: number) => queryDslCompletion({ source: { normalizedSource: source, sourceRevision: 7 }, position,
    semantic: { sourceRevision: 7, compiled } });
  const token = "G::Holder#input#dx";
  const nameStart = source.indexOf(token) + "G::Holder#input#".length;
  const numeric = query(nameStart + 1)!;
  expect(numeric.replacementRange).toEqual({ from: nameStart, to: nameStart + 2 });
  expect(numeric.candidates.map(candidate => candidate.label)).toEqual(["dx", "dy"]);
  expect(applyCompletion(source, numeric, "dy")).toBe(source.replace(token, "G::Holder#input#dy"));
  const declaration = source.indexOf("dx: 5");
  expect(queryDslDefinition({ source: { normalizedSource: source, sourceRevision: 7 }, position: nameStart + 1,
    semantic: { sourceRevision: 7, compiled } })).toEqual({
    referenceRange: { from: nameStart, to: nameStart + 2 },
    declarationRange: { from: declaration, to: declaration + 2 }
  });
  const generated = "Mark[0]#input#dx";
  const indexed = query(source.indexOf(generated) + generated.length - 1)!;
  expect(indexed.candidates.map(candidate => candidate.label)).toEqual(["dx", "dy"]);
  expect(applyCompletion(source, indexed, "dy")).toBe(source.replace(generated, "Mark[0]#input#dy"));

  const geometryToken = "G::Holder#input#from";
  const geometry = query(source.indexOf(geometryToken) + geometryToken.length)!;
  expect(geometry.candidates.map(candidate => candidate.label)).toEqual(["from"]);
  expect(applyCompletion(source, geometry, "from")).toBe(source);
});
