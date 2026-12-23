import { expect, inject, it } from "vitest";
import { createRustStdioParityClient, fixtureFromSource, optionsFor } from "./evaluationParitySupport";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";

const fixture = (exposure: string) => [
  "nui 1",
  "module Piece(Length: number, Which: number) {",
  " namespace Shape {",
  "  line Seam = segment(start: (0, 0), end: (Length, 0))",
  "  move Seam(from: (0, 0), to: (6, 0))",
  " }",
  " extract Cut(source: Shape::Seam, parts: [piece: start..end])",
  " transformCopy Copy(startPoint: (0, 0), endPoint: (10, 0), parts: [edge: Shape::Seam])",
  " for i in range(min: 0, max: 2, step: 1) {",
  "  line Stitch = segment(start: (0, i), end: (Length + i, i))",
  " }",
  " point TipControl = offset(from: Shape::Seam#start, dx: 0, dy: 0)",
  " point OccurrenceControl = offset(from: Stitch[Which]#end, dx: 0, dy: 0)",
  " const CutControl: path = Cut.piece",
  " const CopyControl: path = Copy.edge",
  " const GenuineLength: number = Stitch[Which]#length",
  exposure, "}",
  "instance Short = Piece(Length: 10, Which: 1)",
  "instance Long = Piece(Length: 30, Which: 2)",
  "const shortCut: number = Short.CutMember#length",
  "const longCut: number = Long.CutMember#length",
  "const shortCopy: number = Short.CopyMember#length",
  "const longCopy: number = Long.CopyMember#length",
  "const shortStitch: number = Short.GenuineLength",
  "const longStitch: number = Long.GenuineLength",
  "point ShortTip = offset(from: Short.Tip, dx: 0, dy: 0)",
  "point LongTip = offset(from: Long.Tip, dx: 0, dy: 0)",
  "point ShortEnd = offset(from: Short.End, dx: 0, dy: 0)",
  "point LongEnd = offset(from: Long.End, dx: 0, dy: 0)"
].join("\n");

it.each([
  ["ordinary operands and typed aliases", " export { Whole: Shape::Seam, CutMember: CutControl, CopyMember: CopyControl, Tip: TipControl, End: OccurrenceControl, GenuineLength }"],
  ["direct read-only export operands", " export { Whole: Shape::Seam, CutMember: Cut.piece, CopyMember: Copy.edge, Tip: Shape::Seam#start, End: Stitch[Which]#end, GenuineLength }"]
] as const)("evaluates %s with true stage and per-instance occurrence", async (mode, exposure) => {
  const current = fixtureFromSource(fixture(exposure), true);
  const compiled = current.compiled?.currentCompiled;
  expect(compiled?.diagnostics.filter(item => item.severity === "error")).toEqual([]);
  const exports = compiled?.moduleSemanticAnalysis?.definitions.find(item => item.name === "Piece")?.exports;
  expect(exports?.filter(item=>item.kind==="geometry").map(item=>[item.name,item.interfaceType]).sort()).toEqual([
    ["CopyMember","path"],["CutMember","path"],["End","point"],["Tip","point"],["Whole","line"]
  ]);
  if (mode === "direct read-only export operands") {
    const tip = exports?.find(item=>item.name==="Tip");
    expect(tip).toMatchObject({category:null, backingTarget:{kind:"sourceGeometry", pointKey:"start", stagePath:["$prefix:4"]}});
    const end = exports?.find(item=>item.name==="End");
    expect(end).toMatchObject({category:null, backingTarget:{kind:"forGroupOccurrence", pointKey:"end",
      index:{references:[{target:{kind:"parameter",parameterIndex:1}}]}}});
    expect(current.elements.some(item=>["Tip","End","CutMember","CopyMember"].includes(item.name??""))).toBe(false);
  }
  const options = optionsFor(current);
  const client = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: inject("rustStdioParityBinaryPath") });
  try {
    const payloads = [evaluateElementsReferencePayload(current.elements, options), await client.evaluate(current.elements, options)];
    for (const payload of payloads) {
      const evaluated = evaluationPayloadToResult(payload);
      expect(evaluated.errors).toEqual([]);
      expect(evaluated.geometryValueErrors).toEqual([]);
      const points = [["ShortTip", 6, 0], ["LongTip", 6, 0], ["ShortEnd", 11, 1], ["LongEnd", 32, 2]] as const;
      for (const [name, x, y] of points) {
        const element = current.elements.find(item=>item.name===name);
        expect(element, name).toBeDefined();
        expect(evaluated.computedGeometry.get(element!.id), name).toMatchObject({kind:"point",x,y});
      }
      for (const [name, value] of [["shortCut",10],["longCut",30],["shortCopy",10],["longCopy",30],["shortStitch",11],["longStitch",32]] as const) {
        const bindings = current.compiled?.doc.bindingAnalysis?.catalog.bindings;
        const binding = bindings?.find(item=>item.name===name);
        expect(binding,name).toBeDefined();
        expect(evaluated.computedScalarBindings?.get(binding!.id),name).toMatchObject({status:"ok",value:{kind:"number",value}});
      }
    }
  } finally {
    await client.dispose();
  }
});

