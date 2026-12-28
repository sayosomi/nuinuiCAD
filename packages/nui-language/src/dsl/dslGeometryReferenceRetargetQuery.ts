import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import { geometryValueSupportsDerivedPoint, numericStaticTargetForGeometryValueStatement } from "./dslPureGeometryConstruction";
import { compileDslDocument, sourceInterpretationFor, type CompiledDslDocument } from "./dslDocument";
import { preservesGeometrySetSelections } from "./geometrySetSelection";
import { parseDslSnapshot } from "./dslParser";
import {
  createDslSemanticOccurrenceIndex,
  dslSemanticIdentityKey,
  dslSemanticOccurrenceAt,
  dslSemanticDeclarationRange,
  semanticIdentityForModuleTarget,
  type DslSemanticIdentity,
  type DslSemanticOccurrenceIndex,
  type DslSemanticOccurrence
} from "./dslSemanticOccurrenceIndex";
import { queryDslReferences } from "./dslReferencesQuery";
import {
  formatDslReferencePath,
  parseDslAuthoredGeometryOperandReference,
  parseDslSourceReferenceAt,
  readDslReferencePathSegments,
  type DslReferencePath
} from "./dslReferenceTokens";
import {
  resolveSourceLexicalPath,
  resolveSourceLexicalDeclaration, sourceNamedScopePath, staticSourceOwnerForStatement,
  type SourceLexicalDeclaration
} from "./sourceLexicalNamespaceIndex";
import {
  resolveModuleLexicalPath,
  type ModuleLexicalParameterOverlay
} from "./moduleLexicalResolution";
import {
  isDerivedPointKeyForGeometryCategory,
  isLineEndpointPointKey
} from "../model/pointAnchors";
import {
  numericGeometryPropertySupportedByStaticTarget,
  numericGeometryStaticTargetForConstruction,
  numericGeometryStaticTargetForModuleInterface,
  sourceNumericGeometryPropertyFromSelectors
} from "../geometry/numericGeometryProperties";
import {
  isModuleGeometryInterfaceAssignable,
  moduleGeometryInterfaceTypeOf,
  moduleGeometryInterfaceTypeOfElement,
  type ModuleGeometryInterfaceType
} from "./moduleGeometryInterfaces";
import { isGeometryDeclarationCategory, type DslGeometryDeclarationCategory } from "./dslConstructions";
import type { DslStatement } from "./dslTypes";
import type { ModuleDefinitionSemantic, ResolvedModuleExport } from "./moduleSemanticTypes";
import { publicSlotTarget } from "./moduleSemanticEditor";
import type { SourceRevision, SourceSnapshot } from "./logicalStatementSourceMap";
import type { BindingAnalysis } from "../scalars/bindingAnalysis";
import { queryDslReferencePickTarget, queryDslReferencePickTargetAtOccurrence, type DslReferencePickTarget } from "./dslReferencePickQuery";
import { scanDslNesting } from "./dslArgScanner";

/** The exact semantic snapshot required by the retarget query. */
export type DslGeometryReferenceRetargetSemanticSnapshot = {
  sourceRevision: SourceRevision;
  sourceText?: string;
  compiled?: CompiledDslDocument;
  bindingAnalysis?: BindingAnalysis;
};

export type DslGeometryReferenceRetargetSnapshot = {
  source: SourceSnapshot;
  semantic?: DslGeometryReferenceRetargetSemanticSnapshot;
};

export type DslGeometryReferenceRetargetOccurrence = {
  /** The compiler-owned semantic occurrence range for A's path segment. */
  semanticRange: { from: number; to: number };
  /** The complete editable geometry path before any occurrence or property. */
  pathRange: { from: number; to: number };
  statementIndex: number;
  expectedGeometryInterface: ModuleGeometryInterfaceType;
  role: "geometry" | "endpoint" | "numericPropertyBase";
  property: string | null;
};

export type DslGeometryReferenceRetargetCandidate = {
  identity: DslSemanticIdentity;
  identityKey: string;
  name: string;
  interfaceType: ModuleGeometryInterfaceType;
  /** One correctly scoped source path per occurrence, in occurrence order. */
  referencePaths: readonly string[];
};

export type DslGeometryReferenceRetargetTarget = {
  sourceRevision: SourceRevision;
  identity: DslSemanticIdentity;
  identityKey: string;
  range: { from: number; to: number };
  declarationRange: { from: number; to: number };
  occurrences: readonly DslGeometryReferenceRetargetOccurrence[];
  candidates: readonly DslGeometryReferenceRetargetCandidate[];
};

export type DslGeometryReferenceRetargetEdit = {
  from: number;
  to: number;
  expectedText: string;
  newText: string;
};

export type DslGeometryReferenceRetargetEditPlan = {
  sourceRevision: SourceRevision;
  targetIdentity: DslSemanticIdentity;
  replacementIdentity: DslSemanticIdentity;
  edits: readonly DslGeometryReferenceRetargetEdit[];
  proposedSource: string;
};

export type DslGeometryReferenceRetargetRejection = {
  reason:
    | "stale-source"
    | "unavailable-semantics"
    | "invalid-target"
    | "incomplete-references"
    | "candidate-not-found"
    | "incompatible-candidate"
    | "unreachable-candidate"
    | "proposed-source-verification-failed";
};

export type DslGeometryReferenceRetargetEditPlanResult =
  | { status: "ok"; plan: DslGeometryReferenceRetargetEditPlan }
  | { status: "rejected"; rejection: DslGeometryReferenceRetargetRejection };

type ExactSnapshot = {
  source: SourceSnapshot;
  compiled: CompiledDslDocument;
};

type SourceGeometryCandidate = {
  identity: DslSemanticIdentity;
  identityKey: string;
  name: string;
  interfaceType: ModuleGeometryInterfaceType;
  statementIndex: number;
  ownerModuleDefinitionIndex: number | null;
  declaration: SourceLexicalDeclaration;
  category: DslGeometryDeclarationCategory | null;
  moduleExportAliases: ModuleExportAlias[];
};

type ModuleExportAlias = {
  instanceStatementId: string;
  instanceStatementIndex: number;
  instanceName: string;
  ownerModuleDefinitionIndex: number | null;
  exportName: string;
};

type ModuleParameterCandidate = {
  identity: DslSemanticIdentity;
  identityKey: string;
  name: string;
  interfaceType: ModuleGeometryInterfaceType;
  statementIndex: number;
  ownerModuleDefinitionIndex: number;
  parameterIndex: number;
};

type GeometryCandidate = SourceGeometryCandidate | ModuleParameterCandidate;
type ModuleSemanticParameter = ModuleDefinitionSemantic["parameters"][number];

type ParsedOccurrence = DslGeometryReferenceRetargetOccurrence & {
  semanticOccurrence: DslSemanticOccurrence;
  requiresDrawable?: true;
  authoredModuleReceiver?: { instanceStatementId: string; source: string };
};

