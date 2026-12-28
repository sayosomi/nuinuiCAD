import type { DslPhysicalSpan, SourceSnapshot } from "./logicalStatementSourceMap";
import type { DslStatement } from "./dslTypes";
import type { CadElement, ElementId } from "../types/geometry";
import type { StatementIdentity } from "../document/statementIdentity";
import type { CompiledDslDocument, StatementInfo, StatementMap } from "./dslDocument";
import type { DslReferencePickSourceAnchor } from "./dslReferencePickQuery";
import type { MaterializedExecutionStatement, ModuleMaterialization, ModuleOrigin } from "./moduleMaterialization";
import {
  sameDocumentSourceIdentity,
  type DocumentId,
  type DocumentQualifiedSemanticIdentity,
  type DocumentSourceIdentity
} from "../document/multiDocumentPrimitives";

/** A namespace is a named source owner, not a runtime Group. The parser
 * only publishes namespace statements under the transition interpretation. */
export const isStaticNamedAuthoredScope = (statement: DslStatement | undefined):
  statement is Extract<DslStatement, {kind: "group" | "namespace"}> =>
  statement?.kind === "group" || statement?.kind === "namespace";

/** The lexical publishing scope shared by ordinary and generated authored slots. */
export const authoredReferenceSlotOwnerFor = (statements: readonly DslStatement[], statement: DslStatement,allowStableControl=false) => {
  let enclosing = statement.enclosing;
  while (enclosing) {
    const owner = statements[enclosing.statementIndex];
    if (owner?.kind === "moduleDefinition" && !owner.enclosing) {
      return { kind: "module" as const, definitionIndex: enclosing.statementIndex };
    }
    if (owner?.kind === "example" && !owner.enclosing) return { kind: "example" as const, exampleIndex: enclosing.statementIndex };
    if (!isStaticNamedAuthoredScope(owner) && !(allowStableControl&&owner?.kind==="element"&&(owner.type==="conditionalGroup"||owner.type==="forGroup"))) return null;
    enclosing = owner.enclosing;
  }
  return { kind: "file" as const };
};

/** The same compiler-owned identity consensus is used by Pick and Source
 * operations. Multiple disagreeing projections cannot authorize a write. */
export type AuthoredStatementIdentityResult =
  | { status: "ready"; statementId: StatementIdentity }
  | { status: "missing" | "ambiguous" };

type IdentitySources=Pick<CompiledDslDocument,"statementMap"|"sourceLexicalNamespace"|"transformationRecipes">;
const authoredStatementIdentityConsensus=(...candidates:(string|undefined)[]):AuthoredStatementIdentityResult=>{
  const unique=[...new Set(candidates.filter((value):value is string=>value!==undefined))];
  return unique.length===1?{status:"ready",statementId:unique[0]!}:{status:unique.length?"ambiguous":"missing"};
};
export const authoredStatementIdentityAt = (
  compiled: IdentitySources, statementIndex: number
): AuthoredStatementIdentityResult => authoredStatementIdentityConsensus(
  compiled.statementMap?.statementIdByStatementIndex?.get(statementIndex),
  ...compiled.sourceLexicalNamespace?.allDeclarations.filter(candidate=>candidate.statementIndex===statementIndex&&candidate.kind!=="carry")
    .map(candidate=>candidate.statementId)??[],
  ...compiled.transformationRecipes?.filter(recipe=>recipe.sourceStatementIndex===statementIndex).map(recipe=>recipe.id)??[]
);

/** A fresh local index for operations which prove many authored statements
 * in one synchronous Source read. Same consensus, no cross-revision cache. */
export const createAuthoredStatementIdentityLookup=(compiled:IdentitySources)=>{
  const known=new Map<number,string[]>();
  const add=(index:number,id:string)=>{
    const ids=known.get(index);
    if(ids)ids.push(id);else known.set(index,[id]);
  };
  for(const declaration of compiled.sourceLexicalNamespace?.allDeclarations??[]){
    if(declaration.kind!=="carry")add(declaration.statementIndex,declaration.statementId);
  }
  for(const recipe of compiled.transformationRecipes??[])add(recipe.sourceStatementIndex,recipe.id);
  return (index:number):AuthoredStatementIdentityResult=>authoredStatementIdentityConsensus(
    compiled.statementMap?.statementIdByStatementIndex?.get(index),...known.get(index)??[]);
};

export const referencePickStatementIdentityAt = (compiled: CompiledDslDocument, statementIndex: number) => {
  const result = authoredStatementIdentityAt(compiled, statementIndex);
  return result.status === "ready" ? result.statementId : null;
};

/** Exact source and physical ranges are independent from semantic resolution. */
export const sourceAndParsedMatch = (
  source:SourceSnapshot,compiled:Pick<CompiledDslDocument,"spans">
):boolean=>!source.normalizedSource.includes("\r")&&
  compiled.spans.sourceMap.source===source.normalizedSource&&compiled.spans.sourceMap.sourceRevision===source.sourceRevision;
