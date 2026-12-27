import type { GeometryValueOccurrence } from "../model/cadDocumentTypes";
import { geometryValueOccurrenceKey } from "../model/geometryValueOccurrence";
import type { ModuleGeometryInterfaceType } from "./moduleGeometryInterfaces";
import type { ElementId, CadElement } from "../types/geometry";
import type { CompiledDslDocument } from "./dslDocument";
import { authoredRuntimeSourceOccurrences,exactMaterializedExecutionRoster,sourceOwnerForRuntimeElementId } from "./sourceOwnership";
import type { DocumentId } from "../document/multiDocumentPrimitives";
import type { ModuleGeometryRuntimeCompilation } from "./moduleGeometryRuntime";
import { authoredGeometryOperandTarget } from "./dslAuthoredGeometrySemanticSites";
import { sourcePresentationNamedScopePath } from "./sourceLexicalNamespaceIndex";
import type { ModuleGeometryPropertySourceTarget, ModuleGeometrySourceTarget } from "./moduleSemanticTypes";
import type {
  DslCanvasRevealSemanticTarget,
  DslCanvasRevealSourceTarget
} from "./dslCanvasRevealQuery";

export type DslRevealRuntimeProjectionInput = {
  target: DslCanvasRevealSourceTarget;
  compiled: Pick<CompiledDslDocument,"statementMap" | "moduleSemanticAnalysis" | "sourceSemanticAnalysis" | "moduleMaterialization"> &
    Partial<Pick<CompiledDslDocument,"moduleRuntimeContext" | "statements" | "geometryValueProgram" | "sourceLexicalNamespace">>;
  moduleGeometryRuntime?: ModuleGeometryRuntimeCompilation;
  elements: readonly CadElement[];
};

export type DslRevealRuntimeProjection = {
  /** Raw semantic/runtime candidates, before any host presentation filtering. */
  candidates: readonly (ElementId | null)[];
  /** The authored statement-owner candidates used by Reveal fallback. */
  ownerCandidates: readonly (ElementId | null)[];
  /** Statement-owner candidates are generated templates, not ordinary IDs. */
  generatedDeclaration?: true;
};

/** JSON-safe raw candidates for an authored statement-owner target. */
export type DslRevealRuntimeStatementOwnerProjection = Pick<DslRevealRuntimeProjection, "candidates" | "generatedDeclaration">;

/** Exact graph-side semantic projection; Canvas still owns live revealability. */
export type DslRevealRuntimeSemanticProjection = DslRevealRuntimeProjection & {
  unresolvedCause: "ambiguous" | "unresolved";
  /** null indicates an ambiguous or incomplete immutable geometry occurrence. */
  immutableGeometry?: DslRevealImmutableGeometryTarget | null;
};

export type DslRevealRuntimeNavigationProjection =
  | DslRevealRuntimeStatementOwnerProjection
  | DslRevealRuntimeSemanticProjection;

export const isDslRevealRuntimeSemanticProjection = (
  projection: DslRevealRuntimeNavigationProjection | undefined
): projection is DslRevealRuntimeSemanticProjection => Boolean(
  projection && "ownerCandidates" in projection && Array.isArray(projection.ownerCandidates) &&
  "unresolvedCause" in projection &&
  (projection.unresolvedCause === "unresolved" || projection.unresolvedCause === "ambiguous")
);

const sameInstancePath = (left: readonly string[], right: readonly string[]) =>
  left.length === right.length && left.every((identity, index) => identity === right[index]);

const uniquePaths = (paths: readonly (readonly string[])[]) => {
  const seen = new Set<string>();
  const result: string[][] = [];
  for (const path of paths) {
    const key = JSON.stringify(path);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push([...path]);
  }
  return result;
};

