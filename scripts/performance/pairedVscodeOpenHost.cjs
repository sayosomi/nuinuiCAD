// Actual isolated VS Code Extension Host test, only invoked by the paired
// synthetic paired opening runner. Never a production command or alternate evaluator.
const vscode=require('vscode'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {verifyImportedPairGeometry,readPairedSourceOracle}=require('../../src/performance/pairedNamedGeometryOracle.cjs')
const config=JSON.parse(fs.readFileSync(process.env.NUINUICAD_VSCODE_PAIRED_HOST_CONFIG,'utf8'))
const cmd=(name,...args)=>vscode.commands.executeCommand(name,...args)
const now=()=>performance.now()
const {waitForPairedHost}=require('./pairedHostWait.cjs')
const wait=(check,label,timeoutMs=60000)=>waitForPairedHost(check,label,timeoutMs)

const closeCanvas=async()=>{
  for(const group of vscode.window.tabGroups.all)for(const tab of [...group.tabs])
    if(tab.input?.viewType?.endsWith('nuinuiCAD.tsCanvas'))assert(await vscode.window.tabGroups.close(tab))
}
const opens=[],sourceEdits=[]
let sourcePartial
exports.run=async()=>{
  try{
    await wait(()=>fs.existsSync(config.viewportReady),'paired smoke viewport setup not ready')
    const extension=vscode.extensions.getExtension('yosomi.nuinuicad');assert(extension);await extension.activate()
    if(config.side==='legacy'){
      const doc=await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(config.workspace,'imported-root.nui')))
      await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false,preview:false})
      // Existing legacy tracker automatically opens the measured Canvas and
      // owns the frame admission, result file and isolated Host shutdown.
      // The controller and driver own the bounded plan's per-frame and
      // whole-Host deadlines. A single-frame wait must not abort that entire
      // multi-operation Host before its actual completion/error receipt.
      assert(Number.isSafeInteger(config.hostTimeoutMs)&&config.hostTimeoutMs>=60000)
      await wait(()=>fs.existsSync(config.resultPath)||fs.existsSync(config.resultPath+'.error.json'),'legacy current-frame tracker result',config.hostTimeoutMs)
      return
    }
    const doc=await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(config.workspace,'imported-root.ts')))
    const initial=doc.getText(),initialVersion=doc.version
    assert(Number.isSafeInteger(config.warmups)&&config.warmups>=0&&Number.isSafeInteger(config.measured)&&config.measured>0&&typeof config.nativeSourceEdit==='boolean')
    assert(config.mode==='warm'||config.mode==='cold'&&config.warmups===0&&config.measured===1&&!config.nativeSourceEdit)
    const seen=new Set()
    const artifactEvents=async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='previewArtifactObserved')
    const withTraffic=async(observed,priorCount)=>{
      const all=await artifactEvents(),events=all.slice(priorCount).filter(e=>e.generation===observed.generation)
      const workers=events.filter(e=>e.phase==='worker')
      const sends=events.filter(e=>e.phase==='seed'||e.phase==='reference')
      return {artifactEvents:events,
        ...(workers.length===1&&Number.isSafeInteger(workers[0].requests)&&Number.isSafeInteger(workers[0].responses)?
          {workerTransportRequests:workers[0].requests,workerTransportResponses:workers[0].responses}:{}),
        ...(sends.length&&sends.every(e=>Number.isSafeInteger(e.bytes)&&e.bytes>=0)?
          {previewArtifactPayloadBytes:sends.reduce((n,e)=>n+e.bytes,0),previewArtifactReferences:sends.filter(e=>e.phase==='reference').length,previewArtifactSends:sends.length}:{})}
    }
    const frame=async(expectedFingerprint)=>{
      const observed=await wait(async()=>{
        const o=await cmd('nuinuiCAD.testTsCanvasObservation')
        if(o?.type==='rendered'&&o.diagnostic)throw Error(o.diagnostic)
        return o?.type==='pairedCurrentFrame'&&!seen.has(o.documentId+':'+o.generation)&&o.sourceFingerprint===expectedFingerprint?o:undefined
      },'actual current accepted ordinary next RAF')
      assert.equal(observed.sourceVersion,doc.version)
      assert.equal(observed.geometry.rows.length,1024);assert.equal(observed.geometry.transportRows,2048)
      seen.add(observed.documentId+':'+observed.generation)
      return observed
    }
    const open=async(phase,index)=>{
      await closeCanvas()
      await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false,preview:false})
      assert.equal(doc.getText(),initial);assert.equal(doc.version,initialVersion)
      const beforeArtifacts=(await artifactEvents()).length
      const commandAt=now()
      await cmd('nuinuiCAD.openCanvas')
      const observed=await frame(config.beforeFingerprint)
      assert(observed.hostAcceptedAt>=observed.hostReceivedAt&&observed.hostReceivedAt>=observed.hostReadyAt&&observed.hostReadyAt>=observed.hostPanelOpenedAt&&observed.hostPanelOpenedAt>=commandAt)
      opens.push({phase,index,commandAt,...observed,...await withTraffic(observed,beforeArtifacts)})
      // Persist success of every completed sample even if the next fails.
      fs.writeFileSync(config.progressPath,JSON.stringify({hostPid:process.pid,opens,sourceEdits},null,2))
      return observed
    }
    if(config.mode==='cold')await open('measured',0)
    else{
      await open('prime',-1)
      for(let index=0;index<config.warmups;index++)await open('warmup',index)
      let previous
      for(let index=0;index<config.measured;index++)previous=await open('measured',index)
      assert(previous)
      if(config.nativeSourceEdit){
        const match=/Panel000: Panel\(\{ x: (-?\d+)/.exec(initial);assert(match&&match[1]==='-180')
        const begin=match.index+match[0].length-match[1].length
        const changed=initial.slice(0,begin)+'-179'+initial.slice(begin+4)
        const cycleConfig=config.sourceCycles
        const oracle=cycleConfig?readPairedSourceOracle(cycleConfig.oraclePath,cycleConfig.oracleSha256):undefined
        if(oracle)verifyImportedPairGeometry(previous.geometry.rows,oracle.before)
        const nativeEdit=async(slot)=>{
          const reset=slot?.direction==='reset',beforeText=reset?changed:initial,expected=reset?initial:changed
          const oldText=reset?'-179':'-180',newText=reset?'-180':'-179'
          // Same native editor API, no reopen and no forced save. The exact
          // previously accepted frame and buffer are required before input.
          const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false,preview:false})
          assert.equal(editor.document,doc);assert.equal(vscode.window.activeTextEditor,editor)
          assert.equal(doc.getText(),beforeText);assert.equal(doc.version,previous.sourceVersion)
          const beforeVersion=doc.version,beforeArtifacts=(await artifactEvents()).length
          let sourceCommitAt,observedChanges=0,unexpectedChanges=0
          sourcePartial={...slot,beforeVersion,bufferSourceText:doc.getText(),documentId:previous.documentId,sourceWrites:0}
          const listener=vscode.workspace.onDidChangeTextDocument(e=>{
            if(e.document!==doc||!e.contentChanges.length)return;
            if(e.contentChanges.length===1&&e.contentChanges[0].rangeOffset===begin&&e.contentChanges[0].rangeLength===oldText.length&&
               e.contentChanges[0].text===newText&&e.document.version===beforeVersion+1&&e.document.getText()===expected&&observedChanges===0){
              sourceCommitAt=now();observedChanges++
            }else unexpectedChanges++
            Object.assign(sourcePartial,{sourceCommitAt,sourceWrites:observedChanges,unexpectedChanges,afterVersion:doc.version,bufferSourceText:doc.getText()})
          })
          try{
            const inputAt=now();sourcePartial.inputAt=inputAt
            const applied=await editor.edit(b=>b.replace(new vscode.Range(doc.positionAt(begin),doc.positionAt(begin+oldText.length)),newText),{undoStopBefore:true,undoStopAfter:true})
            const editorResultAt=now();Object.assign(sourcePartial,{editorResultAt,applied});assert(applied)
            assert.equal(doc.getText(),expected);assert.equal(doc.version,beforeVersion+1)
            const observed=await frame(reset?config.beforeFingerprint:config.afterFingerprint)
            Object.assign(sourcePartial,{observed})
            assert.equal(observed.documentId,previous.documentId);assert(observed.generation>previous.generation)
            assert.equal(observedChanges,1);assert.equal(unexpectedChanges,0)
            assert(sourceCommitAt>=inputAt&&Number.isFinite(observed.hostSourceFirstResponseAt)&&observed.hostSourceFirstResponseAt>=sourceCommitAt&&observed.hostAcceptedAt>=observed.hostSourceFirstResponseAt)
            const receipt={inputAt,sourceCommitAt,editorResultAt,beforeVersion,afterVersion:doc.version,sourceWrites:observedChanges,bufferSourceText:doc.getText(),...observed,...await withTraffic(observed,beforeArtifacts),...slot}
            sourceEdits.push(receipt)
            if(oracle){assert.deepEqual(observed.surface,previous.surface);assert.equal(observed.webviewUserAgent,previous.webviewUserAgent);verifyImportedPairGeometry(observed.geometry.rows,reset?oracle.before:oracle.after)}
            previous=observed;sourcePartial=undefined
            fs.writeFileSync(config.progressPath,JSON.stringify({hostPid:process.pid,opens,sourceEdits},null,2))
          }finally{listener.dispose()}
        }
        if(cycleConfig){
          assert(Number.isSafeInteger(cycleConfig.warmups)&&cycleConfig.warmups>=0&&Number.isSafeInteger(cycleConfig.measured)&&cycleConfig.measured>0)
          for(const phase of ['warmup','measured'])for(let index=0;index<(phase==='warmup'?cycleConfig.warmups:cycleConfig.measured);index++){
            await nativeEdit({phase,index,direction:'edit'});await nativeEdit({phase,index,direction:'reset'})
          }
          assert.equal(doc.getText(),initial)
        }else await nativeEdit(undefined)
      }
    }
    fs.writeFileSync(config.resultPath,JSON.stringify({status:'complete',hostPid:process.pid,mode:config.mode,opens,sourceEdits},null,2))
  }catch(error){
    fs.writeFileSync(config.side==='legacy'?config.resultPath+'.test-error.json':config.resultPath,JSON.stringify({status:'failed',hostPid:process.pid,mode:config.mode,opens,sourceEdits,sourcePartial,error:String(error),stack:error.stack},null,2))
    throw error
  }
}
