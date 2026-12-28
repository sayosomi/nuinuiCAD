import { changesSewingLayerFilter } from "../dsl/sewingSourceEdit";
import { findPanelField, panelMemberId } from "../dsl/sewingLanguage";
import { isAuthoredDslName } from "../dsl/dslTokens";
import { directValueParameterForExport } from "../dsl/moduleDirectParameterExport";
import { issueQualifiedRenameReceipt } from "./qualifiedRenameReceipt";
import { compiledSourceIsExact, createRenameSemanticOccurrenceIndex, moduleCallImportAliasReferences, qualifiedRecordImportReferences } from "./graphAliasOccurrences";
import { planLexicalCaptureRename, planLexicalCaptureRenameWithWitnesses } from "./lexicalCaptureRename";
import { lexicalDeclarationOccurrence } from "./semanticRenameOccurrenceProof";
import { exactRenameEditsMatchSource } from "./typedRenameSplice";
import type { DslStatement } from "../dsl/dslTypes";
import { createModuleSemanticRangeIndex, moduleExportShorthandSlotAt, moduleShorthandParameterTargetAt, publicSlotTarget } from "../dsl/moduleSemanticEditor";
import { recordFieldGraphAuthority } from "./multiDocumentRecordFieldAuthority";
import { documentRecordTypeIdentity, readableRecordFields } from "../dsl/recordSemanticAnalysis";
import { compileDslDocument, type CompiledDslDocument } from "../dsl/dslDocument";
import {
  createDslSemanticOccurrenceIndex,
  dslSemanticIdentityKey,
  type DslSemanticIdentity,
  type DslSemanticOccurrenceIndex
} from "../dsl/dslSemanticOccurrenceIndex";
import { conditionalPointExportValueId, moduleSemanticIdentityKey, type ModuleDefinitionSemantic, type ModuleSourceExportEntry, type ResolvedModuleExport, type ResolvedModuleParameter } from "../dsl/moduleSemanticTypes";
import type { ModuleSemanticTarget } from "../dsl/moduleSemanticEditor";
import {
  analyzeModuleSemanticRename, analyzeRecordSemanticRename, recordSemanticStableFingerprint,
  moduleSemanticStableFingerprint,
  shorthandRenameReplacement,
  type ModuleRenameAnalysis, type RecordRenameAnalysis
} from "./moduleSemanticRenameAnalysis";
import {
  analyzeMultiDocumentModuleSemantics,
  moduleDeclarationContributor,
  type MultiDocumentModuleSemanticAnalysis
} from "./multiDocumentModuleSemantics";
import {
  buildMultiDocumentSemanticOccurrenceIndex,
  projectDslSemanticDocumentView,
  reExportReferenceOccurrencesForNode,
  type DslSemanticIdentityResolver,
  type MultiDocumentRenameDocumentProof,
  type MultiDocumentRenameEdit,
  type MultiDocumentRenameUniverse,
  type MultiDocumentSemanticDocumentView,
  type MultiDocumentSemanticOccurrence
} from "./multiDocumentLanguageQueries";
import {
  analyzeMultiDocumentSource,
  createGraphExternalNamespaceResolver,
  resolvedFileRootImportEdge,
  type MultiDocumentGraphNode,
  type MultiDocumentImportEdge,
  type MultiDocumentImportGraph
} from "./multiDocumentImportGraph";
import {
  buildMultiDocumentPublicApiCatalog,
  resolveMultiDocumentPublicApiMember,
  type MultiDocumentPublicApiCatalog
} from "./multiDocumentPublicApi";
import { compileSourceSemanticRenameCandidate, directConstRelocationCandidateIds } from "./sourceSemanticRenameCandidate";
import { directConstEditsExactlyCover, type DirectConstRelocation } from "./typedRenameSplice";
import { bindDocumentRecordSemantics } from "./multiDocumentRecordSemantics";
import { createModuleRuntimeContext } from "../dsl/moduleRuntimeContext";
import {
  sourceIdentityOf,
  sameDocumentSourceIdentity as sameSourceIdentity,
  sameDocumentSourceSnapshot as sameSourceSnapshot,
  savedSourceFingerprintFromHost,
  qualifySemanticIdentity,
  type DocumentId,
  type DocumentQualifiedSemanticIdentity,
  type MultiDocumentSourceSnapshot,
  type RootCurrentSourceSnapshot
} from "./multiDocumentPrimitives";

const sameIdentity = (
  left: DocumentQualifiedSemanticIdentity<string>,
  right: DocumentQualifiedSemanticIdentity<string>
) => left.documentId === right.documentId && left.localIdentity === right.localIdentity;

const moduleIdentityForDefinition = (
  definition: ModuleDefinitionSemantic,
  compiled: CompiledDslDocument
): DocumentQualifiedSemanticIdentity<string> | null => {
  const identity = definition.identity;
  if (!identity || identity.documentId !== definition.documentId || identity.localIdentity !== definition.statementId) return null;
  const context = compiled.moduleRuntimeContext;
  if (context && context.definitionFor(identity) !== definition) return null;
  return identity;
};

const candidateIdentityForCallee = (
  compiled: CompiledDslDocument,
  callee: NonNullable<NonNullable<CompiledDslDocument["moduleSemanticAnalysis"]>["instances"][number]["callee"]>
): DocumentQualifiedSemanticIdentity<string> | null => {
  const identity = callee.definitionIdentity;
  const definition = callee.definition;
  if (!identity || !definition || !definition.identity || identity.localIdentity !== definition.statementId || identity.documentId !== definition.documentId) return null;
  if (moduleSemanticIdentityKey(identity) !== moduleSemanticIdentityKey(definition.identity)) return null;
  const context = compiled.moduleRuntimeContext;
  if (context && context.definitionFor(identity) !== definition) return null;
  return identity;
};

const resolvedModuleIdentity = (
  compiled: CompiledDslDocument,
  target: ModuleSemanticTarget
): DocumentQualifiedSemanticIdentity<string> | null => {
  if (target.kind !== "moduleDefinition") return null;
  const analysis = compiled.moduleSemanticAnalysis;
  if (!analysis || compiled.diagnostics.some((diagnostic) => diagnostic.severity === "error") ||
      analysis.diagnostics.some((diagnostic) => diagnostic.severity === "error") ||
      (compiled.moduleRuntimeContext && !compiled.moduleRuntimeContext.valid)) return null;

  if (target.documentId) {
    const qualified = qualifySemanticIdentity(target.documentId, target.statementId);
    const definition = compiled.moduleRuntimeContext?.definitionFor(qualified);
    if (definition?.identity && sameIdentity(definition.identity, qualified)) return definition.identity;
    if (target.documentId !== analysis.documentId) return null;
    const local = analysis.definitionsByStatementId.get(target.statementId);
    return local ? moduleIdentityForDefinition(local, compiled) : null;
  }

  const candidates = new Map<string, DocumentQualifiedSemanticIdentity<string>>();
  let inconsistent = false;
  const localDefinition = analysis.definitionsByStatementId.get(target.statementId);
  if (localDefinition) {
    const identity = moduleIdentityForDefinition(localDefinition, compiled);
    if (identity) candidates.set(moduleSemanticIdentityKey(identity), identity);
    else inconsistent = true;
  }

  for (const instance of analysis.instances) {
    if (instance.calleeResolution !== "resolved" || instance.callee?.definitionStatementId !== target.statementId) continue;
    const callee = instance.callee;
    const calleeIdentity = callee?.definitionIdentity;
    const identity = calleeIdentity && calleeIdentity.documentId === analysis.documentId && localDefinition?.identity
      ? sameIdentity(calleeIdentity, localDefinition.identity) ? localDefinition.identity : null
      : callee ? candidateIdentityForCallee(compiled, callee) : null;
    if (!identity) {
      inconsistent = true;
      continue;
    }
    candidates.set(moduleSemanticIdentityKey(identity), identity);
  }

  if (inconsistent || candidates.size !== 1) return null;
  return [...candidates.values()][0] ?? null;
};

/**
 * Projects the existing single-document Module target into the exact
 * document-qualified definition identity already produced by graph-backed
 * Module semantics. Every other DSL family keeps the normal caller-provided
 * projection; unresolved or contradictory Module ownership is omitted.
 */
export const createMultiDocumentModuleIdentityResolver = (
  compiled: CompiledDslDocument
): DslSemanticIdentityResolver => {
  const documentId = compiled.moduleSemanticAnalysis?.documentId ?? compiled.sourceSemanticAnalysis?.documentId;
  const defaultIdentity = (identity: DslSemanticIdentity) => documentId
    ? qualifySemanticIdentity(documentId, dslSemanticIdentityKey(identity))
    : null;
  const graph = compiled.moduleRuntimeContext?.graph;
  const recordFields=recordFieldGraphAuthority(compiled);
  return (identity: DslSemanticIdentity) => {
    if (identity.kind === "source" && graph && documentId) {
      const owner = identity.documentId ?? documentId;
      const node = graph.nodes.get(owner);
      if (!node?.valid) return null;
      // Import names and file-level fabrics already have a graph declaration.
      const id = identity.statementId;
      if (node.artifact.imports.some(item => item.identity.localIdentity === id) ||
          node.artifact.declarations.some(item => item.family === "fabric" && item.identity.localIdentity === id))
        return qualifySemanticIdentity(owner, id);
      if (identity.documentId) return qualifySemanticIdentity(owner, dslSemanticIdentityKey({ kind: "source", statementId: id }));
    }
    if(identity.kind==="recordField"){
      const target=recordFields.identityFor(identity.field);
      if(target)return target;
      // Unproven nominal graph identities must not silently become a
      // consumer-local owner.
      if(compiled.moduleRuntimeContext)return null;
    }
    // The graph declaration uses the authored statement ID, not the nominal type ID.
    if (identity.kind === "recordType" && documentId) {
      const graph = compiled.moduleRuntimeContext?.graph;
      const records = compiled.sourceLexicalNamespace?.recordSemanticAnalysis;
      const definition = records?.definitionsByStatementId.get(identity.statementId);
      if (graph?.rootDocumentId === documentId && graph.rootSource.kind === "root-current" &&
          compiledSourceIsExact(graph.rootSource, compiled) && definition &&
          records?.definitionsByStatementIndex.get(definition.statementIndex) === definition) {
        const statement = compiled.statements[definition.statementIndex];
        const rawId = compiled.statementMap?.statementIdByStatementIndex?.get(definition.statementIndex);
        const root = graph.nodes.get(documentId)?.artifact;
        if (statement?.kind === "recordDefinition" && !statement.exported && !statement.enclosing &&
            rawId !== undefined && root?.statementIdByStatementIndex.get(definition.statementIndex) === rawId &&
            definition.statementId === documentRecordTypeIdentity(documentId, rawId)) {
          return qualifySemanticIdentity(documentId, rawId);
        }
      }
    }
    if (identity.kind === "module" && identity.target.kind === "moduleParameter" && identity.target.documentId !== undefined) {
      const { documentId: owner, slot } = identity.target;
      const context = compiled.moduleRuntimeContext;
      if (!context?.valid || !slot.definitionIdentity || slot.definitionIdentity.documentId !== owner ||
          slot.definitionIdentity.localIdentity !== slot.definitionStatementId ||
          context.definitionFor(slot.definitionIdentity)?.parameters[slot.parameterIndex]?.parameterIndex !== slot.parameterIndex) return null;
      // Remove only the occurrence-side foreign qualifier; the declaring
      // document itself qualifies the same local slot identity.
      return publicModuleParameterIdentity(owner, slot.definitionStatementId, slot.parameterIndex);
    }
    if (identity.kind === "module" && identity.target.kind === "moduleExportSlot") {
      const { documentId: declaringDocument, ...target } = identity.target;
      return declaringDocument ? qualifySemanticIdentity(declaringDocument, dslSemanticIdentityKey({
        kind: "module", target
      })) : defaultIdentity(identity);
    }
    if (identity.kind === "module" && identity.target.kind === "moduleSource" && identity.target.documentId !== undefined) {
      return publicGeometryMemberIdentity(identity.target.documentId, identity.target.statementId);
    }
    if (identity.kind !== "module" || identity.target.kind !== "moduleDefinition") return defaultIdentity(identity);
    return resolvedModuleIdentity(compiled, identity.target);
  };
};

