// @vitest-environment node
import { afterAll, beforeAll, expect, inject, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost, moduleDeclarationContributor, savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { createRustStdioParityClient } from "./evaluationParitySupport";

let rust: ReturnType<typeof createRustStdioParityClient>;
beforeAll(() => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string") throw Error("Expected real Rust evaluator");
  rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
}, 120_000);
afterAll(() => rust?.dispose());

const provider = (selector: string) => [
  "module Provider(I:number) {",
  "for n in range(min:0,max:2,step:1) {",
  "point P=coordinate(x:n*10,y:10+n)",
  "line L=segment(start:(n*10,0),end:(n*10,10+n))",
  "}",
  `export { Dynamic:L[${selector}], Tip:P[${selector}] }`,
  "}"
];

const compile = async (selector: string, saved: boolean, nested: boolean, body: string[], indices = [0, 1]) => {
  const invocation = (name: string, index: number) => `instance ${name}=${saved ? "lib::" : ""}Provider(I:${index})`;
  const consumer = [invocation("A", indices[0]!), invocation("B", indices[1]!), ...body];
  const source = ["nui 1", ...(saved ? ['import "./lib.nui" as lib'] : provider(selector)),
    ...(nested ? ["module Consumer(){", ...consumer, "}", "instance Outer=Consumer()"] : consumer)].join("\n");
  return compileGraph(source, saved, selector);
};

const compileGraph = async (source: string, saved: boolean, selector: string) => {
  const rootId = documentIdFromHost("file:///public-const/main.nui");
  const graph = await buildMultiDocumentImportGraph({
    root: { kind: "root-current", documentId: rootId, normalizedSource: source, sourceRevision: 1 },
    stagedAuthoredEndpoint: true,
    declarationContributors: [moduleDeclarationContributor],
    loader: {
      async loadSavedDependency(_id, path) {
        return saved && path === "./lib.nui" ? { status: "loaded", snapshot: {
          kind: "dependency-saved", documentId: documentIdFromHost("file:///public-const/lib.nui"),
          savedSourceFingerprint: savedSourceFingerprintFromHost("one"),
          normalizedSource: ["nui 1", ...provider(selector).map((line, index) => index === 0 ? "export " + line : line)].join("\n")
        } } : { status: "failed", reason: "missing" };
      }
    }
  });
  const artifact = graph.nodes.get(rootId)!.artifact;
  const compiled = compileDslDocument(source, {
    preparsed: artifact.parsed, sourceRevision: 1, assignedStatementIds: artifact.statementIdByStatementIndex,
    stagedRootScalarReferenceRoles: true,
    moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }))
  });
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw Error("Expected canonical document");
  return compiled;
};

const evaluate = async (compiled: Awaited<ReturnType<typeof compile>>) => {
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  const elements = compiled.document.elements;
  return [evaluateElementsReferencePayload(elements, options), await rust.evaluate(elements, options)];
};

const matrix = [false, true].flatMap(saved => [false, true].flatMap(nested =>
  ["I", "I+1", "1"].map(selector => ({ saved, nested, selector }))));
