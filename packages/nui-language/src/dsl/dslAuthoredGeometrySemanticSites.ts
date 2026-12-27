import { isGeneratedPublicScalarOperand } from "./dslRevealOccurrencePaths";
import { parseDslSourceReference,parseDslAuthoredGeometryOperandReference } from "./dslReferenceTokens";
import { parseGeometryArrayExpression } from "./geometryArrayExpression";
import type { GenericArraySourceTarget } from "./geometryArraySemanticAnalysis";
import { parseDslConstructionInvocation } from "./dslCallParser";
import type { DslArrayLiteralValue } from "./geometryArraySemantics";
import { dslRequiredValueTypeOf, isDslArrayValueType, isDslGeometryValueType, type DslValueType } from "./dslValueTypes";
import { splitDslTopLevelSpans } from "./dslParameterSpanScanner";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import { authoredLogicalStatementEnvelopeAtIndex, authoredStatementIdentityAt, safePhysicalSegments, sourceAndCompiledMatch } from "./sourceOwnership";
import { sourceOperationReadOnlyRootContext } from "../document/sourceOperationAuthority";
import type { DocumentSourceIdentity, DocumentId } from "../document/multiDocumentPrimitives";
import { moduleGeometryInterfaceTypeOfElement } from "./moduleGeometryInterfaces";
import { generatedMemberCensus, generatedReferenceSlotsInHead } from "./dslGeneratedReferenceSource";
import { resolveSourceGeneratedPart, resolveSourceLexicalPath } from "./sourceLexicalNamespaceIndex";
import { resolveModuleLexicalPath } from "./moduleLexicalResolution";
import { scopeChain } from "../scalars/lexicalScopeIndex";
import type { CompiledDslDocument } from "./dslDocument";
import { constructionFor, isGeometryDeclarationCategory } from "./dslConstructions";
import { rootCompiledGeometryPropertyOccurrences } from "./dslCompiledGeometryProperty";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import type {
  ModuleGeometryPropertyReference,
  ModuleGeometryConstructionSemantic,
  ModuleGeometryReferenceSemantic,
  ModuleGeometryReferenceSite,
  ModuleGeometrySourceTarget,
  ModuleScalarExpressionSemantic,
  ModuleSemanticAnalysis
} from "./moduleSemanticTypes";
import { isDslOptionalValueType } from "./dslValueTypes";

export type DslAuthoredGeometrySemanticTarget =
  | {
      kind: "geometry-reference";
      sourceStatementIndex: number;
      reference: ModuleGeometryReferenceSemantic;
      referenceText: string;
      /** A typed path-plus-endpoint builtin stores the accessor separately from the base. */
      authoredEndpoint?:{key:"start"|"end";text:string};
      exactOccurrence?: "argument-label" | "export-entry" | "value-declaration" | "generated-part-declaration";
      /** Existing value-side hit paired with an exact named geometry argument. */
      pairedArgumentValue?: true;
    }
  | {
      kind: "geometry-property";
      sourceStatementIndex: number;
      reference: ModuleGeometryPropertyReference;
      referenceText: string;
    };

/** Typed measurement operands keep their start/end selector separate from
 * their resolved path reference. All consumers that need the exact operand
 * (rather than its ordinary drawable owner) use this same projection. */
export const authoredGeometryOperandTarget = (
  site: Extract<DslAuthoredGeometrySemanticTarget, {kind:"geometry-reference"}>,
  purpose:"reference-copy"|"reveal"="reference-copy"
): ModuleGeometrySourceTarget | null => {
  const {reference,authoredEndpoint}=site;
  const target=!reference.coordinate&&(reference.resolution==="resolved"||reference.resolution==="deferred")?reference.target:null;
  if(!authoredEndpoint)return target;
  if(!target)return null;
  const copyCarrier=target.kind==="sourceGeometry"||target.kind==="geometryValue"||target.kind==="parameter"||
    target.kind==="deferredModuleExport"||target.kind==="collectionIndex"||target.kind==="recordFieldValue"||
    target.kind==="instanceViewMember"||target.kind==="forGroupOccurrence";
  if(copyCarrier||(purpose==="reveal"&&target.kind==="geometryCarry")){
    return !target.pointKey||target.pointKey===authoredEndpoint.key?{...target,pointKey:authoredEndpoint.key}:null;
  }
  // Read-only projection may retain the selector separately for a canonical
  // carrier without a pointKey cell. Copy keeps its existing stricter scope.
  return purpose==="reveal"?target:null;
};

type SourceRange = { from: number; to: number };
const sameSpan = (a: { start: number; end: number }, b: { start: number; end: number }) =>
  a.start === b.start && a.end === b.end;
export type SemanticCandidate = DslAuthoredGeometrySemanticTarget & { range: SourceRange };

export { sourceAndCompiledMatch } from "./sourceOwnership";

/** Source read-only geometry operations share the exact snapshot and
 * graph-owned root. An incomplete graph is not promoted into a saved proof:
 * existing local authored hits can still be inspected with local authority. */
export type AuthoredGeometryReadOnlyAuthority = {
  source:SourceSnapshot;
  compiled:CompiledDslDocument;
  root?:{documentId:DocumentId;sourceIdentity:DocumentSourceIdentity;statementIds:ReadonlyMap<number,string>};
};
export const authoredGeometryReadOnlyAuthority=(source:SourceSnapshot,compiled:CompiledDslDocument):AuthoredGeometryReadOnlyAuthority|null=>{
  if(!sourceAndCompiledMatch(source,compiled))return null;
  const context=compiled.moduleRuntimeContext;
  if(!context)return{source,compiled};
  const root=context.graph.rootSource;
  if(root.kind!=="root-current"||root.sourceRevision!==source.sourceRevision||
    root.normalizedSource!==source.normalizedSource||root.documentId!==context.rootDocumentId)return null;
  const verified=sourceOperationReadOnlyRootContext(compiled);
  if(verified.status!=="ready")return null;
  const ids=compiled.statementMap?.statementIdByStatementIndex,reverse=compiled.statementMap?.statementIndexByStatementId;
  // A mismatched canonical owner must not become a containing-statement
  // fallback at any read-only entry. Verify the root roster before querying.
  if(!ids||!reverse||[...verified.rootDocument.statementIdByStatementIndex].some(([index,id])=>
    ids.get(index)!==id||reverse.get(id)!==index))return null;
  return{source,compiled,root:{documentId:verified.rootDocument.documentId,
    sourceIdentity:verified.rootDocument.sourceIdentity,statementIds:verified.rootDocument.statementIdByStatementIndex}};
};
export type AuthoredGeometrySiteOwner = {
  statementIndex:number;statementId:string;sourceRevision:number;range:SourceRange;expectedText:string;
  sourceDocumentId?:DocumentId;sourceIdentity?:DocumentSourceIdentity;
};
/** Verify the exact compiler-selected physical site, not a name lookup.
 * Read-only parser projections may share an authored statement range;
 * we keep the typed selected owner instead of resolving by position again. */
