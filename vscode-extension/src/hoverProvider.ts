import * as vscode from "vscode";
import type { NuiLanguageSession } from "@nuinuicad/nui-language";
import { selectModuleDocumentationMarkdown } from "@nuinuicad/nui-language";
import {
  geometryHoverMarkdown,
  geometryHoverUnavailablePresentation,
  type GeometryHoverPresentation,
  type GeometryHoverReference
} from "../../src/geometry/geometryHoverPresentation";
import type { OpenSourceHoverView } from "./openDocumentAnalysisRegistry";
import {
  normalizedSourceFor,
  vscodeRangeForNormalized
} from "./sourceOffsetAdapter";

type SourceHoverView = NonNullable<ReturnType<NuiLanguageSession["prepareSourceHoverQueryView"]>>;

export type NuiPreparedHoverEnvironment = {
  sourceViewFor(document: vscode.TextDocument, rawSource: string): OpenSourceHoverView | undefined;
  graphViewFor?(document: vscode.TextDocument, rawSource: string): SourceHoverView | undefined;
  presentationFor?(
    document: vscode.TextDocument, rawSource: string, view: SourceHoverView, elementId: string
  ): GeometryHoverPresentation | undefined;
  referenceHrefFor?(
    document: vscode.TextDocument, view: SourceHoverView, reference: GeometryHoverReference
  ): string | null;
  displayLanguageFor?: () => string;
};

export const nuiHoverSelector: vscode.DocumentSelector = {
  language: "nui",
  scheme: "file"
};

export const nuiHoverRevealSourceReferenceCommand = "nuinuiCAD.hover.revealSourceReference";

export type NuiHoverRevealSourceReferenceArgs = {
  documentUri: string;
  documentVersion: number;
  from: number;
  to: number;
  expectedText: string;
  viewToken?: string;
  elementId?: string;
};

export const nuiHoverReferenceCommandUri = (
  args: NuiHoverRevealSourceReferenceArgs
): string => `command:${nuiHoverRevealSourceReferenceCommand}?${encodeURIComponent(JSON.stringify([args]))}`;

const isNuiHoverRevealSourceReferenceArgs = (
  value: unknown
): value is NuiHoverRevealSourceReferenceArgs => {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<NuiHoverRevealSourceReferenceArgs>;
  return typeof candidate.documentUri === "string" &&
    typeof candidate.documentVersion === "number" &&
    Number.isInteger(candidate.documentVersion) &&
    typeof candidate.from === "number" &&
    Number.isInteger(candidate.from) &&
    typeof candidate.to === "number" &&
    Number.isInteger(candidate.to) &&
    typeof candidate.expectedText === "string" &&
    candidate.expectedText.length > 0;
};

export const currentNuiHoverReferenceRange = (
  document: vscode.TextDocument,
  args: NuiHoverRevealSourceReferenceArgs
): vscode.Range | null => {
  if (
    document.uri.scheme !== "file" ||
    !document.fileName.endsWith(".nui") ||
    document.uri.toString() !== args.documentUri ||
    document.version !== args.documentVersion ||
    !Number.isInteger(args.from) ||
    !Number.isInteger(args.to) ||
    args.from < 0 ||
    args.to <= args.from
  ) return null;

  const rawSource = document.getText();
  const normalizedSource = normalizedSourceFor(rawSource);
  if (
    args.to > normalizedSource.length ||
    normalizedSource.slice(args.from, args.to) !== args.expectedText
  ) return null;
  return vscodeRangeForNormalized(document, rawSource, { from: args.from, to: args.to });
};

export const revealNuiHoverSourceReference = async (
  value: unknown,
  viewIsCurrent: (document: vscode.TextDocument, args: NuiHoverRevealSourceReferenceArgs) => boolean
): Promise<void> => {
  if (!isNuiHoverRevealSourceReferenceArgs(value)) return;
  const args = value;
  const document = vscode.workspace.textDocuments.find((candidate) =>
    candidate.uri.toString() === args.documentUri
  );
  if (!document || !viewIsCurrent(document, args)) return;
  const range = currentNuiHoverReferenceRange(document, args);
  if (!range) return;

  const editor = await vscode.window.showTextDocument(document, { preview: false });
  const currentRange = currentNuiHoverReferenceRange(document, args);
  if (!currentRange || !viewIsCurrent(document, args) || editor.document !== document) return;
  editor.selection = new vscode.Selection(currentRange.start, currentRange.end);
  editor.revealRange(currentRange, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
};

export const createPreparedNuiHoverProvider = (environment: NuiPreparedHoverEnvironment): vscode.HoverProvider => ({
  provideHover(document, position, token) {
    if (document.uri.scheme !== "file" || !document.fileName.endsWith(".nui") || token.isCancellationRequested) return undefined;
    const rawSource = document.getText();
    const local = environment.sourceViewFor(document, rawSource);
    if (!local) return undefined;
    const normalizedOffset = local.normalizedOffset(document.offsetAt(position));
    const rangeFor = ({ from, to }: { from: number; to: number }) =>
      new vscode.Range(document.positionAt(local.rawOffset(from)), document.positionAt(local.rawOffset(to)));
    const hover = (result: { range: { from: number; to: number }; markdown: string }) =>
      new vscode.Hover(new vscode.MarkdownString(result.markdown), rangeFor(result.range));

    const role = local.themeRole(normalizedOffset);
    if (role) return hover({
      range: role.range,
      markdown: `Theme role: ${role.role}\n\nFollows the current Canvas theme. Choosing a color in the color picker converts this role to a fixed #RRGGBB color.`
    });
    const builtin = local.referenceNameBuiltin(normalizedOffset);
    if (builtin) return hover({ range: builtin.range, markdown: `\`\`\`nui\n${builtin.signature}\n\`\`\`` });
    const place = local.placeMirror(normalizedOffset);
    if (place) return hover(place);

    const graph = local.hasImports ? environment.graphViewFor?.(document, rawSource) : undefined;
    const exact = local.hasImports ? graph : local;
    const argument = exact?.localArgument(normalizedOffset);
    if (argument) return hover(argument);
    const numericInput = exact?.numericInput(normalizedOffset);
    if (numericInput) return hover(numericInput);
    const docs = exact?.moduleExportDocumentation(normalizedOffset);
    const docsMarkdown = docs && selectModuleDocumentationMarkdown(docs.documentation, environment.displayLanguageFor?.() ?? vscode.env?.language ?? "en");
    if (docs && docsMarkdown) return hover({ range: docs.range, markdown: docsMarkdown });

    const view = graph ?? local;
    const iterationBinder = exact?.iterationBinder(normalizedOffset);
    if (iterationBinder) return hover(iterationBinder);
    const computedField = view.computedRecord(normalizedOffset);
    if (computedField) return hover(computedField);
    const transformation = view.transformation(normalizedOffset);
    if (transformation) return hover(transformation);
    const target = view.geometry(normalizedOffset);
    const element = target && view.geometryElement(target.elementId);
    if (!target || !element) return undefined;
    const presentation = environment.presentationFor?.(document, rawSource, view, target.elementId) ??
      geometryHoverUnavailablePresentation(element);
    const markdown = new vscode.MarkdownString(geometryHoverMarkdown(presentation,
      reference => environment.referenceHrefFor?.(document, view, reference) ?? null));
    markdown.isTrusted = { enabledCommands: [nuiHoverRevealSourceReferenceCommand] };
    return new vscode.Hover(markdown, rangeFor(target.range));
  }
});
