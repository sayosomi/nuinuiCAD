import { describe, expect, it, vi } from "vitest";
import * as expressionTokenizer from "../scalars/expressionTokenizer";
import { compileFreshCanonicalText } from "../document/canonicalDocument";
import { createNuiLanguageSession } from "../nuiLanguageSession";
import { compileDslDocument } from "./dslDocument";
import { createModuleRuntimeContext, geometryValueOccurrenceKey } from "@nuinuicad/nui-language";
import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { parseDslSnapshot } from "./dslParser";
import { parseDslCallStatement } from "./dslCallParser";
import { queryDslTransformationNumericEvaluationResult, queryDslDirectConstructionEvaluationResult, queryDslOrdinaryConstructionOperandEvaluationResult, queryDslSegmentPointOperandEvaluationResult, queryDslMaterializedPointOperandEvaluationResult, queryDslMaterializedGeometryOperandEvaluationResult, isCurrentDrawableNumericInspectionSelector, queryDslConditionEvaluationResult, queryDslDrawableEvaluationResult, queryDslDrawableNumericLiteralEvaluationResult, queryDslDrawableNumericEvaluationResult, queryDslEvaluationResult, readDslEvaluationResult, queryDslPointEvaluationResult, queryDslLocalImmutablePointEvaluationResult, selectDslEvaluationResultCandidate, preferDslPointEvaluationResult, readDslDrawableNumericLiteralInspectionRows, readDslScalarInspectionRows, type ScalarInspectionResult } from "./dslEvaluationResultQuery";

import { queryDslLocalModuleRangeConstInstances, queryDslLocalRangeInspectionSite } from "./dslEvaluationResultQuery";
import { physicalSpanForLogicalRange } from "./logicalStatementSourceMap";

const compiled = (text: string, authored?: true) => {
  const result = createNuiLanguageSession(text, { stagedRootScalarReferenceRoles: authored }).runtimeEvaluationSnapshot();
  if (!result) throw new Error("fixture did not compile");
  return result.compiled;
};

describe("#1943 initial authored move selection", () => {
  const clause = "move L (from: (0, 0), to: (3, 0), scale: factor + 1)";
  const rows = ["nui 1", "const factor: number = 2", "line L = segment(start: (0, 0), end: (2, 0))", clause];
  it.each(["\n", "\r\n"])("projects only the selected typed carrier token on %j", (nl) => {
    const source = rows.join(nl);
    const doc = compiled(source, true);
    const recipe = doc.transformationRecipes![0]!;
    const at = (column: number) => queryDslTransformationNumericEvaluationResult(doc, { line: 3, character: column });
    const factor = clause.indexOf("factor");
    const physical = rows.join("\n").lastIndexOf("factor");
    const selected = at(factor);
    expect(selected).toMatchObject({
      expression: "factor",
      token: { from: physical, to: physical + 6 },
      selector: { mode: "transformation", recipeId: recipe.id, sourceStatementId: recipe.sourceStatementId,
        sourceStatementIndex: 3, sourceOrder: 3, construction: "move", stageName: recipe.stageName,
        targets: [{ ownerId: recipe.targets[0]!.ownerId, stagePath: [] }], parameterPath: "scale",
        parameterKey: "scale", rootSpan: { start: 0, end: 10 }, targetSpan: { start: 0, end: 6 },
        targetPath: [{ role: "left" }] }
    });
    expect(at(factor + 2)).toEqual(selected);
    expect(at(factor + 6)).toEqual(selected);
    expect(at(clause.indexOf("+"))).toMatchObject({ expression: "factor + 1", selector: { targetPath: [] } });
    expect(at(clause.lastIndexOf("1"))).toMatchObject({ expression: "1", selector: { targetPath: [{ role: "right" }] } });
    expect(at(clause.indexOf("scale"))).toBeNull();
    expect(at(clause.indexOf("(0, 0)") + 1)).toBeNull();
  });
  it("bounds ordered recipe and binding probes in a real 128-recipe session", () => {
    const lines = ["nui 1", "const factor: number = 2"];
    const targetLines = [];
    for (let i = 0; i < 128; i++) {
      lines.push(`line L${i} = segment(start: (0, 0), end: (2, 0))`);
      targetLines.push(lines.length);
      lines.push(`move L${i} (from: (0, 0), to: (3, 0), scale: factor)`);
    }
    const doc = compiled(lines.join("\n"), true);
    const document = doc.document!;
    const actualRecipes = document.transformationRecipes!;
    const actualBindings = doc.transformationNumericBindings!;
    expect(actualRecipes).toHaveLength(128);
    expect(actualBindings).toHaveLength(128);
    for (const i of [0, 64, 127]) {
      const at = { line: targetLines[i]!, character: lines[targetLines[i]!]!.lastIndexOf("factor") };
      const counters = { recipe: 0, binding: 0 };
      const track = <T,>(items: readonly T[], counter: keyof typeof counters) => new Proxy(items, {
        get(target, property, receiver) {
          if (typeof property === "string" && /^\d+$/.test(property)) counters[counter]++;
          return Reflect.get(target, property, receiver) as unknown;
        }
      });
      const recipes = new Proxy(actualRecipes, {
        get(target, property, receiver) {
          if (typeof property === "string" && /^\d+$/.test(property)) counters.recipe++;
          return Reflect.get(target, property, receiver) as unknown;
        }
      });
      const instrumented = { ...doc, transformationRecipes: recipes, runtimeTransformationRecipes: recipes,
        document: { ...document, transformationRecipes: recipes }, transformationNumericBindings: track(actualBindings, "binding") };
      expect(queryDslTransformationNumericEvaluationResult(instrumented, at)?.selector.recipeId).toBe(actualRecipes[i]!.id);
      expect(counters.recipe).toBeLessThanOrEqual(17);
      expect(counters.binding).toBeLessThanOrEqual(17);
      expect(queryDslTransformationNumericEvaluationResult({ ...instrumented, runtimeTransformationRecipes: [...actualRecipes] }, at)).toBeNull();
      const dropped = new Map(doc.statementMap!.statementIndexByStatementId);
      dropped.delete(actualRecipes[i]!.id);
      expect(queryDslTransformationNumericEvaluationResult({ ...doc, statementMap: {
        ...doc.statementMap!, statementIndexByStatementId: dropped } }, at)).toBeNull();
      const duplicated = [...actualBindings];
      duplicated.splice(i, 0, actualBindings[i]!);
      expect(queryDslTransformationNumericEvaluationResult({ ...doc, transformationNumericBindings: duplicated }, at)).toBeNull();
    }
  });

  it.each([
    ["materialized", ["line L = segment(start: (0, 0), end: (2, 0))", "const saved: line = L",
      "line Copy = from(source: saved)", "move Copy(from: (0, 0), to: (factor, 0))"], 5],
    ["generated", ["for i in range(min: 0, max: 1, step: 1) {", "  line L = segment(start: (0, 0), end: (2, 0))",
      "  move L(from: (0, 0), to: (factor, 0))", "}"], 4]
  ] as const)("rejects a real %s transformation even when the authored argument has a typed carrier", (_kind, fixture, line) => {
    const rows = ["nui 1", "const factor: number = 2", ...fixture];
    const doc = compiled(rows.join("\n"), true);
    expect(doc.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    expect(doc.transformationNumericBindings?.some(carrier => carrier.parameterPath === "endPoint.x" &&
      carrier.binding.typedExpression?.type?.kind === "number")).toBe(true);
    const caret = { line, character: rows[line]!.indexOf("factor") };
    expect(caret.character).toBeGreaterThan(0);
    expect(queryDslTransformationNumericEvaluationResult(doc, caret)).toBeNull();
  });

  it("rejects duplicate and over-budget target tuples before Source dispatch", () => {
    const multi = clause.replace("move L", "move [L, M]");
    const lines = [...rows.slice(0, -1), "line M = segment(start: (2, 0), end: (4, 0))", multi];
    const doc = compiled(lines.join("\n"), true);
    const recipe = doc.transformationRecipes![0]!;
    const caret = { line: 4, character: multi.indexOf("factor") };
    expect(queryDslTransformationNumericEvaluationResult(doc, caret)?.selector.targets).toHaveLength(2);
    for (const targets of [
      [recipe.targets[0]!, recipe.targets[0]!],
      [{ ...recipe.targets[0]!, ownerId: "x".repeat(180_000) }],
      Array.from({ length: 20_000 }, (_, index) => ({ ...recipe.targets[0]!, ownerId: `target${index}` }))
    ]) {
      const recipes = [{ ...recipe, targets }];
      const changed = { ...doc, transformationRecipes: recipes, runtimeTransformationRecipes: recipes,
        document: { ...doc.document!, transformationRecipes: recipes } };
      expect(queryDslTransformationNumericEvaluationResult(changed, caret)).toBeNull();
    }
  });

  it("does not admit disabled or geometry-dependent moves", () => {
    const retired=[...rows.slice(0,-1),clause.replace("factor + 1","factor, enabled: false")].join("\n");
    expect(compileDslDocument(retired).diagnostics.map(d=>d.code)).toContain("retired-activity-transformation-enabled");
    const sources = [
      [...rows.slice(0, -1), "line M = segment(start: (2, 0), end: (4, 0))",
        clause.replace("factor + 1", "M#length + factor")]
    ];
    for (const lines of sources) {
      const doc = compiled(lines.join("\n"), true);
      const line = lines.length - 1;
      expect(doc.transformationRecipes?.length).toBe(1);
      expect(doc.transformationNumericBindings?.some(slot => slot.parameterPath === "scale")).toBe(true);
      expect(queryDslTransformationNumericEvaluationResult(doc, { line, character: lines[line]!.lastIndexOf("factor") })).toBeNull();
    }
  });
});

it("#2158 refuses mismatched canonical optional guard, nominal projection and consumer coordinates", () => {
  const text = "const result: number = items[0]?.amount ?? 17";
  const source = ["nui 1", "record R(amount: number)", "const r: R = R(amount: 7)",
    "const items: R?[] = [r]", text].join("\r\n");
  const doc = compiled(source, true);
  const at = (candidate: typeof doc, token: string) => queryDslEvaluationResult(candidate, {
    line: 4, character: text.indexOf(token)
  });
  const root = at(doc, "??")!;
  expect(root).toMatchObject({ expression: "items[0]?.amount ?? 17", requiresPublicBinding: true });
  expect(at(doc, "17")?.selector?.targetPath).toEqual([{ role: "right" }]);
  for (const token of ["items", "0", "amount"]) expect(at(doc, token)).toBeNull();
  const versions = doc.bindingVersions!;
  const version = versions.versionsById.get(root.owner.versionId)!;
  const init = version.initializer!;
  if (init.kind !== "binary" || init.left.kind !== "optionalMember" || init.left.target?.kind !== "recordField") {
    throw new Error("missing actual optional record fixture");
  }
  for (const left of [
    { ...init.left, operatorSpan: init.left.memberSpan },
    { ...init.left, target: { ...init.left.target, collectionValueId: "another-collection" } },
    { ...init.left, target: { ...init.left.target, field: { ...init.left.target.field, recordStatementId: "different-nominal-record" } } }
  ]) {
    const candidate = { ...doc, bindingVersions: { ...versions, versionsById: new Map([
      ...versions.versionsById, [version.id, { ...version, initializer: { ...init, left } }]
    ]) } };
    expect(at(candidate, "??")).toBeNull();
    expect(at(candidate, "17")).toBeNull();
  }
  const semantic = (doc.moduleSemanticAnalysis ?? doc.sourceSemanticAnalysis)!;
  const owner = semantic.rootScalarExpressionsByStatementId.get(root.owner.statementId)!;
  const [site] = owner.expression.optionalMembers!;
  if (site?.target?.kind !== "recordField" || site.target.record.kind !== "recordCollectionIndex" ||
      !site.target.record.directOptionalRead) throw new Error("missing exact source consumer proof");
  for (const record of [
    { ...site.target.record, directOptionalRead: { ...site.target.record.directOptionalRead, statementId: "another-owner" } },
    { ...site.target.record, index: { ...site.target.record.index,
      ast: { ...site.target.record.index.ast, kind: "numberLiteral" as const, value: 1 } } }
  ]) {
    const target = { ...site.target, record };
    const expressions = new Map(semantic.rootScalarExpressionsByStatementId);
    expressions.set(root.owner.statementId, { ...owner, expression: {
      ...owner.expression, optionalMembers: [{ ...site, target }]
    } });
    expect(at({ ...doc, moduleSemanticAnalysis: { ...semantic, rootScalarExpressionsByStatementId: expressions } }, "17")).toBeNull();
  }
});

it("#2197 keeps authored immutable point names separate from drawable and scalar query owners", () => {
  const lines = ["nui 1", "// 🧵", "const Saved: point = coordinate(x: 3, y: 4) // Saved",
    "const Twin: point = coordinate(x: 3, y: 4)", "const Other: point = coordinate(x: 12)",
    "point Drawn = coordinate(x: 3, y: 4)", "const n: number = 2"];
  const doc = compiled(lines.join("\r\n"), true);
  const semantic = (doc.moduleSemanticAnalysis ?? doc.sourceSemanticAnalysis)!;
  const seen = new Set<string>();
  for (const [row, name] of [[2, "Saved"], [3, "Twin"], [4, "Other"]] as const) {
    const statement = doc.statements.findIndex(s => s.name === name);
    const id = doc.statementMap?.statementIdByStatementIndex?.get(statement);
    const owner = semantic.geometryValuesByStatementIndex.get(statement);
    const nameSpan = doc.statements[statement]?.nameSpan;
    const start = lines[row]!.indexOf(name);
    expect(id).toBeTruthy();
    expect(owner).toBe(semantic.geometryValuesByStatementId.get(id!));
    expect(owner).toMatchObject({ statementId: id, statementIndex: statement, name });
    expect(seen.has(id!)).toBe(false);
    seen.add(id!);
    expect(doc.statementMap?.elementIdByStatementIndex.get(statement)).toBeUndefined();
    expect(nameSpan).toEqual({ start, end: start + name.length });
    const logical = doc.spans.sourceMap.statements.find(site => site.range.startLine === row + 1)!;
    const physical = physicalSpanForLogicalRange(doc.spans.sourceMap, logical, nameSpan!);
    const from = lines.slice(0, row).join("\n").length + 1 + start;
    expect(physical?.segments).toEqual([{ from, to: from + name.length }]);
    expect(logical.range.sourceRevision).toBe(doc.spans.sourceMap.sourceRevision);
    for (const character of [start, start + 2, start + name.length, start + name.length + 1]) {
      expect(queryDslPointEvaluationResult(doc, { line: row, character })).toBeNull();
      expect(queryDslEvaluationResult(doc, { line: row, character })).toBeNull();
    }
  }
  expect(queryDslPointEvaluationResult(doc, { line: 2, character: lines[2]!.lastIndexOf("Saved") })).toBeNull();
  expect(queryDslPointEvaluationResult(doc, { line: 5, character: lines[5]!.indexOf("Drawn") })).toMatchObject({
    elementId: doc.statementMap!.elementIdByStatementIndex.get(doc.statements.findIndex(s => s.name === "Drawn"))
  });
  expect(queryDslEvaluationResult(doc, { line: 6, character: "const ".length })?.owner.type).toBe("number");
});

describe("#2155 exact authored array selection", () => {
  it("selects the receiver and each belonging bracket, with exact nested child ownership", () => {
    const lines = [
      "nui 1", "const items: number[] = [2, 7]", "const slots: number[] = [1]",
      "const result: number = items[slots[0]]",
      "const count: number = items.length"
    ];
    const source = lines.join("\r\n");
    const doc = compiled(source, true);
    const text = lines[3]!;
    const query = (character: number) => queryDslEvaluationResult(doc, { line: 3, character });
    const outer = [text.indexOf("items"), text.indexOf("["), text.lastIndexOf("]")];
    const inner = [text.indexOf("slots"), text.lastIndexOf("["), text.indexOf("]")];
    // The language session exposes normalized LF offsets after CRLF input.
    const normalized = lines.join("\n");
    const start = normalized.indexOf(text);
    for (const [carets, path, expression] of [
      [outer, [], "items[slots[0]]"], [inner, [{ role: "index" }], "slots[0]"]
    ] as const) {
      for (const at of carets) {
        expect(query(at)).toMatchObject({
          selector: { mode: "ordered", targetPath: path }, expression,
          token: { from: start + at, to: start + at + (at === carets[0] ? 5 : 1) }
        });
      }
    }
    expect(query(text.lastIndexOf("0"))).toMatchObject({
      selector: { targetPath: [{ role: "index" }, { role: "index" }] }
    });
    const length = lines[4]!;
    const property = length.indexOf("length");
    expect(queryDslEvaluationResult(doc, { line: 4, character: property })).toMatchObject({
      selector: { mode: "ordered", targetPath: [] }, expression: "items.length",
      token: { from: normalized.indexOf(length) + property, to: normalized.indexOf(length) + property + 6 }
    });
    const receiver = length.indexOf("items");
    const propertyTarget = queryDslEvaluationResult(doc, { line: 4, character: property })!;
    for (const [from, width] of [[receiver, 5], [property, 6]] as const) {
      for (const character of [from, from + 2, from + width]) {
        expect(queryDslEvaluationResult(doc, { line: 4, character })).toEqual({
          ...propertyTarget, token: { from: normalized.indexOf(length) + from, to: normalized.indexOf(length) + from + width }
        });
      }
    }
    expect(queryDslEvaluationResult(doc, { line: 4, character: receiver - 2 })).toBeNull();
    expect(queryDslEvaluationResult(doc, { line: 1, character: lines[1]!.indexOf("items") })).toBeNull();
  });

  it.each([true, undefined] as const)("#2361 pairs the two length tokens without claiming unrelated carets (rolePostfix=%s)", authored => {
    const line = "const count: number = items.length + 1  // items.length";
    const lines = ["nui 1", "const items: number[] = [2, 7]", line];
    const doc = compiled(lines.join("\r\n"), authored);
    const query = (character: number) => queryDslEvaluationResult(doc, { line: 2, character });
    const receiver = line.indexOf("items");
    const property = line.indexOf("length");
    const start = lines.join("\n").indexOf(line);
    const selected = query(property)!;
    expect(selected).toMatchObject({
      selector: { mode: "ordered", targetPath: [{ role: "left" }] }, expression: "items.length",
      token: { from: start + property, to: start + property + 6 }
    });
    expect(query(receiver)).toEqual({ ...selected, token: { from: start + receiver, to: start + receiver + 5 } });
    expect(query(receiver + 5)).toEqual(query(receiver)); // exact receiver terminal
    expect(query(line.indexOf("+"))).toMatchObject({ expression: "+", selector: { targetPath: [] } });
    expect(query(line.indexOf("//") - 1)).toBeNull();
    expect(query(line.lastIndexOf("length"))).toBeNull();
  });

  it("retains an authored multiline pair, spaced receiver and numeric step trivia", () => {
    const lines = ["nui 1", "const items: number[] = [2, 7]",
      "const value: number = items [", "  1(step: 1)", "]"];
    const doc = compiled(lines.join("\r\n"), true);
    for (const [line, character] of [[2, lines[2]!.indexOf("items")], [2, lines[2]!.indexOf("[")], [4, 0]]) {
      expect(queryDslEvaluationResult(doc, { line: line!, character: character! })?.selector)
        .toMatchObject({ mode: "ordered", targetPath: [] });
    }
    // An annotated literal retains the existing protected-literal behavior.
    expect(queryDslEvaluationResult(doc, { line: 3, character: 2 })).toBeNull();
    const plain = compiled(lines.join("\r\n").replace("(step: 1)", ""), true);
    expect(queryDslEvaluationResult(plain, { line: 3, character: 2 })?.selector?.targetPath).toEqual([{ role: "index" }]);
    expect(queryDslEvaluationResult(doc, { line: 3, character: 6 })).toBeNull();
  });

  it("requires both canonical collection views and each resolved semantic target type", () => {
    const lines = ["nui 1", "const items: number[] = [2, 7]", "const value: number = items[1]",
      "const count: number = items.length"];
    const doc = compiled(lines.join("\n"), true);
    const points = [{ line: 2, character: lines[2]!.indexOf("items") },
      { line: 3, character: lines[3]!.indexOf("length") }];
    const owners = points.map(caret => queryDslEvaluationResult(doc, caret)!.owner);
    const lengthReceiver = { line: 3, character: lines[3]!.indexOf("items") };
    const namespace = doc.sourceLexicalNamespace!;
    const arrays = namespace.geometryArraySemanticAnalysis!;
    const [carrier] = arrays.genericValues;
    if (!carrier) throw new Error("missing authored collection");
    const refuse = (candidate: typeof doc) => {
      for (const caret of [...points, lengthReceiver]) expect(queryDslEvaluationResult(candidate, caret)).toBeNull();
    };
    refuse({ ...doc, sourceLexicalNamespace: { ...namespace, geometryArraySemanticAnalysis: {
      ...arrays, genericValuesByStatementIndex: new Map([[carrier.statementIndex, { ...carrier, name: "another" }]])
    } } });
    const withoutIdentity = new Map(arrays.genericValuesByStatementId);
    expect(withoutIdentity.delete(carrier.statementId)).toBe(true);
    refuse({ ...doc, sourceLexicalNamespace: { ...namespace, geometryArraySemanticAnalysis: {
      ...arrays, genericValuesByStatementId: withoutIdentity
    } } });
    const wrongId = { ...carrier, statementId: "another" };
    refuse({ ...doc, sourceLexicalNamespace: { ...namespace, geometryArraySemanticAnalysis: {
      ...arrays, genericValuesByStatementIndex: new Map([[carrier.statementIndex, wrongId]]),
      genericValuesByStatementId: new Map([[carrier.statementId, wrongId]])
    } } });
    const semantic = (doc.moduleSemanticAnalysis ?? doc.sourceSemanticAnalysis)!;
    const expressions = new Map(semantic.rootScalarExpressionsByStatementId);
    const valueType = { kind: "array", elementType: { kind: "boolean" } } as const;
    for (const { statementId } of owners) {
      const entry = expressions.get(statementId)!;
      const { expression } = entry;
      expressions.set(statementId, { ...entry, expression: { ...expression,
        references: expression.references.map(ref => ref.target?.kind === "collectionValue"
          ? { ...ref, target: { ...ref.target, valueType } } : ref),
        geometryProperties: expression.geometryProperties.map(ref => ref.target?.kind === "collectionValueLength"
          ? { ...ref, target: { ...ref.target, valueType } } : ref)
      } });
    }
    refuse({ ...doc, moduleSemanticAnalysis: { ...semantic, rootScalarExpressionsByStatementId: expressions } });
  });

  it("refuses truncated, overlapping, synthetic, or cross-paired index roots at all entry points", () => {
    const lines = ["nui 1", "const items: number[] = [2, 7]", "const slots: number[] = [1, 0]",
      "const value: number = items[0 + slots[1]] + items[0]"];
    const doc = compiled(lines.join("\n"), true);
    const text = lines[3]!;
    const name = text.indexOf("items");
    const carets = [name, text.indexOf("["), text.indexOf("]]") + 1, text.lastIndexOf("]")];
    const query = (candidate: typeof doc, character: number) => queryDslEvaluationResult(candidate, { line: 3, character });
    for (const caret of carets) expect(query(doc, caret)).not.toBeNull();
    // Terminal after the outer closing bracket belongs to that exact pair.
    expect(query(doc, text.indexOf("]]") + 2)?.expression).toBe("items[0 + slots[1]]");
    const versions = doc.bindingVersions!;
    const version = versions.versionsById.get(query(doc, name)!.owner.versionId)!;
    const root = version.initializer;
    if (root?.kind !== "binary" || root.left.kind !== "collectionIndex" ||
        root.right.kind !== "collectionIndex" || root.left.index.kind !== "binary" ||
        root.left.index.right.kind !== "collectionIndex") throw new Error("no exact nested array fixture");
    const outer = root.left, index = root.left.index, inner = root.left.index.right;
    for (const next of [
      { ...outer, index: inner },
      { ...outer, index: { ...index, span: outer.span } },
      { ...outer, index: { kind: "numberLiteral" as const, value: 0, type: { kind: "number" as const },
        span: index.span } },
      { ...outer, index: { kind: "numberLiteral" as const, value: 0, type: { kind: "number" as const },
        span: { start: index.span.start, end: index.span.start } } },
      { ...outer, span: { ...outer.span, end: inner.span.end } },
      { ...outer, span: root.span },
      { ...outer, nameSpan: { ...outer.nameSpan, end: outer.nameSpan.end + 1 } }
    ]) {
      const candidate = { ...doc, bindingVersions: { ...versions, versionsById: new Map([
        ...versions.versionsById, [version.id, { ...version, initializer: { ...root, left: next } }]
      ]) } };
      for (const caret of carets) expect(query(candidate, caret)).toBeNull();
    }
  });

  it("rejects a supplied collection leaf even when the caret selects a retained condition sibling", () => {
    const text = "if (2 > 1) {";
    const doc = compiled(["nui 1", text, "  point Guide = coordinate(x: 1, y: 0)", "}"].join("\n"), true);
    const caret = { line: 1, character: text.indexOf("1") };
    expect(queryDslConditionEvaluationResult(doc, caret)?.expression).toBe("1");
    const conditions = doc.conditionalGroupConditions!;
    const [entry] = conditions;
    if (!entry) throw new Error("missing compiled condition");
    const [key, root] = entry;
    if (root.kind !== "binary") throw new Error("missing condition operands");
    const span = root.left.span;
    const leaf = { kind: "geometryProperty", elementName: "items", elementId: null, property: "length",
      collectionValueId: "items", collectionLength: 2, targetSourceOrder: 0, span, elementNameSpan: span,
      propertySpan: span, type: { kind: "number" } } as const;
    expect(queryDslConditionEvaluationResult({ ...doc, conditionalGroupConditions: new Map([
      ...conditions, [key, { ...root, left: leaf }]
    ]) }, caret)).toBeNull();
  });

  it("does not invent an index selection in trivia, collection declarations or unsupported conditions", () => {
    const source = [
      "nui 1", "const items: number[] = [2, 7]",
      "const result: number = items[   0 + 1   ] // items"
    ];
    const doc = compiled(source.join("\n"), true);
    const read = source[2]!;
    expect(queryDslEvaluationResult(doc, { line: 2, character: read.indexOf("[") + 3 })).toBeNull();
    expect(queryDslEvaluationResult(doc, { line: 2, character: read.lastIndexOf("items") })).toBeNull();
    expect(queryDslEvaluationResult(doc, { line: 1, character: source[1]!.indexOf("items") })).toBeNull();
    const condition = compileFreshCanonicalText([
      ...source, "if (items[0] > 1) {", "  point Guide = coordinate(x: 1, y: 0)", "}"
    ].join("\n"), true);
    expect(condition.status).toBe("fatal");
    expect(condition.diagnostics).toContainEqual(expect.objectContaining({ line: 4, code: "geometry-property-invalid" }));
  });
});

describe("#2167 imported-root scalar result selection", () => {
  it("uses actual saved-import graph compilation for root and ordinary-group primitive selections", async () => {
    const lines = [
      "nui 1",
      'import "./library.nui" as lib',
      "const Width: number = 7 + 5",
      "const Flag: boolean = false",
      'const Text: string = "cotton"',
      "namespace Details {",
      "  const Depth: number = Width + 1",
      "}",
      "instance Marker = lib::Mark()",
      "point Local = coordinate(x: 0, y: 0)"
    ];
    const source = lines.join("\n");
    const root = { kind: "root-current" as const, normalizedSource: source, sourceRevision: 5,
      documentId: documentIdFromHost("file:///inspection/main.nui") };
    const graph = await buildMultiDocumentImportGraph({
      root, declarationContributors: [moduleDeclarationContributor],
      loader: { loadSavedDependency: async (_importer, path) => path === "./library.nui"
        ? { status: "loaded", snapshot: { kind: "dependency-saved",
          documentId: documentIdFromHost("file:///inspection/library.nui"),
          savedSourceFingerprint: savedSourceFingerprintFromHost("inspection-saved-fixture"),
          normalizedSource: "nui 1\nexport module Mark() {\n  point Anchor = coordinate(x: 1, y: 2)\n}\n" } }
        : { status: "failed", reason: "missing" } }
    });
    const artifact = graph.nodes.get(root.documentId)!.artifact;
    const context = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph));
    expect(context.valid).toBe(true);
    const artifactCompiled = compileDslDocument(source, { preparsed: artifact.parsed,
      assignedStatementIds: artifact.statementIdByStatementIndex, sourceRevision: root.sourceRevision,
      moduleRuntimeContext: context });
    expect(artifactCompiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    expect(artifactCompiled.document).not.toBeNull();
    const at = (line: number, lexeme: string, shift = 0) =>
      queryDslEvaluationResult(artifactCompiled, { line, character: lines[line]!.indexOf(lexeme) + shift });
    expect(at(2, "Width")).toMatchObject({ expression: "7 + 5", owner: { type: "number" } });
    expect(at(2, "Width", 3)).toEqual(at(2, "Width"));
    expect(at(2, "Width", 5)).toEqual(at(2, "Width"));
    expect(at(2, "Width", 6)).toBeNull();
    expect(at(3, "Flag")).toMatchObject({ expression: "false", owner: { type: "boolean" } });
    expect(at(4, "Text")).toMatchObject({ expression: '"cotton"', owner: { type: "string" } });
    expect(at(6, "Width", 3)).toMatchObject({ expression: "Width", selector: { targetPath: [{ role: "left" }] } });
    expect(at(8, "Mark")).toBeNull();
    expect(at(9, "Local")).toBeNull();
  });
});

