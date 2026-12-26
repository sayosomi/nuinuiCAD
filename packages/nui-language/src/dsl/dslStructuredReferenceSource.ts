import { parseScalarExpression } from "../scalars/expressionParser";
import { numericVacancyMarkerMatches } from "./dslNumericVacancySource";
import { constructionArgumentSource, ordinaryConstructionArgumentState } from "./dslConstructionArgumentSource";
import { occupiedPureConstructionPickSource, pureConstructionDraftSourceAt, pureConstructionSlotForTarget, pureConstructionReferenceSourceFor } from "./dslPureConstructionReferenceSource";
import { completedStageHeaderSourceForTarget } from "./dslStageReferenceSource";
import { scanLabelTextTemplate } from "../scalars/textTemplateScan";
import { completedGeneratedReferenceSourceAt, generatedMemberCensus } from "./dslGeneratedReferenceSource";
import { getPointAnchor } from "../parameters/parameterAccess";
import { parseBezierKnots } from "./dslBezierKnots";
import { constructionFor, isGeometryDeclarationCategory, type DslConstructionSpec } from "./dslConstructions";
import { directConstructionGeometryArgument,geometryReferenceRoleForConstructionArgument, geometryReferenceRoleForConstructionSpec } from "./dslGeometryReferenceRole";
import { splitDslTopLevelSpans, trimDslSpan } from "./dslParameterSpanScanner";
import { parseDslSourceReference, UNASSIGNED_GEOMETRY_REFERENCE_TOKEN } from "./dslReferenceTokens";
import { authoredReferenceSlotOwnerFor, referencePickSourceOwnerForAnchor, sourceOwnerForRuntimeElementId } from "./sourceOwnership";
import { resolveSourceLexicalPath } from "./sourceLexicalNamespaceIndex";
import { isModuleGeometryInterfaceAssignable } from "./moduleGeometryInterfaces";
import type { CompiledDslDocument } from "./dslDocument";
import { queryDslReferencePickTarget, type DslReferencePickTarget } from "./dslReferencePickQuery";
import { numericReferenceSourceSitesInStatement, geometryMeasurementSourcesInStatement } from "./dslScalarGeometryCall";
import type { DslSpan, DslStatement, DslStructuredReferenceMarker } from "./dslTypes";
import { physicalSpanForLogicalRange, type LogicalStatement, type LogicalStatementSourceMap } from "./logicalStatementSourceMap";
import type { GraphUnassignedReferenceTarget } from "./moduleUnassignedReference";

type ElementStatement = Extract<DslStatement, { kind: "element" }>;
type Member = { entry: DslSpan; leaf: DslSpan; field?: "point"; activation?: DslSpan };

export const isPrivateTextLabel=(statement:ElementStatement)=>
  !statement.exported&&!statement.extractPart&&statement.category==="text"&&statement.construction==="label"&&statement.type==="text";

/** Text interpolation uses its parser segment ordinal, not string search
 * across the whole label. Literal marker-shaped text is never editable. */
export const textLengthReceiverMarkersFor=(statement:ElementStatement,attr:ElementStatement["attrs"][number],
  project:(span:DslSpan)=>ReturnType<typeof physicalSpanForLogicalRange>):readonly DslStructuredReferenceMarker[]|undefined=>{
  if(!isPrivateTextLabel(statement)||attr.key!=="text")return undefined;
  const scan=scanLabelTextTemplate(attr.value,{start:0,end:attr.value.length});
  if(!scan||scan.kind==="error"||scan.concatenated)return undefined;
  const markers:DslStructuredReferenceMarker[]=[];
  for(const [index,segment] of scan.segments.entries()){
    if(segment.kind!=="hole"||segment.stringOperand||attr.value.slice(segment.contentSpan.start,segment.contentSpan.end)!==`${UNASSIGNED_GEOMETRY_REFERENCE_TOKEN}#length`)continue;
    const start=attr.valueStart+segment.contentSpan.start,span={start,end:start+UNASSIGNED_GEOMETRY_REFERENCE_TOKEN.length};
    const physicalSpan=project(span);
    if(!physicalSpan||physicalSpan.segments.length!==1)return undefined;
    markers.push({index,field:"lengthReceiver",geometryInterface:"path",span,physicalSpan});
  }
  return markers.length?markers:undefined;
};


/** Spans are in the supplied logical text. The entry is omitted during draft
 * binding, while only its geometry leaf is editable as an individual hole. */
export const structuredReferenceSource = (
  statement: ElementStatement, key: string, text: string, value: DslSpan, permitSinglePath = false
) => readStructuredSource(statement, key, text, value, permitSinglePath ? "single-path" : "members");

const readStructuredSource = (
  statement: ElementStatement, key: string, text: string, value: DslSpan,
  mode: "members" | "single-path" | "compiled-aggregate"
) => {
  if (!statement.type || statement.extractPart || !isGeometryDeclarationCategory(statement.category)) return null;
  const spec=constructionFor(statement.category,statement.construction);
  return spec&&spec.elementType===statement.type?structuredReferenceSourceForSpec(spec,key,text,value,mode):null;
};

