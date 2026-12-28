import { emptyExtractRightDiagnosticSourceFor } from "./dslGeneratedReferenceSource";
import { numericVacancyDiagnosticSourceFor } from "./dslNumericVacancySource";
import { ordinaryBlankDiagnosticSourceFor } from "./dslConstructionArgumentSource";
import { authoredReferenceSlotOwnerFor } from "./dslUnassignedReference";
import type { TypedDependencyEdge } from "../scalars/typedDependencyGraph";
import type { CompileDslDocumentOptions, CompiledDslDocument } from "./dslDocument";
import { projectStatementIndexMap } from "./exampleSourceProjection";
import { MISSING_ATTRIBUTE_VALUE_CODE } from "./dslArgScanner";
import type { RootStageUnassignedPhase } from "./dslRootStageUnassignedReference";
import type { ParseDslResult } from "./dslTypes";
import { UNASSIGNED_GEOMETRY_REFERENCE_CODE } from "./dslUnassignedReference";

const authoredDraftDiagnostic = (item: CompiledDslDocument["diagnostics"][number]) =>
  item.code === MISSING_ATTRIBUTE_VALUE_CODE &&
  item.presentation?.key === `diagnostic.${UNASSIGNED_GEOMETRY_REFERENCE_CODE}`;

export const isUnassignedReferenceBindingDiagnostic = authoredDraftDiagnostic;

export type UnassignedReferenceDraft = {
  /** Sewing output is incomplete. The drawing itself has no withheld elements. */
  sewingOnly?: true;
  /** This is an execution-only artifact, never a Source document or edit authority. */
  compiled: CompiledDslDocument;
  excludedStatementIds: ReadonlySet<string>;
  /** Authored diagnostics on a proven omitted reader; never hidden by the execution projection. */
  withheldSourceDiagnostics?: readonly import("./dslTypes").DslDiagnostic[];
  rootStagePhase?: RootStageUnassignedPhase;
  measurementSource?: import("./dslMeasurementDraftSource").MeasurementDraftSource;
  parameterMeasurementSource?: import("./dslMeasurementDraftSource").ParameterMeasurementDraftSource;
  moduleStagePoint?: import("./moduleStagePointUnassignedReferenceProjection").ModuleStagePointDraft;
  /** Authored binding retained for analysis only until its direct geometry operands are complete. */
  missingScalarGeometryOwnerStatementId?: string;
  missingScalarGeometryBindingId?: import("../scalars/bindingCatalog").BindingId;
  /** Stable retained identity of a withheld coordinate point, until real evaluation completes it. */
  missingScalarGeometryCoordinateId?: import("../model/cadDocumentTypes").ElementId;
  /** Exact retained root point names and identities for the saved-graph angle slot. */
  savedRootAnglePoints?: ReadonlyMap<string, import("../model/cadDocumentTypes").ElementId>;
  /** Named ordinary point declarations in the exact Module angle's lexical owner. */
  moduleAnglePointOwners?: ReadonlySet<string>;
  moduleBezierAngle?: { proof: import("./moduleUnassignedReference").ModuleBezierAngleProof; pointOwnerIds: ReadonlySet<string> };
  /** Exact Module and runtime length reader withheld until a segment start is filled. */
  moduleLengthClosure?: { definitionId: string; readerBindingId: import("../scalars/bindingCatalog").BindingId };
};

type Compile = (parsed: ParseDslResult, options: CompileDslDocumentOptions) => CompiledDslDocument;

const edgeIdentity = (edge: TypedDependencyEdge, ids: ReadonlyMap<number, string>, stages?:ReadonlyMap<string,string>) => {
  const from=edge.from.kind==="geometry-stage"&&stages?stages.get(edge.from.id):edge.from.id;
  const to=edge.to.kind==="geometry-stage"&&stages?stages.get(edge.to.id):edge.to.id;
  if(from===undefined||to===undefined)return null;
  return JSON.stringify([
    edge.kind,
    ids.get(edge.from.statementIndex), edge.from.kind, from,
    ids.get(edge.to.statementIndex), edge.to.kind, to,
    edge.span, edge.reason ?? null, edge.requiredness, stages?edge.activation??null:null
  ]);
};

export const sameRetainedEdges = (
  before: readonly TypedDependencyEdge[],
  after: readonly TypedDependencyEdge[],
  oldIds: ReadonlyMap<number, string>,
  newIds: ReadonlyMap<number, string>,
  excluded: ReadonlySet<string>,
  stageIdentity?: {before:ReadonlyMap<string,string>;after:ReadonlyMap<string,string>}
) => {
  const retained = new Map<string, number>();
  for (const edge of before) {
    const consumer = oldIds.get(edge.from.statementIndex);
    const producer = oldIds.get(edge.to.statementIndex);
    if (consumer && excluded.has(consumer)) continue;
    if (producer && excluded.has(producer)) return false;
    const key = edgeIdentity(edge, oldIds,stageIdentity?.before);
    if(key===null)return false;
    retained.set(key, (retained.get(key) ?? 0) + 1);
  }
  for (const edge of after) {
    const key = edgeIdentity(edge, newIds,stageIdentity?.after);
    if(key===null)return false;
    const count = retained.get(key);
    if (!count) return false;
    if (count === 1) retained.delete(key);
    else retained.set(key, count - 1);
  }
  return retained.size === 0;
};

