import { describe, expect, it } from "vitest";
import { compileCanonicalText, compileFreshCanonicalText, regenerateCanonicalFromModel } from "@nuinuicad/nui-language/document";
import { emptyDocument } from "@nuinuicad/nui-language";
import { physicalSpanForLogicalRange, propertyBindingOccurrenceKey, queryDslEvaluationResult, recordComputedReceiverKeyFor,
  recordDefaultKeyFor, recordScalarBindingIdFor, recordScalarBindingIdForPath } from "@nuinuicad/nui-language";
import { evaluateScalarProgram } from "./declarationEvaluator";
import { buildRecordImport } from "../../test/issue1439Support";

const compileCanonical = (source: string, authored?: true) => {
  const baseline = regenerateCanonicalFromModel(emptyDocument(), 1, authored);
  const result = compileCanonicalText(baseline, source);
  expect(result.status, JSON.stringify(result.diagnostics)).not.toBe("fatal");
  expect(result.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  return result.doc;
};

const statementIndexNamed = (
  compiled: ReturnType<typeof compileCanonical>,
  name: string
) => compiled.statements.findIndex((statement) => statement.name === name);

const statementIndexOfElementType = (
  compiled: ReturnType<typeof compileCanonical>,
  type: string
) => compiled.statements.findIndex((statement) => statement.kind === "element" && statement.type === type);

describe("SAY-128 record scalar integration", () => {
  it("#2145 keeps equal-valued records, same-span consumers and their lazy field dependencies distinct", () => {
    const compiled = compileCanonical([
      "nui 1", "record Config(amount: number, marked: number)",
      "const a: Config = Config(amount: 12, marked: 101)",
      "const b: Config = Config(amount: 12, marked: 202)",
      "const items: Config?[] = [a, b, none]",
      "const i: number = P#x", "const j: number = 1",
      "const first: number = items[i]?.amount ?? 0",
      "const other: number = items[j]?.amount ?? 0",
      "const marked: number = items[P#x]?.marked ?? 0",
      "point P = coordinate(x: 0, y: 0)"
    ].join("\n"), true);
    const program = compiled.scalarProgram!;
    const catalog = compiled.bindingAnalysis!.catalog.bindings;
    const typed = (name: string) => {
      const binding = catalog.find(entry => entry.name === name)!;
      const initializer = program.statements.find(entry => entry.bindingId === binding.id)!.declaration.initializer;
      if (initializer.kind !== "binary" || initializer.left.kind !== "optionalMember" ||
          initializer.left.target?.kind !== "recordField") throw new Error(`missing Record field on ${name}`);
      return { binding, node: initializer.left, target: initializer.left.target };
    };
    const first = typed("first"), other = typed("other"), marked = typed("marked");
    expect(first.node.receiverSpan).toEqual(other.node.receiverSpan);
    const collections = new Map(program.collectionValues?.map(entry => [entry.valueId, entry]));
    const singletonFor = (entry: ReturnType<typeof typed>) => {
      const field = collections.get(entry.target.collectionValueId);
      if (field?.kind !== "recordField") throw new Error("missing field projection");
      const selected = collections.get(field.sourceValueId);
      if (selected?.kind !== "if" || selected.condition.kind !== "binary" ||
          selected.condition.left.kind !== "collectionIndex") throw new Error("missing checked selection");
      return { field, selected, index: selected.condition.left.index };
    };
    const left = singletonFor(first), right = singletonFor(other), direct = singletonFor(marked);
    expect(first.target.collectionLength).toBe(1);
    expect(other.target.collectionLength).toBe(1);
    expect(left.field.sourceValueId).not.toBe(right.field.sourceValueId);
    expect(left.selected.sourceOrder).toBe(first.target.targetSourceOrder);
    expect(right.selected.sourceOrder).toBe(other.target.targetSourceOrder);
    expect(left.selected.sourceOrder).toBeLessThan(right.selected.sourceOrder);
    expect(left.index).toMatchObject({ kind: "reference", bindingId: catalog.find(entry => entry.name === "i")!.id });
    expect(right.index).toMatchObject({ kind: "reference", bindingId: catalog.find(entry => entry.name === "j")!.id });
    expect(direct.index).toMatchObject({ kind: "geometryProperty", property: "x" });
    expect(direct.field.field.fieldIndex).toBe(1);
    expect(left.field.field.fieldIndex).toBe(0);

    const graph = compiled.typedDependencyGraph!;
    const statementId = (name: string) => compiled.statementMap.statementIdByStatementIndex!
      .get(compiled.statements.findIndex(statement => statement.name === name))!;
    const expectedFieldId = (owner: string, fieldIndex: number) =>
      `record-field-binding:${[statementId(owner), statementId("Config"), String(fieldIndex)]
        .map(part => `${part.length}:${part}`).join("")}`;
    const pointId = compiled.document.elements.find(element => element.name === "P")!.id;
    for (const [entry, select, prerequisite, fieldName, fieldIndex] of [
      [first, left, "i", "amount", 0],
      [other, right, "j", "amount", 0],
      [marked, direct, "geometry", "marked", 1]
    ] as const) {
      const edges = graph.edges.filter(edge => edge.from.id === entry.binding.id);
      const indexId = catalog.find(binding => binding.name === prerequisite)?.id;
      const indexEndpoint = prerequisite === "geometry"
        ? { kind: "geometry-stage", ownerId: pointId, stagePath: ["final"] }
        : { kind: "binding", id: indexId };
      const indexEdge = edges.find(edge => prerequisite === "geometry"
        ? edge.to.kind === "geometry-stage" && edge.to.ownerId === pointId && edge.requiredness === "required"
        : edge.to.id === indexId && edge.requiredness === "required");
      expect(indexEdge).toMatchObject({ to: indexEndpoint, requiredness: "required" });
      expect(indexEdge?.activation).toBeUndefined();

      const selectId = select.field.sourceValueId;
      const guard = (ordinal: 0 | 1, branch: "then" | "else") => ({
        controllerId: `binding:${entry.binding.id}\0collection:${selectId}${ordinal === 1 ? ":index:1" : ""}`,
        branch,
        controllerExpression: expect.objectContaining({
          kind: "binary", operator: "==",
          left: expect.objectContaining({
            kind: "collectionIndex", collectionValueId: `${selectId}:bounds`, collectionLength: 3,
            index: prerequisite === "geometry"
              ? expect.objectContaining({ kind: "geometryProperty", elementId: pointId, property: "x" })
              : expect.objectContaining({ kind: "reference", bindingId: indexId })
          }),
          right: expect.objectContaining({ kind: "numberLiteral", value: ordinal })
        })
      });
      const fieldEdges = edges.filter(edge => edge.to.id.startsWith("record-field-binding:"));
      expect(fieldEdges).toHaveLength(2);
      expect(fieldEdges).toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: "initializer", requiredness: "conditional",
          to: expect.objectContaining({ id: expectedFieldId("a", fieldIndex), name: `a.${fieldName}` }),
          activation: { guards: [guard(0, "then")] }
        }),
        expect.objectContaining({ kind: "initializer", requiredness: "conditional",
          to: expect.objectContaining({ id: expectedFieldId("b", fieldIndex), name: `b.${fieldName}` }),
          activation: { guards: [guard(0, "else"), guard(1, "then")] }
        })
      ]));
      expect(fieldEdges.some(edge => edge.requiredness === "required" || !edge.activation)).toBe(false);
    }
  });

  it("keeps same-name, same-shape saved record definitions nominally distinct", async () => {
    const library = "nui 1\nexport record Inner(value: number)\nexport record Pair(size: Inner)";
    const dependencies = { "first.nui": library, "second.nui": library };
    const source = [
      "nui 1",
      'import "./first.nui" as a',
      'import "./second.nui" as b',
      "const first: a::Pair = a::Pair(size: a::Inner(value: 7))",
      "const second: b::Pair = b::Pair(size: b::Inner(value: 23))",
      "const firstLeaf: number = first.size.value",
      "const secondLeaf: number = second.size.value"
    ].join("\n");
    const result = await buildRecordImport(source, dependencies);
    expect(result.graph.valid).toBe(true);
    expect(result.errors).toEqual([]);
    const saved = [...result.graph.nodes.values()].filter(node => node.documentId !== result.graph.rootDocumentId);
    expect(saved).toHaveLength(2);
    for (const name of ["Pair", "Inner"]) {
      const ids = saved.map(node => node.publicApi.publicEntriesByName.get(name)?.identity);
      expect(ids.every(Boolean)).toBe(true);
      expect(ids[0]).not.toEqual(ids[1]);
    }
    const incompatible = await buildRecordImport(`${source}\nconst wrong: b::Pair = first`, dependencies);
    expect(incompatible.errors).toContainEqual(expect.objectContaining({ severity: "error", line: 8 }));
  });

  it("#1659 evaluates forward computed dependencies independently for each record value", () => {
    const compiled = compileCanonical([
      "nui 1",
      "const allowance: number = 5",
      "record Seam(wide: number = 7) {",
      "  const double: number = self.notch * 2",
      "  const notch: number = self.wide + allowance",
      "}",
      "const first: Seam = Seam()",
      "const second: Seam = Seam(wide: 10)",
      "const alias: Seam = first",
      "const a: number = first.notch",
      "const b: number = alias.double",
      "const c: number = second.notch",
      "const d: number = second.double"
    ].join("\n"));
    const catalog = compiled.bindingAnalysis!.catalog;
    const evaluated = evaluateScalarProgram(compiled.scalarProgram!);
    for (const [name, value] of Object.entries({ a: 12, b: 24, c: 15, d: 30 })) {
      const binding = catalog.bindings.find(candidate => candidate.name === name);
      expect(binding, name).toBeDefined();
      expect(evaluated.resultsByBindingId.get(binding!.id), name)
        .toMatchObject({ status: "ok", value: { kind: "number", value } });
    }
  });

  it.each([
    ["  const a: number = self.a", "binding-cycle"],
    ["  const a: number = self.b\n  const b: number = self.a", "binding-cycle"],
    ["  const a: number = self.missing", "record-computed-invalid-self-member"],
    ["  const a: number = self", "record-computed-bare-self"],
    ["  const a: number = true", "scalar-type-mismatch"]
  ])("#1659 statically rejects an invalid computed definition (%s)", (body, code) => {
    const source = `nui 1\nconst self: number = 99\nrecord Seam(wide: number) {\n${body}\n}`;
    const baseline = regenerateCanonicalFromModel(emptyDocument(), 1);
    const result = compileCanonicalText(baseline, source);
    const issue = result.diagnostics.find(issue => issue.code === code);
    expect(issue, JSON.stringify(result.diagnostics)).toBeDefined();
    const span = issue?.physicalSpan?.segments[0];
    expect(span && source.slice(span.from, span.to)).toBeTruthy();
    expect(issue?.line).toBeGreaterThan(3);
  });

  it("lowers constructor fields once, reuses them through aliases, and preserves source program order", () => {
    const compiled = compileCanonical([
      "nui 1",
      "record Config(amount: number, label: string, enabled: boolean)",
      'const config: Config = Config(enabled: true, label: "ok", amount: 12)',
      "const alias: Config = config",
      "const width: number = alias.amount + 1"
    ].join("\n"));

    const catalog = compiled.bindingAnalysis!.catalog;
    const byName = new Map(catalog.bindings.map((binding) => [binding.name, binding] as const));
    const amount = byName.get("config.amount")!;
    const label = byName.get("config.label")!;
    const enabled = byName.get("config.enabled")!;
    const width = byName.get("width")!;

    expect(amount).toMatchObject({ declaredType: { kind: "number" }, resolutionMode: "preResolvedOnly", catalogOrder: "source" });
    expect(label).toMatchObject({ declaredType: { kind: "string" }, resolutionMode: "preResolvedOnly", catalogOrder: "source" });
    expect(enabled).toMatchObject({ declaredType: { kind: "boolean" }, resolutionMode: "preResolvedOnly", catalogOrder: "source" });
    expect(byName.has("alias.amount")).toBe(false);
    expect(byName.has("alias.label")).toBe(false);
    expect(byName.has("alias.enabled")).toBe(false);

    expect(compiled.scalarProgram!.statements.map((statement) => catalog.bindingsById.get(statement.bindingId)?.name)).toEqual([
      "config.amount",
      "config.label",
      "config.enabled",
      "width"
    ]);
    expect(compiled.scalarProgram!.statements.find((statement) => statement.bindingId === width.id)?.declaration.initializer).toMatchObject({
      kind: "binary",
      left: { kind: "reference", name: "alias.amount", bindingId: amount.id }
    });

    const evaluated = evaluateScalarProgram(compiled.scalarProgram!);
    expect(evaluated.resultsByBindingId.get(amount.id)).toEqual({
      status: "ok",
      type: { kind: "number" },
      value: { kind: "number", value: 12 }
    });
    expect(evaluated.resultsByBindingId.get(label.id)).toEqual({
      status: "ok",
      type: { kind: "string" },
      value: { kind: "string", value: "ok" }
    });
    expect(evaluated.resultsByBindingId.get(enabled.id)).toEqual({
      status: "ok",
      type: { kind: "boolean" },
      value: { kind: "boolean", value: true }
    });
    expect(evaluated.resultsByBindingId.get(width.id)).toEqual({
      status: "ok",
      type: { kind: "number" },
      value: { kind: "number", value: 13 }
    });
  });

  it.each([undefined, true] as const)("uses record scalar fields in property, condition, text, construction, layout, and output contexts (authored: %s)", (authored) => {
    const compiled = compileCanonical([
      "nui 1",
      "record Config(amount: number, label: string, enabled: boolean)",
      'const config: Config = Config(amount: 12, label: "ok", enabled: true)',
      "const alias: Config = config",
      "point P = coordinate(x: alias.amount, y: 0)",
      "line Shape = polyline(points: [(0,0),(1,0),(1,1)], closed: alias.enabled)",
      "if (alias.enabled) {",
      '  text T = label(text: "label ${alias.label}", anchor: none, size: 3)',
      "}",
      "layout L(scale: alias.amount) {",
      "}",
      "print Paper(layout: L, layers: [default], paper: a4, overlap: alias.amount)",
      "svg Vector(layout: L, layers: [default], margin: alias.amount)"
    ].join("\n"), authored);

    const catalog = compiled.bindingAnalysis!.catalog;
    const byName = new Map(catalog.bindings.map((binding) => [binding.name, binding] as const));
    const amount = byName.get("config.amount")!;
    const label = byName.get("config.label")!;
    const enabled = byName.get("config.enabled")!;

    const forIndex = statementIndexNamed(compiled, "Shape");
    expect(compiled.propertyBindings?.get(propertyBindingOccurrenceKey(forIndex, "closed"))).toMatchObject({
      kind: "expression",
      type: { kind: "boolean" },
      expression: { kind: "reference", name: "alias.enabled", bindingId: enabled.id }
    });

    const ifIndex = statementIndexOfElementType(compiled, "conditionalGroup");
    expect(compiled.conditionalGroupConditions?.get(propertyBindingOccurrenceKey(ifIndex, "condition"))).toMatchObject({
      kind: "reference",
      name: "alias.enabled",
      bindingId: enabled.id,
      type: { kind: "boolean" }
    });

    const textIndex = statementIndexNamed(compiled, "T");
    const template = compiled.textTemplates?.get(propertyBindingOccurrenceKey(textIndex, "text"));
    const hole = template?.segments.find((segment) => segment.kind === "hole");
    expect(hole).toMatchObject({
      kind: "hole",
      holeKind: "string",
      expression: { kind: "reference", name: "alias.label", bindingId: label.id, type: { kind: "string" } }
    });
    expect(template?.dependencies).toEqual(expect.arrayContaining([
      expect.objectContaining({ bindingId: label.id, name: "alias.label" })
    ]));

    const pointIndex = statementIndexNamed(compiled, "P");
    const layoutIndex = statementIndexNamed(compiled, "L");
    const printIndex = statementIndexNamed(compiled, "Paper");
    const svgIndex = statementIndexNamed(compiled, "Vector");
    for (const [statementIndex, key] of [
      [pointIndex, "x"],
      [layoutIndex, "scale"],
      [printIndex, "overlap"],
      [svgIndex, "margin"]
    ] as const) {
      const direct = compiled.numericBindings?.get(propertyBindingOccurrenceKey(statementIndex, key));
      const elementId = compiled.statementMap.elementIdByStatementIndex.get(statementIndex);
      const materialized = elementId
        ? compiled.materializedNumericBindings?.find(entry => entry.elementId === elementId && entry.binding.parameterKey === key)?.binding
        : undefined;
      expect((direct ?? materialized)?.typedExpression, key).toMatchObject({
        kind: "reference",
        name: "alias.amount",
        bindingId: amount.id,
        type: { kind: "number" }
      });
    }
  });

  it("does not capture an outer Record through a shadowing output scalar binder", () => {
    const baseline = regenerateCanonicalFromModel(emptyDocument(), 1, true);
    const result = compileCanonicalText(baseline, [
      "nui 1",
      "record Config(amount: number)",
      "const config: Config = Config(amount: 12)",
      "const n: number? = 2",
      "layout L {",
      "}",
      "svg Vector(layout: L, layers: [default], margin: match n { none => 0 some config => config.amount })"
    ].join("\n"));

    expect(result.status).toBe("fatal");
    expect(result.diagnostics.some(diagnostic => diagnostic.severity === "error" && diagnostic.line === 7)).toBe(true);
  });

  it.each(["Edge.length", "config#amount", "config.missing"])(
    "refuses %s as an authored output field",
    (expression) => {
      const baseline = regenerateCanonicalFromModel(emptyDocument(), 1, true);
      const result = compileCanonicalText(baseline, [
        "nui 1",
        "record Config(amount: number)",
        "const config: Config = Config(amount: 12)",
        "line Edge = segment(start: (0, 0), end: (3, 4))",
        "layout L {",
        "}",
        `svg Vector(layout: L, layers: [default], margin: ${expression})`
      ].join("\n"));

      expect(result.status).toBe("fatal");
      expect(result.diagnostics).toContainEqual(expect.objectContaining({
        severity: "error",
        code: "numeric-binding-unresolved"
      }));
    }
  );

  it.each([
    ["unknown field", "config.missing"],
    ["chained record access", "config.amount.more"]
  ])("rejects %s without falling through to geometry property resolution", (_label, expression) => {
    const baseline = regenerateCanonicalFromModel(emptyDocument(), 1);
    const result = compileCanonicalText(baseline, [
      "nui 1",
      "record Config(amount: number)",
      "const config: Config = Config(amount: 12)",
      `const width: number = ${expression}`
    ].join("\n"));

    expect(result.status).toBe("fatal");
    expect(result.diagnostics.some((diagnostic) => diagnostic.code?.startsWith("record-field-"))).toBe(true);
    expect(result.diagnostics.some((diagnostic) => diagnostic.code === "geometry-property-invalid")).toBe(false);
  });
});

