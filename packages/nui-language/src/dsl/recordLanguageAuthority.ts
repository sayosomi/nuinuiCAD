import type { CompiledDslDocument } from "./dslDocument";
import { readableRecordFields,type RecordDefinitionSemantic,type RecordFieldIdentity } from "./recordSemanticAnalysis";
import type { SourceLexicalDeclaration } from "./sourceLexicalNamespaceIndex";

/** Nominal identity is owned by Record analysis. A lexical declaration's
 * local statement ID is not the qualified graph's Record type ID. */
export const recordLanguageDefinitionByIdentity=(compiled:CompiledDslDocument|undefined,identity:string|null|undefined)=>
  identity?compiled?.sourceLexicalNamespace?.recordSemanticAnalysis?.definitionsByStatementId.get(identity)??null:null;

export const recordLanguageDefinitionForDeclaration=(compiled:CompiledDslDocument|undefined,declaration:SourceLexicalDeclaration|undefined|null)=>{
  if(declaration?.kind!=="recordDefinition"||!compiled)return null;
  const definition=compiled.sourceLexicalNamespace?.recordSemanticAnalysis?.definitionsByStatementIndex.get(declaration.statementIndex);
  return definition&&definition.name===declaration.name&&recordLanguageDefinitionByIdentity(compiled,definition.statementId)===definition?definition:null;
};

/** The constructor's writable slots are distinct from the read projection. */
export const recordLanguageFields=(definition:RecordDefinitionSemantic,mode:"read"|"constructor",used:ReadonlySet<string>=new Set())=>
  mode==="read"?readableRecordFields(definition):definition.fields.filter(field=>!used.has(field.name));

export const recordLanguageFieldByIdentity=(compiled:CompiledDslDocument|undefined,identity:RecordFieldIdentity)=>{
  const definition=recordLanguageDefinitionByIdentity(compiled,identity.recordStatementId);
  if(!definition)return null;
  const fields=recordLanguageFields(definition,"read").filter(field=>field.identity.recordStatementId===identity.recordStatementId&&field.fieldIndex===identity.fieldIndex);
  return fields.length===1?{definition,field:fields[0]!,computed:definition.computedFields?.some(field=>field.fieldIndex===identity.fieldIndex)===true}:null;
};