type RevealOccurrencePath={source:readonly string[];runtime:readonly string[]};
const semanticInstancePaths = (
  compiled: DslRevealRuntimeProjectionInput["compiled"],
  sourceStatementIndex: number,
  exact = false
): readonly RevealOccurrencePath[] | null => {
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const context=compiled.moduleRuntimeContext;
  const definitions = analysis?.definitions.filter((candidate) =>
    candidate.bodyStatements.some((body) => body.statementIndex === sourceStatementIndex) ||
    candidate.sourceExportEntries?.some(slot => slot.blockStatementIndex === sourceStatementIndex))??[];
  if(definitions.length>1)return null;
  const definition=definitions[0];
  if (!definition) return [{source:[],runtime:[]}];

  if(context){
    if(!context.valid||context.analysis.graph!==context.graph||
       definition.identity?.documentId!==context.rootDocumentId||definition.identity.localIdentity!==definition.statementId||
       !compiled.statementMap||compiled.moduleMaterialization?.rootDocumentId!==context.rootDocumentId)return null;
    const ownership={statementMap:compiled.statementMap,moduleMaterialization:compiled.moduleMaterialization,
      moduleRuntimeContext:context,statements:compiled.statements};
    const paths:RevealOccurrencePath[]=[];
    const runtimePaths=new Set<string>();
    const roster=exactMaterializedExecutionRoster(compiled.moduleMaterialization,origin=>
      origin.kind==="moduleInstance"&&origin.moduleDefinitionIdentity?.documentId===context.rootDocumentId&&
      origin.moduleDefinitionIdentity.localIdentity===definition.statementId);
    if(!roster)return null;
    for(const entry of roster){
      const origin=entry.origin;
      if(entry.type!=="moduleInstance"||origin?.kind!=="moduleInstance")return null;
      const owner=sourceOwnerForRuntimeElementId(ownership,entry.runtimeElementId);
      if(!owner||owner.kind!=="moduleInstance"||owner.origin!==origin||
        !sameInstancePath(entry.instancePath,origin.instancePath)||
        !sameInstancePath(entry.runtimeInstancePath??entry.instancePath,origin.runtimeInstancePath??origin.instancePath)||
        context.qualifiesRuntimePaths&&!origin.runtimeInstancePath)return null;
      const runtime=origin.runtimeInstancePath??origin.instancePath,key=JSON.stringify(runtime);
      if(runtimePaths.has(key))return null;
      runtimePaths.add(key);paths.push({source:origin.instancePath,runtime});
    }
    return paths;
  }
  const paths = compiled.moduleMaterialization?.executionStatements
    .filter((entry) =>
      entry.type === "moduleInstance" &&
      entry.origin?.moduleDefinitionStatementId === definition.statementId &&
      (!exact || (definition.identity
        ? entry.origin.moduleDefinitionIdentity?.documentId === definition.identity.documentId &&
          entry.origin.moduleDefinitionIdentity.localIdentity === definition.identity.localIdentity
        : analysis?.documentId === undefined || entry.origin.moduleDefinitionDocumentId === analysis.documentId)))
    .map((entry) => entry.instancePath) ?? [];
  return uniquePaths(paths).map(path=>({source:path,runtime:path}));
};

export type DslRevealImmutableGeometryTarget = {
  occurrence:GeometryValueOccurrence;
  interfaceType:ModuleGeometryInterfaceType;
  pointKey?:string;
  /** Presentation name proven from the same exact declaration and occurrence.
   * A missing name does not invalidate a proven shape. */
  displayName?: string;
  /** A template identity is not an iteration. Resolve all generated pieces
   * against the same current evaluation as the value, or omit the name. */
  generatedDisplayName?: {
    parts: readonly {name:string; generatedOwnerId?:ElementId; indexed?:true}[];
    suffix: string;
  };
};