it("#2154 emits one initializer dependency for each authored required Record field occurrence", () => {
  const source = [
    "nui 1", "record Config(amount: number, fee: number)",
    "const cfg: Config = Config(amount: 12, fee: 2)",
    "const twin: Config = Config(amount: 12, fee: 2)",
    "const plain: number = 1",
    "const direct: number = cfg.amount",
    "const combined: number = cfg.amount + cfg.amount + twin.amount + cfg.fee + plain",
    "namespace Front {",
    "  const cfg: Config = Config(amount: 19, fee: 8)",
    "  const scoped: number = cfg.amount + plain",
    "}"
  ].join("\n");
  const result = compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1), source, { stagedRootScalarReferenceRoles: true });
  expect(result.status, JSON.stringify(result.diagnostics)).not.toBe("fatal");
  expect(result.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  const doc = result.doc;
  const analysis = doc.bindingAnalysis!;
  const field = (ownerLine: number, fieldIndex: number) => {
    const statementId = (line: number) => doc.statementMap.statementIdByStatementIndex!.get(line)!;
    return recordScalarBindingIdFor(statementId(ownerLine), {
      recordStatementId: statementId(1), fieldIndex
    });
  };
  const plain = analysis.catalog.bindings.find(binding => binding.name === "plain")!.id;
  const cases = [
    { name: "direct", terms: [["cfg.amount", field(2, 0)]] },
    { name: "combined", terms: [["cfg.amount", field(2, 0)], ["cfg.amount", field(2, 0)],
      ["twin.amount", field(3, 0)], ["cfg.fee", field(2, 1)], ["plain", plain]] },
    { name: "scoped", terms: [["cfg.amount", field(8, 0)], ["plain", plain]] }
  ] as const;
  for (const {name, terms} of cases) {
    const binding = analysis.catalog.bindings.find(candidate => candidate.name === name)!;
    const text = source.split("\n")[binding.statementIndex]!.trimStart();
    let cursor = text.indexOf(" = ") + 3;
    const expected = terms.map(([authored, target]) => {
      const start = text.indexOf(authored, cursor);
      const end = cursor = start + authored.length;
      return { target, span: { start, end } };
    });
    const refs = analysis.initializerReferences.filter(ref => ref.fromBindingId === binding.id).map(ref => ({
      target: ref.resolution.kind === "resolved" ? ref.resolution.binding.id : ref.resolution.kind, span: ref.span
    }));
    const edges = analysis.graph.edgesByFromBindingId.get(binding.id)?.map(edge => ({
      target: edge.toBindingId, span: edge.reference.span
    }));
    const typed = doc.typedDependencyGraph?.edges.filter(edge => edge.kind === "initializer" && edge.from.id === binding.id)
      .map(edge => edge.to.id);
    expect.soft(typed, `${name} existing aggregated graph`).toEqual([...new Set(expected.map(edge => edge.target))]);
    expect.soft(refs, `${name} initializer occurrences`).toEqual(expected);
    expect.soft(edges, `${name} dependency graph occurrences`).toEqual(expected);
  }
});

