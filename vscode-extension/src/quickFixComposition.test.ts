import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  textDocuments: [] as TestDocument[],
  applyEdit: vi.fn(),
  showQuickPick: vi.fn(async (items: unknown[]) => items[0]),
  showInformationMessage: vi.fn().mockResolvedValue(undefined)
}));

vi.mock("vscode", () => {
  class Position {
    constructor(public readonly line: number, public readonly character: number) {}
  }
  class Range {
    constructor(public readonly start: Position, public readonly end: Position) {}
  }
  class Diagnostic {
    code?: string | number;
    source?: string;
    constructor(
      public readonly range: Range,
      public readonly message: string,
      public readonly severity: number
    ) {}
  }
  class CodeAction {
    diagnostics?: Diagnostic[];
    isPreferred?: boolean;
    command?: { command: string; title: string; arguments?: unknown[] };
    constructor(public readonly title: string, public readonly kind: string) {}
  }
  class WorkspaceEdit {
    readonly edits: Array<{ uri: unknown; range: Range; newText: string }> = [];
    replace(uri: unknown, range: Range, newText: string): void {
      this.edits.push({ uri, range, newText });
    }
  }
  return {
    env: { language: "en" },
    workspace: {
      get textDocuments() {
        return mocks.textDocuments;
      },
      applyEdit: mocks.applyEdit
    },
    window: { showQuickPick: mocks.showQuickPick, showInformationMessage: mocks.showInformationMessage },
    CodeActionKind: { QuickFix: "quickfix" },
    Position,
    Range,
    Diagnostic,
    CodeAction,
    WorkspaceEdit
  };
// @ts-expect-error Vitest's runtime supports the virtual-module options used here.
}, { virtual: true });

