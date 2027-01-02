const UNSAFE_KEYS=new Set(['__proto__','prototype','constructor','toJSON','valueOf','toString'])
export function sourceKeyIsUnsafe(name:string){return UNSAFE_KEYS.has(name)}
export function nameIsSafe(name:string){return !sourceKeyIsUnsafe(name)&&name!=='Error'&&name!=='undefined'}
