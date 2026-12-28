import { buildRecordImport } from "./issue1439Support";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext, emptyDocument, moduleScalarBindingIdFor, planDslRenameEditsResult, queryDslCompletion, queryDslReferencePickTarget, queryDslEvaluationResult, queryDslGraphPublicValueEvaluationResult, readDslEvaluationResult } from "@nuinuicad/nui-language";
import { compileCanonicalText, compileFormalOutputFor, isLastGoodDslDocument, regenerateCanonicalFromModel } from "@nuinuicad/nui-language/document";
import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, buildMultiDocumentSemanticOccurrenceIndex, createMultiDocumentModuleRenameDocumentProof, documentIdFromHost, planMultiDocumentRename,
  projectMultiDocumentModuleSemanticDocumentView, queryMultiDocumentDefinition, queryMultiDocumentReferences,
  moduleDeclarationContributor, savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { canUseRustEvaluationForElements } from "../src/geometry/rustEvaluationEligibility";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import {
  createRustStdioParityClient,
  fixtureFromSource,
  isRustEligibleFixture,
  normalizeParityPayload,
  optionsFor
} from "./evaluationParitySupport";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

it("#2160 scoped TS and real Rust observation joins the selected graph declaration, exact caller and real lowered read", async () => {
  const source = [
    "nui 1", 'import "./provider.nui" as defs',
    "instance Plain = defs::Direct(n: 5)",
    "instance Nested = defs::Wrapper(n: 13)",
    "line Axis = segment(start: (0, 0), end: (9, 12))",
    "instance First = defs::Alias(input: Axis)",
    "instance Second = defs::Alias(input: Axis)",
    "const A: number = Plain.B#length",
    "const B: number = Nested.B#length",
    "const Dist: number = distance(Axis#start, Nested.B#end)",
    "const Hidden: number = First.B#length",
    "const Disabled: number = Second.B#length"
  ].join("\n");
  const provider = [
    "nui 1", "export module Direct(n: number) {",
    "  line B = segment(start: (0, 0), end: (n, 0))", "  export { B: B }", "}",
    "export module Wrapper(n: number) {", "  instance Child = Direct(n: n)",
    "  const Forward: line = Child.B", "  export { B: Forward }", "}",
    "export module Alias(input: line) {", "  const Forward: line = input", "  export { B: Forward }", "}"
  ].join("\n");
  const documentId = documentIdFromHost("file:///graph-2160/main.nui");
  const graph = await buildMultiDocumentImportGraph({
    root: { kind: "root-current", sourceRevision: 1, normalizedSource: source, documentId },
    declarationContributors: [moduleDeclarationContributor],
    loader: { loadSavedDependency: async () => ({ status: "loaded", snapshot: {
      kind: "dependency-saved", documentId: documentIdFromHost("file:///graph-2160/provider.nui"),
      savedSourceFingerprint: savedSourceFingerprintFromHost("graph-2160-provider"), normalizedSource: provider
    } }) }
  });
  const artifact = graph.nodes.get(documentId)!.artifact;
  const compiled = compileDslDocument(source, {
    preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex,
    sourceRevision: 1, stagedRootScalarReferenceRoles: true,
    moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph))
  });
  if (!isLastGoodDslDocument(compiled)) throw new Error("Missing Graph fixture");
  expect(compiled.diagnostics).toEqual([]);
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex });
  const elements = compiled.document.elements;
  const baseline = evaluateElementsReferencePayload(elements, options);
  expect(baseline).not.toHaveProperty("inspectionResult");
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !binary) throw new Error("Missing immutable Rust stdio provision");
  const rust = createRustStdioParityClient(repoRoot, { prebuiltBinaryPath: binary });
  try {
    const ordinaryInput = buildRustEvaluationInput(elements, options);
    const rustBaseline = await rust.evaluateInput(ordinaryInput);
    expect(ordinaryInput.moduleMaterialization).not.toHaveProperty("selectedGraphLineProof");
    expect(rustBaseline).not.toHaveProperty("inspectionResult");
    const select = (line: number, token: string) => {
      const target = queryDslEvaluationResult(compiled, { line, character: source.split("\n")[line]!.indexOf(token) + 1 });
      if (!target?.selector || !target.graphLineRead) throw new Error("Missing canonical Graph proof");
      return { target, selector: target.selector, proof: target.graphLineRead };
    };
    // Forwarded aliases now own distinct public value occurrences rather
    // than borrowing the same backing drawable as the inspection authority.
    // Ordinary native evaluation contains both exact scalar and value rows.
    const publicRead=(line:number)=>{
      const caret={line,character:source.split("\n")[line]!.indexOf("length")+1};
      const value=queryDslGraphPublicValueEvaluationResult(compiled,caret);
      if(value?.kind!=="scalar"||!value.target.graphPublicLengthRead)throw Error("Missing exact public value proof");
      expect(value.target.selector).toBeUndefined();
      return value.target;
    };
    const first=publicRead(10),second=publicRead(11);
    expect(first.graphPublicLengthRead?.occurrence.sourceStatementId).toBe(second.graphPublicLengthRead?.occurrence.sourceStatementId);
    expect(first.graphPublicLengthRead?.callerInstanceId).not.toBe(second.graphPublicLengthRead?.callerInstanceId);
    for(const payload of [baseline,rustBaseline]){
      const evalResult=evaluationPayloadToResult(payload);
      expect(readDslEvaluationResult(first,evalResult)).toEqual({kind:"number",value:15});
      expect(readDslEvaluationResult(second,evalResult)).toEqual({kind:"number",value:15});
      expect(readDslEvaluationResult({...first,graphPublicLengthRead:second.graphPublicLengthRead,
        selectedModuleInstanceIds:second.selectedModuleInstanceIds},evalResult)).toBeNull();
      expect(readDslEvaluationResult({...first,selectedModuleInstanceIds:second.selectedModuleInstanceIds},evalResult)).toBeNull();
    }
    const cutoffPublic=elements.findIndex(element=>element.id===second.graphPublicLengthRead!.callerInstanceId);
    expect(cutoffPublic).toBeGreaterThan(0);
    for(const payload of [evaluateElementsReferencePayload(elements,{...options,evaluationLimitIndex:cutoffPublic}),
      await rust.evaluateInput(buildRustEvaluationInput(elements,{...options,evaluationLimitIndex:cutoffPublic}))])
      expect(readDslEvaluationResult(second,evaluationPayloadToResult(payload))).toBeNull();
    const hidden=select(7,"length"),disabled=select(8,"length");
    expect(hidden.proof.callerInstanceId).not.toBe(disabled.proof.callerInstanceId);
    for (const [selected, expected] of [
      [hidden, 5], [disabled, 13], [select(9, "distance"), 13]
    ] as const) {
      const { inspectionResult, ...normal } = evaluateElementsReferencePayload(elements, {
        ...options, inspectionSelector: selected.selector, graphLineInspection: selected.proof
      });
      expect(normal).toEqual(baseline);
      const input = buildRustEvaluationInput(elements, {
        ...options, inspectionSelector: selected.selector, graphLineInspection: selected.proof
      });
      expect(input.moduleMaterialization?.selectedGraphLineProof).toMatchObject({
        instanceIds: selected.proof.selectedModuleInstanceIds, elementId: selected.proof.elementId
      });
      const { inspectionResult: rustSelected, ...rustNormal } = await rust.evaluateInput(input);
      expect(rustNormal).toEqual(rustBaseline);
      expect(rustSelected).toEqual(inspectionResult);
      expect(readDslEvaluationResult(selected.target, evaluationPayloadToResult(rustBaseline))).toBeNull();
      expect(readDslEvaluationResult(selected.target, evaluationPayloadToResult({
        ...rustNormal, inspectionResult: rustSelected
      }))).toEqual(expected === null ? null : { kind: "number", value: expected });
      if (expected === null) expect(inspectionResult).toMatchObject({ status: "unavailable" });
      else expect(inspectionResult).toMatchObject({
        status: "ok", ownerRoot: { kind: "number", value: expected },
        nodes: [{ path: [], span: selected.selector.targetSpan, value: { kind: "number", value: expected } }]
      });
    }
    const cutoff = elements.findIndex(element=>element.id===disabled.proof.callerInstanceId);
    expect(cutoff).toBeGreaterThan(0);
    const limited = {...options,evaluationLimitIndex:cutoff, inspectionSelector:disabled.selector, graphLineInspection:disabled.proof};
    for (const payload of [evaluateElementsReferencePayload(elements,limited),await rust.evaluateInput(buildRustEvaluationInput(elements,limited))])
      expect(payload.inspectionResult?.status).not.toBe("ok");
    for (const [receipt, address] of [
      [hidden.proof, disabled.selector], [disabled.proof, hidden.selector],
      [hidden.proof, { ...hidden.selector, targetSpan: { ...hidden.selector.targetSpan, end: hidden.selector.targetSpan.end - 1 } }]
    ] as const) {
      const { inspectionResult, ...normal } = evaluateElementsReferencePayload(elements, {
        ...options, inspectionSelector: address, graphLineInspection: receipt
      });
      expect(normal).toEqual(baseline);
      expect(inspectionResult?.status === "ok").toBe(false);
      const input = buildRustEvaluationInput(elements, {
        ...options, inspectionSelector: address, graphLineInspection: receipt
      });
      const { inspectionResult: rustSelected, ...rustNormal } = await rust.evaluateInput(input);
      expect(rustNormal).toEqual(rustBaseline);
      expect(rustSelected?.status === "ok").toBe(false);
    }
    const builtin = select(9, "distance");
    const forged = buildRustEvaluationInput(elements, {
      ...options, inspectionSelector: builtin.selector, graphLineInspection: builtin.proof
    });
    forged.moduleMaterialization!.selectedGraphLineProof!.selection = { kind: "builtinArgument", slot: 0 };
    const result = await rust.evaluateInput(forged);
    expect(result.inspectionResult).toMatchObject({ status: "unavailable" });
    const wrongCaller = buildRustEvaluationInput(elements, {
      ...options, inspectionSelector: disabled.selector, graphLineInspection: disabled.proof
    });
    wrongCaller.moduleMaterialization!.selectedGraphLineProof!.instanceIds = hidden.proof.selectedModuleInstanceIds;
    const rejected = await rust.evaluateInput(wrongCaller);
    expect(rejected.inspectionResult).toMatchObject({ status: "unavailable" });
  } finally {
    await rust.dispose();
  }
});

describe("#2594 root read of an imported Module generated geometry export", () => {
  let rust: ReturnType<typeof createRustStdioParityClient>;
  beforeAll(() => {
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !binary) throw new Error("Missing prebuilt Rust stdio binary");
    rust = createRustStdioParityClient(repoRoot, { prebuiltBinaryPath: binary });
  });
  afterAll(() => rust?.dispose());

  it.each([
    ["minimal", [50], 2], ["unrelated root loop", [50], 3], ["distinct callers", [50, 30], 4],
    // #3261: the independent Module is scheduled and completed before its
    // reader despite the authored declaration order. Absent/failed remain errors.
    ["future", [50], 2], ["absent", [null], 2], ["failed", [null], 2], ["empty iteration", [null], 0],
    ["same file", [50], 2], ["unqualified root", [50], 2]
  ] as const)("checks ordinary TS and Rust values: %s", async (scenario, values, generatedRows) => {
    const header = "nui 1";
    const declaration = [
      `${scenario === "same file" ? "" : "export "}module Pattern(${scenario === "distinct callers" ? "w: number" : ""}) {`,
      ...(scenario === "empty iteration" ? ["  const Lower: number = 1", "  const Upper: number = 0", "  for i in range(min: Lower, max: Upper, step: 1) {"] : ["  for i in range(min: 0, max: 1, step: 1) {"]),
      `    line H = segment(start: (0, i), end: (${
        scenario === "failed" ? "50 / (i - i)" : scenario === "distinct callers" ? "w" : "50"
      }, i))`,
      "  }",
      `  const Chosen: line = H[${scenario === "absent" ? 2 : 0}]`,
      "  export { Out: Chosen }",
      "}"
    ];
    const provider = [header, ...declaration].join("\n");
    const module = scenario === "same file" ? "Pattern" : "defs::Pattern";
    const caller = `instance A = ${module}(${
      scenario === "distinct callers" ? "w: 50" : ""
    })`;
    const read = "const Read: number = A.Out#length";
    const source = (scenario === "unqualified root" ? [
      header, "for i in range(min: 0, max: 1, step: 1) {",
      "  line H = segment(start: (0, i), end: (50, i))", "}",
      "const Read: number = H[0]#length"
    ] : [
      header, ...(scenario === "same file" ? declaration : ['import "./provider.nui" as defs']),
      ...(scenario === "future" ? [read, caller] : [
        caller,
        ...(scenario === "unrelated root loop" ? [
          "for j in range(min: 0, max: 0, step: 1) {",
          "  line Extra = segment(start: (0, j), end: (2, j))", "}"
        ] : []),
        ...(scenario === "distinct callers" ? [`instance B = ${module}(w: 30)`] : []),
        read,
        ...(scenario === "distinct callers" ? ["const Other: number = B.Out#length"] : [])
      ])
    ]).join("\n");
    const root = {
      kind: "root-current" as const, sourceRevision: 1, normalizedSource: source,
      documentId: documentIdFromHost("file:///2594/main.nui")
    };
    const graph = await buildMultiDocumentImportGraph({
      root, declarationContributors: [moduleDeclarationContributor],
      loader: {
        loadSavedDependency: async (_from, request) => request === "./provider.nui" ? {
          status: "loaded", snapshot: {
            kind: "dependency-saved", documentId: documentIdFromHost("file:///2594/provider.nui"),
            savedSourceFingerprint: savedSourceFingerprintFromHost("2594-fixture"), normalizedSource: provider
          }
        } : { status: "failed", reason: "missing" }
      }
    });
    const artifact = graph.nodes.get(root.documentId)?.artifact;
    if (!artifact) throw new Error("Missing actual root artifact");
    const compiled = compileDslDocument(source, {
      preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex,
      sourceRevision: root.sourceRevision, moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph)),
      stagedRootScalarReferenceRoles: true
    });
    expect(compiled.diagnostics).toEqual([]);
    if (!compiled.document) throw new Error("Expected an evaluatable document");
    const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex });
    const wire = buildRustEvaluationInput(compiled.document.elements, options);
    expect(wire.inspectionSelector == null).toBe(true);
    const scalarIds = ["Read", "Other"].slice(0, values.length).map(name => {
      const index = source.split("\n").findIndex(line => line.startsWith(`const ${name}:`));
      const statement = artifact.statementIdByStatementIndex.get(index);
      const binding = statement && compiled.bindingVersions?.versionsById.get(statement);
      if (!binding) throw new Error(`Missing canonical binding for ${name}`);
      return binding.bindingId;
    });
    for (const payload of [evaluateElementsReferencePayload(compiled.document.elements, options), await rust.evaluateInput(wire)]) {
      expect(payload.forGroupGeneratedRows?.length ?? 0).toBe(generatedRows);
      for (const [index, id] of scalarIds.entries()) {
        const evaluation = payload.computedScalarBindings?.find(binding => binding.bindingId === id)?.evaluation;
        const expected = values[index];
        if (expected === null) expect(evaluation).toMatchObject({ status: "error" });
        else expect(evaluation).toMatchObject({ status: "ok", value: { kind: "number", value: expected } });
      }
    }
  }, 30_000);
});