it("reads the same exact operands through a saved import", async () => {
  const { compileDslDocument, createModuleRuntimeContext } = await import("@nuinuicad/nui-language");
  const { isLastGoodDslDocument } = await import("@nuinuicad/nui-language/document");
  const { buildMultiDocumentImportGraph, analyzeMultiDocumentModuleSemantics, documentIdFromHost,
    buildMultiDocumentSemanticOccurrenceIndex, moduleDeclarationContributor, projectMultiDocumentModuleSemanticDocumentView,
    queryMultiDocumentDefinition, savedSourceFingerprintFromHost } = await import("@nuinuicad/nui-language/workspace");
  const { buildEvaluationOptions } = await import("../src/geometry/productionEvaluationContext");
  const source = fixture(" export { Whole: Shape::Seam, CutMember: Cut.piece, CopyMember: Copy.edge, Tip: Shape::Seam#start, End: Stitch[Which]#end, GenuineLength }");
  const split = source.indexOf("instance Short");
  const library = source.slice(0, split).replace("module Piece", "module PieceSource")
    .split("\n").filter(line => !/^ (point (TipControl|OccurrenceControl) |const (CutControl|CopyControl):)/.test(line)).join("\n") + [
    "export module Piece(Length: number, Which: number) {",
    " instance Inner = PieceSource(Length: Length, Which: Which)",
    " const GenuineLength: number = Inner.GenuineLength",
    " export { Whole: Inner.Whole, CutMember: Inner.CutMember, CopyMember: Inner.CopyMember, Tip: Inner.Tip, End: Inner.End, GenuineLength }",
    "}",
    "export module Reader(Input: line) {",
    " export { Started: Input#start, Finished: Input#end }",
    "}", ""
  ].join("\n");
  const text = 'nui 1\nimport "./piece.nui" as Library\n' + source.slice(split).replaceAll("= Piece(", "= Library::Piece(") + [
    "", "instance ReaderShort = Library::Reader(Input: Short.Whole)", "instance ReaderLong = Library::Reader(Input: Long.Whole)",
    "point ReaderStart = offset(from: ReaderShort.Started, dx: 0, dy: 0)",
    "point ReaderEnd = offset(from: ReaderLong.Finished, dx: 0, dy: 0)"
  ].join("\n");
  const rootId = documentIdFromHost("file:///fixture/main.nui");
  const savedId = documentIdFromHost("file:///fixture/piece.nui");
  const graph = await buildMultiDocumentImportGraph({
    root: { kind: "root-current", documentId: rootId, normalizedSource: text, sourceRevision: 1 },
    declarationContributors: [moduleDeclarationContributor],
    loader: { async loadSavedDependency(importer, path) {
      return importer === rootId && path === "./piece.nui"
        ? { status: "loaded", snapshot: { kind: "dependency-saved", documentId: savedId, normalizedSource: library,
          savedSourceFingerprint: savedSourceFingerprintFromHost("sha256:fixture-2616") } }
        : { status: "failed", reason: "missing" };
    } }
  });
  expect(graph.valid).toBe(true);
  const artifact = graph.nodes.get(rootId)!.artifact;
  const analysis = analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true });
  const compiled = compileDslDocument(text, {
    preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex, sourceRevision: 1,
    stagedRootScalarReferenceRoles: true, moduleRuntimeContext: createModuleRuntimeContext(graph, analysis)
  });
  expect(compiled.diagnostics.filter(item=>item.severity==="error")).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("Expected exact saved graph");
  const view = projectMultiDocumentModuleSemanticDocumentView({ source: graph.rootSource, compiled });
  const index = buildMultiDocumentSemanticOccurrenceIndex({ graph, documentViews: [view] });
  const selected = queryMultiDocumentDefinition({ index, documentId: rootId, position: text.indexOf("Short.Tip") + "Short.".length + 1 });
  const exportedName = library.lastIndexOf("Tip:");
  expect(selected?.target).toMatchObject({ source:{documentId:savedId},range:{from:exportedName,to:exportedName+3} });
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  const elements = compiled.document.elements;
  const client = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: inject("rustStdioParityBinaryPath") });
  try {
    for (const payload of [evaluateElementsReferencePayload(elements,options),await client.evaluate(elements,options)]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      const point = (name: string) => result.computedGeometry.get(elements.find(item=>item.name===name)!.id);
      expect(point("ShortTip")).toMatchObject({kind:"point",x:6,y:0});
      expect(point("LongTip")).toMatchObject({kind:"point",x:6,y:0});
      expect(point("ShortEnd")).toMatchObject({kind:"point",x:11,y:1});
      expect(point("LongEnd")).toMatchObject({kind:"point",x:32,y:2});
      expect(point("ReaderStart")).toMatchObject({kind:"point",x:6,y:0});
      expect(point("ReaderEnd")).toMatchObject({kind:"point",x:36,y:0});
    }
  } finally {
    await client.dispose();
  }
});

