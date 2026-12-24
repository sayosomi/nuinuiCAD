import { sourceOperationGraphRootForSnapshot } from "../document/sourceOperationAuthority";
import { selectDslCaretTarget } from "./dslCaretTarget";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import type { CompiledDslDocument } from "./dslDocument";
import { referenceSpellingCandidateEdits } from "./dslReferenceSpellingCandidates";
import { formatDslReferencePath, parseDslSourceReference, type DslReferencePath } from "./dslReferenceTokens";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import { resolveSourceLexicalDeclaration, resolveSourceLexicalPath, sameSourceLexicalDeclaration, sourceAbsoluteRootScope, sourceNamedScopePath } from "./sourceLexicalNamespaceIndex";

/** A checked local instance-view type is a reference to its nominal Module
 * definition, not a receiver expression. Keep the actual compiler identity
 * and use the same header lookup rules for each candidate. */
export const instanceViewReferenceSpellingEdits=(
  source:SourceSnapshot,compiled:CompiledDslDocument,useIndex:number,caret:number
)=>{
  const use=compiled.statements[useIndex],map=compiled.statementMap,ns=compiled.sourceLexicalNamespace;
  const analysis=compiled.moduleSemanticAnalysis??compiled.sourceSemanticAnalysis;
  if(use?.kind!=="moduleDefinition"||use.sourceRevision!==source.sourceRevision||
    !map||map.sourceRevision!==source.sourceRevision||!ns||!analysis)return null;
  const id=map.statementIdByStatementIndex?.get(useIndex);
  const owner=id?analysis.definitionsByStatementId.get(id):undefined;
  if(!id||owner?.statementIndex!==useIndex||map.statementIndexByStatementId?.get(id)!==useIndex)return null;
  const runtime=compiled.moduleRuntimeContext?sourceOperationGraphRootForSnapshot(compiled,source):null;
  if(runtime&&runtime.status!=="ready")return null;
  const root=runtime?.rootDocument;
  if(root&&(root.documentId!==analysis.documentId||root.statementIdByStatementIndex.get(useIndex)!==id))return null;
  const hit=selectDslCaretTarget(owner.parameters.flatMap(parameter=>{
    const authored=use.parameters[parameter.parameterIndex]?.instanceViewReference;
    const nominal=parameter.instanceViewType;
    if(!authored||!nominal||parameter.definitionStatementId!==id||
      (nominal.definitionIdentity&&nominal.definitionIdentity.documentId!==analysis.documentId))return [];
    const physical=exactPhysicalSpan(compiled.spans,use,authored.nameSpan);
    const span=physical?.segments[0];
    return span&&physical.sourceRevision===source.sourceRevision&&physical.segments.length===1&&
      source.normalizedSource.slice(span.from,span.to)===authored.name?[{span,authored,nominal}]:[];
  }),caret,source.normalizedSource.length);
  if(!hit)return null;
  const {span:range,authored,nominal}=hit;
  const parsed=parseDslSourceReference(authored.name);
  if(parsed.kind!=="valid"||parsed.reference.pathText!==authored.name||parsed.reference.path.moduleBody)return {};
  const resolve=(path:DslReferencePath)=>{
    // Module header callee resolution uses the qualified path reader for
    // multiple segments, otherwise the exact authored bare-name lookup.
    const proof=path.segments.length>1?resolveSourceLexicalPath(ns,useIndex,path)
      :resolveSourceLexicalDeclaration(ns,useIndex,formatDslReferencePath(path));
    return proof.kind==="resolved"?proof.declaration:null;
  };
  const declaration=resolve(parsed.reference.path);
  const definition=analysis.definitionsByStatementId.get(nominal.definitionStatementId);
  if(!declaration||declaration.kind!=="moduleDefinition"||declaration.statementId!==nominal.definitionStatementId||
    nominal.definitionIdentity&&nominal.definitionIdentity.localIdentity!==declaration.statementId||
    definition?.statementIndex!==declaration.statementIndex||
    map.statementIndexByStatementId?.get(declaration.statementId)!==declaration.statementIndex||
    (root&&root.statementIdByStatementIndex.get(declaration.statementIndex)!==declaration.statementId))return {};
  const boundary=sourceAbsoluteRootScope(ns,useIndex);
  const parents=boundary?sourceNamedScopePath(compiled.statements,ns,declaration.scopeId,boundary):null;
  if(!parents)return {};
  return referenceSpellingCandidateEdits({source,range,expectedText:authored.name,
    segments:[...parents,declaration.name],expansionAbsolute:true,
    proveCandidate:candidate=>sameSourceLexicalDeclaration(resolve(candidate),declaration)});
};