export const sourceAndCompiledMatch = (
  source: SourceSnapshot,
  compiled: Pick<CompiledDslDocument, "spans" | "statementMap">
): boolean => sourceAndParsedMatch(source,compiled)&&compiled.statementMap?.sourceRevision===source.sourceRevision;

export const safePhysicalSegments = (
  source: SourceSnapshot,
  span: DslPhysicalSpan | null | undefined
): readonly DslPhysicalSpan["segments"][number][] | null => {
  if (!span || span.sourceRevision !== source.sourceRevision || !Array.isArray(span.segments)) return null;
  if (span.segments.some(segment => !segment ||
      !Number.isInteger(segment.from) || !Number.isInteger(segment.to) ||
      segment.from < 0 || segment.to <= segment.from || segment.to > source.normalizedSource.length)) return null;
  return span.segments;
};

type PhysicalSourceDocument=Pick<CompiledDslDocument,"statementMap"|"spans"|"sourceLexicalNamespace"|"transformationRecipes"> &
  { statements:readonly DslStatement[] };

/** Common physical envelope for compiler-owned Source operations. The
 * caller must already have proved the document snapshot. */
const authoredStatementPhysicalSegments = (source:SourceSnapshot, statement:DslStatement|undefined) => {
  if(!statement || statement.sourceRevision!==source.sourceRevision ||
     statement.documentRange.sourceRevision!==source.sourceRevision)return null;
  const segments=safePhysicalSegments(source,statement.physicalSpan);
  return segments?.length?segments:null;
};

/** Validate a known compiler-selected logical owner without scanning all
 * statements. Selection and semantic identity are separate obligations. */
export const authoredLogicalStatementEnvelopeAtIndex = (
  source:SourceSnapshot,compiled:PhysicalSourceDocument,index:number
) => {
  const statement=compiled.statements[index];
  const segments=authoredStatementPhysicalSegments(source,statement);
  if(!statement||!segments)return null;
  const logical=compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
  return logical&&logical.range.to===statement.documentRange.to?{statement,segments,logical}:null;
};

/** The shared physical Source claims of a known authored range. A nested
 * parser-projected member may share its container's exact spelling; equal
 * claims stay distinct, rather than inventing a separate resolver. */
type PhysicalClaimRange={from:number;to:number};
const physicalClaimInputsMatch=(source:SourceSnapshot,compiled:PhysicalSourceDocument)=>
  sourceAndParsedMatch(source,compiled)&&
  (!compiled.statementMap||compiled.statementMap.sourceRevision===source.sourceRevision);
const validPhysicalClaimRange=(source:SourceSnapshot,range:PhysicalClaimRange)=>
  Number.isSafeInteger(range.from)&&Number.isSafeInteger(range.to)&&range.from>=0&&range.to>range.from&&range.to<=source.normalizedSource.length;
const stalePhysicalClaim={status:"stale" as const,reason:"range" as const};
const finishPhysicalClaims=(compiled:PhysicalSourceDocument,matches:readonly number[])=>{
  if(!matches.length)return {status:"missing" as const,reason:"statement" as const};
  const minimal=matches.filter(index=>!matches.some(other=>{
    if(other===index)return false;
    const a=compiled.statements[index]!.documentRange,b=compiled.statements[other]!.documentRange;
    return a.from<=b.from&&b.to<=a.to&&(a.from!==b.from||a.to!==b.to);
  }));
  return {status:"ready" as const,claimIndices:minimal};
};
const authoredPhysicalClaimsForRange=(source:SourceSnapshot,compiled:PhysicalSourceDocument,range:PhysicalClaimRange)=>{
  if(!physicalClaimInputsMatch(source,compiled)||!validPhysicalClaimRange(source,range))return stalePhysicalClaim;
  const matches=compiled.statements.flatMap((statement,index)=>{
    const outer=statement.documentRange;
    const segments=authoredStatementPhysicalSegments(source,statement);
    return outer.from<=range.from&&range.to<=outer.to&&segments&&
      segments.some(segment=>segment.from<=range.from&&range.from<segment.to)&&
      segments.some(segment=>segment.from<range.to&&range.to<=segment.to)?[index]:[];
  });
  return finishPhysicalClaims(compiled,matches);
};

/** Fresh physical claim index for operations that prove many occurrences in
 * a single immutable snapshot. Same range and minimal-claim rules as the
 * single lookup; no source-order or statement-index guess. */
