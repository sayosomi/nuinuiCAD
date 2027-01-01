import type { SourceOccurrence } from '@nuinuicad/sdk/development'
import { sourcePathKind } from './source-operation.ts'

type PathEvidence={
  kind:NonNullable<SourceOccurrence['pathKind']>
  operation:string
  sources:PathEvidence[]
  retained:boolean
  exact:boolean
}
const ordinary=['ordinaryDerive','ordinaryVerifyDerived']
const bezier=['bezierProcess','bezierVerify']
const joined='nativePathVerifyOffsetJoined'

// Predict dispatches from previously validated producer identities. Lazy
// issuance affects every alias of the same path, only in this generation.
export function nativeSequence(){
  const paths=new Map<string,PathEvidence>()
  const issuedReversals=new Set<PathEvidence>()
  let initialized=false
  return {
    disposals:()=>Number(initialized),
    check(key:string,operation:string,dynamic:SourceOccurrence['pathKind'],inputs:string[],native:string[]){
      const sources=inputs.map(input=>paths.get(input)!)
      if(sources.some(path=>!path))return false
      const source=sources[0]!
      const kind=dynamic??sourcePathKind(operation)
      const expected:string[]=[]
      function init(){
        if(!initialized)expected.push('nativePathInit')
        initialized=true
      }
      // Postorder issuance follows the original path's dependencies. Keep
      // this iterative because the receipt can contain long alias chains.
      function issue(root:PathEvidence){
        const pending:[PathEvidence,string[]?][]=[[root]]
        while(pending.length){
          const [path,finish]=pending.pop()!
          if(path.exact||path.retained)continue
          init()
          if(finish){
            expected.push(...finish)
            path.exact=true
          }else if(path.operation==='extract'||path.operation==='reverse'){
            const parent=path.sources[0]!
            pending.push([path,parent.kind==='bezier'&&path.operation==='reverse'?bezier:ordinary],[parent])
          }else if(path.operation==='join'){
            if(path.sources.some(p=>p.kind==='joinedPath'||p.exact)){
              pending.push([path,ordinary])
              for(const p of [...path.sources].reverse())if(p.kind==='joinedPath')pending.push([p])
            }else pending.push([path,['join','ordinaryVerifyJoin']])
          }else pending.push([path,path.kind==='bezier'?bezier:['certifiedPrimitive','verifyCertifiedPrimitive']])
        }
      }
      // Replay only missing reverse receipts, once per actual producer.
      // These references preserve ordinary geometry and do not promote it.
      if(operation==='extract'||operation==='extendTrim'){
        let path=source
        while(path.kind==='offsetLine'&&path.operation==='reverse'&&!path.exact&&!issuedReversals.has(path)){
          expected.push('reverse','nativePathVerifyExact')
          issuedReversals.add(path)
          path=path.sources[0]!
        }
      }
      let retained=false,exact=false
      if(operation==='extendTrim'){
        retained=source.retained
        exact=true
        if(retained)expected.push(operation,'nativePathVerifyEndpoint')
        else{
          issue(source)
          if(kind==='joinedPath')expected.push('ordinaryExtendTrim','ordinaryVerifyEndpoint')
          else expected.push(...(kind==='bezier'?bezier:ordinary))
          expected.push('ordinaryPresentation')
        }
      }else if(operation==='join'||operation==='offsetLine'){
        retained=operation==='offsetLine'||sources.some(p=>p.retained)
        exact=sources.some(p=>p.exact)
        if(exact)for(const p of sources)if(p.kind==='joinedPath')issue(p)
        if(retained){
          init()
          expected.push(operation)
          if(exact)expected.push('nativePathVerifyExact')
          else if(operation==='join')expected.push(joined)
        }else if(exact)expected.push(...ordinary)
        else expected.push(operation)
      }else if(operation==='extract'||operation==='reverse'){
        retained=source.retained
        exact=source.exact
        if(retained){
          expected.push(operation)
          if(operation==='extract')expected.push(joined)
          else if(exact)expected.push('nativePathVerifyExact')
          else if(kind==='joinedPath')expected.push(joined)
        }else if(exact){
          expected.push(...(kind==='bezier'?bezier:ordinary))
          if(operation==='reverse')expected.push('ordinaryPresentation')
        }else expected.push(operation)
      }else expected.push(operation)
      if(expected.length!==native.length||expected.some((op,i)=>native[i]!==op))return false
      if(kind)paths.set(key,{kind,operation,sources,retained,exact})
      return true
    },
  }
}
