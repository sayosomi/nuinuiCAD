import { describe, expect, inject, it } from "vitest";
import { evaluateWithRustOptions } from "../../test/evaluationParitySupport";
import { evaluationPayloadToResult } from "../geometry/evaluationPayload";
import { reconcileStatements } from "@nuinuicad/nui-language/document";
import { buildNumericBindingRuntimeEntries } from "../geometry/numericBindingRuntime";
import { buildPropertyBindingRuntimeEntries } from "../geometry/propertyBindingRuntime";
import { buildTextPropertyBindingRuntimeEntries, buildTextTemplateEntriesByElementId } from "../geometry/textTemplateRuntime";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { buildRustEvaluationInput } from "../geometry/rustEvaluationInput";
import { buildConditionalMutationOwners, conditionalOwnerIdByElementId } from "../scalars/conditionalMutationControl";
import { buildForGroupExecutionOwners, forGroupMutationOwnerByElementId } from "../scalars/forGroupMutationControl";
import { compileDslDocument, parseScalarExpression, typecheckScalarExpression } from "@nuinuicad/nui-language";
import { parseDsl, parseDslSnapshot } from "@nuinuicad/nui-language";
import {
  moduleCarryBindingIdFor,
  moduleRecordScalarBindingIdFor,
  moduleRecordExportFieldBindingIdFor,
  moduleRecordParameterScalarBindingIdForPath,
  moduleScalarBindingIdFor,
  recordFieldCollectionValueIdFor,
  recordValueCollectionIdFor,
  recordFieldContentsCollectionValueIdFor,
  resolveTypedDependencyGraphRuntime,
  typedDependencyBindingHasActiveGeometryPrerequisite
} from "@nuinuicad/nui-language";
import type { ScalarProgramCollection } from "@nuinuicad/nui-language";
import { pickCandidates } from "../model/pickCandidates";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import type { GeometryInputTarget } from "../types/geometry";

const evaluateWithProvidedRust = (
  elements: Parameters<typeof evaluateWithRustOptions>[1],
  options: Parameters<typeof evaluateWithRustOptions>[2]
) => {
  const prebuiltBinaryPath = inject("rustFixtureParityBinaryPath" as never) as unknown;
  if (typeof prebuiltBinaryPath !== "string" || prebuiltBinaryPath.trim().length === 0) {
    throw new Error("rustFixtureParityBinaryPath was not provided as a non-empty path");
  }
  return evaluateWithRustOptions(process.cwd(), elements, options, { prebuiltBinaryPath });
};

const isGeometryInputTargetList = (
  target: GeometryInputTarget | readonly GeometryInputTarget[]
): target is readonly GeometryInputTarget[] => Array.isArray(target);

const compileWithIds = (source: string, prefix = "task6", authored?: true) => {
  const parsed = authored ? parseDslSnapshot({ normalizedSource: source, sourceRevision: 0 }, authored) : parseDsl(source);
  return compileDslDocument(source, {
    preparsed: parsed,
    stagedRootScalarReferenceRoles: authored,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `${prefix}:${index}`] as const))
  });
};

const compileAuthored = (source: string, prefix = "task6") => compileWithIds(source, prefix, true);

const evaluateCompiled = (compiled: ReturnType<typeof compileWithIds>) => {
  if (!compiled.document || !compiled.statementMap) throw new Error("expected a compiled document");
  const elements = compiled.document.elements;
  const runtimeOptions = buildEvaluationOptions({
    compiledDocument: compiled as LastGoodDslDocument,
    evaluationLimitIndex: compiled.document.evaluationLimitIndex
  });
  const geometryValueProgram = runtimeOptions.geometryValueProgram;
  return evaluateElements(elements, {
    evaluationLimitIndex: compiled.document.evaluationLimitIndex,
    ...(runtimeOptions.typedDependencyGraph ? { typedDependencyGraph: runtimeOptions.typedDependencyGraph } : {}),
    ...(runtimeOptions.evaluationOrder ? { evaluationOrder: runtimeOptions.evaluationOrder } : {}),
    ...(runtimeOptions.transformationDependencyPlans ? { transformationDependencyPlans: runtimeOptions.transformationDependencyPlans } : {}),
    ...(runtimeOptions.moduleMaterialization ? { moduleMaterialization: runtimeOptions.moduleMaterialization } : {}),
    scalarProgram: compiled.scalarProgram,
    bindingVersions: compiled.bindingVersions,
    geometryInputTargetsByElementId: runtimeOptions.geometryInputTargetsByElementId,
    geometryCollectionNodesByValueId: compiled.moduleGeometryRuntime?.geometryCollectionNodesByValueId,
    geometryValueProgram,
    statementInfoByElementId: compiled.statementMap.byElementId,
    statementIdByStatementIndex: compiled.statementMap.statementIdByStatementIndex,
    sourceExecutionPositionByElementId: compiled.moduleMaterialization?.sourceExecutionPositionByRuntimeElementId,
    scalarExecutionPositionByElementId: compiled.scalarExecutionPositionByRuntimeElementId,
    propertyBindingEntries: compiled.scalarProgram && compiled.propertyBindings
      ? buildPropertyBindingRuntimeEntries({
          propertyBindings: compiled.propertyBindings,
          elementIdByStatementIndex: compiled.statementMap.elementIdByStatementIndex,
          materializedPropertyBindings: compiled.materializedPropertyBindings
        }, elements)
      : undefined,
    numericBindingEntries: compiled.scalarProgram
      ? buildNumericBindingRuntimeEntries({
          numericBindings: compiled.numericBindings ?? new Map(),
          elementIdByStatementIndex: compiled.statementMap.elementIdByStatementIndex,
          materializedNumericBindings: compiled.materializedNumericBindings
        }, elements)
      : undefined
    ,textPropertyBindingEntries: compiled.scalarProgram
      ? buildTextPropertyBindingRuntimeEntries({
          propertyBindings: compiled.propertyBindings ?? new Map(),
          elementIdByStatementIndex: compiled.statementMap.elementIdByStatementIndex,
          materializedPropertyBindings: compiled.materializedPropertyBindings
        }, elements)
      : undefined
    ,conditionalGroupConditionsByElementId: compiled.scalarProgram && (compiled.conditionalGroupConditions || compiled.materializedConditionalGroupConditions)
      ? new Map([
          ...(compiled.conditionalGroupConditions
            ? [...compiled.conditionalGroupConditions].flatMap(([key, expression]) => {
                const statementIndex = Number(key.split(":", 1)[0]);
                const elementId = compiled.statementMap!.elementIdByStatementIndex.get(statementIndex);
                return elementId ? [[elementId, expression] as const] : [];
              })
            : []),
          ...(compiled.materializedConditionalGroupConditions ?? []).map((entry) => [entry.elementId, entry.expression] as const)
        ])
      : undefined
    ,textTemplateEntriesByElementId: compiled.textTemplates || compiled.materializedTextTemplates
      ? buildTextTemplateEntriesByElementId({
          textTemplates: compiled.textTemplates ?? new Map(),
          elementIdByStatementIndex: compiled.statementMap.elementIdByStatementIndex,
          materializedTextTemplates: compiled.materializedTextTemplates
        })
      : undefined
    ,conditionalOwnerStatementIdByElementId: compiled.bindingVersions
      ? new Map([
          ...conditionalOwnerIdByElementId(buildConditionalMutationOwners(
            compiled.bindingVersions,
            elements,
            compiled.statementMap.byElementId,
            compiled.statementMap.statementIdByStatementIndex,
            new Set(compiled.moduleConditionalOwnerStatementIdByElementId?.values() ?? [])
          )),
          ...(compiled.moduleConditionalOwnerStatementIdByElementId ? [...compiled.moduleConditionalOwnerStatementIdByElementId] : [])
        ])
      : undefined
    ,forGroupMutationOwnerByElementId: compiled.bindingVersions
      ? new Map([
          ...forGroupMutationOwnerByElementId(buildForGroupExecutionOwners(
            compiled.bindingVersions,
            elements,
            compiled.statementMap.byElementId,
            compiled.statementMap.statementIdByStatementIndex,
            new Set(compiled.moduleForGroupExecutionOwnerByElementId
              ? [...compiled.moduleForGroupExecutionOwnerByElementId.values()].map((owner) => owner.ownerStatementId)
              : [])
          )),
          ...(compiled.moduleForGroupExecutionOwnerByElementId ? [...compiled.moduleForGroupExecutionOwnerByElementId] : [])
        ])
      : undefined
    ,moduleConditionalOwnerStatementIdByElementId: compiled.moduleConditionalOwnerStatementIdByElementId
    ,moduleForGroupExecutionOwnerByElementId: compiled.moduleForGroupExecutionOwnerByElementId
  });
};

const elementNamed = (compiled: ReturnType<typeof compileWithIds>, name: string) => {
  const element = compiled.document?.elements.find((candidate) => candidate.name === name);
  if (!element) throw new Error(`missing element ${name}`);
  return element;
};

const rootRecordFieldContentsIdFor = (
  compiled: ReturnType<typeof compileWithIds>,
  recordName: string,
  fieldName: string
) => {
  const recordValue = [...compiled.moduleSemanticAnalysis!.rootRecordValuesByStatementId.values()].find(
    (candidate) => candidate.value.name === recordName
  );
  if (!recordValue) throw new Error(`missing root record value ${recordName}`);
  if (!recordValue.value.typeIdentity) throw new Error(`missing record type identity for ${recordName}`);
  const recordAnalysis = compiled.sourceLexicalNamespace?.recordSemanticAnalysis;
  const definition = recordAnalysis?.definitionsByStatementId.get(recordValue.value.typeIdentity);
  if (!definition) throw new Error(`missing record definition for ${recordName}`);
  const field = definition.fields.find((candidate) => candidate.name === fieldName);
  if (!field) throw new Error(`missing ${recordName}.${fieldName} field`);
  return recordFieldContentsCollectionValueIdFor(
    recordValueCollectionIdFor([], recordValue.value.statementId),
    [field.identity]
  );
};

const collectionAliasTerminalIdFor = (
  collections: readonly ScalarProgramCollection[],
  startValueId: string
): string | null => {
  const byId = new Map(collections.map((collection) => [collection.valueId, collection]));
  const visited = new Set<string>();
  let valueId = startValueId;
  while (!visited.has(valueId)) {
    visited.add(valueId);
    const collection = byId.get(valueId);
    if (!collection) return null;
    if (collection.kind !== "alias") return valueId;
    valueId = collection.targetValueId;
  }
  return null;
};

const scalarBindingResultFor = (
  compiled: ReturnType<typeof compileWithIds>,
  result: ReturnType<typeof evaluateCompiled>,
  name: string
) => {
  const binding = compiled.bindingAnalysis!.catalog.bindings.find(
    (candidate) => candidate.kind === "typed" && candidate.name === name
  );
  if (!binding) throw new Error(`missing typed binding ${name}`);
  return result.computedScalarBindings?.get(binding.id);
};

const moduleLocalScalarBindingIdFor = (
  compiled: ReturnType<typeof compileWithIds>,
  instanceName: string,
  localName: string
) => {
  const instance = compiled.moduleSemanticAnalysis?.instances.find((candidate) => candidate.name === instanceName);
  if (!instance) throw new Error(`missing Module instance ${instanceName}`);
  if (!instance.callee) throw new Error(`missing resolved Module callee for ${instanceName}`);
  const definition = compiled.moduleSemanticAnalysis?.definitionsByStatementId.get(instance.callee.definitionStatementId);
  if (!definition) throw new Error(`missing Module definition for ${instanceName}`);
  const local = definition.localScalars.find((candidate) => candidate.name === localName);
  if (!local) throw new Error(`missing Module local ${localName}`);
  return moduleScalarBindingIdFor([instance.statementId], definition.statementId, local.statementId);
};

const moduleLocalScalarValue = (
  compiled: ReturnType<typeof compileWithIds>,
  result: ReturnType<typeof evaluateCompiled>,
  instanceName: string,
  localName: string
) => result.computedScalarBindings?.get(moduleLocalScalarBindingIdFor(compiled, instanceName, localName));