const immutableRevealDisplayName = (
  compiled: DslRevealRuntimeProjectionInput["compiled"],
  entry: NonNullable<CompiledDslDocument["geometryValueProgram"]>[number],
  pointKey?: string
): Pick<DslRevealImmutableGeometryTarget,"displayName" | "generatedDisplayName"> | undefined => {
  const context = compiled.moduleRuntimeContext;
  // Runtime generations are not source ordinals. Do not expose transport
  // identities or unknown point keys as names.
  if (entry.occurrence.runtimeGeneration !== undefined ||
      pointKey !== undefined && !["start","end","center"].includes(pointKey)) return undefined;
  const path = entry.occurrence.instancePath;
  const parts: {name:string; generatedOwnerId?:ElementId; indexed?:true}[] = [];
  let inGeneratedInstance = false;
  let definitionDocumentId = context?.rootDocumentId;
  const authoredNameParts = (statementIndex: number, statementId: string, documentId: DocumentId | undefined,
    kind: "typedDeclaration" | "moduleInstance") => {
    const document = context?.documentFor(documentId);
    if (context && !document) return null;
    const statements = document?.statements ?? compiled.statements;
    const namespace = document?.sourceLexicalNamespace ?? compiled.sourceLexicalNamespace;
    const ids = document?.statementIdByStatementIndex ?? compiled.statementMap?.statementIdByStatementIndex;
    if (!statements || !namespace || ids?.get(statementIndex) !== statementId) return null;
    const statement = statements[statementIndex];
    if (statement?.kind !== kind || !statement.name) return null;
    const scope = sourcePresentationNamedScopePath(statements, namespace, statementIndex);
    return scope ? { ...scope, name:statement.name } : null;
  };
  for (let length=1; length<=path.length; length++) {
    const rows = compiled.moduleMaterialization?.executionStatements.filter(row =>
      row.origin?.kind === "moduleInstance" &&
      sameInstancePath(row.origin.runtimeInstancePath ?? row.origin.instancePath, path.slice(0, length))) ?? [];
    if (rows.length !== 1) return undefined;
    const origin = rows[0]!.origin!;
    const callerDocumentId = origin.sourceDocumentId ?? definitionDocumentId;
    if (context && (callerDocumentId !== definitionDocumentId || !origin.moduleDefinitionDocumentId)) return undefined;
    const instance = authoredNameParts(origin.sourceStatementIndex, origin.sourceStatementId, callerDocumentId, "moduleInstance");
    if (!instance) return undefined;
    inGeneratedInstance ||= instance.generated;
    parts.push(...instance.names.map(name=>({name})), {name:instance.name,
      ...(inGeneratedInstance ? {generatedOwnerId:rows[0]!.runtimeElementId} : {}),
      ...(instance.generated ? {indexed:true as const} : {})});
    definitionDocumentId = origin.moduleDefinitionDocumentId;
  }
  const declaration = authoredNameParts(entry.sourceStatementIndex, entry.sourceStatementId, definitionDocumentId, "typedDeclaration");
  if (!declaration || declaration.generated) return undefined;
  parts.push(...declaration.names.map(name=>({name})), {name:declaration.name});
  const member = entry.occurrence.mappedMemberIndex;
  const suffix = (member === undefined ? "" : `[${member}]`) + (pointKey ? `.${pointKey}` : "");
  return inGeneratedInstance ? {generatedDisplayName:{parts,suffix}} :
    {displayName:parts.map(part=>part.name).join("::")+suffix};
};

/** Reuse the compiler's canonical lowering; never infer a value from a
 * drawable owner, definition name, or a different live instance. */
