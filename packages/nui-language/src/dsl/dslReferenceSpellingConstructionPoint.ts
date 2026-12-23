import { classifyDslCaretHit } from "./dslCaretTarget";
import { constructionInputMetadata } from "./dslConstructionInputMetadata";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import type { CompiledDslDocument } from "./dslDocument";
import { parseDslAuthoredConstructionInputReference, parseDslSourceReference, type DslReferencePath } from "./dslReferenceTokens";
import type { DslSpan } from "./dslTypes";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import { resolveSourceLexicalPath } from "./sourceLexicalNamespaceIndex";

const sameSpan = (left: DslSpan, right: DslSpan) => left.start === right.start && left.end === right.end;

/** Select the authored point-supplying argument, not the owner drawable or
 * the synthetic input name. Limit this route to direct point offset anchors. */
export const constructionPointSpellingSiteAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, index: number, caret: number
) => {
  const use = compiled.statements[index];
  const map = compiled.statementMap;
  const namespace = compiled.sourceLexicalNamespace;
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  if (use?.kind !== "element" || use.type !== "offsetPoint" || use.construction !== "offset" ||
      use.extractPart || use.sourceRevision !== source.sourceRevision || map?.sourceRevision !== source.sourceRevision ||
      !namespace || !analysis?.stagedRootScalarReferenceRoles || compiled.moduleRuntimeContext || !compiled.document) return null;
  const ids = map.statementIdByStatementIndex;
  const reverse = map.statementIndexByStatementId;
  const siteId = ids?.get(index);
  const scopeId = namespace.scopeIndex.scopeOfStatement.get(index);
  const scope = scopeId && namespace.scopeIndex.scopes.get(scopeId);
  if (!ids || !reverse || !siteId || reverse.get(siteId) !== index || !scope ||
      (scope.kind !== "root" && scope.kind !== "namespace")) return null;
  const exactFrom = (id: string) => {
    const matches = analysis.rootGeometryReferencesByStatementId.get(id)?.filter(site => site.parameterKey === "fromPoint");
    return matches?.length === 1 && !matches[0]!.runtimeOnly ? matches[0] : undefined;
  };
  const site = exactFrom(siteId);
  const reference = site?.reference;
  const input = reference?.target;
  const supplied = input?.kind === "constructionInput" ? input.sourceTarget : null;
  if (!site || !reference?.nameSpan || reference.resolution !== "resolved" || reference.role !== "derivedPoint" ||
      input?.kind !== "constructionInput" || input.argument !== "from" || input.parameterKey !== "fromPoint" ||
      input.interfaceType !== "point" || input.coordinate || !supplied || supplied.kind !== "sourceGeometry" ||
      supplied.geometryKind !== "point" || supplied.pointKey !== undefined ||
      supplied.stagePath?.length !== 1 || supplied.stagePath[0] !== "final" ||
      !sameSpan(site.span, reference.span)) return null;
  const text = source.normalizedSource;
  const whole = exactPhysicalSpan(compiled.spans, use, site.span);
  const name = exactPhysicalSpan(compiled.spans, use, reference.nameSpan);
  const token = whole?.segments[0];
  const range = name?.segments[0];
  if (!token || !range || whole?.sourceRevision !== source.sourceRevision || name?.sourceRevision !== source.sourceRevision ||
      whole.segments.length !== 1 || name.segments.length !== 1 || range.from !== token.from ||
      text.slice(token.from, token.to) !== reference.source ||
      classifyDslCaretHit(range, caret, text.length) === "none") return null;
  const selector = parseDslAuthoredConstructionInputReference(reference.source);
  if (!selector || selector.property !== "input.from" || selector.pathRange.start !== 0 ||
      selector.pathRange.end !== range.to - range.from) return null;
  let loopBoundary: string | undefined;
  if (selector.occurrenceIndex !== null) {
    // An indexed construction input does not denote the first instance of a
    // declaration outside its loop. Only the selected local template is in scope.
    if (selector.occurrenceIndex !== "0" || text.slice(range.to, token.to) !== "[0]#input#from" ||
        selector.path.absolute || scope.kind !== "namespace") return null;
    const scopes = namespace.scopeIndex;
    let loop = scope.parentId ? scopes.scopes.get(scope.parentId) : undefined;
    while (loop?.kind === "namespace" && loop.parentId) loop = scopes.scopes.get(loop.parentId);
    if (loop?.kind !== "forGroup" || loop.parentId !== scopes.rootScopeId || loop.openingStatementIndex === null) return null;
    const header = compiled.statements[loop.openingStatementIndex];
    const element = compiled.sourceElementsByStatementIndex.get(loop.openingStatementIndex);
    if (header?.kind !== "element" || header.type !== "forGroup" || header.forSource !== undefined ||
        header.forCarries?.length || element?.type !== "forGroup" ||
        typeof element.min !== "number" || typeof element.max !== "number" || typeof element.step !== "number" ||
        !Number.isFinite(element.min) || !Number.isFinite(element.max) || !Number.isFinite(element.step) ||
        element.max < element.min || element.step <= 0) return null;
    for (const key of ["min", "max", "step"] as const) {
      const authored = header.attrs.find(attribute => attribute.key === key)?.value;
      if (!authored || !/^-?\d+$/u.test(authored) || Number(authored) !== element[key]) return null;
    }
    loopBoundary = loop.id;
  } else if (text.slice(range.to, token.to) !== "#input#from") return null;
  const read = parseDslSourceReference(text.slice(range.from, range.to));
  if (read.kind !== "valid" || read.reference.property !== null || read.reference.occurrenceIndex !== null ||
      read.reference.pathText !== text.slice(range.from, range.to)) return null;
  const lookup = resolveSourceLexicalPath(namespace, index, read.reference.path);
  if (lookup.kind !== "resolved") return null;
  const owner = lookup.declaration;
  const original = owner.statement;
  if (owner.kind !== "geometry" || owner.scopeId !== scopeId || owner.statementIndex !== input.ownerStatementIndex ||
      owner.statementId !== input.ownerStatementId || ids.get(owner.statementIndex) !== owner.statementId ||
      reverse.get(owner.statementId) !== owner.statementIndex || original.kind !== "element" ||
      original.type !== "offsetPoint" || original.construction !== "offset" || original.extractPart) return null;
  const originalElement = compiled.sourceElementsByStatementIndex.get(owner.statementIndex);
  const resultingElement = compiled.sourceElementsByStatementIndex.get(index);
  const suppliedId = map.elementIdByStatementIndex.get(supplied.statementIndex);
  if (!suppliedId || ids.get(supplied.statementIndex) !== supplied.statementId ||
      reverse.get(supplied.statementId) !== supplied.statementIndex ||
      map.byElementId.get(suppliedId)?.statementIndex !== supplied.statementIndex ||
      compiled.sourceElementsByStatementIndex.get(supplied.statementIndex)?.id !== suppliedId ||
      originalElement?.type !== "offsetPoint" || originalElement.id !== input.ownerElementId ||
      map.elementIdByStatementIndex.get(owner.statementIndex) !== originalElement.id ||
      originalElement.fromPoint?.mode !== "reference" || originalElement.fromPoint.pointId !== suppliedId ||
      resultingElement?.type !== "offsetPoint" || map.elementIdByStatementIndex.get(index) !== resultingElement.id ||
      resultingElement.fromPoint?.mode !== "reference" || resultingElement.fromPoint.pointId !== suppliedId) return null;
  const metadata = constructionInputMetadata(original, input.argument, originalElement);
  const originalSite = exactFrom(owner.statementId);
  const authored = originalSite?.reference;
  const upstream = authored?.target;
  if (metadata.kind !== "geometry" || metadata.interfaceType !== "point" || metadata.parameterKey !== input.parameterKey ||
      !metadata.authored || original.attrs.filter(attr => attr.key === input.argument).length !== 1 ||
      !originalSite || !authored || authored.source !== metadata.authored.source || authored.resolution !== "resolved" ||
      authored.role !== "pointReference" || !sameSpan(originalSite.span, metadata.authored.sourceSpan) ||
      !sameSpan(authored.span, metadata.authored.sourceSpan) || upstream?.kind !== "sourceGeometry" ||
      upstream.statementId !== supplied.statementId || upstream.statementIndex !== supplied.statementIndex ||
      upstream.geometryKind !== "point" || upstream.pointKey !== undefined ||
      upstream.stagePath?.length !== 1 || upstream.stagePath[0] !== "final") return null;
  const candidateProof = (path: DslReferencePath) => {
    if (path.absolute && (loopBoundary !== undefined || text[range.from - 1] === ":")) return false;
    const next = resolveSourceLexicalPath(namespace, index, path);
    return next.kind === "resolved" && next.declaration === owner;
  };
  return { reference: read.reference, range, declaration: owner, closedScopeId: loopBoundary, terminalNamespace: undefined, candidateProof };
};