/** Shared structured argument scanner; the caller supplies its separately
 * proved construction owner (drawable or pure value). */
export const structuredReferenceSourceForSpec=(
  spec:DslConstructionSpec,key:string,text:string,value:DslSpan,
  mode:"members"|"single-path"|"compiled-aggregate"="members",
  allowEmptyPointLeaf=false
)=>{
  const argument=spec.args.find(arg=>arg.arg===key&&!arg.positional);
  if(!argument)return null;
  const span = trimDslSpan(text, value);
  const entries: Member[] = [];
  if (spec.elementType === "bezierCurve" && argument.special === "intermediates") {
    const parsed = parseBezierKnots(text, span);
    // Only the authoring projection may retain an explicitly empty point
    // leaf. Numeric gaps, malformed/duplicate fields and incomplete knot
    // syntax are not an alternative geometry slot or a completed receipt.
    const emptyPoints=parsed.knots.flatMap(knot=>knot.args.filter(arg=>
      arg.key==="point"&&arg.valueSpan.start===arg.valueSpan.end).map(arg=>arg.valueSpan));
    if (parsed.diagnostics.some(diagnostic=>!allowEmptyPointLeaf||
        diagnostic.code!=="missing-attribute-value"||!emptyPoints.some(leaf=>
          leaf.start===diagnostic.span.start&&leaf.end===diagnostic.span.end))) return null;
    for (const knot of parsed.knots) {
      const point = knot.args.find(arg => arg.key === "point");
      if (!point) return null;
      entries.push({ entry: knot.span, leaf: point.valueSpan, field: "point",
        ...(point.keySpan?{activation:{start:point.keySpan.start,end:point.valueSpan.end}}:{}) });
    }
    return { geometryInterface: "point" as const, entries };
  }
  if (argument.special && argument.special !== "points") return null;
  const role=geometryReferenceRoleForConstructionSpec(spec,key)?.role;
  if (!role || role.multiplicity !== "multiple" || role.optional) return null;
  if (text[span.start] !== "[") {
    if (span.start >= span.end) return null;
    // Pick replaces the complete expression. Never synthesize a member
    // from a collection name or decide the referenced value's type here.
    if (mode === "compiled-aggregate") return { geometryInterface: role.expectedGeometryInterface, entries };
    if (mode !== "single-path" || role.expectedGeometryInterface !== "path") return null;
    entries.push({ entry: span, leaf: span });
  } else {
    if (text[span.end - 1] !== "]") return null;
    const parts = splitDslTopLevelSpans(text, { start: span.start + 1, end: span.end - 1 }, ",");
    if (parts.at(-1)?.start === parts.at(-1)?.end) parts.pop();
    for (const entry of parts) {
      if (entry.start >= entry.end) return null;
      entries.push({ entry, leaf: entry });
    }
  }
  return { geometryInterface: role.expectedGeometryInterface, entries };
};

export const occupiedStructuredSource = (
  statement: ElementStatement, key: string, logical: LogicalStatement, map: LogicalStatementSourceMap
) => {
  const source=constructionArgumentSource(statement,key,logical,map);
  const operand=source&&readStructuredSource(statement,key,logical.logicalText,source.span,"compiled-aggregate");
  return source&&operand&&{...operand,span:source.span,physical:source.physical,keyStart:source.keyStart};
};

export const structuredMemberMarkers = (
  statement: ElementStatement, key: string, text: string, value: DslSpan,
  project: (span: DslSpan) => DslStructuredReferenceMarker["physicalSpan"] | null
) => {
  const operand = structuredReferenceSource(statement, key, text, value);
  if (!operand) return undefined;
  const markers: DslStructuredReferenceMarker[] = [];
  for (const [index, { leaf, field }] of operand.entries.entries()) {
    if (text.slice(leaf.start, leaf.end) !== UNASSIGNED_GEOMETRY_REFERENCE_TOKEN) continue;
    const physicalSpan = project(leaf);
    if (!physicalSpan || physicalSpan.segments.length !== 1) return undefined;
    markers.push({ index, field, geometryInterface: operand.geometryInterface, span: leaf, physicalSpan });
  }
  return markers.length ? markers : undefined;
};

const samePhysical = (a: DslStructuredReferenceMarker["physicalSpan"], b: DslStructuredReferenceMarker["physicalSpan"]) =>
  a.sourceRevision === b.sourceRevision && a.segments.length === 1 && b.segments.length === 1 &&
  a.segments[0]!.from === b.segments[0]!.from && a.segments[0]!.to === b.segments[0]!.to;

/** A graph can contain ordinary arguments alongside array members. Compare
 * the complete structured subset, including siblings outside the caret. */
