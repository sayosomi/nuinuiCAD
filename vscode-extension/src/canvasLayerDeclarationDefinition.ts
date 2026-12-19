import type { CompiledDslDocument } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { basename } from "node:path";
import * as vscode from "vscode";
import { nativeShowQuickPick } from "./nativeQuickInput";
import { emptyEvaluationResult } from "../../src/geometry/evaluationEngine";
import { projectCanvasLayerPresentation } from "../../src/model/canvasLayerPresentation";
import type { VscodeCanvasLayerDeclarationDefinition } from "../../src/vscode/canvasLayerVisibilityProtocol";
import { normalizedSourceFor, vscodeRangeForNormalized } from "./sourceOffsetAdapter";

type DefinitionAuthority = {
  compiled: CompiledDslDocument;
  sourceRevision: number;
  graphRevision?: number;
  isCurrent: () => boolean;
  savedDependenciesAreCurrent: () => Promise<boolean>;
};

/** Re-resolve the ribbon target from the native Source snapshot. Visibility
 * values and writer targets are deliberately not navigation authority. */
export const showCanvasLayerDeclarationDefinition = async (
  document: vscode.TextDocument,
  message: VscodeCanvasLayerDeclarationDefinition,
  authority: DefinitionAuthority,
  isSessionCurrent: () => boolean,
  displayLanguage: string,
  targetViewColumn: (target: vscode.TextDocument) => vscode.ViewColumn | undefined
) => {
  const { compiled, graphRevision } = authority;
  const isCurrent = () => isSessionCurrent() && authority.isCurrent();
  const selection = message.selection;
  const normalized = compiled.spans.sourceMap.source;
  if (!isCurrent() || !isLastGoodDslDocument(compiled) ||
      message.sourceRevision !== authority.sourceRevision || message.graphRevision !== graphRevision ||
      message.normalizedSource !== normalized || !selection || typeof selection.name !== "string" ||
      (selection.kind !== "row" && selection.kind !== "group")) return;
  if (selection.kind === "row" && (
    !Number.isSafeInteger(selection.from) || !Number.isSafeInteger(selection.to) ||
    selection.from < 0 || selection.to <= selection.from ||
    (graphRevision !== undefined ? typeof selection.rowId !== "string" : selection.rowId !== undefined)
  )) return;

  const context = compiled.moduleRuntimeContext;
  if (graphRevision !== undefined && !context?.valid) return;
  const rootId = context?.rootDocumentId ?? compiled.moduleMaterialization?.rootDocumentId ?? message.documentUri;
  const documents = new Map([...context?.documentsById.entries() ?? []].map(([id, owner]) => [String(id), owner]));
  const elements = compiled.document.elements;
  const rows = projectCanvasLayerPresentation({
    rootDocumentId: rootId, compiledDocument: compiled, elements,
    moduleMaterialization: compiled.moduleMaterialization, evaluation: emptyEvaluationResult([]), sourceVisibility: true
  }).layers;
  const matching = rows.filter(row => !row.isDefault && row.name === selection.name && row.definition &&
    (selection.kind !== "row" ||
      (selection.rowId === undefined || row.id === selection.rowId) &&
      row.definition.nameRange.from === selection.from && row.definition.nameRange.to === selection.to));
  const locations = new Map<string, {
    uri: vscode.Uri;
    name: string;
    range: { from: number; to: number };
    labels: Set<string>;
    source: string;
    dependency: boolean;
  }>();
  for (const row of matching) {
    const identity = row.definition!;
    const owner = documents.get(identity.documentId);
    const dependency = identity.documentId !== rootId;
    if (dependency && (graphRevision === undefined || owner?.source.kind !== "dependency-saved")) return;
    const declarations = dependency ? owner?.sourceLexicalNamespace.layerDeclarations : compiled.sourceLexicalNamespace?.layerDeclarations;
    const declaration = declarations?.find(item => item.statementId === identity.statementId);
    const statement = declaration?.statement;
    const span = statement?.kind === "layerDeclaration" && !statement.configuration ? statement.namePhysicalSpan : undefined;
    const range = span?.segments.length === 1 ? span.segments[0] : undefined;
    const source = owner?.source.normalizedSource ?? normalized;
    if (!range || declaration?.name !== row.name || range.from !== identity.nameRange.from ||
        range.to !== identity.nameRange.to || (!dependency && (source !== normalized || span?.sourceRevision !== authority.sourceRevision))) return;
    const key = JSON.stringify([identity.documentId, identity.statementId]);
    const prior = locations.get(key);
    if (prior) {
      prior.labels.add(row.label);
    } else {
      locations.set(key, {
        uri: dependency ? vscode.Uri.parse(identity.documentId) : document.uri,
        name: declaration.name, range, labels: new Set([row.label]), source, dependency
      });
    }
  }
  if (!locations.size || (selection.kind === "row" && locations.size !== 1) ||
      !await authority.savedDependenciesAreCurrent() || !isCurrent()) return;

  let chosen = locations.keys().next().value;
  if (locations.size > 1) {
    const options = [...locations].map(([key, entry]) => {
      const line = entry.source.slice(0, entry.range.from).split("\n").length;
      const file = entry.uri.fsPath;
      return {
        key, label: `${entry.name} · ${basename(file)}:${line}`,
        description: [...entry.labels].join(", "), detail: file
      };
    });
    const option = await nativeShowQuickPick(options, {
      placeHolder: displayLanguage.toLowerCase().startsWith("ja") ? "移動するレイヤー定義を選択" : "Choose a layer definition",
      matchOnDescription: true, matchOnDetail: true
    });
    if (!option || !options.includes(option) || !isCurrent() ||
        !await authority.savedDependenciesAreCurrent() || !isCurrent()) return;
    chosen = option.key;
  }

  const location = chosen && locations.get(chosen);
  if (!location) return;
  let target = document;
  if (location.dependency) {
    try {
      target = await vscode.workspace.openTextDocument(location.uri);
    } catch {
      return;
    }
    if (!isCurrent() || target.isDirty || !await authority.savedDependenciesAreCurrent() || !isCurrent() || target.isDirty) return;
  }
  const raw = target.getText();
  if (!isCurrent() || normalizedSourceFor(raw) !== location.source) return;
  const viewColumn = targetViewColumn(target);
  if (viewColumn === undefined || !isCurrent()) return;
  await vscode.window.showTextDocument(target, {
    viewColumn, preserveFocus: false, preview: false,
    selection: vscodeRangeForNormalized(target, raw, location.range)
  });
};