describe("Source const result query", () => {
  it("uses exact authored ranges for a declaration and a direct reference in a CRLF source", () => {
    const doc = compiled("nui 1\r\nconst width: number = 10 + 5\r\nconst copy: number = width // width");
    const declaration = queryDslEvaluationResult(doc, { line: 1, character: 7 });
    const ref = queryDslEvaluationResult(doc, { line: 2, character: 22 });
    expect(declaration).toMatchObject({ expression: "10 + 5", token: { from: 12, to: 17 } });
    expect(ref).toMatchObject({ expression: "width", reference: declaration?.owner });
    expect(ref?.owner).not.toEqual(declaration?.owner);
    expect(queryDslEvaluationResult(doc, { line: 1, character: 11 })).toEqual(declaration);
    expect(queryDslEvaluationResult(doc, { line: 1, character: 12 })).toBeNull();
    expect(queryDslEvaluationResult(doc, { line: 2, character: 30 })).toBeNull();
    expect(queryDslEvaluationResult(doc, { line: 2, character: 100 })).toBeNull();
  });

  it("uses the inner binding identity and identifies the selected arithmetic operand", () => {
    const doc = compiled("nui 1\nconst width: number = 5\nnamespace G {\n  const width: number = 7\n  const copy: number = width\n  const sum: number = width + 1\n}");
    const outer = queryDslEvaluationResult(doc, { line: 1, character: 7 });
    const inner = queryDslEvaluationResult(doc, { line: 3, character: 9 });
    const ref = queryDslEvaluationResult(doc, { line: 4, character: 24 });
    expect(inner?.owner).not.toEqual(outer?.owner);
    expect(ref?.reference).toEqual(inner?.owner);
    expect(queryDslEvaluationResult(doc, { line: 5, character: 23 })?.selector?.targetPath).toEqual([{ role: "left" }]);
    expect(queryDslEvaluationResult(doc, { line: 5, character: 27 })?.selector?.targetPath).toEqual([{ role: "left" }]);
  });

  it("requires both owner and target runtime proof and refuses stale ordered history", () => {
    const doc = compiled("nui 1\nconst width: number = 0\nconst copy: number = width");
    const target = queryDslEvaluationResult(doc, { line: 2, character: 22 })!;
    expect(target.reference).toBeDefined();
    const { owner, reference } = target;
    const zero = { status: "ok", type: { kind: "number" }, value: { kind: "number", value: 0 } } as const;
    const map = new Map([[reference!.bindingId, zero]]);
    expect(readDslEvaluationResult(target, { computedScalarBindings: map })).toBeNull();
    map.set(owner.bindingId, zero);
    expect(readDslEvaluationResult(target, { computedScalarBindings: map })).toEqual(zero.value);
    const ordered = { ...target, requiresExecutionOrdering: true };
    expect(readDslEvaluationResult(ordered, { computedScalarBindings: map })).toBeNull();
    const history = new Map([owner, reference!].map((proof) => [proof.versionId, {
      ...proof, status: "executed", evaluation: zero
    }]));
    expect(readDslEvaluationResult(ordered, { computedScalarBindings: map, computedScalarBindingVersions: history })).toEqual(zero.value);
    history.set(owner.versionId, { ...history.get(owner.versionId)!, statementId: "stale" });
    expect(readDslEvaluationResult(ordered, { computedScalarBindings: map, computedScalarBindingVersions: history })).toBeNull();
  });
});

it("keeps lookup bounded to logarithmic indexes and the selected statement", () => {
  const source = ["nui 1", ...Array.from({ length: 1536 }, (_, i) => `const s${i}: number = 1`),
    "const target: number = s1535"].join("\n");
  const doc = compiled(source);
  let accesses = 0;
  const indexed = <T,>(rows: T[]) => new Proxy(rows, {
    get(target, prop, receiver) {
      if (typeof prop === "string" && /^\d+$/.test(prop)) accesses++;
      return Reflect.get(target, prop, receiver);
    }
  });
  const instrumented = {
    ...doc, statements: indexed(doc.statements), spans: {
      ...doc.spans, sourceMap: {
        ...doc.spans.sourceMap,
        statements: indexed([...doc.spans.sourceMap.statements])
      }
    }
  };
  expect(queryDslEvaluationResult(instrumented, { line: 1537, character: 25 })).toMatchObject({
    expression: "s1535"
  });
  expect(accesses).toBeLessThan(50);
});

it("accepts an exact UTF-16 multiline declaration, but refuses a duplicate declaration at the same source range", () => {
  const lines = [
    "nui 1",
    "const width: number = (",
    "  10 + 5",
    ")",
    '// emoji offsets 😀',
    "const copy: number = width",
    "line Line = segment(start: (0, 0), end: (2, 0))",
    "extract Edge(source: Line, parts: [all: start..end])"
  ];
  const doc = compiled(lines.join("\r\n"));
  expect(doc.statements.map(x => x.documentRange.from)).toEqual(
    [...doc.statements].map(x => x.documentRange.from).sort((a, b) => a - b)
  );
  const width = queryDslEvaluationResult(doc, { line: 1, character: 7 });
  expect(width?.expression).toBe("( 10 + 5 )");
  expect(queryDslEvaluationResult(doc, { line: 2, character: 2 })?.selector?.targetPath).toEqual([
    { role: "expression" }, { role: "left" }
  ]);
  expect(queryDslEvaluationResult(doc, { line: 2, character: 1 })).toBeNull();
  expect(queryDslEvaluationResult(doc, { line: 4, character: 17 })).toBeNull();
  const ref = queryDslEvaluationResult(doc, { line: 5, character: 22 });
  expect(ref?.reference).toEqual(width?.owner);
  expect(doc.spans.sourceMap.source.slice(ref?.token.from, ref?.token.to)).toBe("width");
  const index = doc.statements.findIndex(x => x.name === "copy");
  const collision = [...doc.statements];
  collision.splice(index + 1, 0, { ...collision[index]!, name: "synthetic" });
  expect(queryDslEvaluationResult({ ...doc, statements: collision }, { line: 5, character: 22 })).toBeNull();
});

it("#1939 projects only authored initializer tokens onto typed node paths", () => {
  const line = "const result: number = abs(a - b)";
  const doc = compiled(["nui 1", "const a: number = 100", "const b: number = 125", line].join("\n"));
  const at = (character: number) => queryDslEvaluationResult(doc, { line: 3, character });
  expect(at(7)?.selector).toBeUndefined();
  expect(at(line.indexOf("abs"))?.selector).toMatchObject({
    targetPath: [], rootSpan: { start: 23, end: 33 }, targetSpan: { start: 23, end: 33 }
  });
  expect(at(line.indexOf("-"))?.selector).toMatchObject({
    targetPath: [{ role: "argument", index: 0 }], targetSpan: { start: 27, end: 32 }
  });
  expect(at(line.indexOf("(a") + 1)?.selector).toMatchObject({
    targetPath: [{ role: "argument", index: 0 }, { role: "left" }], targetSpan: { start: 27, end: 28 }
  });
  // Call delimiters are not independent targets; the preceding call name
  // or argument is still exactly at its terminal boundary.
  expect(at(line.indexOf("("))?.selector?.targetPath).toEqual([]);
  expect(at(line.indexOf(")"))?.selector?.targetPath).toEqual([{ role: "argument", index: 0 }, { role: "right" }]);
  expect(at(line.indexOf("-") - 1)?.selector?.targetPath).toEqual([
    { role: "argument", index: 0 }, { role: "left" }
  ]);
});

it("#1939 distinguishes nested group boundaries and canonical word operators", () => {
  const line = "const result: boolean = not ((false or true))";
  const doc = compiled("nui 1\n" + line);
  const at = (character: number) => queryDslEvaluationResult(doc, { line: 1, character })?.selector?.targetPath;
  const outer = line.indexOf("(");
  expect(at(line.indexOf("not"))).toEqual([]);
  expect(at(outer)).toEqual([{ role: "operand" }]);
  expect(at(line.length - 1)).toEqual([{ role: "operand" }]);
  expect(at(outer + 1)).toEqual([{ role: "operand" }, { role: "expression" }]);
  expect(at(line.indexOf(" or ") + 2)).toEqual([
    { role: "operand" }, { role: "expression" }, { role: "expression" }
  ]);
});

it("#1939 authored rows agree with canonical physical-span projection across CRLF continuations", () => {
  const source = [
    "nui 1", "const a: number = 100", "const b: number = 125",
    "const result: number = abs(", "    a - // unrelated comment", "    b", ")"
  ].join("\r\n");
  const doc = compiled(source);
  const target = queryDslEvaluationResult(doc, { line: 3, character: 23 })!;
  const logical = target.authored!.logical;
  const token = logical.logicalText.indexOf("a - b");
  const root = { kind: "number", value: 25 } as const;
  const number = (value: number) => ({ kind: "number", value } as const);
  const result: ScalarInspectionResult = {
    status: "ok", selector: target.selector!, ownerRoot: root, nodes: [
      { path: [], span: { start: 23, end: logical.logicalText.length }, value: root },
      { path: [{ role: "argument", index: 0 }], span: { start: token, end: token + 5 }, value: number(-25) },
      { path: [{ role: "argument", index: 0 }, { role: "left" }], span: { start: token, end: token + 1 }, value: number(100) },
      { path: [{ role: "argument", index: 0 }, { role: "right" }], span: { start: token + 4, end: token + 5 }, value: number(125) }
    ]
  };
  const map = doc.spans.sourceMap;
  const independentlyProjected = result.nodes.map(row => ({
    expression: physicalSpanForLogicalRange(map, logical, row.span)!.segments
      .map(segment => map.source.slice(segment.from, segment.to)).join(" "),
    value: row.value
  }));
  expect(independentlyProjected.map(row => row.expression)).toEqual(["abs( a - b )", "a - b", "a", "b"]);
  expect(readDslScalarInspectionRows(doc, target, result, root)).toEqual(independentlyProjected);
});

it("#1939 retains the exact segment limit for authored row projection", () => {
  const doc = compiled('nui 1\nconst result: string = "x"');
  const target = queryDslEvaluationResult(doc, { line: 1, character: 23 })!;
  const segmentCase = (count: number, value: string) => {
    const original = target.authored!.logical;
    const node = target.authored!.node;
    const rootSpan = { start: 0, end: 3 };
    const source = ['"x"', ...Array<string>(count - 1).fill("x")].join(" ");
    const logical = { ...original, logicalText: source, range: { ...original.range, from: 0, to: source.length }, segments: [
      { from: 0, to: 3 }, ...Array.from({ length: count - 1 }, (_, index) => ({ from: 4 + index * 2, to: 5 + index * 2 }))
    ] };
    const authored = { logical, node: { ...node, span: rootSpan } };
    const selector = { ...target.selector!, rootSpan, targetSpan: rootSpan };
    const altered = { ...doc, spans: { ...doc.spans, sourceMap: { ...doc.spans.sourceMap, source } } };
    const root = { kind: "string", value } as const;
    return readDslScalarInspectionRows(altered, { ...target, authored, selector }, {
      selector, status: "ok", ownerRoot: root, nodes: [{ path: [], span: rootSpan, value: root }]
    }, root);
  };
  expect(segmentCase(20_000, "x")).toEqual([{ expression: '"x"', value: { kind: "string", value: "x" } }]);
  expect(segmentCase(20_001, "x")).toBeNull();
});

describe("#2141 exact caret boundaries for evaluation targets", () => {
  it("selects the declaration at its terminal position and the literal at EOF", () => {
    const line = "const width: number = 12";
    const doc = compiled("nui 1\n" + line);
    const at = (character: number) => queryDslEvaluationResult(doc, { line: 1, character });
    expect(at(line.indexOf(":"))).toEqual(at(line.indexOf("width")));
    expect(at(line.length)).toEqual(at(line.indexOf("12")));
    expect(at(line.length + 1)).toBeNull();
  });

  it("prefers a supported adjacent operator or group boundary, but does not cross a space", () => {
    const line = "const result: number = (10+2)  // comment";
    const doc = compiled("nui 1\n" + line);
    const path = (character: number) => queryDslEvaluationResult(doc, { line: 1, character })?.selector?.targetPath;
    expect(path(line.indexOf("+"))).toEqual([{ role: "expression" }]);
    expect(path(line.indexOf(")"))).toEqual([]);
    expect(path(line.indexOf(")") + 1)).toEqual([]);
    expect(path(line.indexOf(")") + 2)).toBeUndefined();
    expect(path(line.indexOf("//"))).toBeUndefined();
  });
});

it("#2141 leaves numeric metadata protected rather than selecting an adjacent literal", () => {
  const line = "const width: number = 12(step: 1)";
  const doc = compiled("nui 1\n" + line);
  const at = (character: number) => queryDslEvaluationResult(doc, { line: 1, character });
  const plain = compiled("nui 1\n" + line.slice(0, line.indexOf("(")));
  expect(queryDslEvaluationResult(plain, { line: 1, character: line.indexOf("12") })?.expression).toBe("12");
  // The annotated literal is not a currently proven inspection node.
  expect(at(line.indexOf("12"))).toBeNull();
  expect(at(line.indexOf("("))).toBeNull();
  expect(at(line.indexOf("step"))).toBeNull();
  expect(at(line.length)).toBeNull();
});

it("#2149 selects a geometry callee and property token, not their geometry receivers", () => {
  const lines = [
    "nui 1",
    "namespace G {",
    "  point A = coordinate(x: 0, y: 0)",
    "  point B = coordinate(x: 3, y: 4)",
    "  const answer: number = distance(A, B) + B#x",
    "}"
  ];
  const source = lines.join("\r\n");
  const doc = compiled(source, true);
  const line = lines[4]!;
  const at = (character: number) => queryDslEvaluationResult(doc, { line: 4, character });
  const callee = at(line.indexOf("distance") + 2);
  const property = at(line.lastIndexOf("x"));
  expect(callee?.selector?.targetPath).toEqual([{ role: "left" }]);
  expect(doc.spans.sourceMap.source.slice(callee?.token.from, callee?.token.to)).toBe("distance");
  expect(property?.selector?.targetPath).toEqual([{ role: "right" }]);
  expect(doc.spans.sourceMap.source.slice(property?.token.from, property?.token.to)).toBe("x");
  expect(at(line.indexOf("(A") + 1)).toBeNull();
  expect(at(line.lastIndexOf("B#"))).toBeNull();
});

it("#2153 keeps geometry-only tokens opaque when admitting the existing call and its retained index", () => {
  const lines = [
    "nui 1",
    "point Base = coordinate(x: 0, y: 0)",
    "const Points: point[] = [(1, 0), (2, 0)]",
    "const result: number = distance(Points[0], Base)"
  ];
  const doc = compiled(lines.join("\n"));
  const owner = queryDslEvaluationResult(doc, { line: 3, character: 7 });
  expect(owner).not.toBeNull();
  const version = doc.bindingVersions!.versionsById.get(owner!.owner.versionId);
  expect(version?.kind === "declare" && version.initializer?.type?.kind).toBe("number");
  const at = (text: string, offset = 0) => queryDslEvaluationResult(doc, {
    line: 3, character: lines[3]!.indexOf(text) + offset,
  });
  expect(at("distance")?.selector?.targetPath).toEqual([]);
  expect(at("Points")).toBeNull();
  expect(at("[0]")).toBeNull();
  expect(at("[0]", 1)?.selector?.targetPath).toEqual([{ role: "geometryArgumentIndex", index: 0 }]);
  expect(at("Base")).toBeNull();
});

it("#2148 finds the selected authored typed coordinate subtree without using normalized spelling", () => {
  const point = "  point P = coordinate(x: n + 3, y: n * 4)";
  const source = ["nui 1", "const n: number = 2", "namespace G {", point, "}"].join("\n");
  const doc = compiled(source);
  const caret = (character: number) => queryDslDrawableNumericEvaluationResult(doc, { line: 3, character });
  const x = point.indexOf("n + 3");
  const y = point.indexOf("n * 4");
  const index = doc.statements.findIndex(statement => statement.name === "P");
  const elementId = doc.statementMap!.elementIdByStatementIndex.get(index);
  expect(elementId).toBeDefined();
  expect(doc.numericBindings?.size).toBeGreaterThanOrEqual(2);
  expect(caret(x + 2)?.selector).toEqual({
    ownerKind: "drawableNumeric", mode: "ordinary", elementId, parameterKey: "x",
    rootSpan: { start: 0, end: 5 }, targetSpan: { start: 0, end: 5 }, targetPath: []
  });
  expect(caret(x)?.selector.targetPath).toEqual([{ role: "left" }]);
  expect(caret(x + 1)?.selector.targetPath).toEqual([{ role: "left" }]);
  expect(caret(y + 4)?.selector).toMatchObject({
    elementId, parameterKey: "y", rootSpan: { start: 0, end: 5 },
    targetSpan: { start: 4, end: 5 }, targetPath: [{ role: "right" }]
  });
  expect(caret(y + 4)?.expression).toBe("4");
  const key = point.indexOf("x:");
  expect(caret(key)?.selector).toEqual(caret(x + 2)?.selector);
  expect(caret(key + 1)?.selector).toEqual(caret(x + 2)?.selector);
  expect(caret(key + 2)).toBeNull();
});

it("#2148 does not treat literal-only coordinates or generated template parameters as typed authored slots", () => {
  const doc = compiled("nui 1\nconst n: number = 2\npoint A = coordinate(x: 3, y: 4)\nfor i in range(min: 0, max: 1, step: 1) {\n  point B = coordinate(x: n + 3, y: 4)\n}");
  const at = (line: number, text: string) =>
    queryDslDrawableNumericEvaluationResult(doc, { line, character: doc.spans.sourceMap.source.split("\n")[line]!.indexOf(text) });
  expect(at(2, "3")).toBeNull();
  expect(at(4, "n + 3")).toBeNull();
  expect(at(4, "x:")).toBeNull();
});

it("#2148 projects CRLF multiline physical spans and excludes non-argument text", () => {
  const lines = [
    "nui 1", "// 日本語 and unicode 🧵", "const n: number = 2", "namespace G {",
    "  point P = coordinate(",
    "    x: n + 3,",
    "    y: n * 4",
    "  )",
    "}"
  ];
  const doc = compiled(lines.join("\r\n"));
  const at = (line: number, token: string, offset = 0) =>
    queryDslDrawableNumericEvaluationResult(doc, { line, character: lines[line]!.indexOf(token) + offset });
  for (const [line, token, parameterKey] of [[5, "3", "x"], [6, "4", "y"]] as const) {
    const start = lines[line]!.indexOf(token);
    const found = at(line, token);
    const physicalStart = lines.slice(0, line).join("\n").length + 1 + start;
    expect(found?.token).toEqual({ from: physicalStart, to: physicalStart + 1 });
    expect(found?.selector).toMatchObject({ parameterKey, targetPath: [{ role: "right" }] });
    expect(found?.expression).toBe(token);
    expect(at(line, token, 1)?.selector).toEqual(found?.selector);
  }
  expect(at(1, "日本語")).toBeNull();
  expect(at(3, "G")).toBeNull();
  expect(at(4, "coordinate")).toBeNull();
  expect(at(5, "x:")?.selector).toEqual(at(5, "+")?.selector);
  expect(at(6, "y:")?.selector).toEqual(at(6, "*")?.selector);
  expect(at(7, ")")).toBeNull();
});

it("#2148 refuses two authored owners covering the same logical coordinate statement", () => {
  const lines = ["nui 1", "const n: number = 2", "point P = coordinate(x: n + 3, y: n * 4)"];
  const doc = compiled(lines.join("\n"));
  const caret = { line: 2, character: lines[2]!.indexOf("+") };
  expect(queryDslDrawableNumericEvaluationResult(doc, caret)?.selector.parameterKey).toBe("x");
  const owner = doc.statements.find(statement => statement.kind === "element" && statement.name === "P")!;
  // Isolate ambiguity at the logical-owner boundary, leaving the real compiler's slot and source proof intact.
  const ambiguous = { ...doc, statements: [...doc.statements, owner] };
  expect(queryDslDrawableNumericEvaluationResult(ambiguous, caret)).toBeNull();
});

it("#2148 never projects typed coordinate literal metadata onto an inspection node", () => {
  const metadata = "(step: 0.5, min: 1, max: 9)";
  const prefix = "nui 1\nconst n: number = 2\n";
  const line = `point P = coordinate(x: n + 3${metadata}, y: n * 4)`;
  const session = createNuiLanguageSession(prefix + line);
  expect(session.diagnostics().filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  const doc = session.runtimeEvaluationSnapshot()!.compiled;
  const sourceIndex = doc.statements.findIndex(statement => statement.kind === "element" && statement.name === "P");
  const id = doc.statementMap!.elementIdByStatementIndex.get(sourceIndex);
  const x = [...doc.numericBindings!.values()].find(binding => binding.parameterKey === "x");
  expect(id).toBeDefined();
  expect(x).toMatchObject({ expression: "n + 3", typedExpression: { kind: "binary", type: { kind: "number" } } });

  const at = (character: number) => queryDslDrawableNumericEvaluationResult(doc, { line: 2, character });
  const reference = line.indexOf("n +");
  const yLiteral = line.lastIndexOf("4");
  expect(at(reference)).toMatchObject({
    expression: "n", token: { from: prefix.length + reference, to: prefix.length + reference + 1 },
    selector: { elementId: id, parameterKey: "x", targetPath: [{ role: "left" }] }
  });
  expect(at(yLiteral)).toMatchObject({
    expression: "4", selector: { elementId: id, parameterKey: "y", targetPath: [{ role: "right" }] }
  });

  const suffix = line.indexOf(metadata);
  // Cover the annotated literal start, opening/closing delimiters, every key
  // and value, and the terminal boundary before the next coordinate argument.
  for (let column = suffix - 1; column <= suffix + metadata.length; column++) {
    expect(at(column), `column ${column} (${line[column]})`).toBeNull();
  }
  const plain = compiled(prefix + line.replace(metadata, ""));
  expect(queryDslDrawableNumericEvaluationResult(plain, { line: 2, character: suffix - 1 })).toMatchObject({
    expression: "3", selector: { parameterKey: "x", targetPath: [{ role: "right" }] }
  });
});

it.each(["3", "-2.5", "0", "+3", "1e2"])("#2148 proves the actual plain coordinate token %s without fabricating a typed AST", spelling => {
  const line = `  x: ${spelling},`;
  const lines = ["nui 1", "namespace G {", "  point P = coordinate(", line, "  y: 4", "  )", "}"];
  const doc = compiled(lines.join("\r\n"));
  const at = (character: number) => queryDslDrawableNumericLiteralEvaluationResult(doc, { line: 3, character });
  const offset = line.indexOf(spelling);
  const physical = lines.slice(0, 3).join("\n").length + 1 + offset;
  const target = at(offset)!;
  expect(target).toMatchObject({
    token: { from: physical, to: physical + spelling.length }, expression: spelling,
    selector: { ownerKind: "drawableNumericLiteral", mode: "ordinary", parameterKey: "x",
      rootSpan: { start: 0, end: spelling.length }, targetSpan: { start: 0, end: spelling.length }, targetPath: [] }
  });
  expect(at(offset + spelling.length)).toEqual(target);
  expect(at(offset - 1)).toBeNull();
  const value = { kind: "number", value: 17 } as const;
  const result: ScalarInspectionResult = { status: "ok", selector: target.selector, ownerRoot: value,
    nodes: [{ path: [], span: target.selector.rootSpan, value }] };
  // The row uses the evaluator value, not a parse of the token spelling.
  expect(readDslDrawableNumericLiteralInspectionRows(doc, target, result)).toEqual([{ expression: spelling, value }]);
  expect(readDslDrawableNumericLiteralInspectionRows(doc, target, {
    ...result, selector: { ...target.selector, parameterKey: "y" as const }
  })).toBeNull();
});

it.each(["3(step: 0.5, min: 0, max: 9)", "(3)", "3 + 4", "n + 3"])(
  "#2148 ordinary literal proof rejects metadata or a nonliteral argument: %s", x => {
    const line = `point P = coordinate(x: ${x}, y: 4)`;
    const doc = compiled("nui 1\nconst n: number = 2\n" + line);
    const start = line.indexOf(x);
    for (let character = start; character <= start + x.length; character++) {
      expect(queryDslDrawableNumericLiteralEvaluationResult(doc, { line: 2, character })).toBeNull();
    }
    expect(queryDslDrawableNumericLiteralEvaluationResult(doc, { line: 2, character: line.lastIndexOf("4") })
      ?.selector.parameterKey).toBe("y");
  }
);

it("#2148 literal inspection excludes generated coordinate and never invents a default slot", () => {
  const lines = [
    "nui 1", "for i in range(min: 0, max: 1, step: 1) {",
    "  point P = coordinate(x: 3, y: 4)", "}"
  ];
  const doc = compiled(lines.join("\n"));
  expect(queryDslDrawableNumericLiteralEvaluationResult(doc, { line: 2, character: lines[2]!.indexOf("x:") }))
    .toBeNull();
  expect(queryDslDrawableNumericLiteralEvaluationResult(doc, { line: 2, character: lines[2]!.indexOf("3") }))
    .toBeNull();
  expect(queryDslDrawableNumericLiteralEvaluationResult(doc, { line: 2, character: lines[2]!.indexOf("coordinate") }))
    .toBeNull();
});

it("#2148 binds flat typed parameters to canonical keys and only the active between mode", () => {
  const lines = [
    "nui 1", "const n: number = 2", "namespace G {",
    "  point A = coordinate(x: 0, y: 0)", "  point B = coordinate(x: 10, y: 0)",
    "  point P = polar(from: A,", "    angle: n * 45, distance: n + 3)",
    "  point Q = between(start: A, end: B, ratio: n / 4)",
    "  point R = between(start: A, end: B, distance: n + 3)",
    '  text L = label(text: "probe", anchor: A, size: n * 3, angleDeg: n * 15)', "}"
  ];
  const doc = compiled(lines.join("\r\n"));
  const at = (line: number, text: string) =>
    queryDslDrawableNumericEvaluationResult(doc, { line, character: lines[line]!.indexOf(text) });
  for (const [line, label, terminal, key, owner, expression, operator] of [
    [6, "angle:", "45", "angleDeg", "P", "n * 45", "*"],
    [6, "distance:", "3)", "distance", "P", "n + 3", "+"],
    [7, "ratio:", "4)", "ratio", "Q", "n / 4", "/"],
    [8, "distance:", "3)", "distance", "R", "n + 3", "+"],
    [9, "size:", "3,", "fontSize", "L", "n * 3", "*"],
    [9, "angleDeg:", "15", "angleDeg", "L", "n * 15", "*"]
  ] as const) {
    const from = lines[line]!.indexOf(label);
    const keyTarget = at(line, label)!;
    const statementIndex = doc.statements.findIndex(statement => statement.kind === "element" && statement.name === owner);
    const elementId = doc.statementMap!.elementIdByStatementIndex.get(statementIndex);
    expect(elementId).toBeDefined();
    const span = { start: 0, end: expression.length };
    expect(keyTarget.selector).toEqual({
      ownerKind: "drawableNumeric", mode: "ordinary", parameterKey: key, elementId,
      rootSpan: span, targetSpan: span, targetPath: []
    });
    expect(keyTarget.expression).toBe(expression);
    const operatorPosition = lines[line]!.indexOf(expression, from) + expression.indexOf(operator);
    expect(queryDslDrawableNumericEvaluationResult(doc, { line, character: operatorPosition })?.selector)
      .toEqual(keyTarget.selector);
    expect(doc.spans.sourceMap.source.slice(keyTarget.token.from, keyTarget.token.to)).toBe(label.slice(0, -1));
    const query = (character: number) => queryDslDrawableNumericEvaluationResult(doc, { line, character });
    expect(query(from + 1)).toEqual(keyTarget);
    expect(query(from + label.length - 1)).toEqual(keyTarget);
    expect(query(from + label.length)).toBeNull();
    const matched = at(line, terminal)!;
    expect(matched.selector).toMatchObject({ ownerKind: "drawableNumeric", parameterKey: key, targetPath: [{ role: "right" }] });
    expect(doc.spans.sourceMap.source.slice(matched.token.from, matched.token.to)).toBe(terminal.replace(/[),]$/, ""));
  }
  expect(at(5, "from:")).toBeNull();
  expect(at(9, "probe")).toBeNull();
  const metadataLine = "point P = polar(from: A, angle: n * 45(step: 5), distance: n + 3)";
  const metadata = compiled(["nui 1", "const n: number = 2", "point A = coordinate(x: 0, y: 0)", metadataLine].join("\n"));
  expect(queryDslDrawableNumericEvaluationResult(metadata, { line: 3, character: metadataLine.indexOf("step") })).toBeNull();
});

