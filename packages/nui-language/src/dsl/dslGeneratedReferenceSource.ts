import type { CompiledDslDocument } from "./dslDocument";
import type { MultiDocumentSourceArtifact } from "../document/multiDocumentImportGraph";
import { exactAuthoredValueSpan, type DiagnosticSpanContext } from "./dslDiagnosticSpan";
import { extractDeclarationArgumentsFor } from "./dslExtractDeclarationSchema";
import { geometryReferenceRoleForValueType, type DslGeometryReferenceRole } from "./dslGeometryReferenceRole";
import type { DslDiagnostic, DslSpan, DslStatement, ParseDslResult } from "./dslTypes";
import type { DslPhysicalSpan } from "./logicalStatementSourceMap";
import type { ModuleGeometryConstructionSemantic, ModuleGeometryReferenceSemantic } from "./moduleSemanticTypes";
import type { GraphUnassignedReferenceTarget } from "./moduleUnassignedReference";
import { authoredReferenceSlotOwnerFor, referencePickSourceOwnerForAnchor, type ReferencePickCurrentSourceAnchor } from "./sourceOwnership";

type GeneratedHead = Extract<DslStatement, { kind: "extract" }>;
type PartIdentity = { index: number; name: string; field: "source" | "left" | "right" };
export type GeneratedReferenceSourceSlot = Omit<GraphUnassignedReferenceTarget, "structuredSlot"> & {
  structuredSlot?: PartIdentity;
  source: string;
  state: "empty" | "hole" | "occupied";
  activationSpan: DslSpan;
  copySource?: true;
  /** Copy parts accept an actual point or path. The existing Pick wire
   * spelling is path + copySource, not a hint to fix the output member type. */
  interfaces: readonly ("point" | "path")[];
};

type GeneratedReferenceRoleDescriptor = {
  label: string;
  field?: PartIdentity["field"];
  role: DslGeometryReferenceRole;
  interfaces: readonly ("point" | "path")[];
  copySource?: true;
};

/** Declaration registry and the discriminated parser part schema are the
 * sole type authority for these head leaves, independent of current values. */
export const generatedReferenceRoleDescriptorsFor = (declaration: GeneratedHead["declaration"]): GeneratedReferenceRoleDescriptor[] =>
  extractDeclarationArgumentsFor(declaration).flatMap((argument): GeneratedReferenceRoleDescriptor[] => {
    const type = "geometryReference" in argument ? argument.geometryReference :
      "type" in argument && argument.type === "point" ? argument.type : undefined;
    if (type) {
      const role = geometryReferenceRoleForValueType({ kind: type });
      return role ? [{ label: argument.name, role: { ...role, optional: argument.optional }, interfaces: [type] }] : [];
    }
    if (!("geometryPartFields" in argument)) return [];
    if (argument.geometryPartFields === "source") {
      const role = geometryReferenceRoleForValueType({ kind: "path" })!;
      return [{ label: argument.name, field: "source", role, interfaces: ["point", "path"], copySource: true }];
    }
    const role = geometryReferenceRoleForValueType({ kind: "point" })!;
    return (["left", "right"] as const).map(field => ({ label: argument.name, field, role, interfaces: ["point"] }));
  });

/** Project actual declared head inputs and parser-owned structured leaves.
 * Recognition is independent of draft/complete admission and member runtime
 * proof. Each part belongs to the head (not a generated element's fake range). */