describe("#2601 generated path next in an ordered Module carry", () => {
  it.each([
    ["one iteration", 1, [20], false, false],
    ["two iterations", 2, [20], false, false],
    ["two distinct callers", 2, [20, 50], false, false],
    ["later iteration fails", 2, [20], true, false],
    ["explicit first occurrence", 2, [20], false, true]
  ] as const)("uses only the current frame's path: %s", async (_lane, iterations, widths, lateFailure, explicitFirst) => {
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string") throw new Error("Missing prebuilt Rust stdio binary");
    const rust = createRustStdioParityClient(repoRoot, { prebuiltBinaryPath: binary });
    try {
      const source = [
        "nui 1", 'import "./provider.nui" as defs',
        "curve Seed = bezier(start: (0, 0), end: (20, 5), startAngle: 25, startLength: 12, endAngle: 145, endLength: 8)",
        "module Inner(seed: path, w: number) {",
        `  for i in range(min: 1, max: ${iterations}, step: 1) carry Edge: path = seed {`,
        `    line H = segment(start: (0, 0), end: (${lateFailure ? "w / (2 - i)" : "w * i"}, 5))`,
        explicitFirst ? "    next Edge = H[0]" : "    next Edge = H",
        "  }", "  const Measure: number = Edge#startAngleDeg", "}",
        "module Wrapper(seed: path, w: number) {", "  instance Child = Inner(seed: seed, w: w)", "}",
        ...widths.map((w, index) => `instance Caller${index} = Wrapper(seed: Seed, w: ${w})`)
      ].join("\n");
      const root = { kind: "root-current" as const, sourceRevision: 1, normalizedSource: source,
        documentId: documentIdFromHost("file:///2601/main.nui") };
      const graph = await buildMultiDocumentImportGraph({
        root, declarationContributors: [moduleDeclarationContributor],
        loader: { loadSavedDependency: async (_from, request) => request === "./provider.nui" ? {
          status: "loaded", snapshot: {
            kind: "dependency-saved", documentId: documentIdFromHost("file:///2601/provider.nui"),
            savedSourceFingerprint: savedSourceFingerprintFromHost("2601"),
            normalizedSource: "nui 1\nexport module Spare() {\n point P = coordinate(x: 0, y: 0)\n}"
          }
        } : { status: "failed", reason: "missing" } }
      });
      const artifact = graph.nodes.get(root.documentId)?.artifact;
      if (!artifact) throw new Error("Missing actual root artifact");
      const context = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph));
      expect(context.valid).toBe(true);
      const compiled = compileDslDocument(source, {
        preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex,
        sourceRevision: root.sourceRevision, moduleRuntimeContext: context, stagedRootScalarReferenceRoles: true
      });
      expect(compiled.diagnostics).toEqual([]);
      if (!compiled.document || !compiled.bindingVersions) throw new Error("Missing ordinary compiled runtime");
      const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex });
      const wire = buildRustEvaluationInput(compiled.document.elements, options);
      expect(wire.inspectionSelector == null).toBe(true);
      const plannedNext = [...compiled.bindingVersions.immutableForGroups.values()]
        .flatMap(plan => plan.geometryCarries ?? []).map(carry => carry.nextTarget);
      expect(plannedNext).toHaveLength(widths.length);
      for (const target of plannedNext) expect(target).toMatchObject({
        kind: "forGroupOccurrence", index: explicitFirst ? expect.any(Object) : null, geometryType: "path"
      });
      const materialized = compiled.moduleMaterialization;
      if (!materialized) throw new Error("Missing actual Module execution plan");
      const statements = artifact.parsed.statements;
      const measureSourceIndex = statements.findIndex(statement =>
        "name" in statement && statement.name === "Measure");
      const measureStatement = artifact.statementIdByStatementIndex.get(measureSourceIndex);
      if (!measureStatement) throw new Error("Missing canonical Measure declaration");
      const bindings = compiled.bindingVersions;
      const measureIds = widths.map((_width, index) => {
        const caller = `Caller${index}`;
        const call = materialized.executionStatements.find(({ statement }) =>
          statement.kind === "moduleInstance" && statement.name === caller);
        if (!call) throw new Error(`Missing materialized root caller ${caller}`);
        const children = materialized.executionStatements.filter(({ statement, executionUnitStatementIndex }) =>
          statement.kind === "moduleInstance" && statement.name === "Child" &&
          executionUnitStatementIndex === call.sourceStatementIndex);
        expect(children, `${caller} Child occurrence`).toHaveLength(1);
        const child = children[0]!;
        if (!child.origin) throw new Error(`Missing Module origin for ${caller}`);
        const id = moduleScalarBindingIdFor(child.instancePath, child.origin.moduleDefinitionStatementId, measureStatement);
        const measures = [...bindings.versionsById.values()].filter(version => version.bindingId === id &&
          version.initializer?.kind === "geometryProperty" && version.initializer.geometryCarryBindingId);
        expect(measures, `${caller} carry-backed Measure binding`).toHaveLength(1);
        return id;
      });
      expect(new Set(measureIds).size).toBe(widths.length);
      const expected = widths.map(w => Math.atan2(5, explicitFirst ? w : w * iterations) * 180 / Math.PI);
      const ts = evaluateElementsReferencePayload(compiled.document.elements, options);
      const native = await rust.evaluateInput(wire);
      for (const [engine, payload] of [["TypeScript", ts], ["Rust", native]] as const) {
        expect(payload.forGroupGeneratedRows).toHaveLength(iterations * widths.length);
        for (const [index, id] of measureIds.entries()) {
          const owner = `${engine} Caller${index}`;
          const matches = payload.computedScalarBindings?.filter(row => row.bindingId === id) ?? [];
          expect(matches, owner).toHaveLength(1);
          const evaluation = matches[0]!.evaluation;
          if (lateFailure) {
            expect(evaluation, owner).toMatchObject({ status: "error", issueCode: "evaluation-geometry-property-unavailable" });
          } else {
            expect(evaluation, owner).toMatchObject({ status: "ok", value: { kind: "number" } });
            if (evaluation.status !== "ok" || evaluation.value.kind !== "number") throw new Error(`Missing numeric ${owner}`);
            expect(evaluation.value.value, owner).toBeCloseTo(expected[index]!, 10);
          }
        }
      }
    } finally { await rust.dispose(); }
  });
});

describe("SAY-451 caller-qualified Module geometry properties over Rust stdio", () => {
  let rustStdio: ReturnType<typeof createRustStdioParityClient> | undefined;

  beforeAll(() => {
    const prebuiltBinaryPath = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof prebuiltBinaryPath !== "string" || !prebuiltBinaryPath) {
      throw new Error("Vitest did not provide a prebuilt Rust evaluation binary path");
    }
    rustStdio = createRustStdioParityClient(repoRoot, { prebuiltBinaryPath });
  }, 30000);

  afterAll(() => rustStdio?.dispose());

  it("matches direct and materialized export length fields per Module instance", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "module Direct() {",
      "  line B = segment(start: (0, 0), end: (9, 12))",
      "  export { B: B }",
      "}",
      "instance I = Direct()",
      "point P = coordinate(x: I.B#length, y: 0)",
      "module Materialized(end: point) {",
      "  line A = segment(start: (0, 0), end: end)",
      "  line B = from(source: A)",
      "  export { B: B }",
      "}",
      "instance First = Materialized(end: (3, 4))",
      "instance Second = Materialized(end: (5, 12))",
      "point FirstLength = coordinate(x: First.B#length, y: 0)",
      "point SecondLength = coordinate(x: Second.B#length, y: 0)"
    ].join("\n"), true);
    if (!fixture.compiled) throw new Error("expected compiled SAY-451 fixture");
    expect(fixture.compiled.doc.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    for (const result of [evaluationPayloadToResult(tsPayload), evaluationPayloadToResult(rustPayload)]) {
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors ?? []).toEqual([]);
      const geometry = (name: string) => {
        const element = fixture.elements.find((candidate) => candidate.name === name);
        if (!element) throw new Error(`missing geometry ${name}`);
        return result.computedGeometry.get(element.id);
      };
      expect(geometry("P")).toMatchObject({ kind: "point", x: 15, y: 0 });
      expect(geometry("FirstLength")).toMatchObject({ kind: "point", x: 5, y: 0 });
      expect(geometry("SecondLength")).toMatchObject({ kind: "point", x: 13, y: 0 });
    }
  }, 30000);
});

it.each([false, true])("#1967 preserves explicit geometry, scalar, Record and array exports (saved import=%s)", async imported => {
  const provider = [
    imported ? "export record Box(x: number)" : "record Box(x: number)",
    imported ? "export module Provider(n: number) {" : "module Provider(n: number) {",
    "  namespace result {",
    "    point P = coordinate(x: n, y: 0)",
    "    line L = segment(start: (0, 0), end: (n, 0))",
    "  }",
    "  const G: line = segment(start: (0, 10), end: (n, 10))",
    "  const Amount: number = n + 1",
    "  const Data: Box = Box(x: n)",
    "  const Values: number[] = [n, n + 1, n]",
    "  point Hidden = coordinate(x: 99, y: 99)",
    "  const Points: point[] = [(3, 4), (8, 9)]",
    "  export { tip: result::P, edge: result::L, fixed: G, amount: Amount, data: Data, values: Values, points: Points }",
    "}"
  ];
  const callee = imported ? "defs::Provider" : "Provider";
  const consumer = [
    `instance A = ${callee}(n: 10)`, `instance B = ${callee}(n: 20)`,
    "point AProbe = coordinate(x: A.amount, y: A.data.x)",
    "point BProbe = coordinate(x: B.values[1], y: B.values.length)",
    "point EdgeLengths = coordinate(x: A.edge#length, y: B.edge#length)",
    "line Use = segment(start: A.tip, end: A.fixed#end)",
    "const Alias: point[] = A.points",
    "line FromAlias = segment(start: Alias[0], end: Alias[1])",
    ...(!imported ? [
      "const Selected: point[] = [B.tip, A.edge#end, B.tip]",
      "point FromSelected = coordinate(x: Selected[0]#x, y: Selected[1]#x)",
      "point Repeated = coordinate(x: Selected[2]#x, y: Selected.length)"
    ] : [])
  ];
  const getCompiled = async () => {
    if (!imported) return fixtureFromSource(["nui 1", ...provider, ...consumer].join("\n"), true).compiled!.doc;
    const source = ["nui 1", 'import "./provider.nui" as defs', ...consumer].join("\n");
    const root = { kind: "root-current" as const, sourceRevision: 1, normalizedSource: source,
      documentId: documentIdFromHost("file:///fixture-1967/main.nui") };
    const graph = await buildMultiDocumentImportGraph({
      root, declarationContributors: [moduleDeclarationContributor],
      loader: { loadSavedDependency: async (_importer, request) => request === "./provider.nui"
        ? { status: "loaded", snapshot: { kind: "dependency-saved",
          documentId: documentIdFromHost("file:///fixture-1967/provider.nui"),
          savedSourceFingerprint: savedSourceFingerprintFromHost("fixture-1967-provider"),
          normalizedSource: ["nui 1", ...provider].join("\n") } }
        : { status: "failed", reason: "missing" } }
    });
    const artifact = graph.nodes.get(root.documentId)!.artifact;
    const context = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph));
    expect(context.valid).toBe(true);
    const compiled = compileDslDocument(source, { preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex,
      sourceRevision: root.sourceRevision, moduleRuntimeContext: context, stagedRootScalarReferenceRoles: true });
    expect(compiled.diagnostics.filter(row => row.severity === "error")).toEqual([]);
    if (!isLastGoodDslDocument(compiled)) throw new Error("missing graph compilation");
    return compiled;
  };
  const compiled = await getCompiled();
  expect(compiled.diagnostics.filter(row => row.severity === "error")).toEqual([]);
  const elements = compiled.document.elements;
  const find = (name: string) => {
    const element = elements.find(row => row.name === name);
    if (!element) throw new Error("Missing fixture element " + name);
    return element.id;
  };
  const options = buildEvaluationOptions({ compiledDocument: compiled,
    evaluationLimitIndex: compiled.document.evaluationLimitIndex });
  expect(canUseRustEvaluationForElements(elements, options)).toBe(true);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !binary) throw new Error("Missing immutable Rust stdio provision");
  const rust = createRustStdioParityClient(repoRoot, { prebuiltBinaryPath: binary });
  try {
    const tsPayload = evaluateElementsReferencePayload(elements, options);
    const rustPayload = await rust.evaluate(elements, options);
    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(find("AProbe"))).toMatchObject({ kind: "point", x: 11, y: 10 });
      expect(result.computedGeometry.get(find("BProbe"))).toMatchObject({ kind: "point", x: 21, y: 3 });
      expect(result.computedGeometry.get(find("EdgeLengths"))).toMatchObject({ kind: "point", x: 10, y: 20 });
      expect(result.computedGeometry.get(find("FromAlias"))).toMatchObject({
        kind: "line", start: { x: 3, y: 4 }, end: { x: 8, y: 9 }
      });
      if (!imported) {
        expect(result.computedGeometry.get(find("FromSelected"))).toMatchObject({ kind: "point", x: 20, y: 10 });
        expect(result.computedGeometry.get(find("Repeated"))).toMatchObject({ kind: "point", x: 20, y: 3 });
      }
      expect(result.computedGeometry.get(find("Use"))).toMatchObject({
        kind: "line", start: { x: 10, y: 0 }, end: { x: 10, y: 10 }, length: 10
      });
    }
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
  } finally {
    await rust.dispose();
  }
}, 30000);