export const structuredMarkersMatch = (
  statement: ElementStatement, logical: LogicalStatement, map: LogicalStatementSourceMap,
  graph: readonly GraphUnassignedReferenceTarget[] | undefined
) => {
  const expected: { label: string; marker: DslStructuredReferenceMarker }[] = [];
  for(const attr of statement.attrs){
    const list=attr.value.startsWith("["),text=isPrivateTextLabel(statement)&&attr.key==="text";
    if(!list&&!text)continue;
    if(!attr.value.includes(UNASSIGNED_GEOMETRY_REFERENCE_TOKEN)){
      if(attr.structuredReferenceMarkers?.length)return false;
      continue;
    }
    const span={start:attr.valueStart,end:attr.valueEnd};
    if(logical.logicalText.slice(span.start,span.end)!==attr.value)return false;
    const project=(leaf:DslSpan)=>physicalSpanForLogicalRange(map,logical,leaf);
    const markers=text?textLengthReceiverMarkersFor(statement,attr,project):structuredMemberMarkers(statement,attr.key,logical.logicalText,span,project);
    if(text&&!markers&&!attr.structuredReferenceMarkers?.length)continue;
    if(!markers||statement.attrs.filter(item=>item.key===attr.key).length!==1)return false;
    const local = attr.structuredReferenceMarkers;
    if ((!graph && !local) || (local && local.length !== markers.length)) return false;
    for (const [i, marker] of markers.entries()) {
      const range = marker.physicalSpan.segments[0]!;
      if (map.source.slice(range.from, range.to) !== UNASSIGNED_GEOMETRY_REFERENCE_TOKEN) return false;
      const actual = local?.[i];
      if (local && (!actual || actual.index !== marker.index || actual.field !== marker.field ||
          actual.geometryInterface !== marker.geometryInterface || actual.span.start !== marker.span.start ||
          actual.span.end !== marker.span.end || !samePhysical(actual.physicalSpan, marker.physicalSpan))) return false;
      expected.push({ label: attr.key, marker });
    }
  }
  if (!graph) return true;
  // Only ordinary, separately authored whole arguments may accompany these
  // members. A renamed duplicate at the same span is still an extra receipt.
  const members = graph.filter(slot => slot.structuredSlot || !statement.attrs.some(attr => {
    const state=ordinaryConstructionArgumentState(attr.value);
    if(attr.key!==slot.label||state==="occupied")return false;
    const source=constructionArgumentSource(statement,attr.key,logical,map,state);
    return !!source&&source.span.start===slot.logicalSpan.start&&source.span.end===slot.logicalSpan.end&&
      samePhysical(source.physical,slot.physicalSpan);
  }));
  return members.length === expected.length && expected.every(({ label, marker }, i) => {
    const actual = members[i]!;
    const range = marker.physicalSpan.segments[0]!;
    return !actual.phase && !actual.parameterMeasurement && actual.label === label && actual.role === "geometry" && actual.geometryInterface === marker.geometryInterface &&
      actual.structuredSlot?.index === marker.index && actual.structuredSlot.field === marker.field &&
      actual.structuredSlot.name === undefined && actual.logicalSpan.start === marker.span.start &&
      actual.logicalSpan.end === marker.span.end && samePhysical(actual.physicalSpan, marker.physicalSpan) &&
      actual.range.from === range.from && actual.range.to === range.to;
  });
};

/** Exact current authored construction owner, independent of whether its
 * execution is published or withheld for a marker. The same compiler-owned
 * physical argument descriptor is used for both and after graph rebuilding. */
const constructionSourceOwner=(compiled:CompiledDslDocument,target:DslReferencePickTarget,draft=false)=>{
  const anchor = target.sourceAnchor;
  const owner=referencePickSourceOwnerForAnchor(compiled,anchor);
  const statement=owner?.statement;
  const scope=statement&&authoredReferenceSlotOwnerFor(compiled.statements,statement,true);
  if (!(draft?compiled.unassignedReferenceDraft?.compiled.document:compiled.document) || Boolean(compiled.unassignedReferenceDraft)!==draft || statement?.kind !== "element" || !scope ||
      compiled.statementMap?.statementIdByStatementIndex?.get(anchor.statementIndex) !== anchor.statementId ||
      target.copySource || target.numericProperty) return null;
  const logical = compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
  if (!logical || logical.range.from !== anchor.statementRange.from || logical.range.to !== anchor.statementRange.to) return null;
  return {anchor,statement,scope,logical};
};

export const occupiedStructuredPickSource = (compiled: CompiledDslDocument, target: DslReferencePickTarget) => {
  const owner=constructionSourceOwner(compiled,target);
  if(!owner||target.role!=="geometry")return null;
  const {anchor,statement,scope,logical}=owner;
  const matches = statement.attrs.flatMap(attr => {
    const source = occupiedStructuredSource(statement, attr.key, logical, compiled.spans.sourceMap);
    if (!source || source.geometryInterface !== target.expectedGeometryInterface) return [];
    const matchesRange = (segments: readonly { from:number;to:number }[]) =>
      segments[0]?.from === target.range.from && segments.at(-1)?.to === target.range.to;
    if (target.multiplicity === "multiple" && !source.entries.some(entry=>entry.field) && matchesRange(source.physical.segments))
      return [{ label:attr.key, ordinal:undefined as number|undefined }];
    if (target.multiplicity !== "single") return [];
    return source.entries.flatMap((entry,ordinal) => {
      const physical = entry.field === "point" && physicalSpanForLogicalRange(compiled.spans.sourceMap,logical,entry.leaf);
      return physical && physical.segments.length === 1 && matchesRange(physical.segments) ? [{label:attr.key,ordinal}] : [];
    });
  });
  return matches.length === 1 ? { ...matches[0]!, statementId:anchor.statementId, type:statement.type, scope, scopeId:anchor.scopeId,
    geometryInterface:target.expectedGeometryInterface } : null;
};