export const projectDslRevealImmutableGeometry = (
  { target, compiled, moduleGeometryRuntime, elements }: DslRevealRuntimeProjectionInput
): DslRevealImmutableGeometryTarget | null | undefined => {
  if(target.kind!=="semantic")return undefined;
  const {semantic}=target;
  if(semantic.kind==="geometry-reference"&&semantic.exactOccurrence==="generated-part-declaration")return undefined;
  const reference=semantic.reference;
  if(!reference.target||!["resolved","deferred"].includes(reference.resolution))return undefined;
  const paths=semanticInstancePaths(compiled,semantic.sourceStatementIndex,true);
  const destination=semantic.kind==="geometry-reference"?authoredGeometryOperandTarget(semantic,"reveal"):semantic.reference.target;
  const knownValue=reference.target.kind==="geometryValue"||reference.target.kind==="geometryValueProperty";
  if(!destination)return knownValue?null:undefined;
  if(!paths)return knownValue?null:undefined;
  const candidates=paths.map(path=>{
    if(destination.kind==="geometryValue"||destination.kind==="geometryValueProperty"){
      // An authored const alias may lower to the drawable it reads in
      // ordinary consumers. Reveal its own evaluated immutable occurrence,
      // not that drawable: the compiler's geometry-value program is the
      // authoritative roster for the declared snapshot.
      const context=compiled.moduleRuntimeContext;
      if(context&&(!destination.identity||
        context.documentFor(destination.identity.documentId)?.statementIdByStatementIndex.get(destination.statementIndex)!==destination.statementId))return undefined;
      const entries=(compiled.geometryValueProgram??[]).filter(entry=>
        entry.sourceStatementId===destination.statementId&&entry.sourceStatementIndex===destination.statementIndex&&
        entry.declaredInterfaceType===destination.declaredInterfaceType&&
        entry.occurrence.mappedMemberIndex===undefined&&entry.occurrence.runtimeGeneration===undefined&&
        (destination.ownerModuleDefinitionStatementId
          ? entry.occurrence.instancePath.length>0&&
            entry.occurrence.instancePath.length<=path.runtime.length&&entry.occurrence.instancePath.every((part,index)=>part===path.runtime[index])&&
            (!context||compiled.moduleMaterialization?.executionStatements.some(row=>row.origin?.kind==="moduleInstance"&&
              row.origin.moduleDefinitionIdentity?.localIdentity===destination.ownerModuleDefinitionStatementId&&
              row.origin.moduleDefinitionIdentity?.documentId===destination.identity?.documentId&&
              sameInstancePath(row.origin.runtimeInstancePath??row.origin.instancePath,entry.occurrence.instancePath)))
          : entry.occurrence.instancePath.length===0&&(!context||destination.identity?.documentId===context.rootDocumentId)));
      if(entries.length===1)return {occurrence:entries[0]!.occurrence,pointKey:destination.pointKey,
        stagePath:destination.stagePath,fallbackType:destination.declaredInterfaceType};
      // Do not return a drawable backing target for a declared immutable
      // value whose own occurrence is absent or ambiguous.
      return undefined;
    }
    const native=semantic.kind==="geometry-reference"
      ?moduleGeometryRuntime?.resolveImmutableGeometryTarget?.({kind:"reference",target:authoredGeometryOperandTarget(semantic,"reveal")!},path.runtime,new Map(elements.map(element=>[element.id,element])))
      :moduleGeometryRuntime?.resolveImmutableGeometryTarget?.({kind:"property",target:semantic.reference.target!},path.runtime,new Map(elements.map(element=>[element.id,element])));
    if(native===null)return null;
    if(native){
      const endpoint=semantic.kind==="geometry-reference"?semantic.authoredEndpoint?.key:undefined;
      if(endpoint&&native.pointKey&&endpoint!==native.pointKey)return null;
      return {occurrence:native.occurrence,pointKey:endpoint??native.pointKey,stagePath:native.stagePath,
        fallbackType:native.interfaceType,declared:native.declared};
    }
    if(moduleGeometryRuntime?.resolveImmutableGeometryTarget)return undefined;
    if(semantic.kind==="geometry-reference"){
      // The path interface is larger than a straight line. A path-valued
      // source selection must preserve that declared interface.
      const operand=authoredGeometryOperandTarget(semantic,"reveal");
      if(!operand)return undefined;
      const endpoint=semantic.authoredEndpoint?.key;
      const expected=endpoint?("pointKey" in operand&&operand.pointKey?"point":"path"):
        semantic.reference.expectedGeometryKind==="point"?"point":"path";
      const lowered=moduleGeometryRuntime?.resolveBuiltinTarget(operand,path.runtime,expected);
      if(lowered?.kind!=="geometryValue")return undefined;
      if(endpoint&&lowered.pointKey&&endpoint!==lowered.pointKey)return null;
      return {occurrence:lowered.occurrence,pointKey:endpoint??lowered.pointKey,stagePath:lowered.stagePath,
        fallbackType:lowered.geometryType};
    }
    const lowered=moduleGeometryRuntime?.resolvePropertyTarget(semantic.reference.target!,path.runtime,new Map(elements.map(element=>[element.id,element])));
    if(lowered?.kind!=="value")return undefined;
    return {occurrence:lowered.occurrence,pointKey:lowered.pointKey,stagePath:lowered.stagePath,
      fallbackType:undefined};
  });
  if(!candidates.some(Boolean))return knownValue||candidates.includes(null)?null:undefined;
  const only=candidates[0];
  if(candidates.length!==1||!only||only.stagePath&&!(only.stagePath.length===1&&only.stagePath[0]==="final"))return null;
  const key=geometryValueOccurrenceKey(only.occurrence);
  const origins=compiled.geometryValueProgram?.filter(entry=>geometryValueOccurrenceKey(entry.occurrence)===key)??[];
  if(origins.length>1||origins[0]?.frameOwnerIds?.length||("declared" in only&&only.declared&&origins.length!==1))return null;
  // Frame-local template values deliberately reuse a storage occurrence.
  // Without an exact runtime member identity a declaration cannot choose
  // one iteration's last computed value as its Reveal target.
  const interfaceType=origins[0]?.declaredInterfaceType??only.fallbackType;
  if(!interfaceType)return null;
  const display = origins[0] && immutableRevealDisplayName(compiled, origins[0], only.pointKey);
  return {occurrence:only.occurrence,interfaceType,...(only.pointKey?{pointKey:only.pointKey}:{}), ...display};
};

