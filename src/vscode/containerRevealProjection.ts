import {
  containerMembershipDeclarationFor, createContainerDeclarationTemplatesLookup,
  type CompiledDslDocument, type ContainerMembershipDeclaration,
  type ContainerTemplateMembershipContext, type ContainerTemplateMembershipSelection,
  type DslCanvasRevealContainerDeclarationTarget, type DrawableSourceMember, type SourceOwner, type ModuleOrigin
} from "@nuinuicad/nui-language";
import type { DuplicateSnapshotRuntimeSourceOwner } from "../commands/commandTypes";
import type { VscodeMultiDocumentCanvasRuntimePresentation } from "./multiDocumentRuntimeTransport";
import {prepareBelongingRangeTemplateInventory,type BelongingRangeTemplateInventory,type BelongingRangeStructuralScope} from "../model/belongingRangeSelection";
import type {DrawableTemplateOwner} from "@nuinuicad/nui-language";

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

type MembershipSelectionCache = {
  materialization: CompiledDslDocument["moduleMaterialization"];
  statementMap: CompiledDslDocument["statementMap"];
  namespace: CompiledDslDocument["sourceLexicalNamespace"];
  context: CompiledDslDocument["moduleRuntimeContext"];
  lookup: ReturnType<typeof createContainerDeclarationTemplatesLookup>;
  selections: Map<string, ContainerTemplateMembershipSelection>;
  published?: ContainerRevealMembershipAuthority;
};
const membershipByCompiled = new WeakMap<CompiledDslDocument, MembershipSelectionCache>();
const membershipCacheFor = (compiled: CompiledDslDocument) => {
  let cached = membershipByCompiled.get(compiled);
  if (!cached || cached.materialization !== compiled.moduleMaterialization ||
      cached.statementMap !== compiled.statementMap || cached.namespace !== compiled.sourceLexicalNamespace ||
      cached.context !== compiled.moduleRuntimeContext) {
    cached = { materialization: compiled.moduleMaterialization, statementMap: compiled.statementMap,
      namespace: compiled.sourceLexicalNamespace, context: compiled.moduleRuntimeContext,
      lookup: createContainerDeclarationTemplatesLookup(compiled), selections: new Map() };
    membershipByCompiled.set(compiled, cached);
  }
  return cached;
};
const membershipFor = (cached: MembershipSelectionCache, declaration: ContainerMembershipDeclaration) => {
  const key = JSON.stringify([declaration.documentId ?? null, declaration.kind, declaration.statementId, declaration.statementIndex]);
  if (!cached.selections.has(key)) cached.selections.set(key, cached.lookup(declaration));
  return cached.selections.get(key)!;
};

/** Independent canonical association in the graph publication. Full Source
 * owners are already transported in sourceOwnership, so this receipt only
 * records the declaration, exact ordered contexts/members and shared ranks. */
type CanonicalMembershipContext = {
  instancePath: readonly string[];
  frameOwnerTemplateId?: string;
  scopeControlTemplateIds?: readonly string[]|null;
  members: readonly { templateElementId: string; source: DrawableSourceMember }[];
};
export type ContainerRevealMembershipAuthority = {
  rootDocumentId: string;
  graphRevision: number;
  rootSourceRevision: number;
  templateRanks: readonly (readonly [string, number])[];
  declarations: readonly { declaration: ContainerMembershipDeclaration; name?:string; qualifiedName?:string; contexts: readonly CanonicalMembershipContext[] }[];
  /** The same exact published membership now serves Canvas reverse lookup.
   * No Source text or extra drawable owner IDs cross the bridge. */
  structuralScopesByTemplateId?:readonly (readonly [string,readonly BelongingRangeStructuralScope[]|null])[];
};