/** Cardinality belongs to the typed construction input, not to the
 * number of distinct Canvas hits. Only whole-list occurrence editing uses
 * this conservative authored minimum. Dynamic flags are not evaluated here. */
export const orderedConstructionReferenceSelectionCount = (
  compiled:CompiledDslDocument,target:DslReferencePickTarget
): {min:number;max?:number} => {
  const baseline=target.selectionCount??{min:1};
  if(target.multiplicity!=="multiple"||target.syntax==="transformationTarget")return baseline;
  const statement=compiled.statements[target.sourceAnchor.statementIndex];
  const pure=occupiedPureConstructionPickSource(compiled,target);
  const drawable=occupiedStructuredPickSource(compiled,target);
  if(!statement)return baseline;
  const pureOwner=pure&&statement.kind==="typedDeclaration"?pureConstructionReferenceSourceFor(compiled,target.sourceAnchor.statementIndex):null;
  const spec=statement.kind==="element"&&drawable
    ?constructionFor(statement.category,statement.construction):pureOwner?.spec;
  const argument=spec?.args.find(arg=>arg.arg===(pure?.label??drawable?.label));
  const minimum=argument?.orderedListMinimum;
  if(!minimum)return baseline;
  const flag=minimum.unlessFalse?.argument;
  const source=flag&&(statement.kind==="element"
    ?statement.attrs.find(attr=>attr.key===flag)?.value.trim()
    :pureOwner?.argumentValues.get(flag));
  // Missing flag uses the construction default (open). A nonliteral
  // expression may be true for any Module occurrence; preserve the stronger
  // minimum without triggering a second evaluation. Grouped false is exact.
  let ast=source?parseScalarExpression(source,{start:0,end:source.length}).ast:null;
  while(ast?.kind==="group")ast=ast.expression;
  const mayBeTrue=!!source&&!(ast?.kind==="booleanLiteral"&&ast.value===false);
  return {...baseline,min:Math.max(baseline.min,mayBeTrue?minimum.unlessFalse!.minimum:minimum.open)};
};

const staticOrdinaryConstructionOwner=(compiled:CompiledDslDocument,target:DslReferencePickTarget,draft:boolean)=>{
  const owner=constructionSourceOwner(compiled,target,draft);
  if(!owner||!isGeometryDeclarationCategory(owner.statement.category))return null;
  return owner;
};

/** A graph-owned ordinary argument has the same physical slot whether
 * occupied or a marker. Classify an exact authored slot before checking the
 * marker census, so a mismatched receipt cannot fall back to compiler-only
 * editing. This static proof covers a single withheld construction. */
export const ordinaryConstructionDraftOwnerAt=(compiled:CompiledDslDocument,target:DslReferencePickTarget)=>{
  const owner=staticOrdinaryConstructionOwner(compiled,target,true);
  if(!owner||!compiled.graphUnassignedReferenceTargets?.size)return null;
  // Several independent withheld constructions share the same transaction
  // and exact remaining marker roster. Mixed measurement/stage/generated
  // obligations still have their distinct runtime closure proofs.
  if([...compiled.graphUnassignedReferenceTargets].some(([index,markers])=>{
    if(markers.length&&markers.every(marker=>numericVacancyMarkerMatches(compiled,index,marker)))return false;
    const statement=compiled.statements[index];
    return statement?.kind!=="element"||statement.exported||statement.extractPart||
      !isGeometryDeclarationCategory(statement.category)||!markers.length||markers.some(slot=>slot.phase||slot.parameterMeasurement||
        slot.structuredSlot?.field!==undefined&&slot.structuredSlot.field!=="point"&&!(isPrivateTextLabel(statement)&&slot.structuredSlot.field==="lengthReceiver"));
  }))return null;
  const slots=compiled.graphUnassignedReferenceTargets.get(owner.anchor.statementIndex);
  // Only direct construction arguments and their array/point members use
  // this execution proof. A composite expression marker has a separate
  // receiver publication contract until that contract is migrated.
  if(!slots?.length||slots.some(slot=>slot.phase||slot.parameterMeasurement||
     slot.structuredSlot?.field!==undefined&&slot.structuredSlot.field!=="point"&&!(isPrivateTextLabel(owner.statement)&&slot.structuredSlot.field==="lengthReceiver")))return null;
  const {statement,logical}=owner;
  const candidates=statement.attrs.filter(attr=>{
    const schema=directConstructionGeometryArgument(statement,attr.key);
    const state=ordinaryConstructionArgumentState(attr.value);
    const source=constructionArgumentSource(statement,attr.key,logical,compiled.spans.sourceMap,state);
    const range=source?.physical.segments[0];
    return schema&&schema.role.multiplicity===target.multiplicity&&schema.role.role===target.role&&
      schema.role.expectedGeometryInterface===target.expectedGeometryInterface&&source?.physical.segments.length===1&&
      range?.from===target.range.from&&range.to===target.range.to;
  });
  return candidates.length===1?{...owner,argument:candidates[0]!}:null;
};