// Distinguish a valid absence from an invalid current runtime roster.
// The latter must not grant a containing-statement fallback.
const invalidRuntimeOwner=Symbol("invalid-runtime-owner");
type RuntimeOwnerCandidate=ElementId|null|typeof invalidRuntimeOwner;
const runtimeElementIdForSourceGeometry = (
  compiled: DslRevealRuntimeProjectionInput["compiled"],
  statementIndex: number,
  path: RevealOccurrencePath,
  sourceIdentity?:{localIdentity:string;documentId:DocumentId}
): RuntimeOwnerCandidate => {
  const context=compiled.moduleRuntimeContext;
  if(context){
    if(!compiled.statementMap)return invalidRuntimeOwner;
    const documentId=sourceIdentity?.documentId??context.rootDocumentId;
    const source=context.documentFor(documentId);
    if(!source||sourceIdentity&&source.statementIdByStatementIndex.get(statementIndex)!==sourceIdentity.localIdentity)return invalidRuntimeOwner;
    const owners=authoredRuntimeSourceOccurrences({...compiled,statementMap:compiled.statementMap},statementIndex,documentId);
    // A lexical reference may name a drawable in the current Module or
    // an enclosing/definition root. Require the exact authored and runtime
    // ancestor path; unrelated siblings with identical local IDs never match.
    if(!owners)return invalidRuntimeOwner;
    const isPrefix=(prefix:readonly string[],full:readonly string[])=>prefix.length<=full.length&&prefix.every((part,index)=>part===full[index]);
    const rows=owners.filter(row=>isPrefix(row.sourceInstancePath,path.source)&&isPrefix(row.runtimeInstancePath,path.runtime));
    return rows.length>1?invalidRuntimeOwner:rows[0]?.owner.runtimeElementId??null;
  }
  const instancePath=path.source;
  if (instancePath.length === 0) {
    return compiled.moduleMaterialization?.elementIdBySourceStatementIndex.get(statementIndex) ??
      compiled.statementMap?.elementIdByStatementIndex.get(statementIndex) ??
      null;
  }
  return compiled.moduleMaterialization?.executionStatements.find((entry) =>
    entry.sourceStatementIndex === statementIndex &&
    sameInstancePath(entry.instancePath, instancePath)
  )?.runtimeElementId ?? null;
};

const directGeometryTargetId = (
  compiled: DslRevealRuntimeProjectionInput["compiled"],
  target: ModuleGeometrySourceTarget,
  path: RevealOccurrencePath,
  exact = false
): RuntimeOwnerCandidate => {
  if (target.kind !== "sourceGeometry") return null;
  if(compiled.moduleRuntimeContext){
    if(target.identity&&target.identity.localIdentity!==target.statementId)return invalidRuntimeOwner;
    return runtimeElementIdForSourceGeometry(compiled,target.statementIndex,path,target.identity??
      {documentId:compiled.moduleRuntimeContext.rootDocumentId,localIdentity:target.statementId});
  }
  const instancePath=path.source;
  if (!exact) return runtimeElementIdForSourceGeometry(compiled, target.statementIndex, path);
  const materialization = compiled.moduleMaterialization;
  const rootId = materialization?.rootDocumentId ??
    (compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis)?.documentId;
  if (target.identity && (target.identity.localIdentity !== target.statementId ||
    target.identity.documentId !== rootId)) return null;
  if (compiled.statementMap?.statementIdByStatementIndex?.get(target.statementIndex) !== target.statementId) return null;
  if (instancePath.length === 0) {
    return compiled.statementMap?.elementIdByStatementIndex.get(target.statementIndex) ?? null;
  }
  const entries = materialization?.executionStatements.filter(entry =>
    entry.sourceStatementIndex === target.statementIndex && entry.sourceStatementId === target.statementId &&
    sameInstancePath(entry.instancePath, instancePath) &&
    (rootId === undefined || (entry.origin?.sourceDocumentId === rootId &&
      entry.origin.sourceIdentity?.documentId === rootId &&
      entry.origin.sourceIdentity.localIdentity === target.statementId))
  ) ?? [];
  return entries.length === 1 ? entries[0]!.runtimeElementId : null;
};

