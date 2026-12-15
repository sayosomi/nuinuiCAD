import { formatDslReferencePath, parseDslAuthoredGeometryOperandReference, parseDslSourceReference } from "./dslReferenceTokens";
import {
  resolveSourcePublicLayer,
  sourcePublicLayerSelectionIdentity,
  type SourceLexicalNamespaceIndex
} from "./sourceLexicalNamespaceIndex";
import type { DslDiagnostic, DslStatement } from "./dslTypes";
import type { ModuleRuntimeContext } from "./moduleRuntimeContext";
import { geometryArrayModuleOwnerIndexOf } from "./geometryArraySemanticAnalysis";
import { isModuleLookupVisibleWithinBody, resolveModuleLexicalPath } from "./moduleLexicalResolution";
import { bindingIdForStableStatementId, type BindingId } from "../scalars/bindingCatalog";
import { resolveReferencesAtSites, type SiteReferenceRequest } from "../scalars/bindingResolution";
import type { BindingAnalysis } from "../scalars/bindingAnalysis";
import type { ModuleParameterSlot, ModuleSemanticAnalysis } from "./moduleSemanticTypes";

export const readDslPublicLayerVisibilityTarget = (token: string) => {
  const authored = parseDslAuthoredGeometryOperandReference(token);
  const member = authored?.postfix?.length === 1 ? authored.postfix[0] : undefined;
  return authored && member?.kind === "member" && !member.optional ? { authored, member } : null;
};

export const resolveDslPublicLayerVisibilityTarget = (
  namespace: SourceLexicalNamespaceIndex,
  statementIndex: number,
  token: string,
  analysis: ModuleSemanticAnalysis,
  runtime?: ModuleRuntimeContext
) => {
  const target = readDslPublicLayerVisibilityTarget(token);
  if (!target) return null;
  const proof = resolveSourcePublicLayer(namespace, statementIndex, target.authored.path, target.member.name, analysis, runtime);
  return proof ? { ...target, proof } : null;
};

export type DslPublicLayerVisibilityConfiguration = {
  statementIndex: number;
  layerStatementId: string;
  definitionDocumentId?: string;
  instancePath: readonly string[];
  reference: string;
};

export type DslPublicLayerVisibilitySlot = Omit<DslPublicLayerVisibilityConfiguration, "statementIndex"> & {
  callerBindingId?: BindingId;
  callerParameter?: { key: string; name: string; sourceOffset?: number };
  callerParameterReadOnly?: true;
  definitionControl?: { key: string; name: string; sourceOffset: number };
};

export const listDslPublicLayerVisibilitySlots = (
  statements: readonly DslStatement[],
  namespace: SourceLexicalNamespaceIndex | undefined,
  analysis: ModuleSemanticAnalysis | undefined,
  runtime?: ModuleRuntimeContext
): DslPublicLayerVisibilitySlot[] => {
  if (!namespace || !analysis || (runtime && !runtime.valid)) return [];
  const visibleSlots = new Map<string, DslPublicLayerVisibilitySlot>();
  const rootExamples = statements.filter(statement => statement.kind === "example" && !statement.enclosing);
  for (const instance of analysis.instances) {
    if (!instance.callee || instance.callerModuleDefinitionStatementId !== null) continue;
    const groups: string[] = [];
    let scopeId = namespace.scopeIndex.scopeOfStatement.get(instance.statementIndex);
    let addressable = true;
    let exampleLocal = false;
    while (scopeId && scopeId !== namespace.scopeIndex.rootScopeId) {
      const scope = namespace.scopeIndex.scopes.get(scopeId);
      if (scope?.kind === "example" && scope.parentId === namespace.scopeIndex.rootScopeId &&
          rootExamples.length === 1 && scope.openingStatementIndex !== null &&
          statements[scope.openingStatementIndex] === rootExamples[0]) {
        exampleLocal = true;
        scopeId = scope.parentId;
        break;
      }
      if (!scope || scope.kind !== "group" || scope.openingStatementIndex === null) {
        addressable = false;
        break;
      }
      const owner = statements[scope.openingStatementIndex];
      if (owner?.kind !== "group" || !owner.name) {
        addressable = false;
        break;
      }
      groups.unshift(owner.name);
      scopeId = scope.parentId ?? undefined;
    }
    if (!addressable || !scopeId) continue;
    const segments = [...groups, instance.name];
    // An absolute path would start at the document root and might select a
    // different same-named instance. The existing resolver proves the
    // example-local path from the actual authored instance's own scope.
    const receiverPath = { absolute: !exampleLocal, segments };
    const definition = runtime ? runtime.definitionFor(instance.callee.definitionIdentity)
      : analysis.definitionsByStatementId.get(instance.callee.definitionStatementId);
    for (const slot of definition?.sourceExportEntries ?? []) {
      if (!slot.layerKeywordSpan) continue;
      const proof = resolveSourcePublicLayer(namespace, instance.statementIndex, receiverPath, slot.name, analysis, runtime);
      if (!proof || proof.instance !== instance || proof.slot !== slot) continue;
      const identity = sourcePublicLayerSelectionIdentity(proof.instancePath, proof.documentId, proof.declaration.statementId);
      // Several aliases can select the same underlying Layer. Use the first
      // published slot as a stable editable route, not a second Canvas row.
      if (visibleSlots.has(identity)) continue;
      visibleSlots.set(identity, {
        layerStatementId: proof.declaration.statementId,
        ...(proof.documentId ? { definitionDocumentId: proof.documentId } : {}),
        instancePath: proof.instancePath,
        reference: `${formatDslReferencePath(receiverPath)}.${slot.name}`
      });
    }
  }
  return [...visibleSlots.values()];
};

