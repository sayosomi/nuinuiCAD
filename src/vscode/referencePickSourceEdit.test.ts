import { describe, expect, it } from "vitest";
import { compileDslDocument, type CompiledDslDocument } from "@nuinuicad/nui-language";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import { queryDslReferencePickTarget } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { referencePickSeedReferences, referencePickTargetProofFor } from "./referencePickProtocol";
import { planVscodeReferencePickSourceEdit, planVscodeReferencePickExplicitEdit } from "./referencePickSourceEdit";
import { referencePickCandidates, referencePickSourceIdentityAtTarget } from "../model/referencePickCandidates";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { evaluateElementsReference } from "../geometry/evaluationEngine";

const REVISION = 82;

const compile = (source: string, sourceRevision = REVISION, authoredRoles?: true): CompiledDslDocument => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision }, authoredRoles);
  return compileDslDocument(source, {
    preparsed: parsed,
    stagedRootScalarReferenceRoles: authoredRoles,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `pick-edit:${index}`]))
  });
};

const fixture = (source: string, fragment: string, cursorOffset = 0, authoredRoles?: true) => {
  const compiled = compile(source, REVISION, authoredRoles);
  const fragmentStart = source.indexOf(fragment);
  if (fragmentStart < 0) throw new Error(`missing fragment: ${fragment}`);
  const position = fragmentStart + cursorOffset;
  const target = queryDslReferencePickTarget({
    source: { normalizedSource: source, sourceRevision: REVISION },
    position,
    semantic: { sourceRevision: REVISION, sourceText: source, compiled }
  });
  if (!target) throw new Error(`missing target: ${fragment}`);
  const proof = referencePickTargetProofFor(source, target);
  if (!proof) throw new Error(`missing proof: ${fragment}`);
  return { compiled, position, proof };
};