type CandidateResolution = {
  path: string;
};

const semanticSourceText = (semantic: DslGeometryReferenceRetargetSemanticSnapshot) =>
  semantic.sourceText ?? semantic.compiled?.spans.sourceMap.source;

const exactSnapshot = (
  snapshot: DslGeometryReferenceRetargetSnapshot
): { snapshot: ExactSnapshot; rejection: null } | { snapshot: null; rejection: DslGeometryReferenceRetargetRejection } => {
  const { source, semantic } = snapshot;
  if (source.normalizedSource.includes("\r") || semantic?.sourceRevision !== source.sourceRevision) {
    return { snapshot: null, rejection: { reason: "stale-source" } };
  }
  if (!semantic?.compiled || semanticSourceText(semantic) !== source.normalizedSource) {
    return { snapshot: null, rejection: { reason: "unavailable-semantics" } };
  }
  const compiled = semantic.bindingAnalysis && semantic.compiled.bindingAnalysis !== semantic.bindingAnalysis
    ? { ...semantic.compiled, bindingAnalysis: semantic.bindingAnalysis }
    : semantic.compiled;
  if (
    compiled.spans.sourceMap.source !== source.normalizedSource ||
    compiled.spans.sourceMap.sourceRevision !== source.sourceRevision ||
    !compiled.statementMap ||
    compiled.statementMap.sourceRevision !== source.sourceRevision ||
    !compiled.sourceLexicalNamespace
  ) {
    return { snapshot: null, rejection: { reason: "unavailable-semantics" } };
  }
  return { snapshot: { source, compiled }, rejection: null };
};

const moduleOwnerIndexOf = (statements: readonly DslStatement[], statementIndex: number): number | null => {
  const visited = new Set<number>();
  let enclosing = statements[statementIndex]?.enclosing ?? null;
  while (enclosing && !visited.has(enclosing.statementIndex)) {
    visited.add(enclosing.statementIndex);
    if (statements[enclosing.statementIndex]?.kind === "moduleDefinition") return enclosing.statementIndex;
    enclosing = statements[enclosing.statementIndex]?.enclosing ?? null;
  }
  return null;
};

const statementIndexAt = (compiled: CompiledDslDocument, from: number, to: number): number | null => {
  const matches = compiled.statements.flatMap((statement, statementIndex) =>
    statement.physicalSpan.segments.some((segment) => from >= segment.from && to <= segment.to)
      ? [statementIndex]
      : []
  );
  return matches.length === 1 ? matches[0]! : null;
};

const namespacePathForDeclaration = (
  compiled: CompiledDslDocument,
  declaration: SourceLexicalDeclaration
): readonly string[] => {
  const namespace = compiled.sourceLexicalNamespace;
  if (!namespace) return [declaration.name];
  const owner = staticSourceOwnerForStatement(namespace, declaration.statementIndex);
  const path = sourceNamedScopePath(compiled.statements, namespace, declaration.scopeId,
    owner?.boundary.id ?? namespace.scopeIndex.rootScopeId);
  return path ? [...path,declaration.name] : [declaration.name];
};

const exportGeometryIdentity = (
  compiled: CompiledDslDocument,
  definition: ModuleDefinitionSemantic,
  exported: Extract<ResolvedModuleExport, { kind: "geometry" }>
): DslSemanticIdentity | null => semanticIdentityForModuleTarget(compiled, exported.sourceSlot
  ? publicSlotTarget(exported.sourceSlot, definition.statementId)
  : { kind: "moduleSource", statementId: exported.exportedStatementId });

const ordinaryStaticRoot = (compiled:CompiledDslDocument,index:number):boolean =>
  !!compiled.sourceLexicalNamespace && staticSourceOwnerForStatement(compiled.sourceLexicalNamespace,index)?.boundary.kind==="root";

/** The exact authored geometry-value declaration owns its own identity,
 * even when its initializer forwards an existing drawable or other value. */
const rootGeometryConstFor = (compiled:CompiledDslDocument,index:number) => {
  const statement=compiled.statements[index];
  if(!compiled.document||compiled.diagnostics.some(d=>d.severity==="error")||
      statement?.kind!=="typedDeclaration"||statement.bindingKind!=="const"||!ordinaryStaticRoot(compiled,index))return null;
  const kind=statement.valueType?.kind;
  const type=kind==="point"||kind==="line"||kind==="path"?kind:null;
  const id=compiled.statementMap?.statementIdByStatementIndex?.get(index);
  const analysis=compiled.moduleSemanticAnalysis??compiled.sourceSemanticAnalysis;
  const value=id&&analysis?.geometryValuesByStatementId.get(id);
  if(!type||!id||!value||analysis?.geometryValuesByStatementIndex.get(index)!==value||
      value.statementId!==id||value.statementIndex!==index||value.name!==statement.name||
      value.declaredValueType?.kind!==type||value.declaredInterfaceType!==type||
      value.ownerModuleDefinitionStatementId!==null||value.ownerModuleDefinitionStatementIndex!==null)return null;
  return {statement,type,id,value};
};

const constIdentityIndex = (compiled:CompiledDslDocument,identity:DslSemanticIdentity):number|undefined=>{
  if(identity.kind!=="module"||identity.target.kind!=="moduleSource"||
    identity.target.documentId&&identity.target.documentId!==compiled.moduleRuntimeContext?.rootDocumentId)return undefined;
  const index=compiled.statementMap?.statementIndexByStatementId?.get(identity.target.statementId);
  return index!==undefined&&rootGeometryConstFor(compiled,index)?index:undefined;
};

/** A candidate alias must not depend on an owner that this very edit
 * rewrites to the candidate. Follow resolved declaration identities only,
 * including a projected endpoint; never follow spelling or backing IDs. */
const aliasChainReachesEditedOwner=(compiled:CompiledDslDocument,index:number,owners:ReadonlySet<number>):boolean=>{
  const seen=new Set<number>();
  for(let current=index;;){
    if(owners.has(current)||seen.has(current))return true;
    seen.add(current);
    const initializer=rootGeometryConstFor(compiled,current)?.value.initializer;
    const target=initializer?.target;
    if(initializer?.resolution!=="resolved"||!target||
      (target.kind!=="geometryValue"&&target.kind!=="sourceGeometry")||
      target.identity&&target.identity.documentId!==compiled.moduleRuntimeContext?.rootDocumentId||
      compiled.statementMap?.statementIdByStatementIndex?.get(target.statementIndex)!==target.statementId)return false;
    current=target.statementIndex;
  }
};

