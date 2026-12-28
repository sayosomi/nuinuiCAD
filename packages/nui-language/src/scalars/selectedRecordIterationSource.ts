import type { GenericArrayValueSemantic, GenericArraySourceTarget } from "../dsl/geometryArraySemanticAnalysis";
import type { DslArraySemanticValue } from "../dsl/geometryArraySemantics";
import type { RecordSemanticAnalysis } from "../dsl/recordSemanticAnalysis";
import { recordIterationLiteralMembers, recordValueCollectionIdFor } from "./recordScalarLowering";
import type { ScalarProgramCollection } from "./scalarProgram";

export type RecordIterationAuthoredArray = {
  valueId: string;
  source: GenericArrayValueSemantic;
  path: readonly string[];
  records: RecordSemanticAnalysis | null | undefined;
};

/** Join actual lowered collection edges to the authored semantic arrays.
 * Aliases reset the literal ordinal at their own declaration; branches keep
 * the declaration's authored visitation order, including empty literals.
 * Publish only a fully proved selected-source graph; ordinary array consumers
 * retain their existing projection if this source is not a nominal frame. */
export const projectSelectedRecordIterationSource = (
  values: readonly ScalarProgramCollection[],
  declarations: ReadonlyMap<string, RecordIterationAuthoredArray>,
  sourceValueId: string,
  typeIdentity: string
): ScalarProgramCollection[] | null => {
  const nodes = new Map(values.map(value => [value.valueId, value]));
  const projected = new Map<string, ScalarProgramCollection>();
  const active = new Set<string>(), completed = new Set<string>();
  let selectedControl = false;
  const declaration = (id: string): boolean => {
    if (active.has(id)) return false;
    if (completed.has(id)) return true;
    const node = nodes.get(id), authored = declarations.get(id);
    if (!node) return false;
    active.add(id);
    const result = authored?.source.value
      ? visit(id, authored.source.value, authored, { ordinal: 0 })
      : node.kind === "alias" && declaration(node.targetValueId);
    active.delete(id);
    if (result) completed.add(id);
    return result;
  };
  const visit = (id: string, semantic: DslArraySemanticValue<GenericArraySourceTarget>,
    authored: RecordIterationAuthoredArray, cursor: { ordinal: number }): boolean => {
    const node = nodes.get(id);
    if (!node || node.kind !== semantic.kind) return false;
    switch (semantic.kind) {
      case "alias": return node.kind === "alias" && declaration(node.targetValueId);
      case "none": return node.kind === "none";
      case "if":
        selectedControl = true;
        return node.kind === "if" && visit(node.thenValueId, semantic.thenValue, authored, cursor) &&
          visit(node.elseValueId, semantic.elseValue, authored, cursor);
      case "match":
        selectedControl = true;
        return node.kind === "match" && node.arms.length === semantic.arms.length &&
          semantic.arms.every((arm, index) => node.arms[index]?.label === arm.label &&
            visit(node.arms[index]!.valueId, arm.value, authored, cursor));
      case "coalesce":
        selectedControl = true;
        return node.kind === "coalesce" && visit(node.leftValueId, semantic.left, authored, cursor) &&
          visit(node.rightValueId, semantic.right, authored, cursor);
      case "literal": {
        if (node.kind !== "literal") return false;
        const ordinal = cursor.ordinal++;
        const members = recordIterationLiteralMembers(authored.source.statementId, semantic, authored.records, typeIdentity, false, ordinal);
        if (!members || members.length !== node.members.length) return false;
        const refs = members.flatMap(member => {
          if (member.kind !== "record") return [];
          const targetValueId = recordValueCollectionIdFor(authored.path, member.value.statementId);
          if (!nodes.has(targetValueId)) return [];
          const existing = node.members[member.ordinal];
          if (existing?.kind === "recordReference" && (existing.targetValueId !== targetValueId || existing.typeIdentity !== typeIdentity) ||
              existing?.kind !== "recordReference" && (existing?.kind !== "record" || existing.typeIdentity !== typeIdentity)) return [];
          return [{kind:"recordReference" as const,typeIdentity,targetValueId,origin:member.inline?"inline" as const:"named" as const}];
        });
        if (refs.length !== members.length) return false;
        projected.set(id, { ...node, members: refs });
        return true;
      }
      default: return false;
    }
  };
  if (!declaration(sourceValueId) || !selectedControl) return null;
  return values.map(node => projected.get(node.valueId) ?? node);
};
