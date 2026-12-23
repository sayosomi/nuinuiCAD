import { staticSourceOwnerForStatement } from "./sourceLexicalNamespaceIndex";
import type { LastGoodDslDocument } from "../document/canonicalDocument";
import { geometryValueOccurrenceKey } from "../model/geometryValueOccurrence";
import type { TypedDependencyEndpoint } from "../scalars/typedDependencyGraph";
import { createDslSemanticOccurrenceIndex, dslSemanticIdentityKey } from "./dslSemanticOccurrenceIndex";
import type { ModuleOrigin } from "./moduleMaterialization";
import type { GeometryConstConversionHeader } from "./dslGeometryConstConversionQuery";

const equal = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);

/** Prove the exact occurrence-level graph rewrite for an authored, private
 * Module onLine point. Do not treat other uses as equivalent by name. */
export const proveModuleOnLineConstBindings = (
  before: LastGoodDslDocument, after: LastGoodDslDocument, edit: GeometryConstConversionHeader
) => {
  const source = before.statements[edit.statementIndex];
  const ownerProof = before.sourceLexicalNamespace && staticSourceOwnerForStatement(before.sourceLexicalNamespace,edit.statementIndex);
  const ownerIndex = ownerProof?.boundary.kind === "module" ? ownerProof.boundary.openingStatementIndex ?? undefined : undefined;
  if (edit.construction !== "onLine" || source?.kind !== "element" || ownerIndex === undefined ||
      before.statements[ownerIndex]?.kind !== "moduleDefinition" || source.layerReference ||
      source.modifierNames?.length || !before.moduleRuntimeContext) return null;
  const owner = before.statementMap.statementIdByStatementIndex?.get(ownerIndex);
  const oldOrigins = before.moduleMaterialization?.originByRuntimeElementId;
  const newOrigins = after.moduleMaterialization?.originByRuntimeElementId;
  const oldGraph = before.typedDependencyGraph, newGraph = after.typedDependencyGraph;
  const documentId = before.moduleRuntimeContext.graph.rootDocumentId;
  if (!owner || !oldOrigins || !newOrigins || !oldGraph || !newGraph || !documentId) return null;
  const originKey = (origin?: ModuleOrigin) => origin && [
    origin.kind, origin.sourceStatementId, origin.sourceStatementIndex, origin.sourceDocumentId,
    origin.moduleDefinitionStatementId, origin.moduleDefinitionDocumentId,
    origin.callerModuleDefinitionStatementId, origin.instancePath, origin.runtimeInstancePath
  ];
  const sameOrigin = (a?: ModuleOrigin, b?: ModuleOrigin) => equal(originKey(a), originKey(b));
  const sameOwner = (origin: ModuleOrigin | undefined) =>
    origin?.kind === "moduleBody" && origin.sourceDocumentId === documentId &&
    origin.moduleDefinitionStatementId === owner && origin.instancePath.length === 1;
  const oldDraws = [...oldOrigins].filter(([, row]) => row.sourceStatementId === edit.statementId);
  const values = after.geometryValueProgram?.filter(row => row.sourceStatementId === edit.statementId) ?? [];
  if (oldDraws.length === 0 || values.length !== oldDraws.length ||
      before.geometryValueProgram?.some(row => row.sourceStatementId === edit.statementId) ||
      [...newOrigins.values()].some(row => row.sourceStatementId === edit.statementId)) return null;
  const sourceReferences = (doc: LastGoodDslDocument, map: boolean) => {
    const out: string[] = [];
    const readerBySpan = new Map<string, number | null>();
    for (const [index, statement] of doc.statements.entries()) {
      if (statement.kind !== "element" || statement.construction !== "offset" ||
          statement.type !== "offsetPoint" || statement.extractPart ||
          statement.enclosing?.statementIndex !== ownerIndex) continue;
      const args = statement.attrs.filter(arg => arg.key === "from");
      const span = args[0]?.physicalSpan;
      const segment = span?.segments[0];
      if (args.length !== 1 || args[0]?.value !== source.name ||
          span?.sourceRevision !== doc.spans.sourceMap.sourceRevision || span?.segments.length !== 1 || !segment) continue;
      const key = `${segment.from}:${segment.to}`;
      readerBySpan.set(key, readerBySpan.has(key) ? null : index);
    }
    const reads = new Set<number>();
    const delta = edit.newText.length - edit.expectedText.length;
    for (const occurrence of createDslSemanticOccurrenceIndex(doc, doc.bindingAnalysis).occurrences) {
      const identity = occurrence.identity;
      const target = identity.kind === "module" && identity.target.kind === "moduleSource" &&
        identity.target.statementId === edit.statementId;
      if (target && occurrence.kind === "declaration") continue;
      if (target) {
        if (occurrence.kind !== "reference" ||
            doc.spans.sourceMap.source.slice(occurrence.from, occurrence.to) !== source.name) return null;
        const reader = readerBySpan.get(`${occurrence.from}:${occurrence.to}`);
        if (reader === null || reader === undefined || reads.has(reader)) return null;
        reads.add(reader);
      }
      if (map && occurrence.from < edit.to && occurrence.to > edit.from) return null;
      const shift = map && occurrence.from >= edit.to ? delta : 0;
      out.push(JSON.stringify([occurrence.from + shift, occurrence.to + shift, occurrence.kind,
        dslSemanticIdentityKey(identity)]));
    }
    return { occurrences: out.sort(), readers: [...reads] };
  };
  const refs = sourceReferences(before, true);
  if (!refs || !equal(refs, sourceReferences(after, false))) return null;

  const inputs = (doc: LastGoodDslDocument) => {
    const merged = new Map(doc.geometryInputTargetsByElementId);
    for (const [id, fields] of doc.moduleGeometryRuntime?.geometryInputTargetsByRuntimeElementId ?? []) {
      merged.set(id, new Map([...(merged.get(id) ?? []), ...fields]));
    }
    return merged;
  };
  const oldInputs = inputs(before), newInputs = inputs(after);
  const oldEdges = new Set(oldGraph.edges);
  const newEdges = new Set(newGraph.edges);
  const oldElements = new Map(before.document.elements.map(e => [e.id, e]));
  const newElements = new Map(after.document.elements.map(e => [e.id, e]));
  const is = (p: TypedDependencyEndpoint, kind: string, id: string) => p.kind === kind && p.id === id;
  const stage = (p: TypedDependencyEndpoint, id: string, key: string) =>
    p.kind === "geometry-stage" && p.ownerId === id && equal(p.stagePath, [key]);
  const take = (edges: typeof oldEdges, from: (p: TypedDependencyEndpoint) => boolean,
    to: (p: TypedDependencyEndpoint) => boolean) => {
    const matches = [...edges].filter(e => from(e.from) && to(e.to));
    return matches.length === 1 && matches[0]!.kind === "geometry" && matches[0]!.requiredness === "required" &&
      !matches[0]!.reason && !matches[0]!.activation && edges.delete(matches[0]!);
  };
  const staticInstance = (index: number) => {
    const authored = before.statements[index];
    if (authored?.kind !== "moduleInstance") return false;
    const owner = before.sourceLexicalNamespace && staticSourceOwnerForStatement(before.sourceLexicalNamespace,index);
    if (!owner || owner.boundary.kind === "module") return false;
    return true;
  };
  const pairs: { drawableId: string; valueKey: string }[] = [];
  for (const [drawableId, origin] of oldDraws) {
    const draw = oldElements.get(drawableId);
    if (!sameOwner(origin) || origin.sourceStatementIndex !== edit.statementIndex ||
        draw?.type !== "lineDivisionPoint" || !draw.parentGroupId || newElements.has(drawableId) ||
        draw.placement.kind !== "distance" || !Number.isFinite(draw.placement.value)) return null;
    const parent = draw.parentGroupId;
    const instance = oldOrigins.get(parent);
    if (instance?.kind !== "moduleInstance" || instance.callerModuleDefinitionStatementId !== null ||
        instance.moduleDefinitionStatementId !== owner || instance.sourceDocumentId !== documentId ||
        !staticInstance(instance.sourceStatementIndex) || !sameOrigin(instance, newOrigins.get(parent))) return null;
    const hits = values.filter(row => equal(row.occurrence.instancePath, origin.runtimeInstancePath ?? origin.instancePath));
    if (hits.length !== 1) return null;
    const value = hits[0]!;
    const valueKey = geometryValueOccurrenceKey(value.occurrence);
    if (pairs.some(pair => pair.valueKey === valueKey) || value.sourceStatementIndex !== edit.statementIndex) return null;
    const program = value.construction;
    const endpoint = oldInputs.get(drawableId)?.get("endpoint");
    if (!endpoint || !("kind" in endpoint) || endpoint.kind !== "drawable" || oldInputs.get(drawableId)?.size !== 1 ||
        endpoint.geometryType !== "line" || endpoint.elementId !== draw.endpoint.lineId ||
        endpoint.pointKey !== draw.endpoint.endpointKey || !equal(endpoint.stagePath, ["final"]) ||
        program.kind !== "onLine" || program.line.kind !== "target" ||
        !("statementId" in program.line.target) || program.line.target.statementId !== endpoint.elementId || !equal(program.line.target.stagePath, ["final"]) ||
        program.endpointKey !== endpoint.pointKey || program.placement.kind !== "distance" ||
        program.placement.value.kind !== "numberLiteral" || program.placement.value.value !== draw.placement.value) return null;
    const guide = oldOrigins.get(endpoint.elementId);
    const guideSource = guide && before.statements[guide.sourceStatementIndex];
    if (!sameOwner(guide) || !equal(guide?.instancePath, origin.instancePath) ||
        guideSource?.enclosing?.statementIndex !== ownerIndex ||
        oldElements.get(endpoint.elementId)?.type !== "line" ||
        !sameOrigin(guide, newOrigins.get(endpoint.elementId))) return null;
    const consumers = [...oldElements.values()].filter(e => e.type === "offsetPoint" &&
      e.fromPoint?.mode === "reference" && e.fromPoint.pointId === drawableId);
    if (consumers.length !== refs.readers.length) return null;
    // Lexical declaration order is not evaluation order. The exact runtime
    // owners, stage edges and value execution position below prove the order.
    if (!Number.isFinite(value.sourceExecutionPosition) ||
        newGraph.geometryValueExecutionPositionByOccurrence.get(valueKey) !== value.executionPosition) return null;
    const occurrence = (p: TypedDependencyEndpoint) => is(p, "module-occurrence", "module-occurrence:" + parent);
    const element = (p: TypedDependencyEndpoint) => is(p, "element", drawableId);
    const immutable = (p: TypedDependencyEndpoint) => is(p, "geometry-value", valueKey);
    const guideFinal = (p: TypedDependencyEndpoint) => stage(p, endpoint.elementId, "final");
    const base = (p: TypedDependencyEndpoint) => stage(p, drawableId, "base");
    const final = (p: TypedDependencyEndpoint) => stage(p, drawableId, "final");
    if (!take(oldEdges, occurrence, element) || !take(oldEdges, element, guideFinal) ||
        !take(oldEdges, base, element) || !take(oldEdges, final, base) ||
        !take(newEdges, occurrence, immutable) || !take(newEdges, immutable, guideFinal)) return null;

    const unread = new Set(refs.readers);
    for (const { id: readId } of consumers) {
      const readOwner = oldOrigins.get(readId);
      const newRead = newElements.get(readId);
      if (!readOwner || !sameOwner(readOwner) || !equal(readOwner.instancePath, origin.instancePath) ||
          !unread.delete(readOwner.sourceStatementIndex) ||
          readOwner.sourceStatementId !== before.statementMap.statementIdByStatementIndex?.get(readOwner.sourceStatementIndex) ||
          newRead?.type !== "offsetPoint" || !sameOrigin(readOwner, newOrigins.get(readId)) ||
          oldInputs.has(readId) || newInputs.get(readId)?.size !== 1 ||
          !equal(newInputs.get(readId)?.get("fromPoint"), { kind: "geometryValue",
            occurrence: value.occurrence, geometryType: "point" })) return null;
      const consumer = (p: TypedDependencyEndpoint) => is(p, "element", readId);
      if (!take(oldEdges, consumer, final) || !take(newEdges, consumer, immutable)) return null;
      newInputs.delete(readId);
    }
    if (unread.size !== 0) return null;
    oldInputs.delete(drawableId);
    pairs.push({ drawableId, valueKey });
  }
  // Source locations shift with the header, but the other runtime owners
  // must still identify the same declarations and instance paths.
  const removed = new Set(pairs.map(pair => pair.drawableId));
  if (oldOrigins.size - removed.size !== newOrigins.size ||
      [...oldOrigins].some(([id, origin]) => !removed.has(id) && !sameOrigin(origin, newOrigins.get(id)))) return null;
  const inputKeys = (rows: typeof oldInputs) => [...rows].map(([id, fields]) =>
    JSON.stringify([id, [...fields].sort(([a], [b]) => a.localeCompare(b))])).sort();
  const memberships = (doc: LastGoodDslDocument) =>
    [...doc.document.sourceLayerMembershipsByElementId ?? []]
      .filter(([id]) => !pairs.some(pair => pair.drawableId === id))
      .map(entry => JSON.stringify(entry)).sort();
  const orderedEdges = (edges: typeof oldEdges) => [...edges].map(e => JSON.stringify(e));
  return equal(memberships(before), memberships(after)) &&
    equal(inputKeys(oldInputs), inputKeys(newInputs)) &&
    equal(orderedEdges(oldEdges), orderedEdges(newEdges)) &&
    equal(oldGraph.cycles, newGraph.cycles) && equal(oldGraph.transformationPlans, newGraph.transformationPlans)
    ? pairs : null;
};