export const containerRevealMembershipAuthorityFor = (
  compiled: CompiledDslDocument, rootDocumentId: string, graphRevision: number, rootSourceRevision: number
): ContainerRevealMembershipAuthority | undefined => {
  const documentId = compiled.moduleRuntimeContext?.rootDocumentId;
  if (!documentId || documentId !== rootDocumentId ||
      compiled.spans.sourceMap.sourceRevision !== rootSourceRevision) return undefined;
  const cached = membershipCacheFor(compiled);
  if (cached.published?.rootDocumentId === rootDocumentId && cached.published.graphRevision === graphRevision &&
      cached.published.rootSourceRevision === rootSourceRevision) return cached.published;
  let ranks: ReadonlyMap<string, number> | undefined;
  const plans: ContainerRevealMembershipAuthority["declarations"][number][] = [];
  const templates=prepareBelongingRangeTemplateInventory(compiled,declaration=>membershipFor(cached,declaration));
  if(!templates)return undefined;
  for (const {selection,name,qualifiedName,scopeControlsByContext} of templates.entries) {
    const rank = selection.contexts[0]?.selection.templateRanks;
    if (selection.contexts.some(context => context.selection.templateRanks !== rank) || (rank && ranks && rank !== ranks)) return undefined;
    ranks ??= rank;
    plans.push({ declaration: selection.declaration,name,qualifiedName,contexts: selection.contexts.map((context,index) => ({
      instancePath: context.instancePath, ...(context.frameOwnerTemplateId ? { frameOwnerTemplateId: context.frameOwnerTemplateId } : {}),
      scopeControlTemplateIds:scopeControlsByContext[index]??null,
      members: context.selection.members.map(({templateElementId,source})=>({templateElementId,source}))
    })) });
  }
  cached.published = { rootDocumentId, graphRevision, rootSourceRevision,
    templateRanks: ranks ? [...ranks] : [], declarations: plans,structuralScopesByTemplateId:[...templates.structuralScopesByTemplateId] };
  return cached.published;
};