describe("#2469 Module transformation geometry-property slots", () => {
  let rust: ReturnType<typeof createRustStdioParityClient>;
  beforeAll(() => {
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !binary) throw new Error("Missing immutable Rust stdio provision");
    rust = createRustStdioParityClient(repoRoot, { prebuiltBinaryPath: binary });
  }, 30000);
  afterAll(() => rust?.dispose());

  const moduleRecipeSource = (expression: string, instances = true) => [
    "nui 1", "module Shape(dx: number) {",
    "  point P = coordinate(x: dx, y: 0)",
    "  line L = segment(start: (0, 0), end: (20, 0))",
    `  move L(from: (0, 0), to: (${expression}, 0))`,
    "  export { L }", "}",
    ...(instances ? ["instance A = Shape(dx: 3)", "instance B = Shape(dx: 7)"] : [])
  ].join("\n");

  it.each([
    { expression: "P#x", starts: [3, 7], geometry: true, scalar: false },
    { expression: "P#x + 0", starts: [3, 7], geometry: true, scalar: false },
    { expression: "dx", starts: [3, 7], geometry: false, scalar: true },
    { expression: "P#x + dx", starts: [6, 14], geometry: true, scalar: true },
    { expression: "9", starts: [9, 9], geometry: false, scalar: false }
  ])("preserves the exact slot, instance and endpoints for $expression", async ({ expression, starts, geometry, scalar }) => {
    const fixture = fixtureFromSource(moduleRecipeSource(expression), true);
    if (!fixture.compiled) throw new Error("expected canonical source compilation");
    const compiled = fixture.compiled.doc;
    expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const materialization = compiled.moduleMaterialization;
    if (!materialization) throw new Error("expected exact Module materialization");

    const runtimePaths = materialization.runtimeIdentityByElementId;
    const instance = (name: string) => {
      const found = fixture.elements.find(element => element.name === name);
      if (!found) throw new Error(`expected Module instance ${name}`);
      const identity = runtimePaths.get(found.id);
      if (!identity || identity.kind !== "moduleInstance") throw new Error(`expected instance identity for ${name}`);
      const prefix = identity.path;
      const inInstance = (path?: readonly string[]) =>
        path?.length === prefix.length + 1 && prefix.every((part, i) => path[i] === part);
      const elementFor = (name: string) => {
        const one = fixture.elements.find(element => element.name === name && inInstance(runtimePaths.get(element.id)?.path));
        if (!one) throw new Error(`expected exact Module member ${name}`);
        return one;
      };
      const recipe = compiled.runtimeTransformationRecipes?.find(candidate => candidate.construction === "move" &&
        candidate.runtimeInstancePath?.length === prefix.length &&
        prefix.every((part, i) => candidate.runtimeInstancePath?.[i] === part));
      if (!recipe) throw new Error("expected this instance's move recipe");
      return { point: elementFor("P"), line: elementFor("L"), recipe };
    };
    const instances = [instance("A"), instance("B")];
    expect(instances[0]!.recipe.id).not.toBe(instances[1]!.recipe.id);
    const options = optionsFor(fixture);
    const input = buildRustEvaluationInput(fixture.elements, options);
    const wire = input.transformationRecipes;
    if (!wire || !("numericBindings" in wire)) throw new Error("expected canonical recipe wire");
    for (const { point, recipe } of instances) {
      const slots = compiled.transformationNumericBindings?.filter(binding => binding.recipeId === recipe.id) ?? [];
      const payloadSlots = wire.numericBindings.filter(binding => binding.recipeId === recipe.id);
      expect(slots.map(slot => slot.parameterPath)).toEqual(geometry || scalar ? ["endPoint.x"] : []);
      expect(payloadSlots.map(slot => slot.parameterPath)).toEqual(geometry || scalar ? ["endPoint.x"] : []);
      if (geometry || scalar) {
        expect(slots[0]?.binding.typedExpression?.type).toEqual({ kind: "number" });
        expect(slots[0]?.binding.references).toHaveLength(scalar ? 1 : 0);
        expect(payloadSlots[0]?.typedExpression).toEqual(slots[0]?.binding.typedExpression);
      }
      const plan = compiled.typedDependencyGraph?.transformationPlans.find(plan => plan.recipeId === recipe.id);
      expect(plan?.argumentDependencies).toEqual(geometry ? [{ ownerId: point.id, stagePath: ["final"] }] : []);
    }
    const payloads = [evaluateElementsReferencePayload(fixture.elements, options), await rust.evaluateInput(input)];
    for (const payload of payloads) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      instances.forEach(({ line }, i) => expect(result.computedGeometry.get(line.id)).toMatchObject({
        kind: "line", start: { x: starts[i], y: 0 }, end: { x: starts[i]! + 20, y: 0 }
      }));
    }
  }, 30000);

  it.each([true, false])("selects the geometry dependency at its Source use, preceding transform=%s", async preceding => {
    const scale = "  move P(from: (0, 0), to: (0, 0), scale: 2)";
    const fixture = fixtureFromSource([
      "nui 1", "module Shape(dx: number) {",
      "  line P = segment(start: (0, 0), end: (dx, 0))",
      "  line L = segment(start: (0, 0), end: (20, 0))",
      ...(preceding ? [scale] : []),
      "  move L(from: (0, 0), to: (P#length, 0))",
      ...(!preceding ? [scale] : []),
      "  export { L }", "}", "instance A = Shape(dx: 3)", "instance B = Shape(dx: 7)"
    ].join("\n"), true);
    const options = optionsFor(fixture);
    const results = [evaluateElementsReferencePayload(fixture.elements, options), await rust.evaluate(fixture.elements, options)];
    for (const payload of results) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      const byName = (name: string) => fixture.elements.filter(element => element.name === name)
        .map(element => result.computedGeometry.get(element.id));
      const starts = preceding ? [6, 14] : [3, 7];
      expect(byName("P")).toMatchObject([
        { kind: "line", start: { x: 0, y: 0 }, end: { x: 6, y: 0 } },
        { kind: "line", start: { x: 0, y: 0 }, end: { x: 14, y: 0 } }
      ]);
      expect(byName("L")).toMatchObject(starts.map(x => ({
        kind: "line", start: { x, y: 0 }, end: { x: x + 20, y: 0 }
      })));
    }
  }, 30000);

  it("schedules a forward eager property without admitting an unschedulable guarded property slot", async () => {
    const source = (input: string) => [
      "nui 1", "module Shape(dx: number) {",
      "  line L = segment(start: (0, 0), end: (20, 0))",
      `  move L(from: (0, 0), to: (${input}, 0))`,
      "  line P = segment(start: (0, 0), end: (dx, 0))",
      "  export { L }", "}", "instance A = Shape(dx: 3)", "instance B = Shape(dx: 7)"
    ].join("\n");
    const eager = fixtureFromSource(source("P#length"), true);
    expect(eager.compiled?.doc.transformationNumericBindings).toHaveLength(2);
    for (const plan of eager.compiled!.doc.typedDependencyGraph!.transformationPlans) {
      expect(plan.argumentDependencies).toHaveLength(1);
    }
    const options = optionsFor(eager);
    for (const payload of [evaluateElementsReferencePayload(eager.elements, options), await rust.evaluate(eager.elements, options)]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expect(eager.elements.filter(element => element.name === "L")
        .map(element => result.computedGeometry.get(element.id))).toMatchObject([
        { kind: "line", start: { x: 3, y: 0 }, end: { x: 23, y: 0 } },
        { kind: "line", start: { x: 7, y: 0 }, end: { x: 27, y: 0 } }
      ]);
    }

    const guarded = fixtureFromSource(source("if (true) { P#length } else { 0 }"), true).compiled!.doc;
    expect(guarded.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const site = guarded.moduleSemanticAnalysis?.definitions.find(definition => definition.name === "Shape")?.bodyStatements
      .find(body => body.statementKind === "transformation")?.scalarExpressions.find(site => site.parameterKey === "endPoint.x");
    expect(site?.expression.references).toEqual([]);
    expect(site?.expression.geometryProperties).toContainEqual(expect.objectContaining({ resolution: "resolved" }));
    expect(guarded.transformationNumericBindings ?? []).toEqual([]);
  }, 30000);

  it("keeps a valid source site in an unused definition without materializing a runtime recipe", () => {
    const { compiled } = fixtureFromSource(moduleRecipeSource("P#x", false), true);
    const doc = compiled!.doc;
    const definition = doc.moduleSemanticAnalysis?.definitions.find(definition => definition.name === "Shape");
    expect(definition?.bodyStatements.find(body => body.statementKind === "transformation")?.scalarExpressions)
      .toContainEqual(expect.objectContaining({ parameterKey: "endPoint.x", expression: expect.objectContaining({
        references: [], geometryProperties: [expect.objectContaining({ resolution: "resolved" })]
      }) }));
    expect(doc.runtimeTransformationRecipes ?? []).toEqual([]);
    expect(doc.transformationNumericBindings ?? []).toEqual([]);
  });

  it("keeps rejecting an unresolved source geometry property", () => {
    expect(() => fixtureFromSource(moduleRecipeSource("Missing#x"), true)).toThrow("module-geometry-property-reference");
  });
});

