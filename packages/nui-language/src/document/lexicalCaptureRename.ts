import { createRenameSemanticOccurrenceIndex } from "./graphAliasOccurrences";
import { compileDslDocument, sourceInterpretationFor, type CompiledDslDocument } from "../dsl/dslDocument";
import { dslSemanticIdentityKey, dslSemanticOccurrenceSet, semanticIdentityForModuleTarget, type DslSemanticIdentity, type DslSemanticOccurrence } from "../dsl/dslSemanticOccurrenceIndex";
import { formatDslName, isAuthoredDslName } from "../dsl/dslTokens";
import { formatDslReferencePath } from "../dsl/dslReferenceTokens";
import { lexicalReferencePathToDeclaration, resolveSourceLexicalPath, sourceDeclarationsInNamespace, sourceNamespaceForKind } from "../dsl/sourceLexicalNamespaceIndex";
import { prepareSourceSemanticGraphCandidate, compileSourceSemanticRenameCandidate } from "./sourceSemanticRenameCandidate";
import { equivalentRenameDiagnostics, moduleSemanticStableFingerprint, shorthandRenameReplacement } from "./moduleSemanticRenameAnalysis";
import { lexicalDeclarationOccurrence, lexicalQualificationOptions, lexicalQualificationUseIndex, semanticRenameOccurrencesRemainStable, type RenameQualification } from "./semanticRenameOccurrenceProof";
import { exactRenameEditsCoverOccurrences, exactRenameEditsMatchSource, type ExactRenameEdit } from "./typedRenameSplice";
import { validateRenameReferenceStability } from "./renameAnalysis";
import { createModuleSemanticRangeIndex, moduleExportShorthandSlotAt, moduleShorthandParameterTargetAt } from "../dsl/moduleSemanticEditor";

const applyEdits=(source:string,edits:readonly ExactRenameEdit[])=>[...edits].sort((a,b)=>b.from-a.from).reduce((text,edit)=>text.slice(0,edit.from)+edit.newText+text.slice(edit.to),source);
const sameMap=<T>(before:ReadonlyMap<number,T>|undefined,after:ReadonlyMap<number,T>|undefined)=>
  !!before&&!!after&&before.size===after.size&&[...before].every(([key,value])=>after.get(key)===value);

/** The ordinary rename analysis first decides eligibility. On a reference
 * resolution change or failed hypothetical candidate, this shared planner
 * must independently prove lexical capture and the complete qualified edit.
 * It never grants eligibility to a previously unavailable/colliding rename. */
