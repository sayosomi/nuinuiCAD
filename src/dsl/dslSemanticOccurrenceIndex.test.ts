import { describe, expect, it } from "vitest";
import {
  createDslSemanticOccurrenceIndex,
  createNuiLanguageSession,
  dslSemanticIdentityKey
} from "@nuinuicad/nui-language";
import { AutomationDocument, type LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { evaluateElements } from "../geometry/evaluate";

describe("#1652 label template authored spans", () => {
  it("resolves and renames separate holes and concatenation operands at exact physical offsets", () => {
    const source = [
      "nui 1",
      'const Word: string = "AB"',
      "text Note = label(",
      '  text: "first ${Word}\\n" +',
      '        Word + "last ${Word}",',
      "  anchor: (0, 0), size: 3,",
      ")"
    ].join("\n");
    const occurrences = [...source.matchAll(/\bWord\b/g)].map(match => ({ from: match.index, to: match.index + 4 }));
    const session = createNuiLanguageSession(source);
    for (const range of occurrences.slice(1)) {
      expect(session.definition(range.from + 1)).toEqual({ referenceRange: range, declarationRange: occurrences[0] });
      const rename = session.rename(range.from + 1, "Phrase");
      expect(rename.status).toBe("ok");
      if (rename.status === "ok") {
        expect(rename.plan.edits.map(({ from, to, expectedText, newText }) => ({ from, to, expectedText, newText })))
          .toEqual(occurrences.map(range => ({ ...range, expectedText: "Word", newText: "Phrase" })));
      }
    }
  });
});

const PROBE_NAME = "ProbeLine";

type Range = { from: number; to: number };
type Fixture = {
  name: string;
  source: string;
  operands: readonly string[];
};

const endpointFixtures: readonly Fixture[] = [
  {
    name: "A root single-line",
    source: [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 50, y: 0)",
      "line ProbeLine = segment(start: A, end: B)",
      "const turn: number = angle(ProbeLine#end, ProbeLine#start)"
    ].join("\n"),
    operands: ["ProbeLine#end", "ProbeLine#start"]
  },
  {
    name: "B root multiline",
    source: [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 50, y: 0)",
      "line ProbeLine = segment(start: A, end: B)",
      "const turn: number =",
      "  angle(ProbeLine#end, ProbeLine#start)",
      "  - angle(ProbeLine#start, ProbeLine#end)"
    ].join("\n"),
    operands: ["ProbeLine#end", "ProbeLine#start", "ProbeLine#start", "ProbeLine#end"]
  },
  {
    name: "C group multiline",
    source: [
      "nui 1",
      "namespace Sample {",
      "  point A = coordinate(x: 0, y: 0)",
      "  point B = coordinate(x: 50, y: 0)",
      "  line ProbeLine = segment(start: A, end: B)",
      "  const turn: number =",
      "    angle(ProbeLine#end, ProbeLine#start)",
      "    - angle(ProbeLine#start, ProbeLine#end)",
      "}"
    ].join("\n"),
    operands: ["ProbeLine#end", "ProbeLine#start", "ProbeLine#start", "ProbeLine#end"]
  }
];

const errorDiagnostics = (compiled: ReturnType<AutomationDocument["getState"]>["currentCompiled"]) =>
  compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error");

const rangesForAuthoredOperands = (source: string, operands: readonly string[]): Range[] => {
  let cursor = 0;
  return operands.map((operand) => {
    const start = source.indexOf(operand, cursor);
    if (start < 0) throw new Error("missing authored operand " + operand);
    cursor = start + operand.length;
    const identifier = operand.slice(0, operand.indexOf("#"));
    return { from: start, to: start + identifier.length };
  });
};

const normalizeRenamedDisplayNames = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(normalizeRenamedDisplayNames);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, nested]) => [
    key,
    key === "name" ? "<renamed>" : normalizeRenamedDisplayNames(nested)
  ]));
};

const probeDeclarationFor = (compiled: ReturnType<AutomationDocument["getState"]>["currentCompiled"]) => {
  const declaration = compiled.sourceLexicalNamespace?.allDeclarations.find((candidate) =>
    candidate.kind === "geometry" && candidate.name === PROBE_NAME
  );
  if (!declaration) throw new Error("missing compiler declaration " + PROBE_NAME);
  const elementId = compiled.statementMap?.elementIdByStatementIndex.get(declaration.statementIndex);
  if (!elementId) throw new Error("missing stable element identity for " + PROBE_NAME);
  const nameOffset = compiled.spans.sourceMap.source.indexOf("line " + PROBE_NAME) + "line ".length;
  return {
    statementId: declaration.statementId,
    identity: { kind: "element" as const, elementId },
    range: { from: nameOffset, to: nameOffset + PROBE_NAME.length }
  };
};

const targetStatementId = (target: unknown): string | null => {
  if (!target || typeof target !== "object" || !("statementId" in target)) return null;
  return typeof target.statementId === "string" ? target.statementId : null;
};