const publicModuleParameterIdentity = (documentId: DocumentId, definitionStatementId: string, parameterIndex: number) =>
  qualifySemanticIdentity(documentId, dslSemanticIdentityKey({ kind: "module", target: {
    kind: "moduleParameter", slot: { definitionStatementId, parameterIndex }
  } }));

const publicGeometryMemberIdentity = (documentId: DocumentId, statementId: string) =>
  qualifySemanticIdentity(documentId, dslSemanticIdentityKey({ kind: "module", target: { kind: "moduleSource", statementId } }));

const publicExportSlotIdentity = (documentId: DocumentId, definition: ModuleDefinitionSemantic, slot: ModuleSourceExportEntry) =>
  qualifySemanticIdentity(documentId, dslSemanticIdentityKey({
    kind: "module", target: publicSlotTarget(slot, definition.statementId)
  }));

const exactPublicExportSlotRange = (
  artifact: MultiDocumentGraphNode<unknown>["artifact"],
  definition: ModuleDefinitionSemantic,
  slot: ModuleSourceExportEntry
) => {
  const block = artifact.parsed.statements[slot.blockStatementIndex];
  if (block?.kind !== "moduleExportBlock" || block.enclosing?.statementIndex !== definition.statementIndex ||
      artifact.statementIdByStatementIndex.get(slot.blockStatementIndex) !== slot.blockStatementId ||
      definition.sourceExportEntries?.[slot.entryIndex] !== slot) return null;
  const authored = block.entries[slot.entryIndex];
  const spans = authored?.namePhysicalSpan?.segments;
  if (authored?.name !== slot.name || spans?.length !== 1) return null;
  const range = spans[0]!;
  return artifact.source.normalizedSource.slice(range.from, range.to) === slot.name ? range : null;
};

const conditionalPointSlotMatches = (
  entry: ResolvedModuleExport, slot: ModuleSourceExportEntry,
  ids: ReadonlyMap<number, string> | undefined, statements: readonly DslStatement[]
): boolean => {
  const receipt = slot.conditionalPoint;
  if (!receipt || !slot.optionalMarkerSpan || entry.kind !== "geometry" || entry.category !== null ||
      entry.interfaceType !== "point" || entry.declaredValueType?.kind !== "optional" ||
      entry.declaredValueType.valueType.kind !== "point" ||
      entry.exportedStatementId !== conditionalPointExportValueId(slot) ||
      entry.exportedStatementIndex !== slot.blockStatementIndex ||
      entry.backingTarget?.kind !== "geometryValue" || entry.backingTarget.statementId !== entry.exportedStatementId ||
      slot.declarationStatementIds.length < 2 || ids?.get(slot.targetStatementIndex) !== slot.targetStatementId ||
      slot.declarationStatementIds.at(-1) !== slot.targetStatementId ||
      ids?.get(receipt.guardStatementIndex) !== receipt.guardStatementId) return false;
  const point = statements[slot.targetStatementIndex];
  const guard = statements[receipt.guardStatementIndex];
  if (point?.kind !== "element" || point.category !== "point" ||
      guard?.kind !== "element" || guard.type !== "conditionalGroup") return false;
  // The slot proof retains the complete authored path; pure namespaces
  // never have runtime Group rows. Walk exactly that path back to its guard.
  let enclosing=point.enclosing;
  for(let i=slot.declarationStatementIds.length-2;i>=0;i--){
    if(!enclosing||enclosing.branch!=="then")return false;
    const ancestor=statements[enclosing.statementIndex];
    if(ancestor?.kind!=="namespace"||ids.get(enclosing.statementIndex)!==slot.declarationStatementIds[i])return false;
    enclosing=ancestor.enclosing;
  }
  return enclosing?.statementIndex===receipt.guardStatementIndex&&enclosing.branch===receipt.branch;
};

/** The published parameter declaration and rename proof must agree on the
 * exact authored slot, not infer it from the spelling or from exported values. */
const exactPublicParameterMember = (
  source: MultiDocumentSourceSnapshot,
  definition: ModuleDefinitionSemantic,
  parameter: ResolvedModuleParameter,
  declaration: DslStatement | undefined
) => {
  if (declaration?.kind !== "moduleDefinition" || !definition.identity ||
      definition.identity.documentId !== source.documentId || definition.identity.localIdentity !== definition.statementId ||
      parameter.definitionStatementId !== definition.statementId ||
      (parameter.definitionIdentity && !sameIdentity(parameter.definitionIdentity, definition.identity)) ||
      definition.parameters[parameter.parameterIndex] !== parameter) return null;
  const parsed = declaration.parameters[parameter.parameterIndex];
  const spans = parsed?.namePhysicalSpan?.segments;
  if (parsed?.name !== parameter.name || spans?.length !== 1 || !parsed.namePhysicalSpan) return null;
  const range = spans[0]!;
  if (parsed.namePhysicalSpan.sourceRevision !== (source.kind === "root-current" ? source.sourceRevision : 0) ||
      source.normalizedSource.slice(range.from, range.to) !== parameter.name) return null;
  return {
    identity: publicModuleParameterIdentity(source.documentId, definition.statementId, parameter.parameterIndex), range,
    parameter,
    sourceSlot: { name: parameter.name, targetStatementId: definition.statementId },
    target: { kind: "moduleParameter" as const, slot: {
      definitionStatementId: definition.statementId, parameterIndex: parameter.parameterIndex
    } }
  };
};

const publicModuleMemberDeclarations = (
  compiled: CompiledDslDocument,
  source: MultiDocumentSourceSnapshot
): NonNullable<MultiDocumentSemanticDocumentView["publicMemberDeclarations"]> => {
  const context = compiled.moduleRuntimeContext;
  const analysis = context?.analysis;
  if (!context?.valid || !analysis?.valid || analysis.graph !== context.graph ||
      !sameSourceSnapshot(source, context.graph.rootSource) || !compiledSourceIsExact(source, compiled)) return [];
  const result: NonNullable<MultiDocumentSemanticDocumentView["publicMemberDeclarations"]>[number][] = [];
  for (const [documentId, node] of context.graph.nodes) {
    const defining = analysis.analysesByDocument.get(documentId);
    const owner = node.artifact.source;
    if (!node.valid || !defining?.source || !sameSourceIdentity(defining.source, sourceIdentityOf(owner))) continue;
    for (const apiEntry of node.publicApi.publicEntriesByName.values()) {
      if (apiEntry.family !== "module" || apiEntry.identity.documentId !== documentId) continue;
      const definition = defining.definitionsByStatementId.get(apiEntry.identity.localIdentity);
      if (!definition?.identity || !sameIdentity(definition.identity, apiEntry.identity) ||
          node.artifact.statementIdByStatementIndex.get(definition.statementIndex) !== definition.statementId) continue;
      const declaration = node.artifact.parsed.statements[definition.statementIndex];
      if (declaration?.kind === "moduleDefinition") {
        for (const parameter of definition.parameters) {
          const member = exactPublicParameterMember(owner, definition, parameter, declaration);
          if (member) result.push({ source: owner, identity: member.identity, range: member.range, sourceSlot: member.sourceSlot });
        }
      }
      for (const slot of definition.sourceExportEntries ?? []) {
        const target = node.artifact.parsed.statements[slot.targetStatementIndex];
        const panel = !slot.layerKeywordSpan && target?.kind === "sewing" && target.operation === "panel" ? target : undefined;
        if ((!panel && (!slot.layerKeywordSpan || target?.kind !== "layerDeclaration")) ||
            node.artifact.statementIdByStatementIndex.get(slot.targetStatementIndex) !== slot.targetStatementId) continue;
        const range = exactPublicExportSlotRange(node.artifact, definition, slot);
        if (range && panel) panel.members.forEach((field, ordinal) => {
          const span = field.namePhysicalSpan;
          if (!span || span.segments.length !== 1 || span.sourceRevision !== panel.sourceRevision) return;
          const physical = span.segments[0]!;
          if (owner.normalizedSource.slice(physical.from, physical.to) !== field.name) return;
          const statementId = panelMemberId(slot.targetStatementId, ordinal);
          result.push({ source: owner, range: physical,
            identity: qualifySemanticIdentity(documentId, dslSemanticIdentityKey({ kind: "source", statementId })),
            sourceSlot: { name: field.name, targetStatementId: slot.targetStatementId }
          });
        });
        if (range) result.push({
          source: owner, identity: publicExportSlotIdentity(documentId, definition, slot), range,
          sourceSlot: { name: slot.name, targetStatementId: slot.targetStatementId }
        });
      }
      for (const entry of definition.exports) {
        if (!entry.exportedIdentity || entry.exportedIdentity.documentId !== documentId ||
            entry.exportedIdentity.localIdentity !== entry.exportedStatementId ||
            entry.ownerModuleDefinitionStatementId !== definition.statementId) continue;
        const direct=entry.sourceSlot?.directParameter&&
          directValueParameterForExport(definition,entry,entry.sourceSlot)&&
          node.artifact.statementIdByStatementIndex.get(entry.sourceSlot.targetStatementIndex)===entry.sourceSlot.targetStatementId
          ?entry.sourceSlot:undefined;
        const operandSlot = direct??(entry.kind === "geometry" && entry.backingTarget && entry.sourceSlot &&
          (entry.sourceSlot.geometryOperand || conditionalPointSlotMatches(entry, entry.sourceSlot,
            node.artifact.statementIdByStatementIndex, node.artifact.parsed.statements))
          ? entry.sourceSlot : undefined);
        if (operandSlot) {
          const range = exactPublicExportSlotRange(node.artifact, definition, operandSlot);
          if (range && operandSlot.name === entry.name && operandSlot.blockStatementIndex === entry.exportedStatementIndex) result.push({
            source: owner, identity: publicExportSlotIdentity(documentId, definition, operandSlot), range,
            sourceSlot: { name: operandSlot.name, targetStatementId: operandSlot.targetStatementId }
          });
          continue;
        }
        if (node.artifact.statementIdByStatementIndex.get(entry.exportedStatementIndex) !== entry.exportedStatementId) continue;
        if (entry.sourceSlot) {
          const slot = entry.sourceSlot;
          if (slot.targetStatementId !== entry.exportedStatementId ||
              slot.targetStatementIndex !== entry.exportedStatementIndex || slot.name !== entry.name) continue;
          const range = exactPublicExportSlotRange(node.artifact, definition, slot);
          if (range) result.push({
            source: owner, identity: publicExportSlotIdentity(documentId, definition, slot), range,
            sourceSlot: { name: slot.name, targetStatementId: slot.targetStatementId }
          });
          continue;
        }
        if (entry.kind !== "geometry") continue;
        const declaration = node.artifact.parsed.statements[entry.exportedStatementIndex];
        if (!declaration || (declaration.kind !== "element" && declaration.kind !== "typedDeclaration") ||
            !declaration.exported || declaration.name !== entry.name ||
            declaration.enclosing?.statementIndex !== definition.statementIndex) continue;
        const spans = declaration.namePhysicalSpan?.segments;
        if (spans?.length !== 1) continue;
        const range = spans[0]!;
        if (owner.normalizedSource.slice(range.from, range.to) !== entry.name) continue;
        result.push({ source: owner, identity: publicGeometryMemberIdentity(documentId, entry.exportedStatementId), range });
      }
    }
  }
  return result;
};

