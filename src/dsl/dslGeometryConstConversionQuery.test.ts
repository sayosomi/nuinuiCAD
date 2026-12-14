import { describe, expect, it } from "vitest";
import { projectEffectiveDrawableLayers } from "../model/effectiveDrawableLayer";
import {
  compileDslDocument, DEFAULT_SOURCE_LAYER_ID, parseDslSnapshot,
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
    { ...source, sourceRevision: revision }, compiled, text.search(/\bA(?=\s*(?:=|:|in\b))/), direction
  );
  return result.status === "candidate" ? result.change.header : null;
};

const compile = (normalizedSource: string, sourceRevision: number) => {
  const source = { normalizedSource, sourceRevision };
  const preparsed = parseDslSnapshot(source);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `proof:${index}`]))
  });
  return { source, compiled };
};

describe("geometry const conversion header proposal", () => {
  it.each([
    ["Ink", "to-const"], ["Ink", "to-drawable"], ["default", "to-const"], ["default", "to-drawable"]
  ] as const)("#2166 preserves the exact named/default Layer clause: %s %s", (layer, direction) => {
    const prefix = "nui 1\nlayer Ink\n";
    const suffix = "  in " + layer + "  = coordinate(x: 3, y: 4) // keep";
    const before = direction === "to-const" ? "point A" : "const A: point";
    const next = direction === "to-const" ? "const A: point" : "point A";
    const text = prefix + before + suffix;
    const expected = prefix + next + suffix;
    const input = compile(text, 1);
    expect(input.compiled.diagnostics).toEqual([]);
    const change = verifyGeometryConstConversionSemantics(input.source, input.compiled, text.indexOf("A"), direction);
    expect(change.status).toBe("candidate");
    if (change.status !== "candidate") throw new Error("missing exact conversion");
    expect(change.change.header).toMatchObject({
      from: prefix.length, to: prefix.length + before.length, expectedText: before, newText: next
    });
    expect(change.change.proposedSource).toBe(expected);
    const target = change.change.header.statementIndex;
    const sourceRow = change.change.before.sourceLexicalNamespace!.layerMembershipsByStatementIndex.get(target)!;
    const targetRow = change.change.candidate.sourceLexicalNamespace!.layerMembershipsByStatementIndex.get(target)!;
    expect(sourceRow).toMatchObject({ explicit: true, layerName: layer, sourceStatementId: change.change.header.statementId });
    expect(targetRow).toMatchObject({ explicit: true, layerName: layer,
      layerIdentity: sourceRow.layerIdentity, sourceStatementId: sourceRow.sourceStatementId });
    const segment = targetRow.referencePhysicalSpan!.segments[0]!;
    expect(expected.slice(segment.from, segment.to)).toBe(layer);
  });

  it.each([
    ["const A: point", "to-drawable"], ["point A", "to-const"]
  ] as const)("#2386 does not silently discard Style when converting %s", (header, direction) => {
    const text = ["nui 1", "style Guide {", "  width: 2px,", "}", "layer Ink",
      `${header}[Guide] in Ink = coordinate(x: 3, y: 4)`].join("\n");
    const input = compile(text, 1);
    expect(input.compiled.diagnostics).toEqual([]);
    const target = input.compiled.statements.find(statement => statement.name === "A");
    expect(target?.modifierNames).toEqual(["Guide"]);
    const change = verifyGeometryConstConversionSemantics(input.source, input.compiled, text.lastIndexOf("A"), direction);
    expect(change.status).toBe("rejected");
  });

  it("keeps the unannotated conversion routes", () => {
    const prefix = "nui 1\nlayer Ink\n";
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

  it("retains the drawable-only transformation refusal on a valid explicit Layer target", () => {
    const text = ["nui 1", "layer Ink", "line A in Ink = segment(start: (0, 0), end: (3, 4))",
      "move A (from: (0, 0), to: (1, 0))"].join("\n");
    const input = compile(text, 1);
    expect(input.compiled.diagnostics).toEqual([]);
    expect(verifyGeometryConstConversionSemantics(input.source, input.compiled, text.indexOf("A in"), "to-const"))
      .toEqual({ status: "rejected", reason: "candidate-unavailable" });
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

it.each([
  ["line A", "const A: line", "segment(start: (0, 0), end: (3, 4))"],
  ["arc A", "const A: path", "arc(center: (0, 0), radius: 5, start: 0, end: 90, direction: @counterclockwise)"],
  ["curve A", "const A: path", "bezier(start: (0, 0), end: (3, 4), startAngle: 0, startLength: 1, endAngle: 180, endLength: 1)"]
])("#2166 preserves scoped explicit Layer with %s", (header, constant, initializer) => {
  const text = ["nui 1", "layer Outer", "layer Ink", "group G in Outer {",
    "  " + header + "\t in Ink = " + initializer, "}"].join("\n");
  const input = compile(text, 1);
  expect(input.compiled.diagnostics).toEqual([]);
  const there = verifyGeometryConstConversionSemantics(input.source, input.compiled, text.indexOf("A\t"), "to-const");
  expect(there.status).toBe("candidate");
  if (there.status !== "candidate") throw new Error("missing scoped conversion");
  expect(there.change.proposedSource).toBe(text.replace(header, constant));
  const back = verifyGeometryConstConversionSemantics({ normalizedSource: there.change.proposedSource, sourceRevision: 2 },
    there.change.candidate, there.change.proposedSource.indexOf("A:"), "to-drawable");
  expect(back.status).toBe("candidate");
  if (back.status === "candidate") expect(back.change.proposedSource).toBe(text);
});

it.each(["Ink", "default"])("#2166 refuses missing, stale or conflicting membership proofs for %s", layer => {
  const text = ["nui 1", "layer Ink", "layer Other", "point A in " + layer + " = coordinate(x: 3, y: 4)"].join("\n");
  const { source, compiled } = compile(text, 1);
  expect(compiled.diagnostics).toEqual([]);
  const caret = text.indexOf("A in");
  const index = compiled.statements.findIndex(statement => statement.name === "A");
  const namespace = compiled.sourceLexicalNamespace!;
  const row = namespace.layerMembershipsByStatementIndex.get(index)!;
  const range = row.referencePhysicalSpan!.segments[0]!;
  expect(verifyGeometryConstConversionSemantics(source, compiled, caret, "to-const").status).toBe("candidate");
  for (const [next, reason] of [
    [null, "unsupported-or-stale"],
    [{ ...row, sourceStatementId: "different-owner" }, "unsupported-or-stale"],
    [{ ...row, layerIdentity: "different-layer" }, layer === "Ink" ? "semantic-proof-failed" : "unsupported-or-stale"],
    [{ ...row, referencePhysicalSpan: { sourceRevision: 0, segments: [range] } }, "unsupported-or-stale"],
    [{ ...row, referencePhysicalSpan: { sourceRevision: 1, segments: [{ from: range.from - 1, to: range.to }] } }, "unsupported-or-stale"]
  ] as const) {
    const memberships = new Map(namespace.layerMembershipsByStatementIndex);
    if (next) memberships.set(index, next); else memberships.delete(index);
    expect(verifyGeometryConstConversionSemantics(source, {
      ...compiled, sourceLexicalNamespace: { ...namespace, layerMembershipsByStatementIndex: memberships }
    }, caret, "to-const")).toEqual({ status: "rejected", reason });
  }
});

it("#2166 keeps an inherited Group assignment after an unannotated round trip", () => {
  const text = ["nui 1", "layer Base", "group G in Base {",
    "  line A = segment(start: (0, 0), end: (3, 4))", "}"].join("\n");
  const input = compile(text, 1);
  expect(input.compiled.diagnostics).toEqual([]);
  const forward = verifyGeometryConstConversionSemantics(input.source, input.compiled, text.indexOf("A ="), "to-const");
  expect(forward.status).toBe("candidate");
  if (forward.status !== "candidate") throw new Error("missing inherited conversion");
  const { header, before, candidate, proposedSource } = forward.change;
  expect(proposedSource).toBe(text.replace("line A", "const A: line"));
  const reverse = verifyGeometryConstConversionSemantics({ normalizedSource: proposedSource, sourceRevision: 2 },
    candidate, proposedSource.indexOf("A:"), "to-drawable");
  expect(reverse.status).toBe("candidate");
  if (reverse.status !== "candidate") throw new Error("missing inherited restoration");
  expect(reverse.change.proposedSource).toBe(text);
  const layerId = before.sourceLexicalNamespace!.layerDeclarations.find(layer => layer.name === "Base")!.statementId;
  for (const artifact of [before, reverse.change.candidate]) {
    const id = artifact.statementMap.elementIdByStatementIndex.get(header.statementIndex)!;
    expect(artifact.sourceLexicalNamespace!.layerMembershipsByStatementIndex.get(header.statementIndex)).toMatchObject({
      sourceStatementId: header.statementId, layerIdentity: DEFAULT_SOURCE_LAYER_ID, layerName: "default", explicit: false
    });
    expect(projectEffectiveDrawableLayers({
      elements: artifact.document.elements, assignmentByElementId: artifact.document.sourceLayerMembershipsByElementId!
    }).get(id)).toMatchObject({ layerName: "Base", layerIdentity: layerId });
  }
  expect(candidate.sourceLexicalNamespace!.layerMembershipsByStatementIndex.has(header.statementIndex)).toBe(false);
  expect(candidate.document.sourceLayerMembershipsBySourceStatementId?.get(header.statementId)).toBeUndefined();
  expect(candidate.statementMap.elementIdByStatementIndex.has(header.statementIndex)).toBe(false);
});

it.each(["point A", "const A: point"] as const)(
  "#2166 refuses recovered or unresolved authored Layer for %s", header => {
    for (const [token, code] of [["", "layer-membership-reference-required"], ["Missing", "layer-membership-undefined"]]) {
      const text = ["nui 1", "layer Ink", header + " in " + token + " = coordinate(x: 3, y: 4)"].join("\n");
      const { source, compiled } = compile(text, 1);
      expect(compiled.diagnostics.map(d => d.code)).toEqual([code]);
      const index = compiled.statements.findIndex(statement => statement.name === "A");
      expect(index).toBeGreaterThanOrEqual(0);
      const membership = compiled.sourceLexicalNamespace!.layerMembershipsByStatementIndex.get(index);
      if (!token && header === "point A") {
        expect(membership).toMatchObject({ explicit: false, layerName: "default", layerIdentity: DEFAULT_SOURCE_LAYER_ID });
      } else {
        expect(membership).toBeUndefined();
      }
      expect(verifyGeometryConstConversionSemantics(source, compiled, text.indexOf("A" + (header === "point A" ? " in" : ":")),
        header === "point A" ? "to-const" : "to-drawable")).toEqual({ status: "rejected", reason: "unsupported-or-stale" });
    }
  }
);

it("#2166 keeps the existing refusal for a Module body with only an instance-scoped value occurrence", () => {
  const text = [
    "nui 1", "layer Caller", "module Pattern() {",
    "  line A = segment(start: (0, 0), end: (3, 4))",
    "}", "instance One in Caller = Pattern()"
  ].join("\n");
  const before = compile(text, 1);
  expect(before.compiled.diagnostics).toEqual([]);
  expect(before.compiled.document!.elements.map(element => element.name)).toEqual(["One", "A"]);
  const index = before.compiled.statements.findIndex(statement => statement.name === "A");
  const map = before.compiled.statementMap!.statementIdByStatementIndex!;
  const id = map.get(index)!;
  const instanceId = map.get(before.compiled.statements.findIndex(statement => statement.name === "One"))!;
  expect(id).toBeTruthy();
  expect(instanceId).toBeTruthy();
  const candidate = compile(text.replace("line A", "const A: line"), 2).compiled;
  expect(candidate.diagnostics).toEqual([]);
  expect(candidate.geometryValueProgram?.filter(entry => entry.sourceStatementId === id).map(entry => entry.occurrence))
    .toEqual([{ sourceStatementId: id, instancePath: [instanceId] }]);
  expect(verifyGeometryConstConversionSemantics(before.source, before.compiled, text.indexOf("A ="), "to-const"))
    .toEqual({ status: "rejected", reason: "semantic-proof-failed" });
});