const applyEdits = (
  source: string,
  edits: readonly { from: number; to: number; newText: string }[]
) => [...edits]
  .sort((left, right) => right.from - left.from || right.to - left.to)
  .reduce((text, edit) => text.slice(0, edit.from) + edit.newText + text.slice(edit.to), source);

const evaluateCompiled = (compiled: ReturnType<AutomationDocument["getState"]>["currentCompiled"]) => {
  if (!compiled.document) throw new Error("expected a compiled document");
  return evaluateElements(compiled.document.elements, buildEvaluationOptions({
    compiledDocument: compiled as LastGoodDslDocument,
    evaluationLimitIndex: compiled.document.evaluationLimitIndex
  }));
};

const assertResolvedEndpointIndex = (
  source: string,
  operands: readonly string[],
  compiled: ReturnType<AutomationDocument["getState"]>["currentCompiled"],
  session: ReturnType<typeof createNuiLanguageSession>
) => {
  expect(errorDiagnostics(compiled)).toEqual([]);
  expect(session.getSource()).toBe(source);
  const declaration = probeDeclarationFor(compiled);
  const expectedOperandRanges = rangesForAuthoredOperands(source, operands).sort((a, b) => a.from - b.from);

  const semanticAnalysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const compilerArguments = [...(semanticAnalysis?.rootScalarExpressionsByStatementId.values() ?? [])]
    .flatMap((site) => site.expression.geometryBuiltinArguments)
    .filter((argument) => targetStatementId(argument.reference.target) === declaration.statementId);
  expect(compilerArguments).toHaveLength(operands.length);

  const index = createDslSemanticOccurrenceIndex(compiled);
  const targetKey = dslSemanticIdentityKey(declaration.identity);
  const targetOccurrences = index.occurrences
    .filter((occurrence) => dslSemanticIdentityKey(occurrence.identity) === targetKey)
    .map(({ kind, from, to }) => ({ kind, from, to }));
  const expectedOccurrences = [
    { kind: "declaration" as const, ...declaration.range },
    ...expectedOperandRanges.map((range) => ({ kind: "reference" as const, ...range }))
  ].sort((a, b) => a.from - b.from || a.to - b.to);
  expect(targetOccurrences).toEqual(expectedOccurrences);

  for (const range of expectedOperandRanges) {
    expect(source.slice(range.from, range.to)).toBe(PROBE_NAME);
    expect(source[range.to]).toBe("#");
    expect(index.occurrences.filter((occurrence) =>
      occurrence.kind === "reference" &&
      occurrence.from === range.from &&
      occurrence.to === range.to &&
      dslSemanticIdentityKey(occurrence.identity) === targetKey
    )).toHaveLength(1);
    expect(index.occurrences.filter((occurrence) =>
      occurrence.kind === "reference" && occurrence.from === range.from && occurrence.to === range.to
    ).map((occurrence) => dslSemanticIdentityKey(occurrence.identity))).toEqual([targetKey]);
    expect(session.definition(range.from + 1)).toEqual({
      referenceRange: range,
      declarationRange: declaration.range
    });
    expect(session.references(range.from + 1)).toEqual({
      declarationRange: declaration.range,
      referenceRanges: expectedOperandRanges
    });
  }
  expect(session.references(declaration.range.from + 1)).toEqual({
    declarationRange: declaration.range,
    referenceRanges: expectedOperandRanges
  });

  const rename = session.rename(declaration.range.from + 1, "ProbeRenamed");
  expect(rename.status).toBe("ok");
  if (rename.status !== "ok") return;
  expect(rename.plan.edits.map(({ from, to, expectedText, newText }) => ({ from, to, expectedText, newText }))).toEqual(
    expectedOccurrences.map(({ from, to }) => ({
      from,
      to,
      expectedText: PROBE_NAME,
      newText: "ProbeRenamed"
    }))
  );
  expect(rename.plan.edits.every((edit) =>
    source.slice(edit.from, edit.to) === PROBE_NAME &&
    edit.expectedText === PROBE_NAME &&
    edit.newText === "ProbeRenamed"
  )).toBe(true);

  const document = AutomationDocument.fromSource(source, true);
  const before = document.getState().currentCompiled;
  const beforeEvaluation = evaluateCompiled(before);
  expect(beforeEvaluation.errors).toEqual([]);
  document.replaceSource(applyEdits(source, rename.plan.edits));
  const after = document.getState().currentCompiled;
  expect(errorDiagnostics(after)).toEqual([]);
  expect(after.statementMap?.statementIdByStatementIndex).toEqual(before.statementMap?.statementIdByStatementIndex);
  expect(after.statementMap?.elementIdByStatementIndex).toEqual(before.statementMap?.elementIdByStatementIndex);
  const afterEvaluation = evaluateCompiled(after);
  expect(afterEvaluation.errors).toEqual([]);
  expect(new Map([...afterEvaluation.computedGeometry].map(([id, geometry]) => [
    id,
    normalizeRenamedDisplayNames(geometry)
  ]))).toEqual(new Map([...beforeEvaluation.computedGeometry].map(([id, geometry]) => [
    id,
    normalizeRenamedDisplayNames(geometry)
  ])));
  expect(afterEvaluation.computedScalarBindings).toEqual(beforeEvaluation.computedScalarBindings);
};