const directPropertyTargetId = (
  compiled: DslRevealRuntimeProjectionInput["compiled"],
  target: ModuleGeometryPropertySourceTarget,
  path: RevealOccurrencePath
): RuntimeOwnerCandidate => {
  if(target.kind!=="sourceGeometryProperty")return null;
  if(target.identity&&target.identity.localIdentity!==target.statementId)return invalidRuntimeOwner;
  const context=compiled.moduleRuntimeContext;
  return runtimeElementIdForSourceGeometry(compiled,target.statementIndex,path,target.identity??
    (context?{documentId:context.rootDocumentId,localIdentity:target.statementId}:undefined));
};

const validatedLoweredDrawableId=(compiled:DslRevealRuntimeProjectionInput["compiled"],id:ElementId):RuntimeOwnerCandidate=>{
  if(!compiled.moduleRuntimeContext)return id;
  if(!compiled.statementMap)return invalidRuntimeOwner;
  const ownership={...compiled,statementMap:compiled.statementMap};
  const owner=sourceOwnerForRuntimeElementId(ownership,id);
  if(!owner)return invalidRuntimeOwner;
  const rows=authoredRuntimeSourceOccurrences(ownership,owner.sourceStatementIndex,owner.sourceDocumentId);
  return rows?.some(row=>row.owner.runtimeElementId===id)?id:invalidRuntimeOwner;
};

const semanticCandidates = ({
  semantic,
  compiled,
  moduleGeometryRuntime,
  elements,
  paths
}: {
  semantic: DslCanvasRevealSemanticTarget;
  paths:readonly RevealOccurrencePath[]|null;
  compiled: DslRevealRuntimeProjectionInput["compiled"];
  moduleGeometryRuntime?: ModuleGeometryRuntimeCompilation;
  elements: readonly CadElement[];
}): readonly RuntimeOwnerCandidate[] => {
  const exact = semantic.kind === "geometry-reference" && !!semantic.exactOccurrence;
  const singleton = exact && semantic.exactOccurrence !== "generated-part-declaration";
  if (!paths || paths.length === 0 || (singleton && paths.length !== 1)) return [null];
  const elementsById = new Map(elements.map((element) => [element.id, element]));

  if (semantic.kind === "geometry-reference") {
    const target = semantic.reference.target;
    if (!target || !["resolved", "deferred"].includes(semantic.reference.resolution)) return [null];
    return paths.map((instancePath) => {
      const direct = directGeometryTargetId(compiled, target, instancePath, exact);
      if(semantic.exactOccurrence==="generated-part-declaration"&&target.kind==="sourceGeometry"&&typeof direct==="string"){
        // The forward index alone is insufficient for local Canvas/Output
        // snapshots: prove the reverse authored member too, not its sibling.
        if(!compiled.statementMap||!elementsById.has(direct))return invalidRuntimeOwner;
        const owner=sourceOwnerForRuntimeElementId({...compiled,statementMap:compiled.statementMap},direct);
        if(!owner||owner.sourceStatementIndex!==target.statementIndex||
          owner.sourceStatementId!==target.statementId)return invalidRuntimeOwner;
      }
      if (direct || ((exact||compiled.moduleRuntimeContext) && target.kind === "sourceGeometry")) return direct;
      const lowered = moduleGeometryRuntime?.resolveBuiltinTarget(
        target,
        instancePath.runtime,
        semantic.reference.expectedGeometryKind
      );
      return lowered?.kind === "drawable" ? validatedLoweredDrawableId(compiled,lowered.elementId) : null;
    });
  }

  const target = semantic.reference.target;
  if (!target || !["resolved", "deferred"].includes(semantic.reference.resolution)) return [null];
  return paths.map((instancePath) => {
    const direct = directPropertyTargetId(compiled, target, instancePath);
    if (direct||compiled.moduleRuntimeContext&&target.kind==="sourceGeometryProperty") return direct;
    const runtime = moduleGeometryRuntime?.resolvePropertyTarget(target, instancePath.runtime, elementsById);
    return runtime?.kind === "runtime" ? validatedLoweredDrawableId(compiled,runtime.elementId) : null;
  });
};