export const generatedReferenceSlotsInHead = (
  spans: DiagnosticSpanContext, head: GeneratedHead
): GeneratedReferenceSourceSlot[] => {
  const descriptors = generatedReferenceRoleDescriptorsFor(head.declaration);
  const slots: GeneratedReferenceSourceSlot[] = [];
  const collect = (label: string, source: string, logicalSpan: DslSpan, parsedPhysical: DslPhysicalSpan | null | undefined,
    descriptor: GeneratedReferenceRoleDescriptor, activationSpan = logicalSpan, part?: PartIdentity) => {
    const proof = exactAuthoredValueSpan(spans, head, logicalSpan, source, parsedPhysical ?? null);
    if (!proof) return;
    slots.push({ ...proof, label, source, activationSpan,
      state: source === "" ? "empty" : source === "<?>" ? "hole" : "occupied",
      geometryInterface: descriptor.role.expectedGeometryInterface, role: descriptor.role.role, ...(part ? { structuredSlot: part } : {}),
      ...(descriptor.copySource ? { copySource: descriptor.copySource } : {}), interfaces: descriptor.interfaces });
  };
  for (const descriptor of descriptors.filter(descriptor => !descriptor.field)) {
    const matches = head.attrs.filter(attr => attr.key === descriptor.label);
    const attr = matches.length === 1 ? matches[0] : undefined;
    if (!attr) continue;
    const span = { start: attr.valueStart, end: attr.valueEnd };
    collect(attr.key, attr.value, span, attr.physicalSpan, descriptor,
      attr.key === "source" ? { start: attr.keyStart, end: span.end } : span);
  }
  for (const [index, part] of head.parts.entries()) {
    const source = descriptors.find(descriptor => descriptor.field === "source");
    const left = descriptors.find(descriptor => descriptor.field === "left");
    const right = descriptors.find(descriptor => descriptor.field === "right");
    if (part.kind === "source" && source) {
      collect(source.label, part.source, part.sourceSpan, part.sourcePhysicalSpan, source,
        { start: part.colonSpan.end, end: part.sourceSpan.end }, { index, name: part.name, field: "source" });
    } else if (part.kind === "interval" && left && right) {
      collect(left.label, part.left, part.leftSpan, part.leftPhysicalSpan, left,
        { start: part.colonSpan.end, end: part.leftSpan.end }, { index, name: part.name, field: "left" });
      collect(right.label, part.right, part.rightSpan, part.rightPhysicalSpan, right,
        part.rightSpan, { index, name: part.name, field: "right" });
    }
  }
  return slots;
};

/** Resolve exact local/current protocol owner. The source statement ID stays
 * compiler-local; protocol ranges do not import a foreign ID. */
export const generatedReferenceSourceForAnchor = (compiled: CompiledDslDocument, anchor: ReferencePickCurrentSourceAnchor) => {
  const owner = referencePickSourceOwnerForAnchor(compiled, anchor);
  if (owner?.statement.kind !== "extract") return null;
  return { head: owner.statement, statementId: owner.statementId,
    slots: generatedReferenceSlotsInHead(compiled.spans, owner.statement) };
};

/** A closed Extract's empty right interval boundary is the same typed
 * authoring vacancy as an explicit marker, but its physical span is zero-width.
 * Empty copy operands, left boundaries and argument slots retain their policy. */
export const isEmptyExtractRightSlot = (slot: GeneratedReferenceSourceSlot) =>
  slot.state === "empty" && slot.structuredSlot?.field === "right" &&
  slot.logicalSpan.start === slot.logicalSpan.end && slot.range.from === slot.range.to &&
  slot.physicalSpan.segments.length === 0;

export const isGeneratedDraftVacancy = (slot: GeneratedReferenceSourceSlot) =>
  slot.state === "hole" || isEmptyExtractRightSlot(slot);

export const sameGeneratedMarkerSource = (slot: GeneratedReferenceSourceSlot, marker: GraphUnassignedReferenceTarget) =>
  isGeneratedDraftVacancy(slot) && slot.label === marker.label && slot.role === marker.role &&
  slot.geometryInterface === marker.geometryInterface &&
  slot.structuredSlot?.index === marker.structuredSlot?.index && slot.structuredSlot?.name === marker.structuredSlot?.name &&
  slot.structuredSlot?.field === marker.structuredSlot?.field &&
  slot.logicalSpan.start === marker.logicalSpan.start && slot.logicalSpan.end === marker.logicalSpan.end &&
  slot.range.from === marker.range.from && slot.range.to === marker.range.to &&
  marker.physicalSpan.sourceRevision === slot.physicalSpan.sourceRevision &&
  (isEmptyExtractRightSlot(slot) ? marker.physicalSpan.segments.length === 0 :
    marker.physicalSpan.segments.length === 1 && marker.physicalSpan.segments[0]?.from === slot.range.from &&
    marker.physicalSpan.segments[0]?.to === slot.range.to);

