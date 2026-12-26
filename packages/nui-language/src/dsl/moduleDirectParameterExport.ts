import type { DslModuleExportEntry } from "./dslTypes";
import type { ModuleDefinitionSemantic, ModuleParameterSlot, ModuleSourceExportEntry, ResolvedModuleParameter, ResolvedModuleScalarExport, ResolvedModuleExport, ResolvedModuleCollectionExport } from "./moduleSemanticTypes";

/** Direct publication uses the existing input binding. A public slot is
 * separate from its owning parameter and does not allocate a value/figure. */
export const directExportParameterName = (entry:DslModuleExportEntry):string|undefined =>
  entry.targetSegments.length===1&&!entry.layerKeywordSpan&&!entry.moduleBodyPath&&!entry.optionalMarkerSpan&&!entry.directConstSpan&&
  (!entry.referenceOperand||entry.referenceOperand===entry.targetSegments[0]?.name)
    ?entry.targetSegments[0]?.name:undefined;

export const isRequiredDirectExportParameter=(parameter:ResolvedModuleParameter):boolean =>
  parameter.required&&!parameter.optional&&parameter.defaultValue===null&&!!parameter.valueType;

export const directPrimitiveExportType=(parameter:ResolvedModuleParameter)=>{
  const type=parameter.valueType;
  return isRequiredDirectExportParameter(parameter)&&(type?.kind==="number"||type?.kind==="boolean"||type?.kind==="string")?type:undefined;
};

export const isDirectGeometryExportParameter=(parameter:ResolvedModuleParameter):boolean =>
  isRequiredDirectExportParameter(parameter)&&
  (parameter.valueType?.kind==="point"||parameter.valueType?.kind==="line"||parameter.valueType?.kind==="path");

/** Generic input descriptor. Only already-authorized families construct one;
 * the export's normal typed consumer/lowering still owns the value. */
export const directParameterExportSlot=(parameter:ResolvedModuleParameter):ModuleParameterSlot=>({
  definitionStatementId:parameter.definitionStatementId,parameterIndex:parameter.parameterIndex,
  ...(parameter.definitionIdentity?{definitionIdentity:parameter.definitionIdentity}:{})
});

export const directParameterForExport=(
  definition:Pick<ModuleDefinitionSemantic,"statementId"|"statementIndex"|"identity"|"parameters">,
  slot:ModuleSourceExportEntry
):ResolvedModuleParameter|undefined=>{
  const parameterSlot=slot.directParameter;
  const name=directExportParameterName(slot);
  if(!parameterSlot||!name||parameterSlot.definitionStatementId!==definition.statementId||
    slot.targetStatementId!==definition.statementId||slot.targetStatementIndex!==definition.statementIndex||
    (definition.identity&&parameterSlot.definitionIdentity?.documentId!==definition.identity.documentId)||
    (parameterSlot.definitionIdentity&&parameterSlot.definitionIdentity.localIdentity!==definition.statementId))return;
  const parameter=definition.parameters.find(item=>item.parameterIndex===parameterSlot.parameterIndex);
  return parameter&&parameter.name===name&&isRequiredDirectExportParameter(parameter)?parameter:undefined;
};

export const directGeometryParameterForExport=(
  definition:Pick<ModuleDefinitionSemantic,"statementId"|"statementIndex"|"identity"|"parameters">,
  slot:ModuleSourceExportEntry
):ResolvedModuleParameter|undefined=>{
  const parameter=directParameterForExport(definition,slot),reference=slot.geometryOperand,target=reference?.target;
  if(!parameter||!isDirectGeometryExportParameter(parameter)||reference?.resolution!=="resolved"||
    target?.kind!=="parameter"||target.definitionStatementId!==definition.statementId||target.parameterIndex!==parameter.parameterIndex||
    (target.definitionIdentity&&target.definitionIdentity.documentId!==definition.identity?.documentId)||
    target.pointKey||target.stagePath?.some(part=>part!=="final")||reference.valueType?.kind!==parameter.valueType?.kind)return;
  return parameter;
};

/** Scalar publication uses the same direct input descriptor, not a local
 * const declaration or a second execution binding. */
export const directScalarParameterForExport=(
  definition:Pick<ModuleDefinitionSemantic,"statementId"|"statementIndex"|"identity"|"parameters">,
  slot:ModuleSourceExportEntry
):ResolvedModuleParameter|undefined=>{
  const parameter=directParameterForExport(definition,slot);
  return parameter&&directPrimitiveExportType(parameter)?parameter:undefined;
};

export const moduleOperandExportId=(blockStatementId:string,entryIndex:number)=>
  `module-export-operand:${JSON.stringify([blockStatementId,entryIndex])}`;

/** The public slot may refer to an existing declaration or a direct input.
 * All editor/graph consumers use the same source identity distinction. */
export const scalarPublicSlotBackingMatches=(
  definition:ModuleDefinitionSemantic,exported:ResolvedModuleScalarExport,slot:ModuleSourceExportEntry
):boolean=>slot.directParameter
  ?!!directValueParameterForExport(definition,exported,slot)
  :slot.targetStatementId===exported.exportedStatementId&&slot.targetStatementIndex===exported.exportedStatementIndex;

/** Required nominal and ordered values use their existing input binding. */
export const directCollectionExportType=(parameter:ResolvedModuleParameter)=>{
  const type=parameter.valueType;
  return isRequiredDirectExportParameter(parameter)&&type?.kind==="array"&&
    (type.elementType.kind==="number"||type.elementType.kind==="point")?type:undefined;
};
export const isDirectRecordExportParameter=(parameter:ResolvedModuleParameter):boolean=>
  isRequiredDirectExportParameter(parameter)&&parameter.valueType?.kind==="record"&&!!parameter.recordTypeIdentity;

export const directValueParameterForExport=(definition:ModuleDefinitionSemantic,exported:ResolvedModuleExport,slot:ModuleSourceExportEntry):ResolvedModuleParameter|undefined=>{
  const parameter=directParameterForExport(definition,slot);
  if(!parameter||exported.exportedStatementId!==moduleOperandExportId(slot.blockStatementId,slot.entryIndex)||
    exported.exportedStatementIndex!==slot.blockStatementIndex)return;
  if(exported.kind==="scalar")return directPrimitiveExportType(parameter)?.kind===exported.declaredType.kind?parameter:undefined;
  if(exported.kind==="collection")return directCollectionExportType(parameter)?.elementType.kind===exported.valueType.elementType.kind?parameter:undefined;
  if(exported.kind==="record"&&isDirectRecordExportParameter(parameter)&&parameter.recordTypeIdentity===exported.typeIdentity&&
    exported.backingTarget.kind==="recordParameter"&&exported.backingTarget.definitionStatementId===definition.statementId&&
    exported.backingTarget.parameterIndex===parameter.parameterIndex&&exported.backingTarget.typeIdentity===exported.typeIdentity&&
    (!definition.identity||exported.backingTarget.definitionIdentity?.documentId===definition.identity.documentId)&&
    (!exported.backingTarget.definitionIdentity||exported.backingTarget.definitionIdentity.localIdentity===definition.statementId))return parameter;
};

export const moduleCollectionExportSourceValueIdFor=(definition:ModuleDefinitionSemantic,exported:ResolvedModuleCollectionExport):string|undefined=>{
  if(!exported.sourceSlot?.directParameter)return exported.exportedStatementId;
  const parameter=directValueParameterForExport(definition,exported,exported.sourceSlot);
  return parameter?`${definition.statementId}:parameter:${parameter.parameterIndex}`:undefined;
};