export const ordinaryConstructionDraftSource=(compiled:CompiledDslDocument,target:DslReferencePickTarget)=>{
  const owner=ordinaryConstructionDraftOwnerAt(compiled,target);
  if(!owner)return null;
  const {anchor,statement,scope,logical}=owner;
  const graph=compiled.graphUnassignedReferenceTargets;
  const slots=graph?.get(anchor.statementIndex);
  if(!slots?.length||!structuredMarkersMatch(statement,logical,compiled.spans.sourceMap,slots))return null;
  const numericSlots=slots.filter(slot=>slot.numericVacancy);
  if(numericSlots.some(slot=>!numericVacancyMarkerMatches(compiled,anchor.statementIndex,slot)))return null;
  const ordinarySlots=slots.filter(slot=>!slot.structuredSlot&&!slot.numericVacancy);
  const markers=statement.attrs.filter(attr=>ordinaryConstructionArgumentState(attr.value)!=="occupied"&&
    !numericSlots.some(slot=>slot.label===attr.key));
  if(markers.length!==ordinarySlots.length)return null;
  const checked=markers.map(attr=>{
    const schema=directConstructionGeometryArgument(statement,attr.key);
    const source=constructionArgumentSource(statement,attr.key,logical,compiled.spans.sourceMap,ordinaryConstructionArgumentState(attr.value));
    const slot=ordinarySlots.find(item=>item.label===attr.key);
    const physical=source?.physical;
    const range=physical?.segments[0];
    if(!schema||!source||!range||!physical||physical.segments.length!==1||
       !slot||slot.structuredSlot||slot.phase||slot.parameterMeasurement||slot.role!==schema.role.role||
       slot.geometryInterface!==schema.role.expectedGeometryInterface||(slot.multiplicity??"single")!==schema.role.multiplicity||
       slot.logicalSpan.start!==source.span.start||slot.logicalSpan.end!==source.span.end||
       !samePhysical(slot.physicalSpan,physical)||slot.range.from!==range.from||slot.range.to!==range.to)return null;
    return {label:attr.key,range,role:schema.role.role,geometryInterface:schema.role.expectedGeometryInterface};
  });
  if(checked.some(item=>!item))return null;
  const state=ordinaryConstructionArgumentState(owner.argument.value);
  const matches=checked.filter(item=>item?.label===owner.argument.key&&item.range.from===target.range.from&&item.range.to===target.range.to&&
    item.role===target.role&&item.geometryInterface===target.expectedGeometryInterface);
  if(state!=="occupied"&&matches.length!==1||state==="occupied"&&matches.length)return null;
  return {label:owner.argument.key,state,range:target.range,role:target.role,geometryInterface:target.expectedGeometryInterface,
    statementId:anchor.statementId,type:statement.type,scope,scopeId:anchor.scopeId};
};

export const ordinaryConstructionDraftReplacementMatches=(before:CompiledDslDocument,after:CompiledDslDocument,
  target:DslReferencePickTarget,replacement:string)=>{
  const proof=ordinaryConstructionDraftSource(before,target);
  const index=proof&&after.statementMap?.statementIndexByStatementId?.get(proof.statementId);
  const old=before.statements[target.sourceAnchor.statementIndex];
  const next=typeof index==="number"?after.statements[index]:undefined;
  if(!proof||old?.kind!=="element"||next?.kind!=="element"||old.type!==next.type||
      old.name!==next.name||old.construction!==next.construction||old.attrs.length!==next.attrs.length)return false;
  return old.attrs.every((attr,i)=>next.attrs[i]?.key===attr.key&&next.attrs[i]?.value===(attr.key===proof.label?replacement:attr.value));
};

/** Completed numeric-property selection is one exact scalar source leaf
 * owned by its checked construction parameter or Text template segment.
 * The same property picker can change the selector; neither spelling nor
 * expected geometry interface is the identity of that source location. */
