import { currentRuntimeSourceValueOwnersFor } from "../dsl/dslSourceValueArgumentAuthority";
import { authoredNumericLiteralParts } from "../dsl/dslNumericLiteralMetadata";
import { coordinateComponent } from "../dsl/dslParameterSpanScanner";
import { exactPhysicalSpan } from "../dsl/dslDiagnosticSpan";
import { numericLiteralForExpression } from "../scalars/numericLiteral";
import { lowerAuthoredGeometryNumeric } from "../geometry/numericExpressions";
import {
  layoutElementTree,
  planSourceOutputSection,
  withFallbackParentArgs,
  type CompiledDslDocument,
  type DslDocumentData,
  type ElementTreeRow,
  type StatementInfo
} from "../dsl/dslDocument";
import { isElementDslStatement } from "../dsl/dslParser";
import { commonArgSpecs, constructionForElementType } from "../dsl/dslConstructions";
import {
  documentDslRefs,
  type DslSerializerRefs
} from "../dsl/dslSerializer";
import { serializeElementStatementBlock, serializeElementStatementLogical } from "../dsl/dslSerializeElement";
import type { DslStatement } from "../dsl/dslTypes";
import { DSL_INDENT } from "../dsl/dslTokens";
import { mergeStatementComments, preserveDslLineComments } from "./statementCommentMerge";
import type { CadElement, ElementId } from "../types/geometry";
import { getParameterValue } from "../parameters/parameterAccess";
import { getParameterDefinitions } from "../parameters/parameterDefinitions";
import { numericLiteralSourceProjection } from "../scalars/expressionTokenizer";
import { findNumericExpressionLiteralSpans } from "../geometry/numericExpressionLiteralSpan";
import { isScalarExpressionCandidateSource } from "../scalars/expressionParser";

// textPatch — モデル差分を「行スプライス」列に変換するパッチ生成器。
//
// 設計原則:
// * パッチはスプライスのみ。対象外の行(コメント・空行・無変更の文)は
//   バイト単位で不変。
// * 変更検出は「旧テキストの字面」ではなく「旧文書と新文書のシリアライズ結果の
//   比較」で行う。手書きの非正準な字面は、その文自体が変わらない限り保存される。
// * 要素セクションは layoutElementTree(シリアライザと同一の構造計算)を
//   鏡写しにするため、パッチ結果は常に全体シリアライズと構造的に一致する
//   (非連続親子の parent= フォールバック含む)。
// * 全体再シリアライズのフォールバックは存在しない。表現できない差分は
//   このモジュールの設計バグとして throw する。

export type LineSplice = {
  /** 1-based・両端含む・旧テキスト座標。endLine === startLine - 1 は「startLineの直前へ挿入」。 */
  startLine: number;
  endLine: number;
  replacementLines: string[];
};

export type ElementChange =
  | { kind: "update"; id: ElementId }
  | { kind: "insert"; id: ElementId }
  | { kind: "delete"; id: ElementId; membersKept: boolean }
  | { kind: "move"; id: ElementId };

export type DocumentDiff = {
  elements: ElementChange[];
  sourceOutputIds: { changed: string[]; removed: string[]; added: string[] };
  activeSourceOutput: boolean;
  evaluationLimit: boolean;
};

export type TextPatchInput = {
  /** 直前コンパイル結果。document / statementMap が非null であること。 */
  old: CompiledDslDocument;
  newDocument: DslDocumentData;
  /** Module source bridges patch authored element statements separately. */
  skipElements?: boolean;
  stagedAuthoredEndpoints?: true;
};

const authoredEndpointsForPatch = (input: TextPatchInput) => input.stagedAuthoredEndpoints ??
  (input.old.moduleSemanticAnalysis ?? input.old.sourceSemanticAnalysis)?.stagedRootScalarReferenceRoles;

/** A structural patch must never guess where a continuation/comment belongs. */
export class UnappliedTextPatchError extends Error {}

const sourceLexicalLineAt = (old: CompiledDslDocument, line: number) => {
  const lexicalLine = old.spans.sourceMap.lexicalLines[line - 1];
  if (!lexicalLine) {
    throw new UnappliedTextPatchError(`旧ソースの字句行が見つかりません (${line}行目)。`);
  }
  return lexicalLine;
};

// blockEnd/blockElse/atStop の構造行は必ず単一物理行(layoutElementTreeの
// 構築が保証)。statement行(要素文)は縦型callで複数物理行になり得るため、
// この関数は使わず serializeElementStatementBlock + mergeStatementComments で
// 直接組み立てる(patchElements 内)。
const soleCanonicalLine = (row: ElementTreeRow, elementId: ElementId | undefined): string => {
  if (row.lines.length !== 1) {
    throw new UnappliedTextPatchError(
      `要素 ${elementId ?? "?"} の構造行が複数物理行になっています(想定外)。`
    );
  }
  return row.lines[0];
};

// 文字オフセット(文書全体基準)→ 1-based行番号。
const lineNumberAtOffset = (sourceLines: readonly string[], offset: number): number => {
  let cursor = 0;
  for (let index = 0; index < sourceLines.length; index += 1) {
    const lineLength = sourceLines[index].length;
    if (offset <= cursor + lineLength) return index + 1;
    cursor += lineLength + 1;
  }
  return sourceLines.length;
};

// mergeStatementComments が要求する oldArgLineByKey: 引数キー→ oldLines
// (info.line起点のローカル配列)内の0-based行index。旧statementの各attrの
// 物理span(decorateStatementが既に付与済み)から直接導出する — レンダリング
// 済みテキストは経由しない。
const oldArgLineByKeyFor = (
  oldStatement: DslStatement,
  sourceLines: readonly string[],
  firstLine: number
): Map<string, number> => {
  const map = new Map<string, number>();
  for (const attr of oldStatement.attrs) {
    const offset = attr.physicalSpan?.segments[0]?.from;
    if (offset === undefined) continue;
    map.set(attr.key, lineNumberAtOffset(sourceLines, offset) - firstLine);
  }
  return map;
};

const CONTAINER_TYPES = new Set(["group", "conditionalGroup", "forGroup"]);
const isContainer = (element: CadElement) => CONTAINER_TYPES.has(element.type);

const normalizedBranch = (element: CadElement, byId: Map<ElementId, CadElement>) => {
  const parent = element.parentGroupId ? byId.get(element.parentGroupId) : undefined;
  if (!parent || parent.type !== "conditionalGroup") return undefined;
  return element.conditionalBranch === "else" ? "else" : "then";
};

// 値列の最長増加部分列(strictly increasing)。返り値は残す添字の集合。決定論的。
const longestIncreasingIndexes = (values: readonly number[]): Set<number> => {
  const tails: number[] = [];
  const tailIndexes: number[] = [];
  const previous = new Array<number>(values.length).fill(-1);
  values.forEach((value, index) => {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (tails[mid] < value) low = mid + 1;
      else high = mid;
    }
    tails[low] = value;
    previous[index] = low > 0 ? tailIndexes[low - 1] : -1;
    tailIndexes[low] = index;
  });
  const kept = new Set<number>();
  let cursor = tails.length > 0 ? tailIndexes[tails.length - 1] : -1;
  while (cursor >= 0) {
    kept.add(cursor);
    cursor = previous[cursor];
  }
  return kept;
};

/** Prefer retained authored block boundaries before aligning other rows.
 * A reparented element cannot drag an unchanged enclosing delimiter
 * across a stationary physical comment merely because the maximal ordinary
 * subsequence admits that tie. The intervals remain independently monotonic. */
const boundaryAnchoredIncreasingIndexes=(values:readonly number[],preferred:ReadonlySet<number>):Set<number>=>{
  if(preferred.size===0)return longestIncreasingIndexes(values);
  const boundaryPositions=values.map((_,index)=>index).filter(index=>preferred.has(index));
  const chosenBoundaries=longestIncreasingIndexes(boundaryPositions.map(index=>values[index]!));
  const anchors=boundaryPositions.filter((_,index)=>chosenBoundaries.has(index));
  const result=new Set<number>();
  let previous=-1;
  for(const anchor of [...anchors,values.length]){
    const min=previous<0?-Infinity:values[previous]!;
    const max=anchor===values.length?Infinity:values[anchor]!;
    const interior:number[]=[];
    for(let index=previous+1;index<anchor;index++){
      const value=values[index]!;
      if(min<value&&value<max)interior.push(index);
    }
    for(const kept of longestIncreasingIndexes(interior.map(index=>values[index]!)))result.add(interior[kept]!);
    if(anchor<values.length)result.add(anchor);
    previous=anchor;
  }
  return result;
};

