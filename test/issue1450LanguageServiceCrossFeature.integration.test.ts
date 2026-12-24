import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  compileDslDocument, parseDslSnapshot, queryDslDefinition, queryDslReferences,
  queryDslRenameTarget, planDslRenameEditsResult, queryDslGeometryHoverTarget,
  queryDslGeometryHoverDeclarationRange, queryDslTransformationHoverTarget,
  type DslRenameEdit, type DslRenameSnapshot
} from "@nuinuicad/nui-language";
import {
  applyLineSplices, buildSourceSemanticRenameSplices, compileCanonicalText,
  isLastGoodDslDocument, type LastGoodDslDocument
} from "@nuinuicad/nui-language/document";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import type { EvaluationPayload } from "../src/geometry/evaluationPayload";
import { createRustStdioParityClient } from "./evaluationParitySupport";
import primary from "./fixtures/issue1450/cases.json";
import additional from "./fixtures/issue1450/additional.json";
import regressionControls from "./fixtures/issue1450/regression-controls.json";
import { canonicalRegressionRanges, canonicalRegressionSource } from "./canonicalRegressionSource";
// RC1 is a focused safety regression derived from X6, not an exploration unit.
const cases = [...primary, ...additional, ...regressionControls] as Case[];

type Case = typeof primary[number] & {
  parent?: string; shorthand?: boolean; dualDeclaration?: Range; stageConstruction?: string; rejections?: Record<string, string>;
};
type Range = { from: number; to: number };
const hash = (source: string) => createHash("sha256").update(source).digest("hex");
const authoredProjection = (archived: string) => {
  const canonical = canonicalRegressionSource(archived);
  const punctuation = [
    ...[...canonical.matchAll(/\b(?:Left|Right|Front)(::)(?=(?:Tip|Apex)\b)/g)].map(m => ({
      from: m.index + m[0].length - 2, to: m.index + m[0].length, value: "."
    })),
    ...[...canonical.matchAll(/\b(?:Anchor|Origin|Edge|original|Seam|flipped|turned|s|t)(\.)(?=(?:start|[xy])\b)/g)].map(m => ({
      from: m.index + m[0].length - 1, to: m.index + m[0].length, value: "#"
    }))
  ].sort((a, b) => a.from - b.from);
  const source = punctuation.reduceRight((value, edit) =>
    value.slice(0, edit.from) + edit.value + value.slice(edit.to), canonical);
  const project = (offset: number) => offset + punctuation.reduce((delta, edit) =>
    delta + (offset >= edit.to ? edit.value.length - (edit.to - edit.from) : 0), 0);
  const ranges = <T extends Range>(archivedRanges: readonly T[]): T[] =>
    canonicalRegressionRanges(archived, archivedRanges).map((range, index) => {
      if (punctuation.some(edit => edit.from < range.to && range.from < edit.to)) {
        throw new Error("Frozen #1450 identifier overlaps a migrated separator");
      }
      const from = project(range.from), to = project(range.to), original = archivedRanges[index]!;
      expect(source.slice(from, to)).toBe(archived.slice(original.from, original.to));
      return { ...range, from, to };
    });
  return { source, ranges };
};
const currentCase = (archived: Case): Case => {
  const replay = authoredProjection(archived.source);
  const range = (from: Range) => replay.ranges([from])[0]!;
  const edits = archived.edits.map(edit => edit.expectedText === "@seed"
    ? { ...edit, from: edit.from + 1, expectedText: "seed", newText: edit.newText.replace(": @", ": ") }
    : edit);
  const publicSlotFrom = archived.id === "C3" ? replay.source.indexOf("    Tip: Tip,\n") + 4 : null;
  if (publicSlotFrom !== null) expect(replay.source.slice(publicSlotFrom, publicSlotFrom + 9)).toBe("Tip: Tip,");
  const publicRange = publicSlotFrom === null ? null : { from: publicSlotFrom, to: publicSlotFrom + 3 };
  const after = authoredProjection(archived.afterSource).source;
  if (publicRange) {
    expect(after.split(" point Apex = coordinate")).toHaveLength(2);
    expect(after.split("    Apex: Apex,")).toHaveLength(2);
  }
  return {
    ...archived,
    source: replay.source,
    afterSource: publicRange ? after.replace(" point Apex = coordinate", " point Tip = coordinate")
      .replace("    Apex: Apex,", "    Apex: Tip,") : after,
    selection: range({ from: archived.selection, to: archived.selection }).from,
    declaration: publicRange ?? range(archived.declaration),
    references: replay.ranges(archived.references),
    edits: replay.ranges(edits).map((edit, index) => index === 0 && publicRange ? { ...edit, ...publicRange } : edit),
    ...(archived.distractors ? { distractors: replay.ranges(archived.distractors) } : {}),
    ...(archived.dualDeclaration ? { dualDeclaration: range(archived.dualDeclaration) } : {})
  };
};
const compile = (row: Case) => {
  const preparsed = parseDslSnapshot({ normalizedSource: row.source, sourceRevision: row.sourceRevision }, true);
  const ids = new Map(preparsed.statements.map((_, index) => [index, `identity:${row.id}:${index}`]));
  const compiled = compileDslDocument(row.source, { preparsed, assignedStatementIds: ids, assignedElementIds: ids, stagedRootScalarReferenceRoles: true });
  if (!isLastGoodDslDocument(compiled)) throw new Error(`${row.id}: invalid source`);
  return compiled;
};
const assertLegal = (compiled: LastGoodDslDocument) => {
  expect([...compiled.diagnostics, ...compiled.bindingIssueDiagnostics ?? []].filter((d) => d.severity === "error")).toEqual([]);
};
const snapshot = (row: Case, compiled: LastGoodDslDocument): DslRenameSnapshot => ({
  source: { normalizedSource: row.source, sourceRevision: row.sourceRevision },
  semantic: { sourceRevision: row.sourceRevision, compiled }
});
const applyPlan = (source: string, compiled: LastGoodDslDocument, edits: readonly DslRenameEdit[]) => {
  const projected = buildSourceSemanticRenameSplices(source, compiled, edits.map((edit) => ({
    statementIndex: compiled.statements.findIndex((statement) =>
      statement.physicalSpan.segments.some((segment) => edit.from >= segment.from && edit.to <= segment.to)),
    span: { start: 0, end: 0 },
    physicalSpan: { segments: [{ from: edit.from, to: edit.to }], sourceRevision: compiled.statementMap.sourceRevision },
    oldName: edit.expectedText, newName: edit.newText
  })));
  expect(projected.ok).toBe(true);
  if (!projected.ok) throw new Error(projected.reason);
  return applyLineSplices(source, projected.splices);
};
const observations = (row: Case, compiled: LastGoodDslDocument, payload: EvaluationPayload, renamed = false) => {
  expect(payload.errors).toEqual([]);
  const name = (value: string) => {
    const leaf = value.split("::").at(-1)!.replace(/^\[tick=\d+\] /, "");
    return renamed && leaf === row.newName ? row.name : leaf;
  };
  const points = payload.computedGeometry.filter((g) => g.kind === "point")
    .map((g) => [name(g.name), g.x, g.y]);
  const ordered = (rows: unknown[][]) => [...rows].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  expect(ordered(points), `${row.id} independently authored complete point output`).toEqual(ordered(row.points));
  if (row.lines) {
    expect(payload.computedGeometry.filter((g) => g.kind === "line")
      .map((g) => [name(g.name), g.start.x, g.start.y, g.end.x, g.end.y])).toEqual(row.lines);
  }
  for (const [key, expected] of Object.entries(row.scalars)) {
    const binding = compiled.bindingAnalysis?.catalog.bindings.find((b) => b.name === key);
    expect(binding).toBeDefined();
    expect(payload.computedScalarBindings?.find((b) => b.bindingId === binding!.id)?.evaluation)
      .toMatchObject({ status: "ok", value: { kind: "number", value: expected } });
  }
};
const records: unknown[] = [];
let rust: ReturnType<typeof createRustStdioParityClient>;
beforeAll(() => { rust = createRustStdioParityClient(process.cwd()); }, 120_000);
afterAll(() => {
  rust?.dispose();
  if (process.env.ISSUE1450_RECORD) writeFileSync(process.env.ISSUE1450_RECORD, `${JSON.stringify(records, null, 2)}\n`);
});

