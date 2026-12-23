import { parseDslSourceReference } from "./dslReferenceTokens";
import type { BindingId } from "../scalars/bindingCatalog";
import { compileDslDocument, type CompiledDslDocument } from "./dslDocument";
import { parseDslSnapshot } from "./dslParser";
import { enclosingExampleIndex, provenRootExampleBoundary } from "./exampleSourceProjection";
import { reconcileStatements } from "../document/statementReconciler";
import { buildMultiDocumentImportGraph } from "../document/multiDocumentImportGraph";
import { analyzeMultiDocumentModuleSemantics, moduleDeclarationContributor } from "../document/multiDocumentModuleSemantics";
import { createModuleRuntimeContext } from "./moduleRuntimeContext";
import { compileDslLayerVisibilityValues, findDslLayerBooleanControl, moduleLayerVisibilityControl, readDslPublicLayerVisibilityTarget, type DslPublicLayerVisibilityConfiguration, type DslPublicLayerVisibilitySlot } from "./dslLayerVisibility";
import { physicalSpanForLogicalRange, type DslPhysicalSpan } from "./logicalStatementSourceMap";
import { scanDslNesting } from "./dslArgScanner";
import { isDslNamedLayerVisibilityName } from "./dslTokens";

export type DslLayerVisibilityEditTarget =
  | { kind: "default" }
  | { kind: "name"; name: string }
  | { kind: "declaration"; statementId: string; sourceNameRange?: { from: number; to: number } }
  | { kind: "public"; reference: string; layerStatementId: string; definitionDocumentId?: string; instancePath: readonly string[] };

type PublicLayerTarget = Extract<DslLayerVisibilityEditTarget, { kind: "public" }>;
type SourceAnchor = { from: number; to: number };

/** Positions in the one exact, normalized root Source shared with VS Code.
 * Unlike the opaque statement IDs, they survive independent compilation. */
export type DslLocalPublicLayerResetWitness = {
  configuration: SourceAnchor;
  receiver: SourceAnchor;
  layer: SourceAnchor;
  sender: { layerStatementId: string; receiverStatementId: string };
};

const samePublicLayerOwner = (configuration: DslPublicLayerVisibilitySlot, target: PublicLayerTarget) =>
  configuration.layerStatementId === target.layerStatementId && configuration.definitionDocumentId === target.definitionDocumentId &&
  configuration.instancePath.length === target.instancePath.length &&
  configuration.instancePath.every((id, index) => id === target.instancePath[index]);

const sameAnchor = (left: SourceAnchor, right: SourceAnchor): boolean =>
  left.from === right.from && left.to === right.to;

const publicResetWitnessFor = (
  compiled: CompiledDslDocument, configuration: DslPublicLayerVisibilityConfiguration
): DslLocalPublicLayerResetWitness | null => {
  const { statementMap, sourceLexicalNamespace, document } = compiled;
  const { sourceMap } = compiled.spans;
  if (!statementMap || !sourceLexicalNamespace || !document || compiled.moduleRuntimeContext ||
      !statementMap.statementIndexByStatementId || statementMap.sourceRevision !== sourceMap.sourceRevision ||
      configuration.definitionDocumentId !== undefined || configuration.instancePath.length !== 1) return null;
  const configurationIndex = configuration.statementIndex;
  const layerIndex = statementMap.statementIndexByStatementId.get(configuration.layerStatementId);
  const receiverIndex = statementMap.statementIndexByStatementId.get(configuration.instancePath[0]!);
  if (receiverIndex === undefined || layerIndex === undefined) return null;
  const override = compiled.statements[configurationIndex];
  const receiver = compiled.statements[receiverIndex];
  const layer = compiled.statements[layerIndex];
  const scopes = sourceLexicalNamespace.scopeIndex;
  if (override?.kind !== "layerDeclaration" || override.configuration?.kind !== "public" ||
      receiver?.kind !== "moduleInstance" || layer?.kind !== "layerDeclaration" || layer.configuration ||
      scopes.scopeOfStatement.get(configurationIndex) !== scopes.rootScopeId ||
      scopes.scopeOfStatement.get(receiverIndex) !== scopes.rootScopeId) return null;

  const target = { kind: "public" as const, ...configuration };
  const slots = document.sourcePublicLayerVisibilitySlots?.filter(slot => samePublicLayerOwner(slot, target));
  const configurations = document.sourcePublicLayerVisibilityConfigurations?.filter(candidate => samePublicLayerOwner(candidate, target));
  if (slots?.length !== 1 || configurations?.length !== 1 || configurations[0] !== configuration) return null;

  const anchor = (statement: typeof override | typeof receiver | typeof layer): SourceAnchor | null => {
    const { from, to } = statement.documentRange;
    return statement.sourceRevision === sourceMap.sourceRevision &&
      Number.isSafeInteger(from) && Number.isSafeInteger(to) && from >= 0 && from < to && to <= sourceMap.source.length
      ? { from, to } : null;
  };
  const configAnchor = anchor(override), receiverAnchor = anchor(receiver), layerAnchor = anchor(layer);
  return configAnchor && receiverAnchor && layerAnchor
    ? { configuration: configAnchor, receiver: receiverAnchor, layer: layerAnchor,
        sender: { layerStatementId: configuration.layerStatementId, receiverStatementId: configuration.instancePath[0]! } }
    : null;
};

