import type { DslStatement } from "./dslTypes";
import type { DslConstructionCategory } from "./dslConstructions";
import {
  type DslPhysicalSpan,
  type DocumentRange,
  type LogicalStatementSourceMap,
  type SourceSnapshot
} from "./logicalStatementSourceMap";

export type DslDocumentSymbolKind =
  | "module"
  | "object"
  | "namespace"
  | "constant"
  | "variable"
  | "enum"
  | "struct"
  | "property"
  | "field"
  | "string"
  | "file";

export type DslDocumentSymbol = {
  name: string;
  detail: string;
  kind: DslDocumentSymbolKind;
  range: { from: number; to: number };
  selectionRange: { from: number; to: number };
  children: DslDocumentSymbol[];
};

export type DslDocumentSymbolQueryInput = {
  source: SourceSnapshot;
  statements: readonly DslStatement[];
  sourceMap: LogicalStatementSourceMap;
};

type StructuralSymbolKind = "moduleDefinition" | "modifierDefinition" | "namespace" | "group" | "conditionalGroup" | "forGroup" | "extract" | "transformCopy" | "example";

type StatementSymbolRole = StructuralSymbolKind | "leaf" | "element" | "generatedHead" | "hidden";

// Exhaustive authored syntax classification. A new statement kind must
// explicitly opt in or remain hidden, never accidentally fall through.
const statementSymbolRoles = {
  moduleExportBlock: "hidden", example: "example", namespace: "namespace",
  geometrySet: "leaf", geometrySetApply: "hidden", layerDeclaration: "hidden",
  layout: "hidden", print: "hidden", svg: "hidden", import: "hidden",
  fileReExport: "hidden", moduleDefinition: "moduleDefinition",
  recordDefinition: "hidden", recordComputedField: "hidden",
  modifierDefinition: "modifierDefinition", modifierProfileBlock: "hidden",
  modifierProperty: "hidden", moduleInstance: "leaf", extract: "generatedHead",
  group: "group", element: "element", transformation: "hidden", version: "hidden",
  place: "hidden", typedDeclaration: "leaf", next: "hidden", blockEnd: "hidden", blockElse: "hidden"
} as const satisfies Record<DslStatement["kind"],StatementSymbolRole>;

// The current outline exposes named authored drawables, not control syntax,
// mutation syntax or unsupported path-category declarations. Generated part
// declarations are retained by their separate authored projection owner.
const geometrySymbolKinds = {
  point: "property", line: "field", path: null, curve: "field", arc: "field",
  text: "string", image: "file", group: null, if: null, for: null,
  transformation: null, mutation: null
} as const satisfies Record<DslConstructionCategory,DslDocumentSymbolKind|null>;

const drawableSymbolKindOf = (statement: Extract<DslStatement,{kind:"element"}>): DslDocumentSymbolKind|null => {
  const kind=Object.hasOwn(geometrySymbolKinds,statement.category)
    ? geometrySymbolKinds[statement.category as DslConstructionCategory] : null;
  return kind ?? (statement.extractPart ? "field" : null);
};

const statementSymbolRoleOf = (statement: DslStatement): Exclude<StatementSymbolRole,"element"|"generatedHead"> => {
  const role=statementSymbolRoles[statement.kind];
  if(statement.kind==="extract")return statement.declaration;
  if(statement.kind==="element"){
    if(statement.type==="conditionalGroup"||statement.type==="forGroup")return statement.type;
    return statement.name&&drawableSymbolKindOf(statement) ? "leaf" : "hidden";
  }
  // The two dynamic roles above are narrowed by the discriminated union.
  return role as Exclude<StatementSymbolRole,"element"|"generatedHead">;
};

const isExactCurrentRange = (
  range: DocumentRange,
  source: SourceSnapshot
): boolean =>
  range.sourceRevision === source.sourceRevision &&
  range.from >= 0 &&
  range.to >= range.from &&
  range.to <= source.normalizedSource.length;

const rangeFromDocumentRange = (
  range: DocumentRange,
  source: SourceSnapshot
): { from: number; to: number } | null =>
  isExactCurrentRange(range, source) ? { from: range.from, to: range.to } : null;