/** Build an exact Module-aware semantic document view for generic queries. */
export const projectMultiDocumentModuleSemanticDocumentView = (input: {
  source: MultiDocumentSourceSnapshot;
  compiled: CompiledDslDocument;
  occurrenceIndex?: DslSemanticOccurrenceIndex;
  valid?: boolean;
}): MultiDocumentSemanticDocumentView => {
  const occurrenceIndex = input.occurrenceIndex ?? createDslSemanticOccurrenceIndex(input.compiled);
  const view = projectDslSemanticDocumentView({
    ...input,
    occurrenceIndex,
    identityFor: createMultiDocumentModuleIdentityResolver(input.compiled)
  });
  const records = qualifiedRecordImportReferences(input.compiled, input.source, occurrenceIndex);
  return {
    ...view,
    occurrences: [
      ...view.occurrences.filter(occurrence => !records.replaced.has(
        `${occurrence.range.from}:${occurrence.range.to}:${occurrence.identity.localIdentity}`)),
      ...moduleCallImportAliasReferences(input.compiled, input.source),
      ...records.references
    ],
    publicMemberDeclarations: [...publicModuleMemberDeclarations(input.compiled, input.source),
      ...recordFieldGraphAuthority(input.compiled).publicDeclarations()]
  };
};

/** A private layer can still be selected by name in another file's
 * artwork. Only libraries that expose Modules need reverse discovery. */
export const sewingLayerImporterCheck = (
  compiled: CompiledDslDocument, identity: DocumentQualifiedSemanticIdentity<string>, newName: string
) => {
  const layers = compiled.sourceLexicalNamespace?.layerDeclarations;
  if (!layers?.length || !compiled.statements.some(s => s.kind === "moduleDefinition" && s.exported)) return;
  const layer = layers.find(d => dslSemanticIdentityKey({ kind: "source", statementId: d.statementId }) === identity.localIdentity);
  if (!layer) return;
  return (graph: MultiDocumentImportGraph<unknown>) => {
    if (!graph.nodes.has(identity.documentId)) return true;
    const root = graph.nodes.get(graph.rootDocumentId);
    return !!root && !changesSewingLayerFilter(root.artifact.parsed.statements, layer.name, newName.trim());
  };
};

/** Explicit F2 proof. Compare candidate owners at the exact transformed ranges,
 * using the same saved dependencies and the canonical occurrence projection. */
export const proveGraphImportAliasCandidate = (input: {
  compiled: CompiledDslDocument;
  statementId: string;
  name: string;
  candidateSource: string;
  edits: readonly MultiDocumentRenameEdit[];
}): boolean => {
  const graph = input.compiled.moduleRuntimeContext?.graph;
  if (!graph?.valid || !aliasRootIsExact(graph, input.compiled)) return false;
  const root = graph.nodes.get(graph.rootDocumentId);
  const directive = root?.artifact.imports.find(item => item.identity.localIdentity === input.statementId);
  if (!root || !directive) return false;
  const checked = compileSourceSemanticRenameCandidate(input.candidateSource, input.compiled, {
    statementId: input.statementId, name: input.name
  });
  const candidateGraph = checked?.moduleRuntimeContext?.graph;
  if (!checked || !candidateGraph?.valid || !aliasRootIsExact(candidateGraph, checked)) return false;
  const candidateRoot = candidateGraph.nodes.get(candidateGraph.rootDocumentId);
  if (!candidateRoot || candidateRoot.publicApi.publicEntriesByName.size !== root.publicApi.publicEntriesByName.size ||
      [...root.publicApi.publicEntriesByName].some(([name, entry]) => {
        const current = candidateRoot.publicApi.publicEntriesByName.get(name);
        return !current || !sameIdentity(current.identity, entry.identity);
      })) return false;
  const refs = (value: CompiledDslDocument, owner: MultiDocumentImportGraph<unknown>) => {
    const index = buildMultiDocumentSemanticOccurrenceIndex({
      graph: owner, documentViews: [projectMultiDocumentModuleSemanticDocumentView({ source: owner.rootSource, compiled: value })]
    });
    return index.valid ? index.occurrences.filter(item => item.location.source.documentId === owner.rootDocumentId) : null;
  };
  const original = refs(input.compiled, graph);
  const candidate = refs(checked, candidateGraph);
  if (!original || !candidate) return false;
  const edits = [...input.edits].sort((left, right) => left.from - right.from);
  if(!exactRenameEditsMatchSource(graph.rootSource.normalizedSource,edits)||
    edits.reduceRight((text,edit)=>text.slice(0,edit.from)+edit.newText+text.slice(edit.to),graph.rootSource.normalizedSource)!==input.candidateSource)return false;
  const changeAfter: number[] = [0];
  for (const edit of edits) changeAfter.push(changeAfter.at(-1)! + edit.newText.length - (edit.to - edit.from));
  const mapOffset = (offset: number) => {
    let lo = 0;
    let hi = edits.length;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (edits[mid]!.to <= offset) lo = mid + 1;
      else hi = mid;
    }
    return offset + changeAfter[lo]!;
  };
  const identityKey = (item: MultiDocumentSemanticOccurrence, from: number, to: number) =>
    JSON.stringify([item.kind, item.identity.documentId, item.identity.localIdentity, from, to]);
  const actual = new Set(candidate.map(occurrence => identityKey(occurrence, occurrence.location.range.from, occurrence.location.range.to)));
  const expected = new Set(original.map(occurrence => identityKey(occurrence,
    mapOffset(occurrence.location.range.from), mapOffset(occurrence.location.range.to))));
  if(actual.size===expected.size&&[...expected].every(key=>actual.has(key)))return true;

  // Qualified edits can introduce namespace tokens or split a shorthand.
  // Re-derive the exact edit from the common lexical proof, then compare
  // graph owners independently. The graph-only remainder must be unchanged.
  const qualified=planLexicalCaptureRename(input.compiled,{kind:"source",statementId:input.statementId},directive.alias,input.name);
  if(!qualified||qualified.length!==edits.length||qualified.some((edit,index)=>
    edit.from!==edits[index]!.from||edit.to!==edits[index]!.to||edit.expectedText!==edits[index]!.expectedText||edit.newText!==edits[index]!.newText))return false;
  const covered = (value:CompiledDslDocument, owner:MultiDocumentImportGraph<unknown>)=>{
    const node=owner.nodes.get(owner.rootDocumentId);
    if(!node)return null;
    const importIds=new Set(node.artifact.imports.map(item=>item.identity.localIdentity));
    const identityFor=createMultiDocumentModuleIdentityResolver(value);
    const core=createDslSemanticOccurrenceIndex(value);
    const recordRefs=qualifiedRecordImportReferences(value,owner.rootSource,core).references;
    const keys=new Set<string>();
    const owners=new Map<string,string>();
    for(const occurrence of createRenameSemanticOccurrenceIndex(value).occurrences){
      const coreKey=dslSemanticIdentityKey(occurrence.identity);
      const identity=occurrence.identity.kind==="source"&&importIds.has(occurrence.identity.statementId)
        ? qualifySemanticIdentity(owner.rootDocumentId,occurrence.identity.statementId)
        : occurrence.identity.kind==="recordType"
          ? recordRefs.find(item=>item.range.from===occurrence.from&&item.range.to===occurrence.to&&
            !(item.identity.documentId===owner.rootDocumentId&&importIds.has(item.identity.localIdentity)))?.identity??identityFor(occurrence.identity)
          : identityFor(occurrence.identity);
      if(!identity)return null;
      const key=JSON.stringify([identity.documentId,identity.localIdentity]);
      if(owners.has(coreKey)&&owners.get(coreKey)!==key)return null;
      owners.set(coreKey,key);
      keys.add(JSON.stringify([occurrence.kind,identity.documentId,identity.localIdentity,occurrence.from,occurrence.to]));
    }
    return {keys,owners};
  };
  const beforeCovered=covered(input.compiled,graph),afterCovered=covered(checked,candidateGraph);
  if(!beforeCovered||!afterCovered||beforeCovered.owners.size!==afterCovered.owners.size||
    [...beforeCovered.owners].some(([id,identity])=>afterCovered.owners.get(id)!==identity))return false;
  const originalKeys=new Set(original.map(item=>identityKey(item,item.location.range.from,item.location.range.to)));
  if([...beforeCovered.keys].some(key=>!originalKeys.has(key))||[...afterCovered.keys].some(key=>!actual.has(key)))return false;
  const restBefore=original.filter(item=>!beforeCovered.keys.has(identityKey(item,item.location.range.from,item.location.range.to)));
  const restAfter=candidate.filter(item=>!afterCovered.keys.has(identityKey(item,item.location.range.from,item.location.range.to)));
  if(restBefore.some(item=>edits.some(edit=>item.location.range.from<edit.to&&edit.from<item.location.range.to)))return false;
  const beforeKeys=new Set(restBefore.map(item=>identityKey(item,mapOffset(item.location.range.from),mapOffset(item.location.range.to))));
  const afterKeys=new Set(restAfter.map(item=>identityKey(item,item.location.range.from,item.location.range.to)));
  return beforeKeys.size===afterKeys.size&&[...beforeKeys].every(key=>afterKeys.has(key));
};

/** The graph alias route delegates capture repair to the same lexical
 * planner as ordinary F2. Any extra range is an exact graph-owned reader
 * established by the complete graph candidate proof, not a new declaration. */
export const planGraphImportAliasCapture = (compiled:CompiledDslDocument,statementId:string,name:string) => {
  const graph=compiled.moduleRuntimeContext?.graph;
  const root=graph?.nodes.get(graph.rootDocumentId);
  const directive=root?.artifact.imports.find(item=>item.identity.localIdentity===statementId);
  if(!graph?.valid||!directive||!aliasRootIsExact(graph,compiled))return null;
  const plan=planLexicalCaptureRenameWithWitnesses(compiled,{kind:"source",statementId},directive.alias,name);
  if(!plan)return null;
  const {edits,qualifications}=plan;
  const candidateSource=edits.reduceRight((text,edit)=>text.slice(0,edit.from)+edit.newText+text.slice(edit.to),graph.rootSource.normalizedSource);
  if(!proveGraphImportAliasCandidate({compiled,statementId,name,candidateSource,edits}))return null;
  const index=buildMultiDocumentSemanticOccurrenceIndex({graph,documentViews:[projectMultiDocumentModuleSemanticDocumentView({source:graph.rootSource,compiled})]});
  if(!index.valid)return null;
  const selected=index.occurrences.filter(item=>sameIdentity(item.identity,directive.identity));
  const qualifiedReaders:MultiDocumentSemanticOccurrence[]=[];
  const authoredIndex=createRenameSemanticOccurrenceIndex(compiled);
  const identityFor=createMultiDocumentModuleIdentityResolver(compiled);
  for(const edit of edits){
    if(selected.some(item=>item.location.range.from===edit.from&&item.location.range.to===edit.to))continue;
    const witness=qualifications.find(item=>item.from===edit.from&&item.to===edit.to);
    const declaration=witness&&compiled.sourceLexicalNamespace?.allDeclarations.find(item=>item.statementId===witness.declarationStatementId);
    const authored=declaration&&lexicalDeclarationOccurrence(declaration,authoredIndex);
    if(!authored||!declaration)return null;
    const owner=declaration.kind==="import"?qualifySemanticIdentity(graph.rootDocumentId,declaration.statementId)
      :identityFor(authored.identity);
    if(!owner)return null;
    const matches=index.occurrences.filter(item=>item.kind==="reference"&&sameIdentity(item.identity,owner)&&item.location.source.documentId===graph.rootDocumentId&&item.location.range.from===edit.from&&item.location.range.to===edit.to);
    if(matches.length!==1)return null;
    qualifiedReaders.push(matches[0]!);
  }
  return {status:"ok" as const,edits,qualifiedReaders,qualificationReceipt:issueQualifiedRenameReceipt({
    graph,source:graph.rootSource,identity:directive.identity,name,edits,readers:qualifiedReaders
  })};
};