// ==== diffDocuments(要素・非要素差分の要約。Phase 1b のログ/assert 用) ====

// 全要素の(id, name, parentGroupId)三つ組が新旧で完全一致するか。一致する場合、
// 文書全体の名前解決結果(namespace所属・曖昧性判定・修飾名)は新旧で不変になる
// (documentDslRefsのtoken()はtargetのname/祖先chainのparentGroupIdのみに依存し、
// 配列順序には依存しない)。これが成り立つとき、オブジェクト同一(=自身のどの
// フィールドも変わっていない)要素の描画テキストは、他要素の改名・移動による
// 参照トークンの変化を含めて絶対に変わらないことが保証できる。挿入・削除・
// 改名・親付け替えのいずれかがあれば必ずfalseになり、下の呼び出し元は
// 各要素毎の全量serialize比較(従来どおりの正確な判定)にフォールバックする。
const namesAndParentsUnchanged = (oldDoc: DslDocumentData, newDoc: DslDocumentData): boolean => {
  if (oldDoc.elements.length !== newDoc.elements.length) return false;
  const oldById = new Map(oldDoc.elements.map((element) => [element.id, element]));
  for (const element of newDoc.elements) {
    const oldElement = oldById.get(element.id);
    if (!oldElement) return false;
    if (oldElement.name !== element.name || oldElement.parentGroupId !== element.parentGroupId) return false;
  }
  return true;
};

const elementUpdateSet = (
  oldDoc: DslDocumentData,
  newDoc: DslDocumentData,
  precomputedRefsNew?: DslSerializerRefs,
  stagedAuthoredEndpoints?: true
): Set<ElementId> => {
  const oldById = new Map(oldDoc.elements.map((element) => [element.id, element]));
  const updates = new Set<ElementId>();

  if (namesAndParentsUnchanged(oldDoc, newDoc)) {
    // 高速経路: 名前解決グラフが不変なので、オブジェクト同一の要素は
    // serializeせずスキップできる(証明は上記コメント参照)。identityが
    // 変わった要素は無条件でupdate扱い(従来と同じ、serialize不要)。
    for (const element of newDoc.elements) {
      const oldElement = oldById.get(element.id);
      if (oldElement && oldElement !== element) updates.add(element.id);
    }
    return updates;
  }

  const refsOld = documentDslRefs(oldDoc.elements, undefined, undefined, undefined, stagedAuthoredEndpoints);
  const refsNew = precomputedRefsNew ?? documentDslRefs(newDoc.elements, undefined, undefined, undefined, stagedAuthoredEndpoints);
  for (const element of newDoc.elements) {
    const oldElement = oldById.get(element.id);
    if (!oldElement) continue;
    if (
      oldElement !== element ||
      serializeElementStatementLogical(oldElement, refsOld) !== serializeElementStatementLogical(element, refsNew)
    ) {
      updates.add(element.id);
    }
  }
  return updates;
};

// テスト専用: 高速経路を使わない従来の全量serialize比較(挙動の基準として
// textPatch.test.tsの差分テストから直接呼ばれる)。elementUpdateSetの
// 高速経路と結果が常に一致することの検証にのみ使う。
export const elementUpdateSetFullComparisonForTesting = (
  oldDoc: DslDocumentData,
  newDoc: DslDocumentData
): Set<ElementId> => {
  const refsOld = documentDslRefs(oldDoc.elements);
  const refsNew = documentDslRefs(newDoc.elements);
  const oldById = new Map(oldDoc.elements.map((element) => [element.id, element]));
  const updates = new Set<ElementId>();
  for (const element of newDoc.elements) {
    const oldElement = oldById.get(element.id);
    if (!oldElement) continue;
    if (
      oldElement !== element ||
      serializeElementStatementLogical(oldElement, refsOld) !== serializeElementStatementLogical(element, refsNew)
    ) {
      updates.add(element.id);
    }
  }
  return updates;
};

export const elementUpdateSetForTesting = elementUpdateSet;

export const diffDocuments = (oldDoc: DslDocumentData, newDoc: DslDocumentData): DocumentDiff => {
  const oldById = new Map(oldDoc.elements.map((element) => [element.id, element]));
  const newById = new Map(newDoc.elements.map((element) => [element.id, element]));
  const elements: ElementChange[] = [];

  for (const element of oldDoc.elements) {
    if (newById.has(element.id)) continue;
    const membersKept = oldDoc.elements.some(
      (child) => child.parentGroupId === element.id && newById.has(child.id)
    );
    elements.push({ kind: "delete", id: element.id, membersKept });
  }

  // 保持要素の相対順序: 旧順の位置列を新順で並べ、そのLIS外は「移動」。
  const keptNewOrder = newDoc.elements.filter((element) => oldById.has(element.id));
  const oldPositions = new Map(oldDoc.elements.map((element, index) => [element.id, index]));
  const keptLis = longestIncreasingIndexes(keptNewOrder.map((element) => oldPositions.get(element.id)!));
  const updates = elementUpdateSet(oldDoc, newDoc);

  keptNewOrder.forEach((element, index) => {
    const oldElement = oldById.get(element.id)!;
    const moved =
      !keptLis.has(index) ||
      oldElement.parentGroupId !== element.parentGroupId ||
      normalizedBranch(oldElement, oldById) !== normalizedBranch(element, newById);
    if (moved) {
      elements.push({ kind: "move", id: element.id });
    } else if (updates.has(element.id)) {
      elements.push({ kind: "update", id: element.id });
    }
  });

  for (const element of newDoc.elements) {
    if (!oldById.has(element.id)) elements.push({ kind: "insert", id: element.id });
  }

  const oldPlan = planSourceOutputSection(oldDoc);
  const newPlan = planSourceOutputSection(newDoc);
  const oldBlockById = new Map(oldPlan.blocks.map((block) => [block.layoutId, block]));
  const newBlockById = new Map(newPlan.blocks.map((block) => [block.layoutId, block]));
  const sourceOutputIds = {
    changed: newPlan.blocks
      .filter((block) => {
        const oldBlock = oldBlockById.get(block.layoutId);
        return oldBlock !== undefined && oldBlock.lines.join("\n") !== block.lines.join("\n");
      })
      .map((block) => block.layoutId),
    removed: oldPlan.blocks
      .filter((block) => !newBlockById.has(block.layoutId))
      .map((block) => block.layoutId),
    added: newPlan.blocks
      .filter((block) => !oldBlockById.has(block.layoutId))
      .map((block) => block.layoutId)
  };

  return {
    elements,
    sourceOutputIds,
    activeSourceOutput: oldPlan.activeSourceOutputLine !== newPlan.activeSourceOutputLine,
    evaluationLimit: oldDoc.evaluationLimitIndex !== newDoc.evaluationLimitIndex
  };
};

// ==== 行オペレーション収集 ====

type PatchOps = {
  /** 旧行番号 → 置換(文字列)or 削除(null)。 */
  lineOps: Map<number, string | null>;
  /** 「この旧行の直前」への挿入行(呼び出し順に連結)。キーは 1..lastLine+1。 */
  insertsBefore: Map<number, string[]>;
};

const setLineOp = (ops: PatchOps, line: number, op: string | null) => {
  ops.lineOps.set(line, op);
};

const insertBefore = (ops: PatchOps, line: number, lines: string[]) => {
  if (lines.length === 0) return;
  ops.insertsBefore.set(line, [...(ops.insertsBefore.get(line) ?? []), ...lines]);
};

const sameModelValue = (left: unknown, right: unknown) =>
  Object.is(left, right) || JSON.stringify(left) === JSON.stringify(right);

const changedParameterKeysForSource = (before: CadElement, after: CadElement): string[] => {
  const keys = new Set([
    ...getParameterDefinitions(before).map((definition) => definition.key),
    ...getParameterDefinitions(after).map((definition) => definition.key)
  ]);
  return [...keys].filter((key) => !sameModelValue(getParameterValue(before, key), getParameterValue(after, key)));
};

const sourceNamesAndParentsUnchanged = (before: readonly CadElement[], after: readonly CadElement[]) => {
  if (before.length !== after.length) return false;
  const beforeById = new Map(before.map((element) => [element.id, element]));
  return after.every((element) => {
    const previous = beforeById.get(element.id);
    return previous?.name === element.name && previous?.parentGroupId === element.parentGroupId;
  });
};