const geometryCandidatesFor = (compiled: CompiledDslDocument): GeometryCandidate[] => {
  const namespace = compiled.sourceLexicalNamespace;
  const candidates = new Map<string, GeometryCandidate>();
  if (!namespace) return [];

  for (const declaration of namespace.allDeclarations) {
    const drawable = declaration.kind === "geometry" && declaration.statement.kind === "element" &&
      isGeometryDeclarationCategory(declaration.statement.category) ? declaration.statement : null;
    const immutable = declaration.kind === "typedDeclaration" ? rootGeometryConstFor(compiled,declaration.statementIndex) : null;
    if (!drawable && !immutable) continue;
    const interfaceType = immutable?.type ?? moduleGeometryInterfaceTypeOfElement(drawable);
    if (!interfaceType || immutable && immutable.id!==declaration.statementId) continue;
    const identity = semanticIdentityForModuleTarget(compiled, {
      kind: "moduleSource",
      statementId: declaration.statementId
    });
    if (!identity) continue;
    const identityKey = dslSemanticIdentityKey(identity);
    candidates.set(identityKey, {
      identity,
      identityKey,
      name: declaration.name,
      interfaceType,
      statementIndex: declaration.statementIndex,
      ownerModuleDefinitionIndex: moduleOwnerIndexOf(compiled.statements, declaration.statementIndex),
      declaration,
      category: drawable && isGeometryDeclarationCategory(drawable.category) ? drawable.category : null,
      moduleExportAliases: []
    });
  }

  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  for (const definition of analysis?.definitions ?? []) {
    for (const [parameterIndex, parameter] of definition.parameters.entries()) {
      const interfaceType = moduleGeometryInterfaceTypeOf(parameter.type);
      if (!interfaceType) continue;
      const identity = semanticIdentityForModuleTarget(compiled, {
        kind: "moduleParameter",
        slot: {
          definitionStatementId: definition.statementId,
          parameterIndex
        }
      });
      if (!identity) continue;
      const identityKey = dslSemanticIdentityKey(identity);
      candidates.set(identityKey, {
        identity,
        identityKey,
        name: parameter.name,
        interfaceType,
        statementIndex: definition.statementIndex,
        ownerModuleDefinitionIndex: definition.statementIndex,
        parameterIndex
      });
    }
  }

  // A module export can be reached through any current same-document module
  // instance. Keep the export's semantic identity as B, while retaining the
  // instance path as an existing compiler-owned lexical alias for later path
  // generation.
  const moduleAnalysis = compiled.moduleSemanticAnalysis;
  if (moduleAnalysis) {
    for (const instance of moduleAnalysis.instances) {
      if (!instance.callee) continue;
      const definition = moduleAnalysis.definitionsByStatementId.get(instance.callee.definitionStatementId);
      if (!definition) continue;
      for (const exported of definition.exports) {
        if (exported.kind !== "geometry") continue;
        const underlying = semanticIdentityForModuleTarget(compiled, {
          kind: "moduleSource",
          statementId: exported.exportedStatementId
        });
        const drawable = underlying && candidates.get(dslSemanticIdentityKey(underlying));
        if (!drawable || !("declaration" in drawable) || drawable.category===null) continue;
        const identity = exportGeometryIdentity(compiled, definition, exported);
        if (!identity) continue;
        const identityKey = dslSemanticIdentityKey(identity);
        let candidate = candidates.get(identityKey);
        if (!candidate && exported.sourceSlot) {
          // Candidates that denote slots are reachable only through an
          // instance alias. Do not duplicate their backing declaration's
          // ordinary internal references or publish a private name.
          candidate = { ...drawable, identity, identityKey, name: exported.name, moduleExportAliases: [] };
          candidates.set(identityKey, candidate);
        }
        if (!candidate || !("declaration" in candidate)) continue;
        candidate.moduleExportAliases.push({
          instanceStatementId: instance.statementId,
          instanceStatementIndex: instance.statementIndex,
          instanceName: instance.name,
          ownerModuleDefinitionIndex: moduleOwnerIndexOf(compiled.statements, instance.statementIndex),
          exportName: exported.name
        });
      }
    }
  }

  return [...candidates.values()].sort((left, right) =>
    left.statementIndex - right.statementIndex || left.identityKey.localeCompare(right.identityKey)
  );
};

const moduleParameterOverlaysFor = (
  analysis: { definitions: readonly ModuleDefinitionSemantic[] } | undefined
): readonly ModuleLexicalParameterOverlay<ModuleSemanticParameter, ModuleDefinitionSemantic>[] =>
  (analysis?.definitions ?? []).map((definition) => ({
    bodyScopeId: definition.bodyScopeId,
    value: definition,
    parameters: definition.parameters.map((parameter, index) => ({ index, name: parameter.name, value: parameter }))
  }));

// The candidate union above is intentionally kept free of compiled state in
// its public shape. Attach it only in this private helper so path generation
// continues to use the current lexical owner, not authored-name matching.
const candidatePathOptionsFor = (
  compiled: CompiledDslDocument,
  candidate: GeometryCandidate
): readonly DslReferencePath[] => {
  if ("declaration" in candidate) {
    const full = [...namespacePathForDeclaration(compiled, candidate.declaration)];
    const result: DslReferencePath[] = [{ absolute: false, segments: [candidate.name] }];
    for (let index = full.length - 2; index >= 0; index -= 1) {
      result.push({ absolute: false, segments: full.slice(index) });
    }
    result.push({ absolute: true, segments: full });
    return result;
  }
  return [{ absolute: false, segments: [candidate.name] }];
};

const sourceDeclarationIdentity = (
  compiled: CompiledDslDocument,
  declaration: SourceLexicalDeclaration
): DslSemanticIdentity | null => semanticIdentityForModuleTarget(compiled, {
  kind: "moduleSource",
  statementId: declaration.statementId
});

const moduleExportAliasResolvesToCandidate = (
  compiled: CompiledDslDocument,
  occurrence: ParsedOccurrence,
  alias: ModuleExportAlias,
  candidate: SourceGeometryCandidate
) => {
  const occurrenceOwner = moduleOwnerIndexOf(compiled.statements, occurrence.statementIndex);
  if (alias.ownerModuleDefinitionIndex !== occurrenceOwner) return false;
  const sourceNamespace = compiled.sourceLexicalNamespace;
  if (!sourceNamespace) return false;
  const statementIds = compiled.statementMap?.statementIdByStatementIndex;
  const analysis = compiled.moduleSemanticAnalysis;
  if (!statementIds || !analysis) return false;
  const path = { absolute: false, segments: [alias.instanceName] };
  const lookup = occurrenceOwner === null
    ? resolveSourceLexicalDeclaration(sourceNamespace, occurrence.statementIndex, alias.instanceName)
    : resolveModuleLexicalPath(
        {
          sourceNamespace,
          stableStatementIdByIndex: statementIds,
          parameterOverlays: moduleParameterOverlaysFor(analysis)
        },
        occurrence.statementIndex,
        path
      );
  if (lookup.kind !== "resolved" || lookup.declaration.kind !== "moduleInstance" || lookup.declaration.statementId !== alias.instanceStatementId) return false;
  const instance = analysis.instancesByStatementId.get(alias.instanceStatementId);
  const definition = instance?.callee ? analysis.definitionsByStatementId.get(instance.callee.definitionStatementId) : undefined;
  const exported = definition?.exports.find(entry => entry.kind === "geometry" && entry.name === alias.exportName);
  const identity = definition && exported?.kind === "geometry" && exportGeometryIdentity(compiled, definition, exported);
  return identity ? dslSemanticIdentityKey(identity) === candidate.identityKey : false;
};