/** Produce the witness from the exact already-selected row, not from a name search. */
export const readDslLocalPublicLayerResetWitness = (
  compiled: CompiledDslDocument, target: PublicLayerTarget
): DslLocalPublicLayerResetWitness | null => {
  const matches = compiled.document?.sourcePublicLayerVisibilityConfigurations?.filter(
    config => config.reference === target.reference && samePublicLayerOwner(config, target));
  return matches?.length === 1 ? publicResetWitnessFor(compiled, matches[0]!) : null;
};

const wellFormedAnchor = (value: unknown): value is SourceAnchor => {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 2 ||
      !("from" in value) || !("to" in value)) return false;
  const { from, to } = value;
  return typeof from === "number" && typeof to === "number" && Number.isSafeInteger(from) &&
    Number.isSafeInteger(to) && from >= 0 && from < to;
};

const wellFormedSender = (value: unknown): value is DslLocalPublicLayerResetWitness["sender"] =>
  !!value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length === 2 &&
  "layerStatementId" in value && typeof value.layerStatementId === "string" && !!value.layerStatementId &&
  "receiverStatementId" in value && typeof value.receiverStatementId === "string" && !!value.receiverStatementId;

const wellFormedResetWitness = (value: unknown): value is DslLocalPublicLayerResetWitness =>
  !!value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length === 4 &&
  "configuration" in value && "receiver" in value && "layer" in value && "sender" in value &&
  wellFormedAnchor(value.configuration) && wellFormedAnchor(value.receiver) && wellFormedAnchor(value.layer) &&
  wellFormedSender(value.sender);

/** Rebind the exact local override to Host-owned IDs. The planner's exact
 * identity match is unchanged; no setting can be created on this route. */
export const resolveDslLocalPublicLayerResetTarget = (
  compiled: CompiledDslDocument, untrusted: PublicLayerTarget, witness: unknown
): PublicLayerTarget | null => {
  if (!wellFormedResetWitness(witness) || untrusted.definitionDocumentId !== undefined || untrusted.instancePath.length !== 1 ||
      untrusted.layerStatementId !== witness.sender.layerStatementId ||
      untrusted.instancePath[0] !== witness.sender.receiverStatementId) return null;
  const configurations = compiled.document?.sourcePublicLayerVisibilityConfigurations?.filter(configuration => {
    const statement = compiled.statements[configuration.statementIndex];
    return statement && sameAnchor(statement.documentRange, witness.configuration);
  });
  if (configurations?.length !== 1) return null;
  const configuration = configurations[0]!;
  if (configuration.reference !== untrusted.reference) return null;
  // Opaque foreign IDs are correlated to the sender's position witness. But
  // IDs already in the Host's current domain may never contradict that proof.
  const hostIds = compiled.statementMap?.statementIndexByStatementId;
  if (!hostIds ||
      hostIds.has(untrusted.layerStatementId) && untrusted.layerStatementId !== configuration.layerStatementId ||
      hostIds.has(untrusted.instancePath[0]!) && untrusted.instancePath[0] !== configuration.instancePath[0]) return null;
  const proved = publicResetWitnessFor(compiled, configuration);
  if (!proved || !sameAnchor(proved.configuration, witness.configuration) || !sameAnchor(proved.receiver, witness.receiver) ||
      !sameAnchor(proved.layer, witness.layer)) return null;
  return { kind: "public", reference: configuration.reference, layerStatementId: configuration.layerStatementId,
    instancePath: configuration.instancePath };
};