describe("compiler-resolved geometry builtin semantic occurrences", () => {
  it("projects builtin operands from root geometry construction scalars", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "point ProbePoint = coordinate(x: distance(A, B), y: 0)"
    ].join("\n");
    const document = AutomationDocument.fromSource(source, true);
    const compiled = document.getState().currentCompiled;
    const session = createNuiLanguageSession(source, { stagedRootScalarReferenceRoles: true });
    expect(errorDiagnostics(compiled)).toEqual([]);

    const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
    const probeDeclaration = compiled.sourceLexicalNamespace?.allDeclarations.find((candidate) =>
      candidate.kind === "geometry" && candidate.name === "ProbePoint"
    );
    expect(probeDeclaration).toBeDefined();
    if (!probeDeclaration) return;
    const probeInputExpressions = analysis?.rootElementScalarExpressionsByStatementId.get(probeDeclaration.statementId) ?? [];
    const inputTargetStatementIds = ["A", "B"].map((name) =>
      compiled.sourceLexicalNamespace?.allDeclarations.find((candidate) =>
        candidate.kind === "geometry" && candidate.name === name
      )?.statementId
    );
    expect(probeInputExpressions.flatMap((site) => site.expression.geometryBuiltinArguments
      .map((argument) => targetStatementId(argument.reference.target)))).toEqual(inputTargetStatementIds);

    const index = createDslSemanticOccurrenceIndex(compiled);
    for (const name of ["A", "B"] as const) {
      const declaration = compiled.sourceLexicalNamespace?.allDeclarations.find((candidate) =>
        candidate.kind === "geometry" && candidate.name === name
      );
      expect(declaration).toBeDefined();
      if (!declaration) continue;
      const elementId = compiled.statementMap?.elementIdByStatementIndex.get(declaration.statementIndex);
      expect(elementId).toBeDefined();
      if (!elementId) continue;

      const declarationStart = source.indexOf(`point ${name}`) + "point ".length;
      const declarationRange = { from: declarationStart, to: declarationStart + name.length };
      const operandStart = source.indexOf("distance(A, B)") + "distance(".length + (name === "B" ? 3 : 0);
      const operandRange = { from: operandStart, to: operandStart + name.length };
      const identityKey = dslSemanticIdentityKey({ kind: "element", elementId });
      const expected = [
        { kind: "declaration" as const, ...declarationRange },
        { kind: "reference" as const, ...operandRange }
      ].sort((left, right) => left.from - right.from || left.to - right.to);
      const actual = index.occurrences
        .filter((occurrence) => dslSemanticIdentityKey(occurrence.identity) === identityKey)
        .map(({ kind, from, to }) => ({ kind, from, to }));

      expect(source.slice(operandRange.from, operandRange.to)).toBe(name);
      expect(actual).toEqual(expected);
      expect(index.occurrences.filter((occurrence) =>
        occurrence.kind === "reference" && occurrence.from === operandRange.from && occurrence.to === operandRange.to
      ).map((occurrence) => dslSemanticIdentityKey(occurrence.identity))).toEqual([identityKey]);
      expect(session.definition(operandRange.from + 1)).toEqual({
        referenceRange: operandRange,
        declarationRange
      });
      expect(session.definition(declarationRange.from + 1)).toBeNull();
      expect(session.references(declarationRange.from + 1)).toEqual({ declarationRange, referenceRanges: [operandRange] });
      expect(session.references(operandRange.from + 1)).toEqual({ declarationRange, referenceRanges: [operandRange] });
    }
  });

  it.each(endpointFixtures)("$name indexes each angle endpoint and preserves safe editor queries", ({ source, operands }) => {
    const document = AutomationDocument.fromSource(source, true);
    const compiled = document.getState().currentCompiled;
    const session = createNuiLanguageSession(source, { stagedRootScalarReferenceRoles: true });

    assertResolvedEndpointIndex(source, operands, compiled, session);
  });

  it("indexes distance and lineAngle operands through the same resolved geometry path", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 50, y: 0)",
      "line ProbeLine = segment(start: A, end: B)",
      "line Axis = segment(start: A, end: B)",
      "const measures: number = distance(ProbeLine#end, A) + lineAngle(ProbeLine#start, Axis#start)"
    ].join("\n");
    const document = AutomationDocument.fromSource(source, true);
    const compiled = document.getState().currentCompiled;
    const session = createNuiLanguageSession(source, { stagedRootScalarReferenceRoles: true });

    assertResolvedEndpointIndex(source, ["ProbeLine#end", "ProbeLine#start"], compiled, session);
  });

  it("indexes Module scalar expressions and text-template holes by their parameter identity", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line ProbeLine = segment(start: A, end: B)",
      "line Axis = segment(start: A, end: B)",
      "module Measure(source: line, axis: line) {",
      "  const turn: number = angle(source#end, source#start)",
      "  text Label = label(text: \"turn ${lineAngle(source#start, axis#start)}\", anchor: none, size: 3)",
      "}",
      "instance Use = Measure(source: ProbeLine, axis: Axis)"
    ].join("\n");
    const document = AutomationDocument.fromSource(source, true);
    const compiled = document.getState().currentCompiled;
    const session = createNuiLanguageSession(source, { stagedRootScalarReferenceRoles: true });
    expect(errorDiagnostics(compiled)).toEqual([]);

    const definition = compiled.moduleSemanticAnalysis?.definitions.find((candidate) => candidate.name === "Measure");
    expect(definition).toBeDefined();
    const body = definition?.bodyStatements.find((candidate) => candidate.statementKind === "typedDeclaration");
    const templateBody = definition?.bodyStatements.find((candidate) => candidate.textTemplateHoles.length > 0);
    expect(body?.scalarExpressions.flatMap((site) => site.expression.geometryBuiltinArguments)).toHaveLength(2);
    expect(templateBody?.textTemplateHoles.flatMap((site) => site.expression.geometryBuiltinArguments)).toHaveLength(2);

    const sourceParameterOffset = source.indexOf("source: line");
    const sourceParameterRange = { from: sourceParameterOffset, to: sourceParameterOffset + "source".length };
    const axisParameterOffset = source.indexOf("axis: line");
    const axisParameterRange = { from: axisParameterOffset, to: axisParameterOffset + "axis".length };
    const sourceBindingOffset = source.indexOf("source: ProbeLine", source.indexOf("instance Use"));
    const sourceBindingRange = { from: sourceBindingOffset, to: sourceBindingOffset + "source".length };
    const axisBindingOffset = source.indexOf("axis: Axis", source.indexOf("instance Use"));
    const axisBindingRange = { from: axisBindingOffset, to: axisBindingOffset + "axis".length };
    const sourceOperands = rangesForAuthoredOperands(source, [
      "source#end",
      "source#start",
      "source#start"
    ]).sort((a, b) => a.from - b.from);
    const axisOperands = rangesForAuthoredOperands(source, ["axis#start"]);
    const sourceParameter = definition?.parameters.find((parameter) => parameter.name === "source");
    expect(sourceParameter).toBeDefined();
    if (!definition || !sourceParameter) return;
    const sourceParameterIdentityKey = dslSemanticIdentityKey({
      kind: "module",
      target: {
        kind: "moduleParameter",
        slot: {
          definitionStatementId: sourceParameter.definitionStatementId,
          parameterIndex: sourceParameter.parameterIndex
        }
      }
    });
    const sourceOccurrences = [
      { kind: "declaration" as const, ...sourceParameterRange },
      ...sourceOperands.map((range) => ({ kind: "reference" as const, ...range })),
      { kind: "reference" as const, ...sourceBindingRange }
    ].sort((left, right) => left.from - right.from || left.to - right.to);
    const moduleIndex = createDslSemanticOccurrenceIndex(compiled);
    expect(moduleIndex.occurrences
      .filter((occurrence) => dslSemanticIdentityKey(occurrence.identity) === sourceParameterIdentityKey)
      .map(({ kind, from, to }) => ({ kind, from, to }))).toEqual(sourceOccurrences);
    for (const range of [...sourceOperands, sourceBindingRange]) {
      expect(moduleIndex.occurrences.filter((occurrence) =>
        occurrence.kind === "reference" && occurrence.from === range.from && occurrence.to === range.to
      ).map((occurrence) => dslSemanticIdentityKey(occurrence.identity))).toEqual([sourceParameterIdentityKey]);
    }

    for (const range of sourceOperands) {
      expect(session.definition(range.from + 1)).toEqual({
        referenceRange: range,
        declarationRange: sourceParameterRange
      });
    }
    expect(session.references(sourceOperands[0]!.from + 1)?.referenceRanges).toEqual(
      [...sourceOperands, sourceBindingRange].sort((a, b) => a.from - b.from)
    );
    expect(session.definition(axisOperands[0]!.from + 1)).toEqual({
      referenceRange: axisOperands[0],
      declarationRange: axisParameterRange
    });
    expect(session.references(axisOperands[0]!.from + 1)?.referenceRanges).toEqual([
      ...axisOperands,
      axisBindingRange
    ].sort((a, b) => a.from - b.from));

    expect(session.definition(sourceParameterRange.from + 1)).toBeNull();
    expect(session.references(sourceParameterRange.from + 1)).toEqual({
      declarationRange: sourceParameterRange,
      referenceRanges: [...sourceOperands, sourceBindingRange].sort((a, b) => a.from - b.from)
    });
    const templateSourceRange = sourceOperands.at(-1)!;
    const rename = session.rename(templateSourceRange.from + 1, "measureSource");
    expect(rename.status).toBe("ok");
    if (rename.status !== "ok") return;
    expect(rename.plan.edits.map(({ from, to, expectedText, newText }) => ({ from, to, expectedText, newText }))).toEqual(
      sourceOccurrences.map(({ from, to }) => ({ from, to, expectedText: "source", newText: "measureSource" }))
    );

    const renamedSource = applyEdits(source, rename.plan.edits);
    document.replaceSource(renamedSource);
    const renamedCompiled = document.getState().currentCompiled;
    expect(errorDiagnostics(renamedCompiled)).toEqual([]);
    expect(renamedCompiled.statementMap?.statementIdByStatementIndex).toEqual(compiled.statementMap?.statementIdByStatementIndex);
    const renamedDefinition = renamedCompiled.moduleSemanticAnalysis?.definitions.find((candidate) => candidate.name === "Measure");
    const renamedParameter = renamedDefinition?.parameters.find((parameter) => parameter.name === "measureSource");
    expect(renamedParameter && {
      definitionStatementId: renamedParameter.definitionStatementId,
      parameterIndex: renamedParameter.parameterIndex
    }).toEqual({
      definitionStatementId: sourceParameter.definitionStatementId,
      parameterIndex: sourceParameter.parameterIndex
    });

    const renamedSession = createNuiLanguageSession(renamedSource, { stagedRootScalarReferenceRoles: true });
    const renamedParameterStart = renamedSource.indexOf("measureSource: line");
    const renamedParameterRange = { from: renamedParameterStart, to: renamedParameterStart + "measureSource".length };
    const renamedSourceOperands = rangesForAuthoredOperands(renamedSource, [
      "measureSource#end",
      "measureSource#start",
      "measureSource#start"
    ]).sort((a, b) => a.from - b.from);
    const renamedBindingStart = renamedSource.indexOf("measureSource: ProbeLine", renamedSource.indexOf("instance Use"));
    const renamedBindingRange = { from: renamedBindingStart, to: renamedBindingStart + "measureSource".length };
    const renamedIdentityKey = dslSemanticIdentityKey({
      kind: "module",
      target: {
        kind: "moduleParameter",
        slot: {
          definitionStatementId: sourceParameter.definitionStatementId,
          parameterIndex: sourceParameter.parameterIndex
        }
      }
    });
    const renamedOccurrences = [
      { kind: "declaration" as const, ...renamedParameterRange },
      ...renamedSourceOperands.map((range) => ({ kind: "reference" as const, ...range })),
      { kind: "reference" as const, ...renamedBindingRange }
    ].sort((left, right) => left.from - right.from || left.to - right.to);
    const renamedModuleIndex = createDslSemanticOccurrenceIndex(renamedCompiled);
    expect(renamedModuleIndex.occurrences
      .filter((occurrence) => dslSemanticIdentityKey(occurrence.identity) === renamedIdentityKey)
      .map(({ kind, from, to }) => ({ kind, from, to }))).toEqual(renamedOccurrences);
    for (const range of [...renamedSourceOperands, renamedBindingRange]) {
      expect(renamedModuleIndex.occurrences.filter((occurrence) =>
        occurrence.kind === "reference" && occurrence.from === range.from && occurrence.to === range.to
      ).map((occurrence) => dslSemanticIdentityKey(occurrence.identity))).toEqual([renamedIdentityKey]);
    }
    expect(renamedSession.references(renamedSourceOperands.at(-1)!.from + 1)).toEqual({
      declarationRange: renamedParameterRange,
      referenceRanges: [...renamedSourceOperands, renamedBindingRange].sort((a, b) => a.from - b.from)
    });
    expect(renamedSession.definition(renamedParameterRange.from + 1)).toBeNull();
    expect(renamedSession.references(renamedParameterRange.from + 1)).toEqual({
      declarationRange: renamedParameterRange,
      referenceRanges: [...renamedSourceOperands, renamedBindingRange].sort((a, b) => a.from - b.from)
    });
    for (const range of renamedSourceOperands) {
      expect(renamedSession.definition(range.from + 1)).toEqual({
        referenceRange: range,
        declarationRange: renamedParameterRange
      });
    }
  });

  it("indexes resolved builtin arguments inside record and collection scalar visitors", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line ProbeLine = segment(start: A, end: B)",
      "record Measurement(turn: number)",
      "const measured: Measurement = Measurement(turn: angle(ProbeLine#end, ProbeLine#start))",
      "const values: number[] = if (angle(ProbeLine#start, ProbeLine#end) > 0) { [1] } else { [2] }",
      "module Measure(value: Measurement) {",
      "  const copied: number = value.turn",
      "}",
      "instance Use = Measure(value: Measurement(turn: angle(ProbeLine#end, ProbeLine#start)))"
    ].join("\n");
    const document = AutomationDocument.fromSource(source, true);
    const compiled = document.getState().currentCompiled;
    const session = createNuiLanguageSession(source, { stagedRootScalarReferenceRoles: true });
    expect(errorDiagnostics(compiled)).toEqual([]);

    const operands = [
      "ProbeLine#end",
      "ProbeLine#start",
      "ProbeLine#start",
      "ProbeLine#end",
      "ProbeLine#end",
      "ProbeLine#start"
    ];
    const declaration = probeDeclarationFor(compiled);
    const expectedOperandRanges = rangesForAuthoredOperands(source, operands).sort((a, b) => a.from - b.from);
    const targetKey = dslSemanticIdentityKey(declaration.identity);
    const semanticIndex = createDslSemanticOccurrenceIndex(compiled);
    const indexed = semanticIndex.occurrences
      .filter((occurrence) => dslSemanticIdentityKey(occurrence.identity) === targetKey)
      .map(({ kind, from, to }) => ({ kind, from, to }));
    expect(indexed).toEqual([
      { kind: "declaration", ...declaration.range },
      ...expectedOperandRanges.map((range) => ({ kind: "reference" as const, ...range }))
    ].sort((a, b) => a.from - b.from || a.to - b.to));
    for (const range of expectedOperandRanges) {
      expect(semanticIndex.occurrences.filter((occurrence) =>
        occurrence.kind === "reference" && occurrence.from === range.from && occurrence.to === range.to
      ).map((occurrence) => dslSemanticIdentityKey(occurrence.identity))).toEqual([targetKey]);
    }
    expect(session.definition(declaration.range.from + 1)).toBeNull();
    for (const range of expectedOperandRanges) {
      expect(session.definition(range.from + 1)?.declarationRange).toEqual(declaration.range);
      expect(session.references(range.from + 1)?.referenceRanges).toEqual(expectedOperandRanges);
    }
    expect(session.references(declaration.range.from + 1)).toEqual({
      declarationRange: declaration.range,
      referenceRanges: expectedOperandRanges
    });

    const rename = session.rename(expectedOperandRanges[0]!.from + 1, "MeasureLine");
    expect(rename.status).toBe("ok");
    if (rename.status !== "ok") return;
    expect(rename.plan.edits.map(({ from, to, expectedText, newText }) => ({ from, to, expectedText, newText }))).toEqual(
      [{ from: declaration.range.from, to: declaration.range.to }, ...expectedOperandRanges]
        .sort((left, right) => left.from - right.from || left.to - right.to)
        .map(({ from, to }) => ({ from, to, expectedText: "ProbeLine", newText: "MeasureLine" }))
    );

    const renamedSource = applyEdits(source, rename.plan.edits);
    document.replaceSource(renamedSource);
    const renamedCompiled = document.getState().currentCompiled;
    expect(errorDiagnostics(renamedCompiled)).toEqual([]);
    expect(renamedCompiled.statementMap?.elementIdByStatementIndex).toEqual(compiled.statementMap?.elementIdByStatementIndex);
    const renamedSession = createNuiLanguageSession(renamedSource, { stagedRootScalarReferenceRoles: true });
    const renamedDeclarationStart = renamedSource.indexOf("line MeasureLine") + "line ".length;
    const renamedDeclarationRange = { from: renamedDeclarationStart, to: renamedDeclarationStart + "MeasureLine".length };
    const renamedOperandRanges = rangesForAuthoredOperands(renamedSource, [
      "MeasureLine#end",
      "MeasureLine#start",
      "MeasureLine#start",
      "MeasureLine#end",
      "MeasureLine#end",
      "MeasureLine#start"
    ]).sort((left, right) => left.from - right.from);
    const renamedDeclaration = renamedCompiled.sourceLexicalNamespace?.allDeclarations.find((candidate) =>
      candidate.kind === "geometry" && candidate.name === "MeasureLine"
    );
    expect(renamedDeclaration).toBeDefined();
    const renamedElementId = renamedDeclaration && renamedCompiled.statementMap?.elementIdByStatementIndex.get(renamedDeclaration.statementIndex);
    expect(renamedElementId).toBe(declaration.identity.elementId);
    const renamedIdentityKey = dslSemanticIdentityKey({ kind: "element", elementId: renamedElementId! });
    const renamedIndex = createDslSemanticOccurrenceIndex(renamedCompiled);
    const renamedOccurrences = [
      { kind: "declaration" as const, ...renamedDeclarationRange },
      ...renamedOperandRanges.map((range) => ({ kind: "reference" as const, ...range }))
    ].sort((left, right) => left.from - right.from || left.to - right.to);
    expect(renamedIndex.occurrences
      .filter((occurrence) => dslSemanticIdentityKey(occurrence.identity) === renamedIdentityKey)
      .map(({ kind, from, to }) => ({ kind, from, to }))).toEqual(renamedOccurrences);
    for (const range of renamedOperandRanges) {
      expect(renamedIndex.occurrences.filter((occurrence) =>
        occurrence.kind === "reference" && occurrence.from === range.from && occurrence.to === range.to
      ).map((occurrence) => dslSemanticIdentityKey(occurrence.identity))).toEqual([renamedIdentityKey]);
    }
    expect(renamedSession.definition(renamedDeclarationRange.from + 1)).toBeNull();
    expect(renamedSession.references(renamedDeclarationRange.from + 1)).toEqual({
      declarationRange: renamedDeclarationRange,
      referenceRanges: renamedOperandRanges
    });
    for (const range of renamedOperandRanges) {
      expect(renamedSession.definition(range.from + 1)).toEqual({
        referenceRange: range,
        declarationRange: renamedDeclarationRange
      });
      expect(renamedSession.references(range.from + 1)?.referenceRanges).toEqual(renamedOperandRanges);
    }
  });

  it("indexes sanitized head_dart and cheek_dart geometry operands by resolved identity", () => {
    const names = ["head_dart_lower", "head_dart_upper", "cheek_dart_upper", "cheek_dart_lower"] as const;
    const pointStatements = names.flatMap((_, index) => [
      `point P${index * 2} = coordinate(x: ${index * 20}, y: 0)`,
      `point P${index * 2 + 1} = coordinate(x: ${index * 20 + 10}, y: 0)`
    ]);
    const source = [
      "nui 1",
      ...pointStatements,
      ...names.map((name, index) =>
        `line ${name} = segment(start: P${index * 2}, end: P${index * 2 + 1})`
      ),
      ...names.map((name) =>
        `const ${name}_turn: number = angle(${name}#end, ${name}#start)`
      )
    ].join("\n");
    const document = AutomationDocument.fromSource(source, true);
    const compiled = document.getState().currentCompiled;
    const session = createNuiLanguageSession(source, { stagedRootScalarReferenceRoles: true });
    expect(errorDiagnostics(compiled)).toEqual([]);
    const semanticAnalysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;

    for (const name of names) {
      const declaration = compiled.sourceLexicalNamespace?.allDeclarations.find((candidate) =>
        candidate.kind === "geometry" && candidate.name === name
      );
      expect(declaration).toBeDefined();
      if (!declaration) continue;
      const elementId = compiled.statementMap?.elementIdByStatementIndex.get(declaration.statementIndex);
      expect(elementId).toBeDefined();
      if (!elementId) continue;
      const declarationRange = {
        from: source.indexOf(`line ${name}`) + "line ".length,
        to: source.indexOf(`line ${name}`) + "line ".length + name.length
      };
      const operandRanges = ["end", "start"].map((endpoint) => {
        const from = source.indexOf(`${name}#${endpoint}`);
        return { from, to: from + name.length };
      }).sort((left, right) => left.from - right.from);
      const compilerArguments = [...(semanticAnalysis?.rootScalarExpressionsByStatementId.values() ?? [])]
        .flatMap((site) => site.expression.geometryBuiltinArguments)
        .filter((argument) => targetStatementId(argument.reference.target) === declaration.statementId);
      expect(compilerArguments).toHaveLength(2);

      const identity = { kind: "element" as const, elementId };
      const identityKey = dslSemanticIdentityKey(identity);
      const occurrences = createDslSemanticOccurrenceIndex(compiled).occurrences
        .filter((occurrence) => dslSemanticIdentityKey(occurrence.identity) === identityKey)
        .map(({ kind, from, to }) => ({ kind, from, to }));
      expect(occurrences).toEqual([
        { kind: "declaration" as const, ...declarationRange },
        ...operandRanges.map((range) => ({ kind: "reference" as const, ...range }))
      ].sort((left, right) => left.from - right.from || left.to - right.to));
      expect(session.references(declarationRange.from + 1)).toEqual({
        declarationRange,
        referenceRanges: operandRanges
      });
      for (const range of operandRanges) {
        expect(session.definition(range.from + 1)).toEqual({ referenceRange: range, declarationRange });
        expect(session.references(range.from + 1)).toEqual({ declarationRange, referenceRanges: operandRanges });
      }
      const rename = session.rename(declarationRange.from + 1, `${name}_renamed`);
      expect(rename.status).toBe("ok");
      if (rename.status === "ok") {
        expect(rename.plan.edits.map(({ from, to }) => ({ from, to }))).toEqual(
          [declarationRange, ...operandRanges].sort((left, right) => left.from - right.from || left.to - right.to)
        );
      }
    }
  });

  it("keeps shadowed names separate and leaves comments, strings, and prefixes out of rename edits", () => {
    const source = [
      "nui 1",
      "// ProbeLine comment text",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line ProbeLine = segment(start: A, end: B)",
      "line ProbeLineCopy = segment(start: A, end: B)",
      "const note: string = \"ProbeLine\"",
      "const rootTurn: number = angle(ProbeLine#end, ProbeLine#start)",
      "namespace OtherScope {",
      "  point C = coordinate(x: 20, y: 0)",
      "  point D = coordinate(x: 30, y: 0)",
      "  line ProbeLine = segment(start: C, end: D)",
      "  const localTurn: number = angle(ProbeLine#end, ProbeLine#start)",
      "}"
    ].join("\n");
    const session = createNuiLanguageSession(source, { stagedRootScalarReferenceRoles: true });
    const document = AutomationDocument.fromSource(source, true);
    const compiled = document.getState().currentCompiled;
    expect(errorDiagnostics(compiled)).toEqual([]);

    const rootDeclaration = source.indexOf("line ProbeLine") + "line ".length;
    const localDeclaration = source.indexOf("line ProbeLine =", rootDeclaration + PROBE_NAME.length) + "line ".length;
    const localUses = rangesForAuthoredOperands(source, [
      "ProbeLine#end",
      "ProbeLine#start",
      "ProbeLine#end",
      "ProbeLine#start"
    ]).slice(2);
    const rootRename = session.rename(rootDeclaration + 1, "RenamedLine");
    expect(rootRename.status).toBe("ok");
    if (rootRename.status !== "ok") return;
    expect(rootRename.plan.edits.map((edit) => source.slice(edit.from, edit.to))).toEqual([
      PROBE_NAME,
      PROBE_NAME,
      PROBE_NAME
    ]);
    expect(rootRename.plan.edits.some((edit) => edit.from === localDeclaration)).toBe(false);
    expect(rootRename.plan.edits.some((edit) => localUses.some((range) => edit.from === range.from))).toBe(false);
    const renamed = applyEdits(source, rootRename.plan.edits);
    expect(renamed).toContain("// ProbeLine comment text");
    expect(renamed).toContain("const note: string = \"ProbeLine\"");
    expect(renamed).toContain("line ProbeLineCopy =");
    expect(renamed).toContain("line ProbeLine = segment(start: C, end: D)");
    expect(renamed).toContain("angle(ProbeLine#end, ProbeLine#start)");
    expect(renamed).toContain("angle(RenamedLine#end, RenamedLine#start)");
  });

  it("rejects builtin renames that introduce a same-scope collision", () => {
    const collisionSource = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line ProbeLine = segment(start: A, end: B)",
      "line Taken = segment(start: A, end: B)",
      "const turn: number = angle(ProbeLine#end, ProbeLine#start)"
    ].join("\n");
    const collisionSession = createNuiLanguageSession(collisionSource, { stagedRootScalarReferenceRoles: true });
    expect(collisionSession.rename(collisionSource.indexOf("line ProbeLine") + "line ".length + 1, "Taken")).toEqual({
      status: "rejected",
      rejection: expect.objectContaining({ reason: "same-scope-collision", conflictingName: "Taken" })
    });
  });

  it("fails closed when the current source is invalid", () => {
    const validSource = endpointFixtures[0]!.source;
    const session = createNuiLanguageSession(validSource, { stagedRootScalarReferenceRoles: true });
    const invalidSource = validSource + "\nconst broken: number = angle(Missing#end, ProbeLine#start)";
    session.replaceSource(invalidSource);

    expect(session.rename(invalidSource.indexOf("line ProbeLine") + "line ".length + 1, "ProbeRenamed")).toEqual({
      status: "rejected",
      rejection: { reason: "unavailable" }
    });
  });
});