const definitionForIdentity = (
  analysis: MultiDocumentModuleSemanticAnalysis | undefined,
  identity: DocumentQualifiedSemanticIdentity<string>
) => {
  const documentAnalysis = analysis?.analysesByDocument.get(identity.documentId);
  const definition = documentAnalysis?.definitionsByStatementId.get(identity.localIdentity);
  return definition && definition.identity && sameIdentity(definition.identity, identity) ? definition : null;
};

const compiledAnalysisFor = (
  compiled: CompiledDslDocument | undefined,
  documentId: DocumentId
) => compiled?.moduleRuntimeContext?.analysisFor(documentId) ?? (
  compiled?.moduleSemanticAnalysis?.documentId === documentId ? compiled.moduleSemanticAnalysis : undefined
);

const sameDefinitionOwnership = (
  left: ModuleDefinitionSemantic,
  right: ModuleDefinitionSemantic
) => left.statementId === right.statementId &&
  left.statementIndex === right.statementIndex &&
  left.name === right.name &&
  !!left.identity && !!right.identity &&
  sameIdentity(left.identity, right.identity);

const exactOccurrence = (
  left: MultiDocumentSemanticOccurrence,
  right: MultiDocumentSemanticOccurrence
) => left.kind === right.kind &&
  sameIdentity(left.identity, right.identity) &&
  sameSourceIdentity(left.location.source, right.location.source) &&
  left.location.range.from === right.location.range.from &&
  left.location.range.to === right.location.range.to;

const editsExactlyCover = (
  source: MultiDocumentSourceSnapshot,
  edits: readonly { from: number; to: number; expectedText: string; newText: string }[],
  occurrences: readonly MultiDocumentSemanticOccurrence[],
  identity: DocumentQualifiedSemanticIdentity<string>
) => {
  if (edits.length !== occurrences.length) return false;
  if (occurrences.some((occurrence) =>
    !sameIdentity(occurrence.identity, identity) ||
    occurrence.location.source.documentId !== source.documentId ||
    !sameSourceIdentity(occurrence.location.source, sourceIdentityOf(source))
  )) return false;
  const occurrenceKeys = new Set(occurrences.map((occurrence) =>
    `${occurrence.location.range.from}:${occurrence.location.range.to}`
  ));
  if (occurrenceKeys.size !== occurrences.length) return false;
  const editKeys = new Set<string>();
  for (const edit of edits) {
    const key = `${edit.from}:${edit.to}`;
    if (
      editKeys.has(key) || !occurrenceKeys.has(key) ||
      !Number.isInteger(edit.from) || !Number.isInteger(edit.to) ||
      edit.from < 0 || edit.to <= edit.from || edit.to > source.normalizedSource.length ||
      source.normalizedSource.slice(edit.from, edit.to) !== edit.expectedText
    ) return false;
    editKeys.add(key);
  }
  return editKeys.size === occurrenceKeys.size;
};

type CandidatePublicApiCatalogs = ReadonlyMap<DocumentId, MultiDocumentPublicApiCatalog<unknown>>;

const modulePublicEntryForIdentity = (
  catalog: MultiDocumentPublicApiCatalog<unknown>,
  identity: DocumentQualifiedSemanticIdentity<string>
) => [...catalog.publicEntriesByName.values()].find((entry) =>
  entry.family === "module" && sameIdentity(entry.identity, identity)
);

/**
 * Projects one candidate public name through the existing graph topology.
 * Current public entries decide which re-export descriptors are renamed;
 * candidate catalogs then resolve those descriptors dependency-first.
 */
const candidatePublicApiCatalogsForGraph = (
  graph: MultiDocumentImportGraph,
  identity?: DocumentQualifiedSemanticIdentity<string>,
  newName?: string
): CandidatePublicApiCatalogs | null => {
  if (!graph.valid) return null;
  const catalogs = new Map<DocumentId, MultiDocumentPublicApiCatalog<unknown>>();
  const visiting = new Set<DocumentId>();

  const build = (documentId: DocumentId): MultiDocumentPublicApiCatalog<unknown> | null => {
    const existing = catalogs.get(documentId);
    if (existing) return existing;
    if (visiting.has(documentId)) return null;
    const node = graph.nodes.get(documentId);
    if (!node || !node.valid || !node.publicApi.valid) return null;
    visiting.add(documentId);

    for (const edge of node.imports) {
      if (edge.status !== "resolved" || !edge.targetDocumentId || !build(edge.targetDocumentId)) {
        visiting.delete(documentId);
        return null;
      }
    }

    const declarations = node.artifact.declarations.map((declaration) =>
      identity && newName !== undefined && declaration.family === "module" && sameIdentity(declaration.identity, identity)
        ? { ...declaration, name: newName }
        : declaration
    );
    const reExports = node.artifact.reExports.map((reExport) => {
      const edge = resolvedFileRootImportEdge(node.artifact.sourceLexicalNamespace, node.imports, reExport.importAlias);
      const targetNode = edge?.targetDocumentId ? graph.nodes.get(edge.targetDocumentId) : undefined;
      const targetCatalog = targetNode?.publicApi;
      const lookup = targetCatalog
        ? resolveMultiDocumentPublicApiMember(targetCatalog, reExport.exportedName)
        : { kind: "missing" as const };
      return identity && newName !== undefined && lookup.kind === "public" &&
        lookup.entry.family === "module" && sameIdentity(lookup.entry.identity, identity)
        ? { ...reExport, exportedName: newName }
        : reExport;
    });
    const catalog = buildMultiDocumentPublicApiCatalog({
      documentId,
      declarations,
      reExports,
      resolveImportCatalog: (alias) => {
        const edge = resolvedFileRootImportEdge(node.artifact.sourceLexicalNamespace, node.imports, alias);
        return edge?.targetDocumentId ? catalogs.get(edge.targetDocumentId) ?? null : null;
      }
    });
    visiting.delete(documentId);
    catalogs.set(documentId, catalog);
    return catalog;
  };

  for (const documentId of graph.nodes.keys()) {
    if (!build(documentId)) return null;
  }
  if (catalogs.size !== graph.nodes.size || [...catalogs.values()].some((catalog) => !catalog.valid)) return null;

  if (!identity || newName === undefined) return catalogs;
  for (const [documentId, node] of graph.nodes) {
    const currentEntry = modulePublicEntryForIdentity(node.publicApi, identity);
    if (!currentEntry) continue;
    const candidateCatalog = catalogs.get(documentId);
    const candidateEntry = candidateCatalog
      ? resolveMultiDocumentPublicApiMember(candidateCatalog, newName)
      : { kind: "missing" as const };
    if (
      candidateEntry.kind !== "public" ||
      candidateEntry.entry.family !== "module" ||
      !sameIdentity(candidateEntry.entry.identity, identity)
    ) return null;
  }
  return catalogs;
};

const candidatePublicApiExposesForDocument = (
  graph: MultiDocumentImportGraph,
  catalogs: CandidatePublicApiCatalogs,
  documentId: DocumentId,
  identity: DocumentQualifiedSemanticIdentity<string>,
  newName: string
) => {
  const node = graph.nodes.get(documentId);
  const candidateCatalog = catalogs.get(documentId);
  if (!node || !candidateCatalog || !modulePublicEntryForIdentity(node.publicApi, identity)) return false;
  const candidateEntry = resolveMultiDocumentPublicApiMember(candidateCatalog, newName);
  return candidateEntry.kind === "public" && candidateEntry.entry.family === "module" &&
    sameIdentity(candidateEntry.entry.identity, identity);
};

const physicalRenameEdits = (analysis: Extract<ModuleRenameAnalysis | RecordRenameAnalysis, { verdict: "ok" }>) => {
  const edits = [] as { from: number; to: number; expectedText: string; newText: string }[];
  for (const entry of analysis.entries) {
    const segments = entry.physicalSpan?.segments;
    if (!segments || segments.length !== 1) return null;
    const segment = segments[0]!;
    edits.push({ from: segment.from, to: segment.to, expectedText: entry.oldName, newText: entry.newName });
  }
  return edits;
};

type ModuleRenameGraphEvidence = {
  graph: MultiDocumentImportGraph;
  index: ReturnType<typeof buildMultiDocumentSemanticOccurrenceIndex>;
  candidateCatalogs: CandidatePublicApiCatalogs | null;
};

const graphReExportOccurrence = (
  graphEvidence: readonly ModuleRenameGraphEvidence[],
  source: MultiDocumentSourceSnapshot,
  occurrence: MultiDocumentSemanticOccurrence,
  identity: DocumentQualifiedSemanticIdentity<string>,
  newName: string
) => graphEvidence.some(({ graph, index, candidateCatalogs }) => {
  const graphSource = index.sourceByDocument.get(source.documentId);
  return index.valid && candidateCatalogs &&
    candidatePublicApiExposesForDocument(graph, candidateCatalogs, source.documentId, identity, newName) &&
    graphSource !== undefined && sameSourceSnapshot(graphSource, source) &&
    index.occurrences.some((candidate) =>
      candidate.kind === "reference" && exactOccurrence(candidate, occurrence)
    );
});

export type MultiDocumentModuleRenameProofInput = {
  graph: MultiDocumentImportGraph;
  analysis: MultiDocumentModuleSemanticAnalysis;
  /** Optional alternate root graphs that own exact saved/re-export snapshots. */
  graphs?: readonly MultiDocumentImportGraph[];
  /** Compiled source-semantic owner for every document that may be planned. */
  compiledByDocument: ReadonlyMap<DocumentId, CompiledDslDocument>;
};

const sameStatementIdMap = (
  left: ReadonlyMap<number, string>,
  right: ReadonlyMap<number, string>
) => left.size === right.size && [...left].every(([statementIndex, statementId]) => right.get(statementIndex) === statementId);