const expectValid = (compiled: ReturnType<typeof compileWithIds>) => {
  expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  expect((compiled.bindingIssueDiagnostics ?? []).filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  expect(compiled.document).not.toBeNull();
};

const expectModuleCarryResult = (source: string, prefix: string, expectedValue: number, authored?: true) => {
  const compiled = compileWithIds(source, prefix, authored);
  expectValid(compiled);
  const loop = compiled.document!.elements.find((element) => element.type === "forGroup");
  if (!loop || loop.type !== "forGroup") throw new Error("expected a materialized Module forGroup");
  const owner = compiled.moduleForGroupExecutionOwnerByElementId?.get(loop.id);
  if (!owner) throw new Error(`missing compiler-projected Module owner for ${loop.id}`);
  expect(Number.isInteger(owner.exitSourceOrder)).toBe(true);
  expect(owner.exitSourceOrder).toBeGreaterThanOrEqual(0);
  const plan = compiled.bindingVersions?.immutableForGroups?.get(owner.ownerStatementId);
  if (!plan?.executionOwner) throw new Error(`missing immutable-for execution owner for ${owner.ownerStatementId}`);
  expect(plan.executionOwner).toMatchObject({
    scopeId: owner.scopeId,
    exitSourceOrder: owner.exitSourceOrder,
    iterationBindingId: owner.iterationBindingId
  });
  expect(compiled.bindingVersions?.moduleForGroupExecutionOwnersByStatementId?.get(owner.ownerStatementId)).toMatchObject({
    kind: owner.kind,
    ownerStatementId: owner.ownerStatementId,
    scopeId: owner.scopeId,
    exitSourceOrder: owner.exitSourceOrder,
    ...(owner.entrySourceOrder !== undefined ? { entrySourceOrder: owner.entrySourceOrder } : {}),
    ...(owner.iterationBindingId ? { iterationBindingId: owner.iterationBindingId } : {})
  });

  const options = buildEvaluationOptions({
    compiledDocument: compiled as LastGoodDslDocument,
    evaluationLimitIndex: compiled.document!.evaluationLimitIndex
  });
  expect(options.moduleForGroupExecutionOwnerByElementId?.get(loop.id)).toMatchObject(owner);
  const rustInput = buildRustEvaluationInput(compiled.document!.elements, options);
  expect(rustInput.bindingVersions?.forGroupOwners).toContainEqual(expect.objectContaining({
    ownerStatementId: owner.ownerStatementId,
    elementId: loop.id,
    moduleExecutionOwner: true
  }));

  const result = evaluateCompiled(compiled);
  expect(result.errors).toEqual([]);
  const resultBinding = compiled.bindingAnalysis?.catalog.bindings.find((binding) => binding.name === "result");
  if (!resultBinding) throw new Error("missing Module carry result binding");
  expect(result.computedScalarBindings?.get(resultBinding.id)).toMatchObject({
    status: "ok",
    value: { kind: "number", value: expectedValue }
  });
  return { compiled, loop, owner, result };
};

describe("module scalar runtime integration", () => {
  it("resolves generated drawable occurrences by explicit and loop-variable index", () => {
    const compiled = compileWithIds([
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 100, y: 0)",
      "for i in range(min: 0, max: 1, step: 1) {",
      "  line Mark = segment(start: A, end: B)",
      "  line Out = offset(sources: [Mark[i]], distance: Mark[i]#length, side: @left, closed: false, suppressTrimWarnings: false)",
      "}"
    ].join("\n"), "for-group-occurrence-index", true);
    expectValid(compiled);
    const evaluated = evaluateCompiled(compiled);
    expect(evaluated.errors).toEqual([]);
    const outputs = [...evaluated.computedGeometry.entries()]
      .filter(([id, geometry]) => id.includes("for-group-occurrence-index:") && geometry.kind === "offsetLine")
      .map(([, geometry]) => geometry);
    expect(outputs).toHaveLength(2);
    expect(outputs.every((geometry) => geometry.kind === "offsetLine" && geometry.length === 100)).toBe(true);
  });

  it("resolves occurrence targets in a materialized module body", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module M() {",
      "  point A = coordinate(x: 0, y: 0)",
      "  point B = coordinate(x: 100, y: 0)",
      "  for i in range(min: 0, max: 1, step: 1) {",
      "    line Mark = segment(start: A, end: B)",
      "    line Out = offset(sources: [Mark[i]], distance: Mark[i]#length, side: @left, closed: false, suppressTrimWarnings: false)",
      "  }",
      "}",
      "instance One = M()"
    ].join("\n"), "module-for-group-occurrence-index", true);
    expectValid(compiled);
    const evaluated = evaluateCompiled(compiled);
    expect(evaluated.errors).toEqual([]);
    expect([...evaluated.computedGeometry.values()].filter((geometry) => geometry.kind === "offsetLine")).toHaveLength(2);
  });

  it("serializes materialized module forGroup picks with authored occurrence ordinals", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module M() {",
      "  point A = coordinate(x: 0, y: 0)",
      "  point B = coordinate(x: 100, y: 0)",
      "  for i in range(min: 0, max: 1, step: 1) {",
      "    line Mark = segment(start: A, end: B)",
      "    line Target = segment(start: (0, 0), end: (1, 0))",
      "  }",
      "}",
      "instance One = M()",
      "line RootTarget = segment(start: (0, 0), end: (1, 0))"
    ].join("\n"), "module-for-group-pick");
    expectValid(compiled);
    const evaluated = evaluateCompiled(compiled);
    expect(evaluated.errors).toEqual([]);
    const instance = elementNamed(compiled, "One");
    const target = compiled.document!.elements.find((element) =>
      element.name === "Target" &&
      element.parentGroupId !== undefined &&
      compiled.document!.elements.find((parent) => parent.id === element.parentGroupId)?.parentGroupId === instance.id
    );
    const mark = compiled.document!.elements.find((element) =>
      element.name === "Mark" &&
      element.parentGroupId !== undefined &&
      compiled.document!.elements.find((parent) => parent.id === element.parentGroupId)?.parentGroupId === instance.id
    );
    expect(target).toBeDefined();
    expect(mark).toBeDefined();
    if (!target || !mark) return;
    const candidates = pickCandidates(compiled.document!.elements, evaluated, {
      activePointPickTarget: null,
      activeLinePickTarget: { elementId: target.id, parameterKey: "baseLineIds" },
      activeNumericReferencePickTarget: null,
      moduleSemanticContext: {
        moduleMaterialization: compiled.moduleMaterialization,
        moduleSemanticAnalysis: compiled.moduleSemanticAnalysis,
        sourceLexicalNamespace: compiled.sourceLexicalNamespace,
        statementInfoByElementId: compiled.statementMap!.byElementId
      }
    });
    const generated = candidates
      .filter((candidate) => candidate.referenceElementId === mark.id)
      .flatMap((candidate) => candidate.options.flatMap((option) =>
        option.kind === "point" || option.kind === "line" ? [option.sourceReference] : []
      ));
    expect(generated).toEqual([
      { base: "Mark", occurrenceIndex: 0 },
      { base: "Mark", occurrenceIndex: 1 }
    ]);
  });

  it("retains nested forGroup occurrence paths while resolving the inner drawable", () => {
    const compiled = compileWithIds([
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 100, y: 0)",
      "for i in range(min: 0, max: 1, step: 1) {",
      "  for j in range(min: 0, max: 1, step: 1) {",
      "    line Mark = segment(start: A, end: B)",
      "    line Out = offset(sources: [Mark[0]], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)",
      "  }",
      "}"
    ].join("\n"), "nested-for-group-occurrence-index");
    expectValid(compiled);
    const evaluated = evaluateCompiled(compiled);
    expect(evaluated.errors).toEqual([]);
    const rows = (evaluated.forGroupGeneratedRows ?? []).filter((row) => row.elementName.includes("Out"));
    expect(rows).toHaveLength(4);
    expect(rows.every((row) => row.occurrencePath.length > 0)).toBe(true);
    expect(rows.every((row) => row.occurrencePath.length === 2)).toBe(true);
  });

  it("reports invalid, out-of-range, and ambiguous generated occurrence references", () => {
    const compiled = compileWithIds([
      "nui 1",
      "const negative: number = -1",
      "for i in range(min: 0, max: 1, step: 1) {",
      "  line Mark = segment(start: (0, 0), end: (100, 0))",
      "  line BadNegative = offset(sources: [Mark[negative]], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)",
      "  line BadFractional = offset(sources: [Mark[0.5]], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)",
      "  line BadRange = offset(sources: [Mark[9]], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)",
      "  line Ambiguous = offset(sources: [Mark], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)",
      "}"
    ].join("\n"), "for-group-occurrence-errors");
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors.filter((error) => error.message.includes("evaluation-collection-index-invalid"))).not.toHaveLength(0);
    expect(result.errors.filter((error) => error.message.includes("evaluation-collection-index-unavailable"))).not.toHaveLength(0);
    expect([...result.computedGeometry.values()].filter((geometry) => geometry.kind === "offsetLine")).toHaveLength(0);
  });

  it("evaluates conditional collection length and index for both selected branches", () => {
    for (const [flag, expectedLength, expectedItem] of [
      [true, 1, 1],
      [false, 2, 3]
    ] as const) {
      const compiled = compileWithIds([
        "nui 1",
        `const flag: boolean = ${flag}`,
        "const leftValues: number[] = [1]",
        "const rightValues: number[] = [2, 3]",
        "const selected: number[] = if (flag) { leftValues } else { rightValues }",
        "const count: number = selected.length",
        "const item: number = selected[count - 1]"
      ].join("\n"), `conditional-collection-runtime-${flag}`);
      expectValid(compiled);
      const evaluated = evaluateCompiled(compiled);
      const bindingValue = (name: string) => {
        const binding = compiled.bindingAnalysis?.catalog.bindings.find((candidate) => candidate.name === name);
        return binding ? evaluated.computedScalarBindings?.get(binding.id) : undefined;
      };
      expect(bindingValue("count")).toMatchObject({ status: "ok", value: { kind: "number", value: expectedLength } });
      expect(bindingValue("item")).toMatchObject({ status: "ok", value: { kind: "number", value: expectedItem } });
    }
  });

  it("evaluates indexed path properties for root and instance-scoped Module collections", () => {
    const compiled = compileWithIds([
      "nui 1",
      "line A = segment(start: (0, 0), end: (50, 0))",
      "line B = segment(start: (50, 0), end: (50, 30))",
      "const paths: path[] = [A, B]",
      "const index: number = 1",
      "const count: number = paths.length",
      "const first: number = paths[0]#length",
      "const second: number = paths[1]#length",
      "const dynamic: number = paths[index]#length",
      "const selected: path = paths[0]",
      "const selectedLength: number = selected#length",
      "line Curve = polyline(points: [(0, 0), (30, 0), (30, 40)], closed: false)",
      "const curvePaths: path[] = [Curve]",
      "const indexedCurveLength: number = curvePaths[0]#length",
      "const takeBoth: boolean = true",
      "const many: path[] = if (takeBoth) { [A, B] } else { [A] }",
      "const manyCount: number = many.length",
      "const manySecond: number = many[1]#length",
      "const takeOne: boolean = false",
      "const one: path[] = if (takeOne) { [A, B] } else { [A] }",
      "const oneCount: number = one.length",
      "const oneFirst: number = one[0]#length",
      "module Measure(paths: path[], index: number) {",
      "  const count: number = paths.length",
      "  const selected: number = paths[index]#length",
      "  export { count: count, selected: selected }",
      "}",
      "instance First = Measure(paths: [A, B], index: 0)",
      "instance Second = Measure(paths: [A, B], index: 1)",
      "instance Curved = Measure(paths: [Curve], index: 0)"
    ].join("\n"), "issue-1817-root-module-path-property", true);
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const expectedRootValues = {
      count: 2,
      first: 50,
      second: 30,
      dynamic: 30,
      selectedLength: 50,
      indexedCurveLength: 70,
      manyCount: 2,
      manySecond: 30,
      oneCount: 1,
      oneFirst: 50
    };
    for (const [name, value] of Object.entries(expectedRootValues)) {
      const actual = scalarBindingResultFor(compiled, result, name);
      expect(actual, `${name}: ${JSON.stringify(actual)}`).toMatchObject({
        status: "ok",
        value: { kind: "number", value }
      });
    }
    expect(moduleLocalScalarValue(compiled, result, "First", "selected")).toMatchObject({
      status: "ok", value: { kind: "number", value: 50 }
    });
    expect(moduleLocalScalarValue(compiled, result, "Second", "selected")).toMatchObject({
      status: "ok", value: { kind: "number", value: 30 }
    });
    expect(moduleLocalScalarValue(compiled, result, "Curved", "selected")).toMatchObject({
      status: "ok", value: { kind: "number", value: 70 }
    });
  });

  it.each([
    ["-1", "negative"],
    ["1 / 2", "fractional"],
    ["1 + 1", "out of range"]
  ])("keeps indexed geometry property %s errors for a %s selector", (index, label) => {
    const compiled = compileWithIds([
      "nui 1",
      "line A = segment(start: (0, 0), end: (50, 0))",
      "line B = segment(start: (50, 0), end: (50, 30))",
      "const paths: path[] = [A, B]",
      `const index: number = ${index}`,
      "const selectedLength: number = paths[index]#length"
    ].join("\n"), `issue-1817-invalid-index-${index.replaceAll(" ", "")}`, true);
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(scalarBindingResultFor(compiled, result, "selectedLength"), `${label} selector`).toMatchObject({
      status: "error",
      issueCode: "evaluation-collection-index-invalid"
    });
  });

  it("short-circuits omitted optional collection values before an unsafe RHS", () => {
    const compiled = compileWithIds([
      "nui 1",
      "const supplied: number[] = [7, 8]",
      "module M(optional: number[]?) {",
      "  const selected: number[] = optional ?? [42]",
      "  const count: number = selected.length",
      "}",
      "instance Absent = M()",
      "instance Present = M(optional: supplied)"
    ].join("\n"), "optional-collection-short-circuit");
    expectValid(compiled);
    const evaluated = evaluateCompiled(compiled);
    expect(evaluated.errors).toEqual([]);
    const countValues = (compiled.bindingAnalysis?.catalog.bindings ?? [])
      .filter((candidate) => candidate.kind === "typed" && candidate.name === "count")
      .flatMap((binding) => {
        const value = evaluated.computedScalarBindings?.get(binding.id);
        return value?.status === "ok" && value.value.kind === "number" ? [value.value.value] : [];
      });
    expect(countValues).toEqual([1, 2]);
  });

  it("shares Unicode choice labels between scalar and collection matches", () => {
    const compiled = compileWithIds([
      "nui 1",
      "const side: choice(左, 右) = @左",
      "const selected: number[] = match side { @左 => [1] @右 => [2, 3] }",
      "const count: number = selected.length",
      "const item: number = selected[0]"
    ].join("\n"), "unicode-collection-match");
    expectValid(compiled);
    const evaluated = evaluateCompiled(compiled);
    const bindingValue = (name: string) => {
      const binding = compiled.bindingAnalysis?.catalog.bindings.find((candidate) => candidate.name === name);
      return binding ? evaluated.computedScalarBindings?.get(binding.id) : undefined;
    };
    expect(bindingValue("count")).toMatchObject({ status: "ok", value: { kind: "number", value: 1 } });
    expect(bindingValue("item")).toMatchObject({ status: "ok", value: { kind: "number", value: 1 } });
  });

  it("uses the same collection runtime environment inside a collection condition", () => {
    const compiled = compileWithIds([
      "nui 1",
      "const left: number[] = [10]",
      "const right: number[] = [20, 30]",
      "const selected: number[] = if (right.length > 1) { left } else { right }",
      "const item: number = selected[0]"
    ].join("\n"), "nested-collection-condition");
    expectValid(compiled);
    const evaluated = evaluateCompiled(compiled);
    const binding = compiled.bindingAnalysis?.catalog.bindings.find((candidate) => candidate.name === "item");
    expect(binding ? evaluated.computedScalarBindings?.get(binding.id) : undefined).toMatchObject({
      status: "ok",
      value: { kind: "number", value: 10 }
    });
  });

  it("evaluates collection selectors at their owning declaration source order", () => {
    const compiled = compileWithIds([
      "nui 1",
      "const base: number[] = [2]",
      "const selectedByIndex: number[] = if (base[0] > 0) { [10] } else { [20, 30] }",
      "const indexItem: number = selectedByIndex[0]",
      "const selectedByLength: number[] = if (base.length > 0) { [11] } else { [21, 31] }",
      "const lengthCount: number = selectedByLength.length",
      "const lengthItem: number = selectedByLength[0]",
      "const choices: choice(left, right)[] = [@left]",
      "const selectedByMatch: number[] = match choices[0] { @left => [12] @right => [22, 32] }",
      "const matchItem: number = selectedByMatch[0]",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line AB = segment(start: A, end: B)",
      "const selectedByProperty: point[] = if (AB#length > 0) { [A, B] } else { [A] }",
      "const propertyCount: number = selectedByProperty.length",
      "line PropertyUse = segment(start: selectedByProperty[0], end: selectedByProperty[1])",
      "const selectedByBuiltin: point[] = if (distance(A, B) > 0) { [A, B] } else { [A] }",
      "const builtinCount: number = selectedByBuiltin.length",
      "line BuiltinUse = segment(start: selectedByBuiltin[0], end: selectedByBuiltin[1])"
    ].join("\n"), "collection-selector-source-order", true);
    expectValid(compiled);
    const evaluated = evaluateCompiled(compiled);
    expect(evaluated.errors).toEqual([]);
    const valueFor = (name: string) => {
      const binding = compiled.bindingAnalysis?.catalog.bindings.find((candidate) => candidate.kind === "typed" && candidate.name === name);
      return binding ? evaluated.computedScalarBindings?.get(binding.id) : undefined;
    };
    expect(valueFor("indexItem")).toMatchObject({ status: "ok", value: { kind: "number", value: 10 } });
    expect(valueFor("lengthCount")).toMatchObject({ status: "ok", value: { kind: "number", value: 1 } });
    expect(valueFor("lengthItem")).toMatchObject({ status: "ok", value: { kind: "number", value: 11 } });
    expect(valueFor("matchItem")).toMatchObject({ status: "ok", value: { kind: "number", value: 12 } });
    expect(valueFor("propertyCount")).toMatchObject({ status: "ok", value: { kind: "number", value: 2 } });
    expect(valueFor("builtinCount")).toMatchObject({ status: "ok", value: { kind: "number", value: 2 } });
    expect(evaluated.computedGeometry.get(elementNamed(compiled, "PropertyUse").id)).toMatchObject({
      kind: "line",
      start: { x: 0, y: 0 },
      end: { x: 10, y: 0 }
    });
    expect(evaluated.computedGeometry.get(elementNamed(compiled, "BuiltinUse").id)).toMatchObject({
      kind: "line",
      start: { x: 0, y: 0 },
      end: { x: 10, y: 0 }
    });
  });

  it("selects a lazy collection value-if before length and indexing", () => {
    const compiled = compileWithIds([
      "nui 1",
      "const flag: boolean = true",
      "const leftValues: number[] = [1]",
      "const rightValues: number[] = [2, 3]",
      "const selected: number[] = if (flag) { leftValues } else { rightValues }",
      "const count: number = selected.length",
      "const item: number = selected[0]"
    ].join("\n"));
    expectValid(compiled);
    const evaluated = evaluateCompiled(compiled);
    const bindingValue = (name: string) => {
      const binding = compiled.bindingAnalysis?.catalog.bindings.find((candidate) => candidate.name === name);
      return binding ? evaluated.computedScalarBindings?.get(binding.id) : undefined;
    };
    expect(bindingValue("count")).toMatchObject({ status: "ok", value: { kind: "number", value: 1 } });
    expect(bindingValue("item")).toMatchObject({ status: "ok", value: { kind: "number", value: 1 } });
  });

  it("selects exhaustive choice collection matches lazily", () => {
    const compiled = compileWithIds([
      "nui 1",
      "const side: choice(left, right) = @left",
      "const leftValues: number[] = [1]",
      "const rightValues: number[] = [2, 3]",
      "const selected: number[] = match side { @left => leftValues @right => rightValues }",
      "const count: number = selected.length",
      "const item: number = selected[0]"
    ].join("\n"));
    expectValid(compiled);
    const evaluated = evaluateCompiled(compiled);
    const bindingValue = (name: string) => {
      const binding = compiled.bindingAnalysis?.catalog.bindings.find((candidate) => candidate.name === name);
      return binding ? evaluated.computedScalarBindings?.get(binding.id) : undefined;
    };
    expect(bindingValue("count")).toMatchObject({ status: "ok", value: { kind: "number", value: 1 } });
    expect(bindingValue("item")).toMatchObject({ status: "ok", value: { kind: "number", value: 1 } });
  });

  it("keeps a value-for leaf inside collection conditionals lazy", () => {
    const compiled = compileWithIds([
      "nui 1",
      "const flag: boolean = true",
      "const values: number[] = [2, 3]",
      "const selected: number[] = if (flag) { for value in values { value * 2 } } else { [1] }",
      "const item: number = selected[1]"
    ].join("\n"));
    expectValid(compiled);
    const evaluated = evaluateCompiled(compiled);
    const binding = compiled.bindingAnalysis?.catalog.bindings.find((candidate) => candidate.name === "item");
    expect(binding ? evaluated.computedScalarBindings?.get(binding.id) : undefined).toMatchObject({
      status: "ok",
      value: { kind: "number", value: 6 }
    });
  });

  it("selects Module collection branches per instance", () => {
    const compiled = compileAuthored([
      "nui 1",
      "module M(flag: boolean) {",
      "  const out: number[] = if (flag) { [1] } else { [2, 3] }",
      "  export { out: out }",
      "}",
      "instance A = M(flag: true)",
      "instance B = M(flag: false)",
      "const a: number = A.out[0]",
      "const b: number = B.out[1]",
      "const alen: number = A.out.length",
      "const blen: number = B.out.length"
    ].join("\n"));
    expectValid(compiled);
    const evaluated = evaluateCompiled(compiled);
    const bindingValue = (name: string) => {
      const binding = compiled.bindingAnalysis?.catalog.bindings.find((candidate) => candidate.name === name);
      return binding ? evaluated.computedScalarBindings?.get(binding.id) : undefined;
    };
    expect(bindingValue("a")).toMatchObject({ status: "ok", value: { kind: "number", value: 1 } });
    expect(bindingValue("b")).toMatchObject({ status: "ok", value: { kind: "number", value: 3 } });
    expect(bindingValue("alen")).toMatchObject({ status: "ok", value: { kind: "number", value: 1 } });
    expect(bindingValue("blen")).toMatchObject({ status: "ok", value: { kind: "number", value: 2 } });
  });

  it("uses the shared scalar value-if semantics for Module exports and skips an unselected branch", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module ChoiceModule(flag: boolean) {",
      "  const amount: number =",
      "    if (flag) {",
      "    10",
      "  } else {",
      "    1 / 0",
      "  }",
      "  const side: choice(left, right) =",
      "    if (flag) {",
      "    @left",
      "  } else {",
      "    @right",
      "  }",
      "  export { amount: amount, side: side }",
      "}",
      "instance A = ChoiceModule(flag: true)",
      "const selected: number = A.amount",
      "const selectedSide: choice(left, right) = A.side"
    ].join("\n"), "task6", true);
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const bindingValue = (name: string) => {
      const binding = compiled.bindingAnalysis?.catalog.bindings.find((candidate) => candidate.name === name);
      return binding ? result.computedScalarBindings?.get(binding.id) : undefined;
    };
    expect(bindingValue("A::amount")).toEqual({
      status: "ok",
      type: { kind: "number" },
      value: { kind: "number", value: 10 }
    });
    expect(bindingValue("A::side")).toEqual({
      status: "ok",
      type: { kind: "choice", options: ["left", "right"] },
      value: { kind: "choice", value: "left", options: ["left", "right"] }
    });
    expect(bindingValue("selectedSide")).toEqual(bindingValue("A::side"));
  });

  it("resolves Module-local and exported value matches through the production runtime path", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module MatchModule(size: choice(small, large)) {",
      "  const localAmount: number =",
      "    match size {",
      "      @small => 10",
      "      @large => 1 / 0",
      "    }",
      "  const amount: number = localAmount",
      "  const side: choice(left, right) =",
      "    match size {",
      "      @small => @left",
      "      @large => @right",
      "    }",
      "  export { amount: amount, side: side }",
      "}",
      "instance A = MatchModule(size: @small)",
      "const selected: number = A.amount",
      "const selectedSide: choice(left, right) = A.side"
    ].join("\n"), "task6", true);
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const bindingValue = (name: string) => {
      const binding = compiled.bindingAnalysis?.catalog.bindings.find((candidate) => candidate.name === name);
      return binding ? result.computedScalarBindings?.get(binding.id) : undefined;
    };
    expect(bindingValue("A::amount")).toEqual({
      status: "ok",
      type: { kind: "number" },
      value: { kind: "number", value: 10 }
    });
    expect(bindingValue("A::side")).toEqual({
      status: "ok",
      type: { kind: "choice", options: ["left", "right"] },
      value: { kind: "choice", value: "left", options: ["left", "right"] }
    });
    expect(bindingValue("selected")).toEqual(bindingValue("A::amount"));
    expect(bindingValue("selectedSide")).toEqual(bindingValue("A::side"));
  });

  it("does not lower an omitted optional value from a compound presence guard", () => {
    const compiled = compileWithIds([
      "nui 1",
      "",
      "module M(",
      "  value: number?,",
      ") {",
      "  if ((value ?? 0) > 0) {",
      "    const okay: number = value ?? 0",
      "  }",
      "}",
      "",
      "instance Use = M()"
    ].join("\n"));
    expectValid(compiled);
    expect(compiled.bindingIssueDiagnostics ?? []).toEqual([]);
    expect(evaluateCompiled(compiled).errors).toEqual([]);
  });

  it("keeps omitted optional scalars absent and materializes supplied values", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module M(value: number?) {",
      "  if ((value ?? 0) > 0) {",
      "    const okay: number = value ?? 0",
      "    point P = coordinate(x: okay, y: 0)",
      "  }",
      "}",
      "instance Absent = M()",
      "instance Present = M(value: 4)"
    ].join("\n"));
    expectValid(compiled);
    expect(compiled.bindingIssueDiagnostics ?? []).toEqual([]);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const points = compiled.document!.elements.filter((element) => element.name === "P");
    expect(points).toHaveLength(2);
    expect(points.map((point) => result.computedGeometry.get(point.id))).toEqual([
      undefined,
      expect.objectContaining({ kind: "point", x: 4, y: 0 })
    ]);
    const parameterBindings = compiled.bindingAnalysis!.catalog.bindings.filter((binding) => binding.name === "value");
    expect(parameterBindings).toHaveLength(2);
  });

  it("keeps omitted optional module placeholders monotonic in the Rust mutation payload", () => {
    const compiled = compileWithIds([
      "nui 1",
      "",
      "module M(value: number?) {",
      "  if ((value ?? 0) > 0) {",
      "    point P = coordinate(",
      "      x: value ?? 0,",
      "      y: 10,",
      "    )",
      "  }",
      "}",
      "",
      "instance Absent = M()",
      "instance Present = M(",
      "  value: 30,",
      ")"
    ].join("\n"));
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.bindingIssueDiagnostics ?? []).toEqual([]);
    const document = compiled.document;
    const statementMap = compiled.statementMap;
    const majorVersion = compiled.majorVersion;
    if (!document || !statementMap || majorVersion === null) {
      throw new Error("expected a compiled document");
    }

    const options = buildEvaluationOptions({
      compiledDocument: { ...compiled, document, statementMap, majorVersion },
      evaluationLimitIndex: document.evaluationLimitIndex
    });
    const input = buildRustEvaluationInput(document.elements, options);
    expect(input.bindingVersions).toBeDefined();
    expect(input.conditionExpressions).toBeDefined();

    const sourceOrders = input.bindingVersions!.elementSourceOrders;
    expect(sourceOrders).toHaveLength(document.elements.length);
    expect(sourceOrders.map((entry) => entry.sourceOrder)).toEqual([0, 2, 3, 4, 6, 7]);
    for (let index = 1; index < sourceOrders.length; index += 1) {
      expect(sourceOrders[index].sourceOrder).toBeGreaterThanOrEqual(sourceOrders[index - 1].sourceOrder);
    }

    const executionUnits = input.bindingVersions!.elementSourceExecutionUnits;
    expect(executionUnits).toBeDefined();
    for (let index = 1; index < sourceOrders.length; index += 1) {
      if (sourceOrders[index].sourceOrder === sourceOrders[index - 1].sourceOrder) {
        expect(executionUnits![index].executionUnit).toBe(executionUnits![index - 1].executionUnit);
      }
    }

    const points = document.elements.filter((element) => element.name === "P");
    const absentInstance = document.elements.find((element) => element.name === "Absent");
    const presentInstance = document.elements.find((element) => element.name === "Present");
    expect(points).toHaveLength(2);
    expect(absentInstance).toBeDefined();
    expect(presentInstance).toBeDefined();
    const sourceOrderByElementId = new Map(sourceOrders.map((entry) => [entry.elementId, entry.sourceOrder]));
    expect(sourceOrderByElementId.get(points[0].id)).toBeLessThan(sourceOrderByElementId.get(presentInstance!.id)!);
    expect(sourceOrderByElementId.get(presentInstance!.id)).toBeLessThan(sourceOrderByElementId.get(points[1].id)!);
    expect(sourceOrderByElementId.get(points[1].id)).toBe(compiled.scalarExecutionPositionByRuntimeElementId!.get(points[1].id));
  });

  it("does not lower an else-local when a negated optional presence guard is false", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module M(value: number?) {",
      "  if ((value ?? 0) > 0) {",
      "  } else {",
      "    const okay: number = value ?? 0",
      "  }",
      "}",
      "instance Use = M()"
    ].join("\n"));
    expectValid(compiled);
    expect(compiled.bindingIssueDiagnostics ?? []).toEqual([]);
    expect(evaluateCompiled(compiled).errors).toEqual([]);
  });

  it("keeps defaulted optional Module values distinct from explicit none", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module M(value: number?, fallback: number? = 10) {",
      "  const selected: number = fallback ?? 0",
      "  point P = coordinate(x: selected, y: 0)",
      "}",
      "instance Omitted = M()",
      "instance ExplicitNone = M(fallback: none)",
      "instance Present = M(fallback: 4)"
    ].join("\n"));
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const points = compiled.document!.elements.filter((element) => element.name === "P");
    expect(points.map((point) => result.computedGeometry.get(point.id))).toEqual([
      expect.objectContaining({ kind: "point", x: 10, y: 0 }),
      expect.objectContaining({ kind: "point", x: 0, y: 0 }),
      expect.objectContaining({ kind: "point", x: 4, y: 0 })
    ]);
  });

  it("carries lowered module numeric expressions through typed runtime materialization", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module Example(seed: number) {",
      "  point P = coordinate(x: seed ^ 2, y: 5 % 3)",
      "}",
      "instance A = Example(seed: 3)"
    ].join("\n"));
    expectValid(compiled);
    const p = elementNamed(compiled, "P");
    const numericBindings = (compiled.materializedNumericBindings ?? [])
      .filter((entry) => entry.elementId === p.id);
    expect(numericBindings).toHaveLength(2);
    expect(numericBindings.every((entry) => entry.binding.typedExpression)).toBe(true);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(p.id)).toMatchObject({ kind: "point", x: 9, y: 2 });
  });

  it("lowers materialized Module numeric iteration references through their canonical BindingId", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module M() {",
      "  const negative: number = -3",
      "  const items: number[] = [2, 7, negative]",
      "  for x in items {",
      "    point Mark = coordinate(x: x, y: 0)",
      "  }",
      "}",
      "instance Use = M()"
    ].join("\n"), "module-iteration-numeric-binding");
    expectValid(compiled);

    const materializedNumericBindings = compiled.materializedNumericBindings ?? [];
    const mark = elementNamed(compiled, "Mark");
    const xBinding = materializedNumericBindings.find((entry) =>
      entry.elementId === mark.id && entry.binding.parameterKey === "x"
    )?.binding;
    const iterationBindingIds = new Set((compiled.bindingAnalysis?.catalog.bindings ?? [])
      .filter((binding) => binding.kind === "iteration" && binding.name === "x")
      .map((binding) => binding.id));
    expect(xBinding?.typedExpression).toBeDefined();
    expect(xBinding?.references).toHaveLength(1);
    expect(iterationBindingIds.has(xBinding?.references[0]?.bindingId ?? "")).toBe(true);

    const result = evaluateCompiled(compiled);
    const rows = (result.forGroupGeneratedRows ?? []).filter((row) => row.elementName.includes("Mark"));
    expect(result.errors).toEqual([]);
    expect(rows.map((row) => row.iterationIndex)).toEqual([0, 1, 2]);
    expect(rows.map((row) => result.computedGeometry.get(row.generatedElementId))).toEqual([
      expect.objectContaining({ kind: "point", x: 2, y: 0 }),
      expect.objectContaining({ kind: "point", x: 7, y: 0 }),
      expect.objectContaining({ kind: "point", x: -3, y: 0 })
    ]);
  });

  it("keeps an empty scalar program for ref-free typed numeric module expressions", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module Example() {",
      "  point P = coordinate(x: 2 ^ 3, y: 5 % 3)",
      "}",
      "instance A = Example()"
    ].join("\n"));
    expectValid(compiled);
    expect(compiled.scalarProgram).toBeDefined();
    expect(compiled.scalarProgram?.statements).toEqual([]);
    expect(compiled.numericBindings).toBeDefined();

    const p = elementNamed(compiled, "P");
    const numericBindings = (compiled.materializedNumericBindings ?? [])
      .filter((entry) => entry.elementId === p.id);
    expect(numericBindings).toHaveLength(2);
    expect(numericBindings.every((entry) => entry.binding.typedExpression)).toBe(true);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(p.id)).toMatchObject({ kind: "point", x: 8, y: 2 });
  });

  it("evaluates module geometry builtin operands through the production lowered path", () => {
    const compiled = compileAuthored([
      "nui 1",
      "point P = coordinate(x: 3, y: 4)",
      "line Baseline = segment(start: (0, 0), end: (1, 0))",
      "module Example(baseline: line, p: point, delta: number) {",
      "  const measured: number = distance(baseline#start, p)",
      "  point Q = coordinate(",
      "    x: measured + delta,",
      "    y: lineDistance(p, baseline)",
      "  )",
      "  export { Q: Q }",
      "}",
      "instance Use = Example(baseline: Baseline, p: P, delta: 2)",
      "point ExpectedModuleQ = coordinate(x: 7, y: 4)",
      "const moduleCheck: number = distance(Use.Q, ExpectedModuleQ)"
    ].join("\n"));
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const modulePoint = elementNamed(compiled, "Q");
    expect(result.computedGeometry.get(modulePoint.id)).toMatchObject({ kind: "point", x: 7, y: 4 });
    const moduleCheck = compiled.bindingAnalysis!.catalog.bindings.find((binding) => binding.name === "moduleCheck");
    expect(moduleCheck).toBeDefined();
    expect(result.computedScalarBindings?.get(moduleCheck!.id)).toEqual({
      status: "ok",
      type: { kind: "number" },
      value: { kind: "number", value: 0 }
    });
  });

  it("materializes a Module geometry parameter through the shared source target", () => {
    const compiled = compileAuthored([
      "nui 1",
      "line Baseline = segment(start: (0, 0), end: (10, 0))",
      "point SourcePoint = coordinate(x: 3, y: 4)",
      "module PointConsumer(input: point) {",
      "  point PointOutput = from(source: input)",
      "  export { PointOutput: PointOutput }",
      "}",
      "instance PointUse = PointConsumer(input: SourcePoint)",
      "module Consumer(input: path) {",
      "  path Output = from(source: input)",
      "  export { Output: Output }",
      "}",
      "instance Use = Consumer(input: Baseline)",
      "path RootCopy = from(source: Use.Output)"
    ].join("\n"), "materialized-module-geometry");
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const output = elementNamed(compiled, "Output");
    expect(output.type).toBe("materializedPath");
    expect(result.computedGeometry.get(output.id)).toMatchObject({
      kind: "line",
      elementId: output.id,
      start: { x: 0, y: 0 },
      end: { x: 10, y: 0 }
    });
    const rootCopy = elementNamed(compiled, "RootCopy");
    expect(result.computedGeometry.get(rootCopy.id)).toMatchObject({
      kind: "line",
      elementId: rootCopy.id,
      start: { x: 0, y: 0 },
      end: { x: 10, y: 0 }
    });
    const pointOutput = elementNamed(compiled, "PointOutput");
    expect(result.computedGeometry.get(pointOutput.id)).toMatchObject({
      kind: "point",
      elementId: pointOutput.id,
      x: 3,
      y: 4
    });
  });

  it("projects Module export aliases and root alias chains as concrete geometry value producers", () => {
    const compiled = compileAuthored([
      "nui 1",
      "module AliasProvider(input: point) {",
      "  const Output: point = input",
      "  line DirectConsumer = segment(start: Output, end: (0, 0))",
      "  export { Output: Output }",
      "}",
      "point SourceA = coordinate(x: 11, y: 2)",
      "point SourceB = coordinate(x: 20, y: 5)",
      "instance A = AliasProvider(input: SourceA)",
      "instance B = AliasProvider(input: SourceB)",
      "const RootA: point = A.Output",
      "const ChainA: point = RootA",
      "const RootB: point = B.Output",
      "const ChainB: point = RootB",
      "line UseA = segment(start: ChainA, end: (0, 0))",
      "line UseB = segment(start: ChainB, end: (0, 0))"
    ].join("\n"), "module-geometry-value-alias-producers");
    expectValid(compiled);

    const runtimeOptions = buildEvaluationOptions({
      compiledDocument: compiled as LastGoodDslDocument,
      evaluationLimitIndex: compiled.document!.evaluationLimitIndex
    });
    const program = runtimeOptions.geometryValueProgram ?? [];
    const moduleDefinition = compiled.moduleSemanticAnalysis!.definitions.find((definition) => definition.name === "AliasProvider");
    const exportedAlias = moduleDefinition?.localGeometryValues.find((value) => value.name === "Output");
    expect(exportedAlias).toBeDefined();
    const rootValue = (name: string) => compiled.moduleSemanticAnalysis!.geometryValues.find((value) =>
      value.ownerModuleDefinitionStatementId === null && value.name === name
    );
    const rootA = rootValue("RootA");
    const chainA = rootValue("ChainA");
    const rootB = rootValue("RootB");
    const chainB = rootValue("ChainB");
    expect([rootA, chainA, rootB, chainB].every(Boolean)).toBe(true);

    const entryFor = (statementId: string) => program.find((entry) => entry.sourceStatementId === statementId);
    const exportedEntries = program.filter((entry) => entry.sourceStatementId === exportedAlias!.statementId);
    expect(exportedEntries).toHaveLength(2);
    expect(new Set(exportedEntries.map((entry) => JSON.stringify(entry.occurrence.instancePath))).size).toBe(2);
    expect(exportedEntries.every((entry) => entry.construction.kind === "reference")).toBe(true);

    const rootEntries = [rootA, chainA, rootB, chainB].map((value) => entryFor(value!.statementId));
    expect(rootEntries).toHaveLength(4);
    expect(rootEntries.every((entry) => entry?.construction.kind === "reference")).toBe(true);
    const rootAEntry = entryFor(rootA!.statementId)!;
    const chainAEntry = entryFor(chainA!.statementId)!;
    const rootBEntry = entryFor(rootB!.statementId)!;
    const chainBEntry = entryFor(chainB!.statementId)!;
    expect(rootAEntry.construction).toMatchObject({
      kind: "reference",
      target: { statementId: elementNamed(compiled, "SourceA").id }
    });
    expect(rootBEntry.construction).toMatchObject({
      kind: "reference",
      target: { statementId: elementNamed(compiled, "SourceB").id }
    });
    expect(chainAEntry.construction).toMatchObject({
      kind: "reference",
      target: { statementId: elementNamed(compiled, "SourceA").id }
    });
    expect(chainBEntry.construction).toMatchObject({
      kind: "reference",
      target: { statementId: elementNamed(compiled, "SourceB").id }
    });
    const rootAliasExportTargets = [rootAEntry, rootBEntry].map((entry) =>
      entry.construction.kind === "reference" && entry.construction.target.kind !== "geometryInputTarget"
        ? entry.construction.target.statementId
        : undefined
    );
    expect(rootAliasExportTargets).toEqual([
      elementNamed(compiled, "SourceA").id,
      elementNamed(compiled, "SourceB").id
    ]);

    const consumerElements = compiled.document!.elements.filter((element) =>
      ["DirectConsumer", "UseA", "UseB"].includes(element.name)
    );
    const targetOccurrences = consumerElements.flatMap((element) =>
      [...(runtimeOptions.geometryInputTargetsByElementId?.get(element.id)?.values() ?? [])]
        .flatMap((target) => isGeometryInputTargetList(target) ? [...target] : [target])
        .filter((target) => target.kind === "geometryValue")
        .map((target) => target.occurrence)
    );
    expect(consumerElements).toHaveLength(4);
    expect(targetOccurrences).toHaveLength(2);
    expect(new Set(targetOccurrences.map((occurrence) => occurrence.sourceStatementId))).toEqual(new Set([
      chainA!.statementId,
      chainB!.statementId
    ]));
    const producedOccurrences = new Set(program.map((entry) => JSON.stringify(entry.occurrence)));
    for (const occurrence of targetOccurrences) {
      expect(producedOccurrences.has(JSON.stringify(occurrence))).toBe(true);
    }

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors ?? []).toEqual([]);
    const useA = elementNamed(compiled, "UseA");
    const useB = elementNamed(compiled, "UseB");
    expect(result.computedGeometry.get(useA.id)).toMatchObject({
      kind: "line",
      start: {
        kind: "point",
        elementId: `${useA.id}:start`,
        name: `${useA.name}.start`,
        x: 11,
        y: 2
      },
      startPointId: null,
      end: { x: 0, y: 0 }
    });
    expect(result.computedGeometry.get(useB.id)).toMatchObject({
      kind: "line",
      start: {
        kind: "point",
        elementId: `${useB.id}:start`,
        name: `${useB.name}.start`,
        x: 20,
        y: 5
      },
      startPointId: null,
      end: { x: 0, y: 0 }
    });
    expect(consumerElements.filter((element) => element.name === "DirectConsumer").every((element) =>
      result.computedGeometry.has(element.id)
    )).toBe(true);
  });

  it("evaluates a geometry builtin operand projected from a root record field", () => {
    const compiled = compileWithIds([
      "nui 1",
      "point P = coordinate(x: 3, y: 4)",
      "line Baseline = segment(start: (0, 0), end: (10, 0))",
      "record Piece(edge: line)",
      "const piece: Piece = Piece(edge: Baseline)",
      "const distanceFromEdge: number = lineDistance(P, piece.edge)"
    ].join("\n"), "record-geometry-builtin");
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) =>
      candidate.kind === "typed" && candidate.name === "distanceFromEdge"
    );
    expect(binding).toBeDefined();
    expect(result.computedScalarBindings?.get(binding!.id)).toEqual({
      status: "ok",
      type: { kind: "number" },
      value: { kind: "number", value: 4 }
    });
  });

  it("evaluates geometry record fields in a Module-local record value", () => {
    const compiled = compileWithIds([
      "nui 1",
      "point P = coordinate(x: 3, y: 4)",
      "line Baseline = segment(start: (0, 0), end: (10, 0))",
      "record Piece(edge: line)",
      "module Example(p: point, edge: line) {",
      "  const piece: Piece = Piece(edge: edge)",
      "  const distanceFromEdge: number = lineDistance(p, piece.edge)",
      "}",
      "instance Use = Example(p: P, edge: Baseline)"
    ].join("\n"), "record-module-geometry");
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) =>
      candidate.kind === "typed" && candidate.name === "distanceFromEdge"
    );
    expect(binding).toBeDefined();
    expect(result.computedScalarBindings?.get(binding!.id)).toEqual({
      status: "ok",
      type: { kind: "number" },
      value: { kind: "number", value: 4 }
    });
  });

  it("uses each Module record field collection's own cardinality", () => {
    const compiled = compileWithIds([
      "nui 1",
      "record Box(xs: number[], ys: number[])",
      "module Example(input: Box) {",
      "  const empty: Box = Box(xs: [], ys: [])",
      "  const one: Box = Box(xs: [7], ys: [8])",
      "  const two: Box = Box(xs: [7, 13], ys: [2, 4])",
      "  const three: Box = Box(xs: [7, 13, 19], ys: [3, 5, 7])",
      "  const alias: Box = two",
      "  const boxes: Box[] = [two, three]",
      "  const selectedFieldLength: number = boxes[1].xs.length",
      "  const emptyLength: number = empty.xs.length",
      "  const oneLength: number = one.xs.length",
      "  const twoLength: number = two.xs.length",
      "  const threeLength: number = three.xs.length",
      "  const aliasLength: number = alias.xs.length",
      "  const twoFieldLength: number = two.ys.length",
      "  const threeFieldLength: number = three.ys.length",
      "  const inputLength: number = input.xs.length",
      "  const ordinary: number[] = [1, 2, 3]",
      "  const ordinaryLength: number = ordinary.length",
      "}",
      "instance Use = Example(input: Box(xs: [17, 19, 23, 29], ys: [1]))"
    ].join("\n"), "module-record-field-collection-cardinality", true);
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const scalarValue = (name: string) => {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) =>
        candidate.kind === "typed" && candidate.name === name
      );
      expect(binding).toBeDefined();
      return result.computedScalarBindings?.get(binding!.id);
    };
    for (const [name, value] of [
      ["emptyLength", 0],
      ["oneLength", 1],
      ["twoLength", 2],
      ["threeLength", 3],
      ["aliasLength", 2],
      ["selectedFieldLength", 3],
      ["twoFieldLength", 2],
      ["threeFieldLength", 3],
      ["inputLength", 4],
      ["ordinaryLength", 3]
    ] as const) {
      expect(scalarValue(name), name).toMatchObject({ status: "ok", value: { kind: "number", value } });
    }

    const lengthInitializer = (name: string) => {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) =>
        candidate.kind === "typed" && candidate.name === name
      );
      const initializer = compiled.scalarProgram?.statements.find((statement) => statement.bindingId === binding?.id)?.declaration.initializer;
      expect(initializer).toMatchObject({ kind: "geometryProperty", collectionLength: null });
      if (!initializer || initializer.kind !== "geometryProperty" || !initializer.collectionValueId) {
        throw new Error(`expected ${name} to lower to a collection-length property`);
      }
      expect(initializer.collectionValueId).toMatch(/^record-field-contents:/);
      expect(initializer.collectionValueId).not.toMatch(/^record-field-collection:/);
      return initializer.collectionValueId;
    };
    const collectionFor = (name: string) => {
      const valueId = lengthInitializer(name);
      const collection = compiled.scalarProgram?.collectionValues?.find((candidate) => candidate.valueId === valueId);
      expect(collection).toBeDefined();
      return collection!;
    };
    expect(collectionFor("emptyLength")).toMatchObject({ kind: "literal", members: [] });
    expect(collectionFor("oneLength")).toMatchObject({ kind: "literal", members: [{ kind: "literal", value: { kind: "number", value: 7 } }] });
    expect(collectionFor("twoLength")).toMatchObject({ kind: "literal", members: [{ kind: "literal" }, { kind: "literal" }] });
    expect(collectionFor("threeLength")).toMatchObject({ kind: "literal", members: [{ kind: "literal" }, { kind: "literal" }, { kind: "literal" }] });

    const aliasFieldCollection = collectionFor("aliasLength");
    const twoFieldCollection = collectionFor("twoLength");
    expect(aliasFieldCollection).toMatchObject({ kind: "alias", targetValueId: twoFieldCollection.valueId });
    expect(lengthInitializer("selectedFieldLength")).toBe(lengthInitializer("threeLength"));
    expect(collectionFor("twoFieldLength")).not.toHaveProperty("valueId", twoFieldCollection.valueId);
    expect(collectionFor("twoFieldLength")).toMatchObject({ kind: "literal", members: [{ kind: "literal" }, { kind: "literal" }] });
    expect(collectionFor("threeFieldLength")).toMatchObject({ kind: "literal", members: [{ kind: "literal" }, { kind: "literal" }, { kind: "literal" }] });
  });

  it("indexes Module record-parameter collection fields through canonical field contents", () => {
    const source = [
      "nui 1",
      "record Bundle(xs: number[])",
      "module Read(input: Bundle) {",
      "  const alias: Bundle = input",
      "  const constructed: Bundle = Bundle(xs: [31, 47])",
      "  const first: number = input.xs[0]",
      "  const second: number = input.xs[1]",
      "  const aliasFirst: number = alias.xs[0]",
      "  const aliasSecond: number = alias.xs[1]",
      "  const inputLength: number = input.xs.length",
      "  const aliasLength: number = alias.xs.length",
      "  const constructedSecond: number = constructed.xs[1]",
      "  export { first: first, second: second, aliasFirst: aliasFirst, aliasSecond: aliasSecond, inputLength: inputLength, aliasLength: aliasLength, constructedSecond: constructedSecond }",
      "}",
      "instance Short = Read(input: Bundle(xs: [5, 11]))",
      "instance Long = Read(input: Bundle(xs: [2, 17, 31]))",
      "const shortFirst: number = Short.first",
      "const shortSecond: number = Short.second",
      "const shortAliasFirst: number = Short.aliasFirst",
      "const shortAliasSecond: number = Short.aliasSecond",
      "const shortLength: number = Short.inputLength",
      "const shortAliasLength: number = Short.aliasLength",
      "const shortConstructedSecond: number = Short.constructedSecond",
      "const longFirst: number = Long.first",
      "const longSecond: number = Long.second",
      "const longAliasFirst: number = Long.aliasFirst",
      "const longAliasSecond: number = Long.aliasSecond",
      "const longLength: number = Long.inputLength",
      "const longAliasLength: number = Long.aliasLength",
      "const longConstructedSecond: number = Long.constructedSecond"
    ].join("\n");
    const compiled = compileWithIds(source, "say422-module-record-field-index", true);
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const scalarValue = (name: string) => {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) =>
        candidate.kind === "typed" && candidate.name === name
      );
      expect(binding, name).toBeDefined();
      return result.computedScalarBindings?.get(binding!.id);
    };
    for (const [name, value] of [
      ["shortFirst", 5],
      ["shortSecond", 11],
      ["shortAliasFirst", 5],
      ["shortAliasSecond", 11],
      ["shortLength", 2],
      ["shortAliasLength", 2],
      ["shortConstructedSecond", 47],
      ["longFirst", 2],
      ["longSecond", 17],
      ["longAliasFirst", 2],
      ["longAliasSecond", 17],
      ["longLength", 3],
      ["longAliasLength", 3],
      ["longConstructedSecond", 47]
    ] as const) {
      expect(scalarValue(name), name).toMatchObject({ status: "ok", value: { kind: "number", value } });
    }

    const collectionValues = compiled.scalarProgram?.collectionValues ?? [];
    const collectionById = new Map(collectionValues.map((collection) => [collection.valueId, collection]));
    const fieldIndicesFor = (candidate: typeof compiled) =>
      (candidate.scalarProgram?.statements ?? []).flatMap((statement) => {
        const initializer = statement.declaration.initializer;
        return initializer.kind === "collectionIndex" && initializer.collectionValueId?.startsWith("record-field-contents:")
          ? [{ bindingId: statement.bindingId, sourceOrder: statement.sourceOrder, index: initializer }]
          : [];
      });
    const fieldIndices = fieldIndicesFor(compiled);
    expect(fieldIndices).toHaveLength(10);
    for (const { sourceOrder, index } of fieldIndices) {
      expect(Number.isInteger(sourceOrder)).toBe(true);
      expect(sourceOrder).toBeGreaterThanOrEqual(0);
      expect(index.type).toEqual({ kind: "number" });
      expect(index.targetSourceOrder).toEqual(expect.any(Number));
      expect(Number.isFinite(index.targetSourceOrder)).toBe(true);
      expect(index.targetSourceOrder).toBeGreaterThanOrEqual(0);
      const producer = collectionById.get(index.collectionValueId!);
      expect(producer).toBeDefined();
      expect(producer).toMatchObject({ valueId: index.collectionValueId });
    }
    const parameterFieldIndices = fieldIndices.filter(({ index }) => {
      const identity = JSON.parse(index.collectionValueId!.slice("record-field-contents:".length)) as unknown[];
      return typeof identity[0] === "string" && identity[0].startsWith("module-record-parameter:");
    });
    expect(parameterFieldIndices).toHaveLength(4);
    const firstInputIndex = parameterFieldIndices[0]!.index;
    const fieldContentsIdentity = JSON.parse(firstInputIndex.collectionValueId!.slice("record-field-contents:".length)) as unknown[];
    expect(fieldContentsIdentity[0]).toMatch(/^module-record-parameter:/);

    const options = buildEvaluationOptions({
      compiledDocument: compiled as LastGoodDslDocument,
      evaluationLimitIndex: compiled.document!.evaluationLimitIndex
    });
    const rustInput = buildRustEvaluationInput(compiled.document!.elements, options);
    const bindingCollections = rustInput.bindingVersions?.collectionValues ?? [];
    expect(bindingCollections).toEqual(collectionValues);
    for (const { index } of fieldIndices) {
      expect(bindingCollections.some((collection) => collection.valueId === index.collectionValueId)).toBe(true);
    }

    const metadataFor = (candidate: typeof compiled) => fieldIndicesFor(candidate)
      .map(({ bindingId, sourceOrder, index }) => {
        const producer = candidate.scalarProgram?.collectionValues?.find((collection) => collection.valueId === index.collectionValueId);
        const producerSourceOrder = producer && "sourceOrder" in producer ? producer.sourceOrder : null;
        return [
          bindingId,
          sourceOrder,
          index.collectionValueId,
          index.collectionLength,
          index.targetSourceOrder,
          index.type,
          producerSourceOrder
        ];
      })
      .sort(([left], [right]) => String(left).localeCompare(String(right)));
    const repeated = compileWithIds(source, "say422-module-record-field-index", true);
    expect(metadataFor(repeated)).toEqual(metadataFor(compiled));
  });

  it("preserves Module record-field collection-index errors for empty and invalid indexes", () => {
    const compiled = compileWithIds([
      "nui 1",
      "record Bundle(xs: number[])",
      "module Read(input: Bundle, values: number[]) {",
      "  const negative: number = -1",
      "  const fractional: number = 0.5",
      "  const first: number = input.xs[0]",
      "  const negativeIndex: number = values[negative]",
      "  const fractionalIndex: number = values[fractional]",
      "  const outOfRange: number = input.xs[2]",
      "  export { first: first, negativeIndex: negativeIndex, fractionalIndex: fractionalIndex, outOfRange: outOfRange }",
      "}",
      "instance Empty = Read(input: Bundle(xs: []), values: [])",
      "instance Pair = Read(input: Bundle(xs: [5, 11]), values: [5, 11])",
      "const emptyIndex: number = Empty.first",
      "const negativeIndex: number = Pair.negativeIndex",
      "const fractionalIndex: number = Pair.fractionalIndex",
      "const outOfRange: number = Pair.outOfRange"
    ].join("\n"), "say422-module-record-field-index-invalid", true);
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const scalarValue = (name: string) => {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) =>
        candidate.kind === "typed" && candidate.name === name
      );
      expect(binding, name).toBeDefined();
      return result.computedScalarBindings?.get(binding!.id);
    };
    for (const name of ["emptyIndex", "negativeIndex", "fractionalIndex", "outOfRange"]) {
      expect(scalarValue(name), name).toMatchObject({ status: "error", issueCode: "evaluation-collection-index-invalid" });
    }
  });

  it("evaluates the exact public scalar from root authored value-for bodies", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module Config(n: number) {",
      "  const value: number = n",
      "  export { value: value }",
      "}",
      "instance A = Config(n: 7)",
      "const items: number[] = [1, 2]",
      "const left: number[] = for item in items { item + A.value }",
      "const right: number[] = for item in items { item + B.value }",
      "instance B = Config(n: 19)",
      "const xValue: number = left[0]",
      "const yValue: number = right[1]",
      "point Result = coordinate(x: xValue, y: yValue)"
    ].join("\n"), "authored-root-scalar-map", true);
    expectValid(compiled);
    const elements = compiled.document!.elements;
    const point = elements.find(element => element.name === "Result")!;
    const rust = evaluationPayloadToResult(evaluateWithProvidedRust(elements, buildEvaluationOptions({
      compiledDocument: compiled as LastGoodDslDocument, evaluationLimitIndex: compiled.document!.evaluationLimitIndex
    })));
    for (const result of [evaluateCompiled(compiled), rust]) {
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(point.id)).toMatchObject({ kind: "point", x: 8, y: 21 });
    }
  });

  it.each([
    ["item + A::value", "item"], ["item + A.hidden", "item"],
    ["item + A.missing", "item"], ["A + A.value", "A"]
  ] as const)("rejects an unproven root value-for export %s", (body, binder) => {
    const compiled = compileWithIds([
      "nui 1", "module Config() {", "  const value: number = 7",
      "  const hidden: number = 20", "  export { value: value }", "}", "instance A = Config()",
      "const items: number[] = [1, 2]",
      `const mapped: number[] = for ${binder} in items { ${body} }`,
      "instance Later = Config()"
    ].join("\n"), "authored-root-scalar-map-invalid", true);
    expect(compiled.diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({ severity: "error", line: 9 })]));
  });

  it("reads authored public collection cardinality and indexed values from the selected Module instance", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module Provider(items: number[]) {",
      "  const ordinary: number[] = items",
      "  export { ordinary: ordinary }",
      "}",
      "instance A = Provider(items: [1, 2])",
      "instance B = Provider(items: [3, 4, 5])",
      "const first: number = A.ordinary.length",
      "const second: number = B.ordinary.length",
      "const index: number = 1",
      "const selected: number = B.ordinary[index]",
      "point Result = coordinate(x: first + selected, y: second)",
      "point Direct = coordinate(x: B.ordinary[index], y: A.ordinary.length)",
      "module Consumer() {",
      "  instance Child = Provider(items: [8, 9, 10, 11])",
      "  const read: number = Child.ordinary[2] + Child.ordinary.length",
      "  export { read: read }",
      "}",
      "instance Reader = Consumer()",
      "point Nested = coordinate(x: Reader.read, y: 0)"
    ].join("\n"), "authored-collection-length", true);
    expectValid(compiled);
    const elements = compiled.document!.elements;
    const rust = evaluationPayloadToResult(evaluateWithProvidedRust(elements, buildEvaluationOptions({
      compiledDocument: compiled as LastGoodDslDocument,
      evaluationLimitIndex: compiled.document!.evaluationLimitIndex
    })));
    for (const result of [evaluateCompiled(compiled), rust]) {
      expect(result.errors).toEqual([]);
      for (const [name, x, y] of [["Result", 6, 3], ["Direct", 4, 2], ["Nested", 14, 0]] as const) {
        const point = elements.find(element => element.name === name)!;
        expect(result.computedGeometry.get(point.id), name).toMatchObject({ kind: "point", x, y });
      }
    }
  });

  it.each(["A::ordinary[0]", "A::ordinary.length", "A.ordinary#length", "A.hidden.length",
    "A.hidden[0]", "A.missing[0]", "A.optional[0]", "A.optional.length", "Shadow.ordinary[0]"])(
    "rejects mismatched authored public collection operands %s", (operand) => {
      const compiled = compileWithIds([
        "nui 1",
        "module Provider() {",
        "  const ordinary: number[] = [1, 2]",
        "  const optional: number[]? = none",
        "  const hidden: number[] = [3]",
        "  export { ordinary: ordinary, optional: optional }",
        "}",
        "instance A = Provider()",
        "namespace Shadow {",
        "  const ordinary: number[] = [4]",
        "}",
        `const result: number = ${operand}`
      ].join("\n"), "authored-collection-invalid", true);
      expect(compiled.diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({ severity: "error", line: 12 })]));
    }
  );

  it.each([[0, 19, 43], [1, 29, 53]] as const)(
    "uses a typed index %s and the selected public Record collection's field", (pick, x, y) => {
    const compiled = compileWithIds([
      "nui 1",
      "record Box(n: number)",
      "module Make(n: number) {",
      "  const InternalItems: Box[] = [Box(n: n), Box(n: n + 10)]",
      "  export { Items: InternalItems }",
      "}",
      "instance One = Make(n: 19)",
      "instance Two = Make(n: 43)",
      `const pick: number = ${pick}`,
      "point result = coordinate(x: One.Items[pick].n, y: Two.Items[pick].n)"
    ].join("\n"), "authored-indexed-export-record", true);
    expectValid(compiled);
    expect(compiled.moduleSemanticAnalysis?.definitions[0]?.exports).toEqual([
      expect.objectContaining({ kind: "collection", name: "Items", exportedStatementId: "authored-indexed-export-record:3",
        sourceSlot: expect.objectContaining({ targetStatementId: "authored-indexed-export-record:3" }) })
    ]);
    const elements = compiled.document!.elements;
    const target = elements.find(element => element.name === "result")!;
    for (const result of [
      evaluateCompiled(compiled),
      evaluationPayloadToResult(evaluateWithProvidedRust(elements, buildEvaluationOptions({
        compiledDocument: compiled as LastGoodDslDocument, evaluationLimitIndex: compiled.document!.evaluationLimitIndex
      })))
    ]) {
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(target.id)).toMatchObject({ kind: "point", x, y });
    }
  });

  it.each([
    ["const Result: number = One::Items[1].n", 11],
    ["const Result: number = One.Items[1]#n", 11],
    ["const Result: number = One.Items[true].n", 11],
    ["const Result: number = One.hidden[1].n", 11],
    ["const Result: point = One::out.p", 11],
    ["const Result: point = One.out#p", 11],
    ["const Result: point = One.optional.p", 11]
  ])("rejects an invalid separator, owner or index: %s", (source, line) => {
    const compiled = compileWithIds([
      "nui 1",
      "record Box(n: number, p: point)",
      "module Make() {",
      "  const out: Box = Box(n: 8, p: (1, 2))",
      "  const optional: Box? = none",
      "  const Items: Box[] = [out, out]",
      "  const hidden: Box[] = [out, out]",
      "  export { out: out, optional: optional, Items: Items }",
      "}",
      "instance One = Make()",
      source
    ].join("\n"), "authored-export-record-invalid", true);
    expect(compiled.diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({ severity: "error", line })]));
  });

  it("projects qualified Module exported record collection fields through canonical field contents", () => {
    const source = [
      "nui 1",
      "record Bundle(amount: number, xs: number[])",
      "module M() {",
      "  const output: Bundle = Bundle(amount: 3, xs: [5, 11])",
      "  export { output: output }",
      "}",
      "module Direct(start: number, xs: number[]) {",
      "  const output: Bundle = Bundle(amount: start, xs: xs)",
      "  const ordinary: number[] = [1, 2]",
      "  export { output: output, ordinary: ordinary }",
      "}",
      "module Alias(start: number, xs: number[]) {",
      "  const local: Bundle = Bundle(amount: start, xs: xs)",
      "  const output: Bundle = local",
      "  export { output: output }",
      "}",
      "instance Use = M()",
      "instance A = Direct(start: 5, xs: [5, 11])",
      "instance B = Direct(start: 17, xs: [17, 19])",
      "instance AliasUse = Alias(start: 29, xs: [29, 31])",
      "const reducedFirst: number = Use.output.xs[0]",
      "const reducedMultiDigit: number = Use.output.xs[123]",
      "const reducedLength: number = Use.output.xs.length",
      "const first: number = A.output.xs[0]",
      "const second: number = A.output.xs[1]",
      "const length: number = A.output.xs.length",
      "const otherFirst: number = B.output.xs[0]",
      "const otherLength: number = B.output.xs.length",
      "const aliasFirst: number = AliasUse.output.xs[0]",
      "const aliasLength: number = AliasUse.output.xs.length",
      "const directScalar: number = A.output.amount",
      "const ordinaryExportIndex: number = A.ordinary[1]",
      "const ordinaryExportLength: number = A.ordinary.length",
      "const outOfRange: number = A.output.xs[4]"
    ].join("\n");
    const compiled = compileWithIds(source, "say423-qualified-record-collection-field", true);
    expectValid(compiled);
    const evaluated = evaluateCompiled(compiled);

    const scalarValue = (name: string) => {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) =>
        candidate.kind === "typed" && candidate.name === name
      );
      expect(binding, name).toBeDefined();
      return evaluated.computedScalarBindings?.get(binding!.id);
    };
    for (const [name, expected] of [
      ["reducedFirst", 5],
      ["reducedLength", 2],
      ["first", 5],
      ["second", 11],
      ["length", 2],
      ["otherFirst", 17],
      ["otherLength", 2],
      ["aliasFirst", 29],
      ["aliasLength", 2],
      ["directScalar", 5],
      ["ordinaryExportIndex", 2],
      ["ordinaryExportLength", 2],
    ] as const) {
      expect(scalarValue(name), name).toMatchObject({ status: "ok", value: { kind: "number", value: expected } });
    }
    expect(scalarValue("outOfRange")).toMatchObject({
      status: "error",
      issueCode: "evaluation-collection-index-invalid"
    });
    expect(scalarValue("reducedMultiDigit")).toMatchObject({
      status: "error",
      issueCode: "evaluation-collection-index-invalid"
    });

    const collectionValues = compiled.scalarProgram?.collectionValues ?? [];
    const collectionIds = new Set(collectionValues.map((value) => value.valueId));
    const initializerFor = (name: string) => {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) =>
        candidate.kind === "typed" && candidate.name === name
      );
      return compiled.scalarProgram?.statements.find((statement) => statement.bindingId === binding?.id)?.declaration.initializer;
    };
    const sourceStatementFor = (name: string) => {
      const start = source.indexOf(`const ${name}:`);
      if (start < 0) throw new Error(`expected source declaration for ${name}`);
      const end = source.indexOf("\n", start);
      return source.slice(start, end < 0 ? source.length : end);
    };
    const sourceOrderFor = (name: string) => {
      const initializer = initializerFor(name);
      if (!initializer || (initializer.kind !== "collectionIndex" && initializer.kind !== "geometryProperty")) {
        throw new Error(`expected ${name} to have collection source-order metadata`);
      }
      return initializer.targetSourceOrder;
    };
    for (const name of ["reducedFirst", "reducedMultiDigit", "first", "second", "otherFirst", "aliasFirst", "outOfRange"]) {
      const initializer = initializerFor(name);
      expect(initializer).toMatchObject({ kind: "collectionIndex" });
      if (initializer?.kind !== "collectionIndex") throw new Error(`expected ${name} to lower to a collection index`);
      expect(initializer.collectionValueId).toMatch(/^record-field-contents:/);
      expect(collectionIds.has(initializer.collectionValueId!)).toBe(true);
      expect(initializer.targetSourceOrder).toEqual(expect.any(Number));
      expect(Number.isInteger(initializer.targetSourceOrder)).toBe(true);
      expect(initializer.targetSourceOrder).toBeGreaterThanOrEqual(0);
    }
    const oneDigitInitializer = initializerFor("reducedFirst");
    expect(oneDigitInitializer?.kind).toBe("collectionIndex");
    if (oneDigitInitializer?.kind !== "collectionIndex" || oneDigitInitializer.index.kind !== "numberLiteral") {
      throw new Error("expected reducedFirst to lower to a numeric collection index");
    }
    {
      const source = sourceStatementFor("reducedFirst");
      expect(source.slice(oneDigitInitializer.index.span.start, oneDigitInitializer.index.span.end)).toBe("0");
    }

    const multiDigitInitializer = initializerFor("reducedMultiDigit");
    expect(multiDigitInitializer?.kind).toBe("collectionIndex");
    if (multiDigitInitializer?.kind !== "collectionIndex" || multiDigitInitializer.index.kind !== "numberLiteral") {
      throw new Error("expected reducedMultiDigit to lower to a numeric collection index");
    }
    {
      const source = sourceStatementFor("reducedMultiDigit");
      expect(source.slice(multiDigitInitializer.index.span.start, multiDigitInitializer.index.span.end)).toBe("123");
    }

    for (const name of ["reducedLength", "length", "otherLength", "aliasLength"]) {
      const initializer = initializerFor(name);
      expect(initializer).toMatchObject({ kind: "geometryProperty", collectionLength: null });
      if (initializer?.kind !== "geometryProperty") throw new Error(`expected ${name} to lower to collection length`);
      expect(initializer.collectionValueId).toMatch(/^record-field-contents:/);
      expect(collectionIds.has(initializer.collectionValueId!)).toBe(true);
      expect(Number.isInteger(initializer.targetSourceOrder)).toBe(true);
      expect(initializer.targetSourceOrder).toBeGreaterThanOrEqual(0);
    }
    expect(sourceOrderFor("reducedFirst")).toBe(sourceOrderFor("reducedLength"));
    expect(sourceOrderFor("first")).toBe(sourceOrderFor("length"));
    expect(sourceOrderFor("otherFirst")).toBe(sourceOrderFor("otherLength"));
    expect(sourceOrderFor("aliasFirst")).toBe(sourceOrderFor("aliasLength"));
  });

  it("uses numeric type checks and ordinary out-of-range errors for indexed record-field collections", () => {
    const invalidType = compileWithIds([
      "nui 1",
      "record Bundle(xs: number[])",
      "const source: Bundle = Bundle(xs: [3, 5])",
      "const records: Bundle[] = [source]",
      "module Read(items: Bundle[], index: string) {",
      "  const invalid: number = items[0].xs[index]",
      "}",
      'instance Use = Read(items: records, index: "zero")'
    ].join("\n"), "say425-indexed-record-field-nonnumeric", true);
    expect(invalidType.diagnostics.some((diagnostic) =>
      diagnostic.severity === "error" &&
      diagnostic.expectedType?.kind === "number" &&
      diagnostic.actualType?.kind === "string"
    )).toBe(true);

    const outOfRange = compileWithIds([
      "nui 1",
      "record Bundle(xs: number[])",
      "const source: Bundle = Bundle(xs: [3, 5])",
      "const records: Bundle[] = [source]",
      "module Read(items: Bundle[]) {",
      "  const invalidRecordIndex: number = 9",
      "  const invalidFieldIndex: number = items[0].xs[2]",
      "  const invalidDynamicRecordIndex: number = items[invalidRecordIndex].xs[0]",
      "  const invalidLiteralRecordIndex: number = items[9].xs[0]",
      "  export { invalidFieldIndex: invalidFieldIndex, invalidDynamicRecordIndex: invalidDynamicRecordIndex, invalidLiteralRecordIndex: invalidLiteralRecordIndex }",
      "}",
      "instance Use = Read(items: records)",
      "const invalidFieldResult: number = Use.invalidFieldIndex",
      "const invalidDynamicRecordResult: number = Use.invalidDynamicRecordIndex",
      "const invalidLiteralRecordResult: number = Use.invalidLiteralRecordIndex"
    ].join("\n"), "say425-indexed-record-field-out-of-range", true);
    expect(outOfRange.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const evaluated = evaluateCompiled(outOfRange);
    for (const name of ["invalidFieldResult", "invalidDynamicRecordResult", "invalidLiteralRecordResult"]) {
      const resultBinding = outOfRange.bindingAnalysis!.catalog.bindings.find((candidate) =>
        candidate.kind === "typed" && candidate.name === name
      );
      expect(resultBinding).toBeDefined();
      expect(evaluated.computedScalarBindings?.get(resultBinding!.id)).toMatchObject({
        status: "error",
        issueCode: "evaluation-collection-index-invalid"
      });
    }
  });

  it("indexes collection fields on an ordinary root record collection", () => {
    const compiled = compileWithIds([
      "nui 1",
      "record Bundle(xs: number[])",
      "const source: Bundle = Bundle(xs: [3, 5])",
      "const records: Bundle[] = [source]",
      "const first: number = records[0].xs[0]",
      "const second: number = records[0].xs[1]"
    ].join("\n"), "say425-root-record-collection", true);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const evaluated = evaluateCompiled(compiled);
    for (const [name, expected] of [["first", 3], ["second", 5]] as const) {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) => candidate.kind === "typed" && candidate.name === name);
      expect(binding).toBeDefined();
      const initializer = compiled.scalarProgram?.statements.find((statement) => statement.bindingId === binding!.id)?.declaration.initializer;
      expect(initializer?.kind).toBe("collectionIndex");
      if (initializer?.kind !== "collectionIndex") throw new Error(`expected a collection index for ${name}`);
      expect(initializer.collectionValueId).toMatch(/^record-field-contents:/);
      expect(compiled.scalarProgram?.collectionValues?.some((collection) => collection.valueId === initializer.collectionValueId)).toBe(true);
      expect(evaluated.computedScalarBindings?.get(binding!.id)).toMatchObject({ status: "ok", value: { kind: "number", value: expected } });
    }
  });

  it("emits the canonical root record collection-field producer for a Module-forwarded record", () => {
    const source = [
      "nui 1",
      "record Packet(xs: number[], tag: number)",
      "const Input: Packet = Packet(xs: [7, 19], tag: 101)",
      "module Forward(packet: Packet) {",
      "  const out: Packet = packet",
      "  export { out: out }",
      "}",
      "instance Use = Forward(packet: Input)",
      "const Length: number = Use.out.xs.length",
      "const First: number = Use.out.xs[0]",
      "const Tag: number = Use.out.tag"
    ].join("\n");
    const compiled = compileWithIds(source, "issue1376-root-record-forward", true);
    for (const token of ["Use::out.xs[0]", "Use#out.xs[0]", "Use.out.xs#length"]) {
      const invalid = compileWithIds(source.replace("Use.out.xs[0]", token), "issue1376-record-role-negative", true);
      expect(invalid.document, token).toBeNull();
    }
    expectValid(compiled);

    const rootFieldContentsId = rootRecordFieldContentsIdFor(compiled, "Input", "xs");
    const collections = compiled.scalarProgram?.collectionValues ?? [];
    const rootProducers = collections.filter((collection) => collection.valueId === rootFieldContentsId);
    expect(rootProducers).toHaveLength(1);
    expect(rootProducers[0]).toMatchObject({
      kind: "literal",
      members: [
        { kind: "literal", type: { kind: "number" }, value: { kind: "number", value: 7 } },
        { kind: "literal", type: { kind: "number" }, value: { kind: "number", value: 19 } }
      ]
    });

    const fieldContentsAliases = collections.filter((collection) =>
      collection.kind === "alias" && collection.valueId.startsWith("record-field-contents:")
    );
    const parameterAlias = fieldContentsAliases.find((collection) =>
      collection.kind === "alias" &&
      collection.valueId.includes("module-record-parameter:") &&
      collection.targetValueId === rootFieldContentsId
    );
    expect(parameterAlias).toBeDefined();
    const aliasesResolvingToRoot = fieldContentsAliases.filter((collection) =>
      collectionAliasTerminalIdFor(collections, collection.valueId) === rootFieldContentsId
    );
    expect(aliasesResolvingToRoot.length).toBeGreaterThanOrEqual(2);
    expect(aliasesResolvingToRoot.some((collection) =>
      !collection.valueId.includes("module-record-parameter:") && collection.valueId.includes("record-value:")
    )).toBe(true);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(scalarBindingResultFor(compiled, result, "Length")).toMatchObject({
      status: "ok",
      value: { kind: "number", value: 2 }
    });
    expect(scalarBindingResultFor(compiled, result, "First")).toMatchObject({
      status: "ok",
      value: { kind: "number", value: 7 }
    });
    expect(scalarBindingResultFor(compiled, result, "Tag")).toMatchObject({
      status: "ok",
      value: { kind: "number", value: 101 }
    });
  });

  it("keeps root record collection contents isolated across instances and whole-record aliases", () => {
    const compiled = compileWithIds([
      "nui 1",
      "record Packet(xs: number[], tag: number)",
      "const Short: Packet = Packet(xs: [2], tag: 101)",
      "const Long: Packet = Packet(xs: [5, 7, 11], tag: 202)",
      "module Forward(packet: Packet) {",
      "  const out: Packet = packet",
      "  export { out: out }",
      "}",
      "module LocalForward(packet: Packet) {",
      "  const local: Packet = packet",
      "  const out: Packet = local",
      "  export { out: out }",
      "}",
      "module Factory() {",
      "  const local: Packet = Packet(xs: [23, 29], tag: 404)",
      "  const alias: Packet = local",
      "  const out: Packet = alias",
      "  export { out: out }",
      "}",
      "instance ShortUse = Forward(packet: Short)",
      "instance LongUse = Forward(packet: Long)",
      "instance LocalUse = LocalForward(packet: Short)",
      "instance InlineUse = Forward(packet: Packet(xs: [13, 17], tag: 303))",
      "instance FactoryUse = Factory()",
      "const shortLength: number = ShortUse.out.xs.length",
      "const shortFirst: number = ShortUse.out.xs[0]",
      "const shortTag: number = ShortUse.out.tag",
      "const longLength: number = LongUse.out.xs.length",
      "const longFirst: number = LongUse.out.xs[0]",
      "const longSecond: number = LongUse.out.xs[1]",
      "const longTag: number = LongUse.out.tag",
      "const localLength: number = LocalUse.out.xs.length",
      "const localFirst: number = LocalUse.out.xs[0]",
      "const localTag: number = LocalUse.out.tag",
      "const inlineLength: number = InlineUse.out.xs.length",
      "const inlineFirst: number = InlineUse.out.xs[0]",
      "const inlineTag: number = InlineUse.out.tag",
      "const factoryLength: number = FactoryUse.out.xs.length",
      "const factoryFirst: number = FactoryUse.out.xs[0]",
      "const factoryTag: number = FactoryUse.out.tag",
      "record TagOnly(tag: number)",
      "const Scalar: TagOnly = TagOnly(tag: 505)",
      "const ScalarAlias: TagOnly = Scalar",
      "module ScalarForward(input: TagOnly) {",
      "  const out: TagOnly = input",
      "  export { out: out }",
      "}",
      "instance ScalarUse = ScalarForward(input: ScalarAlias)",
      "const scalarOnlyTag: number = ScalarUse.out.tag",
      "const standalone: number[] = [4, 4, 8]",
      "const standaloneAlias: number[] = standalone",
      "const standaloneLength: number = standaloneAlias.length",
      "const standaloneDuplicate: number = standaloneAlias[1]"
    ].join("\n"), "issue1376-record-instance-isolation", true);
    expectValid(compiled);

    const collections = compiled.scalarProgram?.collectionValues ?? [];
    const shortFieldContentsId = rootRecordFieldContentsIdFor(compiled, "Short", "xs");
    const longFieldContentsId = rootRecordFieldContentsIdFor(compiled, "Long", "xs");
    expect(shortFieldContentsId).not.toBe(longFieldContentsId);
    const parameterAliases = collections.flatMap((collection) =>
      collection.kind === "alias" &&
      collection.valueId.startsWith("record-field-contents:") &&
      collection.valueId.includes("module-record-parameter:")
        ? [collection]
        : []
    );
    expect(new Set(parameterAliases.map((collection) => collection.targetValueId))).toEqual(
      new Set([shortFieldContentsId, longFieldContentsId])
    );

    for (const [name, value] of [["Short", [2]], ["Long", [5, 7, 11]]] as const) {
      const valueId = rootRecordFieldContentsIdFor(compiled, name, "xs");
      const producers = collections.filter((collection) => collection.valueId === valueId);
      expect(producers).toHaveLength(1);
      expect(producers[0]).toMatchObject({
        kind: "literal",
        members: value.map((member) => ({
          kind: "literal",
          type: { kind: "number" },
          value: { kind: "number", value: member }
        }))
      });
    }

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    for (const [name, value] of [
      ["shortLength", 1], ["shortFirst", 2], ["shortTag", 101],
      ["longLength", 3], ["longFirst", 5], ["longSecond", 7], ["longTag", 202],
      ["localLength", 1], ["localFirst", 2], ["localTag", 101],
      ["inlineLength", 2], ["inlineFirst", 13], ["inlineTag", 303],
      ["factoryLength", 2], ["factoryFirst", 23], ["factoryTag", 404],
      ["scalarOnlyTag", 505], ["standaloneLength", 3], ["standaloneDuplicate", 4]
    ] as const) {
      expect(scalarBindingResultFor(compiled, result, name), name).toMatchObject({
        status: "ok",
        value: { kind: "number", value }
      });
    }
  });

  it("preserves empty and duplicate root record collection members when forwarded", () => {
    const compiled = compileWithIds([
      "nui 1",
      "record Packet(xs: number[], tag: number)",
      "const Empty: Packet = Packet(xs: [], tag: 61)",
      "const Repeated: Packet = Packet(xs: [3, 3, 5, 3], tag: 72)",
      "module Forward(packet: Packet) {",
      "  const out: Packet = packet",
      "  export { out: out }",
      "}",
      "instance EmptyUse = Forward(packet: Empty)",
      "instance RepeatedUse = Forward(packet: Repeated)",
      "const emptyLength: number = EmptyUse.out.xs.length",
      "const emptyTag: number = EmptyUse.out.tag",
      "const repeatedLength: number = RepeatedUse.out.xs.length",
      "const repeatedFirst: number = RepeatedUse.out.xs[0]",
      "const repeatedThird: number = RepeatedUse.out.xs[2]",
      "const repeatedLast: number = RepeatedUse.out.xs[3]",
      "const repeatedTag: number = RepeatedUse.out.tag"
    ].join("\n"), "issue1376-root-record-collection-edge-cases", true);
    expectValid(compiled);

    const collections = compiled.scalarProgram?.collectionValues ?? [];
    for (const [name, value] of [["Empty", []], ["Repeated", [3, 3, 5, 3]]] as const) {
      const valueId = rootRecordFieldContentsIdFor(compiled, name, "xs");
      const producers = collections.filter((collection) => collection.valueId === valueId);
      expect(producers).toHaveLength(1);
      expect(producers[0]).toMatchObject({
        kind: "literal",
        members: value.map((member) => ({
          kind: "literal",
          type: { kind: "number" },
          value: { kind: "number", value: member }
        }))
      });
    }

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    for (const [name, value] of [
      ["emptyLength", 0], ["emptyTag", 61],
      ["repeatedLength", 4], ["repeatedFirst", 3], ["repeatedThird", 5],
      ["repeatedLast", 3], ["repeatedTag", 72]
    ] as const) {
      expect(scalarBindingResultFor(compiled, result, name), name).toMatchObject({
        status: "ok",
        value: { kind: "number", value }
      });
    }
  });

  it("preserves parent-local record aliases and collection fields when forwarding to a child Module", () => {
    const compiled = compileAuthored([
      "nui 1",
      "record Bundle(scalar: number, xs: number[])",
      "module Leaf(input: Bundle) {",
      "  const childAlias: Bundle = input",
      "  const childScalar: number = childAlias.scalar",
      "  const childLength: number = childAlias.xs.length",
      "  export { childScalar: childScalar, childLength: childLength }",
      "}",
      "module Parent(input: Bundle) {",
      "  const alias: Bundle = input",
      "  instance Direct = Leaf(input: input)",
      "  instance Forwarded = Leaf(input: alias)",
      "  const sameModuleScalar: number = alias.scalar",
      "  const sameModuleLength: number = alias.xs.length",
      "  const directLength: number = Direct.childLength",
      "  const forwardedScalar: number = Forwarded.childScalar",
      "  const forwardedLength: number = Forwarded.childLength",
      "  export { sameModuleScalar: sameModuleScalar, sameModuleLength: sameModuleLength, directLength: directLength, forwardedScalar: forwardedScalar, forwardedLength: forwardedLength }",
      "}",
      "instance Small = Parent(input: Bundle(scalar: 101, xs: [5, 11]))",
      "instance Large = Parent(input: Bundle(scalar: 203, xs: [3, 7, 13, 19]))",
      "const smallSameModuleScalar: number = Small.sameModuleScalar",
      "const smallSameModuleLength: number = Small.sameModuleLength",
      "const smallDirectLength: number = Small.directLength",
      "const smallForwardedScalar: number = Small.forwardedScalar",
      "const smallForwardedLength: number = Small.forwardedLength",
      "const largeSameModuleScalar: number = Large.sameModuleScalar",
      "const largeSameModuleLength: number = Large.sameModuleLength",
      "const largeDirectLength: number = Large.directLength",
      "const largeForwardedScalar: number = Large.forwardedScalar",
      "const largeForwardedLength: number = Large.forwardedLength"
    ].join("\n"), "say420-record-forward");
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const scalarValue = (name: string) => {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) =>
        candidate.kind === "typed" && candidate.name === name
      );
      expect(binding, name).toBeDefined();
      return result.computedScalarBindings?.get(binding!.id);
    };
    for (const [name, value] of [
      ["smallSameModuleScalar", 101],
      ["smallSameModuleLength", 2],
      ["smallDirectLength", 2],
      ["smallForwardedScalar", 101],
      ["smallForwardedLength", 2],
      ["largeSameModuleScalar", 203],
      ["largeSameModuleLength", 4],
      ["largeDirectLength", 4],
      ["largeForwardedScalar", 203],
      ["largeForwardedLength", 4]
    ] as const) {
      expect(scalarValue(name), name).toMatchObject({
        status: "ok",
        value: { kind: "number", value }
      });
    }

    const scalarCollections = compiled.scalarProgram?.collectionValues ?? [];
    const collectionById = new Map(scalarCollections.map((collection) => [collection.valueId, collection]));
    const recordAnalysis = compiled.sourceLexicalNamespace!.recordSemanticAnalysis!;
    const bundle = [...recordAnalysis.definitionsByStatementId.values()].find((definition) => definition.name === "Bundle");
    const xsField = bundle?.fields.find((field) => field.name === "xs");
    const xsPath = xsField ? [xsField.identity] : [];
    expect(xsPath).toHaveLength(1);
    if (!xsField) throw new Error("missing Bundle.xs field identity");

    const parentDefinition = compiled.moduleSemanticAnalysis!.definitions.find((definition) => definition.name === "Parent");
    const parentAlias = parentDefinition?.recordValues.find((value) => value.value.name === "alias");
    expect(parentAlias).toBeDefined();
    if (!parentAlias) throw new Error("missing Parent.alias record value");

    const parentAliasCollections = scalarCollections.filter((collection) => {
      if (collection.kind !== "alias" || !collection.valueId.startsWith("record-value:")) return false;
      const identity = JSON.parse(collection.valueId.slice("record-value:".length)) as unknown;
      return Array.isArray(identity) && identity[1] === parentAlias.value.statementId;
    });
    expect(parentAliasCollections).toHaveLength(2);
    const parentAliasIds = new Set(parentAliasCollections.map((collection) => collection.valueId));
    for (const parentAliasCollection of parentAliasCollections) {
      if (parentAliasCollection.kind !== "alias") throw new Error("expected Parent.alias producer to be an alias");
      expect(collectionById.has(parentAliasCollection.targetValueId)).toBe(true);
    }

    const forwardedParameterAliases = scalarCollections.filter((collection) =>
      collection.kind === "alias" &&
      collection.valueId.startsWith("module-record-parameter:") &&
      parentAliasIds.has(collection.targetValueId)
    );
    expect(forwardedParameterAliases).toHaveLength(2);
    for (const forwardedParameterAlias of forwardedParameterAliases) {
      if (forwardedParameterAlias.kind !== "alias") throw new Error("expected forwarded child parameter alias");
      expect(collectionById.has(forwardedParameterAlias.targetValueId)).toBe(true);

      const parentFieldContentsId = recordFieldContentsCollectionValueIdFor(forwardedParameterAlias.targetValueId, xsPath);
      const childFieldContentsId = recordFieldContentsCollectionValueIdFor(forwardedParameterAlias.valueId, xsPath);
      const parentFieldContents = collectionById.get(parentFieldContentsId);
      const childFieldContents = collectionById.get(childFieldContentsId);
      expect(parentFieldContents).toMatchObject({ kind: "alias", targetValueId: expect.any(String) });
      expect(childFieldContents).toMatchObject({ kind: "alias", targetValueId: parentFieldContentsId });
      if (parentFieldContents?.kind !== "alias") throw new Error("missing Parent.alias collection-field producer");
      expect(collectionById.has(parentFieldContents.targetValueId)).toBe(true);
    }

    const options = buildEvaluationOptions({
      compiledDocument: compiled as LastGoodDslDocument,
      evaluationLimitIndex: compiled.document!.evaluationLimitIndex
    });
    const rustInput = buildRustEvaluationInput(compiled.document!.elements, options);
    expect(rustInput.bindingVersions?.collectionValues).toBeDefined();
    const bindingCollections = rustInput.bindingVersions!.collectionValues ?? [];
    expect(bindingCollections).toEqual(scalarCollections);
    const bindingCollectionById = new Map(bindingCollections.map((collection) => [collection.valueId, collection]));
    for (const parentAliasCollection of parentAliasCollections) {
      expect(bindingCollectionById.has(parentAliasCollection.valueId)).toBe(true);
    }
    for (const forwardedParameterAlias of forwardedParameterAliases) {
      if (forwardedParameterAlias.kind !== "alias") throw new Error("expected forwarded child parameter alias");
      expect(bindingCollectionById.get(forwardedParameterAlias.valueId)).toMatchObject({
        kind: "alias",
        targetValueId: forwardedParameterAlias.targetValueId
      });
      expect(bindingCollectionById.has(forwardedParameterAlias.targetValueId)).toBe(true);
    }
    for (const scalarCollection of scalarCollections.filter((collection) =>
      collection.valueId.startsWith("record-field-contents:")
    )) {
      expect(bindingCollectionById.has(scalarCollection.valueId)).toBe(true);
    }
  });

  it("preserves borrowed record-field event ownership across sibling Grandchild instances", () => {
    const compiled = compileAuthored([
      "nui 1",
      "record Bundle(scalar: number, xs: number[])",
      "module Grandchild(input: Bundle) {",
      "  const scalar: number = input.scalar",
      "  const length: number = input.xs.length",
      "  const first: number = input.xs[0]",
      "  const second: number = input.xs[1]",
      "  export { scalar: scalar, length: length, first: first, second: second }",
      "}",
      "module Child(input: Bundle) {",
      "  const alias: Bundle = input",
      "  instance Direct = Grandchild(input: input)",
      "  instance FromAlias = Grandchild(input: alias)",
      "  const directScalar: number = Direct.scalar",
      "  const directLength: number = Direct.length",
      "  const directFirst: number = Direct.first",
      "  const directSecond: number = Direct.second",
      "  const aliasScalar: number = FromAlias.scalar",
      "  const aliasLength: number = FromAlias.length",
      "  const aliasFirst: number = FromAlias.first",
      "  const aliasSecond: number = FromAlias.second",
      "  export { directScalar: directScalar, directLength: directLength, directFirst: directFirst, directSecond: directSecond, aliasScalar: aliasScalar, aliasLength: aliasLength, aliasFirst: aliasFirst, aliasSecond: aliasSecond }",
      "}",
      "module Parent(input: Bundle) {",
      "  instance ChildLevel = Child(input: input)",
      "  const directScalar: number = ChildLevel.directScalar",
      "  const directLength: number = ChildLevel.directLength",
      "  const directFirst: number = ChildLevel.directFirst",
      "  const directSecond: number = ChildLevel.directSecond",
      "  const aliasScalar: number = ChildLevel.aliasScalar",
      "  const aliasLength: number = ChildLevel.aliasLength",
      "  const aliasFirst: number = ChildLevel.aliasFirst",
      "  const aliasSecond: number = ChildLevel.aliasSecond",
      "  export { directScalar: directScalar, directLength: directLength, directFirst: directFirst, directSecond: directSecond, aliasScalar: aliasScalar, aliasLength: aliasLength, aliasFirst: aliasFirst, aliasSecond: aliasSecond }",
      "}",
      "instance Small = Parent(input: Bundle(scalar: 101, xs: [5, 11]))",
      "const smallDirectScalar: number = Small.directScalar",
      "const smallDirectLength: number = Small.directLength",
      "const smallDirectFirst: number = Small.directFirst",
      "const smallDirectSecond: number = Small.directSecond",
      "const smallAliasScalar: number = Small.aliasScalar",
      "const smallAliasLength: number = Small.aliasLength",
      "const smallAliasFirst: number = Small.aliasFirst",
      "const smallAliasSecond: number = Small.aliasSecond"
    ].join("\n"), "say426-three-level-record-forward-sibling-alias");
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const scalarValue = (name: string) => {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) =>
        candidate.kind === "typed" && candidate.name === name
      );
      expect(binding, name).toBeDefined();
      return result.computedScalarBindings?.get(binding!.id);
    };
    const scalarResult = (name: string) => {
      const value = scalarValue(name);
      if (value?.status === "ok" && value.value.kind === "number") return value.value.value;
      if (value?.status === "error") return { status: value.status, issueCode: value.issueCode };
      return { status: value?.status };
    };
    const names = [
      "smallDirectScalar",
      "smallDirectLength",
      "smallDirectFirst",
      "smallDirectSecond",
      "smallAliasScalar",
      "smallAliasLength",
      "smallAliasFirst",
      "smallAliasSecond"
    ] as const;
    expect({ errorCount: result.errors.length, values: names.map(scalarResult) }).toEqual({
      errorCount: 0,
      values: [101, 2, 5, 11, 101, 2, 5, 11]
    });
  });

  it("forwards whole-record values through all Parent and Child alias routes", () => {
    const routes = [
      { name: "directDirect", childInstance: "Direct", childRoute: "direct" },
      { name: "directAlias", childInstance: "Direct", childRoute: "alias" },
      { name: "aliasDirect", childInstance: "FromAlias", childRoute: "direct" },
      { name: "aliasAlias", childInstance: "FromAlias", childRoute: "alias" }
    ] as const;
    const fields = ["Scalar", "Length", "First", "Second"] as const;
    const topLevels = [
      {
        name: "Small",
        prefix: "small",
        input: "Bundle(scalar: 101, xs: [5, 11])",
        expected: { Scalar: 101, Length: 2, First: 5, Second: 11 }
      },
      {
        name: "Large",
        prefix: "large",
        input: "Bundle(scalar: 203, xs: [3, 7, 13, 19])",
        expected: { Scalar: 203, Length: 4, First: 3, Second: 7 }
      }
    ] as const;
    const titleCase = (name: string) => `${name[0]!.toUpperCase()}${name.slice(1)}`;
    const compiled = compileAuthored([
      "nui 1",
      "record Bundle(scalar: number, xs: number[])",
      "module Grandchild(input: Bundle) {",
      "  const scalar: number = input.scalar",
      "  const length: number = input.xs.length",
      "  const first: number = input.xs[0]",
      "  const second: number = input.xs[1]",
      "  export { scalar: scalar, length: length, first: first, second: second }",
      "}",
      "module Child(input: Bundle) {",
      "  const alias: Bundle = input",
      "  instance Direct = Grandchild(input: input)",
      "  instance FromAlias = Grandchild(input: alias)",
      "  const directScalar: number = Direct.scalar",
      "  const directLength: number = Direct.length",
      "  const directFirst: number = Direct.first",
      "  const directSecond: number = Direct.second",
      "  const aliasScalar: number = FromAlias.scalar",
      "  const aliasLength: number = FromAlias.length",
      "  const aliasFirst: number = FromAlias.first",
      "  const aliasSecond: number = FromAlias.second",
      "  export { directScalar: directScalar, directLength: directLength, directFirst: directFirst, directSecond: directSecond, aliasScalar: aliasScalar, aliasLength: aliasLength, aliasFirst: aliasFirst, aliasSecond: aliasSecond }",
      "}",
      "module Parent(input: Bundle) {",
      "  const alias: Bundle = input",
      "  instance Direct = Child(input: input)",
      "  instance FromAlias = Child(input: alias)",
      ...routes.flatMap((route) => fields.map((field) =>
        `  const ${route.name}${field}: number = ${route.childInstance}.${route.childRoute}${field}`
      )),
      `  export { ${routes.flatMap((route) => fields.map((field) =>
        `${route.name}${field}: ${route.name}${field}`
      )).join(", ")} }`,
      "}",
      ...topLevels.map((instance) => `instance ${instance.name} = Parent(input: ${instance.input})`),
      ...topLevels.flatMap((instance) => routes.flatMap((route) => fields.map((field) =>
        `const ${instance.prefix}${titleCase(route.name)}${field}: number = ${instance.name}.${route.name}${field}`
      )))
    ].join("\n"), "say426-three-level-record-forward-four-routes");
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const scalarValue = (name: string) => {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) =>
        candidate.kind === "typed" && candidate.name === name
      );
      expect(binding, name).toBeDefined();
      return result.computedScalarBindings?.get(binding!.id);
    };
    for (const instance of topLevels) {
      for (const route of routes) {
        for (const field of fields) {
          const name = `${instance.prefix}${titleCase(route.name)}${field}`;
          expect(scalarValue(name), name).toMatchObject({
            status: "ok",
            value: { kind: "number", value: instance.expected[field] }
          });
        }
      }
    }
  });

  it("evaluates nested record members and record collection length/index", () => {
    const compiled = compileWithIds([
      "nui 1",
      "record Metadata(label: string)",
      "record Piece(x: number, metadata: Metadata)",
      'const first: Piece = Piece(x: 1, metadata: Metadata(label: "first"))',
      'const second: Piece = Piece(x: 2, metadata: Metadata(label: "second"))',
      "const pieces: Piece[] = [first, second]",
      "const count: number = pieces.length",
      "const selectedX: number = pieces[1].x",
      "const selectedLabel: string = pieces[1].metadata.label"
    ].join("\n"), "record-collection-runtime");
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const scalarValue = (name: string) => {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) =>
        candidate.kind === "typed" && candidate.name === name
      );
      expect(binding).toBeDefined();
      return result.computedScalarBindings?.get(binding!.id);
    };
    expect(scalarValue("count")).toMatchObject({ status: "ok", value: { kind: "number", value: 2 } });
    expect(scalarValue("selectedX")).toMatchObject({ status: "ok", value: { kind: "number", value: 2 } });
    expect(scalarValue("selectedLabel")).toMatchObject({ status: "ok", value: { kind: "string", value: "second" } });
  });

  it("preserves optional scalar field projections through record collection indexing", () => {
    const compiled = compileWithIds([
      "nui 1",
      "record R(x: number?, required: number)",
      "const first: R = R(x: 7, required: 13)",
      "const second: R = R(x: none, required: 17)",
      "const third: R = R(x: 23, required: 23)",
      "const xs: R[] = [first, second, third]",
      "const selectedFirst: R = xs[0]",
      "const selectedSecond: R = xs[1]",
      "const selectedThird: R = xs[2]",
      "const presentResult: number = selectedFirst.x ?? 19",
      "const absentResult: number = selectedSecond.x ?? 19",
      "const laterResult: number = selectedThird.x ?? 19",
      "const requiredIndexedResult: number = xs[2].required",
      "const requiredAliasResult: number = selectedSecond.required",
      "const directResult: number = first.x ?? 29",
      "const directAlias: R = first",
      "const directAliasResult: number = directAlias.x ?? 31"
    ].join("\n"), "say416-optional-record-collection-field");
    expectValid(compiled);

    const recordAnalysis = compiled.sourceLexicalNamespace!.recordSemanticAnalysis!;
    const definition = recordAnalysis.definitionsByStatementIndex.get(1)!;
    const optionalField = definition.fields.find((field) => field.name === "x")!;
    const sourceCollection = compiled.scalarProgram!.collectionValues!.find((collection) =>
      collection.kind === "literal" && collection.members.length === 3 &&
      collection.members.every((member) => member.kind === "record")
    );
    expect(sourceCollection).toBeDefined();
    if (!sourceCollection) throw new Error("expected the three-member nominal-record collection");
    const expectedProjectionId = recordFieldCollectionValueIdFor(sourceCollection.valueId, optionalField.identity);
    const optionalFieldProjection = compiled.scalarProgram!.collectionValues!.find((collection) =>
      collection.kind === "recordField" && collection.valueId === expectedProjectionId
    );
    expect(optionalFieldProjection).toMatchObject({
      kind: "recordField",
      sourceValueId: sourceCollection.valueId,
      field: {
        recordStatementId: optionalField.identity.recordStatementId,
        fieldIndex: optionalField.identity.fieldIndex,
        type: { kind: "optional", valueType: { kind: "number" } }
      }
    });

    const firstXBinding = compiled.bindingAnalysis!.catalog.bindings.find((binding) =>
      binding.kind === "typed" && binding.name === "first.x"
    );
    const dependencyGraph = compiled.typedDependencyGraph;
    if (!firstXBinding || !dependencyGraph) throw new Error("expected the canonical first.x binding graph");
    const dependencyOrder = resolveTypedDependencyGraphRuntime(dependencyGraph, new Map()).dependencyOrder;
    expect(dependencyOrder).toContain(`binding:${firstXBinding.id}`);
    expect(typedDependencyBindingHasActiveGeometryPrerequisite(dependencyGraph, firstXBinding.id, new Map())).toBe(false);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const scalarValue = (name: string) => {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) =>
        candidate.kind === "typed" && candidate.name === name
      );
      expect(binding).toBeDefined();
      return result.computedScalarBindings?.get(binding!.id);
    };
    expect(scalarValue("presentResult")).toMatchObject({ status: "ok", value: { kind: "number", value: 7 } });
    expect(scalarValue("absentResult")).toMatchObject({ status: "ok", value: { kind: "number", value: 19 } });
    expect(scalarValue("laterResult")).toMatchObject({ status: "ok", value: { kind: "number", value: 23 } });
    expect(scalarValue("requiredIndexedResult")).toMatchObject({ status: "ok", value: { kind: "number", value: 23 } });
    expect(scalarValue("requiredAliasResult")).toMatchObject({ status: "ok", value: { kind: "number", value: 17 } });
    expect(scalarValue("directResult")).toMatchObject({ status: "ok", value: { kind: "number", value: 7 } });
    expect(scalarValue("directAliasResult")).toMatchObject({ status: "ok", value: { kind: "number", value: 7 } });
  });

  it("evaluates nested fields in mapped record collections", () => {
    const compiled = compileWithIds([
      "nui 1",
      "record Metadata(label: string)",
      "record Piece(x: number, metadata: Metadata)",
      'const first: Piece = Piece(x: 1, metadata: Metadata(label: "first"))',
      'const second: Piece = Piece(x: 2, metadata: Metadata(label: "second"))',
      "const pieces: Piece[] = [first, second]",
      'const mapped: Piece[] = for item in pieces { Piece(x: item.x + 10, metadata: Metadata(label: item.metadata.label)) }',
      "const selectedX: number = mapped[1].x",
      "const selectedLabel: string = mapped[1].metadata.label"
    ].join("\n"), "record-mapped-nested");
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const scalarValue = (name: string) => {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) =>
        candidate.kind === "typed" && candidate.name === name
      );
      expect(binding).toBeDefined();
      return result.computedScalarBindings?.get(binding!.id);
    };
    expect(scalarValue("selectedX")).toMatchObject({ status: "ok", value: { kind: "number", value: 12 } });
    expect(scalarValue("selectedLabel")).toMatchObject({ status: "ok", value: { kind: "string", value: "second" } });
  });

  it("resolves geometry-valued record fields and collection members through existing geometry consumers", () => {
    const compiled = compileAuthored([
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line Baseline = segment(start: A, end: B)",
      "record Piece(outline: path, edge: line, points: point[])",
      "const piece: Piece = Piece(outline: Baseline, edge: Baseline, points: [A, B])",
      "const outlineLength: number = piece.outline#length",
      "const firstPointX: number = piece.points[1]#x",
      "const height: number = lineDistance(B, piece.edge)",
      "point Measured = coordinate(x: outlineLength, y: firstPointX)"
    ].join("\n"), "record-geometry-collection-runtime");
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const scalarValue = (name: string) => {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) =>
        candidate.kind === "typed" && candidate.name === name
      );
      expect(binding).toBeDefined();
      return result.computedScalarBindings?.get(binding!.id);
    };
    expect(scalarValue("outlineLength")).toMatchObject({ status: "ok", value: { kind: "number", value: 10 } });
    expect(scalarValue("firstPointX")).toMatchObject({ status: "ok", value: { kind: "number", value: 10 } });
    expect(scalarValue("height")).toMatchObject({ status: "ok", value: { kind: "number", value: 0 } });
    const options = buildEvaluationOptions({
      compiledDocument: compiled as LastGoodDslDocument, evaluationLimitIndex: compiled.document!.evaluationLimitIndex
    });
    const rust = evaluationPayloadToResult(evaluateWithProvidedRust(compiled.document!.elements, options));
    expect(rust.errors).toEqual([]);
    expect(rust.computedGeometry.get(elementNamed(compiled, "Measured").id)).toMatchObject({ kind: "point", x: 10, y: 10 });
  });

  it("evaluates a pure geometry construction projected from a record field", () => {
    const compiled = compileAuthored([
      "nui 1",
      "record Piece(outline: path)",
      "const piece: Piece = Piece(outline: polyline(points: [(0, 0), (10, 0)], closed: false))",
      "const outlineLength: number = piece.outline#length"
    ].join("\n"), "record-geometry-construction-runtime");
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) =>
      candidate.kind === "typed" && candidate.name === "outlineLength"
    );
    expect(binding).toBeDefined();
    expect(result.computedScalarBindings?.get(binding!.id)).toMatchObject({
      status: "ok",
      value: { kind: "number", value: 10 }
    });
  });

  it("short-circuits optional record-field geometry access and preserves present values", () => {
    const compiled = compileAuthored([
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line Baseline = segment(start: A, end: B)",
      "record Piece(note: string?, outline: path?)",
      "const present: Piece? = Piece(note: \"present\", outline: Baseline)",
      "const absent: Piece? = none",
      "const presentNote: string? = present?.note",
      "const absentNote: string? = absent?.note",
      "const absentRecord: Piece = Piece(note: \"record\", outline: none)",
      "const presentRecordLength: number? = present?.outline?#length",
      'const requiredRecord: Piece = Piece(note: "required", outline: Baseline)',
      "const requiredRecordLength: number? = requiredRecord.outline?#length",
      "const absentRecordLength: number? = absentRecord.outline?#length",
      "const presentOutline: path? = Baseline",
      "const absentOutline: path? = none",
      "const presentLength: number? = presentOutline?#length",
      "const absentLength: number? = absentOutline?#length"
    ].join("\n"), "optional-record-geometry-runtime");
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const scalarValue = (name: string) => {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) =>
        candidate.kind === "typed" && candidate.name === name
      );
      expect(binding).toBeDefined();
      return result.computedScalarBindings?.get(binding!.id);
    };
    expect(scalarValue("presentNote")).toMatchObject({ status: "ok", value: { kind: "string", value: "present" } });
    expect(scalarValue("absentNote")).toMatchObject({ status: "ok", value: { kind: "none" } });
    expect(scalarValue("presentRecordLength")).toMatchObject({ status: "ok", value: { kind: "number", value: 10 } });
    expect(scalarValue("requiredRecordLength")).toMatchObject({ status: "ok", value: { kind: "number", value: 10 } });
    expect(scalarValue("absentRecordLength")).toMatchObject({ status: "ok", value: { kind: "none" } });
    expect(scalarValue("presentLength")).toMatchObject({ status: "ok", value: { kind: "number", value: 10 } });
    expect(scalarValue("absentLength")).toMatchObject({ status: "ok", value: { kind: "none" } });
    const presentNoteBinding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) =>
      candidate.kind === "typed" && candidate.name === "presentNote"
    );
    const presentNoteInitializer = compiled.scalarProgram?.statements.find((statement) =>
      statement.bindingId === presentNoteBinding?.id
    )?.declaration.initializer;
    expect(presentNoteInitializer).toMatchObject({
      kind: "optionalMember",
      type: { kind: "optional", valueType: { kind: "string" } }
    });
  });

  it.each([
    "piece.outline.length",
    "piece#outline#length",
    "piece.outline#length",
    "maybe.outline?#length",
    "piece?.outline?#length",
    "maybe?.outline?.length",
    "piece.label?#length"
  ])("rejects mismatched Record field or geometry guards: %s", (expression) => {
    const compiled = compileAuthored([
      "nui 1",
      "record Piece(outline: path?, label: string?)",
      'const piece: Piece = Piece(outline: none, label: "a")',
      "const maybe: Piece? = none",
      `const result: number? = ${expression}`
    ].join("\n"), "record-geometry-authored-invalid");
    expect([...compiled.diagnostics, ...(compiled.bindingIssueDiagnostics ?? [])]
      .some(diagnostic => diagnostic.severity === "error")).toBe(true);
  });

  it("evaluates optional collection cardinality for present and none collections", () => {
    const compiled = compileWithIds([
      "nui 1",
      "const present: number[]? = [1, 2, 3]",
      "const absent: number[]? = none",
      "const presentCount: number? = present?.length",
      "const absentCount: number? = absent?.length"
    ].join("\n"), "optional-collection-runtime");
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const scalarValue = (name: string) => {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) =>
        candidate.kind === "typed" && candidate.name === name
      );
      expect(binding).toBeDefined();
      return result.computedScalarBindings?.get(binding!.id);
    };
    expect(scalarValue("presentCount")).toMatchObject({ status: "ok", value: { kind: "number", value: 3 } });
    expect(scalarValue("absentCount")).toMatchObject({ status: "ok", value: { kind: "none" } });
  });

  it("preserves canonical optional-member positions when scalar events are projected", () => {
    const recordField = compileWithIds([
      "nui 1",
      "record Gate(enabled: boolean)",
      "const input: Gate? = none",
      "const choices: number[] = if (input?.enabled ?? false) { [1] } else { [2] }"
    ].join("\n"), "optional-member-equal-position");
    expectValid(recordField);
    const conditional = recordField.scalarProgram?.collectionValues?.find((value) =>
      value.kind === "if" && value.valueId === "optional-member-equal-position:3"
    );
    expect(conditional?.kind).toBe("if");
    if (conditional?.kind !== "if") throw new Error("expected projected collection condition");
    expect(conditional.sourceOrder).toBe(0);
    expect(conditional.condition).toMatchObject({
      kind: "binary",
      operator: "??",
      left: {
        kind: "optionalMember",
        target: { kind: "recordField", targetSourceOrder: 0 }
      }
    });

    const collectionLength = compileWithIds([
      "nui 1",
      "const items: number[]? = [1, 2]",
      "const choices: number[] = if ((items?.length ?? 0) > 0) { [1] } else { [2] }"
    ].join("\n"), "optional-collection-length-projection");
    expectValid(collectionLength);
    const collectionConditional = collectionLength.scalarProgram?.collectionValues?.find((value) =>
      value.kind === "if" && value.valueId === "optional-collection-length-projection:2"
    );
    expect(collectionConditional?.kind).toBe("if");
    if (collectionConditional?.kind !== "if") throw new Error("expected projected collection-length condition");
    const optionalMembers: { target?: { kind?: string; targetSourceOrder?: number } | null }[] = [];
    const visit = (value: unknown): void => {
      if (!value || typeof value !== "object") return;
      if (Array.isArray(value)) {
        value.forEach(visit);
        return;
      }
      const expression = value as { kind?: unknown; target?: { kind?: string; targetSourceOrder?: number } | null };
      if (expression.kind === "optionalMember") optionalMembers.push(expression);
      Object.entries(value).forEach(([key, nested]) => {
        if (key !== "target") visit(nested);
      });
    };
    visit(collectionConditional.condition);
    expect(optionalMembers).toHaveLength(1);
    expect(optionalMembers[0]?.target).toMatchObject({ kind: "collectionLength", targetSourceOrder: 0 });
    expect(collectionConditional.sourceOrder).toBe(1);
  });

  it("rejects optional member access on a non-optional receiver", () => {
    const compiled = compileWithIds([
      "nui 1",
      "const present: number[] = [1, 2]",
      "const invalid: number? = present?.length"
    ].join("\n"), "optional-member-non-optional-receiver");
    expect(compiled.diagnostics.some((diagnostic) => diagnostic.code === "module-optional-member-non-optional-receiver" || diagnostic.code === "module-scalar-type-mismatch")).toBe(true);
  });

  it("keeps unknown optional members as diagnostics", () => {
    const compiled = compileWithIds([
      "nui 1",
      "const present: number[]? = [1, 2]",
      "const invalid: number? = present?.missing"
    ].join("\n"), "optional-member-invalid");
    expect(compiled.diagnostics.some((diagnostic) => diagnostic.severity === "error")).toBe(true);
  });

  it("evaluates constructed geometry record fields through a Module parameter", () => {
    const compiled = compileAuthored([
      "nui 1",
      "record Piece(outline: path)",
      "module Consumer(input: Piece) {",
      "  const outlineLength: number = input.outline#length",
      "}",
      "instance Use = Consumer(input: Piece(outline: polyline(points: [(0, 0), (10, 0)], closed: false)))"
    ].join("\n"), "record-geometry-construction-parameter-runtime");
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) =>
      candidate.kind === "typed" && candidate.name === "outlineLength"
    );
    expect(binding).toBeDefined();
    expect(result.computedScalarBindings?.get(binding!.id)).toMatchObject({
      status: "ok",
      value: { kind: "number", value: 10 }
    });
  });

  it("passes nested record values through Module parameters and exports", () => {
    const compiled = compileWithIds([
      "nui 1",
      "record Metadata(label: string)",
      "record Piece(x: number, metadata: Metadata)",
      "module Provider() {",
      '  const output: Piece = Piece(x: 7, metadata: Metadata(label: "provided"))',
      "  export { output: output }",
      "}",
      "module Consumer(input: Piece) {",
      "  const copy: Piece = input",
      "  const x: number = copy.x",
      "  const label: string = copy.metadata.label",
      "}",
      "instance Source = Provider()",
      "instance Use = Consumer(input: Source.output)"
    ].join("\n"), "record-module-nested", true);
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const value = (name: string) => {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) =>
        candidate.kind === "typed" && candidate.name === name
      );
      expect(binding).toBeDefined();
      return result.computedScalarBindings?.get(binding!.id);
    };
    expect(value("x")).toMatchObject({ status: "ok", value: { kind: "number", value: 7 } });
    expect(value("label")).toMatchObject({ status: "ok", value: { kind: "string", value: "provided" } });
  });

  it("lowers module geometry builtin operands to each materialized runtime target", () => {
    const compiled = compileWithIds([
      "nui 1",
      "point P = coordinate(x: 3, y: 4)",
      "point O = coordinate(x: 0, y: 0)",
      "line Baseline = segment(start: (0, 0), end: (1, 0))",
      "module Example(p: point, origin: point, baseline: line) {",
      "  const radius: number = distance(origin, p)",
      "  const direction: number = angle(origin, p)",
      "  const height: number = lineDistance(p, baseline)",
      "  const measured: number = distance(origin, p)",
      "}",
      "instance A = Example(p: P, origin: O, baseline: Baseline)",
      "instance B = Example(p: P, origin: O, baseline: Baseline)"
    ].join("\n"));
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const valuesByName = new Map<string, number[]>();
    for (const binding of compiled.bindingAnalysis!.catalog.bindings) {
      if (binding.kind !== "typed" || !["radius", "direction", "height", "measured"].includes(binding.name)) continue;
      const value = result.computedScalarBindings?.get(binding.id);
      if (value?.status !== "ok" || value.value.kind !== "number") continue;
      valuesByName.set(binding.name, [...(valuesByName.get(binding.name) ?? []), value.value.value]);
    }
    expect(valuesByName.get("radius")).toEqual([5, 5]);
    expect(valuesByName.get("direction")).toHaveLength(2);
    expect(valuesByName.get("direction")?.[0]).toBeCloseTo(Math.atan2(4, 3) * 180 / Math.PI, 10);
    expect(valuesByName.get("direction")?.[1]).toBeCloseTo(Math.atan2(4, 3) * 180 / Math.PI, 10);
    expect(valuesByName.get("height")).toEqual([4, 4]);
    expect(valuesByName.get("measured")).toEqual([5, 5]);
    expect(compiled.bindingAnalysis!.initializerReferences.some((reference) =>
      ["p", "origin", "baseline"].includes(reference.name)
    )).toBe(false);

    const geometryTargets: string[] = [];
    for (const statement of compiled.scalarProgram?.statements ?? []) {
      if (!statement.bindingId.includes("module-binding")) continue;
      const initializer = statement.declaration.initializer;
      if (initializer.kind !== "call") continue;
      for (const argument of initializer.args) {
        if (argument.kind === "geometryReference" && argument.target) geometryTargets.push(argument.target.statementId);
      }
    }
    expect(new Set(geometryTargets).size).toBeGreaterThan(1);
    const runtimeElementIds = new Set(compiled.document!.elements.map((element) => element.id));
    expect(geometryTargets.every((id) => runtimeElementIds.has(id))).toBe(true);
    for (const statement of compiled.scalarProgram?.statements ?? []) {
      if (!statement.bindingId.includes("module-binding") || statement.declaration.initializer.kind !== "call") continue;
      for (const argument of statement.declaration.initializer.args) {
        if (argument.kind !== "geometryReference" || !argument.target) continue;
        expect(argument.target.statementIndex).toBe(compiled.scalarExecutionPositionByRuntimeElementId?.get(argument.target.statementId));
        expect(["point", "line"]).toContain(argument.target.geometryType);
      }
    }
  });

  it("preserves root geometry builtin resolution when a module is present", () => {
    const rootSource = [
      "nui 1",
      "point Origin = coordinate(x: 0, y: 0)",
      "point DistancePoint = coordinate(x: 3, y: 4)",
      "point Up = coordinate(x: 0, y: 1)",
      "point MeasurePoint = coordinate(x: 10, y: 3)",
      "line Horizontal = segment(start: (0, 0), end: (10, 0))",
      "line Vertical = segment(start: (0, 0), end: (0, 10))",
      "const distanceValue: number = distance(Origin, DistancePoint)",
      "const angleValue: number = angle(Origin, Up)",
      "const lineDistanceValue: number = lineDistance(MeasurePoint, Horizontal)",
      "const lineAngleValue: number = lineAngle(Horizontal#start, Vertical#end)"
    ];
    const sources = [
      rootSource.join("\n"),
      [
        ...rootSource,
        "",
        "module Unrelated(baseline: line) {",
        "  line Local = segment(start: (0, 0), end: (0, 10))",
        "}"
      ].join("\n")
    ];
    const expectedValues = new Map([
      ["distanceValue", 5],
      ["angleValue", 90],
      ["lineDistanceValue", 3],
      ["lineAngleValue", 90]
    ]);
    for (const source of sources) {
      const compiled = compileAuthored(source);
      expectValid(compiled);
      const result = evaluateCompiled(compiled);
      expect(result.errors).toEqual([]);

      for (const [name, expected] of expectedValues) {
        const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) =>
          candidate.kind === "typed" && candidate.name === name
        );
        expect(binding).toBeDefined();
        expect(result.computedScalarBindings?.get(binding!.id)).toMatchObject({
          status: "ok",
          value: { kind: "number", value: expected }
        });
      }

    }
  });

  it("retains geometry builtin type mismatch diagnostics for root scalar declarations with a module", () => {
    const compiled = compileWithIds([
      "nui 1",
      "line Horizontal = segment(start: (0, 0), end: (10, 0))",
      "point Origin = coordinate(x: 0, y: 0)",
      "const value: number = distance(Horizontal, Origin)",
      "module Unrelated() {",
      "}"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "builtin-geometry-type-mismatch" })
    ]));
    expect(compiled.diagnostics).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "builtin-geometry-argument-invalid" })
    ]));
  });

  it("accepts line parameter and module-local derived point operands", () => {
    const compiled = compileAuthored([
      "nui 1",
      "line Baseline = segment(start: (0, 0), end: (10, 0))",
      "module Example(baseline: line) {",
      "  line Local = segment(start: (0, 0), end: (0, 2))",
      "  const angleValue: number = lineAngle(baseline#start, Local#end)",
      "  const parameterStart: number = distance(baseline#start, Local#end)",
      "  const parameterEnd: number = angle(baseline#end, Local#start)",
      "  const localEndDistance: number = lineDistance(Local#end, baseline)",
      "}",
      "instance A = Example(baseline: Baseline)"
    ].join("\n"));
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const valueFor = (name: string) => {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) => candidate.kind === "typed" && candidate.name === name);
      return binding ? result.computedScalarBindings?.get(binding.id) : undefined;
    };
    expect(valueFor("parameterStart")).toMatchObject({ status: "ok", value: { kind: "number", value: 2 } });
    expect(valueFor("angleValue")).toMatchObject({ status: "ok", value: { kind: "number", value: 90 } });
    expect(valueFor("parameterEnd")).toMatchObject({ status: "ok", value: { kind: "number", value: 180 } });
    expect(valueFor("localEndDistance")).toMatchObject({ status: "ok", value: { kind: "number", value: 2 } });
  });

  it("evaluates derived-point aliases through property and builtin consumers", () => {
    const compiled = compileAuthored([
      "nui 1",
      "line AB = segment(start: (2, 3), end: (10, 7))",
      "point Other = coordinate(x: 2, y: 3)",
      "const P: point = AB#start",
      "const P2: point = P",
      "line L = segment(start: P2, end: (20, 7))",
      "const x: number = P2#x",
      "const d: number = distance(P2, Other)"
    ].join("\n"), "geometry-derived-point-runtime");
    expectValid(compiled);
    expect(compiled.document?.elements.map((element) => element.name)).toEqual(["AB", "Other", "L"]);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const valueFor = (name: string) => {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) => candidate.kind === "typed" && candidate.name === name);
      return binding ? result.computedScalarBindings?.get(binding.id) : undefined;
    };
    expect(valueFor("x")).toMatchObject({ status: "ok", value: { kind: "number", value: 2 } });
    expect(valueFor("d")).toMatchObject({ status: "ok", value: { kind: "number", value: 0 } });
    expect(compiled.document?.elements.find((element) => element.name === "L")).toMatchObject({
      startPoint: { mode: "derived", elementId: compiled.document?.elements.find((element) => element.name === "AB")?.id, pointKey: "start" }
    });
  });

  it("lowers derived point builtin operands mixed with module scalar references in geometry", () => {
    const compiled = compileAuthored([
      "nui 1",
      "line Baseline = segment(start: (0, 0), end: (10, 0))",
      "point P = coordinate(x: 3, y: 4)",
      "module Example(baseline: line, p: point, delta: number) {",
      "  const derivedDistance: number = distance(baseline#start, p)",
      "  point Q = coordinate(x: derivedDistance + delta, y: 0)",
      "}",
      "instance Use = Example(baseline: Baseline, p: P, delta: 2)"
    ].join("\n"));
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(elementNamed(compiled, "Q").id)).toMatchObject({ kind: "point", x: 7, y: 0 });
  });

  it("bridges root typed declarations through module geometry exports", () => {
    const compiled = compileAuthored([
      "nui 1",
      "module Source() {",
      "  point P = coordinate(x: 3, y: 4)",
      "  line L = segment(start: (0, 0), end: (1, 0))",
      "  export { P: P, L: L }",
      "}",
      "instance A = Source()",
      "point Origin = coordinate(x: 0, y: 0)",
      "const distanceValue: number = distance(A.P, Origin)",
      "const lineValue: number = lineDistance(A.P, A.L)",
      "point Measured = coordinate(x: distanceValue, y: lineValue)"
    ].join("\n"));
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const point = compiled.document!.elements.find(element => element.name === "Measured")!;
    const rust = evaluationPayloadToResult(evaluateWithProvidedRust(compiled.document!.elements, buildEvaluationOptions({
      compiledDocument: compiled as LastGoodDslDocument, evaluationLimitIndex: compiled.document!.evaluationLimitIndex
    })));
    expect(rust.errors).toEqual([]);
    expect(rust.computedGeometry.get(point.id)).toMatchObject({ kind: "point", x: 5, y: 4 });
    const scalarValue = (name: string) => {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) => candidate.kind === "typed" && candidate.name === name);
      return binding ? result.computedScalarBindings?.get(binding.id) : undefined;
    };
    expect(scalarValue("distanceValue")).toMatchObject({ status: "ok", value: { kind: "number", value: 5 } });
    expect(scalarValue("lineValue")).toMatchObject({ status: "ok", value: { kind: "number", value: 4 } });
    for (const name of ["distanceValue", "lineValue"]) {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) => candidate.kind === "typed" && candidate.name === name)!;
      const initializer = compiled.scalarProgram!.statements.find((statement) => statement.bindingId === binding.id)!.declaration.initializer;
      expect(initializer).toMatchObject({ kind: "call" });
      expect((initializer as Extract<typeof initializer, { kind: "call" }>).args.every((argument) =>
        argument.kind !== "geometryReference" || argument.target?.statementId.startsWith("module-runtime:") || compiled.document!.elements.some((element) => element.id === argument.target?.statementId)
      )).toBe(true);
    }
  });

  it.each(["A::P", "A#P", "A.Hidden", "A.L", "A?.P"])(
    "rejects an incompatible authored builtin geometry operand %s", operand => {
      const compiled = compileAuthored([
        "nui 1", "module Source() {",
        "  point P = coordinate(x: 3, y: 4)",
        "  point Hidden = coordinate(x: 7, y: 6)",
        "  line L = segment(start: (0, 0), end: (1, 0))", "  export { P: P, L: L }", "}",
        "instance A = Source()", "point Origin = coordinate(x: 0, y: 0)",
        `const measured: number = distance(${operand}, Origin)`
      ].join("\n"));
      expect(compiled.diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({ severity: "error", line: 10 })]));
    }
  );

  it("composes a required Module record parameter field with its resolved root binding", () => {
    const compiled = compileWithIds([
      "nui 1",
      "record Config(amount: number)",
      "const config: Config = Config(amount: 12)",
      "module Extracted(config: Config) {",
      "const inside: number = config.amount + 1",
      "}",
      "instance Part = Extracted(config: config)"
    ].join("\n"), "say252-required");

    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect((compiled.bindingIssueDiagnostics ?? []).filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);

    const fieldBinding = compiled.bindingAnalysis!.catalog.bindings.find((binding) =>
      binding.kind === "typed" && binding.name === "config.amount"
    );
    const insideBinding = compiled.bindingAnalysis!.catalog.bindings.find((binding) =>
      binding.kind === "typed" && binding.name === "inside"
    );
    expect(fieldBinding).toBeDefined();
    expect(insideBinding).toBeDefined();
    expect(compiled.bindingAnalysis!.initializerReferences).toEqual([
      expect.objectContaining({
        fromBindingId: insideBinding?.id,
        name: "config.amount",
        resolution: expect.objectContaining({
          kind: "resolved",
          binding: expect.objectContaining({ id: fieldBinding?.id })
        })
      })
    ]);
    expect(compiled.scalarProgram!.statements.find((statement) => statement.bindingId === insideBinding?.id)?.declaration.initializer).toMatchObject({
      kind: "binary",
      left: { kind: "reference", name: "config.amount", bindingId: fieldBinding?.id }
    });

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedScalarBindings?.get(insideBinding!.id)).toMatchObject({
      status: "ok",
      value: { kind: "number", value: 13 }
    });
  });

  it("lowers optional Module record members through instance-local record collections", () => {
    const compiled = compileAuthored([
      "nui 1",
      "record R(x: number)",
      "module M(v: R?) {",
      "  const answer: number = v?.x ?? 11",
      "  const local: R? = R(x: 31)",
      "  const localAbsent: R? = none",
      "  const localAnswer: number = local?.x ?? 37",
      "  const localAbsentAnswer: number = localAbsent?.x ?? 43",
      "  export { answer: answer, localAnswer: localAnswer, localAbsentAnswer: localAbsentAnswer }",
      "}",
      "const callerPresent: R? = R(x: 9)",
      "const callerAbsent: R? = none",
      "instance Inline = M(v: R(x: 7))",
      "instance Omitted = M()",
      "instance ExplicitNone = M(v: none)",
      "instance AliasPresent = M(v: callerPresent)",
      "instance AliasAbsent = M(v: callerAbsent)",
      "const inlineResult: number = Inline.answer",
      "const omittedResult: number = Omitted.answer",
      "const noneResult: number = ExplicitNone.answer",
      "const aliasPresentResult: number = AliasPresent.answer",
      "const aliasAbsentResult: number = AliasAbsent.answer",
      "module Required(v: R) {",
      "  const answer: number = v.x",
      "  export { answer: answer }",
      "}",
      "instance RequiredUse = Required(v: R(x: 13))",
      "const requiredResult: number = RequiredUse.answer",
      "const rootPresent: R? = R(x: 19)",
      "const rootAbsent: R? = none",
      "const rootPresentResult: number = rootPresent?.x ?? 11",
      "const rootAbsentResult: number = rootAbsent?.x ?? 11"
    ].join("\n"), "say408-optional-record-module-parameter");
    expectValid(compiled);

    const inlineInstance = compiled.moduleSemanticAnalysis!.instances.find((candidate) => candidate.name === "Inline")!;
    const definition = compiled.moduleSemanticAnalysis!.definitionsByStatementId.get(inlineInstance.callee!.definitionStatementId)!;
    const answer = definition.localScalars.find((candidate) => candidate.name === "answer")!;
    const answerBindingId = moduleScalarBindingIdFor([inlineInstance.statementId], definition.statementId, answer.statementId);
    const answerInitializer = compiled.scalarProgram!.statements.find((statement) => statement.bindingId === answerBindingId)?.declaration.initializer;
    expect(answerInitializer?.kind).toBe("binary");
    if (answerInitializer?.kind !== "binary" || answerInitializer.left.kind !== "optionalMember") {
      throw new Error("expected the Module answer initializer to begin with an optional member read");
    }
    expect(answerInitializer.left.target?.kind).toBe("recordField");
    if (answerInitializer.left.target?.kind !== "recordField") {
      throw new Error("expected a resolved optional record-field target");
    }

    const recordAnalysis = compiled.sourceLexicalNamespace!.recordSemanticAnalysis!;
    const parameter = recordAnalysis.moduleParameters.find((candidate) =>
      candidate.definitionStatementId === definition.statementId && candidate.parameterIndex === 0
    );
    if (!parameter?.typeIdentity) throw new Error("expected the Module record parameter identity");
    const field = recordAnalysis.definitionsByStatementId.get(parameter.typeIdentity)!.fields[0]!;
    const parameterFieldBindingId = moduleRecordParameterScalarBindingIdForPath(
      [inlineInstance.statementId],
      definition.statementId,
      parameter.parameterIndex,
      [field.identity]
    );
    const parameterCollection = compiled.scalarProgram!.collectionValues!.find((collection) =>
      collection.valueId.startsWith("module-record-parameter:") &&
      collection.kind === "literal" &&
      collection.members.some((member) => member.kind === "record" && member.fields.some((candidate) =>
        candidate.bindingId === parameterFieldBindingId
      ))
    );
    expect(parameterCollection).toBeDefined();
    if (!parameterCollection) throw new Error("expected the Inline instance's whole-record parameter collection");
    expect(parameterCollection.valueId).toMatch(/^module-record-parameter:/);
    expect(answerInitializer.left.target.collectionValueId).toBe(
      recordFieldCollectionValueIdFor(parameterCollection.valueId, field.identity)
    );

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const valueFor = (name: string) => {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) =>
        candidate.kind === "typed" && candidate.name === name
      );
      expect(binding).toBeDefined();
      return result.computedScalarBindings?.get(binding!.id);
    };
    expect(valueFor("inlineResult")).toMatchObject({ status: "ok", value: { kind: "number", value: 7 } });
    expect(valueFor("omittedResult")).toMatchObject({ status: "ok", value: { kind: "number", value: 11 } });
    expect(valueFor("noneResult")).toMatchObject({ status: "ok", value: { kind: "number", value: 11 } });
    expect(valueFor("aliasPresentResult")).toMatchObject({ status: "ok", value: { kind: "number", value: 9 } });
    expect(valueFor("aliasAbsentResult")).toMatchObject({ status: "ok", value: { kind: "number", value: 11 } });
    expect(valueFor("requiredResult")).toMatchObject({ status: "ok", value: { kind: "number", value: 13 } });
    expect(valueFor("rootPresentResult")).toMatchObject({ status: "ok", value: { kind: "number", value: 19 } });
    expect(valueFor("rootAbsentResult")).toMatchObject({ status: "ok", value: { kind: "number", value: 11 } });
    expect(valueFor("Inline::localAnswer")).toMatchObject({ status: "ok", value: { kind: "number", value: 31 } });
    expect(valueFor("Omitted::localAnswer")).toMatchObject({ status: "ok", value: { kind: "number", value: 31 } });
    expect(valueFor("Inline::localAbsentAnswer")).toMatchObject({ status: "ok", value: { kind: "number", value: 43 } });
  });

  it("lowers optional record parameters in materialized Module body scalar expressions", () => {
    const compiled = compileWithIds([
      "nui 1",
      "record R(x: number)",
      "module M(v: R?) {",
      "  point P = coordinate(x: v?.x ?? 11, y: 0)",
      "}",
      "instance Present = M(v: R(x: 7))",
      "instance Absent = M()"
    ].join("\n"), "say408-module-body-optional-record-parameter");
    expectValid(compiled);

    const definition = compiled.moduleSemanticAnalysis!.definitions.find((candidate) => candidate.name === "M")!;
    const parameter = compiled.sourceLexicalNamespace!.recordSemanticAnalysis!.moduleParameters.find((candidate) =>
      candidate.definitionStatementId === definition.statementId && candidate.parameterIndex === 0
    );
    if (!parameter?.typeIdentity) throw new Error("expected the Module record parameter identity");
    const recordField = compiled.sourceLexicalNamespace!.recordSemanticAnalysis!.definitionsByStatementId
      .get(parameter.typeIdentity)!.fields[0]!;
    const materializedPoints = compiled.document!.elements.filter((element) => element.name === "P");
    expect(materializedPoints).toHaveLength(2);

    const pointFor = (instanceName: string) => {
      const instance = compiled.moduleSemanticAnalysis!.instances.find((candidate) => candidate.name === instanceName)!;
      return materializedPoints.find((element) =>
        compiled.moduleMaterialization?.originByRuntimeElementId.get(element.id)?.instancePath[0] === instance.statementId
      )!;
    };
    const presentPoint = pointFor("Present");
    const absentPoint = pointFor("Absent");
    const xBindingFor = (elementId: string) => (compiled.materializedNumericBindings ?? []).find((entry) =>
      entry.elementId === elementId && entry.binding.parameterKey === "x"
    )?.binding;
    const presentX = xBindingFor(presentPoint.id);
    const absentX = xBindingFor(absentPoint.id);
    expect(presentX?.typedExpression).toMatchObject({
      kind: "binary",
      left: { kind: "optionalMember", target: { kind: "recordField" } }
    });
    expect(absentX?.typedExpression).toMatchObject({
      kind: "binary",
      left: { kind: "optionalMember", target: { kind: "recordField" } }
    });

    const presentInstance = compiled.moduleSemanticAnalysis!.instances.find((candidate) => candidate.name === "Present")!;
    const parameterFieldBindingId = moduleRecordParameterScalarBindingIdForPath(
      [presentInstance.statementId],
      definition.statementId,
      parameter.parameterIndex,
      [recordField.identity]
    );
    const parameterCollection = compiled.scalarProgram!.collectionValues!.find((collection) =>
      collection.kind === "literal" && collection.members.some((member) =>
        member.kind === "record" && member.fields.some((field) => field.bindingId === parameterFieldBindingId)
      )
    );
    expect(parameterCollection).toBeDefined();
    if (!parameterCollection) throw new Error("expected the Present instance's whole-record parameter collection");
    if (presentX?.typedExpression?.kind !== "binary" || presentX.typedExpression.left.kind !== "optionalMember") {
      throw new Error("expected a typed optional member in the Present point x binding");
    }
    expect(presentX.typedExpression.left.target?.kind).toBe("recordField");
    if (presentX.typedExpression.left.target?.kind !== "recordField") {
      throw new Error("expected the Present optional member to resolve to a record field");
    }
    expect(presentX.typedExpression.left.target.collectionValueId).toBe(
      recordFieldCollectionValueIdFor(parameterCollection.valueId, recordField.identity)
    );
    if (absentX?.typedExpression?.kind !== "binary" || absentX.typedExpression.left.kind !== "optionalMember") {
      throw new Error("expected a typed optional member in the Absent point x binding");
    }
    expect(absentX.typedExpression.left.target).toMatchObject({
      kind: "recordField",
      field: {
        recordStatementId: recordField.identity.recordStatementId,
        fieldIndex: recordField.identity.fieldIndex
      }
    });

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(presentPoint.id)).toMatchObject({ kind: "point", x: 7 });
    expect(result.computedGeometry.get(absentPoint.id)).toMatchObject({ kind: "point", x: 11 });

  });

  it("retains genuine Module record and scalar binding errors", () => {
    const unknownField = compileAuthored([
      "nui 1",
      "record Config(amount: number)",
      "module Extracted(config: Config) {",
      "const inside: number = config.missing",
      "}",
      "instance Part = Extracted(config: Config(amount: 12))"
    ].join("\n"), "say252-unknown");
    expect(unknownField.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "module-record-field-unknown" })
    ]));
    expect(unknownField.bindingIssueDiagnostics ?? []).toEqual([]);

    const unknownOptionalField = compileAuthored([
      "nui 1",
      "record Config(amount: number)",
      "module Extracted(config: Config?) {",
      "const inside: number = config?.missing ?? 0",
      "}",
      "instance Part = Extracted(config: Config(amount: 12))"
    ].join("\n"), "say408-unknown-optional-record-field");
    expect(unknownOptionalField.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "module-record-field-unknown" })
    ]));

    const nominalMismatch = compileAuthored([
      "nui 1",
      "record Config(amount: number)",
      "record Other(amount: number)",
      "module Extracted(config: Config?) {",
      "const inside: number = config?.amount ?? 0",
      "}",
      "instance Part = Extracted(config: Other(amount: 12))"
    ].join("\n"), "say408-nominal-record-mismatch");
    expect(nominalMismatch.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "module-record-reference-invalid" })
    ]));

    const unguardedOptional = compileAuthored([
      "nui 1",
      "record Config(amount: number)",
      "module Extracted(config: Config?) {",
      "const inside: number = config.amount",
      "}",
      "instance Part = Extracted()"
    ].join("\n"), "say252-optional");
    expect(unguardedOptional.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "module-optional-value-required" })
    ]));
    expect(unguardedOptional.bindingIssueDiagnostics ?? []).toEqual([]);

    const undefinedScalar = compileAuthored([
      "nui 1",
      "module Extracted() {",
      "const inside: number = missing",
      "}",
      "instance Part = Extracted()",
      "const outside: number = alsoMissing"
    ].join("\n"), "say252-undefined");
    expect(undefinedScalar.bindingIssueDiagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "undefined-binding" })
    ]));
  });

  it("materializes Module-local record fields per instance in record declaration order", () => {
    const compiled = compileWithIds([
      "nui 1",
      "record Pair(x: number, label: string)",
      "module Example(seed: number) {",
      "  const local: Pair = Pair(x: seed + 1, label: \"local\")",
      "  const value: number = local.x",
      "  point Result = coordinate(x: value, y: 0)",
      "}",
      "instance A = Example(seed: 1)",
      "instance B = Example(seed: 5)"
    ].join("\n"));
    expectValid(compiled);

    const recordBindings = compiled.bindingAnalysis!.catalog.bindings.filter((binding) =>
      binding.kind === "typed" && (binding.name.endsWith(".x") || binding.name.endsWith(".label"))
    );
    expect(recordBindings.map((binding) => binding.name)).toEqual(["local.x", "local.label", "local.x", "local.label"]);
    const recordProgramStatements = compiled.scalarProgram!.statements.filter((statement) =>
      statement.bindingId.includes("module-record-binding")
    );
    expect(recordProgramStatements.map((statement) => statement.declaration.declaredType.kind)).toEqual([
      "number", "string", "number", "string"
    ]);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(compiled.document!.elements.filter((element) => element.name === "Result").map((element) =>
      result.computedGeometry.get(element.id)
    )).toEqual([
      expect.objectContaining({ kind: "point", x: 2, y: 0 }),
      expect.objectContaining({ kind: "point", x: 6, y: 0 })
    ]);
  });

  it("evaluates nominal record if and exhaustive match fields per Module instance", () => {
    const compiled = compileWithIds([
      "nui 1",
      "record Pair(x: number, label: string)",
      'const fallback: Pair = Pair(x: 2, label: "fallback")',
      "module Example(flag: boolean, side: choice(left, right), input: Pair) {",
      "  const localIf: Pair = if (flag) {",
      '    Pair(x: 10, label: "if-left")',
      "  } else {",
      "    input",
      "  }",
      "  const localMatch: Pair = match side {",
      '    @left => Pair(x: 20, label: "match-left")',
      "    @right => input",
      "  }",
      "  const ifValue: number = localIf.x",
      "  const matchValue: number = localMatch.x",
      "  point IfResult = coordinate(x: ifValue, y: 0)",
      "  point MatchResult = coordinate(x: matchValue, y: 0)",
      "  const outputIf: Pair = localIf",
      "  const outputMatch: Pair = localMatch",
      "  export { outputIf: outputIf, outputMatch: outputMatch }",
      "}",
      "instance A = Example(flag: true, side: @left, input: fallback)",
      "instance B = Example(flag: false, side: @right, input: fallback)"
    ].join("\n"), "say301-record-control-flow");

    expectValid(compiled);
    const definition = compiled.moduleSemanticAnalysis!.definitions.find((candidate) => candidate.name === "Example")!;
    expect(definition.recordValues.filter((value) => ["localIf", "localMatch"].includes(value.value.name)).map((value) => value.valueExpression?.kind)).toEqual(["if", "match"]);
    expect(definition.recordValues.filter((value) => ["localIf", "localMatch"].includes(value.value.name)).every((value) => value.fieldExpressions.every((field) => field.expression))).toBe(true);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(compiled.document!.elements.filter((element) => element.name === "IfResult").map((element) =>
      result.computedGeometry.get(element.id)
    )).toEqual([
      expect.objectContaining({ kind: "point", x: 10, y: 0 }),
      expect.objectContaining({ kind: "point", x: 2, y: 0 })
    ]);
    expect(compiled.document!.elements.filter((element) => element.name === "MatchResult").map((element) =>
      result.computedGeometry.get(element.id)
    )).toEqual([
      expect.objectContaining({ kind: "point", x: 20, y: 0 }),
      expect.objectContaining({ kind: "point", x: 2, y: 0 })
    ]);
  });

  it.each([
    ["present", "7", 7],
    ["absent", "none", 3]
  ] as const)("materializes a %s Module optional-record match with a typed field initializer", (_caseName, optionalInitializer, expected) => {
    const compiled = compileWithIds([
      "nui 1",
      "record R(x: number)",
      "module M() {",
      `  const a: number? = ${optionalInitializer}`,
      "  const chosen: R = match a { none => R(x: 3) some unused => R(x: 7) }",
      "  const result: number = chosen.x",
      "}",
      "instance Use = M()"
    ].join("\n"), `say442-module-record-match-${_caseName}`);

    expectValid(compiled);
    const evaluated = evaluateCompiled(compiled);
    expect(evaluated.errors).toEqual([]);
    expect(moduleLocalScalarValue(compiled, evaluated, "Use", "result")).toMatchObject({
      status: "ok",
      value: { kind: "number", value: expected }
    });

    const instance = compiled.moduleSemanticAnalysis!.instances.find((candidate) => candidate.name === "Use")!;
    if (!instance.callee) throw new Error("missing resolved Module callee for Use");
    const definition = compiled.moduleSemanticAnalysis!.definitionsByStatementId.get(instance.callee.definitionStatementId)!;
    const recordValue = definition.recordValues.find((candidate) => candidate.value.name === "chosen")!;
    const field = recordValue.fieldExpressions.find((candidate) => candidate.field.fieldIndex === 0)!;
    expect(field.expression?.ast).toMatchObject({
      kind: "valueMatch",
      arms: [
        { label: "none" },
        { label: "some", binder: "unused", binderSpan: { start: expect.any(Number), end: expect.any(Number) } }
      ]
    });

    const fieldBindingId = moduleRecordScalarBindingIdFor([instance.statementId], recordValue.value.statementId, field.field);
    const bindingVersion = compiled.bindingVersions?.versions.find((candidate) => candidate.bindingId === fieldBindingId);
    expect(bindingVersion?.declaredType).toEqual({ kind: "number" });
    expect(bindingVersion?.initializer?.type).toEqual({ kind: "number" });
    expect(compiled.scalarProgram?.statements.find((statement) => statement.bindingId === fieldBindingId)?.declaration.initializer.type).toEqual({ kind: "number" });
  });

  it("keeps Module record-match binders branch-local and unselected arms lazy", () => {
    const compiled = compileWithIds([
      "nui 1",
      "record R(x: number)",
      "module M() {",
      "  const present: number? = 7",
      "  const absent: number? = none",
      "  const selected: R = match present { none => R(x: 3) some renamed => R(x: renamed + 5) }",
      "  const selectedAbsent: R = match absent { none => R(x: 3) some value => R(x: value + 5) }",
      "  const selectedLazy: R = match absent { none => R(x: 11) some dormant => R(x: 1 / 0) }",
      "  const boundResult: number = selected.x",
      "  const absentResult: number = selectedAbsent.x",
      "  const lazyResult: number = selectedLazy.x",
      "}",
      "instance Use = M()"
    ].join("\n"), "say442-module-record-match-binders");

    expectValid(compiled);
    const evaluated = evaluateCompiled(compiled);
    expect(evaluated.errors).toEqual([]);
    expect(moduleLocalScalarValue(compiled, evaluated, "Use", "boundResult")).toMatchObject({
      status: "ok",
      value: { kind: "number", value: 12 }
    });
    expect(moduleLocalScalarValue(compiled, evaluated, "Use", "absentResult")).toMatchObject({
      status: "ok",
      value: { kind: "number", value: 3 }
    });
    expect(moduleLocalScalarValue(compiled, evaluated, "Use", "lazyResult")).toMatchObject({
      status: "ok",
      value: { kind: "number", value: 11 }
    });
  });

  it("keeps Module record optional-match results invariant under Module renaming and unrelated declarations", () => {
    const sourceFor = (moduleName: string, includeUnrelatedDeclarations: boolean) => [
      "nui 1",
      "record R(x: number)",
      ...(includeUnrelatedDeclarations ? ["const unrelatedRoot: number = 99"] : []),
      `module ${moduleName}() {`,
      ...(includeUnrelatedDeclarations ? ["  const unrelatedLocal: number = 101"] : []),
      "  const a: number? = 7",
      "  const chosen: R = match a { none => R(x: 3) some unused => R(x: 7) }",
      "  const result: number = chosen.x",
      "}",
      `instance Use = ${moduleName}()`
    ].join("\n");

    for (const [moduleName, includeUnrelatedDeclarations] of [["M", false], ["Renamed", false], ["Renamed", true]] as const) {
      const compiled = compileWithIds(sourceFor(moduleName, includeUnrelatedDeclarations), `say442-module-invariance-${moduleName}-${includeUnrelatedDeclarations}`);
      expectValid(compiled);
      const evaluated = evaluateCompiled(compiled);
      expect(evaluated.errors).toEqual([]);
      expect(moduleLocalScalarValue(compiled, evaluated, "Use", "result")).toMatchObject({
        status: "ok",
        value: { kind: "number", value: 7 }
      });
    }
  });

  it("isolates projected Module record-match fields across instances", () => {
    const compiled = compileWithIds([
      "nui 1",
      "record R(x: number)",
      "module M(seed: number?) {",
      "  const chosen: R = match seed { none => R(x: 3) some value => R(x: value) }",
      "  const result: number = chosen.x",
      "}",
      "instance Present = M(seed: 7)",
      "instance Absent = M(seed: none)"
    ].join("\n"), "say442-module-record-match-instance-isolation");

    expectValid(compiled);
    const evaluated = evaluateCompiled(compiled);
    expect(evaluated.errors).toEqual([]);
    expect(moduleLocalScalarValue(compiled, evaluated, "Present", "result")).toMatchObject({
      status: "ok",
      value: { kind: "number", value: 7 }
    });
    expect(moduleLocalScalarValue(compiled, evaluated, "Absent", "result")).toMatchObject({
      status: "ok",
      value: { kind: "number", value: 3 }
    });

    const definition = compiled.moduleSemanticAnalysis!.definitions.find((candidate) => candidate.name === "M")!;
    const recordValue = definition.recordValues.find((candidate) => candidate.value.name === "chosen")!;
    const field = recordValue.fieldExpressions.find((candidate) => candidate.field.fieldIndex === 0)!;
    const instanceFieldBindingIds = compiled.moduleSemanticAnalysis!.instances
      .filter((candidate) => candidate.name === "Present" || candidate.name === "Absent")
      .map((instance) => moduleRecordScalarBindingIdFor([instance.statementId], recordValue.value.statementId, field.field));
    expect(new Set(instanceFieldBindingIds).size).toBe(2);
    for (const bindingId of instanceFieldBindingIds) {
      expect(compiled.bindingVersions?.versions.find((candidate) => candidate.bindingId === bindingId)?.initializer?.type).toEqual({ kind: "number" });
    }
  });

  it("evaluates root record if and match fields through the shared scalar runtime", () => {
    const compiled = compileWithIds([
      "nui 1",
      "record Pair(x: number, label: string)",
      "const flag: boolean = false",
      "const side: choice(left, right) = @right",
      'const fallback: Pair = Pair(x: 2, label: "fallback")',
      'const selectedIf: Pair = if (flag) { Pair(x: 10, label: "if-left") } else { fallback }',
      'const selectedMatch: Pair = match side { @left => Pair(x: 20, label: "match-left") @right => fallback }',
      "const ifValue: number = selectedIf.x",
      "const matchValue: number = selectedMatch.x",
      "point IfResult = coordinate(x: ifValue, y: 0)",
      "point MatchResult = coordinate(x: matchValue, y: 0)"
    ].join("\n"), "say301-root-record-control-flow");

    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(elementNamed(compiled, "IfResult").id)).toMatchObject({ kind: "point", x: 2, y: 0 });
    expect(result.computedGeometry.get(elementNamed(compiled, "MatchResult").id)).toMatchObject({ kind: "point", x: 2, y: 0 });
  });

  it.each([
    ["present", 'const maybe: Pair? = present', "present", 7],
    ["none", "const maybe: Pair? = none", "fallback", 11]
  ] as const)("coalesces a %s optional nominal record through the shared collection runtime", (_caseName, maybeInitializer, expectedLabel, expectedX) => {
    const compiled = compileWithIds([
      "nui 1",
      "record Pair(x: number, label: string)",
      'const present: Pair = Pair(x: 7, label: "present")',
      'const fallback: Pair = Pair(x: 11, label: "fallback")',
      maybeInitializer,
      "const resolved: Pair = maybe ?? fallback",
      "const resolvedX: number = resolved.x",
      "const resolvedLabel: string = resolved.label"
    ].join("\n"), "optional-record-coalesce");
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const resolvedX = compiled.bindingAnalysis!.catalog.bindings.find((binding) => binding.kind === "typed" && binding.name === "resolvedX");
    const resolvedLabel = compiled.bindingAnalysis!.catalog.bindings.find((binding) => binding.kind === "typed" && binding.name === "resolvedLabel");
    expect(resolvedX).toBeDefined();
    expect(resolvedLabel).toBeDefined();
    expect(result.computedScalarBindings?.get(resolvedX!.id)).toMatchObject({ status: "ok", value: { kind: "number", value: expectedX } });
    expect(result.computedScalarBindings?.get(resolvedLabel!.id)).toMatchObject({ status: "ok", value: { kind: "string", value: expectedLabel } });
  });

  it.each([
    ["present", "const maybe: point? = left", 1, 2, 30, 40],
    ["none", "const maybe: point? = none", 10, 20, 30, 40]
  ] as const)("coalesces a %s optional geometry value lazily", (_caseName, maybeInitializer, startX, startY, endX, endY) => {
    const compiled = compileWithIds([
      "nui 1",
      "point left = coordinate(x: 1, y: 2)",
      "point leftEnd = coordinate(x: 3, y: 4)",
      "point fallback = coordinate(x: 10, y: 20)",
      "point fallbackEnd = coordinate(x: 30, y: 40)",
      maybeInitializer,
      "const fallbackValue: point = fallback",
      "const resolved: point = maybe ?? fallbackValue",
      "line selected = segment(start: resolved, end: fallbackEnd)"
    ].join("\n"), "optional-geometry-coalesce");
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(elementNamed(compiled, "selected").id)).toMatchObject({
      kind: "line",
      start: { x: startX, y: startY },
      end: { x: endX, y: endY }
    });
  });

  it.each([
    ["present", "const maybe: point[]? = [left, leftEnd]", 1, 2, 3, 4],
    ["none", "const maybe: point[]? = none", 10, 20, 30, 40]
  ] as const)("coalesces a %s optional geometry collection lazily", (_caseName, maybeInitializer, startX, startY, endX, endY) => {
    const compiled = compileWithIds([
      "nui 1",
      "point left = coordinate(x: 1, y: 2)",
      "point leftEnd = coordinate(x: 3, y: 4)",
      "point fallback = coordinate(x: 10, y: 20)",
      "point fallbackEnd = coordinate(x: 30, y: 40)",
      maybeInitializer,
      "const fallbackValue: point[] = [fallback, fallbackEnd]",
      "const resolved: point[] = maybe ?? fallbackValue",
      "line selected = segment(start: resolved[0], end: resolved[1])"
    ].join("\n"), "optional-geometry-collection-coalesce");
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(elementNamed(compiled, "selected").id)).toMatchObject({
      kind: "line",
      start: { x: startX, y: startY },
      end: { x: endX, y: endY }
    });
  });

  it.each([
    ["present", "const maybe: number[]? = [1, 2]", 1],
    ["none", "const maybe: number[]? = none", 10]
  ] as const)("coalesces a %s optional scalar collection lazily", (_caseName, maybeInitializer, expected) => {
    const compiled = compileWithIds([
      "nui 1",
      maybeInitializer,
      "const fallback: number[] = [10, 20]",
      "const resolved: number[] = maybe ?? fallback",
      "const first: number = resolved[0]"
    ].join("\n"), "optional-scalar-collection-coalesce");
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const first = compiled.bindingAnalysis!.catalog.bindings.find((binding) => binding.kind === "typed" && binding.name === "first");
    expect(first).toBeDefined();
    expect(result.computedScalarBindings?.get(first!.id)).toMatchObject({ status: "ok", value: { kind: "number", value: expected } });
  });

  it("evaluates optional nominal-record if and match results lazily", () => {
    const compiled = compileWithIds([
      "nui 1",
      "record Pair(x: number, label: string)",
      "const flag: boolean = false",
      'const note: string? = "present"',
      'const fallback: Pair = Pair(x: 9, label: "fallback")',
      'const fromIf: Pair? = if (flag) { Pair(x: 1, label: "if") }',
      'const fromMatch: Pair? = match note { none => none some value => fallback }',
      "const resolvedIf: Pair = fromIf ?? fallback",
      "const resolvedMatch: Pair = fromMatch ?? fallback",
      "const ifX: number = resolvedIf.x",
      "const matchX: number = resolvedMatch.x"
    ].join("\n"), "optional-record-if-match");
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const valueFor = (name: string) => {
      const binding = compiled.bindingAnalysis?.catalog.bindings.find((candidate) => candidate.kind === "typed" && candidate.name === name);
      return binding ? result.computedScalarBindings?.get(binding.id) : undefined;
    };
    expect(valueFor("ifX")).toMatchObject({ status: "ok", value: { kind: "number", value: 9 } });
    expect(valueFor("matchX")).toMatchObject({ status: "ok", value: { kind: "number", value: 9 } });
  });

  it("evaluates optional scalar-collection if and match results lazily", () => {
    const compiled = compileWithIds([
      "nui 1",
      "const flag: boolean = false",
      'const note: string? = "present"',
      "const fallback: number[] = [9, 10]",
      "const fromIf: number[]? = if (flag) { [1, 2] }",
      "const fromMatch: number[]? = match note { none => none some value => [3, 4] }",
      "const resolvedIf: number[] = fromIf ?? fallback",
      "const resolvedMatch: number[] = fromMatch ?? fallback",
      "const ifFirst: number = resolvedIf[0]",
      "const matchFirst: number = resolvedMatch[0]"
    ].join("\n"), "optional-collection-if-match");
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const valueFor = (name: string) => {
      const binding = compiled.bindingAnalysis?.catalog.bindings.find((candidate) => candidate.kind === "typed" && candidate.name === name);
      return binding ? result.computedScalarBindings?.get(binding.id) : undefined;
    };
    expect(valueFor("ifFirst")).toMatchObject({ status: "ok", value: { kind: "number", value: 9 } });
    expect(valueFor("matchFirst")).toMatchObject({ status: "ok", value: { kind: "number", value: 3 } });
  });

  it("preserves optional collection match binders in Module collection lowering", () => {
    const compiled = compileAuthored([
      "nui 1",
      "module M(note: number?) {",
      "  const picked: number[]? = match note { none => none some value => if (value > 0) { [value] } else { [0] } }",
      "  const resolved: number[] = picked ?? [0]",
      "  const selected: number = resolved[0]",
      "  export { selected: selected }",
      "}",
      "instance Some = M(note: 7)",
      "instance None = M(note: none)",
      "const someResult: number = Some.selected",
      "const noneResult: number = None.selected"
    ].join("\n"), "optional-module-collection-match-binder");
    expectValid(compiled);

    const matches = compiled.scalarProgram?.collectionValues?.filter((value) => value.kind === "match") ?? [];
    expect(matches).toHaveLength(2);
    for (const match of matches) {
      expect(match.arms.find((arm) => arm.label === "some")).toMatchObject({
        binderId: expect.stringContaining("module-collection-binder:"),
        binderType: { kind: "number" }
      });
    }

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const scalarValue = (name: string) => {
      const binding = compiled.bindingAnalysis?.catalog.bindings.find((candidate) => candidate.kind === "typed" && candidate.name === name);
      return binding ? result.computedScalarBindings?.get(binding.id) : undefined;
    };
    expect(scalarValue("someResult")).toMatchObject({ status: "ok", value: { kind: "number", value: 7 } });
    expect(scalarValue("noneResult")).toMatchObject({ status: "ok", value: { kind: "number", value: 0 } });
  });

  it("uses optional Module collection binders as required collections", () => {
    const compiled = compileAuthored([
      "nui 1",
      "module M(optional: number[]?) {",
      "  const alias: number[]? = optional",
      "  const length: number = match alias { none => 0 some values => values.length }",
      "  const first: number = match optional { none => 0 some items => items[0] }",
      "  const copied: number[] = match alias { none => [3] some collection => collection }",
      "  const result: number = length + first + copied[0]",
      "  export { result: result }",
      "}",
      "instance Present = M(optional: [7, 8])",
      "instance Absent = M(optional: none)",
      "const presentResult: number = Present.result",
      "const absentResult: number = Absent.result"
    ].join("\n"), "optional-module-collection-match-binder-value");
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const scalarValue = (name: string) => {
      const binding = compiled.bindingAnalysis?.catalog.bindings.find((candidate) => candidate.kind === "typed" && candidate.name === name);
      return binding ? result.computedScalarBindings?.get(binding.id) : undefined;
    };
    expect(scalarValue("presentResult")).toMatchObject({ status: "ok", value: { kind: "number", value: 16 } });
    expect(scalarValue("absentResult")).toMatchObject({ status: "ok", value: { kind: "number", value: 3 } });
  });

  it("matches optional Module geometry collection parameters with required binders", () => {
    const compiled = compileAuthored([
      "nui 1",
      "module M(optional: point[]?) {",
      "  const binderLength: number = match optional { none => 0 some items => items.length }",
      "  const result: number = binderLength",
      "  export { result: result }",
      "}",
      "instance Present = M(optional: [(1, 2), (3, 4)])",
      "instance Absent = M(optional: none)",
      "const presentResult: number = Present.result",
      "const absentResult: number = Absent.result"
    ].join("\n"), "optional-module-geometry-collection-match-binder");
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const scalarValue = (name: string) => {
      const binding = compiled.bindingAnalysis?.catalog.bindings.find((candidate) => candidate.kind === "typed" && candidate.name === name);
      return binding ? result.computedScalarBindings?.get(binding.id) : undefined;
    };
    expect(scalarValue("presentResult")).toMatchObject({ status: "ok", value: { kind: "number", value: 2 } });
    expect(scalarValue("absentResult")).toMatchObject({ status: "ok", value: { kind: "number", value: 0 } });
  });

  it.each([
    [
      "geometry",
      [
        "nui 1",
        "point pointValue = coordinate(x: 1, y: 2)",
        "line lineValue = segment(start: pointValue, end: pointValue)",
        "const maybe: point? = pointValue",
        "const bad: point = maybe ?? lineValue"
      ].join("\n"),
      "module-geometry-type-mismatch"
    ],
    [
      "collection",
      [
        "nui 1",
        "point pointValue = coordinate(x: 1, y: 2)",
        "line lineValue = segment(start: pointValue, end: pointValue)",
        "const points: point[] = [pointValue]",
        "const lines: line[] = [lineValue]",
        "const maybe: point[]? = points",
        "const bad: point[] = maybe ?? lines"
      ].join("\n"),
      "geometry-array-assignability-mismatch"
    ],
    [
      "record",
      [
        "nui 1",
        "record Pair(x: number)",
        "record Other(x: number)",
        "const pair: Pair = Pair(x: 1)",
        "const other: Other = Other(x: 2)",
        "const maybe: Pair? = pair",
        "const bad: Pair = maybe ?? other"
      ].join("\n"),
      "coalesce-type-mismatch"
    ]
  ] as const)("rejects %s coalescing RHS values with the wrong immutable type", (_family, source, code) => {
    const compiled = compileWithIds(source, "optional-coalesce-invalid");
    expect(compiled.diagnostics.some((diagnostic) => diagnostic.code === code)).toBe(true);
    expect(compiled.document).toBeNull();
  });

  it("statically analyzes an unselected record branch without evaluating it", () => {
    const compiled = compileWithIds([
      "nui 1",
      "record Pair(x: number)",
      "module Example(flag: boolean) {",
      "  const local: Pair = if (flag) { Pair(x: 10) } else { Pair(x: 1 / 0) }",
      "  const value: number = local.x",
      "  point Result = coordinate(x: value, y: 0)",
      "}",
      "instance A = Example(flag: true)"
    ].join("\n"), "say301-record-unselected");

    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(elementNamed(compiled, "Result").id)).toMatchObject({ kind: "point", x: 10, y: 0 });
  });

  it("keeps optional record slots absent and lowers nested/exported record fields to scalars", () => {
    const source = [
      "nui 1",
      "record Pair(x: number)",
      "module Source() {",
      "  const output: Pair = Pair(x: 7)",
      "  export { output: output }",
      "}",
      "module Inner(input: Pair) {",
      "  const output: Pair = input",
      "  export { output: output }",
      "}",
      "module Consumer(settings: Pair?) {",
      "  const selected: Pair = settings ?? Pair(x: 0)",
      "  const x: number = selected.x",
      "  point OptionalResult = coordinate(x: x, y: 0)",
      "}",
      "module Parent(input: Pair) {",
      "  instance child = Inner(input: input)",
      "  const x: number = child.output.x",
      "  point NestedResult = coordinate(x: x, y: 0)",
      "}",
      "instance SourceInstance = Source()",
      "instance Absent = Consumer()",
      "instance Present = Consumer(settings: Pair(x: 8))",
      "instance Nested = Parent(input: SourceInstance.output)",
      "const exported: number = SourceInstance.output.x",
      "point RootResult = coordinate(x: exported, y: 0)"
    ].join("\n");
    const compiled = compileWithIds(source, "task6", true);
    const old = compileWithIds(source.replace("input: SourceInstance.output", "input: SourceInstance::output"), "record-export-legacy", true);
    expect(old.document).toBeNull();
    expectValid(compiled);

    const settingsFields = compiled.bindingAnalysis!.catalog.bindings.filter((binding) =>
      binding.kind === "typed" && binding.name === "settings.x"
    );
    expect(settingsFields).toHaveLength(1);
    const rootInitializer = compiled.scalarProgram!.statements.find((statement) =>
      statement.bindingId === compiled.bindingAnalysis!.catalog.bindings.find((binding) => binding.kind === "typed" && binding.name === "exported")?.id
    )?.declaration.initializer;
    expect(rootInitializer).toMatchObject({ kind: "reference", bindingId: expect.stringContaining("module-record-binding") });

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const points = compiled.document!.elements.filter((element) => ["OptionalResult", "NestedResult", "RootResult"].includes(element.name));
    expect(points.map((element) => result.computedGeometry.get(element.id))).toEqual([
      expect.objectContaining({ kind: "point", x: 0, y: 0 }),
      expect.objectContaining({ kind: "point", x: 8, y: 0 }),
      expect.objectContaining({ kind: "point", x: 7, y: 0 }),
      expect.objectContaining({ kind: "point", x: 7, y: 0 })
    ]);
  });

  it("resolves optional scalar parameters in record values per instance", () => {
    const compiled = compileWithIds([
      "nui 1",
      "record Pair(x: number)",
      "module Choose(value: number?) {",
      "  const selected: Pair = Pair(x: value ?? 0)",
      "  const x: number = selected.x",
      "  point Result = coordinate(x: x, y: 0)",
      "}",
      "instance Absent = Choose()",
      "instance Present = Choose(value: 4)",
      "instance Zero = Choose(value: 0)"
    ].join("\n"), "say301-record-optional-scalar-if");

    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(compiled.document!.elements.filter((element) => element.name === "Result").map((element) =>
      result.computedGeometry.get(element.id)
    )).toEqual([
      expect.objectContaining({ kind: "point", x: 0, y: 0 }),
      expect.objectContaining({ kind: "point", x: 4, y: 0 }),
      expect.objectContaining({ kind: "point", x: 0, y: 0 })
    ]);
  });

  it("narrows an optional record parameter used as a whole-record value-if branch per instance", () => {
    const compiled = compileWithIds([
      "nui 1",
      "record Pair(x: number)",
      "module Choose(input: Pair?) {",
      "  const selected: Pair = input ?? Pair(x: 0)",
      "  const x: number = selected.x",
      "  point Result = coordinate(x: x, y: 0)",
      "}",
      "instance Absent = Choose()",
      "instance Present = Choose(input: Pair(x: 7))"
    ].join("\n"), "say301-record-optional-record-if");

    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(compiled.document!.elements.filter((element) => element.name === "Result").map((element) =>
      result.computedGeometry.get(element.id)
    )).toEqual([
      expect.objectContaining({ kind: "point", x: 0, y: 0 }),
      expect.objectContaining({ kind: "point", x: 7, y: 0 })
    ]);
  });

  it("reuses Module record export field backing for an ordinary whole-record alias", () => {
    const compiled = compileWithIds([
      "nui 1",
      "record Pair(x: number)",
      "module Provider() {",
      "  const output: Pair = Pair(x: 7)",
      "  export { output: output }",
      "}",
      "instance Source = Provider()",
      "const copied: Pair = Source.output",
      "const copiedX: number = copied.x",
      "point Result = coordinate(x: copiedX, y: 0)"
    ].join("\n"), "record-authored-alias", true);
    expectValid(compiled);

    const sourceInstance = compiled.moduleSemanticAnalysis!.instances.find((instance) => instance.name === "Source")!;
    const definition = compiled.moduleSemanticAnalysis!.definitionsByStatementId.get(sourceInstance.callee!.definitionStatementId)!;
    const exported = definition.exports.find((entry) => entry.kind === "record" && entry.name === "output");
    if (!exported || exported.kind !== "record") throw new Error("missing record export");
    const field = exported.definition.fields[0]!;
    const expectedBindingId = moduleRecordExportFieldBindingIdFor({
      moduleSemanticAnalysis: compiled.moduleSemanticAnalysis!,
      sourceNamespace: compiled.sourceLexicalNamespace!,
      instanceStatementId: sourceInstance.statementId,
      exportName: exported.name,
      exportedStatementId: exported.exportedStatementId,
      field: field.identity
    });
    expect(expectedBindingId).toBeDefined();

    const copiedX = compiled.bindingAnalysis!.catalog.bindings.find((binding) =>
      binding.kind === "typed" && binding.name === "copiedX"
    );
    expect(copiedX).toBeDefined();
    if (!copiedX || !expectedBindingId) return;
    const copiedInitializer = compiled.scalarProgram!.statements.find((statement) => statement.bindingId === copiedX.id);
    expect(copiedInitializer?.declaration.initializer).toMatchObject({ kind: "reference", bindingId: expectedBindingId });
    expect(compiled.bindingAnalysis!.catalog.bindings.filter((binding) => binding.kind === "typed" && binding.id === expectedBindingId)).toHaveLength(1);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedScalarBindings?.get(copiedX.id)).toMatchObject({ status: "ok", value: { kind: "number", value: 7 } });
  });

  it.each(["Source.output", "Source.missing", "Source?.output", "Source::output", "Source#output"])(
    "rejects an unproven authored whole-record alias %s even when it has no consumers", (initializer) => {
      const compiled = compileWithIds([
        "nui 1",
        "record Pair(x: number)",
        "record Other(x: number)",
        "module Provider() {",
        "  const output: Other = Other(x: 7)",
        "  export { output: output }",
        "}",
        "instance Source = Provider()",
        `const copied: Pair = ${initializer}`
      ].join("\n"), "record-alias-invalid", true);
      expect(compiled.diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({ severity: "error", line: 9 })]));
      expect(compiled.sourceSemanticAnalysis?.rootRecordValuesByStatementId.has("record-alias-invalid:8")).not.toBe(true);
    }
  );

  it("does not accept a nominally incompatible Module record export as an ordinary alias", () => {
    const compiled = compileWithIds([
      "nui 1",
      "record Pair(x: number)",
      "record Other(x: number)",
      "module Provider() {",
      "  const output: Other = Other(x: 7)",
      "  export { output: output }",
      "}",
      "instance Source = Provider()",
      "const copied: Pair = Source.output",
      "const copiedX: number = copied.x"
    ].join("\n"));
    expect(compiled.diagnostics.some((diagnostic) => diagnostic.code === "record-field-unavailable")).toBe(true);

    const copiedX = compiled.bindingAnalysis?.catalog.bindings.find((binding) =>
      binding.kind === "typed" && binding.name === "copiedX"
    );
    expect(copiedX).toBeDefined();
    if (!copiedX) return;
    const copiedInitializer = compiled.scalarProgram?.statements.find((statement) => statement.bindingId === copiedX.id);
    expect(copiedInitializer?.declaration.initializer).toMatchObject({ kind: "reference", bindingId: null });
    expect(compiled.bindingAnalysis?.catalog.bindings.some((binding) =>
      binding.kind === "typed" && binding.name === "copied.x"
    )).toBe(false);
  });

  it("lowers module-local and child-module geometry exports through the same builtin target", () => {
    const compiled = compileAuthored([
      "nui 1",
      "module Child() {",
      "  point P = coordinate(x: 3, y: 4)",
      "  line L = segment(start: (0, 0), end: (1, 0))",
      "  export { P: P, L: L }",
      "}",
      "module Parent() {",
      "  point Origin = coordinate(x: 0, y: 0)",
      "  point P = coordinate(x: 3, y: 4)",
      "  line LocalLine = segment(start: (0, 0), end: (0, 1))",
      "  instance Kid = Child()",
      "  const localDistance: number = distance(Origin, P)",
      "  const childDistance: number = distance(Kid.P, Origin)",
      "  const childLineDistance: number = lineDistance(P, Kid.L)",
      "  const childLineAngle: number = lineAngle(LocalLine#start, Kid.L#end)",
      "}",
      "instance Use = Parent()"
    ].join("\n"));
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const valueFor = (name: string) => {
      const bindings = compiled.bindingAnalysis!.catalog.bindings.filter((candidate) => candidate.kind === "typed" && candidate.name === name);
      return bindings.map((binding) => result.computedScalarBindings?.get(binding.id));
    };
    expect(valueFor("localDistance")).toEqual([expect.objectContaining({ status: "ok", value: { kind: "number", value: 5 } })]);
    expect(valueFor("childDistance")).toEqual([expect.objectContaining({ status: "ok", value: { kind: "number", value: 5 } })]);
    expect(valueFor("childLineDistance")).toEqual([expect.objectContaining({ status: "ok", value: { kind: "number", value: 4 } })]);
    expect(valueFor("childLineAngle")).toEqual([expect.objectContaining({ status: "ok", value: { kind: "number", value: 90 } })]);
  });

  it("types an early Module-qualified literal collection endpoint as a numeric lineAngle", () => {
    const compiled = compileAuthored([
      "nui 1",
      "const result: number = lineAngle(Use.out[1]#start, Axis#end)",
      "line Axis = segment(start: (30, 30), end: (40, 30))",
      "line Diagonal = segment(start: (0, 0), end: (10, 10))",
      "const Paths: path[] = [Axis, Diagonal]",
      "const selected: number = 1",
      "module Forward(paths: path[]) {",
      "  const out: path[] = paths",
      "  export { out: out }",
      "}",
      "instance Use = Forward(paths: Paths)"
    ].join("\n"));
    expectValid(compiled);

    const resultBinding = compiled.bindingAnalysis!.catalog.bindings.find(
      (binding) => binding.kind === "typed" && binding.name === "result"
    );
    const instance = compiled.moduleSemanticAnalysis!.instances.find((candidate) => candidate.name === "Use");
    if (!resultBinding || resultBinding.kind !== "typed" || !instance) throw new Error("missing compiled result or Module instance");
    const initializer = compiled.scalarProgram!.statements.find((statement) => statement.bindingId === resultBinding.id)?.declaration.initializer;
    expect(initializer).toMatchObject({
      kind: "call",
      name: "lineAngle",
      type: { kind: "number" },
      args: [
        {
          kind: "geometryEndpoint",
          endpointKey: "start",
          target: {
            kind: "geometryCollectionIndex",
            statementId: JSON.stringify(["module-array-export", instance.statementId, "out"]),
            collectionValueId: JSON.stringify(["module-array-export", instance.statementId, "out"]),
            collectionLength: null,
            index: { kind: "numberLiteral", value: 1, type: { kind: "number" } }
          }
        },
        { kind: "geometryEndpoint", endpointKey: "end" }
      ]
    });
  });

  it("publishes one instance-local scalar export binding for each module call", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module Child(input: number) {",
      "  const twice: number = input * 2",
      "  const value: number = twice + 1",
      "  export { value: value }",
      "}",
      "module Consumer(seed: number) {",
      "  instance child = Child(input: seed)",
      "  const exported: number = child.value",
      "  point Result = coordinate(x: exported, y: 0)",
      "}",
      "instance A = Consumer(seed: 10)",
      "instance B = Consumer(seed: 20)"
    ].join("\n"), "task6", true);
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(compiled.document!.elements.filter((element) => element.name === "Result").map((element) =>
      result.computedGeometry.get(element.id)
    )).toEqual([
      expect.objectContaining({ kind: "point", x: 21, y: 0 }),
      expect.objectContaining({ kind: "point", x: 41, y: 0 })
    ]);

    const exported = compiled.moduleSemanticAnalysis!.definitions.find((definition) => definition.name === "Consumer")!.localScalars
      .find((local) => local.name === "exported");
    expect(exported?.initializer?.references[0]).toMatchObject({
      name: "child.value",
      resolution: "resolved",
      target: {
        kind: "deferredModuleScalarExport",
        exportName: "value",
        declaredType: { kind: "number" }
      }
    });
  });

  it("resolves a qualified Module scalar export directly in numeric geometry inputs", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module M() {",
      "  const value: number = 2",
      "  export { value: value }",
      "}",
      "instance I = M()",
      "point Use = coordinate(x: I.value, y: 0)",
      "const alias: number = I.value",
      "point ViaAlias = coordinate(x: alias, y: 0)",
      "const ordinary: number = 7",
      "point Ordinary = coordinate(x: ordinary, y: 0)"
    ].join("\n"), "say430-direct-qualified-numeric-input", true);
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(elementNamed(compiled, "Use").id)).toMatchObject({ kind: "point", x: 2, y: 0 });
    expect(result.computedGeometry.get(elementNamed(compiled, "ViaAlias").id)).toMatchObject({ kind: "point", x: 2, y: 0 });
    expect(result.computedGeometry.get(elementNamed(compiled, "Ordinary").id)).toMatchObject({ kind: "point", x: 7, y: 0 });
  });

  it("keeps direct qualified numeric geometry references isolated per Module instance", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module M(amount: number) {",
      "  const value: number = amount",
      "  export { value: value }",
      "}",
      "instance I = M(amount: 2)",
      "instance J = M(amount: 5)",
      "point Origin = coordinate(x: 0, y: 0)",
      "point FromI = coordinate(x: I.value, y: 0)",
      "point FromJ = coordinate(x: J.value, y: 0)",
      "point Shifted = offset(from: Origin, dx: I.value, dy: J.value)"
    ].join("\n"), "say430-instance-isolation-numeric-inputs", true);
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(elementNamed(compiled, "FromI").id)).toMatchObject({ kind: "point", x: 2, y: 0 });
    expect(result.computedGeometry.get(elementNamed(compiled, "FromJ").id)).toMatchObject({ kind: "point", x: 5, y: 0 });
    expect(result.computedGeometry.get(elementNamed(compiled, "Shifted").id)).toMatchObject({ kind: "point", x: 2, y: 5 });

    const exportBindingIdFor = (instanceName: string) => {
      const instance = compiled.moduleSemanticAnalysis!.instances.find((candidate) => candidate.name === instanceName);
      if (!instance?.callee) throw new Error(`missing Module instance ${instanceName}`);
      const definition = compiled.moduleSemanticAnalysis!.definitionsByStatementId.get(instance.callee.definitionStatementId);
      const exported = definition?.localScalars.find((candidate) => candidate.name === "value");
      if (!definition || !exported) throw new Error(`missing canonical scalar export for ${instanceName}`);
      return moduleScalarBindingIdFor([instance.statementId], definition.statementId, exported.statementId);
    };
    const bindings = compiled.materializedNumericBindings ?? [];
    for (const [consumer, parameterKey, instance] of [
      ["FromI", "x", "I"], ["FromJ", "x", "J"], ["Shifted", "dx", "I"], ["Shifted", "dy", "J"]
    ] as const) {
      const element = elementNamed(compiled, consumer);
      const binding = bindings.find(entry => entry.elementId === element.id && entry.binding.parameterKey === parameterKey)?.binding;
      const expectedId = exportBindingIdFor(instance);
      expect(binding?.references.map(reference => reference.bindingId), `${consumer}.${parameterKey}`).toEqual([expectedId]);
      expect(binding?.typedExpression).toMatchObject({ kind: "reference", bindingId: expectedId });
    }
  });

  it("reports invalid qualified numeric geometry references through source namespace diagnostics", () => {
    const source = [
      "nui 1",
      "module M() {",
      "  const privateValue: number = 3",
      "  const value: number = 2",
      "  export { value: value }",
      "}",
      "instance I = M()",
      "point Private = coordinate(x: I.privateValue, y: 0)",
      "point Missing = coordinate(x: I.doesNotExist, y: 0)"
    ].join("\n");
    const compiled = compileWithIds(source, "say430-invalid-qualified-numeric-inputs");

    expect(compiled.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "module-private-member", severity: "error", line: 8 }),
      expect.objectContaining({ code: "module-undefined-export", severity: "error", line: 9 })
    ]));
    for (const [code, text] of [["module-private-member", "privateValue"], ["module-undefined-export", "doesNotExist"]]) {
      const spans = compiled.diagnostics.find(diagnostic => diagnostic.code === code)?.physicalSpan?.segments;
      expect(spans?.map(({ from, to }) => source.slice(from, to))).toEqual([text]);
    }
    expect(compiled.diagnostics.some((diagnostic) => diagnostic.message.includes("recordScalarLowering: no resolution supplied"))).toBe(false);
  });

  it("resolves an exported scalar from a module instance in a root scalar initializer", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module M(input: number) {",
      "  const result: number = input * 2",
      "  export { result: result }",
      "}",
      "instance A = M(input: 10)",
      "instance B = M(input: 20)",
      "const valueA: number = A.result",
      "const valueB: number = B.result",
      "point ResultA = coordinate(x: valueA, y: 0)",
      "point ResultB = coordinate(x: valueB, y: 0)"
    ].join("\n"), "task6", true);
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(elementNamed(compiled, "ResultA").id)).toMatchObject({ kind: "point", x: 20, y: 0 });
    expect(result.computedGeometry.get(elementNamed(compiled, "ResultB").id)).toMatchObject({ kind: "point", x: 40, y: 0 });
  });

  it("schedules a scalar-only forward nested Module export before its enclosing export", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module Inner() {",
      "  const Value: number = 20",
      "  export { Value: Value }",
      "}",
      "module Outer() {",
      "  const Forwarded: number = Nested.Value",
      "  instance Nested = Inner()",
      "  export { Forwarded: Forwarded }",
      "}",
      "instance Root = Outer()",
      "const Got: number = Root.Forwarded"
    ].join("\n"), "say465-scalar-forward-nested-export", true);
    expectValid(compiled);

    const gotBinding = compiled.bindingAnalysis!.catalog.bindings.find((binding) => binding.name === "Got")!;
    const versionForBinding = (bindingId: string) => compiled.bindingVersions!.versions.find(
      (version) => version.bindingId === bindingId
    )!;
    const gotVersion = versionForBinding(gotBinding.id);
    if (gotVersion.initializer?.kind !== "reference" || !gotVersion.initializer.bindingId) {
      throw new Error("expected Got to reference the enclosing Module export");
    }
    const outerVersion = versionForBinding(gotVersion.initializer.bindingId);
    if (outerVersion.initializer?.kind !== "reference" || !outerVersion.initializer.bindingId) {
      throw new Error("expected the enclosing export to reference the nested Module export");
    }
    const childVersion = versionForBinding(outerVersion.initializer.bindingId);
    expect(compiled.typedDependencyGraph?.edges).toContainEqual(expect.objectContaining({
      from: expect.objectContaining({ kind: "binding", id: outerVersion.bindingId }),
      to: expect.objectContaining({ kind: "binding", id: childVersion.bindingId }),
      requiredness: "required"
    }));

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedScalarBindings?.get(gotBinding.id)).toMatchObject({
      status: "ok",
      value: { kind: "number", value: 20 }
    });
    const historyVersionIds = [...(result.computedScalarBindingVersions?.keys() ?? [])];
    expect(historyVersionIds.indexOf(childVersion.id)).toBeGreaterThanOrEqual(0);
    expect(historyVersionIds.indexOf(outerVersion.id)).toBeGreaterThan(historyVersionIds.indexOf(childVersion.id));
  });

  it("resolves a root sibling scalar export when it is used as a module argument", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module Producer(input: number) {",
      "  const value: number = input * 2",
      "  export { value: value }",
      "}",
      "module Consumer(input: number) {",
      "  const result: number = input + 1",
      "  export { result: result }",
      "}",
      "instance A = Producer(input: 10)",
      "instance B = Consumer(input: A.value)",
      "const result: number = B.result",
      "point Result = coordinate(x: result, y: 0)"
    ].join("\n"), "task6", true);
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(elementNamed(compiled, "Result").id)).toMatchObject({ kind: "point", x: 21, y: 0 });
  });

  it("keeps a prior local argument distinct from a public sibling member", () => {
    const compiled = compileWithIds(`nui 1
module Producer() {
  const value: number = 20
  export { value: value }
}
module Consumer(base: number, input: number) {
  const result: number = input + 1
  export { result: result }
}
instance A = Producer()
instance B = Consumer(base: 4, input: A.value + .base)
point Read = coordinate(x: B.result, y: 0)`, "authored-sibling-and-prior-argument", true);
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(elementNamed(compiled, "Read").id)).toMatchObject({ kind: "point", x: 25, y: 0 });
  });

  it("keeps scalar exports usable independently of assigned Layer", () => {
    const compiled = compileWithIds([
      "nui 1",
      "layer hidden",
      "module M(input: number) {",
      "  const value: number = input * 2",
      "  point P = coordinate(x: value, y: 0)",
      "  export { value: value, P: P }",
      "}",
      "instance Default = M(input: 3)",
      "instance Hidden in hidden = M(input: 4)",
      "instance Third = M(input: 5)",
      "const defaultValue: number = Default.value",
      "const hiddenValue: number = Hidden.value",
      "const thirdValue: number = Third.value",
      "point DefaultResult = coordinate(x: defaultValue, y: 0)",
      "point HiddenResult = coordinate(x: hiddenValue, y: 0)",
      "point ThirdResult = coordinate(x: thirdValue, y: 0)"
    ].join("\n"), "task6", true);
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    const bindingValue = (name: string) => {
      const binding = compiled.bindingAnalysis?.catalog.bindings.find((candidate) => candidate.name === name);
      return binding ? result.computedScalarBindings?.get(binding.id) : undefined;
    };
    expect(bindingValue("Default::value")).toMatchObject({ status: "ok", value: { value: 6 } });
    expect(bindingValue("Hidden::value")).toMatchObject({ status: "ok", value: { value: 8 } });
    expect(bindingValue("Third::value")).toMatchObject({ status: "ok", value: { value: 10 } });
    expect(result.computedGeometry.get(elementNamed(compiled, "DefaultResult").id)).toMatchObject({ kind: "point", x: 6 });
    expect(result.computedGeometry.get(elementNamed(compiled, "HiddenResult").id)).toMatchObject({ kind: "point", x: 8 });
    expect(result.computedGeometry.get(elementNamed(compiled, "ThirdResult").id)).toMatchObject({ kind: "point", x: 10 });
    expect(result.errors).toEqual([]);
  });

  it("resolves nested sibling scalar exports per repeated parent instance", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module Producer(input: number) {",
      "  const value: number = input * 2",
      "  export { value: value }",
      "}",
      "module Consumer(input: number) {",
      "  const result: number = input + 1",
      "  export { result: result }",
      "}",
      "module Parent(seed: number) {",
      "  instance a = Producer(input: seed)",
      "  instance b = Consumer(input: a.value)",
      "  const result: number = b.result",
      "  export { result: result }",
      "}",
      "instance A = Parent(seed: 10)",
      "instance B = Parent(seed: 20)",
      "const resultA: number = A.result",
      "const resultB: number = B.result",
      "point ResultA = coordinate(x: resultA, y: 0)",
      "point ResultB = coordinate(x: resultB, y: 0)"
    ].join("\n"), "task6", true);
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(elementNamed(compiled, "ResultA").id)).toMatchObject({ kind: "point", x: 21, y: 0 });
    expect(result.computedGeometry.get(elementNamed(compiled, "ResultB").id)).toMatchObject({ kind: "point", x: 41, y: 0 });
  });

  it("resolves same-named module instances within their own lexical groups", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module Producer(input: number) {",
      "  const value: number = input * 2",
      "  export { value: value }",
      "}",
      "namespace Left {",
      "  instance foo = Producer(input: 10)",
      "  const value: number = foo.value",
      "  point ResultLeft = coordinate(x: value, y: 0)",
      "}",
      "namespace Right {",
      "  instance foo = Producer(input: 20)",
      "  const value: number = foo.value",
      "  point ResultRight = coordinate(x: value, y: 0)",
      "}"
    ].join("\n"), "task6", true);
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(elementNamed(compiled, "ResultLeft").id)).toMatchObject({ kind: "point", x: 20, y: 0 });
    expect(result.computedGeometry.get(elementNamed(compiled, "ResultRight").id)).toMatchObject({ kind: "point", x: 40, y: 0 });
  });

  it("diagnoses private members without publishing them as scalar bindings", () => {
    const sourceLines = [
      "nui 1",
      "module Producer(input: number) {",
      "  const privateValue: number = input * 3",
      "  const value: number = input * 2",
      "  export { value: value }",
      "}",
      "namespace Inside {",
      "  instance localFoo = Producer(input: 10)",
      "  const local: number = localFoo.value",
      "}",
      "const outside: number = localFoo.value",
      "instance foo = Producer(input: 20)",
      "const privateOutside: number = foo.privateValue",
      "const unknownOutside: number = foo.doesNotExist"
    ];
    const source = sourceLines.join("\n");
    const scoped = compileAuthored(source);
    const references = scoped.bindingAnalysis?.initializerReferences.filter((reference) =>
      reference.name === "localFoo.value" || reference.name === "foo.privateValue" || reference.name === "foo.doesNotExist"
    ) ?? [];
    expect(references).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "foo.privateValue", resolution: expect.objectContaining({ kind: "namespace", reason: "private" }) }),
      expect.objectContaining({ name: "foo.doesNotExist", resolution: expect.objectContaining({ kind: "namespace", reason: "incompatible" }) })
    ]));
    expect(scoped.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "module-private-member", line: 13 }),
      expect.objectContaining({ code: "module-undefined-export", line: 14 })
    ]));
    expect(scoped.diagnostics.some(diagnostic => diagnostic.severity === "error" && diagnostic.line === 11)).toBe(true);
    for (const [code, label] of [["module-private-member", "privateValue"], ["module-undefined-export", "doesNotExist"]]) {
      const labels = scoped.diagnostics.filter(item => item.code === code).flatMap(item =>
        item.physicalSpan?.segments.map(span => source.slice(span.from, span.to)) ?? []);
      expect(labels).toContain(label);
    }
    expect(scoped.bindingAnalysis?.catalog.bindings.some((binding) => binding.name === "foo.privateValue")).toBe(false);
    const inScope = compileAuthored(sourceLines.slice(0, 10).join("\n"), "in-scope-member");
    expectValid(inScope);
    const local = inScope.bindingAnalysis!.catalog.bindings.find(binding => binding.name === "local");
    expect(local).toBeDefined();
    expect(evaluateCompiled(inScope).computedScalarBindings?.get(local!.id))
      .toMatchObject({ status: "ok", value: { kind: "number", value: 20 } });

    const unknown = compileAuthored([
      "nui 1",
      "module Producer(input: number) {",
      "  const privateValue: number = input * 3",
      "  const value: number = input * 2",
      "  export { value: value }",
      "}",
      "instance foo = Producer(input: 20)",
      "const unknown: number = foo.doesNotExist"
    ].join("\n"));
    expect(unknown.diagnostics.some((diagnostic) => diagnostic.code === "module-private-member")).toBe(false);
  });

  it("materializes parameter and local numeric bindings independently for repeated instances", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module M(width: number) {",
      "  const doubled: number = width + 1",
      "  point P = coordinate(x: doubled, y: 0)",
      "}",
      "instance A = M(width: 10)",
      "instance B = M(width: 20)"
    ].join("\n"));
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(elementNamed(compiled, "P").id)).toMatchObject({ kind: "point" });
    const points = compiled.document!.elements
      .filter((element) => element.name === "P")
      .map((element) => result.computedGeometry.get(element.id));
    expect(points).toEqual([
      expect.objectContaining({ kind: "point", x: 11, y: 0 }),
      expect.objectContaining({ kind: "point", x: 21, y: 0 })
    ]);

    const moduleBindings = compiled.bindingAnalysis!.catalog.bindings.filter((binding) => binding.id.startsWith("module-binding:"));
    expect(moduleBindings).toHaveLength(4);
    expect(new Set(moduleBindings.map((binding) => binding.id)).size).toBe(4);
  });

  it("uses a default scalar parameter and connects a materialized choice property", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module M(side: choice(right, left) = @left) {",
      "  point A = coordinate(x: 0, y: 0)",
      "  point B = coordinate(x: 10, y: 0)",
      "  line AB = segment(start: A, end: B)",
      "  line Off = offset(sources: [AB], distance: 5, side: side, closed: false, suppressTrimWarnings: false)",
      "}",
      "instance Instance = M()"
    ].join("\n"));
    expectValid(compiled);
    expect(compiled.materializedPropertyBindings).toHaveLength(1);

    const result = evaluateCompiled(compiled);
    const offset = elementNamed(compiled, "Off");
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(offset.id)).toBeDefined();
  });

  it("connects a materialized string property through the text binding runtime", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module M(label: string) {",
      "  text T = label(text: label, anchor: none, size: 3)",
      "}",
      'instance A = M(label: "A")',
      'instance B = M(label: "B")'
    ].join("\n"));
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(compiled.document!.elements.filter((element) => element.name === "T").map((element) =>
      result.computedGeometry.get(element.id)
    )).toEqual([
      expect.objectContaining({ kind: "text", text: "A" }),
      expect.objectContaining({ kind: "text", text: "B" })
    ]);
  });

  it("keeps nested module instances independent across declaration order", () => {
    const source = [
      "nui 1",
      "module Inner(width: number) {",
      "  point P = coordinate(x: width, y: 0)",
      "}",
      "module Outer(width: number) {",
      "  instance Nested = Inner(width: width)",
      "}",
      "instance First = Outer(width: 3)",
      "instance Second = Outer(width: 7)"
    ].join("\n");
    const compiled = compileWithIds(source);
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    const points = compiled.document!.elements.filter((element) => element.name === "P");
    expect(points).toHaveLength(2);
    expect(result.computedGeometry.get(points[0].id)).toMatchObject({ x: 3 });
    expect(result.computedGeometry.get(points[1].id)).toMatchObject({ x: 7 });
    expect(compiled.bindingVersions?.requiresExecutionOrdering).toBe(true);
  });

  it("lowers an outer module local directly into a nested call argument", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module Inner(width: number) {",
      "  point P = coordinate(x: width, y: 0)",
      "}",
      "module Outer(width: number) {",
      "  const local: number = width + 2",
      "  instance Nested = Inner(width: local)",
      "}",
      "instance First = Outer(width: 3)",
      "instance Second = Outer(width: 7)"
    ].join("\n"));
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(compiled.document!.elements.filter((element) => element.name === "P").map((element) =>
      result.computedGeometry.get(element.id)
    )).toEqual([
      expect.objectContaining({ x: 5 }),
      expect.objectContaining({ x: 9 })
    ]);
  });

  it("preserves module binding identities through a reconciled body edit", () => {
    const beforeSource = [
      "nui 1",
      "module M(width: number) {",
      "  const local: number = width + 1",
      "  point P = coordinate(x: local, y: 0)",
      "}",
      "instance Instance = M(width: 10)"
    ].join("\n");
    const before = compileWithIds(beforeSource, "stable");
    expectValid(before);
    const parsed = parseDsl(beforeSource.replace("+ 1", "+ 2"));
    const reconciled = reconcileStatements({
      oldStatements: before.statements,
      oldLines: before.sourceLines,
      oldElementIds: before.statementMap!.elementIdByStatementIndex,
      oldStatementIds: before.statementMap!.statementIdByStatementIndex,
      newStatements: parsed.statements,
      newLines: beforeSource.replace("+ 1", "+ 2").split("\n")
    });
    const after = compileDslDocument(beforeSource.replace("+ 1", "+ 2"), {
      preparsed: parsed,
      assignedStatementIds: reconciled.assignedIds
    });
    expectValid(after);

    const beforeIds = before.bindingAnalysis!.catalog.bindings
      .filter((binding) => binding.id.startsWith("module-binding:"))
      .map((binding) => binding.id);
    const afterIds = after.bindingAnalysis!.catalog.bindings
      .filter((binding) => binding.id.startsWith("module-binding:"))
      .map((binding) => binding.id);
    expect(afterIds).toEqual(beforeIds);
  });

  it("does not leak private module parameters into caller source lookup", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module M(width: number) {",
      "  point P = coordinate(x: width, y: 0)",
      "}",
      "instance A = M(width: 10)",
      "instance B = M(width: 20)",
      "point Q = coordinate(x: width, y: 0)"
    ].join("\n"));
    expect(compiled.diagnostics.some((diagnostic) => diagnostic.code === "numeric-binding-unresolved")).toBe(true);
    expect(compiled.diagnostics.some((diagnostic) => diagnostic.code === "duplicate-binding" && diagnostic.message.includes("module-binding:"))).toBe(false);
    const moduleBindings = compiled.bindingAnalysis?.catalog.bindings.filter((binding) => binding.id.startsWith("module-binding:")) ?? [];
    expect(moduleBindings).toHaveLength(2);
    expect(compiled.bindingAnalysis?.catalog.declarationDuplicateBuckets.flat().some((binding) => binding.id.startsWith("module-binding:"))).toBe(false);
    expect(moduleBindings.every((binding) => binding.resolutionMode === "preResolvedOnly")).toBe(true);
  });

  it("keeps child and sibling module lexical scopes independent", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module M() {",
      "  namespace First {",
      "    const x: number = 1",
      "    const y: number = x",
      "    point P = coordinate(x: y, y: 0)",
      "  }",
      "  namespace Second {",
      "    const x: number = 2",
      "    const y: number = x",
      "    point Q = coordinate(x: y, y: 0)",
      "  }",
      "}",
      "instance A = M()"
    ].join("\n"));
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(elementNamed(compiled, "P").id)).toMatchObject({ x: 1 });
    expect(result.computedGeometry.get(elementNamed(compiled, "Q").id)).toMatchObject({ x: 2 });
  });

  it("evaluates a module conditional value initializer per instance", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module M(enabled: boolean) {",
      "  const value: number = if (enabled) { 2 } else { 1 }",
      "  point P = coordinate(x: value, y: 0)",
      "}",
      "instance A = M(enabled: false)",
      "instance B = M(enabled: true)"
    ].join("\n"));
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(compiled.document!.elements.filter((element) => element.name === "P").map((element) => result.computedGeometry.get(element.id))).toEqual([
      expect.objectContaining({ x: 1 }),
      expect.objectContaining({ x: 2 })
    ]);
  });

  it("runs module forGroup scalar locals per iteration", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module M() {",
      "  for i in range(min: 1, max: 2, step: 1) {",
      "    const local: number = i",
      "    point P = coordinate(x: local, y: 0)",
      "  }",
      "}",
      "instance A = M()"
    ].join("\n"));
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.forGroupGeneratedRows).toHaveLength(2);
    expect([...result.computedGeometry.values()].filter((value) => value.kind === "point").map((value) => value.x)).toEqual([1, 2]);
  });

  it("materializes and evaluates Module scalar and string collection iteration sources", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module M() {",
      "  const items: number[] = [1, 2]",
      "  for item in items {",
      "    const value: number = item",
      "    point Mark = coordinate(x: value, y: 0)",
      "  }",
      '  const words: string[] = ["a", "b"]',
      "  for word in words {",
      '    text Word = label(text: "${word}", anchor: none, size: 3)',
      "  }",
      "}",
      "instance A = M()"
    ].join("\n"), "module-collection-for-group");
    expectValid(compiled);

    const loops = compiled.document!.elements.filter((element) => element.type === "forGroup");
    expect(loops).toHaveLength(2);
    const itemLoop = loops.find((element) => element.type === "forGroup" && element.iterationElementValueType?.kind === "number");
    const wordLoop = loops.find((element) => element.type === "forGroup" && element.iterationElementValueType?.kind === "string");
    expect(itemLoop).toMatchObject({
      iterationSourceValueId: expect.any(String),
      iterationSourceOrder: expect.any(Number),
      iterationElementValueType: { kind: "number" },
      iterationElementType: { kind: "number" }
    });
    expect(wordLoop).toMatchObject({
      iterationSourceValueId: expect.any(String),
      iterationSourceOrder: expect.any(Number),
      iterationElementValueType: { kind: "string" },
      iterationElementType: { kind: "string" }
    });
    const materializedIds = new Set(compiled.scalarProgram?.collectionValues?.map((value) => value.valueId) ?? []);
    for (const loop of [itemLoop, wordLoop]) {
      if (!loop || loop.type !== "forGroup") throw new Error("expected both materialized collection loops");
      expect(materializedIds.has(loop.iterationSourceValueId!)).toBe(true);
      const loopOrder = compiled.scalarExecutionPositionByRuntimeElementId?.get(loop.id);
      expect(loopOrder).toEqual(expect.any(Number));
      expect(loop.iterationSourceOrder).toBeLessThan(loopOrder!);
    }
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const numberRows = result.forGroupGeneratedRows?.filter((row) => row.forGroupId === itemLoop!.id) ?? [];
    expect(numberRows.map((row) => result.computedGeometry.get(row.generatedElementId)))
      .toEqual([expect.objectContaining({ kind: "point", x: 1 }), expect.objectContaining({ kind: "point", x: 2 })]);
    const wordRows = result.forGroupGeneratedRows?.filter((row) => row.forGroupId === wordLoop!.id) ?? [];
    expect(wordRows.map((row) => result.computedGeometry.get(row.generatedElementId)))
      .toEqual([expect.objectContaining({ kind: "text", text: "a" }), expect.objectContaining({ kind: "text", text: "b" })]);
  });

  it("qualifies Module collection identities independently for each instance", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module M(first: number, second: number) {",
      "  const items: number[] = [first, second]",
      "  for item in items {",
      "    const value: number = item",
      "    point Mark = coordinate(x: value, y: 0)",
      "  }",
      "}",
      "instance A = M(first: 2, second: 4)",
      "instance B = M(first: 7, second: 9)"
    ].join("\n"), "module-collection-for-group-instances");
    expectValid(compiled);
    const instances = compiled.moduleSemanticAnalysis!.instances.filter((instance) => instance.name === "A" || instance.name === "B");
    const loops = compiled.document!.elements.filter((element) => element.type === "forGroup");
    expect(loops).toHaveLength(2);
    const loopFor = (instanceName: string) => {
      const instance = instances.find((candidate) => candidate.name === instanceName)!;
      return loops.find((element) => element.type === "forGroup" &&
        compiled.moduleMaterialization!.originByRuntimeElementId.get(element.id)?.instancePath.includes(instance.statementId)
      ) as Extract<typeof loops[number], { type: "forGroup" }>;
    };
    const loopA = loopFor("A");
    const loopB = loopFor("B");
    expect(loopA.iterationSourceValueId).toEqual(expect.any(String));
    expect(loopB.iterationSourceValueId).toEqual(expect.any(String));
    expect(loopA.iterationSourceValueId).not.toBe(loopB.iterationSourceValueId);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const valuesFor = (loop: typeof loopA) => (result.forGroupGeneratedRows ?? [])
      .filter((row) => row.forGroupId === loop.id)
      .map((row) => result.computedGeometry.get(row.generatedElementId))
      .map((geometry) => geometry?.kind === "point" ? geometry.x : undefined);
    expect(valuesFor(loopA)).toEqual([2, 4]);
    expect(valuesFor(loopB)).toEqual([7, 9]);
  });

  it("executes a Module collection loop directly over a collection parameter", () => {
    const { compiled, loop } = expectModuleCarryResult([
      "nui 1",
      "module M(items: number[]) {",
      "  for item in items carry a: number = 0 {",
      "    next a = a + 1",
      "  }",
      "  const output: number = a",
      "  export { output: output }",
      "}",
      "instance A = M(items: [2])",
      "const result: number = A.output"
    ].join("\n"), "module-parameter-collection-for-group", 1, true);

    expect(loop.iterationSourceValueId).toMatch(/^module-collection:/);
    expect(loop.iterationSourceOrder).toEqual(expect.any(Number));
    const loopOrder = compiled.scalarExecutionPositionByRuntimeElementId?.get(loop.id);
    expect(loopOrder).toEqual(expect.any(Number));
    expect(loop.iterationSourceOrder).toBeLessThan(loopOrder!);
    expect(loop.iterationElementValueType).toEqual({ kind: "number" });
    expect(loop.iterationElementType).toEqual({ kind: "number" });
    expect(compiled.scalarProgram?.collectionValues?.some((value) => value.valueId === loop.iterationSourceValueId)).toBe(true);
  });

  it("projects and reads a Module collection parameter binder with its exact element type", () => {
    const compiled = compileAuthored([
      "nui 1",
      "module M(items: string[]) {",
      "  for item in items carry last: string = \"seed\" {",
      "    next last = item",
      "  }",
      "  const output: string = last",
      "  export { output: output }",
      "}",
      "instance A = M(items: [\"first\", \"second\"])",
      "const result: string = A.output"
    ].join("\n"), "module-parameter-collection-for-group-binder");
    expectValid(compiled);
    const loop = compiled.document!.elements.find((element) => element.type === "forGroup");
    expect(loop).toMatchObject({
      iterationSourceValueId: expect.stringMatching(/^module-collection:/),
      iterationElementValueType: { kind: "string" },
      iterationElementType: { kind: "string" }
    });
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const resultBinding = compiled.bindingAnalysis?.catalog.bindings.find((binding) => binding.name === "result");
    expect(resultBinding && result.computedScalarBindings?.get(resultBinding.id)).toMatchObject({
      status: "ok",
      value: { kind: "string", value: "second" }
    });
  });

  it("keeps direct Module collection parameter loops isolated across asymmetric instances", () => {
    const compiled = compileAuthored([
      "nui 1",
      "module M(items: number[]) {",
      "  for item in items carry count: number = 0 {",
      "    next count = count + 1",
      "  }",
      "  const output: number = count",
      "  export { output: output }",
      "}",
      "instance A = M(items: [10, 11])",
      "instance B = M(items: [20, 21, 22])",
      "const countA: number = A.output",
      "const countB: number = B.output"
    ].join("\n"), "module-parameter-collection-for-group-isolation");
    expectValid(compiled);
    const loops = compiled.document!.elements.filter((element) => element.type === "forGroup");
    expect(loops).toHaveLength(2);
    expect(loops[0]!.iterationSourceValueId).not.toBe(loops[1]!.iterationSourceValueId);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const valueOf = (name: string) => {
      const binding = compiled.bindingAnalysis?.catalog.bindings.find((candidate) => candidate.name === name);
      return binding ? result.computedScalarBindings?.get(binding.id) : undefined;
    };
    expect(valueOf("countA")).toMatchObject({ status: "ok", value: { kind: "number", value: 2 } });
    expect(valueOf("countB")).toMatchObject({ status: "ok", value: { kind: "number", value: 3 } });
  });

  it("preserves direct Module collection loop carry initialization for an empty parameter", () => {
    const { loop, result } = expectModuleCarryResult([
      "nui 1",
      "module M(items: number[]) {",
      "  for item in items carry count: number = 7 {",
      "    next count = count + 1",
      "  }",
      "  const output: number = count",
      "  export { output: output }",
      "}",
      "instance A = M(items: [])",
      "const result: number = A.output"
    ].join("\n"), "module-parameter-collection-for-group-empty", 7, true);
    expect(result.forGroupGeneratedRows?.filter((row) => row.forGroupId === loop.id)).toEqual([]);
  });

  it("keeps a typed Module-local collection alias as a statement-for source", () => {
    const compiled = compileAuthored([
      "nui 1",
      "module M(items: number[]) {",
      "  const localItems: number[] = items",
      "  for item in localItems carry total: number = 0 {",
      "    next total = total + item",
      "  }",
      "  const output: number = total",
      "  export { output: output }",
      "}",
      "instance A = M(items: [2, 3])",
      "const result: number = A.output"
    ].join("\n"), "module-parameter-collection-for-group-alias");
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const resultBinding = compiled.bindingAnalysis?.catalog.bindings.find((binding) => binding.name === "result");
    expect(resultBinding && result.computedScalarBindings?.get(resultBinding.id)).toMatchObject({
      status: "ok",
      value: { kind: "number", value: 5 }
    });
  });

  it.each([
    { label: "without unrelated body content", body: [] as string[] },
    { label: "with an unrelated scalar declaration", body: ["const scratch: number = 99"] },
    { label: "with an unrelated drawable", body: ["point Scratch = coordinate(x: 0, y: 0)"] }
  ])("projects carry-only Module ownership $label", ({ body }) => {
    const source = [
      "nui 1",
      "module M() {",
      "  for i in range(min: 0, max: 0, step: 1) carry n: number = 7 {",
      ...body.map((line) => `    ${line}`),
      "    next n = n + 1",
      "  }",
      "  const output: number = n",
      "  export { output: output }",
      "}",
      "instance A = M()",
      "const result: number = A.output"
    ].join("\n");
    expectModuleCarryResult(source, "module-carry-only", 8, true);
  });

  it("preserves empty and multi-iteration carry-only Module semantics", () => {
    const empty = expectModuleCarryResult([
      "nui 1",
      "module M() {",
      "  const items: number[] = []",
      "  for item in items carry n: number = 7 {",
      "    next n = n + 1",
      "  }",
      "  const output: number = n",
      "  export { output: output }",
      "}",
      "instance A = M()",
      "const result: number = A.output"
    ].join("\n"), "module-carry-empty", 7, true);
    expect(empty.result.forGroupGeneratedRows).toEqual([]);

    expectModuleCarryResult([
      "nui 1",
      "module M() {",
      "  for i in range(min: 0, max: 2, step: 1) carry n: number = 7 {",
      "    next n = n + 1",
      "  }",
      "  const output: number = n",
      "  export { output: output }",
      "}",
      "instance A = M()",
      "const result: number = A.output"
    ].join("\n"), "module-carry-multiple", 10, true);
  });

  it("executes optional Module scalar carries through none and present transitions", () => {
    expectModuleCarryResult([
      "nui 1",
      "module M(seed: number?) {",
      "  for i in range(min: 0, max: 2, step: 1) carry state: number? = none carry alias: number? = seed carry observed: number = -1 {",
      "    next state = if (i == 1) { none } else { i }",
      "    next alias = 3",
      "    next observed = state ?? -1",
      "  }",
      "  const output: number = (state ?? -1) + (alias ?? 0) + observed",
      "  export { output: output }",
      "}",
      "instance A = M(seed: 8)",
      "const result: number = A.output"
    ].join("\n"), "module-optional-carry", 4, true);
  });

  it("continues rejecting an unmatched immutable-for execution owner", () => {
    const compiled = compileWithIds([
      "nui 1",
      "for i in range(min: 0, max: 0, step: 1) carry n: number = 7 {",
      "  next n = n + 1",
      "}",
      "const result: number = n"
    ].join("\n"), "unmatched-for-group-owner");
    expectValid(compiled);
    const [plan] = compiled.bindingVersions?.immutableForGroups?.values() ?? [];
    if (!plan) throw new Error("expected the compiler-owned immutable-for plan");
    const malformedGraph = {
      ...compiled.bindingVersions!,
      versions: [],
      immutableForGroups: new Map([["unmatched-owner", { ...plan, ownerStatementId: "unmatched-owner" }]])
    };
    expect(() => buildForGroupExecutionOwners(
      malformedGraph,
      compiled.document!.elements,
      compiled.statementMap!.byElementId,
      compiled.statementMap!.statementIdByStatementIndex
    )).toThrow("forGroup mutation owner has no matching forGroup element: unmatched-owner");
  });

  it("inherits a document forGroup caller and its iteration binding into a root module call", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module M(x: number) {",
      "  point P = coordinate(x: x, y: 0)",
      "}",
      "for i in range(min: 1, max: 2, step: 1) {",
      "  instance A = M(x: i)",
      "}"
    ].join("\n"));
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect([...result.computedGeometry.values()].filter((value) => value.kind === "point").map((value) => value.x)).toEqual([1, 2]);
  });

  it("activates only the module call in the active document conditional", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module M(x: number) {",
      "  point P = coordinate(x: x, y: 0)",
      "}",
      "if (false) {",
      "  instance Off = M(x: 1)",
      "}",
      "if (true) {",
      "  instance On = M(x: 2)",
      "}"
    ].join("\n"));
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect([...result.computedGeometry.values()].filter((value) => value.kind === "point").map((value) => value.x)).toEqual([2]);
  });

  it("keeps typed module bindings in a mixed module numeric expression", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module M(base: number) {",
      "  for i in range(min: 1, max: 2, step: 1) {",
      "    const local: number = base",
      "    point P = coordinate(x: local + i, y: 0)",
      "  }",
      "}",
      "instance A = M(base: 10)"
    ].join("\n"));
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect([...result.computedGeometry.values()].filter((value) => value.kind === "point").map((value) => value.x)).toEqual([11, 12]);
  });

  it("passes an iteration-local scalar into a nested module call", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module Inner(width: number = 9) {",
      "  point P = coordinate(x: width, y: 0)",
      "}",
      "module Outer() {",
      "  for i in range(min: 1, max: 2, step: 1) {",
      "    instance Nested = Inner(width: i)",
      "  }",
      "}",
      "instance A = Outer()"
    ].join("\n"));
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect([...result.computedGeometry.values()].filter((value) => value.kind === "point").map((value) => value.x)).toEqual([1, 2]);
  });

  it("lowers module geometry properties to fixed runtime targets", () => {
    const compiled = compileAuthored([
      "nui 1",
      "module M() {",
      "  line A = segment(start: (0, 0), end: (10, 0))",
      "  const length: number = A#length",
      "  point P = coordinate(x: length, y: 0)",
      "}",
      "instance X = M()"
    ].join("\n"));
    expectValid(compiled);
    const initializer = compiled.scalarProgram?.statements.find((statement) => statement.bindingId.includes("module-binding"))?.declaration.initializer;
    expect(initializer).toEqual(expect.objectContaining({ kind: "geometryProperty", elementId: expect.any(String), targetSourceOrder: expect.any(Number) }));
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(elementNamed(compiled, "P").id)).toMatchObject({ x: 10 });
  });

  it("schedules a forward Module-local geometry property read before its appended binding consumer", () => {
    const compiled = compileAuthored([
      "nui 1",
      "module M() {",
      "  const value: number = Target#length",
      "  line Target = segment(start: (20, 0), end: (40, 0))",
      "  export { value: value }",
      "}",
      "instance I = M()",
      "const exported: number = I.value",
      "point Use = coordinate(x: exported, y: 0)"
    ].join("\n"), "say441-module-forward-geometry-property");
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(elementNamed(compiled, "Use").id)).toMatchObject({
      kind: "point",
      x: 20,
      y: 0
    });
    const exported = compiled.bindingAnalysis?.catalog.bindings.find((binding) => binding.name === "exported");
    expect(exported ? result.computedScalarBindings?.get(exported.id) : undefined).toMatchObject({
      status: "ok",
      value: { kind: "number", value: 20 }
    });
  });

  it("evaluates root and Module collection lengths without a geometry runtime read", () => {
    const compiled = compileAuthored([
      "nui 1",
      "const values: number[] = [1, 2, 2]",
      "const labels: string[] = [\"a\", \"a\"]",
      "const rootAlias: number[] = values",
      "const rootLength: number = rootAlias.length",
      "module M(items: number[], optional: string[]?) {",
      "  const local: number[] = items",
      "  const localLength: number = local.length",
      "  const resolved: string[] = optional ?? [\"fallback\"]",
      "  const optionalLength: number = resolved.length",
      "  point OptionalLength = coordinate(x: optionalLength, y: 0)",
      "  const output: number[] = local",
      "  export { output: output }",
      "}",
      "instance Use = M(items: values, optional: labels)",
      "const exportLength: number = Use.output.length"
    ].join("\n"), "collection-length-runtime");
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const valueFor = (name: string) => {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) => candidate.kind === "typed" && candidate.name === name);
      return binding ? result.computedScalarBindings?.get(binding.id) : undefined;
    };
    for (const name of ["rootLength", "localLength", "exportLength"]) expect(valueFor(name), name).toMatchObject({ status: "ok", value: { kind: "number", value: 3 } });
    expect(compiled.document!.elements.filter((element) => element.name === "OptionalLength").map((element) => result.computedGeometry.get(element.id))).toEqual([
      expect.objectContaining({ kind: "point", x: 2, y: 0 })
    ]);
    const collectionInitializers = (compiled.scalarProgram?.statements ?? [])
      .map((statement) => statement.declaration.initializer)
      .filter((initializer) => initializer.kind === "geometryProperty" && initializer.collectionValueId !== undefined);
    expect(collectionInitializers).toHaveLength(4);
    expect(collectionInitializers.filter((initializer) => initializer.kind === "geometryProperty" && initializer.collectionLength === 3)).toHaveLength(3);
    expect(collectionInitializers.filter((initializer) => initializer.kind === "geometryProperty" && initializer.collectionLength === null)).toHaveLength(1);
  });

  it("evaluates indexed scalar and choice members through aliases while preserving duplicates", () => {
    const compiled = compileWithIds([
      "nui 1",
      "const index: number = 1",
      "const numbers: number[] = [10, 20, 20]",
      "const numberAlias: number[] = numbers",
      "const labels: string[] = [\"front\", \"back\"]",
      "const flags: boolean[] = [true, false]",
      "const sides: choice(left, right)[] = [@left, @right]",
      "const selectedNumber: number = numberAlias[index + 1]",
      "const selectedLabel: string = labels[0]",
      "const selectedFlag: boolean = flags[1]",
      "const selectedSide: choice(left, right) = sides[0]"
    ].join("\n"), "collection-index-runtime");
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const valueFor = (name: string) => {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) => candidate.kind === "typed" && candidate.name === name);
      return binding ? result.computedScalarBindings?.get(binding.id) : undefined;
    };
    expect(valueFor("selectedNumber")).toMatchObject({ status: "ok", value: { kind: "number", value: 20 } });
    expect(valueFor("selectedLabel")).toMatchObject({ status: "ok", value: { kind: "string", value: "front" } });
    expect(valueFor("selectedFlag")).toMatchObject({ status: "ok", value: { kind: "boolean", value: false } });
    expect(valueFor("selectedSide")).toMatchObject({ status: "ok", value: { kind: "choice", value: "left", options: ["left", "right"] } });
  });

  it("evaluates scalar value-for members lazily and preserves source order", () => {
    const compiled = compileWithIds([
      "nui 1",
      "const values: number[] = [1, 2, 2]",
      "const enabled: boolean = true",
      "const side: choice(left, right) = @left",
      "const doubled: number[] = for x in values { x * 2 }",
      "const flags: boolean[] = for x in values { x > 1 }",
      "const chained: number[] = for x in doubled { x + 1 }",
      "const mappedIf: number[] = for x in values { if (enabled) { x } else { 0 } }",
      "const mappedMatch: number[] = for x in values { match side { @left => x @right => 0 } }",
      "const doubledAlias: number[] = doubled",
      "const selected: number = doubled[1]",
      "const chainedSelected: number = chained[0]",
      "const mapIndex: number = 2",
      "const dynamicSelected: number = doubled[mapIndex]",
      "const selectedFlag: boolean = flags[0]",
      "const selectedIf: number = mappedIf[2]",
      "const selectedMatch: number = mappedMatch[1]",
      "const aliasSelected: number = doubledAlias[2]",
      "const count: number = doubled.length",
      "const empty: number[] = []",
      "const emptyMapped: number[] = for x in empty { x / 0 }",
      "const emptyCount: number = emptyMapped.length"
    ].join("\n"), "value-for-root");
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const valueFor = (name: string) => {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) => candidate.kind === "typed" && candidate.name === name);
      return binding ? result.computedScalarBindings?.get(binding.id) : undefined;
    };
    expect(valueFor("selected")).toMatchObject({ status: "ok", value: { kind: "number", value: 4 } });
    expect(valueFor("chainedSelected")).toMatchObject({ status: "ok", value: { kind: "number", value: 3 } });
    expect(valueFor("dynamicSelected")).toMatchObject({ status: "ok", value: { kind: "number", value: 4 } });
    expect(valueFor("selectedFlag")).toMatchObject({ status: "ok", value: { kind: "boolean", value: false } });
    expect(valueFor("selectedIf")).toMatchObject({ status: "ok", value: { kind: "number", value: 2 } });
    expect(valueFor("selectedMatch")).toMatchObject({ status: "ok", value: { kind: "number", value: 2 } });
    expect(valueFor("aliasSelected")).toMatchObject({ status: "ok", value: { kind: "number", value: 4 } });
    expect(valueFor("count")).toMatchObject({ status: "ok", value: { kind: "number", value: 3 } });
    expect(valueFor("emptyCount")).toMatchObject({ status: "ok", value: { kind: "number", value: 0 } });
  });

  it("evaluates nominal-record value-for maps and lazy field projections", () => {
    const compiled = compileWithIds([
      "nui 1",
      "record Pair(x: number, label: string)",
      "const first: Pair = Pair(x: 1, label: \"first\")",
      "const second: Pair = Pair(x: 4, label: \"second\")",
      "const pairs: Pair[] = [first, second]",
      "const mapped: Pair[] = for item in pairs { Pair(x: item.x + 10, label: item.label) }",
      "const selected: Pair = mapped[1]",
      "const selectedX: number = selected.x",
      "const selectedLabel: string = selected.label"
    ].join("\n"), "value-for-record-root");
    expectValid(compiled);
    const mapped = compiled.scalarProgram?.collectionValues?.find((value) =>
      value.kind === "recordMap" && value.valueId === "value-for-record-root:5"
    );
    expect(mapped?.kind).toBe("recordMap");
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const valueFor = (name: string) => {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) => candidate.kind === "typed" && candidate.name === name);
      return binding ? result.computedScalarBindings?.get(binding.id) : undefined;
    };
    expect(valueFor("selectedX")).toMatchObject({ status: "ok", value: { kind: "number", value: 14 } });
    expect(valueFor("selectedLabel")).toMatchObject({ status: "ok", value: { kind: "string", value: "second" } });
  });

  it("emits stable integer order for one Module record-map instance and preserves the root map", () => {
    const source = [
      "nui 1",
      "record Pair(amount: number, label: string)",
      "record Box(xs: number[])",
      'const source: Pair = Pair(amount: 2, label: "first")',
      "const sourceValues: Pair[] = [source]",
      "const rootMapped: Pair[] = for item in sourceValues { item }",
      "module Identity(items: Pair[]) {",
      "  const identity: Pair[] = for item in items { item }",
      "  const identityAmount: number = identity[0].amount",
      "  const identityLabel: string = identity[0].label",
      "  const boxFirst: Box = Box(xs: [3])",
      "  const boxSecond: Box = Box(xs: [3, 5])",
      "  const boxes: Box[] = [boxFirst, boxSecond]",
      "  const selectedLength: number = boxes[1].xs.length",
      "  point Result = coordinate(x: identityAmount, y: selectedLength)",
      "}",
      "instance Only = Identity(items: sourceValues)",
      "const rootSelected: Pair = rootMapped[0]",
      "const rootAmount: number = rootSelected.amount",
      "const rootLabel: string = rootSelected.label"
    ].join("\n");
    const prefix = "say421-one-module-record-map";
    const compiled = compileWithIds(source, prefix);
    const repeated = compileWithIds(source, prefix);
    expectValid(compiled);
    expectValid(repeated);

    const recordMaps = compiled.scalarProgram?.collectionValues?.filter((value) => value.kind === "recordMap") ?? [];
    const repeatedRecordMaps = repeated.scalarProgram?.collectionValues?.filter((value) => value.kind === "recordMap") ?? [];
    expect(recordMaps).toHaveLength(2);
    const descriptorOrder = (maps: typeof recordMaps) => maps.map(({ valueId, sourceOrder }) => ({ valueId, sourceOrder }));
    expect(descriptorOrder(recordMaps)).toEqual(descriptorOrder(repeatedRecordMaps));
    for (const recordMap of recordMaps) {
      expect(Number.isInteger(recordMap.sourceOrder)).toBe(true);
      expect(recordMap.sourceOrder).toBeGreaterThanOrEqual(0);
    }
    const rootMap = recordMaps.find((value) => value.valueId === `${prefix}:5`);
    expect(rootMap).toBeDefined();
    const moduleMaps = recordMaps.filter((value) => value.valueId !== `${prefix}:5`);
    expect(moduleMaps).toHaveLength(1);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const valueFor = (name: string) => {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) => candidate.kind === "typed" && candidate.name === name);
      return binding ? result.computedScalarBindings?.get(binding.id) : undefined;
    };
    expect(valueFor("rootAmount")).toMatchObject({ status: "ok", value: { kind: "number", value: 2 } });
    expect(valueFor("rootLabel")).toMatchObject({ status: "ok", value: { kind: "string", value: "first" } });
    const moduleLabel = compiled.bindingAnalysis!.catalog.bindings.find((candidate) =>
      candidate.kind === "typed" && candidate.name === "identityLabel"
    );
    expect(result.computedScalarBindings?.get(moduleLabel!.id)).toMatchObject({
      status: "ok",
      value: { kind: "string", value: "first" }
    });
    const resultPoint = compiled.document!.elements.find((element) => element.name === "Result");
    expect(resultPoint).toBeDefined();
    expect(result.computedGeometry.get(resultPoint!.id)).toMatchObject({ kind: "point", x: 2, y: 2 });
  });

  it("does not evaluate an unrequested failing mapped record field", () => {
    const compiled = compileWithIds([
      "nui 1",
      "record Pair(x: number, label: string)",
      'const source: Pair = Pair(x: 2, label: "source")',
      'const labels: string[] = ["valid"]',
      "const pairs: Pair[] = [source]",
      "const mapped: Pair[] = for item in pairs { Pair(x: item.x + 10, label: labels[99]) }",
      "const selected: Pair = mapped[0]",
      "const selectedX: number = selected.x"
    ].join("\n"), "value-for-record-lazy-output-field");
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedScalarBindings?.get(
      compiled.bindingAnalysis!.catalog.bindings.find((binding) => binding.kind === "typed" && binding.name === "selectedX")!.id
    )).toMatchObject({ status: "ok", value: { kind: "number", value: 12 } });
  });

  it("does not evaluate an unused failing source record binder field", () => {
    const compiled = compileWithIds([
      "nui 1",
      "record Pair(x: number, label: string)",
      'const labels: string[] = ["valid"]',
      "const source: Pair = Pair(x: 7, label: labels[99])",
      "const pairs: Pair[] = [source]",
      "const offset: number = 1",
      'const mapped: Pair[] = for item in pairs { Pair(x: item.x + offset, label: "mapped") }',
      "const selected: Pair = mapped[0]",
      "const selectedX: number = selected.x"
    ].join("\n"), "value-for-record-lazy-source-field");
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedScalarBindings?.get(
      compiled.bindingAnalysis!.catalog.bindings.find((binding) => binding.kind === "typed" && binding.name === "selectedX")!.id
    )).toMatchObject({ status: "ok", value: { kind: "number", value: 8 } });
  });

  it("evaluates and orders nominal-record value-for maps independently for Module instances", () => {
    const source = [
      "nui 1",
      "record Pair(x: number, label: string)",
      'const first: Pair = Pair(x: 2, label: "first")',
      'const second: Pair = Pair(x: 5, label: "second")',
      "const left: Pair[] = [first]",
      "const right: Pair[] = [second]",
      "module Mapper(items: Pair[], offset: number) {",
      "  const mapped: Pair[] = for item in items { Pair(x: item.x + offset, label: item.label) }",
      "  const output: Pair = mapped[0]",
      "  export { output: output }",
      "}",
      "instance A = Mapper(items: left, offset: 3)",
      "instance B = Mapper(items: right, offset: 3)",
      "const aOutput: Pair = A.output",
      "const bOutput: Pair = B.output",
      "const aValue: number = aOutput.x",
      "const bValue: number = bOutput.x",
      "const aLabel: string = aOutput.label",
      "const bLabel: string = bOutput.label"
    ].join("\n");
    const prefix = "value-for-record-module";
    const compiled = compileWithIds(source, prefix, true);
    const repeated = compileWithIds(source, prefix, true);
    expectValid(compiled);
    expectValid(repeated);
    const recordMaps = compiled.scalarProgram?.collectionValues?.filter((value) => value.kind === "recordMap") ?? [];
    const repeatedRecordMaps = repeated.scalarProgram?.collectionValues?.filter((value) => value.kind === "recordMap") ?? [];
    expect(recordMaps).toHaveLength(2);
    expect(recordMaps.map(({ valueId, sourceOrder }) => ({ valueId, sourceOrder }))).toEqual(
      repeatedRecordMaps.map(({ valueId, sourceOrder }) => ({ valueId, sourceOrder }))
    );
    expect(recordMaps.every((value) => Number.isInteger(value.sourceOrder) && value.sourceOrder >= 0)).toBe(true);
    expect(recordMaps[0]!.sourceOrder).toBeLessThan(recordMaps[1]!.sourceOrder);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const valueFor = (name: string) => {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) => candidate.kind === "typed" && candidate.name === name);
      return binding ? result.computedScalarBindings?.get(binding.id) : undefined;
    };
    expect(valueFor("aValue")).toMatchObject({ status: "ok", value: { kind: "number", value: 5 } });
    expect(valueFor("bValue")).toMatchObject({ status: "ok", value: { kind: "number", value: 8 } });
    expect(valueFor("aLabel")).toMatchObject({ status: "ok", value: { kind: "string", value: "first" } });
    expect(valueFor("bLabel")).toMatchObject({ status: "ok", value: { kind: "string", value: "second" } });
  });

  it("preserves collection-valued fields selected from Module record maps", () => {
    const source = [
      "nui 1",
      "record Bundle(amount: number, label: string, xs: number[])",
      'const empty: Bundle = Bundle(amount: 0, label: "empty", xs: [])',
      'const one: Bundle = Bundle(amount: 1, label: "one", xs: [7])',
      'const multi: Bundle = Bundle(amount: 2, label: "multi", xs: [3, 5])',
      'const otherFirst: Bundle = Bundle(amount: 7, label: "other first", xs: [19])',
      'const otherSecond: Bundle = Bundle(amount: 8, label: "other second", xs: [23, 29])',
      'const other: Bundle = Bundle(amount: 9, label: "other", xs: [11, 13, 17])',
      "const inputA: Bundle[] = [empty, one, multi]",
      "const inputB: Bundle[] = [otherFirst, otherSecond, other]",
      "const rootMapped: Bundle[] = for item in inputA { item }",
      "const rootSelected: Bundle = rootMapped[2]",
      "const rootAmount: number = rootSelected.amount",
      "const rootLabel: string = rootSelected.label",
      "module Mapper(items: Bundle[]) {",
      "  const mapped: Bundle[] = for item in items { item }",
      "  const transformed: Bundle[] = for item in items { Bundle(amount: item.amount + 10, label: item.label, xs: [31]) }",
      "  const selectedRecordIndex: number = 2",
      "  const selectedFieldIndex: number = 1",
      "  const selectedAmount: number = mapped[2].amount",
      "  const selectedLabel: string = mapped[2].label",
      "  const mappedFirst: number = mapped[2].xs[0]",
      "  const mappedSecond: number = mapped[2].xs[1]",
      "  const indexedFirst: number = items[2].xs[0]",
      "  const indexedSecond: number = items[2].xs[1]",
      "  const dynamicSelected: number = items[selectedRecordIndex].xs[selectedFieldIndex]",
      "  const emptyLengthValue: number = mapped[0].xs.length",
      "  const oneLengthValue: number = mapped[1].xs.length",
      "  const multiLengthValue: number = mapped[2].xs.length",
      "  const emptyLength: number = emptyLengthValue",
      "  const oneLength: number = oneLengthValue",
      "  const multiLength: number = multiLengthValue",
      "  const transformedAmount: number = transformed[2].amount",
      "  const transformedLabel: string = transformed[2].label",
      "  const transformedLengthValue: number = transformed[2].xs.length",
      "  const transformedLength: number = transformedLengthValue",
      "  point Result = coordinate(x: selectedAmount, y: multiLength)",
      "  export { selectedAmount: selectedAmount, selectedLabel: selectedLabel, mappedFirst: mappedFirst, mappedSecond: mappedSecond, indexedFirst: indexedFirst, indexedSecond: indexedSecond, dynamicSelected: dynamicSelected, emptyLength: emptyLength, oneLength: oneLength, multiLength: multiLength, transformedAmount: transformedAmount, transformedLabel: transformedLabel, transformedLength: transformedLength }",
      "}",
      "instance A = Mapper(items: inputA)",
      "instance B = Mapper(items: inputB)",
      "const aAmount: number = A.selectedAmount",
      "const aLabel: string = A.selectedLabel",
      "const aMappedFirst: number = A.mappedFirst",
      "const aMappedSecond: number = A.mappedSecond",
      "const aIndexedFirst: number = A.indexedFirst",
      "const aIndexedSecond: number = A.indexedSecond",
      "const aDynamicSelected: number = A.dynamicSelected",
      "const aEmptyLength: number = A.emptyLength",
      "const aOneLength: number = A.oneLength",
      "const aMultiLength: number = A.multiLength",
      "const aTransformedAmount: number = A.transformedAmount",
      "const aTransformedLabel: string = A.transformedLabel",
      "const aTransformedLength: number = A.transformedLength",
      "const bMultiLength: number = B.multiLength",
    ].join("\n");
    const prefix = "say424-module-record-map-collection-field";
    const compiled = compileAuthored(source, prefix);
    const repeated = compileAuthored(source, prefix);
    expectValid(compiled);
    expectValid(repeated);

    const recordMaps = compiled.scalarProgram?.collectionValues?.filter((value) => value.kind === "recordMap") ?? [];
    const repeatedRecordMaps = repeated.scalarProgram?.collectionValues?.filter((value) => value.kind === "recordMap") ?? [];
    expect(recordMaps).toHaveLength(5);
    expect(recordMaps.map(({ valueId, sourceOrder }) => ({ valueId, sourceOrder }))).toEqual(
      repeatedRecordMaps.map(({ valueId, sourceOrder }) => ({ valueId, sourceOrder }))
    );
    expect(recordMaps.every(({ sourceOrder }) => Number.isInteger(sourceOrder) && sourceOrder >= 0)).toBe(true);
    const collectionValues = compiled.scalarProgram?.collectionValues ?? [];
    const collectionById = new Map(collectionValues.map((value) => [value.valueId, value]));
    const mappedFieldContents = collectionValues.filter((value) => value.valueId.startsWith("record-field-contents:"));
    expect(mappedFieldContents.some((value) => value.kind === "alias")).toBe(true);
    expect(mappedFieldContents.some((value) => value.kind === "literal" && value.members.length === 1)).toBe(true);
    for (const value of mappedFieldContents) {
      if (value.kind === "alias") expect(collectionById.has(value.targetValueId)).toBe(true);
    }
    const indexedFieldContents = compiled.scalarProgram?.statements.flatMap((statement) => {
      const initializer = statement.declaration.initializer;
      return initializer.kind === "collectionIndex" && (initializer.collectionValueId?.startsWith("record-field-contents:") || initializer.collectionSelection)
        ? [initializer]
        : [];
    }) ?? [];
    expect(indexedFieldContents).toHaveLength(10);
    const literalFieldIndexes = indexedFieldContents.filter((initializer) => initializer.index.kind === "numberLiteral");
    expect(literalFieldIndexes.map((initializer) => (initializer.index.kind === "numberLiteral" ? initializer.index.value : null)))
      .toEqual([0, 1, 0, 1, 0, 1, 0, 1]);
    for (const initializer of indexedFieldContents) {
      const ids=initializer.collectionSelection?.candidateValueIds??[initializer.collectionValueId!];
      expect(ids.length).toBeGreaterThan(0);
      for(const id of ids){expect(collectionById.has(id)).toBe(true);expect(id).toMatch(/^record-field-contents:/);}
    }
    const dynamicFieldIndexes = indexedFieldContents.filter((initializer) => initializer.index.kind !== "numberLiteral");
    expect(dynamicFieldIndexes).toHaveLength(2);
    for (const initializer of dynamicFieldIndexes) {
      expect(initializer.collectionValueId).toBeNull();
      expect(initializer.collectionSelection?.index).toMatchObject({kind:"reference"});
      expect(initializer.collectionSelection?.candidateValueIds).toHaveLength(3);
    }
    const fieldLengthProducerFor = (name: string) => {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) =>
        candidate.kind === "typed" && candidate.name === name
      );
      expect(binding, name).toBeDefined();
      const initializer = compiled.scalarProgram?.statements.find((statement) => statement.bindingId === binding?.id)
        ?.declaration.initializer;
      expect(initializer?.kind, name).toBe("geometryProperty");
      if (initializer?.kind !== "geometryProperty" || !initializer.collectionValueId) {
        throw new Error(`expected ${name} to use a canonical collection-length target`);
      }
      expect(initializer.collectionValueId).toMatch(/^record-field-contents:/);
      const producer = collectionById.get(initializer.collectionValueId);
      expect(producer).toBeDefined();
      return producer!;
    };
    expect(fieldLengthProducerFor("multiLengthValue").kind).toBe("alias");
    expect(fieldLengthProducerFor("transformedLengthValue")).toMatchObject({ kind: "literal", members: [{ kind: "literal", value: { kind: "number", value: 31 } }] });
    const mapValueIds = new Set(recordMaps.map((value) => value.valueId));
    expect(collectionValues.filter((value) =>
      value.kind === "recordField" && mapValueIds.has(value.sourceValueId) && value.field.fieldIndex === 2
    )).toEqual([]);

    const result = evaluateCompiled(compiled);
    const valueFor = (name: string) => {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) => candidate.kind === "typed" && candidate.name === name);
      expect(binding).toBeDefined();
      return result.computedScalarBindings?.get(binding!.id);
    };
    for (const [name, expected] of [
      ["rootAmount", 2],
      ["rootLabel", "multi"],
      ["aAmount", 2],
      ["aLabel", "multi"],
      ["aMappedFirst", 3],
      ["aMappedSecond", 5],
      ["aIndexedFirst", 3],
      ["aIndexedSecond", 5],
      ["aDynamicSelected", 5],
      ["aEmptyLength", 0],
      ["aOneLength", 1],
      ["aMultiLength", 2],
      ["aTransformedAmount", 12],
      ["aTransformedLabel", "multi"],
      ["aTransformedLength", 1],
      ["bMultiLength", 3]
    ] as const) {
      const value = valueFor(name);
      if (typeof expected === "number") expect(value).toMatchObject({ status: "ok", value: { kind: "number", value: expected } });
      else expect(value).toMatchObject({ status: "ok", value: { kind: "string", value: expected } });
    }
    expect(result.errors).toEqual([]);
    const resultPoint = compiled.document!.elements.find((element) => element.name === "Result");
    expect(resultPoint).toBeDefined();
    expect(result.computedGeometry.get(resultPoint!.id)).toMatchObject({ kind: "point", x: 2, y: 2 });
  });

  it("resolves qualified Module scalar exports through a root value-for body", () => {
    const compiled = compileAuthored([
      "nui 1",
      "const values: number[] = [1, 2]",
      "module Config(offset: number) {",
      "  const value: number = offset",
      "  export { value: value }",
      "}",
      "instance A = Config(offset: 5)",
      "const mapped: number[] = for x in values { x + A.value }",
      "const first: number = mapped[0]",
      "const second: number = mapped[1]"
    ].join("\n"), "value-for-qualified-scalar");
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const valueFor = (name: string) => {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) => candidate.kind === "typed" && candidate.name === name);
      return binding ? result.computedScalarBindings?.get(binding.id) : undefined;
    };
    expect(valueFor("first")).toMatchObject({ status: "ok", value: { kind: "number", value: 6 } });
    expect(valueFor("second")).toMatchObject({ status: "ok", value: { kind: "number", value: 7 } });
  });

  it("keeps normal collection-index metadata inside a value-for body", () => {
    const compiled = compileAuthored([
      "nui 1",
      "const values: number[] = [10, 20]",
      "const indexes: number[] = [1, 0]",
      "const mapped: number[] = for i in indexes { values[i] }",
      "const first: number = mapped[0]",
      "const second: number = mapped[1]"
    ].join("\n"), "value-for-collection-index");
    expectValid(compiled);
    const mapped = compiled.scalarProgram?.collectionValues?.find((value) =>
      value.kind === "map" && value.valueId === "value-for-collection-index:3"
    );
    expect(mapped?.kind).toBe("map");
    if (mapped?.kind !== "map") return;
    expect(mapped.body).toMatchObject({
      kind: "collectionIndex",
      collectionValueId: "value-for-collection-index:1",
      collectionLength: 2,
      type: { kind: "number" },
      index: { kind: "reference", type: { kind: "number" } }
    });
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const valueFor = (name: string) => {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) => candidate.kind === "typed" && candidate.name === name);
      return binding ? result.computedScalarBindings?.get(binding.id) : undefined;
    };
    expect(valueFor("first")).toMatchObject({ status: "ok", value: { kind: "number", value: 20 } });
    expect(valueFor("second")).toMatchObject({ status: "ok", value: { kind: "number", value: 10 } });
  });

  it("keeps normal numeric geometry-property metadata inside a value-for body", () => {
    const compiled = compileAuthored([
      "nui 1",
      "const values: number[] = [1, 2]",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 3, y: 4)",
      "line AB = segment(start: A, end: B)",
      "const mapped: number[] = for x in values { x + AB#length }",
      "const first: number = mapped[0]",
      "const second: number = mapped[1]"
    ].join("\n"), "value-for-geometry-property");
    expectValid(compiled);
    const mapped = compiled.scalarProgram?.collectionValues?.find((value) =>
      value.kind === "map" && value.valueId === "value-for-geometry-property:5"
    );
    expect(mapped?.kind).toBe("map");
    if (mapped?.kind !== "map") return;
    expect(mapped.body).toMatchObject({
      kind: "binary",
      right: {
        kind: "geometryProperty",
        property: "length",
        type: { kind: "number" },
        elementId: expect.any(String),
        targetSourceOrder: expect.any(Number)
      }
    });
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const valueFor = (name: string) => {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) => candidate.kind === "typed" && candidate.name === name);
      return binding ? result.computedScalarBindings?.get(binding.id) : undefined;
    };
    expect(valueFor("first")).toMatchObject({ status: "ok", value: { kind: "number", value: 6 } });
    expect(valueFor("second")).toMatchObject({ status: "ok", value: { kind: "number", value: 7 } });
  });

  it("keeps Module mapped collections instance-local through exports and consumers", () => {
    const compiled = compileAuthored([
      "nui 1",
      "const first: number[] = [1, 2]",
      "const second: number[] = [4, 5]",
      "module Mapper(items: number[], bias: number) {",
      "  const local: number[] = for x in items { x * 3 + bias }",
      "  const output: number[] = local",
      "  const selected: number = local[1]",
      "  const length: number = local.length",
      "  export { output: output, selected: selected, length: length }",
      "}",
      "instance A = Mapper(items: first, bias: 1)",
      "instance B = Mapper(items: second, bias: 2)",
      "const aValue: number = A.output[0]",
      "const bValue: number = B.output[0]",
      "const aSelected: number = A.selected",
      "const bLength: number = B.length",
      "const rootMapped: number[] = for x in A.output { x + 10 }",
      "const rootMappedValue: number = rootMapped[1]",
      "const rootMappedLength: number = rootMapped.length"
    ].join("\n"), "value-for-module");
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const valueFor = (name: string) => {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) => candidate.kind === "typed" && candidate.name === name);
      return binding ? result.computedScalarBindings?.get(binding.id) : undefined;
    };
    expect(valueFor("aValue")).toMatchObject({ status: "ok", value: { kind: "number", value: 4 } });
    expect(valueFor("bValue")).toMatchObject({ status: "ok", value: { kind: "number", value: 14 } });
    expect(valueFor("aSelected")).toMatchObject({ status: "ok", value: { kind: "number", value: 7 } });
    expect(valueFor("bLength")).toMatchObject({ status: "ok", value: { kind: "number", value: 2 } });
    expect(valueFor("rootMappedValue")).toMatchObject({ status: "ok", value: { kind: "number", value: 17 } });
    expect(valueFor("rootMappedLength")).toMatchObject({ status: "ok", value: { kind: "number", value: 2 } });
  });

  it.each(["Use::items", "Use#items", "Use?.items", "Use.privateItems", "Use.optionalItems", "Use.items[0]"])(
    "refuses invalid whole public collection iteration: %s", (source) => {
      const compiled = compileAuthored([
        "nui 1",
        "module M() {",
        "  const items: number[] = [4]",
        "  const privateItems: number[] = [6]",
        "  const optionalItems: number[]? = none",
        "  export { items: items, optionalItems: optionalItems }",
        "}",
        "instance Use = M()",
        `const result: number[] = for x in ${source} { x + 1 }`
      ].join("\n"), "new-value-for-source-negative");
      expect(compiled.diagnostics).toEqual(expect.arrayContaining([
        expect.objectContaining({ severity: "error", code: expect.stringMatching(/value-for-(?:source-)?invalid/) })
      ]));
    }
  );

  it("reports invalid dynamic and statically bounded collection indexes without coercion", () => {
    const compiled = compileWithIds([
      "nui 1",
      "const negative: number = -1",
      "const fractional: number = 0.5",
      "const values: number[] = [10, 20]",
      "const badNegative: number = values[negative]",
      "const badFractional: number = values[fractional]",
      "const badRange: number = values[2]"
    ].join("\n"), "collection-index-invalid");
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const valueFor = (name: string) => {
      const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) => candidate.kind === "typed" && candidate.name === name);
      return binding ? result.computedScalarBindings?.get(binding.id) : undefined;
    };
    for (const name of ["badNegative", "badFractional", "badRange"]) {
      expect(valueFor(name), name).toMatchObject({ status: "error", issueCode: "evaluation-collection-index-invalid" });
    }
  });

  it("reports collection index source-order, privacy, and element-type errors", () => {
    const forward = compileWithIds([
      "nui 1",
      "const selected: number = later[0]",
      "const later: number[] = [1]"
    ].join("\n"), "collection-index-forward");
    expect(forward.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(forward.bindingIssueDiagnostics ?? []).toEqual([]);
    const forwardResult = evaluateCompiled(forward);
    const selected = forward.bindingAnalysis!.catalog.bindings.find((binding) => binding.name === "selected")!;
    expect(forwardResult.computedScalarBindings?.get(selected.id)).toMatchObject({
      status: "ok",
      value: { kind: "number", value: 1 }
    });

    const privateSource = [
      "nui 1",
      "module Producer() {",
      "  const hidden: number[] = [1]",
      "}",
      "instance Use = Producer()",
      "const selected: number = Use.hidden[0]"
    ].join("\n");
    const privateExport = compileWithIds(privateSource, "collection-index-private");
    const privacy = privateExport.diagnostics.filter(diagnostic => diagnostic.code === "module-private-member");
    expect(privacy).toHaveLength(1);
    expect(privacy[0]).toMatchObject({ line: 6, severity: "error" });
    expect(privacy[0]?.physicalSpan?.segments.map(({ from, to }) => privateSource.slice(from, to))).toEqual(["hidden"]);
    expect(privateExport.document).toBeNull();

    const wrongType = compileWithIds([
      "nui 1",
      "const labels: string[] = [\"a\"]",
      "const selected: number = labels[0]"
    ].join("\n"), "collection-index-type");
    expect(wrongType.diagnostics.some((diagnostic) => diagnostic.severity === "error")).toBe(true);
  });

  it("indexes required, local, exported, qualified, and resolved optional Module collections", () => {
    const compiled = compileAuthored([
      "nui 1",
      "const values: number[] = [4, 8]",
      "module M(items: number[], optional: number[]?) {",
      "  const local: number[] = items",
      "  const required: number = items[0]",
      "  const localValue: number = local[1]",
      "  const resolvedOptional: number[] = optional ?? []",
      "  const optionalValue: number = resolvedOptional[0]",
      "  const output: number[] = local",
      "  const selected: number = local[0]",
      "  export { output: output, selected: selected }",
      "}",
      "instance Use = M(items: values, optional: values)",
      "const qualified: number = Use.output[1]"
    ].join("\n"), "collection-index-module-runtime");
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect([...result.computedScalarBindings!.values()]).toEqual(expect.arrayContaining([
      expect.objectContaining({ status: "ok", value: { kind: "number", value: 4 } }),
      expect.objectContaining({ status: "ok", value: { kind: "number", value: 8 } })
    ]));
    const qualifiedBinding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) => candidate.kind === "typed" && candidate.name === "qualified");
    expect(qualifiedBinding && result.computedScalarBindings?.get(qualifiedBinding.id)).toMatchObject({ status: "ok", value: { kind: "number", value: 8 } });

    const unguarded = compileAuthored([
      "nui 1",
      "module M(optional: number[]?) {",
      "  const selected: number = optional[0]",
      "}",
      "instance Use = M()"
    ].join("\n"), "collection-index-optional");
    expect(unguarded.diagnostics).toContainEqual(expect.objectContaining({
      code: "module-optional-value-required",
      presentation: expect.objectContaining({ key: "diagnostic.module-optional-value-required" })
    }));
  });

  it("preserves nominal record identity and duplicate members through an indexed Module argument", () => {
    const compiled = compileWithIds([
      "nui 1",
      "record Pair(x: number)",
      "const first: Pair = Pair(x: 7)",
      "const second: Pair = Pair(x: 11)",
      "const pairs: Pair[] = [first, second, first]",
      "module Read(item: Pair) {",
      "  const value: number = item.x",
      "  point Result = coordinate(x: value, y: 0)",
      "}",
      "instance A = Read(item: pairs[0])",
      "instance B = Read(item: pairs[2])"
    ].join("\n"), "collection-index-record-runtime");
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(compiled.document!.elements.filter((element) => element.name === "Result").map((element) =>
      result.computedGeometry.get(element.id)
    )).toEqual([
      expect.objectContaining({ kind: "point", x: 7, y: 0 }),
      expect.objectContaining({ kind: "point", x: 7, y: 0 })
    ]);
  });

  it("keeps indexed point and line members on pure geometry targets", () => {
    const compiled = compileAuthored([
      "nui 1",
      "point A = coordinate(x: 1, y: 2)",
      "point B = coordinate(x: 3, y: 4)",
      "line AB = segment(start: A, end: B)",
      "const points: point[] = [A, B]",
      "const lines: line[] = [AB, AB]",
      "line Selected = segment(start: points[0], end: points[1])",
      "module ReadLine(input: line) {",
      "  const length: number = input#length",
      "  point SelectedAlias = coordinate(x: length, y: 0)",
      "}",
      "instance LineUse = ReadLine(input: lines[1])"
    ].join("\n"), "collection-index-geometry-runtime");
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(elementNamed(compiled, "Selected").id)).toMatchObject({
      kind: "line",
      start: { x: 1, y: 2 },
      end: { x: 3, y: 4 }
    });
    expect(result.computedGeometry.get(elementNamed(compiled, "SelectedAlias").id)).toMatchObject({ kind: "point", x: 2.8284271247461903, y: 0 });
  });

  it("evaluates typed dynamic indexes for root points and Module line/path inputs", () => {
    const compiled = compileWithIds([
      "nui 1",
      "const index: number = 1",
      "point A = coordinate(x: 1, y: 2)",
      "point B = coordinate(x: 3, y: 4)",
      "line AB = segment(start: A, end: B)",
      "const points: point[] = [A, B]",
      "const lines: line[] = [AB, AB]",
      "const paths: path[] = lines",
      "line Selected = segment(start: points[index], end: points[index - 1])",
      "module ReadPath(input: path) {",
      "  line Shifted = offset(sources: [input], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)",
      "}",
      "instance PathUse = ReadPath(input: paths[index])"
    ].join("\n"), "collection-index-geometry-dynamic-runtime");
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(elementNamed(compiled, "Selected").id)).toMatchObject({
      kind: "line",
      start: { x: 3, y: 4 },
      end: { x: 1, y: 2 }
    });
    expect(result.computedGeometry.get(elementNamed(compiled, "Shifted").id)).toMatchObject({
      kind: "offsetLine",
      start: { x: 0.29289321881345254, y: 2.7071067811865475 },
      end: { x: 2.2928932188134525, y: 4.707106781186548 }
    });
  });

  it("reports the established invalid-index error for a dynamic geometry index", () => {
    const compiled = compileWithIds([
      "nui 1",
      "const badIndex: number = -1",
      "point A = coordinate(x: 1, y: 2)",
      "const points: point[] = [A]",
      "line Selected = segment(start: points[badIndex], end: A)"
    ].join("\n"), "collection-index-geometry-invalid-runtime");
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual(expect.arrayContaining([
      expect.objectContaining({ message: expect.stringContaining("evaluation-collection-index-invalid") })
    ]));
    expect(result.computedGeometry.get(elementNamed(compiled, "Selected").id)).toBeUndefined();
  });

  it("evaluates point geometry value-for members lazily through indexed consumers", () => {
    const compiled = compileWithIds([
      "nui 1",
      "point A = coordinate(x: 1, y: 2)",
      "point B = coordinate(x: 3, y: 4)",
      "const points: point[] = [A, B]",
      "const mapped: point[] = for item in points { item }",
      "line Selected = segment(start: mapped[0], end: mapped[1])"
    ].join("\n"), "geometry-value-for-point-runtime");
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(elementNamed(compiled, "Selected").id)).toMatchObject({
      kind: "line",
      start: { x: 1, y: 2 },
      end: { x: 3, y: 4 }
    });
    expect(compiled.geometryValueProgram?.filter((entry) => entry.lazy)).toHaveLength(2);
    expect(new Set(compiled.geometryValueProgram?.filter((entry) => entry.lazy).map((entry) => JSON.stringify(entry.occurrence))).size).toBe(2);
  });

  it("maps coordinate point members through direct binders without drawable identity", () => {
    const compiled = compileWithIds([
      "nui 1",
      "const points: point[] = [(1, 2), (3, 4)]",
      "const mapped: point[] = for item in points { item }",
      "line Selected = segment(start: mapped[0], end: mapped[1])"
    ].join("\n"), "geometry-value-for-coordinate-runtime");
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(elementNamed(compiled, "Selected").id)).toMatchObject({
      kind: "line",
      start: { x: 1, y: 2 },
      end: { x: 3, y: 4 }
    });
    const lazyOccurrences = compiled.geometryValueProgram?.filter((entry) => entry.lazy) ?? [];
    expect(lazyOccurrences.map((entry) => entry.occurrence.mappedMemberIndex)).toEqual([0, 1]);
    expect(lazyOccurrences.every((entry) => !Object.hasOwn(entry.occurrence, "elementId"))).toBe(true);
  });

  it("resolves coordinate point properties inside an existing pure geometry construction", () => {
    const compiled = compileAuthored([
      "nui 1",
      "const points: point[] = [(1, 2), (3, 4)]",
      "const mapped: point[] = for item in points { coordinate(x: item#x + 10, y: item#y - 1) }",
      "line Selected = segment(start: mapped[0], end: mapped[1])"
    ].join("\n"), "geometry-value-for-coordinate-property-runtime");
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(elementNamed(compiled, "Selected").id)).toMatchObject({
      kind: "line",
      start: { x: 11, y: 1 },
      end: { x: 13, y: 3 }
    });
  });

  it("reuses pure geometry if and match expressions inside coordinate value-for bodies", () => {
    const compiled = compileAuthored([
      "nui 1",
      "const points: point[] = [(1, 2), (3, 4)]",
      "const enabled: boolean = true",
      "const side: choice(left, right) = @left",
      "const mappedIf: point[] = for item in points { if (enabled) { item } else { coordinate(x: item#x, y: item#y) } }",
      "const mappedMatch: point[] = for item in points { match side { @left => item @right => coordinate(x: item#x, y: item#y) } }",
      "line Selected = segment(start: mappedIf[0], end: mappedMatch[1])"
    ].join("\n"), "geometry-value-for-control-flow-runtime");
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(elementNamed(compiled, "Selected").id)).toMatchObject({
      kind: "line",
      start: { x: 1, y: 2 },
      end: { x: 3, y: 4 }
    });
  });

  it("remaps exported geometry value-for collections independently per Module instance", () => {
    const compiled = compileAuthored([
      "nui 1",
      "module MapPoints(input: point[]) {",
      "  const mapped: point[] = for item in input { coordinate(x: item#x + 1, y: item#y) }",
      "  export { mapped: mapped }",
      "}",
      "const first: point[] = [(1, 2), (3, 4)]",
      "const second: point[] = [(10, 20), (30, 40)]",
      "instance A = MapPoints(input: first)",
      "instance B = MapPoints(input: second)",
      "const secondIndex: number = 1",
      "line UseA = segment(start: A.mapped[0], end: A.mapped[secondIndex])",
      "line UseB = segment(start: B.mapped[0], end: B.mapped[1])",
      "const Remapped: point[] = for item in A.mapped { coordinate(x: item#x + 100, y: item#y) }",
      "line UseAgain = segment(start: Remapped[0], end: Remapped[1])"
    ].join("\n"), "geometry-value-for-module-runtime");
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(elementNamed(compiled, "UseA").id)).toMatchObject({
      kind: "line",
      start: { x: 2, y: 2 },
      end: { x: 4, y: 4 }
    });
    expect(result.computedGeometry.get(elementNamed(compiled, "UseB").id)).toMatchObject({
      kind: "line",
      start: { x: 11, y: 20 },
      end: { x: 31, y: 40 }
    });
    const rust = evaluationPayloadToResult(evaluateWithProvidedRust(compiled.document!.elements, buildEvaluationOptions({
      compiledDocument: compiled as LastGoodDslDocument, evaluationLimitIndex: compiled.document!.evaluationLimitIndex
    })));
    expect(rust.errors).toEqual([]);
    expect(rust.computedGeometry.get(elementNamed(compiled, "UseA").id)).toMatchObject({
      kind: "line", start: { x: 2, y: 2 }, end: { x: 4, y: 4 }
    });
    expect(rust.computedGeometry.get(elementNamed(compiled, "UseB").id)).toMatchObject({
      kind: "line", start: { x: 11, y: 20 }, end: { x: 31, y: 40 }
    });
    for (const evaluated of [result, rust]) {
      expect(evaluated.computedGeometry.get(elementNamed(compiled, "UseAgain").id)).toMatchObject({
        kind: "line", start: { x: 102, y: 2 }, end: { x: 104, y: 4 }
      });
    }
    const mappedOccurrences = [...(result.computedGeometryValues?.values() ?? [])]
      .filter((entry) => entry.occurrence.mappedMemberIndex !== undefined);
    expect(new Set(mappedOccurrences.map((entry) => entry.occurrence.instancePath.join("/"))).size).toBe(3);
  });

  it.each(["A::out[0]", "A#out[0]", "A?.out[0]", "A.hidden[0]", "A.out[false]", "A.scalar[0]"])(
    "refuses invalid authored Module collection geometry operands: %s", (operand) => {
      const compiled = compileAuthored([
        "nui 1",
        "module Make() {",
        "  const out: point[] = [(1, 2)]",
        "  const hidden: point[] = [(9, 9)]",
        "  const scalar: number[] = [3]",
        "  export { out: out, scalar: scalar }",
        "}",
        "instance A = Make()",
        `line Use = segment(start: ${operand}, end: (10, 0))`
      ].join("\n"), "authored-module-collection-geometry-negative");
      expect(compiled.diagnostics.some(diagnostic => diagnostic.severity === "error")).toBe(true);
    }
  );

  it("preserves line[] and path[] value-for interfaces through line consumers", () => {
    const compiled = compileWithIds([
      "nui 1",
      "line Base = segment(start: (0, 0), end: (10, 0))",
      "const lines: line[] = [Base]",
      "const mappedLines: line[] = for item in lines { item }",
      "const mappedPaths: path[] = for item in lines { item }",
      "line Selected = offset(sources: [mappedLines[0]], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)",
      "module Read(input: path) {",
      "  line FromPath = offset(sources: [input], distance: 2, side: @left, closed: false, suppressTrimWarnings: false)",
      "}",
      "instance Use = Read(input: mappedPaths[0])"
    ].join("\n"), "geometry-value-for-line-path-runtime");
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(elementNamed(compiled, "Selected").id)).toMatchObject({ kind: "offsetLine" });
    expect(result.computedGeometry.get(compiled.document!.elements.find((element) => element.name === "FromPath")!.id)).toMatchObject({ kind: "offsetLine" });
  });

  it("carries a concrete choice geometry property through module scalar runtime lowering", () => {
    const compiled = compileAuthored([
      "nui 1",
      "module M() {",
      "  arc A = arc(center: (0, 0), radius: 40, start: 15, end: 155, direction: @clockwise)",
      "  const direction: choice(counterclockwise, clockwise) = A#direction",
      "  arc B = arc(center: (0, 0), radius: 20, start: 15, end: 155, direction: direction)",
      "}",
      "instance X = M()"
    ].join("\n"));
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(elementNamed(compiled, "B").id)).toMatchObject({ sweepAngleDeg: -220 });
  });

  it("lowers an ordinary document geometry property in a module argument", () => {
    const compiled = compileAuthored([
      "nui 1",
      "point Base = coordinate(x: 10, y: 0)",
      "module M(width: number) {",
      "  point P = coordinate(x: width, y: 0)",
      "}",
      "instance X = M(width: Base#x)"
    ].join("\n"));
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(elementNamed(compiled, "P").id)).toMatchObject({ x: 10 });
  });

  it("materializes quoted module text templates from resolved semantic holes", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module M(label: string) {",
      '  text T = label(text: "value=${label}", anchor: none, size: 3)',
      "}",
      'instance A = M(label: "A")',
      'instance B = M(label: "B")'
    ].join("\n"));
    expectValid(compiled);
    expect(compiled.materializedTextTemplates).toHaveLength(2);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(compiled.document!.elements.filter((element) => element.name === "T").map((element) => result.computedGeometry.get(element.id))).toEqual([
      expect.objectContaining({ kind: "text", text: "value=A" }),
      expect.objectContaining({ kind: "text", text: "value=B" })
    ]);
  });

  it("escapes Module-local scalar carries independently for each instance", () => {
    const compiled = compileAuthored([
      "nui 1",
      "module Counter(start: number) {",
      "  for i in range(min: 0, max: 0, step: 1) carry total: number = start {",
      "    next total = total + 1",
      "  }",
      "  const result: number = total",
      "  export { result: result }",
      "}",
      "instance A = Counter(start: 10)",
      "instance B = Counter(start: 20)",
      "const first: number = A.result",
      "const second: number = B.result"
    ].join("\n"), "module-scalar-carry");
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const carryPlans = [...(compiled.bindingVersions?.immutableForGroups?.values() ?? [])]
      .flatMap((plan) => plan.carries);
    expect(carryPlans).toHaveLength(2);
    const sourceCarry = compiled.moduleSemanticAnalysis?.definitions
      .find((definition) => definition.name === "Counter")?.immutableCarries?.[0];
    expect(sourceCarry).toBeDefined();
    if (!sourceCarry) throw new Error("expected the Module source carry semantic");
    const sourceNextBindingId = `binding:next:${sourceCarry.statementId}:${sourceCarry.nextStatementIndex}`;
    const instances = ["A", "B"].map((name) => {
      const instance = compiled.moduleSemanticAnalysis?.instances.find((candidate) => candidate.name === name);
      if (!instance) throw new Error(`missing Module instance ${name}`);
      const loop = compiled.document!.elements.find((element) => element.type === "forGroup" &&
        compiled.moduleMaterialization?.originByRuntimeElementId.get(element.id)?.instancePath.includes(instance.statementId));
      if (!loop || loop.type !== "forGroup") throw new Error(`missing materialized carry loop for ${name}`);
      const instancePath = compiled.moduleMaterialization?.originByRuntimeElementId.get(loop.id)?.instancePath;
      if (!instancePath) throw new Error(`missing materialized instance path for ${name}`);
      const executionOwner = compiled.moduleForGroupExecutionOwnerByElementId?.get(loop.id);
      if (!executionOwner) throw new Error(`missing projected execution owner for ${name}`);
      return {
        carryId: moduleCarryBindingIdFor(instancePath, sourceCarry.bindingId),
        nextBindingId: moduleCarryBindingIdFor(instancePath, sourceNextBindingId),
        executionOwner
      };
    });
    expect(new Set(carryPlans.map((carry) => carry.bindingId))).toEqual(new Set(instances.map((instance) => instance.carryId)));
    expect(new Set(carryPlans.map((carry) => carry.nextBindingId))).toEqual(new Set(instances.map((instance) => instance.nextBindingId)));
    expect(new Set(instances.map((instance) => instance.executionOwner.ownerStatementId)).size).toBe(2);
    expect(new Set(instances.map((instance) => instance.executionOwner.scopeId)).size).toBe(2);
    expect(new Set(instances.map((instance) => instance.executionOwner.iterationBindingId)).size).toBe(2);
    expect(carryPlans.every((carry) => carry.bindingId.startsWith("module-binding:") && carry.nextBindingId?.startsWith("module-binding:"))).toBe(true);
    expect(carryPlans.some((carry) => carry.bindingId === sourceCarry.bindingId || carry.nextBindingId === sourceNextBindingId)).toBe(false);
    const valueFor = (name: string) => {
      const binding = compiled.bindingAnalysis?.catalog.bindings.find((candidate) => candidate.name === name);
      return binding ? result.computedScalarBindings?.get(binding.id) : undefined;
    };
    expect(valueFor("first")).toMatchObject({ status: "ok", value: { kind: "number", value: 11 } });
    expect(valueFor("second")).toMatchObject({ status: "ok", value: { kind: "number", value: 21 } });
  });

  it("indexes escaped Module collection carries with their final value (SAY-474)", () => {
    const evaluateRootValues = (source: string, prefix: string, expected: Record<string, number>) => {
      const compiled = compileAuthored(source, prefix);
      expectValid(compiled);
      const evaluated = evaluateCompiled(compiled);
      expect(evaluated.errors).toEqual([]);
      for (const [name, value] of Object.entries(expected)) {
        const binding = compiled.bindingAnalysis?.catalog.bindings.find((candidate) => candidate.name === name);
        expect(binding, `missing scalar binding ${name}`).toBeDefined();
        expect(binding && evaluated.computedScalarBindings?.get(binding.id)).toMatchObject({
          status: "ok",
          value: { kind: "number", value }
        });
      }
      return expected;
    };

    evaluateRootValues([
      "nui 1",
      "module M() {",
      "  for i in range(min: 0, max: 0, step: 1) carry a: number[] = [1] {",
      "    next a = a",
      "  }",
      "  const output: number = a[0]",
      "  export { output: output }",
      "}",
      "instance A = M()",
      "const result: number = A.output"
    ].join("\n"), "say474-self-carry", { result: 1 });

    evaluateRootValues([
      "nui 1",
      "module M() {",
      "  for i in range(min: 0, max: 0, step: 1) carry a: number[] = [1] carry b: number[] = [2] {",
      "    next a = b",
      "    next b = a",
      "  }",
      "  const output: number = a[0]",
      "  export { output: output }",
      "}",
      "instance A = M()",
      "const result: number = A.output"
    ].join("\n"), "say474-swap", { result: 2 });

    const plainNamedSwap = evaluateRootValues([
      "nui 1",
      "module M() {",
      "  for i in range(min: 0, max: 0, step: 1) carry a: number[] = [10, 11] carry b: number[] = [20, 21, 22] {",
      "    next a = b",
      "    next b = a",
      "  }",
      "  const selected: number = a[2]",
      "  const itemCount: number = a.length",
      "  export { selected: selected, itemCount: itemCount }",
      "}",
      "instance A = M()",
      "const result: number = A.selected",
      "const count: number = A.itemCount"
    ].join("\n"), "say474-asymmetric-plain", { result: 22, count: 3 });

    const decoratedNamedSwap = evaluateRootValues([
      "nui 1",
      "// Root comment before an unrelated scalar.",
      "const unrelatedRoot: number = 99",
      "",
      "module CollectionBox() {",
      "  // This local does not participate in the carry.",
      "  const unrelatedLocal: number = 7",
      "",
      "  for stepIndex in range(min: 0, max: 0, step: 1) carry leftItems: number[] = [10, 11] carry rightItems: number[] = [20, 21, 22] {",
      "    next leftItems = rightItems",
      "    next rightItems = leftItems",
      "  }",
      "  const selected: number = leftItems[2]",
      "  const itemCount: number = leftItems.length",
      "  export { selected: selected, itemCount: itemCount }",
      "}",
      "instance RenamedInstance = CollectionBox()",
      "const result: number = RenamedInstance.selected",
      "const count: number = RenamedInstance.itemCount"
    ].join("\n"), "say474-asymmetric-renamed", { result: 22, count: 3 });
    expect(decoratedNamedSwap).toEqual(plainNamedSwap);

    evaluateRootValues([
      "nui 1",
      "module OrdinaryCollections() {",
      "  const original: number[] = [4, 5]",
      "  const alias: number[] = original",
      "  const selected: number = alias[1]",
      "  const itemCount: number = alias.length",
      "  export { selected: selected, itemCount: itemCount }",
      "}",
      "instance Ordinary = OrdinaryCollections()",
      "const result: number = Ordinary.selected",
      "const count: number = Ordinary.itemCount"
    ].join("\n"), "say474-ordinary-collection", { result: 5, count: 2 });

    const rootControl = compileAuthored([
      "nui 1",
      "for i in range(min: 0, max: 0, step: 1) carry items: number[] = [1] {",
      "  next items = items",
      "}",
      "const result: number = items[0]"
    ].join("\n"), "say474-root-control");
    expectValid(rootControl);
    const rootEvaluation = evaluateCompiled(rootControl);
    expect(rootEvaluation.errors).toEqual([]);
    const rootResult = rootControl.bindingAnalysis?.catalog.bindings.find((candidate) => candidate.name === "result");
    expect(rootResult ? rootEvaluation.computedScalarBindings?.get(rootResult.id) : undefined).toMatchObject({
      status: "ok",
      value: { kind: "number", value: 1 }
    });
  });

  it("escapes Module-local geometry carries through instance materialization", () => {
    const compiled = compileAuthored([
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 20, y: 0)",
      "module Cursor(start: point) {",
      "  for i in range(min: 0, max: 0, step: 1) carry cursor: point = start {",
      "    line Edge = segment(start: cursor, end: (10, 0))",
      "    next cursor = Edge#end",
      "  }",
      "  const x: number = cursor#x",
      "  export { x: x }",
      "}",
      "instance One = Cursor(start: A)",
      "instance Two = Cursor(start: B)",
      "const first: number = One.x",
      "const second: number = Two.x"
    ].join("\n"), "module-geometry-carry");
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const valueFor = (name: string) => {
      const binding = compiled.bindingAnalysis?.catalog.bindings.find((candidate) => candidate.name === name);
      return binding ? result.computedScalarBindings?.get(binding.id) : undefined;
    };
    expect(valueFor("first")).toMatchObject({ status: "ok", value: { kind: "number", value: 10 } });
    expect(valueFor("second")).toMatchObject({ status: "ok", value: { kind: "number", value: 10 } });
  });

});

