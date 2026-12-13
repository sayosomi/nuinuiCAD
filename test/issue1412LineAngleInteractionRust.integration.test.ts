import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createHash } from "node:crypto";
import { accessSync, constants, mkdirSync, readFileSync, statSync, writeFileSync, appendFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { afterAll, beforeAll, describe, expect, inject, it, vi } from "vitest";
import { emptyDocument } from "@nuinuicad/nui-language";
import { compileCanonicalText, regenerateCanonicalFromModel } from "@nuinuicad/nui-language/document";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult, type EvaluationPayload } from "../src/geometry/evaluationPayload";
import type { EvaluateDocumentInput } from "../src/geometry/rustEvaluationInput";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { RustEvaluationProcess } from "../src/node/rustEvaluationProcess";
import { optionsFor } from "./evaluationParitySupport";
import { RustStdioTestLifecycle } from "./rustStdioTestLifecycle";
import adjacent from "./fixtures/issue1412/adjacent.json";
import { cells, type Cell } from "./fixtures/issue1412/cases";
import { projectDedicatedModuleExportSource } from "./canonicalRegressionSource";

const evidence = process.env.ISSUE1412_EVIDENCE;
const requireRustStdioSnapshotPath = (): string => {
  let value: unknown;
  try {
    value = inject("rustStdioParityBinaryPath" as never) as unknown;
  } catch (error) {
    throw new Error("rustStdioParityBinaryPath injection is missing", { cause: error });
  }
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error("rustStdioParityBinaryPath must be a non-empty executable file path");
  }
  if (!isAbsolute(value)) {
    throw new Error("rustStdioParityBinaryPath must be an absolute executable file path");
  }
  let stats: ReturnType<typeof statSync>;
  try {
    stats = statSync(value);
  } catch (error) {
    throw new Error("rustStdioParityBinaryPath does not point to an executable file", { cause: error });
  }
  if (!stats.isFile() || (stats.mode & 0o111) === 0) {
    throw new Error("rustStdioParityBinaryPath must point to an executable file");
  }
  try {
    accessSync(value, constants.X_OK);
  } catch (error) {
    throw new Error("rustStdioParityBinaryPath must be executable", { cause: error });
  }
  return value;
};
const recordsIn = (v: unknown): Record<string, unknown>[] => !v || typeof v !== "object" ? [] :
  Array.isArray(v) ? v.flatMap(recordsIn) : [v as Record<string, unknown>, ...Object.values(v).flatMap(recordsIn)];