it("re-exports the canonical public member of a nested instance as its original strict line type", async () => {
  const loaded = fixtureFromSource([
    "nui 1", "module Child(N: number) {",
    " line Wire = segment(start: (0, 0), end: (N, 0))",
    " export { Wire }", "}",
    "module Wrapper(N: number) {",
    " instance Member = Child(N: N)",
    " export { Edge: Member.Wire }", "}",
    "module Consumes(trace: line) {",
    " point Tip = offset(from: trace#end, dx: 0, dy: 0)", " export { Tip }", "}",
    "instance Short = Wrapper(N: 10)", "instance Long = Wrapper(N: 30)",
    "instance Small = Consumes(trace: Short.Edge)", "instance Large = Consumes(trace: Long.Edge)",
    "point P = offset(from: Small.Tip, dx: 1, dy: 2)", "point Q = offset(from: Large.Tip, dx: 1, dy: 2)"
  ].join("\n"),true);
  const client = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: inject("rustStdioParityBinaryPath") });
  try {
    const options = optionsFor(loaded);
    for (const payload of [evaluateElementsReferencePayload(loaded.elements,options),await client.evaluate(loaded.elements,options)]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      const point = (name: string) => result.computedGeometry.get(loaded.elements.find(item=>item.name===name)!.id);
      expect(point("P")).toMatchObject({kind:"point",x:11,y:2});
      expect(point("Q")).toMatchObject({kind:"point",x:31,y:2});
    }
  } finally {
    await client.dispose();
  }
});

it("evaluates ordinary typed array selections at their producing instance, never a default item", async () => {
  const compiled = fixtureFromSource([
    "nui 1", "module Sample(N: number, I: number) {",
    " point P = coordinate(x: N, y: 1)", " point Q = coordinate(x: N+1, y: 2)",
    " const Items: point[] = [P, Q]", " export { Out: Items[I] }", "}",
    "instance First = Sample(N: 10, I: 0)", "instance Second = Sample(N: 30, I: 1)", "instance Invalid = Sample(N: 99, I: 99)",
    "point A = offset(from: First.Out, dx: 0, dy: 0)", "point B = offset(from: Second.Out, dx: 0, dy: 0)",
    "point C = offset(from: Invalid.Out, dx: 0, dy: 0)"
  ].join("\n"),true);
  const client = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: inject("rustStdioParityBinaryPath") });
  try {
    const options = optionsFor(compiled);
    for (const payload of [evaluateElementsReferencePayload(compiled.elements,options),await client.evaluate(compiled.elements,options)]) {
      const result = evaluationPayloadToResult(payload);
      const point = (name: string) => result.computedGeometry.get(compiled.elements.find(item=>item.name===name)!.id);
      expect(point("A")).toMatchObject({kind:"point",x:10,y:1});
      expect(point("B")).toMatchObject({kind:"point",x:31,y:2});
      expect(point("C")).toBeUndefined();
      expect((result.geometryValueErrors?.length ?? 0) + result.errors.length).toBeGreaterThan(0);
    }
  } finally {
    await client.dispose();
  }
});