export type DslLayerVisibilitySourceEdit = { from: number; to: number; expectedText: string; newText: string };

const rawOffsetFor = (source: string, offset: number): number => {
  let raw = 0;
  let normalized = 0;
  while (normalized < offset && raw < source.length) {
    raw += source[raw] === "\r" && source[raw + 1] === "\n" ? 2 : 1;
    normalized += 1;
  }
  return normalized === offset ? raw : -1;
};

const singleSegment = (span: DslPhysicalSpan | null | undefined, revision: number) =>
  span?.sourceRevision === revision && span.segments.length === 1 ? span.segments[0] : undefined;

type PlannedVisibilityEdit = DslLayerVisibilitySourceEdit & { exampleInsertionOwner?: number };

const planVisibilityEdit = ({
  sourceText, sourceRevision, compiled, target, visible, resetToDefault = false
}: {
  sourceText: string;
  sourceRevision: number;
  compiled: CompiledDslDocument;
  target: DslLayerVisibilityEditTarget;
  visible: boolean;
  resetToDefault?: boolean;
}): PlannedVisibilityEdit | null => {
  if (compiled.namespaceTransition) return null;
  const map = compiled.spans.sourceMap;
  if (!compiled.document || !compiled.statementMap || map.sourceRevision !== sourceRevision ||
      compiled.statementMap.sourceRevision !== sourceRevision || map.source !== sourceText.replace(/\r\n/g, "\n")) return null;
  const makeEdit = (from: number, to: number, newText: string): DslLayerVisibilitySourceEdit | null => {
    const rawFrom = rawOffsetFor(sourceText, from);
    const rawTo = rawOffsetFor(sourceText, to);
    if (rawFrom < 0 || rawTo < rawFrom) return null;
    const expectedText = sourceText.slice(rawFrom, rawTo);
    return expectedText === newText ? null : { from: rawFrom, to: rawTo, expectedText, newText };
  };
  const appendSetting = (name: string) => {
    const eol = sourceText.includes("\r\n") ? "\r\n" : "\n";
    const separator = sourceText.endsWith("\n") ? "" : eol;
    const end = map.source.length;
    return makeEdit(end, end, `${separator}layer ${name}(visible: ${visible})${eol}`);
  };
  const appendPublicSetting = (slot: DslPublicLayerVisibilitySlot) => {
    const reference = readDslPublicLayerVisibilityTarget(slot.reference);
    if (!reference) return null;
    if (reference.authored.path.absolute) return appendSetting(slot.reference);
    const context = compiled.moduleRuntimeContext;
    const instances = compiled.moduleSemanticAnalysis?.instances.filter(instance => {
      const path = context ? context.runtimePathForInstance([], instance) : [instance.statementId];
      return path.length === slot.instancePath.length && path.every((part, index) => part === slot.instancePath[index]);
    });
    if (instances?.length !== 1) return null;
    const owner = enclosingExampleIndex(compiled.statements, instances[0]!.statementIndex);
    if (owner === undefined) return null;
    const boundary = provenRootExampleBoundary(parseDslSnapshot({ normalizedSource: map.source, sourceRevision }, true, compiled.namespaceTransition));
    if (!boundary || boundary.openerIndex !== owner ||
        boundary.opener.documentRange.from !== compiled.statements[owner]?.documentRange.from) return null;
    const close = boundary.closer.documentRange.from;
    const lineStart = map.source.lastIndexOf("\n", close - 1) + 1;
    const indent = map.source.slice(lineStart, close);
    if (!/^[ \t]*$/.test(indent)) return null;
    const eol = sourceText.includes("\r\n") ? "\r\n" : "\n";
    const edit = makeEdit(lineStart, lineStart, `${indent}  layer ${slot.reference}(visible: ${visible})${eol}`);
    return edit && { ...edit, exampleInsertionOwner: owner };
  };
  const bindingEdit = (id: BindingId) => {
    const terminal = findDslLayerBooleanControl(compiled.statements, compiled.bindingAnalysis, id);
    const span = singleSegment(terminal?.statement.payloadPhysicalSpans?.initializer, sourceRevision);
    return terminal && span && map.source.slice(span.from, span.to) === terminal.statement.initializer
      ? makeEdit(span.from, span.to, String(visible)) : null;
  };
  const removeSetting = (statement: CompiledDslDocument["statements"][number]) => {
    // Only the settings syntax is removed; keep any author comment or EOL.
    const span = statement.physicalSpan;
    if (!span?.segments.length || span.sourceRevision !== sourceRevision) return null;
    const [first, ...rest] = span.segments;
    let previous = first!;
    let preserved = "";
    for (const segment of rest) {
      if (segment.from < previous.to) return null;
      const from = rawOffsetFor(sourceText, previous.to), to = rawOffsetFor(sourceText, segment.from);
      if (from < 0 || to < from) return null;
      // Continuation separators, indentation and comments belong to the
      // intervening Source, not to the projected statement syntax.
      preserved += sourceText.slice(from, to);
      previous = segment;
    }
    return makeEdit(first!.from, previous.to, preserved);
  };
  if (target.kind === "name") {
    if (!isDslNamedLayerVisibilityName(target.name)) return null;
    const authored = compiled.statements.filter(statement => statement.kind === "layerDeclaration" &&
      statement.payloadSpans.layerNameQualifier !== undefined && statement.name === target.name);
    const setting = compiled.document.sourceNamedLayerVisibilitySettings?.find(candidate => candidate.name === target.name);
    if (!setting) return resetToDefault || authored.length !== 0 ? null : appendSetting(`all ${target.name}`);
    const statement = compiled.statements[setting.statementIndex];
    if (authored.length !== 1 || statement !== authored[0] || statement?.kind !== "layerDeclaration" ||
        statement.configuration?.kind !== "name" || statement.enclosing !== null) return null;
    if (resetToDefault) return removeSetting(statement);
    const span = singleSegment(statement.payloadPhysicalSpans?.visible, sourceRevision);
    return span && map.source.slice(span.from, span.to) === String(setting.visibility)
      ? makeEdit(span.from, span.to, String(visible)) : null;
  }
  if (resetToDefault && target.kind !== "public") return null;
  let statementIndex: number | undefined;
  if (target.kind === "public") {
    const sameTarget = (candidate: DslPublicLayerVisibilitySlot) => samePublicLayerOwner(candidate, target);
    const slot = compiled.document.sourcePublicLayerVisibilitySlots?.find(sameTarget);
    const existing = compiled.document.sourcePublicLayerVisibilityConfigurations?.find(sameTarget);
    if (!slot || (slot.reference !== target.reference && existing?.reference !== target.reference)) return null;
    if (!existing) {
      if (resetToDefault) return null;
      const context = compiled.moduleRuntimeContext;
      const sourceOwner = [...context?.documentsById.values() ?? []]
        .find(source => source.documentId === slot.definitionDocumentId);
      const foreign = sourceOwner && sourceOwner.documentId !== context?.rootDocumentId ? sourceOwner : undefined;
      const layerIndex = foreign
        ? [...foreign.statementIdByStatementIndex].find(([, id]) => id === slot.layerStatementId)?.[0]
        : compiled.statementMap.statementIndexByStatementId?.get(slot.layerStatementId);
      if (layerIndex === undefined) return null;
      const authoredValue = foreign
        ? compileDslLayerVisibilityValues(foreign.statements, foreign.sourceLexicalNamespace,
          foreign.statementIdByStatementIndex, foreign.moduleSemanticAnalysis, undefined).values.get(layerIndex)
        : compiled.document.sourceLayerVisibilityValues?.get(layerIndex);
      const definitionValue = authoredValue && moduleLayerVisibilityControl(authoredValue,
        foreign?.moduleSemanticAnalysis ?? compiled.moduleSemanticAnalysis);
      if (authoredValue?.kind === "moduleLocal" && !definitionValue) return null;
      if (definitionValue?.kind !== "moduleParameter") return appendPublicSetting(slot);
      const instance = compiled.moduleSemanticAnalysis?.instances.find(candidate => {
        const path = context ? context.runtimePathForInstance([], candidate) : [candidate.statementId];
        return candidate.callerModuleDefinitionStatementId === null && path.length === slot.instancePath.length &&
          path.every((part, index) => part === slot.instancePath[index]) &&
          candidate.callee?.definitionStatementId === definitionValue.slot.definitionStatementId;
      });
      const binding = instance?.parameterBindings[definitionValue.slot.parameterIndex];
      const invocation = instance && compiled.statements[instance.statementIndex];
      if (!instance || invocation?.kind !== "moduleInstance" || binding?.parameterValueType?.kind !== "boolean") return null;
      if (binding.state === "supplied" && binding.argumentIndex !== null && binding.value?.kind === "scalar") {
        const argument = invocation.arguments[binding.argumentIndex];
        if (!argument) return null;
        if (binding.value.expression.ast.kind === "booleanLiteral") {
          const span = singleSegment(argument.valuePhysicalSpan, sourceRevision);
          return span && (argument.value === "true" || argument.value === "false") &&
            map.source.slice(span.from, span.to) === argument.value
            ? makeEdit(span.from, span.to, String(visible)) : null;
        }
        const reference = parseDslSourceReference(argument.value);
        const refs = binding.value.expression.references;
        return reference.kind === "valid" && !reference.reference.property &&
          reference.reference.occurrenceIndex === null && refs.length === 1 && refs[0]?.target?.kind === "documentBinding"
          ? bindingEdit(refs[0].target.bindingId) : null;
      }
      if (binding.state !== "defaulted" || !binding.usesDefault) return null;
      const args = invocation.payloadSpans.arguments;
      const logical = compiled.spans.logicalStatementByRangeFrom.get(invocation.documentRange.from);
      if (!args || !logical || logical.logicalText[args.end] !== ")") return null;
      const close = singleSegment(physicalSpanForLogicalRange(map, logical, { start: args.end, end: args.end + 1 }), sourceRevision);
      if (!close) return null;
      const trailingComma = scanDslNesting(logical.logicalText, args).topLevelCommas.at(-1);
      const hasTrailingComma = trailingComma !== undefined && !logical.logicalText.slice(trailingComma + 1, args.end).trim();
      const prefix = invocation.arguments.length && !hasTrailingComma ? ", " : "";
      return makeEdit(close.from, close.from, `${prefix}${binding.parameterName}: ${visible}`);
    }
    statementIndex = existing.statementIndex;
  } else {
    statementIndex = target.kind === "declaration" ? compiled.statementMap.statementIndexByStatementId?.get(target.statementId)
      : compiled.statements.findIndex(row => row.kind === "layerDeclaration" && row.configuration?.kind === "default");
    if (target.kind === "declaration" && target.sourceNameRange) {
      const range = target.sourceNameRange;
      const matches = (row: CompiledDslDocument["statements"][number]) => {
        const span = singleSegment(row.namePhysicalSpan, sourceRevision);
        return row.kind === "layerDeclaration" && !row.configuration && span?.from === range.from && span.to === range.to;
      };
      if (statementIndex !== undefined && !matches(compiled.statements[statementIndex]!)) return null;
      if (statementIndex === undefined) statementIndex = compiled.statements.findIndex(matches);
    }
    if (target.kind === "default" && statementIndex === -1) return appendSetting("default");
  }
  if (statementIndex === undefined || statementIndex < 0) return null;
  const statement = compiled.statements[statementIndex];
  if (!statement || statement.kind !== "layerDeclaration" ||
      (target.kind === "declaration" && statement.configuration) ||
      (target.kind === "default" && statement.configuration?.kind !== "default") ||
      (target.kind === "public" && statement.configuration?.kind !== "public")) return null;
  if (resetToDefault) return removeSetting(statement);
  const value = compiled.document.sourceLayerVisibilityValues?.get(statementIndex);
  if (value?.kind === "binding") return bindingEdit(value.bindingId);
  if (!value && statement.attrs.length === 0 && target.kind === "declaration") {
    const name = singleSegment(statement.namePhysicalSpan, sourceRevision);
    return name ? makeEdit(name.to, name.to, `(visible: ${visible})`) : null;
  }
  if (value?.kind !== "literal") return null;
  const span = singleSegment(statement.payloadPhysicalSpans?.visible, sourceRevision);
  return span && map.source.slice(span.from, span.to) === String(value.value) ? makeEdit(span.from, span.to, String(visible)) : null;
};

