import type { DslDiagnostic, DslSpan, DslStatement } from "./dslTypes";
import {
  physicalSpanForLogicalRange,
  type DslPhysicalSpan, type LogicalStatement, type LogicalStatementSourceMap
} from "./logicalStatementSourceMap";

type GateOwner = "element" | "group" | "extract" | "transformCopy" | "moduleInstance" |
  "style" | "layerDeclaration" | "layerConfiguration" | "transformation";

export const isActivityGateKey = (key: string) => key === "enabled" || key === "visible";

type AuthoredGate = {
  owner: GateOwner;
  key: string;
  keySpan: DslSpan | null;
  value: DslPhysicalSpan | null | undefined;
};

// Inspect authored options only, before generated members and inherited activity
// are projected. A Module call's ordinary arguments are a separate AST field.
function* authoredGates(statement: DslStatement): Generator<AuthoredGate> {
  if (statement.kind === "moduleInstance") {
    for (const option of statement.options) {
      if (isActivityGateKey(option.name)) yield {
        owner: statement.kind, key: option.name, keySpan: option.nameSpan, value: option.valuePhysicalSpan
      };
    }
  } else if (statement.kind === "modifierProperty") {
    const { key, keySpan, valuePhysicalSpan } = statement.property;
    if (key === "visible") yield { owner: "style", key, keySpan, value: valuePhysicalSpan };
  } else if ((statement.kind === "element" && !statement.extractPart) || statement.kind === "group" ||
             statement.kind === "extract" || statement.kind === "layerDeclaration" || statement.kind === "transformation") {
    const owner = statement.kind === "extract" ? statement.declaration :
      statement.kind === "layerDeclaration" && statement.configuration ? "layerConfiguration" : statement.kind;
    for (const { key, keyStart, physicalSpan } of statement.attrs) {
      if (!isActivityGateKey(key) || (statement.kind === "transformation" && key !== "enabled")) continue;
      yield { owner, key, keySpan: { start: keyStart, end: keyStart + key.length }, value: physicalSpan };
    }
  }
}

export const targetsRetiredActivityValue = (statement: DslStatement, selection: DslSpan) => {
  for (const gate of authoredGates(statement)) {
    if (gate.value?.segments.some(segment => selection.start >= segment.from && selection.end <= segment.to)) return true;
  }
  return false;
};

export const reportRetiredActivityGates = (
  statement: DslStatement, logical: LogicalStatement, map: LogicalStatementSourceMap, diagnostics: DslDiagnostic[]
) => {
  for (const { owner, key, keySpan } of authoredGates(statement)) {
    const physicalSpan = keySpan && physicalSpanForLogicalRange(map, logical, keySpan);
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
  }
};