/** Rebuild exactly one edited source, keeping the graph's authored IDs and import topology. */
const rebuildRenameNode = (
  currentNode: MultiDocumentGraphNode,
  candidateSource: MultiDocumentSourceSnapshot,
  currentIds: ReadonlyMap<number, string>,
  statementCount: number
): MultiDocumentGraphNode | null => {
  const candidateArtifact = analyzeMultiDocumentSource(candidateSource, {
    declarationContributors: [moduleDeclarationContributor],
    statementIdByStatementIndex: currentIds,
    namespaceTransition: currentNode.artifact.parsed.namespaceTransition,
    stagedAuthoredEndpoint: currentNode.artifact.sourceLexicalNamespace.geometryArraySemanticAnalysis?.stagedAuthoredEndpoint
  });
  if (
    !candidateArtifact.syntaxValid ||
    candidateArtifact.parsed.statements.length !== statementCount ||
    !sameStatementIdMap(currentIds, candidateArtifact.statementIdByStatementIndex)
  ) return null;

  const candidateImports: MultiDocumentImportEdge[] = [];
  const usedEdges = new Set<MultiDocumentImportEdge>();
  for (const directive of candidateArtifact.imports) {
    const matches = currentNode.imports.filter((edge) =>
      !usedEdges.has(edge) &&
      sameIdentity(edge.importIdentity, directive.identity) &&
      edge.importPath === directive.importPath &&
      edge.alias === directive.alias
    );
    if (matches.length !== 1) return null;
    const edge = matches[0]!;
    if (edge.status !== "resolved" || !edge.targetDocumentId) return null;
    usedEdges.add(edge);
    candidateImports.push({
      ...edge,
      importerDocumentId: candidateSource.documentId,
      importIdentity: directive.identity,
      importLocation: directive.location,
      alias: directive.alias,
      aliasLocation: directive.aliasLocation
    });
  }
  if (candidateImports.length !== currentNode.imports.length) return null;

  return {
    ...currentNode,
    artifact: candidateArtifact,
    imports: candidateImports,
    sourceDiagnostics: [...candidateArtifact.parsed.diagnostics, ...candidateArtifact.sourceLexicalNamespace.diagnostics],
    valid: candidateArtifact.syntaxValid
  };
};

const candidateGraphForRename = (input: {
  graph: MultiDocumentImportGraph;
  source: MultiDocumentSourceSnapshot;
  compiled: CompiledDslDocument;
  identity: DocumentQualifiedSemanticIdentity<string>;
  newName: string;
  editedSource: string;
}): { graph: MultiDocumentImportGraph; rootNode: MultiDocumentGraphNode } | null => {
  const currentIds = input.compiled.statementMap?.statementIdByStatementIndex;
  const currentNode = input.graph.nodes.get(input.identity.documentId);
  if (!currentIds || !currentNode || !currentNode.valid || input.compiled.statements.length === 0) return null;
  const currentRevision = input.compiled.spans.sourceMap.sourceRevision;
  if (!Number.isSafeInteger(currentRevision) || currentRevision >= Number.MAX_SAFE_INTEGER) return null;
  const candidateSource: RootCurrentSourceSnapshot = {
    kind: "root-current",
    documentId: input.identity.documentId,
    normalizedSource: input.editedSource,
    sourceRevision: currentRevision + 1
  };
  const candidateRootNode = rebuildRenameNode(currentNode, candidateSource, currentIds, input.compiled.statements.length);
  if (!candidateRootNode) return null;
  const candidateImports = candidateRootNode.imports;

  const reachableDocumentIds = new Set<DocumentId>();
  const collectDependencies = (documentId: DocumentId): boolean => {
    if (reachableDocumentIds.has(documentId)) return true;
    const node = input.graph.nodes.get(documentId);
    if (!node || !node.valid) return false;
    reachableDocumentIds.add(documentId);
    for (const edge of node.imports) {
      if (edge.status !== "resolved" || !edge.targetDocumentId || !collectDependencies(edge.targetDocumentId)) return false;
    }
    return true;
  };
  if (!collectDependencies(input.identity.documentId)) return null;

  const currentEdges = input.graph.edges.filter((edge) => edge.importerDocumentId === input.identity.documentId);
  if (currentEdges.length !== candidateImports.length) return null;
  const candidateEdgeByIdentity = new Map(candidateImports.map((edge) => [edge.importIdentity.localIdentity, edge]));
  const candidateEdges: MultiDocumentImportEdge[] = [];
  for (const edge of input.graph.edges) {
    if (edge.importerDocumentId !== input.identity.documentId) {
      candidateEdges.push(edge);
      continue;
    }
    const candidateEdge = candidateEdgeByIdentity.get(edge.importIdentity.localIdentity);
    if (!candidateEdge) return null;
    candidateEdges.push(candidateEdge);
  }

  const candidateNodes = new Map<DocumentId, MultiDocumentGraphNode>();
  for (const [documentId, node] of input.graph.nodes) {
    if (reachableDocumentIds.has(documentId)) candidateNodes.set(documentId, node);
  }
  candidateNodes.set(input.identity.documentId, candidateRootNode);
  const provisionalGraph: MultiDocumentImportGraph = {
    ...input.graph,
    rootDocumentId: input.identity.documentId,
    rootSource: candidateSource,
    nodes: candidateNodes,
    edges: candidateEdges.filter((edge) => reachableDocumentIds.has(edge.importerDocumentId)),
    valid: input.graph.valid && candidateRootNode.valid
  };
  const candidateCatalogs = candidatePublicApiCatalogsForGraph(provisionalGraph, input.identity, input.newName);
  if (!candidateCatalogs) return null;
  const finalizedNodes = new Map<DocumentId, MultiDocumentGraphNode>();
  for (const [documentId, node] of candidateNodes) {
    const publicApi = candidateCatalogs.get(documentId);
    if (!publicApi) return null;
    finalizedNodes.set(documentId, {
      ...node,
      publicApi,
      publicApiDiagnostics: publicApi.diagnostics,
      valid: node.valid && publicApi.valid
    });
  }
  // The candidate root is a new file-local artifact. Bind its imported record
  // types against the proven saved dependency catalogs before Module analysis.
  const root = finalizedNodes.get(input.identity.documentId)!;
  const sourceLexicalNamespace = bindDocumentRecordSemantics(root.artifact, root.imports.flatMap(edge => {
    const dependency = edge.status === "resolved" && edge.targetDocumentId ? finalizedNodes.get(edge.targetDocumentId) : undefined;
    return dependency ? [dependency.artifact] : [];
  }), createGraphExternalNamespaceResolver({ ...provisionalGraph, nodes: finalizedNodes }, input.identity.documentId));
  if (sourceLexicalNamespace.diagnostics.some(diagnostic => diagnostic.severity === "error")) return null;
  finalizedNodes.set(input.identity.documentId, { ...root, artifact: { ...root.artifact, sourceLexicalNamespace },
    sourceDiagnostics: [...root.artifact.parsed.diagnostics, ...sourceLexicalNamespace.diagnostics] });
  const candidateGraph: MultiDocumentImportGraph = {
    ...provisionalGraph,
    nodes: finalizedNodes,
    valid: provisionalGraph.valid && [...finalizedNodes.values()].every((node) => node.valid)
  };
  return { graph: candidateGraph, rootNode: finalizedNodes.get(input.identity.documentId)! };
};

const graphAwareCandidateCompile = (input: {
  graph: MultiDocumentImportGraph;
  source: MultiDocumentSourceSnapshot;
  identity: DocumentQualifiedSemanticIdentity<string>;
  newName: string;
  editedSource: string;
  compiled: CompiledDslDocument;
}): CompiledDslDocument | null => {
  const compiledGraph = input.compiled.moduleRuntimeContext?.graph;
  if (!compiledGraph || compiledGraph.rootDocumentId !== input.identity.documentId) return null;
  const candidate = candidateGraphForRename({ ...input, graph: compiledGraph });
  if (!candidate) return null;
  const stagedRootScalarReferenceRoles = candidate.rootNode.artifact.sourceLexicalNamespace.geometryArraySemanticAnalysis?.stagedAuthoredEndpoint;
  const candidateAnalysis = analyzeMultiDocumentModuleSemantics(candidate.graph, { stagedRootScalarReferenceRoles });
  if (!candidateAnalysis.valid || !candidateAnalysis.analysesByDocument.has(input.identity.documentId)) return null;
  const candidateContext = createModuleRuntimeContext(candidate.graph, candidateAnalysis);
  if (!candidateContext.valid) return null;
  const candidateCompiled = compileDslDocument(input.editedSource, {
    preparsed: candidate.rootNode.artifact.parsed,
    namespaceTransition: candidate.rootNode.artifact.parsed.namespaceTransition,
    sourceRevision: candidate.graph.rootSource.sourceRevision,
    assignedStatementIds: candidate.rootNode.artifact.statementIdByStatementIndex,
    moduleRuntimeContext: candidateContext,
    stagedRootScalarReferenceRoles
  });
  return candidateCompiled;
};

type MemberShorthandExpansion = {
  range: { from: number; to: number };
  left: { identity: DocumentQualifiedSemanticIdentity<string>; kind: "declaration" | "reference"; text: string };
  right: { identity: DocumentQualifiedSemanticIdentity<string>; kind: "declaration" | "reference"; text: string };
  separator: string;
};
const memberExpansionText = (expansion: MemberShorthandExpansion) =>
  expansion.left.text + expansion.separator + expansion.right.text;

type MemberCandidateSource = {
  source: MultiDocumentSourceSnapshot;
  edits: readonly MultiDocumentRenameEdit[];
  text: string;
  direct?: DirectConstRelocation;
  ids?: ReadonlyMap<number, string>;
  expansions?: readonly MemberShorthandExpansion[];
};
type MemberCandidateEdits = ReadonlyMap<DocumentId, MemberCandidateSource>;

/** Clone the existing topology for proof only. A changed dependency is
 * substituted in every graph that consumes it, not promoted to a root. */
const candidateGraphForPublicMember = (
  graph: MultiDocumentImportGraph,
  candidates: MemberCandidateEdits,
  universe: MultiDocumentRenameUniverse
): MultiDocumentImportGraph | null => {
  if (!graph.valid) return null;
  const nodes = new Map<DocumentId, MultiDocumentGraphNode>();
  const dependencyFingerprints = new Map(graph.dependencyFingerprints);
  for (const [documentId, node] of graph.nodes) {
    const original = node.artifact.source;
    const preferred = universe.sourceByDocument.get(documentId);
    if (!preferred || preferred.normalizedSource !== original.normalizedSource ||
        (preferred.kind === "dependency-saved" && !sameSourceSnapshot(preferred, original))) return null;
    const candidate = candidates.get(documentId);
    if (!candidate) {
      nodes.set(documentId, node);
      continue;
    }
    if (original.kind === "root-current" && !Number.isSafeInteger(original.sourceRevision + 1)) return null;
    const source: MultiDocumentSourceSnapshot = original.kind === "root-current"
      ? { ...original, normalizedSource: candidate.text, sourceRevision: original.sourceRevision + 1 }
      : { ...original, normalizedSource: candidate.text, savedSourceFingerprint: savedSourceFingerprintFromHost(
          JSON.stringify(["member-rename-candidate", original.savedSourceFingerprint, candidate.edits])
        ) };
    const rebuilt = rebuildRenameNode(node, source, candidate.ids ?? node.artifact.statementIdByStatementIndex, node.artifact.parsed.statements.length);
    if (!rebuilt) return null;
    nodes.set(documentId, rebuilt);
    if (source.kind === "dependency-saved") dependencyFingerprints.set(documentId, source.savedSourceFingerprint);
  }

  const root = nodes.get(graph.rootDocumentId);
  if (root?.artifact.source.kind !== "root-current") return null;
  const provisional: MultiDocumentImportGraph = {
    ...graph, nodes, rootSource: root.artifact.source, dependencyFingerprints,
    edges: [...nodes.values()].flatMap(node => node.imports)
  };
  // A nested member never changes a file-level Module name or re-export.
  const catalogs = candidatePublicApiCatalogsForGraph(provisional);
  if (!catalogs) return null;
  for (const [documentId, node] of nodes) {
    const publicApi = catalogs.get(documentId);
    if (!publicApi) return null;
    nodes.set(documentId, { ...node, publicApi, publicApiDiagnostics: publicApi.diagnostics });
  }
  const bound = new Set<DocumentId>();
  const bind = (documentId: DocumentId): boolean => {
    if (bound.has(documentId)) return true;
    const node = nodes.get(documentId);
    if (!node) return false;
    for (const edge of node.imports) {
      if (edge.status !== "resolved" || !edge.targetDocumentId || !bind(edge.targetDocumentId)) return false;
    }
    const dependencies = node.imports.map(edge => nodes.get(edge.targetDocumentId!)!.artifact);
    const sourceLexicalNamespace = bindDocumentRecordSemantics(node.artifact, dependencies,
      createGraphExternalNamespaceResolver(provisional, documentId));
    if (sourceLexicalNamespace.diagnostics.some(diagnostic => diagnostic.severity === "error")) return false;
    nodes.set(documentId, { ...node, artifact: { ...node.artifact, sourceLexicalNamespace },
      sourceDiagnostics: [...node.artifact.parsed.diagnostics, ...sourceLexicalNamespace.diagnostics] });
    bound.add(documentId);
    return true;
  };
  return bind(graph.rootDocumentId) && bound.size === nodes.size ? provisional : null;
};