export const occupiedNumericConstructionSource=(compiled:CompiledDslDocument,target:DslReferencePickTarget)=>{
  if(!compiled.document||compiled.unassignedReferenceDraft||target.multiplicity!=="single"||
     (target.role==="numericPropertyBase"&&!target.numericProperty))return null;
  const anchor=target.sourceAnchor,owner=referencePickSourceOwnerForAnchor(compiled,anchor),statement=owner?.statement;
  const scope=statement&&authoredReferenceSlotOwnerFor(compiled.statements,statement);
  if(!statement||!scope)return null;
  if(statement.kind!=="typedDeclaration"&&statement.kind!=="extract"&&(statement.kind!=="element"||!statement.type||statement.extractPart||!isGeometryDeclarationCategory(statement.category)))return null;
  if(statement.kind==="typedDeclaration"&&(statement.valueType?.kind!=="number"||statement.directModuleExportConst))return null;
  const logical=compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
  if(!logical)return null;
  const normalizedSource=compiled.spans.sourceMap.source,sourceRevision=compiled.spans.sourceMap.sourceRevision;
  const current=queryDslReferencePickTarget({source:{normalizedSource,sourceRevision},position:target.range.from,semantic:{compiled,sourceRevision}});
  if(!current||current.role!==target.role||current.sourceAnchor.statementId!==anchor.statementId||
     current.range.from!==target.range.from||current.range.to!==target.range.to)return null;
  const sites=numericReferenceSourceSitesInStatement(statement).filter(site=>{
    const physical=physicalSpanForLogicalRange(compiled.spans.sourceMap,logical,site.span);
    return physical?.segments.some(segment=>target.range.from>=segment.from&&target.range.to<=segment.to)&&
      logical.logicalText.slice(site.span.start,site.span.end)===site.expression;
  });
  const site=sites.length===1?sites[0]:undefined;
  if(!site)return null;
  // A scalar expression may contain a measurement as a proper subtree.
  // Its exact parsed operand (call + ordinal), not the surrounding line or
  // a name search, owns the geometry Pick. Dynamic short-circuit branches
  // remain separate until their runtime control is proved.
  let operandIdentity:{callOrdinal:number;operandOrdinal:number;geometryInterface:DslReferencePickTarget["expectedGeometryInterface"]}|undefined;
  if(target.role!=="numericPropertyBase"){
    const calls=geometryMeasurementSourcesInStatement(compiled.spans,statement);
    const matches=calls.flatMap((call,callOrdinal)=>call.dynamic?[]:call.slots.filter(slot=>
      slot.role===target.role&&slot.geometryInterface===target.expectedGeometryInterface&&slot.range.from===target.range.from&&slot.range.to===target.range.to)
      .map(slot=>({callOrdinal,operandOrdinal:slot.ordinal,geometryInterface:slot.geometryInterface})));
    if(matches.length!==1)return null;
    operandIdentity=matches[0];
  }
  if(statement.kind==="typedDeclaration")return site.kind==="binding"?{slotKind:"numericBinding" as const,statementId:anchor.statementId,type:null,scope,scopeId:anchor.scopeId,label:"initializer",ordinal:undefined,...(operandIdentity?{operandIdentity}:{})}:null;
  if(site.kind==="binding")return null;
  if(statement.kind==="extract"){
    const ids=compiled.statementMap?.statementIdByStatementIndex;
    return site.kind==="parameter"&&ids&&generatedMemberCensus(compiled.statements,ids,anchor.statementIndex)?
      {slotKind:"numericGenerated" as const,statementId:anchor.statementId,type:null,scope,scopeId:anchor.scopeId,label:site.label,ordinal:undefined,parameterKey:site.parameterKey}:null;
  }
  return {slotKind:"numericProperty" as const,statementId:anchor.statementId,type:statement.type,scope,scopeId:anchor.scopeId,
    label:site.label,ordinal:site.kind==="textTemplate"?site.ordinal:undefined,
    parameterKey:site.kind==="parameter"?site.parameterKey:undefined,...(operandIdentity?{operandIdentity}:{})};
};

/** Ordinary construction parameters use the very same physical
 * argument owner and the registry's typed role as empty markers. The
 * static authored file, Example and Module slots use the same occurrence
 * owner as structured arguments. Dynamic control and transformation recipes are admitted only when
 * the common execution receipt proves the actual affected stage closure. */