const lookupMatchesCandidate = (
  compiled: CompiledDslDocument,
  lookup: ReturnType<typeof resolveSourceLexicalPath> | ReturnType<typeof resolveModuleLexicalPath<ModuleSemanticParameter, ModuleDefinitionSemantic>>,
  candidate: GeometryCandidate
) => {
  if ("declaration" in lookup && lookup.kind === "resolved") {
    const identity = sourceDeclarationIdentity(compiled, lookup.declaration);
    return identity ? dslSemanticIdentityKey(identity) === candidate.identityKey : false;
  }
  if (lookup.kind === "parameter") {
    const target = lookup.parameter;
    const identity = semanticIdentityForModuleTarget(compiled, {
      kind: "moduleParameter",
      slot: {
        definitionStatementId: lookup.definition.value.statementId,
        parameterIndex: target.index
      }
    });
    return identity ? dslSemanticIdentityKey(identity) === candidate.identityKey : false;
  }
  return false;
};

const resolveCandidatePath = (
  compiled: CompiledDslDocument,
  occurrence: ParsedOccurrence,
  candidate: GeometryCandidate
): CandidateResolution | null => {
  const occurrenceOwner = moduleOwnerIndexOf(compiled.statements, occurrence.statementIndex);
  const sourceNamespace = compiled.sourceLexicalNamespace;
  const statementIds = compiled.statementMap?.statementIdByStatementIndex;
  if (!sourceNamespace || !statementIds) return null;
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const overlays = moduleParameterOverlaysFor(analysis);
  const existingReceiver = occurrence.authoredModuleReceiver;
  if (existingReceiver && "declaration" in candidate) {
    const sameInstance = candidate.moduleExportAliases.find(alias =>
      alias.instanceStatementId === existingReceiver.instanceStatementId && alias.ownerModuleDefinitionIndex === occurrenceOwner);
    if (sameInstance) return { path: `${existingReceiver.source}.${sameInstance.exportName}` };
  }
  const isPublicSlot = candidate.identity.kind === "module" && candidate.identity.target.kind === "moduleExportSlot";
  if (!isPublicSlot && candidate.ownerModuleDefinitionIndex === occurrenceOwner) {
    for (const path of candidatePathOptionsFor(compiled, candidate)) {
      const lookup = occurrenceOwner === null
        ? resolveSourceLexicalPath(sourceNamespace, occurrence.statementIndex, path)
        : resolveModuleLexicalPath(
            {
              sourceNamespace,
              stableStatementIdByIndex: statementIds,
              parameterOverlays: overlays
            },
            occurrence.statementIndex,
            path
          );
      if (lookupMatchesCandidate(compiled, lookup, candidate)) {
        return { path: formatDslReferencePath(path) };
      }
    }
  }
  if ("declaration" in candidate) {
    for (const alias of candidate.moduleExportAliases) {
      if (moduleExportAliasResolvesToCandidate(compiled, occurrence, alias, candidate)) {
        const authored = (compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis)?.stagedRootScalarReferenceRoles;
        return { path: authored
          ? `${formatDslReferencePath({ absolute: false, segments: [alias.instanceName] })}.${alias.exportName}`
          : formatDslReferencePath({ absolute: false, segments: [alias.instanceName, alias.exportName] }) };
      }
    }
  }
  return null;
};

const candidateSupportsOccurrence = (
  candidate: GeometryCandidate,
  occurrence: ParsedOccurrence,
  constInvolved: boolean
) => {
  // A transformation target is a mutation destination, not a read-only
  // geometry operand. Keep the canonical authored Pick role alongside its
  // type so a non-drawable const never enters this candidate catalogue.
  if (occurrence.requiresDrawable && "declaration" in candidate && candidate.category===null) return false;
  if (occurrence.role === "numericPropertyBase") {
    const target = "declaration" in candidate
      ? candidate.category===null ? numericStaticTargetForGeometryValueStatement(candidate.declaration.statement)
        : numericGeometryStaticTargetForConstruction(candidate.category,
          candidate.declaration.statement.kind === "element" ? candidate.declaration.statement.construction : "")
      : numericGeometryStaticTargetForModuleInterface(candidate.interfaceType);
    return (constInvolved||isModuleGeometryInterfaceAssignable(candidate.interfaceType,"path")) &&
      occurrence.property !== null && !!target && numericGeometryPropertySupportedByStaticTarget(target, occurrence.property);
  }
  if (occurrence.role === "endpoint") {
    if (!isModuleGeometryInterfaceAssignable(candidate.interfaceType, "path") || !occurrence.property || !isLineEndpointPointKey(occurrence.property)) return false;
  }
  if(occurrence.property){
    if("declaration" in candidate) return candidate.category===null
      ? geometryValueSupportsDerivedPoint(candidate.declaration.statement,occurrence.property)
      : isDerivedPointKeyForGeometryCategory(candidate.category,occurrence.property);
    return isLineEndpointPointKey(occurrence.property)&&isModuleGeometryInterfaceAssignable(candidate.interfaceType,"path");
  }
  return isModuleGeometryInterfaceAssignable(candidate.interfaceType, occurrence.expectedGeometryInterface);
};

/** A bare immutable geometry alias has no Canvas Pick activation site.
 * Consume its exact compiler-owned resolved initializer as an occupied
 * geometry use, never its backing drawable or a guessed name. */