const publicMemberRootIsExact = (graph: MultiDocumentImportGraph, compiled: CompiledDslDocument): boolean => {
  if (compiled.moduleRuntimeContext && compiled.moduleRuntimeContext.graph !== graph) return false;
  const artifact = graph.nodes.get(graph.rootDocumentId)?.artifact;
  const ids = compiled.statementMap?.statementIdByStatementIndex;
  if (!artifact || !ids || !sameStatementIdMap(ids, artifact.statementIdByStatementIndex)) return false;
  if (compiledSourceIsExact(graph.rootSource, compiled)) return true;
  // A facade or another zero-use root may have no Module semantic result.
  // It still needs a successful exact compile against its candidate graph.
  return !artifact.parsed.statements.some(statement => statement.kind === "moduleDefinition" || statement.kind === "moduleInstance") &&
    !compiled.diagnostics.some(diagnostic => diagnostic.severity === "error") &&
    compiled.spans.sourceMap.source === graph.rootSource.normalizedSource &&
    compiled.spans.sourceMap.sourceRevision === graph.rootSource.sourceRevision;
};

// A consumer or a file that only re-exports a fabric may have no Module
// rows. Require the exact saved graph, stable IDs and successful compilation.
const aliasRootIsExact = (graph: MultiDocumentImportGraph, compiled: CompiledDslDocument) =>
  compiledSourceIsExact(graph.rootSource, compiled) ||
  (!compiled.moduleSemanticAnalysis && compiled.moduleRuntimeContext?.valid && publicMemberRootIsExact(graph, compiled));

const compilePublicMemberCandidate = (graph: MultiDocumentImportGraph): CompiledDslDocument | null => {
  const artifact = graph.nodes.get(graph.rootDocumentId)?.artifact;
  if (!artifact) return null;
  const stagedRootScalarReferenceRoles = artifact.sourceLexicalNamespace.geometryArraySemanticAnalysis?.stagedAuthoredEndpoint;
  const analysis = analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles });
  const context = analysis.valid ? createModuleRuntimeContext(graph, analysis) : null;
  if (!context?.valid) return null;
  const compiled = compileDslDocument(graph.rootSource.normalizedSource, {
    preparsed: artifact.parsed,
    namespaceTransition: artifact.parsed.namespaceTransition,
    sourceRevision: graph.rootSource.sourceRevision,
    assignedStatementIds: artifact.statementIdByStatementIndex,
    moduleRuntimeContext: context,
    stagedRootScalarReferenceRoles
  });
  return publicMemberRootIsExact(graph, compiled) ? compiled : null;
};

const translatedRenameRange = (
  range: { from: number; to: number },
  edits: readonly MultiDocumentRenameEdit[]
) => {
  let shift = 0;
  for (const edit of edits) {
    if (edit.to <= range.from) {
      shift += edit.newText.length - (edit.to - edit.from);
      continue;
    }
    if (edit.from >= range.to) break;
    // Exact selected token edits may change their width. Any other
    // overlapping semantic range cannot be proved by remapping offsets.
    if (edit.from !== range.from || edit.to !== range.to) return null;
    return { from: range.from + shift, to: range.from + shift + edit.newText.length };
  }
  return { from: range.from + shift, to: range.to + shift };
};

const semanticViewsSurviveMemberRename = (
  before: MultiDocumentSemanticDocumentView,
  after: MultiDocumentSemanticDocumentView,
  edits: readonly MultiDocumentRenameEdit[],
  expansions: readonly MemberShorthandExpansion[] = []
) => {
  if (!before.valid || !after.valid) return false;
  const key = (candidate: MultiDocumentSemanticDocumentView["occurrences"][number]) => JSON.stringify([
    candidate.kind, candidate.identity.documentId, candidate.identity.localIdentity, candidate.range.from, candidate.range.to
  ]);
  const expected = new Set<string>();
  const byRange = new Map(expansions.map(item=>[`${item.range.from}:${item.range.to}`,item]));
  if(byRange.size!==expansions.length)return false;
  for (const occurrence of before.occurrences) {
    let range = translatedRenameRange(occurrence.range, edits);
    if (!range) return false;
    const expanded = byRange.get(`${occurrence.range.from}:${occurrence.range.to}`);
    if (expanded) {
      const text = memberExpansionText(expanded);
      if (range.to - range.from !== text.length ||
          after.source.normalizedSource.slice(range.from, range.to) !== text) return false;
      const left = occurrence.kind === expanded.left.kind && sameIdentity(occurrence.identity, expanded.left.identity);
      const right = occurrence.kind === expanded.right.kind && sameIdentity(occurrence.identity, expanded.right.identity);
      if (left === right) return false;
      range = left ? { from: range.from, to: range.from + expanded.left.text.length }
        : { from: range.to - expanded.right.text.length, to: range.to };
    }
    expected.add(key({ ...occurrence, range }));
  }
  const actual = new Set(after.occurrences.map(key));
  return actual.size === expected.size && [...expected].every(entry => actual.has(entry));
};

const semanticViewSurvivesDirectPublicSplit = (
  before: MultiDocumentSemanticDocumentView,
  after: MultiDocumentSemanticDocumentView,
  publicIdentity: DocumentQualifiedSemanticIdentity<string>,
  candidate: MemberCandidateSource
): boolean => {
  const plan = candidate.direct;
  if (!plan || plan.renameRole !== "public" || !before.valid || !after.valid) return false;
  const nameAt = (occurrence: MultiDocumentSemanticDocumentView["occurrences"][number]) =>
    occurrence.range.from === plan.nameRange.from && occurrence.range.to === plan.nameRange.to;
  const backing = before.occurrences.filter(occurrence => nameAt(occurrence) &&
    occurrence.kind === "declaration" && occurrence.backingOfExportShorthand &&
    sameIdentity(publicIdentity, occurrence.backingOfExportShorthand));
  if (backing.length !== 1 || backing[0]!.identity.documentId !== publicIdentity.documentId) return false;
  const ordinary = candidate.edits.filter(edit => edit.from !== plan.insertion.from || edit.to !== plan.insertion.to);
  const insertion = translatedRenameRange(plan.insertion, ordinary);
  if (!insertion) return false;
  const movedAt = insertion.from + (/^[ \t]*/.exec(plan.insertion.newText)?.[0].length ?? 0);
  const mapped = translatedRenameRange(plan.mapping, candidate.edits);
  if (!mapped || after.source.normalizedSource.slice(mapped.from, mapped.to) !== plan.mapping.newText) return false;
  const key = (occurrence: MultiDocumentSemanticDocumentView["occurrences"][number]) =>
    JSON.stringify([occurrence.kind, occurrence.identity.documentId, occurrence.identity.localIdentity, occurrence.range.from, occurrence.range.to]);
  const expected = new Set<string>();
  for (const occurrence of before.occurrences) {
    let range;
    if (nameAt(occurrence) && occurrence.kind === "declaration" && sameIdentity(occurrence.identity, publicIdentity)) {
      range = { from: mapped.from, to: mapped.from + plan.newName.length };
    } else if (occurrence.range.from >= plan.declarationRange.from && occurrence.range.to <= plan.declarationRange.to) {
      range = {
        from: movedAt + occurrence.range.from - plan.declarationRange.from,
        to: movedAt + occurrence.range.to - plan.declarationRange.from
      };
    } else {
      range = translatedRenameRange(occurrence.range, candidate.edits);
    }
    if (!range) return false;
    expected.add(key({ ...occurrence, range }));
  }
  const rhs = mapped.from + plan.newName.length + 2;
  expected.add(key({ ...backing[0]!, kind: "reference", range: { from: rhs, to: rhs + plan.oldName.length } }));
  const actual = new Set(after.occurrences.map(key));
  return actual.size === expected.size && [...expected].every(identity => actual.has(identity));
};

/** A bare call argument owns two independently resolved roles. Reuse the
 * Module shorthand serializer, and carry both exact document-qualified
 * identities to the candidate-view offset proof. */
const memberCallShorthandExpansion = (
  compiled: CompiledDslDocument, view: MultiDocumentSemanticDocumentView, occurrenceIndex: DslSemanticOccurrenceIndex,
  rangeIndex: () => ReturnType<typeof createModuleSemanticRangeIndex>,
  range: { from: number; to: number }, selected: DocumentQualifiedSemanticIdentity<string>, oldName: string, newName: string
): MemberShorthandExpansion | null | undefined => {
  const label = moduleShorthandParameterTargetAt(compiled, range.from, range.to);
  if (!label) return undefined;
  const identityFor = createMultiDocumentModuleIdentityResolver(compiled);
  const labelIdentity = identityFor({ kind: "module", target: label });
  if (!labelIdentity) return null;
  const overlaps = view.occurrences.filter(item=>item.range.from===range.from && item.range.to===range.to);
  const labels = overlaps.filter(item=>sameIdentity(item.identity,labelIdentity));
  const backings = overlaps.filter(item=>!sameIdentity(item.identity,labelIdentity));
  if (overlaps.length!==2 || labels.length!==1 || backings.length!==1 || overlaps.some(item=>item.kind!=="reference")) return null;
  const backing = backings[0]!;
  const renamesLabel = sameIdentity(labelIdentity, selected);
  if (!renamesLabel && !sameIdentity(backing.identity, selected)) return null;
  const raw = occurrenceIndex.occurrences.filter(item=>{
    if(item.from!==range.from||item.to!==range.to||item.kind!=="reference")return false;
    const identity=identityFor(item.identity);
    return identity && sameIdentity(identity,selected);
  });
  if(raw.length!==1)return null;
  const selectedIdentity=raw[0]!.identity;
  const target: ModuleSemanticTarget | null = selectedIdentity.kind==="module" ? selectedIdentity.target
    : selectedIdentity.kind==="typed" ? {kind:"documentBinding",bindingId:selectedIdentity.bindingId} : null;
  if(!target)return null;
  const replacement=shorthandRenameReplacement(view.source.normalizedSource,compiled,rangeIndex(),{...range,target},target,oldName,newName);
  const expansion: MemberShorthandExpansion={range,
    left:{identity:labelIdentity,kind:"reference",text:renamesLabel?newName:oldName},
    right:{identity:backing.identity,kind:"reference",text:renamesLabel?oldName:newName},separator:": "};
  return replacement?.newName===memberExpansionText(expansion) ? expansion : null;
};