describe("#2170 definition-site census evidence", () => {
  it("keeps authored default and symbolic self separate from equal-valued actual slots", () => {
    const lines = ["nui 1", "record Config(amount: number = 12) {",
      "  const doubled: number = self.amount * 2", "}", "record Other(amount: number)",
      "const first: Config = Config()", "const same: Config = Config()", "const alias: Config = first",
      "const changed: Config = Config(amount: 15)", "const different: Other = Other(amount: 12)"];
    const source = lines.join("\n");
    const doc = compileCanonical(source, true);
    const statementId = (name: string) => doc.statementMap!.statementIdByStatementIndex!.get(statementIndexNamed(doc, name))!;
    const nominal = statementId("Config");
    const amount = { recordStatementId: nominal, fieldIndex: 0 };
    const doubled = { recordStatementId: nominal, fieldIndex: 1 };
    const templates = doc.recordDefinitionScalarTemplates!;
    const defaultTemplate = templates.get(recordDefaultKeyFor(nominal, 0))!;
    const symbolic = recordComputedReceiverKeyFor(nominal);
    const symbolicAmount = recordScalarBindingIdForPath(symbolic, [amount]);
    const computedTemplate = templates.get(recordScalarBindingIdForPath(symbolic, [doubled]))!;
    expect(defaultTemplate.initializer).toMatchObject({ kind: "numberLiteral", value: 12 });
    expect(computedTemplate.initializer).toMatchObject({ kind: "binary", operator: "*",
      left: { kind: "reference", bindingId: symbolicAmount, name: "self.amount" }, right: { kind: "numberLiteral", value: 2 } });
    const sourceMap = doc.spans.sourceMap;
    for (const [row, span, expected] of [
      [1, defaultTemplate.initializer!.span, "12"],
      [2, computedTemplate.initializer!.span, "self.amount * 2"]
    ] as const) {
      const logical = sourceMap.statements.find(item => item.range.startLine === row + 1)!;
      const target = physicalSpanForLogicalRange(sourceMap, logical, span);
      expect(target?.segments).toHaveLength(1);
      const physical = target!.segments[0]!;
      expect(source.slice(physical.from, physical.to)).toBe(expected);
      expect(queryDslEvaluationResult(doc, { line: row, character: lines[row]!.indexOf(expected) })).toBeNull();
    }

    const slots = doc.bindingAnalysis!.catalog;
    const ordinary = evaluateScalarProgram(doc.scalarProgram!);
    const runtimes = (doc.moduleSemanticAnalysis ?? doc.sourceSemanticAnalysis)!.rootRecordValuesByStatementId;
    const amountIds = new Set<string>();
    for (const [name, expected] of [["first", 12], ["same", 12], ["changed", 15]] as const) {
      const owner = statementId(name);
      expect(runtimes.get(owner)).toMatchObject({ target: { kind: "recordValue", statementId: owner, typeIdentity: nominal },
        valueExpression: { kind: "constructor" } });
      const amountId = recordScalarBindingIdForPath(owner, [amount]);
      const doubleId = recordScalarBindingIdForPath(owner, [doubled]);
      amountIds.add(amountId);
      expect(slots.bindingsById.get(amountId)).toMatchObject({ statementIndex: statementIndexNamed(doc, name), resolutionMode: "preResolvedOnly" });
      const calc = doc.scalarProgram!.statements.find(entry => entry.bindingId === doubleId);
      expect(calc).toMatchObject({ declaration: { initializer: { kind: "binary", left: { kind: "reference", bindingId: amountId } } } });
      expect(ordinary.resultsByBindingId.get(amountId)).toMatchObject({ status: "ok", value: { kind: "number", value: expected } });
      expect(ordinary.resultsByBindingId.get(doubleId)).toMatchObject({ status: "ok", value: { kind: "number", value: expected * 2 } });
    }
    expect(amountIds.size).toBe(3);
    expect(slots.bindingsById.has(symbolicAmount)).toBe(false);
    const alias = runtimes.get(statementId("alias"));
    expect(alias?.value.constructor).toBeNull();
    expect(alias?.value.reference).toMatchObject({ name: "first", targetTypeIdentity: nominal });
    expect(alias?.target).toMatchObject({ kind: "recordValue", statementId: statementId("alias"), typeIdentity: nominal });
    expect(alias?.valueExpression).toMatchObject({ kind: "reference" });
    expect(slots.bindingsById.has(recordScalarBindingIdForPath(statementId("alias"), [amount]))).toBe(false);
    expect(runtimes.get(statementId("different"))?.target).toMatchObject({ typeIdentity: statementId("Other") });
  });

  it("keeps the physical inline computed and multiline default with their own definitions", () => {
    const source = [
      "nui 1",
      "record Config(",
      "  amount: number = max(",
      "    5, 12",
      "  )",
      ") { const doubled: number = self.amount * 2 }",
      "record Other(amount: number = 12) { const doubled: number = self.amount * 2 }",
      "const first: Config = Config()",
      "const other: Other = Other()"
    ].join("\n");
    const doc = compileCanonical(source, true);
    const idNamed = (name: string) => doc.statementMap!.statementIdByStatementIndex!.get(statementIndexNamed(doc, name))!;
    const sourceMap = doc.spans.sourceMap;
    const compiledTemplates = doc.recordDefinitionScalarTemplates!;
    const values = evaluateScalarProgram(doc.scalarProgram!).resultsByBindingId;
    for (const [type, owner, row] of [["Config", "first", 2], ["Other", "other", 7]] as const) {
      const nominal = idNamed(type);
      const amountPath = [{ recordStatementId: nominal, fieldIndex: 0 }];
      const doubledPath = [{ recordStatementId: nominal, fieldIndex: 1 }];
      const symbolic = recordComputedReceiverKeyFor(nominal);
      const computed = compiledTemplates.get(recordScalarBindingIdForPath(symbolic, doubledPath))?.initializer;
      expect(computed).toMatchObject({ kind: "binary", left: {
        kind: "reference", bindingId: recordScalarBindingIdForPath(symbolic, amountPath)
      } });
      const logical = sourceMap.statements.find(item => item.range.startLine === row)!;
      const computedSegments = physicalSpanForLogicalRange(sourceMap, logical, computed!.span)!.segments;
      expect(computedSegments.map(segment => source.slice(segment.from, segment.to))).toEqual(["self.amount * 2"]);
      const defaultInitializer = compiledTemplates.get(recordDefaultKeyFor(nominal, 0))?.initializer;
      const fragments = physicalSpanForLogicalRange(sourceMap, logical, defaultInitializer!.span)!.segments
        .map(segment => source.slice(segment.from, segment.to).trim());
      expect(fragments).toEqual(type === "Config" ? ["max(", "5, 12", ")"] : ["12"]);
      const ownerId = idNamed(owner);
      const amountId = recordScalarBindingIdForPath(ownerId, amountPath);
      const doubledId = recordScalarBindingIdForPath(ownerId, doubledPath);
      const declaration = doc.sourceLexicalNamespace!.recordSemanticAnalysis!.definitionsByStatementId.get(nominal)!;
      const runtime = (doc.moduleSemanticAnalysis ?? doc.sourceSemanticAnalysis)!.rootRecordValuesByStatementId.get(ownerId)!;
      expect(runtime.valueExpression).toMatchObject({kind:"constructor", constructor:{targetTypeIdentity:nominal,
        fields:[expect.objectContaining({field:amountPath[0], defaultOrigin:{recordStatementId:nominal,fieldIndex:0,statementIndex:declaration.statementIndex}})]}});
      expect(declaration.computedFields?.[0]?.identity).toEqual(doubledPath[0]);
      expect(declaration.computedFields?.[0]?.source.payloadSpans.initializer).toEqual(computed!.span);
      const actualAmount = doc.scalarProgram!.statements.find(statement => statement.bindingId === amountId)!;
      const actualDouble = doc.scalarProgram!.statements.find(statement => statement.bindingId === doubledId)!;
      expect(actualAmount.declaration.initializer).toEqual(defaultInitializer);
      expect(actualDouble.declaration.initializer).toMatchObject({kind:"binary",span:computed!.span,left:{bindingId:amountId}});
      expect(physicalSpanForLogicalRange(sourceMap, logical, actualAmount.declaration.initializer!.span)?.segments
        .map(segment=>source.slice(segment.from,segment.to).trim())).toEqual(fragments);
      expect(physicalSpanForLogicalRange(sourceMap, logical, actualDouble.declaration.initializer!.span)?.segments).toEqual(computedSegments);
      for (const slot of [amountId,doubledId]) expect(doc.bindingAnalysis!.catalog.bindingsById.get(slot))
        .toMatchObject({statementIndex:statementIndexNamed(doc,owner),effectiveScopeId:"root",resolutionMode:"preResolvedOnly"});
      expect(doc.scalarProgram!.statements.some(statement=>statement.bindingId===recordDefaultKeyFor(nominal,0)||
        statement.bindingId===recordScalarBindingIdForPath(symbolic,doubledPath))).toBe(false);
      // Same spelling and equal numeric values from the other nominal type
      // do not identify this definition's physical occurrence.
      const foreign = sourceMap.statements.find(item=>item.range.startLine===(type==="Config"?7:2))!;
      expect(physicalSpanForLogicalRange(sourceMap,foreign,actualDouble.declaration.initializer!.span)?.segments).not.toEqual(computedSegments);
      expect(values.get(amountId)).toMatchObject({ status: "ok", value: { value: 12 } });
      expect(values.get(doubledId)).toMatchObject({ status: "ok", value: { value: 24 } });
    }
  });

  it("keeps definition-site dependency edges and exact typed tokens on different owners", () => {
    const source = [
      "nui 1", "const seed: number = 5",
      "record Config(amount: number = seed + 7) { const doubled: number = self.amount * 2 }",
      "const first: Config = Config()", "const same: Config = Config()"
    ].join("\n");
    const doc = compileCanonical(source, true);
    const id = (name: string) => doc.statementMap!.statementIdByStatementIndex!.get(statementIndexNamed(doc, name))!;
    const nominal = id("Config");
    const amount = recordScalarBindingIdForPath(id("first"), [{ recordStatementId: nominal, fieldIndex: 0 }]);
    const doubled = recordScalarBindingIdForPath(id("first"), [{ recordStatementId: nominal, fieldIndex: 1 }]);
    const seed = doc.bindingAnalysis!.catalog.bindings.find(binding => binding.name === "seed")!.id;
    const edges = doc.bindingAnalysis!.graph.edgesByFromBindingId;
    expect(edges.get(amount)).toContainEqual(expect.objectContaining({
      toBindingId: seed, reference: expect.objectContaining({ span: null, name: "seed" })
    }));
    const program = doc.scalarProgram!;
    const sourceMap = doc.spans.sourceMap;
    const definition = sourceMap.statements.find(statement => statement.range.startLine === 3)!;
    for (const [slot, dependency, spelling] of [[amount, seed, "seed"], [doubled, amount, "self.amount"]] as const) {
      const entry = program.statements.find(statement => statement.bindingId === slot);
      const expression = entry?.declaration?.initializer;
      if (expression?.kind !== "binary" || expression.left.kind !== "reference") {
        throw new Error("missing typed reference on actual constructor slot");
      }
      const reference = expression.left;
      expect(reference.bindingId).toBe(dependency);
      const token = physicalSpanForLogicalRange(sourceMap, definition, reference.span);
      expect(token?.segments).toHaveLength(1);
      expect(source.slice(token!.segments[0]!.from, token!.segments[0]!.to)).toBe(spelling);
      const wrongToken = physicalSpanForLogicalRange(sourceMap, definition, {start:reference.span.start+1,end:reference.span.end});
      expect(wrongToken?.segments).not.toEqual(token!.segments);
      expect(wrongToken?.segments.map(segment=>source.slice(segment.from,segment.to)).join("")).not.toBe(spelling);
    }
    const siblingAmount=recordScalarBindingIdForPath(id("same"),[{recordStatementId:nominal,fieldIndex:0}]);
    const siblingDouble=recordScalarBindingIdForPath(id("same"),[{recordStatementId:nominal,fieldIndex:1}]);
    expect(siblingAmount).not.toBe(amount);
    const siblingProducer=program.statements.find(row=>row.bindingId===siblingDouble)!;
    expect(siblingProducer.declaration.initializer).toMatchObject({kind:"binary",left:{bindingId:siblingAmount}});
    expect(program.statements.find(row=>row.bindingId===doubled)?.declaration.initializer).not.toMatchObject({kind:"binary",left:{bindingId:siblingAmount}});
    const actual = evaluateScalarProgram(program).resultsByBindingId;
    expect(actual.get(amount)).toMatchObject({ status: "ok", value: { value: 12 } });
    expect(actual.get(doubled)).toMatchObject({ status: "ok", value: { value: 24 } });
  });

  it("keeps unprojected same-nominal candidate headers even when no complete executable graph exists", () => {
    for(const [source,code] of [
      ["const Pending: Config[] = Missing","array-reference-undefined"],
      ["const Pending: Config = Missing","record-reference-not-record"]
    ] as const){
      const compiled=compileFreshCanonicalText([
        "nui 1","record Config(amount: number = 12)","const Known: Config = Config()",source
      ].join("\n"),true,true).currentCompiled;
      expect(compiled.diagnostics.map(diagnostic=>diagnostic.code)).toContain(code);
      expect(compiled.document).toBeNull();
      const namespace=compiled.sourceLexicalNamespace!;
      const nominal=[...namespace.recordSemanticAnalysis!.definitionsByStatementId.values()].find(def=>def.name==="Config")!.statementId;
      if(source.includes("[]")){
        const pending=[...namespace.geometryArraySemanticAnalysis!.genericValuesByStatementId.values()].find(value=>value.name==="Pending")!;
        expect(pending).toMatchObject({valueType:{kind:"array",elementType:{kind:"record",identity:nominal}},value:null});
      }else{
        const pending=[...namespace.recordSemanticAnalysis!.valuesByStatementId.values()].find(value=>value.name==="Pending")!;
        expect(pending).toMatchObject({typeIdentity:nominal,constructor:null,valueExpression:null});
      }
      // An invalid/unprojected header is evidence against a complete
      // executable candidate census, not a successful definition query.
    }
    const dormant=compileCanonical([
      "nui 1","record Config(amount: number = 12)","const Known: Config = Config()",
      "module Dormant(){","const Pending: Config = Config()","}"
    ].join("\n"),true);
    const recordAnalysis=dormant.sourceLexicalNamespace!.recordSemanticAnalysis!;
    const nominal=[...recordAnalysis.definitionsByStatementId.values()].find(def=>def.name==="Config")!.statementId;
    const pending=[...recordAnalysis.valuesByStatementId.values()].find(value=>value.name==="Pending")!;
    expect(pending).toMatchObject({typeIdentity:nominal,constructor:expect.anything()});
    expect(dormant.bindingAnalysis!.catalog.bindingsById.has(recordScalarBindingIdForPath(pending.statementId,[{recordStatementId:nominal,fieldIndex:0}]))).toBe(false);
    // A declaration in an uninstantiated Module is a real source header,
    // not proof of a concrete runtime execution. Its completeness remains
    // unclosed for the later bounded definition-site owner walk.
  });

  it.each([0, 1, 256, 257])("preserves nominal header cardinality at the %s boundary", count => {
    const source = ["nui 1", "record Config(amount: number = 12)", "record Other(amount: number)",
      ...Array.from({ length: count }, (_, i) => `const config${i}: Config = Config()`),
      ...Array.from({ length: count === 1 ? 260 : 1 }, (_, i) => `const other${i}: Other = Other(amount: 12)`)
    ].join("\n");
    const doc = compileCanonical(source, true);
    const nominal = doc.statementMap!.statementIdByStatementIndex!.get(statementIndexNamed(doc, "Config"))!;
    const runtimes = (doc.moduleSemanticAnalysis ?? doc.sourceSemanticAnalysis)!.rootRecordValuesByStatementId;
    const owners = [...runtimes.values()].filter(row =>
      row.value.typeIdentity === nominal && row.target?.kind === "recordValue" &&
      row.target.statementId === row.value.statementId && row.value.constructor !== null);
    expect(owners.map(row => row.value.name)).toEqual(Array.from({ length: count }, (_, i) => `config${i}`));
    expect(new Set(owners.map(row => row.value.statementId)).size).toBe(count);
    // The source census and the command selector are independent oracles.
    const selected = queryDslEvaluationResult(doc, { line: 1, character: "record Config(amount: number = ".length });
    if (count === 1) expect(selected?.selector).toMatchObject({ bindingId: recordScalarBindingIdForPath(owners[0]!.value.statementId,
      [{recordStatementId: nominal, fieldIndex: 0}]) });
    else expect(selected).toBeNull();
  });
});
