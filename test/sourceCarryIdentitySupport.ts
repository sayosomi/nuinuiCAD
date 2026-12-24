import { bindingIdForStableStatementId, moduleCarryBindingIdFor, type CompiledDslDocument } from "@nuinuicad/nui-language";

/** Locate runtime carry identities from the independently selected authored
 * declaration and materialized owner, never a display spelling in an ID.
 * Test probes may select by human-readable source name; the identity itself
 * must be the exact lexical binding, scoped to the concrete Module instance. */
export const sourceCarryBindingIds = (doc: CompiledDslDocument, name: string): ReadonlySet<string> => {
  const ids = new Set<string>();
  for (const element of doc.document?.elements ?? []) {
    if (element.type !== "forGroup" || !element.carries?.some(carry => carry.name === name)) continue;
    const origin=doc.moduleMaterialization?.originByRuntimeElementId.get(element.id);
    const sourceIndex=origin?.kind==="moduleBody"?origin.sourceStatementIndex:
      [...doc.statementMap?.elementIdByStatementIndex ?? []].find(([,id])=>id===element.id)?.[0];
    const namespace=origin?.kind==="moduleBody" && origin.sourceDocumentId
      ? doc.moduleRuntimeContext?.documentFor(origin.sourceDocumentId)?.sourceLexicalNamespace ?? doc.sourceLexicalNamespace
      : doc.sourceLexicalNamespace;
    const candidates=namespace?.allDeclarations.filter(declaration=>declaration.kind==="carry" &&
      declaration.statementIndex===sourceIndex && declaration.name===name)??[];
    if(candidates.length!==1)throw Error("cannot prove authored carry "+name+" for "+element.id);
    const binding=bindingIdForStableStatementId(candidates[0]!.statementId);
    ids.add(origin?.kind==="moduleBody"?moduleCarryBindingIdFor(origin.runtimeInstancePath??origin.instancePath,binding):binding);
  }
  return ids;
};
