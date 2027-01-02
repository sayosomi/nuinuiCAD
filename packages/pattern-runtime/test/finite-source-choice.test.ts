// @vitest-environment node
import {describe,expect,it} from 'vitest'
import {advanceFiniteSourceReceipt,finiteSourceGraphCurrent,indexNumericSource,inspectNumericSource,inspectPatternIdentity,selectNumericSource} from '../src/compiler'
import type {NumericSourceScope} from '../src/compiler'
const scope:NumericSourceScope={projectId:'finite',file:'entry.ts',revision:'1',graphGeneration:8}
const fixture=(text:string,other:readonly {path:string;text:string}[]=[])=>{
  const snapshot={projectId:scope.projectId,revision:scope.revision,files:[{path:scope.file,text},...other],dependencies:[]}
  const index=indexNumericSource(text),receipt=inspectNumericSource(snapshot,scope.file,scope.graphGeneration)!
  const select=(label:string)=>{const start=text.indexOf('/*'+label+'*/')+label.length+4;expect(start).toBeGreaterThan(label.length+3);return selectNumericSource(index,text,{start,end:start},scope,receipt)}
  return {snapshot,index,receipt,select}
}
const header=`import {point,segment,bezier,tangentOffset,offsetLine,commonTangent,arc,onLine,extract,extendTrim,edge,corner,lineAngle,polyline,join,intersection,transform,style,definePart} from '@nuinuicad/sdk'
const a=point(0,0),b=point(10,10),line=segment(a,b),curve=bezier(a,0,2,b,0,2),arc1=arc(a,10,0,90,/*arc*/'clockwise')
`
describe('checked finite Source choice',()=>{
  it('covers actual SDK typed roles and old order, including named, mixed and positional forms',()=>{
    const text=header+`const t=tangentOffset({line:curve,base:a,distance:1,curveSide:/*side*/'convex'})
const t2=tangentOffset(curve,a,{distance:1,curveSide:/*side2*/"concave"})
const off=offsetLine([line],1,{side:/*off*/'left',closed:/*close*/false,suppressTrimWarnings:/*warn*/true})
const tan=commonTangent(arc1,arc1,/*kind*/'external',/*tanSide*/'left')
const on=onLine(line,2,/*on*/'end'),ex=extract(line,/*ex*/'start',/*exRight*/'end')
const et=extendTrim(line,/*et*/'end',b),e=edge(line,/*edge*/'start',line,/*edge2*/'end'),c=corner(line,/*corner*/'start',line,/*corner2*/'end',3),angle=lineAngle(line,/*angle*/'start',line,/*angle2*/'end')
const p=polyline([a,b],/*poly*/true),j=join([line],/*join*/false),i=intersection(line,line,1,/*inter*/true)
const tx=transform(line,{from:a,mirrorX:/*mirror*/false})
const styled=style(line,{lineType:/*type*/'solid',visible:/*visible*/true,color:/*color*/'accent',fill:/*fill*/'none',background:/*bg*/'muted'})`
    const {select}=fixture(text)
    const groups:readonly [readonly string[],readonly (string|boolean)[]][]=[
      [['arc'],['counterclockwise','clockwise']],[['side','side2'],['convex','concave']],[['off'],['right','left']],
      [['close','warn','poly','join','inter','mirror','visible'],[false,true]],[['kind'],['external','internal']],[['tanSide'],['left','right']],
      [['on','ex','exRight','et','edge','edge2','corner','corner2','angle','angle2'],['start','end']],[['type'],['solid','dashed','dotted']],
      [['color'],['foreground','muted','accent','info','warning','error']],[['fill','bg'],['foreground','muted','accent','info','warning','error','none']]]
    for(const [labels,values] of groups)for(const label of labels)expect(select(label),label).toMatchObject({kind:'choice',values})
  })
  it('uses explicit authored alias declaration order and true contextual fields, never inferred singleton or free strings',()=>{
    const text=header+`import type {Mode} from './types.ts';import type {CurveSide,Style,OffsetLineOptions} from '@nuinuicad/sdk';const side:CurveSide=/*sdkAlias*/'concave';const appearance:Style={lineType:/*sdkStyle*/'dashed',color:/*sdkColor*/'muted'};const options:OffsetLineOptions={side:/*sdkOption*/'right'};type Choice=Mode;const chosen:Choice=/*var*/'x';const obj:{mode:Choice}={mode:/*record*/'z'}
const Hand=definePart((input:{mode:Choice;flag:boolean})=>({a}));const hand=Hand({mode:/*part*/'y',flag:/*flag*/false});
function f(choice:Choice=/*default*/'z'){return choice};const v=f(/*arg*/'y');const flag:boolean=/*bool*/true;const flag2:true|false=/*bool2*/false;
const free:string=/*free*/'x';const singleton:'x'=/*single*/'x';const inferred=/*inferred*/'x';const bad:any=/*any*/'x';const unknown:unknown=/*unknown*/'x';const auto=/*auto*/true;
const styled=style(line,{color:/*hex*/'#ffffff'});const fake:typeof tangentOffset=tangentOffset;const t=fake(curve,a,{distance:1,curveSide:/*fake*/'convex'})`
    const {select}=fixture(text,[{path:'types.ts',text:"export type Mode='z'|'x'|'y'"}])
    for(const label of ['var','record','part','default','arg'])expect(select(label),label).toMatchObject({kind:'choice',values:['z','x','y']})
    expect(select('sdkAlias')).toMatchObject({kind:'choice',values:['convex','concave']})
    expect(select('sdkStyle')).toMatchObject({kind:'choice',values:['solid','dashed','dotted']})
    expect(select('sdkColor')).toMatchObject({kind:'choice',values:['foreground','muted','accent','info','warning','error']})
    expect(select('sdkOption')).toMatchObject({kind:'choice',values:['right','left']})
    for(const label of ['flag','bool','bool2'])expect(select(label),label).toMatchObject({kind:'choice',values:[false,true]})
    for(const label of ['free','single','inferred','any','unknown','auto','hex'])expect(select(label),label).toEqual({kind:'choiceRefused'})
    // A true immutable alias of the actual SDK function is valid.
    expect(select('fake')).toMatchObject({kind:'choice',values:['convex','concave']})
  })
  it('refuses SDK-name impostors, invalid argument/property and partial or stale tokens',()=>{
    const text=header+`const t=tangentOffset(curve,a,{distance:1,curveSide:/*ok*/'convex'});function bad(){const tangentOffset=(s:string)=>s;return tangentOffset(/*shadow*/'convex')}
const fake:typeof tangentOffset=((..._args:unknown[])=>a) as typeof tangentOffset;const t2=fake(curve,a,{distance:1,curveSide:/*fake*/'convex'});
const t3=tangentOffset(curve,a,{distance:1,curveSide:/*invalid*/'x'});const t4=tangentOffset(curve,a,{distance:1,curveSide:/*dup*/'convex',curveSide:'concave'});`
    const {select,index,receipt}=fixture(text)
    for(const label of ['shadow','fake','invalid','dup'])expect(select(label),label).toEqual({kind:'choiceRefused'})
    const selected=select('ok');expect(selected.kind).toBe('choice');if(selected.kind!=='choice')throw Error()
    const {start,end}=selected.range
    for(const selection of [{start,end},{start:start+1,end:end-1},{start:start+2,end:start+2}])expect(selectNumericSource(index,text,selection,scope,receipt)).toBe(selected)
    expect(selectNumericSource(index,text,{start:start+1,end:end-2},scope,receipt)).toEqual({kind:'choiceRefused'})
    expect(selectNumericSource(index,text,{start,end},{...scope,revision:'2'},receipt)).toEqual({kind:'choiceRefused'})
    expect(selectNumericSource(index,text,{start,end},scope,{...receipt})).toEqual({kind:'choiceRefused'})
  })
  it('advances only the exact admitted native literal and retires unrelated decisions, preserving source and graph identity',()=>{
    const text=header+`const t=tangentOffset(curve,a,{distance:3*5,curveSide:/*side*/'convex'});const mode:'x'|'y'=/*mode*/'x'`
    const {select,index,receipt,snapshot}=fixture(text),choice=select('side');if(choice.kind!=='choice')throw Error()
    const {range}=choice,edit={range,oldText:"'convex'",newText:"'concave'"},changed=text.slice(0,range.start)+edit.newText+text.slice(range.end),next=indexNumericSource(changed),updated={...scope,revision:'2'}
    const continued=advanceFiniteSourceReceipt(receipt,index,next,scope,updated,edit,choice)!
    expect(continued).toBeDefined()
    const after=selectNumericSource(next,changed,{start:range.start,end:range.start+edit.newText.length},updated,continued)
    expect(after).toMatchObject({kind:'choice',literal:{value:'concave'},values:['convex','concave']})
    expect(changed).toContain('distance:3*5')
    const mode=changed.indexOf('/*mode*/')+8
    expect(selectNumericSource(next,changed,{start:mode,end:mode},updated,continued)).toEqual({kind:'choiceRefused'})
    const current={...snapshot,revision:'2',files:[{path:scope.file,text:changed}]}
    expect(finiteSourceGraphCurrent(continued,inspectPatternIdentity(current,{file:scope.file,exportName:''}),updated)).toBe(true)
    expect(finiteSourceGraphCurrent(continued,inspectPatternIdentity({...current,files:[...current.files,{path:'extra.ts',text:'const x=0'}]},{file:scope.file,exportName:''}),updated)).toBe(false)
    expect(advanceFiniteSourceReceipt(receipt,index,next,scope,updated,edit,{...choice})).toBeUndefined()
    expect(advanceFiniteSourceReceipt(receipt,index,next,scope,updated,{...edit,newText:"'bad'"},choice)).toBeUndefined()
    expect(advanceFiniteSourceReceipt(receipt,index,indexNumericSource(changed+'\n'),scope,updated,edit,choice)).toBeUndefined()
  })
})

