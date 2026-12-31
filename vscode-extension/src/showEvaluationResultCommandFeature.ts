import { evaluateOutputNumericInspection } from "../../src/output/outputCore";
import {calculationOnlyInspectionEndpoint,calculationOnlyQueryEndpointFor} from "../../src/geometry/calculationOnlyQuery";
import { queryDslGeneratedLegacyRangeTarget, prepareSelectedGeneratedLegacyCoordinateExcerpt, propertyBindingOccurrenceKey } from "@nuinuicad/nui-language";
import { generatedLegacyRangeSelectorFor, sameGeneratedLegacyRangeSelector, type GeneratedLegacyRangeSelector } from "../../src/geometry/generatedLegacyRangeInspection";
import { isSavedModuleRangeConstCaret, queryDslLocalModuleRangeConstInstances, queryDslSavedModuleRangeConstInstances } from "@nuinuicad/nui-language";
import { localLoopInspectionSelectorFor, type LocalLoopInspectionResult, type LocalLoopInspectionSelector } from "../../src/scalars/localLoopInspectionCapture";
import { orderedModuleLoopBatchRows, sameLocalLoopInspectionSelector, sameModuleLoopInspectionBatchSelector, parseModuleLoopInspectionBatchSelector, type ModuleLoopInspectionBatchSelector } from "../../src/scalars/localLoopInspectionPayload";
import * as vscode from "vscode";
import {
  queryDslConditionEvaluationResult,
  queryDslDrawableNumericEvaluationResult,
  queryDslDrawableNumericLiteralEvaluationResult,
  queryDslDrawablePropertyEvaluationResult,
  queryDslSelectedLegacyNumericEvaluationResult,
  queryDslTextRawNumericEvaluationResult, readDslTextRawNumericInspectionRow,
  queryDslTransformationNumericEvaluationResult,
  queryDslOutputNumericEvaluationResult,
  queryDslEvaluationResult,
  queryDslGraphExampleEvaluationResult,
  queryDslGraphPublicValueEvaluationResult,
  queryDslGeneratedOuterConstEvaluationResult,
  queryDslLocalRangeInspectionSite,
  queryDslDrawableEvaluationResult,
  queryDslGraphDrawableEvaluationResult,
  queryDslDirectConstructionEvaluationResult,
  queryDslOrdinaryConstructionOperandEvaluationResult,
  queryDslGraphOrdinaryConstructionOperandEvaluationResult,
  queryDslGraphMaterializedModuleGeometryOperandEvaluationResult,
  queryDslMaterializedGeometryOperandEvaluationResult,
  queryDslLocalImmutablePointEvaluationResult,
  queryDslGraphImmutableGeometryEvaluationResult,
  selectDslEvaluationResultCandidate,
  selectModuleDocumentationMarkdown,
  readDslConditionEvaluationResult,
  readDslEvaluationResult,
  readDslDrawableNumericLiteralInspectionRows,
  readDslDrawablePropertyInspectionRows,
  readDslSelectedLegacyNumericInspectionRow,
  readDslScalarInspectionRows,
  readDslTransformationNumericInspection,
  geometryValueOccurrenceKey,
  materializedRuntimeElementId,
  type ScalarInspectionSelector,
  type NuiEvaluableDocumentSnapshot,
  type NuiLanguageSession
} from "@nuinuicad/nui-language";
import { graphExampleBezierStartAngle, graphExampleImmutablePointEvaluationResultRows, directConstructionEvaluationResultRows, drawableEvaluationResultRows, geometryLengthKindFor, immutablePointEvaluationResultRows, immutableLinearEvaluationResultRows, ordinaryLineOperandEvaluationResultRows, materializedLinearOperandEvaluationResultRows, materializedPointOperandEvaluationResultRows, segmentPointOperandEvaluationResultRows, type DrawableResultRow, type GeometryLengthKind } from "../../src/geometry/geometryEvaluationResultPresentation";
import { sameScalarInspectionSelector } from "../../src/scalars/scalarInspection";
import { nativeCreateQuickPick } from "./nativeQuickInput";
import { forGroupGeneratedElementId } from "../../src/geometry/forGroupExpansion";
import { createNuiRuntimeEvaluationService, sameSelectedModuleInstances, type NuiRuntimeEvaluationServiceDependencies,
  type NuiRuntimeEvaluationSnapshot } from "./runtimeEvaluationService";
import { normalizedSourceFor } from "./sourceOffsetAdapter";
import type { VscodeGraphScalarEvaluationAuthority, VscodeMultiDocumentHost } from "./multiDocumentHost";

export const VSCODE_SHOW_EVALUATION_RESULT = "nuinuiCAD.showEvaluationResult";

type Authority = { host: object; rootGeneration: number; session: NuiLanguageSession;
  graphAuthority?: VscodeGraphScalarEvaluationAuthority };
type Options = {
  activeSourceEditor: () => vscode.TextEditor | undefined;
  inspectTypeScript?: () => boolean;
  authorityFor: (document: vscode.TextDocument) => Authority | null;
  rustProcessOwner: NuiRuntimeEvaluationServiceDependencies["rustProcessOwner"];
  language: () => string;
  publishedRootsForDependency?: VscodeMultiDocumentHost["publishedScalarInspectionRootsForDependency"];
};

type Capture = Authority & {
  document: vscode.TextDocument;
  documentKey: string;
  documentVersion: number;
  raw: string;
  semantic: Pick<NuiEvaluableDocumentSnapshot, "sourceRevision" | "sourceText" | "compiled"> &
    Partial<Pick<NuiEvaluableDocumentSnapshot, "documentRevision" | "compiledDocumentRevision">>;
};

const sameSemantic = (a: Capture["semantic"], b: Capture["semantic"] | null) =>
  b !== null && a.compiled === b.compiled && a.sourceRevision === b.sourceRevision &&
  a.documentRevision === b.documentRevision && a.compiledDocumentRevision === b.compiledDocumentRevision &&
  a.sourceText === b.sourceText;

const sameCapture = (a: Capture, b: Capture) =>
  a.document === b.document && a.documentVersion === b.documentVersion && a.raw === b.raw &&
  a.host === b.host && a.rootGeneration === b.rootGeneration && a.session === b.session &&
  a.graphAuthority?.snapshot === b.graphAuthority?.snapshot &&
  (!a.graphAuthority || a.graphAuthority.isCurrent()) &&
  sameSemantic(a.semantic, b.semantic);

type ResultItem = vscode.QuickPickItem & { copy: string };
type ReasonItem = vscode.QuickPickItem & { copy?: never };
type Item = ResultItem | ReasonItem;
type LoopInstance = { runtimeId: string; leafName: string; displayPath: string };

