import {
  containerMembershipDeclarationFor, selectContainerDeclarationTemplates,
  type CompiledDslDocument, type ContainerMembershipDeclaration,
  type ContainerTemplateMembershipContext, type ContainerTemplateMembershipSelection,
  type DslCanvasRevealContainerDeclarationTarget
} from "@nuinuicad/nui-language";

/** Graph-owned membership is read-only Source navigation data. Unlike the
 * ordinary selection projection, its declaration has no Canvas ElementId.
 * Template ranks also contain enclosing forGroup templates, so they must
 * survive the JSON bridge independently of the ordered drawable members. */
type WireContext = Omit<ContainerTemplateMembershipContext, "selection"> & {
  selection: Omit<ContainerTemplateMembershipContext["selection"], "templateRanks">;
};

export type ContainerRevealProjection = {
  declaration: ContainerMembershipDeclaration;
  contexts: readonly WireContext[];
  /** The compiler's shared execution roster is transported once per request. */
  templateRanks: readonly (readonly [string, number])[];
};

export const projectContainerReveal = (
  compiled: CompiledDslDocument, target: DslCanvasRevealContainerDeclarationTarget
): ContainerRevealProjection | null => {
  const selection = selectContainerDeclarationTemplates(compiled, containerMembershipDeclarationFor(target));
  if (selection.status !== "ready") return null;
  const ranks = selection.contexts[0]?.selection.templateRanks;
  if (selection.contexts.some(context => context.selection.templateRanks !== ranks)) return null;
  return {
    declaration: selection.declaration,
    templateRanks: ranks ? [...ranks] : [],
    contexts: selection.contexts.map(context => ({
      ...context,
      selection: { status: "ready", members: context.selection.members }
    }))
  };
};

const nonEmptyString = (value: unknown): value is string => typeof value === "string" && value.length > 0;

/** Reject incorrect wire shape before restoring the compiler's rank map.
 * Identity/currentness of the request itself is proved by the ordinary
 * Canvas navigation authority; this is never a Source editing authority. */
export const decodeContainerReveal = (
  target: DslCanvasRevealContainerDeclarationTarget, projection: ContainerRevealProjection | undefined
): Extract<ContainerTemplateMembershipSelection, { status: "ready" }> | null => {
  const expected = containerMembershipDeclarationFor(target);
  const declaration = projection?.declaration;
  if (!declaration || declaration.kind !== expected.kind || declaration.statementId !== expected.statementId ||
      declaration.statementIndex !== expected.statementIndex || declaration.documentId !== expected.documentId ||
      !Array.isArray(projection?.contexts) || !Array.isArray(projection.templateRanks)) return null;
  const ranks = new Map<string, number>();
  const rankValues = new Set<number>();
  for (const entry of projection.templateRanks) {
    if (!Array.isArray(entry) || entry.length !== 2 || !nonEmptyString(entry[0]) ||
        !Number.isSafeInteger(entry[1]) || entry[1] < 0 || ranks.has(entry[0]) || rankValues.has(entry[1])) return null;
    ranks.set(entry[0], entry[1]);
    rankValues.add(entry[1]);
  }
  const owners = new Set<string>();
  const paths = new Set<string>();
  const contexts: ContainerTemplateMembershipContext[] = [];
  for (const context of projection.contexts) {
    if (!context || !Array.isArray(context.instancePath) || !context.instancePath.every(nonEmptyString) ||
        context.frameOwnerTemplateId !== undefined && !nonEmptyString(context.frameOwnerTemplateId) ||
        (context.frameOwnerTemplateId === undefined) !== (context.instancePath.length === 0) ||
        context.selection?.status !== "ready" || !Array.isArray(context.selection.members)) return null;
    const path = JSON.stringify(context.instancePath);
    if (paths.has(path) || context.frameOwnerTemplateId !== undefined && owners.has(context.frameOwnerTemplateId)) return null;
    paths.add(path);
    if (context.frameOwnerTemplateId !== undefined) owners.add(context.frameOwnerTemplateId);
    const members = new Set<string>();
    for (const member of context.selection.members) {
      if (!member || !nonEmptyString(member.templateElementId) || members.has(member.templateElementId) ||
          !ranks.has(member.templateElementId) || member.owner?.runtimeElementId !== member.templateElementId ||
          !member.source || !member.source.atom || !nonEmptyString(member.source.atom.statementId) ||
          !Number.isSafeInteger(member.source.atom.statementIndex) || member.source.atom.statementIndex < 0 ||
          !["drawable", "moduleInstance", "publicMember"].includes(member.source.atom.kind) ||
          member.source.atom.kind === "publicMember" && !nonEmptyString(member.source.atom.memberName) ||
          (expected.kind === "geometrySet"
            ? !("via" in member.source) || !Array.isArray(member.source.via) ||
              member.source.via[0]?.groupStatementId !== expected.statementId ||
              !member.source.via.every((step: { groupStatementId: string; selectorIndex: number }) =>
                step && nonEmptyString(step.groupStatementId) && Number.isSafeInteger(step.selectorIndex) && step.selectorIndex >= 0)
            : !("kind" in member.source) || member.source.kind !== "namespace" ||
              member.source.namespaceStatementId !== expected.statementId)) return null;
      members.add(member.templateElementId);
    }
    contexts.push({ ...context, selection: { ...context.selection, templateRanks: ranks } });
  }
  return { status: "ready", declaration, contexts };
};