/**
 * Preserve authored scalar/reference text when a model edit changes another
 * field on the same statement. The model intentionally stores evaluated
 * values for some legacy scalar fields, so ordinary serialization cannot
 * reconstruct a compound source expression such as `@a &&  not @b`,
 * `true && false`, || `@path.property`. Only unchanged parameters are
 * eligible; an actual edit to the authored field still uses the normal
 * serializer/bridge path.
 */
const preserveUnchangedAuthoredValues = (
  oldElement: CadElement,
  newElement: CadElement,
  oldStatement: DslStatement,
  next: ReturnType<typeof serializeElementStatementBlock>,
  changedKeys: ReadonlySet<string>,
  preserveReferences: boolean
) => {
  const args = [...next.args];
  const specs = [...constructionForElementType(oldElement.type).args, ...commonArgSpecs];
  for (const attribute of oldStatement.attrs) {
    const projection = numericLiteralSourceProjection(attribute.value);
    const annotation = projection.annotations[0];
    const annotated = annotation !== undefined && !projection.error;
    if (!annotated && (!preserveReferences || !isScalarExpressionCandidateSource(attribute.value))) continue;
    const spec = specs.find((candidate) => candidate.arg === attribute.key);
    const parameterKey = spec?.parameterKey ?? spec?.arg;
    if (!parameterKey || parameterKey === "activity") continue;
    const oldValue = getParameterValue(oldElement, parameterKey);
    const newValue = getParameterValue(newElement, parameterKey);
    const unchanged = !changedKeys.has(parameterKey) && sameModelValue(oldValue, newValue);
    const existingIndex = args.findIndex((arg) => arg.key === attribute.key);
    let authored = attribute.value;
    if (annotated) {
      const prefix = authored.slice(0, annotation.span.start);
      const literalSpans = findNumericExpressionLiteralSpans(prefix);
      const direct = projection.annotations.length === 1 && annotation.span.end === authored.length &&
        literalSpans?.length === 1 && literalSpans[0]!.start === 0 && literalSpans[0]!.end === prefix.length &&
        typeof oldValue === "number" && Number(prefix) === oldValue;
      if (!unchanged) {
        if (!direct || typeof newValue !== "number" || !Number.isFinite(newValue) || existingIndex < 0) {
          throw new UnappliedTextPatchError(`数値の設定を安全に引き継げません (${attribute.key})。`);
        }
        const canonical = args[existingIndex]!.text.slice(args[existingIndex]!.text.indexOf(":") + 1).trim();
        const target = findNumericExpressionLiteralSpans(canonical);
        if (target?.length !== 1 || target[0]!.start !== 0 || target[0]!.end !== canonical.length || Number(canonical) !== newValue) {
          throw new UnappliedTextPatchError(`数値の設定を安全に引き継げません (${attribute.key})。`);
        }
        authored = canonical + authored.slice(annotation.span.start);
      } else if (!preserveReferences && !direct) {
        throw new UnappliedTextPatchError(`スコープ変更後の数値の設定を安全に引き継げません (${attribute.key})。`);
      }
    } else if (!unchanged) continue;
    const preserved = `${attribute.key}: ${authored}`;
    if (existingIndex >= 0) args[existingIndex] = { ...args[existingIndex], text: preserved };
    else args.push({ key: attribute.key, text: preserved });
  }
  if (args.length === next.args.length && args.every((arg, index) => arg === next.args[index])) return next;
  if (next.close !== null) return { ...next, args };

  const renderedArgs = args.map((arg, index) =>
    `${arg.text}${next.argumentSeparator === "comma" && index < args.length - 1 ? "," : ""}`
  ).join(" ");
  const close = next.header.lastIndexOf(")");
  if (close >= 0 && next.header.lastIndexOf("(") < close) {
    const open = next.header.lastIndexOf("(");
    const existing = next.header.slice(open + 1, close).trim();
    const separator = existing.length > 0 ? (next.argumentSeparator === "comma" ? ", " : " ") : "";
    return { ...next, header: `${next.header.slice(0, open + 1)}${existing}${separator}${renderedArgs}${next.header.slice(close)}`, args: [] };
  }
  return { ...next, header: `${next.header} (${renderedArgs})`, args: [] };
};

// ==== 要素セクション ====

// The ordinary writer replaces the canonical statement block. Unlike the
// module writer, it does not require a single editable physical argument span.
// 文の実際の旧終端行(ヘッダ自身のendLineと、旧文書が次行単独 `{` を
// 使っていた場合のopenBraceLineの大きい方)。v2正準出力はヘッダ行自身に
// `{` を書くため、次行単独 `{` はこの文が消費する最後の物理行として扱う
// (別行として残すと、無変更時にbyte同一性が壊れたり、変更時に取り残されて
// 二重 `{` の原因になる)。
const effectiveElementStatementEndLine = (info: StatementInfo) => Math.max(info.endLine, info.openBraceLine ?? 0);
const rootElementTextPatchSite = (old: CompiledDslDocument, elementId: ElementId) => {
  const info = old.statementMap?.byElementId.get(elementId);
  if (!info) return null;
  const statement = old.statements[info.statementIndex];
  if (!statement || !isElementDslStatement(statement)) return null;
  return { info, statement, endLine: effectiveElementStatementEndLine(info) };
};

/** Prove that an unchanged element identity has a current canonical statement
 * and numeric fields the same root model writer can serialize. Pure, with no
 * serialization, layout computation, or candidate document construction. */
export const rootGeometryDragSourceProofFor = (old: CompiledDslDocument) => {
  const revision = old.spans.sourceMap.sourceRevision;
  const elementsById = new Map(old.document?.elements.map(element => [element.id, element] as const));
  const owners=currentRuntimeSourceValueOwnersFor(old);
  return (element: CadElement, parameterKeys: readonly string[]) => {
    if (!parameterKeys.length || old.statementMap?.sourceRevision !== revision) return false;
    const authored = elementsById.get(element.id);
    if (!authored || authored.type !== element.type || authored.type === "moduleInstance") return false;
    const site = rootElementTextPatchSite(old, authored.id);
    const argumentOwner=owners(authored);
    return !!argumentOwner&&argumentOwner.owner.kind==="ordinary"&&!!site&&argumentOwner.argument.statement===site.statement&&site.statement.kind === "element" && site.info.sourceRevision === revision &&
      site.statement.sourceRevision === revision && site.info.line >= 1 && site.info.line <= site.endLine &&
      site.endLine <= old.spans.sourceMap.lexicalLines.length &&
      old.statementMap.elementIdByStatementIndex.get(site.info.statementIndex) === authored.id &&
      parameterKeys.every(key => argumentOwner.argument.definitionFor(key)?.kind === "number");
  };
};