export const createAuthoredPhysicalClaimsLookup=(source:SourceSnapshot,compiled:PhysicalSourceDocument)=>{
  if(!physicalClaimInputsMatch(source,compiled))return ()=>stalePhysicalClaim;
  const rows=compiled.statements.flatMap((statement,index)=>{
    const segments=authoredStatementPhysicalSegments(source,statement);
    return segments?[{index,outer:statement.documentRange,segments}]:[];
  }).sort((a,b)=>a.outer.from-b.outer.from||a.index-b.index);
  const maxEnds:number[]=[];
  for(const row of rows)maxEnds.push(Math.max(maxEnds.at(-1)??0,row.outer.to));
  return (range:PhysicalClaimRange):ReturnType<typeof authoredPhysicalClaimsForRange>=>{
    if(!validPhysicalClaimRange(source,range))return stalePhysicalClaim;
    let low=0,high=rows.length;
    while(low<high){const mid=(low+high)>>>1;if(rows[mid]!.outer.from<=range.from)low=mid+1;else high=mid;}
    const matches:number[]=[];
    for(let i=low-1;i>=0&&maxEnds[i]!>=range.to;i--){
      const {index,outer,segments}=rows[i]!;
      if(outer.to>=range.to&&segments.some(segment=>segment.from<=range.from&&range.from<segment.to)&&
        segments.some(segment=>segment.from<range.to&&range.to<=segment.to))matches.push(index);
    }
    return finishPhysicalClaims(compiled,matches.sort((a,b)=>a-b));
  };
};

/** One authored physical statement may be represented by several parser
 * projections (e.g. an extract header and generated member). For an
 * already-proven semantic token, equivalent claims share its *logical
 * statement projection*, not its declaration identity. This is exclusively
 * a range projection: callers must separately authorize their operation. */
export const authoredLogicalStatementIndexForRange=(source:SourceSnapshot,compiled:PhysicalSourceDocument,range:{from:number;to:number}):number|null=>{
  const result=authoredPhysicalClaimsForRange(source,compiled,range);
  if(result.status!=="ready"||!result.claimIndices.length)return null;
  const first=compiled.statements[result.claimIndices[0]!]!;
  if(!result.claimIndices.every(index=>{
    const item=compiled.statements[index]!;
    return item.documentRange.from===first.documentRange.from&&item.documentRange.to===first.documentRange.to&&
      item.physicalSpan.segments.length===first.physicalSpan.segments.length&&
      item.physicalSpan.segments.every((segment,i)=>segment.from===first.physicalSpan.segments[i]!.from&&segment.to===first.physicalSpan.segments[i]!.to);
  }))return null;
  if(!authoredLogicalStatementEnvelopeAtIndex(source,compiled,result.claimIndices[0]!))return null;
  return result.claimIndices[0]!;
};

/** Physical location proof for a separately proven read-only identity.
 * It does not establish the editable owner or authorize any edit. */
export const authoredReadOnlyRangeMatches=(source:SourceSnapshot,compiled:PhysicalSourceDocument,range:{from:number;to:number}):boolean=>
  authoredLogicalStatementIndexForRange(source,compiled,range)!==null;

type PhysicalOwnerResult={status:"ready";statementIndex:number;statementId:StatementIdentity} |
   {status:"missing"|"ambiguous"|"stale";reason:"range"|"statement"|"owner"};
const physicalOwnerFromClaims=(compiled:PhysicalSourceDocument,claims:ReturnType<typeof authoredPhysicalClaimsForRange>,
  identityAt:(index:number)=>AuthoredStatementIdentityResult):PhysicalOwnerResult=>{
  if(claims.status!=="ready")return claims;
  if(claims.claimIndices.length!==1)return {status:"ambiguous",reason:"statement"};
  const statementIndex=claims.claimIndices[0]!;
  const identity=identityAt(statementIndex);
  if(identity.status!=="ready")return {status:identity.status,reason:"owner"};
  if(compiled.statementMap?.statementIndexByStatementId?.get(identity.statementId)!==statementIndex)return {status:"stale",reason:"owner"};
  return {status:"ready",statementIndex,statementId:identity.statementId};
};
/** Strict owner identity remains required for Source edits. */
export const authoredPhysicalOwnerForRange = (
  source: SourceSnapshot, compiled:PhysicalSourceDocument, range: PhysicalClaimRange
):PhysicalOwnerResult=>{
  if(!sourceAndCompiledMatch(source,compiled))return {status:"stale",reason:"range"};
  return physicalOwnerFromClaims(compiled,authoredPhysicalClaimsForRange(source,compiled,range),index=>authoredStatementIdentityAt(compiled,index));
};
/** Indexed equivalent for a batch of exact authored Source sites. */
export const createAuthoredPhysicalOwnerLookup=(source:SourceSnapshot,compiled:PhysicalSourceDocument)=>{
  if(!sourceAndCompiledMatch(source,compiled))return ():PhysicalOwnerResult=>({status:"stale",reason:"range"});
  const claims=createAuthoredPhysicalClaimsLookup(source,compiled),identityAt=createAuthoredStatementIdentityLookup(compiled);
  return (range:PhysicalClaimRange)=>physicalOwnerFromClaims(compiled,claims(range),identityAt);
};

/** Protocol anchors carry physical/index facts; local IDs/revisions/scopes
 * are checked only when supplied by this compiler session. */
export type ReferencePickCurrentSourceAnchor = Pick<DslReferencePickSourceAnchor, "statementIndex" | "statementRange"> &
  Partial<Pick<DslReferencePickSourceAnchor, "statementId" | "sourceRevision" | "scopeId">>;