it("#2320 admits optional geometry, record and collection roles through the existing lazy runtime", () => {
  const cases = [
    { name: "presentPathResult", receiver: "presentPath", member: "length", marker: "?#", value: 10 },
    { name: "absentPathResult", receiver: "absentPath", member: "length", marker: "?#", value: 17 },
    { name: "presentListResult", receiver: "presentList", member: "length", marker: "?.", value: 3 },
    { name: "absentListResult", receiver: "absentList", member: "length", marker: "?.", value: 17 },
    { name: "presentRecordResult", receiver: "presentRecord", member: "width", marker: "?.", value: 21 },
    { name: "absentRecordResult", receiver: "absentRecord", member: "width", marker: "?.", value: 17 }
  ] as const;
  const compiled = compileAuthored([
    "nui 1",
    "line Base = segment(start: (0, 0), end: (10, 0))",
    "const presentPath: path? = Base",
    "const absentPath: path? = none",
    "const presentList: number[]? = [1, 2, 3]",
    "const absentList: number[]? = none",
    "record Size(width: number)",
    "const presentRecord: Size? = Size(width: 21)",
    "const absentRecord: Size? = none",
    ...cases.map(({ name, receiver, member, marker }) => `const ${name}: number = ${receiver}${marker}${member} ?? 17`)
  ].join("\n"), "issue-2320-optional-roles");
  expectValid(compiled);
  const catalog = compiled.bindingAnalysis!.catalog;
  const program = compiled.scalarProgram!;
  const rewrittenById = new Map<string, typeof program.statements[number]>();
  for (const { name, receiver, member, marker } of cases) {
    const binding = catalog.bindings.find(c => c.name === name);
    const source = program.statements.find(c => c.bindingId === binding?.id);
    const initializer = source?.declaration.initializer;
    const receiverDeclaration = compiled.statements.find(statement => statement.name === receiver);
    if (receiverDeclaration?.kind !== "typedDeclaration") throw new Error("Expected a typed optional receiver");
    const receiverType = receiverDeclaration.valueType;
    if (!source || initializer?.kind !== "binary" || initializer.left.kind !== "optionalMember" || !initializer.left.target) {
      throw new Error("Expected the exact compiled optional target");
    }
    const left = initializer.left;
    const start = left.span.start;
    const check = (operator: string) => {
      const text = " ".repeat(start) + `${receiver}${operator}${member} ?? 17`;
      const parsed = parseScalarExpression(text, { start, end: text.length }, { rolePostfix: true });
      expect(parsed.diagnostics).toEqual([]);
      if (!parsed.ast) throw new Error("Expected a staged authored chain");
      return typecheckScalarExpression(parsed.ast, {
        expectedType: { kind: "number" },
        references: [],
        optionalMemberReferences: new Map([[start, { receiverType, memberType: { kind: "number" }, target: left.target }]])
      });
    };
    const accepted = check(marker);
    expect(accepted.diagnostics).toEqual([]);
    expect(accepted.typed).toEqual(initializer);
    expect(check(marker === "?#" ? "?." : "?#").type).toBeNull();
    expect(check(marker === "?#" ? "#" : ".").type).toBeNull();
    rewrittenById.set(source.bindingId, { ...source, declaration: { ...source.declaration, initializer: accepted.typed } });
  }
  const evaluated = evaluateCompiled({ ...compiled, scalarProgram: {
    ...program, statements: program.statements.map(statement => rewrittenById.get(statement.bindingId) ?? statement)
  } });
  expect(evaluated.errors).toEqual([]);
  for (const { name, value } of cases) {
    const id = catalog.bindings.find(candidate => candidate.name === name)?.id;
    expect(evaluated.computedScalarBindings?.get(id!)).toMatchObject({ status: "ok", value: { kind: "number", value } });
  }
});

