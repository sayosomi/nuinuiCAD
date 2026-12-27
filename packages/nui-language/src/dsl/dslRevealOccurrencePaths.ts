import type { CompiledDslDocument } from "./dslDocument";
import { exactModuleDefinitionRuntimePaths } from "./sourceOwnership";
import type { ModuleGeometryPropertySourceTarget, ModuleGeometrySourceTarget } from "./moduleSemanticTypes";

const uniquePaths = (paths: readonly (readonly string[])[]) => {
  const seen = new Set<string>();
  const result: string[][] = [];
  for (const path of paths) {
    const key = JSON.stringify(path);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push([...path]);
  }
  return result;
};

export type RevealOccurrencePath={source:readonly string[];runtime:readonly string[]};
export const semanticInstancePaths = (
  compiled: Pick<CompiledDslDocument,"statementMap"|"moduleSemanticAnalysis"|"sourceSemanticAnalysis"|"moduleMaterialization"> & Partial<Pick<CompiledDslDocument,"moduleRuntimeContext"|"statements">>,
  sourceStatementIndex: number,
  exact = false
): readonly RevealOccurrencePath[] | null => {
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const context=compiled.moduleRuntimeContext;
  const definitions = analysis?.definitions.filter((candidate) =>
    candidate.bodyStatements.some((body) => body.statementIndex === sourceStatementIndex) ||
    candidate.sourceExportEntries?.some(slot => slot.blockStatementIndex === sourceStatementIndex))??[];
  if(definitions.length>1)return null;
  const definition=definitions[0];
  if (!definition) return [{source:[],runtime:[]}];

  if(context){
    if(!context.valid||context.analysis.graph!==context.graph||
       definition.identity?.documentId!==context.rootDocumentId||definition.identity.localIdentity!==definition.statementId||
       !compiled.statementMap||compiled.moduleMaterialization?.rootDocumentId!==context.rootDocumentId)return null;
    const ownership={statementMap:compiled.statementMap,moduleMaterialization:compiled.moduleMaterialization,
      moduleRuntimeContext:context,statements:compiled.statements};
    return exactModuleDefinitionRuntimePaths(ownership,definition.identity);
  }
  const paths = compiled.moduleMaterialization?.executionStatements
    .filter((entry) =>
      entry.type === "moduleInstance" &&
      entry.origin?.moduleDefinitionStatementId === definition.statementId &&
      (!exact || (definition.identity
        ? entry.origin.moduleDefinitionIdentity?.documentId === definition.identity.documentId &&
          entry.origin.moduleDefinitionIdentity.localIdentity === definition.identity.localIdentity
        : analysis?.documentId === undefined || entry.origin.moduleDefinitionDocumentId === analysis.documentId)))
    .map((entry) => entry.instancePath) ?? [];
  return uniquePaths(paths).map(path=>({source:path,runtime:path}));
};

/** Only an actual generated public alias changes scalar operand selection.
 * Ordinary exported numeric operands retain containing-drawable behavior. */
export const isGeneratedPublicScalarOperand=(compiled:CompiledDslDocument,sourceIndex:number,
  target:ModuleGeometryPropertySourceTarget|ModuleGeometrySourceTarget|null|undefined):boolean=>{
  if(target?.kind!=="deferredModuleExport"&&target?.kind!=="deferredModuleExportProperty")return false;
  const paths=semanticInstancePaths(compiled,sourceIndex,true);
  return !!paths?.some(row=>compiled.moduleGeometryRuntime?.resolvePublishedGeometryInput?.(target,row.runtime)?.input.kind==="forGroupOccurrenceSource");
};