const patchElements = (input: TextPatchInput, ops: PatchOps) => {
  const { old, newDocument } = input;
  const oldDocument = old.document!;
  const statementMap = old.statementMap!;
  const authoredEndpoints = authoredEndpointsForPatch(input);
  const newById = new Map(newDocument.elements.map((element) => [element.id, element]));
  const oldById = new Map(oldDocument.elements.map(element => [element.id, element]));
  // A namespace has no drawable parent. Model-only parent edits cannot
  // express a namespace relocation; the Source move planner proves those.
  const hasNamespaces = old.statements.some(statement => statement.kind === "namespace");
  if (hasNamespaces) {
    const surviving = oldDocument.elements.filter(element => newById.has(element.id));
    const nextSurviving = newDocument.elements.filter(element => oldById.has(element.id));
    if (surviving.some((element, index) => {
      const next = nextSurviving[index];
      return next?.id !== element.id || next.parentGroupId !== element.parentGroupId ||
        next.conditionalBranch !== element.conditionalBranch;
    })) throw new UnappliedTextPatchError("名前空間の移動には Source の移動操作が必要です。");
  }
  const preserveAuthoredReferences = sourceNamesAndParentsUnchanged(oldDocument.elements, newDocument.elements);
  // Existing Source owns the Layer clause for an in-place model edit.
  // Do not reuse the old lexical membership if a statement crosses scopes.
  const sourceLayerMemberships = preserveAuthoredReferences && oldDocument.elements.every(element => {
    const next = newById.get(element.id);
    return next?.type === element.type && next.conditionalBranch === element.conditionalBranch;
  }) ? oldDocument.sourceLayerMembershipsByElementId : undefined;
  const refsNew = documentDslRefs(newDocument.elements, undefined, sourceLayerMemberships, undefined, authoredEndpoints);
  const layout = layoutElementTree(newDocument.elements, refsNew, newDocument.evaluationLimitIndex);
  const updates = elementUpdateSet(oldDocument, newDocument, refsNew, authoredEndpoints);

  // 旧テキストの「要素系」行(要素文・そのブロック枠)。
  type OldElemLine = {
    line: number;
    /** 非マッチ削除時に落とす末尾行(既定はline自身)。複数行文・次行単独`{`を伴うstatement行のみline超え。 */
    endLine: number;
    role: "statement" | "blockEnd" | "blockElse";
    elementId?: ElementId;
    statementIndex: number;
  };
  const oldElemLines: OldElemLine[] = [];
  for (const info of statementMap.statements) {
    const statement = old.statements[info.statementIndex];
    if (statement.kind === "blockEnd" || statement.kind === "blockElse") {
      const ownerIndex = statement.enclosing?.statementIndex;
      if (ownerIndex === undefined) continue;
      const ownerId = statementMap.elementIdByStatementIndex.get(ownerIndex);
      if (ownerId === undefined) continue; // printLayout ブロックの枠は別セクションで扱う。
      oldElemLines.push({
        line: info.line,
        endLine: info.line,
        role: statement.kind,
        elementId: ownerId,
        statementIndex: info.statementIndex
      });
      continue;
    }
    if (isElementDslStatement(statement)) {
      const id = statementMap.elementIdByStatementIndex.get(info.statementIndex);
      if (id === undefined) continue;
      oldElemLines.push({
        line: info.line,
        endLine: effectiveElementStatementEndLine(info),
        role: "statement",
        elementId: id,
        statementIndex: info.statementIndex
      });
    }
  }

  // layout行 → 旧行候補(マッチング・insertBeforeアンカーに使う「先頭」行)。
  const candidates = layout.map((line): number | undefined => {
    const info = line.elementId !== undefined ? statementMap.byElementId.get(line.elementId) : undefined;
    if (!info) return undefined;
    if (line.role === "statement") return info.line;
    if (line.role === "blockEnd") return info.range.endLine > info.line ? info.range.endLine : undefined;
    return info.elseLine;
  });
  // 複数行文(statement行のみ)の実際の終端行。「この行より後ろに挿入」の
  // アンカー計算(lastMatchedOldLine)専用— ヘッダ行だけを見ると、末尾が
  // マッチした複数行文の継続行の途中に新規runを割り込ませてしまう。
  const candidateEndLines = layout.map((line, index): number | undefined => {
    if (line.role !== "statement") return candidates[index];
    const info = line.elementId !== undefined ? statementMap.byElementId.get(line.elementId) : undefined;
    return info ? effectiveElementStatementEndLine(info) : undefined;
  });

  // 旧行番号が狭義増加になる最大部分列だけをマッチとする(順序が壊れた候補=
  // 移動した要素・移動した @stop は自動的に「削除+挿入」へ落ちる)。
  const withCandidates = layout
    .map((_, layoutIndex) => layoutIndex)
    .filter((layoutIndex) => candidates[layoutIndex] !== undefined);
  // On a structural owner change, unchanged existing container delimiters
  // are authoritative boundaries. New/deleted/moved containers do not have
  // a stationary old boundary and retain the normal insertion/deletion route.
  const ownerChanged=oldDocument.elements.some(element=>{
    const next=newById.get(element.id);
    return next&&(element.parentGroupId!==next.parentGroupId||
      normalizedBranch(element,oldById)!==normalizedBranch(next,newById));
  });
  const stationaryOwners=new Map<ElementId,boolean>();
  const stationaryOwner=(id:ElementId):boolean=>{
    const known=stationaryOwners.get(id);
    if(known!==undefined)return known;
    const old=oldById.get(id),next=newById.get(id);
    stationaryOwners.set(id,false);
    if(!old||!next||old.type!==next.type||old.parentGroupId!==next.parentGroupId||
       normalizedBranch(old,oldById)!==normalizedBranch(next,newById))return false;
    const same=old.parentGroupId===undefined||stationaryOwner(old.parentGroupId);
    stationaryOwners.set(id,same);
    return same;
  };
  const boundaryPositions=new Set<number>();
  if(ownerChanged)withCandidates.forEach((layoutIndex,position)=>{
    const row=layout[layoutIndex]!;
    const element=row.elementId?newById.get(row.elementId):undefined;
    if(!element||!isContainer(element)||!stationaryOwner(element.id))return;
    const info=statementMap.byElementId.get(element.id);
    if(!info||old.statements[info.statementIndex]?.kind!=="element"||
       !old.statements[info.statementIndex]?.opensBlock||row.fallback)return;
    boundaryPositions.add(position);
  });
  const keptPositions=boundaryAnchoredIncreasingIndexes(withCandidates.map(layoutIndex=>candidates[layoutIndex]!),boundaryPositions);
  const matchedOldLineByLayout = new Map<number, number>();
  const matchedOldEndByLayout = new Map<number, number>();
  withCandidates.forEach((layoutIndex, position) => {
    if (keptPositions.has(position)) {
      matchedOldLineByLayout.set(layoutIndex, candidates[layoutIndex]!);
      matchedOldEndByLayout.set(layoutIndex, candidateEndLines[layoutIndex] ?? candidates[layoutIndex]!);
    }
  });
  const matchedOldLines = new Set(matchedOldLineByLayout.values());

  // 非マッチの旧要素系行は削除(複数行文はline..endLine全範囲を落とす。
  // 継続行だけを取り残すと孤立した物理行がそのまま残ってしまう)。
  for (const oldLine of oldElemLines) {
    if (matchedOldLines.has(oldLine.line)) continue;
    for (let l = oldLine.line; l <= oldLine.endLine; l += 1) setLineOp(ops, l, null);
  }

  // サブツリーごと消えたコンテナは、範囲内のコメント・空行も一緒に削除する
  // (生存する子孫が1つでもいれば残す=ungroup系はコメントを保存)。
  const survivesSomewhere = (rootId: ElementId): boolean => {
    const stack = oldDocument.elements.filter((element) => element.parentGroupId === rootId);
    while (stack.length > 0) {
      const element = stack.pop()!;
      if (newById.has(element.id)) return true;
      stack.push(...oldDocument.elements.filter((item) => item.parentGroupId === element.id));
    }
    return false;
  };
  for (const element of oldDocument.elements) {
    if (newById.has(element.id) || !isContainer(element)) continue;
    const info = statementMap.byElementId.get(element.id);
    if (!info || info.range.endLine <= info.line) continue;
    if (survivesSomewhere(element.id)) continue;
    for (let line = info.range.startLine; line <= info.range.endLine; line += 1) {
      setLineOp(ops, line, null);
    }
  }

  // One writer for an existing authored statement, whether its physical
  // row is retained or deleted and inserted at a different anchor. Moving
  // an element must not bypass preservation of its own authored comments.
  const existingStatementLines = (layoutLine: ElementTreeRow) => {
    const elementId = layoutLine.elementId!;
    const site = rootElementTextPatchSite(old, elementId);
    if (!site) throw new UnappliedTextPatchError(`No current element statement for ${elementId}.`);
    const { info, statement: oldStatement, endLine } = site;
    const newElement = newById.get(elementId)!;
    const oldFallback = oldStatement.attrs.some((attr) => attr.key === "parent");
    const newOpens = !layoutLine.fallback && isContainer(newElement);
    const depth = hasNamespaces && oldById.has(elementId) ? info.indentDepth : layoutLine.depth;
    const structureChanged =
      info.indentDepth !== depth ||
      oldFallback !== Boolean(layoutLine.fallback) ||
      oldStatement.opensBlock !== newOpens;
    const oldLines = old.sourceLines.slice(info.line - 1, endLine);
    if (!updates.has(elementId) && !structureChanged) return { info, endLine, oldLines, mergedLines: oldLines };

    // Use the unrendered structured serializer instead of reconstructing
    // arguments from the physical layout rows.
    let next = serializeElementStatementBlock(newElement, refsNew);
    const oldElement = oldById.get(elementId);
    if (oldElement) {
      const changedKeys = new Set(changedParameterKeysForSource(oldElement, newElement));
      if (oldElement.activity !== newElement.activity) changedKeys.add("activity");
      next = preserveUnchangedAuthoredValues(oldElement, newElement, oldStatement, next, changedKeys, preserveAuthoredReferences);
    }
    if (layoutLine.fallback) {
      const parentToken = refsNew.token(newElement.parentGroupId!, newElement);
      const branch: "then" | "else" = newElement.conditionalBranch === "else" ? "else" : "then";
      next = withFallbackParentArgs(next, parentToken, branch);
    } else if (newOpens) {
      next = { ...next, header: `${next.header} {` };
    }
    const oldArgLineByKey = oldArgLineByKeyFor(oldStatement, old.sourceLines, info.line);
    const mergedLines = mergeStatementComments({
      oldLines,
      oldArgLineByKey,
      next,
      indent: DSL_INDENT.repeat(depth),
      lexicalLines: old.spans.sourceMap.lexicalLines.slice(info.line - 1, endLine)
    });
    return { info, endLine, oldLines, mergedLines };
  };

  // マッチ行: 変更があれば正準行(+旧行の行末コメント)へ置換、無ければ不変。
  for (const [layoutIndex, oldLineNumber] of matchedOldLineByLayout) {
    const layoutLine = layout[layoutIndex];
    const rawOldLine = old.sourceLines[oldLineNumber - 1] ?? "";

    if (layoutLine.role === "statement") {
      const { info, endLine, oldLines, mergedLines } = existingStatementLines(layoutLine);
      const unchanged = mergedLines === oldLines ||
        mergedLines.length === oldLines.length && mergedLines.every((line, index) => line === oldLines[index]);
      if (!unchanged) {
        // The first line keeps going through setLineOp (not insertBefore) at
        // info.line, so a run inserted immediately before this same anchor
        // (e.g. a brand-new enclosing group's header/`{`, handled above)
        // always sorts ahead of this statement's own content —
        // buildSplicesFromOps only guarantees that ordering
        // (insertsBefore(cursor) before lineOps(cursor)) when the
        // statement's own content is the lineOps entry at that cursor.
        // Remaining merged lines go through insertBefore(info.line + 1, …)
        // && every other old physical line in range is cleared, so the
        // collapsed splice reassembles the full merged content in order
        // regardless of how the old/new physical line counts compare.
        const [headerLine, ...rest] = mergedLines;
        setLineOp(ops, info.line, headerLine);
        if (rest.length > 0) insertBefore(ops, info.line + 1, rest);
        for (let l = info.line + 1; l <= endLine; l += 1) setLineOp(ops, l, null);
      }
      continue;
    }

    // Structural rows only change for indentation changes.
    // (blockEnd/blockElse の正準深さは対応する開き文の深さに等しい。)
    const info = statementMap.byElementId.get(layoutLine.elementId!)!;
    if (!hasNamespaces && info.indentDepth !== layoutLine.depth) {
      const replacement = preserveDslLineComments(
        soleCanonicalLine(layoutLine, layoutLine.elementId),
        sourceLexicalLineAt(old, oldLineNumber)
      );
      if (replacement !== rawOldLine) setLineOp(ops, oldLineNumber, replacement);
    }
  }

  // 非マッチのlayout行 → 連続runごとに挿入。アンカーは「次のマッチ行の直前」、
  // 無ければ「最後のマッチ行の直後」、マッチが皆無なら要素セクションの新設。
  // マッチ行の置換処理より後に実行する: 両方とも同じ旧行番号をinsertBeforeの
  // アンカーに使うことがある。v2の縦型call出力は変更されたマッチ行自身が
  // `info.line + 1` へ自分の残り引数行をinsertBeforeで追加し得るため(1行から
  // 複数行へ育つケース)、そのアンカーがrunのアンカー(次のマッチ行の直前、また
  // は最後のマッチ行の直後)と一致することがある。insertBeforeは呼び出し順で
  // 連結されるため、マッチ行側を先に走らせないと、そのマッチ行自身の続き引数行
  // より前に(あるいは新規コンテナの閉じ`}`が、末尾statementの続き引数行の
  // 途中に)runの内容が割り込んでしまう。マッチ行の`setLineOp(info.line, …)`は
  // 別行(cursor)への操作であり、run側のinsertBeforeとは衝突しないため、この
  // 順序変更で「新規コンテナのヘッダより前に子statementの内容が来てしまう」
  // という当初の懸念(ヘッダ行はinsertBeforeでなくsetLineOpを使うため無関係)は
  // 発生しない。
  const runs: Array<{ start: number; end: number }> = [];
  let runStart = -1;
  layout.forEach((_, layoutIndex) => {
    if (matchedOldLineByLayout.has(layoutIndex)) {
      if (runStart >= 0) runs.push({ start: runStart, end: layoutIndex });
      runStart = -1;
    } else if (runStart < 0) {
      runStart = layoutIndex;
    }
  });
  if (runStart >= 0) runs.push({ start: runStart, end: layout.length });

  // 複数行文の継続行の途中へ挿入されないよう、末尾は実際のendLine基準で計算する。
  const lastMatchedOldLine = Math.max(0, ...matchedOldEndByLayout.values());
  const outerNamespaceAt = (line: number) => old.statements.findIndex((statement, index) => {
    if (statement.kind !== "namespace") return false;
    const info = statementMap.statements[index];
    return !!info && info.line <= line && line <= (info.closeBraceLine ?? info.endLine);
  });
  for (const run of runs) {
    const texts = layout.slice(run.start, run.end).flatMap((row, index) => {
      const oldLine = candidates[run.start + index];
      // An unmatched row with its own former physical source is a move,
      // not a new declaration. Never copy a row retained elsewhere.
      if (oldLine === undefined || matchedOldLines.has(oldLine)) return row.lines;
      if (row.role === "statement") return existingStatementLines(row).mergedLines;
      return [preserveDslLineComments(soleCanonicalLine(row, row.elementId), sourceLexicalLineAt(old, oldLine))];
    });
    let nextMatched: number | undefined;
    for (let layoutIndex = run.end; layoutIndex < layout.length; layoutIndex += 1) {
      const matched = matchedOldLineByLayout.get(layoutIndex);
      if (matched !== undefined) {
        nextMatched = matched;
        break;
      }
    }
    if (nextMatched !== undefined) {
      if (hasNamespaces && outerNamespaceAt(nextMatched) >= 0) {
        throw new UnappliedTextPatchError("名前空間内への挿入には Source の挿入位置が必要です。");
      }
      insertBefore(ops, nextMatched, texts);
    } else if (matchedOldLineByLayout.size > 0) {
      const owner = hasNamespaces ? outerNamespaceAt(lastMatchedOldLine) : -1;
      const end = owner < 0 ? lastMatchedOldLine : statementMap.statements[owner]!.closeBraceLine;
      if (end === undefined) throw new UnappliedTextPatchError("名前空間の終端が不明です。");
      insertBefore(ops, end + 1, texts);
    } else {
      // 旧テキストに要素セクションが無い(または全消し後の全新規)。
      // printLayoutはcanonicalに常にelementsより後なので、その手前にanchorする。
      const { sectionEnds } = statementMap;
      const anchor =
        Math.max(sectionEnds.layers ?? 0, sectionEnds.modifiers ?? 0, sectionEnds.version ?? 0);
      insertBefore(ops, anchor + 1, anchor > 0 ? ["", ...texts] : texts);
    }
  }
};

