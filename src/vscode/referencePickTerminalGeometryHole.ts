import {
  compileDslDocument,
  logicalOffsetToPhysical,
  referencePickStatementIdentityAt,
  type CompiledDslDocument,
  type DslReferencePickTarget,
  type DslDiagnostic,
  type SourceSnapshot
} from "@nuinuicad/nui-language";

/** A single, positively identified incomplete statement that can be omitted
 * from a candidate-only evaluation, never from the actual Source edit. */
export type TerminalGeometryHoleParserEvidence = {
  diagnostics: readonly DslDiagnostic[];
  statementIds: ReadonlyMap<number, string>;
};

export const proveTerminalTangentLineHole = (
  source: SourceSnapshot,
  compiled: CompiledDslDocument,
  target: DslReferencePickTarget,
  originalGraphRoot?: TerminalGeometryHoleParserEvidence
): { prefix: string; statementIndex: number } | null => {
  const anchor = target.sourceAnchor;
  const namespace = compiled.sourceLexicalNamespace;
  const statement = compiled.statements[anchor.statementIndex];
  if (!namespace || (!originalGraphRoot && !compiled.statementMap) ||
      compiled.spans.sourceMap.source !== source.normalizedSource ||
      compiled.spans.sourceMap.sourceRevision !== source.sourceRevision ||
      (compiled.statementMap && compiled.statementMap.sourceRevision !== source.sourceRevision) ||
      anchor.sourceRevision !== source.sourceRevision || anchor.scopeId !== namespace.scopeIndex.rootScopeId ||
      namespace.scopeIndex.scopeOfStatement.get(anchor.statementIndex) !== anchor.scopeId ||
      referencePickStatementIdentityAt(compiled, anchor.statementIndex) !== anchor.statementId ||
      (originalGraphRoot && originalGraphRoot.statementIds.get(anchor.statementIndex) !== anchor.statementId) ||
      anchor.statementIndex !== compiled.statements.length - 1 ||
      target.role !== "geometry" || target.expectedGeometryInterface !== "path" ||
      target.multiplicity !== "single" || target.range.from !== target.range.to ||
      statement?.kind !== "element" || statement.construction !== "tangentOffset" ||
      statement.type !== "lineTangentOffsetPoint" || statement.enclosing) return null;

  const { from, to, sourceRevision } = statement.documentRange;
  if (sourceRevision !== source.sourceRevision || from < 0 || to <= from || to > source.normalizedSource.length ||
      source.normalizedSource.slice(to).trim() !== "") return null;
  const line = statement.payloadSpans.line;
  const logical = compiled.spans.logicalStatementByRangeFrom.get(from);
  if (!line || !logical || line.start !== line.end ||
      logicalOffsetToPhysical(compiled.spans.sourceMap, logical, line.start) !== target.range.from) return null;

  const diagnostics = (originalGraphRoot?.diagnostics ?? [...compiled.diagnostics, ...(compiled.bindingIssueDiagnostics ?? [])]).filter(diagnostic => diagnostic.severity === "error");
  if (diagnostics.length !== 1 || diagnostics[0]?.code !== "missing-attribute-value" ||
      diagnostics[0].presentation?.parameters?.parameter !== "line" ||
      diagnostics[0].line < statement.line || diagnostics[0].line > statement.endLine) return null;
  return { prefix: source.normalizedSource.slice(0, from), statementIndex: anchor.statementIndex };
};


/** Check that inserting a proven candidate leaves no unrelated operand error.
 * The import route performs the corresponding check in its exact Host graph. */
export const localTerminalGeometryCompletionIsValid = (
  source: SourceSnapshot,
  compiled: CompiledDslDocument,
  target: DslReferencePickTarget,
  replacement: string
): boolean => {
  if (!proveTerminalTangentLineHole(source, compiled, target) ||
      compiled.statements.some(statement => statement.kind === "import")) return false;
  const completed = compileDslDocument(
    source.normalizedSource.slice(0, target.range.from) + replacement + source.normalizedSource.slice(target.range.to),
    { sourceRevision: source.sourceRevision + 1, stagedRootScalarReferenceRoles: compiled.stagedRootScalarReferenceRoles }
  );
  const owner = completed.sourceElementsByStatementIndex.get(target.sourceAnchor.statementIndex);
  if (!completed.document || owner?.type !== "lineTangentOffsetPoint" ||
      [...completed.diagnostics, ...(completed.bindingIssueDiagnostics ?? [])].some(diagnostic => diagnostic.severity === "error")) return false;
  const ids = new Set(completed.document.elements.map(element => element.id));
  if (!ids.has(owner.baseLineId)) return false;
  const base = owner.basePoint;
  return base.mode === "coordinate" ||
    (base.mode === "reference" && ids.has(base.pointId)) ||
    (base.mode === "derived" && ids.has(base.elementId));
};