describe("#2485 evaluates direct Module recipe measurement before the selected operation", () => {
  let rust: ReturnType<typeof createRustStdioParityClient> | undefined;

  beforeAll(() => {
    const prebuilt = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof prebuilt !== "string" || !prebuilt) throw new Error("Missing prebuilt native evaluator");
    rust = createRustStdioParityClient(repoRoot, { prebuiltBinaryPath: prebuilt });
  }, 30000);
  afterAll(() => rust?.dispose());

  const fixtureFor = (localWidth: string, args: readonly [string, string, string], prefix: boolean, instantiate = true, endY = "0") => fixtureFromSource([
    "nui 1",
    "point P = coordinate(x: 88, y: 0)",
    "line Guide = segment(start: (0, 0), end: (99, 0))",
    prefix ? "module Piece(width: number) {" : "module Piece() {",
    "  namespace Band {",
    prefix ? "    point P = coordinate(x: 0, y: 0)" : "    point P = coordinate(x: 2, y: 0)",
    `    point Q = coordinate(x: ${localWidth}, y: 0)`,
    "    line Guide = segment(start: P, end: Q)",
    "    line Edge = segment(start: (0, 0), end: (12, 0))",
    ...(prefix ? ["    move Guide(from: (0, 0), to: (0, 0), scale: 2)"] : []),
    `    move Edge(from: (0, 0), to: (pathDistance(path: ${args[0]}, point1: ${args[1]}, point2: ${args[2]}), ${endY}))`,
    ...(prefix ? ["    move Guide(from: (0, 0), to: (0, 0), scale: 3)"] : []),
    "  }",
    "}",
    ...(instantiate ? (prefix ? ["instance A = Piece(width: 10)", "instance B = Piece(width: 20)"] : ["instance A = Piece()"]) : [])
  ].join("\n"), true);

  const verify = async (
    fixture: ReturnType<typeof fixtureFor>, prefix: boolean, values: Readonly<Record<string, number>>, hasScalarY = false
  ) => {
    expect(fixture.compiled?.diagnostics).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const compiled = fixture.compiled!.doc;
    const options = optionsFor(fixture);
    const input = buildRustEvaluationInput(fixture.elements, options);
    if (!prefix) {
      // This recipe has a binding-free builtin, not a dummy scalar program.
      expect(compiled.scalarProgram).toBeUndefined();
      expect(input.scalarProgram).toBeUndefined();
    }
    const scope = compiled.moduleSemanticAnalysis;
    if (!scope || !compiled.statementMap || !compiled.moduleMaterialization) throw new Error("missing canonical Module");
    const body = scope.definitions[0]!.bodyStatements.find(statement =>
      statement.scalarExpressions.some(slot => slot.expression.geometryBuiltinArguments.length === 3));
    if (!body) throw new Error("missing authored distance recipe");
    const recipes = compiled.runtimeTransformationRecipes?.filter(recipe => recipe.sourceStatementId === body.statementId) ?? [];
    expect(recipes).toHaveLength(Object.keys(values).length);
    const wire = input.transformationRecipes;
    if (!wire || Array.isArray(wire) || !("numericBindings" in wire)) throw new Error("missing recipe wire bundle");
    const results = [
      ["TS", evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options))],
      ["Rust", evaluationPayloadToResult(await rust!.evaluateInput(input))]
    ] as const;
    const seen = new Set<string>();
    for (const recipe of recipes) {
      const path = recipe.runtimeInstancePath;
      expect(path).toHaveLength(1);
      if (!prefix) {
        expect(typeof recipe.runtimeSourceOrder).toBe("number");
        expect(Number.isInteger(recipe.runtimeSourceOrder)).toBe(false);
      }
      const instance = scope.instances.find(row => row.statementId === path?.[0]);
      const name = instance?.name;
      if (!instance || !name || values[name] === undefined || seen.has(name)) throw new Error("unexpected instance owner");
      seen.add(name);
      const expected = values[name]!;
      const ownerFor = (localName: string) => {
        const sourceIndex = compiled.statements.findIndex(statement =>
          statement.kind === "element" && statement.name === localName && !!statement.enclosing);
        const sourceId = compiled.statementMap?.statementIdByStatementIndex?.get(sourceIndex);
        const matching = Array.from(compiled.moduleMaterialization!.originByRuntimeElementId)
          .filter(([, origin]) => origin.sourceStatementId === sourceId &&
            origin.instancePath.length === 1 && origin.instancePath[0] === instance.statementId);
        expect(matching).toHaveLength(1);
        return matching[0]![0];
      };
      const guide = ownerFor("Guide"), edge = ownerFor("Edge");
      const p = prefix ? guide : ownerFor("P");
      const q = prefix ? guide : ownerFor("Q");
      expect(recipe.targets).toMatchObject([{ ownerId: edge }]);
      const stagePath = prefix ? [`$prefix:${body.statementIndex - 1}`] : ["final"];
      const bindings = compiled.transformationNumericBindings?.filter(binding =>
        binding.recipeId === recipe.id && binding.parameterPath === "endPoint.x") ?? [];
      expect(bindings).toHaveLength(1);
      expect(bindings[0]?.binding.references).toEqual([]);
      const expression = bindings[0]?.binding.typedExpression;
      expect(expression).toMatchObject({ kind: "call", target: { kind: "builtin", name: "pathDistance" }, args: [
        { kind: "geometryReference", expectedGeometryType: "path", target: { statementId: guide, stagePath } },
        { kind: "geometryReference", expectedGeometryType: "point",
          target: { statementId: p, stagePath, ...(prefix ? { pointKey: "start" } : {}) } },
        { kind: "geometryReference", expectedGeometryType: "point",
          target: { statementId: q, stagePath, ...(prefix ? { pointKey: "end" } : {}) } }
      ] });
      const dependencies = Array.from(new Set([guide, p, q]), ownerId => ({ ownerId, stagePath }));
      expect(compiled.typedDependencyGraph?.transformationPlans.find(plan => plan.recipeId === recipe.id)?.argumentDependencies)
        .toEqual(dependencies);
      expect(wire.dependencyPlans.find(plan => plan.recipeId === recipe.id)?.argumentDependencies).toEqual(dependencies);
      expect(wire.numericBindings.filter(binding => binding.recipeId === recipe.id && binding.parameterPath === "endPoint.x"))
        .toEqual([expect.objectContaining({ typedExpression: expression, references: [] })]);
      for (const [engine, result] of results) {
        expect(result.errors, engine).toEqual([]);
        expect(result.computedGeometry.get(edge), engine).toMatchObject({
          kind: "line", start: { x: expected, y: hasScalarY ? expected / 2 : 0 },
          end: { x: expected + 12, y: hasScalarY ? expected / 2 : 0 }
        });
      }
    }
    expect(seen).toEqual(new Set(Object.keys(values)));
  };

  it.each([
    ["Guide", "P", "Q"], ["Band::Guide", "P", "Q"], ["Guide", "Band::P", "Q"], ["Guide", "P", "Band::Q"]
  ] as const)("retains all three typed roles and dependency stages: %s, %s, %s", async (guide, point1, point2) => {
    await verify(fixtureFor("12", [guide, point1, point2], false), false, { A: 10 });
  });

  it("uses separate actual instance prefixes, not the later final lengths", async () => {
    await verify(fixtureFor("width", ["Guide", "Guide#start", "Guide#end"], true), true, { A: 20, B: 40 });
  });
  it("keeps the direct operand position with a separate scalar slot on the same recipe", async () => {
    await verify(fixtureFor("width", ["Guide", "Guide#start", "Guide#end"], true, true, "width"), true,
      { A: 20, B: 40 }, true);
  });

  it("retains authored roles without inventing a materialized binding for an unused Module", () => {
    const fixture = fixtureFor("12", ["Guide", "P", "Q"], false, false);
    expect(fixture.compiled?.diagnostics).toEqual([]);
    const compiled = fixture.compiled!.doc;
    const roles = compiled.moduleSemanticAnalysis?.definitions[0]?.bodyStatements
      .flatMap(statement => statement.scalarExpressions.flatMap(slot => slot.expression.geometryBuiltinArguments));
    expect(roles?.map(role => [role.builtinName, role.argumentIndex, role.reference.resolution])).toEqual([
      ["pathDistance", 0, "resolved"], ["pathDistance", 1, "resolved"], ["pathDistance", 2, "resolved"]
    ]);
    expect(compiled.runtimeTransformationRecipes ?? []).toEqual([]);
    expect(compiled.transformationNumericBindings ?? []).toEqual([]);
  });

  it("does not admit an unresolved Module measurement operand", () => {
    expect(() => fixtureFor("12", ["MissingGuide", "P", "Q"], false))
      .toThrow(/module-undefined-geometry-reference/u);
  });
});

describe("#2484 exact saved Module range binder", () => {
  const provider = (initializer: string, imported: boolean) => [
    "const i: number = 99",
    `${imported ? "export " : ""}module Mark() {`,
    "  for i in range(min: 0, max: 1, step: 1) {",
    `    const selected: number = ${initializer}`,
    "    point P = coordinate(x: selected, y: 0)",
    "  }",
    "  const Public: number = 1",
    "  export { Ready: Public }",
    "}"
  ];
  const consumer = (imported: boolean) => [
    `instance One = ${imported ? "lib::" : ""}Mark()`,
    "point PublicProbe = coordinate(x: One.Ready, y: 0)"
  ];
  const readSaved = (initializer: string) => buildRecordImport(
    ["nui 1", 'import "./parts.nui" as lib', ...consumer(true)].join("\n"),
    { "parts.nui": ["nui 1", ...provider(initializer, true)].join("\n") }, undefined, true
  );

  it.each([
    { imported: true, initializer: "i + 12", expected: [12, 13] },
    { imported: false, initializer: "i + 12", expected: [12, 13] },
    { imported: true, initializer: "12", expected: [12, 12] }
  ])("preserves ordered member values (saved=$imported, initializer=$initializer)", async ({ imported, initializer, expected }) => {
    const getCompiled = async () => {
      if (!imported) return fixtureFromSource(["nui 1", ...provider(initializer, false), ...consumer(false)].join("\n"), true).compiled!.doc;
      const saved = await readSaved(initializer);
      expect(saved.analysis.diagnostics).toEqual([]);
      expect(saved.context.valid).toBe(true);
      expect(saved.errors).toEqual([]);
      const dependency = [...saved.graph.nodes.values()].find(node => node.documentId !== saved.graph.rootDocumentId);
      const [slot] = dependency?.artifact.sourceLexicalNamespace.scopeIndex.forGroupIterationSlots.values() ?? [];
      expect(slot).toMatchObject({ name: "i", valueType: { kind: "number" } });
      return saved.compiled;
    };
    const compiled = await getCompiled();
    expect(compiled.diagnostics).toEqual([]);
    if (!isLastGoodDslDocument(compiled)) throw new Error("missing canonical document");
    const elements = compiled.document.elements;
    const probe = elements.find(element => element.name === "PublicProbe");
    const template = elements.find(element => element.name === "P");
    if (!probe || !template) throw new Error("missing materialized One template or export consumer");
    const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex });
    expect(canUseRustEvaluationForElements(elements, options)).toBe(true);
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !binary) throw new Error("missing immutable Rust stdio");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      for (const payload of [evaluateElementsReferencePayload(elements, options), await rust.evaluate(elements, options)]) {
        const result = evaluationPayloadToResult(payload);
        expect(result.errors).toEqual([]);
        expect(result.computedGeometry.get(probe.id)).toMatchObject({ kind: "point", x: 1, y: 0 });
        const rows = result.forGroupGeneratedRows?.filter(row => row.templateElementId === template.id) ?? [];
        expect(rows.map(row => [row.iterationIndex, result.computedGeometry.get(row.generatedElementId)])).toEqual(
          expected.map((x, index) => [index, expect.objectContaining({ kind: "point", x, y: 0 })])
        );
      }
    } finally { await rust.dispose(); }
  });

  it("does not resolve an unrelated identifier in the saved Module", async () => {
    const { analysis, context } = await readSaved("outside + 12");
    expect(context.valid).toBe(false);
    expect(analysis.diagnostics).toContainEqual(expect.objectContaining({
      presentation: expect.objectContaining({ key: "diagnostic.module-undefined-reference" })
    }));
  });
});

