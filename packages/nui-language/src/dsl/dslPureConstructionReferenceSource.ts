import { parseDslConstructionInvocation } from "./dslCallParser";
import { structuredReferenceSourceForSpec } from "./dslStructuredReferenceSource";
import { constructionSpecsFor } from "./dslConstructions";
import { geometryReferenceRoleForConstructionSpec } from "./dslGeometryReferenceRole";
import { isModuleGeometryInterfaceAssignable } from "./moduleGeometryInterfaces";
import type { CompiledDslDocument } from "./dslDocument";
import type { DslSpan } from "./dslTypes";
import { referencePickStatementIdentityAt } from "./sourceOwnership";
import { UNASSIGNED_GEOMETRY_REFERENCE_TOKEN } from "./dslReferenceTokens";
import { trimDslSpan } from "./dslParameterSpanScanner";

/** Canonical authored pure construction owner and typed geometry slots.
 * A slot is Source evidence only; its actual evaluated value, candidates
 * and prewrite proof belong to the existing runtime/Host boundaries. */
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
  const raw=logical.logicalText.slice(span.start,span.end);
  if(raw!==statement.initializer)return null;
  const name=raw.match(/^[A-Za-z_][A-Za-z0-9_]*(?=\s*\()/)?.[0];
  const specs=name?constructionSpecsFor(name).filter(s=>s.pureValueInterface&&isModuleGeometryInterfaceAssignable(s.pureValueInterface,type)):[];
  if(specs.length!==1)return null;
  const spec=specs[0]!;
  const parsed=parseDslConstructionInvocation(raw,{spec,spanOffset:span.start,allowCommonArguments:false});
  const call=parsed.invocation;
  if(!call||call.callSpan.end!==span.end-1)return null;
  const semantic=compiled.moduleSemanticAnalysis??compiled.sourceSemanticAnalysis;
  const checked=semantic?.geometryValuesByStatementIndex.get(index);
  const authored=semantic?.authoredGeometryConstructionByStatementId?.get(id);
  // Full values borrow the compiler's declaration/owner, not a merely
  // similar string. Markers are only syntax-side roles, never runtime proof.
  const marked=raw.includes(UNASSIGNED_GEOMETRY_REFERENCE_TOKEN);
  const structuredByKey=new Map(call.args.flatMap(arg=>{
    if(!arg.key||!spec.args.some(schema=>schema.arg===arg.key&&schema.special==="intermediates"))return [];
    const structured=structuredReferenceSourceForSpec(spec,arg.key,logical.logicalText,arg.valueSpan,"members",true);
    return structured?[[arg.key,structured] as const]:[];
  }));
  const emptyRoles=[
    ...call.args.filter(arg=>arg.key&&arg.valueSpan.start===arg.valueSpan.end&&geometryReferenceRoleForConstructionSpec(spec,arg.key)).map(arg=>arg.valueSpan),
    ...[...structuredByKey.values()].flatMap(structured=>structured.entries.filter(member=>member.field==="point"&&
      member.leaf.start===member.leaf.end).map(member=>member.leaf))
  ];
  const onlyExactEmptyRoleDiagnostics=parsed.diagnostics.every(diagnostic=>diagnostic.code==="missing-attribute-value"&&
    emptyRoles.some(leaf=>leaf.start===diagnostic.span.start&&leaf.end===diagnostic.span.end));
  const exactChecked=!!map&&checked?.statementId===id&&checked.declaredInterfaceType===type&&!!checked.construction&&
    (authored===undefined||authored===spec.construction);
  const slots:{key:string;span:DslSpan;activation:DslSpan;geometryInterface:"point"|"line"|"path";role:"geometry"|"endpoint";multiplicity:"single"|"multiple"}[]=[];
  // Return the recognized owner even if a concrete operand cannot be
  // proved. A negative owner must not fall back to a neighbouring slot.
  if(!onlyExactEmptyRoleDiagnostics||(!exactChecked&&!marked&&!emptyRoles.length))return {statementId:id,span,slots};
  for(const arg of call.args){
    if(!arg.key||!arg.keySpan)continue;
    const schema=spec.args.find(a=>a.arg===arg.key&&!a.positional);
    if(!schema)continue;
    const activation={start:arg.keySpan.start,end:arg.valueSpan.end};
    if(schema.special==="intermediates"){
      const structured=structuredByKey.get(arg.key);
      for(const member of structured?.entries??[]){
        if(member.field!=="point")continue;
        slots.push({key:arg.key,span:member.leaf,activation:member.activation??member.leaf,
          geometryInterface:structured!.geometryInterface,role:"geometry",multiplicity:"single"});
      }
      continue;
    }
    const role=geometryReferenceRoleForConstructionSpec(spec,arg.key)?.role;
    if(!role)continue;
    const value=trimDslSpan(logical.logicalText,arg.valueSpan);
    if(role.multiplicity==="multiple"&&logical.logicalText[value.start]==="["&&logical.logicalText[value.end-1]==="]"){
      const structured=structuredReferenceSourceForSpec(spec,arg.key,logical.logicalText,value,"compiled-aggregate");
      if(!structured)continue;
      const members=structured.entries;
      if(members.some(member=>logical.logicalText.slice(member.leaf.start,member.leaf.end)===UNASSIGNED_GEOMETRY_REFERENCE_TOKEN)){
        for(const member of members)slots.push({key:arg.key,span:member.leaf,activation:member.leaf,
          geometryInterface:role.expectedGeometryInterface,role:role.role,multiplicity:"single"});
        continue;
      }
    }
    slots.push({key:arg.key,span:value,activation,geometryInterface:role.expectedGeometryInterface,role:role.role,multiplicity:role.multiplicity});
  }
  return {statementId:id,span,slots};
};