export const projectContainerReveal = (
  compiled: CompiledDslDocument, target: DslCanvasRevealContainerDeclarationTarget
): ContainerRevealProjection | null => {
  const selection = membershipFor(membershipCacheFor(compiled), containerMembershipDeclarationFor(target));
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

type CurrentContainerRevealAuthority = Pick<VscodeMultiDocumentCanvasRuntimePresentation,
  "rootDocumentId" | "graphRevision" | "rootSourceRevision" | "sourceOwnership" | "revealMaterialization" | "containerRevealMembership">;
const samePath = (left: readonly string[] | undefined, right: readonly string[] | undefined) =>
  left === undefined || right === undefined ? left === right :
    left.length === right.length && left.every((part,index)=>part===right[index]);
const sourceIdentityKey = (source: SourceOwner["source"] | DuplicateSnapshotRuntimeSourceOwner["source"]) =>
  source ? [source.kind,source.documentId,source.kind==="root-current"?source.sourceRevision:source.savedSourceFingerprint] : null;
const qualifiedIdentityKey = (identity: SourceOwner["sourceIdentity"] | DuplicateSnapshotRuntimeSourceOwner["sourceIdentity"] | null) =>
  identity ? [identity.documentId,identity.localIdentity] : null;
// Request rows cross a JSON boundary. Validate the nested optional provenance
// before key comparison; malformed presence must not masquerade as absence.
const wireObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const wireSourceIdentity = (value: unknown) => wireObject(value) &&
  nonEmptyString(value.documentId) && (value.kind === "root-current"
    ? Number.isSafeInteger(value.sourceRevision)
    : value.kind === "dependency-saved" && nonEmptyString(value.savedSourceFingerprint));
const wireQualifiedIdentity = (value: unknown) => wireObject(value) &&
  nonEmptyString(value.documentId) && nonEmptyString(value.localIdentity);
const wireLocation = (value: unknown) => wireObject(value) &&
  wireSourceIdentity(value.source) && wireObject(value.range) &&
  Number.isSafeInteger(value.range.from) && Number.isSafeInteger(value.range.to);
const wireOptional = (value: unknown, valid: (value: unknown) => boolean) =>
  value === undefined || valid(value);
const wirePath = (value: unknown) => Array.isArray(value) && value.every(nonEmptyString);
const wireProvenance = (value: Record<string, unknown>) =>
  wireOptional(value.sourceDocumentId, nonEmptyString) &&
  wireOptional(value.sourceIdentity, wireQualifiedIdentity) &&
  wireOptional(value.source, wireSourceIdentity) &&
  wireOptional(value.sourceLocation, wireLocation);
const wireOrigin = (value: unknown) => wireObject(value) &&
  wireProvenance(value) && wirePath(value.instancePath) &&
  wireOptional(value.runtimeInstancePath, wirePath) &&
  wireOptional(value.moduleDefinitionDocumentId, nonEmptyString) &&
  wireOptional(value.moduleDefinitionIdentity, wireQualifiedIdentity) &&
  wireOptional(value.callerModuleDefinitionDocumentId, value => value === null || nonEmptyString(value)) &&
  wireOptional(value.callerModuleDefinitionIdentity, value => value === null || wireQualifiedIdentity(value));
const wireOwner = (value: unknown) => wireObject(value) && wireProvenance(value) &&
  wireObject(value.statement) && wireObject(value.statement.range) &&
  Number.isSafeInteger(value.statement.statementIndex) && Number.isSafeInteger(value.statement.sourceRevision) &&
  Number.isSafeInteger(value.statement.range.startLine) && Number.isSafeInteger(value.statement.range.endLine) &&
  wireOptional(value.origin, wireOrigin);
const ownerKey = (owner: SourceOwner | DuplicateSnapshotRuntimeSourceOwner) => [
  owner.runtimeElementId, owner.kind, owner.sourceStatementId, owner.sourceStatementIndex,
  owner.statement.statementIndex, owner.statement.sourceRevision, owner.statement.range.startLine, owner.statement.range.endLine,
  owner.sourceDocumentId ?? null, qualifiedIdentityKey(owner.sourceIdentity),sourceIdentityKey(owner.source),
  owner.sourceLocation ? [sourceIdentityKey(owner.sourceLocation.source),owner.sourceLocation.range.from,owner.sourceLocation.range.to] : null
];
const originKey = (origin: ModuleOrigin | undefined) => origin ? [
  origin.kind, origin.sourceStatementId, origin.sourceStatementIndex, origin.moduleDefinitionStatementId,
  origin.callerModuleDefinitionStatementId, origin.instancePath,origin.runtimeInstancePath ?? null,
  origin.sourceDocumentId ?? null,qualifiedIdentityKey(origin.sourceIdentity),sourceIdentityKey(origin.source),
  origin.sourceLocation ? [sourceIdentityKey(origin.sourceLocation.source),origin.sourceLocation.range.from,origin.sourceLocation.range.to] : null,
  origin.moduleDefinitionDocumentId ?? null,qualifiedIdentityKey(origin.moduleDefinitionIdentity),
  origin.callerModuleDefinitionDocumentId ?? null,qualifiedIdentityKey(origin.callerModuleDefinitionIdentity)
] : null;
const memberSourceKey = (source: DrawableSourceMember) => [
  source.atom.kind,source.atom.statementId,source.atom.statementIndex,
  source.atom.kind==="publicMember"?source.atom.memberName:null,
  "via" in source ? source.via.map(step=>[step.groupStatementId,step.selectorIndex]) :
    source.kind==="namespace"?["namespace",source.namespaceStatementId]:
    source.kind==="operation"?["operation",source.operationStatementId]:["instance",source.instanceStatementId]
];
const sameDeclaration=(left:ContainerMembershipDeclaration,right:ContainerMembershipDeclaration)=>
  left.kind===right.kind&&left.statementId===right.statementId&&left.statementIndex===right.statementIndex&&left.documentId===right.documentId;

/** Reject incorrect wire shape before restoring the compiler's rank map.
 * Identity/currentness of the request itself is proved by the ordinary
 * Canvas navigation authority; this is never a Source editing authority. */
export const decodeContainerReveal = (
  target: DslCanvasRevealContainerDeclarationTarget, projection: ContainerRevealProjection | undefined,
  current?: CurrentContainerRevealAuthority
): Extract<ContainerTemplateMembershipSelection, { status: "ready" }> | null => {
  const expected = containerMembershipDeclarationFor(target);
  const authority = current?.containerRevealMembership, ownership = current?.sourceOwnership;
  if (!authority || !ownership || target.documentId !== current.rootDocumentId ||
      authority.rootDocumentId !== current.rootDocumentId || authority.graphRevision !== current.graphRevision ||
      authority.rootSourceRevision !== current.rootSourceRevision || ownership.rootDocumentId !== current.rootDocumentId ||
      ownership.graphRevision !== current.graphRevision || ownership.rootSourceRevision !== current.rootSourceRevision) return null;
  const plans = authority.declarations.filter(plan=>sameDeclaration(plan.declaration,expected));
  const canonical = plans.length===1?plans[0]:undefined;
  if(!canonical)return null;
  const currentOwners = new Map<string,DuplicateSnapshotRuntimeSourceOwner>();
  for(const owner of ownership.owners){
    if(currentOwners.has(owner.runtimeElementId))return null;
    currentOwners.set(owner.runtimeElementId,owner);
  }
  const declaration = projection?.declaration;
  if (!declaration || declaration.kind !== expected.kind || declaration.statementId !== expected.statementId ||
      declaration.statementIndex !== expected.statementIndex || declaration.documentId !== expected.documentId ||
      !Array.isArray(projection?.contexts) || !Array.isArray(projection.templateRanks) ||
      projection.contexts.length !== canonical.contexts.length ||
      JSON.stringify(projection.templateRanks) !== JSON.stringify(authority.templateRanks)) return null;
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
  for (const [contextIndex,context] of projection.contexts.entries()) {
    const canonicalContext=canonical.contexts[contextIndex]!;
    if (!context || !Array.isArray(context.instancePath) || !context.instancePath.every(nonEmptyString) ||
        context.frameOwnerTemplateId !== undefined && !nonEmptyString(context.frameOwnerTemplateId) ||
        (expected.kind==="moduleInstance"?context.frameOwnerTemplateId===undefined:
          (context.frameOwnerTemplateId === undefined) !== (context.instancePath.length === 0)) ||
        !samePath(context.instancePath,canonicalContext.instancePath) || context.frameOwnerTemplateId!==canonicalContext.frameOwnerTemplateId ||
        context.selection?.status !== "ready" || !Array.isArray(context.selection.members) ||
        context.selection.members.length!==canonicalContext.members.length) return null;
    if(context.frameOwnerTemplateId!==undefined){
      const owner=currentOwners.get(context.frameOwnerTemplateId);
      const origin=current.revealMaterialization?.originByRuntimeElementId.get(context.frameOwnerTemplateId);
      if(owner?.kind!=="moduleInstance"||origin?.kind!=="moduleInstance"||
        !samePath(expected.kind==="moduleInstance"?(origin.runtimeInstancePath??origin.instancePath).slice(0,-1):
          origin.runtimeInstancePath??origin.instancePath,context.instancePath)||
        owner.sourceStatementId!==origin.sourceStatementId||owner.sourceStatementIndex!==origin.sourceStatementIndex||
        (expected.kind==="moduleInstance"&&(owner.sourceStatementId!==expected.statementId||
          owner.sourceStatementIndex!==expected.statementIndex||owner.sourceDocumentId!==expected.documentId)))return null;
    }
    const path = JSON.stringify(context.instancePath);
    if (paths.has(path) || context.frameOwnerTemplateId !== undefined && owners.has(context.frameOwnerTemplateId)) return null;
    paths.add(path);
    if (context.frameOwnerTemplateId !== undefined) owners.add(context.frameOwnerTemplateId);
    const members = new Set<string>();
    for (const [memberIndex,member] of context.selection.members.entries()) {
      const canonicalMember=canonicalContext.members[memberIndex]!;
      const owner=currentOwners.get(member?.templateElementId);
      if (!member || !nonEmptyString(member.templateElementId) || members.has(member.templateElementId) ||
          !ranks.has(member.templateElementId) || member.owner?.runtimeElementId !== member.templateElementId ||
          !wireOwner(member.owner) || !wireObject(member.source) || !wireObject(member.source.atom) || !nonEmptyString(member.source.atom.statementId) ||
          !Number.isSafeInteger(member.source.atom.statementIndex) || member.source.atom.statementIndex < 0 ||
          !["drawable", "moduleInstance", "publicMember"].includes(member.source.atom.kind) ||
          member.source.atom.kind === "publicMember" && !nonEmptyString(member.source.atom.memberName) ||
          (expected.kind === "geometrySet"
            ? !("via" in member.source) || !Array.isArray(member.source.via) ||
              member.source.via[0]?.groupStatementId !== expected.statementId ||
              !member.source.via.every((step: { groupStatementId: string; selectorIndex: number }) =>
                step && nonEmptyString(step.groupStatementId) && Number.isSafeInteger(step.selectorIndex) && step.selectorIndex >= 0)
            : "via" in member.source || !("kind" in member.source) || (expected.kind==="namespace"
              ? member.source.kind !== "namespace" || member.source.namespaceStatementId !== expected.statementId
              : member.source.kind !== "instance" || member.source.instanceStatementId !== expected.statementId))) return null;
      if(!owner || member.templateElementId!==canonicalMember.templateElementId ||
        JSON.stringify(memberSourceKey(member.source))!==JSON.stringify(memberSourceKey(canonicalMember.source))||
        JSON.stringify(ownerKey(member.owner))!==JSON.stringify(ownerKey(owner))||
        JSON.stringify(originKey(member.owner.origin))!==JSON.stringify(originKey(current.revealMaterialization?.originByRuntimeElementId.get(member.templateElementId))))return null;
      members.add(member.templateElementId);
    }
    contexts.push({ ...context, selection: { ...context.selection, templateRanks: ranks } });
  }
  return { status: "ready", declaration, contexts };
};

/** Restore the already compiler-proven graph publication for Canvas reverse
 * membership. This is not the Source Reveal request decoder and does not
 * accept a selected range's claims; every member and structural owner comes
 * from the current graph authority. */
export const decodeBelongingRangeTemplates=(current:VscodeMultiDocumentCanvasRuntimePresentation):
  BelongingRangeTemplateInventory<DrawableTemplateOwner>|null=>{
  const authority=current.containerRevealMembership,ownership=current.sourceOwnership,materialization=current.revealMaterialization;
  if(!authority||!ownership||!materialization||!authority.structuralScopesByTemplateId||current.evaluationOnly||current.unassignedReferenceDraft||
      authority.rootDocumentId!==current.rootDocumentId||authority.graphRevision!==current.graphRevision||authority.rootSourceRevision!==current.rootSourceRevision||
      ownership.rootDocumentId!==current.rootDocumentId||ownership.graphRevision!==current.graphRevision||ownership.rootSourceRevision!==current.rootSourceRevision)return null;
  const byId=new Map(current.elements.map(element=>[element.id,element]));
  if(byId.size!==current.elements.length)return null;
  const sourceOwners=new Map<string,DuplicateSnapshotRuntimeSourceOwner>();
  for(const owner of ownership.owners){
    if(sourceOwners.has(owner.runtimeElementId)||!wireOwner(owner))return null;
    sourceOwners.set(owner.runtimeElementId,owner);
  }
  const ranks=new Map<string,number>(),rankValues=new Set<number>();
  for(const [id,rank] of authority.templateRanks){
    if(!nonEmptyString(id)||!Number.isSafeInteger(rank)||rank<0||ranks.has(id)||rankValues.has(rank))return null;
    ranks.set(id,rank);rankValues.add(rank);
  }
  const documents=new Set([current.rootDocumentId,...ownership.dependencySourceIdentities.map(row=>row.documentId)]);
  const declarations=new Map<string,ContainerMembershipDeclaration>();
  const key=(d:ContainerMembershipDeclaration)=>JSON.stringify([d.documentId,d.kind,d.statementId,d.statementIndex]);
  const entries:BelongingRangeTemplateInventory<DrawableTemplateOwner>["entries"][number][]=[];
  for(const plan of authority.declarations){
    const d=plan.declaration;
    if(!d||!d.documentId||!documents.has(d.documentId)||!nonEmptyString(d.statementId)||!Number.isSafeInteger(d.statementIndex)||d.statementIndex<0||
       !["namespace","geometrySet","moduleInstance","extract","transformCopy"].includes(d.kind)||!nonEmptyString(plan.name)||!nonEmptyString(plan.qualifiedName)||
       declarations.has(key(d)))return null;
    declarations.set(key(d),d);
    const contexts:ContainerTemplateMembershipContext<DrawableTemplateOwner>[]=[],controls:(readonly string[]|null)[]=[];
    const seenPaths=new Set<string>();
    for(const context of plan.contexts){
      if(!wirePath(context.instancePath)||seenPaths.has(JSON.stringify(context.instancePath)))return null;
      seenPaths.add(JSON.stringify(context.instancePath));
      if(context.frameOwnerTemplateId!==undefined){
        const owner=sourceOwners.get(context.frameOwnerTemplateId),origin=materialization.originByRuntimeElementId.get(context.frameOwnerTemplateId);
        if(byId.get(context.frameOwnerTemplateId)?.type!=="moduleInstance"||owner?.kind!=="moduleInstance"||origin?.kind!=="moduleInstance"||
           !samePath(d.kind==="moduleInstance"?(origin.runtimeInstancePath??origin.instancePath).slice(0,-1):origin.runtimeInstancePath??origin.instancePath,context.instancePath)||
           owner.sourceStatementId!==origin.sourceStatementId||owner.sourceStatementIndex!==origin.sourceStatementIndex||
           d.kind==="moduleInstance"&&(owner.sourceDocumentId!==d.documentId||owner.sourceStatementId!==d.statementId||owner.sourceStatementIndex!==d.statementIndex))return null;
      }else if(context.instancePath.length||d.kind==="moduleInstance")return null;
      const members:ContainerTemplateMembershipContext<DrawableTemplateOwner>["selection"]["members"][number][]=[];
      const seen=new Set<string>();
      for(const member of context.members){
        const owner=sourceOwners.get(member.templateElementId),source=member.source,atom=source?.atom;
        if(!byId.has(member.templateElementId)||!owner||!ranks.has(member.templateElementId)||
          seen.has(member.templateElementId)||!wireObject(source)||!wireObject(atom)||!nonEmptyString(atom.statementId)||
          !Number.isSafeInteger(atom.statementIndex)||atom.statementIndex<0||
          !["drawable","moduleInstance","publicMember"].includes(atom.kind)||
          atom.kind==="publicMember"&&!nonEmptyString(atom.memberName))return null;
        if(d.kind==="geometrySet"){
          if(!("via" in source)||!Array.isArray(source.via)||source.via[0]?.groupStatementId!==d.statementId||
            !source.via.every(step=>step&&nonEmptyString(step.groupStatementId)&&Number.isSafeInteger(step.selectorIndex)&&step.selectorIndex>=0))return null;
        }else if("via" in source||(
          d.kind==="namespace"?source.kind!=="namespace"||source.namespaceStatementId!==d.statementId:
          d.kind==="moduleInstance"?source.kind!=="instance"||source.instanceStatementId!==d.statementId:
          source.kind!=="operation"||source.operationStatementId!==d.statementId))return null;
        if(atom.kind==="drawable"&&(owner.sourceStatementId!==atom.statementId||owner.sourceStatementIndex!==atom.statementIndex))return null;
        seen.add(member.templateElementId);
        members.push({...member,owner:{runtimeElementId:member.templateElementId}});
      }
      const scope=context.scopeControlTemplateIds;
      if(scope!==null&&(!Array.isArray(scope)||new Set(scope).size!==scope.length||scope.some(id=>byId.get(id)?.type!=="forGroup"||!sourceOwners.has(id))))return null;
      controls.push(scope??null);
      contexts.push({instancePath:context.instancePath,frameOwnerTemplateId:context.frameOwnerTemplateId,selection:{status:"ready",members,templateRanks:ranks}});
    }
    entries.push({name:plan.name,qualifiedName:plan.qualifiedName,selection:{status:"ready",declaration:d,contexts},scopeControlsByContext:controls});
  }
  const structuralScopesByTemplateId=new Map<string,readonly BelongingRangeStructuralScope[]|null>();
  for(const [id,scopes] of authority.structuralScopesByTemplateId){
    if(!byId.has(id)||!sourceOwners.has(id)||structuralScopesByTemplateId.has(id)||scopes!==null&&!Array.isArray(scopes))return null;
    if(scopes?.some(scope=>!scope?.declaration||!declarations.has(key(scope.declaration))||
      scope.declaration.kind==="geometrySet"||scope.frameOwnerTemplateId!==undefined&&
      (byId.get(scope.frameOwnerTemplateId)?.type!=="moduleInstance"||!sourceOwners.has(scope.frameOwnerTemplateId))))return null;
    structuralScopesByTemplateId.set(id,scopes);
  }
  return {entries,structuralScopesByTemplateId};
};
