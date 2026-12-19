import { projectAuthoringRootOnSavedGraph } from "../document/multiDocumentImportGraph";
import { analyzeMultiDocumentModuleSemantics, moduleDeclarationContributor } from "../document/multiDocumentModuleSemantics";
import { analyzeTypedDeclarations } from "../scalars/typedDeclarationAnalysis";
import { compileNumericBindings } from "../scalars/numericBindingCompiler";
import { parsePropertyBindingOccurrenceKey } from "../scalars/propertyBindingCompiler";
import { isUnassignedScalarGeometryName, scanUnassignedScalarGeometryCall } from "./dslScalarGeometryUnassignedCall";
export { isUnassignedScalarGeometryName } from "./dslScalarGeometryUnassignedCall";
import type { CompileDslDocumentOptions, CompiledDslDocument } from "./dslDocument";
import type { DslStatement, ParseDslResult } from "./dslTypes";
import { projectStatementIndexMap } from "./exampleSourceProjection";
import { physicalSpanForLogicalRange } from "./logicalStatementSourceMap";
import { createModuleRuntimeContext } from "./moduleRuntimeContext";
import { scanLabelTextTemplate } from "../scalars/textTemplateScan";
import { isModuleGeometryInterfaceAssignable, moduleGeometryInterfaceTypeOfElement } from "./moduleGeometryInterfaces";
import { resolveGraphUnassignedReferences, rootOrdinarySegmentDraftSlot, type GraphUnassignedReferenceTarget } from "./moduleUnassignedReference";
import { parseDslSourceReference } from "./dslReferenceTokens";
import { resolveSourceLexicalPath } from "./sourceLexicalNamespaceIndex";
import { projectUnassignedAuthoredStatements, sameRetainedEdges } from "./dslUnassignedReferenceProjection";
import { UNASSIGNED_GEOMETRY_REFERENCE_CODE, UNASSIGNED_GEOMETRY_REFERENCE_TOKEN as marker } from "./dslUnassignedReference";

