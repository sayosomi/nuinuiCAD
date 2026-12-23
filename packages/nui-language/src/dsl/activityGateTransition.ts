import type { DslDiagnostic, DslStatement } from "./dslTypes";
import {
  physicalSpanForLogicalRange,
  type DslPhysicalSpan, type LogicalStatement, type LogicalStatementSourceMap
} from "./logicalStatementSourceMap";

type GateOwner = "element" | "group" | "extract" | "transformCopy" | "moduleInstance" |
  "style" | "layerDeclaration" | "layerConfiguration" | "transformation";

// Inspect authored options only, before generated members and inherited activity
// are projected. A Module call's ordinary arguments are a separate AST field.
export const reportRetiredActivityGates = (
  statement: DslStatement, logical: LogicalStatement, map: LogicalStatementSourceMap, diagnostics: DslDiagnostic[]
) => {
  const report = (owner: GateOwner, key: string, physicalSpan?: DslPhysicalSpan | null) => {
    if (key !== "enabled" && key !== "visible") return;
    const effect = owner === "transformation" ? "変形の実行" :
      owner === "layerDeclaration" || owner === "layerConfiguration" ? "Canvas の表示" :
      key === "enabled" ? "評価対象と依存関係" : "描画と出力";
    const from = physicalSpan?.segments[0]?.from;
    const line = from === undefined ? statement.line :
      statement.line + (map.source.slice(logical.range.from, from).match(/\n/g)?.length ?? 0);
    diagnostics.push({
      severity: "error", code: `retired-activity-${owner}-${key}`,
      message: `「${key}」は廃止されました。削除すると${effect}が変わる可能性があります。移行内容を確認してください。`,
      line, column: from === undefined ? 1 : from - map.source.lastIndexOf("\n", from),
      physicalSpan: physicalSpan ?? undefined, exactSpanOnly: true
    });
  };

  if (statement.kind === "moduleInstance") {
    for (const option of statement.options) report(statement.kind, option.name, option.namePhysicalSpan);
  } else if (statement.kind === "modifierProperty") {
    if (statement.property.key === "visible") report("style", "visible", statement.property.keyPhysicalSpan);
  } else if (statement.kind === "element" || statement.kind === "group" || statement.kind === "extract" ||
             statement.kind === "layerDeclaration" || statement.kind === "transformation") {
    const owner = statement.kind === "extract" ? statement.declaration :
      statement.kind === "layerDeclaration" && statement.configuration ? "layerConfiguration" : statement.kind;
    for (const { key, keyStart } of statement.attrs) {
      if (key !== "enabled" && key !== "visible") continue;
      if (statement.kind === "transformation" && key !== "enabled") continue;
      report(owner, key, physicalSpanForLogicalRange(map, logical, { start: keyStart, end: keyStart + key.length }));
    }
  }
};