describe("planVscodeReferencePickSourceEdit", () => {
  it.each([
    ["polyline(points:[A, B])", "[A, B]", "A", "B"],
    ["join(paths:[L, R])", "[L, R]", "L", "R"],
    ["offset(sources:[L, R],distance:2,side:@left)", "[L, R]", "L", "R"],
    ["mirrorCopy(axis1:A,axis2:C,baseLines:[L, R])", "[L, R]", "L", "R"]
  ])("#2916 rejects repeated confirmations for %s", (call, list, first, second) => {
    const text = ["nui 1", "point A=coordinate(x:0,y:0)", "point B=coordinate(x:10,y:0)",
      "point C=coordinate(x:20,y:10)", "line L=segment(start:A,end:B)", "line R=segment(start:B,end:C)",
      "line Work=" + call].join("\n");
    const { compiled, position, proof } = fixture(text, list, 1, true);
    expect(compiled.diagnostics).toEqual([]);
    const a = { base: first }, b = { base: second };
    const plan = (references: typeof a[], allowedCandidateReferences = [a, b]) => planVscodeReferencePickSourceEdit({
      source: { normalizedSource: text, sourceRevision: REVISION }, compiled, targetProof: proof,
      normalizedSourceOffset: position, references, allowedCandidateReferences
    });
    expect(plan([a, b])?.replacement).toBe(list);
    expect(plan([a, b, { ...a }])).toBeNull();
    expect(plan([a, b, { ...a }], [b])).toBeNull();
  });

  it("#2916 distinguishes selectors and occurrences while normalizing wire ordinals", () => {
    const text = ["nui 1", "line L=segment(start:(0,0),end:(10,0))",
      "line R=segment(start:(10,0),end:(20,5))", "const edges: path[] = [L, R]",
      "line Work=polyline(points:[L#start, L#end])"].join("\n");
    const { compiled, position, proof } = fixture(text, "[L#start", 1, true);
    expect(compiled.diagnostics).toEqual([]);
    const first = { base: "edges", occurrenceIndex: 0, pointKey: "start" };
    const second = { ...first, occurrenceIndex: 1 };
    const end = { ...first, pointKey: "end" };
    const plan = (occurrenceIndex: number | string) => planVscodeReferencePickSourceEdit({
      source: { normalizedSource: text, sourceRevision: REVISION }, compiled, targetProof: proof,
      normalizedSourceOffset: position, references: [first, end, { ...second, occurrenceIndex }],
      allowedCandidateReferences: [first, end, second]
    });
    expect(plan("1")?.replacement).toBe("[edges[0]#start, edges[0]#end, edges[1]#start]");
    expect(plan("0")).toBeNull();
  });

  it("#2542 inserts same-Module generated parts with dot selectors in mirrorCopy", () => {
    const source = [
      "nui 1", "module Face() {",
      "  point O = coordinate(x: 0, y: 0)",
      "  point Axis = coordinate(x: 0, y: 20)",
      "  line Base = segment(start: O, end: (20, 0))",
      "  point Cut = coordinate(x: 10, y: 0)",
      "  namespace face {",
      "    line Other = segment(start: (0, 5), end: (20, 5))",
      "    transformCopy head_dart_upper(startPoint: O, endPoint: Axis, angleDeg: 0, mirrorX: false, parts: [upper: Base])",
      "  }",
      "  namespace seam {",
      "    extract Extract(source: Base, parts: [top_line: start..Cut, side_lower_line: Cut..end])",
      "    line Target = mirrorCopy(axis1: O, axis2: Axis, baseLines: [Base])",
      "  }",
      "}", "example {", "  instance Sample = Face()", "}"
    ].join("\n");
    const { compiled, proof, position } = fixture(source, "baseLines: [Base]", "baseLines: [".length, true);
    if (!isLastGoodDslDocument(compiled)) throw new Error("missing current fixture document");
    const snapshot = { normalizedSource: source, sourceRevision: REVISION };
    const target = queryDslReferencePickTarget({ source: snapshot, position,
      semantic: { sourceRevision: REVISION, sourceText: source, compiled } })!;
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const origins = compiled.moduleMaterialization!.originByRuntimeElementId;
    const declarations = compiled.sourceLexicalNamespace!.allDeclarations;
    const evaluation = evaluateElementsReference(compiled.document.elements, buildEvaluationOptions({
      compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
    }));
    const options = referencePickCandidates({ compiled, evaluation, target, stagedAuthoredMembers: true });
    const desired = ["top_line", "upper", "side_lower_line", "Other"] as const;
    const entries = desired.map(name => {
      const declaration = declarations.find(item => item.name === name && item.kind === "geometry");
      if (!declaration) throw new Error(`missing authored declaration ${name}`);
      const candidate = options.find(item => origins.get(item.elementId)?.sourceStatementId === declaration.statementId);
      const option = candidate?.options.find(item => item.kind === "geometry");
      if (!option) throw new Error(`missing candidate for ${name}`);
      return { id: declaration.statementId, reference: option.reference };
    });
    const references = entries.map(({ reference }) => reference);
    const edit = planVscodeReferencePickSourceEdit({ source: snapshot, compiled, normalizedSourceOffset: position,
      targetProof: proof, references, allowedCandidateReferences: options.flatMap(option => option.options.map(item => item.reference)) });
    expect(edit?.replacement).toBe("[Extract.top_line, face::head_dart_upper.upper, Extract.side_lower_line, face::Other]");
    for (const { id, reference } of entries) {
      expect(referencePickSourceIdentityAtTarget(compiled, target, reference)?.declarationStatementId).toBe(id);
    }
    const rewritten = source.slice(0, edit!.range.from) + edit!.replacement + source.slice(edit!.range.to);
    expect(compile(rewritten, REVISION + 1, true).diagnostics.filter(d => d.severity === "error")).toEqual([]);
  });

  it("seeds and edits a multiline array without rewriting its comments or adjacent source", () => {
    const array = "[\n    A, // keep A\n    // standalone\n    B // keep comment text\n  ]";
    const source = [
      "nui 1",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "line B = segment(start: (10, 0), end: (20, 0))",
      "line C = segment(start: (20, 0), end: (30, 0))",
      `line J = join(paths: ${array}, closed: false) // outside`
    ].join("\n");
    const { compiled, proof } = fixture(source, "B // keep");
    const A = { base: "A" }, B = { base: "B" }, C = { base: "C" };
    expect(referencePickSeedReferences(proof)).toEqual([A, B]);
    const input = { source: { normalizedSource: source, sourceRevision: REVISION }, compiled,
      normalizedSourceOffset: proof.range.from, targetProof: proof, allowedCandidateReferences: [A, B, C] };
    const apply = (references: typeof A[]) => {
      const edit = planVscodeReferencePickSourceEdit({ ...input, references });
      expect(edit?.range).toEqual(proof.range);
      return source.slice(0, edit!.range.from) + edit!.replacement + source.slice(edit!.range.to);
    };
    expect(apply([A, B])).toBe(source);
    expect(apply([A, B, C])).toBe(source.replace("B // keep comment text\n", "B, // keep comment text\n    C\n"));
    expect(apply([A])).toBe(source.replace("A, //", "A //").replace("B //", " //"));
    expect(apply([A, C, B])).toBe(source.replace("    B //", "    C,\n    B //"));
    expect(planVscodeReferencePickSourceEdit({ ...input, references: [B, A] })).toBeNull();
    expect(planVscodeReferencePickSourceEdit({ ...input, references: [A, { base: "Fake" }] })).toBeNull();
    expect(planVscodeReferencePickSourceEdit({ ...input, references: [A], targetProof: { ...proof, oldText: "[A]" } })).toBeNull();
  });

  it("keeps standalone trivia on removal and refuses to split an inline note from an existing reference", () => {
    const array = "[\n    A,\n    // standalone\n    /* note for B */ B,\n  ]";
    const source = [
      "nui 1",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "line B = segment(start: (10, 0), end: (20, 0))",
      "line C = segment(start: (20, 0), end: (30, 0))",
      `line J = join(paths: ${array}, closed: false)`
    ].join("\n");
    const { compiled, proof } = fixture(source, "B,");
    const A = { base: "A" }, B = { base: "B" }, C = { base: "C" };
    const plan = (references: typeof A[]) => planVscodeReferencePickSourceEdit({
      source: { normalizedSource: source, sourceRevision: REVISION }, compiled, targetProof: proof,
      normalizedSourceOffset: proof.range.from, references, allowedCandidateReferences: [A, B, C]
    });
    expect(plan([B])?.replacement).toBe("[\n    // standalone\n    /* note for B */ B,\n  ]");
    expect(plan([A, C, B])).toBeNull();
  });

  it.each([
    { first: "    A\n    ,", removable: true },
    { first: "    G[\n    // standalone inside occurrence\n    0\n    ],", removable: false }
  ])("validates the whole statement before removing $first", ({ first, removable }) => {
    const array = `[\n${first}\n    // keep independently\n    B,\n    C,\n  ]`;
    const source = [
      "nui 1",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "for i in range(min: 0, max: 1, step: 1) {",
      "  line G = segment(start: (i, 0), end: (10, 0))",
      "}",
      "line B = segment(start: (10, 0), end: (20, 0))",
      "line C = segment(start: (20, 0), end: (30, 0))",
      `line J = join(paths: ${array}, closed: false)`
    ].join("\n");
    const { compiled, proof } = fixture(source, "B,");
    expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const references = [{ base: "B" }, { base: "C" }];
    const plan = planVscodeReferencePickSourceEdit({
      source: { normalizedSource: source, sourceRevision: REVISION }, compiled, targetProof: proof,
      normalizedSourceOffset: proof.range.from, references, allowedCandidateReferences: references
    });
    if (!removable) {
      expect(referencePickSeedReferences(proof)).toMatchObject([{ base: "G", occurrenceIndex: "0" }, ...references]);
      expect(plan).toBeNull();
      return;
    }
    expect(plan?.replacement).toBe("[\n    // keep independently\n    B,\n    C,\n  ]");
    const after = source.slice(0, plan!.range.from) + plan!.replacement + source.slice(plan!.range.to);
    expect(compile(after).diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  });

  it("requires authorization for the authored partial prefix and preserves the whole-target proof", () => {
    const source = "nui 1\nline A = segment(start: (0, 0), end: (10, 0))\nline B = segment(start: (0, 10), end: (10, 10))\nmove [A, ] as kept(from: (0, 0), to: (1, 0)) // retained";
    const { compiled, position, proof } = fixture(source, "[A, ]", 1);
    const input = { source: { normalizedSource: source, sourceRevision: REVISION }, compiled,
      normalizedSourceOffset: position, targetProof: proof, references: [{ base: "A" }, { base: "B" }],
      allowedCandidateReferences: [{ base: "A" }, { base: "B" }] };
    const plan = planVscodeReferencePickSourceEdit(input)!;
    expect(plan.range).toEqual(proof.range);
    expect(source.slice(0, plan.range.from) + plan.replacement + source.slice(plan.range.to))
      .toBe(source.replace("[A, ]", "[A, B]"));
    expect(planVscodeReferencePickSourceEdit({ ...input, references: [{ base: "B" }], allowedCandidateReferences: [{ base: "B" }] })).toBeNull();
    expect(planVscodeReferencePickSourceEdit({ ...input, source: { ...input.source, sourceRevision: REVISION + 1 } })).toBeNull();
    // Explicitly deselecting an authorized seed remains supported.
    expect(planVscodeReferencePickSourceEdit({ ...input, references: [{ base: "B" }] })?.replacement).toBe("[B]");
  });
  it("replaces the whole ordered edge target and enforces cardinality and exact proof", () => {
    const source = "nui 1\nline A = segment(start: (0, 0), end: (10, 0))\nline B = segment(start: (10, -10), end: (10, 10))\nedge [A#end, B#start](index: 0) // retained";
    const { compiled, position, proof } = fixture(source, "[A#end, B#start]", 1, true);
    const references = [{ base: "B", pointKey: "start" }, { base: "A", pointKey: "end" }];
    const input = { source: { normalizedSource: source, sourceRevision: REVISION }, compiled,
      normalizedSourceOffset: position, targetProof: proof, references, allowedCandidateReferences: references, requiresGraphDraftValidation:true };
    expect(planVscodeReferencePickSourceEdit({...input,requiresGraphDraftValidation:false})).toBeNull();
    const plan = planVscodeReferencePickSourceEdit(input)!;
    expect(source.slice(plan.range.from, plan.range.to)).toBe("[A#end, B#start]");
    expect(plan.replacement).toBe("[B#start, A#end]");
    expect(source.slice(0, plan.range.from) + plan.replacement + source.slice(plan.range.to))
      .toContain("edge [B#start, A#end](index: 0) // retained");
    expect(planVscodeReferencePickSourceEdit({ ...input, references: references.slice(0, 1) })).toBeNull();
    expect(planVscodeReferencePickSourceEdit({ ...input, references: [] })).toBeNull();
    expect(planVscodeReferencePickSourceEdit({ ...input, targetProof: { ...proof, selectionCount: { min: 1 } } })).toBeNull();
    expect(planVscodeReferencePickSourceEdit({ ...input, source: { ...input.source, sourceRevision: REVISION + 1 } })).toBeNull();
  });

  it("inserts a bare target into an empty header without touching comments", () => {
    const source = "nui 1\nline A = segment(start: (0, 0), end: (10, 0))\nreverse () // retained";
    const { compiled, position, proof } = fixture(source, "reverse ()", "reverse ".length, true);
    const refs = [{ base: "A" }];
    const plan = planVscodeReferencePickSourceEdit({ source: { normalizedSource: source, sourceRevision: REVISION }, compiled,
      normalizedSourceOffset: position, targetProof: proof, references: refs, allowedCandidateReferences: refs })!;
    expect(source.slice(0, plan.range.from) + plan.replacement + source.slice(plan.range.to))
      .toContain("reverse A() // retained");
    const retired = source.replace("reverse ()", "reverse A as kept()");
    expect(compile(retired, REVISION, true).diagnostics).toContainEqual(
      expect.objectContaining({ code: "malformed-transformation-target" })
    );
  });
  it("revalidates the exact target and replaces a complete numeric property operand", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line Base = segment(start: A, end: B)",
      "line Other = segment(start: A, end: B)",
      "point P = offset(from: A, dx: Base#length, dy: 0)"
    ].join("\n");
    const { compiled, position, proof } = fixture(source, "Base#length", 0, true);
    const plan = planVscodeReferencePickSourceEdit({
      source: { normalizedSource: source, sourceRevision: REVISION },
      compiled,
      normalizedSourceOffset: position,
      targetProof: proof,
      references: [],
      allowedCandidateReferences: [{ base: "Base" }, { base: "Other" }],
      numericProperty: { reference: { base: "Other" }, property: "length" },
      requiresGraphDraftValidation:true,
      allowedNumericCandidates: [
        { reference: { base: "Base" }, properties: ["length"] },
        { reference: { base: "Other" }, properties: ["length"] }
      ]
    });

    expect(plan).not.toBeNull();
    expect(plan?.range).toEqual({
      from: source.indexOf("Base#length"),
      to: source.indexOf("Base#length") + "Base#length".length
    });
    const next = source.slice(0, plan!.range.from) + plan!.replacement + source.slice(plan!.range.to);
    expect(next).toContain("dx: Other#length");
    expect(next).not.toContain("Base#length");
    expect(plan?.caretNormalizedOffset).toBe(plan!.range.from + "Other#length".length);
  });

  it("replaces a reference list as one canonical edit and permits removing every draft item", () => {
    const source = [
      "nui 1",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "line B = segment(start: (0, 10), end: (10, 10))",
      "line C = segment(start: (0, 20), end: (10, 20))",
      "line Seam = offset(sources: [A, B], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)"
    ].join("\n");
    const { compiled, position, proof } = fixture(source, "[A, B]", 1);
    const changed = planVscodeReferencePickSourceEdit({
      source: { normalizedSource: source, sourceRevision: REVISION },
      compiled,
      normalizedSourceOffset: position,
      targetProof: proof,
      references: [{ base: "A" }, { base: "C" }],
      allowedCandidateReferences: [{ base: "A" }, { base: "B" }, { base: "C" }]
    });
    expect(changed?.replacement).toBe("[A, C]");

    const empty = planVscodeReferencePickSourceEdit({
      source: { normalizedSource: source, sourceRevision: REVISION },
      compiled,
      normalizedSourceOffset: position,
      targetProof: proof,
      references: [],
      allowedCandidateReferences: [{ base: "A" }, { base: "B" }, { base: "C" }]
    });
    expect(empty?.replacement).toBe("[]");
  });

  it("rejects stale target proofs and references outside the captured candidate set", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "point P = offset(from: A, dx: 0, dy: 0)"
    ].join("\n");
    const { compiled, position, proof } = fixture(source, "from: A", "from: ".length);
    expect(planVscodeReferencePickSourceEdit({
      source: { normalizedSource: source, sourceRevision: REVISION },
      compiled,
      normalizedSourceOffset: position,
      targetProof: proof,
      references: [{ base: "Forged" }],
      allowedCandidateReferences: [{ base: "B" }]
    })).toBeNull();

    const staleSource = source.replace("from: A", "from: B");
    const staleCompiled = compile(staleSource, REVISION + 1);
    expect(planVscodeReferencePickSourceEdit({
      source: { normalizedSource: staleSource, sourceRevision: REVISION + 1 },
      compiled: staleCompiled,
      normalizedSourceOffset: position,
      targetProof: proof,
      references: [{ base: "B" }],
      allowedCandidateReferences: [{ base: "B" }]
    })).toBeNull();
  });

  it("writes a complete numeric property expression in one replacement", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line Base = segment(start: A, end: B)",
      "point P = offset(from: A, dx: 20, dy: 0)"
    ].join("\n");
    const { compiled, position, proof } = fixture(source, "20", 1, true);
    const plan = planVscodeReferencePickSourceEdit({
      source: { normalizedSource: source, sourceRevision: REVISION },
      compiled,
      normalizedSourceOffset: position,
      targetProof: proof,
      references: [],
      allowedCandidateReferences: [{ base: "Base" }],
      numericProperty: { reference: { base: "Base" }, property: "length" },
      requiresGraphDraftValidation:true,
      allowedNumericCandidates: [{ reference: { base: "Base" }, properties: ["length"] }]
    });
    expect(plan).toMatchObject({ replacement: "Base#length" });
    expect(source.slice(0, plan!.range.from) + plan!.replacement + source.slice(plan!.range.to))
      .toContain("dx: Base#length");
  });

  it("inserts complete numeric property expressions for empty declaration and coordinate operands", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line Base = segment(start: A, end: B)",
      "const X: number = ",
      "point P = coordinate(x: 0, y: )"
    ].join("\n");
    const compiled = compile(source, REVISION, true);
    const numericCandidate = { reference: { base: "Base" }, properties: ["length"] as const };

    const planFor = (position: number) => {
      const target = queryDslReferencePickTarget({
        source: { normalizedSource: source, sourceRevision: REVISION },
        position,
        semantic: { sourceRevision: REVISION, sourceText: source, compiled }
      });
      if (!target) throw new Error(`missing empty target at ${position}`);
      const proof = referencePickTargetProofFor(source, target);
      if (!proof) throw new Error(`missing empty proof at ${position}`);
      return planVscodeReferencePickSourceEdit({
        source: { normalizedSource: source, sourceRevision: REVISION },
        compiled,
        normalizedSourceOffset: position,
        targetProof: proof,
        references: [],
        allowedCandidateReferences: [{ base: "Base" }],
        numericProperty: { reference: numericCandidate.reference, property: "length" },
        allowedNumericCandidates: [numericCandidate]
      });
    };

    const declarationPosition = source.indexOf("const X: number =") + "const X: number =".length;
    const declarationPlan = planFor(declarationPosition);
    expect(declarationPlan).toMatchObject({
      range: { from: declarationPosition, to: declarationPosition },
      replacement: "Base#length",
      caretNormalizedOffset: declarationPosition + "Base#length".length
    });

    const coordinatePosition = source.indexOf("y: )") + "y: ".length;
    const coordinatePlan = planFor(coordinatePosition);
    expect(coordinatePlan).toMatchObject({
      range: { from: coordinatePosition, to: coordinatePosition },
      replacement: "Base#length",
      caretNormalizedOffset: coordinatePosition + "Base#length".length
    });
  });

  it("rejects forged and unsupported numeric results", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line Base = segment(start: A, end: B)",
      "point P = offset(from: A, dx: Base#length, dy: 0)"
    ].join("\n");
    const { compiled, position, proof } = fixture(source, "Base#length", 0, true);
    const planFor = (reference: { base: string; pointKey?: string }, property: string) =>
      planVscodeReferencePickSourceEdit({
        source: { normalizedSource: source, sourceRevision: REVISION },
        compiled,
        normalizedSourceOffset: position,
        targetProof: proof,
        references: [],
        allowedCandidateReferences: [{ base: "Base" }],
        numericProperty: { reference, property: property as never },
        allowedNumericCandidates: [{ reference: { base: "Base" }, properties: ["length"] }]
      });
    expect(planFor({ base: "Missing" }, "length")).toBeNull();
    expect(planFor({ base: "Base" }, "startHandleLength")).toBeNull();
    expect(planFor({ base: "Base" }, "endAngleDeg")).toBeNull();
    expect(planFor({ base: "Base", pointKey: "start" }, "length")).toBeNull();
  });
});


