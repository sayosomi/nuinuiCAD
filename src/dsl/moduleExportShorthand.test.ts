import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { parsePdf } from "../../test/pdfArtifactInspector";
import { RustEvaluationProcess } from "../node/rustEvaluationProcess";
import { prepareRustEvaluation, evaluatePreparedRust, type RustEvaluationTransport } from "../geometry/rustEvaluationRunner";
import { evaluateElementsReference } from "../geometry/evaluationEngine";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { buildOutputPlan } from "../output/outputCore";
import { compileDslDocument, createModuleRuntimeContext } from "@nuinuicad/nui-language";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost
} from "@nuinuicad/nui-language/workspace";
import { describe, expect, inject, it } from "vitest";
import { compileFormalOutputFor, compileFreshCanonicalText, isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { planDslRenameEditsResult, queryDslDefinition, queryDslReferences } from "@nuinuicad/nui-language";

const contextFor = (source: string) => {
  const compiled = compileFreshCanonicalText(source, true).currentCompiled;
  expect(compiled.diagnostics).toEqual([]);
  const sourceRevision = compiled.spans.sourceMap.sourceRevision;
  return { source: { normalizedSource: source, sourceRevision }, semantic: { compiled, sourceRevision } };
};

const source = [
  "nui 1",
  "module Palette() {",
  "  const Bright: number = 20",
  "  point Local = coordinate(x: Bright, y: 0)",
  "  export { Bright, Local: Local } // keep",
  "}",
  "instance Use = Palette()",
  "point Read = coordinate(x: Use.Bright, y: 0)"
].join("\n");

describe("#2393 ordinary local shorthand roles", () => {
  const backing = source.indexOf("Bright: number");
  const slot = source.indexOf("Bright, Local");
  const localReference = source.indexOf("x: Bright") + "x: ".length;
  const use = source.indexOf("Use.Bright") + "Use.".length;
  const range = (from: number) => ({ from, to: from + "Bright".length });
  it("selects the backing from the shared token and the slot from an external member", () => {
    const context = contextFor(source);
    for (const position of [slot, slot + 1, slot + "Bright".length]) {
      expect(queryDslDefinition({ ...context, position })).toMatchObject({
        referenceRange: range(slot), declarationRange: range(backing)
      });
    }
    expect(queryDslDefinition({ ...context, position: use + 1 })).toMatchObject({
      referenceRange: range(use), declarationRange: range(slot)
    });
    expect(queryDslReferences({ ...context, position: backing + 1 })?.referenceRanges)
      .toEqual([range(localReference), range(slot)]);
    expect(queryDslReferences({ ...context, position: use + 1 })?.referenceRanges)
      .toEqual([range(use)]);
  });

  it.each([
    ["public", use + 1, "Light", [[slot, "Light: Bright"], [use, "Light"]] as const],
    ["backing", slot + 1, "Value", [[backing, "Value"], [localReference, "Value"], [slot, "Bright: Value"]] as const]
  ] as const)("renames only the selected %s identity", (_role, position, name, expected) => {
    const context = contextFor(source);
    const result = planDslRenameEditsResult(context, position, name);
    if (result.status !== "ok") throw new Error(JSON.stringify(result));
    expect(result.plan.edits).toEqual(expected.map(([from, newText]) => ({ ...range(from), expectedText: "Bright", newText })));
    const edited = [...result.plan.edits].reverse().reduce((text, edit) =>
      text.slice(0, edit.from) + edit.newText + text.slice(edit.to), source);
    const updated = contextFor(edited);
    const member = name === "Light" ? "Light" : "Bright";
    const internal = name === "Value" ? "Value" : "Bright";
    const useStart = edited.indexOf("Use." + member) + "Use.".length;
    const slotStart = edited.indexOf("export { ") + "export { ".length;
    const backingStart = edited.indexOf("const " + internal) + "const ".length;
    const rhs = slotStart + member.length + ": ".length;
    expect(queryDslDefinition({ ...updated, position: useStart + 1 })?.declarationRange)
      .toEqual({ from: slotStart, to: slotStart + member.length });
    expect(queryDslDefinition({ ...updated, position: rhs + 1 })?.declarationRange)
      .toEqual({ from: backingStart, to: backingStart + internal.length });
    expect(edited).toContain("// keep");
  });
});

it("#2393 renames a Layer's backing through shorthand, preserving an equal ordinary name and the exported Layer", () => {
  const text = [
    "nui 1", "module Piece() {", "  layer Outline",
    "  line Outline = segment(start: (0,0), end: (20,0))",
    "  line Stitch in Outline = segment(start: (0,5), end: (20,5))",
    "  export { Outline, layer Outline } // keep", "}",
    "namespace Placed {", "  instance A = Piece()", "}",
    "const Ordinary: number = Placed::A.Outline#length",
    "group PlacedGeometry=Placed::*", "layout L {", "  place PlacedGeometry(at:(0,0))", "}",
    "svg SA(layout:L,layers:[Placed::A.Outline],margin:0)"
  ].join("\n");
  const context = contextFor(text);
  const origin = text.indexOf("layer Outline") + "layer ".length;
  const use = text.indexOf("in Outline") + "in ".length;
  const shared = text.lastIndexOf("layer Outline") + "layer ".length;
  const range = (from: number) => ({ from, to: from + "Outline".length });
  expect(queryDslDefinition({ ...context, position: shared + 1 })).toMatchObject({
    referenceRange: range(shared), declarationRange: range(origin)
  });
  const result = planDslRenameEditsResult(context, shared + 1, "Ink");
  if (result.status !== "ok") throw new Error(JSON.stringify(result));
  expect(result.plan.edits).toEqual([
    { ...range(origin), expectedText: "Outline", newText: "Ink" },
    { ...range(use), expectedText: "Outline", newText: "Ink" },
    { ...range(shared), expectedText: "Outline", newText: "Outline: layer Ink" }
  ]);
});

it.each([false, true].flatMap(imported => (["shorthand", "explicit", "alias", "renamed"] as const)
  .map(form => ({ imported, form }))))("#2393 exact actual outputs ($form, imported=$imported)", async ({ imported, form }) => {
  const table = form === "explicit" ? "Outline: Outline, Bright: Bright, layer Outline: layer Outline"
    : form === "alias" ? "Outline, Bright: Bright, layer Ink: layer Outline"
    : imported ? "layer Outline, Outline, Bright" : "Outline, Bright, layer Outline";
  const originalDefinition = [
    "module Piece() {", "  layer Outline", "  layer Draft",
    "  style Thread {", "    color: #0f4f81,", "  }",
    "  const Bright: number = 7",
    "  line Outline = segment(start:(0,0), end:(20,0))",
    "  line Stitch[Thread] in Outline = segment(start:(0,5), end:(20,5))",
    "  line Helper in Draft = segment(start:(0,400), end:(20,400))",
    `  export { ${table} }`, "}"
  ].join("\n");
  let definition = originalDefinition;
  if (form === "renamed") {
    const renameSource = "nui 1\n" + originalDefinition;
    const caret = renameSource.lastIndexOf("layer Outline") + "layer ".length + 1;
    const result = planDslRenameEditsResult(contextFor(renameSource), caret, "Sewn");
    if (result.status !== "ok") throw new Error(JSON.stringify(result));
    definition = [...result.plan.edits].reverse().reduce((value, edit) =>
      value.slice(0, edit.from) + edit.newText + value.slice(edit.to), renameSource).slice("nui 1\n".length);
    expect(definition).toContain("layer Outline: layer Sewn");
  }
  const callee = imported ? "p::Piece()" : "Piece()";
  const publicLayer = form === "alias" ? "Ink" : "Outline";
  const selectors = [`Left::A.${publicLayer}`, `Right::B.${publicLayer}`, `Left::A.${publicLayer}, Right::B.${publicLayer}`];
  const text = [
    "nui 1", imported ? 'import "./piece.nui" as p' : definition,
    "namespace Left {", "  instance A = " + callee, "}",
    "namespace Right {", "  instance B = " + callee, "}",
    "point Probe = coordinate(x: Left::A.Outline#length, y: Right::B.Bright)",
    "group LeftGeometry=Left::*", "group RightGeometry=Right::*", "layout L {", "  place LeftGeometry(at:(10,10))", "  place RightGeometry(at:(260,40))", "}",
    ...selectors.map((s, i) => `svg SVG${i}(layout:L,layers:[${s}],margin:0)`),
    ...selectors.map((s, i) => `print PDF${i}(layout:L,layers:[${s}],paper:a4,orientation:portrait,overlap:10)`)
  ].join("\n");
  const libraryId = documentIdFromHost("file:///2393/piece.nui");
  const compile = async () => {
    if (!imported) return compileFreshCanonicalText(text, true).currentCompiled;
    const documentId = documentIdFromHost("file:///2393/main.nui");
    const graph = await buildMultiDocumentImportGraph({
      root: { kind: "root-current", documentId, normalizedSource: text, sourceRevision: 1 },
      stagedAuthoredEndpoint: true, declarationContributors: [moduleDeclarationContributor],
      loader: { async loadSavedDependency() { return { status: "loaded", snapshot: {
        kind: "dependency-saved", documentId: libraryId, normalizedSource: "nui 1\nexport " + definition,
        savedSourceFingerprint: savedSourceFingerprintFromHost("2393-piece-v1")
      } }; } }
    });
    const artifact = graph.nodes.get(documentId)!.artifact;
    const context = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }));
    return compileDslDocument(text, {
      preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex,
      sourceRevision: 1, moduleRuntimeContext: context, stagedRootScalarReferenceRoles: true
    });
  };
  const compiled = await compile();
  expect(compiled.diagnostics).toEqual([]);
  const doc = compileFormalOutputFor(compiled);
  if (!isLastGoodDslDocument(doc)) throw new Error("Expected formal output");
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary) || (statSync(binary).mode & 0o111) === 0) {
    throw new Error("Expected the provisioned persistent Rust evaluator");
  }
  const path = mkdtempSync(join(tmpdir(), "nui-2393-output-"));
  const rust = new RustEvaluationProcess(binary);
  const points = [[10, 15, 30, 15], [260, 45, 280, 45]];
  const compare = (actual: number[], expected: number[]) => {
    expect(actual).toHaveLength(expected.length);
    for (const [i, value] of actual.entries()) expect(Math.abs(value - expected[i]!)).toBeLessThan(0.001);
  };
  try {
    const { elements, svgOutputs, printOutputs, evaluationLimitIndex } = doc.document;
    const options = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex });
    const prepared = prepareRustEvaluation(elements, options);
    expect(prepared.rustEligible).toBe(true);
    const send = rust.request.bind(rust) as RustEvaluationTransport;
    const reference = evaluateElementsReference(elements, options);
    const native = await evaluatePreparedRust(prepared, send);
    const probe = elements.find(element => element.name === "Probe")!;
    for (const evaluation of [reference, native]) {
      expect(evaluation.errors).toEqual([]);
      expect(evaluation.computedGeometry.get(probe.id)).toMatchObject({ kind: "point", x: 20, y: 7 });
      for (const [i, selection] of [[0], [1], [0, 1]].entries()) {
        for (const output of [svgOutputs[i]!, printOutputs[i]!]) {
          const plan = buildOutputPlan({ compiledDocument: doc, output, evaluation });
          expect(plan.drawables).toMatchObject(selection.map(index => {
            const [a, b, c, d] = points[index]!;
            return { kind: "line", name: "Stitch", start: { x: a, y: b }, end: { x: c, y: d } };
          }));
        }
      }
    }
    for (const [i, selection] of [[0], [1], [0, 1]].entries()) {
      const svg = buildOutputPlan({ compiledDocument: doc, output: svgOutputs[i]!, evaluation: native });
      const pdf = buildOutputPlan({ compiledDocument: doc, output: printOutputs[i]!, evaluation: native });
      const svgPath = join(path, `${i}.svg`);
      const pdfPath = join(path, `${i}.pdf`);
      expect(await rust.exportOutput({ path: svgPath, payload: svg.rustPayload })).toEqual({ exported: true });
      expect(await rust.exportOutput({ path: pdfPath, payload: pdf.rustPayload })).toEqual({ exported: true });
      const root = new DOMParser().parseFromString(readFileSync(svgPath, "utf8"), "image/svg+xml").documentElement;
      expect([...root.children]).toHaveLength(selection.length);
      const width = (i === 2 ? 270 : 20) + 25.4 / 96;
      const height = (i === 2 ? 30 : 0) + 25.4 / 96;
      expect(root.getAttribute("width")).toMatch(/mm$/);
      expect(root.getAttribute("height")).toMatch(/mm$/);
      compare([parseFloat(root.getAttribute("width")!), parseFloat(root.getAttribute("height")!)], [width, height]);
      compare(root.getAttribute("viewBox")!.split(/\s+/).map(Number), [0, 0, width, height]);
      const half = 25.4 / 96 / 2;
      const minX = i === 1 ? 260 : 10;
      const maxY = i === 0 ? 15 : 45;
      for (const [j, child] of [...root.children].entries()) {
        const [a, b, c, d] = points[selection[j]!]!;
        expect(child.getAttribute("stroke")).toBe("#0f4f81");
        compare((child.getAttribute("d")!.match(/-?(?:\d*\.)?\d+/g) ?? []).map(Number),
          [a! - minX + half, maxY - b! + half, c! - minX + half, maxY - d! + half]);
      }
      const actual = parsePdf(readFileSync(pdfPath));
      expect(actual.pages).toHaveLength(i === 0 ? 1 : 2);
      for (const [page, content] of actual.pages.entries()) {
        const box = [0, 0, 595.276, 841.89];
        expect(content.box).toEqual(box);
        expect(content.ops.slice(0, 4).map(row => row.op)).toEqual(["q", "re", "W", "n"]);
        expect(content.ops[1]?.args).toEqual(box);
        let depth = 1;
        let move: number[] | undefined;
        let line: number[] | undefined;
        let stitch = false;
        const drawn: number[] = [];
        const visible: number[] = [];
        const x = page * 190 - 10;
        for (const { op, args } of content.ops.slice(4)) {
          if (op === "q") depth += 1;
          if (op === "Q") {
            depth -= 1;
            if (depth === 0) break; // print decorations are outside the drawable clip
            stitch = false;
          }
          if (op === "G") stitch = false;
          if (op === "RG") stitch = (args as number[]).every((v,k) => Math.abs(v - [15,79,129][k]! / 255) < 0.001);
          if (op === "m") { move = args as number[]; line = undefined; }
          if (op === "l") line = args as number[];
          if (op !== "S") continue;
          expect(stitch).toBe(true);
          expect(move).toBeDefined();
          expect(line).toBeDefined();
          const mm = 25.4 / 72;
          const actualPoints = [move![0]! * mm + x, move![1]! * mm - 10, line![0]! * mm + x, line![1]! * mm - 10];
          const edge = points.findIndex(p => Math.abs(p[0]! - actualPoints[0]!) < 0.001);
          expect(selection).toContain(edge);
          compare(actualPoints, points[edge]!);
          drawn.push(edge);
          if (points[edge]![0]! >= x && points[edge]![2]! <= x + 210) visible.push(edge);
        }
        expect(depth).toBe(0);
        expect(drawn).toEqual(selection);
        expect(visible).toEqual(selection.filter(edge => edge === page));
      }
    }
  } finally {
    rust.dispose();
    rmSync(path, { recursive: true, force: true });
  }
}, 30000);

