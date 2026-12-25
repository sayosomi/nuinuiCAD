import { compileDslDocument,sourceInterpretationFor,type CompiledDslDocument } from "../dsl/dslDocument";
import { parseDslSnapshot } from "../dsl/dslParser";
import { untouchedBezierKnotIdsForCandidate } from "./bezierKnotReconciliation";
import { prepareSourceSemanticGraphCandidate } from "./sourceSemanticRenameCandidate";

/** Compile one counterfactual authored edit with the same statement roster,
 * exact saved graph, and only compiler-proven untouched knot identities.
 * Operation-specific semantic, diagnostic, and runtime proof is still
 * required before the candidate may be committed. */
export const compileAuthoredSourceOperationCandidate=(
  source:string,before:CompiledDslDocument,
  translateUntouchedRange:(from:number,to:number)=>{from:number;to:number}|null
):CompiledDslDocument|null=>{
  const ids=before.statementMap?.statementIdByStatementIndex;
  const revision=before.spans.sourceMap.sourceRevision+1;
  if(!ids||!Number.isSafeInteger(revision))return null;
  const interpretation=sourceInterpretationFor(before);
  const graph=before.moduleRuntimeContext?prepareSourceSemanticGraphCandidate(source,before,ids):null;
  if(before.moduleRuntimeContext&&!graph?.context.valid)return null;
  const sourceRevision=graph?.sourceRevision??revision;
  const preparsed=graph?.parsed??parseDslSnapshot({normalizedSource:source,sourceRevision},
    interpretation.stagedRootScalarReferenceRoles,interpretation.namespaceTransition);
  return compileDslDocument(source,{...interpretation,preparsed,sourceRevision,assignedStatementIds:ids,
    assignedIntermediateIds:untouchedBezierKnotIdsForCandidate(before,source,preparsed.statements,ids,translateUntouchedRange),
    ...(graph?{moduleRuntimeContext:graph.context}:{})});
};
