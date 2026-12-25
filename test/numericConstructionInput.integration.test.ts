import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { commitModelBridge, compileCanonicalText, regenerateCanonicalFromModel } from "@nuinuicad/nui-language/document";
import { emptyDocument, queryDslDefinition, queryDslFormatting, queryDslCompletion, planDslRenameEditsResult } from "@nuinuicad/nui-language";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { createRustStdioParityClient, fixtureFromSource as parityFixtureFromSource, optionsFor } from "./evaluationParitySupport";

const fixtureFromSource = (source: string) => parityFixtureFromSource(source, true);

describe("numeric construction inputs", () => {
  let rust: ReturnType<typeof createRustStdioParityClient>;

  beforeAll(() => {
    const prebuiltBinaryPath = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof prebuiltBinaryPath !== "string" || !prebuiltBinaryPath) throw new Error("Missing Rust stdio prebuild");
    rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath });
  });
  afterAll(() => rust?.dispose());

  const evaluate = async (authoredLower: string, authoredUpper: string, optionsForSource: {
    prefix?: string; producerOptions?: string; forward?: boolean; between?: string
  } = {}) => {
    const producer = "point Lower = onLine(from: Center#end, distance: " + authoredLower + (optionsForSource.producerOptions ?? "") + ")";
    const consumer = "point Upper = onLine(from: Center#end, distance: " + authoredUpper + ")";
    const fixture = fixtureFromSource([
      "nui 1",
      "line Center = segment(start: (0, 0), end: (100, 0))",
      optionsForSource.prefix ?? "",
      ...(optionsForSource.forward ? [consumer, producer] : [producer, optionsForSource.between ?? "", consumer]),
      ""
    ].join("\n"));
    expect(fixture.compiled?.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const options = optionsFor(fixture);
    const id = fixture.elements.find(element => element.name === "Upper")?.id;
    if (!id) throw new Error("Missing Upper declaration");
    const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
    const native = evaluationPayloadToResult(await rust.evaluate(fixture.elements, options));
    return {
      points: [ts.computedGeometry.get(id), native.computedGeometry.get(id)],
      errors: [ts.errors, native.errors]
    };
  };

  it.each(["root", "namespace", "example", "module"] as const)(
    "reads const numeric and geometry construction inputs and keeps authored Source roles: %s", async scope => {
      const rows = [
        "point Tip = coordinate(x: 3, y: 5)",
        "const Upper: path = polar(start: Tip, angle: 150 + 10, length: 10)",
        "const Lower: path = polar(start: Upper#input#start, angle: -Upper#input#angle, length: 10)",
        "path Draw = from(source: Lower)"
      ];
      const source = ["nui 1", ...(scope === "root" ? rows : [
        scope === "namespace" ? "namespace Draft {" : scope==="example" ? "example {" : "module Pattern() {",
        ...rows.map(row => "  " + row), "}", ...(scope === "module" ? ["instance First = Pattern()", "instance Second = Pattern()"] : [])
      ])].join("\n");
      const fixture = parityFixtureFromSource(source,true,true);
      const compiled = fixture.compiled!.doc;
      const sourceRevision = compiled.spans.sourceMap.sourceRevision;
      const snapshot = {source:{normalizedSource:source,sourceRevision},semantic:{sourceRevision,compiled}};
      const options = optionsFor(fixture);
      for (const payload of [evaluateElementsReferencePayload(fixture.elements,options),await rust.evaluate(fixture.elements,options)]) {
        const result = evaluationPayloadToResult(payload);
        expect(result.errors).toEqual([]);
        const actual = [...result.computedGeometry.values()].filter(value => value.name === "Draw");
        expect(actual.length).toBe(scope === "module" ? 2 : 1);
        for (const geometry of actual) {
          expect(geometry).toMatchObject({kind:"line",start:{x:3,y:5}});
          if(geometry.kind!=="line")throw new Error("Missing canonical line");
          expect(geometry.end.x).toBeCloseTo(3 + 10*Math.cos(-160*Math.PI/180),10);
          expect(geometry.end.y).toBeCloseTo(5 + 10*Math.sin(-160*Math.PI/180),10);
        }
        expect([...result.computedGeometry.values()].some(value=>value.name==="Upper"||value.name==="Lower")).toBe(false);
      }
      for(const token of ["Upper#input#start","Upper#input#angle"]){
        const receiver = source.indexOf(token);
        const definition=queryDslDefinition({...snapshot,position:receiver+1});
        expect(definition && source.slice(definition.declarationRange.from,definition.declarationRange.to)).toBe("Upper");
        const completion=queryDslCompletion({...snapshot,position:receiver+"Upper#input#".length,stagedAuthoredReferenceRoles:true});
        expect(completion?.candidates.map(row=>row.label)).toContain(token.endsWith("start")?"start":"angle");
      }
      const angle=source.indexOf("Upper#input#angle")+"Upper#input#".length;
      const definition=queryDslDefinition({...snapshot,position:angle});
      expect(definition && source.slice(definition.declarationRange.from,definition.declarationRange.to)).toBe("angle");
      const rename=planDslRenameEditsResult(snapshot,source.indexOf("Upper")+1,"NewUpper");
      expect(rename.status).toBe("ok");
      if(rename.status==="ok")expect(rename.plan.edits).toHaveLength(3);
    }
  );

  it.each(["const", "drawable"] as const)("uses a const owner in an ordinary %s scalar consumer", async consumer => {
    const source = [
      "nui 1",
      "const Selector: point = coordinate(x: 1, y: 0)", "const Values: number[] = [10, 20]",
      ...(consumer === "const" ? [
        "const Read: number = Values[Selector#input#x]",
        "point Result = coordinate(x: Read, y: 0)"
      ] : ["point Result = coordinate(x: Values[Selector#input#x], y: 0)"])
    ].join("\n");
    const fixture=fixtureFromSource(source);
    const id=fixture.elements.find(element=>element.name==="Result")?.id;
    expect(id).toBeDefined();
    for(const payload of [evaluateElementsReferencePayload(fixture.elements,optionsFor(fixture)),await rust.evaluate(fixture.elements,optionsFor(fixture))]){
      const result=evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(id!)).toMatchObject({kind:"point",x:20,y:0});
    }
  });

  it.each([
    ["const A:point=coordinate(x:1,y:2)\nconst Alias:point=A", "Alias#input#x"],
    ["const Alias:point=if(true){coordinate(x:1,y:2)}else{coordinate(x:3,y:4)}", "Alias#input#x"],
    ["const A:point=coordinate(x:1,y:2)", "A#input#missing"],
    ["const A:point=coordinate(x:1,y:2)", "A#input#visible"],
    ["line Base=segment(start:(0,0),end:(10,0))\nconst A:point=onLine(from:Base#start,ratio:0.5)", "A#input#distance"]
  ] as const)("rejects a non-authored or unavailable const input: %s %s",(definitions,expression)=>{
    for(const scope of ["root","module"]){
      const body=definitions+"\nconst Read:number="+expression+"\npoint Probe=coordinate(x:Read,y:0)";
      const source="nui 1\n"+(scope==="root"?body:"module M(){\n"+body+"\n}\ninstance I=M()");
      const result=compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(),1,true),source);
      expect(result.diagnostics.some(d=>d.severity==="error")).toBe(true);
    }
  });

  it.each(["root","module"] as const)("keeps independent const inputs acyclic and rejects an actual cycle: %s",async scope=>{
    const source=(cycle:boolean)=>{
      const field=cycle?"x":"y";
      const body=[
        `const A:point=coordinate(x:B#input#${field},y:3)`,
        `const B:point=coordinate(x:A#input#${field},y:4)`,
        "point Read=coordinate(x:A#x,y:B#x)"
      ].join("\n");
      return "nui 1\n"+(scope==="root"?body:"module M(){\n"+body+"\n}\ninstance I=M()");
    };
    const fixture=fixtureFromSource(source(false));
    for(const payload of [evaluateElementsReferencePayload(fixture.elements,optionsFor(fixture)),await rust.evaluate(fixture.elements,optionsFor(fixture))]){
      const result=evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expect([...result.computedGeometry.values()].find(row=>row.name==="Read")).toMatchObject({kind:"point",x:4,y:3});
    }
    const bad=compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(),1,true),source(true));
    expect(bad.status).toBe("fatal");
    expect(bad.diagnostics.some(d=>d.code==="dependency-cycle")).toBe(true);
  });

  it.each(["root","module"] as const)("reads another explicit input of the same const before geometry release: %s",async scope=>{
    const body="const A:point=coordinate(x:A#input#y,y:2)\npoint Read=coordinate(x:A#x,y:0)";
    const fixture=fixtureFromSource("nui 1\n"+(scope==="root"?body:"module M(){\n"+body+"\n}\ninstance I=M()"));
    for(const payload of [evaluateElementsReferencePayload(fixture.elements,optionsFor(fixture)),await rust.evaluate(fixture.elements,optionsFor(fixture))]){
      const result=evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors??[]).toEqual([]);
      expect([...result.computedGeometry.values()].find(row=>row.name==="Read")).toMatchObject({kind:"point",x:2,y:0});
    }
  });

  it.each(["root","module"].flatMap(scope=>["point A","const A:point"].flatMap(producer=>[true,false].map(active=>[scope,producer,active] as const))))(
    "uses reflected values inside conditional geometry constructors: %s %s %s",async(scope,producer,active)=>{
      const body=producer+`=coordinate(x:1,y:2)\nconst B:point=if(${active}){coordinate(x:A#input#x,y:5)}else{coordinate(x:A#input#y,y:4)}\npoint Read=coordinate(x:B#x,y:0)`;
      const fixture=fixtureFromSource("nui 1\n"+(scope==="root"?body:"module M(){\n"+body+"\n}\ninstance I=M()"));
      for(const payload of [evaluateElementsReferencePayload(fixture.elements,optionsFor(fixture)),await rust.evaluate(fixture.elements,optionsFor(fixture))]){
        const result=evaluationPayloadToResult(payload);
        expect(result.errors).toEqual([]);
        expect(result.geometryValueErrors??[]).toEqual([]);
        expect([...result.computedGeometry.values()].find(row=>row.name==="Read")).toMatchObject({kind:"point",x:active?1:2,y:0});
      }
    }
  );

  it.each([
    ["xs[Selector#input#x]", 20],
    ["xs[indices[Selector#input#x]]", 10]
  ] as const)("reads a root construction input nested in a collection index: %s", async (expression, expected) => {
    const source = [
      "nui 1",
      "point Selector = coordinate(x: 1, y: 0)",
      "const xs: number[] = [10, 20]",
      "const indices: number[] = [1, 0]",
      `const Read: number = ${expression}`,
      "point Result = coordinate(x: Read, y: 0)"
    ].join("\n");
    const fixture = fixtureFromSource(source);
    const compiled = fixture.compiled!.currentCompiled;
    const sourceRevision = compiled.spans.sourceMap.sourceRevision;
    const memberFrom = source.indexOf("#input#x") + "#input#".length;
    const declarationFrom = source.indexOf("coordinate(x:") + "coordinate(".length;
    expect(queryDslDefinition({ source: { normalizedSource: source, sourceRevision }, position: memberFrom,
      semantic: { sourceRevision, sourceText: source, compiled } })).toEqual({
      referenceRange: { from: memberFrom, to: memberFrom + 1 },
      declarationRange: { from: declarationFrom, to: declarationFrom + 1 }
    });
    const binding = fixture.compiled!.doc.bindingAnalysis?.catalog.bindings.find(entry => entry.name === "Read");
    const point = fixture.elements.find(element => element.name === "Result");
    if (!binding || !point) throw new Error("Missing exact fixture outputs");
    const options = optionsFor(fixture);
    const ts = evaluateElementsReferencePayload(fixture.elements, options);
    const native = await rust.evaluate(fixture.elements, options);
    for (const payload of [ts, native]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expect(result.computedScalarBindings?.get(binding.id)).toMatchObject({ status: "ok", value: { kind: "number", value: expected } });
      expect(result.computedGeometry.get(point.id)).toMatchObject({ kind: "point", x: expected, y: 0 });
    }
  });

  it.each(["before", "after"])("#2320 evaluates an authored input in its producer branch with geometry declared %s", async (position) => {
    const datum = "point Datum = coordinate(x: 9, y: 0)";
    const fixture = fixtureFromSource([
      "nui 1",
      ...(position === "before" ? [datum] : []),
      "const Choose: boolean = true",
      "const Zero: number = 0",
      "if (Choose) {",
      "  point Read = coordinate(x: Lower#input#x + 1, y: 10)",
      "  point Lower = coordinate(x: Datum#x, y: 0)",
      "} else {",
      "  point ReadInactive = coordinate(x: LowerInactive#input#x + 1, y: 20)",
      "  point LowerInactive = coordinate(x: 1 / Zero, y: 0)",
      "}",
      ...(position === "after" ? [datum] : [])
    ].join("\n"));
    const options = optionsFor(fixture);
    const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
    const native = evaluationPayloadToResult(await rust.evaluate(fixture.elements, options));
    for (const result of [ts, native]) {
      expect(result.errors).toEqual([]);
      const ids = new Set(fixture.elements.filter(element => (element.name === "Read" || element.name === "ReadInactive")).map(element => element.id));
      const outputs = [...result.computedGeometry.values()].filter(geometry => ids.has(geometry.elementId));
      expect(outputs).toEqual([expect.objectContaining({ kind: "point", x: 10, y: 10 })]);
    }
  });

  it.each([[5, 67], [10, 62]])("reads the authored %s mm input through both evaluators", async (lower, x) => {
    const expected = [{ kind: "point", x, y: 0 }, { kind: "point", x, y: 0 }];
    const literalControl = await evaluate(String(lower), lower + " + 28");
    expect(literalControl.errors).toEqual([[], []]);
    expect(literalControl.points).toMatchObject(expected);

    const inputAlias = await evaluate(String(lower), "Lower#input#distance + 28");
    expect(inputAlias.points).toMatchObject(expected);
    expect(inputAlias.errors).toEqual([[], []]);
  });

  it.each(["if (true)", "example"])("reads an authored number in a document-level %s scope", async owner => {
    for (const value of ["5 + 28", "Lower#input#distance + 28"]) {
      const fixture = fixtureFromSource([
        "nui 1",
        "line Guide = segment(start: (0, 0), end: (100, 0))",
        `${owner} {`,
        "  point Lower = onLine(from: Guide#end, distance: 5)",
        `  point Upper = onLine(from: Guide#end, distance: ${value})`,
        "}"
      ].join("\n"));
      const options = optionsFor(fixture);
      const id = fixture.elements.find(element => element.name === "Upper")?.id;
      if (!id) throw new Error("Missing Upper declaration");
      const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
      const native = evaluationPayloadToResult(await rust.evaluate(fixture.elements, options));
      for (const engine of [ts, native]) {
        expect(engine.errors).toEqual([]);
        expect(engine.computedGeometry.get(id)).toMatchObject({ kind: "point", x: 67, y: 0 });
      }
    }
  });

  it("only initializes authored inputs in the selected document-level branch", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const TakeThen: boolean = false",
      "const Zero: number = 0",
      "if (TakeThen) {",
      "  point Inactive = coordinate(x: 1 / Zero, y: 0)",
      "  point Skip = coordinate(x: Inactive#input#x, y: 0)",
      "} else {",
      "  namespace Active {",
      "    const Read: number = Lower#input#x + 1",
      "    point Upper = coordinate(x: Read, y: 1)",
      "    point Lower = coordinate(x: 13, y: 1)",
      "  }",
      "}"
    ].join("\n"));
    const options = optionsFor(fixture);
    const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
    const native = evaluationPayloadToResult(await rust.evaluate(fixture.elements, options));
    const upperId = fixture.elements.find(element => element.name === "Upper")?.id;
    const skipId = fixture.elements.find(element => element.name === "Skip")?.id;
    if (!upperId || !skipId) throw new Error("Missing conditional declarations");
    for (const engine of [ts, native]) {
      expect(engine.errors).toEqual([]);
      expect(engine.computedGeometry.has(skipId)).toBe(false);
      expect(engine.computedGeometry.get(upperId)).toMatchObject({ kind: "point", x: 14, y: 1 });
    }
  });

  it.each(["before", "after", "nested"])("reads a branch input with its root geometry prerequisite %s the branch", async position => {
    const datum = "point Datum = coordinate(x: 9, y: 0)";
    const fixture = fixtureFromSource([
      "nui 1",
      "const Choose: boolean = true",
      ...(position === "before" ? [datum] : []),
      "if (Choose) {",
      ...(position === "nested" ? [
        "  const Bias: number = 3",
        "  if (Choose) {",
        "    const Result: number = Lower#input#x + 1",
        "    point Read = coordinate(x: Result, y: 10)",
        "    point Lower = coordinate(x: Datum#x + Bias, y: 0)",
        "  }"
      ] : [
        "  point Read = coordinate(x: Lower#input#x + 1, y: 10)",
        "  point Lower = coordinate(x: Datum#x, y: 0)"
      ]),
      "}",
      ...(position !== "before" ? [datum] : [])
    ].join("\n"));
    const options = optionsFor(fixture);
    const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
    const native = evaluationPayloadToResult(await rust.evaluate(fixture.elements, options));
    const id = fixture.elements.find(element => element.name === "Read")?.id;
    if (!id) throw new Error("Missing Read declaration");
    for (const engine of [ts, native]) {
      expect(engine.errors).toEqual([]);
      expect(engine.computedGeometry.get(id)).toMatchObject({
        kind: "point", x: position === "nested" ? 13 : 10, y: 10
      });
      const privateVersions = options.bindingVersions?.versions.filter(version =>
        version.control.ownerChain.some(owner => owner.kind === "conditionalBranch")
      ) ?? [];
      expect(privateVersions.length).toBeGreaterThan(0);
      for (const version of privateVersions) {
        expect(engine.computedScalarBindings?.has(version.bindingId)).toBe(false);
      }
    }
  });

  it.each([true, false])("waits for the branch result after a prior forward geometry read (%s)", async selected => {
    const fixture = fixtureFromSource([
      "nui 1",
      "point First = coordinate(x: Datum#x, y: 0)",
      `if (${selected}) {`,
      "  const Bias: number = 3",
      "  point Read = coordinate(x: Lower#input#x + Bias, y: 10)",
      "  point Lower = coordinate(x: Datum#x, y: 0)",
      "} else {",
      "  const Bias: number = 70",
      "  point Other = coordinate(x: Alternate#input#x + Bias, y: 20)",
      "  point Alternate = coordinate(x: Datum#x, y: 0)",
      "}",
      "point Datum = coordinate(x: 9, y: 0)"
    ].join("\n"));
    const options = optionsFor(fixture);
    const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
    const native = evaluationPayloadToResult(await rust.evaluate(fixture.elements, options));
    const idFor = (name: string) => {
      const id = fixture.elements.find(element => element.name === name)?.id;
      if (!id) throw new Error(`Missing ${name}`);
      return id;
    };
    for (const engine of [ts, native]) {
      expect(engine.errors).toEqual([]);
      expect(engine.computedGeometry.get(idFor("First"))).toMatchObject({ kind: "point", x: 9, y: 0 });
      expect(engine.computedGeometry.get(idFor(selected ? "Read" : "Other"))).toMatchObject({
        kind: "point", x: selected ? 12 : 79, y: selected ? 10 : 20
      });
      expect(engine.computedGeometry.has(idFor(selected ? "Other" : "Read"))).toBe(false);
      const biasVersions = options.bindingVersions?.versions.filter(version => version.initializer?.kind === "numberLiteral" &&
        [3, 70].includes(version.initializer.value)) ?? [];
      expect(biasVersions).toHaveLength(2);
      for (const version of biasVersions) {
        const owner = version.control.ownerChain.at(-1);
        expect(owner?.kind).toBe("conditionalBranch");
        if (owner?.kind !== "conditionalBranch") throw new Error("Missing Bias branch ownership");
        const history = engine.computedScalarBindingVersions?.get(version.id);
        expect(history?.status).toBe(owner.branch === (selected ? "then" : "else") ? "executed" : "inactive-control");
        expect(engine.computedScalarBindings?.has(version.bindingId)).toBe(false);
      }
    }
  });

  it("preserves numeric and geometry input spellings after formatting and a Canvas model edit", async () => {
    const source = [
      "nui 1",
      "line Center=segment(start:(0,0),end:(100,0))",
      "point Lower=onLine(from:Center#end,distance:5)",
      "// Keep this comment and both authored aliases.",
      "point Upper=onLine(from:Center#end,distance:Lower#input#distance+28)",
      "const Reused: number = Lower#input#distance + 28",
      "point Consumer = onLine(from: Center#end, distance: Reused)",
      "point Anchor=offset(from:Lower#input#from,dx:1,dy:0)"
    ].join("\n");
    const edits = queryDslFormatting({ normalizedSource: source, options: { tabSize: 2, insertSpaces: true } });
    const formatted = [...edits].sort((a, b) => b.range.from - a.range.from).reduce(
      (text, edit) => text.slice(0, edit.range.from) + edit.newText + text.slice(edit.range.to), source
    );
    expect(formatted).not.toBe(source);
    expect(formatted).toContain("Lower#input#distance");
    expect(formatted).toContain("Lower#input#from");

    const current = compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1, true), formatted);
    expect(current.status).toBe("valid");
    const before = current.doc.document;
    const lower = before.elements.find(element => element.name === "Lower");
    if (lower?.type !== "lineDivisionPoint") throw new Error("Expected the original onLine geometry");
    const result = commitModelBridge(current, {
      ...before,
      elements: before.elements.map(element => element.id === lower.id
        ? { ...lower, placement: { ...lower.placement, value: 10 } }
        : element)
    });
    expect(result.status).toBe("committed");
    if (result.status !== "committed") throw new Error("Expected a committed source-backed model edit");
    expect(result.value.sourceText).toBe(formatted.replace("distance: 5", "distance: 10"));
    for (const [text, expectedX] of [[formatted, 67], [result.value.sourceText, 62]] as const) {
      const fixture = fixtureFromSource(text);
      const options = optionsFor(fixture);
      const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
      const native = evaluationPayloadToResult(await rust.evaluate(fixture.elements, options));
      for (const engine of [ts, native]) {
        expect(engine.errors).toEqual([]);
        for (const name of ["Upper", "Consumer"]) {
          const id = fixture.elements.find(element => element.name === name)?.id;
          if (!id) throw new Error("Missing " + name);
          expect(engine.computedGeometry.get(id)).toMatchObject({ kind: "point", x: expectedX, y: 0 });
        }
      }
    }
  });

  it("reads onLine ratio, polar line length and arc radius beside a Module property", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "point Origin = coordinate(x: 0, y: 0)",
      "line Guide = segment(start: Origin, end: (100, 0))",
      "point Mark = onLine(from: Guide#end, ratio: 0.25)",
      "line Polar = polar(start: Origin, angle: 30, length: 12)",
      "arc Quarter = arc(center: Origin, radius: 8, start: 0, end: 90, direction: @counterclockwise)",
      "module Shape() {",
      "  point Tip = coordinate(x: 5, y: 0)",
      "  export { Tip: Tip }",
      "}",
      "instance I = Shape()",
      "const Total: number = Mark#input#ratio * 100 + Polar#input#length + I.Tip#x",
      "point Read = coordinate(x: Total, y: Quarter#input#radius + distance(Origin, Guide#end))"
    ].join("\n"));
    const options = optionsFor(fixture);
    const id = fixture.elements.find(element => element.name === "Read")?.id;
    if (!id) throw new Error("Missing Read declaration");
    const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
      const native = evaluationPayloadToResult(await rust.evaluate(fixture.elements, options));
    for (const engine of [ts, native]) {
      expect(engine.errors).toEqual([]);
      expect(engine.computedGeometry.get(id)).toMatchObject({ kind: "point", x: 42, y: 108 });
    }
  });

  it("#2320 retains a public Module point read inside an authored root input", async () => {
    const source = [
      "nui 1",
      "module Shape() {",
      "  point Tip = coordinate(x: 5, y: 0)",
      "  point Private = coordinate(x: 50, y: 0)",
      "  export { Tip: Tip }",
      "}",
      "instance I = Shape()",
      "point A = coordinate(x: I.Tip#x, y: 0)",
      "const Value: number = A#input#x + 2",
      "point Read = coordinate(x: Value, y: A#input#x)"
    ].join("\n");
    const fixture = fixtureFromSource(source);
    const options = optionsFor(fixture);
    const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
    const native = evaluationPayloadToResult(await rust.evaluate(fixture.elements, options));
    const read = fixture.elements.find(element => element.name === "Read")!;
    for (const result of [ts, native]) {
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(read.id)).toMatchObject({ kind: "point", x: 7, y: 5 });
    }
    for (const invalid of ["I.Private#x", "I.Missing#x", "I::Tip#x"]) {
      const rejected = compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1, true), source.replace("I.Tip#x", invalid));
      expect(rejected.status).toBe("fatal");
    }
  });

  it.each([
    ["Module property in the authored input",
      "point A = coordinate(x: I.Tip#x, y: 0)", "A#input#x", 7],
    ["indexed authored input beside a Module property",
      "for i in range(min: 0, max: 2, step: 1) {\n  point Mark = coordinate(x: i + 5, y: 0)\n}",
      "Mark[0]#input#x + I.Tip#x", 12],
    ["Module property used to compute a generated ordinal",
      "for i in range(min: 0, max: 3, step: 1) {\n  point Mark = coordinate(x: i + 5, y: 0)\n}",
      "Mark[I.Tip#x - 6]#input#x + I.Tip#x", 13],
    ["an authored input combining an indexed input and a Module property",
      "for i in range(min: 0, max: 3, step: 1) {\n  point Mark = coordinate(x: i + 5, y: 0)\n}\npoint A = coordinate(x: (Mark[1]#input#x + I.Tip#x), y: 0)",
      "A#input#x", 13]
  ] as const)("reads %s in a drawable and const", async (_name, declaration, input, x) => {
    const fixture = fixtureFromSource([
      "nui 1",
      "module Shape() {",
      "  point Tip = coordinate(x: 7, y: 0)",
      "  export { Tip: Tip }",
      "}",
      "instance I = Shape()",
      declaration,
      `point Direct = coordinate(x: ${input}, y: 0)`,
      `const Reused: number = ${input}`,
      "point Indirect = coordinate(x: Reused, y: 0)"
    ].join("\n"));
    const options = optionsFor(fixture);
    const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
    const native = evaluationPayloadToResult(await rust.evaluate(fixture.elements, options));
    for (const engine of [ts, native]) {
      expect(engine.errors).toEqual([]);
      for (const name of ["Direct", "Indirect"]) {
        const id = fixture.elements.find(element => element.name === name)?.id;
        if (!id) throw new Error("Missing " + name);
        expect(engine.computedGeometry.get(id)).toMatchObject({ kind: "point", x, y: 0 });
      }
    }
  });

  it("binds producer expressions in their source context and does not read resulting geometry", async () => {
    const result = await evaluate("Width / 4", "Lower#input#distance + Lower#input#distance + 23", {
      prefix: "const Width: number = 20"
    });
    expect(result.errors).toEqual([[], []]);
    expect(result.points).toMatchObject([{ kind: "point", x: 67, y: 0 }, { kind: "point", x: 67, y: 0 }]);
  });

  it("evaluates a chained input in the author scope through both engines", async () => {
    const result = await evaluate("5", "Middle#input#distance + 1", {
      between: "point Middle = onLine(from: Center#end, distance: Lower#input#distance + 1)"
    });
    expect(result.errors).toEqual([[], []]);
    expect(result.points).toMatchObject([{ kind: "point", x: 93, y: 0 }, { kind: "point", x: 93, y: 0 }]);
  });

  it("resolves local, ancestor and qualified group inputs in each producer's lexical scope", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "line Center = segment(start: (0, 0), end: (100, 0))",
      "const Width: number = 25",
      "point RootInput = onLine(from: Center#end, distance: Width)",
      "namespace Pattern {",
      "  const Width: number = 5",
      "  point Lower = onLine(from: Center#end, distance: Width)",
      "  point Local = onLine(from: Center#end, distance: Lower#input#distance + 1)",
      "  namespace Inner {",
      "    point InnerInput = onLine(from: Center#end, distance: Local#input#distance + RootInput#input#distance)",
      "  }",
      "}",
      "namespace Other {",
      "  point Lower = onLine(from: Center#end, distance: 4)",
      "}",
      "point Outer = onLine(from: Center#end, distance: Pattern::Inner::InnerInput#input#distance + 1)",
      "point Across = onLine(from: Center#end, distance: Pattern::Lower#input#distance + Other::Lower#input#distance)",
      ""
    ].join("\n"));
    expect(fixture.compiled?.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const options = optionsFor(fixture);
    const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
    const native = evaluationPayloadToResult(await rust.evaluate(fixture.elements, options));
    for (const engine of [ts, native]) {
      expect(engine.errors).toEqual([]);
      for (const [name, x] of [["Local", 94], ["InnerInput", 69], ["Outer", 68], ["Across", 91]] as const) {
        const id = fixture.elements.find(element => element.name === name)?.id;
        if (!id) throw new Error("Missing declaration: " + name);
        expect(engine.computedGeometry.get(id)).toMatchObject({ kind: "point", x, y: 0 });
      }
    }
  });

  it("reads a measurement-backed numeric input from ordinary typed const initializers", async () => {
    for (const [gaugeLength, expected] of [[10, 93], [20, 88]] as const) {
      const fixture = fixtureFromSource([
        "nui 1",
        "line Center = segment(start: (0, 0), end: (100, 0))",
        `line Gauge = segment(start: (0, 0), end: (${gaugeLength}, 0))`,
        "namespace Pattern {",
        "  point Lower = onLine(from: Center#end, distance: Gauge#length / 2)",
        "  const LocalDistance: number = Lower#input#distance + 2",
        "  point Inside = onLine(from: Center#end, distance: LocalDistance)",
        "}",
        "const QualifiedDistance: number = Pattern::Lower#input#distance + 2",
        "point Outside = onLine(from: Center#end, distance: QualifiedDistance)",
        ""
      ].join("\n"));
      expect(fixture.compiled?.diagnostics.filter(d => d.severity === "error")).toEqual([]);
      const options = optionsFor(fixture);
      const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
      const native = evaluationPayloadToResult(await rust.evaluate(fixture.elements, options));
      for (const engine of [ts, native]) {
        expect(engine.errors).toEqual([]);
        for (const name of ["Inside", "Outside"]) {
          const id = fixture.elements.find(element => element.name === name)?.id;
          if (!id) throw new Error("Missing declaration: " + name);
          expect(engine.computedGeometry.get(id)).toMatchObject({ kind: "point", x: expected, y: 0 });
        }
      }
    }
  });

  it("reads authored inputs in their Module scope for each runtime instance", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "module Pattern(width: number) {",
      "  point Origin = coordinate(x: 0, y: 0)",
      "  point Lower = offset(from: Origin, dx: width * 2, dy: 0)",
      "  point Middle = offset(from: Origin, dx: Lower#input#dx + 1, dy: 0)",
      "  const Read: number = Middle#input#dx + 3",
      "  point Upper = coordinate(x: Read, y: Lower#input#dx)",
      "  export { Upper: Upper }",
      "}",
      "instance First = Pattern(width: 5)",
      "instance Second = Pattern(width: 10)",
      "point FirstRead = coordinate(x: First.Upper#x, y: First.Upper#y)",
      "point SecondRead = coordinate(x: Second.Upper#x, y: Second.Upper#y)"
    ].join("\n"));
    expect(fixture.compiled?.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const options = optionsFor(fixture);
    const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
    const native = evaluationPayloadToResult(await rust.evaluate(fixture.elements, options));
    for (const engine of [ts, native]) {
      expect(engine.errors).toEqual([]);
      for (const [name, x, y] of [["FirstRead", 14, 10], ["SecondRead", 24, 20]] as const) {
        const id = fixture.elements.find(element => element.name === name)?.id;
        if (!id) throw new Error("Missing declaration: " + name);
        expect(engine.computedGeometry.get(id)).toMatchObject({ kind: "point", x, y });
      }
    }
  });

  it.each(["plain", "direct", "forward const"])("keeps generated Module input values private to each frame (%s)", async kind => {
    const producer = "    point Lower = coordinate(x: width * 2 + i, y: 17)";
    const fixture = fixtureFromSource([
      "nui 1",
      "module Pattern(width: number) {",
      "  for i in range(min: 2, max: 4, step: 2) {",
      ...(kind !== "forward const" ? [producer] : ["    const Read: number = Lower#input#x"]),
      `    point Upper = coordinate(x: ${kind === "plain" ? "width * 2 + i" : kind === "direct" ? "Lower#input#x" : "Read"} + 1, y: width)`,
      ...(kind === "forward const" ? [producer] : []),
      "  }",
      "  point Anchor = coordinate(x: width, y: 0)",
      "  export { Anchor: Anchor }",
      "}",
      "instance First = Pattern(width: 5)",
      "instance Second = Pattern(width: 10)"
    ].join("\n"));
    expect(fixture.compiled?.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const options = optionsFor(fixture);
    const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
    const native = evaluationPayloadToResult(await rust.evaluate(fixture.elements, options));
    for (const engine of [ts, native]) {
      expect(engine.errors).toEqual([]);
      const values = (engine.forGroupGeneratedRows ?? []).flatMap(row => {
        const geometry = engine.computedGeometry.get(row.generatedElementId);
        return geometry?.kind === "point" && fixture.elements.some(e=>e.id===row.templateElementId&&e.name==="Upper") ? [[geometry.x, geometry.y]] : [];
      }).sort((left, right) => left[0]! - right[0]!);
      expect(values).toEqual([[13, 5], [15, 5], [23, 10], [25, 10]]);
    }
  });

  it.each([
    "plain", "input", "forward const", "out of range",
    "input ordinal", "input ordinal in const", "hoisted input ordinal", "indexed input ordinal"
  ])("reads the explicitly indexed occurrence inside each Module instance (%s)", async kind => {
    const inputOrdinal = kind.startsWith("input ordinal");
    const hoistedOrdinal = kind === "hoisted input ordinal";
    const viaConst = kind === "forward const" || kind === "input ordinal in const";
    const indexedOrdinal = kind === "indexed input ordinal";
    const index = indexedOrdinal ? "Ordinal[0]#input#x" : inputOrdinal ? "Ordinal#input#x" : hoistedOrdinal ? "Ord" : "Pick";
    const value = kind === "plain" ? "width * 2 + (Pick + 1) * 2" : `Lower[${index}]#input#x`;
    const fixture = fixtureFromSource([
      "nui 1",
      "module Pattern(width: number, Pick: number) {",
      ...(inputOrdinal || hoistedOrdinal ? ["  point Ordinal = coordinate(x: Pick, y: 0)"] : []),
      ...(hoistedOrdinal ? ["  const Ord: number = Ordinal#input#x"] : []),
      ...(viaConst ? [`  const Read: number = ${value}`] : []),
      `  point Anchor = coordinate(x: ${viaConst ? "Read" : value} + 1, y: width)`,
      "  export { Anchor: Anchor }",
      ...(indexedOrdinal ? [
        "  for j in range(min: 0, max: 1, step: 1) {",
        "    point Ordinal = coordinate(x: Pick + j, y: 31)",
        "  }"
      ] : []),
      "  for i in range(min: 2, max: 4, step: 2) {",
      "    point Lower = coordinate(x: width * 2 + i, y: 17)",
      "  }",
      "}",
      `instance First = Pattern(width: 5, Pick: ${kind === "out of range" ? 2 : 1})`,
      "instance Second = Pattern(width: 10, Pick: 0)"
    ].join("\n"));
    expect(fixture.compiled?.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const options = optionsFor(fixture);
    const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
    const native = evaluationPayloadToResult(await rust.evaluate(fixture.elements, options));
    for (const engine of [ts, native]) {
      if (kind === "out of range") {
        expect(engine.errors).toEqual([expect.objectContaining({ elementName: "Anchor" })]);
      } else {
        expect(engine.errors).toEqual([]);
      }
      const points = [...engine.computedGeometry.values()].flatMap(geometry =>
        geometry.kind === "point" && geometry.name==="Anchor" ? [[geometry.x, geometry.y]] : []
      ).sort((left, right) => left[0]! - right[0]!);
      expect(points).toEqual(kind === "out of range" ? [[23, 10]] : [[15, 5], [23, 10]]);
    }
  });

  it("resolves a forward input in the selected statement branch of a Module frame only", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "module Pattern() {",
      "  for i in range(min: 2, max: 4, step: 2) {",
      "    if (i == 2) {",
      "      point Upper = coordinate(x: Lower#input#x + 1, y: 0)",
      "      point Lower = coordinate(x: i + 5, y: 0)",
      "    } else {",
      "      point Other = coordinate(x: i * 10, y: 1)",
      "    }",
      "  }",
      "  point Anchor = coordinate(x: 0, y: 0)",
      "  export { Anchor: Anchor }",
      "}",
      "instance I = Pattern()"
    ].join("\n"));
    const options = optionsFor(fixture);
    const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
    const native = evaluationPayloadToResult(await rust.evaluate(fixture.elements, options));
    for (const engine of [ts, native]) {
      expect.soft(engine.errors).toEqual([]);
      const values = [...engine.computedGeometry.values()].flatMap(geometry =>
        geometry.kind === "point" && (geometry.name?.endsWith("Upper")||geometry.name?.endsWith("Other")) ? [[geometry.x, geometry.y]] : []
      ).sort((left, right) => left[0]! - right[0]!);
      expect.soft(values).toEqual([[8, 0], [40, 1]]);
    }
  });

  it("preserves a live sibling geometry dependency beside a Module frame input", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "module Pattern() {",
      "  for i in range(min: 2, max: 4, step: 2) {",
      "    point Sibling = coordinate(x: i * 10, y: 1)",
      "    point Upper = coordinate(x: Lower#input#x + Sibling#x, y: 2)",
      "    point Lower = coordinate(x: i + 5, y: 0)",
      "  }",
      "  point Anchor = coordinate(x: 0, y: 0)",
      "  export { Anchor: Anchor }",
      "}",
      "instance I = Pattern()"
    ].join("\n"));
    const options = optionsFor(fixture);
    const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
    const native = evaluationPayloadToResult(await rust.evaluate(fixture.elements, options));
    for (const engine of [ts, native]) {
      expect.soft(engine.errors).toEqual([]);
      expect.soft([...engine.computedGeometry.values()].flatMap(geometry =>
        geometry.kind === "point" && geometry.y === 2 ? [geometry.x] : []
      ).sort((left, right) => left - right)).toEqual([27, 49]);
    }
  });

  it.each(["i + 5", "Lower#input#x"])("keeps a generated Module geometry cycle through %s", input => {
    const source = [
      "nui 1",
      "module Pattern() {",
      "  for i in range(min: 2, max: 4, step: 2) {",
      "    point Lower = coordinate(x: i + 5, y: 0)",
      `    point Upper = coordinate(x: ${input} + SecondRead#x, y: 0)`,
      "    point SecondRead = coordinate(x: Upper#x, y: 0)",
      "  }",
      "  point Anchor = coordinate(x: 0, y: 0)",
      "  export { Anchor: Anchor }",
      "}",
      "instance I = Pattern()"
    ].join("\n");
    const compiled = compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1, true), source);
    expect(compiled.diagnostics.map(d => d.code)).toContain("dependency-cycle");
  });

  it.each(["false", "i < 0"])("compiles a Module cycle that is guarded by %s and never taken", async guard => {
    const fixture = fixtureFromSource([
      "nui 1",
      "module Pattern() {",
      "  for i in range(min: 2, max: 4, step: 2) {",
      `    point Upper = coordinate(x: if (${guard}) { SecondRead#x } else { Lower#input#x }, y: 2)`,
      "    point SecondRead = coordinate(x: Upper#x, y: 3)",
      "    point Lower = coordinate(x: i + 5, y: 0)",
      "  }",
      "  point Anchor = coordinate(x: 0, y: 0)",
      "  export { Anchor: Anchor }",
      "}",
      "instance I = Pattern()"
    ].join("\n"));
    const options = optionsFor(fixture);
    const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
    const native = evaluationPayloadToResult(await rust.evaluate(fixture.elements, options));
    for (const engine of [ts, native]) {
      expect.soft(engine.errors).toEqual([]);
      for (const y of [2, 3]) {
        const points = [...engine.computedGeometry.values()].flatMap(geometry =>
          geometry.kind === "point" && geometry.y === y ? [geometry.x] : []
        );
        expect.soft(points.sort((left, right) => left - right)).toEqual([7, 9]);
      }
    }
  });

  it("does not rewalk permutations of several inactive Module feedback paths", async () => {
    const names = Array.from({ length: 8 }, (_, index) => `Spoke${index + 1}`);
    const fixture = fixtureFromSource([
      "nui 1",
      "module Pattern() {",
      "  for i in range(min: 2, max: 4, step: 2) {",
      ...names.map((name, index) =>
        `    point ${name} = coordinate(x: if (i < -${index + 1}) { Hub#x } else { Lower#input#x }, y: 1)`
      ),
      `    point Hub = coordinate(x: ${names.map(name => name + "#x").join(" + ")}, y: 2)`,
      "    point Lower = coordinate(x: i + 5, y: 0)",
      "  }",
      "  point Anchor = coordinate(x: 0, y: 0)",
      "  export { Anchor: Anchor }",
      "}",
      "instance I = Pattern()",
      "point Read = coordinate(x: I.Anchor#x + 1, y: 3)"
    ].join("\n"));
    const options = optionsFor(fixture);
    const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
    const native = evaluationPayloadToResult(await rust.evaluate(fixture.elements, options));
    for (const engine of [ts, native]) {
      expect.soft(engine.errors).toEqual([]);
      const hubs = [...engine.computedGeometry.values()].flatMap(point =>
        point.kind === "point" && point.y === 2 ? [point.x] : []
      );
      expect.soft(hubs.sort((left, right) => left - right)).toEqual([56, 72]);
      const read = fixture.elements.find(element => element.name === "Read");
      expect(read).toBeDefined();
      expect.soft(engine.computedGeometry.get(read!.id)).toMatchObject({ kind: "point", x: 1, y: 3 });
    }
  });

  it("does not add final-geometry edges for mutually independent root inputs", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "point A = coordinate(x: B#input#y, y: 3)",
      "point B = coordinate(x: A#input#y, y: 4)"
    ].join("\n"));
    const options = optionsFor(fixture);
    const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
    const native = evaluationPayloadToResult(await rust.evaluate(fixture.elements, options));
    for (const engine of [ts, native]) {
      expect(engine.errors).toEqual([]);
      for (const [name, x, y] of [["A", 4, 3], ["B", 3, 4]] as const) {
        const id = fixture.elements.find(element => element.name === name)?.id;
        if (!id) throw new Error("Missing " + name);
        expect(engine.computedGeometry.get(id)).toMatchObject({ kind: "point", x, y });
      }
    }
  });

  it("does not add final-geometry edges for mutually independent Module inputs", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "module Pair() {",
      "  point A = coordinate(x: B#input#y, y: 3)",
      "  point B = coordinate(x: A#input#y, y: 4)",
      "  export { A: A, B: B }",
      "}",
      "instance I = Pair()",
      "point Read = coordinate(x: I.A#x, y: I.B#x)"
    ].join("\n"));
    const id = fixture.elements.find(element => element.name === "Read")?.id;
    if (!id) throw new Error("Missing Read declaration");
    const options = optionsFor(fixture);
    const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
    const native = evaluationPayloadToResult(await rust.evaluate(fixture.elements, options));
    for (const engine of [ts, native]) {
      expect(engine.errors).toEqual([]);
      expect(engine.computedGeometry.get(id)).toMatchObject({ kind: "point", x: 4, y: 3 });
    }
  });

  it.each([
    ["B#input#x", "A#input#x"],
    ["B#input#y + B#x", "A#input#y + A#x"]
  ])("keeps genuine Module dependencies cyclic: %s, %s", (left, right) => {
    const source = [
      "nui 1",
      "module Pair() {",
      `  point A = coordinate(x: ${left}, y: 3)`,
      `  point B = coordinate(x: ${right}, y: 4)`,
      "}",
      "instance I = Pair()"
    ].join("\n");
    const result = compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1, true), source);
    expect(result.status).toBe("fatal");
    expect(result.diagnostics.map(d => d.code)).toContain("dependency-cycle");
  });

  it("preserves qualified author scope and its geometry measurement dependencies inside a Module", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "module Pattern(width: number) {",
      "  namespace Author {",
      "    const width: number = 2",
      "    line Gauge = segment(start: (0, 0), end: (6, 8))",
      "    point Mark = coordinate(x: width + Gauge#length, y: 0)",
      "  }",
      "  point Public = coordinate(x: Author::Mark#input#x + width, y: 0)",
      "  export { Public: Public }",
      "}",
      "instance Instance = Pattern(width: 7)",
      "point Read = coordinate(x: Instance.Public#x, y: 0)"
    ].join("\n"));
    const id = fixture.elements.find(element => element.name === "Read")?.id;
    if (!id) throw new Error("Missing Read declaration");
    const options = optionsFor(fixture);
    const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
    const native = evaluationPayloadToResult(await rust.evaluate(fixture.elements, options));
    for (const engine of [ts, native]) {
      expect(engine.errors).toEqual([]);
      expect(engine.computedGeometry.get(id)).toMatchObject({ kind: "point", x: 19, y: 0 });
    }
  });

  it("rejects access to the authored inputs of Module-exported geometry", () => {
    const source = [
      "nui 1",
      "module Pattern(width: number) {",
      "  point Public = coordinate(x: width, y: 0)",
      "  export { Public: Public }",
      "}",
      "instance Instance = Pattern(width: 5)",
      "const Read: number = Instance.Public#x"
    ].join("\n");
    const compile = (text: string) => compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1, true), text);
    expect(compile(source).status).not.toBe("fatal");
    const result = compile(source.replace("Public#x", "Public#input#x"));
    expect(result.status).toBe("fatal");
    expect(result.diagnostics.filter(d => d.severity === "error")).not.toEqual([]);
  });

  it.each([
    ["noSuchArg", "construction-input-unknown"],
    ["enabled", "construction-input-unsupported"],
    ["distance", "construction-input-omitted"]
  ])("diagnoses %s for a Module-local numeric input", (argument, code) => {
    const source = [
      "nui 1",
      "module Pattern() {",
      "  line Guide = segment(start: (0, 0), end: (100, 0))",
      "  point Lower = onLine(from: Guide#end, ratio: 0.5)",
      `  const Read: number = Lower#input#${argument}`,
      "}"
    ].join("\n");
    const result = compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1, true), source);
    expect(result.status).toBe("fatal");
    const matches = result.diagnostics.filter(d => d.severity === "error");
    expect(matches.map(d => d.code)).toEqual([code]);
    expect(matches[0]?.physicalSpan?.segments.map(segment => source.slice(segment.from, segment.to)).join("")).toBe(argument);
  });

  it.each([
    ["noSuchArg", "construction-input-unknown"],
    ["enabled", "construction-input-unsupported"],
    ["distance", "construction-input-omitted"]
  ])("reports %s distinctly in a drawable and in a typed const", (argument, code) => {
    for (const consumer of [
      `point Use = onLine(from: Center#end, distance: Lower#input#${argument})`,
      `const Use: number = Lower#input#${argument}`
    ]) {
      const source = [
        "nui 1",
        "line Center = segment(start: (0, 0), end: (100, 0))",
        "point Lower = onLine(from: Center#end, ratio: 0.5)",
        consumer,
        ""
      ].join("\n");
      const result = compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1, true), source);
      expect(result.status).toBe("fatal");
      const errors = result.diagnostics.filter(d => d.severity === "error");
      expect(errors.map(d => d.code)).toEqual([code]);
      const member = errors[0]?.physicalSpan?.segments.map(segment => source.slice(segment.from, segment.to)).join("");
      expect(member).toBe(argument);
    }
  });

  it.each(["direct control", "drawable read", "const read"])(
    "%s reads the values of the generated producer's current frame",
    async (kind) => {
      const fixture = fixtureFromSource([
        "nui 1",
        "line Center = segment(start: (0, 0), end: (100, 0))",
        "point Forward = onLine(from: Center#end, distance: Later#input#distance + 1)",
        "point Later = onLine(from: Center#end, distance: 5)",
        "for i in range(min: 2, max: 4, step: 2) {",
        "  point Lower = onLine(from: Center#end, distance: i + 5)",
        ...(kind === "const read" ? ["  const Authored: number = Lower#input#distance"] : []),
        `  point Upper = onLine(from: Center#end, distance: ${kind === "direct control"
          ? "i + 5" : kind === "drawable read" ? "Lower#input#distance" : "Authored"} + 1)`,
        "}",
        ""
      ].join("\n"));
      const options = optionsFor(fixture);
      const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
      const native = evaluationPayloadToResult(await rust.evaluate(fixture.elements, options));
      const template = fixture.elements.find(element => element.name === "Upper");
      if (!template) throw new Error("Missing Upper template");
      for (const engine of [ts, native]) {
        expect(engine.errors).toEqual([]);
        const forward = fixture.elements.find(element => element.name === "Forward");
        if (!forward) throw new Error("Missing Forward declaration");
        expect(engine.computedGeometry.get(forward.id)).toMatchObject({ kind: "point", x: 94, y: 0 });
        const rows = engine.forGroupGeneratedRows?.filter(row => row.templateElementId === template.id);
        expect(rows?.map(row => engine.computedGeometry.get(row.generatedElementId))).toMatchObject([
          { kind: "point", x: 92, y: 0 }, { kind: "point", x: 90, y: 0 }
        ]);
      }
    }
  );

  it.each(["direct", "const", "transitive const"])("reads a later authored input from the same generated frame via %s", async (kind) => {
    const fixture = fixtureFromSource([
      "nui 1",
      "line Center = segment(start: (0, 0), end: (100, 0))",
      "for i in range(min: 2, max: 4, step: 2) {",
      ...(kind !== "direct" ? ["  const Authored: number = Lower#input#distance"] : []),
      `  point Upper = onLine(from: Center#end, distance: ${kind === "direct" ? "Lower#input#distance" : "Authored"} + 1)`,
      `  point Lower = onLine(from: Center#end, distance: ${kind === "transitive const" ? "Distance" : "i + 5"})`,
      ...(kind === "transitive const" ? ["  const Distance: number = i + 5"] : []),
      "}"
    ].join("\n"));
    expect(fixture.compiled?.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const options = optionsFor(fixture);
    const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
    const native = evaluationPayloadToResult(await rust.evaluate(fixture.elements, options));
    const template = fixture.elements.find(element => element.name === "Upper");
    if (!template) throw new Error("Missing Upper template");
    for (const engine of [ts, native]) {
      expect.soft(engine.errors).toEqual([]);
      const rows = engine.forGroupGeneratedRows?.filter(row => row.templateElementId === template.id);
      expect.soft(rows?.map(row => engine.computedGeometry.get(row.generatedElementId))).toMatchObject([
        { kind: "point", x: 92, y: 0 }, { kind: "point", x: 90, y: 0 }
      ]);
    }
  });

  it.each([
    ["earlier read, then forward const", [
      "  point First = coordinate(x: Lower#input#x, y: 0)",
      "  point Use = coordinate(x: Later, y: 0)",
      "  const Later: number = Lower#input#x + 1"
    ], [8, 10]],
    ["frame-selected arm", [
      "  point Use = coordinate(x: if (i == 2) { Lower#input#x } else { 200 }, y: 0)"
    ], [7, 200]],
    ["controller reading one forward input and its selected arm reading another", [
      "  point Use = coordinate(x: if (Lower#input#x == 7) { Lower#input#y } else { 200 }, y: 0)"
    ], [20, 200]],
    ["some arm of an optional boolean", [
      "  const Maybe: boolean? = if (i == 2) { true }",
      "  point Use = coordinate(x: match Maybe { none => 200 some value => Lower#input#x }, y: 0)"
    ], [7, 200]],
    ["nested if reading an optional number match binder", [
      "  const Maybe: number? = if (i == 2) { i }",
      "  point Use = coordinate(x: match Maybe { none => 200 some value => if (value == 2) { Lower#input#x } else { 100 } }, y: 0)"
    ], [7, 200]],
    ["two nested matches with shadowed binder names", [
      "  const Outer: number? = if (i == 2) { i }",
      "  const Inner: number? = if (i == 2) { i + 1 }",
      "  point Use = coordinate(x: match Outer { none => 200 some value => match Inner { none => 300 some value => if (value == 3) { Lower#input#x } else { 100 } } }, y: 0)"
    ], [7, 200]],
    ["selected arm via a forward const", [
      "  const Selected: number = if (i == 2) { Later } else { 200 }",
      "  point Use = coordinate(x: Selected, y: 0)",
      "  const Later: number = Lower#input#x + 1"
    ], [8, 200]]
  ] as const)("keeps authored input scheduling correct with %s", async (_name, statements, expected) => {
    const fixture = fixtureFromSource([
      "nui 1",
      "for i in range(min: 2, max: 4, step: 2) {",
      ...statements,
      "  point Lower = coordinate(x: i + 5, y: i * 10)",
      "}"
    ].join("\n"));
    const template = fixture.elements.find(element => element.name === "Use");
    if (!template) throw new Error("Missing Use template");
    const options = optionsFor(fixture);
    const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
    const native = evaluationPayloadToResult(await rust.evaluate(fixture.elements, options));
    for (const engine of [ts, native]) {
      expect.soft(engine.errors).toEqual([]);
      const rows = engine.forGroupGeneratedRows?.filter(row => row.templateElementId === template.id);
      expect.soft(rows?.map(row => engine.computedGeometry.get(row.generatedElementId))).toMatchObject(
        expected.map(x => ({ kind: "point", x, y: 0 }))
      );
    }
  });

  it("uses the selected generated input, not the index or resulting geometry", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "line Center = segment(start: (0, 0), end: (100, 0))",
      "point First = onLine(from: Center#end, distance: Lower[0]#input#distance + 1)",
      "for i in range(min: 2, max: 4, step: 2) {",
      "  point Lower = onLine(from: Center#end, distance: i + 5)",
      "}",
      "const Pick: number = 1",
      "const Selected: number = Lower[Pick]#input#distance",
      "point Second = onLine(from: Center#end, distance: Selected + 1)",
      ""
    ].join("\n"));
    expect(fixture.compiled?.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const options = optionsFor(fixture);
    const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
    const native = evaluationPayloadToResult(await rust.evaluate(fixture.elements, options));
    for (const engine of [ts, native]) {
      expect(engine.errors).toEqual([]);
      for (const [name, x] of [["First", 92], ["Second", 90]] as const) {
        const id = fixture.elements.find(element => element.name === name)?.id;
        if (!id) throw new Error("Missing " + name);
        expect(engine.computedGeometry.get(id)).toMatchObject({ kind: "point", x, y: 0 });
      }
    }
  });

  it.each(["-1", "0.5", "2"])("rejects generated input ordinal %s in both engines", async (ordinal) => {
    const fixture = fixtureFromSource([
      "nui 1",
      "line Center = segment(start: (0, 0), end: (100, 0))",
      "for i in range(min: 2, max: 4, step: 2) {",
      "  point Lower = onLine(from: Center#end, distance: i + 5)",
      "}",
      `point Bad = onLine(from: Center#end, distance: Lower[${ordinal}]#input#distance + 1)`,
      ""
    ].join("\n"));
    const options = optionsFor(fixture);
    const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
    const native = evaluationPayloadToResult(await rust.evaluate(fixture.elements, options));
    const id = fixture.elements.find(element => element.name === "Bad")?.id;
    if (!id) throw new Error("Missing Bad declaration");
    for (const engine of [ts, native]) {
      expect(engine.computedGeometry.has(id)).toBe(false);
      expect(engine.errors).toEqual([expect.objectContaining({ elementId: id, elementName: "Bad" })]);
    }
  });

  it("rejects indexed input targets forged with another valid slot in the same frame", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "point Origin = coordinate(x: 0, y: 0)",
      "for i in range(min: 2, max: 4, step: 2) {",
      "  point A = offset(from: Origin, dx: i + 5, dy: 25)",
      "  point B = offset(from: Origin, dx: i + 50, dy: 0)",
      "}",
      "point Test = coordinate(x: A[0]#input#dx, y: 0)",
      "point Other = coordinate(x: B[0]#input#dx, y: A[0]#input#dy)",
      ""
    ].join("\n"));
    const options = optionsFor(fixture);
    const target = fixture.elements.find(element => element.name === "Test");
    const other = fixture.elements.find(element => element.name === "Other");
    if (!target || !other) throw new Error("Missing Test or Other declaration");
    const occurrence = (id: string, key: string) => {
      const binding = options.numericBindingEntries?.find(entry => entry.elementId === id && entry.parameterKey === key);
      const ast = binding?.typedExpression;
      if (!binding || ast?.kind !== "geometryProperty" || !ast.forGroupInputBindingId) {
        throw new Error("Missing exact indexed input sidecar");
      }
      return { binding, ast, slot: ast.forGroupInputBindingId };
    };
    const good = occurrence(target.id, "x");
    const wrongOwner = occurrence(other.id, "x");
    const wrongParameter = occurrence(other.id, "y");

    const native = evaluationPayloadToResult(await rust.evaluate(fixture.elements, options));
    expect(native.errors).toEqual([]);
    expect(native.computedGeometry.get(target.id)).toMatchObject({ kind: "point", x: 7, y: 0 });
    expect(native.computedGeometry.get(other.id)).toMatchObject({ kind: "point", x: 52, y: 25 });

    const forge = (fields: Partial<typeof good.ast>) => ({
      ...options,
      numericBindingEntries: options.numericBindingEntries?.map(entry => entry === good.binding
        ? { ...entry, typedExpression: { ...good.ast, ...fields } } : entry)
    });
    for (const foreignSlot of [wrongOwner.slot, wrongParameter.slot]) {
      const forged = forge({ forGroupInputBindingId: foreignSlot });
      await expect(rust.evaluate(fixture.elements, forged)).rejects.toThrow(/indexed construction input slot identity/u);
      const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, forged));
      expect(ts.computedGeometry.has(target.id)).toBe(false);
      expect(ts.errors).toEqual([expect.objectContaining({ elementId: target.id })]);
    }
    // A static collection length must not win before indexed-input validation.
    const mixedCollection = forge({ collectionValueId: "conflicting-collection", collectionLength: 52 });
    const tsMixed = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, mixedCollection));
    expect(tsMixed.computedGeometry.has(target.id)).toBe(false);
    expect(tsMixed.errors).toEqual([expect.objectContaining({ elementId: target.id })]);
    await expect(rust.evaluate(fixture.elements, mixedCollection)).rejects.toThrow(/collection length geometryProperty/u);
    for (const conflicting of [
      { geometryValueBinderId: "conflicting-binder" },
      { geometryCarryBindingId: "conflicting-carry" },
      { geometryValueOccurrence: { sourceStatementId: "conflicting-value", instancePath: [] } }
    ]) {
      const forged = forge(conflicting);
      await expect(rust.evaluate(fixture.elements, forged)).rejects.toThrow(/indexed construction input target shape/u);
      const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, forged));
      expect(ts.computedGeometry.has(target.id)).toBe(false);
      expect(ts.errors).toEqual([expect.objectContaining({ elementId: target.id })]);
    }
  });

  it("diagnoses cyclic authored inputs via the binding graph", () => {
    const result = compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1, true), [
      "nui 1",
      "line Center = segment(start: (0, 0), end: (100, 0))",
      "point Lower = onLine(from: Center#end, distance: Upper#input#distance + 1)",
      "point Upper = onLine(from: Center#end, distance: Lower#input#distance + 1)",
      ""
    ].join("\n"));
    expect(result.status).toBe("fatal");
    const errors = result.diagnostics.filter(d => d.severity === "error");
    expect(errors).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: "dependency-cycle",
        message: expect.stringMatching(/binding:numeric-construction-input:.* -> binding:numeric-construction-input:/u)
      })
    ]));
    expect(errors.map(d => d.code)).not.toContain("geometry-property-invalid");
  });

  it("reads a later authored root input without requiring its geometry", async () => {
    const result = await evaluate("5", "Lower#input#distance + 28", { forward: true });
    expect(result.errors).toEqual([[], []]);
    expect(result.points).toMatchObject([{ kind: "point", x: 67, y: 0 }, { kind: "point", x: 67, y: 0 }]);
  });
});
