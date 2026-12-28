import type { CompiledDslDocument } from "../dsl/dslDocument";
import { documentRecordTypeIdentity, readableRecordFields, type RecordDefinitionSemantic, type RecordFieldIdentity, type RecordFieldSemantic } from "../dsl/recordSemanticAnalysis";
import { dslRequiredValueTypeOf, type DslValueType } from "../dsl/dslValueTypes";
import { dslSemanticIdentityKey } from "../dsl/dslSemanticOccurrenceIndex";
import { qualifySemanticIdentity, type DocumentId } from "./multiDocumentPrimitives";
import type { MultiDocumentSourceArtifact } from "./multiDocumentImportGraph";
import type { MultiDocumentSemanticDocumentView } from "./multiDocumentLanguageQueries";

type RecordOwner = { documentId: DocumentId; artifact: MultiDocumentSourceArtifact; definition: RecordDefinitionSemantic;
  fields:ReadonlyMap<number,RecordFieldSemantic> };
const fieldIdentity = (owner:RecordOwner, field:RecordFieldIdentity) =>
  qualifySemanticIdentity(owner.documentId,dslSemanticIdentityKey({kind:"recordField",field}));

/** Graph-backed nominal field ownership, including private types reachable
 * through public signatures. The type name itself is not made public. */
const buildRecordFieldGraphAuthority = (compiled:CompiledDslDocument) => {
  const context=compiled.moduleRuntimeContext;
  const owners=new Map<string,RecordOwner>();
  const publicTypes=new Set<string>();
  const graphSource=context?.graph.rootSource;
  const rootArtifact=context?.graph.nodes.get(context.rootDocumentId)?.artifact;
  const statementIds=compiled.statementMap?.statementIdByStatementIndex;
  const exactRoot=graphSource&&rootArtifact&&statementIds&&
    graphSource.normalizedSource===compiled.spans.sourceMap.source&&
    (graphSource.kind!=="root-current"||graphSource.sourceRevision===compiled.spans.sourceMap.sourceRevision)&&
    statementIds.size===rootArtifact.statementIdByStatementIndex.size&&
    [...statementIds].every(([index,id])=>rootArtifact.statementIdByStatementIndex.get(index)===id);
  if(exactRoot&&context?.valid&&context.analysis.valid&&context.analysis.graph===context.graph){
    for(const [documentId,node] of context.graph.nodes){
      if(!node.valid)continue;
      const artifact=node.artifact;
      if(artifact.source.documentId!==documentId)continue;
      const records=artifact.sourceLexicalNamespace.recordSemanticAnalysis;
      for(const [id,definition] of records?.definitionsByStatementId??[]){
        const statement=artifact.parsed.statements[definition.statementIndex];
        const authoredId=artifact.statementIdByStatementIndex.get(definition.statementIndex);
        if(statement?.kind!=="recordDefinition"||!authoredId||definition.statementId!==id||
          records?.definitionsByStatementIndex.get(definition.statementIndex)!==definition||
          id!==documentRecordTypeIdentity(documentId,authoredId)||owners.has(id))continue;
        const fields=new Map<number,RecordFieldSemantic>();
        for(const field of readableRecordFields(definition)){
          if(!Number.isSafeInteger(field.fieldIndex)||field.fieldIndex<0||
             field.identity.recordStatementId!==id||field.identity.fieldIndex!==field.fieldIndex||
             fields.has(field.fieldIndex)){fields.clear();break;}
          fields.set(field.fieldIndex,field);
        }
        owners.set(id,{documentId,artifact,definition,fields});
      }
    }
    const visitType=(value:DslValueType|null|undefined):void=>{
      const required=dslRequiredValueTypeOf(value);
      if(required?.kind==="array")visitType(required.elementType);
      else if(required?.kind==="record"&&required.identity)visitRecord(required.identity);
    };
    const visitRecord=(id:string):void=>{
      if(publicTypes.has(id))return;
      const owner=owners.get(id);if(!owner)return;
      publicTypes.add(id);
      for(const field of owner.fields.values())visitType(field.type);
    };
    for(const node of context.graph.nodes.values()){
      if(!node.valid||!node.publicApi.valid)continue;
      for(const entry of node.publicApi.publicEntriesByName.values()){
        if(entry.family==="record")visitRecord(documentRecordTypeIdentity(entry.identity.documentId,entry.identity.localIdentity));
        else if(entry.family==="module"){
          const definition=context.definitionFor(entry.identity);
          if(!definition)continue;
          for(const parameter of definition.parameters){
            if(parameter.recordTypeIdentity)visitRecord(parameter.recordTypeIdentity);
            visitType(parameter.valueType);
          }
          for(const exported of definition.exports){
            if(exported.kind==="record")visitRecord(exported.typeIdentity);
            else if(exported.kind==="collection")visitType(exported.valueType);
          }
        }
      }
    }
  }
  const identityFor=(identity:RecordFieldIdentity)=>{
    const owner=owners.get(identity.recordStatementId);
    return owner&&owner.fields.has(identity.fieldIndex)
      ? fieldIdentity(owner,identity) : null;
  };
  const publicDeclarations=():NonNullable<MultiDocumentSemanticDocumentView["publicMemberDeclarations"]>=>{
    const result:NonNullable<MultiDocumentSemanticDocumentView["publicMemberDeclarations"]>[number][]=[];
    for(const id of publicTypes){
      const owner=owners.get(id);if(!owner)continue;
      const record=owner.artifact.parsed.statements[owner.definition.statementIndex];
      if(record?.kind!=="recordDefinition")continue;
      for(const field of owner.fields.values()){
        const computed=owner.definition.computedFields?.find(candidate=>candidate.fieldIndex===field.fieldIndex);
        const sourceField=computed?.source??record.fields[field.fieldIndex];
        const span=sourceField?.namePhysicalSpan?.segments;
        if(!sourceField||sourceField.name!==field.name||span?.length!==1)continue;
        const range=span[0]!;
        if(owner.artifact.source.normalizedSource.slice(range.from,range.to)!==field.name)continue;
        result.push({source:owner.artifact.source,identity:fieldIdentity(owner,field.identity),range});
      }
    }
    return result;
  };
  return {identityFor,publicDeclarations};
};

const fieldAuthorityCache=new WeakMap<CompiledDslDocument,ReturnType<typeof buildRecordFieldGraphAuthority>>();

/** Each immutable compiler snapshot owns its graph proof. Reuse the indexed
 * proof for all field occurrences and the public declaration projection. */
export const recordFieldGraphAuthority=(compiled:CompiledDslDocument)=>{
  const cached=fieldAuthorityCache.get(compiled);
  if(cached)return cached;
  const authority=buildRecordFieldGraphAuthority(compiled);
  fieldAuthorityCache.set(compiled,authority);
  return authority;
};
