import { parseDslConstructionInvocation } from "./dslCallParser";
import { structuredReferenceSourceForSpec } from "./dslStructuredReferenceSource";
import { constructionSpecsFor } from "./dslConstructions";
import { geometryReferenceRoleForConstructionSpec } from "./dslGeometryReferenceRole";
import { isModuleGeometryInterfaceAssignable } from "./moduleGeometryInterfaces";
import type { CompiledDslDocument } from "./dslDocument";
import type { DslStatement, DslSpan } from "./dslTypes";
import { authoredReferenceSlotOwnerFor, referencePickStatementIdentityAt } from "./sourceOwnership";
import { logicalOffsetToPhysical, physicalSpanForLogicalRange } from "./logicalStatementSourceMap";
import type { DslReferencePickTarget } from "./dslReferencePickQuery";
import { UNASSIGNED_GEOMETRY_REFERENCE_TOKEN } from "./dslReferenceTokens";
import { trimDslSpan } from "./dslParameterSpanScanner";

/** Canonical authored pure construction owner and typed geometry slots.
 * A slot is Source evidence only; its actual evaluated value, candidates
 * and prewrite proof belong to the existing runtime/Host boundaries. */
export const pureConstructionSyntaxFor=(statement:Extract<DslStatement,{kind:"typedDeclaration"}>,logicalText:string)=>{
  if(statement.bindingKind!=="const")return null;
  const type=statement.valueType?.kind;
  if(type!=="point"&&type!=="line"&&type!=="path")return null;
  const span=statement.payloadSpans.initializer;
  if(!span)return null;
  const raw=logicalText.slice(span.start,span.end);
  if(raw!==statement.initializer)return null;
  const name=raw.match(/^[A-Za-z_][A-Za-z0-9_]*(?=\s*\()/)?.[0];
  const specs=name?constructionSpecsFor(name).filter(s=>s.pureValueInterface&&isModuleGeometryInterfaceAssignable(s.pureValueInterface,type)):[];
  if(specs.length!==1)return null;
  const spec=specs[0]!;
  const parsed=parseDslConstructionInvocation(raw,{spec,spanOffset:span.start,allowCommonArguments:false});
  const call=parsed.invocation;
  if(!call||call.callSpan.end!==span.end-1)return null;
  const marked=raw.includes(UNASSIGNED_GEOMETRY_REFERENCE_TOKEN);
  const structuredByKey=new Map(call.args.flatMap(arg=>{
    if(!arg.key||!spec.args.some(schema=>schema.arg===arg.key&&schema.special==="intermediates"))return [];
    const structured=structuredReferenceSourceForSpec(spec,arg.key,logicalText,arg.valueSpan,"members",true);
    return structured?[[arg.key,structured] as const]:[];
  }));
  const emptyRoles=[
    ...call.args.filter(arg=>arg.key&&arg.valueSpan.start===arg.valueSpan.end&&geometryReferenceRoleForConstructionSpec(spec,arg.key)).map(arg=>arg.valueSpan),
    ...[...structuredByKey.values()].flatMap(structured=>structured.entries.filter(member=>member.field==="point"&&
      member.leaf.start===member.leaf.end).map(member=>member.leaf))
  ];
  const onlyExactEmptyRoleDiagnostics=parsed.diagnostics.every(diagnostic=>diagnostic.code==="missing-attribute-value"&&
    emptyRoles.some(leaf=>leaf.start===diagnostic.span.start&&leaf.end===diagnostic.span.end));
  const slots:{key:string;span:DslSpan;activation:DslSpan;geometryInterface:"point"|"line"|"path";role:"geometry"|"endpoint";multiplicity:"single"|"multiple";structure?:"knot"|"list";ordinal?:number;members?:readonly DslSpan[]}[]=[];
  if(!onlyExactEmptyRoleDiagnostics)return {span,spec,type,slots,authoring:false};
  for(const arg of call.args){
    if(!arg.key||!arg.keySpan)continue;
    const schema=spec.args.find(a=>a.arg===arg.key&&!a.positional);
    if(!schema)continue;
    const activation={start:arg.keySpan.start,end:arg.valueSpan.end};
    if(schema.special==="intermediates"){
      const structured=structuredByKey.get(arg.key);
      for(const [ordinal,member] of (structured?.entries??[]).entries()){
        if(member.field!=="point")continue;
        slots.push({key:arg.key,span:member.leaf,activation:member.activation??member.leaf,
          geometryInterface:structured!.geometryInterface,role:"geometry",multiplicity:"single",structure:"knot",ordinal});
      }
      continue;
    }
    const role=geometryReferenceRoleForConstructionSpec(spec,arg.key)?.role;
    if(!role)continue;
    const value=trimDslSpan(logicalText,arg.valueSpan);
    if(role.multiplicity==="multiple"&&logicalText[value.start]==="["&&logicalText[value.end-1]==="]"){
      const structured=structuredReferenceSourceForSpec(spec,arg.key,logicalText,value,"compiled-aggregate");
      if(!structured)continue;
      const members=structured.entries;
      if(members.some(member=>logicalText.slice(member.leaf.start,member.leaf.end)===UNASSIGNED_GEOMETRY_REFERENCE_TOKEN)){
        for(const [ordinal,member] of members.entries())slots.push({key:arg.key,span:member.leaf,activation:member.leaf,
          geometryInterface:role.expectedGeometryInterface,role:role.role,multiplicity:"single",structure:"list",ordinal});
        continue;
      }
      slots.push({key:arg.key,span:value,activation,geometryInterface:role.expectedGeometryInterface,role:role.role,
        multiplicity:"multiple",structure:"list",members:members.map(member=>member.leaf)});
      continue;
    }
    slots.push({key:arg.key,span:value,activation,geometryInterface:role.expectedGeometryInterface,role:role.role,multiplicity:role.multiplicity,...(role.multiplicity==="multiple"?{structure:"list" as const}:{})});
  }
  return {span,spec,type,slots,authoring:marked||emptyRoles.length>0};
};

export const pureConstructionReferenceSourceFor = (compiled:CompiledDslDocument,index:number)=>{
  const statement=compiled.statements[index],map=compiled.statementMap;
  const revision=compiled.spans.sourceMap.sourceRevision;
  if(statement?.kind!=="typedDeclaration"||statement.bindingKind!=="const"||
    (map&&map.sourceRevision!==revision))return null;
  const type=statement.valueType?.kind;
  if(type!=="point"&&type!=="line"&&type!=="path")return null;
  const span=statement.payloadSpans.initializer;
  const logical=compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
  const id=referencePickStatementIdentityAt(compiled,index);
  if(!span||!logical||!id||(map&&map.statementIndexByStatementId?.get(id)!==index)||
    statement.sourceRevision!==revision||logical.range.sourceRevision!==revision)return null;
  const syntax=pureConstructionSyntaxFor(statement,logical.logicalText);
  if(!syntax)return null;
  const semantic=compiled.moduleSemanticAnalysis??compiled.sourceSemanticAnalysis;
  const checked=semantic?.geometryValuesByStatementIndex.get(index);
  const authored=semantic?.authoredGeometryConstructionByStatementId?.get(id);
  const exactChecked=!!map&&checked?.statementId===id&&checked.declaredInterfaceType===type&&!!checked.construction&&
    (authored===undefined||authored===syntax.spec.construction);
  // A recognized but unproved owner cannot borrow another operand.
  return {statementId:id,span,slots:exactChecked||syntax.authoring?syntax.slots:[]};
};


/** Exact source slot lookup shared by query admission, graph completion and
 * execution receipts. No downstream runtime frame supplies this identity. */
export const pureConstructionSlotForTarget=(compiled:CompiledDslDocument,target:DslReferencePickTarget)=>{
  const anchor=target.sourceAnchor,map=compiled.spans.sourceMap;
  if(anchor.sourceRevision!==map.sourceRevision)return null;
  const owner=pureConstructionReferenceSourceFor(compiled,anchor.statementIndex);
  if(!owner||owner.statementId!==anchor.statementId)return null;
  const statement=compiled.statements[anchor.statementIndex];
  const logical=statement&&compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
  if(!logical)return null;
  const hits=owner.slots.filter(slot=>{
    const physical=physicalSpanForLogicalRange(map,logical,slot.span);
    const first=physical?.segments[0],last=physical?.segments.at(-1);
    const start=slot.span.start===slot.span.end?logicalOffsetToPhysical(map,logical,slot.span.start):first?.from;
    const end=slot.span.start===slot.span.end?start:last?.to;
    return start===target.range.from&&end===target.range.to&&slot.geometryInterface===target.expectedGeometryInterface&&
      slot.role===target.role&&slot.multiplicity===target.multiplicity;
  });
  return hits.length===1?hits[0]!:null;
};

/** The static completed pure constructor has its own immutable receiver,
 * never a drawable resolved by name. Structured slots await their indexed
 * receipt; malformed and draft owners are separate proof families. */
export const completedPureConstructionSourceAt=(compiled:CompiledDslDocument,target:DslReferencePickTarget)=>{
  // Another independently unfinished owner may keep the authored document
  // in draft mode while this exact completed value has already been released.
  if(compiled.unassignedReferenceDraft?.excludedStatementIds.has(target.sourceAnchor.statementId))return null;
  const leaf=pureConstructionSlotForTarget(compiled,target),index=target.sourceAnchor.statementIndex;
  const statement=compiled.statements[index];
  const scope=statement&&authoredReferenceSlotOwnerFor(compiled.statements,statement);
  const value=(compiled.moduleSemanticAnalysis??compiled.sourceSemanticAnalysis)?.geometryValuesByStatementIndex.get(index);
  if(!leaf||!scope||statement?.kind!=="typedDeclaration"||
    !value?.construction||value.statementId!==target.sourceAnchor.statementId||
    !statement.valueType||statement.valueType.kind!==value.declaredInterfaceType||
    compiled.spans.sourceMap.source.slice(target.range.from,target.range.to).trim()==="")return null;
  return {slotKind:"pure" as const,statementId:value.statementId,type:null,scope,scopeId:target.sourceAnchor.scopeId,
    label:leaf.key,parameterKey:leaf.ordinal===undefined?leaf.key:`${leaf.key}:${leaf.ordinal}${leaf.structure==="knot"?":point":""}`,ordinal:leaf.ordinal,structure:leaf.structure,geometryInterface:leaf.geometryInterface,valueType:value.declaredInterfaceType,
    constructionKind:value.construction.kind};
};


export const occupiedPureConstructionPickSource=(compiled:CompiledDslDocument,target:DslReferencePickTarget)=>
  compiled.document&&!compiled.unassignedReferenceDraft?completedPureConstructionSourceAt(compiled,target):null;

/** The projected draft is authorized for exact ordinary pure slots, not
 * for an independently malformed value or a structured sibling. */
export const pureConstructionDraftSourceAt=(compiled:CompiledDslDocument,target:DslReferencePickTarget)=>{
  const index=target.sourceAnchor.statementIndex;
  const id=target.sourceAnchor.statementId;
  const slots=compiled.graphUnassignedReferenceTargets?.get(index);
  const leaf=pureConstructionSlotForTarget(compiled,target);
  if(!compiled.unassignedReferenceDraft?.excludedStatementIds.has(id)||!slots?.length||
    slots.some(slot=>!slot.pureConstruction)||!leaf)return null;
  const holes=slots.filter(slot=>slot.label===leaf.key&&slot.structuredSlot?.index===leaf.ordinal&&slot.range.from===target.range.from&&slot.range.to===target.range.to);
  const statement=compiled.statements[index];
  const scope=statement&&authoredReferenceSlotOwnerFor(compiled.statements,statement);
  if(!scope||statement?.kind!=="typedDeclaration")return null;
  const oldText=compiled.spans.sourceMap.source.slice(target.range.from,target.range.to);
  if((oldText===""||oldText===UNASSIGNED_GEOMETRY_REFERENCE_TOKEN)?holes.length!==1:holes.length!==0)return null;
  return {statementId:id,label:leaf.key,ordinal:leaf.ordinal,structure:leaf.structure,state:holes.length?"hole" as const:"occupied" as const,scope};
};

export const pureConstructionDraftReplacementMatches=(before:CompiledDslDocument,after:CompiledDslDocument,target:DslReferencePickTarget,replacement:string)=>{
  const owner=pureConstructionDraftSourceAt(before,target);
  const index=owner&&after.statementMap?.statementIndexByStatementId?.get(owner.statementId);
  const next=typeof index==="number"?after.statements[index]:undefined;
  const old=before.statements[target.sourceAnchor.statementIndex];
  if(!owner||old?.kind!=="typedDeclaration"||next?.kind!=="typedDeclaration"||old.name!==next.name||
     old.valueType?.kind!==next.valueType?.kind||old.exported!==next.exported)return false;
  const expected=before.spans.sourceMap.source.slice(0,target.range.from)+replacement+before.spans.sourceMap.source.slice(target.range.to);
  if(after.spans.sourceMap.source!==expected)return false;
  // A partial list remains a member-authoring projection. If it completes
  // the list, its member is now inside the whole-aggregate Pick slot.
  const syntax=pureConstructionReferenceSourceFor(after,index!);
  const logical=after.spans.logicalStatementByRangeFrom.get(next.documentRange.from);
  if(!syntax||!logical)return false;
  const corresponding=syntax.slots.filter(slot=>slot.key===owner.label&&slot.structure===owner.structure);
  const leaf=owner.ordinal===undefined?corresponding.find(slot=>slot.ordinal===undefined)?.span:
    corresponding.find(slot=>slot.ordinal===owner.ordinal)?.span??corresponding.find(slot=>slot.ordinal===undefined)?.members?.[owner.ordinal];
  const physical=leaf&&physicalSpanForLogicalRange(after.spans.sourceMap,logical,leaf);
  return physical?.segments[0]?.from===target.range.from&&physical.segments.at(-1)?.to===target.range.from+replacement.length;
};