it.each(["valid", "version", "uri", "negative", "reversed", "outside", "fraction", "old-text", "replacement", "non-reference"])("explicit text-edit proof validates %s independently of DSL semantics", kind => {
  const source = "nui 1\nextract E(source: , parts: [a: ..])";
  const at = source.indexOf("source: ") + "source: ".length;
  const proof = { documentUri: "file:///pick.nui", documentVersion: 3, range: { from: at, to: at }, oldText: "", replacement: "A#y" };
  const current = { documentUri: proof.documentUri, documentVersion: 3, source, canonicalText: "A#y" };
  if (kind === "version") current.documentVersion++;
  if (kind === "uri") current.documentUri = "file:///other.nui";
  if (kind === "negative") proof.range.from = -1;
  if (kind === "reversed") proof.range.to--;
  if (kind === "outside") proof.range.to = source.length + 1;
  if (kind === "fraction") proof.range.from += 0.5;
  if (kind === "old-text") proof.oldText = "different";
  if (kind === "replacement") current.canonicalText = "B";
  if (kind === "non-reference") proof.replacement = current.canonicalText = "arbitrary text";
  const plan = planVscodeReferencePickExplicitEdit(proof, current);
  if (kind === "valid") expect(plan).toMatchObject({ range: proof.range, replacement: "A#y" });
  else expect(plan).toBeNull();
});