export const generatedMarkerSetMatches = (leaves: readonly GeneratedReferenceSourceSlot[], markers: readonly GraphUnassignedReferenceTarget[]) => {
  const holes = leaves.filter(isGeneratedDraftVacancy);
  return holes.length === markers.length && holes.every(leaf =>
    markers.filter(marker => sameGeneratedMarkerSource(leaf, marker)).length === 1);
};

/** Admit only one parser-reported blank Extract right boundary in the current document.
 * Its excluded generated member, not the entire head, owns the execution omission. */
export const emptyExtractRightDiagnosticSourceFor = (authored: ParseDslResult, diagnostic: DslDiagnostic) => {
  if (diagnostic.code !== "extract-point-boundary-required" || diagnostic.severity !== "error" ||
      diagnostic.column !== 1 || diagnostic.physicalSpan?.sourceRevision !== authored.sourceRevision ||
      diagnostic.physicalSpan.segments.length !== 0 ||
      authored.diagnostics.filter(row=>row.code===diagnostic.code&&
        row.physicalSpan?.sourceRevision===authored.sourceRevision&&row.physicalSpan.segments.length===0).length!==1) return null;
  const matches = authored.statements.flatMap((head, headIndex) => {
    if (head.kind !== "extract" || head.declaration !== "extract" || head.line !== diagnostic.line ||
        head.sourceRevision !== authored.sourceRevision ||
        diagnostic.statementIndex !== undefined && diagnostic.statementIndex !== headIndex ||
        !authoredReferenceSlotOwnerFor(authored.statements, head)) return [];
    const slots = generatedReferenceSlotsInHead(authored, head).filter(isEmptyExtractRightSlot);
    return slots.flatMap(slot => {
      const members = authored.statements.flatMap((member, memberIndex) =>
        member.kind === "element" && member.extractPart?.declarationIndex === headIndex &&
        member.extractPart.partIndex === slot.structuredSlot?.index && member.name === slot.structuredSlot.name
          ? [memberIndex] : []);
      return members.length === 1 ? [{ headIndex, memberIndex: members[0]!, slot }] : [];
    });
  });
  return matches.length === 1 ? matches[0]! : null;
};

/** Member publication identity is derived from the same parsed head and
 * generated member sequence; no runtime ID is synthesized here. All parts
 * must have one distinct real pre-projection source ID, ordinal and name. */
type GeneratedMemberCensusInventory = {
  indicesByHead:ReadonlyMap<number,readonly number[]>;
  statementIdCounts:ReadonlyMap<string,number>;
};
const prepareGeneratedMemberCensus=(statements:readonly DslStatement[],statementIds:ReadonlyMap<number,string>):GeneratedMemberCensusInventory=>{
  const indicesByHead=new Map<number,number[]>();
  for(const [index,statement] of statements.entries()){
    if(statement.kind!=="element"||!statement.extractPart)continue;
    const head=statement.extractPart.declarationIndex,indices=indicesByHead.get(head);
    if(indices)indices.push(index);else indicesByHead.set(head,[index]);
  }
  const statementIdCounts=new Map<string,number>();
  for(const id of statementIds.values())statementIdCounts.set(id,(statementIdCounts.get(id)??0)+1);
  return {indicesByHead,statementIdCounts};
};
const generatedMemberCensusFromInventory = (
  statements: readonly DslStatement[], statementIds: ReadonlyMap<number, string>, headIndex: number,
  indices:Iterable<number>, proveUnique:(owners:ReadonlyMap<string,number>)=>boolean
) => {
  const head = statements[headIndex];
  const id = statementIds.get(headIndex);
  if (head?.kind !== "extract" || !id || !head.parts.length || new Set(head.parts.map(part => part.name)).size !== head.parts.length) return null;
  const members = new Map<number, { id: string; name: string; index: number }>();
  const usedIds = new Map([[id,headIndex]]);
  for (const index of indices) {
    const statement=statements[index];
    if(statement?.kind!=="element"||statement.extractPart?.declarationIndex!==headIndex)return null;
    const { declaration, partIndex } = statement.extractPart;
    const memberId = statementIds.get(index);
    if (declaration !== head.declaration || !memberId || usedIds.has(memberId) || members.has(partIndex) ||
        head.parts[partIndex]?.name !== statement.name || statement.enclosing?.statementIndex !== headIndex ||
        statement.enclosing.branch !== "then" || statement.sourceRevision !== head.sourceRevision ||
        statement.documentRange.from !== head.documentRange.from || statement.documentRange.to !== head.documentRange.to) return null;
    usedIds.set(memberId,index);
    members.set(partIndex, { id: memberId, name: statement.name, index });
  }
  // A distinct part ID cannot be a second occurrence of any unrelated
  // authored statement in this same compiler authority either.
  return members.size === head.parts.length && head.parts.every((part, ordinal) => members.get(ordinal)?.name === part.name) &&
    proveUnique(usedIds) ? { id, members } : null;
};