// Follow compiler products only. Both selected operands must reach the intended
// owner/stage, even where directionless angles could hide a wrong parallel path.
const reachableTargets = (value: unknown, input: EvaluateDocumentInput, seen = new Set<string>()): Record<string, unknown>[] => {
  if (Array.isArray(value)) return value.flatMap(v => reachableTargets(v, input, seen));
  if (!value || typeof value !== "object") return [];
  const target = value as Record<string, unknown>;
  let dependency: unknown;
  let key: string | undefined;
  if (target.kind === "geometryCarry") {
    key = `carry:${target.bindingId}`;
    dependency = input.bindingVersions?.immutableForGroups?.flatMap(g => g.geometryCarries ?? []).find(c => c.bindingId === target.bindingId);
  } else if (target.kind === "geometryValue") {
    key = `value:${JSON.stringify(target.occurrence)}`;
    dependency = input.geometryValueProgram?.find(entry => JSON.stringify(entry.occurrence) === JSON.stringify(target.occurrence));
  } else if (target.kind === "geometryCollectionIndex") {
    key = `collection:${target.collectionValueId}`;
    dependency = input.geometryCollectionNodes?.find(node => node.collectionValueId === target.collectionValueId);
  }
  if (key && seen.has(key)) return [];
  if (key) seen.add(key);
  return [target, ...Object.values(target).flatMap(v => reachableTargets(v, input, seen)),
    ...reachableTargets(dependency, input, seen)];
};
const admitted: Cell[] = [...(adjacent as Cell[]).map(cell => ({ ...cell, source: projectDedicatedModuleExportSource(cell.source) })), ...cells.flatMap(c => [c, ...(c.contrastSource ? [{ ...c, id: `C-${c.id}`, suite: "adjacent", source: c.contrastSource, expected: 40, identity: { ...c.identity, stages: ["selected"] } }] : [])])];
// Keep every reduced defect/control, selected-invalid branch and diagnostic
// contrast. Only the remaining positive exploratory products are sampled.
const representativeIds = [
  // Dynamic selectors: matched stages, all index origins and root/Module carriers.
  "D001", "D002", "D003", "D004", "D017", "D018", "D019", "D020", "D025", "D026",
  "D027", "D028", "D029", "D030", "D031", "D032", "D033", "D034", "D035", "D036",
  "D045", "D046", "D047", "D048", "D057", "D058", "D059", "D060", "D061", "D062",
  "D063", "D064",

  // Dual operands: matched asymmetric contrasts across both independent route choices.
  "P001", "P005", "P009", "P013", "P021", "P025", "P037", "P041", "P053", "P057",
  "P065", "P069", "P073", "P077", "P085", "P086", "P087", "P088", "P089", "P101",
  "P105", "P117", "P121", "P122", "P123", "P124", "P129", "P133", "P137", "P141",

  // Reached stages: matched base/selected/final for the non-historical R cases.
  "R001", "R008", "R025", "R032", "R037", "R038", "R041", "R042", "R045", "R046",
  "R048", "R057", "R058", "R060", "R061", "R062", "R065", "R066", "R069", "R070",
  "R072", "R076", "R081", "R093", "R100", "R105",

  // Transform chains: matched stages, both operations and curved tangent endpoints.
  "T001", "T003", "T009", "T011", "T017", "T019", "T025", "T027", "T033", "T035",
  "T041", "T043", "T049", "T051", "T057", "T059", "T065", "T067", "T073", "T075",
  "T081", "T083", "T089", "T091", "T097", "T098", "T099", "T101", "T102", "T105",
  "T106", "T107", "T109", "T110", "T113", "T114", "T115", "T117", "T118", "T121",
  "T122", "T123", "T125", "T126", "T128", "T129", "T130", "T131", "T133", "T134",
  "T136", "T137", "T138", "T139", "T141", "T142", "T144",

  // Nested occurrences: matched first/interior/last with both depths and cardinalities.
  "N037", "N038", "N041", "N042", "N045", "N046", "N049", "N051", "N053", "N055",
  "N057", "N059", "N061", "N063", "N065", "N067", "N069", "N071", "N073", "N075",
  "N077", "N079", "N081", "N083", "N085", "N087", "N088", "N089", "N091", "N092",
  "N093", "N095", "N096", "N135", "N136", "N139", "N140", "N143", "N144",

  // Module paths: matched depth/sibling/forwarding contrasts and independent sibling checks.
  "M001", "M002", "M013", "M014", "M015", "M016", "M017", "M018", "M019", "M021",
  "M023", "M025", "M027", "M029", "M030", "M031", "M032", "M033", "M034", "M045",
  "M046", "M047", "M048",
];
const catalogIds = new Set<string>();
for (const { id } of admitted) {
  if (catalogIds.has(id)) throw new Error(`Issue #1412 duplicate catalog ID: ${id}`);
  catalogIds.add(id);
}
const explicitIds = process.env.ISSUE1412_IDS;
const selectedIds = explicitIds !== undefined
  ? explicitIds.split(",").map(id => id.trim())
  : evidence ? admitted.map(({ id }) => id)
    : [
      ...representativeIds,
      ...admitted.filter(c =>
        c.suite === "B" || c.suite === "E" || c.suite === "adjacent" ||
        // Reusing #1410 source bytes does not replace this suite's reached owner/stage checks.
        (c.suite === "R" && c.historical !== undefined)
      ).map(({ id }) => id),
    ];
const selection = new Set<string>();
for (const id of selectedIds) {
  if (!catalogIds.has(id)) throw new Error(`Issue #1412 unknown case ID: ${id || "(empty)"}`);
  if (selection.has(id)) throw new Error(`Issue #1412 duplicate selected ID: ${id}`);
  selection.add(id);
}
const selected = admitted.filter(({ id }) => selection.has(id));

