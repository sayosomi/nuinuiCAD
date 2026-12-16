import * as vscode from "vscode";
import type { NuiLanguageSession } from "@nuinuicad/nui-language";
import { mayHaveDslLocalArgumentAt, queryDslModuleExportDocumentationHoverTarget, queryDslReferenceNameBuiltinHoverTarget, selectModuleDocumentationMarkdown, type SourceSnapshot } from "@nuinuicad/nui-language";
import { currentCompiledSemanticSnapshotFor } from "@nuinuicad/nui-language/workspace";
import {
  geometryHoverMarkdown,
  geometryHoverPresentation,
  geometryHoverUnavailablePresentation,
  type GeometryHoverPresentation,
  type GeometryHoverReference
} from "../../src/geometry/geometryHoverPresentation";
import type { OpenSourceHoverView } from "./openDocumentAnalysisRegistry";
import type { NuiRuntimeEvaluationService } from "./runtimeEvaluationService";
import { activeVscodeMultiDocumentHost } from "./multiDocumentHost";
import {
  normalizedOffsetFromRaw,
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
};

export type NuiHoverSessionFor = (document: vscode.TextDocument) => NuiLanguageSession;
export type NuiHoverRuntimeEvaluationService = Pick<NuiRuntimeEvaluationService, "evaluateCurrent">;

const currentTargetFor = (
  rawSource: string,
  session: NuiLanguageSession,
  normalizedOffset: number
) => {
  if (session.getSource() !== rawSource) session.replaceSource(rawSource);
  const source: SourceSnapshot = {
    normalizedSource: normalizedSourceFor(rawSource),
    sourceRevision: session.getSourceRevision()
  };
  const target = session.hover(normalizedOffset);
  return target ? { source, target } : null;
};

const sameTarget = (
  left: { elementId: string; range: { from: number; to: number } },
  right: { elementId: string; range: { from: number; to: number } }
): boolean => left.elementId === right.elementId &&
  left.range.from === right.range.from &&
  left.range.to === right.range.to;

export const nuiHoverReferenceCommandUri = (
  args: NuiHoverRevealSourceReferenceArgs
): string => `command:${nuiHoverRevealSourceReferenceCommand}?${encodeURIComponent(JSON.stringify([args]))}`;

