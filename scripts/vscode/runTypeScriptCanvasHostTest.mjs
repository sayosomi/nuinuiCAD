import {beginNativeSourceVisual,finishNativeSourceVisual,assertNativeSourceVisual} from './nativeSourceVisualProof.mjs'
import nativeHistoryFrame from './nativeHistoryCurrentFrame.cjs'
// Local, isolated, automated real product Extension Host verification.
import { _electron } from 'playwright';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, realpathSync, renameSync, cpSync, readdirSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { dirname, join, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
const repository=resolve(dirname(fileURLToPath(import.meta.url)),"../..");
const scenario=process.argv.slice(2)
if(scenario.length>1||(scenario.length===1&&!['--native-entry-history','--foreign-history','--named-object-assist','--named-public-reference','--named-reference','--named-source','--source-visual-open','--projection-names','--geometry-annotations','--selective-multifile','--numeric-wrapper-drag','--numeric-metadata-source','--selective-motion','--selective-read','--preview-artifact-draft','--preview-artifact','--source-convert','--source-residual','--qualified-absolute','--qualified-multi','--indexed-relative','--imported-convert','--shared-relative','--shared-absolute','--endpoint-convert','--endpoint-overlap','--curve-side-extracted','--curve-side-step','--point-create-menu','--point-create-anchor','--point-create','--tangent-drag','--station-drag','--bezier-drag','--polar-drag','--legacy-cartesian','--copy-identity','--nested-record','--style-nested','--layer-nested','--style-visibility','--fill-interior','--computed-reveal','--transform-inspection','--transform','--belonging-range','--select-instance','--endpoint-processing','--clear-selection','--blank-menu','--pick-markers','--keyboard-pick','--space-pan','--viewport-grid','--entry-discovery-reuse','--command-boundary','--command-matrix','--command-menu','--numeric-activation','--numeric-epoch','--numeric-drag','--numeric-step','--expression-step','--return-geometry','--inspection','--arc','--polyline','--reverse','--join','--on-line','--between','--polar-line','--line-distance','--line-angle','--scalar-measure','--path-pick','--intersection','--common-tangent','--tangent-offset','--bezier-feature','--extract','--split-geometry','--offset-split','--offset-line','--offset-source'].includes(scenario[0])))throw Error('Usage: runTypeScriptCanvasHostTest.mjs [--named-object-assist|--named-public-reference|--named-reference|--named-source|--source-visual-open|--projection-names|--geometry-annotations|--selective-multifile|--numeric-wrapper-drag|--numeric-metadata-source|--selective-motion|--selective-read|--nested-record|--style-nested|--layer-nested|--style-visibility|--fill-interior|--computed-reveal|--source-convert|--source-residual|--qualified-absolute|--qualified-multi|--indexed-relative|--imported-convert|--shared-relative|--shared-absolute|--endpoint-convert|--endpoint-overlap|--curve-side-extracted|--curve-side-step|--point-create-menu|--point-create-anchor|--point-create|--tangent-drag|--station-drag|--bezier-drag|--polar-drag|--legacy-cartesian|--copy-identity|--transform-inspection|--transform|--belonging-range|--select-instance|--endpoint-processing|--clear-selection|--blank-menu|--pick-markers|--keyboard-pick|--space-pan|--viewport-grid|--command-boundary|--command-matrix|--command-menu|--numeric-activation|--numeric-epoch|--numeric-drag|--numeric-step|--expression-step|--return-geometry|--inspection|--arc|--polyline|--reverse|--join|--on-line|--between|--polar-line|--line-distance|--line-angle|--scalar-measure|--path-pick|--intersection|--common-tangent|--tangent-offset|--bezier-feature|--extract|--split-geometry|--offset-split|--offset-line|--offset-source]')
const selectedScenario=scenario[0]==='--native-entry-history'?'nativeEntryHistory':scenario[0]==='--foreign-history'?'foreignHistory':scenario[0]==='--named-object-assist'?'namedObjectAssist':scenario[0]==='--named-public-reference'?'namedPublicReference':scenario[0]==='--named-reference'?'namedReference':scenario[0]==='--named-source'?'namedSource':scenario[0]==='--source-visual-open'?'sourceVisualOpen':scenario[0]==='--projection-names'?'projectionNames':scenario[0]==='--geometry-annotations'?'geometryAnnotations':scenario[0]==='--selective-multifile'?'selectiveMultifile':scenario[0]==='--numeric-wrapper-drag'?'numericWrapperDrag':scenario[0]==='--numeric-metadata-source'?'numericMetadataSource':scenario[0]==='--selective-motion'?'selectiveMotion':scenario[0]==='--selective-read'?'selectiveRead':scenario[0]==='--preview-artifact-draft'?'previewArtifactDraft':scenario[0]==='--preview-artifact'?'previewArtifact':scenario[0]==='--source-convert'?'sourceConvert':scenario[0]==='--source-residual'?'sourceResidual':scenario[0]==='--qualified-absolute'?'qualifiedAbsolute':scenario[0]==='--qualified-multi'?'qualifiedMulti':scenario[0]==='--indexed-relative'?'indexedRelative':scenario[0]==='--imported-convert'?'importedConvert':scenario[0]==='--shared-relative'?'sharedRelative':scenario[0]==='--shared-absolute'?'sharedAbsolute':scenario[0]==='--endpoint-convert'?'endpointConvert':scenario[0]==='--endpoint-overlap'?'endpointOverlap':scenario[0]==='--curve-side-extracted'?'curveSideExtracted':scenario[0]==='--curve-side-step'?'curveSideStep':scenario[0]==='--point-create-menu'?'pointCreateMenu':scenario[0]==='--point-create-anchor'?'pointCreateAnchor':scenario[0]==='--point-create'?'pointCreate':scenario[0]==='--tangent-drag'?'tangentDrag':scenario[0]==='--station-drag'?'stationDrag':scenario[0]==='--bezier-drag'?'bezierDrag':scenario[0]==='--polar-drag'?'polarDrag':scenario[0]==='--legacy-cartesian'?'legacyCartesian':scenario[0]==='--copy-identity'?'copyIdentity':scenario[0]==='--nested-record'?'nestedRecord':scenario[0]==='--style-nested'?'styleNested':scenario[0]==='--layer-nested'?'layerNested':scenario[0]==='--style-visibility'?'styleVisibility':scenario[0]==='--fill-interior'?'fillInterior':scenario[0]==='--computed-reveal'?'computedReveal':scenario[0]==='--transform-inspection'?'transformInspection':scenario[0]==='--transform'?'transform':scenario[0]==='--belonging-range'?'belongingRange':scenario[0]==='--select-instance'?'selectInstance':scenario[0]==='--endpoint-processing'?'endpointProcessing':scenario[0]==='--clear-selection'?'clearSelection':scenario[0]==='--blank-menu'?'blankMenu':scenario[0]==='--pick-markers'?'pickMarkers':scenario[0]==='--keyboard-pick'?'keyboardPick':scenario[0]==='--space-pan'?'spacePan':scenario[0]==='--viewport-grid'?'viewportGrid':scenario[0]==='--entry-discovery-reuse'?'entryDiscoveryReuse':scenario[0]==='--command-boundary'?'commandBoundary':scenario[0]==='--command-matrix'?'commandMatrix':scenario[0]==='--command-menu'?'commandMenu':scenario[0]==='--numeric-activation'?'numericActivation':scenario[0]==='--numeric-epoch'?'numericEpoch':scenario[0]==='--numeric-drag'?'numericDrag':scenario[0]==='--numeric-step'?'numericStep':scenario[0]==='--expression-step'?'expressionStep':scenario[0]==='--return-geometry'?'returnGeometry':scenario[0]==='--inspection'?'inspection':scenario[0]==='--arc'?'arc':scenario[0]==='--polyline'?'polyline':scenario[0]==='--reverse'?'reverse':scenario[0]==='--join'?'join':scenario[0]==='--on-line'?'onLine':scenario[0]==='--between'?'between':scenario[0]==='--polar-line'?'polarLine':scenario[0]==='--line-distance'?'lineDistance':scenario[0]==='--line-angle'?'lineAngle':scenario[0]==='--scalar-measure'?'scalarMeasure':scenario[0]==='--path-pick'?'pathPick':scenario[0]==='--intersection'?'intersection':scenario[0]==='--common-tangent'?'commonTangent':scenario[0]==='--tangent-offset'?'tangentOffset':scenario[0]==='--bezier-feature'?'bezierFeature':scenario[0]==='--extract'?'extract':scenario[0]==='--split-geometry'?'splitGeometry':scenario[0]==='--offset-split'?'offsetSplit':scenario[0]==='--offset-line'?'offsetLine':scenario[0]==='--offset-source'?'offsetSource':'canvas'


let extension=join(repository,'vscode-extension');
const customHistoryPrototype=process.env.NUI_TS_CUSTOM_HISTORY_PROTOTYPE==='1';
if(customHistoryPrototype){
  if(!['pointCreate','sourceConvert','numericDrag','importedConvert','foreignHistory','nativeEntryHistory'].includes(selectedScenario)||process.env.NUI_NATIVE_HISTORY_RETAIN!=='1')throw Error('Prototype only admits explicit native history scenario');
  // Keep production package.json byte-identical; the isolated test package
  // alone declares an optional same-document custom editor and maps the
  // already-existing TS Canvas key/menu contexts to its actual native type.
  const original=extension,existingStage=process.env.NUI_TS_CUSTOM_HISTORY_EXTENSION,stage=existingStage?resolve(existingStage):mkdtempSync(join(tmpdir(),'nui-ts-native-history-extension-'));
  if(!existingStage)for(const file of ['dist','media','syntaxes','language-configuration.json','package.nls.json','package.nls.ja.json'])cpSync(join(original,file),join(stage,file),{recursive:true});
  const manifest=JSON.parse(readFileSync(join(original,'package.json'),'utf8'));
  const adapt=value=>{if(Array.isArray(value))value.forEach(adapt);else if(value&&typeof value==='object')for(const [key,member] of Object.entries(value)){
    if(key==='when'&&typeof member==='string')value[key]=member.replaceAll("activeWebviewPanelId == 'nuinuiCAD.tsCanvas'","activeCustomEditorId == 'nuinuiCAD.tsCanvas'");
    else adapt(member)
  }};
  adapt(manifest.contributes);
  assert.ok(manifest.contributes.customEditors.some(editor=>editor.viewType==='nuinuiCAD.tsCanvas'),'native TypeScript Canvas is registered in the product manifest');
  const expectedManifest=JSON.stringify(manifest);
  if(existingStage){
    assert.equal(readFileSync(join(stage,'package.json'),'utf8'),expectedManifest,'exact isolated prototype manifest');
    for(const file of ['dist/extension.js','dist/pattern-webview/webview.js','dist/pattern-runtime/compiler.mjs','dist/pattern-runtime/geometry.wasm'])assert.equal(createHash('sha256').update(readFileSync(join(stage,file))).digest('hex'),createHash('sha256').update(readFileSync(join(original,file))).digest('hex'),'exact staged artifact '+file);
  }else writeFileSync(join(stage,'package.json'),expectedManifest);
  extension=stage;
  console.log('Isolated test-only native history extension: '+stage)
}
const executable=process.env.NUI_VSCODE_EXECUTABLE??'/Applications/Visual Studio Code.app/Contents/MacOS/Code';
const native=process.env.NUINUICAD_RUST_EVALUATION_BINARY;
const restrictedVisual=selectedScenario==='sourceVisualOpen'&&process.env.NUI_TS_VISUAL_UNTRUSTED==='1';
for(const file of [executable,native,join(extension,'dist/pattern-runtime/geometry.wasm'),join(extension,'dist/pattern-webview/webview.js')]){
  if(!file||!existsSync(file))throw Error('Build packaged VS Code, locked geometry WASM and actual native evaluator before the test: '+file);
}
if(customHistoryPrototype&&process.env.NUI_TS_CUSTOM_HISTORY_PREPARE_ONLY==='1'){console.log('Prepared only; no native Host launched');process.exit(0)}
// Run both default groups with independent process lifetimes. Each retains
// the normal watchdog and must report its own pass before proceeding.
for(const testScenario of scenario.length?[selectedScenario]:['canvas','freshPick']){
  const start=Date.now()
  await runHost(testScenario)
  console.log('Completed '+testScenario+' in '+((Date.now()-start)/1000).toFixed(1)+'s')
}

async function runHost(testScenario){
const scratch=realpathSync(mkdtempSync(join(tmpdir(),'nui-ts-canvas-')));
const aliasHistory=process.env.NUI_TS_NATIVE_HISTORY_ALIAS==='1'
if(aliasHistory)assert.ok(customHistoryPrototype&&process.platform==='darwin'&&scratch.startsWith('/private/var/'),'explicit actual native workspace directory alias')
const workspace=join(aliasHistory?scratch.slice('/private'.length):scratch,'workspace'),profile=join(scratch,'profile'),extensions=join(scratch,'extensions'),log=join(scratch,'result.ndjson');
for(const dir of [workspace,profile,extensions])mkdirSync(dir);
if(aliasHistory)assert.notEqual(workspace,realpathSync(workspace));
if(testScenario==='selectiveMultifile')cpSync(join(repository,'test/fixtures/selective-multifile'),join(workspace,'multifile'),{recursive:true});
writeFileSync(join(workspace,'preview-artifact.ts'),`import {canvas,definePart,point,offset,segment} from '@nuinuicad/sdk'
import {width} from './preview-width.ts'
const Drawing=definePart(()=>{
  const dx=30
  const base=point(0,0)
  const tip=offset(base,width+dx,0)
  return {base,tip,edge:segment(base,tip)}
})
export const drawing=canvas({draw:()=>Drawing({})})
`)
writeFileSync(join(workspace,'preview-width.ts'),'export const width=10\n')
writeFileSync(join(workspace,'selective-read.ts'),`import {canvas,definePart,point,offset,segment,polyline,bezier,arc,through,distance,polar,between,polarLine,onLine,tangentOffset,intersection,commonTangent,bezierExtremePoint,bezierBulgePoint,join,extract,reverse,offsetLine,extendTrim,split,edge,corner} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const base=point(0,0)
  const tip=offset(base,40,0)
  const unused=point(70,80)
  const alt=point(20,${process.env.NUI_TS_SELECTIVE_THROUGH==='1'?30:20})
  ${process.env.NUI_TS_SELECTIVE_THROUGH==='1'?'const knot=point(20,20)':''}
  ${process.env.NUI_TS_SELECTIVE_COMPLEX==='join'?'const far=point(60,0),initial=segment(base,tip),second=segment(tip,far),alternative=segment(tip,alt)':(process.env.NUI_TS_SELECTIVE_COMPLEX==='reverse'||process.env.NUI_TS_SELECTIVE_COMPLEX==='offset')?'const far=point(60,-10),initial=segment(base,tip),second=segment(tip,far),alternative=segment(tip,alt)':process.env.NUI_TS_SELECTIVE_COMPLEX==='split'?'const cut=point(20,0),alternative=point(19,0),upper=point(40,20),initial=segment(base,tip),pair=split(initial,cut)':process.env.NUI_TS_SELECTIVE_COMPLEX==='edge'||process.env.NUI_TS_SELECTIVE_COMPLEX==='corner'?'const initial=segment(base,tip),side=segment(point(40,-10),point(40,20)),alternative=segment(alt,tip),stale=segment(point(0,10),tip); const pair='+ (process.env.NUI_TS_SELECTIVE_COMPLEX==='edge'?"edge(initial,side,{endpoint1:'end',endpoint2:'start'})":"corner(initial,side,{endpoint1:'end',endpoint2:'start',radius:5})"):process.env.NUI_TS_SELECTIVE_COMPLEX==='center'?'const circle=arc(base,20,{startAngle:0,endAngle:180}),arcTarget=point(0,20)':process.env.NUI_TS_SELECTIVE_COMPLEX==='extend'?'const cut=point(20,0),alternative=point(19,0),upper=point(40,20),initial=segment(base,tip)':process.env.NUI_TS_SELECTIVE_COMPLEX==='extract'?'const cut=point(20,0),alternative=point(19,0),upper=point(40,20),rail=join([segment(base,tip),segment(tip,upper)])':''}
  const line=${process.env.NUI_TS_SELECTIVE_COMPLEX==='join'?'join([initial,second])':process.env.NUI_TS_SELECTIVE_COMPLEX==='reverse'?'reverse(initial)':process.env.NUI_TS_SELECTIVE_COMPLEX==='offset'?'offsetLine([initial],5)':process.env.NUI_TS_SELECTIVE_COMPLEX==='split'?'pair.near':process.env.NUI_TS_SELECTIVE_COMPLEX==='edge'||process.env.NUI_TS_SELECTIVE_COMPLEX==='corner'?'pair.first':process.env.NUI_TS_SELECTIVE_COMPLEX==='center'?"extendTrim(circle,'end',arcTarget)":process.env.NUI_TS_SELECTIVE_COMPLEX==='extend'?"extendTrim(initial,'end',cut)":process.env.NUI_TS_SELECTIVE_COMPLEX==='extract'?"extract(rail,'start',cut)":process.env.NUI_TS_SELECTIVE_ARC==='1'?'arc({center:base,radius:20,startAngle:0,endAngle:180})':process.env.NUI_TS_SELECTIVE_THROUGH==='1'?'through(base,tip,knot,{startAngle:0,endAngle:180})':process.env.NUI_TS_SELECTIVE_BEZIER==='1'?'bezier(base,tip,{startAngle:0,startLength:10,endAngle:0,endLength:10})':process.env.NUI_TS_SELECTIVE_POLYLINE==='1'?'polyline([base,tip])':'segment(base,tip)'}
  ${process.env.NUI_TS_SELECTIVE_COMPLEX==='center'?'const measured=between(line.center,tip,{ratio:.5})':''}
  ${process.env.NUI_TS_SELECTIVE_SCALAR==='1'?'const length=distance(base,tip)\n  const measured=point(length,10)':''}
  ${process.env.NUI_TS_SELECTIVE_DERIVED==='1'?'const measured=between(base,tip,{distance:10})\n  const polarPoint=polar(base,90,-5)\n  const ray=polarLine(tip,90,-10)':''}
  ${process.env.NUI_TS_SELECTIVE_STATION?'const lower=point(20,-20)\n  const alternative=segment(lower,alt)\n  '+(process.env.NUI_TS_SELECTIVE_STATION==='tangent'?'const stationBase=point(20,0)\n  const measured=tangentOffset(line,stationBase,10,90)':'const measured=onLine(line,10)'):''}
  ${process.env.NUI_TS_SELECTIVE_FEATURE==='1'?'const lower=point(20,-20)\n  const alternative=segment(lower,alt)\n  const rightBottom=point(30,-20),rightTop=point(30,20)\n  const crossLine=segment(rightBottom,rightTop)\n  const measured=intersection(line,crossLine,{index:0})\n  const curve=bezier(base,tip,{startAngle:90,startLength:10,endAngle:270,endLength:10})\n  const extreme=bezierExtremePoint(curve,90),bulge=bezierBulgePoint(curve)\n  const arc1=arc(point(0,-20),5,{startAngle:0,endAngle:360}),arc2=arc(point(12,-20),3,{startAngle:0,endAngle:360})\n  const tangent=commonTangent(arc1,arc2,{kind:\'external\',side:\'left\'})':''}
  return {drawing:{base,tip,alt,line${process.env.NUI_TS_SELECTIVE_THROUGH==='1'?',knot':''}${process.env.NUI_TS_SELECTIVE_SCALAR==='1'||process.env.NUI_TS_SELECTIVE_COMPLEX==='center'?',measured':''}${process.env.NUI_TS_SELECTIVE_DERIVED==='1'?',measured,polarPoint,ray':''}${process.env.NUI_TS_SELECTIVE_STATION?',lower,alternative,measured'+(process.env.NUI_TS_SELECTIVE_STATION==='tangent'?',stationBase':''):''}${process.env.NUI_TS_SELECTIVE_FEATURE==='1'?',lower,alternative,rightBottom,rightTop,crossLine,measured,curve,extreme,bulge,arc1,arc2,tangent':''}${process.env.NUI_TS_SELECTIVE_COMPLEX==='join'||process.env.NUI_TS_SELECTIVE_COMPLEX==='reverse'||process.env.NUI_TS_SELECTIVE_COMPLEX==='offset'?',far,second,alternative':process.env.NUI_TS_SELECTIVE_COMPLEX==='extract'||process.env.NUI_TS_SELECTIVE_COMPLEX==='extend'||process.env.NUI_TS_SELECTIVE_COMPLEX==='split'?',cut,alternative,upper':process.env.NUI_TS_SELECTIVE_COMPLEX==='edge'||process.env.NUI_TS_SELECTIVE_COMPLEX==='corner'?',side,alternative,stale':''}}}
}})
export const drawing=canvas({draw:()=>Drawing({})})
`)
if(process.env.NUI_TS_SELECTIVE_POLYLINE_ENDPOINT==='1'){
  assert.ok(['extend','edge'].includes(process.env.NUI_TS_SELECTIVE_COMPLEX),'polyline endpoint fixture requires extend or edge')
  const file=join(workspace,'selective-read.ts'),original=readFileSync(file,'utf8')
  let source=original.replace('initial=segment(base,tip)','initial=polyline([base,point(10,0),tip])')
  if(process.env.NUI_TS_SELECTIVE_COMPLEX==='edge')source=source.replace('alternative=segment(alt,tip)','alternative=polyline([alt,tip])').replace('stale=segment(point(0,10),tip)','stale=polyline([point(0,10),tip])')
  assert.notEqual(source,original)
  writeFileSync(file,source)
}
if(process.env.NUI_TS_SELECTIVE_COMPLEX==='presentation')writeFileSync(join(workspace,'selective-read.ts'),`import {canvas,definePart,point,offset,segment,layer,style,inLayer,type Point} from '@nuinuicad/sdk'
const Piece=definePart({draw:({base}:{base:Point})=>{
 const cut=layer("cut"),edge=segment(base,offset(base,20,0))
 const outline={top:edge}
 style(outline,{color:'#cc3311',widthPx:4})
 return {drawing:{outline:inLayer(outline,cut)},refs:{edge}}
}})
const Drawing=definePart({draw:()=>{
 const left=Piece({base:point(0,0)}),right=Piece({base:point(0,20)})
 const base=point(0,40),target=point(20,40),unused=point(70,80)
 const hidden=point(5,5)
 const consumer=segment(base,left.edge.end),guide=segment(target,right.edge.start)
 return {drawing:{left,right,target,consumer,guide,hidden:style(hidden,{visible:false})}}
}})
export const drawing=canvas({draw:()=>Drawing({})})
`)
if(['aggregateTransform','aggregateMirror'].includes(process.env.NUI_TS_SELECTIVE_COMPLEX))writeFileSync(join(workspace,'selective-read.ts'),`import {canvas,definePart,point,segment,transform,mirrorMove} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const base=point(0,0),a=point(40,0),b=point(20,20),unused=point(70,80)
  ${process.env.NUI_TS_SELECTIVE_COMPLEX==='aggregateMirror'?'const axis=point(10,0)':''}
  const moved=${process.env.NUI_TS_SELECTIVE_COMPLEX==='aggregateMirror'?'mirrorMove({first:a,alias:b,also:b},base,axis)':'transform({first:a,alias:b,also:b},{from:base})'}
  const line=segment(base,moved.first)
  return {drawing:{first:moved.first,chosen:moved.alias,line}}
}})
export const drawing=canvas({draw:()=>Drawing({})})
`)
if(['transform','mirrorMove'].includes(process.env.NUI_TS_SELECTIVE_COMPLEX))writeFileSync(join(workspace,'selective-read.ts'),`import {canvas,definePart,point,offset,segment,transform,mirrorMove} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const base=point(0,0),tip=offset(base,40,0),alt=point(20,20),unused=point(70,80)
  const initial=segment(base,tip),alternative=segment(tip,alt)
  ${process.env.NUI_TS_SELECTIVE_COMPLEX==='transform'?'const dest=point(0,-20)':'const axis1=point(0,-10),axis2=point(40,-10)'}
  const line=${process.env.NUI_TS_SELECTIVE_COMPLEX==='transform'?'transform(initial,{from:base,to:dest})':'mirrorMove(initial,axis1,axis2)'}
  return {drawing:{base,tip,alt,initial,alternative,line}}
}})
export const drawing=canvas({draw:()=>Drawing({})})
`)
if(process.env.NUI_TS_SELECTIVE_COPY==='1'||process.env.NUI_TS_SELECTIVE_DRAFT==='1'){
  writeFileSync(join(workspace,'private-copy-base.ts'),"import {point} from '@nuinuicad/sdk'\nexport const origin=point(3,4)\n")
  writeFileSync(join(workspace,'private-copy.ts'),`import {canvas,definePart,offset,segment,point} from '@nuinuicad/sdk'
import {origin} from './private-copy-base.ts'
const Draw=definePart({draw:()=>{
  const tip=offset(origin,12,0)
  const edge=segment(origin,tip)
  const anchor=point(20,10)
  const tail=segment(tip,anchor)
  const cold=point(99,99)
  return {drawing:{origin,tip,edge,tail}}
}})
export const view=canvas({draw:()=>Draw({})})
`)
}
if(process.env.NUI_TS_SELECTIVE_COMPLEX==='splitCenter')writeFileSync(join(workspace,'selective-read.ts'),`import {canvas,definePart,point,arc,extendTrim,split,between} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const a=point(0,0),b=point(40,0),other=point(100,0),end=point(0,5),cut=point(3,4)
  const otherEnd=point(100,5),otherCut=point(103,4)
  const c1=extendTrim(arc(a,5,{startAngle:0,endAngle:180}),'end',end)
  const c2=extendTrim(arc(other,5,{startAngle:0,endAngle:180}),'end',otherEnd)
  const first=split(c1,cut),second=split(c2,otherCut)
  const mark=between(first.near.center,b,{ratio:.5})
  return {drawing:{mark,first:{near:first.near},second:{far:second.far},b}}
}})
export const drawing=canvas({draw:()=>Drawing({})})
`)
writeFileSync(join(workspace,'selective-motion.ts'),`import {canvas,definePart,point,offset,segment${process.env.NUI_TS_MOTION_MIXED==='1'?',polar,between,polarLine,polyline,bezier,arc,through,distance':''}${process.env.NUI_TS_MOTION_STYLED==='1'?',style,layer,inLayer':''}} from '@nuinuicad/sdk'
import {Body} from './selective-motion-body.ts'
const Drawing=definePart({draw:()=>{
  const base=${process.env.NUI_TS_MOTION_VECTOR==='1'?'point({y:10,x:10})':'point(5+5,10)'}
  const tip=${process.env.NUI_TS_MOTION_VECTOR==='1'?'offset({from:base,dy:0,dx:20})':'offset({from:base,dx:10+10,dy:0})'}
  const unused=Body({})
  ${process.env.NUI_TS_MOTION_STYLED==='1'?`const line=segment(base,tip), points=layer('points'),cut=layer('cut'),hidden=point(17,4)
  inLayer(base,points);inLayer(tip,points);inLayer(line,cut);style(line,{widthPx:5,color:'#ff0000'});style(hidden,{visible:false})`:''}
  ${process.env.NUI_TS_MOTION_MIXED==='1'?`const p=polar(base,90,8), mid=between(p,tip,{ratio:.5}), q=polar(tip,90,4)
  const ray=polarLine(mid,45,distance(base,tip)), outline=polyline([p,mid,q])
  const curved=bezier(p,q,{startAngle:0,endAngle:45,startLength:1,endLength:2})
  const circle=arc(p,2), passed=through(p,mid,q)`:''}
  return {drawing:{base,tip,${process.env.NUI_TS_MOTION_STYLED==='1'?'line,hidden':'line:segment(base,tip)'}${process.env.NUI_TS_MOTION_MIXED==='1'?',p,mid,ray,outline,curved,circle,passed':''}}}
}})
export const drawing=canvas({draw:()=>Drawing({})})
`)
writeFileSync(join(workspace,'selective-motion-body.ts'),`import {definePart,point,offset,segment} from '@nuinuicad/sdk'
const Unit=definePart({draw:({x}:{x:number})=>{const a=point(x,0);const b=offset(a,1,2);const c=offset(a,2,3);return {drawing:{a,b,c,line:segment(b,c)}}}})
export const Body=definePart({draw:()=>{return {drawing:{${Array.from({length:256},(_,i)=>'u'+i+':Unit({x:'+(i*4)+'})').join(',')}}}}})
`)
const displayFixture=`import {canvas,definePart,point,segment,offset} from '@nuinuicad/sdk'
const Drawing=definePart((_:object)=>{
  const base=point(0,0),tip=offset(base,40,0),loner=offset(base,10+5,25)
  return {base,tip,loner,edgeLine:segment(base,tip)}
})
export const drawing=canvas({draw:()=>Drawing({})})
`
if(testScenario==='namedObjectAssist'||testScenario==='namedPublicReference'||testScenario==='namedReference'||testScenario==='sourceVisualOpen'||testScenario==='projectionNames'||testScenario==='geometryAnnotations'||testScenario==='numericWrapperDrag'||testScenario==='numericMetadataSource'||testScenario==='selectiveMotion'||testScenario==='selectiveRead'||testScenario==='qualifiedMulti'||testScenario==='indexedRelative'||testScenario==='qualifiedAbsolute'||testScenario==='expressionStep'||testScenario==='numericActivation'||testScenario==='numericEpoch'||testScenario==='numericDrag'||testScenario==='sourceConvert'||testScenario==='endpointConvert'||testScenario==='endpointOverlap'||testScenario==='curveSideExtracted'||testScenario==='curveSideStep'||testScenario==='pointCreateMenu'||testScenario==='pointCreateAnchor'||testScenario==='pointCreate'||testScenario==='tangentDrag'||testScenario==='stationDrag'||testScenario==='bezierDrag'||testScenario==='polarDrag'||testScenario==='legacyCartesian'||testScenario==='viewportGrid'||testScenario==='spacePan'||testScenario==='pickMarkers'||testScenario==='keyboardPick'||testScenario==='blankMenu'||testScenario==='clearSelection'||testScenario==='selectInstance'||testScenario==='belongingRange'){
  // CDP synthesizes US keyCode/scan-code pairs, even on a Japanese physical
  // keyboard. Dispatch by the supplied logical keyCode in this test-only
  // profile so the actual VS Code keybinding table receives the intended key.
  // The product keeps the user's existing keyboard layout and settings.
  mkdirSync(join(profile,'User'),{recursive:true})
  writeFileSync(join(profile,'User','settings.json'),JSON.stringify({'keyboard.dispatch':'keyCode',...((testScenario==='namedObjectAssist'||testScenario==='sourceVisualOpen'||testScenario==='curveSideStep'&&process.env.NUI_TS_FINITE_COLD_TEST==='1')?{'workbench.startupEditor':'none',...(restrictedVisual?{'security.workspace.trust.enabled':true,'security.workspace.trust.startupPrompt':'never','security.workspace.trust.banner':'never'}:{})}:{}),...((testScenario==='sourceVisualOpen'||testScenario==='numericActivation'&&process.env.NUI_TS_ACTIVATION_CASE==='active-terminal-context'||testScenario==='numericMetadataSource'||testScenario==='sourceConvert'||testScenario==='endpointOverlap'||testScenario==='curveSideStep'||testScenario==='pointCreateMenu'||testScenario==='blankMenu'||testScenario==='clearSelection'||testScenario==='selectInstance'||testScenario==='belongingRange')?{'window.menuStyle':'custom'}:{}),...(process.env.NUI_TS_CANVAS_TEST_THEME?{'workbench.colorTheme':process.env.NUI_TS_CANVAS_TEST_THEME}:{})}))
  mkdirSync(join(workspace,'.vscode'))
  writeFileSync(join(workspace,'.vscode','settings.json'),JSON.stringify({
    ...(testScenario==='projectionNames'?{'nuinuiCAD.canvas.display.showPointNames':true,'nuinuiCAD.canvas.display.showGeometryNames':true}:{}),
    'nuinuiCAD.canvas.grid.enabled':true,'nuinuiCAD.canvas.grid.snapEnabled':process.env.NUI_TS_MOTION_VECTOR_GRID==='1',
    'nuinuiCAD.canvas.grid.spacingMm':process.env.NUI_TS_MOTION_VECTOR_GRID==='1'?.125:10,'nuinuiCAD.canvas.grid.majorEvery':5
  }))
  writeFileSync(join(workspace,'viewport.nui'),`nui 1
point Base = coordinate(x: 3, y: 4)
point Tip = coordinate(x: 13, y: 9)
`)
  writeFileSync(join(workspace,'display.nui'),`nui 1
point base = coordinate(x: 0, y: 0)
point tip = coordinate(x: 40, y: 0)
point loner = coordinate(x: 15, y: 25)
line edgeLine = segment(start: base, end: tip)
`)
  writeFileSync(join(workspace,'display.ts'),displayFixture)
  writeFileSync(join(workspace,'keyboard.ts'),`import {canvas,definePart,point,segment} from '@nuinuicad/sdk'
const Drawing=definePart((_:object)=>{
  const base=point(0,0),tip=point(40,0),loner=point(15,25)
  const alias=base
  const picked=segment(loner,tip)
  return {base,tip,loner,picked}
})
export const drawing=canvas({draw:()=>Drawing({})})
`)
  writeFileSync(join(workspace,'viewport.ts'),`import {canvas,definePart,point,offset} from '@nuinuicad/sdk'
const Drawing=definePart((_:object)=>{
  const base=point(3,4)
  const tip=offset(base, 10, 5)
  return {base,tip}
})
export const drawing=canvas({draw:()=>Drawing({})})
`)
}
if(testScenario==='fillInterior'){
  writeFileSync(join(workspace,'fill-legacy.nui'),`nui 1
style Paint {
  width: 2px,
  color: #0055aa,
  fill: #cc3311,
  fillOpacity: 1,
}
line Outline [Paint] = polyline(points: [(0,0), (40,0), (40,40), (0,40)], closed: true)
`)
  writeFileSync(join(workspace,'fill-overlap.nui'),`nui 1
style BackPaint {
  fill: #cc3311,
  width: 0px,
}
style FrontPaint {
  fill: #2277aa,
  width: 0px,
}
line back [BackPaint] = polyline(points: [(0,0), (40,0), (40,40), (0,40)], closed: true)
line front [FrontPaint] = polyline(points: [(0,0), (40,0), (40,40), (0,40)], closed: true)
line stroke = segment(start: (10,20), end: (30,20))
point center = coordinate(x: 20, y: 20)
`)
  writeFileSync(join(workspace,'fill-overlap.ts'),`import {canvas,definePart,point,segment,polyline,style} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
 const back=style(polyline([point(0,0),point(40,0),point(40,40),point(0,40)],true),{fill:'#cc3311',widthPx:0})
 const front=style(polyline([point(0,0),point(40,0),point(40,40),point(0,40)],true),{fill:'#2277aa',widthPx:0})
 const stroke=segment(point(10,20),point(30,20))
 const center=point(20,20)
 return {back,front,stroke,center}
})
export const drawing=canvas({draw:()=>Drawing({})})
`)
}
if(testScenario==='styleVisibility'||testScenario==='fillInterior'){
  writeFileSync(join(workspace,'display.ts'),displayFixture)
  writeFileSync(join(workspace,'fill-display.ts'),`import {canvas,definePart,point,polyline,style} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
 const outline=polyline([point(0,0),point(40,0),point(40,40),point(0,40)],true)
 style(outline,{fill:'#cc3311',fillOpacity:1,color:'#0055aa',widthPx:2})
 return {outline}
})
export const drawing=canvas({draw:()=>Drawing({})})
`)
}
if(testScenario==='projectionNames'){
  writeFileSync(join(workspace,'projection-names.ts'),`import {canvas,definePart,point,segment,bezier,through,polyline,join,offsetLine} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const Anchor=point(0,0), edge=segment(Anchor,point(20,0))
  const curve=bezier(point(0,20),point(20,20),{startAngle:90,startLength:5,endAngle:270,endLength:5}), curveTip=curve.end
  const sweep=through(point(58,20),point(50,12),point(42,20),{startAngle:10,endAngle:100})
  const outline=polyline([point(0,40),point(10,44),point(20,40)])
  const joined=join([segment(point(40,40),point(60,40)),segment(point(60,40),point(60,50))],false)
  const allowance=offsetLine([segment(point(0,60),point(20,60))],2,{side:'right',closed:false,suppressTrimWarnings:true})
  const keys={start:point(40,65),end:point(50,65),center:point(60,65)}, marks=[point(0,80)]
  return {Anchor,edge,curve,curveTip,sweep,outline,joined,allowance,keys,marks}
})
export const drawing=canvas({draw:()=>Drawing({})})
`)
}
if(testScenario==='qualifiedMulti'){
  writeFileSync(join(workspace,'qualified-multi-child.ts'),`import {definePart,point,segment} from '@nuinuicad/sdk'
export const Child=definePart(({x,y}:{x:number,y:number})=>{
  const Anchor=point(x,y), edge=segment(Anchor,point(x+5,y))
  return {Anchor,edge}
})
`)
  writeFileSync(join(workspace,'qualified-multi.ts'),`import {canvas,definePart,point,offset,polar} from '@nuinuicad/sdk'
import {Child} from './qualified-multi-child.ts'
const Root=definePart(()=>{
  const first=Child({x:10,y:20}), second=Child({x:30,y:40})
  const T=point(48,40), U=point(48,50)
  const D=offset(T,6,5), E=offset(U,4,5)
  return {first,right:second,T,U,D,E}
})
export const view=canvas({draw:()=>Root({})})
`)
}
if(testScenario==='indexedRelative'){
  const indexed=`import {canvas,definePart,point,offset,polar} from '@nuinuicad/sdk'
const Root=definePart(()=>{
  const P=point(10,20), Q=point(10,20)
  const Points=[P,Q] as const
  const i=1, j=1
  const T=point(Points[i].x + 3, Points[(i)].y + 0)
  const D=offset(T,2,3)
  return {Points,T,D}
})
export const view=canvas({draw:()=>Root({})})
`
  writeFileSync(join(workspace,'indexed-relative.ts'),indexed)
  writeFileSync(join(workspace,'indexed-relative-sum.ts'),indexed.replace('const i=1, j=1','const i=0, j=1')
    .replace('Points[i].x','Points[i + 1]!.x').replace('Points[(i)].y','Points[(i + 1)]!.y'))
}
if(testScenario==='expressionStep'){
  writeFileSync(join(workspace,'tangent-bezier-expression-step.ts'),`import {canvas,definePart,point,segment,tangentOffset,bezier} from '@nuinuicad/sdk'
const Root=definePart(()=>{
  const A=point(0,0), B=point(20,0), L=segment(A,B)
  const tangentAngle=tangentOffset({line:L,base:A,angle:88 + 1,distance:10})
  const tangentDistance=tangentOffset({line:L,base:A,angle:90,distance:2 + 3})
  const curve=bezier(A,B,{startAngle:80 + 5,startLength:3 + 4,endAngle:260 + 5,endLength:5 + 6})
  return {tangentAngle,tangentDistance,curve}
})
export const drawing=canvas({draw:()=>Root({})})
`)
  writeFileSync(join(workspace,'noncart-expression-step.ts'),`import {canvas,definePart,point,segment,polar,onLine,between} from '@nuinuicad/sdk'
const Root=definePart(()=>{
  const A=point(0,0), B=point(20,0), L=segment(A,B)
  const anglePoint=polar(A,88 + 1,10)
  const distancePoint=polar(A,0,2 + 3)
  const stationPoint=onLine(L,{distance:4 + 3})
  const ratioPoint=between(A,B,{ratio:(1 + 1) / 10})${process.env.NUI_NATIVE_HISTORY_RETAIN==='1'?"\n  const fixed=segment(point(80,40),point(140,40))":""}
  return {anglePoint,distancePoint,stationPoint,ratioPoint${process.env.NUI_NATIVE_HISTORY_RETAIN==='1'?",fixed":""}}
})
export const drawing=canvas({draw:()=>Root({})})
`)
  writeFileSync(join(workspace,'expression-step.ts'),`import {canvas,definePart,point,offset} from '@nuinuicad/sdk'
const Root=definePart(()=>{
  const variable=3
  const a=point(1 + 2,0)
  const b=point({x:3 * (/*keep*/ 2),y:10})
  const c=point(10 - 2,20)
  const d=offset({from:a,dx:2 * -1,dy:30})
  const e=point(1-0,40)
  const f=point(10 / 1,50)
  const g=point(variable + 2,60)
  const h=point(5-0,70)
  return {a,b,c,d,e,f,g,h}
})
export const drawing=canvas({draw:()=>Root({})})
`)
}
if(testScenario==='qualifiedAbsolute'){
  const provider=`const Child=definePart(({x,y}:{x:number,y:number})=>{
  const Anchor=point(x,y), edge=segment(Anchor,point(x+5,y))
  return {Anchor,edge}
})`
  const imports="import {canvas,definePart,point,offset,polar,segment} from '@nuinuicad/sdk'\n"
  const root=`const Root=definePart(()=>{
  const first=Child({x:10,y:20}), second=Child({x:30,y:40})
  const T=point(48,40)
  const D=offset(T,2,3)
  return {first,right:second,T,D}
})
export const view=canvas({draw:()=>Root({})})
`
  writeFileSync(join(workspace,'qualified-absolute-local.ts'),imports+provider+'\n'+root)
  writeFileSync(join(workspace,'qualified-absolute-import.ts'),imports+'import {Child} from "./qualified-absolute-child.ts"\n'+root)
  writeFileSync(join(workspace,'qualified-absolute-child.ts'),"import {definePart,point,segment} from '@nuinuicad/sdk'\nexport "+provider+'\n')
}
if(testScenario==='commandMenu'){
  // macOS stable defaults to the native OS menu outside Electron DOM.
  // Exercise the same real VS Code menu contributions through its supported
  // custom menu renderer in only this synthetic profile, not user settings.
  mkdirSync(join(profile,'User'),{recursive:true})
  writeFileSync(join(profile,'User','settings.json'),JSON.stringify({'window.menuStyle':'custom'}))
}

writeFileSync(join(workspace,'hand.ts'),`import {canvas,definePart,point,bezier,segment} from '@nuinuicad/sdk'
import {tipX} from './param.ts'
const Hand=definePart((_:object)=>{
  const upper=point(24,14),lower=point(24,2),tip=point(tipX,10)
  return {upper,lower,tip,curve:bezier({start:upper,startAngle:150,startLength:7,intermediates:[{point:tip,angle:-80,incoming:4,outgoing:6}],end:lower,endAngle:-160,endLength:9}),base:segment(lower,upper)}
})
export const hand=canvas({draw:()=>Hand({})})
`);
if(testScenario==='sourceVisualOpen')writeFileSync(join(workspace,'visual-multi.ts'),`import {canvas,definePart,point} from '@nuinuicad/sdk'
const A=definePart(()=>({a:point(11,0)}))
const B=definePart(()=>({b:point(22,0)}))
export const first=canvas({draw:()=>A({})})
export const second=canvas({draw:()=>B({})})
`)
writeFileSync(join(workspace,'second-canvas.ts'),`import {canvas,definePart,point} from '@nuinuicad/sdk'
import {tipX} from './param.ts'
const Part=definePart(()=>({p:point(tipX,40)}))
export const second=canvas({draw:()=>Part({})})
`);
writeFileSync(join(workspace,'arc.ts'),`import {canvas,definePart,point,arc,through} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const center=point(0,0)
  const quarter=arc({center,radius:10,startAngle:0,endAngle:90})
  const full=arc(center,40,0,360)
  const cw=arc(point(20,0),5,{direction:'clockwise',startAngle:0,endAngle:90})
  const via=through(point(26,25),point(20,19),point(14,25),{startAngle:0,endAngle:90})
  const zero=arc(center,3,{endAngle:0})
  const huge=arc(point(-20,-20),8,1e6,1e6+90)
  const hugeZero=arc(point(-20,20),5,1e308,1e308)
  return {center,quarter,full,cw,via,zero,huge,hugeZero}
})
export const drawing=canvas({draw:()=>Drawing({})})
`);
writeFileSync(join(workspace,'polyline.ts'),`import {canvas,definePart,point,polyline} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const a=point(0,0), b=point(20,0), c=point(20,20)
  const open=polyline([a,b,c])
  const closed=polyline({points:[point(-40,-40),point(-20,-40),point(-20,-20)],closed:true})
  const boundary=polyline([point(0,0),point(3,4),point(9.998955814026944e-10,1.4450823207274258e-11)],true)
  return {a,b,c,open,closed,boundary}
})
export const drawing=canvas({draw:()=>Drawing({})})
`);
writeFileSync(join(workspace,'reverse.ts'),`import {canvas,definePart,point,segment,arc,polyline,reverse,offsetLine} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const line=segment(point(0,0),point(20,0))
  const curve=arc(point(40,0),10,0,90)
  const path=polyline([point(-40,-40),point(-20,-40),point(-20,-20)],true)
  const flipped=reverse(line)
  const cw=reverse({path:curve})
  const closed=reverse(path)
  const allowance=offsetLine([segment(point(0,50),point(20,50))],3)
  const flippedAllowance=reverse(allowance)
  return {flipped,cw,closed,flippedAllowance}
})
export const drawing=canvas({draw:()=>Drawing({})})
`);
writeFileSync(join(workspace,'join.ts'),`import {canvas,definePart,point,segment,arc,bezier,join,reverse} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const line=segment(point(-12,0),point(0,0))
  const curve=arc(point(0,10),10,{startAngle:0,endAngle:270,direction:'clockwise'})
  const tail=bezier(curve.start,point(30,10),{startAngle:0,startLength:6,endAngle:0,endLength:6})
  const joined=join([line,curve,tail])
  const closed=join([segment(point(-40,-40),point(-20,-40)),segment(point(-20,-40),point(-20,-20)),segment(point(-20,-20),point(-40,-40))],true)
  return {joined,closed}
})
export const drawing=canvas({draw:()=>Drawing({})})
`);
writeFileSync(join(workspace,'line-distance.ts'),`import {canvas,definePart,point,segment,polarLine,reverse,lineDistance,offset} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const p=point(10,3)
  const line=segment(point(0,0),point(1,0))
  const alternative=reverse(polarLine(point(20,0),90,10))
  const measured=lineDistance(p,line)
  const result=offset(p,measured,0)
  return {p,line,alternative,result}
})
export const drawing=canvas({draw:()=>Drawing({})})
`);
writeFileSync(join(workspace,'line-angle.ts'),`import {canvas,definePart,point,segment,arc,lineAngle,offset} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const p=point(0,0)
  const line=segment(p,point(10,0))
  const curve=arc(point(0,20),5)
  const diagonal=segment(point(20,10),point(30,20))
  const measured=lineAngle(line,'end',curve,'start')
  const result=offset(p,measured,0)
  return {p,line,curve,diagonal,result}
})
export const drawing=canvas({draw:()=>Drawing({})})
`);
writeFileSync(join(workspace,'polar-line.ts'),`import {canvas,definePart,point,polarLine} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const a=point(0,0)
  const alternative=point(20,10)
  const ray=polarLine(a,90,8)
  return {a,alternative,ray}
})
export const drawing=canvas({draw:()=>Drawing({})})
`);
writeFileSync(join(workspace,'transform-inspection.ts'),`import {canvas,definePart,point,segment,transform,mirrorMove} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const a=point(0,0),b=point(20,10),p=point(4,2),axisX=point(40,0)
  const line=segment(a,point(10,0))
  const moved=transform({source:p,from:a,to:b,angle:90,scale:2,mirrorX:false})
  const alias=moved
  const movedLine=transform(line,{from:a,to:b,scale:2})
  const mirrored=mirrorMove(p,a,axisX)
  return {a,b,p,axisX,line,moved,alias,movedLine,mirrored}
})
export const drawing=canvas({draw:()=>Drawing({})})
`);
writeFileSync(join(workspace,'transform.ts'),`import {canvas,definePart,point,segment,transform,mirrorMove} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const a=point(0,0),destination=point(20,10),otherDestination=point(30,25)
  const sourcePoint=point(4,2),axisX=point(40,0),axisY=point(0,40)
  const line=segment(point(-30,-10),point(-20,-10))
  const alternative=segment(point(-30,15),point(-20,15))
  const movedPoint=transform({source:sourcePoint,from:a,to:destination})
  const movedLine=transform(line,{from:a,to:destination})
  const reflected=mirrorMove(movedLine,a,axisX)
  return {a,destination,otherDestination,sourcePoint,axisX,axisY,line,alternative,movedPoint,movedLine,reflected}
})
export const drawing=canvas({draw:()=>Drawing({})})
`);
writeFileSync(join(workspace,'shared-mixed.ts'),`import {canvas,definePart,point,offset,polar} from '@nuinuicad/sdk'
import type {Point} from '@nuinuicad/sdk'
const Piece=definePart(({base}:{base:Point})=>{
  const A=point(base.x,base.y)
  const formula=point(base.x + 3, base.y + 0)
  return {A,formula}
})
const Drawing=definePart(()=>{
  const first=Piece({base:point(10,20)})
  const second=Piece({base:point(30,40)})
  const origin=point(97,100), single=point(100,100)
  return {first,second,origin,single}
})
export const drawing=canvas({draw:()=>Drawing({})})
`)
writeFileSync(join(workspace,'source-member-part.ts'),`import {definePart,point,segment} from '@nuinuicad/sdk'
export const Marker=definePart(({x,y}:{x:number,y:number})=>{
  const Anchor=point(x,y), Out=segment(Anchor,point(x+5,y))
  return {Anchor,Out}
})
`)
writeFileSync(join(workspace,'source-member.ts'),`import {canvas,definePart,point,offset,polar,segment} from '@nuinuicad/sdk'
import {Marker as ImportedMarker} from './source-member-part.ts'
const Drawing=definePart(()=>{
  const first=ImportedMarker({x:10,y:20}), second=ImportedMarker({x:30,y:40})
  const member=point(second.Anchor.x + 3, second.Anchor.y + 0)
  const dependent=offset(member,1,0)
  return {second,first,member,dependent}
})
export const drawing=canvas({draw:()=>Drawing({})})
`)
writeFileSync(join(workspace,'source-member-local.ts'),`import {canvas,definePart,point,offset,polar,segment} from '@nuinuicad/sdk'
const Local=definePart(({x,y}:{x:number,y:number})=>{
  const Anchor=point(x,y), Out=segment(Anchor,point(x+5,y))
  return {Anchor,Out}
})
const Drawing=definePart(()=>{
  const first=Local({x:10,y:20}), second=Local({x:30,y:40})
  const endpoint=offset(second.Out.end, 3, 0)
  const dependent=segment(endpoint,point(90,90))
  return {second,first,endpoint,dependent}
})
export const drawing=canvas({draw:()=>Drawing({})})
`)
writeFileSync(join(workspace,'source-member-reserved.ts'),`import {canvas,definePart,point,offset,polar} from '@nuinuicad/sdk'
const Part=definePart(({x,y}:{x:number,y:number})=>{
  const anchor=point(x,y)
  return {start:anchor}
})
const Drawing=definePart(()=>{
  const first=Part({x:10,y:20}), second=Part({x:30,y:40})
  const member=offset(second.start, 3, 0)
  return {first,second,member}
})
export const drawing=canvas({draw:()=>Drawing({})})
`)
writeFileSync(join(workspace,'source-residual.ts'),`import {canvas,definePart,point,offset,polar,arc,through} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const A=point(10,20), twin=point(10,20), Base=A, Relay=Base
  const center=point(40,20), edge=arc({center,radius:10,startAngle:0,endAngle:90}), derived=through(point(60,20),point(50,30),point(40,20))
  const bare=point(A.x, A.y + 4)
  const alias=offset(Relay, 3, 0)
  const authored=offset(edge.center, 3, 4)
  const projected=offset(derived.center, 3, 0)
  const dependent=offset(authored, 1, 2)
  return {A,twin,edge,derived,bare,alias,authored,projected,dependent}
})
export const drawing=canvas({draw:()=>Drawing({})})
`)
writeFileSync(join(workspace,'shared-absolute.ts'),`import {canvas,definePart,point,offset,polar,between} from '@nuinuicad/sdk'
import type {Point} from '@nuinuicad/sdk'
const Piece=definePart(({base}:{base:Point})=>{
  const A=point(base.x,base.y), twin=point(base.x,base.y)
  const tip=point(13,20)
  const station=between(tip,A,{ratio:0.5})
  return {A,twin,tip,station}
})
const Drawing=definePart(()=>{
  const first=Piece({base:point(10,20)})
  const second=Piece({base:point(10,20)})
  return {first,second}
})
export const drawing=canvas({draw:()=>Drawing({})})
`)
writeFileSync(join(workspace,'shared-relative.ts'),`import {canvas,definePart,point,offset,polar,between} from '@nuinuicad/sdk'
import type {Point} from '@nuinuicad/sdk'
const Piece=definePart(({base}:{base:Point})=>{
  const A=point(base.x,base.y)
  const tip=point(A.x + 3, A.y + 0)
  const station=between(tip,A,{ratio:0.5})
  return {A,tip,station}
})
const Drawing=definePart(()=>{
  const first=Piece({base:point(10,20)})
  const second=Piece({base:point(30,40)})
  return {first,second}
})
export const drawing=canvas({draw:()=>Drawing({})})
`)
writeFileSync(join(workspace,'shared-point-parameter.ts'),`import {canvas,definePart,point,offset,polar} from '@nuinuicad/sdk'
import type {Point} from '@nuinuicad/sdk'
const Piece=definePart(({Base}:{Base:Point})=>{
  const tip=point(Base.x + 3, Base.y + 0)
  const D=offset(tip,1,0)
  return {tip,D}
})
const Drawing=definePart(()=>{
  const P=point(10,20), Q=point(30,40), Twin=point(30,40)
  const first=Piece({Base:P})
  const second=Piece({Base:Q})
  return {P,Q,Twin,first,second}
})
export const drawing=canvas({draw:()=>Drawing({})})
`)
writeFileSync(join(workspace,'imported-points.ts'),`import {point as make} from '@nuinuicad/sdk'
export const origin=make(10,20), twin=make(10,20)
`)
writeFileSync(join(workspace,'imported-convert.ts'),`import {canvas,definePart,point as pt,offset as xy,polar as ray} from '@nuinuicad/sdk'
import {origin as A,twin} from './imported-points.ts'
const Drawing=definePart(()=>{
  const a=xy(A, /*mm*/ 3, 0)
  const b=xy(A, 0, 4)
  const c=ray(A, 0, 3)
  const d=ray(A, 0, 3)
  const e=pt(A.x + 3, A.y + 0)
  const f=pt(A.x + 3, A.y + 0)
  const other=xy(twin,1,2)
  return {a,b,c,d,e,f,other,twin}
})
export const drawing=canvas({draw:()=>Drawing({})})
`)
writeFileSync(join(workspace,'source-convert.ts'),`import * as CAD from '@nuinuicad/sdk'
const Drawing=CAD.definePart(()=>{
  const base=CAD.point(10,20), dx=3
  const a=CAD.offset(base, /* keep */ dx, dx+2)
  const b=CAD.point(base.x + dx, base.y - 2)
  const c=CAD.point({x: base.x + 3, y: base.y + 0})
  const d=CAD.offset(base, 0, 4)
  const e=CAD.polar({from:base, angle:0, distance:-4})
  const f=CAD.polar(base, 0, 4)
  const hiddenOrigin=CAD.point(20,26), visibleOrigin=CAD.point(20,26)
  const twinOrigin=CAD.point(20,26)
  const absolute=CAD.point(20,30)
  const second=CAD.point(30,30)
  const computed=CAD.point(36,base.y-8)
  const probeEdge=CAD.segment(base,CAD.point(36,20))
  return {a,b,c,d,e,f,visibleOrigin,twinOrigin,absolute,second,computed,probeEdge}
})
export const drawing=CAD.canvas({draw:()=>Drawing({})})
`)
writeFileSync(join(workspace,'polar-multi.ts'),`import {canvas,definePart,point,offset,polar} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const base=point(10,20)
  const p=point(10,24)
  const q=point(10,28)
  const computed=point(25,base.y)
  const corner1=point(-20,0), corner2=point(40,50)
  return {base,p,q,computed,corner1,corner2}
})
export const drawing=canvas({draw:()=>Drawing({})})
`)
writeFileSync(join(workspace,'endpoint-overlap.ts'),`import {canvas,definePart,point,segment,offset,polar,bezier} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const independent=segment(point(10,3),point(-10,3))
  const P=point(16,7)
  const dependent=segment(offset(P,-6,-4),point(25,-10))
  const downstream=bezier(P,point(30,20),{startAngle:45,startLength:8,endAngle:90,endLength:6})
  return {independent,P,dependent,downstream}
})
export const drawing=canvas({draw:()=>Drawing({})})
`)
writeFileSync(join(workspace,'curve-side-extracted.ts'),`import {canvas,definePart,point,bezier,extract,reverse,tangentOffset} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const curve=bezier(point(0,0),point(8,0),{startAngle:90,startLength:4,endAngle:270,endLength:4})
  const clipped=extract(curve,point(1.25,2.25),point(6.75,2.25))
  const reversed=reverse(clipped)
  const base=point(4,3)
  const forward=tangentOffset({line:clipped,base,distance:1,curveSide:'convex'})
  const backward=tangentOffset({line:reversed,base,distance:1,curveSide:'convex'})
  return {curve,forward,backward}
})
export const drawing=canvas({draw:()=>Drawing({})})
`)
writeFileSync(join(workspace,'endpoint-convert.ts'),`import {canvas,definePart,point,segment,offset,polar} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const hidden=segment(point(-40,-10),point(-10,-10))
  const edge=segment(point(-20,20),point(10,20))
  const p=point(0,-10)
  const q=point(45,20)
  return {edge,p,q}
})
export const drawing=canvas({draw:()=>Drawing({})})
`)
writeFileSync(join(workspace,'point-create-anchor.ts'),`import {canvas,definePart,point,segment} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const a=point(-40,-20)

  const b=point(a.x+80,a.y+40)
  const line=segment(a,b)
  return {a,b,line}
})
export const drawing=canvas({draw:()=>Drawing({})})
`)
if(process.env.NUI_TS_PRIVATE_CREATION==='1')writeFileSync(join(workspace,'point-create-anchor.ts'),`import {canvas,definePart,point,segment} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const a=point(-40,-20)

  const b=point(a.x+80,a.y+40)
  const line=segment(a,b)
  const cold=point(1/0,0)
  return {drawing:{a,b,line},refs:{a}}
}})
export const drawing=canvas({draw:()=>Drawing({})})
`)
writeFileSync(join(workspace,'point-create.ts'),`import {canvas,definePart,point as dotPoint} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const anchor=dotPoint(-40,-30)
  const edge=dotPoint(80,80)
  const P1=dotPoint(0,0)
  // keep this comment
  return {anchor,edge,P1}
})
export const drawing=canvas({draw:()=>Drawing({})})
`)
writeFileSync(join(workspace,'point-create-expression.ts'),`import * as CAD from '@nuinuicad/sdk'
const Drawing=CAD.definePart(()=>({anchor:CAD.point(-40,-30),edge:CAD.point(80,80)}))
export const drawing=CAD.canvas({draw:()=>Drawing({})})
`)
const projectedOperands=process.env.NUI_TS_PROJECTED_OPERANDS_TEST==='1'
writeFileSync(join(workspace,'curve-side-step.ts'),`import {canvas,definePart,point,bezier,tangentOffset${projectedOperands?',segment':''}} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const line=bezier(point(0,0),point(10,0),{startAngle:90,startLength:10,endAngle:270,endLength:10})
  const base=${projectedOperands?'segment(point(5,7.5),point(5,20)).start':'point(5,7.5)'}
  const convex=tangentOffset({line,base,distance:/* keep */ +15,curveSide:'convex'})
  const concave=tangentOffset({line,base,distance:-15,curveSide:'concave'})
  const zero=tangentOffset({line,base,distance:-0,curveSide:'convex'})
  const fixed=tangentOffset(line,base,{distance:3*5,curveSide:/* keep side */"concave"})
  const normal=point(80,20)
  return {convex,concave,zero,fixed,normal}
})
export const drawing=canvas({draw:()=>Drawing({})})
`)
writeFileSync(join(workspace,'tangent-drag.ts'),`import {canvas,definePart,point,segment,tangentOffset${projectedOperands?',split':''}} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const rail=${projectedOperands?'split(segment(point(0,-80),point(0,140)),point(0,-40)).far':'segment(point(0,-40),point(0,140))'}
  const left=point(-50,-45),right=point(100,150)
  ${projectedOperands?'const freeBase=segment(point(0,0),point(50,0))':''}
  const free=tangentOffset(rail,${projectedOperands?'freeBase.start':'point(0,0)'},20,0)
  const ray=tangentOffset(rail,point(0,50),{distance:-20,angle:90+0})
  const circle=tangentOffset({line:rail,base:point(0,90),distance:-20*2,angle:0})
  const defaultAngle=tangentOffset(rail,point(0,120),15)
  const zero=tangentOffset(rail,${projectedOperands?'split(rail,point(0,105)).far.start':'point(0,105)'},{distance:0*2,angle:-0})
  const fixed=tangentOffset(rail,point(0,-20),{distance:10+0,angle:45+0})
  return {left,right,free,ray,circle,defaultAngle,zero,fixed}
})
export const drawing=canvas({draw:()=>Drawing({})})
`)
writeFileSync(join(workspace,'station-drag.ts'),`import {canvas,definePart,point,segment,onLine,between${projectedOperands?',split':''}} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const a=point(0,0),b=point(160,0)
  const hidden=${projectedOperands?'split(segment(point(-80,0),b),a).far':'segment(a,b)'}
  const distance=onLine(hidden,/* keep */ 30)
  const c=point(0,70),d=point(160,70)
  const other=${projectedOperands?'split(segment(c,point(200,70)),d).near':'segment(c,d)'}
  const ratio=onLine({path:other,ratio:0.25,from:'end'})
  const e=point(0,-70),f=point(160,-70)
  ${projectedOperands?'const divisionPath=segment(e,f)':''}
  const division=between(${projectedOperands?'divisionPath.start,divisionPath.end':'e,f'},{ratio:0.25})
  const short=segment(point(40,35),point(70,35))
  const fast=onLine(short,25)
  const fixed=onLine(hidden,{distance:20+45})
  return {a,b,c,d,e,f,distance,ratio,division,fast,fixed}
})
export const drawing=canvas({draw:()=>Drawing({})})
`)
if(process.env.NUI_TS_PRIVATE_BETWEEN==='1')writeFileSync(join(workspace,'station-drag.ts'),`import {canvas,definePart,point,segment,between} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const a=point(0,0),b=point(160,0),cold=point(1/0,0)
  const distance=between(a,b,{distance:/* keep */ 30})
  const c=point(0,70),d=point(160,70)
  const ratio=between(d,c,{ratio:0.25})
  const e=point(0,-70),f=point(160,-70)
  const divisionPath=segment(e,f)
  const division=between(divisionPath.start,divisionPath.end,{ratio:0.25})
  const fast=between(point(40,35),point(70,35),{distance:25})
  const fixed=between(a,b,{distance:20+45})
  return {drawing:{a,b,c,d,e,f,distance,ratio,division,fast,fixed}}
}})
export const drawing=canvas({draw:()=>Drawing({})})
`)
writeFileSync(join(workspace,'bezier-drag.ts'),`import {canvas,definePart,point,bezier} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const base=point(0,0),end=point(80,0),knot=point(40,25)
  const curve=bezier({start:base,end,startAngle:0,startLength:-8,endAngle:90+0,endLength:12,intermediates:[{point:knot,angle:30,incoming:8,outgoing:12}]})
  const other=bezier(point(0,-35),point(80,-35),{startAngle:0,startLength:10,endAngle:0,endLength:10})
  const overlapKnot=point(40,60)
  const overlap=bezier(point(0,55),point(80,55),{startAngle:0,startLength:8,endAngle:0,endLength:8,intermediates:[{point:overlapKnot,angle:0,incoming:0,outgoing:0}]})
  const fixed=bezier(point(0,-60),point(80,-60),{startAngle:-0,startLength:5+5,endAngle:0+0,endLength:5+5})
  return {base,end,knot,curve,other,overlap,overlapKnot,fixed}
})
export const drawing=canvas({draw:()=>Drawing({})})
`)
writeFileSync(join(workspace,'polar-drag.ts'),`import {canvas,definePart,point,polar} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const origin=point(10,10),anchor=point(110,80)
  const free=polar(origin,30,30)
  const ray=polar({from:origin,angle:90+0,distance:30})
  const circle=polar(origin,0,-18*2)
  const negative=polar(origin,0+0,-20)
  const locked=polar(origin,45+0,12+0)
  const signed=polar(origin,-0,60)
  const signRay=polar({from:origin,angle:-0*2,distance:-60})
  return {origin,anchor,free,ray,circle,negative,locked,signed,signRay}
})
export const drawing=canvas({draw:()=>Drawing({})})
`)
if(process.env.NUI_TS_PRIVATE_POLAR==='1')writeFileSync(join(workspace,'polar-drag.ts'),`import {canvas,definePart,point,polar} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const origin=point(10,10),anchor=point(110,80),cold=point(1/0,0)
  const free=polar(origin,30,30)
  const ray=polar({from:origin,angle:90+0,distance:30})
  const circle=polar(origin,0,-18*2)
  const negative=polar(origin,0+0,-20)
  const locked=polar(origin,45+0,12+0)
  const signed=polar(origin,-0,60)
  const signRay=polar({from:origin,angle:-0*2,distance:-60})
  return {drawing:{origin,anchor,free,ray,circle,negative,locked,signed,signRay}}
}})
export const drawing=canvas({draw:()=>Drawing({})})
`)
writeFileSync(join(workspace,'cartesian.ts'),`import {canvas,definePart,point,offset} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const origin=point(0,0),anchor=point(100,80)
  const free=point(10,20)
  const fixedX=point({x:2 * 15 + 3,y:30})
  const fixedY=offset({from:origin,dx:70,dy:2 * 5 + 3})
  const locked=point(2 * 25,2 * 25)
  return {origin,anchor,free,fixedX,fixedY,locked}
})
export const drawing=canvas({draw:()=>Drawing({})})
`);
writeFileSync(join(workspace,'legacy-cartesian.nui'),`nui 1
point base = coordinate(x: 0, y: 0)
point free = coordinate(x: 10, y: 20)
point anchor = coordinate(x: 40, y: 40)
`);
if(testScenario==='geometryAnnotations')cpSync(join(repository,'test/fixtures/geometry-annotations/Annotation.ts'),join(workspace,'Annotation.ts'))
writeFileSync(join(workspace,'nested-numeric.ts'),`import {canvas,definePart,point,segment${testScenario==='layerNested'?',style,layer,inLayer':testScenario==='styleNested'?',style':''}} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
 const box={notches:{tip:point(12, 10)},outline:{edge:segment(point(0,0),point(10,0))}}
 ${testScenario==='styleNested'?"style(box,{color:'#cc3311',widthPx:3})":''}
 ${testScenario==='layerNested'?'const cutLayer=layer("cut")':''}
 return ${testScenario==='layerNested'?"{box:inLayer(style(box,{color:'#cc3311',widthPx:3}),cutLayer),layers:{cut:cutLayer}}":"{box}"}
})
export const view=canvas({draw:()=>Drawing({})})
`)
writeFileSync(join(workspace,'nested-piece.ts'),`import {definePart,point,segment${testScenario==='layerNested'?',style,layer,inLayer':testScenario==='styleNested'?',style':''}} from '@nuinuicad/sdk'
export const Piece=definePart({draw:()=>{
 const cutting={outline:{top:segment(point(10,30),point(30,30))}}
 const hidden=point(40,30)
 ${testScenario==='styleNested'?"style(cutting,{color:'#0055aa',widthPx:3})":''}
 ${testScenario==='layerNested'?'const cutLayer=layer("cut")':''}
 return ${testScenario==='layerNested'?"{drawing:{cutting:inLayer(style(cutting,{color:'#0055aa',widthPx:3}),cutLayer),hidden},refs:{cutting,layers:{cut:cutLayer}}}":"{drawing:{cutting,hidden},refs:{cutting}}"}
}})
`)
writeFileSync(join(workspace,'nested-record.ts'),`import {canvas,definePart,point,segment${testScenario==='layerNested'?',style,layer,inLayer':testScenario==='styleNested'?',style':''}} from '@nuinuicad/sdk'
import {Piece} from './nested-piece.ts'
const Drawing=definePart(()=>{
 const cutting={outline:{top:segment(point(10,0),point(30,0))}}
 ${testScenario==='styleNested'?"style(cutting,{color:'#cc3311',widthPx:4})":''}
 const front=Piece({}),other=Piece({})
 const a=point(0,20),b=point(0,15)
 const consumer=segment(a,b)
 ${testScenario==='layerNested'?'const cutLayer=layer("cut")':''}
 return ${testScenario==='layerNested'?"{cutting:inLayer(style(cutting,{color:'#cc3311',widthPx:4}),cutLayer),front,other,consumer,layers:{cut:cutLayer}}":"{cutting,front,other,consumer}"}
})
export const view=canvas({draw:()=>Drawing({})})
`)
if(testScenario==='layerNested')writeFileSync(join(workspace,'layer-panel.ts'),`import {canvas,definePart,point,offset,segment,polyline,layer,inLayer,style} from '@nuinuicad/sdk'
import type {Point} from '@nuinuicad/sdk'
const Piece=definePart(({base}:{base:Point})=>{
 const cutLayer=layer("cut")
 const edge=segment(base,offset(base,20,0))
 return {edge:inLayer(style(edge,{color:'#cc3311',widthPx:4}),cutLayer)}
})
const Drawing=definePart(()=>{
 const left=Piece({base:point(0,0)}),right=Piece({base:point(0,20)})
 const baseline=style(segment(point(0,40),point(20,40)),{color:'#0055aa',widthPx:4})
 const thirdLayer=layer("cut")
 const third=segment(point(0,60),point(20,60))
 const hiddenPoint=point(5,65)
 const square=polyline([point(0,70),point(20,70),point(20,90),point(0,90)],true)
 return {left,right,baseline,third:inLayer(style(third,{color:'#cc3311',widthPx:4}),thirdLayer),hiddenPoint:inLayer(hiddenPoint,thirdLayer),square:inLayer(style(square,{fill:'#44aa66',fillOpacity:1}),thirdLayer)}
})
export const view=canvas({draw:()=>Drawing({})})
`)
writeFileSync(join(workspace,'style-visibility.ts'),`import {canvas,definePart,point,segment,style} from '@nuinuicad/sdk'
const hiddenPaint={visible:false,color:'#cc3311',widthPx:4}
const Drawing=definePart(()=>{
 const anchor=point(0,0),far=point(40,0)
 const hidden=point(20,5)
 const edge=segment(point(20,10),point(30,10))
 const box={hidden,edge}
 style(box,hiddenPaint)
 const guide=segment(point(0,25),point(40,25))
 const a=point(5,15),b=point(10,15),target=point(24,6)
 const consumer=segment(a,b)
 return {anchor,far,box,guide,consumer,target}
})
export const view=canvas({draw:()=>Drawing({})})
`)
writeFileSync(join(workspace,'computed-reveal.ts'),`import {canvas,definePart,point,offset,segment,arc,bezier,polyline,join,offsetLine} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
 const anchor=point(0,0),shown=point(15,25)
 const hidden=offset(anchor,15,25)
 const spare=point(30,15)
 const target=point(34,16)
 const hiddenLine=segment(anchor,hidden)
 const hiddenArc=arc(anchor,10,{startAngle:0,endAngle:90,direction:'counterclockwise'})
 const hiddenCurve=bezier(anchor,hidden,{startAngle:0,startLength:5,endAngle:90,endLength:7})
 const hiddenPolyline=polyline([anchor,point(8,11),hidden])
 const hiddenJoined=join([segment(anchor,point(8,11)),segment(point(8,11),hidden)])
 const hiddenOffset=offsetLine([segment(anchor,point(10,0))],3)
 const alias=hidden,aliasCurve=hiddenCurve
 const a=point(5,15),b=point(10,15),consumer=segment(a,b)
 return {anchor,shown,target,consumer}
})
export const view=canvas({draw:()=>Drawing({})})
`)
if(process.env.NUI_TS_PRIVATE_COMPUTED==='1')writeFileSync(join(workspace,'computed-reveal.ts'),`import {canvas,definePart,point,offset,segment} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
 const anchor=point(0,0)
 const hidden=offset(anchor,15,25)
 const shown=offset(hidden,0,0)
 const hiddenPoint=point(30,15)
 const hiddenOffset=offset(hiddenPoint,1,1)
 const target=offset(hiddenOffset,3,0)
 const cold=point(1/0,0)
 const coldPoint=point(20,8)
 const coldOffset=offset({from:coldPoint,dx:5,dy:2})
 const a=point(5,15),b=point(10,15),consumer=segment(a,b)
 return {drawing:{anchor,shown,target,consumer}}
}})
export const view=canvas({draw:()=>Drawing({})})
`)
writeFileSync(join(workspace,'copy-identity.ts'),`import {canvas,definePart,point,segment,group,transform} from '@nuinuicad/sdk'
const Piece=definePart(()=>{
  const edge=segment(point(0,0),point(5,0))
  return {edge,outline:group([edge])}
})
const Drawing=definePart(()=>{
  const original=Piece({}),peer=Piece({})
  const from=point(0,0),to=point(20,0),far=point(40,0)
  const first=transform(original,{from,to})
  const second=transform(original,{from,to})
  const batch=transform({left:original,right:peer},{from,to:far})
  const base=point(-10,-10),end=point(-5,-10),otherEnd=point(-5,-20)
  const consumer=segment(base,end),other=segment(base,otherEnd)
  return {original,first,second,batch,consumer,other}
})
export const drawing=canvas({draw:()=>Drawing({})})
`);
writeFileSync(join(workspace,'aggregate-transform.ts'),`import {canvas,definePart,point,segment,group,transform} from '@nuinuicad/sdk'
const Piece=definePart(({y}:{y:number})=>{
  const edge=segment(point(0,y),point(5,y)),tip=point(7,y)
  return {edge,tip,outline:group([edge,tip])}
})
const Drawing=definePart(()=>{
  const left=Piece({y:0}),right=Piece({y:10})
  const base=point(-10,-10),end=point(-5,-10)
  const moved=transform({left,right},{from:point(0,0),to:point(20,0)})
  const consumer=segment(base,end)
  return {left,right,moved,consumer}
})
export const drawing=canvas({draw:()=>Drawing({})})
`);
writeFileSync(join(workspace,'between.ts'),`import {canvas,definePart,point,between} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const a=point(0,0)
  const b=point(20,0)
  const alternative=point(30,10)
  const mid=between(a,b,{ratio:.5})
  return {a,b,alternative,mid}
})
export const drawing=canvas({draw:()=>Drawing({})})
`);
writeFileSync(join(workspace,'on-line.ts'),`import {canvas,definePart,point,segment,arc,join,onLine} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const line=segment(point(-12,0),point(0,0))
  const curve=arc(point(0,10),10,{startAngle:0,endAngle:270,direction:'clockwise'})
  const path=join([line,curve])
  const station=onLine(path,{distance:12+2.5*Math.PI})
  const extended=onLine(line,-4)
  return {path,station,extended}
})
export const drawing=canvas({draw:()=>Drawing({})})
`);
writeFileSync(join(workspace,'offset-line.ts'),`import {canvas,definePart,point,bezier,offsetLine} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const source=bezier(point(0,0),point(100,0),{startAngle:225,startLength:100,endAngle:270,endLength:100})
  const gap=offsetLine([source],65,{side:'left'})
  const hidden=offsetLine([source],65,{side:'left'})
  return {gap}
})
export const drawing=canvas({draw:()=>Drawing({})})
`);
writeFileSync(join(workspace,'endpoint-processing.ts'),`import {canvas,definePart,point,segment,edge,extendTrim,corner} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const source=segment(point(0,0),point(10,0))
  const guide=segment(point(6,-5),point(6,12))
  const otherGuide=segment(point(8,-5),point(8,12))
  const pair=edge(source,'end',guide,'start')
  const witness=pair.intersection
  const lowerSource=segment(point(0,-15),point(10,-15))
  const target=point(12,-15),alternative=point(14,-15)
  const moved=extendTrim(lowerSource,'end',target)
  const hem=segment(point(-18,-10),point(-6,-10))
  const side=segment(point(-6,-10),point(-6,6))
  const alternateSide=segment(point(-4,-10),point(-4,6))
  const rounded=corner(hem,'end',side,'start',4)
  return {pair,witness,otherGuide,moved,alternative,rounded,alternateSide}
})
export const drawing=canvas({draw:()=>Drawing({})})
`);
if(process.env.NUI_TS_PLAIN_RANGE){
writeFileSync(join(workspace,'private-plain-range.ts'),`import {canvas,definePart,point,offset,segment} from '@nuinuicad/sdk'
const Leaf=definePart({draw:()=>{const mark=point(10,0),end=offset(mark,20,3),stroke=segment(mark,end),cold=point(97,98);return {drawing:{mark,stroke}}}})
const Parent=definePart({draw:()=>{const leaf=Leaf({}),extra=point(10,15);return {drawing:{leaf,extra}}}})
const Drawing=definePart({draw:()=>{const first=Parent({}),second=Parent({}),unused=Parent({});return {drawing:{first,second,alias:first}}}})
export const view=canvas({draw:()=>Drawing({})})
`)
}
if(process.env.NUI_TS_PRIVATE_GROUP==='1'){
writeFileSync(join(workspace,'private-group.ts'),`import {canvas,definePart,point,segment,group,layer,inLayer} from '@nuinuicad/sdk'
const Piece=definePart({draw:()=>{
 const marks=layer('marks'),mark=point(0,0),end=point(30,0),stroke=segment(mark,end),other=point(20,20)
 const cut=group([{mark,stroke},mark])
 return {drawing:{box:{mark:inLayer(mark,marks),stroke,cut,alias:cut,other}}}
}})
const Drawing=definePart({draw:()=>({drawing:{first:Piece({}),second:Piece({})}})})
export const view=canvas({draw:()=>Drawing({})})
`)
writeFileSync(join(workspace,'private-return.ts'),`import {canvas,definePart,point,segment} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
 const a=point(0,0),b=point(30,20),line=segment(a,b),cold=point(1/0,0)
 const box={b,line}
 return {drawing:{a},refs:{a}}
}})
export const view=canvas({draw:()=>Drawing({})})
`)
}
writeFileSync(join(workspace,'select-instance.ts'),`import {canvas,definePart,point,segment${testScenario==='belongingRange'?',group':''}} from '@nuinuicad/sdk'
const Leaf=definePart(({x}:{x:number})=>{
  const mark=point(x,0),stroke=segment(mark,point(x+10,3))
  return {mark,stroke}
})
const Parent=definePart(({x}:{x:number})=>({leaf:Leaf({x}),extra:point(x,15)}))
const Unique=definePart(()=>({marker:point(70,0),other:point(70,10)}))
const Drawing=definePart(()=>{
  const first=Parent({x:10}),second=Parent({x:10}),far=Parent({x:45}),root=point(-20,0),unique=Unique({})
  ${testScenario==='belongingRange'?`const outline=group([far.leaf.stroke,far.leaf.mark,far.leaf.stroke])
  const clash=point(100,0),g1=group([clash]),g2=group([clash])
  return {forward:outline,first,second,far,root,unique,outline,empty:group([]),clash,'collision.outline':g1,collision:{outline:g2}}`:'return {first,second,far,root,unique}'}
})
export const drawing=canvas({draw:()=>Drawing({})})
`);
writeFileSync(join(workspace,'offset-source.ts'),`import {canvas,definePart,point,segment,offsetLine} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const start=point(0,0), middle=point(10,0), end=point(20,0)
  const first=segment(start,middle), second=segment(middle,end)
  const alternative=segment(middle,point(15,10))
  const outline=offsetLine([first,second],2,{side:'right',closed:false,suppressTrimWarnings:true})
  return {first,second,alternative,outline,tip:outline.end}
})
export const drawing=canvas({draw:()=>Drawing({})})
`);
writeFileSync(join(workspace,'split-geometry.ts'),`import {canvas,definePart,point,bezier,split} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const source=bezier(point(0,0),point(12,0),{startAngle:45,startLength:Math.sqrt(32),endAngle:315,endLength:Math.sqrt(32)})
  const cut=point(6,3)
  const alternative=point(8,8/3)
  const halves=split(source,cut)
  return {halves,cut,alternative}
})
export const drawing=canvas({draw:()=>Drawing({})})
`);
writeFileSync(join(workspace,'offset-split.ts'),`import {canvas,definePart,point,bezier,offsetLine,onLine,split} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const curve=bezier(point(0,0),point(100,0),{startAngle:0,startLength:65,endAngle:45,endLength:65})
  const source=offsetLine([curve],3)
  const cut=onLine(source,{ratio:.3})
  const alternative=onLine(source,{ratio:.45})
  const halves=split(source,cut)
  return {halves,cut,alternative}
})
export const drawing=canvas({draw:()=>Drawing({})})
`);
writeFileSync(join(workspace,'extract.ts'),`import {canvas,definePart,point,segment,bezier,join,intersection,extract} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const lead=segment(point(-8,0),point(0,0))
  const curve=bezier(point(0,0),point(12,0),{startAngle:45,startLength:Math.sqrt(32),endAngle:315,endLength:Math.sqrt(32)})
  const source=join([lead,curve])
  const cut=intersection(source,segment(point(6,1),point(6,5)))
  const alternative=intersection(source,segment(point(8,1),point(8,5)))
  const suffix=extract(source,cut,'end')
  return {cut,alternative,suffix}
})
export const drawing=canvas({draw:()=>Drawing({})})
`);
writeFileSync(join(workspace,'bezier-feature.ts'),`import {canvas,definePart,point,bezier,bezierExtremePoint} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const curve=bezier(point(0,0),point(10,0),{startAngle:90,startLength:10,endAngle:270,endLength:10})
  const alternative=bezier(point(20,0),point(30,0),{startAngle:90,startLength:8,endAngle:270,endLength:8})
  const extreme=bezierExtremePoint(curve,{direction:450,segmentIndex:0})
  return {curve,alternative,extreme}
})
export const drawing=canvas({draw:()=>Drawing({})})
`);
writeFileSync(join(workspace,'tangent-offset.ts'),`import {canvas,definePart,point,segment,tangentOffset} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const base=point(5,0)
  const line=segment(point(0,0),point(10,0))
  const alternative=segment(point(5,-5),point(5,5))
  const displaced=tangentOffset(line,base,{distance:2,angle:45})
  return {line,alternative,base,displaced}
})
export const drawing=canvas({draw:()=>Drawing({})})
`);
writeFileSync(join(workspace,'common-tangent.ts'),`import {canvas,definePart,point,arc,commonTangent} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const first=arc(point(0,0),5)
  const second=arc(point(20,0),5)
  const alternative=arc(point(30,0),5)
  const tangent=commonTangent(first,second,{kind:'external',side:'left'})
  return {first,second,alternative,tangent}
})
export const drawing=canvas({draw:()=>Drawing({})})
`);
writeFileSync(join(workspace,'intersection.ts'),`import {canvas,definePart,point,segment,intersection,offset} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const line=segment(point(0,0),point(10,0))
  const vertical=segment(point(5,-5),point(5,5))
  const alternative=segment(point(8,-5),point(8,5))
  const crossing=intersection(line,vertical,{index:0,extensions:false})
  const dependent=offset(crossing,2,3)
  return {line,vertical,alternative,crossing,dependent}
})
export const drawing=canvas({draw:()=>Drawing({})})
`);
writeFileSync(join(workspace,'path-pick.ts'),`import {canvas,definePart,point,segment,polyline,onLine,pathDistance,offset} from '@nuinuicad/sdk'
const External=definePart(()=>{const line=segment(point(20,20),point(30,20));return {line}})
const Drawing=definePart(()=>{
  const a=point(0,0), b=point(10,0), c=point(0,10), isolated=point(30,30)
  const line=segment(a,b)
  const other=polyline([a,c,b])
  const positional=onLine(/* keep */ line,3)
  const named=onLine({path:line,ratio:.25})
  const mixed=onLine(line,{distance:4})
  const pathList=[segment(point(20,0),point(20,10))]
  const front=External({})
  const arrayPick=onLine(line,1.5)
  const partPick=onLine(line,{distance:2})
  const n=pathDistance(/* scalar */ line,a,/* end */ b)
  const measured=offset(a,n,-5)
  return {a,b,c,isolated,line,other,positional,named,mixed,arrayPick,partPick,pathList,front,measured}
})
export const drawing=canvas({draw:()=>Drawing({})})
`);
writeFileSync(join(workspace,'scalar-measure.ts'),`import {canvas,definePart,point,segment,polyline,offset,pathDistance,distance,spreadAngle,polar,arc} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const a=point(0,0), b=point(10,0), c=point(0,10)
  const line=segment(a,b)
  const other=polyline([a,c,b])
  const measured=offset(a,pathDistance(line,a,b),distance(a,b))
  const radius=50,chordLength=50
  const central=spreadAngle({length:radius,spread:chordLength})
  const sector=arc(a,radius,0,central)
  const chord=segment(point(radius,0),polar(a,central,radius))
  return {a,b,c,line,other,measured,sector,chord}
})
export const drawing=canvas({draw:()=>Drawing({})})
`);
writeFileSync(join(workspace,'inspection.ts'),`import {canvas,definePart,point,bezier} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const signed=40-55
  const a=point(0,0), b=point(20,0)
  const curve=bezier(a,b,{startAngle:40-55,startLength:2,endAngle:70,endLength:3})
  const alias=curve
  return {a,b,curve,alias}
})
export const drawing=canvas({draw:()=>Drawing({})})
`);
writeFileSync(join(workspace,'return-geometry.ts'),`import {definePart,point,segment} from '@nuinuicad/sdk'
const Piece=definePart(()=>({
  tip:point(1,1)
}))
const Drawing=definePart(()=>{
  const a=point(0,0), b=point(10,10)
  const line=segment(a,b)
  const p=Piece({})
  return { a }
})
`);
writeFileSync(join(workspace,'multi.ts'),`import {canvas,definePart,point} from '@nuinuicad/sdk'
let invoked=0
const Piece=definePart(({x}:{x:number})=>{if(++invoked!==1)throw Error('unselected draw ran');return {marker:point(x,2)}})
export const first=canvas({draw:()=>Piece({x:11})})
export const second=canvas({draw:()=>Piece({x:22})})
export const output=()=>{throw Error('formal output invoked')}
`);
writeFileSync(join(workspace,'nav-piece.ts'),`import {definePart,point,segment} from '@nuinuicad/sdk'
export const Piece=definePart(({x}:{x:number})=>{
  const mark=point(x,2)
  const start=point(x+4,5),end=point(x+7,8)
  return {mark,line:segment(start,end)}
})
`);
writeFileSync(join(workspace,'navigation.ts'),`import {canvas,definePart} from '@nuinuicad/sdk'
import {Piece} from './nav-piece.ts'
const Pattern=definePart((_:object)=>{
  const first=Piece({x:10})
  const second=Piece({x:30})
  const array=[50,70].map(x=>Piece({x}))
  return {first,second,array}
})
export const navigation=canvas({draw:()=>Pattern({})})
`);
for(const [name,offsetCall] of [['drag-positional','offset(base, -18, /* dy */ 2)'],['drag-named','offset({ from: base, dx: -18, dy: /* dy */ 2 })'],['drag-expression','offset({ from: base, dx, dy: /* dy */ 1+1 })']]){
  writeFileSync(join(workspace,name+'.ts'),`import {canvas,definePart,point,offset,segment} from '@nuinuicad/sdk'
import type {Point} from '@nuinuicad/sdk'
const dx=-18
const Hand=definePart(({base}:{base:Point})=>{
  const tip=${offsetCall}
  return {tip,line:segment(base,tip)}
})
const Sibling=definePart((_:object)=>({marker:point(10,10)}))
const Drawing=definePart((_:object)=>({hand:Hand({base:point(0,0)}),a:Sibling({}),b:Sibling({})}))
export const drawing=canvas({draw:()=>Drawing({})})
`)
}
if(testScenario==='numericDrag')for(let i=0;i<4;i++)writeFileSync(join(workspace,'drag-fence-'+i+'.ts'),readFileSync(join(workspace,'drag-positional.ts')))
writeFileSync(join(workspace,'drag-overlap.ts'),`import {canvas,definePart,point,offset} from '@nuinuicad/sdk'
const Drawing=definePart((_:object)=>{
  const base=point(0,0)
  const first=offset(base,-18,2),second=offset(base,-18,2),third=offset(base,-18,2)
  const ordinary=point(-18,2)
  const fixed=point(-20+2,1+1)
  return {first,second,third,ordinary,fixed}
})
export const drawing=canvas({draw:()=>Drawing({})})
`)
writeFileSync(join(workspace,'mixed-occurrences.ts'),`import {canvas,definePart,point,segment} from '@nuinuicad/sdk'
const Mixed=definePart((_:object)=>{
  const arr=[10,30].map(x=>segment(point(x,0),point(x,10)))
  return {whole:arr[0]!,endpoint:arr[1]!.start}
})
export const mixed=canvas({draw:()=>Mixed({})})
`);
writeFileSync(join(workspace,'pick.ts'),`import {canvas,definePart,point,segment} from '@nuinuicad/sdk'
const Drawing=definePart((_:object)=>{
  const start=point(0,0), end=point(10,0), target=point(20,15), other=point(-10,10), draftTarget=point(5,18)
  const positional=segment(start, /* keep */ end)
  const named=segment({start, /* keep shorthand */ end})
  return {start,end,target,other,draftTarget,positional,named}
})
export const pick=canvas({draw:()=>Drawing({})})
`);
writeFileSync(join(workspace,'fresh-pick.ts'),`import {canvas,definePart,point,segment,bezier} from '@nuinuicad/sdk'
const Front=definePart((_:object)=>{ return {handNotch:point(-15,12)} })
const Drawing=definePart((_:object)=>{
  const a=point(0,0), b=point(16,12), c=point(30,4)
  const front=Front({}), items=[point(-10,-10),point(20,-10)]
  return {a,b,c,front,items}
})
export const fresh=canvas({draw:()=>Drawing({})})
`);
writeFileSync(join(workspace,'fresh-negative.ts'),`import {canvas,definePart,point,segment} from '@nuinuicad/sdk'
const Drawing=definePart((_:object)=>{
  const a=point(0,0), items=[point(10,10)]
  items[0]=point(20,15)
  return {a,items}
})
export const fresh=canvas({draw:()=>Drawing({})})
`);
writeFileSync(join(workspace,'copy-proposal.ts'),`import {canvas,definePart,point,segment} from '@nuinuicad/sdk'
const Piece=definePart((_:object)=>{
  const a=point(0,0), fast=point(-15,10)
  const items=[point(20,10)], changed=[point(5,15)]
  const end=point(12,-10)
  const line=segment(a,end)
  changed[0]=point(30,20)
  return {a,fast,items,changed,line}
})
export const copyProposal=canvas({draw:()=>Piece({})})
`);
writeFileSync(join(workspace,'param.ts'),'export const tipX=6\n');writeFileSync(join(workspace,'plain.ts'),'export const plain=3\n');writeFileSync(join(workspace,'legacy.nui'),'point P = coordinate(x: 1, y: 2)\n');
let networkRequests=0;
const sentinel=createServer((_request,response)=>{networkRequests++;response.end('test-local');});
await new Promise(resolveListen=>sentinel.listen(0,'127.0.0.1',resolveListen));
const endpoint='http://127.0.0.1:'+sentinel.address().port;
writeFileSync(join(workspace,'isolation.ts'),`import {canvas,definePart,point} from '@nuinuicad/sdk'
const Probe=definePart((_:object)=>{
  if(self.origin!=='null'||typeof document!=='undefined'||typeof (globalThis as any).acquireVsCodeApi!=='undefined')throw Error('Worker is not isolated')
  let denied=false;try{const request=new XMLHttpRequest();request.open('GET',${JSON.stringify(endpoint)},false);request.send()}catch{denied=true}
  if(!denied)throw Error('Worker network access was permitted');return {marker:point(1,2)}
})
export const isolated=canvas({draw:()=>Probe({})})
`);
writeFileSync(join(workspace,'slow.ts'),`import {canvas,definePart,point} from '@nuinuicad/sdk'
const Slow=definePart((_:object)=>{while(true){} return {marker:point(1,2)}})
export const slow=canvas({draw:()=>Slow({})})
`);
console.log('Synthetic automated host evidence:',scratch);
// Theme selection applies to every scenario when explicitly requested, not
// only the keyboard-dispatch fixtures above.
if(process.env.NUI_TS_CANVAS_TEST_THEME){
  const user=join(profile,'User'),settings=join(user,'settings.json')
  mkdirSync(user,{recursive:true})
  const current=existsSync(settings)?JSON.parse(readFileSync(settings,'utf8')):{}
  writeFileSync(settings,JSON.stringify({...current,'workbench.colorTheme':process.env.NUI_TS_CANVAS_TEST_THEME}))
}
if(testScenario==='namedObjectAssist'){
  writeFileSync(join(workspace,'tsconfig.json'),JSON.stringify({compilerOptions:{
    target:'ES2023',module:'ESNext',moduleResolution:'Bundler',noEmit:true,allowImportingTsExtensions:true,strict:true,noUncheckedIndexedAccess:true,
    paths:{'@nuinuicad/sdk':[join(repository,'packages/sdk/src/index.ts')]}
  }}))
  const paths=Array.from({length:120},(_,index)=>' const edge'+String(index).padStart(3,'0')+'=segment(base,point('+String(index+1)+',20))').join('\n')
  writeFileSync(join(workspace,'named-object-assist.ts'),`import {canvas,definePart,point,segment,type Named,type Path} from '@nuinuicad/sdk'
export const Draw=definePart({draw:()=>{
 const base=point(0,0)
${paths}
 const cutting={edge000} satisfies Named<Path>
 const other={} satisfies Named<Path>
 return {drawing:{cutting,other},refs:{cutting}}
}})
export const view=canvas({draw:()=>Draw({})})
`)
  writeFileSync(join(workspace,'named-local-base.ts'),"import {point} from '@nuinuicad/sdk';export const anchor=point(0,0)\n")
  writeFileSync(join(workspace,'named-local-public.ts'),`import {canvas,definePart,point,segment,type Named,type Path} from '@nuinuicad/sdk'
import {anchor} from './named-local-base.ts'
const Local=definePart({draw:()=>{
 const side=segment(anchor,point(10,0))
 const upper=segment(anchor,point(0,10))
 const cutting={side,upper} satisfies Named<Path>
 return {drawing:{cutting},refs:{cutting}}
}})
export const view=canvas({draw:()=>Local({})})
`)
}
if(testScenario==='namedPublicReference'){
  writeFileSync(join(workspace,'tsconfig.json'),JSON.stringify({compilerOptions:{
    target:'ES2023',module:'ESNext',moduleResolution:'Bundler',noEmit:true,allowImportingTsExtensions:true,strict:true,noUncheckedIndexedAccess:true,
    paths:{'@nuinuicad/sdk':[join(repository,'packages/sdk/src/index.ts')]}
  }}))
  writeFileSync(join(workspace,'named-public-reference.ts'),`import {canvas,definePart,point,segment,offset,type Named,type Path} from '@nuinuicad/sdk'
const Piece=definePart({draw:()=>{
 const side=segment(point(0,0),point(40,0))
 const upper=segment(side.end,point(40,30))
 const privateMark=segment(point(0,0),point(40,0))
 const cutting={side,upper} satisfies Named<Path>
 return {drawing:{cutting,privateMark},refs:{cutting}}
}})
const Draw=definePart({draw:()=>{
 const first=Piece({}),second=Piece({}),hidden=Piece({})
 const seed=point(10,30)
 const guide=offset(second.cutting.upper.end,2,3)
 const picked=offset(seed,1,2)
 return {drawing:{first,second,guide,picked,seed}}
}})
export const view=canvas({draw:()=>Draw({})})
`)
}
if(testScenario==='namedReference'){
  writeFileSync(join(workspace,'tsconfig.json'),JSON.stringify({compilerOptions:{
    target:'ES2023',module:'ESNext',moduleResolution:'Bundler',noEmit:true,allowImportingTsExtensions:true,strict:true,noUncheckedIndexedAccess:true,
    paths:{'@nuinuicad/sdk':[join(repository,'packages/sdk/src/index.ts')]}
  }}))
  writeFileSync(join(workspace,'named-reference.ts'),`import {canvas,definePart,point,segment,offset,type Named,type Path,type Point} from '@nuinuicad/sdk'
const Draw=definePart({draw:()=>{
 const cutting={lines:{} as Named<Path>,data:{} as Named<number>}
 cutting.data.width=40
 cutting.lines.side=segment(point(0,0),point(cutting.data.width,0))
 cutting.lines.upper=segment(cutting.lines.side.end,point(40,30))
 const other:Named<Path>={}
 other.side=segment(point(0,0),point(40,0))
 const marks:Named<Point>={}
 marks.alt=point(25,25)
 const seed=point(10,30)
 const picked=offset(seed,1,2)
 return {drawing:{cutting:cutting.lines,other,marks,picked,seed}}
}})
export const view=canvas({draw:()=>Draw({})})
`)
}
if(testScenario==='namedSource'){
  writeFileSync(join(workspace,'tsconfig.json'),JSON.stringify({compilerOptions:{
    target:'ES2023',module:'ESNext',moduleResolution:'Bundler',noEmit:true,allowImportingTsExtensions:true,strict:true,noUncheckedIndexedAccess:true,
    paths:{'@nuinuicad/sdk':[join(repository,'packages/sdk/src/index.ts')]}
  }}))
  writeFileSync(join(workspace,'named-source.ts'),`import {canvas,definePart,point,segment,type Named,type Path} from '@nuinuicad/sdk'
const Draw=definePart({draw:()=>{
 const box:Named<Path>={},other:Named<Path>={}
 box.side=segment(point(0,0),point(10,0))
 other.decoy=segment(point(0,0),point(10,0))
 const normal={ordinary:12}
 const n=normal.ordinary
 const selected=(box.side)
 box.future=segment(point(0,1),point(10,1))
 return {drawing:{box,other},refs:{box}}
}})
export const view=canvas({draw:()=>Draw({})})
`)
}
if(testScenario==='pickMarkers'){
  writeFileSync(join(workspace,'tsconfig.json'),JSON.stringify({compilerOptions:{
    target:'ES2023',module:'ESNext',moduleResolution:'Bundler',noEmit:true,allowImportingTsExtensions:true,
    paths:{'@nuinuicad/sdk':[join(repository,'packages/sdk/src/index.ts')]}
  }}))
  writeFileSync(join(workspace,'markers.ts'),readFileSync(join(repository,'packages/sdk/examples/pickMarkers.ts')))
}
if(testScenario==='numericWrapperDrag')writeFileSync(join(workspace,'numeric-wrapper-drag.ts'),`import {canvas,definePart,point,numeric as n} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const origin=point(0,0),anchor=point(40,30)
  const tip=point(n((/* keep */3),{step:2,min:0,max:5}),n(4,{step:1,max:5}))
  return {tip,origin,anchor}
})
export const view=canvas({draw:()=>Drawing({})})
`)
if(testScenario==='numericWrapperDrag'&&process.env.NUI_TS_PRIVATE_WRAPPER==='1')writeFileSync(join(workspace,'numeric-wrapper-drag.ts'),`import {canvas,definePart,point,numeric as n} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const origin=point(0,0),anchor=point(40,30),cold=point(1/0,0)
  const tip=point(n((/* keep */3),{step:2,min:0,max:5}),n(4,{step:1,max:5}))
  return {drawing:{tip,origin,anchor}}
}})
export const view=canvas({draw:()=>Drawing({})})
`)
const finiteCold=testScenario==='curveSideStep'&&process.env.NUI_TS_FINITE_COLD_TEST==='1'
const finiteChoice=testScenario==='curveSideStep'&&(finiteCold||process.env.NUI_TS_CURVE_CHOICE_TEST==='1')
const numericJapanese=((testScenario==='numericMetadataSource'||finiteChoice)&&process.env.NUI_TS_NUMERIC_LOCALE==='ja')||(testScenario==='sourceVisualOpen'&&process.env.NUI_TS_VISUAL_LOCALE==='ja')||(testScenario==='namedObjectAssist'&&process.env.NUI_TS_NAMED_ASSIST_LOCALE==='ja')
if(numericJapanese){
  // A real localized workbench, not merely translated test labels.
  // Copy only the explicitly selected installed language pack into the
  // disposable profile; no user extension settings or other extensions.
  const languageRoot=join(homedir(),'.vscode','extensions')
  const selected=process.env.NUI_JAPANESE_LANGUAGE_PACK??readdirSync(languageRoot).filter(name=>name.startsWith('ms-ceintl.vscode-language-pack-ja-')).sort().at(-1)
  assert.ok(selected,'Japanese language pack is required for the actual JP scenario')
  const pack=resolve(languageRoot,selected),target=join(extensions,basename(pack))
  cpSync(pack,target,{recursive:true})
  const manifest=JSON.parse(readFileSync(join(target,'package.json'),'utf8')),locale=manifest.contributes.localizations.find(item=>item.languageId==='ja')
  assert.ok(locale)
  const id=(manifest.publisher+'.'+manifest.name).toLowerCase()
  writeFileSync(join(profile,'languagepacks.json'),JSON.stringify({ja:{hash:createHash('md5').update(id+manifest.version).digest('hex'),
    extensions:[{extensionIdentifier:{id},version:manifest.version}],label:locale.localizedLanguageName,
    translations:Object.fromEntries(locale.translations.map(item=>[item.id,resolve(target,item.path)]))}}))
  writeFileSync(join(profile,'User','argv.json'),JSON.stringify({locale:'ja'}))
}
if(finiteCold){
  writeFileSync(join(workspace,'finite-choice-types.ts'),"export type Mode='z'|'x'|'y'\n")
  writeFileSync(join(workspace,'finite-choice-extract.ts'),`import {point,segment,extract} from '@nuinuicad/sdk'
import type {ExtractInput,PathEndpoint} from '@nuinuicad/sdk'
const line=segment(point(0,0),point(20,0))
const namedExtract=extract({source:line,left:'start',right:'end'})
const typedExtract:ExtractInput={source:line,left:'start',right:'end'}
const fixedExtract=extract<'start','end'>(line,'start','end')
const broadExtract=extract<PathEndpoint,PathEndpoint>({source:line,left:'start',right:'end'})
const fixedAlias:typeof extract<'start','end'>=extract
const aliasExtract=fixedAlias(line,'start','end')
const broadAlias:typeof extract<PathEndpoint,PathEndpoint>=extract
const aliasBroad=broadAlias({source:line,left:'start',right:'end'})
`)

  writeFileSync(join(workspace,'finite-choice-diagnostic.ts'),`import {canvas,definePart,point,arc,commonTangent} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{const a=arc(point(0,0),10),b=arc(point(10,0),10),edge=commonTangent(a,b,{kind:'external',side:'left'});return {edge}})
export const view=canvas({draw:()=>Drawing({})})
`)
  writeFileSync(join(workspace,'finite-choice-cold.ts'),`import {canvas,definePart,point,segment,bezier,tangentOffset} from '@nuinuicad/sdk'
import type {Mode} from './finite-choice-types.ts'
const mode:Mode='z'
const enabled:boolean=false
const ordinary=0
const free:string='abc'
const Drawing=definePart(()=>{
  const line=bezier(point(0,0),point(10,0),{startAngle:90,startLength:10,endAngle:270,endLength:10})
  const base=point(5,7.5)
  const p=tangentOffset(line,base,{distance:3*5,curveSide:'convex'})
  const marker=point(enabled?20:10,mode==='z'?1:mode==='x'?2:3)
  const normal=point(ordinary,80)
  const guide=segment(point(-40,40),point(40,40))
  return {p,marker,normal,guide}
})
export const view=canvas({draw:()=>Drawing({})})
`)
}
if(testScenario==='numericMetadataSource'){
  writeFileSync(join(workspace,'numeric-ordinary.ts'),'const unrelated=0\n')
  writeFileSync(join(workspace,'numeric-provider.ts'),"export {numeric as configured} from '@nuinuicad/sdk'\n")
  writeFileSync(join(workspace,'numeric-metadata.ts'),`import {numeric as n,point,canvas,definePart} from '@nuinuicad/sdk'
import {configured} from './numeric-provider.ts'
const ordinary=0
const bounded=n(/*keep*/10,{step:0.5,min:0,max:16})
const invalid=n(4,{step:0})
const out=n(-5,{min:0})
const aliasValue=configured(5,{step:2,max:9})
const Drawing=definePart({draw:()=>({drawing:{tip:point(bounded,ordinary)}})})
export const view=canvas({draw:()=>Drawing({})})
`)
}
if(testScenario==='foreignHistory'){
  writeFileSync(join(workspace,'history-guide.ts'),"export const sentinel=0\n")
  const child=`import {canvas,definePart,point,segment} from '@nuinuicad/sdk'
import {sentinel} from './history-guide.ts'
export const Child=definePart(()=>{
  const tip=point(12,10)
  const guide=segment(point(-30,-20),point(30,-20))
  return {tip,guide}
})
export const drawing=canvas({draw:()=>Child({})})
`
  writeFileSync(join(workspace,'history-child.ts'),process.env.NUI_TS_FOREIGN_HISTORY_DRAFT==='1'?child.replace('  const guide=segment(point(-30,-20),point(30,-20))','  const base=point(-30,-20)\n  const last=point(30,-20)\n  const guide=segment(base,last)').replace('return {tip,guide}','return {tip,guide,base,last}'):child)
  writeFileSync(join(workspace,'history-root.ts'),`import {canvas,definePart} from '@nuinuicad/sdk'
import {Child} from './history-child.ts'
const Root=definePart(()=>({item:Child({})}))
export const drawing=canvas({draw:()=>Root({})})
`)
  writeFileSync(join(workspace,'history-no-entry.ts'),child.replace('export const drawing=canvas({draw:()=>Child({})})',''))
  writeFileSync(join(workspace,'history-no-entry-root.ts'),readFileSync(join(workspace,'history-root.ts'),'utf8').replace('./history-child.ts','./history-no-entry.ts'))
}
if(testScenario==='nativeEntryHistory')writeFileSync(join(workspace,'history-unrelated.ts'),'export const untouched = 1\n');
if(testScenario==='nativeEntryHistory')writeFileSync(join(workspace,'history-entries.ts'),`import {canvas,definePart,point,segment} from '@nuinuicad/sdk'
const make=definePart(()=>{
  const tip=point(12,10)
  const guide=segment(point(-30,-20),point(30,-20))
  return {tip,guide}
})
export const alpha=canvas({draw:()=>make({})})
const Other=definePart(()=>{
  const otherTip=point(18,16)
  const guide=segment(point(-30,-20),point(30,-20))
  const marker=point(-20,14)
  return {tip:otherTip,guide,marker}
})
export const beta=canvas({draw:()=>Other({})})
`)
const fenceDiagnostic=testScenario==='numericDrag'&&process.env.NUI_TS_FENCE_DIAGNOSTIC==='1'
const args=['--new-window',...(fenceDiagnostic?['--log','trace']:[]),...(testScenario==='numericMetadataSource'||finiteChoice?['--locale='+String(process.env.NUI_TS_NUMERIC_LOCALE??'en')]:testScenario==='sourceVisualOpen'?['--locale='+String(process.env.NUI_TS_VISUAL_LOCALE??'en')]:testScenario==='namedObjectAssist'?['--locale='+String(process.env.NUI_TS_NAMED_ASSIST_LOCALE??'en')]:testScenario==='endpointConvert'&&process.env.NUI_TS_ENDPOINT_POLAR_CANCELLATION==='1'?['--locale=en']:[]),...((testScenario==='geometryAnnotations'||testScenario==='sourceConvert'||testScenario==='pointCreateMenu'||testScenario==='pointCreateAnchor'||testScenario==='pointCreate'||testScenario==='viewportGrid'||testScenario==='spacePan'||testScenario==='blankMenu'||testScenario==='clearSelection'||testScenario==='selectInstance'||testScenario==='belongingRange')?['--locale=en']:[]),'--user-data-dir',profile,'--extensions-dir',extensions,'--extensionDevelopmentPath',extension,'--extensionTestsPath',join(repository,'scripts/vscode/testTypeScriptCanvasHost.cjs'),...(numericJapanese?[]:['--disable-extensions']),'--skip-welcome','--skip-release-notes',...(restrictedVisual?[]:['--disable-workspace-trust']),workspace];
// Workspace trust is disabled only in this disposable synthetic trusted test
// profile. No user settings/profile, no manual Dogfood host, no external code.
// Use the actual Electron test window's focus emulation instead of
// stealing the Mac's foreground application. Only this isolated profile
// is instrumented. Native VS Code commands operate on the real editor.
let app;let result;let launchedProc;
const live=proc=>proc.exitCode===null&&proc.signalCode===null
const waitExit=async(proc,ms)=>{
  if(!live(proc))return true
  return new Promise(resolveExit=>{
    const done=()=>{clearTimeout(timer);proc.off('exit',done);resolveExit(!live(proc))}
    const timer=setTimeout(done,ms);proc.once('exit',done)
    if(!live(proc))done()
  })
}
// Only the ChildProcess returned by this disposable Electron launch. A
// blocked native modal can otherwise keep its process alive after SIGTERM.
const stopOwnHost=async(proc)=>{
  if(!live(proc))return
  proc.kill('SIGTERM')
  if(!await waitExit(proc,1500)&&live(proc)){proc.kill('SIGKILL');await waitExit(proc,1500)}
}
try{
  app=await _electron.launch({executablePath:executable,args,env:{...process.env,NUI_TS_NATIVE_CANVAS_HOST_TEST:'1',NUI_TS_CANVAS_TEST_ROOT:workspace,NUI_TS_CANVAS_TEST_LOG:log,NUI_TS_CANVAS_TEST_SCENARIO:testScenario},timeout:30000});
  const proc=launchedProc=app.process();
  const done=new Promise((resolvePromise,reject)=>{
    if(proc.exitCode!==null){resolvePromise(proc.exitCode);return}
    const timer=setTimeout(()=>{void stopOwnHost(proc);reject(Error('Timed out: '+scratch))},90000);
    proc.on('error',e=>{clearTimeout(timer);reject(e)});
    proc.on('exit',code=>{clearTimeout(timer);resolvePromise(code)});
  });
  // The interaction may be awaiting a modal when the whole-test watchdog
  // fires. Keep the rejection observable at the final await, not unhandled.
  void done.catch(()=>undefined)
  const window=await app.firstWindow({timeout:15000});
  const control=await window.context().newCDPSession(window);
  await control.send('Emulation.setFocusEmulationEnabled',{enabled:true});
  if(testScenario==='pathPick'){
    await window.getByText(/No drawing is available for Pick yet\.|参照元の図形がまだありません。/).first().waitFor({state:'visible',timeout:30000})
  }
  if(testScenario==='commandBoundary'){
    for(const step of ['TS Ordinary chord ready','TS Ordinary switch chord ready','TS Open chord ready','TS Reveal chord ready']){
      const deadline=Date.now()+15000
      while(Date.now()<deadline&&(!existsSync(log)||!readFileSync(log,'utf8').includes('"step":"'+step+'"')))await new Promise(r=>setTimeout(r,50))
      if(!existsSync(log)||!readFileSync(log,'utf8').includes('"step":"'+step+'"'))throw Error('Missing actual source chord readiness: '+step)
      // Extension Host readiness can precede native Monaco DOM focus after
      // switching away from a webview. Send one physical chord only when
      // the real source editor has the keyboard, not while Canvas owns it.
      await window.locator('.monaco-editor.focused .view-lines').first().waitFor({state:'visible',timeout:5000})
      await window.waitForFunction(()=>document.hasFocus()&&!!document.activeElement?.closest('.monaco-editor.focused'),{},{timeout:5000})
      await window.keyboard.press(process.platform==='darwin'?'Control+Shift+C':'Control+Shift+Alt+C')
      if(step==='TS Ordinary chord ready')writeFileSync(join(workspace,'ordinary-chord-done'),'ok')
      if(step==='TS Ordinary switch chord ready')writeFileSync(join(workspace,'ordinary-switch-chord-done'),'ok')
    }
  }
  const waitCommandStep=async(name,timeout=15000)=>{
    const deadline=Date.now()+timeout
    while(Date.now()<deadline){
      if(existsSync(log)&&readFileSync(log,'utf8').includes('"step":"'+name+'"'))return
      await new Promise(r=>setTimeout(r,40))
    }
    throw Error('Native command matrix stage did not arrive: '+name)
  }
  // Explicit opt-in only: the default native history helper remains
  // Source-only. These representative transactions keep their actual
  // accepted Canvas visible, route physical keys to Source, and read bitmap.
  const visibleHistoryPair=async tag=>{
    if(process.env.NUI_NATIVE_HISTORY_RETAIN!=='1')return
    for(const operation of ['undo','redo']){
      const id=tag+'-'+operation
      if(customHistoryPrototype){
        await waitCommandStep('TS native history focus '+id,30000)
        const canvas=window.frameLocator('iframe.webview:visible').frameLocator('iframe#active-frame').locator('canvas')
        const box=await canvas.boundingBox();assert.ok(box&&box.width>40&&box.height>60);
        // Genuine pointer activation before history, outside any pending
        // transaction; never refocus Source or dispatch an Undo command.
        await window.mouse.click(box.x+20,box.y+box.height-20)
        writeFileSync(join(workspace,'history-visual-'+id+'.focused'),'ok')
      }
      await waitCommandStep('TS visible native history '+id,30000)
      const request=JSON.parse(readFileSync(join(workspace,'history-visual-'+id+'.json'),'utf8'));assert.equal(request.operation,operation);assert.equal(request.scope?.generation,request.prior.generation);assert.equal(request.scope?.revision,request.version)
      const frame=window.frameLocator(customHistoryPrototype?'iframe.webview:visible':'iframe.webview').frameLocator('iframe#active-frame'),canvas=frame.locator('canvas')
      // Source/runtime admission may precede browser paint by one frame.
      // Wait for actual accepted status, then keep the independent bitmap oracle.
      if(customHistoryPrototype)await frame.locator('header [role=status]').filter({hasText:request.prior.viewName}).waitFor({state:'visible',timeout:5000})
      await beginNativeSourceVisual(canvas,request.prior,request.shapePath)
      if(customHistoryPrototype){
        const owner=el=>({focused:el.ownerDocument.activeElement===el,hasFocus:el.ownerDocument.hasFocus(),tag:el.tagName});
        const outer=window.locator('iframe.webview:visible'),inner=window.frameLocator(customHistoryPrototype?'iframe.webview:visible':'iframe.webview').locator('iframe#active-frame');
        const focus=[await outer.evaluate(owner),await inner.evaluate(owner),await canvas.evaluate(owner)];
        assert.ok(focus.every(level=>level.focused&&level.hasFocus),'actual nested native Canvas keyboard ownership');
        writeFileSync(join(workspace,'history-visual-'+id+'-focus.json'),JSON.stringify(focus));
      }else{
        const focused=await window.evaluate(()=>!!document.activeElement?.closest('.monaco-editor'))
        assert(focused,'actual Source editor focus for native history with Canvas visible')
      }
      await window.keyboard.press(process.platform==='darwin'?(operation==='undo'?'Meta+z':'Meta+Shift+z'):(operation==='undo'?'Control+z':'Control+y'))
      writeFileSync(join(workspace,'history-visual-'+id+'.keys'),'ok')
      await waitCommandStep('TS visible native history verified '+id,30000)
      const evidence=await finishNativeSourceVisual(canvas)
      writeFileSync(join(workspace,'history-visual-'+id+'-evidence.json'),JSON.stringify(evidence,null,2))
      assertNativeSourceVisual(evidence)
      writeFileSync(join(workspace,'history-visual-'+id+'.done'),'ok')
    }
  }
  if(testScenario==='nativeEntryHistory'){
    assert.ok(customHistoryPrototype)
    const choose=async name=>{
      const picker=window.locator('.quick-input-widget:visible')
      await picker.waitFor({state:'visible',timeout:10000})
      await window.keyboard.type(name)
      await picker.locator('.quick-input-list .monaco-list-row').filter({hasText:new RegExp('^'+name+'$')}).waitFor({state:'visible',timeout:5000})
      await window.keyboard.press('Enter')
    }
    await waitCommandStep('entry inert ready')
    const inert=window.frameLocator('iframe.webview:visible').frameLocator('iframe#active-frame')
    await inert.getByText('Open Canvas from Source to select a preview.',{exact:true}).waitFor({state:'visible',timeout:5000})
    assert.equal(await inert.locator('canvas').count(),0)
    writeFileSync(join(workspace,'entry-inert-observed'),'ok')
    await waitCommandStep('entry choose alpha');await choose('alpha')
    const boundary=process.env.NUI_TS_ENTRY_BOUNDARY==='1'
    const nativeKey=operation=>process.platform==='darwin'?(operation==='undo'?'Meta+z':'Meta+Shift+z'):(operation==='undo'?'Control+z':'Control+y')
    if(boundary){
      await waitCommandStep('entry empty history ready')
      const c=window.frameLocator('iframe.webview:visible').frameLocator('iframe#active-frame').locator('canvas'),b=await c.boundingBox();assert.ok(b)
      await window.mouse.click(b.x+20,b.y+b.height-20);assert.ok(await c.evaluate(el=>el.ownerDocument.activeElement===el&&el.ownerDocument.hasFocus()))
      await window.keyboard.press(nativeKey('undo'));await window.keyboard.press(nativeKey('redo'));writeFileSync(join(workspace,'entry-empty-keys'),'ok')
    }
    await waitCommandStep('entry alpha ready')
    const request=JSON.parse(readFileSync(join(workspace,'entry-target.json'),'utf8'))
    const canvas=window.frameLocator('iframe.webview:visible').frameLocator('iframe#active-frame').locator('canvas')
    const box=await canvas.boundingBox();assert.ok(box)
    const x=box.x+(request.size.width/2+request.viewport.panX+request.point.x*request.viewport.zoom)*box.width/request.size.width
    const y=box.y+(request.size.height/2+request.viewport.panY-request.point.y*request.viewport.zoom)*box.height/request.size.height
    await window.mouse.click(x,y)
    const frame=window.frameLocator('iframe.webview:visible').frameLocator('iframe#active-frame')
    await frame.locator('text.overlay-element-identity-primary-selected').filter({hasText:/^tip$/}).waitFor({state:'visible',timeout:5000})
    await window.mouse.move(x,y);await window.mouse.down();await window.mouse.move(x+24,y-12,{steps:6});await window.mouse.up()
    writeFileSync(join(workspace,'entry-drag-released'),'ok')
    await new Promise(r=>setTimeout(r,300))
    console.log('native entry physical drag status',await frame.locator('header [role=status]').innerText())
    if(boundary){
      await waitCommandStep('entry mixed drag ready')
      const request=JSON.parse(readFileSync(join(workspace,'entry-mixed-target.json'),'utf8')),b=await canvas.boundingBox();assert.ok(b)
      const mx=b.x+(request.size.width/2+request.viewport.panX+request.point.x*request.viewport.zoom)*b.width/request.size.width,my=b.y+(request.size.height/2+request.viewport.panY-request.point.y*request.viewport.zoom)*b.height/request.size.height
      await window.mouse.click(mx,my);await waitCommandStep('entry mixed activated');await window.mouse.move(mx,my);await window.mouse.down();await window.mouse.move(mx+20,my-10,{steps:6});await window.mouse.up();writeFileSync(join(workspace,'entry-mixed-released'),'ok')
      for(const [index,operation] of ['undo','undo','undo','redo','redo','redo'].entries()){
        await waitCommandStep('entry mixed history '+index)
        const bounds=await canvas.boundingBox();assert.ok(bounds)
        await window.mouse.click(bounds.x+20,bounds.y+bounds.height-20);assert.ok(await canvas.evaluate(el=>el.ownerDocument.activeElement===el&&el.ownerDocument.hasFocus()),'real Canvas keyboard owner throughout mixed history')
        await window.keyboard.press(nativeKey(operation));writeFileSync(join(workspace,'entry-mixed-key-'+index),'ok')
      }
      await waitCommandStep('entry mixed editable input ready')
      // Test-only ordinary HTML control in the actual renderer, to witness
      // Chrome's input history distinct from the native document history.
      await canvas.evaluate(el=>{const input=el.ownerDocument.createElement('input');input.id='native-history-input-control';input.value='keep';Object.assign(input.style,{position:'fixed',left:'5px',bottom:'32px',zIndex:2147483647,width:'130px'});const events=[];for(const type of ['keydown','beforeinput','input'])input.addEventListener(type,e=>events.push({type:e.type,key:e.key,meta:e.metaKey,ctrl:e.ctrlKey,inputType:e.inputType,prevented:e.defaultPrevented,value:input.value}));input.ownerDocument.defaultView.__nativeHistoryInputEvents=events;el.ownerDocument.body.append(input)})
      const input=frame.locator('#native-history-input-control');await input.click();await input.press('End');await window.keyboard.type('x');assert.equal(await input.inputValue(),'keepx')
      await window.keyboard.press(nativeKey('undo'));const afterUndo=await input.inputValue()
      await window.keyboard.press(nativeKey('redo'));const afterRedo=await input.inputValue()
      writeFileSync(join(workspace,'entry-mixed-input-diagnostic.json'),JSON.stringify({afterUndo,afterRedo,events:await input.evaluate(el=>el.ownerDocument.defaultView.__nativeHistoryInputEvents)}))
      await input.evaluate(el=>el.remove());writeFileSync(join(workspace,'entry-mixed-input-keys'),'ok')
      await waitCommandStep('entry empty, mixed native and editable history verified')
    }else{
    await waitCommandStep('entry choose cancel')
    await window.locator('.quick-input-widget:visible').waitFor({state:'visible',timeout:10000})
    await window.keyboard.press('Escape')
    await waitCommandStep('entry cancel preserved')
    const oldBox=await canvas.boundingBox();assert.ok(oldBox)
    await window.mouse.click(oldBox.x+20,oldBox.y+oldBox.height-20)
    writeFileSync(join(workspace,'entry-cancel-refocused'),'ok')
    await waitCommandStep('entry choose beta');await choose('beta')
    await waitCommandStep('entry beta ready')
    await visibleHistoryPair('entry-switch')
    if(process.env.NUI_TS_ENTRY_MOVE==='1'){
      for(const operation of ['undo','redo']){
        await waitCommandStep('entry moved '+operation)
        const movedBox=await canvas.boundingBox();assert.ok(movedBox&&movedBox.width>40&&movedBox.height>60)
        await window.mouse.click(movedBox.x+20,movedBox.y+movedBox.height-20)
        const movedOuter=window.locator('iframe.webview:visible'),movedInner=movedOuter.contentFrame().locator('iframe#active-frame')
        const owner=el=>el.ownerDocument.activeElement===el&&el.ownerDocument.hasFocus()
        assert.ok((await Promise.all([movedOuter.evaluate(owner),movedInner.evaluate(owner),canvas.evaluate(owner)])).every(Boolean),'moved actual Canvas owns keyboard focus')
        await window.keyboard.press(process.platform==='darwin'?(operation==='undo'?'Meta+z':'Meta+Shift+z'):(operation==='undo'?'Control+z':'Control+y'))
        writeFileSync(join(workspace,'entry-moved-'+operation),'ok')
      }
      await waitCommandStep('native editor group move preserved exact history and renderer')
    }
    if(process.env.NUI_TS_ENTRY_HOLD_WRITE==='1'){
      await waitCommandStep('entry held write ready')
      const held=JSON.parse(readFileSync(join(workspace,'entry-held-target.json'),'utf8'))
      const b=await canvas.boundingBox();assert.ok(b)
      const hx=b.x+(held.size.width/2+held.viewport.panX+held.point.x*held.viewport.zoom)*b.width/held.size.width
      const hy=b.y+(held.size.height/2+held.viewport.panY-held.point.y*held.viewport.zoom)*b.height/held.size.height
      await window.mouse.click(hx,hy);await window.mouse.move(hx,hy);await window.mouse.down();await window.mouse.move(hx+24,hy-12,{steps:6});await window.mouse.up()
      await waitCommandStep('entry held choose rejected');await choose('alpha')
      await waitCommandStep('entry held replacement refused')
      const currentBox=await canvas.boundingBox();assert.ok(currentBox)
      await window.mouse.click(currentBox.x+20,currentBox.y+currentBox.height-20)
      writeFileSync(join(workspace,'entry-held-refocused'),'ok')
      await waitCommandStep('entry held write completed without replacement or replay')
    }
    }
  }
  if(testScenario==='foreignHistory'&&process.env.NUI_TS_FOREIGN_HISTORY_DRAFT==='1'){
    const sourceKey=async step=>{await waitCommandStep(step);await window.waitForFunction(()=>document.hasFocus()&&!!document.activeElement?.closest('.monaco-editor.focused'),{},{timeout:5000});await window.keyboard.press('Alt+Enter')}
    await sourceKey('foreign draft prior refused')
    await sourceKey('foreign own draft Pick ready')
    await waitCommandStep('foreign own draft target')
    const row=readFileSync(log,'utf8').trim().split('\n').map(JSON.parse).find(row=>row.step==='foreign own draft target')
    const frames=window.locator('iframe.webview:visible'),matches=[]
    for(let i=0;i<await frames.count();i++){const f=frames.nth(i).contentFrame().frameLocator('iframe#active-frame');if(await f.locator('[data-canvas-mode-chrome=true]').isVisible())matches.push(f.locator('canvas'))}
    assert.equal(matches.length,1,'only destination Canvas enters Pick mode')
    await matches[0].click({position:{x:row.x,y:row.y}})
    await waitCommandStep('foreign own draft confirm');await window.keyboard.press('Enter')
    await waitCommandStep('foreign own draft verification held')
    const keys=process.platform==='darwin'?['Meta+z','Meta+Shift+z','Meta+s']:['Control+z','Control+y','Control+s']
    for(const key of keys)await window.keyboard.press(key)
    writeFileSync(join(workspace,'foreign-draft-busy-keys'),'ok')
    await waitCommandStep('foreign own draft physical Pick and busy history verified')
  }else if(testScenario==='foreignHistory'){
    assert.ok(customHistoryPrototype&&process.env.NUI_TS_FOREIGN_HISTORY_PROTOTYPE==='1')
    const actualTarget=async tag=>{
      const request=JSON.parse(readFileSync(join(workspace,'foreign-'+tag+'.json'),'utf8'))
      const canvas=window.frameLocator('iframe.webview:visible').frameLocator('iframe#active-frame').locator('canvas')
      const box=await canvas.boundingBox();assert.ok(box)
      const x=box.x+(request.size.width/2+request.viewport.panX+request.point.x*request.viewport.zoom)*box.width/request.size.width
      const y=box.y+(request.size.height/2+request.viewport.panY-request.point.y*request.viewport.zoom)*box.height/request.size.height
      assert.ok(x>box.x+5&&x<box.x+box.width-5&&y>box.y+5&&y<box.y+box.height-5,'unique physical target visible')
      return {x,y,request,box}
    }
    await waitCommandStep('foreign root ready')
    const from=await actualTarget('root')
    await window.mouse.click(from.x,from.y)
    await waitCommandStep('foreign selection only unchanged')
    await window.mouse.move(from.x,from.y);await window.mouse.down();await window.mouse.move(from.x+28,from.y-12,{steps:5})
    const hold=process.env.NUI_TS_FOREIGN_HISTORY_HOLD
    if(hold==='focus'||hold==='dependency'){
      await waitCommandStep('foreign provider actually held')
      await window.mouse.up()
      if(hold==='focus'){
        await window.keyboard.press(process.platform==='darwin'?'Meta+2':'Control+2')
        await waitCommandStep('foreign actual detour observed')
        await window.keyboard.press(process.platform==='darwin'?'Meta+1':'Control+1')
      }
      await waitCommandStep('foreign held changed then restored')
      writeFileSync(join(workspace,'foreign-open-release'),'ok')
      await waitCommandStep('foreign late provider resolution refused without write')
    }else{
    await waitCommandStep('foreign destination opened with zero writes',30000)
    await window.mouse.up()
    writeFileSync(join(workspace,'foreign-old-released'),'ok')
    await waitCommandStep('foreign fresh target ready')
    const target=await actualTarget('target')
    await window.mouse.click(target.x,target.y)
    await window.mouse.move(target.x,target.y);await window.mouse.down();await window.mouse.move(target.x+28,target.y-12,{steps:6});await window.mouse.up()
    writeFileSync(join(workspace,'foreign-target-released'),'ok')
    await visibleHistoryPair('foreign-target')
    await waitCommandStep('foreign missing entry ready')
    const missing=await actualTarget('missing')
    await window.mouse.click(missing.x,missing.y);await window.mouse.down();await window.mouse.move(missing.x+28,missing.y-12,{steps:5})
    await waitCommandStep('foreign missing entry refused')
    await window.mouse.up();writeFileSync(join(workspace,'foreign-missing-released'),'ok')
    }
  }
  if(testScenario==='importedConvert'&&customHistoryPrototype)await visibleHistoryPair('imported-root')
  if(testScenario==='expressionStep'&&process.env.NUI_NATIVE_HISTORY_RETAIN==='1'){
    await waitCommandStep('TS certified expression visual ready',60000)
    const prior=JSON.parse(readFileSync(join(workspace,'certified-expression-visual.json'),'utf8'))
    const canvas=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame').locator('canvas')
    await beginNativeSourceVisual(canvas,prior,'fixed',['Preparing drag…','Dragging…','Verifying drag…','Applying drag…','Updating Canvas…'])
    writeFileSync(join(workspace,'certified-expression-visual-started'),'ok')
    await waitCommandStep('TS certified expression visual accepted',30000)
    const evidence=await finishNativeSourceVisual(canvas)
    writeFileSync(join(workspace,'certified-expression-visual-evidence.json'),JSON.stringify(evidence,null,2))
    assertNativeSourceVisual(evidence)
    writeFileSync(join(workspace,'certified-expression-visual-done'),'ok')
    await visibleHistoryPair('expression')
  }
  if(testScenario==='sourceVisualOpen'&&restrictedVisual){
    await waitCommandStep('Visual restricted Source ready')
    await window.waitForFunction(()=>document.hasFocus()&&!!document.activeElement?.closest('.monaco-editor.focused'),{},{timeout:5000})
    await window.keyboard.press(process.platform==='darwin'?'Control+Shift+C':'Control+Shift+Alt+C')
    await window.keyboard.press('Alt+Enter')
    writeFileSync(join(workspace,'visual-restricted-keys'),'ok')
  }else if(testScenario==='sourceVisualOpen'){
    const locale=process.env.NUI_TS_VISUAL_LOCALE??'en',ja=locale==='ja'
    const revealLabel=ja?'Canvasで表示':'Reveal in Canvas'
    const focusSource=async()=>window.waitForFunction(()=>document.hasFocus()&&!!document.activeElement?.closest('.monaco-editor.focused'),{},{timeout:5000})
    const chord=process.platform==='darwin'?'Control+Shift+C':'Control+Shift+Alt+C'
    await waitCommandStep('Visual cold Reveal key');await focusSource();await window.keyboard.press(chord)
    await waitCommandStep('Visual cold Pick key');await focusSource();await window.keyboard.press('Alt+Enter')
    await waitCommandStep('Visual cold Pick target')
    const row=readFileSync(log,'utf8').trim().split('\n').map(JSON.parse).find(r=>r.step==='Visual cold Pick target')
    // Two retained webviews are expected. Identify the single actual
    // Pick-mode webview, not the first iframe or the unrelated old Canvas.
    const webviews=window.locator('iframe.webview'),pickCanvases=[]
    for(let i=0;i<await webviews.count();i++){
      if(!await webviews.nth(i).isVisible())continue
      const frame=webviews.nth(i).contentFrame().frameLocator('iframe#active-frame')
      if(await frame.locator('[data-canvas-mode-chrome=true]').isVisible())pickCanvases.push(frame.locator('canvas'))
    }
    assert.equal(pickCanvases.length,1,'one visible actual Pick-mode Canvas')
    await pickCanvases[0].click({position:{x:row.x,y:row.y}})
    await waitCommandStep('Visual cold Pick confirm');await window.keyboard.press('Enter')
    await waitCommandStep('Visual hidden Reveal palette');await focusSource()
    await window.keyboard.press('F1')
    const palette=window.locator('.quick-input-widget:visible')
    await palette.locator('input').fill('>nuinuiCAD: '+revealLabel)
    await palette.getByText('nuinuiCAD: '+revealLabel,{exact:true}).first().waitFor({state:'visible',timeout:5000})
    await window.keyboard.press('Enter')
    await waitCommandStep('Visual cold Reveal menu')
    const menu=window.locator('.monaco-menu:visible')
    const group=menu.getByText('nuinuiCAD',{exact:true}).first();await group.waitFor({state:'visible',timeout:10000})
    const menuRow=group.locator('xpath=ancestor::*[@role="menuitem"][1]')
    await menuRow.hover();await menuRow.click({delay:150})
    const item=menu.getByText(revealLabel,{exact:true}).first();await item.waitFor({state:'visible',timeout:10000})
    await item.locator('xpath=ancestor::*[@role="menuitem"][1]').click({delay:150})
    await waitCommandStep('Visual stale Pick key');await focusSource();await window.keyboard.press('Alt+Enter')
    await waitCommandStep('Visual readonly Pick key');await focusSource()
    await window.keyboard.press('Alt+Enter')
    writeFileSync(join(workspace,'visual-readonly-key'),'ok')
    await waitCommandStep('Visual multi cancel');await focusSource();await window.keyboard.press(chord)
    await palette.getByText('first',{exact:true}).waitFor({state:'visible',timeout:5000})
    await window.keyboard.press('Escape')
    await palette.waitFor({state:'hidden',timeout:5000})
    writeFileSync(join(workspace,'visual-multi-cancel'),'ok')
    await waitCommandStep('Visual multi choose');await focusSource();await window.keyboard.press(chord)
    await palette.getByText('second',{exact:true}).waitFor({state:'visible',timeout:5000})
    await palette.getByText('second',{exact:true}).click()
  }
  if(testScenario==='namedObjectAssist'){
    const picker=window.locator('.quick-input-widget:visible'),input=()=>picker.locator('.quick-input-box input').first()
    const modifier=process.platform==='darwin'?'Meta':'Control'
    const locale=process.env.NUI_TS_NAMED_ASSIST_LOCALE??'en',ja=locale==='ja'
    const title='nuinuiCAD: '+(ja?'オブジェクトに追加…':'Add to Object…')
    const sourceFocus=async()=>{
      await window.locator('.monaco-editor.focused .view-lines').first().waitFor({state:'visible',timeout:5000})
      await window.waitForFunction(()=>document.hasFocus()&&!!document.activeElement?.closest('.monaco-editor.focused'),{},{timeout:5000})
    }
    const chord=async(step)=>{
      await waitCommandStep(step);await sourceFocus()
      await window.keyboard.press(modifier+'+k');await window.keyboard.press(modifier+'+Shift+a')
      await picker.waitFor({state:'visible',timeout:15000})
    }
    const candidate=label=>picker.getByText(label,{exact:true}).locator('xpath=ancestor::div[contains(concat(" ",normalize-space(@class)," ")," monaco-list-row ")][1]')
    const check=async(label)=>{
      const checkbox=candidate(label).locator('.monaco-checkbox[role=checkbox]')
      await checkbox.waitFor({state:'visible',timeout:5000})
      await window.waitForFunction(label=>{
        const rows=[...document.querySelectorAll('.quick-input-widget .monaco-list-row')]
        return rows.some(row=>row.textContent?.includes(label)&&row.querySelector('.monaco-checkbox[role=checkbox]')?.getAttribute('aria-checked')==='true')
      },label,{timeout:5000})
    }
    const listFocused=()=>window.evaluate(()=>!!document.activeElement?.closest('.quick-input-widget .monaco-list')&&!document.activeElement?.matches('input'))
    const focusedLabel=label=>picker.locator('.monaco-list-row.focused').getByText(label,{exact:true}).waitFor({state:'visible',timeout:5000})
    const membershipTitle='nuinuiCAD: '+(ja?'メンバーを編集…':'Edit Object Members…')
    const openMembership=async step=>{
      await waitCommandStep(step);await sourceFocus();await window.keyboard.press('F1')
      await input().waitFor({state:'visible'});await window.keyboard.type(membershipTitle)
      await picker.getByText(membershipTitle,{exact:true}).first().waitFor({state:'visible'})
      if(step==='Named member edit palette')await window.evaluate(()=>{
        const events=[],listener=e=>{if(e.key==='Enter')events.push({at:performance.timeOrigin+performance.now(),trusted:e.isTrusted})}
        window.addEventListener('keydown',listener,true);window.__namedMemberTiming={events,listener}
      })
      await window.keyboard.press('Enter')
      if(step==='Named member edit palette'){
        await picker.getByText('edge003',{exact:true}).first().waitFor({state:'visible',timeout:15000})
        const timing=await window.evaluate(()=>{
          const t=window.__namedMemberTiming;window.removeEventListener('keydown',t.listener,true);delete window.__namedMemberTiming
          return {events:t.events,visible:performance.timeOrigin+performance.now()}
        })
        assert(timing.events.length===1&&timing.events[0].trusted&&timing.visible>=timing.events[0].at)
        writeFileSync(join(workspace,'named-member-timing.json'),JSON.stringify(timing))
      }
    }
    const status=async(label,wanted)=>{
      await candidate(label).locator('.monaco-checkbox[role=checkbox]').waitFor({state:'visible'})
      await window.waitForFunction(({label,wanted})=>[...document.querySelectorAll('.quick-input-widget .monaco-list-row')].some(row=>
        row.textContent?.includes(label)&&row.querySelector('.monaco-checkbox[role=checkbox]')?.getAttribute('aria-checked')===String(wanted)),{label,wanted})
    }
    const focusList=async()=>{
      for(let attempt=0;attempt<4&&!await listFocused();attempt++)await window.keyboard.press('Tab')
      assert.ok(await listFocused())
      await window.keyboard.press('Home')
    }
    const focusInput=async()=>{
      const active=()=>input().evaluate(el=>el===document.activeElement)
      for(let attempt=0;attempt<5&&!await active();attempt++)await window.keyboard.press('Shift+Tab')
      assert.ok(await active(),'physical focus returned to native search input')
    }
    const filterMembers=async query=>{
      await focusInput();await window.keyboard.press(modifier+'+a');await window.keyboard.type(query)
      await picker.getByText(query,{exact:true}).waitFor({state:'visible',timeout:5000})
    }
    // This is the first CAD authoring command in the cold, normally
    // activated Host. Filter away a checked row, select another, then
    // switch filters back and forth and confirm both choices remain checked.
    await openMembership('Named member cold first')
    await picker.getByText('edge000',{exact:true}).first().waitFor({state:'visible',timeout:15000})
    await filterMembers('edge007');await status('edge007',false);await focusList()
    await focusedLabel('edge007');await window.keyboard.press('Space');await status('edge007',true)
    await filterMembers('edge008');await picker.getByText('edge007',{exact:true}).waitFor({state:'hidden'})
    await status('edge008',false);await focusList();await focusedLabel('edge008');await window.keyboard.press('Space');await status('edge008',true)
    await filterMembers('edge007');await status('edge007',true)
    await filterMembers('edge008');await status('edge008',true)
    await window.keyboard.press('Enter')
    await waitCommandStep('Named member cold undo');await sourceFocus();await window.keyboard.press(modifier+'+z')
    await waitCommandStep('Named object source selection');await sourceFocus()
    await window.keyboard.press('Shift+ArrowDown');await window.keyboard.press('Shift+ArrowDown')
    await chord('Named object target chord')
    await picker.getByText('cutting',{exact:true}).waitFor({state:'visible'})
    await picker.getByText('other',{exact:true}).waitFor({state:'visible'})
    await window.keyboard.type('cutting')
    await picker.getByText('other',{exact:true}).waitFor({state:'hidden'})
    await window.keyboard.press('Enter')
    await waitCommandStep('Named object source undo');await sourceFocus();await window.keyboard.press(modifier+'+z')
    await waitCommandStep('Named object source redo');await sourceFocus();await window.keyboard.press(process.platform==='darwin'?'Meta+Shift+z':'Control+y')
    // Cold Palette spelling in the actual selected locale; no mouse click.
    await waitCommandStep('Named object roster palette');await sourceFocus()
    await window.keyboard.press('F1')
    await input().waitFor({state:'visible'});await window.keyboard.type(title)
    await picker.getByText(title,{exact:true}).first().waitFor({state:'visible'})
    await window.evaluate(()=>{
      const events=[],listener=e=>{if(e.key==='Enter')events.push({at:performance.timeOrigin+performance.now(),trusted:e.isTrusted})}
      window.addEventListener('keydown',listener,true);window.__namedRosterTiming={events,listener}
    })
    await window.keyboard.press('Enter')
    await picker.getByText('edge003',{exact:true}).first().waitFor({state:'visible',timeout:15000})
    const timing=await window.evaluate(()=>{
      const t=window.__namedRosterTiming;window.removeEventListener('keydown',t.listener,true);delete window.__namedRosterTiming
      return {events:t.events,visible:performance.timeOrigin+performance.now()}
    })
    assert(timing.events.length===1&&timing.events[0].trusted&&timing.visible>=timing.events[0].at)
    writeFileSync(join(workspace,'named-roster-timing.json'),JSON.stringify(timing))
    await window.keyboard.type('edge11')
    await picker.getByText('edge110',{exact:true}).waitFor({state:'visible'})
    // Native QuickPick multi-selection: focus list with keyboard, Space
    // toggles focused item, arrows move between rows, Enter accepts.
    for(let attempt=0;attempt<4&&!await listFocused();attempt++)await window.keyboard.press('Tab')
    assert.ok(await listFocused(),'actual keyboard focus reached native candidate list')
    await window.keyboard.press('Home')
    await focusedLabel('edge110');await window.keyboard.press('Space');await check('edge110')
    await window.keyboard.press('ArrowDown');await focusedLabel('edge111');await window.keyboard.press('Space');await check('edge111')
    await window.keyboard.press('Enter')
    await chord('Named object roster cancel')
    await window.keyboard.press('Escape')
    await chord('Named object choose other')
    await picker.getByText('cutting',{exact:true}).waitFor({state:'visible'})
    await picker.getByText('other',{exact:true}).waitFor({state:'visible'})
    await window.keyboard.type('other');await picker.getByText('cutting',{exact:true}).waitFor({state:'hidden'})
    await window.keyboard.press('Enter')
    await chord('Named object repeat target')
    await picker.getByText('cutting',{exact:true}).waitFor({state:'visible'})
    await focusedLabel('other') // current preferred native row, with no query or arrow movement
    await window.keyboard.press('Enter')
    await waitCommandStep('Named object mixed selection');await sourceFocus()
    await window.keyboard.press('Shift+ArrowDown');await window.keyboard.press('Shift+ArrowDown')
    await waitCommandStep('Named object mixed command')
    await window.keyboard.press(modifier+'+k');await window.keyboard.press(modifier+'+Shift+a')
    const detail=ja?'base は cutting のメンバーの型に一致しません。':'base does not match the member type of cutting.'
    await window.locator('.notifications-toasts').getByText(detail,{exact:false}).waitFor({state:'visible',timeout:10000})
    assert.equal(await picker.count(),0,'mixed incompatible selection does not open picker')
    writeFileSync(join(workspace,'named-mixed-refusal-visible'),'ok')
    await chord('Named object stale target')
    writeFileSync(join(workspace,'named-stale-picker-ready'),'ok')
    await waitCommandStep('Named object stale source changed')
    await picker.waitFor({state:'hidden',timeout:5000})
    writeFileSync(join(workspace,'named-stale-picker-dismissed'),'ok')
    await openMembership('Named member edit palette')
    await status('edge003',true);await status('edge004',true);await status('edge000',false)
    await focusList();await focusedLabel('edge003');await window.keyboard.press('Space');await status('edge003',false)
    await window.keyboard.press('ArrowDown');await focusedLabel('edge004')
    await window.keyboard.press('ArrowDown');await focusedLabel('edge000');await window.keyboard.press('Space');await status('edge000',true)
    await window.keyboard.press('Enter')
    await waitCommandStep('Named member edit undo');await sourceFocus();await window.keyboard.press(modifier+'+z')
    await waitCommandStep('Named member edit redo');await sourceFocus();await window.keyboard.press(process.platform==='darwin'?'Meta+Shift+z':'Control+y')
    await openMembership('Named member edit cancel')
    await status('edge004',true);await status('edge000',true);await focusList();await focusedLabel('edge004');await window.keyboard.press('Space')
    await status('edge004',false);await window.keyboard.press('Escape');await picker.waitFor({state:'hidden'})
    writeFileSync(join(workspace,'named-member-cancel'),'ok')
    await openMembership('Named member edit empty')
    await status('edge004',true);await status('edge000',true);await focusList();await focusedLabel('edge004');await window.keyboard.press('Space')
    await window.keyboard.press('ArrowDown');await focusedLabel('edge000');await window.keyboard.press('Space');await status('edge000',false)
    await window.keyboard.press('Enter')
    await openMembership('Named member public locked')
    await status('edge000',true);await focusList();await focusedLabel('edge000');await window.keyboard.press('Space')
    await status('edge000',false);await window.keyboard.press('Enter')
    const locked=ja?'削除不可のメンバーが含まれています。':'A locked member cannot be removed.'
    await window.locator('.notifications-toasts').getByText(locked,{exact:false}).waitFor({state:'visible',timeout:10000})
    writeFileSync(join(workspace,'named-member-public-refusal'),'ok')
    await openMembership('Named member edit stale')
    await status('edge000',false)
    writeFileSync(join(workspace,'named-member-stale-ready'),'ok')
    await waitCommandStep('Named member edit stale changed')
    await picker.waitFor({state:'hidden',timeout:5000})
    writeFileSync(join(workspace,'named-member-stale-dismissed'),'ok')
    await openMembership('Named local public edit')
    await status('side',true);await status('upper',true);await focusList()
    await focusedLabel('side');await window.keyboard.press('Space');await status('side',false);await window.keyboard.press('Enter')
    await waitCommandStep('Named local public undo');await sourceFocus();await window.keyboard.press(modifier+'+z')
  }
  if(testScenario==='namedSource'){
    const sourceFocus=async()=>{
      await window.locator('.monaco-editor.focused .view-lines').first().waitFor({state:'visible',timeout:5000})
      await window.waitForFunction(()=>document.hasFocus()&&!!document.activeElement?.closest('.monaco-editor.focused'),{},{timeout:5000})
    }
    await waitCommandStep('Named F12 chord ready');await sourceFocus();await window.keyboard.press('F12')
    await waitCommandStep('Named completion chord ready');await sourceFocus();await window.keyboard.press('Control+Space')
    const suggest=window.locator('.suggest-widget.visible').first()
    await suggest.getByText('side',{exact:true}).first().waitFor({state:'visible',timeout:5000})
    assert.equal(await suggest.getByText('decoy',{exact:true}).count(),0)
    await window.keyboard.press('Escape')
    writeFileSync(join(workspace,'named-completion-chord-done'),'ok')
  }
  if(testScenario==='numericMetadataSource'){
    const chord=(direction='Forward')=>window.keyboard.press((process.platform==='darwin'?'Meta':'Control')+'+Shift+'+(direction==='Forward'?'.':','))
    // Observe the actual trusted keydown at the workbench boundary, not
    // the runner's press() call or polling time. Both renderer and extension
    // host use monotonic time projected onto their same-machine wall origin.
    const beginKeyTiming=()=>window.evaluate(()=>{
      const events=[]
      const listener=event=>{
        if(event.code!=='Period'||!event.shiftKey||(!event.metaKey&&!event.ctrlKey))return
        events.push({at:performance.timeOrigin+performance.now(),trusted:event.isTrusted,repeat:event.repeat,
          sourceFocus:!!document.activeElement?.closest('.monaco-editor')})
      }
      window.addEventListener('keydown',listener,true)
      window.__numericTestTiming={events,listener}
    })
    const finishKeyTiming=async(name,count,held=false)=>{
      const events=await window.evaluate(()=>{
        const timing=window.__numericTestTiming
        window.removeEventListener('keydown',timing.listener,true)
        delete window.__numericTestTiming
        return timing.events
      })
      assert.equal(events.length,count,'exact observed workbench key count '+name)
      assert.ok(events.every(e=>e.trusted&&e.sourceFocus&&Number.isFinite(e.at)),'trusted Source input timing '+name)
      assert.deepEqual(events.map(e=>e.repeat),Array.from({length:count},(_,i)=>held&&i>0),'actual key repeat classification '+name)
      const file=join(workspace,'numeric-timing-'+name+'.json')
      writeFileSync(file+'.tmp',JSON.stringify(events));renameSync(file+'.tmp',file)
    }
    const burst=async(name,count)=>{
      await waitCommandStep('numeric '+name)
      const focus=await window.evaluate(()=>({inEditor:!!document.activeElement?.closest('.monaco-editor'),className:document.activeElement?.className}))
      assert.ok(focus.inEditor,'actual Source focus '+name+': '+JSON.stringify(focus))
      const timed=name==='ordinary burst'||name==='bounded burst'
      if(timed)await beginKeyTiming()
      for(let i=0;i<count;i++){await chord();if(i+1<count)await new Promise(resolve=>setTimeout(resolve,70))}
      if(timed)await finishKeyTiming(name,count)
    }
    await burst('ordinary burst',12)
    await burst('direction first',1)
    await waitCommandStep('numeric direction queued')
    for(const direction of ['Backward','Forward','Backward'])await chord(direction)
    await waitCommandStep('numeric direction accepted reverse');await chord('Backward')
    await burst('bounded burst',12)
    await burst('boundary',1)
    await waitCommandStep('numeric palette Backward')
    const ja=process.env.NUI_TS_NUMERIC_LOCALE==='ja'
    const labelBack=ja?'ソース値を前へ戻す':'Step Source Value Backward'
    const labelForward=ja?'ソース値を次へ進める':'Step Source Value Forward'
    await window.keyboard.press('F1')
    const palette=window.locator('.quick-input-widget:visible')
    await palette.locator('input').fill('>nuinuiCAD: '+labelBack)
    await palette.getByText('nuinuiCAD: '+labelBack,{exact:true}).first().waitFor({state:'visible',timeout:5000})
    await window.keyboard.press('Enter')
    await waitCommandStep('numeric context Forward')
    // Actual right-click the rendered literal; the host has already
    // selected that same source token and reported an eligible context.
    const visibleLines=await window.locator('.monaco-editor .view-line').allTextContents()
    console.log('numeric actual visible Source lines',JSON.stringify(visibleLines))
    const line=window.locator('.monaco-editor .view-line').filter({hasText:'bounded'}).filter({hasText:'15.5'})
    assert.equal(await line.count(),1,'actual unique rendered bounded declaration')
    await line.waitFor({state:'visible'})
    const point=await line.evaluate(el=>{
      const walker=el.ownerDocument.createTreeWalker(el,NodeFilter.SHOW_TEXT)
      for(let node=walker.nextNode();node;node=walker.nextNode()){
        const at=node.textContent.indexOf('15.5')
        if(at<0)continue
        const range=el.ownerDocument.createRange()
        range.setStart(node,at);range.setEnd(node,at+4)
        const rect=range.getBoundingClientRect()
        return {x:rect.x+rect.width/2,y:rect.y+rect.height/2}
      }
    })
    assert.ok(point,'rendered actual bounded literal')
    await window.mouse.click(point.x,point.y,{button:'right'})
    const menu=window.locator('.monaco-menu:visible')
    const group=menu.getByText('nuinuiCAD',{exact:true}).first()
    try{
      await group.waitFor({state:'visible',timeout:10000})
      const row=group.locator('xpath=ancestor::*[@role="menuitem"][1]')
      await row.hover();await row.click({delay:150})
      const item=menu.getByText(labelForward,{exact:true}).first()
      await item.waitFor({state:'visible',timeout:10000})
      await item.locator('xpath=ancestor::*[@role="menuitem"][1]').click({delay:150})
      await menu.first().waitFor({state:'hidden',timeout:10000})
    }catch(error){
      console.log('numeric menu witness',JSON.stringify(await window.evaluate(()=>({focus:document.activeElement?.className,menus:[...document.querySelectorAll('.monaco-menu')].map(el=>({text:el.innerText,visible:el.getBoundingClientRect().width>0}))}))))
      await window.screenshot({path:join(scratch,'numeric-menu-failure.png')})
      throw error
    }
    await burst('invalid',1)
    await burst('alias stale',1)
    await burst('canvas bounded',1)
    await burst('focus first',1)
    await waitCommandStep('numeric focus queued')
    await chord();await chord()
    await waitCommandStep('numeric focus switch')
    const otherTab=window.locator('.tabs-container .tab').filter({hasText:'numeric-ordinary.ts'}).first()
    await otherTab.waitFor({state:'visible'});await otherTab.click()
    await burst('same-tab first',1)
    await waitCommandStep('numeric same-tab queued')
    await chord();await chord()
    await waitCommandStep('numeric same-tab quickpick')
    await window.keyboard.press('F1')
    await window.locator('.quick-input-widget:visible input').waitFor({state:'visible'})
    assert.ok(await window.evaluate(()=>!!document.activeElement?.closest('.quick-input-widget')),'actual Quick Input focus')
    writeFileSync(join(workspace,'numeric-same-tab-focus'),'ready')
    await waitCommandStep('numeric same-tab focus refusal PASS')
    await window.keyboard.press('Escape')
    await window.locator('.quick-input-widget:visible').waitFor({state:'hidden'})
    writeFileSync(join(workspace,'numeric-same-tab-dismissed'),'ready')
    await burst('caret first',1)
    await waitCommandStep('numeric caret busy')
    await chord();await chord()
    await waitCommandStep('numeric caret move')
    await window.keyboard.press('Home')
    writeFileSync(join(workspace,'numeric-caret-moved'),'ready')
    if(process.env.NUI_TS_NUMERIC_WINDOW_BLUR==='1'){
      await waitCommandStep('numeric whole-window blur')
      const primaryHandle=await app.browserWindow(window)
      const primaryId=await primaryHandle.evaluate(primary=>primary.id)
      // Emulation is only for normal CDP Source driving; the blur witness
      // uses the isolated real native BrowserWindow and an owned auxiliary.
      await control.send('Emulation.setFocusEmulationEnabled',{enabled:false})
      const focusWindow=await app.evaluate(async({app,BrowserWindow},id)=>{
        const primary=BrowserWindow.fromId(id)
        if(!primary)throw Error('isolated VS Code primary window missing')
        app.focus({steal:true});primary.show();primary.focus()
        const waitFocus=async(window,focused)=>{
          const deadline=Date.now()+5000
          while(window.isFocused()!==focused&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,20))
          if(window.isFocused()!==focused)throw Error('native BrowserWindow focus state unavailable: '+focused)
        }
        await waitFocus(primary,true)
        const auxiliary=new BrowserWindow({width:320,height:200,show:true,focusable:true})
        try{
          await auxiliary.loadURL('about:blank')
          auxiliary.focus();primary.blur()
          await waitFocus(primary,false)
          await waitFocus(auxiliary,true)
          return {primary:primary.id,auxiliary:auxiliary.id,primaryFocused:primary.isFocused(),auxiliaryFocused:auxiliary.isFocused()}
        }catch(error){auxiliary.destroy();throw error}
      },primaryId)
      console.log('numeric native BrowserWindow focus witness',JSON.stringify(focusWindow))
      try{await waitCommandStep('numeric whole-window blur refusal PASS')}
      finally{
        await app.evaluate(({BrowserWindow},ids)=>{
          BrowserWindow.fromId(ids.auxiliary)?.destroy()
          BrowserWindow.fromId(ids.primary)?.focus()
        },focusWindow)
        await control.send('Emulation.setFocusEmulationEnabled',{enabled:true})
      }
    }
    await burst('readonly physical',1)
    writeFileSync(join(workspace,'numeric-readonly-physical'),'ready')
    await burst('retired physical',1)
    writeFileSync(join(workspace,'numeric-retired-physical'),'ready')
    await burst('unresolved physical',1)
    writeFileSync(join(workspace,'numeric-unresolved-physical'),'ready')
    await waitCommandStep('numeric faster burst')
    await beginKeyTiming()
    for(let i=0;i<12;i++){await chord();if(i<11)await new Promise(resolve=>setTimeout(resolve,10))}
    await finishKeyTiming('faster burst',12)
    await waitCommandStep('numeric held-key repeat')
    await beginKeyTiming()
    const modifier=process.platform==='darwin'?'Meta':'Control'
    await window.keyboard.down(modifier);await window.keyboard.down('Shift')
    try{for(let i=0;i<12;i++){await window.keyboard.down('.');await new Promise(resolve=>setTimeout(resolve,25))}}
    finally{await window.keyboard.up('.');await window.keyboard.up('Shift');await window.keyboard.up(modifier)}
    await finishKeyTiming('held-key repeat',12,true)
  }
  if(testScenario==='numericWrapperDrag'){
    await waitCommandStep('wrapped actual drag ready')
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame')
    const canvas=frame.locator('canvas')
    // The real draggable overlay is the compiler-owned roster marker.
    const marker=frame.locator(`[data-draggable-point='["tip"]']`)
    await marker.waitFor({state:'visible',timeout:5000})
    const label=frame.locator('text[data-element-identity]').filter({hasText:/^tip$/}).first()
    await label.waitFor({state:'visible'})
    const point=await label.evaluate(el=>({x:Number(el.getAttribute('x'))-8,y:Number(el.getAttribute('y'))+8}))
    const ready=readFileSync(log,'utf8').trim().split('\n').map(JSON.parse).find(row=>row.step==='wrapped actual drag ready')
    const box=await canvas.boundingBox();assert.ok(box)
    await canvas.focus()
    await window.mouse.move(box.x+point.x,box.y+point.y)
    await window.mouse.down();await window.mouse.move(box.x+point.x+9*ready.zoom,box.y+point.y-4*ready.zoom,{steps:8})
    if(process.env.NUI_TS_PRIVATE_WRAPPER==='1')await waitCommandStep('wrapped held current frame')
    await window.mouse.up()
    writeFileSync(join(workspace,'wrapped-pointer-complete'),'ok')
    if(process.env.NUI_TS_PRIVATE_WRAPPER==='1'){
      for(const action of ['cancel','stale']){
        await waitCommandStep('wrapped '+action+' ready')
        await window.bringToFront();await canvas.focus()
        const p=await label.evaluate(el=>({x:Number(el.getAttribute('x'))-8,y:Number(el.getAttribute('y'))+8})),b=await canvas.boundingBox();assert.ok(b)
        await window.mouse.move(b.x+p.x,b.y+p.y);await window.mouse.down();await window.mouse.move(b.x+p.x+20,b.y+p.y-15,{steps:5})
        await waitCommandStep('wrapped '+action+' held')
        if(action==='cancel')await window.keyboard.press('Escape')
        await window.mouse.up();writeFileSync(join(workspace,'wrapped-'+action+'-complete'),'ok')
      }
    }
  }
  // Focus emulation is on the workbench. The nested document can report
  // hasFocus() false until the first key even with the canvas active.
  const waitForCanvasInput=async canvas=>{
    const deadline=Date.now()+5000
    const webview=window.locator('iframe.webview')
    while(!await webview.evaluate(el=>el.ownerDocument.hasFocus()&&el.ownerDocument.activeElement===el)||
      !await canvas.evaluate(el=>el.ownerDocument.activeElement===el)){
      if(Date.now()>deadline)throw Error('Expected the workbench and webview to target Canvas before input')
      await new Promise(resolve=>setTimeout(resolve,30))
    }
  }
  const verifyGlobalHiddenPointReveal=async preview=>{
    const label=name=>preview.locator('[data-element-identity]').filter({hasText:new RegExp('^'+name+'$')})
    const arrows=preview.locator('[data-canvas-direction-arrow]')
    const displayCanvas=preview.locator('canvas:not([data-immutable-geometry-reveal])')
    await waitCommandStep('display explicit defaults')
    for(const [id,state] of [['toggleCanvasPoints','false'],['toggleCanvasPointNames','false'],['toggleCanvasGeometryNames','true'],['toggleCanvasDirectionArrows','true']])await preview.locator(`[data-command-id="${id}"][aria-pressed="${state}"]`).waitFor()
    assert.equal(await label('loner').count(),0)
    await label('edgeLine').waitFor()
    await arrows.first().waitFor()
    writeFileSync(join(workspace,'display-defaults-verified'),'ok')
    await waitCommandStep('hidden point revealed')
    await preview.locator('[data-command-id="toggleCanvasPoints"][aria-pressed="false"]').waitFor()
    const overlay=preview.locator('canvas[data-immutable-geometry-reveal]')
    await overlay.waitFor({state:'visible'})
    await preview.locator('text[data-immutable-geometry-reveal-name]').getByText('loner',{exact:true}).waitFor()
    assert.equal(await overlay.evaluate(el=>getComputedStyle(el).pointerEvents),'none')
    const alphaCount=await overlay.evaluate(el=>{
      const dpr=el.width/el.clientWidth,radius=Math.ceil(7*dpr),ctx=el.getContext('2d')
      return Array.from(ctx.getImageData(Math.round(el.width/2)-radius,Math.round(el.height/2)-radius,radius*2+1,radius*2+1).data)
        .filter((value,index)=>index%4===3&&value>32).length
    })
    assert.ok(alphaCount>12,'real temporary point marker painted on read-only overlay')
    await displayCanvas.focus()
    assert.equal(await displayCanvas.evaluate(el=>document.activeElement===el),true)
    await window.keyboard.press('Escape')
    await overlay.waitFor({state:'detached'})
    await preview.locator('[data-command-id="toggleCanvasPoints"][aria-pressed="false"]').waitFor()
    writeFileSync(join(workspace,'hidden-point-reveal-cleared'),'ok')
    await waitCommandStep('hidden point revealed again for display change')
    await overlay.waitFor({state:'visible'})
    await preview.locator('[data-command-id="toggleCanvasPointNames"]').click()
    await overlay.waitFor({state:'detached'})
    await preview.locator('[data-command-id="toggleCanvasPointNames"][aria-pressed="true"]').waitFor()
    await preview.locator('[data-command-id="toggleCanvasPointNames"]').click()
    await preview.locator('[data-command-id="toggleCanvasPointNames"][aria-pressed="false"]').waitFor()
    writeFileSync(join(workspace,'hidden-point-display-change-cleared'),'ok')
  }
  if(testScenario==='selectiveMultifile'){
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame')
    const canvas=frame.locator('canvas:not([data-immutable-geometry-reveal])')
    const click=async(step,name,pick=false)=>{
      await waitCommandStep(step)
      const row=readFileSync(log,'utf8').trim().split('\n').map(JSON.parse).find(row=>row.step===step)
      await canvas.click({position:{x:row.x,y:row.y}})
      const menu=frame.locator(pick?'.reference-pick-candidate-menu':'.canvas-overlap-candidate-menu--ordinary')
      if(await menu.waitFor({state:'visible',timeout:1500}).then(()=>true,()=>false))await menu.getByText(name,{exact:true}).first().click()
    }
    const canvasKey=async(step,key)=>{
      await waitCommandStep(step);await waitForCanvasInput(canvas);await window.keyboard.press(key)
    }
    const sourceKey=async(step,key)=>{
      await waitCommandStep(step)
      await window.locator('.monaco-editor.focused .view-lines').first().waitFor({state:'visible',timeout:5000})
      await window.waitForFunction(()=>document.hasFocus()&&!!document.activeElement?.closest('.monaco-editor.focused'),{},{timeout:5000})
      await window.keyboard.press(key)
    }
    const copy=process.platform==='darwin'?'Meta+c':'Control+c'
    // Each explicit entry is its own readiness witness; do not spend the
    // first mouse stage's timeout on eight preceding cold publications.
    for(const mode of ['ordinary','private'])for(const file of ['Face.ts','BodyFront.ts','Hand.ts','Assembly.ts'])await waitCommandStep('multifile '+mode+' '+file)
    await click('multifile select left','left.joint')
    await canvasKey('multifile copy left',copy)
    await click('multifile select right','right.joint')
    await canvasKey('multifile copy right',copy)
    await canvasKey('multifile definition right','F12')
    await sourceKey('multifile reveal right',process.platform==='darwin'?'Control+Shift+c':'Control+Shift+Alt+c')
    await sourceKey('multifile pick','Alt+Enter')
    await click('multifile pick left','left.joint',true)
    await canvasKey('multifile pick confirm','Enter')
  }
  if(['namedReference','namedPublicReference'].includes(testScenario)){
    const publicCase=testScenario==='namedPublicReference',step=name=>(publicCase?'Named public reference ':'Named reference ')+name
    const chosen=publicCase?'second.cutting.side':'cutting.side',twin=publicCase?'first.cutting.side':'other.side'
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame')
    const canvas=frame.locator('canvas:not([data-immutable-geometry-reveal])')
    const canvasKey=async(step,key)=>{
      await waitCommandStep(step);await waitForCanvasInput(canvas);await window.keyboard.press(key)
    }
    const sourceKey=async(step,key)=>{
      await waitCommandStep(step)
      await window.locator('.monaco-editor.focused .view-lines').first().waitFor({state:'visible',timeout:5000})
      await window.waitForFunction(()=>document.hasFocus()&&!!document.activeElement?.closest('.monaco-editor.focused'),{},{timeout:5000})
      await window.keyboard.press(key)
    }
    const click=async(step)=>{
      await waitCommandStep(step)
      const row=readFileSync(log,'utf8').trim().split('\n').map(JSON.parse).find(row=>row.step===step)
      await canvas.click({position:{x:row.x,y:row.y}})
    }
    await click(step('body overlap'))
    const overlap=frame.locator('.canvas-overlap-candidate-menu--ordinary')
    await overlap.getByText(chosen,{exact:true}).waitFor({state:'visible'})
    await overlap.getByText(twin,{exact:true}).waitFor({state:'visible'})
    await overlap.getByText(chosen,{exact:true}).click()
    await canvasKey(step('Copy'),process.platform==='darwin'?'Meta+c':'Control+c')
    await canvasKey(step('Canvas F12'),'F12')
    await sourceKey(step(publicCase?'qualified read Reveal':'exact key Reveal'),process.platform==='darwin'?'Control+Shift+c':'Control+Shift+Alt+c')
    await sourceKey(step('Pick'),'Alt+Enter')
    await click(step('endpoint overlap'))
    const picker=frame.locator('.reference-pick-candidate-menu')
    await picker.getByText(chosen+'.end',{exact:true}).waitFor({state:'visible'})
    await picker.getByText(twin+'.end',{exact:true}).waitFor({state:'visible'})
    await picker.getByText(chosen+'.end',{exact:true}).click()
    await canvasKey(step('confirm'),'Enter')
  }
  if(testScenario==='geometryAnnotations'){
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame')
    const canvas=frame.locator('canvas:not([data-immutable-geometry-reveal])')
    const click=async(step,name,pick=false,hidden=false)=>{
      await waitCommandStep(step)
      const row=readFileSync(log,'utf8').trim().split('\n').map(JSON.parse).find(row=>row.step===step)
      await canvas.click({position:{x:row.x,y:row.y}})
      if(pick){
        // Only right.EndMark is accessible here. The actual native host
        // witnesses its directly staged expression, not an artificial menu.
        await waitCommandStep('annotation pick confirm')
        assert.equal(await frame.locator('.reference-pick-candidate-menu').count(),0)
        return
      }
      const menu=frame.locator('.canvas-overlap-candidate-menu--ordinary')
      await menu.waitFor({state:'visible'})
      if(hidden){
        const labels=await menu.locator('button').allTextContents()
        console.log('Actual annotation overlap candidates',JSON.stringify({step,labels}))
        assert.equal(await menu.getByText(/^left\.MarksDrawing\./).count(),0,'hidden marker bodies are absent from actual candidate menu')
        assert.equal(await menu.getByText('left.Base',{exact:true}).count(),1,'the left default-layer baseline remains a valid visible candidate')
      }
      await menu.getByText(name,{exact:true}).first().click()
    }
    const canvasKey=async(step,key)=>{
      await waitCommandStep(step);await waitForCanvasInput(canvas);await window.keyboard.press(key)
    }
    const sourceKey=async(step,key)=>{
      await waitCommandStep(step)
      await window.locator('.monaco-editor.focused .view-lines').first().waitFor({state:'visible',timeout:5000})
      await window.waitForFunction(()=>document.hasFocus()&&!!document.activeElement?.closest('.monaco-editor.focused'),{},{timeout:5000})
      await window.keyboard.press(key)
    }
    const copy=process.platform==='darwin'?'Meta+c':'Control+c'
    await click('annotation select left','left.MarksDrawing.StartMark')
    await canvasKey('annotation copy left',copy)
    await waitCommandStep('annotation hide left')
    const panel=frame.locator('.canvas-layer-panel'),group=panel.getByRole('checkbox',{name:'Show all layers named Markers'})
    await panel.getByRole('button',{name:'Individual layers for Markers'}).click()
    const left=panel.getByRole('checkbox',{name:'Show layer left.Markers'}),right=panel.getByRole('checkbox',{name:'Show layer right.Markers'})
    await left.click()
    assert.equal(await left.isChecked(),false);assert.equal(await right.isChecked(),true);assert.equal(await group.evaluate(el=>el.indeterminate),true)
    writeFileSync(join(workspace,'annotation-left-hidden'),'ok')
    await click('annotation select right','right.MarksDrawing.StartMark',false,true)
    await canvasKey('annotation copy right',copy)
    await canvasKey('annotation definition right','F12')
    await sourceKey('annotation reveal right',process.platform==='darwin'?'Control+Shift+c':'Control+Shift+Alt+c')
    await sourceKey('annotation pick','Alt+Enter')
    await click('annotation pick right end','right.EndMark',true,true)
    await canvasKey('annotation pick confirm','Enter')
  }
  if(testScenario==='selectiveMotion'){
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame')
    const canvas=frame.locator('canvas:not([data-immutable-geometry-reveal])')
    const rings=frame.locator('[data-draggable-point]')
    if(process.env.NUI_TS_MOTION_PAINT==='1'){
      const marker=name=>writeFileSync(join(workspace,'continuity-'+name),'ok')
      await waitCommandStep('continuity hidden start')
      const hidden=readFileSync(log,'utf8').trim().split('\n').map(line=>JSON.parse(line)).find(row=>row.step==='continuity hidden start')
      const hiddenBox=await canvas.boundingBox();assert.ok(hiddenBox)
      await canvas.focus();await window.mouse.move(hiddenBox.x+hidden.x,hiddenBox.y+hidden.y);await window.mouse.down();await window.mouse.move(hiddenBox.x+hidden.x+10,hiddenBox.y+hidden.y-10);await window.mouse.up()
      await canvas.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));marker('hidden-done')
      await waitCommandStep('continuity hidden PASS')
      for(const name of ['release','escape','viewport','away','revision','natural','noop','positive']){
        await waitCommandStep('continuity '+name+' start')
        const at=readFileSync(log,'utf8').trim().split('\n').map(line=>JSON.parse(line)).find(row=>row.step==='continuity '+name+' start')
        await window.bringToFront();await canvas.focus();await waitForCanvasInput(canvas)
        const box=await canvas.boundingBox();assert.ok(box)
        await canvas.evaluate(el=>{globalThis.__paintPointer=undefined;el.addEventListener('pointerdown',e=>{globalThis.__paintPointer=e.pointerId},{once:true})})
        await window.mouse.move(box.x+at.x,box.y+at.y);await window.mouse.down()
        const pointer=await canvas.evaluate(el=>globalThis.__paintPointer)
        assert.ok(await canvas.evaluate((el,id)=>el.hasPointerCapture(id),pointer),'actual primary pointer capture')
        const file=join(workspace,'continuity-'+name+'-input');writeFileSync(file+'.pending',JSON.stringify({sent:Date.now()}));renameSync(file+'.pending',file)
        await window.mouse.move(box.x+at.x+10,box.y+at.y-10)
        if(name==='natural'){
          await waitCommandStep('continuity natural qualified')
          assert.ok(await canvas.evaluate((el,id)=>el.hasPointerCapture(id),pointer),'natural qualification preserved capture')
          await window.mouse.up();marker('natural-released');await waitCommandStep('continuity natural PASS');continue
        }
        await waitCommandStep('continuity '+name+' held')
        assert.ok(await canvas.evaluate((el,id)=>el.hasPointerCapture(id),pointer),'same capture through actual fresh Worker delay')
        if(name==='release'){await window.mouse.up();assert.equal(await canvas.evaluate((el,id)=>el.hasPointerCapture(id),pointer),false);marker(name+'-pending')}
        else if(name==='escape'){await window.keyboard.press('Escape');await window.mouse.up();assert.equal(await canvas.evaluate((el,id)=>el.hasPointerCapture(id),pointer),false);marker(name+'-pending')}
        else if(name==='viewport'){await window.mouse.wheel(0,100);await canvas.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));assert.equal(await canvas.evaluate((el,id)=>el.hasPointerCapture(id),pointer),false);await window.mouse.up();marker(name+'-pending')}
        else if(name==='away'||name==='revision'){
          marker(name+'-pending');await waitCommandStep('continuity '+name+' returned')
          assert.equal(await canvas.evaluate((el,id)=>el.hasPointerCapture(id),pointer),false,'actual capture retired before restored focus or identical source')
          await window.mouse.up();marker(name+'-released')
        }
        else{
          const latest={x:at.x+20,y:at.y-22}
          await window.mouse.move(box.x+latest.x,box.y+latest.y)
          marker(name+'-pending')
          await waitCommandStep('continuity '+name+' qualified')
          assert.ok(await canvas.evaluate((el,id)=>el.hasPointerCapture(id),pointer),'same actual capture after qualification')
          const row=readFileSync(log,'utf8').trim().split('\n').map(line=>JSON.parse(line)).find(row=>row.step==='continuity '+name+' qualified')
          assert.equal(row.pointerId,pointer)
          if(name==='noop'){await window.mouse.up();marker(name+'-released')}
          else{
            await window.mouse.move(box.x+latest.x+12,box.y+latest.y-16)
            await waitCommandStep('continuity positive live')
            await window.mouse.up()
          }
        }
        await waitCommandStep('continuity '+name+' PASS')
      }
      const panel=frame.locator('.canvas-layer-panel')
      await waitCommandStep('continuity layer definition')
      await panel.locator('.canvas-layer-named-header').getByText('cut',{exact:true}).click({button:'right'})
      await frame.getByRole('menuitem',{name:'Go to Layer Definition'}).click()
      await waitCommandStep('continuity layer assignment')
      const disclosure=panel.getByRole('button',{name:'Individual layers for cut'})
      if(await disclosure.getAttribute('aria-expanded')!=='true')await disclosure.click()
      await panel.locator('.canvas-layer-details:visible').getByText('cut',{exact:true}).click({button:'right'})
      await frame.getByRole('menuitem',{name:'Go to Layer Assignment'}).click()
    }else{
    const styled=process.env.NUI_TS_MOTION_STYLED==='1'
    const marker=name=>writeFileSync(join(workspace,'styled-motion-'+name),'ok')
    const waitPaint=()=>canvas.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
    if(styled){
      await waitCommandStep('styled motion hide point layer')
      await rings.first().waitFor({state:'visible',timeout:7000})
      assert.deepEqual((await rings.evaluateAll(els=>els.map(el=>el.getAttribute('data-draggable-point')))).sort(),[JSON.stringify(['base']),JSON.stringify(['tip'])],'authored hidden point has no draggable ring')
      const points=frame.locator('.canvas-layer-panel').getByRole('checkbox',{name:'Show all layers named points'})
      await points.waitFor();await points.click();await waitPaint();assert.equal(await points.isChecked(),false)
      assert.equal(await rings.count(),0)
      const hit=readFileSync(log,'utf8').trim().split('\n').map(line=>JSON.parse(line)).find(row=>row.step==='styled motion hide point layer')
      const box=await canvas.boundingBox();assert.ok(box)
      await canvas.focus();await window.mouse.move(box.x+hit.x,box.y+hit.y);await window.mouse.down();await window.mouse.move(box.x+hit.x+10,box.y+hit.y-12);await window.mouse.up()
      await waitPaint();marker('hidden')
      await waitCommandStep('styled motion hidden refused')
      await points.click();await waitPaint();assert.equal(await points.isChecked(),true)
      const baseRing=frame.locator("[data-draggable-point='[\"base\"]']")
      await baseRing.waitFor({state:'visible',timeout:7000})
      const ringBox=await baseRing.boundingBox(),canvasBox=await canvas.boundingBox();assert.ok(ringBox&&canvasBox)
      const file=join(workspace,'styled-motion-shown');writeFileSync(file+'.pending',JSON.stringify({x:ringBox.x+ringBox.width/2-canvasBox.x,y:ringBox.y+ringBox.height/2-canvasBox.y}));renameSync(file+'.pending',file)
    }
    await waitCommandStep('selective motion rings')
    await rings.first().waitFor({state:'visible',timeout:7000})
    const names=await rings.evaluateAll(els=>els.map(el=>el.getAttribute('data-draggable-point')))
    assert.deepEqual(names.sort(),[JSON.stringify(['base']),JSON.stringify(['tip'])])
    writeFileSync(join(workspace,'selective-motion-rings'),'ok')
    // Atomically publish timestamp files to the real Extension Host reader.
    // The file may otherwise exist before the synchronous write has finished.
    const timestamp=file=>{writeFileSync(file+'.pending',JSON.stringify({sent:Date.now()}));renameSync(file+'.pending',file)}
    const drag=async(name,cancel,benchmark=true)=>{
      await waitCommandStep(name)
      const row=readFileSync(log,'utf8').trim().split('\n').map(line=>JSON.parse(line)).find(row=>row.step===name)
      await window.bringToFront();await canvas.focus();await waitForCanvasInput(canvas)
      const box=await canvas.boundingBox();assert.ok(box)
      if(process.env.NUI_TS_MOTION_VECTOR==='1')await canvas.evaluate(el=>{
        const target=el.ownerDocument,record=[],control=new AbortController()
        globalThis.__nuiSelectivePointerControl?.abort();globalThis.__nuiSelectivePointerControl=control
        globalThis.__nuiSelectivePointer=record
        for(const type of ['pointerdown','pointermove','pointerup','gotpointercapture','lostpointercapture','pointercancel','keydown','keyup','blur'])target.addEventListener(type,event=>{
          if(globalThis.__nuiSelectivePointer===record)record.push({type,target:event.target?.tagName,x:event.clientX,y:event.clientY,shift:event.shiftKey,buttons:event.buttons,key:event.key})
        },{capture:true,signal:control.signal})
      })
      await window.mouse.move(box.x+row.x,box.y+row.y)
      const vector=process.env.NUI_TS_MOTION_VECTOR==='1',shift=vector&&name!=='selective motion commit'&&name!=='selective vector no-op',dx=shift?6:vector?12:24
      if(shift)await window.keyboard.down('Shift')
      timestamp(join(workspace,name.replaceAll(' ','-')+'-start'))
      await window.mouse.down()
      try{
        await window.mouse.move(box.x+row.x+dx,box.y+row.y-20,{steps:8})
        await waitCommandStep(name+' live')
        if(styled){
          assert.equal(await frame.locator('.canvas-layer-panel').getByRole('checkbox',{name:'Show all layers named points'}).isEnabled(),false,'current numeric pointer owns Layer controls')
          const row=readFileSync(log,'utf8').trim().split('\n').map(line=>JSON.parse(line)).find(row=>row.step===name+' live')
          const red=await canvas.evaluate((el,at)=>{
            const rect=el.getBoundingClientRect(),x=Math.round(at.x*el.width/rect.width),y=Math.round(at.y*el.height/rect.height)
            const bytes=el.getContext('2d').getImageData(x-3,y-3,7,7).data
            let count=0;for(let i=0;i<bytes.length;i+=4)if(bytes[i]>220&&bytes[i+1]<50&&bytes[i+2]<50)count++
            return count
          },row.paintPoint)
          assert.ok(red>0,'actual styled dependent red path is painted during held motion')
          marker(name.replaceAll(' ','-')+'-red')
        }
        if(vector&&name==='selective offset commit'){
          await window.keyboard.up('Shift')
          await waitCommandStep(name+' Shift released')
          await window.keyboard.down('Shift')
          await waitCommandStep(name+' Shift restored')
        }
        if(name==='selective vector no-op'){
          await window.mouse.move(box.x+row.x,box.y+row.y)
          await waitCommandStep(name+' returned')
        }
        if(benchmark)for(const dy of [24,28,32,36]){
          const file=join(workspace,name.replaceAll(' ','-')+'-sample-'+dy)
          timestamp(file)
          await window.mouse.move(box.x+row.x+dx,box.y+row.y-dy)
          await waitCommandStep(name+' sample '+dy)
        }
        if(cancel){if(shift)await window.keyboard.up('Shift');await window.keyboard.press('Escape')}
      }finally{
        if(process.env.NUI_TS_MOTION_VECTOR==='1')console.log('selective pointer events',name,JSON.stringify(await canvas.evaluate(()=>{globalThis.__nuiSelectivePointerControl?.abort();return globalThis.__nuiSelectivePointer}).catch(()=>[])))
        timestamp(join(workspace,name.replaceAll(' ','-')+'-release'));await window.mouse.up();if(shift)await window.keyboard.up('Shift')
      }
    }
    const switchTheme=process.env.NUI_TS_MOTION_SWITCH_THEME==='1'
    // Palette is the actual resolved Canvas CSS, not a guessed theme color.
    // Grid/paths can cross arbitrary pixels as the viewport and geometry move.
    // Require the resolved background to dominate the real bitmap in this
    // sparse fixture; never infer a theme switch from a changed single pixel.
    const palette=()=>canvas.evaluate(el=>{
      const css=getComputedStyle(el),background=css.getPropertyValue('--canvas-background').trim()
      const probe=el.ownerDocument.createElement('canvas');probe.width=probe.height=1
      const p=probe.getContext('2d');p.fillStyle=background;p.fillRect(0,0,1,1)
      const rgba=Array.from(p.getImageData(0,0,1,1).data)
      const data=el.getContext('2d').getImageData(0,0,el.width,el.height).data
      let equal=0;for(let i=0;i<data.length;i+=4)if(rgba.every((n,j)=>data[i+j]===n))equal++
      return {background,rgba,foreground:css.getPropertyValue('--canvas-foreground').trim(),coverage:equal/(data.length/4)}
    })
    const stablePalette=async(previous,restored)=>{
      const deadline=Date.now()+7000
      let result
      do{
        result=await palette()
        if(result.background&&result.foreground&&result.coverage>.5&&(!previous||result.background!==previous.background)&&(!restored||result.background===restored.background&&result.foreground===restored.foreground))return result
        await new Promise(r=>setTimeout(r,30))
      }while(Date.now()<deadline)
      assert.fail('Resolved Canvas palette and actual background paint not synchronized: '+JSON.stringify({result,previous,restored}))
    }
    let initialTheme,initialPalette
    if(switchTheme){
      await waitCommandStep('selective initial native theme')
      initialTheme=readFileSync(log,'utf8').trim().split('\n').map(line=>JSON.parse(line)).find(row=>row.step==='selective initial native theme').name
      initialPalette=await stablePalette()
      console.log('selective resolved initial theme',initialTheme,JSON.stringify(initialPalette))
    }
    const theme=async(name,kind,previous,restored)=>{
      if(!switchTheme)return previous
      await waitCommandStep('selective same-window '+name)
      const result=await stablePalette(previous,restored)
      console.log('selective resolved theme',name,JSON.stringify(result))
      writeFileSync(join(workspace,'selective-theme-'+kind),'ok')
      return result
    }
    await drag('selective motion commit',false)
    const light=await theme('Default Light+',1,initialPalette)
    await drag('selective offset commit',false)
    await theme(initialTheme,2,light,initialPalette)
    if(process.env.NUI_TS_MOTION_VECTOR==='1')await drag('selective vector no-op',false,false)
    await drag('selective motion cancel',true,switchTheme)
    await drag('selective motion stale',false,false)
  }
  }
  if(testScenario==='selectiveRead'){
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame')
    const canvas=frame.locator('canvas:not([data-immutable-geometry-reveal])')
    const mouse=async step=>{
      await waitCommandStep(step)
      const entry=readFileSync(log,'utf8').trim().split('\n').map(line=>JSON.parse(line)).find(row=>row.step===step)
      await canvas.click({position:{x:entry.x,y:entry.y}})
    }
    const sourceKey=async(step,key)=>{
      await waitCommandStep(step)
      await window.locator('.monaco-editor.focused .view-lines').first().waitFor({state:'visible',timeout:5000})
      await window.waitForFunction(()=>document.hasFocus()&&!!document.activeElement?.closest('.monaco-editor.focused'),{},{timeout:5000})
      await window.keyboard.press(key)
    }
    if(process.env.NUI_TS_SELECTIVE_DRAFT==='1'){
      const pick=async(prefix)=>{
        await sourceKey(prefix+' pick','Alt+Enter')
        await mouse(prefix+' target')
        const menu=frame.locator('.reference-pick-candidate-menu')
        if(await menu.waitFor({state:'visible',timeout:1500}).then(()=>true,()=>false))await menu.getByText('origin',{exact:true}).first().click()
        await waitCommandStep(prefix+' confirm')
        await waitForCanvasInput(canvas)
        await window.keyboard.press('Enter')
      }
      await sourceKey('private draft delete','Backspace')
      await pick('private draft')
      await sourceKey('private draft cancel delete','Backspace')
      await sourceKey('private draft cancel pick','Alt+Enter')
      await waitCommandStep('private draft cancel escape')
      await waitForCanvasInput(canvas)
      await window.keyboard.press('Escape')
      await sourceKey('private draft stale delete','Backspace')
      await pick('private draft stale')
      await sourceKey('private draft multicaret delete','Backspace')
      await pick('private draft multicaret')
      await sourceKey('private draft initial multicaret delete','Backspace')
      await sourceKey('private draft initial multicaret pick','Alt+Enter')
    }else if(process.env.NUI_TS_SELECTIVE_COPY==='1'){
      const select=async(step,name)=>{
        await mouse(step)
        const overlap=frame.locator('.canvas-overlap-candidate-menu--ordinary')
        if(await overlap.waitFor({state:'visible',timeout:1500}).then(()=>true,()=>false))
          await overlap.getByText(name,{exact:true}).first().click()
      }
      const copy=async step=>{
        await waitCommandStep(step)
        await waitForCanvasInput(canvas)
        await window.keyboard.press(process.platform==='darwin'?'Meta+c':'Control+c')
      }
      await select('private copy initial origin','origin')
      await copy('private copy initial keyboard')
      await copy('private copy held keyboard')
      await select('private copy cancel selection','tip')
      await select('private copy reselected origin','origin')
      await copy('private copy stale keyboard')
    }else if(process.env.NUI_TS_SELECTIVE_COMPLEX==='presentation'){
      const panel=frame.locator('.canvas-layer-panel'),group=panel.getByRole('checkbox',{name:'Show all layers named cut'})
      const marker=name=>writeFileSync(join(workspace,'joint-'+name),'ok')
      const waitPaint=()=>canvas.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
      const pixel=()=>canvas.evaluate(el=>Array.from(el.getContext('2d').getImageData(1,1,1,1).data))
      await mouse('joint visible line')
      await waitCommandStep('joint layer controls')
      await panel.waitFor({state:'visible'});await group.waitFor()
      const before=await pixel()
      await group.click();await waitPaint();assert.equal(await group.isChecked(),false)
      marker('hidden')
      await mouse('joint hidden line')
      await waitCommandStep('joint hidden hit refused')
      await waitForCanvasInput(canvas);await window.keyboard.press(process.platform==='darwin'?'Meta+c':'Control+c')
      await waitPaint();marker('hidden-copy')
      await waitCommandStep('joint hidden copy refused')
      await group.click();await waitPaint();assert.equal(await group.isChecked(),true)
      await panel.getByRole('button',{name:'Individual layers for cut'}).click()
      const left=panel.getByRole('checkbox',{name:'Show layer left.cut'}),right=panel.getByRole('checkbox',{name:'Show layer right.cut'})
      await left.click();await waitPaint();assert.equal(await left.isChecked(),false);assert.equal(await right.isChecked(),true);assert.equal(await group.evaluate(el=>el.indeterminate),true)
      await panel.getByText('left.cut',{exact:true}).click({button:'right'})
      await frame.getByRole('menuitem',{name:'Restore Source visibility for left.cut'}).click()
      await waitPaint();assert.equal(await left.isChecked(),true)
      marker('reset')
      await waitCommandStep('joint theme changed')
      const deadline=Date.now()+7000
      let after
      do{after=await pixel();if(JSON.stringify(after)!==JSON.stringify(before))break;await new Promise(r=>setTimeout(r,30))}while(Date.now()<deadline)
      assert.notDeepEqual(after,before,'same webview actually repainted in other theme')
      marker('theme')
      await waitCommandStep('joint layer definition')
      await panel.getByText('right.cut',{exact:true}).click({button:'right'})
      await frame.getByRole('menuitem',{name:'Go to Layer Definition'}).click()
      await waitCommandStep('joint layer assignment')
      await panel.getByText('right.cut',{exact:true}).click({button:'right'})
      await frame.getByRole('menuitem',{name:'Go to Layer Assignment'}).click()
      await mouse('joint copy line')
      await waitCommandStep('joint copy')
      await waitForCanvasInput(canvas)
      await window.keyboard.press(process.platform==='darwin'?'Meta+c':'Control+c')
      const copy=window.locator('.quick-input-widget:visible').getByText('left.edge',{exact:true})
      if(await copy.waitFor({state:'visible',timeout:1500}).then(()=>true,()=>false))await copy.first().click()
      await waitCommandStep('joint definition')
      await window.keyboard.press('F12')
      await sourceKey('joint reveal hidden',process.platform==='darwin'?'Control+Shift+c':'Control+Shift+Alt+c')
      await waitCommandStep('joint hidden reveal')
      assert.ok(await frame.locator('canvas[data-immutable-geometry-reveal]').count())
      marker('reveal')
      await sourceKey('joint pick','Alt+Enter')
      await mouse('joint hidden pick target')
      await waitCommandStep('joint hidden pick refused')
      await mouse('joint visible pick target')
      const menu=frame.locator('.reference-pick-candidate-menu')
      if(await menu.waitFor({state:'visible',timeout:1200}).then(()=>true,()=>false))await menu.getByText('right.outline.top.end',{exact:true}).first().click()
      await waitCommandStep('joint confirm')
      await waitForCanvasInput(canvas);await window.keyboard.press('Enter')
      await sourceKey('joint stale pick','Alt+Enter')
      await mouse('joint stale target')
      if(await menu.waitFor({state:'visible',timeout:1200}).then(()=>true,()=>false))await menu.getByText('target',{exact:true}).first().click()
      await waitCommandStep('joint stale confirm')
      await waitForCanvasInput(canvas);await window.keyboard.press('Enter')
      await waitCommandStep('joint paint-only ready')
      const row=readFileSync(log,'utf8').split('\n').filter(Boolean).map(line=>JSON.parse(line)).find(o=>o.step==='joint paint-only ready')
      const point={x:row.size.width/2+row.viewport.panX+10*row.viewport.zoom,y:row.size.height/2+row.viewport.panY-20*row.viewport.zoom+8}
      await waitPaint()
      const rgba=await canvas.evaluate((el,p)=>{const scale=el.width/el.clientWidth;return Array.from(el.getContext('2d').getImageData(Math.round(p.x*scale),Math.round(p.y*scale),1,1).data)},point)
      assert.ok(rgba.slice(0,3).every((v,i)=>Math.abs(v-[204,51,17][i])<=4),JSON.stringify({point,rgba}),'actual current thick Style stroke painted without native work')
      marker('paint-pixel')
      await mouse('joint paint-only copy line')
      await waitCommandStep('joint paint-only first Copy')
      await waitForCanvasInput(canvas);await window.keyboard.press(process.platform==='darwin'?'Meta+c':'Control+c')
      const choice=window.locator('.quick-input-widget:visible').getByText('right.edge',{exact:true})
      if(await choice.waitFor({state:'visible',timeout:2500}).then(()=>true,()=>false))await choice.first().click()
      await mouse('joint paint first definition line')
      await waitCommandStep('joint paint first definition')
      await waitForCanvasInput(canvas);await window.keyboard.press('F12')
      await sourceKey('joint paint first reveal',process.platform==='darwin'?'Control+Shift+c':'Control+Shift+Alt+c')
      await sourceKey('joint paint first inspection',process.platform==='darwin'?'Control+Shift+V':'Control+Shift+Alt+V')
      await window.locator('.quick-input-widget:visible').getByText('40 mm',{exact:true}).first().click({timeout:10000})
      await sourceKey('joint paint first Pick','Alt+Enter')
      await mouse('joint paint first Pick target')
      if(await menu.waitFor({state:'visible',timeout:1200}).then(()=>true,()=>false))await menu.getByText('target',{exact:true}).first().click()
      await waitCommandStep('joint paint first Pick confirm')
      await waitForCanvasInput(canvas);await window.keyboard.press('Enter')
      await sourceKey('joint paint cancel away start',process.platform==='darwin'?'Control+Shift+c':'Control+Shift+Alt+c')
      await sourceKey('joint paint cancel Escape start','Alt+Enter')
      await sourceKey('joint paint cancel Escape key','Escape')
      await sourceKey('joint paint cancel changed doc start','Alt+Enter')
      await sourceKey('joint paint terminal Worker start','Alt+Enter')
      await sourceKey('joint paint terminal compiler start','Alt+Enter')

    }else if(['aggregateTransform','aggregateMirror'].includes(process.env.NUI_TS_SELECTIVE_COMPLEX)){
      await mouse('selective aggregate member')
      await waitCommandStep('selective aggregate copy')
      await waitForCanvasInput(canvas)
      await window.keyboard.press(process.platform==='darwin'?'Meta+c':'Control+c')
      const input=window.locator('.quick-input-widget:visible').getByText('moved.alias',{exact:true})
      if(await input.waitFor({state:'visible',timeout:1500}).then(()=>true,()=>false))await input.first().click()
      await waitCommandStep('selective aggregate definition')
      await window.keyboard.press('F12')
      await sourceKey('selective aggregate reveal',process.platform==='darwin'?'Control+Shift+c':'Control+Shift+Alt+c')
      await sourceKey('selective aggregate pick','Alt+Enter')
      await mouse('selective aggregate target')
      const menu=frame.locator('.reference-pick-candidate-menu')
      if(await menu.waitFor({state:'visible',timeout:1000}).then(()=>true,()=>false))await menu.getByText('chosen',{exact:true}).first().click()
      await waitCommandStep('selective aggregate confirm')
      await waitForCanvasInput(canvas)
      await window.keyboard.press('Enter')
      await sourceKey('selective aggregate stale pick','Alt+Enter')
      await mouse('selective aggregate stale target')
      if(await menu.waitFor({state:'visible',timeout:1000}).then(()=>true,()=>false))await menu.getByText('first',{exact:true}).first().click()
      await waitCommandStep('selective aggregate stale confirm')
      await waitForCanvasInput(canvas)
      await window.keyboard.press('Enter')
    }else if(process.env.NUI_TS_SELECTIVE_COMPLEX==='splitCenter'){
      await sourceKey('selective pair center pick','Alt+Enter')
      await mouse('selective pair center target')
      const menu=frame.locator('.reference-pick-candidate-menu')
      if(await menu.waitFor({state:'visible',timeout:1500}).then(()=>true,()=>false))await menu.getByText('second.far.center',{exact:true}).first().click()
      await waitCommandStep('selective pair center confirm')
      await waitForCanvasInput(canvas)
      await window.keyboard.press('Enter')
    }else{
    await mouse('selective native line')
    await waitCommandStep('selective native copy')
    await waitForCanvasInput(canvas)
    await window.keyboard.press(process.platform==='darwin'?'Meta+c':'Control+c')
    if(['split','edge','corner'].includes(process.env.NUI_TS_SELECTIVE_COMPLEX)){
      const options=window.locator('.quick-input-widget:visible').getByText('line',{exact:true})
      if(await options.waitFor({state:'visible',timeout:2000}).then(()=>true,()=>false))await options.first().click()
    }
    await waitCommandStep('selective native definition')
    await window.keyboard.press('F12')
    await sourceKey('selective native inspection',process.platform==='darwin'?'Control+Shift+V':'Control+Shift+Alt+V')
    const picker=window.locator('.quick-input-widget:visible')
    await picker.getByText(process.env.NUI_TS_SELECTIVE_COMPLEX==='corner'?'35 mm':process.env.NUI_TS_SELECTIVE_COMPLEX==='split'?'20 mm':process.env.NUI_TS_SELECTIVE_COMPLEX==='center'?'0.5':process.env.NUI_TS_SELECTIVE_COMPLEX==='join'?'60 mm':process.env.NUI_TS_SELECTIVE_COMPLEX==='extract'||process.env.NUI_TS_SELECTIVE_COMPLEX==='extend'?'20 mm':process.env.NUI_TS_SELECTIVE_FEATURE==='1'?'0':process.env.NUI_TS_SELECTIVE_DERIVED==='1'||process.env.NUI_TS_SELECTIVE_STATION?'10 mm':process.env.NUI_TS_SELECTIVE_ARC==='1'?'20 mm':'40 mm',{exact:true}).first().click({timeout:8000})
    await sourceKey('selective native reveal',process.platform==='darwin'?'Control+Shift+c':'Control+Shift+Alt+c')
    await sourceKey('selective native pick','Alt+Enter')
    await mouse('selective native alt')
    await waitCommandStep('selective native confirm')
    await waitForCanvasInput(canvas)
    await window.keyboard.press('Enter')
    await sourceKey('selective stale pick','Alt+Enter')
    await mouse('selective stale tip')
    if(process.env.NUI_TS_SELECTIVE_SCALAR==='1'||process.env.NUI_TS_SELECTIVE_DERIVED==='1'){
      // The measurement or derived call accepts both the explicit tip and the coincident line
      // end; exercise the actual overlap menu rather than assuming one.
      const candidates=frame.locator('.reference-pick-candidate-menu')
      await candidates.getByText('tip',{exact:true}).click({timeout:5000})
    }
    await waitCommandStep('selective stale confirm')
    await waitForCanvasInput(canvas)
    await window.keyboard.press('Enter')
    }
  }
  if(testScenario==='pathPick'){
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame')
    const canvas=frame.locator('canvas:not([data-immutable-geometry-reveal])'),chrome=frame.locator('.canvas-mode-status.is-reference-pick-compact')
    const confirm=chrome.locator('.canvas-mode-status-primary-actions button').first()
    const shape=name=>frame.locator("[data-pick-id='"+JSON.stringify([name])+"']").first()
    const selected=chrome.locator('.canvas-mode-status-current-reference')
    const menu=frame.locator('.reference-pick-candidate-menu')
    const pressPick=async()=>{
      await window.keyboard.press('Alt+Enter')
      await chrome.waitFor({timeout:6000})
      assert.match(await chrome.textContent(),/pathDistance/)
      assert.equal(await confirm.isDisabled(),true)
      assert.equal(await frame.locator('[data-reference-pick-frame]').evaluate(el=>getComputedStyle(el).borderTopWidth),'4px')
    }
    await waitCommandStep('Native fresh Path shortcut',60000)
    await pressPick()
    const path=shape('other')
    await path.waitFor({timeout:6000})
    assert.equal(await path.getAttribute('stroke-width'),'2.5')
    const positions=await path.evaluate(el=>Array.from(el.points,({x,y})=>({x,y})))
    const last=positions.at(-1),prev=positions.at(-2)
    const diagonal={x:(prev.x+last.x)/2,y:(prev.y+last.y)/2}
    await canvas.hover({position:diagonal,timeout:4000})
    await frame.locator('polyline[stroke-dasharray="8 4"][data-pick-id]').waitFor({timeout:4000})
    await canvas.click({position:diagonal,timeout:4000})
    await selected.filter({hasText:'other'}).waitFor({timeout:4000})
    assert.equal(await path.getAttribute('stroke-width'),'5')
    assert.equal(await path.getAttribute('stroke'),'var(--canvas-selection)')
    assert.equal(await confirm.isEnabled(),true)
    await canvas.click({position:positions[0],timeout:4000})
    await menu.waitFor({timeout:4000})
    assert.equal(await window.locator('.quick-input-widget:visible').count(),0)
    const preview=frame.locator('[data-reference-pick-menu-preview]')
    const prior=await preview.first().getAttribute('data-reference-pick-menu-preview')
    await window.keyboard.press('ArrowDown')
    // A horizontal SVG stroke has a zero-height geometric bounding box.
    const changed=frame.locator("[data-reference-pick-menu-preview]:not([data-reference-pick-menu-preview='"+prior+"'])").first()
    await changed.waitFor({state:'attached',timeout:4000})
    assert.deepEqual(await changed.evaluate(el=>[el.getTotalLength()>0,getComputedStyle(el).strokeWidth,getComputedStyle(el).visibility]),[true,'4px','visible'])
    await window.keyboard.press('Escape')
    await menu.waitFor({state:'hidden',timeout:4000})
    assert.equal(await selected.textContent(),'other')
    const openLinePreview=async()=>{
      await canvas.click({position:positions[0],timeout:4000})
      await menu.locator('button > strong').filter({hasText:/^line$/}).hover({timeout:4000})
      await frame.locator("[data-reference-pick-menu-preview='"+JSON.stringify(['line'])+"']").first().waitFor({state:'attached',timeout:4000})
    }
    await openLinePreview()
    await canvas.click({position:{x:(positions[0].x+last.x)/2,y:last.y},timeout:4000})
    await menu.waitFor({state:'hidden',timeout:4000})
    assert.equal(await selected.textContent(),'other','dismissing a menu must not select the underlying line')
    await openLinePreview()
    await window.keyboard.down('Space')
    assert.equal(await selected.textContent(),'other')
    await window.keyboard.up('Space')
    await selected.filter({hasText:/^line$/}).waitFor({timeout:4000})
    await window.keyboard.press('Escape')
    await chrome.waitFor({state:'hidden',timeout:4000})
    await waitCommandStep('Native fresh Path retry')
    await pressPick()
    await canvas.click({position:positions[0],timeout:4000})
    await menu.locator('button > strong').filter({hasText:/^other$/}).click({timeout:4000})
    await selected.filter({hasText:'other'}).waitFor({timeout:4000})
    await openLinePreview()
    const box=await canvas.boundingBox()
    const x=box.x+positions[0].x,y=box.y+positions[0].y
    await window.keyboard.down('Space')
    await window.mouse.move(x,y)
    await window.mouse.down()
    await window.mouse.move(x+20,y+12,{steps:4})
    await window.mouse.up()
    await window.keyboard.up('Space')
    await menu.waitFor({state:'hidden',timeout:4000})
    assert.ok(await path.evaluate(el=>el.points[0].x)>positions[0].x+15,'Space drag pans the drawing')
    assert.equal(await selected.textContent(),'other','pan preserves the previous draft reference')
    await confirm.click({timeout:4000})
    await waitCommandStep('Native fresh Path returned to Source before Tab')
    await window.keyboard.press('Tab')
    await waitCommandStep('Native fresh Point shortcut')
    await pressPick()
    const point=shape('c')
    const position=await point.evaluate(el=>({x:el.cx.baseVal.value,y:el.cy.baseVal.value}))
    assert.equal(await point.getAttribute('r'),'6')
    await canvas.hover({position,timeout:4000})
    await frame.locator('circle[data-pick-id][r="8"]').waitFor({timeout:4000})
    await canvas.click({position,timeout:4000})
    await selected.filter({hasText:/^c$/}).waitFor({timeout:4000})
    assert.equal(await point.getAttribute('r'),'7')
    assert.equal(await point.getAttribute('fill'),'var(--canvas-selection)')
    await window.keyboard.press('Enter')
    await chrome.waitFor({state:'hidden',timeout:4000})
  }
  const uncoveredBlank=async canvas=>{
    // Select a real uncovered blank Canvas location outside all displayed
    // fixture points, rather than a fixed corner occupied by a ribbon.
    const blankCandidates=await canvas.evaluate(el=>{
      const box=el.getBoundingClientRect()
      const positions=[...el.parentElement.querySelectorAll('text[data-element-identity]')].map(label=>({x:Number(label.getAttribute('x'))-8,y:Number(label.getAttribute('y'))+8}))
      const xs=positions.map(p=>p.x),ys=positions.map(p=>p.y),candidates=[]
      for(const y of [box.height-12,box.height-28,box.height/2,28,12])for(const x of [12,28,box.width-28,box.width-12]){
        const outside=x<Math.min(...xs)-12||x>Math.max(...xs)+12||y<Math.min(...ys)-12||y>Math.max(...ys)+12
        if(outside&&document.elementFromPoint(box.left+x,box.top+y)===el)candidates.push({x,y})
      }
      return candidates
    })
    const screenBox=await canvas.boundingBox()
    assert.ok(screenBox)
    // The workbench can independently cover its webview with a toast. Pick
    // an actual hit in the outer document as well, without force-clicking.
    const blank=await window.evaluate(({screenBox,candidates})=>candidates.find(({x,y})=>{
      const hit=document.elementFromPoint(screenBox.x+x,screenBox.y+y)
      return hit?.matches('iframe.webview')
    }),{screenBox,candidates:blankCandidates})
    assert.ok(blank,'Fixture has no uncovered blank Canvas position')
    return blank
  }
  const activeBlurMode=process.env.NUI_TS_ACTIVATION_CASE
  if(testScenario==='numericActivation'&&activeBlurMode?.startsWith('active-')){
    assert.ok(['active-terminal','active-notification','active-control','active-terminal-early-up','active-terminal-revision','active-terminal-newer','active-terminal-space','active-terminal-context'].includes(activeBlurMode))
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame'),canvas=frame.locator('canvas')
    const trace=async phase=>{
      const owner=locator=>locator.evaluate(el=>({focused:el.ownerDocument.hasFocus(),active:el.ownerDocument.activeElement===el,activeTag:el.ownerDocument.activeElement?.tagName,activeClass:typeof el.ownerDocument.activeElement?.className==='string'?el.ownerDocument.activeElement.className:undefined,captured:typeof el.hasPointerCapture==='function'?el.hasPointerCapture(1):undefined,visible:el.ownerDocument.visibilityState,at:performance.timeOrigin+performance.now()}))
      const outer=await owner(window.locator('iframe.webview')),wrapper=await owner(window.frameLocator('iframe.webview').locator('iframe#active-frame')),inner=await owner(canvas)
      const row={phase,outer,wrapper,inner};writeFileSync(join(scratch,'active-local-blur-focus.ndjson'),JSON.stringify(row)+'\n',{flag:'a'});return row
    }
    await waitCommandStep('local blur seed focus')
    await canvas.click({position:await uncoveredBlank(canvas)})
    const initial=await trace('native seed blank click')
    assert.ok([initial.outer,initial.wrapper,initial.inner].every(owner=>owner.active&&owner.focused))
    writeFileSync(join(workspace,'local-blur-seed-focused'),'ok')
    await waitCommandStep('local blur target focus')
    if(activeBlurMode.startsWith('active-terminal'))await window.locator('.xterm-helper-textarea:focus').waitFor({state:'attached',timeout:5000})
    if(activeBlurMode!=='active-control')await window.waitForFunction(()=>document.activeElement?.tagName!=='IFRAME',{},{timeout:5000})
    const lost=await trace('actual same-group local focus')
    if(activeBlurMode!=='active-control')assert.ok(!lost.outer.active&&!lost.wrapper.focused&&!lost.inner.focused)
    writeFileSync(join(workspace,'local-blur-observed'),'ok')
    await waitCommandStep('local blur direct ready')
    const ready=readFileSync(log,'utf8').split('\n').filter(Boolean).map(JSON.parse).find(row=>row.step==='local blur direct ready')
    const box=await canvas.boundingBox(),size=await canvas.evaluate(el=>({width:el.clientWidth,height:el.clientHeight}))
    assert.ok(box)
    const x=size.width/2+ready.viewport.panX+ready.point.x*ready.viewport.zoom,y=size.height/2+ready.viewport.panY-ready.point.y*ready.viewport.zoom
    assert.ok(await canvas.evaluate((el,p)=>{const r=el.getBoundingClientRect();return el.ownerDocument.elementFromPoint(r.left+p.x,r.top+p.y)===el},{x,y}))
    const begin=async()=>{await window.mouse.move(box.x+x,box.y+y);await window.mouse.down({button:'left'});await window.mouse.move(box.x+x+ready.delta.x,box.y+y+ready.delta.y);await trace('actual native held return')}
    await begin()
    const controlled=activeBlurMode.startsWith('active-terminal-')
    if(controlled){
      await waitCommandStep('local blur owner held')
      if(activeBlurMode==='active-terminal-revision')await waitCommandStep('local blur owner retired')
      if(['active-terminal-space','active-terminal-context'].includes(activeBlurMode)){
        // Keep the original physical left pointer held until the exact
        // mode entry retires it AND the preserved old receipt is delivered.
        await canvas.evaluate(el=>{
          const trace=[]
          for(const type of ['keydown','keyup','contextmenu'])el.addEventListener(type,event=>trace.push({type,trusted:event.isTrusted,key:event.key,button:event.button,buttons:event.buttons}),{capture:true})
          el.__nuiActivationModeEvents=trace
        })
        if(activeBlurMode==='active-terminal-space')await window.keyboard.press('Space')
        else {await window.mouse.down({button:'right'});await window.mouse.up({button:'right'})}
        const events=await canvas.evaluate(el=>el.__nuiActivationModeEvents)
        writeFileSync(join(scratch,'activation-mode-entry.json'),JSON.stringify(events))
        if(activeBlurMode==='active-terminal-space')assert.ok(events.some(e=>e.type==='keydown'&&e.trusted&&e.key===' ')&&events.some(e=>e.type==='keyup'&&e.trusted&&e.key===' '))
        else assert.ok(events.some(e=>e.type==='contextmenu'&&e.trusted&&e.button===2),'actual native context menu while left remains held')
        writeFileSync(join(workspace,'local-blur-mode-entered'),'ok')
        await waitCommandStep('local blur mode receipt ignored')
      }
      await window.mouse.up({button:'left'})
      await trace('actual released predecessor')
      writeFileSync(join(workspace,'local-blur-released'),'ok')
      if(activeBlurMode==='active-terminal-early-up'){
        await waitCommandStep('local blur owner retired')
        // One passive read after exact Host sends its preserved old reply.
        await trace('late old owner reply after physical up')
        writeFileSync(join(workspace,'local-blur-receipt-observed'),'ok')
      }else if(['active-terminal-newer','active-terminal-space','active-terminal-context'].includes(activeBlurMode)){
        if(activeBlurMode==='active-terminal-context'){
          // Same supported workbench menu profile as the other real native
          // context-menu tests. Avoid hanging the isolated macOS native popup
          // after the functional Extension Host already exits successfully.
          const menu=window.locator('.monaco-menu:visible').first()
          const visible=await menu.isVisible()
          await window.keyboard.press('Escape')
          if(visible)await menu.waitFor({state:'hidden',timeout:5000})
          writeFileSync(join(scratch,'activation-context-dismissed.json'),JSON.stringify({visible,dismissed:!await menu.isVisible()}))
        }
        await waitCommandStep('local blur newer ready')
        await begin()
      }
    }
    if(!controlled||['active-terminal-newer','active-terminal-space','active-terminal-context'].includes(activeBlurMode)){
      await waitCommandStep('local blur first move')
      await window.mouse.up({button:'left'})
      await trace('actual released current')
      writeFileSync(join(workspace,'local-blur-final-released'),'ok')
    }
  }
  if(testScenario==='numericActivation'&&!activeBlurMode?.startsWith('active-')){
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame'),canvas=frame.locator('canvas')
    const readStep=name=>readFileSync(log,'utf8').split('\n').filter(Boolean).map(line=>JSON.parse(line)).find(row=>row.step===name)
    const assertSource=()=>window.waitForFunction(()=>document.hasFocus()&&!!document.activeElement?.closest('.monaco-editor'),{},{timeout:5000})
    const focusChain=async()=>{assert.ok(await frame.locator('canvas').evaluate(el=>el.ownerDocument.hasFocus()&&el.ownerDocument.activeElement===el))}
    const passiveFocus=async(label,phase)=>{
      const observe=locator=>locator.evaluate(el=>({focused:el.ownerDocument.hasFocus(),active:el.ownerDocument.activeElement===el,activeTag:el.ownerDocument.activeElement?.tagName,visibility:el.ownerDocument.visibilityState,captured:typeof el.hasPointerCapture==='function'?el.hasPointerCapture(1):undefined,at:performance.timeOrigin+performance.now()}))
      const outer=await observe(window.locator('iframe.webview')),wrapper=await observe(window.frameLocator('iframe.webview').locator('iframe#active-frame')),inner=await observe(canvas)
      writeFileSync(join(scratch,'activation-focus.ndjson'),JSON.stringify({label,phase,outer,wrapper,inner})+'\n',{flag:'a'})
    }
    const cases={
      normal:['seed','direct','blank-control','held-positive','held-early-up'],
      'native-repeat':['seed','held-early-up','held-blur'],
      'fresh-blur':['seed','held-blur'],
      'fresh-revision':['seed','held-revision','successor']
    },mode=process.env.NUI_TS_ACTIVATION_CASE??'normal'
    assert.ok(cases[mode],'known fixed activation diagnostic case')
    for(const kind of cases[mode]){
      const label='TS activation '+kind
      await waitCommandStep(label+' ready')
      const stage=readStep(label+' ready')
      if(kind==='seed'){await window.bringToFront();await canvas.focus();await focusChain()}
      else await assertSource()
      const box=await canvas.boundingBox();assert.ok(box)
      if(kind==='blank-control'){
        const points=await canvas.evaluate(el=>{const r=el.getBoundingClientRect();return [12,28,r.width-28,r.width-12].flatMap(x=>[r.height-28,r.height-12,28,12].map(y=>({x,y}))).filter(p=>el.ownerDocument.elementFromPoint(r.left+p.x,r.top+p.y)===el)})
        const blank=points.find(p=>stage.geometry.every(g=>{const coords=g.kind==='point'?[g.point]:g.kind==='segment'?[g.start,g.end]:[];return coords.every(c=>Math.hypot(p.x-(stage.size.width/2+stage.viewport.panX+c.x*stage.viewport.zoom),p.y-(stage.size.height/2+stage.viewport.panY-c.y*stage.viewport.zoom))>80)}))
        assert.ok(blank,'actual uncovered blank activation point distinct from fixture geometry')
        await window.mouse.click(box.x+blank.x,box.y+blank.y)
        await waitCommandStep(label+' activated');await focusChain()
      }
      const x=box.x+stage.origin.x,y=box.y+stage.origin.y
      assert.ok(await canvas.evaluate((el,p)=>{const r=el.getBoundingClientRect();return el.ownerDocument.elementFromPoint(r.left+p.x,r.top+p.y)===el},stage.origin),'native target uncovered')
      if(kind==='direct'||kind==='successor'||kind.startsWith('held-'))await assertSource()
      await passiveFocus(label,'before-down')
      // Direct path: no reveal/focus/caret operation between native down and
      // its immediate first threshold-crossing motion. Wait only after move
      // for actual product frame to verify functional release.
      await window.mouse.move(x,y)
      await window.mouse.down({button:'left'})
      await window.mouse.move(x+stage.delta.x,y+stage.delta.y)
      await passiveFocus(label,'after-first-move')
      if(kind.startsWith('held-')){
        await waitCommandStep(label+' held')
        if(kind!=='held-positive'){
          if(kind==='held-early-up')await window.mouse.up({button:'left'})
          if(kind==='held-blur'){
            await waitCommandStep(label+' focus-source')
            await window.keyboard.press(process.platform==='darwin'?'Meta+1':'Control+1')
            await assertSource()
            await passiveFocus(label,'native-focus-chord')
          }
          await waitCommandStep(label+' retired')
          if(kind!=='held-early-up')await window.mouse.up({button:'left'})
          writeFileSync(join(workspace,'activation-'+kind+'-up'),'ok')
          if(kind==='held-early-up'&&mode==='native-repeat'){
            await waitCommandStep(label+' click-source')
            await window.locator('.monaco-editor .view-lines').first().click({position:{x:40,y:10}})
            await assertSource()
            await passiveFocus(label,'native-click-source')
          }
          await waitCommandStep(label+' complete')
          continue
        }
      }
      await waitCommandStep(label+' frame')
      await window.mouse.up({button:'left'})
      await waitCommandStep(label+' complete')
    }
  }
  if(testScenario==='numericDrag'){
    const mod=process.platform==='darwin'?'Meta':'Control'
    await waitCommandStep('TS native fence Canvas ready for native focus')
    const initialFrame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame'),initialCanvas=initialFrame.locator('canvas')
    await initialCanvas.click({position:await uncoveredBlank(initialCanvas)})
    const actualFocus=async(canvas)=>{
      const owner=el=>({focused:el.ownerDocument.hasFocus(),active:el.ownerDocument.activeElement===el})
      return [await window.locator('iframe.webview').evaluate(owner),await window.frameLocator('iframe.webview').locator('iframe#active-frame').evaluate(owner),await canvas.evaluate(owner)]
    }
    assert.ok((await actualFocus(initialCanvas)).every(owner=>owner.focused&&owner.active),'actual native blank click focuses Canvas before starting a gesture')
    writeFileSync(join(workspace,'native-fence-canvas-focused'),'ok')
    for(const phase of ['provisional','submitted']){
      for(const [index,key] of ['s','z','Shift+z','y'].entries()){
        if(phase==='submitted'){
          await waitCommandStep('TS native fence submitted '+key+' ready for native focus',30000)
          const readyCanvas=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame').locator('canvas')
          await readyCanvas.click({position:await uncoveredBlank(readyCanvas)})
          assert.ok((await actualFocus(readyCanvas)).every(owner=>owner.focused&&owner.active),'independent actual Canvas focus before native held write')
          writeFileSync(join(workspace,'native-fence-submitted-'+index+'-focused'),'ok')
        }
        await waitCommandStep('TS native fence '+phase+' '+key)
        const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame')
        const canvas=frame.locator('canvas')
        // Do not restore focus during an unclaimed gesture or a submitted
        // native edit. A lost actual focus chain is evidence, not permission
        // to synthesize the next keyboard route.
        const observe=async(locator,install=false)=>locator.evaluate((el,install)=>{
          const doc=el.ownerDocument,win=doc.defaultView
          if(install&&!win.__nuiFenceKeys){
            const rows=[];win.__nuiFenceKeys=rows
            win.addEventListener('keydown',event=>{
              if(!['s','z','y'].includes(event.key.toLowerCase())||!event.metaKey&&!event.ctrlKey)return
              const row={at:performance.timeOrigin+performance.now(),key:event.key,code:event.code,trusted:event.isTrusted,meta:event.metaKey,ctrl:event.ctrlKey,shift:event.shiftKey,
                focused:doc.hasFocus(),activeTag:doc.activeElement?.tagName,target:event.target?.tagName,prevented:event.defaultPrevented}
              rows.push(row);queueMicrotask(()=>{row.prevented=event.defaultPrevented})
            },{capture:true})
          }
          return {focused:doc.hasFocus(),active:doc.activeElement===el,activeTag:doc.activeElement?.tagName,activeClass:typeof doc.activeElement?.className==='string'?doc.activeElement.className:undefined,
            visibility:doc.visibilityState,at:performance.timeOrigin+performance.now(),keys:win.__nuiFenceKeys?.slice(-12)}
        },install)
        const trace=async(stage,install=false)=>{
          const outer=await observe(window.locator('iframe.webview'),install),wrapper=await observe(window.frameLocator('iframe.webview').locator('iframe#active-frame'),install),inner=await observe(canvas,install)
          const row={phase,key,stage,outer,wrapper,inner}
          writeFileSync(join(scratch,'native-fence-focus.ndjson'),JSON.stringify(row)+'\n',{flag:'a'})
          return row
        }
        if(fenceDiagnostic)await trace('before-key',true)
        assert.ok((await actualFocus(canvas)).every(owner=>owner.focused&&owner.active),'native fence shortcut must retain full actual Canvas focus chain')
        await window.keyboard.press(mod+'+'+key)
        if(fenceDiagnostic)await trace('after-key')
      }
      if(phase==='provisional')await visibleHistoryPair('drag')
    }
  }
  if(testScenario==='bezierDrag'){
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame')
    const canvas=frame.locator('canvas'),rings=frame.locator('[data-draggable-handle]')
    const handleId=(curve,handle)=>JSON.stringify([JSON.stringify([curve]),handle])
    const expected=[
      ...['startLength','endLength','intermediates[0].incoming','intermediates[0].outgoing'].map(role=>handleId('curve',role)),
      ...['startLength','endLength'].map(role=>handleId('other',role)),
      ...['startLength','endLength','intermediates[0].incoming','intermediates[0].outgoing'].map(role=>handleId('overlap',role))
    ].sort()
    await waitCommandStep('TS Bezier rings')
    // In a narrow editor the expanded Layers panel covers the coincident
    // controls. Use its normal disclosure before exercising native clicks.
    await frame.locator('.canvas-layer-panel-disclosure[aria-expanded="true"]').click()
    await frame.locator('.canvas-layer-panel-disclosure[aria-expanded="false"]').waitFor()
    const deadline=Date.now()+15000
    let paths=[]
    do{paths=await rings.evaluateAll(els=>els.map(el=>el.getAttribute('data-draggable-handle')).sort());if(JSON.stringify(paths)===JSON.stringify(expected))break;await new Promise(r=>setTimeout(r,30))}while(Date.now()<deadline)
    assert.deepEqual(paths,expected)
    writeFileSync(join(workspace,'ts-bezier-rings'),'ok')
    const point=async(curve,handle)=>{
      const id=handleId(curve,handle),deadline=Date.now()+15000
      do{
        const found=await rings.evaluateAll((els,key)=>{
          const group=els.find(el=>el.getAttribute('data-draggable-handle')===key)
          const marker=group?.querySelector('circle.overlay-bezier-handle-point')
          return marker?{x:Number(marker.getAttribute('cx')),y:Number(marker.getAttribute('cy'))}:null
        },id)
        if(found)return found
        await new Promise(r=>setTimeout(r,30))
      }while(Date.now()<deadline)
      throw Error('Missing exact Bezier handle after current roster '+id)
    }
    await waitCommandStep('TS Bezier selected control click')
    {
      const p=await point('curve','startLength'),box=await canvas.boundingBox();assert.ok(box)
      await canvas.focus();await window.mouse.click(box.x+p.x,box.y+p.y)
      writeFileSync(join(workspace,'ts-bezier-select-control'),'ok')
    }
    await waitCommandStep('TS Bezier selected without rings')
    await rings.first().waitFor({state:'detached'})
    const controls=frame.locator('g.overlay-bezier-handle')
    await controls.nth(3).waitFor({state:'attached'})
    assert.equal(await controls.count(),4)
    {
      const marker=controls.first().locator('circle.overlay-bezier-handle-point')
      const p=await marker.evaluate(el=>({x:Number(el.getAttribute('cx')),y:Number(el.getAttribute('cy'))}))
      const box=await canvas.boundingBox();assert.ok(box);await canvas.focus()
      await window.mouse.click(box.x+p.x,box.y+p.y)
      await controls.nth(3).waitFor({state:'attached'})
      await frame.locator('text.overlay-element-identity-primary-selected').filter({hasText:'curve'}).waitFor({state:'attached'})
      writeFileSync(join(workspace,'ts-bezier-selected-without-rings'),'ok')
    }
    await canvas.evaluate(el=>{
      const win=el.ownerDocument.defaultView;win.__bezierPointerEvents=[]
      for(const name of ['pointerdown','pointerup','pointercancel','gotpointercapture','lostpointercapture','focusin','focusout','blur','keydown','keyup'])win.addEventListener(name,e=>{
        if((name==='keydown'||name==='keyup')&&e.key!=='Shift')return
        win.__bezierPointerEvents.push({name,target:e.target?.tagName??'window',active:el.ownerDocument.activeElement?.tagName,x:e.clientX,y:e.clientY,shift:e.shiftKey,buttons:e.buttons})
      },true)
    })
    for(const [name,curve,handle,dx,dy,shift] of [
      ['start','curve','startLength',60,10,true],
      ['end','curve','endLength',16,24,false],
      ['incoming','curve','intermediates[0].incoming',20,-16,false],
      ['outgoing','curve','intermediates[0].outgoing',-18,-20,true],
      ['overlap','overlap','intermediates[0].outgoing',22,0,true],
      ['pointOverlap','overlap','intermediates[0].incoming',40,5,true],
      ['cancel','curve','startLength',15,-20,true],
      ['blur','curve','endLength',15,20,false]
    ]){
      const step='TS Bezier '+name
      await waitCommandStep(step)
      const entry=readFileSync(log,'utf8').split('\n').filter(Boolean).map(line=>JSON.parse(line)).findLast(row=>row.step===step)
      assert.ok(Number.isSafeInteger(entry?.generation))
      await frame.locator('svg[data-bezier-roster-generation="'+entry.generation+'"]').waitFor({state:'attached',timeout:15000})
      await window.bringToFront();await canvas.focus()
      assert.ok(await canvas.evaluate(el=>el.ownerDocument.hasFocus()&&el.ownerDocument.activeElement===el))
      let p=await point(curve,handle),box=await canvas.boundingBox();assert.ok(box)
      const checkTarget=async()=>assert.ok(await canvas.evaluate((el,point)=>{
        const rect=el.getBoundingClientRect()
        return el.ownerDocument.elementFromPoint(rect.left+point.x,rect.top+point.y)===el
      },p),'Bezier control must be reachable on the actual Canvas '+name)
      await checkTarget()
      if(name==='overlap'||name==='pointOverlap'){
        await window.mouse.click(box.x+p.x,box.y+p.y)
        const menu=frame.locator('.canvas-overlap-candidate-menu--ordinary')
        await menu.waitFor({state:'visible'})
        const rows=await menu.locator('[role=option]').count()
        assert.equal(rows,name==='overlap'?3:2,'coincident controls and point have distinct shared option rows')
        // Shared rows use the exact handle identity, not merely the curve name.
        if(name==='pointOverlap')await menu.getByText('overlapKnot',{exact:true}).click()
        else{
          const options=menu.getByRole('option')
          const identities=await options.evaluateAll(els=>els.map(el=>el.getAttribute('id')))
          const indices=identities.flatMap((id,i)=>id?.includes('outgoing')?[i]:[])
          assert.equal(indices.length,1,'one actual outgoing handle identity '+JSON.stringify(identities))
          await options.nth(indices[0]).click()
        }
        await menu.waitFor({state:'detached'});await canvas.focus()
        p=await point(curve,handle);box=await canvas.boundingBox();assert.ok(box)
        await checkTarget()
      }
      await window.mouse.move(box.x+p.x,box.y+p.y)
      if(shift)await window.keyboard.down('Shift')
      try{
        await window.mouse.down();await window.mouse.move(box.x+p.x+dx,box.y+p.y+dy,{steps:8})
        try{await waitCommandStep('TS Bezier '+name+' frame')}catch(error){
          console.log('Bezier gesture diagnostic',name,JSON.stringify(await canvas.evaluate(el=>({events:el.ownerDocument.defaultView.__bezierPointerEvents,menu:el.ownerDocument.querySelector('.canvas-overlap-candidate-menu--ordinary')?.textContent,rect:el.getBoundingClientRect().toJSON()}))))
          throw error
        }
        if(name!=='blur')assert.equal(await canvas.evaluate(el=>getComputedStyle(el).cursor),'grabbing')
        if(name==='cancel')await window.keyboard.press('Escape')
        if(name==='blur')await waitCommandStep('TS Bezier blur source focused')
        await window.mouse.up()
        assert.notEqual(await canvas.evaluate(el=>getComputedStyle(el).cursor),'grabbing')
      }finally{if(shift)await window.keyboard.up('Shift')}
      writeFileSync(join(workspace,'ts-bezier-'+name),'ok')
      await canvas.evaluate(el=>{el.ownerDocument.defaultView.__bezierPointerEvents=[]})
    }
  }
  // Conversion uses the same reference Pick markers and controls. Their
  // coordinates belong to the current Pick viewport, not the pre-mode fit.
  const confirmConversionBase=async(frame,canvas,path,expression,excludedOverlap)=>{
    const chrome=frame.locator('.canvas-mode-status.is-reference-pick-compact')
    const confirm=chrome.locator('.canvas-mode-status-primary-actions button').first()
    await chrome.getByText('Select reference — Conversion base point',{exact:true}).waitFor({timeout:5000})
    assert.equal(await confirm.isDisabled(),true)
    const marker=frame.locator("circle[data-pick-id='"+JSON.stringify(path)+"']").first()
    await marker.waitFor({state:'attached',timeout:5000})
    const position=await marker.evaluate(el=>({x:Number(el.getAttribute('cx')),y:Number(el.getAttribute('cy'))}))
    await canvas.click({position,timeout:5000})
    const overlap=frame.locator('.reference-pick-candidate-menu')
    if(excludedOverlap){
      await overlap.getByText(path.join('.'),{exact:true}).waitFor({timeout:5000})
      assert.equal(await overlap.getByText(excludedOverlap,{exact:true}).count(),0)
      await overlap.getByText(expression,{exact:true}).click()
    }
    await chrome.locator('.canvas-mode-status-current-reference').filter({hasText:expression}).waitFor({timeout:5000})
    assert.equal(await overlap.count(),0)
    assert.equal(await confirm.isEnabled(),true)
    await window.keyboard.press('Enter')
    await chrome.waitFor({state:'detached',timeout:10000})
  }
  if(testScenario==='endpointOverlap'){
    const palette=window.locator('.quick-input-widget:visible')
    const input=palette.locator('.quick-input-box input').first()
    await waitCommandStep('TS overlap endpoint search')
    await input.waitFor({state:'visible',timeout:5000})
    await palette.getByText('independent.start',{exact:true}).first().waitFor({state:'visible',timeout:5000})
    // The complete small initial roster includes both independent ends;
    // "dependent" is a substring of "independent", so do not mistake
    // fuzzy filtering for proof that the cyclic reference is absent.
    await palette.getByText('independent.end',{exact:true}).first().waitFor({state:'visible',timeout:5000})
    assert.equal(await palette.getByText('dependent.start',{exact:true}).count(),0)
    await input.fill('independent.start')
    await palette.getByText('independent.start',{exact:true}).first().waitFor({state:'visible',timeout:5000})
    await input.press('Escape');await palette.waitFor({state:'hidden',timeout:5000})
    await waitCommandStep('TS overlap endpoint visual')
    await palette.getByText('Select base point in Canvas',{exact:true}).first().waitFor({state:'visible',timeout:5000})
    await palette.getByText('Select base point in Canvas',{exact:true}).first().click()
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame'),canvas=frame.locator('canvas')
    await confirmConversionBase(frame,canvas,['independent','start'],'independent.start')
  }
  if(testScenario==='endpointConvert'&&process.env.NUI_TS_ENDPOINT_POLAR_CANCELLATION==='1'){
    const palette=window.locator('.quick-input-widget:visible'),input=palette.locator('.quick-input-box input').first()
    const roster=async()=>{
      await input.waitFor({state:'visible',timeout:5000})
      for(const label of ['Select base point in Canvas','hidden.start','hidden.end','edge.start','edge.end'])await palette.getByText(label,{exact:true}).first().waitFor({state:'visible',timeout:5000})
      assert.equal(await palette.locator('.quick-input-list .monaco-list-row').count(),5,'exact four base choices plus visual action')
      await palette.getByText('Hidden',{exact:true}).first().waitFor({state:'visible',timeout:5000})
    }
    await waitCommandStep('TS polar zero XY roster');await roster();await input.press('Escape');await palette.waitFor({state:'hidden'})
    for(const action of ['decline','accept']){
      await waitCommandStep('TS polar zero Source '+action);await roster();await input.fill('edge.start')
      await palette.getByText('edge.start',{exact:true}).first().waitFor({state:'visible'});await input.press('Enter')
    }
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame'),canvas=frame.locator('canvas')
    await waitCommandStep('TS polar zero Canvas target')
    const pos=JSON.parse(readFileSync(join(workspace,'ts-polar-zero-target.json'),'utf8'));await canvas.click({position:pos})
    await waitCommandStep('TS polar zero Canvas base');await roster()
    await palette.getByText('Select base point in Canvas',{exact:true}).first().click()
    const markers=frame.locator('circle[data-pick-id]')
    await markers.first().waitFor({state:'attached',timeout:5000})
    assert.deepEqual(await markers.evaluateAll(els=>[...new Set(els.map(el=>el.getAttribute('data-pick-id')))].sort()),[JSON.stringify(['edge','end']),JSON.stringify(['edge','start'])])
    await confirmConversionBase(frame,canvas,['edge','end'],'edge.end')
  }
  if(testScenario==='endpointConvert'&&process.env.NUI_TS_ENDPOINT_POLAR_CANCELLATION!=='1'){
    const palette=window.locator('.quick-input-widget:visible')
    const input=palette.locator('.quick-input-box input').first()
    await waitCommandStep('TS endpoint hidden search')
    await input.waitFor({state:'visible',timeout:5000})
    await input.fill('hidden.end')
    await palette.getByText('hidden.end',{exact:true}).first().waitFor({state:'visible',timeout:5000})
    await palette.getByText('Hidden',{exact:true}).first().waitFor({state:'visible',timeout:5000})
    await input.press('Enter');await palette.waitFor({state:'hidden',timeout:5000})
    await waitCommandStep('TS endpoint visible pick')
    await palette.getByText('Select base point in Canvas',{exact:true}).first().waitFor({state:'visible',timeout:5000})
    await palette.getByText('Select base point in Canvas',{exact:true}).first().click()
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame'),canvas=frame.locator('canvas')
    await confirmConversionBase(frame,canvas,['edge','end'],'edge.end')
  }
  if(testScenario==='projectionNames'){
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame'),canvas=frame.locator('canvas')
    const captions=frame.locator('text[data-element-identity]')
    const label=name=>captions.filter({hasText:new RegExp('^'+name.replaceAll('.','\\.')+'$')})
    const named=['Anchor','curveTip','keys.start','keys.end','keys.center','marks.0']
    const paths=['edge','curve','sweep','outline','joined','allowance']
    const listed=async names=>{
      for(const name of names)await label(name).waitFor({timeout:5000})
      assert.deepEqual((await captions.allTextContents()).sort(),[...names].sort())
    }
    const toggle=async(id,state)=>{
      await frame.locator(`[data-command-id="${id}"]`).click()
      await frame.locator(`[data-command-id="${id}"][aria-pressed="${state}"]`).waitFor()
    }
    await waitCommandStep('projection names ready')
    await frame.locator('[data-command-id="toggleCanvasPointNames"][aria-pressed="true"]').waitFor({timeout:5000})
    await frame.locator('[data-command-id="toggleCanvasGeometryNames"][aria-pressed="true"]').waitFor({timeout:5000})
    const positions=JSON.parse(readFileSync(join(workspace,'projection-names-positions.json'),'utf8'))
    await canvas.hover({position:positions.blank});await listed([...named,...paths])
    await toggle('toggleCanvasPointNames',false);await listed(paths)
    await toggle('toggleCanvasPointNames',true);await listed([...named,...paths])
    await toggle('toggleCanvasGeometryNames',false);await listed(named)
    await toggle('toggleCanvasGeometryNames',true);await listed([...named,...paths])
    await canvas.hover({position:positions.center});await label('sweep.center').waitFor()
    await canvas.hover({position:positions.blank});await label('sweep.center').waitFor({state:'detached'})
    await canvas.click({position:positions.center});await label('sweep.center').waitFor()
    await waitCommandStep('projection names center copy')
    await canvas.click({position:positions.line})
    await waitCommandStep('projection names revealed')
    await canvas.hover({position:positions.blank})
    await listed([...named,...paths])
    writeFileSync(join(workspace,'projection-names-done'),'ok')
  }
  if(testScenario==='qualifiedMulti'){
    const palette=window.locator('.quick-input-widget:visible')
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame'),canvas=frame.locator('canvas')
    await waitCommandStep('TS qualified multi target one')
    for(const name of ['first.Anchor','right.Anchor','T','U','D','E'])
      await frame.locator('text[data-element-identity]').filter({hasText:new RegExp('^'+name.replaceAll('.','\\.')+'$')}).waitFor()
    for(const name of ['first.edge.start','first.edge.end','right.edge.start','right.edge.end'])
      assert.equal(await frame.locator('text[data-element-identity]').filter({hasText:new RegExp('^'+name.replaceAll('.','\\.')+'$')}).count(),0)
    const positions=JSON.parse(readFileSync(join(workspace,'ts-qualified-multi-positions.json'),'utf8'))
    await canvas.click({position:positions.one,timeout:5000})
    await waitCommandStep('TS qualified multi target two')
    await canvas.click({position:positions.two,modifiers:['Shift'],timeout:5000})
    await waitCommandStep('TS qualified multi Canvas common base')
    await palette.getByText('second.edge.end',{exact:true}).first().waitFor()
    await palette.getByText('first.edge.end',{exact:true}).first().waitFor()
    await palette.getByText('Select base point in Canvas',{exact:true}).first().click()
    await confirmConversionBase(frame,canvas,['right','edge','end'],'second.edge.end')
  }
  if(testScenario==='qualifiedAbsolute'){
    const palette=window.locator('.quick-input-widget:visible')
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame'),canvas=frame.locator('canvas')
    await waitCommandStep('TS qualified absolute Source search')
    await palette.getByText('first.edge.end',{exact:true}).first().waitFor()
    await palette.getByText('second.edge.end',{exact:true}).first().waitFor()
    await palette.getByText('right.edge.end',{exact:true}).first().waitFor()
    await palette.getByText('second.edge.end',{exact:true}).first().click()
    await waitCommandStep('TS qualified absolute imported target')
    const positions=JSON.parse(readFileSync(join(workspace,'ts-qualified-absolute-position.json'),'utf8'))
    await canvas.click({position:positions.tip,timeout:5000})
    await waitCommandStep('TS qualified absolute imported Canvas base')
    await palette.getByText('second.edge.end',{exact:true}).first().waitFor()
    await palette.getByText('Select base point in Canvas',{exact:true}).first().click()
    await confirmConversionBase(frame,canvas,['right','edge','end'],'second.edge.end')
  }
  if(testScenario==='sharedAbsolute'){
    const palette=window.locator('.quick-input-widget:visible')
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame'),canvas=frame.locator('canvas')
    await waitCommandStep('TS shared absolute Source search')
    await palette.getByText('first.A',{exact:true}).waitFor()
    assert.equal(await palette.getByText('second.A',{exact:true}).count(),0)
    await palette.getByText('A',{exact:true}).first().click()
    await waitCommandStep('TS shared absolute second target')
    const positions=JSON.parse(readFileSync(join(workspace,'ts-shared-absolute-position.json'),'utf8'))
    await canvas.click({position:positions.tip,timeout:5000})
    const overlap=frame.locator('.canvas-overlap-candidate-menu--ordinary')
    await overlap.getByText('first.tip',{exact:true}).waitFor()
    await overlap.getByText('second.tip',{exact:true}).click()
    await waitCommandStep('TS shared absolute Canvas base')
    await palette.getByText('second.A',{exact:true}).waitFor()
    assert.equal(await palette.getByText('first.A',{exact:true}).count(),0)
    await palette.getByText('Select base point in Canvas',{exact:true}).first().click()
    await confirmConversionBase(frame,canvas,['second','twin'],'twin','first.twin')
    const positionsMixed=async()=>JSON.parse(readFileSync(join(workspace,'ts-shared-mixed-position.json'),'utf8'))
    await waitCommandStep('TS shared mixed select formula')
    const mixed=await positionsMixed()
    await canvas.click({position:mixed.formula,timeout:5000})
    await waitCommandStep('TS shared mixed add singleton')
    await canvas.click({position:mixed.single,modifiers:['Shift'],timeout:5000})
    await waitCommandStep('TS shared mixed choose singleton base')
    await palette.getByText('origin',{exact:true}).first().waitFor({state:'visible',timeout:5000})
    await palette.getByText('origin',{exact:true}).first().click()
  }
  if(testScenario==='sharedRelative'){
    await waitCommandStep('TS shared relative select second')
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame'),canvas=frame.locator('canvas')
    const pos=JSON.parse(readFileSync(join(workspace,'ts-shared-relative-position.json'),'utf8'))
    await canvas.click({position:pos,timeout:5000})
    await waitCommandStep('TS shared parameter select second')
    const parameterPos=JSON.parse(readFileSync(join(workspace,'ts-shared-parameter-position.json'),'utf8'))
    await canvas.click({position:parameterPos,timeout:5000})
  }
  if(testScenario==='sourceConvert'){
    await waitCommandStep('TS conversion a palette')
    await window.keyboard.press('F1')
    const palette=window.locator('.quick-input-widget:visible')
    await palette.locator('input').fill('>nuinuiCAD: Convert Point to Coordinate')
    await palette.getByText('nuinuiCAD: Convert Point to Coordinate',{exact:true}).first().waitFor({state:'visible',timeout:5000})
    await window.keyboard.press('Enter')
    await waitCommandStep('TS conversion b key')
    await window.keyboard.press(process.platform==='darwin'?'Control+Shift+y':'Control+Shift+Alt+y')
    await waitCommandStep('TS conversion c key')
    await window.keyboard.press(process.platform==='darwin'?'Control+Shift+p':'Control+Shift+Alt+p')
    await visibleHistoryPair('convert')
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame')
    const canvas=frame.locator('canvas')
    const clickPoint=async(name,modifiers=[],button='left')=>{
      const position=await frame.locator('text[data-element-identity]').filter({hasText:new RegExp('^'+name+'$')}).evaluate(el=>({x:Number(el.getAttribute('x'))-8,y:Number(el.getAttribute('y'))+8}))
      await canvas.click({position,modifiers,button,timeout:5000})
    }
    await waitCommandStep('TS conversion select formula point')
    await clickPoint('computed')
    await waitCommandStep('TS conversion mix absolute and formula')
    await clickPoint('absolute',['Shift'])
    for(const action of ['cancel','stale','visualEscape','visual','multiStale','multi','hidden','decline','visible']){
      if(action.startsWith('multi')){
        await waitCommandStep('TS select two absolute points '+action)
        if(action==='multiStale')await clickPoint('absolute')
        await clickPoint('second',['Shift'])
      }
      await waitCommandStep('TS base '+action)
      if(!action.startsWith('multi')){
        const sourceLine=window.locator('.monaco-editor .view-lines .view-line').filter({hasText:/const\s+absolute/}).first()
        await sourceLine.getByText('absolute',{exact:true}).click({timeout:5000})
        await window.locator('.monaco-editor.focused .view-lines').first().waitFor({state:'visible',timeout:5000})
      }
      const polar=action==='decline'||action==='visible'
      if(action==='multi'){
        await clickPoint('absolute',[],'right')
        const menu=window.locator('.monaco-menu:visible')
        const group=menu.getByText('Convert',{exact:true}).first()
        await group.waitFor({state:'visible',timeout:10000})
        const row=group.locator('xpath=ancestor::*[@role="menuitem"][1]')
        await row.hover();await row.click({delay:150})
        const item=menu.getByText('XY Offset…',{exact:true}).first()
        await item.waitFor({state:'visible',timeout:10000})
        await item.locator('xpath=ancestor::*[@role="menuitem"][1]').click({delay:150})
        await menu.first().waitFor({state:'hidden',timeout:10000})
      }else await window.keyboard.press((process.platform==='darwin'?'Control+Shift+':'Control+Shift+Alt+')+(polar?'p':'y'))
      const input=palette.locator('.quick-input-box input').first()
      await input.waitFor({state:'visible',timeout:5000})
      if(action.startsWith('visual')||action==='multi'){
        await palette.getByText('Select base point in Canvas',{exact:true}).first().click()
        const chrome=frame.locator('.canvas-mode-status.is-reference-pick-compact')
        const confirm=chrome.locator('.canvas-mode-status-primary-actions button').first()
        await chrome.getByText('Select reference — Conversion base point',{exact:true}).waitFor({timeout:5000})
        assert.equal(await confirm.isDisabled(),true)
        assert.equal(await frame.locator('[data-reference-pick-frame]').evaluate(el=>getComputedStyle(el).borderTopWidth),'4px')
        const baseMarker=name=>frame.locator("circle[data-pick-id='"+JSON.stringify([name])+"']").first()
        const selected=chrome.locator('.canvas-mode-status-current-reference')
        const candidate=chrome.locator('.canvas-mode-status-current-candidate')
        const name=action==='visualEscape'||action==='multi'?'a':'visibleOrigin'
        const mark=baseMarker(name)
        await mark.waitFor({state:'attached',timeout:5000})
        const position=await mark.evaluate(el=>({x:Number(el.getAttribute('cx')),y:Number(el.getAttribute('cy'))}))
        await canvas.hover({position,timeout:5000})
        assert.equal(await canvas.evaluate(el=>getComputedStyle(el).cursor),'pointer')
        if(action==='multi'){
          await canvas.focus()
          await window.keyboard.press('ArrowDown')
          await candidate.getByText('a',{exact:true}).waitFor({timeout:5000})
          assert.equal(await confirm.isDisabled(),true)
          await window.keyboard.press('Space')
        }else{
          await canvas.click({position,timeout:5000})
          if(action!=='visualEscape'){
            const menu=frame.locator('.reference-pick-candidate-menu')
            await menu.waitFor({timeout:5000})
            assert.equal(await confirm.isDisabled(),true)
            assert.equal(await palette.count(),0)
            await menu.getByText('twinOrigin',{exact:true}).click()
          }
        }
        const expression=action==='visualEscape'||action==='multi'?'a':'twinOrigin'
        await selected.filter({hasText:expression}).waitFor({timeout:5000})
        assert.equal(await confirm.isEnabled(),true)
        assert.equal(await baseMarker(expression).getAttribute('stroke'),'var(--canvas-selection)')
        // Native test verifies document version/text before releasing Enter.
        await waitCommandStep('TS base staged without a source edit '+action)
        await window.keyboard.press(action==='visualEscape'?'Escape':'Enter')
        await chrome.waitFor({state:'detached',timeout:10000})
        continue
      }
      const name=polar?'visibleOrigin':'hiddenOrigin'
      const other=palette.getByText('base',{exact:true}).first()
      await other.waitFor({state:'visible',timeout:5000})
      await input.fill(name)
      await other.waitFor({state:'hidden',timeout:5000})
      await palette.getByText(name,{exact:true}).first().waitFor({state:'visible',timeout:5000})
      if(action==='stale')writeFileSync(join(workspace,'ts-base-open'),'ok')
      else await input.press(action==='cancel'?'Escape':'Enter')
      await palette.waitFor({state:'hidden',timeout:5000})
      if(action==='multiStale'){
        if(process.env.NUI_TS_CONVERSION_HISTORY_BOUNDARY==='1'){
          await waitCommandStep('TS conversion native history busy proof')
          await canvas.waitFor({state:'visible',timeout:5000});await canvas.focus()
          const owner=el=>el.ownerDocument.activeElement===el&&el.ownerDocument.hasFocus()
          assert.ok((await Promise.all([window.locator('iframe.webview:visible').evaluate(owner),window.frameLocator('iframe.webview:visible').locator('iframe#active-frame').evaluate(owner),canvas.evaluate(owner)])).every(Boolean),'actual nested native Canvas focus after conversion picker')
          for(const key of process.platform==='darwin'?['Meta+z','Meta+Shift+z','Meta+s']:['Control+z','Control+y','Control+s'])await window.keyboard.press(key)
          writeFileSync(join(workspace,'conversion-busy-keys'),'ok');await waitCommandStep('TS conversion native history busy verified')
        }
        await waitCommandStep('TS replace selection during actual proof')
        await clickPoint('absolute')
      }
    }
    for(const action of ['declineSecond','acceptBoth']){
      await waitCommandStep('TS multi polar select '+action)
      await clickPoint('p');await clickPoint('q',['Shift'])
      if(action==='acceptBoth')await clickPoint('computed',['Shift'])
      await waitCommandStep('TS multi polar menu '+action)
      await clickPoint('p',[],'right')
      const menu=window.locator('.monaco-menu:visible')
      const group=menu.getByText('Convert',{exact:true}).first()
      await group.waitFor({state:'visible',timeout:10000})
      const row=group.locator('xpath=ancestor::*[@role="menuitem"][1]')
      await row.hover();await row.click({delay:150})
      const item=menu.getByText('Angle-Distance Offset…',{exact:true}).first()
      await item.waitFor({state:'visible',timeout:10000})
      await item.locator('xpath=ancestor::*[@role="menuitem"][1]').click({delay:150})
      const input=palette.locator('.quick-input-box input').first()
      await input.waitFor({state:'visible',timeout:5000})
      if(action==='acceptBoth')await window.getByText('Skipped unsupported targets: computed',{exact:true}).first().waitFor({state:'visible',timeout:5000})
      await input.fill('base');await palette.getByText('base',{exact:true}).first().waitFor({state:'visible',timeout:5000})
      await input.press('Enter');await palette.waitFor({state:'hidden',timeout:5000})
    }
  }
  if(testScenario==='pointCreateAnchor'){
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame'),canvas=frame.locator('canvas')
    const mode=frame.locator('.canvas-viewport.is-coordinate-point-creation')
    for(const [index,stage] of ['first','second','redo','undo','stale'].entries()){
      await waitCommandStep('TS anchor click '+stage)
      await mode.waitFor({state:'attached',timeout:5000})
      const box=await canvas.boundingBox();assert.ok(box)
      await canvas.click({position:{x:Math.round(box.width*(0.3+0.1*index)),y:Math.round(box.height*0.72)},timeout:5000})
      await waitCommandStep('TS anchor accepted '+stage)
      if(stage!=='first'&&stage!=='stale'){
        await canvas.focus();await window.keyboard.press('Enter')
        await mode.waitFor({state:'detached',timeout:5000})
      }
    }
    if(process.env.NUI_TS_PRIVATE_CREATION==='1'){
      for(const stage of ['cancel','revision']){
        await waitCommandStep('TS private creation '+stage+' click')
        await mode.waitFor({state:'attached',timeout:5000})
        const box=await canvas.boundingBox();assert.ok(box)
        await canvas.click({position:{x:Math.round(box.width*.41),y:Math.round(box.height*.66)},timeout:5000})
        await waitCommandStep('TS private creation '+stage+' held')
        if(stage==='cancel'){await canvas.focus();await window.keyboard.press('Escape')}
        await mode.waitFor({state:'detached',timeout:5000})
        await waitCommandStep('TS private creation '+stage+' refused')
      }
    }
  }
  if(testScenario==='pointCreate'){
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame')
    const canvas=frame.locator('canvas')
    const clickAt=async(x,y)=>{const box=await canvas.boundingBox();assert.ok(box);await window.mouse.click(box.x+x,box.y+y)}
    const mode=frame.locator('.canvas-viewport.is-coordinate-point-creation')
    await waitCommandStep('TS creation keyboard ready')
    await window.bringToFront();await canvas.focus()
    await window.keyboard.press('Control+Shift+n')
    await mode.waitFor({state:'attached',timeout:5000})
    await frame.locator('[data-canvas-mode-chrome=true] .canvas-mode-status').waitFor({state:'visible',timeout:5000})
    writeFileSync(join(workspace,'ts-create-started'),'ok')
    await waitCommandStep('TS creation click ready')
    const box=await canvas.boundingBox();assert.ok(box)
    let samples=[{x:Math.round(box.width*.34),y:Math.round(box.height*.36)},{x:Math.round(box.width*.48),y:Math.round(box.height*.48)},{x:Math.round(box.width*.64),y:Math.round(box.height*.58)}]
    await canvas.evaluate(el=>{const win=el.ownerDocument.defaultView;win.__creationEvents=[]
      const target=e=>({type:e.type,target:e.target?.tagName,className:String(e.target?.className??''),button:e.button,clientX:e.clientX,clientY:e.clientY,trusted:e.isTrusted,focus:el.ownerDocument.hasFocus()})
      for(const type of ['pointerdown','pointerup','pointercancel','lostpointercapture'])el.ownerDocument.addEventListener(type,e=>win.__creationEvents.push(target(e)),true)})
    {
      // The standard native owner also has movable Layer chrome. Prove
      // each physical sample hits the actual Canvas rather than that panel.
      const outer=window.locator('iframe.webview'),inner=window.frameLocator('iframe.webview').locator('iframe#active-frame')
      const owner=el=>({focused:el.ownerDocument.activeElement===el,hasFocus:el.ownerDocument.hasFocus(),tag:el.tagName})
      const focus=[await outer.evaluate(owner),await inner.evaluate(owner),await canvas.evaluate(owner)]
      const regions=nativeHistoryFrame.nativeHistoryCreateCandidates(box.width,box.height),candidates=regions.flat()
      const hit=await canvas.evaluate((el,points)=>{const rect=el.getBoundingClientRect();return points.map(p=>{const target=el.ownerDocument.elementFromPoint(rect.left+p.x,rect.top+p.y);return {p,target:target?.tagName,className:String(target?.className??''),canvas:target===el,rect:{left:rect.left,top:rect.top,width:rect.width,height:rect.height}}})},candidates)
      const outerHit=await window.evaluate(points=>points.map(p=>{const target=document.elementFromPoint(p.x,p.y);return {p,tag:target?.tagName,className:String(target?.className??''),webview:target?.matches('iframe.webview')}}),candidates.map(p=>({x:box.x+p.x,y:box.y+p.y})))
      const selected=nativeHistoryFrame.chooseNativeHistoryCreateSamples(regions,hit,outerHit)
      writeFileSync(join(workspace,'ts-create-hit-preflight.json'),JSON.stringify({focus,regions,hit,outerHit,selected},null,2))
      assert.ok(focus.every(level=>level.focused)&&focus[0].hasFocus,'actual nested Canvas focus before rapid pointer stream')
      assert.ok(selected?.length===3,'three separated planned native clicks must physically hit the Canvas')
      samples=selected
    }
    writeFileSync(join(workspace,'ts-create-points.json'),JSON.stringify(samples))
    for(const p of samples)await clickAt(p.x,p.y)
    try{await waitCommandStep('TS creation three accepted')}catch(error){console.log('creation pointer diagnostic',JSON.stringify(await canvas.evaluate(el=>el.ownerDocument.defaultView.__creationEvents)));console.log(readFileSync(log,'utf8'));throw error}
    await frame.locator('text.overlay-element-identity-primary-selected').filter({hasText:/^P4$/}).waitFor({state:'visible',timeout:5000})
    if(process.env.NUI_TS_CREATION_HISTORY_BOUNDARY==='1'){
      for(const operation of ['undo','redo']){
        await waitCommandStep('TS creation idle '+operation)
        assert.ok(await canvas.evaluate(el=>el.ownerDocument.activeElement===el&&el.ownerDocument.hasFocus()))
        await window.keyboard.press(process.platform==='darwin'?(operation==='undo'?'Meta+z':'Meta+Shift+z'):(operation==='undo'?'Control+z':'Control+y'))
        writeFileSync(join(workspace,'ts-create-idle-'+operation),'ok')
      }
      await waitCommandStep('TS creation busy restart');await window.keyboard.press('Control+Shift+n');await mode.waitFor({state:'attached',timeout:5000});writeFileSync(join(workspace,'ts-create-busy-started'),'ok')
      await waitCommandStep('TS creation busy click');await clickAt(samples[0].x,samples[0].y)
      await waitCommandStep('TS creation busy verification held')
      for(const key of process.platform==='darwin'?['Meta+z','Meta+Shift+z','Meta+s']:['Control+z','Control+y','Control+s'])await window.keyboard.press(key)
      writeFileSync(join(workspace,'ts-create-busy-keys'),'ok')
      await waitCommandStep('TS creation busy cancel');await window.keyboard.press('Escape');await mode.waitFor({state:'detached',timeout:5000});writeFileSync(join(workspace,'ts-create-busy-cancelled'),'ok')
      await waitCommandStep('TS creation idle and held physical native history verified')
    }else{
    const p={x:Math.round(box.width*.5),y:Math.round(box.height*.7)}
    await window.mouse.move(box.x+p.x,box.y+p.y);await window.mouse.down();await window.mouse.move(box.x+p.x+25,box.y+p.y+15,{steps:5});await window.mouse.up()
    await window.keyboard.press('Enter');await mode.waitFor({state:'detached',timeout:5000})
    writeFileSync(join(workspace,'ts-create-finished'),'ok')
    await visibleHistoryPair('create')
    await waitCommandStep('TS creation expression ready')
    await mode.waitFor({state:'attached',timeout:5000})
    const expBox=await canvas.boundingBox();assert.ok(expBox)
    const ep={x:Math.round(expBox.width*.52),y:Math.round(expBox.height*.41)}
    writeFileSync(join(workspace,'ts-create-expression.json'),JSON.stringify(ep));await clickAt(ep.x,ep.y)
    await waitCommandStep('TS creation expression accepted')
    await frame.locator('text.overlay-element-identity-primary-selected').filter({hasText:/^P1$/}).waitFor({state:'visible',timeout:5000})
    await frame.locator('[data-canvas-mode-chrome=true]').getByRole('button',{name:'Finish',exact:true}).click({timeout:5000})
    await mode.waitFor({state:'detached',timeout:5000})
    writeFileSync(join(workspace,'ts-create-expression-finished'),'ok')
    await waitCommandStep('TS creation Escape ready')
    await mode.waitFor({state:'attached',timeout:5000})
    await window.keyboard.press('Escape');await mode.waitFor({state:'detached',timeout:5000})
    writeFileSync(join(workspace,'ts-create-escape-finished'),'ok')
    if(customHistoryPrototype){
      await waitCommandStep('TS expression physical Source Undo ready',30000)
      await window.locator('.monaco-editor.focused .view-lines').first().waitFor({state:'visible',timeout:5000})
      await window.waitForFunction(()=>document.hasFocus()&&!!document.activeElement?.closest('.monaco-editor.focused'),{},{timeout:5000})
      const focus=await window.evaluate(()=>{
        const active=document.activeElement,editor=active?.closest('.monaco-editor.focused')
        window.__expressionUndoKeys=[]
        document.addEventListener('keydown',event=>window.__expressionUndoKeys.push({key:event.key,code:event.code,meta:event.metaKey,ctrl:event.ctrlKey,
          trusted:event.isTrusted,source:!!event.target?.closest?.('.monaco-editor.focused')}),true)
        return {focused:document.hasFocus(),source:!!editor,tag:active?.tagName,editorUri:editor?.getAttribute('data-uri')??editor?.getAttribute('data-resource-uri'),
          activeTab:[...document.querySelectorAll('.tab.active')].map(tab=>({label:tab.getAttribute('aria-label'),resource:tab.getAttribute('data-resource-name')}))}
      })
      writeFileSync(join(workspace,'ts-create-expression-source-undo-focus.json'),JSON.stringify(focus,null,2))
      assert.ok(focus.focused&&focus.source,'actual individual Monaco keyboard ownership')
      await window.keyboard.press(process.platform==='darwin'?'Meta+z':'Control+z')
      const keys=await window.evaluate(()=>window.__expressionUndoKeys)
      writeFileSync(join(workspace,'ts-create-expression-source-undo-events.json'),JSON.stringify(keys,null,2))
      assert.equal(keys.filter(key=>key.key.toLowerCase()==='z'&&key.trusted&&key.source&&(process.platform==='darwin'?key.meta:key.ctrl)).length,1,
        'one actual native Source Undo key')
      writeFileSync(join(workspace,'ts-create-expression-source-undo.keys'),'ok')
      await waitCommandStep('TS expression physical Source Undo verified',30000)
      await waitCommandStep('TS expression Source Undo reopened full geometry verified',30000)
    }
    }
  }
  if(testScenario==='pointCreateMenu'){
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame'),canvas=frame.locator('canvas')
    const mode=frame.locator('.canvas-viewport.is-coordinate-point-creation')
    await waitCommandStep('TS creation menu ready')
    await canvas.waitFor({state:'visible',timeout:5000})
    const blank=await uncoveredBlank(canvas)
    await canvas.click({position:blank,timeout:5000})
    await canvas.click({button:'right',position:blank,timeout:5000})
    assert.equal(await canvas.evaluate(el=>JSON.parse(el.dataset.vscodeContext).webviewSection),'blank','creation actual blank menu context')
    const menu=window.locator('.monaco-menu:visible')
    await menu.first().waitFor({state:'visible',timeout:5000})
    const item=menu.getByText('nuinuiCAD: Create Coordinate Points',{exact:true}).first()
    try{await item.waitFor({state:'visible',timeout:5000})}catch(error){console.log('creation menu labels',await menu.locator('.action-label').allTextContents());throw error}
    await item.locator('xpath=ancestor::*[@role="menuitem"][1]').click({timeout:5000})
    await mode.waitFor({state:'attached',timeout:5000})
    writeFileSync(join(workspace,'ts-create-menu-started'),'ok')
    await waitCommandStep('TS creation external change cancelled')
    await mode.waitFor({state:'detached',timeout:5000})
    writeFileSync(join(workspace,'ts-create-menu-cancelled'),'ok')
    await waitCommandStep('TS creation selected curve ready')
    const handles=frame.locator('.overlay-bezier-handle')
    await handles.first().waitFor({state:'visible',timeout:5000})
    const handlePositions=()=>handles.evaluateAll(els=>els.map(el=>{const line=el.querySelector('line'),point=el.querySelector('circle');return [line.getAttribute('x1'),line.getAttribute('y1'),point.getAttribute('cx'),point.getAttribute('cy')].join(',')}).sort())
    const beforeHandles=await handlePositions()
    assert.ok(beforeHandles.length>0)
    await canvas.focus();await window.keyboard.press('F1')
    const picker=window.locator('.quick-input-widget:visible')
    await picker.locator('input').fill('>nuinuiCAD: Create Coordinate Points')
    await picker.getByText('nuinuiCAD: Create Coordinate Points',{exact:true}).first().waitFor({state:'visible',timeout:5000})
    await window.keyboard.press('Enter')
    await mode.waitFor({state:'attached',timeout:5000})
    await handles.first().waitFor({state:'detached',timeout:5000})
    writeFileSync(join(workspace,'ts-create-palette-started'),'ok')
    await waitCommandStep('TS creation palette confirmed')
    const finish=frame.locator('[data-canvas-mode-chrome=true]').getByRole('button',{name:'Finish',exact:true})
    // Verify the original Finish actionability before touching the Layer
    // panel, then prove the separate move grip also accepts a real click.
    await finish.click({trial:true,timeout:5000})
    await frame.getByRole('button',{name:'Move Layers panel',exact:true}).click({timeout:5000})
    await mode.waitFor({state:'attached',timeout:5000})
    await finish.click({timeout:5000})
    await mode.waitFor({state:'detached',timeout:5000})
    await handles.first().waitFor({state:'visible',timeout:5000})
    assert.deepEqual(await handlePositions(),beforeHandles)
    writeFileSync(join(workspace,'ts-create-palette-finished'),'ok')
  }
  if(finiteCold){
    const chord=direction=>window.keyboard.press((process.platform==='darwin'?'Meta':'Control')+'+Shift+'+(direction==='Forward'?'.':','))
    const physical=async(direction,name)=>{
      await waitCommandStep('finite cold key '+direction+' '+name)
      await window.evaluate(direction=>{
        const events=[],listener=event=>{if(event.code===(direction==='Forward'?'Period':'Comma')&&event.shiftKey&&(event.metaKey||event.ctrlKey))events.push({at:performance.timeOrigin+performance.now(),trusted:event.isTrusted,sourceFocus:!!document.activeElement?.closest('.monaco-editor')})}
        window.addEventListener('keydown',listener,true);window.__finiteKey={events,listener}
      },direction)
      await chord(direction)
      const events=await window.evaluate(()=>{const {events,listener}=window.__finiteKey;window.removeEventListener('keydown',listener,true);delete window.__finiteKey;return events})
      assert.equal(events.length,1);assert.ok(events[0].trusted&&events[0].sourceFocus)
      const file=join(workspace,'finite-key-'+direction+'-'+name+'.json');writeFileSync(file+'.tmp',JSON.stringify(events));renameSync(file+'.tmp',file)
    }
    await physical('Forward','p');await physical('Backward','p');await physical('Forward','mode')
    const ja=process.env.NUI_TS_NUMERIC_LOCALE==='ja',forward='nuinuiCAD: '+(ja?'ソース値を次へ進める':'Step Source Value Forward')
    await waitCommandStep('finite cold palette Forward enabled')
    await window.keyboard.press('F1')
    const palette=window.locator('.quick-input-widget:visible')
    await palette.locator('input').fill('>'+forward)
    try{await palette.getByText(forward,{exact:true}).first().waitFor({state:'visible',timeout:5000})}catch(error){console.log('finite cold actual Palette diagnostic',JSON.stringify(await palette.evaluate(el=>({text:el.innerText,input:el.querySelector('input')?.value,focused:document.activeElement?.className}))));await window.screenshot({path:join(scratch,'finite-cold-palette-failure.png')});throw error}
    await window.keyboard.press('Enter');await physical('Forward','ordinary')
    if(process.env.NUI_TS_FINITE_VISUAL_RETAIN==='1'){
      await waitCommandStep('finite choice visual baseline ready')
      const prior=JSON.parse(readFileSync(join(workspace,'finite-choice-visual.json'),'utf8'))
      const canvas=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame').locator('canvas')
      await beginNativeSourceVisual(canvas,prior,'guide')
      writeFileSync(join(workspace,'finite-choice-visual-started'),'ok')
    }
    await waitCommandStep('finite cold context Backward p')
    await window.keyboard.press('Shift+F10')
    const menu=window.locator('.monaco-menu:visible'),group=menu.getByText('nuinuiCAD',{exact:true}).first()
    await group.waitFor({state:'visible',timeout:10000})
    const row=group.locator('xpath=ancestor::*[@role="menuitem"][1]');await row.hover();await row.click({delay:150})
    const item=menu.getByText(ja?'ソース値を前へ戻す':'Step Source Value Backward',{exact:true}).first();await item.waitFor({state:'visible',timeout:10000})
    await item.locator('xpath=ancestor::*[@role="menuitem"][1]').click({delay:150});await menu.first().waitFor({state:'hidden',timeout:10000})
    if(process.env.NUI_TS_FINITE_VISUAL_RETAIN==='1'){
      await waitCommandStep('finite choice visual accepted')
      const canvas=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame').locator('canvas')
      const evidence=await finishNativeSourceVisual(canvas)
      writeFileSync(join(workspace,'finite-choice-visual-evidence.json'),JSON.stringify(evidence,null,2));assertNativeSourceVisual(evidence)
      writeFileSync(join(workspace,'finite-choice-visual-done'),'ok')
    }
    await visibleHistoryPair('finiteChoice')
    await waitCommandStep('finite cold key Forward diagnostic');await chord('Forward')
    await waitCommandStep('finite cold key Forward diagnostic current Canvas');await chord('Forward')
    await physical('Forward','namedExtract');await physical('Backward','namedExtract')
    await physical('Forward','typedExtract');await physical('Forward','broadExtract')
    await physical('Forward','fixedExtract');await physical('Forward','aliasExtract');await physical('Forward','aliasBroad')

  }
  if(testScenario==='curveSideStep'&&!finiteCold){
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame')
    const canvas=frame.locator('canvas'),rings=frame.locator('[data-draggable-point]')
    await waitCommandStep('TS curve-side rings')
    await rings.first().waitFor({state:'visible',timeout:5000})
    assert.deepEqual(await rings.evaluateAll(els=>els.map(el=>el.getAttribute('data-draggable-point'))),[JSON.stringify(['normal'])])
    const circle=frame.locator('text[data-element-identity]').filter({hasText:/^zero$/}).first()
    await circle.waitFor({state:'visible',timeout:5000})
    const p=await circle.evaluate(el=>({x:Number(el.getAttribute('x'))-8,y:Number(el.getAttribute('y'))+8}))
    const box=await canvas.boundingBox();assert.ok(box)
    await window.mouse.move(box.x+p.x,box.y+p.y);await window.mouse.down()
    await window.mouse.move(box.x+p.x+20,box.y+p.y+15,{steps:4});await window.mouse.up()
    writeFileSync(join(workspace,'ts-curve-side-pointer'),'ok')
    if(process.env.NUI_TS_CURVE_CHOICE_TEST!=='1')for(const [surface,direction] of [['palette','Forward'],['palette','Backward'],['context','Forward'],['context','Backward']]){
      await waitCommandStep('TS Step '+surface+' '+direction)
      const label='Step Source Value '+direction
      if(surface==='palette'){
        await window.keyboard.press('F1')
        const palette=window.locator('.quick-input-widget:visible')
        await palette.locator('input').fill('>nuinuiCAD: '+label)
        await palette.getByText('nuinuiCAD: '+label,{exact:true}).first().waitFor({state:'visible',timeout:5000})
        await window.keyboard.press('Enter')
      }else{
        const menu=window.locator('.monaco-menu:visible')
        const group=menu.getByText('nuinuiCAD',{exact:true}).first()
        await group.waitFor({state:'visible',timeout:10000})
        const row=group.locator('xpath=ancestor::*[@role="menuitem"][1]')
        await row.hover();await row.click({delay:150})
        const item=menu.getByText(label,{exact:true}).first()
        await item.waitFor({state:'visible',timeout:10000})
        await item.locator('xpath=ancestor::*[@role="menuitem"][1]').click({delay:150})
        await menu.first().waitFor({state:'hidden',timeout:10000})
      }
    }
    if(process.env.NUI_TS_CURVE_CHOICE_TEST==='1'){
      const chord=direction=>window.keyboard.press((process.platform==='darwin'?'Meta':'Control')+'+Shift+'+(direction==='Forward'?'.':','))
      for(const direction of ['Forward','Backward']){
        await waitCommandStep('TS finite choice key '+direction+' fixed')
        assert.ok(await window.evaluate(()=>!!document.activeElement?.closest('.monaco-editor')),'physical Source focus')
        await chord(direction)
      }
      await waitCommandStep('TS finite choice palette Forward convex')
      await window.keyboard.press('F1')
      const palette=window.locator('.quick-input-widget:visible')
      const forward='nuinuiCAD: Step Source Value Forward'
      await palette.locator('input').fill('>'+forward)
      try{await palette.getByText(forward,{exact:true}).first().waitFor({state:'visible',timeout:5000})}catch(error){console.log('finite actual Palette diagnostic',JSON.stringify(await palette.evaluate(el=>({text:el.innerText,input:el.querySelector('input')?.value,focused:document.activeElement?.className}))));await window.screenshot({path:join(scratch,'finite-palette-failure.png')});throw error}
      await window.keyboard.press('Enter')
      await waitCommandStep('TS finite choice context Backward convex')
      await window.keyboard.press('Shift+F10')
      const menu=window.locator('.monaco-menu:visible'),group=menu.getByText('nuinuiCAD',{exact:true}).first()
      await group.waitFor({state:'visible',timeout:10000})
      const row=group.locator('xpath=ancestor::*[@role="menuitem"][1]')
      await row.hover();await row.click({delay:150})
      const item=menu.getByText('Step Source Value Backward',{exact:true}).first()
      await item.waitFor({state:'visible',timeout:10000})
      await item.locator('xpath=ancestor::*[@role="menuitem"][1]').click({delay:150})
      await menu.first().waitFor({state:'hidden',timeout:10000})
    }
    if(process.env.NUI_TS_CURVE_CHOICE_TEST!=='1'){
      await waitCommandStep('TS Step formula native menu')
      const menu=window.locator('.monaco-menu:visible')
      const group=menu.getByText('nuinuiCAD',{exact:true}).first()
      await group.waitFor({state:'visible',timeout:10000})
      const row=group.locator('xpath=ancestor::*[@role="menuitem"][1]')
      await row.hover();await row.click({delay:150})
      // The submenu itself must be open, not just a missing text search.
      await menu.getByText('Reveal in Canvas',{exact:true}).first().waitFor({state:'visible',timeout:10000})
      assert.equal(await menu.getByText('Step Source Value Forward',{exact:true}).count(),0)
      assert.equal(await menu.getByText('Step Source Value Backward',{exact:true}).count(),0)
      await window.keyboard.press('Escape');await window.keyboard.press('Escape')
      await menu.first().waitFor({state:'hidden',timeout:10000})
      writeFileSync(join(workspace,'ts-curve-side-formula-menu'),'ok')
    }
  }
  if(testScenario==='tangentDrag'){
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame')
    const canvas=frame.locator('canvas'),rings=frame.locator('[data-draggable-point]')
    await waitCommandStep('TS tangent rings')
    // Keep a bounded native input trace for guide failures. Losing capture
    // or a modifier mid-gesture is distinct from failing to paint the guide.
    await canvas.evaluate(el=>{
      const doc=el.ownerDocument,events=el.__dragEvents=[]
      for(const type of ['pointerdown','pointermove','pointerup','lostpointercapture','blur','keyup']){
        doc.defaultView.addEventListener(type,event=>{
          events.push([type,event.target?.tagName,event.clientX,event.clientY,event.buttons,event.shiftKey,doc.hasFocus()])
          if(events.length>16)events.shift()
        },true)
      }
    })
    const expected=['left','right','free','ray','circle','defaultAngle'].map(name=>JSON.stringify([name])).sort()
    const deadline=Date.now()+15000
    let paths=[]
    do{paths=await rings.evaluateAll(els=>els.map(el=>el.getAttribute('data-draggable-point')).sort());if(JSON.stringify(paths)===JSON.stringify(expected))break;await new Promise(r=>setTimeout(r,30))}while(Date.now()<deadline)
    assert.deepEqual(paths,expected)
    writeFileSync(join(workspace,'ts-tangent-rings'),'ok')
    await waitCommandStep('TS tangent rings hidden');await rings.first().waitFor({state:'detached'})
    const center=async name=>frame.locator('text[data-element-identity]').filter({hasText:new RegExp('^'+name+'$')}).evaluate(el=>({x:Number(el.getAttribute('x'))-8,y:Number(el.getAttribute('y'))+8}))
    for(const [name,pointName,dx,dy,shift,guide] of [['free','free',24,-18,true,'axis'],['ray','ray',20,-10,true,'ray'],['circle','circle',18,-12,false,'circle'],['defaultAngle','defaultAngle',18,-24,false,'ray'],['cancel','ray',20,-10,false,'ray'],['blur','ray',20,-10,false,'ray']]){
      await waitCommandStep('TS tangent '+name)
      await window.bringToFront();await canvas.focus()
      await waitForCanvasInput(canvas)
      const point=await center(pointName),box=await canvas.boundingBox();assert.ok(box)
      if(shift)await window.keyboard.down('Shift')
      try{
        await window.mouse.move(box.x+point.x,box.y+point.y)
        await window.mouse.down()
        assert.ok(await canvas.evaluate(el=>el.ownerDocument.activeElement===el&&el.hasPointerCapture(1)),
          'Canvas captured the mouse before dragging '+name)
        await window.mouse.move(box.x+point.x+dx,box.y+point.y+dy,{steps:6})
        assert.equal(await canvas.evaluate(el=>getComputedStyle(el).cursor),'grabbing','drag threshold crossed for '+name)
        const locus=guide==='axis'?frame.locator('[data-point-drag-axis-guide="x"]'):frame.locator('[data-mixed-polar-drag-guide="'+guide+'"] '+(guide==='circle'?'circle':'line'))
        try{await locus.waitFor({state:'attached',timeout:5000})}catch(error){
          console.log('Tangent guide diagnostic',name,JSON.stringify(await canvas.evaluate(el=>({
            events:el.__dragEvents,captured:el.hasPointerCapture(1),cursor:getComputedStyle(el).cursor,
            status:el.ownerDocument.querySelector('header')?.textContent
          }))))
          throw error
        }
        const ink=await locus.evaluate(el=>({stroke:getComputedStyle(el).stroke,opacity:Number(getComputedStyle(el).opacity),width:Number.parseFloat(getComputedStyle(el).strokeWidth)}))
        assert.notEqual(ink.stroke,'none');assert.ok(ink.opacity>0&&ink.width>0)
        if(guide!=='axis')assert.equal(await frame.locator('[data-point-drag-axis-guide]').count(),0)
        writeFileSync(join(workspace,'ts-tangent-'+name+'-guide'),'ok')
        await waitCommandStep('TS tangent '+name+' frame')
        if(name!=='blur')assert.equal(await canvas.evaluate(el=>getComputedStyle(el).cursor),'grabbing')
        if(name==='cancel')await window.keyboard.press('Escape')
        if(name==='blur')await waitCommandStep('TS tangent blur source focused')
        await window.mouse.up()
        assert.notEqual(await canvas.evaluate(el=>getComputedStyle(el).cursor),'grabbing')
      }finally{if(shift)await window.keyboard.up('Shift')}
      await frame.locator('[data-point-drag-axis-lock-feedback], [data-mixed-polar-drag-guide]').first().waitFor({state:'detached'})
      writeFileSync(join(workspace,'ts-tangent-'+name),'ok')
    }
  }
  if(testScenario==='stationDrag'){
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame')
    const canvas=frame.locator('canvas'),rings=frame.locator('[data-draggable-point]')
    await waitCommandStep('TS station rings')
    const expected=['a','b','c','d','e','f','distance','ratio','division','fast'].map(name=>JSON.stringify([name])).sort()
    const deadline=Date.now()+15000
    let paths=[]
    do{paths=await rings.evaluateAll(els=>els.map(el=>el.getAttribute('data-draggable-point')).sort());if(JSON.stringify(paths)===JSON.stringify(expected))break;await new Promise(r=>setTimeout(r,30))}while(Date.now()<deadline)
    assert.deepEqual(paths,expected)
    writeFileSync(join(workspace,'ts-station-rings'),'ok')
    await waitCommandStep('TS station rings hidden');await rings.first().waitFor({state:'detached'})
    const center=async name=>frame.locator('text[data-element-identity]').filter({hasText:new RegExp('^'+name+'$')}).evaluate(el=>({x:Number(el.getAttribute('x'))-8,y:Number(el.getAttribute('y'))+8}))
    for(const [name,pointName,dx,dy,shift] of [['distance','distance',18,-24,true],['ratio','ratio',-18,24,true],['division','division',18,24,false],['fast','fast',30,0,false],['cancel','distance',18,-24,false],['blur','distance',18,-24,false],...(process.env.NUI_TS_PRIVATE_BETWEEN==='1'?[['stale','distance',18,-24,false]]:[])]){
      await waitCommandStep('TS station '+name)
      await window.bringToFront();await canvas.focus()
      const point=await center(pointName),box=await canvas.boundingBox();assert.ok(box)
      await window.mouse.move(box.x+point.x,box.y+point.y)
      if(shift)await window.keyboard.down('Shift')
      try{
        await window.mouse.down();await window.mouse.move(box.x+point.x+dx,box.y+point.y+dy,{steps:6})
        if(name==='fast'){
          // Clamp at the endpoint then reverse before waiting for any
          // preparation or frame, and deliver the last release immediately.
          await window.mouse.move(box.x+point.x+dx-10,box.y+point.y)
          await window.mouse.up()
          writeFileSync(join(workspace,'ts-station-'+name),'ok')
          continue
        }
        await waitCommandStep('TS station '+name+' frame')
        assert.equal(await frame.locator('[data-point-drag-axis-lock-feedback], [data-mixed-polar-drag-guide]').count(),0)
        if(name==='cancel')await window.keyboard.press('Escape')
        if(name==='blur')await waitCommandStep('TS station blur source focused')
        await window.mouse.up()
      }finally{if(shift)await window.keyboard.up('Shift')}
      writeFileSync(join(workspace,'ts-station-'+name),'ok')
    }
  }
  if(testScenario==='polarDrag'){
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame')
    const canvas=frame.locator('canvas'),rings=frame.locator('[data-draggable-point]')
    const markerNames=async()=>rings.evaluateAll(els=>els.map(el=>el.getAttribute('data-draggable-point')).sort())
    await waitCommandStep('TS polar rings')
    const expected=['origin','anchor','free','ray','circle','negative','signed','signRay'].map(name=>JSON.stringify([name])).sort()
    const deadline=Date.now()+15000
    let paths=[]
    do{paths=await markerNames();if(JSON.stringify(paths)===JSON.stringify(expected))break;await new Promise(r=>setTimeout(r,30))}while(Date.now()<deadline)
    assert.deepEqual(paths,expected)
    writeFileSync(join(workspace,'ts-polar-rings'),'ok')
    await waitCommandStep('TS polar rings hidden');await rings.first().waitFor({state:'detached'})
    const center=async name=>frame.locator('text[data-element-identity]').filter({hasText:new RegExp('^'+name+'$')}).evaluate(el=>({x:Number(el.getAttribute('x'))-8,y:Number(el.getAttribute('y'))+8}))
    for(const [name,dx,dy,shift,guide] of [['free',32,-6,true,'axis'],['ray',60,-24,true,'ray'],['circle',10,-20,false,'circle'],['negative',-15,12,false,'ray'],['signed',25,3,true,'axis'],['signRay',-20,10,false,'ray'],['cancel',20,-24,false,'ray'],['blur',20,-24,false,'ray']]){
      await waitCommandStep('TS polar '+name)
      await window.bringToFront();await canvas.focus()
      assert.ok(await canvas.evaluate(el=>el.ownerDocument.hasFocus()&&el.ownerDocument.activeElement===el))
      const point=await center(name==='cancel'||name==='blur'?'ray':name),box=await canvas.boundingBox();assert.ok(box)
      await window.mouse.move(box.x+point.x,box.y+point.y)
      if(shift)await window.keyboard.down('Shift')
      try{
        await window.mouse.down();await window.mouse.move(box.x+point.x+dx,box.y+point.y+dy,{steps:8})
        const locus=guide==='axis'?frame.locator('[data-point-drag-axis-guide="x"]'):frame.locator('[data-mixed-polar-drag-guide="'+guide+'"] '+(guide==='circle'?'circle':'line'))
        // Horizontal and vertical SVG guides can have an exact zero bbox;
        // the stroke, rather than the line's bounding box, is the oracle.
        await locus.waitFor({state:'attached',timeout:5000})
        const ink=await locus.evaluate(el=>({stroke:getComputedStyle(el).stroke,opacity:Number(getComputedStyle(el).opacity),width:Number.parseFloat(getComputedStyle(el).strokeWidth)}))
        assert.notEqual(ink.stroke,'none');assert.ok(ink.opacity>0&&ink.width>0)
        if(guide!=='axis')assert.equal(await frame.locator('[data-point-drag-axis-guide]').count(),0)
        writeFileSync(join(workspace,'ts-polar-'+name+'-guide'),'ok')
        await waitCommandStep('TS polar '+name+' frame')
        if(name==='cancel')await window.keyboard.press('Escape')
        if(name==='blur')await waitCommandStep('TS polar blur source focused')
        await window.mouse.up()
      }finally{if(shift)await window.keyboard.up('Shift')}
      await frame.locator('[data-point-drag-axis-lock-feedback], [data-mixed-polar-drag-guide]').first().waitFor({state:'detached'})
      writeFileSync(join(workspace,'ts-polar-'+name),'ok')
    }
  }
  if(testScenario==='legacyCartesian'){
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame')
    const canvas=frame.locator('canvas')
    const label=frame.locator('text[data-element-identity]').filter({hasText:/^free$/})
    await waitCommandStep('legacy Cartesian ready')
    await label.waitFor({state:'visible'})
    const center=async()=>label.evaluate(el=>({x:Number(el.getAttribute('x'))-8,y:Number(el.getAttribute('y'))+8}))
    const gesture=async(dx,dy,initialShift)=>{
      const p=await center(),box=await canvas.boundingBox();assert.ok(box)
      await window.mouse.move(box.x+p.x,box.y+p.y)
      if(initialShift)await window.keyboard.down('Shift')
      try{
        await window.mouse.down()
        if(!initialShift)await window.keyboard.down('Shift')
        await window.mouse.move(box.x+p.x+dx,box.y+p.y+dy,{steps:8})
        await window.mouse.up()
      }finally{await window.keyboard.up('Shift')}
    }
    // The legacy host may refit after source edits. Compare the actual
    // free point against two unchanged world anchors, not old pixels.
    const anchorCenter=async name=>frame.locator('text[data-element-identity]').filter({hasText:new RegExp('^'+name+'$')}).evaluate(el=>({x:Number(el.getAttribute('x'))-8,y:Number(el.getAttribute('y'))+8}))
    const checkLegacyWorld=async step=>{
      const expected=readFileSync(log,'utf8').trim().split('\n').map(JSON.parse).find(row=>row.step===step).coords
      const deadline=Date.now()+8000;let world
      do{
        const p=await center(),base=await anchorCenter('base'),anchor=await anchorCenter('anchor')
        world={x:(p.x-base.x)*40/(anchor.x-base.x),y:(p.y-base.y)*40/(anchor.y-base.y)}
        if(Math.abs(world.x-expected.x)<.11&&Math.abs(world.y-expected.y)<.11)return
        await new Promise(r=>setTimeout(r,30))
      }while(Date.now()<deadline)
      assert.fail('Legacy viewport projection '+JSON.stringify({world,expected}))
    }
    await gesture(28,6,false)
    writeFileSync(join(workspace,'legacy-cartesian-x-moved'),'ok')
    await waitCommandStep('legacy Cartesian horizontal')
    await checkLegacyWorld('legacy Cartesian horizontal')
    await gesture(5,-30,true)
    writeFileSync(join(workspace,'legacy-cartesian-y-moved'),'ok')
    await waitCommandStep('legacy Cartesian vertical')
    await checkLegacyWorld('legacy Cartesian vertical')
    writeFileSync(join(workspace,'legacy-cartesian-visual-verified'),'ok')
    if(process.env.NUI_TS_LEGACY_HISTORY_PHYSICAL==='1')for(const [tag,operation] of [['undo-one','undo'],['undo-two','undo'],['redo-one','redo'],['redo-two','redo']]){
      await waitCommandStep('legacy native history '+tag)
      const box=await canvas.boundingBox();assert.ok(box)
      await window.mouse.click(box.x+20,box.y+box.height-20)
      const legacyViewport=frame.locator('[data-canvas-viewport=true]');assert.ok(await legacyViewport.evaluate(el=>el.ownerDocument.activeElement===el&&el.ownerDocument.hasFocus()),'actual legacy native Canvas viewport focus')
      await window.keyboard.press(process.platform==='darwin'?(operation==='undo'?'Meta+z':'Meta+Shift+z'):(operation==='undo'?'Control+z':'Control+y'))
      writeFileSync(join(workspace,'legacy-history-'+tag),'ok')
      await waitCommandStep('legacy native history verified '+tag);await checkLegacyWorld('legacy native history verified '+tag);writeFileSync(join(workspace,'legacy-history-visual-'+tag),'ok')
    }
    // The same registered real Host now exercises TS Cartesian input.
    await waitCommandStep('TS Cartesian ready')
    const rings=frame.locator('[data-draggable-point]')
    const expectedRings=['anchor','fixedX','fixedY','free','origin'].map(name=>JSON.stringify([name])).sort()
    const ringDeadline=Date.now()+15000
    let paths=[]
    do{
      paths=(await rings.evaluateAll(els=>els.map(el=>el.getAttribute('data-draggable-point')))).sort()
      if(JSON.stringify(paths)===JSON.stringify(expectedRings))break
      await new Promise(r=>setTimeout(r,30))
    }while(Date.now()<ringDeadline)
    assert.deepEqual(paths,expectedRings,'partial Cartesian points have native draggable rings; both-fixed point does not')
    writeFileSync(join(workspace,'ts-cartesian-rings'),'ok')
    await waitCommandStep('TS Cartesian rings hidden')
    await rings.first().waitFor({state:'detached'})
    const feedback=frame.locator('[data-point-drag-axis-lock-feedback]')
    await canvas.evaluate(el=>{
      const win=el.ownerDocument.defaultView
      win.__cartesianEvents=[]
      for(const name of ['pointerdown','pointerup','pointercancel','gotpointercapture','lostpointercapture','focusin','focusout','blur','keydown','keyup'])win.addEventListener(name,e=>{
        if((name==='keydown'||name==='keyup')&&e.key!=='Shift')return
        win.__cartesianEvents.push({name,target:e.target?.tagName??'window',related:e.relatedTarget?.tagName,active:el.ownerDocument.activeElement?.tagName,shift:e.shiftKey,buttons:e.buttons,pointer:e.pointerId,at:Date.now()})
      },true)
    })
    const pointCenter=async name=>frame.locator('text[data-element-identity]').filter({hasText:new RegExp('^'+name+'$')}).evaluate(el=>({x:Number(el.getAttribute('x'))-8,y:Number(el.getAttribute('y'))+8}))
    const tsGesture=async(name,dx,dy,modifier)=>{
      // Source commits may finish with focus on the workbench editor.
      // Establish the actual Canvas keyboard target before holding Shift,
      // just as a user starting a new Canvas gesture does.
      await window.bringToFront()
      await canvas.focus()
      assert.ok(await canvas.evaluate(el=>el.ownerDocument.hasFocus()&&el.ownerDocument.activeElement===el),'Cartesian Canvas has actual window and DOM focus before modifier')
      const p=await pointCenter(name),box=await canvas.boundingBox();assert.ok(box)
      await window.mouse.move(box.x+p.x,box.y+p.y)
      if(modifier==='initial')await window.keyboard.down('Shift')
      try{
        await window.mouse.down()
        if(modifier==='release')await window.keyboard.down('Shift')
        await window.mouse.move(box.x+p.x+dx,box.y+p.y+dy,{steps:8})
        await feedback.waitFor({state:'visible',timeout:5000})
        if(modifier==='during'){
          await feedback.locator('[data-point-drag-axis-guide]').waitFor({state:'detached'})
          await waitCommandStep('TS Cartesian fixed stall preview')
          await window.keyboard.down('Shift')
        }
        if(modifier){
          const guide=feedback.locator('[data-point-drag-axis-guide="'+(Math.abs(dx)>=Math.abs(dy)?'x':'y')+'"]')
          // An SVG horizontal/vertical line has a zero-dimensional bounding
          // axis. Prove its actual visible stroke, not a nonzero CSS box.
          await guide.waitFor({state:'attached',timeout:5000})
          const ink=await guide.evaluate(el=>({stroke:getComputedStyle(el).stroke,opacity:Number(getComputedStyle(el).opacity),width:Number.parseFloat(getComputedStyle(el).strokeWidth)}))
          assert.notEqual(ink.stroke,'none');assert.ok(ink.opacity>0&&ink.width>0)
          if(modifier==='release'){
            await window.keyboard.up('Shift')
            await feedback.locator('[data-point-drag-axis-guide]').waitFor({state:'detached'})
            assert.ok(await canvas.evaluate(el=>el.ownerDocument.hasFocus()&&el.ownerDocument.activeElement===el&&el.hasPointerCapture(1)),'Shift release preserves Canvas focus and pointer capture')
          }
        }
        await window.mouse.up()
      }finally{if(modifier&&modifier!=='release')await window.keyboard.up('Shift')}
      await feedback.waitFor({state:'detached'})
      console.log('Cartesian pointer events '+name,JSON.stringify(await canvas.evaluate(el=>el.ownerDocument.defaultView.__cartesianEvents.splice(0))))
    }
    for(const [marker,name,dx,dy,modifier] of [
      ['horizontal','free',28,6,'initial'],['release','free',6,-28,'release'],
      ['fixed stall','fixedX',28,6,'during'],['fixed vertical','fixedX',5,-30,'initial'],
      ['grid fixed Y','fixedY',32,-12,undefined]
    ]){
      await waitCommandStep('TS Cartesian '+marker)
      await tsGesture(name,dx,dy,modifier)
      writeFileSync(join(workspace,'ts-cartesian-'+marker.replaceAll(' ','-')),'ok')
    }
    for(const action of ['cancel','blur']){
      await waitCommandStep('TS Cartesian '+action)
      const p=await pointCenter('fixedX'),box=await canvas.boundingBox();assert.ok(box)
      await window.mouse.move(box.x+p.x,box.y+p.y)
      await window.mouse.down()
      try{
        await window.mouse.move(box.x+p.x+3,box.y+p.y-42,{steps:8})
        await waitCommandStep('TS Cartesian '+action+' frame')
        if(action==='cancel')await window.keyboard.press('Escape')
        await feedback.waitFor({state:'detached'})
      }finally{await window.mouse.up()}
      writeFileSync(join(workspace,'ts-cartesian-'+action),'ok')
    }

  }
  if(['nestedRecord','styleNested','layerNested'].includes(testScenario)){
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame')
    if(['styleNested','layerNested'].includes(testScenario)){
      await waitCommandStep('style pixels ready')
      const record=readFileSync(log,'utf8').split('\n').filter(Boolean).map(line=>JSON.parse(line)).find(row=>row.step==='style pixels ready')
      const {viewport,size}=record.view,canvas=frame.locator('canvas')
      for(const [y,color] of [[0,[204,51,17]],[30,[0,85,170]]]){
        const screen={x:size.width/2+viewport.panX+20*viewport.zoom,y:size.height/2+viewport.panY-y*viewport.zoom}
        const pixels=await canvas.evaluate((el,p)=>{const dpr=el.width/el.clientWidth,ctx=el.getContext('2d');return Array.from(ctx.getImageData(Math.round(p.x*dpr)-2,Math.round(p.y*dpr)-2,5,5).data)},screen)
        assert.ok(Array.from({length:25},(_,i)=>pixels.slice(i*4,i*4+3)).some(rgb=>rgb.every((v,i)=>Math.abs(v-color[i])<=3)),`Style pixel ${y} ${color}: ${pixels}`)
      }
      writeFileSync(join(workspace,'style-pixels-verified'),'ok')
    }
    const popup=frame.locator('.canvas-overlap-candidate-menu--ordinary')
    await waitCommandStep('nested public overlapping instances')
    await popup.getByText('front.cutting.outline.top',{exact:true}).waitFor()
    await popup.getByText('other.cutting.outline.top',{exact:true}).click()
    if(testScenario==='layerNested'){
      await waitCommandStep('layer panel ready')
      const panel=frame.locator('.canvas-layer-panel'),canvas=frame.locator('canvas').first()
      await panel.waitFor({state:'visible'})
      const group=panel.getByRole('checkbox',{name:'Show all layers named cut'})
      const initial=readFileSync(log,'utf8').split('\n').filter(Boolean).map(line=>JSON.parse(line)).find(row=>row.step==='layer panel ready')
      const {viewport,size}=initial.view
      const pixel=async(y,color,expected)=>{
        const p={x:size.width/2+viewport.panX+10*viewport.zoom,y:size.height/2+viewport.panY-y*viewport.zoom}
        const pixels=await canvas.evaluate((el,p)=>{const dpr=el.width/el.clientWidth;return Array.from(el.getContext('2d').getImageData(Math.round(p.x*dpr)-1,Math.round(p.y*dpr)-1,3,3).data)},p)
        assert.equal(Array.from({length:9},(_,i)=>pixels.slice(i*4,i*4+3)).some(rgb=>rgb.every((v,i)=>Math.abs(v-color[i])<=4)),expected,JSON.stringify({y,expected,pixels}))
      }
      const marker=name=>writeFileSync(join(workspace,'layer-panel-'+name),'ok')
      const waitPaint=()=>canvas.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
      const red=[204,51,17],blue=[0,85,170],green=[68,170,102]
      await group.waitFor();assert.equal(await group.isChecked(),true)
      await pixel(0,red,true);await pixel(20,red,true);await pixel(40,blue,true);await pixel(60,red,true);await pixel(80,green,true)
      await group.click();await waitPaint();assert.equal(await group.isChecked(),false)
      await pixel(0,red,false);await pixel(20,red,false);await pixel(40,blue,true);await pixel(60,red,false);await pixel(80,green,false)
      assert.equal(await canvas.evaluate(el=>el.ownerDocument.activeElement===el),true)
      await canvas.hover({position:{x:size.width/2+viewport.panX+10*viewport.zoom,y:size.height/2+viewport.panY}})
      await waitPaint()
      assert.equal(await frame.locator('.overlay-element-identity-hovered').count(),0,'hidden Layer does not hover')
      marker('group-hidden');await waitCommandStep('layer hidden hit rejected')
      assert.equal(await group.isChecked(),false,'hidden Layer override survives an accepted unrelated Source edit')
      await pixel(80,green,false)
      await group.click();await waitPaint();assert.equal(await group.isChecked(),true)
      await pixel(80,green,true)
      await panel.getByRole('button',{name:'Individual layers for cut'}).click()
      const left=panel.getByRole('checkbox',{name:'Show layer left.cut'})
      const right=panel.getByRole('checkbox',{name:'Show layer right.cut'})
      await left.waitFor();await left.focus();await window.keyboard.press('Space');await waitPaint()
      assert.equal(await left.isChecked(),false);assert.equal(await right.isChecked(),true)
      assert.equal(await group.evaluate(el=>el.indeterminate),true)
      assert.equal(await left.evaluate(el=>el.ownerDocument.activeElement===el),true)
      await pixel(0,red,false);await pixel(20,red,true)
      await panel.getByText('left.cut',{exact:true}).click({button:'right'})
      await frame.getByRole('menuitem',{name:'Restore Source visibility for left.cut'}).click()
      await waitPaint();assert.equal(await left.isChecked(),true);await pixel(0,red,true)
      marker('reset');await waitCommandStep('layer panel source navigation ready')
      await panel.getByText('right.cut',{exact:true}).click({button:'right'})
      await frame.getByRole('menuitem',{name:'Go to Layer Definition'}).click()
      await waitCommandStep('layer panel definition current')
      await panel.getByText('right.cut',{exact:true}).click({button:'right'})
      await frame.getByRole('menuitem',{name:'Go to Layer Assignment'}).click()
      await waitCommandStep('layer panel assignment current')
      await panel.locator('.canvas-layer-named-header').getByText('cut',{selector:'.canvas-layer-name',exact:true}).click({button:'right'})
      await frame.getByRole('menuitem',{name:'Go to Layer Definition'}).click()
      const picker=window.locator('.quick-input-widget:visible')
      const target=readFileSync(log,'utf8').split('\n').filter(Boolean).map(line=>JSON.parse(line)).find(row=>row.step==='layer panel assignment current').rootLabel
      const choice=picker.getByText(target,{exact:true})
      await choice.waitFor()
      assert.equal(await picker.locator('.quick-input-list .monaco-list-row').count(),2,'same declaration in two instances appears only once')
      await choice.click()
      await waitCommandStep('layer hidden reveal ready')
      await group.click()
      await waitPaint()
      assert.equal(await group.isChecked(),false)
      marker('reveal-hide')
      await waitCommandStep('layer hidden reveal visible')
      const revealOverlay=frame.locator('canvas[data-immutable-geometry-reveal]')
      await revealOverlay.waitFor({state:'visible'})
      await frame.locator('text[data-immutable-geometry-reveal-name]').getByText('third',{exact:true}).waitFor()
      await canvas.focus();await window.keyboard.press('Escape')
      await revealOverlay.waitFor({state:'detached'})
      assert.equal(await group.isChecked(),false,'temporary Reveal never unhides a Layer')
      marker('reveal-cleared')
      await waitCommandStep('layer hidden point reveal visible')
      await revealOverlay.waitFor({state:'visible'})
      await frame.locator('text[data-immutable-geometry-reveal-name]').getByText('hiddenPoint',{exact:true}).waitFor()
      await canvas.focus()
      await window.keyboard.press('Escape')
      await revealOverlay.waitFor({state:'detached'})
      assert.equal(await group.isChecked(),false,'temporary Point Reveal never unhides a Layer')
      marker('reveal-point-cleared')
    }
  }
  if(testScenario==='fillInterior'){
    await waitCommandStep('legacy fill witness ready')
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame')
    const viewport=frame.locator('[data-canvas-viewport]')
    const canvas=viewport.locator('canvas').first()
    const label=frame.locator('text[data-element-identity]').filter({hasText:/^Outline$/})
    await label.waitFor()
    await frame.locator('[data-command-id="fitDrawing"]').click()
    const box=await viewport.boundingBox()
    const center={x:box.width/2,y:box.height/2}
    const painted=async()=>canvas.evaluate((el,p)=>{const dpr=el.width/el.clientWidth;return Array.from(el.getContext('2d').getImageData(Math.round(p.x*dpr),Math.round(p.y*dpr),1,1).data)},center)
    const deadline=Date.now()+5000
    while(!(await painted()).slice(0,3).every((v,i)=>Math.abs(v-[204,51,17][i])<=3)){
      if(Date.now()>deadline)throw Error('Legacy filled center pixel was not painted: '+await painted())
      await new Promise(r=>setTimeout(r,30))
    }
    await window.mouse.move(box.x+center.x,box.y+center.y)
    await frame.locator('text.overlay-element-identity-hovered').filter({hasText:/^Outline$/}).waitFor()
    await viewport.click({position:center})
    const selected=frame.locator('text.overlay-element-identity-primary-selected').filter({hasText:/^Outline$/})
    await selected.waitFor()
    console.log('PASS legacy actual painted interior native short click')
    await frame.locator('[data-command-id="toggleCanvasFills"]').click()
    const offDeadline=Date.now()+5000
    while((await painted()).slice(0,3).every((v,i)=>Math.abs(v-[204,51,17][i])<=3)){
      if(Date.now()>offDeadline)throw Error('Legacy fill-off pixel did not retire')
      await new Promise(r=>setTimeout(r,30))
    }
    await viewport.click({position:center})
    await selected.waitFor({state:'detached'})
    console.log('PASS legacy fill OFF native short click clears selection')
    await frame.locator('[data-command-id="toggleCanvasFills"]').click()
    const onDeadline=Date.now()+5000
    while(!(await painted()).slice(0,3).every((v,i)=>Math.abs(v-[204,51,17][i])<=3)){
      if(Date.now()>onDeadline)throw Error('Legacy fill ON pixel did not restore')
      await new Promise(r=>setTimeout(r,30))
    }
    const drag=async(to,mode)=>{
      await window.mouse.move(box.x+center.x,box.y+center.y)
      await window.mouse.down()
      await window.mouse.move(box.x+to.x,box.y+to.y,{steps:5})
      const paintedRectangle=frame.locator('[data-canvas-rectangle-selection="'+mode+'"]')
      await paintedRectangle.waitFor()
      await window.mouse.up()
      await paintedRectangle.waitFor({state:'detached'})
    }
    await drag({x:8,y:center.y+25},'crossing')
    await selected.waitFor()
    console.log('PASS legacy fill interior right-to-left crossing rectangle selects')
    // From a selected state, observe actual clear by a left-to-right partial
    // rectangle, rather than a negative assertion before the event settles.
    await drag({x:box.width-8,y:center.y+25},'window')
    await selected.waitFor({state:'detached'})
    console.log('PASS legacy fill interior left-to-right partial rectangle clears selection')
    writeFileSync(join(workspace,'legacy-fill-confirmed'),'ok')
    await waitCommandStep('legacy fill overlap ready')
    const legacyOverlap=frame.locator('[data-canvas-viewport]')
    await frame.locator('text[data-element-identity]').filter({hasText:/^back$/}).waitFor()
    await frame.locator('[data-command-id="fitDrawing"]').click()
    const overlapBox=await legacyOverlap.boundingBox()
    const overlapCenter={x:overlapBox.width/2,y:overlapBox.height/2}
    const popup=frame.locator('.canvas-overlap-candidate-menu--ordinary')
    const roster=async(surface,p)=>{
      await surface.click({position:p})
      await popup.waitFor()
      return await popup.locator('button > strong').allTextContents()
    }
    const choose=async name=>{
      await popup.locator('button > strong').filter({hasText:new RegExp('^'+name+'$')}).click()
      await popup.waitFor({state:'detached'})
    }
    const onlyFill=await roster(legacyOverlap,{x:overlapCenter.x+25,y:overlapCenter.y-30})
    assert.deepEqual([...onlyFill].sort(),['back','front'])
    await choose('back')
    await frame.locator('text.overlay-element-identity-primary-selected').filter({hasText:/^back$/}).waitFor()
    const mixed=await roster(legacyOverlap,overlapCenter)
    assert.ok(['back','front','stroke','center'].every(name=>mixed.includes(name)),JSON.stringify(mixed))
    await choose('center')
    await frame.locator('text.overlay-element-identity-primary-selected').filter({hasText:/^center$/}).waitFor()
    writeFileSync(join(workspace,'legacy-fill-overlap-confirmed'),'ok')
    await waitCommandStep('TS fill interior ready')
    const row=readFileSync(log,'utf8').split('\n').filter(Boolean).map(line=>JSON.parse(line)).find(row=>row.step==='TS fill interior ready')
    const tsCanvas=frame.locator('canvas:not([data-immutable-geometry-reveal])').first()
    const {viewport:tsViewport,size:tsSize}=row.view
    const tsCenter={x:tsSize.width/2+tsViewport.panX+20*tsViewport.zoom,y:tsSize.height/2+tsViewport.panY-20*tsViewport.zoom}
    const tsBox=await tsCanvas.boundingBox()
    const tsPixel=()=>tsCanvas.evaluate((el,p)=>{const dpr=el.width/el.clientWidth;return Array.from(el.getContext('2d').getImageData(Math.round(p.x*dpr),Math.round(p.y*dpr),1,1).data)},tsCenter)
    const tsPaint=async expected=>{
      const end=Date.now()+5000
      while((await tsPixel()).slice(0,3).every((v,i)=>Math.abs(v-[204,51,17][i])<=3)!==expected){
        if(Date.now()>end)throw Error('TS fill pixel state did not match '+expected+': '+await tsPixel())
        await new Promise(r=>setTimeout(r,30))
      }
    }
    await tsPaint(true)
    await window.mouse.move(tsBox.x+tsCenter.x,tsBox.y+tsCenter.y)
    await frame.locator('text.overlay-element-identity-hovered').filter({hasText:/^outline$/}).waitFor()
    await tsCanvas.click({position:tsCenter})
    await waitCommandStep('TS fill interior selected')
    const tsRibbon=frame.locator('[data-command-id="toggleCanvasFills"]')
    await tsRibbon.click()
    await waitCommandStep('TS fill OFF ready')
    await tsPaint(false)
    await tsCanvas.click({position:tsCenter})
    await waitCommandStep('TS fill OFF cleared')
    await tsRibbon.click()
    await waitCommandStep('TS crossing ready')
    await tsPaint(true)
    const tsDrag=async(to,mode)=>{
      await window.mouse.move(tsBox.x+tsCenter.x,tsBox.y+tsCenter.y)
      await window.mouse.down()
      await window.mouse.move(tsBox.x+to.x,tsBox.y+to.y,{steps:5})
      const paintedRectangle=frame.locator('[data-canvas-rectangle-selection="'+mode+'"]')
      await paintedRectangle.waitFor()
      await window.mouse.up()
      await paintedRectangle.waitFor({state:'detached'})
    }
    await tsDrag({x:8,y:tsCenter.y+25},'crossing')
    await waitCommandStep('TS crossing selected')
    await tsDrag({x:tsBox.width-8,y:tsCenter.y+25},'window')
    await waitCommandStep('TS partial window cleared')
    await waitCommandStep('TS fill overlap ready')
    const overlapRow=readFileSync(log,'utf8').split('\n').filter(Boolean).map(line=>JSON.parse(line)).find(row=>row.step==='TS fill overlap ready')
    const {viewport:ov,size:os}=overlapRow.view
    const tc={x:os.width/2+ov.panX+20*ov.zoom,y:os.height/2+ov.panY-20*ov.zoom}
    const tsOverlap=frame.locator('canvas:not([data-immutable-geometry-reveal])').first()
    assert.deepEqual(await roster(tsOverlap,{x:tc.x+25,y:tc.y-30}),onlyFill)
    await choose('back')
    await waitCommandStep('TS overlap back selected')
    assert.deepEqual(await roster(tsOverlap,tc),mixed)
    await choose('center')
    await waitCommandStep('TS overlap point selected')
    console.log('PASS ordinary filled-only and mixed point/stroke/fill native candidate order legacy/TS',JSON.stringify({onlyFill,mixed}))
  }
  if(testScenario==='styleVisibility'){
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame')
    const canvas=frame.locator('canvas').first(),overlay=frame.locator('canvas[data-immutable-geometry-reveal]')
    const pixel=async(step,expected)=>{
      await waitCommandStep(step)
      const record=readFileSync(log,'utf8').split('\n').filter(Boolean).map(line=>JSON.parse(line)).find(row=>row.step===step)
      const {viewport,size}=record.view
      const screen={x:size.width/2+viewport.panX+25*viewport.zoom,y:size.height/2+viewport.panY-10*viewport.zoom}
      const pixels=await canvas.evaluate((el,p)=>{const dpr=el.width/el.clientWidth,ctx=el.getContext('2d');return Array.from(ctx.getImageData(Math.round(p.x*dpr)-2,Math.round(p.y*dpr)-2,5,5).data)},screen)
      const red=Array.from({length:25},(_,i)=>pixels.slice(i*4,i*4+3)).some(rgb=>rgb.every((v,i)=>Math.abs(v-[204,51,17][i])<=3))
      assert.equal(red,expected,step+': '+pixels)
    }
    const barrier=name=>writeFileSync(join(workspace,'visibility-'+name),'ok')
    await pixel('style visibility hidden paint',false);barrier('hidden')
    await waitCommandStep('named hidden Style visible point drag committed')
    await waitCommandStep('named hidden Style unrelated visible point drag and Undo PASS')
    await waitCommandStep('style visibility hidden point Reveal')
    await overlay.waitFor({state:'visible'})
    await frame.locator('text[data-immutable-geometry-reveal-name]').getByText('box.hidden',{exact:true}).waitFor()
    assert.equal(await overlay.evaluate(el=>getComputedStyle(el).pointerEvents),'none')
    barrier('point')
    await waitCommandStep('style visibility hidden line Reveal')
    await frame.locator('text[data-immutable-geometry-reveal-name]').getByText('box.edge',{exact:true}).waitFor()
    assert.equal(await frame.locator('text[data-immutable-geometry-reveal-name]').count(),1)
    await canvas.focus();await window.keyboard.press('Escape')
    await overlay.waitFor({state:'detached'});barrier('escape')
    await waitCommandStep('style visibility pick ready')
    await overlay.waitFor({state:'detached'});barrier('pick-overlay-cleared')
    await waitCommandStep('style visibility hidden point pick rejected')
    await waitCommandStep('style visibility visible point pick and Undo PASS')
    await waitCommandStep('style visibility revision overlay')
    await frame.locator('text[data-immutable-geometry-reveal-name]').filter({hasText:'box.hidden'}).waitFor()
    barrier('revision-overlay')
    await waitCommandStep('style visibility restored paint')
    await overlay.waitFor({state:'detached'})
    await pixel('style visibility restored paint',true);barrier('visible')
    await verifyGlobalHiddenPointReveal(frame)
    const fillPixel=async(step,expected)=>{
      await waitCommandStep(step)
      const record=readFileSync(log,'utf8').split('\n').filter(Boolean).map(line=>JSON.parse(line)).find(row=>row.step===step)
      const {viewport,size}=record.view
      const screen={x:size.width/2+viewport.panX+20*viewport.zoom,y:size.height/2+viewport.panY-20*viewport.zoom}
      const pixel=await canvas.evaluate((el,p)=>{const dpr=el.width/el.clientWidth,ctx=el.getContext('2d');return Array.from(ctx.getImageData(Math.round(p.x*dpr),Math.round(p.y*dpr),1,1).data)},screen)
      assert.equal(pixel.slice(0,3).every((v,i)=>Math.abs(v-[204,51,17][i])<=3),expected,step+': '+pixel)
      barrier(step.replaceAll(' ','-'))
    }
    await fillPixel('fill saved default off',false)
    await waitCommandStep('fill palette ready')
    await canvas.focus()
    await window.keyboard.press('F1')
    const fillPalette=window.locator('.quick-input-widget:visible')
    await fillPalette.locator('input').fill('>nuinuiCAD: Toggle Canvas Fills')
    await fillPalette.getByText('nuinuiCAD: Toggle Canvas Fills',{exact:true}).first().waitFor()
    await window.keyboard.press('Enter')
    await fillPixel('fill registered command on',true)
    const fillRibbon=frame.locator('[data-command-id="toggleCanvasFills"]')
    await fillRibbon.waitFor({state:'visible'})
    assert.equal(await fillRibbon.getAttribute('aria-pressed'),'true')
    await fillRibbon.click()
    await fillPixel('fill real ribbon off',false)
    assert.equal(await fillRibbon.getAttribute('aria-pressed'),'false')
  }
  if(testScenario==='computedReveal'){
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame')
    const overlay=frame.locator('canvas[data-immutable-geometry-reveal]')
    const canvas=frame.locator('canvas:not([data-immutable-geometry-reveal])').first()
    const barrier=name=>writeFileSync(join(workspace,'computed-'+name),'ok')
    for(const name of process.env.NUI_TS_PRIVATE_COMPUTED==='1'?['hidden','hiddenPoint','hiddenOffset',...(process.env.NUI_TS_COLD_COMPUTED==='1'?['coldPoint','coldOffset']:[])]:['hidden','hiddenLine','hiddenArc','hiddenCurve','hiddenPolyline','hiddenJoined','hiddenOffset','alias','aliasCurve','spare']){
      await waitCommandStep('computed reveal '+name)
      await overlay.waitFor({state:'visible'})
      await frame.locator('text[data-immutable-geometry-reveal-name]').getByText(name,{exact:true}).waitFor()
      assert.equal(await overlay.evaluate(el=>getComputedStyle(el).pointerEvents),'none')
      const count=await overlay.evaluate(el=>Array.from(el.getContext('2d').getImageData(0,0,el.width,el.height).data).filter((value,index)=>index%4===3&&value>32).length)
      assert.ok(count>12,'actual native computed geometry marker/path painted '+name)
      barrier(name)
    }
    if(process.env.NUI_TS_COLD_COMPUTED==='1'){
      await waitCommandStep('computed stale probe dismissed')
      await overlay.waitFor({state:'detached'});barrier('stale')
    }
    await waitCommandStep('computed active Pick ready')
    await overlay.waitFor({state:'detached'});barrier('pick-ready')
    await waitCommandStep('computed Pick rejected')
    await waitCommandStep('computed visible Pick and Undo')
    await waitCommandStep('computed reveal escape')
    await overlay.waitFor({state:'visible'})
    await canvas.focus();await window.keyboard.press('Escape')
    await overlay.waitFor({state:'detached'});barrier('escape')
    await waitCommandStep('computed reveal revision')
    await overlay.waitFor({state:'visible'});barrier('revision')
    await waitCommandStep('computed revision cleared')
    await overlay.waitFor({state:'detached'});barrier('revision-cleared')
  }
  if(testScenario==='copyIdentity'){
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame')
    const popup=frame.locator('.canvas-overlap-candidate-menu--ordinary')
    const picker=frame.locator('.reference-pick-candidate-menu button > strong')
    await waitCommandStep('copy identity ordinary overlap')
    await popup.getByText('first.edge',{exact:true}).waitFor()
    await popup.getByText('second.edge',{exact:true}).click()
    for(const [marker,left,right] of [
      ['copy identity independent endpoint overlap','first.edge.end','second.edge.end'],
      ['copy identity aggregate endpoint overlap','batch.left.edge.end','batch.right.edge.end']
    ]){
      await waitCommandStep(marker)
      await picker.filter({hasText:left}).waitFor()
      await picker.filter({hasText:right}).click()
      await window.keyboard.press('Enter')
    }
  }
  if(testScenario==='belongingRange'&&process.env.NUI_TS_PRIVATE_GROUP==='1'){
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame')
    const canvas=frame.locator('canvas'),palette=window.locator('.quick-input-widget:visible')
    const outline=frame.locator('[data-belonging-range-frame]'),overlap=frame.locator('.canvas-overlap-candidate-menu--ordinary')
    const center=async name=>frame.locator('text[data-element-identity]').filter({hasText:new RegExp('^'+name.replaceAll('.','\\.')+'$')}).evaluate(el=>({x:Number(el.getAttribute('x'))-8,y:Number(el.getAttribute('y'))+8}))
    const pick=async name=>{
      await canvas.click({position:await center(name)})
      await overlap.getByText(name,{exact:true}).waitFor()
      await overlap.getByText(name,{exact:true}).click()
    }
    const chooseRange=async()=>{
      await canvas.focus()
      await window.keyboard.press(process.platform==='darwin'?'Control+Shift+u':'Control+Shift+Alt+u')
      await palette.getByText('Group · second.box.cut',{exact:true}).waitFor()
      await palette.getByText('Part · second',{exact:true}).waitFor()
    }
    const group=async()=>{
      await chooseRange()
      await palette.getByText('Group · second.box.cut',{exact:true}).click()
      await outline.getByText('second.box.cut',{exact:true}).waitFor()
    }
    await waitCommandStep('private group ready')
    await pick('second.box.stroke.end')
    await waitCommandStep('private group endpoint selected')
    await group()
    await waitCommandStep('private group selected')
    await canvas.focus();await window.keyboard.press('Escape');await outline.waitFor({state:'detached'})
    const panel=frame.locator('.canvas-layer-panel')
    await panel.getByRole('checkbox',{name:'Show all layers named marks'}).click()
    await panel.getByRole('checkbox',{name:'Show all layers named marks'}).evaluate(el=>{if(el.checked)throw Error('Layer was not hidden')})
    await frame.locator('text[data-element-identity]').filter({hasText:/^second.box.mark$/}).waitFor({state:'detached'})
    await pick('second.box.stroke.end')
    await waitCommandStep('private group hidden endpoint selected')
    await group()
    await waitCommandStep('private group hidden selected')
    await canvas.focus();await window.keyboard.press('Escape');await outline.waitFor({state:'detached'})
    await pick('second.box.stroke.end')
    await waitCommandStep('private group stale ready')
    await chooseRange()
    writeFileSync(join(workspace,'private-group-picker-ready'),'ok')
    await waitCommandStep('private group stale source changed')
    if(await palette.isVisible())await palette.getByText('Group · second.box.cut',{exact:true}).click()
    writeFileSync(join(workspace,'private-group-picker-done'),'ok')
    await waitCommandStep('private group stale refused')
    await waitCommandStep('private return picker')
    const box=palette.getByText('box',{exact:true}).locator('xpath=ancestor::div[contains(concat(" ",normalize-space(@class)," ")," monaco-list-row ")][1]')
    await box.waitFor()
    await box.getByText('Record',{exact:true}).waitFor()
    await box.locator('.monaco-checkbox[role=checkbox]').click()
    await palette.locator('.quick-input-box input').first().press('Enter')
    await waitCommandStep('private return picker cancel')
    await palette.getByText('cold',{exact:true}).waitFor()
    await palette.locator('.quick-input-box input').first().press('Escape')
    await waitCommandStep('private return picker stale')
    const cold=palette.getByText('cold',{exact:true}).locator('xpath=ancestor::div[contains(concat(" ",normalize-space(@class)," ")," monaco-list-row ")][1]')
    await cold.waitFor()
    writeFileSync(join(workspace,'private-return-picker-ready'),'ok')
    await waitCommandStep('private return stale source changed')
    await cold.locator('.monaco-checkbox[role=checkbox]').click()
    await palette.locator('.quick-input-box input').first().press('Enter')
  }
  if(testScenario==='belongingRange'&&process.env.NUI_TS_PLAIN_RANGE){
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame')
    const canvas=frame.locator('canvas'),outline=frame.locator('[data-belonging-range-frame]')
    const overlap=frame.locator('.canvas-overlap-candidate-menu--ordinary')
    const points=frame.locator('[data-command-id="toggleCanvasPoints"]')
    const center=async name=>frame.locator('text[data-element-identity]').filter({hasText:new RegExp('^'+name.replaceAll('.','\\.')+'$')}).evaluate(el=>({x:Number(el.getAttribute('x'))-8,y:Number(el.getAttribute('y'))+8}))
    const pick=async(name,position)=>{
      await canvas.click({position:position??await center(name)})
      await overlap.getByText(name,{exact:true}).waitFor()
      await overlap.getByText(name,{exact:true}).click()
    }
    const range=async(name)=>{
      await canvas.focus()
      await window.keyboard.press(process.platform==='darwin'?'Control+Shift+u':'Control+Shift+Alt+u')
      await outline.getByText(name,{exact:true}).waitFor()
    }
    await waitCommandStep('plain range ready')
    const a=await center('second.leaf.mark'),b=JSON.parse(readFileSync(join(workspace,'range-endpoints.json'),'utf8')).second
    await pick('second.leaf.mark')
    await waitCommandStep('plain range selected body')
    await range('second.leaf')
    await waitCommandStep('plain range leaf')
    await range('second')
    await waitCommandStep('plain range parent')
    await canvas.focus();await window.keyboard.press('Escape');await outline.waitFor({state:'detached'})
    await points.click();await frame.locator('[data-command-id="toggleCanvasPoints"][aria-pressed="false"]').waitFor()
    await pick('alias.leaf.stroke',{x:(a.x+b.x)/2,y:(a.y+b.y)/2})
    await waitCommandStep('plain range hidden body')
    await range('alias.leaf')
    await waitCommandStep('plain range hidden leaf')
    await range('alias')
    await waitCommandStep('plain range hidden parent')
    // Native source edit invalidates the old logical range while it is selected.
    await waitCommandStep('plain range revision changed')
    await outline.waitFor({state:'detached'})
    await canvas.focus();await window.keyboard.press(process.platform==='darwin'?'Control+Shift+u':'Control+Shift+Alt+u')
    writeFileSync(join(workspace,'plain-range-stale-done'),'ok')
    await waitCommandStep('plain range stale retired')
  }
  if(testScenario==='belongingRange'&&process.env.NUI_TS_PRIVATE_GROUP!=='1'&&!process.env.NUI_TS_PLAIN_RANGE){
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame')
    const canvas=frame.locator('canvas'),menu=window.locator('.monaco-menu:visible')
    const outline=frame.locator('[data-belonging-range-frame]')
    const center=async name=>frame.locator('text[data-element-identity]').filter({hasText:new RegExp('^'+name.replaceAll('.','\\.')+'$')}).evaluate(el=>({x:Number(el.getAttribute('x'))-8,y:Number(el.getAttribute('y'))+8}))
    const pick=async name=>{
      await canvas.click({position:await center(name)})
      await frame.locator('.canvas-overlap-candidate-menu--ordinary button > strong').filter({hasText:name}).click()
    }
    const checkFrame=async(name,low,high)=>{
      await outline.getByText(name,{exact:true}).waitFor()
      const actual=await outline.evaluate(g=>{
        const r=g.querySelector('rect'),label=g.querySelector('text')
        return {key:g.dataset.belongingRangeFrame,dash:r.getAttribute('stroke-dasharray'),
          pointer:getComputedStyle(g).pointerEvents,stroke:getComputedStyle(r).stroke,fill:getComputedStyle(label).fill,
          box:['x','y','width','height'].map(k=>Number(r.getAttribute(k)))}
      })
      assert.equal(actual.key,JSON.stringify(name.split('.')))
      assert.equal(actual.dash,'6 4');assert.equal(actual.pointer,'none')
      assert.notEqual(actual.stroke,'none');assert.notEqual(actual.fill,'none')
      const expected=[low.x-8,high.y-8,high.x-low.x+16,low.y-high.y+16]
      actual.box.forEach((v,i)=>assert.ok(Math.abs(v-expected[i])<0.01,JSON.stringify({actual,expected})))
    }
    await waitCommandStep('range ready')
    const endpoints=JSON.parse(readFileSync(join(workspace,'range-endpoints.json'),'utf8'))
    const low=await center('second.leaf.mark'),end=endpoints.second,extra=await center('second.extra')
    await pick('second.leaf.mark')
    await waitCommandStep('range key ready')
    await canvas.focus()
    await window.keyboard.press(process.platform==='darwin'?'Control+Shift+u':'Control+Shift+Alt+u')
    await waitCommandStep('range leaf')
    await checkFrame('second.leaf',low,end)
    const blank=await uncoveredBlank(canvas)
    await canvas.click({button:'right',position:blank})
    assert.equal(await canvas.evaluate(el=>JSON.parse(el.dataset.vscodeContext).webviewSection),'selection-blank')
    assert.equal(await menu.getByText(/^(nuinuiCAD: )?Copy Reference$/).count(),0,'logical range has no single reference target')
    await menu.getByText(/^(nuinuiCAD: )?Select Belonging Range$/).first().click()
    await waitCommandStep('range parent')
    await checkFrame('second',low,{x:end.x,y:extra.y})
    await canvas.focus();await window.keyboard.press('Escape')
    await outline.waitFor({state:'detached'})
    await pick('far.leaf.mark')
    await waitCommandStep('range palette ready')
    const palette=window.locator('.quick-input-widget:visible')
    // Group choices share the registered element-context entry too.
    // Cancel the native chooser and verify the original selection survives.
    await canvas.click({button:'right',position:await center('far.leaf.mark')})
    assert.equal(await canvas.evaluate(el=>JSON.parse(el.dataset.vscodeContext).webviewSection),'element')
    await menu.getByText(/^(nuinuiCAD: )?Select Belonging Range$/).first().click()
    await palette.getByText('Group · forward',{exact:true}).waitFor()
    await palette.getByText('Part · far.leaf',{exact:true}).waitFor()
    assert.equal(await palette.locator('.monaco-list-row').count(),2)
    await window.keyboard.press('Escape')
    await palette.waitFor({state:'hidden'})
    await frame.locator('text.overlay-element-identity-primary-selected').filter({hasText:/^far.leaf.mark$/}).waitFor()
    await outline.waitFor({state:'detached'})
    await canvas.focus()
    await window.keyboard.press('F1')
    await palette.locator('input').fill('>nuinuiCAD: Select Belonging Range')
    await palette.getByText('nuinuiCAD: Select Belonging Range',{exact:true}).first().waitFor()
    await window.keyboard.press('Enter')
    await palette.getByText('Group · forward',{exact:true}).waitFor()
    await palette.getByText('Part · far.leaf',{exact:true}).waitFor()
    assert.equal(await palette.locator('.monaco-list-row').count(),2)
    await window.keyboard.press('ArrowDown')
    await window.keyboard.press('Enter')
    await waitCommandStep('range palette')
    const farLow=await center('far.leaf.mark'),farEnd=endpoints.far
    await checkFrame('forward',farLow,farEnd)
    await canvas.focus()
    await window.keyboard.press(process.platform==='darwin'?'Control+Shift+u':'Control+Shift+Alt+u')
    await waitCommandStep('range group parent')
    await checkFrame('far',farLow,{x:farEnd.x,y:(await center('far.extra')).y})
    await canvas.click({position:await center('root')})
    await outline.waitFor({state:'detached'})
    writeFileSync(join(workspace,'range-root'),'ok')
    await waitCommandStep('range collision ready')
    await canvas.click({position:await center('clash')})
    await waitCommandStep('range collision selected')
    await canvas.focus()
    await window.keyboard.press(process.platform==='darwin'?'Control+Shift+u':'Control+Shift+Alt+u')
    await palette.getByText('Group · ["collision.outline"]',{exact:true}).waitFor()
    await palette.getByText('Group · ["collision","outline"]',{exact:true}).waitFor()
    assert.equal(await palette.locator('.monaco-list-row').count(),2)
    await palette.getByText('Group · ["collision","outline"]',{exact:true}).click()
    await waitCommandStep('range collision distinct chosen')
    await outline.waitFor({state:'visible'})
  }
  if(testScenario==='selectInstance'){
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame')
    const canvas=frame.locator('canvas'),menu=window.locator('.monaco-menu:visible'),palette=window.locator('.quick-input-widget:visible')
    const point=async(name)=>frame.locator('text[data-element-identity]').filter({hasText:new RegExp('^'+name.replaceAll('.','\\.')+'$')}).evaluate(el=>({x:Number(el.getAttribute('x'))-8,y:Number(el.getAttribute('y'))+8}))
    const pick=async(name)=>canvas.click({position:await point(name)})
    await waitCommandStep('TS instance controls ready')
    for(const [action,name] of [['key','second.leaf.mark'],['palette','far.leaf.mark'],['menu','far.leaf.mark']]){
      await pick(name)
      const popup=frame.locator('.canvas-viewport > .canvas-overlap-candidate-menu--ordinary')
      await popup.waitFor({state:'visible'})
      const option=popup.locator('button > strong').filter({hasText:new RegExp('^'+name.replaceAll('.','\\.')+'$')})
      if(action==='key'){
        const rows=await popup.locator('button > strong').allTextContents()
        assert.ok(rows.includes('first.leaf.mark')&&rows.includes('second.leaf.mark'))
        assert.ok(await popup.evaluate(el=>getComputedStyle(el).position==='absolute'&&getComputedStyle(el).zIndex==='9'))
        await window.keyboard.press('ArrowUp')
        await popup.locator('[aria-selected=true]').getByText(rows.at(-1),{exact:true}).waitFor()
        await window.keyboard.press('ArrowDown')
        await popup.locator('[aria-selected=true]').getByText(rows[0],{exact:true}).waitFor()
        await window.keyboard.press('Escape')
        await popup.waitFor({state:'detached'})
        await pick(name)
      }
      await option.click()
      writeFileSync(join(workspace,'instance-picked-'+action),'ok')
      await waitCommandStep('TS instance '+action+' ready')
      if(action==='key')await window.keyboard.press('Control+Shift+i')
      else if(action==='palette'){
        await window.keyboard.press('F1')
        await palette.locator('input').fill('>nuinuiCAD: Select Instance')
        await palette.getByText('nuinuiCAD: Select Instance',{exact:true}).first().waitFor()
        await window.keyboard.press('Enter')
      }else{
        await canvas.click({button:'right',position:await uncoveredBlank(canvas)})
        const nativeContext=await canvas.evaluate(el=>JSON.parse(el.dataset.vscodeContext))
        assert.equal(nativeContext.webviewSection,'selection-blank')
        assert.equal(nativeContext['nuinuiCAD.tsCanvasContextSingleTarget'],true)
        assert.equal(nativeContext['nuinuiCAD.tsCanvasCanSelectInstance'],true)
        await menu.getByText(/^(nuinuiCAD: )?Copy Reference$/).first().waitFor({state:'visible'})
        const item=menu.getByText(/^(nuinuiCAD: )?Select Instance$/).first();await item.waitFor({state:'visible'});await item.click()
      }
      await waitCommandStep('TS instance '+action+' selected')
      await canvas.focus()
      await window.keyboard.press('Escape')
      writeFileSync(join(workspace,'instance-cleared-'+action),'ok')
      await waitCommandStep('TS instance '+action+' cleared')
    }
    writeFileSync(join(workspace,'instance-unique-reveal-ready'),'ok')
    await waitCommandStep('TS single revealed geometry instance ready')
    await canvas.focus();await window.keyboard.press('Control+Shift+i')
    await waitCommandStep('TS single revealed geometry instance selected')
    await window.keyboard.press('Escape')
    writeFileSync(join(workspace,'instance-unique-cleared'),'ok')
    await waitCommandStep('TS single revealed geometry instance cleared')
    await frame.locator('[data-command-id="fitDrawing"]').click()
    await pick('root')
    writeFileSync(join(workspace,'instance-picked-root'),'ok')
    await waitCommandStep('TS root is not nested instance')
    await canvas.click({button:'right',position:await point('root')})
    assert.equal(await canvas.evaluate(el=>JSON.parse(el.dataset.vscodeContext)['nuinuiCAD.tsCanvasCanSelectInstance']),false)
    assert.equal(await menu.getByText(/^(nuinuiCAD: )?Select Instance$/).count(),0)
    await window.keyboard.press('Escape')
    writeFileSync(join(workspace,'instance-root-negative'),'ok')
  }
  if(testScenario==='clearSelection'){
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame')
    const menu=window.locator('.monaco-menu:visible')
    const palette=window.locator('.quick-input-widget:visible')
    const clickNamed=async(viewport,name)=>{
      const label=frame.locator('text[data-element-identity]').filter({hasText:new RegExp('^'+name+'$')})
      const p=await label.evaluate(el=>({x:Number(el.getAttribute('x'))-8,y:Number(el.getAttribute('y'))+8}))
      await viewport.click({position:p})
    }
    const nativeClear=async(viewport,name)=>{
      const box=await viewport.boundingBox()
      const position=name?await frame.locator('text[data-element-identity]').filter({hasText:new RegExp('^'+name.replaceAll('.','\\.')+'$')}).evaluate(el=>({x:Number(el.getAttribute('x'))-8,y:Number(el.getAttribute('y'))+8})):{x:box.width*.5,y:box.height*.87}
      await viewport.focus()
      await viewport.click({button:'right',position})
      assert.equal(await viewport.evaluate(el=>JSON.parse(el.dataset.vscodeContext).webviewSection),name?'selection-element':'selection-blank')
      await menu.first().waitFor({state:'visible',timeout:5000})
      const item=menu.getByText(/^(nuinuiCAD: )?Clear Selection$/).first()
      await item.waitFor({state:'visible',timeout:5000})
      await item.locator('xpath=ancestor::*[@role="menuitem"][1]').click()
      await menu.first().waitFor({state:'hidden'})
    }
    const paletteClear=async()=>{
      await window.keyboard.press('F1')
      await palette.locator('input').fill('>nuinuiCAD: Clear Selection')
      await palette.getByText('nuinuiCAD: Clear Selection',{exact:true}).first().waitFor()
      await window.keyboard.press('Enter')
    }
    await waitCommandStep('legacy clear selection ready')
    const legacy=frame.locator('[data-canvas-viewport]')
    const selectedGlow=frame.locator('.overlay-selected-point-glow')
    const cursorAt=(viewport,p)=>viewport.evaluate((el,p)=>{
      const r=el.getBoundingClientRect()
      return getComputedStyle(el.ownerDocument.elementFromPoint(r.x+p.x,r.y+p.y)).cursor
    },p)
    const ordinaryPopup=frame.locator('.canvas-viewport > .canvas-overlap-candidate-menu--ordinary')
    const popupAppearance=()=>ordinaryPopup.evaluate(el=>{const c=getComputedStyle(el);return {position:c.position,zIndex:c.zIndex,background:c.backgroundColor,foreground:c.color,border:c.borderTopColor,minWidth:c.minWidth,maxWidth:c.maxWidth}})
    // Same named, isolated display fixtures in both real webviews. Keep
    // starts clear of the endpoint hit radii, even for the crossing case.
    const rectangles=async(viewport,isLegacy)=>{
      const position=name=>frame.locator('text[data-element-identity]').filter({hasText:new RegExp('^'+name+'$')})
        .evaluate(el=>({x:Number(el.getAttribute('x'))-8,y:Number(el.getAttribute('y'))+8}))
      await position('base')
      await frame.locator('[data-command-id="fitDrawing"]').click()
      const deadline=Date.now()+3000
      while((await position('tip')).x-(await position('base')).x<=64){
        if(Date.now()>deadline)throw Error('Fitted endpoints not visible')
        await new Promise(resolve=>setTimeout(resolve,30))
      }
      const base=await position('base'),tip=await position('tip'),box=await viewport.boundingBox()
      const mid=(base.x+tip.x)/2
      assert.ok(tip.x-base.x>64)
      const styles={}
      const live=frame.locator('[data-canvas-rectangle-selection]')
      const gesture=async(name,left,right,modifier,cancel)=>{
        await viewport.focus()
        if(modifier)await window.keyboard.down(modifier)
        await window.mouse.move(box.x+left,box.y+base.y-16)
        await window.mouse.down()
        await window.mouse.move(box.x+right,box.y+base.y+16,{steps:4})
        await live.waitFor({state:'visible',timeout:3000})
        const mode=left<right?'window':'crossing'
        assert.equal(await live.getAttribute('data-canvas-rectangle-selection'),mode)
        assert.equal(await viewport.evaluate(el=>el.ownerDocument.activeElement===el),true)
        styles[mode]=await live.evaluate(el=>{
          const c=getComputedStyle(el)
          return [c.fill,c.fillOpacity,c.stroke,c.strokeWidth,c.strokeDasharray,c.pointerEvents]
        })
        assert.equal(styles[mode][1],'0.12')
        assert.equal(styles[mode][3],'1.5px')
        assert.equal(styles[mode][4],left<right?'none':'6px, 4px')
        if(cancel){
          if(cancel==='escape')await window.keyboard.press('Escape')
          else await viewport.evaluate(el=>el.blur())
          await live.waitFor({state:'detached'})
        }
        await window.mouse.up()
        if(modifier)await window.keyboard.up(modifier)
        await live.waitFor({state:'detached'})
        assert.deepEqual(await position('base'),base,'rectangle never pans')
        if(!isLegacy){
          writeFileSync(join(workspace,'ts-rectangle-'+name),'ok')
          await waitCommandStep('TS rectangle '+name)
        }
      }
      const checkSelection=async(points,line)=>{
        await frame.locator('.overlay-selected-line').first().waitFor({state:line?'attached':'detached'})
        await selectedGlow.first().waitFor({state:points.length?'attached':'detached'})
        const xs=await selectedGlow.evaluateAll(nodes=>nodes.map(n=>Number(n.getAttribute('cx'))).sort((a,b)=>a-b))
        assert.deepEqual(xs,points)
      }
      await gesture('full',base.x-16,tip.x+16)
      await checkSelection([base.x,tip.x],true)
      const names=await frame.locator('text[data-element-identity]:visible').allTextContents()
      assert.deepEqual(names.sort(),['base','loner','tip'],'one visible name per selected point anchor')
      styles.selection=await frame.locator('.overlay-selected-line,.overlay-selected-point-glow,.overlay-selected-point').evaluateAll(nodes=>
        nodes.map(el=>{
          const c=getComputedStyle(el)
          return [el.getAttribute('r'),c.strokeWidth,c.stroke,c.fill]
        }))
      assert.deepEqual(styles.selection.map(row=>row.slice(0,2)),[
        [null,'10px'],['9','2.5px'],['3.5','1.25px'],['7.5','2.5px'],['3.25','1.25px']
      ])
      await gesture('empty',mid-12,mid+12)
      await checkSelection([],false)
      await gesture('crossing',mid+12,mid-12)
      await checkSelection([],true)
      await gesture('add',base.x-16,base.x+16,'Shift')
      await checkSelection([base.x],true)
      if(!isLegacy){
        await gesture('escape',mid-12,mid+12,undefined,'escape')
        await gesture('blur',mid-12,mid+12,undefined,'blur')
      }
      // On macOS physical Control-click is the native secondary click.
      // Use the platform primary modifier for the real toggle gestures;
      // unit tests exercise both Ctrl and Meta DOM modifier bits.
      const toggleModifier=process.platform==='darwin'?'Meta':'Control'
      await gesture('togglePoint',base.x-16,base.x+16,toggleModifier)
      await checkSelection([],true)
      await gesture('toggleLine',mid+12,mid-12,toggleModifier)
      await checkSelection([],false)
      await gesture('replace',tip.x-16,tip.x+16)
      await checkSelection([tip.x],false)
      await viewport.focus()
      await window.keyboard.press('Escape')
      await frame.locator('.overlay-element-identity-primary-selected').first().waitFor({state:'detached'})
      await checkSelection([],false)
      return styles
    }
    const modifierClicks=async(viewport,isLegacy)=>{
      const check=async(name,count,primary)=>{
        if(primary)await frame.locator('text.overlay-element-identity-primary-selected').filter({hasText:new RegExp('^'+primary+'$')}).waitFor({state:'visible'})
        const deadline=Date.now()+3000
        while(await selectedGlow.count()!==count){if(Date.now()>deadline)throw Error('modifier membership '+name);await new Promise(resolve=>setTimeout(resolve,25))}
        if(name==='initial'){
          const center=await selectedGlow.evaluate(el=>({x:el.cx.baseVal.value,y:el.cy.baseVal.value}))
          assert.equal(await cursorAt(viewport,center),'grab')
        }
        if(!isLegacy){
          writeFileSync(join(workspace,'ts-modifier-'+name),'ok')
          await waitCommandStep('TS modifier '+name)
        }
      }
      const modified=async(name,modifier)=>{
        await window.keyboard.down(modifier)
        try{await clickNamed(viewport,name)}finally{await window.keyboard.up(modifier)}
      }
      const choose=async(name)=>{
        await ordinaryPopup.locator('button > strong').filter({hasText:new RegExp('^'+name+'$')}).click()
        await ordinaryPopup.waitFor({state:'detached'})
      }
      const toggle=process.platform==='darwin'?'Meta':'Control'
      await clickNamed(viewport,'loner');await check('initial',1,'loner')
      await modified('loner',toggle);await check('soleToggle',1,'loner')
      await modified('tip','Shift');await ordinaryPopup.waitFor({state:'visible'});await choose('tip');await check('add',2,'tip')
      await modified('tip',toggle);await ordinaryPopup.waitFor({state:'visible'})
      await window.keyboard.press('Escape');await ordinaryPopup.waitFor({state:'detached'});await check('cancel',2,'tip')
      await modified('tip',toggle);await ordinaryPopup.waitFor({state:'visible'});await choose('tip');await check('toggle',1,'loner')
      const box=await viewport.boundingBox()
      await window.keyboard.down('Shift')
      try{await viewport.click({position:{x:box.width*.5,y:box.height*.90}})}finally{await window.keyboard.up('Shift')}
      await check('modifiedBlank',1,'loner')
      await viewport.focus();await window.keyboard.press('Escape');await check('clear',0)
    }
    const overlapSpace=async (viewport,ts=false)=>{
      const waitPaint=()=>viewport.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
      const primary=frame.locator('text.overlay-element-identity-primary-selected')
      const loner=primary.filter({hasText:/^loner$/})
      const focused=async target=>assert.ok(await target.evaluate(el=>el.ownerDocument.hasFocus()&&el.ownerDocument.activeElement===el))
      const points=()=>frame.locator('text[data-element-identity]').evaluateAll(labels=>Object.fromEntries(
        labels.filter(el=>['base','tip','loner'].includes(el.textContent)).map(el=>[el.textContent,
          {x:Number(el.getAttribute('x'))-8,y:Number(el.getAttribute('y'))+8}])))
      const tip=(await points()).tip
      await clickNamed(viewport,'tip')
      await ordinaryPopup.waitFor()
      await window.keyboard.press('Enter')
      await ordinaryPopup.waitFor({state:'detached'})
      await primary.waitFor()
      assert.equal(await cursorAt(viewport,tip),'grab','stationary pointer after overlap confirmation')
      await focused(viewport)
      await window.keyboard.press('Space')
      assert.equal(await cursorAt(viewport,tip),'grab','Space without panning after overlap confirmation')
      await window.keyboard.press('Escape')
      await primary.waitFor({state:'detached'})
      assert.equal(await cursorAt(viewport,tip),'grab','stationary pointer after clearing selection')
      await clickNamed(viewport,'loner')
      await loner.waitFor()
      const before=await points()
      assert.deepEqual(Object.keys(before).sort(),['base','loner','tip'])
      await focused(viewport)
      await window.keyboard.down('Space')
      await waitPaint()
      await window.keyboard.up('Space')
      await waitPaint()
      assert.equal(await cursorAt(viewport,before.loner),'grab','Space without panning over a single point')
      assert.deepEqual(await primary.allTextContents(),['loner'])
      assert.deepEqual(await points(),before)
      await clickNamed(viewport,'tip')
      await ordinaryPopup.waitFor()
      const active=ordinaryPopup.locator('button[role=option][aria-selected=true]')
      const rows=ordinaryPopup.locator('button[role=option] strong')
      // The TS fixture also exposes its actual path-end projection.
      // Candidate roster parity is a separate owner; test keyboard
      // precedence against each exact current normal roster.
      assert.deepEqual((await rows.allTextContents()).sort(),ts?['edgeLine','edgeLine.end','tip']:['edgeLine','tip'])
      const preview=await active.locator('strong').textContent()
      // Opening keeps Canvas focus. A row also has its own Space route
      // which must suppress native button activation on key release.
      for(const target of [viewport,active]){
        if(target===active)await active.focus()
        await focused(target)
        await window.keyboard.press('Space')
        await focused(target)
        assert.equal(await active.locator('strong').textContent(),preview)
        assert.deepEqual(await points(),before)
      }
      await window.keyboard.press('Escape')
      await ordinaryPopup.waitFor({state:'detached'})
      await focused(viewport)
      await loner.waitFor()
      assert.equal(await cursorAt(viewport,tip),'grab','stationary pointer after overlap cancellation')
      assert.deepEqual(await primary.allTextContents(),['loner'])
      assert.deepEqual(await points(),before)
      const fill=await loner.evaluate(el=>getComputedStyle(el).fill)
      // No intervening click or focus repair. Start on geometry so a
      // normal selection or point drag cannot masquerade as panning.
      const box=await viewport.boundingBox(),x=box.x+before.base.x,y=box.y+before.base.y
      await window.mouse.move(x,y)
      await window.keyboard.down('Space')
      await window.mouse.down()
      await window.mouse.move(x+12,y-7,{steps:4})
      await window.mouse.up()
      await window.keyboard.up('Space')
      const deadline=Date.now()+5000
      let after
      do{
        after=await points()
        if(Math.abs(after.base.x-before.base.x-12)<1)break
        if(Date.now()>deadline)throw Error('Space drag after overlap Escape did not pan')
        await viewport.evaluate(()=>new Promise(resolve=>requestAnimationFrame(resolve)))
      }while(true)
      for(const name of Object.keys(before)){
        assert.ok(Math.abs(after[name].x-before[name].x-12)<1,name+' pan X')
        assert.ok(Math.abs(after[name].y-before[name].y+7)<1,name+' pan Y')
      }
      assert.equal(await ordinaryPopup.count(),0)
      assert.deepEqual(await primary.allTextContents(),['loner'])
      assert.equal(await loner.evaluate(el=>getComputedStyle(el).fill),fill)
      await window.keyboard.press('Escape')
      await primary.waitFor({state:'detached'})
      return fill
    }
    const passiveHover=async (viewport,legacyProjection)=>{
      const marker=name=>frame.locator('text[data-element-identity]').filter({hasText:new RegExp('^'+name+'$')})
      const position=name=>marker(name).evaluate(el=>({x:Number(el.getAttribute('x'))-8,y:Number(el.getAttribute('y'))+8}))
      const base=await position('base'),tip=await position('tip')
      const popup=frame.locator('.canvas-hover-identity-candidate-menu')
      const hovered=frame.locator('text.overlay-element-identity-hovered')
      const loner=await position('loner'),line={x:(base.x+tip.x)/2,y:base.y}
      await viewport.hover({position:loner})
      await hovered.filter({hasText:/^loner$/}).waitFor()
      assert.equal(await cursorAt(viewport,loner),'grab')
      assert.equal(await popup.count(),0)
      await viewport.hover({position:line})
      await hovered.filter({hasText:/^edgeLine$/}).waitFor()
      assert.equal(await cursorAt(viewport,line),'crosshair')
      assert.equal(await popup.count(),0)
      await viewport.hover({position:tip})
      await hovered.filter({hasText:/^tip$/}).waitFor()
      assert.equal(await cursorAt(viewport,tip),'grab')
      await popup.waitFor()
      // #3857 suppresses structural endpoints only as persistent captions;
      // TypeScript's explicit structural reference stays inspectable on hover.
      assert.deepEqual(await popup.locator('[role=option] strong').allTextContents(),legacyProjection?['edgeLine']:['edgeLine.end','edgeLine'])
      const appearance=await popup.evaluate(el=>{
        const c=getComputedStyle(el)
        return [c.backgroundColor,c.color,c.borderTopColor,c.pointerEvents]
      })
      assert.equal(appearance[3],'none')
      assert.equal(await frame.locator('.overlay-element-identity-primary-selected').count(),0)
      // Cross-webview moves in Electron do not consistently deliver a
      // pointerleave to the nested legacy iframe. Move to a verified blank
      // position inside its actual viewport instead; DOM cancellation is
      // separately covered by the hover lifecycle tests.
      const bounds=await viewport.boundingBox()
      const blank={x:bounds.width*.5,y:bounds.height*.9}
      await viewport.hover({position:blank})
      await popup.waitFor({state:'detached'})
      await hovered.first().waitFor({state:'detached'})
      assert.equal(await cursorAt(viewport,blank),'crosshair')
      return appearance
    }
    const legacyRectangleStyles=await rectangles(legacy,true)
    await modifierClicks(legacy,true)
    const legacyHover=await passiveHover(legacy,true)
    let oldAppearance
    for(const clear of [()=>window.keyboard.press('Control+Shift+d'),paletteClear]){
      await clickNamed(legacy,'tip');await ordinaryPopup.waitFor({state:'visible'})
      oldAppearance=await popupAppearance()
      const oldRows=await ordinaryPopup.locator('button > strong').allTextContents()
      assert.ok(oldRows.includes('tip')&&oldRows.includes('edgeLine'))
      await window.keyboard.press('ArrowDown');await ordinaryPopup.locator('[aria-selected=true]').getByText(oldRows[1],{exact:true}).waitFor()
      await window.keyboard.press('ArrowUp');await ordinaryPopup.locator('[aria-selected=true]').getByText(oldRows[0],{exact:true}).waitFor()
      await ordinaryPopup.locator('button > strong').filter({hasText:/^tip$/}).click()
      await ordinaryPopup.waitFor({state:'detached'});await selectedGlow.first().waitFor({state:'visible'})
      await clear();await selectedGlow.first().waitFor({state:'detached'})
    }
    const legacySelectionFill=await overlapSpace(legacy)
    writeFileSync(join(workspace,'legacy-clear-done'),'ok')
    await waitCommandStep('TS clear selection ready')
    const chooseTip=async()=>{
      await clickNamed(canvas,'tip');await ordinaryPopup.waitFor({state:'visible'})
      const style=await popupAppearance()
      assert.deepEqual(style,oldAppearance,'shared ordinary popup appearance in legacy and TypeScript')
      const rows=await ordinaryPopup.locator('button > strong').allTextContents()
      assert.ok(rows.includes('tip')&&rows.includes('edgeLine'))
      await ordinaryPopup.locator('button > strong').filter({hasText:/^tip$/}).click()
      await ordinaryPopup.waitFor({state:'detached'})
    }
    const canvas=frame.locator('canvas'),tsSelected=frame.locator('.overlay-element-identity-primary-selected')
    assert.deepEqual(await rectangles(canvas,false),legacyRectangleStyles,'legacy/TS live rectangle styles')
    await modifierClicks(canvas,false)
    assert.deepEqual(await passiveHover(canvas,false),legacyHover,'legacy/TS passive hover appearance')
    for(const clear of [()=>window.keyboard.press('Control+Shift+d'),paletteClear,()=>nativeClear(canvas)]){
      await chooseTip();await tsSelected.first().waitFor({state:'visible'})
      await clear();await tsSelected.first().waitFor({state:'detached'})
    }
    assert.equal(await overlapSpace(canvas,true),legacySelectionFill,'restored selection appearance after overlap Escape')
    for(const mode of ['middle','space','capture-loss']){
      await frame.locator('[data-command-id="fitDrawing"]').click()
      await chooseTip();await tsSelected.first().waitFor({state:'visible'})
      const box=await canvas.boundingBox(),x=box.x+box.width*.7,y=box.y+box.height*.83
      await window.mouse.move(x,y)
      if(mode==='space')await window.keyboard.down('Space')
      await window.mouse.down({button:mode==='space'?'left':'middle'})
      await window.mouse.move(x+12,y+7)
      writeFileSync(join(workspace,'ts-clear-'+mode+'-active'),'ok')
      await waitCommandStep('TS clear '+mode+' active disabled')
      if(mode==='space')await window.keyboard.up('Space')
      if(mode==='capture-loss'){
        assert.equal(await canvas.evaluate(el=>{
          el.dataset.testClearLostCapture='false'
          el.addEventListener('lostpointercapture',()=>{el.dataset.testClearLostCapture='true'},{once:true})
          if(!el.hasPointerCapture(1))return false
          el.releasePointerCapture(1);return true
        }),true,'actual middle pointer capture held')
        await window.mouse.move(x+13,y+8)
        await frame.locator('canvas[data-test-clear-lost-capture="true"]').waitFor({state:'attached'})
      }
      await window.mouse.up({button:mode==='space'?'left':'middle'})
      writeFileSync(join(workspace,'ts-clear-'+mode+'-released'),'ok')
      await waitCommandStep('TS clear '+mode+' restored')
      await tsSelected.first().waitFor({state:'visible'})
      await window.keyboard.press('Control+Shift+d');await tsSelected.first().waitFor({state:'detached'})
      writeFileSync(join(workspace,'ts-clear-'+mode+'-done'),'ok')
    }
    await frame.locator('[data-command-id="fitDrawing"]').click()
    const draggable=frame.locator('[data-command-id="toggleCanvasDraggableTargets"]')
    await draggable.click()
    await chooseTip();await tsSelected.first().waitFor({state:'visible'})
    await window.keyboard.press('Escape')
    await frame.locator('[data-command-id="toggleCanvasDraggableTargets"][aria-pressed="false"]').waitFor()
    await tsSelected.first().waitFor({state:'visible'})
    await window.keyboard.press('Escape');await tsSelected.first().waitFor({state:'detached'})
    writeFileSync(join(workspace,'ts-clear-done'),'ok')
    await waitCommandStep('TS selected group clear ready')
    await nativeClear(canvas)
    writeFileSync(join(workspace,'ts-group-clear-done'),'ok')
    await waitCommandStep('TS selected group element clear ready')
    await nativeClear(canvas,'first.mark')
    const box=await canvas.boundingBox()
    await canvas.click({button:'right',position:{x:box.width*.5,y:box.height*.87}})
    assert.equal(await canvas.evaluate(el=>JSON.parse(el.dataset.vscodeContext).webviewSection),'blank')
    await menu.getByText('Viewport',{exact:true}).first().waitFor({state:'visible'})
    assert.equal(await menu.getByText(/^(nuinuiCAD: )?Clear Selection$/).count(),0)
    await window.keyboard.press('Escape')
    writeFileSync(join(workspace,'ts-group-element-clear-done'),'ok')
  }
  if(testScenario==='blankMenu'){
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame')
    const menu=window.locator('.monaco-menu:visible')
    let menuIndex=0,menuLane='legacy'
    const choose=async(viewport,group,label,excluded=[])=>{
      const box=await viewport.boundingBox()
      await viewport.click({position:{x:box.width*.5,y:box.height*.82}})
      const focusDeadline=Date.now()+5000
      while(!await viewport.evaluate(el=>el.ownerDocument.hasFocus()&&el.ownerDocument.activeElement===el)){
        if(Date.now()>focusDeadline)throw Error('Native Canvas focus not restored before context menu')
        await new Promise(r=>setTimeout(r,30))
      }
      await viewport.click({button:'right',position:{x:box.width*.5,y:box.height*.82}})
      if(menuLane==='ts')assert.equal(await viewport.evaluate(el=>JSON.parse(el.dataset.vscodeContext).webviewSection),'blank','actual right-click blank context')
      const category=menu.getByText(group,{exact:true}).first()
      await category.waitFor({state:'visible',timeout:15000})
      const categoryRow=category.locator('xpath=ancestor::*[@role="menuitem"][1]')
      await categoryRow.hover()
      await categoryRow.click({delay:150})
      const item=menu.getByText(label,{exact:true}).first()
      process.stdout.write(menuLane+' '+group+' '+label+' menu '+JSON.stringify(await menu.locator('.action-label').allTextContents())+'\n')
      await item.waitFor({state:'visible',timeout:15000})
      for(const name of excluded)assert.equal(await menu.getByText(name,{exact:true}).count(),0)
      await item.locator('xpath=ancestor::*[@role="menuitem"][1]').click({button:'left',delay:150,timeout:15000})
      await menu.first().waitFor({state:'hidden',timeout:10000})
      writeFileSync(join(workspace,menuLane+'-menu-'+(++menuIndex)),'ok')
    }
    // Both native surfaces use the actual shared ribbon and its rendered
    // marker position rather than coordinate/name guesses or test commands.
    const hiddenDraggable=async(viewport,ts)=>{
      const command=id=>frame.locator(`[data-command-id="${id}"]`)
      const points=command('toggleCanvasPoints'),aid=command('toggleCanvasDraggableTargets')
      const loner=frame.locator('text[data-element-identity]').filter({hasText:/^loner$/})
      const position=await loner.evaluate(el=>({x:Number(el.getAttribute('x'))-8,y:Number(el.getAttribute('y'))+8}))
      assert.equal(await points.getAttribute('aria-pressed'),'true')
      assert.equal(await aid.getAttribute('aria-pressed'),'false')
      await points.click();await frame.locator('[data-command-id="toggleCanvasPoints"][aria-pressed="false"]').waitFor()
      const selected=frame.locator('text.overlay-element-identity-primary-selected').filter({hasText:/^loner$/})
      await viewport.click({position});await selected.waitFor({state:'detached'})
      await aid.click();await frame.locator('[data-command-id="toggleCanvasDraggableTargets"][aria-pressed="true"]').waitFor()
      const id=ts?JSON.stringify(['loner']):await loner.getAttribute('data-element-identity')
      const ring=frame.locator(`[data-draggable-point='${id}']`)
      await ring.waitFor({state:'visible'})
      const actual=await ring.evaluate(el=>({x:Number(el.getAttribute('cx')),y:Number(el.getAttribute('cy'))}))
      await viewport.hover({position:actual})
      await viewport.click({position:actual});await selected.waitFor({state:'visible'})
      if(ts){
        writeFileSync(join(workspace,'ts-hidden-draggable-selected'),'ok');await waitCommandStep('TS hidden draggable selected verified')
        const box=await viewport.boundingBox()
        await window.mouse.move(box.x+actual.x,box.y+actual.y);await window.mouse.down();await window.mouse.move(box.x+actual.x+15,box.y+actual.y)
        writeFileSync(join(workspace,'ts-hidden-draggable-moved'),'ok');await waitCommandStep('TS hidden draggable native drag admitted')
        await window.keyboard.press('Escape');await window.mouse.up()
        await ring.waitFor({state:'visible'})
      }
      await aid.click();await ring.waitFor({state:'detached'})
      await viewport.click({position:actual});await selected.waitFor({state:'detached'})
      await points.click();await frame.locator('[data-command-id="toggleCanvasPoints"][aria-pressed="true"]').waitFor()
      if(ts)writeFileSync(join(workspace,'ts-hidden-draggable-done'),'ok')
    }
    const exercise=async(viewport,ts)=>{
      menuLane=ts?'ts':'legacy';menuIndex=0
      const pressed=(id,state)=>frame.locator(`[data-command-id="${id}"][aria-pressed="${state}"]`).waitFor()
      const x=name=>frame.locator('text[data-element-identity]').filter({hasText:new RegExp('^'+name+'$')}).evaluate(el=>Number(el.getAttribute('x')))
      const distance=async()=>Math.abs(await x('tip')-await x('base'))
      const waitDistance=async(predicate)=>{
        const deadline=Date.now()+5000
        let actual
        while(!predicate(actual=await distance())){
          if(Date.now()>deadline)throw Error('Actual viewport did not change: '+actual)
          await new Promise(r=>setTimeout(r,30))
        }
        return actual
      }
      const initial=await distance()
      await choose(viewport,'Viewport','Zoom In');const zoomed=await waitDistance(v=>v>initial+1)
      await choose(viewport,'Viewport','Zoom Out');await waitDistance(v=>Math.abs(v-initial)<1)
      await choose(viewport,'Viewport','Reset View');await waitDistance(v=>Math.abs(v-40)<1)
      const fitBox=await viewport.boundingBox()
      const fitted=40*Math.min((fitBox.width-64)/40,(fitBox.height-64)/25,20)
      await choose(viewport,'Viewport','Fit Drawing');await waitDistance(v=>Math.abs(v-fitted)<1)
      for(const [name,id] of [['Point Names','toggleCanvasPointNames'],['Points','toggleCanvasPoints'],['Geometry Names','toggleCanvasGeometryNames'],['Direction Arrows','toggleCanvasDirectionArrows'],['Fills','toggleCanvasFills']]){
        const current=await frame.locator(`[data-command-id="${id}"]`).getAttribute('aria-pressed')
        const initial=current==='true'
        const excluded=[(initial?'Show ':'Hide ')+name]
        await choose(viewport,'Display',(initial?'Hide ':'Show ')+name,excluded)
        await pressed(id,String(!initial))
        await choose(viewport,'Display',(initial?'Show ':'Hide ')+name,[(initial?'Hide ':'Show ')+name])
        await pressed(id,String(initial))
      }
      if(ts){
        const markers=frame.locator('[data-draggable-point]')
        const toggle=frame.locator('[data-command-id="toggleCanvasDraggableTargets"]')
        assert.equal(await markers.count(),0)
        await choose(viewport,'Display','Show Draggable Targets');await pressed('toggleCanvasDraggableTargets','true')
        await markers.first().waitFor({state:'visible',timeout:5000})
        assert.deepEqual(await markers.evaluateAll(els=>els.map(el=>el.getAttribute('data-draggable-point')).sort()),['base','loner','tip'].map(name=>JSON.stringify([name])).sort())
        assert.equal(await markers.first().getAttribute('r'),'10.5')
        assert.equal(await markers.first().evaluate(el=>getComputedStyle(el).strokeWidth),'2.25px')
        await choose(viewport,'Display','Hide Draggable Targets');await pressed('toggleCanvasDraggableTargets','false')
        await markers.first().waitFor({state:'detached'})
        await toggle.click();await pressed('toggleCanvasDraggableTargets','true')
        await markers.first().waitFor({state:'visible'})
        await frame.locator('[data-command-id="toggleCanvasPoints"]').click()
        await pressed('toggleCanvasPoints','false');await markers.first().waitFor({state:'visible'})
        assert.deepEqual(await markers.evaluateAll(els=>els.map(el=>el.getAttribute('data-draggable-point')).sort()),['base','loner','tip'].map(name=>JSON.stringify([name])).sort(),'explicit draggable aids remain visible when ordinary points are hidden')
        await frame.locator('[data-command-id="toggleCanvasPoints"]').click()
        await pressed('toggleCanvasPoints','true');await markers.first().waitFor({state:'visible'})
        await toggle.click();await pressed('toggleCanvasDraggableTargets','false')
        await markers.first().waitFor({state:'detached'})
      }else{
        const markers=frame.locator('[data-draggable-point]')
        await choose(viewport,'Display','Show Draggable Targets');await pressed('toggleCanvasDraggableTargets','true')
        await markers.first().waitFor({state:'visible'})
        assert.equal(await markers.first().getAttribute('r'),'10.5')
        assert.equal(await markers.first().evaluate(el=>getComputedStyle(el).strokeWidth),'2.25px')
        await choose(viewport,'Display','Hide Draggable Targets');await pressed('toggleCanvasDraggableTargets','false')
        await markers.first().waitFor({state:'detached'})
      }
      await choose(viewport,'Grid','Hide Grid');await pressed('toggleCanvasGrid','false')
      await choose(viewport,'Grid','Show Grid');await pressed('toggleCanvasGrid','true')
      await choose(viewport,'Grid','Enable Grid Snap');await pressed('toggleCanvasGridSnap','true')
      await choose(viewport,'Grid','Disable Grid Snap');await pressed('toggleCanvasGridSnap','false')
      if(ts){writeFileSync(join(workspace,'ts-blank-menu-state'),'ok');await waitCommandStep('TS blank menu state recorded')}
      await choose(viewport,'Grid','Grid Settings…')
      const picker=window.locator('.quick-input-widget:visible')
      await picker.getByText('Spacing: 10 mm',{exact:true}).waitFor()
      await window.keyboard.press('Escape')
      await picker.waitFor({state:'hidden'})
      if(ts){
        const base=frame.locator('text[data-element-identity]').filter({hasText:/^base$/})
        const p=await base.evaluate(el=>({x:Number(el.getAttribute('x'))-8,y:Number(el.getAttribute('y'))+8}))
        await viewport.click({button:'right',position:p})
        assert.notEqual(await viewport.evaluate(el=>JSON.parse(el.dataset.vscodeContext).webviewSection),'blank','actual geometry must not expose blank view menu')
        await window.keyboard.press('Escape')
      }
      // The global marker toggle is also part of the actual element context.
      // Use the isolated point, not an overlapping line endpoint.
      if(ts)await waitCommandStep('TS element menu ready')
      const loner=frame.locator('text[data-element-identity]').filter({hasText:/^loner$/})
      const position=await loner.evaluate(el=>({x:Number(el.getAttribute('x'))-8,y:Number(el.getAttribute('y'))+8}))
      await viewport.click({position})
      const selectedLoner=frame.locator('text.overlay-element-identity-primary-selected').filter({hasText:/^loner$/})
      await selectedLoner.waitFor({state:'visible'})
      const markers=frame.locator('[data-draggable-point]')
      for(const [action,opposite,on] of [['Show Draggable Targets','Hide Draggable Targets',true],['Hide Draggable Targets','Show Draggable Targets',false]]){
        await viewport.click({button:'right',position})
        if(ts){
          const context=await viewport.evaluate(el=>JSON.parse(el.dataset.vscodeContext))
          assert.equal(context.webviewSection,'element')
          assert.equal(context['nuinuiCAD.showCanvasDraggableTargets'],!on)
        }
        const item=menu.getByText(new RegExp('^(nuinuiCAD: )?'+action+'$')).first()
        await item.waitFor({state:'visible',timeout:15000})
        assert.equal(await menu.getByText(new RegExp('^(nuinuiCAD: )?'+opposite+'$')).count(),0)
        await item.locator('xpath=ancestor::*[@role="menuitem"][1]').click({button:'left',delay:150,timeout:15000})
        await menu.first().waitFor({state:'hidden',timeout:10000})
        await pressed('toggleCanvasDraggableTargets',String(on))
        if(on)await markers.first().waitFor({state:'visible'})
        else await markers.first().waitFor({state:'detached'})
        await selectedLoner.waitFor({state:'visible'})
        writeFileSync(join(workspace,menuLane+'-element-'+(on?'shown':'hidden')),'ok')
        if(ts)await waitCommandStep('TS element menu '+(on?'shown':'hidden')+' verified')
      }
      await viewport.focus();await window.keyboard.press('Escape')
    }
    await waitCommandStep('legacy blank menu')
    await exercise(frame.locator('[data-canvas-viewport]'),false)
    await hiddenDraggable(frame.locator('[data-canvas-viewport]'),false)
    writeFileSync(join(workspace,'legacy-blank-menu-done'),'ok')
    await waitCommandStep('TS blank menu')
    await exercise(frame.locator('canvas'),true)
    writeFileSync(join(workspace,'ts-blank-menu-done'),'ok')
    await waitCommandStep('TS draggable source refresh')
    const draggableCanvas=frame.locator('canvas'),markers=frame.locator('[data-draggable-point]')
    const paletteToggle=async()=>{
      await draggableCanvas.focus()
      await window.keyboard.press('F1')
      const input=window.locator('.quick-input-widget:visible input')
      await input.fill('>nuinuiCAD: Toggle Draggable Targets')
      await window.locator('.quick-input-widget:visible').getByText('nuinuiCAD: Toggle Draggable Targets',{exact:true}).first().waitFor()
      await window.keyboard.press('Enter')
    }
    await paletteToggle()
    await markers.first().waitFor({state:'visible'})
    assert.deepEqual(await markers.evaluateAll(els=>els.map(el=>el.getAttribute('data-draggable-point')).sort()),['base','loner','tip'].map(name=>JSON.stringify([name])).sort())
    writeFileSync(join(workspace,'ts-draggable-palette-on'),'ok')
    await waitCommandStep('TS draggable formula accepted')
    const formulaGeneration=readFileSync(join(workspace,'ts-draggable-formula-generation'),'utf8')
    await frame.locator(`svg[data-draggable-roster-generation="${formulaGeneration}"]`).waitFor({state:'attached'})
    assert.deepEqual(await markers.evaluateAll(els=>els.map(el=>el.getAttribute('data-draggable-point')).sort()),['base','loner'].map(name=>JSON.stringify([name])).sort(),'both-fixed formula removes only its stale marker')
    writeFileSync(join(workspace,'ts-draggable-formula-hidden'),'ok')
    await waitCommandStep('TS draggable literal accepted')
    await markers.first().waitFor({state:'visible'})
    assert.deepEqual(await markers.evaluateAll(els=>els.map(el=>el.getAttribute('data-draggable-point')).sort()),['base','loner','tip'].map(name=>JSON.stringify([name])).sort())
    writeFileSync(join(workspace,'ts-draggable-literal-visible'),'ok')
    await waitCommandStep('TS draggable hidden generation revealed')
    await markers.first().waitFor({state:'visible'})
    assert.deepEqual(await markers.evaluateAll(els=>els.map(el=>el.getAttribute('data-draggable-point')).sort()),['base','loner','tip'].map(name=>JSON.stringify([name])).sort())
    writeFileSync(join(workspace,'ts-draggable-hidden-recovered'),'ok')
    await waitCommandStep('TS draggable overlap accepted')
    const overlapGeneration=readFileSync(join(workspace,'ts-draggable-overlap-generation'),'utf8')
    await frame.locator(`svg[data-draggable-roster-generation="${overlapGeneration}"]`).waitFor({state:'attached'})
    assert.deepEqual(await markers.evaluateAll(els=>els.map(el=>el.getAttribute('data-draggable-point')).sort()),['base','loner'].map(name=>JSON.stringify([name])).sort(),'fixed overlapping point suppresses only tip ring')
    writeFileSync(join(workspace,'ts-draggable-overlap-hidden'),'ok')
    await waitCommandStep('TS draggable nonoverlap restored')
    await markers.first().waitFor({state:'visible'})
    assert.deepEqual(await markers.evaluateAll(els=>els.map(el=>el.getAttribute('data-draggable-point')).sort()),['base','loner','tip'].map(name=>JSON.stringify([name])).sort())
    writeFileSync(join(workspace,'ts-draggable-restored-visible'),'ok')
    await waitCommandStep('TS draggable stale roster held')
    await paletteToggle()
    await markers.first().waitFor({state:'detached'})
    writeFileSync(join(workspace,'ts-draggable-disabled'),'ok')
    await waitCommandStep('TS draggable stale roster refused')
    assert.equal(await markers.count(),0)
    writeFileSync(join(workspace,'ts-draggable-refresh-done'),'ok')
    await waitCommandStep('TS hidden draggable overlay ready')
    await hiddenDraggable(draggableCanvas,true)
    await waitCommandStep('TS hidden draggable no reevaluation and exact Source unchanged PASS')
    await waitCommandStep('TS selected blank menu negative')
    const selectedCanvas=frame.locator('canvas'),selectedBox=await selectedCanvas.boundingBox()
    await selectedCanvas.click({button:'right',position:{x:selectedBox.width*.5,y:selectedBox.height*.82}})
    assert.notEqual(await selectedCanvas.evaluate(el=>JSON.parse(el.dataset.vscodeContext).webviewSection),'blank','multi-path live reveal selection must not expose blank context menus')
    assert.equal(await menu.getByText('Viewport',{exact:true}).count(),0)
    await window.keyboard.press('Escape')
    writeFileSync(join(workspace,'ts-selected-blank-checked'),'ok')
  }
  if(testScenario==='pickMarkers'){
    const source=window.locator('.monaco-editor .view-lines:visible').first()
    for(const [id,body] of [['light','vs'],['dark','vs-dark'],['contrast','hc-black'],['lightContrast','hc-light']]){
      await waitCommandStep('marker theme '+id,25000)
      await window.locator('.monaco-workbench.'+body).first().waitFor({timeout:4000})
      await window.waitForFunction(()=>Array.from(document.querySelectorAll('.view-line span')).some(s=>
        /(?:Select a path|パスを選択).*Enter/.test(getComputedStyle(s,'::after').content)),undefined,{timeout:7000})
      const stats=await source.evaluate(root=>{
        const editor=root.closest('.monaco-editor')
        const boxes=Array.from(editor.querySelectorAll('.view-overlays [class*="TextEditorDecorationType"]'))
          .filter(s=>getComputedStyle(s).borderTopStyle==='solid'&&parseFloat(getComputedStyle(s).borderTopWidth)>0)
        return boxes.map(el=>{
          const b=el.getBoundingClientRect()
          const spans=Array.from(root.querySelectorAll('.view-line span')).filter(t=>{
            const r=t.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2
            return !t.childElementCount&&x>b.left&&x<b.right&&y>b.top&&y<b.bottom
          })
          return [spans.map(s=>s.textContent).join(''),getComputedStyle(el).borderTopWidth,getComputedStyle(el).borderTopColor]
        })
      })
      console.log('marker style',id,JSON.stringify(stats))
      assert.deepEqual(stats.map(([s,w])=>[s,w]).sort(),[['pick.path()','2px'],['pick.point()','1px'],['pick.point()','1px']])
      assert.ok(stats.every(([, ,color])=>color!=='rgba(0, 0, 0, 0)'))
      writeFileSync(join(workspace,'marker-'+id),'ok')
    }
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame')
    const canvas=frame.locator('canvas:not([data-immutable-geometry-reveal])')
    for(const [step,name] of [['first marker shortcut','other'],['reopened point marker shortcut','c'],
      ['inserted marker queued','other'],['tab to point marker shortcut','c'],['mixed options marker shortcut','c']]){
      if(step==='tab to point marker shortcut'){
        await waitCommandStep('inserted path ready for native Tab')
        await window.keyboard.press('Tab')
      }
      await waitCommandStep(step,30000)
      if(step!=='inserted marker queued'){
        await window.locator('.monaco-editor.focused .view-lines').first().waitFor({state:'visible',timeout:5000})
        await window.keyboard.press('Alt+Enter')
      }
      if(step==='tab to point marker shortcut'){
        await waitCommandStep('point marker candidates held')
        // Keep the panel visible but interrupt focus while the first reply
        // is pending. Candidates must appear without another key or click.
        await canvas.evaluate(el=>{el.focus();el.blur()})
        assert.equal(await canvas.evaluate(el=>el.ownerDocument.activeElement===el),false)
        writeFileSync(join(workspace,'marker-focus-shift'),'ok')
      }
      const shape=frame.locator("[data-pick-id='"+JSON.stringify([name])+"']").first()
      await shape.waitFor({state:'attached',timeout:10000})
      const position=await shape.evaluate(el=>el.points?{x:(el.points[1].x+el.points[2].x)/2,y:(el.points[1].y+el.points[2].y)/2}:{x:el.cx.baseVal.value,y:el.cy.baseVal.value})
      await canvas.hover({position,timeout:4000})
      assert.equal(await canvas.evaluate(el=>getComputedStyle(el).cursor),'pointer')
      await canvas.click({position,timeout:4000})
      await frame.locator('.canvas-mode-status-current-reference').filter({hasText:new RegExp('^'+name+'$')}).waitFor({timeout:4000})
      if(step==='first marker shortcut'){
        await canvas.evaluate(()=>{
          // Observe the actual webview protocol without changing its contents.
          const trace=window.pickPublication=[]
          window.addEventListener('message',e=>{
            const event=e.data
            if(event?.type==='verifyReferencePick'){
              const feedback=document.querySelector('.canvas-mode-status.is-reference-pick-compact small')?.textContent
              trace.push({verify:true,feedback,hasArtifact:'wasm' in event})
            }else if(event?.type==='preview'||event?.type==='accept')trace.push(event.type)
          })
        })
      }
      await window.keyboard.press('Enter')
      if(step==='first marker shortcut'){
        await waitCommandStep('partial marker published')
        const events=await canvas.evaluate(()=>window.pickPublication)
        assert.equal(events.length,2)
        assert.equal(events[0].verify,true)
        assert.equal(events[0].hasArtifact,false)
        assert.match(events[0].feedback,/Checking reference|参照を確認中/)
        assert.equal(events[1],'accept')
        writeFileSync(join(workspace,'marker-publication-checked'),'ok')
      }
    }
  }
  if(testScenario==='keyboardPick'){
    const frame=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame')
    const status=frame.locator('header [role=status]')
    const waitLabel=async(label)=>{
      const deadline=Date.now()+15000
      while((await status.textContent())!==label){
        if(Date.now()>deadline)throw Error('Expected keyboard cursor '+label+', got '+await status.textContent())
        await new Promise(r=>setTimeout(r,30))
      }
    }
    await waitCommandStep('TS keyboard Pick')
    await frame.locator('canvas').waitFor()
    await waitForCanvasInput(frame.locator('canvas'))
    await window.keyboard.press('ArrowDown')
    await waitLabel('base · base')
    await window.keyboard.press('ArrowUp')
    await waitLabel('loner · loner')
    await window.keyboard.press('ArrowDown')
    await waitLabel('base · base')
    await window.keyboard.press('ArrowRight')
    await waitLabel('base · alias')
    await window.keyboard.press('ArrowLeft')
    await waitLabel('base · base')
    await window.keyboard.press('ArrowRight')
    await waitLabel('base · alias')
    const staged=frame.locator('.canvas-mode-status-current-reference')
    await window.keyboard.down('Space')
    assert.equal(await staged.count(),0)
    await window.keyboard.up('Space')
    await staged.filter({hasText:/^alias$/}).waitFor({timeout:4000})
    writeFileSync(join(workspace,'keyboard-pick-staged'),'ok')
    await waitCommandStep('TS keyboard alias staged')
    await window.keyboard.press('Enter')
    writeFileSync(join(workspace,'keyboard-pick-done'),'ok')
    await waitCommandStep('TS keyboard Pick focus race')
    const canvas=frame.locator('canvas')
    // Observe the actual response after the app's earlier registered
    // message handler, not the already-existing pending text.
    await canvas.evaluate(el=>{
      const win=el.ownerDocument.defaultView
      el.dataset.testRosterReceipts='[]'
      el.__observeRoster=e=>{
        if(e.data?.type!=='keyboardPickRoster')return
        queueMicrotask(()=>{
          const receipts=JSON.parse(el.dataset.testRosterReceipts)
          receipts.push({roster:e.data.roster,status:el.ownerDocument.querySelector('header [role=status]').textContent})
          el.dataset.testRosterReceipts=JSON.stringify(receipts)
        })
      }
      win.addEventListener('message',el.__observeRoster)
    })
    const receipts=()=>canvas.evaluate(el=>JSON.parse(el.dataset.testRosterReceipts))
    const receiptCount=async(count)=>{
      const deadline=Date.now()+5000
      while((await receipts()).length<count){
        if(Date.now()>deadline)throw Error('Actual released roster response did not arrive')
        await new Promise(r=>setTimeout(r,30))
      }
      return await receipts()
    }
    await window.keyboard.press('ArrowDown')
    await waitCommandStep('TS first roster held')
    await waitLabel('Finding accessible references…')
    await window.keyboard.press('F1')
    const quick=window.locator('.quick-input-widget:visible')
    await quick.waitFor()
    await window.keyboard.press('Escape');await quick.waitFor({state:'hidden'})
    await canvas.focus()
    assert.equal(await canvas.evaluate(el=>el.ownerDocument.hasFocus()&&el.ownerDocument.activeElement===el),true)
    await window.keyboard.press('ArrowDown')
    await waitCommandStep('TS old roster released')
    const old=await receiptCount(1)
    assert.equal(old[0].status,'Finding accessible references…','old roster arrived and was not applied')
    await waitLabel('Finding accessible references…')
    writeFileSync(join(workspace,'keyboard-stale-ignored'),'ok')
    await waitCommandStep('TS fresh roster released')
    const both=await receiptCount(2)
    assert.notEqual(both[0].roster,both[1].roster,'different actual host roster nonces')
    assert.equal(both[1].status,'base · base')
    await canvas.evaluate(el=>el.ownerDocument.defaultView.removeEventListener('message',el.__observeRoster))
    await waitLabel('base · base')
    const selectedLabel=frame.locator('text.overlay-element-identity-primary-selected')
    await selectedLabel.filter({hasText:/^base$/}).waitFor()
    const loner=frame.locator('text[data-element-identity]').filter({hasText:/^loner$/})
    const p=await loner.evaluate(el=>({x:Number(el.getAttribute('x'))-8,y:Number(el.getAttribute('y'))+8}))
    await canvas.click({position:p})
    await selectedLabel.filter({hasText:/^loner$/}).waitFor()
    assert.equal(await selectedLabel.filter({hasText:/^base$/}).count(),0,'pointer claim must replace keyboard highlight during actual proof')
    await window.keyboard.press('Enter')
    writeFileSync(join(workspace,'keyboard-mixed-done'),'ok')
    await waitCommandStep('TS keyboard Pick cancel')
    await window.keyboard.press('ArrowDown');await waitLabel('base · base')
    await window.keyboard.press('Escape')
    writeFileSync(join(workspace,'keyboard-cancel-done'),'ok')
  }
  if(testScenario==='spacePan'){
    const current=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame')
    const marker=(name)=>current.locator('text[data-element-identity]').filter({hasText:new RegExp('^'+name+'$')})
    const position=mark=>mark.evaluate(el=>({x:Number(el.getAttribute('x'))-8,y:Number(el.getAttribute('y'))+8}))
    const focusViewport=async(viewport)=>{
      const box=await viewport.boundingBox()
      await viewport.click({position:{x:box.width*.5,y:box.height*.75}})
      const deadline=Date.now()+10000
      while(!await current.locator(viewport===legacyViewport?'[data-canvas-viewport]':'canvas').evaluate(el=>el.ownerDocument.hasFocus()&&el.ownerDocument.activeElement===el)){
        if(Date.now()>deadline)throw Error('Canvas focus was not acquired')
        await new Promise(r=>setTimeout(r,30))
      }
    }
    const legacyViewport=current.locator('[data-canvas-viewport]')
    const tsViewport=current.locator('canvas')
    const close=(actual,expected,message)=>assert.ok(Math.abs(actual-expected)<1,message+': '+actual+' vs '+expected)
    const pan=async(viewport,mark,releaseFirst=true)=>{
      await focusViewport(viewport)
      const before=await position(mark),box=await viewport.boundingBox()
      // Space alone is inert in ordinary mode.
      if(releaseFirst){await window.keyboard.press('Space');assert.deepEqual(await position(mark),before)}
      const from={x:box.x+before.x,y:box.y+before.y}
      await window.keyboard.down('Space')
      await window.mouse.move(from.x,from.y)
      await window.mouse.down()
      await window.mouse.move(from.x+30,from.y+20,{steps:5})
      const deadline=Date.now()+5000
      while(Math.abs((await position(mark)).x-before.x-30)>1){
        if(Date.now()>deadline)throw Error('Space pointer did not pan actual Canvas')
        await new Promise(r=>setTimeout(r,30))
      }
      if(releaseFirst){
        await window.keyboard.up('Space')
        await window.mouse.move(from.x+60,from.y+40,{steps:4})
        await window.mouse.up()
      }else{
        await window.mouse.up()
        await window.keyboard.up('Space')
      }
      const after=await position(mark)
      close(after.x-before.x,30,'Space pan X')
      close(after.y-before.y,20,'Space pan Y')
    }
    const middlePan=async(viewport,mark)=>{
      await focusViewport(viewport)
      const before=await position(mark),box=await viewport.boundingBox()
      const from={x:box.x+before.x,y:box.y+before.y}
      await viewport.evaluate(el=>el.ownerDocument.addEventListener('pointerdown',e=>{
        el.dataset.testMiddlePrevented=String(e.button===1&&e.defaultPrevented)
      },{once:true}))
      const middle=(type,x,y,pressed)=>control.send('Input.dispatchMouseEvent',{type,x,y,button:type==='mouseMoved'&&!pressed?'none':'middle',buttons:pressed?4:0,clickCount:type==='mouseMoved'?0:1})
      await window.keyboard.down('Space')
      await middle('mouseMoved',from.x,from.y,false)
      await middle('mousePressed',from.x,from.y,true)
      assert.equal(await viewport.evaluate(el=>el.dataset.testMiddlePrevented),'true','middle default action prevented')
      await middle('mouseMoved',from.x+12,from.y+8,true)
      const deadline=Date.now()+5000
      while(Math.abs((await position(mark)).x-before.x-12)>1){
        if(Date.now()>deadline)throw Error('Actual middle pan did not move before Space release')
        await new Promise(r=>setTimeout(r,30))
      }
      await window.keyboard.up('Space')
      await middle('mouseMoved',from.x+30,from.y+20,true)
      while(Math.abs((await position(mark)).x-before.x-30)>1){
        if(Date.now()>deadline)throw Error('Actual middle pan stopped on Space release')
        await new Promise(r=>setTimeout(r,30))
      }
      await middle('mouseReleased',from.x+30,from.y+20,false)
      await middle('mouseMoved',from.x+50,from.y+40,false)
      const after=await position(mark)
      close(after.x-before.x,30,'middle pan survives Space release X')
      close(after.y-before.y,20,'middle pan survives Space release Y')
    }
    await waitCommandStep('legacy space pan')
    await marker('Tip').waitFor()
    await pan(legacyViewport,marker('Tip'))
    await middlePan(legacyViewport,marker('Tip'))
    writeFileSync(join(workspace,'legacy-space-done'),'ok')
    await waitCommandStep('TS space pan')
    await marker('tip').waitFor()
    await pan(tsViewport,marker('base'))
    await middlePan(tsViewport,marker('base'))
    writeFileSync(join(workspace,'ts-space-done'),'ok')
    await waitCommandStep('TS capture loss')
    await focusViewport(tsViewport)
    const capMark=marker('base'),capBefore=await position(capMark),capBox=await tsViewport.boundingBox()
    await tsViewport.evaluate(el=>el.addEventListener('pointerdown',e=>{el.dataset.testPointerId=String(e.pointerId)},{once:true}))
    await window.keyboard.down('Space')
    await window.mouse.move(capBox.x+capBefore.x,capBox.y+capBefore.y)
    await window.mouse.down()
    await window.mouse.move(capBox.x+capBefore.x+12,capBox.y+capBefore.y+8,{steps:4})
    assert.equal(await tsViewport.evaluate(el=>{
      const id=Number(el.dataset.testPointerId);delete el.dataset.testPointerId
      if(!el.hasPointerCapture(id))return false
      el.releasePointerCapture(id);return true
    }),true,'release actual browser pointer capture')
    await window.mouse.move(capBox.x+capBefore.x+45,capBox.y+capBefore.y+30,{steps:4})
    await window.mouse.up();await window.keyboard.up('Space')
    const capAfter=await position(capMark)
    close(capAfter.x-capBefore.x,12,'capture-loss stops further pan X')
    close(capAfter.y-capBefore.y,8,'capture-loss stops further pan Y')
    writeFileSync(join(workspace,'ts-capture-done'),'ok')
    await waitCommandStep('TS native blur')
    await focusViewport(tsViewport)
    const blurMark=marker('base'),blurBefore=await position(blurMark),blurBox=await tsViewport.boundingBox()
    await window.keyboard.down('Space')
    await window.mouse.move(blurBox.x+blurBefore.x,blurBox.y+blurBefore.y)
    await window.mouse.down()
    await window.mouse.move(blurBox.x+blurBefore.x+10,blurBox.y+blurBefore.y+6,{steps:4})
    await window.keyboard.press('F1')
    const quick=window.locator('.quick-input-widget:visible')
    await quick.waitFor()
    await window.mouse.move(blurBox.x+blurBefore.x+50,blurBox.y+blurBefore.y+30,{steps:4})
    await window.mouse.up();await window.keyboard.up('Space')
    await window.keyboard.press('Escape')
    await quick.waitFor({state:'hidden'})
    const blurAfter=await position(blurMark)
    close(blurAfter.x-blurBefore.x,10,'native focus loss stops further pan X')
    close(blurAfter.y-blurBefore.y,6,'native focus loss stops further pan Y')
    writeFileSync(join(workspace,'ts-blur-done'),'ok')

    await waitCommandStep('TS active Pick space pan')
    await marker('tip').waitFor()
    await pan(tsViewport,marker('base'),false)
    await window.keyboard.press('Escape')
    writeFileSync(join(workspace,'ts-pick-space-done'),'ok')
  }
  if(testScenario==='viewportGrid'){
    const waitStep=waitCommandStep
    const chord=process.platform==='darwin'?'Control+Shift+':'Control+Shift+Alt+'
    await waitStep('legacy viewport')
    const legacy=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame')
    const viewport=legacy.locator('[data-canvas-viewport]')
    const pressed=(id,value)=>legacy.locator(`[data-command-id="${id}"][aria-pressed="${value}"]`).waitFor()
    await pressed('toggleCanvasGrid',true)
    await pressed('toggleCanvasGridSnap',false)
    await legacy.getByRole('button',{name:/10 mm · ×5/}).waitFor()
    const ribbonStyle=frame=>frame.locator('[data-command-id="zoomInCanvas"]').evaluate(el=>{
      const cs=getComputedStyle(el),r=getComputedStyle(el.closest('.command-ribbon'))
      return {button:[cs.backgroundColor,cs.color,cs.minWidth,cs.minHeight,cs.padding,cs.borderRadius],
        ribbon:[r.backgroundColor,r.color,r.borderColor,r.borderRadius,r.boxShadow]}
    })
    const legacyRibbonStyle=await ribbonStyle(legacy)

    const legacyBox=await viewport.boundingBox()
    await viewport.click({position:{x:legacyBox.width/2,y:legacyBox.height*0.75}})
    const focusDeadline=Date.now()+10000
    while(!await viewport.evaluate(el=>el.ownerDocument.hasFocus()&&el.ownerDocument.activeElement===el)){
      if(Date.now()>focusDeadline)throw Error('Legacy Canvas native viewport focus not acquired')
      await new Promise(r=>setTimeout(r,30))
    }
    // Observe the physical route and VS Code's forwarded events separately.
    // A document listener alone misses events consumed during window capture.
    const probes=await Promise.all([
      window.locator('body'),
      window.frameLocator('iframe.webview').locator('body'),
      viewport
    ].map(target=>target.evaluateHandle(el=>{
      const doc=el.ownerDocument
      const keys=[]
      const focus=()=>({focused:doc.hasFocus(),active:doc.activeElement?.tagName,targetFocused:doc.activeElement===el})
      const before=focus()
      const record=e=>keys.push({key:e.key,code:e.code,keyCode:e.keyCode,trusted:e.isTrusted,
        target:e.target?.tagName,shift:e.shiftKey,ctrl:e.ctrlKey,alt:e.altKey,...focus()})
      doc.defaultView.addEventListener('keydown',record,true)
      return {read:()=>({before,keys,after:focus()}),stop:()=>doc.defaultView.removeEventListener('keydown',record,true)}
    })))
    const scale=async(key,percent)=>{
      await window.keyboard.press(key)
      const ribbon=legacy.locator('[data-ribbon-id="viewport"]')
      try{
        await ribbon.getByText(percent+'%',{exact:true}).waitFor({timeout:5000})
      }catch(error){
        const [workbench,webview,canvas]=await Promise.all(probes.map(probe=>
          probe.evaluate(p=>p.read()).catch(e=>e.message)))
        console.error('Legacy viewport key',JSON.stringify({key,percent,workbench,webview,canvas,
          actual:await ribbon.innerText({timeout:500}).catch(e=>e.message)}))
        throw error
      }
    }
    await scale(chord+'R',100)
    await scale('=',110)
    await scale('-',100)
    await scale('Shift+=',110)
    await scale(chord+'R',100)
    const rect=await viewport.boundingBox()
    await scale(chord+'F',Math.round(100*Math.min((rect.width-64)/10,(rect.height-64)/5)))
    for(const probe of probes){
      await probe.evaluate(p=>p.stop())
      await probe.dispose()
    }
    writeFileSync(join(workspace,'legacy-zoom'),'ok')
    const palette=window.locator('.quick-input-widget:visible')
    const focusForPalette=async(frame,lane)=>{
      const target=lane==='legacy'?frame.locator('[data-canvas-viewport]'):frame.locator('canvas').first()
      await target.focus()
      const deadline=Date.now()+10000
      while(!await target.evaluate(el=>el.ownerDocument.hasFocus()&&el.ownerDocument.activeElement===el)){
        if(Date.now()>deadline)throw Error('Canvas focus did not return before opening native palette: '+lane)
        await new Promise(r=>setTimeout(r,30))
      }
    }
    const viewportPaletteCommand=async(title,frame,lane)=>{
      await focusForPalette(frame,lane)
      await window.keyboard.press('F1')
      await palette.waitFor({state:'visible'})
      const field=palette.locator('.quick-input-box input').first()
      await field.fill('>nuinuiCAD: '+title)
      // Match the complete command label, not a highlighted search
      // substring (e.g. Toggle Grid also occurs inside Toggle Grid Snap).
      const label=palette.locator('a').filter({hasText:new RegExp('^nuinuiCAD: '+title+'$','u')})
      await label.waitFor({state:'visible',timeout:15000})
      const row=label.locator('xpath=ancestor::div[contains(concat(" ",normalize-space(@class)," ")," monaco-list-row ")][1]')
      assert.equal(await row.count(),1,'exact native palette row '+title)
      process.stdout.write('Palette action '+title+': '+JSON.stringify(await row.innerText())+'\n')
      await label.click()
      await palette.waitFor({state:'hidden',timeout:15000})
    }
    const paletteGridSettings=async(frame,lane)=>{
      await focusForPalette(frame,lane)
      await window.keyboard.press('F1')
      const field=palette.locator('.quick-input-box input').first()
      await field.fill('>Configure Canvas Grid')
      const label=palette.locator('a').filter({hasText:/^nuinuiCAD: Configure Canvas Grid…$/u})
      await label.waitFor({state:'visible',timeout:15000})
      await label.locator('xpath=ancestor::div[contains(concat(" ",normalize-space(@class)," ")," monaco-list-row ")][1]').click()
      await palette.getByText(/^Spacing: /u).first().waitFor({state:'visible',timeout:15000})
      await palette.getByText(/^Major interval: /u).first().waitFor({state:'visible',timeout:15000})
      await window.keyboard.press('Escape')
      await palette.waitFor({state:'hidden'})
    }
    const verifyPalette=async(frame,expectedFit,gridOn,snapOn,leaveCentered,lane)=>{
      let step=0
      const done=()=>writeFileSync(join(workspace,lane+'-palette-step-'+(++step)),'ok')
      const ribbon=frame.locator('[data-ribbon-id="viewport"]')
      const percent=async(value)=>ribbon.getByText(value+'%',{exact:true}).waitFor({state:'visible',timeout:15000})
      const button=(id,state)=>frame.locator(`[data-command-id="${id}"][aria-pressed="${state}"]`).waitFor({state:'visible',timeout:15000})
      await viewportPaletteCommand('Reset View',frame,lane);await percent(100);done()
      await viewportPaletteCommand('Zoom In',frame,lane);await percent(110);done()
      await viewportPaletteCommand('Zoom Out',frame,lane);await percent(100);done()
      await viewportPaletteCommand('Fit Drawing',frame,lane);await percent(expectedFit);done()
      if(leaveCentered){await viewportPaletteCommand('Zoom In',frame,lane);done()}
      await viewportPaletteCommand('Toggle Grid',frame,lane);await button('toggleCanvasGrid',!gridOn);done()
      await viewportPaletteCommand('Toggle Grid',frame,lane);await button('toggleCanvasGrid',gridOn);done()
      await viewportPaletteCommand('Toggle Grid Snap',frame,lane);await button('toggleCanvasGridSnap',!snapOn);done()
      await viewportPaletteCommand('Toggle Grid Snap',frame,lane);await button('toggleCanvasGridSnap',snapOn);done()
      await paletteGridSettings(frame,lane);done()
    }
    const hiddenPaletteTitles=['nuinuiCAD: Toggle Canvas Element Names (Legacy)','Show Point Names','Hide Point Names',
      'Show Geometry Names','Hide Geometry Names','Show Direction Arrows','Hide Direction Arrows',
      'Show Draggable Targets','Hide Draggable Targets','Show Points','Hide Points','Show Grid','Hide Grid',
      'Grid Settings…','Enable Grid Snap','Disable Grid Snap']
    const auditHiddenPalette=async(frame,lane)=>{
      await focusForPalette(frame,lane)
      await window.keyboard.press('F1')
      await palette.waitFor({state:'visible'})
      const field=palette.locator('.quick-input-box input').first()
      const sentinel=palette.locator('a').filter({hasText:/^nuinuiCAD: Reset View$/u})
      for(const [index,title] of hiddenPaletteTitles.entries()){
        // Establish that the native palette has processed the previous
        // known visible command, then require the next filter to replace it.
        await field.fill('>nuinuiCAD: Reset View')
        await sentinel.waitFor({state:'visible'})
        await field.fill('>'+title)
        await sentinel.waitFor({state:'hidden'})
        await palette.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
        assert.equal(await field.inputValue(),'>'+title)
        const hiddenTitles=[title,...(!title.startsWith('nuinuiCAD: ')?['nuinuiCAD: '+title]:[])]
        for(const hidden of hiddenTitles)
          assert.equal(await palette.getByText(hidden,{exact:true}).count(),0,lane+' hidden palette alias '+title)
        writeFileSync(join(workspace,lane+'-hidden-palette-'+(index+1)),'ok')
      }
      await field.press('Escape')
      await palette.waitFor({state:'hidden'})
    }
    await waitStep('legacy viewport palette commands')
    await verifyPalette(legacy,Math.round(100*Math.min((rect.width-64)/10,(rect.height-64)/5)),true,false,false,'legacy')
    await auditHiddenPalette(legacy,'legacy')
    writeFileSync(join(workspace,'legacy-viewport-palette-done'),'ok')
    await waitStep('legacy element alias before')
    const pointNames=legacy.locator('[data-command-id="toggleCanvasPointNames"]')
    const initialPointNames=(await pointNames.getAttribute('aria-pressed'))==='true'
    writeFileSync(join(workspace,'legacy-element-alias-before'),'ok')
    await pressed('toggleCanvasPointNames',!initialPointNames)
    writeFileSync(join(workspace,'legacy-element-alias-toggled'),'ok')
    await pressed('toggleCanvasPointNames',initialPointNames)
    writeFileSync(join(workspace,'legacy-element-alias-restored'),'ok')
    await pressed('toggleCanvasGrid',false)
    await pressed('toggleCanvasGridSnap',true)
    writeFileSync(join(workspace,'legacy-grid'),'ok')
    for(const [step,key] of [['reset',chord+'R'],['in','='],['plus','Shift+='],['out','-'],['fit',chord+'F']]){
      await waitStep('preview '+step)
      await window.keyboard.press(key)
    }
    const preview=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame')
    const ribbonButton=id=>preview.locator(`[data-command-id="${id}"]`)
    await waitStep('ribbon zoom out')
    await preview.locator('[data-ribbon-id="viewport"]').waitFor()
    await preview.locator('[data-ribbon-id="display"]').waitFor()
    await preview.locator('[data-ribbon-id="grid"]').waitFor()
    assert.deepEqual(await ribbonStyle(preview),legacyRibbonStyle,'actual old/TS shared ribbon appearance')

    assert.equal(await ribbonButton('toggleCanvasFills').isDisabled(),false,'restored fill display command is available')
    assert.equal(await ribbonButton('toggleCanvasDraggableTargets').isDisabled(),false,'restored draggable-target command is available')
    await ribbonButton('zoomOutCanvas').click()
    await waitStep('ribbon zoom in')
    await ribbonButton('zoomInCanvas').click()
    await waitStep('ribbon reset')
    await ribbonButton('resetCanvasView').click()
    await waitStep('ribbon fit')
    await ribbonButton('fitDrawing').click()
    await waitStep('ribbon zoom centered')
    await ribbonButton('zoomInCanvas').click()
    await waitStep('ribbon placement')
    const viewportRibbon=preview.locator('[data-ribbon-id="viewport"]')
    const before=await viewportRibbon.boundingBox(),handle=await viewportRibbon.locator('.command-ribbon-handle').boundingBox()
    await window.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2)
    await window.mouse.down()
    await window.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2+100,{steps:6})
    await window.mouse.up()
    const movementDeadline=Date.now()+5000
    while((await viewportRibbon.boundingBox()).y<=before.y+30){
      if(Date.now()>movementDeadline)throw Error('Floating ribbon movement not observed')
      await new Promise(r=>setTimeout(r,30))
    }
    const moved=await viewportRibbon.boundingBox()
    assert.ok(moved.y>before.y+30,'actual floating ribbon moved')
    const movedRelativeY=await viewportRibbon.evaluate(el=>el.getBoundingClientRect().top-el.closest('[data-preview-viewport]').getBoundingClientRect().top)
    writeFileSync(join(workspace,'ribbon-moved'),'ok')
    for(const [step,id,pressed] of [['ribbon grid on','toggleCanvasGrid','true'],['ribbon snap off','toggleCanvasGridSnap','false'],['ribbon snap on','toggleCanvasGridSnap','true']]){
      await waitStep(step)
      await ribbonButton(id).click()
      await preview.locator(`[data-command-id="${id}"][aria-pressed="${pressed}"]`).waitFor()
    }
    await waitStep('configure grid')
    await ribbonButton('configureCanvasGrid').click()
    const picker=window.locator('.quick-input-widget:visible')
    const input=picker.locator('.quick-input-box input').first()
    for(const [label,value] of [['Spacing: 10 mm','8'],['Major interval: ×5','3']]){
      await picker.getByText(label,{exact:true}).click()
      await picker.getByText(/^Canvas Grid (Spacing|Major Interval)$/).first().waitFor()
      await input.fill(value)
      await input.press('Enter')
    }
    await picker.getByText('Major interval: ×3',{exact:true}).waitFor()
    await input.press('Escape')
    await picker.waitFor({state:'hidden'})
    writeFileSync(join(workspace,'ribbon-config-done'),'ok')
    await waitStep('TS viewport palette commands')
    const tsRect=await preview.locator('[data-preview-viewport]').boundingBox()
    await verifyPalette(preview,Math.round(100*Math.min((tsRect.width-64)/10,(tsRect.height-64)/5)),true,true,true,'ts')
    await auditHiddenPalette(preview,'ts')
    writeFileSync(join(workspace,'ts-viewport-palette-done'),'ok')
    await waitStep('grid input')
    await input.press('=')
    await input.press('Enter')
    await waitStep('grid terminal')
    const terminal=window.locator('.xterm:visible').first()
    await terminal.waitFor({state:'visible'})
    await terminal.click()
    await terminal.locator('.xterm-helper-textarea:focus').waitFor({state:'attached'})
    await window.keyboard.press('=')
    await waitStep('grid ordinary')
    await window.locator('.monaco-editor.focused .view-lines').first().waitFor()
    await window.keyboard.press('=')
    await waitStep('ribbon restored')
    const restored=preview.locator('[data-ribbon-id="viewport"]')
    await restored.waitFor()
    const deadline=Date.now()+10000
    while(Math.abs(await restored.evaluate(el=>el.getBoundingClientRect().top-el.closest('[data-preview-viewport]').getBoundingClientRect().top)-movedRelativeY)>1){
      if(Date.now()>deadline)throw Error('Ribbon position was not restored on reopening')
      await new Promise(r=>setTimeout(r,30))
    }
    writeFileSync(join(workspace,'ribbon-restored'),'ok')
    await waitStep('legacy display initial')
    const oldDisplay=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame')
    const identity=(frame,name)=>frame.locator('[data-element-identity]').filter({hasText:new RegExp('^'+name+'$')})
    const labelStyle=element=>element.evaluate(el=>{const cs=getComputedStyle(el);return [cs.fill,cs.fontFamily,cs.fontSize,cs.paintOrder,cs.stroke,cs.strokeWidth]})
    const arrowStyle=element=>element.evaluate(el=>{
      const cs=getComputedStyle(el),pts=[...el.points],x=pts[0].x,y=pts[0].y
      return {colors:[cs.fill,cs.stroke,cs.strokeWidth],shape:pts.map(p=>[Math.round((p.x-x)*1e6)/1e6,Math.round((p.y-y)*1e6)/1e6])}
    })
    await identity(oldDisplay,'loner').waitFor()
    const oldNameStyle=await labelStyle(identity(oldDisplay,'loner'))
    await oldDisplay.locator('[data-command-id="toggleCanvasGeometryNames"]').click()
    await identity(oldDisplay,'edgeLine').waitFor()
    await oldDisplay.locator('[data-command-id="toggleCanvasDirectionArrows"]').click()
    const oldArrow=oldDisplay.locator('[data-canvas-direction-arrow]').first()
    await oldArrow.waitFor()
    const oldArrowStyle=await arrowStyle(oldArrow)
    writeFileSync(join(workspace,'legacy-display-verified'),'ok')
    await waitStep('display initial')
    const label=name=>preview.locator('[data-element-identity]').filter({hasText:new RegExp('^'+name+'$')})
    const arrows=preview.locator('[data-canvas-direction-arrow]')
    await label('loner').waitFor()
    assert.deepEqual(await labelStyle(label('loner')),oldNameStyle)
    assert.equal(await label('edgeLine').count(),0)
    assert.equal(await arrows.count(),0)
    const displayCanvas=preview.locator('canvas:not([data-immutable-geometry-reveal])')
    const screenPoint=await displayCanvas.evaluate(el=>{
      const rect=el.getBoundingClientRect(),scale=Math.min((rect.width-64)/40,(rect.height-64)/25)
      return {x:rect.width/2+(15-20)*scale,y:rect.height/2-(25-12.5)*scale}
    })
    const pointPixels=()=>displayCanvas.evaluate((el,p)=>{
      const dpr=el.width/el.clientWidth,ctx=el.getContext('2d'),radius=Math.ceil(7*dpr)
      return Array.from(ctx.getImageData(Math.round(p.x*dpr)-radius,Math.round(p.y*dpr)-radius,radius*2+1,radius*2+1).data)
    },screenPoint)
    const shownPixels=await pointPixels()
    writeFileSync(join(workspace,'display-ready'),'ok')
    const paletteCommand=async(title)=>{
      await window.keyboard.press('F1')
      const box=window.locator('.quick-input-widget:visible')
      const field=box.locator('.quick-input-box input').first()
      await field.fill('>nuinuiCAD: '+title)
      await box.getByText(new RegExp(title+'$')).first().waitFor()
      await field.press('Enter')
    }
    await waitStep('display names off');await ribbonButton('toggleCanvasPointNames').click();await label('loner').waitFor({state:'hidden'})
    await waitStep('display names on');await paletteCommand('Toggle Point Names');await label('loner').waitFor()
    await waitStep('display geometry on');await ribbonButton('toggleCanvasGeometryNames').click();await label('edgeLine').waitFor()
    await waitStep('display geometry off');await paletteCommand('Toggle Geometry Names');await label('edgeLine').waitFor({state:'hidden'})
    await waitStep('display direction on');await ribbonButton('toggleCanvasDirectionArrows').click();await arrows.first().waitFor()
    assert.equal(await arrows.count(),1)
    assert.deepEqual(await arrowStyle(arrows.first()),oldArrowStyle,'old and TS actual directional marker shape/style')
    await waitStep('display direction off');await paletteCommand('Toggle Canvas Direction Arrows');await arrows.first().waitFor({state:'hidden'})
    await waitStep('display points off');await ribbonButton('toggleCanvasPoints').click()
    await preview.locator('[data-command-id="toggleCanvasPoints"][aria-pressed="false"]').waitFor()
    const hiddenPixels=await pointPixels()
    // Canvas antialiasing can differ by one channel value after focus/repaint.
    // Require a visible contrast change in the actual point region, not bitwise GPU equality.
    const markerContrast=(a,b)=>a.reduce((count,value,index)=>count+(index%4!==3&&Math.abs(value-b[index])>32?1:0),0)
    const markerChannels=markerContrast(shownPixels,hiddenPixels)
    assert.ok(markerChannels>12,'actual point marker is removed, beyond antialias noise')
    await label('loner').waitFor()
    writeFileSync(join(workspace,'display-hidden'),'ok')
    await waitStep('display points on');await paletteCommand('Toggle Canvas Points')
    await preview.locator('[data-command-id="toggleCanvasPoints"][aria-pressed="true"]').waitFor()
    const restoredPixels=await pointPixels()
    assert.ok(markerContrast(restoredPixels,hiddenPixels)>12,'actual point marker is restored')
    assert.ok(markerContrast(restoredPixels,shownPixels)<markerChannels/4,'restored points match original visible marker, except antialias noise')
    writeFileSync(join(workspace,'display-shown'),'ok')
    await verifyGlobalHiddenPointReveal(preview)



  }
  if(testScenario==='commandMatrix'||testScenario==='commandMenu'){
    const waitStep=waitCommandStep
    const chooseSourceMenu=async(label)=>{
      // Right-click for Open. The Host opens Reveal at the exact Source caret.
      const editor=window.locator('.monaco-editor .view-lines:visible').first()
      await editor.waitFor({state:'visible',timeout:15000})
      if(label==='Open Canvas')await editor.click({button:'right',position:{x:20,y:45}})
      const menu=window.locator('.monaco-menu:visible')
      const submenu=menu.getByText('nuinuiCAD',{exact:true}).first()
      await submenu.waitFor({state:'visible',timeout:15000})
      process.stdout.write('Source menu: '+JSON.stringify(await menu.locator('.action-label').allTextContents())+'\n')
      const subRow=submenu.locator('xpath=ancestor::*[@role="menuitem"][1]')
      // A programmatically opened context menu does not guarantee a new
      // mouse-enter event on the submenu at the previous pointer position.
      // Navigate the real contributed submenu with its native keyboard
      // route, and require the observable expansion before selecting a row.
      await subRow.focus()
      await window.keyboard.press('ArrowRight')
      await subRow.locator('xpath=self::*[@aria-expanded="true"]').waitFor({state:'visible',timeout:15000})
      const names=label==='Open Canvas'?/^(Open Canvas|Canvasを開く)$/:/^(Reveal in Canvas|Canvasで表示)$/
      const item=menu.getByText(names,{exact:true}).first()
      await item.waitFor({state:'visible',timeout:15000})
      process.stdout.write('Source submenu: '+JSON.stringify(await menu.locator('.action-label').allTextContents())+'\n')
      const row=item.locator('xpath=ancestor::*[@role="menuitem"][1]')
      // VS Code 1.151.1 custom menus ignore click and arm mouseup 100 ms
      // after rendering. Hold the pointer through that guard on the visible row.
      await row.click({button:'left',delay:150,timeout:15000})
      if(label==='Reveal in Canvas')writeFileSync(join(workspace,'matrix-reveal-menu-clicked'),'yes')
    }
    await waitStep('matrix readonly open menu')
    if(testScenario==='commandMenu')await chooseSourceMenu('Open Canvas')
    else await window.keyboard.press('Control+Shift+C')
    await waitStep('matrix readonly reveal menu')
    if(testScenario==='commandMenu')await chooseSourceMenu('Reveal in Canvas')
    else{
      await window.keyboard.press('Control+Shift+C')
      await waitStep('matrix input chord ready')
      const input=window.locator('.quick-input-widget:visible .quick-input-box input').first()
      await input.waitFor({state:'visible',timeout:15000})
      await input.press('Control+Shift+C')
      await input.press('End')
      await input.pressSequentially('-me')
      await input.press('Enter')
      await waitStep('matrix terminal chord ready')
      await window.keyboard.press('Control+Shift+C')
      writeFileSync(join(workspace,'matrix-terminal-key-done'),'yes')
    }
  }
  if(testScenario==='returnGeometry'){
    const picker=window.locator('.quick-input-widget:visible')
    const waitStep=async(name)=>{
      const deadline=Date.now()+15000
      while(Date.now()<deadline){
        if(existsSync(log)&&readFileSync(log,'utf8').includes('"step":"'+name+'"'))return
        await new Promise(resolvePromise=>setTimeout(resolvePromise,50))
      }
      throw Error('Native return test stage did not arrive: '+name)
    }
    const choose=async(name)=>{
      const row=picker.getByText(name,{exact:true}).locator('xpath=ancestor::div[contains(concat(" ",normalize-space(@class)," ")," monaco-list-row ")][1]')
      await row.waitFor({state:'visible',timeout:15000})
      const checkbox=row.locator('.monaco-checkbox[role=checkbox]')
      if(await checkbox.count()!==1)throw Error('Native quickpick option markup: '+(await row.innerHTML()).slice(0,2000))
      await checkbox.click()
      if(await checkbox.getAttribute('aria-checked')!=='true')throw Error('Native checkbox did not select '+name)
    }
    const accept=async()=>{const input=picker.locator('.quick-input-box input').first();await input.focus();await input.press('Enter')}
    await waitStep('return quickpick ready');await picker.waitFor({state:'visible'})
    await choose('b');await choose('line');await accept()
    await waitStep('return cancel quickpick ready');await picker.waitFor({state:'visible'});await choose('p');await picker.locator('.quick-input-box input').first().press('Escape')
    await waitStep('return stale quickpick ready');await picker.waitFor({state:'visible'});writeFileSync(join(workspace,'return-stale-ready'),'ready');await waitStep('return stale source updated');await choose('p');await accept()
    await waitStep('return readonly quickpick ready');await picker.waitFor({state:'visible'});await choose('p');await accept()
  }
  if(testScenario==='endpointProcessing'){
    await waitCommandStep('edge endpoint quickpick ready')
    const picker=window.locator('.quick-input-widget:visible')
    const text=picker.getByText('end',{exact:true})
    await text.waitFor({state:'visible',timeout:15000})
    const row=text.locator('xpath=ancestor::div[contains(concat(" ",normalize-space(@class)," ")," monaco-list-row ")][1]')
    await row.getByText('= endpoint1',{exact:true}).waitFor({state:'visible',timeout:15000})
    await row.click()
  }
  if(testScenario==='offsetSource'){
    const picker=window.locator('.quick-input-widget:visible')
    const deadline=Date.now()+15000
    while(Date.now()<deadline&&(!existsSync(log)||!readFileSync(log,'utf8').includes('"step":"offset side quickpick ready"')))await new Promise(r=>setTimeout(r,50))
    const text=picker.getByText('right',{exact:true})
    await text.waitFor({state:'visible',timeout:15000})
    const row=text.locator('xpath=ancestor::div[contains(concat(" ",normalize-space(@class)," ")," monaco-list-row ")][1]')
    await row.getByText('= side',{exact:true}).waitFor({state:'visible',timeout:15000})
    await row.click()
  }
  if(testScenario==='intersection'){
    const picker=window.locator('.quick-input-widget:visible')
    const deadline=Date.now()+15000
    while(Date.now()<deadline&&(!existsSync(log)||!readFileSync(log,'utf8').includes('"step":"intersection extensions quickpick ready"')))await new Promise(r=>setTimeout(r,50))
    const text=picker.getByText('false',{exact:true})
    await text.waitFor({state:'visible',timeout:15000})
    const row=text.locator('xpath=ancestor::div[contains(concat(" ",normalize-space(@class)," ")," monaco-list-row ")][1]')
    await row.getByText('= extensions',{exact:true}).waitFor({state:'visible',timeout:15000})
    await row.click()
  }
  if(testScenario==='transformInspection'){
    const picker=window.locator('.quick-input-widget:visible')
    for(const [stage,label,role] of [
      ['angle','90°','angle'],['scale','2','scale'],['mirrorX','false','mirrorX'],
      ['point result','(16, 18) mm','result'],['alias','(16, 18) mm','result'],
      ['path result','20 mm','length'],['mirror result','(4, -2) mm','result']
    ]){
      await waitCommandStep('transform '+stage+' quickpick ready')
      const value=picker.getByText(label,{exact:true})
      await value.first().waitFor({state:'visible',timeout:15000})
      const rows=value.locator('xpath=ancestor::div[contains(concat(" ",normalize-space(@class)," ")," monaco-list-row ")][1]')
      const exactRow=rows.filter({hasText:'= '+role})
      await exactRow.first().waitFor({state:'visible',timeout:15000})
      assert.equal(await exactRow.count(),1,'unique transform inspection row: '+stage)
      await exactRow.click()
    }
  }
  if(testScenario==='lineDistance'){
    const picker=window.locator('.quick-input-widget:visible')
    const deadline=Date.now()+15000
    while(Date.now()<deadline&&(!existsSync(log)||!readFileSync(log,'utf8').includes('"step":"line distance quickpick ready"')))await new Promise(r=>setTimeout(r,50))
    const text=picker.getByText('3 mm',{exact:true})
    await text.waitFor({state:'visible',timeout:15000})
    const row=text.locator('xpath=ancestor::div[contains(concat(" ",normalize-space(@class)," ")," monaco-list-row ")][1]')
    await row.getByText('= result',{exact:true}).waitFor({state:'visible',timeout:15000})
    await row.click()
  }
  if(testScenario==='lineAngle'){
    const picker=window.locator('.quick-input-widget:visible')
    const deadline=Date.now()+15000
    while(Date.now()<deadline&&(!existsSync(log)||!readFileSync(log,'utf8').includes('"step":"line angle quickpick ready"')))await new Promise(r=>setTimeout(r,50))
    const text=picker.getByText('90°',{exact:true})
    await text.waitFor({state:'visible',timeout:15000})
    const row=text.locator('xpath=ancestor::div[contains(concat(" ",normalize-space(@class)," ")," monaco-list-row ")][1]')
    await row.getByText('= result',{exact:true}).waitFor({state:'visible',timeout:15000})
    await row.click()
  }
  if(testScenario==='scalarMeasure'){
    const picker=window.locator('.quick-input-widget:visible')
    const deadline=Date.now()+15000
    while(Date.now()<deadline&&(!existsSync(log)||!readFileSync(log,'utf8').includes('"step":"scalar measurement quickpick ready"')))await new Promise(r=>setTimeout(r,50))
    const text=picker.getByText('10 mm',{exact:true})
    await text.waitFor({state:'visible',timeout:15000})
    const row=text.locator('xpath=ancestor::div[contains(concat(" ",normalize-space(@class)," ")," monaco-list-row ")][1]')
    await row.getByText('= result',{exact:true}).waitFor({state:'visible',timeout:15000})
    await row.click()
    for(const [label,role] of [['60.00000000000001°','result'],['50 mm','length'],['50 mm','spread']]){
      const marker=JSON.stringify({step:'spreadAngle quickpick ready',role})
      const readyDeadline=Date.now()+15000
      while(Date.now()<readyDeadline&&(!existsSync(log)||!readFileSync(log,'utf8').includes(marker)))await new Promise(resolve=>setTimeout(resolve,40))
      assert.ok(existsSync(log)&&readFileSync(log,'utf8').includes(marker),'spreadAngle actual Source selection ready: '+role)
      const value=picker.getByText(label,{exact:true})
      try{
        await value.waitFor({state:'visible',timeout:15000})
        const item=value.locator('xpath=ancestor::div[contains(concat(" ",normalize-space(@class)," ")," monaco-list-row ")][1]')
        await item.getByText('= '+role,{exact:true}).waitFor({state:'visible',timeout:15000})
        await item.click()
      }catch(error){
        console.error(JSON.stringify({step:'spreadAngle picker diagnostic',role,visiblePicker:await picker.count(),text:await picker.allTextContents(),notifications:await window.locator('.notifications-toasts').allTextContents()}))
        throw error
      }
    }
    await window.getByText('No unique reference argument with a current Canvas or verified draft slot.',{exact:true}).first().waitFor({state:'visible',timeout:15000})
  }
  if(testScenario==='join'){
    const waitJoined=async(name)=>{
      const deadline=Date.now()+15000
      while(Date.now()<deadline){if(existsSync(log)&&readFileSync(log,'utf8').includes('"step":"'+name+'"'))return;await new Promise(r=>setTimeout(r,40))}
      throw Error('Native joined chord stage did not arrive: '+name)
    }
    await waitJoined('joined copy chord ready')
    await window.keyboard.press(process.platform==='darwin'?'Meta+c':'Control+c')
    await waitJoined('joined F12 chord ready')
    await window.keyboard.press('F12')
  }
  if(testScenario==='inspection'){
    const picker=window.locator('.quick-input-widget:visible')
    const deadline=Date.now()+15000
    while(Date.now()<deadline&&(!existsSync(log)||!readFileSync(log,'utf8').includes('"step":"inspection quickpick ready"')))await new Promise(r=>setTimeout(r,50))
    await window.keyboard.press(process.platform==='darwin'?'Control+Shift+V':'Control+Shift+Alt+V')
    await picker.getByText('-15°',{exact:true}).waitFor({state:'visible',timeout:15000})
    const row=picker.getByText('-15°',{exact:true}).locator('xpath=ancestor::div[contains(concat(" ",normalize-space(@class)," ")," monaco-list-row ")][1]')
    await row.getByText('= startAngle',{exact:true}).waitFor({state:'visible',timeout:15000})
    await row.click()
    const waitStage=async name=>{
      const deadline=Date.now()+15000
      while(Date.now()<deadline){if(existsSync(log)&&readFileSync(log,'utf8').includes('"step":"'+name+'"'))return;await new Promise(r=>setTimeout(r,50))}
      throw Error('Native inspection stage did not arrive: '+name)
    }
    const chooseInspection=async(label,description)=>{
      const text=picker.getByText(label,{exact:true})
      await text.waitFor({state:'visible',timeout:15000})
      const item=text.locator('xpath=ancestor::div[contains(concat(" ",normalize-space(@class)," ")," monaco-list-row ")][1]')
      await item.getByText(description,{exact:true}).waitFor({state:'visible',timeout:15000})
      await item.click()
    }
    await waitStage('inspection scalar quickpick ready')
    await chooseInspection('-15','= signed')
    await waitStage('inspection alias quickpick ready')
    await chooseInspection('(0, 0) mm','= start')
    await waitStage('inspection stale quickpick ready')
    await picker.getByText('-15°',{exact:true}).waitFor({state:'visible',timeout:15000})
    writeFileSync(join(workspace,'inspection-stale-ready'),'ready')
    await waitStage('inspection stale source updated')
    await row.click();await picker.waitFor({state:'hidden'})
    writeFileSync(join(workspace,'inspection-stale-accepted'),'accepted')
  }
  result=await done;
}finally{
  try{
    if(app&&launchedProc){
      const proc=launchedProc
      if(live(proc)){
        let timer
        try{await Promise.race([app.close().catch(()=>undefined),new Promise(resolveClose=>{timer=setTimeout(resolveClose,1500)})])}finally{clearTimeout(timer);await stopOwnHost(proc)}
      }
    }
  }finally{await new Promise(resolveClose=>sentinel.close(resolveClose))}
}
if(networkRequests!==0)throw Error('Isolated Canvas contacted synthetic endpoint');
const evidence=existsSync(log)?readFileSync(log,'utf8'):'';process.stdout.write(evidence);
if(result!==0||!evidence||!JSON.parse(evidence.trim().split('\n').at(-1)).pass)throw Error('Real Extension Host test failed: '+scratch);
// Only the completed test process's own regenerable profile/extension cache.
rmSync(profile,{recursive:true,force:true});rmSync(extensions,{recursive:true,force:true});
console.log('PASS real Extension Host: '+scratch);
}