export const authoredGeometrySiteOwner=(authority:AuthoredGeometryReadOnlyAuthority,statementIndex:number,range:SourceRange):AuthoredGeometrySiteOwner|null=>{
  const {source,compiled,root}=authority;
  const envelope=authoredLogicalStatementEnvelopeAtIndex(source,compiled,statementIndex);
  const identity=authoredStatementIdentityAt(compiled,statementIndex);
  if(!envelope||identity.status!=="ready"||compiled.statementMap?.statementIndexByStatementId?.get(identity.statementId)!==statementIndex||
    !Number.isSafeInteger(range.from)||!Number.isSafeInteger(range.to)||range.to<=range.from||
    !envelope.segments.some(segment=>segment.from<=range.from&&range.to<=segment.to))return null;
  if(root&&root.statementIds.get(statementIndex)!==identity.statementId)return null;
  return{statementIndex,statementId:identity.statementId,sourceRevision:source.sourceRevision,range:{...range},
    expectedText:source.normalizedSource.slice(range.from,range.to),...(root?{sourceDocumentId:root.documentId,sourceIdentity:root.sourceIdentity}:{})};
};
export const authoredGeometryDeclarationCandidates=(authority:AuthoredGeometryReadOnlyAuthority,includeOptionalGeometryValues=false)=>{
  const {source,compiled}=authority;
  return (compiled.sourceLexicalNamespace?.allDeclarations??[]).flatMap(declaration=>{
    if(!declaration.nameSpan||!(declaration.kind==="geometry"&&declaration.statement.kind==="element"&&
      !declaration.statement.extractPart&&moduleGeometryInterfaceTypeOfElement(declaration.statement)||
      declaration.kind==="typedDeclaration"&&declaration.statement.kind==="typedDeclaration"&&isDslGeometryValueType(includeOptionalGeometryValues?dslRequiredValueTypeOf(declaration.statement.valueType):declaration.statement.valueType)))return [];
    const range=exactAuthoredGeometryRange(source,compiled,declaration.statementIndex,declaration.nameSpan);
    // Candidate enumeration is linear; only the actual caret hit is
    // joined to the canonical owner. Do not rescan the declaration index
    // once per possible name in a large pattern.
    return range?[{range,declaration:declaration.statementId,index:declaration.statementIndex}]:[];
  });
};

/** The parser owns each generated part's name span on its authored head.
 * Synthetic elements share a whole statement range; their source/geometry
 * IDs are not an independent name site. Prove the selected census only after
 * caret selection, just as for ordinary declaration names. */
export type AuthoredGeneratedPartDeclarationCandidate = {
  range:SourceRange;index:number;generatedPart:{headStatementId:string|null;partIndex:number;name:string};
};
export const authoredGeneratedPartDeclarationCandidates=(authority:AuthoredGeometryReadOnlyAuthority):AuthoredGeneratedPartDeclarationCandidate[]=>{
  const {source,compiled}=authority;
  // Enumerate parser sites independently of whether a lexical declaration or
  // runtime member is currently provable. Reveal must not fall through to a
  // sibling when the selected name's canonical identity is unavailable.
  return compiled.statements.flatMap((head,index)=>{
    if(head.kind!=="extract")return [];
    return head.parts.flatMap((part,partIndex)=>{
      const range=part.nameSpan&&exactAuthoredGeometryRange(source,compiled,index,part.nameSpan);
      return range?[{range,index,generatedPart:{
        headStatementId:compiled.statementMap?.statementIdByStatementIndex?.get(index)??null,partIndex,name:part.name}}]:[];
    });
  });
};

/** One compiler-owned generated member at an exact parser declaration site.
 * Copy uses its head/member identity for spelling; Reveal uses the same
 * compiler declaration plus its own current runtime occurrence projection. */
