import * as vscode from "vscode";
import { coordinateOffsetConversionTitle, polarConversionTicketFor, VSCODE_CONVERT_POINT_TO_COORDINATE_COMMAND_ID } from "./coordinateOffsetConversionCommandFeature";
import { moveElementToGroupTitle, VSCODE_MOVE_ELEMENT_TO_GROUP_COMMAND_ID } from "./moveElementToGroupCommandFeature";
import { canExtractModuleSourceTargets, canInlineModuleSourceTargets } from "@nuinuicad/nui-language/document";
import { authoredFromPointGroupMoveOfferAt, canConvertOffsetToCoordinateAt, canConvertXyOffsetToPolarAt, geometryConstConversionDirectionAt, usesLocalModuleGraphForGeometryConstConversion, canRetargetGeometryReferenceAtSource, type CompiledDslDocument, type SourceSnapshot } from "@nuinuicad/nui-language";
import { normalizedOffsetFromRaw } from "./sourceOffsetAdapter";
import {
  referenceSpellingCommandId,
  referenceSpellingTitle,
  type ReferenceSpellingExecutionAuthority,
  type registerVscodeReferenceSpellingFeature
} from "./referenceSpellingCommandFeature";
import { conversionTicketFor, geometryConstConversionCommands, geometryConstConversionTitle } from "./geometryConstConversionCommandFeature";
import { projectExtractModuleSourceTargets, VSCODE_EXTRACT_MODULE_COMMAND_ID } from "./extractModuleCommandFeature";
import { projectInlineModuleSourceTargets, VSCODE_INLINE_MODULE_INSTANCE_COMMAND_ID } from "./inlineModuleCommandFeature";
import { VSCODE_GEOMETRY_REFERENCE_RETARGET_COMMAND_ID } from "./geometryReferenceRetargetCommandFeature";
import {
  sourceCoordinateRefactorsAt,
  VSCODE_COORDINATE_POINT_CONVERSION_ANGLE_DISTANCE_COMMAND_ID,
  VSCODE_COORDINATE_POINT_CONVERSION_XY_COMMAND_ID
} from "./coordinatePointConversionCommandFeature";

export const nuiRefactorCodeActionSelector: vscode.DocumentSelector = {
  language: "nui",
  scheme: "file"
};

// Older supported hosts can manufacture the same native child kind.
const moveKind = vscode.CodeActionKind.RefactorMove ?? vscode.CodeActionKind.Refactor?.append?.("move");

export const nuiRefactorCodeActionKinds: readonly vscode.CodeActionKind[] = [
  vscode.CodeActionKind.RefactorExtract,
  vscode.CodeActionKind.RefactorInline,
  ...(moveKind ? [moveKind] : []),
  vscode.CodeActionKind.RefactorRewrite
];

type RefactorCodeActionProviderHost = {
  activeModuleSourceEditor: () => vscode.TextEditor | undefined;
  currentSourceFor?: (document: vscode.TextDocument, includeGraphCoordinates: boolean) => {
    rawSource: string;
    source: SourceSnapshot;
    compiled: CompiledDslDocument | null;
    graphCoordinateCompiled?: CompiledDslDocument;
    conversionCompiled?: CompiledDslDocument;
    localModuleConstCompiled?: CompiledDslDocument;
    spellingAuthority?: ReferenceSpellingExecutionAuthority;
  } | null;
  displayLanguageFor?: () => string;
  referenceSpellingFor?: ReturnType<typeof registerVscodeReferenceSpellingFeature>["availableFor"];
};

const isWritableNuiDocument = (document: vscode.TextDocument): boolean =>
  document.languageId === "nui" &&
  document.uri.scheme === "file" &&
  document.fileName.endsWith(".nui") &&
  vscode.workspace.fs?.isWritableFileSystem(document.uri.scheme) !== false;

const activeSourceEditorFor = (document: vscode.TextDocument): vscode.TextEditor | undefined => {
  const editor = vscode.window.activeTextEditor;
  return editor && editor.document === document && isWritableNuiDocument(editor.document)
    ? editor
    : undefined;
};

const kindValueFor = (kind: vscode.CodeActionKind): string => {
  const value = (kind as unknown as { value?: unknown }).value;
  return typeof value === "string" ? value : String(kind);
};

const kindRequestedBy = (
  actionKind: vscode.CodeActionKind,
  only: vscode.CodeActionKind | undefined
): boolean => {
  if (!only) return true;
  const contains = (only as unknown as { contains?: (other: vscode.CodeActionKind) => boolean }).contains;
  if (typeof contains === "function") return contains.call(only, actionKind);
  const requested = kindValueFor(only);
  const action = kindValueFor(actionKind);
  return action === requested || action.startsWith(`${requested}.`);
};