it("#2320 keeps a scalar collection's zero-based index and exact typed binding", () => {
  const compiled = compileWithIds([
    "nui 1",
    "const items: number[] = [4, 8, 15]",
    "const i: number = 1",
    "const selected: number = items[i]"
  ].join("\n"), "issue-2320-authored-index");
  expectValid(compiled);
  const program = compiled.scalarProgram!;
  const bindingId = (name: string) => compiled.bindingAnalysis!.catalog.bindings.find(candidate => candidate.name === name)!.id;
  const original = program.statements.find(statement => statement.bindingId === bindingId("selected"))!;
  const existing = original.declaration.initializer;
  if (existing.kind !== "collectionIndex" || existing.collectionValueId === null || existing.targetSourceOrder === null) {
    throw new Error("Expected actual compiler-owned collection authority");
  }
  expect(existing.index).toMatchObject({ kind: "reference", bindingId: bindingId("i") });
  const start = existing.span.start;
  const text = " ".repeat(start) + "items[i]";
  const parsed = parseScalarExpression(text, { start, end: text.length }, { rolePostfix: true });
  if (!parsed.ast) throw new Error("Expected authored index syntax");
  const result = typecheckScalarExpression(parsed.ast, {
    expectedType: { kind: "number" },
    references: [
      { kind: "resolvedCollectionIndex", collectionValueId: existing.collectionValueId,
        collectionLength: existing.collectionLength, targetSourceOrder: existing.targetSourceOrder, type: { kind: "number" } },
      { kind: "resolvedType", bindingId: bindingId("i"), type: { kind: "number" } }
    ]
  });
  expect(result.diagnostics).toEqual([]);
  expect(result.typed).toEqual(existing);
  const evaluated = evaluateCompiled({ ...compiled, scalarProgram: {
    ...program,
    statements: program.statements.map(statement => statement === original
      ? { ...statement, declaration: { ...statement.declaration, initializer: result.typed } }
      : statement)
  } });
  expect(evaluated.errors).toEqual([]);
  expect(evaluated.computedScalarBindings?.get(original.bindingId)).toMatchObject({
    status: "ok", value: { kind: "number", value: 8 }
  });
});

