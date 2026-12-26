import { isAbsolute } from "node:path";
import { expect, inject, it } from "vitest";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { createRustStdioParityClient, fixtureFromSource, isRustEligibleFixture, optionsFor, runtimeDiagnosticsFor } from "./evaluationParitySupport";

const prefix = ["for j in range(min: 0, max: 0, step: 1) carry unrelated: number = 0 {",
  "  next unrelated = unrelated + 1", "}"];
const native = () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio");
  return createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
};
const variants = [
  [""], ["alpha", "omega"], ["", "0", "false", "omega", "alpha"], []
].flatMap(values => [true, false].flatMap(ordered => (["direct", "alias", "literal"] as const).map(mode => ({ values, ordered, mode }))));

it.each(variants)("#2442 exact labels $values $mode ordered=$ordered", async ({ values, ordered, mode }) => {
  const f = fixtureFromSource(["nui 1", ...(ordered ? prefix : []),
    `const entries: string[] = ${JSON.stringify(values)}`, "for item in entries {",
    ...(mode === "alias" ? ["  const Local: string = item"] : []),
    `  text T = label(text: ${mode === "alias" ? "Local" : mode === "literal" ? '"control"' : "item"}, anchor: (0, 0))`,
    "}"
  ].join("\n"), true);
  const o = optionsFor(f), input = buildRustEvaluationInput(f.elements, o);
  const loop = f.elements.find(element => element.type === "forGroup" && element.variableName === "item");
  const label = f.elements.find(element => element.name === "T");
  const catalog = f.compiled!.doc.bindingAnalysis!.catalog;
  const binder = catalog.bindings.find(x => x.name === "item" && x.kind === "iteration");
  expect(f.compiled?.diagnostics).toEqual([]);
  expect(isRustEligibleFixture(f)).toBe(true);
  expect(Boolean(input.bindingVersions)).toBe(ordered);
  expect(Boolean(input.scalarProgram)).toBe(!ordered);
  if (!loop || !label || !binder) throw new Error("missing exact label, owner or binder");
  expect(binder).toMatchObject({ id: `binding:iteration:${loop.id}`, declaredType: { kind: "string" } });
  expect(loop.iterationElementType).toEqual({ kind: "string" });
  const aliasId = catalog.bindings.find(x => x.name === "Local" && x.kind === "typed")?.id;
  for (const payload of [input.propertyBindings, input.textPropertyBindings]) {
    const target = payload?.find(row => row.elementId === label.id);
    if (mode === "literal") expect(target).toBeUndefined();
    else expect(target).toMatchObject({ parameterKey: "text", bindingId: mode === "alias" ? aliasId : binder.id,
      expectedType: { kind: "string" } });
  }
  if (ordered) expect(input.bindingVersions?.forGroupOwners.some(x => x.elementId === loop.id)).toBe(mode === "alias");
  const expected = mode === "literal" ? values.map(() => "control") : values;
  const rust = native();
  try {
    for (const payload of [evaluateElementsReferencePayload(f.elements, o), await rust.evaluateInput(input)]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expect(runtimeDiagnosticsFor(f, payload)).toEqual([]);
      const rows = result.forGroupGeneratedRows?.filter(row => row.templateElementId === label.id) ?? [];
      expect(rows.map(row => row.occurrencePath)).toEqual(expected.map((_, iterationIndex) =>
        [{ templateForGroupId: loop.id, iterationIndex }]));
      expect(new Set(rows.map(row => row.generatedElementId)).size).toBe(expected.length);
      expect(rows.map(row => result.computedGeometry.get(row.generatedElementId))).toEqual(
        expected.map(text => expect.objectContaining({ kind: "text", text, anchor: expect.objectContaining({ x: 0, y: 0 }) }))
      );
      expect(result.computedScalarBindings?.has(binder.id)).toBe(false);
      if (ordered) {
        const carry = input.bindingVersions?.immutableForGroups?.[0]?.carries[0];
        if (!carry) throw new Error("missing independent carry");
        expect(result.computedScalarBindings?.get(carry.bindingId)).toMatchObject({
          status: "ok", value: { kind: "number", value: 1 }
        });
      }
    }
  } finally { await rust.dispose(); }
});

