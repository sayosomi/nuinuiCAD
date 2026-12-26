import { describe, expect, it } from "vitest";
import { argumentCompletionCandidates, constructionFor, dslCompletionContextAt } from "@nuinuicad/nui-language";

const at = (line: string, token: string) => line.indexOf(token) + token.length;

describe("dslCompletionContextAt", () => {
  it("uses parser-owned statement keywords only at a line head", () => {
    const context = dslCompletionContextAt("  poi", 5);
    expect(context).toMatchObject({ kind: "keyword", from: 2, to: 5 });
    expect(context?.kind === "keyword" && context.options).toContain("point");
    expect(dslCompletionContextAt("// point", 7)).toBeNull();
    expect(dslCompletionContextAt("/* point */", 5)).toBeNull();
    expect(dslCompletionContextAt("still */ poi", 5, true)).toBeNull();
    expect(dslCompletionContextAt("still */ poi", 12, true)).toMatchObject({ kind: "keyword" });
    const carry = dslCompletionContextAt("car", 3);
    expect(carry?.kind === "keyword" && carry.options).toContain("carry");
    const next = dslCompletionContextAt("nex", 3);
    expect(next?.kind === "keyword" && next.options).toContain("next");
    expect(next?.kind === "keyword" && next.options).not.toContain("let");
    expect(next?.kind === "keyword" && next.options).not.toContain("set");
    const line = "point P = coordinate(x: 0, y: 0)";
    expect(dslCompletionContextAt(line, at(line, "="))).toBeNull();
  });

  it("recognizes the formal nui1 instance spelling for module call completion", () => {
    const line = "instance foo = Foo(ba";
    const keywordContext = dslCompletionContextAt("inst", 4);
    expect(keywordContext).toMatchObject({ kind: "keyword" });
    expect(keywordContext?.kind === "keyword" && keywordContext.options).toContain("instance");
    expect(dslCompletionContextAt(line, line.length)).toMatchObject({
      kind: "moduleArgumentLabel",
      from: line.indexOf("ba"),
      to: line.length,
      argumentIndex: 1
    });
    const withState = "instance foo(visible: false) = Foo(ba";
    expect(dslCompletionContextAt(withState, withState.length)).toMatchObject({
      kind: "moduleArgumentLabel",
      from: withState.indexOf("ba"),
      to: withState.length
    });
  });

  it("uses the typed scalar lane inside nested builtin calls in conditions", () => {
    const line = "if (isClose(1, ";
    expect(dslCompletionContextAt(line, line.length)).toMatchObject({
      kind: "conditionExpression",
      positionContext: { kind: "operand", expectedType: { kind: "number" } }
    });
  });

  it("resolves reference and choice contexts through live line reparsing", () => {
    const line = "line L = segment(start: A, end: B)";
    expect(dslCompletionContextAt(line, at(line, "A"))).toMatchObject({
      kind: "parameter",
      parameter: { definition: { kind: "reference" } }
    });

    const choice = "line Seam = offset(sources: [AB], distance: 4, side: @left)";
    expect(dslCompletionContextAt(choice, at(choice, "left"))).toMatchObject({
      kind: "parameter",
      parameter: { definition: { kind: "choice" } }
    });

    const curveSide = "point P = tangentOffset(line: C, base: A, curveSide: @convex)";
    expect(dslCompletionContextAt(curveSide, at(curveSide, "convex"))).toMatchObject({
      kind: "parameter",
      parameter: { key: "curveSide", definition: { kind: "choice", choiceOptions: ["convex", "concave"] } }
    });

    // F2's partial-call scanner owns construction && named-argument positions;
    // valid values continue through the parser-derived branches below.
  });

  it("classifies a zero-length choice value as its own choice context, not a fallen-through attribute-key or -state", () => {
    // Real repro (Task 51 manual E2E rerun): select an existing choice value
    // && delete it, landing the cursor right where the deleted text used to
    // start - inside the raw whitespace gap left behind, not at its far
    // edge. dslArgScanner's trimSpan always collapses an empty valueSpan
    // toward the gap's far edge (the next key, || the closing paren), which
    // sits past the cursor whenever the gap is wider than the one mandatory
    // separating space - exactly what happens here, since "@right" itself
    // had its own leading && trailing space.
    const before = "line Off = offset(sources: [AB], distance: 3, side: @right, closed: false)";
    const deleteStart = before.indexOf("@right");
    const deleteEnd = deleteStart + "@right".length;
    const after = before.slice(0, deleteStart) + before.slice(deleteEnd);
    expect(after).toBe("line Off = offset(sources: [AB], distance: 3, side: , closed: false)");
    const gapStart = after.indexOf("side:") + "side:".length;
    const gapEnd = after.indexOf("closed:");
    expect(gapEnd - gapStart).toBe(3);

    // Every position inside the raw gap - its very first character (right
    // after the colon), the real-deletion cursor position (one char in),
    // && its far edge - must resolve to the same choice context, insert-only
    // at that exact cursor (no phantom prefix to replace, per referenceCompletionSpan).
    for (const pos of [gapStart, deleteStart, gapEnd]) {
      const context = dslCompletionContextAt(after, pos);
      expect(context).toMatchObject({
        kind: "parameter",
        from: pos,
        to: pos,
        parameter: { key: "side", definition: { kind: "choice", choiceOptions: ["right", "left"] } }
      });
    }
  });

  it("narrows line-list completion to the current item for safe re-editing", () => {
    const line = "line O = offset(sources: [First, Sec], distance: 4, side: @left)";
    const context = dslCompletionContextAt(line, at(line, "Sec"));
    expect(context).toMatchObject({
      kind: "parameter",
      from: line.indexOf("Sec"),
      to: at(line, "Sec"),
      parameter: { definition: { kind: "lineReferenceList" } }
    });
  });

  it("does not suggest the retired range display argument", () => {
    const spec = constructionFor("for", "");
    expect(spec).not.toBeNull();
    const candidates = argumentCompletionCandidates(spec!, new Set(["min", "max"]))
      .map(candidate => candidate.label);
    expect(candidates).toContain("step");
    expect(candidates).not.toContain("visible");
    expect(candidates).not.toContain("showGenerated");
  });

  it("does not offer value completion for the retired for-opening argument", () => {
    const line = "for i in range(min: 0, max: 2, step: 1, showGenerated: flag) {";
    expect(dslCompletionContextAt(line, line.indexOf("flag") + 2)).toBeNull();
  });

  describe("number-kind reference narrowing", () => {
    it("narrows a number-kind value span to the trailing bare name", () => {
      const line = "point P = offset(from: A, dx: 10+Wi)";
      const context = dslCompletionContextAt(line, at(line, "Wi"));
      expect(context).toMatchObject({
        kind: "typedInitializer",
        from: line.indexOf("Wi"),
        to: at(line, "Wi"),
        declaredType: { kind: "number" }
      });
    });

    it("returns null for a number-kind span for a complete numeric literal", () => {
      const line = "point P = offset(from: A, dx: 10)";
      expect(dslCompletionContextAt(line, at(line, "10"))).toBeNull();
    });

    it("keeps the preceding expression outside the replacement range", () => {
      const line = "point P = offset(from: A, dx: 10+Wi)";
      const context = dslCompletionContextAt(line, at(line, "Wi"));
      expect(context?.kind === "typedInitializer" && line.slice(0, context.from)).toBe("point P = offset(from: A, dx: 10+");
    });
  });

  describe("typed number geometry-property narrowing", () => {
    it("narrows Element. to its property segment in a number initializer", () => {
      const line = "const length: number = AB.le";
      const context = dslCompletionContextAt(line, at(line, "AB.le"));
      expect(context).toMatchObject({
        kind: "elementParameter",
        from: line.indexOf(".le") + 1,
        to: line.length,
        elementToken: "AB",
        sigil: false
      });
    });

    it("keeps a scoped element path in the elementToken completion context", () => {
      const line = "const length: number = G::H::AB.le";
      const context = dslCompletionContextAt(line, line.length);
      expect(context).toMatchObject({
        kind: "elementParameter",
        elementToken: "G::H::AB",
        sigil: false,
        from: line.indexOf(".le") + 1,
        to: line.length
      });
    });

    it("keeps a bare initializer distinct from a member expression", () => {
      expect(dslCompletionContextAt("const length: number = ", "const length: number = ".length)).toMatchObject({ kind: "typedInitializer" });
      expect(dslCompletionContextAt("const label: string = AB.", "const label: string = AB.".length)).toMatchObject({
        kind: "elementParameter",
        expectedScalarType: { kind: "string" }
      });
    });

    it("carries an exact choice type through a schema-typed element property", () => {
      const line = "arc B = arc(center: (0, 0), radius: 10, start: 0, end: 90, direction: A.,)";
      const pos = line.indexOf("A.") + "A.".length;
      expect(dslCompletionContextAt(line, pos)).toMatchObject({
        kind: "elementParameter",
        elementToken: "A",
        expectedScalarType: { kind: "choice", options: ["counterclockwise", "clockwise"] }
      });
    });

  });

  describe("nominal record initializer narrowing", () => {
    it("distinguishes whole-record and constructor field positions", () => {
      const whole = "const value: Pair = pa";
      expect(dslCompletionContextAt(whole, whole.length)).toMatchObject({
        kind: "recordInitializer",
        recordTypeName: "Pair",
        fieldLabel: false
      });

      const fields = "const value: Pair = Pair(x: 1, la)";
      expect(dslCompletionContextAt(fields, fields.length - 1)).toMatchObject({
        kind: "recordInitializer",
        recordTypeName: "Pair",
        fieldLabel: true,
        providedFieldNames: ["x"]
      });
    });

    it("keeps a qualified record value in the generic Module member context with its expected type name", () => {
      const line = "const copy: Pair = Use::";
      expect(dslCompletionContextAt(line, line.length)).toMatchObject({
        kind: "moduleQualifiedMember",
        qualifiedInstanceName: "Use",
        expectedRecordTypeName: "Pair"
      });
    });
  });

  describe("reference-kind coordinate literal x/y sub-spans", () => {
    it("narrows to just the token inside a coordinate literal's y component", () => {
      const line = "line L = segment(start: A, end: (10, Wi))";
      const context = dslCompletionContextAt(line, at(line, "Wi"));
      expect(context).toMatchObject({
        kind: "typedInitializer",
        from: line.indexOf("Wi"),
        to: at(line, "Wi"),
        declaredType: { kind: "number" }
      });
    });

    it("narrows to just the token inside a coordinate literal's x component", () => {
      const line = "line L = segment(start: A, end: (Wi, 10))";
      const context = dslCompletionContextAt(line, at(line, "Wi"));
      expect(context).toMatchObject({
        kind: "typedInitializer",
        from: line.indexOf("Wi"),
        to: at(line, "Wi"),
        declaredType: { kind: "number" }
      });
    });

    it("returns null inside a coordinate sub-span for a complete numeric literal (no point-name fallback)", () => {
      const line = "line L = segment(start: A, end: (10, 20))";
      expect(dslCompletionContextAt(line, at(line, "20"))).toBeNull();
    });

    it("keeps normal reference-name completion for a non-coordinate reference value", () => {
      const line = "line L = segment(start: A, end: B)";
      expect(dslCompletionContextAt(line, at(line, "A"))).toMatchObject({
        kind: "parameter",
        parameter: { definition: { kind: "reference" } }
      });
    });
  });

  describe("place/layout/output attributes", () => {
    it("offers numeric reference completion for place's angle=", () => {
      const line = "place Group1(at: (10, 20), angle: 15+Wi)";
      const context = dslCompletionContextAt(line, at(line, "Wi"));
      expect(context).toMatchObject({
        kind: "parameter",
        from: line.indexOf("Wi"),
        to: at(line, "Wi"),
        parameter: { source: "printLayoutBlock", key: "angle" }
      });
    });

    it("offers coordinate sub-span reference completion for place's at=", () => {
      const line = "place Group1(at: (10, Wi), angle: 15)";
      const context = dslCompletionContextAt(line, at(line, "Wi"));
      expect(context).toMatchObject({
        kind: "parameter",
        from: line.indexOf("Wi"),
        to: at(line, "Wi"),
        parameter: { source: "printLayoutBlock", key: "at" }
      });
    });

    it("offers numeric reference completion for layout scale=", () => {
      const line = "layout Layout1 (scale: 2+Wi) {";
      const context = dslCompletionContextAt(line, at(line, "Wi"));
      expect(context).toMatchObject({
        kind: "parameter",
        from: line.indexOf("Wi"),
        parameter: { source: "printLayoutBlock", key: "scale" }
      });
    });

    it("classifies only the place mirror value slot, including empty and partial input", () => {
      const partial = "place Group1(at: (0, 0), mirror: bo)";
      expect(dslCompletionContextAt(partial, at(partial, "bo"))).toEqual({
        kind: "keyword",
        options: ["false", "true", "both"],
        candidateKind: "literal",
        from: partial.indexOf("bo"),
        to: partial.indexOf("bo") + 2
      });
      const empty = "place Group1(at: (0, 0), mirror: )";
      const context = dslCompletionContextAt(empty, empty.indexOf(" )") + 1);
      expect(context).toEqual({
        kind: "keyword", options: ["false", "true", "both"], candidateKind: "literal",
        from: empty.indexOf(" )") + 1, to: empty.indexOf(" )") + 1
      });
    });

    it("does not classify other mirror fields, arbitrary values, or strings", () => {
      const line = "place Group1(at: (0, 0), mirror: true)";
      expect(dslCompletionContextAt(line, at(line, "true"))).toMatchObject({ kind: "keyword", candidateKind: "literal" });
      const quoted = 'place Group1(at: (0, 0), mirror: "bo")';
      expect(dslCompletionContextAt(quoted, at(quoted, "bo"))).toBeNull();
      const expression = "place Group1(at: (0, 0), mirror: both + other)";
      expect(dslCompletionContextAt(expression, at(expression, "both"))).toBeNull();
      const other = "line P = mirrorCopy(axis1: (0, 0), axis2: (0, 1), baseLines: [L])";
      expect(dslCompletionContextAt(other, at(other, "mirrorCopy"))).not.toMatchObject({ candidateKind: "literal" });
      const layoutLine = "print Output(layout: Layout1, layers: [default], paper: a4, overlap: 0)";
      expect(dslCompletionContextAt(layoutLine, at(layoutLine, "a4"))).toMatchObject({
        kind: "keyword", candidateKind: "literal", options: ["a4", "a3"]
      });
      const orientation = "print Output(layout: Layout1, orientation: land)";
      expect(dslCompletionContextAt(orientation, at(orientation, "land"))).toMatchObject({
        kind: "keyword", candidateKind: "literal", options: ["portrait", "landscape"]
      });
      const quotedPaper = 'print Output(layout: Layout1, paper: "a4")';
      expect(dslCompletionContextAt(quotedPaper, at(quotedPaper, "a4"))).toBeNull();
    });
  });

  describe("elementParameter (ElementName.parameterKey) narrowing", () => {
    it("narrows an elementParameter context in a number-kind field", () => {
      const line = "point P = offset(from: A, dx: 10+直線AB.st)";
      const context = dslCompletionContextAt(line, at(line, "直線AB.st"));
      expect(context).toMatchObject({
        kind: "elementParameter",
        from: line.indexOf(".st") + 1,
        to: at(line, "直線AB.st"),
        elementToken: "直線AB"
      });
    });

    it("treats a bare name as a scalar reference before a member separator", () => {
      const line = "point P = offset(from: A, dx: 10+Wi)";
      const context = dslCompletionContextAt(line, at(line, "Wi"));
      expect(context?.kind).toBe("typedInitializer");
    });

    it("does not trigger for a decimal literal (10.5), only for a non-numeric elementToken", () => {
      const line = "point P = offset(from: A, dx: 10.5)";
      expect(dslCompletionContextAt(line, at(line, "10.5"))).toBeNull();
    });

    it("offers elementParameter narrowing inside a coordinate literal's x/y sub-span", () => {
      const line = "line L = segment(start: A, end: (直線AB.startPoint.x, 10))";
      const context = dslCompletionContextAt(line, at(line, "直線AB.startPoint.x"));
      expect(context).toMatchObject({
        kind: "elementParameter",
        elementToken: "直線AB"
      });
    });

    it("offers elementParameter narrowing inside an intermediates=[...] numeric field", () => {
      const line = "curve C = bezier(start: A, end: B, intermediates: [knot(point: pt1, angle: 直線AB.startPoint.x, incoming: 5, outgoing: 5)])";
      const context = dslCompletionContextAt(line, at(line, "直線AB.startPoint.x"));
      expect(context).toMatchObject({
        kind: "elementParameter",
        elementToken: "直線AB"
      });
    });

    it("offers elementParameter narrowing for place/printLayout numeric attribute values", () => {
      const line = "place Group1 (at: (10, 20), angle: 直線AB.startAngleDeg)";
      const context = dslCompletionContextAt(line, at(line, "直線AB.startAngleDeg"));
      expect(context).toMatchObject({
        kind: "elementParameter",
        elementToken: "直線AB"
      });
    });

    describe("nui 1 member completion", () => {
      it("narrows a Unicode receiver to its member segment", () => {
        const line = "point P = offset(from: A, dx: 直線AB.st)";
        const context = dslCompletionContextAt(line, at(line, "直線AB.st"));
        expect(context).toMatchObject({
          kind: "elementParameter",
          from: line.indexOf(".st") + 1,
          to: at(line, "直線AB.st"),
          elementToken: "直線AB",
          sigil: false
        });
      });

      it("narrows an empty query right after the dot", () => {
        const line = "point P = offset(from: A, dx: 直線AB.)";
        const context = dslCompletionContextAt(line, at(line, "直線AB."));
        expect(context).toMatchObject({ kind: "elementParameter", elementToken: "直線AB", sigil: false });
      });

      it("rejects the legacy sigil on a property receiver", () => {
        const line = "point P = offset(from: A, dx: @直線AB.st)";
        expect(dslCompletionContextAt(line, at(line, "直線AB.st"))).toBeNull();
      });

      it("rejects the legacy sigil in a coordinate component", () => {
        const line = "line L = segment(start: A, end: (@直線AB.st, 10))";
        expect(dslCompletionContextAt(line, at(line, "直線AB.st"))).toBeNull();
      });

      it("rejects the legacy sigil in a typed initializer", () => {
        const line = "const length: number = @直線AB.st";
        expect(dslCompletionContextAt(line, at(line, "直線AB.st"))).toBeNull();
      });

      it("offers geometry member completion for the bare reference", () => {
        const line = "point P = offset(from: A, dx: 直線AB.st)";
        expect(dslCompletionContextAt(line, at(line, "直線AB.st"))).toMatchObject({ kind: "elementParameter", elementToken: "直線AB", sigil: false });
      });
    });
  });

  describe("intermediates=[...] field-position discrimination", () => {
    const line = "curve C = bezier(start: A, end: B, intermediates: [knot(point: pt, angle: 15+Wi, incoming: 5, outgoing: 5)])";

    it("offers bare reference completion in the numeric angle field (field 1)", () => {
      const context = dslCompletionContextAt(line, at(line, "Wi"));
      expect(context).toMatchObject({
        kind: "typedInitializer",
        from: line.indexOf("Wi"),
        to: at(line, "Wi"),
        declaredType: { kind: "number" }
      });
    });

    it("offers point references in the named point field", () => {
      expect(dslCompletionContextAt(line, at(line, "pt"))).toMatchObject({ kind: "parameter", parameter: { definition: { kind: "reference" } } });
    });

    it("does not offer completion for an unsupported fifth id field", () => {
      const idLine = "curve C = bezier(start: A, end: B, intermediates: [knot(point: pt1, angle: 15, incoming: 5, outgoing: 5, id: id1)])";
      expect(idLine.indexOf("id1")).toBeGreaterThan(0);
      expect(dslCompletionContextAt(idLine, at(idLine, "id1"))).toBeNull();
    });
  });
});