it.each(["A#start", "G::I.Edge#end", "Parts.Bit#start", "G::I.Edge#end#x"])(
  "keeps full authored spelling in an exact explicit edit: %s",
  replacement => {
    const source = "nui 1\n";
    const proof = { documentUri: "file:///pick.nui", documentVersion: 3,
      range: { from: source.length, to: source.length }, oldText: "", replacement };
    const current = { documentUri: proof.documentUri, documentVersion: 3, source, canonicalText: replacement };
    expect(planVscodeReferencePickExplicitEdit(proof, current)).toEqual({
      range: proof.range, replacement, caretNormalizedOffset: source.length + replacement.length
    });
    const trailing = replacement + " extra";
    expect(planVscodeReferencePickExplicitEdit({ ...proof, replacement: trailing }, { ...current, canonicalText: trailing })).toBeNull();
  }
);

it.each([
  ["line Result = segment(start: Base#start, end: (30, 0))", "Base#start", "start", "Use.Edge#start"],
  ["path Result = from(source: Base)", "source: Base", undefined, "Use.Edge"],
  ["line Result = offset(sources: [Base], distance: 1, side: @right, closed: false)", "[Base]", undefined, "[Use.Edge]"]
] as const)("#2320 retains published authored geometry identity when editing %s", (statement, sourceSlot, pointKey, replacement) => {
  const text = [
    "nui 1",
    "module Make() {",
    "  line Edge = segment(start: (2, 3), end: (12, 3))",
    "  export { Edge: Edge }",
    "}",
    "instance Use = Make()",
    "line Base = segment(start: (0, 0), end: (4, 0))",
    statement
  ].join("\n");
  const source = { normalizedSource: text, sourceRevision: REVISION };
  const compileAuthored = (normalizedSource: string) => {
    const preparsed = parseDslSnapshot({ normalizedSource, sourceRevision: REVISION });
    return compileDslDocument(normalizedSource, { preparsed, stagedRootScalarReferenceRoles: true,
      assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `authored-geometry-edit:${index}`])) });
  };
  const compiled = compileAuthored(text);
  expect(compiled.diagnostics).toEqual([]);
  const offset = text.indexOf(sourceSlot) + (sourceSlot.startsWith("source: ") ? "source: ".length : 2);
  const target = queryDslReferencePickTarget({ source, position: offset, semantic: { sourceRevision: REVISION, compiled } });
  if (!target) throw new Error("Expected an authored Pick target");
  const proof = referencePickTargetProofFor(text, target);
  const confirmed = { base: "Use::Edge", ...(pointKey ? { pointKey } : {}) };
  const published = { ...confirmed, authoredMember: { receiver: "Use", name: "Edge" } };
  const plan = planVscodeReferencePickSourceEdit({ source, compiled, targetProof: proof,
    normalizedSourceOffset: offset, references: [confirmed], allowedCandidateReferences: [published] });
  expect(plan?.replacement).toBe(replacement);
  const patched = text.slice(0, plan!.range.from) + plan!.replacement + text.slice(plan!.range.to);
  expect(compileAuthored(patched).diagnostics).toEqual([]);
});

