import { authoredRuntimeSourceOccurrences } from "./sourceOwnership";
import { staticSourceOwnerForStatement } from "./sourceLexicalNamespaceIndex";
import type { LastGoodDslDocument } from "../document/canonicalDocument";
import { geometryValueOccurrenceKey } from "../model/geometryValueOccurrence";
import type { ModuleOrigin } from "./moduleMaterialization";
import type { GeometryConstConversionHeader } from "./dslGeometryConstConversionQuery";

const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const originKey=(origin:ModuleOrigin|undefined)=>origin&&[
  origin.kind,origin.sourceStatementId,origin.sourceStatementIndex,origin.sourceDocumentId,
  origin.moduleDefinitionStatementId,origin.moduleDefinitionDocumentId,
  origin.callerModuleDefinitionStatementId,origin.instancePath,origin.runtimeInstancePath
];

/** Pair every exact materialized occurrence with its immutable runtime value.
 * No construction or consumer name is used for pairing. The shared conversion
 * verifier then checks graph, source readers and real evaluation for all pairs. */
export const pairModuleGeometryConstOccurrences=(
  drawable:LastGoodDslDocument,constant:LastGoodDslDocument,edit:GeometryConstConversionHeader
)=>{
  const source=drawable.statements[edit.statementIndex];
  const scope=staticSourceOwnerForStatement(drawable.sourceLexicalNamespace!,edit.statementIndex);
  if(source?.kind!=="element"||scope?.boundary.kind!=="module"||
     !drawable.moduleRuntimeContext||!constant.moduleRuntimeContext)return null;
  const occurrences=authoredRuntimeSourceOccurrences(drawable,edit.statementIndex);
  const oldOrigins=drawable.moduleMaterialization?.originByRuntimeElementId;
  const newOrigins=constant.moduleMaterialization?.originByRuntimeElementId;
  const values=constant.geometryValueProgram?.filter(row=>row.sourceStatementId===edit.statementId)??[];
  if(!occurrences?.length||!oldOrigins||!newOrigins||
     occurrences.length!==values.length||drawable.geometryValueProgram?.some(row=>row.sourceStatementId===edit.statementId))return null;
  const retainedElements=new Set(constant.document.elements.map(row=>row.id));
  const drawableElements=new Map(drawable.document.elements.map(row=>[row.id,row]));
  const pairs:{drawableId:string;valueKey:string}[]=[];
  const used=new Set<string>();
  for(const row of occurrences){
    const {owner,runtimeInstancePath}=row;
    const id=owner.runtimeElementId;
    if(owner.kind!=="moduleBody"||!owner.origin||!runtimeInstancePath.length||retainedElements.has(id))return null;
    if(!drawableElements.has(id))return null;
    const matches=values.filter(value=>value.sourceStatementIndex===edit.statementIndex&&
      equal(value.occurrence.instancePath,runtimeInstancePath));
    if(matches.length!==1)return null;
    const value=matches[0]!;
    const key=geometryValueOccurrenceKey(value.occurrence);
    if(used.has(key)||!Number.isFinite(value.sourceExecutionPosition)||
       constant.typedDependencyGraph?.geometryValueExecutionPositionByOccurrence.get(key)!==value.executionPosition)return null;
    used.add(key);
    pairs.push({drawableId:id,valueKey:key});
  }
  const removed=new Set(pairs.map(row=>row.drawableId));
  if(oldOrigins.size-removed.size!==newOrigins.size||
    [...oldOrigins].some(([id,origin])=>removed.has(id)?newOrigins.has(id):!equal(originKey(origin),originKey(newOrigins.get(id)))))return null;
  return pairs;
};
