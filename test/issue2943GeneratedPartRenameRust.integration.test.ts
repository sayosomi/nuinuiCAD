// @vitest-environment node
import { afterAll, beforeAll, expect, inject, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, planDslRenameEditsResult } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { evaluatePreparedRust, prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { createRustStdioParityClient } from "./evaluationParitySupport";

let rust: ReturnType<typeof createRustStdioParityClient>;
beforeAll(() => {
  const path = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof path !== "string" || !path) throw Error("expected exact production Rust stdio");
  rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: path });
});
afterAll(() => rust?.dispose());

const text = [
  "nui 1", "module Piece() {", "  line dart = segment(start:(0,0),end:(10,0))",
  "  transformCopy open(startPoint:(0,0),endPoint:(20,0),parts:[upper:dart,Other:dart])",
  "  move [open.upper](from:(0,0),to:(0,5))",
  "  point Axis1 = coordinate(x:0,y:0)", "  point Axis2 = coordinate(x:0,y:30)",
  "  line Ref = mirrorCopy(axis1:Axis1,axis2:Axis2,baseLines:[open.upper])",
  "  const L: number = open.upper#length", "}", "instance Use = Piece()"
].join("\n");

it.each(["NewUpper", "dart"] as const)("preserves generated part identity and real Rust geometry when renamed to %s", async newName => {
  const source = { normalizedSource: text, sourceRevision: 1 };
  const parsed = parseDslSnapshot(source, true);
  const ids = new Map(parsed.statements.map((_, i) => [i, "generated-rename:" + i]));
  const before = compileDslDocument(text, { preparsed: parsed, assignedStatementIds: ids, sourceRevision: 1, stagedRootScalarReferenceRoles: true });
  expect(before.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(before)) throw Error("before must compile");
  const froms = [text.indexOf("upper:dart"), text.indexOf("move [open.upper") + "move [open.".length,
    text.indexOf("baseLines:[open.upper") + "baseLines:[open.".length, text.indexOf("= open.upper#length") + "= open.".length];
  const plan = planDslRenameEditsResult({ source, semantic: { sourceRevision: 1, compiled: before } }, froms[0]! + 1, newName);
  expect(plan).toMatchObject({ status: "ok", plan: { edits: froms.map(from => ({ from, to: from + 5, expectedText: "upper", newText: newName })) } });
  if (plan.status !== "ok") throw Error(JSON.stringify(plan));
  const edited = plan.plan.edits.reduceRight((next, edit) => next.slice(0, edit.from) + edit.newText + next.slice(edit.to), text);
  expect(edited).toContain("line dart =");
  expect(edited).toContain("Other:dart");
  const after = compileDslDocument(edited, { assignedStatementIds: before.statementMap.statementIdByStatementIndex,
    sourceRevision: 2, stagedRootScalarReferenceRoles: true });
  expect(after.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(after)) throw Error("after must compile");
  const partIndex = before.statements.findIndex(statement => statement.kind === "element" && statement.extractPart && statement.name === "upper");
  const partId = before.statementMap.statementIdByStatementIndex?.get(partIndex);
  const runtimeId = [...before.moduleMaterialization?.originByRuntimeElementId ?? []]
    .find(([, origin]) => origin.sourceStatementId === partId)?.[0];
  expect(runtimeId).toBeDefined();
  const observed = [];
  // Only the intended generated member and its own nested segment labels
  // may be renamed. Runtime IDs, every coordinate, and unrelated names stay.
  const normalize = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(normalize);
    if (!value || typeof value !== "object") return value;
    const object = value as Record<string, unknown>;
    return Object.fromEntries(Object.entries(object).map(([key, entry]) => [
      key, key === "name" && typeof entry === "string" && typeof object.elementId === "string" &&
          (object.elementId === runtimeId || object.elementId.startsWith(runtimeId + ":")) &&
          (entry === newName || entry.startsWith(newName + "."))
        ? "upper" + entry.slice(newName.length) : normalize(entry)
    ]));
  };
  for (const doc of [before, after]) {
    const prepared = prepareRustEvaluation(doc.document.elements, buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: undefined }));
    expect(prepared.rustEligible).toBe(true);
    const result = await evaluatePreparedRust(prepared, input => rust.evaluateInput(input));
    expect(result?.errors).toEqual([]);
    const shapes = [...result!.computedGeometry.entries()].map(([id, geometry]) => [id, doc === after ? normalize(geometry) : geometry]);
    expect(shapes.length).toBeGreaterThanOrEqual(4);
    observed.push(shapes);
  }
  expect(observed[1]).toEqual(observed[0]);
}, 25_000);
