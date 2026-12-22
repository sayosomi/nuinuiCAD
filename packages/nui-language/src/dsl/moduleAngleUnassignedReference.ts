import { authoredReferenceSlotOwnerFor, UNASSIGNED_GEOMETRY_REFERENCE_TOKEN as marker } from "./dslUnassignedReference";
import { isUnassignedScalarGeometryName, scanUnassignedScalarGeometryCall } from "./dslScalarGeometryUnassignedCall";
import { provenRootExampleBoundary } from "./exampleSourceProjection";
import { physicalSpanForLogicalRange } from "./logicalStatementSourceMap";
import type { GraphUnassignedReferenceTarget } from "./moduleUnassignedReference";
import type { ModuleRuntimeContext, ModuleRuntimeDocument } from "./moduleRuntimeContext";
import { parseDslSourceReference, type DslReferencePath } from "./dslReferenceTokens";
import { resolveSourceLexicalPath } from "./sourceLexicalNamespaceIndex";
import type { ParseDslResult } from "./dslTypes";

/** Resolve ordinary named points in the exact lexical owner of a whole
 * angle expression; a similarly spelled point in another Group is not an
 * operand. The private drawable slice additionally requires a named,
 * non-exported point. */
export const moduleAnglePointOwnerFor = (
  authored: ParseDslResult, root: ModuleRuntimeDocument, index: number,
  bodyStatementIds: readonly string[], privateDrawable = false
) => {
  const namespace = root.sourceLexicalNamespace;
  const scopes = namespace.scopeIndex.scopeOfStatement;
  const scope = scopes.get(index);
  if (!scope) return;
  const exactPoint = (path: DslReferencePath) => {
    const lookup = resolveSourceLexicalPath(namespace, index, path);
    if (lookup.kind !== "resolved" || lookup.declaration.kind !== "geometry") return;
    const { declaration } = lookup;
    const point = declaration.statement;
    const id = root.statementIdByStatementIndex.get(declaration.statementIndex);
    return scopes.get(declaration.statementIndex) === scope && point.kind === "element" && point.category === "point" &&
      !point.extractPart && (!privateDrawable || !point.exported && !!point.nameSpan) &&
      id === declaration.statementId && bodyStatementIds.includes(declaration.statementId) &&
      authored.statements[declaration.statementIndex] === point ? id : undefined;
  };
  const allowedPointIds = namespace.allDeclarations.flatMap(declaration => {
    const id = declaration.kind === "geometry" && scopes.get(declaration.statementIndex) === scope &&
      isUnassignedScalarGeometryName(declaration.name) && exactPoint({ absolute: false, segments: [declaration.name] });
    return id && declaration.statementId === id ? [id] : [];
  });
  return { exactPoint, allowedPointIds };
};

export const moduleAngleMarkerFor = (authored: ParseDslResult, context: ModuleRuntimeContext, index: number) => {
  const { graph, rootDocumentId } = context;
  const root = context.documentFor(rootDocumentId);
  const statement = authored.statements[index];
  if (!root || !graph.valid || !graph.dependencyFingerprints.size || root.source !== graph.rootSource ||
      root.statements !== authored.statements || graph.rootSource.sourceRevision !== authored.sourceRevision ||
      graph.rootSource.normalizedSource !== authored.sourceMap.source || root.statements[index] !== statement ||
      statement?.kind !== "typedDeclaration" || statement.exported || statement.valueType?.kind !== "number" ||
      !/^angle\s*\(/u.test(statement.initializer) || !statement.initializer.includes(marker)) return;
  const owner = authoredReferenceSlotOwnerFor(authored.statements, statement);
  if (owner?.kind !== "module") return;
  let enclosing = statement.enclosing;
  let depth = 0;
  while (enclosing && enclosing.statementIndex !== owner.definitionIndex) {
    const group = authored.statements[enclosing.statementIndex];
    if (group?.kind !== "group" || enclosing.branch !== "then" || ++depth > 2) return;
    enclosing = group.enclosing;
  }
  if (!enclosing || enclosing.branch !== "then") return;
  const definitionId = root.statementIdByStatementIndex.get(owner.definitionIndex);
  const scalarId = root.statementIdByStatementIndex.get(index);
  const definition = definitionId && root.moduleSemanticAnalysis.definitionsByStatementId.get(definitionId);
  if (!definition || !scalarId || definition.identity?.documentId !== rootDocumentId ||
      definition.identity.localIdentity !== definitionId || !definition.bodyStatementIds.includes(scalarId) ||
      !definition.localScalars.some(value => value.statementId === scalarId && value.statementIndex === index && !value.initializer)) return;
  const boundary = provenRootExampleBoundary(authored);
  const instances = root.moduleSemanticAnalysis.instances.filter(instance => instance.callee?.definitionIdentity?.documentId === rootDocumentId &&
    instance.callee.definitionIdentity.localIdentity === definitionId);
  const instance = instances[0];
  const call = instance && authored.statements[instance.statementIndex];
  if (!boundary || !instance || instances.length !== 1 || instance.calleeResolution !== "resolved" ||
      instance.identity?.documentId !== rootDocumentId || instance.identity.localIdentity !== instance.statementId ||
      root.statementIdByStatementIndex.get(instance.statementIndex) !== instance.statementId ||
      call?.kind !== "moduleInstance" || call.enclosing?.branch !== "then" ||
      call.enclosing.statementIndex !== boundary.openerIndex) return;
  const operands = scanUnassignedScalarGeometryCall(statement.initializer);
  const missing = operands?.filter(({ arg }) => arg.value === marker) ?? [];
  const fixed = operands?.find(({ arg }) => arg.value !== marker);
  const initial = statement.payloadSpans?.initializer;
  const logical = authored.logicalStatementByRangeFrom.get(statement.documentRange.from);
  if (!initial || !logical || missing.length !== 1 || !fixed) return;
  const fixedReference = parseDslSourceReference(fixed.arg.value);
  if (fixedReference.kind !== "valid" || fixedReference.reference.property !== null ||
      fixedReference.reference.occurrenceIndex !== null) return;
  const pointOwners = moduleAnglePointOwnerFor(authored, root, index, definition.bodyStatementIds);
  const fixedPointId = pointOwners?.exactPoint(fixedReference.reference.path);
  if (!fixedPointId || !pointOwners) return;
  const { allowedPointIds } = pointOwners;
  const operand = missing[0]!;
  const logicalSpan = { start: initial.start + operand.arg.valueSpan.start, end: initial.start + operand.arg.valueSpan.end };
  const physicalSpan = physicalSpanForLogicalRange(authored.sourceMap, logical, logicalSpan);
  const range = physicalSpan?.segments[0];
  if (!physicalSpan || !range || physicalSpan.segments.length !== 1 ||
      authored.sourceMap.source.slice(range.from, range.to) !== marker) return;
  const slot: GraphUnassignedReferenceTarget = { label: `angle ${operand.ordinal + 1}`, geometryInterface: "point", role: "geometry",
    range, logicalSpan, physicalSpan, structuredSlot: { index: operand.ordinal }, exampleInstanceIds: [instance.statementId] };
  return { slot, definitionId: definition.statementId, scalarId, fixedPointId, allowedPointIds };
};