it("#2148 selects only exact authored geometry property and callee tokens in flat numeric arguments", () => {
  const lines = ["nui 1", "// 🧵", "const offset: number = 2", "namespace G {",
    "  point A = coordinate(x: 0, y: 0)", "  point B = coordinate(x: 3, y: 4)",
    "  line AB = segment(start: A, end: B)", "  point C = coordinate(",
    "    x: offset + AB#length,", "    y: offset + distance(AB#start, B)", "  )", "}"];
  const doc = compiled(lines.join("\r\n"), true);
  const at = (line: number, token: string, add = 0) => queryDslDrawableNumericEvaluationResult(doc, {
    line, character: lines[line]!.indexOf(token) + add
  });
  const property = at(8, "length")!;
  const call = at(9, "distance")!;
  expect(property.selector).toMatchObject({ ownerKind: "drawableNumeric", parameterKey: "x", targetPath: [{ role: "right" }] });
  expect(call.selector).toMatchObject({ ownerKind: "drawableNumeric", parameterKey: "y", targetPath: [{ role: "right" }] });
  expect(doc.spans.sourceMap.source.slice(property.token.from, property.token.to)).toBe("length");
  expect(doc.spans.sourceMap.source.slice(call.token.from, call.token.to)).toBe("distance");
  expect(at(8, "AB")).toBeNull();
  expect(at(9, "AB#start")).toBeNull();
  expect(at(9, "B)", 0)).toBeNull();
  expect(isCurrentDrawableNumericInspectionSelector(doc, property.selector)).toBe(true);
  expect(isCurrentDrawableNumericInspectionSelector(doc, {
    ...property.selector, targetSpan: { start: property.selector.targetSpan.start + 1, end: property.selector.targetSpan.end }
  })).toBe(false);
});

it("#2148 leaves immutable and same-document Module export operands out of typed drawable inspection", () => {
  const lines = ["nui 1", "const Imm: point = coordinate(x: 3, y: 4)", "module M() {",
    "  point P = coordinate(x: 3, y: 4)", "  export { P: P }", "}", "instance Use = M()",
    "point A = coordinate(x: 3, y: 4)", "point C = coordinate(x: Imm#x, y: Use.P#y)",
    "point D = coordinate(x: A#x, y: A#y)"];
  const doc = compiled(lines.join("\n"), true);
  for (const key of ["x:", "y:"]) {
    expect(queryDslDrawableNumericEvaluationResult(doc, { line: 8, character: lines[8]!.indexOf(key) })).toBeNull();
  }
  for (const token of ["Imm#x", "Use.P#y"]) {
    expect(queryDslDrawableNumericEvaluationResult(doc, {
      line: 8, character: lines[8]!.indexOf(token) + token.length - 1
    })).toBeNull();
  }
  expect(queryDslDrawableNumericEvaluationResult(doc, {
    line: 9, character: lines[9]!.indexOf("A#x") + 2
  })?.selector.parameterKey).toBe("x");
});

it("#2148 proves plain literal spelling for all audited flat keys without inventing a typed carrier", () => {
  const lines = ["nui 1", "namespace G {",
    "  point A = coordinate(x: 0, y: 0)", "  point B = coordinate(x: 10, y: 0)",
    "  point P = polar(from: A, angle: 90, distance: 5)",
    "  point Q = between(start: A, end: B, ratio: 0.5)",
    "  point R = between(start: A, end: B, distance: 5)",
    '  text L = label(text: "probe", anchor: A, size: 6, angleDeg: -30)',
    '  text Default = label(text: "probe", anchor: A, size: 6(step: 1))', "}"];
  const doc = compiled(lines.join("\r\n"));
  for (const [line, label, literal, key] of [
    [4, "angle: ", "90", "angleDeg"], [4, "distance: ", "5", "distance"], [5, "ratio: ", "0.5", "ratio"],
    [6, "distance: ", "5", "distance"], [7, "size: ", "6", "fontSize"], [7, "angleDeg: ", "-30", "angleDeg"]
  ] as const) {
    const start = lines[line]!.indexOf(label) + label.length;
    const target = queryDslDrawableNumericLiteralEvaluationResult(doc, { line, character: start })!;
    expect(target).toMatchObject({ expression: literal, selector: {
      ownerKind: "drawableNumericLiteral", parameterKey: key, targetPath: [],
      targetSpan: { start: 0, end: literal.length }
    } });
    expect(doc.spans.sourceMap.source.slice(target.token.from, target.token.to)).toBe(literal);
    expect(queryDslDrawableNumericEvaluationResult(doc, { line, character: start })).toBeNull();
  }
  const annotated = lines[8]!;
  for (const token of ["size", "6", "step", "1"]) {
    expect(queryDslDrawableNumericLiteralEvaluationResult(doc, { line: 8, character: annotated.indexOf(token) }))
      .toBeNull();
  }
});

it("#2186 uses exact parser-backed literal keys for all active numeric slots", () => {
  const lines = [
    "nui 1", "// 🧵",
    "point A = coordinate(x: 0, y: -0.5)", "point B = coordinate(x: 10, y: 0)",
    "point P = polar(from: A, angle: 90, distance: 5)",
    "point Q = between(start: A, end: B, ratio: 0.5)",
    "point R = between(start: A, end: B, distance: 5)",
    'text L = label(text: "probe", anchor: A, size: 6, angleDeg: -30)'
  ];
  const doc = compiled(lines.join("\r\n"));
  for (const [line, name, lexicalValue, key] of [
    [2, "x", "0", "x"], [2, "y", "-0.5", "y"],
    [4, "angle", "90", "angleDeg"], [4, "distance", "5", "distance"],
    [5, "ratio", "0.5", "ratio"], [6, "distance", "5", "distance"],
    [7, "size", "6", "fontSize"], [7, "angleDeg", "-30", "angleDeg"]
  ] as const) {
    const source = lines[line]!;
    const start = source.indexOf(name + ":");
    const valueOffset = source.indexOf(lexicalValue, start + name.length);
    const at = (character: number) => queryDslDrawableNumericLiteralEvaluationResult(doc, { line, character });
    const literal = at(valueOffset)!;
    const named = at(start)!;
    expect(literal.selector).toMatchObject({ ownerKind: "drawableNumericLiteral", parameterKey: key, targetPath: [] });
    expect(named.selector).toEqual(literal.selector);
    expect(named.expression).toBe(lexicalValue);
    expect(doc.spans.sourceMap.source.slice(named.token.from, named.token.to)).toBe(name);
    expect(at(start + name.length)).toEqual(named);
    expect(at(start + name.length + 1)).toBeNull();
  }
});

it("#2186 refuses unproven named tokens without invalidating an independently proven value", () => {
  const source = "nui 1\npoint P = coordinate(x: 0, y: 5)";
  const line = source.split("\n")[1]!;
  const query = (doc: ReturnType<typeof compiled>, text: string) =>
    queryDslDrawableNumericLiteralEvaluationResult(doc, { line: 1, character: line.indexOf(text) });
  const doc = compiled(source);
  const index = doc.statements.findIndex(entry => entry.kind === "element" && entry.name === "P");
  const statement = doc.statements[index]!;
  if (statement.kind !== "element") throw new Error("Expected compiled drawable statement");
  const x = statement.attrs.find(attr => attr.key === "x")!;
  expect(x.key).toBe("x");
  const withAttrs = (attrs: typeof statement.attrs) => ({
    ...doc, statements: doc.statements.map((entry, i) => i === index ? { ...statement, attrs } : entry)
  });
  expect(query(doc, "x:")?.selector).toEqual(query(doc, "0,")?.selector);
  for (const mutated of [
    withAttrs([...statement.attrs, x]),
    withAttrs(statement.attrs.map(attr => attr === x ? { ...attr, valueEnd: attr.valueEnd + 1 } : attr)),
    withAttrs(statement.attrs.map(attr => attr === x ? { ...attr, keyStart: attr.keyStart + 1 } : attr)),
    withAttrs(statement.attrs.filter(attr => attr !== x))
  ]) {
    expect(query(mutated, "x:")).toBeNull();
    expect(query(mutated, "0,")?.selector).toEqual(query(doc, "0,")?.selector);
    expect(query(mutated, "y:")?.selector).toEqual(query(doc, "y:")?.selector);
  }
  const metadata = compiled("nui 1\npoint P = coordinate(x: 0(step: 1), y: 5)");
  expect(query(metadata, "x:")).toBeNull();
});

it("#2186 rejects a cross-carrier identity tie rather than choosing the typed or literal side", () => {
  const line = "point P = coordinate(x: n + 3, y: 3)";
  const doc = compiled(["nui 1", "const n: number = 2", line].join("\n"));
  const statementIndex = doc.statements.findIndex(statement => statement.kind === "element" && statement.name === "P");
  const statement = doc.statements[statementIndex]!;
  if (statement.kind !== "element") throw new Error("Expected compiled drawable");
  const xLeaf = line.indexOf("3,");
  const yLeaf = line.lastIndexOf("3");
  const at = (character: number) => ({ line: 2, character });
  expect(queryDslDrawableNumericEvaluationResult(doc, at(xLeaf))?.selector).toMatchObject({
    parameterKey: "x", targetPath: [{ role: "right" }]
  });
  expect(queryDslDrawableNumericLiteralEvaluationResult(doc, at(yLeaf))?.selector.parameterKey).toBe("y");
  // Fault injection: the literal payload now points to the other argument's
  // identical physical spelling. Both value-level proofs hit the same range.
  const mutated = {
    ...doc,
    statements: doc.statements.map((entry, i) => i === statementIndex
      ? { ...statement, payloadSpans: { ...statement.payloadSpans, y: { start: xLeaf, end: xLeaf + 1 } } }
      : entry)
  };
  expect(xLeaf).toBe(statement.payloadSpans.x!.end - 1);
  // #2949 independently verifies logical and physical ownership: the
  // unpaired forgery is already stale, not a valid isolated literal.
  expect(queryDslDrawableNumericLiteralEvaluationResult({ ...mutated, numericBindings: new Map() }, at(xLeaf))).toBeNull();
  const physicalFrom=doc.spans.sourceMap.source.lastIndexOf(line)+xLeaf;
  const paired={...mutated,statements:mutated.statements.map((entry,i)=>i===statementIndex
    ? {...entry,payloadPhysicalSpans:{...entry.payloadPhysicalSpans,y:{sourceRevision:doc.spans.sourceMap.sourceRevision,segments:[{from:physicalFrom,to:physicalFrom+1}]}}} : entry)};
  // Matching both forged projections still does not break the tie rule.
  expect(queryDslDrawableNumericLiteralEvaluationResult({...paired,numericBindings:new Map()},at(xLeaf))?.selector.parameterKey).toBe("y");
  const typedOnly = {
    ...mutated,
    statements: mutated.statements.map((entry, i) => i === statementIndex
      ? { ...statement, payloadSpans: { x: statement.payloadSpans.x! } } : entry)
  };
  expect(queryDslDrawableNumericEvaluationResult(typedOnly, at(xLeaf))?.selector.parameterKey).toBe("x");
  expect(queryDslDrawableNumericEvaluationResult(mutated, at(xLeaf))).toBeNull();
  expect(queryDslDrawableNumericLiteralEvaluationResult(mutated, at(xLeaf))).toBeNull();
  expect(queryDslDrawableNumericEvaluationResult(paired, at(xLeaf))).toBeNull();
  expect(queryDslDrawableNumericLiteralEvaluationResult(paired, at(xLeaf))).toBeNull();
  expect(queryDslDrawableNumericEvaluationResult(paired, at(line.indexOf("x:")))?.selector.parameterKey).toBe("x");
  expect(queryDslDrawableNumericLiteralEvaluationResult(paired, at(line.indexOf("y:")))).toBeNull();
});

it("#2186 verifies canonical value carriers at literal keys and refuses forged or stale key proof", () => {
  const line = "point P = coordinate(x: 1e2, y: 100)";
  const doc = compiled("nui 1\n" + line);
  const q = (name: string) => queryDslDrawableNumericLiteralEvaluationResult(doc, { line: 1, character: line.indexOf(name) })!;
  const x = q("x:");
  const y = q("y:");
  const result: ScalarInspectionResult = {
    status: "ok", selector: x.selector, ownerRoot: { kind: "number", value: 100 },
    nodes: [{ path: [], span: { start: 0, end: 3 }, value: { kind: "number", value: 100 } }]
  };
  expect(readDslDrawableNumericLiteralInspectionRows(doc, x, result)).toEqual([
    { expression: "1e2", value: { kind: "number", value: 100 } }
  ]);
  expect(readDslDrawableNumericLiteralInspectionRows(doc, { ...x, token: y.token }, result)).toBeNull();
  expect(readDslDrawableNumericLiteralInspectionRows(compiled("nui 1\n// shift\n" + line), x, result)).toBeNull();
  expect(readDslDrawableNumericLiteralInspectionRows(doc, x, { ...result, nodes: [] })).toBeNull();
  expect(readDslDrawableNumericLiteralInspectionRows(doc, x, { ...result, selector: y.selector })).toBeNull();
});

it("#2186 refuses malformed typed key proof without weakening the supported value origin", () => {
  const line = "point P = coordinate(x: n + 3, y: 5)";
  const doc = compiled(["nui 1", "const n: number = 2", line].join("\n"));
  const index = doc.statements.findIndex(entry => entry.kind === "element" && entry.name === "P");
  const statement = doc.statements[index]!;
  if (statement.kind !== "element") throw new Error("Expected compiled drawable");
  const x = statement.attrs.find(attr => attr.key === "x")!;
  const query = (d: typeof doc, token: string) =>
    queryDslDrawableNumericEvaluationResult(d, { line: 2, character: line.indexOf(token) });
  const value = query(doc, "+")!;
  expect(query(doc, "x:")?.selector).toEqual(value.selector);
  for (const attrs of [
    [...statement.attrs, x],
    statement.attrs.filter(a => a !== x),
    statement.attrs.map(a => a === x ? { ...a, keyStart: a.keyStart + 1 } : a),
    statement.attrs.map(a => a === x ? { ...a, valueStart: a.valueStart + 1 } : a)
  ]) {
    const mutated = { ...doc, statements: doc.statements.map((entry, i) => i === index ? { ...statement, attrs } : entry) };
    expect(query(mutated, "x:")).toBeNull();
    expect(query(mutated, "+")?.selector).toEqual(value.selector);
  }
});

it("#2187 admits only the authored exact point name in an ordinary group", () => {
  const lines = ["nui 1", "// 🧵", "namespace G {",
    "  point A = coordinate(x: 0, y: 0)", "  point B = coordinate(x: 100, y: 40)",
    "  point Ratio = between(start: A,", "    end: B, ratio: 0.25) // Ratio",
    "  line Edge = segment(start: A, end: B)", "}"];
  const doc = compiled(lines.join("\r\n"));
  const query = (line: number, character: number) => queryDslPointEvaluationResult(doc, { line, character });
  const name = "Ratio";
  const column = lines[5]!.indexOf(name);
  const from = lines.slice(0, 5).join("\n").length + 1 + column;
  const index = doc.statements.findIndex(s => s.kind === "element" && s.name === name);
  const elementId = doc.statementMap?.elementIdByStatementIndex.get(index);
  expect(elementId).toBeDefined();
  for (const delta of [0, 2, name.length]) expect(query(5, column + delta)).toEqual({
    elementId, statementIndex: index, sourceRevision: doc.spans.sourceMap.sourceRevision,
    token: { from, to: from + name.length }, offset: from + delta
  });
  for (const [line, col] of [[5, 3], [5, column - 1], [5, column + name.length + 1],
    [5, lines[5]!.indexOf("=")], [6, lines[6]!.indexOf("Ratio")], [7, lines[7]!.indexOf("Edge")]]) {
    expect(query(line!, col!)).toBeNull();
  }
  const terminal = query(5, column + name.length)!;
  expect(preferDslPointEvaluationResult(terminal, { from: terminal.offset, to: terminal.offset + 1 }, doc.spans.sourceMap.source.length)).toBe("scalar");
  expect(preferDslPointEvaluationResult(terminal, terminal.token, doc.spans.sourceMap.source.length)).toBeNull();
  const wrongMap = { ...doc, statementMap: { ...doc.statementMap!, sourceRevision: doc.statementMap!.sourceRevision + 1 } };
  expect(queryDslPointEvaluationResult(wrongMap, { line: 5, character: column })).toBeNull();
});

it("#2187 excludes conditional, generated, immutable and Module targets", () => {
  const lines = ["nui 1", "const Saved: point = coordinate(x: 0, y: 0)",
    "module M() {", "  point ModulePoint = coordinate(x: 3, y: 4)", "  export { ModulePoint: ModulePoint }", "}",
    "if (2 < 3) {", "  point Conditional = coordinate(x: 1, y: 1)", "}",
    "for i in range(min: 0, max: 1, step: 1) {", "  point Generated = coordinate(x: 2, y: 2)", "}"];
  const doc = compiled(lines.join("\n"));
  for (const [line, name] of [[1, "Saved"], [3, "ModulePoint"], [6, "Conditional"], [9, "Generated"]] as const) {
    expect(queryDslPointEvaluationResult(doc, { line, character: lines[line]!.indexOf(name) })).toBeNull();
  }
});

it("#2187 rejects conflicting authored ownership even if only one owner has a current runtime ID", () => {
  const source = "nui 1\npoint A = coordinate(x: 1, y: 2)";
  const doc = compiled(source);
  const statement = doc.statements.at(-1)!;
  const at = { line: 1, character: "point A".length };
  expect(queryDslPointEvaluationResult(doc, at)).not.toBeNull();
  const duplicate = { ...doc, statements: [...doc.statements, { ...statement }] };
  expect(queryDslPointEvaluationResult(duplicate, at)).toBeNull();
  const grouped = compiled(["nui 1", "namespace First {", "  point A = coordinate(x: 1, y: 2)", "}",
    "namespace Second {", "  point A = coordinate(x: 1, y: 2)", "}"].join("\n"));
  const a = queryDslPointEvaluationResult(grouped, { line: 2, character: "  point A".length });
  const b = queryDslPointEvaluationResult(grouped, { line: 5, character: "  point A".length });
  expect(a?.elementId).toBeDefined();
  expect(b?.elementId).toBeDefined();
  expect(a?.elementId).not.toBe(b?.elementId);
});

it("#2187 rejects both compiler-authored declarations with a duplicate name in one scope", () => {
  const source = "nui 1\npoint A = coordinate(x: 1, y: 2)\npoint A = coordinate(x: 3, y: 4)";
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 1 });
  const raw = compileDslDocument(source, {
    preparsed: parsed, assignedStatementIds: new Map(parsed.statements.map((_, i) => [i, "duplicate:" + i]))
  });
  expect(raw.diagnostics.map(d => d.code)).toContain("duplicate-element-name");
  expect(queryDslPointEvaluationResult(raw, { line: 1, character: "point A".length })).toBeNull();
  expect(queryDslPointEvaluationResult(raw, { line: 2, character: "point A".length })).toBeNull();
});

describe("#2172 definition-local scalar inspection", () => {
  const fixture = (calls: string[]) => [
    "nui 1",
    "module M(value: number) {",
    "  const Local: number = value + 1",
    "}",
    "module Outer() {",
    "  instance Inner = M(value: 10)",
    "}",
    "module Unrelated() {",
    "  const Local: number = 22",
    "}",
    "instance Elsewhere = Unrelated()",
    ...calls
  ].join("\n");
  it.each([["instance First = M(value: 10)", 1], ["instance Only = Outer()", 2]] as const)(
    "selects the definition-local const through %s", (call, terminalCount) => {
      const artifact = compiled(fixture([call]));
      expect(artifact.diagnostics.filter(d => d.severity === "error")).toEqual([]);
      const at = (character: number) => queryDslEvaluationResult(artifact, { line: 2, character });
      const expectedIds = artifact.moduleMaterialization!.instanceBaseGeometrySnapshots.slice(-terminalCount).map(x => x.instanceId);
      expect(at(9)).toMatchObject({ selectedModuleInstanceIds: expectedIds, selector: { mode: "ordered", targetPath: [] } });
      expect(at(25)).toMatchObject({ expression: "value", selector: { mode: "ordered", targetPath: [{ role: "left" }] } });
      expect(at(30)).toMatchObject({ expression: "value + 1", selector: { targetPath: [] } });
      expect(at(34)).toBeNull();
    });
  it.each([
    { calls: [] },
    { calls: ["instance First = M(value: 10)", "instance Second = M(value: 20)"] },
    { calls: ["instance First = M(value: 10)", "if (false) {", "instance Off = M(value: 20)", "}"] },
    { calls: ["if (true) {", "  instance Conditional = M(value: 10)", "}"] },
    { calls: ["for i in range(min: 0, max: 0, step: 1) {", "  instance Generated = M(value: 10)", "}"] }
  ])("rejects missing, ambiguous, or non-ordinary instances ($calls)", ({ calls }) => {
    expect(queryDslEvaluationResult(compiled(fixture(calls)), { line: 2, character: 9 })).toBeNull();
  });
  it.each([256, 257])("uses the complete instance-metadata budget (%s)", count => {
    const doc = compiled(fixture(["instance First = M(value: 10)",
      ...Array.from({ length: count - 2 }, (_, i) => `instance Extra${i} = Unrelated()`)]));
    expect(doc.moduleMaterialization?.instanceBaseGeometrySnapshots).toHaveLength(count);
    const target = queryDslEvaluationResult(doc, { line: 2, character: 9 });
    if (count === 256) expect(target?.selectedModuleInstanceIds).toHaveLength(1);
    else expect(target).toBeNull();
  });
  it("refuses duplicate and unknown entries instead of trusting the first matching receipt", () => {
    const doc = compiled(fixture(["instance First = M(value: 10)"]));
    const m = doc.moduleMaterialization!;
    const entries = m.instanceBaseGeometrySnapshots;
    const [unrelated, chosen] = entries;
    expect(queryDslEvaluationResult(doc, { line: 2, character: 9 })).not.toBeNull();
    for (const snapshots of [[...entries, chosen!], [chosen!, { ...unrelated!, instanceId: "unknown" }]]) {
      expect(queryDslEvaluationResult({ ...doc, moduleMaterialization: { ...m, instanceBaseGeometrySnapshots: snapshots } },
        { line: 2, character: 9 })).toBeNull();
    }
  });
});

it("#2172 never reads instance metadata for an ordinary root declaration", () => {
  const doc = compiled("nui 1\nmodule M() {\n  const Inside: number = 99\n}\ninstance Box = M()\nconst Root: number = 7");
  const materialization = { ...doc.moduleMaterialization!, get instanceBaseGeometrySnapshots(): never {
    throw new Error("ordinary scalar selection must not read Module instance metadata");
  } };
  expect(queryDslEvaluationResult({ ...doc, moduleMaterialization: materialization }, { line: 5, character: 7 }))
    .toMatchObject({ expression: "7" });
});

describe("#2156 direct record constructor scalar fields", () => {
  const lines = [
    "nui 1",
    "record Config(amount: number, flag: boolean, label: string, fallback: number = 99)",
    "record Other(amount: number)",
    "const other: Other = Other(amount: 31)",
    "namespace G {",
    "  const c: Config = Config(",
    '    label: "", flag: false,',
    "    amount:  5 + 7",
    "  )",
    "  const alias: Config = c",
    "}"
  ];
  it("projects the actual field tokens and isolates the selected slot in reordered CRLF arguments", () => {
    const input = lines.join("\r\n");
    const result = compileFreshCanonicalText(input);
    expect(result.diagnostics).toEqual([]);
    if (result.status === "fatal") throw new Error("record fixture must compile");
    const doc = result.doc;
    const query = (line: number, character: number) => queryDslEvaluationResult(doc, { line, character });
    const source = doc.spans.sourceMap.source;
    const check = (line: number, token: string, selection: string, path: unknown[]) => {
      const at = lines[line]!.indexOf(token);
      const selected = query(line, at);
      expect(selected?.expression, token).toBe(selection);
      expect(selected?.selector?.targetPath).toEqual(path);
      expect(source.slice(selected!.token.from, selected!.token.to)).toBe(token);
      return selected!;
    };
    const label = check(7, "amount", "5 + 7", []);
    expect(query(7, lines[7]!.indexOf("amount") + 6)).toEqual(label);
    expect(check(7, "+", "5 + 7", []).selector).toEqual(label.selector);
    expect(check(7, "5", "5", [{ role: "left" }]).owner).toEqual(label.owner);
    expect(check(7, "7", "7", [{ role: "right" }]).owner).toEqual(label.owner);
    expect(check(6, "flag", "false", []).owner.bindingId).not.toBe(label.owner.bindingId);
    check(6, "false", "false", []);
    check(6, "label", '""', []);
    check(6, '""', '""', []);
    expect(check(3, "amount", "31", []).owner.bindingId).not.toBe(label.owner.bindingId);
    expect(query(7, lines[7]!.indexOf(":") + 1)).toBeNull();
    for (const [line, token] of [[5, "Config"], [9, "alias"], [1, "fallback"], [1, "99"]] as const) {
      expect(query(line, lines[line]!.indexOf(token)), token).toBeNull();
    }
  });
});

