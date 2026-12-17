import { materializedRuntimeElementId, type ModuleMaterialization } from "@nuinuicad/nui-language";
import type { ModuleLoopInspectionBatchSelector } from "../scalars/localLoopInspectionPayload";

type Origin = NonNullable<ReturnType<ModuleMaterialization["originByRuntimeElementId"]["get"]>>;
type Definition = { documentId: string | null; statementId: string };

export type ModuleLoopMaterializationCensus = {
  definition: Definition;
  loopStatementId: string;
  instances: readonly { instanceId: string; definition: Definition }[];
};

const definitionOf = (origin: Origin): Definition | undefined => {
  const identity = origin.moduleDefinitionIdentity;
  const documentId = origin.moduleDefinitionDocumentId;
  const statementId = origin.moduleDefinitionStatementId;
  if (!statementId || (documentId !== undefined || identity !== undefined) &&
      (!documentId || identity?.documentId !== documentId || identity.localIdentity !== statementId)) return;
  return {documentId: documentId ?? null, statementId};
};

const maxBytes = 1_048_576;
const encoder = new TextEncoder();
const jsonBytes = (value: unknown) => encoder.encode(JSON.stringify(value)).length;

const sameDefinition = (a: Definition, b: Definition) =>
  a.documentId === b.documentId && a.statementId === b.statementId;
const samePath = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((part, index) => part === b[index]);

/** Request-only proof from the compiler's exact runtime origins, not the submitted member list. */
export function moduleLoopMaterializationCensus(
  materialization: ModuleMaterialization, selector: ModuleLoopInspectionBatchSelector
): ModuleLoopMaterializationCensus | undefined {
  const { originByRuntimeElementId: origins, instanceBaseGeometrySnapshots: snapshots } = materialization;
  if (snapshots.length > 256 || selector.instances.length > snapshots.length) return;
  const selected = selector.instances[0];
  const template = selected && origins.get(selected.ownerElementId);
  if (template?.kind !== "moduleBody") return;
  const definition = definitionOf(template);
  const loopStatementId = template.sourceStatementId;
  const matchesTemplate = (origin: Origin) => origin.sourceStatementId === loopStatementId &&
    origin.sourceStatementIndex === template.sourceStatementIndex &&
    origin.sourceDocumentId === template.sourceDocumentId &&
    (origin.sourceDocumentId === undefined || (origin.sourceIdentity?.documentId === origin.sourceDocumentId &&
      origin.sourceIdentity?.localIdentity === loopStatementId));
  if (!definition || !loopStatementId || !matchesTemplate(template) ||
      (definition.documentId !== null && definition.documentId !== template.sourceDocumentId)) return;
  // Selector was normalized at admission. Account for the wire proof in the
  // same 1 MiB request envelope, charging each bounded row before retention.
  let remainingBytes = maxBytes - jsonBytes(selector);
  if (definition.statementId.length + (definition.documentId?.length ?? 0) + loopStatementId.length >
      remainingBytes) return;
  remainingBytes -= jsonBytes({definition, loopStatementId, instances: []});
  if (remainingBytes < 0) return;
  const requested = new Map(selector.instances.map(member => [member.moduleInstanceId, member.ownerElementId]));
  if (requested.size !== selector.instances.length) return;

  const seen = new Set<string>();
  const instances: { instanceId: string; definition: Definition }[] = [];
  let remainingPath = 20_000;
  for (const {instanceId, instancePath: path} of snapshots) {
    const instance = origins.get(instanceId);
    const instanceDefinition = instance && definitionOf(instance);
    if (seen.has(instanceId) || instance?.kind !== "moduleInstance" || !instanceDefinition ||
        !path?.length || path.length > 256 || (remainingPath -= path.length) < 0 ||
        !samePath(path, instance.runtimeInstancePath ?? instance.instancePath) ||
        path.reduce((length, part) => length + part.length, 0) > instanceId.length ||
        materializedRuntimeElementId("moduleInstance", path) !== instanceId) return;
    const minimumSize = instanceId.length + instanceDefinition.statementId.length +
      (instanceDefinition.documentId?.length ?? 0);
    if (minimumSize > remainingBytes) return;
    const entry = {instanceId, definition: instanceDefinition};
    if ((remainingBytes -= jsonBytes(entry) + Number(instances.length > 0)) < 0) return;
    seen.add(instanceId);
    instances.push(entry);
    if (!sameDefinition(definition, instanceDefinition)) continue;

    const requestedOwner = requested.get(instanceId);
    if (!requestedOwner || path.reduce((length, part) => length + part.length, loopStatementId.length) >
        requestedOwner.length) return;
    const ownerId = materializedRuntimeElementId("moduleBody", [...path, loopStatementId]);
    const origin = origins.get(ownerId);
    const ownerDefinition = origin && definitionOf(origin);
    if (origin?.kind !== "moduleBody" || !ownerDefinition || !sameDefinition(definition, ownerDefinition) ||
        !matchesTemplate(origin) || !samePath(path, origin.runtimeInstancePath ?? origin.instancePath) ||
        requestedOwner !== ownerId) return;
    requested.delete(instanceId);
  }
  if (requested.size !== 0) return;
  return {definition, loopStatementId, instances};
}
