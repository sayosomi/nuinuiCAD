import type { CompiledDslDocument } from "./dslDocument";
import { documentRecordTypeIdentity,readableRecordFields,type RecordDefinitionSemantic,type RecordFieldIdentity } from "./recordSemanticAnalysis";
import { resolveSourceLexicalPathFromDeclaration,type SourceLexicalDeclaration } from "./sourceLexicalNamespaceIndex";
import { createGraphExternalNamespaceResolver } from "../document/multiDocumentImportGraph";
import type { MultiDocumentPublicApiEntry } from "../document/multiDocumentPublicApi";
import { formatDslReferencePath,parseDslSourceReference } from "./dslReferenceTokens";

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

/** The caller supplies the existing contextual first-segment lookup (including
 * Module overlays); constructor spelling then uses the canonical import path. */
export const recordLanguageDefinitionForSpelling=(compiled:CompiledDslDocument,spelling:string,first:(name:string)=>SourceLexicalDeclaration|null|undefined)=>{
  const parsed=parseDslSourceReference(spelling);
  const namespace=compiled.sourceLexicalNamespace;
  if(!namespace||parsed.kind!=="valid"||parsed.reference.path.absolute||parsed.reference.pathRange.end!==spelling.length)return null;
  const segments=parsed.reference.path.segments;
  const owner=first(segments[0]!);
  if(!owner)return null;
  const runtime=compiled.moduleRuntimeContext;
  const lookup=resolveSourceLexicalPathFromDeclaration(namespace,owner,segments.slice(1),{
    externalNamespaceResolver:runtime?.valid?createGraphExternalNamespaceResolver(runtime.graph,runtime.rootDocumentId):undefined
  });
  if(lookup.kind==="resolved")return recordLanguageDefinitionForDeclaration(compiled,lookup.declaration);
  if(lookup.kind!=="external")return null;
  const entry=lookup.member.value as MultiDocumentPublicApiEntry;
  return entry.family==="record"?recordLanguageDefinitionByIdentity(compiled,documentRecordTypeIdentity(entry.identity.documentId,entry.identity.localIdentity)):null;
};

/** Offer only a source spelling proved to denote the expected nominal Record. */
export const recordLanguageConstructorSpellings=(compiled:CompiledDslDocument,definition:RecordDefinitionSemantic,first:(name:string)=>SourceLexicalDeclaration|null|undefined)=>{
  const proven=(spelling:string)=>recordLanguageDefinitionForSpelling(compiled,spelling,first)?.statementId===definition.statementId;
  const direct=formatDslReferencePath({absolute:false,segments:[definition.name]});
  if(proven(direct))return [direct];
  const runtime=compiled.moduleRuntimeContext,importer=runtime?.valid?runtime.graph.nodes.get(runtime.rootDocumentId):undefined;
  if(!runtime||!importer)return [];
  const result=new Set<string>();
  for(const declaration of compiled.sourceLexicalNamespace?.allDeclarations??[]){
    if(declaration.kind!=="import"||first(declaration.name)?.statementId!==declaration.statementId)continue;
    const edge=importer.imports.find(row=>row.importIdentity.localIdentity===declaration.statementId&&row.status==="resolved");
    const node=edge?.targetDocumentId?runtime.graph.nodes.get(edge.targetDocumentId):undefined;
    if(!node?.valid||!node.publicApi.valid)continue;
    for(const entry of node.publicApi.publicEntriesByName.values()){
      if(entry.family!=="record"||documentRecordTypeIdentity(entry.identity.documentId,entry.identity.localIdentity)!==definition.statementId)continue;
      const spelling=formatDslReferencePath({absolute:false,segments:[declaration.name,entry.name]});
      if(proven(spelling))result.add(spelling);
    }
  }
  return [...result];
};