it("keeps the source definition of the export name separate from the generated RHS", async () => {
  const { compileDslDocument, queryDslDefinition } = await import("@nuinuicad/nui-language");
  const source = fixture(" export { Whole: Shape::Seam, CutMember: Cut.piece, CopyMember: Copy.edge, Tip: Shape::Seam#start, End: Stitch[Which]#end, GenuineLength }");
  const compiled = compileDslDocument(source,{stagedRootScalarReferenceRoles:true,sourceRevision:7});
  const definitionFor = (index: number) => queryDslDefinition({
    source:{normalizedSource:source,sourceRevision:7},semantic:{compiled,sourceRevision:7},position:index
  });
  const outside = definitionFor(source.indexOf("Short.CutMember")+"Short.".length+1);
  const lhs = source.indexOf("CutMember:");
  expect(outside?.declarationRange).toEqual({from:lhs,to:lhs+"CutMember".length});
  const rhs = source.indexOf("Cut.piece",lhs)+"Cut.".length;
  const member = source.indexOf("piece: start");
  expect(definitionFor(rhs+1)?.declarationRange).toEqual({from:member,to:member+"piece".length});
});

it.each([
  ["G", "module-export-reference-ineligible"],
  ["L#length", "module-export-target-invalid"],
  ["L + L", "module-export-target-invalid"],
  ["segment(start: (0, 0), end: (10, 0))", "module-export-target-invalid"],
  ["Unknown", "module-export-reference-unresolved"],
  ["E.Missing", "module-export-reference-ineligible"],
  ["Preview#start", "module-export-reference-ineligible"],
  ["Inner.Hidden", "module-export-reference-ineligible"],
  ["Points", "module-export-reference-ineligible"]
] as const)("does not publish the unproved direct geometry operand %s", async (operand,code) => {
  const { compileDslDocument } = await import("@nuinuicad/nui-language");
  const compiled = compileDslDocument([
    "nui 1", "module Child() {", " point Hidden = coordinate(x: 2, y: 3)", "}", "module Example() {",
    " instance Inner = Child()", " namespace G {", "  point Anchor = coordinate(x: 1, y: 1)", " }",
    " point P = coordinate(x: 0, y: 0)", " line L = segment(start: P, end: (10, 0))",
    " extract E(source: L, parts: [Good: start..end])", " const Points: point[] = [P]",
    " line Preview = mirrorCopy(axis1: (0, 0), axis2: (0, 10), baseLines: [L])",
    " export { Bad: "+operand+" }", "}"
  ].join("\n"),{stagedRootScalarReferenceRoles:true});
  if (operand === "Points") {
    // A bare typed collection export is still legal; it must not be
    // reclassified as a new direct geometry operand.
    expect(compiled.moduleSemanticAnalysis?.definitions.find(item=>item.name==="Example")?.exports.find(item=>item.name==="Bad")?.kind).toBe("collection");
  } else {
    expect(compiled.diagnostics.some(item=>item.code===code)).toBe(true);
  }
  expect(compiled.moduleSemanticAnalysis?.definitions.find(item=>item.name==="Example")?.exports.some(item=>item.name==="Bad" && item.kind==="geometry") ?? false).toBe(false);
});

it("keeps a flow-through path read-only and refuses narrowing it to a line", async () => {
  const { compileDslDocument } = await import("@nuinuicad/nui-language");
  const source = [
    "nui 1","module Cut() {"," line L = segment(start: (0, 0), end: (10, 0))",
    " extract E(source: L, parts: [part: start..end])"," export { Read: E.part }","}",
    "module Exact(piece: line) {", " point Tip = offset(from: piece#end, dx: 0, dy: 0)", "}","instance A = Cut()"
  ].join("\n");
  for (const [use, expected] of [
    ["move A.Read(from: (0, 0), to: (1, 0))", /transformation-target/],
    ["line L = segment(start: (0, -10), end: (10, 10))\nedge [A.Read#end, L#start](index: 0)", /transformation-target/],
    ["instance Rejected = Exact(piece: A.Read)", /geometry-type-mismatch/]
  ] as const) {
    const compiled = compileDslDocument(source+"\n"+use,{stagedRootScalarReferenceRoles:true});
    expect(compiled.diagnostics.some(item=>item.severity==="error" && expected.test(item.code ?? "")),use).toBe(true);
  }
});

