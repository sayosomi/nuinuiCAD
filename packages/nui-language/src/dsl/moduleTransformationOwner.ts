import type { DslSourceReference } from "./dslReferenceTokens";
import { resolveSourceLexicalPath, type SourceLexicalNamespaceIndex } from "./sourceLexicalNamespaceIndex";
import type { ModuleSemanticAnalysis } from "./moduleSemanticTypes";
import type { ModuleMaterialization } from "./moduleMaterialization";
import type { ModuleRuntimeContext } from "./moduleRuntimeContext";

const sameStatementPath=(left:readonly string[],right:readonly string[])=>
  left.length===right.length&&left.every((value,index)=>value===right[index]);

/** The compiler and Pick use the same root public Member transformation
 * owner resolution. Runtime owners are never reconstructed from names. */
export const moduleQualifiedOwnerFor = ({
  target,
  statementIndex,
  sourceNamespace,
  moduleSemanticAnalysis,
  materialization,
  moduleRuntimeContext,
  runtime
}: {
  target: DslSourceReference;
  statementIndex: number;
  sourceNamespace?: SourceLexicalNamespaceIndex;
  moduleSemanticAnalysis: ModuleSemanticAnalysis;
  materialization: ModuleMaterialization;
  moduleRuntimeContext?: ModuleRuntimeContext;
  runtime: boolean;
}) => {
  if (!sourceNamespace) return undefined;
  const postfix = target.postfix?.[0];
  const member = postfix?.kind === "member" ? postfix.name : undefined;
  const segments = target.path.segments;
  if (!member && (segments.length < 2 || target.postfix)) return undefined;
  const instanceLookup = member
    ? resolveSourceLexicalPath(sourceNamespace, statementIndex, target.path, { authoredRolePath: true })
    : resolveSourceLexicalPath(sourceNamespace, statementIndex, {
        absolute: target.path.absolute, segments: segments.slice(0, -1)
      });
  if (instanceLookup.kind !== "resolved" || instanceLookup.declaration.kind !== "moduleInstance") return undefined;
  const instance = moduleSemanticAnalysis.instancesByStatementId.get(instanceLookup.declaration.statementId);
  if (!instance?.callee) return undefined;
  const definition = moduleRuntimeContext?.definitionFor(instance.callee.definitionIdentity)
    ?? moduleSemanticAnalysis.definitionsByStatementId.get(instance.callee.definitionStatementId);
  const exported = definition?.exports.find((candidate) =>
    candidate.kind === "geometry" && candidate.name === (member ?? segments.at(-1))
  );
  if (!definition || !exported || exported.kind !== "geometry") return undefined;
  const entry = materialization.executionStatements.find((candidate) =>
    candidate.origin?.kind === "moduleBody" &&
    sameStatementPath(candidate.instancePath, [instance.statementId]) &&
    candidate.sourceStatementIndex === exported.exportedStatementIndex
  );
  if (!entry) return undefined;
  const id = runtime ? entry.runtimeElementId : entry.sourceStatementId;
  return id ? { id, instanceStatementIndex: instance.statementIndex } : undefined;
};
