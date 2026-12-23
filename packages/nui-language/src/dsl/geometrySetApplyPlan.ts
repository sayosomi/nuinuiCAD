import { scopeChain } from "../scalars/lexicalScopeIndex";
import type { DslDiagnostic, DslGeometrySetSelector, DslStatement } from "./dslTypes";
import {
  DEFAULT_SOURCE_LAYER_ID, resolveSourceLexicalPathSegments,
  type SourceLexicalNamespaceIndex
} from "./sourceLexicalNamespaceIndex";

export type GeometrySetApplyResolvedOperand = {
  role:"target"|"layer"|"style";
  selector:DslGeometrySetSelector;
  /** The same canonical source path proof used by ordinary references. */
  segmentStatements:readonly string[];
  declarationStatementId:string;
  declarationStatementIndex:number|null;
};
export type GeometrySetApplySourcePlan = {
  statementId:string;
  statementIndex:number;
  status:"ready"|"invalid";
  operands:readonly GeometrySetApplyResolvedOperand[];
};

/** Keep authored application facts independent of effective drawable
 * attributes. Each consumer uses this plan and the canonical Group selection
 * instead of resolving an apply spelling again. */
export const buildGeometrySetApplyPlans = (
  statements:readonly DslStatement[],
  statementIds:ReadonlyMap<number,string>,
  namespace:SourceLexicalNamespaceIndex
):{plans:ReadonlyMap<string,GeometrySetApplySourcePlan>;diagnostics:readonly DslDiagnostic[]}=>{
  const plans=new Map<string,GeometrySetApplySourcePlan>();
  const diagnostics:DslDiagnostic[]=[];
  for(const [statementIndex,statement] of statements.entries()){
    if(statement.kind!=="geometrySetApply"||!namespace.scopeIndex.scopeOfStatement.has(statementIndex))continue;
    const statementId=statementIds.get(statementIndex);
    if(!statementId)throw Error("geometrySetApply: missing canonical statement identity");
    const operands:GeometrySetApplyResolvedOperand[]=[];
    let invalid=false;
    const report=(selector:DslGeometrySetSelector,role:GeometrySetApplyResolvedOperand["role"],crossControl=false)=>{
      invalid=true;
      diagnostics.push({
        severity:"error",code:crossControl?"geometry-set-apply-cross-control-scope":`geometry-set-apply-invalid-${role}`,
        message:crossControl?"制御ブロック内の apply は同じ条件・反復の内側にある描画図形だけを対象にできます。":role==="target"?"apply の対象には Group集合を指定してください。":`apply の ${role} には参照可能な ${role} 宣言を指定してください。`,
        line:statement.line,column:selector.span.start+1,statementIndex,logicalSpan:selector.span,
        ...(selector.physicalSpan?{physicalSpan:selector.physicalSpan}:{}),exactSpanOnly:true
      });
    };
    const resolve=(role:GeometrySetApplyResolvedOperand["role"],selector:DslGeometrySetSelector)=>{
      const path=selector.reference.path;
      if(role==="layer"&&!path.absolute&&path.segments.length===1&&path.segments[0]==="default"){
        operands.push({role,selector,segmentStatements:[],declarationStatementId:DEFAULT_SOURCE_LAYER_ID,declarationStatementIndex:null});
        return;
      }
      const resolved=resolveSourceLexicalPathSegments(namespace,statementIndex,path,{
        authoredRolePath:true,...(role!=="target"?{terminalNamespace:role}:{})
      });
      const declaration=resolved.lookup.kind==="resolved"?resolved.lookup.declaration:null;
      if(!declaration||declaration.kind!==(role==="target"?"geometrySet":role)){
        report(selector,role);return;
      }
      if(role==="target"){
        const plan=namespace.geometrySetPlans?.get(declaration.statementId);
        if(!plan||plan.status==="invalid"){report(selector,role);return;}
        // A template projection is valid under a control block only when
        // all selected atoms share its exact lexical branch/iteration scope;
        // otherwise a conditional attribute assignment outside that scope
        // would be silently converted to an unconditional assignment.
        const scope=namespace.scopeIndex.scopeOfStatement.get(statementIndex);
        const dynamicScopes=scope?scopeChain(namespace.scopeIndex,scope).filter(id=>{
          const kind=namespace.scopeIndex.scopes.get(id)?.kind;
          return kind==="then"||kind==="else"||kind==="forGroup";
        }):[];
        if(dynamicScopes.length&&plan.members.some(member=>{
          const atomScope=namespace.scopeIndex.scopeOfStatement.get(member.atom.statementIndex);
          const chain=atomScope?scopeChain(namespace.scopeIndex,atomScope):[];
          return dynamicScopes.some(id=>!chain.includes(id));
        })){report(selector,role,true);return;}
      }
      operands.push({role,selector,segmentStatements:resolved.segments.map(item=>item.statementId),
        declarationStatementId:declaration.statementId,declarationStatementIndex:declaration.statementIndex});
    };
    resolve("target",statement.target);
    for(const attribute of statement.attributes)resolve(attribute.role,attribute.selector);
    plans.set(statementId,{statementId,statementIndex,status:invalid?"invalid":"ready",operands});
  }
  return{plans,diagnostics};
};