export const referencePickSourceOwnerForAnchor = (compiled: CompiledDslDocument, anchor: ReferencePickCurrentSourceAnchor) => {
  if (!anchor?.statementRange) return null;
  const statement = compiled.statements[anchor.statementIndex];
  const id = referencePickStatementIdentityAt(compiled, anchor.statementIndex);
  const range = statement?.documentRange;
  const map = compiled.spans.sourceMap;
  const scope = compiled.sourceLexicalNamespace?.scopeIndex.scopeOfStatement.get(anchor.statementIndex) ??
    compiled.sourceLexicalNamespace?.scopeIndex.rootScopeId;
  if (!statement || !range || !id || range.sourceRevision !== map.sourceRevision ||
      range.from !== anchor.statementRange.from || range.to !== anchor.statementRange.to ||
      range.startLine !== anchor.statementRange.startLine || range.endLine !== anchor.statementRange.endLine ||
      (anchor.statementId !== undefined && anchor.statementId !== id) ||
      (anchor.sourceRevision !== undefined && anchor.sourceRevision !== map.sourceRevision) ||
      (anchor.scopeId !== undefined && anchor.scopeId !== scope)) return null;
  return { statement, statementId: id };
};

export type SourceOwnerKind = "ordinary" | "moduleInstance" | "moduleBody";

/**
 * The authored statement that owns a runtime element.
 *
 * This is deliberately a lookup result, not another identity registry. Runtime
 * IDs && module origins remain owned by moduleMaterialization; current source
 * ranges remain owned by StatementMap.
 */
export type SourceOwner = {
  runtimeElementId: ElementId;
  kind: SourceOwnerKind;
  sourceStatementId: StatementIdentity;
  sourceStatementIndex: number;
  statement: StatementInfo;
  origin?: ModuleOrigin;
  sourceDocumentId?: DocumentId;
  sourceIdentity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
  source?: DocumentSourceIdentity;
  sourceLocation?: ModuleOrigin["sourceLocation"];
};

export type SourceOwnershipDocument = Pick<
  CompiledDslDocument,
  "statementMap" | "moduleMaterialization" | "moduleRuntimeContext"
> & {
  statementMap: StatementMap;
  statements?: CompiledDslDocument["statements"];
};

const ordinarySourceStatementId = (
  statementMap: StatementMap,
  statement: StatementInfo,
  elementId: ElementId
): StatementIdentity =>
  statementMap.statementIdByStatementIndex?.get(statement.statementIndex) ?? elementId;

const ownerFromOrigin = (
  document: SourceOwnershipDocument,
  runtimeElementId: ElementId,
  origin: ModuleOrigin
): SourceOwner | null => {
  const { statementMap, moduleRuntimeContext } = document;
  const exactDocument = origin.sourceDocumentId && moduleRuntimeContext?.documentFor(origin.sourceDocumentId);
  if (origin.sourceDocumentId || origin.sourceIdentity || origin.source) {
    // The graph-backed Webview has the reconciled root Source and materialized
    // origins. A non-root owner requires the Host's document catalog.
    const rootId = document.moduleMaterialization?.rootDocumentId;
    const rootSource = !moduleRuntimeContext && origin.kind === "moduleBody" && rootId && origin.sourceDocumentId === rootId
      ? { kind: "root-current" as const, documentId: rootId, sourceRevision: statementMap.sourceRevision }
      : undefined;
    const source = exactDocument?.sourceIdentity ?? rootSource;
    const statements = exactDocument?.statements ?? (rootSource ? document.statements : undefined);
    const sourceStatementMap = exactDocument?.statementMap ?? (rootSource ? statementMap : undefined);
    if (!source || !origin.sourceIdentity || !origin.source ||
        origin.sourceIdentity.documentId !== source.documentId ||
        origin.sourceIdentity.localIdentity !== origin.sourceStatementId ||
        !sameDocumentSourceIdentity(source, origin.source) ||
        !origin.sourceLocation ||
        !sameDocumentSourceIdentity(source, origin.sourceLocation.source) ||
        origin.sourceLocation.range.from !== statements?.[origin.sourceStatementIndex]?.documentRange.from ||
        origin.sourceLocation.range.to !== statements?.[origin.sourceStatementIndex]?.documentRange.to) return null;
    const statement = sourceStatementMap?.statementRangeById.get(origin.sourceIdentity.localIdentity);
    if (!statement || statement.statementIndex !== origin.sourceStatementIndex) return null;
    return {
      runtimeElementId,
      kind: origin.kind,
      sourceStatementId: origin.sourceStatementId,
      sourceStatementIndex: origin.sourceStatementIndex,
      statement,
      origin,
      sourceDocumentId: source.documentId,
      sourceIdentity: origin.sourceIdentity,
      source: origin.source,
      sourceLocation: origin.sourceLocation
    };
  }
  const statement = statementMap.statementRangeById.get(origin.sourceStatementId);
  if (!statement) return null;
  return {
    runtimeElementId,
    kind: origin.kind,
    sourceStatementId: origin.sourceStatementId,
    sourceStatementIndex: origin.sourceStatementIndex,
    statement,
    origin
  };
};

