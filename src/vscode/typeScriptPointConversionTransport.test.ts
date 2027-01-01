import { expect, it } from 'vitest'
import type { CanvasGeometry } from '@nuinuicad/sdk/development'
import { decodePointConversionGeometry, encodePointConversionGeometry } from './typeScriptPointConversionTransport'

it('preserves actual signed zero coordinates and literal path names over the point-conversion bridge',()=>{
  const geometry:readonly CanvasGeometry[]=[
    {kind:'point',path:['-0'],point:{x:-0,y:0}},
    {kind:'segment',path:['__nuiPointConversionNegativeZero'],start:{x:0,y:-0},end:{x:3,y:4}}
  ]
  const decoded=decodePointConversionGeometry(encodePointConversionGeometry(geometry))
  expect(decoded).toEqual(geometry)
  expect(decoded?.[0]?.path).toEqual(['-0'])
  expect(decodePointConversionGeometry('not JSON')).toBeUndefined()
  expect(decodePointConversionGeometry('{"kind":"point"}')).toBeUndefined()
  expect(decodePointConversionGeometry('[{"kind":"unknown","path":[]}]')).toBeUndefined()
})