const referenceHrefFor = ({
  document,
  source,
  session,
  reference
}: {
  document: vscode.TextDocument;
  source: SourceSnapshot;
  session: NuiLanguageSession;
  reference: GeometryHoverReference;
}): string | null => {
  const range = session.hoverDeclarationRange(reference.elementId);
  if (!range) return null;
  const expectedText = source.normalizedSource.slice(range.from, range.to);
  if (!expectedText) return null;
  return nuiHoverReferenceCommandUri({
    documentUri: document.uri.toString(),
    documentVersion: document.version,
    from: range.from,
    to: range.to,
    expectedText
  });
};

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
  value: unknown
): Promise<void> => {
  if (!isNuiHoverRevealSourceReferenceArgs(value)) return;
  const args = value;
  const document = vscode.workspace.textDocuments.find((candidate) =>
    candidate.uri.toString() === args.documentUri
  );
  if (!document) return;
  const range = currentNuiHoverReferenceRange(document, args);
  if (!range) return;

  const editor = await vscode.window.showTextDocument(document, { preview: false });
  const currentRange = currentNuiHoverReferenceRange(document, args);
  if (!currentRange) return;
  editor.selection = new vscode.Selection(currentRange.start, currentRange.end);
  editor.revealRange(currentRange, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
};

export const createNuiHoverProvider = (
  sessionFor: NuiHoverSessionFor,
  runtimeEvaluation: NuiHoverRuntimeEvaluationService,
  displayLanguageFor: () => string = () => vscode.env?.language ?? "en"
): vscode.HoverProvider => ({
  provideHover: async (document, position, token) => {
    if (document.uri.scheme !== "file" || !document.fileName.endsWith(".nui")) return undefined;
    if (token.isCancellationRequested) return undefined;

    const rawSource = document.getText();
    const session = sessionFor(document);
    if (session.getSource() !== rawSource) session.replaceSource(rawSource);
    const rawOffset = document.offsetAt(position);
    const normalizedOffset = normalizedOffsetFromRaw(rawSource, rawOffset);
    const themeRole = session.themeRoleColors().find(({ range }) => normalizedOffset >= range.from && normalizedOffset < range.to);
    if (themeRole) {
      return new vscode.Hover(
        new vscode.MarkdownString(
          `Theme role: ${themeRole.role}\n\nFollows the current Canvas theme. Choosing a color in the color picker converts this role to a fixed #RRGGBB color.`
        ),
        vscodeRangeForNormalized(document, rawSource, themeRole.range)
      );
    }

    const referenceNameBuiltin = queryDslReferenceNameBuiltinHoverTarget({
      source: { normalizedSource: normalizedSourceFor(rawSource), sourceRevision: session.getSourceRevision() },
      position: normalizedOffset
    });
    if (referenceNameBuiltin) return new vscode.Hover(
      new vscode.MarkdownString(`\`\`\`nui\n${referenceNameBuiltin.signature}\n\`\`\``),
      vscodeRangeForNormalized(document, rawSource, referenceNameBuiltin.range)
    );
    const placeMirror = session.placeMirrorHover(normalizedOffset);
    if (placeMirror) {
      return new vscode.Hover(
        new vscode.MarkdownString(placeMirror.markdown),
        vscodeRangeForNormalized(document, rawSource, placeMirror.range)
      );
    }

    // The lexical check only gates graph access. The compiler still owns
    // whether this particular token is an accessible numeric input.
    let memberStart = rawOffset;
    while (memberStart > 0 && /[A-Za-z0-9_]/.test(rawSource[memberStart - 1]!)) memberStart -= 1;
    if (mayHaveDslLocalArgumentAt(rawSource, rawOffset)) {
      const documentVersion = document.version;
      const compiled = currentCompiledSemanticSnapshotFor(session);
      const graph = !compiled || compiled.compiled.statements.some(statement => statement.kind === "import")
        ? activeVscodeMultiDocumentHost() : null;
      const graphHover = graph ? await graph.localArgumentHoverFor(document, normalizedOffset) : null;
      if (graph && (token.isCancellationRequested || document.version !== documentVersion || document.getText() !== rawSource)) return undefined;
      const argument = graphHover?.handled ? graphHover.value : session.localArgumentHover(normalizedOffset);
      if (argument) return new vscode.Hover(
        new vscode.MarkdownString(argument.markdown),
        vscodeRangeForNormalized(document, rawSource, argument.range)
      );
    }
    // This is only a cheap routing check. Exact current compiler evidence
    // below still owns the accepted syntax, range, value and graph scope.
    const onInputMember = [".input.", "#input#"].some(prefix => memberStart >= prefix.length &&
      rawSource.slice(memberStart - prefix.length, memberStart) === prefix);
    const standalone = onInputMember ? currentCompiledSemanticSnapshotFor(session) : undefined;
    // Positive source-snapshot proof, not the graph host's transient status,
    // decides whether a standalone result is safe for this buffer.
    const localInput = Boolean(standalone && !standalone.compiled.statements.some(statement => statement.kind === "import"));
    const graphHost = onInputMember && !localInput ? activeVscodeMultiDocumentHost() : null;
    const inputDocumentVersion = document.version;
    const graphInput = graphHost ? await graphHost.numericConstructionInputHoverFor(document, normalizedOffset) : null;
    if (graphHost && (token.isCancellationRequested || document.version !== inputDocumentVersion || document.getText() !== rawSource)) return undefined;
    const numericInput = localInput
      ? session.numericConstructionInputHover(normalizedOffset)
      : graphInput?.handled ? graphInput.value : null;
    if (numericInput) {
      return new vscode.Hover(
        new vscode.MarkdownString(numericInput.markdown),
        vscodeRangeForNormalized(document, rawSource, numericInput.range)
      );
    }

    // Only a member-shaped caret routes to static Module documentation.
    // This lexical check does not authorize a hover or evaluate its value.
    const normalizedSource = normalizedSourceFor(rawSource);
    const lineStart = normalizedSource.lastIndexOf("\n", normalizedOffset - 1) + 1;
    const memberPrefix = normalizedSource.slice(lineStart, normalizedOffset);
    if (/\.[\p{L}\p{N}\p{M}_]*$/u.test(memberPrefix)) {
      const documentVersion = document.version;
      const semantic = currentCompiledSemanticSnapshotFor(session);
      const graphHost = !semantic || semantic.compiled.statements.some(statement => statement.kind === "import")
        ? activeVscodeMultiDocumentHost() : null;
      const graphResult = graphHost ? await graphHost.moduleExportDocumentationHoverFor(document, normalizedOffset) : null;
      const result = graphResult
        ? (graphResult.handled ? graphResult.value : null)
        : semantic && queryDslModuleExportDocumentationHoverTarget({
            source: { normalizedSource, sourceRevision: semantic.sourceRevision },
            position: normalizedOffset, semantic
          });
      if (token.isCancellationRequested || document.version !== documentVersion || document.getText() !== rawSource) return undefined;
      const markdown = result && selectModuleDocumentationMarkdown(result.documentation, displayLanguageFor());
      if (result && markdown) return new vscode.Hover(
        new vscode.MarkdownString(markdown),
        vscodeRangeForNormalized(document, rawSource, result.range)
      );
    }

    const computedField = session.computedRecordHover(normalizedOffset);
    if (computedField) {
      return new vscode.Hover(
        new vscode.MarkdownString(computedField.markdown),
        vscodeRangeForNormalized(document, rawSource, computedField.range)
      );
    }

    const transformation = session.transformationHover(normalizedOffset);
    if (transformation) {
      return new vscode.Hover(
        new vscode.MarkdownString(transformation.markdown),
        vscodeRangeForNormalized(document, rawSource, transformation.range)
      );
    }

    const current = currentTargetFor(rawSource, session, normalizedOffset);
    if (!current) return undefined;

    const documentKey = document.uri.toString();
    const documentVersion = document.version;
    const snapshot = await runtimeEvaluation.evaluateCurrent({
      documentKey,
      documentVersion,
      source: current.source,
      session,
      isCancelled: () => token.isCancellationRequested
    });
    if (token.isCancellationRequested) return undefined;

    const latestRawSource = document.getText();
    if (document.version !== documentVersion || latestRawSource !== rawSource) return undefined;
    const latest = currentTargetFor(latestRawSource, session, normalizedOffset);
    if (!latest ||
      latest.source.sourceRevision !== current.source.sourceRevision ||
      !sameTarget(latest.target, current.target)) return undefined;

    let presentation: GeometryHoverPresentation;
    if (!snapshot) {
      const semanticElement = latest.target.elementId;
      const currentCompiled = currentCompiledSemanticSnapshotFor(session)?.compiled;
      const element = currentCompiled?.document?.elements.find((candidate) => candidate.id === semanticElement);
      if (!element) return undefined;
      presentation = geometryHoverUnavailablePresentation(element);
    } else {
      const element = snapshot.compiled.document.elements.find((candidate) => candidate.id === latest.target.elementId);
      if (!element) return undefined;
      presentation = geometryHoverPresentation(element, snapshot.evaluation);
    }

    const markdown = new vscode.MarkdownString(geometryHoverMarkdown(
      presentation,
      (reference) => referenceHrefFor({
        document,
        source: latest.source,
        session,
        reference
      })
    ));
    markdown.isTrusted = { enabledCommands: [nuiHoverRevealSourceReferenceCommand] };
    return new vscode.Hover(
      markdown,
      vscodeRangeForNormalized(document, latestRawSource, latest.target.range)
    );
  }
});

/** Registered Host path: query only the projection already published for
 * this exact open Source. Never create analysis or arrange an evaluation. */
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
      markdown: `Theme role: \`${role.role}\`\n\nFollows the current Canvas theme. Choosing a color in the color picker converts this role to a fixed #RRGGBB color.`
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