/** Resolve a runtime ElementId to its authored source statement. */
export const sourceOwnerForRuntimeElementId = (
  document: SourceOwnershipDocument,
  runtimeElementId: ElementId
): SourceOwner | null => {
  const materialization: ModuleMaterialization | undefined = document.moduleMaterialization;
  const origin = materialization?.originByRuntimeElementId.get(runtimeElementId);
  if (origin) {
    // A stale origin must fail closed. Falling through to byElementId here
    // would make a materialized child appear to own a runtime statement.
    return ownerFromOrigin(document, runtimeElementId, origin);
  }

  const statement = document.statementMap.byElementId.get(runtimeElementId);
  if (!statement) return null;
  return {
    runtimeElementId,
    kind: "ordinary",
    sourceStatementId: ordinarySourceStatementId(document.statementMap, statement, runtimeElementId),
    sourceStatementIndex: statement.statementIndex,
    statement
  };
};

/** Forward projection of a current document-qualified authored statement.
 * The exact reverse owner is the authority, not a matching statement index
 * in another document or the first matching instance. The runtime path is
 * distinct from the authored call path when a saved graph uses colliding
 * local identities. No geometry or stage is inferred here. */
export type AuthoredRuntimeSourceOccurrence = {
  owner:SourceOwner;
  sourceInstancePath:readonly string[];
  runtimeInstancePath:readonly string[];
};
/** The forward execution plan and its reverse origin roster must agree.
 * A missing entry is not a legitimate absent source occurrence, and a
 * duplicate entry is not another instance. Both consumers use this boundary. */
type MaterializedSourceRoster = Pick<ModuleMaterialization,"originByRuntimeElementId"|"executionStatements">;
const exactMaterializedExecutionRosterForRows=(
  materialization:MaterializedSourceRoster,matches:(origin:ModuleOrigin)=>boolean
):readonly ModuleMaterialization["executionStatements"][number][]|null=>{
  const expected=new Map([...materialization.originByRuntimeElementId].filter(([,origin])=>matches(origin)));
  const rows:ModuleMaterialization["executionStatements"][number][]=[];
  const seen=new Set<string>();
  for(const entry of materialization.executionStatements){
    const origin=entry.origin,reverse=expected.get(entry.runtimeElementId);
    if(!reverse&&(!origin||!matches(origin)))continue;
    if(!reverse||origin!==reverse||seen.has(entry.runtimeElementId))return null;
    seen.add(entry.runtimeElementId);
    rows.push(entry);
  }
  return seen.size===expected.size?rows:null;
};

export const exactMaterializedExecutionRoster=(
  materialization:ModuleMaterialization,matches:(origin:ModuleOrigin)=>boolean
):readonly ModuleMaterialization["executionStatements"][number][]|null=>
  exactMaterializedExecutionRosterForRows(materialization,matches);

/** The complete concrete-call census of one qualified Module definition.
 * Consumers must distinguish an exact empty census from missing evidence. */
const exactModuleDefinitionRuntimePathsForRoster = (
  document: SourceOwnershipDocument,
  definition: DocumentQualifiedSemanticIdentity<StatementIdentity>,
  roster: readonly MaterializedExecutionStatement[] | null
): readonly { source: readonly string[]; runtime: readonly string[] }[] | null => {
  const context=document.moduleRuntimeContext,materialization=document.moduleMaterialization;
  if(!context?.valid||context.analysis.graph!==context.graph||!materialization||
     materialization.rootDocumentId!==context.rootDocumentId||!context.definitionFor(definition)||!roster)return null;
  const paths:{source:readonly string[];runtime:readonly string[]}[]=[];
  const runtimePaths=new Set<string>();
  const same=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every((part,i)=>part===b[i]);
  for(const entry of roster){
    const origin=entry.origin;
    if(entry.type!=="moduleInstance"||origin?.kind!=="moduleInstance"||
      origin.moduleDefinitionIdentity?.documentId!==definition.documentId||
      origin.moduleDefinitionIdentity.localIdentity!==definition.localIdentity)return null;
    const owner=sourceOwnerForRuntimeElementId(document,entry.runtimeElementId);
    if(!owner||owner.kind!=="moduleInstance"||owner.origin!==origin||
       !same(entry.instancePath,origin.instancePath)||
       !same(entry.runtimeInstancePath??entry.instancePath,origin.runtimeInstancePath??origin.instancePath)||
       context.qualifiesRuntimePaths&&!origin.runtimeInstancePath)return null;
    const runtime=origin.runtimeInstancePath??origin.instancePath,key=JSON.stringify(runtime);
    if(runtimePaths.has(key))return null;
    runtimePaths.add(key);paths.push({source:origin.instancePath,runtime});
  }
  return paths;
};

