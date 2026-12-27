import type { CadElement, ElementId } from "../types/geometry";
import type { ModuleMaterialization } from "../dsl/moduleMaterialization";

/** Authored ancestry of actual, materialized runtime elements. No generated
 * ID spelling and no same-name instance substitution. A producer whose call
 * itself is generated needs an additional current outer-frame proof. */
export const staticGeneratedReadOwnership = (
  elements: ReadonlyMap<ElementId, CadElement>,
  snapshots: readonly ModuleMaterialization["instanceBaseGeometrySnapshots"][number][]
) => {
  const instances = new Map(snapshots.map(snapshot => [snapshot.instanceId,snapshot]));
  if (instances.size!==snapshots.length ||
      new Set(snapshots.map(snapshot=>JSON.stringify(snapshot.instancePath))).size!==snapshots.length) return null;
  const ancestry = (id:ElementId) => {
    const seen=new Set<ElementId>(),modules:ElementId[]=[],loops:ElementId[]=[];
    let current=elements.get(id),loopsAboveModule=false;
    if(!current)return null;
    while(current.parentGroupId){
      const parentId=current.parentGroupId;
      if(seen.has(parentId))return null;
      seen.add(parentId);current=elements.get(parentId);
      if(!current)return null;
      if(current.type==="moduleInstance"){
        if(!instances.has(parentId))return null;
        modules.push(parentId);
      } else if(current.type==="forGroup"){
        if(!modules.length)loops.push(parentId);else loopsAboveModule=true;
      }else if(current.type!=="group"&&current.type!=="conditionalGroup")return null;
    }
    const ordered=[...modules].reverse();
    for(let depth=0;depth<ordered.length;depth++){
      const path=instances.get(ordered[depth]!)?.instancePath;
      const parent=depth?instances.get(ordered[depth-1]!)?.instancePath:undefined;
      if(!path||path.length!==depth+1||parent?.some((part,index)=>path[index]!==part))return null;
    }
    return {instance:modules[0]??null,loops,loopsAboveModule};
  };
  const staticInstances=new Set(snapshots.flatMap(snapshot=>{
    const path=ancestry(snapshot.instanceId);
    return path&&!path.loops.length&&!path.loopsAboveModule?[snapshot.instanceId]:[];
  }));
  return {
    elementConsumerOwner(id:ElementId):ElementId|null|undefined {
      const path=ancestry(id);
      return path&&!path.loops.length&&!path.loopsAboveModule?path.instance:undefined;
    },
    staticBindingOwner(owner:ElementId|undefined):ElementId|null|undefined {
      return owner===undefined?null:staticInstances.has(owner)?owner:undefined;
    },
    producer(id:ElementId):{ instance:ElementId; group:ElementId }|null {
      const path=ancestry(id),element=elements.get(id);
      if(!element||["group","conditionalGroup","forGroup","moduleInstance"].includes(element.type)||
        !path?.instance||path.loopsAboveModule||!staticInstances.has(path.instance)||
        !path.loops.length||!instances.get(path.instance)?.descendantIds.includes(id))return null;
      return {instance:path.instance,group:path.loops.at(-1)!};
    }
  };
};
