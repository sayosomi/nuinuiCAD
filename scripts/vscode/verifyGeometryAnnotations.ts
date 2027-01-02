/// <reference lib="dom" />
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Worker} from 'node:worker_threads'
import type {CanvasGeometry,SourceOutput} from '@nuinuicad/sdk/development'
import {preparePattern,inspectPatternIdentity,type PatternSnapshot} from '../../packages/pattern-runtime/src/compiler.ts'
import {acceptReturnedParts} from '../../packages/pattern-runtime/src/returned-parts.ts'
import {fixtureFromSource,optionsFor,createRustStdioParityClient} from '../../test/evaluationParitySupport.ts'
import {prepareRustEvaluation} from '../../src/geometry/rustEvaluationRunner.ts'
import {evaluationPayloadToResult,type EvaluationPayload} from '../../src/geometry/evaluationPayload.ts'
import {projectCanvasLayerPresentation,canvasLayerVisibleElementIds,changeCanvasLayerViewOverrides} from '../../src/model/canvasLayerPresentation.ts'
import {projectTypeScriptPresentation} from '../../src/geometry/typeScriptPresentation.ts'
import {acceptTypeScriptLayerView,changeTypeScriptLayerView} from '../../src/vscode/typeScriptLayerView.ts'

const wasm=readFileSync(process.env.NUI_GEOMETRY_WASM!)
const legacy=readFileSync('test/fixtures/geometry-annotations/Annotation.nui','utf8')
const authored=readFileSync('test/fixtures/geometry-annotations/Annotation.ts','utf8')
type XY=readonly [number,number]
type Oracle=Readonly<{kind:'point';at:XY}|{kind:'line';from:XY;to:XY}|{kind:'arc';from:XY;to:XY;center:XY;radius:number;sweep:number;length:number}>
const point=(x:number,y:number):Oracle=>({kind:'point',at:[x,y]})
const line=(from:XY,to:XY):Oracle=>({kind:'line',from,to})
const r=Math.sqrt(50),arcMid:XY=[20+r,30+r]
const marks={
  StartMark:point(30,0),EndMark:point(70,0),RatioMark:point(30,0),
  ArcMark:point(...arcMid),ArcFromStart:point(...arcMid),ArcFromEnd:point(...arcMid),
  StartTick:line([30,0],[30,2]),EndTick:line([70,0],[70,2]),
  ArcTick:line(arcMid,[20+8/Math.sqrt(2),30+8/Math.sqrt(2)])
}
const dimensions={
  Dimension:line([0,12],[100,12]),DimensionStart:line([0,12],[0,14]),DimensionEnd:line([100,12],[100,14]),
  Measurement:point(40,40),AngleMeasure:point(5*Math.PI/2,90)
}
const body:Record<string,Oracle>={
  Base:line([0,0],[100,0]),
  Curve:{kind:'arc',from:[30,30],to:[20,40],center:[20,30],radius:10,sweep:90,length:5*Math.PI},
  ...marks,...dimensions
}
const close=(a:number,b:number,label:string)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<1e-8,label+': '+a+' != '+b)
const xy=(p:{x:number;y:number},e:XY,label:string)=>{close(p.x,e[0],label+' x');close(p.y,e[1],label+' y')}
function nativeGeometry(row:EvaluationPayload['computedGeometry'][number],expected:Oracle){
  if(expected.kind==='point'){assert.equal(row.kind,'point');if(row.kind==='point')xy(row,expected.at,row.name);return}
  if(expected.kind==='line'){
    assert.equal(row.kind,'line');if(row.kind==='line'){xy(row.start,expected.from,row.name);xy(row.end,expected.to,row.name);close(row.length,Math.hypot(expected.to[0]-expected.from[0],expected.to[1]-expected.from[1]),row.name+' length')};return
  }
  assert.equal(row.kind,'arcLine')
  if(row.kind==='arcLine'){xy(row.start,expected.from,row.name);xy(row.end,expected.to,row.name);xy(row.center,expected.center,row.name);close(row.radius,expected.radius,row.name);close(row.sweepAngleDeg,expected.sweep,row.name);close(row.length,expected.length,row.name)}
}
function tsGeometry(row:CanvasGeometry,expected:Oracle){
  const name=row.path.join('.')
  if(expected.kind==='point'){assert.equal(row.kind,'point');if(row.kind==='point')xy(row.point,expected.at,name);return}
  if(expected.kind==='line'){assert.equal(row.kind,'segment');if(row.kind==='segment'){xy(row.start,expected.from,name);xy(row.end,expected.to,name)};return}
  assert.equal(row.kind,'arc')
  if(row.kind==='arc'){xy(row.start,expected.from,name);xy(row.end,expected.to,name);xy(row.center,expected.center,name);close(row.radius,expected.radius,name);close(row.sweepAngleDeg,expected.sweep,name);close(row.length,expected.length,name)}
}
const layerFor=(name:string)=>Object.hasOwn(marks,name)?'Markers':Object.hasOwn(dimensions,name)?'Guides':'default'
const styleFor=(name:string)=>{
  const layer=layerFor(name)
  return layer==='Markers'?{color:{kind:'fixed',hex:'#b02030'},widthPx:2,lineType:'solid'}:
    layer==='Guides'?{color:{kind:'fixed',hex:'#2060b0'},widthPx:1,lineType:'dashed'}:
      {color:{kind:'themeRole',role:'foreground'},widthPx:1,lineType:'solid'}
}
function checkStyle(value:{color:{value:unknown};widthPx:{value:unknown};lineType:{value:unknown};visible:{value:unknown}},name:string){
  const expected=styleFor(name)
  assert.deepEqual(value.color.value,expected.color,name)
  assert.equal(value.widthPx.value,expected.widthPx,name)
  assert.equal(value.lineType.value,expected.lineType,name)
  assert.equal(value.visible.value,true,name)
}

