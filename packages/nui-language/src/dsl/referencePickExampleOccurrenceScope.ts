import type { DocumentQualifiedSemanticIdentity } from "../document/multiDocumentPrimitives";
import type { StatementIdentity } from "../document/statementIdentity";
import type { ModuleRuntimeContext } from "./moduleRuntimeContext";
import type { ModuleInstanceSemantic } from "./moduleSemanticTypes";
import { authoredReferenceSlotOwnerFor } from "./sourceOwnership";
import { provenRootExampleBoundary } from "./exampleSourceProjection";

export type StaticExampleModuleOccurrence = {
  exampleInstanceId: string;
  runtimePath: readonly string[];
};

/** Enumerate exact static Example call paths from the graph's authored
 * instance identities. Groups add no runtime hop; each nested Module does.
 * No evaluation/native row, name, or display order supplies an occurrence. */
export const staticExampleModuleOccurrencesFor = (context:ModuleRuntimeContext,
  target:DocumentQualifiedSemanticIdentity<StatementIdentity>):readonly StaticExampleModuleOccurrence[]=>{
  if(!context.graph.valid||context.analysis.graph!==context.graph)return [];
  const root=context.documentFor(context.rootDocumentId),parsed=context.graph.nodes.get(context.rootDocumentId)?.artifact.parsed;
  const example=parsed&&provenRootExampleBoundary(parsed);
  if(!root||!parsed||!example)return [];
  const result:StaticExampleModuleOccurrence[]=[];
  const seenPaths=new Set<string>();
  const identityKey=(identity:DocumentQualifiedSemanticIdentity<StatementIdentity>)=>JSON.stringify([identity.documentId,identity.localIdentity]);
  const walk=(instance:ModuleInstanceSemantic,outer:string,parentPath:readonly string[],stack:ReadonlySet<string>)=>{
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
    if(key===identityKey(target))result.push({exampleInstanceId:outer,runtimePath:path});
    const next=new Set(stack);next.add(key);
    for(const child of defining.moduleSemanticAnalysis.instances){
      if(child.callerModuleDefinitionIdentity?.documentId!==callee.documentId||child.callerModuleDefinitionIdentity.localIdentity!==callee.localIdentity||
          !definition.bodyStatementIds.includes(child.statementId))continue;
      const authored=defining.statements[child.statementIndex];
      const scope=authored&&authoredReferenceSlotOwnerFor(defining.statements,authored);
      if(scope?.kind!=="module"||defining.statementIdByStatementIndex.get(scope.definitionIndex)!==callee.localIdentity)continue;
      walk(child,outer,path,next);
    }
  };
  for(const instance of root.moduleSemanticAnalysis.instances){
    if(instance.identity?.documentId!==context.rootDocumentId||instance.callerModuleDefinitionIdentity)continue;
    const statement=parsed.statements[instance.statementIndex];
    const scope=statement&&authoredReferenceSlotOwnerFor(parsed.statements,statement);
    if(scope?.kind!=="example"||scope.exampleIndex!==example.openerIndex||root.statements[instance.statementIndex]!==statement)continue;
    walk(instance,instance.statementId,[],new Set());
  }
  return result;
};
