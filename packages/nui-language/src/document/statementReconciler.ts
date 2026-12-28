import { encodeIdentityTuple } from "./identityTuple";
import { statementTypeOf } from "../dsl/dslCompiler";
import { compileDslDocument } from "../dsl/dslDocument";
import { planDslRenameEditsResult } from "../dsl/dslRenameQuery";
import { isElementDslStatement } from "../dsl/dslParser";
import type { DslStatement } from "../dsl/dslTypes";
import { createCadElementId } from "../model/cadIds";
import type { CadElementType, ElementId } from "../types/geometry";
import { createStatementIdentity, type StatementIdentity } from "./statementIdentity";

// statementReconciler — 再パースされたDSL文書の各文へ、直前のコンパイル結果から
// 実行時要素IDを最大限継承させる純粋照合器。
//
// 継承は優先順位付きの6段階で行う。上位段階で対応付いた文は下位段階の対象から
// 除外され、判定はすべて決定論的(曖昧な候補は継承しない)。
//
//  1. 文テキスト(トリム済み生行)配列のLCS差分 — 不変領域はID直接継承。
//  2. 残余の完全キーマッチ「スコープキー+型+名前」 — 属性編集・同一スコープ内の
//     行移動。
//  3. LCS置換ハンク内の位置対応ペアリング(型+スコープキー一致) — リネームと
//     無名⇄有名の遷移。
//  4. 無名残余を「スコープキー+型+相対順序」でマッチ。
//  5. 残余全体で「名前+型」が新旧ちょうど1対1に対応する場合のみ継承 —
//     グループ跨ぎの移動(indent/outdent)・branch切替。
//  6. 残りの追加は新規ID、削除は消滅。リネーム+移動の同時実行と型変更は
//     対応不能で新規ID(許容制約)。
//
// 対象は要素文とsource-level identity-bearing文。typed declaration/set/module文、
// import / file re-exportなどはCadElementにはしないが、binding・lexical scope・
// module/import namespaceのownerになるため、同じ照合規則でopaque statement
// identityを継承する。

/** A source projection with an independent reconciler-owned identity. Other
 * projected statements still have physical and structural owners. */
export const isIdentityStatement = (statement: DslStatement) =>
  isElementDslStatement(statement) ||
  statement.kind === "namespace" ||
  statement.kind === "geometrySet" || statement.kind === "geometrySetApply" ||
  statement.kind === "extract" ||
  statement.kind === "transformation" ||
  statement.kind === "typedDeclaration" ||
  statement.kind === "next" ||
  statement.kind === "moduleDefinition" ||
  statement.kind === "example" ||
  statement.kind === "moduleInstance" ||
  statement.kind === "recordDefinition" ||
  statement.kind === "sewing" ||
  statement.kind === "layout" ||
  statement.kind === "print" ||
  statement.kind === "svg" ||
  statement.kind === "place" ||
  statement.kind === "layerDeclaration" ||
  statement.kind === "modifierDefinition" ||
  statement.kind === "import" ||
  statement.kind === "fileReExport" || statement.kind === "moduleExportBlock";

export type ReconcileInput = {
  /** Exact Source interpretation for private semantic rename proofs. */
  namespaceTransition?: true;
  oldStatements: readonly DslStatement[];
  /** 旧テキストの行配列(改行正規化済み)。CompiledDslDocument.sourceLines。 */
  oldLines: readonly string[];
  /** 旧文index(全文配列基準)→ 実行時要素ID。statementMap.elementIdByStatementIndex。 */
  oldElementIds: ReadonlyMap<number, ElementId>;
  /** 旧文index→ reconcilerが所有するidentity。typed declarationを含む。 */
  oldStatementIds?: ReadonlyMap<number, StatementIdentity>;
  newStatements: readonly DslStatement[];
  newLines: readonly string[];
};

export type ReconcileStage = 1 | 2 | 3 | 4 | 5 | 6;

export type ReconcileOptions = {
  /** 段階6の新規ID生成器。省略時は createCadElementId。テストでは決定論的生成器を注入する。 */
  createId?: (type: CadElementType) => ElementId;
  /** source-level non-element statement用のopaque identity生成器。 */
  createStatementId?: (
    kind:
      | "transformation"
      | "extract"
      | "typedDeclaration"
      | "next"
      | "moduleDefinition"
      | "example"
      | "moduleInstance"
      | "recordDefinition"
      | "sewing"
      | "layout"
      | "print"
      | "svg"
      | "place"
      | "layerDeclaration"
      | "modifierDefinition"
      | "import"
      | "fileReExport"
      | "moduleExportBlock"
  ) => StatementIdentity;
};

