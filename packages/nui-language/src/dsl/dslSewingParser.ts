import { matchingDslDelimiter, scanCallArgs, type DslArgScanError, type ScannedArg } from "./dslArgScanner";
import { isPanelGroup, sewingArguments, sewingKeywords, type SewingOperation } from "./dslSewingSyntax";
import { isAuthoredDslName } from "./dslTokens";
import type { DslSpan, DslStatement, DslStatementBase } from "./dslTypes";

type SewingStatement = Extract<DslStatement, { kind: "sewing" }>;
type Parsed = Pick<DslStatementBase, "name" | "nameSpan" | "keywordSpan" | "opensBlock" | "payloadSpans" | "attrs">
  & Pick<SewingStatement, "operation" | "exported" | "exportSpan" | "members">;

const isName = (value: string) => isAuthoredDslName(value) && !value.includes(".");
const isOperation = (value: string): value is SewingOperation => Object.hasOwn(sewingKeywords, value);

export function sewingPlacementError(statement: DslStatement, parent?: string): string | null {
  const inside = parent === "assembly" || parent === "bothSides";
  if (statement.kind !== "sewing") return inside ? `${parent} の中では縫製の指定だけが使えます。` : null;
  const op = statement.operation;
  if (op === "panel") return !parent || parent === "moduleDefinition" ? null : "panel はルートまたは module 直下に定義してください。";
  if (op === "assembly" || op === "fabric") return parent ? `${op} はルートに定義してください。` : null;
  if (op === "bothSides") return parent === "assembly" ? null : "bothSides は assembly 直下に書いてください。";
  return inside ? null : `${op} は assembly の中に書いてください。`;
}