const immutableAliasOccurrence = (source:SourceSnapshot,compiled:CompiledDslDocument,
  occurrence:DslSemanticOccurrence,index:number):ParsedOccurrence|null=>{
  const owner=rootGeometryConstFor(compiled,index);
  const initializer=owner?.value.initializer;
  const target=initializer?.target;
  if(!owner||initializer?.resolution!=="resolved"||!target||
      (target.kind!=="geometryValue"&&target.kind!=="sourceGeometry")||
      target.identity&&target.identity.documentId!==compiled.moduleRuntimeContext?.rootDocumentId||
      compiled.statementMap?.statementIdByStatementIndex?.get(target.statementIndex)!==target.statementId)return null;
  const identity=semanticIdentityForModuleTarget(compiled,{kind:"moduleSource",statementId:target.statementId});
  if(!identity||dslSemanticIdentityKey(identity)!==dslSemanticIdentityKey(occurrence.identity))return null;
  const physical=exactPhysicalSpan(compiled.spans,owner.statement,initializer.span);
  if(physical?.sourceRevision!==source.sourceRevision||physical.segments.length!==1)return null;
  const range=physical.segments[0]!;
  const roles=(compiled.moduleSemanticAnalysis??compiled.sourceSemanticAnalysis)?.stagedRootScalarReferenceRoles;
  const parsed=parseDslSourceReferenceAt(source.normalizedSource,range.from,range.to,{rolePostfix:roles});
  if(parsed.kind!=="valid"||parsed.end!==range.to||parsed.reference.occurrenceRange)return null;
  const property=target.pointKey??null;
  const postfix=parsed.reference.postfix??[];
  if(property){
    if(owner.type!=="point")return null;
    const authored=roles?parseDslAuthoredGeometryOperandReference(source.normalizedSource.slice(range.from,range.to)):null;
    if(roles?authored?.property!==property||postfix.length!==1||postfix[0]?.kind!=="geometry"||postfix[0].optional
      :parsed.reference.property!==property)return null;
  }else if(parsed.reference.property||postfix.length)return null;
  const ranges=readDslReferencePathSegments(source.normalizedSource,parsed.reference.pathRange.start,parsed.reference.pathRange.end);
  if(ranges.kind!=="valid"||ranges.segments.length!==parsed.reference.path.segments.length||
    ranges.segments.at(-1)?.start!==occurrence.from||ranges.segments.at(-1)?.end!==occurrence.to)return null;
  return {semanticOccurrence:occurrence,semanticRange:{from:occurrence.from,to:occurrence.to},
    pathRange:{from:parsed.reference.pathRange.start,to:parsed.reference.pathRange.end},statementIndex:index,
    expectedGeometryInterface:owner.type,role:property&&isLineEndpointPointKey(property)?"endpoint":"geometry",property};
};

const parseOccurrence = (
  source: SourceSnapshot,
  compiled: CompiledDslDocument,
  occurrence: DslSemanticOccurrence,
  mode: "execution" | "selected-occurrence" = "execution"
): ParsedOccurrence | null => {
  const statementIndex = statementIndexAt(compiled, occurrence.from, occurrence.to);
  if (statementIndex === null) return null;
  const semantic = {
    sourceRevision: source.sourceRevision,
    sourceText: source.normalizedSource,
    compiled
  };
  const pickTarget = mode === "selected-occurrence"
    ? queryDslReferencePickTargetAtOccurrence({
      source,
      position: Math.min(occurrence.from + 1, occurrence.to - 1),
      semantic
    }, statementIndex, occurrence)
    : [occurrence.from + 1, occurrence.to, occurrence.from]
      .filter((position, index, positions) => position >= 0 && position <= source.normalizedSource.length && positions.indexOf(position) === index)
      .map((position) => queryDslReferencePickTarget({ source, position, semantic }))
      .find((target): target is DslReferencePickTarget => Boolean(target && target.sourceAnchor.statementIndex === statementIndex && target.range.from <= occurrence.from && target.range.to >= occurrence.to));
  if (!pickTarget) return immutableAliasOccurrence(source,compiled,occurrence,statementIndex);

  const text = source.normalizedSource;
  let start = pickTarget.range.from;
  let end = pickTarget.range.to;
  if (text[start] === "[") {
    start += 1;
    if (text[end - 1] === "]") end -= 1;
    const commas = scanDslNesting(text, { start, end }).topLevelCommas;
    const nextComma = commas.findIndex(comma => comma >= occurrence.from);
    const previousComma = nextComma < 0 ? commas.at(-1) : commas[nextComma - 1];
    start = (previousComma ?? start - 1) + 1;
    end = commas[nextComma] ?? end;
  }
  while (start < end && /\s/.test(text[start]!)) start += 1;
  const authoredRoles = (compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis)?.stagedRootScalarReferenceRoles;
  const parsed = parseDslSourceReferenceAt(text, start, end, { rolePostfix: authoredRoles });
  if (parsed.kind !== "valid") return null;
  let property = parsed.reference.property;
  const firstPostfix = authoredRoles ? parsed.reference.postfix?.[0] : undefined;
  const member = firstPostfix?.kind === "member" && !firstPostfix.optional ? firstPostfix : undefined;
  let authoredModuleReceiver: ParsedOccurrence["authoredModuleReceiver"];
  if (member) {
    // The user's caret must identify the exported declaration, not its
    // instance receiver. This is the same local public identity used for
    // candidate lookup; don't guess a member from an arbitrary dotted token.
    const namespace = compiled.sourceLexicalNamespace;
    const analysis = compiled.moduleSemanticAnalysis;
    const ids = compiled.statementMap?.statementIdByStatementIndex;
    if (!namespace || !analysis || !ids ||
        member.nameRange.start !== occurrence.from || member.nameRange.end !== occurrence.to) return null;
    const moduleOwner = moduleOwnerIndexOf(compiled.statements, statementIndex);
    const lookup = moduleOwner === null
      ? resolveSourceLexicalPath(namespace, statementIndex, parsed.reference.path, { authoredRolePath: true })
      : resolveModuleLexicalPath({
          sourceNamespace: namespace, stableStatementIdByIndex: ids, parameterOverlays: moduleParameterOverlaysFor(analysis)
        }, statementIndex, parsed.reference.path);
    if (lookup.kind !== "resolved" || lookup.declaration.kind !== "moduleInstance") return null;
    const instance = analysis.instancesByStatementId.get(lookup.declaration.statementId);
    const definition = instance?.callee ? analysis.definitionsByStatementId.get(instance.callee.definitionStatementId) : undefined;
    const exported = definition?.exports.find(entry => entry.kind === "geometry" && entry.name === member.name);
    const identity = definition && exported?.kind === "geometry" && exportGeometryIdentity(compiled, definition, exported);
    if (!instance || !identity || dslSemanticIdentityKey(identity) !== dslSemanticIdentityKey(occurrence.identity)) return null;
    authoredModuleReceiver = { instanceStatementId: instance.statementId, source: parsed.reference.pathText };
  }
  if (authoredRoles && parsed.reference.postfix?.length) {
    const postfix = member ? parsed.reference.postfix.slice(1) : parsed.reference.postfix;
    if (!member && firstPostfix?.kind === "member") return null;
    if (pickTarget.role === "numericPropertyBase") {
      const selectors = postfix[0]?.kind === "index" ? postfix.slice(1) : postfix;
      const parts = selectors.flatMap<string | number>(part => part.kind === "geometry" && !part.optional
        ? [part.name] : part.kind === "index" && /^[1-9]\d*$/.test(part.expression) ? [Number(part.expression)] : []);
      if (parts.length !== selectors.length) return null;
      property = sourceNumericGeometryPropertyFromSelectors(parts);
      if (property === null) return null;
    } else if (postfix.some(part => part.kind !== "index")) {
      property = parseDslAuthoredGeometryOperandReference(text.slice(start, parsed.end))?.property ?? null;
      if (property === null) return null;
    }
  }
  const ranges = readDslReferencePathSegments(
    source.normalizedSource,
    parsed.reference.pathRange.start,
    parsed.reference.pathRange.end
  );
  if (ranges.kind !== "valid" || ranges.segments.length !== parsed.reference.path.segments.length) return null;
  const finalSegment = member?.nameRange ?? ranges.segments.at(-1);
  if (!finalSegment || finalSegment.start !== occurrence.from || finalSegment.end !== occurrence.to) return null;
  if (pickTarget.sourceAnchor.statementIndex !== statementIndex) return null;
  return {
    semanticOccurrence: occurrence,
    ...(pickTarget.syntax==="transformationTarget"?{requiresDrawable:true as const}:{}),
    ...(authoredModuleReceiver ? { authoredModuleReceiver } : {}),
    semanticRange: { from: occurrence.from, to: occurrence.to },
    pathRange: { from: parsed.reference.pathRange.start, to: member?.nameRange.end ?? parsed.reference.pathRange.end },
    statementIndex,
    expectedGeometryInterface: pickTarget.expectedGeometryInterface,
    role: pickTarget.role,
    property,
  };
};