it.each([
  ["line Result = offset(sources: [\n    Use.Edge, // keep this exact comment\n    Base,\n  ], distance: 1, side: @right, closed: false)", "Use.Edge, //", "[\n    Use.Edge, // keep this exact comment\n    Other,\n  ]"],
  ["extend Base#end(to: Other#end)", "Base#end", "Other#start"]
] as const)("#2320 preserves authored seeds while editing %s", (statement, sourceSlot, replacement) => {
  const text = [
    "nui 1",
    "module Make() {",
    "  line Edge = segment(start: (2, 3), end: (12, 3))",
    "  export { Edge: Edge }",
    "}",
    "instance Use = Make()",
    "line Base = segment(start: (0, 0), end: (4, 0))",
    "line Other = segment(start: (4, 0), end: (8, 0))",
    statement
  ].join("\n");
  const source = { normalizedSource: text, sourceRevision: REVISION };
  const compileAuthored = (normalizedSource: string) => {
    const preparsed = parseDslSnapshot({ normalizedSource, sourceRevision: REVISION }, true);
    return compileDslDocument(normalizedSource, { preparsed, stagedRootScalarReferenceRoles: true,
      assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `authored-seed-edit:${index}`])) });
  };
  const compiled = compileAuthored(text);
  expect(compiled.diagnostics).toEqual([]);
  const offset = text.indexOf(sourceSlot) + 2;
  const target = queryDslReferencePickTarget({ source, position: offset, semantic: { sourceRevision: REVISION, compiled } });
  if (!target) throw new Error("Expected a current authored seed target");
  const proof = referencePickTargetProofFor(text, target);
  const member = { base: "Use::Edge", authoredMember: { receiver: "Use", name: "Edge" } };
  const transformation = statement.startsWith("extend ");
  const old = transformation ? [{ base: "Base", pointKey: "end" }] : [member, { base: "Base" }];
  const references = transformation ? [{ base: "Other", pointKey: "start" }] : [member, { base: "Other" }];
  expect(referencePickSeedReferences(proof, true)).toEqual(old);
  const plan = planVscodeReferencePickSourceEdit({ source, compiled, targetProof: proof,
    normalizedSourceOffset: offset, references, allowedCandidateReferences: [...old, ...references], ...(transformation?{requiresGraphDraftValidation:true}:{}) });
  expect(plan?.replacement).toBe(replacement);
  const patched = text.slice(0, plan!.range.from) + plan!.replacement + text.slice(plan!.range.to);
  expect(compileAuthored(patched).diagnostics).toEqual([]);
});