const asSourceEdit = ({ from, to, expectedText, newText }: PlannedVisibilityEdit): DslLayerVisibilitySourceEdit =>
  ({ from, to, expectedText, newText });

/** Derive minimal, expectation-bearing edits from the exact compiled Source.
 * The native transaction owns graph/URI/version validation and candidate
 * recompilation before applying the returned plan. */
export const planDslLayerVisibilityEdit = (
  input: Parameters<typeof planVisibilityEdit>[0]
): DslLayerVisibilitySourceEdit | null => {
  const edit = planVisibilityEdit(input);
  return edit && asSourceEdit(edit);
};

export type DslLayerVisibilityOperation = {
  targets: readonly DslLayerVisibilityEditTarget[];
  visible: boolean;
  resetToDefault?: boolean;
};

export const planDslLayerVisibilityOperation = (input: {
  sourceText: string;
  sourceRevision: number;
  compiled: CompiledDslDocument;
  operation: DslLayerVisibilityOperation;
}): { edits: readonly DslLayerVisibilitySourceEdit[]; sourceText: string } | null => {
  const { targets, visible, resetToDefault } = input.operation;
  if (!targets.length || targets.length !== 1 && targets.some(target => target.kind === "name")) return null;
  const byRange = new Map<string, PlannedVisibilityEdit>();
  for (const target of targets) {
    const edit = planVisibilityEdit({ ...input, target, visible, resetToDefault });
    if (!edit) return null;
    const key = `${edit.from}:${edit.to}`;
    const previous = byRange.get(key);
    if (previous?.newText === edit.newText) continue;
    if (previous) {
      if (edit.to !== edit.from) return null;
      if (edit.from === input.sourceText.length) {
        byRange.set(key, { ...previous, newText: previous.newText + edit.newText.replace(/^\r?\n/, "") });
      } else {
        // Only literal public settings proven by the same example boundary
        // may share a non-EOF insertion point. Parameter and other edits may not.
        if (edit.exampleInsertionOwner === undefined || edit.exampleInsertionOwner !== previous.exampleInsertionOwner) return null;
        byRange.set(key, { ...previous, newText: previous.newText + edit.newText });
      }
    } else byRange.set(key, edit);
  }
  const edits = [...byRange.values()].map(asSourceEdit).sort((a, b) => a.from - b.from || a.to - b.to);
  let sourceText = "";
  let cursor = 0;
  for (const edit of edits) {
    if (edit.from < cursor || input.sourceText.slice(edit.from, edit.to) !== edit.expectedText) return null;
    sourceText += input.sourceText.slice(cursor, edit.from) + edit.newText;
    cursor = edit.to;
  }
  sourceText += input.sourceText.slice(cursor);
  return { edits, sourceText };
};

