import * as vscode from "vscode";
import {
  queryDslCompletion,
  dslCompletionInsertionTextFor,
  type DslCompletionCandidate,
  type DslCompletionCandidateKind,
  type DslCompletionQueryResult
} from "@nuinuicad/nui-language";
import type { SourceSnapshot } from "@nuinuicad/nui-language";
import type { NuiLanguageSession } from "@nuinuicad/nui-language";
import { selectModuleDocumentationMarkdown } from "@nuinuicad/nui-language";
import { activeVscodeMultiDocumentHost } from "./multiDocumentHost";
import { normalizedOffsetAt } from "./sourceOffsetAdapter";

export { normalizedOffsetAt } from "./sourceOffsetAdapter";

export const nuiCompletionSelector: vscode.DocumentSelector = {
  language: "nui",
  scheme: "file"
};

export const nuiCompletionTriggerCharacters = ["@", ".", ":", "=", "(", ",", "[", "{", "#"] as const;

const completionItemKindFor: Record<DslCompletionCandidateKind, vscode.CompletionItemKind> = {
  keyword: vscode.CompletionItemKind.Keyword,
  type: vscode.CompletionItemKind.Keyword,
  construction: vscode.CompletionItemKind.Function,
  argumentName: vscode.CompletionItemKind.Property,
  binding: vscode.CompletionItemKind.Variable,
  geometry: vscode.CompletionItemKind.Reference,
  module: vscode.CompletionItemKind.Module,
  property: vscode.CompletionItemKind.Property,
  builtin: vscode.CompletionItemKind.Function,
  literal: vscode.CompletionItemKind.Value,
  operator: vscode.CompletionItemKind.Operator,
  record: vscode.CompletionItemKind.Struct,
  recordConstructor: vscode.CompletionItemKind.Constructor,
  style: vscode.CompletionItemKind.Reference,
  layer: vscode.CompletionItemKind.Reference
};

const normalizedSourceFor = (sourceText: string): string => sourceText.replace(/\r\n/g, "\n");

const lineStartsFor = (sourceText: string): number[] => {
  const starts = [0];
  for (let index = 0; index < sourceText.length; index += 1) {
    if (sourceText[index] === "\n") starts.push(index + 1);
  }
  return starts;
};

export const normalizedPositionAt = (normalizedSource: string, offset: number): vscode.Position => {
  const starts = lineStartsFor(normalizedSource);
  const clampedOffset = Math.min(Math.max(offset, 0), normalizedSource.length);
  let low = 0;
  let high = starts.length - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    if (starts[middle]! <= clampedOffset) low = middle + 1;
    else high = middle - 1;
  }
  const line = Math.max(0, high);
  return new vscode.Position(line, clampedOffset - starts[line]!);
};

const insertionFor = (
  candidate: DslCompletionCandidate,
  result: DslCompletionQueryResult,
  normalizedSource: string
): string | vscode.SnippetString => {
  const insertionText = dslCompletionInsertionTextFor(
    candidate,
    result.category,
    result.replacementRange,
    normalizedSource
  );
  return candidate.kind === "type" && candidate.label === "choice"
    ? new vscode.SnippetString(insertionText)
    : insertionText;
};

const completionItemFor = (
  candidate: DslCompletionCandidate,
  result: DslCompletionQueryResult,
  normalizedSource: string,
  range: vscode.Range,
  displayLanguage: string,
  queryPosition: number
): vscode.CompletionItem => {
  const ja = displayLanguage.toLowerCase().startsWith("ja");
  const role = candidate.kind === "layer" ? (ja ? "レイヤー" : "Layer")
    : candidate.kind === "style" ? (ja ? "スタイル" : "Style") : undefined;
  // Only decorate the visible label. The identifier, insertion, filtering,
  // range and existing documentation still come from the original candidate.
  const label = role ? { label: candidate.label, detail: ` · ${role}` } : candidate.label;
  const item = new vscode.CompletionItem(label, completionItemKindFor[candidate.kind]);
  item.range = range;
  if (candidate.detail !== undefined) item.detail = candidate.detail;
  item.insertText = insertionFor(candidate, result, normalizedSource);
  if (result.category === "layerReference") {
    // The shared query already filtered semantic names. Match the authored
    // prefix verbatim, including quotes/escapes, in VS Code's UI filter.
    item.filterText = normalizedSource.slice(result.replacementRange.from, queryPosition);
  }
  const markdown = selectModuleDocumentationMarkdown(candidate.documentation, displayLanguage);
  if (markdown !== null) {
    const documentation = new vscode.MarkdownString(markdown);
    documentation.isTrusted = false;
    documentation.supportHtml = false;
    item.documentation = documentation;
  }
  return item;
};