export const compileDslPublicLayerVisibility = (
  statements: readonly DslStatement[],
  namespace: SourceLexicalNamespaceIndex | undefined,
  analysis: ModuleSemanticAnalysis | undefined,
  runtime?: ModuleRuntimeContext
) => {
  const diagnostics: DslDiagnostic[] = [];
  const configurations: DslPublicLayerVisibilityConfiguration[] = [];
  const seen = new Set<string>();
  statements.forEach((statement, statementIndex) => {
    if (statement.kind !== "layerDeclaration" || statement.configuration?.kind !== "public" ||
        !statement.attrs.length) return;
    const target = namespace && analysis && resolveDslPublicLayerVisibilityTarget(
      namespace, statementIndex, statement.configuration.reference, analysis, runtime
    );
    const span = target ? statement.payloadSpans.layerMember : statement.nameSpan;
    const physicalSpan = target ? statement.payloadPhysicalSpans?.layerMember : statement.namePhysicalSpan;
    const report = (code: string, message: string) => {
      diagnostics.push({
        code, message, severity: "error", line: statement.line, column: (span?.start ?? 0) + 1,
        statementIndex, sourceRevision: statement.sourceRevision, exactSpanOnly: true,
        ...(span ? { logicalSpan: span } : {}),
        ...(physicalSpan ? { physicalSpan, navigationTarget: { kind: "sourceSpan", physicalSpan } as const } : {})
      });
    };
    if (!target) {
      report("layer-visibility-public-target-unresolved", "表示設定の公開レイヤーを解決できません。");
      return;
    }
    const { instancePath, documentId, declaration } = target.proof;
    const identity = sourcePublicLayerSelectionIdentity(instancePath, documentId, declaration.statementId);
    if (seen.has(identity)) {
      report("layer-visibility-duplicate", "同じ公開レイヤーの表示設定が重複しています。");
      return;
    }
    seen.add(identity);
    configurations.push({ statementIndex, layerStatementId: declaration.statementId,
      ...(documentId ? { definitionDocumentId: documentId } : {}), instancePath,
      reference: statement.configuration.reference });
  });
  return { diagnostics, configurations };
};


export type DslLayerVisibilityValue =
  | { kind: "literal"; value: boolean }
  | { kind: "binding"; bindingId: BindingId }
  | { kind: "moduleLocal"; definitionStatementId: string; statementId: string; bindingId: BindingId }
  | { kind: "moduleParameter"; slot: ModuleParameterSlot };

export type DslNamedLayerVisibilitySetting = { name: string; statementIndex: number; visibility: boolean };

/** Name settings are a root-only Canvas configuration. They are not lexical
 * declarations, public slots, or scalar binding requests. */
export const compileDslNamedLayerVisibilitySettings = (statements: readonly DslStatement[]) => {
  const byName = new Map<string, DslNamedLayerVisibilitySetting>();
  const seen = new Set<string>();
  const diagnostics: DslDiagnostic[] = [];
  statements.forEach((statement, statementIndex) => {
    if (statement.kind !== "layerDeclaration" || statement.configuration?.kind !== "name") return;
    const report = (code: string, message: string, value = false) => {
      const logicalSpan = value ? statement.payloadSpans.visible : statement.nameSpan;
      const physicalSpan = value ? statement.payloadPhysicalSpans?.visible : statement.namePhysicalSpan;
      diagnostics.push({
        code, message, severity: "error", line: statement.line, column: (logicalSpan?.start ?? 0) + 1,
        statementIndex, sourceRevision: statement.sourceRevision, exactSpanOnly: true,
        ...(logicalSpan ? { logicalSpan } : {}),
        ...(physicalSpan ? { physicalSpan, navigationTarget: { kind: "sourceSpan", physicalSpan } as const } : {})
      });
    };
    if (statement.enclosing !== null) {
      report("layer-name-setting-root-only", "layer all は文書ルートでのみ設定できます。");
      return;
    }
    if (seen.has(statement.name)) {
      byName.delete(statement.name);
      report("layer-name-setting-duplicate", `layer all ${statement.name} は一度だけ設定できます。`);
      return;
    }
    seen.add(statement.name);
    const attr = statement.attrs.find(candidate => candidate.key === "visible");
    if (!attr) return; // The parser already reported missing or malformed options.
    if (attr.value !== "true" && attr.value !== "false") {
      report("layer-name-setting-literal-only", "layer all の visible には true または false を指定してください。", true);
      return;
    }
    byName.set(statement.name, { name: statement.name, statementIndex, visibility: attr.value === "true" });
  });
  return { settings: [...byName.values()], diagnostics };
};