it('covers named generic extract branches and separately typed SDK option records without widening narrowed fields',()=>{
  const text=header+`import type {ExtractInput,PathEndpoint} from '@nuinuicad/sdk'
const x=extract({source:line,left:/*namedLeft*/'start',right:/*namedRight*/'end'})
const opts:ExtractInput={source:line,left:/*typedLeft*/'start',right:/*typedRight*/'end'}
const optExtract=extract(opts)
const endpoints:ExtractInput<PathEndpoint,PathEndpoint>={source:line,left:/*explicitLeft*/'start',right:/*explicitRight*/'end'}
const restricted:ExtractInput<'start','end'>={source:line,left:/*restrictedLeft*/'start',right:/*restrictedRight*/'end'}
const mixed:ExtractInput={source:line,left:a,right:/*mixedRight*/'end'}
const fixed=extract<'start','end'>(line,/*fixedLeft*/'start',/*fixedRight*/'end')
const fixedNamed=extract<'start','end'>({source:line,left:/*fixedNamedLeft*/'start',right:/*fixedNamedRight*/'end'})
const both=extract<PathEndpoint,PathEndpoint>({source:line,left:/*bothLeft*/'start',right:/*bothRight*/'end'})`
  const {select}=fixture(text)
  const actual=Object.fromEntries(['namedLeft','namedRight','typedLeft','typedRight','explicitLeft','explicitRight','restrictedLeft','restrictedRight','mixedRight','fixedLeft','fixedRight','fixedNamedLeft','fixedNamedRight','bothLeft','bothRight'].map(name=>[name,select(name).kind]))
  expect(actual).toEqual({namedLeft:'choice',namedRight:'choice',typedLeft:'choice',typedRight:'choice',explicitLeft:'choice',explicitRight:'choice',restrictedLeft:'choiceRefused',restrictedRight:'choiceRefused',mixedRight:'choice',fixedLeft:'choiceRefused',fixedRight:'choiceRefused',fixedNamedLeft:'choiceRefused',fixedNamedRight:'choiceRefused',bothLeft:'choice',bothRight:'choice'})
})