describe("Issue #1412 lineAngle interaction regressions and historical replay", () => {
  let rust: RustEvaluationProcess;
  let child: ChildProcessWithoutNullStreams;
  let writes: ReturnType<typeof vi.spyOn>;
  let closed: Promise<unknown>;
  const lifecycle = new RustStdioTestLifecycle(() => rust?.dispose());
  const accepted = new Set<string>();
  beforeAll(() => {
    const binaryPath = requireRustStdioSnapshotPath();
    if (evidence) {
      mkdirSync(evidence, { recursive: true });
      try { for (const s of readFileSync(join(evidence, "accepted.ndjson"), "utf8").trim().split("\n")) if (s) accepted.add(JSON.parse(s).hash); } catch { /* first bounded session */ }
    }
    rust = new RustEvaluationProcess(binaryPath, {
      spawnProcess: ((...args: Parameters<typeof spawn>) => {
        child = spawn(...args) as ChildProcessWithoutNullStreams;
        closed = new Promise(resolve => { child.once("close", (code, signal) => resolve({ code, signal })); child.once("error", resolve); });
        lifecycle.observeChild(child);
        writes = vi.spyOn(child.stdin, "write");
        return child;
      }) as typeof spawn
    });
  }, 130_000);
  afterAll(async () => {
    try {
      lifecycle.disposeProcess("suite-cleanup", { pid: child?.pid });
      if (closed) await closed;
    } finally {
      writes?.mockRestore();
      lifecycle.stopObserving();
      const lifecycleSnapshot = lifecycle.snapshot();
      if (lifecycleSnapshot.primaryFailure || lifecycleSnapshot.secondaryFailures.length > 0) {
        console.error("Issue #1412 Rust lifecycle failure snapshot", JSON.stringify(lifecycleSnapshot));
      }
    }
    if (lifecycle.primaryError) throw lifecycle.primaryError;
  });
  for (const c of selected) it(`${c.id} ${JSON.stringify(c.factors)}`, async () => {
    if (lifecycle.primaryError) throw lifecycle.primaryError;
    const record: Record<string, unknown> = { id: c.id, source: c.source, expected: c.expected, factors: c.factors };
    try {
      const compiled = compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1, true), c.source);
      const diagnostics = compiled.diagnostics.filter(d => d.severity === "error");
      record.diagnostics = diagnostics;
      if (evidence) record.semantic = compiled.currentCompiled.moduleSemanticAnalysis?.definitions.map(d => ({ name: d.name, carries: d.immutableCarries }));
      if (c.expected === "diagnostic" && c.factors.boundary === "stage") {
        expect(diagnostics.length, c.id).toBeGreaterThan(0);
        expect(diagnostics.some(d => d.code?.includes("geometry") && d.physicalSpan?.segments.length), c.id).toBe(true);
        record.status = "CONTRACT-INVALID";
        return;
      }
      expect(diagnostics, c.id).toEqual([]);
      if (evidence && !c.historical) {
        const hash = createHash("sha256").update(c.source).digest("hex");
        if (!accepted.has(hash)) {
          accepted.add(hash);
          appendFileSync(join(evidence, "accepted.ndjson"), JSON.stringify({ hash, id: c.id, source: c.source }) + "\n");
        }
        expect(accepted.size).toBeLessThanOrEqual(2400);
      }
      const fixture = { compiled, elements: compiled.doc.document.elements, evaluationLimitIndex: compiled.doc.document.evaluationLimitIndex };
      const options = optionsFor(fixture);
      const prepared = prepareRustEvaluation(fixture.elements, options);
      expect(prepared.rustEligible, c.id).toBe(true);
      const endpoints = recordsIn(compiled.doc.scalarProgram).filter(r => r.kind === "geometryEndpoint");
      expect(endpoints.length, c.id).toBeGreaterThanOrEqual(2);
      for (const endpoint of endpoints) expect(endpoint.target, c.id).toBeTruthy();
      const serialized = JSON.parse(JSON.stringify(prepared.input));
      const wireRecords = recordsIn(serialized);
      for (const endpoint of endpoints) expect(wireRecords, c.id).toContainEqual(endpoint);
      for (const target of wireRecords.filter(r => r.kind === "forGroupOccurrence")) {
        expect(fixture.elements.some(e => e.id === target.templateElementId), c.id).toBe(true);
      }
      const carryIds = new Set(prepared.input.bindingVersions?.immutableForGroups?.flatMap(g =>
        (g.geometryCarries ?? []).map(carry => carry.bindingId)));
      for (const target of wireRecords.filter(r => r.kind === "geometryCarry")) {
        expect(carryIds.has(String(target.bindingId)), `${c.id}: exact carry binding`).toBe(true);
      }
      const valueOccurrences = new Set(prepared.input.geometryValueProgram?.map(entry => JSON.stringify(entry.occurrence)));
      for (const target of wireRecords.filter(r => r.kind === "geometryValue" && r.occurrence)) {
        expect(valueOccurrences.has(JSON.stringify(target.occurrence)), `${c.id}: exact value occurrence`).toBe(true);
      }
      for (const name of c.identity.owners) expect(fixture.elements.some(e => e.name === name), `${c.id}: owner ${name}`).toBe(true);
      for (const prefix of c.identity.stages) {
        const captured = fixture.elements.some(element => element.name.endsWith(`_${prefix}`));
        if (captured) expect(wireRecords.some(record => record.kind === "drawable" || record.kind === "forGroupOccurrence"), `${c.id}: captured owner target`).toBe(true);
        else {
          expect(["base", "final"]).toContain(prefix);
          expect(c.suite).toBe("adjacent");
          expect(wireRecords.filter(record => Array.isArray(record.stagePath)).every(record =>
            (record.stagePath as string[]).every(part => part === "base" || part === "final" || part.startsWith("$prefix:"))), `${c.id}: only anonymous internal prefixes`).toBe(true);
        }
      }
      const resultBinding = compiled.doc.bindingAnalysis!.catalog.bindings.find(b => b.kind === "typed" && b.name === "result")!;
      const call = compiled.doc.scalarProgram!.statements.find(statement => statement.bindingId === resultBinding.id)!.declaration.initializer;
      if (call?.kind !== "call") throw new Error(`${c.id}: missing measurement`);
      const selectedOperands = call.args.filter(arg => arg.kind === "geometryEndpoint");
      if (c.suite !== "adjacent") {
        const expected = c.suite === "P"
          ? [["A", "selected"], ["B", "chosen"]]
          : c.suite === "D" ? [["First", String(c.factors.stage)], ["Second", String(c.factors.stage)]]
            : [["Generated", c.identity.stages[0]]];
        for (const [index, [name, stage]] of expected.entries()) {
          const operand = selectedOperands[c.suite === "P" ? index : 0];
          const reachable = reachableTargets(operand, prepared.input);
          expect(reachable.some(target => fixture.elements.some(element => element.name === `${name}_${stage}` &&
            (element.id === target.templateElementId || element.id === target.statementId || element.id === target.elementId)) &&
            (!target.stagePath || (Array.isArray(target.stagePath) && target.stagePath.join(".") === "final"))), `${c.id}: selected ${name}.${stage}`).toBe(true);
        }
        const instanceName = c.suite === "M" ? `Sibling${Number(c.factors.siblings) - 1}`
          : c.suite === "D" && c.factors.origin === "module-number" ? "Two"
            : c.suite === "B" && c.factors.forwarding === "module" ? "Chosen" : undefined;
        if (instanceName) {
          const instance = fixture.elements.find(e => e.type === "moduleInstance" && e.name === instanceName)!;
          const path = prepared.input.moduleMaterialization!.instances.find(i => i.instanceId === instance.id)!.instancePath;
          expect(path.every(part => JSON.stringify(selectedOperands[0]).includes(part)), `${c.id}: selected Module instance`).toBe(true);
        }
      }
      record.input = serialized;
      const ts = evaluateElementsReferencePayload(fixture.elements, options);
      record.ts = ts;
      const production = await lifecycle.request(() => rust.request(prepared.input), {
        caseId: c.id,
        timeoutMs: 10_000,
        timeoutError: () => new Error(`${c.id}: persistent Rust timeout`)
      }) as EvaluationPayload;
      record.rust = production;
      const write = writes.mock.calls.at(-1)?.[0];
      expect(typeof write).toBe("string");
      const envelope = JSON.parse(String(write));
      expect(envelope.input, c.id).toEqual(serialized);
      record.wire = envelope;
      for (const payload of [ts, production]) checkResult(c, compiled, payload);
      record.status = "PASS";
    } catch (e) { record.status = "FAIL"; record.failure = String(e); throw e; }
    finally {
      record.lifecycle = lifecycle.snapshot();
      if (evidence) writeFileSync(join(evidence, `${c.id}.json`), JSON.stringify(record, null, 2) + "\n");
    }
  }, 20_000);
});
function checkResult(c: Cell, compiled: ReturnType<typeof compileCanonicalText>, payload: EvaluationPayload) {
  const result = evaluationPayloadToResult(payload);
  const binding = (name: string) => compiled.doc.bindingAnalysis!.catalog.bindings.find(b => b.kind === "typed" && b.name === name)!;
  const value = result.computedScalarBindings?.get(binding("result").id);
  if (c.expected === "diagnostic") {
    expect(value, c.id).toMatchObject({ status: "error" });
    expect(result.errors.length, c.id).toBeGreaterThan(0);
    return;
  }
  expect(result.errors, c.id).toEqual([]);
  expect(payload.geometryValueErrors ?? [], c.id).toEqual([]);
  if (c.suite === "N") {
    const owner = compiled.doc.document.elements.find(e => e.name === "Generated")!;
    const depth = Number(c.factors.depth), cardinality = Number(c.factors.cardinality);
    const rows = (payload.forGroupGeneratedRows ?? []).filter(row => row.templateElementId === owner.id);
    expect(rows, `${c.id}: flattened cardinality`).toHaveLength(cardinality ** depth);
    for (const [ordinal, row] of rows.entries()) expect(row.occurrencePath?.map(part => part.iterationIndex), c.id).toEqual(
      Array.from({ length: depth }, (_, level) => Math.floor(ordinal / cardinality ** (depth - level - 1)) % cardinality)
    );
  }
  const checks = { result: c.expected, ...c.checks };
  for (const [name, expected] of Object.entries(checks)) {
    const scalar = result.computedScalarBindings?.get(binding(name).id);
    if (scalar?.status !== "ok" || scalar.value.kind !== "number") throw new Error(`${c.id} ${name}: ${JSON.stringify(scalar)}`);
    expect(scalar.value.value, `${c.id} ${name}: ${c.oracle}`).toBeCloseTo(expected, 6);
  }
}