export const occupiedConstructionPickSource=(compiled:CompiledDslDocument,target:DslReferencePickTarget)=>{
  const pure=occupiedPureConstructionPickSource(compiled,target);if(pure)return pure;
  const header=completedStageHeaderSourceForTarget(compiled,target);
  if(header){
    const scope=authoredReferenceSlotOwnerFor(compiled.statements,header.source.statement);
    if(scope)return {slotKind:"stageHeader" as const,statementId:header.source.statementId,type:null,scope,scopeId:target.sourceAnchor.scopeId,
      label:"target",ordinal:header.ordinal,geometryInterface:target.expectedGeometryInterface};
  }
  const numeric=occupiedNumericConstructionSource(compiled,target);if(numeric)return numeric;
  const generated=completedGeneratedReferenceSourceAt(compiled,target);
  if(generated)return {slotKind:"generated" as const,statementId:generated.statementId,type:null,scope:generated.scope,scopeId:target.sourceAnchor.scopeId,
    geometryInterface:target.expectedGeometryInterface,label:generated.slot.label,ordinal:generated.slot.structuredSlot?.index,field:generated.slot.structuredSlot?.field};
  const structured=occupiedStructuredPickSource(compiled,target);
  if(structured)return {...structured,slotKind:"structured" as const};
  const owner=staticOrdinaryConstructionOwner(compiled,target,false);
  if(!owner)return null;
  const {anchor,statement,scope,logical}=owner;
  const matches=statement.attrs.flatMap(attr=>{
    const schema=geometryReferenceRoleForConstructionArgument(statement,attr.key);
    if(!schema||schema.argument.special||
       schema.role.multiplicity!=="single"||target.multiplicity!=="single"||schema.role.role!==target.role||
       schema.role.expectedGeometryInterface!==target.expectedGeometryInterface)return [];
    const source=constructionArgumentSource(statement,attr.key,logical,compiled.spans.sourceMap);
    if(!source||source.physical.segments.length!==1||
       source.physical.segments[0]?.from!==target.range.from||source.physical.segments[0]?.to!==target.range.to)return [];
    if(schema.role.optional){
      const parameter=schema.argument.parameterKey??attr.key;
      const receivers=compiled.document?.elements.filter(element=>{
        const sourceOwner=compiled.statementMap&&sourceOwnerForRuntimeElementId({...compiled,statementMap:compiled.statementMap},element.id);
        return sourceOwner?.sourceStatementId===anchor.statementId&&
          (scope.kind==="module"?sourceOwner.kind==="moduleBody"&&sourceOwner.sourceDocumentId===compiled.moduleRuntimeContext?.rootDocumentId:
            sourceOwner.kind==="ordinary");
      })??[];
      if(!receivers.length||receivers.some(element=>!getPointAnchor(element,parameter)))return [];
    }
    return [{label:attr.key,parameterKey:schema.argument.parameterKey??attr.key,ordinal:undefined as number|undefined}];
  });
  return matches.length===1?{...matches[0]!,slotKind:"ordinary" as const,statementId:anchor.statementId,type:statement.type,
    scope,scopeId:anchor.scopeId,geometryInterface:target.expectedGeometryInterface}:null;
};

/** Exact semantic input site for a completed ordinary geometry consumer.
 * The source range, parameter and declared value identity must agree
 * independently of the runtime input lowering and Canvas seed spelling. */
export const occupiedImmutableGeometryReferenceSource=(compiled:CompiledDslDocument,target:DslReferencePickTarget,memberOrdinal?:number)=>{
  const draft=pureConstructionDraftSourceAt(compiled,target);
  const slot=occupiedConstructionPickSource(compiled,target)??(draft?.state==="occupied"?
    {...draft,slotKind:"pureDraft" as const,parameterKey:draft.ordinal===undefined?draft.label:
      `${draft.label}:${draft.ordinal}${draft.structure==="knot"?":point":""}`}:null);
  const semantic=compiled.moduleSemanticAnalysis??compiled.sourceSemanticAnalysis;
  const statement=compiled.statements[target.sourceAnchor.statementIndex];
  const logical=statement&&compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
  if((slot?.slotKind!=="ordinary"&&slot?.slotKind!=="pure"&&slot?.slotKind!=="pureDraft")||!semantic||!logical)return null;
  let range=target.range;
  let memberKey=slot.parameterKey;
  if(memberOrdinal!==undefined){
    if(slot.slotKind!=="pure"||slot.structure!=="list"||target.multiplicity!=="multiple")return null;
    const leaf=pureConstructionSlotForTarget(compiled,target)?.members?.[memberOrdinal];
    const physical=leaf&&physicalSpanForLogicalRange(compiled.spans.sourceMap,logical,leaf);
    if(physical?.segments.length!==1)return null;
    range=physical.segments[0]!;
    memberKey+=`:${memberOrdinal}`;
  }else if(target.multiplicity!=="single")return null;
  const definitionIndex=slot.scope.kind==="module"?slot.scope.definitionIndex:undefined;
  const definitions=semantic.definitions.filter(definition=>definition.statementIndex===definitionIndex);
  const definition=definitions.length===1?definitions[0]:undefined;
  const bodies=definition?.bodyStatements.filter(body=>body.statementId===slot.statementId&&body.statementIndex===target.sourceAnchor.statementIndex);
  if(slot.scope.kind==="module"&&bodies?.length!==1)return null;
  const sites=slot.scope.kind==="module"?bodies?.[0]?.geometryReferences:semantic.rootGeometryReferencesByStatementId.get(slot.statementId);
  // The semantic body index prefixes constructor argument keys; root
  // sites use the bare key. Both identify the same authored role.
  const parameterKey=(slot.slotKind==="pure"||slot.slotKind==="pureDraft")&&slot.scope.kind==="module"?`construction:${memberKey}`:memberKey;
  const hits=sites?.filter(site=>{
    if(site.runtimeOnly||site.parameterKey!==parameterKey||site.reference.resolution!=="resolved"||
      site.reference.target?.kind!=="geometryValue")return false;
    const physical=physicalSpanForLogicalRange(compiled.spans.sourceMap,logical,site.span);
    return physical?.segments.length===1&&physical.segments[0]?.from===range.from&&physical.segments[0]?.to===range.to;
  })??[];
  const reference=hits.length===1?hits[0]?.reference.target:undefined;
  if(reference?.kind!=="geometryValue"||reference.identity&&reference.identity.documentId!==semantic.documentId)return null;
  const value=semantic.geometryValuesByStatementIndex.get(reference.statementIndex);
  if(!value||value.statementId!==reference.statementId||value.declaredInterfaceType!==reference.declaredInterfaceType||
    (value.ownerModuleDefinitionStatementId!==null&&(slot.scope.kind!=="module"||value.ownerModuleDefinitionStatementId!==definition?.statementId)))return null;
  return {slot,reference,value};
};