const provePublicMemberRename = (
  input: MultiDocumentModuleRenameProofInput,
  identity: DocumentQualifiedSemanticIdentity<string>,
  newName: string,
  universe: MultiDocumentRenameUniverse
): MemberCandidateEdits | null => {
  const defining = input.compiledByDocument.get(identity.documentId);
  const definingSource = universe.sourceByDocument.get(identity.documentId);
  const definingGraph=[input.graph,...(input.graphs??[])].find(graph=>graph.rootDocumentId===identity.documentId&&
    definingSource&&sameSourceSnapshot(definingSource,graph.rootSource));
  // A file containing only nominal Record definitions may legitimately have
  // no Module semantic rows. Use the same exact graph/root proof that the
  // complete candidate recompilation already uses for such source files.
  if (!defining || !definingSource || !definingGraph || !publicMemberRootIsExact(definingGraph,defining)) return null;
  const definingIndex = createDslSemanticOccurrenceIndex(defining);
  const definingView = projectMultiDocumentModuleSemanticDocumentView({
    source: definingSource, compiled: defining, occurrenceIndex: definingIndex
  });
  const fabric = definingGraph.nodes.get(identity.documentId)?.artifact.declarations.find(d =>
    d.exported && d.family === "fabric" && sameIdentity(d.identity, identity));
  const member = fabric ? { range: fabric.declaration.range } : definingView.publicMemberDeclarations?.find(entry =>
    entry.source.documentId === identity.documentId && sameIdentity(entry.identity, identity));
  if (!member) return null;
  const oldName = definingSource.normalizedSource.slice(member.range.from, member.range.to);
  if (!oldName || newName === oldName) return null;
  const fieldIdentity = definingIndex.occurrences.find(o =>
    o.kind === "declaration" && o.from === member.range.from && o.to === member.range.to &&
    o.identity.kind === "source" && dslSemanticIdentityKey(o.identity) === identity.localIdentity)?.identity;
  const panelField = fieldIdentity?.kind === "source" &&
    findPanelField(defining.sourceLexicalNamespace?.allDeclarations ?? [], fieldIdentity.statementId);
  if ((panelField || fabric) && (!isAuthoredDslName(newName) || newName.includes("."))) return null;

  // Public nominal fields reuse the same graph transaction and whole-
  // workspace occurrence proof as Module members. Their defining edit
  // authority is the existing nominal Record rename analyzer.
  const identityResolver=createMultiDocumentModuleIdentityResolver(defining);
  const fieldDeclaration=definingIndex.occurrences.find(row=>
    row.kind==="declaration"&&row.from===member.range.from&&row.to===member.range.to&&
    row.identity.kind==="recordField"&&(() => {
      const projected=identityResolver(row.identity);
      return projected!==null&&sameIdentity(projected,identity);
    })());
  const recordFieldTarget=fieldDeclaration?.identity.kind==="recordField"?fieldDeclaration.identity:undefined;
  // Record and fabric libraries can be exact without a Module analysis.
  // publicMemberRootIsExact above also checks the graph and all stable IDs.
  if (!recordFieldTarget && !fabric && !compiledSourceIsExact(definingSource, defining)) return null;

  const bySource = new Map<DocumentId, MultiDocumentSemanticOccurrence[]>();
  for (const occurrence of universe.occurrences) {
    const documentId = occurrence.location.source.documentId;
    const occurrences = bySource.get(documentId);
    if (occurrences) occurrences.push(occurrence);
    else bySource.set(documentId, [occurrence]);
  }
  if (universe.occurrences.filter(o => o.kind === "declaration").length !== 1 ||
      !bySource.has(identity.documentId)) return null;

  const shorthand = moduleExportShorthandSlotAt(defining, member.range.from, member.range.to);
  const direct = shorthand ? analyzeModuleSemanticRename(definingSource.normalizedSource, defining, shorthand, newName) : null;
  const split = direct?.verdict === "ok" ? direct.directRelocation : undefined;
  const splitEdits = direct?.verdict === "ok" ? direct.directEdits : undefined;
  let exportExpansion: MemberShorthandExpansion | undefined;
  if(shorthand && !split){
    const overlaps=definingView.occurrences.filter(item=>item.range.from===member.range.from&&item.range.to===member.range.to);
    const backing=overlaps.find(item=>item.kind==="reference"&&item.backingOfExportShorthand&&sameIdentity(item.backingOfExportShorthand,identity));
    if(overlaps.length!==2||!backing||!overlaps.some(item=>item.kind==="declaration"&&sameIdentity(item.identity,identity)))return null;
    exportExpansion={range:member.range,left:{identity,kind:"declaration",text:newName},
      right:{identity:backing.identity,kind:"reference",text:oldName},separator:shorthand.namespace==="layer"?": layer ":": "};
  }
  const candidates = new Map<DocumentId, MemberCandidateSource>();
  for (const [documentId, occurrences] of bySource) {
    const source = universe.sourceByDocument.get(documentId);
    if (!source) return null;
    if (split && splitEdits && documentId === identity.documentId) {
      if (!directConstEditsExactlyCover(source.normalizedSource, splitEdits, split.plan,
        occurrences.map(item => ({ ...item.location.range, kind: item.kind })))) return null;
      const text = [...splitEdits].reverse().reduce((current, edit) =>
        current.slice(0, edit.from) + edit.newText + current.slice(edit.to), source.normalizedSource);
      const ids = directConstRelocationCandidateIds(defining, text, split.plan, split.additionalEdits);
      if (!ids) return null;
      candidates.set(documentId, { source, text, edits: splitEdits, direct: split.plan, ids });
      continue;
    }
    const compiled=input.compiledByDocument.get(documentId);
    if(!compiled)return null;
    const occurrenceIndex=createDslSemanticOccurrenceIndex(compiled);
    const view=projectMultiDocumentModuleSemanticDocumentView({source,compiled,occurrenceIndex});
    if(!view.valid)return null;
    let moduleRangeIndex: ReturnType<typeof createModuleSemanticRangeIndex> | undefined;
    const rangeIndex=()=>moduleRangeIndex??=createModuleSemanticRangeIndex(compiled);
    const expansions:MemberShorthandExpansion[]=[];
    const edits:MultiDocumentRenameEdit[]=[];
    for(const {location,kind} of occurrences){
      const range=location.range;
      let expanded=exportExpansion&&kind==="declaration"&&documentId===identity.documentId&&
        range.from===exportExpansion.range.from&&range.to===exportExpansion.range.to ? exportExpansion : undefined;
      if(!expanded&&kind==="reference"){
        const call=memberCallShorthandExpansion(compiled,view,occurrenceIndex,rangeIndex,range,identity,oldName,newName);
        if(call===null)return null;
        expanded=call;
      }
      if(expanded)expansions.push(expanded);
      edits.push({...range,expectedText:oldName,newText:expanded?memberExpansionText(expanded):newName});
    }
    edits.sort((a,b)=>a.from-b.from);
    if (!editsExactlyCover(source, edits, occurrences, identity) ||
        edits.some((edit, index) => index > 0 && edit.from < edits[index - 1]!.to)) return null;
    const text = edits.reduceRight((text, edit) =>
      text.slice(0, edit.from) + edit.newText + text.slice(edit.to), source.normalizedSource);
    candidates.set(documentId, { source, edits, text, expansions });
  }

  let definingCandidate: CompiledDslDocument | null = null;
  // File re-exports are owned by the import graph. Prove their exact
  // identities and ranges on both sides alongside the authored operands.
  const proofView = (graph: MultiDocumentImportGraph, compiled: CompiledDslDocument) => {
    const view = projectMultiDocumentModuleSemanticDocumentView({ source: graph.rootSource, compiled });
    const node = graph.nodes.get(graph.rootDocumentId);
    if (!fabric || !node) return view;
    const refs = [...reExportReferenceOccurrencesForNode(graph, node)].map(({ kind, identity, location }) =>
      ({ kind, identity, range: location.range }));
    return { ...view, occurrences: [...view.occurrences, ...refs] };
  };
  const provedRoots = new Set<DocumentId>();
  for (const graph of new Set([input.graph, ...(input.graphs ?? [])])) {
    const documentId = graph.rootDocumentId;
    const before = input.compiledByDocument.get(documentId);
    const source = universe.sourceByDocument.get(documentId);
    if (!before || !source || !sameSourceSnapshot(source, graph.rootSource) ||
        !publicMemberRootIsExact(graph, before)) return null;
    const oldView = proofView(graph, before);
    const supplied = bySource.get(documentId) ?? [];
    const actual = oldView.occurrences.filter(occurrence => sameIdentity(occurrence.identity, identity));
    if (actual.length !== supplied.length || actual.some(o => !supplied.some(occurrence =>
      o.kind === occurrence.kind && o.range.from === occurrence.location.range.from &&
      o.range.to === occurrence.location.range.to))) return null;

    const candidateGraph = candidateGraphForPublicMember(graph, candidates, universe);
    const after = candidateGraph && compilePublicMemberCandidate(candidateGraph);
    if (!after || !candidateGraph || moduleSemanticStableFingerprint(before, split?.backingId) !== moduleSemanticStableFingerprint(after, split?.backingId) ||
        recordFieldTarget&&recordSemanticStableFingerprint(before)!==recordSemanticStableFingerprint(after)) return null;
    const afterView = proofView(candidateGraph, after);
    const editedDocument = candidates.get(documentId);
    if (!(split && documentId === identity.documentId && editedDocument
      ? semanticViewSurvivesDirectPublicSplit(oldView, afterView, identity, editedDocument)
      : semanticViewsSurviveMemberRename(oldView, afterView, editedDocument?.edits ?? [], editedDocument?.expansions))) return null;
    const oldDiagnostics = before.diagnostics.map(d => JSON.stringify([d.severity, d.code ?? null, d.message])).sort();
    const nextDiagnostics = after.diagnostics.map(d => JSON.stringify([d.severity, d.code ?? null, d.message])).sort();
    if (oldDiagnostics.join("\n") !== nextDiagnostics.join("\n")) return null;
    provedRoots.add(documentId);
    if (documentId === identity.documentId) definingCandidate = after;
  }
  if (!definingCandidate || [...candidates.keys()].some(documentId => !provedRoots.has(documentId))) return null;
  if (fabric || panelField) {
    const root = definingCandidate.moduleRuntimeContext?.graph.rootSource;
    if (!root) return null;
    const renamed = fabric
      ? definingCandidate.moduleRuntimeContext?.graph.nodes.get(identity.documentId)?.artifact.declarations.find(d =>
          d.exported && d.family === "fabric" && sameIdentity(d.identity, identity))?.name
      : publicModuleMemberDeclarations(definingCandidate, root).find(d => sameIdentity(d.identity, identity))?.sourceSlot?.name;
    return renamed === newName ? candidates : null;
  }
  if(recordFieldTarget){
    const definition=definingCandidate.sourceLexicalNamespace?.recordSemanticAnalysis?.definitionsByStatementId.get(recordFieldTarget.field.recordStatementId);
    const field=definition&&readableRecordFields(definition).find(item=>item.fieldIndex===recordFieldTarget.field.fieldIndex);
    if(field?.name!==newName)return null;
    const result=analyzeRecordSemanticRename(definingSource.normalizedSource,defining,recordFieldTarget,newName);
    const edits=result.verdict==="ok"?physicalRenameEdits(result):null;
    return edits&&editsExactlyCover(definingSource,edits,bySource.get(identity.documentId)??[],identity)?candidates:null;
  }

  type ExactMember =
    | { kind: "parameter"; parameter: ResolvedModuleParameter; target: ModuleSemanticTarget }
    | { kind: "export"; entry: ResolvedModuleExport | { kind: "layer" | "panel"; name: string; exportedStatementId: string; ownerModuleDefinitionStatementId: string }; target: ModuleSemanticTarget };
  const exactMember = (compiled: CompiledDslDocument): ExactMember | undefined =>
    compiled.moduleSemanticAnalysis?.definitions.flatMap<ExactMember>(definition => {
      const rootSource = compiled.moduleRuntimeContext?.graph.rootSource;
      const parameters = rootSource ? definition.parameters.flatMap<ExactMember>(parameter => {
        const member = exactPublicParameterMember(rootSource, definition, parameter, compiled.statements[definition.statementIndex]);
        return member && sameIdentity(member.identity, identity) &&
          compiled.moduleRuntimeContext?.graph.nodes.get(identity.documentId)?.artifact.statementIdByStatementIndex.get(definition.statementIndex) === definition.statementId
          ? [{ kind: "parameter", parameter: member.parameter, target: member.target }] : [];
      }) : [];
      const sourceSlots = (definition.sourceExportEntries ?? []).flatMap(slot => {
        const target = compiled.statements[slot.targetStatementIndex];
        const panel = !slot.layerKeywordSpan && target?.kind === "sewing" && target.operation === "panel";
        if ((!panel && (!slot.layerKeywordSpan || target?.kind !== "layerDeclaration")) ||
            definition.identity?.documentId !== identity.documentId ||
            !sameIdentity(publicExportSlotIdentity(identity.documentId, definition, slot), identity) ||
            compiled.statementMap?.statementIdByStatementIndex?.get(slot.targetStatementIndex) !== slot.targetStatementId) return [];
        return [{
          kind: "export" as const,
          entry: { kind: panel ? "panel" as const : "layer" as const, name: slot.name, exportedStatementId: slot.targetStatementId,
            ownerModuleDefinitionStatementId: definition.statementId },
          target: publicSlotTarget(slot, definition.statementId)
        }];
      });
      const values = definition.exports.flatMap<ExactMember>(entry => {
        if (entry.exportedIdentity?.documentId !== identity.documentId ||
            entry.exportedIdentity.localIdentity !== entry.exportedStatementId ||
            entry.ownerModuleDefinitionStatementId !== definition.statementId) return [];
        const slot = entry.sourceSlot;
        if (slot) {
          if (!sameIdentity(publicExportSlotIdentity(identity.documentId, definition, slot), identity) ||
              (slot.targetStatementId !== entry.exportedStatementId && !conditionalPointSlotMatches(entry, slot,
                compiled.statementMap?.statementIdByStatementIndex, compiled.statements)) || slot.name !== entry.name) return [];
          return [{ kind: "export", entry, target: publicSlotTarget(slot, definition.statementId) }];
        }
        return entry.kind === "geometry" &&
          sameIdentity(publicGeometryMemberIdentity(identity.documentId, entry.exportedStatementId), identity)
          ? [{ kind: "export", entry, target: { kind: "moduleSource", statementId: entry.exportedStatementId } }]
          : [];
      });
      return [...parameters, ...sourceSlots, ...values];
    })[0];
  const declaration = exactMember(defining);
  const renamed = exactMember(definingCandidate);
  const definingEdits = candidates.get(identity.documentId);
  if (!declaration || !renamed || !definingEdits ||
      renamed.target.kind !== declaration.target.kind || renamed.kind !== declaration.kind) return null;
  if (declaration.kind === "parameter") {
    if (renamed.kind !== "parameter" || renamed.parameter.name !== newName ||
        renamed.parameter.definitionStatementId !== declaration.parameter.definitionStatementId ||
        renamed.parameter.parameterIndex !== declaration.parameter.parameterIndex ||
        renamed.parameter.required !== declaration.parameter.required || renamed.parameter.optional !== declaration.parameter.optional) return null;
  } else {
    if (renamed.kind !== "export" || renamed.entry.kind !== declaration.entry.kind ||
        renamed.entry.name !== newName || renamed.entry.exportedStatementId !== declaration.entry.exportedStatementId ||
        renamed.entry.ownerModuleDefinitionStatementId !== declaration.entry.ownerModuleDefinitionStatementId) return null;
    if (declaration.entry.kind === "geometry" &&
        (renamed.entry.kind !== "geometry" || renamed.entry.category !== declaration.entry.category ||
          renamed.entry.interfaceType !== declaration.entry.interfaceType)) return null;
  }
  const result = analyzeModuleSemanticRename(definingSource.normalizedSource, defining, declaration.target, newName,
    { compileCandidate: edited => edited === definingEdits.text ? definingCandidate : null });
  const edits = result.verdict === "ok" ? physicalRenameEdits(result) : null;
  if (split) {
    if (result.verdict !== "ok" || !result.directRelocation || !result.directEdits ||
        JSON.stringify(result.directEdits) !== JSON.stringify(definingEdits.edits)) return null;
  } else if (!edits || !editsExactlyCover(definingSource, edits, bySource.get(identity.documentId) ?? [], identity)) return null;
  return candidates;
};