it.each([
  [{ base: "I::Edge", authoredMember: { receiver: "I", name: "Edge" } }, "I.Edge", "I::Edge"],
  [{ base: "G::Edge" }, "G::Edge", "G.Edge"],
  [{ base: "E::Whole", authoredMember: { receiver: "E", name: "Whole" } }, "E.Whole", "E::Whole"]
] as const)("#2320 does not retain a wrong-role multiline seed when explicitly selecting %s", (canonical, allowedText, wrongText) => {
  const head = [
    "nui 1", "line A = segment(start: (0, 0), end: (4, 0))", "line B = segment(start: (4, 0), end: (8, 0))",
    "namespace G {", "  line Edge = segment(start: (8, 0), end: (12, 0))", "}",
    "module Make() {", "  line Edge = segment(start: (8, 0), end: (12, 0))", "  export { Edge: Edge }", "}",
    "instance I = Make()", "extract E(source: A, parts: [Whole: start..end])"
  ].join("\n");
  const ordinary = { base: "B" };
  for (const spelling of [wrongText, allowedText]) {
    const text = head + `\nline J = join(paths: [\n    ${spelling}, // keep this\n    B,\n  ], closed: false) // outside`;
    const source = { normalizedSource: text, sourceRevision: REVISION };
    const { compiled, proof } = fixture(text, spelling + ", //");
    if (spelling === wrongText) {
      const seeds = referencePickSeedReferences(proof, true);
      expect(seeds).toHaveLength(2);
      expect(planVscodeReferencePickSourceEdit({ source, compiled, targetProof: proof,
        normalizedSourceOffset: proof.range.from, references: seeds!, allowedCandidateReferences: [ordinary] })).toBeNull();
    }
    const plan = planVscodeReferencePickSourceEdit({ source, compiled, targetProof: proof,
      normalizedSourceOffset: proof.range.from, references: [canonical, ordinary], allowedCandidateReferences: [canonical, ordinary] });
    expect(plan?.range).toEqual(proof.range);
    expect(plan?.replacement).toBe(`[\n    ${allowedText}, // keep this\n    B,\n  ]`);
    const patched = text.slice(0, plan!.range.from) + plan!.replacement + text.slice(plan!.range.to);
    expect(patched).toBe(text.replace(spelling + ", //", allowedText + ", //"));
  }
});