const editsAreSafe = (edits: readonly DslGeometryReferenceRetargetEdit[]) => {
  const ordered = [...edits].sort((left, right) => left.from - right.from || left.to - right.to);
  for (let index = 1; index < ordered.length; index += 1) {
    if (ordered[index]!.from < ordered[index - 1]!.to) return false;
  }
  return new Set(ordered.map((edit) => `${edit.from}:${edit.to}`)).size === ordered.length;
};

const applyEdits = (source: string, edits: readonly DslGeometryReferenceRetargetEdit[]) =>
  [...edits]
    .sort((left, right) => right.from - left.from || right.to - left.to)
    .reduce((current, edit) => `${current.slice(0, edit.from)}${edit.newText}${current.slice(edit.to)}`, source);

type CandidateEditProjection =
  | {
      ok: true;
      edits: readonly DslGeometryReferenceRetargetEdit[];
      proposedSource: string;
    }
  | {
      ok: false;
      reason: "incomplete-references" | "stale-source" | "unreachable-candidate";
    };

/** Build the exact source projection shared by candidate applicability and
 * the final plan. It only consumes ranges and paths already proven by the
 * semantic/lexical owners above. */
const candidateEditProjection = (
  source: SourceSnapshot,
  target: Pick<DslGeometryReferenceRetargetTarget, "occurrences">,
  candidate: DslGeometryReferenceRetargetCandidate
): CandidateEditProjection => {
  if (candidate.referencePaths.length !== target.occurrences.length) {
    return { ok: false, reason: "unreachable-candidate" };
  }
  const edits = target.occurrences.map((occurrence, index) => ({
    from: occurrence.pathRange.from,
    to: occurrence.pathRange.to,
    expectedText: source.normalizedSource.slice(occurrence.pathRange.from, occurrence.pathRange.to),
    newText: candidate.referencePaths[index]!
  }));
  if (edits.some((edit) =>
    edit.from < 0 ||
    edit.to <= edit.from ||
    edit.to > source.normalizedSource.length ||
    !edit.expectedText
  )) {
    return { ok: false, reason: "incomplete-references" };
  }
  if (edits.some((edit) => source.normalizedSource.slice(edit.from, edit.to) !== edit.expectedText)) {
    return { ok: false, reason: "stale-source" };
  }
  return { ok: true, edits, proposedSource: applyEdits(source.normalizedSource, edits) };
};

const compilerGeometryIdentityIsUsable = (
  compiled: CompiledDslDocument,
  identity: DslSemanticIdentity
) => {
  if (identity.kind !== "element") return true;
  const element = compiled.document?.elements.find((candidate) => candidate.id === identity.elementId);
  return element !== undefined && element.enabled !== false && element.activity !== "disabled";
};

const targetFor = (
  exact: ExactSnapshot,
  sourceOffset: number
): DslGeometryReferenceRetargetTarget | null => {
  if (sourceOffset < 0 || sourceOffset > exact.source.normalizedSource.length) return null;
  const index = createDslSemanticOccurrenceIndex(exact.compiled, exact.compiled.bindingAnalysis);
  const selected = dslSemanticOccurrenceAt(index, sourceOffset, exact.source.normalizedSource.length);
  if (!selected || selected.kind !== "reference") return null;

  const references = queryDslReferences({
    source: exact.source,
    position: sourceOffset,
    semantic: {
      sourceRevision: exact.source.sourceRevision,
      sourceText: exact.source.normalizedSource,
      compiled: exact.compiled
    }
  });
  if (!references) return null;

  const candidates = geometryCandidatesFor(exact.compiled);
  const candidateByIdentity = new Map(candidates.map((candidate) => [candidate.identityKey, candidate]));
  const identityKey = dslSemanticIdentityKey(selected.identity);
  if (!candidateByIdentity.has(identityKey)) return null;
  const declarationRange = dslSemanticDeclarationRange(index, selected.identity);
  if (!declarationRange) return null;

  const referenceOccurrences = index.occurrences.filter((occurrence) =>
    occurrence.kind === "reference" && dslSemanticIdentityKey(occurrence.identity) === identityKey
  );
  if (referenceOccurrences.length === 0) return null;
  const referenceRangeKeys = new Set(references.referenceRanges.map((range) => `${range.from}:${range.to}`));
  if (
    referenceRangeKeys.size !== referenceOccurrences.length ||
    referenceOccurrences.some((occurrence) => !referenceRangeKeys.has(`${occurrence.from}:${occurrence.to}`))
  ) return null;
  const parsedOccurrences = referenceOccurrences.map((occurrence) => parseOccurrence(exact.source, exact.compiled, occurrence));
  if (parsedOccurrences.some((occurrence): occurrence is null => occurrence === null)) return null;
  const occurrences = parsedOccurrences as ParsedOccurrence[];
  const targetCandidate=candidateByIdentity.get(identityKey)!;
  const targetConst="declaration" in targetCandidate&&targetCandidate.category===null;
  const rootUses=occurrences.every(occurrence=>ordinaryStaticRoot(exact.compiled,occurrence.statementIndex));
  if(targetConst&&!rootUses)return null;

  const target = {
    sourceRevision: exact.source.sourceRevision,
    identity: selected.identity,
    identityKey,
    range: { from: selected.from, to: selected.to },
    declarationRange,
    occurrences: occurrences.map(({ semanticOccurrence, pathRange, statementIndex, expectedGeometryInterface, role, property }) => ({
      semanticRange: { from: semanticOccurrence.from, to: semanticOccurrence.to },
      pathRange,
      statementIndex,
      expectedGeometryInterface,
      role,
      property
    })),
    candidates: [] as DslGeometryReferenceRetargetCandidate[]
  } satisfies Omit<DslGeometryReferenceRetargetTarget, "candidates"> & {
    candidates: DslGeometryReferenceRetargetCandidate[];
  };
  const ownerElementIds = new Set(
    occurrences
      .map((occurrence) => exact.compiled.statementMap?.elementIdByStatementIndex.get(occurrence.statementIndex))
      .filter((elementId): elementId is string => elementId !== undefined)
  );
  const editedOwners=new Set(occurrences.map(occurrence=>occurrence.statementIndex));
  const applicableCandidates: DslGeometryReferenceRetargetCandidate[] = [];
  for (const candidate of candidates) {
    if (candidate.identityKey === identityKey) continue;
    const candidateConst="declaration" in candidate&&candidate.category===null;
    if((targetConst||candidateConst)&&(!rootUses||!ordinaryStaticRoot(exact.compiled,candidate.statementIndex)||
      !ordinaryStaticRoot(exact.compiled,targetCandidate.statementIndex)))continue;
    if(candidateConst&&aliasChainReachesEditedOwner(exact.compiled,candidate.statementIndex,editedOwners))continue;
    if (candidate.identity.kind === "element" && ownerElementIds.has(candidate.identity.elementId)) continue;
    if (!compilerGeometryIdentityIsUsable(exact.compiled, candidate.identity)) continue;
    const resolutions = occurrences.map((occurrence) =>
      candidateSupportsOccurrence(candidate, occurrence,targetConst||candidateConst)
        ? resolveCandidatePath(exact.compiled, occurrence, candidate)
        : null
    );
    if (resolutions.every((resolution): resolution is CandidateResolution => resolution !== null)) {
      const publicCandidate = {
        identity: candidate.identity,
        identityKey: candidate.identityKey,
        name: candidate.name,
        interfaceType: candidate.interfaceType,
        referencePaths: resolutions.map((resolution) => resolution.path)
      } satisfies DslGeometryReferenceRetargetCandidate;
      applicableCandidates.push(publicCandidate);
    }
  }

  return {
    ...target,
    candidates: applicableCandidates
  };
};