export const exactModuleDefinitionRuntimePaths = (
  document: SourceOwnershipDocument,
  definition: DocumentQualifiedSemanticIdentity<StatementIdentity>
): readonly { source: readonly string[]; runtime: readonly string[] }[] | null => {
  const materialization=document.moduleMaterialization;
  const roster=materialization?exactMaterializedExecutionRoster(materialization,origin=>origin.kind==="moduleInstance"&&
    origin.moduleDefinitionIdentity?.documentId===definition.documentId&&origin.moduleDefinitionIdentity.localIdentity===definition.localIdentity):null;
  return exactModuleDefinitionRuntimePathsForRoster(document,definition,roster);
};

/** One exact runtime roster for consumers proving many authored container
 * declarations at publication. No definition repeatedly scans the full
 * materialization, and a corrupt global roster cannot be narrowed away. */
export const createExactModuleDefinitionRuntimePathsLookup=(document:SourceOwnershipDocument)=>{
  const materialization=document.moduleMaterialization;
  const roster=materialization?exactMaterializedExecutionRoster(materialization,()=>true):null;
  const byDefinition=new Map<string,MaterializedExecutionStatement[]>();
  const key=(identity:DocumentQualifiedSemanticIdentity<StatementIdentity>)=>
    JSON.stringify([identity.documentId,identity.localIdentity]);
  for(const entry of roster??[]){
    const identity=entry.origin?.kind==="moduleInstance"?entry.origin.moduleDefinitionIdentity:undefined;
    if(!identity)continue;
    const k=key(identity),rows=byDefinition.get(k);
    if(rows)rows.push(entry);else byDefinition.set(k,[entry]);
  }
  const cache=new Map<string,ReturnType<typeof exactModuleDefinitionRuntimePaths>>();
  return (definition:DocumentQualifiedSemanticIdentity<StatementIdentity>)=>{
    if(!roster)return null;
    const k=key(definition);
    if(!cache.has(k))cache.set(k,exactModuleDefinitionRuntimePathsForRoster(document,definition,byDefinition.get(k)??[]));
    return cache.get(k)??null;
  };
};

const sourceRosterKey=(documentId:DocumentId,statementIndex:number)=>JSON.stringify([documentId,statementIndex]);
/** Fresh per-publication index. Index both sides of every execution row,
 * including disagreement, so malformed rows cannot disappear from the exact
 * proof when narrowed to a particular authored declaration. */
const materializedSourceRosterIndex=(materialization:ModuleMaterialization,root:DocumentId)=>{
  const group=new Map<string,{originByRuntimeElementId:Map<ElementId,ModuleOrigin>;executionStatements:ModuleMaterialization["executionStatements"][number][]}>();
  const bucket=(key:string)=>{
    let found=group.get(key);
    if(!found){found={originByRuntimeElementId:new Map(),executionStatements:[]};group.set(key,found);}
    return found;
  };
  const originKey=(origin:ModuleOrigin|undefined)=>origin?.sourceDocumentId===undefined?undefined:
    sourceRosterKey(origin.sourceDocumentId,origin.sourceStatementIndex);
  for(const [id,origin] of materialization.originByRuntimeElementId){
    const key=originKey(origin);
    if(key!==undefined)bucket(key).originByRuntimeElementId.set(id,origin);
  }
  for(const entry of materialization.executionStatements){
    const keys=new Set([sourceRosterKey(entry.origin?.sourceDocumentId??root,entry.sourceStatementIndex),
      originKey(entry.origin),originKey(materialization.originByRuntimeElementId.get(entry.runtimeElementId))]);
    for(const key of keys)if(key!==undefined)bucket(key).executionStatements.push(entry);
  }
  const empty:MaterializedSourceRoster={originByRuntimeElementId:new Map(),executionStatements:[]};
  return (documentId:DocumentId,statementIndex:number):MaterializedSourceRoster=>group.get(sourceRosterKey(documentId,statementIndex))??empty;
};

