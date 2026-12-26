import { afterAll, describe, expect, inject, it } from "vitest";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { createRustStdioParityClient, fixtureFromSource, optionsFor } from "./evaluationParitySupport";

const header = [
  "nui 1", "record Inner(y: number)", "record Pair(x: number, inner: Inner)",
  "const fallback: Pair = Pair(x: 83, inner: Inner(y: 17))"
];
const memberA = "Pair(x: 0, inner: Inner(y: 23))";
const memberB = "Pair(x: 4, inner: Inner(y: 77))";
const wholeBody = [
  "  const typed: Pair? = item", "  const selected: Pair = typed ?? fallback",
  "  point Mark = coordinate(x: selected.x, y: selected.inner.y)"
];
function makeSource(values: string[], carry: boolean, body = wholeBody) {
  return [...header, `const samples: Pair?[] = [${values.join(", ")}]`,
    `for item in samples${carry ? " carry acc: number = 0" : ""} {`, ...body,
    ...(carry ? ["  next acc = acc + 1"] : []), "}"
  ].join("\n");
}
describe("#2518 requires the exact root frame member", () => {
  let rust: ReturnType<typeof createRustStdioParityClient> | undefined;
  afterAll(async () => { await rust?.dispose(); });
  function compile(source: string) {
    const fixture = fixtureFromSource(source, true);
    const options = optionsFor(fixture);
    expect(prepareRustEvaluation(fixture.elements, options).rustEligible).toBe(true);
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    expect(typeof binary).toEqual("string");
    rust ??= createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary as string });
    return { fixture, options, wire: buildRustEvaluationInput(fixture.elements, options), client: rust };
  }
  async function inspect(source: string) {
    const { fixture, options, wire, client } = compile(source);
    const outputs = [evaluateElementsReferencePayload(fixture.elements, options), await client.evaluateInput(wire)];
    return outputs.map((p) => ({
      errors: p.errors.map(e => e.elementName),
      points: p.computedGeometry.flatMap(g => g.kind === "point" ? [[g.x, g.y]] : [])
    }));
  }
  for (const carry of [false, true]) {
    for (const reversed of [false, true]) {
      it(`reads root members carry=${carry} reverse=${reversed}`, async () => {
        const input = reversed ? [memberB, "none", memberA] : [memberA, "none", memberB];
        const expected = {errors: [], points: reversed ? [[4,77],[83,17],[0,23]] : [[0,23],[83,17],[4,77]]};
        expect(await inspect(makeSource(input, carry))).toEqual([expected, expected]);
      });
    }
    it(`keeps the empty case carry=${carry}`, async () => {
      const expected = {errors: [], points: []};
      expect(await inspect(makeSource([], carry))).toEqual([expected, expected]);
    });
  }
  it("uses a different exact member vector in each root loop", async () => {
    const first = makeSource([memberA, "none"], false);
    const second = makeSource([memberB, memberA, "none"], false).split("\n").slice(header.length).join("\n")
      .replaceAll("samples", "otherSamples");
    const expected = {errors: [], points: [[0,23],[83,17],[4,77],[0,23],[83,17]]};
    expect(await inspect([first, second].join("\n"))).toEqual([expected, expected]);
  });
  for (const carry of [false, true]) {
    it(`retains the selected member failure without swallowing the next explicit none, carry=${carry}`, async () => {
      for (const actual of await inspect(makeSource([memberA.replace("y: 23", "y: 1 / 0"), "none", memberB], carry))) {
        expect(actual.points).toEqual([[83,17],[4,77]]);
        expect(actual.errors).toEqual(["[item=0] Mark"]);
      }
    });
    it(`does not evaluate an unselected fallback, carry=${carry}`, async () => {
      const source = makeSource([memberA, memberB], carry).replace("Inner(y: 17)", "Inner(y: 1 / 0)");
      const expected = {errors: [], points: [[0,23],[4,77]]};
      expect(await inspect(source)).toEqual([expected, expected]);
    });
  }
  it("does not let an unused alias suppress the admitted whole read", async () => {
    const source = makeSource([memberA, "none"], false)
      .replace("const typed: Pair? = item", "const other: Pair? = item\n  const typed: Pair? = item");
    const expected = {errors: [], points: [[0, 23], [83, 17]]};
    expect(await inspect(source)).toEqual([expected, expected]);
  });
  it("keeps an optional leaf read alongside the whole Record read", async () => {
    const source = makeSource([memberA, "none", memberB], false, [
      ...wholeBody.slice(0, 2),
      "  point Mark = coordinate(x: item?.x ?? 11, y: selected.inner.y)"
    ]);
    const expected = {errors: [], points: [[0, 23], [11, 17], [4, 77]]};
    expect(await inspect(source)).toEqual([expected, expected]);
  });
  it("rejects a same-shape alias of a different nominal Record", () => {
    const source = makeSource([memberA, "none"], false)
      .replace("const fallback:", "record Twin(x: number, inner: Inner)\nconst fallback:")
      .replace("const typed: Pair?", "const typed: Twin?");
    expect(() => fixtureFromSource(source, true)).toThrow(/record-nominal-type-mismatch/);
  });
  it("rejects a reordered witness and a forged none in the native decoder for both loop modes", async () => {
    for (const carry of [false, true]) {
      const { wire, client } = compile(makeSource([memberA, "none", memberB], carry));
      const bindings = wire.bindingVersions!;
      const loop = wire.elements.find(element => element.type === "forGroup" && element.recordIterationFrame);
      if (loop?.type !== "forGroup" || !loop.recordIterationFrame) throw Error("missing frame");
      const proof = loop.recordIterationFrame;
      expect(proof.explicitNoneOrdinals).toEqual([1]);
      const [a, b, c] = proof.memberValueIds;
      const poisoned = bindings.collectionValues!.flatMap(node =>
        node.valueId === a ? [{ kind: "none" as const, valueId: node.valueId }] :
        node.valueId === `${a}:constructor-seed` ? [] : [node]
      );
      const elements = wire.elements.map(element => element.id === loop.id
        ? {...loop, recordIterationFrame: {...proof, memberValueIds: [b!, a!, c!]}} : element);
      await expect(client.evaluateInput({...wire,elements})).rejects.toThrow(/scalar-payload-invalid-control-owner/);
      await expect(client.evaluateInput({...wire,bindingVersions:{...bindings,collectionValues:poisoned}}))
        .rejects.toThrow(/scalar-payload-invalid-control-owner/);
      // A forged absence roster cannot authorize replacing an inline member
      // with none: the source reference's constructor origin remains intact.
      const forged = wire.elements.map(element => element.id === loop.id
        ? {...loop,recordIterationFrame:{...proof,explicitNoneOrdinals:[0,1],absentMemberOrdinals:[0,1]}} : element);
      await expect(client.evaluateInput({...wire,elements:forged,bindingVersions:{...bindings,collectionValues:poisoned}}))
        .rejects.toThrow(/scalar-payload-invalid-control-owner/);
    }
  });
  it("rejects importing another owner's alias even when the forged ID is canonical for this owner", async () => {
    const first = makeSource([memberA, "none"], false);
    const second = makeSource([memberB, "none"], false).split("\n").slice(header.length).join("\n")
      .replaceAll("samples", "otherSamples");
    const { wire, client } = compile([first, second].join("\n"));
    const bindings = wire.bindingVersions!;
    const loops = wire.elements.flatMap(element => element.type==="forGroup" && element.recordIterationFrame ? [element] : []);
    expect(loops).toHaveLength(2);
    const a=loops[0]!,b=loops[1]!,firstFrame=a.recordIterationFrame!,secondFrame=b.recordIterationFrame!;
    const elements=wire.elements.map(element=>element.id===a.id?{...a,recordIterationFrame:{...firstFrame,binderValueId:secondFrame.binderValueId}}:
      element.id===b.id?{...b,recordIterationFrame:{...secondFrame,binderValueId:firstFrame.binderValueId}}:element);
    const redirects=new Map([[firstFrame.binderValueId,secondFrame.binderValueId],[secondFrame.binderValueId,firstFrame.binderValueId]]);
    const collectionValues=bindings.collectionValues!.map(node=>node.kind==="alias"&&redirects.has(node.targetValueId)
      ? {...node,targetValueId:redirects.get(node.targetValueId)!}:node);
    for(const nodes of [bindings.collectionValues,collectionValues]){
      await expect(client.evaluateInput({...wire,elements,bindingVersions:{...bindings,collectionValues:nodes}}))
        .rejects.toThrow(/scalar-payload-invalid-control-owner/);
    }
  });
  it("keeps two distinct authored coalesces that read the same exact alias", async () => {
    const source = makeSource([memberA, "none", memberB], false, [
      ...wholeBody.slice(0, 2),
      "  const selectedAgain: Pair = typed ?? fallback",
      "  point Mark = coordinate(x: selected.x, y: selectedAgain.inner.y)"
    ]);
    const expected = {errors: [], points: [[0, 23], [83, 17], [4, 77]]};
    expect(await inspect(source)).toEqual([expected, expected]);
  });
  it("rejects an extra coalesce using an already admitted left Alias", async () => {
    const { wire, client } = compile(makeSource([memberA, "none"], false));
    const bindings = wire.bindingVersions!;
    const loop=wire.elements.find(element=>element.type==="forGroup"&&element.recordIterationFrame);
    if(loop?.type!=="forGroup"||!loop.recordIterationFrame)throw Error("missing frame");
    const authority=loop.recordIterationFrame;
    const existing = bindings.collectionValues!.find(node =>
      node.kind === "coalesce" && authority.consumerValueIds.includes(node.valueId));
    expect(existing?.kind).toBe("coalesce");
    await expect(client.evaluateInput({ ...wire, bindingVersions: {
      ...bindings, collectionValues: [...bindings.collectionValues!, { ...existing!, valueId: "extra-coalesce" }]
    } })).rejects.toThrow(/scalar-payload-invalid-control-owner/);
  });
  it("coalesces explicit none outside a loop without frame authority", async () => {
    const source = [...header, "const typed: Pair? = none", "const selected: Pair = typed ?? fallback",
      "point Mark = coordinate(x: selected.x, y: selected.inner.y)"].join("\n");
    const expected = {errors: [], points: [[83,17]]};
    expect(await inspect(source)).toEqual([expected, expected]);
  });
});