export const compileDslLayerVisibilityValues = (
  statements: readonly DslStatement[],
  namespace: SourceLexicalNamespaceIndex | undefined,
  ids: ReadonlyMap<number, string> | undefined,
  modules: ModuleSemanticAnalysis | undefined,
  bindings: BindingAnalysis | undefined
) => {
  const values = new Map<number, DslLayerVisibilityValue>();
  const diagnostics: DslDiagnostic[] = [];
  const requests: SiteReferenceRequest[] = [];
  const report = (statementIndex: number) => {
    const statement = statements[statementIndex]!;
    const span = statement.payloadSpans.visible;
    const physicalSpan = statement.payloadPhysicalSpans?.visible;
    diagnostics.push({
      code: "layer-visibility-value-not-boolean", message: "visible には boolean リテラルか boolean の参照を指定してください。",
      severity: "error", line: statement.line, column: (span?.start ?? 0) + 1,
      statementIndex, sourceRevision: statement.sourceRevision, exactSpanOnly: true,
      ...(span ? { logicalSpan: span } : {}),
      ...(physicalSpan ? { physicalSpan, navigationTarget: { kind: "sourceSpan", physicalSpan } as const } : {})
    });
  };

  statements.forEach((statement, statementIndex) => {
    if (statement.kind !== "layerDeclaration" || statement.configuration?.kind === "invalid" ||
        statement.configuration?.kind === "name") return;
    const attribute = statement.attrs.find(candidate => candidate.key === "visible");
    if (!attribute) return;
    if (attribute.value === "true" || attribute.value === "false") {
      values.set(statementIndex, { kind: "literal", value: attribute.value === "true" });
      return;
    }
    const parsed = parseDslSourceReference(attribute.value);
    if (parsed.kind !== "valid" || parsed.reference.property || parsed.reference.occurrenceIndex !== null ||
        !namespace || !ids) {
      report(statementIndex);
      return;
    }
    const ownerIndex = geometryArrayModuleOwnerIndexOf(statements, statementIndex);
    if (ownerIndex !== null) {
      const id = ids.get(ownerIndex);
      const owner = id !== undefined ? modules?.definitionsByStatementId.get(id) : undefined;
      if (!owner) {
        report(statementIndex);
        return;
      }
      const lookup = resolveModuleLexicalPath({
        sourceNamespace: namespace,
        stableStatementIdByIndex: ids,
        parameterOverlays: [{
          bodyScopeId: owner.bodyScopeId,
          value: owner,
          parameters: owner.parameters.map((parameter, index) => ({ index, name: parameter.name, value: parameter }))
        }]
      }, statementIndex, parsed.reference.path);
      if (lookup.kind === "parameter" && lookup.parameter.value.valueType?.kind === "boolean" &&
          !lookup.parameter.value.optional) {
        const { definitionStatementId, definitionIdentity, parameterIndex } = lookup.parameter.value;
        values.set(statementIndex, { kind: "moduleParameter",
          slot: { definitionStatementId, parameterIndex, ...(definitionIdentity ? { definitionIdentity } : {}) } });
      } else if (lookup.kind === "resolved" && lookup.declaration.kind === "typedDeclaration" &&
          lookup.declaration.statement.kind === "typedDeclaration" &&
          lookup.declaration.statement.valueType?.kind === "boolean" &&
          isModuleLookupVisibleWithinBody(namespace, lookup, owner.bodyScopeId)) {
        const statementId = lookup.declaration.statementId;
        values.set(statementIndex, { kind: "moduleLocal", definitionStatementId: owner.statementId,
          statementId, bindingId: bindingIdForStableStatementId(statementId) });
      } else {
        report(statementIndex);
      }
      return;
    }
    const scopeId = bindings?.catalog.scopeIndex.scopeOfStatement.get(statementIndex);
    if (scopeId === undefined) {
      report(statementIndex);
      return;
    }
    requests.push({ key: String(statementIndex), name: parsed.reference.pathText, site: { scopeId, statementIndex } });
  });
  if (bindings && requests.length) {
    const resolutions = resolveReferencesAtSites(bindings.catalog, requests);
    for (const { key, site } of requests) {
      const resolution = resolutions.get(key);
      if (resolution?.kind === "resolved" && resolution.binding.declaredType?.kind === "boolean") {
        values.set(site.statementIndex, { kind: "binding", bindingId: resolution.binding.id });
      } else {
        report(site.statementIndex);
      }
    }
  }
  return { values, diagnostics };
};

