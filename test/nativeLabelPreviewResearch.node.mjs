// Isolated before/after feasibility. Explicit exact frozen candidate and
// protected-before binaries built using the same lock. No user document or font
// installation; ordinary output writes only our disposable fixture files.
import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {compileFreshCanonicalText} from '@nuinuicad/nui-language/document'
import {buildEvaluationOptions} from '../src/geometry/productionEvaluationContext.ts'
import {prepareRustEvaluation} from '../src/geometry/rustEvaluationRunner.ts'
import {evaluationPayloadToResult} from '../src/geometry/evaluationPayload.ts'
import {labelReceiptForText} from '../src/geometry/labelFontPresentation.ts'
import {resolveLogicalTextLayout} from '../src/geometry/textLayout.ts'
import {buildOutputPlan} from '../src/output/outputCore.ts'
import {RustEvaluationProcess} from '../src/node/rustEvaluationProcess.ts'

const baseline=process.env.NUI_LABEL_MODE_BASELINE_NATIVE,candidate=process.env.NUI_LABEL_MODE_CANDIDATE_NATIVE
assert(baseline&&candidate,'Explicit same-lock protected and candidate native artifacts required')
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const raw=' A 日本 \r\n\r\ne\u0301 \r',unsupported='\u0378'
const native=(binary,frames,args=[])=>{
  const result=spawnSync(binary,args,{input:frames.map(frame=>JSON.stringify(frame)+'\n').join(''),encoding:'utf8',timeout:30000,maxBuffer:16*1024*1024})
  assert.equal(result.error,undefined)
  return {status:result.status,stderr:result.stderr,replies:result.stdout.trim()?result.stdout.trim().split('\n').map(line=>JSON.parse(line)):[]}
}
const frame=(id,texts,expectedFace)=>({id,labelPresentation:{kind:'preview-text-v1',texts,...(expectedFace===undefined?{}:{expectedFace})}})

function ordinaryFixture(){
  const source=[
    'nui 1','namespace G {','  line Rail = segment(start: (0,0), end: (80,0))',
    '  text T = label(text: '+JSON.stringify(raw)+', anchor: (10,5), size: 4)',
    '}','group GPrint = G::*','layout L {','  place GPrint(at: (0,0))','}',
    'print P(layout: L, layers: [default], paper: a4, overlap: 10)','svg S(layout: L, layers: [default], margin: 5)'
  ].join('\n')
  const compiled=compileFreshCanonicalText(source)
  assert.equal(compiled.status,'valid',JSON.stringify(compiled.diagnostics));assert(compiled.doc)
  const doc=compiled.doc,prepared=prepareRustEvaluation(doc.document.elements,buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:doc.document.evaluationLimitIndex}))
  assert(prepared.rustEligible)
  return {doc,input:prepared.input}
}