it('covers each current named SDK role and respects explicitly fixed generic option domains',()=>{
  const text=header+`const t=tangentOffset({line:curve,base:a,distance:1,curveSide:/*tc*/'convex'})
const off=offsetLine({sources:[line],distance:1,side:/*os*/'left',closed:/*oc*/false,suppressTrimWarnings:/*ow*/true})
const tan=commonTangent({first:arc1,second:arc1,kind:/*tk*/'external',side:/*ts*/'left'})
const ar=arc({center:a,radius:10,startAngle:0,endAngle:90,direction:/*ad*/'clockwise'})
const on=onLine({path:line,distance:2,from:/*of*/'end'})
const ex=extract({source:line,left:/*el*/'start',right:/*er*/'end'})
const trim=extendTrim({source:line,endpoint:/*te*/'end',target:b})
const e=edge({line1:line,endpoint1:/*e1*/'start',line2:line,endpoint2:/*e2*/'end'})
const co=corner({line1:line,endpoint1:/*c1*/'start',line2:line,endpoint2:/*c2*/'end',radius:3})
const an=lineAngle({line1:line,endpoint1:/*a1*/'start',line2:line,endpoint2:/*a2*/'end'})
const p=polyline({points:[a,b],closed:/*pc*/true}), j=join({paths:[line],closed:/*jc*/false}), i=intersection({line1:line,line2:line,index:1,extensions:/*ie*/true})
const tr=transform({source:line,from:a,mirrorX:/*tm*/false})
const fixed=offsetLine<{side:'left'}>([line],1,{side:/*fixed*/'left'})
const allowed=offsetLine<{side:'left'|'right'}>([line],1,{side:/*allowed*/'right'})`
  const {select}=fixture(text)
  const groups:readonly [readonly string[],readonly (string|boolean)[]][]=[
    [['tc'],['convex','concave']],[['os','allowed'],['right','left']],[['oc','ow','pc','jc','ie','tm'],[false,true]],
    [['tk'],['external','internal']],[['ts'],['left','right']],[['ad'],['counterclockwise','clockwise']],
    [['of','el','er','te','e1','e2','c1','c2','a1','a2'],['start','end']]
  ]
  for(const [labels,values] of groups)for(const label of labels)expect(select(label),label).toMatchObject({kind:'choice',values})
  expect(select('fixed')).toEqual({kind:'choiceRefused'})
})


