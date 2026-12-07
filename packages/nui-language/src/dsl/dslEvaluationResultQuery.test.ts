import { describe, expect, it } from "vitest";
import { createNuiLanguageSession } from "../nuiLanguageSession";
import { queryDslEvaluationResult, readDslEvaluationResult } from "./dslEvaluationResultQuery";

const compiled = (text: string) => {
  const result = createNuiLanguageSession(text).runtimeEvaluationSnapshot();
  if (!result) throw new Error("fixture did not compile");
  return result.compiled;
};

describe("Source const result query", () => {
  it("uses exact authored ranges for a declaration and a direct reference in a CRLF source", () => {
    const doc = compiled("nui 1\r\nconst width: number = 10 + 5\r\nconst copy: number = width // width");
    const declaration = queryDslEvaluationResult(doc, { line: 1, character: 7 });
    const ref = queryDslEvaluationResult(doc, { line: 2, character: 22 });
    expect(declaration).toMatchObject({ expression: "10 + 5", token: { from: 12, to: 17 } });
    expect(ref).toMatchObject({ expression: "width", reference: declaration?.owner });
    expect(ref?.owner).not.toEqual(declaration?.owner);
    expect(queryDslEvaluationResult(doc, { line: 1, character: 11 })).toBeNull();
    expect(queryDslEvaluationResult(doc, { line: 2, character: 30 })).toBeNull();
    expect(queryDslEvaluationResult(doc, { line: 2, character: 100 })).toBeNull();
  });

  it("uses the inner binding identity and identifies the selected arithmetic operand", () => {
    const doc = compiled("nui 1\nconst width: number = 5\ngroup G {\n  const width: number = 7\n  const copy: number = width\n  const sum: number = width + 1\n}");
    const outer = queryDslEvaluationResult(doc, { line: 1, character: 7 });
    const inner = queryDslEvaluationResult(doc, { line: 3, character: 9 });
    const ref = queryDslEvaluationResult(doc, { line: 4, character: 24 });
    expect(inner?.owner).not.toEqual(outer?.owner);
    expect(ref?.reference).toEqual(inner?.owner);
    expect(queryDslEvaluationResult(doc, { line: 5, character: 23 })?.selector?.targetPath).toEqual([{ role: "left" }]);
    expect(queryDslEvaluationResult(doc, { line: 5, character: 27 })).toBeNull();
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
  expect(at(line.indexOf("("))).toBeNull();
  expect(at(line.indexOf(")"))).toBeNull();
  expect(at(line.indexOf("-") - 1)).toBeNull();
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
