import type { ParseDslResult } from "./dslTypes";
import type { ModuleRuntimeContext } from "./moduleRuntimeContext";
import { authoredReferenceSlotOwnerFor } from "./sourceOwnership";

/** One exact authored Module call authority for geometry and scalar
 * argument operations. Runtime occurrence scope is operation-specific. */
export const moduleCallSourceAuthority=(authored:ParseDslResult,context:ModuleRuntimeContext,statementIndex:number)=>{
  const { graph, analysis, rootDocumentId } = context;
  const root = context.documentFor(rootDocumentId);
  const source = graph.rootSource;
  if (!graph.valid || analysis.graph !== graph || graph.rootDocumentId !== rootDocumentId ||
      !root || root.source !== source || source.normalizedSource !== authored.sourceMap.source ||
      source.sourceRevision !== authored.sourceRevision) return null;
  const statement = authored.statements[statementIndex];
  if (!statement || statement.kind !== "moduleInstance" || root.statements[statementIndex] !== statement||
      !authoredReferenceSlotOwnerFor(authored.statements,statement)) return null;
  const statementId = root.statementIdByStatementIndex.get(statementIndex);
  if (!statementId) return null;
  const instance = root.moduleSemanticAnalysis.instancesByStatementId.get(statementId);
  if (!instance || instance.statementIndex !== statementIndex ||
      instance.identity?.documentId !== rootDocumentId || instance.identity.localIdentity !== statementId ||
      instance.calleeResolution !== "resolved") return null;
  const imported = instance.authoredCalleeImport;
  const callee = instance.callee;
  const definitionId = callee?.definitionIdentity;
  if (!definitionId) return null;
  const defining = context.documentFor(definitionId.documentId);
  const location = callee.definitionLocation;
  if (definitionId.documentId === rootDocumentId) {
    if (imported || defining !== root || location?.source.kind !== "root-current" ||
        location.source.documentId !== rootDocumentId || location.source.sourceRevision !== source.sourceRevision ||
        root.statementIdByStatementIndex.get(callee.definitionStatementIndex) !== definitionId.localIdentity ||
        root.statements[callee.definitionStatementIndex]?.kind !== "moduleDefinition") return null;
  } else if (!imported || defining?.source.kind !== "dependency-saved" || location?.source.kind !== "dependency-saved" ||
      location.source.documentId !== defining.source.documentId ||
      location.source.savedSourceFingerprint !== defining.source.savedSourceFingerprint ||
      graph.dependencyFingerprints.get(definitionId.documentId) !== defining.source.savedSourceFingerprint ||
      !graph.edges.some(edge => edge.status === "resolved" && edge.importerDocumentId === rootDocumentId &&
        edge.importIdentity.localIdentity === imported.statementId && edge.targetDocumentId === definitionId.documentId)) return null;
  const definition = context.definitionFor(definitionId);
  if (!definition || definition.statementId !== definitionId.localIdentity) return null;

  return {graph,root,source,statement,statementId,instance,definitionId,definition};
};