describe("#2525 required Record path-alias endpoints in Module scalar builtins", () => {
  let rust: ReturnType<typeof createRustStdioParityClient>;
  beforeAll(() => {
    const prebuilt = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof prebuilt !== "string" || !prebuilt) throw new Error("Missing prebuilt native evaluator");
    rust = createRustStdioParityClient(repoRoot, { prebuiltBinaryPath: prebuilt });
  });
  afterAll(() => rust?.dispose());

  const sourceFor = (
    expression: string,
    { recordType = "R", initializer = "r.rail", argument = ", r: Values" } = {}
  ) => [
    "nui 1", "record R(rail: path)",
    `module Measure(direct: path, pin: point, r: ${recordType}) {`,
    `  const alias: path = ${initializer}`, `  const q: number = ${expression}`,
    "  export { v: q }", "}",
    "line L = segment(start: (0, 0), end: (100, 0))",
    "point Pin = onLine(from: L, distance: 20)",
    "const Values: R = R(rail: L)", `instance I = Measure(direct: L, pin: Pin${argument})`,
    "point Result = coordinate(x: I.v, y: 0)"
  ].join("\n");

  it.each([
    ["pathDistance(path: direct, point1: pin, point2: alias#end)", 80],
    ["pathDistance(path: direct, point1: pin, point2: alias#start)", 20],
    ["pathDistance(path: direct, point1: alias#start, point2: direct#end)", 100],
    ["distance(pin, alias#end)", 80],
    ["angle(pin, alias#end)", 0],
    ["tangentAngle(path: direct, point: alias#start)", 0],
    ["pathDistance(path: direct, point1: pin, point2: direct#end)", 80],
    ["pathDistance(path: alias, point1: pin, point2: direct#end)", 80],
    ["distance(pin, direct#end)", 80],
    ["angle(pin, direct#end)", 0],
    ["tangentAngle(path: direct, point: direct#start)", 0],
    ["lineAngle(alias#start, direct#end)", 0],
    ["alias#length", 100]
  ] as const)("evaluates %s as %s in both runtimes", async (expression, x) => {
    const fixture = fixtureFromSource(sourceFor(expression), true);
    expect(fixture.compiled?.diagnostics).toEqual([]);
    const doc = fixture.compiled!.doc;
    const scalar = doc.moduleSemanticAnalysis?.definitions[0]?.bodyStatements
      .flatMap(statement => statement.scalarExpressions).at(0);
    expect(scalar?.expression.type).toEqual({ kind: "number" });

    const options = optionsFor(fixture);
    const wire = buildRustEvaluationInput(fixture.elements, options);
    const builtin = expression.match(/^(\w+)\(/)?.[1];
    if (builtin) {
      const initializers = (wire.bindingVersions?.versions ?? []).map(version => version.initializer)
        .filter(initializer => initializer.kind === "call" && initializer.name === builtin);
      expect(initializers).toHaveLength(1);
      expect(initializers[0]?.type).toEqual({ kind: "number" });
    }
    const expected = { kind: "point", name: "Result", x, y: 0 };
    expect(evaluateElementsReferencePayload(fixture.elements, options).computedGeometry.find(g => g.name === "Result"))
      .toMatchObject(expected);
    expect((await rust.evaluateInput(wire)).computedGeometry.find(g => g.name === "Result"))
      .toMatchObject(expected);
  });

  it.each([
    ["alias", "module-geometry-type-mismatch"],
    ["alias#missing", "module-unknown-geometry-property"],
    ["missing#end", "module-undefined-geometry-reference"]
  ])("rejects %s as a point operand", (operand, code) => {
    const compiled = compileCanonicalText(
      regenerateCanonicalFromModel(emptyDocument(), 1),
      sourceFor(`distance(pin, ${operand})`),
      { stagedRootScalarReferenceRoles: true }
    );
    expect(compiled.diagnostics).toContainEqual(expect.objectContaining({ code, severity: "error" }));
  });

  it("does not project a scalar path property to a point", () => {
    const fixture = fixtureFromSource(sourceFor("distance(pin, alias#length)"), true);
    const scalar = fixture.compiled?.doc.moduleSemanticAnalysis?.definitions[0]?.bodyStatements
      .flatMap(statement => statement.scalarExpressions).at(0);
    expect(scalar?.expression.type ?? null).toBeNull();
    const result = evaluateElementsReferencePayload(fixture.elements, optionsFor(fixture));
    expect(result.computedGeometry.find(g => g.name === "Result")).toBeUndefined();
  });

  it.each([
    ["supplied optional Record parameter", { recordType: "R?" }],
    ["omitted optional Record parameter", { recordType: "R?", argument: "" }],
    ["from construction used as initializer", { initializer: "from(source: r.rail)" }]
  ] as const)("does not extend scalar typing to a %s", async (_name, shape) => {
    const fixture = fixtureFromSource(sourceFor("distance(pin, alias#end)", shape), true);
    expect(fixture.compiled?.diagnostics).toEqual([]);
    const scalar = fixture.compiled?.doc.moduleSemanticAnalysis?.definitions[0]?.bodyStatements
      .flatMap(statement => statement.scalarExpressions).at(0);
    expect(scalar?.expression.type).toBeNull();
    const options = optionsFor(fixture);
    const wire = buildRustEvaluationInput(fixture.elements, options);
    const call = wire.bindingVersions?.versions.find(version =>
      version.initializer.kind === "call" && version.initializer.name === "distance");
    expect(call?.initializer.type).toBeNull();
    expect(evaluateElementsReferencePayload(fixture.elements, options).computedGeometry.find(g => g.name === "Result"))
      .toBeUndefined();
    await expect(rust.evaluateInput(wire)).rejects.toThrow("scalar-payload-literal-type-mismatch");
  });
});


describe("#2894 safe property reads retain exact optional geometry alias receipts", () => {
  const definition = [
    "module Piece(flag: boolean, n: number) {",
    "  point Always = coordinate(x: n, y: 4)",
    "  line Rail = segment(start: (0, 0), end: (n, 0))",
    "  const Maybe: point? = if (flag) { Always }",
    "  const MaybePath: path? = if (flag) { Rail }",
    "  export { tip: Maybe, edge: MaybePath }", "}"
  ].join("\n");
  const prepare = async (imported: boolean, flags: readonly [boolean, boolean] = [true, true], nested = false) => {
    const source = nested ? [
      "nui 1", imported ? 'import "./provider.nui" as defs' : definition,
      "module Wrapper(n: number) {",
      `  instance Child = ${imported ? "defs::" : ""}Piece(flag: true, n: n)`,
      "  const Picked: point? = Child.tip", "  point Read = coordinate(x: Picked?#x ?? 99, y: n)",
      "  export { result: Read }", "}",
      "instance Left = Wrapper(n: 10)", "instance Right = Wrapper(n: 20)"
    ].join("\n") : [
      "nui 1", imported ? 'import "./provider.nui" as defs' : definition,
      `instance A = ${imported ? "defs::" : ""}Piece(flag: ${flags[0]}, n: 10)`,
      `instance B = ${imported ? "defs::" : ""}Piece(flag: ${flags[1]}, n: 20)`,
      "const AP: point? = A.tip", "const BP: point? = B.tip", "const Again: point? = A.tip", "const AChain: point? = AP",
      "const AR: path? = A.edge", "const BR: path? = B.edge",
      "const Local: point? = coordinate(x: 7, y: 8)",
      "point ReadA = coordinate(x: AP?#x ?? 99, y: 1)",
      "point ReadB = coordinate(x: BP?#x ?? 99, y: 2)",
      "point ReadAAgain = coordinate(x: AP?#x ?? 99, y: 3)",
      "point ReadAgain = coordinate(x: Again?#x ?? 99, y: 4)",
      "point ReadAR = coordinate(x: AR?#length ?? 99, y: 5)",
      "point ReadBR = coordinate(x: BR?#length ?? 99, y: 6)",
      "point ReadLocal = coordinate(x: Local?#x ?? 99, y: 7)",
      "point ReadChain = coordinate(x: AChain?#x ?? 99, y: 8)"
    ].join("\n");
    const documentId = documentIdFromHost("file:///graph-2894/main.nui");
    const providerId = documentIdFromHost("file:///graph-2894/provider.nui");
    const graph = await buildMultiDocumentImportGraph({
      root: { kind: "root-current", sourceRevision: 1, normalizedSource: source, documentId },
      stagedAuthoredEndpoint: true,
      declarationContributors: [moduleDeclarationContributor],
      loader: { loadSavedDependency: async () => ({ status: "loaded", snapshot: {
        kind: "dependency-saved", documentId: providerId,
        savedSourceFingerprint: savedSourceFingerprintFromHost("graph-2894-provider"),
        normalizedSource: ["nui 1", "export " + definition].join("\n")
      } }) }
    });
    expect(graph.valid).toBe(true);
    const artifact = graph.nodes.get(documentId)!.artifact;
    const compiled = compileDslDocument(source, {
      preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex,
      sourceRevision: 1, stagedRootScalarReferenceRoles: true,
      moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }))
    });
    expect(compiled.diagnostics).toEqual([]);
    const formal = compileFormalOutputFor(compiled);
    if (!isLastGoodDslDocument(formal)) throw Error("expected exact formal output");
    const options = buildEvaluationOptions({ compiledDocument: formal, evaluationLimitIndex: formal.document.evaluationLimitIndex });
    const elements = formal.document.elements;
    const wire = buildRustEvaluationInput(elements, options);
    const idFor = (name: string) => {
      const index = artifact.parsed.statements.findIndex(statement => statement.name === name);
      return artifact.statementIdByStatementIndex.get(index);
    };
    const exportOwner = imported ? providerId : documentId;
    const exportArtifact = graph.nodes.get(exportOwner)!.artifact;
    const exportedIdFor = (geometryType: "point" | "path") => exportArtifact.statementIdByStatementIndex.get(
      exportArtifact.parsed.statements.findIndex(statement => statement.name === (geometryType === "point" ? "Maybe" : "MaybePath"))
    );
    return { formal, elements, options, wire, idFor, exportOwner, exportedIdFor, documentId };
  };

  const rows = [
    ["ReadA", "AP", "A", "point", 10, 1], ["ReadB", "BP", "B", "point", 20, 2],
    ["ReadAAgain", "AP", "A", "point", 10, 3], ["ReadAgain", "Again", "A", "point", 10, 4],
    ["ReadAR", "AR", "A", "path", 10, 5], ["ReadBR", "BR", "B", "path", 20, 6],
    ["ReadLocal", "Local", null, "point", 7, 7], ["ReadChain", "AChain", "A", "point", 10, 8]
  ] as const;
  const aliasesFor = (fixture: Awaited<ReturnType<typeof prepare>>) => {
    const { wire, formal, idFor, exportOwner, exportedIdFor, documentId } = fixture;
    return rows.map(([reader, alias, instance, geometryType]) => {
      const aliasId = idFor(alias);
      const declared = formal.statements.findIndex(statement => statement.name === alias);
      const aliasProgram = wire.geometryValueProgram?.find(entry => entry.sourceStatementId === aliasId);
      if (!aliasId || !aliasProgram || declared < 0) throw Error("missing canonical immutable alias producer");
      expect(aliasProgram.occurrence).toEqual({ sourceStatementId: aliasId, instancePath: [] });
      const readerIndex = formal.statements.findIndex(statement => statement.name === reader);
      const readerId = formal.statementMap.elementIdByStatementIndex.get(readerIndex);
      const binding = wire.scalarExpressionPayload?.numericBindings.find(entry => entry.elementId === readerId && entry.parameterKey === "x");
      const expression = binding?.typedExpression;
      if (expression?.kind !== "binary" || expression.left.kind !== "optionalMember" || expression.left.target?.kind !== "geometryProperty") {
        throw Error(`missing optional reader binding for ${reader}`);
      }
      const target = expression.left.target;
      if (!("kind" in target.reference) || target.reference.kind !== "geometryValue" || target.receiver.kind !== "geometryValue" || target.receiver.target.kind !== "geometryValue") throw Error("missing typed immutable receiver");
      expect(target.reference).toMatchObject({ occurrence: aliasProgram.occurrence, targetSourceOrder: aliasProgram.sourceExecutionPosition });
      expect(target.receiver.target).toMatchObject({ occurrence: aliasProgram.occurrence, statementId: aliasId,
        statementIndex: aliasProgram.sourceExecutionPosition, geometryType });
      expect(target.reference.targetSourceOrder).toBeGreaterThanOrEqual(0);
      if (instance) {
        const construction = aliasProgram.construction;
        if (construction.kind !== "reference" || construction.target.kind !== "geometryValue") throw Error("missing export initializer receipt");
        const exportedId = exportedIdFor(geometryType);
        if (!exportedId) throw Error("missing author's canonical export identity");
        expect(construction.target.occurrence).toEqual({ sourceStatementId: exportedId, instancePath: [idFor(instance)] });
        const capture = alias === "AChain" ? wire.geometryValueProgram?.find(entry => entry.sourceStatementId === idFor("AP")) : aliasProgram;
        if (!capture) throw Error("missing previous alias capture");
        expect(construction.target.statementIndex).toBe(capture.sourceExecutionPosition);
        const instanceId = idFor(instance);
        if (!instanceId) throw Error("missing exact caller identity");
        let backing = formal.moduleSemanticAnalysis?.geometryValuesByStatementId.get(aliasId)?.backingTarget;
        if (alias === "AChain") {
          expect(backing).toMatchObject({ kind: "geometryValue", statementId: idFor("AP") });
          if (backing?.kind !== "geometryValue") throw Error("missing exact preceding alias");
          expect(backing.backingTarget).toMatchObject({ kind: "deferredModuleExport", instanceStatementId: instanceId, exportName: "tip" });
          // The preceding declaration owns the document-qualified receipt; a
          // nested copied backing target need not repeat that qualification.
          backing = formal.moduleSemanticAnalysis?.geometryValuesByStatementId.get(idFor("AP")!)?.backingTarget;
        }
        expect(backing).toMatchObject({ kind: "deferredModuleExport", instanceStatementId: instanceId,
          instanceIdentity: { documentId, localIdentity: instanceId } });
        const runtime = formal.moduleRuntimeContext;
        const callee = runtime?.instanceFor({ documentId, localIdentity: instanceId })?.callee?.definitionIdentity;
        expect(callee?.documentId).toBe(exportOwner);
        const published = runtime?.definitionFor(callee)?.exports.find(entry => entry.kind === "geometry" && entry.name === (geometryType === "point" ? "tip" : "edge"));
        expect(published?.exportedStatementId).toBe(exportedId);
        // Foreign references retain document-qualified export identity. The
        // same-file route is proved via its canonical resolved definition.
        if (exportOwner !== documentId) expect(backing).toMatchObject({ exportedIdentity: { documentId: exportOwner, localIdentity: exportedId } });
      }
      return { reader, alias, target, aliasProgram };
    });
  };
  it.each([false, true])("evaluates each present instance, repeated and separate alias, and ordinary optional root read (saved import %s)", async imported => {
    const fixture = await prepare(imported);
    const aliases = aliasesFor(fixture);
    expect(aliases[0]?.target.reference).toEqual(aliases[2]?.target.reference);
    expect(aliases[0]?.aliasProgram.occurrence).not.toEqual(aliases[3]?.aliasProgram.occurrence);
    expect(aliases[0]?.aliasProgram.sourceExecutionPosition).not.toBe(aliases[3]?.aliasProgram.sourceExecutionPosition);
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string") throw Error("missing persistent Rust binary");
    const rust = createRustStdioParityClient(repoRoot, { prebuiltBinaryPath: binary });
    try {
      const expected = rows.map(([name,,,,x,y]) => [name,x,y]);
      for (const payload of [evaluateElementsReferencePayload(fixture.elements, fixture.options), await rust.evaluateInput(fixture.wire)]) {
        expect(payload.errors).toEqual([]);
        expect(payload.geometryValueErrors ?? []).toEqual([]);
        expect(payload.computedGeometry.flatMap(shape => shape.kind === "point" && rows.some(row => row[0] === shape.name) ? [[shape.name,shape.x,shape.y]] : [])).toEqual(expected);
      }
      // A malformed source-position receipt remains a protocol rejection;
      // alias admission must not relax the Rust validator.
      for (const field of ["statementIndex", "sourceStatementId", "instancePath"] as const) {
        const forged = structuredClone(fixture.wire);
        const malformed = forged.scalarExpressionPayload?.numericBindings.find(binding => binding.typedExpression?.kind === "binary" && binding.typedExpression.left.kind === "optionalMember")?.typedExpression;
        if (malformed?.kind !== "binary" || malformed.left.kind !== "optionalMember" || malformed.left.target?.kind !== "geometryProperty" || malformed.left.target.receiver.kind !== "geometryValue" || malformed.left.target.receiver.target.kind !== "geometryValue") throw Error("missing mutation witness");
        const target = malformed.left.target.receiver.target;
        if (field === "statementIndex") target.statementIndex = -1;
        else if (field === "sourceStatementId") target.occurrence = { ...target.occurrence, sourceStatementId: "" };
        else target.occurrence = { ...target.occurrence, instancePath: [""] };
        await expect(rust.evaluateInput(forged)).rejects.toThrow(field);
      }
    } finally { await rust.dispose(); }
  });
  it.each([false,true])("keeps one authored alias distinct in two caller occurrences (saved import %s)", async imported => {
    const fixture = await prepare(imported,[true,true],true);
    const { formal, elements, options, wire, idFor, exportedIdFor } = fixture;
    const alias = idFor("Picked"), child = idFor("Child");
    const callers = [idFor("Left"), idFor("Right")];
    if (!alias || !child || callers.some(id => !id)) throw Error("missing caller or alias source receipt");
    const aliases = wire.geometryValueProgram?.filter(entry => entry.sourceStatementId === alias) ?? [];
    expect(aliases).toHaveLength(2);
    for (const caller of callers) {
      const entry = aliases.find(value => value.occurrence.instancePath.length === 1 && value.occurrence.instancePath[0] === caller);
      if (!entry || entry.construction.kind !== "reference" || entry.construction.target.kind !== "geometryValue") throw Error("missing caller-local alias");
      expect(entry.construction.target.occurrence).toEqual({ sourceStatementId: exportedIdFor("point"), instancePath: [caller, child] });
      const readers = wire.scalarExpressionPayload?.numericBindings.flatMap(binding => {
        const expression = binding.typedExpression;
        if (expression?.kind !== "binary" || expression.left.kind !== "optionalMember" || expression.left.target?.kind !== "geometryProperty") return [];
        const origin = formal.moduleMaterialization?.originByRuntimeElementId.get(binding.elementId);
        return origin?.sourceStatementId === idFor("Read") && origin.instancePath.length === 1 && origin.instancePath[0] === caller ? [expression.left.target] : [];
      }) ?? [];
      expect(readers).toHaveLength(1);
      expect(readers[0]).toMatchObject({
        reference: { occurrence: entry.occurrence, targetSourceOrder: entry.sourceExecutionPosition },
        receiver: { kind: "geometryValue", target: { occurrence: entry.occurrence, statementId: alias, statementIndex: entry.sourceExecutionPosition } }
      });
    }
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string") throw Error("missing persistent Rust binary");
    const rust = createRustStdioParityClient(repoRoot, { prebuiltBinaryPath: binary });
    try {
      for (const payload of [evaluateElementsReferencePayload(elements, options), await rust.evaluateInput(wire)]) {
        expect(payload.errors).toEqual([]);
        expect(payload.geometryValueErrors ?? []).toEqual([]);
        expect(payload.computedGeometry.flatMap(g => g.kind === "point" && g.name === "Read" ? [[g.x,g.y]] : [])).toEqual([[10,10],[20,20]]);
      }
    } finally { await rust.dispose(); }
  });
  it.each([[true,false],[false,true]] as const)("retains exact source receipt and independent absent/present reads when flags are %s/%s", async (a,b) => {
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string") throw Error("missing persistent Rust binary");
    const rust = createRustStdioParityClient(repoRoot, { prebuiltBinaryPath: binary });
    try {
      for (const imported of [false,true]) {
        const fixture = await prepare(imported,[a,b]);
        aliasesFor(fixture);
        const expected = rows.map(([name,,instance,,x,y]) =>
          [name, instance === "A" && !a || instance === "B" && !b ? 99 : x, y]);
        for (const payload of [evaluateElementsReferencePayload(fixture.elements, fixture.options), await rust.evaluateInput(fixture.wire)]) {
          expect(payload.errors).toEqual([]);
          expect(payload.geometryValueErrors ?? []).toEqual([]);
          expect(payload.computedGeometry.flatMap(shape => shape.kind === "point" && rows.some(row => row[0] === shape.name) ? [[shape.name,shape.x,shape.y]] : [])).toEqual(expected);
        }
      }
    } finally { await rust.dispose(); }
  });
});

