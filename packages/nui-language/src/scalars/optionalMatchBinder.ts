import { encodeIdentityTuple } from "../document/identityTuple";
/** Stable binding identity shared by typed scalar and collection matches. */
export const optionalMatchBinderId = (
  matchStart: number,
  labelStart: number,
  binderStart: number
): string => `optional-match-binder:${matchStart}:${labelStart}:${binderStart}`;

/** Collection expressions are parsed per declaration. Qualify their local
 * positional identity with the authored owner rather than sharing it across
 * unrelated declarations with the same token offsets. */
export const collectionOptionalMatchBinderId = (
  ownerId: string, matchStart: number, labelStart: number, binderStart: number
): string => `${optionalMatchBinderId(matchStart,labelStart,binderStart)}:owner:${encodeIdentityTuple([ownerId])}`;

export const isOptionalMatchBinderId = (id:string):boolean =>
  /^optional-match-binder:\d+:\d+:\d+(?::owner:.+)?$/u.test(id);

import type { DslSpan } from "../dsl/dslTypes";
import { inheritedCallLocalArgument,type TypedScalarExpression,type ScalarExpressionResolvedGeometryTarget } from "./typedExpressionAst";

/** A validated optional some arm needs an identity in a scalar collection
 * projection even when its source collection has no executable scalar locals.
 * Keep that transport identity separate from lexical admission: only the
 * semantic arm's binderId can authorize references in its body.
 */
export const optionalMatchProjectionBinderId = (
  matchSpan: DslSpan,
  arm: { label: string; binder?: string; binderId?: string; labelSpan: DslSpan; binderSpan?: DslSpan }
): string | undefined => arm.binderId ?? (arm.label === "some" && arm.binder
  ? optionalMatchBinderId(matchSpan.start, arm.labelSpan.start, arm.binderSpan?.start ?? arm.labelSpan.end)
  : undefined);

/** Source-only evidence. The runtime binder ID is used only to join the
 * reference to its active typed arm during this traversal, never stored in
 * the authored identity or parsed to recover source coordinates. */
export type AuthoredOptionalMatchBinding = {
  name:string;
  /** Authored lexical join key; never used as the persisted Source identity. */
  binderId?:string;
  declarationSpan:DslSpan;
  bodySpan:DslSpan;
  referenceSpans:readonly DslSpan[];
};

export const authoredOptionalMatchBindings = (
  expression:TypedScalarExpression,
  projectedOperands:ReadonlyMap<string,readonly TypedScalarExpression[]> = new Map(),
  geometryReferenceUses: readonly {binderId:string;name:string;span:DslSpan}[] = []
):readonly AuthoredOptionalMatchBinding[] => {
  const sites:Array<AuthoredOptionalMatchBinding&{referenceSpans:DslSpan[]}>=[],active=new Map<string,typeof sites[number]>();
  const read=(id:string|null|undefined,name:string,span:DslSpan)=>{
    const owner=id?active.get(id):undefined;
    if(owner?.name===name&&owner.bodySpan.start<=span.start&&span.end<=owner.bodySpan.end&&
       !owner.referenceSpans.some(row=>row.start===span.start&&row.end===span.end))owner.referenceSpans.push(span);
  };
  const target=(value:ScalarExpressionResolvedGeometryTarget|null)=>{
    if(value&&"index" in value&&value.index)visit(value.index);
  };
  const visit=(node:TypedScalarExpression):void=>{
    // Only operands with their original typechecked binder IDs may be joined.
    // Avoid revisiting projected children that share their parent's start.
    const projected = projectedOperands.get(node.span.start + ":" + node.span.end);
    if (projected) for (const operand of projected) {
      if (node.span.start < operand.span.start && operand.span.end <= node.span.end) visit(operand);
    }
    switch(node.kind){
      case "reference":read(node.bindingId,node.name,node.nameSpan);break;
      case "collectionIndex":read(node.collectionValueId,node.name,node.nameSpan);if(node.collectionSelection)visit(node.collectionSelection.index);visit(node.index);break;
      case "geometryProperty":
        read(node.collectionValueId,node.elementName,node.elementNameSpan);
        read(node.geometryValueBinderId,node.elementName,node.elementNameSpan);
        if(node.forGroupOccurrenceIndex)visit(node.forGroupOccurrenceIndex);
        if(node.geometryCollectionPropertyArgument){
          const receiver=node.geometryCollectionPropertyArgument.target;
          if(receiver?.kind==="geometryCollectionIndex")read(receiver.collectionValueId,node.elementName,node.elementNameSpan);
          target(receiver);
        }
        break;
      case "unary":visit(node.operand);break;
      case "binary":visit(node.left);visit(node.right);break;
      case "group":if(!node[inheritedCallLocalArgument])visit(node.expression);break;
      case "call":for(const arg of node.args){if(arg.kind==="scalar")visit(arg.expression);else target(arg.target);}break;
      case "valueIf":visit(node.condition);visit(node.thenBranch);visit(node.elseBranch);break;
      case "valueMatch":
        visit(node.scrutinee);
        for(const arm of node.arms){
          if(!arm.binder||!arm.binderId||!arm.binderSpan){visit(arm.expression);continue;}
          const owner={name:arm.binder,binderId:arm.binderId,declarationSpan:arm.binderSpan,bodySpan:arm.expression.span,referenceSpans:[] as DslSpan[]};
          sites.push(owner);
          const previous=active.get(arm.binderId);
          active.set(arm.binderId,owner);
          try{visit(arm.expression); for(const use of geometryReferenceUses)if(use.binderId===arm.binderId)read(use.binderId,use.name,use.span);}finally{if(previous)active.set(arm.binderId,previous);else active.delete(arm.binderId);}
        }
        break;
    }
  };
  visit(expression);
  return sites;
};
