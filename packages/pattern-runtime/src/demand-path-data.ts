import {demandPathDataDigest,needsDemandPathData,type CanvasGeometry,type DemandReceipt} from '@nuinuicad/sdk/development'

// Check once at private publication admission against the exact result
// geometry, never on a subsequent Pick or inferred source expression.
export function matchesDemandPathData(receipt:DemandReceipt,geometry:readonly CanvasGeometry[]):boolean{
  if(!receipt.sourceObservation)return true
  if(!needsDemandPathData(receipt,geometry))return !Object.hasOwn(receipt.sourceObservation,'pathDataDigest')
  const digest=receipt.sourceObservation.pathDataDigest
  if(!digest||!/^[a-f0-9]{64}$/.test(digest))return false
  try{return demandPathDataDigest(receipt,geometry)===digest}
  catch{return false}
}