it('retains explicit instantiated types through checked SDK callable alias annotations and chains',()=>{
  const text=header+`import type {PathEndpoint} from '@nuinuicad/sdk'
const narrow:typeof extract<'start','end'>=extract
const x=narrow(line,/*narrowLeft*/'start',/*narrowRight*/'end')
const y=narrow({source:line,left:/*narrowNamedLeft*/'start',right:/*narrowNamedRight*/'end'})
const chain=narrow
const z=chain(line,/*narrowChain*/'start','end')
const restricted:typeof offsetLine<{side:'left'}>=offsetLine
const q=restricted([line],1,{side:/*narrowOffset*/'left'})
const broad:typeof extract<PathEndpoint,PathEndpoint>=extract
const v=broad({source:line,left:/*broadLeft*/'start',right:/*broadRight*/'end'})
const generic:typeof extract=extract
const w=generic(line,/*genericLeft*/'start','end')`
  const {select}=fixture(text)
  for(const name of ['narrowLeft','narrowRight','narrowNamedLeft','narrowNamedRight','narrowChain','narrowOffset'])expect(select(name),name).toEqual({kind:'choiceRefused'})
  for(const name of ['broadLeft','broadRight','genericLeft'])expect(select(name),name).toMatchObject({kind:'choice',values:['start','end']})
})
