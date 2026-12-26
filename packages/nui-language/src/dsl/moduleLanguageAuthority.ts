import type { CompiledDslDocument } from "./dslDocument";
import type { DocumentQualifiedSemanticIdentity } from "../document/multiDocumentPrimitives";
import type { StatementIdentity } from "../document/statementIdentity";
import { dslRequiredValueTypeOf,dslValueTypeName } from "./dslValueTypes";
import {
  moduleSemanticIdentityKey,type ModuleDefinitionSemantic,type ModuleInstanceSemantic,
  type ResolvedModuleExport,type ResolvedModuleParameter
} from "./moduleSemanticTypes";
import {
  buildModuleDocumentationIndex,documentationForModuleDefinition,documentationForModuleDefinitionMetadata,
  documentationForModuleParameter,documentationForModuleParameterMetadata,
  documentationForModuleExport,documentationForModuleExportMetadata
} from "./moduleDocumentation";

const analysisFor=(compiled:CompiledDslDocument)=>compiled.moduleSemanticAnalysis??compiled.sourceSemanticAnalysis;

export const languageModuleDefinitionForIdentity=(compiled:CompiledDslDocument,statementId:StatementIdentity,
  identity?:DocumentQualifiedSemanticIdentity<StatementIdentity>):ModuleDefinitionSemantic|null=>{
  const analysis=analysisFor(compiled);
  if(identity){
    // Qualified saved and local definitions cannot fall back to a coincident
    // document-local statement ID. They must keep the defining document.
    if(identity.localIdentity!==statementId)return null;
    const definition=compiled.moduleRuntimeContext?.definitionFor(identity) ??
      analysis?.definitionsByQualifiedIdentity?.get(moduleSemanticIdentityKey(identity));
    return definition?.identity&&moduleSemanticIdentityKey(definition.identity)===moduleSemanticIdentityKey(identity)?definition:null;
  }
  return analysis?.definitionsByStatementId.get(statementId)??null;
};

export const languageModuleDefinitionForInstance=(compiled:CompiledDslDocument,instance:ModuleInstanceSemantic|null|undefined)=>{
  const callee=instance?.callee;
  if(!callee||instance.calleeResolution!=="resolved")return null;
  return languageModuleDefinitionForIdentity(compiled,callee.definitionStatementId,callee.definitionIdentity);
};

const isImportedDefinition = (
  compiled: CompiledDslDocument,
  definition: ModuleDefinitionSemantic
) => Boolean(
  definition.identity &&
  compiled.moduleRuntimeContext &&
  definition.identity.documentId !== compiled.moduleRuntimeContext.rootDocumentId
);

// A Module has at most one authored table. Completion also works on an
// incomplete caller, whose document may not yet have allocated the table ID.
export const exportSlotCompletionKey = (definitionId: string, entryIndex: number,
  documentId?: ModuleDefinitionSemantic["documentId"]) =>
  `module-export-slot:${JSON.stringify([documentId ?? null, definitionId, entryIndex])}`;

export const exportIdentityForCandidate = (
  compiled: CompiledDslDocument,
  definition: ModuleDefinitionSemantic,
  entry: ResolvedModuleExport
) => entry.sourceSlot ? exportSlotCompletionKey(definition.statementId, entry.sourceSlot.entryIndex, definition.documentId)
  : isImportedDefinition(compiled, definition) && entry.exportedIdentity
    ? moduleSemanticIdentityKey(entry.exportedIdentity)
    : entry.exportedStatementId;

/** The parameter type is authored in the defining document, not in the
 * caller or its import alias. Optionality has its own signature field. */
export const moduleLanguageParameterTypeName=(compiled:CompiledDslDocument,definition:ModuleDefinitionSemantic,parameter:ResolvedModuleParameter):string|undefined=>{
  const value=dslRequiredValueTypeOf(parameter.valueType);
  if(value)return dslValueTypeName(value);
  if(parameter.instanceViewType){
    const statements=definition.identity&&compiled.moduleRuntimeContext
      ? compiled.moduleRuntimeContext.documentFor(definition.identity.documentId)?.statements : compiled.statements;
    const declaration=statements?.[definition.statementIndex];
    const written=declaration?.kind==="moduleDefinition"&&declaration.name===definition.name
      ? declaration.parameters[parameter.parameterIndex] : undefined;
    return written&&written.name===parameter.name&&written.instanceViewReference
      ? "instance "+written.instanceViewReference.name : undefined;
  }
  return parameter.type ? dslValueTypeName(parameter.type) : undefined;
};

/** One documentation selection policy for a proven definition. The local
 * index is built at most once for this current Source query/frame. Imported
 * descriptions come only from the current saved defining identity. */
export const moduleLanguageDocumentationAuthority=(compiled:CompiledDslDocument)=>{
  const analysis=analysisFor(compiled),runtime=compiled.moduleRuntimeContext;
  let localIndex:ReturnType<typeof buildModuleDocumentationIndex>|undefined;
  const local=()=>analysis?(localIndex??=buildModuleDocumentationIndex({statements:compiled.statements,spans:compiled.spans,semanticAnalysis:analysis})):undefined;
  const imported=(definition:ModuleDefinitionSemantic)=>Boolean(definition.identity&&runtime&&definition.identity.documentId!==runtime.rootDocumentId);
  const metadata=(definition:ModuleDefinitionSemantic)=>runtime?.valid?runtime.moduleDocumentationFor(definition.identity):undefined;
  const candidateDefinition=(identity:string)=>{
    const definition=analysis?.definitionsByStatementId.get(identity);
    if(definition)return definition;
    if(!runtime?.valid)return null;
    for(const document of runtime.documentsById.values()){
      const found=document.moduleSemanticAnalysis.definitionsByQualifiedIdentity?.get(identity);
      if(found?.identity&&moduleSemanticIdentityKey(found.identity)===identity)return found;
    }
    return null;
  };
  const definition=(owner:ModuleDefinitionSemantic)=>{
    if(imported(owner))return documentationForModuleDefinitionMetadata(metadata(owner));
    const index=local();return index?documentationForModuleDefinition(index,owner):null;
  };
  const parameter=(owner:ModuleDefinitionSemantic,entry:Pick<ResolvedModuleParameter,"name"|"definitionStatementId"|"definitionIdentity"|"parameterIndex">)=>{
    if(entry.definitionStatementId!==owner.statementId||
      owner.parameters[entry.parameterIndex]?.name!==entry.name||
      entry.definitionIdentity&&(!owner.identity||moduleSemanticIdentityKey(entry.definitionIdentity)!==moduleSemanticIdentityKey(owner.identity)))return null;
    if(imported(owner))return documentationForModuleParameterMetadata(metadata(owner),entry);
    const index=local();return index?documentationForModuleParameter(index,entry):null;
  };
  const exported=(owner:ModuleDefinitionSemantic,entry:ResolvedModuleExport)=>{
    if(entry.ownerModuleDefinitionStatementId!==owner.statementId||!owner.exports.includes(entry))return null;
    if(imported(owner))return documentationForModuleExportMetadata(metadata(owner),entry);
    const index=local();return index?documentationForModuleExport(index,entry):null;
  };
  return {candidateDefinition,definition,parameter,exported};
};