export const findDslLayerBooleanControl = (
  statements: readonly DslStatement[], analysis: BindingAnalysis | undefined, initialId: BindingId
) => {
  if (!analysis) return null;
  const visited = new Set<BindingId>();
  let id = initialId;
  while (!visited.has(id)) {
    visited.add(id);
    const binding = analysis.catalog.bindingsById.get(id);
    const statement = binding && statements[binding.statementIndex];
    if (!binding || binding.resolutionMode === "preResolvedOnly" || binding.declaredType?.kind !== "boolean" ||
        statement?.kind !== "typedDeclaration" || statement.valueType?.kind !== "boolean" ||
        analysis.entriesById.get(id)?.status.kind !== "valid") return null;
    if (statement.initializer === "true" || statement.initializer === "false") return { binding, statement };
    const reference = parseDslSourceReference(statement.initializer);
    if (reference.kind !== "valid" || reference.reference.property || reference.reference.occurrenceIndex !== null) return null;
    const initializerSpan = statement.payloadSpans.initializer;
    const edges = analysis.graph.edgesByFromBindingId.get(id) ?? [];
    if (!initializerSpan || edges.length !== 1 || edges[0]?.reference.resolution.kind !== "resolved" ||
        edges[0].reference.span?.start !== initializerSpan.start ||
        edges[0].reference.span?.end !== initializerSpan.end) return null;
    id = edges[0].toBindingId;
  }
  return null;
};

/** Follow only checked Module-local scalar references. The stored authored
 * value still names the operand used for navigation and evaluation. */
export const moduleLayerVisibilityControl = (
  value: DslLayerVisibilityValue,
  analysis: ModuleSemanticAnalysis | undefined
): DslLayerVisibilityValue | null => {
  if (value.kind !== "moduleLocal") return value;
  const definition = analysis?.definitionsByStatementId.get(value.definitionStatementId);
  if (!definition) return null;
  let id = value.statementId;
  const seen = new Set<string>();
  while (!seen.has(id)) {
    seen.add(id);
    const local = definition.localScalars.find(candidate => candidate.statementId === id);
    if (local?.type?.kind !== "boolean" || local.initializer?.type?.kind !== "boolean") return null;
    const initializer = local.initializer;
    if (initializer.ast.kind !== "reference") {
      return { ...value, statementId: id, bindingId: bindingIdForStableStatementId(id) };
    }
    if (initializer.references.length !== 1) return null;
    const ref = initializer.references[0];
    if (ref?.resolution !== "resolved" || !ref.target) return null;
    if (ref.target.kind === "parameter") {
      const slot = ref.target;
      if (slot.definitionStatementId !== definition.statementId ||
          definition.parameters[slot.parameterIndex]?.valueType?.kind !== "boolean" ||
          definition.parameters[slot.parameterIndex]?.optional) return null;
      return { kind: "moduleParameter", slot };
    }
    if (ref.target.kind !== "moduleLocal" || ref.target.carryBindingId !== undefined) return null;
    id = ref.target.statementId;
  }
  return null;
};

export class DslLayerVisibilityRegenerationError extends Error {}

/** The model alone cannot reconstruct authored Boolean or public overrides. */
export const assertDslLayerVisibilityRegenerable = (document: Pick<
  import("./dslDocument").DslDocumentData,
  "sourceLayerVisibilityValues" | "sourcePublicLayerVisibilityConfigurations" |
  "sourceDefaultLayerVisibilityLiteral" | "sourceLayerDeclarations"
>) => {
  const representable = (document.sourceDefaultLayerVisibilityLiteral === undefined ? 0 : 1) +
    (document.sourceLayerDeclarations ?? []).filter(layer => layer.visibilityLiteral !== undefined &&
      (layer.scopeKind === "root" || (layer.scopeKind === "group" && layer.groupElementId !== undefined))).length;
  if (document.sourcePublicLayerVisibilityConfigurations?.length ||
      (document.sourceLayerVisibilityValues?.size ?? 0) > representable) {
    throw new DslLayerVisibilityRegenerationError("SourceのLayer表示設定をモデルから安全に再生成できません。");
  }
};