/** Only the selected authored reference; no other occurrences or destinations are enumerated. */
export const canRetargetGeometryReferenceAtSource = (
  snapshot: DslGeometryReferenceRetargetSnapshot,
  sourceOffset: number
): boolean => {
  const exact = exactSnapshot(snapshot).snapshot;
  if (!exact || sourceOffset < 0 || sourceOffset > exact.source.normalizedSource.length) return false;
  const { source, compiled } = exact;
  const index = createDslSemanticOccurrenceIndex(compiled, compiled.bindingAnalysis);
  const selected = dslSemanticOccurrenceAt(index, sourceOffset, source.normalizedSource.length);
  if (selected?.kind !== "reference") return false;
  const { identity } = selected;
  let interfaceType: ModuleGeometryInterfaceType | null = null;
  let statementIndex: number | undefined;
  if (identity.kind === "element") {
    statementIndex = compiled.statementMap?.byElementId.get(identity.elementId)?.statementIndex;
  } else if (identity.kind === "module" && identity.target.kind === "moduleSource" && !identity.target.documentId) {
    statementIndex = compiled.statementMap?.statementIndexByStatementId?.get(identity.target.statementId);
  } else if (identity.kind === "module" && identity.target.kind === "moduleExportSlot" && !identity.target.documentId) {
    const slot = identity.target;
    const definition = (compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis)?.definitionsByStatementId.get(slot.moduleStatementId);
    const entry = definition?.exports.find(candidate => candidate.kind === "geometry" &&
      candidate.sourceSlot?.blockStatementId === slot.statementId && candidate.sourceSlot.entryIndex === slot.entryIndex);
    if (entry?.kind === "geometry") statementIndex = entry.exportedStatementIndex;
  } else if (identity.kind === "module" && identity.target.kind === "moduleParameter") {
    const { definitionStatementId, parameterIndex } = identity.target.slot;
    const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
    const parameter = analysis?.definitionsByStatementId.get(definitionStatementId)?.parameters[parameterIndex];
    interfaceType = parameter ? moduleGeometryInterfaceTypeOf(parameter.type) : null;
  }
  const immutableIndex=constIdentityIndex(compiled,identity);
  if(immutableIndex!==undefined){
    const useIndex=statementIndexAt(compiled,selected.from,selected.to);
    if(useIndex===null||!ordinaryStaticRoot(compiled,useIndex))return false;
    return parseOccurrence(source,compiled,selected,"selected-occurrence")!==null;
  }
  if (statementIndex !== undefined) {
    const declaration = compiled.statements[statementIndex];
    if (declaration?.kind === "element" && isGeometryDeclarationCategory(declaration.category)) {
      interfaceType = moduleGeometryInterfaceTypeOfElement(declaration);
    }
  }
  return interfaceType !== null && parseOccurrence(source, compiled, selected, "selected-occurrence") !== null;
};

export const queryDslGeometryReferenceRetargetTarget = (
  snapshot: DslGeometryReferenceRetargetSnapshot,
  sourceOffset: number
): DslGeometryReferenceRetargetTarget | null => {
  const exact = exactSnapshot(snapshot);
  if (!exact.snapshot) return null;
  try {
    return targetFor(exact.snapshot, sourceOffset);
  } catch {
    return null;
  }
};

const mapsMatch = <Value>(before: ReadonlyMap<number, Value>, after: ReadonlyMap<number, Value>) =>
  before.size === after.size && [...before].every(([index, value]) => after.get(index) === value);

const mappedRangeAfterEdits = (
  range: { from: number; to: number },
  edits: readonly DslGeometryReferenceRetargetEdit[]
) => {
  const delta = edits
    .filter((edit) => edit.from < range.from)
    .reduce((sum, edit) => sum + edit.newText.length - (edit.to - edit.from), 0);
  const edit = edits.find((candidate) => candidate.from === range.from && candidate.to === range.to);
  return edit
    ? { from: range.from + delta, to: range.from + delta + edit.newText.length }
    : null;
};

