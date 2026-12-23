import { isGeometryDeclarationCategory } from "./dslConstructions";
import {
  resolveSourceLexicalPathSegments, resolveSourceGeneratedPart,
  sourceNamespaceScopeIdForDeclaration, type SourceLexicalNamespaceIndex, type SourceLexicalDeclaration
} from "./sourceLexicalNamespaceIndex";
import type { DslGeometrySetSelector, DslStatement } from "./dslTypes";

/** Source-owned selection atoms, not runtime groups or Canvas visibility.
 * A call is an aggregate recipe which will be projected through its exact
 * materialized instance; a public member needs a checked semantic export
 * before the occurrence stage is allowed to publish a drawing. */
export type GeometrySetSourceAtom =
  | {kind:"drawable"; statementId:string; statementIndex:number}
  | {kind:"moduleInstance"; statementId:string; statementIndex:number}
  | {kind:"publicMember"; statementId:string; statementIndex:number; memberName:string};

export type GeometrySetSourceMember = {
  atom:GeometrySetSourceAtom;
  /** The first admitted path through nested Group definitions. */
  via:readonly {groupStatementId:string; selectorIndex:number}[];
};
export type GeometrySetSelectorResolution = {
  selector:DslGeometrySetSelector;
  segmentStatements:readonly string[];
  targetStatementId:string;
  /** Deferred public slot at this exact authored selector, before deduplication. */
  publicMember?:Extract<GeometrySetSourceAtom,{kind:"publicMember"}>;
};
export type GeometrySetSelectionIssue = {
  groupStatementId:string;
  selectorIndex:number;
  reason:"undefined"|"ambiguous"|"invalidTraversal"|"wrongKind"|"cycle"|"missingIdentity"|"invalidDependency";
};
export type GeometrySetSourcePlan = {
  groupStatementId:string;
  groupStatementIndex:number;
  status:"ready"|"requiresPublicProof"|"invalid";
  members:readonly GeometrySetSourceMember[];
  selectors:readonly GeometrySetSelectorResolution[];
  issues:readonly GeometrySetSelectionIssue[];
};
const keyOf=(atom:GeometrySetSourceAtom):string =>
  JSON.stringify([atom.kind,atom.statementId,atom.kind==="publicMember"?atom.memberName:null]);

/** A Source refactor is not an implicit geometry-set membership edit.
 * Compare the compiler-owned, ordered identities and composition route,
 * ignoring statement positions and spelling which the refactor may change. */
const compareGeometrySetSelections = (
  before: SourceLexicalNamespaceIndex | undefined,
  after: SourceLexicalNamespaceIndex | undefined,
  provenNewGroupIds: ReadonlySet<string> = new Set(),
  convertedDrawableStatementId?: string
): boolean => {
  const previous = before?.geometrySetPlans;
  const next = after?.geometrySetPlans;
  if (!previous?.size && !next?.size) return provenNewGroupIds.size === 0;
  if (!next || [...provenNewGroupIds].some(id=>previous?.has(id)||next.get(id)?.status!=="ready") ||
      (previous?.size??0)+provenNewGroupIds.size!==next.size) return false;
  // A drawable/const conversion intentionally changes the drawable's
  // participation in namespace wildcards, not any authored selector or
  // other member. Explicit reference membership must never disappear.
  const key = (plan: GeometrySetSourcePlan, plans: ReadonlyMap<string, GeometrySetSourcePlan>) => JSON.stringify([
    plan.status,
    plan.members.filter(member => {
      if (!convertedDrawableStatementId || member.atom.kind !== "drawable" ||
          member.atom.statementId !== convertedDrawableStatementId) return true;
      const last = member.via.at(-1);
      return !last || plans.get(last.groupStatementId)?.selectors[last.selectorIndex]?.selector.kind !== "namespaceWildcard";
    }).map(member => [keyOf(member.atom), member.via]),
    plan.selectors.map(selector => [selector.targetStatementId,
      selector.publicMember ? keyOf(selector.publicMember) : null])
  ]);
  for (const [id, plan] of previous ?? []) {
    const candidate = next.get(id);
    if (!candidate || plan.status === "invalid" || candidate.status === "invalid" ||
        key(plan, previous!) !== key(candidate, next)) return false;
  }
  return true;
};


