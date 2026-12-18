import { projectAuthoringRootOnSavedGraph } from "../document/multiDocumentImportGraph";
import { analyzeMultiDocumentModuleSemantics, moduleDeclarationContributor } from "../document/multiDocumentModuleSemantics";
import { analyzeTypedDeclarations } from "../scalars/typedDeclarationAnalysis";
import { compileNumericBindings } from "../scalars/numericBindingCompiler";
import { parsePropertyBindingOccurrenceKey } from "../scalars/propertyBindingCompiler";
import { isUnassignedScalarGeometryName, scanUnassignedScalarGeometryCall } from "./dslScalarGeometryUnassignedCall";
export { isUnassignedScalarGeometryName } from "./dslScalarGeometryUnassignedCall";
import type { CompileDslDocumentOptions, CompiledDslDocument } from "./dslDocument";
import type { ParseDslResult } from "./dslTypes";
import { projectStatementIndexMap } from "./exampleSourceProjection";
import { physicalSpanForLogicalRange } from "./logicalStatementSourceMap";
import { createModuleRuntimeContext } from "./moduleRuntimeContext";
import type { GraphUnassignedReferenceTarget } from "./moduleUnassignedReference";
import { parseDslSourceReference } from "./dslReferenceTokens";
import { resolveSourceLexicalPath } from "./sourceLexicalNamespaceIndex";
import { projectUnassignedAuthoredStatements } from "./dslUnassignedReferenceProjection";
import { UNASSIGNED_GEOMETRY_REFERENCE_TOKEN as marker } from "./dslUnassignedReference";

