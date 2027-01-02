// Closed parity fixture for the shared physical calculation. This is not a
// formal declaration, Layer selection adapter, or source/output authority.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import test from 'node:test'
import { arc, bezier, join, point, polyline, segment } from '@nuinuicad/sdk'
import { canvasGeometry, initializeGeometryWasm } from '@nuinuicad/sdk/development'
import { compileFreshCanonicalText } from '@nuinuicad/nui-language/document'
import { buildEvaluationOptions } from '../../../src/geometry/productionEvaluationContext.ts'
import { prepareRustEvaluation } from '../../../src/geometry/rustEvaluationRunner.ts'
import { evaluationPayloadToResult } from '../../../src/geometry/evaluationPayload.ts'
import { buildOutputPlan, placeResolvedPathRecipe, placementSides, resolvePhysicalOutput } from '../../../src/output/outputCore.ts'
import {legacyLayoutSource,assertLayoutPhysicalOracle,printCases,assertPrintPhysicalOracle} from './formal-layout-oracle.ts'

const source = [
  'nui 1',
  'style Filled {',
  '  width: 2px,',
  '  color: #123456,',
  '  fill: #abcdef,',
  '  fillOpacity: 0.5,',
  '}',
  'layer omitted',
  'point Origin = coordinate(x: 2, y: 3)',
  'namespace Pattern {',
  '  line Main = segment(start: (7, 6), end: (8, 9))',
  '  curve Bezier = bezier(start: (7, 6), end: (17, 6), startAngle: 90, startLength: 2, endAngle: 180, endLength: 3)',
  '  arc Sweep = arc(center: (12, 10), radius: 4, start: 15, end: 105, direction: @counterclockwise)',
  '  line Open = polyline(points: [(7, 6), (12, 13), (17, 6)], closed: false)',
  '  line FilledOutline[Filled] = polyline(points: [(7, 6), (17, 6), (17, 16), (7, 16)], closed: true)',
  '  line A = segment(start: (30, 6), end: (40, 6))',
  '  line B = segment(start: (40, 6), end: (40, 16))',
  '  line Joined = join(paths: [A, B], closed: false)',
  '  line Excluded in omitted = segment(start: (10000, 10000), end: (20000, 10000))',
  '}',
  'group PatternSet = [Pattern::Main, Pattern::Bezier, Pattern::Sweep, Pattern::Open, Pattern::FilledOutline, Pattern::Joined]',
  'layout L {',
  '  place PatternSet(origin: Origin, at: (40, 226), scale: 2, angle: 90, mirror: both)',
  '  place PatternSet(origin: Origin, at: (400, 30), scale: 1, angle: 0, mirror: true)',
  '}',
  'svg S(layout: L, layers: [default], margin: 4)',
  'print P(layout: L, layers: [default], paper: a4, orientation: portrait, overlap: 10)',
  // A valid but empty selector, not a missing/unsupported source.
  'svg Empty(layout: L, layers: [omitted], margin: 4)',
].join('\n')

function evaluateLegacyFixture(text) {
  const compiled=compileFreshCanonicalText(text)
  assert.notEqual(compiled.status,'fatal',JSON.stringify(compiled.diagnostics))
  assert.ok(compiled.doc)
  const doc=compiled.doc
  const prepared=prepareRustEvaluation(doc.document.elements,buildEvaluationOptions({
    compiledDocument:doc,evaluationLimitIndex:doc.document.evaluationLimitIndex
  }))
  assert.ok(prepared.rustEligible)
  // Native CI lane prebuilds exactly this stdio binary. Local evidence uses
  // an explicitly supplied, current isolated artifact, never a Cargo fallback.
  const binary=process.env.NUI_PHYSICAL_NATIVE_ORACLE ?? resolve('rust-evaluator/target/debug/evaluation_stdio')
  const response=spawnSync(binary,[],{input:JSON.stringify({id:1,input:prepared.input})+'\n',encoding:'utf8',timeout:30000,maxBuffer:16*1024*1024})
  assert.equal(response.error,undefined)
  assert.equal(response.status,0,response.stderr)
  const frame=JSON.parse(response.stdout.trim())
  assert.equal(frame.id,1)
  assert.equal(frame.error,undefined)
  const evaluation=evaluationPayloadToResult(frame.payload)
  assert.deepEqual(evaluation.errors,[])
  const plan=output=>buildOutputPlan({compiledDocument:doc,output,evaluation})
  return {doc,evaluation,plan}
}
function legacyFixture(){
  const {doc,evaluation,plan}=evaluateLegacyFixture(source)
  return {doc,evaluation,svg:plan(doc.document.svgOutputs[0]),print:plan(doc.document.printOutputs[0]),empty:plan(doc.document.svgOutputs[1])}
}