test('ordinary no-arg native evaluation, schedule, font and output remain exact; label-only mode is disjoint', {timeout:120000},async()=>{
  const {doc,input}=ordinaryFixture()
  const requests=[{id:1,input},{id:2,input,scheduleReceipt:true},{id:3,input,scheduleReceipt:true,localLabelPresentation:true}]
  const before=native(baseline,requests),after=native(candidate,requests)
  assert.equal(before.status,0,before.stderr);assert.equal(after.status,0,after.stderr)
  assert.deepEqual(after.replies,before.replies)
  assert.equal(after.replies.length,3)
  assert(after.replies.every((row,i)=>row.id===i+1&&row.payload&&!row.error))
  assert(after.replies[1].scheduleReceipt);assert(after.replies[2].scheduleReceipt)
  assert(!Object.hasOwn(after.replies[0].payload,'labelPresentation'))
  const presentation=after.replies[2].payload.labelPresentation
  assert(presentation.face,'Current Mac synthetic fixture requires actual qualified installed face')
  assert(labelReceiptForText(presentation,raw))
  const evaluation=evaluationPayloadToResult(after.replies[2].payload)
  const print=buildOutputPlan({compiledDocument:doc,output:doc.document.printOutputs[0],evaluation})
  const svg=buildOutputPlan({compiledDocument:doc,output:doc.document.svgOutputs[0],evaluation})
  const dir=mkdtempSync(join(tmpdir(),'nui-label-mode-parity-'))
  let preview,refreshed
  try{
    const summaries=[]
    for(const [format,plan] of [['svg',svg],['pdf',print]]){
      const p=join(dir,'before.'+format),q=join(dir,'after.'+format)
      const beforeExport=native(baseline,[{id:4,exportOutput:{path:p,payload:plan.rustPayload},requireLocalLabelFont:true}])
      const afterExport=native(candidate,[{id:4,exportOutput:{path:q,payload:plan.rustPayload},requireLocalLabelFont:true}])
      assert.equal(beforeExport.status,0,beforeExport.stderr);assert.equal(afterExport.status,0,afterExport.stderr)
      assert.deepEqual(beforeExport.replies,[{id:4,payload:{exported:true}}]);assert.deepEqual(afterExport.replies,beforeExport.replies)
      const a=readFileSync(p),b=readFileSync(q);assert.deepEqual(b,a)
      summaries.push({format,bytes:b.length,sha256:hash(b)})
    }
    // Default mode cannot interpret the exact private envelope as document
    // or output work; private mode cannot accept either ordinary envelope.
    const wrongDefault=native(candidate,[frame(1,[raw])])
    assert.equal(wrongDefault.status,0);assert.deepEqual(wrongDefault.replies,[]);assert.match(wrongDefault.stderr,/request error/)
    const wrongInput=native(candidate,[{id:1,input}],['--label-presentation-v1'])
    assert.notEqual(wrongInput.status,0);assert.deepEqual(wrongInput.replies,[])
    const wrongPath=join(dir,'must-not-write.svg')
    const wrongExport=native(candidate,[{id:1,exportOutput:{path:wrongPath,payload:svg.rustPayload},requireLocalLabelFont:true}],['--label-presentation-v1'])
    assert.notEqual(wrongExport.status,0);assert.deepEqual(wrongExport.replies,[]);assert(!existsSync(wrongPath))
    let spawnCount=0,terminated=0
    const {spawn}=await import('node:child_process')
    preview=new RustEvaluationProcess(candidate,{labelPreviewSession:true,spawnProcess:(...args)=>{spawnCount++;return spawn(...args)},onTerminated:()=>terminated++})
    const firstInvocation={},firstTexts=[raw,raw,unsupported]
    const first=await preview.requestLabelPreview(firstTexts,firstInvocation)
    assert.equal(first.requestId,1);assert.equal(first.payload.qualification,'session-pinned')
    assert.deepEqual(first.payload.presentation.face,presentation.face)
    assert.deepEqual(labelReceiptForText(first.payload.presentation,raw),labelReceiptForText(presentation,raw))
    assert.deepEqual(first.payload.presentation.unsupported,[unsupported])
    assert.equal(preview.verifyLabelPreviewWireReceipt(first,firstTexts,firstInvocation).status,'correlated-native-response')
    const layout=resolveLogicalTextLayout(raw,4,labelReceiptForText(first.payload.presentation,raw))
    assert.deepEqual(layout.lines.map(l=>l.width),[16,0,4,0])
    const secondInvocation={},second=await preview.requestLabelPreview([raw,''],secondInvocation)
    assert.equal(second.requestId,2);assert.deepEqual(second.payload.presentation.face,first.payload.presentation.face)
    assert.deepEqual(labelReceiptForText(second.payload.presentation,raw),labelReceiptForText(first.payload.presentation,raw))
    assert.deepEqual(labelReceiptForText(second.payload.presentation,'').lines,[[]])
    assert.deepEqual(second.payload.presentation.unsupported,[])
    assert.equal(preview.verifyLabelPreviewWireReceipt(second,[raw,''],secondInvocation).status,'correlated-native-response')
    const empty=await preview.requestLabelPreview([],{});assert.deepEqual(empty.payload.presentation.texts,[])
    assert.deepEqual(empty.payload.presentation.unsupported,[]);assert.equal(spawnCount,1)
    assert.equal(preview.reusableEvaluationWireReceipt(input),undefined)
    await assert.rejects(preview.request(input),/Ordinary evaluation/)
    await assert.rejects(preview.exportOutput({path:wrongPath,payload:svg.rustPayload}),/Output export/)
    assert(!existsSync(wrongPath))
    preview.dispose();assert.equal(preview.verifyLabelPreviewWireReceipt(second,[raw,''],secondInvocation).status,'retired-process')
    assert.equal(terminated,0)
    // Normal stale full expected face, same installed face unchanged.
    const stale=native(candidate,[frame(1,[raw]),frame(2,[raw],{...presentation.face,postScriptName:'PreviousFace'})],['--label-presentation-v1'])
    assert.equal(stale.status,0,stale.stderr);assert.equal(stale.replies.length,2)
    assert.deepEqual(stale.replies[0].payload.presentation.face,presentation.face)
    assert.match(stale.replies[1].error,/face no longer matches/)
    assert(!Object.hasOwn(stale.replies[1],'payload'))
    refreshed=new RustEvaluationProcess(candidate,{labelPreviewSession:true})
    assert.equal(refreshed.verifyLabelPreviewWireReceipt(second,[raw,''],secondInvocation).status,'unknown-receipt')
    const fresh=await refreshed.requestLabelPreview([raw],{})
    assert.equal(fresh.requestId,1);assert.deepEqual(fresh.payload.presentation.face,presentation.face)
    assert.deepEqual(labelReceiptForText(fresh.payload.presentation,raw),labelReceiptForText(presentation,raw))
    console.log(JSON.stringify({baseline:hash(readFileSync(baseline)),candidate:hash(readFileSync(candidate)),ordinaryEnvelopes:requests.length,
      ordinaryExact:true,exports:summaries,previewSpawns:spawnCount,previewBatches:3,sameFace:true,unsupported:'per-text native refusal',
      refreshed:true,wrongModeNoWrite:true,strongCurrentFace:'ordinary export unchanged'}))
  }finally{preview?.dispose();refreshed?.dispose();rmSync(dir,{recursive:true,force:true})}
})