const proposedSourceIsVerified = (
  exact: ExactSnapshot,
  target: DslGeometryReferenceRetargetTarget,
  replacement: DslGeometryReferenceRetargetCandidate,
  edits: readonly DslGeometryReferenceRetargetEdit[],
  proposedSource: string
) => {
  if (!editsAreSafe(edits)) return false;
  if (applyEdits(exact.source.normalizedSource, edits) !== proposedSource) return false;
  const statementMap = exact.compiled.statementMap;
  if (!statementMap) return false;
  let after: CompiledDslDocument;
  const interpretation = sourceInterpretationFor(exact.compiled);
  const authoredRoles = interpretation.stagedRootScalarReferenceRoles;
  try {
    const parsed = parseDslSnapshot({ normalizedSource: proposedSource, sourceRevision: exact.source.sourceRevision }, authoredRoles, interpretation.namespaceTransition);
    after = compileDslDocument(proposedSource, {
      preparsed: parsed,
      ...interpretation,
      sourceRevision: exact.source.sourceRevision,
      assignedElementIds: statementMap.elementIdByStatementIndex,
      assignedStatementIds: statementMap.statementIdByStatementIndex
    });
  } catch {
    return false;
  }
  if (
    after.diagnostics.some((diagnostic) => diagnostic.severity === "error") ||
    !after.document ||
    !after.statementMap ||
    !after.sourceLexicalNamespace ||
    after.spans.sourceMap.source !== proposedSource ||
    after.spans.sourceMap.sourceRevision !== exact.source.sourceRevision ||
    !mapsMatch(statementMap.elementIdByStatementIndex, after.statementMap.elementIdByStatementIndex) ||
    (statementMap.statementIdByStatementIndex &&
      (!after.statementMap.statementIdByStatementIndex ||
        !mapsMatch(statementMap.statementIdByStatementIndex, after.statementMap.statementIdByStatementIndex)))
  ) return false;
  if (!preservesGeometrySetSelections(exact.compiled.sourceLexicalNamespace, after.sourceLexicalNamespace) ||
      !compilerGeometryIdentityIsUsable(after, replacement.identity)) return false;

  let beforeIndex: DslSemanticOccurrenceIndex;
  let afterIndex: DslSemanticOccurrenceIndex;
  try {
    beforeIndex = createDslSemanticOccurrenceIndex(exact.compiled, exact.compiled.bindingAnalysis);
    afterIndex = createDslSemanticOccurrenceIndex(after, after.bindingAnalysis);
  } catch {
    return false;
  }
  const targetKey = target.identityKey;
  const replacementKey = replacement.identityKey;
  const beforeTargetReferences = beforeIndex.occurrences.filter((occurrence) =>
    occurrence.kind === "reference" && dslSemanticIdentityKey(occurrence.identity) === targetKey
  );
  if (beforeTargetReferences.length !== target.occurrences.length) return false;
  if (afterIndex.occurrences.some((occurrence) =>
    occurrence.kind === "reference" && dslSemanticIdentityKey(occurrence.identity) === targetKey
  )) return false;

  const beforeDeclaration = dslSemanticDeclarationRange(beforeIndex, target.identity);
  const afterDeclaration = dslSemanticDeclarationRange(afterIndex, target.identity);
  if (!beforeDeclaration || !afterDeclaration) return false;
  if (exact.source.normalizedSource.slice(beforeDeclaration.from, beforeDeclaration.to) !==
      proposedSource.slice(afterDeclaration.from, afterDeclaration.to)) return false;

  for (const edit of edits) {
    const afterRange = mappedRangeAfterEdits(edit, edits);
    if (!afterRange || proposedSource.slice(afterRange.from, afterRange.to) !== edit.newText) return false;
    const parsedReference = parseDslSourceReferenceAt(proposedSource, afterRange.from, proposedSource.length, { rolePostfix: authoredRoles });
    if (parsedReference.kind !== "valid" || parsedReference.reference.pathRange.start !== afterRange.from) return false;
    const postfix = authoredRoles ? parsedReference.reference.postfix?.[0] : undefined;
    const memberRange = postfix?.kind === "member" && !postfix.optional ? postfix.nameRange : undefined;
    if ((memberRange?.end ?? parsedReference.reference.pathRange.end) !== afterRange.to) return false;
    const ranges = readDslReferencePathSegments(
      proposedSource,
      parsedReference.reference.pathRange.start,
      parsedReference.reference.pathRange.end
    );
    if (ranges.kind !== "valid") return false;
    const finalSegment = memberRange ?? ranges.segments.at(-1);
    if (!finalSegment) return false;
    const occurrence = afterIndex.occurrences.find((candidateOccurrence) =>
      candidateOccurrence.kind === "reference" &&
      dslSemanticIdentityKey(candidateOccurrence.identity) === replacementKey &&
      candidateOccurrence.from === finalSegment.start &&
      candidateOccurrence.to === finalSegment.end
    );
    if (!occurrence) return false;
  }

  const verifiedReplacementReferences = afterIndex.occurrences.filter((occurrence) =>
    occurrence.kind === "reference" && dslSemanticIdentityKey(occurrence.identity) === replacementKey
  );
  return verifiedReplacementReferences.length >= edits.length;
};

const rejection = (reason: DslGeometryReferenceRetargetRejection["reason"]): DslGeometryReferenceRetargetEditPlanResult => ({
  status: "rejected",
  rejection: { reason }
});

export const planDslGeometryReferenceRetargetEditsResult = (
  snapshot: DslGeometryReferenceRetargetSnapshot,
  sourceOffset: number,
  replacementIdentity: DslSemanticIdentity
): DslGeometryReferenceRetargetEditPlanResult => {
  const exact = exactSnapshot(snapshot);
  if (!exact.snapshot) return rejection(exact.rejection.reason);
  let target: DslGeometryReferenceRetargetTarget | null;
  try {
    target = targetFor(exact.snapshot, sourceOffset);
  } catch {
    return rejection("unavailable-semantics");
  }
  if (!target) return rejection("invalid-target");
  const replacementKey = dslSemanticIdentityKey(replacementIdentity);
  const candidate = target.candidates.find((entry) => entry.identityKey === replacementKey);
  if (!candidate) return rejection("candidate-not-found");
  const projection = candidateEditProjection(exact.snapshot.source, target, candidate);
  if (!projection.ok) return rejection(projection.reason);
  const { edits, proposedSource } = projection;
  if (!proposedSourceIsVerified(exact.snapshot, target, candidate, edits, proposedSource)) {
    return rejection("proposed-source-verification-failed");
  }
  return {
    status: "ok",
    plan: {
      sourceRevision: exact.snapshot.source.sourceRevision,
      targetIdentity: target.identity,
      replacementIdentity: candidate.identity,
      edits,
      proposedSource
    }
  };
};

/** Nullable convenience wrapper for hosts that only need an applicable plan. */
export const planDslGeometryReferenceRetargetEdits = (
  snapshot: DslGeometryReferenceRetargetSnapshot,
  sourceOffset: number,
  replacementIdentity: DslSemanticIdentity
): DslGeometryReferenceRetargetEditPlan | null => {
  const result = planDslGeometryReferenceRetargetEditsResult(snapshot, sourceOffset, replacementIdentity);
  return result.status === "ok" ? result.plan : null;
};
