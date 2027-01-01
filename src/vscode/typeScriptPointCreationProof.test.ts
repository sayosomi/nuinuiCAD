import {describe,expect,it} from 'vitest'
import {acceptedPointCreationArtifact} from './typeScriptPointCreationProof'

describe('point creation proof artifact custody',()=>{
  const data={source:'accepted'}
  const artifact=new Uint8Array([0,97,115,109])
  const accepted={generation:4,data,artifact}
  it('reuses the exact current accepted frame artifact',()=>{
    expect(acceptedPointCreationArtifact(4,4,data,accepted,false)).toBe(artifact)
  })
  it('does not use missing, stale, replacement, or provisional frames',()=>{
    expect(acceptedPointCreationArtifact(4,4,data,undefined,false)).toBeUndefined()
    expect(acceptedPointCreationArtifact(4,4,undefined,accepted,false)).toBeUndefined()
    expect(acceptedPointCreationArtifact(3,4,data,accepted,false)).toBeUndefined()
    expect(acceptedPointCreationArtifact(5,5,data,accepted,false)).toBeUndefined()
    expect(acceptedPointCreationArtifact(4,4,{...data},accepted,false)).toBeUndefined()
    expect(acceptedPointCreationArtifact(4,4,data,{generation:4,data},false)).toBeUndefined()
    expect(acceptedPointCreationArtifact(4,4,data,{...accepted,artifact:new Uint8Array()},false)).toBeUndefined()
    expect(acceptedPointCreationArtifact(4,4,data,accepted,true)).toBeUndefined()
  })
})