const rangeFromPhysicalSpan = (
  span: DslPhysicalSpan | null | undefined,
  source: SourceSnapshot
): { from: number; to: number } | null => {
  if (!span || span.sourceRevision !== source.sourceRevision || span.segments.length !== 1) return null;
  const segment = span.segments[0];
  if (!segment || segment.from < 0 || segment.to <= segment.from || segment.to > source.normalizedSource.length) return null;
  return { from: segment.from, to: segment.to };
};

const detailWithModifiers = (base: string, modifierNames: readonly string[] | undefined): string => {
  const names = modifierNames ?? [];
  return names.length > 0 ? `${base} [${names.join(", ")}]` : base;
};

const symbolNameSelectionRange = (
  statement: DslStatement,
  source: SourceSnapshot
): { from: number; to: number } | null =>
  rangeFromPhysicalSpan(statement.namePhysicalSpan, source);

const keywordSelectionRange = (
  statement: DslStatement,
  source: SourceSnapshot
): { from: number; to: number } | null =>
  rangeFromPhysicalSpan(statement.keywordPhysicalSpan, source);

const leafSymbolFor = (
  statement: DslStatement,
  source: SourceSnapshot
): DslDocumentSymbol | null => {
  const range = rangeFromDocumentRange(statement.documentRange, source);
  if (!range) return null;

  if (statement.kind === "moduleDefinition") {
    const selectionRange = symbolNameSelectionRange(statement, source);
    return selectionRange
      ? { name: statement.name, detail: "module", kind: "module", range, selectionRange, children: [] }
      : null;
  }
  if (statement.kind === "moduleInstance") {
    const selectionRange = symbolNameSelectionRange(statement, source);
    return selectionRange
      ? { name: statement.name, detail: statement.calculationOnly ? "const instance" : "instance", kind: "object", range, selectionRange, children: [] }
      : null;
  }
  if (statement.kind === "extract") {
    const selectionRange = symbolNameSelectionRange(statement, source);
    return selectionRange
      ? { name: statement.name, detail: statement.declaration, kind: "object", range, selectionRange, children: [] }
      : null;
  }
  if (statement.kind === "namespace" || statement.kind === "geometrySet") {
    const selectionRange = symbolNameSelectionRange(statement, source);
    if (!selectionRange) return null;
    // A selected set is one source declaration, never another appearance
    // of its drawables or a lexical scope.
    return { name: statement.name, detail: statement.kind === "namespace" ? "namespace" : "group (geometry set)",
      kind: statement.kind === "namespace" ? "namespace" : "constant", range, selectionRange, children: [] };
  }
  if (statement.kind === "group") {
    const selectionRange = symbolNameSelectionRange(statement, source);
    return selectionRange
      ? {
          name: statement.name,
          detail: detailWithModifiers("group", statement.modifierNames),
          kind: "namespace",
          range,
          selectionRange,
          children: []
        }
      : null;
  }
  if (statement.kind === "typedDeclaration") {
    const selectionRange = symbolNameSelectionRange(statement, source);
    return selectionRange
      ? {
          name: statement.name,
          detail: "const",
          kind: "constant",
          range,
          selectionRange,
          children: []
        }
      : null;
  }
  if (statement.kind === "modifierDefinition") {
    const selectionRange = symbolNameSelectionRange(statement, source);
    return selectionRange
      ? { name: statement.name, detail: "style", kind: "struct", range, selectionRange, children: [] }
      : null;
  }
  if (statement.kind !== "element" || !statement.name) return null;
  const kind=drawableSymbolKindOf(statement);
  if(!kind)return null;

  const selectionRange = symbolNameSelectionRange(statement, source);
  if (!selectionRange) return null;
  return {
    name: statement.name,
    detail: detailWithModifiers(statement.category, statement.modifierNames),
    kind,
    range: statement.extractPart ? selectionRange : range,
    selectionRange,
    children: []
  };
};

type BlockStatementsByOpener = {
  endByOpener: ReadonlyMap<number, DslStatement>;
  elseByOpener: ReadonlyMap<number, DslStatement>;
};

const blockStatementsByOpenerFor = (
  statements: readonly DslStatement[]
): BlockStatementsByOpener => {
  const endByOpener = new Map<number, DslStatement>();
  const elseByOpener = new Map<number, DslStatement>();
  for (const statement of statements) {
    if (statement.kind !== "blockEnd" && statement.kind !== "blockElse") continue;
    const openerIndex = statement.enclosing?.statementIndex;
    if (openerIndex === undefined) continue;
    const index = statement.kind === "blockEnd" ? endByOpener : elseByOpener;
    // Preserve statements.find() behavior if a malformed snapshot contains duplicates.
    if (!index.has(openerIndex)) index.set(openerIndex, statement);
  }
  return { endByOpener, elseByOpener };
};