it("#2320 keeps a geometry collection read tied to the exact typed occurrence", () => {
  const compiled = compileAuthored([
    "nui 1",
    "point A = coordinate(x: 4, y: 5)",
    "point B = coordinate(x: 12, y: 15)",
    "const points: point[] = [A, B]",
    "const i: number = 1",
    "const pickedX: number = points[i]#x"
  ].join("\n"), "issue-2320-geometry-occurrence");
  expectValid(compiled);
  const program = compiled.scalarProgram!;
  const bindingId = (name: string) => compiled.bindingAnalysis!.catalog.bindings.find(candidate => candidate.name === name)!.id;
  const original = program.statements.find(statement => statement.bindingId === bindingId("pickedX"))!;
  const existing = original.declaration.initializer;
  const target = existing.kind === "geometryProperty" ? existing.geometryCollectionPropertyArgument?.target : undefined;
  if (existing.kind !== "geometryProperty" || target?.kind !== "geometryCollectionIndex" ||
      existing.targetSourceOrder === null || !existing.geometryCollectionDeclaredMemberType) {
    throw new Error("Expected the real compiler's geometry collection authority");
  }
  expect(target.index).toMatchObject({ kind: "reference", bindingId: bindingId("i") });
  const start = existing.span.start;
  const check = (access: string, validRoles: boolean) => {
    const text = " ".repeat(start) + access;
    const parsed = parseScalarExpression(text, { start, end: text.length }, { rolePostfix: true });
    if (!parsed.ast) throw new Error("Expected authored geometry index syntax");
    return typecheckScalarExpression(parsed.ast, {
      expectedType: { kind: "number" },
      references: validRoles ? [{ kind: "resolvedType", bindingId: bindingId("i"), type: { kind: "number" } }] : [],
      geometryPropertyReferences: new Map([[start, {
        kind: "geometryCollectionIndex", target: { ...target, index: null },
        declaredMemberGeometryType: existing.geometryCollectionDeclaredMemberType!,
        targetSourceOrder: existing.targetSourceOrder!, property: "x", type: { kind: "number" }
      }]])
    });
  };
  const checked = check("points[i]#x", true);
  expect(checked.diagnostics).toEqual([]);
  expect(checked.typed).toEqual(existing);
  expect(check("points[i].x", false).type).toBeNull();
  expect(check("points[i]?#x", false).type).toBeNull();
  const evaluated = evaluateCompiled({ ...compiled, scalarProgram: {
    ...program,
    statements: program.statements.map(statement => statement === original
      ? { ...statement, declaration: { ...statement.declaration, initializer: checked.typed } }
      : statement)
  } });
  expect(evaluated.errors).toEqual([]);
  expect(evaluated.computedScalarBindings?.get(original.bindingId)).toMatchObject({
    status: "ok", value: { kind: "number", value: 12 }
  });
});