// Success producers never construct native picker items or add a prefix.
type SuccessRow = { valueLabel: string; explanation: string; rawCopy: string; documentationDetail?: string };

const displayText = (text: string): string => text
  .replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, character => {
    const code = character.codePointAt(0)!;
    return code <= 0xffff ? `\\u${code.toString(16).padStart(4, "0")}` : `\\u{${code.toString(16)}}`;
  })
  .replace(/\$(?=\()/g, "\\u0024");

const numberText = (number: number): string => Object.is(number, -0) ? "-0" : String(number);

const publishableResult = (row: SuccessRow, matchedInstanceName?: string): ResultItem => {
  const equation = "= " + displayText(row.explanation);
  return {
    ...(matchedInstanceName === undefined ? { label: row.valueLabel, description: equation } : {
      // Equal labels prevent native fuzzy ranking from moving a matching value ahead of earlier iterations.
      label: displayText(matchedInstanceName), description: `${row.valueLabel} ${equation}`, alwaysShow: true
    }),
    copy: row.rawCopy,
    ...(row.documentationDetail ? { detail: displayText(row.documentationDetail) } : {})
  };
};

const successRowFor = (
  value: { kind: "number"; value: number } | { kind: "boolean"; value: boolean } | { kind: "string"; value: string },
  description: { expression: string } | { field: string }
): SuccessRow => {
  const copy = value.kind === "number" ? numberText(value.value) : String(value.value);
  return {
    valueLabel: value.kind === "string" ? displayText(JSON.stringify(value.value)) : copy,
    explanation: "expression" in description ? description.expression : description.field,
    rawCopy: copy
  };
};

const loopMemberLabel = (member: NonNullable<LocalLoopInspectionResult["rows"][number]["member"]>) =>
  member.kind === "none" ? "none" : member.kind === "choice" ? `@${member.value}`
    : successRowFor(member, { expression: "" }).valueLabel;

const drawableFields = {
  en: { coordinates: "Coordinates", x: "x", y: "y", radius: "Radius", start: "Start point",
    end: "End point", center: "Center point", anchor: "Anchor", origin: "Origin", startAngleDeg: "Start angle",
    endAngleDeg: "End angle", sweepAngleDeg: "Sweep angle", startRadiusAngleDeg: "Start radius angle",
    endRadiusAngleDeg: "End radius angle", closed: "Closed", text: "Text", fontSize: "Font size",
    angleDeg: "Angle", widthMm: "Width", heightMm: "Height" },
  ja: { coordinates: "座標", x: "x", y: "y", radius: "半径", start: "始点", end: "終点",
    center: "中心点", anchor: "基準座標", origin: "基準座標", startAngleDeg: "始点角度", endAngleDeg: "終点角度",
    sweepAngleDeg: "回転角", startRadiusAngleDeg: "始点半径角度", endRadiusAngleDeg: "終点半径角度", closed: "閉じているか",
    text: "文字列", fontSize: "文字サイズ", angleDeg: "角度", widthMm: "幅", heightMm: "高さ" }
} satisfies Record<"en" | "ja", Record<Exclude<DrawableResultRow["field"], "length">, string>>;

const lengthLabels = {
  en: { array: "Array length", line: "Line length", arc: "Arc length", curve: "Curve length",
    path: "Path length", geometry: "Geometry length" },
  ja: { array: "配列の長さ", line: "直線の長さ", arc: "円弧の長さ", curve: "曲線の長さ",
    path: "パスの長さ", geometry: "図形の長さ" }
} satisfies Record<keyof typeof drawableFields, Record<GeometryLengthKind | "array" | "geometry", string>>;

type ResultLocale = keyof typeof lengthLabels;

const successRowForLength = (value: number, kind: GeometryLengthKind | "array" | "geometry",
  locale: ResultLocale, expression?: string): SuccessRow => {
  const rawCopy = numberText(value);
  const label = lengthLabels[locale][kind];
  return { rawCopy, valueLabel: kind === "array" ? rawCopy : rawCopy + " mm",
    explanation: expression === undefined ? label : `${label} (${expression})` };
};

type SelectedInspectionRow = NonNullable<ReturnType<typeof readDslScalarInspectionRows>>[number];
const successRowForSelectedInspection = (row: SelectedInspectionRow,
  evaluation: NuiRuntimeEvaluationSnapshot["evaluation"], locale: ResultLocale): SuccessRow => {
  const length = row.lengthPresentation;
  if (!length || row.value.kind !== "number") return successRowFor(row.value, { expression: row.expression });
  if (length.kind === "array") return successRowForLength(row.value.value, "array", locale, row.expression);
  let concrete: string | undefined;
  if (length.kind === "drawable") {
    const geometry = evaluation.computedGeometry.get(length.elementId);
    if (geometry?.elementId === length.elementId) concrete = geometry.kind;
  } else if (length.kind === "geometryValue") {
    const key = geometryValueOccurrenceKey(length.occurrence);
    const entry = evaluation.computedGeometryValues?.get(key);
    if (entry && geometryValueOccurrenceKey(entry.occurrence) === key) concrete = entry.value.kind;
  }
  const kind = geometryLengthKindFor(concrete) ?? "geometry";
  if (row.indexedGeometryLength) {
    const rawCopy = numberText(row.value.value);
    return { rawCopy, valueLabel: rawCopy + "mm", explanation: `${row.expression} (${lengthLabels[locale][kind]})` };
  }
  return successRowForLength(row.value.value, kind, locale, row.expression);
};

const successRowForDrawable = (row: DrawableResultRow, locale: ResultLocale): SuccessRow => {
  if (row.field === "length") return successRowForLength(row.value, row.lengthKind, locale);
  const description = drawableFields[locale][row.field];
  const value = row.value;
  if (typeof value === "number") return successRowFor({ kind: "number", value }, { field: description });
  if (typeof value === "boolean") return successRowFor({ kind: "boolean", value }, { field: description });
  if (typeof value === "string") return successRowFor({ kind: "string", value }, { field: description });
  const copy = `(${numberText(value[0])}, ${numberText(value[1])})`;
  return { valueLabel: copy, explanation: description, rawCopy: copy };
};

const messages = {
  en: {
    title: "Show Evaluation Result", busy: "Calculating…", close: "Close", rootPick: "Select the Source that calls this Module",
    unavailable: "The current Source document is not ready for evaluation.",
    unsupported: "Place the cursor on a supported const name, drawable name, or expression token, such as a coordinate or transformation argument.",
    noValue: "No current evaluated value is available.",
    more: "More…", iteration: "Iteration", limit: "Only the first values within the inspection limit are shown.",
    unreached: "Some iterations did not reach this expression.", failed: "Evaluation failed in some iterations."
  },
  ja: {
    title: "計算結果を表示", busy: "計算中…", close: "閉じる", rootPick: "このModuleを呼び出すSourceを選択",
    unavailable: "現在のソースは計算できる状態ではありません。",
    unsupported: "対応する図形やconstの名前、または座標や変形の引数など、式のトークンにカーソルを置いてください。",
    noValue: "現在の計算結果を取得できませんでした。",
    more: "さらに表示…", iteration: "反復", limit: "表示できる上限までの結果です。",
    unreached: "この式に到達しなかった反復があります。", failed: "計算に失敗した反復があります。"
  }
} as const;

const snapshotMatches = (capture: Capture, result: NuiRuntimeEvaluationSnapshot) =>
  result.compiled === capture.semantic.compiled &&
  result.proof.documentKey === capture.documentKey &&
  result.proof.documentVersion === capture.documentVersion &&
  result.proof.normalizedSource === capture.semantic.sourceText &&
  result.proof.sourceRevision === capture.semantic.sourceRevision &&
  result.proof.graph === capture.graphAuthority?.snapshot &&
  result.proof.documentRevision === capture.semantic.documentRevision &&
  result.proof.compiledDocumentRevision === capture.semantic.compiledDocumentRevision;

export const registerVscodeShowEvaluationResultFeature = ({
  activeSourceEditor, authorityFor, rustProcessOwner, language, publishedRootsForDependency, inspectTypeScript
}: Options): vscode.Disposable => {
  let disposed = false;
  let closeActive: (() => void) | undefined;
  let flight: {
    captured: Capture; selector?: ScalarInspectionSelector; allowRustFallback: boolean; requireNativeWireReceipt: boolean;
    calculationOnlyQueryEndpointId?: string;
    loop?: LocalLoopInspectionSelector;
    batch?: ModuleLoopInspectionBatchSelector;
    generated?: GeneratedLegacyRangeSelector;
    externalDocument?: vscode.TextDocument;
    selectedModuleInstanceIds?: readonly string[];
    waiter: () => boolean; joinable: boolean; result: Promise<NuiRuntimeEvaluationSnapshot | undefined>;
  } | undefined;
  let graphBoundary: Promise<void> | undefined;
  const atGraphBoundary = <T>(operation: () => Promise<T>): Promise<T> => {
    const result = (graphBoundary ?? Promise.resolve()).then(operation);
    const settled = result.then(() => undefined, () => undefined);
    graphBoundary = settled;
    void settled.then(() => { if (graphBoundary === settled) graphBoundary = undefined; });
    return result;
  };

  const capture = (document: vscode.TextDocument): Capture | null => {
    if (!vscode.workspace.textDocuments.includes(document)) return null;
    const authority = authorityFor(document);
    if (!authority) return null;
    const raw = document.getText();
    if (authority.session.getSource() !== raw) return null;
    const graph = authority.graphAuthority;
    const semantic = graph ? {
      compiled: graph.compiled,
      sourceText: graph.snapshot.graph.rootSource.normalizedSource,
      sourceRevision: graph.snapshot.graph.rootSource.sourceRevision
    } : authority.session.runtimeEvaluationSnapshot();
    if (!semantic || semantic.sourceText !== normalizedSourceFor(raw) ||
        (graph ? !graph.isCurrent() : !!semantic.compiled.moduleRuntimeContext)) return null;
    return { ...authority, document, documentKey: document.uri.toString(), documentVersion: document.version, raw, semantic };
  };

  const proofIsCurrent = (proof: Capture): boolean => {
    if (disposed || proof.document.version !== proof.documentVersion ||
        !vscode.workspace.textDocuments.includes(proof.document) || proof.document.getText() !== proof.raw) return false;
    if (proof.graphAuthority) return proof.graphAuthority.isCurrent();
    const current = authorityFor(proof.document);
    return current?.host === proof.host && current.session === proof.session &&
      current.rootGeneration === proof.rootGeneration && !current.graphAuthority &&
      sameSemantic(proof.semantic, current.session.runtimeEvaluationSnapshot());
  };

  const start = (
    captured: Capture, selector: ScalarInspectionSelector | undefined,
    allowRustFallback: boolean, waiter: () => boolean, selectedModuleInstanceIds?: readonly string[],
    localLoopInspection?: { caret: { line: number; character: number }; selector: LocalLoopInspectionSelector },
    moduleLoopInspection?: NonNullable<Parameters<ReturnType<typeof createNuiRuntimeEvaluationService>["evaluateCurrent"]>[0]["moduleLoopInspection"]>,
    externalDocument?: vscode.TextDocument,
    graphSelectedCaret?: { line: number; character: number },
    generatedLegacyRange?: { caret: { line: number; character: number }; selector: GeneratedLegacyRangeSelector },
    calculationOnlyQueryEndpointId?: string,
    requireNativeWireReceipt = false
  ): NonNullable<typeof flight> => {
    const service = createNuiRuntimeEvaluationService({
      rustProcessOwner,
      isDocumentCurrent: (key, version) => key === captured.documentKey &&
        version === captured.documentVersion && proofIsCurrent(captured)
    });
    const graph = captured.graphAuthority;
    const run = async (): Promise<NuiRuntimeEvaluationSnapshot | undefined> => {
      const requestCurrent = (): boolean => {
        if (!active.joinable || !active.waiter() || !proofIsCurrent(captured)) {
          active.joinable = false;
          return false;
        }
        return true;
      };
      const verify = async (): Promise<boolean> => {
        if (!graph) return true;
        if (requestCurrent() && await graph.verifySaved(requestCurrent) && requestCurrent()) return true;
        active.joinable = false;
        return false;
      };
      if (graph && !await verify()) return undefined;
      const evaluated = await service.evaluateCurrent({
        documentKey: captured.documentKey,
        documentVersion: captured.documentVersion,
        source: { sourceRevision: captured.semantic.sourceRevision, normalizedSource: captured.semantic.sourceText },
        session: captured.session,
        ...(graph ? { graphAuthority: graph } : {}),
        ...(allowRustFallback ? {} : { allowRustFallback: false }),
        ...(requireNativeWireReceipt ? { requireNativeWireReceipt: true } : {}),
        ...(selector ? { inspectionSelector: selector } : {}),
        ...(calculationOnlyQueryEndpointId?{calculationOnlyQueryEndpointId}:{}),
        ...(graphSelectedCaret ? { graphSelectedCaret } : {}),
        ...(localLoopInspection ? { localLoopInspection } : {}),
        ...(moduleLoopInspection ? { moduleLoopInspection } : {}),
        ...(generatedLegacyRange ? { generatedLegacyRange } : {}),
        ...(selectedModuleInstanceIds ? { selectedModuleInstanceIds } : {})
      });
      if (graph && (!evaluated || !await verify())) {
        active.joinable = false;
        return undefined;
      }
      return evaluated;
    };
    const result = (graph ? atGraphBoundary(run) : Promise.resolve().then(run)).catch(() => {
      active.joinable = false;
      return undefined;
    }).finally(() => {
      service.dispose();
      if (flight?.result === result) flight = undefined;
    });
    const active = {
      captured, selector, allowRustFallback, requireNativeWireReceipt, waiter, joinable: true, result, selectedModuleInstanceIds, calculationOnlyQueryEndpointId,
      loop: localLoopInspection?.selector, batch: moduleLoopInspection?.selector, generated: generatedLegacyRange?.selector, externalDocument
    };
    flight = active;
    return active;
  };

  const command = vscode.commands.registerCommand(VSCODE_SHOW_EVALUATION_RESULT, async () => {
    closeActive?.();
    if (disposed) return;
    if (inspectTypeScript?.()) return;

    const editor = activeSourceEditor();
    if (!editor || editor.document.languageId !== "nui" || editor.document.uri.scheme !== "file" ||
        !editor.document.fileName.endsWith(".nui")) return;
    const { document } = editor;
    const { line, character } = editor.selection.active;
    const version = document.version;
    const displayLanguage = language();
    const locale = displayLanguage.startsWith("ja") ? "ja" : "en";
    const text = messages[locale];
    const picker = nativeCreateQuickPick<Item>();
    picker.title = text.title;
    picker.canSelectMany = false;
    const listeners: vscode.Disposable[] = [];
    let closed = false;
    let accepting = false;
    let ready: ReadonlySet<Item> | undefined;
    let reason: ReasonItem | undefined;
    let more: ReasonItem | undefined;
    let showNextPage: (() => void) | undefined;
    let proof: Capture | null = null;
    type Candidate = NonNullable<ReturnType<NonNullable<Options["publishedRootsForDependency"]>>>[number];
    let selectedRoot: Candidate | undefined;
    let choices: ReadonlyMap<Item, Candidate> | undefined;
    let resolveRoot: ((candidate?: Candidate) => void) | undefined;

    const close = () => {
      if (closed) return;
      closed = true;
      resolveRoot?.();
      resolveRoot = undefined;
      choices = undefined;
      if (closeActive === close) closeActive = undefined;
      for (const listener of listeners.splice(0)) listener.dispose();
      picker.hide();
      picker.dispose();
    };
    closeActive = close;
    const selectionIsCurrent = () => {
      const current = activeSourceEditor();
      return !closed && !disposed && closeActive === close && current === editor &&
        current.document === document && document.version === version &&
        current.selection.active.line === line && current.selection.active.character === character &&
        (!selectedRoot || selectedRoot.isCurrent());
    };
    const cancelIfStale = () => {
      if (!selectionIsCurrent() || (proof && !proofIsCurrent(proof))) close();
    };
    const publish = (publication: { kind: "success"; rows: readonly SuccessRow[] } |
      { kind: "reason"; detail: string }) => {
      let items: readonly Item[];
      if (publication.kind === "success") {
        items = publication.rows.map(row => publishableResult(row));
        ready = new Set(items);
        reason = undefined;
      } else {
        ready = undefined;
        reason = { label: text.close, detail: publication.detail };
        items = [reason];
      }
      picker.busy = false;
      picker.placeholder = undefined;
      picker.items = items;
      picker.activeItems = items.slice(0, 1);
    };
    const setResults = (rows: readonly SuccessRow[]) => publish({ kind: "success", rows });
    const setReason = (detail: string) => publish({ kind: "reason", detail });
    const setLoopResults = (
      result: Pick<LocalLoopInspectionResult, "rows" | "status" | "failed" | "unreached">,
      expression: string, memberType?: NonNullable<LocalLoopInspectionSelector["collection"]>["valueType"],
      instances?: readonly LoopInstance[]
    ) => {
      const notices = [
        ...(result.status === "truncated" ? [text.limit] : []),
        ...(result.unreached ? [text.unreached] : []),
        ...(result.failed ? [text.failed] : [])
      ];
      if (!result.rows.length) return setReason([text.noValue, ...notices].join(" "));
      const warning: ReasonItem | undefined = notices.length ? { label: notices.join(" "), alwaysShow: true } : undefined;
      let visible: ResultItem[] = [];
      let nameFilter: string | undefined;
      const allRowIndexes = result.rows.map((_, index) => index);
      let rowIndexes = allRowIndexes;
      const hasMultipleInstances = instances && new Set(instances.map(instance => instance.runtimeId)).size > 1;
      const rowsByLeaf = new Map<string, number[]>();
      if (hasMultipleInstances) instances.forEach(({ leafName }, index) => {
        const indexes = rowsByLeaf.get(leafName);
        if (indexes) indexes.push(index);
        else rowsByLeaf.set(leafName, [index]);
      });
      const distinguish = instances || result.rows.length > 1 || result.rows[0]!.ordinal !== 0 || notices.length > 0;
      const showOrdinalOnly = typeof memberType === "object" &&
        (memberType.kind === "recordField" || memberType.kind === "geometryMember");
      const isCurrent = () => selectionIsCurrent() && !!proof && proofIsCurrent(proof);
      const publishNextPage = () => {
        const first = visible.length;
        for (const index of rowIndexes.slice(first, first + 20)) {
          const row = result.rows[index]!;
          const instance = instances?.[index];
          const prefix = instance ? `${instance.displayPath} · ` : "";
          const success = successRowFor(row.value, { expression });
          visible.push(publishableResult({
            ...success,
            ...(distinguish ? { documentationDetail: row.path
              ? `${prefix}${text.iteration} ${row.path.map(step => step.ordinal + 1).join(" / ")} (${row.path.map((step, index, path) => index === path.length - 1 && row.member
                ? loopMemberLabel(row.member) : numberText(step.binder)).join(" / ")})`
              : showOrdinalOnly ? `${prefix}${text.iteration} ${row.ordinal + 1}`
                : `${prefix}${text.iteration} ${row.ordinal + 1} (${row.member
                  ? loopMemberLabel(row.member) : numberText(row.binder)})` } : {})
          }, nameFilter));
        }
        more = visible.length < rowIndexes.length ? { label: text.more, alwaysShow: true } : undefined;
        ready = new Set(visible);
        picker.busy = false;
        picker.placeholder = undefined;
        picker.items = [...visible, ...(more ? [more] : []), ...(warning ? [warning] : [])];
        picker.activeItems = visible.slice(first, first + 1);
      };
      showNextPage = () => isCurrent() ? publishNextPage() : close();
      if (!hasMultipleInstances) return showNextPage();
      const applyNameFilter = (input: string, initial = false) => {
        if (!isCurrent()) return close();
        const query = input.trim();
        const matching = rowsByLeaf.get(query);
        const nextName = matching ? query : undefined;
        if (!initial && query && nextName === nameFilter) return;
        nameFilter = nextName;
        rowIndexes = matching ?? allRowIndexes;
        visible = [];
        publishNextPage();
      };
      listeners.push(picker.onDidChangeValue(input => applyNameFilter(input)));
      applyNameFilter(picker.value, true);
    };
    listeners.push(
      picker.onDidHide(close),
      picker.onDidAccept(() => {
        if (accepting || closed || picker.busy || picker.selectedItems.length !== 1) return;
        const selected = picker.selectedItems[0]!;
        if (choices) {
          const choice = choices.get(selected);
          if (choice && selectionIsCurrent() && choice.isCurrent()) resolveRoot?.(choice);
          else close();
          return;
        }
        if (selected === reason) return close();
        if (selected === more) {
          if (!selectedRoot) return showNextPage?.();
          const captured = proof;
          const graph = captured?.graphAuthority;
          if (!captured || !graph) return close();
          const current = () => selectionIsCurrent() && proofIsCurrent(captured);
          accepting = true;
          return atGraphBoundary(async () => {
            if (!current() || !await graph.verifySaved(current) || !current()) return close();
            if (selected === more) showNextPage?.();
          }).catch(close).finally(() => { accepting = false; });
        }
        if (!ready?.has(selected) || selected.copy === undefined) return;
        accepting = true;
        const captured = proof;
        const current = () => selectionIsCurrent() && !!captured && proofIsCurrent(captured);
        const graph = captured?.graphAuthority;
        const copy = selected.copy;
        if (graph) {
          return atGraphBoundary(async () => {
            if (!current() || !await graph.verifySaved(current) || !current()) return;
            await vscode.env.clipboard.writeText(copy);
          }).catch(() => undefined).finally(close);
        }
        try {
          if (!current()) return;
          return Promise.resolve(vscode.env.clipboard.writeText(copy)).catch(() => undefined);
        } catch {
          return;
        } finally {
          close();
        }
      }),
      vscode.workspace.onDidChangeTextDocument(({ document: changed }) => {
        if (changed === document || changed === selectedRoot?.document) close();
      }),
      vscode.workspace.onDidCloseTextDocument(closedDocument => {
        if (closedDocument === document || closedDocument === selectedRoot?.document) close();
      }),
      vscode.window.onDidChangeActiveTextEditor(cancelIfStale),
      vscode.window.onDidChangeTextEditorSelection(cancelIfStale)
    );
    picker.busy = true;
    picker.placeholder = text.busy;
    picker.show();

    const caret = { line, character };
    const callers = publishedRootsForDependency?.(document);
    if (callers?.length && isSavedModuleRangeConstCaret(callers[0]!.artifact, caret)) {
      choices = new Map(callers.map(caller => [{
        label: displayText(caller.document.fileName.split(/[\\/]/).at(-1) ?? caller.document.fileName),
        detail: displayText(caller.document.fileName)
      }, caller]));
      picker.items = [...choices.keys()];
      picker.activeItems = picker.items.slice(0,1);
      picker.placeholder = text.rootPick;
      picker.busy = false;
      const picked = await new Promise<Candidate | undefined>(resolve => { resolveRoot = resolve; });
      resolveRoot = undefined;
      choices = undefined;
      if (!picked || !selectionIsCurrent() || !picked.isCurrent()) return close();
      selectedRoot = picked;
      picker.items = [];
      picker.value = "";
      picker.busy = true;
      picker.placeholder = text.busy;
    }
    proof = capture(selectedRoot?.document ?? document);
    if (!selectionIsCurrent()) return close();
    if (!proof || selectedRoot && (proof.graphAuthority?.snapshot !== selectedRoot.snapshot ||
        proof.semantic.compiled !== selectedRoot.compiled)) return setReason(text.unavailable);
    const semantic = proof.semantic.compiled;
    const declaration = selectedRoot ? null : queryDslEvaluationResult(semantic, caret);
    const graph = proof.graphAuthority;
    const condition = declaration || graph ? null : queryDslConditionEvaluationResult(semantic, caret);
    const drawable = declaration || condition || graph ? null : queryDslDrawableNumericEvaluationResult(semantic, caret);
    const literal = declaration || condition || drawable || graph ? null : queryDslDrawableNumericLiteralEvaluationResult(semantic, caret);
    const property=declaration||condition||drawable||literal||graph?null:queryDslDrawablePropertyEvaluationResult(semantic,caret);
    const transformation = declaration || condition || drawable || literal || property || graph ? null :
      queryDslTransformationNumericEvaluationResult(semantic, caret);
    const scalarTarget = declaration ? { kind: "declaration" as const, value: declaration }
      : condition ? { kind: "condition" as const, value: condition }
      : drawable ? { kind: "drawableNumeric" as const, value: drawable }
      : literal ? { kind: "drawableNumericLiteral" as const, value: literal }
      : property ? {kind:"drawableProperty" as const,value:property}
      : transformation ? { kind: "transformationNumeric" as const, value: transformation } : null;
    const namedDrawable = graph ? (!selectedRoot ? queryDslGraphDrawableEvaluationResult(semantic, caret) : null)
      : queryDslDrawableEvaluationResult(semantic, caret);
    // Graph and standalone immutable name admissions retain separate authority.
    const immutable = graph ? (!selectedRoot?queryDslGraphImmutableGeometryEvaluationResult(semantic,caret):null) : queryDslLocalImmutablePointEvaluationResult(semantic, caret);
    const materialized = graph ? (!selectedRoot?queryDslGraphMaterializedModuleGeometryOperandEvaluationResult(semantic,caret):null) : queryDslMaterializedGeometryOperandEvaluationResult(semantic, caret);
    const directConstruction = graph ? null : queryDslDirectConstructionEvaluationResult(semantic, caret);
    const ordinaryOperand = graph ? (!selectedRoot ? queryDslGraphOrdinaryConstructionOperandEvaluationResult(semantic,caret) : null) : queryDslOrdinaryConstructionOperandEvaluationResult(semantic, caret);
    const geometryOffset = namedDrawable?.offset ?? immutable?.offset ?? materialized?.offset ?? directConstruction?.offset ?? ordinaryOperand?.offset;
    const local = graph ? null : queryDslLocalRangeInspectionSite(semantic, caret);
    const output = graph ? null : queryDslOutputNumericEvaluationResult(semantic,caret);
    const moduleSites = selectedRoot ? queryDslSavedModuleRangeConstInstances(semantic, selectedRoot.artifact, caret)
      : graph || local || output ? null : queryDslLocalModuleRangeConstInstances(semantic, caret);
    const batch = moduleSites && parseModuleLoopInspectionBatchSelector({
      kind:"module-instances", instances:moduleSites.map(localLoopInspectionSelectorFor)
    }) || undefined;
    const publicationTarget = graph && !selectedRoot ? queryDslGraphExampleEvaluationResult(semantic, caret) ?? queryDslGraphPublicValueEvaluationResult(semantic, caret) : null;
    const higherPriorityTarget = publicationTarget ? {kind: "graphPublication" as const, value: publicationTarget}
      : local ? { kind: "localRange" as const, value: local }
      : output ? {kind:"outputNumeric" as const,value:output}
      : batch ? {kind:"moduleLoopBatch" as const, expression:moduleSites![0]!.expression}
      : geometryOffset === undefined ? scalarTarget : selectDslEvaluationResultCandidate([
      ...(namedDrawable ? [{ kind: "namedDrawable" as const, value: namedDrawable }] : []),
      ...(immutable ? [{ kind: "immutableValue" as const, value: immutable }] : []),
      ...(materialized ? [{ kind: "materializedOperand" as const, value: materialized }] : []),
      ...(directConstruction ? [{ kind: "directConstruction" as const, value: directConstruction }] : []),
      ...(ordinaryOperand ? [{ kind: "ordinaryOperand" as const, value: ordinaryOperand }] : []),
      ...(scalarTarget ? [scalarTarget] : [])
    ], geometryOffset, proof.semantic.sourceText.length);
    const legacy = higherPriorityTarget || graph ? null : queryDslSelectedLegacyNumericEvaluationResult(semantic, caret);
    const rawText = higherPriorityTarget || legacy || graph ? null : queryDslTextRawNumericEvaluationResult(semantic,caret);
    const generated = higherPriorityTarget || legacy || rawText || graph ? null : queryDslGeneratedLegacyRangeTarget(semantic, caret);
    const requestedGenerated = generated ? generatedLegacyRangeSelectorFor(semantic, generated) : undefined;
    // A caret in an authored template does not select any particular iteration.
    // Admit only a unique literal occurrence, not a surviving row from a batch.
    const generatedOwner = requestedGenerated && semantic.sourceElementsByStatementIndex.get(requestedGenerated.ownerStatementIndex);
    const singletonBinder = requestedGenerated && generatedOwner?.type === "forGroup" &&
      generatedOwner.id === requestedGenerated.ownerElementId && !generatedOwner.iterationSource &&
      typeof generatedOwner.min === "number" && Number.isFinite(generatedOwner.min) &&
      typeof generatedOwner.max === "number" && Number.isFinite(generatedOwner.max) && generatedOwner.min <= generatedOwner.max &&
      typeof generatedOwner.step === "number" && Number.isFinite(generatedOwner.step) &&
      generatedOwner.step > 0 && generatedOwner.min + generatedOwner.step > generatedOwner.max &&
      !["min", "max", "step"].some(key => semantic.numericBindings?.has(
        propertyBindingOccurrenceKey(requestedGenerated.ownerStatementIndex, key)))
      ? generatedOwner.min + 0 : undefined;
    const generatedSelector = singletonBinder !== undefined ? requestedGenerated : undefined;
    const generatedOuterConst = higherPriorityTarget || legacy || graph || generatedSelector ? null :
      queryDslGeneratedOuterConstEvaluationResult(semantic, caret);
    const target = higherPriorityTarget ?? (rawText ? {kind:"textRawNumeric" as const,value:rawText} : legacy ? { kind: "drawableLegacyNumeric" as const, value: legacy }
      : generatedOuterConst ? { kind: "generatedOuterConst" as const, value: generatedOuterConst }
      : generated && generatedSelector ? { kind: "generatedLegacyRange" as const, value: generated } : null);
    if (!target) return setReason(text.unsupported);
    const geometryTarget = target.kind === "namedDrawable" || target.kind === "immutableValue" || target.kind === "materializedOperand" || target.kind === "directConstruction" || target.kind === "ordinaryOperand";
    const loop = target.kind === "localRange" ? localLoopInspectionSelectorFor(target.value) : undefined;
    const allowRustFallback = !graph && !geometryTarget && target.kind !== "transformationNumeric" && target.kind !== "drawableProperty" &&
      target.kind !== "drawableLegacyNumeric" && target.kind !== "textRawNumeric" && target.kind !== "outputNumeric" && target.kind !== "generatedOuterConst" && !generatedSelector && !loop && !batch;
    const selector = geometryTarget || target.kind === "graphPublication" || target.kind === "localRange" || target.kind === "moduleLoopBatch" ||
      target.kind === "generatedLegacyRange" || target.kind === "outputNumeric" ? undefined : target.value.selector;
    const selectedModuleInstanceIds = target.kind === "declaration" ? target.value.selectedModuleInstanceIds : undefined;
    const calculationOnlyQueryEndpointId=target.kind==="graphPublication" || (graph && (target.kind === "namedDrawable" || target.kind === "ordinaryOperand" || target.kind==="immutableValue")) ||
      (target.kind==="materializedOperand" && ("modulePointId" in target.value || ("source" in target.value&&target.value.source.kind==="moduleDrawable")))
      ? undefined
      : target.kind==="immutableValue"
      ?calculationOnlyQueryEndpointFor(semantic,{kind:"geometry-value",occurrence:target.value.occurrence})
      :geometryTarget
        ?calculationOnlyQueryEndpointFor(semantic,{kind:"drawable",elementId:target.value.elementId})
        :calculationOnlyInspectionEndpoint(semantic,selector)??(target.kind==="declaration"
          ?calculationOnlyQueryEndpointFor(semantic,{kind:"binding",bindingId:(target.value.moduleExport??target.value.reference??target.value.owner).bindingId})
          :undefined);

    const requireNativeWireReceipt = target.kind === "graphPublication";
    while (flight && (!flight.joinable || !sameCapture(flight.captured, proof) ||
      flight.allowRustFallback !== allowRustFallback || flight.requireNativeWireReceipt !== requireNativeWireReceipt || flight.calculationOnlyQueryEndpointId!==calculationOnlyQueryEndpointId || !sameScalarInspectionSelector(flight.selector, selector) ||
      !sameLocalLoopInspectionSelector(flight.loop, loop) ||
      !sameModuleLoopInspectionBatchSelector(flight.batch, batch) ||
      !sameGeneratedLegacyRangeSelector(flight.generated, generatedSelector) ||
      flight.externalDocument !== (selectedRoot ? document : undefined) ||
      !sameSelectedModuleInstances(flight.selectedModuleInstanceIds, selectedModuleInstanceIds))) {
      await flight.result;
      if (!selectionIsCurrent() || !proofIsCurrent(proof)) return close();
    }
    while (!flight && graphBoundary) {
      await graphBoundary;
      if (!selectionIsCurrent() || !proofIsCurrent(proof)) return close();
    }
    if (!selectionIsCurrent() || !proofIsCurrent(proof)) return close();
    const active = flight ?? start(proof, selector, allowRustFallback, selectionIsCurrent, selectedModuleInstanceIds,
      loop ? { caret, selector: loop } : undefined,
      batch ? { caret, selector: batch,
        ...(selectedRoot ? {external:{artifact:selectedRoot.artifact,isCurrent:selectedRoot.isCurrent}} : {}) } : undefined,
      selectedRoot ? document : undefined, declaration?.graphLineRead || declaration?.graphMappedRead || declaration?.graphGeneratedRead ? caret : undefined,
      generatedSelector ? { caret, selector: generatedSelector } : undefined, calculationOnlyQueryEndpointId, requireNativeWireReceipt);
    active.waiter = selectionIsCurrent;
    const evaluated = await active.result;
    if (!selectionIsCurrent() || !proofIsCurrent(proof)) return close();
    if (!evaluated || !snapshotMatches(proof, evaluated)) return setReason(text.noValue);
    if (target.kind === "graphPublication") {
      const result = evaluated.evaluation;
      const selected = target.value;
      const publicLength=selected.kind==="scalar" && selected.target.graphPublicLengthRead;
      if (evaluated.source !== "rust" || (!publicLength && result.errors.length) ||
          !result.instanceBaseGeometry?.has(selected.instanceId) ||
          !result.evaluatedElementIds?.has(selected.instanceId) ||
          !result.effectiveEnabledElementIds?.has(selected.instanceId) ||
          (!result.conditionInactiveElementIds || result.conditionInactiveElementIds.has(selected.instanceId))) return setReason(text.noValue);
      if (selected.kind === "scalar") {
        const value = readDslEvaluationResult(selected.target, result);
        return value?.kind === "number" ? setResults([publicLength
          ? successRowForLength(value.value,"line",locale,selected.target.expression)
          : successRowFor(value, {expression: selected.target.expression})]) : setReason(text.noValue);
      }
      if (selected.kind === "bezierAngle") {
        const angle = graphExampleBezierStartAngle(result, selected.elementId);
        return angle !== null ? setResults([successRowFor({kind:"number",value:angle}, {expression:selected.expression})])
          : setReason(text.noValue);
      }
      const rows = selected.kind === "point" ? directConstructionEvaluationResultRows(result, selected.target)
        : graphExampleImmutablePointEvaluationResultRows(result, selected.occurrence);
      return rows ? setResults(rows.map(row => successRowForDrawable(row, locale))) : setReason(text.noValue);
    }
    if (target.kind === "generatedOuterConst") {
      // The authored occurrence proves a single immutable root binding.
      // Require a committed generated point too, without enumerating or
      // selecting an iteration, and read the same evaluation's binding.
      const occurrence = forGroupGeneratedElementId({
        forGroupId: target.value.forGroupElementId, templateElementId: target.value.templateElementId, iterationIndex: 0
      });
      if (evaluated.evaluation.errors.length || evaluated.evaluation.computedGeometry.get(occurrence)?.kind !== "point") {
        return setReason(text.noValue);
      }
      const value = readDslEvaluationResult(target.value, evaluated.evaluation);
      return value?.kind === "number" ? setResults([successRowFor(value, { expression: target.value.expression })]) : setReason(text.noValue);
    }
    if (target.kind === "generatedLegacyRange") {
      const result = evaluated.evaluation.generatedLegacyRangeInspectionResult;
      if (!result || result.status !== "complete" || !sameGeneratedLegacyRangeSelector(generatedSelector, result.selector) ||
          singletonBinder === undefined || result.rows.length !== 1) return setReason(text.noValue);
      const row = result.rows[0]!;
      if (row.ordinal !== 0 || !Object.is(row.binder, singletonBinder)) return setReason(text.noValue);
      const excerptFor = prepareSelectedGeneratedLegacyCoordinateExcerpt(semantic, {
        sourceRevision: proof.semantic.sourceRevision, normalizedSource: proof.semantic.sourceText
      }, target.value.source);
      const excerpt = excerptFor?.(row.span);
      return excerpt
        ? setResults([successRowFor({ kind: "number", value: row.value }, excerpt)])
        : setReason(text.noValue);
    }
    if (target.kind === "localRange") {
      const result = evaluated.evaluation.localLoopInspectionResult;
      if(!result||!sameLocalLoopInspectionSelector(loop,result.selector))return setReason(text.noValue);
      if(target.value.carryPhase){
        if(target.value.carryPhase.kind==="seed"&&result.seedInvocation)
          return setResults([successRowFor(result.seedInvocation.value,{expression:target.value.expression})]);
        const row=result.status==="complete"&&!result.unreached&&!result.failed&&result.rows.length===1?result.rows[0]:undefined;
        return row?.route==="ordered"&&row.terminal==="committed"&&row.ordinal===0&&row.value.kind==="number"
          ?setResults([successRowFor(row.value,{expression:target.value.expression})]):setReason(text.noValue);
      }
      return setLoopResults(result,target.value.expression,result.selector.collection?.valueType);
    }
    if (target.kind === "moduleLoopBatch") {
      const result = evaluated.evaluation.moduleLoopInspectionBatchResult;
      if (!result || !sameModuleLoopInspectionBatchSelector(batch, result.selector)) return setReason(text.noValue);
      const instancesByChild: LoopInstance[] = [];
      const materialization = semantic.moduleMaterialization;
      const snapshots = new Map(materialization?.instanceBaseGeometrySnapshots.map(snapshot=>[snapshot.instanceId,snapshot]));
      for (const child of result.results) {
        const runtimeId = child.selector.moduleInstanceId;
        const path = runtimeId ? snapshots.get(runtimeId)?.instancePath : undefined;
        if (!runtimeId || !path?.length) return setReason(text.noValue);
        const names: string[] = [];
        for (let length=1; length<=path.length; length++) {
          const id = materializedRuntimeElementId("moduleInstance",path.slice(0,length));
          const origin = materialization?.originByRuntimeElementId.get(id);
          const name = origin?.kind === "moduleInstance"
            ? (semantic.moduleRuntimeContext?.instanceFor(origin.sourceIdentity) ??
              semantic.moduleSemanticAnalysis?.instancesByStatementId.get(origin.sourceStatementId))?.name : undefined;
          if (!name) return setReason(text.noValue);
          names.push(name);
        }
        instancesByChild.push({ runtimeId, leafName: names.at(-1)!, displayPath: names.join(" / ") });
      }
      const ordered = orderedModuleLoopBatchRows(result);
      return setLoopResults({...result, rows: ordered.map(entry => entry.row)}, target.expression,
        undefined, ordered.map(entry => instancesByChild[entry.childIndex]!));
    }
    if (target.kind === "namedDrawable" || target.kind === "immutableValue" || target.kind === "materializedOperand" || target.kind === "directConstruction" || target.kind === "ordinaryOperand") {
      const rows = target.kind === "namedDrawable"
        ? drawableEvaluationResultRows(evaluated.evaluation, target.value.elementId, target.value.allowedKinds)
        : target.kind === "immutableValue"
          ? target.value.publicationKind!==undefined
            ? immutableLinearEvaluationResultRows(evaluated.evaluation,target.value)
            : immutablePointEvaluationResultRows(evaluated.evaluation, target.value.occurrence)
          : target.kind === "directConstruction"
            ? directConstructionEvaluationResultRows(evaluated.evaluation, target.value)
            : target.kind === "ordinaryOperand"
              ? "publicationKind" in target.value
                ? ordinaryLineOperandEvaluationResultRows(evaluated.evaluation, target.value)
                : segmentPointOperandEvaluationResultRows(evaluated.evaluation, target.value)
              : "source" in target.value
                ? materializedLinearOperandEvaluationResultRows(evaluated.evaluation, target.value)
                : materializedPointOperandEvaluationResultRows(evaluated.evaluation, target.value);
      return rows ? setResults(rows.map(row => successRowForDrawable(row, locale))) : setReason(text.noValue);
    }
    if (target.kind === "condition") {
      const value = readDslConditionEvaluationResult(target.value, evaluated.evaluation.conditionEvaluationTraces);
      return value ? setResults([successRowFor(value, { expression: target.value.expression })]) : setReason(text.noValue);
    }
    if (target.kind === "drawableNumericLiteral") {
      const rows = readDslDrawableNumericLiteralInspectionRows(semantic, target.value, evaluated.evaluation.inspectionResult);
      const selected = rows?.[0];
      return selected ? setResults([successRowFor(selected.value, { expression: selected.expression })]) : setReason(text.noValue);
    }
    if (target.kind === "textRawNumeric") {
      const row = readDslTextRawNumericInspectionRow(semantic,target.value,evaluated.evaluation.inspectionResult);
      return row ? setResults([successRowFor(row.value,{expression:row.expression})]) : setReason(text.noValue);
    }
    if (target.kind === "drawableLegacyNumeric") {
      const selected = readDslSelectedLegacyNumericInspectionRow(semantic, target.value, evaluated.evaluation.inspectionResult);
      return selected ? setResults([successRowFor(selected.value, { expression: selected.expression })]) : setReason(text.noValue);
    }
    if(target.kind==="drawableProperty"){
      const rows=readDslDrawablePropertyInspectionRows(semantic,target.value,evaluated.evaluation.inspectionResult);
      const selected=rows?.[0];
      return selected?setResults([successRowForSelectedInspection(selected,evaluated.evaluation,locale)]):setReason(text.noValue);
    }
    if (target.kind === "drawableNumeric") {
      const rows = readDslScalarInspectionRows(semantic, target.value, evaluated.evaluation.inspectionResult, undefined, { includeLength: true });
      const selected = rows?.[0];
      return selected ? setResults([successRowForSelectedInspection(selected, evaluated.evaluation, locale)]) : setReason(text.noValue);
    }
    if (target.kind === "outputNumeric") {
      try {
        const result = evaluateOutputNumericInspection(semantic,target.value,evaluated.evaluation);
        if (!selectionIsCurrent() || !proofIsCurrent(proof)) return close();
        const selected = readDslScalarInspectionRows(semantic,target.value,result)?.[0];
        return selected ? setResults([successRowFor(selected.value,{expression:selected.expression})]) : setReason(text.noValue);
      } catch {
        return selectionIsCurrent() && proofIsCurrent(proof) ? setReason(text.noValue) : close();
      }
    }
    if (target.kind === "transformationNumeric") {
      const selected = readDslTransformationNumericInspection(semantic, target.value, evaluated.evaluation.inspectionResult);
      return selected ? setResults([successRowFor(selected.value, { expression: selected.expression })]) : setReason(text.noValue);
    }
    const value = readDslEvaluationResult(target.value, evaluated.evaluation);
    if (!value) return setReason(text.noValue);
    if (target.value.graphLineRead) {
      const read = target.value.graphLineRead;
      if (read.selection.kind === "generatedProperty" && value.kind === "number") {
        return setResults([successRowForLength(value.value, "line", locale, target.value.expression)]);
      }
      return setResults([successRowForSelectedInspection({ expression: target.value.expression, value,
        ...(read.selection.kind === "property" ? { lengthPresentation: { kind: "drawable", elementId: read.elementId } } : {})
      }, evaluated.evaluation, locale)]);
    }
    if (target.value.graphGeneratedRead && selector?.targetPath.length === 1 &&
        selector.targetPath[0]?.role === "index") {
      // The reader above already proves the selected index against the actual
      // generated occurrence and its committed owner result.
      return setResults([successRowFor(value, { expression: target.value.expression })]);
    }
    const documentationDetail = selectModuleDocumentationMarkdown(
      target.value.moduleExportDocumentation, displayLanguage
    )?.split("\n", 1)[0];
    const withDocumentation = (row: SuccessRow): SuccessRow =>
      documentationDetail?.trim() ? { ...row, documentationDetail } : row;
    if (selector) {
      const rows = readDslScalarInspectionRows(semantic, target.value, evaluated.evaluation.inspectionResult, value, { includeLength: true });
      const selected = rows?.[0];
      return selected ? setResults([withDocumentation(successRowForSelectedInspection(selected, evaluated.evaluation, locale))])
        : setReason(text.noValue);
    }
    return setResults([withDocumentation(successRowFor(value, { expression: target.value.expression }))]);
  });
  return { dispose() {
    disposed = true;
    closeActive?.();
    command.dispose();
  } };
};
