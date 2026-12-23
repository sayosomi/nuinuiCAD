import { projectCanvasLayerPresentation } from "../src/model/canvasLayerPresentation";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost
} from "@nuinuicad/nui-language/workspace";
import { buildRecordImport } from "./issue1439Support";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { moduleRecordCollectionBinderFieldIdForPath } from "@nuinuicad/nui-language";
import * as optionalIterationMembers from "../src/geometry/optionalIterationMembers";
import { renderHook, waitFor } from "@testing-library/react";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { emptyDocument, geometryValueOccurrenceKey } from "@nuinuicad/nui-language";
import { compileCanonicalText, compileFreshCanonicalText, regenerateCanonicalFromModel } from "@nuinuicad/nui-language/document";
import type { GeometryInputTarget } from "../src/types/geometry";
import { canvasGeneratedSelectionEligibility, canvasPresentationEligibleElementIds } from "../src/geometry/canvasDrawingBounds";
import { indexGeneratedCanvasSelection } from "../src/model/generatedCanvasSelection";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { useEvaluationEngine } from "../src/geometry/useEvaluationEngine";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import type { RustEvaluationTransport } from "../src/geometry/rustEvaluationRunner";
import {
  createRustStdioParityClient,
  fixtureFromSource,
  isRustEligibleFixture,
  normalizeParityPayload,
  optionsFor,
  runtimeDiagnosticsFor,
  type EvaluationFixture
} from "./evaluationParitySupport";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

let rustStdio: ReturnType<typeof createRustStdioParityClient>;

const expectCompiledWithoutErrors = (fixture: EvaluationFixture) => {
  if (!fixture.compiled) throw new Error("fixture has no compiled document");
  expect(fixture.compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
};

const evaluateBoth = async (fixture: EvaluationFixture) => {
  const options = optionsFor(fixture);
  const referencePayload = evaluateElementsReferencePayload(fixture.elements, options);
  const rustPayload = await rustStdio.evaluate(fixture.elements, options);
  expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(referencePayload));
  return {
    options,
    referencePayload,
    rustPayload,
    reference: evaluationPayloadToResult(referencePayload),
    rust: evaluationPayloadToResult(rustPayload)
  };
};

const elementNamed = (fixture: EvaluationFixture, name: string) => {
  const element = fixture.elements.find((candidate) => candidate.name === name);
  if (!element) throw new Error(`fixture has no element ${name}`);
  return element;
};

const geometryFor = (
  fixture: EvaluationFixture,
  result: ReturnType<typeof evaluationPayloadToResult>,
  name: string
) => result.computedGeometry.get(elementNamed(fixture, name).id);

const generatedLinesFor = (
  fixture: EvaluationFixture,
  result: ReturnType<typeof evaluationPayloadToResult>,
  name: string
) => result.forGroupGeneratedRows
  .filter((row) => row.templateElementId === elementNamed(fixture, name).id)
  .map((row) => {
    const geometry = result.computedGeometry.get(row.generatedElementId);
    if (geometry?.kind !== "line") throw new Error(`generated ${name} has no line geometry`);
    return { row, geometry };
  });

const geometryTargetsFor = (fixture: EvaluationFixture, consumerName: string): GeometryInputTarget[] => {
  const id = elementNamed(fixture, consumerName).id;
  const parameters = fixture.compiled?.doc.geometryInputTargetsByElementId?.get(id);
  return [...(parameters?.values() ?? [])].flatMap((value) =>
    Array.isArray(value) ? [...value] : [value as GeometryInputTarget]
  );
};

const sourceOrderFor = (fixture: EvaluationFixture, elementName: string) => {
  const id = elementNamed(fixture, elementName).id;
  return optionsFor(fixture).scalarExecutionPositionByElementId?.get(id) ??
    fixture.compiled?.doc.statementMap.byElementId.get(id)?.statementIndex ??
    -1;
};

const occurrenceTargetFor = (fixture: EvaluationFixture, consumerName: string) => {
  const target = geometryTargetsFor(fixture, consumerName).find((candidate) => candidate.kind === "forGroupOccurrence");
  if (!target || target.kind !== "forGroupOccurrence") {
    throw new Error(`${consumerName} has no canonical forGroupOccurrence target`);
  }
  return target;
};

const occurrencePointsFor = (
  fixture: EvaluationFixture,
  result: ReturnType<typeof evaluationPayloadToResult>,
  templateElementId: string
) => result.forGroupGeneratedRows
  .filter((row) => row.templateElementId === templateElementId)
  .map((row) => {
    const geometry = result.computedGeometry.get(row.generatedElementId);
    if (geometry?.kind !== "point") throw new Error("generated point occurrence has no point geometry");
    return { row, point: { x: geometry.x, y: geometry.y } };
  });

const scalarNumberFor = (
  fixture: EvaluationFixture,
  result: ReturnType<typeof evaluationPayloadToResult>,
  name: string
) => {
  const binding = fixture.compiled?.doc.bindingAnalysis?.catalog.bindings.find((candidate) => candidate.name === name);
  if (!binding) throw new Error(`fixture has no scalar binding ${name}`);
  return result.computedScalarBindings?.get(binding.id);
};

const recordsWith = (root: unknown, predicate: (record: Record<string, unknown>) => boolean) => {
  const matches: Record<string, unknown>[] = [];
  const visit = (value: unknown) => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (!value || typeof value !== "object") return;
    const record = value as Record<string, unknown>;
    if (predicate(record)) matches.push(record);
    Object.values(record).forEach(visit);
  };
  visit(root);
  return matches;
};

const issueMessagesFor = (result: ReturnType<typeof evaluationPayloadToResult>, elementName: string) =>
  result.errors.filter((error) => error.elementName === elementName).map((error) => error.message);