it("#2442 isolates same-named active generic string binders from their peers and the outer label", async () => {
  const f = fixtureFromSource(["nui 1", ...prefix, 'const item: string = "outer"',
    'const Items: string[] = ["alpha","omega"]', 'const Other: string[] = ["peer"]',
    "for item in Items {", "  namespace Local {", "    text Main = label(text: item, anchor: (0, 0))", "  }", "}",
    "for item in Other {", "  text Peer = label(text: item, anchor: (0, 0))", "}",
    "text Outside = label(text: item, anchor: (0, 0))"
  ].join("\n"), true);
  const o = optionsFor(f), input = buildRustEvaluationInput(f.elements, o);
  const main = f.elements.find(element => element.name === "Main"), peer = f.elements.find(element => element.name === "Peer");
  const outside = f.elements.find(element => element.name === "Outside");
  if (!main || !peer || !outside) throw new Error("missing authored labels");
  const catalog = f.compiled!.doc.bindingAnalysis!.catalog;
  const binders = catalog.bindings.filter(binding => binding.kind === "iteration" && binding.name === "item");
  const outer = catalog.bindings.find(binding => binding.kind === "typed" && binding.name === "item");
  expect(binders).toHaveLength(2);
  expect(outer?.id).toBeTruthy();
  expect(new Set([...binders.map(x => x.id), outer?.id]).size).toBe(3);
  const loops = f.elements.filter(element => element.type === "forGroup" && element.variableName === "item");
  expect(loops).toHaveLength(2);
  expect(input.bindingVersions?.forGroupOwners.some(x => loops.some(loop => loop.id === x.elementId))).toBe(false);
  for (const entries of [input.propertyBindings, input.textPropertyBindings]) {
    const ref = (id: string) => entries?.find(entry => entry.elementId === id)?.bindingId;
    expect(ref(main.id)).toBe(`binding:iteration:${loops[0]!.id}`);
    expect(ref(peer.id)).toBe(`binding:iteration:${loops[1]!.id}`);
    expect(ref(outside.id)).toBe(outer?.id);
  }
  const rust = native();
  try {
    for (const p of [evaluateElementsReferencePayload(f.elements, o), await rust.evaluateInput(input)]) {
      const r = evaluationPayloadToResult(p);
      expect(r.errors).toEqual([]);
      for (const [i, template, values] of [[0, main, ["alpha", "omega"]], [1, peer, ["peer"]]] as const) {
        const rows = r.forGroupGeneratedRows?.filter(row => row.templateElementId === template.id) ?? [];
        expect(rows.map(row => row.occurrencePath)).toEqual(values.map((_, iterationIndex) =>
          [{ templateForGroupId: loops[i]!.id, iterationIndex }]));
        expect(rows.map(row => r.computedGeometry.get(row.generatedElementId))).toEqual(
          values.map(text => expect.objectContaining({ kind: "text", text }))
        );
      }
      expect(r.computedGeometry.get(outside.id)).toMatchObject({ kind: "text", text: "outer" });
      const carry = input.bindingVersions?.immutableForGroups?.[0]?.carries[0];
      if (!carry) throw new Error("missing independent carry");
      expect(r.computedScalarBindings?.get(carry.bindingId)).toMatchObject({
        status: "ok", value: { kind: "number", value: 1 }
      });
    }
  } finally { await rust.dispose(); }
});