export const proveAuthoredGeneratedPartDeclaration=(authority:AuthoredGeometryReadOnlyAuthority,hit:AuthoredGeneratedPartDeclarationCandidate)=>{
  const {compiled,root}=authority, part=hit.generatedPart;
  const owner=authoredGeometrySiteOwner(authority,hit.index,hit.range);
  const map=compiled.statementMap, namespace=compiled.sourceLexicalNamespace;
  const analysis=compiled.moduleSemanticAnalysis??compiled.sourceSemanticAnalysis;
  const head=compiled.statements[hit.index], ids=map?.statementIdByStatementIndex;
  if(!owner||!ids||!namespace||owner.statementId!==part.headStatementId||head?.kind!=="extract")return null;
  const census=generatedMemberCensus(compiled.statements,ids,hit.index);
  const selected=census?.members.get(part.partIndex), authored=head.parts[part.partIndex];
  if(census?.id!==part.headStatementId||!selected||selected.name!==part.name||part.name!==owner.expectedText||
      !authored?.nameSpan||authored.name!==part.name||map?.statementIndexByStatementId?.get(selected.id)!==selected.index||
      root&&root.statementIds.get(selected.index)!==selected.id)return null;

  // Declaration identity is lexical, including anonymous control scopes.
  // Copy's static-spelling policy remains in the Copy query, not here.
  const useScope=namespace.scopeIndex.scopeOfStatement.get(hit.index);
  if(!useScope)return null;
  const boundary=scopeChain(namespace.scopeIndex,useScope)
    .map(id=>namespace.scopeIndex.scopes.get(id))
    .find(scope=>scope?.kind==="root"||scope?.kind==="module"||scope?.kind==="example");
  const moduleDefinition=boundary?.kind==="module"?analysis?.definitions.find(row=>row.bodyScopeId===boundary.id):undefined;
  if(!boundary||boundary.kind==="module"&&!moduleDefinition)return null;
  const value=analysis?.geometryValuesByStatementIndex.get(selected.index);
  const statement=compiled.statements[selected.index];
  const memberType=moduleGeometryInterfaceTypeOfElement(statement),construction=value?.construction;
  if(!value||!memberType||statement?.kind!=="element"||!isGeometryDeclarationCategory(statement.category)||
      value.statementId!==selected.id||value.statementIndex!==selected.index||value.name!==part.name||
      value.declaredInterfaceType!==memberType||
      value.ownerModuleDefinitionStatementId!==(moduleDefinition?.statementId??null)||
      value.ownerModuleDefinitionStatementIndex!==(moduleDefinition?.statementIndex??null)||
      value.identity&&(value.identity.localIdentity!==selected.id||value.identity.documentId!==analysis?.documentId)||
      !construction)return null;
  const resolved=(reference:ModuleGeometryReferenceSemantic)=>
    (reference.resolution==="resolved"||reference.resolution==="deferred")&&!!(reference.target||reference.coordinate);
  if(head.declaration==="extract"){
    if(construction.kind!=="extractInterval"||memberType!=="path"||!resolved(construction.source)||
      typeof construction.left!=="string"&&!resolved(construction.left)||
      typeof construction.right!=="string"&&!resolved(construction.right))return null;
  }else if(construction.kind!=="transformCopy"||memberType!=="point"&&memberType!=="path"||
      !resolved(construction.source)||!resolved(construction.startPoint)||
      construction.endPoint&&!resolved(construction.endPoint))return null;

  const receiver=namespace.allDeclarations.find(declaration=>declaration.kind==="extract"&&
    declaration.statementId===part.headStatementId&&declaration.statementIndex===hit.index);
  if(!receiver)return null;
  // Resolve the head in its own declaring scope before trusting the member.
  // This rejects a duplicated/ambiguous head, even if its numeric parser
  // statement index still exists. Module parameter overlays are authoritative.
  const path={absolute:false,segments:[receiver.name]};
  const lexical=moduleDefinition?resolveModuleLexicalPath({sourceNamespace:namespace,stableStatementIdByIndex:ids,
    parameterOverlays:[{bodyScopeId:moduleDefinition.bodyScopeId,value:moduleDefinition,
      parameters:moduleDefinition.parameters.map(value=>({index:value.parameterIndex,name:value.name,value}))}]},hit.index,path):
    resolveSourceLexicalPath(namespace,hit.index,path,{authoredRolePath:true});
  if(lexical.kind!=="resolved"||lexical.declaration.statementId!==receiver.statementId||
    lexical.declaration.statementIndex!==receiver.statementIndex)return null;
  const member=resolveSourceGeneratedPart(namespace,receiver,part.name);
  if(member.kind!=="resolved"||member.declaration.kind!=="geometry"||
    member.declaration.statementId!==selected.id||member.declaration.statementIndex!==selected.index)return null;
  return{owner,receiver,selected,memberType,value,statement,category:statement.category,nameSpan:authored.nameSpan};
};

/** Exact parser target cells, not the enclosing operation or list. The
 * compiler recipe is joined only after selecting this typed source cell. */
export const authoredTransformationTargetCandidates=(authority:AuthoredGeometryReadOnlyAuthority)=>
  authority.compiled.statements.flatMap((statement,index)=>statement.kind!=="transformation"?[]:
    statement.targets.flatMap((target,ordinal)=>{
      const range=exactAuthoredGeometryRange(authority.source,authority.compiled,index,target.span);
      return range?[{range,index,transformationTarget:{ordinal,text:target.source}}]:[];
    }));

export const exactAuthoredGeometryRange = (
  source: SourceSnapshot,
  compiled: CompiledDslDocument,
  statementIndex: number,
  span: { start: number; end: number }
): SourceRange | null => {
  const statement = compiled.statements[statementIndex];
  if (!statement || statement.sourceRevision !== source.sourceRevision) return null;
  const physical = exactPhysicalSpan(compiled.spans, statement, span);
  const segments=safePhysicalSegments(source,physical);
  return segments?.length===1?segments[0]!:null;
};

const statementIndexForId = (compiled: CompiledDslDocument, statementId: string): number | null =>
  compiled.statementMap?.statementIndexByStatementId?.get(statementId) ?? null;

/** Authored immutable geometry operands belong to the semantic construction,
 * not the drawable/scalar initializer catalogs. Walk its retained structural
 * values only, stopping at compiler-owned operand records. */
export const authoredGeometryValueOperands=(analysis:ModuleSemanticAnalysis,index:number)=>{
  const value=analysis.geometryValuesByStatementIndex.get(index);
  if(!value||value.statementIndex!==index)return null;
  const references:ModuleGeometryReferenceSemantic[]=[];
  const scalars:ModuleScalarExpressionSemantic[]=[];
  const onLineOperands:Extract<ModuleGeometryConstructionSemantic,{kind:"onLine"}>[]=[];
  const work:unknown[]=[value.valueExpression??value.initializer??value.construction];
  const visited=new Set<object>();
  let remaining=20_000;
  const nested=(target:unknown)=>{
    if(target&&typeof target==="object"&&"kind" in target&&
      (target.kind==="forGroupOccurrence"||target.kind==="forGroupOccurrenceProperty")&&"index" in target)work.push(target.index);
  };
  while(work.length){
    if(--remaining<0)return null;
    const row=work.pop();
    if(!row||typeof row!=="object"||visited.has(row))continue;
    visited.add(row);
    if("ast" in row&&"references" in row&&"geometryProperties" in row&&"geometryBuiltinArguments" in row){
      const expr=row as ModuleScalarExpressionSemantic;
      scalars.push(expr);
      for(const property of expr.geometryProperties)nested(property.target);
      for(const argument of expr.geometryBuiltinArguments)nested(argument.reference.target);
      continue;
    }
    if("source" in row&&"expectedGeometryKind" in row&&"resolution" in row&&"span" in row){
      const reference=row as ModuleGeometryReferenceSemantic;
      references.push(reference);nested(reference.target);
      if(reference.coordinate)work.push(reference.coordinate);
      continue;
    }
    if("kind" in row&&row.kind==="onLine"&&"from" in row&&"line" in row&&"endpointKey" in row&&"placement" in row)
      onLineOperands.push(row as Extract<ModuleGeometryConstructionSemantic,{kind:"onLine"}>);
    for(const child of Object.values(row))if(child&&typeof child==="object")work.push(child);
  }
  return {value,references,scalars,onLineOperands};
};