const authoredRuntimeSourceOccurrencesForRoster = (
  document:SourceOwnershipDocument,
  statementIndex:number,
  authoredDocumentId?:DocumentId,
  index?: ReturnType<typeof materializedSourceRosterIndex>
):readonly AuthoredRuntimeSourceOccurrence[]|null=>{
  const context=document.moduleRuntimeContext;
  const root=context?.documentFor(context.rootDocumentId);
  const selected=context?.documentFor(authoredDocumentId??context.rootDocumentId);
  if(!context?.valid||context.analysis.graph!==context.graph||!root||!selected||
     root.sourceIdentity.kind!=="root-current"||root.sourceIdentity.sourceRevision!==document.statementMap.sourceRevision||
     document.moduleMaterialization?.rootDocumentId!==undefined&&document.moduleMaterialization.rootDocumentId!==context.rootDocumentId)return null;
  const identity=selected.statementIdByStatementIndex.get(statementIndex);
  const sourceInfo=identity&&selected.statementMap.statementRangeById.get(identity);
  if(!identity||!sourceInfo||sourceInfo.statementIndex!==statementIndex)return null;
  if(selected.documentId===context.rootDocumentId&&document.statementMap.statementIdByStatementIndex?.get(statementIndex)!==identity)return null;
  const materialization=document.moduleMaterialization;
  const occurrences:AuthoredRuntimeSourceOccurrence[]=[];
  const ids=new Set<string>();
  const occurrencePaths=new Set<string>();
  const append=(runtimeElementId:string,entry?:ModuleMaterialization["executionStatements"][number])=>{
    if(ids.has(runtimeElementId))return false;
    const owner=sourceOwnerForRuntimeElementId(document,runtimeElementId);
    if(!owner||owner.sourceStatementId!==identity||owner.sourceStatementIndex!==statementIndex||
       owner.statement.sourceRevision!==sourceInfo.sourceRevision||owner.statement.kind!==sourceInfo.kind||
       owner.statement.line!==sourceInfo.line||owner.statement.endLine!==sourceInfo.endLine||
       owner.statement.range.startLine!==sourceInfo.range.startLine||owner.statement.range.endLine!==sourceInfo.range.endLine||
       (owner.kind==="ordinary"?selected.documentId!==context.rootDocumentId:
       owner.sourceIdentity?.documentId!==selected.documentId||owner.sourceIdentity.localIdentity!==identity||
       !owner.source||!sameDocumentSourceIdentity(owner.source,selected.sourceIdentity)))return false;
    const origin=owner.origin;
    const sourceInstancePath=origin?.instancePath??[];
    const runtimeInstancePath=origin?.runtimeInstancePath??sourceInstancePath;
    const same=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every((part,index)=>part===b[index]);
    if(entry&&(entry.sourceStatementId!==identity||entry.sourceStatementIndex!==statementIndex||
       entry.origin!==origin||!same(entry.instancePath,sourceInstancePath)||
       !same(entry.runtimeInstancePath??entry.instancePath,runtimeInstancePath)))return false;
    if(origin&&context.qualifiesRuntimePaths&&!origin.runtimeInstancePath)return false;
    const key=JSON.stringify([sourceInstancePath,runtimeInstancePath]);
    if(occurrencePaths.has(key))return false;
    ids.add(runtimeElementId);occurrencePaths.add(key);
    occurrences.push({owner,sourceInstancePath,runtimeInstancePath});return true;
  };
  const roster=materialization?(index?.(selected.documentId,statementIndex)??materialization):undefined;
  const materialized=roster&&exactMaterializedExecutionRosterForRows(roster,origin=>
    origin.sourceDocumentId===selected.documentId&&origin.sourceStatementIndex===statementIndex);
  if(materialization&&!materialized)return null;
  const provenRows=new Set(materialized??[]);
  for(const entry of roster?.executionStatements??[]){
    const entryDocumentId=entry.origin?.sourceDocumentId??context.rootDocumentId;
    if(entryDocumentId!==selected.documentId||entry.sourceStatementIndex!==statementIndex)continue;
    if(entry.origin&&!provenRows.delete(entry))return null;
    if(!append(entry.runtimeElementId,entry))return null;
  }
  if(provenRows.size)return null;
  // An ordinary root drawable without Module materialization is still an
  // exact StatementMap owner. A materialized origin must never fall through.
  if(selected.documentId===context.rootDocumentId){
    const id=document.statementMap.elementIdByStatementIndex.get(statementIndex);
    if(id){
      if(materialization){if(!ids.has(id))return null;}
      else if(!append(id))return null;
    }
  }
  return occurrences;
};

export const authoredRuntimeSourceOccurrences = (
  document:SourceOwnershipDocument, statementIndex:number, authoredDocumentId?:DocumentId
):readonly AuthoredRuntimeSourceOccurrence[]|null=>
  authoredRuntimeSourceOccurrencesForRoster(document,statementIndex,authoredDocumentId);

/** A selected runtime ID is a current authored occurrence only if its
 * reverse owner belongs to the exact document-qualified forward roster.
 * The same roster boundary is used by Reveal; consumers must not replace a
 * missing or duplicated execution row with the reverse origin alone. */
const exactAuthoredRuntimeSourceOccurrenceForRoster = (
  document: SourceOwnershipDocument, runtimeElementId: ElementId,
  index?: ReturnType<typeof materializedSourceRosterIndex>
): AuthoredRuntimeSourceOccurrence | null => {
  const context=document.moduleRuntimeContext;
  if(!context)return null;
  const owner=sourceOwnerForRuntimeElementId(document,runtimeElementId);
  if(!owner)return null;
  const occurrences=authoredRuntimeSourceOccurrencesForRoster(document,owner.sourceStatementIndex,
    owner.sourceDocumentId??context.rootDocumentId,index);
  return occurrences?.find(row=>row.owner.runtimeElementId===runtimeElementId)??null;
};

export const exactAuthoredRuntimeSourceOccurrenceFor = (
  document: SourceOwnershipDocument, runtimeElementId: ElementId
): AuthoredRuntimeSourceOccurrence | null => exactAuthoredRuntimeSourceOccurrenceForRoster(document,runtimeElementId);

/** One index per synchronous compiler/publication read, never retained
 * globally across a changed graph. Selection still uses the same exact proof. */