export const projectUnassignedAuthoredStatements = (
  authored: ParseDslResult,
  oldIds: ReadonlyMap<number, string>,
  excluded: ReadonlySet<string>
) => {
  const indexes = new Map<number, number>();
  for (const [index] of authored.statements.entries()) {
    const id = oldIds.get(index);
    if (!id || !excluded.has(id)) indexes.set(index, indexes.size);
  }
  const statements = [];
  for (const index of indexes.keys()) {
    const statement = authored.statements[index]!;
    const groupIndex = statement.enclosing ? indexes.get(statement.enclosing.statementIndex) : null;
    if (groupIndex === undefined) return undefined;
    const enclosing = statement.enclosing && groupIndex !== null
      ? { ...statement.enclosing, statementIndex: groupIndex } : null;
    if (statement.kind === "element" && statement.extractPart) {
      const declarationIndex = indexes.get(statement.extractPart.declarationIndex);
      if (declarationIndex === undefined) return undefined;
      statements.push({ ...statement, enclosing, extractPart: { ...statement.extractPart, declarationIndex } });
    } else {
      statements.push({ ...statement, enclosing });
    }
  }
  // The authored error is retained by the source authority. Only the
  // execution projection of its exact excluded typed blank owner may omit it.
  // Do not hide missing non-reference arguments or unrelated syntax errors.
  const diagnostics=authored.diagnostics.filter(diagnostic=>{
    const extract=emptyExtractRightDiagnosticSourceFor(authored,diagnostic);
    if(extract&&!indexes.has(extract.memberIndex))return false;
    const owners=authored.statements.flatMap((_,index)=>
      (ordinaryBlankDiagnosticSourceFor(authored,index,diagnostic)||numericVacancyDiagnosticSourceFor(authored,index,diagnostic))?[index]:[]);
    return owners.length!==1||indexes.has(owners[0]!);
  });
  return { indexes, parsed: { ...authored, unassignedReferenceStatementIndexes: undefined, statements, diagnostics } };
};

export const projectUnassignedReferenceDraft = (
  authored: ParseDslResult,
  analysis: CompiledDslDocument,
  seeds: readonly number[],
  options: CompileDslDocumentOptions,
  compile: Compile
): UnassignedReferenceDraft | undefined => {
  // Until the Module/graph authority is projected, a root draft cannot claim
  // an imported or materialized closure from just the local element graph.
  if (options.sourcePurpose === "formal-output" || options.moduleRuntimeContext ||
      seeds.some(index => {
        const statement = authored.statements[index];
        return !statement || authoredReferenceSlotOwnerFor(authored.statements, statement)?.kind !== "file";
      }) ||
      authored.statements.some(item => item.kind === "import" || item.kind === "fileReExport" ||
        item.kind === "moduleDefinition" || item.kind === "moduleInstance") ||
      [...analysis.diagnostics, ...analysis.bindingIssueDiagnostics ?? []].some(item =>
        item.severity === "error" && !authoredDraftDiagnostic(item))) return undefined;

  const { typedDependencyGraph: graph, statementMap, sourceLexicalNamespace: oldNamespace } = analysis;
  const oldIds = statementMap?.statementIdByStatementIndex;
  if (!graph || !statementMap || !oldIds || !oldNamespace || !analysis.document) return undefined;
  const indexById = statementMap.statementIndexByStatementId;
  if (!indexById) return undefined;

  const excluded = new Set<string>();
  const queue: string[] = [];
  const exclude = (id: string) => {
    if (!excluded.has(id)) {
      excluded.add(id);
      queue.push(id);
    }
  };
  for (const index of seeds) {
    const id = oldIds.get(index);
    if (!id || indexById.get(id) !== index || !statementMap.elementIdByStatementIndex.has(index)) return undefined;
    exclude(id);
  }

  const consumers = new Map<string, Set<string>>();
  for (const edge of graph.edges) {
    const producer = oldIds.get(edge.to.statementIndex);
    const consumer = oldIds.get(edge.from.statementIndex);
    if (!producer || edge.reason) continue;
    // An inability to identify a consumer matters if its producer is omitted.
    const incoming = consumers.get(producer) ?? new Set<string>();
    incoming.add(consumer ?? "");
    consumers.set(producer, incoming);
  }
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    for (const consumer of consumers.get(queue[cursor]!) ?? []) {
      if (!consumer) return undefined;
      exclude(consumer);
    }
  }
  for (const id of excluded) {
    const index = indexById.get(id);
    const statement = index === undefined ? undefined : authored.statements[index];
    if (!statement || statement.opensBlock ||
        !((statement.kind === "element" && !statement.extractPart && !statement.exported) ||
          (statement.kind === "typedDeclaration" && !statement.exported))) return undefined;
  }

  const retained = projectUnassignedAuthoredStatements(authored, oldIds, excluded);
  if (!retained) return undefined;
  const { indexes, parsed } = retained;
  const projected = compile(parsed, {
    ...options,
    assignedIntermediateIds: projectStatementIndexMap(options.assignedIntermediateIds, indexes),
    assignedStatementIds: projectStatementIndexMap(oldIds, indexes),
    assignedElementIds: projectStatementIndexMap(statementMap.elementIdByStatementIndex, indexes)
  });
  const newIds = projected.statementMap?.statementIdByStatementIndex;
  const newNamespace = projected.sourceLexicalNamespace;
  if (!projected.document || !newIds || !newNamespace || !projected.typedDependencyGraph ||
      [...projected.diagnostics, ...projected.bindingIssueDiagnostics ?? []].some(item => item.severity === "error") ||
      !sameRetainedEdges(graph.edges, projected.typedDependencyGraph.edges, oldIds, newIds, excluded)) return undefined;
  for (const [previous, index] of indexes) {
    if (oldIds.get(previous) !== newIds.get(index) ||
        oldNamespace.scopeIndex.scopeOfStatement.get(previous) !== newNamespace.scopeIndex.scopeOfStatement.get(index)) return undefined;
  }
  return { compiled: projected, excludedStatementIds: excluded };
};
