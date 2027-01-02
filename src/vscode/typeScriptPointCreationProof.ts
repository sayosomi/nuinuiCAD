// A proof may reuse only the exact artifact of the accepted frame. Private callers must separately revalidate the
// live selective publication, not merely this artifact lease.
// The data object is the frame's identity, not an equivalent-looking geometry
// or a source fingerprint supplied by the author.
export function acceptedPointCreationArtifact<T extends object>(requestedGeneration:number,generation:number,
  navigation:T|undefined,accepted:{generation:number;data:T;artifact?:Uint8Array}|undefined,transient:boolean):Uint8Array|undefined{
  return !transient&&requestedGeneration===generation&&navigation&&accepted?.generation===generation
    &&accepted.data===navigation&&accepted.artifact&&accepted.artifact.byteLength>0?accepted.artifact:undefined
}