describe("#2835 conditional point exports", () => {
  const group = [
    "namespace colored {",
    "  point annotation_dark = coordinate(x:n/denom,y:8)",
    "  point annotation_light = coordinate(x:n/denom+1,y:9)",
    "}"
  ].join("\n");
  const normalExports = "export { annotation_dark?: colored::annotation_dark, annotation_light?: colored::annotation_light, regular: Always }";
  type Mode = "normal" | "reverse" | "bad";
  const fixture = async (imported: boolean, mode: Mode, variant = "normal", depth=1) => {
    let body = "if(flag) {\n" + group + "\n}";
    let exports = normalExports;
    if(depth>1){
      const inner=Array.from({length:depth-1},(_,i)=>"Nested"+i);
      body=body.replace("namespace colored {","namespace colored {\n"+inner.map(name=>"namespace "+name+" {").join("\n")).replace(/}\n}$/, "}\n"+"}\n".repeat(inner.length)+"}");
      exports=exports.replaceAll("colored::","colored::"+inner.join("::")+"::");
    }
    if (variant === "typo") exports = exports.replace("colored::annotation_dark", "colored::typo");
    if (variant === "wrong-type") body = body.replace("point annotation_dark = coordinate(x:n/denom,y:8)", "line annotation_dark = segment(start:(0,0),end:(1,2))");
    if (variant === "ambiguous") body += "\n" + body;
    if (variant === "duplicate-key") exports = exports.replace("annotation_light?:", "annotation_dark?:");
    if (variant === "duplicate-target") exports = exports.replace("colored::annotation_light", "colored::annotation_dark");
    if (variant === "else") body = "if(flag) {\npoint Other = coordinate(x:0,y:0)\n} else {\n" + group + "\n}";
    if (variant === "ordinary-conditional") exports = exports.replaceAll("?:", ":");
    if (variant === "outside-branch") body += "\npoint Outside = from(source:colored::annotation_dark)";
    if (variant === "ordinary-unconditional") {
      body = group;
      exports = exports.replaceAll("?:", ":");
    }
    const definition = [
      "module Eye(flag:boolean,n:number,denom:number) {",
      ...(variant === "table-first" ? [exports] : []),
      "point Always = coordinate(x:n,y:4)", body, ...(variant === "table-first" ? [] : [exports]), "}"
    ].join("\n");
    const call = imported ? "lib::" : "";
    const consumer = variant === "ordinary-unconditional" ? [
      "point ReadA = from(source:A.annotation_dark)", "point ReadB = from(source:B.annotation_dark)", "point Regular = from(source:A.regular)"
    ] : variant === "unsafe" ? ["point Unsafe = coordinate(x:A.annotation_dark#x,y:0)"]
      : variant === "required" ? ["const P:point = A.annotation_dark"]
      : variant === "required-drawable" ? ["point P = from(source:A.annotation_dark)"]
      : variant === "wrong-accessor" ? ["point Unsafe = coordinate(x:A.annotation_dark?#length ?? 99,y:0)"] : [
        "const AP:point? = A.annotation_dark", "const BP:point? = B.annotation_dark", "const Chain:point? = AP",
        "point ReadA = coordinate(x: AP?#x ?? 99,y:1)", "point ReadB = coordinate(x: BP?#x ?? 99,y:2)",
        "point ReadDirectA = coordinate(x: A.annotation_dark?#x ?? 99,y:3)",
        "point ReadDirectB = coordinate(x: B.annotation_dark?#x ?? 99,y:4)",
        "point ReadLightA = coordinate(x: A.annotation_light?#x ?? 99,y:5)",
        "point ReadLightB = coordinate(x: B.annotation_light?#x ?? 99,y:6)",
        "point ReadChain = coordinate(x: Chain?#x ?? 99,y:7)", "point Regular = from(source:A.regular)"
      ];
    const [a,b] = variant === "ordinary-unconditional" ? ["flag:true,n:10,denom:1","flag:false,n:20,denom:1"]
      : mode === "reverse" ? ["flag:false,n:10,denom:0","flag:true,n:20,denom:1"]
      : mode === "bad" ? ["flag:true,n:10,denom:0","flag:false,n:20,denom:0"]
      : ["flag:true,n:10,denom:1","flag:false,n:20,denom:0"];
    const source = [
      "nui 1", imported ? 'import "./provider.nui" as lib' : definition,
      `instance A = ${call}Eye(${a})`, `instance B = ${call}Eye(${b})`, ...consumer
    ].join("\n");
    const root = documentIdFromHost("file:///graph-2835/main.nui");
    const provider = documentIdFromHost("file:///graph-2835/provider.nui");
    const graph = await buildMultiDocumentImportGraph({
      root: { kind: "root-current", documentId: root, normalizedSource: source, sourceRevision: 1 },
      stagedAuthoredEndpoint: true, declarationContributors: [moduleDeclarationContributor],
      loader: { async loadSavedDependency() {
        return { status: "loaded", snapshot: { kind: "dependency-saved", documentId: provider,
          normalizedSource: "nui 1\nexport " + definition, savedSourceFingerprint: savedSourceFingerprintFromHost("provider-2835") } };
      } }
    });
    const artifact = graph.nodes.get(root)!.artifact;
    const context = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }));
    const compiled = compileDslDocument(source, {
      preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex, sourceRevision: 1,
      moduleRuntimeContext: context, stagedRootScalarReferenceRoles: true
    });
    const owner = graph.nodes.get(imported ? provider : root)?.artifact;
    const callerId = (name: string) => artifact.statementIdByStatementIndex.get(artifact.parsed.statements.findIndex(statement => statement.name === name))!;
    const def = context.definitionFor(context.instanceFor({ documentId: root, localIdentity: callerId("A") })?.callee?.definitionIdentity);
    return { graph, compiled, owner, def, callerId, source, root, provider };
  };
  const prepare = (compiled: ReturnType<typeof compileDslDocument>) => {
    const formal = compileFormalOutputFor(compiled);
    if (!isLastGoodDslDocument(formal)) throw Error("expected valid formal output");
    const options = buildEvaluationOptions({ compiledDocument: formal, evaluationLimitIndex: formal.document.evaluationLimitIndex });
    return { formal, options, wire: buildRustEvaluationInput(formal.document.elements, options) };
  };
  const matrix = [false, true].flatMap(imported => [
    [imported,"normal","normal",1], [imported,"reverse","normal",1], [imported,"bad","normal",1], [imported,"normal","table-first",1], [imported,"normal","normal",5]
  ] as const);
  it.each(matrix)("actual source optional export with runtime saved=%s mode=%s variant=%s depth=%i", async (imported, mode, variant, depth) => {
    const f = await fixture(imported, mode, variant,depth);
    expect(f.graph.valid).toBe(true);
    if (!f.owner) throw Error("expected source owner");
    expect(f.owner.parsed.diagnostics).toEqual([]);
    expect(f.compiled.diagnostics).toEqual([]);
    const definition = f.def!;
    expect(definition.exports.map(entry => [entry.name, entry.sourceSlot?.entryIndex,
      entry.kind === "geometry" ? entry.category : null,
      entry.kind === "geometry" ? entry.declaredValueType : null
    ])).toEqual([
      ["annotation_dark",0,null,{kind:"optional",valueType:{kind:"point"}}],
      ["annotation_light",1,null,{kind:"optional",valueType:{kind:"point"}}], ["regular",2,"point",undefined]
    ]);
    const { formal, options, wire } = prepare(f.compiled);
    const optional = wire.geometryValueProgram?.filter(entry => entry.sourceStatementId.startsWith("module-export-optional:")) ?? [];
    expect(optional).toHaveLength(4);
    expect(new Set(optional.map(entry => JSON.stringify(entry.occurrence))).size).toBe(4);
    // A marker is independent of both the public key and the backing path.
    // Bind to exact author statement IDs and both caller occurrences.
    for (const entry of definition.exports.slice(0, 2)) {
      const slot = entry.sourceSlot!;
      const marker = slot.optionalMarkerPhysicalSpan?.segments[0];
      const name = slot.namePhysicalSpan?.segments[0];
      expect(marker && f.owner.source.normalizedSource.slice(marker.from, marker.to)).toBe("?");
      expect(name && f.owner.source.normalizedSource.slice(name.from, name.to)).toBe(slot.name);
      expect(marker?.from).toBe(name?.to);
      expect(slot.conditionalPoint?.branch).toBe("then");
      expect(f.owner.statementIdByStatementIndex.get(slot.conditionalPoint!.guardStatementIndex)).toBe(slot.conditionalPoint?.guardStatementId);
      expect(f.owner.statementIdByStatementIndex.get(slot.targetStatementIndex)).toBe(slot.targetStatementId);
      expect(entry.exportedStatementId).not.toBe(slot.targetStatementId);
      expect(entry.exportedIdentity?.documentId).toBe(imported ? f.provider : f.root);
      for (const name of ["A","B"]) {
        const value = optional.find(candidate => candidate.sourceStatementId === entry.exportedStatementId &&
          candidate.occurrence.instancePath[0] === f.callerId(name));
        expect(value?.occurrence.instancePath).toEqual([f.callerId(name)]);
        expect(value?.construction.kind).toBe("if");
        if (value?.construction.kind !== "if" || value.construction.thenBranch?.kind !== "reference")
          throw Error("expected canonical selected point producer");
        const origin = formal.moduleMaterialization?.originByRuntimeElementId.get(value.construction.thenBranch.target.statementId);
        expect(origin).toMatchObject({ sourceStatementId: slot.targetStatementId,
          sourceDocumentId: imported ? f.provider : f.root, instancePath: [f.callerId(name)] });
        const guard = formal.moduleMaterialization?.executionStatements.find(statement =>
          statement.sourceStatementId === slot.conditionalPoint?.guardStatementId &&
          statement.instancePath.join("/") === value.occurrence.instancePath.join("/"));
        expect(guard).toBeDefined();
        expect(value.construction.condition).toEqual(wire.conditionExpressions?.find(item => item.elementId === guard?.runtimeElementId)?.expression);
      }
    }
    for (const [reader, slotIndex, caller] of [
      ["ReadDirectA",0,"A"],["ReadDirectB",0,"B"],["ReadLightA",1,"A"],["ReadLightB",1,"B"]
    ] as const) {
      const readerIndex = formal.statements.findIndex(statement => statement.name === reader);
      const readerId = formal.statementMap.elementIdByStatementIndex.get(readerIndex)!;
      const target = wire.scalarExpressionPayload?.numericBindings.find(binding => binding.elementId === readerId && binding.parameterKey === "x")?.typedExpression;
      if (target?.kind !== "binary" || target.left.kind !== "optionalMember" || target.left.target?.kind !== "geometryProperty")
        throw Error("expected guarded numeric reader");
      const receipt = target.left.target;
      const occurrence = { sourceStatementId: definition.exports[slotIndex]?.exportedStatementId, instancePath: [f.callerId(caller)] };
      const position = formal.scalarExecutionPositionByRuntimeElementId.get(readerId);
      expect(position).toBeGreaterThanOrEqual(0);
      expect(receipt.reference).toMatchObject({ kind: "geometryValue", occurrence, targetSourceOrder: position });
      expect(receipt.receiver).toMatchObject({ kind: "geometryValue", target: { occurrence, statementIndex: position, geometryType: "point" } });
    }
    const rust = createRustStdioParityClient(repoRoot, { prebuiltBinaryPath: inject("rustStdioParityBinaryPath") });
    try {
      for (const result of [evaluateElementsReferencePayload(formal.document.elements, options), await rust.evaluateInput(wire)]) {
        const reads = result.computedGeometry.flatMap(shape => shape.kind === "point" && shape.name.startsWith("Read") ? [[shape.name,shape.x,shape.y]] : []);
        const draw = result.computedGeometry.flatMap(shape => shape.kind === "point" &&
          (shape.name === "annotation_dark" || shape.name === "annotation_light") ? [[shape.name,shape.x,shape.y]] : []);
        if (mode === "bad") {
          expect(result.errors.length).toBeGreaterThan(0);
          expect(result.geometryValueErrors?.length ?? 0).toBeGreaterThan(0);
          expect(reads).toEqual([["ReadB",99,2],["ReadDirectB",99,4],["ReadLightB",99,6]]);
          expect(draw).toEqual([]);
        } else {
          expect(result.errors).toEqual([]);
          expect(result.geometryValueErrors ?? []).toEqual([]);
          const a = mode === "reverse" ? 99 : 10, b = mode === "reverse" ? 20 : 99;
          expect(reads).toEqual([["ReadA",a,1],["ReadB",b,2],["ReadDirectA",a,3],["ReadDirectB",b,4],
            ["ReadLightA",a === 99 ? 99 : 11,5],["ReadLightB",b === 99 ? 99 : 21,6],["ReadChain",a,7]]);
          expect(draw).toEqual([["annotation_dark",mode === "reverse" ? 20 : 10,8],["annotation_light",mode === "reverse" ? 21 : 11,9]]);
          expect(result.computedGeometry.flatMap(shape => shape.kind === "point" && shape.name === "Regular" ? [[shape.x,shape.y]] : [])).toEqual([[10,4]]);
          expect(result.computedGeometry.length).toBe(12);
        }
      }
    } finally { await rust.dispose(); }
  });
  const invalidTable = ["typo","wrong-type","ambiguous","ordinary-conditional","duplicate-key","duplicate-target","else"];
  it.each([false,true].flatMap(imported => [...invalidTable,"outside-branch","unsafe","required","required-drawable","wrong-accessor"]
    .map(variant => [imported,variant] as const)))("strict negative saved=%s variant=%s", async (imported, variant) => {
    const f = await fixture(imported, "normal", variant);
    expect(f.compiled.diagnostics.some(diagnostic => diagnostic.severity === "error")).toBe(true);
    if (invalidTable.includes(variant)) expect(f.def?.exports ?? []).toEqual([]);
  });
  it.each([false,true])("ordinary required Group export real source unaffected (saved=%s)", async imported => {
    const f = await fixture(imported, "normal", "ordinary-unconditional");
    expect(f.compiled.diagnostics).toEqual([]);
    expect(f.def!.exports.map(entry => [entry.name, entry.kind === "geometry" ? entry.category : null,
      entry.kind === "geometry" ? entry.declaredValueType : null])).toEqual([
      ["annotation_dark","point",undefined],["annotation_light","point",undefined],["regular","point",undefined]
    ]);
    const { formal, options, wire } = prepare(f.compiled);
    expect(wire.geometryValueProgram?.filter(entry => entry.sourceStatementId.startsWith("module-export-optional:")) ?? []).toHaveLength(0);
    const rust = createRustStdioParityClient(repoRoot, { prebuiltBinaryPath: inject("rustStdioParityBinaryPath") });
    try {
      for (const result of [evaluateElementsReferencePayload(formal.document.elements, options), await rust.evaluateInput(wire)]) {
        expect(result.errors).toEqual([]);
        expect(result.geometryValueErrors ?? []).toEqual([]);
        expect(result.computedGeometry.flatMap(shape => shape.kind === "point" && ["ReadA","ReadB","Regular"].includes(shape.name)
          ? [[shape.name,shape.x,shape.y]] : [])).toEqual([["ReadA",10,8],["ReadB",20,8],["Regular",10,4]]);
      }
    } finally { await rust.dispose(); }
  });
  it.each([1,5])("proves coordinated saved public Rename without changing the backing point or marker (depth=%i)", async depth => {
    const f = await fixture(true, "normal","normal",depth);
    if (!f.owner) throw Error("expected saved provider");
    const providerGraph = await buildMultiDocumentImportGraph({
      root: { kind: "root-current", documentId: f.provider, normalizedSource: f.owner.source.normalizedSource, sourceRevision: 7 },
      rootStatementIdByStatementIndex: f.owner.statementIdByStatementIndex,
      stagedAuthoredEndpoint: true, declarationContributors: [moduleDeclarationContributor],
      loader: { async loadSavedDependency() { throw Error("unexpected dependency"); } }
    });
    const providerAnalysis = analyzeMultiDocumentModuleSemantics(providerGraph, { stagedRootScalarReferenceRoles: true });
    const artifact = providerGraph.nodes.get(f.provider)!.artifact;
    const providerCompiled = compileDslDocument(artifact.source.normalizedSource, {
      preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex, sourceRevision: 7,
      moduleRuntimeContext: createModuleRuntimeContext(providerGraph, providerAnalysis), stagedRootScalarReferenceRoles: true
    });
    const rootView = projectMultiDocumentModuleSemanticDocumentView({ source: f.graph.rootSource, compiled: f.compiled });
    const providerView = projectMultiDocumentModuleSemanticDocumentView({ source: providerGraph.rootSource, compiled: providerCompiled });
    const index = buildMultiDocumentSemanticOccurrenceIndex({ graph: f.graph, documentViews: [rootView] });
    const providerIndex = buildMultiDocumentSemanticOccurrenceIndex({ graph: providerGraph, documentViews: [providerView] });
    const use = f.source.indexOf("A.annotation_dark?#x") + "A.".length;
    const proveDocument = createMultiDocumentModuleRenameDocumentProof({
      graph: providerGraph, analysis: providerAnalysis, graphs: [f.graph],
      compiledByDocument: new Map([[f.root, f.compiled], [f.provider, providerCompiled]])
    });
    const plan = planMultiDocumentRename({ index, documentId: f.root, position: use + 1, newName: "NewLabel",
      reverseImporters: { status: "complete", indexes: [providerIndex] }, proveDocument });
    expect(plan.status).toBe("ok");
    if (plan.status !== "ok") return;
    expect(plan.plan.documents.find(doc => doc.source.documentId === f.provider)?.edits).toEqual([{
      from: f.owner.source.normalizedSource.indexOf("annotation_dark?:"),
      to: f.owner.source.normalizedSource.indexOf("annotation_dark?:") + "annotation_dark".length,
      expectedText: "annotation_dark", newText: "NewLabel"
    }]);
    expect(plan.plan.documents.find(doc => doc.source.documentId === f.root)?.edits).toHaveLength(4);
  });
  it("does not offer ordinary RHS Pick for a conditional slot", async () => {
    const f = await fixture(false, "normal");
    const query = (position: number) => queryDslReferencePickTarget({
      source: { normalizedSource: f.source, sourceRevision: 1 }, position,
      semantic: { sourceRevision: 1, compiled: f.compiled }
    });
    expect(query(f.source.indexOf("colored::annotation_dark") + 2)).toBeNull();
    expect(query(f.source.indexOf("regular: Always") + "regular: ".length + 1)).not.toBeNull();
    const normal = await fixture(false, "normal", "ordinary-unconditional");
    expect(queryDslReferencePickTarget({
      source: { normalizedSource: normal.source, sourceRevision: 1 },
      position: normal.source.indexOf("colored::annotation_dark") + 2,
      semantic: { sourceRevision: 1, compiled: normal.compiled }
    })).not.toBeNull();
  });
  it.each([false,true].flatMap(imported=>[1,5].map(depth=>({imported,depth}))))("F12 and references target the public key, not backing point or marker (saved=$imported, depth=$depth)", async ({imported,depth}) => {
    const f = await fixture(imported, "normal","normal",depth);
    const view = projectMultiDocumentModuleSemanticDocumentView({ source: f.graph.rootSource, compiled: f.compiled });
    const index = buildMultiDocumentSemanticOccurrenceIndex({ graph: f.graph, documentViews: [view] });
    const slot = f.def?.sourceExportEntries?.[0];
    const key = slot?.namePhysicalSpan?.segments[0];
    if (!key) throw Error("expected public key");
    const use = f.source.indexOf("A.annotation_dark?#x") + "A.".length;
    const request = { index, documentId: f.root, position: use + 1 };
    expect(queryMultiDocumentDefinition(request)?.target).toMatchObject({
      source: { documentId: imported ? f.provider : f.root }, range: key
    });
    const references = queryMultiDocumentReferences({ ...request, reverseImporters: { status: "complete", indexes: [] } });
    expect(references?.references.map(ref => ref.range.from)).toEqual([
      f.source.indexOf("A.annotation_dark") + 2, f.source.indexOf("B.annotation_dark") + 2,
      use, f.source.indexOf("B.annotation_dark?#x") + 2
    ]);
    const completion = queryDslCompletion({ source: { normalizedSource: f.source, sourceRevision: 1 },
      semantic: { sourceRevision: 1, compiled: f.compiled }, position: use + "annotation_dark?#".length });
    expect(completion?.candidates.map(candidate => candidate.label)).toEqual(expect.arrayContaining(["x","y"]));
    if (!imported) {
      const result = planDslRenameEditsResult({ source: { normalizedSource: f.source, sourceRevision: 1 },
        semantic: { sourceRevision: 1, compiled: f.compiled } }, use + 1, "NewLabel");
      expect(result.status).toBe("ok");
      if (result.status !== "ok") return;
      expect(result.plan.edits.map(edit => edit.from).sort((a,b) => a-b)).toEqual([key.from, ...references!.references.map(ref => ref.range.from)].sort((a,b) => a-b));
      expect(result.plan.edits.every(edit => edit.expectedText === "annotation_dark")).toBe(true);
      const pointName = f.source.indexOf("point annotation_dark") + "point ".length;
      const backing = planDslRenameEditsResult({ source: { normalizedSource: f.source, sourceRevision: 1 },
        semantic: { sourceRevision: 1, compiled: f.compiled } }, pointName + 1, "InnerLabel");
      expect(backing.status).toBe("ok");
      if (backing.status !== "ok") return;
      expect(backing.plan.edits.map(edit => edit.from).sort((a,b) => a-b)).toEqual([
        pointName, f.source.indexOf("colored::"+Array.from({length:depth-1},(_,i)=>"Nested"+i+"::").join("")+"annotation_dark") + "colored::".length + Array.from({length:depth-1},(_,i)=>"Nested"+i+"::").join("").length
      ]);
    }
  });
});

