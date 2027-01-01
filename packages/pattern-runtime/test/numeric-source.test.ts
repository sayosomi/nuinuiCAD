// @vitest-environment node
import {describe,expect,it} from 'vitest'
import {indexNumericSource,advanceNumericSourceReceipt,inspectNumericSource,selectNumericSource,inspectPatternIdentity,preparePattern} from '../src/compiler'
import {numeric} from '../../sdk/src/index'
import type {NumericSourceScope} from '../src/compiler'

const header="import {numeric as n,point,canvas,definePart} from '@nuinuicad/sdk'\n"
function fixture(text:string,other:readonly {path:string;text:string}[]=[]){
  const scope:NumericSourceScope={projectId:'numeric',file:'entry.ts',revision:'1',graphGeneration:7}
  const snapshot={projectId:scope.projectId,revision:scope.revision,files:[{path:scope.file,text},...other],dependencies:[]}
  const receipt=inspectNumericSource(snapshot,scope.file,scope.graphGeneration)!
  const index=indexNumericSource(text)
  const pick=(label:string)=>{const start=text.indexOf('/*'+label+'*/')+label.length+4
    expect(start).toBeGreaterThan(label.length+3)
    return selectNumericSource(index,text,{start,end:start},scope,receipt)}
  return {snapshot,scope,receipt,index,pick}
}
describe('numeric metadata exact binding and token custody',()=>{
  it('keeps ordinary SDK evaluation pure identity, no clamping, and preserves native JS argument evaluation',()=>{
    let evaluations=0
    expect(numeric(-0,{step:1})).toBe(-0)
    expect(numeric(80,{step:2,max:50})).toBe(80)
    expect(numeric(3,{get step(){evaluations++;return 2}})).toBe(3)
    expect(evaluations).toBe(0)
    expect(numeric(4,(()=>{evaluations++;return {step:1}})())).toBe(4)
    expect(evaluations).toBe(1)
  })
  it('only direct inner literal is bounded; signs, exponent, parentheses and option spans stay exact',()=>{
    const text=header+'const p=point(n((/*x*/-1.2e+2),{step:/*step*/.5,min:/*min*/-150,max:/*max*/0}),/*y*/8); const a=n(/*a*/+0,{max:9}); const b=/*b*/7'
    const {pick}=fixture(text)
    const x=pick('x')
    expect(x.kind).toBe('bounded')
    if(x.kind!=='bounded')throw Error('expected bounded')
    expect(x.metadata.value.value).toBe(-120)
    expect(text.slice(x.range.start,x.range.end)).toBe('-1.2e+2')
    expect(x.metadata).toMatchObject({step:.5,min:-150,max:0})
    expect(text.slice(x.metadata.optionLiterals.step!.range.start,x.metadata.optionLiterals.step!.range.end)).toBe('.5')
    for(const name of ['step','min','max','y','b'])expect(pick(name).kind).toBe('ordinary')
    expect(pick('a')).toMatchObject({kind:'bounded',metadata:{step:1,max:9,value:{text:'+0',value:0}}})
  })
  it('uses canonical named/namespace/re-export/const alias, and proven unrelated shadows or type-only are ordinary',()=>{
    const text=header+`import * as sdk from '@nuinuicad/sdk'
import {renamed} from './other.ts'
import type {numeric as onlyType} from '@nuinuicad/sdk'
import {type typeReexport} from './other.ts'
const alias=sdk.numeric
const a=alias(/*a*/1,{step:2})
const b=renamed(/*b*/2,{min:0})
const c=sdk.numeric(/*c*/3,{max:6})
function shadow(){const n=(a:number,_options:object)=>a;return n(/*s*/4,{step:1})}
const fake:typeof n=(value)=>value
const d=fake(/*d*/5,{step:1})
const e=onlyType(/*e*/6,{step:1})
const t=typeReexport(/*t*/7,{step:1})
const Hand=definePart({draw:(input:{width:number})=>({drawing:{p:point(input.width,0)}})})
const hand=Hand({width:/*h*/8})`
    const {pick}=fixture(text,[{path:'other.ts',text:"export {numeric as renamed} from '@nuinuicad/sdk'; export type {numeric as typeReexport} from '@nuinuicad/sdk'"}])
    for(const name of ['a','b','c'])expect(pick(name).kind,name).toBe('bounded')
    for(const name of ['s','d','e','t','h'])expect(pick(name).kind,name).toBe('ordinary')
  })
  it('invalid or ambiguous specifications never fall through to native unbounded edit',()=>{
    const text=header+`const opts={step:1}
const a=n(/*a*/12,{})
const b=n(/*b*/12,{step:0})
const c=n(/*c*/12,{step:-1})
const d=n(/*d*/12,{min:5,max:2})
const e=n(/*e*/12,{step:1,step:2})
const f=n(/*f*/12,{foo:1})
const g=n(/*g*/12,opts)
const h=n(/*h*/12,{step:1+2})
const i=n(/*i*/12,{step:1e999})
const j=n(/*j*/12,{...opts})
const k=n(/*k*/12+1,{step:1})
const l=n(- /*l*/12,{step:1})
const m=unknown(/*m*/12,{step:1})
const dynamic=Math.random()>0.5?n:((v:number)=>v);const dyn=dynamic(/*dyn*/12,{step:1})
let mutable=n;const q=mutable(/*q*/12,{step:1})
const r=n?.(/*r*/12,{step:1})
function assigned(v:number){return v};(assigned as any)=n;const asg=assigned(/*asg*/12,{step:1})`
    const {pick}=fixture(text)
    for(const name of ['a','b','c','d','e','f','g','h','i','j','k','l','r'])expect(pick(name),name).toMatchObject({kind:'refused',reason:'invalid'})
    for(const name of ['m','q','dyn','asg'])expect(pick(name),name).toMatchObject({kind:'refused',reason:'unresolved'})
  })
  it('cold ordinary direct SDK calls need no Program; a possible shadow cannot inherit that proof',()=>{
    const text=header+"import * as cad from '@nuinuicad/sdk'\nconst a=point(/*p*/0,0);const b=cad.point(/*q*/3,4);const c=n(/*n*/5,{step:2})"
    const scope={projectId:'cold',file:'entry.ts',revision:'1',graphGeneration:1},index=indexNumericSource(text)
    const select=(source:string,at:string)=>{const i=source.indexOf('/*'+at+'*/')+at.length+4;return selectNumericSource(indexNumericSource(source),source,{start:i,end:i},scope)}
    expect(select(text,'p').kind).toBe('ordinary')
    expect(select(text,'q').kind).toBe('ordinary')
    expect(select(text,'n').kind).toBe('refused')
    const shadow=text+"\nfunction f(){const point=n;return point(/*s*/8,{step:2})}"
    expect(select(shadow,'p').kind).toBe('refused')
    expect(select(shadow,'s').kind).toBe('refused')
    expect(fixture(shadow).pick('s').kind).toBe('bounded')
    const at=text.indexOf('/*p*/')+5
    expect(selectNumericSource(index,text,{start:at,end:at},scope)).toMatchObject({kind:'ordinary'})
  })
  it('ambiguous imports and re-exports do not turn a recovered symbol into bounded authority',()=>{
    const duplicate=header+"import {point as n} from '@nuinuicad/sdk';const x=n(/*x*/2,{step:1})"
    expect(fixture(duplicate).pick('x')).toMatchObject({kind:'refused',reason:'unresolved'})
    const reexport="import {value} from './both.ts'; const x=value(/*x*/2,{step:1})"
    const files=[{path:'both.ts',text:"export * from './first.ts';export * from './second.ts'"},
      {path:'first.ts',text:"export {numeric as value} from '@nuinuicad/sdk'"},
      {path:'second.ts',text:"export const value=(n:number)=>n"}]
    expect(fixture(reexport,files).pick('x')).toMatchObject({kind:'refused',reason:'unresolved'})
  })
  it('an actually changed local dependency cannot reuse the prior canonical import receipt',()=>{
    const text="import {value} from './provider.ts'; const x=value(12,{step:1})"
    const previous=fixture(text,[{path:'provider.ts',text:"export {numeric as value} from '@nuinuicad/sdk'"}])
    const start=text.indexOf('12'),selection={start,end:start}
    expect(selectNumericSource(previous.index,text,selection,previous.scope,previous.receipt)).toMatchObject({kind:'bounded'})
    const changed={...previous.snapshot,files:[{path:'entry.ts',text},{path:'provider.ts',text:"import {numeric} from '@nuinuicad/sdk';export let value=numeric"}]}
    const scope={...previous.scope,graphGeneration:8}
    expect(selectNumericSource(previous.index,text,selection,scope,previous.receipt)).toMatchObject({kind:'refused',reason:'stale'})
    const fresh=inspectNumericSource(changed,'entry.ts',8)!
    expect(selectNumericSource(previous.index,text,selection,scope,fresh)).toMatchObject({kind:'refused',reason:'unresolved'})
  })
  it('cannot reuse forged, replaced, different graph/version/file or text receipt; syntax-only ordinary works without Program receipt',()=>{
    const text=header+'const a=n(12,{step:2}); const b=88'
    const {scope,index,receipt}=fixture(text),at=text.indexOf('12'),selection={start:at,end:at}
    expect(selectNumericSource(index,text,selection,scope)).toMatchObject({kind:'refused',reason:'unresolved'})
    expect(selectNumericSource(index,text,selection,scope,{...receipt})).toMatchObject({kind:'refused',reason:'unresolved'})
    for(const change of [{revision:'2'},{graphGeneration:8},{file:'other.ts'},{projectId:'other'}])expect(selectNumericSource(index,text,selection,{...scope,...change},receipt)).toMatchObject({kind:'refused',reason:'stale'})
    expect(selectNumericSource(index,text+' ',selection,scope,receipt)).toEqual({kind:'unavailable'})
    const b=text.indexOf('88')
    expect(selectNumericSource(index,text,{start:b,end:b},scope)).toMatchObject({kind:'ordinary'})
  })
  it('advances only an observed single literal edit over an unchanged graph and authored AST',()=>{
    const text=header+'const p=point(9,n(12,{step:2,max:13})); const q=point(-1,0)'
    const {scope,index,receipt}=fixture(text)
    const start=text.indexOf('9,'),range={start,end:start+1},updated={...scope,revision:'2'}
    const nextText=text.replace('9,','-10,'),next=indexNumericSource(nextText)
    const advanced=advanceNumericSourceReceipt(receipt,index,next,scope,updated,{range,oldText:'9',newText:'-10'})
    expect(advanced).toBeDefined()
    const partialText=text.replace('12,','13,'),partial=indexNumericSource(partialText),pos=text.indexOf('12')+1
    const partialReceipt=advanceNumericSourceReceipt(receipt,index,partial,scope,updated,{range:{start:pos,end:pos+1},oldText:'2',newText:'3'})
    expect(partialReceipt).toBeDefined()
    expect(selectNumericSource(partial,partialText,{start:pos,end:pos},updated,partialReceipt)).toMatchObject({kind:'bounded',metadata:{value:{value:13}}})

    const at=nextText.indexOf('12')
    expect(selectNumericSource(next,nextText,{start:at,end:at},updated,advanced)).toMatchObject({kind:'bounded',metadata:{step:2,max:13}})
    const thirdText=nextText.replace('12,','13,'),third=indexNumericSource(thirdText),thirdScope={...updated,revision:'3'}
    const stepped=advanceNumericSourceReceipt(advanced!,next,third,updated,thirdScope,{range:{start:at,end:at+2},oldText:'12',newText:'13'})
    expect(stepped).toBeDefined()
    expect(selectNumericSource(third,thirdText,{start:at,end:at},thirdScope,stepped)).toMatchObject({kind:'bounded',metadata:{value:{value:13}}})
    expect(advanceNumericSourceReceipt(receipt,index,next,scope,{...updated,graphGeneration:8},{range,oldText:'9',newText:'-10'})).toBeUndefined()
    expect(advanceNumericSourceReceipt(receipt,index,indexNumericSource(nextText+' '),scope,updated,{range,oldText:'9',newText:'-10'})).toBeUndefined()
    const option=text.indexOf('step:2')+'step:'.length
    expect(advanceNumericSourceReceipt(receipt,index,indexNumericSource(text.replace('step:2','step:3')),scope,updated,{range:{start:option,end:option+1},oldText:'2',newText:'3'})).toBeUndefined()
    const expression=header+'const x=1+2',expr=fixture(expression),two=expression.indexOf('+2')+1
    // Binary + must not become a different token/operator through "-2".
    expect(advanceNumericSourceReceipt(expr.receipt,expr.index,indexNumericSource(expression.replace('+2','+ +2')),expr.scope,{...expr.scope,revision:'2'},{range:{start:two,end:two+1},oldText:'2',newText:' +2'})).toBeUndefined()
  })
  it('native partial selections stay ordinary only after proving their complete containing token is not bounded',()=>{
    const text=header+'const a=110;const b=n(110,{max:200})'
    const {scope,index,receipt}=fixture(text),a=text.indexOf('110'),b=text.lastIndexOf('110')
    expect(selectNumericSource(index,text,{start:a+1,end:a+3},scope)).toMatchObject({kind:'ordinary',range:{start:a,end:a+3}})
    expect(selectNumericSource(index,text,{start:b+1,end:b+3},scope,receipt)).toMatchObject({kind:'refused',reason:'invalid'})
    expect(selectNumericSource(index,text,{start:b+1,end:b+1},scope,receipt)).toMatchObject({kind:'bounded'})
  })
  it('ordinary partial edits retain a valid neighboring bounded receipt even with invalid wrappers elsewhere',()=>{
    const text=header+'const ordinary=10;const bounded=n(10,{step:.5,max:16});const invalid=n(4,{step:0})'
    const {scope,index,receipt}=fixture(text),start=text.indexOf('10')+1
    const nextText=text.replace('ordinary=10','ordinary=11'),next=indexNumericSource(nextText),updated={...scope,revision:'2'}
    const advanced=advanceNumericSourceReceipt(receipt,index,next,scope,updated,{range:{start,end:start+1},oldText:'0',newText:'1'})
    expect(advanced).toBeDefined()
    const bounded=nextText.indexOf('n(10')+2
    expect(selectNumericSource(next,nextText,{start:bounded,end:bounded},updated,advanced)).toMatchObject({kind:'bounded',metadata:{step:.5,max:16}})
  })
  it('preserves the full geometry argument proof span and selective demand uses the literal wrapper only',async()=>{
    const text=header+'const Part=definePart({draw:()=>{const p=point(n((/*n*/12),{step:2,max:10}),3);return {drawing:{p}}}});export const view=canvas({draw:()=>Part({})})'
    const {snapshot}=fixture(text)
    const entry={file:'entry.ts',exportName:'view'},authority={...inspectPatternIdentity(snapshot,entry),trusted:true}
    const ordinary=await preparePattern(snapshot,entry,authority,{canvasPreview:true})
    const argument=ordinary.sourceSites!.calls.find(c=>c.operation==='point')!.arguments[0]!
    expect(text.slice(argument.value.start,argument.value.end)).toBe('n((/*n*/12),{step:2,max:10})')
    expect(argument.kind).toBe('expression')
    expect(text.slice(argument.numericMetadata!.value.range.start,argument.numericMetadata!.value.range.end)).toBe('12')
    const selective=await preparePattern(snapshot,entry,authority,{canvasPreview:true,selective:true})
    expect(selective.selective).toBeDefined()
    const invalid={...snapshot,files:[{path:entry.file,text:text.replace('step:2','step:2+1')}]}
    await expect(preparePattern(invalid,entry,{...inspectPatternIdentity(invalid,entry),trusted:true},{canvasPreview:true,selective:true})).rejects.toThrow('Unsupported selective Canvas')
    const fresh=await preparePattern(invalid,entry,{...inspectPatternIdentity(invalid,entry),trusted:true},{canvasPreview:true})
    expect(fresh.sourceSites).toBeDefined()
  })
})