function sdkFixture() {
  const wasm=process.env.NUI_GEOMETRY_WASM
  assert.ok(wasm,'Set NUI_GEOMETRY_WASM')
  initializeGeometryWasm(new WebAssembly.Module(readFileSync(wasm)))
  const a=point(7,6),b=point(17,6),c=point(17,16),d=point(7,16)
  const joint=point(40,6)
  const native={
    Main:segment(a,point(8,9)),
    Bezier:bezier(a,b,{startAngle:90,startLength:2,endAngle:180,endLength:3}),
    Sweep:arc(point(12,10),4,15,105,'counterclockwise'),
    Open:polyline([a,point(12,13),b],false),
    FilledOutline:polyline([a,b,c,d],true),
    Joined:join([segment(point(30,6),joint),segment(joint,point(40,16))],false)
  }
  // Explicit closed fixture roster and actual native evidence; not an
  // adapter from arbitrary Canvas records or an occurrence-dedup inference.
  const row=(name,kind)=>{
    const evidence=canvasGeometry(native[name],[name])
    assert.ok(evidence)
    assert.equal(evidence.kind,kind)
    assert.deepEqual(evidence.path,[name])
    return evidence
  }
  const origin=canvasGeometry(point(2,3),['Origin'])
  assert.equal(origin.kind,'point')
  const line=row('Main','segment'),curve=row('Bezier','bezier'),sweep=row('Sweep','arc')
  const open=row('Open','polyline'),outline=row('FilledOutline','polyline'),joined=row('Joined','joinedPath')
  const linePath=s=>({kind:'line',start:s.start,end:s.end})
  assert.equal(open.closed,false)
  assert.equal(outline.closed,true)
  assert.equal(outline.segments.length,4)
  assert.equal(joined.closed,false)
  assert.ok(joined.segments.every(s=>s.kind==='line'))
  return {
    origin:origin.point,
    recipes:[
      ['Main',{kind:'paths',segments:[linePath(line)]}],
      ['Bezier',{kind:'paths',segments:curve.segments.map(s=>({kind:'bezier',...s}))}],
      ['Sweep',{kind:'paths',segments:[{kind:'arc',center:sweep.center,radius:sweep.radius,startAngleDeg:sweep.startAngleDeg,sweepAngleDeg:sweep.sweepAngleDeg}]}],
      ['Open',{kind:'polyline',segments:open.segments.map(linePath),closed:open.closed}],
      ['FilledOutline',{kind:'polyline',segments:outline.segments.map(linePath),closed:outline.closed}],
      ['Joined',{kind:'joinedPath',segments:joined.segments.map(linePath)}],
    ]
  }
}