it("#2320 uses a nested Module's selected public geometry as a literal collection member", () => {
  const source = [
    "nui 1",
    "module Inner(turn: number) {",
    "  line Edge = polar(start: (0, 0), angle: turn, length: 33)",
    "  line Private = polar(start: (0, 0), angle: 90, length: 33)",
    "  export { Edge: Edge }",
    "}",
    "module Outer(turn: number) {",
    "  line Seed = polar(start: (0, 0), angle: 0, length: 33)",
    "  instance Child = Inner(turn: turn)",
    "  const paths: path[] = [Seed, Child.Edge]",
    "  const Selected: path = paths[1]",
    "  export { Selected: Selected }",
    "}",
    "instance One = Outer(turn: 23)",
    "instance Two = Outer(turn: 47)",
    "line Axis = polar(start: (0, 50), angle: 7, length: 33)",
    "point Result = coordinate(x: lineAngle(One.Selected#start, Axis#start), y: lineAngle(Two.Selected#start, Axis#start))"
  ].join("\n");
  const compiled = compileAuthored(source, "literal-module-export");
  expect(compiled.diagnostics).toEqual([]);
  const elements = compiled.document!.elements;
  const expected = elements.find(item => item.name === "Result")!;
  const options = buildEvaluationOptions({ compiledDocument: compiled as LastGoodDslDocument, evaluationLimitIndex: compiled.document!.evaluationLimitIndex });
  const ts = evaluateElements(elements, options);
  const rust = evaluationPayloadToResult(evaluateWithProvidedRust(elements, options));
  for (const evaluation of [ts, rust]) {
    expect(evaluation.errors).toEqual([]);
    const point = evaluation.computedGeometry.get(expected.id);
    expect(point?.kind).toBe("point");
    if (point?.kind !== "point") throw new Error("Expected the measured output point");
    expect(point.x).toBeCloseTo(16, 9);
    expect(point.y).toBeCloseTo(40, 9);
  }
  for (const invalid of ["Child::Edge", "Child.Private", "Child.Missing"]) {
    const rejected = compileAuthored(source.replace("Child.Edge", invalid), "invalid-literal-module-export");
    expect(rejected.diagnostics.some(d => d.severity === "error")).toBe(true);
  }
});

