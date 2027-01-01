// A compiler-proved Part call-site graph describes potential lexical
// invocations, independently of which subset an execution actually reads.
export type PartEdge=Readonly<{from:string;to:string;site:string}>
export function uniqueStaticGeometryPaths(root:string,edges:readonly PartEdge[],geometry:ReadonlyMap<string,string>){
  // Saturate multiplicity through every reachable call-site edge. A repeated
  // parent also makes its descendants ambiguous, even when an execution
  // observes only one of those instances. No dynamic identity inference.
  const paths=new Map<string,readonly string[]|null>()
  const outgoing=new Map<string,PartEdge[]>()
  for(const edge of edges){const group=outgoing.get(edge.from)??[];group.push(edge);outgoing.set(edge.from,group)}
  let visited=0
  const visit=(owner:string,path:readonly string[],ancestors:ReadonlySet<string>)=>{
    if(ancestors.has(owner)||++visited>10000||path.length>128)throw Error('Unproven static Part topology')
    if(paths.has(owner))paths.set(owner,null)
    else paths.set(owner,path)
    for(const edge of outgoing.get(owner)??[])visit(edge.to,[...path,edge.site],new Set([...ancestors,owner]))
  }
  visit(root,[],new Set())
  const unique=new Map<string,readonly string[]>()
  for(const [site,owner] of geometry){const path=paths.get(owner);if(path)unique.set(site,path)}
  return unique
}