it("#2156 refuses a missing, mismatched, or ambiguous compiler slot without changing another field", () => {
  const line = "const c: Config = Config(amount: 12, other: 12)";
  const result = compileFreshCanonicalText(["nui 1", "record Config(amount: number, other: number)", line].join("\n"));
  expect(result.diagnostics).toEqual([]);
  if (result.status === "fatal") throw new Error("invalid fixture");
  const doc = result.doc;
  const a = { line: 2, character: line.indexOf("amount") };
  const b = { line: 2, character: line.indexOf("other") };
  const amount = queryDslEvaluationResult(doc, a)!;
  const other = queryDslEvaluationResult(doc, b)!;
  expect(amount.owner.bindingId).not.toBe(other.owner.bindingId);
  const bindings = doc.bindingAnalysis!;
  const versions = doc.bindingVersions!;
  const exact = versions.versionsById.get(amount.owner.versionId)!;
  const owner = bindings.catalog.bindingsById.get(amount.owner.bindingId)!;
  const assertUnavailable = (candidate: typeof doc) => {
    expect(queryDslEvaluationResult(candidate, a)).toBeNull();
    expect(queryDslEvaluationResult(candidate, b)).toEqual(other);
  };
  const missing = new Map(bindings.catalog.bindingsById);
  missing.delete(owner.id);
  assertUnavailable({ ...doc, bindingAnalysis: { ...bindings, catalog: { ...bindings.catalog, bindingsById: missing } } });
  assertUnavailable({ ...doc, bindingVersions: { ...versions, versionIdsByBindingId: new Map([
    ...versions.versionIdsByBindingId, [owner.id, [amount.owner.versionId, other.owner.versionId]]
  ]) } });
  assertUnavailable({ ...doc, bindingVersions: { ...versions, versionsById: new Map([
    ...versions.versionsById, [exact.id, { ...exact, bindingId: other.owner.bindingId }]
  ]) } });
  const donor = versions.versionsById.get(other.owner.versionId)!.initializer!;
  assertUnavailable({ ...doc, bindingVersions: { ...versions, versionsById: new Map([
    ...versions.versionsById, [exact.id, { ...exact, initializer: donor }]
  ]) } });
});

it("#2156 does not turn a Module record field or a branch constructor into an ordinary root declaration", () => {
  const lines = ["nui 1", "record Config(amount: number)",
    "module M() {", "  const inside: Config = Config(amount: 12)", "}", "instance One = M()",
    "if (true) {", "  const branch: Config = Config(amount: 12)", "}"];
  const result = compileFreshCanonicalText(lines.join("\n"));
  expect(result.diagnostics).toEqual([]);
  if (result.status === "fatal") throw new Error("invalid fixture");
  for (const line of [3, 7]) {
    expect(queryDslEvaluationResult(result.doc, { line, character: lines[line]!.indexOf("amount") })).toBeNull();
    expect(queryDslEvaluationResult(result.doc, { line, character: lines[line]!.indexOf("12") })).toBeNull();
  }
});

describe("#2169 N direct nested constructor exact authority", () => {
  const lines=["nui 1","record Size(value: number)","record Other(value: number)",
    "record Pair(size: Size, other: Size, foreign: Other)",
    "const Target: Pair = Pair(size: Size(value: 40 + 2), other: Size(value: 40 + 2), foreign: Other(value: 40 + 2))"];
  const line=lines.at(-1)!;
  it("retains each exact nominal path and token in a common constructor",()=>{
    const doc=compiled(lines.join("\r\n"),true);
    const labels=[...line.matchAll(/value:/g)].map(match=>match.index!);
    const targets=labels.map(character=>queryDslEvaluationResult(doc,{line:4,character}));
    expect(targets.map(row=>row?.expression)).toEqual(["40 + 2","40 + 2","40 + 2"]);
    expect(new Set(targets.map(row=>row?.owner.bindingId)).size).toBe(3);
    for(const [i,character] of labels.entries()){
      const t=targets[i];
      expect(t).toMatchObject({requiresPublicBinding:true,requiresExecutionOrdering:true,selector:{mode:"ordered",targetPath:[]}});
      expect(queryDslEvaluationResult(doc,{line:4,character:character+5})).toEqual(t);
      const valueStart=line.indexOf("40",character);
      expect(queryDslEvaluationResult(doc,{line:4,character:valueStart})?.selector?.targetPath).toEqual([{role:"left"}]);
      expect(queryDslEvaluationResult(doc,{line:4,character:valueStart+3})?.selector).toEqual(t?.selector);
      expect(queryDslEvaluationResult(doc,{line:4,character:valueStart+5})?.selector?.targetPath).toEqual([{role:"right"}]);
    }
    for(const token of ["size","Size(","other","foreign","Other(","Pair("])
      expect(queryDslEvaluationResult(doc,{line:4,character:line.indexOf(token)}),token).toBeNull();
  });
  it("keeps a deeper multiline required constructor's actual physical token",()=>{
    const source=["nui 1","record Size(value: number)","record Pair(size: Size)","record Box(pair: Pair)",
      "const Target: Box = Box(","  pair: Pair(","    size: Size(","      value: 40 + 2","    )","  )",")"];
    const doc=compiled(source.join("\r\n"),true);
    const at=(token:string)=>queryDslEvaluationResult(doc,{line:7,character:source[7]!.indexOf(token)});
    const label=at("value");
    expect(label).toMatchObject({expression:"40 + 2",requiresPublicBinding:true,selector:{mode:"ordered",targetPath:[]}});
    expect(at("+")?.selector).toEqual(label?.selector);
    expect(at("40")?.selector?.targetPath).toEqual([{role:"left"}]);
    expect(at("2")?.selector?.targetPath).toEqual([{role:"right"}]);
    expect(doc.spans.sourceMap.source.slice(label!.token.from,label!.token.to)).toBe("value");
    expect(queryDslEvaluationResult(doc,{line:5,character:source[5]!.indexOf("pair")})).toBeNull();
  });
  it("rejects missing, mismatched, duplicate and foreign actual leaf evidence",()=>{
    const doc=compiled(lines.join("\n"),true);
    const a={line:4,character:line.indexOf("value:")};
    const b={line:4,character:line.indexOf("value:",a.character+6)};
    const own=queryDslEvaluationResult(doc,a),other=queryDslEvaluationResult(doc,b);
    if(!own||!other)throw Error("missing genuine nested query");
    const catalog=doc.bindingAnalysis!,versions=doc.bindingVersions!,program=doc.scalarProgram!;
    const version=versions.versionsById.get(own.owner.versionId)!;
    const row=program.statements.find(row=>row.bindingId===own.owner.bindingId)!;
    const donor=program.statements.find(row=>row.bindingId===other.owner.bindingId)!;
    const unavailable=(candidate:typeof doc)=>{
      expect(queryDslEvaluationResult(candidate,a)).toBeNull();
      expect(queryDslEvaluationResult(candidate,b)).toEqual(other);
    };
    unavailable({...doc,bindingAnalysis:{...catalog,catalog:{...catalog.catalog,
      bindingsById:new Map([...catalog.catalog.bindingsById].filter(([id])=>id!==own.owner.bindingId))}}});
    unavailable({...doc,bindingVersions:{...versions,versionsById:new Map(versions.versionsById).set(version.id,{...version,sourceOrder:version.sourceOrder+1})}});
    unavailable({...doc,bindingVersions:{...versions,versionIdsByBindingId:new Map(versions.versionIdsByBindingId).set(own.owner.bindingId,[version.id,other.owner.versionId])}});
    unavailable({...doc,scalarProgram:{...program,statements:program.statements.filter(item=>item!==row)}});
    unavailable({...doc,scalarProgram:{...program,statements:[...program.statements,row]}});
    unavailable({...doc,scalarProgram:{...program,statements:program.statements.map(item=>item===row?{...row,declaration:{...row.declaration,initializer:donor.declaration.initializer}}:item)}});
    const semantic=(doc.moduleSemanticAnalysis??doc.sourceSemanticAnalysis)!;
    const id=doc.statementMap!.statementIdByStatementIndex!.get(4)!;
    const root=semantic.rootRecordValuesByStatementId.get(id)!;
    const ctor=root.valueExpression;
    if(ctor?.kind!=="constructor")throw Error("missing actual constructor");
    const outer=ctor.constructor.fields[0]!,value=outer.valueExpression;
    if(value?.kind!=="record"||value.expression?.kind!=="constructor")throw Error("missing nested constructor");
    const inner=value.expression;
    const foreign=ctor.constructor.fields[2]!.valueExpression;
    if(foreign?.kind!=="record"||foreign.expression?.kind!=="constructor")throw Error("missing actual foreign nominal donor");
    const replace=(replacement:typeof inner)=>{
      const nextValue={...value,expression:replacement};
      const fields=ctor.constructor.fields.map(item=>item===outer?{...outer,valueExpression:nextValue}:item);
      return {...doc,moduleSemanticAnalysis:{...semantic,rootRecordValuesByStatementId:new Map(semantic.rootRecordValuesByStatementId).set(id,{
        ...root,fields,valueExpression:{...ctor,constructor:{...ctor.constructor,fields}},
        fieldExpressions:root.fieldExpressions.map(item=>item.valueExpression===value?{...item,valueExpression:nextValue}:item)
      })}};
    };
    unavailable(replace({...inner,constructor:{...inner.constructor,targetTypeIdentity:foreign.expression.constructor.targetTypeIdentity}}));
    const defaultFields=ctor.constructor.fields.map(item=>item===outer?{...item,defaultOrigin:{
      ...outer.field,statementIndex:doc.sourceLexicalNamespace!.recordSemanticAnalysis!.definitionsByStatementId.get(outer.field.recordStatementId)!.statementIndex
    }}:item);
    unavailable({...doc,moduleSemanticAnalysis:{...semantic,rootRecordValuesByStatementId:new Map(semantic.rootRecordValuesByStatementId).set(id,{
      ...root,fields:defaultFields,valueExpression:{...ctor,constructor:{...ctor.constructor,fields:defaultFields}}
    })}});
    const leaf=inner.constructor.fields[0]!;
    unavailable(replace({...inner,constructor:{...inner.constructor,fields:[leaf,leaf]}}));
    unavailable(replace({...inner,constructor:{...inner.constructor,fields:[{...leaf,valueSpan:{start:leaf.valueSpan.start+1,end:leaf.valueSpan.end}}]}}));
    const tokenize=vi.spyOn(expressionTokenizer,"tokenizeScalarExpression");
    try{
      expect(queryDslEvaluationResult({...doc,scalarProgram:{...program,statements:[...program.statements,...Array(20_000).fill(donor)]}},a)).toBeNull();
      expect(tokenize).not.toHaveBeenCalled();
    }finally{tokenize.mockRestore();}
  });
  it("does not admit default, optional, alias, computed branch, collection or Module owners",()=>{
    const cases=[
      ["record Size(value: number = 42)","record Pair(size: Size)","const Target: Pair = Pair(size: Size())","Size("],
      ["record Size(value: number)","record Pair(size: Size?)","const Target: Pair = Pair(size: Size(value: 42))","value:"],
      ["record Size(value: number)","record Pair(size: Size)","const A: Size = Size(value: 42)","const Target: Pair = Pair(size: A)","A)"],
      ["record Size(value: number)","record Pair(size: Size)","const Target: Pair = if (true) { Pair(size: Size(value: 42)) } else { Pair(size: Size(value: 1)) }","value:"],
      ["record Size(value: number)","record Pair(size: Size)","const Target: Pair[] = [Pair(size: Size(value: 42))]","value:"],
      ["record Size(value: number)","record Pair(size: Size)","module Shape() {","const Target: Pair = Pair(size: Size(value: 42))","}","instance One = Shape()","value:"],
      ["record Size(value: number)","record Pair(size: Size)","for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {","const Target: Pair = Pair(size: Size(value: 42))","next total = total + 1","}","value:"]
    ];
    for(const [index,variant] of cases.entries()){
      const token=variant.at(-1)!;
      const source=["nui 1",...variant.slice(0,-1)];
      const result=compileFreshCanonicalText(source.join("\n"));
      expect(result.diagnostics,JSON.stringify(variant)).toEqual([]);
      if(result.status==="fatal")throw Error("invalid #2169 negative "+index);
      const row=source.findIndex(value=>value.startsWith("const Target:"));
      expect(queryDslEvaluationResult(result.doc,{line:row,character:source[row]!.indexOf(token)}),JSON.stringify(variant)).toBeNull();
    }
  });
});

describe("#2197 standalone immutable point declarations", () => {
  const lines = ["nui 1", "// 🧵", "style Saved {", "  width: 0.8px,", "}",
    "const Saved: point = coordinate(x: 3, y: 4) // Saved", "const Twin: point = coordinate(x: 3, y: 4)",
    "const Alias: point = Saved", "const Optional: point? = none",
    "const Conditional: point = if (true) { coordinate(x: 1, y: 2) } else { coordinate(x: 9, y: 8) }",
    "namespace G {", "  const InGroup: point = coordinate(x: 3, y: 4)", "}",
    "module M() {", "  const InModule: point = coordinate(x: 3, y: 4)", "  export { InModule: InModule }", "}",
    "point Drawn = offset(from: Saved, dx: 0, dy: 0)", "const n: number = 2"];
  const caret = (line: number, token: string) => ({ line, character: lines[line]!.indexOf(token) });
  it("proves identity at the exact UTF-16 name and excludes other access roles", () => {
    const doc = compiled(lines.join("\r\n"), true);
    const site = caret(5, "Saved");
    const { character } = site;
    const from = lines.slice(0, 5).join("\n").length + 1 + character;
    const saved = queryDslLocalImmutablePointEvaluationResult(doc, site);
    const statementIndex = doc.statements.findIndex(s => s.kind === "typedDeclaration" && s.name === "Saved");
    expect(saved).toEqual({
      statementIndex, sourceRevision: doc.spans.sourceMap.sourceRevision, offset: from,
      token: { from, to: from + 5 },
      occurrence: { sourceStatementId: doc.statementMap!.statementIdByStatementIndex!.get(statementIndex), instancePath: [] }
    });
    for (const extra of [2, 5]) expect(queryDslLocalImmutablePointEvaluationResult(doc, { line: 5, character: character + extra })?.occurrence)
      .toEqual(saved!.occurrence);
    expect(queryDslLocalImmutablePointEvaluationResult(doc, { line: 5, character: character + 6 })).toBeNull();
    const twin = queryDslLocalImmutablePointEvaluationResult(doc, caret(6, "Twin"));
    const twinIndex = doc.statements.findIndex(s => s.kind === "typedDeclaration" && s.name === "Twin");
    const twinId = doc.statementMap!.statementIdByStatementIndex!.get(twinIndex);
    expect(twinId).toBeTruthy();
    expect(twin).toMatchObject({ statementIndex: twinIndex, occurrence: { sourceStatementId: twinId, instancePath: [] } });
    expect(twin!.occurrence.sourceStatementId).not.toBe(saved!.occurrence.sourceStatementId);
    for (const [row, token] of [[2, "Saved"], [5, "point"], [5, "coordinate"], [7, "Alias"], [7, "Saved"],
      [8, "Optional"], [9, "Conditional"], [11, "InGroup"], [14, "InModule"], [17, "Drawn"], [17, "Saved"], [18, "n:"]] as const) {
      expect(queryDslLocalImmutablePointEvaluationResult(doc, caret(row, token)), token).toBeNull();
    }
    expect(queryDslLocalImmutablePointEvaluationResult(doc, { line: 5, character: lines[5]!.lastIndexOf("Saved") })).toBeNull();
    expect(queryDslPointEvaluationResult(doc, caret(17, "Drawn"))).not.toBeNull();
    expect(queryDslEvaluationResult(doc, caret(18, "n:"))?.owner.type).toBe("number");
  });

  it("does not take a matched point, collection, or its value reference as an authored construction owner", () => {
    const source = ["nui 1", "const side: choice(left, right) = @left",
      "const Matched: point = match side { @left => coordinate(x: 3, y: 4) @right => coordinate(x: 300, y: 400) }",
      "const Base: point = coordinate(x: 1, y: 2)", "const Points: point[] = [Base]"];
    const doc = compiled(source.join("\n"), true);
    for (const [line, name] of [[2, "Matched"], [4, "Points"], [4, "Base"]] as const) {
      expect(queryDslLocalImmutablePointEvaluationResult(doc, { line, character: source[line]!.indexOf(name) })).toBeNull();
    }
    expect(queryDslLocalImmutablePointEvaluationResult(doc, { line: 3, character: 6 })).not.toBeNull();
  });

  it("refuses valid point coalesce and generated point consts at their authored names", () => {
    const source = ["nui 1", "const Origin: point = coordinate(x: 7, y: 4)", "const Maybe: point? = none",
      "const Coalesced: point = Maybe ?? Origin", "module Stamp(x: number) {",
      "  const Inside: point = coordinate(x: x, y: 9)", "  point Guide = offset(from: Inside, dx: 0, dy: 0)", "}",
      "for i in range(min: 0, max: 1, step: 1) {",
      "  const Generated: point = Origin", "  point FromConst = offset(from: Generated, dx: 0, dy: 0)",
      "  instance Repeated = Stamp(x: i)", "}"];
    const doc = compiled(source.join("\r\n"), true);
    const semantic = (doc.moduleSemanticAnalysis ?? doc.sourceSemanticAnalysis)!;
    const namespace = doc.sourceLexicalNamespace!;
    const id = (name: string) => {
      const index = doc.statements.findIndex(statement => statement.name === name);
      expect(index, name).toBeGreaterThan(0);
      const statementId = doc.statementMap!.statementIdByStatementIndex!.get(index)!;
      expect(statementId, name).toBeTruthy();
      return { index, statementId };
    };
    const coalesced = id("Coalesced");
    expect(semantic.geometryValuesByStatementId.get(coalesced.statementId)?.valueExpression?.kind).toBe("coalesce");
    expect(doc.geometryValueProgram).toContainEqual(expect.objectContaining({
      occurrence: { sourceStatementId: coalesced.statementId, instancePath: [] },
      construction: expect.objectContaining({ kind: "coalesce" })
    }));

    const generated = id("Generated");
    const forScope = namespace.scopeIndex.scopeOfStatement.get(generated.index)!;
    expect(namespace.scopeIndex.scopes.get(forScope)?.kind).toBe("forGroup");
    expect(semantic.geometryValuesByStatementId.get(generated.statementId)?.initializer?.resolution).toBe("resolved");
    expect(doc.geometryValueProgram).toContainEqual(expect.objectContaining({
      occurrence: { sourceStatementId: generated.statementId, instancePath: [] },
      construction: expect.objectContaining({ kind: "reference" })
    }));

    // A real direct construction is also lowered through a Module instance
    // owned by this for, not merely an uninstantiated definition/array.
    const inside = id("Inside");
    const repeated = id("Repeated");
    expect(namespace.scopeIndex.scopeOfStatement.get(repeated.index)).toBe(forScope);
    expect(semantic.geometryValuesByStatementId.get(inside.statementId)).toMatchObject({
      exported: false, construction: { kind: "coordinate" }
    });
    expect(doc.geometryValueProgram).toContainEqual(expect.objectContaining({
      occurrence: { sourceStatementId: inside.statementId, instancePath: [repeated.statementId] },
      construction: expect.objectContaining({ kind: "coordinate" })
    }));
    for (const [line, name] of [[3, "Coalesced"], [5, "Inside"], [9, "Generated"]] as const) {
      const start = source[line]!.indexOf(name);
      for (const character of [start, start + 1, start + name.length]) {
        expect(queryDslLocalImmutablePointEvaluationResult(doc, { line, character }), name).toBeNull();
      }
    }
    expect(queryDslLocalImmutablePointEvaluationResult(doc, { line: 1, character: 6 })?.occurrence)
      .toEqual({ sourceStatementId: id("Origin").statementId, instancePath: [] });
  });

  it("fails closed for stale or contradictory ownership and never enumerates the program", () => {
    const doc = compiled("nui 1\nconst Saved: point = coordinate(x: 3, y: 4)", true);
    const at = { line: 1, character: 6 };
    const value = queryDslLocalImmutablePointEvaluationResult(doc, at)!;
    const id = value.occurrence.sourceStatementId;
    const index = value.statementIndex;
    const graph = doc.typedDependencyGraph!;
    const semantic = (doc.moduleSemanticAnalysis ?? doc.sourceSemanticAnalysis)!;
    const namespace = doc.sourceLexicalNamespace!;
    const scopeId = namespace.scopeIndex.rootScopeId;
    const names = namespace.declarationsByScopeAndName.get(scopeId)!;
    const owner = names.get("Saved")![0]!;
    const noProgramRead = new Proxy(doc.geometryValueProgram!, { get: () => { throw new Error("unexpected program traversal"); } });
    expect(queryDslLocalImmutablePointEvaluationResult({ ...doc, geometryValueProgram: noProgramRead }, at)).toEqual(value);
    const statement = doc.statements[index]!;
    for (const candidate of [
      { ...doc, statementMap: { ...doc.statementMap!, sourceRevision: value.sourceRevision + 1 } },
      { ...doc, statementMap: { ...doc.statementMap!, statementIndexByStatementId: new Map([[id, index + 1]]) } },
      { ...doc, statements: doc.statements.map((s, i) => i === index ? { ...statement, namePhysicalSpan: null } : s) },
      { ...doc, typedDependencyGraph: { ...graph, geometryValueExecutionPositionByOccurrence: new Map() } },
      { ...doc, moduleSemanticAnalysis: { ...semantic, geometryValuesByStatementIndex: new Map() } },
      { ...doc, sourceLexicalNamespace: { ...namespace, scopeIndex: { ...namespace.scopeIndex, scopeOfStatement: new Map() } } },
      { ...doc, sourceLexicalNamespace: { ...namespace, declarationsByScopeAndName: new Map([[scopeId,
        new Map([["Saved", [owner, { ...owner, statementId: "conflict" }]]])]]) } }
    ]) expect(queryDslLocalImmutablePointEvaluationResult(candidate, at)).toBeNull();
    const competing = [{ value, label: "immutable" }, { value, label: "other" }];
    expect(selectDslEvaluationResultCandidate(competing, value.offset, doc.spans.sourceMap.source.length)).toBeNull();
    const prior = { value: { ...value, token: { from: value.offset - 1, to: value.offset } }, label: "terminal" };
    expect(selectDslEvaluationResultCandidate([prior, competing[0]!], value.offset, doc.spans.sourceMap.source.length)?.label)
      .toBe("immutable");
  });
});

describe("#2188 Source target proof for ordinary non-point declarations", () => {
  const lines = [
    "nui 1", "// UTF-16 🧵", "namespace G {",
    "  line Left = segment(", "    start: (0, 0), end: (10, 0)) // Left",
    "  line Next = segment(start: (10, 0), end: (10, 10))",
    "  line Split = split(source: Left, at: (4, 0))",
    "  arc Through = through(point1: (0, 0), point2: (5, 5), point3: (10, 0), start: 0, end: 180)",
    "  arc Corner = corner(end1: Left#end, end2: Next#start, radius: 2, index: 0)",
    "  arc Round = arc(center: (30, 30), radius: 5, start: 0, end: 360, direction: @counterclockwise)",
    "  line Tangent = commonTangent(first: Through, second: Round, kind: @external, side: @left)",
    "  line Preview = mirrorCopy(axis1: (0, 0), axis2: (0, 10), baseLines: [Left])",
    "  line Copy = from(source: Next)", "  const Value: line = Next",
    "  reverse Next()", "}",
    "module M() {", "  line Public = segment(start: (0, 0), end: (10, 0))", "  export { Public: Public }", "}",
    "if (2 < 3) {", "  line Conditional = segment(start: (0, 0), end: (10, 0))", "}",
    "for i in range(min: 0, max: 1, step: 1) {",
    "  line Generated = segment(start: (0, 0), end: (10, 0))", "}",
    "point Point = coordinate(x: 1, y: 2)"
  ];
  const at = (line: number, name: string) => ({ line, character: lines[line]!.indexOf(name) });
  it("retains exact ordinary identity and closed split / alternate-construction kind sets", () => {
    const doc = compiled(lines.join("\r\n"), true);
    for (const [row, name, allowedKinds] of [[3, "Left", ["line"]], [6, "Split",
      ["line", "arcLine", "bezierCurve", "offsetLine", "joinedPath", "polyline"]], [7, "Through", ["arcLine"]],
    [8, "Corner", ["arcLine"]], [10, "Tangent", ["line"]], [12, "Copy", ["line"]], [26, "Point", ["point"]]] as const) {
      const site = at(row, name);
      const sourceIndex = doc.statements.findIndex(statement => statement.kind === "element" && statement.name === name);
      const elementId = doc.statementMap!.elementIdByStatementIndex.get(sourceIndex)!;
      expect(elementId).toBeTruthy();
      const from = lines.slice(0, row).join("\n").length + 1 + site.character;
      for (const delta of [0, 1, name.length]) expect(queryDslDrawableEvaluationResult(doc, { line: row, character: site.character + delta }))
        .toEqual({ elementId, statementIndex: sourceIndex, sourceRevision: doc.spans.sourceMap.sourceRevision,
          token: { from, to: from + name.length }, offset: from + delta, allowedKinds });
    }
    expect(queryDslPointEvaluationResult(doc, at(3, "Left"))).toBeNull();
    for (const [row, name] of [[4, "Left"], [6, "Left"], [11, "Preview"], [12, "Next"], [13, "Value"],
      [14, "Next"], [17, "Public"], [21, "Conditional"], [24, "Generated"]] as const) {
      expect(queryDslDrawableEvaluationResult(doc, at(row, name)), name).toBeNull();
    }
    expect(queryDslDrawableEvaluationResult(doc, { line: 3, character: at(3, "Left").character + "Left ".length })).toBeNull();
    expect(queryDslDrawableEvaluationResult(doc, at(3, "line"))).toBeNull();
  });

  it("does not treat a tie, stale mapping, or an element of the wrong source type as proof", () => {
    const doc = compiled(["nui 1", "line Base = segment(start: (0, 0), end: (10, 0))"].join("\n"), true);
    const caret = { line: 1, character: 5 };
    const valid = queryDslDrawableEvaluationResult(doc, caret)!;
    expect(valid.allowedKinds).toEqual(["line"]);
    const statement = doc.statements[valid.statementIndex]!;
    const other = compiled("nui 1\npoint P = coordinate(x: 0, y: 0)", true);
    for (const candidate of [
      { ...doc, statements: [...doc.statements, { ...statement }] },
      { ...doc, statementMap: { ...doc.statementMap!, sourceRevision: valid.sourceRevision + 1 } },
      { ...doc, sourceElementsByStatementIndex: new Map(other.sourceElementsByStatementIndex) }
    ]) expect(queryDslDrawableEvaluationResult(candidate, caret)).toBeNull();
  });
});

