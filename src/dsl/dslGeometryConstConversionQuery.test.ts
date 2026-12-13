import { describe, expect, it } from "vitest";
import {
  compileDslDocument, parseDslSnapshot,
  verifyGeometryConstConversionSemantics,
  type GeometryConstConversionDirection
} from "@nuinuicad/nui-language";

const proposal = (text: string, direction: GeometryConstConversionDirection, revision = 1) => {
  const source = { normalizedSource: text, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source);
  const compiled = compileDslDocument(text, {
    preparsed,
    assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `conversion:${index}`]))
  });
  const result = verifyGeometryConstConversionSemantics(
    { ...source, sourceRevision: revision }, compiled, text.indexOf("A =") >= 0 ? text.indexOf("A =") : text.indexOf("A:"), direction
  );
  return result.status === "candidate" ? result.change.header : null;
};

describe("geometry const conversion header proposal", () => {
  it("#2165 preserves the conversion refusal for valid explicit named and default Layers", () => {
    const prefix = "nui 1\nlayer Ink\n";
    for (const layer of ["Ink", "default"]) {
      const constant = prefix + `const A: point in ${layer} = coordinate(x: 3, y: 4)`;
      const drawable = prefix + `point A in ${layer} = coordinate(x: 3, y: 4)`;
      for (const source of [constant, drawable]) {
        expect(compileDslDocument(source).diagnostics).toEqual([]);
      }
      expect(proposal(constant, "to-drawable")).toBeNull();
      const source = { normalizedSource: drawable, sourceRevision: 1 };
      const preparsed = parseDslSnapshot(source);
      const compiled = compileDslDocument(drawable, {
        preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `test:${index}`]))
      });
      expect(verifyGeometryConstConversionSemantics(source, compiled, drawable.indexOf("A in"), "to-const").status).toBe("rejected");
    }
    expect(proposal(prefix + "const A: point = coordinate(x: 3, y: 4)", "to-drawable")).not.toBeNull();
    expect(proposal(prefix + "point A = coordinate(x: 3, y: 4)", "to-const")).not.toBeNull();
  });

  it("keeps the unrelated diagnostic, indentation, initializer, comments and use spelling outside the header", () => {
    const drawable = [
      "nui 1",
      "const broken: number = missing",
      "point  A = coordinate(",
      "  x: 3,",
      "  y: 4,",
      ")",
      "// keep exactly",
      "line Edge = segment(start: (0, 0), end: A)"
    ].join("\n");
    const toConst = proposal(drawable, "to-const")!;
    expect(toConst).toMatchObject({ statementId: "conversion:2", construction: "coordinate", expectedText: "point  A", newText: "const  A: point" });
    const constant = drawable.slice(0, toConst.from) + toConst.newText + drawable.slice(toConst.to);
    expect(constant).toBe(drawable.replace("point  A", "const  A: point"));
    const reverse = proposal(constant, "to-drawable")!;
    expect(reverse).toMatchObject({ statementId: "conversion:2", expectedText: "const  A: point", newText: "point  A" });
    expect(constant.slice(0, reverse.from) + reverse.newText + constant.slice(reverse.to)).toBe(drawable);
  });

  it("uses constructor and type together to distinguish polar forms", () => {
    const prefix = "nui 1\npoint Origin = coordinate(x: 0, y: 0)\n";
    expect(proposal(prefix + "const A: line = polar(start: Origin, angle: 0, length: 1)", "to-drawable")?.newText).toBe("line A");
    expect(proposal(prefix + "const A: point = polar(from: Origin, angle: 0, distance: 1)", "to-drawable")?.newText).toBe("point A");
  });

  it("does not propose an alias, trailing expression, exported declaration or stale source", () => {
    const prefix = "nui 1\npoint Origin = coordinate(x: 0, y: 0)\n";
    expect(proposal(prefix + "const A: point = Origin", "to-drawable")).toBeNull();
    expect(proposal(prefix + "const A: point = coordinate(x: 0, y: 0) ?? Origin", "to-drawable")).toBeNull();
    expect(proposal(prefix + "export const A: point = coordinate(x: 0, y: 0)", "to-drawable")).toBeNull();
    expect(proposal(prefix + "point A = coordinate(x: 1, y: 2)", "to-const", 2)).toBeNull();
  });
});