it.each([
  ["R?.width", 21], ["R ?.width", 21], ["(R) ?.width", 21],
  ["L?#length", 5], ["L ?#length", 5], ["(L) ?#length", 5],
  ["items ?.length", 2], ["R ?#width", null], ["L ?.length", null]
] as const)("#2320 keeps spacing before the guarded operator on the canonical authored path: %s", (expression, expected) => {
  const compiled = compileWithIds([
    "nui 1", "line Edge = segment(start: (0, 0), end: (3, 4))", "const L: path? = Edge",
    "record Size(width: number)", "const R: Size? = Size(width: 21)", "const items: number[]? = [1, 2]",
    `const result: number = ${expression} ?? 0`
  ].join("\n"), "issue-2320-guarded-trivia");
  if (expected === null) {
    expect(compiled.diagnostics.some(diagnostic => diagnostic.severity === "error")).toBe(true);
    return;
  }
  expectValid(compiled);
  const id = compiled.bindingAnalysis!.catalog.bindings.find(candidate => candidate.name === "result")!.id;
  const evaluated = evaluateCompiled(compiled);
  expect(evaluated.errors).toEqual([]);
  expect(evaluated.computedScalarBindings?.get(id)).toMatchObject({ status: "ok", value: { kind: "number", value: expected } });
});