const simpleScalar = /^[+\-*/().\s\p{ID_Continue}]+$/u;
const plainGeometryOperand = /^(?:[\p{ID_Start}_][\p{ID_Continue}]*(?:#(?:start|end))?|\(\s*[-+]?\d+(?:\.\d+)?\s*,\s*[-+]?\d+(?:\.\d+)?\s*\))$/u;

export const isSavedRootAngleMarkerOwner = (item: DslStatement) => item.kind === "typedDeclaration" &&
  !item.enclosing && !item.exported && item.valueType?.kind === "number" &&
  /^angle\s*\(/u.test(item.initializer) && item.initializer.includes(marker);

export const projectScalarGeometryUnassignedReference = (
  authored: ParseDslResult, options: CompileDslDocumentOptions, base: CompiledDslDocument,
  compile: (parsed: ParseDslResult, options: CompileDslDocumentOptions) => CompiledDslDocument
) => {
  const namespace = base.sourceLexicalNamespace;
  const graph = base.typedDependencyGraph;
  const context = options.moduleRuntimeContext;
  const root = context?.documentFor(context.rootDocumentId);
  const savedImports = !!context && context.graph.nodes.size > 1;
  const ids = root?.statementIdByStatementIndex ?? options.assignedStatementIds ?? base.statementMap?.statementIdByStatementIndex;
  if (!namespace || !graph || !ids || !options.stagedRootScalarReferenceRoles ||
      options.sourcePurpose === "formal-output" || authored.diagnostics.some(d => d.severity === "error") ||
      (context && (!root || !context.graph.valid || root.statements !== authored.statements ||
        context.graph.rootSource.normalizedSource !== authored.sourceMap.source ||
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
  if (savedImports && (!context || !root || !isSavedRootAngleMarkerOwner(item))) return;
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
          (savedImports && (resolution.declaration.statement.enclosing || resolution.declaration.statement.extractPart)) ||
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
  if (!slots.length || (savedImports && (slots.length !== 1 || authored.unassignedReferenceStatementIndexes?.length))) return;
  const targets = new Map<number, readonly GraphUnassignedReferenceTarget[]>([[index, slots]]);
  const textInputs = new Map<number, Set<number>>();
  const textSeeds = new Set<number>();
  let measuredTextOwner = false;
  const angle = item.kind === "typedDeclaration" && /^angle\s*\(/u.test(expression) && !item.enclosing;
  const rootOrdinary = context && angle && authored.unassignedReferenceStatementIndexes?.length
    ? rootOrdinarySegmentDraftSlot(authored, context) : null;
  if (authored.unassignedReferenceStatementIndexes?.length && angle && context &&
      authored.unassignedReferenceStatementIndexes.some(at => {
        const statement = authored.statements[at];
        return statement?.kind !== "element" || statement.type !== "text";
      }) &&
      !rootOrdinary) return;
  if (rootOrdinary) targets.set(rootOrdinary.index, rootOrdinary.slots);
  const textInput = (at: number, raw: string, expected: "point" | "path") => {
    if (!isUnassignedScalarGeometryName(raw)) return false;
    const reference = parseDslSourceReference(raw);
    if (reference.kind !== "valid") return false;
    const resolution = resolveSourceLexicalPath(namespace, at, reference.reference.path);
    if (resolution.kind !== "resolved" || resolution.declaration.kind !== "geometry" ||
        !isModuleGeometryInterfaceAssignable(moduleGeometryInterfaceTypeOfElement(resolution.declaration.statement), expected)) return false;
    const inputs = textInputs.get(at) ?? new Set<number>();
    inputs.add(resolution.declaration.statementIndex);
    textInputs.set(at, inputs);
    return true;
  };
  // Explicitly enumerate only consumer owners the inventory below can prove.
  const groups = new Set<number>();
  for (const [at, statement] of authored.statements.entries()) {
    const parent = statement.enclosing;
    if (parent && (parent.branch !== "then" || !groups.has(parent.statementIndex))) return;
    if (statement.kind === "version" || statement.kind === "blockEnd" || coordinate && at === index) continue;
    if (savedImports && context && root && !parent && statement.kind === "import") {
      const id = ids.get(at);
      if (!id || !context.graph.edges.some(edge => edge.status === "resolved" &&
          edge.importerDocumentId === root.documentId && edge.importIdentity.localIdentity === id &&
          !!edge.targetDocumentId && context.graph.dependencyFingerprints.has(edge.targetDocumentId))) return;
      continue;
    }
    if (savedImports && context && root && !parent && statement.kind === "moduleInstance") {
      const id = ids.get(at);
      const instance = id ? root.moduleSemanticAnalysis.instancesByStatementId.get(id) : undefined;
      const definition = instance?.callee?.definitionIdentity;
      if (!instance || instance.calleeResolution !== "resolved" || instance.statementIndex !== at ||
          instance.identity?.documentId !== root.documentId || instance.identity.localIdentity !== id ||
          !definition || !instance.authoredCalleeImport || !context.graph.dependencyFingerprints.has(definition.documentId)) return;
      continue;
    }
    if (at === rootOrdinary?.index) {
      if (statement.kind !== "element" || statement.attrs.some(attribute =>
        !attribute.unassignedReference && !plainGeometryOperand.test(attribute.value))) return;
      continue;
    }
    if (statement.kind === "group" && !statement.attrs.length) { groups.add(at); continue; }
    if (statement.kind === "typedDeclaration" && !statement.exported && statement.valueType?.kind === "number" &&
        (at === index || simpleScalar.test(statement.initializer) && !/[\p{ID_Continue}]\s*\(/u.test(statement.initializer))) continue;
    if (statement.kind === "element" && !statement.exported && !statement.extractPart &&
      ["coordinate", "segment", "offset"].includes(statement.construction) &&
      statement.attrs.every(a => ["x", "y", "dx", "dy"].includes(a.key)
        ? simpleScalar.test(a.value) && !/[\p{ID_Continue}]\s*\(/u.test(a.value)
        : ["from", "start", "end"].includes(a.key) && plainGeometryOperand.test(a.value))) continue;
    if (angle && !coordinate && !parent && statement.kind === "element" && !statement.exported && !statement.extractPart &&
        statement.type === "text" && statement.construction === "label") {
      const attrs = new Map(statement.attrs.map(attribute => [attribute.key, attribute]));
      const text = attrs.get("text");
      if (!text || attrs.size !== statement.attrs.length || statement.attrs.some(attr =>
        attr.unassignedReference || (attr.key === "text" ? false :
          attr.key === "anchor" ? !textInput(at, attr.value, "point") :
            attr.key === "size" ? !/^\d+(?:\.\d+)?$/u.test(attr.value) : true))) return;
      const scanned = scanLabelTextTemplate(text.value, {start: 0, end: text.value.length});
      if (!scanned || scanned.kind === "error" || scanned.concatenated) return;
      let missing = 0;
      let measured = false;
      for (const segment of scanned.segments) {
        if (segment.kind !== "hole") continue;
        measured = true;
        const content = text.value.slice(segment.contentSpan.start, segment.contentSpan.end);
        if (content === `${marker}#length`) { missing++; continue; }
        if (!content.endsWith("#length") || !textInput(at, content.slice(0, -7), "path")) return;
      }
      if (measured && measuredTextOwner) return;
      measuredTextOwner ||= measured;
      if (missing) {
        if (!context) return;
        const textSlots = resolveGraphUnassignedReferences(authored, context, at);
        if (textSlots.length !== missing || textSlots.some(slot => slot.structuredSlot?.field !== "lengthReceiver")) return;
        targets.set(at, textSlots);
        textSeeds.add(at);
      }
      continue;
    }
    return;
  }
  if ((measuredTextOwner && groups.size) || (rootOrdinary && (groups.size || measuredTextOwner))) return;
  const markerRanges = [...targets.values()].flatMap(ownerSlots => ownerSlots.map(slot => slot.range));
  if (base.diagnostics.some(d => d.severity === "warning" || d.severity === "error" &&
      !(d.physicalSpan?.sourceRevision === authored.sourceRevision && d.physicalSpan.segments.length &&
        (d.code === "unexpected-token" || d.code === UNASSIGNED_GEOMETRY_REFERENCE_CODE) &&
        d.physicalSpan.segments.every(segment => markerRanges.some(range =>
          segment.from >= range.from && segment.to <= range.to))))) return;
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
  if (rootOrdinary) {
    const ordinary = new Set<number>([rootOrdinary.index]);
    for (const at of ordinary) for (const reader of statementReaders.get(at) ?? []) ordinary.add(reader);
    if ([...ordinary].some(at => affected.has(at) || retainedOperands.has(at) ||
      authored.statements[at]?.kind !== "element")) return;
    for (const at of ordinary) affected.add(at);
  }
  if ([...retainedOperands].some(operand => affected.has(operand))) return;
  if ([...textInputs].some(([owner, inputs]) => affected.has(owner) || [...inputs].some(input => affected.has(input))) ||
      [...textSeeds].some(owner => affected.has(owner) || [...statementReaders.get(owner) ?? []].some(reader => reader !== owner))) return;
  // The only same-owner Text edge is an internal construction/property relationship.
  // No separate statement may read a pending label in this mixed projection.
  for (const owner of textSeeds) affected.add(owner);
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
  if ((rootOrdinary || savedImports) && (!compiled.typedDependencyGraph ||
      !sameRetainedEdges(graph.edges, compiled.typedDependencyGraph.edges, ids, projectedIds, excluded))) return;
  const retainedBindings = compiled.bindingAnalysis;
  for (const [reader, edges] of bindings?.graph.edgesByFromBindingId ?? []) {
    if (affectedBindings.has(reader)) continue;
    const expected = edges.map(edge => edge.toBindingId);
    const actual = retainedBindings?.graph.edgesByFromBindingId.get(reader)?.map(edge => edge.toBindingId) ?? [];
    if (expected.length !== actual.length || expected.some((id, i) => id !== actual[i])) return;
  }
  const savedRootAnglePoints = savedImports ? new Map(authored.statements.flatMap((statement, at) => {
    if (affected.has(at) || statement.enclosing || statement.kind !== "element" ||
        statement.category !== "point" || statement.extractPart || !isUnassignedScalarGeometryName(statement.name)) return [];
    const resolved = resolveSourceLexicalPath(namespace, index, { absolute: false, segments: [statement.name] });
    const element = base.sourceElementsByStatementIndex.get(at);
    const retainedIndex = retained.indexes.get(at);
    return resolved.kind === "resolved" && resolved.declaration.kind === "geometry" &&
      resolved.declaration.statement === statement && resolved.declaration.statementIndex === at &&
      resolved.declaration.statementId === ids.get(at) && element && retainedIndex !== undefined &&
      compiled.sourceElementsByStatementIndex.get(retainedIndex)?.id === element.id
      ? [[statement.name, element.id] as const] : [];
  })) : undefined;
  if (savedImports && !savedRootAnglePoints?.size) return;
  return { targets, ids, draft: { compiled, excludedStatementIds: excluded, missingScalarGeometryOwnerStatementId: ids.get(index),
    ...(initialBinding ? { missingScalarGeometryBindingId: initialBinding.id } : { missingScalarGeometryCoordinateId: coordinateId }),
    ...(savedRootAnglePoints ? { savedRootAnglePoints } : {}) } };
};