describe("geometry const conversion compiler proof", () => {
  const compile = (normalizedSource: string, sourceRevision: number) => {
    const source = { normalizedSource, sourceRevision };
    const preparsed = parseDslSnapshot(source);
    const compiled = compileDslDocument(normalizedSource, {
      preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `proof:${index}`]))
    });
    return { source, compiled };
  };
  const source = [
    "nui 1", "const broken: number = missing", "point A = coordinate(x: 3, y: 4)",
    "line Edge = segment(start: (0, 0), end: A)"
  ].join("\n");

  it.each(["to-const", "to-drawable"] as const)(
    "#2195 classifies gaps without changing the accepted authored boundary for %s", direction => {
      const header = direction === "to-const" ? "point A" : "const A: point";
      const text = [
        "nui 1", header + " = coordinate(", "  x: 3,", "   ", "  y: 4", ")  // tail",
        "// standalone", "line Edge = segment(start: (0, 0), end: A)"
      ].join("\n");
      const { source, compiled } = compile(text, 1);
      const command = (offset: number, artifact = compiled, snapshot = source) =>
        verifyGeometryConstConversionSemantics(snapshot, artifact, offset, direction);
      const terminal = text.indexOf(")  //") + 1;
      const headerStart = text.indexOf(header);
      for (const offset of [headerStart, headerStart + header.length - 1, terminal]) {
        expect(command(offset).status).toBe("candidate");
      }
      for (const offset of [terminal + 1, text.indexOf("tail"), text.indexOf("standalone"), text.indexOf("\n   \n") + 2]) {
        expect(command(offset)).toEqual({
          status: "rejected", reason: "unsupported-or-stale", ownership: "outside-authored-statement"
        });
      }
      const atComment = text.indexOf("tail");
      const generic = { status: "rejected", reason: "unsupported-or-stale" };
      expect(command(atComment, compiled, { ...source, sourceRevision: 2 })).toEqual(generic);
      expect(command(atComment, { ...compiled, statementMap: null })).toEqual(generic);
      const map = compiled.statementMap!;
      expect(command(atComment, { ...compiled, statementMap: { ...map, sourceRevision: 0 } })).toEqual(generic);
      const declarationIndex = compiled.statements.findIndex(statement => statement.name === "A");
      expect(declarationIndex).toBeGreaterThan(0);
      expect(command(headerStart, { ...compiled, statements: compiled.statements.filter((_, index) =>
        index !== declarationIndex) })).toEqual(generic);
      const incomplete = [...compiled.statements];
      delete incomplete[declarationIndex];
      expect(command(headerStart, { ...compiled, statements: incomplete })).toEqual(generic);
      const shifted = [...map.statements].reverse();
      expect(command(atComment, { ...compiled, statementMap: { ...map, statements: shifted } })).toEqual(generic);
      const broken = { ...compiled, statements: compiled.statements.map(statement =>
        statement.name === "A" ? { ...statement, physicalSpan: { ...statement.physicalSpan, segments: [] } } : statement
      ) };
      expect(command(atComment, broken)).toEqual(generic);
      expect(command(text.indexOf("Edge"))).not.toHaveProperty("ownership");
    }
  );

  it("admits the compiler-proven B1 round trip and retains the unrelated binding occurrence", () => {
    const input = compile(source, 1);
    const plan = verifyGeometryConstConversionSemantics(input.source, input.compiled, source.indexOf("A ="), "to-const");
    expect(plan.status).toBe("candidate");
    if (plan.status !== "candidate") return;
    const candidate = plan.change.candidate;
    expect(candidate.bindingIssueDiagnostics).toMatchObject([{
      code: "undefined-binding", bindingId: "binding:proof:1", physicalSpan: { segments: [{ from: 29, to: 36 }], sourceRevision: 2 }
    }]);
    expect(plan.change.affectedStatementIndices).toEqual(new Set([2, 3]));
    const back = verifyGeometryConstConversionSemantics(
      { normalizedSource: plan.change.proposedSource, sourceRevision: 2 },
      candidate, plan.change.proposedSource.indexOf("A:"), "to-drawable"
    );
    expect(back.status).toBe("candidate");
    if (back.status === "candidate") expect(back.change.proposedSource).toBe(source);
  });

  it("does not discard explicit layer assignment or drawable-only transformations", () => {
    const fixtures = [
      ["nui 1", "layer Visible", "point A in Visible = coordinate(x: 3, y: 4)"],
      ["nui 1", "point A = coordinate(x: 3, y: 4)", "move A (from: (0, 0), to: (1, 0))"]
    ];
    for (const lines of fixtures) {
      const text = lines.join("\n");
      const input = compile(text, 1);
      const plan = verifyGeometryConstConversionSemantics(input.source, input.compiled, text.indexOf("point A") + 6, "to-const");
      expect(plan.status).toBe("rejected");
    }
  });

  it("rejects an ambiguous authored use instead of routing it to a different owner (N3)", () => {
    const valid = ["nui 1", "point A = coordinate(x: 3, y: 4)", "point Use = offset(from: A, dx: 1, dy: 0)"].join("\n");
    const compare = (text: string) => {
      const { source, compiled } = compile(text, 1);
      return verifyGeometryConstConversionSemantics(source, compiled, text.indexOf("A ="), "to-const").status;
    };
    expect(compare(valid)).toBe("candidate");
    const ambiguous = valid.replace("point Use", "point A = coordinate(x: 5, y: 6)\npoint Use");
    expect(compile(ambiguous, 1).compiled.diagnostics).not.toEqual([]);
    expect(compare(ambiguous)).toBe("rejected");
  });

  it("does not discard a drawable-bound placement origin used by print and SVG (N3)", () => {
    const prefix = ["nui 1", "group Pattern {", "  point A = coordinate(x: 3, y: 4)", "}"];
    const text = [...prefix, "layout L {", "  place Pattern(origin: Pattern::A, at: (10, 20))", "}",
      "print Paper(layout: L, layers: [default], paper: a4, overlap: 0)",
      "svg Vector(layout: L, layers: [default], margin: 0)"].join("\n");
    const input = compile(text, 1);
    expect(input.compiled.diagnostics.filter(item => item.severity === "error")).toEqual([]);
    expect(input.compiled.document?.layouts[0]?.placements[0]?.origin).toMatchObject({ kind: "point" });
    expect(input.compiled.document?.printOutputs).toHaveLength(1);
    expect(input.compiled.document?.svgOutputs).toHaveLength(1);
    expect(verifyGeometryConstConversionSemantics(input.source, input.compiled, text.indexOf("A ="), "to-const").status).toBe("rejected");
  });

  it("fails closed when a recovered error has no exact owner proof (B2)", () => {
    const text = source.replace("const broken: number = missing\n", "") + "\npoint Bad = coordinate(x: 10, y: )";
    const constant = text.replace("point A =", "const A: point =");
    for (const [caseSource, marker, direction] of [[text, "A =", "to-const"], [constant, "A:", "to-drawable"]] as const) {
      const input = compile(caseSource, 1);
      expect(input.compiled.document).not.toBeNull();
      expect(input.compiled.diagnostics.some(diagnostic => diagnostic.code === "missing-attribute-value" &&
        !diagnostic.physicalSpan?.segments.length)).toBe(true);
      expect(verifyGeometryConstConversionSemantics(input.source, input.compiled, caseSource.indexOf(marker), direction).status).toBe("rejected");
    }
  });

  it("cannot obtain proof when the unresolved binding feeds the target or parsing is fatal", () => {
    for (const text of [source.replace("x: 3", "x: broken"), source + "\npoint Bad = coordinate("]) {
      const input = compile(text, 1);
      const plan = verifyGeometryConstConversionSemantics(input.source, input.compiled, text.indexOf("A ="), "to-const");
      expect(plan.status).toBe("rejected");
    }
  });
});