/** Both lookup views share the same fresh, declaration-keyed exact
 * roster. Consumers which need all occurrences (subtree moves) must not
 * independently filter a partial execution list. */
const createAuthoredRuntimeRosterLookup=(document:SourceOwnershipDocument)=>{
  const context=document.moduleRuntimeContext;
  const index=context&&document.moduleMaterialization?materializedSourceRosterIndex(document.moduleMaterialization,context.rootDocumentId):undefined;
  const cache=new Map<string,{rows:readonly AuthoredRuntimeSourceOccurrence[];byId:ReadonlyMap<ElementId,AuthoredRuntimeSourceOccurrence>}|null>();
  return (statementIndex:number,authoredDocumentId?:DocumentId)=>{
    if(!context)return null;
    const id=authoredDocumentId??context.rootDocumentId;
    const key=sourceRosterKey(id,statementIndex);
    if(!cache.has(key)){
      const rows=authoredRuntimeSourceOccurrencesForRoster(document,statementIndex,id,index);
      cache.set(key,rows?{rows,byId:new Map(rows.map(row=>[row.owner.runtimeElementId,row]))}:null);
    }
    return cache.get(key)??null;
  };
};
export const createAuthoredRuntimeSourceOccurrencesLookup=(document:SourceOwnershipDocument)=>{
  const lookup=createAuthoredRuntimeRosterLookup(document);
  return (statementIndex:number,authoredDocumentId?:DocumentId)=>lookup(statementIndex,authoredDocumentId)?.rows??null;
};
export const createExactAuthoredRuntimeSourceOccurrenceLookup = (document:SourceOwnershipDocument) => {
  const lookup=createAuthoredRuntimeRosterLookup(document);
  return (runtimeElementId:ElementId)=>{
    if(!document.moduleRuntimeContext)return null;
    const owner=sourceOwnerForRuntimeElementId(document,runtimeElementId);
    return owner?lookup(owner.sourceStatementIndex,owner.sourceDocumentId)?.byId.get(runtimeElementId)??null:null;
  };
};

/** Build the source-owner view used by editor/navigation consumers. */
export const sourceOwnerByRuntimeElementId = (
  document: SourceOwnershipDocument
): ReadonlyMap<ElementId, SourceOwner> => {
  const owners = new Map<ElementId, SourceOwner>();
  for (const elementId of document.statementMap.byElementId.keys()) {
    const owner = sourceOwnerForRuntimeElementId(document, elementId);
    if (owner) owners.set(elementId, owner);
  }
  for (const elementId of document.moduleMaterialization?.originByRuntimeElementId.keys() ?? []) {
    const owner = sourceOwnerForRuntimeElementId(document, elementId);
    if (owner) owners.set(elementId, owner);
  }
  return owners;
};


/** Resolve a pure authored namespace to its actual drawable descendants.
 * The namespace itself never acquires a runtime geometry identity. Follow
 * exact authored owner identities and instance ancestry, not displayed names. */
export const authoredNamespaceRuntimeDescendants = (
  document: SourceOwnershipDocument,
  namespaceIndex: number,
  elements: readonly CadElement[],
  generatedTemplates: ReadonlyMap<ElementId, ElementId> = new Map()
): readonly ElementId[] => {
  const statements = document.statements;
  if (!statements || statements[namespaceIndex]?.kind !== "namespace") return [];
  const rootDocumentId = document.moduleRuntimeContext?.rootDocumentId ?? document.moduleMaterialization?.rootDocumentId;
  const owners = sourceOwnerByRuntimeElementId(document);
  const byId = new Map(elements.map(element=>[element.id,element]));
  const lexicalDescendant = (id: ElementId) => {
    const owner = owners.get(id);
    if (!owner || (owner.sourceDocumentId !== undefined && owner.sourceDocumentId !== rootDocumentId) ||
        document.statementMap.statementIdByStatementIndex?.get(owner.sourceStatementIndex) !== owner.sourceStatementId) return false;
    let enclosing = statements[owner.sourceStatementIndex]?.enclosing;
    while (enclosing) {
      if (enclosing.statementIndex === namespaceIndex) return true;
      enclosing = statements[enclosing.statementIndex]?.enclosing;
    }
    return false;
  };
  const belongs = (id: ElementId) => {
    let element = byId.get(id);
    const seen = new Set<ElementId>();
    while (element && !seen.has(element.id)) {
      seen.add(element.id);
      if (lexicalDescendant(element.id)) return true;
      element = element.parentGroupId ? byId.get(element.parentGroupId) : undefined;
    }
    return false;
  };
  const isDrawable = (element: CadElement) => !["group","conditionalGroup","forGroup","moduleInstance"].includes(element.type);
  const candidates = elements.filter(element=>isDrawable(element)&&belongs(element.id)).map(element=>element.id);
  for (const [id,template] of generatedTemplates) {
    const element = byId.get(template);
    if (element && isDrawable(element) && belongs(template)) candidates.push(id);
  }
  return candidates;
};