export type ReconcileResult = {
  /** 新文index(全文配列基準)→ ID。compileDslDocument の assignedElementIds へそのまま渡せる。 */
  assignedIds: Map<number, StatementIdentity>;
  /** 段階1〜5で旧IDを継承した文の数。 */
  inheritedCount: number;
  /** 段階6で新規生成されたID(assignedIds の部分集合)。 */
  createdIds: Map<number, StatementIdentity>;
  /** どの新文にも継承されなかった旧ID(旧文書順)。 */
  vanishedIds: StatementIdentity[];
  stageByNewStatementIndex: Map<number, ReconcileStage>;
};

export type DiffHunk = {
  oldStart: number;
  oldEnd: number;
  newStart: number;
  newEnd: number;
};

export type DiffResult = {
  pairs: Array<[number, number]>;
  hunks: DiffHunk[];
};

// DP LCSを走らせる中央領域サイズの上限。超える場合(実質的な全文置換)は
// 中央全体を1つの置換ハンクとして扱い、キー系段階(2〜5)に解決を委ねる。
const LCS_AREA_LIMIT = 250_000;

export const diffTexts = (oldTexts: readonly string[], newTexts: readonly string[]): DiffResult => {
  const n = oldTexts.length;
  const m = newTexts.length;
  let prefix = 0;
  while (prefix < n && prefix < m && oldTexts[prefix] === newTexts[prefix]) prefix += 1;
  let suffix = 0;
  while (
    suffix < n - prefix &&
    suffix < m - prefix &&
    oldTexts[n - 1 - suffix] === newTexts[m - 1 - suffix]
  ) {
    suffix += 1;
  }

  const pairs: Array<[number, number]> = [];
  for (let i = 0; i < prefix; i += 1) pairs.push([i, i]);

  const midN = n - suffix - prefix;
  const midM = m - suffix - prefix;
  if (midN > 0 && midM > 0 && midN * midM <= LCS_AREA_LIMIT) {
    // 逆向きDP + 前向きバックトラック(タイは旧側前進を優先=決定論)。
    const width = midM + 1;
    const dp = new Int32Array((midN + 1) * width);
    for (let i = midN - 1; i >= 0; i -= 1) {
      for (let j = midM - 1; j >= 0; j -= 1) {
        dp[i * width + j] =
          oldTexts[prefix + i] === newTexts[prefix + j]
            ? dp[(i + 1) * width + j + 1] + 1
            : Math.max(dp[(i + 1) * width + j], dp[i * width + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < midN && j < midM) {
      if (oldTexts[prefix + i] === newTexts[prefix + j]) {
        pairs.push([prefix + i, prefix + j]);
        i += 1;
        j += 1;
      } else if (dp[(i + 1) * width + j] >= dp[i * width + j + 1]) {
        i += 1;
      } else {
        j += 1;
      }
    }
  }

  for (let s = 0; s < suffix; s += 1) pairs.push([n - suffix + s, m - suffix + s]);

  const hunks: DiffHunk[] = [];
  let prevOld = -1;
  let prevNew = -1;
  for (const [oldIndex, newIndex] of [...pairs, [n, m] as [number, number]]) {
    if (oldIndex - prevOld > 1 || newIndex - prevNew > 1) {
      hunks.push({
        oldStart: prevOld + 1,
        oldEnd: oldIndex,
        newStart: prevNew + 1,
        newEnd: newIndex
      });
    }
    prevOld = oldIndex;
    prevNew = newIndex;
  }
  return { pairs, hunks };
};

const statementText = (statements: readonly DslStatement[], lines: readonly string[]) => {
  const hasDirectConst = statements.some(statement => statement.kind === "typedDeclaration" && statement.directModuleExportConst);
  const source = hasDirectConst ? lines.join("\n") : "";
  return statements.map((statement) =>
    statement.kind === "typedDeclaration" && statement.directModuleExportConst
      ? source.slice(statement.documentRange.from, statement.documentRange.to)
      : lines.slice(statement.line - 1, statement.endLine).map(line => line.trim()).join(" ")
  );
};

/** Only an exact semantic rename of this compiled source can witness a
 * relocation with rewritten references. Used in both directions. */
const exactSemanticRenameProduces = (
  compiled: ReturnType<typeof compileDslDocument>, source: string, expected: string, nameFrom: number, newName: string
): boolean => {
  if (compiled.diagnostics.some(item => item.severity === "error")) return false;
  const sourceRevision = compiled.spans.sourceMap.sourceRevision;
  const rename = planDslRenameEditsResult({
    source: { normalizedSource: source, sourceRevision },
    semantic: { compiled, sourceRevision }
  }, nameFrom, newName);
  return rename.status === "ok" &&
    [...rename.plan.edits].sort((a,b)=>b.from-a.from).reduce((text,edit)=>
      text.slice(0,edit.from)+edit.newText+text.slice(edit.to),source)===expected;
};

export const reconcileStatements = (
  input: ReconcileInput,
  options: ReconcileOptions = {}
): ReconcileResult => {
  const { oldStatements, oldLines, oldElementIds, oldStatementIds = oldElementIds, newStatements, newLines } = input;
  const createId = options.createId ?? createCadElementId;
  const createStatementId = options.createStatementId ?? createStatementIdentity;

  const oldTexts = statementText(oldStatements, oldLines);
  const newTexts = statementText(newStatements, newLines);
  const { pairs, hunks } = diffTexts(oldTexts, newTexts);

  const assignedIds = new Map<number, StatementIdentity>();
  const stageByNewStatementIndex = new Map<number, ReconcileStage>();
  const createdIds = new Map<number, StatementIdentity>();

  const identityKindOf = (statement: DslStatement) =>
    statement.kind === "namespace" ||
    statement.kind === "geometrySet" || statement.kind === "geometrySetApply" ||
    statement.kind === "extract" ||
    statement.kind === "transformation" ||
    statement.kind === "typedDeclaration" ||
    statement.kind === "next" ||
    statement.kind === "moduleDefinition" ||
    statement.kind === "example" ||
    statement.kind === "moduleInstance" ||
    statement.kind === "recordDefinition" ||
    statement.kind === "sewing" ||
    statement.kind === "layout" ||
    statement.kind === "print" ||
    statement.kind === "svg" ||
    statement.kind === "place" ||
    statement.kind === "layerDeclaration" ||
    statement.kind === "modifierDefinition" ||
    statement.kind === "import" ||
    statement.kind === "fileReExport" || statement.kind === "moduleExportBlock"
      ? statement.kind === "sewing" ? `sewing:${statement.operation}` : statement.kind === "transformation" ? `transformation:${statement.construction}` : statement.kind
      : statementTypeOf(statement);

  // 残余(未対応のidentity-bearing文index)。
  const oldResidue = new Set<number>();
  oldStatements.forEach((statement, index) => {
    if (isIdentityStatement(statement) && oldStatementIds.has(index)) oldResidue.add(index);
  });
  const newResidue = new Set<number>();
  newStatements.forEach((statement, index) => {
    if (isIdentityStatement(statement)) newResidue.add(index);
  });

  // ブロック対応: 旧開き文index → マッチ済みフラグ / 新開き文index → 旧開き文index。
  const matchedOldBlocks = new Set<number>();
  const oldBlockByNewBlock = new Map<number, number>();
  const scopeKeyCache = { old: new Map<number, string>(), new: new Map<number, string>() };

  const match = (oldIndex: number, newIndex: number, stage: ReconcileStage) => {
    const id = oldStatementIds.get(oldIndex);
    if (id === undefined) return;
    assignedIds.set(newIndex, id);
    stageByNewStatementIndex.set(newIndex, stage);
    oldResidue.delete(oldIndex);
    newResidue.delete(newIndex);
    if ((oldStatements[oldIndex].opensBlock || oldStatements[oldIndex].kind === "extract") && (newStatements[newIndex].opensBlock || newStatements[newIndex].kind === "extract")) {
      matchedOldBlocks.add(oldIndex);
      oldBlockByNewBlock.set(newIndex, oldIndex);
      // A paired parent changes descendant keys on both sides, including keys
      // needed by a later hunk in this same matching wave.
      scopeKeyCache.old.clear();
      scopeKeyCache.new.clear();
    }
  };

  // ==== 段階1: LCS一致領域 ====
  for (const [oldIndex, newIndex] of pairs) {
    const oldStatement = oldStatements[oldIndex];
    const newStatement = newStatements[newIndex];
    if ((oldStatement.opensBlock || oldStatement.kind === "extract") && (newStatement.opensBlock || newStatement.kind === "extract")) {
      // 非要素ブロック(layout)もスコープキーには影響しないが、記録は無害。
      matchedOldBlocks.add(oldIndex);
      oldBlockByNewBlock.set(newIndex, oldIndex);
    }
    if (!isIdentityStatement(newStatement)) continue;
    if (!oldResidue.has(oldIndex) || !newResidue.has(newIndex)) continue;
    match(oldIndex, newIndex, 1);
  }
  // A previously authored direct const can split into an ordinary const and
  // the exact in-place public mapping. Preserve identity for this specific
  // relocation, not for a generic moved-and-renamed declaration. Anchor both
  // tables in already matched Module definitions and compare the authored
  // declaration and complete table bytes (including sibling/entry order),
  // or the exact existing semantic backing-rename plan for dependent edits.
  if (oldStatements.some(statement => statement.kind === "typedDeclaration" && statement.directModuleExportConst)) {
    const oldSource = oldLines.join("\n");
    const newSource = newLines.join("\n");
    let beforeRename: ReturnType<typeof compileDslDocument> | undefined;
    const exactBackingRename = (nameFrom: number, newName: string): boolean => {
      // Only the existing semantic planner may identify additional edits.
      // Compare actual post-edit bytes, not identifier-shaped differences
      // (which could change another slot, shadowed name, comment or string).
      const compiled = beforeRename ??= compileDslDocument(oldSource, {
        assignedStatementIds: oldStatementIds,
        stagedRootScalarReferenceRoles: true, namespaceTransition: input.namespaceTransition
      });
      return exactSemanticRenameProduces(compiled, oldSource, newSource, nameFrom, newName);
    };
    const proposals: Array<{ oldConst: number; newConst: number; oldTable: number; newTable: number }> = [];
    for (const [newTableIndex, table] of newStatements.entries()) {
      if (table.kind !== "moduleExportBlock" || table.enclosing?.statementIndex === undefined) continue;
      const beforeOwner = oldBlockByNewBlock.get(table.enclosing.statementIndex);
      if (beforeOwner === undefined || oldStatements[beforeOwner]?.kind !== "moduleDefinition" ||
          newStatements[table.enclosing.statementIndex]?.kind !== "moduleDefinition") continue;
      const oldTables = oldStatements.flatMap((candidate, index) => candidate.kind === "moduleExportBlock" &&
        candidate.enclosing?.statementIndex === beforeOwner ? [{ table: candidate, index }] : []);
      if (oldTables.length !== 1 || newStatements.filter(candidate =>
        candidate.kind === "moduleExportBlock" && candidate.enclosing?.statementIndex === table.enclosing!.statementIndex).length !== 1) continue;
      const oldTable = oldTables[0]!;
      if (oldTable.table.entries.length !== table.entries.length) continue;
      const movedCandidates = newStatements.flatMap((candidate, index) => candidate.kind === "typedDeclaration" &&
        !candidate.directModuleExportConst && !candidate.exported &&
        candidate.enclosing?.statementIndex === table.enclosing!.statementIndex &&
        candidate.endLine + 1 === table.line ? [{ candidate, index }] : []);
      if (movedCandidates.length !== 1) continue;
      const { candidate, index: newConst } = movedCandidates[0]!;
      const candidateStart = candidate.keywordPhysicalSpan?.segments[0]?.from;
      const candidateName = candidate.namePhysicalSpan?.segments[0];
      if (candidateStart === undefined || !candidateName) continue;
      const candidateEnd = candidate.physicalSpan.segments.at(-1)?.to;
      if (candidateEnd === undefined) continue;
      const afterText = newSource.slice(candidateStart, candidateEnd);
      const beforeTableText = oldSource.slice(oldTable.table.documentRange.from, oldTable.table.documentRange.to);
      const afterTableText = newSource.slice(table.documentRange.from, table.documentRange.to);
      for (const [entryIndex, entry] of oldTable.table.entries.entries()) {
        const range = entry.directConstPhysicalSpan;
        const first = range?.segments[0], last = range?.segments.at(-1), name = entry.namePhysicalSpan?.segments[0];
        const mapping = table.entries[entryIndex];
        if (!first || !last || !name || !mapping || mapping.shorthand || mapping.directConstSpan || mapping.layerKeywordSpan ||
            mapping.targetSegments.length !== 1 || mapping.targetSegments[0]?.name !== candidate.name ||
            (entry.name !== mapping.name && entry.name !== candidate.name) ||
            (entry.name === mapping.name && entry.name === candidate.name)) continue;
        const begin = first.from - oldTable.table.documentRange.from;
        const end = last.to - oldTable.table.documentRange.from;
        const oldDecl = oldSource.slice(first.from, last.to);
        const renamed = oldDecl.slice(0, name.from - first.from) + candidate.name + oldDecl.slice(name.to - first.from);
        if (afterText !== renamed) continue;
        const mappingText = `${mapping.name}: ${candidate.name}`;
        const retained = (extra: string) => beforeTableText.slice(0, begin) + mappingText + extra + beforeTableText.slice(end);
        if (afterTableText !== retained("") &&
            (entryIndex + 1 >= table.entries.length || afterTableText !== retained(",")) &&
            (mapping.name !== entry.name || !exactBackingRename(name.from, candidate.name))) continue;
        const oldConst = oldStatements.findIndex(statement => statement.kind === "typedDeclaration" &&
          statement.directModuleExportConst === true && statement.enclosing?.statementIndex === beforeOwner &&
          statement.documentRange.from === first.from && statement.documentRange.to === last.to &&
          statement.namePhysicalSpan?.segments[0]?.from === name.from);
        if (oldConst >= 0) proposals.push({ oldConst, newConst, oldTable: oldTable.index, newTable: newTableIndex });
      }
    }
    for (const proposal of proposals) {
      const { oldConst, newConst, oldTable, newTable } = proposal;
      if (proposals.filter(candidate => candidate.oldConst === oldConst || candidate.newConst === newConst ||
          candidate.oldTable === oldTable || candidate.newTable === newTable).length !== 1) continue;
      const ready = (before: number, after: number) =>
        (oldResidue.has(before) && newResidue.has(after)) || assignedIds.get(after) === oldStatementIds.get(before);
      if (!ready(oldConst, newConst) || !ready(oldTable, newTable)) continue;
      if (newResidue.has(newConst)) match(oldConst, newConst, 2);
      if (newResidue.has(newTable)) match(oldTable, newTable, 2);
    }
  }
  // Reverse the exact direct-export backing relocation during an Undo in
  // the transition interpretation. The same semantic command must reproduce
  // every prior byte. A coincidental same name or moved declaration alone is
  // never identity evidence; no persistent text-to-ID guess is needed.
  if (input.namespaceTransition && newStatements.some((statement,index) =>
      statement.kind === "typedDeclaration" && statement.directModuleExportConst && newResidue.has(index))) {
    const priorText = oldLines.join("\n"), restoredText = newLines.join("\n");
    let restored: ReturnType<typeof compileDslDocument> | undefined;
    const proposals: Array<{ oldConst: number; newConst: number; oldTable: number; newTable: number }> = [];
    for (const [newConst, direct] of newStatements.entries()) {
      if (direct.kind !== "typedDeclaration" || !direct.directModuleExportConst ||
          !direct.namePhysicalSpan || !newResidue.has(newConst) || !direct.enclosing) continue;
      const oldOwner = oldBlockByNewBlock.get(direct.enclosing.statementIndex);
      if (oldOwner === undefined || oldStatements[oldOwner]?.kind !== "moduleDefinition") continue;
      const oldTables = oldStatements.flatMap((statement,index) => statement.kind === "moduleExportBlock" &&
        statement.enclosing?.statementIndex === oldOwner ? [{statement,index}] : []);
      const newTables = newStatements.flatMap((statement,index) => statement.kind === "moduleExportBlock" &&
        statement.enclosing?.statementIndex === direct.enclosing!.statementIndex ? [{statement,index}] : []);
      if (oldTables.length !== 1 || newTables.length !== 1) continue;
      const {statement:oldTable,index:oldTableIndex} = oldTables[0]!;
      const {index:newTableIndex} = newTables[0]!;
      const mappings = oldTable.entries.filter(entry=>entry.name === direct.name && !entry.shorthand &&
        !entry.directConstSpan && !entry.layerKeywordSpan && entry.targetSegments.length === 1);
      if (mappings.length !== 1) continue;
      const backingName = mappings[0]!.targetSegments[0]!.name;
      const oldMatches = oldStatements.flatMap((statement,index)=>statement.kind === "typedDeclaration" &&
        !statement.directModuleExportConst && !statement.exported && statement.name === backingName &&
        statement.enclosing?.statementIndex === oldOwner && statement.endLine + 1 === oldTable.line &&
        oldResidue.has(index) ? [index] : []);
      if (oldMatches.length !== 1 || backingName === direct.name) continue;
      const compiled = restored ??= compileDslDocument(restoredText, {
        stagedRootScalarReferenceRoles:true, namespaceTransition:input.namespaceTransition,
        assignedStatementIds:new Map(newStatements.map((_,index)=>[index,`inverse-backing:${index}`]))
      });
      const nameAt = direct.namePhysicalSpan.segments[0]?.from;
      if (nameAt === undefined || !exactSemanticRenameProduces(compiled,restoredText,priorText,nameAt,backingName)) continue;
      proposals.push({oldConst:oldMatches[0]!,newConst,oldTable:oldTableIndex,newTable:newTableIndex});
    }
    for (const proposal of proposals) {
      const {oldConst,newConst,oldTable,newTable}=proposal;
      if(proposals.filter(candidate=>candidate.oldConst===oldConst||candidate.newConst===newConst||
          candidate.oldTable===oldTable||candidate.newTable===newTable).length!==1)continue;
      const ready=(before:number,after:number)=>
        oldResidue.has(before)&&newResidue.has(after)||assignedIds.get(after)===oldStatementIds.get(before);
      if(!ready(oldConst,newConst)||!ready(oldTable,newTable))continue;
      if(newResidue.has(newConst))match(oldConst,newConst,2);
      if(newResidue.has(newTable))match(oldTable,newTable,2);
    }
  }
  // ==== スコープキー(親の対応が変わるまでのみ再利用) ====
  const computeScopeKey = (side: "old" | "new", index: number): string => {
    const statements = side === "old" ? oldStatements : newStatements;
    const enclosing = statements[index].enclosing;
    if (!enclosing) return "root";
    const parentIndex = enclosing.statementIndex;
    const parent = statements[parentIndex];
    const branchSuffix =
      isElementDslStatement(parent) && statementTypeOf(parent) === "conditionalGroup"
        ? `#${enclosing.branch}`
        : "";
    const pairedOldIndex =
      side === "old"
        ? matchedOldBlocks.has(parentIndex)
          ? parentIndex
          : undefined
        : oldBlockByNewBlock.get(parentIndex);
    if (pairedOldIndex !== undefined) return `blk:${pairedOldIndex}${branchSuffix}`;
    if (parent.name) {
      const parentType = isElementDslStatement(parent) ? statementTypeOf(parent) : parent.kind;
      return `${scopeKey(side, parentIndex)}/name:${parentType}:${parent.name}${branchSuffix}`;
    }
    // 無名・未対応の親ブロック配下はキー系マッチに参加できない(一意センチネル)。
    return `⊥${side}:${parentIndex}${branchSuffix}`;
  };
  const scopeKey = (side: "old" | "new", index: number): string => {
    const cached = scopeKeyCache[side].get(index);
    if (cached !== undefined) return cached;
    const key = computeScopeKey(side, index);
    scopeKeyCache[side].set(index, key);
    return key;
  };

  const residueList = (residue: Set<number>) => [...residue].sort((a, b) => a - b);

  // ==== 段階2: 完全キーマッチ(名前付き、両側とも候補が1つの場合のみ) ====
  // 親ブロックのマッチが同段階内で子のキーを変えるため、不動点まで反復する。
  const runExactKeyStage = () => {
    let progress = true;
    while (progress) {
      progress = false;
      const oldByKey = new Map<string, number[]>();
      for (const index of residueList(oldResidue)) {
        const statement = oldStatements[index];
        if (!statement.name) continue;
        const key = `${scopeKey("old", index)}|${identityKindOf(statement)}|${statement.name}`;
        oldByKey.set(key, [...(oldByKey.get(key) ?? []), index]);
      }
      const newByKey = new Map<string, number[]>();
      for (const index of residueList(newResidue)) {
        const statement = newStatements[index];
        if (!statement.name) continue;
        const key = `${scopeKey("new", index)}|${identityKindOf(statement)}|${statement.name}`;
        newByKey.set(key, [...(newByKey.get(key) ?? []), index]);
      }
      for (const [key, newIndexes] of newByKey) {
        const oldIndexes = oldByKey.get(key);
        if (!oldIndexes || oldIndexes.length !== 1 || newIndexes.length !== 1) continue;
        if (!oldResidue.has(oldIndexes[0]) || !newResidue.has(newIndexes[0])) continue;
        match(oldIndexes[0], newIndexes[0], 2);
        progress = true;
      }
    }
  };
  runExactKeyStage();

  // ==== 段階3: 置換ハンク内の位置対応ペアリング(型+スコープキー一致) ====
  const replaceHunks = hunks.filter(
    (hunk) => hunk.oldEnd > hunk.oldStart && hunk.newEnd > hunk.newStart
  );
  // Both relocation and rename fallback use the same unique authored
  // name/kind proof. Do not let a positional replacement steal the identity
  // of a moved declaration that is still present inside the same edit hunk.
  const uniqueNamedRelocationPairs = (): readonly (readonly [number,number])[] => {
    const oldByKey = new Map<string, number[]>();
    const newByKey = new Map<string, number[]>();
    for (const [residue, statements, groups] of [
      [oldResidue,oldStatements,oldByKey],
      [newResidue,newStatements,newByKey]
    ] as const) {
      for (const index of residueList(residue)) {
        const statement=statements[index]!;
        const key=JSON.stringify([statement.name,identityKindOf(statement)]);
        groups.set(key,[...(groups.get(key)??[]),index]);
      }
    }
    return [...newByKey].flatMap(([key,newIndexes])=>{
      const oldIndexes=oldByKey.get(key);
      return oldIndexes?.length===1 && newIndexes.length===1
        ? [[oldIndexes[0]!,newIndexes[0]!] as const] : [];
    });
  };
  for (const [oldIndex,newIndex] of uniqueNamedRelocationPairs()) {
    if (!oldStatements[oldIndex]?.name||!oldResidue.has(oldIndex)||!newResidue.has(newIndex)) continue;
    const oldScope=scopeKey("old",oldIndex),newScope=scopeKey("new",newIndex);
    if(oldScope===newScope)continue;
    const hunk=replaceHunks.find(candidate=>
      oldIndex>=candidate.oldStart&&oldIndex<candidate.oldEnd&&
      newIndex>=candidate.newStart&&newIndex<candidate.newEnd);
    if(!hunk)continue;
    const kind=identityKindOf(oldStatements[oldIndex]!);
    const hasPositionalAlternative=(side:"old"|"new",start:number,end:number,excluded:number,scope:string)=>{
      const residue=side==="old"?oldResidue:newResidue;
      const statements=side==="old"?oldStatements:newStatements;
      for(let index=start;index<end;index++){
        if(residue.has(index)&&index!==excluded&&identityKindOf(statements[index]!)===kind&&
          scopeKey(side,index)===scope)return true;
      }
      return false;
    };
    if(hasPositionalAlternative("new",hunk.newStart,hunk.newEnd,newIndex,oldScope)||
      hasPositionalAlternative("old",hunk.oldStart,hunk.oldEnd,oldIndex,newScope))match(oldIndex,newIndex,5);
  }

  // The named point declaration is the same authored object when its
  // coordinate/XY/polar *representation* changes in place. This is Source
  // identity, not a proof that its numeric value is unchanged. Keep the
  // rule confined to one exact replacement hunk, the same lexical owner
  // and a unique identical name. All other construction/type changes,
  // moved-and-renamed drawings and ambiguous declarations keep the
  // ordinary reconciliation rules.
  const pointRepresentation=(statement:DslStatement)=>
    statement.kind==="element"&&statement.category==="point"&&!statement.extractPart&&
    !statement.opensBlock&&["coordinate","offset","polar"].includes(statement.construction??"");
  const pointNameCounts=new Map<"old"|"new",Map<string,number>>();
  const uniquePointName=(side:"old"|"new",index:number)=>{
    const statements=side==="old"?oldStatements:newStatements,name=statements[index]!.name;
    if(!name)return false;
    let counts=pointNameCounts.get(side);
    const key=(i:number)=>JSON.stringify([scopeKey(side,i),statements[i]!.name]);
    if(!counts){
      counts=new Map();
      for(let i=0;i<statements.length;i++)if(isIdentityStatement(statements[i]!)&&statements[i]!.name){
        const k=key(i);counts.set(k,(counts.get(k)??0)+1);
      }
      pointNameCounts.set(side,counts);
    }
    return counts.get(key(index))===1;
  };
  for(const hunk of replaceHunks){
    if(hunk.oldEnd-hunk.oldStart!==1||hunk.newEnd-hunk.newStart!==1)continue;
    const oldIndex=hunk.oldStart,newIndex=hunk.newStart,old=oldStatements[oldIndex]!,next=newStatements[newIndex]!;
    if(!oldResidue.has(oldIndex)||!newResidue.has(newIndex)||!pointRepresentation(old)||!pointRepresentation(next)||
      old.name!==next.name||identityKindOf(old)===identityKindOf(next)||scopeKey("old",oldIndex)!==scopeKey("new",newIndex)||
      !uniquePointName("old",oldIndex)||!uniquePointName("new",newIndex))continue;
    match(oldIndex,newIndex,3);
  }

  {
    let progress = true;
    while (progress) {
      progress = false;
      for (const hunk of replaceHunks) {
        const oldGroups = new Map<string, number[]>();
        // Hunks are disjoint ordered source-index ranges. Visit only this
        // range, retaining the same ascending residual order and live scope
        // keys after any parent paired by an earlier hunk.
        for (let index = hunk.oldStart; index < hunk.oldEnd; index += 1) {
          if (!oldResidue.has(index)) continue;
          const key = `${identityKindOf(oldStatements[index])}|${scopeKey("old", index)}`;
          oldGroups.set(key, [...(oldGroups.get(key) ?? []), index]);
        }
        const newGroups = new Map<string, number[]>();
        for (let index = hunk.newStart; index < hunk.newEnd; index += 1) {
          if (!newResidue.has(index)) continue;
          const key = `${identityKindOf(newStatements[index])}|${scopeKey("new", index)}`;
          newGroups.set(key, [...(newGroups.get(key) ?? []), index]);
        }
        for (const [key, newIndexes] of newGroups) {
          const oldIndexes = oldGroups.get(key);
          if (!oldIndexes) continue;
          const count = Math.min(oldIndexes.length, newIndexes.length);
          for (let pairIndex = 0; pairIndex < count; pairIndex += 1) {
            match(oldIndexes[pairIndex], newIndexes[pairIndex], 3);
            progress = true;
          }
        }
      }
    }
  }

  // ==== 段階4: 無名残余を「スコープキー+型+相対順序」で zip ====
  {
    let progress = true;
    while (progress) {
      progress = false;
      const oldGroups = new Map<string, number[]>();
      for (const index of residueList(oldResidue)) {
        const statement = oldStatements[index];
        if (statement.name) continue;
        const key = `${scopeKey("old", index)}|${identityKindOf(statement)}`;
        oldGroups.set(key, [...(oldGroups.get(key) ?? []), index]);
      }
      const newGroups = new Map<string, number[]>();
      for (const index of residueList(newResidue)) {
        const statement = newStatements[index];
        if (statement.name) continue;
        const key = `${scopeKey("new", index)}|${identityKindOf(statement)}`;
        newGroups.set(key, [...(newGroups.get(key) ?? []), index]);
      }
      for (const [key, newIndexes] of newGroups) {
        const oldIndexes = oldGroups.get(key);
        if (!oldIndexes) continue;
        const count = Math.min(oldIndexes.length, newIndexes.length);
        for (let pairIndex = 0; pairIndex < count; pairIndex += 1) {
          match(oldIndexes[pairIndex], newIndexes[pairIndex], 4);
          progress = true;
        }
      }
    }
  }

  // ==== 段階5: 残余全体で「名前+型」が新旧1対1のときのみ継承(スコープ非依存) ====
  // グループ跨ぎの移動(indent/outdent)・branch切替をここで救済する。
  for (const [oldIndex,newIndex] of uniqueNamedRelocationPairs()) {
    if(oldResidue.has(oldIndex)&&newResidue.has(newIndex))match(oldIndex,newIndex,5);
  }

  let inheritedCount = assignedIds.size;

  // ==== 段階6: 新規ID / 消滅 ====
  for (const index of residueList(newResidue)) {
    const statement = newStatements[index];
    const id = statement.kind === "extract" ||
      statement.kind === "transformation" ||
      statement.kind === "typedDeclaration" ||
      statement.kind === "next" ||
      statement.kind === "moduleDefinition" ||
      statement.kind === "example" ||
      statement.kind === "moduleInstance" ||
      statement.kind === "recordDefinition" ||
      statement.kind === "sewing" ||
      statement.kind === "layout" ||
      statement.kind === "print" ||
      statement.kind === "svg" ||
      statement.kind === "place" ||
      statement.kind === "layerDeclaration" ||
      statement.kind === "modifierDefinition" ||
      statement.kind === "import" ||
      statement.kind === "fileReExport" || statement.kind === "moduleExportBlock"
      ? createStatementId(statement.kind)
      : createId(statementTypeOf(statement));
    assignedIds.set(index, id);
    createdIds.set(index, id);
    stageByNewStatementIndex.set(index, 6);
  }
  const changedOwnerIds: string[] = [];
  const oldIndexById = new Map([...oldStatementIds].map(([index, id]) => [id, index]));
  for (const [index, statement] of newStatements.entries()) {
    if (statement.kind !== "element" || !statement.extractPart) continue;
    const id = assignedIds.get(index), headId = assignedIds.get(statement.extractPart.declarationIndex);
    if (!id || !headId) throw new Error("extract member reconciliation requires its declaration identity");
    const oldIndex = oldIndexById.get(id);
    const old = oldIndex === undefined ? undefined : oldStatements[oldIndex];
    const oldHead = old?.kind === "element" && old.extractPart ? oldStatementIds.get(old.extractPart.declarationIndex) : undefined;
    if (oldHead === headId) continue;
    const ownedId = `extract-part:${encodeIdentityTuple([headId, id])}`;
    assignedIds.set(index, ownedId);
    createdIds.set(index, ownedId);
    if (oldIndex !== undefined) { inheritedCount--; changedOwnerIds.push(id); }
    stageByNewStatementIndex.set(index, 6);
  }
  const vanishedIds = residueList(oldResidue)
    .map((index) => oldStatementIds.get(index))
    .filter((id): id is StatementIdentity => id !== undefined);

  return { assignedIds, inheritedCount, createdIds, vanishedIds: [...vanishedIds, ...changedOwnerIds], stageByNewStatementIndex };
};