describe("statement-for drawable occurrence targets through persistent Rust stdio", () => {
  beforeAll(() => {
    rustStdio = createRustStdioParityClient(repoRoot);
  }, 120_000);

  afterAll(() => rustStdio?.dispose());

  const expectAuthoredIterationAliasTarget = (
    fixture: EvaluationFixture,
    mark: EvaluationFixture["elements"][number],
    loop: EvaluationFixture["elements"][number],
    alias: { statementId: string },
    parameterKey: "startPoint" | "baseLineIds",
    geometryType: "point" | "line" | "path"
  ) => {
    const input = buildRustEvaluationInput(fixture.elements, optionsFor(fixture));
    expect(input.bindingVersions?.forGroupOwners.find(owner => owner.elementId === loop.id))
      .toMatchObject({ moduleExecutionOwner: true });
    const origin = fixture.compiled?.doc.moduleMaterialization?.originByRuntimeElementId.get(loop.id);
    expect(origin?.kind).toBe("moduleBody");
    const path = origin!.runtimeInstancePath ?? origin!.instancePath;
    const occurrence = { sourceStatementId: alias.statementId, instancePath: path };
    const parameters = input.geometryInputTargets?.find(entry => entry.elementId === mark.id)?.parameters;
    const parameter = parameters?.find(value => value.parameterKey === parameterKey);
    expect(parameter, JSON.stringify(parameters)).toBeDefined();
    const exactTarget = { kind: "geometryValue", occurrence, geometryType };
    expect(parameter?.target).toEqual(parameterKey === "baseLineIds" ? [exactTarget] : exactTarget);
    expect(input.geometryValueProgram?.find(entry =>
      geometryValueOccurrenceKey(entry.occurrence) === geometryValueOccurrenceKey(occurrence))?.construction).toMatchObject({
      kind: "reference",
      target: { kind: "geometryValueForBinder", statementId: origin!.sourceStatementId,
        binderId: `module-iteration:${[...path, origin!.sourceStatementId].map(part => `${part.length}:${part}`).join("")}` }
    });
  };

  it.each([[false, "item"], [true, "renamedItem"]] as const)("#2495 preserves Module geometry binder aliases (with independent carry=%s)", async (ordered, binder) => {
    const fixture = fixtureFromSource([
      "nui 1",
      "module Scan(items: point[]) {",
      `  for ${binder} in items {`,
      `    const typed: point = ${binder}`,
      "    line Mark = segment(start: typed, end: (100, 0))",
      "  }",
      "}",
      ...(ordered ? [
        "for j in range(min: 0, max: 0, step: 1) carry counter: number = 0 {",
        "  next counter = counter + 1", "}"
      ] : []),
      "instance First = Scan(items: [(1, 2), (10, 20)])",
      "instance Second = Scan(items: [(21, 22)])",
      "instance Empty = Scan(items: [])"
    ].join("\n"), true);
    expectCompiledWithoutErrors(fixture);
    expect(fixture.compiled?.diagnostics.some(d => d.code === "undefined-geometry-reference")).toBe(false);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const input = buildRustEvaluationInput(fixture.elements, optionsFor(fixture));
    const aliasPlans = input.geometryValueProgram?.filter(entry => entry.construction.kind === "reference" &&
      entry.construction.target.kind === "geometryValueForBinder") ?? [];
    expect(aliasPlans).toHaveLength(3);
    expect(new Set(aliasPlans.map(entry => geometryValueOccurrenceKey(entry.occurrence))).size).toBe(3);
    const alias = [...fixture.compiled!.doc.moduleSemanticAnalysis!.definitionsByStatementId.values()]
      .find(definition => definition.name === "Scan")!.localGeometryValues.find(value => value.name === "typed")!;
    for (const instanceName of ["First", "Second", "Empty"]) {
      const instance = elementNamed(fixture, instanceName);
      const loop = fixture.elements.find(e => e.type === "forGroup" && e.parentGroupId === instance.id)!;
      const mark = fixture.elements.find(e => e.name === "Mark" && e.parentGroupId === loop.id)!;
      expectAuthoredIterationAliasTarget(fixture, mark, loop, alias, "startPoint", "point");
    }
    const { reference, rust, referencePayload, rustPayload } = await evaluateBoth(fixture);
    for (const [result, payload] of [[reference, referencePayload], [rust, rustPayload]] as const) {
      const actual: [string, number, number, number][] = [];
      for (const instanceName of ["First", "Second"]) {
        const instance = elementNamed(fixture, instanceName);
        const loop = fixture.elements.find(e => e.type === "forGroup" && e.parentGroupId === instance.id);
        expect(loop).toBeDefined();
        const mark = fixture.elements.find(e => e.name === "Mark" && e.parentGroupId === loop?.id);
        expect(mark).toBeDefined();
        const rows = result.forGroupGeneratedRows.filter(row => row.templateElementId === mark?.id);
        for (const row of rows) {
          const geometry = result.computedGeometry.get(row.generatedElementId);
          if (geometry?.kind !== "line") throw new Error(`No generated line for ${instanceName}/${row.iterationIndex}`);
          expect(row.occurrencePath).toEqual([{ templateForGroupId: loop!.id, iterationIndex: row.iterationIndex }]);
          expect(row.generatedElementId).toBe(`${mark!.id}@${loop!.id}:${row.iterationIndex}`);
          expect(geometry.end).toMatchObject({ x: 100, y: 0 });
          actual.push([instanceName, row.iterationIndex, geometry.start.x, geometry.start.y]);
        }
      }
      expect(actual).toEqual([["First", 0, 1, 2], ["First", 1, 10, 20], ["Second", 0, 21, 22]]);
      expect(result.forGroupGeneratedRows).toHaveLength(3);
      expect(result.errors).toEqual([]);
      expect(runtimeDiagnosticsFor(fixture, payload)).toEqual([]);
    }
  });

  it.each(["line", "path"] as const)("#2495 offsets each Module %s alias in its own iteration", async type => {
    const fixture = fixtureFromSource([
      "nui 1",
      "line A = segment(start: (0, 0), end: (4, 0))",
      "line B = segment(start: (10, 3), end: (16, 3))",
      "line C = segment(start: (30, 8), end: (39, 8))",
      `module Scan(items: ${type}[]) {`,
      "  for item in items {",
      `    const typed: ${type} = item`,
      "    line Mark = offset(sources: [typed], distance: 2, side: @left, closed: false, suppressTrimWarnings: false)",
      "  }",
      "}",
      "instance First = Scan(items: [A, B])",
      "instance Second = Scan(items: [C])"
    ].join("\n"), true);
    expectCompiledWithoutErrors(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const alias = [...fixture.compiled!.doc.moduleSemanticAnalysis!.definitionsByStatementId.values()]
      .find(definition => definition.name === "Scan")!.localGeometryValues.find(value => value.name === "typed")!;
    for (const instanceName of ["First", "Second"]) {
      const instance = elementNamed(fixture, instanceName);
      const loop = fixture.elements.find(e => e.type === "forGroup" && e.parentGroupId === instance.id)!;
      const mark = fixture.elements.find(e => e.name === "Mark" && e.parentGroupId === loop.id)!;
      expectAuthoredIterationAliasTarget(fixture, mark, loop, alias, "baseLineIds", type);
    }
    const { reference, rust, referencePayload, rustPayload } = await evaluateBoth(fixture);
    for (const [result, payload] of [[reference, referencePayload], [rust, rustPayload]] as const) {
      const actual = result.forGroupGeneratedRows.map(row => {
        const output = result.computedGeometry.get(row.generatedElementId);
        if (output?.kind !== "offsetLine") throw new Error(`missing Offset for ${row.generatedElementId}`);
        return [row.iterationIndex, output.segments.map(segment => [segment.start.x, segment.start.y, segment.end.x, segment.end.y])];
      });
      expect(actual).toEqual([[0, [[0, 2, 4, 2]]], [1, [[10, 5, 16, 5]]], [0, [[30, 10, 39, 10]]]]);
      expect(runtimeDiagnosticsFor(fixture, payload)).toEqual([]);
    }
  });

  it.each(["ordinary", "alias-generic", "alias-ordered"] as const)(
    "#2495 preserves the root control in its real route (%s)", async mode => {
      const alias = mode !== "ordinary";
      const ordered = mode === "alias-ordered";
      const fixture = fixtureFromSource([
        "nui 1", "const items: point[] = [(1, 2), (10, 20)]",
        ordered ? "for item in items carry counter: number = 0 {" : "for item in items {",
        ...(alias ? ["  const typed: point = item"] : []),
        alias ? "  line Mark = segment(start: typed, end: (100, 0))" : "  point Mark = coordinate(x: 43, y: 0)",
        ...(ordered ? ["  next counter = counter + 1"] : []),
        "}",
        ...(ordered ? ["point Count = coordinate(x: counter, y: 0)"] : [])
      ].join("\n"), true);
      expectCompiledWithoutErrors(fixture);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const mark = elementNamed(fixture, "Mark");
      const targetLoop = fixture.elements.find(element => element.type === "forGroup" && element.id === mark.parentGroupId);
      if (!targetLoop) throw new Error("root Mark must belong to the tested for group");
      const input = buildRustEvaluationInput(fixture.elements, optionsFor(fixture));
      const owner = input.bindingVersions?.forGroupOwners.find(entry => entry.elementId === targetLoop.id);
      const plan = input.bindingVersions?.immutableForGroups?.find(entry => entry.ownerStatementId === targetLoop.id);
      if (ordered) {
        expect(owner).toMatchObject({ elementId: targetLoop.id });
        expect(plan?.carries).toHaveLength(1);
      } else {
        expect(owner).toBeUndefined();
        expect(plan).toBeUndefined();
      }
      const { reference, rust } = await evaluateBoth(fixture);
      for (const result of [reference, rust]) {
        if (alias) {
          expect(generatedLinesFor(fixture, result, "Mark").map(({ row, geometry }) =>
            [row.iterationIndex, geometry.start.x, geometry.start.y])).toEqual([[0, 1, 2], [1, 10, 20]]);
        } else {
          expect(occurrencePointsFor(fixture, result, mark.id)
            .map(({ row, point }) => [row.iterationIndex, point.x, point.y])).toEqual([[0, 43, 0], [1, 43, 0]]);
        }
        if (ordered) expect(geometryFor(fixture, result, "Count")).toMatchObject({ kind: "point", x: 2, y: 0 });
        expect(result.errors).toEqual([]);
      }
    });

  it("#2495 preserves private aliases and rejects narrowing path to line", () => {
    const compile = (declaration: string, use: string, suffix: readonly string[] = []) => () => fixtureFromSource([
      "nui 1", "line A = segment(start: (0, 0), end: (4, 0))",
      "module Scan(items: path[]) {", "  for item in items {", declaration, use, "  }", "}",
      "instance First = Scan(items: [A])", ...suffix
    ].join("\n"), true);
    const offset = "    line Mark = offset(sources: [typed], distance: 2, side: @left, closed: false)";
    expect(compile("    const typed: line = item", offset)).toThrow("module-geometry-type-mismatch");
    expect(compile("    const typed: path = item", offset, [
      "line Leak = offset(sources: [First.typed], distance: 2, side: @left, closed: false)"
    ])).toThrow("module-undefined-export");
  });

  it("#2495 distinguishes same-spelling aliases in separate Module loop scopes", async () => {
    const fixture = fixtureFromSource([
      "nui 1", "module Scan(left: point[], right: point[]) {",
      "  for item in left {", "    const typed: point = item",
      "    line Left = segment(start: typed, end: (100, 0))", "  }",
      "  for item in right {", "    const typed: point = item",
      "    line Right = segment(start: typed, end: (100, 0))", "  }", "}",
      "instance One = Scan(left: [(1, 2)], right: [(31, 32)])"
    ].join("\n"), true);
    expectCompiledWithoutErrors(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const aliases = [...fixture.compiled!.doc.moduleSemanticAnalysis!.definitionsByStatementId.values()]
      .find(definition => definition.name === "Scan")!.localGeometryValues.filter(value => value.name === "typed");
    expect(aliases).toHaveLength(2);
    for (const [index, name] of ["Left", "Right"].entries()) {
      const mark = elementNamed(fixture, name);
      const loop = fixture.elements.find(e => e.id === mark.parentGroupId)!;
      expectAuthoredIterationAliasTarget(fixture, mark, loop, aliases[index]!, "startPoint", "point");
    }
    const { reference, rust } = await evaluateBoth(fixture);
    for (const result of [reference, rust]) {
      expect(generatedLinesFor(fixture, result, "Left").map(({ geometry }) => [geometry.start.x, geometry.start.y])).toEqual([[1, 2]]);
      expect(generatedLinesFor(fixture, result, "Right").map(({ geometry }) => [geometry.start.x, geometry.start.y])).toEqual([[31, 32]]);
      expect(result.errors).toEqual([]);
    }
  });

  it("#2495 does not resolve a missing name through an adjacent valid alias", () => {
    const source = [
      "nui 1", "module Scan(items: point[]) {", "  for item in items {",
      "    const typed: point = item",
      "    line Mark = segment(start: missing, end: (100, 0))", "  }", "}",
      "instance One = Scan(items: [(1, 2)])"
    ].join("\n");
    expect(() => fixtureFromSource(source, true)).toThrow("module-undefined-geometry-reference");
  });

  it("#2519 reads exact named required Record arguments without borrowing a sibling instance", async () => {
    const fixture = fixtureFromSource([
      "nui 1", "record Pair(x: number)", "const A: Pair = Pair(x: 7)", "const B: Pair = Pair(x: 23)",
      "const Alias: Pair = A", "const forward: Pair[] = [A, B]", "const reverse: Pair[] = [B, A]", "const empty: Pair[] = []",
      "const repeated: Pair[] = [A, A]", "const viaAlias: Pair[] = [Alias, B]", "const substituted: Pair[] = [Pair(x: 93), B]",
      "module Scan(items: Pair[]) {", "  for item in items {",
      "    point Mark = coordinate(x: item.x, y: 0)", "  }", "}",
      "instance One = Scan(items: forward)", "instance Two = Scan(items: reverse)",
      "instance Empty = Scan(items: empty)", "instance Repeat = Scan(items: repeated)",
      "instance ViaAlias = Scan(items: viaAlias)", "instance Substitute = Scan(items: substituted)",
      "instance Shared = Scan(items: forward)"
    ].join("\n"), true);
    expectCompiledWithoutErrors(fixture);
    const { reference, rust, options } = await evaluateBoth(fixture);
    const loops = fixture.elements.filter(element => element.type === "forGroup");
    expect(loops).toHaveLength(7);
    for (const result of [reference, rust]) {
      for (const [index, expected] of [
        [0, [7, 23]], [1, [23, 7]], [2, []], [3, [7, 7]], [4, [7, 23]], [5, [93, 23]], [6, [7, 23]]
      ] as const) {
        const mark = fixture.elements.find(element => element.parentGroupId === loops[index]?.id && element.type === "freePoint");
        if (!mark) throw new Error("missing exact Module loop body");
        expect(result.forGroupGeneratedRows.filter(row => row.templateElementId === mark.id)
          .map(row => {
            const point = result.computedGeometry.get(row.generatedElementId);
            return point?.kind === "point" ? point.x : null;
          })).toEqual(expected);
      }
      // #2533 resolves ViaAlias without relaxing the per-call validation below.
      expect(result.errors).toEqual([]);
    }
    const wire = buildRustEvaluationInput(fixture.elements, options);
    const owners = wire.elements.filter(element => element.type === "forGroup");
    const values = wire.bindingVersions?.collectionValues ?? [];
    const first = values.find(entry => entry.valueId === owners[0]?.iterationSourceValueId && entry.kind === "alias");
    const second = values.find(entry => entry.valueId === owners[1]?.iterationSourceValueId && entry.kind === "alias");
    if (first?.kind !== "alias" || second?.kind !== "alias") throw new Error("missing instance-specific aliases");
    const redirected = structuredClone(wire);
    const edge = redirected.bindingVersions?.collectionValues?.find(entry => entry.valueId === first.valueId);
    if (edge?.kind !== "alias") throw new Error("missing cloned edge");
    edge.targetValueId = second.targetValueId;
    await expect(rustStdio.evaluateInput(redirected)).rejects.toThrow();
    const requiredLiteral = (input: typeof wire) => {
      const node = input.bindingVersions?.collectionValues?.find(entry => entry.valueId === first.targetValueId);
      if (node?.kind !== "literal" || node.members.length !== 2) throw new Error("missing exact required caller literal");
      return node;
    };
    const reversed = structuredClone(wire);
    requiredLiteral(reversed).members.reverse();
    await expect(rustStdio.evaluateInput(reversed)).rejects.toThrow();
    const proof = wire.bindingVersions?.moduleRequiredRecordCallerAuthority;
    expect(proof?.filter(caller => caller.sourceValueId.startsWith("statement:typedDeclaration:"))).toHaveLength(6);
    expect(proof?.filter(caller => caller.sourceValueId.startsWith("record-iteration-fields:"))).toHaveLength(1);
    expect(proof?.filter(caller => caller.sourceValueId === first.targetValueId)).toHaveLength(1);
    const mutatedDuplicate = structuredClone(wire);
    const repeatedMembers = requiredLiteral(mutatedDuplicate).members;
    repeatedMembers[1] = repeatedMembers[0]!;
    await expect(rustStdio.evaluateInput(mutatedDuplicate)).rejects.toThrow();
    const missing = structuredClone(wire);
    requiredLiteral(missing).members.pop();
    await expect(rustStdio.evaluateInput(missing)).rejects.toThrow();
    const other = values.find(entry => entry.valueId === owners[5]?.iterationSourceValueId);
    const otherCaller = other?.kind === "alias" ? values.find(entry => entry.valueId === other.targetValueId) : undefined;
    if (otherCaller?.kind !== "literal" || !otherCaller.members[0]) throw new Error("missing separate same-nominal member");
    const substituted = structuredClone(wire);
    requiredLiteral(substituted).members[0] = otherCaller.members[0];
    await expect(rustStdio.evaluateInput(substituted)).rejects.toThrow();
    const missingProof = structuredClone(wire);
    delete missingProof.bindingVersions?.moduleRequiredRecordCallerAuthority;
    await expect(rustStdio.evaluateInput(missingProof)).rejects.toThrow();
    const escaped = structuredClone(wire);
    const entries = escaped.scalarExpressionPayload?.numericBindings ?? [];
    const firstRead = entries.find(entry => entry.elementId === fixture.elements.find(element => element.parentGroupId === owners[0]?.id && element.type === "freePoint")?.id);
    const secondRead = entries.find(entry => entry.elementId === fixture.elements.find(element => element.parentGroupId === owners[1]?.id && element.type === "freePoint")?.id);
    if (firstRead?.typedExpression?.kind !== "reference" || secondRead?.typedExpression?.kind !== "reference") {
      throw new Error("missing exact per-instance field reads");
    }
    firstRead.typedExpression.bindingId = secondRead.typedExpression.bindingId;
    await expect(rustStdio.evaluateInput(escaped)).rejects.toThrow(/inactive owner/);
    const indirect = structuredClone(wire);
    const original = indirect.scalarExpressionPayload?.numericBindings?.find(entry => entry.elementId === firstRead.elementId);
    if (original?.typedExpression?.kind !== "reference") throw new Error("missing direct field root");
    const left = original.typedExpression;
    original.typedExpression = {
      kind: "binary", operator: "+", left,
      right: { kind: "numberLiteral", value: 0, type: { kind: "number" }, span: left.span },
      type: { kind: "number" }, span: left.span
    };
    await expect(rustStdio.evaluateInput(indirect)).rejects.toThrow(/inactive owner/);
  });

  it.each([
    ["[A, none]", [7, 83]], ["[none, A]", [83, 7]], ["[Pair(x: 0), none]", [0, 83]],
    ["[none]", [83]], ["[]", []]
  ] as const)("#2519 reads optional Module Record members for %s", async (members, expected) => {
    const fixture = fixtureFromSource([
      "nui 1", "record Pair(x: number)", "const A: Pair = Pair(x: 7)", "const Bad: Pair = Pair(x: 1 / 0)",
      `const supplied: Pair?[] = ${members}`, "module Scan(items: Pair?[]) {", "  for item in items {",
      "    point Mark = coordinate(x: item?.x ?? 83, y: 0)", "  }", "}",
      "instance S = Scan(items: supplied)"
    ].join("\n"), true);
    const { reference, rust } = await evaluateBoth(fixture);
    for (const result of [reference, rust]) {
      expect(result.forGroupGeneratedRows.map(row => {
        const point = result.computedGeometry.get(row.generatedElementId);
        return point?.kind === "point" ? point.x : null;
      })).toEqual(expected);
      expect(result.errors).toHaveLength(expected.some(value => value === null) ? 1 : 0);
    }
  });

  it.each([["[Bad, none]", 0], ["[none, Bad]", 1]] as const)(
    "#2519 retains the failed field and preserves atomic Module publication for %s", async (members, failedIndex) => {
      const fixture = fixtureFromSource([
        "nui 1", "record Pair(x: number)", "const Bad: Pair = Pair(x: 1 / 0)", "const Zero: Pair = Pair(x: 0)",
        `const bad: Pair?[] = ${members}`, "const absent: Pair?[] = [none]", "const present: Pair?[] = [Zero, none]",
        "module Scan(items: Pair?[]) {", "  for item in items {",
        "    point Mark = coordinate(x: item?.x ?? 83, y: 0)", "  }", "}",
        "instance Failing = Scan(items: bad)", "instance Absent = Scan(items: absent)", "instance Present = Scan(items: present)"
      ].join("\n"), true);
      const { reference, rust } = await evaluateBoth(fixture);
      const loops = fixture.elements.filter(element => element.type === "forGroup");
      for (const result of [reference, rust]) {
        const rows = loops.map(loop => result.forGroupGeneratedRows.filter(row => row.forGroupId === loop.id));
        expect(rows.map(group => group.map(row => {
          const point = result.computedGeometry.get(row.generatedElementId);
          return point?.kind === "point" ? [point.x, point.y] : null;
        }))).toEqual([[null, null], [[83, 0]], [[0, 0], [83, 0]]]);
        expect(result.errors).toEqual([expect.objectContaining({
          elementId: rows[0]![failedIndex]!.generatedElementId,
          message: expect.stringContaining("0での除算")
        })]);
      }
    });

  it("#2519 shares explicit none when root and Module both use the same inline caller", async () => {
    const fixture = fixtureFromSource([
      "nui 1", "record Pair(x: number)", "const shared: Pair?[] = [Pair(x: 7), none]",
      "for item in shared {", "  point RootMark = coordinate(x: item?.x ?? 83, y: 0)", "}",
      "module Scan(items: Pair?[]) {", "  for item in items {",
      "    point ModuleMark = coordinate(x: item?.x ?? 83, y: 0)", "  }", "}",
      "instance S = Scan(items: shared)"
    ].join("\n"), true);
    const { options, reference, rust } = await evaluateBoth(fixture);
    const graph = buildRustEvaluationInput(fixture.elements, options).bindingVersions!;
    const callers = graph.moduleOptionalRecordCallerAuthority ?? [];
    expect(callers).toHaveLength(1);
    const noneId = callers[0]!.members[1]!.valueId;
    expect(graph.collectionValues?.filter(value => value.valueId === noneId)).toEqual([{ kind: "none", valueId: noneId }]);
    for (const result of [reference, rust]) {
      expect(result.errors).toEqual([]);
      expect(result.forGroupGeneratedRows.map(row => {
        const point = result.computedGeometry.get(row.generatedElementId);
        return point?.kind === "point" ? point.x : null;
      })).toEqual([7, 83, 7, 83]);
    }
  });

  it("#2519 independently validates optional caller and member order, sharing one caller proof", async () => {
    const fixture = fixtureFromSource([
      "nui 1", "record Pair(x: number)", "const A: Pair = Pair(x: 7)", "const B: Pair = Pair(x: 23)",
      "const supplied: Pair?[] = [A, none]", "const second: Pair?[] = [B, none]",
      "module Scan(items: Pair?[]) {", "  for item in items {",
      "    point Mark = coordinate(x: item?.x ?? 83, y: 0)", "  }", "}",
      "instance One = Scan(items: supplied)", "instance Another = Scan(items: supplied)",
      "instance Two = Scan(items: second)"
    ].join("\n"), true);
    const { reference, rust, options } = await evaluateBoth(fixture);
    for (const result of [reference, rust]) {
      expect(result.errors).toEqual([]);
      expect(result.forGroupGeneratedRows.map(row => {
        const point = result.computedGeometry.get(row.generatedElementId);
        return point?.kind === "point" ? point.x : null;
      })).toEqual([7, 83, 7, 83, 23, 83]);
    }
    const wire = buildRustEvaluationInput(fixture.elements, options);
    const ids = wire.bindingVersions?.moduleRecordIterationAuthority ?? [];
    const callers = wire.bindingVersions?.moduleOptionalRecordCallerAuthority ?? [];
    expect(ids).toHaveLength(3);
    expect(callers).toHaveLength(2);
    expect(ids[0]?.callerSourceValueId).toBe(ids[1]?.callerSourceValueId);
    for (const variant of ["wrong caller", "member order", "wrong none", "missing member", "missing none", "wrong ordinal"] as const) {
      const changed = structuredClone(wire);
      const versions = changed.bindingVersions!;
      const loop = changed.elements.find(element => element.id === ids[0]!.elementId);
      if (loop?.type !== "forGroup" || !loop.iterationRecordProjection?.optionalMemberValueIds) throw new Error("missing optional projection");
      const members = [...loop.iterationRecordProjection.optionalMemberValueIds];
      if (variant === "wrong caller") {
        const alias = versions.collectionValues?.find(value => value.valueId === ids[0]!.parameterValueId);
        if (alias?.kind !== "alias") throw new Error("missing named caller alias");
        alias.targetValueId = ids[2]!.callerSourceValueId;
        loop.iterationRecordProjection.optionalMemberValueIds = callers[1]!.members.map(member => member.valueId);
      } else if (variant === "member order") {
        loop.iterationRecordProjection.optionalMemberValueIds = members.reverse();
      } else {
        const collections = versions.collectionValues ?? [];
        if (variant === "wrong ordinal") {
          const caller = collections.find(value => value.valueId === ids[0]!.callerSourceValueId);
          if (caller?.kind !== "literal" || caller.members[0]?.kind !== "literal") throw new Error("missing ordinal scaffold");
          caller.members[0].value = { kind: "number", value: 1 };
        } else {
          versions.collectionValues = variant === "missing member" || variant === "missing none"
            ? collections.filter(value => value.valueId !== members[variant === "missing none" ? 1 : 0])
            : collections.map(value => value.valueId === members[0] ? { kind: "none", valueId: value.valueId } : value);
        }
      }
      await expect(rustStdio.evaluateInput(changed), variant).rejects.toThrow();
    }
    const alias = fixtureFromSource([
      "nui 1", "record Pair(x: number)", "const A: Pair = Pair(x: 7)", "const Alias: Pair = A",
      "const supplied: Pair?[] = [Alias, none]", "module Scan(items: Pair?[]) {", "for item in items {",
      "point Mark = coordinate(x: item?.x ?? 83, y: 0)", "}", "}", "instance S = Scan(items: supplied)"
    ].join("\n"), true);
    const unsupported = buildRustEvaluationInput(alias.elements, optionsFor(alias));
    expect(unsupported.bindingVersions?.moduleOptionalRecordCallerAuthority).toBeUndefined();
    expect(unsupported.bindingVersions?.moduleRecordIterationAuthority).toBeUndefined();
  });

  it("#2519 refuses a same-shaped but different nominal caller Record", () => {
    expect(() => fixtureFromSource([
      "nui 1", "record Pair(x: number)", "record Other(x: number)",
      "const A: Other = Other(x: 7)", "const caller: Other[] = [A]",
      "module Scan(items: Pair[]) {", "  for item in items {",
      "    point Mark = coordinate(x: item.x, y: 0)", "  }", "}",
      "instance Wrong = Scan(items: caller)"
    ].join("\n"), true)).toThrow(/array-argument-type-mismatch/);
  });

  it.each([false, true])("#2519 uses an imported Record and Module (optional=%s)", async optional => {
    const type = optional ? "Pair?" : "Pair";
    const read = optional ? "item?.x ?? 83" : "item.x";
    const source = [
      "nui 1", 'import "./parts.nui" as lib',
      "const A: lib::Pair = lib::Pair(x: 7)", "const B: lib::Pair = lib::Pair(x: 23)",
      `const caller: lib::${type}[] = [A, ${optional ? "none" : "B"}]`, "instance Use = lib::Scan(items: caller)"
    ].join("\n");
    const library = [
      "nui 1", "export record Pair(x: number)", `export module Scan(items: ${type}[]) {`,
      "  for item in items {", `    point Mark = coordinate(x: ${read}, y: 0)`, "  }", "}"
    ].join("\n");
    // Prove the public imported nominal type and Module call without a selected field.
    const fixed = await buildRecordImport(source, { "parts.nui": library.replace(read, "43") }, undefined, true);
    expect(fixed.errors).toEqual([]);
    expect(fixed.compiled.bindingVersions?.moduleRecordIterationAuthority).toBeUndefined();
    const { compiled, errors } = await buildRecordImport(source, { "parts.nui": library }, undefined, true);
    expect(errors).toEqual([]);
    if (!compiled.document || !compiled.statementMap || compiled.majorVersion === null) throw new Error("missing canonical imported fixture");
    const options = buildEvaluationOptions({ compiledDocument: { ...compiled, document: compiled.document,
      statementMap: compiled.statementMap, majorVersion: compiled.majorVersion } });
    const elements = compiled.document.elements;
    const wire = buildRustEvaluationInput(elements, options);
    expect(wire.bindingVersions?.moduleRecordIterationAuthority).toHaveLength(1);
    for (const payload of [evaluateElementsReferencePayload(elements, options), await rustStdio.evaluateInput(wire)]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expect(result.forGroupGeneratedRows.map(row => {
        const point = result.computedGeometry.get(row.generatedElementId);
        return point?.kind === "point" ? point.x : null;
      })).toEqual([7, optional ? 83 : 23]);
    }
  });

  it.each(["generic", "ordered"] as const)("#2496 preserves a required Record alias in the real %s loop", async route => {
    const ordered = route === "ordered";
    const fixture = fixtureFromSource([
      "nui 1", "record Pair(x: number, label: string)",
      'const items: Pair[] = [Pair(x: 7, label: "one"), Pair(x: 23, label: "two")]',
      ordered ? "for item in items carry marker: number = 0 {" : "for item in items {",
      "  const typed: Pair = item",
      "  point Mark = coordinate(x: typed.x, y: 0)",
      ...(ordered ? ["  next marker = marker + 1"] : []),
      "}",
      ...(ordered ? ["point Count = coordinate(x: marker, y: 0)"] : [])
    ].join("\n"), true);
    expectCompiledWithoutErrors(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const mark = elementNamed(fixture, "Mark");
    const input = buildRustEvaluationInput(fixture.elements, optionsFor(fixture));
    const loop = input.elements.find(element => element.id === mark.parentGroupId && element.type === "forGroup");
    const ids = fixture.compiled?.doc.statementMap.statementIdByStatementIndex;
    const nominal = ids?.get(1);
    const items = ids?.get(2);
    if (!loop || loop.type !== "forGroup" || !nominal || !items) throw new Error("missing exact record loop");
    const fieldPath = [{ recordStatementId: nominal, fieldIndex: 0 }];
    const fieldId = moduleRecordCollectionBinderFieldIdForPath([], `binding:iteration:${loop.id}`, fieldPath);
    expect(loop.iterationSourceValueId).toBe(items);
    expect(loop.iterationElementValueType).toEqual({ kind: "record", identity: nominal, name: "Pair" });
    expect(loop.iterationRecordProjection?.typeIdentity).toBe(nominal);
    expect(loop.iterationRecordProjection?.fields).toContainEqual({
      ...fieldPath[0], fieldPath, bindingId: fieldId, type: { kind: "number" }
    });
    const x = input.scalarExpressionPayload?.numericBindings
      .find(binding => binding.elementId === mark.id && binding.parameterKey === "x");
    expect(x?.typedExpression).toMatchObject({ kind: "reference", bindingId: fieldId, type: { kind: "number" } });
    const owner = input.bindingVersions?.forGroupOwners.find(candidate => candidate.elementId === loop.id);
    const plan = input.bindingVersions?.immutableForGroups?.find(candidate => candidate.ownerStatementId === loop.id);
    if (ordered) {
      expect(owner?.iterationBindingId).toBe(`binding:iteration:${loop.id}`);
      expect(plan?.carries).toHaveLength(1);
    } else {
      expect(owner).toBeUndefined();
      expect(plan).toBeUndefined();
    }
    const { reference, rust, referencePayload, rustPayload } = await evaluateBoth(fixture);
    for (const [result, payload] of [[reference, referencePayload], [rust, rustPayload]] as const) {
      expect(occurrencePointsFor(fixture, result, mark.id).map(({ row, point }) =>
        [row.iterationIndex, row.generatedElementId, point])).toEqual([7, 23].map((value, index) =>
          [index, `${mark.id}@${loop.id}:${index}`, { x: value, y: 0 }]));
      if (ordered) expect(geometryFor(fixture, result, "Count")).toMatchObject({ kind: "point", x: 2, y: 0 });
      expect(result.errors).toEqual([]);
      expect(runtimeDiagnosticsFor(fixture, payload)).toEqual([]);
    }
  });

  it.each([
    ["[Pair(x: 7), none]", [43, 43]],
    ["[none, Pair(x: 7)]", [43, 43]],
    ["[]", []]
  ] as const)("#2496 retains an optional alias without changing iteration %s", async (members, expected) => {
    const fixture = fixtureFromSource([
      "nui 1", "record Pair(x: number)",
      `const items: Pair?[] = ${members}`,
      "for item in items {", "  const typed: Pair? = item",
      "  point Mark = coordinate(x: 43, y: 0)", "}"
    ].join("\n"), true);
    expectCompiledWithoutErrors(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const doc = fixture.compiled!.doc;
    const ids = doc.statementMap.statementIdByStatementIndex!;
    const nominal = ids.get(1);
    const loopId = ids.get(3);
    expect(nominal).toBeDefined();
    expect(loopId).toBeDefined();
    const alias = doc.sourceLexicalNamespace?.recordSemanticAnalysis?.valuesByStatementIndex.get(4);
    expect(alias?.typeIdentity).toBe(nominal);
    expect(alias?.reference).toMatchObject({
      iterationStatementId: loopId,
      valueType: { kind: "optional", valueType: { kind: "record", identity: nominal } }
    });
    const { reference, rust, referencePayload, rustPayload } = await evaluateBoth(fixture);
    const template = elementNamed(fixture, "Mark").id;
    for (const [result, payload] of [[reference, referencePayload], [rust, rustPayload]] as const) {
      expect(occurrencePointsFor(fixture, result, template).map(({ row, point }) =>
        [row.iterationIndex, point])).toEqual(expected.map((x, index) => [index, { x, y: 0 }]));
      expect(runtimeDiagnosticsFor(fixture, payload)).toEqual([]);
    }
  });

  const optionalAliasMembers = [
    { items: "[Pair(x: 7), none]", expected: [7, 83] },
    { items: "[none, Pair(x: 7)]", expected: [83, 7] },
    { items: "[Pair(x: 0), none]", expected: [0, 83] },
    { items: "[Pair(x: 7), Pair(x: 7)]", expected: [7, 7] },
    { items: "[]", expected: [] }
  ];
  const optionalAliasCases = optionalAliasMembers.flatMap(test => [false, true].map(ordered => ({ ...test, ordered })));
  it.each(optionalAliasCases)("#2496 reads the active optional Record alias $items (ordered=$ordered)", async ({ items, expected, ordered }) => {
    const fixture = fixtureFromSource([
      "nui 1", "record Pair(x: number)", `const items: Pair?[] = ${items}`,
      ordered ? "for item in items carry count: number = 0 {" : "for item in items {",
      "  const typed: Pair? = item", "  point Mark = coordinate(x: typed?.x ?? 83, y: 0)",
      ...(ordered ? ["  next count = count + 1"] : []), "}"
    ].join("\n"), true);
    expectCompiledWithoutErrors(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const mark = elementNamed(fixture, "Mark");
    const options = optionsFor(fixture);
    const wire = buildRustEvaluationInput(fixture.elements, options);
    const loop = wire.elements.find(element => element.id === mark.parentGroupId);
    const recordId = fixture.compiled!.doc.statementMap.statementIdByStatementIndex?.get(1);
    const alias = fixture.compiled!.doc.sourceLexicalNamespace?.recordSemanticAnalysis?.valuesByStatementIndex.get(4);
    if (!loop || !recordId || !alias || !wire.bindingVersions) throw new Error("missing authored alias/loop proof");
    const fieldPath = [{ recordStatementId: recordId, fieldIndex: 0 }];
    const bindingId = moduleRecordCollectionBinderFieldIdForPath([], `binding:iteration:${loop.id}`, fieldPath);
    expect(alias.reference).toMatchObject({
      iterationStatementId: loop.id, targetTypeIdentity: recordId,
      valueType: { kind: "optional", valueType: { kind: "record", identity: recordId } }
    });
    expect(wire.bindingVersions.forGroupOwners.some(owner => owner.elementId === loop.id)).toBe(ordered);
    expect(wire.bindingVersions.immutableForGroups?.some(owner => owner.ownerStatementId === loop.id) ?? false).toBe(ordered);
    expect(wire.bindingVersions.versions.some(version => version.bindingId === bindingId)).toBe(false);
    const aliasValueId = `record-value:${JSON.stringify([[], alias.statementId])}`;
    expect(wire.bindingVersions.collectionValues?.some(value =>
      value.kind === "recordField" && value.sourceValueId === aliasValueId)).toBe(false);
    expect(loop.iterationRecordProjection).toMatchObject({
      typeIdentity: recordId,
      fields: [{ ...fieldPath[0], bindingId, fieldPath, type: { kind: "optional", valueType: { kind: "number" } } }]
    });
    expect(loop.iterationRecordProjection?.optionalMemberValueIds?.length).toBe(expected.length);
    expect(wire.scalarExpressionPayload?.numericBindings.find(entry => entry.elementId === mark.id)?.typedExpression)
      .toMatchObject({ kind: "binary", operator: "??", left: { kind: "reference", bindingId } });
    const { reference, rust } = await evaluateBoth(fixture);
    for (const result of [reference, rust]) {
      expect(result.errors).toEqual([]);
      expect(result.computedScalarBindings?.has(bindingId) ?? false).toBe(false);
      expect(occurrencePointsFor(fixture, result, mark.id).map(({ row, point }) => [row.occurrencePath, point]))
        .toEqual(expected.map((x, iterationIndex) => [[{ templateForGroupId: loop.id, iterationIndex }], { x, y: 0 }]));
      if (ordered) expect(scalarNumberFor(fixture, result, "count")).toMatchObject({
        status: "ok", value: { kind: "number", value: expected.length }
      });
    }
  });

  it.each([false, true])("#2496 gates fallback on explicit none and preserves evaluation failures (ordered=%s)", async ordered => {
    const fixture = fixtureFromSource([
      "nui 1", "record Pair(x: number)",
      "const items: Pair?[] = [Pair(x: 7), none, Pair(x: 1 / 0)]",
      ordered ? "for item in items carry count: number = 0 {" : "for item in items {",
      "  const typed: Pair? = item", "  point RequiredFallback = coordinate(x: typed?.x ?? 83, y: 0)",
      "  point BadFallback = coordinate(x: typed?.x ?? 2 / 0, y: 1)",
      ...(ordered ? ["  next count = count + 1"] : []), "}"
    ].join("\n"), true);
    expectCompiledWithoutErrors(fixture);
    const { reference, rust } = await evaluateBoth(fixture);
    for (const result of [reference, rust]) {
      for (const [name, expected] of [["RequiredFallback", [7, 83, null]], ["BadFallback", [7, null, null]]] as const) {
        const mark = elementNamed(fixture, name);
        const rows = result.forGroupGeneratedRows.filter(row => row.templateElementId === mark.id);
        expect(rows.map(row => {
          const geometry = result.computedGeometry.get(row.generatedElementId);
          return [row.iterationIndex, geometry?.kind === "point" ? geometry.x : null];
        })).toEqual(expected.map((x, index) => [index, x]));
      }
      expect(result.errors).toHaveLength(3);
    }
  });

  it("#2496 does not borrow a sibling's nominal field or follow an alias chain", async () => {
    const fixture = fixtureFromSource([
      "nui 1", "record Pair(x: number)", "record Other(x: number)",
      "const pairs: Pair?[] = [Pair(x: 7), none]", "const others: Other?[] = [none, Other(x: 31)]",
      "for item in pairs {", "  const typed: Pair? = item",
      "  const chained: Pair? = typed",
      "  point Left = coordinate(x: typed?.x ?? 83, y: 0)",
      "  point Chain = coordinate(x: chained?.x ?? 83, y: 1)", "}",
      "for item in others {", "  const typed: Other? = item",
      "  point Right = coordinate(x: typed?.x ?? 47, y: 0)", "}"
    ].join("\n"), true);
    expectCompiledWithoutErrors(fixture);
    const { reference, rust } = await evaluateBoth(fixture);
    const wire = buildRustEvaluationInput(fixture.elements, optionsFor(fixture));
    const left = elementNamed(fixture, "Left");
    const right = elementNamed(fixture, "Right");
    const chain = elementNamed(fixture, "Chain");
    const expressionFor = (elementId: string, input = wire) =>
      input.scalarExpressionPayload?.numericBindings.find(entry => entry.elementId === elementId)?.typedExpression;
    const leftRead = expressionFor(left.id);
    const rightRead = expressionFor(right.id);
    const chainRead = expressionFor(chain.id);
    const leftOwner = wire.elements.find(element => element.id === left.parentGroupId)?.iterationRecordProjection;
    const rightOwner = wire.elements.find(element => element.id === right.parentGroupId)?.iterationRecordProjection;
    expect(leftOwner?.typeIdentity).not.toBe(rightOwner?.typeIdentity);
    expect(leftOwner?.fields[0]?.bindingId).not.toBe(rightOwner?.fields[0]?.bindingId);
    expect(leftRead).toMatchObject({ kind: "binary", left: { kind: "reference", bindingId: leftOwner?.fields[0]?.bindingId } });
    expect(rightRead).toMatchObject({ kind: "binary", left: { kind: "reference", bindingId: rightOwner?.fields[0]?.bindingId } });
    expect(chainRead).toMatchObject({ kind: "binary", left: { kind: "optionalMember" } });
    for (const result of [reference, rust]) {
      expect(occurrencePointsFor(fixture, result, left.id).map(({ point }) => point.x)).toEqual([7, 83]);
      expect(occurrencePointsFor(fixture, result, right.id).map(({ point }) => point.x)).toEqual([47, 31]);
      expect(result.errors.map(error => error.elementId)).toEqual([
        `${chain.id}@${chain.parentGroupId}:0`, `${chain.id}@${chain.parentGroupId}:1`
      ]);
    }
  });

  it("#2496 rejects wrong nominal identity, implicit unwrap, and a shadowing non-record binder", () => {
    const compile = (declarations: string[], loop: string, alias: string) => () => fixtureFromSource([
      "nui 1", "record Pair(x: number)", ...declarations,
      loop, `  const typed: ${alias}`, "  point Mark = coordinate(x: 43, y: 0)", "}"
    ].join("\n"), true);
    expect(compile(["record Other(x: number)", "const items: Pair[] = [Pair(x: 7)]"],
      "for item in items {", "Other = item")).toThrow("record-nominal-type-mismatch");
    expect(compile(["const items: Pair?[] = [none]"], "for item in items {",
      "Pair = item")).toThrow("record-reference-not-record");
    expect(compile(["const item: Pair = Pair(x: 7)", "const items: number[] = [3]"],
      "for item in items {", "Pair = item")).toThrow("record-reference-not-record");
  });

  it.each([false,true])("#2496 keeps structurally equal sibling Record loops nominally separate (renamed=%s)", async renamed => {
    const second = renamed ? "otherItem" : "item";
    const secondAlias = renamed ? "otherTyped" : "typed";
    const fixture = fixtureFromSource([
      "nui 1","record Pair(x: number)","record Other(x: number)",
      "const pairs: Pair[] = [Pair(x: 7), Pair(x: 23)]",
      "const others: Other[] = [Other(x: 31), Other(x: 47)]",
      "for item in pairs {","  const typed: Pair = item","  point First = coordinate(x: typed.x, y: 0)","}",
      `for ${second} in others {`,`  const ${secondAlias}: Other = ${second}`,
      `  point Second = coordinate(x: ${secondAlias}.x, y: 0)`,"}"
    ].join("\n"), true);
    expectCompiledWithoutErrors(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const doc = fixture.compiled!.doc;
    const ids = doc.statementMap.statementIdByStatementIndex!;
    const aliases = doc.sourceLexicalNamespace?.recordSemanticAnalysis?.valuesByStatementIndex;
    const input = buildRustEvaluationInput(fixture.elements,optionsFor(fixture));
    const computed = await evaluateBoth(fixture);
    const fieldIds = new Set<string>(), owners = new Set<string>(), nominalIds = new Set<string>();
    for (const [templateName,typeName,typeIndex,sourceIndex,loopIndex,aliasIndex,values] of [
      ["First","Pair",1,3,5,6,[7,23]], ["Second","Other",2,4,9,10,[31,47]]
    ] as const) {
      const nominal = ids.get(typeIndex), ownerId = ids.get(loopIndex), sourceId = ids.get(sourceIndex);
      const template = elementNamed(fixture,templateName);
      const loop = input.elements.find(element=>element.id===template.parentGroupId && element.type==="forGroup");
      if (!nominal || !ownerId || !sourceId || !loop) throw new Error("missing one of the exact declarations");
      expect(loop.id).toBe(ownerId);
      expect(loop.iterationSourceValueId).toBe(sourceId);
      expect(loop.iterationElementValueType).toEqual({kind:"record",identity:nominal,name:typeName});
      const alias = aliases?.get(aliasIndex);
      expect(alias?.typeIdentity).toBe(nominal);
      expect(alias?.reference).toMatchObject({iterationStatementId:ownerId,valueType:{kind:"record",identity:nominal}});
      const fieldPath = [{recordStatementId:nominal,fieldIndex:0}];
      const bindingId = moduleRecordCollectionBinderFieldIdForPath([], `binding:iteration:${ownerId}`,fieldPath);
      expect(loop.iterationRecordProjection?.fields).toContainEqual({
        ...fieldPath[0],fieldPath,bindingId,type:{kind:"number"}
      });
      expect(input.scalarExpressionPayload?.numericBindings.find(binding=>binding.elementId===template.id && binding.parameterKey==="x")?.typedExpression)
        .toMatchObject({kind:"reference",bindingId,type:{kind:"number"}});
      expect(input.bindingVersions?.forGroupOwners.some(owner=>owner.elementId===ownerId)??false).toBe(false);
      expect(input.bindingVersions?.immutableForGroups?.some(plan=>plan.ownerStatementId===ownerId)??false).toBe(false);
      for (const [result,payload] of [[computed.reference,computed.referencePayload],[computed.rust,computed.rustPayload]] as const) {
        expect(occurrencePointsFor(fixture,result,template.id).map(({row,point})=>[row.iterationIndex,row.generatedElementId,point]))
          .toEqual(values.map((x,ordinal)=>[ordinal,`${template.id}@${ownerId}:${ordinal}`,{x,y:0}]));
        expect(result.errors).toEqual([]);
        expect(runtimeDiagnosticsFor(fixture,payload)).toEqual([]);
      }
      fieldIds.add(bindingId); owners.add(ownerId); nominalIds.add(nominal);
    }
    expect([fieldIds.size,owners.size,nominalIds.size]).toEqual([2,2,2]);
  });

  it("#2496 rejects an escaped Record binder at the authored reference after the loop", () => {
    const lines = [
      "nui 1","record Pair(x: number)","const items: Pair[] = [Pair(x: 7)]",
      "for item in items {","  point Mark = coordinate(x: 43, y: 0)","}","const escaped: Pair = item"
    ];
    const source = lines.join("\n");
    const result = compileFreshCanonicalText(source,{stagedRootScalarReferenceRoles:true});
    expect(result.status).toBe("fatal");
    expect(result.diagnostics).toContainEqual(expect.objectContaining({
      code:"record-reference-not-record",line:7,
      presentation:{key:"diagnostic.record-reference-not-record",parameters:{name:"item"}},
      physicalSpan:expect.objectContaining({segments:[{from:source.lastIndexOf("item"),to:source.length}]})
    }));
  });

  describe("#2544 same-document Module optional whole geometry coalesce", () => {
    const emittedPointsByInstance = (
      fixture: EvaluationFixture, result: ReturnType<typeof evaluationPayloadToResult>, names: readonly string[]
    ) => {
      const doc = fixture.compiled!.doc;
      const materialized = doc.moduleMaterialization!;
      expect(materialized).toBeDefined();
      const loopByName = new Map(names.map(name => {
        // Start with the authored declaration, not the evaluator's row order
        // or a display name reconstructed from a generated element.
        const sourceIndex = doc.statements.findIndex(statement => statement.kind === "moduleInstance" && statement.name === name);
        expect(sourceIndex, name).toBeGreaterThanOrEqual(0);
        const statementId = doc.statementMap.statementIdByStatementIndex.get(sourceIndex);
        expect(statementId, name).toBeDefined();
        const owners = materialized.executionStatements.filter(item =>
          item.origin?.kind === "moduleInstance" && item.sourceStatementId === statementId);
        expect(owners, name).toHaveLength(1);
        const owner = owners[0]!;
        const loops = materialized.executionStatements.filter(item =>
          item.type === "forGroup" && item.parentGroupId === owner.runtimeElementId);
        expect(loops, name).toHaveLength(1);
        const loop = loops[0]!;
        expect(loop.origin?.instancePath, name).toEqual([statementId]);
        const templates = materialized.executionStatements.filter(item => item.parentGroupId === loop.runtimeElementId && item.type === "offsetPoint");
        expect(templates, name).toHaveLength(1);
        return [name, { loopId: loop.runtimeElementId, templateId: templates[0]!.runtimeElementId }] as const;
      }));
      const knownLoops = new Set([...loopByName.values()].map(value => value.loopId));
      expect(knownLoops.size).toBe(names.length);
      expect(result.forGroupGeneratedRows.every(row => knownLoops.has(row.forGroupId))).toBe(true);
      return Object.fromEntries([...loopByName].map(([name, { loopId, templateId }]) => [name,
        result.forGroupGeneratedRows.filter(row => row.forGroupId === loopId).map(row => {
          expect(row.templateElementId, name).toBe(templateId);
          expect(row.occurrencePath.at(-1)?.templateForGroupId, name).toBe(loopId);
          const value = result.computedGeometry.get(row.generatedElementId);
          return [row.iterationIndex, value?.kind === "point" ? [value.x, value.y] : null];
        })
      ]));
    };

    it.each([
      ["line", false], ["line", true], ["path", false], ["path", true]
    ] as const)("evaluates each %s frame from the exact Module parameter (carry=%s)", async (type, carry) => {
      const pair = (name: string, x: number, y: number) => [
        `line ${type === "line" ? name : name + "Segment"} = segment(start: (0, ${y}), end: (${x}, ${y}))`,
        ...(type === "path" ? [`path ${name} = from(source: ${name}Segment)`] : [])
      ];
      const forward = [[7, 1], [83, 89], [13, 2]];
      const reverse = [[13, 2], [83, 89], [7, 1]];
      const fixture = fixtureFromSource([
        "nui 1", ...pair("A", 7, 1), ...pair("B", 13, 2),
        `const before: ${type}?[] = [A, none, B]`,
        `const after: ${type}?[] = [B, none, A]`,
        `const empty: ${type}?[] = []`,
        `module Scan(items: ${type}?[]) {`,
        ...pair("Fallback", 83, 89).map(source => "  " + source),
        `  const spare: ${type} = Fallback`,
        `  for item in items${carry ? " carry count: number = 0" : ""} {`,
        `    const selected: ${type} = item ?? spare`,
        `    const alias: ${type} = selected`,
        "    point Mark = offset(from: alias#end, dx: 0, dy: 0)",
        ...(carry ? ["    next count = count + 1"] : []),
        "  }",
        "}",
        "instance Forward = Scan(items: before)",
        "instance Reverse = Scan(items: after)",
        "instance Empty = Scan(items: empty)"
      ].join("\n"), true);
      expectCompiledWithoutErrors(fixture);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const options = optionsFor(fixture);
      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = await rustStdio.evaluate(fixture.elements, options);
      // Scalar-binding payload order is not semantic; compare the value
      // associated with each exact instance-specific binding ID.
      const stableBindings = (payload: typeof tsPayload) => normalizeParityPayload({
        ...payload, computedScalarBindings: [...payload.computedScalarBindings ?? []]
          .sort((a, b) => a.bindingId.localeCompare(b.bindingId))
      });
      expect(stableBindings(rustPayload)).toEqual(stableBindings(tsPayload));
      for (const result of [tsPayload, rustPayload].map(payload => evaluationPayloadToResult(payload))) {
        expect(emittedPointsByInstance(fixture, result, ["Forward", "Reverse", "Empty"])).toEqual({
          Forward: forward.map((point, index) => [index, point]),
          Reverse: reverse.map((point, index) => [index, point]),
          Empty: []
        });
        expect(new Set(result.forGroupGeneratedRows.map(row => row.generatedElementId)).size).toBe(6);
        expect(result.errors).toEqual([]);
        expect(result.geometryValueErrors).toEqual([]);
      }
    });

    it.each(["line", "path"] as const)("does not substitute the %s fallback for an unavailable named optional member", async type => {
      const pair = (name: string, x: number, y: number) => [
        `line ${type === "line" ? name : name + "Segment"} = segment(start: (0, ${y}), end: (${x}, ${y}))`,
        ...(type === "path" ? [`path ${name} = from(source: ${name}Segment)`] : [])
      ];
      const fixture = fixtureFromSource([
        "nui 1",
        ...pair("A", 7, 1),
        `const unavailable: ${type}? = none`,
        `const entries: ${type}?[] = [unavailable]`,
        `const present: ${type}?[] = [A, none]`,
        `module Scan(items: ${type}?[]) {`,
        ...pair("Fallback", 83, 89).map(source => "  " + source),
        `  const spare: ${type} = Fallback`,
        "  for item in items {",
        `    const selected: ${type} = item ?? spare`,
        "    point Mark = offset(from: selected#end, dx: 0, dy: 0)",
        "  }", "}",
        "instance Current = Scan(items: entries)",
        "instance Separate = Scan(items: present)"
      ].join("\n"), true);
      expectCompiledWithoutErrors(fixture);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const { reference, rust } = await evaluateBoth(fixture);
      for (const result of [reference, rust]) {
        expect(emittedPointsByInstance(fixture, result, ["Current", "Separate"])).toEqual({
          Current: [[0, null]],
          Separate: [[0, [7, 1]], [1, [83, 89]]]
        });
        expect(result.geometryValueErrors.length + result.errors.length).toBeGreaterThan(0);
      }
    });
    it.each(["line", "path"] as const)("evaluates a failing %s fallback only for an explicit none", async type => {
      const program = (member: "A" | "none") => [
        "nui 1",
        `line ${type === "line" ? "A" : "Source"} = segment(start: (0, 1), end: (7, 1))`,
        ...(type === "path" ? ["path A = from(source: Source)"] : []),
        `const entries: ${type}?[] = [${member}]`,
        `module Scan(items: ${type}?[]) {`,
        `  line ${type === "line" ? "Fallback" : "FallbackSource"} = segment(start: (0, 4), end: (15, 4))`,
        ...(type === "path" ? ["  path Fallback = from(source: FallbackSource)"] : []),
        `  const spare: ${type} = Fallback`,
        "  for item in items {",
        `    const selected: ${type} = item ?? (if ((1 / 0) == 0) { spare } else { spare })`,
        "    point Mark = offset(from: selected#end, dx: 0, dy: 0)",
        "  }", "}",
        "instance Current = Scan(items: entries)"
      ].join("\n");
      for (const member of ["A", "none"] as const) {
        const fixture = fixtureFromSource(program(member), true);
        expectCompiledWithoutErrors(fixture);
        expect(isRustEligibleFixture(fixture)).toBe(true);
        const { reference, rust } = await evaluateBoth(fixture);
        for (const result of [reference, rust]) {
          expect(result.forGroupGeneratedRows).toHaveLength(1);
          const id = result.forGroupGeneratedRows[0]!.generatedElementId;
          if (member === "A") {
            expect(result.computedGeometry.get(id)).toMatchObject({ kind: "point", x: 7, y: 1 });
            expect(result.geometryValueErrors).toEqual([]);
            expect(result.errors).toEqual([]);
          } else {
            expect(result.computedGeometry.has(id)).toBe(false);
            expect(result.geometryValueErrors.length + result.errors.length).toBeGreaterThan(0);
          }
        }
      }
    });
    it.each(["line", "path"] as const)("does not broaden %s to nested binders or a saved external Module", async type => {
      const originalDefinition = [
        `export module Scan(items: ${type}?[]) {`,
        `  line ${type === "line" ? "L" : "Segment"} = segment(start: (0, 0), end: (20, 0))`,
        ...(type === "path" ? ["  path L = from(source: Segment)"] : []),
        "  for item in items {",
        `    const selected: ${type} = item ?? L`,
        "    point Mark = offset(from: selected#end, dx: 0, dy: 0)",
        "  }", "}"
      ];
      const nested = [
        "nui 1", ...originalDefinition.slice(0, -5),
        "  namespace Nested {", ...originalDefinition.slice(-5, -1).map(line => "  " + line), "  }", "}"
      ].join("\n");
      const nestedResult = compileFreshCanonicalText(nested, true).currentCompiled;
      expect(nestedResult.diagnostics).toEqual(expect.arrayContaining([
        expect.objectContaining({ code: "module-geometry-type-mismatch", severity: "error" })
      ]));
      const file = documentIdFromHost("file:///module-2544.nui");
      const graph = await buildMultiDocumentImportGraph({
        root: { kind: "root-current", documentId: documentIdFromHost("file:///root-2544.nui"), sourceRevision: 1,
          normalizedSource: `nui 1\nimport "./module-2544.nui" as lib\nconst input: ${type}?[] = [none]\ninstance Imported = lib::Scan(items: input)\n` },
        declarationContributors: [moduleDeclarationContributor],
        stagedAuthoredEndpoint: true,
        loader: { loadSavedDependency: async () => ({ status: "loaded", snapshot: {
          kind: "dependency-saved", documentId: file, normalizedSource: ["nui 1", ...originalDefinition].join("\n"),
          savedSourceFingerprint: savedSourceFingerprintFromHost("dependency-2544")
        } }) }
      });
      const semantic = analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true });
      expect(semantic.valid).toBe(false);
      expect(semantic.diagnostics).toEqual(expect.arrayContaining([
        expect.objectContaining({ code: "module-semantic-invalid", presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: "item" } }, location: expect.objectContaining({ source: expect.objectContaining({ documentId: file, kind: "dependency-saved" }) }) })
      ]));
    });
  });

  describe("#2538 root optional whole geometry coalesce", () => {
    it.each(["line", "path"] as const)("uses the live %s or the explicit-none fallback in each frame", async type => {
      const cases = [
        { label: "forward", members: "[A, none, B]", points: [[7, 1], [83, 89], [13, 2]] },
        { label: "reverse", members: "[B, none, A]", points: [[13, 2], [83, 89], [7, 1]] },
        { label: "empty", members: "[]", points: [] }
      ] as const;
      for (const [index, { label, members, points }] of cases.entries()) {
        const fixture = fixtureFromSource([
          "nui 1",
          ...[["A", 7, 1], ["B", 13, 2], ["Fallback", 83, 89]].flatMap(([name, x, y]) => [
            `line ${type === "line" ? name : `${name}Segment`} = segment(start: (0, ${y}), end: (${x}, ${y}))`,
            ...(type === "path" ? [`path ${name} = from(source: ${name}Segment)`] : [])
          ]),
          `const spare: ${type} = Fallback`,
          `const items: ${type}?[] = ${members}`,
          `for item in items${index === 1 ? " carry count: number = 0" : ""} {`,
          `  const selected: ${type} = item ?? spare`,
          "  point Mark = offset(from: selected#end, dx: 0, dy: 0)",
          ...(index === 1 ? ["  next count = count + 1"] : []),
          "}",
          `const staticOptional: ${type}? = A`,
          `const staticPicked: ${type} = staticOptional ?? spare`,
          "point Static = offset(from: staticPicked#end, dx: 0, dy: 0)",
          `const required: ${type}[] = [B]`,
          "for item in required {",
          `  const requiredPicked: ${type} = item`,
          "  point RequiredMark = offset(from: requiredPicked#end, dx: 0, dy: 0)",
          "}"
        ].join("\n"), true);
        expectCompiledWithoutErrors(fixture);
        expect(isRustEligibleFixture(fixture), label).toBe(true);
        const { reference, rust } = await evaluateBoth(fixture);
        for (const result of [reference, rust]) {
          const rows = occurrencePointsFor(fixture, result, elementNamed(fixture, "Mark").id);
          expect(rows.map(({ row, point }) => [row.iterationIndex, point]), label)
            .toEqual(points.map(([x, y], iteration) => [iteration, { x, y }]));
          expect(geometryFor(fixture, result, "Static"), label).toMatchObject({ kind: "point", x: 7, y: 1 });
          expect(occurrencePointsFor(fixture, result, elementNamed(fixture, "RequiredMark").id)
            .map(({ row, point }) => [row.iterationIndex, point]), label).toEqual([[0, { x: 13, y: 2 }]]);
          expect(result.errors, label).toEqual([]);
          expect(result.geometryValueErrors, label).toEqual([]);
        }
      }
    });
    it.each(["line", "path"] as const)("does not evaluate a failing %s fallback for a present member", async type => {
      const fixture = fixtureFromSource([
        "nui 1",
        `line ${type === "line" ? "A" : "ASegment"} = segment(start: (0, 1), end: (7, 1))`,
        ...(type === "path" ? ["path A = from(source: ASegment)"] : []),
        `const items: ${type}?[] = [A]`,
        "for item in items {",
        `  const selected: ${type} = item ?? (if ((1 / 0) == 0) { A } else { A })`,
        "  point Mark = offset(from: selected#end, dx: 0, dy: 0)",
        "}"
      ].join("\n"), true);
      expectCompiledWithoutErrors(fixture);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const { reference, rust } = await evaluateBoth(fixture);
      for (const result of [reference, rust]) {
        expect(occurrencePointsFor(fixture, result, elementNamed(fixture, "Mark").id)
          .map(({ row, point }) => [row.iterationIndex, point])).toEqual([[0, { x: 7, y: 1 }]]);
        expect(result.errors).toEqual([]);
        expect(result.geometryValueErrors).toEqual([]);
      }
    });

    it.each(["line", "path"] as const)("keeps unavailable %s distinct from none and defers fallback", async type => {
      const fixture = fixtureFromSource([
        "nui 1",
        `line ${type === "line" ? "A" : "ASegment"} = segment(start: (0, 1), end: (7, 1))`,
        `line ${type === "line" ? "Backup" : "BackupSegment"} = segment(start: (0, 89), end: (83, 89))`,
        ...(type === "path" ? ["path A = from(source: ASegment)", "path Backup = from(source: BackupSegment)"] : []),
        `const spare: ${type} = Backup`,
        `const unavailable: ${type}? = none`,
        "namespace Left {",
        `  const entries: ${type}?[] = [unavailable, none, A]`,
        "  for item in entries {",
        `    const selected: ${type} = item ?? spare`,
        "    point LeftMark = offset(from: selected#end, dx: 0, dy: 0)",
        "  }", "}",
        "namespace Right {",
        `  const entries: ${type}?[] = [A, none]`,
        "  for item in entries {",
        `    const selected: ${type} = item ?? (if ((1 / 0) == 0) { spare } else { A })`,
        "    point RightMark = offset(from: selected#end, dx: 0, dy: 0)",
        "  }", "}"
      ].join("\n"), true);
      expectCompiledWithoutErrors(fixture);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const { reference, rust } = await evaluateBoth(fixture);
      for (const result of [reference, rust]) {
        const pointsFor = (name: string) => {
          const mark = elementNamed(fixture, name);
          return result.forGroupGeneratedRows.filter(row => row.templateElementId === mark.id).map(row => {
            const geometry = result.computedGeometry.get(row.generatedElementId);
            expect(geometry === undefined || geometry.kind === "point").toBe(true);
            return [row.iterationIndex, geometry?.kind === "point" ? [geometry.x, geometry.y] : null];
          });
        };
        expect(pointsFor("LeftMark")).toEqual([[0, null], [1, [83, 89]], [2, [7, 1]]]);
        expect(pointsFor("RightMark")).toEqual([[0, [7, 1]], [1, null]]);
        expect(result.geometryValueErrors.length + result.errors.length).toBeGreaterThan(0);
      }
    });
  });

  describe("#2497 optional-geometry statement-for source", () => {
    it.each([
      [false, "[A, none]", 2], [false, "[none, A]", 2], [false, "[]", 0],
      [false, "[none, none]", 2], [false, "[A]", 1],
      [false, "[A, none, B]", 3], [false, "[B, none, A]", 3],
      [true, "[A, none]", 2], [true, "[none, A]", 2], [true, "[]", 0],
      [true, "[none, none]", 2], [true, "[A]", 1],
      [true, "[A, none, B]", 3], [true, "[B, none, A]", 3]
    ] as const)("runs the real frame (ordered=%s, input=%s)", async (ordered, source, count) => {
      const fixture = fixtureFromSource([
        "nui 1",
        "point A = coordinate(x: 1, y: 2)",
        "point B = coordinate(x: 10, y: 20)",
        `const items: point?[] = ${source}`,
        ordered ? "for item in items carry marker: number = 0 {" : "for item in items {",
        "  point Mark = coordinate(x: 43, y: 0)",
        ...(ordered ? ["  next marker = marker + 1"] : []),
        "}",
        ...(ordered ? ["point Count = coordinate(x: marker, y: 0)"] : [])
      ].join("\n"), true);
      expectCompiledWithoutErrors(fixture);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const mark = elementNamed(fixture, "Mark");
      const wire = buildRustEvaluationInput(fixture.elements, optionsFor(fixture));
      const loop = wire.elements.find(element => element.id === mark.parentGroupId && element.type === "forGroup");
      if (!loop) throw new Error("missing actual consumer loop");
      const owner = wire.bindingVersions?.forGroupOwners.find(candidate => candidate.elementId === loop.id);
      const plan = wire.bindingVersions?.immutableForGroups?.find(candidate => candidate.ownerStatementId === loop.id);
      expect(Boolean(owner)).toBe(ordered);
      expect(Boolean(plan)).toBe(ordered);
      if (loop.type !== "forGroup") throw new Error("missing loop payload");
      const entry = wire.geometryCollectionNodes?.find(item =>
        item.collectionValueId === loop.iterationSourceValueId && "optionalIterationSource" in item);
      if (!entry || !("optionalIterationSource" in entry)) throw new Error("missing optional iteration source packet");
      const names = source.slice(1, -1).split(",").map(part => part.trim()).filter(Boolean);
      expect(entry.optionalIterationSource).toEqual({
        geometryType: "point",
        members: names.map(name => name === "none" ? { kind: "none" }
          : { kind: "some", target: { kind: "drawable", geometryType: "point", elementId: elementNamed(fixture, name).id } })
      });
      const { reference, rust, referencePayload, rustPayload } = await evaluateBoth(fixture);
      for (const [result, payload] of [[reference, referencePayload], [rust, rustPayload]] as const) {
        const rows = occurrencePointsFor(fixture, result, elementNamed(fixture, "Mark").id);
        expect(rows.map(({ row, point }) => [row.occurrencePath.map(step => step.iterationIndex), point]))
          .toEqual(Array.from({ length: count }, (_, index) => [[index], { x: 43, y: 0 }]));
        expect(new Set(rows.map(({ row }) => row.generatedElementId)).size).toBe(count);
        if (ordered) expect(geometryFor(fixture, result, "Count")).toMatchObject({ kind: "point", x: count, y: 0 });
        expect(runtimeDiagnosticsFor(fixture, payload)).toEqual([]);
      }
    });
    it.each(["line", "path"] as const)("keeps a typed optional %s alias tied to its authored source", async type => {
      const fixture = fixtureFromSource([
        "nui 1", "line Segment = segment(start: (1, 2), end: (11, 2))",
        ...(type === "path" ? ["path Source = from(source: Segment)"] : []),
        `const items: ${type}?[] = [${type === "path" ? "Source" : "Segment"}, none]`,
        `const typed: ${type}?[] = items`, "for item in typed {",
        "  point Mark = coordinate(x: 43, y: 0)", "}"
      ].join("\n"), true);
      expectCompiledWithoutErrors(fixture);
      const mark = elementNamed(fixture, "Mark");
      const input = buildRustEvaluationInput(fixture.elements, optionsFor(fixture));
      const loop = input.elements.find(element => element.id === mark.parentGroupId);
      if (loop?.type !== "forGroup") throw new Error("missing loop");
      const entry = input.geometryCollectionNodes?.find(node => node.collectionValueId === loop.iterationSourceValueId);
      expect(entry).toMatchObject({ optionalIterationSource: { geometryType: type, members: [
        { kind: "some", target: { kind: "drawable", geometryType: type,
          elementId: elementNamed(fixture, type === "path" ? "Source" : "Segment").id } },
        { kind: "none" }
      ] } });
      const { reference, rust } = await evaluateBoth(fixture);
      for (const result of [reference, rust]) {
        expect(occurrencePointsFor(fixture, result, mark.id).map(({ row }) => row.iterationIndex)).toEqual([0, 1]);
        expect(result.errors).toEqual([]);
      }
    });

    it("retains separate source IDs for same-spelled optional collections", async () => {
      const fixture = fixtureFromSource([
        "nui 1", "point A = coordinate(x: 1, y: 2)", "point B = coordinate(x: 10, y: 20)",
        "namespace Left {", "  const items: point?[] = [A, none]",
        "  for item in items {", "    point LeftMark = coordinate(x: 43, y: 0)", "  }", "}",
        "namespace Right {", "  const items: point?[] = [none, B, A]",
        "  for item in items {", "    point RightMark = coordinate(x: 47, y: 0)", "  }", "}"
      ].join("\n"), true);
      expectCompiledWithoutErrors(fixture);
      const input = buildRustEvaluationInput(fixture.elements, optionsFor(fixture));
      const loops = input.elements.filter(element => element.type === "forGroup");
      expect(loops).toHaveLength(2);
      const sourceIds = loops.map(loop => loop.iterationSourceValueId);
      expect(new Set(sourceIds).size).toBe(2);
      expect(sourceIds.map(id =>
        input.geometryCollectionNodes?.find(entry => entry.collectionValueId === id))).toMatchObject([
        { optionalIterationSource: { members: [
          { kind: "some", target: { elementId: elementNamed(fixture, "A").id } }, { kind: "none" }
        ] } },
        { optionalIterationSource: { members: [
          { kind: "none" }, { kind: "some", target: { elementId: elementNamed(fixture, "B").id } },
          { kind: "some", target: { elementId: elementNamed(fixture, "A").id } }
        ] } }
      ]);
      const { reference, rust } = await evaluateBoth(fixture);
      for (const result of [reference, rust]) {
        expect(occurrencePointsFor(fixture, result, elementNamed(fixture, "LeftMark").id)
          .map(({ point }) => point.x)).toEqual([43, 43]);
        expect(occurrencePointsFor(fixture, result, elementNamed(fixture, "RightMark").id)
          .map(({ point }) => point.x)).toEqual([47, 47, 47]);
        expect(result.errors).toEqual([]);
      }
    });

    it.each([false, true])("keeps exact tagged members up to the live TS binder install (ordered=%s)", ordered => {
      const fixture = fixtureFromSource([
        "nui 1", "point A = coordinate(x: 1, y: 2)", "point B = coordinate(x: 10, y: 20)",
        "const items: point?[] = [A, none, none, B]",
        ordered ? "for item in items carry marker: number = 0 {" : "for item in items {",
        "  point Mark = coordinate(x: 43, y: 0)", ...(ordered ? ["  next marker = marker + 1"] : []), "}"
      ].join("\n"), true);
      const options = optionsFor(fixture);
      const loop = fixture.elements.find(element => element.type === "forGroup");
      if (loop?.type !== "forGroup" || !loop.iterationSourceValueId) throw new Error("missing exact collection source");
      const source = options.optionalGeometryIterationSources?.get(loop.iterationSourceValueId);
      if (!source) throw new Error("missing compiler frame plan");
      const sources = new Map(options.optionalGeometryIterationSources);
      sources.set(loop.iterationSourceValueId, { ...source, members: source.members.map((member, index) =>
        index === 2 ? { kind: "unavailable" } : member) });
      const spy = vi.spyOn(optionalIterationMembers, "optionalIterationMemberAt");
      try {
        const payload = evaluateElementsReferencePayload(fixture.elements, { ...options, optionalGeometryIterationSources: sources });
        const observed: [number, string][] = [];
        for (const [callIndex, result] of spy.mock.results.entries()) {
          const index = spy.mock.calls[callIndex]?.[1];
          if (index === undefined || result.type !== "return") throw new Error("binder did not return its prepared member");
          const member = result.value;
          const actual = member?.kind === "some" && member.target.kind === "drawable"
            ? member.target.elementId : member?.kind ?? "missing";
          // Ordered execution may access the same frame for the drawable and
          // for commit. It must see the same identity every time.
          if (observed.at(-1)?.[0] === index) expect(observed.at(-1)?.[1]).toBe(actual);
          else observed.push([index, actual]);
        }
        expect(observed).toEqual([[0, elementNamed(fixture, "A").id], [1, "none"],
          [2, "unavailable"], [3, elementNamed(fixture, "B").id]]);
        expect(payload.errors).toEqual([]);
      } finally { spy.mockRestore(); }
    });

    it("does not confuse a whole absent source with a present empty frame", async () => {
      const fixture = fixtureFromSource([
        "nui 1", "const items: point?[] = []",
        "for item in items {", "  point Mark = coordinate(x: 43, y: 0)", "}"
      ].join("\n"), true);
      const options = optionsFor(fixture);
      const original = buildRustEvaluationInput(fixture.elements, options);
      const available = await evaluateBoth(fixture);
      for (const result of [available.reference, available.rust]) {
        expect(result.errors).toEqual([]);
        expect(result.forGroupGeneratedRows).toEqual([]);
      }
      const loop = fixture.elements.find(element => element.type === "forGroup");
      if (loop?.type !== "forGroup" || !loop.iterationSourceValueId) throw new Error("missing empty data source");
      const id = loop.iterationSourceValueId;
      // Same compiled owner, but the source descriptor is whole absent, not
      // a present empty optional member vector.
      const wire = structuredClone(original);
      wire.geometryCollectionNodes = [{ collectionValueId: id, value: { kind: "none" } }];
      if (wire.scalarProgram?.collectionValues) {
        Object.assign(wire.scalarProgram, {
          collectionValues: wire.scalarProgram.collectionValues.filter(value => value.valueId !== id)
        });
      }
      const scalarProgram = options.scalarProgram ? { ...options.scalarProgram,
        collectionValues: options.scalarProgram.collectionValues?.filter(value => value.valueId !== id)
      } : undefined;
      const absent = [
        evaluateElementsReferencePayload(fixture.elements, { ...options, scalarProgram,
          optionalGeometryIterationSources: undefined, geometryCollectionNodesByValueId: new Map([[id, { kind: "none" }]]) }),
        await rustStdio.evaluateInput(wire)
      ];
      for (const payload of absent) {
        expect(payload.errors).toEqual(expect.arrayContaining([expect.objectContaining({ missingDependencyId: id })]));
        expect(payload.forGroupGeneratedRows ?? []).toEqual([]);
      }
    });

    it("rejects malformed or duplicate internal optional member descriptors", async () => {
      const fixture = fixtureFromSource([
        "nui 1", "point A = coordinate(x: 1, y: 2)", "const items: point?[] = [A, none]",
        "for item in items {", "  point Mark = coordinate(x: 43, y: 0)", "}"
      ].join("\n"), true);
      const original = buildRustEvaluationInput(fixture.elements, optionsFor(fixture));
      for (const kind of ["duplicate", "wrong-interface", "none-with-target"] as const) {
        const wire = structuredClone(original);
        const entry = wire.geometryCollectionNodes?.find(item => "optionalIterationSource" in item);
        if (!entry || !("optionalIterationSource" in entry)) throw new Error("missing optional frame admission");
        const one = entry.optionalIterationSource.members[0];
        if (!one || one.kind !== "some") throw new Error("missing canonical point");
        if (kind === "duplicate") wire.geometryCollectionNodes!.push(entry);
        else if (kind === "wrong-interface") Object.assign(one.target, { geometryType: "line" });
        else Object.assign(entry.optionalIterationSource.members[1]!, { target: one.target });
        await expect(rustStdio.evaluateInput(wire), kind).rejects.toThrow(/geometry-input-targets-invalid/);
      }
    });
  });

  type ExpectedOccurrence = [indices: number[], xy: number[]];
  type ExpectedOccurrenceGroup = [instance: string | null, template: string, entries: ExpectedOccurrence[]];

  const expectOccurrenceProvenance = (
    fixture: EvaluationFixture,
    result: ReturnType<typeof evaluationPayloadToResult>,
    groups: ExpectedOccurrenceGroup[],
    kind: "point" | "line" = "point"
  ) => {
    const elements = new Map(fixture.elements.map(element => [element.id, element]));
    const ancestryFor = (template: EvaluationFixture["elements"][number]) => {
      const loops: string[] = [];
      let instance: string | null = null;
      let owner = template.parentGroupId ? elements.get(template.parentGroupId) : undefined;
      while (owner) {
        if (owner.type === "forGroup") loops.unshift(owner.id);
        if (owner.type === "moduleInstance") { instance = owner.name; break; }
        owner = owner.parentGroupId ? elements.get(owner.parentGroupId) : undefined;
      }
      return { loops, instance };
    };
    const emitted = new Set<string>();
    for (const [instance, name, expected] of groups) {
      const matches = [...elements.values()].filter(element =>
        element.name === name && ancestryFor(element).instance === instance
      );
      expect(matches, `${instance ?? "root"}.${name} template`).toHaveLength(1);
      const template = matches[0]!;
      const loops = ancestryFor(template).loops;
      expect(loops.length).toBeGreaterThan(0);
      const actual = result.forGroupGeneratedRows.filter(row => row.templateElementId === template.id);
      expect(actual, `${instance ?? "root"}.${name} count and order`).toHaveLength(expected.length);
      for (const [index, [indices, xy]] of expected.entries()) {
        expect(loops).toHaveLength(indices.length);
        const occurrencePath = loops.map((templateForGroupId, depth) => ({
          templateForGroupId, iterationIndex: indices[depth]!
        }));
        const forGroupId = occurrencePath.slice(1).reduce((parent, step, depth) =>
          `${step.templateForGroupId}@${parent}:${indices[depth]!}`, loops[0]!);
        const iterationIndex = indices.at(-1)!;
        const generatedElementId = `${template.id}@${forGroupId}:${iterationIndex}`;
        expect(actual[index]).toMatchObject({
          templateElementId: template.id, generatedElementId, forGroupId, iterationIndex, occurrencePath
        });
        expect(emitted.has(generatedElementId)).toBe(false);
        emitted.add(generatedElementId);
        const geometry = result.computedGeometry.get(generatedElementId);
        expect(geometry).toMatchObject(kind === "point"
          ? { kind: "point", x: xy[0], y: xy[1] }
          : { kind: "line", start: { x: xy[0], y: xy[1] }, end: { x: xy[2] ?? 50, y: xy[3] ?? 50 } });
      }
    }
    const actualRowsOfKind = result.forGroupGeneratedRows.filter(row =>
      result.computedGeometry.get(row.generatedElementId)?.kind === kind
    );
    expect(new Set(actualRowsOfKind.map(row => row.generatedElementId))).toEqual(emitted);
    expect(actualRowsOfKind).toHaveLength(emitted.size);
  };

  const loop = (instance: string | null, template: string, points: number[][]): ExpectedOccurrenceGroup =>
    [instance, template, points.map((xy, index) => [[index], xy])];
  const nested = (instance: string | null, template: string, points: number[][]): ExpectedOccurrenceGroup =>
    [instance, template, points.map((xy, index) => [[0, index], xy])];

  it("resolves distinct generated templates through arbitrary-depth namespace paths and absolute root",async()=>{
    const source=["nui 1",
      "namespace Front {","namespace Deep {","for i in range(min:0,max:1,step:1) {","line Seam=segment(start:(0,i),end:(10,i))","}","}","}",
      "namespace Back {","namespace Deep {","for i in range(min:0,max:1,step:1) {","line Seam=segment(start:(50,i),end:(70,i))","}","}","}",
      "point A=from(source: Front::Deep::Seam[1]#end)",
      "point B=from(source: ::Back::Deep::Seam[0]#end)"
    ].join("\n");
    const fixture=fixtureFromSource(source,true);
    const evaluated=await evaluateBoth(fixture);
    for(const result of [evaluated.reference,evaluated.rust]){
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(elementNamed(fixture,"A").id)).toMatchObject({x:10,y:1});
      expect(result.computedGeometry.get(elementNamed(fixture,"B").id)).toMatchObject({x:70,y:0});
    }
    for(const wrong of ["Front::Wrong::Seam[1]#end","Seam[1]#end","::Seam[1]#end"]){
      expect(compileFreshCanonicalText(source.replace("Front::Deep::Seam[1]#end",wrong),true).status).toBe("fatal");
    }
  });

  it("resolves indexed templates through the nearest lexical namespace and never sibling namespaces",async()=>{
    const source=[
      "nui 1",
      "for i in range(min:0,max:1,step:1) {","point P=coordinate(x:i,y:0)","}",
      "namespace Front {","for i in range(min:0,max:1,step:1) {","point P=coordinate(x:i+10,y:0)","}",
      "namespace Deep {","point Inherited=from(source:P[1])","}","}",
      "namespace Back {","for i in range(min:0,max:1,step:1) {","point P=coordinate(x:i+50,y:0)","}",
      "point Local=from(source:P[0])","}",
      "point Root=from(source:P[1])"
    ].join("\n");
    const fixture=fixtureFromSource(source,true);
    const evaluated=await evaluateBoth(fixture);
    for(const result of [evaluated.reference,evaluated.rust]){
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(elementNamed(fixture,"Inherited").id)).toMatchObject({x:11,y:0});
      expect(result.computedGeometry.get(elementNamed(fixture,"Local").id)).toMatchObject({x:50,y:0});
      expect(result.computedGeometry.get(elementNamed(fixture,"Root").id)).toMatchObject({x:1,y:0});
    }
    const sibling=["nui 1","namespace Front {","for i in range(min:0,max:1,step:1) {","point P=coordinate(x:i,y:0)","}","}",
      "namespace Back {","point Q=from(source:P[0])","}"].join("\n");
    expect(compileFreshCanonicalText(sibling,true).status).toBe("fatal");
    const shadow=source.replace("namespace Deep {","namespace Deep {\npoint P=coordinate(x:100,y:0)");
    expect(compileFreshCanonicalText(shadow,true).status).toBe("fatal");
  });

  it("uses the file absolute root inside Example instead of the local repeated template",async()=>{
    const source=["nui 1","for i in range(min:0,max:1,step:1) {","point P=coordinate(x:i,y:0)","}",
      "example {","for i in range(min:0,max:1,step:1) {","point P=coordinate(x:i+10,y:0)","}",
      "point Local=from(source:P[1])","point Root=from(source: ::P[1])","}"].join("\n");
    const fixture=fixtureFromSource(source,true);
    const evaluated=await evaluateBoth(fixture);
    for(const result of [evaluated.reference,evaluated.rust]){
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(elementNamed(fixture,"Local").id)).toMatchObject({x:11,y:0});
      expect(result.computedGeometry.get(elementNamed(fixture,"Root").id)).toMatchObject({x:1,y:0});
    }
    expect(compileFreshCanonicalText(source.replace("for i in range(min:0,max:1,step:1) {\npoint P=coordinate(x:i+10,y:0)\n}",""),true).status).not.toBe("fatal");
  });

  it.each(["range", "collection"] as const)(
    "admits %s statement-for drawables without changing occurrence identity when normally hidden",
    async (kind) => {
      const source = (hidden: boolean) => [
        "nui 1","layer Concealed",
        ...(kind === "collection" ? ["const Positions: number[] = [0, 1, 2]"] : []),
        kind === "range" ? "for i in range(min: 0, max: 2, step: 1) {" : "for i in Positions {",
        `  point Mark ${hidden?"in Concealed ":""}= coordinate(x: i * 10, y: 0)`,
        "}",
        "line Reader = segment(start: Mark[0], end: Mark[2])",
      ].join("\n");
      const visible = fixtureFromSource(source(false));
      // Apply the visibility edit to the same canonical document so generated
      // identities are compared across a real source edit, not across files.
      const edited = compileCanonicalText(visible.compiled!, source(true));
      const hidden = {
        elements: edited.doc.document.elements,
        evaluationLimitIndex: edited.doc.document.evaluationLimitIndex,
        compiled: edited,
      };
      for (const fixture of [visible, hidden]) {
        expectCompiledWithoutErrors(fixture);
        const request = buildRustEvaluationInput(fixture.elements, optionsFor(fixture));
        expect(request).not.toHaveProperty("controlBooleanBindings");
      }
      const a = await evaluateBoth(visible);
      const b = await evaluateBoth(hidden);
      const template = elementNamed(visible, "Mark").id;
      expect(elementNamed(hidden, "Mark").id).toBe(template);
      for (const [live, concealed, livePayload, concealedPayload] of [
        [a.reference, b.reference, a.referencePayload, b.referencePayload],
        [a.rust, b.rust, a.rustPayload, b.rustPayload],
      ] as const) {
        for (const payload of [livePayload, concealedPayload]) {
          expect(payload).not.toHaveProperty("forGroupEffectiveShowGeneratedIds");
        }
        expect(live.errors).toEqual([]);
        expect(concealed.errors).toEqual([]);
        const points = occurrencePointsFor(visible, live, template);
        expect(points.map(({row, point}) => [row.iterationIndex, point.x, point.y])).toEqual([
          [0, 0, 0], [1, 10, 0], [2, 20, 0],
        ]);
        expect(occurrencePointsFor(hidden, concealed, template)).toEqual(points);
        const ids = points.map(({row}) => row.generatedElementId);
        expect(new Set(ids).size).toBe(3);
        const shown = { elements: visible.elements, evaluation: live, showCanvasPoints: true };
        const layerView=projectCanvasLayerPresentation({compiledDocument:hidden.compiled.doc,elements:hidden.elements,evaluation:concealed});
        const layerId=layerView.layers.find(row=>row.name==="Concealed")!.id;
        const suppressed = { elements: hidden.elements, evaluation: concealed, showCanvasPoints: true,canvasLayerPresentation:{...layerView,hiddenLayerIds:new Set([layerId])} };
        const hits = (input: typeof shown) => canvasGeneratedSelectionEligibility(
          input, indexGeneratedCanvasSelection({ ...input, frame: {} })
        );
        expect(canvasPresentationEligibleElementIds(shown).has(template)).toBe(false);
        expect(canvasPresentationEligibleElementIds(suppressed).has(template)).toBe(false);
        expect(ids.filter(id => livePayload.effectiveVisibleElementIds.includes(id))).toEqual(ids);
        expect(ids.filter(id => concealedPayload.effectiveVisibleElementIds.includes(id))).toEqual(ids);
        expect([...hits(shown).values()].map(hit => [hit.generatedElementId, hit.ordinal])).toEqual(
          ids.map((id, ordinal) => [id, ordinal])
        );
        expect(hits(suppressed).size).toBe(0);
        expect(geometryFor(visible, live, "Reader")).toMatchObject({kind: "line", end: {x: 20, y: 0}});
        expect(geometryFor(hidden, concealed, "Reader")).toEqual(geometryFor(visible, live, "Reader"));
      }
    }
  );

  const pointArrayForCases = [
    {
      name: "root properties",
      lines: [
        "const Inputs: point[] = [(1, 2), (3, 4)]",
        "for item in Inputs {",
        "  point Mark = coordinate(x: item#x, y: item#y)",
        "}"
      ],
      expected: [[1, 2], [3, 4]],
      groups: [loop(null, "Mark", [[1, 2], [3, 4]])]
    },
    {
      name: "root literal collection without an index consumer",
      lines: [
        "const Inputs: point[] = [(1, 2), (3, 4)]",
        "for item in Inputs {",
        "  point Mark = coordinate(x: 10, y: 20)",
        "}"
      ],
      expected: [[10, 20], [10, 20]],
      groups: [loop(null, "Mark", [[10, 20], [10, 20]])]
    },
    {
      name: "root direct index and fixed-coordinate loop control",
      lines: [
        "const Inputs: point[] = [(1, 2), (3, 4)]",
        "point Control = from(source: Inputs[0])",
        "for item in Inputs {",
        "  point Mark = coordinate(x: 10, y: 20)",
        "}"
      ],
      expected: [[1, 2], [10, 20], [10, 20]],
      groups: [loop(null, "Mark", [[10, 20], [10, 20]])]
    },
    {
      name: "Module instances and same-spelling outer drawable",
      lines: [
        "point item = coordinate(x: 100, y: 200)",
        "module Scan(items: point[]) {",
        "  for item in items {",
        "    point Mark = coordinate(x: item#x, y: item#y)",
        "  }",
        "}",
        "instance A = Scan(items: [(1, 2), (3, 4)])",
        "instance B = Scan(items: [(9, 8)])"
      ],
      expected: [[100, 200], [1, 2], [3, 4], [9, 8]],
      groups: [loop("A", "Mark", [[1, 2], [3, 4]]), loop("B", "Mark", [[9, 8]])]
    },
    {
      name: "Module empty, repeated, negative and zero members do not leak between instances",
      lines: [
        "module Scan(items: point[]) {",
        "  for item in items {",
        "    point Mark = coordinate(x: item#x, y: item#y)",
        "  }",
        "}",
        "instance EmptyBefore = Scan(items: [])",
        "instance Mixed = Scan(items: [(0, -2), (0, -2), (-3, 0)])",
        "instance EmptyAfter = Scan(items: [])",
        "instance Single = Scan(items: [(7, 0)])"
      ],
      expected: [[0, -2], [0, -2], [-3, 0], [7, 0]],
      groups: [loop("EmptyBefore", "Mark", []), loop("Mixed", "Mark", [[0, -2], [0, -2], [-3, 0]]),
        loop("EmptyAfter", "Mark", []), loop("Single", "Mark", [[7, 0]])]
    },
    {
      name: "root same-name drawable remains separate from the lexical binder",
      lines: [
        "point item = coordinate(x: 100, y: 200)",
        "const Inputs: point[] = [(1, 2), (3, 4)]",
        "for item in Inputs {",
        "  point Mark = coordinate(x: item#x, y: item#y)",
        "}"
      ],
      expected: [[100, 200], [1, 2], [3, 4]],
      groups: [loop(null, "Mark", [[1, 2], [3, 4]])]
    },
    {
      name: "root same-name drawable cannot supply coordinates even with collection registered",
      lines: [
        "point item = coordinate(x: 100, y: 200)",
        "const Inputs: point[] = [(1, 2), (3, 4)]",
        "point Control = from(source: Inputs[0])",
        "for item in Inputs {",
        "  point Mark = coordinate(x: item#x, y: item#y)",
        "}"
      ],
      expected: [[100, 200], [1, 2], [1, 2], [3, 4]],
      groups: [loop(null, "Mark", [[1, 2], [3, 4]])]
    },
    {
      name: "Module sibling loops reuse the spelling but not the binding",
      lines: [
        "module Scan(first: point[], second: point[]) {",
        "  for item in first {",
        "    point Left = coordinate(x: item#x, y: item#y)",
        "  }",
        "  for item in second {",
        "    point Right = coordinate(x: item#x, y: item#y)",
        "  }",
        "}",
        "instance A = Scan(first: [(1, 2), (3, 4)], second: [(9, 8)])"
      ],
      expected: [[1, 2], [3, 4], [9, 8]],
      groups: [loop("A", "Left", [[1, 2], [3, 4]]), loop("A", "Right", [[9, 8]])]
    },
    {
      name: "root nested binders keep outer x and inner y",
      lines: [
        "const Outer: point[] = [(1, 2)]",
        "const Inner: point[] = [(3, 4), (9, 8)]",
        "for outer in Outer {",
        "  for inner in Inner {",
        "    point Mark = coordinate(x: outer#x, y: inner#y)",
        "  }",
        "}"
      ],
      expected: [[1, 4], [1, 8]],
      groups: [nested(null, "Mark", [[1, 4], [1, 8]])]
    },
    {
      name: "root siblings and nested same-name binders restore the outer member",
      lines: [
        "const Outer: point[] = [(1, 2)]",
        "const Inner: point[] = [(3, 4), (9, 8)]",
        "for item in Outer {",
        "  point Before = coordinate(x: item#x, y: item#y)",
        "  for item in Inner {",
        "    point Inside = coordinate(x: item#x, y: item#y)",
        "  }",
        "  point After = coordinate(x: item#x, y: item#y)",
        "}",
        "for item in Inner {",
        "  point Sibling = coordinate(x: item#x, y: item#y)",
        "}"
      ],
      expected: [[1, 2], [3, 4], [9, 8], [1, 2], [3, 4], [9, 8]],
      groups: [loop(null, "Before", [[1, 2]]), nested(null, "Inside", [[3, 4], [9, 8]]),
        loop(null, "After", [[1, 2]]), loop(null, "Sibling", [[3, 4], [9, 8]])]
    },
    {
      name: "nested Module binders keep outer x and inner y",
      lines: [
        "module Scan(outerItems: point[], innerItems: point[]) {",
        "  for outer in outerItems {",
        "    for inner in innerItems {",
        "      point Mark = coordinate(x: outer#x, y: inner#y)",
        "    }",
        "  }",
        "}",
        "instance A = Scan(outerItems: [(1, 2)], innerItems: [(3, 4), (9, 8)])"
      ],
      expected: [[1, 4], [1, 8]],
      groups: [nested("A", "Mark", [[1, 4], [1, 8]])]
    }
  ];
  const pointArrayEngines = ["TypeScript", "Rust"] as const;
  it.each(pointArrayForCases.flatMap((testCase) => pointArrayEngines.map((engine) => ({ ...testCase, engine }))))(
    "#2335 $engine: $name",
    async ({ engine, lines, expected, groups }) => {
      const fixture = fixtureFromSource(["nui 1", ...lines].join("\n"), true);
      expectCompiledWithoutErrors(fixture);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const options = optionsFor(fixture);
      const payload = engine === "TypeScript"
        ? evaluateElementsReferencePayload(fixture.elements, options)
        : await rustStdio.evaluate(fixture.elements, options);
      const result = evaluationPayloadToResult(payload);
      const points = [...result.computedGeometry.values()].flatMap((geometry) =>
        geometry.kind === "point" ? [[geometry.x, geometry.y]] : []
      );
      expect(points).toEqual(expected);
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors ?? []).toEqual([]);
      expectOccurrenceProvenance(fixture, result, groups);
      expect(runtimeDiagnosticsFor(fixture, payload)).toEqual([]);
    }
  );

  it.each([
    {
      name: "outside the declaring loop",
      source: ["const Inputs: point[] = [(1, 2)]", "for item in Inputs {",
        "  point Mark = from(source: item)", "}", "point Invalid = coordinate(x: item#x, y: item#y)"],
      receiver: "item"
    },
    {
      name: "inside a different sibling loop",
      source: ["const Inputs: point[] = [(1, 2)]", "for left in Inputs {", "  point Mark = from(source: left)",
        "}", "for right in Inputs {", "  point Invalid = coordinate(x: left#x, y: left#y)", "}"],
      receiver: "left"
    },
    {
      name: "on a nonpoint lexical binder",
      source: ["line Sample = segment(start: (0, 0), end: (3, 4))", "const Inputs: line[] = [Sample]",
        "for item in Inputs {", "  point Invalid = coordinate(x: item#x, y: item#y)", "}"],
      receiver: "item"
    }
  ])("#2335 rejects point attributes $name", ({ source, receiver }) => {
    const text = ["nui 1", ...source].join("\n");
    const result = compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1, true), text);
    expect(result.status).toBe("fatal");
    const expected = ["x", "y"].map(axis => {
      const from = text.indexOf(`${receiver}#${axis}`);
      return { from, to: from + receiver.length };
    });
    const errors = result.diagnostics.filter(diagnostic => diagnostic.severity === "error");
    expect(errors.map(diagnostic => ({
      code: diagnostic.code, span: diagnostic.physicalSpan?.segments
    }))).toEqual(expected.map(segment => ({ code: "numeric-binding-unresolved", span: [segment] })));
  });

  it("#2335 preserves ordinary drawable and public immutable point reads by identity", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "point Draw = coordinate(x: 17, y: -8)",
      "point Copy = coordinate(x: Draw#x, y: Draw#y)",
      "module Shape() {",
      "  export { const Anchor: point = coordinate(x: 3, y: 11) }",
      "}",
      "instance Use = Shape()",
      "point Out = coordinate(x: Use.Anchor#x, y: Use.Anchor#y)"
    ].join("\n"), true);
    expectCompiledWithoutErrors(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const both = await evaluateBoth(fixture);
    for (const result of [both.reference, both.rust]) {
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors ?? []).toEqual([]);
      expect(geometryFor(fixture, result, "Draw")).toMatchObject({ kind: "point", x: 17, y: -8 });
      expect(geometryFor(fixture, result, "Copy")).toMatchObject({ kind: "point", x: 17, y: -8 });
      expect(geometryFor(fixture, result, "Out")).toMatchObject({ kind: "point", x: 3, y: 11 });
    }
  });

  it.each([
    {
      type: "point",
      roots: [],
      seed: "point Seed = coordinate(x: 0, y: 0)",
      construction: "segment(start: last, end: (50, 50))",
      args: ["[(1, 2), (3, 4)]", "[(9, 8)]"],
      observe: [[[0, 0], [1, 2]], [[0, 0]]],
      final: [[3, 4, 50, 50], [9, 8, 50, 50]]
    },
    {
      type: "line",
      roots: [
        "line L1 = segment(start: (1, 2), end: (5, 6))",
        "line L2 = segment(start: (3, 4), end: (9, 10))",
        "line L3 = segment(start: (9, 8), end: (2, 1))"
      ],
      seed: "line Seed = segment(start: (0, 0), end: (50, 50))",
      construction: "from(source: last)",
      args: ["[L1, L2]", "[L3]"],
      observe: [[[0, 0, 50, 50], [1, 2, 5, 6]], [[0, 0, 50, 50]]],
      final: [[3, 4, 9, 10], [9, 8, 2, 1]]
    }
  ])("#2335 qualifies Module operand aliases before resolving a held $type", async ({ type, roots, seed, construction, args, observe, final }) => {
    const fixture = fixtureFromSource([
      "nui 1", ...roots,
      `module Scan(items: ${type}[]) {`,
      `  ${seed}`,
      `  for item in items carry last: ${type} = Seed {`,
      `    const Snapshot: ${type} = item`,
      `    line Observe = ${construction}`,
      "    next last = Snapshot",
      "  }",
      `  line Final = ${construction}`,
      "}",
      `instance A = Scan(items: ${args[0]})`,
      `instance B = Scan(items: ${args[1]})`
    ].join("\n"), true);
    expectCompiledWithoutErrors(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const wire = buildRustEvaluationInput(fixture.elements, optionsFor(fixture));
    const byId = new Map(wire.elements.map(element => [element.id, element]));
    const program = wire.geometryValueProgram ?? [];
    expect(program).toHaveLength(2);
    const owners = wire.bindingVersions?.forGroupOwners?.filter(owner => {
      const loop = byId.get(owner.elementId);
      return loop?.parentGroupId && byId.get(loop.parentGroupId)?.type === "moduleInstance";
    }) ?? [];
    expect(owners).toHaveLength(2);
    expect(new Set(owners.map(owner => owner.iterationBindingId)).size).toBe(2);
    for (const owner of owners) {
      const entry = program.find(candidate => candidate.frameOwnerIds?.includes(owner.ownerStatementId));
      expect(entry?.construction).toMatchObject({
        kind: "reference", target: { kind: "geometryValueForBinder", binderId: owner.iterationBindingId, geometryType: type }
      });
    }
    const payloads = [
      evaluateElementsReferencePayload(fixture.elements, optionsFor(fixture)),
      await rustStdio.evaluateInput(wire)
    ];
    for (const payload of payloads) {
      const result = evaluationPayloadToResult(payload);
      expect(runtimeDiagnosticsFor(fixture, payload)).toEqual([]);
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors ?? []).toEqual([]);
      expectOccurrenceProvenance(fixture, result, [
        loop("A", "Observe", observe[0]!), loop("B", "Observe", observe[1]!)
      ], "line");
      for (const [index, instanceName] of ["A", "B"].entries()) {
        const instance = elementNamed(fixture, instanceName);
        const finalTemplate = wire.elements.find(element => element.name === "Final" && element.parentGroupId === instance.id);
        if (!finalTemplate) throw new Error("missing instance Final template");
        const [startX, startY, endX, endY] = final[index]!;
        expect(result.computedGeometry.get(finalTemplate.id)).toMatchObject({
          kind: "line", start: { x: startX, y: startY }, end: { x: endX, y: endY }
        });
      }
    }
  });

  it("#2335 publishes exact loop-and-instance IDs and rejects foreign point binders at Rust admission", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "point item = coordinate(x: 100, y: 200)",
      "point Outside = coordinate(x: item#x, y: item#y)",
      "module Scan(first: point[], second: point[]) {",
      "  for item in first {",
      "    point Left = coordinate(x: item#x, y: item#y)",
      "  }",
      "  for item in second {",
      "    point Right = coordinate(x: item#x, y: item#y)",
      "  }",
      "}",
      "instance A = Scan(first: [(1, 2)], second: [(3, 4)])",
      "instance B = Scan(first: [(9, 8)], second: [(7, 6)])",
      "for i in range(min: 1, max: 1, step: 1) {",
      "  point Range = coordinate(x: i, y: 10)",
      "}"
    ].join("\n"), true);
    const input = buildRustEvaluationInput(fixture.elements, optionsFor(fixture));
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const numeric = input.scalarExpressionPayload?.numericBindings;
    if (!numeric) throw new Error("missing compiler-generated numeric payload");
    const elements = new Map(input.elements.map(element => [element.id, element]));
    const qualified = input.bindingVersions?.forGroupOwners;
    if (!qualified) throw new Error("missing concrete Module loop owners");
    const owned = (instance: string, name: string) => {
      const matches = input.elements.filter(element => {
        const loop = element.parentGroupId && elements.get(element.parentGroupId);
        const parent = loop && loop.parentGroupId && elements.get(loop.parentGroupId);
        return element.name === name && parent && parent.name === instance;
      });
      expect(matches).toHaveLength(1);
      const target = matches[0]!;
      const loop = qualified.find(owner => owner.elementId === target.parentGroupId);
      if (!loop) throw new Error("missing exact owning loop");
      const entries = numeric.filter(entry => entry.elementId === target.id);
      expect(entries).toHaveLength(2);
      expect(entries.map(entry => entry.typedExpression)).toEqual(["x", "y"].map(property => expect.objectContaining({
        kind: "geometryProperty", elementId: null, property, geometryValueBinderId: loop.iterationBindingId
      })));
      return { id: loop.iterationBindingId, entry: entries[0]! };
    };
    const aLeft = owned("A", "Left");
    const aRight = owned("A", "Right");
    const bLeft = owned("B", "Left");
    const bRight = owned("B", "Right");
    expect(new Set([aLeft.id, aRight.id, bLeft.id, bRight.id]).size).toBe(4);
    const { reference, rust } = await evaluateBoth(fixture);
    for (const passing of [reference, rust]) {
      expect(passing.errors).toEqual([]);
      expect(passing.geometryValueErrors ?? []).toEqual([]);
      expectOccurrenceProvenance(fixture, passing, [
        loop("A", "Left", [[1, 2]]), loop("A", "Right", [[3, 4]]),
        loop("B", "Left", [[9, 8]]), loop("B", "Right", [[7, 6]]), loop(null, "Range", [[1, 10]])
      ]);
    }
    const typed = aLeft.entry.typedExpression;
    if (typed?.kind !== "geometryProperty") throw new Error("missing direct point property");
    const range = input.elements.find(element => element.name === "Range");
    const outside = numeric.find(entry => entry.elementId === elementNamed(fixture, "Outside").id &&
      entry.parameterKey === aLeft.entry.parameterKey);
    const rangeEntry = numeric.find(entry => entry.elementId === range?.id && entry.parameterKey === aLeft.entry.parameterKey);
    if (!range?.parentGroupId || !rangeEntry || !outside) throw new Error("missing independent mutation controls");
    const withTyped = (victim: typeof aLeft.entry, expression: typeof typed) => ({
      ...input,
      scalarExpressionPayload: {
        ...input.scalarExpressionPayload,
        numericBindings: numeric.map(entry => entry === victim ? { ...entry, typedExpression: expression } : entry)
      }
    });
    for (const foreign of ["unknown-point-iteration", aRight.id, bLeft.id, `binding:iteration:${range.parentGroupId}`]) {
      await expect(rustStdio.evaluateInput(withTyped(aLeft.entry, {
        ...typed, geometryValueBinderId: foreign
      }))).rejects.toThrow("numeric-binding-payload-invalid: numeric binding typedExpression point binder is not owned");
    }
    await expect(rustStdio.evaluateInput(withTyped(rangeEntry, {
      ...typed, geometryValueBinderId: `binding:iteration:${range.parentGroupId}`
    }))).rejects.toThrow("numeric-binding-payload-invalid: numeric binding typedExpression point binder is not owned");
    await expect(rustStdio.evaluateInput(withTyped(outside, typed)))
      .rejects.toThrow("numeric-binding-payload-invalid: numeric binding typedExpression point binder is not owned");
  });

  it.each([
    { source: "[3, 7]", expected: 7 },
    { source: "[7, 3]", expected: 3 },
    { source: "[3]", expected: 3 },
    { source: "[]", expected: 1 }
  ])("selects the local scalar iteration slot for $source", async ({ source, expected }) => {
    for (const alias of [false, true]) {
      const fixture = fixtureFromSource([
        "nui 1",
        "const item: number = 99",
        `const Inputs: number[] = ${source}`,
        "for item in Inputs carry last: number = 1 {",
        "  const rooted: number = ::item",
        "  point Body = coordinate(x: rooted, y: 0)",
        ...(alias ? ["  const value: number = item"] : []),
        `  next last = ${alias ? "value" : "item"}`,
        "}",
        "const outside: number = item",
        "point Probe = coordinate(x: last, y: outside)"
      ].join("\n"), true);
      expectCompiledWithoutErrors(fixture);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const doc = fixture.compiled!.doc;
      const opts = optionsFor(fixture);
      const packet = buildRustEvaluationInput(fixture.elements, opts).bindingVersions;
      const owner = packet?.forGroupOwners?.[0];
      expect(owner?.iterationBindingId).toMatch(/^binding:iteration:/);
      const valueId = doc.bindingAnalysis?.catalog.bindings.find(binding => binding.name === "value")?.id;
      const carrier = alias
        ? packet?.versions.find(version => version.bindingId === valueId && version.kind === "declare")?.initializer
        : packet?.immutableForGroups?.[0]?.carries[0]?.nextExpression;
      expect(carrier).toMatchObject({ kind: "reference", bindingId: owner?.iterationBindingId });
      const { referencePayload, rustPayload, reference, rust } = await evaluateBoth(fixture);
      for (const [result, payload] of [[reference, referencePayload], [rust, rustPayload]] as const) {
        expect(runtimeDiagnosticsFor(fixture, payload)).toEqual([]);
        expect(result.errors).toEqual([]);
        expect(geometryFor(fixture, result, "Probe")).toMatchObject({ x: expected, y: 99 });
        const body = elementNamed(fixture, "Body");
        const emitted = result.forGroupGeneratedRows.filter(row => row.templateElementId === body.id);
        expect(emitted).toHaveLength(JSON.parse(source).length);
        for (const row of emitted) expect(result.computedGeometry.get(row.generatedElementId))
          .toMatchObject({ x: 99, y: 0 });
      }
    }
  }, 60_000);

  it.each([false, true])("preserves optional and string binder identity without changing their types (alias: %s)", (alias) => {
    for (const entry of [
      { outerType: "number", outer: "99", array: "number?[]", values: "[3, none]", carry: "number?", start: "none",
        declaredType: { kind: "optional", valueType: { kind: "number" } } },
      { outerType: "string", outer: '"outer"', array: "string[]", values: '["alpha", "omega"]', carry: "string", start: '"seed"',
        declaredType: { kind: "string" } }
    ]) {
      const fixture = fixtureFromSource([
        "nui 1",
        `const item: ${entry.outerType} = ${entry.outer}`,
        `const Inputs: ${entry.array} = ${entry.values}`,
        `for item in Inputs carry last: ${entry.carry} = ${entry.start} {`,
        ...(alias ? [`  const value: ${entry.carry} = item`] : []),
        `  next last = ${alias ? "value" : "item"}`,
        "}"
      ].join("\n"), true);
      expectCompiledWithoutErrors(fixture);
      const catalog = fixture.compiled!.doc.bindingAnalysis!.catalog;
      const packet = buildRustEvaluationInput(fixture.elements, optionsFor(fixture)).bindingVersions!;
      const owner = packet.forGroupOwners[0]!;
      expect(catalog.bindingsById.get(owner.iterationBindingId!)).toMatchObject({
        kind: "iteration", declaredType: entry.declaredType
      });
      const valueId = catalog.bindings.find(binding => binding.name === "value")?.id;
      const carrier = alias
        ? packet.versions.find(version => version.bindingId === valueId && version.kind === "declare")?.initializer
        : packet.immutableForGroups?.[0]?.carries[0]?.nextExpression;
      expect(carrier).toMatchObject({ kind: "reference", bindingId: owner.iterationBindingId });
    }
  });

  it("uses each real string member through an alias without replacing the outer label", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      'const item: string = "outer"',
      'const Items: string[] = ["alpha", "omega"]',
      'for item in Items carry last: string = "seed" {',
      "  const alias: string = item",
      "  text ItemLabel = label(text: alias, anchor: none, size: 3)",
      "  next last = alias",
      "}",
      "text LastLabel = label(text: last, anchor: none, size: 3)",
      "text OuterLabel = label(text: item, anchor: none, size: 3)"
    ].join("\n"), true);
    expectCompiledWithoutErrors(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const { referencePayload, rustPayload, reference, rust } = await evaluateBoth(fixture);
    for (const [result,payload] of [[reference, referencePayload], [rust, rustPayload]] as const) {
      expect(runtimeDiagnosticsFor(fixture, payload)).toEqual([]);
      expect(result.errors).toEqual([]);
      const templateId = elementNamed(fixture, "ItemLabel").id;
      const emitted = result.forGroupGeneratedRows.filter(row => row.templateElementId === templateId);
      expect(emitted.map(row => result.computedGeometry.get(row.generatedElementId))).toEqual([
        expect.objectContaining({text: "alpha"}), expect.objectContaining({text: "omega"})
      ]);
      expect(geometryFor(fixture, result, "LastLabel")).toMatchObject({ text: "omega" });
      expect(geometryFor(fixture, result, "OuterLabel")).toMatchObject({ text: "outer" });
    }
  }, 60_000);

  it.each([
    ["direct", ["alpha", "omega"], ["alpha", "omega"]],
    ["alias", ["alpha", "omega"], ["alpha", "omega"]],
    ["literal", ["alpha", "omega"], ["control", "control"]],
    ["direct", ["", "0", "false", "omega"], ["", "0", "false", "omega"]],
    ["direct", [], []],
    ["direct", ["singleton"], ["singleton"]]
  ] as const)("#2241 preserves exact collection label values (%s, %j)", async (mode, values, expected) => {
    const fixture = fixtureFromSource([
      "nui 1", 'const item: string = "outer"',
      `const Items: string[] = ${JSON.stringify(values)}`,
      'const Other: string[] = ["separate"]',
      "for item in Items {",
      ...(mode === "alias" ? ["  const value: string = item"] : []),
      `  text Main = label(text: ${mode === "alias" ? "value" : mode === "literal" ? '"control"' : "item"}, anchor: none, size: 3)`,
      "}", "for item in Other {",
      ...(mode === "direct" ? [] : ["  const peerValue: string = item"]),
      `  text Peer = label(text: ${mode === "direct" ? "item" : "peerValue"}, anchor: none, size: 3)`, "}",
      "text Outside = label(text: item, anchor: none, size: 3)"
    ].join("\n"), true);
    expectCompiledWithoutErrors(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const input = buildRustEvaluationInput(fixture.elements, optionsFor(fixture));
    expect(input.bindingVersions).toBeUndefined();
    const loops = input.elements.filter(element => element.type === "forGroup");
    expect(loops).toHaveLength(2);
    const main = elementNamed(fixture, "Main"), peer = elementNamed(fixture, "Peer");
    const outside = elementNamed(fixture, "Outside");
    const binding = fixture.compiled!.doc.bindingAnalysis!.catalog.bindings;
    const mainId = binding.find(entry => entry.kind === "iteration" && entry.id === `binding:iteration:${loops[0]!.id}`)!.id;
    const peerId = binding.find(entry => entry.kind === "iteration" && entry.id === `binding:iteration:${loops[1]!.id}`)!.id;
    const outsideId = binding.find(entry => entry.kind === "typed" && entry.name === "item")!.id;
    expect(new Set([mainId, peerId, outsideId]).size).toBe(3);
    const aliasId = binding.find(entry => entry.kind === "typed" && entry.name === "value")?.id;
    const peerAliasId = binding.find(entry => entry.kind === "typed" && entry.name === "peerValue")?.id;
    if (mode !== "direct") {
      expect(input.scalarProgram?.statements.find(statement => statement.bindingId === peerAliasId)?.declaration.initializer)
        .toMatchObject({ kind: "reference", bindingId: peerId });
    }
    for (const entries of [input.propertyBindings, input.textPropertyBindings]) {
      const lookup = (elementId: string) => entries?.find(entry => entry.elementId === elementId && entry.parameterKey === "text");
      expect(lookup(peer.id)).toMatchObject({ bindingId: mode === "direct" ? peerId : peerAliasId, expectedType: { kind: "string" } });
      expect(lookup(outside.id)).toMatchObject({ bindingId: outsideId, expectedType: { kind: "string" } });
      if (mode === "literal") expect(lookup(main.id)).toBeUndefined();
      else expect(lookup(main.id)).toMatchObject({
        bindingId: mode === "alias" ? aliasId : mainId, expectedType: { kind: "string" }
      });
    }
    const { reference, rust, referencePayload, rustPayload } = await evaluateBoth(fixture);
    for (const [result, payload] of [[reference, referencePayload], [rust, rustPayload]] as const) {
      expect(result.errors).toEqual([]);
      expect(runtimeDiagnosticsFor(fixture, payload)).toEqual([]);
      const rows = result.forGroupGeneratedRows.filter(row => row.templateElementId === main.id);
      expect(rows.map(row => row.occurrencePath)).toEqual(expected.map((_, iterationIndex) =>
        [{ templateForGroupId: loops[0]!.id, iterationIndex }]));
      expect(rows.map(row => result.computedGeometry.get(row.generatedElementId))).toEqual(
        expected.map(text => expect.objectContaining({ text })));
      const peers = result.forGroupGeneratedRows.filter(row => row.templateElementId === peer.id);
      expect(peers.map(row => row.occurrencePath)).toEqual([[{ templateForGroupId: loops[1]!.id, iterationIndex: 0 }]]);
      expect(result.computedGeometry.get(peers[0]!.generatedElementId)).toMatchObject({ text: "separate" });
      expect(geometryFor(fixture, result, "Outside")).toMatchObject({ text: "outer" });
      expect(result.computedScalarBindings?.has(mainId) ?? false).toBe(false);
      expect(result.computedScalarBindings?.has(peerId) ?? false).toBe(false);
    }
  });

  it("#2241 rejects unproven string iteration ownership through either decoder", async () => {
    const fixture = fixtureFromSource([
      "nui 1", 'const Outer: string = "outside"',
      'const Items: string[] = ["alpha"]', 'const Other: string[] = ["peer"]',
      "for item in Items {", "  text Main = label(text: item, anchor: none, size: 3)", "}",
      "for item in Other {", "  text Peer = label(text: item, anchor: none, size: 3)", "}",
      "text Outside = label(text: Outer, anchor: none, size: 3)"
    ].join("\n"), true);
    expectCompiledWithoutErrors(fixture);
    const input = buildRustEvaluationInput(fixture.elements, optionsFor(fixture));
    const main = elementNamed(fixture, "Main"), peer = elementNamed(fixture, "Peer");
    const outside = elementNamed(fixture, "Outside");
    const mainId = input.propertyBindings!.find(entry => entry.elementId === main.id && entry.parameterKey === "text")!.bindingId!;
    const peerId = input.propertyBindings!.find(entry => entry.elementId === peer.id && entry.parameterKey === "text")!.bindingId!;
    expect(mainId).not.toBe(peerId);
    for (const decoder of ["propertyBindings", "textPropertyBindings"] as const) {
      const negative = async (elementId: string, bindingId: string, wrongType = false, duplicateOwner = false) => {
        const entries = input[decoder]!.map(entry => entry.elementId === elementId && entry.parameterKey === "text"
          ? { ...entry, bindingId, ...(wrongType ? {expectedType: {kind:"number"} as const} : {}) }
          : entry);
        const owner = input.elements.find(element => mainId === `binding:iteration:${element.id}`)!;
        await expect(rustStdio.evaluateInput({
          ...input,
          ...(decoder === "textPropertyBindings" ? {propertyBindings: undefined} : {}),
          ...(duplicateOwner ? {elements: [...input.elements, owner]} : {}),
          [decoder]: entries
        })).rejects.toThrow(new RegExp(decoder === "propertyBindings"
          ? "invalid-binding-id: property binding" : "invalid-binding-id: text property binding"));
      };
      await negative(main.id, "binding:iteration:unknown");
      await negative(main.id, peerId);
      await negative(outside.id, mainId);
      await negative(main.id, mainId, true);
      await negative(main.id, mainId, false, true);
    }
  });

  it.each(["propertyBindings", "textPropertyBindings"] as const)(
    "#2241 B1 rejects contradictory collection member types in %s before evaluation", async (decoder) => {
      const fixture = fixtureFromSource([
        "nui 1", 'const Items: string[] = ["alpha", "omega"]',
        "for item in Items {", "  text Main = label(text: item, anchor: none, size: 3)", "}"
      ].join("\n"), true);
      expectCompiledWithoutErrors(fixture);
      const input = buildRustEvaluationInput(fixture.elements, optionsFor(fixture));
      const source = input.scalarProgram?.collectionValues?.find(value => value.kind === "literal");
      if (!source) throw new Error("expected authored string collection");
      const member = {kind:"literal",type:{kind:"number"},value:{kind:"number",value:7}} as const;
      for (const throughAlias of [false, true]) {
        const contradictory = throughAlias ? [
          {kind:"alias", valueId:source.valueId, targetValueId:"alternative-number-collection"} as const,
          {kind:"literal", valueId:"alternative-number-collection", members:[member]} as const
        ] : [{...source, members:[member]}];
        await expect.soft(rustStdio.evaluateInput({
          ...input, ...(decoder === "textPropertyBindings" ? {propertyBindings:undefined} : {}),
          scalarProgram: {...input.scalarProgram!, collectionValues:contradictory}
        })).rejects.toThrow(new RegExp(decoder === "propertyBindings"
          ? "invalid-binding-id: property binding" : "invalid-binding-id: text property binding"));
      }
    }
  );

  it.each(["propertyBindings", "textPropertyBindings"] as const)(
    "#2241 B1 rejects map producer dependencies in %s before evaluation", async (decoder) => {
      const fixture = fixtureFromSource([
        "nui 1", 'const Items: string[] = ["alpha"]',
        "for item in Items {", "  text Main = label(text: item, anchor: none, size: 3)", "}"
      ].join("\n"), true);
      expectCompiledWithoutErrors(fixture);
      const input = buildRustEvaluationInput(fixture.elements, optionsFor(fixture));
      const program = input.scalarProgram;
      const source = program?.collectionValues?.find(value => value.kind === "literal");
      if (!program || !source) throw new Error("expected authored string collection");
      const body = {kind:"stringLiteral", type:{kind:"string"}, value:"mapped", span:{start:0,end:1}} as const;
      const field = {recordStatementId:"Result", fieldIndex:0, type:{kind:"string"}} as const;
      const record = {kind:"recordMap", valueId:"mapped", sourceValueId:"source",
        sourceTypeIdentity:"Input", resultTypeIdentity:"Result",
        binderId:"local", binderFields:[], fields:[{...field, body}], sourceOrder:0} as const;
      const scalar = {kind:"map", valueId:"mapped", sourceValueId:"source", sourceElementType:{kind:"number"},
        resultElementType:{kind:"string"}, binderId:"local", body, sourceOrder:0} as const;
      const mismatch = {kind:"literal", valueId:"source", members:source.members} as const;
      const cycle = {kind:"alias", valueId:"source", targetValueId:"mapped"} as const;
      for (const producer of [scalar, record]) {
        const root = producer.kind === "recordMap"
          ? {kind:"recordField", valueId:source.valueId, sourceValueId:"mapped", field, sourceOrder:0} as const
          : {kind:"alias", valueId:source.valueId, targetValueId:"mapped"} as const;
        for (const dependency of [[], [cycle], [mismatch]]) {
          await expect.soft(rustStdio.evaluateInput({
            ...input, ...(decoder === "textPropertyBindings" ? {propertyBindings:undefined} : {}),
            scalarProgram: {...program, collectionValues:[root, producer, ...dependency]}
          })).rejects.toThrow(new RegExp(decoder === "propertyBindings"
            ? "invalid-binding-id: property binding" : "invalid-binding-id: text property binding"));
        }
      }
    }
  );

  it.each([
    ["Alias", ["alpha", "omega"]], ["Nothing", []]
  ] as const)("#2241 B1 retains ordinary typed aliases and empty sources (%s)", async (source, expected) => {
    const fixture = fixtureFromSource([
      "nui 1", 'const Words: string[] = ["alpha", "omega"]',
      "const Alias: string[] = Words",
      "const Nothing: string[] = []", `for item in ${source} {`,
      "  text Main = label(text: item, anchor: none, size: 3)", "}"
    ].join("\n"), true);
    expectCompiledWithoutErrors(fixture);
    const input = buildRustEvaluationInput(fixture.elements, optionsFor(fixture));
    expect(input.bindingVersions).toBeUndefined();
    expect(input.scalarProgram?.collectionValues?.some(entry => entry.kind === "alias")).toBe(true);
    const {reference, rust, referencePayload, rustPayload} = await evaluateBoth(fixture);
    const template = elementNamed(fixture, "Main");
    for (const [result, payload] of [[reference, referencePayload], [rust, rustPayload]] as const) {
      const rows = result.forGroupGeneratedRows.filter(row => row.templateElementId === template.id);
      expect(rows.map(row => result.computedGeometry.get(row.generatedElementId)))
        .toEqual(expected.map(text => expect.objectContaining({text})));
      expect(result.errors).toEqual([]);
      expect(runtimeDiagnosticsFor(fixture, payload)).toEqual([]);
    }
  });

  it("lowers the minimal indexed drawable reproducer and dispatches production Rust", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "for i in range(min: 0, max: 1, step: 1) {",
      "  point P = coordinate(x: i, y: 2)",
      "}",
      "line Use = segment(start: P[1], end: (0, 0))"
    ].join("\n"), true);
    expectCompiledWithoutErrors(fixture);

    const pointTemplate = elementNamed(fixture, "P");
    const target = occurrenceTargetFor(fixture, "Use");
    const pointSourceOrder = sourceOrderFor(fixture, "P");
    expect(target).toMatchObject({
      templateElementId: pointTemplate.id,
      geometryType: "point",
      sourceText: "P[1]"
    });
    expect(target.targetSourceOrder).toBe(pointSourceOrder);
    expect(target.index).not.toBeNull();

    const { reference, rust, options } = await evaluateBoth(fixture);
    for (const result of [reference, rust]) {
      expect(result.errors).toEqual([]);
      expect(occurrencePointsFor(fixture, result, pointTemplate.id).map(({ point }) => point)).toEqual([
        { x: 0, y: 2 },
        { x: 1, y: 2 }
      ]);
      expect(geometryFor(fixture, result, "Use")).toMatchObject({
        kind: "line",
        start: { x: 1, y: 2 },
        end: { x: 0, y: 0 }
      });
    }

    // The production host admits the same canonical occurrence input.
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const hostTransport = vi.fn<RustEvaluationTransport>((input) => rustStdio.evaluateInput(input));
    const { result: host } = renderHook(() => useEvaluationEngine(fixture.elements, options, 1, hostTransport));
    expect(host.current.rustEligible).toBe(true);
    await waitFor(() => expect(host.current.source).toBe("rust"));
    expect(host.current.evaluation.errors).toEqual([]);
    await waitFor(() => expect(host.current.evaluation.computedGeometry.get(elementNamed(fixture, "Use").id)).toMatchObject({
      kind: "line",
      start: { x: 1, y: 2 },
      end: { x: 0, y: 0 }
    }));
    expect(hostTransport).toHaveBeenCalledTimes(1);
  }, 30_000);

  it("selects the requested occurrences for two consumers of a numeric-carry loop", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "for i in range(min: 0, max: 1, step: 1) carry shift: number = 0 {",
      "  point P = coordinate(x: i + shift, y: 4)",
      "  next shift = shift + 10",
      "}",
      "line First = segment(start: P[0], end: (-1, 4))",
      "line Second = segment(start: P[0 + 1], end: (-1, 4))"
    ].join("\n"), true);
    expectCompiledWithoutErrors(fixture);

    const pointTemplate = elementNamed(fixture, "P");
    const firstTarget = occurrenceTargetFor(fixture, "First");
    const secondTarget = occurrenceTargetFor(fixture, "Second");
    expect(firstTarget).toMatchObject({ kind: "forGroupOccurrence", templateElementId: pointTemplate.id, targetSourceOrder: sourceOrderFor(fixture, "P") });
    expect(firstTarget.index).not.toBeNull();
    expect(secondTarget).toMatchObject({ kind: "forGroupOccurrence", templateElementId: pointTemplate.id, targetSourceOrder: sourceOrderFor(fixture, "P") });
    expect(secondTarget.index).toMatchObject({ kind: expect.any(String) });

    const { reference, rust } = await evaluateBoth(fixture);
    for (const result of [reference, rust]) {
      expect(result.errors).toEqual([]);
      expect(occurrencePointsFor(fixture, result, pointTemplate.id).map(({ point }) => point)).toEqual([
        { x: 0, y: 4 },
        { x: 11, y: 4 }
      ]);
      expect(geometryFor(fixture, result, "First")).toMatchObject({ start: { x: 0, y: 4 } });
      expect(geometryFor(fixture, result, "Second")).toMatchObject({ start: { x: 11, y: 4 } });
    }
  }, 30_000);

  it("keeps no-carry and nested occurrence order in compiler targets and runtime provenance", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "for i in range(min: 0, max: 1, step: 1) {",
      "  for j in range(min: 0, max: 1, step: 1) {",
      "    point P = coordinate(x: i * 10 + j, y: 5)",
      "  }",
      "}",
      "line First = segment(start: P[0], end: (0, 0))",
      "line Last = segment(start: P[3], end: (0, 0))"
    ].join("\n"), true);
    expectCompiledWithoutErrors(fixture);

    const pointTemplate = elementNamed(fixture, "P");
    const firstTarget = occurrenceTargetFor(fixture, "First");
    const lastTarget = occurrenceTargetFor(fixture, "Last");
    expect(firstTarget.templateElementId).toBe(pointTemplate.id);
    expect(lastTarget.templateElementId).toBe(pointTemplate.id);
    expect(firstTarget.targetSourceOrder).toBe(sourceOrderFor(fixture, "P"));
    expect(lastTarget.targetSourceOrder).toBe(sourceOrderFor(fixture, "P"));

    const { reference, rust } = await evaluateBoth(fixture);
    for (const result of [reference, rust]) {
      expect(result.errors).toEqual([]);
      const rows = occurrencePointsFor(fixture, result, pointTemplate.id);
      expect(rows.map(({ row }) => row.occurrencePath.map((step) => step.iterationIndex))).toEqual([
        [0, 0],
        [0, 1],
        [1, 0],
        [1, 1]
      ]);
      expect(rows.map(({ point }) => point)).toEqual([
        { x: 0, y: 5 },
        { x: 1, y: 5 },
        { x: 10, y: 5 },
        { x: 11, y: 5 }
      ]);
      expect(geometryFor(fixture, result, "First")).toMatchObject({ start: { x: 0, y: 5 } });
      expect(geometryFor(fixture, result, "Last")).toMatchObject({ start: { x: 11, y: 5 } });
    }
  }, 30_000);

  it("lowers occurrence indexes for derived-point and geometry-property consumers", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "for i in range(min: 0, max: 1, step: 1) {",
      "  line H = segment(start: (0, i * 10), end: (10, i * 10))",
      "}",
      "line Use = segment(start: H[1]#end, end: (0, 0))",
      "point Measure = coordinate(x: H[1]#length, y: 0)"
    ].join("\n"), true);
    expectCompiledWithoutErrors(fixture);

    const lineTemplate = elementNamed(fixture, "H");
    const loweredOccurrenceNodes = recordsWith([...(fixture.compiled?.doc.numericBindings?.values() ?? [])], (record) =>
      record.forGroupOccurrenceTemplateElementId === lineTemplate.id
    );
    expect(loweredOccurrenceNodes.length).toBeGreaterThan(0);
    expect(loweredOccurrenceNodes.every((record) => record.forGroupOccurrenceIndex !== null)).toBe(true);
    expect(loweredOccurrenceNodes[0]?.targetSourceOrder).toBe(sourceOrderFor(fixture, "H"));
    expect(occurrenceTargetFor(fixture, "Use")).toMatchObject({
      templateElementId: lineTemplate.id,
      pointKey: "end",
      targetSourceOrder: sourceOrderFor(fixture, "H")
    });

    const { reference, rust } = await evaluateBoth(fixture);
    for (const result of [reference, rust]) {
      expect(result.errors).toEqual([]);
      expect(geometryFor(fixture, result, "Use")).toMatchObject({
        kind: "line",
        start: { x: 10, y: 10 },
        end: { x: 0, y: 0 }
      });
      expect(geometryFor(fixture, result, "Measure")).toMatchObject({
        kind: "point",
        x: 10,
        y: 0
      });
    }
  }, 30_000);

  it.each(["root", "module"] as const)("#2810 reads the exact prior line in each %s range iteration", async scope => {
    const body = [
      "for i in range(min: 1, max: 2, step: 1) {",
      "  line L = segment(start: (dx + 20 * i, 0), end: (dx + 20 * i, 8))",
      "  const Saved: line = L",
      "  line Direct = from(source: L)",
      "  line Aliased = from(source: Saved)",
      "  line Indexed = from(source: L[0])",
      "}"
    ];
    const fixture = fixtureFromSource(["nui 1", ...(scope === "root"
      ? ["const dx: number = 0", ...body]
      : ["module Piece(dx: number) {", ...body, "}", "instance Off = Piece(dx: 0)", "instance On = Piece(dx: 100)"]
    )].join("\n"), true);
    expectCompiledWithoutErrors(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    const ts = evaluateElementsReferencePayload(fixture.elements, options);
    const native = await rustStdio.evaluate(fixture.elements, options);
    for (const payload of [ts, native]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      const sourceRows = result.forGroupGeneratedRows.filter(row => row.elementName.endsWith("] L"));
      expect(sourceRows).toHaveLength(scope === "root" ? 2 : 4);
      const offsets = scope === "root" ? [0] : [0, 100];
      for (const offset of offsets) {
        const matching = sourceRows.filter(row => {
          const geometry = result.computedGeometry.get(row.generatedElementId);
          return geometry?.kind === "line" && geometry.start.x === offset + 20 * (row.iterationIndex + 1);
        });
        expect(matching.map(row => row.iterationIndex)).toEqual([0, 1]);
        for (const source of matching) {
          const expectedX = offset + 20 * (source.iterationIndex + 1);
          const peers = result.forGroupGeneratedRows.filter(row => row.forGroupId === source.forGroupId &&
            row.iterationIndex === source.iterationIndex);
          expect(peers).toHaveLength(4);
          for (const name of ["Direct", "Aliased", "Indexed"]) {
            const occurrences = peers.filter(row => row.elementName.endsWith(`] ${name}`));
            expect(occurrences).toHaveLength(1);
            const row = occurrences[0]!;
            expect(row.occurrencePath).toEqual(source.occurrencePath);
            expect(row.generatedElementId).not.toBe(source.generatedElementId);
            const x = name === "Indexed" ? offset + 20 : expectedX;
            expect(result.computedGeometry.get(row.generatedElementId)).toMatchObject({
              kind: "line", elementId: row.generatedElementId, start: { x, y: 0 }, end: { x, y: 8 }
            });
          }
        }
      }
    }
    expect(normalizeParityPayload(native)).toEqual(normalizeParityPayload(ts));
  }, 30_000);

  it.each([
    ["out-of-range", "line L = segment(start: (20 * i, 0), end: (20 * i, 8))", "line Read = from(source: L[2])",
      "evaluation-collection-index-invalid"],
    ["forward", "line Read = from(source: L)", "line L = segment(start: (20 * i, 0), end: (20 * i, 8))",
      "evaluation-collection-index-unavailable"]
  ])("#2810 does not fall back to another iteration for %s line references", async (_case, first, second, code) => {
    const fixture = fixtureFromSource([
      "nui 1", "for i in range(min: 1, max: 2, step: 1) {", first, second, "}"
    ].join("\n"), true);
    expectCompiledWithoutErrors(fixture);
    const { reference, rust } = await evaluateBoth(fixture);
    for (const result of [reference, rust]) {
      const errors = result.errors.filter(error => error.elementName.endsWith("] Read"));
      expect(errors).toHaveLength(2);
      for (const error of errors) expect(error.message).toContain(code);
      expect([...result.computedGeometry.values()].some(value => value.name.endsWith("] Read"))).toBe(false);
    }
  }, 30_000);

  it("#2810 keeps a failed current line unavailable even after a valid earlier occurrence", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "for i in range(min: 1, max: 2, step: 1) {",
      "  line L = segment(start: (20 / (2 - i), 0), end: (20 / (2 - i), 8))",
      "  line Read = from(source: L)",
      "}"
    ].join("\n"), true);
    expectCompiledWithoutErrors(fixture);
    const { reference, rust } = await evaluateBoth(fixture);
    for (const result of [reference, rust]) {
      expect([...result.computedGeometry.values()].filter(value => value.name.endsWith("] Read")))
        .toMatchObject([{ name: "[i=1] Read", kind: "line", start: { x: 20, y: 0 }, end: { x: 20, y: 8 } }]);
      expect(issueMessagesFor(result, "[i=2] Read").join("\n"))
        .toContain("evaluation-collection-index-unavailable");
    }
  }, 30_000);

  it("keeps canonical diagnostics for invalid, unavailable, and out-of-range selectors", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "for i in range(min: 0, max: 1, step: 1) {",
      "  point P = coordinate(x: i, y: 2)",
      "}",
      "line Negative = segment(start: P[-1], end: (0, 0))",
      "line Fractional = segment(start: P[0.5], end: (0, 0))",
      "line NonFinite = segment(start: P[1 / 0], end: (0, 0))",
      "line OutOfRange = segment(start: P[2], end: (0, 0))",
      "line Bare = segment(start: P, end: (0, 0))"
    ].join("\n"), true);
    const { reference, rust } = await evaluateBoth(fixture);

    for (const result of [reference, rust]) {
      expect(issueMessagesFor(result, "Negative").join("\n")).toContain("evaluation-collection-index-invalid");
      expect(issueMessagesFor(result, "Fractional").join("\n")).toContain("evaluation-collection-index-invalid");
      expect(issueMessagesFor(result, "OutOfRange").join("\n")).toContain("evaluation-collection-index-invalid");
      expect(issueMessagesFor(result, "NonFinite").join("\n")).toContain("evaluation-divide-by-zero");
      expect(result.errors.some((error) => error.elementName === "Bare" && error.missingDependencyId === "P")).toBe(true);
      expect(result.errors.some((error) => error.elementName !== "Bare" && error.missingDependencyId.startsWith("P["))).toBe(false);
    }

    const invalidType = compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1, true), [
      "nui 1",
      "for i in range(min: 0, max: 0, step: 1) {",
      "  point P = coordinate(x: i, y: 2)",
      "}",
      "line Invalid = segment(start: P[true], end: (0, 0))"
    ].join("\n"));
    expect(invalidType.status).toBe("fatal");
    expect(invalidType.diagnostics.some((diagnostic) => diagnostic.severity === "error")).toBe(true);
    expect(invalidType.diagnostics.some((diagnostic) => diagnostic.code.includes("index"))).toBe(true);
  }, 30_000);

  it("preserves source-position availability and legacy root/map controls", async () => {
    const early = fixtureFromSource([
      "nui 1",
      "line Early = segment(start: P[0], end: (0, 0))",
      "for i in range(min: 0, max: 0, step: 1) {",
      "  point P = coordinate(x: i, y: 2)",
      "}"
    ].join("\n"), true);
    expectCompiledWithoutErrors(early);
    const earlyResults = await evaluateBoth(early);
    for (const result of [earlyResults.reference, earlyResults.rust]) {
      expect(issueMessagesFor(result, "Early").join("\n")).toContain("evaluation-collection-index-unavailable");
      expect(geometryFor(early, result, "Early")).toBeUndefined();
    }

    const singular = fixtureFromSource([
      "nui 1",
      "point P = coordinate(x: 4, y: 6)",
      "line Use = segment(start: P, end: (0, 0))"
    ].join("\n"), true);
    expectCompiledWithoutErrors(singular);
    expect(geometryTargetsFor(singular, "Use").some((target) => target.kind === "forGroupOccurrence")).toBe(false);
    const singularResults = await evaluateBoth(singular);
    for (const result of [singularResults.reference, singularResults.rust]) {
      expect(result.errors).toEqual([]);
      expect(geometryFor(singular, result, "Use")).toMatchObject({ start: { x: 4, y: 6 } });
    }

    const immutableMap = fixtureFromSource([
      "nui 1",
      "const points: point[] = [(1, 2), (3, 4)]",
      "line Use = segment(start: points[1], end: (0, 0))"
    ].join("\n"), true);
    expectCompiledWithoutErrors(immutableMap);
    const mapResults = await evaluateBoth(immutableMap);
    for (const result of [mapResults.reference, mapResults.rust]) {
      expect(result.errors).toEqual([]);
      expect(geometryFor(immutableMap, result, "Use")).toMatchObject({ start: { x: 3, y: 4 } });
    }

    // SAY-491 control: runtime-generated immutable map values remain published
    // with their compiler-owned occurrence identities through persistent Rust.
    const carriedMap = fixtureFromSource([
      "nui 1",
      "point Seed = coordinate(x: 0, y: 0)",
      "const points: point[] = [(1, 2), (3, 4)]",
      "const mapped: point[] = for p in points { p }",
      "for p in mapped carry last: point = Seed {",
      "  next last = p",
      "}",
      "const resultX: number = last#x"
    ].join("\n"), true);
    expectCompiledWithoutErrors(carriedMap);
    const carryResults = await evaluateBoth(carriedMap);
    const expectedMapEntries = carriedMap.compiled?.doc.geometryValueProgram?.filter((entry) =>
      entry.occurrence.mappedMemberIndex !== undefined
    ) ?? [];
    expect(expectedMapEntries).toHaveLength(2);
    expect(expectedMapEntries.map((entry) => entry.occurrence.mappedMemberIndex)).toEqual([0, 1]);
    for (const result of [carryResults.reference, carryResults.rust]) {
      const published = expectedMapEntries.map((entry) =>
        result.computedGeometryValues.get(geometryValueOccurrenceKey(entry.occurrence))
      );
      expect(published.map((entry) => entry?.value)).toEqual([
        { kind: "point", x: 1, y: 2 },
        { kind: "point", x: 3, y: 4 }
      ]);
      expect(scalarNumberFor(carriedMap, result, "resultX")).toMatchObject({
        status: "ok",
        value: { kind: "number", value: 3 }
      });
    }
  }, 60_000);

  it("preserves nested mapped geometry snapshots for each outer carry iteration", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const initial: point[] = [(1, 2)]",
      "for i in range(min: 0, max: 1, step: 1) carry a: point[] = initial {",
      "  for j in range(min: 0, max: 0, step: 1) carry b: point[] = a {",
      "    const mapped: point[] = for item in b { coordinate(x: item#x + 1, y: item#y) }",
      "    next b = mapped",
      "  }",
      "  line Observe = segment(start: b[0], end: (0, 0))",
      "  next a = b",
      "}",
      "line EscapedCarry = segment(start: a[0], end: (0, 0))",
      "line Use = segment(start: Observe[1]#start, end: (0, 0))"
    ].join("\n"), true);
    expectCompiledWithoutErrors(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    expect(geometryTargetsFor(fixture, "Observe")).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: "collectionIndex" })])
    );

    const { options, referencePayload, rustPayload, reference, rust } = await evaluateBoth(fixture);
    const referenceObservers = generatedLinesFor(fixture, reference, "Observe");
    const rustObservers = generatedLinesFor(fixture, rust, "Observe");

    expect(referenceObservers.map(({ geometry }) => ({ x: geometry.start.x, y: geometry.start.y })))
      .toEqual([{ x: 2, y: 2 }, { x: 3, y: 2 }]);
    expect(rustObservers.map(({ geometry }) => ({ x: geometry.start.x, y: geometry.start.y })))
      .toEqual([{ x: 2, y: 2 }, { x: 3, y: 2 }]);
    expect(new Set(rustObservers.map(({ row }) => row.generatedElementId)).size).toBe(2);
    expect(rustObservers.map(({ row }) => row.occurrencePath)).toEqual(
      referenceObservers.map(({ row }) => row.occurrencePath)
    );
    expect(rustObservers.map(({ row }) => row.occurrencePath.map((step) => step.iterationIndex)))
      .toEqual([[0], [1]]);
    expect(geometryFor(fixture, rust, "Use")).toMatchObject({
      kind: "line",
      start: { x: 3, y: 2 },
      end: { x: 0, y: 0 }
    });
    expect(geometryFor(fixture, rust, "EscapedCarry")).toMatchObject({
      kind: "line",
      start: { x: 3, y: 2 },
      end: { x: 0, y: 0 }
    });
    expect(rust.errors).toEqual([]);
    expect(runtimeDiagnosticsFor(fixture, referencePayload)).toEqual([]);
    expect(runtimeDiagnosticsFor(fixture, rustPayload)).toEqual([]);

    const hostTransport = vi.fn<RustEvaluationTransport>((input) => rustStdio.evaluateInput(input));
    const { result: host } = renderHook(() => useEvaluationEngine(fixture.elements, options, 1, hostTransport));
    expect(host.current.rustEligible).toBe(true);
    await waitFor(() => expect(host.current.source).toBe("rust"));
    expect(host.current.evaluation.errors).toEqual([]);
    await waitFor(() => expect(geometryFor(fixture, host.current.evaluation, "Use")).toMatchObject({
      kind: "line",
      start: { x: 3, y: 2 }
    }));
    expect(hostTransport).toHaveBeenCalledTimes(1);
  }, 30_000);

  it("carries three refreshed mapped geometry snapshots across outer iterations", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const initial: point[] = [(1, 2)]",
      "for i in range(min: 0, max: 2, step: 1) carry a: point[] = initial {",
      "  for j in range(min: 0, max: 0, step: 1) carry b: point[] = a {",
      "    const mapped: point[] = for item in b { coordinate(x: item#x + 2, y: item#y + 1) }",
      "    next b = mapped",
      "  }",
      "  line Observe = segment(start: b[0], end: (0, 0))",
      "  next a = b",
      "}"
    ].join("\n"), true);
    expectCompiledWithoutErrors(fixture);
    const { reference, rust, referencePayload, rustPayload } = await evaluateBoth(fixture);

    for (const result of [reference, rust]) {
      const observers = generatedLinesFor(fixture, result, "Observe");
      expect(observers.map(({ geometry }) => ({ x: geometry.start.x, y: geometry.start.y })))
        .toEqual([{ x: 3, y: 3 }, { x: 5, y: 4 }, { x: 7, y: 5 }]);
      expect(new Set(observers.map(({ row }) => row.generatedElementId)).size).toBe(3);
      expect(observers.map(({ row }) => row.occurrencePath.map((step) => step.iterationIndex)))
        .toEqual([[0], [1], [2]]);
      expect(result.errors).toEqual([]);
    }
    expect(runtimeDiagnosticsFor(fixture, referencePayload)).toEqual([]);
    expect(runtimeDiagnosticsFor(fixture, rustPayload)).toEqual([]);
  }, 30_000);

  it("preserves both mapped members in each nested carry snapshot and keeps root and one-iteration controls", async () => {
    const twoMembers = fixtureFromSource([
      "nui 1",
      "const initial: point[] = [(1, 2), (3, 4)]",
      "for i in range(min: 0, max: 1, step: 1) carry a: point[] = initial {",
      "  for j in range(min: 0, max: 0, step: 1) carry b: point[] = a {",
      "    const mapped: point[] = for item in b { coordinate(x: item#x + 1, y: item#y) }",
      "    next b = mapped",
      "  }",
      "  line Observe = segment(start: b[0], end: b[1])",
      "  next a = b",
      "}"
    ].join("\n"), true);
    expectCompiledWithoutErrors(twoMembers);
    const twoMemberResults = await evaluateBoth(twoMembers);
    for (const result of [twoMemberResults.reference, twoMemberResults.rust]) {
      const observers = generatedLinesFor(twoMembers, result, "Observe");
      expect(observers.map(({ geometry }) => ({
        start: { x: geometry.start.x, y: geometry.start.y },
        end: { x: geometry.end.x, y: geometry.end.y }
      }))).toEqual([
        { start: { x: 2, y: 2 }, end: { x: 4, y: 4 } },
        { start: { x: 3, y: 2 }, end: { x: 5, y: 4 } }
      ]);
      expect(new Set(observers.map(({ row }) => row.generatedElementId)).size).toBe(2);
      expect(observers.map(({ row }) => row.occurrencePath.map((step) => step.iterationIndex)))
        .toEqual([[0], [1]]);
      expect(result.errors).toEqual([]);
    }
    expect(runtimeDiagnosticsFor(twoMembers, twoMemberResults.rustPayload)).toEqual([]);

    const oneIteration = fixtureFromSource([
      "nui 1",
      "const initial: point[] = [(1, 2)]",
      "for i in range(min: 0, max: 0, step: 1) carry a: point[] = initial {",
      "  for j in range(min: 0, max: 0, step: 1) carry b: point[] = a {",
      "    const mapped: point[] = for item in b { coordinate(x: item#x + 1, y: item#y) }",
      "    next b = mapped",
      "  }",
      "  line Observe = segment(start: b[0], end: (0, 0))",
      "  next a = b",
      "}"
    ].join("\n"), true);
    expectCompiledWithoutErrors(oneIteration);
    const oneIterationResults = await evaluateBoth(oneIteration);
    for (const result of [oneIterationResults.reference, oneIterationResults.rust]) {
      const observers = generatedLinesFor(oneIteration, result, "Observe");
      expect(observers.map(({ geometry }) => ({ x: geometry.start.x, y: geometry.start.y })))
        .toEqual([{ x: 2, y: 2 }]);
      expect(result.errors).toEqual([]);
    }

    const rootMap = fixtureFromSource([
      "nui 1",
      "const points: point[] = [(1, 2), (4, 5)]",
      "const mapped: point[] = for item in points { coordinate(x: item#x + 1, y: item#y) }",
      "line Use = segment(start: mapped[1], end: (0, 0))"
    ].join("\n"), true);
    expectCompiledWithoutErrors(rootMap);
    const rootResults = await evaluateBoth(rootMap);
    for (const result of [rootResults.reference, rootResults.rust]) {
      expect(geometryFor(rootMap, result, "Use")).toMatchObject({
        kind: "line",
        start: { x: 5, y: 5 },
        end: { x: 0, y: 0 }
      });
      expect(result.errors).toEqual([]);
    }
    expect(runtimeDiagnosticsFor(rootMap, rootResults.rustPayload)).toEqual([]);
  }, 60_000);
});