/**
 * Adapts exact Module source semantics to the generic all-or-nothing rename
 * planner. The defining document delegates all safety decisions to
 * analyzeModuleSemanticRename. Other documents may contribute only compiled
 * Module reference occurrences or graph-owned re-export member occurrences.
 */
export const createMultiDocumentModuleRenameDocumentProof = (
  input: MultiDocumentModuleRenameProofInput
): MultiDocumentRenameDocumentProof => {
  let memberProof: {
    universe: MultiDocumentRenameUniverse;
    identity: DocumentQualifiedSemanticIdentity<string>;
    newName: string;
    candidates: MemberCandidateEdits | null;
  } | undefined;
  return ({ source, identity, occurrences, newName, universe }) => {
    if (!input.graph.valid || !input.analysis.valid || input.analysis.graph !== input.graph || source.normalizedSource.includes("\r")) {
      return { status: "rejected", reason: "graph or Module semantics are not valid" };
    }
    const globalDefinition = definitionForIdentity(input.analysis, identity);
    if (!globalDefinition) {
      if (!universe) return { status: "rejected", reason: "complete public member occurrence evidence is required" };
      if (!memberProof || memberProof.universe !== universe ||
          !sameIdentity(memberProof.identity, identity) || memberProof.newName !== newName) {
        memberProof = { universe, identity, newName, candidates: provePublicMemberRename(input, identity, newName, universe) };
      }
      const candidate = memberProof.candidates?.get(source.documentId);
      if (!candidate || !sameSourceSnapshot(candidate.source, source) ||
          !(candidate.direct
            ? directConstEditsExactlyCover(source.normalizedSource, candidate.edits, candidate.direct,
                occurrences.map(item => ({ ...item.location.range, kind: item.kind })))
            : editsExactlyCover(source, candidate.edits, occurrences, identity))) {
        return { status: "rejected", reason: "coordinated public member rename could not be proved" };
      }
      return { status: "ok", edits: candidate.edits, ...(candidate.direct ? { directConst: candidate.direct } : {}) };
    }
    const compiled = input.compiledByDocument.get(source.documentId);
    const compiledAnalysis = compiledAnalysisFor(compiled, source.documentId);
    const graphEvidence: ModuleRenameGraphEvidence[] = [input.graph, ...(input.graphs ?? [])].map((graph) => ({
      graph,
      index: buildMultiDocumentSemanticOccurrenceIndex({ graph }),
      candidateCatalogs: candidatePublicApiCatalogsForGraph(graph, identity, newName)
    }));

    if (source.documentId === identity.documentId) {
      if (!compiled || !compiledSourceIsExact(source, compiled)) {
        return { status: "rejected", reason: "defining Module source is stale or unavailable" };
      }
      const compiledDefinition = compiledAnalysis?.definitionsByStatementId.get(identity.localIdentity);
      if (!compiledDefinition || !sameDefinitionOwnership(compiledDefinition, globalDefinition)) {
        return { status: "rejected", reason: "defining Module identity does not match compiled ownership" };
      }
      if (!candidatePublicApiCatalogsForGraph(input.graph, identity, newName)) {
        return { status: "rejected", reason: "candidate Module public API is invalid or ambiguous" };
      }
      const result = analyzeModuleSemanticRename(source.normalizedSource, compiled, {
        kind: "moduleDefinition",
        statementId: identity.localIdentity
      }, newName, {
        compileCandidate: (editedSource, before) => graphAwareCandidateCompile({
          graph: input.graph,
          source,
          identity,
          newName,
          editedSource,
          compiled: before
        })
      });
      if (result.verdict !== "ok") return { status: "rejected", reason: result.reason };
      const edits = physicalRenameEdits(result);
      if (!edits || !editsExactlyCover(source, edits, occurrences, identity)) {
        return { status: "rejected", reason: "Module rename edits do not exactly cover semantic occurrences" };
      }
      return { status: "ok", edits };
    }

    const view = compiled && compiledAnalysis && compiledSourceIsExact(source, compiled)
      ? projectMultiDocumentModuleSemanticDocumentView({ source, compiled })
      : null;
    if (view && !view.valid) return { status: "rejected", reason: "importer Module semantic view is stale or invalid" };

    const edits: { from: number; to: number; expectedText: string; newText: string }[] = [];
    for (const occurrence of occurrences) {
      if (
        !Number.isInteger(occurrence.location.range.from) ||
        !Number.isInteger(occurrence.location.range.to) ||
        occurrence.location.range.from < 0 ||
        occurrence.location.range.to <= occurrence.location.range.from ||
        occurrence.location.range.to > source.normalizedSource.length
      ) return { status: "rejected", reason: "occurrence range is outside the exact source" };
      const sourceText = source.normalizedSource.slice(occurrence.location.range.from, occurrence.location.range.to);
      if (sourceText !== globalDefinition.name || occurrence.kind !== "reference") {
        return { status: "rejected", reason: "occurrence is not an exact public Module member reference" };
      }
      const provedByView = view?.occurrences.some((candidate) =>
        candidate.kind === "reference" &&
        candidate.identity.documentId === identity.documentId &&
        candidate.identity.localIdentity === identity.localIdentity &&
        candidate.range.from === occurrence.location.range.from &&
        candidate.range.to === occurrence.location.range.to
      ) ?? false;
      const provedByGraph = graphReExportOccurrence(graphEvidence, source, occurrence, identity, newName);
      if (!provedByView && !provedByGraph) {
        return { status: "rejected", reason: "Module occurrence was not proven by semantic view or graph re-export owner" };
      }
      edits.push({
        from: occurrence.location.range.from,
        to: occurrence.location.range.to,
        expectedText: sourceText,
        newText: newName
      });
    }
    if (!editsExactlyCover(source, edits, occurrences, identity)) {
      return { status: "rejected", reason: "Module reference edits do not exactly cover semantic occurrences" };
    }
    return { status: "ok", edits };
  };
};