describe("#3255 public generated geometry property preserves definition-owned index",()=>{
  let rust:ReturnType<typeof createRustStdioParityClient>;
  beforeAll(()=>{
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string"||!binary)throw Error("Missing native evaluator");
    rust=createRustStdioParityClient(repoRoot,{prebuiltBinaryPath:binary});
  });
  afterAll(()=>rust?.dispose());
  it.each(["local","saved"].flatMap(origin=>["root","nested"].flatMap(scope=>
    ["parameter","computed","literal","out-of-range"].map(index=>({origin,scope,index})))))(
    "exact occurrence $origin/$scope/$index",async({origin,scope,index})=>{
      const provider=[
        "export module Pattern(I:number){",
        "for i in range(min:0,max:2,step:1){",
        "line L=segment(start:(i*10,0),end:(i*10,10+i*5))","}",
        ...(index==="computed"?["const J:number=I+1"]:[]),
        `export { Out:L[${index==="computed"?"J-1":index==="literal"?"1":index==="out-of-range"?"I+3":"I"}] }`,"}"
      ];
      const name=origin==="saved"?"defs::Pattern":"Pattern";
      const callers=[
        `instance A=${name}(I:0)`,`instance B=${name}(I:2)`,
        "const Len:number=B.Out#length",
        "point Use=coordinate(x:Len,y:A.Out#length)"
      ];
      const source=["nui 1",...(origin==="saved"?['import "./provider.nui" as defs']:provider),
        "const I:number=1",...(scope==="nested"?["module Wrapper(I:number){",...callers,"export { Result:Use }","}","instance W=Wrapper(I:1)","point Final=from(source:W.Result)"]:callers)].join("\n");
      const root={kind:"root-current" as const,sourceRevision:1,normalizedSource:source,documentId:documentIdFromHost("file:///3255/main.nui")};
      const graph=await buildMultiDocumentImportGraph({root,declarationContributors:[moduleDeclarationContributor],
        loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",
          documentId:documentIdFromHost("file:///3255/provider.nui"),savedSourceFingerprint:savedSourceFingerprintFromHost("3255-provider"),
          normalizedSource:["nui 1",...provider].join("\n")}})}});
      const artifact=graph.nodes.get(root.documentId)!.artifact;
      const compiled=compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,
        sourceRevision:1,stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph))});
      expect(compiled.diagnostics).toEqual([]);
      if(!compiled.document)throw Error("Missing compiled source");
      const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}),elements=compiled.document.elements;
      const wire=buildRustEvaluationInput(elements,options);
      for(const payload of [evaluateElementsReferencePayload(elements,options),await rust.evaluateInput(wire)]){
        const name=scope==="nested"?"Final":"Use";
        const result=payload.computedGeometry.find(row=>row.name===name);
        if(index==="out-of-range"){
          expect(payload.errors.length).toBeGreaterThan(0);
          expect(result).toBeUndefined();
        }else{
          expect(payload.errors).toEqual([]);
          expect(result).toMatchObject({kind:"point",x:index==="literal"?15:20,y:index==="literal"?15:10});
        }
      }
    });
});

