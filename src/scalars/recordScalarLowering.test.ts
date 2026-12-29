import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { describe, expect, it } from "vitest";
import { parseDsl } from "@nuinuicad/nui-language";
import { buildSourceLexicalNamespaceIndex } from "@nuinuicad/nui-language";
import { parseScalarExpression } from "@nuinuicad/nui-language";
import {
  planRecordScalarLowering,
  prepareRecordScalarExpression,
  recordScalarBindingIdFor,
  recordScalarDeclarationVersionIdFor
} from "@nuinuicad/nui-language";

const analyze = (source: string) => {
  const parsed = parseDsl(source);
  const stableIds = new Map(parsed.statements.map((_, index) => [index, `stable-${index}`]));
  const sourceNamespace = buildSourceLexicalNamespaceIndex(parsed.statements, stableIds);
  return {
    parsed,
    sourceNamespace,
    records: sourceNamespace.recordSemanticAnalysis!
  };
};

const expression = (source: string) => {
  const parsed = parseScalarExpression(source, { start: 0, end: source.length });
  if (!parsed.ast) throw new Error(parsed.diagnostics[0]?.message ?? "expression parse failed");
  return parsed.ast;
};

describe("record scalar lowering planner", () => {
  it("creates hidden constructor field bindings in record declaration order", () => {
    const { parsed, sourceNamespace, records } = analyze([
      "nui 1",
      "record Pair(left: number, right: string)",
      'const pair: Pair = Pair(right: "R", left: 1)'
    ].join("\n"));

    expect(parsed.diagnostics).toEqual([]);
    expect(sourceNamespace.diagnostics).toEqual([]);

    const plan = planRecordScalarLowering({ analysis: records, sourceNamespace });
    expect(plan.unresolvedValueStatementIds).toEqual([]);
    expect(plan.bindingSeeds).toHaveLength(2);
    expect(plan.bindingSeeds.map((binding) => ({
      name: binding.name,
      sourceOrder: binding.sourceOrder,
      type: binding.declaredType?.kind,
      resolutionMode: binding.resolutionMode
    }))).toEqual([
      { name: "pair.left", sourceOrder: 0, type: "number", resolutionMode: "preResolvedOnly" },
      { name: "pair.right", sourceOrder: 1, type: "string", resolutionMode: "preResolvedOnly" }
    ]);
    expect(plan.initializers.map((initializer) => ({
      fieldName: initializer.fieldName,
      raw: initializer.raw,
      sourceOrder: initializer.sourceOrder,
      type: initializer.expectedType.kind
    }))).toEqual([
      { fieldName: "left", raw: "1", sourceOrder: 0, type: "number" },
      { fieldName: "right", raw: '"R"', sourceOrder: 1, type: "string" }
    ]);

    const definition = records.definitionsByStatementId.get("stable-1")!;
    expect(plan.bindingSeeds.map((binding) => binding.id)).toEqual([
      recordScalarBindingIdFor("stable-2", definition.fields[0]!.identity),
      recordScalarBindingIdFor("stable-2", definition.fields[1]!.identity)
    ]);
    expect(plan.bindingSeeds.map((binding) => binding.declarationVersionId)).toEqual([
      recordScalarDeclarationVersionIdFor("stable-2", definition.fields[0]!.identity),
      recordScalarDeclarationVersionIdFor("stable-2", definition.fields[1]!.identity)
    ]);
  });

  it("reuses constructor-owned backing slots for exact-type record aliases", () => {
    const { sourceNamespace, records } = analyze([
      "nui 1",
      "record Pair(left: number, right: string)",
      'const origin: Pair = Pair(left: 10, right: "base")',
      "const alias: Pair = origin",
      "const alias2: Pair = alias"
    ].join("\n"));

    expect(sourceNamespace.diagnostics).toEqual([]);
    const plan = planRecordScalarLowering({ analysis: records, sourceNamespace });

    expect(plan.bindingSeeds).toHaveLength(2);
    expect(plan.initializers).toHaveLength(2);
    expect(plan.unresolvedValueStatementIds).toEqual([]);
    const origin = plan.fieldBindingIdsByValueStatementId.get("stable-2");
    const alias = plan.fieldBindingIdsByValueStatementId.get("stable-3");
    const alias2 = plan.fieldBindingIdsByValueStatementId.get("stable-4");
    expect(origin).toBeDefined();
    expect(alias).toBe(origin);
    expect(alias2).toBe(origin);
  });

  it("projects nested record fields from an ordinary collection index with their full field path", () => {
    const { sourceNamespace, records } = analyze([
      "nui 1",
      "record Size(value: number)",
      "record Pair(size: Size)",
      "const seed: Pair = Pair(size: Size(value: 42))",
      "const pairs: Pair[] = [seed]",
      "const chosen: Pair = pairs[0]",
      "const result: number = chosen.size.value"
    ].join("\n"));
    const plan = planRecordScalarLowering({ analysis: records, sourceNamespace });
    const size = records.definitionsByStatementId.get("stable-1")!;
    const pair = records.definitionsByStatementId.get("stable-2")!;
    const chosenValue = records.valuesByStatementId.get("stable-5")!;
    const initializer = plan.initializers.find((candidate) => candidate.recordValueStatementId === chosenValue.statementId);

    expect(initializer).toMatchObject({
      field: size.fields[0]!.identity,
      fieldPath: [pair.fields[0]!.identity, size.fields[0]!.identity],
      ast: {
        kind: "collectionIndex",
        name: expect.stringContaining('"path"'),
        index: { kind: "numberLiteral", value: 0 }
      }
    });
    expect(plan.bindingSeeds.map((binding) => binding.id)).toEqual(plan.initializers.map((candidate) => candidate.bindingId));
    expect(plan.unresolvedValueStatementIds).toEqual([]);
  });

  it("reuses externally supplied field backing for a qualified Module record alias", () => {
    const { sourceNamespace, records } = analyze([
      "nui 1",
      "record Pair(left: number, right: string)",
      'const origin: Pair = Pair(left: 10, right: "base")',
      "const alias: Pair = Source::output"
    ].join("\n"));
    const externalFieldBindings = new Map([[0, "module-field-left"], [1, "module-field-right"]]);

    const plan = planRecordScalarLowering({
      analysis: records,
      sourceNamespace,
      additionalRecordValueResolver: (value) => value.name === "alias"
        ? { typeIdentity: value.typeIdentity!, fieldBindingIdsByFieldIndex: externalFieldBindings }
        : null
    });

    expect(plan.bindingSeeds).toHaveLength(2);
    expect(plan.initializers).toHaveLength(2);
    expect(plan.fieldBindingIdsByValueStatementId.get("stable-3")).toBe(externalFieldBindings);
    expect(plan.fieldBindingIdsByValueStatementId.get("stable-3")?.get(0)).toBe("module-field-left");
    expect(plan.fieldBindingIdsByValueStatementId.get("stable-3")?.get(1)).toBe("module-field-right");
    expect(plan.unresolvedValueStatementIds).toEqual([]);
  });

  it("does not synthesize storage for an incompatible or incomplete external record alias", () => {
    const { sourceNamespace, records } = analyze([
      "nui 1",
      "record Pair(left: number, right: string)",
      'const mismatch: Pair = Source::wrong',
      'const incomplete: Pair = Source::partial'
    ].join("\n"));

    const plan = planRecordScalarLowering({
      analysis: records,
      sourceNamespace,
      additionalRecordValueResolver: (value) => value.name === "mismatch"
        ? { typeIdentity: "other-record", fieldBindingIdsByFieldIndex: new Map([[0, "wrong-left"], [1, "wrong-right"]]) }
        : value.name === "incomplete"
          ? { typeIdentity: value.typeIdentity!, fieldBindingIdsByFieldIndex: new Map([[0, "partial-left"]]) }
          : null
    });

    expect(plan.fieldBindingIdsByValueStatementId.has("stable-2")).toBe(false);
    expect(plan.fieldBindingIdsByValueStatementId.has("stable-3")).toBe(false);
    expect(plan.unresolvedValueStatementIds).toEqual(["stable-2", "stable-3"]);
  });

  it("keeps constructor storage identity distinct across record values", () => {
    const { sourceNamespace, records } = analyze([
      "nui 1",
      "record Pair(x: number)",
      "const first: Pair = Pair(x: 1)",
      "const second: Pair = Pair(x: 2)"
    ].join("\n"));

    const plan = planRecordScalarLowering({ analysis: records, sourceNamespace });
    const first = plan.fieldBindingIdsByValueStatementId.get("stable-2")?.get(0);
    const second = plan.fieldBindingIdsByValueStatementId.get("stable-3")?.get(0);
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    expect(first).not.toBe(second);
  });

  it("preserves authored optional-match binder metadata when projecting record fields", () => {
    const source = [
      "nui 1",
      "record Pair(x: number)",
      "const present: number? = 7",
      "const side: choice(left, right) = @left",
      "const selected: Pair = match present { none => Pair(x: 0) some payloadValue => Pair(x: payloadValue) }",
      "const byChoice: Pair = match side { @left => Pair(x: 1) @right => Pair(x: 2) }"
    ].join("\n");
    const { sourceNamespace, records } = analyze(source);
    const plan = planRecordScalarLowering({ analysis: records, sourceNamespace });
    const projectedOptionalMatch = plan.initializers.find((initializer) =>
      initializer.recordValueStatementId === "stable-4"
    )?.ast;
    const projectedChoiceMatch = plan.initializers.find((initializer) =>
      initializer.recordValueStatementId === "stable-5"
    )?.ast;

    expect(projectedOptionalMatch?.kind).toBe("valueMatch");
    if (projectedOptionalMatch?.kind !== "valueMatch") throw new Error("expected projected optional valueMatch");
    const [noneArm, someArm] = projectedOptionalMatch.arms;
    const authoredMatch = records.valuesByStatementId.get("stable-4")?.valueExpression;
    const authoredBinderSpan = authoredMatch?.kind === "match" ? authoredMatch.arms[1]?.binderSpan : undefined;
    expect(noneArm).not.toHaveProperty("binder");
    expect(noneArm).not.toHaveProperty("binderSpan");
    expect(someArm).toMatchObject({
      binder: "payloadValue",
      binderSpan: authoredBinderSpan,
      expression: { kind: "reference", name: "payloadValue" }
    });

    expect(projectedChoiceMatch?.kind).toBe("valueMatch");
    if (projectedChoiceMatch?.kind !== "valueMatch") throw new Error("expected projected choice valueMatch");
    for (const arm of projectedChoiceMatch.arms) {
      expect(arm).not.toHaveProperty("binder");
      expect(arm).not.toHaveProperty("binderSpan");
    }
  });

  it.each([false,true])("#3417 joins actual ordinary Source receipts through the existing field plan (nested=%s)", nested => {
    const source=["nui 1","record Leaf(v: number)","record Other(v: number)",
      ...(nested?["record Box(next: Leaf, sibling: Leaf)","const O: Box = Box(next: Leaf(v: 7), sibling: Leaf(v: 9))",
        "const OtherOwner: Box = Box(next: Leaf(v: 17), sibling: Leaf(v: 19))"]
        :["const O: Leaf = Leaf(v: 7)","const OtherOwner: Leaf = Leaf(v: 17)"]),
      "const Read: number = "+(nested?"O.next.v":"O.v")].join("\n");
    const current=compileFreshCanonicalText(source,true,true).currentCompiled;
    expect(current.diagnostics).toEqual([]);
    const namespace=current.sourceLexicalNamespace!,records=namespace.recordSemanticAnalysis!;
    const semantic=current.moduleSemanticAnalysis??current.sourceSemanticAnalysis!;
    const [statementId,site]=[...semantic.rootScalarExpressionsByStatementId.entries()].find(([,row])=>row.expression.geometryProperties.some(field=>field.geometryName==="O"))!;
    const read=site.expression.geometryProperties.find(field=>field.geometryName==="O")!;
    const target=read.target;
    if(!target||target.kind!=="recordField"||target.record.kind!=="recordValue")throw Error("missing canonical Record source receipt");
    const path=target.fieldPath??[target.field];
    expect(path).toHaveLength(nested?2:1);
    const owner=records.valuesByStatementId.get(target.record.statementId)!;
    const node={kind:"geometryProperty" as const,span:read.span,elementName:read.geometryName,elementNameSpan:read.elementNameSpan,
      property:read.property,propertySpan:read.propertySpan};
    const statementIndex=current.statements.findIndex(statement=>statement.name==="Read");
    const proof={...node,recordFieldSource:{statementId,statementIndex,read}};
    const withTarget=(changed:typeof target)=>({...proof,recordFieldSource:{...proof.recordFieldSource,read:{...read,target:changed}}});
    const plan=planRecordScalarLowering({analysis:records,sourceNamespace:namespace});
    const expected=plan.fieldBindingIdsByAccessPathByValueStatementId.get(owner.statementId)?.get(JSON.stringify(path.map(field=>[field.recordStatementId,field.fieldIndex])));
    expect(expected).toBeDefined();
    const prepare=(receipt:typeof proof,backing=plan)=>prepareRecordScalarExpression({
      ast:node,statementIndex,analysis:records,sourceNamespace:namespace,plan:backing,referenceResolutions:[],
      authoredOrdinaryMemberProof:()=>receipt,
      authoredOrdinaryMemberAuthority:()=>({statementIndex,statementId,read})
    });
    const ordinary=prepare(proof);
    expect(ordinary.issues).toEqual([]);
    expect(ordinary.dependencies).toMatchObject([{bindingId:expected,span:read.span}]);
    expect(ordinary.references).toMatchObject([{kind:"resolvedType",bindingId:expected,type:{kind:"number"}}]);
    expect(ordinary.accesses).toMatchObject([{recordValueStatementId:owner.statementId,field:target.field,
      ...(nested?{fieldPath:path}:{}),bindingId:expected,span:read.span}]);
    const other=[...records.definitionsByStatementId.values()].find(definition=>definition.name==="Other")!.fields[0]!.identity;
    const otherOwner=[...records.valuesByStatementId.values()].find(value=>value.name==="OtherOwner")!;
    const sibling=nested?[records.definitionsByStatementId.get(owner.typeIdentity!)!.fields[1]!.identity,path[1]!]:null;
    for(const wrong of [
      ...(sibling?[withTarget({...target,fieldPath:sibling})]:[]),
      withTarget({...target,record:{...target.record,statementId:otherOwner.statementId,statementIndex:otherOwner.statementIndex}}),
      {...proof,propertySpan:{...proof.propertySpan,start:proof.propertySpan.start+1}},
      withTarget({...target,field:other,fieldPath:[other]}),
      withTarget({...target,record:{...target.record,statementIndex:target.record.statementIndex+1}}),
      withTarget({...target,record:{...target.record,identity:{documentId:"foreign" as never,localIdentity:target.record.statementId}}})
    ]){
      const rejected=prepare(wrong);
      expect(rejected.dependencies).toEqual([]);
      expect(rejected.issues.map(issue=>issue.code)).toEqual(["record-field-unavailable"]);
    }
    const absent={...plan,fieldBindingIdsByValueStatementId:new Map(),fieldBindingIdsByAccessPathByValueStatementId:new Map()};
    const unavailable=prepare(proof,absent);
    expect(unavailable.dependencies).toEqual([]);
    expect(unavailable.issues.map(issue=>issue.code)).toEqual(["record-field-unavailable"]);
  });

  it("#3417 rejects a genuine sibling namespace receipt at an identical local source span", () => {
    const source=["nui 1","record Leaf(v:number)","record Box(next:Leaf)",
      "namespace Left {","const O:Box=Box(next:Leaf(v:7))","const Read:number=O.next.v","const Again:number=O.next.v","}",
      "namespace Right {","const O:Box=Box(next:Leaf(v:17))","const Read:number=O.next.v","}"].join("\n");
    const current=compileFreshCanonicalText(source,true,true).currentCompiled;
    expect(current.diagnostics).toEqual([]);
    const ns=current.sourceLexicalNamespace!,records=ns.recordSemanticAnalysis!;
    const semantic=current.moduleSemanticAnalysis??current.sourceSemanticAnalysis!;
    const plan=planRecordScalarLowering({analysis:records,sourceNamespace:ns});
    const statementIndices=current.statementMap?.statementIndexByStatementId;
    if (!statementIndices) throw Error("Missing canonical source statement map");
    const proofs=[...semantic.rootScalarExpressionsByStatementId].flatMap(([statementId,site])=>
      site.expression.geometryProperties.filter(read=>read.geometryName==="O"&&read.target?.kind==="recordField").map(read=>{
        const statementIndex=statementIndices.get(statementId);
        if (statementIndex===undefined) throw Error("Missing canonical consuming statement index");
        return {span:read.span,elementName:read.geometryName,elementNameSpan:read.elementNameSpan,property:read.property,
          propertySpan:read.propertySpan,recordFieldSource:{statementId,statementIndex,read}};
      }));
    expect(proofs).toHaveLength(3);
    const [left,again,right]=proofs;
    const {recordFieldSource:leftSource,...leftSyntax}=left!;
    const {recordFieldSource:rightSource,...rightSyntax}=right!;
    expect(leftSyntax).toEqual(rightSyntax);
    expect(leftSource.read.target).not.toEqual(rightSource.read.target);
    const prepare=(expected:NonNullable<typeof left>,received:NonNullable<typeof left>)=>prepareRecordScalarExpression({
      ast:{kind:"geometryProperty",span:expected.span,elementName:expected.elementName,elementNameSpan:expected.elementNameSpan,
        property:expected.property,propertySpan:expected.propertySpan},
      statementIndex:expected.recordFieldSource.statementIndex,analysis:records,sourceNamespace:ns,plan,referenceResolutions:[],
      authoredOrdinaryMemberProof:()=>received,
      authoredOrdinaryMemberAuthority:()=>({statementIndex:expected.recordFieldSource.statementIndex,
        statementId:expected.recordFieldSource.statementId,read:expected.recordFieldSource.read})
    });
    const leftResult=prepare(left!,left!),againResult=prepare(again!,again!),rightResult=prepare(right!,right!);
    for(const result of [leftResult,againResult,rightResult])expect(result.issues).toEqual([]);
    expect(leftResult.dependencies[0]?.bindingId).toBe(againResult.dependencies[0]?.bindingId);
    expect(leftResult.dependencies[0]?.bindingId).not.toBe(rightResult.dependencies[0]?.bindingId);
    for(const wrong of [right!,again!,{...left!,recordFieldSource:{...leftSource,read:rightSource.read}},
      {...left!,recordFieldSource:{...leftSource,read:{...leftSource.read,target:rightSource.read.target}}}]){
      const denied=prepare(left!,wrong);
      expect(denied.dependencies).toEqual([]);
      expect(denied.issues.map(issue=>issue.code)).toEqual(["record-field-unavailable"]);
    }
  });

  it("#3417 preserves exact existing Source diagnostics for unsupported or invalid Record reads", () => {
    const required=["record Leaf(v:number)","record Box(next:Leaf)","const O:Box=Box(next:Leaf(v:7))"];
    const cases=[
      {lines:[...required,"const Read:number=O.next.missing"],expected:[["record-field-unknown","next.missing"],["module-record-field-unknown","next.missing"]]},
      {lines:["record Leaf(v:number)","record Box(next:Leaf?)","const O:Box=Box(next:Leaf(v:7))","const Read:number=O.next.v"],
        expected:[["geometry-property-invalid","O"],["module-record-field-unknown","next.v"]]},
      {lines:["record Leaf(v:number)","record Wrong(v:number)","record Box(next:Leaf)","const O:Box=Box(next:Wrong(v:7))","const Read:number=O.next.v"],
        expected:[["module-record-reference-invalid","Wrong"]]},
      {lines:[...required,"record More(v:number=O.next.v)","const C:More=More()","const Read:number=C.v"],
        expected:[["scalar-type-mismatch","O.next.v"],["geometry-property-invalid","."],["scalar-type-mismatch","O.next.v"],["geometry-property-invalid","."]]}
    ];
    for(const row of cases){
      const source=["nui 1",...row.lines,"point Safe=coordinate(x:Read,y:59)"].join("\n");
      const current=compileFreshCanonicalText(source,true,true).currentCompiled;
      expect(current.document).toBeNull();
      expect(current.diagnostics.map(diagnostic=>[diagnostic.code,
        diagnostic.physicalSpan?.segments.map(span=>source.slice(span.from,span.to)).join("")])).toEqual(row.expected);
    }
  });

  it("prepares a record field as an ordinary typed scalar reference while preserving field identity and spans", () => {
    const { sourceNamespace, records } = analyze([
      "nui 1",
      "record Pair(left: number, label: string)",
      'const pair: Pair = Pair(left: 10, label: "base")',
      'const after: string = "unused"'
    ].join("\n"));
    const plan = planRecordScalarLowering({ analysis: records, sourceNamespace });
    const ast = expression("pair.label");

    const prepared = prepareRecordScalarExpression({
      ast,
      statementIndex: 3,
      analysis: records,
      sourceNamespace,
      plan,
      referenceResolutions: []
    });

    const definition = records.definitionsByStatementId.get("stable-1")!;
    const expectedBindingId = recordScalarBindingIdFor("stable-2", definition.fields[1]!.identity);
    expect(prepared.issues).toEqual([]);
    expect(prepared.ast).toMatchObject({
      kind: "reference",
      name: "pair.label",
      span: { start: 0, end: 10 },
      nameSpan: { start: 0, end: 10 }
    });
    expect(prepared.references).toEqual([
      { kind: "resolvedType", bindingId: expectedBindingId, type: { kind: "string" } }
    ]);
    expect(prepared.accesses).toEqual([
      {
        recordValueStatementId: "stable-2",
        field: definition.fields[1]!.identity,
        fieldName: "label",
        bindingId: expectedBindingId,
        span: { start: 0, end: 10 },
        baseSpan: { start: 0, end: 4 },
        propertySpan: { start: 5, end: 10 }
      }
    ]);
  });

  it("leaves geometry dotted properties on the existing geometry owner", () => {
    const { sourceNamespace, records } = analyze([
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "record Pair(x: number)",
      "const pair: Pair = Pair(x: 1)"
    ].join("\n"));
    const plan = planRecordScalarLowering({ analysis: records, sourceNamespace });
    const ast = expression("A.x");

    const prepared = prepareRecordScalarExpression({
      ast,
      statementIndex: 3,
      analysis: records,
      sourceNamespace,
      plan,
      referenceResolutions: []
    });

    expect(prepared.issues).toEqual([]);
    expect(prepared.references).toEqual([]);
    expect(prepared.ast.kind).toBe("geometryProperty");
  });

  it("claims unknown record fields and fails them without falling through to geometry resolution", () => {
    const { sourceNamespace, records } = analyze([
      "nui 1",
      "record Pair(x: number)",
      "const pair: Pair = Pair(x: 1)",
      "const after: number = 0"
    ].join("\n"));
    const plan = planRecordScalarLowering({ analysis: records, sourceNamespace });
    const prepared = prepareRecordScalarExpression({
      ast: expression("pair.missing"),
      statementIndex: 3,
      analysis: records,
      sourceNamespace,
      plan,
      referenceResolutions: []
    });

    expect(prepared.issues).toEqual([
      expect.objectContaining({ code: "record-field-unknown", span: { start: 5, end: 12 } })
    ]);
    expect(prepared.ast.kind).toBe("reference");
    expect(prepared.references).toEqual([{ kind: "resolvedType", bindingId: null, type: null }]);
  });

  it("leaves Module-parameter alias storage to the Module runtime owner", () => {
    const { sourceNamespace, records } = analyze([
      "nui 1",
      "record Pair(x: number)",
      "module Copy(input: Pair) {",
      "  const copy: Pair = input",
      "}"
    ].join("\n"));

    expect(sourceNamespace.diagnostics).toEqual([]);
    const plan = planRecordScalarLowering({ analysis: records, sourceNamespace });
    expect(plan.bindingSeeds).toEqual([]);
    expect(plan.fieldBindingIdsByValueStatementId.has("stable-3")).toBe(false);
    expect(plan.unresolvedValueStatementIds).toEqual(["stable-3"]);
  });
});