export const preservesGeometrySetSelections = (
  before: SourceLexicalNamespaceIndex | undefined,
  after: SourceLexicalNamespaceIndex | undefined,
  provenNewGroupIds: ReadonlySet<string> = new Set()
): boolean => compareGeometrySetSelections(before, after, provenNewGroupIds);

/** Only the proved drawable/const header conversion may remove/admit its
 * own wildcard member. Other operations retain the strict comparison. */
export const preservesGeometrySetSelectionsForDrawableConversion = (
  before: SourceLexicalNamespaceIndex | undefined,
  after: SourceLexicalNamespaceIndex | undefined,
  statementId: string
): boolean => compareGeometrySetSelections(before, after, new Set(), statementId);

/** Build the ordered source membership plan once from canonical declaration
 * and scope identities. No geometry is evaluated here. Runtime aggregate
 * and public-member projection must consume this plan, not reparse spelling.
 */
export const buildGeometrySetSourcePlans = (
  statements:readonly DslStatement[],
  statementIds:ReadonlyMap<number,string>,
  namespace:SourceLexicalNamespaceIndex
):ReadonlyMap<string,GeometrySetSourcePlan> => {
  const groups=namespace.allDeclarations.filter(d=>d.kind==="geometrySet");
  const plans=new Map<string,GeometrySetSourcePlan>();
  const active=new Set<string>();

  const atomForStatement=(statementIndex:number):GeometrySetSourceAtom|null=>{
    const statement=statements[statementIndex];
    const statementId=statementIds.get(statementIndex);
    if(!statementId)return null;
    if(statement?.kind==="element"&&isGeometryDeclarationCategory(statement.category))
      return {kind:"drawable",statementId,statementIndex};
    if(statement?.kind==="moduleInstance")return{kind:"moduleInstance",statementId,statementIndex};
    return null;
  };

  /** The source scope tree includes anonymous if/for and extract members;
   * the names index by itself cannot enumerate unnamed drawing statements.
   * Skip uninstantiated Module definition bodies and use authored statement
   * order, never evaluated geometry-map order. */
  const wildcardCache = new Map<string, readonly GeometrySetSourceAtom[] | null>();
  const wildcardAtoms=(declaration:SourceLexicalDeclaration):readonly GeometrySetSourceAtom[]|null=>{
    if(declaration.kind!=="namespace")return null;
    if(wildcardCache.has(declaration.statementId))return wildcardCache.get(declaration.statementId)!;
    const root=sourceNamespaceScopeIdForDeclaration(declaration);
    if(!root||!namespace.scopeIndex.scopes.has(root))return null;
    const scopeIds=new Set<string>();
    const pending=[root];
    while(pending.length){
      const scopeId=pending.pop()!;
      if(scopeIds.has(scopeId))continue;
      const scope=namespace.scopeIndex.scopes.get(scopeId);
      if(!scope||scope.kind==="module")continue;
      scopeIds.add(scopeId);
      pending.push(...scope.childIds);
    }
    const result:GeometrySetSourceAtom[]=[];
    for(const [statementIndex,statement] of statements.entries()){
      if(!scopeIds.has(namespace.scopeIndex.scopeOfStatement.get(statementIndex)??""))continue;
      const drawable=statement.kind==="element"&&isGeometryDeclarationCategory(statement.category);
      if(!drawable&&statement.kind!=="moduleInstance")continue;
      const atom=atomForStatement(statementIndex);
      if(!atom){wildcardCache.set(declaration.statementId,null);return null;}
      result.push(atom);
    }
    wildcardCache.set(declaration.statementId,result);
    return result;
  };

  const visit=function*(group:SourceLexicalDeclaration):Generator<SourceLexicalDeclaration,GeometrySetSourcePlan,void>{
    const previous=plans.get(group.statementId);
    if(previous)return previous;
    const members:GeometrySetSourceMember[]=[];
    const selectors:GeometrySetSelectorResolution[]=[];
    const issues:GeometrySetSelectionIssue[]=[];
    const keys=new Set<string>();
    const issue=(selectorIndex:number,reason:GeometrySetSelectionIssue["reason"])=>{
      issues.push({groupStatementId:group.statementId,selectorIndex,reason});
    };
    let requiresPublicProof=false;
    const append=(atom:GeometrySetSourceAtom,selectorIndex:number,via:GeometrySetSourceMember["via"]=[])=>{
      const key=keyOf(atom);
      if(keys.has(key))return;
      keys.add(key);
      requiresPublicProof ||= atom.kind==="publicMember";
      members.push({atom,via:[{groupStatementId:group.statementId,selectorIndex},...via]});
    };
    active.add(group.statementId);
    const statement=group.statement;
    if(statement.kind==="geometrySet") for(const [selectorIndex,selector] of statement.selectors.entries()){
      const reference=selector.reference;
      const resolved=resolveSourceLexicalPathSegments(namespace,group.statementIndex,reference.path,{authoredRolePath:true});
      if(resolved.lookup.kind!=="resolved"){
        issue(selectorIndex,resolved.lookup.kind==="ambiguous"?"ambiguous":resolved.lookup.kind==="invalidTraversal"?"invalidTraversal":"undefined");
        continue;
      }
      const selected=resolved.lookup.declaration;
      if(selector.kind==="namespaceWildcard"){
        const atoms=wildcardAtoms(selected);
        if(!atoms){issue(selectorIndex,selected.kind==="namespace"?"missingIdentity":"wrongKind");continue;}
        selectors.push({selector,segmentStatements:resolved.segments.map(item=>item.statementId),targetStatementId:selected.statementId});
        for(const atom of atoms)append(atom,selectorIndex);
        continue;
      }
      const member=reference.postfix?.[0];
      if(member?.kind==="member"){
        if(selected.kind==="moduleInstance"){
          // S2 must link this to a checked public geometry slot. It is not
          // a valid drawable proof merely because a member was spelled.
          const publicMember={kind:"publicMember" as const,statementId:selected.statementId,statementIndex:selected.statementIndex,memberName:member.name};
          selectors.push({selector,segmentStatements:resolved.segments.map(item=>item.statementId),targetStatementId:selected.statementId,publicMember});
          append(publicMember,selectorIndex);
          continue;
        }
        const generated=resolveSourceGeneratedPart(namespace,selected,member.name);
        if(generated.kind!=="resolved"||generated.declaration.kind!=="geometry"){
          issue(selectorIndex,"wrongKind");continue;
        }
        const atom=atomForStatement(generated.declaration.statementIndex);
        if(!atom){issue(selectorIndex,"missingIdentity");continue;}
        selectors.push({selector,segmentStatements:resolved.segments.map(item=>item.statementId),targetStatementId:generated.declaration.statementId});
        append(atom,selectorIndex);
        continue;
      }
      selectors.push({selector,segmentStatements:resolved.segments.map(item=>item.statementId),targetStatementId:selected.statementId});
      if(selected.kind==="geometrySet"){
        if(active.has(selected.statementId)){issue(selectorIndex,"cycle");continue;}
        if(!plans.has(selected.statementId))yield selected;
        const nested=plans.get(selected.statementId);
        if(!nested||nested.status==="invalid"){issue(selectorIndex,"invalidDependency");continue;}
        for(const item of nested.members)append(item.atom,selectorIndex,item.via);
        continue;
      }
      if(selected.kind!=="geometry"&&selected.kind!=="moduleInstance"){issue(selectorIndex,"wrongKind");continue;}
      const atom=atomForStatement(selected.statementIndex);
      if(!atom){issue(selectorIndex,"missingIdentity");continue;}
      append(atom,selectorIndex);
    }
    active.delete(group.statementId);
    const plan:GeometrySetSourcePlan={
      groupStatementId:group.statementId,groupStatementIndex:group.statementIndex,
      status:issues.length?"invalid":requiresPublicProof?"requiresPublicProof":"ready",
      members:issues.length?[]:members,selectors,issues
    };
    plans.set(group.statementId,plan);
    return plan;
  };
  // Explicit DFS frames avoid a JavaScript call stack limit for authored
  // compositions. Each yielded dependency is visited once, and cycle
  // detection remains based on the active declaration identity.
  for(const group of groups){
    if(plans.has(group.statementId))continue;
    const pending=[visit(group)];
    while(pending.length){
      const next=pending.at(-1)!.next();
      if(next.done)pending.pop();
      else pending.push(visit(next.value));
    }
  }
  return plans;
};