import * as vscode from "vscode";
import { isDslTypoSuggestionDiagnosticCode } from "@nuinuicad/nui-language";
import { quickFixCoverageFixtures,quickFixCoverageRequired,missingQuickFixCoverage,missingQuickFixRouteCoverage } from "./quickFixAuthorityFixtures";
import { spyOnDslTypoSuggestionQuery } from "../../packages/nui-language/test-support/spyOnDslTypoSuggestionQuery";
import { buildMultiDocumentImportGraph, documentIdFromHost, moduleDeclarationContributor,
  savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { projectVscodeModuleDiagnostics } from "./moduleMultiDocumentHost";
import {
  createNuiChoiceQuickFixApplyHandler,
  createNuiChoiceQuickFixProvider,
  NUI_CHOICE_QUICK_FIX_APPLY_COMMAND
} from "./choiceQuickFixProvider";
import { diagnosticMessageFor } from "./diagnosticLocalization";
import { createLanguageAnalysisSession } from "./languageAnalysisSession";

type TestDocument = {
  fileName: string;
  version: number;
  uri: { scheme: string; toString: () => string };
  getText: () => string;
  positionAt: (offset: number) => vscode.Position;
};

const documentFor = (source: string, fileName = "/tmp/composite.nui"): TestDocument => ({
  fileName,
  version: 1,
  uri: { scheme: "file", toString: () => `file://${fileName}` },
  getText: () => source,
  positionAt: (offset) => {
    const before = source.slice(0, offset);
    const lines = before.split(/\r?\n/);
    return new vscode.Position(lines.length - 1, lines.at(-1)?.length ?? 0);
  }
});

const vscodeDiagnosticFor = (
  document: TestDocument,
  session: ReturnType<typeof createLanguageAnalysisSession>,
  code: string
): vscode.Diagnostic => {
  const compiler = session.getDiagnostics().find((diagnostic) => diagnostic.code === code);
  if (!compiler) throw new Error(`missing ${code}`);
  const diagnostic = new vscode.Diagnostic(
    new vscode.Range(
      new vscode.Position(compiler.range.start.line, compiler.range.start.character),
      new vscode.Position(compiler.range.end.line, compiler.range.end.character)
    ),
    diagnosticMessageFor(compiler, vscode.env.language),
    0
  );
  diagnostic.code = compiler.code;
  diagnostic.source = compiler.source;
  return diagnostic;
};

const actionsFor = (
  document: TestDocument,
  provider: vscode.CodeActionProvider,
  diagnostic: vscode.Diagnostic
): vscode.CodeAction[] => provider.provideCodeActions(
  document as unknown as vscode.TextDocument,
  diagnostic.range,
  { diagnostics: [diagnostic] } as unknown as vscode.CodeActionContext,
  undefined as never
) as vscode.CodeAction[];

afterEach(() => {
  mocks.textDocuments.length = 0;
  mocks.applyEdit.mockReset();
  mocks.applyEdit.mockResolvedValue(true);
  mocks.showQuickPick.mockReset().mockImplementation(async (items: unknown[]) => items[0]);
  mocks.showInformationMessage.mockClear();
});

describe("native Quick Fix composition", () => {
  it("publishes a plain diagnostic and routes typo search through the existing internal command", async () => {
    const source = [
      "nui 1",
      "const width: number = 10",
      "const result: number = widht"
    ].join("\n");
    const document = documentFor(source);
    const session = createLanguageAnalysisSession(source);
    mocks.textDocuments.push(document);

    const provider = createNuiChoiceQuickFixProvider(() => session);
    const diagnostic = vscodeDiagnosticFor(document, session, "undefined-binding");
    expect(diagnostic.message).not.toContain("Did you mean");

    const actions = actionsFor(document, provider, diagnostic);
    expect(actions.map((action) => action.title)).toEqual(["Search for typo corrections..."]);
    expect(actions[0]?.command?.command).toBe(NUI_CHOICE_QUICK_FIX_APPLY_COMMAND);

    const apply = createNuiChoiceQuickFixApplyHandler(() => session);
    await apply(actions[0]?.command?.arguments?.[0]);
    expect(mocks.applyEdit).toHaveBeenCalledTimes(1);
  });

  it("leaves existing Choice Quick Fix behavior intact", () => {
    const source = "nui 1\nconst side: choice(left, right) = @center\n";
    const document = documentFor(source, "/tmp/choice.nui");
    const session = createLanguageAnalysisSession(source);
    mocks.textDocuments.push(document);

    const provider = createNuiChoiceQuickFixProvider(() => session);
    const diagnostic = vscodeDiagnosticFor(document, session, "invalid-choice-literal");
    const actions = actionsFor(document, provider, diagnostic);

    expect(actions.map((action) => action.title)).toEqual([
      "Replace with 'left'",
      "Replace with 'right'"
    ]);
    expect(actions.every((action) => action.command?.command === NUI_CHOICE_QUICK_FIX_APPLY_COMMAND)).toBe(true);
  });
});

const issue1843Source = [
  "nui 1",
  ...Array.from({ length: 1493 }, (_, i) => `const padding${i}: number = ${i}`),
  "const width: number = 10",
  "const height: number = 20",
  "const result: number = widht",
  "const another: number = heigth",
  "const side: choice(left, right) = @center"
].join("\n");
const issue1843Context = (isTypo: boolean) => {
  const line = isTypo ? 1496 : 1498;
  const from = isTypo ? 23 : 34;
  const diagnostic = new vscode.Diagnostic(new vscode.Range(
    new vscode.Position(line, from), new vscode.Position(line, from + (isTypo ? 5 : 7))
  ), "independent context fingerprint", 0);
  diagnostic.code = isTypo ? "undefined-binding" : "invalid-choice-literal";
  diagnostic.source = "nuinuiCAD";
  return diagnostic;
};

it.each([
  ["Automatic typo", 2, true], ["Invoke typo", 1, true],
  ["Automatic other fix", 2, false], ["Invoke other fix", 1, false]
] as const)("#1843 Base oracle: %s listing does not run the matcher", (_name, triggerKind, typo) => {
  const document = documentFor(issue1843Source);
  const session = createLanguageAnalysisSession(issue1843Source);
  const provider = createNuiChoiceQuickFixProvider(() => session);
  const diagnostic = issue1843Context(typo);
  const spy = spyOnDslTypoSuggestionQuery();
  try {
    const result = provider.provideCodeActions(document as unknown as vscode.TextDocument,
      diagnostic.range, { diagnostics: [diagnostic], triggerKind, only: undefined },
      { isCancellationRequested: false } as vscode.CancellationToken) as vscode.CodeAction[];
    expect(result.length, "prove context matched a real diagnostic").toBeGreaterThan(0);
    expect(spy.mock.calls.length, JSON.stringify(spy.mock.calls.map(([request]) => ({
      code: request.diagnostic.code, line: request.diagnostic.line, column: request.diagnostic.column
    })))).toBe(0);
  } finally { spy.mockRestore(); }
});

it.each([true, false])("#1843 omitted triggerKind listing does not search (typo=%s)", (typo) => {
  const document = documentFor(issue1843Source);
  const session = createLanguageAnalysisSession(issue1843Source);
  const provider = createNuiChoiceQuickFixProvider(() => session);
  const spy = spyOnDslTypoSuggestionQuery();
  try {
    const actions = actionsFor(document, provider, issue1843Context(typo));
    expect(actions.map((action) => action.title)).toEqual(typo
      ? ["Search for typo corrections..."]
      : ["Replace with 'left'", "Replace with 'right'"]);
    expect(spy).not.toHaveBeenCalled();
  } finally { spy.mockRestore(); }
});

it("#1843 applying an ordinary Choice fix never searches even with two typos present", async () => {
  const document = documentFor(issue1843Source);
  const session = createLanguageAnalysisSession(issue1843Source);
  mocks.textDocuments.push(document);
  const provider = createNuiChoiceQuickFixProvider(() => session);
  const apply = createNuiChoiceQuickFixApplyHandler(() => session);
  const diagnostic = issue1843Context(false);
  const spy = spyOnDslTypoSuggestionQuery();
  try {
    const actions = actionsFor(document, provider, diagnostic);
    const left = actions.find((action) => action.title === "Replace with 'left'");
    expect(left?.command?.command).toBe(NUI_CHOICE_QUICK_FIX_APPLY_COMMAND);
    expect(spy).not.toHaveBeenCalled();

    await apply(left?.command?.arguments?.[0]);
    expect(mocks.applyEdit).toHaveBeenCalledTimes(1);
    expect(mocks.applyEdit.mock.calls[0]?.[0].edits).toEqual([
      {
        uri: document.uri,
        // Replace the literal name only, preserving the fixture's @ prefix.
        range: new vscode.Range(new vscode.Position(1498, 35), new vscode.Position(1498, 41)),
        newText: "left"
      }
    ]);
    expect(mocks.showQuickPick).not.toHaveBeenCalled();
    expect(spy).not.toHaveBeenCalled();

    // Explicit typo search on the same unwarmed session proves the spy is live.
    const [search] = actionsFor(document, provider, issue1843Context(true));
    expect(search?.title).toBe("Search for typo corrections...");
    mocks.showQuickPick.mockResolvedValueOnce(undefined);
    await apply(search?.command?.arguments?.[0]);
    expect(spy.mock.calls.map(([request]) => request.diagnostic.line)).toEqual([1497]);
    expect(mocks.applyEdit).toHaveBeenCalledTimes(1);
  } finally { spy.mockRestore(); }
});

it("#1843 Base oracle: local diagnostics do not search or warm the cache", () => {
  const session = createLanguageAnalysisSession(issue1843Source);
  const spy = spyOnDslTypoSuggestionQuery();
  try {
    const diagnostics = session.getDiagnostics();
    expect(diagnostics.filter(x => x.code === "undefined-binding")).toHaveLength(2);
    expect(spy).toHaveBeenCalledTimes(0);
  } finally { spy.mockRestore(); }
});

it("#1843 Base oracle: production-configured graph diagnostics do not search", async () => {
  const source = issue1843Source.replace("nui 1", 'nui 1\nimport "./symbols.nui" as symbols');
  const dependency = documentIdFromHost("file:///tmp/symbols.nui");
  const graph = await buildMultiDocumentImportGraph({
    root: { kind: "root-current", documentId: documentIdFromHost("file:///tmp/composite.nui"), normalizedSource: source, sourceRevision: 1 },
    loader: { loadSavedDependency: async () => ({ status: "loaded", snapshot: {
      kind: "dependency-saved", documentId: dependency, normalizedSource: "nui 1\nexport module Marker() {\n}\n",
      savedSourceFingerprint: savedSourceFingerprintFromHost("synthetic-symbols")
    } }) },
    declarationContributors: [moduleDeclarationContributor]
  });
  expect(graph.valid).toBe(true);
  expect(graph.nodes.size).toBe(2);
  createNuiChoiceQuickFixProvider(() => createLanguageAnalysisSession(source), () => "en");
  const spy = spyOnDslTypoSuggestionQuery();
  try {
    const diagnostics = projectVscodeModuleDiagnostics({ graph, compiled: null });
    expect(diagnostics.filter(x => x.code === "undefined-binding")).toHaveLength(2);
    expect(spy).toHaveBeenCalledTimes(0);
  } finally { spy.mockRestore(); }
});

it("#2391 publishes a saved Style value diagnostic only on the exact dependency snapshot", async () => {
  const documentId = documentIdFromHost("file:///tmp/style-root.nui");
  const consumerId = documentIdFromHost("file:///tmp/style-consumer.nui");
  const source = 'nui 1\nimport "./consumer.nui" as lib\ninstance Use = lib::Consumer()';
  const consumer = [
    "nui 1", "module Catalog() {", 'const Light: string = "#aaccff"', "export { Shade: Light }", "}",
    "export module Consumer() {", "instance Palette = Catalog()", "style Ink {", "  fill: Palette.Unknown,", "}",
    "line Shape[Ink] = segment(start: (0, 0), end: (12, 0))", "}"
  ].join("\n");
  const fingerprint = savedSourceFingerprintFromHost("consumer-invalid-slot");
  const graph = await buildMultiDocumentImportGraph({
    root: { kind: "root-current", documentId, normalizedSource: source, sourceRevision: 4 },
    loader: { loadSavedDependency: async () => ({ status: "loaded", snapshot: {
      kind: "dependency-saved", documentId: consumerId, normalizedSource: consumer, savedSourceFingerprint: fingerprint
    } }) },
    declarationContributors: [moduleDeclarationContributor]
  });
  expect(graph.valid).toBe(true);
  const diagnostics = projectVscodeModuleDiagnostics({ graph, compiled: null }, true);
  const from = consumer.indexOf("Palette.Unknown");
  expect(diagnostics.filter(item => item.code === "style-const-unresolved")).toMatchObject([{
    severity: "error", location: {
      source: { kind: "dependency-saved", documentId: consumerId, savedSourceFingerprint: fingerprint },
      range: { from, to: from + "Palette.Unknown".length }
    }
  }]);
});

it("#1843 searches only the selected diagnostic, caches exact requests, and refuses old searches", async () => {
  const source = issue1843Source;
  let raw = source;
  const doc = documentFor(source);
  doc.getText = () => raw;
  const session = createLanguageAnalysisSession(source);
  mocks.textDocuments.push(doc);
  const provider = createNuiChoiceQuickFixProvider(() => session);
  const apply = createNuiChoiceQuickFixApplyHandler(() => session);
  const first = issue1843Context(true);
  const second = new vscode.Diagnostic(new vscode.Range(new vscode.Position(1497, 24), new vscode.Position(1497, 30)), "second typo", 0);
  second.code = "undefined-binding";
  second.source = "nuinuiCAD";
  const spy = spyOnDslTypoSuggestionQuery();
  const selectedAt = (d: vscode.Diagnostic) => actionsFor(doc, provider, d)[0]!.command!.arguments![0];
  try {
    const requestA = selectedAt(first);
    const requestB = selectedAt(second);
    expect(spy).not.toHaveBeenCalled();
    mocks.showQuickPick.mockResolvedValueOnce(undefined);
    await apply(requestA);
    expect(spy.mock.calls.map(([input]) => input.diagnostic.line)).toEqual([1497]);
    expect(mocks.applyEdit).not.toHaveBeenCalled();

    session.replaceSource(source);
    mocks.showQuickPick.mockResolvedValueOnce(undefined);
    await apply(requestA);
    expect(spy).toHaveBeenCalledTimes(1);
    mocks.showQuickPick.mockResolvedValueOnce(undefined);
    await apply(requestB);
    expect(spy.mock.calls.map(([input]) => input.diagnostic.line)).toEqual([1497, 1498]);
    expect(mocks.applyEdit).not.toHaveBeenCalled();

    raw = source.replace("width: number = 10", "width: number = 11");
    doc.version++;
    session.replaceSource(raw);
    expect(session.getDiagnostics().filter(d => d.code === "undefined-binding")).toHaveLength(2);
    const freshA = selectedAt(first);
    await apply(requestA);
    expect(spy).toHaveBeenCalledTimes(2);
    await apply(freshA);
    expect(spy.mock.calls.map(([input]) => input.diagnostic.line)).toEqual([1497, 1498, 1497]);
    expect(mocks.applyEdit).toHaveBeenCalledTimes(1);
    expect(mocks.applyEdit.mock.calls[0]?.[0].edits[0]).toMatchObject({ newText: "width", range: first.range });
  } finally { spy.mockRestore(); }
});

it.each([
  {code:"invalid-choice-literal",line:"const side: choice(left, right) = @center",from:35,to:41,newText:"left",expected:"const side: choice(left, right) = @left"},
  {code:"missing-declared-type",line:"const extra = 10",from:11,to:11,newText:": ",expected:"const extra:  = 10"},
  {code:"construction-category-mismatch",line:"point P = segment(start: (0,0), end: (2,0))",from:0,to:5,newText:"line",expected:"line P = segment(start: (0,0), end: (2,0))"}
])("#2993 $code applies only the Core splice without searching unrelated typos",async({code,line,from,to,newText,expected})=>{
  // Fatal parser/type-declaration errors legitimately prevent the later
  // binding pass. For those fixes use two independent parser-level typos.
  const scalarTypos=code==="invalid-choice-literal";
  const rows=["nui 1","const width:number=10",scalarTypos?"const result:number=widht":"poinnt A=coordinate(x:0,y:0)",
    "const height:number=20",scalarTypos?"const second:number=heigth":"point B=coordinat(x:0,y:0)","// 😀 前置",line,"// tail"];
  const source=rows.join("\r\n");
  const document=documentFor(source);
  const spy=spyOnDslTypoSuggestionQuery();
  try{
    const session=createLanguageAnalysisSession(source);
    mocks.textDocuments.push(document);
    const provider=createNuiChoiceQuickFixProvider(()=>session);
    const apply=createNuiChoiceQuickFixApplyHandler(()=>session);
    const diagnostic=vscodeDiagnosticFor(document,session,code);
    expect(session.getDiagnostics().filter(row=>isDslTypoSuggestionDiagnosticCode(row.code))).toHaveLength(2);
    const actions=actionsFor(document,provider,diagnostic);
    expect(actions.length).toBeGreaterThan(0);
    expect(spy).not.toHaveBeenCalled();
    await apply(actions[0]?.command?.arguments?.[0]);
    expect(mocks.applyEdit).toHaveBeenCalledTimes(1);
    expect(mocks.applyEdit.mock.calls[0]?.[0].edits).toEqual([{
      uri:document.uri,range:new vscode.Range(new vscode.Position(6,from),new vscode.Position(6,to)),newText
    }]);
    const updated=[...rows];updated[6]=line.slice(0,from)+newText+line.slice(to);
    expect(updated.join("\r\n")).toBe([...rows.slice(0,6),expected,rows[7]].join("\r\n"));
    expect(document.getText()).toBe(source);
    expect(mocks.showQuickPick).not.toHaveBeenCalled();
    expect(spy).not.toHaveBeenCalled();
  }finally{spy.mockRestore();}
});

it("#2993 every classified code exercises Core and composed Host, or proves authored exclusion",async()=>{
  const receipts=new Set<string>(),routeReceipts=new Set<string>();
  for(const code of quickFixCoverageRequired){
    const fixture=quickFixCoverageFixtures[code];
    const document=documentFor(fixture.source,`/tmp/2993-${code}.nui`);
    let raw=fixture.source;
    document.getText=()=>raw;
    mocks.textDocuments.splice(0,mocks.textDocuments.length,document);
    mocks.applyEdit.mockClear();
    mocks.showQuickPick.mockReset().mockImplementation(async(items:unknown[])=>items[0]);
    const coreSession=createLanguageAnalysisSession(fixture.source,{stagedRootScalarReferenceRoles:true});
    const session=createLanguageAnalysisSession(fixture.source,{stagedRootScalarReferenceRoles:true});
    const provider=createNuiChoiceQuickFixProvider(()=>session);
    const apply=createNuiChoiceQuickFixApplyHandler(()=>session);
    if(fixture.kind==="excluded"){
      const current=coreSession.getDiagnostics().find(row=>row.code===fixture.nearestActualCode);
      expect(current,code).toBeDefined();
      expect(coreSession.getDiagnostics().some(row=>row.code===code)).toBe(false);
      const synthetic={source:"nuinuiCAD" as const,code,range:current!.range};
      expect(coreSession.quickFixes(synthetic)).toEqual([]);
      const diagnostic=new vscode.Diagnostic(new vscode.Range(
        new vscode.Position(current!.range.start.line,current!.range.start.character),
        new vscode.Position(current!.range.end.line,current!.range.end.character)),"synthetic absent diagnostic",0);
      diagnostic.source="nuinuiCAD";diagnostic.code=code;
      expect(actionsFor(document,provider,diagnostic)).toEqual([]);
      expect(mocks.applyEdit).not.toHaveBeenCalled();
      receipts.add(code);routeReceipts.add(`${code}:excluded`);
      continue;
    }
    const diagnosisFrom=fixture.source.lastIndexOf(fixture.diagnosisToken);
    const diagnosisTo=diagnosisFrom+fixture.diagnosisToken.length;
    const anchorFrom=fixture.source.indexOf(fixture.editAnchor,fixture.insertAfterAnchor?0:
      fixture.editAnchor===fixture.diagnosisToken?diagnosisFrom:0);
    const from=anchorFrom+(fixture.insertAfterAnchor?fixture.editAnchor.length:0);
    const to=from+fixture.expectedText.length;
    expect(fixture.source.slice(from,to),code).toBe(fixture.expectedText);
    const input=coreSession.getDiagnostics().find(row=>row.code===code);
    expect(input?.range,code).toEqual({start:document.positionAt(diagnosisFrom),end:document.positionAt(diagnosisTo)});
    const plans=coreSession.quickFixes({source:"nuinuiCAD",code,range:input!.range});
    const planned=plans.find(plan=>plan.kind===fixture.plan&&plan.edit.newText===fixture.newText);
    expect(planned?.edit,code).toEqual({from,to,expectedText:fixture.expectedText,newText:fixture.newText});
    const spy=spyOnDslTypoSuggestionQuery();
    try{
      const diagnostic=vscodeDiagnosticFor(document,session,code);
      const actions=actionsFor(document,provider,diagnostic);
      expect(actions,code).toHaveLength(1);
      expect(actions[0]?.isPreferred,code).toBe(fixture.preferred);
      expect(spy,code).not.toHaveBeenCalled();
      // An otherwise correct action captured at an old revision is refused for every route.
      document.version++;await apply(actions[0]?.command?.arguments?.[0]);
      expect(mocks.applyEdit,code).not.toHaveBeenCalled();expect(spy,code).not.toHaveBeenCalled();
      routeReceipts.add(`${code}:refusal`);
      const fresh=actionsFor(document,provider,diagnostic);expect(fresh,code).toHaveLength(1);
      if(fixture.presentation==="explicit-search"){
        mocks.showQuickPick.mockImplementation(async(items:unknown[])=>{
          const match=items.find(row=>(row as {label:string}).label===fixture.newText);
          expect(match,code).toBeDefined();
          return match;
        });
      }
      mocks.applyEdit.mockImplementationOnce(async(workspaceEdit:{edits:Array<{range:vscode.Range;newText:string}>})=>{
        expect(workspaceEdit.edits,code).toHaveLength(1);
        const edit=workspaceEdit.edits[0]!;
        const offset=(position:vscode.Position)=>{
          const lines=raw.split("\n");
          return lines.slice(0,position.line).reduce((sum,row)=>sum+row.length+1,position.character);
        };
        raw=raw.slice(0,offset(edit.range.start))+edit.newText+raw.slice(offset(edit.range.end));
        document.version++;return true;
      });
      await apply(fresh[0]?.command?.arguments?.[0]);
      expect(spy,code).toHaveBeenCalledTimes(fixture.presentation==="explicit-search"?1:0);
      expect(mocks.showQuickPick,code).toHaveBeenCalledTimes(fixture.presentation==="explicit-search"?1:0);
      expect(mocks.applyEdit,code).toHaveBeenCalledTimes(1);
      expect(mocks.applyEdit.mock.calls[0]?.[0].edits,code).toEqual([{
        uri:document.uri,range:new vscode.Range(document.positionAt(from),document.positionAt(to)),newText:fixture.newText
      }]);
      expect(document.getText(),code).toBe(fixture.source.slice(0,from)+fixture.newText+fixture.source.slice(to));
      const corrected=createLanguageAnalysisSession(raw,{stagedRootScalarReferenceRoles:true});
      expect(corrected.getDiagnostics().some(row=>row.code===code),code).toBe(false);
      receipts.add(code);routeReceipts.add(`${code}:success`);
    }finally{spy.mockRestore();}
  }
  expect(missingQuickFixCoverage(receipts)).toEqual([]);
  expect(missingQuickFixRouteCoverage(routeReceipts)).toEqual([]);
});