it.each([
  ["A, A: A", "module-export-name-duplicate"],
  ["A, Other: A", "module-export-target-duplicate"],
  ["layer Ink, layer Ink: layer Ink", "module-export-name-duplicate"],
  ["layer Ink, layer Other: layer Ink", "module-export-target-duplicate"],
  ["Missing", "module-export-reference-unresolved"],
  ["layer default", "module-export-reference-unresolved"]
] as const)("#2393 rejects malformed or invalid shorthand table %s without partial publication", (table, code) => {
  const text = ["nui 1", "module M() {", "  layer Ink", "  point A = coordinate(x:1,y:2)",
    `  export { ${table} }`, "}", "instance Use = M()"].join("\n");
  const compiled = compileFreshCanonicalText(text, true).currentCompiled;
  expect(compiled.document).toBeNull();
  expect(compiled.diagnostics.map(diagnostic => diagnostic.code)).toContain(code);
  expect(compiled.moduleSemanticAnalysis?.definitions[0]?.sourceExportEntries ?? []).toEqual([]);
});

it.each([false, true])("#2393 backing F2 preserves the public collection member (explicit=%s)", explicit => {
  const text = [
    "nui 1", "module M() {", "  point A = coordinate(x: 2, y: 3)",
    "  const Samples: point[] = [A]", explicit ? "  export { Samples: Samples }" : "  export { Samples }",
    "}", "instance Use = M()", "const Count: number = Use.Samples.length"
  ].join("\n");
  const ctx = contextFor(text);
  const declaration = text.indexOf("Samples: point");
  const slot = text.indexOf("Samples", text.indexOf("export {"));
  const target = explicit ? slot + "Samples: ".length : slot;
  const use = text.indexOf("Use.Samples") + "Use.".length;
  const range = (from: number, name = "Samples") => ({ from, to: from + name.length });
  expect(queryDslDefinition({ ...ctx, position: target + 1 })?.declarationRange).toEqual(range(declaration));
  expect(queryDslDefinition({ ...ctx, position: use + 1 })?.declarationRange).toEqual(range(slot));
  const result = planDslRenameEditsResult(ctx, target + 1, "Moved");
  if (result.status !== "ok") throw new Error(JSON.stringify(result));
  expect(result.plan.edits).toEqual([
    { ...range(declaration), expectedText: "Samples", newText: "Moved" },
    { ...range(target), expectedText: "Samples", newText: explicit ? "Moved" : "Samples: Moved" }
  ]);
  const updated = [...result.plan.edits].reverse().reduce((value, edit) =>
    value.slice(0, edit.from) + edit.newText + value.slice(edit.to), text);
  const after = contextFor(updated);
  const afterDecl = updated.indexOf("Moved: point");
  const afterSlot = updated.indexOf("Samples: Moved");
  const afterTarget = afterSlot + "Samples: ".length;
  const afterUse = updated.indexOf("Use.Samples") + "Use.".length;
  expect(queryDslDefinition({ ...after, position: afterTarget + 1 })?.declarationRange).toEqual(range(afterDecl, "Moved"));
  expect(queryDslDefinition({ ...after, position: afterUse + 1 })?.declarationRange).toEqual(range(afterSlot));
});