it.each(matrix)("generated public alias $selector (saved=$saved nested=$nested)", async ({ selector, saved, nested }) => {
  const [a, b] = selector === "1" ? [1, 1] : selector === "I+1" ? [1, 2] : [0, 1];
  const compiled = await compile(selector, saved, nested, [
    "const Left:line=A.Dynamic", "const Right:line=B.Dynamic",
    "const First:point=A.Tip", "const Second:point=B.Tip", "const Broad:path=Right",
    "point ReadLengths=coordinate(x:Left#length,y:Right#length)",
    "point DirectLengths=coordinate(x:A.Dynamic#length,y:B.Dynamic#length)",
    "point ReadPoints=coordinate(x:First#x,y:Second#y)",
    "point ReadMeasure=coordinate(x:distance(First,Second),y:distance(Left#start,Left#end))",
    "line Copy=from(source:Left)",
    "point ReadEnd=offset(from:Right#end,dx:1,dy:0)",
    "const Lines:line[]=[Left,Right]",
    "point ReadArray=coordinate(x:Lines[0]#length,y:Lines[1]#length)",
    "const Picked:line=if(First#x>=0){Right}else{Left}",
    "point ReadCondition=coordinate(x:Picked#length,y:0)",
    "point ReadPath=coordinate(x:Broad#length,y:0)"
  ]);
  // The native input must already carry both providers' typed indices.
  const occurrences = (compiled.geometryValueProgram ?? []).flatMap(row => row.construction.kind === "reference" &&
    row.construction.target.kind === "forGroupOccurrence" ? [row.construction.target] : []);
  expect(occurrences.length).toBeGreaterThanOrEqual(4);
  expect(new Set(occurrences.map(target => target.templateElementId)).size).toBeGreaterThanOrEqual(4);
  if (selector !== "1") {
    const indices = occurrences.map(target => {
      const index = target.index?.kind === "binary" ? target.index.left : target.index;
      expect(index).toMatchObject({kind:"reference",type:{kind:"number"},bindingId:expect.any(String)});
      return index?.kind === "reference" ? index.bindingId : null;
    });
    // The point and path of a provider share its parameter; the two
    // independent instances must never share that parameter binding.
    expect(new Set(indices).size).toBe(2);
  }
  for (const result of await evaluate(compiled)) {
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors ?? []).toEqual([]);
    const geometry = (name: string) => result.computedGeometry.find(row => row.name === name);
    expect(geometry("ReadLengths")).toMatchObject({ kind: "point", x: 10+a, y: 10+b });
    expect(geometry("DirectLengths")).toMatchObject({ kind: "point", x: 10+a, y: 10+b });
    expect(geometry("ReadPoints")).toMatchObject({ kind: "point", x: a*10, y: 10+b });
    expect(geometry("ReadMeasure")).toMatchObject({ kind: "point", x: Math.hypot(10*(b-a),b-a), y: 10+a });
    expect(geometry("Copy")).toMatchObject({ kind: "line", start: {x:10*a,y:0}, end:{x:10*a,y:10+a} });
    expect(geometry("ReadEnd")).toMatchObject({ kind: "point", x:10*b+1,y:10+b });
    expect(geometry("ReadArray")).toMatchObject({ kind: "point", x:10+a,y:10+b });
    expect(geometry("ReadCondition")).toMatchObject({ kind: "point", x:10+b,y:0 });
    expect(geometry("ReadPath")).toMatchObject({kind:"point",x:10+b,y:0});
  }
});

it.each([false, true].flatMap(saved => [-1,3].map(index=>({saved,index}))))("out of bounds public alias cannot borrow another provider (saved=$saved index=$index)", async ({saved,index}) => {
  const compiled = await compile("I", saved, false, [
    "const Bad:line=A.Dynamic", "const Good:line=B.Dynamic",
    "point Missing=coordinate(x:Bad#length,y:0)",
    "point Valid=coordinate(x:Good#length,y:0)"
  ], [index,1]);
  for (const result of await evaluate(compiled)) {
    expect(result.errors.some(error => error.elementName === "Missing")).toBe(true);
    expect(result.computedGeometry.find(row => row.name === "Missing")).toBeUndefined();
    expect(result.computedGeometry.find(row => row.name === "Valid")).toMatchObject({kind:"point",x:11,y:0});
  }
});

it.each([false, true])("transparent alias chain through two callers (saved=%s)", async saved => {
  const source = ["nui 1", ...(saved ? ['import "./lib.nui" as lib'] : provider("I")),
    "module Caller(I:number){",
    `instance A=${saved ? "lib::" : ""}Provider(I:I)`,
    "const V:line=A.Dynamic", "const W:line=V",
    "line Read=from(source:W)", "line Decoy=from(source:A.Dynamic)",
    "export { Read }", "}",
    "instance One=Caller(I:0)", "instance Two=Caller(I:2)",
    "line OutOne=from(source:One.Read)", "line OutTwo=from(source:Two.Read)"
  ].join("\n");
  const compiled = await compileGraph(source, saved, "I");
  for (const result of await evaluate(compiled)) {
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors ?? []).toEqual([]);
    const read = (name: string) => result.computedGeometry.filter(row => row.name === name);
    expect(read("Read")).toHaveLength(2);
    expect(read("OutOne")).toEqual([expect.objectContaining({kind:"line",start:expect.objectContaining({x:0,y:0}),end:expect.objectContaining({x:0,y:10})})]);
    expect(read("OutTwo")).toEqual([expect.objectContaining({kind:"line",start:expect.objectContaining({x:20,y:0}),end:expect.objectContaining({x:20,y:12})})]);
  }
});