// ==== 印刷レイアウトセクション ====

const replaceLineRange = (
  ops: PatchOps,
  startLine: number,
  endLine: number,
  replacementLines: readonly string[]
) => {
  if (startLine > endLine || startLine < 1) {
    throw new UnappliedTextPatchError(`印刷レイアウトの行範囲が不正です (${startLine}..${endLine})。`);
  }
  if (replacementLines.length === 0) {
    for (let line = startLine; line <= endLine; line += 1) setLineOp(ops, line, null);
    return;
  }
  setLineOp(ops, startLine, replacementLines[0]);
  if (replacementLines.length > 1) insertBefore(ops, startLine + 1, [...replacementLines].slice(1));
  for (let line = startLine + 1; line <= endLine; line += 1) setLineOp(ops, line, null);
};

const directPrintLayoutSourceChildren = (
  statements: readonly DslStatement[],
  layoutStatementIndex: number
) => statements.filter((statement) =>
  statement.kind === "typedDeclaration" &&
  statement.enclosing?.statementIndex === layoutStatementIndex
);

const patchSourceOutputWithSourceChildren = ({
  ops,
  oldLayout,
  newLayout,
  newBlock,
  layoutInfo,
  statementMap,
  oldStatements
}: {
  ops: PatchOps;
  oldLayout: DslDocumentData["layouts"][number];
  newLayout: DslDocumentData["layouts"][number];
  newBlock: { layoutId: string; lines: string[] };
  layoutInfo: StatementInfo;
  statementMap: NonNullable<CompiledDslDocument["statementMap"]>;
  oldStatements: readonly DslStatement[];
}) => {
  const headerEndIndex = newBlock.lines.findIndex((line) => line.trim().endsWith(") {"));
  if (headerEndIndex < 0 || newBlock.lines.at(-1) !== "}") {
    throw new UnappliedTextPatchError(`printLayout ${newLayout.id} の正準ブロック範囲を特定できません。`);
  }
  const headerLines = newBlock.lines.slice(0, headerEndIndex + 1);
  const placeLines = newBlock.lines.slice(headerEndIndex + 1, -1);
  if (placeLines.length !== newLayout.placements.length) {
    throw new UnappliedTextPatchError(`printLayout ${newLayout.id} のplace文数とモデルの配置数が一致しません。`);
  }

  const oldPlaceInfos = statementMap.statements
    .filter((info) =>
      info.kind === "place" && info.enclosing?.statementIndex === layoutInfo.statementIndex
    )
    .sort((left, right) => left.statementIndex - right.statementIndex);
  if (oldPlaceInfos.length !== oldLayout.placements.length) {
    throw new UnappliedTextPatchError(`printLayout ${oldLayout.id} のplace文位置をモデル配置へ対応付けられません。`);
  }
  if (directPrintLayoutSourceChildren(oldStatements, layoutInfo.statementIndex).length === 0) {
    throw new UnappliedTextPatchError(`printLayout ${oldLayout.id} にbody-local scalar文がありません。`);
  }

  const oldPlacementIds = oldLayout.placements.map((placement) => placement.id);
  const newPlacementIds = newLayout.placements.map((placement) => placement.id);
  const oldPlacementIdSet = new Set(oldPlacementIds);
  if (oldPlacementIdSet.size !== oldPlacementIds.length || new Set(newPlacementIds).size !== newPlacementIds.length) {
    throw new UnappliedTextPatchError(`printLayout ${newLayout.id} の配置identityが一意ではありません。`);
  }
  const retainedOldIds = oldPlacementIds.filter((id) => newPlacementIds.includes(id));
  const retainedNewIds = newPlacementIds.filter((id) => oldPlacementIdSet.has(id));
  if (retainedOldIds.join("\0") !== retainedNewIds.join("\0")) {
    throw new UnappliedTextPatchError(
      `printLayout ${newLayout.id} のplace順序変更はbody-local scalar文を保ったまま適用できません。`
    );
  }
  const lastRetainedNewIndex = Math.max(
    -1,
    ...retainedNewIds.map((id) => newPlacementIds.indexOf(id))
  );
  if (newPlacementIds.some((id, index) => !oldPlacementIdSet.has(id) && index < lastRetainedNewIndex)) {
    throw new UnappliedTextPatchError(
      `printLayout ${newLayout.id} の新規placeをbody-local scalar文の相対位置なしに挿入できません。`
    );
  }

  const headerEndLine = Math.max(layoutInfo.endLine, layoutInfo.openBraceLine ?? 0);
  replaceLineRange(ops, layoutInfo.line, headerEndLine, headerLines);

  oldPlacementIds.forEach((placementId, oldIndex) => {
    const oldPlaceInfo = oldPlaceInfos[oldIndex];
    const newIndex = newPlacementIds.indexOf(placementId);
    const oldPlaceEndLine = Math.max(oldPlaceInfo.line, oldPlaceInfo.endLine);
    if (newIndex < 0) {
      replaceLineRange(ops, oldPlaceInfo.line, oldPlaceEndLine, []);
      return;
    }
    replaceLineRange(ops, oldPlaceInfo.line, oldPlaceEndLine, [placeLines[newIndex]]);
  });

  const addedPlaceLines = newPlacementIds
    .map((placementId, index) => oldPlacementIdSet.has(placementId) ? undefined : placeLines[index])
    .filter((line): line is string => line !== undefined);
  if (addedPlaceLines.length > 0) {
    const closeLine = layoutInfo.closeBraceLine ?? layoutInfo.range.endLine;
    insertBefore(ops, closeLine, addedPlaceLines);
  }
};