export const generatedMemberCensus=(statements:readonly DslStatement[],statementIds:ReadonlyMap<number,string>,headIndex:number)=>{
  const indices=function*(){
    for(const [index,statement] of statements.entries())if(statement.kind==="element"&&statement.extractPart?.declarationIndex===headIndex)yield index;
  };
  return generatedMemberCensusFromInventory(statements,statementIds,headIndex,indices(),usedIds=>{
    const counts=new Map<string,number>();
    for(const id of statementIds.values())if(usedIds.has(id))counts.set(id,(counts.get(id)??0)+1);
    return [...usedIds.keys()].every(candidate => counts.get(candidate) === 1);
  });
};

/** Reuse the exact same census for many heads in one immutable Source view. */
export const createGeneratedMemberCensusLookup=(statements:readonly DslStatement[],statementIds:ReadonlyMap<number,string>)=>{
  const inventory=prepareGeneratedMemberCensus(statements,statementIds);
  return (headIndex:number)=>generatedMemberCensusFromInventory(statements,statementIds,headIndex,inventory.indicesByHead.get(headIndex)??[],owners=>[...owners.keys()].every(id=>inventory.statementIdCounts.get(id)===1));
};

/** The live graph compiler retains its exact parser-owned statement array.
 * One logical statement is the complete ordered head/member roster; the
 * compiler's inverse deliberately omits duplicate IDs anywhere in the document.
 * Reuse the census without enumerating unrelated source statements or IDs. */
export const generatedMemberCensusForCanonicalWindow=(compiled:CompiledDslDocument,artifact:MultiDocumentSourceArtifact,
    start:number,end:number,spendWork:(units:number)=>boolean)=>{
  const {statements,statementMap:map}=compiled;
  const source=artifact.source;
  const ids=map?.statementIdByStatementIndex,reverse=map?.statementIndexByStatementId;
  const head=statements[start];
  if(source.kind!=="root-current"||compiled.statements!==artifact.parsed.statements||
    artifact.parsed.sourceMap!==compiled.spans.sourceMap||!map||!ids||!reverse||
    !Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end>statements.length||
    head?.kind!=="extract"||head.sourceRevision!==source.sourceRevision||
    end-start!==head.parts.length+1||!spendWork(6*(end-start)))return null;
  const indices=function*(){for(let index=start+1;index<end;index++)yield index;};
  // Parser emission is contiguous and ordinal. An incomplete/foreign window
  // cannot stand in for the complete authored roster.
  for(let index=start+1;index<end;index++){
    const statement=statements[index];
    if(statement?.kind!=="element"||statement.extractPart?.partIndex!==index-start-1)return null;
  }
  return generatedMemberCensusFromInventory(statements,ids,start,indices(),owners=>{
    for(const [id,index] of owners){
      const info=map.statements[index],statement=statements[index];
      if(artifact.statementIdByStatementIndex.get(index)!==id||reverse.get(id)!==index||
         !info||!statement||statement.opensBlock||info.statementIndex!==index||info.kind!==statement.kind||
         info.sourceRevision!==source.sourceRevision||statement.sourceRevision!==source.sourceRevision||map.statementRangeById.get(id)!==info||
         info.line!==statement.line||info.endLine!==statement.endLine||
         info.range.startLine!==statement.line||info.range.endLine!==statement.line||
         info.enclosing?.statementIndex!==statement.enclosing?.statementIndex||info.enclosing?.branch!==statement.enclosing?.branch||
         (info.enclosing===null)!==(statement.enclosing===null)||info.openBraceLine!==statement.openBraceLine||
         info.closeBraceLine!==undefined||info.elseLine!==undefined||info.elseBraceLine!==undefined)return false;
    }
    return true;
  });
};