// Compare complete semantic data while allowing the bounded native f64
// representation difference and distinct source identity on each route.
function equalGeometry(actual,expected,path='') {
  if(typeof expected==='number'){
    assert.ok(typeof actual==='number'&&Math.abs(actual-expected)<1e-9,`${path}: ${actual} != ${expected}`)
  }else if(Array.isArray(expected)){
    assert.ok(Array.isArray(actual))
    assert.equal(actual.length,expected.length,path)
    expected.forEach((v,i)=>equalGeometry(actual[i],v,path+'['+i+']'))
  }else if(expected&&typeof expected==='object'){
    assert.ok(actual&&typeof actual==='object',path)
    const keys=x=>Object.keys(x).filter(k=>k!=='elementId').sort()
    assert.deepEqual(keys(actual),keys(expected),path)
    keys(expected).forEach(k=>equalGeometry(actual[k],expected[k],path+'.'+k))
  }else assert.equal(actual,expected,path)
}
const mmPerPx=25.4/96
const stroke={widthMm:mmPerPx,style:'solid',colorHex:'#31322f'}
const filledStroke={widthMm:2*mmPerPx,style:'solid',colorHex:'#123456'}
const fill={colorHex:'#abcdef',opacity:0.5}
const svgSettings={kind:'svg',marginMm:4}
const printSettings={kind:'print',paper:'a4',orientation:'portrait',paperWidthMm:210,paperHeightMm:297,overlapMm:10}

test('native SDK path recipes and independent native legacy document share physical transforms and bounds without output identity',()=>{
  const legacy=legacyFixture()
  const {origin,recipes}=sdkFixture()
  const placements=[
    {at:{x:40,y:226},scale:2,angleDeg:90,mirror:'both'},
    {at:{x:400,y:30},scale:1,angleDeg:0,mirror:true}
  ].map(p=>placementSides(p.mirror,mirror=>recipes.flatMap(([name,recipe])=>
    placeResolvedPathRecipe(recipe,name,name,name==='FilledOutline'?filledStroke:stroke,
      name==='FilledOutline'?fill:undefined,{origin,at:p.at,scale:p.scale,angleDeg:p.angleDeg,mirror}))))
  assert.equal(placements.length,2)
  assert.deepEqual(placements.map(p=>p.length),[12,6])
  assert.deepEqual(legacy.svg.placements.map(p=>p.drawables.length),[12,6])
  assert.notEqual(legacy.svg.placements[0].id,legacy.svg.placements[1].id)
  assert.equal(legacy.svg.placements[0].drawables[0].elementId,legacy.svg.placements[1].drawables[0].elementId)
  for(let i=0;i<placements.length;i++)equalGeometry(placements[i],legacy.svg.placements[i].drawables)
  const drawables=placements.flat()
  const svg=resolvePhysicalOutput(svgSettings,drawables),print=resolvePhysicalOutput(printSettings,drawables)
  for(const [actual,expected] of [[svg,legacy.svg],[print,legacy.print]]){
    for(const k of ['drawables','empty','renderedBounds','bounds','rustPayload','svg','print'])equalGeometry(actual[k],expected[k],k)
    for(const key of ['outputId','outputName','layoutId','placements','exportEligible'])assert.equal(Object.hasOwn(actual,key),false)
  }
  // Independent exact transform and fixed physical stroke, not just agreement.
  const ordinary=placements[0][0],mirrored=placements[0][6],copy=placements[1][0]
  equalGeometry(ordinary.start,{x:34,y:236})
  equalGeometry(mirrored.start,{x:34,y:216})
  equalGeometry(copy.start,{x:395,y:33})
  assert.equal(ordinary.stroke.widthMm,mmPerPx)
  assert.equal(placements[0][4].stroke.widthMm,2*mmPerPx)
  assert.deepEqual(placements[0][4].fill,fill)
  assert.equal(print.print.columns,3)
  // Joined endpoint x=40 transforms to y=302, beyond the 277 mm stride.
  assert.equal(print.print.rows,2)
  assert.deepEqual(print.print.pages.map(p=>p.origin),[{x:-10,y:-10},{x:180,y:-10},{x:370,y:-10},{x:-10,y:267},{x:180,y:267},{x:370,y:267}])
  equalGeometry(svg.svg.widthMm,svg.renderedBounds.width+8)
  assert.ok(legacy.empty.empty)
  equalGeometry(resolvePhysicalOutput(svgSettings,[]).svg,legacy.empty.svg)
  assert.equal(resolvePhysicalOutput(printSettings,[]).print.pages.length,0)
  assert.throws(()=>resolvePhysicalOutput({...svgSettings,marginMm:-1},[]),/margin/)
  assert.throws(()=>resolvePhysicalOutput({...printSettings,overlapMm:105},[]),/usable width/)

  // Malformed legacy evaluation data, not an authored native polyline:
  // preserve the old adapter's suppression even beside valid geometry.
  const openGeometry=[...legacy.evaluation.computedGeometry.values()].find(g=>g.name==='Open'&&g.kind==='polyline')
  assert.ok(openGeometry)
  const computedGeometry=new Map(legacy.evaluation.computedGeometry)
  computedGeometry.set(openGeometry.elementId,{...openGeometry,segments:[]})
  const malformed={...legacy.evaluation,computedGeometry}
  for(const [output,original] of [[legacy.doc.document.svgOutputs[0],legacy.svg],[legacy.doc.document.printOutputs[0],legacy.print]]){
    const actual=buildOutputPlan({compiledDocument:legacy.doc,output,evaluation:malformed})
    const expected=original.drawables.filter(d=>d.elementId!==openGeometry.elementId)
    assert.equal(original.drawables.length-expected.length,3)
    assert.deepEqual(actual.drawables,expected)
    assert.deepEqual(actual.rustPayload.drawables,expected)
    assert.equal(actual.empty,false)
    assert.ok(Object.values(actual.renderedBounds).every(Number.isFinite))
  }
})