// This fixed synthetic authored fixture runs the actual ordinary instrumented
// Worker bundle and real WASM. It is not a general Node author-code runner.
async function ordinary(text:string,revision:string){
  const snapshot:PatternSnapshot={projectId:'annotation-parity',revision,dependencies:[],files:[{path:'Annotation.ts',text}]}
  const entry={file:'Annotation.ts',exportName:'view'}
  const p=await preparePattern(snapshot,entry,{...inspectPatternIdentity(snapshot,entry),trusted:true},{canvasPreview:true})
  assert.ok(p.sourceSites&&!p.selective)
  const publication='annotation-'+revision
  const w=new Worker(`const {parentPort}=require('node:worker_threads');globalThis.self={origin:'null',addEventListener(_,start){
    parentPort.once('message',data=>start({data,ports:[{close(){},postMessage(reply){parentPort.postMessage(reply)}}]}))}};`+p.bundle,{eval:true,execArgv:[]})
  type Reply={status:string;diagnostic?:string;json:string;returnedParts:unknown;canvasGeometry:CanvasGeometry[];sourceOutputs:SourceOutput[]}
  const timeout=setTimeout(()=>void w.terminate(),10000)
  try{
    const reply=await new Promise<Reply>((resolve,reject)=>{
      w.once('error',reject).once('message',resolve).once('exit',()=>reject(Error('Ordinary annotation Worker exited')))
      w.postMessage({wasm,exportName:'view',requestId:1,publication,maxResultChars:1000000})
    })
    assert.equal(reply.status,'success',reply.diagnostic)
    const tree=acceptReturnedParts(reply.returnedParts,publication,p.sourceSites,JSON.parse(reply.json),reply.canvasGeometry)
    assert.ok(tree,'actual ordinary returned drawing proof')
    return {reply,tree,sites:p.sourceSites}
  }finally{clearTimeout(timeout);await w.terminate()}
}