it("keeps selected generated lines exact for strict line consumers and supports constant index expressions", async () => {
  const loaded = fixtureFromSource([
    "nui 1", "module Selected(N: number, I: number) {",
    " for i in range(min: 0, max: 2, step: 1) {",
    "  line L = segment(start: (0, i), end: (N + i, i))", " }",
    " export { Dynamic: L[I], Fixed: L[1 + 1] }", "}",
    "module Consumer(Input: line) {", " point Endpoint = offset(from: Input#end, dx: 0, dy: 0)", " export { Endpoint }", "}",
    "instance A = Selected(N: 10, I: 1)", "instance B = Selected(N: 30, I: 0)",
    "instance D1 = Consumer(Input: A.Dynamic)", "instance D2 = Consumer(Input: B.Dynamic)",
    "instance F1 = Consumer(Input: A.Fixed)", "instance F2 = Consumer(Input: B.Fixed)",
    "point ADynamic = offset(from: D1.Endpoint, dx: 0, dy: 0)", "point BDynamic = offset(from: D2.Endpoint, dx: 0, dy: 0)",
    "point AFixed = offset(from: F1.Endpoint, dx: 0, dy: 0)", "point BFixed = offset(from: F2.Endpoint, dx: 0, dy: 0)"
  ].join("\n"),true);
  const client = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: inject("rustStdioParityBinaryPath") });
  try {
    const options = optionsFor(loaded);
    for (const payload of [evaluateElementsReferencePayload(loaded.elements,options),await client.evaluate(loaded.elements,options)]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      const point = (name: string) => result.computedGeometry.get(loaded.elements.find(item=>item.name===name)!.id);
      expect(point("ADynamic")).toMatchObject({kind:"point",x:11,y:1});
      expect(point("BDynamic")).toMatchObject({kind:"point",x:30,y:0});
      expect(point("AFixed")).toMatchObject({kind:"point",x:12,y:2});
      expect(point("BFixed")).toMatchObject({kind:"point",x:32,y:2});
    }
  } finally {
    await client.dispose();
  }
});

const mixedTableFixture = (table: string, external = false) => [
  "nui 1", (external ? "export " : "") + "module Piece() {",
  " layer Visible", " point P = coordinate(x: 2, y: 3)",
  " line L = segment(start: P, end: (10, 0))",
  " extract E(source: L, parts: [Part: start..end])",
  " export { " + table + " }", "}"
].join("\n");

it.each([
  ["Good: L#start, layer Ribbon: layer Visible, Bad: Missing", "Missing", "module-export-reference-unresolved"],
  ["Good: P, layer Ribbon: layer Visible, Bad: E.Missing", "E.Missing", "module-export-reference-ineligible"],
  ["Good: L#start, Other: L#start", "L#start", "module-export-target-duplicate"]
] as const)("keeps the entire callable table unpublished when %s is rejected", async (table, token, code) => {
  const { compileDslDocument, queryDslDefinition } = await import("@nuinuicad/nui-language");
  const source = mixedTableFixture(table) + "\ninstance Made = Piece()\npoint Use = offset(from: Made.Good, dx: 0, dy: 0)";
  const compiled = compileDslDocument(source,{stagedRootScalarReferenceRoles:true,sourceRevision:1});
  const from = source.lastIndexOf(token);
  expect(compiled.diagnostics.find(row => row.code === code)?.physicalSpan?.segments).toEqual([{from,to:from+token.length}]);
  const definition = compiled.moduleSemanticAnalysis?.definitions.find(row => row.name === "Piece");
  expect(definition?.exports).toEqual([]);
  expect(definition?.sourceExportEntries).toEqual([]);
  expect(compiled.diagnostics.some(row => row.code === "module-undefined-export")).toBe(true);
  expect(queryDslDefinition({ source:{normalizedSource:source,sourceRevision:1},semantic:{compiled,sourceRevision:1},
    position:source.indexOf("Made.Good")+"Made.".length+1 })).toBeNull();
});

