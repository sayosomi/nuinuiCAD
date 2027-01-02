// Actual isolated VS Code Extension Host test, only invoked by the paired
// synthetic paired opening runner. Never a production command or alternate evaluator.
const vscode=require('vscode'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const config=JSON.parse(fs.readFileSync(process.env.NUINUICAD_VSCODE_PAIRED_HOST_CONFIG,'utf8'))
const cmd=(name,...args)=>vscode.commands.executeCommand(name,...args)
const now=()=>performance.now()
async function wait(check,label){
  const deadline=now()+60000
  while(now()<deadline){const result=await check();if(result)return result;await new Promise(r=>setTimeout(r,30))}
  throw Error(label)
}
const closeCanvas=async()=>{
  for(const group of vscode.window.tabGroups.all)for(const tab of [...group.tabs])
    if(tab.input?.viewType?.endsWith('nuinuiCAD.tsCanvas'))assert(await vscode.window.tabGroups.close(tab))
}
const opens=[],sourceEdits=[]
exports.run=async()=>{
  try{
    await wait(()=>fs.existsSync(config.viewportReady),'paired smoke viewport setup not ready')
    const extension=vscode.extensions.getExtension('yosomi.nuinuicad');assert(extension);await extension.activate()
    if(config.side==='legacy'){
      const doc=await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(config.workspace,'imported-root.nui')))
      await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false,preview:false})
      // Existing legacy tracker automatically opens the measured Canvas and
      // owns the frame admission, result file and isolated Host shutdown.
      await wait(()=>fs.existsSync(config.resultPath)||fs.existsSync(config.resultPath+'.error.json'),'legacy current-frame tracker result')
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
        // Actual native Source edit in the same current panel, matching the
        // legacy paired capture route; the unsaved document owns the edit.
        const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false,preview:false})
        const match=/Panel000: Panel\(\{ x: (-?\d+)/.exec(doc.getText());assert(match)
        const begin=match.index+match[0].length-match[1].length
        const expected=initial.slice(0,begin)+String(Number(match[1])+1)+initial.slice(begin+match[1].length)
        const beforeVersion=doc.version,beforeArtifacts=(await artifactEvents()).length
        let sourceCommitAt,observedChanges=0
        const listener=vscode.workspace.onDidChangeTextDocument(e=>{
          if(e.document!==doc)return;
          if(e.contentChanges.length===1&&e.contentChanges[0].rangeOffset===begin&&e.contentChanges[0].rangeLength===match[1].length&&
             e.contentChanges[0].text===String(Number(match[1])+1)&&e.document.version===beforeVersion+1&&e.document.getText()===expected){
            sourceCommitAt=now();observedChanges++
          }
        })
        try{
          const inputAt=now()
          assert(await editor.edit(b=>b.replace(new vscode.Range(doc.positionAt(begin),doc.positionAt(begin+match[1].length)),String(Number(match[1])+1)),
            {undoStopBefore:true,undoStopAfter:true}))
          const editorResultAt=now()
          assert.equal(doc.getText(),expected);assert.equal(doc.version,beforeVersion+1)
          const observed=await frame(config.afterFingerprint)
          assert.equal(observed.documentId,previous.documentId);assert(observed.generation>previous.generation)
          assert.equal(observedChanges,1);assert(sourceCommitAt>=inputAt&&Number.isFinite(observed.hostSourceFirstResponseAt)&&observed.hostSourceFirstResponseAt>=sourceCommitAt&&observed.hostAcceptedAt>=observed.hostSourceFirstResponseAt)
          sourceEdits.push({inputAt,sourceCommitAt,editorResultAt,beforeVersion,afterVersion:doc.version,sourceWrites:observedChanges,bufferSourceText:doc.getText(),...observed,...await withTraffic(observed,beforeArtifacts)})
        }finally{listener.dispose()}
      }
    }
    fs.writeFileSync(config.resultPath,JSON.stringify({status:'complete',hostPid:process.pid,mode:config.mode,opens,sourceEdits},null,2))
  }catch(error){
    fs.writeFileSync(config.side==='legacy'?config.resultPath+'.test-error.json':config.resultPath,JSON.stringify({status:'failed',hostPid:process.pid,mode:config.mode,opens,sourceEdits,error:String(error),stack:error.stack},null,2))
    throw error
  }
}