describe("geometry conversion preserves output layer references through source offset changes", () => {
  const prefix = [
    "nui 1", "layer Ink", "group Pattern in Ink {",
    "  line Edge = segment(start: (0, 0), end: (10, 10))", "}",
    "layout L {", "  place Pattern(at: (10, 20))", "}"
  ];
  const target = "point A = coordinate(x: 3, y: 4)";
  const print = "print Paper(layout: L, layers: [Ink], paper: a4, overlap: 0)";
  const svg = "svg Vector(layout: L, layers: [Ink], margin: 0)";
  const compile = (text: string) => {
    const source = { normalizedSource: text, sourceRevision: 1 };
    const preparsed = parseDslSnapshot(source);
    const compiled = compileDslDocument(text, {
      preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `output:${i}`]))
    });
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.document).not.toBeNull();
    return { source, compiled };
  };
  const both = [prefix[0], target, ...prefix.slice(1), print, svg].join("\n");
  it.each([
    ["the exact reproducer", both],
    ["print only", [...prefix, target, print].join("\n")],
    ["SVG only", [...prefix, target, svg].join("\n")],
    ["outputs on both sides, with multiple layers in source order",
      [...prefix, print.replace("[Ink]", "[\n  default,\n  Ink\n]"), target, svg.replace("[Ink]", "[Ink, default]")].join("\n")],
    ["the original passing control with the point last", [...prefix, print, svg, target].join("\n")]
  ])("proves both directions for %s", (_label, original) => {
    const { source, compiled } = compile(original);
    const result = verifyGeometryConstConversionSemantics(source, compiled, original.indexOf("A ="), "to-const");
    expect(result.status).toBe("candidate");
    if (result.status !== "candidate") return;
    const { before, candidate, proposedSource, header } = result.change;
    expect(proposedSource).toBe(original.replace("point A", "const A: point"));
    const back = verifyGeometryConstConversionSemantics(
      { normalizedSource: proposedSource, sourceRevision: 2 }, candidate, proposedSource.indexOf("A:"), "to-drawable"
    );
    expect(back.status).toBe("candidate");
    if (back.status !== "candidate") return;
    expect(back.change.proposedSource).toBe(original);
    expect(back.change.candidate.document).toEqual(before.document);
    expect(candidate.document.layouts).toEqual(before.document.layouts);
    for (const kind of ["printOutputs", "svgOutputs"] as const) {
      const outputs = before.document[kind];
      expect(candidate.document[kind]).toHaveLength(outputs.length);
      for (const [i, output] of outputs.entries()) {
        const updated = candidate.document[kind][i]!;
        expect(updated).toEqual({
          ...output,
          layers: output.layers.map(layer => {
            const token = layer.reference;
            const declaration = kind === "printOutputs" ? "print Paper(" : "svg Vector(";
            const originalAt = original.indexOf(token, original.indexOf("layers:", original.indexOf(declaration)));
            const nextAt = proposedSource.indexOf(token, proposedSource.indexOf("layers:", proposedSource.indexOf(declaration)));
            expect(layer.sourceSpan).toEqual({ start: originalAt, end: originalAt + token.length });
            expect(nextAt - originalAt).toBe(originalAt < header.from ? 0 : 7);
            return { ...layer, sourceSpan: { start: nextAt, end: nextAt + token.length } };
          })
        });
      }
    }
  });

  it.each([
    "identity", "name", "scopeId", "reference", "one endpoint", "both endpoints", "different slot",
    "inverted", "overlap", "missing", "negative", "fractional", "layer order", "layer count", "placement", "print setting", "SVG setting"
  ])("rejects a compiler artifact with a perturbed %s without changing the source", kind => {
    const text = both.replace("[Ink]", "[Ink, default]");
    const { source, compiled } = compile(text);
    const doc = compiled.document!;
    const output = doc.printOutputs[0]!;
    const layer = output.layers[0]!;
    const { start, end } = layer.sourceSpan;
    switch (kind) {
      case "identity": case "name": case "scopeId": case "reference": layer[kind] = "unrelated"; break;
      case "one endpoint": layer.sourceSpan.end++; break;
      case "both endpoints": layer.sourceSpan = { start: start + 1, end: end + 1 }; break;
      case "different slot": layer.sourceSpan = { ...doc.svgOutputs[0]!.layers[0]!.sourceSpan }; break;
      case "inverted": layer.sourceSpan = { start: end, end: start }; break;
      case "overlap": layer.sourceSpan = { start: text.indexOf("point A"), end: end }; break;
      case "missing": Reflect.deleteProperty(layer, "sourceSpan"); break;
      case "negative": layer.sourceSpan.start = -1; break;
      case "fractional": layer.sourceSpan.start = start + 0.5; break;
      case "layer order": output.layers.reverse(); break;
      case "layer count": output.layers.pop(); break;
      case "placement": doc.layouts[0]!.placements.pop(); break;
      case "print setting": output.overlap = 10; break;
      case "SVG setting": doc.svgOutputs[0]!.margin = 10; break;
    }
    expect(verifyGeometryConstConversionSemantics(source, compiled, text.indexOf("A ="), "to-const"))
      .toEqual({ status: "rejected", reason: "semantic-proof-failed" });
  });
});