const addExpressionCandidates = (
  source: SourceSnapshot,
  compiled: CompiledDslDocument,
  result: SemanticCandidate[],
  statementIndex: number,
  expression: ModuleScalarExpressionSemantic,
  includeBuiltinLabels: boolean
) => {
  for (const reference of expression.geometryProperties) {
    const range = exactAuthoredGeometryRange(source, compiled, statementIndex, reference.span);
    if (!range) continue;
    result.push({
      kind: "geometry-property",
      sourceStatementIndex: statementIndex,
      reference,
      referenceText: source.normalizedSource.slice(range.from, range.to),
      range
    });
  }
  for (const argument of expression.geometryBuiltinArguments) {
    // A typed endpoint builtin deliberately resolves the base path, with
    // start/end held in a separate semantic cell. Preserve that cell at the
    // exact authored operand rather than recovering a whole-line spelling.
    const operandSpan=argument.endpointKey?argument.span:argument.reference.span;
    const range = exactAuthoredGeometryRange(source, compiled, statementIndex,operandSpan);
    if (!range) continue;
    const authoredText=source.normalizedSource.slice(range.from,range.to);
    const syntax=argument.endpointKey?parseDslAuthoredGeometryOperandReference(authoredText):null;
    const ordinary=argument.endpointKey&&!syntax?parseDslSourceReference(authoredText):null;
    const parsed=syntax??(ordinary?.kind==="valid"?ordinary.reference:null);
    if(argument.endpointKey&&parsed?.property!==argument.endpointKey)continue;
    const named = includeBuiltinLabels && argument.labelSpan && sameSpan(operandSpan, argument.span)
      ? exactAuthoredGeometryRange(source, compiled, statementIndex, argument.labelSpan) : null;
    const add = (range: SourceRange, label: boolean) => result.push({
      kind: "geometry-reference",
      sourceStatementIndex: statementIndex,
      reference: argument.reference,
      referenceText: source.normalizedSource.slice(range.from, range.to),
      ...(argument.endpointKey?{authoredEndpoint:{key:argument.endpointKey,text:authoredText}}:{}),
      ...(label ? { exactOccurrence: "argument-label" as const } : {}),
      range
    });
    add(range, false);
    if (named) add(named, true);
  }
};

const addRootCompiledGeometryPropertyCandidates = (
  source: SourceSnapshot,
  compiled: CompiledDslDocument,
  result: SemanticCandidate[]
) => {
  for (const occurrence of rootCompiledGeometryPropertyOccurrences(compiled)) {
    const targetStatement = compiled.statements[occurrence.targetSourceOrder];
    const targetStatementId = compiled.statementMap?.statementIdByStatementIndex?.get(occurrence.targetSourceOrder);
    if (
      targetStatement?.kind !== "element" ||
      !isGeometryDeclarationCategory(targetStatement.category) ||
      !targetStatementId
    ) continue;
    const reference: ModuleGeometryPropertyReference = {
      geometryName: occurrence.elementName,
      property: occurrence.property,
      elementNameSpan: occurrence.elementNameSpan,
      propertySpan: occurrence.propertySpan,
      span: occurrence.span,
      target: {
        kind: "sourceGeometryProperty",
        statementId: targetStatementId,
        statementIndex: occurrence.targetSourceOrder,
        category: targetStatement.category,
        property: occurrence.property
      },
      type: isDslOptionalValueType(occurrence.type) ? null : occurrence.type,
      resolution: "resolved"
    };
    const range = exactAuthoredGeometryRange(source, compiled, occurrence.statementIndex, reference.span);
    if (!range) continue;
    result.push({
      kind: "geometry-property",
      sourceStatementIndex: occurrence.statementIndex,
      reference,
      referenceText: source.normalizedSource.slice(range.from, range.to),
      range
    });
  }
};

const typedArrayMemberGeometryTarget = (
  raw: GenericArraySourceTarget,
  compiled: CompiledDslDocument,
  analysis: ModuleSemanticAnalysis
): ModuleGeometrySourceTarget | null => {
  switch (raw.kind) {
    case "geometry": {
      const declaration = compiled.statements[raw.statementIndex];
      if (declaration?.kind !== "element" || !isGeometryDeclarationCategory(declaration.category)) return null;
      return { ...raw, kind: "sourceGeometry", geometryKind: declaration.category === "point" ? "point" : "line",
        category: declaration.category };
    }
    case "geometryValue": {
      const value = analysis.geometryValuesByStatementId.get(raw.statementId);
      return value?.statementIndex === raw.statementIndex ? {
        ...raw, declaredInterfaceType: value.declaredInterfaceType, backingTarget: value.backingTarget,
        ...(value.identity ? { identity: value.identity } : {})
      } : null;
    }
    case "moduleParameter":
      return { ...raw, kind: "parameter", geometryKind: raw.interfaceType === "point" ? "point" : "line" };
    case "deferredModuleExport": {
      const instance = analysis.instancesByStatementId.get(raw.instanceStatementId);
      const definitionId = instance?.callee?.definitionIdentity;
      const definition = definitionId ? compiled.moduleRuntimeContext?.definitionFor(definitionId)
        : instance?.callee && analysis.definitionsByStatementId.get(instance.callee.definitionStatementId);
      const exported = definition?.exports.filter(item => item.kind === "geometry" && item.name === raw.exportName);
      if (instance?.statementIndex !== raw.instanceStatementIndex || exported?.length !== 1) return null;
      return { ...raw, expectedGeometryKind: raw.interfaceType === "point" ? "point" : "line",
        ...(instance.identity ? { instanceIdentity: instance.identity } : {}),
        ...(exported[0]?.exportedIdentity ? { exportedIdentity: exported[0].exportedIdentity } : {}) };
    }
    default: return null;
  }
};

/** Shared typed literal member sites. The array producer owns the member
 * type and declaration binding; consumers choose which proved sites they can
 * reveal, copy or navigate, without re-parsing a drawn element's names. */
