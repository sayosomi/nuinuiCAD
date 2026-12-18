import { projectAuthoringRootOnSavedGraph } from "../document/multiDocumentImportGraph";
import { analyzeMultiDocumentModuleSemantics, moduleDeclarationContributor } from "../document/multiDocumentModuleSemantics";
import { analyzeTypedDeclarations } from "../scalars/typedDeclarationAnalysis";
import { compileNumericBindings } from "../scalars/numericBindingCompiler";
import { parsePropertyBindingOccurrenceKey } from "../scalars/propertyBindingCompiler";
import { matchingDslDelimiter, scanCallArgs } from "./dslArgScanner";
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
export const isUnassignedAnglePointName = (value: string) => /^[\p{ID_Start}_][\p{ID_Continue}]*$/u.test(value);

export const projectAngleUnassignedReference = (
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
  const declarations = authored.statements.flatMap((item, index) =>
    item.kind === "typedDeclaration" && item.initializer.includes(marker) ? [{ item, index }] : []);
  if (declarations.length !== 1) return;
  const { item, index } = declarations[0]!;
  const initial = item.payloadSpans?.initializer;
  const open = /^angle\s*\(/u.exec(item.initializer);
  const logical = authored.sourceMap.statements.find(s => s.range.from === item.documentRange?.from);
  if (!initial || !open || !logical) return;
  const close = matchingDslDelimiter(item.initializer, open[0].length - 1);
  if (close !== item.initializer.length - 1) return;
  const { args, errors } = scanCallArgs(item.initializer, { start: open[0].length, end: close });
  if (errors.length || args.length !== 2) return;
  const slots: GraphUnassignedReferenceTarget[] = [];
  const retainedOperands = new Set<number>();
  for (const [ordinal, arg] of args.entries()) {
    if (arg.key !== null || arg.optionalSpan) return;
    if (arg.value !== marker) {
      if (!isUnassignedAnglePointName(arg.value)) return;
      const reference = parseDslSourceReference(arg.value);
      if (reference.kind !== "valid") return;
      const resolution = resolveSourceLexicalPath(namespace, index, reference.reference.path);
      if (resolution.kind !== "resolved" || resolution.declaration.statement.kind !== "element" ||
          resolution.declaration.statement.category !== "point") return;
      retainedOperands.add(resolution.declaration.statementIndex);
      continue;
    }
    const logicalSpan = { start: initial.start + arg.valueSpan.start, end: initial.start + arg.valueSpan.end };
    const physicalSpan = physicalSpanForLogicalRange(authored.sourceMap, logical, logicalSpan);
    const range = physicalSpan?.segments[0];
    if (!physicalSpan || physicalSpan.segments.length !== 1 || !range ||
        authored.sourceMap.source.slice(range.from, range.to) !== marker) return;
    slots.push({ label: `angle ${ordinal + 1}`, role: "geometry", geometryInterface: "point",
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
    if (statement.kind === "version" || statement.kind === "blockEnd") continue;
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
    stagedRootScalarReferenceRoles: true, analysisOnlyMissingInitializerIndex: index });
  const bindings = analysis.analysis?.bindingAnalysis;
  if (!bindings || analysis.diagnostics.length) return;
  const initialBinding = bindings.catalog.bindings.find(b => b.statementIndex === index);
  if (!initialBinding || analysis.analysis?.typedInitializerByBindingId.has(initialBinding.id)) return;
  const numeric = compileNumericBindings({ statements: authored.statements, elements, elementIdByStatementIndex,
    bindingAnalysis: bindings, spans: base.spans, sourceNamespace: namespace, stagedRootScalarReferenceRoles: true });
  if (numeric.diagnostics.length) return;
  // Index each edge once. Enumerating the full document for every newly
  // affected owner turns ordinary long dependency chains into quadratic work.
  const addReader = <T,>(readers: Map<T, Set<T>>, target: T, reader: T) => {
    const current = readers.get(target) ?? new Set<T>();
    current.add(reader);
    readers.set(target, current);
  };
  const bindingReaders = new Map<typeof initialBinding.id, Set<typeof initialBinding.id>>();
  for (const [reader, links] of bindings.graph.edgesByFromBindingId) {
    for (const link of links) addReader(bindingReaders, link.toBindingId, reader);
  }
  const statementReaders = new Map<number, Set<number>>();
  for (const edge of graph.edges) {
    if (!edge.reason) addReader(statementReaders, edge.to.statementIndex, edge.from.statementIndex);
  }
  const affected = new Set<number>();
  const affectedBindings = new Set([initialBinding.id]);
  for (const id of affectedBindings) {
    const binding = bindings.catalog.bindingsById.get(id);
    if (!binding) return;
    affected.add(binding.statementIndex);
    for (const reader of bindingReaders.get(id) ?? []) affectedBindings.add(reader);
    for (const use of numeric.consumerReferencesByBindingId.get(id) ?? []) {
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
  for (const [reader, edges] of bindings.graph.edgesByFromBindingId) {
    if (affectedBindings.has(reader)) continue;
    const expected = edges.map(edge => edge.toBindingId);
    const actual = retainedBindings?.graph.edgesByFromBindingId.get(reader)?.map(edge => edge.toBindingId) ?? [];
    if (expected.length !== actual.length || expected.some((id, i) => id !== actual[i])) return;
  }
  return { index, slots, ids, draft: { compiled, excludedStatementIds: excluded, missingAngleBindingId: initialBinding.id } };
};
