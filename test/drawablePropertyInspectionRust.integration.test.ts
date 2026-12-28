import { isAbsolute } from "node:path";
import { describe, expect, inject, it } from "vitest";
import { queryDslDrawablePropertyEvaluationResult, isCurrentDrawablePropertyInspectionSelector, readDslDrawablePropertyInspectionRows } from "@nuinuicad/nui-language";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { createRustStdioParityClient, fixtureFromSource, optionsFor } from "./evaluationParitySupport";

const declarations = [
  "const on:boolean=true", "const off:boolean=false", "const zero:number=0",
  "const bad:boolean=(1/zero)>0", 'const samplePath:string="candidate.png"', 'const empty:string=""'
];
const offset = (key: string, expression: string, neighbor = "false", distance = "5", disconnected = false) => [
  "line AB=segment(start:(0,0),end:(10,0))",
  ...(disconnected ? ["line CD=segment(start:(30,30),end:(40,30))"] : []),
  `line P=offset(sources:[AB${disconnected ? ",CD" : ""}],distance:${distance},side:@right,closed:${key === "closed" ? expression : neighbor},suppressTrimWarnings:${key === "suppressTrimWarnings" ? expression : neighbor})`
];
const image = (expression: string, scale = "1") => [
  `image P=image(source:${expression},origin:(0,0),naturalWidthPx:30,naturalHeightPx:15,sourceDpi:300,scale:${scale})`
];
const cases = [
  ...["closed", "suppressTrimWarnings"].flatMap(key => [
    ["true", true], ["false", false], ["on", true], ["off", false],
    ["AB#length > 0", true], ["on == false", false], ["bad", null]
  ].map(([expression, expected]) => ({ key, expression: String(expression), expected, lines: offset(key, String(expression)) }))),
  { key: "closed", expression: "off", expected: null, lines: offset("closed", "off", "bad") },
  { key: "closed", expression: "off", expected: null, lines: offset("closed", "off", "false", "1/zero") },
  { key: "closed", expression: "off", expected: null, lines: offset("closed", "off", "false", "5", true) },
  ...[
    ['"candidate.png"', "candidate.png"], ['""', ""], ["samplePath", "candidate.png"], ["empty", ""],
    ['if(on){"candidate.png"}else{"other.png"}', "candidate.png"],
    ['if(off){"candidate.png"}else{""}', ""]
  ].map(([expression, expected]) => ({ key: "source", expression, expected, lines: image(expression!) })),
  { key: "source", expression: "samplePath", expected: null, lines: image("samplePath", "0") }
];