export const projectDslCompletionItems = (
  normalizedSource: string,
  result: DslCompletionQueryResult,
  displayLanguage = "en",
  queryPosition = result.replacementRange.to
): vscode.CompletionItem[] => {
  const range = new vscode.Range(
    normalizedPositionAt(normalizedSource, result.replacementRange.from),
    normalizedPositionAt(normalizedSource, result.replacementRange.to)
  );
  return result.candidates.map((candidate) => completionItemFor(candidate, result, normalizedSource, range, displayLanguage, queryPosition));
};

export type NuiCompletionSessionFor = (document: vscode.TextDocument) => NuiLanguageSession;

export const createNuiCompletionProvider = (
  sessionFor: NuiCompletionSessionFor,
  displayLanguageFor: () => string = () => vscode.env?.language ?? "en"
): vscode.CompletionItemProvider => ({
  provideCompletionItems: (document, position, _token, context) => {
    if (document.uri.scheme !== "file" || !document.fileName.endsWith(".nui")) return [];

    const rawSource = document.getText();
    const documentVersion = document.version;
    const normalizedSource = normalizedSourceFor(rawSource);
    const session = sessionFor(document);
    if (session.getSource() !== rawSource) session.replaceSource(rawSource);

    const source: SourceSnapshot = {
      normalizedSource,
      sourceRevision: session.getSourceRevision()
    };
    const projectResult = (querySource: SourceSnapshot, result: DslCompletionQueryResult | null) => {
      if (!result) return [];
      const queryPosition = normalizedOffsetAt(querySource.normalizedSource, position);
      if (context?.triggerCharacter === "#") {
        const completionContext = result.context;
        const geometrySelector = completionContext.kind === "elementParameter" && completionContext.authoredGeometrySelectors;
        const geometryPrefix = querySource.normalizedSource.slice(result.replacementRange.from, queryPosition);
        const geometryTarget = (completionContext.kind === "transformationTarget" || completionContext.kind === "parameter") &&
          geometryPrefix.endsWith("#") && result.candidates.some(candidate =>
            candidate.kind === "geometry" && candidate.sourceText?.startsWith(geometryPrefix));
        if (!geometrySelector && !geometryTarget) return [];
      }
      const items = projectDslCompletionItems(querySource.normalizedSource, result, displayLanguageFor(), queryPosition);
      // Prefix-filtered results must be re-queried as the native prefix changes.
      return result.category === "layerReference" ? new vscode.CompletionList(items, true) : items;
    };
    const multiDocument = activeVscodeMultiDocumentHost();
    if (!multiDocument) {
      const result = session.completion(normalizedOffsetAt(normalizedSource, position));
      return projectResult(source, result);
    }
    return multiDocument.completionSemanticSnapshotFor(document).then(async (snapshot) => {
      const sourceIsCurrent = () => document.getText() === rawSource && document.version === documentVersion &&
        session.getSourceRevision() === source.sourceRevision;
      if (!sourceIsCurrent()) return [];
      if (!snapshot || snapshot.sourceText !== normalizedSource || snapshot.sourceRevision !== source.sourceRevision) {
        return projectResult(source, session.completion(normalizedOffsetAt(normalizedSource, position)));
      }
      const querySource = { normalizedSource: snapshot.sourceText, sourceRevision: snapshot.sourceRevision };
      const result = queryDslCompletion({
        source: querySource,
        position: normalizedOffsetAt(querySource.normalizedSource, position),
        semantic: snapshot
      });
      const typedMember = result?.context.kind === "moduleQualifiedMember" &&
        result.context.authoredModuleMember && result.context.argumentIndex !== undefined &&
        /^[\p{L}\p{N}_]+$/u.test(result.context.qualifiedInstanceName);
      const typedHead = result?.candidates.some(candidate => candidate.moduleArgumentInstanceHead);
      if ((typedMember || typedHead) && !(await snapshot.verifyCurrentGraph())) return [];
      return sourceIsCurrent() ? projectResult(querySource, result) : [];
    });
  }
});