const authoredTypedGeometryLiteralReferences = (
  compiled: CompiledDslDocument, analysis: ModuleSemanticAnalysis,
  statementIndex: number, statementId: string, text: string, valueSpan: { start: number; end: number },
  expectedValueType: DslValueType, retained?: DslArrayLiteralValue<GenericArraySourceTarget>
): { references: readonly ModuleGeometryReferenceSemantic[]; memberCount: number } => {
  const expectedType = dslRequiredValueTypeOf(expectedValueType);
  if (!isDslArrayValueType(expectedType) || !isDslGeometryValueType(expectedType.elementType)) return { references: [], memberCount: 0 };
  const parsed = parseGeometryArrayExpression(text, undefined, analysis.stagedRootScalarReferenceRoles);
  const literal = parsed.expression;
  if (parsed.diagnostics.length || literal?.kind !== "literal") return { references: [], memberCount: 0 };
  const proof = retained ? null : compiled.sourceLexicalNamespace?.geometryArraySemanticAnalysis
    ?.resolveTypedArrayLiteralAt({ statementIndex, statementId, expectedValueType, expectedType,
      literal, expressionOffset: valueSpan.start, allowPointCoordinates: true });
  const resolved = retained ?? (!proof?.diagnostics.length && proof?.value?.kind === "literal" ? proof.value : null);
  if (!resolved || resolved.members.length !== literal.members.length) return { references: [], memberCount: 0 };
  const references: ModuleGeometryReferenceSemantic[] = [];
  for (const [ordinal, member] of resolved.members.entries()) {
    const authored = literal.members[ordinal]!;
    if (!isDslGeometryValueType(member.elementType) || authored.text !== member.sourceText ||
        valueSpan.start + authored.span.start !== member.sourceSpan.start ||
        valueSpan.start + authored.span.end !== member.sourceSpan.end) continue;
    const target = typedArrayMemberGeometryTarget(member.target, compiled, analysis);
    const point = member.elementType.kind === "point";
    const parsedReference = parseDslSourceReference(member.sourceText);
    const nameSpan = parsedReference.kind === "valid" ? {
      start: member.sourceSpan.start + parsedReference.reference.pathRange.start,
      end: member.sourceSpan.start + parsedReference.reference.pathRange.end
    } : undefined;
    const reference: ModuleGeometryReferenceSemantic = { source: member.sourceText, span: member.sourceSpan,
      ...(nameSpan ? { nameSpan } : {}),
      expectedGeometryKind: point ? "point" : "line", valueType: member.elementType, target, coordinate: null,
      role: point ? "pointReference" : "lineReferenceList", resolution: target ? "resolved" : "invalid" };
    references.push(reference);
  }
  return { references, memberCount: resolved.members.length };
};

export const authoredRootStructuredPointListReferences = (
  compiled: CompiledDslDocument, analysis: ModuleSemanticAnalysis
): readonly { statementIndex: number; references: readonly ModuleGeometryReferenceSemantic[]; memberCount: number; label: { start: number; end: number } }[] => {
  const result: { statementIndex: number; references: readonly ModuleGeometryReferenceSemantic[]; memberCount: number; label: { start: number; end: number } }[] = [];
  const moduleBody = new Set(analysis.definitions.flatMap(definition => definition.bodyStatements.map(body => body.statementIndex)));
  for (const [index, statement] of compiled.statements.entries()) {
    if (statement.kind !== "element" || statement.extractPart || moduleBody.has(index)) continue;
    const statementId = compiled.statementMap?.statementIdByStatementIndex?.get(index);
    if (!statementId || statementIndexForId(compiled, statementId) !== index) continue;
    const spec = constructionFor(statement.category, statement.construction);
    for (const arg of spec?.args ?? []) {
      if (arg.special !== "points") continue;
      const attributes = statement.attrs.filter(attr => attr.key === arg.arg);
      const attr = attributes.length === 1 ? attributes[0] : undefined;
      const valueSpan = statement.payloadSpans[arg.arg];
      if (!attr || !valueSpan || attr.valueStart !== valueSpan.start || attr.valueEnd !== valueSpan.end) continue;
      const { references, memberCount } = authoredTypedGeometryLiteralReferences(compiled, analysis, index, statementId,
        attr.value, valueSpan, { kind: "array", elementType: { kind: "point" } });
      result.push({ statementIndex: index, references, memberCount, label: { start: attr.keyStart, end: attr.keyStart + attr.key.length } });
    }
  }
  return result;
};

/** Generated members have synthetic statement owners. Source Copy reads the
 * parser-owned head cell, joining every applicable member's typed construction
 * input at precisely that cell. Shared inputs are never selected by ordinal
 * or by spelling alone: the complete compiler reference (including stage and
 * qualified target identity) must agree across all applicable parts. */
const authoredGeneratedInputReferences = (compiled:CompiledDslDocument,analysis:ModuleSemanticAnalysis,caret?:number) => {
  const map=compiled.statementMap, ids=map?.statementIdByStatementIndex,namespace=compiled.sourceLexicalNamespace;
  if(!ids||!namespace)return [];
  const result:{index:number;reference:ModuleGeometryReferenceSemantic;label?:{start:number;end:number}}[]=[];
  for(const [index,head] of compiled.statements.entries()){
    if(head.kind!=="extract"||caret!==undefined&&(caret<head.documentRange.from||caret>head.documentRange.to))continue;
    const census=generatedMemberCensus(compiled.statements,ids,index);
    if(!census||map.statementIndexByStatementId?.get(census.id)!==index)continue;
    const useScope=namespace.scopeIndex.scopeOfStatement.get(index);
    const boundary=useScope?scopeChain(namespace.scopeIndex,useScope)
      .map(id=>namespace.scopeIndex.scopes.get(id))
      .find(scope=>scope?.kind==="root"||scope?.kind==="module"||scope?.kind==="example"):undefined;
    const definition=boundary?.kind==="module"?analysis.definitions.find(row=>row.bodyScopeId===boundary.id):undefined;
    if(!boundary||boundary.kind==="module"&&!definition)continue;
    const slots=generatedReferenceSlotsInHead(compiled.spans,head);
    for(const slot of slots){
      if(slot.state!=="occupied")continue;
      const members=slot.structuredSlot?
        [census.members.get(slot.structuredSlot.index)]:[...census.members.values()];
      const references=members.map(member=>{
        if(!member||map.statementIndexByStatementId?.get(member.id)!==member.index||
          slot.structuredSlot&&member.name!==slot.structuredSlot.name)return null;
        const value=analysis.geometryValuesByStatementIndex.get(member.index);
        const construction=value?.construction;
        if(!value||value.statementId!==member.id||value.statementIndex!==member.index||value.name!==member.name||
          value.declaredInterfaceType!==moduleGeometryInterfaceTypeOfElement(compiled.statements[member.index])||
          value.ownerModuleDefinitionStatementId!==(definition?.statementId??null)||
          value.ownerModuleDefinitionStatementIndex!==(definition?.statementIndex??null)||
          value.identity&&(value.identity.localIdentity!==member.id||value.identity.documentId!==analysis.documentId))return null;
        const field=slot.structuredSlot?.field??slot.label;
        const reference=head.declaration==="extract"&&construction?.kind==="extractInterval"?
          field==="source"?construction.source:field==="left"?construction.left:field==="right"?construction.right:null:
          head.declaration==="transformCopy"&&construction?.kind==="transformCopy"?
          field==="source"?construction.source:field==="startPoint"?construction.startPoint:field==="endPoint"?construction.endPoint:null:null;
        if(!reference||typeof reference==="string"||reference.source!==slot.source||!sameSpan(reference.span,slot.logicalSpan)||
          reference.coordinate||!reference.target||reference.resolution!=="resolved"&&reference.resolution!=="deferred"||
          !slot.interfaces.some(type=>reference.expectedGeometryKind===(type==="point"?"point":"line")))return null;
        return reference;
      });
      const reference=references[0];
      // The compiler's reference is a plain semantic record, including exact
      // source span and the complete typed target (not a runtime ID).
      if(!reference||references.some(other=>!other||JSON.stringify(other)!==JSON.stringify(reference)))continue;
      const attrs=head.attrs.filter(attr=>attr.key===slot.label);
      const attr=attrs.length===1?attrs[0]:undefined;
      const label=attr&&(!slot.structuredSlot||slots.filter(other=>other.label===slot.label).length===1&&head.parts.length===1)
        ?{start:attr.keyStart,end:attr.keyStart+attr.key.length}:undefined;
      result.push({index,reference,...(label?{label}:{})});
    }
  }
  return result;
};