describe("#2910 direct input shorthand keeps public and parameter identities separate", () => {
  const text = [
    "nui 1", "module Piece(base: point) {",
    "  point Tip = offset(from: base, dx: 10, dy: 5)",
    "  export { base, tip: Tip } // keep", "}",
    "point P = coordinate(x: 10, y: 20)",
    "instance A = Piece(base: P)",
    "point Read = offset(from: A.base, dx: 1, dy: 2)",
    "layout L {", "  place A(origin: A.base, at: (100, 110))", "}"
  ].join("\n");
  const parameter = text.indexOf("base: point");
  const useInBody = text.indexOf("from: base") + "from: ".length;
  const shared = text.indexOf("base, tip");
  const argument = text.indexOf("base: P");
  const external = text.indexOf("A.base") + "A.".length;
  const layout = text.lastIndexOf("A.base") + "A.".length;
  const span = (from: number) => ({ from, to: from + "base".length });

  it("resolves shared RHS to parameter and both caller reads to public slot", () => {
    const context = contextFor(text);
    expect(queryDslDefinition({ ...context, position: shared + 1 })?.declarationRange).toEqual(span(parameter));
    for (const position of [external, layout]) {
      expect(queryDslDefinition({ ...context, position: position + 1 })?.declarationRange).toEqual(span(shared));
    }
    expect(queryDslReferences({ ...context, position: parameter + 1 })?.referenceRanges).toEqual(
      [span(useInBody), span(shared), span(argument)]
    );
    expect(queryDslReferences({ ...context, position: external + 1 })?.referenceRanges).toEqual(
      [span(external), span(layout)]
    );
  });
  it.each([
    { role: "public", caret: external + 1, replacement: "origin",
      edits: [[shared, "origin: base"], [external, "origin"], [layout, "origin"]] },
    { role: "parameter", caret: parameter + 1, replacement: "anchor",
      edits: [[parameter, "anchor"], [useInBody, "anchor"], [shared, "base: anchor"], [argument, "anchor"]] }
  ] as const)("renames just the selected $role", ({ caret, replacement, edits }) => {
    const outcome = planDslRenameEditsResult(contextFor(text), caret, replacement);
    if (outcome.status !== "ok") throw Error(JSON.stringify(outcome));
    expect(outcome.plan.edits).toEqual(edits.map(([from, newText]) => ({ ...span(from), expectedText: "base", newText })));
    const changed = [...outcome.plan.edits].reverse().reduce((value, edit) => value.slice(0, edit.from) + edit.newText + value.slice(edit.to), text);
    const updated = contextFor(changed).semantic.compiled;
    expect(updated.document?.elements.some(element => element.name === "origin" || element.name === "base")).toBe(false);
    expect(updated.document?.layouts[0]?.placements[0]?.origin.kind).toBe("point");
    expect(changed).toContain("// keep");
  });
});