const sameLocation = (left: vscode.Position, right: vscode.Position): boolean =>
  left.line === right.line && left.character === right.character;

const sameSelection = (left: vscode.Selection, right: vscode.Selection): boolean =>
  left === right || sameLocation(left.anchor, right.anchor) && sameLocation(left.active, right.active);

const titleFor = (key: "extract" | "inline" | "replace" | "xy" | "angle-distance", language: string): string => {
  const japanese = language.toLowerCase().startsWith("ja");
  if (japanese) {
    return {
      extract: "Moduleを抽出",
      inline: "Module instanceをインライン化",
      replace: "ジオメトリ参照を置換",
      xy: "XYオフセット…",
      "angle-distance": "角度と距離のオフセット…"
    }[key];
  }
  return {
    extract: "Extract Module",
    inline: "Inline Module Instance",
    replace: "Replace Geometry References",
    xy: "XY Offset…",
    "angle-distance": "Angle-Distance Offset…"
  }[key];
};

const actionFor = (
  operationTitle: string,
  kind: vscode.CodeActionKind,
  command: string,
  args?: unknown[]
): vscode.CodeAction => {
  const title = `nuinuiCAD: ${operationTitle.replace(/^(?:nuinuiCAD: )+/, "")}`;
  const action = new vscode.CodeAction(title, kind);
  action.command = { title, command, ...(args ? { arguments: args } : {}) };
  return action;
};