it("#2320 preserves a proved indexed collection seed that is not a published bare candidate", () => {
  const list = "[\n    paths[0], // keep occurrence\n    B,\n  ]";
  const text = [
    "nui 1", "line A = segment(start: (0, 0), end: (4, 0))",
    "line B = segment(start: (4, 0), end: (8, 0))",
    "const paths: path[] = [A]", `line J = join(paths: ${list}, closed: false)`
  ].join("\n");
  const { compiled, proof } = fixture(text, "paths[0], //");
  expect(compiled.diagnostics).toEqual([]);
  const plan = planVscodeReferencePickSourceEdit({
    source: { normalizedSource: text, sourceRevision: REVISION }, compiled, targetProof: proof,
    normalizedSourceOffset: proof.range.from, references: [{ base: "paths", occurrenceIndex: 0 }, { base: "B" }],
    allowedCandidateReferences: [{ base: "B" }]
  });
  expect(plan?.range).toEqual(proof.range);
  expect(plan?.replacement).toBe(list);
});

it("#2570 a visible marker without current draft authority cannot be filled", () => {
  const top = "nui 1\npoint A = coordinate(x: 0, y: 0)\n";
  const withAllow = (allow: string) => top + `const Allow: ${allow}\n` +
    "line Work = polyline(points: [A, (9,9), <?>], closed: Allow)\n";
  for (const [source, expected] of [
    [withAllow("boolean = true"), true], [withAllow('string = "no"'), false]
  ] as const) {
    const { compiled, position, proof } = fixture(source, "<?>", 1, true);
    const reference = { base: "A" };
    expect(Boolean(compiled.unassignedReferenceDraft), JSON.stringify(compiled.diagnostics)).toBe(expected);
    if (!expected) expect(compiled.diagnostics.map(item => item.code)).toContain("property-binding-type-mismatch");
    const plan = planVscodeReferencePickSourceEdit({
      source: { normalizedSource: source, sourceRevision: REVISION },
      compiled, normalizedSourceOffset: position, targetProof: proof,
      references: [reference], allowedCandidateReferences: [reference]
    });
    expect(Boolean(plan)).toBe(expected);
    if (!expected) {
      // A current parser target alone is not a publication receipt, even
      // when the current diagnostic list has not presented the marker yet.
      expect(planVscodeReferencePickSourceEdit({
        source: { normalizedSource: source, sourceRevision: REVISION },
        compiled: { ...compiled, diagnostics: compiled.diagnostics.filter(item => item.code !== "unassigned-geometry-reference") },
        normalizedSourceOffset: position, targetProof: proof,
        references: [reference], allowedCandidateReferences: [reference]
      })).toBeNull();
    }
  }
});

