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

/** Before scalar lowering, admit only authored required-Record collection
 * trees whose declarations and every literal member have the same nominal
 * owner. The later projection still has to join the actual lowered edges;
 * this proof merely permits the binder's typed field seeds. */
export const hasAuthoredRecordIterationSource = (
  sources: ReadonlyMap<string, GenericArrayValueSemantic>,
  records: RecordSemanticAnalysis | null | undefined,
  sourceValueId: string,
  typeIdentity: string
): boolean => {
  const active = new Set<string>(), complete = new Set<string>();
  let hasLiteral = false;
  const nominal = (value: NonNullable<GenericArrayValueSemantic["value"]>) =>
    value.valueType.elementType.kind === "record" && value.valueType.elementType.identity === typeIdentity;
  const declaration = (id: string): boolean => {
    if (active.has(id)) return false;
    if (complete.has(id)) return true;
    const source = sources.get(id);
    if (!source?.value || source.ownerModuleDefinitionStatementIndex !== null || !nominal(source.value)) return false;
    active.add(id);
    const result = visit(source.value, source, { ordinal: 0 });
    active.delete(id);
    if (result) complete.add(id);
    return result;
  };
  const visit = (value: DslArraySemanticValue<GenericArraySourceTarget>,
    source: GenericArrayValueSemantic, cursor: { ordinal: number }): boolean => {
    if (!nominal(value)) return false;
    switch (value.kind) {
      case "alias": return declaration(value.targetValueId);
      case "none": return true;
      case "literal": {
        hasLiteral = true;
        return recordIterationLiteralMembers(source.statementId, value, records,
          typeIdentity, false, cursor.ordinal++) !== null;
      }
      case "if": return visit(value.thenValue, source, cursor) && visit(value.elseValue, source, cursor);
      case "match": return value.arms.length > 0 && value.arms.every(arm => visit(arm.value, source, cursor));
      case "coalesce": return visit(value.left, source, cursor) && visit(value.right, source, cursor);
      default: return false;
    }
  };
  return declaration(sourceValueId) && hasLiteral;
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
  typeIdentity: string,
  route: "selected" | "selected-or-static-alias" | "ordered-root" = "selected",
  authoredAliasTargetId: (targetId: string, authored: RecordIterationAuthoredArray) => string = targetId => targetId
): ScalarProgramCollection[] | null => {
  const nodes = new Map(values.map(value => [value.valueId, value]));
  const projected = new Map<string, ScalarProgramCollection>();
  const active = new Set<string>(), completed = new Set<string>();
  let selectedControl = false;
  let staticAliasProof = route === "selected-or-static-alias";
  const declaration = (id: string): boolean => {
    if (active.has(id)) return false;
    if (completed.has(id)) return true;
    const node = nodes.get(id), authored = declarations.get(id);
    if (!node) return false;
    // A static whole-array alias is authorized only by exact required
    // declarations, not by an incidental lowered alias or a selected branch.
    if (!authored?.source.value || authored.source.declaredValueType.kind !== "array" ||
        authored.source.valueType.elementType.kind !== "record" ||
        authored.source.valueType.elementType.identity !== typeIdentity ||
        (authored.source.value.kind !== "alias" && authored.source.value.kind !== "literal")) staticAliasProof = false;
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
      case "alias": {
        if (node.kind !== "alias") return false;
        if (staticAliasProof && node.targetValueId !== authoredAliasTargetId(semantic.targetValueId, authored)) staticAliasProof = false;
        return (route !== "ordered-root" || node.targetValueId === semantic.targetValueId) &&
          declaration(node.targetValueId);
      }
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
  const source = declarations.get(sourceValueId)?.source.value;
  if (!declaration(sourceValueId)) return null;
  // Static aliases use the same actual literal roster as direct iteration;
  // do not label them as conditionally selected sources.
  const staticAlias = route === "selected-or-static-alias" && staticAliasProof && source?.kind === "alias" && projected.size === 1;
  if (!selectedControl && route !== "ordered-root" && !staticAlias) return null;
  return values.map(node => projected.get(node.valueId) ?? node);
};