/** The selected member's semantic construction must be independently
 * resolvable. This does not require evaluation of unrelated siblings. */
export const generatedMemberConstructionMatches=(declaration:GeneratedHead["declaration"],memberType:string,
    construction:ModuleGeometryConstructionSemantic):boolean=>{
  const resolved=(reference:ModuleGeometryReferenceSemantic)=>
    (reference.resolution==="resolved"||reference.resolution==="deferred")&&!!(reference.target||reference.coordinate);
  if(declaration==="extract")return construction.kind==="extractInterval"&&memberType==="path"&&resolved(construction.source)&&
    (typeof construction.left==="string"||resolved(construction.left))&&(typeof construction.right==="string"||resolved(construction.right));
  return construction.kind==="transformCopy"&&(memberType==="point"||memberType==="path")&&
    resolved(construction.source)&&resolved(construction.startPoint)&&(!construction.endPoint||resolved(construction.endPoint));
};

/** One generated source leaf, including an occupied sibling of a withheld
 * head. A real parser-owned member census and exact graph marker roster are
 * required before selecting a runtime proof. */
export const generatedDraftReferenceSourceAt=(compiled:CompiledDslDocument,target:import("./dslReferencePickQuery").DslReferencePickTarget)=>{
  const owner=generatedReferenceSourceForAnchor(compiled,target.sourceAnchor),draft=compiled.unassignedReferenceDraft;
  const ids=compiled.statementMap?.statementIdByStatementIndex;
  if(!owner||!draft||!ids||!draft.excludedStatementIds.has(owner.statementId)||target.role!=="geometry"||target.multiplicity!=="single")return null;
  const scope=authoredReferenceSlotOwnerFor(compiled.statements,owner.head);
  const markers=compiled.graphUnassignedReferenceTargets?.get(target.sourceAnchor.statementIndex);
  const census=generatedMemberCensus(compiled.statements,ids,target.sourceAnchor.statementIndex);
  if(!scope||!markers?.length||!census||!generatedMarkerSetMatches(owner.slots,markers))return null;
  const slots=owner.slots.filter(slot=>slot.state!=="empty"&&slot.range.from===target.range.from&&slot.range.to===target.range.to&&
    slot.geometryInterface===target.expectedGeometryInterface&&slot.role===target.role&&!!slot.copySource===!!target.copySource);
  return slots.length===1?{...owner,slot:slots[0]!,scope,census}:null;
};

/** Complete generated heads use the identical source owner and role as draft
 * heads. Only the runtime proof may distinguish the member's materialized
 * output type from the input role. */
export const completedGeneratedReferenceSourceAt=(compiled:CompiledDslDocument,target:import("./dslReferencePickQuery").DslReferencePickTarget)=>{
  if(!compiled.document||compiled.unassignedReferenceDraft||target.role!=="geometry"||target.multiplicity!=="single")return null;
  const owner=generatedReferenceSourceForAnchor(compiled,target.sourceAnchor),ids=compiled.statementMap?.statementIdByStatementIndex;
  if(!owner||!ids)return null;
  const scope=authoredReferenceSlotOwnerFor(compiled.statements,owner.head),census=generatedMemberCensus(compiled.statements,ids,target.sourceAnchor.statementIndex);
  if(!scope||!census)return null;
  const slots=owner.slots.filter(slot=>slot.state==="occupied"&&slot.range.from===target.range.from&&slot.range.to===target.range.to&&
    slot.geometryInterface===target.expectedGeometryInterface&&slot.role===target.role&&!!slot.copySource===!!target.copySource);
  return slots.length===1?{...owner,slot:slots[0]!,scope,census}:null;
};