const sourceHasNumericAnnotation = (value: string) =>
  numericLiteralSourceProjection(value).annotations.length > 0 || lowerAuthoredGeometryNumeric(value) !== value;

/** A scalar scale edit can keep the complete authored layout and all placements.
 * Leave structural output rewrites fail-closed until each affected literal has
 * a proven source/model mapping. */
const patchAuthoredOutputNumber = (
  ops: PatchOps, old: CompiledDslDocument, info: StatementInfo,
  site: { kind: "layout"; key: "scale" } | { kind: "svg"; key: "margin" } | { kind: "print"; key: "overlap" },
  oldValue: number, newValue: number
): boolean => {
  const statement = old.statements[info.statementIndex];
  if (statement?.kind !== site.kind) return false;
  const scale = statement.attrs.find(attr => attr.key === site.key);
  const span = scale?.physicalSpan;
  if (!scale || span?.sourceRevision !== statement.sourceRevision || span.segments.length !== 1) return false;
  const segment = span.segments[0];
  const source = old.spans.sourceMap.source;
  const authored = source.slice(segment.from, segment.to);
  const literal = authoredNumericLiteralParts(authored);
  if (!literal || authored !== scale.value || Number(literal.raw) !== oldValue) return false;
  const fromLine = lineNumberAtOffset(old.sourceLines, segment.from);
  const toLine = lineNumberAtOffset(old.sourceLines, segment.to);
  if (fromLine !== toLine) return false;
  const line = old.sourceLines[fromLine - 1];
  const startColumn = segment.from - (source.lastIndexOf("\n", segment.from - 1) + 1);
  if (line.slice(startColumn, startColumn + authored.length) !== authored) return false;
  setLineOp(ops, fromLine, line.slice(0, startColumn) + String(newValue) + line.slice(startColumn + literal.raw.length));
  return true;
};

/** A model edit of an existing placement must preserve its exact authored
 * collection, origin and all unrelated text. Reuse the physical span scanner
 * instead of trying to reconstruct a namespace or a runtime Group. */
const patchAuthoredPlacementCoordinates = (input: TextPatchInput, ops: PatchOps): boolean => {
  const {old,newDocument}=input;
  const original=old.document!;
  const source=old.spans.sourceMap.source;
  if(!sameModelValue(original.svgOutputs,newDocument.svgOutputs)||
     !sameModelValue(original.printOutputs,newDocument.printOutputs)||
     original.layouts.length!==newDocument.layouts.length)return false;
  const edits:{from:number;to:number;replacement:string}[]=[];
  for(const [layoutIndex,before] of original.layouts.entries()){
    const after=newDocument.layouts[layoutIndex];
    if(!after||!sameModelValue({...before,placements:after.placements},after)||
      before.placements.length!==after.placements.length)return false;
    for(const [index,placement] of before.placements.entries()){
      const next=after.placements[index]!;
      if(sameModelValue(placement,next))continue;
      if(!sameModelValue({...placement,at:next.at},next))return false;
      const info=old.statementMap!.byKey.get(`place:${before.id}:${index}`);
      const statement=info?old.statements[info.statementIndex]:undefined;
      const logical=statement?old.spans.logicalStatementByRangeFrom.get(statement.documentRange.from):undefined;
      if(statement?.kind!=="place"||!logical||!statement.payloadSpans.at||
        old.statementMap!.statementIdByStatementIndex?.get(info!.statementIndex)!==placement.id)return false;
      for(const axis of ["x","y"] as const){
        const prior=placement.at[axis],value=next.at[axis];
        if(sameModelValue(prior,value))continue;
        if(typeof prior!=="number"||typeof value!=="number")return false;
        const span=coordinateComponent(logical.logicalText,statement.payloadSpans.at,axis);
        const physical=span?exactPhysicalSpan(old.spans,statement,span):null;
        if(physical?.segments.length!==1)return false;
        const segment=physical.segments[0]!;
        const raw=source.slice(segment.from,segment.to);
        const literal=authoredNumericLiteralParts(raw);
        const replacement=numericLiteralForExpression(value);
        if(!literal||literal.raw!==raw||Number(raw)!==prior||replacement===null)return false;
        edits.push({...segment,replacement});
      }
    }
  }
  if(!edits.length)return false;
  const byLine=new Map<number,typeof edits>();
  for(const edit of edits){
    const line=lineNumberAtOffset(old.sourceLines,edit.from);
    if(line!==lineNumberAtOffset(old.sourceLines,edit.to))return false;
    const group=byLine.get(line);if(group)group.push(edit);else byLine.set(line,[edit]);
  }
  for(const [line,group] of byLine){
    let text=old.sourceLines[line-1]!;
    const offset=source.lastIndexOf("\n",group[0]!.from-1)+1;
    for(const edit of group.sort((a,b)=>b.from-a.from))text=text.slice(0,edit.from-offset)+edit.replacement+text.slice(edit.to-offset);
    setLineOp(ops,line,text);
  }
  return true;
};