it("#2442 validates each generic ordered string binder use through both property decoders", async () => {
  const f = fixtureFromSource(["nui 1", ...prefix, 'const Outer: string = "outside"',
    'const Items: string[] = ["alpha"]', 'const Other: string[] = ["peer"]',
    "for item in Items {", "  text Main = label(text: item, anchor: (0, 0))", "}",
    "for item in Other {", "  text Peer = label(text: item, anchor: (0, 0))", "}",
    "text Outside = label(text: Outer, anchor: (0, 0))"
  ].join("\n"), true);
  const o = optionsFor(f), input = buildRustEvaluationInput(f.elements, o);
  const main = f.elements.find(element => element.name === "Main")!;
  const peer = f.elements.find(element => element.name === "Peer")!;
  const outside = f.elements.find(element => element.name === "Outside")!;
  const mainId = input.propertyBindings!.find(entry => entry.elementId === main.id)!.bindingId!;
  const peerId = input.propertyBindings!.find(entry => entry.elementId === peer.id)!.bindingId!;
  const loop = input.elements.find(element => element.id === main.parentGroupId)!;
  expect(mainId).not.toBe(peerId);
  const rust = native();
  try {
    for (const channel of ["propertyBindings", "textPropertyBindings"] as const) {
      const only = { ...input, propertyBindings: undefined, textPropertyBindings: undefined, [channel]: input[channel] };
      const current = await rust.evaluateInput(only);
      expect(current.errors).toEqual([]);
      const result = evaluationPayloadToResult(current);
      const mainRow = result.forGroupGeneratedRows?.find(row => row.templateElementId === main.id);
      if (!mainRow) throw new Error("missing valid Main occurrence");
      expect(result.computedGeometry.get(mainRow.generatedElementId)).toMatchObject({ kind: "text", text: "alpha" });
      for (const mutation of [
        { elementId: main.id, bindingId: "binding:iteration:unknown" },
        { elementId: main.id, bindingId: peerId },
        { elementId: outside.id, bindingId: mainId },
        { elementId: main.id, expectedType: { kind: "number" as const } }
      ]) {
        const entries = input[channel]!.map(entry => entry.elementId === mutation.elementId ? { ...entry, ...mutation } : entry);
        await expect(rust.evaluateInput({ ...only, [channel]: entries })).rejects.toThrow(/scalar-payload-invalid-binding-id/);
      }
      // A duplicate element is refused by the earlier ordered source-order
      // decoder before either property decoder can consult its ancestry.
      await expect(rust.evaluateInput({ ...only, elements: [...input.elements, loop] }))
        .rejects.toThrow(/scalar-payload-invalid-element-source-order/);
      for (const elements of [
        input.elements.map(element => element.id === main.id ? { ...element, parentGroupId: "missing-parent" } : element),
        input.elements.map(element => element.id === loop.id ? { ...element, parentGroupId: loop.id } : element)
      ]) {
        await expect(rust.evaluateInput({ ...only, elements })).rejects.toThrow(/scalar-payload-invalid-binding-id/);
      }
    }
  } finally { await rust.dispose(); }
});

it("#2442 ordered owner proves its direct string binder without a local alias", async () => {
  const f = fixtureFromSource(["nui 1", ...prefix, 'const Items: string[] = ["alpha"]',
    "for item in Items {", "  const Local: string = item", "  text T = label(text: Local, anchor: (0, 0))", "}"
  ].join("\n"), true);
  const input = buildRustEvaluationInput(f.elements, optionsFor(f));
  const loop = f.elements.find(element => element.type === "forGroup" && element.variableName === "item");
  const label = f.elements.find(element => element.name === "T");
  if (!loop || !label) throw new Error("missing exact ordered fixture");
  const owner = input.bindingVersions?.forGroupOwners.find(entry => entry.elementId === loop.id);
  if (!owner?.iterationBindingId) throw new Error("missing actual ordered owner");
  const rust = native();
  try {
    expect((await rust.evaluateInput(input)).errors).toEqual([]);
    for (const channel of ["propertyBindings", "textPropertyBindings"] as const) {
      const entries = input[channel]!.map(entry => entry.elementId === label.id ?
        { ...entry, bindingId: owner.iterationBindingId } : entry);
      const only = { ...input, propertyBindings: undefined, textPropertyBindings: undefined, [channel]: entries };
      const direct = evaluationPayloadToResult(await rust.evaluateInput(only));
      expect(direct.errors).toEqual([]);
      const row = direct.forGroupGeneratedRows?.find(occurrence => occurrence.templateElementId === label.id);
      expect(direct.computedGeometry.get(row!.generatedElementId)).toMatchObject({ kind: "text", text: "alpha" });
      const detached = only.elements.map(element => element.id === label.id ? { ...element, parentGroupId: null } : element);
      await expect(rust.evaluateInput({ ...only, elements: detached })).rejects.toThrow(/scalar-payload-invalid-binding-id/);
    }
  } finally { await rust.dispose(); }
});