it.each(["root", "module"] as const)("#2609 changes only the selected multiline %s edge operand", mode => {
  const first = "Outer::Seam::A#end";
  const source = [
    "nui 1", ...(mode === "module" ? ["module Draft() {"] : []),
    "namespace Outer {", "namespace Seam {",
    "line A = segment(start: (0, 0), end: (10, 0))",
    "line B = segment(start: (8, -2), end: (8, 6))",
    "line C = segment(start: (0, 2), end: (10, 2))",
    "edge [", "  " + first + ", // keep", "  B#start", "](index: 0)",
    "}", "}", ...(mode === "module" ? ["}", "example {", "instance Demo = Draft()", "}"] : [])
  ].join("\n");
  const { compiled, proof, position } = fixture(source, first, 2, true);
  if (!isLastGoodDslDocument(compiled)) throw new Error("expected current Edge fixture");
  const snapshot = { normalizedSource: source, sourceRevision: REVISION };
  const target = queryDslReferencePickTarget({ source: snapshot, position,
    semantic: { sourceRevision: REVISION, compiled } })!;
  const evaluation = evaluateElementsReference(compiled.document.elements, buildEvaluationOptions({
    compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
  }));
  const candidates = referencePickCandidates({ compiled, evaluation, target, stagedAuthoredMembers: true })
    .flatMap(x => x.options.map(o => o.reference));
  const chosen = candidates.find(x => x.base.split("::").at(-1) === "C" && x.pointKey === "end");
  expect(chosen).toBeDefined();
  const plan = planVscodeReferencePickSourceEdit({ source: snapshot, compiled, normalizedSourceOffset: position,
    targetProof: proof, references: [chosen!], allowedCandidateReferences: candidates, ...(mode==="root"?{requiresGraphDraftValidation:true}:{}) });
  expect(plan?.range).toEqual({ from: source.indexOf(first), to: source.indexOf(first) + first.length });
  const rewritten = source.slice(0, plan!.range.from) + plan!.replacement + source.slice(plan!.range.to);
  expect(rewritten).toBe(source.replace(first, chosen!.base + "#end"));
  const after = compile(rewritten, REVISION + 1, true);
  expect(after.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  if (!isLastGoodDslDocument(after)) throw new Error("expected valid rewritten Edge");
  const result = evaluateElementsReference(after.document.elements, buildEvaluationOptions({
    compiledDocument: after, evaluationLimitIndex: after.document.evaluationLimitIndex
  }));
  expect([...result.errors]).toEqual([]);
});


describe("#3005 occurrence-aware ordered Source edits",()=>{
  it.each(["P","::P"])("keeps the exact selected original spelling and refuses invented duplicates (%s)",tail=>{
    const array=`[P, Q, ${tail}]`;
    const source=["nui 1","point P=coordinate(x:0,y:0)","point Q=coordinate(x:10,y:5)",
      "const Path:path=polyline(points:"+array+")","path Out=from(source:Path)"].join("\n");
    const {compiled,position,proof}=fixture(source,array,1,true);
    expect(compiled.diagnostics).toEqual([]);
    const P={base:"P"},Q={base:"Q"};
    const input={source:{normalizedSource:source,sourceRevision:REVISION},compiled,normalizedSourceOffset:position,targetProof:proof,
      allowedCandidateReferences:[P,Q],requiresGraphDraftValidation:true};
    const plan=(rows:number[])=>{
      const references=rows.map(index=>index===1?Q:P);
      return planVscodeReferencePickSourceEdit({...input,references,
        occurrences:references.map((reference,index)=>({reference,sourceOrdinal:rows[index]!}))});
    };
    expect(plan([0,1,2])?.replacement).toBe(array);
    expect(plan([0,1])?.replacement).toBe("[P, Q]");
    const last=plan([1,2]);
    expect(last?.replacement).toBe(`[Q, ${tail}]`);
    expect(referencePickSeedReferences({...proof,oldText:last!.replacement},true)).toEqual([{base:"Q"},{base:tail}]);
    expect(plan([2,1,0])?.replacement).toBe(`[${tail}, Q, P]`);
    expect(plan([0,0,1])).toBeNull();
    expect(planVscodeReferencePickSourceEdit({...input,references:[P,Q]})).toBeNull();
    expect(planVscodeReferencePickSourceEdit({...input,references:[P,Q,P],
      occurrences:[{reference:P,sourceOrdinal:0},{reference:Q,sourceOrdinal:1},{reference:P,sourceOrdinal:null}]})).toBeNull();
    expect(planVscodeReferencePickSourceEdit({...input,references:[P,Q],
      occurrences:[{reference:P,sourceOrdinal:1},{reference:Q,sourceOrdinal:1}]})).toBeNull();
    const rewritten=source.slice(0,last!.range.from)+last!.replacement+source.slice(last!.range.to);
    expect(compile(rewritten,REVISION+1,true).diagnostics).toEqual([]);
  });

  it("moves comments with their explicit original member and keeps standalone trivia",()=>{
    const array="[\n  P, // first\n  // standalone\n  Q, // middle\n  ::P // last\n]";
    const source=["nui 1","point P=coordinate(x:0,y:0)","point Q=coordinate(x:10,y:5)",
      "const Path:path=polyline(points:"+array+")","path Out=from(source:Path)"].join("\n");
    const {compiled,position,proof}=fixture(source,"P, // first",1,true);
    expect(compiled.diagnostics).toEqual([]);
    const P={base:"P"},Q={base:"Q"};
    const plan=(rows:number[])=>{
      const references=rows.map(index=>index===1?Q:P);
      return planVscodeReferencePickSourceEdit({source:{normalizedSource:source,sourceRevision:REVISION},
        compiled,normalizedSourceOffset:position,targetProof:proof,allowedCandidateReferences:[P,Q],requiresGraphDraftValidation:true,references,
        occurrences:references.map((reference,index)=>({reference,sourceOrdinal:rows[index]!}))});
    };
    expect(plan([0,1,2])?.replacement).toBe(array);
    expect(plan([2,1,0])?.replacement).toBe("[\n  ::P, // last\n  // standalone\n  Q, // middle\n  P // first\n]");
    const firstRemoved=plan([1,2])?.replacement;
    const lastRemoved=plan([0,1])?.replacement;
    expect(firstRemoved).toBe("[\n   // first\n  // standalone\n  Q, // middle\n  ::P // last\n]");
    expect(lastRemoved).toBe("[\n  P, // first\n  // standalone\n  Q // middle\n   // last\n]");
    expect(plan([2,0])?.replacement).toContain("// middle");
    for(const replacement of [firstRemoved,lastRemoved,plan([2,1,0])?.replacement]){
      expect(replacement).toBeDefined();
      const rewritten=source.slice(0,proof.range.from)+replacement+source.slice(proof.range.to);
      expect(compile(rewritten,REVISION+1,true).diagnostics).toEqual([]);
    }
  });
});

it("#3005 independently proved dynamic closed count",()=>{
 const list="[P, Q, R, P]";
 const source=["nui 1","const C:boolean=true","point P=coordinate(x:0,y:0)","point Q=coordinate(x:10,y:5)","point R=coordinate(x:10,y:0)","line Result=polyline(points:"+list+",closed:C)"].join("\n");
 const {compiled,position,proof}=fixture(source,list,1,true);
 expect(compiled.diagnostics).toEqual([]);
 const P={base:"P"},Q={base:"Q"},R={base:"R"};
 if(!isLastGoodDslDocument(compiled))throw Error("Expected valid dynamic closed fixture");
 const initial=evaluateElementsReference(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
 expect([...initial.errors]).toEqual([]);
 const plan=planVscodeReferencePickSourceEdit({source:{normalizedSource:source,sourceRevision:REVISION},compiled,normalizedSourceOffset:position,targetProof:proof,allowedCandidateReferences:[P,Q,R],requiresGraphDraftValidation:true,references:[P,Q],occurrences:[{reference:P,sourceOrdinal:0},{reference:Q,sourceOrdinal:1}]});
 expect(plan).toBeNull();
});