it.each([
  ["Good: L#start, Bad: Missing", "Missing"],
  ["Good: P, Bad: E.Missing", "E.Missing"]
] as const)("does not expose the healthy row through saved graph queries or consumers when %s is rejected", async (table, token) => {
  const { compileDslDocument, createModuleRuntimeContext } = await import("@nuinuicad/nui-language");
  const { buildMultiDocumentImportGraph, analyzeMultiDocumentModuleSemantics, documentIdFromHost,
    buildMultiDocumentSemanticOccurrenceIndex, moduleDeclarationContributor, projectMultiDocumentModuleSemanticDocumentView,
    queryMultiDocumentDefinition, savedSourceFingerprintFromHost } = await import("@nuinuicad/nui-language/workspace");
  const sourceRevision = 1;
  const library = mixedTableFixture(table,true);
  const text = 'nui 1\nimport "./piece.nui" as Library\ninstance Made = Library::Piece()\npoint Use = offset(from: Made.Good, dx: 0, dy: 0)';
  const rootId = documentIdFromHost("file:///fixture/main.nui");
  const savedId = documentIdFromHost("file:///fixture/piece.nui");
  const graph = await buildMultiDocumentImportGraph({
    root: { kind:"root-current",documentId:rootId,normalizedSource:text,sourceRevision },
    declarationContributors: [moduleDeclarationContributor],
    loader: { async loadSavedDependency() {
      return { status:"loaded", snapshot:{kind:"dependency-saved",documentId:savedId,normalizedSource:library,
        savedSourceFingerprint:savedSourceFingerprintFromHost("sha256:fixture-2616-invalid")} };
    } }
  });
  expect(graph.valid).toBe(true);
  const analysis = analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true});
  const from = library.lastIndexOf(token);
  expect(analysis.valid).toBe(false);
  expect(analysis.diagnostics.some(row=>row.location.source.documentId===savedId &&
    row.location.range.from===from && row.location.range.to===from+token.length),JSON.stringify(analysis.diagnostics)).toBe(true);
  const definition = analysis.analysesByDocument.get(savedId)?.definitions.find(row=>row.name==="Piece");
  expect(definition?.exports).toEqual([]);
  expect(definition?.sourceExportEntries).toEqual([]);
  const artifact = graph.nodes.get(rootId)!.artifact;
  const compiled = compileDslDocument(text,{
    preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision,
    stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analysis)
  });
  expect(compiled.document).toBeNull();
  const view = projectMultiDocumentModuleSemanticDocumentView({source:graph.rootSource,compiled});
  const index = buildMultiDocumentSemanticOccurrenceIndex({graph,documentViews:[view]});
  expect(queryMultiDocumentDefinition({index,documentId:rootId,position:text.indexOf("Made.Good")+"Made.".length+1})).toBeNull();
});