describe("#3275 early generated export binding uses declared immutable geometry", () => {
  let rust: ReturnType<typeof createRustStdioParityClient>;
  beforeAll(() => {
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !binary) throw Error("Missing native evaluator");
    rust = createRustStdioParityClient(repoRoot, { prebuiltBinaryPath: binary });
  });
  afterAll(() => rust?.dispose());

  const scenarios = ["local", "saved"].flatMap(origin => [
    ...["const", "drawing", "alias"].flatMap(guide =>
      ["unused", "property", "direct", "measurement"].map(consumer => ({ origin, guide, consumer }))),
    ...["forward", "input", "stage", "qualified"].map(guide => ({ origin, guide, consumer: "property" })),
    {origin,guide:"poison",consumer:"unused"}, {origin,guide:"poison",consumer:"property"},
    {origin,guide:"outOfRange",consumer:"property"}, {origin,guide:"fractional",consumer:"property"}
  ]);
  it.each(scenarios)("$origin / $guide / $consumer", async ({ origin, guide, consumer }) => {
      const declaration = guide === "alias"
        ? ["point Original=coordinate(x:I,y:0)", "const Guide:point=Original"]
        : guide === "forward" ? ["const Guide:point=Later"]
        : guide === "stage" ? ["line Original=segment(start:(I,0),end:(I,1))",
          "const Guide:line=Original", "move Original(from:(0,0),to:(1,0),angleDeg:0)"]
        : guide === "qualified" ? ["const instance Src=Other(I:I)", "const Guide:point=Src.P"]
        : [guide === "drawing" ? "point Guide=coordinate(x:I,y:0)"
          : guide === "poison" ? "const Guide:point=coordinate(x:I/0,y:0)"
          : guide === "outOfRange" ? "const Guide:point=coordinate(x:I+3,y:0)"
          : guide === "fractional" ? "const Guide:point=coordinate(x:I+0.5,y:0)"
          : "const Guide:point=coordinate(x:I,y:0)"];
      const index = guide === "input" ? "Guide#input#x" : guide === "stage" ? "Guide#start#x" : "Guide#x";
      const provider = [
        ...(guide === "qualified" ? ["module Other(I:number){", "point P=coordinate(x:I,y:0)", "export { P }", "}"] : []),
        "export module Pattern(I:number){", ...declaration,
        "for n in range(min:0,max:2,step:1){",
        "line L=segment(start:(n*10,0),end:(n*10,10+n))", "}",
        `export { Dynamic:L[${index}] }`,
        ...(guide === "forward" ? ["const Later:point=coordinate(x:I,y:0)"] : []), "}"
      ];
      const source = [
        "nui 1", ...(origin === "saved" ? ['import "./provider.nui" as defs'] : provider),
        "const Guide:point=coordinate(x:1,y:0)",
        ...[["A", 0], ["B", 2]].map(([name, i]) => `instance ${name}=${origin === "saved" ? "defs::" : ""}Pattern(I:${i})`),
        ...(consumer === "unused" ? [] : consumer === "direct"
          ? ["line First=from(source:A.Dynamic)", "line Second=from(source:B.Dynamic)"]
          : consumer === "measurement"
            ? ["point Use=coordinate(x:distance(A.Dynamic#start,A.Dynamic#end),y:distance(B.Dynamic#start,B.Dynamic#end))"]
            : ["point Use=coordinate(x:A.Dynamic#length,y:B.Dynamic#length)"])
      ].join("\n");
      const root = { kind: "root-current" as const, sourceRevision: 1, normalizedSource: source,
        documentId: documentIdFromHost("file:///3275/main.nui") };
      const graph = await buildMultiDocumentImportGraph({ root, stagedAuthoredEndpoint:true, declarationContributors: [moduleDeclarationContributor],
        loader: { loadSavedDependency: async () => ({ status: "loaded", snapshot: { kind: "dependency-saved",
          documentId: documentIdFromHost("file:///3275/provider.nui"),
          savedSourceFingerprint: savedSourceFingerprintFromHost("3275-provider"),
          normalizedSource: ["nui 1", ...provider].join("\n") } }) } });
      const artifact = graph.nodes.get(root.documentId)!.artifact;
      const compiled = compileDslDocument(source, { preparsed: artifact.parsed,
        assignedStatementIds: artifact.statementIdByStatementIndex, sourceRevision: 1,
        stagedRootScalarReferenceRoles: true,
        moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true})) });
      expect(compiled.diagnostics).toEqual([]);
      if (!compiled.document) throw Error("Missing compiled source");
      const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
      const elements = compiled.document.elements;
      expect(canUseRustEvaluationForElements(elements, options)).toBe(true);
      const wire = buildRustEvaluationInput(elements, options);
      for (const payload of [evaluateElementsReferencePayload(elements, options), await rust.evaluateInput(wire)]) {
        if(consumer!=="unused"&&["poison","outOfRange","fractional"].includes(guide)){
          expect(payload.errors.length).toBeGreaterThan(0);
          expect(payload.computedGeometry.some(row=>row.name==="Use")).toBe(false);
          continue;
        }
        expect(payload.errors).toEqual([]);
        if(consumer==="unused"){
          expect(payload.geometryValueErrors??[]).toEqual([]);
          const values=(payload.computedGeometryValues??[]).filter(row=>row.occurrence.instancePath.length>0);
          // Preserve the actual protected ordinary publication: healthy
          // immutable Guide is already materialized, but unused poison is
          // not demanded and the export creates no drawable/copy.
          const sourceArtifact=(origin==="saved"?graph.nodes.get(documentIdFromHost("file:///3275/provider.nui")):graph.nodes.get(root.documentId))!.artifact;
          const guideIndex=sourceArtifact.parsed.statements.findIndex(statement=>statement.kind==="typedDeclaration"&&statement.name==="Guide");
          const guideId=sourceArtifact.statementIdByStatementIndex.get(guideIndex);
          const instanceIds=artifact.parsed.statements.flatMap((statement,index)=>statement.kind==="moduleInstance"&&["A","B"].includes(statement.name)?[artifact.statementIdByStatementIndex.get(index)]:[]);
          const expectedValues=guide==="const"||guide==="alias"?[0,2].map((x,index)=>({occurrence:{sourceStatementId:guideId,instancePath:[instanceIds[index]]},value:{kind:"point",x,y:0}})):[];
          expect(values).toEqual(expectedValues);
          const ordinary=Array.from({length:2},()=>[...(guide==="drawing"?["Guide"]:guide==="alias"?["Original"]:[]),"[n=0] L","[n=1] L","[n=2] L"]).flat();
          expect(payload.computedGeometry.map(row=>row.name)).toEqual(ordinary);
          expect(payload.forGroupGeneratedRows).toHaveLength(6);
        }
        if (consumer === "direct") {
          expect(payload.computedGeometry.find(row => row.name === "First")).toMatchObject(
            { kind: "line", start: { x: 0, y: 0 }, end: { x: 0, y: 10 } });
          expect(payload.computedGeometry.find(row => row.name === "Second")).toMatchObject(
            { kind: "line", start: { x: 20, y: 0 }, end: { x: 20, y: 12 } });
        } else if (consumer !== "unused") {
          expect(payload.computedGeometry.find(row => row.name === "Use")).toMatchObject({ kind: "point", x: 10, y: 12 });
        }
      }
    });

  it.each(["local","saved"])("multiple definition-owned export tables preserve same local name %s",async origin=>{
    const definitions=["module First(I:number){","const Guide:point=coordinate(x:I,y:0)","for n in range(min:0,max:2,step:1){","line L=segment(start:(0,0),end:(0,10+n))","}","export { Dynamic:L[Guide#x] }","}",
      "module Second(I:number){","const Guide:point=coordinate(x:I+1,y:0)","for n in range(min:0,max:2,step:1){","line L=segment(start:(0,0),end:(0,20+n))","}","export { Dynamic:L[Guide#x] }","}"];
    const source=["nui 1",...(origin==="saved"?['import "./provider.nui" as defs']:definitions),
      `instance A=${origin==="saved"?"defs::":""}First(I:0)`,`instance B=${origin==="saved"?"defs::":""}Second(I:1)`,
      "point Use=coordinate(x:A.Dynamic#length,y:B.Dynamic#length)"].join("\n");
    const provider=["nui 1",...definitions.map(line=>line.startsWith("module ")?"export "+line:line)].join("\n");
    const compiled=origin==="saved"?(await buildRecordImport(source,{"provider.nui":provider},undefined,true)).compiled:
      compileDslDocument(source,{stagedRootScalarReferenceRoles:true});
    expect(compiled.diagnostics).toEqual([]);
    if(!isLastGoodDslDocument(compiled))throw Error("Missing compiled source");
    const elements=compiled.document.elements,opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined});
    for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
      expect(payload.errors).toEqual([]);
      expect(payload.computedGeometry.find(row=>row.name==="Use")).toMatchObject({kind:"point",x:10,y:22});
    }
  });

  it.each([
    { declaration: "const Guide:number=1", index: "Guide#x" },
    { declaration: "const Guide:point=coordinate(x:1,y:0)", index: "Missing#x" },
    { declaration: "const Guide:point=coordinate(x:1,y:0)", index: "Guide#length" },
    { declaration: "const Guide:point?=none", index: "Guide#x" },
    { declaration: "", index: "Outer#x" }
  ])("rejects invalid early export index $index / $declaration", ({ declaration, index }) => {
    const source = [
      "nui 1", "const Outer:point=coordinate(x:1,y:0)", "module Pattern(){",
      declaration, "for n in range(min:0,max:2,step:1){",
      "line L=segment(start:(n*10,0),end:(n*10,10+n))", "}",
      `export { Dynamic:L[${index}] }`, "}", "instance A=Pattern()",
      "line Use=from(source:A.Dynamic)"
    ].join("\n");
    const compiled = compileDslDocument(source, { stagedRootScalarReferenceRoles: true });
    expect(compiled.diagnostics.some(diagnostic => diagnostic.severity === "error")).toBe(true);
  });

});