const patchSourceOutputs = (input: TextPatchInput, ops: PatchOps) => {
  const { old, newDocument } = input;
  const oldDocument = old.document!;
  const statementMap = old.statementMap!;
  const authoredEndpoints = authoredEndpointsForPatch(input);
  // The source owns namespace/set placement. Compare existing output model
  // values directly before asking the legacy model serializer to render them.
  const outputKeys = ["layouts", "svgOutputs", "printOutputs"] as const;
  if (outputKeys.every(key => sameModelValue(oldDocument[key], newDocument[key]))) return;
  if(patchAuthoredPlacementCoordinates(input,ops))return;
  const literalEdits: Array<{
    info: StatementInfo; site: Parameters<typeof patchAuthoredOutputNumber>[3]; before: number; after: number
  }> = [];
  const literalOnly = <T extends { id: string }, K extends keyof T>(
    before: readonly T[], after: readonly T[], key: K, kind: "layout" | "svg" | "print"
  ) => before.length === after.length && before.every((item, index) => {
    const next = after[index];
    if (!next || item.id !== next.id) return false;
    if (sameModelValue(item, next)) return true;
    const oldValue = item[key], newValue = next[key];
    const info = statementMap.byKey.get(`${kind}:${item.id}`);
    if (!info || typeof oldValue !== "number" || typeof newValue !== "number" ||
        !Number.isFinite(newValue) || newValue < 0 || kind === "layout" && newValue === 0 ||
        !sameModelValue({ ...item, [key]: newValue }, next)) return false;
    const site = { kind, key } as Parameters<typeof patchAuthoredOutputNumber>[3];
    literalEdits.push({ info, site, before: oldValue, after: newValue });
    return true;
  });
  if (literalOnly(oldDocument.layouts, newDocument.layouts, "scale", "layout") &&
      literalOnly(oldDocument.svgOutputs, newDocument.svgOutputs, "margin", "svg") &&
      literalOnly(oldDocument.printOutputs, newDocument.printOutputs, "overlap", "print")) {
    const probe: PatchOps = { lineOps: new Map(), insertsBefore: new Map() };
    if (literalEdits.every(edit => patchAuthoredOutputNumber(probe, old, edit.info, edit.site, edit.before, edit.after))) {
      for (const [line, operation] of probe.lineOps) setLineOp(ops, line, operation);
      return;
    }
  }
  if ([...oldDocument.layouts, ...newDocument.layouts].some(layout => layout.placements.some(placement => placement.geometrySetTarget))) {
    throw new UnappliedTextPatchError("Group集合の配置を安全に対応付けられません。正規Sourceから編集してください。");
  }
  const oldPlan = planSourceOutputSection(oldDocument, authoredEndpoints);
  const newPlan = planSourceOutputSection(newDocument, authoredEndpoints);
  const planEqual =
    oldPlan.activeSourceOutputLine === newPlan.activeSourceOutputLine &&
    oldPlan.blocks.length === newPlan.blocks.length &&
    oldPlan.blocks.every(
      (block, index) =>
        block.layoutId === newPlan.blocks[index].layoutId &&
        block.lines.join("\n") === newPlan.blocks[index].lines.join("\n")
    );
  if (planEqual) return;

  const oldBlockById = new Map(oldPlan.blocks.map((block) => [block.layoutId, block]));
  const infoById = new Map(
    oldPlan.blocks
      .map((block) => [block.layoutId, statementMap.byKey.get(`layout:${block.layoutId}`) ?? statementMap.byKey.get(`print:${block.layoutId}`) ?? statementMap.byKey.get(`svg:${block.layoutId}`)] as const)
      .filter((entry): entry is readonly [string, StatementInfo] => entry[1] !== undefined)
  );
  const publicOutputIds = new Set([...oldDocument.svgOutputs, ...oldDocument.printOutputs]
    .filter(output => output.layers.some(layer => layer.publicLayer))
    .map(output => output.id));
  const activeInfo = statementMap.byKey.get("activeSourceOutput");
  const sourceOnlyLayoutIds = new Set(
    [...infoById.entries()]
      .filter(([, info]) => directPrintLayoutSourceChildren(old.statements, info.statementIndex).length > 0)
      .map(([layoutId]) => layoutId)
  );

  const annotatedLayoutIds = new Set([...infoById].filter(([, info]) => old.statements.some(statement =>
    statement.documentRange.startLine >= info.range.startLine && statement.documentRange.endLine <= info.range.endLine &&
    (statement.attrs.some(attr => sourceHasNumericAnnotation(attr.value)) ||
      (statement.kind === "typedDeclaration" && sourceHasNumericAnnotation(statement.initializer)))
  )).map(([id]) => id));

  if (infoById.size === 0) {
    // セクション新設。printLayoutはcanonicalに常にelementsより後。
    const { sectionEnds } = statementMap;
    const anchor = sectionEnds.elements ?? Math.max(sectionEnds.layers ?? 0, sectionEnds.modifiers ?? 0, sectionEnds.version ?? 0);
    const lines = [
      ...newPlan.blocks.flatMap((block) => block.lines),
      ...(newPlan.activeSourceOutputLine ? [newPlan.activeSourceOutputLine] : [])
    ];
    if (lines.length > 0) insertBefore(ops, anchor + 1, anchor > 0 ? ["", ...lines] : lines);
    return;
  }

  const dropRange = (layoutId: string) => {
    if (publicOutputIds.has(layoutId)) {
      throw new UnappliedTextPatchError("公開レイヤーを参照する出力を安全に書き換えられません。");
    }
    const info = infoById.get(layoutId);
    if (!info) return;
    for (let line = info.range.startLine; line <= info.range.endLine; line += 1) setLineOp(ops, line, null);
  };

  // 保持レイアウトの順序が変わったらセクション書き直し(稀なパス)。
  const keptOldOrder = oldPlan.blocks
    .map((block) => block.layoutId)
    .filter((id) => newPlan.blocks.some((block) => block.layoutId === id));
  const keptNewOrder = newPlan.blocks
    .map((block) => block.layoutId)
    .filter((id) => oldBlockById.has(id));
  if (keptOldOrder.some((layoutId, index) => keptNewOrder[index] !== layoutId) &&
    keptOldOrder.some((layoutId) => sourceOnlyLayoutIds.has(layoutId) || annotatedLayoutIds.has(layoutId))) {
    throw new UnappliedTextPatchError(
      "source-owned文または数値の設定を含むprintLayoutの順序変更は、安全に適用できません。"
    );
  }
  if (keptOldOrder.join(" ") !== keptNewOrder.join(" ")) {
    const firstLine = Math.min(...[...infoById.values()].map((info) => info.range.startLine));
    for (const block of oldPlan.blocks) dropRange(block.layoutId);
    if (activeInfo) setLineOp(ops, activeInfo.line, null);
    insertBefore(ops, firstLine, [
      ...newPlan.blocks.flatMap((block) => block.lines),
      ...(newPlan.activeSourceOutputLine ? [newPlan.activeSourceOutputLine] : [])
    ]);
    return;
  }

  const lastBlockEnd = Math.max(...[...infoById].map(([id, info]) => {
    if (!publicOutputIds.has(id)) return info.range.endLine;
    const statement = old.statements[info.statementIndex];
    if (statement?.kind !== "svg" && statement?.kind !== "print") {
      throw new UnappliedTextPatchError("公開レイヤーを参照する出力を安全に書き換えられません。");
    }
    return Math.max(info.range.endLine, statement.documentRange.endLine);
  }));

  for (const block of oldPlan.blocks) {
    const newBlock = newPlan.blocks.find((item) => item.layoutId === block.layoutId);
    if (!newBlock) {
      dropRange(block.layoutId);
      continue;
    }
    if (newBlock.lines.join("\n") === block.lines.join("\n")) continue;
    const info = infoById.get(block.layoutId);
    if (!info) continue;
    const oldSvg = oldDocument.svgOutputs.find(output => output.id === block.layoutId);
    const newSvg = newDocument.svgOutputs.find(output => output.id === block.layoutId);
    const oldPrint = oldDocument.printOutputs.find(output => output.id === block.layoutId);
    const newPrint = newDocument.printOutputs.find(output => output.id === block.layoutId);
    const hasPublicLayer = (output: typeof oldSvg | typeof oldPrint) => output?.layers.some(layer => layer.publicLayer);
    if (hasPublicLayer(oldSvg) || hasPublicLayer(newSvg) || hasPublicLayer(oldPrint) || hasPublicLayer(newPrint)) {
      if (oldSvg && newSvg && typeof oldSvg.margin === "number" && typeof newSvg.margin === "number" &&
          Number.isFinite(newSvg.margin) && newSvg.margin >= 0 &&
          sameModelValue({ ...oldSvg, margin: newSvg.margin }, newSvg) &&
          patchAuthoredOutputNumber(ops, old, info, { kind: "svg", key: "margin" }, oldSvg.margin, newSvg.margin)) continue;
      if (oldPrint && newPrint && typeof oldPrint.overlap === "number" && typeof newPrint.overlap === "number" &&
          Number.isFinite(newPrint.overlap) && newPrint.overlap >= 0 &&
          sameModelValue({ ...oldPrint, overlap: newPrint.overlap }, newPrint) &&
          patchAuthoredOutputNumber(ops, old, info, { kind: "print", key: "overlap" }, oldPrint.overlap, newPrint.overlap)) continue;
      throw new UnappliedTextPatchError("公開レイヤーを参照する出力を安全に書き換えられません。");
    }
    const oldLayout = oldDocument.layouts.find((layout) => layout.id === block.layoutId);
    const newLayout = newDocument.layouts.find((layout) => layout.id === block.layoutId);
    if (annotatedLayoutIds.has(block.layoutId)) {
      if (oldLayout && newLayout && typeof oldLayout.scale === "number" && typeof newLayout.scale === "number" &&
          Number.isFinite(newLayout.scale) && newLayout.scale > 0 && oldLayout.scale !== newLayout.scale &&
          sameModelValue({ ...oldLayout, scale: newLayout.scale }, newLayout)) {
        const newWithOldScale = planSourceOutputSection({
          ...newDocument, layouts: newDocument.layouts.map(layout => layout.id === newLayout.id ? { ...layout, scale: oldLayout.scale } : layout)
        }, authoredEndpoints).blocks.find(candidate => candidate.layoutId === block.layoutId);
        if (newWithOldScale?.lines.join("\n") === block.lines.join("\n") &&
            patchAuthoredOutputNumber(ops, old, info, { kind: "layout", key: "scale" }, oldLayout.scale, newLayout.scale)) continue;
      }
      throw new UnappliedTextPatchError("レイアウトの数値の設定を新しいリテラルへ安全に対応付けられません。");
    }
    if (oldLayout && newLayout && sourceOnlyLayoutIds.has(block.layoutId)) {
      patchSourceOutputWithSourceChildren({
        ops,
        oldLayout,
        newLayout,
        newBlock,
        layoutInfo: info,
        statementMap,
        oldStatements: old.statements
      });
    } else {
      dropRange(block.layoutId);
      insertBefore(ops, info.range.startLine, newBlock.lines);
    }
  }

  // 追加レイアウト: 新配列順で、直後の既存レイアウトのブロック先頭の直前へ
  // (無ければ最終ブロックの直後へ)。
  newPlan.blocks.forEach((block, index) => {
    if (oldBlockById.has(block.layoutId)) return;
    let anchorLine: number | undefined;
    for (let after = index + 1; after < newPlan.blocks.length; after += 1) {
      const info = infoById.get(newPlan.blocks[after].layoutId);
      if (info) {
        anchorLine = info.range.startLine;
        break;
      }
    }
    insertBefore(ops, anchorLine ?? lastBlockEnd + 1, block.lines);
  });

  if (activeInfo) {
    const rawOldLine = old.sourceLines[activeInfo.line - 1] ?? "";
    if (newPlan.activeSourceOutputLine === null) {
      setLineOp(ops, activeInfo.line, null);
    } else if (oldPlan.activeSourceOutputLine !== newPlan.activeSourceOutputLine) {
      const replacement = preserveDslLineComments(
        newPlan.activeSourceOutputLine,
        sourceLexicalLineAt(old, activeInfo.line)
      );
      if (replacement !== rawOldLine) setLineOp(ops, activeInfo.line, replacement);
    }
  } else if (newPlan.activeSourceOutputLine !== null && oldPlan.activeSourceOutputLine !== newPlan.activeSourceOutputLine) {
    insertBefore(ops, lastBlockEnd + 1, [newPlan.activeSourceOutputLine]);
  }
};