type ExpectedDslLayerVisibilityEdit = { priorSourceText: string; operation: DslLayerVisibilityOperation };

const publicLayerKey = (target: Pick<DslPublicLayerVisibilitySlot, "definitionDocumentId" | "layerStatementId" | "instancePath">) =>
  JSON.stringify([target.definitionDocumentId ?? null, target.layerStatementId, target.instancePath]);

/** Compile proposed Source with the same saved graph inputs. This loader has
 * no filesystem route and cannot admit a changed/imported dependency. */
export const compileDslLayerVisibilityCandidate = async (
  sourceText: string, before: CompiledDslDocument, expected: ExpectedDslLayerVisibilityEdit
): Promise<CompiledDslDocument | null> => {
  const plan = planDslLayerVisibilityOperation({
    sourceText: expected.priorSourceText, sourceRevision: before.spans.sourceMap.sourceRevision,
    compiled: before, operation: expected.operation
  });
  if (!plan || plan.sourceText !== sourceText) return null;
  const previous = before.statementMap;
  const sourceRevision = before.spans.sourceMap.sourceRevision + 1;
  if (!before.document || !previous || !Number.isSafeInteger(sourceRevision)) return null;
  const normalizedSource = sourceText.replace(/\r\n/g, "\n");
  const parsed = parseDslSnapshot({ normalizedSource, sourceRevision }, true, before.namespaceTransition);
  if (parsed.diagnostics.some(item => item.severity === "error")) return null;
  const reconciliation = reconcileStatements({
    namespaceTransition: before.namespaceTransition, oldStatements: before.statements, oldLines: before.sourceLines,
    oldElementIds: previous.elementIdByStatementIndex, oldStatementIds: previous.statementIdByStatementIndex,
    newStatements: parsed.statements, newLines: normalizedSource.split("\n")
  });
  const assignedStatementIds = reconciliation.assignedIds;
  const context = before.moduleRuntimeContext;
  let candidate: CompiledDslDocument;
  if (!context) {
    candidate = compileDslDocument(normalizedSource, {
      preparsed: parsed, assignedStatementIds, sourceRevision, stagedRootScalarReferenceRoles: true, namespaceTransition: before.namespaceTransition
    });
  } else {
    const graph = context.graph;
    if (!context.valid || !graph.valid || graph.rootSource.sourceRevision !== sourceRevision - 1 ||
        graph.rootSource.normalizedSource !== before.spans.sourceMap.source) return null;
    const nextGraph = await buildMultiDocumentImportGraph({
      root: { ...graph.rootSource, sourceRevision, normalizedSource },
      stagedAuthoredEndpoint: true, namespaceTransition: before.namespaceTransition,
      rootStatementIdByStatementIndex: assignedStatementIds,
      declarationContributors: [moduleDeclarationContributor],
      savedDependencyStatementIdsForDocument: snapshot => graph.nodes.get(snapshot.documentId)?.artifact.statementIdByStatementIndex,
      loader: {
        async loadSavedDependency(importerDocumentId, path) {
          const edges = graph.edges.filter(edge => edge.importerDocumentId === importerDocumentId &&
            edge.importPath === path && edge.status === "resolved");
          const targets = new Set(edges.map(edge => edge.targetDocumentId));
          const target = targets.size === 1 ? targets.values().next().value : undefined;
          const snapshot = target && graph.nodes.get(target)?.artifact.source;
          return snapshot && snapshot.kind === "dependency-saved"
            ? { status: "loaded", snapshot } : { status: "failed", reason: "missing" };
        }
      }
    });
    if (!nextGraph.valid || nextGraph.dependencyFingerprints.size !== graph.dependencyFingerprints.size ||
        [...graph.dependencyFingerprints].some(([id, fingerprint]) => nextGraph.dependencyFingerprints.get(id) !== fingerprint)) return null;
    const candidateContext = createModuleRuntimeContext(nextGraph,
      analyzeMultiDocumentModuleSemantics(nextGraph, { stagedRootScalarReferenceRoles: true }));
    const artifact = nextGraph.nodes.get(nextGraph.rootDocumentId)?.artifact;
    if (!candidateContext.valid || !artifact) return null;
    candidate = compileDslDocument(normalizedSource, {
      preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex,
      sourceRevision, moduleRuntimeContext: candidateContext, stagedRootScalarReferenceRoles: true, namespaceTransition: before.namespaceTransition
    });
  }
  if (!candidate.document || candidate.diagnostics.some(item => item.severity === "error")) return null;
  const nextIds = candidate.statementMap?.statementIndexByStatementId;
  const namedTarget = expected.operation.targets[0]?.kind === "name" ? expected.operation.targets[0] : undefined;
  const namedBefore = new Map((before.document.sourceNamedLayerVisibilitySettings ?? []).map(setting => [setting.name, setting] as const));
  const namedAfter = new Map((candidate.document.sourceNamedLayerVisibilitySettings ?? []).map(setting => [setting.name, setting] as const));
  const removedNameIndex = namedTarget && expected.operation.resetToDefault ? namedBefore.get(namedTarget.name)?.statementIndex : undefined;
  for (const [index, id] of previous.statementIdByStatementIndex ?? []) {
    const old = before.statements[index];
    if (!old || old.kind === "version" || old.kind === "blockEnd" || old.kind === "blockElse" ||
        (old.kind === "layerDeclaration" && old.configuration?.kind === "public") || index === removedNameIndex) continue;
    const nextIndex = nextIds?.get(id);
    const current = nextIndex === undefined ? undefined : candidate.statements[nextIndex];
    if (!current || old.kind !== current.kind || old.name !== current.name) return null;
  }
  // The recompiled targets, not a successful parser alone, decide whether the
  // edit took effect on the same owner. The inverse lookup of a non-reset must
  // reach a Boolean token authored by this edit; a lost or redirected control
  // cannot satisfy this condition by simply producing a valid document.
  const configuredBefore = new Map((before.document.sourcePublicLayerVisibilityConfigurations ?? []).map(c => [publicLayerKey(c), c.reference]));
  const configuredAfter = new Map((candidate.document.sourcePublicLayerVisibilityConfigurations ?? []).map(c => [publicLayerKey(c), c.reference]));
  const requestedPublic = new Set(expected.operation.targets.flatMap(target => target.kind === "public" ? [publicLayerKey(target)] : []));
  for (const [key, reference] of configuredBefore) {
    if (!requestedPublic.has(key) && configuredAfter.get(key) !== reference) return null;
  }
  for (const key of configuredAfter.keys()) {
    if (!configuredBefore.has(key) && !requestedPublic.has(key)) return null;
  }

  for (const [name, setting] of namedBefore) {
    if (name !== namedTarget?.name && namedAfter.get(name)?.visibility !== setting.visibility) return null;
  }
  for (const name of namedAfter.keys()) {
    if (!namedBefore.has(name) && name !== namedTarget?.name) return null;
  }
  if (namedTarget) {
    if (expected.operation.resetToDefault) {
      if (removedNameIndex === undefined || namedAfter.has(namedTarget.name)) return null;
    } else if (namedAfter.get(namedTarget.name)?.visibility !== expected.operation.visible) return null;
  }

  let shift = 0;
  const changedRanges = plan.edits.map(edit => {
    const from = edit.from + shift;
    const to = from + edit.newText.length;
    shift += edit.newText.length - (edit.to - edit.from);
    return { from, to };
  });
  for (const target of expected.operation.targets) {
    if (target.kind === "public") {
      const key = publicLayerKey(target);
      const slot = candidate.document.sourcePublicLayerVisibilitySlots?.find(item => publicLayerKey(item) === key);
      if (!slot) return null;
      if (expected.operation.resetToDefault) {
        if (!configuredBefore.has(key) || configuredAfter.has(key)) return null;
        continue;
      }
    }
    if (expected.operation.resetToDefault) {
      if (target.kind === "name") continue;
      return null;
    }
    let candidateTarget = target;
    if (target.kind === "declaration") {
      const beforeIndex = previous.statementIndexByStatementId?.get(target.statementId) ??
        (target.sourceNameRange ? before.statements.findIndex(statement => {
          const range = singleSegment(statement.namePhysicalSpan, before.spans.sourceMap.sourceRevision);
          return statement.kind === "layerDeclaration" && !statement.configuration &&
            range?.from === target.sourceNameRange?.from && range?.to === target.sourceNameRange?.to;
        }) : undefined);
      const id = beforeIndex === undefined ? undefined : previous.statementIdByStatementIndex?.get(beforeIndex);
      if (!id) return null;
      candidateTarget = { kind: "declaration", statementId: id };
    }
    const inverse = planDslLayerVisibilityEdit({ compiled: candidate, sourceText, sourceRevision,
      target: candidateTarget, visible: !expected.operation.visible });
    if (!inverse || inverse.expectedText !== String(expected.operation.visible) ||
        inverse.newText !== String(!expected.operation.visible) ||
        !changedRanges.some(range => inverse.from >= range.from && inverse.to <= range.to)) return null;
  }
  return candidate;
};
