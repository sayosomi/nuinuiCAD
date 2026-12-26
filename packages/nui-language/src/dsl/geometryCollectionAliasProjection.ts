import { recordFieldCollectionIdentityFor } from "../scalars/recordFieldCollectionIdentity";
import type { GeometryInputCollectionNode, GeometryInputTarget } from "../model/cadDocumentTypes";
import { encodeIdentityTuple } from "../document/identityTuple";
import type { ScalarProgramCollection } from "../scalars/scalarProgram";

/** Scalar cardinality aliases may forward a canonical geometry collection.
 * The existing geometry node stays authoritative; never invent a geometry
 * collection from a numeric literal, ambiguous edge or alias cycle. */
export const projectGeometryCollectionAliases = (
  nodes: Map<string, GeometryInputCollectionNode>,
  values: readonly ScalarProgramCollection[]
): void => {
  const targets = new Map<string, string | null>();
  for (const value of values) {
    const target = value.kind === "alias" && !value.geometryMapCardinality ? value.targetValueId : null;
    if (targets.has(value.valueId) && targets.get(value.valueId) !== target) targets.set(value.valueId, null);
    else targets.set(value.valueId, target);
  }
  const exhausted = new Set<string>();
  for (const id of targets.keys()) {
    if (nodes.has(id) || exhausted.has(id)) continue;
    const visited = new Set<string>();
    let current = id;
    while (!nodes.has(current) && !visited.has(current) && !exhausted.has(current)) {
      visited.add(current);
      const target = targets.get(current);
      if (!target) break;
      current = target;
    }
    const resolved = nodes.get(current);
    for (const candidate of visited) {
      if (resolved) nodes.set(candidate, resolved);
      else exhausted.add(candidate);
    }
  }
};

/** A Record field view can be an inline operand, without an independent
 * scalar collection row. Walk the compiler's typed geometry operand trees,
 * including geometry value constructions, to retain that authored view. */
export const collectGeometryRecordFieldViews=(
  nodes:Map<string,GeometryInputCollectionNode>,operands:readonly unknown[]
):void=>{
  const visited=new Set<object>();
  const visit=(value:unknown):void=>{
    if(!value||typeof value!=="object"||visited.has(value))return;
    visited.add(value);
    if(value instanceof Map){for(const item of value.values())visit(item);return;}
    if(Array.isArray(value)){for(const item of value)visit(item);return;}
    const target=value as Partial<Extract<GeometryInputTarget,{kind:"collectionValue"|"collectionIndex"}>>;
    if((target.kind==="collectionValue"||target.kind==="collectionIndex")&&target.collectionValueId?.startsWith("record-field-collection:")&&target.value){
      nodes.set(target.collectionValueId,target.value);
    }
    for(const item of Object.values(value))visit(item);
  };
  for(const operand of operands)visit(operand);
};

/** Join each authored geometry leaf to the scalar cardinality row that
 * supplies its length. The same traversal covers declarations, aliases,
 * conditional arms and carry source receipts. */
export const attachGeometryCollectionLeafAuthority=(
  nodes:ReadonlyMap<string,GeometryInputCollectionNode>,values:readonly ScalarProgramCollection[]
):ScalarProgramCollection[]=>{
  const byId=new Map(values.map(value=>[value.valueId,value]));
  const leaves=new Map<string,readonly GeometryInputTarget[]>();
  const staticMaps=new Set<string>();
  const fieldViews=new Map<string,{valueId:string;node:GeometryInputCollectionNode}[]>();
  const attachFieldView=(id:string,node:GeometryInputCollectionNode):boolean=>{
    if(!id.startsWith("record-field-collection:"))return false;
    let identity: ReturnType<typeof recordFieldCollectionIdentityFor>;
    try{identity=recordFieldCollectionIdentityFor(JSON.parse(id.slice("record-field-collection:".length)));}catch{return false;}
    if(!identity||!byId.has(identity.collectionValueId))return false;
    const views=fieldViews.get(identity.collectionValueId)??[];
    if(!views.some(view=>view.valueId===id)){
      views.push({valueId:id,node:JSON.parse(JSON.stringify(node,(key,value)=>key==="sourceText"?undefined:value)) as GeometryInputCollectionNode});
      fieldViews.set(identity.collectionValueId,views);
    }
    return true;
  };
  const mappedOwner=(target:GeometryInputTarget):string|null=>{
    if(target.kind!=="geometryValueMap")return null;
    const {sourceStatementId,instancePath}=target.occurrence;
    const [owner,...suffix]=sourceStatementId.split(":map:");
    return (instancePath.length?`module-collection:${encodeIdentityTuple([...instancePath,owner!])}`:owner!)+(suffix.length?`:${suffix.join(":map:")}`:"");
  };
  const remember=(id:string,node:Extract<GeometryInputCollectionNode,{kind:"leaf"}>)=>{
    const targets=node.targets.map(target=>{
      const runtime={...target} as GeometryInputTarget&{sourceText?:string};
      delete runtime.sourceText;
      return runtime;
    });
    leaves.set(id,targets);
  };
  const seen=new Map<string,Set<GeometryInputCollectionNode>>();
  const visit=(id:string,node:GeometryInputCollectionNode):void=>{
    const visits=seen.get(id)??new Set<GeometryInputCollectionNode>();
    if(visits.has(node))return;
    visits.add(node);seen.set(id,visits);
    if(attachFieldView(id,node))return;
    const row=byId.get(id);
    if(row?.kind==="alias"){
      if(node.kind==="leaf"&&(node.targets.length>0||row.geometryMapCardinality)&&node.targets.every(target=>mappedOwner(target)===id)){
        // A statically materialized map still owns its geometry, rather
        // than the aliased source's leaf. Mark its cardinality edge too.
        staticMaps.add(id);remember(id,node);return;
      }
      if(row.geometryMapCardinality&&node.kind==="geometryValueMap"){
        if(node.source.kind==="node")visit(row.targetValueId,node.source.node);
        return;
      }
      if(!row.geometryMapCardinality)visit(row.targetValueId,node);
      return;
    }
    if(row?.kind==="recordField"){visit(row.sourceValueId,node);return;}
    if(node.kind==="leaf"&&row?.kind==="literal"){
      // Geometry nodes are already compiled runtime operands. Retain their
      // exact ordinal sequence without regenerating it from names or spans.
      remember(id,node);
    }else if(node.kind==="match"&&row?.kind==="match"){
      for(const arm of node.arms){
        const projected=row.arms.find(candidate=>candidate.label===arm.label);
        if(projected)visit(projected.valueId,arm.value);
      }
    }else if(node.kind==="if"&&row?.kind==="if"){
      visit(row.thenValueId,node.thenBranch);visit(row.elseValueId,node.elseBranch);
    }else if(node.kind==="coalesce"&&row?.kind==="coalesce"){
      visit(row.leftValueId,node.leftBranch);visit(row.rightValueId,node.rightBranch);
    }
  };
  for(const [id,node] of nodes)visit(id,node);
  return values.map(value=>value.kind==="literal"&&leaves.has(value.valueId)?{...value,geometryLeafTargets:leaves.get(value.valueId)!}:value.kind==="alias"&&staticMaps.has(value.valueId)?{...value,geometryMapCardinality:true as const,geometryLeafTargets:leaves.get(value.valueId)!}:value).map(value=>fieldViews.has(value.valueId)?{...value,geometryFieldViews:fieldViews.get(value.valueId)!}:value);
};