const blockEndFor = (blocks: BlockStatementsByOpener, openerIndex: number): DslStatement | undefined =>
  blocks.endByOpener.get(openerIndex);

const blockElseFor = (blocks: BlockStatementsByOpener, openerIndex: number): DslStatement | undefined =>
  blocks.elseByOpener.get(openerIndex);

const structuralRangeFor = (
  statement: DslStatement,
  statementIndex: number,
  blocks: BlockStatementsByOpener,
  source: SourceSnapshot
): { from: number; to: number } | null => {
  const openerRange = rangeFromDocumentRange(statement.documentRange, source);
  if (!openerRange) return null;
  const close = blockEndFor(blocks, statementIndex);
  const closeRange = close ? rangeFromDocumentRange(close.documentRange, source) : null;
  return {
    from: openerRange.from,
    to: closeRange?.to ?? source.normalizedSource.length
  };
};

const branchRangeFor = (
  statement: DslStatement,
  statementIndex: number,
  blocks: BlockStatementsByOpener,
  source: SourceSnapshot,
  branch: "then" | "else"
): { from: number; to: number } | null => {
  const openerRange = rangeFromDocumentRange(statement.documentRange, source);
  if (!openerRange) return null;
  const elseStatement = blockElseFor(blocks, statementIndex);
  const close = blockEndFor(blocks, statementIndex);
  const elseRange = elseStatement ? rangeFromDocumentRange(elseStatement.documentRange, source) : null;
  const closeRange = close ? rangeFromDocumentRange(close.documentRange, source) : null;
  if (branch === "then") {
    return {
      from: openerRange.from,
      to: elseRange?.from ?? closeRange?.from ?? source.normalizedSource.length
    };
  }
  if (!elseRange) return null;
  return {
    from: elseRange.from,
    to: closeRange?.to ?? source.normalizedSource.length
  };
};

const conditionalBranchesFor = (
  statement: DslStatement,
  statementIndex: number,
  blocks: BlockStatementsByOpener,
  source: SourceSnapshot
): DslDocumentSymbol[] => {
  const keywordRange = keywordSelectionRange(statement, source);
  if (!keywordRange) return [];
  const thenRange = branchRangeFor(statement, statementIndex, blocks, source, "then");
  if (!thenRange) return [];
  const branches: DslDocumentSymbol[] = [{
    name: "THEN",
    detail: "then",
    kind: "namespace",
    range: thenRange,
    selectionRange: keywordRange,
    children: []
  }];
  if (blockElseFor(blocks, statementIndex)) {
    const elseRange = branchRangeFor(statement, statementIndex, blocks, source, "else");
    if (!elseRange) return [];
    const elseStatement = blockElseFor(blocks, statementIndex)!;
    const elseSelectionRange = rangeFromDocumentRange(elseStatement.documentRange, source);
    if (!elseSelectionRange) return [];
    branches.push({
      name: "ELSE",
      detail: "else",
      kind: "namespace",
      range: elseRange,
      selectionRange: elseSelectionRange,
      children: []
    });
  }
  return branches;
};

const structuralSymbolFor = (
  statement: DslStatement,
  statementIndex: number,
  blocks: BlockStatementsByOpener,
  source: SourceSnapshot,
  structuralKind: StructuralSymbolKind
): DslDocumentSymbol | null => {
  if (structuralKind === "extract" || structuralKind === "transformCopy") return leafSymbolFor(statement, source);
  const range = structuralRangeFor(statement, statementIndex, blocks, source);
  if (!range) return null;
  if (structuralKind === "example") {
    const selectionRange = keywordSelectionRange(statement, source);
    return selectionRange
      ? { name: "example", detail: "example", kind: "namespace", range, selectionRange, children: [] }
      : null;
  }
  if (structuralKind === "conditionalGroup") {
    const keywordRange = keywordSelectionRange(statement, source);
    const branches = conditionalBranchesFor(statement, statementIndex, blocks, source);
    const condition = statement.attrs.find((attribute) => attribute.key === "condition")?.value ?? "";
    return keywordRange && branches.length > 0
      ? {
          name: `if (${condition})`,
          detail: "if",
          kind: "namespace",
          range,
          selectionRange: keywordRange,
          children: branches
        }
      : null;
  }
  if (structuralKind === "forGroup") {
    const selectionRange = keywordSelectionRange(statement, source);
    const variable = statement.attrs.find((attribute) => attribute.key === "variable")?.value ?? "";
    return selectionRange
      ? { name: `for ${variable}`, detail: "for", kind: "namespace", range, selectionRange, children: [] }
      : null;
  }
  const leaf = leafSymbolFor(statement, source);
  if (!leaf) return null;
  leaf.range = range;
  return leaf;
};

