import { isAbsolute } from "node:path";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import { authoredBundle } from "./issue1486Support";
import {
  createRustStdioParityClient, fixtureFromSource
} from "./evaluationParitySupport";

const scan = "for item in items {\n  point Mark = coordinate(x: 43, y: 0)\n}";
const producer = (type: string) => `module Scan(items: ${type}) {\n  ${scan}\n}`;
const fixture = async (owner: "root" | "local" | "imported", arrays: string[], type: string, variant: "default" | "forward-alias") => {
  const definitions = arrays.map((members, index) =>
    `const ${owner === "root" ? "items" : `supplied${index}`}: ${type} = [${members}]`).join("\n");
  const points = "point A = coordinate(x: 7, y: 1)\npoint B = coordinate(x: 13, y: 2)\n";
  const instances = (prefix: string) => arrays.map((_, i) =>
    `instance S${i} = ${prefix}Scan(items: ${variant === "forward-alias" ? "namedAlias" : `supplied${i}`})`).join("\n");
  const caller = (prefix: string) => variant === "forward-alias"
    ? `${instances(prefix)}\nconst namedAlias: ${type} = supplied0\n${definitions}\n${points}`
    : `${points}${definitions}\n${instances(prefix)}`;
  if (owner !== "imported") {
    const body = owner === "root" ? `${points}${definitions}\n${scan}` : `${producer(type)}\n${caller("")}`;
    const { compiled } = fixtureFromSource(`nui 1\n${body}`, true);
    if (!compiled) throw new Error("source did not compile");
    return compiled.doc;
  }
  const { compiled, analysis, graph } = await authoredBundle({
    "main.nui": `nui 1\nimport "./lib.nui" as lib\n${caller("lib::")}`,
    "lib.nui": `nui 1\nexport ${producer(type)}`
  }, "main.nui");
  expect(graph.valid).toBe(true);
  expect(analysis.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error(JSON.stringify(compiled.diagnostics));
  return compiled;
};

describe("Module named optional point iteration, real Rust and TS", () => {
  let rust: ReturnType<typeof createRustStdioParityClient>;
  beforeAll(() => {
    const prebuiltBinaryPath = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof prebuiltBinaryPath !== "string" || !isAbsolute(prebuiltBinaryPath)) {
      throw new Error("missing immutable Rust stdio artifact for Module optional point iteration");
    }
    rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath });
  });
  afterAll(() => rust?.dispose());
  const verify = async (owner: "root" | "local" | "imported", arrays: string[], type = "point?[]", variant: "default" | "forward-alias" = "default") => {
    const doc = await fixture(owner, arrays, type, variant);
    expect(doc.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const { elements, evaluationLimitIndex } = doc.document;
    const options = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex });
    expect(prepareRustEvaluation(elements, options).rustEligible).toBe(true);
    const input = buildRustEvaluationInput(elements, options);
    const loops = elements.filter(e => e.type === "forGroup");
    const ids = loops.map(e => e.iterationSourceValueId);
    const sources = options.optionalGeometryIterationSources;
    const expectedCount = arrays.flatMap(m => m ? m.split(", ") : []).length;
    expect(ids).toHaveLength(arrays.length);
    expect(new Set(ids).size).toBe(ids.length);
    if (type === "point[]") {
      expect(sources?.size ?? 0).toBe(0);
    } else {
      expect(sources?.size).toBe(arrays.length);
      for (const [i, members] of arrays.entries()) {
        const valueId = ids[i]!;
        const expected = (members ? members.split(", ") : []).map(name => name === "none" ? { kind: "none" } : {
          kind: "some",
          target: { kind: "drawable", elementId: elements.find(e => e.name === name)!.id, geometryType: "point" }
        });
        expect(sources?.get(valueId)).toEqual({geometryType: "point", members: expected});
        expect(input.geometryCollectionNodes?.find(node => node.collectionValueId === valueId)).toMatchObject({
          optionalIterationSource: { geometryType: "point", members: expected }
        });
      }
    }
    for (const payload of [evaluateElementsReferencePayload(elements, options), await rust.evaluateInput(input)]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      const rows = result.forGroupGeneratedRows;
      expect(rows).toHaveLength(expectedCount);
      expect(new Set(rows.map(row => row.generatedElementId)).size).toBe(expectedCount);
      for (const [i, loop] of loops.entries()) {
        const expectedOccurrences = (arrays[i] ? arrays[i]!.split(", ") : []).map((_, iterationIndex) => [
          { templateForGroupId: loop.id, iterationIndex }
        ]);
        expect(rows.filter(row => row.forGroupId === loop.id).map(row => row.occurrencePath)).toEqual(expectedOccurrences);
      }
      for (const row of rows) expect(result.computedGeometry.get(row.generatedElementId)).toMatchObject({ kind: "point", x: 43, y: 0 });
    }
  };
  it.each(["root", "local", "imported"] as const)("preserves ordered presence and empty values for %s", async (owner) => {
    for (const members of ["A, none", "none, A", "none", "A", ""]) await verify(owner, [members]);
    await verify(owner, ["A"], "point[]");
  });
  it.each([
    ["root", false], ["root", true], ["local", false], ["local", true]
  ] as const)("#2535 reads the current optional point in %s (explicit carry: %s)", async (owner, carriesScalar) => {
    const points = [
      "nui 1", "point A = coordinate(x: 7, y: 1)", "point B = coordinate(x: 13, y: 2)",
      owner === "root" ? "point Fallback = coordinate(x: 83, y: 89)" : "point Fallback = coordinate(x: 131, y: 137)"
    ];
    for (const [members, coordinates, fallback] of [
      ["A, none, B", [[7, 1], [83, 89], [13, 2]], "Fallback"],
      ["A, none, B", [[7, 1], [83, 89], [13, 2]], "83"],
      ["B, none, A", [[13, 2], [83, 89], [7, 1]], "Fallback"],
      ["B, none, A", [[13, 2], [83, 89], [7, 1]], "83"],
      ["", [], "83"],
      ["none", [[83, 89]], "83"],
      ["unresolved", [null], "83"],
      // Existing Module publication is atomic on a failed body. The same
      // missing member does not clear the next root occurrence.
      ["unresolved, none", owner === "root" ? [null, [83, 89]] : [null, null], "83"],
      ["A, B", [[7, 1], [13, 2]], "1 / 0"],
      ["none", [null], "1 / 0"]
    ] as const) {
      const body = [
        "for item in items" + (carriesScalar ? " carry count: number = 0" : "") + " {",
        `  const selected: point = item ?? ${fallback === "Fallback" ? fallback : `coordinate(x: ${fallback}, y: 89)`}`,
        "  point Mark = offset(from: selected, dx: 0, dy: 0)",
        ...(carriesScalar ? ["  next count = count + 1"] : []), "}"
      ];
      const intro = [...points, ...(members.includes("unresolved") ? ["const unresolved: point? = none"] : [])];
      const source = owner === "root" ? [...intro, `const items: point?[] = [${members}]`, ...body] :
        [...intro, `const supplied: point?[] = [${members}]`, "module Scan(items: point?[]) {",
          "  point Fallback = coordinate(x: 83, y: 89)", ...body.map(text => "  " + text), "}", "instance S = Scan(items: supplied)"];
      const f = fixtureFromSource(source.join("\n"), true);
      const doc = f.compiled!.doc;
      const options = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex });
      expect(prepareRustEvaluation(f.elements, options).rustEligible).toBe(true);
      for (const output of [evaluateElementsReferencePayload(f.elements, options),
        await rust.evaluateInput(buildRustEvaluationInput(f.elements, options))]) {
        const result = evaluationPayloadToResult(output);
        const rows = result.forGroupGeneratedRows;
        expect(rows.map(row => row.iterationIndex)).toEqual(coordinates.map((_, index) => index));
        expect(rows.map(row => {
          const point = result.computedGeometry.get(row.generatedElementId);
          return point?.kind === "point" ? [point.x, point.y] : null;
        })).toEqual(coordinates);
        if (members === "none" && fallback === "1 / 0") {
          expect(result.errors.length + result.geometryValueErrors.length).toBeGreaterThan(0);
        } else if (!members.includes("unresolved")) {
          expect(result.errors).toEqual([]);
          expect(result.geometryValueErrors).toEqual([]);
        }
      }
    }
  });

  it.each(["root", "local"] as const)("#2535 isolates same-name binders and the following required binder in %s", async (owner) => {
    const inputs = [
      "point A = coordinate(x: 7, y: 1)",
      "point B = coordinate(x: 13, y: 2)",
      "const first: point?[] = [A, none]",
      "const second: point?[] = [none, B]",
      "const required: point[] = [B, A]"
    ];
    const loop = (collection: string, selection: string, marker: string) => [
      `for item in ${collection} {`,
      `  const selected: point = ${selection}`,
      `  point ${marker} = offset(from: selected, dx: 0, dy: 0)`,
      "}"
    ];
    const body = ["point Fallback = coordinate(x: 83, y: 89)",
      ...loop("first", "item ?? Fallback", "First"),
      ...loop("second", "item ?? Fallback", "Second"),
      ...loop("required", "item", "Required")];
    const source = owner === "root" ? ["nui 1", ...inputs, ...body] : [
      "nui 1", ...inputs,
      "module Scan(items: point?[]) {",
      "  point Fallback = coordinate(x: 83, y: 89)",
      ...loop("items", "item ?? Fallback", "Mark").map(line => "  " + line), "}",
      "module RequiredScan(items: point[]) {",
      ...loop("items", "item", "Mark").map(line => "  " + line), "}",
      "instance First = Scan(items: first)", "instance Second = Scan(items: second)",
      "instance Required = RequiredScan(items: required)"
    ];
    const f = fixtureFromSource(source.join("\n"), true);
    const doc = f.compiled!.doc;
    const options = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex });
    expect(prepareRustEvaluation(f.elements, options).rustEligible).toBe(true);
    for (const output of [evaluateElementsReferencePayload(f.elements, options),
      await rust.evaluateInput(buildRustEvaluationInput(f.elements, options))]) {
      const result = evaluationPayloadToResult(output);
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors).toEqual([]);
      const grouped = new Map<string, (readonly [number, number, number] | null)[]>();
      for (const row of result.forGroupGeneratedRows) {
        const point = result.computedGeometry.get(row.generatedElementId);
        const points = grouped.get(row.forGroupId) ?? [];
        points.push(point?.kind === "point" ? [row.iterationIndex, point.x, point.y] : null);
        grouped.set(row.forGroupId, points);
      }
      expect([...grouped.values()]).toEqual([
        [[0, 7, 1], [1, 83, 89]], [[0, 83, 89], [1, 13, 2]], [[0, 13, 2], [1, 7, 1]]
      ]);
    }
  });

  it.each([["line", false], ["line", true], ["path", false], ["path", true]] as const)(
    "#2537 transports a named optional %s plan to each local Module (carry: %s)", async (type, explicitCarry) => {
      const members = [["A", "none", "B"], ["B", "none", "A"], [], ["missing", "none"]];
      const source = [
        "nui 1",
        `line ${type === "line" ? "A" : "ALine"} = segment(start: (0, 1), end: (7, 1))`,
        `line ${type === "line" ? "B" : "BLine"} = segment(start: (0, 2), end: (13, 2))`,
        ...(type === "path" ? ["path A = from(source: ALine)", "path B = from(source: BLine)"] : []),
        `const missing: ${type}? = none`,
        ...members.map((group, i) => `const source${i}: ${type}?[] = [${group.join(", ")}]`),
        `const firstAlias: ${type}?[] = source0`,
        `module Scan(items: ${type}?[]) {`,
        `  for item in items${explicitCarry ? " carry count: number = 0" : ""} {`,
        "    point Mark = coordinate(x: 43, y: 0)",
        ...(explicitCarry ? ["    next count = count + 1"] : []),
        "  }", "}",
        ...members.map((_, i) => `instance M${i} = Scan(items: ${i === 0 ? "firstAlias" : `source${i}`})`)
      ].join("\n");
      const f = fixtureFromSource(source, true);
      const doc = f.compiled!.doc;
      expect(doc.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
      const options = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex });
      const loops = f.elements.filter(element => element.type === "forGroup");
      expect(loops).toHaveLength(members.length);
      // Build the wire IDs from the authored owners, not the runtime loop under test.
      const authoredId = (kind: "moduleDefinition" | "moduleInstance", name: string) => {
        const index = doc.statements.findIndex(statement => statement.kind === kind && statement.name === name);
        const id = doc.statementMap?.statementIdByStatementIndex?.get(index);
        if (!id) throw new Error(`Missing authored ${kind} ${name}`);
        return id;
      };
      const parameterId = `${authoredId("moduleDefinition", "Scan")}:parameter:0`;
      const valueIds = members.map((_, index) => {
        const instanceId = authoredId("moduleInstance", `M${index}`);
        return `module-collection:${instanceId.length}:${instanceId}${parameterId.length}:${parameterId}`;
      });
      expect(loops.map(loop => loop.iterationSourceValueId)).toEqual(valueIds);
      expect(prepareRustEvaluation(f.elements, options).rustEligible).toBe(true);
      const input = buildRustEvaluationInput(f.elements, options);
      const authoredElementIds = new Map(f.elements.filter(el => el.name === "A" || el.name === "B").map(el => [el.name, el.id]));
      expect(authoredElementIds.size).toBe(2);
      for (const [i, group] of members.entries()) {
        const valueId = valueIds[i]!;
        const plan = { geometryType: type, members: group.map(member =>
          member === "none" ? { kind: "none" } : member === "missing" ? { kind: "unavailable" } :
            { kind: "some", target: { kind: "drawable", geometryType: type, elementId: authoredElementIds.get(member) } }) };
        expect(options.optionalGeometryIterationSources?.get(valueId)).toEqual(plan);
        expect(input.geometryCollectionNodes?.find(node => node.collectionValueId === valueId))
          .toMatchObject({ optionalIterationSource: plan });
      }
      for (const output of [evaluateElementsReferencePayload(f.elements, options), await rust.evaluateInput(input)]) {
        const result = evaluationPayloadToResult(output);
        expect(result.errors).toEqual([]);
        expect(result.forGroupGeneratedRows).toHaveLength(8);
        for (const [i, loop] of loops.entries()) {
          const rows = result.forGroupGeneratedRows.filter(row => row.forGroupId === loop.id);
          expect(rows.map(row => row.iterationIndex)).toEqual(members[i]!.map((_, index) => index));
          for (const row of rows) expect(result.computedGeometry.get(row.generatedElementId))
            .toMatchObject({ kind: "point", x: 43, y: 0 });
        }
      }
    });

  it("keeps separate imported-instance owners and opposite member order", async () => {
    await verify("imported", ["A, none", "none, B"]);
  });
  it.each(["local", "imported"] as const)("follows a named alias and forward point/source in %s", async (owner) => {
    await verify(owner, ["A, none"], "point?[]", "forward-alias");
  });
  it("preserves an unavailable member, but stops an unavailable named source rather than treating it as empty", async () => {
    const evaluate = async (intro: string) => {
      const { compiled } = fixtureFromSource(`nui 1
point A = coordinate(x: 7, y: 1)
${intro}
${producer("point?[]")}
instance S = Scan(items: supplied)`, true);
      if (!compiled) throw new Error("source did not compile");
      const doc = compiled.doc;
      expect(doc.diagnostics.filter(d => d.severity === "error")).toEqual([]);
      const { elements, evaluationLimitIndex } = doc.document;
      const options = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex });
      expect(prepareRustEvaluation(elements, options).rustEligible).toBe(true);
      const loop = elements.find(e => e.type === "forGroup");
      expect(loop?.iterationSourceValueId).toBeTruthy();
      const valueId = loop!.iterationSourceValueId!;
      const wire = buildRustEvaluationInput(elements, options);
      return {
        valueId,
        plan: options.optionalGeometryIterationSources?.get(valueId),
        wirePlan: wire.geometryCollectionNodes?.find(node => node.collectionValueId === valueId),
        results: [evaluateElementsReferencePayload(elements, options), await rust.evaluateInput(wire)].map(payload => evaluationPayloadToResult(payload))
      };
    };
    const member = await evaluate("const unresolved: point? = none\nconst supplied: point?[] = [unresolved, none]");
    expect(member.plan).toEqual({ geometryType: "point", members: [{ kind: "unavailable" }, { kind: "none" }] });
    expect(member.wirePlan).toMatchObject({ optionalIterationSource: member.plan });
    for (const result of member.results) {
      expect(result.errors).toEqual([]);
      expect(result.forGroupGeneratedRows.map(row => row.iterationIndex)).toEqual([0, 1]);
    }

    const source = await evaluate("const originals: point?[] = [A, none]\nconst supplied: point?[] = if (true) { originals } else { [] }");
    expect(source.plan).toBeUndefined();
    expect(source.wirePlan).toBeUndefined();
    for (const result of source.results) {
      expect(result.forGroupGeneratedRows).toEqual([]);
      expect(result.errors).toEqual([expect.objectContaining({
        missingDependencyId: source.valueId, missingDependencyName: "items"
      })]);
    }
  });
});
