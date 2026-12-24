// Runtime results from the JSON wire are exact data, not approximate UI
// coordinates. Absent optional object properties are equivalent to explicit
// undefined; Set and Map order is deliberately not the paint/evaluation clock.
// Ordered runtime effects and arrays are checked where the owner declares them.
export const equalFinite = (left: unknown, right: unknown): boolean => {
  if (typeof left === "number" || typeof right === "number")
    return typeof left === "number" && typeof right === "number" && Number.isFinite(left) && Object.is(left, right);
  if (left === null || right === null || typeof left !== "object" || typeof right !== "object")
    return left === right;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length ||
        Object.keys(left).length !== left.length || Object.keys(right).length !== right.length) return false;
    // Sparse/mutated arrays are not JSON wire publications. Array.every
    // silently skips deleted indices, so check both indexed presences.
    for (let index=0;index<left.length;index++) {
      if (!Object.hasOwn(left,index)||!Object.hasOwn(right,index)||!equalFinite(left[index],right[index])) return false;
    }
    return true;
  }
  if (left instanceof Map || right instanceof Map)
    return left instanceof Map && right instanceof Map && left.size === right.size &&
      [...left].every(([id, value]) => typeof id === "string" && right.has(id) && equalFinite(value, right.get(id)));
  if (left instanceof Set || right instanceof Set)
    return left instanceof Set && right instanceof Set && left.size === right.size &&
      [...left].every(id => typeof id === "string" && right.has(id));
  if (Object.getPrototypeOf(left) !== Object.prototype || Object.getPrototypeOf(right) !== Object.prototype)
    return false;
  const entries = (record: object) => Object.entries(record)
    .filter(([, value]) => value !== undefined)
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return equalFinite(entries(left), entries(right));
};

/** The wire and canonical decoded runtime domains contain only finite JSON
 * data plus the decoder's plain keyed Map/Set collections. Validate that
 * domain once, before any arithmetic or identity projection. In particular
 * equality with itself is not a shape test for a symbol, method, accessor,
 * cyclic graph, duplicate array masquerading as a Map, or Map subclass. */
export const isRuntimePublicationData=(value:unknown,allowDecodedCollections=true):boolean=>{
  const visiting=new Set<object>();
  const visit=(current:unknown):boolean=>{
    if(current===null||current===undefined||typeof current==="string"||typeof current==="boolean")return true;
    if(typeof current==="number")return Number.isFinite(current);
    if(typeof current!=="object"||visiting.has(current))return false;
    visiting.add(current);
    try{
      if(Array.isArray(current)){
        if(Object.getPrototypeOf(current)!==Array.prototype||Reflect.ownKeys(current).length!==current.length+1)return false;
        for(let index=0;index<current.length;index++){
          const descriptor=Object.getOwnPropertyDescriptor(current,String(index));
          if(!descriptor||!descriptor.enumerable||!Object.hasOwn(descriptor,"value")||!visit(descriptor.value))return false;
        }
        return true;
      }
      if(current instanceof Map){
        if(!allowDecodedCollections||Object.getPrototypeOf(current)!==Map.prototype||Reflect.ownKeys(current).length)return false;
        for(const [key,row] of current)if(typeof key!=="string"||!key||!visit(row))return false;
        return true;
      }
      if(current instanceof Set){
        if(!allowDecodedCollections||Object.getPrototypeOf(current)!==Set.prototype||Reflect.ownKeys(current).length)return false;
        for(const key of current)if(typeof key!=="string"||!key)return false;
        return true;
      }
      if(Object.getPrototypeOf(current)!==Object.prototype)return false;
      for(const key of Reflect.ownKeys(current)){
        if(typeof key!=="string")return false;
        const descriptor=Object.getOwnPropertyDescriptor(current,key);
        if(!descriptor||!descriptor.enumerable||!Object.hasOwn(descriptor,"value")||!visit(descriptor.value))return false;
      }
      return true;
    }finally{visiting.delete(current);}
  };
  try{return visit(value);}catch{return false;}
};