// ==== スプライス組み立て・適用 ====

const buildSplicesFromOps = (lastLine: number, ops: PatchOps): LineSplice[] => {
  const splices: LineSplice[] = [];
  let line = 1;
  while (line <= lastLine + 1) {
    const inserted = ops.insertsBefore.get(line) ?? [];
    if (line <= lastLine && ops.lineOps.has(line)) {
      // 汚れた行の連続領域を1スプライスに畳む(行直前の挿入は位置どおり連結)。
      const start = line;
      const replacement: string[] = [];
      let cursor = line;
      while (cursor <= lastLine && ops.lineOps.has(cursor)) {
        replacement.push(...(ops.insertsBefore.get(cursor) ?? []));
        const op = ops.lineOps.get(cursor)!;
        if (op !== null) replacement.push(op);
        cursor += 1;
      }
      splices.push({ startLine: start, endLine: cursor - 1, replacementLines: replacement });
      line = cursor;
      continue;
    }
    if (inserted.length > 0) {
      splices.push({ startLine: line, endLine: line - 1, replacementLines: inserted });
    }
    line += 1;
  }
  return splices;
};

export const buildTextPatch = (input: TextPatchInput): LineSplice[] => {
  if (!input.old.document || !input.old.statementMap) {
    throw new Error("buildTextPatch: 旧コンパイル結果が不完全です(document/statementMapがnull)。");
  }
  const ops: PatchOps = { lineOps: new Map(), insertsBefore: new Map() };
  if (!input.skipElements) patchElements(input, ops);
  patchSourceOutputs(input, ops);
  return buildSplicesFromOps(input.old.sourceLines.length, ops);
};

export const applyLineSplices = (text: string, splices: readonly LineSplice[]): string => {
  // 無編集のsourceTextはdocumentFileが直接保存する。ここでは行単位codecを
  // 導入せず、未変更の文字列断片を再結合しない。これによりmixed改行文書でも
  // モデルパッチに触れない行の改行は保持される。
  const separators = [...text.matchAll(/\r?\n/g)].map((match) => match[0]);
  const newline = separators.length > 0 && separators.every((value) => value === "\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  let previousEnd = 0;
  let previousStart = 0;
  for (const splice of splices) {
    if (splice.endLine < splice.startLine - 1) {
      throw new Error(`applyLineSplices: 不正な範囲です (${splice.startLine}..${splice.endLine})`);
    }
    if (splice.startLine < previousStart || splice.startLine <= previousEnd) {
      throw new Error(
        `applyLineSplices: スプライスが未ソートまたは重複しています (${splice.startLine}..${splice.endLine})`
      );
    }
    if (splice.startLine < 1 || splice.endLine > lines.length) {
      throw new Error(`applyLineSplices: 行範囲が文書外です (${splice.startLine}..${splice.endLine})`);
    }
    previousStart = splice.startLine;
    previousEnd = Math.max(previousEnd, splice.endLine);
  }
  const starts = [0];
  const separatorLengths: number[] = [];
  for (const match of text.matchAll(/\r?\n/g)) {
    starts.push((match.index ?? 0) + match[0].length);
    separatorLengths.push(match[0].length);
  }
  let patched = text;
  for (let index = splices.length - 1; index >= 0; index -= 1) {
    const splice = splices[index];
    const startIndex = splice.startLine - 1;
    const deletesLines = splice.endLine >= splice.startLine;
    const replacement = splice.replacementLines.join(newline);
    let from: number;
    let to: number;
    let insert: string;

    if (!deletesLines) {
      from = startIndex < lines.length ? starts[startIndex] : text.length;
      to = from;
      insert = splice.replacementLines.length > 0
        ? startIndex < lines.length
          ? `${replacement}${newline}`
          : `${lines.length > 0 ? newline : ""}${replacement}`
        : "";
    } else if (splice.endLine < lines.length) {
      from = starts[startIndex];
      to = starts[splice.endLine];
      insert = splice.replacementLines.length > 0 ? `${replacement}${newline}` : "";
    } else if (startIndex === 0) {
      from = 0;
      to = text.length;
      insert = replacement;
    } else {
      from = starts[startIndex] - separatorLengths[startIndex - 1];
      to = text.length;
      insert = splice.replacementLines.length > 0 ? `${newline}${replacement}` : "";
    }
    patched = `${patched.slice(0, from)}${insert}${patched.slice(to)}`;
  }
  return patched;
};