/** A complete named collection is not a single drawable seed. Resolve
 * the existing lexical binding and declared array type, rather than
 * mistaking its spelling for a point/path in the candidate catalog. */
export const occupiedStructuredPickCollectionSeed = (compiled:CompiledDslDocument,target:DslReferencePickTarget) => {
  const pure=occupiedPureConstructionPickSource(compiled,target);
  const slot=occupiedStructuredPickSource(compiled,target)??(pure?.structure==="list"&&target.multiplicity==="multiple"?pure:null);
  const namespace=compiled.sourceLexicalNamespace;
  const statement=compiled.statements[target.sourceAnchor.statementIndex];
  if(!slot||slot.ordinal!==undefined||!namespace||!statement)return false;
  // Collection bindings own a typed list, not a drawable. For immutable
  // constructors the exact value range and the subsequent native owner
  // publication are already independently checked by the same graph path.
  const text=statement.kind==="element"?statement.attrs.find(item=>item.key===slot.label)?.value:
    pure&&statement.kind==="typedDeclaration"?compiled.spans.sourceMap.source.slice(target.range.from,target.range.to):undefined;
  const parsed=text&&parseDslSourceReference(text);
  if(!parsed||parsed.kind!=="valid"||parsed.reference.property!==null||parsed.reference.occurrenceIndex!==null)return false;
  const lookup=resolveSourceLexicalPath(namespace,target.sourceAnchor.statementIndex,parsed.reference.path);
  const collection=lookup.kind==="resolved"&&namespace.geometryArraySemanticAnalysis?.valuesByStatementId.get(lookup.declaration.statementId);
  return !!collection&&!!collection.value&&isModuleGeometryInterfaceAssignable(collection.type.elementType,slot.geometryInterface);
};

/** Match a rebuilt member by authored statement identity, never by the
 * receiver name. A replacement must occupy that one leaf in its entirety. */
export const structuredReplacementMatches = (
  before: CompiledDslDocument, after: CompiledDslDocument,
  target: DslReferencePickTarget, replacement: string
) => {
  const { statementId, statementIndex } = target.sourceAnchor;
  const slot = before.graphUnassignedReferenceTargets?.get(statementIndex)?.find(item =>
    item.range.from === target.range.from && item.range.to === target.range.to);
  const ordinal = slot?.structuredSlot?.index;
  const old = before.statements[statementIndex];
  const index = after.statementMap?.statementIndexByStatementId?.get(statementId);
  if (index === undefined) return false;
  const next = after.statements[index];
  if (!slot || ordinal === undefined || old?.kind !== "element" || next?.kind !== "element" ||
      old.type !== next.type || old.name !== next.name || old.construction !== next.construction ||
      after.statementMap?.statementIdByStatementIndex?.get(index) !== statementId) return false;
  if(slot.structuredSlot?.field==="lengthReceiver"){
    const source=constructionSourceOwner(before,target,true);
    if(!source||!isPrivateTextLabel(old)||!structuredMarkersMatch(old,source.logical,before.spans.sourceMap,before.graphUnassignedReferenceTargets?.get(statementIndex)))return false;
    const attr=old.attrs.find(item=>item.key===slot.label);
    if(!attr||slot.label!=="text"||old.attrs.length!==next.attrs.length)return false;
    const start=slot.logicalSpan.start-attr.valueStart,end=slot.logicalSpan.end-attr.valueStart;
    if(attr.value.slice(start,end)!==UNASSIGNED_GEOMETRY_REFERENCE_TOKEN)return false;
    return old.attrs.every((item,i)=>next.attrs[i]?.key===item.key&&next.attrs[i]?.value===(item===attr?attr.value.slice(0,start)+replacement+attr.value.slice(end):item.value));
  }
  const members = (owner: ElementStatement) => {
    const attrs = owner.attrs.filter(attr => attr.key === slot.label);
    const text = attrs[0]?.value;
    if (attrs.length !== 1 || !text) return null;
    const source = structuredReferenceSource(owner, slot.label, text, { start: 0, end: text.length });
    if (source?.geometryInterface !== target.expectedGeometryInterface) return null;
    return source.entries.map(({ leaf, field }) => ({ field, value: text.slice(leaf.start, leaf.end) }));
  };
  const left = members(old), right = members(next);
  return !!left && !!right && left.length === right.length &&
    left[ordinal]?.value === UNASSIGNED_GEOMETRY_REFERENCE_TOKEN && left[ordinal]?.field === slot.structuredSlot?.field &&
    left.every(({ field, value }, i) => right[i]?.field === field && right[i]?.value === (i === ordinal ? replacement : value));
};