/** The real authored scalar carry cells, not inferred from a runtime name.
 * Module seed/next semantics come from the same immutable carry plan as
 * evaluation; root next already owns a non-declaration scalar site. */
export const authoredCarryScalarSites=(compiled:CompiledDslDocument,analysis:ModuleSemanticAnalysis)=>{
  const rows:{ownerIndex:number;carryIndex:number;sourceIndex:number;phase:"seed"|"next";expression:ModuleScalarExpressionSemantic;definition?:ModuleSemanticAnalysis["definitions"][number];bindingId?:string}[]=[];
  for(const definition of analysis.definitions){
    for(const carry of definition.immutableCarries??[]){
      if(!carry.type)continue;
      if(carry.initializer)rows.push({ownerIndex:carry.statementIndex,carryIndex:carry.carryIndex,sourceIndex:carry.statementIndex,phase:"seed",
        expression:carry.initializer,definition,bindingId:carry.bindingId});
      if(carry.next)rows.push({ownerIndex:carry.statementIndex,carryIndex:carry.carryIndex,sourceIndex:carry.nextStatementIndex,phase:"next",
        expression:carry.next,definition,bindingId:carry.bindingId});
    }
  }
  for(const [ownerIndex,sites] of analysis.rootCarryInitializerScalarExpressionsByStatementIndex??[]){
    const owner=compiled.statements[ownerIndex];
    if(owner?.kind!=="element"||owner.type!=="forGroup")continue;
    for(const site of sites){
      const match=/^carry:(0|[1-9]\d*)$/.exec(site.parameterKey??"");
      const carryIndex=match?Number(match[1]):-1;
      const carry=Number.isSafeInteger(carryIndex)&&carryIndex>=0?owner.forCarries?.[carryIndex]:undefined;
      if(!carry||!sameSpan(carry.initializerSpan,site.span)||
         sites.filter(candidate=>candidate.parameterKey===site.parameterKey).length!==1)continue;
      rows.push({ownerIndex,carryIndex,sourceIndex:ownerIndex,phase:"seed",expression:site.expression});
    }
  }
  for(const [sourceIndex,site] of analysis.rootNonDeclarationScalarExpressionsByStatementIndex??[]){
    const statement=compiled.statements[sourceIndex],ownerIndex=statement?.enclosing?.statementIndex;
    const owner=ownerIndex===undefined?undefined:compiled.statements[ownerIndex];
    if(statement?.kind!=="next"||ownerIndex===undefined||owner?.kind!=="element"||owner.type!=="forGroup"||statement.enclosing?.branch!=="then")continue;
    const carries=owner.forCarries?.flatMap((carry,carryIndex)=>carry.name===statement.name?[carryIndex]:[])??[];
    if(carries.length!==1)continue;
    rows.push({ownerIndex,carryIndex:carries[0]!,sourceIndex,phase:"next",expression:site.expression});
  }
  return rows;
};