it.each(["number","boolean","string"])("#2910 primitive shorthand independent rename %s",type=>{
  const value=type==="number"?"3":type==="boolean"?"true":'"a"';
  const text=["nui 1","module M(input:"+type+") {","export {input}","}","instance A=M(input:"+value+")","const X:"+type+"=A.input"].join("\n");
  const parameter=text.indexOf("input:"+type),slot=text.indexOf("input}"),argument=text.indexOf("input:"+value),reference=text.indexOf("A.input")+2;
  const span=(from:number)=>({from,to:from+"input".length});
  const ctx=contextFor(text);
  expect(queryDslDefinition({...ctx,position:slot+1})?.declarationRange).toEqual(span(parameter));
  expect(queryDslDefinition({...ctx,position:reference+1})?.declarationRange).toEqual(span(slot));
  expect(queryDslReferences({...ctx,position:parameter+1})?.referenceRanges).toEqual([span(slot),span(argument)]);
  expect(queryDslReferences({...ctx,position:reference+1})?.referenceRanges).toEqual([span(reference)]);
  for(const [position,expected] of [[parameter+1,[[parameter,"changed"],[slot,"input: changed"],[argument,"changed"]]],
    [reference+1,[[slot,"changed: input"],[reference,"changed"]]]] as const){
    const result=planDslRenameEditsResult(ctx,position,"changed");
    if(result.status!=="ok")throw Error(JSON.stringify(result));
    expect(result.plan.edits).toEqual(expected.map(([from,newText])=>({...span(from),expectedText:"input",newText})));
  }
});

