import { selectDslCaretTarget } from "./dslCaretTarget";
import type { CompiledDslDocument } from "./dslDocument";
import { referenceSpellingCandidateEdits } from "./dslReferenceSpellingCandidates";
import type { DslGeometrySetSelector } from "./dslTypes";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import { resolveSourceLexicalPathSegments, sameSourceLexicalDeclaration, sourceAbsoluteRootScope, sourceNamedScopePath } from "./sourceLexicalNamespaceIndex";

/** Reuse the ordered compiler-owned Group/apply plans. Only a path with the
 * same resolved declaration (and hence the same membership/attribute role)
 * may be rewritten; no re-enumeration of members during an editor query. */
export const geometrySetReferenceSpellingEdits = (
  source:SourceSnapshot,compiled:CompiledDslDocument,useIndex:number,caret:number
) => {
  const use=compiled.statements[useIndex],map=compiled.statementMap,ns=compiled.sourceLexicalNamespace;
  if(!ns||!map||map.sourceRevision!==source.sourceRevision||use?.sourceRevision!==source.sourceRevision||
    (use.kind!=="geometrySet"&&use.kind!=="geometrySetApply"))return {};
  const id=map.statementIdByStatementIndex?.get(useIndex);
  if(!id||map.statementIndexByStatementId?.get(id)!==useIndex)return {};
  type Operand={selector:DslGeometrySetSelector;segmentStatements:readonly string[];targetId:string;role:"target"|"layer"|"style"};
  let operands:Operand[];
  if(use.kind==="geometrySet"){
    const plan=ns.geometrySetPlans?.get(id);
    if(!plan||plan.status!=="ready"||plan.groupStatementIndex!==useIndex||plan.selectors.length!==use.selectors.length)return {};
    operands=plan.selectors.flatMap((entry,index)=>entry.selector===use.selectors[index]&&
      !entry.publicMember&&!entry.selector.reference.postfix?.length
      ? [{selector:entry.selector,segmentStatements:entry.segmentStatements,targetId:entry.targetStatementId,role:"target"}]:[]);
  }else{
    const plan=ns.geometrySetApplyPlans?.get(id);
    if(plan?.status!=="ready"||plan.statementId!==id||plan.statementIndex!==useIndex||plan.operands.length!==use.attributes.length+1)return {};
    operands=plan.operands.flatMap(operand=>{
      const authored=operand.role==="target"?use.target:use.attributes.find(attr=>attr.role===operand.role)?.selector;
      return operand.selector===authored&&operand.declarationStatementIndex!==null
        ? [{selector:operand.selector,segmentStatements:operand.segmentStatements,targetId:operand.declarationStatementId,role:operand.role}]:[];
    });
  }
  const hits=operands.flatMap(operand=>{
    const span=operand.selector.pathPhysicalSpan;
    const range=span?.segments[0];
    if(!range||span?.sourceRevision!==source.sourceRevision||span.segments.length!==1||
      source.normalizedSource.slice(range.from,range.to)!==operand.selector.reference.pathText)return [];
    return [{span:range,operand}];
  });
  const found=selectDslCaretTarget(hits,caret,source.normalizedSource.length);
  if(!found)return {};
  const {operand,span:range}=found;
  const reference=operand.selector.reference;
  const terminalNamespace=operand.role==="target"?undefined:operand.role;
  const options={authoredRolePath:true as const,terminalNamespace};
  const proof=resolveSourceLexicalPathSegments(ns,useIndex,reference.path,options);
  const declaration=proof.lookup.kind==="resolved"?proof.lookup.declaration:null;
  if(!declaration||declaration.statementId!==operand.targetId||
    proof.segments.length!==operand.segmentStatements.length||
    proof.segments.some((segment,i)=>segment.statementId!==operand.segmentStatements[i])||
    map.statementIndexByStatementId?.get(declaration.statementId)!==declaration.statementIndex)return {};
  const boundary=sourceAbsoluteRootScope(ns,useIndex);
  if(!boundary)return {};
  const groups=sourceNamedScopePath(compiled.statements,ns,declaration.scopeId,boundary);
  if(!groups)return {};
  return referenceSpellingCandidateEdits({source,range,expectedText:reference.pathText,
    segments:[...groups,declaration.name],expansionAbsolute:true,proveCandidate:candidate=>{
      if(terminalNamespace==="layer"&&!candidate.absolute&&candidate.segments.length===1&&candidate.segments[0]==="default")return false;
      const next=resolveSourceLexicalPathSegments(ns,useIndex,candidate,options);
      return next.lookup.kind==="resolved"&&sameSourceLexicalDeclaration(next.lookup.declaration,declaration);
    }});
};