it("exports different endpoints of one typed parameter with the ordinary per-instance read", async () => {
  const { queryDslDefinition } = await import("@nuinuicad/nui-language");
  const source = [
    "nui 1","module Reads(Input: line) {",
    " point StartRead = offset(from: Input#start, dx: 0, dy: 0)",
    " point EndRead = offset(from: Input#end, dx: 0, dy: 0)",
    " export { Start: Input#start, End: Input#end, StartRead, EndRead }","}",
    "line A = segment(start: (3, 4), end: (15, 6))",
    "line B = segment(start: (20, 8), end: (37, 9))",
    "instance X = Reads(Input: A)","instance Y = Reads(Input: B)",
    ...["X","Y"].flatMap(instance=>["Start","End","StartRead","EndRead"].map(name=>
      "point "+instance+name+" = offset(from: "+instance+"."+name+", dx: 0, dy: 0)"))
  ].join("\n");
  const current = fixtureFromSource(source,true);
  const compiled = current.compiled!.currentCompiled;
  expect(compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  const definition = compiled.moduleSemanticAnalysis?.definitions.find(row=>row.name==="Reads");
  expect(definition?.exports.find(row=>row.name==="Start")).toMatchObject({
    kind:"geometry",interfaceType:"point",backingTarget:{kind:"parameter",definitionStatementId:definition?.statementId,parameterIndex:0,pointKey:"start"}
  });
  const rhs = source.indexOf("Input#start",source.indexOf("export {"));
  const parameter = source.indexOf("Input: line");
  const sourceRevision = compiled.spans.sourceMap.sourceRevision;
  expect(queryDslDefinition({source:{normalizedSource:source,sourceRevision},semantic:{compiled,sourceRevision},
    position:rhs+1})?.declarationRange).toEqual({from:parameter,to:parameter+"Input".length});
  const options = optionsFor(current);
  const client = createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath")});
  try {
    for (const payload of [evaluateElementsReferencePayload(current.elements,options),await client.evaluate(current.elements,options)]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      const point = (name: string) => result.computedGeometry.get(current.elements.find(item=>item.name===name)!.id);
      for (const [name,x,y] of [["XStart",3,4],["XEnd",15,6],["YStart",20,8],["YEnd",37,9]] as const) {
        expect(point(name)).toMatchObject({kind:"point",x,y});
        expect(point(name+"Read")).toMatchObject({kind:"point",x,y});
      }
    }
  } finally {
    await client.dispose();
  }
});


it("preserves disjoint Layer names and distinct generated selections in one complete table", async () => {
  const { compileDslDocument } = await import("@nuinuicad/nui-language");
  const source = [
    "nui 1", "module Pattern(Which: number) {", " layer Ribbon",
    " for i in range(min: 0, max: 2, step: 1) {",
    "  line L = segment(start: (0, i), end: (10, i))", " }",
    " export { layer Tip: layer Ribbon, Tip: L[Which]#start, Other: L[Which]#end, Next: L[Which + 1]#start }", "}"
  ].join("\n");
  const compiled = compileDslDocument(source,{stagedRootScalarReferenceRoles:true});
  expect(compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  expect(compiled.moduleSemanticAnalysis?.definitions[0]?.sourceExportEntries?.map(row=>[row.name,!!row.layerKeywordSpan]))
    .toEqual([["Tip",true],["Tip",false],["Other",false],["Next",false]]);
  const duplicate = compileDslDocument(source.replace("Which + 1","Which"),{stagedRootScalarReferenceRoles:true});
  expect(duplicate.diagnostics.some(row=>row.code==="module-export-target-duplicate")).toBe(true);
  expect(duplicate.moduleSemanticAnalysis?.definitions[0]?.sourceExportEntries).toEqual([]);
});

it("exports distinct public members of an instance parameter with the ordinary per-instance read", async () => {
  const { queryDslDefinition } = await import("@nuinuicad/nui-language");
  const source = [
    "nui 1", "module Child(N: number) {",
    " point P = coordinate(x: N, y: 4)",
    " line L = segment(start: (0, 0), end: (N, 9))",
    " export { P, Q: L#end }", "}",
    "module Reads(Via: instance Child) {",
    " point StartRead = offset(from: Via.P, dx: 0, dy: 0)",
    " point EndRead = offset(from: Via.Q, dx: 0, dy: 0)",
    " export { Start: Via.P, End: Via.Q, StartRead, EndRead }", "}",
    "instance A = Child(N: 3)", "instance B = Child(N: 20)",
    "instance X = Reads(Via: A)", "instance Y = Reads(Via: B)",
    ...["X","Y"].flatMap(instance=>["Start","End","StartRead","EndRead"].map(name=>
      "point "+instance+name+" = offset(from: "+instance+"."+name+", dx: 0, dy: 0)"))
  ].join("\n");
  const current = fixtureFromSource(source,true);
  const compiled = current.compiled!.currentCompiled;
  expect(compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  const definition = compiled.moduleSemanticAnalysis?.definitions.find(row=>row.name==="Reads");
  expect(definition?.exports.find(row=>row.name==="Start")).toMatchObject({
    kind:"geometry",interfaceType:"point",backingTarget:{kind:"instanceViewMember",definitionStatementId:definition?.statementId,parameterIndex:0,exportName:"P"}
  });
  const rhs = source.indexOf("Via.P",source.indexOf("export { Start"));
  const parameter = source.indexOf("Via: instance");
  const sourceRevision = compiled.spans.sourceMap.sourceRevision;
  expect(queryDslDefinition({source:{normalizedSource:source,sourceRevision},semantic:{compiled,sourceRevision},
    position:rhs+1})?.declarationRange).toEqual({from:parameter,to:parameter+"Via".length});
  const member = source.indexOf("P, Q");
  expect(queryDslDefinition({source:{normalizedSource:source,sourceRevision},semantic:{compiled,sourceRevision},
    position:rhs+4})?.declarationRange).toEqual({from:member,to:member+1});
  const options = optionsFor(current);
  const client = createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath")});
  try {
    for (const payload of [evaluateElementsReferencePayload(current.elements,options),await client.evaluate(current.elements,options)]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      const point = (name: string) => result.computedGeometry.get(current.elements.find(item=>item.name===name)!.id);
      for (const [name,x,y] of [["XStart",3,4],["XEnd",3,9],["YStart",20,4],["YEnd",20,9]] as const) {
        expect(point(name)).toMatchObject({kind:"point",x,y});
        expect(point(name+"Read")).toMatchObject({kind:"point",x,y});
      }
    }
  } finally {
    await client.dispose();
  }
});

it("exports record fields and construction inputs with the ordinary per-instance read", async () => {
  const { queryDslDefinition } = await import("@nuinuicad/nui-language");
  const source = [
    "nui 1", "record Box(P: point, Q: point)",
    "module Reads(Via: Box) {",
    " const Local: Box = Via",
    " point FirstRead = offset(from: Via.P, dx: 0, dy: 0)",
    " point SecondRead = offset(from: Via.Q, dx: 0, dy: 0)",
    " point LocalRead = offset(from: Local.Q, dx: 0, dy: 0)",
    " point Shifted = offset(from: Via.P, dx: 5, dy: 0)",
    " point OriginRead = offset(from: Shifted#input#from, dx: 0, dy: 0)",
    " export { Origin: Shifted#input#from, OriginRead, First: Via.P, Second: Via.Q, Copy: Local.Q, FirstRead, SecondRead, CopyRead: LocalRead }", "}",
    "point A = coordinate(x: 3, y: 4)", "point B = coordinate(x: 20, y: 9)",
    "const Forward: Box = Box(P: A, Q: B)", "const Reverse: Box = Box(P: B, Q: A)",
    "instance X = Reads(Via: Forward)", "instance Y = Reads(Via: Reverse)",
    ...["X","Y"].flatMap(instance=>["Origin","OriginRead","First","Second","Copy","FirstRead","SecondRead","CopyRead"].map(name=>
      "point "+instance+name+" = offset(from: "+instance+"."+name+", dx: 0, dy: 0)"))
  ].join("\n");
  const current = fixtureFromSource(source,true);
  const compiled = current.compiled!.currentCompiled;
  expect(compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  const definition = compiled.moduleSemanticAnalysis?.definitions.find(row=>row.name==="Reads");
  expect(definition?.exports.find(row=>row.name==="First")).toMatchObject({
    kind:"geometry",interfaceType:"point",backingTarget:{kind:"recordFieldValue",fieldName:"P",record:{kind:"recordParameter",parameterIndex:0}}
  });
  const rhs = source.indexOf("Via.P",source.indexOf("export { Origin"));
  const parameter = source.indexOf("Via: Box");
  const sourceRevision = compiled.spans.sourceMap.sourceRevision;
  expect(queryDslDefinition({source:{normalizedSource:source,sourceRevision},semantic:{compiled,sourceRevision},
    position:rhs+1})?.declarationRange).toEqual({from:parameter,to:parameter+"Via".length});
  for (const name of ["Local", "Shifted"]) {
    const from = source.indexOf(name);
    expect(queryDslDefinition({source:{normalizedSource:source,sourceRevision},semantic:{compiled,sourceRevision},
      position:source.indexOf(name,source.indexOf("export { Origin"))+1})?.declarationRange).toEqual({from,to:from+name.length});
  }
  const options = optionsFor(current);
  const client = createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath")});
  try {
    for (const payload of [evaluateElementsReferencePayload(current.elements,options),await client.evaluate(current.elements,options)]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      const point = (name: string) => result.computedGeometry.get(current.elements.find(item=>item.name===name)!.id);
      for (const [name,x,y] of [["XOrigin",3,4],["YOrigin",20,9],["XFirst",3,4],["XSecond",20,9],["XCopy",20,9],["YFirst",20,9],["YSecond",3,4],["YCopy",3,4]] as const) {
        expect(point(name)).toMatchObject({kind:"point",x,y});
        expect(point(name+"Read")).toMatchObject({kind:"point",x,y});
      }
    }
  } finally {
    await client.dispose();
  }
});