it.each(["Pair","number[]","point[]"].flatMap(type=>[false,true].map(shorthand=>({type,shorthand}))))(
  "#2910 aggregate local independent rename $type $shorthand",({type,shorthand})=>{
    const value=type==="Pair"?"Pair(value:3)":type==="number[]"?"[3]":"[P]";
    const publicName=shorthand?"input":"out";
    const suffix=type==="Pair"?".value":type==="number[]"?"[0]":"[0]#x";
    const text=["nui 1",...(type==="Pair"?["record Pair(value:number)"]:[]),
      "module M(input:"+type+") {","export {"+(shorthand?"input":"out:input")+"}","}",
      "point P=coordinate(x:3,y:4)","instance A=M(input:"+value+")",
      "point Read=coordinate(x:A."+publicName+suffix+",y:0)"].join("\n");
    const parameter=text.indexOf("input:"+type),exportStart=text.indexOf("export {")+"export {".length,
      backing=shorthand?exportStart:exportStart+"out:".length,argument=text.indexOf("input:"+value),read=text.indexOf("A."+publicName)+2;
    const ctx=contextFor(text);
    expect(queryDslDefinition({...ctx,position:read+1})?.declarationRange).toEqual({from:exportStart,to:exportStart+publicName.length});
    expect(queryDslDefinition({...ctx,position:backing+1})?.declarationRange).toEqual({from:parameter,to:parameter+5});
    for(const item of [{position:parameter+1,expected:[[parameter,5,"renamed"],[backing,5,shorthand?"input: renamed":"renamed"],[argument,5,"renamed"]]},
      {position:read+1,expected:[[exportStart,publicName.length,shorthand?"renamed: input":"renamed"],[read,publicName.length,"renamed"]]}] as const){
      const result=planDslRenameEditsResult(ctx,item.position,"renamed");
      if(result.status!=="ok")throw Error(JSON.stringify(result));
      expect(result.plan.edits).toEqual(item.expected.map(([from,length,newText])=>({from,to:from+length,expectedText:text.slice(from,from+length),newText})));
    }
  });