const conditionalBranchFor = (
  statement: DslStatement,
  statements: readonly DslStatement[]
): { conditionalIndex: number; branch: "then" | "else" } | null => {
  let current: DslStatement | undefined = statement;
  while (current?.enclosing) {
    const parentIndex: number = current.enclosing.statementIndex;
    const branch: "then" | "else" = current.enclosing.branch;
    const parent: DslStatement | undefined = statements[parentIndex];
    if (!parent) return null;
    if (parent.kind === "element" && parent.type === "conditionalGroup") {
      return { conditionalIndex: parentIndex, branch };
    }
    current = parent;
  }
  return null;
};

const nearestEmittedStructuralAncestor = (
  statement: DslStatement,
  statements: readonly DslStatement[],
  symbolsByIndex: ReadonlyMap<number, DslDocumentSymbol>
): number | null => {
  let current: DslStatement | undefined = statement;
  while (current?.enclosing) {
    const parentIndex: number = current.enclosing.statementIndex;
    if (symbolsByIndex.has(parentIndex)) return parentIndex;
    current = statements[parentIndex];
  }
  return null;
};

const exactCurrentInput = (input: DslDocumentSymbolQueryInput): boolean => {
  if (
    input.sourceMap.source !== input.source.normalizedSource ||
    input.sourceMap.sourceRevision !== input.source.sourceRevision
  ) return false;
  return input.statements.every((statement) =>
    statement.sourceRevision === input.source.sourceRevision &&
    statement.documentRange.sourceRevision === input.source.sourceRevision
  );
};

export const queryDslDocumentSymbols = (
  input: DslDocumentSymbolQueryInput
): DslDocumentSymbol[] => {
  if (!exactCurrentInput(input)) return [];

  const symbolsByIndex = new Map<number, DslDocumentSymbol>();
  const structuralSymbolsByIndex = new Map<number, DslDocumentSymbol>();
  const blockStatements = blockStatementsByOpenerFor(input.statements);
  for (const [statementIndex, statement] of input.statements.entries()) {
    const role=statementSymbolRoleOf(statement);
    if(role==="hidden")continue;
    const structural=role!=="leaf";
    const symbol = structural
      ? structuralSymbolFor(statement, statementIndex, blockStatements, input.source,role)
      : leafSymbolFor(statement, input.source);
    if (symbol) {
      symbolsByIndex.set(statementIndex, symbol);
      if (structural) structuralSymbolsByIndex.set(statementIndex, symbol);
    }
  }

  const roots: DslDocumentSymbol[] = [];
  for (const [statementIndex, symbol] of symbolsByIndex.entries()) {
    const statement = input.statements[statementIndex]!;
    const partOwner=statement.kind==="element"?statement.extractPart?.declarationIndex:undefined;
    const parentIndex=partOwner!==undefined&&structuralSymbolsByIndex.has(partOwner)?partOwner:
      nearestEmittedStructuralAncestor(statement,input.statements,structuralSymbolsByIndex);
    if (parentIndex !== null) {
      const parent = input.statements[parentIndex]!;
      if (parent.kind === "element" && parent.type === "conditionalGroup") {
        const conditionalBranch = conditionalBranchFor(statement, input.statements);
        const conditionalParent = symbolsByIndex.get(parentIndex);
        const branch = conditionalBranch && conditionalParent?.children.find(
          (child) => child.name === conditionalBranch.branch.toUpperCase()
        );
        if (branch) {
          branch.children.push(symbol);
          continue;
        }
      }
      symbolsByIndex.get(parentIndex)!.children.push(symbol);
    } else {
      roots.push(symbol);
    }
  }
  return roots;
};