const ownerCandidates = (
  compiled: DslRevealRuntimeProjectionInput["compiled"],
  sourceStatementIndex: number | null,
  authoredSourceDocumentId?: string
): readonly (ElementId | null)[] => {
  if (sourceStatementIndex === null) return [];
  const context=compiled.moduleRuntimeContext;
  if(context){
    if(!compiled.statementMap)return [];
    const doc=authoredSourceDocumentId===undefined?context.rootDocumentId:
      [...context.graph.nodes.keys()].find(id=>String(id)===authoredSourceDocumentId);
    if(!doc)return [];
    return authoredRuntimeSourceOccurrences({...compiled,statementMap:compiled.statementMap},sourceStatementIndex,doc)?.map(row=>row.owner.runtimeElementId)??[];
  }
  const materialized = compiled.moduleMaterialization?.executionStatements
    .filter((entry) => entry.sourceStatementIndex === sourceStatementIndex)
    .filter((entry) => authoredSourceDocumentId === undefined ||
      String(entry.origin?.sourceDocumentId) === authoredSourceDocumentId)
    .map((entry) => entry.runtimeElementId) ?? [];
  if (materialized.length > 0) return materialized;
  if (authoredSourceDocumentId !== undefined) return [];
  const direct = compiled.statementMap?.elementIdByStatementIndex.get(sourceStatementIndex);
  return direct ? [direct] : [];
};

/** Only a declaration/envelope of a named drawable inside an authored for
 * requests its generated roster. A semantic occurrence/reference is not this
 * declaration operation. The parser's enclosing chain is the authority. */
export const isGeneratedRevealDeclaration = (
  compiled: DslRevealRuntimeProjectionInput["compiled"],
  statementIndex: number,
  authoredSourceDocumentId?: string
): boolean => {
  const context = compiled.moduleRuntimeContext;
  if (context && authoredSourceDocumentId !== undefined && authoredSourceDocumentId !== context.rootDocumentId) return false;
  const statements = context?.documentFor(context.rootDocumentId)?.statements ?? compiled.statements;
  const declaration = statements?.[statementIndex];
  if (declaration?.kind !== "element" || !declaration.type || !declaration.name || declaration.extractPart ||
      declaration.type === "forGroup" || declaration.type === "conditionalGroup" || declaration.type === "group") return false;
  const visited = new Set<number>([statementIndex]);
  let enclosing = declaration.enclosing;
  while (enclosing) {
    if (visited.has(enclosing.statementIndex)) return false;
    visited.add(enclosing.statementIndex);
    const parent = statements?.[enclosing.statementIndex];
    if (!parent) return false;
    if (parent.kind === "element" && parent.type === "forGroup") return true;
    enclosing = parent.enclosing;
  }
  return false;
};

/**
 * Projects one authored statement-owner target through the exact current
 * module materialization. Hosts may transport this plain-data result without
 * requiring a local compiled document.
 */
export const projectDslRevealRuntimeStatementOwner = (
  compiled: Pick<DslRevealRuntimeProjectionInput["compiled"], "statementMap" | "moduleMaterialization"> &
    Partial<Pick<DslRevealRuntimeProjectionInput["compiled"],"moduleRuntimeContext"|"statements">>,
  sourceStatementIndex: number,
  authoredSourceDocumentId?: string
): DslRevealRuntimeStatementOwnerProjection => ({
  candidates: ownerCandidates(compiled, sourceStatementIndex, authoredSourceDocumentId),
  ...(isGeneratedRevealDeclaration(compiled, sourceStatementIndex, authoredSourceDocumentId) ? {generatedDeclaration:true as const} : {})
});

/**
 * Expands a Canvas-compatible Reveal source target into raw current runtime
 * identities. Hosts decide separately how those identities are presented.
 */
export const projectDslRevealRuntimeTarget = (
  input: DslRevealRuntimeProjectionInput
): DslRevealRuntimeProjection => {
  if (input.target.kind === "statement-owner") {
    const projection = projectDslRevealRuntimeStatementOwner(input.compiled, input.target.sourceStatementIndex);
    return { ...projection, ownerCandidates: projection.candidates };
  }

  const exact=input.target.semantic.kind==="geometry-reference"&&!!input.target.semantic.exactOccurrence;
  const paths=semanticInstancePaths(input.compiled,input.target.semantic.sourceStatementIndex,exact);
  const candidates=semanticCandidates({
    semantic: input.target.semantic,compiled: input.compiled,moduleGeometryRuntime: input.moduleGeometryRuntime,
    elements: input.elements,paths
  });
  if(!paths||candidates.some(candidate=>candidate===invalidRuntimeOwner))return {candidates:[null],ownerCandidates:[]};
  return {
    candidates:candidates.filter((candidate):candidate is ElementId|null=>candidate!==invalidRuntimeOwner),
    ownerCandidates:exact?[]:ownerCandidates(input.compiled,input.target.ownerSourceStatementIndex)
  };
};
