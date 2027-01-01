import type { SourceOccurrence } from '@nuinuicad/sdk/development'
import { sourcePathKind,isTransform } from './source-operation.ts'

type PathEvidence={
  kind:NonNullable<SourceOccurrence['pathKind']>
  operation:string
  sources:PathEvidence[]
  retained:boolean
  sibling?:PathEvidence
  exact:boolean
}
const ordinary=['ordinaryDerive','ordinaryVerifyDerived'] as const
const bezier=['bezierProcess','bezierVerify'] as const
const joined='nativePathVerifyOffsetJoined'

// Predict dispatches from previously validated producer identities. Lazy
// issuance affects every alias of the same path, only in this generation.
export function nativeSequence(){
  const paths=new Map<string,PathEvidence>()
  const issuedReversals=new Set<PathEvidence>()
  let initialized=false
  function advance(key:(projection:string)=>string,operation:string,dynamic:SourceOccurrence['pathKind'],inputs:string[]):string[]|undefined{
      const sources=inputs.map(input=>paths.get(input)!)
      if(sources.some(path=>!path))return undefined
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
        const pending:[PathEvidence,(readonly string[])?][]=[[root]]
        while(pending.length){
          const [path,finish]=pending.pop()!
          if(path.exact||path.retained)continue
          init()
          if(finish){
            expected.push(...finish)
            path.exact=true
            if(path.sibling)path.sibling.exact=true
          }else if(path.operation==='split'){
            const [process,verify]=path.kind==='bezier'?bezier:ordinary
            pending.push([path,[process,verify,verify]],[path.sources[0]!])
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
      if(isTransform(operation)){
        if(!kind){if(sources.length)return undefined;expected.push('transformPoint')}
        else{
          if(sources.length!==1||source.kind!==kind)return undefined
          retained=source.retained;exact=true
          if(retained){init();expected.push('nativePathTransform','nativePathVerifyExact')}
          else{issue(source);expected.push(...(kind==='bezier'?bezier:ordinary),'ordinaryPresentation')}
        }
      }else if(operation==='split'){
        retained=source.retained
        exact=source.exact
        if(!retained&&exact){
          const [process,verify]=source.kind==='bezier'?bezier:ordinary
          expected.push(process)
          for(let i=0;i<2;i++)expected.push(verify,'ordinaryPresentation')
        }else{
          expected.push('split')
          if(exact)expected.push('nativePathVerifyExact')
          else if(retained&&source.kind==='joinedPath')expected.push(joined,joined)
        }
        // Lazy ordinary certification verifies both peers in one operation.
        const near:PathEvidence={kind:source.kind,operation,sources,retained,exact}
        const far:PathEvidence={...near}
        near.sibling=far
        far.sibling=near
        paths.set(key('near'),near)
        paths.set(key('far'),far)
      }else if(operation==='edge'||operation==='corner'){
        for(const path of sources){
          // These SDK consumers require an existing retained reference.
          // Unlike extendTrim they cannot issue a raw reversal themselves.
          if(path.kind==='offsetLine'&&path.operation==='reverse'&&!path.exact&&!issuedReversals.has(path))return undefined
          issue(path)
        }
        const corner=operation==='corner'
        expected.push(...(corner?['retainedCorner','verifyRetainedCorner']:['retainedEdge','verifyRetainedEdge']))
        for(const [i,path] of sources.entries()){
          const sampled=corner&&path.kind!=='segment'
          const retained=sampled||path.retained
          if(!retained)expected.push('ordinaryPresentation')
          paths.set(key(i?'second':'first'),{kind:sampled?'offsetLine':path.kind,operation,sources,retained,exact:true})
        }
        if(corner){
          expected.push('ordinaryPresentation')
          paths.set(key('arc'),{kind:'arc',operation,sources,retained:false,exact:true})
        }
      }else if(operation==='extendTrim'){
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
      if(kind&&!['split','edge','corner'].includes(operation))paths.set(key('result'),{kind,operation,sources,retained,exact})
      return expected
  }
  const matches=(expected:string[]|undefined,actual:string[])=>!!expected&&expected.length===actual.length&&expected.every((op,i)=>actual[i]===op)
  return {
    disposals:()=>Number(initialized),
    check(key:(projection:string)=>string,operation:string,dynamic:SourceOccurrence['pathKind'],inputs:string[],native:string[]){
      return matches(advance(key,operation,dynamic,inputs),native)
    },
    // The canonical collection transformer constructs Paths in authored
    // leaf order before standalone Points. Aliases/projected Points have
    // already been verified against their actual owner by the caller;
    // they must not be sent here as additional native members.
    checkTransforms(operation:'transform'|'mirrorMove',members:readonly {key:(projection:string)=>string;kind:SourceOccurrence['pathKind'];input?:string}[],native:string[]){
      const expected:string[]=[]
      if(!members.length||members.some(member=>Boolean(member.kind)!==Boolean(member.input)))return false
      const ordered=[...members.filter(m=>m.kind),...members.filter(m=>!m.kind)]
      for(const member of ordered){
        const steps=advance(member.key,operation,member.kind,member.input?[member.input]:[])
        if(!steps)return false
        expected.push(...steps)
      }
      return matches(expected,native)
    },
  }
}