it("#1658 finds a default's definition-site reference without a synthetic caller occurrence", () => {
  const source = [
    "nui 1",
    "const pad: number = 7",
    "record Seam(width: number = pad)",
    "const first: Seam = Seam()",
    "const second: Seam = Seam(width: 10)",
    "const third: Seam = Seam()"
  ].join("\n");
  const ranges = [...source.matchAll(/\bpad\b/g)].map(match => ({ from: match.index, to: match.index + 3 }));
  const session = createNuiLanguageSession(source);
  expect(session.definition(ranges[1]!.from + 1)).toEqual({
    referenceRange: ranges[1], declarationRange: ranges[0]
  });
  const rename = session.rename(ranges[1]!.from + 1, "allowance");
  expect(rename.status).toBe("ok");
  if (rename.status === "ok") {
    expect(rename.plan.edits.map(({ from, to, expectedText, newText }) => ({ from, to, expectedText, newText })))
      .toEqual(ranges.map(range => ({ ...range, expectedText: "pad", newText: "allowance" })));
  }
});

it.each(["\n","\r\n"])("#2924 exact F12/F2 on both sides of physical interpolation breaks %j",separator=>{
  const lines=["nui 1","const Width:number=7","const Height:number=6","namespace Panel {",
    'text T=label(text:"total ${',"  Width","  + Height",'} again ${Width}\\n",anchor:(0,0),size:3)',"}"];
  const normalized=lines.join("\n"),session=createNuiLanguageSession(lines.join(separator));
  const width=[...normalized.matchAll(/\bWidth\b/g)].map(match=>({from:match.index,to:match.index+5}));
  const height=[...normalized.matchAll(/\bHeight\b/g)].map(match=>({from:match.index,to:match.index+6}));
  for(const occurrences of [width,height]){
    for(const range of occurrences.slice(1)){
      expect(session.definition(range.from+1)).toEqual({referenceRange:range,declarationRange:occurrences[0]});
      expect(session.references(range.from+1)).toEqual({declarationRange:occurrences[0],referenceRanges:occurrences.slice(1)});
      const rename=session.rename(range.from+1,"Changed");
      expect(rename.status).toBe("ok");
      if(rename.status==="ok")expect(rename.plan.edits.map(({from,to})=>({from,to}))).toEqual(occurrences);
    }
  }
});