it("#2442 ordered native wire proves the collection producer in both decoder channels", async () => {
  const f = fixtureFromSource(["nui 1", ...prefix, 'const Word: string = "alpha"', "const Number: number = 7",
    "const Items: string[] = [Word]", "for item in Items {", "  text T = label(text: item, anchor: (0, 0))", "}"
  ].join("\n"), true);
  const options = optionsFor(f), input = buildRustEvaluationInput(f.elements, options);
  expect(f.compiled?.diagnostics).toEqual([]);
  expect(isRustEligibleFixture(f)).toBe(true);
  const loop = input.elements.find(element => element.type === "forGroup" && element.variableName === "item");
  const template = input.elements.find(element => element.name === "T");
  const versions = input.bindingVersions;
  const catalog = f.compiled!.doc.bindingAnalysis!.catalog;
  const word = catalog.bindings.find(binding => binding.name === "Word");
  const number = catalog.bindings.find(binding => binding.name === "Number");
  if (loop?.type !== "forGroup" || !loop.iterationSourceValueId || !template || !versions || !word || !number) {
    throw new Error("missing exact producer identities");
  }
  const valueId = loop.iterationSourceValueId;
  const collection = versions.collectionValues?.find(candidate => candidate.valueId === valueId);
  if (collection?.kind !== "literal") throw new Error("missing actual literal producer");
  expect(collection.members).toEqual([{ kind: "binding", bindingId: word.id, type: { kind: "string" } }]);
  expect(versions.versions).toContainEqual(expect.objectContaining({ bindingId: number.id, declaredType: { kind: "number" } }));
  expect(versions.versions).toContainEqual(expect.objectContaining({ bindingId: word.id, declaredType: { kind: "string" } }));
  const rust = native();
  try {
    const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(f.elements, options));
    const tsRow = ts.forGroupGeneratedRows?.find(row => row.templateElementId === template.id);
    expect(ts.computedGeometry.get(tsRow!.generatedElementId)).toMatchObject({ kind: "text", text: "alpha" });
    for (const channel of ["propertyBindings", "textPropertyBindings"] as const) {
      const only = { ...input, propertyBindings: undefined, textPropertyBindings: undefined, [channel]: input[channel] };
      const result = evaluationPayloadToResult(await rust.evaluateInput(only));
      const row = result.forGroupGeneratedRows?.find(occurrence => occurrence.templateElementId === template.id);
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(row!.generatedElementId)).toMatchObject({ kind: "text", text: "alpha" });
      const otherCollections = versions.collectionValues!.filter(candidate => candidate.valueId !== valueId);
      const alias = { valueId, kind: "alias" as const, targetValueId: "source:typed" };
      const validAlias = { ...only, bindingVersions: { ...versions, collectionValues: [
        ...otherCollections, alias, { ...collection, valueId: alias.targetValueId }
      ] } };
      const aliased = evaluationPayloadToResult(await rust.evaluateInput(validAlias));
      const aliasRow = aliased.forGroupGeneratedRows?.find(occurrence => occurrence.templateElementId === template.id);
      expect(aliased.computedGeometry.get(aliasRow!.generatedElementId)).toMatchObject({ kind: "text", text: "alpha" });
      for (const replacement of [
        [alias],
        [alias, { valueId: alias.targetValueId, kind: "alias" as const, targetValueId: valueId }],
        [{ ...collection, members: [{ kind: "literal" as const, type: { kind: "number" as const }, value: { kind: "number" as const, value: 7 } }] }],
        [{ ...collection, members: [{ kind: "binding" as const, type: { kind: "string" as const }, bindingId: number.id }] }]
      ]) {
        const invalid = { ...only, bindingVersions: { ...versions, collectionValues: [...otherCollections, ...replacement] } };
        await expect(rust.evaluateInput(invalid)).rejects.toThrow(/scalar-payload-invalid-binding-id/);
      }
    }
  } finally { await rust.dispose(); }
});