it("#2154 prepares each additional record property dependency once, retaining distinct authored occurrences", () => {
  const { records, sourceNamespace } = analyze([
    "nui 1",
    "record Config(amount: number)",
    "const cfg: Config = Config(amount: 12)",
    "const use: number = cfg.amount + cfg.amount"
  ].join("\n"));
  const plan = planRecordScalarLowering({ analysis: records, sourceNamespace });
  const field = records.definitionsByStatementId.get("stable-1")!.fields[0]!.identity;
  const id = recordScalarBindingIdFor("stable-2", field);
  const prepared = prepareRecordScalarExpression({
    ast: expression("cfg.amount + cfg.amount"),
    statementIndex: 3,
    analysis: records,
    sourceNamespace,
    plan,
    referenceResolutions: [],
    additionalPropertyResolver: node => ({
      resolution: { kind: "resolvedType", bindingId: id, type: { kind: "number" } },
      dependency: { bindingId: id, name: "cfg.amount", span: node.span }
    })
  });
  expect(prepared.references).toEqual([
    { kind: "resolvedType", bindingId: id, type: { kind: "number" } },
    { kind: "resolvedType", bindingId: id, type: { kind: "number" } }
  ]);
  expect(prepared.dependencies).toEqual([
    { bindingId: id, name: "cfg.amount", span: { start: 0, end: 10 } },
    { bindingId: id, name: "cfg.amount", span: { start: 13, end: 23 } }
  ]);
});

it("#2154 retains an additional dependency first discovered by rewrite", () => {
  const { records, sourceNamespace } = analyze([
    "nui 1", "record Config(amount: number)", "const cfg: Config = Config(amount: 12)",
    "const use: number = cfg.amount + cfg.amount"
  ].join("\n"));
  const field = records.definitionsByStatementId.get("stable-1")!.fields[0]!.identity;
  const id = recordScalarBindingIdFor("stable-2", field);
  const prepared = prepareRecordScalarExpression({
    ast: expression("cfg.amount + cfg.amount"), statementIndex: 3, analysis: records, sourceNamespace,
    plan: planRecordScalarLowering({ analysis: records, sourceNamespace }), referenceResolutions: [],
    skipPropertySpanStarts: new Set([13]),
    additionalPropertyResolver: node => ({
      resolution: { kind: "resolvedType", bindingId: id, type: { kind: "number" } },
      dependency: { bindingId: id, name: "cfg.amount", span: node.span }
    })
  });
  expect(prepared.dependencies).toEqual([
    { bindingId: id, name: "cfg.amount", span: { start: 0, end: 10 } },
    { bindingId: id, name: "cfg.amount", span: { start: 13, end: 23 } }
  ]);
  expect(prepared.references).toHaveLength(2);
});
