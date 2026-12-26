import type { DslModuleExportEntry } from "./dslTypes";
import type { ModuleDefinitionSemantic, ModuleParameterSlot, ModuleSourceExportEntry, ResolvedModuleParameter } from "./moduleSemanticTypes";

/** Direct publication uses the existing input binding. A public slot is
 * separate from its owning parameter and does not allocate a value/figure. */
export const directExportParameterName = (entry:DslModuleExportEntry):string|undefined =>
  entry.targetSegments.length===1&&!entry.layerKeywordSpan&&!entry.moduleBodyPath&&!entry.optionalMarkerSpan&&!entry.directConstSpan&&
  (!entry.referenceOperand||entry.referenceOperand===entry.targetSegments[0]?.name)
    ?entry.targetSegments[0]?.name:undefined;

export const isRequiredDirectExportParameter=(parameter:ResolvedModuleParameter):boolean =>
  parameter.required&&!parameter.optional&&parameter.defaultValue===null&&!!parameter.valueType;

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