export const planLexicalCaptureRenameWithWitnesses=(
  before:CompiledDslDocument,identity:DslSemanticIdentity,oldName:string,newName:string
):{edits:readonly ExactRenameEdit[];qualifications:readonly RenameQualification[]}|null=>{
  const source=before.spans.sourceMap.source;
  const namespace=before.sourceLexicalNamespace;
  const map=before.statementMap;
  const ids=map?.statementIdByStatementIndex;
  if(!namespace||!map||!ids||!before.document||!isAuthoredDslName(newName.trim()))return null;
  const name=formatDslName(newName.trim());
  if(name===oldName)return null;
  const index=createRenameSemanticOccurrenceIndex(before);
  const selection=dslSemanticOccurrenceSet(index,identity);
  if(selection.status!=="ready")return null;
  const selectedKey=dslSemanticIdentityKey(identity);
  const byRange=new Map<string,DslSemanticOccurrence[]>();
  for(const occurrence of index.occurrences){
    const range=`${occurrence.from}:${occurrence.to}`;
    const items=byRange.get(range);
    if(items)items.push(occurrence);else byRange.set(range,[occurrence]);
  }
  const lexicalOwners=new Map<string,typeof namespace.allDeclarations[number]|null>();
  for(const declaration of namespace.allDeclarations){
    const token=lexicalDeclarationOccurrence(declaration,index,byRange);
    if(!token)continue;
    const key=dslSemanticIdentityKey(token.identity);
    lexicalOwners.set(key,lexicalOwners.has(key)?null:declaration);
  }
  const target=lexicalOwners.get(selectedKey);
  if(!target||target.name!==oldName||
      ((target.statement.kind==="moduleDefinition"||target.statement.kind==="recordDefinition")&&target.statement.exported))return null;
  if(sourceDeclarationsInNamespace(namespace.declarationsByScopeAndName.get(target.scopeId)?.get(name)??[],sourceNamespaceForKind(target.kind))
      .some(declaration=>declaration.statementId!==target.statementId))return null;
  // The existing shorthand serializer preserves the independent label. A
  // qualified backing reader can use the same split before the path proof.
  let moduleIndex:ReturnType<typeof createModuleSemanticRangeIndex>|undefined;
  const spellOccurrence=(occurrence:DslSemanticOccurrence,text:string,newText:string):string|null=>{
    const range={from:occurrence.from,to:occurrence.to};
    const overlaps=byRange.get(`${range.from}:${range.to}`)??[];
    if(overlaps.length===1)return newText;
    if(overlaps.length!==2||occurrence.kind!=="reference")return null;
    const label=moduleExportShorthandSlotAt(before,range.from,range.to)??moduleShorthandParameterTargetAt(before,range.from,range.to);
    const labelIdentity=label&&semanticIdentityForModuleTarget(before,label);
    const key=dslSemanticIdentityKey(occurrence.identity);
    if(!labelIdentity||dslSemanticIdentityKey(labelIdentity)===key)return null;
    moduleIndex??=createModuleSemanticRangeIndex(before);
    const tokens=moduleIndex.tokens.filter(token=>{
      if(token.from!==range.from||token.to!==range.to)return false;
      const identity=semanticIdentityForModuleTarget(before,token.target);
      return identity&&dslSemanticIdentityKey(identity)===key;
    });
    if(tokens.length!==1)return null;
    return shorthandRenameReplacement(source,before,moduleIndex,tokens[0]!,tokens[0]!.target,text,newText)?.newName??null;
  };
  const edits=new Map<string,ExactRenameEdit>();
  for(const occurrence of selection.occurrences){
    const {from,to}=occurrence;
    if(source.slice(from,to)!==oldName)return null;
    const newText=spellOccurrence(occurrence,oldName,name);
    if(newText===null)return null;
    edits.set(`${from}:${to}`,{from,to,expectedText:oldName,newText});
  }
  const primary=[...edits.values()];
  if(!exactRenameEditsCoverOccurrences(source,primary,selection.occurrences))return null;
  const aliasRename=target.kind==="import"?{statementId:target.statementId,name}:undefined;
  const compile=(text:string)=>before.moduleRuntimeContext?compileSourceSemanticRenameCandidate(text,before,aliasRename):compileDslDocument(text,{
    ...sourceInterpretationFor(before),sourceRevision:before.spans.sourceMap.sourceRevision+1,
    assignedStatementIds:ids,assignedElementIds:map.elementIdByStatementIndex
  });
  const provisional=applyEdits(source,primary);
  const candidateNamespace=before.moduleRuntimeContext?prepareSourceSemanticGraphCandidate(provisional,before,ids,aliasRename)?.namespace
    :compile(provisional)?.sourceLexicalNamespace;
  if(!candidateNamespace||candidateNamespace.diagnostics.some(diagnostic=>diagnostic.severity==="error"))return null;
  const qualifications:RenameQualification[]=[];
  for(const occurrence of index.occurrences){
    if(occurrence.kind!=="reference")continue;
    const key=dslSemanticIdentityKey(occurrence.identity),text=source.slice(occurrence.from,occurrence.to);
    const afterName=key===selectedKey?name:text;
    if(afterName!==name)continue;
    const declaration=lexicalOwners.get(key);
    if(!declaration)continue;
    // For an already-qualified path, the leading lexical owner is itself a
    // canonical reference; changing that prefix is sufficient. The complete
    // candidate proof below rejects any unhandled captured member/role.
    if(source.slice(occurrence.from-2,occurrence.from)==="::"||[".","#"].includes(source[occurrence.from-1]??""))continue;
    const use=lexicalQualificationUseIndex(before,occurrence);
    if(use===null)continue;
    const options=lexicalQualificationOptions(declaration);
    const prior=resolveSourceLexicalPath(namespace,use,{absolute:false,segments:[text]},options);
    if(prior.kind!=="resolved"||prior.declaration.statementId!==declaration.statementId)continue;
    const next=resolveSourceLexicalPath(candidateNamespace,use,{absolute:false,segments:[afterName]},options);
    if(next.kind==="resolved"&&next.declaration.statementId===declaration.statementId)continue;
    const qualified=lexicalReferencePathToDeclaration(candidateNamespace,use,declaration.statementId,options);
    if(!qualified||(!qualified.path.absolute&&qualified.path.segments.length<2))return null;
    const spelling=formatDslReferencePath(qualified.path);
    const single=byRange.get(`${occurrence.from}:${occurrence.to}`)?.length===1;
    const qualifiedText=(single&&qualified.path.absolute&&source[occurrence.from-1]===":"?" ":"")+spelling;
    const newText=spellOccurrence(occurrence,text,qualifiedText);
    if(newText===null)return null;
    edits.set(`${occurrence.from}:${occurrence.to}`,{from:occurrence.from,to:occurrence.to,expectedText:text,newText});
    qualifications.push({from:occurrence.from,to:occurrence.to,declarationStatementId:declaration.statementId});
  }
  if(!qualifications.length)return null;
  const ordered=[...edits.values()].sort((a,b)=>a.from-b.from||a.to-b.to);
  const expectedRanges=new Map(selection.occurrences.map(({from,to})=>[`${from}:${to}`,{from,to}]));
  for(const {from,to} of qualifications)expectedRanges.set(`${from}:${to}`,{from,to});
  if(!exactRenameEditsMatchSource(source,ordered)||!exactRenameEditsCoverOccurrences(source,ordered,[...expectedRanges.values()]))return null;
  const candidate=compile(applyEdits(source,ordered));
  if(!candidate?.document||!candidate.statementMap||!sameMap(ids,candidate.statementMap.statementIdByStatementIndex)||
      !sameMap(map.elementIdByStatementIndex,candidate.statementMap.elementIdByStatementIndex)||
      !equivalentRenameDiagnostics(before,candidate)||
      moduleSemanticStableFingerprint(before)!==moduleSemanticStableFingerprint(candidate)||
      !semanticRenameOccurrencesRemainStable(before,candidate,ordered,qualifications,createRenameSemanticOccurrenceIndex))return null;
  if(identity.kind==="element"&&validateRenameReferenceStability({before,after:candidate}).verdict!=="ok")return null;
  return {edits:ordered,qualifications};
};

export const planLexicalCaptureRename=(before:CompiledDslDocument,identity:DslSemanticIdentity,oldName:string,newName:string)=>
  planLexicalCaptureRenameWithWitnesses(before,identity,oldName,newName)?.edits??null;