describe.each(["TS", "Rust"] as const)("#2150 %s actual selected property", engine => {
  it.each([false, true].flatMap(ordered => [false, true].map(namespace => ({ ordered, namespace }))))(
    "observes the same committed carrier without changing ordinary payload ($ordered/$namespace)", async ({ ordered, namespace }) => {
      const provided = engine === "Rust" ? inject("rustStdioParityBinaryPath" as never) as unknown : null;
      if (engine === "Rust" && (typeof provided !== "string" || !isAbsolute(provided))) throw new Error("missing immutable native");
      const rust = typeof provided === "string" ? createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided }) : null;
      try {
        for (const cell of cases) {
          const lines = ["nui 1", ...(ordered ? ["for i in range(min:0,max:0,step:1) carry total:number=0 {", "next total=total+1", "}"] : []),
            ...declarations, ...(namespace ? ["namespace N {", ...cell.lines, "}"] : cell.lines)];
          const fixture = fixtureFromSource(lines.join("\n"), true, true);
          const doc = fixture.compiled!.doc;
          expect(doc.diagnostics.filter(d => d.severity === "error")).toEqual([]);
          const owner = fixture.elements.find(element => element.name === "P")!;
          const index = lines.indexOf(cell.lines.at(-1)!);
          const options = optionsFor(fixture);
          const normal = await (rust ? rust.evaluate(fixture.elements, options) : evaluateElementsReferencePayload(fixture.elements, options));
          expect(normal).not.toHaveProperty("inspectionResult");
          const key = queryDslDrawablePropertyEvaluationResult(doc, { line: index, character: lines[index]!.indexOf(cell.key + ":") + 1 });
          expect(key?.selector).toMatchObject({ ownerKind: "drawableProperty", mode: ordered ? "ordered" : "ordinary",
            elementId: owner.id, parameterKey: cell.key === "source" ? "sourcePath" : cell.key });
          const opts = { ...options, inspectionSelector: key!.selector };
          const { inspectionResult, ...unchanged } = await (rust ? rust.evaluate(fixture.elements, opts) : evaluateElementsReferencePayload(fixture.elements, opts));
          expect(unchanged).toEqual(normal);
          const rows = readDslDrawablePropertyInspectionRows(doc, key!, inspectionResult);
          if (cell.expected === null) {
            expect(normal.computedGeometry.some(row => row.elementId === owner.id)).toBe(false);
            expect(inspectionResult).toMatchObject({ status: "unavailable" });
            expect(rows).toBeNull();
          } else {
            expect(normal.computedGeometry.find(row => row.elementId === owner.id)).toMatchObject({ kind: cell.key === "source" ? "image" : "offsetLine" });
            expect(rows?.[0]).toEqual({ expression: cell.expression, value: { kind: typeof cell.expected, value: cell.expected } });
            const forged = { ...key!, selector: { ...key!.selector, elementId: "wrong-owner" } };
            expect(readDslDrawablePropertyInspectionRows(doc, forged, inspectionResult)).toBeNull();
          }
        }
      } finally { await rust?.dispose(); }
    });
  it("rejects a different carrier, wrong owner/mode/span, default and unreached subtree", async () => {
    const provided = engine === "Rust" ? inject("rustStdioParityBinaryPath" as never) as unknown : null;
    if (engine === "Rust" && (typeof provided !== "string" || !isAbsolute(provided))) throw new Error("missing immutable native");
    const rust = typeof provided === "string" ? createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided }) : null;
    const lines = ["nui 1", ...declarations, ...offset("closed", "on"), ...image('if(on){""}else{"ignored.png"}').map(line => line.replace("image P=", "image I=")),
      "line Default=offset(sources:[AB],distance:5,side:@right)"];
    const fixture = fixtureFromSource(lines.join("\n"), true, true);
    const doc = fixture.compiled!.doc, options = optionsFor(fixture);
    const query = (line: number, token: string) => queryDslDrawablePropertyEvaluationResult(doc, { line, character: lines[line]!.indexOf(token) + 1 });
    const key = query(8, "closed:")!;
    expect(key.selector).toMatchObject({sourceKind:"binding",parameterKey:"closed"});
    expect(query(10,"distance:")).toBeNull();
    const selected = query(9,'""')!;
    const unselected = query(9,"ignored.png")!;
    expect(selected.selector).toMatchObject({sourceKind:"expression"});
    expect(unselected.selector.targetPath).not.toEqual(selected.selector.targetPath);
    const evaluate = async (selector: typeof key.selector) => {
      const opts = {...options,inspectionSelector:selector};
      return rust ? rust.evaluate(fixture.elements,opts) : evaluateElementsReferencePayload(fixture.elements,opts);
    };
    try {
      const success = await evaluate(selected.selector);
      expect(readDslDrawablePropertyInspectionRows(doc,selected,success.inspectionResult)?.[0]).toEqual({expression:'""',value:{kind:"string",value:""}});
      expect((await evaluate(unselected.selector)).inspectionResult).toMatchObject({status:"unavailable"});
      const badSelectors = [
        {...key.selector,bindingId:"not-the-authored-binding"},
        {...key.selector,elementId:"not-the-owner"},
        {...key.selector,mode:"ordered"},
        {...key.selector,sourceKind:"literal",bindingId:undefined},
        {...selected.selector,targetSpan:{start:1,end:2}}
      ] as typeof key.selector[];
      for (const selector of badSelectors) {
        const result = await evaluate(selector);
        expect(result.inspectionResult?.status).not.toBe("ok");
      }
      const actual = await evaluate(key.selector);
      const owner = fixture.elements.find(element=>element.id===key.selector.elementId)!;
      const duplicate = [...fixture.elements,owner];
      const duplicateOptions = {...options,inspectionSelector:key.selector};
      const duplicateResult = await (rust ? rust.evaluate(duplicate,duplicateOptions) : evaluateElementsReferencePayload(duplicate,duplicateOptions));
      expect(duplicateResult.computedGeometry.some(row=>row.elementId===owner.id)).toBe(true);
      expect(duplicateResult.inspectionResult?.status).not.toBe("ok");
      expect(readDslDrawablePropertyInspectionRows(doc,key,actual.inspectionResult)?.[0]).toMatchObject({value:{kind:"boolean", value:true}});
      const forgedEcho = actual.inspectionResult?.status === "ok" ? {...actual.inspectionResult,ownerRoot:{kind:"string" as const,value:"true"}} : undefined;
      expect(readDslDrawablePropertyInspectionRows(doc,key,forgedEcho)).toBeNull();
    } finally { await rust?.dispose(); }
  });

  it("rejects an otherwise valid property carrier on an active conditional or generated ancestor", async () => {
    const provided = engine === "Rust" ? inject("rustStdioParityBinaryPath" as never) as unknown : null;
    if (engine === "Rust" && (typeof provided !== "string" || !isAbsolute(provided))) throw new Error("missing immutable native");
    const rust = typeof provided === "string" ? createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided }) : null;
    try {
      for (const expression of ["on", "false", "on==true"]) {
        const line = (name: string) => `line ${name}=offset(sources:[AB],distance:5,side:@right,closed:${expression})`;
        const lines = ["nui 1", "const on:boolean=true", "line AB=segment(start:(0,0),end:(10,0))", line("Ordinary"),
          "if(on){", line("Conditional"), "namespace Inner {", line("Nested"), "}", "}",
          "for i in range(min:0,max:1,step:1) {", line("Generated"), "}"];
        const fixture = fixtureFromSource(lines.join("\n"), true, true);
        const doc = fixture.compiled!.doc, options = optionsFor(fixture);
        expect(doc.diagnostics.filter(d => d.severity === "error")).toEqual([]);
        const query = (name: string) => queryDslDrawablePropertyEvaluationResult(doc, { line: lines.indexOf(line(name)), character: line(name).indexOf("closed:")+1 });
        const key = query("Ordinary")!;
        expect(key).not.toBeNull();
        expect(isCurrentDrawablePropertyInspectionSelector(doc,key.selector)).toBe(true);
        const evaluate = async (selector: typeof key.selector) => {
          const opts = {...options,inspectionSelector:selector};
          return rust ? rust.evaluate(fixture.elements,opts) : evaluateElementsReferencePayload(fixture.elements,opts);
        };
        const positive = await evaluate(key.selector);
        expect(positive.inspectionResult).toMatchObject({status:"ok",ownerRoot:{kind:"boolean",value:expression!=="false"}});
        for (const name of ["Conditional","Nested","Generated"]) {
          const template = fixture.elements.find(element => element.name === name)!;
          expect(template).toBeDefined();
          expect(query(name)).toBeNull();
          const forged = {...key.selector,elementId:template.id};
          expect(isCurrentDrawablePropertyInspectionSelector(doc,forged)).toBe(false);
          const result = await evaluate(forged);
          expect(result.computedGeometry.some(row => row.elementId === template.id || row.name === name || name === "Generated" && ["[i=0] Generated", "[i=1] Generated"].includes(row.name)), JSON.stringify({name, roster:result.computedGeometry.map(row=>row.name),errors:result.errors})).toBe(true);
          expect(result.inspectionResult?.status).not.toBe("ok");
        }
      }
    } finally { await rust?.dispose(); }
  });

  it("admits a proven ordinary root beside a Module instance, not its actual remapped child", async () => {
    const provided = engine === "Rust" ? inject("rustStdioParityBinaryPath" as never) as unknown : null;
    if (engine === "Rust" && (typeof provided !== "string" || !isAbsolute(provided))) throw new Error("missing immutable native");
    const rust = typeof provided === "string" ? createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided }) : null;
    try {
      for (const expression of ["on","false","on==true"]) {
        const line = (name:string,base:string) => `line ${name}=offset(sources:[${base}],distance:5,side:@right,closed:${expression})`;
        const lines = ["nui 1", "const on:boolean=true", "line AB=segment(start:(0,0),end:(10,0))", line("P","AB"),
          "module M(on:boolean=true) {", "line CD=segment(start:(0,0),end:(10,0))", line("I","CD"), "export { I:I }", "}", "instance Use=M()"];
        const fixture = fixtureFromSource(lines.join("\n"), true, true);
        const doc = fixture.compiled!.doc, options = optionsFor(fixture);
        expect(doc.diagnostics.filter(d => d.severity === "error")).toEqual([]);
        expect(options.moduleMaterialization?.instanceBaseGeometrySnapshots.length).toBe(1);
        const key = queryDslDrawablePropertyEvaluationResult(doc,{line:3,character:lines[3]!.indexOf("closed:")+1})!;
        expect(key).not.toBeNull();
        expect(isCurrentDrawablePropertyInspectionSelector(doc,key.selector)).toBe(true);
        const child = fixture.elements.find(element=>element.name==="I")!;
        expect(child.parentGroupId).toBeTruthy();
        expect(queryDslDrawablePropertyEvaluationResult(doc,{line:6,character:lines[6]!.indexOf("closed:")+1})).toBeNull();
        const entry = options.propertyBindingEntries?.find(entry=>entry.elementId===child.id&&entry.parameterKey==="closed");
        const forged = key.selector.sourceKind==="binding"
          ? {...key.selector,elementId:child.id,bindingId:entry!.bindingId!}
          : {...key.selector,elementId:child.id};
        if (key.selector.sourceKind==="binding") expect(forged.bindingId).not.toBe(key.selector.bindingId);
        expect(isCurrentDrawablePropertyInspectionSelector(doc,forged)).toBe(false);
        const evaluate=async(selector:typeof key.selector)=>{
          const opts={...options,inspectionSelector:selector};
          return rust ? rust.evaluate(fixture.elements,opts) : evaluateElementsReferencePayload(fixture.elements,opts);
        };
        const positive=await evaluate(key.selector);
        expect(positive.computedGeometry.some(row=>row.elementId===key.selector.elementId)).toBe(true);
        expect(positive.inspectionResult).toMatchObject({status:"ok",ownerRoot:{kind:"boolean",value:expression!=="false"}});
        const result=await evaluate(forged);
        expect(result.computedGeometry.some(row=>row.elementId===child.id)).toBe(true);
        expect(result.inspectionResult?.status).not.toBe("ok");
      }
    } finally { await rust?.dispose(); }
  });

});