const simpleScalar = /^[+\-*/().\s\p{ID_Continue}]+$/u;
const plainGeometryOperand = /^(?:[\p{ID_Start}_][\p{ID_Continue}]*(?:#(?:start|end))?|\(\s*[-+]?\d+(?:\.\d+)?\s*,\s*[-+]?\d+(?:\.\d+)?\s*\))$/u;

export const projectScalarGeometryUnassignedReference = (
  authored: ParseDslResult, options: CompileDslDocumentOptions, base: CompiledDslDocument,
  compile: (parsed: ParseDslResult, options: CompileDslDocumentOptions) => CompiledDslDocument
) => {
  const namespace = base.sourceLexicalNamespace;
  const graph = base.typedDependencyGraph;
  const context = options.moduleRuntimeContext;
  const root = context?.documentFor(context.rootDocumentId);
  const ids = root?.statementIdByStatementIndex ?? options.assignedStatementIds ?? base.statementMap?.statementIdByStatementIndex;
  if (!namespace || !graph || !ids || !options.stagedRootScalarReferenceRoles ||
      options.sourcePurpose === "formal-output" || authored.diagnostics.some(d => d.severity === "error") ||
      (context && (!root || !context.graph.valid || root.statements !== authored.statements ||
        context.graph.nodes.size !== 1 || context.graph.rootSource.normalizedSource !== authored.sourceMap.source ||
        context.graph.rootSource.sourceRevision !== authored.sourceRevision))) return;
  const declarations = authored.statements.flatMap((item, index) => {
    if (item.kind === "typedDeclaration" && item.initializer.includes(marker)) {
      return [{ index, expression: item.initializer, span: item.payloadSpans?.initializer, coordinate: false }];
    }
    if (item.kind !== "element" || item.construction !== "coordinate") return [];
    return item.attrs.flatMap(attr => (attr.key === "x" || attr.key === "y") && attr.value.includes(marker)
      ? [{ index, expression: attr.value, span: {start: attr.valueStart,end: attr.valueEnd}, coordinate: true, key: attr.key }]
      : []);
  });
  if (declarations.length !== 1) return;
  const { index, expression, span: initial, coordinate } = declarations[0]!;
  const item = authored.statements[index]!;
  const operands = scanUnassignedScalarGeometryCall(expression);
  const logical = authored.sourceMap.statements.find(s => s.range.from === item.documentRange?.from);
  if (!initial || !operands || !logical) return;
  if (coordinate && (item.kind !== "element" || item.category !== "point" || item.exported ||
      item.extractPart || item.attrs.length !== 2 || new Set(item.attrs.map(attr => attr.key)).size !== 2 ||
      item.attrs.some(attr => !["x","y"].includes(attr.key) || attr.value !== expression &&
        !/^[-+]?\d+(?:\.\d+)?$/u.test(attr.value)))) return;
  const slots: GraphUnassignedReferenceTarget[] = [];
  const retainedOperands = new Set<number>();
  for (const { arg, ordinal, geometryInterface } of operands) {
    if (arg.value !== marker) {
      if (!isUnassignedScalarGeometryName(arg.value)) return;
      const reference = parseDslSourceReference(arg.value);
      if (reference.kind !== "valid") return;
      const resolution = resolveSourceLexicalPath(namespace, index, reference.reference.path);
      if (resolution.kind !== "resolved" || resolution.declaration.statement.kind !== "element" ||
          (geometryInterface === "point" ? resolution.declaration.statement.category !== "point" :
            resolution.declaration.statement.category !== "line" || resolution.declaration.statement.construction !== "segment")) return;
      retainedOperands.add(resolution.declaration.statementIndex);
      continue;
    }
    const logicalSpan = { start: initial.start + arg.valueSpan.start, end: initial.start + arg.valueSpan.end };
    const physicalSpan = physicalSpanForLogicalRange(authored.sourceMap, logical, logicalSpan);
    const range = physicalSpan?.segments[0];
    if (!physicalSpan || physicalSpan.segments.length !== 1 || !range ||
        authored.sourceMap.source.slice(range.from, range.to) !== marker) return;
    slots.push({ label: arg.key ?? `angle ${ordinal + 1}`, role: "geometry", geometryInterface,
      logicalSpan, physicalSpan, range, structuredSlot: { index: ordinal } });
  }
  if (!slots.length || base.diagnostics.some(d => d.severity === "warning" || d.severity === "error" &&
      !(d.code === "unexpected-token" && d.physicalSpan?.segments.every(segment =>
        slots.some(slot => segment.from >= slot.range.from && segment.to <= slot.range.to))))) return;
  // Explicitly enumerate only consumer owners the inventory below can prove.
  const groups = new Set<number>();
  for (const [at, statement] of authored.statements.entries()) {
    const parent = statement.enclosing;
    if (parent && (parent.branch !== "then" || !groups.has(parent.statementIndex))) return;
    if (statement.kind === "version" || statement.kind === "blockEnd" || coordinate && at === index) continue;
    if (statement.kind === "group" && !statement.attrs.length) { groups.add(at); continue; }
    if (statement.kind === "typedDeclaration" && !statement.exported && statement.valueType?.kind === "number" &&
        (at === index || simpleScalar.test(statement.initializer) && !/[\p{ID_Continue}]\s*\(/u.test(statement.initializer))) continue;
    if (statement.kind === "element" && !statement.exported && !statement.extractPart &&
      ["coordinate", "segment", "offset"].includes(statement.construction) &&
      statement.attrs.every(a => ["x", "y", "dx", "dy"].includes(a.key)
        ? simpleScalar.test(a.value) && !/[\p{ID_Continue}]\s*\(/u.test(a.value)
        : ["from", "start", "end"].includes(a.key) && plainGeometryOperand.test(a.value))) continue;
    return;
  }
  const elements = [...base.sourceElementsByStatementIndex.values()];
  const elementIdByStatementIndex = new Map([...base.sourceElementsByStatementIndex].map(([at, e]) => [at, e.id]));
  const analysis = analyzeTypedDeclarations({ statements: authored.statements, stableStatementIdByIndex: ids,
    reconciledContainers: { elements, elementIdByStatementIndex }, spans: base.spans, sourceNamespace: namespace,
    stagedRootScalarReferenceRoles: true, ...(coordinate ? {} : { analysisOnlyMissingInitializerIndex: index }) });
  const bindings = analysis.analysis?.bindingAnalysis;
  if (analysis.diagnostics.length) return;
  // No scalar catalog is necessary in a drawing with no scalar declarations.
  if (!bindings && authored.statements.some(statement => statement.kind === "typedDeclaration")) return;
  const initialBinding = coordinate ? undefined : bindings?.catalog.bindings.find(b => b.statementIndex === index);
  const coordinateId = coordinate ? elementIdByStatementIndex.get(index) : undefined;
  if (coordinate ? !coordinateId : !initialBinding || analysis.analysis?.typedInitializerByBindingId.has(initialBinding.id)) return;
  const numeric = bindings && compileNumericBindings({ statements: authored.statements, elements, elementIdByStatementIndex,
    bindingAnalysis: bindings, spans: base.spans, sourceNamespace: namespace, stagedRootScalarReferenceRoles: true,
    ...(coordinate ? { includeStatement: (_statement, at) => at !== index } : {}) });
  if (numeric?.diagnostics.length) return;
  // Index each edge once. Enumerating the full document for every newly
  // affected owner turns ordinary long dependency chains into quadratic work.
  const addReader = <T,>(readers: Map<T, Set<T>>, target: T, reader: T) => {
    const current = readers.get(target) ?? new Set<T>();
    current.add(reader);
    readers.set(target, current);
  };
  const bindingReaders = new Map<NonNullable<typeof initialBinding>["id"], Set<NonNullable<typeof initialBinding>["id"]>>();
  for (const [reader, links] of bindings?.graph.edgesByFromBindingId ?? []) {
    for (const link of links) addReader(bindingReaders, link.toBindingId, reader);
  }
  const statementReaders = new Map<number, Set<number>>();
  for (const edge of graph.edges) {
    if (!edge.reason) addReader(statementReaders, edge.to.statementIndex, edge.from.statementIndex);
  }
  const affected = new Set<number>([index]);
  const affectedBindings = new Set(initialBinding ? [initialBinding.id] : []);
  for (const id of affectedBindings) {
    const binding = bindings?.catalog.bindingsById.get(id);
    if (!binding) return;
    affected.add(binding.statementIndex);
    for (const reader of bindingReaders.get(id) ?? []) affectedBindings.add(reader);
    for (const use of numeric?.consumerReferencesByBindingId.get(id) ?? []) {
      const owner = parsePropertyBindingOccurrenceKey(use.occurrenceKey);
      if (!owner) return;
      affected.add(owner.statementIndex);
    }
  }
  for (const at of affected) for (const reader of statementReaders.get(at) ?? []) affected.add(reader);
  if ([...retainedOperands].some(operand => affected.has(operand))) return;
  const excluded = new Set<string>();
  for (const at of affected) {
    const id = ids.get(at);
    if (!id) return;
    excluded.add(id);
  }
  const retained = projectUnassignedAuthoredStatements(authored, ids, excluded);
  if (!retained) return;
  const projectedIds = projectStatementIndexMap(ids, retained.indexes);
  if (!projectedIds) return;
  const projected = context && projectAuthoringRootOnSavedGraph(context.graph, retained.parsed, projectedIds, [moduleDeclarationContributor]);
  if (context && !projected) return;
  const projectedContext = projected && createModuleRuntimeContext(projected, analyzeMultiDocumentModuleSemantics(projected, {
    stagedRootScalarReferenceRoles: true
  }));
  if (projectedContext && !projectedContext.valid) return;
  const compiled = compile(retained.parsed, { ...options, assignedStatementIds: projectedIds,
    assignedElementIds: projectStatementIndexMap(elementIdByStatementIndex, retained.indexes), moduleRuntimeContext: projectedContext || undefined });
  if (!compiled.document || compiled.diagnostics.some(d => d.severity === "error" || d.severity === "warning") ||
      [...projectedIds].some(([at, id]) => compiled.statementMap?.statementIdByStatementIndex?.get(at) !== id) ||
      compiled.scalarProgram?.statements.some(statement => affectedBindings.has(statement.bindingId))) return;
  const retainedBindings = compiled.bindingAnalysis;
  for (const [reader, edges] of bindings?.graph.edgesByFromBindingId ?? []) {
    if (affectedBindings.has(reader)) continue;
    const expected = edges.map(edge => edge.toBindingId);
    const actual = retainedBindings?.graph.edgesByFromBindingId.get(reader)?.map(edge => edge.toBindingId) ?? [];
    if (expected.length !== actual.length || expected.some((id, i) => id !== actual[i])) return;
  }
  return { index, slots, ids, draft: { compiled, excludedStatementIds: excluded, ...(initialBinding ? { missingScalarGeometryBindingId: initialBinding.id } : { missingScalarGeometryCoordinateId: coordinateId }) } };
};