test('resolved geometry and rendered stroke bounds retain distinct physical edge and valid-empty rules',()=>{
  const line=(endX,startX=0)=>placeResolvedPathRecipe({
    kind:'paths',segments:[{kind:'line',start:{x:startX,y:0},end:{x:endX,y:0}}]
  },'line','line',{...stroke,widthMm:1},undefined,{origin:{x:0,y:0},at:{x:0,y:0},scale:1,angleDeg:0,mirror:false})
  const atEdge=resolvePhysicalOutput(printSettings,line(190))
  // A4 with 10 mm overlap has 190 mm usable width. A 1 mm physical
  // stroke exceeds that useful border but remains within physical paper.
  assert.equal(atEdge.print.columns,1)
  assert.equal(atEdge.print.rows,1)
  assert.deepEqual(atEdge.renderedBounds,{minX:-0.5,minY:-0.5,maxX:190.5,maxY:0.5,width:191,height:1})
  assert.equal(atEdge.print.warning,null)
  assert.equal(resolvePhysicalOutput(printSettings,line(190.001)).print.columns,2)
  assert.deepEqual(resolvePhysicalOutput(printSettings,line(190,-10)).print.warning,{kind:'physical-paper-overflow'})
  assert.equal(resolvePhysicalOutput(svgSettings,line(190)).svg.widthMm,199)
  const empty=resolvePhysicalOutput(svgSettings,[])
  assert.equal(empty.empty,true)
  assert.deepEqual(empty.svg,{widthMm:0,heightMm:0,viewBox:{x:0,y:0,width:0,height:0}})
  // New selected recipes cannot masquerade as a valid empty selection.
  for(const recipe of [
    {kind:'paths',segments:[]},{kind:'offsetLine',segments:[]},
    {kind:'joinedPath',segments:[]},{kind:'polyline',segments:[],closed:false},
    {kind:'polyline',segments:[],closed:true}
  ])assert.throws(()=>placeResolvedPathRecipe(recipe,'missing','missing',stroke,undefined,
    {origin:{x:0,y:0},at:{x:0,y:0},scale:1,angleDeg:0,mirror:false}),/no resolved segments/)
  // No false valid-empty result when a selected recipe has invalid geometry.
  assert.throws(()=>resolvePhysicalOutput(svgSettings,line(Number.NaN)),/invalid rendered bounds/)
})