describe("Issue #1450 frozen cross-feature identities and physical Rename preservation", () => {
  it.each(cases)("$id: $purpose", async (archived) => {
    expect(hash(archived.source)).toBe(archived.sha256);
    const row = currentCase(archived);
    const compiled = compile(row);
    assertLegal(compiled);
    const current = snapshot(row, compiled);
    if (row.id === "C3") {
      const internal = authoredProjection(archived.source).ranges([archived.declaration])[0]!;
      const rhs = { from: row.declaration.from + 5, to: row.declaration.from + 8 };
      expect(queryDslDefinition({ ...current, position: rhs.from })).toEqual({ referenceRange: rhs, declarationRange: internal });
      expect(queryDslReferences({ ...current, position: internal.from })).toEqual({ declarationRange: internal, referenceRanges: [rhs] });
      const internalPlan = planDslRenameEditsResult(current, internal.from, row.newName);
      expect(internalPlan).toMatchObject({ status: "ok", plan: { edits: [
        { ...internal, expectedText: "Tip", newText: "Apex" },
        { ...rhs, expectedText: "Tip", newText: "Apex" }
      ] } });
    }
    const ranges: Range[] = [row.declaration, ...row.references];
    const actual = ranges.map((range) => {
      const input = { ...current, position: range.from };
      return {
        range, definition: queryDslDefinition(input), references: queryDslReferences(input),
        target: queryDslRenameTarget(current, range.from), plan: planDslRenameEditsResult(current, range.from, row.newName),
        hover: queryDslGeometryHoverTarget(input), transformation: queryDslTransformationHoverTarget(input)
      };
    });
    const record: Record<string, unknown> = { id: row.id, sha256: hash(row.source), archivedSha256: archived.sha256, selection: row.selection, actual };
    records.push(record);
    for (const [index, item] of actual.entries()) {
      const dual = row.shorthand === true && index === 3;
      // #1697 gives a direct shorthand query the caller identity. The paired
      // frozen C2 oracle independently supplies that identity's exact edits.
      const selected = dual ? currentCase(cases.find(candidate => candidate.id === "C2")!) : row;
      const expectedDefinition = index === 0 ? null : {
        referenceRange: item.range, declarationRange: dual ? row.dualDeclaration : row.declaration
      };
      expect.soft(item.definition, `${row.id} Definition at ${item.range.from}`).toEqual(expectedDefinition);
      expect.soft(item.references, `${row.id} References at ${item.range.from}`).toEqual({
        declarationRange: selected.declaration, referenceRanges: selected.references
      });
      expect.soft(item.target, `${row.id} Rename target at ${item.range.from}`).toEqual({
        sourceRevision: row.sourceRevision, oldName: row.name, range: item.range
      });
      expect.soft(item.plan.status, `${row.id} safe Rename at ${item.range.from}`).toBe("ok");
      if (item.plan.status === "ok") {
        const edits = selected.edits.map(edit => ({ ...edit, newText: edit.newText.replace(selected.newName, row.newName) }));
        expect.soft(item.plan.plan.edits, `${row.id} exact footprint`).toEqual(edits);
      }
      if (row.hover) {
        const statementIndex = compiled.statements.findIndex((s) => s.physicalSpan.segments.some((p) =>
          row.declaration.from >= p.from && row.declaration.to <= p.to));
        const elementId = compiled.statementMap.elementIdByStatementIndex.get(statementIndex);
        expect.soft(item.hover).toEqual({ range: item.range, elementId });
        expect.soft(queryDslGeometryHoverDeclarationRange({ ...current, elementId: elementId! })).toEqual(row.declaration);
      } else expect.soft(item.hover, `${row.id} unsupported runtime Hover`).toBeNull();
      const transformation = row.transformation && index === 1 || row.id === "D2" && index === 2;
      const stage = row.stageConstruction && (index === 0 || (row.id === "X3" && index === 1));
      expect.soft(item.transformation).toEqual(stage ? {
        kind: "transformationStage", range: item.range,
        markdown: `**Stage** \`${row.name}\`\n\nImmutable geometry checkpoint produced by \`${row.stageConstruction}\`.`
      } : transformation ? {
        kind: "transformationTarget", range: item.range,
        markdown: `**Transformation target** \`${row.name}\`\n\nBare geometry owner selector used by \`${row.transformation ?? "reverse"}\`.`
      } : null);
    }
    const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex });
    const reference = evaluateElementsReferencePayload(compiled.document.elements, options);
    record.referencePoints = reference.computedGeometry.filter((g) => g.kind === "point");
    observations(row, compiled, reference);
    const prepared = prepareRustEvaluation(compiled.document.elements, options);
    record.rustEligible = prepared.rustEligible;
    if (prepared.rustEligible) observations(row, compiled, await rust.evaluateInput(prepared.input));

    const plan = actual[0]!.plan;
    expect(plan.status, `${row.id} declaration safe plan`).toBe("ok");
    if (plan.status !== "ok") return;
    const edited = applyPlan(row.source, compiled, plan.plan.edits);
    record.editedSource = edited;
    expect(edited).toBe(row.afterSource);
    const result = compileCanonicalText({
      sourceText: row.source, docText: row.source, doc: compiled, stagedRootScalarReferenceRoles: true,
      diagnostics: compiled.diagnostics, bindingIssueDiagnostics: compiled.bindingIssueDiagnostics ?? []
    }, edited);
    expect(result.status).not.toBe("fatal");
    assertLegal(result.doc);
    for (const declaration of compiled.sourceLexicalNamespace!.allDeclarations) {
      expect(result.doc.statementMap.statementIdByStatementIndex?.get(declaration.statementIndex)).toBe(declaration.statementId);
    }
    expect(result.doc.statementMap.elementIdByStatementIndex).toEqual(compiled.statementMap.elementIdByStatementIndex);
    expect(result.doc.moduleMaterialization?.originByRuntimeElementId).toEqual(compiled.moduleMaterialization?.originByRuntimeElementId);
    // Shift the independently frozen token ranges, including shorthand's two
    // distinct explicit tokens, rather than discovering them from the index.
    const renamedRange = (range: Range): Range => {
      const edit = row.edits.find((e) => e.from <= range.from && range.to <= e.to)!;
      const shift = row.edits.filter((e) => e.to <= edit.from)
        .reduce((delta, e) => delta + e.newText.length - (e.to - e.from), 0);
      const prefix = row.id === "C2" && edit.newText.includes(": ")
        ? edit.newText.indexOf(": ") + 2 : 0;
      const from = edit.from + shift + prefix;
      return { from, to: from + row.newName.length };
    };
    const afterDeclaration = renamedRange(row.declaration);
    const afterReferences = row.references.map(renamedRange);
    const afterCurrent = {
      source: { normalizedSource: edited, sourceRevision: result.doc.statementMap.sourceRevision },
      semantic: { compiled: result.doc, sourceRevision: result.doc.statementMap.sourceRevision }
    };
    for (const [index, range] of [afterDeclaration, ...afterReferences].entries()) {
      const input = { ...afterCurrent, position: range.from };
      expect(queryDslReferences(input)).toEqual({ declarationRange: afterDeclaration, referenceRanges: afterReferences });
      expect(queryDslDefinition(input)).toEqual(index === 0 ? null : { declarationRange: afterDeclaration, referenceRange: range });
      expect(queryDslRenameTarget(afterCurrent, range.from)).toEqual({
        sourceRevision: afterCurrent.source.sourceRevision, oldName: row.newName, range
      });
    }
    const afterOptions = buildEvaluationOptions({ compiledDocument: result.doc, evaluationLimitIndex: result.doc.document.evaluationLimitIndex });
    const afterReference = evaluateElementsReferencePayload(result.doc.document.elements, afterOptions);
    observations(row, result.doc, afterReference, true);
    const afterPrepared = prepareRustEvaluation(result.doc.document.elements, afterOptions);
    expect(afterPrepared.rustEligible).toBe(prepared.rustEligible);
    if (afterPrepared.rustEligible) observations(row, result.doc, await rust.evaluateInput(afterPrepared.input), true);
    // A missing reference or contamination by any other range must fail exact equality.
    expect(() => expect(row.references.slice(1)).toEqual(row.references)).toThrow();
    expect(() => expect([...row.references, row.declaration]).toEqual(row.references)).toThrow();
    for (const distractor of row.distractors ?? []) {
      expect(row.source.slice(distractor.from, distractor.to)).toBe(row.name);
      expect(() => expect([distractor, ...row.references.slice(1)]).toEqual(row.references)).toThrow();
    }
    expect(() => expect(plan.plan.edits.slice(1)).toEqual(row.edits)).toThrow();
    expect(() => expect(applyPlan(row.source, compiled, plan.plan.edits.slice(0, -1))).toBe(row.afterSource)).toThrow();
    const wrong = structuredClone(reference);
    const point = wrong.computedGeometry.find((g) => g.kind === "point");
    if (point?.kind === "point") point.x += 1;
    expect(() => observations(row, compiled, wrong)).toThrow();
    observations(row, compiled, reference);
    for (const stale of [
      { ...current, source: { ...current.source, sourceRevision: 99 } },
      { ...current, source: { ...current.source, normalizedSource: `${row.source}// changed\n` } }
    ]) {
      const input = { ...stale, position: row.selection };
      expect(queryDslDefinition(input)).toBeNull();
      expect(queryDslReferences(input)).toBeNull();
      expect(queryDslRenameTarget(stale, row.selection)).toBeNull();
      expect(queryDslGeometryHoverTarget(input)).toBeNull();
      expect(queryDslTransformationHoverTarget(input)).toBeNull();
      expect(planDslRenameEditsResult(stale, row.selection, row.newName)).toEqual({ status: "rejected", rejection: { reason: "unavailable" } });
    }
    const rejections: unknown[] = [];
    for (const [newName, reason] of Object.entries(row.rejections ?? {})) {
      const rejected = planDslRenameEditsResult(current, row.selection, newName);
      if ((row.id === "X5" && newName === "inner") || (row.id === "RC1" && newName === "j")) {
        // #2991 supersedes just these two historical capture refusals. Keep
        // frozen source, exact ranges, independently authored coordinates and
        // all true collision/staleness rejection oracles intact.
        expect(rejected.status).toBe("ok");
        if(rejected.status!=="ok")throw Error(rejected.rejection.reason);
        const expected=[row.declaration,...row.references].map((range,index)=>({...range,expectedText:row.name,newText:index===1?`::${newName}`:newName}));
        expect(rejected.plan.edits).toEqual(expected);
        const qualifiedText=applyPlan(row.source,compiled,rejected.plan.edits);
        const qualified=compileCanonicalText({sourceText:row.source,docText:row.source,doc:compiled,stagedRootScalarReferenceRoles:true,
          diagnostics:compiled.diagnostics,bindingIssueDiagnostics:compiled.bindingIssueDiagnostics??[]},qualifiedText);
        expect(qualified.status).not.toBe("fatal");assertLegal(qualified.doc);
        for(const declaration of compiled.sourceLexicalNamespace!.allDeclarations){
          expect(qualified.doc.statementMap.statementIdByStatementIndex?.get(declaration.statementIndex)).toBe(declaration.statementId);
        }
        expect(qualified.doc.statementMap.elementIdByStatementIndex).toEqual(compiled.statementMap.elementIdByStatementIndex);
        const opts=buildEvaluationOptions({compiledDocument:qualified.doc,evaluationLimitIndex:qualified.doc.document.evaluationLimitIndex});
        observations(row,qualified.doc,evaluateElementsReferencePayload(qualified.doc.document.elements,opts));
        const ready=prepareRustEvaluation(qualified.doc.document.elements,opts);
        expect(ready.rustEligible).toBe(prepared.rustEligible);
        if(ready.rustEligible)observations(row,qualified.doc,await rust.evaluateInput(ready.input));
        record.qualifiedCapture={newName,edits:rejected.plan.edits};
        continue;
      }
      rejections.push({ newName, result: rejected });
      expect(rejected).toMatchObject({ status: "rejected", rejection: { reason } });
      expect("plan" in rejected).toBe(false);
    }
    if (row.id === "X4" || row.id === "X6") {
      expect(planDslRenameEditsResult(current, row.selection, row.id === "X4" ? "steps" : "values"))
        .toMatchObject({ status: "rejected", rejection: { reason: "same-scope-collision" } });
    }
    expect(planDslRenameEditsResult(current, row.declaration.from, "").status).toBe("rejected");
    expect(planDslRenameEditsResult(current, 0, row.newName)).toEqual({ status: "rejected", rejection: { reason: "unavailable" } });
    record.rejections = rejections;
    record.disposition = "PASS";
  }, 30_000);
});