it.each([
  ["extract", "extract Pieces(source: Edge, parts: [Whole: start..end])", 5],
  ["transformCopy", "transformCopy Pieces(startPoint: (0, 0), scale: 2, parts: [Whole: Edge])", 10]
] as const)("#2320 resolves generated %s parts through typed geometry literals", (_kind, declaration, length) => {
  const source = [
    "nui 1", "line Edge = segment(start: (0, 0), end: (3, 4))", declaration,
    "const edges: path[] = [Pieces.Whole]",
    "const measured: number = edges[0]#length", "point Result = coordinate(x: edges.length, y: measured)"
  ].join("\n");
  const compiled = compileWithIds(source, "issue-2320-generated-array");
  expectValid(compiled);
  const elements = compiled.document!.elements;
  const result = elements.find(item => item.name === "Result")!;
  const options = buildEvaluationOptions({ compiledDocument: compiled as LastGoodDslDocument, evaluationLimitIndex: compiled.document!.evaluationLimitIndex });
  for (const evaluation of [evaluateElements(elements, options),
    evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
    expect(evaluation.errors).toEqual([]);
    expect(evaluation.computedGeometry.get(result.id)).toMatchObject({ kind: "point", x: 1, y: length });
  }
  for (const invalid of ["Pieces::Whole", "Pieces.Missing", "Edge.Whole"]) {
    const rejected = compileWithIds(source.replace("Pieces.Whole", invalid), "issue-2320-invalid-generated-array");
    expect(rejected.diagnostics.some(diagnostic => diagnostic.severity === "error")).toBe(true);
  }
});

const moduleGeometryParameterArraySource = [
  "nui 1",
  "line Edge = segment(start: (3, 4), end: (13, 4))",
  "module M(P: path) {",
  "  const edges: path[] = [P]",
  "  const ends: point[] = [P#end]",
  "  const Count: number = edges.length + ends.length",
  "  const EndX: number = ends[0]#x",
  "  export { Count: Count, EndX: EndX }",
  "}",
  "instance Use = M(P: Edge)",
  "point Output = coordinate(x: Use.Count, y: Use.EndX)"
].join("\n");

it("#2320 keeps bare Module geometry parameters, hash endpoints, and genuine collection indices", () => {
  const valid = compileWithIds(moduleGeometryParameterArraySource, "issue-2320-module-param-array");
  expectValid(valid);
  const elements = valid.document!.elements;
  const output = elements.find(item => item.name === "Output")!;
  const options = buildEvaluationOptions({ compiledDocument: valid as LastGoodDslDocument, evaluationLimitIndex: valid.document!.evaluationLimitIndex });
  for (const evaluation of [evaluateElements(elements, options),
    evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
    expect(evaluation.errors).toEqual([]);
    expect(evaluation.computedGeometry.get(output.id)).toMatchObject({ kind: "point", x: 2, y: 13 });
  }
});

it.each([
  ["P", "P.Missing", "Missing"],
  ["P#end", "P.end", "end"],
  ["P", "P.Missing[0]", "Missing"],
  ["P#end", "P.Missing[0]#end", "Missing"],
  ["P", "P[0]", "[0]"],
  ["P#end", "P[0]#end", "[0]"]
] as const)("#2320 rejects %s replaced by %s on a singular Module geometry parameter", (original, invalid, suffix) => {
  const badSource = moduleGeometryParameterArraySource.replace(`[${original}]`, `[${invalid}]`);
  const rejected = compileWithIds(badSource, "issue-2320-module-param-array-rejected");
  expect(rejected.document).toBeNull();
  const errors = rejected.diagnostics.filter(diagnostic => diagnostic.severity === "error");
  expect(errors.some(diagnostic => diagnostic.code === "geometry-array-invalid-member" &&
    diagnostic.physicalSpan?.segments.some(segment => badSource.slice(segment.from, segment.to) === suffix))).toBe(true);
});

it.each([
  ["path", "Edge.Missing[0]"],
  ["point", "Edge.Missing[0]#end"]
] as const)("#2320 does not discard a dotted indexed suffix on an ordinary drawable: %s %s", (type, invalid) => {
  const source = [
    "nui 1", "line Edge = segment(start: (3, 4), end: (13, 4))",
    `const invalid: ${type}[] = [${invalid}]`
  ].join("\n");
  const rejected = compileWithIds(source, "issue-2320-geometry-array-invalid-dot-index");
  expect(rejected.document).toBeNull();
  expect(rejected.diagnostics.some(diagnostic => diagnostic.code === "geometry-array-invalid-member" &&
    diagnostic.physicalSpan?.segments.some(segment => source.slice(segment.from, segment.to) === "Missing"))).toBe(true);
});
