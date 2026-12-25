import { classifyDslCaretHit } from "./dslCaretTarget";
import { authoredConstructionInputInterface, constructionInputMetadata } from "./dslConstructionInputMetadata";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import type { CompiledDslDocument } from "./dslDocument";
import { sourceTypedElementSites } from "./dslSourceTypedSites";
import { moduleGeometryConstructionReferenceSites } from "./moduleGeometryConstructionReferenceSites";
import { parseDslAuthoredConstructionInputReference, parseDslSourceReference, type DslReferencePath } from "./dslReferenceTokens";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import { scopeChain } from "../scalars/lexicalScopeIndex";
import { resolveSourceLexicalPath, sameSourceLexicalDeclaration } from "./sourceLexicalNamespaceIndex";

/** A reflected geometry operand is named by its construction owner, not by
 * the resulting drawable or the supplied point. Reuse the exact compiler
 * reference site and common authored argument metadata for all direct pure
 * construction owners. Indexed/generative owners retain their own proof. */
export const constructionInputSpellingSiteAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, index: number, caret: number
) => {
  const use=compiled.statements[index], map=compiled.statementMap, namespace=compiled.sourceLexicalNamespace;
  const analysis=compiled.moduleSemanticAnalysis??compiled.sourceSemanticAnalysis;
  const id=map?.statementIdByStatementIndex?.get(index), scopeId=namespace?.scopeIndex.scopeOfStatement.get(index);
  if(!use||!map||!namespace||!analysis?.stagedRootScalarReferenceRoles||!id||!scopeId||
    map.statementIndexByStatementId?.get(id)!==index||
    !source.normalizedSource.slice(use.documentRange.from,use.documentRange.to).includes("#input#")||
    !authoredConstructionInputInterface(use))return null;
  const chain=scopeChain(namespace.scopeIndex,scopeId);
  // This route is for ordinary authored scopes only. Do not turn a
  // generated occurrence into a source template or escape a Module body.
  let closedScopeId:string|undefined;
  for(const scopeId of chain){
    const scope=namespace.scopeIndex.scopes.get(scopeId);
    if(scope?.kind==="module"){closedScopeId=scopeId;break;}
    if(scope?.kind==="root")break;
    if(scope?.kind!=="namespace")return null;
  }
  const sites=sourceTypedElementSites(compiled,id);
  if(sites.status!=="ready")return null;
  const value=analysis.geometryValuesByStatementId.get(id);
  const geometry=value?.construction?moduleGeometryConstructionReferenceSites(value.construction):sites.geometry;
  const hits=geometry.flatMap(site=>{
    const reference=site.reference,target=reference.target;
    if(site.runtimeOnly||reference.resolution!=="resolved"||target?.kind!=="constructionInput"||
       (!target.sourceTarget&&!target.coordinate)||!reference.nameSpan)return [];
    const name=exactPhysicalSpan(compiled.spans,use,reference.nameSpan);
    const full=exactPhysicalSpan(compiled.spans,use,reference.span);
    const range=name?.segments[0], whole=full?.segments[0];
    if(!range||!whole||name?.sourceRevision!==source.sourceRevision||full?.sourceRevision!==source.sourceRevision||
       name.segments.length!==1||full.segments.length!==1||range.from!==whole.from||
       classifyDslCaretHit(range,caret,source.normalizedSource.length)==="none")return [];
    return [{reference,target,range,whole}];
  });
  if(hits.length!==1)return null;
  const {reference,target,range,whole}=hits[0]!;
  const text=source.normalizedSource;
  const selector=parseDslAuthoredConstructionInputReference(reference.source);
  if(!selector||selector.occurrenceIndex!==null||selector.property!=="input."+target.argument||
     selector.pathRange.start!==0||selector.pathRange.end!==range.to-range.from||
     text.slice(whole.from,whole.to)!==reference.source||text.slice(range.to,whole.to)!=="#input#"+target.argument)return null;
  const read=parseDslSourceReference(text.slice(range.from,range.to));
  if(read.kind!=="valid"||read.reference.pathText!==text.slice(range.from,range.to)||
     read.reference.property!==null||read.reference.occurrenceIndex!==null)return null;
  const lookup=resolveSourceLexicalPath(namespace,index,read.reference.path);
  if(lookup.kind!=="resolved")return null;
  const declaration=lookup.declaration;
  // Leave the existing drawable/indexed route unchanged. A direct const
  // owner has no runtime element ID and must never fabricate one.
  if(declaration.statement.kind!=="typedDeclaration"||
     declaration.statementId!==target.ownerStatementId||declaration.statementIndex!==target.ownerStatementIndex||
     map.statementIdByStatementIndex?.get(declaration.statementIndex)!==declaration.statementId)return null;
  const metadata=constructionInputMetadata(declaration.statement,target.argument);
  if(metadata.kind!=="geometry"||metadata.parameterKey!==target.parameterKey||
     metadata.interfaceType!==target.interfaceType||!metadata.authored)return null;
  const candidateProof=(path:DslReferencePath)=>{
    if(path.absolute&&(closedScopeId!==undefined||text[range.from-1]===":"))return false;
    const next=resolveSourceLexicalPath(namespace,index,path);
    return next.kind==="resolved"&&sameSourceLexicalDeclaration(next.declaration,declaration);
  };
  return {reference:read.reference,range,declaration,closedScopeId,terminalNamespace:undefined,candidateProof};
};