export const authoredGeometrySemanticCandidates = (
  source: SourceSnapshot,
  compiled: CompiledDslDocument,
  analysis: ModuleSemanticAnalysis,
  includeExactSites: boolean,
  selection: "reveal" | "reference-copy" = "reveal",
  caret?:number
): readonly SemanticCandidate[] => {
  const result: SemanticCandidate[] = [];
  const seen = new Set<string>();
  const addReference = (
    statementIndex: number,
    reference: ModuleGeometryReferenceSemantic,
    span = reference.span,
    exactOccurrence?: "argument-label" | "export-entry",
    pairedArgumentValue?: true
  ) => {
    const range = exactAuthoredGeometryRange(source, compiled, statementIndex, span);
    if (!range) return;
    result.push({
      kind: "geometry-reference",
      sourceStatementIndex: statementIndex,
      reference,
      referenceText: source.normalizedSource.slice(range.from, range.to),
      ...(exactOccurrence ? { exactOccurrence } : {}),
      ...(pairedArgumentValue ? { pairedArgumentValue } : {}),
      range
    });
  };
  const resolvedAuthoredReference = (reference: ModuleGeometryReferenceSemantic) =>
    reference.target && (reference.resolution === "resolved" || reference.resolution === "deferred");

  const addTypedLiteral = (
    statementIndex: number, statementId: string, text: string, valueSpan: { start: number; end: number },
    expectedValueType: DslValueType, label: { start: number; end: number } | null,
    retained?: DslArrayLiteralValue<GenericArraySourceTarget>
  ) => {
    const { references, memberCount } = authoredTypedGeometryLiteralReferences(compiled, analysis, statementIndex,
      statementId, text, valueSpan, expectedValueType, retained);
    for (const reference of references) {
      addReference(statementIndex, reference);
      if (memberCount === 1 && label && reference.target)
        addReference(statementIndex, reference, label, "argument-label");
    }
  };

  if (selection === "reference-copy") {
    for(const {index,reference,label} of authoredGeneratedInputReferences(compiled,analysis,caret)){
      addReference(index,reference);
      if(label)addReference(index,reference,label,"argument-label");
    }
    for (const { statementIndex, references, memberCount, label } of authoredRootStructuredPointListReferences(compiled, analysis)) {
      for (const reference of references) {
        addReference(statementIndex, reference);
        if (memberCount === 1 && reference.target) addReference(statementIndex, reference, label, "argument-label");
      }
    }
  }

  const addGeometrySite = (statementIndex: number, site: ModuleGeometryReferenceSite, siblings: readonly ModuleGeometryReferenceSite[]) => {
    if (site.runtimeOnly) return;
    const statement = compiled.statements[statementIndex];
    // Synthetic member input sites belong to the authored head for Copy.
    // Reveal keeps its separate existing exact-target semantics.
    if(selection==="reference-copy"&&statement?.kind==="element"&&statement.extractPart)return;
    if (selection === "reference-copy" && statement?.kind === "typedDeclaration" &&
        isDslGeometryValueType(statement.valueType) && resolvedAuthoredReference(site.reference)) {
      const init = statement.payloadSpans.initializer;
      const value = analysis.geometryValuesByStatementIndex.get(statementIndex);
      const text = compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from)?.logicalText;
      if (init && text && value?.construction && sameSpan(value.construction.span, init)) {
        const parsed = parseDslConstructionInvocation(text.slice(init.start, init.end), { spanOffset: init.start });
        const args = !parsed.diagnostics.length && parsed.invocation?.pureValueInterface === value.declaredInterfaceType
          ? parsed.invocation.args : [];
        const matching = args.filter(arg => arg.keySpan && sameSpan(arg.valueSpan, site.reference.span));
        const arg = matching.length === 1 ? matching[0] : undefined;
        if (arg?.keySpan && args.filter(other => other.key === arg.key).length === 1) {
          addReference(statementIndex, site.reference, arg.keySpan, "argument-label");
        }
      }
    }
    const containingArgs = includeExactSites && site.parameterKey && site.reference.role !== "lineReferenceList" &&
      resolvedAuthoredReference(site.reference) && statement?.kind === "element"
      // Match the compiler's whole typed operand span to the authored attribute,
      // not its parameter spelling (some public labels map to internal keys).
      ? statement.attrs.filter(attr => attr.valueStart === site.span.start &&
        attr.valueEnd === site.span.end && attr.keyStart + attr.key.length < attr.valueStart)
      : [];
    const listArg = selection === "reference-copy" && includeExactSites && (site.reference.role === "lineReferenceList" || site.parameterKey === "points") &&
      site.parameterKey && resolvedAuthoredReference(site.reference) && statement?.kind === "element"
      ? constructionFor(statement.category, statement.construction)?.args.find(arg =>
        (arg.parameterKey ?? arg.arg) === site.parameterKey) : undefined;
    const singletonAttrs = listArg && siblings.filter(other => !other.runtimeOnly &&
      other.parameterKey === site.parameterKey).length === 1 && statement?.kind === "element"
      ? statement.attrs.filter(attr => {
        if (attr.key !== listArg.arg) return false;
        const text = compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from)?.logicalText;
        if (!text || text[attr.valueStart] !== "[" || text[attr.valueEnd - 1] !== "]") return false;
        const members = splitDslTopLevelSpans(text, { start: attr.valueStart + 1, end: attr.valueEnd - 1 }, ",");
        if (members.at(-1)?.start === members.at(-1)?.end) members.pop();
        return members.length === 1 && members[0]!.start === site.reference.span.start &&
          members[0]!.end === site.reference.span.end;
      }) : [];
    const attr = containingArgs.length === 1 ? containingArgs[0]
      : singletonAttrs.length === 1 ? singletonAttrs[0] : undefined;
    addReference(statementIndex, site.reference, site.reference.span, undefined, attr ? true : undefined);
    if (attr) {
      addReference(statementIndex, site.reference, { start: attr.keyStart, end: attr.keyStart + attr.key.length }, "argument-label");
    }
  };
  const addExpression = (statementIndex: number, expression: ModuleScalarExpressionSemantic) =>
    addExpressionCandidates(source, compiled, result, statementIndex, expression, selection === "reference-copy");

  for (const [statementId, sites] of analysis.rootGeometryReferencesByStatementId) {
    const statementIndex = statementIndexForId(compiled, statementId);
    if (statementIndex === null) continue;
    // Evaluator-only self references can share the exact authored operand span.
    for (const site of sites) addGeometrySite(statementIndex, site, sites);
  }
  for (const [statementId, site] of analysis.rootScalarExpressionsByStatementId) {
    const statementIndex = statementIndexForId(compiled, statementId);
    if (statementIndex !== null) addExpression(statementIndex, site.expression);
  }
  // Canvas-only generated scalar operand selection. Ordinary numeric carriers
  // retain their established containing-drawable behavior, and Output
  // Preview / reference Copy keep their existing source selection policies.
  if (selection === "reveal" && includeExactSites) {
    for (const [statementId, sites] of analysis.rootElementScalarExpressionsByStatementId) {
      const statementIndex = statementIndexForId(compiled, statementId);
      if (statementIndex === null || compiled.statements[statementIndex]?.kind !== "element") continue;
      for (const site of sites) {
        const numeric: SemanticCandidate[] = [];
        addExpressionCandidates(source, compiled, numeric, statementIndex, site.expression, false);
        result.push(...numeric.filter(candidate => (candidate.kind === "geometry-property"
          ? candidate.reference.target?.kind === "forGroupOccurrenceProperty"
          : candidate.reference.target?.kind === "forGroupOccurrence") ||
          isGeneratedPublicScalarOperand(compiled,statementIndex,candidate.reference.target)));
      }
    }
  }
  if(selection==="reveal"&&includeExactSites){
    for(const [index,value] of analysis.geometryValuesByStatementIndex){
      if(compiled.statements[index]?.kind!=="typedDeclaration"||value.statementId!==compiled.statementMap?.statementIdByStatementIndex?.get(index))continue;
      const operands=authoredGeometryValueOperands(analysis,index);
      if(!operands)continue;
      const candidates:SemanticCandidate[]=[];
      for(const expr of operands.scalars)addExpressionCandidates(source,compiled,candidates,index,expr,false);
      result.push(...candidates.filter(candidate=>(candidate.kind==="geometry-property"?
        candidate.reference.target?.kind==="forGroupOccurrenceProperty":candidate.reference.target?.kind==="forGroupOccurrence")||
        isGeneratedPublicScalarOperand(compiled,index,candidate.reference.target)));
    }
    for(const carry of authoredCarryScalarSites(compiled,analysis)){
      const candidates:SemanticCandidate[]=[];
      addExpressionCandidates(source,compiled,candidates,carry.sourceIndex,carry.expression,false);
      result.push(...candidates.filter(candidate=>(candidate.kind==="geometry-property"?
        candidate.reference.target?.kind==="forGroupOccurrenceProperty":candidate.reference.target?.kind==="forGroupOccurrence")||
        isGeneratedPublicScalarOperand(compiled,carry.sourceIndex,candidate.reference.target)));
    }
  }
  addRootCompiledGeometryPropertyCandidates(source, compiled, result);
  for (const definition of analysis.definitions) {
    if (includeExactSites) {
      for (const exported of definition.exports) {
        const slot = exported.sourceSlot;
        if (exported.kind !== "geometry" || !slot || slot.layerKeywordSpan || slot.directConstSpan ||
            definition.sourceExportEntries?.[slot.entryIndex] !== slot ||
            statementIndexForId(compiled, slot.blockStatementId) !== slot.blockStatementIndex ||
            (definition.documentId && definition.documentId !== analysis.documentId) ||
            (exported.exportedIdentity && (exported.exportedIdentity.documentId !== analysis.documentId ||
              exported.exportedIdentity.localIdentity !== exported.exportedStatementId))) continue;
        const block = compiled.statements[slot.blockStatementIndex];
        if (block?.kind !== "moduleExportBlock" || block.enclosing?.statementIndex !== definition.statementIndex) continue;
        const copy = selection === "reference-copy";
        // Source Copy owns a use of the internal declaration only. The
        // existing Reveal public-name fallback is a separate display policy.
        const authored = block.entries[slot.entryIndex];
        if (copy && (!authored || authored.name !== slot.name || !sameSpan(authored.nameSpan, slot.nameSpan) ||
            !sameSpan(authored.targetSpan, slot.targetSpan) || authored.shorthand !== slot.shorthand ||
            authored.referenceOperand !== slot.referenceOperand || slot.conditionalPoint || slot.optionalMarkerSpan)) continue;
        const addExportReference = (reference: ModuleGeometryReferenceSemantic) => {
          if (!copy) addReference(slot.blockStatementIndex, reference, slot.nameSpan, "export-entry");
          // A shorthand is both a public name and an internal use at one
          // token. In Copy mode offer that internal use exactly once.
          addReference(slot.blockStatementIndex, reference, slot.targetSpan, "export-entry");
        };
        if (slot.geometryOperand) {
          // A direct export has a public slot identity, not a drawable. Use its
          // compiler-resolved operand, including any qualified instance path.
          const range = copy && exactAuthoredGeometryRange(source, compiled, slot.blockStatementIndex, slot.targetSpan);
          if (resolvedAuthoredReference(slot.geometryOperand) && (!copy ||
              range && source.normalizedSource.slice(range.from, range.to).trim() === slot.geometryOperand.source.trim())) {
            addExportReference(slot.geometryOperand);
          }
          continue;
        }
        const destination = compiled.statements[slot.targetStatementIndex];
        if (slot.declarationStatementIds.length !== slot.targetSegments.length ||
            slot.targetStatementId !== exported.exportedStatementId ||
            slot.declarationStatementIds.at(-1) !== exported.exportedStatementId ||
            statementIndexForId(compiled, exported.exportedStatementId) !== slot.targetStatementIndex) continue;
        const category = destination?.kind === "element" && isGeometryDeclarationCategory(destination.category) ? destination.category : null;
        const immutable = copy && destination?.kind === "typedDeclaration" && isDslGeometryValueType(destination.valueType)
          ? exported.backingTarget : null;
        const geometryKind = category === "point" || immutable?.kind === "geometryValue" &&
          immutable.declaredInterfaceType === "point" ? "point" : "line";
        const target: ModuleGeometrySourceTarget | null = category ? {
          kind: "sourceGeometry",
          statementId: exported.exportedStatementId,
          statementIndex: slot.targetStatementIndex,
          geometryKind,
          category,
          ...(exported.exportedIdentity ? { identity: exported.exportedIdentity } : {})
        } : immutable?.kind === "geometryValue" && immutable.statementId === slot.targetStatementId &&
          immutable.statementIndex === slot.targetStatementIndex && immutable.declaredInterfaceType === exported.interfaceType ? immutable : null;
        if (!target) continue;
        const range = copy && exactAuthoredGeometryRange(source, compiled, slot.blockStatementIndex, slot.targetSpan);
        if (copy && !range) continue;
        const reference: ModuleGeometryReferenceSemantic = {
          source: range ? source.normalizedSource.slice(range.from, range.to) : slot.name,
          span: slot.targetSpan,
          expectedGeometryKind: geometryKind,
          role: geometryKind === "point" ? "pointReference" : "lineReference",
          target,
          coordinate: null,
          resolution: "resolved"
        };
        addExportReference(reference);
      }
    }
    for (const body of definition.bodyStatements) {
      for (const site of body.geometryReferences) addGeometrySite(body.statementIndex, site, body.geometryReferences);
      for (const site of body.scalarExpressions) addExpression(body.statementIndex, site.expression);
      for (const hole of body.textTemplateHoles) addExpression(body.statementIndex, hole.expression);
    }
  }
  for (const instance of analysis.instancesByStatementId.values()) {
    for (const binding of instance.parameterBindings) {
      if (binding.value?.kind === "geometry") {
        const reference = binding.value.reference;
        const statement = compiled.statements[instance.statementIndex];
        const argument = statement?.kind === "moduleInstance" && binding.argumentIndex !== null
          ? statement.arguments[binding.argumentIndex] : undefined;
        const label = includeExactSites && argument?.label === binding.argumentLabel &&
          binding.state === "supplied" && resolvedAuthoredReference(reference) ? argument?.labelSpan : undefined;
        addReference(instance.statementIndex, reference, reference.span, undefined, label ? true : undefined);
        if (label) addReference(instance.statementIndex, reference, label, "argument-label");
      } else if (selection === "reference-copy" && (!binding.value || binding.value.kind === "collectionLiteral") &&
          instance.calleeResolution === "resolved" && binding.state === "supplied" && binding.argumentIndex !== null && binding.parameterValueType) {
        const expected = dslRequiredValueTypeOf(binding.parameterValueType);
        const statement = compiled.statements[instance.statementIndex];
        const argument = statement?.kind === "moduleInstance" ? statement.arguments[binding.argumentIndex] : undefined;
        if (!isDslArrayValueType(expected) || !isDslGeometryValueType(expected.elementType) ||
            !argument || argument.label !== binding.argumentLabel || !binding.argumentSpan ||
            !sameSpan(binding.argumentSpan, argument.valueSpan)) continue;
        addTypedLiteral(instance.statementIndex, instance.statementId, argument.value, argument.valueSpan,
          binding.parameterValueType, argument.labelSpan, binding.value?.value);
      } else if (binding.value?.kind === "scalar") addExpression(instance.statementIndex, binding.value.expression);
    }
  }

  if (selection === "reference-copy") return result;
  return result.filter((candidate) => {
    const key = `${candidate.kind}:${candidate.sourceStatementIndex}:${candidate.range.from}:${candidate.range.to}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};
