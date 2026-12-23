import type { DocumentQualifiedSemanticIdentity } from "../document/multiDocumentPrimitives";
import type { StatementIdentity } from "../document/statementIdentity";
import type { ModuleRuntimeContext } from "./moduleRuntimeContext";
import type { ModuleInstanceSemantic } from "./moduleSemanticTypes";
import { authoredReferenceSlotOwnerFor } from "./sourceOwnership";
import { provenRootExampleBoundary } from "./exampleSourceProjection";

export type StaticModuleOccurrence = {
  rootInstanceId:string;
  rootScope:"file"|"example";
  instanceId:string;
  instanceDocumentId:string;
  sourceInstancePath:readonly string[];
  runtimeInstancePath:readonly string[];
};

/** Enumerate exact static call paths from the graph's authored instance
 * identities. Groups add no runtime hop; each nested Module does. No native
 * row, name, or display order supplies an occurrence. */
export const staticModuleOccurrencesFor = (context:ModuleRuntimeContext,
  target:DocumentQualifiedSemanticIdentity<StatementIdentity>):readonly StaticModuleOccurrence[]=>{
  if(!context.graph.valid||context.analysis.graph!==context.graph)return [];
  const root=context.documentFor(context.rootDocumentId),parsed=context.graph.nodes.get(context.rootDocumentId)?.artifact.parsed;
  const example=parsed&&provenRootExampleBoundary(parsed);
  if(!root||!parsed)return [];
  const result:StaticModuleOccurrence[]=[];
  const seenPaths=new Set<string>();
  const identityKey=(identity:DocumentQualifiedSemanticIdentity<StatementIdentity>)=>JSON.stringify([identity.documentId,identity.localIdentity]);
  const walk=(instance:ModuleInstanceSemantic,outer:string,rootScope:"file"|"example",parentPath:readonly string[],parentSource:readonly string[],stack:ReadonlySet<string>)=>{
    const identity=instance.identity,callee=instance.callee?.definitionIdentity;
    if(!identity||!callee||instance.calleeResolution!=="resolved"||identity.localIdentity!==instance.statementId)return;
    const doc=context.documentFor(identity.documentId),statement=doc?.statements[instance.statementIndex];
    if(!doc||statement?.kind!=="moduleInstance"||doc.statementIdByStatementIndex.get(instance.statementIndex)!==instance.statementId||
      doc.moduleSemanticAnalysis.instancesByStatementId.get(instance.statementId)!==instance)return;
    const definition=context.definitionFor(callee),defining=context.documentFor(callee.documentId);
    if(!definition||!defining||definition.statementId!==callee.localIdentity)return;
    const key=identityKey(callee);if(stack.has(key))return;
    const path=context.runtimePathForInstance(parentPath,instance),pathKey=JSON.stringify(path);
    if(seenPaths.has(pathKey))return;seenPaths.add(pathKey);
    const sourceInstancePath=[...parentSource,instance.statementId];
    if(key===identityKey(target))result.push({rootInstanceId:outer,rootScope,instanceId:instance.statementId,instanceDocumentId:identity.documentId,sourceInstancePath,runtimeInstancePath:path});
    const next=new Set(stack);next.add(key);
    for(const child of defining.moduleSemanticAnalysis.instances){
      if(child.callerModuleDefinitionIdentity?.documentId!==callee.documentId||child.callerModuleDefinitionIdentity.localIdentity!==callee.localIdentity||
          !definition.bodyStatementIds.includes(child.statementId))continue;
      const authored=defining.statements[child.statementIndex];
      const scope=authored&&authoredReferenceSlotOwnerFor(defining.statements,authored);
      if(scope?.kind!=="module"||defining.statementIdByStatementIndex.get(scope.definitionIndex)!==callee.localIdentity)continue;
      walk(child,outer,rootScope,path,sourceInstancePath,next);
    }
  };
  for(const instance of root.moduleSemanticAnalysis.instances){
    if(instance.identity?.documentId!==context.rootDocumentId||instance.callerModuleDefinitionIdentity)continue;
    const statement=parsed.statements[instance.statementIndex];
    const scope=statement&&authoredReferenceSlotOwnerFor(parsed.statements,statement);
    if((scope?.kind!=="file"&&(scope?.kind!=="example"||scope.exampleIndex!==example?.openerIndex))||root.statements[instance.statementIndex]!==statement)continue;
    walk(instance,instance.statementId,scope.kind,[],[],new Set());
  }
  return result;
};


export const staticExampleModuleOccurrencesFor=(context:ModuleRuntimeContext,target:DocumentQualifiedSemanticIdentity<StatementIdentity>)=>
  staticModuleOccurrencesFor(context,target).filter(row=>row.rootScope==="example").map(row=>({exampleInstanceId:row.rootInstanceId,runtimePath:row.runtimeInstancePath}));