export function parseSewingStatement(source: string, opensOnNextLine: boolean):
  { statement?: Parsed; diagnostics: DslArgScanError[] } | null {
  const head = /^(export\s+)?([a-zA-Z]+)(?=\s|[({[]|$)/.exec(source);
  if (!head || !isOperation(head[2]) || /^color\s*:/.test(source)) return null;
  const operation = head[2];
  const exported = !!head[1];
  const keywordSpan = { start: head[1]?.length ?? 0, end: head[0].length };
  const diagnostics: DslArgScanError[] = [];
  const error = (message: string, span = keywordSpan, code = "invalid-sewing-statement") => {
    diagnostics.push({ message, span, code });
  };
  if (exported && operation !== "fabric") error("ファイルから export できる縫製の宣言は fabric だけです。");
  const inline = source.endsWith("{");
  const opensBlock = operation === "bothSides" || operation === "assembly";
  if (opensBlock !== (inline || opensOnNextLine)) error(opensBlock ? `${operation} には { … } が必要です。` : `${operation} はブロックを開けません。`);
  const body = source.slice(keywordSpan.end, inline ? -1 : undefined).trim();
  const start = source.indexOf(body, keywordSpan.end);
  const end = start + body.length;
  const statement: Parsed = {
    operation, exported, exportSpan: exported ? { start: 0, end: "export".length } : null,
    name: "", nameSpan: null, keywordSpan, attrs: [], members: [], payloadSpans: {},
    opensBlock: opensBlock && (inline || opensOnNextLine),
  };
  if (operation === "bothSides") {
    if (body) error("bothSides に名前や引数は指定できません。", { start, end });
    return { statement, diagnostics };
  }
  const scan = (span: DslSpan) => {
    const { args, errors } = scanCallArgs(source, span);
    diagnostics.push(...errors);
    return args;
  };
  const list = (span: DslSpan) => {
    if (source[span.start] !== "[" || matchingDslDelimiter(source, span.start, span.end) !== span.end - 1) {
      error("リスト [ … ] が必要です。", span, "sewing-list-required");
      return [];
    }
    const entries = scan({ start: span.start + 1, end: span.end - 1 });
    if (!entries.length) error("空のリストは指定できません。", span, "empty-sewing-list");
    return entries;
  };
  if (operation === "free") {
    const span = { start, end };
    for (const arg of list(span)) if (arg.keySpan) error("free には布の区間を並べてください。", arg.keySpan);
    statement.payloadSpans.sections = span;
    statement.attrs.push({ key: "sections", value: body, keyStart: keywordSpan.start, valueStart: start, valueEnd: end });
    return { statement, diagnostics };
  }
  const open = source.indexOf("(", start);
  if (open < 0 || matchingDslDelimiter(source, open, end) !== end - 1) {
    error(`${operation} は 名前(引数) の形で指定してください。`);
    return { diagnostics };
  }
  statement.name = source.slice(start, open).trimEnd();
  statement.nameSpan = { start, end: start + statement.name.length };
  if (!isName(statement.name)) error(`${operation} に有効な名前を指定してください。`, statement.nameSpan);
  const { required, optional } = sewingArguments[operation];
  const seen = new Set<string>();
  const names = new Set<string>();
  const member = (group: SewingStatement["members"][number]["group"], entry: ScannedArg) => {
    if (!entry.key || !entry.keySpan || !isName(entry.key)) {
      error(`${group} の各要素には名前が必要です。`, entry.keySpan ?? entry.valueSpan);
    } else if (names.has(entry.key)) {
      error(`型紙のメンバー「${entry.key}」が重複しています。`, entry.keySpan, "duplicate-panel-member");
    } else {
      names.add(entry.key);
      statement.members.push({ group, name: entry.key, nameSpan: entry.keySpan, value: entry.value, valueSpan: entry.valueSpan });
    }
  };
  for (const { key, keySpan, value, valueSpan } of scan({ start: open + 1, end: end - 1 })) {
    if (!key || !keySpan || !(required.includes(key) || optional?.includes(key))) {
      error(`${operation} の引数「${key ?? value}」は使えません。`, keySpan ?? valueSpan, "unknown-sewing-argument");
      continue;
    }
    if (seen.has(key)) error(`引数「${key}」が重複しています。`, keySpan, "duplicate-sewing-argument");
    seen.add(key);
    statement.attrs.push({ key, value, keyStart: keySpan.start, valueStart: valueSpan.start, valueEnd: valueSpan.end });
    statement.payloadSpans[key] = valueSpan;
    if (isPanelGroup(key)) {
      for (const entry of list(valueSpan)) member(key, entry);
    } else if (["symmetry", "parts", "stack", "targets", "a", "b", "match", "layers", "order"].includes(key)) {
      const items = list(valueSpan);
      for (const item of items) if (item.keySpan) error(`${key} の各要素に名前は付けられません。`, item.keySpan);
      if (key === "stack" && items.length !== 3) error("stack には折る順に 3 点を指定してください。", valueSpan);
      if (key === "symmetry" && items.length !== 2) error("symmetry には軸の両端の 2 点が必要です。", valueSpan);
    }
  }
  for (const key of required) if (!seen.has(key)) error(`${operation} に「${key}」が必要です。`, keywordSpan, "missing-sewing-argument");
  if (operation === "dart") {
    if (seen.has("diamond")) {
      if (seen.has("ease")) error("ひし形ダーツには ease を指定できません。", statement.payloadSpans.ease);
      if (seen.has("left") || seen.has("right")) error("dart の diamond と left・right は併用できません。", statement.payloadSpans.diamond);
    } else if (!seen.has("left") || !seen.has("right")) {
      error("dart には left と right の組、または diamond が必要です。", keywordSpan, "missing-sewing-argument");
    }
  }
  if (operation === "insert" && (seen.has("center") === seen.has("rangeMm") || seen.has("rangeMm") && seen.has("width"))) {
    error("insert は center（必要なら width も指定）と rangeMm のどちらか一方を指定してください。");
  }
  return { statement, diagnostics };
}