export const createNuiRefactorCodeActionProvider = ({
  activeModuleSourceEditor,
  referenceSpellingFor,
  currentSourceFor,
  displayLanguageFor = () => vscode.env?.language ?? "en"
}: RefactorCodeActionProviderHost): vscode.CodeActionProvider => ({
  provideCodeActions: (
    document,
    _range,
    context,
    token
  ): vscode.CodeAction[] => {
    if (!isWritableNuiDocument(document)) return [];
    const editor = activeSourceEditorFor(document);
    if (!editor) return [];

    const requested = (kind: vscode.CodeActionKind): boolean => kindRequestedBy(kind, context.only);
    const actions: vscode.CodeAction[] = [];
    let moveInsertAt = 0;
    let offerMove = true;
    let spelling: ReturnType<NonNullable<RefactorCodeActionProviderHost["referenceSpellingFor"]>> = [];

    const extractRequested = requested(vscode.CodeActionKind.RefactorExtract);
    const inlineRequested = requested(vscode.CodeActionKind.RefactorInline);
    const rewriteRequested = requested(vscode.CodeActionKind.RefactorRewrite);
    const moveRequested = !!moveKind && requested(moveKind);
    if (context.triggerKind === vscode.CodeActionTriggerKind.Invoke && !token?.isCancellationRequested &&
        (extractRequested || inlineRequested || rewriteRequested || moveRequested) && currentSourceFor &&
        activeModuleSourceEditor() === editor && !document.isClosed) {
      const version = document.version;
      const selection = editor.selection;
      const selections = editor.selections;
      const exact = currentSourceFor(document, rewriteRequested || moveRequested);
      const isCurrent = () => !token?.isCancellationRequested && !document.isClosed && document.version === version &&
        activeModuleSourceEditor() === editor && sameSelection(editor.selection, selection) &&
        editor.selections.length === selections.length && editor.selections.every((value, i) => sameSelection(value, selections[i]!));
      if (exact && isCurrent()) {
        const local = exact.compiled ? { ...exact, compiled: exact.compiled } : null;
        if (extractRequested && local) {
          const { targets } = projectExtractModuleSourceTargets(editor, local);
          if (canExtractModuleSourceTargets({ ...local, statementIds: targets })) actions.push(actionFor(
            titleFor("extract", displayLanguageFor()), vscode.CodeActionKind.RefactorExtract, VSCODE_EXTRACT_MODULE_COMMAND_ID
          ));
        }
        if (inlineRequested && local) {
          const { targets } = projectInlineModuleSourceTargets(editor, local);
          if (canInlineModuleSourceTargets({ ...local, targets })) actions.push(actionFor(
            titleFor("inline", displayLanguageFor()), vscode.CodeActionKind.RefactorInline, VSCODE_INLINE_MODULE_INSTANCE_COMMAND_ID
          ));
        }
        moveInsertAt = actions.length;
        const position = rewriteRequested || moveRequested
          ? normalizedOffsetFromRaw(exact.rawSource, document.offsetAt(selection.active)) : -1;
        const moveAuthority = exact.graphCoordinateCompiled ?? local?.compiled;
        if (moveRequested && moveAuthority) {
          const authoredOffer = authoredFromPointGroupMoveOfferAt(exact.source, moveAuthority, position);
          if (authoredOffer !== null) offerMove = authoredOffer && selections.length === 1 && selection.isEmpty;
        }
        if (rewriteRequested) {
          if (local && canRetargetGeometryReferenceAtSource({
            source: local.source,
            semantic: { sourceRevision: local.source.sourceRevision, compiled: local.compiled }
          }, position)) actions.push(actionFor(
            titleFor("replace", displayLanguageFor()), vscode.CodeActionKind.RefactorRewrite, VSCODE_GEOMETRY_REFERENCE_RETARGET_COMMAND_ID
          ));
          const coordinates = local && sourceCoordinateRefactorsAt(local.compiled, local.source, position);
          // Only the new symbolic XY route may use the existing exact graph
          // artifact. Keep the other #2105 listing rules on their local path.
          const graphCoordinates = !coordinates?.xy && exact.graphCoordinateCompiled
            ? sourceCoordinateRefactorsAt(exact.graphCoordinateCompiled, exact.source, position) : null;
          if (coordinates?.xy || (graphCoordinates?.xy && !graphCoordinates.absolute)) actions.push(actionFor(
            titleFor("xy", displayLanguageFor()), vscode.CodeActionKind.RefactorRewrite, VSCODE_COORDINATE_POINT_CONVERSION_XY_COMMAND_ID
          ));
          const polarCompiled = exact.graphCoordinateCompiled ?? local?.compiled;
          const polar = editor.selections.length === 1 && polarCompiled && canConvertXyOffsetToPolarAt(
            exact.source, polarCompiled, position, normalizedOffsetFromRaw(exact.rawSource, document.offsetAt(editor.selection.anchor))
          );
          if (polar || coordinates?.absolute) actions.push(actionFor(
            titleFor("angle-distance", displayLanguageFor()), vscode.CodeActionKind.RefactorRewrite,
            VSCODE_COORDINATE_POINT_CONVERSION_ANGLE_DISTANCE_COMMAND_ID, polar ? [polarConversionTicketFor(editor)] : undefined
          ));
          if (selections.length === 1) {
            const anchor = normalizedOffsetFromRaw(exact.rawSource, document.offsetAt(selection.anchor));
            const ticket = conversionTicketFor(editor);
            if (exact.conversionCompiled && canConvertOffsetToCoordinateAt(exact.source, exact.conversionCompiled, position, anchor)) actions.push(actionFor(
              coordinateOffsetConversionTitle(displayLanguageFor()), vscode.CodeActionKind.RefactorRewrite,
              VSCODE_CONVERT_POINT_TO_COORDINATE_COMMAND_ID, [ticket]
            ));
            const moduleGraph = exact.localModuleConstCompiled;
            const constCompiled = moduleGraph && usesLocalModuleGraphForGeometryConstConversion(exact.source, moduleGraph, position)
              ? moduleGraph : exact.conversionCompiled;
            const direction = constCompiled && geometryConstConversionDirectionAt(exact.source, constCompiled, position, anchor);
            if (direction) actions.push(actionFor(
              geometryConstConversionTitle(direction, displayLanguageFor()), vscode.CodeActionKind.RefactorRewrite,
              geometryConstConversionCommands[direction], [ticket]
            ));
          }
        }
        if (rewriteRequested && selections.length === 1 && exact.spellingAuthority && referenceSpellingFor) {
          spelling = referenceSpellingFor(editor, exact.rawSource, exact.spellingAuthority);
        }
        if (!isCurrent()) {
          actions.length = 0;
          spelling = [];
          offerMove = false;
        }
      }
    }

    if (offerMove && moveKind && moveRequested && activeModuleSourceEditor() === editor) {
      actions.splice(moveInsertAt, 0, actionFor(
        moveElementToGroupTitle(displayLanguageFor()),
        moveKind,
        VSCODE_MOVE_ELEMENT_TO_GROUP_COMMAND_ID
      ));
    }

    for (const { direction, ticket } of spelling) {
      actions.push(actionFor(
        referenceSpellingTitle(direction, displayLanguageFor()),
        vscode.CodeActionKind.RefactorRewrite,
        referenceSpellingCommandId[direction],
        [ticket]
      ));
    }
    return actions;
  }
});