const rust=createRustStdioParityClient(process.cwd())
try{
  // Native legacy and ordinary WASM are each independently evaluated from
  // authored source. Neither derives expected coordinates from the other.
  for(const [i,moving] of ([[76,30],[82,34],[76,30]] as const).entries()){
    const [x,y]=moving
    const root:Record<string,Oracle>={Moving:point(x,y),Fixed:point(65,40),Indicator:line(moving,[65,40])}
    const source=legacy.replace('coordinate(x:76,y:30)',`coordinate(x:${x},y:${y})`)
    const ts=authored.replace('point(76,30)',`point(${x},${y})`)
    const fixture=fixtureFromSource(source,true,true)
    assert.ok(fixture.compiled?.doc.moduleMaterialization)
    assert.deepEqual(fixture.compiled.diagnostics,[])
    const prepared=prepareRustEvaluation(fixture.elements,optionsFor(fixture))
    assert.equal(prepared.rustEligible,true)
    const native=await rust.evaluateInput(prepared.input)
    assert.deepEqual(native.errors,[])
    assert.equal(native.computedGeometry.length,35)
    const nativeLayers=projectCanvasLayerPresentation({compiledDocument:fixture.compiled.doc,
      moduleMaterialization:fixture.compiled.doc.moduleMaterialization,elements:fixture.elements,
      evaluation:evaluationPayloadToResult(native),sourceVisibility:true})
    const nativeStyles=new Map(native.effectiveDrawingModifierResolutions?.map(row=>[row.elementId,row.resolution]))
    const nativeIdByName=new Map<string,string[]>()
    for(const row of native.computedGeometry){
      const expected=body[row.name]??root[row.name]
      assert.ok(expected,'unexpected legacy body: '+row.name)
      nativeGeometry(row,expected)
      const ids=nativeIdByName.get(row.name)??[];ids.push(row.elementId);nativeIdByName.set(row.name,ids)
      assert.ok(nativeStyles.get(row.elementId));checkStyle(nativeStyles.get(row.elementId)!,row.name)
      const layerId=nativeLayers.layerIdByElementId.get(row.elementId),layer=nativeLayers.layers.find(r=>r.id===layerId)
      assert.equal(layer?.name,layerFor(row.name))
    }
    for(const name of Object.keys(body)){const ids=nativeIdByName.get(name)!;assert.equal(ids.length,2,name);assert.equal(new Set(ids).size,2,name)}
    for(const name of Object.keys(root))assert.equal(nativeIdByName.get(name)?.length,1,name)
    const oldMarkers=nativeLayers.layers.filter(row=>row.name==='Markers')
    assert.equal(oldMarkers.length,2)
    const hiddenOld=projectCanvasLayerPresentation({compiledDocument:fixture.compiled.doc,
      moduleMaterialization:fixture.compiled.doc.moduleMaterialization,elements:fixture.elements,
      evaluation:evaluationPayloadToResult(native),sourceVisibility:true,
      viewOverrides:changeCanvasLayerViewOverrides(new Map(),[oldMarkers[0]!],false)})
    const nativeVisible=canvasLayerVisibleElementIds(new Set(native.computedGeometry.map(row=>row.elementId)),hiddenOld)
    assert.equal(nativeVisible.size,26)
    for(const name of Object.keys(marks))assert.equal(nativeIdByName.get(name)!.filter(id=>nativeVisible.has(id)).length,1)

    const {reply,tree,sites}=await ordinary(ts,String(i+1))
    const rendered=new Map(reply.canvasGeometry.map(row=>[JSON.stringify(row.path),row]))
    assert.equal(rendered.size,reply.canvasGeometry.length,'distinct projection paths')
    assert.equal(tree.bodies.length,35)
    const presentation=projectTypeScriptPresentation(tree,reply.canvasGeometry);assert.ok(presentation)
    const view=acceptTypeScriptLayerView(undefined,'Annotation.ts:view',i+1,tree,sites)
    const leftMarkers=view.presentation.layers.find(row=>row.label==='left.Markers')!
    const rightMarkers=view.presentation.layers.find(row=>row.label==='right.Markers')!
    assert.ok(leftMarkers&&rightMarkers);assert.notEqual(leftMarkers.id,rightMarkers.id)
    const hidden=changeTypeScriptLayerView(view,view.presentation,{target:'row',key:leftMarkers.id,action:'toggle'})
    const visible=canvasLayerVisibleElementIds(new Set(tree.bodies.map(b=>JSON.stringify(b.path))),hidden.presentation)
    assert.equal(visible.size,26)
    for(const side of ['left','right'])for(const [name,expected] of Object.entries(body)){
      const path=layerFor(name)==='Markers'?[side,'MarksDrawing',name]:layerFor(name)==='Guides'?[side,'Dimensions',name]:[side,name]
      const key=JSON.stringify(path),row=rendered.get(key)
      assert.ok(row,name);tsGeometry(row,expected)
      assert.ok(presentation.resolutions.get(key));checkStyle(presentation.resolutions.get(key)!,name)
      const layerId=view.presentation.layerIdByElementId.get(key),layer=view.presentation.layers.find(row=>row.id===layerId)
      assert.equal(layer?.name,layerFor(name))
      assert.equal(visible.has(key),!(side==='left'&&layerFor(name)==='Markers'),key)
    }
    for(const [name,expected] of Object.entries(root)){const key=JSON.stringify([name]),row=rendered.get(key);assert.ok(row);tsGeometry(row,expected);assert.equal(visible.has(key),true)}
    const mark=Object.keys(marks).map(name=>['MarksDrawing',name].join('.'))
    for(const side of ['left','right']){
      const group=tree.groups?.aliases.find(alias=>alias.path.join('.')===side+'.Selection')
      assert.ok(group)
      assert.deepEqual(tree.groups?.members[group.id]?.map(index=>tree.bodies[index]!.path.slice(1).join('.')).sort(),mark.sort())
    }
    const exact=reply.sourceOutputs.filter(o=>o.path.join('.').endsWith('.MarksDrawing.StartMark'))
    assert.equal(exact.length,2);assert.equal(exact[0]!.site,exact[1]!.site);assert.notEqual(exact[0]!.instance,exact[1]!.instance)
    console.log('annotation native/WASM parity',JSON.stringify({moving,oldBodies:native.computedGeometry.length,tsBodies:tree.bodies.length,visibleAfterHidingLeftMarkers:visible.size}))
  }
}finally{rust.dispose()}
console.log('PASS existing SDK geometry-only annotations')