describe("#2199 materialized point declaration identity", () => {
  it.each([false, true])("separates the real from declaration from the source occurrence (group=%s)", grouped => {
    const lines = ["nui 1", "// UTF-16 🧵", "const P: point = coordinate(x: 3, y: 4)",
      "const Q: point = coordinate(x: 3, y: 4)", ...(grouped ? ["namespace G {"] : [])];
    const row = lines.length;
    const indent = grouped ? "  " : "";
    lines.push(indent + "point Observed = from(source: P)", indent + "point Twin = from(source: Q)",
      indent + "point Plain = coordinate(x: 3, y: 4)");
    if (grouped) lines.push("}");
    const doc = compiled(lines.join("\r\n"), true);
    expect(doc.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const map = doc.statementMap!;
    expect(map.sourceRevision).toBe(doc.spans.sourceMap.sourceRevision);
    const source = queryDslLocalImmutablePointEvaluationResult(doc, { line: 2, character: 6 })!;
    const other = queryDslLocalImmutablePointEvaluationResult(doc, { line: 3, character: 6 })!;
    for (const [name, value] of [["P", source], ["Q", other]] as const) {
      const index = doc.statements.findIndex(statement => statement.name === name);
      expect(index).toBeGreaterThanOrEqual(0);
      const id = map.statementIdByStatementIndex!.get(index);
      expect(id).toBeTruthy();
      expect(value.occurrence).toEqual({ sourceStatementId: id, instancePath: [] });
    }
    expect(source.occurrence).not.toEqual(other.occurrence);
    const ids = [source, other].map((value, offset) => {
      const name = offset === 0 ? "Observed" : "Twin";
      const line = row + offset;
      const character = indent.length + "point ".length;
      const from = lines.slice(0, line).join("\n").length + 1 + character;
      const index = doc.statements.findIndex(statement => statement.kind === "element" && statement.name === name);
      expect(index).toBeGreaterThanOrEqual(0);
      const statement = doc.statements[index]!;
      expect(statement).toMatchObject({ type: "materializedPoint", name,
        namePhysicalSpan: { sourceRevision: map.sourceRevision, segments: [{ from, to: from + name.length }] } });
      const element = doc.sourceElementsByStatementIndex.get(index)!;
      expect(element).toMatchObject({ name, type: "materializedPoint" });
      const scopeIndex = doc.sourceLexicalNamespace!.scopeIndex;
      const scopeId = scopeIndex.scopeOfStatement.get(index);
      if (grouped) {
        expect(scopeId).not.toBe(scopeIndex.rootScopeId);
        expect(scopeIndex.scopes.get(scopeId!)?.kind).toBe("namespace");
      } else expect(scopeId).toBe(scopeIndex.rootScopeId);
      const statementId = map.statementIdByStatementIndex!.get(index);
      expect(statementId).toBeTruthy();
      expect(map.statementIndexByStatementId!.get(statementId!)).toBe(index);
      expect(statementId).not.toBe(value.occurrence.sourceStatementId);
      expect(map.elementIdByStatementIndex.get(index)).toBe(element.id);
      expect(map.byElementId.get(element.id)?.statementIndex).toBe(index);
      expect(doc.geometryInputTargetsByElementId?.get(element.id)?.get("source")).toMatchObject({
        kind: "geometryValue", occurrence: value.occurrence
      });
      for (const delta of [0, 1, name.length]) {
        const caret = { line, character: character + delta };
        const target = { elementId: element.id, statementIndex: index, sourceRevision: map.sourceRevision,
          token: { from, to: from + name.length }, offset: from + delta };
        expect(queryDslPointEvaluationResult(doc, caret)).toEqual(target);
        expect(queryDslDrawableEvaluationResult(doc, caret)).toEqual({ ...target, allowedKinds: ["point"] });
        expect(queryDslLocalImmutablePointEvaluationResult(doc, caret)).toBeNull();
      }
      const rhs = { line, character: lines[line]!.lastIndexOf(offset === 0 ? "P" : "Q") };
      expect(queryDslPointEvaluationResult(doc, rhs)).toBeNull();
      expect(queryDslLocalImmutablePointEvaluationResult(doc, rhs)).toBeNull();
      return element.id;
    });
    expect(ids[0]).not.toBe(ids[1]);
    const plain = doc.sourceElementsByStatementIndex.get(doc.statements.findIndex(statement => statement.name === "Plain"));
    expect(plain?.id).toBeTruthy();
    expect(queryDslPointEvaluationResult(doc, { line: row + 2, character: indent.length + 6 })?.elementId).toBe(plain!.id);
  });

  it.each([
    ["point", "coordinate(x: 3, y: 4)", "materializedPoint"],
    ["line", "segment(start: (0,0), end: (3,4))", "materializedLine"],
    ["path", "segment(start: (0,0), end: (3,4))", "materializedPath"]
  ] as const)("refuses contradictory or stale %s destination proof", (category, source, type) => {
    const doc = compiled(`nui 1\nconst P: ${category} = ${source}\n${category} Observed = from(source: P)\npoint Plain = coordinate(x: 3, y: 4)`, true);
    const caret = { line: 2, character: category.length + 1 };
    const index = doc.statements.findIndex(statement => statement.name === "Observed");
    const element = doc.sourceElementsByStatementIndex.get(index)!;
    expect(element.type).toBe(type);
    const plain = queryDslPointEvaluationResult(doc, { line: 3, character: 6 })!;
    expect(plain.elementId).not.toBe(element.id);
    expect(queryDslDrawableEvaluationResult(doc, caret)?.elementId).toBe(element.id);
    const mapping = doc.statementMap!;
    const statementId = mapping.statementIdByStatementIndex!.get(index)!;
    const namespace = doc.sourceLexicalNamespace!;
    const scope = namespace.scopeIndex.rootScopeId;
    const declarations = namespace.declarationsByScopeAndName.get(scope)!;
    const [authored] = declarations.get("Observed")!;
    for (const candidate of [
      { ...doc, statementMap: { ...mapping, statementIdByStatementIndex: new Map([...mapping.statementIdByStatementIndex!,
        [index, mapping.statementIdByStatementIndex!.get(plain.statementIndex)!]]) } },
      { ...doc, statementMap: { ...mapping, elementIdByStatementIndex: new Map([...mapping.elementIdByStatementIndex,
        [index, plain.elementId]]) } },
      { ...doc, statementMap: { ...mapping, statementIndexByStatementId: new Map([...mapping.statementIndexByStatementId!,
        [statementId, plain.statementIndex]]) } },
      { ...doc, statementMap: { ...mapping, byElementId: new Map([...mapping.byElementId,
        [element.id, mapping.byElementId.get(plain.elementId)!]]) } },
      { ...doc, sourceElementsByStatementIndex: new Map([...doc.sourceElementsByStatementIndex,
        [index, { ...element, name: "Plain" }]]) },
      { ...doc, sourceLexicalNamespace: { ...namespace, declarationsByScopeAndName: new Map([
        ...namespace.declarationsByScopeAndName, [scope, new Map([...declarations,
          ["Observed", [{ ...authored!, statement: { ...doc.statements[index]! } }]]])]
      ]) } },
      { ...doc, sourceLexicalNamespace: { ...namespace, scopeIndex: { ...namespace.scopeIndex,
        scopes: new Map([...namespace.scopeIndex.scopes, [scope, { ...namespace.scopeIndex.scopes.get(scope)!, kind: "group" as const }]])
      } } },
      { ...doc, statementMap: { ...doc.statementMap!, sourceRevision: doc.spans.sourceMap.sourceRevision + 1 } },
      { ...doc, sourceElementsByStatementIndex: new Map([...doc.sourceElementsByStatementIndex,
        [index, doc.sourceElementsByStatementIndex.get(plain.statementIndex)!]]) },
      { ...doc, statements: [...doc.statements.slice(0, index + 1), { ...doc.statements[index]! },
        ...doc.statements.slice(index + 1)] }
    ]) {
      expect(queryDslDrawableEvaluationResult(doc, caret)?.elementId).toBe(element.id);
      expect(queryDslPointEvaluationResult(candidate, caret)).toBeNull();
      expect(queryDslDrawableEvaluationResult(candidate, caret)).toBeNull();
    }
    expect(queryDslPointEvaluationResult(doc, { line: 2, character: 400 })).toBeNull();
  });
});

it("#2199 leaves Module, conditional and generated from declarations out of scope", () => {
  const lines = [
    "nui 1", "const P: point = coordinate(x: 3, y: 4)",
    "const L: line = segment(start: (0, 0), end: (4, 5))",
    "const R: path = segment(start: (1, 1), end: (5, 6))",
    "module M() {", "  const Local: point = coordinate(x: 3, y: 4)",
    "  point ModulePoint = from(source: Local)", "  export { ModulePoint: ModulePoint }", "}", "instance A = M()",
    "if (true) {", "  point BranchPoint = from(source: P)", "}",
    "for i in range(min: 0, max: 1, step: 1) {", "  point LoopPoint = from(source: P)", "}",
    "point Observed = from(source: P)"
  ];
  const doc = compiled(lines.join("\n"), true);
  expect(doc.diagnostics.filter(row => row.severity === "error")).toEqual([]);
  for (const [name, type, scope] of [
    ["ModulePoint", "materializedPoint", "module"], ["BranchPoint", "materializedPoint", "then"],
    ["LoopPoint", "materializedPoint", "forGroup"]
  ] as const) {
    const index = doc.statements.findIndex(statement => statement.name === name);
    expect(doc.statements[index]).toMatchObject({ kind: "element", type, name });
    const scopes = doc.sourceLexicalNamespace!.scopeIndex;
    expect(scopes.scopes.get(scopes.scopeOfStatement.get(index)!)?.kind).toBe(scope);
    const line = lines.findIndex(text => text.includes(name));
    const caret = { line, character: lines[line]!.indexOf(name) };
    expect(queryDslDrawableEvaluationResult(doc, caret)).toBeNull();
    expect(queryDslPointEvaluationResult(doc, caret)).toBeNull();
  }
  expect(queryDslDrawableEvaluationResult(doc, { line: lines.length - 1, character: 6 })?.allowedKinds).toEqual(["point"]);
});


it.each([false, true])("#2199 admits exact independent line/path destinations (group=%s)", grouped => {
  const lines = ["nui 1", "// UTF-16 🧵", "line Edge = segment(start: (0,0), end: (10,0))",
    "const Captured: path = Edge", ...(grouped ? ["namespace A {", "  namespace B {"] : [])];
  const first = lines.length;
  const indent = grouped ? "    " : "";
  lines.push(indent + "line 針目 = from(source: Edge)", indent + "path 測定 = from(source: Captured)");
  if (grouped) lines.push("  }", "}");
  const doc = compiled(lines.join("\r\n"), true);
  expect(doc.diagnostics).toEqual([]);
  const map = doc.statementMap!;
  const namespace = doc.sourceLexicalNamespace!;
  const seen = new Set<string>();
  for (const [offset, name, keyword, type, kinds, sourceKind] of [
    [0, "針目", "line ", "materializedLine", ["line"], "drawable"],
    [1, "測定", "path ", "materializedPath", ["line", "arcLine", "bezierCurve", "offsetLine", "joinedPath", "polyline"], "geometryValue"]
  ] as const) {
    const line = first + offset;
    const character = indent.length + keyword.length;
    const from = lines.slice(0, line).join("\n").length + 1 + character;
    const index = doc.statements.findIndex(s => s.kind === "element" && s.name === name);
    const statement = doc.statements[index]!;
    const id = map.elementIdByStatementIndex.get(index)!;
    const statementId = map.statementIdByStatementIndex!.get(index)!;
    expect(statement).toMatchObject({ name, type, construction: "from",
      namePhysicalSpan: { sourceRevision: map.sourceRevision, segments: [{ from, to: from + name.length }] } });
    expect(doc.sourceElementsByStatementIndex.get(index)).toMatchObject({ id, name, type });
    expect(map.statementIndexByStatementId!.get(statementId)).toBe(index);
    const scope = namespace.scopeIndex.scopeOfStatement.get(index)!;
    expect(namespace.declarationsByScopeAndName.get(scope)?.get(name)?.[0]).toMatchObject({ statementId, statementIndex: index, kind: "geometry" });
    expect(doc.geometryInputTargetsByElementId?.get(id)?.get("source")).toMatchObject({ kind: sourceKind });
    for (const delta of [0, 1, name.length]) {
      const caret = { line, character: character + delta };
      expect(queryDslDrawableEvaluationResult(doc, caret)).toEqual({
        elementId: id, statementIndex: index, sourceRevision: map.sourceRevision,
        token: { from, to: from + name.length }, offset: from + delta, allowedKinds: kinds
      });
      expect(queryDslPointEvaluationResult(doc, caret)).toBeNull();
    }
    if (grouped) {
      if (statement.kind !== "element") throw new Error("Expected the real materialized declaration");
      const caret = { line, character };
      const expected = {
        elementId: id, statementIndex: index, sourceRevision: map.sourceRevision,
        token: { from, to: from + name.length }, offset: from, allowedKinds: kinds
      };
      const { scopeIndex } = namespace;
      const owner = scopeIndex.scopes.get(scope)!;
      expect(owner.kind).toBe("namespace");
      const openingIndex = owner.openingStatementIndex!;
      const opening = doc.statements[openingIndex]!;
      expect(opening).toMatchObject({ kind: "namespace", name: "B", opensBlock: true });
      expect(owner.parentId).not.toBe(scopeIndex.rootScopeId);
      const declarations = namespace.declarationsByScopeAndName.get(scope)!;
      const authored = declarations.get(name)![0]!;
      const mutateStatement = (replacement: typeof statement) => ({
        ...doc,
        statements: doc.statements.map((entry, i) => i === index ? replacement : entry),
        sourceLexicalNamespace: { ...namespace, declarationsByScopeAndName: new Map([
          ...namespace.declarationsByScopeAndName, [scope, new Map([
            ...declarations, [name, [{ ...authored, statement: replacement }]]
          ])]
        ]) }
      });
      const materialized = doc.sourceElementsByStatementIndex.get(index);
      if (materialized?.type !== "materializedLine" && materialized?.type !== "materializedPath") {
        throw new Error("Expected the actual lowered materialized element");
      }
      const mismatches = [
        ["element type", { ...doc, sourceElementsByStatementIndex: new Map([
          ...doc.sourceElementsByStatementIndex, [index, { ...materialized,
            type: materialized.type === "materializedLine" ? "materializedPath" as const : "materializedLine" as const }]
        ]) }],
        ["category", mutateStatement({ ...statement, category: type === "materializedLine" ? "path" : "line" })],
        ["construction", mutateStatement({ ...statement, construction: "segment" })],
        ["non-opening Group", { ...doc, statements: doc.statements.map((entry, i) =>
          i === openingIndex ? { ...entry, opensBlock: false } : entry) }],
        ["false Group parent", { ...doc, sourceLexicalNamespace: { ...namespace, scopeIndex: {
          ...scopeIndex, scopes: new Map([...scopeIndex.scopes, [scope, { ...owner, parentId: scopeIndex.rootScopeId }]])
        } } }]
      ] as const;
      for (const [label, candidate] of mismatches) {
        expect(queryDslDrawableEvaluationResult(doc, caret), label).toEqual(expected);
        expect(queryDslDrawableEvaluationResult(candidate, caret), label).toBeNull();
        expect(queryDslPointEvaluationResult(candidate, caret), label).toBeNull();
      }
    }
    for (const at of [indent.length, character + name.length + 1, lines[line]!.indexOf("source: ") + 8]) {
      expect(queryDslDrawableEvaluationResult(doc, { line, character: at })).toBeNull();
    }
    seen.add(id);
  }
  expect(seen.size).toBe(2);
});

it.each([
  ["line", "const Source: path = segment(start: (0,0), end: (10,0))"],
  ["path", "const Source: point = coordinate(x: 0, y: 0)"],
  ["path", "const Source: path? = none"]
])("#2199 does not turn an unsupported %s materialization operand into an admitted destination", (category, operand) => {
  const lines = ["nui 1", operand, `${category} Destination = from(source: Source)`];
  const source = lines.join("\n");
  const result = compileFreshCanonicalText(source);
  expect(result.diagnostics.some(diagnostic => diagnostic.severity === "error")).toBe(true);
  expect(createNuiLanguageSession(source, { stagedRootScalarReferenceRoles: true }).runtimeEvaluationSnapshot()).toBeNull();
  expect(queryDslDrawableEvaluationResult(result.currentCompiled, { line: 2, character: lines[2]!.indexOf("Destination") })).toBeNull();
});


it("#2368 derives opted-in length presentation from the validated selected typed node only", () => {
  const lines = ["nui 1", "const items: number[] = [2,7]", "const Count: number = items.length",
    "line AB = segment(start: (0,0), end: (3,4))", "const Width: number = AB#length",
    "const Plain: number = 2"];
  const doc = compiled(lines.join("\r\n"), true);
  const id = doc.statementMap!.elementIdByStatementIndex.get(doc.statements.findIndex(row => row.name === "AB"));
  expect(id).toEqual(expect.any(String));
  for (const [line, token, value, expression, metadata] of [
    [2, "items", 2, "items.length", { kind: "array" }],
    [2, "length", 2, "items.length", { kind: "array" }],
    [4, "length", 5, "AB#length", { kind: "drawable", elementId: id }]
  ] as const) {
    const target = queryDslEvaluationResult(doc, { line, character: lines[line]!.indexOf(token) })!;
    const proof = { kind: "number", value } as const;
    const selector = target.selector!;
    const result: ScalarInspectionResult = { selector, status: "ok", ownerRoot: proof,
      nodes: [{ path: [], span: selector.targetSpan, value: proof }] };
    expect(readDslScalarInspectionRows(doc, target, result, proof)).toEqual([{ expression, value: proof }]);
    expect(readDslScalarInspectionRows(doc, target, result, proof, { includeLength: true }))
      .toEqual([{ expression, value: proof, lengthPresentation: metadata }]);
    expect(readDslScalarInspectionRows(doc, target, { ...result, nodes: [{ ...result.nodes[0]!,
      span: { ...selector.targetSpan, end: selector.targetSpan.end - 1 } }] }, proof, { includeLength: true })).toBeNull();
  }
});

it("#2381 attests documentation only when the selected node is the public scalar leaf", () => {
  const lines = ["nui 1", "module Piece() {", "  const Width: number = 11", "  export {",
    "    /// @en", "    /// Width to sew.", "    SeamAllowance: Width,", "  }", "}",
    "instance Pattern = Piece()", "const Total: number = Pattern.SeamAllowance + 2"];
  const doc = compiled(lines.join("\n"));
  expect(doc.diagnostics).toEqual([]);
  const at = (token: string) => queryDslEvaluationResult(doc, { line: 10, character: lines[10]!.indexOf(token) });
  const spelling = "Pattern.SeamAllowance";
  const start = lines[10]!.indexOf(spelling);
  const atOffset = (character: number, artifact = doc) => queryDslEvaluationResult(artifact, { line: 10, character });
  const proof = atOffset(start);
  for (const character of [start, start + 3, lines[10]!.indexOf("SeamAllowance"), start + spelling.length]) {
    const publicLeaf = atOffset(character);
    expect(publicLeaf?.expression).toBe(spelling);
    expect(publicLeaf?.selector?.targetPath).toEqual([{ role: "left" }]);
    expect(publicLeaf?.selector).toEqual(proof?.selector);
    expect(publicLeaf?.moduleExport).toEqual(proof?.moduleExport);
    expect(publicLeaf?.moduleExportDocumentation?.variants).toEqual([{ locale: "en", markdown: "Width to sew." }]);
  }
  for (const token of ["Total", "+", "2"]) {
    expect(at(token)).not.toBeNull();
    expect(at(token)?.moduleExportDocumentation).toBeUndefined();
  }
  expect(atOffset(start - 1)?.moduleExportDocumentation).toBeUndefined();
  expect(atOffset(start + spelling.length + 1)?.moduleExportDocumentation).toBeUndefined();

  const semantics = doc.moduleSemanticAnalysis!;
  const owner = semantics.rootScalarExpressionsByStatementId.get(proof!.owner.statementId)!;
  const references = owner.expression.references;
  const slot = references.find(reference => reference.target?.kind === "deferredModuleScalarExport")!;
  expect(slot).toBeDefined();
  const ambiguous = { ...doc, moduleSemanticAnalysis: {
    ...semantics, rootScalarExpressionsByStatementId: new Map([
      ...semantics.rootScalarExpressionsByStatementId,
      [proof!.owner.statementId, { ...owner, expression: { ...owner.expression, references: [...references, slot] } }]
    ])
  } };
  expect(atOffset(start, ambiguous)).toBeNull();
});

it.each([false, true])("#2367 S1 proves the authored call, argument spans and exact occurrence before production edits (group=%s)", grouped => {
  const row = grouped ? "  point Observed = from(source: P)" : "point Observed = from(source: P)";
  const lines = ["nui 1", "// 🧵", "const P: point = coordinate(x: 3, y: 4)",
    ...(grouped ? ["namespace G {", row, "}"] : [row])];
  const doc = compiled(lines.join("\r\n"), true);
  expect(doc.diagnostics).toEqual([]);
  const index = doc.statements.findIndex(statement => statement.name === "Observed");
  const sourceIndex = doc.statements.findIndex(statement => statement.name === "P");
  const map = doc.statementMap!;
  const destination = map.statementIdByStatementIndex!.get(index)!;
  const sourceId = map.statementIdByStatementIndex!.get(sourceIndex)!;
  expect(destination).not.toBe(sourceId);
  expect(map.statementIndexByStatementId!.get(sourceId)).toBe(sourceIndex);
  const statement = doc.statements[index]!;
  expect(statement.kind).toBe("element");
  if (statement.kind !== "element") throw new Error("expected authored destination");
  const logical = doc.spans.logicalStatementByRangeFrom.get(statement.documentRange.from)!;
  const begin = statement.keywordSpan.start;
  const parsed = parseDslCallStatement(logical.logicalText.slice(begin));
  expect(parsed.diagnostics).toEqual([]);
  expect(parsed.statement).toMatchObject({
    construction: "from", constructionSpan: { start: 17, end: 21 },
    args: [{ key: "source", keySpan: { start: 22, end: 28 }, value: "P", valueSpan: { start: 30, end: 31 } }]
  });
  const start = lines.slice(0, lines.indexOf(row)).join("\n").length + 1;
  for (const [span, text] of [[parsed.statement!.constructionSpan!, "from"], [parsed.statement!.args[0]!.keySpan!, "source"],
    [parsed.statement!.args[0]!.valueSpan, "P"]] as const) {
    const from = start + (grouped ? 2 : 0) + span.start;
    expect(physicalSpanForLogicalRange(doc.spans.sourceMap, logical, { start: begin + span.start, end: begin + span.end }))
      .toEqual({ sourceRevision: map.sourceRevision, segments: [{ from, to: from + text.length }] });
    expect(doc.spans.sourceMap.source.slice(from, from + text.length)).toBe(text);
  }
  const operandSpan = { start: 30 + begin, end: 31 + begin };
  expect(statement.payloadSpans.source).toEqual(operandSpan);
  expect(statement.attrs).toMatchObject([{ key: "source", value: "P", keyStart: 22 + begin,
    valueStart: operandSpan.start, valueEnd: operandSpan.end }]);
  const analysis = doc.moduleSemanticAnalysis ?? doc.sourceSemanticAnalysis;
  expect(analysis?.rootGeometryReferencesByStatementId.get(destination)).toMatchObject([{
    parameterKey: "source", span: operandSpan, reference: {
      source: "P", nameSpan: operandSpan, resolution: "resolved",
      target: { kind: "geometryValue", statementId: sourceId, statementIndex: sourceIndex,
        declaredInterfaceType: "point", backingTarget: null, ownerModuleDefinitionStatementId: null }
    }
  }]);
  const id = map.elementIdByStatementIndex.get(index)!;
  expect(doc.geometryInputTargetsByElementId?.get(id)?.get("source")).toMatchObject({
    kind: "geometryValue", occurrence: { sourceStatementId: sourceId, instancePath: [] }
  });
});

it.each([false, true])("#2367 selects the authored call/key/operand, not a nearby name (group=%s)", grouped => {
  const syntax = "point Observed = from(source: P)";
  const lines = ["nui 1", "// UTF-16 🧵", "const P: point = coordinate(x: 3, y: 4)",
    "const Twin: point = coordinate(x: 3, y: 4)", ...(grouped ? ["namespace G {"] : [])];
  const line = lines.length;
  const row = (grouped ? "  " : "") + syntax;
  lines.push(row, ...(grouped ? ["}"] : []));
  const doc = compiled(lines.join("\r\n"), true);
  const mapping = doc.statementMap!;
  const statementIndex = doc.statements.findIndex(s => s.name === "Observed");
  const elementId = mapping.elementIdByStatementIndex.get(statementIndex);
  const destinationStatementId = mapping.statementIdByStatementIndex!.get(statementIndex);
  const sourceId = mapping.statementIdByStatementIndex!.get(doc.statements.findIndex(s => s.name === "P"));
  expect(sourceId).toBeTruthy();
  expect(destinationStatementId).not.toBe(sourceId);
  const lineStart = lines.slice(0, line).join("\n").length + 1;
  for (const [role, lexeme] of [["construction", "from"], ["argument", "source"], ["reference", "P"]] as const) {
    const col = row.indexOf(lexeme);
    for (const delta of [...new Set([0, Math.min(1, lexeme.length), lexeme.length])]) {
      expect(queryDslMaterializedPointOperandEvaluationResult(doc, { line, character: col + delta })).toEqual({
        role, elementId, destinationStatementId, statementIndex, sourceRevision: mapping.sourceRevision,
        token: { from: lineStart + col, to: lineStart + col + lexeme.length }, offset: lineStart + col + delta,
        ...(role === "construction" ? {} : { occurrence: { sourceStatementId: sourceId, instancePath: [] } })
      });
    }
  }
  for (const column of [row.indexOf("Observed"), row.indexOf(":" ) + 1, row.indexOf("visible"), row.indexOf("false")]) {
    expect(queryDslMaterializedPointOperandEvaluationResult(doc, { line, character: column })).toBeNull();
  }
});

it.each([
  ["const P: point = coordinate(x: 3, y: 4)", "line Seed = segment(start: (0, 0), end: (9, 0))", "Seed#start"],
  ["const P: point = coordinate(x: 3, y: 4)", "const Alias: point = P", "Alias"],
  ["const P: point = coordinate(x: 3, y: 4)", "point Drawn = coordinate(x: 8, y: 9)", "Drawn"]
])("#2367 does not admit a different operand form (%s %s %s)", (p, other, operand) => {
  const row = "point Observed = from(source: " + operand + ")";
  const doc = compiled(["nui 1", p, other, row].join("\n"), true);
  expect(queryDslMaterializedPointOperandEvaluationResult(doc, { line: 3, character: row.indexOf("from") })).toBeNull();
});

it("#2367 fails closed on stale revision, wrong lowered occurrence, and conflicting semantic name span", () => {
  const lines = ["nui 1", "const P: point = coordinate(x: 3, y: 4)",
    "const Twin: point = coordinate(x: 3, y: 4)", "point Observed = from(source: P)"];
  const doc = compiled(lines.join("\n"), true);
  const caret = { line: 3, character: lines[3]!.lastIndexOf("P") };
  const current = queryDslMaterializedPointOperandEvaluationResult(doc, caret);
  expect(current?.role).toBe("reference");
  if (!current || current.role !== "reference") throw new Error("missing authored exact operand");
  const mapping = doc.statementMap!;
  const other = mapping.statementIdByStatementIndex!.get(doc.statements.findIndex(s => s.name === "Twin"))!;
  expect(other).not.toEqual(current.occurrence.sourceStatementId);
  const changed = new Map(doc.geometryInputTargetsByElementId);
  changed.set(current.elementId, new Map([["source", {
    kind: "geometryValue", geometryType: "point", occurrence: { sourceStatementId: other, instancePath: [] }
  }]]));
  expect(queryDslMaterializedPointOperandEvaluationResult({ ...doc, geometryInputTargetsByElementId: changed }, caret)).toBeNull();
  expect(queryDslMaterializedPointOperandEvaluationResult({ ...doc, statementMap: {
    ...mapping, sourceRevision: mapping.sourceRevision + 1
  } }, caret)).toBeNull();

  const semantic = doc.moduleSemanticAnalysis!;
  const sites = new Map(semantic.rootGeometryReferencesByStatementId);
  const original = sites.get(current.destinationStatementId)![0]!;
  expect(original.runtimeOnly).not.toBe(true);
  sites.set(current.destinationStatementId, [{ ...original, runtimeOnly: true }]);
  const runtimeOnly = { ...doc, moduleSemanticAnalysis: {
    ...semantic, rootGeometryReferencesByStatementId: sites
  } };
  for (const text of ["from", "source", "P"]) {
    const siteCaret = { line: 3, character: lines[3]!.lastIndexOf(text) };
    expect(queryDslMaterializedPointOperandEvaluationResult(doc, siteCaret)).not.toBeNull();
    expect(queryDslMaterializedPointOperandEvaluationResult(runtimeOnly, siteCaret)).toBeNull();
  }
  const originalSpan = original.reference.nameSpan!;
  sites.set(current.destinationStatementId, [{ ...original, reference: { ...original.reference,
    nameSpan: { start: originalSpan.start - 1, end: originalSpan.end }
  } }]);
  expect(queryDslMaterializedPointOperandEvaluationResult({ ...doc, moduleSemanticAnalysis: {
    ...semantic, rootGeometryReferencesByStatementId: sites
  } }, caret)).toBeNull();
});

it("#2367 S2 selects only the exact authored materialized line stage and immutable path operand", () => {
  const rows = [
    "nui 1", "// 🧵", "line Edge = segment(start: (0, 0), end: (10, 0))",
    "line Peer = segment(start: (0, 0), end: (10, 0))",
    "move Edge(from: (0, 0), to: (4, 5))", "line Read = from(source: Edge)",
    "path ReadAsPath = from(source: Edge)", "move Edge(from: (0, 0), to: (100, 200))",
    "const P: path = polyline(points: [(0, 0), (4, 0), (4, 3)], closed: false)", "path Route = from(source: P)",
    "namespace G {", "  line OutsideScope = from(source: Edge)", "}"
  ];
  const doc = compiled(rows.join("\r\n"), true);
  expect(doc.diagnostics).toEqual([]);
  const ii = (name: string) => doc.statements.findIndex(s => s.name === name);
  const statementId = (name: string) => doc.statementMap!.statementIdByStatementIndex!.get(ii(name))!;
  const id = (name: string) => doc.statementMap!.elementIdByStatementIndex.get(ii(name))!;
  const read = (line: number, character: number, current = doc) =>
    queryDslMaterializedGeometryOperandEvaluationResult(current, {line, character});
  const stagePath = ["$prefix:3"];
  for (const [line, name, operand, source] of [
    [5, "Read", "Edge", { kind: "drawable", elementId: id("Edge"), stagePath }],
    [6, "ReadAsPath", "Edge", { kind: "drawable", elementId: id("Edge"), stagePath }],
    [9, "Route", "P", { kind: "geometryValue", occurrence: {sourceStatementId: statementId("P"), instancePath: []} }]
  ] as const) {
    expect(queryDslDrawableEvaluationResult(doc, {line, character: rows[line]!.indexOf(name)}))
      .toMatchObject({elementId: id(name)});
    const physicalLineStart = rows.slice(0, line).join("\n").length + 1;
    for (const [role, token] of [["construction", "from"], ["argument", "source"], ["reference", operand]] as const) {
      const start = rows[line]!.lastIndexOf(token);
      for (const delta of new Set([0, 1, token.length])) expect(read(line, start + delta)).toMatchObject({
        destinationStatementId: statementId(name), elementId: id(name), role, source,
        token: {from: physicalLineStart + start, to: physicalLineStart + start + token.length}
      });
    }
    expect(read(line, rows[line]!.indexOf("="))).toBeNull();
  }
  expect(read(11, rows[11]!.indexOf("source"))).toBeNull();
  const wrongTarget = (override: {elementId?: string; stagePath?: string[]}) => {
    const map = new Map(doc.geometryInputTargetsByElementId);
    const parameters = new Map(map.get(id("Read")));
    const lowered = parameters.get("source");
    if (!lowered || !("kind" in lowered) || lowered.kind !== "drawable") throw new Error("Missing drawable lowering");
    expect(lowered).toMatchObject({ elementId: id("Edge"), sourceText: "Edge", stagePath });
    parameters.set("source", {...lowered, ...override});
    map.set(id("Read"), parameters);
    return {...doc, geometryInputTargetsByElementId: map};
  };
  const source = rows[5]!.indexOf("source");
  expect(read(5, source, wrongTarget({}))).toMatchObject({source: {kind: "drawable", elementId: id("Edge"), stagePath}});
  expect(read(5, source, wrongTarget({elementId: id("Peer")}))).toBeNull();
  expect(read(5, source, wrongTarget({stagePath: ["final"]}))).toBeNull();
  const semantic = doc.moduleSemanticAnalysis ?? doc.sourceSemanticAnalysis;
  if (!semantic) throw new Error("Missing authored source proof");
  const sites = new Map(semantic.rootGeometryReferencesByStatementId);
  const statement = statementId("Read");
  const references = sites.get(statement)!;
  expect(references).toHaveLength(1);
  sites.set(statement, references.map(site => {
    const resolved = site.reference.target;
    if (resolved?.kind !== "sourceGeometry") throw new Error("Not the exact source geometry reference");
    return {...site, reference: {...site.reference, target: {...resolved, stagePath: ["final"]}}};
  }));
  expect(read(5, source, {...wrongTarget({stagePath: ["final"]}), moduleSemanticAnalysis: {
    ...semantic, rootGeometryReferencesByStatementId: sites
  }})).toBeNull();
});

it("#2367 S3 accepts same-scope authored ordinary Group operands without admitting outer or qualified paths", () => {
  const rows = ["nui 1", "line Outer = segment(start: (0,0), end: (10,0))", "namespace G {",
    "  line Edge = segment(start: (0,0), end: (10,0))", "  move Edge(from: (0,0), to: (4,5))",
    "  const Round: path = arc(center: (0,0), radius: 10, start: 0, end: 90, direction: @counterclockwise)",
    "  path A = from(source: Edge)", "  path B = from(source: Round)",
    "  path C = from(source: Outer)", "}"];
  const doc = compiled(rows.join("\r\n"), true);
  expect(doc.diagnostics).toEqual([]);
  const idx = (name: string) => doc.statements.findIndex(s => s.name === name);
  const read = (line: number, token: string) => queryDslMaterializedGeometryOperandEvaluationResult(doc, {
    line, character: rows[line]!.lastIndexOf(token)
  });
  const sid = (name: string) => doc.statementMap!.statementIdByStatementIndex!.get(idx(name))!;
  const id = (name: string) => doc.statementMap!.elementIdByStatementIndex.get(idx(name))!;
  for (const [line, token, name, role, source] of [
    [6, "from", "A", "construction", {kind:"drawable", elementId: id("Edge"), stagePath:["$prefix:4"]}],
    [6, "source", "A", "argument", {kind:"drawable", elementId: id("Edge"), stagePath:["$prefix:4"]}],
    [7, "Round", "B", "reference", {kind:"geometryValue", occurrence:{sourceStatementId:sid("Round"), instancePath:[]}}]
  ] as const) expect(read(line, token)).toMatchObject({
    destinationStatementId: sid(name), elementId: id(name), role, source
  });
  expect(read(8, "Outer")).toBeNull();
  const map = new Map(doc.geometryInputTargetsByElementId);
  const parameters = new Map(map.get(id("B")));
  const lowered = parameters.get("source");
  if (!lowered || !("kind" in lowered) || lowered.kind !== "geometryValue") throw new Error("Missing immutable lowering");
  expect(lowered.occurrence).toEqual({sourceStatementId: sid("Round"), instancePath: []});
  parameters.set("source", {...lowered, occurrence: {...lowered.occurrence, runtimeGeneration: 1}});
  map.set(id("B"), parameters);
  expect(queryDslMaterializedGeometryOperandEvaluationResult({...doc, geometryInputTargetsByElementId: map},
    {line: 7, character: rows[7]!.lastIndexOf("Round")})).toBeNull();
});

it("#2367 S3 admits a same-Group direct arc construction without opening cross-scope uses", () => {
  const rows = ["nui 1", "line Outer = segment(start: (0,0), end: (5,0))", "namespace G {",
    "  const Arc: path = arc(center: (0,0), radius: 10, start: 0, end: 90, direction: @counterclockwise)",
    "  path Result = from(source: Arc)", "  path CrossScope = from(source: Outer)", "}"];
  const doc = compiled(rows.join("\r\n"), true);
  expect(doc.diagnostics).toEqual([]);
  const id = doc.statementMap!.statementIdByStatementIndex!.get(doc.statements.findIndex(s => s.name === "Arc"))!;
  for (const [token, role] of [["from", "construction"], ["source", "argument"], ["Arc", "reference"]] as const) {
    const start = rows[4]!.lastIndexOf(token);
    for (const delta of new Set([0, 1, token.length])) {
      expect(queryDslMaterializedGeometryOperandEvaluationResult(doc, {line: 4, character: start + delta}))
        .toMatchObject({ role, source: { kind: "geometryValue", occurrence: { sourceStatementId: id, instancePath: [] } } });
    }
  }
  expect(queryDslMaterializedGeometryOperandEvaluationResult(doc, {line: 5, character: rows[5]!.indexOf("source")})).toBeNull();
});

it("#2367 S4 selects only the exact ordinary direct callee, including CRLF Unicode shadowing", () => {
  const lines = ["nui 1", "point 針 = coordinate(x: 30, y: 40)", "namespace G {",
    "  point 針 = coordinate(", "    x: 3, y: 4)", "}", "const Seed: point = coordinate(x: 3, y: 4)",
    "point Copy = from(source: Seed)", 'text Text = label(text: "coordinate", anchor: (0,0), size: 4)',
    "for i in range(min: 0, max: 1, step: 1) {", "  point Loop = coordinate(x: i, y: 0)", "}",
    "if (true) {", "  point Conditional = coordinate(x: 1, y: 0)", "}"];
  const doc = compiled(lines.join("\r\n"), true);
  const at = (line: number, token: string, delta = 0) =>
    queryDslDirectConstructionEvaluationResult(doc, { line, character: lines[line]!.indexOf(token) + delta });
  const expected = at(3, "coordinate")!;
  expect(expected.allowedKinds).toEqual(["point"]);
  expect(doc.spans.sourceMap.source.slice(expected.token.from, expected.token.to)).toBe("coordinate");
  expect(expected.elementId).not.toBe(at(1, "coordinate")?.elementId);
  expect(at(3, "coordinate", 1)?.elementId).toBe(expected.elementId);
  expect(at(3, "coordinate", "coordinate".length)?.elementId).toBe(expected.elementId);
  expect(expected.destinationStatementId).toBe(doc.statementMap?.statementIdByStatementIndex?.get(expected.statementIndex));
  for (const [line, token] of [[3, "針"], [4, "x"], [4, "3"], [6, "coordinate"], [7, "from"],
    [8, "label"], [8, "coordinate"], [10, "coordinate"], [13, "coordinate"]] as const) {
    expect(at(line, token), `${line}:${token}`).toBeNull();
  }
  const changed = { ...doc, statementMap: { ...doc.statementMap!, sourceRevision: doc.statementMap!.sourceRevision + 1 } };
  expect(queryDslDirectConstructionEvaluationResult(changed, { line: 3, character: lines[3]!.indexOf("coordinate") })).toBeNull();
  const wrongElement = { ...doc, sourceElementsByStatementIndex: new Map(doc.sourceElementsByStatementIndex) };
  wrongElement.sourceElementsByStatementIndex.set(expected.statementIndex, doc.sourceElementsByStatementIndex.get(at(1, "coordinate")!.statementIndex)!);
  expect(queryDslDirectConstructionEvaluationResult(wrongElement, { line: 3, character: lines[3]!.indexOf("coordinate") })).toBeNull();
});

it("#2367 S5 admits only exact drawable point callees at their authored scope", () => {
  const lines = ["nui 1", "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 10, y: 0)",
    "line H = segment(start: A, end: B)", "line V = segment(start: (4,-5), end: (4,5))",
    "point 針 = offset(from: A, dx: 2, dy: 3)", "namespace 試験 {",
    "  point 針 = offset(from: A, dx: 2, dy: 3)", "  point P = polar(from: A, angle: 0, distance: 5)",
    "  point R = between(start: A, end: B, ratio: 0.25)",
    "  point T = onLine(from: H#end, distance: 3)",
    "  point I = intersection(line1: H, line2: V)", "}",
    "const Seed: point = offset(from: A, dx: 2, dy: 3)",
    "for i in range(min: 0, max: 1, step: 1) {",
    "  point Generated = offset(from: A, dx: i, dy: 3)", "}",
    "if (true) {", "  point Conditional = polar(from: A, angle: 0, distance: 5)", "}",
    "// offset(from: A, dx: 2, dy: 3)"];
  const doc = compiled(lines.join("\r\n"), true);
  const at = (line: number, token: string, delta = 0, input = doc) =>
    queryDslDirectConstructionEvaluationResult(input, { line, character: lines[line]!.indexOf(token) + delta });
  const root = at(5, "offset")!;
  const grouped = at(7, "offset")!;
  expect(grouped.elementId).not.toBe(root.elementId);
  for (const [line, token] of [[5, "offset"], [7, "offset"], [8, "polar"], [9, "between"],
    [10, "onLine"], [11, "intersection"]] as const) {
    const first = at(line, token)!;
    expect(first.allowedKinds).toEqual(["point"]);
    expect(doc.spans.sourceMap.source.slice(first.token.from, first.token.to)).toBe(token);
    expect(first.destinationStatementId).toBe(doc.statementMap?.statementIdByStatementIndex?.get(first.statementIndex));
    expect(at(line, token, 1)?.elementId).toBe(first.elementId);
    expect(at(line, token, token.length)?.elementId).toBe(first.elementId);
    expect(at(line, token, token.length + 1)).toBeNull();
  }
  for (const [line, token] of [[7, "針"], [8, "angle:"], [9, "ratio:"], [10, "distance:"], [11, "line1:"],
    [13, "offset"], [15, "offset"], [18, "polar"], [20, "offset"]] as const) {
    expect(at(line, token)).toBeNull();
  }
  const stale = { ...doc, statementMap: { ...doc.statementMap!, sourceRevision: doc.statementMap!.sourceRevision + 1 } };
  expect(at(7, "offset", 0, stale)).toBeNull();
  const wrongOwner = { ...doc, sourceElementsByStatementIndex: new Map(doc.sourceElementsByStatementIndex) };
  wrongOwner.sourceElementsByStatementIndex.set(grouped.statementIndex, doc.sourceElementsByStatementIndex.get(root.statementIndex)!);
  expect(at(7, "offset", 0, wrongOwner)).toBeNull();
  const wrongKind = { ...doc, sourceElementsByStatementIndex: new Map(doc.sourceElementsByStatementIndex) };
  const coordinate = at(1, "coordinate")!;
  wrongKind.sourceElementsByStatementIndex.set(grouped.statementIndex, doc.sourceElementsByStatementIndex.get(coordinate.statementIndex)!);
  expect(at(7, "offset", 0, wrongKind)).toBeNull();
});

it("#2154 selects only a proven authored required scalar field token", () => {
  const lines = [
    "nui 1", "record Config(amount: number, label: string, inherited: number = 8)",
    'const cfg: Config = Config(amount: 12, label: "")',
    "const alias: Config = cfg", "const direct: number = cfg.amount",
    "const mixed: number = cfg.amount + 1", "const inheritedRead: number = cfg.inherited",
    "const aliasRead: number = alias.amount", "namespace Front {",
    '  const cfg: Config = Config(amount: 19, label: "ok")',
    "  const sameName: number = cfg.amount", "}"
  ];
  const result = compileFreshCanonicalText(lines.join("\r\n"));
  if (result.status === "fatal") throw Error("record fixture did not compile");
  expect(result.diagnostics).toEqual([]);
  const doc = result.doc;
  const at = (line: number, token: string) => queryDslEvaluationResult(doc, { line, character: lines[line]!.indexOf(token) });
  const direct = at(4, "amount");
  expect(direct?.expression).toBe("cfg.amount");
  expect(doc.spans.sourceMap.source.slice(direct!.token.from, direct!.token.to)).toBe("amount");
  expect(direct?.reference?.type).toBe("number");
  expect(direct?.reference?.versionId).toBe(direct?.reference?.statementId);
  expect(direct?.owner.statementId).not.toBe(direct?.reference?.statementId);
  expect(direct?.selector?.targetPath).toEqual([]);

  const analysis = doc.bindingAnalysis!;
  const graph = analysis.graph;
  const edges = graph.edgesByFromBindingId.get(direct!.owner.bindingId)!;
  const duplicates = new Map(graph.edgesByFromBindingId).set(direct!.owner.bindingId, [edges[0]!, ...edges]);
  const caret = { line: 4, character: lines[4]!.indexOf("amount") };
  expect(queryDslEvaluationResult({ ...doc, bindingAnalysis: { ...analysis, graph: {
    ...graph, edgesByFromBindingId: duplicates
  } } }, caret)).toBeNull();
  const missing = new Map(graph.edgesByFromBindingId);
  missing.delete(direct!.owner.bindingId);
  expect(queryDslEvaluationResult({ ...doc, bindingAnalysis: { ...analysis, graph: {
    ...graph, edgesByFromBindingId: missing
  } } }, caret)).toBeNull();

  const nested = at(5, "amount");
  expect(nested?.selector?.targetPath).toEqual([{ role: "left" }]);
  expect(nested?.expression).toBe("cfg.amount");
  expect(at(5, "+")?.selector?.targetPath).toEqual([]);
  expect(at(5, "1")?.expression).toBe("1");
  const inside = at(10, "amount");
  expect(inside?.reference?.bindingId).toBeTruthy();
  expect(inside?.reference?.bindingId).not.toBe(direct?.reference?.bindingId);
  expect(at(4, "cfg")).toBeNull();
  const inherited = at(6, "inherited");
  expect(inherited?.expression).toBe("cfg.inherited");
  expect(inherited?.reference?.bindingId).not.toBe(direct?.reference?.bindingId);
  const alias = at(7, "amount");
  expect(alias?.expression).toBe("alias.amount");
  expect(alias?.reference?.bindingId).toBe(direct?.reference?.bindingId);

  const semantic = doc.moduleSemanticAnalysis ?? doc.sourceSemanticAnalysis!;
  const aliasIndex = doc.statements.findIndex(statement => statement.name === "alias");
  const aliasId = doc.statementMap!.statementIdByStatementIndex!.get(aliasIndex)!;
  const aliasEvidence = semantic.rootRecordValuesByStatementId.get(aliasId)!;
  if (aliasEvidence.valueExpression?.kind !== "reference" || aliasEvidence.target?.kind !== "recordValue") {
    throw new Error("missing authored alias provenance");
  }
  const cycle = new Map(semantic.rootRecordValuesByStatementId).set(aliasId, {
    ...aliasEvidence, valueExpression: {
      ...aliasEvidence.valueExpression,
      reference: { ...aliasEvidence.valueExpression.reference, target: aliasEvidence.target }
    }
  });
  const stale = { ...doc, moduleSemanticAnalysis: { ...semantic, rootRecordValuesByStatementId: cycle } };
  expect(queryDslEvaluationResult(stale, { line: 7, character: lines[7]!.indexOf("amount") })).toBeNull();
  expect(queryDslEvaluationResult(stale, caret)?.reference?.bindingId).toBe(direct?.reference?.bindingId);

  const namespace = doc.sourceLexicalNamespace!;
  const records = namespace.recordSemanticAnalysis!;
  const definitionId = doc.statementMap!.statementIdByStatementIndex!.get(1)!;
  const definition = records.definitionsByStatementId.get(definitionId)!;
  const ambiguousDefinitions = new Map(records.definitionsByStatementId).set(definitionId, {
    ...definition, fields: [...definition.fields, definition.fields[0]!]
  });
  expect(queryDslEvaluationResult({ ...doc, sourceLexicalNamespace: { ...namespace, recordSemanticAnalysis: {
    ...records, definitionsByStatementId: ambiguousDefinitions
  } } }, caret)).toBeNull();
});

it("#2168 uses one work cap for nested alias token, AST and exact evidence checks", () => {
  const lines = ["nui 1", "record Size(value: number)", "record Pair(size: Size)",
    "const nested: Pair = Pair(size: Size(value: 42))", "const alias: Pair = nested",
    "const observed: number = alias.size.value + 1"];
  const result = compileFreshCanonicalText(lines.join("\n"));
  if (result.status === "fatal") throw new Error("missing compiler-backed test fixture");
  const doc = result.doc;
  const caret = { line: 5, character: lines[5]!.indexOf("value") + 2 };
  const expected = queryDslEvaluationResult(doc, caret);
  expect(expected?.expression).toBe("alias.size.value");
  expect(expected?.selector?.targetPath).toEqual([{ role: "left" }]);
  const analysis = doc.bindingAnalysis!;
  const graph = analysis.graph;
  const bindingId = expected!.owner.bindingId;
  const edges = graph.edgesByFromBindingId.get(bindingId)!;
  expect(edges).toHaveLength(1);
  const selected = (replaced: typeof edges) => queryDslEvaluationResult({
    ...doc, bindingAnalysis: { ...analysis, graph: { ...graph,
      edgesByFromBindingId: new Map(graph.edgesByFromBindingId).set(bindingId, replaced)
    } }
  }, caret);
  expect(selected([edges[0]!, edges[0]!])).toBeNull();
  expect(selected([{ ...edges[0]!, toBindingId: bindingId }])).toBeNull();
  const versions = doc.bindingVersions!;
  const backingVersionId = versions.versionIdsByBindingId.get(edges[0]!.toBindingId)![0]!;
  const backingVersion = versions.versionsById.get(backingVersionId)!;
  const wrongBacking = new Map(versions.versionsById).set(backingVersionId, {
    ...backingVersion, bindingId
  });
  expect(queryDslEvaluationResult({ ...doc, bindingVersions: {
    ...versions, versionsById: wrongBacking
  } }, caret)).toBeNull();

  const semantic = (doc.moduleSemanticAnalysis ?? doc.sourceSemanticAnalysis)!;
  const statementId = expected!.owner.statementId;
  const site = semantic.rootScalarExpressionsByStatementId.get(statementId)!;
  const properties = site.expression.geometryProperties;
  const unrelated = { ...properties[0]!, span: { start: 0, end: 1 }, target: null };
  const withProperties = (geometryProperties: typeof properties) => ({
    ...doc, moduleSemanticAnalysis: { ...semantic,
      rootScalarExpressionsByStatementId: new Map(semantic.rootScalarExpressionsByStatementId).set(statementId, {
        ...site, expression: { ...site.expression, geometryProperties }
      })
    }
  });

  // Unselected lazy entries do not provide proof, but reading them still
  // consumes the same budget as the nested proof and authored token walk.
  const lazy = { ...edges[0]!, reference: { ...edges[0]!.reference, lazy: true } };
  const padded = (count: number) => [...edges, ...Array<typeof lazy>(count).fill(lazy)];
  const tokenize = vi.spyOn(expressionTokenizer, "tokenizeScalarExpression");
  try {
    expect(selected(padded(19_950))?.selector).toEqual(expected!.selector);
    expect(tokenize).toHaveBeenCalledTimes(1);
    tokenize.mockClear();
    // A scan with no record hit still shares its work with selection.
    const plus = { line: caret.line, character: lines[5]!.indexOf("+") };
    expect(queryDslEvaluationResult(withProperties([unrelated]), plus)?.selector?.targetPath).toEqual([]);
    tokenize.mockClear();
    expect(queryDslEvaluationResult(withProperties(Array(20_000).fill(unrelated)), plus)).toBeNull();
    expect(tokenize).not.toHaveBeenCalled();
    tokenize.mockClear();
    // When edges leave too little space for the initializer's maximum lexical
    // work, even the first tokenizer call is forbidden.
    expect(selected(padded(19_989))).toBeNull();
    expect(tokenize).not.toHaveBeenCalled();
  } finally {
    tokenize.mockRestore();
  }
});

it("#2168 indexes the same constructor once for distinct authored reads", () => {
  const lines = ["nui 1", "record Size(value: number)", "record Pair(size: Size)",
    "const nested: Pair = Pair(size: Size(value: 42))", "const alias: Pair = nested",
    "const observed: number = nested.size.value + alias.size.value"];
  const result = compileFreshCanonicalText(lines.join("\n"));
  if (result.status === "fatal") throw new Error("missing compiler-backed test fixture");
  const doc = result.doc;
  const at = (textOffset: number) => ({ line: 5, character: textOffset + 2 });
  const left = at(lines[5]!.indexOf("value"));
  const right = at(lines[5]!.lastIndexOf("value"));
  const leftQuery = queryDslEvaluationResult(doc, left);
  const rightQuery = queryDslEvaluationResult(doc, right);
  expect(leftQuery?.selector?.targetPath).toEqual([{ role: "left" }]);
  expect(rightQuery?.selector?.targetPath).toEqual([{ role: "right" }]);
  const semantic = (doc.moduleSemanticAnalysis ?? doc.sourceSemanticAnalysis)!;
  const rootId = doc.statementMap!.statementIdByStatementIndex!.get(3)!;
  const root = semantic.rootRecordValuesByStatementId.get(rootId)!;
  const expression = root.valueExpression;
  if (expression?.kind !== "constructor") throw new Error("missing actual constructor proof");
  const constructor = expression.constructor;
  const field = constructor.fields[0]!;
  const expanded = (fields: typeof constructor.fields) => ({
    ...doc, moduleSemanticAnalysis: { ...semantic,
      rootRecordValuesByStatementId: new Map(semantic.rootRecordValuesByStatementId).set(rootId, {
        ...root, valueExpression: { ...expression, constructor: { ...constructor, fields } }
      })
    }
  });
  const unrelated = { ...field, field: { ...field.field, fieldIndex: -1 } };
  const wide = expanded([...constructor.fields, ...Array<typeof field>(10_200).fill(unrelated)]);
  expect(queryDslEvaluationResult(wide, left)?.selector).toEqual(leftQuery!.selector);
  expect(queryDslEvaluationResult(wide, right)?.selector).toEqual(rightQuery!.selector);
  expect(queryDslEvaluationResult(expanded([...constructor.fields, field]), left)).toBeNull();
});

describe("#2468 directly authored local range selection proof", () => {
  it.each([false, true])("selects only the exact binder and required const (ordered document=%s)", ordered => {
    const prefix = ordered ? [
      "for j in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1", "}"
    ] : [];
    const header = "for i in range(min: 0, max: 1, step: 1) {";
    const body = "  const v: number = i + 12";
    const lines = ["nui 1", ...prefix, header, body, "  point P = coordinate(x: v, y: 0)", "}"];
    const doc = compiled(lines.join("\n"), true);
    const line = 1 + prefix.length;
    const ownerStatementId = doc.statementMap!.statementIdByStatementIndex!.get(line);
    const ownerElementId = doc.statementMap!.elementIdByStatementIndex.get(line);
    const statementId = doc.statementMap!.statementIdByStatementIndex!.get(line + 1);
    const at = (line: number, character: number) => queryDslLocalRangeInspectionSite(doc, { line, character });
    const expected = {
      ownerStatementId, ownerElementId, scopeId: `for:${ownerStatementId}`,
      iterationBindingId: `binding:iteration:${ownerStatementId}`, requiresExecutionOrdering: ordered
    };
    expect(at(line, 4)).toMatchObject({ ...expected, expression: "i", selected: { kind: "binder" } });
    expect(at(line, 5)).toEqual(at(line, 4));
    expect(at(line, header.indexOf("min"))).toBeNull();
    expect(at(line + 1, body.indexOf("v:"))).toMatchObject({
      ...expected, expression: "i + 12",
      selected: { kind: "const-name", bindingId: `binding:${statementId}`, statementId, valueType: "number", targetPath: [] }
    });
    expect(at(line + 1, body.lastIndexOf("12"))).toMatchObject({
      ...expected, expression: "12", selected: { kind: "const-expression", targetPath: [{ role: "right" }], valueType: "number" }
    });
    expect(at(line + 2, 0)).toBeNull();
  });

  it("admits a compiled primitive collection and a source-only enclosing namespace", () => {
    const collection = compiled([
      "nui 1", "const values: number[] = [5, 7]",
      "for i in values {", "  point P = coordinate(x: i, y: 0)", "}"
    ].join("\n"), true);
    const nested = compiled([
      "nui 1", "namespace Panel {", "  for i in range(min: 0, max: 1, step: 1) {",
      "    point P = coordinate(x: i, y: 0)", "  }", "}"
    ].join("\n"), true);
    expect(queryDslLocalRangeInspectionSite(collection, { line: 2, character: 4 })).toMatchObject({
      collection: { valueId: collection.sourceElementsByStatementIndex.get(2)?.type === "forGroup"
        ? collection.statementMap?.statementIdByStatementIndex?.get(1) : undefined, valueType: "number" },
      expression: "i", selected: { kind: "binder" }
    });
    expect(queryDslLocalRangeInspectionSite(nested, { line: 2, character: 6 })).toMatchObject({expression:"i",selected:{kind:"binder"}});
  });
});

describe("#2153 S2a authored geometry cardinality proof", () => {
  it("pairs receiver and property while rejecting inconsistent inventory, paths, and authored scope", () => {
    const lines = ["nui 1", "line Edge = segment(start: (0, 0), end: (3, 0))",
      "const paths: path[] = [Edge]", "const items: number[] = [1]",
      "const result: number = paths.length  // paths.length"];
    const original = compiled(lines.join("\r\n"), true);
    const namespace = original.sourceLexicalNamespace!;
    const arrays = namespace.geometryArraySemanticAnalysis!;
    const [geometry] = arrays.values;
    const [primitive] = arrays.genericValues;
    if (!geometry || !primitive) throw new Error("missing compiled inventories");
    const receiver = lines[4]!.indexOf("paths");
    const property = lines[4]!.indexOf("length");
    const query = (character: number, doc = original) => queryDslEvaluationResult(doc, { line: 4, character });
    const first = query(receiver)!;
    const last = query(property)!;
    expect(first).toMatchObject({ expression: "paths.length", selector: { mode: "ordered", targetPath: [] } });
    expect(last.selector).toEqual(first.selector);
    expect(query(lines[4]!.lastIndexOf("length"))).toBeNull();
    const reject = (doc: typeof original) => {
      expect(query(receiver, doc)).toBeNull();
      expect(query(property, doc)).toBeNull();
    };
    const withArrays = (partial: Partial<typeof arrays>) => ({
      ...original, sourceLexicalNamespace: { ...namespace, geometryArraySemanticAnalysis: { ...arrays, ...partial } },
    });
    reject(withArrays({ valuesByStatementIndex: new Map([[geometry.statementIndex, { ...geometry }]]) }));
    reject(withArrays({ valuesByStatementId: new Map() }));
    for (const alternative of [
      { ...geometry, statementId: "wrong" },
      { ...geometry, statementIndex: geometry.statementIndex - 1 },
      { ...geometry, type: { ...geometry.type, elementType: "line" as const } },
      { ...geometry, ownerModuleDefinitionStatementIndex: 1 },
    ]) {
      reject(withArrays({ valuesByStatementId: new Map([[geometry.statementId, alternative]]),
        valuesByStatementIndex: new Map([[geometry.statementIndex, alternative]]) }));
    }
    reject(withArrays({ genericValuesByStatementIndex: new Map([[geometry.statementIndex, primitive]]) }));
    reject(withArrays({ genericValuesByStatementId: new Map([[geometry.statementId, primitive]]) }));
    const scopeOfStatement = new Map(namespace.scopeIndex.scopeOfStatement);
    scopeOfStatement.delete(geometry.statementIndex);
    reject({ ...original, sourceLexicalNamespace: { ...namespace, scopeIndex: { ...namespace.scopeIndex, scopeOfStatement } } });
    const semantic = (original.moduleSemanticAnalysis ?? original.sourceSemanticAnalysis)!;
    const expressions = new Map(semantic.rootScalarExpressionsByStatementId);
    const owner = first.owner.statementId;
    const originalOwner = expressions.get(owner)!;
    const expression = originalOwner.expression;
    expressions.set(owner, { ...originalOwner, expression: { ...expression,
      geometryProperties: expression.geometryProperties.map(entry => ({
        ...entry, propertySpan: { start: entry.propertySpan.start + 1, end: entry.propertySpan.end },
      })) } });
    reject({ ...original, moduleSemanticAnalysis: undefined,
      sourceSemanticAnalysis: { ...semantic, rootScalarExpressionsByStatementId: expressions } });
  });
});

describe("#2468 D2 compiler-proven direct Module instances", () => {
  const make = () => compiled([
    "nui 1", "module Sample(tag: number) {", "  for i in range(min: 0, max: 1, step: 1) {",
    "    const selected: number = i + tag * 10 + 12", "    point P = coordinate(x: selected, y: tag)",
    "  }", "}", "instance First = Sample(tag: 0)", "instance Second = Sample(tag: 1)"
  ].join("\n"), true);
  const caret = { line: 3, character: 12 };
  it("collects both exact instance owners in scalar execution order independent of census order", () => {
    const doc = make();
    const materialization = doc.moduleMaterialization!;
    const ids = materialization.executionStatements.filter(row => row.origin?.kind === "moduleInstance")
      .map(row => row.runtimeElementId);
    expect(ids).toHaveLength(2);
    const actual = queryDslLocalModuleRangeConstInstances(doc, caret);
    expect(actual?.map(site => site.moduleInstanceId)).toEqual(ids);
    expect(new Set(actual?.map(site => site.ownerStatementId)).size).toBe(2);
    expect(actual?.map(site => site.expression)).toEqual(["i + tag * 10 + 12", "i + tag * 10 + 12"]);
    expect(queryDslLocalModuleRangeConstInstances({...doc, moduleMaterialization: {...materialization,
      instanceBaseGeometrySnapshots: [...materialization.instanceBaseGeometrySnapshots].reverse()}}, caret)).toEqual(actual);
    expect(queryDslLocalRangeInspectionSite(doc, caret)).toBeNull();
  });
  it("rejects an ambiguous compiler execution position rather than falling back to source or census order", () => {
    const doc = make();
    const materialization = doc.moduleMaterialization!;
    const [first, second] = materialization.instanceBaseGeometrySnapshots;
    const positions = new Map(materialization.scalarExecutionPositionByRuntimeElementId);
    positions.set(second!.instanceId, positions.get(first!.instanceId)!);
    expect(queryDslLocalModuleRangeConstInstances({...doc, moduleMaterialization: {...materialization,
      scalarExecutionPositionByRuntimeElementId: positions}}, caret)).toBeNull();
  });
});

describe("#2468 same-parent generated Module admission", () => {
  const header = [
    "nui 1", "module Sample(tag: number) {", "  for i in range(min: 0, max: 1, step: 1) {",
    "    const selected: number = i + tag * 10 + 12",
    "    point P = coordinate(x: selected, y: tag)", "  }", "}"
  ];
  const direct = ["instance A = Sample(tag: 0)"];
  const siblings = [
    "for j in range(min: 1, max: 2, step: 1) {",
    "  instance B = Sample(tag: j)", "  instance C = Sample(tag: j + 10)", "}"
  ];
  const caret = { line: 3, character: 12 };

  it.each([false, true])("recognizes both sites under the same canonical parent (direct last: %s)", directLast => {
    const lines = [...header, ...(directLast ? [...siblings, ...direct] : [...direct, ...siblings])];
    const doc = compiled(lines.join("\n"), true);
    const materialization = doc.moduleMaterialization!;
    const outerId = doc.statementMap.statementIdByStatementIndex?.get(lines.indexOf(siblings[0]!));
    expect(outerId).toBeTruthy();
    const actual = queryDslLocalModuleRangeConstInstances(doc, caret);
    expect(actual).toHaveLength(3);
    const names = actual!.map(site => {
      const origin = materialization.originByRuntimeElementId.get(site.moduleInstanceId!);
      return origin?.kind === "moduleInstance" ? doc.statements[origin.sourceStatementIndex]?.name : undefined;
    });
    expect(names).toEqual(directLast ? ["B", "C", "A"] : ["A", "B", "C"]);
    const nested = actual!.filter(site => site.ancestor);
    expect(nested.map(site => site.ancestor?.ownerId)).toEqual([outerId, outerId]);
    expect(new Set(nested.map(site => site.ownerElementId)).size).toBe(2);
    expect(new Set(nested.map(site => site.selected.kind === "const-name" ? site.selected.statementId : undefined)).size).toBe(2);
    expect(actual!.map(site => site.expression)).toEqual(Array(3).fill("i + tag * 10 + 12"));
    expect(queryDslLocalModuleRangeConstInstances({
      ...doc, moduleMaterialization: {
        ...materialization, instanceBaseGeometrySnapshots: [...materialization.instanceBaseGeometrySnapshots].reverse()
      }
    }, caret)).toEqual(actual);
  });

  it("still rejects two distinct root generated parents", () => {
    const doc = compiled([
      ...header, ...direct, siblings[0]!, siblings[1]!, "}",
      "for k in range(min: 1, max: 2, step: 1) {", "  instance C = Sample(tag: k + 10)", "}"
    ].join("\n"), true);
    expect(doc.diagnostics).toEqual([]);
    expect(queryDslLocalModuleRangeConstInstances(doc, caret)).toBeNull();
  });
});

describe("#2200 ordinary segment point-operand admission", () => {
  it("projects the full UTF-16 name with CRLF, not the key or surrounding literals", () => {
    const lines = ["nui 1", "point 𐐀P = coordinate(x: 4, y: 6)",
      "line L = segment(", "  start: (0, 0),", "  end: 𐐀P,", ")"];
    const doc = compiled(lines.join("\r\n"), true);
    const at = (line: number, character: number) => queryDslSegmentPointOperandEvaluationResult(doc, { line, character });
    const owner = doc.statements.findIndex(statement => statement.name === "L");
    const source = doc.statements.findIndex(statement => statement.name === "𐐀P");
    const elementId = doc.statementMap!.elementIdByStatementIndex.get(owner);
    const pointId = doc.statementMap!.elementIdByStatementIndex.get(source);
    const column = lines[4]!.indexOf("𐐀P");
    const from = lines.slice(0, 4).join("\n").length + 1 + column;
    for (const character of [column, column + 2, column + 3]) {
      expect(at(4, character)).toMatchObject({
        elementId, pointId, endpoint: "end", statementIndex: owner,
        sourceRevision: doc.spans.sourceMap.sourceRevision, token: { from, to: from + 3 }
      });
    }
    expect(at(4, column - 1)).toBeNull();
    expect(at(4, 3)).toBeNull();
    expect(at(3, 11)).toBeNull();
    expect(at(1, 6)).toBeNull();
  });

  it("fails closed on both legal import scopes but keeps root operands in import-free files with an example", () => {
    const lines = ["nui 1", "point P = coordinate(x: 4, y: 6)", "line L = segment(start: P, end: (0, 0))"];
    const operand = { line: 2, character: lines[2]!.indexOf("start: ") + "start: ".length };
    const rootImport = compileDslDocument([lines[0], 'import "./parts.nui" as lib', ...lines.slice(1)].join("\n"));
    const exampleImport = compileDslDocument([...lines, "example {", '  import "./parts.nui" as lib', "}"].join("\n"));
    const importFree = compileDslDocument([...lines, "example {", "  point Q = coordinate(x: 1, y: 2)", "}"].join("\n"));
    for (const doc of [rootImport, exampleImport, importFree]) expect(doc.diagnostics).toEqual([]);
    expect(queryDslSegmentPointOperandEvaluationResult(rootImport, { ...operand, line: 3 })).toBeNull();
    expect(queryDslSegmentPointOperandEvaluationResult(exampleImport, operand)).toBeNull();
    expect(queryDslSegmentPointOperandEvaluationResult(importFree, operand)).not.toBeNull();
  });

  it.each([
    ["namespace G {\n  line Other = segment(start: (4, 6), end: (7, 8))\n}", "G::Other#start", "segment"],
  ])("does not treat unsupported reference %s as an ordinary anchor", (extra, operand, construction) => {
    const line = `line L = ${construction}(start: ${operand}, end: (0, 0))`;
    const lines = ["nui 1", "point P = coordinate(x: 4, y: 6)", extra, line].join("\n").split("\n");
    const doc = compiled(lines.join("\n"), true);
    expect(queryDslSegmentPointOperandEvaluationResult(doc, {
      line: lines.length - 1, character: line.indexOf(operand)
    })).toBeNull();
  });
});

describe("#2200 S2 exact qualified ordinary point-operand admission", () => {
  it("uses one UTF-16 span, not separate targets for the Group, separator or point name", () => {
    const lines = ["nui 1", "namespace 𐐀G {", "  point 終 = coordinate(x: 4, y: 6)", "}",
      "line Use = segment(", "  start: (0, 0),", "  end: 𐐀G::終   , // keep 𐐀G::終 literal text", ")"];
    const doc = compiled(lines.join("\r\n"), true);
    const line = 6, expression = "𐐀G::終", from = lines[line]!.indexOf(expression);
    const offset = lines.slice(0, line).join("\n").length + 1 + from;
    const statementIndex = doc.statements.findIndex(statement => statement.name === "Use");
    const sourceIndex = doc.statements.findIndex(statement => statement.name === "終");
    const read = (character: number) => queryDslSegmentPointOperandEvaluationResult(doc, { line, character });
    for (const character of [from, from + 2, from + 3, from + 4, from + 5, from + expression.length]) {
      expect(read(character)).toMatchObject({
        token: { from: offset, to: offset + expression.length }, endpoint: "end", statementIndex,
        sourceRevision: doc.spans.sourceMap.sourceRevision,
        pointId: doc.statementMap!.elementIdByStatementIndex.get(sourceIndex)
      });
    }
    for (const character of [3, from - 1, from + expression.length + 1, lines[line]!.lastIndexOf(expression)]) {
      expect(read(character)).toBeNull();
    }
  });

  it.each([
    ["unresolved", ["namespace G {", "  point Other = coordinate(x: 4, y: 6)", "}"], "G::P"],
    ["ambiguous group", ["namespace G {", "  point P = coordinate(x: 4, y: 6)", "}",
      "namespace G {", "  point P = coordinate(x: 10, y: 20)", "}"], "G::P"],
    ["quoted qualifier", ['group "G" {', "  point P = coordinate(x: 4, y: 6)", "}"], '"G"::P'],
    ["different operand role", ["namespace G {", "  line L = segment(start: (0, 0), end: (4, 6))", "}"], "G::L#end"]
  ] as const)("fails closed for %s", (_name, declarations, target) => {
    const use = `line Use = segment(start: ${target}, end: (0, 0))`;
    const source = compileDslDocument(["nui 1", ...declarations, use].join("\n"));
    expect(queryDslSegmentPointOperandEvaluationResult(source, {
      line: declarations.length + 1, character: use.indexOf(target)
    })).toBeNull();
  });
});

describe("#2200 S3 immutable root segment-operand admission", () => {
  it("requires the selected authored const ID in the slot override and canonical consumer edge", () => {
    const lines = ["nui 1", "point P = coordinate(x: 4, y: 6)", "const Alias: point = P",
      "const Twin: point = coordinate(x: 4, y: 6)", "line Use = segment(start: Alias, end: Twin)"];
    const doc = compiled(lines.join("\r\n"), true);
    const caret = { line: 4, character: lines[4]!.indexOf("Alias") + 2 };
    const target = queryDslSegmentPointOperandEvaluationResult(doc, caret);
    const twin = queryDslSegmentPointOperandEvaluationResult(doc, { line: 4, character: lines[4]!.indexOf("Twin") });
    const aliasIndex = 2; // authored Source statement, including the version statement
    expect(target?.occurrence?.sourceStatementId).toBe(doc.statementMap!.statementIdByStatementIndex!.get(aliasIndex));
    expect(twin?.occurrence?.sourceStatementId).not.toBe(target?.occurrence?.sourceStatementId);
    const id = target!.elementId;
    const original = doc.geometryInputTargetsByElementId!.get(id)!;
    const other = original.get("endPoint");
    if (!other || !("kind" in other) || other.kind !== "geometryValue") throw new Error("missing independent const slot");
    const swapped = new Map(doc.geometryInputTargetsByElementId);
    swapped.set(id, new Map(original).set("startPoint", { ...other, sourceText: "Alias" }));
    expect(queryDslSegmentPointOperandEvaluationResult({ ...doc, geometryInputTargetsByElementId: swapped }, caret)).toBeNull();
    const graph = doc.typedDependencyGraph!;
    const edges = new Map(graph.directByEndpointId);
    edges.delete(`element:${id}`);
    expect(queryDslSegmentPointOperandEvaluationResult({
      ...doc, typedDependencyGraph: { ...graph, directByEndpointId: edges }
    }, caret)).toBeNull();
  });

  it.each([
    [["point P = coordinate(x: 4, y: 6)", "const Alias: point = P", "namespace G {",
      "  line Use = segment(start: Alias, end: (0, 0))", "}"], 4, "Alias"],
    [["namespace G {", "  const Alias: point = coordinate(x: 4, y: 6)",
      "  line Use = segment(start: Alias, end: (0, 0))", "}"], 3, "Alias"],
    [["namespace G {", "  const Alias: point = coordinate(x: 4, y: 6)", "}",
      "line Use = segment(start: G::Alias, end: (0, 0))"], 4, "G::Alias"],
    [["const Alias: point? = coordinate(x: 4, y: 6)", "line Use = segment(start: Alias, end: (0, 0))"], 2, "Alias"]
  ] as const)("does not expand immutable scope beyond the single required root use (fixture %#)", (body, line, name) => {
    const rows = ["nui 1", ...body];
    const session = createNuiLanguageSession(rows.join("\n"), { stagedRootScalarReferenceRoles: true });
    const doc = session.runtimeEvaluationSnapshot()?.compiled ?? compileDslDocument(rows.join("\n"));
    expect(queryDslSegmentPointOperandEvaluationResult(doc, { line, character: rows[line]!.indexOf(name) })).toBeNull();
  });
});

describe("#2200 S4 exact ordinary derived endpoint admission", () => {
  it("projects one entire derived spelling, with independent owner-only span and exact stage edge", () => {
    const lines = ["nui 1", "namespace G {", "  line 𐐀Base = segment(start: (4, 6), end: (5, 7))",
      "  move 𐐀Base(from: (0, 0), to: (10, 20))",
      "  line Read = segment(", "    start: (0, 0),", "    end: 𐐀Base#end  , // 𐐀Base#end", "  )", "}"];
    const doc = compiled(lines.join("\r\n"), true);
    const line = 6, token = "𐐀Base#end", column = lines[line]!.indexOf(token);
    const from = lines.slice(0, line).join("\n").length + 1 + column;
    const read = (character: number) => queryDslSegmentPointOperandEvaluationResult(doc, { line, character });
    const target = read(column)!;
    expect(target).toMatchObject({ endpoint: "end", token: { from, to: from + token.length },
      derived: { pointKey: "end", stagePath: ["$prefix:3"] } });
    for (const relative of [0, 2, token.indexOf("#"), token.indexOf("#") + 1, token.length]) expect(read(column + relative)?.token).toEqual(target.token);
    for (const character of [column - 1, column + token.length + 1, lines[line]!.lastIndexOf(token), 5]) expect(read(character)).toBeNull();
    const graph = doc.typedDependencyGraph!;
    const direct = new Map(graph.directByEndpointId);
    direct.delete(`element:${target.elementId}`);
    expect(queryDslSegmentPointOperandEvaluationResult({
      ...doc, typedDependencyGraph: { ...graph, directByEndpointId: direct }
    }, { line, character: column })).toBeNull();
    const inputs = new Map(doc.geometryInputTargetsByElementId);
    const original = inputs.get(target.elementId)!;
    const endpoint = original.get("endPoint");
    if (!endpoint || !("kind" in endpoint) || endpoint.kind !== "drawable") throw new Error("missing exact stage slot");
    inputs.set(target.elementId, new Map(original).set("endPoint", { ...endpoint, stagePath: ["base"] }));
    expect(queryDslSegmentPointOperandEvaluationResult({
      ...doc, geometryInputTargetsByElementId: inputs
    }, { line, character: column })).toBeNull();
  });

  it.each([
    [["namespace G {", "  line Base = segment(start: (4, 6), end: (5, 7))", "}"], "G::Base#start"],
    [["line Base = segment(start: (4, 6), end: (5, 7))"], "::Base#start"],
    [["line Base = segment(start: (4, 6), end: (5, 7))"], "Base#start#x"],
    [["line Base = segment(start: (4, 6), end: (5, 7))", "const Saved: line = Base"], "Saved#start"]
  ] as const)("keeps other endpoint forms out of scope (fixture %#)", (declarations, operand) => {
    const line = `line Use = segment(start: ${operand}, end: (0, 0))`;
    const doc = compileDslDocument(["nui 1", ...declarations, line].join("\n"));
    expect(queryDslSegmentPointOperandEvaluationResult(doc, { line: declarations.length + 1, character: line.indexOf(operand) })).toBeNull();
  });
});

describe("#2200 S5 exact extra construction point names", () => {
  it("uses only the allowed written fields without taking callee, key or numeric tokens", () => {
    const rows = ["nui 1", "namespace G {", "  point 𐐀P = coordinate(x: 4, y: 6)", "  point Q = coordinate(x: 11, y: 15)",
      "  line L = polar(start: 𐐀P, angle: 45, length: 20)",
      "  arc A = arc(center: 𐐀P, radius: 5, start: 0, end: 90)",
      "  curve C = bezier(start: 𐐀P, end: Q)", "}"];
    const doc = compiled(rows.join("\r\n"), true);
    for (const [line, form, endpoint, name] of [[4,"polar","start","𐐀P"], [5,"arc","center","𐐀P"],
      [6,"bezier","start","𐐀P"], [6,"bezier","end","Q"]] as const) {
      const from = rows[line]!.indexOf(name);
      const offset = rows.slice(0, line).join("\n").length + 1 + from;
      const read = (character: number) => queryDslSegmentPointOperandEvaluationResult(doc, { line, character });
      expect(read(from)).toMatchObject({ consumerForm: form, endpoint, token: { from: offset, to: offset + name.length } });
      expect(read(from + name.length)).toEqual({ ...read(from), offset: offset + name.length });
      expect(read(from - 1)).toBeNull();
      expect(read(rows[line]!.indexOf(endpoint) + 1)).toBeNull();
    }
    // These particular angles and lengths also produced no result on S4.
    for (const [line, spelling] of [[4, "angle: "], [4, "length: "], [5, "radius: "],
      [5, "start: "], [5, "end: "]] as const) {
      const numeric = { line, character: rows[line]!.indexOf(spelling) + spelling.length };
      expect(queryDslSegmentPointOperandEvaluationResult(doc, numeric)).toBeNull();
      expect(queryDslDrawableNumericLiteralEvaluationResult(doc, numeric)).toBeNull();
      expect(queryDslEvaluationResult(doc, numeric)).toBeNull();
    }
  });

  it.each([
    [["const Alias: point = coordinate(x: 4, y: 6)"], "arc Use = arc(center: Alias, radius: 5, start: 0, end: 90)", "Alias"],
    [["line Base = segment(start: (4, 6), end: (5, 7))"], "curve Use = bezier(start: Base#start, end: (0, 0))", "Base#start"]
  ] as const)("does not enable unapproved cross-products (fixture %#)", (prefix, use, token) => {
    const source = compiled(["nui 1", ...prefix, use].join("\n"), true);
    expect(source.diagnostics).toEqual([]);
    expect(queryDslSegmentPointOperandEvaluationResult(source, { line: prefix.length + 1, character: use.indexOf(token) })).toBeNull();
  });
});

describe("#2200 S6 root-only point const aliases and polar values", () => {
  it("requires the existing canonical terminal graph proof, not a same-coordinate alternate", () => {
    const rows = ["nui 1", "point 𐐀P = coordinate(x: 4, y: 6)", "const Alias: point = 𐐀P",
      "const Via: point = Alias", "const Twin: point = coordinate(x: 4, y: 6)",
      "const Turn: point = polar(from: Via, angle: 0, distance: 10)",
      "line Use = segment(start: Via, end: Turn)"];
    const doc = compiled(rows.join("\r\n"), true);
    const at = (name: string) => ({ line: 6, character: rows[6]!.indexOf(name) + 1 });
    const via = queryDslSegmentPointOperandEvaluationResult(doc, at("Via"));
    const turn = queryDslSegmentPointOperandEvaluationResult(doc, at("Turn"));
    expect(via?.occurrence).toBeDefined();
    expect(turn?.occurrence).toBeDefined();
    expect(via!.occurrence!.sourceStatementId).not.toBe(turn!.occurrence!.sourceStatementId);
    const graph = doc.typedDependencyGraph!;
    const edges = new Map(graph.directByEndpointId);
    const key = `geometry-value:${geometryValueOccurrenceKey(via!.occurrence!)}`;
    expect(edges.has(key)).toBe(true);
    edges.delete(key);
    const isolated = { ...doc, typedDependencyGraph: { ...graph, directByEndpointId: edges } };
    expect(queryDslSegmentPointOperandEvaluationResult(isolated, at("Via"))).toBeNull();
    expect(queryDslSegmentPointOperandEvaluationResult(isolated, at("Turn"))?.occurrence).toEqual(turn!.occurrence);
  });

  it.each([
    [["const A: point = B", "const B: point = A"], "A"],
    [["point P = coordinate(x: 4, y: 6)", "const Maybe: point? = P", "const A: point = Maybe"], "A"],
    [["namespace G {", "  point P = coordinate(x: 4, y: 6)", "}", "const A: point = G::P"], "A"],
    [["point P = coordinate(x: 4, y: 6)", "const X: point = offset(from: P, dx: 10, dy: 0)",
      "const A: point = X"], "A"],
    [["point P = coordinate(x: 4, y: 6)", "const X: point = polar(from: P, angle: 0, distance: 10)",
      "const A: point = X"], "A"],
    [["namespace G {", "  point P = coordinate(x: 4, y: 6)", "}",
      "const A: point = polar(from: G::P, angle: 0, distance: 10)"], "A"],
  ] as const)("refuses an unproved chain: %s", (prefix, name) => {
    const line = `line Use = segment(start: ${name}, end: (0, 0))`;
    const source = [...["nui 1"], ...prefix, line].join("\n");
    const session = createNuiLanguageSession(source, { stagedRootScalarReferenceRoles: true });
    const doc = session.runtimeEvaluationSnapshot()?.compiled ?? compileDslDocument(source);
    expect(queryDslSegmentPointOperandEvaluationResult(doc, { line: prefix.length + 1, character: line.indexOf(name) })).toBeNull();
  });
});

it("#2200 S7 requires the selected mandatory point edge independently of other operands", () => {
  const rows = ["nui 1", "namespace G {", "  point Origin = coordinate(x: 4, y: 6)",
    "  point Twin = coordinate(x: 4, y: 6)",
    "  point Half = between(start: Origin, end: Twin, ratio: 0.5)", "}"];
  const doc = compiled(rows.join("\r\n"), true);
  const at = (name: string) => ({ line: 4, character: rows[4]!.indexOf(name) + 1 });
  const start = queryDslSegmentPointOperandEvaluationResult(doc, at("Origin"));
  const end = queryDslSegmentPointOperandEvaluationResult(doc, at("Twin"));
  expect(start).toMatchObject({ consumerForm: "between-point", endpoint: "start" });
  expect(end).toMatchObject({ consumerForm: "between-point", endpoint: "end" });
  expect(start!.pointId).not.toBe(end!.pointId);
  expect(queryDslSegmentPointOperandEvaluationResult(doc, at("between"))).toBeNull();
  expect(queryDslSegmentPointOperandEvaluationResult(doc, at("start"))).toBeNull();
  const graph = doc.typedDependencyGraph!;
  const edges = new Map(graph.directByEndpointId);
  const key = `element:${start!.elementId}`;
  const original = edges.get(key)!;
  const remaining = original.filter(edge => edge.to.kind !== "geometry-stage" || edge.to.ownerId !== start!.pointId);
  expect(remaining).toHaveLength(original.length - 1);
  edges.set(key, remaining);
  const isolated = { ...doc, typedDependencyGraph: { ...graph, directByEndpointId: edges } };
  expect(queryDslSegmentPointOperandEvaluationResult(isolated, at("Origin"))).toBeNull();
  expect(queryDslSegmentPointOperandEvaluationResult(isolated, at("Twin"))).toEqual(end);
});

it("#2200 S8 distinguishes same-coordinate deep lexical and root paths by exact identity", () => {
  const rows = ["nui 1", "namespace Outer {", "  namespace 中 {", "    point P = coordinate(x: 4, y: 6)", "  }", "}",
    "namespace Room {", "  namespace Outer {", "    namespace 中 {", "      point P = coordinate(x: 4, y: 6)", "    }", "  }",
    "  line Use = segment(start: Outer::中::P, end: ::Outer::中::P   )", "}"];
  const doc = compiled(rows.join("\r\n"), true);
  const line = 12;
  const spelling = "::Outer::中::P";
  const read = (character: number, input = doc) => queryDslSegmentPointOperandEvaluationResult(input, { line, character });
  const column = rows[line]!.indexOf(spelling);
  const terminal = read(column)!;
  const lexical = read(rows[line]!.indexOf("Outer"))!;
  const offset = rows.slice(0, line).join("\n").length + 1 + column;
  expect(lexical.pointId).not.toBe(terminal.pointId);
  expect(terminal).toMatchObject({ endpoint: "end", token: { from: offset, to: offset + spelling.length } });
  expect(read(column - 1)).toBeNull();
  expect(read(column + spelling.length + 1)).toBeNull();
  const elements = new Map(doc.sourceElementsByStatementIndex);
  const destination = elements.get(terminal.statementIndex);
  if (destination?.type !== "line" || destination.endPoint.mode !== "reference" || !lexical.pointId) {
    throw new Error("Expected directly resolved inputs");
  }
  elements.set(terminal.statementIndex, { ...destination, endPoint: { ...destination.endPoint, pointId: lexical.pointId } });
  expect(read(column, { ...doc, sourceElementsByStatementIndex: elements })).toBeNull();
  expect(read(rows[line]!.indexOf("Outer"), { ...doc, sourceElementsByStatementIndex: elements })).toEqual(lexical);
});

it.each([
  [["namespace Outer {", "  namespace Inner {", "    point P = coordinate(x: 4, y: 6)", "  }",
    "  namespace Inner {", "    point P = coordinate(x: 4, y: 6)", "  }", "}"],
  "line Use = segment(start: Outer::Inner::P, end: (0, 0))"],
  [["namespace Outer {", "  namespace Inner {", "    line P = segment(start: (4, 6), end: (14, 6))", "  }", "}"],
  "point Use = onLine(from: ::Outer::Inner::P, distance: 1)"],
] as const)("#2200 S8 fails closed on an ambiguous Group or a different recipe %#", (prefix, line) => {
  const doc = compileDslDocument(["nui 1", ...prefix, line].join("\n"));
  expect(queryDslSegmentPointOperandEvaluationResult(doc, {
    line: prefix.length + 1, character: line.indexOf("Outer")
  })).toBeNull();
});

it("#2200 S9 requires an exact intersection slot and an independent required final line edge", () => {
  const rows = ["nui 1", "namespace G {", "  line 𐐀L = segment(start: (0, 0), end: (100, 0))",
    "  line Twin = segment(start: (0, 0), end: (100, 0))", "  line V = segment(start: (70, -10), end: (70, 10))",
    "  point At = onLine(from: 𐐀L#end, distance: 20)", "  point Cross = intersection(line1: 𐐀L, line2: V)", "}"];
  const doc = compiled(rows.join("\r\n"), true);
  const read = (line: number, name: string, input = doc) =>
    queryDslOrdinaryConstructionOperandEvaluationResult(input, { line, character: rows[line]!.indexOf(name) });
  const target = read(6, "𐐀L");
  const control = read(6, "V");
  if (target?.consumerForm !== "intersection-line" || control?.consumerForm !== "intersection-line") {
    throw new Error("expected the two independent line operands");
  }
  expect(target.lineId).not.toBe(control.lineId);
  expect(read(6, "intersection")).toBeNull();
  expect(read(6, "line1")).toBeNull();
  expect(read(6, "line2")).toBeNull();
  expect(read(5, "𐐀L")).toMatchObject({ consumerForm: "onLine-endpoint" });
  const graph = doc.typedDependencyGraph!;
  const directByEndpointId = new Map(graph.directByEndpointId);
  const key = `element:${target.elementId}`;
  directByEndpointId.set(key, directByEndpointId.get(key)!.filter(edge =>
    edge.to.kind !== "geometry-stage" || edge.to.ownerId !== target.lineId));
  const isolated = { ...doc, typedDependencyGraph: { ...graph, directByEndpointId } };
  expect(read(6, "𐐀L", isolated)).toBeNull();
  expect(read(6, "V", isolated)).toEqual(control);

  const elements = new Map(doc.sourceElementsByStatementIndex);
  const cross = elements.get(target.statementIndex);
  const twin = [...elements.values()].find(element => element.name === "Twin");
  if (cross?.type !== "intersectionPoint" || !twin) throw new Error("expected the canonical intersection and alternate");
  elements.set(target.statementIndex, { ...cross, line1Id: twin.id });
  expect(read(6, "𐐀L", { ...doc, sourceElementsByStatementIndex: elements })).toBeNull();
});

it("#2200 S10 requires the existing invalid endpoint site and its exact bind to the default-start line slot", () => {
  const rows = ["nui 1", "namespace G {", "  line Twin = segment(start: (0, 0), end: (100, 0))",
    "  line L = segment(start: (0, 0), end: (100, 0))", "  point At = onLine(from: L, distance: 20)",
    "  point Explicit = onLine(from: L#end, distance: 20)", "}"];
  const doc = compiled(rows.join("\r\n"), true);
  const caret = { line: 4, character: rows[4]!.indexOf("L,") };
  const read = (input = doc) => queryDslOrdinaryConstructionOperandEvaluationResult(input, caret);
  const target = read();
  if (target?.consumerForm !== "onLine-line") throw new Error("expected the canonical implicit-start line operand");
  const sourceIndex = doc.statements.findIndex(statement => statement.name === "L");
  expect(target.lineId).toBe(doc.statementMap!.elementIdByStatementIndex.get(sourceIndex));
  const ownerId = doc.statementMap!.statementIdByStatementIndex!.get(target.statementIndex)!;
  const analysis = doc.moduleSemanticAnalysis ?? doc.sourceSemanticAnalysis;
  expect(analysis?.rootGeometryReferencesByStatementId.get(ownerId)).toMatchObject([{
    parameterKey: "endpoint", reference: { source: "L", resolution: "invalid", target: null }
  }]);
  expect(queryDslOrdinaryConstructionOperandEvaluationResult(doc, {
    line: 5, character: rows[5]!.indexOf("L#")
  })).toMatchObject({ consumerForm: "onLine-endpoint" });
  const graph = doc.typedDependencyGraph!;
  expect(read({ ...doc, typedDependencyGraph: { ...graph, directByEndpointId: new Map() } })).toBeNull();
  const inputs = new Map(doc.geometryInputTargetsByElementId);
  inputs.set(target.elementId, new Map([["endpoint", {
    kind: "drawable", elementId: target.lineId, geometryType: "line", stagePath: ["base"], sourceText: "L"
  }]]));
  expect(read({ ...doc, geometryInputTargetsByElementId: inputs })).toBeNull();
  const elements = new Map(doc.sourceElementsByStatementIndex);
  const destination = elements.get(target.statementIndex);
  const twin = [...elements.values()].find(element => element.name === "Twin");
  if (destination?.type !== "lineDivisionPoint" || !twin) throw new Error("expected lowered endpoint and same-value alternate");
  for (const endpoint of [
    { ...destination.endpoint, lineId: twin.id },
    { ...destination.endpoint, endpointKey: "end" as const }
  ]) {
    elements.set(target.statementIndex, { ...destination, endpoint });
    expect(read({ ...doc, sourceElementsByStatementIndex: elements })).toBeNull();
  }
});

it("#2200 S11 distinguishes equal-coordinate paths and requires the selected endpoint edge and its ordinary child scope", () => {
  const lines = ["nui 1", "namespace G {", "  point P = coordinate(x: 4, y: 6)", "}",
    "namespace Room {", "  namespace G {", "    point P = coordinate(x: 4, y: 6)", "  }",
    "  curve Use = bezier(start: G::P, end: ::G::P)", "}"];
  const doc = compiled(lines.join("\r\n"), true);
  const line = 8;
  const read = (spelling: string, input = doc) =>
    queryDslOrdinaryConstructionOperandEvaluationResult(input, { line, character: lines[line]!.indexOf(spelling) });
  const local = read("G::P");
  const root = read("::G::P");
  if (local?.consumerForm !== "bezier" || root?.consumerForm !== "bezier") throw new Error("expected point operands");
  expect(local.pointId).not.toBe(root.pointId);
  expect(local.endpoint).toBe("start");
  expect(root.endpoint).toBe("end");
  const graph = doc.typedDependencyGraph!;
  const directByEndpointId = new Map(graph.directByEndpointId);
  const key = `element:${root.elementId}`;
  directByEndpointId.set(key, directByEndpointId.get(key)!.filter(edge =>
    edge.to.kind !== "geometry-stage" || edge.to.ownerId !== root.pointId));
  const isolated = { ...doc, typedDependencyGraph: { ...graph, directByEndpointId } };
  expect(read("::G::P", isolated)).toBeNull();
  expect(read("G::P", isolated)).toEqual(local);
  const namespace = doc.sourceLexicalNamespace!;
  const scopeOfStatement = new Map(namespace.scopeIndex.scopeOfStatement);
  scopeOfStatement.set(2, scopeOfStatement.get(6)!);
  const wrongScope = { ...doc, sourceLexicalNamespace: { ...namespace,
    scopeIndex: { ...namespace.scopeIndex, scopeOfStatement }
  } };
  expect(read("::G::P", wrongScope)).toBeNull();
  expect(read("G::P", wrongScope)).toEqual(local);
});

it("#2200 S12 admits bare ordinary arc inputs without admitting qualified arcs, explicit endpoints or split", () => {
  const rows = ["nui 1", "namespace G {", "  arc A = arc(center: (0, 0), radius: 10, start: 0, end: 180)",
    "  line V = segment(start: (3, -10), end: (3, 15))",
    "  point Good = intersection(line1: A, line2: V)",
    "  point Qualified = intersection(line1: ::G::A, line2: V)",
    "  point Explicit = onLine(from: A#end, distance: 3)",
    "  line S = split(source: V, at: (3, 0))", "  point SplitUse = onLine(from: S, distance: 3)", "}"];
  const doc = compileDslDocument(rows.join("\r\n"));
  const read = (line: number, spelling: string) => queryDslOrdinaryConstructionOperandEvaluationResult(doc, {
    line, character: rows[line]!.indexOf(spelling) + spelling.length
  });
  expect(read(4, "line1: A")).toMatchObject({ consumerForm: "intersection-line", publicationKind: "arcLine" });
  expect(read(5, "::G::A")).toBeNull();
  expect(read(6, "A#end")).toBeNull();
  expect(read(8, "from: S")).toBeNull();
});

it("#2200 S13 requires the exact source-use phase, override and authored endpoint of onLine", () => {
  const lines = ["nui 1", "line Base = segment(start: (0, 0), end: (100, 0))", "namespace G {",
    "  point Before = onLine(from: Base#start, distance: 20)", "  move Base(from: (0, 0), to: (10, 20))",
    "  point After = onLine(from: Base#end, distance: 20)", "  reverse Base()", "}"];
  const doc = compiled(lines.join("\r\n"), true);
  const read = (line: number, input = doc) => queryDslOrdinaryConstructionOperandEvaluationResult(input, {
    line, character: lines[line]!.indexOf("Base#") + "Base".length
  });
  const before = read(3);
  const after = read(5);
  expect(before).toMatchObject({ consumerForm: "onLine-endpoint", derived: { pointKey: "start", stagePath: ["base"] } });
  if (after?.consumerForm !== "onLine-endpoint") throw new Error("missing canonical derived input");
  expect(after.derived).toMatchObject({ pointKey: "end", stagePath: ["$prefix:4"] });
  const graph = doc.typedDependencyGraph!;
  const directByEndpointId = new Map(graph.directByEndpointId);
  directByEndpointId.delete(`element:${after.elementId}`);
  expect(read(5, { ...doc, typedDependencyGraph: { ...graph, directByEndpointId } })).toBeNull();
  const inputs = new Map(doc.geometryInputTargetsByElementId);
  const bad = new Map(inputs.get(after.elementId));
  const endpoint = bad.get("endpoint");
  if (!endpoint || !("kind" in endpoint) || endpoint.kind !== "drawable") throw new Error("expected staged override");
  bad.set("endpoint", { ...endpoint, stagePath: ["base"] });
  inputs.set(after.elementId, bad);
  expect(read(5, { ...doc, geometryInputTargetsByElementId: inputs })).toBeNull();
  const elements = new Map(doc.sourceElementsByStatementIndex);
  const destination = elements.get(after.statementIndex);
  if (destination?.type !== "lineDivisionPoint") throw new Error("expected exact lowered point");
  elements.set(after.statementIndex, { ...destination, endpoint: { ...destination.endpoint, endpointKey: "start" } });
  expect(read(5, { ...doc, sourceElementsByStatementIndex: elements })).toBeNull();
});

it("#2200 S14 refuses the same-shaped const with a different declared type or occurrence", () => {
  const lines = ["nui 1", "line Equal = segment(start: (0, 3), end: (10, 3))",
    "line V = segment(start: (3, 0), end: (3, 15))", "const Beam: path = segment(start: (0, 3), end: (10, 3))",
    "const Twin: line = segment(start: (0, 3), end: (10, 3))",
    "point Cross = intersection(line1: Beam, line2: V)", "line Use = segment(start: Beam#start, end: (13, 5))",
    "point At = onLine(from: Beam#end, distance: 2)", "const Alias: path = Equal",
    "point Aliased = onLine(from: Alias#end, distance: 2)"];
  const doc = compiled(lines.join("\r\n"), true);
  const read = (line: number, text: string, input = doc) => queryDslOrdinaryConstructionOperandEvaluationResult(input, {
    line, character: lines[line]!.indexOf(text) + text.length
  });
  const beam = doc.statementMap!.statementIdByStatementIndex!.get(3)!;
  const twin = doc.statementMap!.statementIdByStatementIndex!.get(4)!;
  expect(beam).not.toBe(twin);
  for (const [line, spelling, key] of [[5, "Beam", "line1Id"], [6, "Beam#start", "startPoint"], [7, "Beam#end", "endpoint"]] as const) {
    const target = read(line, spelling);
    expect(target).toMatchObject({ lineOccurrence: { sourceStatementId: beam, instancePath: [] } });
    const overrides = new Map(doc.geometryInputTargetsByElementId);
    const originals = overrides.get(target!.elementId);
    const selected = originals?.get(key);
    if (!selected || !("kind" in selected) || selected.kind !== "geometryValue") throw new Error("missing canonical value slot");
    for (const mutate of [
      { ...selected, occurrence: { ...selected.occurrence, sourceStatementId: twin } },
      { ...selected, geometryType: "line" as const }
    ]) {
      overrides.set(target!.elementId, new Map(originals).set(key, mutate));
      expect(read(line, spelling, { ...doc, geometryInputTargetsByElementId: overrides })).toBeNull();
    }
    const graph = doc.typedDependencyGraph!;
    const directByEndpointId = new Map(graph.directByEndpointId);
    directByEndpointId.delete(`element:${target!.elementId}`);
    expect(read(line, spelling, { ...doc, typedDependencyGraph: { ...graph, directByEndpointId } })).toBeNull();
  }
  expect(read(9, "Alias#end")).toBeNull();
});

it("#2200 bounds cumulative relative-path work across real lexical ancestor and prefix lookups", () => {
  const exercise = (depth: number, groups: number, local: boolean, extraBucketWork = 0) => {
    const inner = Array.from({ length: groups }, (_, i) => `G${i}`);
    const relative = [...inner, "P"].join("::");
    const defs = (x: number) => [...inner.map(name => `namespace ${name} {`), `point P = coordinate(x: ${x}, y: 6)`,
      ...inner.map(() => "}")];
    const before = ["nui 1", ...defs(4), ...Array.from({ length: depth }, (_, i) => `namespace A${i} {`), ...(local ? defs(8) : [])];
    const use = `line Use = segment(start: ${relative}, end: (0,0))`;
    const doc = compiled([...before, use, ...Array.from({ length: depth }, () => "}")].join("\n"), true);
    const original = doc.sourceLexicalNamespace!;
    const scope = original.scopeIndex.scopeOfStatement.get(before.length)!;
    const declarationsByScopeAndName = new Map(original.declarationsByScopeAndName);
    if (extraBucketWork) {
      const names = new Map(declarationsByScopeAndName.get(scope));
      const entry = names.get(inner[0])![0]!;
      const separateNamespace = Array.from({ length: extraBucketWork }, () => ({ ...entry, kind: "style" as const }));
      names.set(inner[0], [entry, ...separateNamespace]);
      declarationsByScopeAndName.set(scope, names);
    }
    const result = queryDslSegmentPointOperandEvaluationResult({
      ...doc, sourceLexicalNamespace: { ...original, declarationsByScopeAndName }
    }, {
      line: before.length, character: use.indexOf(relative)
    });
    const points = doc.statements.flatMap((statement, index) => statement.name === "P"
      ? [doc.statementMap!.elementIdByStatementIndex.get(index)] : []);
    return { result, pointId: points.at(-1) };
  };
  const control = exercise(103, 65, true);
  expect(control.result).toMatchObject({ pointId: control.pointId, endpoint: "start" });
  expect(exercise(103, 65, true, 150).result).toBeNull();
  expect(exercise(200, 119, false).result).toBeNull();
});

const multilineInspectionExpression = (depth: number): string => depth === 0 ? "1" :
  `(${multilineInspectionExpression(depth - 1)}/*fragment*/+/*fragment*/${multilineInspectionExpression(depth - 1)})`;

it("#2200 charges every physical fragment of a multiline ordinary operand projection", () => {
  for (const [depth, allowed] of [[12, true], [14, false]] as const) {
    const rows = ["nui 1", "point P = coordinate(x: 4, y: 6)", "point Use = offset(", "  from: P,",
      `  dx: ${multilineInspectionExpression(depth)},`, "  dy: 0", ")"];
    const doc = compiled(rows.join("\r\n"), true);
    expect(doc.spans.sourceMap.statements[2]!.segments.length).toBeGreaterThan(8_000);
    const target = queryDslSegmentPointOperandEvaluationResult(doc, { line: 3, character: rows[3]!.indexOf("P") });
    if (allowed) expect(target).toMatchObject({ consumerForm: "offset-point", endpoint: "from" });
    else expect(target).toBeNull();
  }
});

it("#2200 charges the physical fragments of the reached point-const reference carrier", () => {
  for (const [depth, allowed] of [[11, true], [14, false]] as const) {
    const rows = ["nui 1", "point P = coordinate(x: 4, y: 6)", "const Polar: point = polar(",
      "  from: P, angle: 0,", `  distance: ${multilineInspectionExpression(depth)}`, ")",
      "line Use = segment(start: Polar, end: (0, 0))"];
    const doc = compiled(rows.join("\r\n"), true);
    const carrier = doc.spans.sourceMap.statements[2]!;
    expect(carrier.segments.length).toBeGreaterThan(4_000);
    if (!allowed) expect(carrier.segments.length).toBeGreaterThan(20_000);
    const target = queryDslSegmentPointOperandEvaluationResult(doc, { line: 6, character: rows[6]!.indexOf("Polar") });
    if (allowed) expect(target?.occurrence).toBeDefined();
    else expect(target).toBeNull();
  }
});

it("#2200 charges a candidate's text before even a rejected reference parse and bounds the physical caret scan", () => {
  const inspect = (use: string) => {
    const doc = compiled(["nui 1", "point P = coordinate(x: 4, y: 6)", use].join("\n"), true);
    return queryDslSegmentPointOperandEvaluationResult(doc, { line: 2, character: use.indexOf("P,") });
  };
  expect(inspect("line Use = segment(start: P, end: (000, 0))")).toMatchObject({ endpoint: "start" });
  expect(inspect(`line Use = segment(start: P, end: (${"0".repeat(25_000)}, 0))`)).toBeNull();
  expect(inspect(`line Use = segment(start:${" ".repeat(25_000)}P, end: (0, 0))`)).toBeNull();
});

describe("#3292 canonical ordinary operand proof", () => {
  const rows = ["nui 1", "point A = coordinate(x: 4, y: 6)", "point Twin = coordinate(x: 4, y: 6)",
    "point B = coordinate(x: 4, y: 16)", "line L = segment(start: A, end: B)",
    "line Same = segment(start: Twin, end: B)", "line V = segment(start: (0, 11), end: (10, 11))",
    "point Offset = offset(from: A, dx: 1, dy: 2)", "point Cross = intersection(line1: L, line2: V)",
    "point At = onLine(from: L#end, distance: 2)", "if(distance(A,B)>1){", "  point Branch = coordinate(x: 2, y: 3)", "}"];
  it.each([
    [4, "A", "startPoint", 1, 2],
    [7, "A", "fromPoint", 1, 2],
    [8, "L", "line1Id", 4, 5],
    [9, "L#end", "endpoint", 4, 5]
  ] as const)("refuses a wrong effective slot, identity, stage or edge at line %i", (line, token, slot, producer, twin) => {
    const doc = compiled(rows.join("\n"), true);
    const caret = { line, character: rows[line]!.lastIndexOf(token) + 1 };
    const read = (input = doc) => queryDslOrdinaryConstructionOperandEvaluationResult(input, caret);
    const mapping = doc.statementMap!;
    const id = mapping.elementIdByStatementIndex.get(line)!;
    const producerId = mapping.elementIdByStatementIndex.get(producer)!;
    const twinId = mapping.elementIdByStatementIndex.get(twin)!;
    const exact = read();
    expect(exact?.elementId).toBe(id);
    expect(exact && ("pointId" in exact ? exact.pointId : "lineId" in exact ? exact.lineId : "derived" in exact ? exact.derived?.sourceId : undefined)).toBe(producerId);
    const original = doc.geometryInputTargetsByElementId!.get(id)!;
    const override = original.get(slot);
    if (!override || !("kind" in override) || override.kind !== "drawable") throw new Error("expected exact authored override");
    for (const mutation of [
      undefined, { ...override, elementId: twinId }, { ...override, geometryType: override.geometryType === "point" ? "line" : "point" },
      { ...override, stagePath: ["base"] }, { ...override, stagePath: undefined }, { ...override, sourceText: undefined },
      { ...override, sourceText: "Other" }, { ...override, pointKey: override.pointKey === "end" ? "start" : "end" },
      [override], { kind: "geometryValue" as const, occurrence: { sourceStatementId: producerId, instancePath: [] }, geometryType: override.geometryType }
    ] as const) {
      const inputs = new Map(doc.geometryInputTargetsByElementId);
      const slots = new Map(original);
      if (mutation === undefined) slots.delete(slot);
      else slots.set(slot, mutation);
      inputs.set(id, slots);
      expect(read({ ...doc, geometryInputTargetsByElementId: inputs })).toBeNull();
    }
    const materialization = doc.moduleMaterialization!;
    for (const owner of [line, producer]) {
      const rootIds = new Map(materialization.elementIdBySourceStatementIndex);
      rootIds.set(owner, twinId);
      expect(read({ ...doc, moduleMaterialization: { ...materialization, elementIdBySourceStatementIndex: rootIds } })).toBeNull();
    }
    const graph = doc.typedDependencyGraph!;
    const edgeKey = `element:${id}`;
    const edges = graph.directByEndpointId.get(edgeKey)!;
    const remaining = edges.filter(edge => edge.to.kind !== "geometry-stage" || edge.to.ownerId !== producerId);
    const directByEndpointId = new Map(graph.directByEndpointId).set(edgeKey, remaining);
    expect(read({ ...doc, typedDependencyGraph: { ...graph, directByEndpointId } })).toBeNull();
    const wrongOccurrence = edges.map(edge => edge.to.kind === "geometry-stage" && edge.to.ownerId === producerId
      ? { ...edge, to: { ...edge.to, occurrenceIndex: "0" } } : edge);
    expect(read({ ...doc, typedDependencyGraph: { ...graph, directByEndpointId: new Map(graph.directByEndpointId).set(edgeKey, wrongOccurrence) } })).toBeNull();
    const runtime = doc.moduleGeometryRuntime;
    if (runtime) {
      const runtimeTargets = new Map(runtime.geometryInputTargetsByRuntimeElementId);
      runtimeTargets.set(id, new Map(runtimeTargets.get(id)).set(slot, { ...override, elementId: twinId }));
      expect(read({ ...doc, moduleGeometryRuntime: { ...runtime, geometryInputTargetsByRuntimeElementId: runtimeTargets } })).toBeNull();
    }
    expect(read()).toEqual(exact);
  });

  it.each([
    ["conditional consumer", ["if(true){", "  point Use = offset(from: A, dx: 1, dy: 2)", "}"]],
    ["generated consumer", ["for i in range(min: 1, max: 2, step: 1){", "  point Use = offset(from: A, dx: i, dy: 2)", "}"]],
    ["module consumer", ["module M(base: point){", "  point Use = offset(from: base, dx: 1, dy: 2)", "  export {Use}", "}", "instance X = M(base: A)"]],
    ["module producer", ["module M(base: point){", "  point P = offset(from: base, dx: 1, dy: 2)", "  export {P}", "}", "instance X = M(base: A)", "point Use = offset(from: X.P, dx: 1, dy: 2)"]]
  ] as const)("keeps %s outside the ordinary selected source owner", (_label, extra) => {
    const lines = ["nui 1", "point A = coordinate(x: 4, y: 6)", "const Spare: point = coordinate(x: 8, y: 9)", ...extra];
    const doc = compiled(lines.join("\n"), true);
    const line = lines.findIndex(text => text.includes("point Use"));
    expect(queryDslOrdinaryConstructionOperandEvaluationResult(doc, {
      line, character: lines[line]!.indexOf("from: ") + "from: ".length
    })).toBeNull();
  });
});