// Same analytic oracle as the actual private saved SVG Worker fixture;
// this document is independently authored and evaluated by real Rust.
test('independent native legacy document agrees with the private formal SVG physical oracle',()=>{
  const {doc,plan}=evaluateLegacyFixture(legacyLayoutSource)
  const svg=plan(doc.document.svgOutputs[0])
  assertLayoutPhysicalOracle(svg.placements,svg)
})

test('strict canonical SVG analytic preflight refuses hidden invalid grouped primitive and cubic discriminant overflow',()=>{
  const valid={kind:'line',start:{x:0,y:0},end:{x:0,y:1}}
  const invalidArc={kind:'arc',center:{x:1e308,y:0},radius:1e308,startAngleDeg:0,sweepAngleDeg:10}
  const joined={kind:'joinedPath',elementId:'test',name:'joined',segments:[valid,invalidArc],stroke}
  assert.throws(()=>resolvePhysicalOutput(svgSettings,[joined],true),/arc bounds/)
  const invalidLine={kind:'line',start:{x:-1e308,y:0},end:{x:1e308,y:0}}
  const polyline={kind:'polyline',elementId:'test',name:'polyline',segments:[valid,invalidLine],closed:false,stroke}
  assert.throws(()=>resolvePhysicalOutput(svgSettings,[polyline],true),/line bounds/)
  const cubic={kind:'bezier',start:{x:0,y:0},control1:{x:1e155,y:0},control2:{x:0,y:0.1},end:{x:0,y:0.1},
    elementId:'test',name:'cubic',stroke}
  assert.throws(()=>resolvePhysicalOutput(svgSettings,[cubic],true),/cubic discriminant/)
  const normal={...cubic,control1:{x:1e6,y:0}}
  // x(t)=3*(1-t)^2*t*1e6 has its maximum at t=1/3.
  const actual=resolvePhysicalOutput(svgSettings,[normal],true)
  equalGeometry(actual.svg.widthMm,4e6/9+stroke.widthMm+8)
  equalGeometry(actual,resolvePhysicalOutput(svgSettings,[normal]))
  const tinyArc={...invalidArc,center:{x:1,y:1},radius:Number.MIN_VALUE,elementId:'tiny',name:'tiny',stroke}
  assert.throws(()=>resolvePhysicalOutput(svgSettings,[tinyArc],true),/arc bounds collapse/)
  const tinyStroke={...valid,elementId:'tiny',name:'tiny',stroke:{...stroke,widthMm:Number.MIN_VALUE}}
  assert.throws(()=>resolvePhysicalOutput(svgSettings,[tinyStroke],true),/stroke expansion/)
  const zero=placeResolvedPathRecipe({kind:'paths',segments:[{kind:'line',start:{x:0,y:0},end:{x:0,y:0}}]},
    'zero','zero',stroke,undefined,{origin:{x:0,y:0},at:{x:0,y:0},scale:1,angleDeg:0,mirror:false},true)
  equalGeometry(resolvePhysicalOutput(svgSettings,zero,true),resolvePhysicalOutput(svgSettings,zero))
})

test('independent legacy native print plan agrees with all private selected physical page oracle formats',()=>{
  for(const settings of printCases){
    const source=legacyLayoutSource.replace('svg S(layout: L, layers: [default], margin: 4)',`print P(layout: L, layers: [default], paper: ${settings.paper}, orientation: ${settings.orientation}, overlap: 10)`)
    const {doc,plan}=evaluateLegacyFixture(source)
    const result=plan(doc.document.printOutputs[0])
    assertPrintPhysicalOracle(result.placements,result,settings,result.print.pages)
  }
})
