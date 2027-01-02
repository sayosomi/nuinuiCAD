// Invoked by VS Code's isolated Extension Host test runner, never production.
const vscode=require('vscode');
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const root=process.env.NUI_TS_CANVAS_TEST_ROOT;
const log=process.env.NUI_TS_CANVAS_TEST_LOG;
const write=value=>fs.appendFileSync(log,JSON.stringify(value)+'\n');
const cmd=(name,...args)=>vscode.commands.executeCommand(name,...args);
const observation=()=>cmd('nuinuiCAD.testTsCanvasObservation');
const until=async(fn,description)=>{
  const deadline=Date.now()+15000;
  while(Date.now()<deadline){const result=await fn();if(result)return result;await new Promise(resolve=>setTimeout(resolve,30));}
  write({step:'native wait failed',description,observation:await observation(),active:vscode.window.activeTextEditor?.document.uri.fsPath,
    tabs:vscode.window.tabGroups.all.map(group=>({active:group.activeTab?.input?.viewType??group.activeTab?.input?.uri?.fsPath,tabs:group.tabs.map(tab=>tab.input?.viewType??tab.input?.uri?.fsPath)})),
    history:(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(-8),commandContext:await cmd('nuinuiCAD.testTsCanvasCommandContext')});
  throw Error('Timed out: '+description);
};
const confirmPick=async ready=>{
  await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.request===ready.request&&o.status==='staged'},'provisional Canvas selection before Enter')
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'confirmOverlap',x:0,y:0})
}
// Native Undo/Redo is a focus-routed workbench command. The isolated
// Electron runner emulates document focus without foregrounding the app.
// Wait for actual Source selection and prove real editor command routing
// with Select All (a selection-only action; not a simulated source edit).
const sourceUndoOrRedo=async(doc,operation,expected)=>{
  // Extension test Host deliberately discards on a dirty close (no Save
  // dialog). Keep the actual native Custom tab while Source owns the
  // standard editor history; legacy WebviewPanel controls remain separate.
  const nativeDocument=vscode.window.tabGroups.all.flatMap(group=>group.tabs).some(tab=>tab.input instanceof vscode.TabInputCustom&&tab.input.viewType==='nuinuiCAD.tsCanvas'&&tab.input.uri.toString()===doc.uri.toString())
  const retained=nativeDocument?panels('nuinuiCAD.tsCanvas'):0
  if(!nativeDocument)for(const group of vscode.window.tabGroups.all){
    for(const tab of [...group.tabs]){
      if(tab.input?.viewType?.endsWith('nuinuiCAD.tsCanvas'))assert.ok(await vscode.window.tabGroups.close(tab));
    }
  }
  await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preview:false,preserveFocus:false});
  await until(()=>panels('nuinuiCAD.tsCanvas')===retained&&vscode.window.activeTextEditor?.document===doc
    &&vscode.window.tabGroups.activeTabGroup.activeTab?.input?.uri?.fsPath===doc.uri.fsPath,'Source-only native editor');
  await cmd('workbench.action.focusActiveEditorGroup');
  const editor=vscode.window.activeTextEditor,prior=editor.selection;
  await cmd('editor.action.selectAll');
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection)===doc.getText(),'native Source keyboard command routing');
  vscode.window.activeTextEditor.selection=prior;
  await cmd(operation);
  await until(expected,'actual native editor '+operation);
};
// Opt-in visual history regression: leave the current Canvas open and let
// the native workbench driver deliver the actual Source key. The existing
// default Source-only history helper above is intentionally unchanged.
const visibleHistory=process.env.NUI_NATIVE_HISTORY_RETAIN==='1'
const customHistoryPrototype=process.env.NUI_TS_CUSTOM_HISTORY_PROTOTYPE==='1'
const {currentNativeHistoryFrame,createHistoryGeometry,dragHistoryGeometry,importedHistoryGeometry,conversionHistoryGeometry,foreignHistoryGeometry}=require('./nativeHistoryCurrentFrame.cjs')
const sameDocumentNativeFrame=doc=>cmd('nuinuiCAD.testTsNativeHistoryFrame',doc.uri.toString())
const sameDocumentRenderedAfter=async(doc,generation)=>until(async()=>{
  const frame=await sameDocumentNativeFrame(doc)
  return frame?.scope.revision===doc.version&&frame.scope.generation>generation&&frame.render.generation===frame.scope.generation?frame.render:undefined
},'exact current native Canvas frame for '+doc.uri.fsPath)
const sourceVisibleUndoOrRedo=async(doc,operation,expected,tag,prior,shapePath,oracle,exactOwner=false)=>{
  const nativeOwnerCount=()=>vscode.window.tabGroups.all.flatMap(group=>group.tabs).filter(tab=>tab.input instanceof vscode.TabInputCustom&&tab.input.viewType==='nuinuiCAD.tsCanvas'&&tab.input.uri.toString()===doc.uri.toString()).length
  const ownerCount=()=>customHistoryPrototype?nativeOwnerCount():panels('nuinuiCAD.tsCanvas')
  assert(visibleHistory&&ownerCount()===1&&prior?.geometry&&prior.viewport&&prior.size)
  const original=prior.geometry.find(g=>g.path.join('.')===shapePath)
  assert(original,'independent shape in actual accepted Canvas')
  if(customHistoryPrototype){
    assert.ok(oracle&&oracle.beforeText!==oracle.afterText,'full independent native history oracle required')
    assert.equal(doc.getText(),oracle.beforeText)
    assert.deepEqual(prior.geometry,oracle.beforeGeometry)
  }
  const beforeFocusVersion=doc.version
  const beforeFocusScope=customHistoryPrototype?await until(async()=>{
    const scope=exactOwner?(await sameDocumentNativeFrame(doc))?.scope:(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(row=>row.type==='numericActivationHostState').at(-1)?.state?.scope
    return doc.version===beforeFocusVersion&&scope?.session&&scope.revision===beforeFocusVersion&&scope.generation>=prior.generation?scope:undefined
  },'current same-document session before activation'):undefined
  const nativeCanvasCurrent=()=>{const input=vscode.window.tabGroups.activeTabGroup.activeTab?.input;return input instanceof vscode.TabInputCustom&&input.viewType==='nuinuiCAD.tsCanvas'&&input.uri.toString()===doc.uri.toString()}
  if(customHistoryPrototype){
    const version=doc.version
    write({step:'TS native history focus '+tag+'-'+operation})
    await until(()=>fs.existsSync(path.join(root,'history-visual-'+tag+'-'+operation+'.focused'))&&nativeCanvasCurrent(),'exact native CustomTextEditor activated by real Canvas click')
    assert.equal(doc.version,version,'activation click must not write')
    assert.equal(doc.getText(),oracle.beforeText)
  }else{
    const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preview:false,preserveFocus:false})
    await cmd('workbench.action.focusActiveEditorGroup')
    const selection=editor.selection;await cmd('editor.action.selectAll')
    await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(editor.selection)===doc.getText(),'actual Source editor focus with Canvas visible')
    editor.selection=selection
  }
  const before=doc.version,changes=[],id=tag+'-'+operation
  // The matching historical drag render is not necessarily the current
  // accepted frame after a held result, editor switch and save notification.
  // Require the live observation and its exact accepted native revision.
  const current=await until(async()=>{
    if(doc.version!==before||(customHistoryPrototype?!nativeCanvasCurrent():vscode.window.activeTextEditor?.document!==doc)||ownerCount()!==1)return false
    if(exactOwner){
      const frame=await sameDocumentNativeFrame(doc)
      return frame?.scope.session===beforeFocusScope.session&&frame.scope.revision===before&&frame.render.generation===frame.scope.generation&&frame.render.generation>=prior.generation&&JSON.stringify(frame.render.geometry)===JSON.stringify(prior.geometry)?frame:false
    }
    const observed=await observation(),history=await cmd('nuinuiCAD.testTsCanvasHistory'),state=history.filter(row=>row.type==='numericActivationHostState').at(-1)?.state
    if(customHistoryPrototype)return currentNativeHistoryFrame({history,latest:observed,prior,version:before,session:beforeFocusScope.session})
    return observed?.type==='rendered'&&!observed.diagnostic&&observed.generation>=prior.generation&&state?.scope?.generation===observed.generation&&state.scope.revision===before&&
      JSON.stringify(observed.geometry)===JSON.stringify(prior.geometry)?{render:observed,scope:state.scope}:false
  },'actual current accepted history predecessor and exact Source revision')
  const otherChanges=[];const dirtyBefore=doc.isDirty,diskBefore=customHistoryPrototype?fs.readFileSync(doc.uri.fsPath,'utf8'):undefined
  const listener=vscode.workspace.onDidChangeTextDocument(e=>{if(e.contentChanges.length){if(e.document===doc)changes.push({version:doc.version,reason:e.reason});else otherChanges.push(e.document.uri.toString())}})
  try{
    fs.writeFileSync(path.join(root,'history-visual-'+id+'.json'),JSON.stringify({operation,prior:current.render,expectedPrior:prior.generation,scope:current.scope,shapePath,version:before,...(customHistoryPrototype?{oracle}:{} )}))
    write({step:'TS visible native history '+id})
    await until(()=>fs.existsSync(path.join(root,'history-visual-'+id+'.keys')),'physical Source history')
    await until(expected,'actual native Source history content')
    assert.ok(changes.length&&changes.every((change,index)=>change.version===before+index+1&&change.reason===(operation==='undo'?vscode.TextDocumentChangeReason.Undo:vscode.TextDocumentChangeReason.Redo)))
    let latest
    if(customHistoryPrototype){
      assert.equal(changes.length,1);assert.equal(otherChanges.length,0);assert.equal(doc.version,before+1)
      assert.equal(doc.getText(),oracle.afterText)
      const accepted=await until(async()=>{
        if(!nativeCanvasCurrent()||doc.version!==before+1||doc.getText()!==oracle.afterText)return false
        if(exactOwner){
          const frame=await sameDocumentNativeFrame(doc)
          return frame?.scope.session===current.scope.session&&frame.scope.revision===before+1&&frame.scope.generation>current.scope.generation&&frame.render.generation===frame.scope.generation&&JSON.stringify(frame.render.geometry)===JSON.stringify(oracle.afterGeometry)?frame:false
        }
        const history=await cmd('nuinuiCAD.testTsCanvasHistory'),observed=await observation()
        return currentNativeHistoryFrame({history,latest:observed,prior:{generation:current.scope.generation+1,geometry:oracle.afterGeometry},version:before+1,session:current.scope.session})
      },'exact complete current native history result')
      latest=accepted.render
      assert.deepEqual(latest.geometry,oracle.afterGeometry)
      assert.equal(fs.readFileSync(doc.uri.fsPath,'utf8'),diskBefore,'native history does not save');assert.equal(doc.isDirty,doc.getText()!==diskBefore,'exact native dirty state')
    }else latest=await renderedAfter(current.render.generation)
    assert.deepEqual(latest.geometry.find(g=>g.path.join('.')===shapePath),original)
    write({step:'TS visible native history verified '+id,id,changes,prior:current.render,scope:current.scope,rendered:latest,...(customHistoryPrototype?{nativeOwner:doc.uri.toString(),dirtyBefore,dirtyAfter:doc.isDirty,otherChanges,exactSource:doc.getText(),oracle}:{})})
    await until(()=>fs.existsSync(path.join(root,'history-visual-'+id+'.done')),'visual through actual current accepted Canvas')
    return latest
  }finally{listener.dispose()}
};
const open=async name=>{
  const doc=await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(root,name)));
  await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One});return doc;
};
const replace=async(doc,text)=>{
  const edit=new vscode.WorkspaceEdit();edit.replace(doc.uri,new vscode.Range(doc.positionAt(0),doc.positionAt(doc.getText().length)),text);
  assert.equal(await vscode.workspace.applyEdit(edit),true);
};
const renderedAfter=async(generation)=>until(async()=>{const o=await observation();return o?.type==='rendered'&&o.generation>generation?o:undefined},'fresh accepted Canvas');
const handTip=o=>o.geometry.find(g=>g.path.join('.')==='tip').point;
const panels=viewType=>vscode.window.tabGroups.all.flatMap(g=>g.tabs).filter(tab=>tab.input?.viewType===viewType||tab.input?.viewType?.endsWith(viewType)).length;
// A rendered Reveal is not yet proof that VS Code has delivered activation.
// Wait for the actual panel.active and native tab state, not a sleep or
// forced focus in place of the command's own navigation.
const canvasActive=async()=>{const o=await observation();return o?.panelActive===true&&vscode.window.tabGroups.activeTabGroup.activeTab?.input?.viewType?.endsWith('nuinuiCAD.tsCanvas')};

const testSelectiveMultifile=async()=>{
  const names=['Face.ts','BodyFront.ts','Hand.ts','Assembly.ts']
  const counts=[3,5,5,16],ordinary=new Map()
  const point=(view,name)=>view.geometry.find(row=>row.path.join('.')===name).point
  const openView=async(name,selective,select)=>{
    await cmd('workbench.action.closeAllEditors')
    await until(()=>panels('nuinuiCAD.tsCanvas')===0,'previous preview disposed')
    await cmd('nuinuiCAD.testTsSelectiveRead',selective)
    const doc=await open('multifile/'+name)
    if(select){
      const start=doc.getText().indexOf(select)
      assert.ok(start>=0)
      vscode.window.activeTextEditor.selection=new vscode.Selection(doc.positionAt(start),doc.positionAt(start+select.length))
    }
    await cmd('nuinuiCAD.openCanvas')
    const view=await renderedAfter(0)
    assert.ok(!view.diagnostic,view.diagnostic)
    await until(canvasActive,'actual named file Canvas active')
    assert.equal(panels('nuinuiCAD.tsCanvas'),1,'only explicitly opened Canvas exists')
    if(selective)assert.equal(view.selectiveNativeCalls,counts[names.indexOf(name)])
    else assert.equal(view.selectiveNativeCalls,undefined)
    return {doc,view}
  }
  for(const name of names){
    const {view}=await openView(name,false)
    ordinary.set(name,view.geometry)
    write({step:'multifile ordinary '+name})
  }
  write({step:'actual ordinary independent multi-file previews PASS'})
  for(const name of names.slice(0,3)){
    const {view}=await openView(name,true)
    assert.deepEqual(view.geometry,ordinary.get(name))
    write({step:'multifile private '+name,calls:view.selectiveNativeCalls})
  }
  const whole=await openView('Assembly.ts',true,'right.seam.joint')
  const assembly=whole.doc,original=assembly.getText(),version=assembly.version
  assert.deepEqual(whole.view.geometry,ordinary.get('Assembly.ts'))
  write({step:'multifile private Assembly.ts',calls:whole.view.selectiveNativeCalls})
  assert.deepEqual(point(whole.view,'left.joint'),point(whole.view,'right.joint'))
  const at=(view,name)=>{const p=point(view,name);return {x:view.size.width/2+view.viewport.panX+p.x*view.viewport.zoom,y:view.size.height/2+view.viewport.panY-p.y*view.viewport.zoom}}
  const selection=(name)=>until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')===name},'exact coincident '+name)
  const chooseCopy=async(side)=>{
    const before=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
    write({step:'multifile select '+side,...at(whole.view,side+'.joint')})
    await selection(side+'.joint')
    write({step:'multifile copy '+side})
    const copied=await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(before).find(o=>o.type==='referenceCopyResult'),'actual reference Copy '+side)
    assert.equal(copied.expression,side+'.seam.joint')
  }
  await chooseCopy('left')
  await chooseCopy('right')
  write({step:'multifile definition right'})
  const body=await until(()=>{
    const e=vscode.window.activeTextEditor
    return e?.document.uri.fsPath===path.join(root,'multifile','BodyFront.ts')&&e.document.getText(e.selection)==='offset(face.neck,3,0)'?e.document:undefined
  },'F12 exact imported producer source')
  write({step:'multifile reveal right'})
  const right=await until(async()=>{
    const o=await observation()
    return o?.type==='revealApplied'&&o.paths?.some(p=>p.join('.')==='right.joint')?o:undefined
  },'Reveal returns selected actual instance')
  assert.equal(right.generation,whole.view.generation)
  assert.deepEqual(right.paths,[['right','joint']],'Reveal returns exact prior coincident instance')
  write({step:'multifile reveal right exact',paths:right.paths})
  const source=await vscode.window.showTextDocument(assembly,{viewColumn:vscode.ViewColumn.One,preserveFocus:false,preview:false})
  const start=original.indexOf('right.seam.joint')
  source.selection=new vscode.Selection(assembly.positionAt(start),assembly.positionAt(start+'right.seam.joint'.length))
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).pickSources.includes(assembly.uri.toString()),'actual native Pick source context')
  const before=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
  write({step:'multifile pick'})
  const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'actual complete Pick ready')
  await until(canvasActive,'actual Pick Canvas active')
  const joint=point(whole.view,'left.joint')
  write({step:'multifile pick left',x:ready.size.width/2+ready.viewport.panX+joint.x*ready.viewport.zoom,y:ready.size.height/2+ready.viewport.panY-joint.y*ready.viewport.zoom})
  await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.request===ready.request&&o.status==='staged'},'coincident other instance staged')
  assert.equal(assembly.getText(),original);assert.equal(assembly.version,version)
  write({step:'multifile pick confirm'})
  const changed=original.replace('segment(right.seam.joint,hand.tip)','segment(left.seam.joint,hand.tip)')
  await until(()=>assembly.getText()===changed,'exact native cross-instance reference write')
  assert.equal(assembly.version,version+1)
  const verified=(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(before).find(o=>o.type==='referencePickVerified')
  assert.equal(verified?.selectiveVerified,true)
  const accepted=await renderedAfter(whole.view.generation)
  assert.equal(accepted.selectiveNativeCalls,16)
  assert.deepEqual(accepted.geometry,whole.view.geometry)
  assert.equal(await assembly.save(),true)
  await sourceUndoOrRedo(assembly,'undo',()=>assembly.getText()===original)
  assert.equal(await assembly.save(),true)
  const back=await openView('Hand.ts',true)
  assert.deepEqual(back.view.geometry,ordinary.get('Hand.ts'))
  const imported=await vscode.workspace.openTextDocument(body.uri)
  const bodyOriginal=imported.getText()
  const bodyChanged=bodyOriginal.replace('offset(face.neck,3,0)','offset(face.neck,5,0)')
  await replace(imported,bodyChanged);assert.equal(await imported.save(),true)
  const changedHand=await renderedAfter(back.view.generation)
  assert.equal(changedHand.selectiveNativeCalls,5);assert.deepEqual(point(changedHand,'tip'),{x:12,y:0})
  const changedWhole=await openView('Assembly.ts',true)
  assert.deepEqual(point(changedWhole.view,'left.joint'),{x:8,y:0})
  assert.deepEqual(point(changedWhole.view,'right.joint'),{x:8,y:0})
  const changedPartial=await openView('Hand.ts',true)
  assert.deepEqual(changedPartial.view.geometry,changedHand.geometry)
  const importedAgain=await vscode.workspace.openTextDocument(body.uri)
  await replace(importedAgain,bodyOriginal);assert.equal(await importedAgain.save(),true)
  const restored=await renderedAfter(changedPartial.view.generation)
  assert.equal(restored.selectiveNativeCalls,5);assert.deepEqual(restored.geometry,ordinary.get('Hand.ts'))
  write({step:'actual multi-file ordinary/private previews, exact coincident instance Copy/Pick/F12/Reveal, saved imported edit and partial-whole-partial PASS'})
  await cmd('workbench.action.closeAllEditors');await cmd('nuinuiCAD.testTsSelectiveRead',false)
}

const testGeometryAnnotations=async()=>{
  const doc=await open('Annotation.ts'),original=doc.getText(),version=doc.version
  // Copy uses the current lexical Source selection: the instance bindings
  // exist in Drawing, not at the default module-top caret.
  const initialOffset=original.indexOf('segment(Moving,Fixed)')+'segment('.length
  assert.ok(initialOffset>8)
  vscode.window.activeTextEditor.selection=new vscode.Selection(doc.positionAt(initialOffset),doc.positionAt(initialOffset+'Moving'.length))
  await cmd('nuinuiCAD.openCanvas')
  const first=await renderedAfter(0)
  assert.ok(!first.diagnostic,first.diagnostic)
  assert.equal(first.selectiveNativeCalls,undefined,'ordinary registered path')
  await until(canvasActive,'annotation Canvas active')
  const body=(view,name)=>view.geometry.find(row=>row.path.join('.')===name)
  const point=(view,name)=>{const row=body(view,name);assert.equal(row?.kind,'point');return row.point}
  const segment=(view,name)=>{const row=body(view,name);assert.equal(row?.kind,'segment');return row}
  const screen=(view,name)=>{const p=point(view,name);return {x:view.size.width/2+view.viewport.panX+p.x*view.viewport.zoom,y:view.size.height/2+view.viewport.panY-p.y*view.viewport.zoom}}
  for(const side of ['left','right']){
    assert.deepEqual(point(first,side+'.MarksDrawing.StartMark'),{x:30,y:0})
    assert.deepEqual(point(first,side+'.MarksDrawing.EndMark'),{x:70,y:0})
    assert.deepEqual(point(first,side+'.Dimensions.Measurement'),{x:40,y:40})
    const arc=point(first,side+'.MarksDrawing.ArcMark')
    assert.ok(Math.abs(arc.x-20-Math.sqrt(50))<1e-8&&Math.abs(arc.y-30-Math.sqrt(50))<1e-8)
    assert.deepEqual(point(first,side+'.MarksDrawing.ArcFromStart'),arc)
    assert.deepEqual(point(first,side+'.MarksDrawing.ArcFromEnd'),arc)
    assert.deepEqual(segment(first,side+'.MarksDrawing.StartTick').end,{x:30,y:2})
  }
  const history=()=>cmd('nuinuiCAD.testTsCanvasHistory')
  const select=async side=>{
    const name=side+'.MarksDrawing.StartMark'
    write({step:'annotation select '+side,...screen(first,name)})
    await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')===name},'actual exact '+name+' selected')
    const before=(await history()).length
    write({step:'annotation copy '+side})
    const copy=await until(async()=>{const rows=(await history()).slice(before);const failed=rows.find(row=>row.type==='referenceCopyStatus'&&row.diagnostic);if(failed)throw Error(failed.diagnostic);return rows.find(row=>row.type==='referenceCopyResult')},'actual named annotation Copy')
    assert.equal(copy.expression,side+'.StartMark')
  }
  await select('left')
  // The test Copy result is emitted before the asynchronous finish message
  // restores selection availability in the webview. Observe that gate.
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).clearSelection===true,'visible left marker remains selected after Copy retirement')
  const renders=(await history()).filter(row=>row.type==='rendered').length
  write({step:'annotation hide left'})
  await until(()=>fs.existsSync(path.join(root,'annotation-left-hidden')),'actual Layer control toggled')
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).clearSelection===false,'hidden selected marker cleared')
  assert.equal((await history()).filter(row=>row.type==='rendered').length,renders,'view-only Layer occlusion has no Worker preview')
  assert.equal(doc.version,version)
  await select('right')
  write({step:'annotation definition right'})
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection)==="onLine(Base,30,'start')",'F12 exact existing annotation constructor')
  write({step:'annotation reveal right'})
  const revealed=await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths?.some(p=>p.join('.')==='right.MarksDrawing.StartMark')?o:undefined},'actual Reveal exact current right occurrence')
  assert.deepEqual(revealed.paths,[['right','MarksDrawing','StartMark']]);assert.equal(revealed.generation,first.generation)
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preview:false,preserveFocus:false})
  const offset=original.indexOf('segment(Moving,Fixed)')+'segment('.length
  assert.ok(offset>8);editor.selection=new vscode.Selection(doc.positionAt(offset),doc.positionAt(offset+'Moving'.length))
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).pickSources.includes(doc.uri.toString()),'actual complete reference Pick context')
  write({step:'annotation pick'})
  const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'registered annotation Pick ready')
  await until(canvasActive,'annotation Pick Canvas active')
  const p=point(first,'right.MarksDrawing.EndMark')
  write({step:'annotation pick right end',x:ready.size.width/2+ready.viewport.panX+p.x*ready.viewport.zoom,y:ready.size.height/2+ready.viewport.panY-p.y*ready.viewport.zoom})
  const staged=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.request===ready.request&&o.status==='staged'?o:undefined},'exact right annotation staged')
  assert.equal(staged.diagnostic,'right.EndMark')
  assert.equal(doc.getText(),original);assert.equal(doc.version,version)
  write({step:'annotation pick confirm'})
  const picked=original.replace('segment(Moving,Fixed)','segment(right.EndMark,Fixed)')
  await until(()=>doc.getText()===picked,'native reference edit')
  assert.equal(doc.version,version+1)
  const chosen=await renderedAfter(first.generation)
  assert.deepEqual(segment(chosen,'Indicator').start,{x:70,y:0});assert.deepEqual(segment(chosen,'Indicator').end,{x:65,y:40})
  const reopen=async()=>{
    await cmd('nuinuiCAD.openCanvas')
    return renderedAfter(0)
  }
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===original)
  const undone=await reopen()
  assert.deepEqual(undone.geometry,first.geometry,'actual native Pick Undo restores the original full drawing')
  await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===picked)
  const redone=await reopen()
  assert.deepEqual(redone.geometry,chosen.geometry)
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===original)
  const restored=await reopen()
  assert.deepEqual(restored.geometry,first.geometry)
  // Existing public native Source Step on the unique direct root coordinate.
  const sourceEditor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preview:false,preserveFocus:false})
  const literal=original.indexOf('point(76,30)')+'point('.length
  assert.ok(literal>6);sourceEditor.selection=new vscode.Selection(doc.positionAt(literal),doc.positionAt(literal+2))
  const beforeStep=doc.version
  await cmd('nuinuiCAD.stepSourceValueForward')
  const stepped=original.replace('point(76,30)','point(77,30)')
  await until(()=>doc.getText()===stepped,'one ordinary native direct-coordinate Step')
  assert.equal(doc.version,beforeStep+1)
  const changed=await renderedAfter(restored.generation)
  assert.deepEqual(point(changed,'Moving'),{x:77,y:30});assert.deepEqual(point(changed,'Fixed'),{x:65,y:40})
  assert.deepEqual(segment(changed,'Indicator').start,{x:77,y:30});assert.deepEqual(segment(changed,'Indicator').end,{x:65,y:40})
  assert.deepEqual(changed.geometry.filter(g=>!['Moving','Indicator'].includes(g.path[0])),first.geometry.filter(g=>!['Moving','Indicator'].includes(g.path[0])))
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===original)
  assert.deepEqual((await reopen()).geometry,first.geometry)
  await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===stepped)
  assert.deepEqual((await reopen()).geometry,changed.geometry)
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===original)
  assert.deepEqual((await reopen()).geometry,first.geometry)
  write({step:'ordinary geometric annotation exact overlap, Layer, Copy/F12/Reveal, Pick and source Step plus native Undo/Redo PASS'})
}

const testSelectivePairCenter=async()=>{
  await cmd('nuinuiCAD.testTsSelectiveRead',true)
  const doc=await open('selective-read.ts'),original=doc.getText(),version=doc.version
  const editor=vscode.window.activeTextEditor
  const cursor=doc.positionAt(original.indexOf('return {drawing:')+'return {drawing:'.length)
  editor.selection=new vscode.Selection(cursor,cursor)
  await cmd('nuinuiCAD.openCanvas')
  const first=await renderedAfter(0)
  assert.ok(!first.diagnostic,first.diagnostic)
  const point=(view,name)=>view.geometry.find(g=>g.path.join('.')===name).point
  assert.deepEqual(point(first,'mark'),{x:20,y:0})
  const source=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const start=original.indexOf('between(first.near.center')+'between('.length
  source.selection=new vscode.Selection(doc.positionAt(start),doc.positionAt(start+'first.near.center'.length))
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).pickSources.includes(doc.uri.toString()),'pair center native Pick keybinding source')
  write({step:'selective pair center pick'})
  const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'pair center Pick ready')
  await until(canvasActive,'pair center Canvas focus')
  const target=point(first,'second.far.center')
  assert.deepEqual(target,{x:100,y:0})
  write({step:'selective pair center target',x:ready.size.width/2+ready.viewport.panX+target.x*ready.viewport.zoom,y:ready.size.height/2+ready.viewport.panY-target.y*ready.viewport.zoom})
  await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.request===ready.request&&o.status==='staged'},'actual generated pair center staged')
  assert.equal(doc.getText(),original)
  write({step:'selective pair center confirm'})
  const edited=original.replace('between(first.near.center','between(second.far.center')
  await until(()=>doc.getText()===edited,'native generated pair center Source write')
  assert.equal(doc.version,version+1)
  const second=await renderedAfter(first.generation)
  assert.ok(!second.diagnostic,second.diagnostic)
  assert.deepEqual(point(second,'mark'),{x:70,y:0})
  const proof=(await cmd('nuinuiCAD.testTsCanvasHistory')).find(o=>o.type==='referencePickVerified'&&o.request===ready.request)
  assert.equal(proof?.selectiveVerified,true)
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===original)
  await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===edited)
  write({step:'actual generated pair center complete native Pick and Undo/Redo PASS'})
  await cmd('workbench.action.closeAllEditors')
  await cmd('nuinuiCAD.testTsSelectiveRead',false)
}
const testSelectiveAggregateMember=async()=>{
  const mirrored=process.env.NUI_TS_SELECTIVE_COMPLEX==='aggregateMirror',call=mirrored?'mirrorMove({first:a,alias:b,also:b},base,axis)':'transform({first:a,alias:b,also:b},{from:base})'
  await cmd('nuinuiCAD.testTsSelectiveRead',true)
  const doc=await open('selective-read.ts'),original=doc.getText(),version=doc.version
  const editor=vscode.window.activeTextEditor
  const cursor=doc.positionAt(original.indexOf('return {drawing:')+'return {drawing:'.length)
  editor.selection=new vscode.Selection(cursor,cursor)
  await cmd('nuinuiCAD.openCanvas')
  const initial=await renderedAfter(0)
  assert.ok(!initial.diagnostic,initial.diagnostic)
  assert.equal(initial.selectiveNativeCalls,mirrored?6:5)
  const point=(view,name)=>view.geometry.find(g=>g.path.join('.')===name).point
  const click=(step,view,target)=>write({step,x:view.size.width/2+view.viewport.panX+target.x*view.viewport.zoom,y:view.size.height/2+view.viewport.panY-target.y*view.viewport.zoom})
  const chosen={x:20,y:mirrored?-20:20}
  assert.deepEqual(point(initial,'chosen'),chosen)
  await until(canvasActive,'aggregate actual Canvas active')
  click('selective aggregate member',initial,chosen)
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='chosen'},'actual aggregate member hit')
  write({step:'selective aggregate copy'})
  const copied=await until(async()=>{const h=await cmd('nuinuiCAD.testTsCanvasHistory');return h.find(o=>o.type==='referenceCopyResult')},'actual aggregate member reference Copy')
  assert.equal(copied.expression,'moved.alias')
  write({step:'selective aggregate definition'})
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection)===call,'actual aggregate F12 source call')
  write({step:'selective aggregate reveal'})
  await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths?.some(p=>p.join('.')==='chosen')},'actual aggregate member Reveal')
  assert.equal(doc.getText(),original);assert.equal(doc.version,version)
  write({step:'selective aggregate native Copy/F12/Reveal PASS'})
  const source=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const start=original.indexOf('segment(base,moved.first)')+'segment(base,'.length
  const select=(editor,value)=>editor.selection=new vscode.Selection(doc.positionAt(start),doc.positionAt(start+value.length))
  select(source,'moved.first')
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).pickSources.includes(doc.uri.toString()),'native aggregate downstream Pick source')
  write({step:'selective aggregate pick'})
  const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'aggregate downstream ready')
  await until(canvasActive,'aggregate Pick Canvas focus')
  click('selective aggregate target',ready,chosen)
  await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.request===ready.request&&o.status==='staged'},'actual aggregate member staged')
  assert.equal(doc.getText(),original)
  write({step:'selective aggregate confirm'})
  const edited=original.replace('segment(base,moved.first)','segment(base,moved.also)')
  await until(()=>doc.getText()===edited,'actual aggregate downstream write')
  assert.equal(doc.version,version+1)
  const second=await renderedAfter(initial.generation)
  assert.ok(!second.diagnostic,second.diagnostic)
  assert.deepEqual(second.geometry.find(g=>g.path.join('.')==='line').end,chosen)
  assert.equal(second.selectiveNativeCalls,initial.selectiveNativeCalls)
  const proof=(await cmd('nuinuiCAD.testTsCanvasHistory')).find(o=>o.type==='referencePickVerified'&&o.request===ready.request)
  assert.equal(proof?.selectiveVerified,true)
  const selected=proof.outputs.find(row=>row.path.join('.')==='chosen')
  assert.equal(selected.member,1)
  assert.ok(selected.bindings.some(row=>row.members.join('.')==='alias')&&selected.bindings.some(row=>row.members.join('.')==='also'))
  assert.equal(proof.uses.find(row=>row.role==='end'&&row.target.site===proof.outputs.find(row=>row.path.join('.')==='line').site).input.member,1)
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===original)
  await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===edited)
  write({step:'selective aggregate member exact Pick and Undo/Redo PASS'})
  select(vscode.window.activeTextEditor,'moved.also')
  await cmd('nuinuiCAD.openCanvas')
  const before=await renderedAfter(0)
  select(await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false}),'moved.also')
  await cmd('nuinuiCAD.testTsCanvasHoldPick',true)
  write({step:'selective aggregate stale pick'})
  const stale=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'aggregate stale Pick ready')
  await until(canvasActive,'aggregate stale active')
  click('selective aggregate stale target',stale,{x:40,y:0})
  await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.request===stale.request&&o.status==='staged'},'aggregate stale staged')
  write({step:'selective aggregate stale confirm'})
  await until(async()=>{const o=await observation();return o?.type==='referencePickVerified'&&o.selectiveVerified===true},'actual aggregate stale proof held')
  const external=edited.replace('point(70,80)','point(71,80)')
  await replace(doc,external)
  const fresh=await renderedAfter(before.generation)
  assert.ok(!fresh.diagnostic,fresh.diagnostic)
  const changedVersion=doc.version
  await cmd('nuinuiCAD.testTsCanvasHoldPick',false)
  assert.equal(doc.getText(),external);assert.equal(doc.version,changedVersion)
  assert.deepEqual(fresh.geometry.find(g=>g.path.join('.')==='line').end,chosen)
  assert.equal(fresh.selectiveNativeCalls,initial.selectiveNativeCalls)
  write({step:'selective aggregate held stale proof cannot write PASS'})
  await cmd('workbench.action.closeAllEditors')
  await cmd('nuinuiCAD.testTsSelectiveRead',false)
}
const testSelectiveProposalCopy=async()=>{
  await cmd('nuinuiCAD.testTsSelectiveRead',true)
  const doc=await open('private-copy.ts'),original=doc.getText(),version=doc.version
  const dep=await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(root,'private-copy-base.ts')))
  const depText=dep.getText(),depVersion=dep.version
  const editor=vscode.window.activeTextEditor,at=original.indexOf('anchor)',original.indexOf('segment(tip,anchor)'))
  assert.ok(at>=0)
  editor.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at+6))
  await cmd('nuinuiCAD.openCanvas')
  let view=await renderedAfter(0)
  assert.ok(!view.diagnostic);assert.equal(view.selectiveNativeCalls,5)
  await until(canvasActive,'private proposal Copy current Canvas')
  const history=()=>cmd('nuinuiCAD.testTsCanvasHistory')
  const select=async(step,name)=>{
    const p=view.geometry.find(g=>g.path.join('.')===name).point
    write({step,x:view.size.width/2+view.viewport.panX+p.x*view.viewport.zoom,y:view.size.height/2+view.viewport.panY-p.y*view.viewport.zoom})
    await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')===name},'actual private Copy selected '+name)
  }
  const verified=async(after,step)=>{
    write({step})
    const proof=await until(async()=>(await history()).find(o=>(o.type==='referenceCopyVerified'||o.type==='referenceCopyStatus')&&o.request>after),'actual private Copy proof or refusal')
    assert.equal(proof.type,'referenceCopyVerified','current private Copy must reach complete proposal verification: '+JSON.stringify(proof))
    return proof
  }
  const result=async(request)=>until(async()=>(await history()).find(o=>o.type==='referenceCopyResult'&&o.request===request),'private Copy result')
  const noWrite=()=>{assert.equal(doc.getText(),original);assert.equal(doc.version,version);assert.equal(dep.getText(),depText);assert.equal(dep.version,depVersion)}
  await select('private copy initial origin','origin')
  const first=await verified(0,'private copy initial keyboard')
  assert.equal(first.selectiveVerified,true);assert.equal(first.selectiveNativeCalls,4)
  assert.equal((await result(first.request)).expression,'origin')
  noWrite()
  assert.ok(!(await history()).some(o=>o.type==='rendered'&&o.generation>view.generation),'hypothetical Copy never publishes candidate geometry')
  await cmd('nuinuiCAD.testTsCanvasHoldPick',true)
  try{
    const held=await verified(first.request,'private copy held keyboard')
    assert.equal(held.selectiveVerified,true);assert.equal(held.selectiveNativeCalls,4)
    await select('private copy cancel selection','tip')
    await until(async()=>(await history()).some(o=>o.type==='referenceCopyStatus'&&o.request===held.request),'actual changed selection cancelled Copy')
    await cmd('nuinuiCAD.testTsCanvasHoldPick',false)
    assert.ok(!(await history()).some(o=>o.type==='referenceCopyResult'&&o.request===held.request))
    noWrite()
    await select('private copy reselected origin','origin')
    await cmd('nuinuiCAD.testTsCanvasHoldPick',true)
    const stale=await verified(held.request,'private copy stale keyboard')
    assert.equal(stale.selectiveVerified,true);assert.equal(stale.selectiveNativeCalls,4)
    const change=new vscode.WorkspaceEdit();change.insert(dep.uri,dep.positionAt(depText.length),'// independent author revision\n')
    assert.equal(await vscode.workspace.applyEdit(change),true)
    // Source invalidation retires the request with the entire old
    // generation instead of a finish-copy status. Observe the newly
    // accepted real render before releasing the obsolete proof.
    const next=await renderedAfter(view.generation)
    assert.ok(next.generation>view.generation);assert.equal(next.selectiveNativeCalls,5)
    await cmd('nuinuiCAD.testTsCanvasHoldPick',false)
    view=next
    assert.ok(!(await history()).some(o=>o.type==='referenceCopyResult'&&o.request===stale.request))
    assert.equal(doc.getText(),original);assert.equal(doc.version,version);assert.equal(dep.version,depVersion+1)
    assert.equal(dep.getText(),depText+'// independent author revision\n')
  }finally{await cmd('nuinuiCAD.testTsCanvasHoldPick',false)}
  write({step:'private proposal Copy exact geometry/current authority, no Source write, changed selection/dependency refusal PASS'})
  await cmd('workbench.action.closeAllEditors')
  await cmd('nuinuiCAD.testTsSelectiveRead',false)
}
const testPrivateDraft=async()=>{
  await cmd('nuinuiCAD.testTsSelectiveRead',true)
  const doc=await open('private-copy.ts'),original=doc.getText(),version=doc.version
  const dep=await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(root,'private-copy-base.ts')))
  const at=original.indexOf('anchor)',original.indexOf('segment(tip,anchor)'))
  const blank=original.replace('segment(tip,anchor)','segment(tip,)'),edited=original.replace('segment(tip,anchor)','segment(tip,origin)')
  await cmd('nuinuiCAD.openCanvas')
  const first=await renderedAfter(0)
  assert.equal(first.selectiveNativeCalls,5)
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  editor.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at+6))
  write({step:'private draft delete'})
  await until(()=>doc.getText()===blank,'actual native deletion of existing reference')
  assert.equal(doc.version,version+1)
  const draft=await until(async()=>{const o=await observation();return o?.type==='referenceDraftDisplay'&&o.predecessor===first.generation?o:undefined},'verified private existing blank display')
  assert.deepEqual(draft.geometry,first.geometry)
  assert.match(draft.status,/Draft.*previous Canvas/)
  const history=()=>cmd('nuinuiCAD.testTsCanvasHistory')
  assert.ok(!(await history()).some(o=>o.type==='rendered'&&o.generation===draft.generation))
  await cmd('nuinuiCAD.revealInCanvas')
  assert.equal(vscode.window.activeTextEditor?.document,doc)
  await cmd('workbench.action.focusSecondEditorGroup');await until(canvasActive,'private draft Canvas active')
  await cmd('nuinuiCAD.copyCanvasReference')
  assert.equal((await observation()).type,'referenceDraftDisplay','draft must not supply Copy authority')
  await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  editor.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at))
  write({step:'private draft pick'})
  const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'actual private draft Pick ready')
  await until(canvasActive,'private draft Pick Canvas active')
  const target=first.geometry.find(g=>g.path.join('.')==='origin').point
  write({step:'private draft target',x:ready.size.width/2+ready.viewport.panX+target.x*ready.viewport.zoom,y:ready.size.height/2+ready.viewport.panY-target.y*ready.viewport.zoom})
  await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.request===ready.request&&o.status==='staged'},'actual private existing hole selection')
  write({step:'private draft confirm'})
  await until(()=>doc.getText()===edited,'actual sole native private draft insertion')
  assert.equal(doc.version,version+2)
  const proof=(await history()).find(o=>o.type==='referencePickVerified'&&o.request===ready.request)
  assert.equal(proof?.selectiveVerified,true);assert.equal(proof?.selectiveNativeCalls,4)
  const final=await renderedAfter(draft.generation)
  assert.equal(final.selectiveNativeCalls,4)
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===blank)
  await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===edited)
  const beginAgain=async(prefix)=>{
    await cmd('nuinuiCAD.openCanvas')
    const current=await until(async()=>{const o=await observation();return o?.type==='rendered'&&o.generation===1?o:undefined},'fresh independent private predecessor')
    assert.equal(current.selectiveNativeCalls,4)
    const source=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    source.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at+6))
    write({step:prefix+' delete'})
    await until(()=>doc.getText()===blank,'actual repeated native deletion')
    const newDraft=await until(async()=>{const o=await observation();return o?.type==='referenceDraftDisplay'&&o.predecessor===current.generation?o:undefined},'new private draft token')
    assert.deepEqual(newDraft.geometry,current.geometry)
    return newDraft
  }
  const canceled=await beginAgain('private draft cancel')
  write({step:'private draft cancel pick'})
  const cancelReady=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'&&o.generation===canceled.generation?o:undefined},'new actual draft Pick before cancel')
  await until(canvasActive,'private draft cancel Canvas active')
  write({step:'private draft cancel escape'})
  await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.request===cancelReady.request&&o.status==='finished'},'canceled draft retired')
  assert.equal(doc.getText(),blank)
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===edited)
  const stale=await beginAgain('private draft stale')
  const staleVersion=doc.version
  await cmd('nuinuiCAD.testTsCanvasHoldPick',true)
  try{
    write({step:'private draft stale pick'})
    const staleReady=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'&&o.generation===stale.generation?o:undefined},'actual stale draft ready')
    await until(canvasActive,'stale draft Canvas active')
    const point=stale.geometry.find(g=>g.path.join('.')==='origin').point
    write({step:'private draft stale target',x:staleReady.size.width/2+staleReady.viewport.panX+point.x*staleReady.viewport.zoom,y:staleReady.size.height/2+staleReady.viewport.panY-point.y*staleReady.viewport.zoom})
    await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.request===staleReady.request&&o.status==='staged'},'actual held draft selection')
    write({step:'private draft stale confirm'})
    const held=await until(async()=>{const o=await observation();return o?.type==='referencePickVerified'&&o.request===staleReady.request?o:undefined},'actual held draft candidate proof')
    assert.equal(held.selectiveVerified,true)
    assert.equal(dep.isClosed,false,'dependency buffer was part of the accepted predecessor')
    const change=new vscode.WorkspaceEdit();change.insert(dep.uri,dep.positionAt(dep.getText().length),'// unrelated revision\n')
    assert.equal(await vscode.workspace.applyEdit(change),true)
    await until(async()=>{const o=await observation();return o?.generation>stale.generation},'unrelated dependency revokes draft generation')
    await cmd('nuinuiCAD.testTsCanvasHoldPick',false)
    assert.equal(doc.getText(),blank);assert.equal(doc.version,staleVersion)
  }finally{await cmd('nuinuiCAD.testTsCanvasHoldPick',false)}
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===edited)
  const multi=await beginAgain('private draft multicaret')
  const multiVersion=doc.version
  const multiSource=vscode.window.activeTextEditor
  const primary=new vscode.Selection(doc.positionAt(at),doc.positionAt(at))
  const extra=new vscode.Selection(doc.positionAt(0),doc.positionAt(0))
  assert.equal(multiSource.document,doc)
  assert.ok(multiSource.selection.isEqual(primary))
  await cmd('nuinuiCAD.testTsCanvasHoldPick',true)
  try{
    write({step:'private draft multicaret pick'})
    const multiReady=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'&&o.generation===multi.generation?o:undefined},'actual multicaret held draft ready')
    await until(canvasActive,'multicaret held draft Canvas active')
    const point=multi.geometry.find(g=>g.path.join('.')==='origin').point
    write({step:'private draft multicaret target',x:multiReady.size.width/2+multiReady.viewport.panX+point.x*multiReady.viewport.zoom,y:multiReady.size.height/2+multiReady.viewport.panY-point.y*multiReady.viewport.zoom})
    await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.request===multiReady.request&&o.status==='staged'},'actual multicaret held selection')
    write({step:'private draft multicaret confirm'})
    const held=await until(async()=>{const o=await observation();return o?.type==='referencePickVerified'&&o.request===multiReady.request?o:undefined},'actual multicaret held candidate proof')
    assert.equal(held.selectiveVerified,true)
    const afterHeldHistory=(await history()).length
    let observed=false
    const selectionListener=vscode.window.onDidChangeTextEditorSelection(event=>{
      if(event.textEditor===multiSource&&event.selections.length===2&&event.selections[0].isEqual(primary))observed=true
    })
    try{
      multiSource.selections=[primary,extra]
      await until(()=>observed,'actual VS Code selection change retaining the original primary and adding second caret')
      assert.ok(await canvasActive(),'adding second caret did not change Canvas focus')
      assert.equal(multiSource.selections.length,2);assert.ok(multiSource.selection.isEqual(primary))
      assert.ok((await history()).slice(afterHeldHistory).some(o=>o.type==='referencePickStatus'&&o.request===multiReady.request&&o.status==='finished'),'same primary plus second caret must retire held private proof before release')
      await cmd('nuinuiCAD.testTsCanvasHoldPick',false)
      assert.equal(doc.getText(),blank);assert.equal(doc.version,multiVersion)
    }finally{selectionListener.dispose()}
  }finally{await cmd('nuinuiCAD.testTsCanvasHoldPick',false)}
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===edited)
  const initialMulti=await beginAgain('private draft initial multicaret')
  const initialSource=vscode.window.activeTextEditor,initialVersion=doc.version
  initialSource.selections=[primary,extra]
  await until(()=>initialSource.selections.length===2&&initialSource.selection.isEqual(primary),'actual initial multiple carets')
  const initialHistory=(await history()).length
  const priorEvents=(await cmd('nuinuiCAD.testTsCanvasCommandContext')).commandEvents.filter(e=>e==='pick:private-draft-multiselection-refused').length
  write({step:'private draft initial multicaret pick'})
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).commandEvents.filter(e=>e==='pick:private-draft-multiselection-refused').length>priorEvents,'actual native key must refuse initial draft multicaret')
  assert.equal(vscode.window.activeTextEditor,initialSource);assert.equal(doc.getText(),blank);assert.equal(doc.version,initialVersion)
  assert.ok(!(await history()).slice(initialHistory).some(o=>o.type==='referencePickStatus'&&o.status==='ready'&&o.generation===initialMulti.generation),'no initial multicaret draft Pick request')
  write({step:'actual private draft native deletion, retained display, Pick exact insertion, Undo/Redo, cancel, held dependency and multicaret refusal PASS'})
  await cmd('workbench.action.closeAllEditors')
  await cmd('nuinuiCAD.testTsSelectiveRead',false)
}
const testJointPresentation=async()=>{
  await cmd('nuinuiCAD.testTsSelectiveRead',true)
  const doc=await open('selective-read.ts'),original=doc.getText(),version=doc.version
  const editor=vscode.window.activeTextEditor
  const cursor=doc.positionAt(original.indexOf('return {drawing:{left'))
  editor.selection=new vscode.Selection(cursor,cursor)
  await cmd('nuinuiCAD.openCanvas')
  const initial=await renderedAfter(0)
  assert.ok(!initial.diagnostic,initial.diagnostic)
  assert.equal(initial.selectiveNativeCalls,11)
  await until(canvasActive,'joint private Canvas active')
  const click=(step,view,x,y)=>write({step,x:view.size.width/2+view.viewport.panX+x*view.viewport.zoom,y:view.size.height/2+view.viewport.panY-y*view.viewport.zoom})
  const barrier=name=>until(()=>fs.existsSync(path.join(root,'joint-'+name)),'actual joint '+name)
  const traffic=async()=>{
    const h=await cmd('nuinuiCAD.testTsCanvasHistory')
    const context=await cmd('nuinuiCAD.testTsCanvasCommandContext')
    return {renders:h.filter(o=>o.type==='rendered').length,workers:h.filter(o=>o.type==='previewArtifactObserved'&&o.phase==='workerStart').length,compiler:context.entryDiscoveryCounts}
  }
  click('joint visible line',initial,10,0)
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='left.outline.top'},'actual visible private line')
  const before=await traffic()
  write({step:'joint layer controls'})
  await barrier('hidden')
  assert.equal((await cmd('nuinuiCAD.testTsCanvasCommandContext')).clearSelection,false)
  click('joint hidden line',initial,10,0)
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path===null},'actual hidden private Layer not hit')
  write({step:'joint hidden hit refused'})
  await barrier('hidden-copy')
  assert.ok(!(await cmd('nuinuiCAD.testTsCanvasHistory')).some(o=>o.type==='referenceCopyResult'),'hidden geometry cannot be copied')
  write({step:'joint hidden copy refused'})
  await barrier('reset')
  const theme=vscode.window.activeColorTheme.kind===vscode.ColorThemeKind.Dark?'Default Light Modern':'Default Dark Modern'
  const kind=vscode.window.activeColorTheme.kind===vscode.ColorThemeKind.Dark?vscode.ColorThemeKind.Light:vscode.ColorThemeKind.Dark
  await vscode.workspace.getConfiguration('workbench').update('colorTheme',theme,vscode.ConfigurationTarget.Global)
  await until(()=>vscode.window.activeColorTheme.kind===kind,'actual alternate native theme')
  write({step:'joint theme changed'})
  await barrier('theme')
  assert.deepEqual(await traffic(),before,'visibility/theme must not create a Worker or compiler request')
  assert.equal(doc.getText(),original);assert.equal(doc.version,version)
  write({step:'joint zero native/Worker/compiler view-only PASS',traffic:before})
  write({step:'joint layer definition'})
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection).includes('layer("cut")'),'actual private read-only Layer definition')
  await cmd('workbench.action.focusSecondEditorGroup');await until(canvasActive,'joint Canvas after definition')
  write({step:'joint layer assignment'})
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection).startsWith('inLayer('),'actual private read-only Layer assignment')
  const source=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  source.selection=new vscode.Selection(cursor,cursor)
  await cmd('workbench.action.focusSecondEditorGroup');await until(canvasActive,'joint Canvas after assignment')
  click('joint copy line',initial,10,0)
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='left.outline.top'},'joint exact visible line selected')
  write({step:'joint copy'})
  const copied=await until(async()=>{const h=await cmd('nuinuiCAD.testTsCanvasHistory');return h.find(o=>o.type==='referenceCopyResult')},'joint stable native reference Copy')
  assert.equal(copied.expression,'left.edge')
  write({step:'joint definition'})
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection)==='segment(base,offset(base,20,0))','joint actual native F12')
  const hiddenAt=original.indexOf('point(5,5)')
  vscode.window.activeTextEditor.selection=new vscode.Selection(doc.positionAt(hiddenAt),doc.positionAt(hiddenAt+'point(5,5)'.length))
  write({step:'joint reveal hidden'})
  await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.temporaryPaths?.some(p=>p.join('.')==='hidden')&&!o.selectedPaths?.some(p=>p.join('.')==='hidden')},'private hidden Style temporary Reveal only')
  write({step:'joint hidden reveal'})
  await barrier('reveal')
  await cmd('nuinuiCAD.fitDrawing')
  assert.equal(doc.getText(),original);assert.equal(doc.version,version)
  const at=original.indexOf('segment(base,left.edge.end)')+'segment(base,'.length
  const select=(editor,expr)=>editor.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at+expr.length))
  select(await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false}),'left.edge.end')
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).pickSources.includes(doc.uri.toString()),'joint downstream Pick source')
  write({step:'joint pick'})
  const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'joint native Pick ready')
  await until(canvasActive,'joint Pick Canvas active')
  click('joint hidden pick target',ready,5,5)
  await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.request===ready.request&&o.status==='noHit'},'hidden Style overlay not pickable')
  assert.equal(doc.getText(),original)
  write({step:'joint hidden pick refused'})
  click('joint visible pick target',ready,20,20)
  await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.request===ready.request&&o.status==='staged'},'visible joint Pick staged')
  write({step:'joint confirm'})
  const edited=original.replace('segment(base,left.edge.end)','segment(base,right.edge.end)')
  await until(()=>doc.getText()===edited,'joint native downstream source edit')
  assert.equal(doc.version,version+1)
  const next=await renderedAfter(initial.generation)
  assert.ok(!next.diagnostic, next.diagnostic)
  assert.deepEqual(next.geometry.find(g=>g.path.join('.')==='consumer').end,{x:20,y:20})
  assert.equal((await cmd('nuinuiCAD.testTsCanvasHistory')).find(o=>o.type==='referencePickVerified'&&o.request===ready.request)?.selectiveVerified,true)
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===original)
  await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===edited)
  write({step:'joint exact Copy/F12/Reveal/Pick Undo/Redo PASS'})
  select(vscode.window.activeTextEditor,'right.edge.end')
  await cmd('nuinuiCAD.openCanvas')
  const beforeStale=await renderedAfter(0)
  select(await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false}),'right.edge.end')
  await cmd('nuinuiCAD.testTsCanvasHoldPick',true)
  write({step:'joint stale pick'})
  const stale=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'joint stale Pick ready')
  await cmd('notifications.clearAll')
  await until(canvasActive,'joint stale Canvas active')
  click('joint stale target',stale,20,40)
  await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.request===stale.request&&o.status==='staged'},'joint stale staged')
  write({step:'joint stale confirm'})
  await until(async()=>{const o=await observation();return o?.type==='referencePickVerified'&&o.selectiveVerified===true},'joint held proof verified')
  const external=edited.replace('widthPx:4','widthPx:25')
  const beforePaintTraffic=await traffic(),paintStart=Date.now()
  await replace(doc,external)
  const fresh=await renderedAfter(beforeStale.generation)
  assert.ok(!fresh.diagnostic,fresh.diagnostic)
  assert.equal(fresh.paintOnly,true)
  assert.equal(fresh.selectiveNativeCalls,0);assert.equal(fresh.selectiveNativeDispatches,0);assert.equal(fresh.selectiveParts,0)
  const afterPaintTraffic=await traffic()
  assert.equal(afterPaintTraffic.workers,beforePaintTraffic.workers,'certified literal Style change must not launch Worker')
  write({step:'joint paint-only ready',ms:Date.now()-paintStart,viewport:fresh.viewport,size:fresh.size,beforePaintTraffic,afterPaintTraffic})
  const changedVersion=doc.version
  await cmd('nuinuiCAD.testTsCanvasHoldPick',false)
  assert.equal(doc.getText(),external);assert.equal(doc.version,changedVersion)
  assert.deepEqual(fresh.geometry.find(g=>g.path.join('.')==='consumer').end,{x:20,y:20})
  write({step:'joint stale held proof refused; authored Style paint-only PASS'})
  await barrier('paint-pixel')
  const sourceAfter=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const pos=doc.positionAt(external.indexOf('return {drawing:{left'))
  sourceAfter.selection=new vscode.Selection(pos,pos)
  await cmd('workbench.action.focusSecondEditorGroup');await until(canvasActive,'paint-only Canvas focus')
  click('joint paint-only copy line',fresh,10,20)
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='right.outline.top'},'paint-only exact visible path selected')
  const firstSourceStart=Date.now(),priorHistory=await cmd('nuinuiCAD.testTsCanvasHistory'),priorCopy=priorHistory.filter(o=>o.type==='referenceCopyResult').length,priorRender=priorHistory.filter(o=>o.type==='rendered').length
  write({step:'joint paint-only first Copy'})
  const refreshed=await until(async()=>{const h=await cmd('nuinuiCAD.testTsCanvasHistory');return h.filter(o=>o.type==='rendered').slice(priorRender).find(o=>o.generation>fresh.generation)},'accepted fresh Source publication before replay')
  assert.ok(!refreshed.diagnostic,refreshed.diagnostic)
  assert.equal(refreshed.paintOnly,undefined);assert.equal(refreshed.selectiveNativeCalls,initial.selectiveNativeCalls)
  assert.equal(refreshed.selectiveNativeDispatches,initial.selectiveNativeDispatches);assert.equal(refreshed.selectiveParts,initial.selectiveParts)
  const copiedAgain=await until(async()=>{const h=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='referenceCopyResult');return h.length>priorCopy?h.at(-1):undefined},'first Source interaction completes only after actual fresh private observation')
  assert.equal(copiedAgain.expression,'right.edge')
  const afterSourceTraffic=await traffic()
  assert.equal(afterSourceTraffic.workers,afterPaintTraffic.workers+1)
  assert.equal(doc.getText(),external);assert.equal(doc.version,changedVersion)
  write({step:'joint first Source interaction fresh proof PASS',ms:Date.now()-firstSourceStart,afterPaintTraffic,afterSourceTraffic,nativeDispatches:refreshed.selectiveNativeDispatches,parts:refreshed.selectiveParts})
  let current=refreshed,sourceText=external,width=25
  const history=()=>cmd('nuinuiCAD.testTsCanvasHistory')
  const paintChange=async(nextWidth)=>{
    const before=await traffic(),start=Date.now()
    sourceText=sourceText.replace('widthPx:'+width,'widthPx:'+nextWidth);width=nextWidth
    await replace(doc,sourceText)
    const view=await renderedAfter(current.generation)
    assert.ok(!view.diagnostic,view.diagnostic)
    assert.equal(view.paintOnly,true);assert.equal(view.selectiveNativeDispatches,0);assert.equal(view.selectiveParts,0)
    assert.equal((await traffic()).workers,before.workers)
    current=view
    return {before,ms:Date.now()-start}
  }
  const markSource=async(expression,offset=0,length=expression.length)=>{
    const source=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    const at=sourceText.indexOf(expression);assert.ok(at>=0)
    source.selection=new vscode.Selection(doc.positionAt(at+offset),doc.positionAt(at+offset+length))
    return source
  }
  const freshMarker=async()=>{
    const h=await history()
    return {renders:h.filter(o=>o.type==='rendered').length,workers:(await traffic()).workers,ms:Date.now(),generation:current.generation}
  }
  const finishFresh=async(marker,step)=>{
    const frame=await until(async()=>{const h=await history();return h.filter(o=>o.type==='rendered').slice(marker.renders).find(o=>o.generation>marker.generation)},'fresh actual Source frame '+step)
    assert.ok(!frame.diagnostic,frame.diagnostic);assert.equal(frame.paintOnly,undefined)
    assert.equal(frame.selectiveNativeDispatches,initial.selectiveNativeDispatches);assert.equal(frame.selectiveParts,initial.selectiveParts)
    assert.equal((await traffic()).workers,marker.workers+1);current=frame
    write({step:'joint first '+step+' fresh PASS',ms:Date.now()-marker.ms,workers:marker.workers+1,dispatches:frame.selectiveNativeDispatches,parts:frame.selectiveParts})
  }
  await paintChange(26)
  await markSource('return {drawing:{left',0,0)
  await cmd('workbench.action.focusSecondEditorGroup');await until(canvasActive,'paint-only F12 Canvas active')
  click('joint paint first definition line',current,10,20)
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='right.outline.top'},'paint-only F12 current path')
  let firstMarker=await freshMarker()
  write({step:'joint paint first definition'})
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection)==='segment(base,offset(base,20,0))','fresh actual first F12')
  await finishFresh(firstMarker,'F12')
  await paintChange(7)
  await markSource('point(5,5)')
  firstMarker=await freshMarker()
  write({step:'joint paint first reveal'})
  await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.temporaryPaths?.some(p=>p.join('.')==='hidden')&&!o.selectedPaths?.some(p=>p.join('.')==='hidden')},'fresh actual hidden first Reveal nonhit')
  await finishFresh(firstMarker,'Reveal')
  await paintChange(8)
  await markSource('point(0,40)','point(0,'.length,2)
  firstMarker=await freshMarker()
  write({step:'joint paint first inspection'})
  await until(async()=>(await history()).some(o=>o.type==='inspectionCopied'&&o.copy==='40'&&o.generation>firstMarker.generation),'fresh actual first inspection Copy')
  await finishFresh(firstMarker,'inspection')
  await cmd('workbench.action.focusSecondEditorGroup');await until(canvasActive,'fit current Canvas before first Pick')
  await cmd('nuinuiCAD.fitDrawing')
  await paintChange(9)
  const pickSource='segment(base,right.edge.end)'
  await markSource(pickSource,'segment(base,'.length,'right.edge.end'.length)
  firstMarker=await freshMarker()
  write({step:'joint paint first Pick'})
  const pickedReady=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'&&o.generation>firstMarker.generation?o:undefined},'fresh actual first Pick ready')
  await finishFresh(firstMarker,'Pick')
  await until(canvasActive,'fresh first Pick Canvas active')
  click('joint paint first Pick target',pickedReady,20,40)
  await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.request===pickedReady.request&&o.status==='staged'},'fresh first Pick actual target')
  write({step:'joint paint first Pick confirm'})
  const expected=sourceText.replace(pickSource,'segment(base,target)')
  await until(()=>doc.getText()===expected,'fresh first Pick actual source commit')
  current=await renderedAfter(current.generation);sourceText=expected
  assert.deepEqual(current.geometry.find(g=>g.path.join('.')==='consumer').end,{x:20,y:40})
  assert.equal((await history()).find(o=>o.type==='referencePickVerified'&&o.generation===pickedReady.generation&&o.request===pickedReady.request)?.selectiveVerified,true)
  write({step:'joint paint first Pick complete PASS'})
  // Actual held fresh candidate: away->back selection under the same source
  // revision must retire invocation, even though final selection is equal.
  await paintChange(10)
  const away=await markSource('point(5,5)'),saved=away.selection
  const revealCount=(await history()).filter(o=>o.type==='revealApplied').length
  firstMarker=await freshMarker()
  await cmd('nuinuiCAD.testTsCanvasHold',true)
  write({step:'joint paint cancel away start'})
  await until(async()=>{const o=await observation();return o?.type==='candidate'&&o.generation>firstMarker.generation},'held fresh Source candidate before away')
  assert.equal((await cmd('nuinuiCAD.testTsCanvasCommandContext')).paintSourceIntentPending,true)
  const awayChanged=new Promise(resolve=>{const sub=vscode.window.onDidChangeTextEditorSelection(e=>{if(e.textEditor===away&&!e.selections[0]?.isEqual(saved)){sub.dispose();resolve()}})})
  away.selection=new vscode.Selection(doc.positionAt(0),doc.positionAt(0));await awayChanged
  await until(async()=>!(await cmd('nuinuiCAD.testTsCanvasCommandContext')).paintSourceIntentPending,'away event permanently retires intent')
  const backChanged=new Promise(resolve=>{const sub=vscode.window.onDidChangeTextEditorSelection(e=>{if(e.textEditor===away&&e.selections[0]?.isEqual(saved)){sub.dispose();resolve()}})})
  away.selection=saved;await backChanged
  await cmd('nuinuiCAD.testTsCanvasHold',false)
  await finishFresh(firstMarker,'away-back cancellation')
  assert.equal((await history()).filter(o=>o.type==='revealApplied').length,revealCount)
  assert.equal(doc.getText(),sourceText)
  // Actual Source Escape key while fresh candidate is held, not a stale
  // final equality check. Fresh preview can finish but must not enter Pick.
  await paintChange(11)
  await markSource('segment(base,target)','segment(base,'.length,'target'.length)
  const pickCountBefore=(await history()).filter(o=>o.type==='referencePickStatus'&&o.status==='ready').length
  firstMarker=await freshMarker()
  await cmd('nuinuiCAD.testTsCanvasHold',true)
  write({step:'joint paint cancel Escape start'})
  await until(async()=>{const o=await observation();return o?.type==='candidate'&&o.generation>firstMarker.generation},'held fresh Source candidate before Escape')
  assert.equal((await cmd('nuinuiCAD.testTsCanvasCommandContext')).paintSourceIntentPending,true)
  write({step:'joint paint cancel Escape key'})
  await until(async()=>!(await cmd('nuinuiCAD.testTsCanvasCommandContext')).paintSourceIntentPending,'actual Source Escape retires intent')
  await cmd('nuinuiCAD.testTsCanvasHold',false)
  await finishFresh(firstMarker,'Escape cancellation')
  assert.equal((await history()).filter(o=>o.type==='referencePickStatus'&&o.status==='ready').length,pickCountBefore)
  assert.equal(doc.getText(),sourceText)
  write({step:'joint paint queued away/back and Escape cannot replay PASS'})
  await paintChange(12)
  await markSource('segment(base,target)','segment(base,'.length,'target'.length)
  const staleReadyCount=(await history()).filter(o=>o.type==='referencePickStatus'&&o.status==='ready').length
  const queuedGeneration=current.generation
  await cmd('nuinuiCAD.testTsCanvasHold',true)
  write({step:'joint paint cancel changed doc start'})
  await until(async()=>{const o=await observation();return o?.type==='candidate'&&o.generation>queuedGeneration},'held fresh Source candidate before actual editor change')
  assert.equal((await cmd('nuinuiCAD.testTsCanvasCommandContext')).paintSourceIntentPending,true)
  sourceText=sourceText.replace('widthPx:12','widthPx:13');width=13
  await replace(doc,sourceText)
  await until(async()=>!(await cmd('nuinuiCAD.testTsCanvasCommandContext')).paintSourceIntentPending,'external editor revision retires queued Source')
  await cmd('nuinuiCAD.testTsCanvasHold',false)
  current=await until(async()=>{const h=await history();return h.filter(o=>o.type==='rendered'&&o.generation>queuedGeneration+1).at(-1)},'new author revision accepted instead of retired fresh candidate')
  assert.ok(!current.diagnostic,current.diagnostic)
  assert.equal((await history()).filter(o=>o.type==='referencePickStatus'&&o.status==='ready').length,staleReadyCount)
  assert.equal(doc.getText(),sourceText)
  write({step:'joint paint queued changed doc cannot replay PASS'})
  // Actual failed Worker transport (invalid Test-only script) at the exact
  // held fresh revision. Terminal failure must retire context even without
  // acceptedDisplay; the queued author action must never replay.
  if(!current.paintOnly)await paintChange(14)
  const failedGeneration=current.generation
  const failureReadyCount=(await history()).filter(o=>o.type==='referencePickStatus'&&o.status==='ready').length
  await markSource('segment(base,target)','segment(base,'.length,'target'.length)
  await cmd('nuinuiCAD.testTsCanvasPaintRefreshFailure','worker')
  await cmd('nuinuiCAD.testTsCanvasHold',true)
  write({step:'joint paint terminal Worker start'})
  await until(async()=>{const o=await observation();return o?.type==='candidate'&&o.generation>failedGeneration},'held actual failed refresh candidate')
  assert.equal((await cmd('nuinuiCAD.testTsCanvasCommandContext')).paintSourceIntentPending,true)
  await cmd('nuinuiCAD.testTsCanvasHold',false)
  current=await until(async()=>{const o=await observation();return o?.type==='rendered'&&o.generation>failedGeneration&&o.diagnostic?o:undefined},'actual failed Worker terminal report')
  await until(async()=>!(await cmd('nuinuiCAD.testTsCanvasCommandContext')).paintSourceIntentPending,'failed Worker retires pending context')
  assert.equal((await history()).filter(o=>o.type==='referencePickStatus'&&o.status==='ready').length,failureReadyCount)
  assert.equal(doc.getText(),sourceText)
  write({step:'joint paint failed Worker cannot replay PASS',diagnostic:current.diagnostic})
  const recoveryGeneration=current.generation
  sourceText=sourceText.replace('widthPx:'+width,'widthPx:15');width=15
  await replace(doc,sourceText)
  current=await renderedAfter(recoveryGeneration)
  assert.ok(!current.diagnostic,current.diagnostic);assert.equal(current.paintOnly,undefined)
  await paintChange(16)
  const compilerFailedGeneration=current.generation
  await markSource('segment(base,target)','segment(base,'.length,'target'.length)
  await cmd('nuinuiCAD.testTsCanvasPaintRefreshFailure','compiler')
  await cmd('nuinuiCAD.testTsCanvasHold',true)
  write({step:'joint paint terminal compiler start'})
  await until(async()=>{const o=await observation();return o?.type==='referenceDraftFailurePending'&&o.generation>compilerFailedGeneration},'held exact terminal compiler failure')
  assert.equal((await cmd('nuinuiCAD.testTsCanvasCommandContext')).paintSourceIntentPending,true)
  await cmd('nuinuiCAD.testTsCanvasHold',false)
  current=await until(async()=>{const o=await observation();return o?.type==='rendered'&&o.generation>compilerFailedGeneration&&o.diagnostic?o:undefined},'terminal compiler diagnostic report')
  assert.match(current.diagnostic,/Test-only paint Source compiler failure/)
  await until(async()=>!(await cmd('nuinuiCAD.testTsCanvasCommandContext')).paintSourceIntentPending,'failed compiler retires pending context')
  assert.equal((await history()).filter(o=>o.type==='referencePickStatus'&&o.status==='ready').length,failureReadyCount)
  assert.equal(doc.getText(),sourceText)
  write({step:'joint paint failed compiler cannot replay PASS'})
  await cmd('workbench.action.closeAllEditors');await cmd('nuinuiCAD.testTsSelectiveRead',false)
}
const testSelectiveRead=async()=>{
  if(process.env.NUI_TS_SELECTIVE_DRAFT==='1')return testPrivateDraft()
  if(process.env.NUI_TS_SELECTIVE_COPY==='1')return testSelectiveProposalCopy()
  if(process.env.NUI_TS_SELECTIVE_COMPLEX==='presentation')return testJointPresentation()
  if(['aggregateTransform','aggregateMirror'].includes(process.env.NUI_TS_SELECTIVE_COMPLEX))return testSelectiveAggregateMember()
  if(process.env.NUI_TS_SELECTIVE_COMPLEX==='splitCenter')return testSelectivePairCenter()
  const complex=process.env.NUI_TS_SELECTIVE_COMPLEX,joining=complex==='join',reversing=complex==='reverse',offsetting=complex==='offset',extracting=complex==='extract',trimming=complex==='extend',centering=complex==='center',splitting=complex==='split',edging=complex==='edge',cornering=complex==='corner',feature=process.env.NUI_TS_SELECTIVE_FEATURE==='1',station=process.env.NUI_TS_SELECTIVE_STATION,tangent=station==='tangent',derived=process.env.NUI_TS_SELECTIVE_DERIVED==='1',scalar=process.env.NUI_TS_SELECTIVE_SCALAR==='1',polyline=process.env.NUI_TS_SELECTIVE_POLYLINE==='1',bezier=process.env.NUI_TS_SELECTIVE_BEZIER==='1',arc=process.env.NUI_TS_SELECTIVE_ARC==='1',through=process.env.NUI_TS_SELECTIVE_THROUGH==='1'
  const endpointPolyline=process.env.NUI_TS_SELECTIVE_POLYLINE_ENDPOINT==='1'
  const transformed=complex==='transform'||complex==='mirrorMove',mirrored=complex==='mirrorMove'
  const call=transformed?(mirrored?'mirrorMove(initial,axis1,axis2)':'transform(initial,{from:base,to:dest})'):splitting?'split(initial,cut)':edging?"edge(initial,side,{endpoint1:'end',endpoint2:'start'})":cornering?"corner(initial,side,{endpoint1:'end',endpoint2:'start',radius:5})":joining?'join([initial,second])':reversing?'reverse(initial)':offsetting?'offsetLine([initial],5)':centering?"extendTrim(circle,'end',arcTarget)":trimming?"extendTrim(initial,'end',cut)":extracting?"extract(rail,'start',cut)":arc?'arc({center:base,radius:20,startAngle:0,endAngle:180})':through?'through(base,tip,knot,{startAngle:0,endAngle:180})':bezier?'bezier(base,tip,{startAngle:0,startLength:10,endAngle:0,endLength:10})':polyline?'polyline([base,tip])':'segment(base,tip)'
  const targetCall=centering?'between(line.center,tip,{ratio:.5})':feature?'intersection(line,crossLine,{index:0})':station?(tangent?'tangentOffset(line,stationBase,10,90)':'onLine(line,10)'):derived?'between(base,tip,{distance:10})':scalar?'distance(base,tip)':call
  const prefix=transformed?(mirrored?'mirrorMove(':'transform('):splitting?'split(initial,':edging?'edge(':cornering?'corner(':centering?'between(':joining?'join([initial,':reversing?'reverse(':offsetting?'offsetLine([':trimming?"extendTrim(initial,'end',":extracting?"extract(rail,'start',":feature?'intersection(line,':station?(tangent?'tangentOffset(':'onLine('):derived?'between(base,':scalar?'distance(base,':arc?'arc({center:':through?'through(base,tip,':bezier?'bezier(base,':polyline?'polyline([base,':'segment(base,',slot=transformed?'initial':splitting?'cut':edging||cornering?'initial':centering?'line.center':joining?'second':(reversing||offsetting)?'initial':(extracting||trimming)?'cut':feature?'crossLine':station?'line':arc?'base':through?'knot':'tip'
  const endpoint=row=>row.kind==='bezier'?row.segments.at(-1).end:row.kind==='arc'?row.center:row.end
  const expectedPoint=transformed?{x:20,y:mirrored?-40:0}:splitting?{x:19,y:0}:edging?{x:40,y:0}:offsetting?{x:20+5*Math.SQRT1_2,y:20+5*Math.SQRT1_2}:reversing?{x:40,y:0}:(extracting||trimming)?{x:19,y:0}:through?{x:20,y:25/3}:{x:20,y:20}
  const expectPoint=actual=>assert.ok(Math.abs(actual.x-expectedPoint.x)<1e-9&&Math.abs(actual.y-expectedPoint.y)<1e-9,JSON.stringify({actual,expectedPoint}))
  await cmd('nuinuiCAD.testTsSelectiveRead',true)
  const doc=await open('selective-read.ts'),original=doc.getText(),version=doc.version
  const editor=vscode.window.activeTextEditor
  const pos=doc.positionAt(original.indexOf('return {drawing:')+'return {drawing:'.length)
  editor.selection=new vscode.Selection(pos,pos)
  await cmd('nuinuiCAD.openCanvas')
  const first=await renderedAfter(0)
  assert.ok(!first.diagnostic,first.diagnostic)
  assert.deepEqual(first.paths.map(p=>p.join('.')).sort(),['alt','base','line','line.end','line.start','tip',...(transformed?['initial','initial.start','initial.end','alternative','alternative.start','alternative.end']:[]),...(arc||through||centering?['line.center']:[]),...(through?['knot']:[]),...(scalar||centering?['measured']:[]),...(derived?['measured','polarPoint','ray','ray.start','ray.end']:[]),...(station?['lower','alternative','alternative.start','alternative.end','measured',...(tangent?['stationBase']:[])]:[]),...(joining||reversing||offsetting?['far','second','second.start','second.end','alternative','alternative.start','alternative.end']:[]),...(extracting||trimming||splitting?['cut','alternative','upper']:[]),...(edging||cornering?['side','side.start','side.end','alternative','alternative.start','alternative.end','stale','stale.start','stale.end']:[]),...(feature?['lower','alternative','alternative.start','alternative.end','rightBottom','rightTop','crossLine','crossLine.start','crossLine.end','measured','curve','curve.start','curve.end','extreme','bulge','arc1','arc1.start','arc1.end','arc1.center','arc2','arc2.start','arc2.end','arc2.center','tangent','tangent.start','tangent.end']:[])].sort())
  assert.equal(first.selectiveNativeCalls,transformed?(mirrored?8:7):edging||cornering?(endpointPolyline?12:11):splitting?8:centering?7:joining||reversing||offsetting?8:trimming?(endpointPolyline?9:8):extracting?10:feature?18:station?(tangent?8:7):derived?7:scalar?6:through?5:4,'unused point must never be evaluated')
  await until(canvasActive,'selective Canvas active')
  const {viewport,size}=first
  const curve=first.geometry.find(g=>g.path.join('.')==='line')
  if(endpointPolyline){
    assert.equal(curve.kind,'polyline')
    assert.deepEqual(curve.segments.map(s=>s.end),[{x:10,y:0},{x:trimming?20:40,y:0}])
    assert.equal(curve.closed,false)
  }
  const theta=curve.kind==='arc'?(curve.presentationStartAngleDeg+curve.sweepAngleDeg*.37)*Math.PI/180:0
  const body=curve.kind==='arc'?{x:curve.center.x+curve.radius*Math.cos(theta),y:curve.center.y+curve.radius*Math.sin(theta)}:{x:extracting||trimming||splitting||edging||cornering||feature?10:station?30:20,y:transformed?-20:offsetting?-5:0}
  write({step:'selective native line',x:size.width/2+viewport.panX+body.x*viewport.zoom,y:size.height/2+viewport.panY-body.y*viewport.zoom})
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='line'},'selective real Canvas hit')
  write({step:'selective native copy'})
  const copied=await until(async()=>{const h=await cmd('nuinuiCAD.testTsCanvasHistory');return h.find(o=>o.type==='referenceCopyResult')},'selective reference Copy')
  assert.equal(copied.expression,'line')
  write({step:'selective native definition'})
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection)===call,'selective actual native F12 source selection')
  const focused=vscode.window.activeTextEditor
  const oldSelection=focused.selection
  const dx=arc?original.indexOf('radius:20')+'radius:'.length:original.indexOf('offset(base,40,0)')+'offset(base,'.length
  if(centering){const start=original.indexOf('ratio:.5')+'ratio:'.length;focused.selection=new vscode.Selection(doc.positionAt(start),doc.positionAt(start+2))}
  else if(feature){const start=original.indexOf('index:0')+'index:'.length;focused.selection=new vscode.Selection(doc.positionAt(start),doc.positionAt(start+1))}
  else if(station){const start=original.indexOf(targetCall)+targetCall.indexOf(',10')+1;focused.selection=new vscode.Selection(doc.positionAt(start),doc.positionAt(start+2))}
  else if(derived){const start=original.indexOf('distance:10')+'distance:'.length;focused.selection=new vscode.Selection(doc.positionAt(start),doc.positionAt(start+2))}
  else if(scalar){const start=original.indexOf(targetCall);focused.selection=new vscode.Selection(doc.positionAt(start),doc.positionAt(start+targetCall.length))}
  else if(!polyline&&!bezier&&!complex)focused.selection=new vscode.Selection(doc.positionAt(dx),doc.positionAt(dx+2))
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).reveal===true,'native selective inspection context')
  write({step:'selective native inspection'})
  const inspection=await until(async()=>{const h=await cmd('nuinuiCAD.testTsCanvasHistory');return h.find(o=>o.type==='inspectionCopied')},'selective actual calculation copy')
  assert.equal(inspection.copy,cornering?'35':splitting?'20':centering?'0.5':joining?'60':(extracting||trimming)?'20':feature?'0':station||derived?'10':arc?'20':'40')
  focused.selection=oldSelection
  write({step:'selective native reveal'})
  const revealed=await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths?.some(p=>p.join('.')==='line')?o:undefined},'selective actual reveal')
  assert.equal(doc.getText(),original);assert.equal(doc.version,version)
  write({step:'selective read navigation, stable Copy, native F12 and Reveal PASS',copied,revealed})
  const source=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const tip=original.indexOf(targetCall)+prefix.length
  source.selection=new vscode.Selection(doc.positionAt(tip),doc.positionAt(tip+slot.length))
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).pickSources.includes(doc.uri.toString()),'native Pick keybinding source')
  write({step:'selective native pick'})
  const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'selective complete Pick ready')
  await until(canvasActive,'selective complete Pick Canvas focus')
  const x=ready.size.width/2+ready.viewport.panX+(transformed||joining||reversing||offsetting||edging||cornering?30:(extracting||trimming||splitting)?19:20)*ready.viewport.zoom,y=ready.size.height/2+ready.viewport.panY-(transformed||joining||reversing||offsetting||edging||cornering?10:(extracting||trimming||splitting)?0:feature?15:station?10:through?30:20)*ready.viewport.zoom
  write({step:'selective native alt',x,y})
  await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.request===ready.request&&o.status==='staged'},'actual selection staged')
  assert.equal(doc.getText(),original)
  write({step:'selective native confirm'})
  const edited=original.replace(targetCall,targetCall.replace(slot,centering?'alt':station||feature||complex?'alternative':'alt'))
  await until(()=>doc.getText()===edited,'selective actual native write')
  assert.equal(doc.version,version+1)
  const second=await renderedAfter(first.generation)
  assert.ok(!second.diagnostic,second.diagnostic)
  if(centering){assert.deepEqual(second.geometry.find(g=>g.path.join('.')==='measured').point,{x:30,y:10});assert.deepEqual(second.geometry.find(g=>g.path.join('.')==='line'),first.geometry.find(g=>g.path.join('.')==='line'))}
  else if(feature){const point=second.geometry.find(g=>g.path.join('.')==='measured').point;assert.deepEqual(point,{x:20,y:0});assert.deepEqual(second.geometry.find(g=>g.path.join('.')==='line'),first.geometry.find(g=>g.path.join('.')==='line'))}
  else if(station){const point=second.geometry.find(g=>g.path.join('.')==='measured').point;assert.ok(Math.abs(point.x-(tangent?10:20))<1e-9&&Math.abs(point.y-(tangent?0:-10))<1e-9);assert.deepEqual(second.geometry.find(g=>g.path.join('.')==='line'),first.geometry.find(g=>g.path.join('.')==='line'))}
  else if(derived){const point=second.geometry.find(g=>g.path.join('.')==='measured').point;assert.ok(Math.abs(point.x-Math.SQRT1_2*10)<1e-9&&Math.abs(point.y-Math.SQRT1_2*10)<1e-9);assert.deepEqual(second.geometry.find(g=>g.path.join('.')==='line'),first.geometry.find(g=>g.path.join('.')==='line'))}
  else if(scalar){const point=second.geometry.find(g=>g.path.join('.')==='measured').point;assert.ok(Math.abs(point.x-Math.hypot(20,20))<1e-9&&point.y===10);assert.deepEqual(second.geometry.find(g=>g.path.join('.')==='line'),first.geometry.find(g=>g.path.join('.')==='line'))}
  else if(cornering){const line=second.geometry.find(g=>g.path.join('.')==='line');assert.deepEqual(line.start,{x:20,y:20});assert.notDeepEqual(line,first.geometry.find(g=>g.path.join('.')==='line'))}
  else{const line=second.geometry.find(g=>g.path.join('.')==='line');expectPoint(endpoint(line));if(transformed)assert.deepEqual(line.start,{x:40,y:-20});if(edging)assert.deepEqual(line.start,{x:20,y:20});if(reversing)assert.deepEqual(line.start,{x:20,y:20})}
  if(endpointPolyline){
    const row=second.geometry.find(g=>g.path.join('.')==='line')
    assert.equal(row.kind,'polyline')
    assert.equal(row.closed,false)
    if(trimming)assert.deepEqual(row.segments.map(s=>s.end),[{x:10,y:0},{x:19,y:0}])
    else assert.deepEqual(row.segments.map(s=>s.end),[{x:40,y:0}])
  }
  assert.equal(second.selectiveNativeCalls,transformed?(mirrored?8:7):edging||cornering?10:splitting?8:centering?7:offsetting?7:reversing?7:joining?8:trimming?(endpointPolyline?9:8):extracting?10:feature?18:station?(tangent?8:7):derived?7:scalar?6:through?5:4)
  const proof=(await cmd('nuinuiCAD.testTsCanvasHistory')).find(o=>o.type==='referencePickVerified'&&o.request===ready.request)
  assert.equal(proof?.selectiveVerified,true,'actual private two-session proof required')
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===original)
  await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===edited)
  write({step:'selective complete Pick, fresh actual publication and Undo/Redo PASS'})
  const reopened=vscode.window.activeTextEditor,editedSlot=centering?'alt':station||feature||complex?'alternative':'alt'
  reopened.selection=new vscode.Selection(doc.positionAt(tip),doc.positionAt(tip+editedSlot.length))
  await cmd('nuinuiCAD.openCanvas')
  const beforeStale=await renderedAfter(0)
  const sourceAgain=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  sourceAgain.selection=new vscode.Selection(doc.positionAt(tip),doc.positionAt(tip+editedSlot.length))
  await cmd('nuinuiCAD.testTsCanvasHoldPick',true)
  write({step:'selective stale pick'})
  const stale=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'selective stale Pick ready')
  await until(canvasActive,'selective stale Pick active')
  write({step:'selective stale tip',x:stale.size.width/2+stale.viewport.panX+(transformed?10:edging||cornering?20:joining||reversing||offsetting?50:(extracting||trimming||splitting)?20:feature?30:station?30:through?20:40)*stale.viewport.zoom,y:stale.size.height/2+stale.viewport.panY-(edging||cornering?5:(reversing||offsetting)?-5:feature?15:through?20:0)*stale.viewport.zoom})
  await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.request===stale.request&&o.status==='staged'},'selective stale staged')
  write({step:'selective stale confirm'})
  await until(async()=>{const o=await observation();return o?.type==='referencePickVerified'&&o.selectiveVerified===true},'actual private proof held')
  const external=edited.replace('point(70,80)','point(71,80)')
  await replace(doc,external)
  const fresh=await renderedAfter(beforeStale.generation)
  assert.ok(!fresh.diagnostic,fresh.diagnostic)
  const changedVersion=doc.version
  await cmd('nuinuiCAD.testTsCanvasHoldPick',false)
  assert.equal(doc.getText(),external);assert.equal(doc.version,changedVersion)
  if(centering)assert.deepEqual(fresh.geometry.find(g=>g.path.join('.')==='measured').point,{x:30,y:10})
  else if(feature)assert.deepEqual(fresh.geometry.find(g=>g.path.join('.')==='measured').point,{x:20,y:0})
  else if(station){const point=fresh.geometry.find(g=>g.path.join('.')==='measured').point;assert.ok(Math.abs(point.x-(tangent?10:20))<1e-9&&Math.abs(point.y-(tangent?0:-10))<1e-9)}
  else if(derived){const point=fresh.geometry.find(g=>g.path.join('.')==='measured').point;assert.ok(Math.abs(point.x-Math.SQRT1_2*10)<1e-9&&Math.abs(point.y-Math.SQRT1_2*10)<1e-9)}
  else if(scalar){const point=fresh.geometry.find(g=>g.path.join('.')==='measured').point;assert.ok(Math.abs(point.x-Math.hypot(20,20))<1e-9&&point.y===10)}
  else if(cornering){const line=fresh.geometry.find(g=>g.path.join('.')==='line');assert.deepEqual(line.start,{x:20,y:20})}
  else{const line=fresh.geometry.find(g=>g.path.join('.')==='line');expectPoint(endpoint(line));if(transformed)assert.deepEqual(line.start,{x:40,y:-20});if(edging)assert.deepEqual(line.start,{x:20,y:20});if(reversing)assert.deepEqual(line.start,{x:20,y:20})}
  assert.equal(fresh.selectiveNativeCalls,transformed?(mirrored?8:7):edging||cornering?10:splitting?8:centering?7:offsetting?7:reversing?7:joining?8:trimming?(endpointPolyline?9:8):extracting?10:feature?18:station?(tangent?8:7):derived?7:scalar?6:through?5:4)
  write({step:'selective authority invalidated by external edit, held proof cannot write PASS'})
  await cmd('workbench.action.closeAllEditors')
  await cmd('nuinuiCAD.testTsSelectiveRead',false)
}
const testPaintMotionContinuity=async()=>{
  await cmd('nuinuiCAD.testTsSelectiveRead',true)
  const doc=await open('selective-motion.ts')
  await cmd('nuinuiCAD.openCanvas')
  let view=await renderedAfter(0), width=5
  await until(canvasActive,'actual continuity Canvas active')
  const history=()=>cmd('nuinuiCAD.testTsCanvasHistory')
  const traffic=async()=>{const h=await history();return {workers:h.filter(o=>o.type==='previewArtifactObserved'&&o.phase==='workerStart').length,renders:h.filter(o=>o.type==='rendered').length}}
  const paint=async(next)=>{
    const before=await traffic(),text=doc.getText().replace('widthPx:'+width,'widthPx:'+next)
    width=next;await replace(doc,text);view=await renderedAfter(view.generation)
    assert.equal(view.paintOnly,true);assert.equal(view.selectiveNativeDispatches,0);assert.equal(view.selectiveParts,0);assert.equal((await traffic()).workers,before.workers)
    return text
  }
  const point=()=>view.geometry.find(g=>g.path.join('.')==='base').point
  const heldMarker=async(name)=>until(()=>fs.existsSync(path.join(root,'continuity-'+name)),'actual pointer barrier '+name)
  const attempt=async(name,mode)=>{
    const text=await paint(width+1),version=doc.version,prior=view.generation,origin=point(),before=await traffic(),start=(await history()).length
    if(mode!=='natural')await cmd('nuinuiCAD.testTsCanvasHold',true)
    write({step:'continuity '+name+' start',x:view.size.width/2+view.viewport.panX+origin.x*view.viewport.zoom,y:view.size.height/2+view.viewport.panY-origin.y*view.viewport.zoom})
    const input=await until(()=>{const file=path.join(root,'continuity-'+name+'-input');if(fs.existsSync(file))return JSON.parse(fs.readFileSync(file,'utf8'))},'timestamp of actual first pointer motion')
    if(mode==='natural'){
      view=await renderedAfter(prior)
      const qualified=await until(async()=>(await history()).slice(start).find(o=>o.type==='paintMotionQualified'),'actual natural first gesture qualification')
      const ms=Date.now()-input.sent
      assert.equal(view.paintOnly,undefined);assert.equal(view.selectiveNativeDispatches,13);assert.equal(view.selectiveParts,1)
      assert.equal((await traffic()).workers,before.workers+1);assert.equal(doc.getText(),text);assert.equal(doc.version,version)
      write({step:'continuity '+name+' qualified',pointerId:qualified.pointerId,ms})
      await heldMarker(name+'-released')
      assert.equal(doc.getText(),text);assert.equal(doc.version,version)
      assert.ok(!(await history()).slice(start).some(o=>o.type==='numericDragPrepared'||o.type==='numericDragCommit'))
      write({step:'continuity '+name+' PASS'})
      return
    }
    const held=await until(async()=>{const o=await observation();return o?.type==='candidate'&&o.generation>prior?o:undefined},'actual held fresh observation '+name)
    const traces=(await history()).slice(start).filter(o=>o.type==='paintMotionTrace')
    for(const stage of ['invalidate:true','preview:true'])assert.ok(traces.some(o=>o.stage===stage&&o.capture&&o.focused&&o.scope),'same actual held capture through '+stage)
    write({step:'continuity '+name+' proof traces',history:traces})
    assert.equal((await cmd('nuinuiCAD.testTsCanvasCommandContext')).paintSourceIntentPending,true)
    write({step:'continuity '+name+' held',ms:Date.now()-input.sent})
    await heldMarker(name+'-pending')
    if(mode==='away'){
      await cmd('workbench.action.focusFirstEditorGroup')
      await until(()=>vscode.window.activeTextEditor?.document===doc,'actual native Source focus away')
      await cmd('workbench.action.focusSecondEditorGroup')
      await until(canvasActive,'actual native Canvas focus back')
      write({step:'continuity away returned'})
      await heldMarker('away-released')
    }
    if(mode==='revision'){
      await replace(doc,text.replace('widthPx:'+width,'widthPx:'+(width+100)))
      await replace(doc,text)
      assert.equal(doc.getText(),text);assert.equal(doc.version,version+2)
      write({step:'continuity revision returned'})
      await heldMarker('revision-released')
    }
    if(mode==='release'||mode==='escape'||mode==='away'||mode==='viewport'||mode==='revision'){
      await until(async()=>!(await cmd('nuinuiCAD.testTsCanvasCommandContext')).paintSourceIntentPending,'causal pointer retirement before qualification')
      await cmd('nuinuiCAD.testTsCanvasHold',false)
      view=await renderedAfter(prior)
      if(mode!=='revision'){assert.equal(view.generation,held.generation);assert.equal(view.paintOnly,undefined)}else assert.ok(view.generation>held.generation)
      assert.equal(doc.getText(),text);assert.equal(doc.version,version+(mode==='revision'?2:0))
      assert.ok(!(await history()).slice(start).some(o=>o.type==='numericDragPrepared'||o.type==='paintMotionQualified'))
      if(mode!=='revision')assert.equal((await traffic()).workers,before.workers+1)
      write({step:'continuity '+name+' PASS'})
      return
    }
    await cmd('nuinuiCAD.testTsCanvasHold',false)
    view=await renderedAfter(prior)
    const qualified=await until(async()=>(await history()).slice(start).find(o=>o.type==='paintMotionQualified'),'actual same held capture qualified')
    assert.equal(view.paintOnly,undefined);assert.equal(view.selectiveNativeDispatches,13);assert.equal(view.selectiveParts,1)
    assert.equal((await traffic()).workers,before.workers+1);assert.equal(doc.getText(),text);assert.equal(doc.version,version)
    write({step:'continuity '+name+' qualified',pointerId:qualified.pointerId,ms:Date.now()-input.sent})
    if(mode==='noop'){
      await heldMarker(name+'-released')
      assert.equal(doc.getText(),text);assert.equal(doc.version,version)
      assert.ok(!(await history()).slice(start).some(o=>o.type==='numericDragPrepared'||o.type==='numericDragCommit'))
      write({step:'continuity '+name+' PASS'})
      return
    }
    const frame=await until(async()=>(await history()).slice(start).find(o=>o.type==='numericDragFrame'&&o.geometry?.some(g=>g.path.join('.')==='base'&&Math.abs(g.point.y-origin.y-16/view.viewport.zoom)<.12)),'only post-qualification actual motion displacement')
    const actual=frame.geometry.find(g=>g.path.join('.')==='base').point
    assert.ok(Math.abs(actual.x-origin.x-12/view.viewport.zoom)<.12);assert.equal(frame.selectiveNativeCalls,13)
    assert.equal(doc.getText(),text);assert.equal(doc.version,version)
    write({step:'continuity '+name+' live'})
    await until(()=>doc.version===version+1&&doc.getText()!==text,'one native edit from actual held pointer')
    write({step:'continuity positive native edit',version:doc.version,history:(await history()).slice(start).filter(o=>o.type==='numericDragCommit'||o.type==='numericDragVerified').map(o=>({type:o.type,selectiveVerified:o.selectiveVerified,selectiveValues:o.selectiveValues}))})
    const committed=await renderedAfter(view.generation)
    write({step:'continuity positive accepted',generation:committed.generation})
    assert.equal(committed.paintOnly,undefined)
    const base=committed.geometry.find(g=>g.path.join('.')==='base').point
    assert.ok(Math.abs(base.x-actual.x)<.12&&Math.abs(base.y-actual.y)<.12)
    await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===text)
    write({step:'continuity positive native Undo'})
    await cmd('nuinuiCAD.openCanvas');view=await renderedAfter(0)
    write({step:'continuity positive after Undo accepted',generation:view.generation})
    assert.deepEqual(view.geometry.find(g=>g.path.join('.')==='base').point,origin)
    await cmd('workbench.action.focusSecondEditorGroup');await until(canvasActive,'actual Canvas restored after Undo')
    write({step:'continuity '+name+' PASS'})
  }
  const hiddenSource=await paint(width+1),hiddenVersion=doc.version,hiddenTraffic=await traffic()
  const hiddenPoint=view.geometry.find(g=>g.path.join('.')==='hidden').point
  write({step:'continuity hidden start',x:view.size.width/2+view.viewport.panX+hiddenPoint.x*view.viewport.zoom,y:view.size.height/2+view.viewport.panY-hiddenPoint.y*view.viewport.zoom})
  await heldMarker('hidden-done')
  assert.deepEqual(await traffic(),hiddenTraffic);assert.equal(doc.getText(),hiddenSource);assert.equal(doc.version,hiddenVersion)
  write({step:'continuity hidden PASS'})
  await attempt('release','release')
  await attempt('escape','escape')
  await attempt('viewport','viewport')
  await attempt('away','away')
  await attempt('revision','revision')
  await attempt('natural','natural')
  await attempt('noop','noop')
  await attempt('positive','positive')
  // First certified Source Step after a literal paint revision, not stock
  // ordinary numeric Source Step (which retains its separate native route).
  const text=await paint(width+1),prior=view.generation,version=doc.version
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const offset=doc.getText().indexOf('dx:20')+3;assert.ok(offset>2)
  editor.selection=new vscode.Selection(doc.positionAt(offset),doc.positionAt(offset+2))
  const start=(await history()).length
  await cmd('nuinuiCAD.testTsCanvasHold',true)
  await cmd('nuinuiCAD.testTsCanvasCertifiedStep',1)
  await until(async()=>{const o=await observation();return o?.type==='candidate'&&o.generation>prior},'first Step held current fresh observation')
  await cmd('nuinuiCAD.testTsCanvasCertifiedStep',1)
  assert.equal((await cmd('nuinuiCAD.testTsCanvasCommandContext')).paintSourceIntentPending,true)
  assert.equal(doc.getText(),text);assert.equal(doc.version,version)
  await cmd('nuinuiCAD.testTsCanvasHold',false)
  await until(()=>doc.getText()===text.replace('dx:20','dx:21'),'one fresh current certified Source Step')
  assert.equal(doc.version,version+1)
  view=await until(async()=>{const h=await history();return h.filter(o=>o.type==='rendered'&&o.generation>prior).at(-1)},'actual source Step accepted geometry')
  assert.ok((await history()).slice(start).some(o=>o.type==='numericDragVerified'&&o.selectiveVerified===true))
  write({step:'continuity first certified Step actual native edit PASS',version:doc.version})
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===text)
  await cmd('nuinuiCAD.openCanvas');view=await renderedAfter(0)
  await cmd('workbench.action.focusSecondEditorGroup');await until(canvasActive,'actual Canvas active before paint Layer request')
  await paint(width+1)
  write({step:'continuity layer definition'})
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection).includes("layer('cut')"),'fresh exact Layer definition source')
  await cmd('workbench.action.focusSecondEditorGroup');await until(canvasActive,'actual Canvas active after Layer definition')
  view=await until(async()=>{const h=await history();return h.filter(o=>o.type==='rendered').at(-1)},'current fresh accepted Layer')
  await paint(width+1)
  write({step:'continuity layer assignment'})
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection).startsWith('inLayer(line,cut)'),'fresh exact individual Layer assignment source')
  write({step:'continuity first certified Step and Layer group/row navigation PASS'})
  await cmd('workbench.action.focusSecondEditorGroup');await until(canvasActive,'actual Canvas focus restored for public value Step')
  view=await until(async()=>{const h=await history();return h.filter(o=>o.type==='rendered').at(-1)},'current Layer observation')
  const publicText=await paint(width+1),publicVersion=doc.version
  const source=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const at=doc.getText().indexOf('dx:20')+3
  source.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at+2))
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).nativeStep===true,'actual native ordinary value Step context')
  const beforeNative=(await cmd('nuinuiCAD.testTsCanvasCommandContext')).numericStepCounts.native
  const startNative=(await history()).length
  await cmd('nuinuiCAD.stepSourceValueForward')
  await until(()=>doc.getText()===publicText.replace('dx:20','dx:21'),'ordinary public native value Step')
  assert.equal(doc.version,publicVersion+1)
  assert.equal((await cmd('nuinuiCAD.testTsCanvasCommandContext')).numericStepCounts.native,beforeNative+1)
  assert.ok(!(await history()).slice(startNative).some(o=>o.type==='numericDragPrepared'))
  write({step:'continuity public native Step remains ordinary PASS'})
  await cmd('workbench.action.closeAllEditors')
  await cmd('nuinuiCAD.testTsSelectiveRead',false)
}
const testSelectiveMotion=async()=>{
  if(process.env.NUI_TS_MOTION_PAINT==='1'){await testPaintMotionContinuity();return}
  const switchTheme=process.env.NUI_TS_MOTION_SWITCH_THEME==='1',vector=process.env.NUI_TS_MOTION_VECTOR==='1',grid=vector&&process.env.NUI_TS_MOTION_VECTOR_GRID==='1'
  const mixed=process.env.NUI_TS_MOTION_MIXED==='1',styled=process.env.NUI_TS_MOTION_STYLED==='1',expectedCalls=(mixed?12:3)+(styled?1:0)
  const initialTheme=vscode.workspace.getConfiguration('workbench').get('colorTheme')
  if(switchTheme){assert.equal(vscode.window.activeColorTheme.kind,vscode.ColorThemeKind.Dark);assert.equal(typeof initialTheme,'string');write({step:'selective initial native theme',name:initialTheme})}
  const checkMixed=rows=>{
    if(!mixed)return
    const get=name=>rows.find(g=>g.path.join('.')===name)
    const base=get('base').point,tip=get('tip').point,p=get('p').point,mid=get('mid').point
    const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7)
    near(p.x,base.x);near(p.y,base.y+8)
    near(mid.x,(p.x+tip.x)/2);near(mid.y,(p.y+tip.y)/2)
    assert.equal(get('outline').kind,'polyline')
    assert.equal(get('circle').kind,'arc')
    assert.equal(get('passed').kind,'arc')
    assert.equal(get('curved').kind,'bezier')
  }
  await cmd('nuinuiCAD.testTsSelectiveRead',true)
  const doc=await open('selective-motion.ts'),original=doc.getText(),version=doc.version
  await cmd('nuinuiCAD.openCanvas')
  let view=await renderedAfter(0)
  if(grid)assert.ok(view.grid.snapEnabled&&view.grid.spacingMm===.125)
  assert.equal(view.selectiveNativeCalls,expectedCalls);assert.equal(view.selectiveParts,1);checkMixed(view.geometry)
  assert.ok(!view.diagnostic)
  await until(canvasActive,'selective motion actual Canvas active')
  if(styled){
    await cmd('nuinuiCAD.toggleCanvasDraggableTargets')
    const traffic=async()=>{const h=await cmd('nuinuiCAD.testTsCanvasHistory');return {renders:h.filter(o=>o.type==='rendered').length,workers:h.filter(o=>o.type==='previewArtifactObserved'&&o.phase==='workerStart').length,drags:h.filter(o=>o.type==='numericDragPrepared').length}}
    const before=await traffic(),base=view.geometry.find(g=>g.path.join('.')==='base').point
    write({step:'styled motion hide point layer',x:view.size.width/2+view.viewport.panX+base.x*view.viewport.zoom,y:view.size.height/2+view.viewport.panY-base.y*view.viewport.zoom})
    await until(()=>fs.existsSync(path.join(root,'styled-motion-hidden')),'actual hidden point layer pointer attempt')
    assert.deepEqual(await traffic(),before);assert.equal(doc.getText(),original);assert.equal(doc.version,version)
    if(vector){
      const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
      const at=doc.getText().indexOf('x:10}')+2;assert.ok(at>1)
      editor.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at+2))
      await until(async()=>vscode.window.activeTextEditor===editor&&(await cmd('nuinuiCAD.testTsCanvasCommandContext')).step,'actual hidden Layer direct literal Source Step ready')
      const start=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
      await cmd('nuinuiCAD.testTsCanvasCertifiedStep',1)
      await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(start).some(o=>o.type==='numericStepStatus'&&o.state==='unavailable'),'actual hidden Layer Step explicitly refuses without writing')
      assert.ok(!(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(start).some(o=>o.type==='numericDragPrepared'))
      assert.equal(doc.getText(),original);assert.equal(doc.version,version)
      assert.deepEqual(await traffic(),before)
      write({step:'styled motion hidden Layer Source Step refused PASS'})
      // A DOM focus alone does not return VS Code native editor-group
      // ownership after Source Step. Acquire and prove actual Canvas focus.
      await cmd('workbench.action.focusSecondEditorGroup')
      await until(canvasActive,'native Canvas ownership restored after hidden Source Step')
    }
    write({step:'styled motion hidden refused'})
    const witness=await until(()=>{const file=path.join(root,'styled-motion-shown');if(fs.existsSync(file))return JSON.parse(fs.readFileSync(file,'utf8'))},'actual point Layer restored')
    // Layer restore publishes the current interaction viewport. A hidden
    // target pointer may pan, so wait for the actual visible ring center to
    // agree with that publication, not an earlier observation at same generation.
    const interaction=await until(async()=>{
      const o=await observation()
      if(o?.type!=='interaction'||o.generation!==view.generation)return
      const x=o.size.width/2+o.viewport.panX+base.x*o.viewport.zoom,y=o.size.height/2+o.viewport.panY-base.y*o.viewport.zoom
      return Math.abs(x-witness.x)<1&&Math.abs(y-witness.y)<1?o:undefined
    },'actual restored ring and current native viewport agree')
    view={...view,viewport:interaction.viewport,size:interaction.size}
    write({step:'styled motion restored actual viewport',viewport:view.viewport,ring:witness})
    assert.deepEqual(await traffic(),before)
    write({step:'styled motion view-only zero Worker/native and hidden pointer refused PASS',traffic:before})
  }
  if(!styled)await cmd('nuinuiCAD.toggleCanvasDraggableTargets')
  write({step:'selective motion rings'})
  await until(()=>fs.existsSync(path.join(root,'selective-motion-rings')),'actual ring reflects only single literal targets')
  await cmd('nuinuiCAD.toggleCanvasDraggableTargets')
  const run=async(name,target,before,expectedVersion,cancel,stale=false,noop=false)=>{
    if(stale)await cmd('nuinuiCAD.testTsCanvasHoldPick',true)
    const rejectNative=target==='tip'&&!cancel&&!stale&&process.env.NUI_TS_MOTION_REJECT_NATIVE==='1'
    const holdNative=target==='tip'&&!cancel&&!stale&&(rejectNative||process.env.NUI_TS_MOTION_HOLD_NATIVE==='1')
    if(holdNative)await cmd('nuinuiCAD.testTsCanvasHoldNativeResult',true)
    const origin=view.geometry.find(g=>g.path.join('.')===target).point
    const history=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
    const previousPublications=(await cmd('nuinuiCAD.testTsCanvasCommandContext')).commandEvents.filter(e=>e==='private-drag:verified-publication').length
    write({step:name,x:view.size.width/2+view.viewport.panX+origin.x*view.viewport.zoom,y:view.size.height/2+view.viewport.panY-origin.y*view.viewport.zoom})
    const frame=await until(async()=>{const h=(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history);return h.find(o=>o.type==='numericDragFrame'&&o.geometry?.some(g=>g.path.join('.')===target&&g.point.y>origin.y))},name+' actual retained frame')
    assert.equal(frame.selectiveNativeCalls,expectedCalls);checkMixed(frame.geometry)
    const start=JSON.parse(fs.readFileSync(path.join(root,name.replaceAll(' ','-')+'-start'),'utf8')).sent
    write({step:name+' first actual drawn motion after pointer down',ms:frame.observedAt-start})
    const free=vector&&target==='base'
    const snapped=v=>grid?Math.sign(v)*Math.floor(Math.abs(v)/.125+.5)*.125:v
    const expectedX=free?snapped(origin.x+12/view.viewport.zoom):origin.x
    const expectedY=dy=>snapped(origin.y+dy/view.viewport.zoom)
    if(free)assert.ok(frame.geometry.find(g=>g.path.join('.')===target).point.x>origin.x,'both free axes must move')
    else assert.equal(frame.geometry.find(g=>g.path.join('.')===target).point.x,origin.x,'fixed/Shift constrained X must not move')
    assert.equal(doc.getText(),before);assert.equal(doc.version,expectedVersion)
    const line=styled?frame.geometry.find(g=>g.path.join('.')==='line'):undefined
    const paintPoint=line?{x:view.size.width/2+view.viewport.panX+(line.start.x+line.end.x)/2*view.viewport.zoom,y:view.size.height/2+view.viewport.panY-(line.start.y+line.end.y)/2*view.viewport.zoom}:undefined
    write({step:name+' live',...(paintPoint?{paintPoint}:{})})
    if(styled)await until(()=>fs.existsSync(path.join(root,'styled-motion-'+name.replaceAll(' ','-')+'-red')),'actual transient styled path red pixels')
    if(noop){
      await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history).find(o=>o.type==='numericDragFrame'&&o.observedAt>frame.observedAt&&o.geometry?.some(g=>g.path.join('.')===target&&Math.abs(g.point.x-origin.x)<1e-8&&Math.abs(g.point.y-origin.y)<1e-8)),'actual both operands return to exact starting geometry')
      write({step:name+' returned'})
      const commit=await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history).find(o=>o.type==='numericDragCommit'),'no-op completion proposed')
      assert.equal(commit.selectiveValues.length,2)
      await until(async()=>!(await cmd('nuinuiCAD.testTsCanvasCommandContext')).nativeEditPending,'no-op releases gesture state')
      assert.equal(doc.getText(),before);assert.equal(doc.version,expectedVersion)
      assert.ok(!(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history).some(o=>o.type==='numericDragVerified'),'no-op has no native proof/edit')
      return
    }
    if(vector&&name==='selective offset commit'){
      const released=await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history).find(o=>o.type==='numericDragFrame'&&o.geometry?.some(g=>g.path.join('.')===target&&Math.abs(g.point.x-snapped(origin.x+6/view.viewport.zoom))<.01&&Math.abs(g.point.y-expectedY(20))<.01)),'actual Shift release restores both writable axes')
      assert.equal(doc.version,expectedVersion);write({step:name+' Shift released'})
      await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history).find(o=>o.type==='numericDragFrame'&&o.observedAt>released.observedAt&&o.geometry?.some(g=>g.path.join('.')===target&&Math.abs(g.point.x-origin.x)<.01&&Math.abs(g.point.y-expectedY(20))<.01)),'actual Shift press restores vertical constraint')
      assert.equal(doc.version,expectedVersion);write({step:name+' Shift restored'})
    }
    const cancelled=async()=>{
      await until(async()=>{const h=(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history);return h.find(o=>o.type==='numericDragCancelled')},'actual Escape cancellation')
      assert.equal(doc.getText(),before);assert.equal(doc.version,expectedVersion)
    }
    if(cancel&&!switchTheme){await cancelled();return}
    if(stale){
      await until(async()=>{const h=(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history);return h.find(o=>o.type==='numericDragVerified'&&o.selectiveVerified===true)},'actual fresh selective drag proof held')
      const external=before.replace('const unused=Body({})','const unused2=Body({})')
      await replace(doc,external)
      view=await renderedAfter(view.generation)
      assert.ok(!view.diagnostic)
      const externalVersion=doc.version
      await cmd('nuinuiCAD.testTsCanvasHoldPick',false)
      assert.equal(doc.getText(),external);assert.equal(doc.version,externalVersion)
      assert.deepEqual(view.geometry.find(g=>g.path.join('.')===target).point,origin)
      return
    }
    const samples=[]
    for(const dy of [24,28,32,36]){
      const file=path.join(root,name.replaceAll(' ','-')+'-sample-'+dy)
      await until(()=>fs.existsSync(file),'actual native mouse input sample '+dy)
      const {sent}=JSON.parse(fs.readFileSync(file,'utf8'))
      const frame=await until(async()=>{
        const h=(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history)
        return h.find(o=>o.type==='numericDragFrame'&&o.observedAt>=sent&&o.geometry?.some(g=>g.path.join('.')===target&&Math.abs(g.point.y-expectedY(dy))<.01&&Math.abs(g.point.x-expectedX)<.01))
      },'actual exact frame sample '+dy)
      assert.equal(frame.selectiveNativeCalls,expectedCalls);checkMixed(frame.geometry)
      assert.equal(doc.getText(),before);assert.equal(doc.version,expectedVersion)
      samples.push(frame.observedAt-sent)
      const timing=frame.selectiveTiming
      assert.ok(timing&&timing.inputAt>=sent&&timing.startedAt>=timing.inputAt&&timing.completedAt>=timing.startedAt)
      const worker=timing.worker
      assert.ok(worker,'actual trusted isolation timestamps available')
      write({step:name+' sample '+dy,ms:frame.observedAt-sent,dispatchMs:timing.inputAt-sent,queueMs:timing.startedAt-timing.inputAt,runtimeMs:timing.completedAt-timing.startedAt,paintAndMessageMs:frame.observedAt-timing.completedAt,
        requestSetupMs:worker.sentAt-timing.startedAt,inboundMs:worker.workerStartedAt-worker.sentAt,nativeAndReceiptMs:worker.workerCompletedAt-worker.workerStartedAt,outboundMs:worker.receivedAt-worker.workerCompletedAt,admissionMs:timing.completedAt-worker.receivedAt,inputToCanvasMs:frame.canvasPaintedAt-sent,canvasPaintMs:frame.canvasPaintedAt-timing.completedAt,hostDeliveryMs:frame.observedAt-frame.canvasPaintedAt,visibility:frame.visibility,focused:frame.focused,paintPhases:frame.paintPhases})
    }
    write({step:'selective motion actual Host warm pointer to rendered observation samples',ms:samples,omittedNative:1024,theme:vscode.window.activeColorTheme.kind})
    if(cancel){await cancelled();return}
    await until(()=>doc.getText()!==before,'one exact committed Source edit')
    assert.equal(doc.version,expectedVersion+1)
    const release=JSON.parse(fs.readFileSync(path.join(root,name.replaceAll(' ','-')+'-release'),'utf8')).sent
    const sourceMs=Date.now()-release
    if(holdNative){
      const held=await until(async()=>{const c=await cmd('nuinuiCAD.testTsCanvasCommandContext');return c.heldResult?.result&&c.commandEvents.includes('private-drag:awaiting-native-result')?c:undefined},'actual private candidate awaits held native success')
      assert.equal(held.heldResult.after,doc.version)
      assert.ok(!(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history).some(o=>o.type==='rendered'&&o.generation>view.generation),'candidate must not publish before native success')
      await cmd('nuinuiCAD.testTsCanvasHoldNativeResult',false,rejectNative)
    }
    const accepted=await renderedAfter(view.generation)
    write({step:name+' final native source and accepted frame observation',sourceMs,canvasMs:Date.now()-release,held:holdNative})
    const context=await cmd('nuinuiCAD.testTsCanvasCommandContext')
    const finalHistory=(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history)
    const work=finalHistory.some(o=>o.type==='previewArtifactObserved'&&o.generation===accepted.generation&&o.phase==='workerStart')
    assert.equal(work,rejectNative,rejectNative?'native rejection must rebuild actual source':'no second ordinary preview Worker after verified private edit')
    assert.equal(context.commandEvents.filter(e=>e==='private-drag:verified-publication').length,previousPublications+(rejectNative?0:1),'actual private candidate acceptance only after native success')
    assert.equal(accepted.selectiveNativeCalls,expectedCalls);checkMixed(accepted.geometry);assert.ok(!accepted.diagnostic)
    const position=accepted.geometry.find(g=>g.path.join('.')===target).point
    assert.ok(Math.abs(position.y-expectedY(36))<0.11)
    assert.ok(Math.abs(position.x-expectedX)<0.11)
    const h=(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history)
    const committed=h.find(o=>o.type==='numericDragCommit')
    assert.equal(typeof committed?.selectiveValues?.[0],'number')
    assert.equal(committed.selectiveValues.length,vector?2:1)
    if(vector&&target==='tip')assert.equal(committed.selectiveValues[0],20,'Shift locks the authored X offset')
    const expected=vector?(target==='base'?before.replace('point({y:10,x:10})',`point({y:${committed.selectiveValues[1]},x:${committed.selectiveValues[0]}})`):before.replace('offset({from:base,dy:0,dx:20})',`offset({from:base,dy:${committed.selectiveValues[1]},dx:20})`)):
      target==='base'?before.replace('point(5+5,10)',`point(5+5,${committed.selectiveValues[0]})`):before.replace('offset({from:base,dx:10+10,dy:0})',`offset({from:base,dx:10+10,dy:${committed.selectiveValues[0]}})`)
    assert.equal(doc.getText(),expected)
    const proof=h.find(o=>o.type==='numericDragVerified')
    assert.equal(proof?.selectiveVerified,true)
    view=accepted
  }
  const theme=async(name,kind)=>{
    if(!switchTheme)return
    await vscode.workspace.getConfiguration('workbench').update('colorTheme',name,vscode.ConfigurationTarget.Global)
    await until(()=>vscode.window.activeColorTheme.kind===kind,'actual native theme '+name)
    write({step:'selective same-window '+name})
    await until(()=>fs.existsSync(path.join(root,'selective-theme-'+kind)),'actual canvas palette changed '+name)
  }
  await run('selective motion commit','base',original,version,false)
  const pointEdited=doc.getText()
  await theme('Default Light+',vscode.ColorThemeKind.Light)
  await run('selective offset commit','tip',pointEdited,doc.version,false)
  const edited=doc.getText()
  await theme(initialTheme,vscode.ColorThemeKind.Dark)
  if(vector)await run('selective vector no-op','base',edited,doc.version,false,false,true)
  await run('selective motion cancel','tip',edited,doc.version,true)
  await run('selective motion stale','tip',edited,doc.version,false,true)
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===edited)
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===pointEdited)
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===original)
  await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===pointEdited)
  await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===edited)
  write({step:vector?'actual two-axis point, Shift-constrained offset, exact vector edits, Escape, stale proof and native Undo/Redo PASS':'actual point and named offset single-axis selective native drag, Escape, held stale proof, exact edits and Undo/Redo PASS'})
  if(vector&&process.env.NUI_TS_MOTION_PRIVATE_STEP==='1'){
    await cmd('nuinuiCAD.openCanvas');view=await renderedAfter(0)
    const select=async(role)=>{
      const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
      const match=new RegExp(role+':(-?\\d+(?:\\.\\d+)?)').exec(doc.getText());assert.ok(match)
      const at=match.index+role.length+1
      editor.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at+match[1].length))
      await until(async()=>vscode.window.activeTextEditor===editor&&editor.document.offsetAt(editor.selection.start)===at&&(await cmd('nuinuiCAD.testTsCanvasCommandContext')).step,'actual current Source direct literal selected')
      return editor
    }
    const step=()=>cmd('nuinuiCAD.testTsCanvasCertifiedStep',1)
    const changed=(value)=>edited.replace('dx:20','dx:'+value)
    await select('dx')
    let beforeVersion=doc.version
    const history=(await cmd('nuinuiCAD.testTsCanvasHistory')).length,start=Date.now()
    for(let i=0;i<12;i++){await step();await new Promise(r=>setTimeout(r,40))}
    const issuedMs=Date.now()-start
    await until(()=>doc.getText()===changed(32),'12 direct private Step keys all applied to one literal')
    assert.equal(doc.version,beforeVersion+1)
    view=await renderedAfter(view.generation)
    const frames=(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history)
    assert.equal(frames.filter(o=>o.type==='numericDragPrepared').length,1)
    assert.equal(frames.filter(o=>o.type==='numericDragVerified'&&o.selectiveVerified===true).length,1)
    assert.deepEqual(frames.find(o=>o.type==='numericDragCommit')?.selectiveValues,[32])
    assert.equal(view.selectiveNativeCalls,expectedCalls);checkMixed(view.geometry)
    write({step:'actual selective direct 12-key Step burst',issuedMs,elapsedMs:Date.now()-start,frames:frames.filter(o=>o.type==='numericDragFrame').length})
    await cmd('nuinuiCAD.openCanvas');await until(canvasActive,'native result barrier owner is the visible Canvas')
    await cmd('nuinuiCAD.testTsCanvasHoldNativeResult',true)
    await select('dx');beforeVersion=doc.version
    await step()
    await until(()=>doc.getText()===changed(33),'native Step changed exact source, result held')
    await until(async()=>{const c=await cmd('nuinuiCAD.testTsCanvasCommandContext');return c.heldResult?.result&&c.commandEvents.includes('private-drag:awaiting-native-result')},'actual Step private candidate held until native receipt')
    await step();await step()
    await cmd('nuinuiCAD.testTsCanvasHoldNativeResult',false)
    await until(()=>doc.getText()===changed(35),'queued direct Steps re-resolved against exact new published revision')
    view=await until(async()=>{const o=await observation();return o?.type==='rendered'&&Math.abs(o.geometry?.find(g=>g.path.join('.')==='tip')?.point.x-(view.geometry.find(g=>g.path.join('.')==='base').point.x+35))<1e-9?o:undefined},'latest private Step Canvas publication')
    assert.equal(doc.version,beforeVersion+2)
    await select('dx');beforeVersion=doc.version
    const staleHistory=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
    await cmd('nuinuiCAD.testTsCanvasHoldPick',true);await step()
    await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(staleHistory).some(o=>o.type==='numericDragVerified'&&o.selectiveVerified===true),'fresh Step proof held')
    await select('dy')
    await cmd('nuinuiCAD.testTsCanvasHoldPick',false)
    assert.equal(doc.getText(),changed(35));assert.equal(doc.version,beforeVersion)
    await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===changed(33))
    await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===changed(32))
    await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===edited)
    await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===changed(32))
    write({step:'actual private direct literal Step exact focus, held-native queued repeat, stale proof and Undo/Redo PASS'})
  }
  await cmd('workbench.action.closeAllEditors')
  await cmd('nuinuiCAD.testTsSelectiveRead',false)
}
const testPrivateGroup=async()=>{
  await cmd('nuinuiCAD.testTsSelectiveRead',true)
  const doc=await open('private-group.ts'),original=doc.getText(),version=doc.version
  await cmd('nuinuiCAD.openCanvas');const accepted=await renderedAfter(0)
  assert.ok(!accepted.diagnostic,accepted.diagnostic)
  assert.equal(accepted.selectiveParts,3);assert.equal(accepted.selectiveNativeCalls,8)
  await until(canvasActive,'private Group active Canvas')
  const context=()=>cmd('nuinuiCAD.testTsCanvasCommandContext')
  const endpoint=async()=>{
    await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='second.box.stroke.end'},'actual overlapping endpoint')
    await until(async()=>(await context()).selectParentGroup===true,'current Group range available')
  }
  const group=async(paths)=>{
    const selected=await until(async()=>{const o=await observation();return o?.type==='rangeSelection'&&o.group?.join('.')==='second.box.cut'?o:undefined},'actual private Group selection')
    assert.equal(selected.generation,accepted.generation);assert.deepEqual(selected.paths.map(p=>p.join('.')),paths)
    await until(async()=>(await context()).selectInstance===false,'range never a single source target')
  }
  write({step:'private group ready'});await endpoint()
  write({step:'private group endpoint selected'});await group(['second.box.mark','second.box.stroke'])
  write({step:'private group selected'});await endpoint()
  write({step:'private group hidden endpoint selected'});await group(['second.box.stroke'])
  assert.equal(doc.getText(),original);assert.equal(doc.version,version)
  assert.equal((await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='rendered').length,1,'visibility and range require no new native evaluation')
  write({step:'private group hidden selected'});await endpoint()
  const previous=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
  write({step:'private group stale ready'})
  await until(()=>fs.existsSync(path.join(root,'private-group-picker-ready')),'actual held Group range picker')
  const changed=original+'// current revision changed while Group choice open\n'
  await replace(doc,changed)
  write({step:'private group stale source changed'})
  await until(()=>fs.existsSync(path.join(root,'private-group-picker-done')),'actual old Group choice retired')
  const fresh=await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='rendered'&&o.generation>accepted.generation).at(-1),'fresh current Group display')
  assert.equal(fresh.selectiveNativeCalls,8)
  assert.ok(!(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(previous).some(o=>o.type==='rangeSelection'))
  assert.equal(doc.getText(),changed);assert.equal(doc.version,version+1)
  write({step:'private group stale refused'})
  await cmd('workbench.action.closeAllEditors')
  const source=await open('private-return.ts'),initial=source.getText(),initialVersion=source.version
  await cmd('nuinuiCAD.openCanvas');const before=await renderedAfter(0)
  assert.equal(before.selectiveNativeCalls,1)
  const select=async()=>{
    const editor=await vscode.window.showTextDocument(source,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    const at=source.getText().indexOf('drawing:{a}')+'drawing:{'.length
    editor.selection=new vscode.Selection(source.positionAt(at),source.positionAt(at))
    await until(()=>vscode.window.activeTextEditor===editor&&source.offsetAt(editor.selection.active)===at,'exact explicit drawing caret')
  }
  await select()
  write({step:'private return picker'});await cmd('nuinuiCAD.addReturnGeometry')
  const edited=initial.replace('drawing:{a}','drawing:{a, box}')
  assert.equal(source.getText(),edited);assert.equal(source.version,initialVersion+1)
  const after=await renderedAfter(before.generation)
  assert.equal(after.selectiveNativeCalls,3)
  assert.ok(after.geometry.some(g=>g.path.join('.')==='box.line'))
  await sourceUndoOrRedo(source,'undo',()=>source.getText()===initial)
  await sourceUndoOrRedo(source,'redo',()=>source.getText()===edited)
  const editor=await vscode.window.showTextDocument(source,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const offset=source.getText().indexOf('drawing:{a, box}')+'drawing:{'.length
  editor.selection=new vscode.Selection(source.positionAt(offset),source.positionAt(offset))
  const current=source.version
  write({step:'private return picker cancel'});await cmd('nuinuiCAD.addReturnGeometry')
  assert.equal(source.getText(),edited);assert.equal(source.version,current)
  write({step:'private return picker stale'})
  const pending=cmd('nuinuiCAD.addReturnGeometry')
  await until(()=>fs.existsSync(path.join(root,'private-return-picker-ready')),'actual held explicit Return picker')
  const changedReturn=edited+'// revision changed while Return choice open\n'
  await replace(source,changedReturn)
  const staleVersion=source.version
  write({step:'private return stale source changed'});await pending
  assert.equal(source.getText(),changedReturn);assert.equal(source.version,staleVersion)
  write({step:'actual private range, overlap, hidden, explicit Return helper, native Undo/Redo and cancellation PASS'})
  await cmd('workbench.action.closeAllEditors');await cmd('nuinuiCAD.testTsSelectiveRead',false)
}
const testPlainRange=async()=>{
  const privateRead=process.env.NUI_TS_PLAIN_RANGE==='private'
  await cmd('nuinuiCAD.testTsSelectiveRead',privateRead)
  const doc=await open('private-plain-range.ts'),original=doc.getText(),version=doc.version
  await cmd('nuinuiCAD.openCanvas');const accepted=await renderedAfter(0)
  assert.ok(!accepted.diagnostic,accepted.diagnostic)
  if(privateRead){assert.equal(accepted.selectiveParts,5);assert.equal(accepted.selectiveNativeCalls,8)}
  await until(canvasActive,'plain current Canvas active')
  const context=()=>cmd('nuinuiCAD.testTsCanvasCommandContext')
  const selected=async(name)=>{
    await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')===name},name)
    await until(async()=>(await context()).selectParentGroup===true,'current plain range available')
  }
  const range=async(name,paths,next)=>{
    const result=await until(async()=>{const o=await observation();return o?.type==='rangeSelection'&&o.part?.join('.')===name?o:undefined},name)
    assert.equal(result.generation,accepted.generation)
    assert.deepEqual(result.paths.map(p=>p.join('.')),paths)
    await until(async()=>{const c=await context();return c.selectParentGroup===next&&c.selectInstance===false},'logical range '+name)
  }
  const screen=(x,y)=>({x:accepted.size.width/2+accepted.viewport.panX+x*accepted.viewport.zoom,
    y:accepted.size.height/2+accepted.viewport.panY-y*accepted.viewport.zoom})
  // Independent fixture endpoint (the point name is intentionally not persistent).
  fs.writeFileSync(path.join(root,'range-endpoints.json'),JSON.stringify({second:screen(30,3)}))
  write({step:'plain range ready'});await selected('second.leaf.mark')
  write({step:'plain range selected body'});await range('second.leaf',['second.leaf.mark','second.leaf.stroke'],true)
  write({step:'plain range leaf'});await range('second',['second.leaf.mark','second.leaf.stroke','second.extra'],false)
  write({step:'plain range parent'});await selected('alias.leaf.stroke')
  write({step:'plain range hidden body'});await range('alias.leaf',['alias.leaf.stroke'],true)
  write({step:'plain range hidden leaf'});await range('alias',['alias.leaf.stroke'],false)
  assert.equal(doc.getText(),original);assert.equal(doc.version,version)
  assert.equal((await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='rendered').length,1,'plain range/visibility never starts a new evaluation')
  write({step:'plain range hidden parent'})
  const changed=original+'// new revision retires old range\n',history=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
  await replace(doc,changed);write({step:'plain range revision changed'})
  await until(()=>fs.existsSync(path.join(root,'plain-range-stale-done')),'old range command input settled')
  const fresh=await renderedAfter(accepted.generation)
  if(privateRead){assert.equal(fresh.selectiveParts,5);assert.equal(fresh.selectiveNativeCalls,8)}
  assert.ok(!(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history).some(o=>o.type==='rangeSelection'))
  assert.equal(doc.getText(),changed);assert.equal(doc.version,version+1)
  write({step:'plain range stale retired'})
  write({step:'actual nested plain Part range, coincident alias, hidden point and retired revision PASS',privateRead})
  await cmd('workbench.action.closeAllEditors');await cmd('nuinuiCAD.testTsSelectiveRead',false)
}
const testBelongingRange=async()=>{
  if(process.env.NUI_TS_PLAIN_RANGE)return testPlainRange()
  if(process.env.NUI_TS_PRIVATE_GROUP==='1')return testPrivateGroup()
  const doc=await open('select-instance.ts'),original=doc.getText(),version=doc.version
  await cmd('nuinuiCAD.openCanvas')
  const accepted=await renderedAfter(0)
  await until(canvasActive,'range Canvas active')
  const context=()=>cmd('nuinuiCAD.testTsCanvasCommandContext')
  const ordinary=async(name,enabled)=>{
    await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')===name},name)
    await until(async()=>(await context()).selectParentGroup===enabled,'range eligibility '+name)
  }
  const range=async(name,paths,larger,kind='part')=>{
    const result=await until(async()=>{const o=await observation();return o?.type==='rangeSelection'&&o[kind]?.join('.')===name?o:undefined},name)
    assert.equal(result.generation,accepted.generation)
    assert.deepEqual(result.paths.map(p=>p.join('.')),paths)
    await until(async()=>{const c=await context();return c.selectParentGroup===larger&&c.selectInstance===false},'logical range '+name)
  }
  const screen=(x,y)=>({x:accepted.size.width/2+accepted.viewport.panX+x*accepted.viewport.zoom,
    y:accepted.size.height/2+accepted.viewport.panY-y*accepted.viewport.zoom})
  fs.writeFileSync(path.join(root,'range-endpoints.json'),JSON.stringify({second:screen(20,3),far:screen(55,3)}))
  write({step:'range ready'})
  await ordinary('second.leaf.mark',true)
  write({step:'range key ready'})
  const leaf=['second.leaf.mark','second.leaf.stroke']
  await range('second.leaf',leaf,true)
  write({step:'range leaf'})
  await range('second',[...leaf,'second.extra'],false)
  write({step:'range parent'})
  await ordinary('far.leaf.mark',true)
  write({step:'range palette ready'})
  const farLeaf=['far.leaf.mark','far.leaf.stroke']
  await range('forward',farLeaf,true,'group')
  write({step:'range palette'})
  await range('far',[...farLeaf,'far.extra'],false)
  write({step:'range group parent'})
  await until(()=>fs.existsSync(path.join(root,'range-root')),'root picked')
  await ordinary('root',false)
  write({step:'range collision ready'})
  await ordinary('clash',true)
  write({step:'range collision selected'})
  const collision=await until(async()=>{const o=await observation();return o?.type==='rangeSelection'&&o.group?.join('.')==='collision.outline'?o:undefined},'distinct collision Group selected')
  assert.deepEqual(collision.group,['collision','outline'])
  assert.deepEqual(collision.paths,[['clash']])
  await until(async()=>(await context()).selectParentGroup===false,'equal-size distinct Group not a repeat expansion')
  write({step:'range collision distinct chosen'})
  assert.equal(doc.getText(),original);assert.equal(doc.version,version)
  assert.equal((await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='rendered').length,1)
  write({step:'actual range shortcut, context ascent, palette and root exclusion PASS'})
}
const testSelectInstance=async()=>{
  const barrier=name=>until(()=>fs.existsSync(path.join(root,name)),name)
  const doc=await open('select-instance.ts'),original=doc.getText(),version=doc.version
  await cmd('nuinuiCAD.openCanvas');await renderedAfter(0);await until(canvasActive,'instance Canvas active')
  write({step:'TS instance controls ready'})
  for(const action of ['key','palette','menu']){
    await barrier('instance-picked-'+action)
    const selected=await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.length>=3&&o.path[1]==='leaf'?o:undefined},'actual nested output selected')
    const owner=selected.path.slice(0,2)
    assert.equal(owner[1],'leaf')
    if(action==='key')assert.deepEqual(selected.path,['second','leaf','mark'],'explicit coincident occurrence')
    else assert.equal(owner[0],'far')
    await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).selectInstance===true,'actual owning instance enabled')
    write({step:'TS instance '+action+' ready'})
    const group=await until(async()=>{const o=await observation();return o?.type==='instanceSelection'?o:undefined},'actual nested instance selected')
    assert.ok(group.paths.length>=3&&group.paths.every(path=>path[0]===owner[0]&&path[1]===owner[1]),'exact nearest frame only, not distinct same-coordinate sibling or parent.extra')
    assert.ok(!group.paths.some(path=>path.join('.').includes('extra')))
    await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).selectInstance===false,'already selected instance is not reinterpreted from a singleton')
    write({step:'TS instance '+action+' selected'})
    await barrier('instance-cleared-'+action)
    await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path===null?o:undefined},'clear selected instance')
    write({step:'TS instance '+action+' cleared'})
  }
  await barrier('instance-unique-reveal-ready')
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One})
  const caret=doc.positionAt(original.indexOf('point(70,0)')+3);editor.selection=new vscode.Selection(caret,caret)
  await cmd('nuinuiCAD.revealInCanvas')
  await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths.length===1&&o.paths[0].join('.')==='unique.marker'?o:undefined},'actual single geometry Reveal')
  await until(canvasActive,'single geometry Canvas active')
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).selectInstance===true,'single revealed geometry can select its instance')
  write({step:'TS single revealed geometry instance ready'})
  const unique=await until(async()=>{const o=await observation();return o?.type==='instanceSelection'&&o.paths.every(p=>p[0]==='unique')?o:undefined},'actual unique owning Part')
  assert.deepEqual(unique.paths.map(p=>p.join('.')).sort(),['unique.marker','unique.other'])
  write({step:'TS single revealed geometry instance selected'})
  await barrier('instance-unique-cleared')
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path===null?o:undefined},'unique instance clear')
  write({step:'TS single revealed geometry instance cleared'})
  await barrier('instance-picked-root')
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='root'?o:undefined},'actual root selection')
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).selectInstance===false,'root drawing is not a nested instance')
  write({step:'TS root is not nested instance'});await barrier('instance-root-negative')
  assert.equal(doc.getText(),original);assert.equal(doc.version,version)
  write({step:'actual nested Select Instance key/palette/menu, coincident frame and root negative PASS'})
  await cmd('workbench.action.closeAllEditors')
}
const testClearSelection=async()=>{
  const barrier=name=>until(()=>fs.existsSync(path.join(root,name)),name)
  const legacy=await open('display.nui'),oldText=legacy.getText(),oldVersion=legacy.version
  await cmd('nuinuiCAD.openCanvas');write({step:'legacy clear selection ready'})
  await barrier('legacy-clear-done')
  assert.equal(legacy.getText(),oldText);assert.equal(legacy.version,oldVersion)
  await cmd('workbench.action.closeAllEditors')
  const doc=await open('display.ts'),text=doc.getText(),version=doc.version
  await cmd('nuinuiCAD.openCanvas');await renderedAfter(0);await until(canvasActive,'TS clear Canvas active')
  write({step:'TS clear selection ready'})
  for(const [name,expected] of Object.entries({
    full:['base','edgeLine','tip'],empty:[],crossing:['edgeLine'],add:['base','edgeLine'],
    escape:['base','edgeLine'],blur:['base','edgeLine'],togglePoint:['edgeLine'],toggleLine:[],replace:['tip']
  })){
    await barrier('ts-rectangle-'+name)
    await until(async()=>{
      const o=await observation()
      return o?.type==='selection'&&o.paths&&JSON.stringify(o.paths.map(p=>p.join('.')).sort())===JSON.stringify(expected)
    },'rectangle paths '+name)
    await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).clearSelection===(expected.length>0),'rectangle context '+name)
    assert.equal(doc.getText(),text);assert.equal(doc.version,version)
    write({step:'TS rectangle '+name})
  }
  for(const [name,expected] of Object.entries({initial:['loner'],soleToggle:['loner'],add:['loner','tip'],cancel:['loner','tip'],toggle:['loner'],modifiedBlank:['loner'],clear:[]})){
    await barrier('ts-modifier-'+name)
    await until(async()=>{
      const o=await observation()
      const paths=o?.type==='selection'?(o.paths??(o.path?[o.path]:[])):undefined
      return paths&&JSON.stringify(paths.map(p=>p.join('.')).sort())===JSON.stringify(expected)
    },'modifier click exact paths '+name)
    assert.equal(doc.getText(),text);assert.equal(doc.version,version)
    write({step:'TS modifier '+name})
  }
  for(const mode of ['middle','space','capture-loss']){
    await barrier('ts-clear-'+mode+'-active')
    await until(async()=>!(await cmd('nuinuiCAD.testTsCanvasCommandContext')).clearSelection,'actual held '+mode+' disables clear')
    write({step:'TS clear '+mode+' active disabled'})
    await barrier('ts-clear-'+mode+'-released')
    await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).clearSelection===true,'actual '+mode+' release restores clear without paint')
    write({step:'TS clear '+mode+' restored'})
    await barrier('ts-clear-'+mode+'-done')
  }
  await barrier('ts-clear-done')
  const selected=await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path===null?o:undefined},'TS actual selection clear')
  assert.equal(selected.path,null);assert.equal(doc.getText(),text);assert.equal(doc.version,version)
  await cmd('workbench.action.closeAllEditors')
  const navDoc=await open('navigation.ts'),navText=navDoc.getText(),navVersion=navDoc.version
  await cmd('nuinuiCAD.openCanvas');await renderedAfter(0);await until(canvasActive,'group Canvas active')
  const editor=await vscode.window.showTextDocument(navDoc,{viewColumn:vscode.ViewColumn.One})
  const caret=navDoc.positionAt(navText.indexOf('Piece({x:10})')+3);editor.selection=new vscode.Selection(caret,caret)
  await cmd('nuinuiCAD.revealInCanvas')
  const group=await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths.length>1?o:undefined},'actual group selection')
  assert.ok(group.paths.every(p=>p[0]==='first'));await until(canvasActive,'group Canvas active')
  write({step:'TS selected group clear ready'});await barrier('ts-group-clear-done')
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path===null?o:undefined},'actual selected group clear')
  const repeated=await vscode.window.showTextDocument(navDoc,{viewColumn:vscode.ViewColumn.One})
  repeated.selection=new vscode.Selection(caret,caret)
  await cmd('nuinuiCAD.revealInCanvas')
  await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths.length>1?o:undefined},'actual group reselected')
  await until(canvasActive,'group element Canvas active')
  write({step:'TS selected group element clear ready'});await barrier('ts-group-element-clear-done')
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path===null?o:undefined},'actual group element context clear')
  assert.equal(navDoc.getText(),navText);assert.equal(navDoc.version,navVersion)
  write({step:'legacy/TS native key and palette; TS blank/group element menu, Escape precedence and clear PASS'})
  await cmd('workbench.action.closeAllEditors')
}
const testBlankMenu=async()=>{
  const barrier=name=>until(()=>fs.existsSync(path.join(root,name)),name)
  const menuBarrier=async(lane,count=17)=>{for(let i=1;i<=count;i++)await barrier(lane+'-menu-'+i)}
  const legacy=await open('display.nui'),legacyText=legacy.getText(),legacyVersion=legacy.version
  await cmd('nuinuiCAD.openCanvas')
  write({step:'legacy blank menu'});await menuBarrier('legacy',21);await barrier('legacy-element-shown');await barrier('legacy-element-hidden');await barrier('legacy-blank-menu-done')
  assert.equal(legacy.getText(),legacyText);assert.equal(legacy.version,legacyVersion)
  await cmd('workbench.action.closeAllEditors')
  const doc=await open('display.ts'),original=doc.getText(),version=doc.version
  await cmd('nuinuiCAD.openCanvas');const initial=await renderedAfter(0);await until(canvasActive,'TS blank menu active')
  write({step:'TS blank menu'});await menuBarrier('ts',20);await barrier('ts-blank-menu-state')
  const end=await until(async()=>{const o=await observation();return o?.type==='interaction'?o:undefined},'final grid/display action observation')
  assert.equal(end.type,'interaction')
  assert.deepEqual(end.grid,initial.grid)
  const config=vscode.workspace.getConfiguration('nuinuiCAD.canvas.display')
  assert.deepEqual(end.display,{
    showCanvasPoints:config.get('showPoints'),showCanvasPointNames:config.get('showPointNames'),
    showCanvasGeometryNames:config.get('showGeometryNames'),showCanvasDirectionArrows:config.get('showDirectionArrows'),showCanvasFills:config.get('showFills')
  })
  write({step:'TS blank menu state recorded'});await barrier('ts-menu-21')
  const beforeElement=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(row=>row.type==='draggableRosterRequest').length
  write({step:'TS element menu ready'});await barrier('ts-element-shown')
  const elementHistory=await cmd('nuinuiCAD.testTsCanvasHistory')
  assert.equal(elementHistory.filter(row=>row.type==='draggableRosterRequest').length,beforeElement+1,'explicit element-menu Show is exactly one extra request')
  write({step:'TS element menu shown verified'});await barrier('ts-element-hidden')
  const hiddenHistory=await cmd('nuinuiCAD.testTsCanvasHistory')
  assert.equal(hiddenHistory.filter(row=>row.type==='draggableRosterRequest').length,beforeElement+1,'element-menu Hide adds no request')
  write({step:'TS element menu hidden verified'});await barrier('ts-blank-menu-done')
  assert.equal(doc.getText(),original);assert.equal(doc.version,version)
  write({step:'TS draggable source refresh'});await barrier('ts-draggable-palette-on')
  await replace(doc,original.replace('tip=offset(base,40,0)','tip=offset(base,20+20,1-1)'))
  const formula=await renderedAfter(initial.generation);assert.deepEqual(formula.geometry,initial.geometry)
  fs.writeFileSync(path.join(root,'ts-draggable-formula-generation'),String(formula.generation));write({step:'TS draggable formula accepted'});await barrier('ts-draggable-formula-hidden')
  await replace(doc,original)
  const literal=await renderedAfter(formula.generation);assert.deepEqual(literal.geometry,initial.geometry)
  write({step:'TS draggable literal accepted'});await barrier('ts-draggable-literal-visible')
  // Hold the actual renderer's next roster request before the ordinary
  // handler receives it, then deliver it while the retained Canvas is
  // truly hidden. No fake worker outputs, timers, or replacement panel.
  await cmd('nuinuiCAD.testTsCanvasDraggableRoster','hold')
  await replace(doc,original.replace('tip=offset(base,40,0)','tip=offset(base,41,0)'))
  const hiddenCandidate=await renderedAfter(literal.generation)
  await until(async()=>await cmd('nuinuiCAD.testTsCanvasDraggableRoster','count')===1,'actual new roster message held')
  const cover=await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(root,'navigation.ts')))
  await vscode.window.showTextDocument(cover,{viewColumn:vscode.ViewColumn.Two,preview:false})
  await until(()=>vscode.window.tabGroups.activeTabGroup.activeTab?.input?.uri?.fsPath===cover.uri.fsPath,'actual Canvas covered by Source tab')
  await cmd('nuinuiCAD.testTsCanvasDraggableRoster','release-all')
  await until(async()=>{const rows=await cmd('nuinuiCAD.testTsCanvasHistory');return rows.some(row=>row.type==='draggableRosterRequest'&&row.generation===hiddenCandidate.generation)},'actual roster delivered while retained Canvas hidden')
  assert.ok(!(await cmd('nuinuiCAD.testTsCanvasHistory')).some(row=>row.type==='draggableRosterObserved'&&row.generation===hiddenCandidate.generation),'hidden panel defers proof/delivery')
  await cmd('workbench.action.previousEditorInGroup')
  await until(canvasActive,'same Canvas tab revealed')
  await until(async()=>{const rows=await cmd('nuinuiCAD.testTsCanvasHistory');return rows.some(row=>row.type==='draggableRosterObserved'&&row.generation===hiddenCandidate.generation&&row.paths.some(p=>p.join('.')==='tip'))},'deferred exact roster delivered without source edit or second toggle')
  write({step:'TS draggable hidden generation revealed'});await barrier('ts-draggable-hidden-recovered')
  const overlapText=original.replace('return {base,tip,loner,','const fixed=point(20+20,0+0)\n  return {base,tip,loner,fixed,')
  await replace(doc,overlapText)
  const overlap=await renderedAfter(hiddenCandidate.generation)
  assert.ok(overlap.geometry.some(g=>g.path.join('.')==='fixed'))
  fs.writeFileSync(path.join(root,'ts-draggable-overlap-generation'),String(overlap.generation));write({step:'TS draggable overlap accepted'});await barrier('ts-draggable-overlap-hidden')
  await replace(doc,original)
  const restored=await renderedAfter(overlap.generation);assert.deepEqual(restored.geometry,initial.geometry)
  write({step:'TS draggable nonoverlap restored'});await barrier('ts-draggable-restored-visible')
  await cmd('nuinuiCAD.testTsCanvasDraggableRoster','hold')
  await replace(doc,original+'\n')
  const cancelled=await renderedAfter(restored.generation)
  await until(async()=>await cmd('nuinuiCAD.testTsCanvasDraggableRoster','count')===1,'actual stale roster message held')
  write({step:'TS draggable stale roster held'});await barrier('ts-draggable-disabled')
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).some(row=>row.type==='draggableRosterCancel'&&row.generation===cancelled.generation),'actual disabling retires held roster')
  await cmd('nuinuiCAD.testTsCanvasDraggableRoster','release-all')
  await replace(doc,original)
  const disabled=await renderedAfter(cancelled.generation);assert.deepEqual(disabled.geometry,initial.geometry)
  assert.ok(!(await cmd('nuinuiCAD.testTsCanvasHistory')).some(row=>row.type==='draggableRosterObserved'&&row.generation>=cancelled.generation),'disabled or delayed roster performs no proof')
  write({step:'TS draggable stale roster refused'});await barrier('ts-draggable-refresh-done')
  assert.equal(doc.getText(),original)
  const history=await cmd('nuinuiCAD.testTsCanvasHistory')
  const requests=history.filter(row=>row.type==='draggableRosterRequest')
  const rosters=history.filter(row=>row.type==='draggableRosterObserved')
  assert.equal(requests.length,9,'only explicit enabling (including element menu once) and accepted source changes request the proof, never ordinary render/viewport toggles')
  const all=['base','loner','tip'],fixed=['base','loner']
  assert.deepEqual(rosters.map(row=>row.paths.map(p=>p.join('.')).sort()),[all,all,all,all,fixed,all,all,all,all])
  const hiddenStart=await cmd('nuinuiCAD.testTsCanvasHistory'),hiddenVersion=doc.version
  write({step:'TS hidden draggable overlay ready'});await barrier('ts-hidden-draggable-selected')
  const explicit=await until(async()=>{const row=await observation();return row?.type==='selection'&&row.path?.join('.')==='loner'?row:undefined},'exact selected hidden draggable occurrence')
  assert.deepEqual(explicit.path,['loner'])
  const hiddenSelected=await cmd('nuinuiCAD.testTsCanvasHistory'),additional=hiddenSelected.slice(hiddenStart.length)
  assert.equal(additional.filter(row=>row.type==='draggableRosterRequest').length,1,'only explicit aid enabling requests the roster')
  assert.ok(!additional.some(row=>row.type==='rendered'||row.type==='previewArtifactObserved'&&row.phase==='workerStart'||row.type==='numericDragStart'),'display-only + short selection no geometry execution or drag')
  write({step:'TS hidden draggable selected verified'});await barrier('ts-hidden-draggable-moved')
  const started=await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(hiddenSelected.length).find(row=>row.type==='numericDragStart'&&row.selected.path.join('.')==='loner'),'actual hidden explicit point drag admitted')
  write({step:'TS hidden draggable native drag admitted'});await barrier('ts-hidden-draggable-done')
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(hiddenSelected.length).some(row=>row.type==='numericDragCancelled'&&row.request===started.request),'actual hidden point native drag cancelled')
  assert.equal(doc.version,hiddenVersion);assert.equal(doc.getText(),original)
  write({step:'TS hidden draggable no reevaluation and exact Source unchanged PASS'})
  await cmd('workbench.action.closeAllEditors')
  const navDoc=await open('navigation.ts'),navText=navDoc.getText(),navVersion=navDoc.version
  await cmd('nuinuiCAD.openCanvas');await renderedAfter(0);await until(canvasActive,'navigation Canvas rendered')
  const editor=await vscode.window.showTextDocument(navDoc,{viewColumn:vscode.ViewColumn.One})
  const caret=navDoc.positionAt(navText.indexOf('Piece({x:10})')+3);editor.selection=new vscode.Selection(caret,caret)
  await cmd('nuinuiCAD.revealInCanvas')
  const group=await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths.length>1?o:undefined},'multi-path reveal selection')
  assert.ok(group.paths.every(p=>p[0]==='first'));await until(canvasActive,'multi-path reveal canvas active')
  write({step:'TS selected blank menu negative'})
  await barrier('ts-selected-blank-checked')
  assert.equal(navDoc.getText(),navText);assert.equal(navDoc.version,navVersion)
  write({step:'legacy and TS native blank view/display/grid menus and selected blank exclusion PASS'})
}

const testPickMarkers=async()=>{
  const doc=await open('markers.ts'),initial=doc.getText(),version=doc.version
  const source=()=>vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false,preview:false})
  const select=async(token,all=false)=>{
    const editor=await source(),offset=doc.getText().indexOf(token)
    assert.ok(offset>=0,token)
    editor.selection=new vscode.Selection(doc.positionAt(offset+(all?0:2)),doc.positionAt(offset+(all?token.length:2)))
  }
  await select('pick.path()')
  for(const [id,theme] of [['light','Light Modern'],['dark','Dark Modern'],['contrast','Default High Contrast'],['lightContrast','Default High Contrast Light']]){
    await vscode.workspace.getConfiguration('workbench').update('colorTheme',theme,vscode.ConfigurationTarget.Workspace)
    write({step:'marker theme '+id})
    await until(()=>fs.existsSync(path.join(root,'marker-'+id)),'marker decorations '+id)
    assert.equal(doc.version,version);assert.equal(doc.getText(),initial)
  }
  // Establish native Source routing independently of renderer speed.
  // Do not admit even the first Worker result until the actual key has
  // reached the extension and the unchanged invocation is queued.
  await cmd('nuinuiCAD.testTsCanvasHold',true)
  try{
    await cmd('nuinuiCAD.openCanvas')
    const routing=await cmd('nuinuiCAD.testTsCanvasCommandContext')
    assert.deepEqual(routing.pickSources,[doc.uri.toString()],'register the file before returning to Source')
    await select('pick.path()')
    // No wait for the active-editor context to catch up.
    write({step:'first marker shortcut'})
    await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).commandEvents.includes('pick:marker-queued'),'first real shortcut queued')
    assert.equal(doc.getText(),initial)
    assert.equal(doc.version,version)
    write({step:'first marker queued before first accepted drawing'})
  }finally{await cmd('nuinuiCAD.testTsCanvasHold',false)}
  const partial=initial.replace('pick.path()','other')
  await until(()=>doc.getText()===partial,'only the selected marker changed')
  assert.equal(doc.version,version+1)
  const next=await until(async()=>{const o=await observation();return o?.type==='rendered'&&o.geometry?.some(g=>g.path.join('.')==='other')?o:undefined},'partial drawing')
  const verifiedPublications=async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).commandEvents
    .filter(event=>event==='pick:verified-publication').length
  assert.equal(await verifiedPublications(),1,'first exact edit publishes its verified Worker result')
  assert.ok(!next.geometry.some(g=>['edge','marker'].includes(g.path.join('.'))))
  write({step:'partial marker published'})
  await until(()=>fs.existsSync(path.join(root,'marker-publication-checked')),'one verification without another preview')
  await select('pick.point()',true)
  await cmd('nuinuiCAD.pickReferenceFromCanvas')
  const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'second marker ready')
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'cancel',x:0,y:0})
  await until(async()=>{const o=await observation();return o?.request===ready.request&&o.status==='finished'},'cancel second marker')
  assert.equal(doc.getText(),partial);assert.equal(doc.version,version+1)
  await source()
  assert.equal(await doc.save(),true)
  // Keep Canvas open across the exact undo/redo that used to retire the draft.
  await cmd('undo');await until(()=>doc.getText()===initial,'undo first marker')
  await cmd('redo');await until(()=>doc.getText()===partial,'redo first marker')
  await select('pick.point()')
  await cmd('nuinuiCAD.pickReferenceFromCanvas')
  const resumed=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.request!==ready.request&&o.status==='ready'?o:undefined},'restart after redo')
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'cancel',x:0,y:0})
  await until(async()=>{const o=await observation();return o?.request===resumed.request&&o.status==='finished'},'cancel resumed marker')
  assert.equal(doc.getText(),partial)
  await cmd('workbench.action.closeAllEditors')
  assert.deepEqual((await cmd('nuinuiCAD.testTsCanvasCommandContext')).pickSources,[])
  const reopened=await open('markers.ts')
  assert.equal(reopened.getText(),partial)
  const editor=vscode.window.activeTextEditor
  const at=partial.indexOf('pick.point()')
  editor.selection=new vscode.Selection(reopened.positionAt(at),reopened.positionAt(at+12))
  await cmd('nuinuiCAD.openCanvas')
  await until(canvasActive,'reopened Canvas activated before switching back to Source')
  await vscode.window.showTextDocument(reopened,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  // Explicit native Source activation after reopening the Canvas. Opening the
  // panel and showing the editor are asynchronous native focus operations.
  // The first-marker race above remains intentionally un-synchronized.
  await cmd('workbench.action.focusFirstEditorGroup')
  await until(()=>vscode.window.activeTextEditor?.document===reopened&&vscode.window.activeTextEditor.document.getText(vscode.window.activeTextEditor.selection)==='pick.point()','reopened marker native Source selection')
  write({step:'reopened point marker shortcut'})
  await until(()=>reopened.getText()===partial.replace('pick.point()','c'),'point completed after reopen')
  const done=await until(async()=>{const o=await observation();return o?.type==='rendered'&&o.geometry?.find(g=>g.path.join('.')==='marker')?o:undefined},'dependent marker came back')
  assert.deepEqual(done.geometry.find(g=>g.path.join('.')==='marker').point,{x:20,y:-8})
  assert.equal(await verifiedPublications(),2,'reopened marker releases the dependent geometry once')
  assert.ok(!done.geometry.some(g=>g.path[0]==='edge'))
  // The first shortcut may beat the first Worker for freshly inserted
  // markers. Force that ordering without depending on machine speed.
  const live=await vscode.window.showTextDocument(reopened,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const before=reopened.getText(),atReturn=reopened.positionAt(before.indexOf('  return {'))
  const line='  const pickedLength = pathDistance(${1:pick.path()}, a, ${2:pick.point()})\n'
  await cmd('nuinuiCAD.testTsCanvasHold',true)
  try{
    assert.ok(await live.insertSnippet(new vscode.SnippetString(line),atReturn,{keepWhitespace:true}))
    await until(()=>reopened.getText(live.selection)==='pick.path()','native marker placeholder')
    await cmd('nuinuiCAD.pickReferenceFromCanvas')
    await until(async()=>(await observation())?.type==='candidate','first marker result held')
    assert.equal(vscode.window.activeTextEditor,live)
  }finally{await cmd('nuinuiCAD.testTsCanvasHold',false)}
  write({step:'inserted marker queued'})
  const one=before.replace('  return {','  const pickedLength = pathDistance(other, a, pick.point())\n  return {')
  await until(async()=>reopened.getText()===one&&vscode.window.activeTextEditor===live&&
    !(await observation())?.panelActive,'inserted path confirmed and focus returned to Source')
  write({step:'inserted path ready for native Tab'})
  await until(()=>reopened.getText(live.selection)==='pick.point()'&&reopened.offsetAt(live.selection.start)===one.lastIndexOf('pick.point()'),'next native marker')
  const final=one.replace('pickedLength = pathDistance(other, a, pick.point())','pickedLength = pathDistance(other, a, c)')
  const moved=final.replace('point(0, 20)','point(0, 30)')
  await until(async()=>await verifiedPublications()===3,'native snippet path published')
  // Supersede a verified, written Pick before release. Neither the
  // old frame nor its receipts may become the new drawing.
  await cmd('nuinuiCAD.testTsCanvasHold',true)
  try{
    const roster=action=>cmd('nuinuiCAD.testTsCanvasKeyboardRoster',action)
    await roster('hold')
    try{
      write({step:'tab to point marker shortcut'})
      await until(async()=>await roster('count')>=1,'point candidates held during focus transition')
      write({step:'point marker candidates held'})
      await until(()=>fs.existsSync(path.join(root,'marker-focus-shift')),'focus left the canvas before candidates arrived')
    }finally{await roster('release-all')}
    await until(()=>reopened.getText()===final,'inserted point confirmed')
    const held=await until(async()=>{const o=await observation();return o?.type==='candidate'&&o.pick?o:undefined},'verified marker publication held')
    await until(()=>vscode.window.activeTextEditor===live,'back in Source')
    await replace(reopened,moved)
    // A pending shortcut cannot steal focus after the caret moves away.
    const left=reopened.positionAt(moved.indexOf('pick.point()')+1)
    live.selection=new vscode.Selection(left,left)
    await until(()=>live.selection.active.isEqual(left),'remaining marker')
    await cmd('nuinuiCAD.pickReferenceFromCanvas')
    await until(async()=>{const o=await observation();return o?.type==='candidate'&&o.generation>held.generation&&!o.pick},'new drawing supersedes held Pick')
    live.selection=new vscode.Selection(0,0,0,0)
    await until(()=>live.selection.active.line===0,'left pending marker')
  }finally{await cmd('nuinuiCAD.testTsCanvasHold',false)}
  const update=await until(async()=>{const o=await observation();return o?.type==='rendered'&&o.geometry?.some(g=>g.path[0]==='c'&&g.point.y===30)?o:undefined},'changed independent point')
  assert.equal(await verifiedPublications(),3,'stale verified edit was never admitted')
  assert.equal(update.geometry.find(g=>g.path[0]==='marker').point.x,30)
  assert.ok(!update.geometry.some(g=>g.path[0]==='edge'))
  assert.equal(reopened.getText(),moved)
  assert.equal(vscode.window.activeTextEditor,live)
  const mixed=moved.replace('offset, pick','offset, bezier, pick').replace('  return { a,',`  const k = point(10, 5)
  const opts = { startAngle: 0, startLength: 2, endAngle: 0, endLength: 2,
    intermediates: [{ point: k, angle: 0, incoming: 1, outgoing: 1 }] }
  const curve = bezier(a, pick.point(), opts)
  return { curve, a,`)
  await replace(reopened,mixed)
  const end=mixed.lastIndexOf('pick.point()')+'pick.point()'.length
  live.selection=new vscode.Selection(reopened.positionAt(end),reopened.positionAt(end))
  write({step:'mixed options marker shortcut'})
  await until(()=>reopened.getText()===mixed.replace('bezier(a, pick.point(), opts)','bezier(a, c, opts)'),'only the curve endpoint changed')
  const curve=await until(async()=>{const o=await observation();return o?.type==='rendered'&&o.geometry?.some(g=>g.path[0]==='curve')?o:undefined},'mixed curve rendered')
  assert.equal(curve.geometry.find(g=>g.path[0]==='curve').segments.length,2)
  assert.ok(!curve.geometry.some(g=>g.path[0]==='edge'))
  write({step:'marker themes, cold start, save, Undo/Redo, cancellation, reopen, dependent release, snippet Tab, live updates and mixed endpoint PASS'})
}

const testKeyboardPick=async()=>{
  const doc=await open('keyboard.ts'),original=doc.getText(),version=doc.version
  await cmd('nuinuiCAD.openCanvas');const initial=await renderedAfter(0)
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const at=original.indexOf('segment(loner,')+'segment('.length
  editor.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at+5))
  await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'Keyboard Pick active')
  await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'},'Keyboard Pick ready')
  write({step:'TS keyboard Pick'})
  await until(()=>fs.existsSync(path.join(root,'keyboard-pick-staged')),'keyboard pick staged')
  assert.equal(doc.getText(),original);assert.equal(doc.version,version)
  write({step:'TS keyboard alias staged'})
  await until(()=>fs.existsSync(path.join(root,'keyboard-pick-done')),'keyboard pick sent')
  await until(()=>doc.getText()===original.replace('segment(loner,','segment(alias,'),'exact keyboard alias edit')
  assert.equal(doc.version,version+1)
  const next=await renderedAfter(initial.generation)
  const edge=next.geometry.find(g=>g.path.join('.')==='picked')
  assert.deepEqual(edge.start,{x:0,y:0})
  assert.deepEqual(edge.end,{x:40,y:0})
  const acceptedText=doc.getText(),acceptedVersion=doc.version
  const edit=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const at2=acceptedText.indexOf('segment(alias,')+'segment('.length
  edit.selection=new vscode.Selection(doc.positionAt(at2),doc.positionAt(at2+5))
  const roster=action=>cmd('nuinuiCAD.testTsCanvasKeyboardRoster',action)
  await roster('hold');await cmd('nuinuiCAD.testTsCanvasHoldPick',true)
  await cmd('nuinuiCAD.pickReferenceFromCanvas')
  await until(canvasActive,'Keyboard cancellation Pick active')
  await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'},'Keyboard cancellation Pick ready')
  write({step:'TS keyboard Pick focus race'})
  await until(async()=>await roster('count')===1,'actual first roster held')
  write({step:'TS first roster held'})
  await until(async()=>await roster('count')===2,'actual refocused new roster held')
  await roster('release-one');write({step:'TS old roster released'})
  await until(()=>fs.existsSync(path.join(root,'keyboard-stale-ignored')),'old roster not applied')
  await roster('release-all');write({step:'TS fresh roster released'})
  await until(()=>fs.existsSync(path.join(root,'keyboard-mixed-done')),'keyboard to real pointer pick sent')
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).some(o=>o.type==='referencePickChoice'&&o.selected?.path.join('.')==='loner'),'actual pointer choose delivered')
  assert.equal(doc.getText(),acceptedText);assert.equal(doc.version,acceptedVersion)
  await cmd('nuinuiCAD.testTsCanvasHoldPick',false)
  await until(()=>doc.getText()===acceptedText.replace('segment(alias,','segment(loner,'),'exact pointer pick after stale roster')
  assert.equal(doc.version,acceptedVersion+1)
  const mixed=await renderedAfter(next.generation),mixedText=doc.getText(),mixedVersion=doc.version
  const mixedLine=mixed.geometry.find(g=>g.path.join('.')==='picked')
  assert.deepEqual(mixedLine.start,{x:15,y:25})
  const edit3=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const at3=mixedText.indexOf('segment(loner,')+'segment('.length
  edit3.selection=new vscode.Selection(doc.positionAt(at3),doc.positionAt(at3+5))
  await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'Keyboard cancel after pointer Pick active')
  await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'},'Keyboard cancel ready')
  write({step:'TS keyboard Pick cancel'})
  await until(()=>fs.existsSync(path.join(root,'keyboard-cancel-done')),'keyboard cancel sent')
  await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='cancelled'||vscode.window.activeTextEditor?.document===doc},'keyboard Escape cancels Pick')
  assert.equal(doc.getText(),mixedText);assert.equal(doc.version,mixedVersion)
  write({step:'keyboard selection, focus-race recovery, pointer highlight, exact Worker-authorized edits and cancellation PASS'})
}

const testSpacePan=async()=>{
  const barrier=name=>until(()=>fs.existsSync(path.join(root,name)),name)
  const legacy=await open('viewport.nui'),legacyText=legacy.getText(),legacyVersion=legacy.version
  await cmd('nuinuiCAD.openCanvas')
  write({step:'legacy space pan'});await barrier('legacy-space-done')
  assert.equal(legacy.getText(),legacyText);assert.equal(legacy.version,legacyVersion)
  await cmd('workbench.action.closeAllEditors')
  const doc=await open('viewport.ts'),original=doc.getText(),version=doc.version
  await cmd('nuinuiCAD.openCanvas');const initial=await renderedAfter(0);await until(canvasActive,'TS space pan active')
  write({step:'TS space pan'});await barrier('ts-space-done')
  const moved=await observation()
  assert.equal(moved.type,'interaction')
  assert.ok(Math.abs(moved.viewport.panX-initial.viewport.panX-60)<1e-8)
  assert.ok(Math.abs(moved.viewport.panY-initial.viewport.panY-40)<1e-8)
  assert.equal(doc.getText(),original);assert.equal(doc.version,version)
  write({step:'TS capture loss'});await barrier('ts-capture-done')
  const captured=await observation()
  assert.equal(captured.type,'interaction');assert.ok(Math.abs(captured.viewport.panX-moved.viewport.panX-12)<1e-8)
  assert.ok(Math.abs(captured.viewport.panY-moved.viewport.panY-8)<1e-8)
  assert.equal(doc.getText(),original);assert.equal(doc.version,version)
  write({step:'TS native blur'});await barrier('ts-blur-done')
  const blurred=await observation()
  assert.equal(blurred.type,'interaction');assert.ok(Math.abs(blurred.viewport.panX-captured.viewport.panX-10)<1e-8)
  assert.ok(Math.abs(blurred.viewport.panY-captured.viewport.panY-6)<1e-8)
  assert.equal(doc.getText(),original);assert.equal(doc.version,version)
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const at=original.indexOf('offset(base,')+'offset('.length
  editor.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at+4))
  await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'Space Pick active')
  await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'},'Space Pick ready')
  write({step:'TS active Pick space pan'});await barrier('ts-pick-space-done')
  await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='cancelled'||vscode.window.activeTextEditor?.document===doc},'Esc cancels Pick after pan')
  assert.equal(doc.getText(),original);assert.equal(doc.version,version)
  write({step:'legacy and TS Space and middle pan, key release and Pick cancellation without source mutation PASS'})
}

const testViewportGrid=async()=>{
  const settings=()=>vscode.workspace.getConfiguration('nuinuiCAD.canvas.grid')
  const initial={enabled:true,snapEnabled:false,spacingMm:10,majorEvery:5}
  const persisted=expected=>{
    for(const [key,value] of Object.entries(expected)){
      const scope=settings().inspect(key)
      assert.equal(scope.workspaceValue,value)
      assert.equal(scope.globalValue,undefined)
    }
  }
  assert.deepEqual(vscode.workspace.workspaceFolders.map(f=>fs.realpathSync(f.uri.fsPath)),[fs.realpathSync(root)])
  persisted(initial)
  const legacy=await open('viewport.nui')
  await cmd('nuinuiCAD.openCanvas')
  const barrier=name=>until(()=>fs.existsSync(path.join(root,name)),name)
  write({step:'legacy viewport'})
  await barrier('legacy-zoom')
  write({step:'legacy viewport palette commands'})
  for(let step=1;step<=9;step++)await barrier('legacy-palette-step-'+step)
  for(let step=1;step<=16;step++)await barrier('legacy-hidden-palette-'+step)
  await barrier('legacy-viewport-palette-done')
  write({step:'legacy element alias before'})
  await barrier('legacy-element-alias-before')
  await cmd('nuinuiCAD.toggleCanvasElementNames')
  await barrier('legacy-element-alias-toggled')
  await cmd('nuinuiCAD.toggleCanvasElementNames')
  await barrier('legacy-element-alias-restored')
  persisted(initial)
  await cmd('nuinuiCAD.toggleCanvasGrid')
  await cmd('nuinuiCAD.toggleCanvasGridSnap')
  await barrier('legacy-grid')
  const toggled={...initial,enabled:false,snapEnabled:true}
  persisted(toggled)
  assert.equal(legacy.isDirty,false)
  await cmd('workbench.action.closeAllEditors')

  const doc=await open('viewport.ts'),original=doc.getText()
  await cmd('workbench.action.keepEditor')
  const preview=async()=>{
    await cmd('nuinuiCAD.openCanvas')
    const view=await renderedAfter(0)
    await until(canvasActive,'active preview')
    assert.ok(!view.diagnostic,view.diagnostic)
    assert.deepEqual(view.geometry.map(g=>g.point),[{x:3,y:4},{x:13,y:9}])
    return view
  }
  const first=await preview()
  assert.deepEqual(first.grid,toggled)
  const interaction=async(predicate,label)=>until(async()=>{
    const o=await observation()
    return o?.type==='interaction'&&predicate(o)?o:undefined
  },label)
  for(const [step,zoom] of [['reset',1],['in',1.1],['plus',1.21],['out',1.1],['fit',null]]){
    write({step:'preview '+step})
    const view=await interaction(o=>zoom===null?o.viewport.zoom>1.1:Math.abs(o.viewport.zoom-zoom)<1e-9,step)
    const fit=Math.min((view.size.width-64)/10,(view.size.height-64)/5)
    if(zoom===null)assert.deepEqual(view.viewport,{zoom:fit,panX:-8*fit,panY:6.5*fit})
    else assert.ok(view.viewport.panX===0&&view.viewport.panY===0)
  }
  await cmd('nuinuiCAD.zoomInCanvas')
  const centered=await interaction(o=>Math.abs(o.viewport.zoom-1.1*Math.min((o.size.width-64)/10,(o.size.height-64)/5))<1e-8,'zoom around center')
  assert.ok(Math.abs(centered.viewport.panX+8*centered.viewport.zoom)<1e-8)
  assert.ok(Math.abs(centered.viewport.panY-6.5*centered.viewport.zoom)<1e-8)
  write({step:'ribbon zoom out'})
  await interaction(o=>Math.abs(o.viewport.zoom-centered.viewport.zoom/1.1)<1e-8,'ribbon zoom out')
  write({step:'ribbon zoom in'})
  await interaction(o=>Math.abs(o.viewport.zoom-centered.viewport.zoom)<1e-8,'ribbon zoom in')
  write({step:'ribbon reset'})
  await interaction(o=>o.viewport.zoom===1&&o.viewport.panX===0&&o.viewport.panY===0,'ribbon reset')
  write({step:'ribbon fit'})
  await interaction(o=>Math.abs(o.viewport.zoom-centered.viewport.zoom/1.1)<1e-8,'ribbon fit')
  write({step:'ribbon zoom centered'})
  const afterRibbon=await interaction(o=>Math.abs(o.viewport.zoom-centered.viewport.zoom)<1e-8,'ribbon zoom center')
  write({step:'ribbon placement'})
  await barrier('ribbon-moved')
  write({step:'ribbon grid on'})
  await interaction(o=>o.grid.enabled,'grid on')
  write({step:'ribbon snap off'})
  await interaction(o=>!o.grid.snapEnabled,'snap off')
  write({step:'ribbon snap on'})
  await interaction(o=>o.grid.snapEnabled,'snap on')
  write({step:'configure grid'})
  const configured={enabled:true,snapEnabled:true,spacingMm:8,majorEvery:3}
  const changed=await interaction(o=>o.grid.spacingMm===8&&o.grid.majorEvery===3,'grid configuration repaint')
  assert.deepEqual(changed.viewport,afterRibbon.viewport)
  assert.equal(changed.generation,first.generation)
  assert.equal((await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='rendered').length,1)
  persisted(configured)
  await barrier('ribbon-config-done')
  write({step:'TS viewport palette commands'})
  for(let step=1;step<=10;step++)await barrier('ts-palette-step-'+step)
  for(let step=1;step<=16;step++)await barrier('ts-hidden-palette-'+step)
  await barrier('ts-viewport-palette-done')
  const restoredPalette=await interaction(o=>Math.abs(o.viewport.zoom-afterRibbon.viewport.zoom)<1e-8
    &&o.grid.enabled===configured.enabled&&o.grid.snapEnabled===configured.snapEnabled,'TS palette viewport/grid restored')
  assert.deepEqual(restoredPalette.viewport,afterRibbon.viewport)
  persisted(configured)
  const beforeAlias=restoredPalette.display
  assert.ok(beforeAlias)
  await cmd('nuinuiCAD.toggleCanvasElementNames')
  const toggledAlias=await interaction(o=>o.display?.showCanvasPointNames===!beforeAlias.showCanvasPointNames,'legacy alias actual TS point names toggle')
  assert.deepEqual(toggledAlias.display,{...beforeAlias,showCanvasPointNames:!beforeAlias.showCanvasPointNames})
  await cmd('nuinuiCAD.toggleCanvasElementNames')
  const restoredAlias=await interaction(o=>o.display?.showCanvasPointNames===beforeAlias.showCanvasPointNames,'legacy alias actual TS point names restored')
  assert.deepEqual(restoredAlias.display,beforeAlias)
  assert.equal(doc.getText(),original)
  assert.equal((await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='rendered').length,1)
  write({step:'viewport palette and legacy point-name alias actual registered routes PASS'})
  const input=vscode.window.showInputBox({prompt:'Viewport focus'})
  write({step:'grid input'})
  assert.equal(await input,'=')
  let received=''
  const emitter=new vscode.EventEmitter()
  const terminal=vscode.window.createTerminal({name:'Viewport focus',pty:{
    onDidWrite:emitter.event,open:()=>{},close:()=>{},handleInput:text=>{received+=text}
  }})
  try{
    terminal.show(false)
    await cmd('workbench.action.terminal.focus')
    write({step:'grid terminal'})
    await until(()=>received.includes('='),'terminal receives zoom key')
  }finally{terminal.dispose();emitter.dispose();await cmd('workbench.action.closePanel')}
  const ordinary=await open('plain.ts'),text=ordinary.getText()
  await until(async()=>!(await canvasActive())&&vscode.window.activeTextEditor?.document===ordinary,'ordinary TS active')
  write({step:'grid ordinary'})
  await until(()=>ordinary.getText()==='='+text,'ordinary TS receives zoom key')
  await cmd('nuinuiCAD.toggleCanvasGrid')
  persisted(configured)
  assert.deepEqual((await observation()).viewport,afterRibbon.viewport)
  await cmd('undo')
  await until(()=>!ordinary.isDirty,'ordinary TS restored')
  await cmd('workbench.action.closeAllEditors')
  const source=await open('viewport.ts')
  const view=await preview()
  assert.deepEqual(view.grid,configured)
  write({step:'ribbon restored'})
  await barrier('ribbon-restored')
  const version=source.version
  const pointer=(action,dx,dy)=>cmd('nuinuiCAD.testTsCanvasInput',{action,
    x:view.size.width/2+view.viewport.panX+(13+dx)*view.viewport.zoom+2,
    y:view.size.height/2+view.viewport.panY-(9+dy)*view.viewport.zoom})
  await pointer('dragStart',0,0)
  await pointer('dragMove',4,-3)
  const frame=await until(async()=>{const o=await observation();return o?.type==='numericDragFrame'&&o},'snapped Worker frame')
  assert.deepEqual(frame.values,{dx:13,dy:4})
  assert.equal(source.getText(),original)
  // Release across a grid boundary before another move frame.
  await pointer('dragEnd',-2,-3)
  const committed=await renderedAfter(view.generation)
  assert.deepEqual(committed.geometry.find(g=>g.path.join('.')==='tip').point,{x:8,y:8})
  assert.equal(source.getText(),original.replace('offset(base, 10, 5)','offset(base, 5, 4)'))
  assert.equal(source.version,version+1)
  write({step:'legacy and TS viewport, grid persistence, focus exclusions and snapped offset',passGeometry:true,passSource:true})
  await source.save()
  await cmd('workbench.action.closeAllEditors')
  const legacyDisplay=await open('display.nui')
  await cmd('nuinuiCAD.openCanvas')
  write({step:'legacy display initial'})
  await barrier('legacy-display-verified')
  assert.equal(legacyDisplay.isDirty,false)
  await cmd('workbench.action.closeAllEditors')
  const displaySource=await open('display.ts'),displayOriginal=displaySource.getText()
  await cmd('nuinuiCAD.openCanvas')
  const displayView=await until(async()=>{
    const o=await observation();return o?.type==='rendered'&&o.geometry.some(g=>g.path.join('.')==='loner')?o:undefined
  },'display preview')
  await until(canvasActive,'display preview focus')
  write({step:'display initial'});await barrier('display-ready')
  for(const [step,key,value] of [
    ['display names off','showCanvasPointNames',false],['display names on','showCanvasPointNames',true],
    ['display geometry on','showCanvasGeometryNames',true],['display geometry off','showCanvasGeometryNames',false],
    ['display direction on','showCanvasDirectionArrows',true],['display direction off','showCanvasDirectionArrows',false],
    ['display points off','showCanvasPoints',false]
  ]){
    write({step});await interaction(o=>o.display?.[key]===value,step)
  }
  await barrier('display-hidden')
  const center=displayView.geometry.find(g=>g.path.join('.')==='loner').point
  const position={x:displayView.size.width/2+displayView.viewport.panX+center.x*displayView.viewport.zoom,
    y:displayView.size.height/2+displayView.viewport.panY-center.y*displayView.viewport.zoom}
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'click',...position})
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path===null},'hidden point cannot receive ordinary pick')
  write({step:'display points on'});await interaction(o=>o.display?.showCanvasPoints===true,'display points on')
  await barrier('display-shown')
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'click',...position})
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='loner'},'restored point selectable')
  assert.equal(displaySource.getText(),displayOriginal);assert.equal(displaySource.isDirty,false)
  write({step:'display ribbon/actual palette, hidden point and independent names PASS'})
  await cmd('workbench.action.closeAllEditors')
  await testGlobalHiddenPointReveal()
}

const testGlobalHiddenPointReveal=async()=>{
  const barrier=name=>until(()=>fs.existsSync(path.join(root,name)),'actual global hidden Reveal '+name)
  const prefs=vscode.workspace.getConfiguration('nuinuiCAD.canvas.display')
  for(const [key,value] of [['showPoints',false],['showPointNames',false],['showGeometryNames',true],['showDirectionArrows',true]])await prefs.update(key,value,vscode.ConfigurationTarget.Workspace)
  await open('display.ts');await cmd('nuinuiCAD.openCanvas')
  await until(async()=>{const o=await observation();return o?.type==='rendered'&&o.geometry.some(g=>g.path.join('.')==='loner')},'explicit display defaults')
  await until(canvasActive,'display defaults focus')
  write({step:'display explicit defaults'})
  await barrier('display-defaults-verified')
  for(const [key,value] of [['showPoints',false],['showPointNames',false],['showGeometryNames',true],['showDirectionArrows',true]]){
    assert.equal(prefs.inspect(key).workspaceValue,value)
    assert.equal(prefs.inspect(key).globalValue,undefined)
  }
  // Reveal a point hidden by the ordinary point-display setting without
  // changing the setting or source. The real Canvas must clear it on Escape.
  const hiddenRevealDoc=await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(root,'display.ts')))
  const hiddenRevealText=hiddenRevealDoc.getText()
  const hiddenRevealEditor=await vscode.window.showTextDocument(hiddenRevealDoc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const hiddenRevealCaret=hiddenRevealDoc.positionAt(hiddenRevealText.indexOf('loner=offset')+8)
  hiddenRevealEditor.selection=new vscode.Selection(hiddenRevealCaret,hiddenRevealCaret)
  await cmd('nuinuiCAD.revealInCanvas')
  const firstReveal=await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths.length===1&&o.paths[0].join('.')==='loner'&&o.temporaryPaths?.[0]?.join('.')==='loner'&&o.selectedPaths?.length===0?o:undefined},'actual read-only hidden point Reveal')
  await until(canvasActive,'actual hidden point Reveal Canvas focus')
  write({step:'hidden point revealed'})
  await barrier('hidden-point-reveal-cleared')
  assert.equal((await cmd('nuinuiCAD.testTsCanvasCommandContext')).clearSelection,false,'temporary Reveal must not create ordinary selection')
  assert.equal(prefs.inspect('showPoints').workspaceValue,false)
  assert.equal(hiddenRevealDoc.getText(),hiddenRevealText);assert.equal(hiddenRevealDoc.isDirty,false)
  write({step:'hidden point Reveal cleared without changing display or source'})
  const again=await vscode.window.showTextDocument(hiddenRevealDoc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  again.selection=new vscode.Selection(hiddenRevealCaret,hiddenRevealCaret)
  await cmd('nuinuiCAD.revealInCanvas')
  await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.request!==firstReveal.request&&o.temporaryPaths?.[0]?.join('.')==='loner'},'fresh hidden point Reveal before display change')
  await until(canvasActive,'fresh hidden point Reveal focus')
  write({step:'hidden point revealed again for display change'})
  await barrier('hidden-point-display-change-cleared')
  assert.equal((await cmd('nuinuiCAD.testTsCanvasCommandContext')).clearSelection,false)
  assert.equal(prefs.inspect('showPoints').workspaceValue,false)
  assert.equal(prefs.inspect('showPointNames').workspaceValue,false)
  assert.equal(hiddenRevealDoc.getText(),hiddenRevealText)
  write({step:'display setting change retires temporary Reveal without persistence'})

  const hidePickDoc=await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(root,'display.ts')))
  const hidePickOriginal=hidePickDoc.getText(),editor=await vscode.window.showTextDocument(hidePickDoc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const slot=hidePickOriginal.indexOf('segment(base,tip)')+'segment('.length
  editor.selection=new vscode.Selection(hidePickDoc.positionAt(slot),hidePickDoc.positionAt(slot+4))
  await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'hidden-point Pick Canvas focus')
  const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'hidden Point available in explicitly active Pick')
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'click',x:ready.size.width/2+ready.viewport.panX+15*ready.viewport.zoom,y:ready.size.height/2+ready.viewport.panY-25*ready.viewport.zoom})
  await confirmPick(ready)
  await until(()=>hidePickDoc.getText()===hidePickOriginal.replace('segment(base,tip)','segment(loner,tip)'),'hidden point Pick source exact')
  write({step:'active Pick retains actual hidden point eligibility'})
}

const testFillDisplay=async()=>{
  const priorTabs=vscode.window.tabGroups.all.flatMap(group=>group.tabs).filter(tab=>tab.input?.viewType?.endsWith('nuinuiCAD.tsCanvas'))
  if(priorTabs.length)assert.equal(await vscode.window.tabGroups.close(priorTabs),true)
  await until(()=>panels('nuinuiCAD.tsCanvas')===0,'old synthetic Canvas surfaces closed')
  const prefs=vscode.workspace.getConfiguration('nuinuiCAD.canvas.display')
  await prefs.update('showFills',false,vscode.ConfigurationTarget.Workspace)
  const doc=await open('fill-display.ts'),original=doc.getText(),version=doc.version
  await cmd('nuinuiCAD.openCanvas')
  const view=await until(async()=>{const o=await observation();return o?.type==='rendered'&&o.geometry.some(g=>g.path.join('.')==='outline')?o:undefined},'styled fill fresh Canvas')
  await until(canvasActive,'fill Canvas active')
  const waitPixel=async(step,frame)=>{
    write({step,view:{viewport:frame.viewport,size:frame.size}})
    await until(()=>fs.existsSync(path.join(root,'visibility-'+step.replaceAll(' ','-'))),'real fill pixel '+step)
  }
  const renderedCount=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='rendered').length
  await waitPixel('fill saved default off',view)
  write({step:'fill palette ready'})
  const on=await until(async()=>{const o=await observation();return o?.type==='interaction'&&o.display.showCanvasFills?o:undefined},'registered fill ON')
  await waitPixel('fill registered command on',on)
  const off=await until(async()=>{const o=await observation();return o?.type==='interaction'&&!o.display.showCanvasFills?o:undefined},'real ribbon fill OFF')
  await waitPixel('fill real ribbon off',off)
  assert.equal(off.generation,view.generation)
  assert.equal((await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='rendered').length,renderedCount,'no new source evaluation on fill visibility')
  assert.equal(prefs.inspect('showFills').workspaceValue,false)
  assert.equal(doc.getText(),original);assert.equal(doc.version,version)
}

const testActiveLocalBlur=async(mode)=>{
  const doc=await open('drag-positional.ts'),initial=doc.getText(),version=doc.version
  const history=()=>cmd('nuinuiCAD.testTsCanvasHistory'),gate=(action,state)=>cmd('nuinuiCAD.testTsCanvasNumericStart',action,state)
  const controlled=mode.startsWith('active-terminal-')
  const modeEntry=['active-terminal-space','active-terminal-context'].includes(mode)
  await cmd('nuinuiCAD.openCanvas');const view=await renderedAfter(0);await until(canvasActive,'current active Canvas')
  write({step:'local blur seed focus'})
  await until(()=>fs.existsSync(path.join(root,'local-blur-seed-focused')),'actual initial native Canvas focus')
  const initialState=(await history()).filter(o=>o.type==='numericActivationHostState').at(-1).state
  assert.ok(initialState.active&&initialState.scope.generation===view.generation)
  if(mode.startsWith('active-terminal'))await cmd('workbench.action.terminal.focus')
  if(mode==='active-notification'){void vscode.window.showInformationMessage('Synthetic activation focus diagnostic','Keep');await cmd('notifications.focusToasts')}
  write({step:'local blur target focus',mode,initialState})
  await until(()=>fs.existsSync(path.join(root,'local-blur-observed')),'actual native workbench focus observation')
  assert.ok(await canvasActive(),'Host panel stays active while local webview loses focus')
  const before=(await history()).filter(o=>o.type==='numericActivationHostState').at(-1).state
  assert.deepEqual(before,initialState)
  const startHistory=await history(),starts=startHistory.filter(o=>o.type==='numericDragStart').length,traceCount=startHistory.filter(o=>o.type==='numericActivationTrace').length,probeCount=startHistory.filter(o=>o.type==='numericActivationOwnerObserved').length
  const point=view.geometry.find(x=>x.path.join('.')==='hand.tip').point
  if(controlled)assert.equal(await gate('hold-owner-receipt',before),0)
  try{
    write({step:'local blur direct ready',point,viewport:view.viewport,delta:{x:12,y:-8},before})
    if(controlled){
      await until(async()=>await gate('count-owner-receipt')===1&&(await history()).filter(o=>o.type==='numericActivationTrace').slice(traceCount).some(t=>t.stage==='owner-probe'),'actual moved tentative intent awaiting read-only owner receipt')
      assert.equal((await history()).filter(o=>o.type==='numericDragStart').length,starts)
      write({step:'local blur owner held'})
      if(mode==='active-terminal-revision'){
        // Actual native Source revision without moving focus or authorizing
        // a numeric edit; the preserved old receipt must become inert.
        await replace(doc,initial+'// changed active owner source\n')
        const revised=await renderedAfter(view.generation)
        assert.equal(doc.version,version+1)
        assert.equal(doc.getText(),initial+'// changed active owner source\n')
        write({step:'actual active owner source revision accepted',generation:revised.generation,version:doc.version})
        assert.equal(await gate('release-owner-receipt'),1)
        write({step:'actual old owner receipt released after revision'})
        await until(async()=>(await history()).some(o=>o.type==='numericActivationOwnerIgnored'&&o.epoch===before.epoch),'actual stale owner receipt ignored by renderer')
        write({step:'local blur owner retired'})
        await until(()=>fs.existsSync(path.join(root,'local-blur-released')),'actual native pointer release after revision')
        assert.equal((await history()).filter(o=>o.type==='numericDragStart').length,starts)
        assert.equal(doc.version,version+1);assert.equal(doc.getText(),initial+'// changed active owner source\n')
        await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===initial)
        write({step:'active owner stale revision refused',mode,before,trace:(await history()).filter(o=>o.type==='numericActivationTrace').slice(traceCount),version:doc.version})
        return
      }
      if(modeEntry){
        await until(async()=>fs.existsSync(path.join(root,'local-blur-mode-entered'))&&(await history()).filter(o=>o.type==='numericActivationTrace').slice(traceCount).some(t=>t.stage==='retired'),'actual mode entry permanently retires held intent before physical up')
        assert.equal(doc.version,version);assert.equal(doc.getText(),initial)
        assert.equal((await history()).filter(o=>o.type==='numericDragStart').length,starts)
        assert.equal(await gate('release-owner-receipt'),1)
        await until(async()=>(await history()).some(o=>o.type==='numericActivationOwnerIgnored'&&o.epoch===before.epoch),'actual old owner receipt ignored while original pointer remains held')
        assert.equal((await history()).filter(o=>o.type==='numericDragStart').length,starts)
        assert.equal(doc.version,version);assert.equal(doc.getText(),initial)
        write({step:'local blur mode receipt ignored',mode,trace:(await history()).filter(o=>o.type==='numericActivationTrace').slice(traceCount),version:doc.version})
      }
      await until(async()=>fs.existsSync(path.join(root,'local-blur-released'))&&(await history()).filter(o=>o.type==='numericActivationTrace').slice(traceCount).some(t=>t.stage==='retired'),'actual early physical release retires probe')
      assert.equal(doc.version,version);assert.equal(doc.getText(),initial)
      if(mode==='active-terminal-early-up'){
        assert.equal(await gate('release-owner-receipt'),1)
        await until(async()=>(await history()).some(o=>o.type==='numericActivationOwnerIgnored'&&o.epoch===before.epoch),'actual stale owner receipt ignored by renderer')
        write({step:'local blur owner retired'})
        await until(()=>fs.existsSync(path.join(root,'local-blur-receipt-observed')),'old reply delivered without new pointer')
        assert.equal((await history()).filter(o=>o.type==='numericDragStart').length,starts)
        assert.equal(doc.version,version)
        write({step:'active owner early release refused',mode,before,trace:(await history()).filter(o=>o.type==='numericActivationTrace').slice(traceCount),version:doc.version})
        return
      }
      assert.ok(mode==='active-terminal-newer'||modeEntry)
      write({step:'local blur newer ready'})
    }
    const observed=await until(async()=>{
      const rows=await history(),drag=rows.filter(o=>o.type==='numericDragStart').slice(starts).at(-1),trace=rows.filter(o=>o.type==='numericActivationTrace').slice(traceCount),probes=rows.filter(o=>o.type==='numericActivationOwnerObserved').slice(probeCount)
      return drag?{drag,trace,probes}:undefined
    },'actual current ordinary numeric start after same-active return')
    assert.equal(observed.drag.epoch,before.epoch);assert.equal(observed.drag.generation,view.generation)
    assert.equal(observed.drag.selected.path.join('.'),'hand.tip')
    if(mode==='active-control'){assert.deepEqual(observed.trace,[]);assert.deepEqual(observed.probes,[])}
    else if(modeEntry){
      assert.equal(observed.probes.length,2);assert.notEqual(observed.probes[0].intent,observed.probes[1].intent)
      assert.ok(observed.probes.every(p=>p.granted))
      assert.equal(observed.trace.filter(t=>t.stage==='consumed').length,1)
      assert.equal(observed.trace.filter(t=>t.stage==='retired').length,1)
    }else if(mode==='active-terminal-newer'){
      assert.equal(observed.probes.length,2);assert.notEqual(observed.probes[0].intent,observed.probes[1].intent)
      assert.ok(observed.probes.every(p=>p.granted));assert.equal(await gate('release-owner-receipt'),1)
      await until(async()=>(await history()).some(o=>o.type==='numericActivationOwnerIgnored'&&o.intent===observed.probes[0].intent),'old owner reply ignored while newer drag held')
    }else{
      assert.equal(observed.probes.length,1);assert.equal(observed.probes[0].granted,true)
      assert.deepEqual(observed.trace.map(t=>t.stage),['pending','held-move','owner-probe','owner-receipt','consumed'])
    }
    const frame=await until(async()=>{const o=await observation();return o?.type==='numericDragFrame'&&o.request===observed.drag.request&&o},'real current retained drag frame')
    const actual=frame.geometry.find(x=>x.path.join('.')==='hand.tip').point
    assert.ok(Math.abs(actual.x-point.x-12/view.viewport.zoom)<.05&&Math.abs(actual.y-point.y-8/view.viewport.zoom)<.05)
    write({step:'local blur first move',observed})
    await until(()=>fs.existsSync(path.join(root,'local-blur-final-released')),'actual released current held pointer')
    await until(()=>doc.version===version+1,'one actual ordinary current Source commit')
    assert.equal((await history()).filter(o=>o.type==='numericDragStart').length,starts+1)
    const final=await renderedAfter(view.generation);assert.deepEqual(final.geometry,frame.geometry)
    const edited=doc.getText();assert.notEqual(edited,initial)
    await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===initial)
    assert.equal(fs.readFileSync(doc.uri.fsPath,'utf8'),initial)
    write({step:'active local blur direct accepted',mode,expected:actual,observed,version:doc.version})
  }finally{await gate('discard-owner-receipt')}
}
const testNumericActivation=async()=>{
  const doc=await open('drag-positional.ts'),initial=doc.getText()
  const history=()=>cmd('nuinuiCAD.testTsCanvasHistory')
  const nativeChanges=[]
  const listener=vscode.workspace.onDidChangeTextDocument(event=>{if(event.document===doc&&event.contentChanges.length)nativeChanges.push({version:doc.version,text:doc.getText(),reason:event.reason})})
  const nativeSource=async(operation,expected)=>{
    const prior=doc.version,view=(await history()).filter(o=>o.type==='rendered').at(-1)
    await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false,preview:false})
    await until(async()=>vscode.window.activeTextEditor?.document===doc&&!(await canvasActive())&&panels('nuinuiCAD.tsCanvas')===1,'native Source focus while same visible Canvas retained')
    await cmd(operation)
    await until(()=>doc.version===prior+1&&doc.getText()===expected,'exact native '+operation)
    const restored=await renderedAfter(view.generation)
    await until(async()=>{const state=(await history()).filter(o=>o.type==='numericActivationHostState').at(-1)?.state;return state?.scope?.generation===restored.generation&&state.scope.revision===doc.version&&!state.active},'current accepted Source generation and actual inactive Canvas state')
    return restored
  }
  const cases={
    normal:['seed','direct','blank-control','held-positive','held-early-up'],
    'native-repeat':['seed','held-early-up','held-blur'],
    'fresh-blur':['seed','held-blur'],
    'fresh-revision':['seed','held-revision','successor']
  },mode=process.env.NUI_TS_ACTIVATION_CASE??'normal'
  assert.ok(cases[mode],'known fixed activation diagnostic case')
  try{
    await cmd('nuinuiCAD.openCanvas')
    let view=await renderedAfter(0)
    await until(canvasActive,'native seed Canvas active')
    for(const kind of cases[mode]){
      const label='TS activation '+kind
      const point=view.geometry.find(g=>g.path.join('.')==='hand.tip').point
      const origin={x:view.size.width/2+view.viewport.panX+point.x*view.viewport.zoom,y:view.size.height/2+view.viewport.panY-point.y*view.viewport.zoom}
      const delta={x:12,y:-8}
      const priorHistory=await history(),start=priorHistory.length,priorStarts=priorHistory.filter(o=>o.type==='numericDragStart').length,version=doc.version,changedCount=nativeChanges.length
      const inactive=(await history()).filter(o=>o.type==='numericActivationHostState').at(-1)?.state
      assert.equal(inactive.scope.generation,view.generation);assert.equal(inactive.scope.revision,version);assert.equal(inactive.active,kind==='seed')
      const gated=kind.startsWith('held-'),gate=(action,scope)=>cmd('nuinuiCAD.testTsCanvasNumericStart',action,scope)
      if(gated)assert.equal(await gate('hold-activation',inactive),0)
      write({step:label+' ready',origin,delta,viewport:view.viewport,size:view.size,geometry:view.geometry,inactive})
      if(kind==='blank-control'){
        const activation=await until(async()=>(await history()).slice(start).find(o=>o.type==='numericActivationHostState'&&o.activationFrom?.epoch===inactive.epoch&&o.state.active===true),'native blank point activates ordinary current Canvas')
        assert.equal(activation.state.scope.revision,version)
        write({step:label+' activated',activation})
      }
      if(gated){
        await until(async()=>await gate('count-activation')===1&&(await history()).slice(start).some(o=>o.type==='numericActivationTrace'&&o.stage==='held-move'),'actual moved held pointer awaiting real activation receipt')
        assert.equal((await history()).filter(o=>o.type==='numericDragStart').length,priorStarts)
        write({step:label+' held'})
        if(kind==='held-early-up'){
          await until(async()=>(await history()).slice(start).some(o=>o.type==='numericActivationTrace'&&o.stage==='retired'),'actual early pointerup retires the held intent')
          assert.equal(await gate('release-activation'),1)
        }else if(kind==='held-blur'){
          // Driver presses the real native editor-group focus chord while
          // the pointer remains held. No programmatic Canvas activation.
          write({step:label+' focus-source'})
          await until(async()=>vscode.window.activeTextEditor?.document===doc&&!(await canvasActive())&&(await history()).slice(start).some(o=>o.type==='numericActivationTrace'&&o.stage==='retired'),'actual Source focus retires held pointer')
          assert.equal(await gate('release-activation'),1)
        }else if(kind==='held-revision'){
          // Actual native document event invalidates the still-held intent
          // without focusing Source or changing Canvas pointer ownership.
          await replace(doc,initial+'// new source revision\n')
          const revised=await renderedAfter(view.generation)
          assert.equal(doc.version,version+1)
          view=revised
          assert.equal(await gate('release-activation'),1)
        }else assert.equal(await gate('release-activation'),1)
        if(kind!=='held-positive'){
          write({step:label+' retired'})
          await until(()=>fs.existsSync(path.join(root,'activation-'+kind+'-up')),'native physical pointer fully released')
          assert.equal((await history()).filter(o=>o.type==='numericDragStart').length,priorStarts)
          assert.equal(doc.version,version+(kind==='held-revision'?1:0))
          assert.equal(nativeChanges.length,changedCount+(kind==='held-revision'?1:0))
          if(kind==='held-revision')view=await nativeSource('undo',initial)
          else if(kind==='held-early-up'&&mode==='native-repeat'){
            // Discriminate native Source click from the earlier real DOM
            // focus / Host activation disagreement after showTextDocument.
            write({step:label+' click-source'})
            await until(async()=>vscode.window.activeTextEditor?.document===doc&&!(await canvasActive())&&(await history()).filter(o=>o.type==='numericActivationHostState').at(-1)?.state.active===false,'native Source click establishes inactive Canvas')
          }
          assert.equal(doc.getText(),initial)
          write({step:label+' complete',nativeWrites:nativeChanges.length-changedCount,oldStartCount:priorStarts})
          continue
        }
      }
      const frame=await until(async()=>(await history()).slice(start).findLast(o=>o.type==='numericDragFrame'&&o.generation===view.generation&&Math.abs(o.geometry?.find(g=>g.path.join('.')==='hand.tip')?.point.x-point.x-delta.x/view.viewport.zoom)<.05&&Math.abs(o.geometry?.find(g=>g.path.join('.')==='hand.tip')?.point.y-point.y+delta.y/view.viewport.zoom)<.05),'actual held first gesture frame '+kind)
      const rows=(await history()).slice(start),starts=rows.filter(o=>o.type==='numericDragStart')
      assert.equal(starts.length,1);assert.equal(starts[0].request,frame.request);assert.equal(starts[0].selected.path.join('.'),'hand.tip')
      assert.ok(!rows.some(o=>o.type==='numericDragRefused'))
      const traces=rows.filter(o=>o.type==='numericActivationTrace'),activation=rows.find(o=>o.type==='numericActivationHostState'&&o.activationFrom?.epoch===inactive.epoch)
      if(kind==='direct'||kind==='held-positive'||kind==='successor'){
        assert.equal(starts[0].epoch,inactive.epoch+1)
        assert.ok(activation?.state.active&&activation.state.scope.revision===version)
        // If the native event loop delivered the offer before pointerdown,
        // the already-active route is valid; when down won, prove the exact
        // pending -> grant -> consumed lifecycle (not a stale retry).
        if(kind==='held-positive')assert.deepEqual(traces.map(t=>t.stage),['pending','held-move','offer','consumed'])
        if(traces.length){assert.deepEqual(traces.filter(t=>t.stage!=='held-move').map(t=>t.stage),['pending','offer','consumed']);assert.equal(traces[0].epoch,inactive.epoch);assert.equal(traces.at(-1).epoch,starts[0].epoch);assert.equal(traces[0].pointerId,traces.at(-1).pointerId)}
      }else assert.equal(traces.length,0)
      assert.equal(doc.version,version);assert.equal(nativeChanges.length,changedCount)
      write({step:label+' frame',request:starts[0],activation,traces,actualPoint:frame.geometry.find(g=>g.path.join('.')==='hand.tip').point})
      await until(()=>doc.version===version+1,'one exact native Source write '+kind)
      const edited=doc.getText(),match=/offset\(base, ([^,]+), \/\* dy \*\/ ([^)]+)\)/.exec(edited)
      assert.ok(match);assert.equal(edited,initial.replace('offset(base, -18, /* dy */ 2)',match[0]))
      assert.ok(Math.abs(Number(match[1])-point.x-delta.x/view.viewport.zoom)<.05&&Math.abs(Number(match[2])-point.y+delta.y/view.viewport.zoom)<.05)
      assert.equal(nativeChanges.length,changedCount+1)
      const current=await renderedAfter(view.generation);assert.deepEqual(current.geometry,frame.geometry)
      view=await nativeSource('undo',initial)
      if(kind==='direct'){await nativeSource('redo',edited);view=await nativeSource('undo',initial)}
      assert.equal(doc.getText(),initial);assert.equal(fs.readFileSync(doc.uri.fsPath,'utf8'),initial)
      write({step:label+' complete',version:doc.version,request:starts[0].request,source:edited,nativeChanges:nativeChanges.slice(changedCount),restoredGeneration:view.generation})
    }
    write({step:'TS activation fixed native case PASS',mode})
  }finally{await cmd('nuinuiCAD.testTsCanvasNumericStart','discard-activation');listener.dispose()}
}
const testNumericEpoch=async()=>{
  const doc=await open('drag-positional.ts'),initial=doc.getText(),version=doc.version
  await cmd('nuinuiCAD.openCanvas');const view=await renderedAfter(0)
  await until(canvasActive,'actual epoch Canvas active')
  const startCount=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='numericDragStart').length
  const renderCount=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='rendered').length
  const tip=view.geometry.find(g=>g.path.join('.')==='hand.tip').point
  const start={x:view.size.width/2+view.viewport.panX+tip.x*view.viewport.zoom,y:view.size.height/2+view.viewport.panY-tip.y*view.viewport.zoom}
  const at={x:start.x+3*view.viewport.zoom,y:start.y-2*view.viewport.zoom}
  const hold=action=>cmd('nuinuiCAD.testTsCanvasNumericStart',action)
  const gesture=async count=>{
    await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragStart',...start})
    await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragMove',...at})
    await until(async()=>await hold('count')===count,'real queued start '+count)
    const rows=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='numericDragStart').slice(startCount)
    return rows.at(-1)
  }
  await hold('hold')
  try{
    const old=await gesture(1)
    assert.ok(old&&Number.isSafeInteger(old.epoch));assert.equal(old.generation,view.generation)
    assert.equal(doc.getText(),initial);assert.equal(doc.version,version)
    await cmd('workbench.action.focusFirstEditorGroup')
    await until(async()=>vscode.window.activeTextEditor?.document===doc&&!(await canvasActive())&&panels('nuinuiCAD.tsCanvas')===1,'Source temporarily active while Canvas remains open')
    await cmd('workbench.action.focusSecondEditorGroup')
    await until(canvasActive,'native Canvas reactivation')
    const fresh=await gesture(2)
    assert.ok(fresh.epoch>old.epoch);assert.equal(fresh.generation,old.generation)
    // Both messages came from the actual renderer. Release the earlier one
    // after reactivation; it must neither prepare nor cancel the newer drag.
    assert.equal(await hold('release-one'),1)
    assert.equal(doc.getText(),initial);assert.equal(doc.version,version)
    assert.ok(!(await cmd('nuinuiCAD.testTsCanvasHistory')).some(o=>o.type==='numericDragPrepared'&&o.request===old.request&&o.generation===old.generation))
    assert.equal((await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='rendered').length,renderCount)
    assert.equal(await hold('release-one'),0)
    const frame=await until(async()=>{const o=await observation();return o?.type==='numericDragFrame'&&o.request===fresh.request&&o.generation===fresh.generation&&o},'new actual pointer preparation survives obsolete start')
    await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragEnd',...at})
    await until(()=>doc.version===version+1,'fresh exact native edit')
    const text=doc.getText();assert.equal(text,initial.replace('offset(base, -18, /* dy */ 2)','offset(base, -15, /* dy */ 4)'))
    const rendered=await renderedAfter(view.generation);assert.deepEqual(rendered.geometry,frame.geometry)
    await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===initial)
    await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===text)
    write({step:'TS actual visible Canvas deactivation/reactivation retired queued start, no reevaluation or stale edit, newer real pointer and native Undo/Redo PASS'})
  }finally{await hold('release-all')}
  await cmd('workbench.action.closeAllEditors')
}

const testNumericDrag=async()=>{
  const context=()=>cmd('nuinuiCAD.testTsCanvasCommandContext')
  const exerciseFence=async(phase,doc,keys=['s','z','Shift+z','y'])=>{
    const text=doc.getText(),version=doc.version,dirty=doc.isDirty
    for(const key of keys){
      const before=await context()
      assert.equal(before.nativeEditPending,true)
      write({step:'TS native fence '+phase+' '+key})
      const after=await until(async()=>{const state=await context();return state.busyCount>before.busyCount&&state},phase+' '+key+' busy feedback')
      assert.equal(after.busyCount,before.busyCount+1)
      assert.equal(after.nativeEditPending,true)
      if(phase==='submitted')assert.equal(after.commandEvents.at(-1),'nativeBusy:binding')
      assert.equal(doc.version,version);assert.equal(doc.getText(),text);assert.equal(doc.isDirty,dirty)
    }
  }
  // Numeric drag uses a real retained certified Worker. The renderer
  // receives actual pointer events through the test-only registered input
  // seam, and the Host performs only one two-literal source transaction.
  for(const [file,originalCall,expectedCall] of [
    ['drag-positional.ts','offset(base, -18, /* dy */ 2)','offset(base, -14.25, /* dy */ -1.5)'],
    ['drag-named.ts','offset({ from: base, dx: -18, dy: /* dy */ 2 })','offset({ from: base, dx: -14.25, dy: /* dy */ -1.5 })']
  ]){
    const doc=await open(file);await cmd('nuinuiCAD.openCanvas');let view=await renderedAfter(0);assert.ok(!view.diagnostic);
    await until(canvasActive,'actual numeric drag Canvas active');
    if(file==='drag-positional.ts'){
      // Native key tests require genuine Canvas DOM focus, not merely
      // active panel state or an inner activeElement set by a test script.
      // Establish it by a real blank click before any held transaction.
      write({step:'TS native fence Canvas ready for native focus'})
      await until(()=>fs.existsSync(path.join(root,'native-fence-canvas-focused')),'actual native blank click establishes full Canvas focus')
      assert.ok(await canvasActive())
    }
    if(customHistoryPrototype)assert.deepEqual(view.geometry,dragHistoryGeometry(-18,2))
    const initial=doc.getText(),version=doc.version,beforeHistory=await cmd('nuinuiCAD.testTsCanvasHistory'),priorDragEvents=beforeHistory.filter(o=>o.type.startsWith('numericDrag')).length,priorRenders=beforeHistory.filter(o=>o.type==='rendered').length,tip=view.geometry.find(g=>g.path.join('.')==='hand.tip').point;
    const start={x:view.size.width/2+view.viewport.panX+tip.x*view.viewport.zoom,y:view.size.height/2+view.viewport.panY-tip.y*view.viewport.zoom};
    const at=(dx,dy)=>({x:start.x+dx*view.viewport.zoom,y:start.y-dy*view.viewport.zoom});
    await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragStart',...start});
    await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragMove',...at(2,-1)});
    const first=await until(async()=>{const o=await observation();return o?.type==='numericDragFrame'?o:undefined},'real first transient Worker frame');
    assert.equal((await context()).nativeEditPending,true)
    assert.deepEqual(first.trace.filter(t=>t.status==='evaluated').length,2);assert.deepEqual(first.trace.filter(t=>t.status==='reused').length,2);
    assert.equal(doc.getText(),initial);assert.equal(doc.version,version);
    await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragMove',...at(3.75,-3.5)});
    const final=await until(async()=>{const o=await observation();return o?.type==='numericDragFrame'&&Math.abs(o.values.dx+14.25)<1e-9&&Math.abs(o.values.dy+1.5)<1e-9?o:undefined},'latest transient frame');
    assert.equal(doc.getText(),initial);assert.equal(doc.version,version);
    const during=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type.startsWith('numericDrag')).slice(priorDragEvents);
    assert.equal(during.filter(o=>o.type==='numericDragStart').length,1);
    assert.equal(during.filter(o=>o.type==='numericDragPrepared').length,1,'only one compile for the entire gesture');
    assert.ok(during.filter(o=>o.type==='numericDragFrame').length>=2);
    assert.ok(!during.some(o=>o.type==='numericDragCommit'||o.type==='numericDragVerified'));
    const actualCall=expectedCall.replace('-14.25',String(final.values.dx)).replace('-1.5)',String(final.values.dy)+')').replace('-1.5 }',String(final.values.dy)+' }');
    if(file==='drag-positional.ts'){
      await cmd('nuinuiCAD.testTsCanvasHoldPick',true)
      try{
        await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragEnd',...at(3.75,-3.5)})
        await until(async()=>{const o=await observation();return o?.type==='numericDragVerified'&&o.outputs&&o.generation===view.generation&&o.request===final.request},'matching fresh verified release')
        assert.equal(doc.version,version);assert.equal(doc.getText(),initial)
        await exerciseFence('provisional',doc)
        await cmd('nuinuiCAD.testTsCanvasHoldNativeResult',true)
        await cmd('nuinuiCAD.testTsCanvasHoldPick',false)
        const receipt=await until(async()=>(await context()).heldResult,'real applyEdit result held before continuation')
        assert.equal(receipt.operation,'pointer');assert.equal(receipt.result,true)
        assert.equal(receipt.before,version);assert.equal(receipt.after,version+1)
        assert.equal(doc.getText(),initial.replace(originalCall,actualCall));assert.ok(doc.isDirty)
        await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(priorDragEvents).some(o=>
          o.type==='numericDragCommitDisplay'&&o.request===final.request&&o.generation>view.generation),'matching document change invalidated provisional drag')
        // Submitted shortcut coverage uses independently focused held
        // transactions below; no busy notice can invalidate the next key's focus.
        await cmd('workbench.action.focusFirstEditorGroup')
        await until(async()=>vscode.window.activeTextEditor?.document===doc&&!(await context()).nativeEditPending,'Source excludes held Canvas')
        assert.equal((await context()).heldResult.id,receipt.id)
        const other=await open('drag-named.ts')
        assert.notEqual(other.uri.toString(),doc.uri.toString())
        await cmd('nuinuiCAD.openCanvas');await renderedAfter(0)
        await until(async()=>await canvasActive()&&!(await context()).nativeEditPending,'other Canvas excludes the held owner')
        assert.equal((await context()).heldResult.id,receipt.id)
        const otherTab=vscode.window.tabGroups.activeTabGroup.activeTab
        assert.ok(otherTab?.input?.viewType?.endsWith('nuinuiCAD.tsCanvas'))
        assert.ok(await vscode.window.tabGroups.close(otherTab))
        await cmd('workbench.action.focusSecondEditorGroup')
        await until(async()=>vscode.window.tabGroups.activeTabGroup.activeTab?.input?.viewType?.endsWith('nuinuiCAD.tsCanvas')
          &&(await context()).nativeEditPending&&(await context()).heldResult?.id===receipt.id,'same pending owner reactivated')
        assert.equal(doc.version,version+1);assert.equal(doc.getText(),initial.replace(originalCall,actualCall))
        write({step:'Actual held native write scoped to its original Canvas; Source and other Canvas excluded'})
      }finally{
        await cmd('nuinuiCAD.testTsCanvasHoldNativeResult',false)
        await cmd('nuinuiCAD.testTsCanvasHoldPick',false)
      }
      await until(async()=>!(await context()).nativeEditPending,'native delivery releases pending')
    }else await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragEnd',...at(3.75,-3.5)});
    await until(()=>doc.getText()===initial.replace(originalCall,actualCall),'exact one source edit from numeric drag');
    assert.equal(doc.version,version+1);
    await doc.save(); // Same-fingerprint notification must not discard verified handoff.
    view=await until(async()=>{const rows=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='rendered').slice(priorRenders)
      return rows.findLast(o=>o.generation>view.generation&&JSON.stringify(o.geometry)===JSON.stringify(final.geometry))
    },'matching verified Canvas publication after native write');assert.ok(!view.diagnostic);assert.deepEqual(view.geometry,final.geometry);
    const after=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type.startsWith('numericDrag')).slice(priorDragEvents);
    assert.equal(after.filter(o=>o.type==='numericDragCommit').length,1);assert.equal(after.filter(o=>o.type==='numericDragVerified').length,1);
    const applying=after.find(o=>o.type==='numericDragCommitDisplay');assert.ok(applying,'keep verified frame through the exact native source transaction');assert.deepEqual(applying.geometry,final.geometry);
    const edited=doc.getText();
    let undone,redone
    if(visibleHistory&&file==='drag-positional.ts'){
      const beforeGeometry=dragHistoryGeometry(-18,2),afterGeometry=dragHistoryGeometry(final.values.dx,final.values.dy)
      assert.deepEqual(view.geometry,afterGeometry)
      const editedText=initial.replace(originalCall,actualCall)
      undone=await sourceVisibleUndoOrRedo(doc,'undo',()=>doc.getText()===initial,'drag',view,'a.marker',{beforeText:editedText,afterText:initial,beforeGeometry:afterGeometry,afterGeometry:beforeGeometry})
      assert.deepEqual(undone.geometry,beforeGeometry)
      redone=await sourceVisibleUndoOrRedo(doc,'redo',()=>doc.getText()===edited,'drag',undone,'a.marker',{beforeText:initial,afterText:editedText,beforeGeometry,afterGeometry})
    }else{
      await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===initial)
      await cmd('nuinuiCAD.openCanvas');undone=await renderedAfter(0);assert.deepEqual(undone.geometry.find(g=>g.path.join('.')==='hand.tip').point,tip)
      await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===edited)
      await cmd('nuinuiCAD.openCanvas');redone=await renderedAfter(0)
    }
    assert.deepEqual(redone.geometry,final.geometry);
    write({step:'actual numeric drag atomic literal edit and native Undo/Redo',file,final,redone});
    await doc.save();await cmd('workbench.action.closeAllEditors');
  }
  // Each submitted shortcut owns a distinct, natively focused transaction.
  // The busy notification may move actual focus; never restore it while a
  // native write is held, and never send the next key into the wrong owner.
  for(const [index,key] of ['s','z','Shift+z','y'].entries()){
    const doc=await open('drag-fence-'+index+'.ts'),initial=doc.getText(),version=doc.version
    await cmd('nuinuiCAD.openCanvas');const view=await renderedAfter(0);assert.ok(!view.diagnostic)
    await until(canvasActive,'actual independent submitted fence Canvas active')
    write({step:'TS native fence submitted '+key+' ready for native focus'})
    await until(()=>fs.existsSync(path.join(root,'native-fence-submitted-'+index+'-focused')),'real blank click before independent held write')
    assert.ok(await canvasActive())
    const point=view.geometry.find(g=>g.path.join('.')==='hand.tip').point
    const start={x:view.size.width/2+view.viewport.panX+point.x*view.viewport.zoom,y:view.size.height/2+view.viewport.panY-point.y*view.viewport.zoom}
    const end={x:start.x+3*view.viewport.zoom,y:start.y-2*view.viewport.zoom}
    const expected=initial.replace('offset(base, -18, /* dy */ 2)','offset(base, -15, /* dy */ 4)')
    const history=await cmd('nuinuiCAD.testTsCanvasHistory'),priorStarts=history.filter(o=>o.type==='numericDragStart').length,priorPrepares=history.filter(o=>o.type==='numericDragPrepared').length
    await cmd('nuinuiCAD.testTsCanvasHoldNativeResult',true)
    try{
      await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragStart',...start})
      await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragMove',...end})
      const frame=await until(async()=>{const o=await observation();return o?.type==='numericDragFrame'&&o.generation===view.generation&&Math.abs(o.values.dx+15)<1e-9&&Math.abs(o.values.dy-4)<1e-9&&o},'actual independent held drag before '+key)
      await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragEnd',...end})
      const receipt=await until(async()=>(await context()).heldResult,'actual one native write held before '+key)
      assert.equal(receipt.operation,'pointer');assert.equal(receipt.result,true);assert.equal(receipt.before,version);assert.equal(receipt.after,version+1)
      assert.equal(doc.getText(),expected);assert.ok(doc.isDirty)
      await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).some(o=>o.type==='numericDragCommitDisplay'&&o.request===frame.request&&o.generation>view.generation),'exact submitted frame retained before '+key)
      await exerciseFence('submitted',doc,[key])
      const after=await cmd('nuinuiCAD.testTsCanvasHistory')
      assert.equal(after.filter(o=>o.type==='numericDragStart').length,priorStarts+1)
      assert.equal(after.filter(o=>o.type==='numericDragPrepared').length,priorPrepares+1)
      assert.equal(doc.version,version+1);assert.equal(doc.getText(),expected)
      write({step:'TS native fence submitted '+key+' verified',receipt,version:doc.version})
    }finally{await cmd('nuinuiCAD.testTsCanvasHoldNativeResult',false)}
    await until(async()=>!(await context()).nativeEditPending,'independent held write owner released')
    assert.equal(doc.getText(),expected)
    await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===initial)
    assert.equal(doc.version,version+2);assert.equal(fs.readFileSync(doc.uri.fsPath,'utf8'),initial)
    await cmd('workbench.action.closeAllEditors')
  }

  // A formula/reference must never become a literal. The compiler-owned
  // argument definition supplies the native Source navigation instead.
  const expressionDoc=await open('drag-expression.ts');await cmd('nuinuiCAD.openCanvas');
  const expressionView=await renderedAfter(0);assert.ok(!expressionView.diagnostic);
  await until(canvasActive,'expression drag Canvas active');
  const expressionText=expressionDoc.getText(),expressionVersion=expressionDoc.version;
  const pointer=(view,dx=0,dy=0)=>{
    const tip=view.geometry.find(g=>g.path.join('.')==='hand.tip').point;
    return {x:view.size.width/2+view.viewport.panX+(tip.x+dx)*view.viewport.zoom,y:view.size.height/2+view.viewport.panY-(tip.y+dy)*view.viewport.zoom};
  };
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragStart',...pointer(expressionView)});
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragMove',...pointer(expressionView,4,0)});
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragEnd',...pointer(expressionView,4,0)});
  await until(()=>vscode.window.activeTextEditor?.document===expressionDoc&&expressionDoc.getText(vscode.window.activeTextEditor.selection)==='dx','unsupported numeric expression goes to definition');
  assert.equal(expressionDoc.getText(),expressionText);assert.equal(expressionDoc.version,expressionVersion);
  await cmd('workbench.action.closeAllEditors');

  const cancelDragDoc=await open('drag-positional.ts');await cmd('nuinuiCAD.openCanvas');
  const cancelView=await renderedAfter(0);assert.ok(!cancelView.diagnostic);
  await until(canvasActive,'cancellable drag Canvas active');
  const cancelText=cancelDragDoc.getText(),cancelVersion=cancelDragDoc.version;
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragStart',...pointer(cancelView)});
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragMove',...pointer(cancelView,2,4)});
  const cancelFrame=await until(async()=>{const o=await observation();return o?.type==='numericDragFrame'?o:undefined},'real movement before cancel');
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'cancel',x:0,y:0});
  await until(async()=>{const o=await observation();return o?.type==='numericDragCancelled'&&o.request===cancelFrame.request?o:undefined},'actual transient cancel');
  assert.equal((await context()).nativeEditPending,false)
  assert.equal(cancelDragDoc.getText(),cancelText);assert.equal(cancelDragDoc.version,cancelVersion);
  // Holding genuine ordinary verification makes the stale write race
  // deterministic; an intervening source edit never receives drag edits.
  await cmd('nuinuiCAD.testTsCanvasHoldPick',true);
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragStart',...pointer(cancelView)});
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragMove',...pointer(cancelView,3,2)});
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragEnd',...pointer(cancelView,3,2)});
  const heldDrag=await until(async()=>{const o=await observation();return o?.type==='numericDragVerified'&&o.outputs?o:undefined},'held actual successful drag proposal');
  const changedDrag=cancelText+'// intervening edit\n';
  await replace(cancelDragDoc,changedDrag);await cmd('nuinuiCAD.testTsCanvasHoldPick',false);
  const staleDragResult=await renderedAfter(heldDrag.generation);assert.ok(!staleDragResult.diagnostic);assert.equal(cancelDragDoc.getText(),changedDrag);
  assert.equal((await context()).nativeEditPending,false)
  assert.deepEqual(staleDragResult.geometry,cancelView.geometry);
  write({step:'actual numeric drag expression navigation, cancel and stale proposal rejection',staleDragResult});
  // Escape before any threshold motion must retire the pending pointer
  // and must not later start a certified session on move/up.
  const beforeEscape=cancelDragDoc.getText();
  const escapeStarts=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='numericDragStart').length;
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragStart',...pointer(staleDragResult)});
  await until(async()=>{const o=await observation();return o?.type==='numericDragInputProcessed'&&o.action==='dragStart'?o:undefined},'actual prethreshold pointer before Escape');
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'cancel',x:0,y:0});
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragMove',...pointer(staleDragResult,4,0)});
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragEnd',...pointer(staleDragResult,4,0)});
  await until(async()=>{const o=await observation();return o?.type==='numericDragInputProcessed'&&o.action==='dragEnd'?o:undefined},'canceled pending pointer move processed');
  assert.equal(cancelDragDoc.getText(),beforeEscape);
  assert.equal((await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='numericDragStart').length,escapeStarts);
  // Pending pointer-down has no authority across a source revision even
  // when the call site ID and literal width stay identical.
  const beforeDown=cancelDragDoc.getText();
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragStart',...pointer(staleDragResult)});
  await until(async()=>{const o=await observation();return o?.type==='numericDragInputProcessed'&&o.action==='dragStart'?o:undefined},'actual pointer down processed before revision change');
  const changedBeforeMove=beforeDown.replace(/offset\(base, -14(?=[.\d,])/u,'offset(base, -15');
  assert.notEqual(changedBeforeMove,beforeDown);assert.equal(changedBeforeMove.length,beforeDown.length);
  await replace(cancelDragDoc,changedBeforeMove);const revised=await renderedAfter(staleDragResult.generation);
  assert.ok(!revised.diagnostic);
  const priorStarts=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='numericDragStart').length;
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragMove',...pointer(staleDragResult,5,0)});
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragEnd',...pointer(staleDragResult,5,0)});
  await until(async()=>{const o=await observation();return o?.type==='numericDragInputProcessed'&&o.action==='dragEnd'&&o.generation===revised.generation?o:undefined},'old pointer movement discarded after revision');
  assert.equal(cancelDragDoc.getText(),changedBeforeMove);
  assert.equal((await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='numericDragStart').length,priorStarts);
  await cancelDragDoc.save();await cmd('workbench.action.closeAllEditors');

  // Overlapping ordinary coordinate and three offsets are distinct
  // occurrences. Only an explicitly selected editable point can move.
  const overlapDoc=await open('drag-overlap.ts');await cmd('nuinuiCAD.openCanvas');const overlap=await renderedAfter(0);
  assert.ok(!overlap.diagnostic);const overlapText=overlapDoc.getText();
  const atOverlap=(dx=0,dy=0)=>({x:overlap.size.width/2+overlap.viewport.panX+(-18+dx)*overlap.viewport.zoom,y:overlap.size.height/2+overlap.viewport.panY-(2+dy)*overlap.viewport.zoom});
  const revealPoint=async(name)=>{
    const editor=await vscode.window.showTextDocument(overlapDoc,{viewColumn:vscode.ViewColumn.One,preview:false});
    const offset=overlapDoc.getText().indexOf(name+'=')+name.length+2;
    editor.selection=new vscode.Selection(overlapDoc.positionAt(offset),overlapDoc.positionAt(offset));
    await until(async()=>vscode.window.activeTextEditor===editor&&overlapDoc.offsetAt(editor.selection.active)===offset&&(await cmd('nuinuiCAD.testTsCanvasCommandContext')).reveal===true,'exact overlap source caret/reveal context settled');
    await cmd('nuinuiCAD.revealInCanvas');await until(canvasActive,'actual overlap Reveal active');
    return until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths.length===1&&o.paths[0].join('.')===name?o:undefined},'exact overlapping source point selected');
  };
  await revealPoint('fixed');
  const fixedHistory=(await cmd('nuinuiCAD.testTsCanvasHistory')).length;
  // Reveal may Fit to the point; read actual viewport from a test interaction.
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'fit',x:0,y:0});
  const fitted=await until(async()=>{const o=await observation();return o?.type==='interaction'?o:undefined},'actual overlap viewport');
  overlap.viewport=fitted.viewport;
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragStart',...atOverlap()});
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragMove',...atOverlap(4,0)});
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragEnd',...atOverlap(4,0)});
  await until(async()=>{const o=await observation();return o?.type==='numericDragInputProcessed'&&o.action==='dragEnd'?o:undefined},'both-formula selected overlapping point gesture processed');
  await until(()=>vscode.window.activeTextEditor?.document===overlapDoc&&overlapDoc.getText(vscode.window.activeTextEditor.selection)==='-20+2','selected both-formula overlap guides to its own expression');
  const fixedEvents=(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(fixedHistory);
  assert.deepEqual(fixedEvents.filter(o=>o.type==='numericDragStart').map(o=>o.selected.path),[['fixed']]);
  assert.ok(!fixedEvents.some(o=>['numericDragPrepared','numericDragFrame','numericDragCommit','numericDragVerified'].includes(o.type)));
  assert.equal(overlapDoc.getText(),overlapText);
  await revealPoint('third');await cmd('nuinuiCAD.testTsCanvasInput',{action:'fit',x:0,y:0});
  const beforeRevealFit=await until(async()=>{const o=await observation();return o?.type==='interaction'?o:undefined},'before explicit selection change viewport');
  overlap.viewport=beforeRevealFit.viewport;
  const beforeRevealStarts=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='numericDragStart').length;
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragStart',...atOverlap()});
  await until(async()=>{const o=await observation();return o?.type==='numericDragInputProcessed'&&o.action==='dragStart'?o:undefined},'prethreshold third selected pointer');
  await revealPoint('fixed');
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragMove',...atOverlap(4,0)});
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragEnd',...atOverlap(4,0)});
  await until(async()=>{const o=await observation();return o?.type==='numericDragInputProcessed'&&o.action==='dragEnd'?o:undefined},'stale selection pointer discarded');
  assert.equal(overlapDoc.getText(),overlapText);
  assert.equal((await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='numericDragStart').length,beforeRevealStarts);
  await revealPoint('third');await cmd('nuinuiCAD.testTsCanvasInput',{action:'fit',x:0,y:0});

  const thirdFit=await until(async()=>{const o=await observation();return o?.type==='interaction'?o:undefined},'third overlap viewport');
  overlap.viewport=thirdFit.viewport;
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragStart',...atOverlap()});
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragMove',...atOverlap(4,0)});
  const thirdFrame=await until(async()=>{const o=await observation();return o?.type==='numericDragFrame'?o:undefined},'selected third overlapping offset moves');
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragEnd',...atOverlap(4,0)});
  await until(()=>overlapDoc.getText()===overlapText.replace('third=offset(base,-18,2)','third=offset(base,'+thirdFrame.values.dx+',2)'),'only exact third source occurrence edited');
  const thirdResult=await renderedAfter(overlap.generation);assert.deepEqual(thirdResult.geometry,thirdFrame.geometry);
  assert.deepEqual(thirdResult.geometry.find(g=>g.path.join('.')==='ordinary').point,{x:-18,y:2});
  assert.deepEqual(thirdResult.geometry.find(g=>g.path.join('.')==='fixed').point,{x:-18,y:2});
  const thirdText=overlapDoc.getText();
  await revealPoint('ordinary');await cmd('nuinuiCAD.testTsCanvasInput',{action:'fit',x:0,y:0});
  const ordinaryFit=await until(async()=>{const o=await observation();return o?.type==='interaction'?o:undefined},'ordinary Cartesian overlap viewport');
  overlap.viewport=ordinaryFit.viewport;
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragStart',...atOverlap()});
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragMove',...atOverlap(0,4)});
  const ordinaryFrame=await until(async()=>{const o=await observation();return o?.type==='numericDragFrame'&&o.values.dy!==2?o:undefined},'selected ordinary Cartesian overlap moves');
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragEnd',...atOverlap(0,4)});
  await until(()=>overlapDoc.getText()===thirdText.replace('ordinary=point(-18,2)','ordinary=point(-18,'+ordinaryFrame.values.dy+')'),'only exact ordinary overlapping point edited');
  const ordinaryResult=await renderedAfter(thirdResult.generation);assert.deepEqual(ordinaryResult.geometry,ordinaryFrame.geometry);
  assert.deepEqual(ordinaryResult.geometry.find(g=>g.path.join('.')==='fixed').point,{x:-18,y:2});
  write({step:'actual pending pointer revision retirement and full overlap selection',thirdResult});
  await overlapDoc.save();await cmd('workbench.action.closeAllEditors');
};

const testExpressionStep=async()=>{
  const doc=await open('expression-step.ts');await cmd('nuinuiCAD.openCanvas')
  let view=await renderedAfter(0);assert.ok(!view.diagnostic)
  const stepKey=dir=>cmd('nuinuiCAD.testTsCanvasCertifiedStep',dir)
  const select=async(formula,leaf,caret=false)=>{
    const ed=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    const text=doc.getText(),at=text.indexOf(formula)+formula.lastIndexOf(leaf)
    assert.ok(text.includes(formula)&&formula.includes(leaf))
    ed.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(caret?at:at+leaf.length))
    await until(()=>vscode.window.activeTextEditor===ed&&doc.offsetAt(ed.selection.start)===at,'exact expression leaf selection')
    return ed
  }
  const point=(name)=>view.geometry.find(item=>item.path.join('.')===name).point
  const check=async(formula,leaf,replacement,dir,name,expected,caret=false,count=1)=>{
    await select(formula,leaf,caret)
    const source=doc.getText(),at=source.indexOf(formula)+formula.lastIndexOf(leaf)
    const expectedText=source.slice(0,at)+replacement+source.slice(at+leaf.length)
    const version=doc.version,history=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
    for(let i=0;i<count;i++){await stepKey(dir);if(count>1)await new Promise(resolve=>setTimeout(resolve,40))}
    await until(()=>doc.getText()===expectedText,'one native expression Step '+name)
    assert.equal(doc.version,version+1)
    view=await renderedAfter(view.generation);assert.ok(!view.diagnostic)
    assert.deepEqual(point(name),expected)
    const events=(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history)
    assert.equal(events.filter(o=>o.type==='numericDragPrepared').length,1)
    assert.equal(events.filter(o=>o.type==='numericDragVerified'&&o.outputs).length,1)
    await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===source)
    await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===expectedText)
    await cmd('nuinuiCAD.openCanvas');view=await renderedAfter(0);assert.ok(!view.diagnostic)
    assert.deepEqual(point(name),expected)
  }
  await check('1 + 2','2','3',1,'a',{x:4,y:0},true)
  await check('3 * (/*keep*/ 2)','2','14',1,'b',{x:42,y:10},false,12)
  await check('10 - 2','2','3',1,'c',{x:7,y:20})
  await check('2 * -1','-1','0',1,'d',{x:4,y:30})
  await check('1-0','0','(-1)',-1,'e',{x:2,y:40})
  const signBefore=doc.getText(),signVersion=doc.version,signGeneration=view.generation
  const heldText=signBefore.replace('5-0','5-(-1)'),tailText=signBefore.replace('5-0','5-(-2)')
  // The test-only barrier is explicitly scoped to the active Canvas;
  // capture that owner before switching to native Source.
  await cmd('workbench.action.focusSecondEditorGroup')
  await until(async()=>(await observation())?.panelActive,'active Canvas owns test native receipt barrier')
  await cmd('nuinuiCAD.testTsCanvasHoldNativeResult',true)
  const signEditor=await select('5-0','0')
  try{
    await stepKey(-1)
    const receipt=await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).heldResult,'real expression native result held')
    assert.equal(receipt.operation,'step');assert.equal(receipt.result,true)
    assert.equal(doc.getText(),heldText);assert.equal(doc.version,signVersion+1)
    view=await renderedAfter(signGeneration);assert.deepEqual(point('h'),{x:6,y:70})
    // The actual document and accepted Canvas have advanced; the edit
    // promise is still held. Exercise the native resulting selection.
    await stepKey(-1)
    assert.equal(doc.getText(),heldText);assert.equal(doc.version,signVersion+1)
  }finally{await cmd('nuinuiCAD.testTsCanvasHoldNativeResult',false)}
  await until(()=>doc.getText()===tailText,'late expression key after native edit and accepted Canvas')
  assert.equal(doc.version,signVersion+2)
  view=await renderedAfter(view.generation);assert.deepEqual(point('h'),{x:7,y:70})
  await until(()=>signEditor.document.getText(signEditor.selection)==='-2','native selection excludes generated parentheses')
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===heldText)
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===signBefore)
  await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===heldText)
  await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===tailText)
  await cmd('nuinuiCAD.openCanvas');view=await renderedAfter(0)
  write({step:'TS expression sign parenthesis late key retained after accepted Canvas before native receipt and two native Undo/Redo'})
  await select('10 / 1','1')
  const before=doc.getText(),version=doc.version,start=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
  await stepKey(-1)
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(start).some(o=>o.type==='numericStepStatus'&&o.state==='finished without write'),'nonfinite expression motion refused')
  assert.equal(doc.getText(),before);assert.equal(doc.version,version)
  await select('variable + 2','2');await stepKey(1)
  await select('3 * (/*keep*/ 14)','4');await stepKey(1)
  await select('10 - 3','10 - 3');await stepKey(1)
  await new Promise(resolve=>setTimeout(resolve,400))
  assert.equal(doc.getText(),before);assert.equal(doc.version,version)
  await select('10 - 3','3');const zeroStart=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
  await stepKey(1);await stepKey(-1)
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(zeroStart).some(o=>o.type==='numericStepStatus'&&o.state==='finished without write'),'expression net zero')
  assert.equal(doc.getText(),before);assert.equal(doc.version,version)
  write({step:'TS expression Step exact leaf, precedence, one burst/undo/redo, invalid and net zero refusal'})
  await doc.save();await cmd('workbench.action.closeAllEditors')
}

const testNoncartExpressionStep=async()=>{
  const doc=await open('noncart-expression-step.ts');await cmd('nuinuiCAD.openCanvas')
  let view=await renderedAfter(0);assert.ok(!view.diagnostic)
  for(const [formula,leaf,next,name,x,y] of [
    ['88 + 1','1','2','anglePoint',0,10],
    ['2 + 3','3','4','distancePoint',6,0],
    ['4 + 3','3','4','stationPoint',8,0],
    ['1 + 1','1','2','ratioPoint',6,0],
  ]){
    const ed=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    const source=doc.getText(),at=source.indexOf(formula)+formula.lastIndexOf(leaf),version=doc.version
    assert.ok(source.includes(formula));ed.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at+leaf.length))
    await until(()=>vscode.window.activeTextEditor===ed&&doc.offsetAt(ed.selection.start)===at,'exact non-Cartesian leaf selection')
    const expected=source.slice(0,at)+next+source.slice(at+leaf.length),before=view
    const checkVisual=visibleHistory&&name==='anglePoint'
    if(checkVisual){
      fs.writeFileSync(path.join(root,'certified-expression-visual.json'),JSON.stringify(before))
      write({step:'TS certified expression visual ready'})
      await until(()=>fs.existsSync(path.join(root,'certified-expression-visual-started')),'actual certified Step visual observer')
    }
    await cmd('nuinuiCAD.testTsCanvasCertifiedStep',1)
    await until(()=>doc.getText()===expected,'one native non-Cartesian expression Step '+name)
    assert.equal(doc.version,version+1)
    view=await renderedAfter(view.generation);assert.ok(!view.diagnostic)
    const target=view.geometry.find(item=>item.path.join('.')===name).point
    assert.ok(Math.abs(target.x-x)<1e-8&&Math.abs(target.y-y)<1e-8,JSON.stringify(target))
    assert.deepEqual(view.geometry.filter(g=>g.path.join('.')!==name),before.geometry.filter(g=>g.path.join('.')!==name))
    if(checkVisual){
      write({step:'TS certified expression visual accepted'})
      await until(()=>fs.existsSync(path.join(root,'certified-expression-visual-done')),'actual certified Step pending bitmap')
      view=await sourceVisibleUndoOrRedo(doc,'undo',()=>doc.getText()===source,'expression',view,'fixed')
      view=await sourceVisibleUndoOrRedo(doc,'redo',()=>doc.getText()===expected,'expression',view,'fixed')
    }else{
      await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===source)
      await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===expected)
      await cmd('nuinuiCAD.openCanvas');view=await renderedAfter(0);assert.ok(!view.diagnostic)
    }
  }
  write({step:'TS non-Cartesian expression Step exact angle, distance, path station and ratio leaves, other geometry unchanged; one native edit and Undo/Redo'})
  await doc.save();await cmd('workbench.action.closeAllEditors')
}

const testTangentBezierExpressionStep=async()=>{
  const doc=await open('tangent-bezier-expression-step.ts');await cmd('nuinuiCAD.openCanvas')
  let view=await renderedAfter(0);assert.ok(!view.diagnostic)
  for(const [formula,leaf,next,name] of [
    ['88 + 1','1','2','tangentAngle'],
    ['2 + 3','3','4','tangentDistance'],
    ['80 + 5','5','6','curve'],
    ['3 + 4','4','5','curve'],
    ['260 + 5','5','6','curve'],
    ['5 + 6','6','7','curve'],
  ]){
    const ed=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    const source=doc.getText(),at=source.indexOf(formula)+formula.lastIndexOf(leaf),version=doc.version
    assert.ok(source.includes(formula));ed.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at+leaf.length))
    await until(()=>vscode.window.activeTextEditor===ed&&doc.offsetAt(ed.selection.start)===at,'exact tangent/Bezier leaf selection')
    const expected=source.slice(0,at)+next+source.slice(at+leaf.length),before=view
    await cmd('nuinuiCAD.testTsCanvasCertifiedStep',1)
    await until(()=>doc.getText()===expected,'one native tangent/Bezier expression Step '+formula)
    assert.equal(doc.version,version+1)
    view=await renderedAfter(view.generation);assert.ok(!view.diagnostic)
    const target=g=>g.path.join('.')===name
    assert.notDeepEqual(view.geometry.find(target),before.geometry.find(target))
    assert.deepEqual(view.geometry.filter(g=>!target(g)),before.geometry.filter(g=>!target(g)))
    await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===source)
    await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===expected)
    await cmd('nuinuiCAD.openCanvas');view=await renderedAfter(0);assert.ok(!view.diagnostic)
  }
  write({step:'TS tangent and endpoint Bezier exact arithmetic leaves, one native edit, unchanged unrelated geometry and Undo/Redo'})
  await doc.save();await cmd('workbench.action.closeAllEditors')
}

const testNumericStep=async()=>{
  const doc=await open('drag-named.ts');await cmd('nuinuiCAD.openCanvas')
  let view=await renderedAfter(0);assert.ok(!view.diagnostic)
  const source=doc.getText(),version=doc.version
  // In this fixture the first -18 is an unrelated constant. Select the
  // exact literal in the named offset, not the constant or field name.
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const start=source.indexOf('dx: -18')+4
  editor.selection=new vscode.Selection(doc.positionAt(start),doc.positionAt(start+3))
  await until(()=>vscode.window.activeTextEditor===editor&&editor.document.getText(editor.selection)==='-18'&&doc.offsetAt(editor.selection.start)===start,'native exact literal selection')
  await cmd('nuinuiCAD.testTsCanvasCertifiedStep',1)
  await until(()=>doc.getText()===source.replace('dx: -18','dx: -17'),'keyboard Step exact single axis write')
  assert.equal(doc.version,version+1)
  view=await renderedAfter(view.generation);assert.ok(!view.diagnostic)
  assert.deepEqual(view.geometry.find(item=>item.path.join('.')==='hand.tip').point,{x:-17,y:2})
  const later=doc.getText()
  const backAt=later.indexOf('dx: -17')+4
  const focused=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One})
  focused.selection=new vscode.Selection(doc.positionAt(backAt),doc.positionAt(backAt+3))
  await cmd('nuinuiCAD.testTsCanvasCertifiedStep',-1)
  await until(()=>doc.getText()===source,'keyboard backward shares native atomic route')
  view=await renderedAfter(view.generation);assert.ok(!view.diagnostic)
  assert.deepEqual(view.geometry.find(item=>item.path.join('.')==='hand.tip').point,{x:-18,y:2})
  const events=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='numericDragVerified'&&o.outputs)
  assert.equal(events.length,2)
  const stepKey=direction=>cmd('nuinuiCAD.testTsCanvasCertifiedStep',direction)
  const selectDx=async()=>{
    const ed=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One})
    const match=/dx: (-?\d+)/.exec(doc.getText()),at=match.index+4
    ed.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at+match[1].length))
    await until(()=>vscode.window.activeTextEditor===ed&&doc.offsetAt(ed.selection.start)===at,'same numeric literal selection')
    return ed
  }
  await selectDx()
  const burstVersion=doc.version,burstHistory=(await cmd('nuinuiCAD.testTsCanvasHistory')).length,burstStart=Date.now()
  for(let i=0;i<12;i++){await stepKey(1);await new Promise(resolve=>setTimeout(resolve,40))}
  const issuedMs=Date.now()-burstStart
  await until(()=>doc.getText()===source.replace('dx: -18','dx: -6'),'all 12 rapid inputs committed')
  const writeMs=Date.now()-burstStart
  view=await renderedAfter(view.generation)
  assert.deepEqual(view.geometry.find(item=>item.path.join('.')==='hand.tip').point,{x:-6,y:2})
  const burstEvents=(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(burstHistory)
  assert.equal(doc.version,burstVersion+1,'rapid burst is one native edit')
  assert.equal(burstEvents.filter(o=>o.type==='numericDragPrepared').length,1,'one certified transient preparation')
  assert.equal(burstEvents.filter(o=>o.type==='numericDragVerified'&&o.outputs).length,1,'one final authorization proof')
  write({step:'certified transaction internal 12-key burst measured',issuedMs,writeMs,elapsedMs:Date.now()-burstStart,finalValue:-6,docVersionDelta:doc.version-burstVersion,prepared:1,verified:1})
  await selectDx();const zeroVersion=doc.version,zeroHistory=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
  await stepKey(1);await stepKey(-1);await stepKey(-1);await stepKey(1)
  await until(async()=>{const h=(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(zeroHistory);return h.some(o=>o.type==='numericStepStatus'&&o.state==='finished without write')},'opposite keys cancel without edit')
  assert.equal(doc.version,zeroVersion);assert.equal(doc.getText(),source.replace('dx: -18','dx: -6'))
  await selectDx();await cmd('nuinuiCAD.testTsCanvasHoldPick',true)
  const lateHistory=(await cmd('nuinuiCAD.testTsCanvasHistory')).length,lateGeneration=view.generation
  await stepKey(1)
  await until(async()=>{const h=(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(lateHistory);return h.some(o=>o.type==='numericDragVerified'&&o.outputs&&o.generation===lateGeneration)},'first burst proof held')
  // A read-only inspection request during a held Step is refused, without
  // cancelling the write or triggering a replacement Canvas evaluation.
  await cmd('nuinuiCAD.showEvaluationResult')
  assert.equal(doc.getText(),source.replace('dx: -18','dx: -6'))
  assert.ok(!(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(lateHistory).some(o=>o.type==='numericStepStatus'&&o.state==='finished without write'),'inspection did not cancel the pending Step')
  await stepKey(1);await stepKey(1);await stepKey(-1);await stepKey(1)
  await cmd('nuinuiCAD.testTsCanvasHoldPick',false)
  await until(()=>doc.getText()===source.replace('dx: -18','dx: -3'),'keys received while proof held retained across exact own commit')
  view=await until(async()=>{const o=await observation();return o?.type==='rendered'&&o.generation>lateGeneration&&o.geometry?.find(item=>item.path.join('.')==='hand.tip')?.point.x===-3?o:undefined},'all late inputs reflected in final normal Canvas')
  write({step:'late keys held proof and reverse/zero batch',finalValue:-3})
  await selectDx()
  await cmd('nuinuiCAD.testTsCanvasHold',true)
  await stepKey(1)
  await until(()=>doc.getText()===source.replace('dx: -18','dx: -2'),'committed source while next Canvas publication is held')
  await stepKey(1);await stepKey(1);await stepKey(-1)
  await cmd('nuinuiCAD.testTsCanvasHold',false)
  await until(()=>doc.getText()===source.replace('dx: -18','dx: -1'),'late inputs during accepted display gap retained')
  view=await until(async()=>{const o=await observation();return o?.type==='rendered'&&o.geometry?.find(item=>item.path.join('.')==='hand.tip')?.point.x===-1?o:undefined},'late display gap final normal Canvas')
  // Longer autorepeat remains responsive while the retained Worker is
  // already evaluating. Count total source delta, intermediate frames and
  // final proof rather than relying on timing sleeps for success.
  await selectDx()
  const holdVersion=doc.version,holdHistory=(await cmd('nuinuiCAD.testTsCanvasHistory')).length,holdStart=Date.now()
  for(let i=0;i<32;i++){await stepKey(1);await new Promise(resolve=>setTimeout(resolve,50))}
  const holdIssuedMs=Date.now()-holdStart
  const movingFrames=(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(holdHistory).filter(o=>o.type==='numericDragFrame').length
  assert.ok(movingFrames>0,'actual certified preview frames arrive before hold settles')
  await until(()=>doc.getText()===source.replace('dx: -18','dx: 31'),'32 repeat inputs including sign change')
  view=await renderedAfter(view.generation)
  assert.deepEqual(view.geometry.find(item=>item.path.join('.')==='hand.tip').point,{x:31,y:2})
  assert.equal(doc.version,holdVersion+1)
  write({step:'certified transaction internal repeat measured',count:32,issuedMs:holdIssuedMs,elapsedMs:Date.now()-holdStart,movingFrames,finalValue:31,docVersionDelta:doc.version-holdVersion})
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===source.replace('dx: -18','dx: -1'))
  await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===source.replace('dx: -18','dx: 31'))
  await cmd('nuinuiCAD.openCanvas');view=await renderedAfter(0);assert.ok(!view.diagnostic)
  assert.deepEqual(view.geometry.find(item=>item.path.join('.')==='hand.tip').point,{x:31,y:2})
  await replace(doc,source);view=await renderedAfter(view.generation);assert.ok(!view.diagnostic)
  await selectDx();await cmd('nuinuiCAD.testTsCanvasHold',true)
  await stepKey(1)
  const once=source.replace('dx: -18','dx: -17')
  await until(()=>doc.getText()===once,'first native edit before competing change')
  await stepKey(1);await stepKey(1)
  const competing=once+'\n// concurrent source edit\n'
  await replace(doc,competing)
  const competingVersion=doc.version
  await cmd('nuinuiCAD.testTsCanvasHold',false)
  view=await renderedAfter(view.generation)
  assert.deepEqual(view.geometry.find(item=>item.path.join('.')==='hand.tip').point,{x:-17,y:2})
  assert.equal(doc.getText(),competing);assert.equal(doc.version,competingVersion,'late steps must not cross external revision')
  await replace(doc,source);view=await renderedAfter(view.generation);assert.ok(!view.diagnostic)
  // Invoking another actual Source command at the identical selection
  // retires a held keyboard transaction rather than committing it later.
  await selectDx();await cmd('nuinuiCAD.testTsCanvasHoldPick',true)
  const competingCommandVersion=doc.version,competingCommandGeneration=view.generation
  await stepKey(1);await stepKey(1)
  await until(async()=>{const o=await observation();return o?.type==='numericDragVerified'&&o.generation===competingCommandGeneration&&o.outputs?o:undefined},'actual keyboard proof held before competing Reveal')
  await cmd('nuinuiCAD.revealInCanvas')
  await cmd('nuinuiCAD.testTsCanvasHoldPick',false)
  view=await renderedAfter(competingCommandGeneration)
  assert.equal(doc.getText(),source);assert.equal(doc.version,competingCommandVersion,'competing Source command retires held keyboard write')
  // A real verified but held proposal must be retired when its source
  // selection changes. Do not rely on a timeout or on text inequality alone.
  const holdEditor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One})
  const heldAt=source.indexOf('dy: /* dy */ 2')+'dy: /* dy */ '.length
  holdEditor.selection=new vscode.Selection(doc.positionAt(heldAt),doc.positionAt(heldAt+1))
  await until(()=>vscode.window.activeTextEditor===holdEditor&&doc.offsetAt(holdEditor.selection.start)===heldAt,'dy literal source selection')
  await cmd('nuinuiCAD.testTsCanvasHoldPick',true)
  await cmd('nuinuiCAD.testTsCanvasCertifiedStep',1)
  const held=await until(async()=>{const o=await observation();return o?.type==='numericDragVerified'&&o.outputs?o:undefined},'actual keyboard proposal verified but held')
  const beforeCancel=doc.version
  holdEditor.selection=new vscode.Selection(doc.positionAt(0),doc.positionAt(0))
  await until(async()=>{const history=await cmd('nuinuiCAD.testTsCanvasHistory');return history.some(o=>o.type==='numericStepStatus'&&o.state==='finished without write'&&o.generation===held.generation)},'keyboard source selection retired')
  await cmd('nuinuiCAD.testTsCanvasHoldPick',false)
  assert.equal(doc.getText(),source);assert.equal(doc.version,beforeCancel)
  view=await renderedAfter(held.generation)
  write({step:'internal certified geometry Step shares actual Worker and one source write; held proof retired after selection change',view})
  const readonlyEditor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const readonlyAt=source.indexOf('dx: -18')+4
  readonlyEditor.selection=new vscode.Selection(doc.positionAt(readonlyAt),doc.positionAt(readonlyAt+3))
  await cmd('workbench.action.focusActiveEditorGroup')
  await cmd('workbench.action.files.setActiveEditorReadonlyInSession')
  await cmd('type',{text:'X'})
  assert.equal(doc.getText(),source,'stock native readonly blocks typing')
  const readonlyVersion=doc.version,historyStart=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
  await cmd('nuinuiCAD.testTsCanvasCertifiedStep',1)
  await until(async()=>doc.version!==readonlyVersion||(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(historyStart)
    .some(o=>o.type==='numericStepStatus'&&o.state==='finished without write'),'actual native read-only Step refusal or mutation')
  assert.equal(doc.getText(),source,'direct command must respect native read-only editor')
  assert.equal(doc.version,readonlyVersion)
  write({step:'native read-only command refusal'})
  await cmd('workbench.action.closeAllEditors')

  const expr=await open('drag-expression.ts');await cmd('nuinuiCAD.openCanvas')
  const expressionView=await renderedAfter(0);assert.ok(!expressionView.diagnostic)
  const expressionText=expr.getText(),exprVersion=expr.version,exprEditor=await vscode.window.showTextDocument(expr,{viewColumn:vscode.ViewColumn.One})
  const expressionAt=expressionText.indexOf(' dx, dy:')+1
  assert.equal(expressionText.slice(expressionAt,expressionAt+2),'dx')
  exprEditor.selection=new vscode.Selection(expr.positionAt(expressionAt),expr.positionAt(expressionAt+2))
  await until(()=>vscode.window.activeTextEditor===exprEditor&&expr.offsetAt(exprEditor.selection.start)===expressionAt,'actual shorthand reference selected')
  await cmd('nuinuiCAD.stepSourceValueForward')
  const def=expressionText.indexOf('const dx=')+'const '.length
  await until(()=>vscode.window.activeTextEditor?.document===expr&&expr.offsetAt(vscode.window.activeTextEditor.selection.start)===def,
    'exact source Step reference guides to definition')
  assert.equal(expr.getText(),expressionText);assert.equal(expr.version,exprVersion)
  write({step:'native Step reference definition guidance, no source mutation'})
  await cmd('workbench.action.closeAllEditors')
}
const testReturnGeometry=async()=>{
  const doc=await open('return-geometry.ts'),original=doc.getText(),version=doc.version
  const selectReturn=async()=>{
    const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    const offset=doc.getText().indexOf('return { a')+2
    editor.selection=new vscode.Selection(doc.positionAt(offset),doc.positionAt(offset))
    await until(()=>vscode.window.activeTextEditor===editor&&doc.offsetAt(editor.selection.active)===offset,'actual return caret')
    return editor
  }
  assert.equal(panels('nuinuiCAD.tsCanvas'),0)
  await selectReturn()
  write({step:'return quickpick ready'});await cmd('nuinuiCAD.addReturnGeometry')
  const edited=original.replace('return { a }','return { a, b, line }')
  write({step:'return quickpick result',history:(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='returnGeometryStatus')})
  assert.equal(doc.getText(),edited);assert.equal(doc.version,version+1)
  assert.equal(panels('nuinuiCAD.tsCanvas'),0)
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===original)
  await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===edited)
  await selectReturn()
  const cancelVersion=doc.version
  write({step:'return cancel quickpick ready'});await cmd('nuinuiCAD.addReturnGeometry')
  assert.equal(doc.getText(),edited);assert.equal(doc.version,cancelVersion)
  await selectReturn()
  write({step:'return stale quickpick ready'})
  const pending=cmd('nuinuiCAD.addReturnGeometry')
  // The test runner waits for native picker visibility then releases the
  // actual document change, not an artificial mock.
  await until(()=>fs.existsSync(path.join(root,'return-stale-ready')),'external native picker visibility')
  await replace(doc,edited+'// unrelated source change\n')
  const stale=doc.getText(),staleVersion=doc.version
  write({step:'return stale source updated'});await pending
  assert.equal(doc.getText(),stale);assert.equal(doc.version,staleVersion)
  await selectReturn()
  await cmd('workbench.action.files.setActiveEditorReadonlyInSession')
  write({step:'return readonly quickpick ready'});await cmd('nuinuiCAD.addReturnGeometry')
  assert.equal(doc.getText(),stale);assert.equal(doc.version,staleVersion)
  write({step:'actual native multiple select, cancel, stale, readonly, without Canvas'});await cmd('workbench.action.closeAllEditors')
}
const testInspection=async()=>{
  const doc=await open('inspection.ts');await cmd('nuinuiCAD.openCanvas')
  const first=await renderedAfter(0);assert.ok(!first.diagnostic,first.diagnostic)
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const original=doc.getText(),version=doc.version,offset=original.indexOf('startAngle:40-55')+'startAngle:'.length
  editor.selection=new vscode.Selection(doc.positionAt(offset),doc.positionAt(offset+5))
  await until(()=>vscode.window.activeTextEditor===editor&&doc.getText(editor.selection)==='40-55','actual selected calculation')
  // Native Source focus is a prerequisite of the physical shortcut; selecting
  // a document alone does not establish editorTextFocus after Canvas.
  await cmd('workbench.action.focusActiveEditorGroup')
  await cmd('editor.action.selectAll')
  await until(()=>vscode.window.activeTextEditor===editor&&doc.getText(editor.selection)===original,'native Source editor command routing')
  editor.selection=new vscode.Selection(doc.positionAt(offset),doc.positionAt(offset+5))
  await until(()=>doc.getText(editor.selection)==='40-55','native focused inspection selection restored')
  await until(async()=>{const c=await cmd('nuinuiCAD.testTsCanvasCommandContext');return c.reveal===true},'native evaluation result chord target')
  write({step:'inspection quickpick ready'})
  const copied=await until(async()=>{const history=await cmd('nuinuiCAD.testTsCanvasHistory');return history.find(o=>o.type==='inspectionCopied')},'actual native measurement copy')
  assert.equal(copied.copy,'-15');assert.equal(doc.getText(),original);assert.equal(doc.version,version)
  assert.equal(copied.generation,first.generation);write({step:'native signed calculation result, unchanged source and Canvas',copied})
  const selectName=async(name)=>{
    const at=original.indexOf('const '+name)+'const '.length
    editor.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at+name.length))
    await until(()=>vscode.window.activeTextEditor===editor&&doc.getText(editor.selection)===name,'actual const name selection')
  }
  await selectName('signed')
  write({step:'inspection scalar quickpick ready'});await cmd('nuinuiCAD.showEvaluationResult')
  const scalar=await until(async()=>{const h=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='inspectionCopied');return h.length===2&&h[1]},'actual unitless const copy')
  assert.equal(scalar.copy,'-15')
  await selectName('alias')
  write({step:'inspection alias quickpick ready'});await cmd('nuinuiCAD.showEvaluationResult')
  const alias=await until(async()=>{const h=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='inspectionCopied');return h.length===3&&h[2]},'actual const path alias copy')
  assert.equal(alias.copy,'(0, 0)');assert.equal(doc.getText(),original);assert.equal(doc.version,version)
  editor.selection=new vscode.Selection(doc.positionAt(offset),doc.positionAt(offset+5))
  await until(()=>doc.getText(editor.selection)==='40-55','original argument selected again')

  write({step:'inspection stale quickpick ready'});await cmd('nuinuiCAD.showEvaluationResult')
  await until(()=>fs.existsSync(path.join(root,'inspection-stale-ready')),'native inspection picker visibility')
  await replace(doc,original.replace('startAngle:40-55','startAngle:40-60'))
  const second=await renderedAfter(first.generation)
  assert.ok(!second.diagnostic)
  write({step:'inspection stale source updated'})
  await until(()=>fs.existsSync(path.join(root,'inspection-stale-accepted')),'stale native picker dismissed')
  const history=await cmd('nuinuiCAD.testTsCanvasHistory')
  assert.equal(history.filter(o=>o.type==='inspectionCopied').length,3,'old picker cannot copy after source update')
  assert.equal(doc.getText(),original.replace('startAngle:40-55','startAngle:40-60'))
  await cmd('workbench.action.closeAllEditors')
}
const testArcs=async()=>{
  const doc=await open('arc.ts'),original=doc.getText(),editor=vscode.window.activeTextEditor
  const returnAt=original.indexOf('return {')+8
  editor.selection=new vscode.Selection(doc.positionAt(returnAt),doc.positionAt(returnAt))
  await cmd('nuinuiCAD.openCanvas')
  const first=await renderedAfter(0);assert.ok(!first.diagnostic,first.diagnostic)
  const arcs=first.geometry.filter(g=>g.kind==='arc');assert.equal(arcs.length,7)
  assert.equal(arcs.find(g=>g.path.join('.')==='full').sweepAngleDeg,360)
  assert.equal(arcs.find(g=>g.path.join('.')==='cw').sweepAngleDeg,-270)
  const toScreen=(x,y)=>({x:first.size.width/2+first.viewport.panX+x*first.viewport.zoom,y:first.size.height/2+first.viewport.panY-y*first.viewport.zoom})
  for(const [x,y] of [[-40,0],[40,0],[0,-40],[0,40]]){
    const p=toScreen(x,y);assert.ok(p.x>=0&&p.y>=0&&p.x<=first.size.width&&p.y<=first.size.height,'actual full-circle fit misses a cardinal point '+JSON.stringify(p))
  }
  await until(canvasActive,'arc Canvas activation')
  const huge=arcs.find(g=>g.path.join('.')==='huge'),hugeZero=arcs.find(g=>g.path.join('.')==='hugeZero')
  assert.equal(hugeZero.startAngleDeg,1e308);assert.ok(Number.isFinite(hugeZero.presentationStartAngleDeg))
  const angle=(huge.presentationStartAngleDeg+huge.sweepAngleDeg/2)*Math.PI/180
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'click',...toScreen(huge.center.x+huge.radius*Math.cos(angle),huge.center.y+huge.radius*Math.sin(angle))})
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='huge'?o:undefined},'actual large finite angle arc hit')

  await cmd('nuinuiCAD.testTsCanvasInput',{action:'click',...toScreen(10/Math.sqrt(2),10/Math.sqrt(2))})
  const selected=await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='quarter'?o:undefined},'actual arc path hit')
  await cmd('nuinuiCAD.copyCanvasReference')
  const copied=await until(async()=>{const history=await cmd('nuinuiCAD.testTsCanvasHistory');return history.find(o=>o.type==='referenceCopyResult')},'actual arc path copy')
  assert.equal(copied.expression,'quarter')
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'click',...toScreen(20,25)})
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='via.center'?o:undefined},'exact generated through center')
  await cmd('nuinuiCAD.copyCanvasReference')
  const copiedCenter=await until(async()=>{const history=await cmd('nuinuiCAD.testTsCanvasHistory');return history.find(o=>o.type==='referenceCopyResult'&&o.request>copied.request)},'actual generated center copy')
  assert.equal(copiedCenter.expression,'via.center')
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'click',...toScreen(10/Math.sqrt(2),10/Math.sqrt(2))})
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='quarter'?o:undefined},'arc path reselected')
  await until(canvasActive,'actual Canvas focus for arc F12')
  await cmd('nuinuiCAD.goToSourceDefinitionFromCanvasShortcut')
  const callText='arc({center,radius:10,startAngle:0,endAngle:90})'
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection)===callText,'arc F12 actual definition')
  await cmd('nuinuiCAD.revealInCanvas')
  const revealed=await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths?.some(p=>p.join('.')==='quarter')?o:undefined},'exact arc Reveal')
  assert.equal(doc.getText(),original)
  write({step:'actual arc/through geometry, full bounds, signed sweep, path hit/Copy and Reveal/F12',selected,copied,copiedCenter,revealed})
  await cmd('workbench.action.closeAllEditors')
}
const testPolyline=async()=>{
  const doc=await open('polyline.ts'),original=doc.getText(),editor=vscode.window.activeTextEditor
  const returnAt=original.indexOf('return {')+8
  editor.selection=new vscode.Selection(doc.positionAt(returnAt),doc.positionAt(returnAt))
  await cmd('nuinuiCAD.openCanvas')
  const first=await renderedAfter(0);assert.ok(!first.diagnostic,first.diagnostic)
  const polys=first.geometry.filter(g=>g.kind==='polyline');assert.equal(polys.length,3)
  assert.equal(polys.find(g=>g.path.join('.')==='boundary').segments.length,2)
  assert.equal(polys.find(g=>g.path.join('.')==='open').length,40)
  assert.equal(polys.find(g=>g.path.join('.')==='closed').segments.length,3)
  const toScreen=(x,y)=>({x:first.size.width/2+first.viewport.panX+x*first.viewport.zoom,y:first.size.height/2+first.viewport.panY-y*first.viewport.zoom})
  for(const [x,y] of [[0,0],[20,20],[-40,-40],[-20,-20]]){
    const p=toScreen(x,y);assert.ok(p.x>=0&&p.y>=0&&p.x<=first.size.width&&p.y<=first.size.height,'polyline bounds missing '+JSON.stringify(p))
  }
  await until(canvasActive,'polyline Canvas activation')
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'click',...toScreen(-30,-30)})
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='closed'?o:undefined},'actual closing edge hit')
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'click',...toScreen(20,10)})
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='open'?o:undefined},'actual open edge hit')
  await cmd('nuinuiCAD.copyCanvasReference')
  const copied=await until(async()=>{const history=await cmd('nuinuiCAD.testTsCanvasHistory');return history.find(o=>o.type==='referenceCopyResult')},'actual polyline path copy')
  assert.equal(copied.expression,'open')
  await until(canvasActive,'polyline F12 focus');await cmd('nuinuiCAD.goToSourceDefinitionFromCanvasShortcut')
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection)==='polyline([a,b,c])','polyline F12 actual definition')
  await cmd('nuinuiCAD.revealInCanvas')
  const revealed=await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths?.some(p=>p.join('.')==='open')?o:undefined},'exact polyline Reveal')
  assert.equal(doc.getText(),original)
  write({step:'real polyline geometry, full bounds, closing edge hit, Copy, Reveal/F12',copied,revealed})
  await cmd('workbench.action.closeAllEditors')
}
const testReverse=async()=>{
  const doc=await open('reverse.ts'),original=doc.getText(),editor=vscode.window.activeTextEditor
  const returnAt=original.indexOf('return {')+8
  editor.selection=new vscode.Selection(doc.positionAt(returnAt),doc.positionAt(returnAt))
  await cmd('nuinuiCAD.openCanvas')
  const first=await renderedAfter(0);assert.ok(!first.diagnostic,first.diagnostic)
  const byName=name=>first.geometry.find(g=>g.path.join('.')===name)
  assert.deepEqual(byName('flipped').start,{x:20,y:0})
  assert.deepEqual(byName('flipped').end,{x:0,y:0})
  assert.equal(byName('cw').sweepAngleDeg,-90)
  assert.equal(byName('closed').segments.length,3)
  const allowance=byName('flippedAllowance')
  assert.equal(allowance.kind,'offsetLine')
  assert.deepEqual(allowance.start,{x:20,y:47});assert.deepEqual(allowance.end,{x:0,y:47})
  assert.equal(allowance.length,20)
  const toScreen=(x,y)=>({x:first.size.width/2+first.viewport.panX+x*first.viewport.zoom,y:first.size.height/2+first.viewport.panY-y*first.viewport.zoom})
  await until(canvasActive,'reverse Canvas activation')
  for(const [name,x,y] of [['closed',-30,-30],['cw',40+Math.SQRT1_2*10,Math.SQRT1_2*10],['flipped',10,0]]){
    await cmd('nuinuiCAD.testTsCanvasInput',{action:'click',...toScreen(x,y)})
    await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')===name?o:undefined},'reversed path hit '+name)
  }
  await cmd('nuinuiCAD.copyCanvasReference')
  const copied=await until(async()=>{const history=await cmd('nuinuiCAD.testTsCanvasHistory');return history.find(o=>o.type==='referenceCopyResult')},'actual reverse path copy')
  assert.equal(copied.expression,'flipped')
  await until(canvasActive,'reverse F12 focus');await cmd('nuinuiCAD.goToSourceDefinitionFromCanvasShortcut')
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection)==='reverse(line)','reverse F12 actual definition')
  await cmd('nuinuiCAD.revealInCanvas')
  const revealed=await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths?.some(p=>p.join('.')==='flipped')?o:undefined},'exact reverse Reveal')
  const offsetEditor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  offsetEditor.selection=new vscode.Selection(doc.positionAt(returnAt),doc.positionAt(returnAt))
  await until(()=>vscode.window.activeTextEditor===offsetEditor&&doc.offsetAt(offsetEditor.selection.active)===returnAt,'actual in-scope offset reference destination')
  await cmd('workbench.action.focusSecondEditorGroup')
  await until(canvasActive,'reversed offset Canvas activation')
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'fit',x:0,y:0})
  const fitted=await until(async()=>{const o=await observation();return o?.type==='interaction'?o:undefined},'actual restored fit viewport')
  first.viewport=fitted.viewport
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'click',...toScreen(10,47)})
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='flippedAllowance'?o:undefined},'reversed offset hit')
  await cmd('nuinuiCAD.copyCanvasReference')
  const copiedOffset=await until(async()=>{const history=await cmd('nuinuiCAD.testTsCanvasHistory');return history.find(o=>o.type==='referenceCopyResult'&&o.expression==='flippedAllowance')},'reversed offset reference copy')
  await until(canvasActive,'reversed offset F12 focus');await cmd('nuinuiCAD.goToSourceDefinitionFromCanvasShortcut')
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection)==='reverse(allowance)','reversed offset exact F12')
  await cmd('nuinuiCAD.revealInCanvas')
  const revealedOffset=await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths?.some(p=>p.join('.')==='flippedAllowance')?o:undefined},'exact reversed offset Reveal')
  assert.equal(doc.getText(),original)
  write({step:'real reversed segments, arcs, closed paths and offset, hit, Copy, Reveal/F12',copied,revealed,copiedOffset,revealedOffset})
  await cmd('workbench.action.closeAllEditors')
}
const testJoin=async()=>{
  const doc=await open('join.ts'),original=doc.getText(),editor=vscode.window.activeTextEditor
  const returnAt=original.indexOf('return {')+8
  editor.selection=new vscode.Selection(doc.positionAt(returnAt),doc.positionAt(returnAt))
  await cmd('nuinuiCAD.openCanvas')
  const first=await renderedAfter(0);assert.ok(!first.diagnostic,first.diagnostic)
  const joined=first.geometry.find(g=>g.path.join('.')==='joined')
  assert.deepEqual(joined.segments.map(s=>s.kind),['line','arc','bezier'])
  assert.equal(joined.segments[1].sweepAngleDeg,90)
  assert.equal(first.geometry.find(g=>g.path.join('.')==='closed').closed,true)
  const toScreen=(x,y)=>({x:first.size.width/2+first.viewport.panX+x*first.viewport.zoom,y:first.size.height/2+first.viewport.panY-y*first.viewport.zoom})
  await until(canvasActive,'joined Canvas activation')
  for(const [name,x,y] of [['closed',-30,-30],['joined',Math.SQRT1_2*10,10-Math.SQRT1_2*10],['joined',20,10]]){
    await cmd('nuinuiCAD.testTsCanvasInput',{action:'click',...toScreen(x,y)})
    await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')===name?o:undefined},'actual joined primitive hit '+name)
  }
  write({step:'joined copy chord ready'})
  const copied=await until(async()=>{const history=await cmd('nuinuiCAD.testTsCanvasHistory');return history.find(o=>o.type==='referenceCopyResult')},'actual joined path copy')
  assert.equal(copied.expression,'joined')
  await until(canvasActive,'joined F12 focus');write({step:'joined F12 chord ready'})
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection)==='join([line,curve,tail])','joined F12 actual definition')
  await cmd('nuinuiCAD.revealInCanvas')
  const revealed=await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths?.some(p=>p.join('.')==='joined')?o:undefined},'exact joined Reveal')
  assert.equal(doc.getText(),original)
  write({step:'real joined mixed and closed paths, arc/Bezier hit, Copy, Reveal/F12',copied,revealed})
  await cmd('workbench.action.closeAllEditors')
}
const testOffsetLine=async()=>{
  const doc=await open('offset-line.ts'),original=doc.getText()
  await cmd('nuinuiCAD.openCanvas')
  const first=await renderedAfter(0);assert.ok(!first.diagnostic)
  const offset=first.geometry.find(g=>g.path.join('.')==='gap')
  assert.equal(offset.kind,'offsetLine');assert.equal(first.warnings.length,2)
  const gap=offset.segments.slice(1).map((s,i)=>({a:offset.segments[i].end,b:s.start,d:Math.hypot(s.start.x-offset.segments[i].end.x,s.start.y-offset.segments[i].end.y)})).sort((a,b)=>b.d-a.d)[0]
  assert.ok(gap.d>100)
  const click=(x,y,view=first)=>cmd('nuinuiCAD.testTsCanvasInput',{action:'click',x:view.size.width/2+view.viewport.panX+x*view.viewport.zoom,y:view.size.height/2+view.viewport.panY-y*view.viewport.zoom})
  await until(canvasActive,'offset Canvas focus')
  // Gap midpoint is over 60mm from every genuine primitive in this native
  // fixture; a fabricated chord would select the offset here.
  await click((gap.a.x+gap.b.x)/2,(gap.a.y+gap.b.y)/2)
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path===null?o:undefined},'native disconnected gap not selectable')
  const s=offset.segments.find(s=>s.kind==='bezier')
  assert.ok(s)
  const mid={x:(s.start.x+3*s.control1.x+3*s.control2.x+s.end.x)/8,y:(s.start.y+3*s.control1.y+3*s.control2.y+s.end.y)/8}
  await click(mid.x,mid.y)
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='gap'?o:undefined},'actual offset primitive hit')
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  // Both actual calls change revision; stale warnings must not survive.
  assert.equal(await editor.edit(b=>b.replace(new vscode.Range(doc.positionAt(0),doc.positionAt(original.length)),original.replaceAll('65','0'))),true)
  const next=await renderedAfter(first.generation)
  assert.ok(!next.diagnostic);assert.equal(next.warnings,undefined)
  const joinedText=original.replace('bezier,offsetLine}', 'bezier,offsetLine,join}').replace('return {gap}', 'const joined=join([gap])\n  return {joined}')
  assert.notEqual(joinedText,original)
  assert.equal(await editor.edit(b=>b.replace(new vscode.Range(doc.positionAt(0),doc.positionAt(doc.getText().length)),joinedText)),true)
  const joinedView=await renderedAfter(next.generation)
  const joined=joinedView.geometry.find(g=>g.path.join('.')==='joined')
  assert.equal(joined.kind,'joinedPath');assert.equal(joined.offsetDerived,true)
  assert.deepEqual(joined.segments,offset.segments);assert.equal(joined.length,offset.length)
  const use=joinedText.indexOf('return {joined}')+'return {'.length
  editor.selection=new vscode.Selection(doc.positionAt(use),doc.positionAt(use))
  await cmd('workbench.action.focusSecondEditorGroup')
  await until(canvasActive,'joined offset Canvas focus')
  await click(mid.x,mid.y,joinedView)
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='joined'?o:undefined},'joined primitive hit')
  await click((gap.a.x+gap.b.x)/2,(gap.a.y+gap.b.y)/2,joinedView)
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path===null?o:undefined},'joined gap not selectable')
  await click(mid.x,mid.y,joinedView)
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='joined'?o:undefined},'joined primitive selected for source round trip')
  await cmd('nuinuiCAD.copyCanvasReference')
  const copied=await until(async()=>{const h=await cmd('nuinuiCAD.testTsCanvasHistory');return h.find(o=>o.type==='referenceCopyResult'&&o.expression==='joined')},'actual joined-offset Copy Reference')
  assert.equal(copied.expression,'joined')
  await until(canvasActive,'joined-offset F12 focus')
  await cmd('nuinuiCAD.goToSourceDefinitionFromCanvasShortcut')
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection)==='join([gap])','joined-offset F12 actual definition')
  await cmd('nuinuiCAD.revealInCanvas')
  await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths?.some(p=>p.join('.')==='joined')?o:undefined},'actual joined-offset Reveal')
  assert.equal(doc.getText(),joinedText)
  write({step:'actual offset-derived joined geometry, no fabricated gap hit, Copy/F12/Reveal',passGeometry:true,passSource:true})
  const splitText=joinedText.replace('offsetLine,join}', 'offsetLine,join,split}')
    .replace('return {joined}', 'const pieces=split(joined,point('+mid.x+','+mid.y+'))\n  return {pieces}')
  const active=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  assert.ok(await active.edit(b=>b.replace(new vscode.Range(doc.positionAt(0),doc.positionAt(joinedText.length)),splitText)))
  const halves=await renderedAfter(joinedView.generation)
  const parts=halves.geometry.filter(g=>g.path.length===2&&g.path[0]==='pieces'&&(g.path[1]==='near'||g.path[1]==='far'))
  assert.equal(parts.length,2)
  assert.ok(parts.every(p=>p.kind==='joinedPath'&&p.offsetDerived&&p.measurement))
  assert.ok(parts.some(p=>p.segments.slice(1).some((s,i)=>Math.hypot(s.start.x-p.segments[i].end.x,s.start.y-p.segments[i].end.y)>100)))
  await cmd('workbench.action.focusSecondEditorGroup')
  await until(canvasActive,'measured joined offset Canvas focus')
  await click((gap.a.x+gap.b.x)/2,(gap.a.y+gap.b.y)/2,halves)
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path===null?o:undefined},'split joined gap not selectable')
  write({step:'measured joined halves preserve the unselectable gap',passGeometry:true})
  write({step:'actual native offset geometry, two visible/hidden warning receipts, no gap hit, actual primitive hit, warning retirement after edit',passGeometry:true,passWarnings:true})
  await cmd('workbench.action.closeAllEditors')
}
const testEndpointProcessing=async()=>{
  const doc=await open('endpoint-processing.ts'),original=doc.getText()
  await cmd('nuinuiCAD.openCanvas');const first=await renderedAfter(0);assert.ok(!first.diagnostic)
  const pathOf=(view,name)=>view.geometry.find(g=>g.path.join('.')===name)
  const check=(view,x,lower)=>{
    const a=pathOf(view,'pair.first'),b=pathOf(view,'pair.second'),c=pathOf(view,'pair.intersection'),d=pathOf(view,'moved')
    assert.equal(a.kind,'segment');assert.equal(b.kind,'segment');assert.equal(d.kind,'segment');assert.equal(c.kind,'point')
    assert.deepEqual(a.end,{x,y:0});assert.deepEqual(b.start,{x,y:0});assert.deepEqual(c.point,{x,y:0})
    assert.deepEqual(d.end,{x:lower,y:-15})
    const arc=pathOf(view,'rounded.arc')
    assert.equal(arc.kind,'arc')
    assert.deepEqual(arc.center,{x:-10,y:-6})
    assert.deepEqual(arc.start,pathOf(view,'rounded.first').end)
    assert.deepEqual(arc.end,pathOf(view,'rounded.second').start)
    assert.equal(arc.sweepAngleDeg,90)
    assert.ok(Math.abs(arc.length-2*Math.PI)<1e-9)
    assert.ok(!JSON.stringify(view.geometry).includes('nativeRef')&&!JSON.stringify(view.geometry).includes('certificate'))
  }
  check(first,6,12)
  const source=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One})
  const endpoint=original.indexOf("'end',guide")
  source.selection=new vscode.Selection(doc.positionAt(endpoint),doc.positionAt(endpoint+5))
  write({step:'edge endpoint quickpick ready'});await cmd('nuinuiCAD.showEvaluationResult')
  const inspected=await until(async()=>{const h=await cmd('nuinuiCAD.testTsCanvasHistory');return h.find(o=>o.type==='inspectionCopied'&&o.copy==='end')},'actual endpoint string inspection')
  assert.equal(inspected.copy,'end');assert.equal(doc.getText(),original)
  const click=(view,x,y)=>cmd('nuinuiCAD.testTsCanvasInput',{action:'click',x:view.size.width/2+view.viewport.panX+x*view.viewport.zoom,y:view.size.height/2+view.viewport.panY-y*view.viewport.zoom})
  // Select actual distinct edges away from their shared intersection.
  source.selection=new vscode.Selection(doc.positionAt(original.indexOf('return {')+8),doc.positionAt(original.indexOf('return {')+8))
  await cmd('nuinuiCAD.openCanvas');await until(canvasActive,'endpoint Canvas active')
  const initial=await until(async()=>{const o=await observation();return o?.type==='rendered'&&o.geometry?.some(g=>g.path.join('.')==='pair.first')?o:undefined},'endpoint Canvas rendered')
  for(const [owner,member,x,y] of [
    ['pair','first',3,0],['pair','second',6,6],['rounded','first',-14,-10],
    ['rounded','second',-6,1],['rounded','arc',-10+Math.sqrt(8),-6-Math.sqrt(8)]
  ]){
    const expression=owner+'.'+member
    const definition=owner==='pair'?"edge(source,'end',guide,'start')":"corner(hem,'end',side,'start',4)"
    const useEditor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    const pos=original.indexOf('return {')+8;useEditor.selection=new vscode.Selection(doc.positionAt(pos),doc.positionAt(pos))
    await cmd('nuinuiCAD.openCanvas');await until(canvasActive,'edge use-site Canvas focus')
    await until(async()=>{const o=await observation();return o?.type==='rendered'&&o.geometry?.some(g=>g.path.join('.')===expression)?o:undefined},'current edge geometry')
    await cmd('nuinuiCAD.testTsCanvasInput',{action:'fit',x:0,y:0})
    const fitted=await until(async()=>{const o=await observation();return o?.type==='interaction'?o:undefined},'current full endpoint viewport')
    await click({...initial,viewport:fitted.viewport,size:fitted.size},x,y)
    await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')===expression?o:undefined},'actual '+expression+' hit')
    await cmd('nuinuiCAD.copyCanvasReference')
    await until(async()=>{const rows=await cmd('nuinuiCAD.testTsCanvasHistory');return rows.some(o=>o.type==='referenceCopyResult'&&o.expression===expression)},'actual '+expression+' copy')
    await until(canvasActive,'edge F12 focus')
    await cmd('nuinuiCAD.goToSourceDefinitionFromCanvasShortcut')
    await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection)===definition,expression+' F12 exact call')
    await cmd('nuinuiCAD.revealInCanvas')
    await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths?.some(p=>p.join('.')===expression)?o:undefined},'edge member Reveal')
    await until(canvasActive,'edge Canvas after Reveal')
  }
  const revealEditor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One})
  const witnessOffset=original.indexOf('pair.intersection')+'pair.inter'.length
  revealEditor.selection=new vscode.Selection(doc.positionAt(witnessOffset),doc.positionAt(witnessOffset))
  await cmd('nuinuiCAD.revealInCanvas')
  const witness=await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths?.some(p=>['pair.intersection','witness'].includes(p.join('.')))?o:undefined},'exact coincident intersection Reveal')
  assert.ok(witness.paths.every(p=>['pair.intersection','witness'].includes(p.join('.'))),'no same-coordinate sibling endpoint revealed')
  await until(canvasActive,'intersection Canvas active')
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'fit',x:0,y:0})
  await until(async()=>{const o=await observation();return o?.type==='interaction'?o:undefined},'full Canvas before path repick')
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One})
  const slot=original.indexOf("guide,'start'")+2
  editor.selection=new vscode.Selection(doc.positionAt(slot),doc.positionAt(slot))
  await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'edge second operand Canvas')
  const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'edge second path pick ready')
  await click(ready,8,6)
  await confirmPick(ready)
  const repicked=original.replace("edge(source,'end',guide,'start')","edge(source,'end',otherGuide,'start')")
  await until(()=>doc.getText()===repicked,'edge second operand exact write')
  const next=await renderedAfter(initial.generation);check(next,8,12)
  const editor2=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One})
  const target=repicked.indexOf("target)")+2;editor2.selection=new vscode.Selection(doc.positionAt(target),doc.positionAt(target))
  await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'extendTrim point Canvas')
  const ready2=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'extendTrim target pick ready')
  await click(ready2,14,-15)
  await confirmPick(ready2)
  const finished=repicked.replace("extendTrim(lowerSource,'end',target)","extendTrim(lowerSource,'end',alternative)")
  await until(()=>doc.getText()===finished,'extendTrim exact target write')
  const final=await renderedAfter(next.generation);check(final,8,14)
  const cornerEditor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One})
  const side=finished.indexOf("side,'start',4")+2
  cornerEditor.selection=new vscode.Selection(doc.positionAt(side),doc.positionAt(side))
  await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'corner second operand Canvas')
  const ready3=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'corner second path pick ready')
  await click(ready3,-4,2)
  await confirmPick(ready3)
  const rounded=finished.replace("corner(hem,'end',side,'start',4)","corner(hem,'end',alternateSide,'start',4)")
  await until(()=>doc.getText()===rounded,'corner exact second operand write')
  const changed=await renderedAfter(final.generation)
  assert.deepEqual(pathOf(changed,'rounded.arc').center,{x:-8,y:-6})
  assert.deepEqual(pathOf(changed,'rounded.arc').start,pathOf(changed,'rounded.first').end)
  assert.deepEqual(pathOf(changed,'rounded.arc').end,pathOf(changed,'rounded.second').start)
  write({step:'endpoint inspection, edge and corner hit/Copy/F12/Reveal and exact edge/extendTrim/corner source repick',passGeometry:true,passSource:true})
  await cmd('workbench.action.closeAllEditors')
}
const testOffsetSource=async()=>{
  const doc=await open('offset-source.ts'),original=doc.getText()
  await cmd('nuinuiCAD.openCanvas');const first=await renderedAfter(0);assert.ok(!first.diagnostic)
  const pathOf=(view,name)=>view.geometry.find(g=>g.path.join('.')===name)
  const initial=pathOf(first,'outline')
  assert.equal(initial.kind,'offsetLine')
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const side=original.indexOf("side:'right'")+"side:".length
  editor.selection=new vscode.Selection(doc.positionAt(side),doc.positionAt(side+7))
  write({step:'offset side quickpick ready'});await cmd('nuinuiCAD.showEvaluationResult')
  const inspected=await until(async()=>{const h=await cmd('nuinuiCAD.testTsCanvasHistory');return h.find(o=>o.type==='inspectionCopied')},'actual offset side report')
  assert.equal(inspected.copy,'right');assert.equal(doc.getText(),original)
  const slot=original.indexOf('offsetLine([first,second')+'offsetLine([first,se'.length
  editor.selection=new vscode.Selection(doc.positionAt(slot),doc.positionAt(slot))
  await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'offset input Canvas focus')
  const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'offset Path slot ready')
  const click=(view,x,y)=>cmd('nuinuiCAD.testTsCanvasInput',{action:'click',x:view.size.width/2+view.viewport.panX+x*view.viewport.zoom,y:view.size.height/2+view.viewport.panY-y*view.viewport.zoom})
  await click(ready,12.5,5)
  await confirmPick(ready)
  const edited=original.replace('offsetLine([first,second]','offsetLine([first,alternative]')
  await until(()=>doc.getText()===edited,'offset repick exact source edit')
  const next=await renderedAfter(first.generation)
  assert.ok(!next.diagnostic);assert.notDeepEqual(pathOf(next,'outline'),initial)
  for(const name of ['first','second','alternative'])assert.deepEqual(pathOf(next,name),pathOf(first,name))
  const source=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false}),pos=edited.indexOf('return {')+8
  source.selection=new vscode.Selection(doc.positionAt(pos),doc.positionAt(pos))
  await cmd('nuinuiCAD.openCanvas');await until(canvasActive,'offset result Canvas focus')
  const view=await until(async()=>{const o=await observation();return o?.type==='rendered'&&o.geometry?.some(g=>g.path.join('.')==='outline')?o:undefined},'current offset result')
  const s=pathOf(view,'outline').segments[0]
  assert.equal(s.kind,'line')
  await click(view,(s.start.x+s.end.x)/2,(s.start.y+s.end.y)/2)
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='outline'?o:undefined},'actual offset result hit')
  await cmd('nuinuiCAD.copyCanvasReference')
  const copied=await until(async()=>{const h=await cmd('nuinuiCAD.testTsCanvasHistory');return h.find(o=>o.type==='referenceCopyResult'&&o.expression==='outline')},'offset copy')
  assert.equal(copied.expression,'outline')
  await until(canvasActive,'offset F12 focus');await cmd('nuinuiCAD.goToSourceDefinitionFromCanvasShortcut')
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection).startsWith('offsetLine([first,alternative]'),'offset F12 actual source')
  await cmd('nuinuiCAD.revealInCanvas')
  await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths?.some(p=>p.join('.')==='outline')?o:undefined},'offset exact Reveal')
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===original)
  await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===edited)
  write({step:'actual offset source slot repick, exact other sources, side inspection, result hit/Copy/F12/Reveal/Undo/Redo',passGeometry:true,passSource:true})
  await cmd('workbench.action.closeAllEditors')
}
const testSplitGeometry=async()=>{
  const doc=await open('split-geometry.ts'),original=doc.getText()
  await cmd('nuinuiCAD.openCanvas')
  const first=await renderedAfter(0);assert.ok(!first.diagnostic)
  const check=(rendered,x,y)=>{
    const near=rendered.geometry.find(g=>g.path.join('.')==='halves.near')
    const far=rendered.geometry.find(g=>g.path.join('.')==='halves.far')
    assert.equal(near.kind,'bezier');assert.equal(far.kind,'bezier')
    assert.equal(near.segments.length,1);assert.equal(far.segments.length,1)
    const a=near.segments[0].end,b=far.segments[0].start
    for(const p of [a,b])assert.ok(Math.abs(p.x-x)<1e-9&&Math.abs(p.y-y)<1e-9,JSON.stringify(p))
  }
  check(first,6,3)
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const slot=original.indexOf('split(source,cut')+'split(source,cu'.length
  editor.selection=new vscode.Selection(doc.positionAt(slot),doc.positionAt(slot))
  await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'split cut Canvas')
  const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'split input ready')
  const click=(view,x,y)=>cmd('nuinuiCAD.testTsCanvasInput',{action:'click',x:view.size.width/2+view.viewport.panX+x*view.viewport.zoom,y:view.size.height/2+view.viewport.panY-y*view.viewport.zoom})
  await click(ready,8,8/3)
  await confirmPick(ready)
  await until(()=>doc.getText().includes('split(source,alternative)'),'actual cut selection written')
  const next=await renderedAfter(first.generation);assert.ok(!next.diagnostic);check(next,8,8/3)
  const pos=doc.getText().indexOf('return {')+8;editor.selection=new vscode.Selection(doc.positionAt(pos),doc.positionAt(pos))
  await cmd('nuinuiCAD.openCanvas');await until(canvasActive,'split geometry Canvas focus')
  const displayed=await until(async()=>{const o=await observation();return o?.type==='rendered'&&o.geometry?.find(g=>g.path.join('.')==='halves.far')?.segments[0]?.start?.x>7?o:undefined},'current split geometry')
  for(const [half,x,y] of [['near',2,5/3],['far',10,5/3]]){
    // Copy is a lexical query at the current Source cursor. F12 moved
    // it back before the pair initialization, so restore a valid use site.
    const useEditor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    useEditor.selection=new vscode.Selection(doc.positionAt(pos),doc.positionAt(pos))
    await cmd('nuinuiCAD.openCanvas');await until(canvasActive,'split use-site Canvas focus')
    // Reveal fits a single half; reacquire the actual full view before
    // clicking the other half rather than using a stale viewport.
    await cmd('nuinuiCAD.testTsCanvasInput',{action:'fit',x:0,y:0})
    const fitted=await until(async()=>{const o=await observation();return o?.type==='interaction'?o:undefined},'split current full viewport')
    await click({...displayed,viewport:fitted.viewport},x,y)
    await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='halves.'+half?o:undefined},'actual split '+half+' cubic hit')
    await cmd('nuinuiCAD.copyCanvasReference')
    const copied=await until(async()=>{const h=await cmd('nuinuiCAD.testTsCanvasHistory');return h.find(o=>o.type==='referenceCopyResult'&&o.expression==='halves.'+half)},'actual split '+half+' copy')
    assert.equal(copied.expression,'halves.'+half)
    await until(canvasActive,'split F12 focus');await cmd('nuinuiCAD.goToSourceDefinitionFromCanvasShortcut')
    await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection)==='split(source,alternative)','split F12 actual call')
    await cmd('nuinuiCAD.revealInCanvas')
    await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths?.some(p=>p.join('.')==='halves.'+half)?o:undefined},'exact '+half+' Reveal')
    await until(canvasActive,'split Canvas after Reveal')
  }
  write({step:'native concrete split pair, actual cut repick, both independent cubic hits/Copy/F12/Reveal',passGeometry:true,passSource:true})
  await cmd('workbench.action.closeAllEditors')
}
const testOffsetSplit=async()=>{
  const doc=await open('offset-split.ts'),original=doc.getText()
  await cmd('nuinuiCAD.openCanvas')
  const exercise=async(first,kind,pair)=>{
    assert.ok(!first.diagnostic)
    const row=(view,half)=>view.geometry.find(g=>g.path.join('.')===pair+'.'+half)
    const check=(view,cut)=>{
      const near=row(view,'near'),far=row(view,'far')
      assert.equal(near.kind,kind);assert.equal(far.kind,kind)
      if(kind==='joinedPath'){
        assert.ok(near.offsetDerived&&far.offsetDerived)
        assert.ok(!JSON.stringify(view.geometry).includes('nativeRef'))
      }
      assert.ok(near.measurement&&far.measurement)
      assert.deepEqual(near.end,far.start)
      assert.ok(Math.hypot(near.end.x-cut.x,near.end.y-cut.y)<1e-6)
    }
    const alternative=first.geometry.find(g=>g.path.join('.')==='alternative').point
    check(first,first.geometry.find(g=>g.path.join('.')==='cut').point)
    const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    const slot=doc.getText().indexOf('split(source,cut')+'split(source,cu'.length
    editor.selection=new vscode.Selection(doc.positionAt(slot),doc.positionAt(slot))
    await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'offset split cut Canvas')
    const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'offset split input ready')
    const click=(view,x,y)=>cmd('nuinuiCAD.testTsCanvasInput',{action:'click',x:view.size.width/2+view.viewport.panX+x*view.viewport.zoom,y:view.size.height/2+view.viewport.panY-y*view.viewport.zoom})
    const clickHalf=(view,geometry,half)=>{
      const segments=row(geometry,half).segments,segment=half==='near'?segments[0]:segments.at(-1)
      assert.equal(segment.kind,'bezier')
      const midpoint=axis=>(segment.start[axis]+3*segment.control1[axis]+3*segment.control2[axis]+segment.end[axis])/8
      return click(view,midpoint('x'),midpoint('y'))
    }
    await click(ready,alternative.x,alternative.y)
    await confirmPick(ready)
    await until(()=>doc.getText().includes('split(source,alternative)'),'actual offset cut selection written')
    const next=await renderedAfter(first.generation);assert.ok(!next.diagnostic);check(next,alternative)
    if(kind==='joinedPath'){
      let current=next
      for(const half of ['near','far']){
        const text=doc.getText(),prior=half==='near'?'far':'near'
        const start=text.indexOf('reverse(pieces.'+prior+')')
        assert.ok(start>=0)
        const caret=doc.positionAt(start+'reverse(pieces.'.length+1)
        const active=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
        active.selection=new vscode.Selection(caret,caret)
        await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'joined half Pick focus')
        const pick=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'joined half Pick ready')
        await clickHalf(pick,current,half)
        await confirmPick(pick)
        const expected=text.replace('reverse(pieces.'+prior+')','reverse(pieces.'+half+')')
        await until(()=>doc.getText()===expected,'exact joined '+half+' Pick edit')
        current=await renderedAfter(current.generation)
        assert.ok(!current.diagnostic)
        check(current,alternative)
      }
    }
    const pos=doc.getText().indexOf('return {')+8
    for(const half of ['near','far']){
      const useEditor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
      useEditor.selection=new vscode.Selection(doc.positionAt(pos),doc.positionAt(pos))
      await cmd('nuinuiCAD.openCanvas');await until(canvasActive,'offset split use-site Canvas focus')
      const displayed=await until(async()=>{const o=await observation();return o?.type==='rendered'&&row(o,half)?.kind===kind?o:undefined},'actual offset split display')
      await cmd('nuinuiCAD.testTsCanvasInput',{action:'fit',x:0,y:0})
      const fitted=await until(async()=>{const o=await observation();return o?.type==='interaction'?o:undefined},'offset split current full viewport')
      await clickHalf({...displayed,viewport:fitted.viewport},displayed,half)
      await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')===pair+'.'+half?o:undefined},'actual offset split '+half+' hit')
      await cmd('nuinuiCAD.copyCanvasReference')
      const copied=await until(async()=>{const h=await cmd('nuinuiCAD.testTsCanvasHistory');return h.find(o=>o.type==='referenceCopyResult'&&o.expression===pair+'.'+half)},'actual offset split '+half+' copy')
      assert.equal(copied.expression,pair+'.'+half)
      await until(canvasActive,'offset split F12 focus');await cmd('nuinuiCAD.goToSourceDefinitionFromCanvasShortcut')
      await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection)==='split(source,alternative)','offset split F12 actual call')
      await cmd('nuinuiCAD.revealInCanvas')
      await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths?.length===1&&o.paths[0].join('.')===pair+'.'+half?o:undefined},'exact offset '+half+' Reveal')
      await until(canvasActive,'offset split Canvas after Reveal')
    }
    await cmd('nuinuiCAD.testTsCanvasInput',{action:'fit',x:0,y:0})
    await until(async()=>{const o=await observation();return o?.type==='interaction'?o:undefined},'restore full split viewport')
    write({step:kind+' native offset split pair actual Pick, both independent hits/Copy/F12/Reveal',passGeometry:true,passSource:true})
  }
  await exercise(await renderedAfter(0),'offsetLine','halves')
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const joined=original.replace('onLine,split}', 'onLine,split,join,reverse}')
    .replace('source=offsetLine([curve],3)','source=join([offsetLine([curve],3)])')
    .replaceAll('halves','pieces').replace('return {pieces','const flipped=reverse(pieces.far)\n  return {length:flipped.length,pieces')
  assert.ok(await editor.edit(b=>b.replace(new vscode.Range(doc.positionAt(0),doc.positionAt(doc.getText().length)),joined)))
  const first=await until(async()=>{const o=await observation();return o?.type==='rendered'&&o.geometry?.some(g=>g.path.join('.')==='pieces.near')?o:undefined},'joined offset split render')
  await exercise(first,'joinedPath','pieces')
  await cmd('workbench.action.closeAllEditors')
}
const testExtract=async()=>{
  const doc=await open('extract.ts')
  await cmd('nuinuiCAD.openCanvas')
  const exercise=async(first,name,offset)=>{
    assert.ok(!first.diagnostic)
    const check=(rendered,x,y)=>{
      const g=rendered.geometry.find(g=>g.path.join('.')===name)
      assert.equal(g.kind,'joinedPath');assert.equal(g.segments.length,1);assert.equal(g.segments[0].kind,offset?'line':'bezier')
      if(offset){
        assert.equal(g.offsetDerived,true);assert.equal(g.closed,false)
        assert.deepEqual(g.measurement,{contributions:[12-x],reverseSum:false})
        assert.ok(!('reference' in g)&&!('source' in g)&&!('extractionStations' in g))
      }
      assert.ok(Math.abs(g.start.x-x)<1e-9&&Math.abs(g.start.y-y)<1e-9,JSON.stringify(g.start))
    }
    check(first,6,3)
    const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    const slot=doc.getText().indexOf('extract(source,cut')+'extract(source,cu'.length
    editor.selection=new vscode.Selection(doc.positionAt(slot),doc.positionAt(slot))
    await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'extract boundary Canvas')
    const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'extract input ready')
    const click=async(view,x,y)=>cmd('nuinuiCAD.testTsCanvasInput',{action:'click',x:view.size.width/2+view.viewport.panX+x*view.viewport.zoom,y:view.size.height/2+view.viewport.panY-y*view.viewport.zoom})
    await click(ready,8,offset?3:8/3)
    await confirmPick(ready)
    await until(()=>doc.getText().includes("extract(source,alternative,'end')"),'selected actual boundary written')
    const next=await renderedAfter(first.generation);assert.ok(!next.diagnostic)
    check(next,8,offset?3:8/3)
    const text=doc.getText(),source=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    const pos=text.indexOf('return {')+8;source.selection=new vscode.Selection(doc.positionAt(pos),doc.positionAt(pos))
    await cmd('nuinuiCAD.openCanvas');await until(canvasActive,'extract Canvas focus')
    const displayed=await until(async()=>{const o=await observation();return o?.type==='rendered'&&o.geometry?.find(g=>g.path.join('.')===name)?.start?.x>7?o:undefined},'current extract Canvas')
    await click(displayed,10,offset?3:5/3)
    await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')===name?o:undefined},'actual retained interval hit')
    await cmd('nuinuiCAD.copyCanvasReference')
    const copied=await until(async()=>{const h=await cmd('nuinuiCAD.testTsCanvasHistory');return h.find(o=>o.type==='referenceCopyResult'&&o.expression===name)},'extract copy')
    assert.equal(copied.expression,name)
    await until(canvasActive,'extract F12');await cmd('nuinuiCAD.goToSourceDefinitionFromCanvasShortcut')
    await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection)==="extract(source,alternative,'end')",'extract F12 source')
    await cmd('nuinuiCAD.revealInCanvas')
    const revealed=await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths?.some(p=>p.join('.')===name)?o:undefined},'extract Reveal')
    write({step:name+' actual extract Point boundary repick, exact retained hit/Copy/F12/Reveal',copied,revealed})
  }
  await exercise(await renderedAfter(0),'suffix',false)
  for(const name of ['direct','joined']){
    const source=name==='direct'?'allowance':'join([allowance])'
    const fixture=`import {canvas,definePart,point,segment,offsetLine,join,extract} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const allowance=offsetLine([segment(point(0,5),point(12,5))],2)
  const source=${source}
  const cut=point(6,3)
  const alternative=point(8,3)
  const ${name}=extract(source,cut,'end')
  return {cut,alternative,${name}}
})
export const drawing=canvas({draw:()=>Drawing({})})
`
    await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    await replace(doc,fixture)
    const first=await until(async()=>{const o=await observation();return o?.type==='rendered'&&o.geometry?.some(g=>g.path.join('.')===name)?o:undefined},name+' offset extract render')
    await exercise(first,name,true)
  }
  await cmd('workbench.action.closeAllEditors')
}
const testBezierFeature=async()=>{
  const doc=await open('bezier-feature.ts'),original=doc.getText()
  await cmd('nuinuiCAD.openCanvas')
  const first=await renderedAfter(0);assert.ok(!first.diagnostic)
  const check=(rendered,x,y)=>{
    const p=rendered.geometry.find(g=>g.path.join('.')==='extreme').point
    assert.ok(Math.abs(p.x-x)<1e-9&&Math.abs(p.y-y)<1e-9,JSON.stringify(p))
  }
  check(first,5,7.5)
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const slot=original.indexOf('bezierExtremePoint(curve')+'bezierExtremePoint(cur'.length
  editor.selection=new vscode.Selection(doc.positionAt(slot),doc.positionAt(slot))
  await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'feature Path pick Canvas')
  const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'feature input ready')
  const click=async(view,x,y)=>cmd('nuinuiCAD.testTsCanvasInput',{action:'click',x:view.size.width/2+view.viewport.panX+x*view.viewport.zoom,y:view.size.height/2+view.viewport.panY-y*view.viewport.zoom})
  await click(ready,21.5625,4.5)
  await confirmPick(ready)
  await until(()=>doc.getText().includes('bezierExtremePoint(alternative,{direction:450,segmentIndex:0})'),'selected new Bezier written')
  const next=await renderedAfter(first.generation);assert.ok(!next.diagnostic)
  check(next,25,6)
  const text=doc.getText(),source=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const pos=text.indexOf('return {')+8;source.selection=new vscode.Selection(doc.positionAt(pos),doc.positionAt(pos))
  await cmd('nuinuiCAD.openCanvas');await until(canvasActive,'feature Canvas focus')
  const displayed=await until(async()=>{const o=await observation();return o?.type==='rendered'&&o.geometry?.find(g=>g.path.join('.')==='extreme')?.point?.x>20?o:undefined},'current feature Canvas')
  await click(displayed,25,6)
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'confirmOverlap',x:0,y:0})
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='extreme'?o:undefined},'actual feature Point hit')
  await cmd('nuinuiCAD.copyCanvasReference')
  const copied=await until(async()=>{const h=await cmd('nuinuiCAD.testTsCanvasHistory');return h.find(o=>o.type==='referenceCopyResult')},'feature copy')
  assert.equal(copied.expression,'extreme')
  await until(canvasActive,'feature F12');await cmd('nuinuiCAD.goToSourceDefinitionFromCanvasShortcut')
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection)==='bezierExtremePoint(alternative,{direction:450,segmentIndex:0})','feature F12 source')
  await cmd('nuinuiCAD.revealInCanvas')
  const revealed=await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths?.some(p=>p.join('.')==='extreme')?o:undefined},'feature Reveal')
  write({step:'native Bezier feature Point actual Path repick, hit, Copy/F12/Reveal',copied,revealed})
  await cmd('workbench.action.closeAllEditors')
}
const testPolarLine=async()=>{
  const doc=await open('polar-line.ts'),original=doc.getText()
  await cmd('nuinuiCAD.openCanvas')
  const first=await renderedAfter(0);assert.ok(!first.diagnostic)
  const ray=view=>view.geometry.find(g=>g.path.join('.')==='ray')
  assert.equal(ray(first).kind,'segment');assert.deepEqual(ray(first).start,{x:0,y:0});assert.ok(Math.abs(ray(first).end.x)<1e-9&&Math.abs(ray(first).end.y-8)<1e-9)
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const slot=original.indexOf('polarLine(a,')+'polarLine('.length
  editor.selection=new vscode.Selection(doc.positionAt(slot),doc.positionAt(slot+1))
  await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'polar line input Canvas focus')
  const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'polar line Point slot ready')
  const click=(view,x,y)=>cmd('nuinuiCAD.testTsCanvasInput',{action:'click',x:view.size.width/2+view.viewport.panX+x*view.viewport.zoom,y:view.size.height/2+view.viewport.panY-y*view.viewport.zoom})
  await click(ready,20,10)
  await confirmPick(ready)
  const updated=original.replace('polarLine(a,','polarLine(alternative,')
  await until(()=>doc.getText()===updated,'polar line exact input Pick')
  const next=await renderedAfter(first.generation);assert.ok(!next.diagnostic);assert.deepEqual(ray(next).start,{x:20,y:10});assert.deepEqual(ray(next).end,{x:20,y:18})
  const useEditor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const at=updated.indexOf('return {')+8
  useEditor.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at))
  await cmd('nuinuiCAD.openCanvas');await until(canvasActive,'polar line current Canvas')
  const displayed=await until(async()=>{const o=await observation();return o?.type==='rendered'&&o.geometry?.find(g=>g.path.join('.')==='ray')?.start?.x===20?o:undefined},'actual updated line')
  await click(displayed,20,14)
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='ray'?o:undefined},'polar line actual segment hit')
  await cmd('nuinuiCAD.copyCanvasReference')
  const copied=await until(async()=>{const h=await cmd('nuinuiCAD.testTsCanvasHistory');return h.find(o=>o.type==='referenceCopyResult'&&o.expression==='ray')},'polar line actual reference Copy')
  await until(canvasActive,'polar line F12 focus');await cmd('nuinuiCAD.goToSourceDefinitionFromCanvasShortcut')
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection)==='polarLine(alternative,90,8)','polar line F12 actual call')
  await cmd('nuinuiCAD.revealInCanvas')
  const revealed=await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths?.some(p=>p.join('.')==='ray')?o:undefined},'polar line exact Reveal')
  assert.equal(doc.getText(),updated)
  write({step:'native polar line input Pick, exact Copy/F12/Reveal',copied,revealed,passGeometry:true,passSource:true})
  await cmd('workbench.action.closeAllEditors')
}
const testTransformInspection=async()=>{
  const doc=await open('transform-inspection.ts'),original=doc.getText()
  await cmd('nuinuiCAD.openCanvas')
  const first=await renderedAfter(0);assert.ok(!first.diagnostic)
  assert.deepEqual(first.geometry.find(g=>g.path.join('.')==='moved').point,{x:16,y:18})
  const inspect=async(prefix,expression,stage,expected)=>{
    const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    const start=original.indexOf(prefix+expression)+prefix.length
    assert.ok(start>=prefix.length)
    editor.selection=new vscode.Selection(doc.positionAt(start),doc.positionAt(start+expression.length))
    await until(()=>vscode.window.activeTextEditor===editor&&doc.getText(editor.selection)===expression,'actual transform inspection source selection')
    const before=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='inspectionCopied').length
    write({step:'transform '+stage+' quickpick ready'})
    await cmd('nuinuiCAD.showEvaluationResult')
    const copied=await until(async()=>{const h=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='inspectionCopied');return h.length===before+1?h.at(-1):undefined},'actual transform inspection Copy '+stage)
    assert.equal(copied.copy,expected)
    assert.equal(doc.getText(),original)
  }
  await inspect('angle:','90','angle','90')
  await inspect('scale:','2','scale','2')
  await inspect('mirrorX:','false','mirrorX','false')
  await inspect('const moved=','transform({source:p,from:a,to:b,angle:90,scale:2,mirrorX:false})','point result','(16, 18)')
  await inspect('const ','alias','alias','(16, 18)')
  await inspect('const movedLine=','transform(line,{from:a,to:b,scale:2})','path result','20')
  await inspect('const mirrored=','mirrorMove(p,a,axisX)','mirror result','(4, -2)')
  write({step:'native transform actual calculation inspection and copy: degrees scale boolean Point Path alias mirror result',passGeometry:true,passSource:true})
  await cmd('workbench.action.closeAllEditors')
}
const testTransform=async()=>{
  const doc=await open('transform.ts'),original=doc.getText()
  await cmd('nuinuiCAD.openCanvas')
  let view=await renderedAfter(0),text=original
  assert.ok(!view.diagnostic)
  const geometry=(view,name)=>view.geometry.find(g=>g.path.join('.')===name)
  assert.deepEqual(geometry(view,'movedPoint').point,{x:24,y:12})
  assert.deepEqual(geometry(view,'movedLine').start,{x:-10,y:0})
  const click=(v,x,y)=>cmd('nuinuiCAD.testTsCanvasInput',{action:'click',x:v.size.width/2+v.viewport.panX+x*v.viewport.zoom,y:v.size.height/2+v.viewport.panY-y*v.viewport.zoom})
  const repick=async (prefix,operand,replacement,x,y)=>{
    const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    const at=text.indexOf(prefix+operand)+prefix.length
    assert.ok(at>=prefix.length&&text.slice(at,at+operand.length)===operand)
    editor.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at+operand.length))
    await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'transform reference Pick focus')
    const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'transform actual reference slot ready')
    await click(ready,x,y)
    await confirmPick(ready)
    text=text.slice(0,at)+replacement+text.slice(at+operand.length)
    await until(()=>doc.getText()===text,'transform exact source patch')
    view=await renderedAfter(view.generation)
    assert.ok(!view.diagnostic,view.diagnostic)
  }
  await repick('transform({source:sourcePoint,from:a,to:','destination','otherDestination',30,25)
  assert.deepEqual(geometry(view,'movedPoint').point,{x:34,y:27})
  assert.deepEqual(geometry(view,'movedLine').start,{x:-10,y:0})
  await repick('transform(','line','alternative',-25,15)
  assert.deepEqual(geometry(view,'movedLine').start,{x:-10,y:25})
  assert.deepEqual(geometry(view,'movedLine').end,{x:0,y:25})
  await repick('mirrorMove(movedLine,a,','axisX','axisY',0,40)
  const reflected=geometry(view,'reflected')
  assert.ok(Math.abs(reflected.start.x-10)<1e-8&&Math.abs(reflected.start.y-25)<1e-8)
  assert.ok(Math.abs(reflected.end.x)<1e-8&&Math.abs(reflected.end.y-25)<1e-8)
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const ret=text.indexOf('return {')+8
  editor.selection=new vscode.Selection(doc.positionAt(ret),doc.positionAt(ret))
  await cmd('nuinuiCAD.openCanvas');await until(canvasActive,'transform current Canvas')
  const displayed=await until(async()=>{const o=await observation();return o?.type==='rendered'&&geometry(o,'movedPoint')?.point?.x===34?o:undefined},'transform exact updated Canvas')
  await click(displayed,34,27)
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='movedPoint'?o:undefined},'transformed point actual hit')
  await cmd('nuinuiCAD.copyCanvasReference')
  await until(async()=>{const h=await cmd('nuinuiCAD.testTsCanvasHistory');return h.find(o=>o.type==='referenceCopyResult'&&o.expression==='movedPoint')},'transformed point actual reference Copy')
  await until(canvasActive,'transform F12 focus');await cmd('nuinuiCAD.goToSourceDefinitionFromCanvasShortcut')
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection)==='transform({source:sourcePoint,from:a,to:otherDestination})','transformed point F12 actual call')
  await cmd('nuinuiCAD.revealInCanvas')
  await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths?.some(p=>p.join('.')==='movedPoint')?o:undefined},'transformed point exact Reveal')
  // The point F12 left the source caret before the reflected declaration.
  // Copy is only valid at a location where that actual binding is in scope.
  const pathEditor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  pathEditor.selection=new vscode.Selection(doc.positionAt(ret),doc.positionAt(ret))
  await cmd('nuinuiCAD.openCanvas')
  await until(canvasActive,'transformed path Canvas focus')
  // Reveal fits the selected point; reacquire the actual full-drawing viewport
  // before calculating the real screen hit for a different geometry.
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'fit',x:0,y:0})
  const fitted=await until(async()=>{const o=await observation();return o?.type==='interaction'?o:undefined},'actual transform viewport after Reveal')
  await click(fitted,5,25)
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='reflected'?o:undefined},'transformed Path actual hit')
  await cmd('nuinuiCAD.copyCanvasReference')
  await until(async()=>{const h=await cmd('nuinuiCAD.testTsCanvasHistory');return h.find(o=>o.type==='referenceCopyResult'&&o.expression==='reflected')},'transformed Path actual reference Copy')
  await until(canvasActive,'transformed Path F12 focus')
  await cmd('nuinuiCAD.goToSourceDefinitionFromCanvasShortcut')
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection)==='mirrorMove(movedLine,a,axisY)','transformed Path F12 actual call')
  await cmd('nuinuiCAD.revealInCanvas')
  await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths?.some(p=>p.join('.')==='reflected')?o:undefined},'transformed Path exact Reveal')
  assert.equal(doc.getText(),text)
  write({step:'native transform named Point and positional Path Pick; mirror axis Pick; actual Point and Path Copy/F12/Reveal',passGeometry:true,passSource:true})
  await cmd('workbench.action.closeAllEditors')
}
const testLegacyCartesian=async()=>{
  const doc=await open('legacy-cartesian.nui'),original=doc.getText()
  const barrier=name=>until(()=>fs.existsSync(path.join(root,name)),name)
  const coords=text=>{const m=text.match(/point free = coordinate\(\s*x:\s*([0-9.]+),\s*y:\s*([0-9.]+),?\s*\)/);assert.ok(m,text);return {x:Number(m[1]),y:Number(m[2])}}
  await cmd('nuinuiCAD.openCanvas');write({step:'legacy Cartesian ready'})
  await barrier('legacy-cartesian-x-moved')
  await until(()=>doc.getText()!==original,'legacy horizontal edit')
  const horizontal=doc.getText(),first=coords(horizontal)
  assert.ok(first.x>10&&first.y===20,horizontal)
  write({step:'legacy Cartesian horizontal',coords:first})
  await barrier('legacy-cartesian-y-moved')
  await until(()=>doc.getText()!==horizontal,'legacy vertical edit')
  const vertical=doc.getText(),second=coords(vertical)
  assert.ok(second.x===first.x&&second.y>first.y,vertical)
  write({step:'legacy Cartesian vertical',coords:second})
  await barrier('legacy-cartesian-visual-verified')
  if(process.env.NUI_TS_LEGACY_HISTORY_PHYSICAL==='1'){
    const owner=()=>{const tab=vscode.window.tabGroups.activeTabGroup.activeTab?.input;return tab instanceof vscode.TabInputCustom&&tab.uri.toString()===doc.uri.toString()&&tab.viewType==='nuinuiCAD.canvas'}
    for(const [tag,operation,text,reason] of [['undo-one','undo',horizontal,vscode.TextDocumentChangeReason.Undo],['undo-two','undo',original,vscode.TextDocumentChangeReason.Undo],['redo-one','redo',horizontal,vscode.TextDocumentChangeReason.Redo],['redo-two','redo',vertical,vscode.TextDocumentChangeReason.Redo]]){
      const version=doc.version,changes=[],listen=vscode.workspace.onDidChangeTextDocument(event=>{if(event.document===doc&&event.contentChanges.length)changes.push(event.reason)})
      try{write({step:'legacy native history '+tag,operation,coords:coords(text)});await barrier('legacy-history-'+tag);await until(()=>owner()&&doc.getText()===text,'actual legacy physical native '+tag);assert.equal(doc.version,version+1);assert.deepEqual(changes,[reason])}finally{listen.dispose()}
      write({step:'legacy native history verified '+tag,coords:coords(text)});await barrier('legacy-history-visual-'+tag)
    }
    write({step:'legacy native Canvas physical history comparison PASS'})
  }
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===horizontal)
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===original)
  write({step:'legacy Shift dominant-axis movement and one undo per gesture PASS'})
  await cmd('workbench.action.closeAllEditors')
}
const testBezierDrag=async()=>{
  const doc=await open('bezier-drag.ts'),initial=doc.getText();await cmd('nuinuiCAD.openCanvas')
  let view=await renderedAfter(0),text=initial
  assert.ok(!view.diagnostic);await until(canvasActive,'Bezier Canvas active')
  const barrier=name=>until(()=>fs.existsSync(path.join(root,'ts-bezier-'+name)),name)
  const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,JSON.stringify({actual:a,expected:b}))
  const norm=a=>((a%360)+360)%360
  await cmd('nuinuiCAD.toggleCanvasDraggableTargets');write({step:'TS Bezier rings'});await barrier('rings')
  const clickVersion=doc.version
  write({step:'TS Bezier selected control click'});await barrier('select-control')
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='curve'},'no-motion handle click selects its actual curve')
  await cmd('nuinuiCAD.toggleCanvasDraggableTargets')
  write({step:'TS Bezier selected without rings'});await barrier('selected-without-rings')
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='curve'},'selected standalone control retains curve with rings disabled')
  assert.equal(doc.getText(),initial);assert.equal(doc.version,clickVersion)
  await cmd('nuinuiCAD.toggleCanvasDraggableTargets')

  await cmd('nuinuiCAD.toggleCanvasGridSnap')
  let zoom=(await until(async()=>{const o=await observation();return o?.grid?.snapEnabled?o:undefined},'Bezier grid snap toggle')).viewport.zoom
  const getCurve=(name)=>view.geometry.find(g=>g.path.join('.')===name)
  let knotAngle=30,knotIncoming=8,knotOutgoing=12
  const states=[
    {name:'start',curve:'curve',handle:'startLength',dx:60,dy:10,expected:()=>({angle:0,length:-8+60/zoom}),
      edit:(s,v)=>s.replace('startLength:-8','startLength:'+v.length),index:0,key:'control1',anchor:'start',offset:0},
    {name:'end',curve:'curve',handle:'endLength',dx:16,dy:24,expected:()=>({angle:90,length:12+24/zoom}),
      edit:(s,v)=>s.replace('endLength:12','endLength:'+v.length),index:1,key:'control2',anchor:'end',offset:180},
    {name:'incoming',curve:'curve',handle:'intermediates[0].incoming',dx:20,dy:-16,expected:()=>{
      const s=getCurve('curve').segments[0],x=s.control2.x+20/zoom-s.end.x,y=s.control2.y+16/zoom-s.end.y
      return {angle:norm(Math.atan2(y,x)*180/Math.PI-180),length:Math.hypot(x,y)}
    },edit:(s,v)=>{knotAngle=v.angle;knotIncoming=v.length;return s.replace('angle:30,incoming:8','angle:'+v.angle+',incoming:'+v.length)},index:0,key:'control2',anchor:'end',offset:180},
    {name:'outgoing',curve:'curve',handle:'intermediates[0].outgoing',dx:-18,dy:-20,expected:()=>({angle:knotAngle,length:knotOutgoing+(-18*Math.cos(knotAngle*Math.PI/180)+20*Math.sin(knotAngle*Math.PI/180))/zoom}),
      edit:(s,v)=>{knotOutgoing=v.length;return s.replace('outgoing:12','outgoing:'+v.length)},index:1,key:'control1',anchor:'start',offset:0},
    {name:'overlap',curve:'overlap',handle:'intermediates[0].outgoing',dx:22,dy:0,expected:()=>({angle:0,length:22/zoom}),
      edit:(s,v)=>s.replace('incoming:0,outgoing:0','incoming:0,outgoing:'+v.length),index:1,key:'control1',anchor:'start',offset:0}
  ]
  for(const state of states){
    const prior=text,version=doc.version,history=(await cmd('nuinuiCAD.testTsCanvasHistory')).length,before=getCurve(state.curve),expected=state.expected()
    await cmd('workbench.action.focusActiveEditorGroup');await until(canvasActive,'Bezier native group focused '+state.name)
    write({step:'TS Bezier '+state.name,generation:view.generation})
    const actual=await until(async()=>{
      const h=(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history)
      return h.findLast(o=>o.type==='numericDragFrame'&&Math.abs(o.values.angle-expected.angle)<1e-7&&Math.abs(o.values.length-expected.length)<1e-7)
    },'actual Bezier handle preview '+state.name)
    assert.equal(doc.getText(),prior);assert.equal(doc.version,version)
    const segment=actual.geometry.find(g=>g.path.join('.')===state.curve).segments[state.index],anchor=segment[state.anchor]
    close(segment[state.key].x,anchor.x+expected.length*Math.cos((expected.angle+state.offset)*Math.PI/180))
    close(segment[state.key].y,anchor.y+expected.length*Math.sin((expected.angle+state.offset)*Math.PI/180))
    if(state.name==='incoming'){
      const opposite=actual.geometry.find(g=>g.path.join('.')==='curve').segments[1]
      close(opposite.control1.x,opposite.start.x+knotOutgoing*Math.cos(expected.angle*Math.PI/180))
      close(opposite.control1.y,opposite.start.y+knotOutgoing*Math.sin(expected.angle*Math.PI/180))
    }
    assert.deepEqual(actual.geometry.find(g=>g.path.join('.')===state.curve).segments.map(s=>[s.start,s.end]),before.segments.map(s=>[s.start,s.end]))
    write({step:'TS Bezier '+state.name+' frame'});await barrier(state.name)
    const next=state.edit(prior,actual.values)
    await until(()=>doc.getText()===next,'exact Bezier source edit '+state.name)
    view=await renderedAfter(view.generation);assert.deepEqual(view.geometry,actual.geometry);assert.equal(doc.version,version+1)
    text=doc.getText();zoom=view.viewport.zoom
  }
  // The remaining coincident handle must not steal the explicitly chosen
  // ordinary anchor point. Its own Cartesian source edit moves the knot.
  {
    const prior=text,version=doc.version,history=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
    const x=Math.round((40+40/zoom)/10)*10
    assert.notEqual(x,40)
    await cmd('workbench.action.focusActiveEditorGroup');await until(canvasActive,'point/handle overlap native focus')
    write({step:'TS Bezier pointOverlap',generation:view.generation})
    const frame=await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history)
      .findLast(o=>o.type==='numericDragFrame'&&Math.abs(o.values.dx-x)<1e-7&&o.values.dy===60),'chosen ordinary point instead of coincident handle')
    assert.equal(doc.getText(),prior);assert.equal(doc.version,version)
    assert.deepEqual(frame.geometry.find(g=>g.path.join('.')==='overlapKnot').point,{x,y:60})
    assert.deepEqual(frame.geometry.find(g=>g.path.join('.')==='overlap').segments[0].end,{x,y:60})
    write({step:'TS Bezier pointOverlap frame'});await barrier('pointOverlap')
    const next=prior.replace('overlapKnot=point(40,60)','overlapKnot=point('+x+',60)')
    await until(()=>doc.getText()===next,'exact chosen overlap point source edit')
    view=await renderedAfter(view.generation);assert.deepEqual(view.geometry,frame.geometry);assert.equal(doc.version,version+1)
    text=doc.getText();zoom=view.viewport.zoom
  }
  for(const name of ['cancel','blur']){
    const version=doc.version,prior=text,history=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
    // The preceding gesture tested global unselected control vs a point.
    // Cancellation is deliberately tested on the actual selected curve,
    // through the native Source→Canvas navigation route.
    const source=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    const curveAt=doc.getText().indexOf('curve=bezier(')+7
    source.selection=new vscode.Selection(doc.positionAt(curveAt),doc.positionAt(curveAt))
    await until(async()=>vscode.window.activeTextEditor===source&&(await cmd('nuinuiCAD.testTsCanvasCommandContext')).reveal===true,'actual curve source navigation settled')
    await cmd('nuinuiCAD.revealInCanvas')
    await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths.some(path=>path.join('.')==='curve')},'actual selected curve before cancellation')
    await until(canvasActive,'Bezier selected curve active '+name)
    await cmd('workbench.action.focusActiveEditorGroup');await until(canvasActive,'Bezier Canvas focused '+name)
    write({step:'TS Bezier '+name,generation:view.generation})
    await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history).some(o=>o.type==='numericDragFrame'),'real Bezier preview '+name)
    assert.equal(doc.getText(),prior);assert.equal(doc.version,version)
    write({step:'TS Bezier '+name+' frame'})
    if(name==='blur'){await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false});await cmd('workbench.action.focusActiveEditorGroup');write({step:'TS Bezier blur source focused'})}
    await barrier(name)
    await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history).some(o=>o.type==='numericDragCancelled'),'Bezier preview cancellation '+name)
    assert.equal(doc.getText(),prior);assert.equal(doc.version,version)
  }
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const angle=/intermediates:\[\{point:knot,angle:([-0-9.]+),incoming:/.exec(text);assert.ok(angle)
  const at=angle.index+angle[0].indexOf('angle:')+6
  editor.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at+angle[1].length))
  const version=doc.version
  for(let i=0;i<3;i++)await cmd('nuinuiCAD.testTsCanvasCertifiedStep',1)
  const next=text.replace(angle[0],angle[0].replace('angle:'+angle[1],'angle:'+String(Number(angle[1])+3)))
  await until(()=>doc.getText()===next,'shared intermediate angle Step burst')
  assert.equal(doc.version,version+1)
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===text)
  await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===next)
  await cmd('nuinuiCAD.openCanvas');view=await renderedAfter(0);await until(canvasActive,'Bezier Canvas reopened after native Undo/Redo')
  const fixedEditor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const fixedAt=next.indexOf('startAngle:-0')+'startAngle:'.length
  assert.equal(next.slice(fixedAt,fixedAt+2),'-0')
  fixedEditor.selection=new vscode.Selection(doc.positionAt(fixedAt),doc.positionAt(fixedAt+2))
  await until(()=>vscode.window.activeTextEditor===fixedEditor&&doc.offsetAt(fixedEditor.selection.start)===fixedAt,'signed angle-only literal selection')
  const fixedVersion=doc.version
  await cmd('nuinuiCAD.testTsCanvasCertifiedStep',1)
  const fixedStep=next.replace('startAngle:-0,startLength:5+5','startAngle:1,startLength:5+5')
  await until(()=>doc.getText()===fixedStep,'signed angle-only Step leaves fixed length expression')
  assert.equal(doc.version,fixedVersion+1)
  view=await renderedAfter(view.generation)
  const end=/endAngle:90\+0,endLength:([-0-9.]+)/.exec(fixedStep);assert.ok(end)
  const endEditor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const endAt=end.index+end[0].indexOf('endLength:')+10
  endEditor.selection=new vscode.Selection(doc.positionAt(endAt),doc.positionAt(endAt+end[1].length))
  await until(()=>vscode.window.activeTextEditor===endEditor&&doc.offsetAt(endEditor.selection.start)===endAt,'exact Bezier length literal selection')
  const endVersion=doc.version
  await cmd('nuinuiCAD.testTsCanvasCertifiedStep',-1)
  const endStep=fixedStep.replace(end[0],end[0].replace('endLength:'+end[1],'endLength:'+String(Number(end[1])-1)))
  await until(()=>doc.getText()===endStep,'Bezier length Step backward leaves fixed angle expression')
  assert.equal(doc.version,endVersion+1)
  write({step:'TS Bezier signed Shift handle motion, fixed angle, shared knot, exact overlap selection, cancel/blur and source Step Undo/Redo PASS'})
  await cmd('workbench.action.closeAllEditors')
}
const testEndpointOverlap=async()=>{
  const doc=await open('endpoint-overlap.ts'),initial=doc.getText()
  await cmd('nuinuiCAD.openCanvas');const view=await renderedAfter(0)
  assert.ok(!view.diagnostic);await until(canvasActive,'endpoint overlap Canvas active')
  const a=view.geometry.find(g=>g.kind==='point'&&g.path.join('.')==='independent.start')
  const b=view.geometry.find(g=>g.kind==='point'&&g.path.join('.')==='dependent.start')
  assert.ok(a&&b&&a.kind==='point'&&b.kind==='point');assert.deepEqual(a.point,b.point)
  const select=async()=>{
    const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    await cmd('workbench.action.focusActiveEditorGroup')
    const at=doc.getText().indexOf('const P=')+6
    editor.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at+1))
    await until(async()=>vscode.window.activeTextEditor===editor&&doc.getText(editor.selection)==='P'&&(await cmd('nuinuiCAD.testTsCanvasCommandContext')).reveal,'endpoint overlap source selected')
  }
  const version=doc.version
  await select();const prior=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
  write({step:'TS overlap endpoint search'});await cmd('nuinuiCAD.convertPointToXYOffset')
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(prior).some(o=>o.type==='pointConversionStatus'&&o.state==='finished'&&!o.diagnostic),'endpoint search cancel')
  assert.equal(doc.getText(),initial);assert.equal(doc.version,version)
  await select()
  write({step:'TS overlap endpoint visual'});await cmd('nuinuiCAD.convertPointToXYOffset')
  const expected=initial.replace('P=point(16,7)','P=offset(independent.start, 6,4)')
  await until(()=>doc.getText()===expected,'independent endpoint actual emitted reference')
  assert.equal(doc.version,version+1)
  const fresh=await renderedAfter(view.generation)
  assert.deepEqual(fresh.geometry,view.geometry)
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===initial)
  write({step:'TS same-pixel independent endpoint in native search and Canvas pick; dependent endpoint excluded, downstream curve stable, one edit/Undo PASS'})
  await cmd('workbench.action.closeAllEditors')
}

const testExtractedCurveSide=async()=>{
  const doc=await open('curve-side-extracted.ts'),initial=doc.getText()
  await cmd('nuinuiCAD.openCanvas');let view=await renderedAfter(0),text=initial
  assert.ok(!view.diagnostic);await until(canvasActive,'extracted curve-side Canvas active')
  const point=(g,name)=>g.find(x=>x.kind==='point'&&x.path.join('.')===name)?.point
  const same=(p,y)=>assert.ok(p&&Math.abs(p.x-4)<1e-8&&Math.abs(p.y-y)<1e-8,JSON.stringify(p))
  same(point(view.geometry,'forward'),4);same(point(view.geometry,'backward'),4)
  const states=[initial]
  for(const [name,direction] of [['forward','Forward'],['backward','Backward']]){
    const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    await cmd('workbench.action.focusActiveEditorGroup')
    const at=text.indexOf("'convex'",text.indexOf('const '+name+'='))
    assert.ok(at>=0)
    const selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at+8))
    let seen=editor.selection.isEqual(selection)
    const listener=vscode.window.onDidChangeTextEditorSelection(event=>{if(event.textEditor===editor&&event.selections[0]?.isEqual(selection))seen=true})
    try{editor.selection=selection;await until(async()=>seen&&editor.selection.isEqual(selection)&&(await cmd('nuinuiCAD.testTsCanvasCommandContext')).step,'current extracted curve-side source token')}finally{listener.dispose()}
    const before=doc.version
    text=text.slice(0,at)+"'concave'"+text.slice(at+8);states.push(text)
    await cmd('nuinuiCAD.stepSourceValue'+direction+'.keybinding')
    await until(()=>doc.getText()===text,'actual extracted side switch')
    assert.equal(doc.version,before+1)
    view=await renderedAfter(view.generation)
    same(point(view.geometry,'forward'),2)
    same(point(view.geometry,'backward'),name==='backward'?2:4)
  }
  for(const expected of states.slice(0,-1).reverse())await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===expected)
  for(const expected of states.slice(1))await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===expected)
  write({step:'TS extracted joined cubic curve-side Step, forward/reversed physical side stable, distance and base unchanged, one edit and native Undo/Redo PASS'})
  await cmd('workbench.action.closeAllEditors')
}

// #3853 uses the existing endpoint fixture verbatim. VS Code refuses modal
// dialogs in an extension-test Host (observed on the native attempt). The
// existing test-only decision hook supplies approval after actual candidate
// verification; the picker and native editor transactions remain real.
const testPolarZeroCancellation=async()=>{
  const doc=await open('endpoint-convert.ts'),initial=doc.getText()
  await cmd('nuinuiCAD.openCanvas');let view=await renderedAfter(0)
  assert.ok(!view.diagnostic);await until(canvasActive,'positive-zero endpoint Canvas active')
  const geometry=view.geometry,history=()=>cmd('nuinuiCAD.testTsCanvasHistory')
  const verify=(frame,x,y)=>{
    assert.ok(!frame.diagnostic)
    const point=frame.geometry.find(g=>g.kind==='point'&&g.path.join('.')==='p')
    assert.ok(point);assert.deepEqual(point.point,{x,y})
    assert.ok(Math.abs(point.point.x)<=1e-9&&Math.abs(point.point.y+10)<=1e-9)
    assert.deepEqual(frame.geometry.filter(g=>g!==point),geometry.filter(g=>g.path.join('.')!=='p'))
  }
  verify(view,0,-10)
  const select=async()=>{
    const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    await cmd('workbench.action.focusActiveEditorGroup')
    const at=doc.getText().indexOf('const p=')+6
    editor.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at+1))
    await until(async()=>vscode.window.activeTextEditor===editor&&doc.getText(editor.selection)==='p'&&(await cmd('nuinuiCAD.testTsCanvasCommandContext')).reveal,'current positive-zero p Source selection')
  }
  const waitState=async(prior,state)=>until(async()=>{
    const rows=(await history()).slice(prior).filter(o=>o.type==='pointConversionStatus')
    const failure=rows.find(o=>o.state==='finished'&&o.diagnostic);if(failure)throw Error(failure.diagnostic)
    return rows.some(o=>o.state===state)
  },'positive-zero conversion '+state)
  await select();let prior=(await history()).length,version=doc.version
  write({step:'TS polar zero XY roster'});await cmd('nuinuiCAD.convertPointToXYOffset');await waitState(prior,'finished')
  assert.equal(doc.version,version);assert.equal(doc.getText(),initial)
  await select();prior=(await history()).length;version=doc.version
  await cmd('nuinuiCAD.testTsPointConversionDecision',false)
  write({step:'TS polar zero Source decline'});await cmd('nuinuiCAD.convertPointToAngleDistanceOffset')
  await waitState(prior,'confirming');await waitState(prior,'cancelled');await waitState(prior,'finished')
  assert.equal(doc.version,version);assert.equal(doc.getText(),initial)
  await select();prior=(await history()).length;version=doc.version
  await cmd('nuinuiCAD.testTsPointConversionDecision',true)
  write({step:'TS polar zero Source accept'});await cmd('nuinuiCAD.convertPointToAngleDistanceOffset')
  await waitState(prior,'confirming')
  const first=initial.replace('point(0,-10)','polar(edge.start, 303.69006752597977,36.05551275463989)')
  await until(()=>doc.getText()===first,'confirmed native Source edge.start')
  assert.equal(doc.version,version+1);view=await renderedAfter(view.generation);verify(view,-2.4868995751603507e-14,-10.000000000000018)
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===initial)
  await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===first)
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===initial)
  await cmd('nuinuiCAD.openCanvas');view=await renderedAfter(0);await until(canvasActive,'restored zero Canvas active');verify(view,0,-10)
  const p=view.geometry.find(g=>g.kind==='point'&&g.path.join('.')==='p');assert.ok(p)
  fs.writeFileSync(path.join(root,'ts-polar-zero-target.json'),JSON.stringify({x:view.size.width/2+view.viewport.panX+p.point.x*view.viewport.zoom,y:view.size.height/2+view.viewport.panY-p.point.y*view.viewport.zoom}))
  write({step:'TS polar zero Canvas target'})
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='p'&&(await cmd('nuinuiCAD.testTsCanvasCommandContext')).pointConversion},'actual Canvas p target')
  prior=(await history()).length;version=doc.version
  await cmd('nuinuiCAD.testTsPointConversionDecision',true)
  write({step:'TS polar zero Canvas base'});await cmd('nuinuiCAD.convertPointToAngleDistanceOffset')
  await waitState(prior,'confirming')
  const second=initial.replace('point(0,-10)','polar(edge.end, 251.56505117707798,31.622776601683796)')
  await until(()=>doc.getText()===second,'confirmed native Canvas edge.end')
  assert.equal(doc.version,version+1);view=await renderedAfter(view.generation);verify(view,-5.329070518200751e-15,-10)
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===initial)
  await cmd('nuinuiCAD.openCanvas');view=await renderedAfter(0);verify(view,0,-10)
  await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===second)
  await cmd('nuinuiCAD.openCanvas');view=await renderedAfter(0);verify(view,-5.329070518200751e-15,-10)
  write({step:'TS positive-zero conversion XY/polar same four Source candidates, exact two visible Canvas markers, actual candidate with test-host Cancel/accept decision, exact native points and independent geometry, native Undo/Redo PASS'})
  await cmd('workbench.action.closeAllEditors')
}

const testEndpointConvert=async()=>{
  const doc=await open('endpoint-convert.ts'),initial=doc.getText()
  await cmd('nuinuiCAD.openCanvas');let view=await renderedAfter(0),text=initial
  assert.ok(!view.diagnostic);await until(canvasActive,'endpoint CAD active')
  const geometry=view.geometry,states=[initial]
  for(const [name,command,old,next,stage] of [
    ['p','convertPointToXYOffset','point(0,-10)','offset(hidden.end, 10,0)','hidden search'],
    ['q','convertPointToAngleDistanceOffset','point(45,20)','polar(edge.end, 0,35)','visible pick'],
    ['q','convertPointToCoordinate','polar(edge.end, 0,35)','point(edge.end.x + 35,edge.end.y + 0)','polar to coordinate'],
    ['q','convertPointToXYOffset','point(edge.end.x + 35,edge.end.y + 0)','offset(edge.end, 35,0)','coordinate to offset'],
    ['q','convertPointToAngleDistanceOffset','offset(edge.end, 35,0)','polar(edge.end, 0,35)','offset to polar'],
    ['p','convertPointToCoordinate','offset(hidden.end, 10,0)','point(hidden.end.x + 10,hidden.end.y + 0)','hidden offset to coordinate'],
    ['p','convertPointToXYOffset','point(hidden.end.x + 10,hidden.end.y + 0)','offset(hidden.end, 10,0)','hidden coordinate to offset'],
  ]){
    const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    const at=doc.getText().indexOf('const '+name+'=')+'const '.length
    const selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at+name.length))
    let seen=editor.selection.isEqual(selection)
    const sub=vscode.window.onDidChangeTextEditorSelection(e=>{if(e.textEditor===editor&&e.selections[0]?.isEqual(selection))seen=true})
    try{editor.selection=selection;await until(async()=>seen&&vscode.window.activeTextEditor===editor&&(await cmd('nuinuiCAD.testTsCanvasCommandContext')).reveal,'actual endpoint source selection')}finally{sub.dispose()}
    const version=doc.version,before=text,history=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
    if(stage==='visible pick'){
      const endpoint=view.geometry.find(g=>g.kind==='point'&&g.path.join('.')==='edge.end')
      assert.ok(endpoint&&endpoint.kind==='point')
    }
    write({step:'TS endpoint '+stage})
    await cmd('nuinuiCAD.'+command)
    text=before.replace(old,next);assert.notEqual(text,before);states.push(text)
    await until(()=>doc.getText()===text,'exact direct endpoint reference '+name)
    assert.equal(doc.version,version+1)
    view=await renderedAfter(view.generation);assert.deepEqual(view.geometry,geometry)
    assert.ok(!(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history).some(o=>o.type==='pointConversionStatus'&&o.state==='confirming'))
  }
  for(const expected of states.slice(0,-1).reverse())await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===expected)
  for(const expected of states.slice(1))await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===expected)
  write({step:'TS hidden endpoint search, actual visible path-end pick, exact direct endpoint roundtrip, one edit per conversion and native Undo/Redo PASS'})
  await cmd('workbench.action.closeAllEditors')
}

const testSourceResidual=async()=>{
  const doc=await open('source-residual.ts'),initial=doc.getText()
  await cmd('nuinuiCAD.openCanvas');let view=await renderedAfter(0),text=initial
  assert.ok(!view.diagnostic);const geometry=view.geometry,states=[initial]
  for(const [name,command,old,next] of [
    ['bare','convertPointToXYOffset','point(A.x, A.y + 4)','offset(A, 0, 4)'],
    ['alias','convertPointToCoordinate','offset(Relay, 3, 0)','point(Relay.x + 3, Relay.y + 0)'],
    ['alias','convertPointToAngleDistanceOffset','point(Relay.x + 3, Relay.y + 0)','polar(Relay, 0, 3)'],
    ['alias','convertPointToXYOffset','polar(Relay, 0, 3)','offset(Relay, 3, 0)'],
    ['authored','convertPointToCoordinate','offset(edge.center, 3, 4)','point(edge.center.x + 3, edge.center.y + 4)'],
    ['authored','convertPointToXYOffset','point(edge.center.x + 3, edge.center.y + 4)','offset(edge.center, 3, 4)'],
    ['projected','convertPointToAngleDistanceOffset','offset(derived.center, 3, 0)','polar(derived.center, 0, 3)'],
    ['projected','convertPointToCoordinate','polar(derived.center, 0, 3)','point(derived.center.x + 3, derived.center.y + 0)'],
  ]){
    const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    await cmd('workbench.action.focusActiveEditorGroup')
    const at=doc.getText().indexOf('const '+name+'=')+6
    editor.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at+name.length))
    await until(async()=>vscode.window.activeTextEditor===editor&&doc.getText(editor.selection)===name&&(await cmd('nuinuiCAD.testTsCanvasCommandContext')).reveal,'current residual source '+name)
    const version=doc.version,expected=text.replace(old,next);assert.notEqual(expected,text)
    await cmd('nuinuiCAD.'+command)
    await until(()=>doc.getText()===expected,'registered residual conversion '+name)
    assert.equal(doc.version,version+1);view=await renderedAfter(view.generation);assert.deepEqual(view.geometry,geometry);text=expected;states.push(text)
  }
  for(const expected of states.slice(0,-1).reverse())await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===expected)
  for(const expected of states.slice(1))await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===expected)
  write({step:'TS registered Source bare literal axis, immutable alias, authored/derived arc center exact geometry and native Undo/Redo PASS'})
  await cmd('workbench.action.closeAllEditors')
  const provider=await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(root,'source-member-part.ts'))),providerText=provider.getText(),providerVersion=provider.version
  for(const [file,name,edits] of [
    ['source-member.ts','member',[
      ['convertPointToXYOffset','point(second.Anchor.x + 3, second.Anchor.y + 0)','offset(second.Anchor, 3, 0)'],
      ['convertPointToAngleDistanceOffset','offset(second.Anchor, 3, 0)','polar(second.Anchor, 0, 3)'],
      ['convertPointToCoordinate','polar(second.Anchor, 0, 3)','point(second.Anchor.x + 3, second.Anchor.y + 0)'],
    ]],
    ['source-member-local.ts','endpoint',[
      ['convertPointToCoordinate','offset(second.Out.end, 3, 0)','point(second.Out.end.x + 3, second.Out.end.y + 0)'],
      ['convertPointToAngleDistanceOffset','point(second.Out.end.x + 3, second.Out.end.y + 0)','polar(second.Out.end, 0, 3)'],
      ['convertPointToXYOffset','polar(second.Out.end, 0, 3)','offset(second.Out.end, 3, 0)'],
    ]],
    ['source-member-reserved.ts','member',[
      ['convertPointToCoordinate','offset(second.start, 3, 0)','point(second.start.x + 3, second.start.y + 0)'],
      ['convertPointToXYOffset','point(second.start.x + 3, second.start.y + 0)','offset(second.start, 3, 0)'],
    ]],
  ]){
    const memberDoc=await open(file),memberText=memberDoc.getText()
    await cmd('nuinuiCAD.openCanvas');view=await renderedAfter(0);assert.ok(!view.diagnostic)
    const memberGeometry=view.geometry,memberStates=[memberText];let memberSource=memberText
    for(const [command,old,next] of edits){
      const editor=await vscode.window.showTextDocument(memberDoc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
      await cmd('workbench.action.focusActiveEditorGroup')
      const at=memberDoc.getText().indexOf('const '+name+'=')+6
      editor.selection=new vscode.Selection(memberDoc.positionAt(at),memberDoc.positionAt(at+name.length))
      await until(async()=>vscode.window.activeTextEditor===editor&&memberDoc.getText(editor.selection)===name&&(await cmd('nuinuiCAD.testTsCanvasCommandContext')).reveal,'current qualified Source '+name)
      const before=memberDoc.version,expected=memberSource.replace(old,next);assert.notEqual(expected,memberSource)
      await cmd('nuinuiCAD.'+command)
      await until(()=>memberDoc.getText()===expected,'registered qualified member conversion '+name)
      assert.equal(memberDoc.version,before+1);view=await renderedAfter(view.generation);assert.deepEqual(view.geometry,memberGeometry);memberSource=expected;memberStates.push(memberSource)
      assert.equal(provider.getText(),providerText);assert.equal(provider.version,providerVersion)
    }
    for(const expected of memberStates.slice(0,-1).reverse())await sourceUndoOrRedo(memberDoc,'undo',()=>memberDoc.getText()===expected)
    for(const expected of memberStates.slice(1))await sourceUndoOrRedo(memberDoc,'redo',()=>memberDoc.getText()===expected)
    await cmd('workbench.action.closeAllEditors')
  }
  write({step:'TS exact second saved imported Part point and local Part endpoint Source routes, provider unchanged, native Undo/Redo PASS'})
  await cmd('workbench.action.closeAllEditors')
}

const testIndexedRelative=async()=>{
  const doc=await open('indexed-relative.ts'),initial=doc.getText()
  await cmd('nuinuiCAD.openCanvas');let view=await renderedAfter(0),text=initial
  assert.ok(!view.diagnostic)
  const geometry=view.geometry,states=[initial]
  const select=async()=>{
    const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    const start=doc.getText().indexOf('const T=')+6
    await cmd('workbench.action.focusActiveEditorGroup')
    editor.selection=new vscode.Selection(doc.positionAt(start),doc.positionAt(start+1))
    await until(async()=>vscode.window.activeTextEditor===editor&&doc.getText(editor.selection)==='T'&&(await cmd('nuinuiCAD.testTsCanvasCommandContext')).reveal,'exact indexed Source target')
  }
  for(const [command,old,next] of [
    ['convertPointToXYOffset','point(Points[i].x + 3, Points[(i)].y + 0)','offset(Points[i], 3, 0)'],
    ['convertPointToAngleDistanceOffset','offset(Points[i], 3, 0)','polar(Points[i], 0, 3)'],
    ['convertPointToCoordinate','polar(Points[i], 0, 3)','point(Points[i].x + 3, Points[i].y + 0)'],
    ['convertPointToXYOffset','point(Points[i].x + 3, Points[i].y + 0)','offset(Points[i], 3, 0)']
  ]){
    await select();const version=doc.version
    assert.ok(text.includes(old));text=text.replace(old,next);states.push(text)
    await cmd('nuinuiCAD.'+command)
    try{await until(()=>doc.getText()===text,'actual indexed reference '+command)}catch(error){write({actual:doc.getText(),expected:text});throw error}
    assert.equal(doc.version,version+1);view=await renderedAfter(view.generation);assert.deepEqual(view.geometry,geometry)
  }
  for(const expected of states.slice(0,-1).reverse())await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===expected)
  for(const expected of states.slice(1))await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===expected)
  await cmd('nuinuiCAD.openCanvas');view=await renderedAfter(0)
  const moved=text.replace('Q=point(10,20)','Q=point(30,40)')
  await replace(doc,moved);view=await renderedAfter(view.generation)
  const point=name=>view.geometry.find(g=>g.path.join('.')===name).point
  assert.deepEqual(point('Points.0'),{x:10,y:20});assert.deepEqual(point('Points.1'),{x:30,y:40})
  assert.deepEqual(point('T'),{x:33,y:40});assert.deepEqual(point('D'),{x:35,y:43})
  const refusal=initial.replace('Points[(i)].y','Points[j].y')
  await replace(doc,refusal);view=await renderedAfter(view.generation);await select()
  const version=doc.version,start=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
  await cmd('nuinuiCAD.convertPointToXYOffset')
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(start).some(o=>o.type==='pointConversionStatus'&&o.state==='finished'&&o.diagnostic),'separate index binding refused')
  assert.equal(doc.getText(),refusal);assert.equal(doc.version,version)
  write({step:'TS indexed Source exact immutable index, coincident siblings distinguish moved selected producer, downstream unchanged, four native Undo/Redo and independent index rejection'})
  await doc.save();await cmd('workbench.action.closeAllEditors')
  const sum=await open('indexed-relative-sum.ts'),sumText=sum.getText(),sumVersion=sum.version
  await cmd('nuinuiCAD.openCanvas');view=await renderedAfter(0);assert.ok(!view.diagnostic)
  const sumGeometry=view.geometry
  const editor=await vscode.window.showTextDocument(sum,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const at=sumText.indexOf('const T=')+6
  await cmd('workbench.action.focusActiveEditorGroup')
  editor.selection=new vscode.Selection(sum.positionAt(at),sum.positionAt(at+1))
  await until(async()=>vscode.window.activeTextEditor===editor&&sum.getText(editor.selection)==='T'&&(await cmd('nuinuiCAD.testTsCanvasCommandContext')).reveal,'actual valid arithmetic tuple index')
  await cmd('nuinuiCAD.convertPointToXYOffset')
  const sumExpected=sumText.replace('point(Points[i + 1]!.x + 3, Points[(i + 1)]!.y + 0)','offset(Points[i + 1]!, 3, 0)')
  await until(()=>sum.getText()===sumExpected,'arithmetic tuple index retains explicit non-null and exact expression')
  assert.equal(sum.version,sumVersion+1)
  view=await renderedAfter(view.generation);assert.deepEqual(view.geometry,sumGeometry)
  await sourceUndoOrRedo(sum,'undo',()=>sum.getText()===sumText)
  await sourceUndoOrRedo(sum,'redo',()=>sum.getText()===sumExpected)
  write({step:'TS valid TypeScript arithmetic tuple index preserves non-null assertion, all geometry and native Undo/Redo'})
  await sum.save();await cmd('workbench.action.closeAllEditors')
}

const testProjectionNames=async()=>{
  const doc=await open('projection-names.ts'),original=doc.getText(),version=doc.version
  // Copy must be issued from an actual editor scope in which sweep is public.
  // Match the existing native arc Copy contract; the top-level file caret has
  // no accessible reference to a local Part binding.
  const editor=vscode.window.activeTextEditor,returnAt=original.indexOf('return {')+8
  assert.ok(returnAt>=8)
  editor.selection=new vscode.Selection(doc.positionAt(returnAt),doc.positionAt(returnAt))
  await until(()=>vscode.window.activeTextEditor===editor&&doc.offsetAt(editor.selection.active)===returnAt,'actual editable Copy source scope')
  await cmd('nuinuiCAD.openCanvas');const view=await renderedAfter(0)
  assert.ok(!view.diagnostic,view.diagnostic);await until(canvasActive,'actual projection names Canvas')
  const paths=['edge','curve','sweep','outline','joined','allowance']
  const named=['Anchor','curveTip','keys.start','keys.end','keys.center','marks.0']
  const projected=[...paths.flatMap(name=>[name+'.start',name+'.end']),'sweep.center']
  assert.deepEqual(view.geometry.filter(g=>g.kind!=='point').map(g=>g.path.join('.')).sort(),paths.sort())
  assert.deepEqual(view.geometry.filter(g=>g.kind==='point').map(g=>g.path.join('.')).sort(),[...named,...projected].sort())
  assert.deepEqual(view.geometry.find(g=>g.path.join('.')==='Anchor').point,view.geometry.find(g=>g.path.join('.')==='edge.start').point)
  assert.deepEqual(view.geometry.find(g=>g.path.join('.')==='curveTip').point,view.geometry.find(g=>g.path.join('.')==='curve.end').point)
  const screen=(x,y)=>({x:view.size.width/2+view.viewport.panX+x*view.viewport.zoom,
    y:view.size.height/2+view.viewport.panY-y*view.viewport.zoom})
  fs.writeFileSync(path.join(root,'projection-names-positions.json'),JSON.stringify({center:screen(50,20),line:screen(10,0),blank:screen(34,12)}))
  const history=()=>cmd('nuinuiCAD.testTsCanvasHistory')
  write({step:'projection names ready'})
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='sweep.center'},'generated center explicit native selection')
  await cmd('nuinuiCAD.copyCanvasReference')
  await until(async()=>{
    const rows=await history(),failed=rows.find(o=>o.type==='referenceCopyStatus'&&o.diagnostic)
    if(failed)throw Error(failed.diagnostic)
    return rows.some(o=>o.type==='referenceCopyResult'&&o.expression==='sweep.center')
  },'generated center Copy identity unchanged')
  write({step:'projection names center copy'})
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='edge'},'named segment selected')
  await until(canvasActive,'actual Canvas F12 focus');await cmd('nuinuiCAD.goToSourceDefinitionFromCanvasShortcut')
  const call='segment(Anchor,point(20,0))'
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection)===call,'exact original edge producer F12')
  await cmd('nuinuiCAD.revealInCanvas')
  await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths.some(p=>p.join('.')==='edge')},'actual edge reveal')
  await until(canvasActive,'revealed actual Canvas active')
  write({step:'projection names revealed'})
  await until(()=>fs.existsSync(path.join(root,'projection-names-done')),'actual labels after reveal')
  assert.equal(doc.getText(),original);assert.equal(doc.version,version)
  assert.equal((await history()).filter(o=>o.type==='rendered').length,1,'names and selection never trigger another evaluation')
  write({step:'projection names ordinary/hover/selection/Copy/F12/Reveal and actual geometry PASS'})
  await cmd('workbench.action.closeAllEditors')
}

const testQualifiedMulti=async()=>{
  const doc=await open('qualified-multi.ts'),initial=doc.getText(),version=doc.version
  const childPath=path.join(root,'qualified-multi-child.ts'),childBefore=fs.readFileSync(childPath,'utf8')
  await cmd('nuinuiCAD.openCanvas');let view=await renderedAfter(0);assert.ok(!view.diagnostic);await until(canvasActive,'qualified multi Canvas active')
  const geometry=view.geometry
  const pos=name=>{const g=view.geometry.find(g=>g.kind==='point'&&g.path.join('.')===name);assert.ok(g);return {x:view.size.width/2+view.viewport.panX+g.point.x*view.viewport.zoom,y:view.size.height/2+view.viewport.panY-g.point.y*view.viewport.zoom}}
  fs.writeFileSync(path.join(root,'ts-qualified-multi-positions.json'),JSON.stringify({one:pos('T'),two:pos('U')}))
  write({step:'TS qualified multi target one'})
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='T'},'actual first ordinary target')
  write({step:'TS qualified multi target two'})
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.paths?.some(p=>p.join('.')==='T')&&o.paths?.some(p=>p.join('.')==='U')&&(await cmd('nuinuiCAD.testTsCanvasCommandContext')).pointConversion},'actual second ordinary target, common conversion offer')
  write({step:'TS qualified multi Canvas common base'});await cmd('nuinuiCAD.convertPointToXYOffset')
  const expected=initial.replace('point(48,40)','offset(second.edge.end, 13,0)').replace('point(48,50)','offset(second.edge.end, 13,10)')
  try{await until(()=>doc.getText()===expected,'one native atomic qualified multi conversion')}catch(error){write({actual:doc.getText(),expected});throw error}
  assert.equal(doc.version,version+1);view=await renderedAfter(view.generation);assert.deepEqual(view.geometry,geometry)
  assert.equal(fs.readFileSync(childPath,'utf8'),childBefore)
  assert.ok(view.selectedPaths.some(p=>p.join('.')==='T')&&view.selectedPaths.some(p=>p.join('.')==='U'))
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===initial)
  await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===expected)
  write({step:'TS physical qualified multi pick exact one common second caller endpoint, both selected geometry and downstream unchanged, provider unchanged and one native Undo/Redo'})
  await doc.save();await cmd('workbench.action.closeAllEditors')
}

const testQualifiedAbsolute=async()=>{
  const local=await open('qualified-absolute-local.ts'),initial=local.getText()
  await cmd('nuinuiCAD.openCanvas');let view=await renderedAfter(0);assert.ok(!view.diagnostic)
  const geometry=view.geometry,source=await vscode.window.showTextDocument(local,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const start=initial.indexOf('const T=')+6
  source.selection=new vscode.Selection(local.positionAt(start),local.positionAt(start+1))
  await cmd('workbench.action.focusActiveEditorGroup')
  await until(async()=>vscode.window.activeTextEditor===source&&local.getText(source.selection)==='T'&&(await cmd('nuinuiCAD.testTsCanvasCommandContext')).reveal,'exact local root target')
  const version=local.version,expected=initial.replace('point(48,40)','offset(second.edge.end, 13,0)')
  write({step:'TS qualified absolute Source search'});await cmd('nuinuiCAD.convertPointToXYOffset')
  await until(()=>local.getText()===expected,'exact visible qualified choice in Source')
  assert.equal(local.version,version+1);view=await renderedAfter(view.generation);assert.deepEqual(view.geometry,geometry)
  await sourceUndoOrRedo(local,'undo',()=>local.getText()===initial)
  await sourceUndoOrRedo(local,'redo',()=>local.getText()===expected)
  await local.save();await cmd('workbench.action.closeAllEditors')
  const imported=await open('qualified-absolute-import.ts'),importText=imported.getText(),importVersion=imported.version
  const childPath=path.join(root,'qualified-absolute-child.ts'),childBefore=fs.readFileSync(childPath,'utf8')
  await cmd('nuinuiCAD.openCanvas');view=await renderedAfter(0);assert.ok(!view.diagnostic);await until(canvasActive,'imported absolute Canvas active')
  const importedGeometry=view.geometry
  const pos=name=>{const g=view.geometry.find(g=>g.kind==='point'&&g.path.join('.')===name);assert.ok(g);return {x:view.size.width/2+view.viewport.panX+g.point.x*view.viewport.zoom,y:view.size.height/2+view.viewport.panY-g.point.y*view.viewport.zoom}}
  fs.writeFileSync(path.join(root,'ts-qualified-absolute-position.json'),JSON.stringify({tip:pos('T')}))
  write({step:'TS qualified absolute imported target'})
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='T'&&(await cmd('nuinuiCAD.testTsCanvasCommandContext')).pointConversion},'actual imported absolute root selection')
  write({step:'TS qualified absolute imported Canvas base'});await cmd('nuinuiCAD.convertPointToAngleDistanceOffset')
  const polar=importText.replace('point(48,40)','polar(second.edge.end, 0,13)')
  await until(()=>imported.getText()===polar,'actual chosen imported public segment endpoint')
  assert.equal(imported.version,importVersion+1);view=await renderedAfter(view.generation);assert.deepEqual(view.geometry,importedGeometry)
  assert.equal(fs.readFileSync(childPath,'utf8'),childBefore)
  assert.ok(view.selectedPaths.some(p=>p.join('.')==='T'))
  await sourceUndoOrRedo(imported,'undo',()=>imported.getText()===importText)
  await sourceUndoOrRedo(imported,'redo',()=>imported.getText()===polar)
  write({step:'TS qualified absolute Source and Canvas exact second caller endpoint, downstream geometry and provider unchanged, one native edit and Undo/Redo'})
  await imported.save();await cmd('workbench.action.closeAllEditors')
}

const testSharedAbsolute=async()=>{
  const doc=await open('shared-absolute.ts'),initial=doc.getText()
  await cmd('nuinuiCAD.openCanvas');let view=await renderedAfter(0)
  assert.ok(!view.diagnostic);await until(canvasActive,'shared absolute Canvas active')
  const geometry=view.geometry,source=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const start=initial.indexOf('const tip=')+6
  source.selection=new vscode.Selection(doc.positionAt(start),doc.positionAt(start+3))
  await cmd('workbench.action.focusActiveEditorGroup')
  await until(async()=>vscode.window.activeTextEditor===source&&doc.getText(source.selection)==='tip'&&(await cmd('nuinuiCAD.testTsCanvasCommandContext')).reveal,'exact source declaration')
  const version=doc.version
  write({step:'TS shared absolute Source search'});await cmd('nuinuiCAD.convertPointToXYOffset')
  const xy=initial.replace('point(13,20)','offset(A, 3,0)')
  await until(()=>doc.getText()===xy,'single exact source shared XY edit')
  assert.equal(doc.version,version+1);view=await renderedAfter(view.generation);assert.deepEqual(view.geometry,geometry)
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===initial)
  await cmd('nuinuiCAD.openCanvas');view=await renderedAfter(0);await until(canvasActive,'fresh shared Canvas active')
  const pos=name=>{const g=view.geometry.find(g=>g.kind==='point'&&g.path.join('.')===name);assert.ok(g);return {x:view.size.width/2+view.viewport.panX+g.point.x*view.viewport.zoom,y:view.size.height/2+view.viewport.panY-g.point.y*view.viewport.zoom}}
  fs.writeFileSync(path.join(root,'ts-shared-absolute-position.json'),JSON.stringify({tip:pos('second.tip')}))
  write({step:'TS shared absolute second target'})
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='second.tip'&&(await cmd('nuinuiCAD.testTsCanvasCommandContext')).pointConversion},'actual second shared owner target')
  const prior=doc.version
  write({step:'TS shared absolute Canvas base'});await cmd('nuinuiCAD.convertPointToAngleDistanceOffset')
  const polar=initial.replace('point(13,20)','polar(twin, 0,3)')
  await until(()=>doc.getText()===polar,'single exact Canvas shared polar edit')
  assert.equal(doc.version,prior+1);view=await renderedAfter(view.generation);assert.deepEqual(view.geometry,geometry)
  assert.ok(view.selectedPaths.some(p=>p.join('.')==='second.tip'))
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===initial)
  await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===polar)
  // Divergent private child bases must not authorize a rewrite from the
  // currently selected/first instance alone, although the target is literal.
  const divergent=initial.replace('const second=Piece({base:point(10,20)})','const second=Piece({base:point(11,20)})')
  assert.notEqual(divergent,initial);await replace(doc,divergent)
  await cmd('nuinuiCAD.openCanvas');view=await renderedAfter(0)
  assert.ok(!view.diagnostic)
  const divergentEditor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  divergentEditor.selection=new vscode.Selection(doc.positionAt(start),doc.positionAt(start+3))
  await cmd('workbench.action.focusActiveEditorGroup')
  await until(async()=>vscode.window.activeTextEditor===divergentEditor&&doc.getText(divergentEditor.selection)==='tip'&&(await cmd('nuinuiCAD.testTsCanvasCommandContext')).reveal,'divergent shared source')
  const divergentVersion=doc.version,h=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
  await cmd('nuinuiCAD.convertPointToXYOffset')
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(h).some(o=>o.type==='pointConversionStatus'&&o.state==='finished'&&o.diagnostic),'divergent shared base rejected')
  assert.equal(doc.getText(),divergent);assert.equal(doc.version,divergentVersion)
  write({step:'TS shared absolute exact Source first and actual Canvas second source/base identity, all geometry unchanged and native Undo/Redo; divergent instances rejected without write PASS'})
  await cmd('workbench.action.closeAllEditors')
  const mixedDoc=await open('shared-mixed.ts'),mixedText=mixedDoc.getText(),mixedVersion=mixedDoc.version
  await cmd('nuinuiCAD.openCanvas');view=await renderedAfter(0);await until(canvasActive,'mixed shared formula Canvas')
  const mixedGeometry=view.geometry
  fs.writeFileSync(path.join(root,'ts-shared-mixed-position.json'),JSON.stringify({formula:pos('second.formula'),single:pos('single')}))
  write({step:'TS shared mixed select formula'})
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='second.formula'&&!(await cmd('nuinuiCAD.testTsCanvasCommandContext')).pointConversion},'unsupported shared formula alone')
  write({step:'TS shared mixed add singleton'})
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.paths?.some(p=>p.join('.')==='second.formula')&&o.paths?.some(p=>p.join('.')==='single')&&(await cmd('nuinuiCAD.testTsCanvasCommandContext')).pointConversion},'mixed selection keeps supported singleton')
  write({step:'TS shared mixed choose singleton base'});await cmd('nuinuiCAD.convertPointToXYOffset')
  const mixedExpected=mixedText.replace('single=point(100,100)','single=offset(origin, 3,0)')
  await until(()=>mixedDoc.getText()===mixedExpected,'mixed conversion skips shared formula')
  assert.equal(mixedDoc.version,mixedVersion+1);view=await renderedAfter(view.generation);assert.deepEqual(view.geometry,mixedGeometry)
  await sourceUndoOrRedo(mixedDoc,'undo',()=>mixedDoc.getText()===mixedText)
  await sourceUndoOrRedo(mixedDoc,'redo',()=>mixedDoc.getText()===mixedExpected)
  write({step:'TS mixed shared formula skipped; singleton source and all geometry preserved with native Undo/Redo PASS'})
  await cmd('workbench.action.closeAllEditors')
}

const testSharedRelative=async(parameter=false)=>{
  const tag=parameter?'shared parameter':'shared relative',base=parameter?'Base':'A'
  const authored=value=>parameter?value.replace(/\bA\b/g,base):value
  const doc=await open(parameter?'shared-point-parameter.ts':'shared-relative.ts'),initial=doc.getText()
  await cmd('nuinuiCAD.openCanvas');let view=await renderedAfter(0),text=initial
  assert.ok(!view.diagnostic);await until(canvasActive,'shared relative Canvas active')
  const geometry=view.geometry,states=[initial]
  const a=geometry.find(g=>g.path.join('.')==='first.tip'),b=geometry.find(g=>g.path.join('.')==='second.tip')
  assert.ok(a?.kind==='point'&&b?.kind==='point')
  assert.deepEqual(a.point,{x:13,y:20});assert.deepEqual(b.point,{x:33,y:40})
  fs.writeFileSync(path.join(root,parameter?'ts-shared-parameter-position.json':'ts-shared-relative-position.json'),JSON.stringify({x:view.size.width/2+view.viewport.panX+b.point.x*view.viewport.zoom,y:view.size.height/2+view.viewport.panY-b.point.y*view.viewport.zoom}))
  write({step:'TS '+tag+' select second'})
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='second.tip'},'actual second instance selection')
  await cmd('nuinuiCAD.goToSourceDefinition')
  await until(()=>vscode.window.activeTextEditor?.document===doc,'actual second instance navigates to declaration')
  const editor=vscode.window.activeTextEditor
  const at=text.indexOf('const tip=')+6
  assert.ok(doc.offsetAt(editor.selection.start)>=at&&doc.offsetAt(editor.selection.end)<=text.indexOf('\n',at))
  const version=doc.version
  const action=(await cmd('vscode.executeCodeActionProvider',doc.uri,editor.selection,'refactor.rewrite')).find(a=>a.command?.command==='nuinuiCAD.tsConvertPointRefactor'&&a.command.arguments[0].to==='offset')
  assert.ok(action);await cmd(action.command.command,...action.command.arguments)
  const expected=text.replace(authored('point(A.x + 3, A.y + 0)'),authored('offset(A, 3, 0)'))
  await until(()=>doc.getText()===expected,'one authored shared conversion from actual second occurrence')
  assert.equal(doc.version,version+1);view=await renderedAfter(view.generation);assert.deepEqual(view.geometry,geometry);text=expected;states.push(text)
  for(const [command,old,next] of [
    ['convertPointToCoordinate','offset(A, 3, 0)','point(A.x + 3, A.y + 0)'],
    ['convertPointToAngleDistanceOffset','point(A.x + 3, A.y + 0)','polar(A, 0, 3)'],
    ['convertPointToXYOffset','polar(A, 0, 3)','offset(A, 3, 0)'],
    ['convertPointToAngleDistanceOffset','offset(A, 3, 0)','polar(A, 0, 3)'],
    ['convertPointToCoordinate','polar(A, 0, 3)','point(A.x + 3, A.y + 0)']
  ]){
    const source=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    await cmd('workbench.action.focusActiveEditorGroup')
    const start=text.indexOf('const tip=')+6,selection=new vscode.Selection(doc.positionAt(start),doc.positionAt(start+3))
    source.selection=selection
    await until(async()=>vscode.window.activeTextEditor===source&&doc.getText(source.selection)==='tip'&&(await cmd('nuinuiCAD.testTsCanvasCommandContext')).reveal,'current shared point declaration')
    const before=doc.version,target=text.replace(authored(old),authored(next));assert.notEqual(target,text)
    await cmd('nuinuiCAD.'+command)
    await until(()=>doc.getText()===target,'exact shared relative conversion')
    assert.equal(doc.version,before+1);view=await renderedAfter(view.generation);assert.deepEqual(view.geometry,geometry);text=target;states.push(text)
  }
  for(const expected of states.slice(0,-1).reverse())await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===expected)
  for(const expected of states.slice(1))await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===expected)
  write({step:'TS '+tag+' real second occurrence Source navigation/refactor, one authored edit for both concrete instances, unchanged distinct geometry and native Undo/Redo PASS'})
  await cmd('workbench.action.closeAllEditors')
}

const testNativeEntryHistory=async()=>{
  const doc=await open('history-entries.ts'),initial=doc.getText(),version=doc.version
  const nativeTab=()=>vscode.window.tabGroups.all.flatMap(g=>g.tabs).find(t=>t.input instanceof vscode.TabInputCustom&&t.input.uri.toString()===doc.uri.toString()&&t.input.viewType==='nuinuiCAD.tsCanvas')
  const own=()=>vscode.window.tabGroups.activeTabGroup.activeTab===nativeTab()&&!!nativeTab()
  const nativeEvents=[],changes=[]
  const listener=vscode.workspace.onDidChangeTextDocument(e=>{if(e.contentChanges.length)changes.push({uri:e.document.uri.toString(),version:e.document.version,reason:e.reason})})
  const tabListener=vscode.window.tabGroups.onDidChangeTabs(e=>{for(const type of ['opened','closed'])for(const tab of e[type])if(tab.input instanceof vscode.TabInputCustom&&tab.input.uri.toString()===doc.uri.toString())nativeEvents.push(type)})
  const geom=(x,y,beta=false)=>[...foreignHistoryGeometry(beta?18:x,beta?16:y),...(beta?[{kind:'point',path:['marker'],point:{x:-20,y:14}}]:[])]
  const boundary=process.env.NUI_TS_ENTRY_BOUNDARY==='1'
  let unrelated,unrelatedVersion,unrelatedText
  if(boundary){
    unrelated=await open('history-unrelated.ts');const editor=vscode.window.activeTextEditor
    assert.ok(await editor.edit(edit=>edit.replace(new vscode.Range(unrelated.positionAt(0),unrelated.positionAt(unrelated.getText().length)),'export const untouched = 2\n')))
    unrelatedVersion=unrelated.version;unrelatedText=unrelated.getText();assert.ok(unrelated.isDirty)
    assert.equal(changes.length,1);assert.equal(changes[0].uri,unrelated.uri.toString());changes.length=0
    await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preview:false,preserveFocus:false})
  }
  const activateSource=async()=>{await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preview:false,preserveFocus:false});assert.equal(vscode.window.activeTextEditor.document,doc)}
  try{
    await cmd('vscode.openWith',doc.uri,'nuinuiCAD.tsCanvas',{viewColumn:vscode.ViewColumn.Beside,preview:false,preserveFocus:false})
    await until(own,'actual configless native tab bound')
    const native=nativeTab()
    assert.equal(await sameDocumentNativeFrame(doc),undefined)
    assert.equal(doc.version,version);assert.equal(doc.getText(),initial);assert.deepEqual(changes,[]);assert.deepEqual(nativeEvents,['opened'])
    write({step:'entry inert ready'})
    await until(()=>fs.existsSync(path.join(root,'entry-inert-observed')),'actual inert renderer observed')
    await activateSource()
    write({step:'entry choose alpha'});await cmd('nuinuiCAD.openCanvas')
    let view=await sameDocumentRenderedAfter(doc,0);assert.equal(view.viewName,'alpha');assert.deepEqual(view.geometry,geom(12,10));assert.ok(own());assert.equal(nativeTab(),native)
    if(boundary){
      write({step:'entry empty history ready'})
      await until(()=>fs.existsSync(path.join(root,'entry-empty-keys'))&&own(),'actual empty native history keys')
      assert.equal(doc.version,version);assert.equal(doc.getText(),initial);assert.equal(unrelated.version,unrelatedVersion);assert.equal(unrelated.getText(),unrelatedText);assert.ok(unrelated.isDirty);assert.deepEqual(changes,[])
    }
    const point=view.geometry.find(g=>g.path.join('.')==='tip').point
    fs.writeFileSync(path.join(root,'entry-target.json'),JSON.stringify({point,size:view.size,viewport:view.viewport}))
    write({step:'entry alpha ready'})
    await until(()=>fs.existsSync(path.join(root,'entry-drag-released'))&&doc.version===version+1,'actual native entry drag')
    const changed=doc.getText(),match=changed.match(/const tip=point\(([-+\d.eE]+),\s*([-+\d.eE]+)\)/);assert.ok(match);assert.equal(changed.replace(match[0],'const tip=point(12,10)'),initial)
    const xy=[Number(match[1]),Number(match[2])]
    view=await sameDocumentRenderedAfter(doc,view.generation);assert.deepEqual(view.geometry,geom(...xy))
    const beforeScope=(await sameDocumentNativeFrame(doc)).scope
    assert.ok(doc.isDirty);assert.equal(fs.readFileSync(doc.uri.fsPath,'utf8'),initial)
    if(boundary){
      const alpha=(x,y,left=-30)=>geom(x,y).map(row=>row.kind==='segment'&&row.path.join('.')==='guide'?{...row,start:{x:left,y:-20}}:row.path.join('.')==='guide.start'?{...row,point:{x:left,y:-20}}:row)
      await activateSource();const editor=vscode.window.activeTextEditor,at=changed.indexOf('point(-30,-20)')
      assert.ok(at>=0);assert.ok(await editor.edit(edit=>edit.replace(new vscode.Range(doc.positionAt(at),doc.positionAt(at+'point(-30,-20)'.length)),'point(-35,-20)')))
      const sourceEdited=changed.replace('point(-30,-20)','point(-35,-20)'),sourceVersion=doc.version
      assert.equal(doc.getText(),sourceEdited);assert.equal(sourceVersion,version+2)
      view=await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).findLast(row=>row.type==='rendered'&&row.viewName==='alpha'&&row.generation>view.generation&&JSON.stringify(row.geometry)===JSON.stringify(alpha(...xy,-35))),'actual mixed Source edit rendered')
      fs.writeFileSync(path.join(root,'entry-mixed-target.json'),JSON.stringify({point:view.geometry.find(g=>g.path.join('.')==='tip').point,size:view.size,viewport:view.viewport}))
      write({step:'entry mixed drag ready'})
      await until(async()=>own()&&!!(await sameDocumentNativeFrame(doc)),'actual native Canvas activation receipt after Source edit');write({step:'entry mixed activated'})
      await until(()=>fs.existsSync(path.join(root,'entry-mixed-released'))&&own()&&doc.version===sourceVersion+1,'second physical Canvas edit after Source edit')
      const mixed=doc.getText(),m=mixed.match(/const tip=point\(([-+\d.eE]+),\s*([-+\d.eE]+)\)/);assert.ok(m);assert.equal(mixed.replace(m[0],match[0]),sourceEdited)
      const mixedXY=[Number(m[1]),Number(m[2])]
      view=await sameDocumentRenderedAfter(doc,view.generation);assert.deepEqual(view.geometry,alpha(...mixedXY,-35))
      assert.equal(changes.length,3);assert.ok(changes.every(event=>event.uri===doc.uri.toString()&&event.reason===undefined))
      const steps=[['undo',sourceEdited,alpha(...xy,-35)],['undo',changed,alpha(...xy)],['undo',initial,alpha(12,10)],['redo',changed,alpha(...xy)],['redo',sourceEdited,alpha(...xy,-35)],['redo',mixed,alpha(...mixedXY,-35)]]
      for(const [index,[operation,text,geometry]] of steps.entries()){
        const previous=doc.version,prior=view.generation
        write({step:'entry mixed history '+index,operation})
        await until(()=>fs.existsSync(path.join(root,'entry-mixed-key-'+index))&&own()&&doc.getText()===text,'mixed actual native '+operation)
        assert.equal(doc.version,previous+1);assert.equal(changes.at(-1).reason,operation==='undo'?vscode.TextDocumentChangeReason.Undo:vscode.TextDocumentChangeReason.Redo)
        view=await sameDocumentRenderedAfter(doc,prior);assert.deepEqual(view.geometry,geometry);assert.equal((await sameDocumentNativeFrame(doc)).scope.session,beforeScope.session)
      }
      const beforeInput=doc.version
      write({step:'entry mixed editable input ready'});await until(()=>fs.existsSync(path.join(root,'entry-mixed-input-keys')),'actual webview editable input history keys')
      const inputDiagnostic=JSON.parse(fs.readFileSync(path.join(root,'entry-mixed-input-diagnostic.json'),'utf8'))
      write({step:'entry mixed editable input diagnostic',inputDiagnostic,beforeInput,version:doc.version,text:doc.getText(),changes})
      assert.equal(doc.version,beforeInput);assert.equal(doc.getText(),mixed);assert.equal(changes.length,9);assert.equal(unrelated.version,unrelatedVersion);assert.equal(unrelated.getText(),unrelatedText);assert.ok(unrelated.isDirty)
      assert.equal(inputDiagnostic.afterUndo,'keep');assert.equal(inputDiagnostic.afterRedo,'keepx')
      write({step:'entry empty, mixed native and editable history verified',changes})
      await doc.save();await unrelated.save();await cmd('workbench.action.closeAllEditors');return
    }
    await activateSource();write({step:'entry choose cancel'});await cmd('nuinuiCAD.openCanvas')
    assert.equal(nativeTab(),native);assert.equal(doc.version,version+1);assert.equal(doc.getText(),changed);assert.ok(doc.isDirty);assert.deepEqual(nativeEvents,['opened'])
    write({step:'entry cancel preserved'})
    await until(()=>fs.existsSync(path.join(root,'entry-cancel-refocused'))&&own(),'actual old native panel refocused')
    const retained=await until(()=>sameDocumentNativeFrame(doc),'old exact accepted preview')
    assert.equal(retained.scope.session,beforeScope.session);assert.deepEqual(retained.render.geometry,geom(...xy))
    await activateSource();write({step:'entry choose beta'});await cmd('nuinuiCAD.openCanvas')
    view=await sameDocumentRenderedAfter(doc,0);assert.equal(view.viewName,'beta');assert.deepEqual(view.geometry,geom(...xy,true));assert.ok(own())
    const betaScope=(await sameDocumentNativeFrame(doc)).scope
    assert.notEqual(betaScope.session,beforeScope.session);assert.equal(nativeTab(),native);assert.deepEqual(nativeEvents,['opened']);assert.equal(doc.version,version+1);assert.equal(doc.getText(),changed);assert.ok(doc.isDirty);assert.equal(fs.readFileSync(doc.uri.fsPath,'utf8'),initial)
    write({step:'entry beta ready'})
    view=await sourceVisibleUndoOrRedo(doc,'undo',()=>doc.getText()===initial,'entry-switch',view,'guide',{beforeText:changed,afterText:initial,beforeGeometry:geom(...xy,true),afterGeometry:geom(12,10,true)},true)
    view=await sourceVisibleUndoOrRedo(doc,'redo',()=>doc.getText()===changed,'entry-switch',view,'guide',{beforeText:initial,afterText:changed,beforeGeometry:geom(12,10,true),afterGeometry:geom(...xy,true)},true)
    assert.equal((await sameDocumentNativeFrame(doc)).scope.session,betaScope.session);assert.equal(nativeTab(),native);assert.deepEqual(nativeEvents,['opened']);assert.deepEqual(changes.map(x=>x.uri),[doc.uri.toString(),doc.uri.toString(),doc.uri.toString()])
    write({step:'native entry replacement kept exact dirty document and native history',nativeEvents,changes})
    if(process.env.NUI_TS_ENTRY_MOVE==='1'){
      assert.notEqual(process.env.NUI_TS_ENTRY_HOLD_WRITE,'1','move is a separate native lifecycle control')
      const beforeColumn=vscode.window.tabGroups.activeTabGroup.viewColumn,beforeVersion=doc.version
      assert.ok((await vscode.commands.getCommands(true)).includes('workbench.action.moveEditorToPreviousGroup'))
      await cmd('workbench.action.moveEditorToPreviousGroup')
      await until(()=>own()&&vscode.window.tabGroups.activeTabGroup.viewColumn!==beforeColumn,'actual native Canvas moved to previous editor group')
      const current=await until(()=>sameDocumentNativeFrame(doc),'current native frame after editor group move')
      assert.equal(current.scope.session,betaScope.session)
      assert.equal(current.scope.revision,beforeVersion);assert.deepEqual(current.render.geometry,geom(...xy,true))
      assert.equal(doc.getText(),changed);assert.equal(doc.version,beforeVersion);assert.ok(doc.isDirty)
      assert.equal(fs.readFileSync(doc.uri.fsPath,'utf8'),initial)
      assert.equal(panels('nuinuiCAD.tsCanvas'),1)
      view=current.render
      // Resizing changes viewport pixels but not geometry or native history;
      // the last accepted render's size is not a new paint-size observation.
      // Verify physical keys in the moved group and exact newly accepted frames.
      for(const [operation,text,geometry,reason] of [['undo',initial,geom(12,10,true),vscode.TextDocumentChangeReason.Undo],['redo',changed,geom(...xy,true),vscode.TextDocumentChangeReason.Redo]]){
        const previous=doc.version,previousGeometry=view.generation
        write({step:'entry moved '+operation,beforeColumn,afterColumn:vscode.window.tabGroups.activeTabGroup.viewColumn})
        await until(()=>fs.existsSync(path.join(root,'entry-moved-'+operation))&&own()&&doc.getText()===text,'actual native moved Canvas '+operation)
        assert.equal(doc.version,previous+1);assert.equal(changes.at(-1).reason,reason)
        view=await sameDocumentRenderedAfter(doc,previousGeometry);assert.deepEqual(view.geometry,geometry)
        assert.equal((await sameDocumentNativeFrame(doc)).scope.session,betaScope.session)
      }
      assert.equal((await sameDocumentNativeFrame(doc)).scope.session,betaScope.session)
      assert.equal(panels('nuinuiCAD.tsCanvas'),1);assert.equal(doc.version,beforeVersion+2);assert.ok(doc.isDirty)
      assert.deepEqual(changes.map(event=>event.reason),[undefined,vscode.TextDocumentChangeReason.Undo,vscode.TextDocumentChangeReason.Redo,vscode.TextDocumentChangeReason.Undo,vscode.TextDocumentChangeReason.Redo])
      write({step:'native editor group move preserved exact history and renderer',changes})
    }
    if(process.env.NUI_TS_ENTRY_HOLD_WRITE==='1'){
      const heldBeforeVersion=doc.version,heldBeforeText=doc.getText(),beforeGeneration=view.generation
      const point=view.geometry.find(g=>g.path.join('.')==='tip').point
      fs.writeFileSync(path.join(root,'entry-held-target.json'),JSON.stringify({point,size:view.size,viewport:view.viewport}))
      await cmd('nuinuiCAD.testTsCanvasHoldNativeResult',true)
      try{
        write({step:'entry held write ready'})
        const receipt=await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).heldResult,'actual native applyEdit result held')
        assert.equal(receipt.operation,'pointer');assert.equal(receipt.result,true);assert.equal(receipt.before,heldBeforeVersion);assert.equal(receipt.after,heldBeforeVersion+1)
        const heldText=doc.getText(),m=heldText.match(/const otherTip=point\(([-+\d.eE]+),\s*([-+\d.eE]+)\)/)
        assert.ok(m);assert.equal(heldText.replace(m[0],'const otherTip=point(18,16)'),heldBeforeText)
        await activateSource();write({step:'entry held choose rejected'});await cmd('nuinuiCAD.openCanvas')
        assert.equal(nativeTab(),native);assert.deepEqual(nativeEvents,['opened']);assert.equal(doc.version,heldBeforeVersion+1);assert.equal(doc.getText(),heldText)
        assert.equal((await cmd('nuinuiCAD.testTsCanvasCommandContext')).heldResult.id,receipt.id)
        write({step:'entry held replacement refused'})
        await cmd('nuinuiCAD.testTsCanvasHoldNativeResult',false)
        await until(()=>fs.existsSync(path.join(root,'entry-held-refocused'))&&own(),'actual existing native panel refocused after held write')
        view=await sameDocumentRenderedAfter(doc,beforeGeneration)
        const expected=foreignHistoryGeometry(Number(m[1]),Number(m[2])).concat({kind:'point',path:['marker'],point:{x:-20,y:14}})
        assert.equal(view.viewName,'beta');assert.deepEqual(view.geometry,expected);assert.equal((await sameDocumentNativeFrame(doc)).scope.session,betaScope.session)
        assert.equal(nativeTab(),native);assert.deepEqual(nativeEvents,['opened']);assert.equal(doc.getText(),heldText);assert.equal(fs.readFileSync(doc.uri.fsPath,'utf8'),initial)
        write({step:'entry held write completed without replacement or replay',receipt,version:doc.version,nativeEvents})
      }finally{await cmd('nuinuiCAD.testTsCanvasHoldNativeResult',false)}
    }
    await doc.save();await cmd('workbench.action.closeAllEditors')
  }finally{listener.dispose();tabListener.dispose()}
}
const testForeignHistory=async()=>{
  assert.ok(customHistoryPrototype&&process.env.NUI_TS_FOREIGN_HISTORY_PROTOTYPE==='1')
  const rootDoc=await open('history-root.ts'),child=await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(root,'history-child.ts')))
  const original=rootDoc.getText(),childText=child.getText(),rootVersion=rootDoc.version,childVersion=child.version
  const dep=await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(root,'history-guide.ts'))),depText=dep.getText(),depVersion=dep.version
  const inputKey=()=>{const input=vscode.window.tabGroups.activeTabGroup.activeTab?.input;return input instanceof vscode.TabInputCustom?'canvas:'+input.uri.toString():input instanceof vscode.TabInputText?'source:'+input.uri.toString():'other'}
  const transitions=[];const observeTab=()=>transitions.push(inputKey())
  const tabListeners=[vscode.window.tabGroups.onDidChangeTabs(observeTab),vscode.window.tabGroups.onDidChangeTabGroups(observeTab)]
  const activeOwner=doc=>{const input=vscode.window.tabGroups.activeTabGroup.activeTab?.input;return input instanceof vscode.TabInputCustom&&input.viewType==='nuinuiCAD.tsCanvas'&&input.uri.toString()===doc.uri.toString()}
  const writes=[]
  const listener=vscode.workspace.onDidChangeTextDocument(event=>{if(event.contentChanges.length)writes.push({uri:event.document.uri.toString(),reason:event.reason,version:event.document.version})})
  const target=(tag,view,name)=>{
    const shape=view.geometry.find(g=>g.kind==='point'&&g.path.join('.')===name);assert.ok(shape)
    fs.writeFileSync(path.join(root,'foreign-'+tag+'.json'),JSON.stringify({point:shape.point,size:view.size,viewport:view.viewport}))
  }
  const existingRequested=process.env.NUI_TS_FOREIGN_HISTORY_EXISTING==='1'
  const childTab=()=>vscode.window.tabGroups.all.flatMap(g=>g.tabs).find(t=>t.input instanceof vscode.TabInputCustom&&t.input.uri.toString()===child.uri.toString()&&t.input.viewType==='nuinuiCAD.tsCanvas')
  let priorChildTab,priorChildScope
  try{
    if(existingRequested){
      assert.ok(!process.env.NUI_TS_FOREIGN_HISTORY_HOLD,'existing target uses a distinct lifecycle control')
      await vscode.window.showTextDocument(child,{viewColumn:vscode.ViewColumn.One,preview:false,preserveFocus:false})
      await cmd('nuinuiCAD.openCanvas')
      const existing=await sameDocumentRenderedAfter(child,0)
      assert.deepEqual(existing.geometry,foreignHistoryGeometry(12,10))
      priorChildTab=childTab();priorChildScope=(await sameDocumentNativeFrame(child)).scope
      assert.ok(priorChildTab&&priorChildScope)
      await vscode.window.showTextDocument(rootDoc,{viewColumn:vscode.ViewColumn.One,preview:false,preserveFocus:false})
      assert.equal(vscode.window.activeTextEditor.document,rootDoc)
    }
    await cmd('nuinuiCAD.openCanvas');let view=await sameDocumentRenderedAfter(rootDoc,0);assert.ok(activeOwner(rootDoc))
    if(process.env.NUI_TS_FOREIGN_HISTORY_DRAFT==='1'){
      const removeArgument=async()=>{
        const editor=await vscode.window.showTextDocument(child,{viewColumn:vscode.ViewColumn.One,preview:false,preserveFocus:false})
        const at=child.getText().indexOf('segment(base,last)')+'segment(base,'.length;assert.ok(at>=0)
        assert.ok(await editor.edit(edit=>edit.delete(new vscode.Range(child.positionAt(at),child.positionAt(at+4)))))
        editor.selection=new vscode.Selection(child.positionAt(at),child.positionAt(at))
        return editor
      }
      await removeArgument();const draft=child.getText(),draftVersion=child.version
      assert.equal(draft,childText.replace('segment(base,last)','segment(base,)'))
      const before=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(row=>row.type==='referencePickStatus').length
      const priorRefusals=(await cmd('nuinuiCAD.testTsCanvasCommandContext')).commandEvents.filter(event=>event==='native-history:foreign-pick-needs-own-preview').length
      await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).visualSources.includes(child.uri.toString()),'actual foreign source Pick key enabled')
      write({step:'foreign draft prior refused'})
      await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).commandEvents.filter(event=>event==='native-history:foreign-pick-needs-own-preview').length>priorRefusals,'refuse foreign blank before staging importer Pick')
      assert.equal((await cmd('nuinuiCAD.testTsCanvasHistory')).filter(row=>row.type==='referencePickStatus').length,before)
      assert.equal(child.getText(),draft);assert.equal(child.version,draftVersion);assert.equal(rootDoc.getText(),original);assert.equal(rootDoc.version,rootVersion)
      assert.equal(childTab(),undefined)
      await replace(child,childText);await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).findLast(row=>row.type==='rendered'&&row.generation>view.generation&&!row.diagnostic&&row.geometry?.some(g=>g.path.join('.')==='item.tip')),'parent current restored geometry while Source owns focus')
      await vscode.window.showTextDocument(child,{viewColumn:vscode.ViewColumn.One,preview:false,preserveFocus:false});await cmd('nuinuiCAD.openCanvas')
      view=await sameDocumentRenderedAfter(child,0);assert.ok(activeOwner(child))
      await removeArgument();const beforePickVersion=child.version,counts=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(row=>row.type==='referencePickStatus').length
      await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).visualSources.includes(child.uri.toString()),'actual own draft Pick key enabled')
      write({step:'foreign own draft Pick ready'})
      const ready=await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(row=>row.type==='referencePickStatus').slice(counts).find(row=>row.status==='ready'),'actual current destination draft Pick')
      await until(()=>activeOwner(child),'destination Canvas owns Pick')
      const point=view.geometry.find(row=>row.path.join('.')==='tip').point
      write({step:'foreign own draft target',x:ready.size.width/2+ready.viewport.panX+point.x*ready.viewport.zoom,y:ready.size.height/2+ready.viewport.panY-point.y*ready.viewport.zoom})
      await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).some(row=>row.type==='referencePickStatus'&&row.request===ready.request&&row.status==='staged'),'destination draft point staged')
      await cmd('nuinuiCAD.testTsCanvasHoldPick',true)
      try{
        const busyBefore=(await cmd('nuinuiCAD.testTsCanvasCommandContext')).busyCount
        write({step:'foreign own draft confirm'})
        await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).some(row=>row.type==='referencePickVerified'&&row.request===ready.request),'actual held destination Pick verification')
        assert.equal((await cmd('nuinuiCAD.testTsCanvasCommandContext')).nativeEditPending,true)
        write({step:'foreign own draft verification held'})
        await until(()=>fs.existsSync(path.join(root,'foreign-draft-busy-keys')),'actual native history/save keys during held Pick')
        await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).busyCount>=busyBefore+3,'three explicit native busy refusals')
        assert.equal(child.getText(),draft);assert.equal(child.version,beforePickVersion);assert.equal(fs.readFileSync(child.uri.fsPath,'utf8'),childText)
      }finally{await cmd('nuinuiCAD.testTsCanvasHoldPick',false)}
      const expected=childText.replace('segment(base,last)','segment(base,tip)')
      await until(()=>child.getText()===expected&&child.version===beforePickVersion+1,'one exact destination draft Pick write')
      assert.equal(rootDoc.getText(),original);assert.equal(rootDoc.version,rootVersion);assert.equal(dep.getText(),depText);assert.equal(dep.version,depVersion)
      assert.equal(writes.filter(row=>row.uri!==child.uri.toString()).length,0)
      write({step:'foreign own draft physical Pick and busy history verified',writes})
      await child.save();await cmd('workbench.action.closeAllEditors');return
    }
    target('root',view,'item.tip');write({step:'foreign root ready'})
    await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='item.tip'},'actual selected imported point')
    assert.ok(activeOwner(rootDoc));assert.equal(writes.length,0);write({step:'foreign selection only unchanged'})
    const hold=process.env.NUI_TS_FOREIGN_HISTORY_HOLD
    if(hold==='focus'||hold==='dependency'){
      const owner='source:'+child.uri.toString(),before=(await cmd('nuinuiCAD.testTsCanvasCommandContext')).commandEvents.filter(e=>e==='native-history:foreign-canvas-refused').length
      await until(()=>fs.existsSync(path.join(root,'foreign-open-held')),'actual provider resolve held')
      assert.equal(inputKey(),owner);assert.equal(writes.length,0)
      const start=transitions.length
      write({step:'foreign provider actually held',owner})
      if(hold==='focus'){
        await until(()=>transitions.slice(start).some(key=>key!==owner),'actual focus detour during native open')
        write({step:'foreign actual detour observed',transitions:transitions.slice(start)})
        await until(()=>inputKey()===owner,'actual returned Source after detour')
      }else{
        // Two real editor events on a tracked dependency, but unchanged
        // root/target documents and final dependency bytes.
        const text='// native handoff lease ABA\n'
        const change=new vscode.WorkspaceEdit();change.insert(dep.uri,dep.positionAt(depText.length),text)
        assert.equal(await vscode.workspace.applyEdit(change),true)
        const reset=new vscode.WorkspaceEdit();reset.delete(dep.uri,new vscode.Range(dep.positionAt(depText.length),dep.positionAt(depText.length+text.length)))
        assert.equal(await vscode.workspace.applyEdit(reset),true)
        assert.equal(dep.getText(),depText);assert.equal(dep.version,depVersion+2)
      }
      assert.equal(rootDoc.version,rootVersion);assert.equal(child.version,childVersion)
      write({step:'foreign held changed then restored',hold,transitions:transitions.slice(start),depVersion:dep.version,writes})
      await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).commandEvents.filter(e=>e==='native-history:foreign-canvas-refused').length>before,'late provider resolution was refused')
      assert.equal(rootDoc.getText(),original);assert.equal(child.getText(),childText);assert.equal(rootDoc.version,rootVersion);assert.equal(child.version,childVersion)
      assert.equal(vscode.window.tabGroups.all.flatMap(group=>group.tabs).filter(tab=>tab.input instanceof vscode.TabInputCustom&&tab.input.uri.toString()===child.uri.toString()).length,0)
      assert.deepEqual(writes.map(row=>row.uri),hold==='dependency'?[dep.uri.toString(),dep.uri.toString()]:[])
      write({step:'foreign late provider resolution refused without write',hold,writes,depVersion:dep.version})
      await cmd('workbench.action.closeAllEditors')
      return
    }
    await until(()=>activeOwner(child),'destination native Canvas is exact imported document')
    view=await sameDocumentRenderedAfter(child,0);assert.ok(view.geometry.some(g=>g.path.join('.')==='tip'),'destination own entry current')
    if(existingRequested){
      assert.equal(childTab(),priorChildTab,'existing native target tab is reused')
      assert.notEqual((await sameDocumentNativeFrame(child)).scope.session,priorChildScope.session,'destination owns a fresh renderer')
      write({step:'foreign existing target native tab reused without close',owner:child.uri.toString()})
    }
    assert.equal(rootDoc.getText(),original);assert.equal(child.getText(),childText);assert.equal(writes.length,0)
    write({step:'foreign destination opened with zero writes'})
    await until(()=>fs.existsSync(path.join(root,'foreign-old-released')),'old native pointer released')
    assert.equal(writes.length,0);target('target',view,'tip');write({step:'foreign fresh target ready'})
    await until(()=>fs.existsSync(path.join(root,'foreign-target-released'))&&child.version===childVersion+1,'fresh native target edit')
    const changed=child.getText(),matched=changed.match(/const tip=point\(([-+\d.eE]+),\s*([-+\d.eE]+)\)/)
    assert.ok(matched&&changed!==childText);assert.equal(changed.replace(matched[0],'const tip=point(12,10)'),childText)
    view=await sameDocumentRenderedAfter(child,view.generation)
    assert.deepEqual(view.geometry.find(g=>g.path.join('.')==='tip')?.point,{x:Number(matched[1]),y:Number(matched[2])})
    assert.ok(activeOwner(child));assert.equal(rootDoc.version,rootVersion);assert.equal(rootDoc.getText(),original)
    assert.deepEqual(writes.map(row=>row.uri),[child.uri.toString()])
    const childScope=(await sameDocumentNativeFrame(child)).scope
    const originalGeometry=foreignHistoryGeometry(12,10),changedGeometry=foreignHistoryGeometry(Number(matched[1]),Number(matched[2]))
    assert.deepEqual(view.geometry,changedGeometry)
    view=await sourceVisibleUndoOrRedo(child,'undo',()=>child.getText()===childText,'foreign-target',view,'guide',{beforeText:changed,afterText:childText,beforeGeometry:changedGeometry,afterGeometry:originalGeometry},true)
    assert.deepEqual(view.geometry.find(g=>g.path.join('.')==='tip')?.point,{x:12,y:10})
    assert.equal((await sameDocumentNativeFrame(child)).scope.session,childScope.session)
    view=await sourceVisibleUndoOrRedo(child,'redo',()=>child.getText()===changed,'foreign-target',view,'guide',{beforeText:childText,afterText:changed,beforeGeometry:originalGeometry,afterGeometry:changedGeometry},true)
    assert.deepEqual(view.geometry.find(g=>g.path.join('.')==='tip')?.point,{x:Number(matched[1]),y:Number(matched[2])})
    assert.equal((await sameDocumentNativeFrame(child)).scope.session,childScope.session)
    assert.equal(rootDoc.version,rootVersion);assert.equal(rootDoc.getText(),original)
    assert.deepEqual(writes.map(row=>row.uri),[child.uri.toString(),child.uri.toString(),child.uri.toString()])
    if(process.env.NUI_TS_NATIVE_HISTORY_ALIAS==='1'){
      for(const doc of [rootDoc,child]){
        const actual=fs.realpathSync(doc.uri.fsPath)
        assert.notEqual(doc.uri.fsPath,actual)
        assert.deepEqual(vscode.workspace.textDocuments.filter(d=>d.uri.scheme==='file'&&fs.existsSync(d.uri.fsPath)&&fs.realpathSync(d.uri.fsPath)===actual),[doc],'one exact native document for workspace alias')
      }
      write({step:'foreign workspace alias exact root and target native URI',root:rootDoc.uri.toString(),target:child.uri.toString()})
    }
    await child.save();await cmd('workbench.action.closeAllEditors')
    const missingRoot=await open('history-no-entry-root.ts'),missing=await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(root,'history-no-entry.ts')))
    const missingVersion=missing.version,missingRootVersion=missingRoot.version
    await cmd('nuinuiCAD.openCanvas');view=await sameDocumentRenderedAfter(missingRoot,0);assert.ok(activeOwner(missingRoot))
    target('missing',view,'item.tip');const before=(await cmd('nuinuiCAD.testTsCanvasCommandContext')).commandEvents.filter(e=>e==='native-history:foreign-canvas-refused').length
    write({step:'foreign missing entry ready'})
    await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).commandEvents.filter(e=>e==='native-history:foreign-canvas-refused').length>before,'actual no-entry refusal')
    assert.ok(activeOwner(missingRoot));assert.equal(missing.version,missingVersion);assert.equal(missingRoot.version,missingRootVersion)
    write({step:'foreign missing entry refused'})
    await until(()=>fs.existsSync(path.join(root,'foreign-missing-released')),'missing entry pointer released')
    assert.equal(missing.version,missingVersion);assert.equal(missingRoot.version,missingRootVersion)
  }finally{listener.dispose();for(const item of tabListeners)item.dispose()}
  await cmd('workbench.action.closeAllEditors')
}
const testImportedConvert=async()=>{
  const doc=await open('imported-convert.ts'),initial=doc.getText()
  const provider=await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(root,'imported-points.ts')))
  const providerText=provider.getText(),providerVersion=provider.version
  await cmd('nuinuiCAD.openCanvas');let view=await renderedAfter(0),text=initial
  assert.ok(!view.diagnostic);await until(canvasActive,'imported conversion Canvas active')
  const geometry=view.geometry,states=[initial]
  if(customHistoryPrototype)assert.deepEqual(geometry,importedHistoryGeometry())
  const source=async name=>{
    const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    await cmd('workbench.action.focusActiveEditorGroup')
    const at=text.indexOf('const '+name+'=')+6
    const selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at+name.length))
    let seen=editor.selection.isEqual(selection)
    const listener=vscode.window.onDidChangeTextEditorSelection(event=>{if(event.textEditor===editor&&event.selections[0]?.isEqual(selection))seen=true})
    try{editor.selection=selection;await until(async()=>seen&&editor.selection.isEqual(selection)&&(await cmd('nuinuiCAD.testTsCanvasCommandContext')).reveal,'current imported Source selection')}finally{listener.dispose()}
    return editor
  }
  for(const [name,command,old,next] of [
    ['a','convertPointToCoordinate','xy(A, /*mm*/ 3, 0)','pt(/*mm*/ A.x + 3, A.y + 0)'],
    ['b','convertPointToAngleDistanceOffset','xy(A, 0, 4)','ray(A, 90, 4)'],
    ['c','convertPointToCoordinate','ray(A, 0, 3)','pt(A.x + 3, A.y + 0)'],
    ['d','convertPointToXYOffset','ray(A, 0, 3)','xy(A, 3, 0)'],
    ['e','convertPointToXYOffset','pt(A.x + 3, A.y + 0)','xy(A, 3, 0)'],
    ['f','convertPointToAngleDistanceOffset','pt(A.x + 3, A.y + 0)','ray(A, 0, 3)'],
  ]){
    const editor=await source(name),version=doc.version
    if(name==='a'){
      const actions=await cmd('vscode.executeCodeActionProvider',doc.uri,editor.selection,'refactor.rewrite')
      const action=actions.find(a=>a.command?.command==='nuinuiCAD.tsConvertPointRefactor'&&a.command.arguments[0].to==='point')
      assert.ok(action);await cmd(action.command.command,...action.command.arguments)
    }else if(name==='b'){
      const history=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
      await cmd('nuinuiCAD.testTsPointConversionDecision',false)
      await cmd('nuinuiCAD.'+command)
      await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history).some(o=>o.type==='pointConversionStatus'&&o.state==='cancelled'),'actual native approximation declined')
      assert.equal(doc.version,version);assert.equal(doc.getText(),text)
      await source(name);await cmd('nuinuiCAD.testTsPointConversionDecision',true);await cmd('nuinuiCAD.'+command)
    }else await cmd('nuinuiCAD.'+command)
    const expected=text.replace('const '+name+'='+old,'const '+name+'='+next)
    assert.notEqual(expected,text)
    await until(()=>doc.getText()===expected,'actual imported conversion '+name)
    assert.equal(doc.version,version+1);view=await renderedAfter(view.generation)
    assert.deepEqual(view.geometry,geometry);assert.equal(provider.getText(),providerText);assert.equal(provider.version,providerVersion)
    text=expected;states.push(text)
  }
  if(customHistoryPrototype){
    const expectedGeometry=importedHistoryGeometry()
    view=await sourceVisibleUndoOrRedo(doc,'undo',()=>doc.getText()===states.at(-2),'imported-root',view,'other',{beforeText:states.at(-1),afterText:states.at(-2),beforeGeometry:expectedGeometry,afterGeometry:expectedGeometry})
    view=await sourceVisibleUndoOrRedo(doc,'redo',()=>doc.getText()===states.at(-1),'imported-root',view,'other',{beforeText:states.at(-2),afterText:states.at(-1),beforeGeometry:expectedGeometry,afterGeometry:expectedGeometry})
  }else{
    for(const expected of states.slice(0,-1).reverse())await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===expected)
    for(const expected of states.slice(1))await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===expected)
  }
  assert.equal(provider.getText(),providerText);assert.equal(provider.version,providerVersion)
  write({step:'TS imported alias all six direct routes, actual registered Refactor, explicit native-WASM approximation test decision, other coincident export and provider unchanged, one edit each and native Undo/Redo PASS'})
  await cmd('workbench.action.closeAllEditors')
}

const testSourceConvert=async()=>{
  const doc=await open('source-convert.ts'),initial=doc.getText()
  await cmd('nuinuiCAD.openCanvas');let view=await renderedAfter(0),text=initial
  const originalGeometry=view.geometry
  if(customHistoryPrototype)assert.deepEqual(originalGeometry,conversionHistoryGeometry())
  const select=async(name)=>{
    const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    await cmd('workbench.action.focusActiveEditorGroup')
    const start=doc.getText().indexOf('const '+name+'=')+'const '.length
    assert.ok(start>=0)
    editor.selection=new vscode.Selection(doc.positionAt(start),doc.positionAt(start+name.length))
    await until(async()=>vscode.window.activeTextEditor===editor&&(await cmd('nuinuiCAD.testTsCanvasCommandContext')).reveal===true,'source conversion current editor')
    return editor
  }
  const direct=async(name,command,old,replacement,route)=>{
    await select(name);const version=doc.version
    const expected=text.replace(old,replacement);assert.notEqual(expected,text)
    if(route)write({step:'TS conversion '+name+' '+route});else await cmd('nuinuiCAD.'+command)
    await until(()=>doc.getText()===expected,'exact conversion '+name)
    assert.equal(doc.version,version+1)
    view=await renderedAfter(view.generation);text=doc.getText()
    assert.deepEqual(view.geometry,originalGeometry)
  }
  const refactorActions=async(name)=>{
    const editor=await select(name),before=doc.version,history=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
    const actions=await cmd('vscode.executeCodeActionProvider',doc.uri,editor.selection,'refactor.rewrite')
    const own=actions.filter(a=>a.command?.command==='nuinuiCAD.tsConvertPointRefactor')
    assert.equal(doc.version,before)
    assert.equal((await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history).filter(o=>o.type==='pointConversionStatus').length,0)
    return own
  }
  const byForm=async(name)=> (await refactorActions(name)).map(a=>a.command.arguments[0].to).sort()
  assert.deepEqual(await byForm('absolute'),['offset','polar'])
  assert.deepEqual(await byForm('a'),['point','polar'])
  assert.deepEqual(await byForm('f'),['offset','point'])
  const stale=(await refactorActions('a')).find(a=>a.command.arguments[0].to==='point')
  await select('absolute');await cmd(stale.command.command,...stale.command.arguments)
  assert.equal(doc.getText(),initial)
  write({step:'Registered Source Refactor excludes same form, no conversion starts on listing, stale action refused'})
  await direct('a','convertPointToCoordinate','CAD.offset(base, /* keep */ dx, dx+2)','CAD.point(/* keep */ base.x + dx, base.y + (dx+2))','palette')
  await direct('b','convertPointToXYOffset','CAD.point(base.x + dx, base.y - 2)','CAD.offset(base, dx, -2)','key')
  await direct('c','convertPointToAngleDistanceOffset','CAD.point({x: base.x + 3, y: base.y + 0})','CAD.polar({from: base, angle: 0, distance: 3})','key')
  await direct('e','convertPointToXYOffset','CAD.polar({from:base, angle:0, distance:-4})','CAD.offset({from:base, dx:-4, dy:-0})')
  const action=(await refactorActions('f')).find(a=>a.command.arguments[0].to==='point')
  assert.ok(action);const actionVersion=doc.version,actionExpected=text.replace('CAD.polar(base, 0, 4)','CAD.point(base.x + 4, base.y + 0)')
  await cmd(action.command.command,...action.command.arguments)
  await until(()=>doc.getText()===actionExpected,'actual registered Refactor action writes expected source')
  assert.equal(doc.version,actionVersion+1);view=await renderedAfter(view.generation);text=doc.getText()
  assert.deepEqual(view.geometry,originalGeometry);write({step:'Current registered Source Refactor executes exact conversion'})
  await select('d');const before=text,version=doc.version
  // The registered command returns after creating the asynchronous proof.
  const waitConfirmation=async(history,step)=>{
    await until(async()=>{const rows=(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history).filter(o=>o.type==='pointConversionStatus');const failure=rows.find(o=>o.state==='finished'&&o.diagnostic);if(failure)throw Error(failure.diagnostic);return rows.some(o=>o.state==='confirming')},step)
    write({step})
  }
  const cancelHistory=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
  await cmd('nuinuiCAD.testTsPointConversionDecision',false)
  await cmd('nuinuiCAD.convertPointToAngleDistanceOffset');await waitConfirmation(cancelHistory,'TS conversion approximate cancel ready')
  await until(async()=>{const history=await cmd('nuinuiCAD.testTsCanvasHistory');return history.some(o=>o.type==='pointConversionStatus'&&o.state==='cancelled')},'native approximation declined')
  assert.equal(doc.getText(),before);assert.equal(doc.version,version)
  await select('d')
  const acceptHistory=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
  await cmd('nuinuiCAD.testTsPointConversionDecision',true)
  await cmd('nuinuiCAD.convertPointToAngleDistanceOffset');await waitConfirmation(acceptHistory,'TS conversion approximate accept ready')
  const expected=before.replace('CAD.offset(base, 0, 4)','CAD.polar(base, 90, 4)')
  await until(()=>doc.getText()===expected,'approximation accepted exact source')
  assert.equal(doc.version,version+1);view=await renderedAfter(view.generation)
  assert.deepEqual(view.geometry,originalGeometry)
  if(visibleHistory){
    const expectedGeometry=conversionHistoryGeometry()
    view=await sourceVisibleUndoOrRedo(doc,'undo',()=>doc.getText()===before,'convert',view,'probeEdge',{beforeText:expected,afterText:before,beforeGeometry:expectedGeometry,afterGeometry:expectedGeometry})
    view=await sourceVisibleUndoOrRedo(doc,'redo',()=>doc.getText()===expected,'convert',view,'probeEdge',{beforeText:before,afterText:expected,beforeGeometry:expectedGeometry,afterGeometry:expectedGeometry})
  }else{
    await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===before)
    await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===expected)
  }
  await cmd('nuinuiCAD.openCanvas');await renderedAfter(0);await until(canvasActive,'reopened conversion Canvas')
  const editor=await select('a'),oldVersion=doc.version,oldText=doc.getText(),selected=editor.selection
  const heldHistory=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
  await cmd('nuinuiCAD.testTsPointConversionHold',true)
  await cmd('nuinuiCAD.convertPointToXYOffset')
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(heldHistory).some(o=>o.type==='pointConversionStatus'&&o.state==='verification held'),'actual fresh conversion verification held')
  const other=doc.positionAt(oldText.indexOf('const absolute=')+6)
  editor.selection=new vscode.Selection(other,other)
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(heldHistory).some(o=>o.type==='pointConversionStatus'&&o.state==='finished'),'caret departure retires conversion')
  editor.selection=selected
  await cmd('nuinuiCAD.testTsPointConversionHold',false)
  assert.equal(doc.getText(),oldText);assert.equal(doc.version,oldVersion)
  write({step:'TS pending conversion caret departure and return refuses late actual proof'})
  write({step:'TS direct point conversion six source routes, test-host approximation decision cancel/accept, exact geometry and Undo/Redo PASS'})
  await cmd('nuinuiCAD.openCanvas');await until(canvasActive,'Canvas enabled for target eligibility witness')
  const targetView=await renderedAfter(0)
  const edge=targetView.geometry.find(g=>g.path.join('.')==='probeEdge')
  assert.ok(edge&&edge.kind==='segment')
  const x=(edge.start.x+edge.end.x)/2,y=(edge.start.y+edge.end.y)/2
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'click',x:targetView.size.width/2+targetView.viewport.panX+x*targetView.viewport.zoom,y:targetView.size.height/2+targetView.viewport.panY-y*targetView.viewport.zoom})
  const targetState=()=>cmd('nuinuiCAD.testTsCanvasCommandContext')
  await until(async()=>{const o=await observation(),s=await targetState();return o?.type==='selection'&&o.path?.join('.')==='probeEdge'&&s.clearSelection===true&&s.pointConversion===false},'line-only selection cannot convert points')
  write({step:'TS conversion select formula point'})
  await until(async()=>{const o=await observation(),s=await targetState();return o?.type==='selection'&&o.path?.join('.')==='computed'&&s.clearSelection===true&&s.pointConversion===false},'formula-only selection cannot introduce a new base')
  write({step:'TS conversion mix absolute and formula'})
  await until(async()=>{const o=await observation(),s=await targetState();return o?.type==='selection'&&o.paths?.some(p=>p.join('.')==='absolute')&&o.paths?.some(p=>p.join('.')==='computed')&&s.pointConversion===true},'mixed selection permits its absolute point')
  write({step:'Canvas conversion target context distinguishes line, formula, and mixed valid target'})
  for(const action of ['cancel','stale','visualEscape','visual','multiStale','multi','hidden','decline','visible']){
    const multi=action.startsWith('multi')
    const source=multi?undefined:await select('absolute'),startVersion=doc.version
    const generation=(await observation()).generation
    if(multi){
      if(action==='multiStale')await cmd('nuinuiCAD.testTsPointConversionHold',true)
      write({step:'TS select two absolute points '+action})
      await until(async()=>{
        const o=await observation()
        return o?.type==='selection'&&JSON.stringify(o.paths?.map(p=>p.join('.')).sort())===JSON.stringify(['absolute','second'])&&
          (await cmd('nuinuiCAD.testTsCanvasCommandContext')).clearSelection
      },'Canvas Shift selection of both targets')
    }
    const history=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
    const polar=action==='decline'||action==='visible'
    if(polar)await cmd('nuinuiCAD.testTsPointConversionDecision',action==='visible')
    write({step:'TS base '+action})
    if(action==='stale'){
      await until(()=>fs.existsSync(path.join(root,'ts-base-open')),'base picker open')
      source.selection=new vscode.Selection(0,0,0,0)
    }
    if(action.startsWith('visual')||action==='multi'){
      const selected=action==='visualEscape'||action==='multi'?'a':'twinOrigin'
      await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history).some(o=>
        o.type==='referencePickStatus'&&o.status==='staged'&&o.diagnostic===selected),'base staged in shared Reference Pick '+action)
      assert.equal(doc.version,startVersion);assert.equal(doc.getText(),expected)
      write({step:'TS base staged without a source edit '+action})
    }
    if(action==='multiStale'){
      const status=async state=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history).some(o=>o.type==='pointConversionStatus'&&o.state===state)
      await until(()=>status('verification held'),'verified multi-target proposal')
      if(process.env.NUI_TS_CONVERSION_HISTORY_BOUNDARY==='1'){
        const before=(await targetState()).busyCount;assert.equal((await targetState()).nativeEditPending,true)
        write({step:'TS conversion native history busy proof'})
        await until(()=>fs.existsSync(path.join(root,'conversion-busy-keys')),'actual physical history and save during held conversion')
        await until(async()=>(await targetState()).busyCount>=before+3,'three native busy refusals for conversion')
        assert.equal(doc.version,startVersion);assert.equal(doc.getText(),expected);assert.equal(fs.readFileSync(doc.uri.fsPath,'utf8'),initial)
        write({step:'TS conversion native history busy verified'})
      }
      write({step:'TS replace selection during actual proof'})
      await until(()=>status('finished'),'second selection cancels multi-target proposal')
      await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='absolute'},'replacement Canvas selection')
      await cmd('nuinuiCAD.testTsPointConversionHold',false)
      assert.equal(doc.version,startVersion);assert.equal(doc.getText(),expected)
      continue
    }
    if(polar)await waitConfirmation(history,'base approximation '+action)
    if(action==='cancel'||action==='stale'||action==='visualEscape'||action==='decline'){
      await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history).some(o=>o.type==='pointConversionStatus'&&o.state==='finished'&&!o.diagnostic),'base cancelled '+action)
      assert.equal(doc.version,startVersion);assert.equal(doc.getText(),expected)
      continue
    }
    let converted=expected.replace('CAD.point(20,30)',polar?'CAD.polar(visibleOrigin, 90,4)':
      action==='visual'?'CAD.offset(twinOrigin, 0,4)':action==='multi'?'CAD.offset(a, 7,5)':'CAD.offset(hiddenOrigin, 0,4)')
    if(action==='multi')converted=converted.replace('CAD.point(30,30)','CAD.offset(a, 17,5)')
    await until(()=>doc.getText()===converted,'exact chosen base '+action)
    assert.equal(doc.version,startVersion+1)
    if(action==='multi'||action==='visual'){
      const accepted=await renderedAfter(generation)
      assert.deepEqual(accepted.geometry,originalGeometry)
      if(action==='multi')assert.deepEqual(accepted.selectedPaths.map(p=>p.join('.')).sort(),['absolute','second'])
    }
    await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===expected)
    await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===converted)
    if(!polar){
      await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===expected)
      await cmd('nuinuiCAD.openCanvas');await renderedAfter(0);await until(canvasActive,'reopened base Canvas')
    }
  }
  write({step:'TS absolute point base search, shared Canvas Pick stages click/keyboard/overlap before Enter, Escape leaves Source unchanged, atomic multi selection, stale caret, hidden XY, visible polar decline/accept and Undo/Redo PASS'})
  await cmd('workbench.action.closeAllEditors')
  const polarDoc=await open('polar-multi.ts'),polarOriginal=polarDoc.getText()
  await cmd('nuinuiCAD.openCanvas');const polarView=await renderedAfter(0)
  for(const action of ['declineSecond','acceptBoth']){
    const before=polarDoc.version,history=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
    await cmd('nuinuiCAD.testTsPointConversionDecision',[true,action==='acceptBoth'])
    write({step:'TS multi polar select '+action})
    await until(async()=>{const o=await observation();return o?.type==='selection'&&JSON.stringify(o.paths?.map(p=>p.join('.')).sort())===JSON.stringify(action==='acceptBoth'?['computed','p','q']:['p','q'])&&(await cmd('nuinuiCAD.testTsCanvasCommandContext')).pointConversion===true},'two polar conversion targets selected')
    write({step:'TS multi polar menu '+action})
    await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history).filter(o=>o.type==='pointConversionStatus'&&o.state==='confirming').length===2,'two independent approximation confirmations')
    if(action==='declineSecond'){
      await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history).some(o=>o.type==='pointConversionStatus'&&o.state==='finished'),'declined second approximation finishes')
      assert.equal(polarDoc.getText(),polarOriginal);assert.equal(polarDoc.version,before)
      continue
    }
    const next=polarOriginal.replace('point(10,24)','polar(base, 90,4)').replace('point(10,28)','polar(base, 90,8)')
    await until(()=>polarDoc.getText()===next,'both polar approximations explicitly accepted')
    assert.equal(polarDoc.version,before+1)
    const accepted=await renderedAfter(polarView.generation);assert.deepEqual(accepted.geometry,polarView.geometry);assert.deepEqual(accepted.selectedPaths.map(p=>p.join('.')).sort(),['computed','p','q'])
    await sourceUndoOrRedo(polarDoc,'undo',()=>polarDoc.getText()===polarOriginal)
    await sourceUndoOrRedo(polarDoc,'redo',()=>polarDoc.getText()===next)
  }
  write({step:'Actual Canvas Angle-Distance submenu multi conversion: separate approximate approvals, decline second atomic refusal, accept both one edit and Undo/Redo PASS'})
  await cmd('workbench.action.closeAllEditors')
}

const testPreviewArtifact=async()=>{
  const doc=await open('preview-artifact.ts')
  const dependency=await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(root,'preview-width.ts')))
  const evidence=async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='previewArtifactObserved')
  const checkFrame=async(view,x,deliveries)=>{
    assert.ok(view.geometry,JSON.stringify(view))
    assert.deepEqual(view.geometry.find(g=>g.path.join('.')==='tip').point,{x,y:0})
    assert.deepEqual(view.geometry.find(g=>g.path.join('.')==='edge').end,{x,y:0})
    const rows=(await evidence()).filter(o=>o.generation===view.generation)
    assert.deepEqual(rows.filter(o=>o.phase==='seed'||o.phase==='reference').map(o=>o.phase),deliveries)
    assert.ok(rows.filter(o=>o.phase==='seed').every(o=>o.bytes===fs.statSync(path.join(__dirname,'../../vscode-extension/dist/pattern-runtime/geometry.wasm')).size))
    assert.ok(rows.filter(o=>o.phase==='reference').every(o=>o.bytes===0))
    assert.equal(rows.filter(o=>o.phase==='workerStart').length,1)
    assert.deepEqual(rows.filter(o=>o.phase==='worker').map(o=>[o.requests,o.responses]),[[1,1]])
    assert.equal(rows.filter(o=>o.phase==='confirmed').length,1)
    return rows
  }
  const initialStart=Date.now()
  await cmd('nuinuiCAD.openCanvas');let view=await renderedAfter(0)
  const initialRows=await checkFrame(view,40,['seed'])
  write({step:'preview artifact initial',elapsed:Date.now()-initialStart,rows:initialRows})
  const edit=async(target,from,to,x,deliveries)=>{
    const version=target.version,offset=target.getText().indexOf(from)
    assert.ok(offset>=0)
    const change=new vscode.WorkspaceEdit()
    change.replace(target.uri,new vscode.Range(target.positionAt(offset),target.positionAt(offset+from.length)),to)
    const start=Date.now();assert.equal(await vscode.workspace.applyEdit(change),true);const sourceMs=Date.now()-start
    assert.equal(target.version,version+1)
    view=await renderedAfter(view.generation)
    const canvasMs=Date.now()-start
    const rows=await checkFrame(view,x,deliveries)
    write({step:'preview artifact source edit',sourceMs,canvasMs,x,rows})
  }
  await edit(doc,'dx=30','dx=31',41,['reference'])
  await edit(doc,'dx=31','dx=32',42,['reference'])
  await edit(doc,'dx=32','dx=33',43,['reference'])
  await edit(dependency,'width=10','width=12',45,['reference'])
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'losePreviewArtifact',x:0,y:0})
  await until(async()=>(await evidence()).some(o=>o.generation===view.generation&&o.phase==='lost'),'actual renderer byte custody lost')
  await edit(doc,'dx=33','dx=34',46,['reference','seed'])
  // Retain the real Canvas while proving that the native workbench
  // Undo/Redo command is routed to the Source editor, not the webview.
  const undoRedo=async(operation,expected)=>{
    const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preview:false,preserveFocus:false})
    await until(()=>panels('nuinuiCAD.tsCanvas')===1&&vscode.window.activeTextEditor===editor
      &&vscode.window.tabGroups.activeTabGroup.activeTab?.input?.uri?.fsPath===doc.uri.fsPath,'Source active and Canvas retained')
    await cmd('workbench.action.focusActiveEditorGroup')
    const prior=editor.selection
    await cmd('editor.action.selectAll')
    await until(()=>vscode.window.activeTextEditor===editor&&doc.getText(editor.selection)===doc.getText(),'actual native Source routing')
    editor.selection=prior
    await cmd(operation)
    await until(expected,'actual native editor '+operation)
  }
  const undoGeneration=view.generation
  await undoRedo('undo',()=>doc.getText().includes('dx=33'))
  view=await renderedAfter(undoGeneration);await checkFrame(view,45,['reference'])
  const redoGeneration=view.generation
  await undoRedo('redo',()=>doc.getText().includes('dx=34'))
  view=await renderedAfter(redoGeneration);await checkFrame(view,46,['reference'])
  // The existing VS Code developer command really recreates the webview
  // document in the same panel, rather than clearing a cache in a mock.
  const prior=view.generation
  await cmd('workbench.action.focusSecondEditorGroup');await until(canvasActive,'Canvas active before native webview reload')
  await cmd('workbench.action.webview.reloadWebviewAction')
  view=await renderedAfter(prior);await checkFrame(view,46,['seed'])
  await edit(doc,'dx=34','dx=35',47,['reference'])
  // Lose the exact pending artifact token between the real Worker result
  // and native acceptance. Geometry is still the validated Worker result;
  // it must not become a future Pick predecessor or confirm artifact bytes.
  const lostPrior=view.generation
  await cmd('nuinuiCAD.testTsCanvasHold',true)
  try{
    const offset=doc.getText().indexOf('dx=35')
    assert.ok(offset>=0)
    const change=new vscode.WorkspaceEdit()
    change.replace(doc.uri,new vscode.Range(doc.positionAt(offset),doc.positionAt(offset+5)),'dx=36')
    assert.equal(await vscode.workspace.applyEdit(change),true)
    const held=await until(async()=>{const o=await observation();return o?.type==='candidate'&&o.generation>lostPrior?o:undefined},'real Worker candidate awaiting native acceptance')
    await cmd('nuinuiCAD.testTsCanvasInput',{action:'losePreviewArtifact',x:0,y:0})
    await until(async()=>(await evidence()).some(o=>o.generation===held.generation&&o.phase==='lost'),'pending artifact custody lost')
  }finally{await cmd('nuinuiCAD.testTsCanvasHold',false)}
  view=await renderedAfter(lostPrior)
  assert.deepEqual(view.geometry.find(g=>g.path.join('.')==='tip').point,{x:48,y:0})
  const lostRows=(await evidence()).filter(o=>o.generation===view.generation)
  assert.deepEqual(lostRows.filter(o=>o.phase==='seed'||o.phase==='reference').map(o=>[o.phase,o.bytes]),[['reference',0]])
  assert.deepEqual(lostRows.filter(o=>o.phase==='worker').map(o=>[o.requests,o.responses]),[[1,1]])
  assert.equal(lostRows.filter(o=>o.phase==='confirmed').length,0)
  await edit(doc,'dx=36','dx=37',49,['seed'])
  write({step:'actual ordinary acceptance with lost artifact custody does not confirm bytes; next edit reseeds PASS'})
  const all=await evidence()
  assert.equal(all.filter(o=>o.phase==='workerStart').length,all.filter(o=>o.phase==='worker').length)
  write({step:'ordinary preview immutable artifact: initial, explicit source/dependency edits, loss recovery, native Undo/Redo and actual same-panel reload PASS'})
  await cmd('workbench.action.closeAllEditors')
}

const testPreviewArtifactDraft=async()=>{
  const doc=await open('fresh-pick.ts')
  await cmd('nuinuiCAD.openCanvas');const original=await renderedAfter(0)
  assert.ok(!original.diagnostic)
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preview:false})
  const startText=doc.getText()
  const draftText=startText.replace('  return {a,b,c,front,items}','  const diagnosticDraft=segment( , )\n  return {a,b,c,front,items}')
  assert.notEqual(draftText,startText)
  // Publish a real ordinary syntax failure before granting any draft
  // selection. This retires ordinary artifact custody, not the exact
  // accepted predecessor used by the subsequently certified Pick.
  const away=doc.positionAt(0)
  editor.selection=new vscode.Selection(away,away)
  await replace(doc,draftText);editor.selection=new vscode.Selection(away,away)
  const failed=await renderedAfter(original.generation)
  assert.ok(failed.diagnostic);assert.deepEqual(failed.paths,[])
  write({step:'ordinary compile diagnostic precedes provisional Pick',diagnostic:failed.diagnostic,generation:failed.generation})
  const pick=async(needle,name,expected)=>{
    const source=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preview:false})
    const offset=doc.getText().indexOf(needle)+needle.length
    assert.ok(offset>=needle.length)
    const blank=doc.positionAt(offset)
    source.selection=new vscode.Selection(blank,doc.positionAt(offset+1))
    assert.equal(doc.getText(source.selection),' ')
    await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'provisional Pick activates Canvas after ordinary diagnostic')
    const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'actual provisional Pick ready')
    const point=original.geometry.find(g=>g.path.join('.')===name).point
    await cmd('nuinuiCAD.testTsCanvasInput',{action:'click',x:ready.size.width/2+ready.viewport.panX+point.x*ready.viewport.zoom,y:ready.size.height/2+ready.viewport.panY-point.y*ready.viewport.zoom})
    await confirmPick(ready)
    await until(()=>doc.getText().includes(expected),'verified provisional Pick after diagnostic')
    await until(()=>vscode.window.activeTextEditor?.document===doc,'actual Source after Pick')
  }
  await pick('diagnosticDraft=segment(','a','diagnosticDraft=segment(a, )')
  await pick('diagnosticDraft=segment(a,','b','diagnosticDraft=segment(a,b)')
  const final=await renderedAfter(failed.generation)
  assert.ok(!final.diagnostic);assert.deepEqual(final.geometry,original.geometry)
  const history=await cmd('nuinuiCAD.testTsCanvasHistory')
  assert.ok(history.some(o=>o.type==='referenceDraftDisplay'&&o.predecessor===original.generation))
  const acceptedArtifact=history.filter(o=>o.type==='previewArtifactObserved'&&o.generation===final.generation)
  assert.deepEqual(acceptedArtifact.filter(o=>o.phase==='seed'||o.phase==='reference').map(o=>[o.phase,o.bytes]),[['reference',0]])
  assert.deepEqual(acceptedArtifact.filter(o=>o.phase==='worker').map(o=>[o.requests,o.responses]),[[1,1]])
  write({step:'ordinary diagnostic then two exact provisional Pick native edits and ordinary rendering PASS'})
  await cmd('workbench.action.closeAllEditors')
}

const testPointCreateAnchor=async()=>{
  const privateRead=process.env.NUI_TS_PRIVATE_CREATION==='1'
  if(privateRead)await cmd('nuinuiCAD.testTsSelectiveRead',true)
  const doc=await open('point-create-anchor.ts'),initial=doc.getText()
  const editor=vscode.window.activeTextEditor
  assert.ok(editor?.document===doc)
  const caret=doc.positionAt(initial.indexOf('\n\n  const b')+1)
  editor.selection=new vscode.Selection(caret,caret)
  await until(()=>vscode.window.activeTextEditor===editor&&editor.selection.active.isEqual(caret),'native Source insertion caret')
  const start=async()=>{
    await cmd('nuinuiCAD.openCanvas');const view=await renderedAfter(0);await until(canvasActive,'anchor Canvas active')
    await cmd('nuinuiCAD.createFreePointAtPointer')
    await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).creatingPoint===true,'anchor creation mode')
    return view
  }
  let view=await start()
  const originalGeometry=view.geometry
  if(privateRead){assert.equal(view.selectiveNativeCalls,3);assert.equal(view.selectiveParts,1)}
  const creationHistory=async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='pointCreationStatus')
  const create=async(stage,name,afterNames)=>{
    const version=doc.version,renderCount=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='rendered').length
    const priorHistory=(await creationHistory()).length
    const previousWorkers=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='previewArtifactObserved'&&o.phase==='workerStart').length
    const previousProofs=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='pointCreationVerified'&&o.privateVerified).length
    if(stage==='first')await cmd('nuinuiCAD.testTsCanvasHoldNativeResult',true)
    try{
      write({step:'TS anchor click '+stage})
      await until(()=>doc.version===version+1,'one native anchored creation '+stage)
      if(stage==='first'){
        const receipt=await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).heldResult,'exact native creation result held')
        assert.equal(receipt.operation,'creation');assert.equal(receipt.result,true)
        await until(async()=>(await creationHistory()).slice(priorHistory).some(o=>o.state==='awaiting native result'),'staged candidate cannot publish before native success')
        assert.equal((await creationHistory()).slice(priorHistory).some(o=>o.state==='verified publication'||o.state==='accepted point'),false)
        assert.equal((await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='rendered').slice(renderCount).some(o=>o.geometry?.some(g=>g.path.join('.')===name)),false)
      }
    }finally{if(stage==='first')await cmd('nuinuiCAD.testTsCanvasHoldNativeResult',false)}
    view=await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='rendered').slice(renderCount).findLast(o=>o.generation>view.generation&&o.geometry?.some(g=>g.path.join('.')===name)),'actual anchored creation publication '+stage)
    const body=doc.getText()
    const order=body.slice(body.indexOf('const a='),body.indexOf('const b='))
    let at=0
    for(const expected of afterNames){const found=order.indexOf('const '+expected+' = point(',at);assert.ok(found>=at,body);at=found+1}
    assert.ok(body.indexOf('const '+name+' = point(')<body.indexOf('const b='))
    assert.deepEqual(view.geometry.filter(g=>!/^P[0-9]+$/.test(g.path[0])),originalGeometry)
    assert.equal(view.geometry.filter(g=>/^P[0-9]+$/.test(g.path[0])).length,afterNames.length)
    assert.equal((await creationHistory()).slice(priorHistory).filter(o=>o.state==='verified publication').length,1)
    if(privateRead){
      assert.equal(view.selectiveNativeCalls,3+afterNames.length);assert.equal(view.selectiveNativeDispatches,3+afterNames.length);assert.equal(view.selectiveParts,1)
      const h=await cmd('nuinuiCAD.testTsCanvasHistory')
      assert.equal(h.filter(o=>o.type==='previewArtifactObserved'&&o.phase==='workerStart').length,previousWorkers,'adopted live private candidate avoids second native preview')
      const proofs=h.filter(o=>o.type==='pointCreationVerified'&&o.privateVerified)
      assert.equal(proofs.length,previousProofs+1);assert.equal(proofs.at(-1).selectiveNativeCalls,view.selectiveNativeCalls)
      assert.ok(body.includes('refs:{a}'),'new coordinate remains private drawing only')
    }
    write({step:'TS anchor accepted '+stage})
    if(stage!=='first')await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).creatingPoint===false,'anchor mode finished')
    return body
  }
  const one=await create('first','P1',['P1'])
  const two=await create('second','P2',['P1','P2'])
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===one)
  await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===two)
  view=await start()
  const three=await create('redo','P3',['P1','P2','P3'])
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===two)
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===one)
  view=await start()
  await create('undo','P2',['P1','P2'])
  assert.notEqual(doc.getText(),three)
  await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One})
  view=await start()
  const previous=view.generation,version=doc.version,history=(await creationHistory()).length
  await cmd('nuinuiCAD.testTsCanvasHoldNativeResult',true)
  try{
    write({step:'TS anchor click stale'})
    const receipt=await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).heldResult,'stale candidate exact native result held')
    assert.equal(receipt.operation,'creation');assert.equal(receipt.result,true)
    assert.equal(doc.version,version+1)
    await until(async()=>(await creationHistory()).slice(history).some(o=>o.state==='awaiting native result'),'stale creation candidate staged')
    const changed=doc.getText().replace('const a=point(-40,-20)','const a=point(-42,-20)')
    assert.notEqual(changed,doc.getText())
    await replace(doc,changed)
    await until(()=>doc.getText()===changed,'external exact text replaces pending revision')
    await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).creatingPoint===false,'external revision cancels creation mode')
    view=await renderedAfter(previous)
    assert.deepEqual(view.geometry.find(g=>g.path[0]==='a').point,{x:-42,y:-20})
    assert.equal((await creationHistory()).slice(history).some(o=>o.state==='verified publication'||o.state==='accepted point'),false)
  }finally{await cmd('nuinuiCAD.testTsCanvasHoldNativeResult',false)}
  assert.deepEqual(view.geometry.find(g=>g.path[0]==='a').point,{x:-42,y:-20})
  write({step:'TS anchor accepted stale'})
  write({step:'TS native Source insertion boundary, rapid advance, Undo/Redo anchor restoration and one edit per click, staged native success and external-change retirement PASS'})
  if(privateRead){
    for(const stage of ['cancel','revision']){
      // Reopen an actual fresh current private publication. A retained tab
      // may have an interaction observation rather than a new rendered one.
      for(const group of vscode.window.tabGroups.all)for(const tab of [...group.tabs])if(tab.input?.viewType?.endsWith('nuinuiCAD.tsCanvas'))assert.ok(await vscode.window.tabGroups.close(tab))
      await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
      view=await start()
      const text=doc.getText(),version=doc.version,oldGeometry=view.geometry
      const proofCount=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='pointCreationVerified'&&o.privateVerified).length
      const settled=(await creationHistory()).filter(o=>o.state==='private proof response settled').length
      await cmd('nuinuiCAD.testTsCanvasHoldPick',true)
      try{
        write({step:'TS private creation '+stage+' click'})
        await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='pointCreationVerified'&&o.privateVerified).length>proofCount,'actual private creation Worker proof held')
        assert.equal(doc.getText(),text);assert.equal(doc.version,version)
        write({step:'TS private creation '+stage+' held'})
        if(stage==='revision'){
          await replace(doc,text+'// identical-text round trip pending creation\n')
          await replace(doc,text)
          assert.equal(doc.version,version+2)
        }
        await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).creatingPoint===false,'private creation mode revoked')
      }finally{await cmd('nuinuiCAD.testTsCanvasHoldPick',false)}
      await until(async()=>(await creationHistory()).filter(o=>o.state==='private proof response settled').length>settled,'late private proposal actually settled after cancellation')
      assert.equal(doc.getText(),text);assert.equal(doc.version,version+(stage==='revision'?2:0))
      if(stage==='revision'){
        const fresh=await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='rendered'&&o.generation>view.generation).at(-1),'fresh exact restored source')
        assert.deepEqual(fresh.geometry,oldGeometry)
      }
      write({step:'TS private creation '+stage+' refused'})
    }
    await cmd('nuinuiCAD.testTsSelectiveRead',false)
  }
  await cmd('workbench.action.closeAllEditors')
}

const testPointCreate=async()=>{
  const doc=await open('point-create.ts'),initialVersion=doc.version,initialText=doc.getText()
  await cmd('nuinuiCAD.openCanvas');let view=await renderedAfter(0);assert.ok(!view.diagnostic);await until(canvasActive,'creation Canvas active')
  if(customHistoryPrototype)assert.deepEqual(view.geometry,createHistoryGeometry([]))
  const barrier=name=>until(()=>fs.existsSync(path.join(root,'ts-create-'+name)),name)
  await cmd('nuinuiCAD.toggleCanvasGridSnap')
  const snapped=await until(async()=>{const o=await observation();return o?.grid?.snapEnabled?o:undefined},'creation grid snap enabled')
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).createPoint===true,'creation command enabled')
  write({step:'TS creation keyboard ready'});await barrier('started')
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).creatingPoint===true,'keyboard creation mode active')
  write({step:'TS creation click ready'});await barrier('points.json')
  const positions=JSON.parse(fs.readFileSync(path.join(root,'ts-create-points.json'),'utf8'))
  const snapCoordinate=value=>{const snapped=Math.round(value/10)*10;assert.ok(Number.isFinite(snapped));return snapped===0?0:snapped}
  const world=p=>({x:snapCoordinate((p.x-snapped.size.width/2-snapped.viewport.panX)/snapped.viewport.zoom),
    y:snapCoordinate(-(p.y-snapped.size.height/2-snapped.viewport.panY)/snapped.viewport.zoom)})
  const targetNames=['P2','P3','P4']
  if(customHistoryPrototype){
    const expected=positions.map(world)
    assert.equal(positions.length,3)
    assert.equal(new Set(expected.map(p=>JSON.stringify(p))).size,3,'distinct independently snapped coordinates')
    const baseline=createHistoryGeometry([])
    assert.ok(expected.every(point=>baseline.every(row=>!Object.is(row.point.x,point.x)||!Object.is(row.point.y,point.y))),'creation positions distinct from authored baseline')
  }
  try{
    await until(async()=>{
      const history=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(r=>r.type==='pointCreationStatus')
      const failed=history.find(r=>r.state==='finished'&&r.diagnostic)
      if(failed)throw Error(failed.diagnostic)
      return doc.version===initialVersion+3
    },'three rapid coordinate creates each one edit')
    view=await until(async()=>{const h=await cmd('nuinuiCAD.testTsCanvasHistory');return h.filter(o=>o.type==='rendered').findLast(o=>targetNames.every(name=>o.geometry?.some(g=>g.path.join('.')===name)))},'all three point occurrences published')
  }catch(error){write({step:'creation diagnostic',text:doc.getText(),history:(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(-12)});throw error}
  for(const [i,name] of targetNames.entries())assert.deepEqual(view.geometry.find(g=>g.path.join('.')===name).point,world(positions[i]))
  const text=doc.getText()
  const created=targetNames.map((name,i)=>({name,...world(positions[i])}))
  const expectedText=rows=>initialText.replace('  return {anchor,edge,P1}',rows.map(({name,x,y})=>'  const '+name+' = dotPoint('+x+', '+y+')').join('\n')+'\n  return {anchor,edge,P1, '+rows.map(row=>row.name).join(', ')+'}')
  const fullText=expectedText(created),undoText=expectedText(created.slice(0,2))
  const fullGeometry=createHistoryGeometry(created),undoGeometry=createHistoryGeometry(created.slice(0,2))
  assert.equal(text,fullText)
  if(customHistoryPrototype)assert.deepEqual(view.geometry,fullGeometry)
  assert.equal((await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='pointCreationStatus'&&o.state==='verified publication').length,3)
  write({step:'TS creation three accepted'})
  if(process.env.NUI_TS_CREATION_HISTORY_BOUNDARY==='1'){
    const currentState=()=>cmd('nuinuiCAD.testTsCanvasCommandContext'),nativeChanges=[]
    const watch=vscode.workspace.onDidChangeTextDocument(event=>{if(event.document===doc&&event.contentChanges.length)nativeChanges.push(event.reason)})
    try{
      assert.equal((await currentState()).creatingPoint,true);assert.equal((await currentState()).nativeEditPending,false,'idle creation admits native history')
      for(const [operation,expected,geometry,reason] of [['undo',undoText,undoGeometry,vscode.TextDocumentChangeReason.Undo],['redo',fullText,fullGeometry,vscode.TextDocumentChangeReason.Redo]]){
        const version=doc.version,prior=view.generation
        write({step:'TS creation idle '+operation})
        await barrier('idle-'+operation);await until(()=>doc.getText()===expected,'idle point-create actual native '+operation)
        assert.equal(doc.version,version+1);assert.equal(nativeChanges.at(-1),reason)
        view=await sameDocumentRenderedAfter(doc,prior);assert.deepEqual(view.geometry,geometry)
        assert.equal((await currentState()).creatingPoint,false,'native source history retires old creation anchor')
      }
      assert.deepEqual(nativeChanges,[vscode.TextDocumentChangeReason.Undo,vscode.TextDocumentChangeReason.Redo]);const stableVersion=doc.version
      write({step:'TS creation busy restart'});await barrier('busy-started')
      await until(async()=>(await currentState()).creatingPoint===true,'fresh creation mode')
      await cmd('nuinuiCAD.testTsCanvasHoldPick',true)
      try{
        const before=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(row=>row.type==='pointCreationStatus'&&row.state==='verification held').length
        write({step:'TS creation busy click'})
        await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(row=>row.type==='pointCreationStatus'&&row.state==='verification held').length>before,'actual ordinary point creation proof held before write')
        const busy=(await currentState()).busyCount;assert.equal((await currentState()).nativeEditPending,true)
        write({step:'TS creation busy verification held'});await barrier('busy-keys')
        await until(async()=>(await currentState()).busyCount>=busy+3,'three native busy refusals during point verification')
        assert.equal(doc.getText(),fullText);assert.equal(doc.version,stableVersion);assert.equal(fs.readFileSync(doc.uri.fsPath,'utf8'),initialText)
        write({step:'TS creation busy cancel'});await barrier('busy-cancelled');await until(async()=>(await currentState()).creatingPoint===false,'Escape cancels pending native creation')
      }finally{await cmd('nuinuiCAD.testTsCanvasHoldPick',false)}
      assert.equal(doc.getText(),fullText);assert.equal(doc.version,stableVersion);assert.equal((await currentState()).nativeEditPending,false)
      assert.deepEqual(nativeChanges,[vscode.TextDocumentChangeReason.Undo,vscode.TextDocumentChangeReason.Redo])
      write({step:'TS creation idle and held physical native history verified',changes:nativeChanges})
      await doc.save();await cmd('workbench.action.closeAllEditors');return
    }finally{watch.dispose()}
  }
  await barrier('finished')
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).creatingPoint===false,'Enter ends creation')
  assert.equal(doc.getText(),text);assert.equal(doc.version,initialVersion+3)
  if(visibleHistory)view=await sourceVisibleUndoOrRedo(doc,'undo',()=>doc.getText()===undoText,'create',view,'anchor',{beforeText:fullText,afterText:undoText,beforeGeometry:fullGeometry,afterGeometry:undoGeometry})
  else await sourceUndoOrRedo(doc,'undo',()=>!doc.getText().includes('const P4 ='))
  assert.ok(doc.getText().includes('const P2 =')&&doc.getText().includes('const P3 ='))
  if(visibleHistory)view=await sourceVisibleUndoOrRedo(doc,'redo',()=>doc.getText()===fullText,'create',view,'anchor',{beforeText:undoText,afterText:fullText,beforeGeometry:undoGeometry,afterGeometry:fullGeometry})
  else await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===text)
  await cmd('workbench.action.closeAllEditors')
  const expression=await open('point-create-expression.ts'),before=expression.getText(),version=expression.version
  await cmd('nuinuiCAD.openCanvas');view=await renderedAfter(0);await until(canvasActive,'expression Canvas active')
  if((await observation())?.grid?.snapEnabled)await cmd('nuinuiCAD.toggleCanvasGridSnap')
  const free=await until(async()=>{const o=await observation();return o?.grid?.snapEnabled===false?o:undefined},'expression grid snap disabled')
  await cmd('nuinuiCAD.createFreePointAtPointer')
  write({step:'TS creation expression ready'});await barrier('expression.json')
  await until(()=>expression.version===version+1,'inline expression create one edit')
  view=await until(async()=>{const h=await cmd('nuinuiCAD.testTsCanvasHistory');return h.filter(o=>o.type==='rendered').findLast(o=>o.generation>view.generation&&o.geometry?.length===3&&o.geometry.some(g=>g.kind==='point'&&g.path.join('.')==='P1'))},'expression point published')
  const ep=JSON.parse(fs.readFileSync(path.join(root,'ts-create-expression.json'),'utf8'))
  const actual=view.geometry.find(g=>g.kind==='point'&&g.path.join('.')==='P1')?.point
  assert.ok(actual)
  assert.ok(Math.abs(actual.x-(ep.x-free.size.width/2-free.viewport.panX)/free.viewport.zoom)<1e-8)
  assert.ok(Math.abs(actual.y+(ep.y-free.size.height/2-free.viewport.panY)/free.viewport.zoom)<1e-8)
  assert.equal(expression.getText(),before.replace('edge:CAD.point(80,80)}','edge:CAD.point(80,80), P1: CAD.point('+actual.x+', '+actual.y+')}'))
  write({step:'TS creation expression accepted'});await barrier('expression-finished')
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).creatingPoint===false,'Finish button ends creation')
  const withPoint=expression.getText()
  await cmd('nuinuiCAD.createFreePointAtPointer')
  write({step:'TS creation Escape ready'});await barrier('escape-finished')
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).creatingPoint===false,'Esc ends creation')
  assert.equal(expression.getText(),withPoint)
  if(customHistoryPrototype){
    // Separate physical native Source control with the same Custom Canvas open.
    // Do not infer the workbench keyboard route from executing an Undo command.
    const disk=fs.readFileSync(expression.uri.fsPath,'utf8'),revision=expression.version
    const previous=await until(async()=>{
      const history=await cmd('nuinuiCAD.testTsCanvasHistory'),scope=history.filter(row=>row.type==='numericActivationHostState').at(-1)?.state?.scope
      return scope?.session&&scope.revision===revision?scope:undefined
    },'exact expression Canvas session before Source history')
    const changes=[],otherChanges=[]
    const listener=vscode.workspace.onDidChangeTextDocument(event=>{
      if(event.contentChanges.length){
        if(event.document===expression)changes.push({version:expression.version,reason:event.reason,text:expression.getText()})
        else otherChanges.push(event.document.uri.toString())
      }
    })
    const current=()=>vscode.window.activeTextEditor?.document===expression&&
      vscode.window.tabGroups.activeTabGroup.activeTab?.input instanceof vscode.TabInputText&&
      vscode.window.tabGroups.activeTabGroup.activeTab.input.uri.toString()===expression.uri.toString()&&panels('nuinuiCAD.tsCanvas')===1
    const tabState=tab=>({kind:tab.input instanceof vscode.TabInputText?'text':tab.input instanceof vscode.TabInputCustom?'custom':'other',uri:tab.input?.uri?.toString(),viewType:tab.input?.viewType,dirty:tab.isDirty,active:tab.isActive,pinned:tab.isPinned,preview:tab.isPreview})
    const snapshotClose=(phase,extra={})=>write({step:'TS expression native close custody',phase,...extra,
      version:expression.version,dirty:expression.isDirty,closed:expression.isClosed,text:expression.getText(),
      sourceActive:vscode.window.activeTextEditor?.document===expression,groups:vscode.window.tabGroups.all.map(group=>({column:group.viewColumn,active:group.isActive,tabs:group.tabs.map(tabState)})),changes:[...changes]})
    const tabEvents=vscode.window.tabGroups.onDidChangeTabs(event=>snapshotClose('tabs event',{opened:event.opened.map(tabState),closedTabs:event.closed.map(tabState),changed:event.changed.map(tabState)}))
    const groupEvents=vscode.window.tabGroups.onDidChangeTabGroups(event=>snapshotClose('groups event',{opened:event.opened.map(g=>g.viewColumn),closedGroups:event.closed.map(g=>g.viewColumn),changed:event.changed.map(g=>g.viewColumn)}))
    const closedEvents=vscode.workspace.onDidCloseTextDocument(doc=>{if(doc===expression)snapshotClose('TextDocument closed')})
    try{
      // Source focus alongside the same dirty Custom tab. A true dirty-close
      // control requires ordinary VS Code, not the test host's auto-discard.
      snapshotClose('before Source focus')
      await vscode.window.showTextDocument(expression,{viewColumn:vscode.ViewColumn.One,preview:false,preserveFocus:false})
      await cmd('workbench.action.focusActiveEditorGroup')
      await until(current,'exact native Source tab with same Custom Canvas retained')
      snapshotClose('after Source focus')
      assert.equal(expression.version,revision);assert.equal(expression.getText(),withPoint)
      assert.equal(expression.isDirty,true);assert.deepEqual(changes,[])
      write({step:'TS expression physical Source Undo ready',uri:expression.uri.toString(),version:revision,text:withPoint,dirty:expression.isDirty})
      await barrier('expression-source-undo.keys')
      await until(()=>expression.getText()===before,'physical native Source Undo with Custom Canvas retained')
      assert.ok(current());assert.deepEqual(changes,[{version:revision+1,reason:vscode.TextDocumentChangeReason.Undo,text:before}])
      assert.equal(expression.version,revision+1);assert.equal(expression.isDirty,false)
      assert.deepEqual(otherChanges,[]);assert.equal(fs.readFileSync(expression.uri.fsPath,'utf8'),disk)
      write({step:'TS expression physical Source Undo verified',uri:expression.uri.toString(),changes,otherChanges,dirty:expression.isDirty})
    }catch(error){
      write({step:'TS expression physical Source Undo diagnostic',uri:expression.uri.toString(),current:current(),docClosed:expression.isClosed,
        version:expression.version,text:expression.getText(),dirty:expression.isDirty,changes,otherChanges,error:String(error)})
      throw error
    }finally{listener.dispose();tabEvents.dispose();groupEvents.dispose();closedEvents.dispose()}
    const baseline=[{kind:'point',path:['anchor'],point:{x:-40,y:-30}},{kind:'point',path:['edge'],point:{x:80,y:80}}]
    const visible=await until(async()=>{
      const history=await cmd('nuinuiCAD.testTsCanvasHistory'),state=history.filter(row=>row.type==='numericActivationHostState').at(-1)?.state,scope=state?.scope
      // Source owns keyboard focus here; the retained Canvas must be inactive,
      // yet publish the exact current complete frame for the same session.
      if(!current()||state?.active!==false||!state.enabled||scope?.session!==previous.session||scope.revision!==revision+1||scope.generation<=previous.generation)return
      const render=await observation()
      if(render?.type!=='rendered'||render.panelActive!==false||render.generation!==scope.generation||render.diagnostic||JSON.stringify(render.geometry)!==JSON.stringify(baseline))return
      return {render,scope}
    },'same retained Canvas reflects native Source Undo')
    assert.deepEqual(visible.render.geometry,baseline)
    const tabs=vscode.window.tabGroups.all.flatMap(group=>[...group.tabs]).filter(tab=>tab.input instanceof vscode.TabInputCustom&&tab.input.viewType==='nuinuiCAD.tsCanvas'&&tab.input.uri.toString()===expression.uri.toString())
    assert.equal(tabs.length,1);assert.equal(expression.isDirty,false,'clean close is safe in extension test Host')
    assert.ok(await vscode.window.tabGroups.close(tabs[0]));assert.equal(expression.getText(),before);assert.equal(expression.version,revision+1)
    await cmd('nuinuiCAD.openCanvas')
    const reopened=await until(async()=>{
      const tab=vscode.window.tabGroups.activeTabGroup.activeTab?.input
      if(!(tab instanceof vscode.TabInputCustom)||tab.viewType!=='nuinuiCAD.tsCanvas'||tab.uri.toString()!==expression.uri.toString())return
      const history=await cmd('nuinuiCAD.testTsCanvasHistory'),scope=history.filter(row=>row.type==='numericActivationHostState').at(-1)?.state?.scope
      if(!scope?.session||scope.session===previous.session||scope.revision!==revision+1)return
      return currentNativeHistoryFrame({history,latest:await observation(),prior:{generation:1,geometry:baseline},version:revision+1,session:scope.session})
    },'exact newly admitted expression Canvas with restored complete geometry')
    assert.deepEqual(reopened.render.geometry,baseline)
    assert.equal(expression.getText(),before);assert.equal(expression.version,revision+1)
    write({step:'TS expression Source Undo reopened full geometry verified',scope:reopened.scope,geometry:reopened.render.geometry,version:expression.version})
  }else await sourceUndoOrRedo(expression,'undo',()=>expression.getText()===before)
  write({step:'TS coordinate creation registered keyboard/command, grid on/off, rapid queue, threshold, explicit return and one-edit Undo/Redo PASS'})
  await cmd('workbench.action.closeAllEditors')
}
const testPointCreateMenu=async()=>{
  const expression=await open('point-create-expression.ts'),before=expression.getText()
  await cmd('nuinuiCAD.openCanvas');await renderedAfter(0);await until(canvasActive,'menu Canvas active')
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).createPoint===true,'menu creation enabled')
  const barrier=name=>until(()=>fs.existsSync(path.join(root,'ts-create-'+name)),name)
  write({step:'TS creation menu ready'});await barrier('menu-started')
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).creatingPoint===true,'menu creation mode active')
  const external=before+'// external source change\n'
  await replace(expression,external)
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).creatingPoint===false,'external source change ends creation')
  write({step:'TS creation external change cancelled'});await barrier('menu-cancelled')
  assert.equal(expression.getText(),external)
  await cmd('workbench.action.closeAllEditors')
  const curveDoc=await open('bezier-drag.ts'),curveText=curveDoc.getText()
  await cmd('nuinuiCAD.openCanvas');await renderedAfter(0);await until(canvasActive,'palette curve Canvas active')
  const source=await vscode.window.showTextDocument(curveDoc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const at=curveText.indexOf('curve=bezier(')+7
  source.selection=new vscode.Selection(curveDoc.positionAt(at),curveDoc.positionAt(at))
  await until(async()=>vscode.window.activeTextEditor===source&&(await cmd('nuinuiCAD.testTsCanvasCommandContext')).reveal===true,'curve Source Reveal available')
  await cmd('nuinuiCAD.revealInCanvas')
  await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths.some(path=>path.join('.')==='curve')},'selected curve before creation')
  await until(canvasActive,'selected curve Canvas active')
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).createPoint===true,'palette creation enabled')
  write({step:'TS creation selected curve ready'});await barrier('palette-started')
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).creatingPoint===true,'palette enters creation')
  write({step:'TS creation palette confirmed'});await barrier('palette-finished')
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).creatingPoint===false,'Finish restores normal mode')
  assert.equal(curveDoc.getText(),curveText)
  write({step:'TS coordinate creation registered blank menu, actual palette, selected handle suppression/restoration and external cancellation PASS'})
  await cmd('workbench.action.closeAllEditors')
}

const testNumericWrapperDrag=async()=>{
  const privateRead=process.env.NUI_TS_PRIVATE_WRAPPER==='1'
  if(privateRead)await cmd('nuinuiCAD.testTsSelectiveRead',true)
  const doc=await open('numeric-wrapper-drag.ts'),initial=doc.getText(),version=doc.version
  await cmd('nuinuiCAD.openCanvas');const view=await renderedAfter(0)
  assert.ok(!view.diagnostic,view.diagnostic)
  assert.deepEqual(view.geometry.find(g=>g.path.join('.')==='tip').point,{x:3,y:4})
  await until(canvasActive,'real wrapped Canvas active')
  await cmd('nuinuiCAD.toggleCanvasDraggableTargets')
  const roster=await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).find(o=>o.type==='draggableRosterObserved'&&o.generation===view.generation),'actual wrapper draggable roster')
  assert.ok(roster.paths.some(path=>path.join('.')==='tip'),JSON.stringify(roster))
  write({step:'wrapped actual drag ready',zoom:view.viewport.zoom,roster:roster.paths})
  if(privateRead){
    const held=await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).findLast(o=>o.type==='numericDragFrame'&&Math.abs(o.values.dx-12)<.11&&Math.abs(o.values.dy-8)<.11),'actual wrapped native held geometry')
    assert.equal(held.selectiveNativeCalls,3);assert.equal(doc.getText(),initial);assert.equal(doc.version,version)
    write({step:'wrapped held current frame'})
  }
  await until(()=>fs.existsSync(path.join(root,'wrapped-pointer-complete')),'real wrapped pointer drag delivered')
  await until(()=>doc.getText()!==initial,'one actual wrapped drag edit')
  const after=await renderedAfter(view.generation)
  assert.ok(!after.diagnostic)
  const point=after.geometry.find(g=>g.path.join('.')==='tip').point
  assert.ok(Math.abs(point.x-12)<.11&&Math.abs(point.y-8)<.11,JSON.stringify(point))
  const changed=initial.replace('/* keep */3','/* keep */'+String(point.x)).replace('n(4,{step:1,max:5})','n('+String(point.y)+',{step:1,max:5})')
  assert.equal(doc.getText(),changed,'exact inner literal edits; wrapper/options/comment preserved')
  assert.equal(doc.version,version+1)
  if(privateRead){
    const history=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
    await cmd('workbench.action.focusActiveEditorGroup');await until(canvasActive,'wrapped cancel Canvas active');write({step:'wrapped cancel ready'})
    await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history).some(o=>o.type==='numericDragFrame'),'actual wrapped cancel held geometry')
    write({step:'wrapped cancel held'});await until(()=>fs.existsSync(path.join(root,'wrapped-cancel-complete')),'wrapped Escape delivered')
    await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history).some(o=>o.type==='numericDragCancelled'),'wrapped actual cancellation')
    assert.equal(doc.getText(),changed);assert.equal(doc.version,version+1)
  }
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===initial)
  await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===changed)
  // A subsequent Source Step toward its authored interval clamps to the
  // nearest boundary; the preceding actual pointer drag did not clamp.
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preview:false,preserveFocus:false})
  const start=doc.getText().indexOf('/* keep */')+'/* keep */'.length
  editor.selection=new vscode.Selection(doc.positionAt(start),doc.positionAt(start))
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).step===true,'actual bounded Source Step after wrapper drag')
  const beforeStep=doc.version
  await cmd('nuinuiCAD.stepSourceValueBackward')
  const stepped=changed.replace('/* keep */'+String(point.x),'/* keep */5')
  await until(()=>doc.getText()===stepped,'inward Source Step clamps only at edit time')
  assert.equal(doc.version,beforeStep+1)
  await cmd('nuinuiCAD.openCanvas');const final=await renderedAfter(0)
  assert.deepEqual(final.geometry.find(g=>g.path.join('.')==='tip').point,{x:5,y:point.y})
  if(privateRead){
    const history=(await cmd('nuinuiCAD.testTsCanvasHistory')).length,prior=doc.getText(),staleVersion=doc.version
    await cmd('workbench.action.focusActiveEditorGroup');await until(canvasActive,'wrapped stale Canvas active');write({step:'wrapped stale ready'})
    await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history).some(o=>o.type==='numericDragFrame'),'actual wrapped stale held geometry')
    const at=prior.indexOf('point(1/0,0)'),range=new vscode.Range(doc.positionAt(at),doc.positionAt(at+'point(1/0,0)'.length))
    const away=new vscode.WorkspaceEdit();away.replace(doc.uri,range,'point(2/0,0)');assert.equal(await vscode.workspace.applyEdit(away),true)
    const back=new vscode.WorkspaceEdit();back.replace(doc.uri,range,'point(1/0,0)');assert.equal(await vscode.workspace.applyEdit(back),true)
    write({step:'wrapped stale held'});await until(()=>fs.existsSync(path.join(root,'wrapped-stale-complete')),'wrapped stale mouse released')
    const current=await renderedAfter(final.generation);assert.ok(!current.diagnostic)
    assert.equal(doc.getText(),prior);assert.equal(doc.version,staleVersion+2)
    assert.equal((await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history).filter(o=>o.type==='numericDragCommit').length,0)
  }
  write({step:'actual wrapped Canvas drag ignores Source Step bounds, exact one-edit wrapper preservation Undo/Redo, Source Step inward clamp and fresh geometry PASS',point,privateRead})
  await cmd('workbench.action.closeAllEditors')
  if(privateRead)await cmd('nuinuiCAD.testTsSelectiveRead',false)
}
const testNumericMetadataSource=async()=>{
  assert.equal(vscode.env.language,process.env.NUI_TS_NUMERIC_LOCALE??'en')
  write({step:'numeric actual host locale',language:vscode.env.language})
  const doc=await open('numeric-metadata.ts')
  const context=()=>cmd('nuinuiCAD.testTsCanvasCommandContext')
  const counts=async()=>(await context()).numericStepCounts
  const monotonicWallNow=()=>performance.timeOrigin+performance.now()
  const observeWrites=(times,stage)=>vscode.workspace.onDidChangeTextDocument(event=>{
    if(event.document===doc&&event.contentChanges.length)times.push({at:monotonicWallNow(),version:doc.version,stage})
  })
  const timings=async(stage,n,kind,prior,after,version,times)=>{
    const file=path.join(root,'numeric-timing-'+stage+'.json')
    await until(()=>fs.existsSync(file),'actual workbench key timing '+stage)
    const keys=JSON.parse(fs.readFileSync(file,'utf8'))
    assert.equal(keys.length,n)
    assert.ok(keys.every((key,i)=>key.trusted&&key.sourceFocus&&Number.isFinite(key.at)&&(i===0||key.at>=keys[i-1].at)))
    // Existing test-only gateway trace records each immediate dispatch or
    // busy refusal before any native work. Counter deltas attest exactly
    // n decisions in this isolated burst; the final n route events retain
    // their order even when intervening non-route observations interleave.
    const route=phase=>phase==='sourceNumeric:native'||phase==='sourceNumeric:bounded'||phase==='sourceNumeric:busyRejected'
    const decisions=(await context()).commandEvents.filter(route).slice(-n)
    assert.equal(decisions.length,n)
    const accepted=after[kind]-prior[kind],rejected=after.busyRejected-prior.busyRejected
    assert.equal(decisions.filter(d=>d==='sourceNumeric:'+kind).length,accepted)
    assert.equal(decisions.filter(d=>d==='sourceNumeric:busyRejected').length,rejected)
    assert.equal(accepted+rejected,n);assert.equal(times.length,accepted)
    let cursor=0
    const paired=keys.map((key,i)=>{
      if(decisions[i]==='sourceNumeric:busyRejected')return {ordinal:i+1,inputAt:key.at,repeat:key.repeat,outcome:'busy-rejected'}
      const observed=times[cursor++]
      assert.equal(observed.stage,stage);assert.equal(observed.version,version+cursor,'exact single Source version per accepted key')
      const latency=observed.at-key.at
      assert.ok(Number.isFinite(latency)&&latency>=0,'same-machine monotonic/wall clock order')
      return {ordinal:i+1,inputAt:key.at,sourceAt:observed.at,version:observed.version,repeat:key.repeat,outcome:'accepted',latencyMs:latency}
    })
    assert.equal(cursor,accepted)
    const quantile=(values,q)=>{
      if(!values.length)return null
      const sorted=[...values].sort((a,b)=>a-b)
      return Math.round(sorted[Math.ceil(q*sorted.length)-1]*100)/100
    }
    const all=paired.flatMap(p=>p.outcome==='accepted'?[p.latencyMs]:[])
    const continuation=paired.slice(1).flatMap(p=>p.outcome==='accepted'?[p.latencyMs]:[])
    return {clock:'performance.timeOrigin+performance.now (same Mac renderer/Extension Host)',initialMs:paired[0]?.outcome==='accepted'?Math.round(paired[0].latencyMs*100)/100:null,
      p50Ms:quantile(all,.5),p95Ms:quantile(all,.95),continuousP50Ms:quantile(continuation,.5),continuousP95Ms:quantile(continuation,.95),paired}
  }
  const value=(name)=>new RegExp('const '+name+'=(?:[a-zA-Z]+\\((?:/\\*keep\\*/)?|)([+-]?[0-9.]+)').exec(doc.getText())?.[1]
  const select=async(name,token,available=true,waitContext=true,whole=false)=>{
    const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preview:false,preserveFocus:false})
    await cmd('workbench.action.focusActiveEditorGroup');await cmd('editor.action.selectAll')
    assert.equal(doc.getText(editor.selection),doc.getText(),'actual Source focus')
    const start=doc.getText().indexOf(token,doc.getText().indexOf('const '+name+'='))
    assert.ok(start>=0);const offset=start+(name==='ordinary'?0:Math.min(1,token.length))
    editor.selection=whole?new vscode.Selection(doc.positionAt(start),doc.positionAt(start+token.length)):new vscode.Selection(doc.positionAt(offset),doc.positionAt(offset))
    if(waitContext)await until(async()=>{const c=await context();return c.stepSources.includes(doc.uri.toString())&&c.step===available&&editor.selection.active.isEqual(doc.positionAt(whole?start+token.length:offset))},'current metadata source '+name)
    return editor
  }
  const burst=async(stage,name,token,expected,n,kind='native')=>{
    await select(name,token)
    const version=doc.version,prior=await counts(),times=[]
    const listener=vscode.workspace.onDidChangeTextDocument(event=>{if(event.document===doc&&event.contentChanges.length){times.push({at:monotonicWallNow(),version:doc.version,stage});write({step:'numeric observed source',stage,name,value:value(name),version:doc.version,changes:event.contentChanges.map(c=>({start:c.rangeOffset,length:c.rangeLength,text:c.text}))})}})
    const start=monotonicWallNow();write({step:'numeric '+stage})
    try{await until(async()=>{
      const next=await counts()
      const accepted=next[kind]-prior[kind],rejected=next.busyRejected-prior.busyRejected
      return accepted+rejected===n&&doc.version===version+accepted&&!(await context()).nativeSourcePending
    },'actual repeated native commands accounted '+stage)}finally{listener.dispose()}
    const after=await counts(),accepted=after[kind]-prior[kind],rejected=after.busyRejected-prior.busyRejected
    assert.equal(accepted+rejected,n)
    assert.equal(times.length,accepted)
    assert.equal(value(name),kind==='native'?String(Number(token)+accepted):expected)
    if(kind!=='native')assert.equal(rejected,0,'bounded keys must all apply')
    assert.equal(after.compile,prior.compile,'no metadata Program per step burst')
    assert.equal(after.entryPrograms,prior.entryPrograms,'no availability Program during burst')
    const elapsed=monotonicWallNow()-start
    const latency=await timings(stage,n,kind,prior,after,version,times)
    write({step:'numeric '+stage+' accounted',accepted,rejected,lossless:rejected===0,elapsed,changes:times.map(t=>t.at-start),prior,after,latency})
    return Number(value(name))
  }
  // Cold source only: first settle the canonical graph, then run the
  // ordinary and bounded physical-key controls without opening Canvas.
  await select('bounded','10')
  const ordinaryFinal=await burst('ordinary burst','ordinary','0','12',12)
  await select('ordinary',String(ordinaryFinal),true,true,true)
  const reversal=await counts(),reverseVersion=doc.version
  await cmd('nuinuiCAD.testTsSourceStepHold',true)
  try{
    write({step:'numeric direction first'})
    await until(async()=>(await context()).nativeSourceHeld,'actual first native result held, source committed')
    assert.equal(value('ordinary'),String(ordinaryFinal+1),'native whole-literal selection control')
    write({step:'numeric direction queued'})
    await until(async()=>(await counts()).busyRejected===reversal.busyRejected+3,'three busy keys refused without retention')
  }finally{await cmd('nuinuiCAD.testTsSourceStepHold',false)}
  await until(async()=>value('ordinary')===String(ordinaryFinal+1)&&doc.version===reverseVersion+1&&!(await context()).nativeSourcePending,'only the first accepted key applied')
  assert.equal((await counts()).native,reversal.native+1)
  write({step:'numeric direction accepted reverse'})
  await until(async()=>value('ordinary')===String(ordinaryFinal)&&doc.version===reverseVersion+2&&!(await context()).nativeSourcePending,'new genuine reverse key applies once after busy')
  assert.equal((await counts()).native,reversal.native+2)
  write({step:'numeric busy direction refusal and new reversal PASS'})
  await burst('bounded burst','bounded','10','16',12,'bounded')
  const boundary=await counts(),version=doc.version
  write({step:'numeric boundary'})
  await until(async()=>(await counts()).boundary===boundary.boundary+1,'actual boundary action')
  assert.equal(doc.version,version);assert.equal(value('bounded'),'16')
  for(const [surface,direction,from,to] of [['palette','Backward','16','15.5'],['context','Forward','15.5','16']]){
    await select('bounded',from)
    const prior=doc.version
    write({step:'numeric '+surface+' '+direction})
    await until(()=>value('bounded')===to,'native '+surface+' bounded')
    assert.equal(doc.version,prior+1)
  }
  await sourceUndoOrRedo(doc,'undo',()=>value('bounded')==='15.5')
  await sourceUndoOrRedo(doc,'redo',()=>value('bounded')==='16')
  await select('invalid','4',false)
  const invalid=await counts(),invalidVersion=doc.version
  write({step:'numeric invalid'})
  await until(async()=>(await counts()).refused===invalid.refused+1,'invalid metadata native key refused')
  assert.equal(doc.version,invalidVersion);assert.equal(value('invalid'),'4')
  // Retire a real imported alias receipt via an unsaved dependency edit.
  await select('aliasValue','5')
  const provider=await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(root,'numeric-provider.ts')))
  const change=new vscode.WorkspaceEdit()
  change.replace(provider.uri,new vscode.Range(provider.positionAt(0),provider.positionAt(provider.getText().length)),"import {numeric} from '@nuinuicad/sdk'; export let configured=numeric\n")
  assert.equal(await vscode.workspace.applyEdit(change),true)
  await select('aliasValue','5',false)
  const stale=await counts(),staleVersion=doc.version
  write({step:'numeric alias stale'})
  await until(async()=>(await counts()).refused===stale.refused+1,'changed dependency refused')
  assert.equal(doc.version,staleVersion);assert.equal(value('aliasValue'),'5')
  // Restore the dependency without saving, prove a native ordinary
  // option edit is unbounded and the changed options are recompiled.
  await select('bounded','16')
  const editor=vscode.window.activeTextEditor
  const option=doc.getText().indexOf('max:16')+5
  editor.selection=new vscode.Selection(doc.positionAt(option),doc.positionAt(option))
  await cmd('nuinuiCAD.stepSourceValueForward')
  await until(()=>doc.getText().includes('max:17'),'native option literal step')
  await select('out','-5')
  await cmd('nuinuiCAD.stepSourceValueForward')
  await until(()=>value('out')==='0','out-of-range inward clamp')
  await cmd('nuinuiCAD.openCanvas');const view=await renderedAfter(0)
  assert.ok(!view.diagnostic,view.diagnostic)
  await select('bounded','16')
  const canvasVersion=doc.version
  write({step:'numeric canvas bounded'})
  await until(()=>value('bounded')==='16.5','actual Canvas-open bounded key')
  const final=await renderedAfter(view.generation)
  assert.deepEqual(final.geometry.find(g=>g.path.join('.')==='tip').point,{x:16.5,y:ordinaryFinal})
  assert.equal(doc.version,canvasVersion+1)
  const plain=await open('numeric-ordinary.ts'),plainVersion=plain.version,plainText=plain.getText()
  await select('ordinary',String(ordinaryFinal),true,true,true)
  const cancellation=await counts(),cancelVersion=doc.version
  await cmd('nuinuiCAD.testTsSourceStepHold',true)
  try{
    write({step:'numeric focus first'})
    await until(async()=>(await context()).nativeSourceHeld,'native first result held before focus switch')
    assert.equal(value('ordinary'),String(ordinaryFinal+1),'native whole-literal selection control')
    write({step:'numeric focus queued'})
    await until(async()=>(await counts()).busyRejected===cancellation.busyRejected+2,'actual busy keys refused')
    write({step:'numeric focus switch'})
    await until(()=>vscode.window.activeTextEditor?.document===plain,'actual native switch to other source')
  }finally{await cmd('nuinuiCAD.testTsSourceStepHold',false)}
  await until(async()=>!(await context()).nativeSourcePending,'held native action retired')
  assert.equal((await counts()).native,cancellation.native+1)
  assert.equal(doc.version,cancelVersion+1);assert.equal(value('ordinary'),String(ordinaryFinal+1))
  assert.equal(plain.version,plainVersion);assert.equal(plain.getText(),plainText)
  write({step:'numeric queued focus cancellation PASS'})
  await select('ordinary',String(ordinaryFinal+1),true,true,true)
  const sameTab=await counts(),sameTabVersion=doc.version
  await cmd('nuinuiCAD.testTsSourceStepHold',true)
  try{
    write({step:'numeric same-tab first'})
    await until(async()=>(await context()).nativeSourceHeld,'native first result held before in-tab focus loss')
    assert.equal(value('ordinary'),String(ordinaryFinal+2))
    write({step:'numeric same-tab queued'})
    await until(async()=>(await counts()).busyRejected===sameTab.busyRejected+2,'actual same-tab keys refused')
    write({step:'numeric same-tab quickpick'})
    await until(()=>fs.existsSync(path.join(root,'numeric-same-tab-focus')),'actual Quick Input focus')
    assert.equal(vscode.window.activeTextEditor?.document,doc,'same source remains active during Quick Input')
  }finally{await cmd('nuinuiCAD.testTsSourceStepHold',false)}
  await until(async()=>!(await context()).nativeSourcePending,'same-tab held native action retired')
  write({step:'numeric same-tab focus witness',native:(await counts()).native-sameTab.native,version:doc.version-sameTabVersion,value:value('ordinary')})
  assert.equal(doc.version,sameTabVersion+1,'same-tab focus loss must not replay queued native action')
  assert.equal(value('ordinary'),String(ordinaryFinal+2))
  assert.equal((await counts()).native,sameTab.native+1)
  write({step:'numeric same-tab focus refusal PASS'})
  await until(()=>fs.existsSync(path.join(root,'numeric-same-tab-dismissed')),'actual Quick Input dismissal')
  // Same-tab caret change while one genuine stock action is held.
  const caretEditor=await select('ordinary',String(ordinaryFinal+2),true,true,true)
  const caretCount=await counts(),caretVersion=doc.version
  await cmd('nuinuiCAD.testTsSourceStepHold',true)
  try{
    write({step:'numeric caret first'})
    await until(async()=>(await context()).nativeSourceHeld,'actual held native result before caret move')
    assert.equal(value('ordinary'),String(ordinaryFinal+3))
    write({step:'numeric caret busy'})
    await until(async()=>(await counts()).busyRejected===caretCount.busyRejected+2,'two actual busy key refusals')
    write({step:'numeric caret move'})
    await until(()=>fs.existsSync(path.join(root,'numeric-caret-moved')),'actual editor keyboard caret move')
    assert.notEqual(doc.getText(caretEditor.selection),String(ordinaryFinal+3))
  }finally{await cmd('nuinuiCAD.testTsSourceStepHold',false)}
  await until(async()=>!(await context()).nativeSourcePending,'caret transition held action retired')
  assert.equal(doc.version,caretVersion+1);assert.equal(value('ordinary'),String(ordinaryFinal+3))
  // Native OS focus is an explicit opt-in witness; a background automation
  // environment without a genuinely focused window cannot claim this case.
  if(process.env.NUI_TS_NUMERIC_WINDOW_BLUR==='1'){
    // A real OS window focus change leaves the same editor/tab and caret.
    // A direct registered command models stale arrival while unfocused.
    const blurEditor=await select('ordinary',String(ordinaryFinal+3),true,true,true)
    const blurVersion=doc.version,blurText=doc.getText(),blurCount=await counts()
    write({step:'numeric whole-window blur'})
    await until(()=>!vscode.window.state.focused,'actual native VS Code window lost focus')
    assert.equal(vscode.window.activeTextEditor,blurEditor)
    await cmd('nuinuiCAD.stepSourceValueForward')
    assert.equal(doc.version,blurVersion);assert.equal(doc.getText(),blurText)
    const blurAt=blurText.indexOf('16.5',blurText.indexOf('const bounded='))
    assert.ok(blurAt>=0)
    blurEditor.selection=new vscode.Selection(doc.positionAt(blurAt),doc.positionAt(blurAt+4))
    await cmd('nuinuiCAD.stepSourceValueBackward')
    assert.equal(doc.version,blurVersion);assert.equal(doc.getText(),blurText)
    assert.equal((await counts()).native,blurCount.native);assert.equal((await counts()).bounded,blurCount.bounded)
    write({step:'numeric whole-window blur refusal PASS'})
    await until(()=>vscode.window.state.focused,'actual native VS Code window returned focus')
  }
  // Read-only session is native workbench authority, not only FS metadata.
  await select('bounded','16.5',true,true,true)
  const readonlyVersion=doc.version,readonlyText=doc.getText()
  await cmd('workbench.action.files.setActiveEditorReadonlyInSession')
  await cmd('type',{text:'X'})
  assert.equal(doc.getText(),readonlyText)
  await cmd('nuinuiCAD.stepSourceValueBackward')
  assert.equal(doc.version,readonlyVersion);assert.equal(doc.getText(),readonlyText)
  write({step:'numeric readonly physical'})
  await until(()=>fs.existsSync(path.join(root,'numeric-readonly-physical')),'actual readonly source chord')
  assert.equal(doc.version,readonlyVersion);assert.equal(doc.getText(),readonlyText)
  await cmd('workbench.action.files.setActiveEditorWriteableInSession')
  write({step:'numeric readonly physical and direct refusal PASS'})
  // Capture immediate revocation on structural replacement with Canvas
  // still open; a stale Pick roster is not Source Step authority.
  await select('ordinary',String(ordinaryFinal+3),true,true,true)
  const ordinaryText='const noLongerCad=7\n'
  const replace=async(text)=>{
    const edit=new vscode.WorkspaceEdit();edit.replace(doc.uri,new vscode.Range(doc.positionAt(0),doc.positionAt(doc.getText().length)),text)
    assert.equal(await vscode.workspace.applyEdit(edit),true)
    const editor=vscode.window.activeTextEditor
    assert.equal(editor.document,doc)
    const digit=text.lastIndexOf('7');editor.selection=new vscode.Selection(doc.positionAt(digit),doc.positionAt(digit+1))
  }
  await replace(ordinaryText)
  let retiredVersion=doc.version,retiredCounts=await counts()
  await cmd('nuinuiCAD.stepSourceValueForward')
  assert.equal(doc.version,retiredVersion,'direct command cannot write structurally replaced ordinary TS')
  assert.equal(doc.getText(),ordinaryText)
  write({step:'numeric retired physical'})
  await until(()=>fs.existsSync(path.join(root,'numeric-retired-physical')),'actual former CAD chord')
  assert.equal(doc.version,retiredVersion);assert.equal(doc.getText(),ordinaryText)
  assert.equal((await counts()).native,retiredCounts.native)
  await until(async()=>!(await context()).stepSources.includes(doc.uri.toString()),'successful ordinary inspection releases quarantine')
  // Re-enter recognized CAD, then make a dependency unreadable with no
  // SDK value import left. Retain routing quarantine, not write authority.
  const cadText="import {numeric} from '@nuinuicad/sdk'\nconst value=numeric(7,{step:2})\n"
  await replace(cadText)
  await until(async()=>(await context()).stepSources.includes(doc.uri.toString())&&(await context()).step,'actual CAD readmission')
  const brokenText="import {missing} from './unavailable-custody.ts'\nconst noLongerCad=7\n"
  await replace(brokenText)
  retiredVersion=doc.version;retiredCounts=await counts()
  await cmd('nuinuiCAD.stepSourceValueForward')
  await until(async()=>(await context()).settled,'failed discovery settled')
  assert.equal((await context()).step,false)
  assert.ok((await context()).stepSources.includes(doc.uri.toString()),'unresolved former CAD stays quarantined')
  write({step:'numeric unresolved physical'})
  await until(()=>fs.existsSync(path.join(root,'numeric-unresolved-physical')),'actual unresolved former CAD chord')
  assert.equal(doc.version,retiredVersion);assert.equal(doc.getText(),brokenText)
  assert.equal((await counts()).native,retiredCounts.native)
  write({step:'numeric revoked resource authority PASS'})
  const fastText="import {point} from '@nuinuicad/sdk'\nconst noLongerCad=0\n"
  const edit=new vscode.WorkspaceEdit();edit.replace(doc.uri,new vscode.Range(doc.positionAt(0),doc.positionAt(doc.getText().length)),fastText)
  assert.equal(await vscode.workspace.applyEdit(edit),true)
  const fastEditor=vscode.window.activeTextEditor,at=fastText.lastIndexOf('0')
  fastEditor.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at+1))
  await until(async()=>(await context()).step,'actual fast ordinary numeric ready')
  const fast=await counts(),fastVersion=doc.version,start=monotonicWallNow(),fastTimes=[]
  const fastListener=observeWrites(fastTimes,'faster burst')
  write({step:'numeric faster burst'})
  try{await until(async()=>{
    const next=await counts()
    return next.native-fast.native+next.busyRejected-fast.busyRejected===12&&!(await context()).nativeSourcePending
      &&doc.version===fastVersion+next.native-fast.native
  },'12 genuine fast physical keys accounted')}finally{fastListener.dispose()}
  const end=await counts(),accepted=end.native-fast.native,rejected=end.busyRejected-fast.busyRejected
  assert.equal(doc.version-fastVersion,accepted,'each actual admitted fast command writes once')
  assert.equal(doc.getText(),fastText.replace('=0','='+String(accepted)))
  const fastElapsed=monotonicWallNow()-start,fastLatency=await timings('faster burst',12,'native',fast,end,fastVersion,fastTimes)
  write({step:'numeric faster burst PASS',accepted,rejected,elapsed:fastElapsed,latency:fastLatency})
  // CDP repeated keydown of one held key (autoRepeat), not an OS timer:
  // each observed genuine workbench repeat is accepted or refused once.
  const held=await counts(),heldVersion=doc.version,heldText=doc.getText(),heldStart=monotonicWallNow(),heldTimes=[]
  const heldListener=observeWrites(heldTimes,'held-key repeat')
  write({step:'numeric held-key repeat'})
  try{await until(async()=>{
    const next=await counts()
    return next.native-held.native+next.busyRejected-held.busyRejected===12&&!(await context()).nativeSourcePending
      &&doc.version===heldVersion+next.native-held.native
  },'12 actual workbench held-key repeats accounted')}finally{heldListener.dispose()}
  const heldEnd=await counts(),heldAccepted=heldEnd.native-held.native,heldRejected=heldEnd.busyRejected-held.busyRejected
  assert.equal(doc.version-heldVersion,heldAccepted)
  assert.equal(doc.getText(),heldText.replace('='+String(accepted),'='+String(accepted+heldAccepted)))
  const heldElapsed=monotonicWallNow()-heldStart,heldLatency=await timings('held-key repeat',12,'native',held,heldEnd,heldVersion,heldTimes)
  write({step:'numeric held-key repeat accounted',accepted:heldAccepted,rejected:heldRejected,elapsed:heldElapsed,latency:heldLatency})
  write({step:'numeric metadata Source-only physical 12+12 accounted (lossless only if zero busy rejects), boundary, palette/menu, Undo/Redo, invalid/dependency rejection, option and Canvas PASS'})
  await cmd('workbench.action.closeAllEditors')
}
const testFiniteChoiceCold=async extension=>{
  const locale=process.env.NUI_TS_NUMERIC_LOCALE??'en'
  assert.equal(vscode.env.language,locale)
  const theme=process.env.NUI_TS_CANVAS_TEST_THEME
  if(theme?.includes('Dark')||theme?.includes('Light')){const kind=theme.includes('Dark')?vscode.ColorThemeKind.Dark:vscode.ColorThemeKind.Light;await until(()=>vscode.window.activeColorTheme.kind===kind,'actual finite cold theme');write({step:'actual finite cold theme',theme,kind})}
  assert.equal(extension.isActive,false,'cold extension before opening a TypeScript pattern')
  const doc=await open('finite-choice-cold.ts'),initial=doc.getText()
  await until(()=>extension.isActive,'ordinary TypeScript language activation (no forced extension activation)')
  const context=()=>cmd('nuinuiCAD.testTsCanvasCommandContext'),history=()=>cmd('nuinuiCAD.testTsCanvasHistory')
  let text=initial,editor=vscode.window.activeTextEditor
  const select=async(name,token,mode='whole',available=true)=>{
    await cmd('workbench.action.focusActiveEditorGroup');editor=vscode.window.activeTextEditor
    assert.equal(editor.document,doc)
    const at=text.indexOf(token,text.indexOf('const '+name));assert.ok(at>=0)
    const start=mode==='inner'?at+1:at,end=mode==='inner'?at+token.length-1:mode==='caret'?at:at+token.length
    const chosen=new vscode.Selection(doc.positionAt(start),doc.positionAt(end))
    let received=editor.selection.isEqual(chosen)
    const listener=vscode.window.onDidChangeTextEditorSelection(e=>{if(e.textEditor===editor&&e.selections[0]?.isEqual(chosen))received=true})
    try{editor.selection=chosen;await until(async()=>received&&editor.selection.isEqual(chosen)&&vscode.window.activeTextEditor===editor&&(await context()).step===available,'cold current finite Source target '+name)}finally{listener.dispose()}
    return at
  }
  const step=async(name,token,next,direction,surface='key',mode='whole',previousCompile)=>{
    const at=await select(name,token,mode),version=doc.version,prior=(await history()).length
    if(previousCompile!==undefined)await until(async()=>{const c=await context();return c.step===true&&c.numericStepCounts.compile>previousCompile},'different target fresh proof '+name)
    const expected=text.slice(0,at)+next+text.slice(at+token.length),times=[]
    const listener=vscode.workspace.onDidChangeTextDocument(event=>{if(event.document===doc&&event.contentChanges.length)times.push({at:performance.timeOrigin+performance.now(),version:doc.version})})
    const label='finite cold '+surface+' '+direction+' '+name
    write({step:label,context:await context(),sourceOnly:panels('nuinuiCAD.tsCanvas')===0})
    try{await until(()=>doc.getText()===expected,'actual native finite choice '+name+' '+direction)}finally{listener.dispose()}
    assert.equal(doc.version,version+1);assert.deepEqual(times.map(t=>t.version),[version+1])
    assert.ok(!(await history()).slice(prior).some(o=>o.type==='numericDragStart'||o.type==='numericDragPrepared'||o.type==='numericDragVerified'))
    if(surface==='key'){
      const file=path.join(root,'finite-key-'+direction+'-'+name+'.json')
      await until(()=>fs.existsSync(file),'actual physical key evidence')
      const input=JSON.parse(fs.readFileSync(file,'utf8'));assert.equal(input.length,1);assert.ok(input[0].trusted&&input[0].sourceFocus)
      const latencyMs=times[0].at-input[0].at;assert.ok(Number.isFinite(latencyMs)&&latencyMs>=0)
      write({step:'finite correctness input-to-Source sample',name,direction,latencyMs,clock:'performance.timeOrigin+performance.now, trusted renderer key and native change',notRepresentative:true})
    }
    text=expected
  }
  assert.equal(panels('nuinuiCAD.tsCanvas'),0)
  await step('p',"'convex'","'concave'",'Forward','key','inner')
  const compile=(await context()).numericStepCounts.compile
  await step('p',"'concave'","'convex'",'Backward','key','inner')
  assert.equal((await context()).numericStepCounts.compile,compile,'same exact finite token did not recompile')
  await step('mode',"'z'","'x'",'Forward','key','whole',compile)
  const modeCompile=(await context()).numericStepCounts.compile
  await step('enabled','false','true','Forward','palette','whole',modeCompile)
  await step('ordinary','0','1','Forward','key','caret')
  assert.equal(panels('nuinuiCAD.tsCanvas'),0)
  await select('free',"'abc'",'whole',false)
  const version=doc.version;await cmd('nuinuiCAD.stepSourceValueForward.keybinding');assert.equal(doc.version,version);assert.equal(doc.getText(),text)
  await cmd('nuinuiCAD.openCanvas');let view=await renderedAfter(0);assert.ok(!view.diagnostic)
  const point=(frame,name)=>frame.geometry.find(g=>g.kind==='point'&&g.path.join('.')===name).point
  assert.ok(Math.abs(point(view,'p').y-22.5)<1e-8);assert.deepEqual(point(view,'marker'),{x:20,y:2});assert.deepEqual(point(view,'normal'),{x:1,y:80})
  const unrelated=view.geometry.filter(g=>g.path.join('.')!=='p')
  await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  if(process.env.NUI_TS_FINITE_VISUAL_RETAIN==='1'){
    const current=await until(async()=>{
      const rendered=await observation(),state=(await history()).filter(row=>row.type==='numericActivationHostState').at(-1)?.state
      return rendered?.type==='rendered'&&!rendered.diagnostic&&rendered.generation===view.generation&&state?.scope?.generation===rendered.generation&&state.scope.revision===doc.version?rendered:false
    },'actual current finite Step Canvas baseline and Source version')
    fs.writeFileSync(path.join(root,'finite-choice-visual.json'),JSON.stringify(current));write({step:'finite choice visual baseline ready'})
    await until(()=>fs.existsSync(path.join(root,'finite-choice-visual-started')),'real independent bitmap sampler')
  }
  await step('p',"'convex'","'concave'",'Backward','context','caret')
  view=await renderedAfter(view.generation);assert.ok(Math.abs(point(view,'p').y+7.5)<1e-8)
  assert.deepEqual(view.geometry.filter(g=>g.path.join('.')!=='p'),unrelated)
  if(process.env.NUI_TS_FINITE_VISUAL_RETAIN==='1'){
    write({step:'finite choice visual accepted',view});await until(()=>fs.existsSync(path.join(root,'finite-choice-visual-done')),'actual pending finite-choice bitmap continuity')
  }
  const final=text,before=final.replace("curveSide:'concave'","curveSide:'convex'")
  if(visibleHistory){
    view=await sourceVisibleUndoOrRedo(doc,'undo',()=>doc.getText()===before,'finiteChoice',view,'guide')
    view=await sourceVisibleUndoOrRedo(doc,'redo',()=>doc.getText()===final,'finiteChoice',view,'guide')
  }else{
    await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===before)
    await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===final)
  }
  await cmd('workbench.action.closeAllEditors')
  const diagnostic=await open('finite-choice-diagnostic.ts'),original=diagnostic.getText(),v=diagnostic.version
  const source=vscode.window.activeTextEditor,at=original.indexOf("'external'")
  source.selection=new vscode.Selection(diagnostic.positionAt(at),diagnostic.positionAt(at+10))
  await cmd('workbench.action.focusActiveEditorGroup')
  await until(async()=>source.document===diagnostic&&diagnostic.getText(source.selection)==="'external'"&&(await context()).step===true,'typed diagnostic Source choice')
  assert.equal(panels('nuinuiCAD.tsCanvas'),0)
  write({step:'finite cold key Forward diagnostic'})
  const invalid=original.replace("'external'","'internal'")
  await until(()=>diagnostic.getText()===invalid,'typed Source value edit allowed before downstream geometry diagnostic')
  assert.equal(diagnostic.version,v+1);assert.equal(panels('nuinuiCAD.tsCanvas'),0)
  await cmd('nuinuiCAD.openCanvas');const failed=await renderedAfter(0)
  assert.ok(failed.diagnostic&&failed.diagnostic.includes('internal'),failed.diagnostic)
  assert.ok(!failed.geometry?.length,'no stale successful Canvas after failing geometry')
  await sourceUndoOrRedo(diagnostic,'undo',()=>diagnostic.getText()===original)
  await cmd('nuinuiCAD.openCanvas');const recovered=await renderedAfter(0);assert.ok(!recovered.diagnostic);assert.ok(recovered.geometry.some(g=>g.path.join('.')==='edge'))
  const active=await vscode.window.showTextDocument(diagnostic,{viewColumn:vscode.ViewColumn.One,preserveFocus:false}),recoveredVersion=diagnostic.version
  active.selection=new vscode.Selection(diagnostic.positionAt(at),diagnostic.positionAt(at+10));await cmd('workbench.action.focusActiveEditorGroup')
  await until(async()=>vscode.window.activeTextEditor===active&&diagnostic.getText(active.selection)==="'external'"&&(await context()).step===true,'recovered current diagnostic choice')
  write({step:'finite cold key Forward diagnostic current Canvas'})
  await until(()=>diagnostic.getText()===invalid,'actual finite edit with current Canvas');assert.equal(diagnostic.version,recoveredVersion+1)
  const terminal=await renderedAfter(recovered.generation);assert.ok(terminal.diagnostic?.includes('internal'));assert.ok(!terminal.geometry?.length,'terminal choice diagnostic retires visual pending history')
  write({step:'finite cold real Source-only normal activation, typed imported choice, boolean, native numeric, Palette/context, current ordinary Canvas, downstream geometry diagnostic, native Undo/Redo PASS',locale})
  await cmd('workbench.action.closeAllEditors')
  const extractDoc=await open('finite-choice-extract.ts'),extractInitial=extractDoc.getText()
  let extractText=extractInitial
  const extractStep=async(name,oldToken,nextToken,direction,available=true)=>{
    const ed=vscode.window.activeTextEditor;assert.equal(ed.document,extractDoc)
    const line=extractText.indexOf('const '+name+'=' )>=0?extractText.indexOf('const '+name+'='):extractText.indexOf('const '+name+':')
    const marker=name==='fixedExtract'||name==='aliasExtract'?extractText.indexOf('line,',line)+5:extractText.indexOf('left:',line)+5
    const at=extractText.indexOf(oldToken,marker)
    assert.ok(line>=0&&marker>=line&&at>=marker&&at<extractText.indexOf('\n',line),name)
    ed.selection=new vscode.Selection(extractDoc.positionAt(at),extractDoc.positionAt(at+oldToken.length))
    await cmd('workbench.action.focusActiveEditorGroup')
    await until(async()=>vscode.window.activeTextEditor===ed&&extractDoc.getText(ed.selection)===oldToken&&(await context()).step===available,'exact generic Extract Source choice '+name)
    const version=extractDoc.version,expected=extractText.slice(0,at)+nextToken+extractText.slice(at+oldToken.length)
    write({step:'finite cold key '+direction+' '+name,sourceOnly:panels('nuinuiCAD.tsCanvas')===0,available})
    const markerFile=path.join(root,'finite-key-'+direction+'-'+name+'.json')
    await until(()=>fs.existsSync(markerFile),'actual trusted Extract shortcut '+name)
    const input=JSON.parse(fs.readFileSync(markerFile,'utf8'));assert.equal(input.length,1);assert.ok(input[0].trusted&&input[0].sourceFocus)
    if(available){await until(()=>extractDoc.getText()===expected,'actual generic Extract Source edit '+name);assert.equal(extractDoc.version,version+1);extractText=expected}
    else {await new Promise(resolve=>setTimeout(resolve,150));assert.equal(extractDoc.version,version);assert.equal(extractDoc.getText(),extractText)}
    assert.equal(panels('nuinuiCAD.tsCanvas'),0)
  }
  await extractStep('namedExtract',"'start'","'end'",'Forward')
  await extractStep('namedExtract',"'end'","'start'",'Backward')
  await extractStep('typedExtract',"'start'","'end'",'Forward')
  await extractStep('broadExtract',"'start'","'end'",'Forward')
  await extractStep('fixedExtract',"'start'","'end'",'Forward',false)
  await extractStep('aliasExtract',"'start'","'end'",'Forward',false)
  await extractStep('aliasBroad',"'start'","'end'",'Forward')
  assert.equal(extractDoc.getText(),extractInitial.replace("typedExtract:ExtractInput={source:line,left:'start'","typedExtract:ExtractInput={source:line,left:'end'").replace("broadExtract=extract<PathEndpoint,PathEndpoint>({source:line,left:'start'","broadExtract=extract<PathEndpoint,PathEndpoint>({source:line,left:'end'").replace("aliasBroad=broadAlias({source:line,left:'start'","aliasBroad=broadAlias({source:line,left:'end'"))
  write({step:'actual Source-only generic Extract named, typed input, explicit broad, narrowed negative PASS',locale})
  await cmd('workbench.action.closeAllEditors')
}

const testCurveSideStep=async()=>{
  const doc=await open('curve-side-step.ts'),initial=doc.getText(),initialVersion=doc.version
  await cmd('nuinuiCAD.openCanvas');let view=await renderedAfter(0),text=initial
  assert.ok(!view.diagnostic);await until(canvasActive,'curve-side Canvas active')
  await cmd('nuinuiCAD.toggleCanvasDraggableTargets')
  write({step:'TS curve-side rings'});await until(()=>fs.existsSync(path.join(root,'ts-curve-side-pointer')),'actual no-marker curve-side pointer')
  assert.equal(doc.getText(),initial);assert.equal(doc.version,initialVersion)
  assert.ok(!(await cmd('nuinuiCAD.testTsCanvasHistory')).some(o=>o.type==='numericDragStart'))
  for(const {name,raw,next,delta,y} of [
    {name:'convex',raw:'+15',next:'+18',delta:3,y:25.5},
    {name:'concave',raw:'-15',next:'-14',delta:1,y:21.5},
    {name:'zero',raw:'-0',next:'-1',delta:-1,y:6.5}
  ]){
    const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    await cmd('workbench.action.focusActiveEditorGroup');await cmd('editor.action.selectAll')
    assert.equal(doc.getText(editor.selection),doc.getText(),'actual Source routing for signed certified Step')
    const start=text.indexOf(raw,text.indexOf('const '+name+'='))
    assert.ok(start>=0)
    const selected=new vscode.Selection(doc.positionAt(start),doc.positionAt(start+raw.length))
    let seen=editor.selection.isEqual(selected)
    const listener=vscode.window.onDidChangeTextEditorSelection(event=>{if(event.textEditor===editor&&event.selections[0]?.isEqual(selected))seen=true})
    try{
      editor.selection=selected
      await until(()=>seen&&vscode.window.activeTextEditor===editor&&editor.selection.isEqual(selected)&&
        vscode.window.tabGroups.activeTabGroup.activeTab?.input?.uri?.fsPath===doc.uri.fsPath,'actual signed certified Step selection')
    }finally{listener.dispose()}
    const version=doc.version,history=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
    for(let i=0;i<Math.abs(delta);i++)await cmd('nuinuiCAD.testTsCanvasCertifiedStep',delta>0?1:-1)
    const expected=text.slice(0,start)+next+text.slice(start+raw.length)
    await until(()=>doc.getText()===expected,'curve-side exact source Step '+name)
    assert.equal(doc.version,version+1)
    view=await renderedAfter(view.generation);text=doc.getText()
    const point=view.geometry.find(g=>g.path.join('.')===name).point
    assert.ok(Math.abs(point.x-5)<1e-8&&Math.abs(point.y-y)<1e-8)
    const frames=(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history).filter(o=>o.type==='numericDragFrame')
    assert.ok(frames.some(o=>Object.keys(o.values).join(',')==='distance'&&Object.is(o.values.distance,Number(next))))
  }
  if(process.env.NUI_TS_CURVE_CHOICE_TEST!=='1'){
    // Signed geometry-certified cases above remain an independent internal
    // oracle. The public plain Source route intentionally follows native
    // numeric editing instead, using the positive distances of the Human fixture.
    text=text.replace('distance:/* keep */ +18','distance:/* keep */ 15')
      .replace('distance:-14,curveSide:', 'distance:10,curveSide:')
    await replace(doc,text);view=await renderedAfter(view.generation)
    for(const [surface,direction,name,raw,next] of [['palette','Forward','convex','15','16'],['palette','Backward','convex','16','15'],['context','Forward','concave','10','11'],['context','Backward','concave','11','10']]){
      const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
      await cmd('workbench.action.focusActiveEditorGroup')
      const start=text.indexOf(raw,text.indexOf('const '+name+'='));assert.ok(start>=0)
      editor.selection=new vscode.Selection(doc.positionAt(start),doc.positionAt(start+raw.length))
      await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).step===true,'current numeric Step target')
      const before=doc.version,expected=text.slice(0,start)+next+text.slice(start+raw.length)
      write({step:'TS Step '+surface+' '+direction})
      if(surface==='context')await cmd('editor.action.showContextMenu')
      await until(()=>doc.getText()===expected,'native Step '+surface+' '+direction)
      assert.equal(doc.version,before+1);view=await renderedAfter(view.generation);text=doc.getText()
      const moved=view.geometry.find(g=>g.path.join('.')===name).point
      assert.ok(Math.abs(moved.x-5)<1e-8&&Math.abs(moved.y-(7.5+(name==='convex'?1:-1)*Number(next)))<1e-8)
    }
    write({step:'Actual native plain Source Step forward/backward Palette and Source context menu, exact edit and curve-side/base geometry PASS'})
    const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    const formula=text.indexOf('3*5');editor.selection=new vscode.Selection(doc.positionAt(formula),doc.positionAt(formula+3))
    const version=doc.version
    await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).step===false,'whole formula has no individual writable Step offer')
    write({step:'TS Step formula native menu'})
    await cmd('editor.action.showContextMenu')
    await until(()=>fs.existsSync(path.join(root,'ts-curve-side-formula-menu')),'native formula menu absence checked')
    await cmd('nuinuiCAD.testTsCanvasCertifiedStep',1)
    assert.equal(doc.getText(),text);assert.equal(doc.version,version)
    await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===text.replace('distance:10,curveSide:', 'distance:11,curveSide:'))
    await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===text)
    write({step:'TS curve-side signed distance-only Step, pointer marker/no write, fixed formula, exact native edit and Undo/Redo PASS'})
  }else{
    // Source-only choice Steps no longer create a staged numeric drag.
    // Preserve the real signed distance oracle above; now prove the native
    // edit and exact latest drawing are independently owned.
    for(const group of vscode.window.tabGroups.all)for(const tab of [...group.tabs])if(tab.input?.viewType?.endsWith('nuinuiCAD.tsCanvas'))assert.ok(await vscode.window.tabGroups.close(tab))
    const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    const context=()=>cmd('nuinuiCAD.testTsCanvasCommandContext'),history=()=>cmd('nuinuiCAD.testTsCanvasHistory')
    const select=async(name,token,mode='whole',available=true)=>{
      await cmd('workbench.action.focusActiveEditorGroup')
      const at=text.indexOf(token,text.indexOf('const '+name+'='));assert.ok(at>=0)
      const start=mode==='inner'||mode==='partial'?at+1:at,end=mode==='inner'?at+token.length-1:mode==='partial'?at+token.length-2:mode==='caret'?at:at+token.length
      const next=new vscode.Selection(doc.positionAt(start),doc.positionAt(end)),before=await context()
      let received=editor.selection.isEqual(next)
      const listener=vscode.window.onDidChangeTextEditorSelection(event=>{if(event.textEditor===editor&&event.selections[0]?.isEqual(next))received=true})
      try{
        editor.selection=next
        await until(async()=>received&&vscode.window.activeTextEditor===editor&&editor.selection.isEqual(next)&&(await context()).step===available,'current finite Source selection '+name+' '+mode)
      }finally{listener.dispose()}
      write({step:'finite selection qualified',name,mode,before,after:await context()})
      return at
    }
    const step=async(name,token,next,direction,mode='whole',surface='key')=>{
      const at=await select(name,token,mode),version=doc.version,prior=(await history()).length
      const expected=text.slice(0,at)+next+text.slice(at+token.length)
      write({step:'TS finite choice '+surface+' '+direction+' '+name,sourceOnly:panels('nuinuiCAD.tsCanvas')===0})
      await until(()=>doc.getText()===expected,'real native finite Step '+name+' '+direction)
      assert.equal(doc.version,version+1)
      assert.ok(!(await history()).slice(prior).some(o=>o.type==='numericDragStart'||o.type==='numericDragPrepared'||o.type==='numericDragVerified'))
      text=expected
      return at
    }
    assert.equal(panels('nuinuiCAD.tsCanvas'),0)
    const originalChoices=text
    await select('fixed','"concave"','partial',false)
    const negativeVersion=doc.version
    await cmd('nuinuiCAD.stepSourceValueForward.keybinding')
    assert.equal(doc.version,negativeVersion);assert.equal(doc.getText(),text)
    await step('fixed','"concave"','"convex"','Forward','inner')
    assert.equal(panels('nuinuiCAD.tsCanvas'),0)
    const compile=(await context()).numericStepCounts.compile
    await step('fixed','"convex"','"concave"','Backward','inner')
    assert.equal((await context()).numericStepCounts.compile,compile,'same current finite target reuses checked Source proof')
    assert.equal(text,originalChoices)
    await select('convex',"'convex'",'whole')
    await until(async()=>{const c=await context();return c.step===true&&c.numericStepCounts.compile>compile},'fresh checked proof for different Source target before Palette')
    await step('convex',"'convex'","'concave'",'Forward','whole','palette')
    const changed=text
    assert.equal(panels('nuinuiCAD.tsCanvas'),0)
    await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===originalChoices)
    await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===changed)
    await cmd('nuinuiCAD.openCanvas');view=await renderedAfter(0)
    assert.ok(!view.diagnostic)
    const p=view.geometry.find(g=>g.path.join('.')==='convex').point
    assert.ok(Math.abs(p.x-5)<1e-8&&Math.abs(p.y+10.5)<1e-8)
    const normal=view.geometry.find(g=>g.path.join('.')==='normal')
    await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    await step('convex',"'concave'","'convex'",'Backward','caret','context')
    view=await renderedAfter(view.generation)
    const result=view.geometry.find(g=>g.path.join('.')==='convex').point
    assert.ok(Math.abs(result.x-5)<1e-8&&Math.abs(result.y-25.5)<1e-8)
    assert.deepEqual(view.geometry.find(g=>g.path.join('.')==='normal'),normal)
    assert.ok(text.includes('distance:3*5,curveSide:/* keep side */"concave"'))
    assert.equal(text,originalChoices)
    write({step:'TS finite choice native Source-only physical keys/Palette, inner/whole/caret selection, exact Undo/Redo and ordinary Canvas diagnostic/geometry follow-up PASS'})

  }
  await cmd('workbench.action.closeAllEditors')
}

const testTangentDrag=async()=>{
  const doc=await open('tangent-drag.ts'),initial=doc.getText()
  await cmd('nuinuiCAD.openCanvas');let view=await renderedAfter(0),text=initial
  assert.ok(!view.diagnostic);await until(canvasActive,'tangent Canvas active')
  const barrier=name=>until(()=>fs.existsSync(path.join(root,'ts-tangent-'+name)),name)
  const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-7,JSON.stringify({actual,expected}))
  const norm=a=>(a%360+360)%360
  await cmd('nuinuiCAD.toggleCanvasDraggableTargets');write({step:'TS tangent rings'});await barrier('rings')
  await cmd('nuinuiCAD.toggleCanvasDraggableTargets');write({step:'TS tangent rings hidden'})
  await cmd('nuinuiCAD.toggleCanvasGridSnap')
  await until(async()=>{const o=await observation();return o?.grid?.snapEnabled?o:undefined},'tangent grid snap enabled')
  let zoom=view.viewport.zoom
  const freeBase=process.env.NUI_TS_PROJECTED_OPERANDS_TEST==='1'?'freeBase.start':'point(0,0)'
  const states=[
    {name:'free',base:{x:0,y:0},old:'free=tangentOffset(rail,'+freeBase+',20,0)',next:v=>'free=tangentOffset(rail,'+freeBase+','+v.distance+','+v.angle+')',
      expected:()=>{const x=Math.round(24/zoom/10)*10,y=20;return {angle:norm(Math.atan2(y,x)*180/Math.PI-90),distance:Math.hypot(x,y)}}},
    {name:'ray',base:{x:0,y:50},old:'distance:-20,angle:90+0',next:v=>'distance:'+v.distance+',angle:90+0',
      expected:()=>({angle:90,distance:-20-20/zoom})},
    {name:'circle',base:{x:0,y:90},old:'distance:-20*2,angle:0',next:v=>'distance:-20*2,angle:'+v.angle,
      expected:()=>({angle:norm(Math.atan2(-40+12/zoom,18/zoom)*180/Math.PI+180-90),distance:-40})},
    {name:'defaultAngle',base:{x:0,y:120},old:'defaultAngle=tangentOffset(rail,point(0,120),15)',next:v=>'defaultAngle=tangentOffset(rail,point(0,120),'+v.distance+')',
      expected:()=>({angle:0,distance:15+24/zoom})}
  ]
  for(const state of states){
    const {name}=state,prior=text,version=doc.version,history=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
    await cmd('workbench.action.focusActiveEditorGroup');await until(canvasActive,'tangent focused '+name)
    const expected=state.expected()
    write({step:'TS tangent '+name});await barrier(name+'-guide')
    const frame=await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history)
      .findLast(o=>o.type==='numericDragFrame'&&Math.abs(o.values.angle-expected.angle)<1e-7&&Math.abs(o.values.distance-expected.distance)<1e-7),'native tangent preview '+name)
    assert.equal(doc.getText(),prior);assert.equal(doc.version,version)
    if(privateRead)assert.equal(frame.selectiveNativeCalls,14,'only demanded native constructions')
    const actual=frame.geometry.find(g=>g.path.join('.')===name).point
    const angle=(90+expected.angle)*Math.PI/180
    close(actual.x,state.base.x+expected.distance*Math.cos(angle));close(actual.y,state.base.y+expected.distance*Math.sin(angle))
    write({step:'TS tangent '+name+' frame'});await barrier(name)
    const next=prior.replace(state.old,state.next(frame.values))
    await until(()=>doc.getText()===next,'literal-only tangent commit '+name)
    assert.equal(doc.version,version+1);view=await renderedAfter(view.generation);assert.deepEqual(view.geometry,frame.geometry);text=doc.getText();zoom=view.viewport.zoom
  }
  for(const action of ['cancel','blur']){
    const prior=text,version=doc.version,history=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
    await cmd('workbench.action.focusActiveEditorGroup');await until(canvasActive,'tangent focused '+action)
    write({step:'TS tangent '+action});await barrier(action+'-guide')
    await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history).some(o=>o.type==='numericDragFrame'),'actual tangent preview before '+action)
    assert.equal(doc.getText(),prior);assert.equal(doc.version,version)
    write({step:'TS tangent '+action+' frame'})
    if(action==='blur'){await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false});await cmd('workbench.action.focusActiveEditorGroup');write({step:'TS tangent blur source focused'})}
    await barrier(action)
    await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history).some(o=>o.type==='numericDragCancelled'),'tangent cancellation '+action)
    assert.equal(doc.getText(),prior);assert.equal(doc.version,version)
  }
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const zero=text.indexOf('distance:0*2,angle:-0')+'distance:0*2,angle:'.length
  editor.selection=new vscode.Selection(doc.positionAt(zero),doc.positionAt(zero+2))
  const stepVersion=doc.version,stepText=text,stepped=stepText.replace('distance:0*2,angle:-0','distance:0*2,angle:1')
  await cmd('nuinuiCAD.testTsCanvasCertifiedStep',1)
  await until(()=>doc.getText()===stepped,'source-only tangent angle Step at zero fixed radius')
  assert.equal(doc.version,stepVersion+1)
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===stepText)
  await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===stepped)
  write({step:'TS tangent native signed ray/circle, free, omitted angle, focus cancel, zero-distance Step and Undo/Redo PASS'})
  await cmd('workbench.action.closeAllEditors')
}

const testStationDrag=async()=>{
  const privateRead=process.env.NUI_TS_PRIVATE_BETWEEN==='1'
  if(privateRead)await cmd('nuinuiCAD.testTsSelectiveRead',true)
  const doc=await open('station-drag.ts'),initial=doc.getText()
  await cmd('nuinuiCAD.openCanvas');let view=await renderedAfter(0),text=initial
  assert.ok(!view.diagnostic);await until(canvasActive,'station Canvas active')
  const barrier=name=>until(()=>fs.existsSync(path.join(root,'ts-station-'+name)),name)
  await cmd('nuinuiCAD.toggleCanvasDraggableTargets');write({step:'TS station rings'});await barrier('rings')
  await cmd('nuinuiCAD.toggleCanvasDraggableTargets');write({step:'TS station rings hidden'})
  await cmd('nuinuiCAD.toggleCanvasGridSnap')
  await until(async()=>{const o=await observation();return o?.grid?.snapEnabled?o:undefined},'actual station grid snap enabled')
  const divisionOperands=privateRead||process.env.NUI_TS_PROJECTED_OPERANDS_TEST==='1'?'divisionPath.start,divisionPath.end':'e,f'
  const states=[
    {name:'distance',original:30,denominator:1,old:privateRead?'between(a,b,{distance:/* keep */ 30})':'onLine(hidden,/* keep */ 30)',next:v=>privateRead?'between(a,b,{distance:/* keep */ '+v+'})':'onLine(hidden,/* keep */ '+v+')',x:v=>v,y:0},
    {name:'ratio',original:0.25,denominator:160,old:privateRead?'between(d,c,{ratio:0.25})':"ratio:0.25,from:'end'",next:v=>privateRead?'between(d,c,{ratio:'+v+'})':"ratio:"+v+",from:'end'",x:v=>160*(1-v),y:70},
    {name:'division',original:0.25,denominator:160,old:'between('+divisionOperands+',{ratio:0.25})',next:v=>'between('+divisionOperands+',{ratio:'+v+'})',x:v=>160*v,y:-70}
  ]
  for(const state of states){
    const {name}=state,prior=text,version=doc.version,history=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
    await cmd('workbench.action.focusActiveEditorGroup');await until(canvasActive,'station focused '+name)
    const expected=state.original+30/view.viewport.zoom/state.denominator
    write({step:'TS station '+name})
    const frame=await until(async()=>{
      const rows=(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history)
      return rows.findLast(o=>o.type==='numericDragFrame'&&Math.abs(o.values.station-expected)<1e-7)
    },'relative full oblique magnitude '+name)
    assert.equal(doc.getText(),prior);assert.equal(doc.version,version)
    const actual=frame.geometry.find(g=>g.path.join('.')===name).point
    assert.ok(Math.abs(actual.x-state.x(expected))<1e-7);assert.equal(actual.y,state.y)
    write({step:'TS station '+name+' frame'});await barrier(name)
    const next=prior.replace(state.old,state.next(frame.values.station))
    await until(()=>doc.getText()===next,'one exact station literal edit '+name)
    view=await renderedAfter(view.generation);assert.deepEqual(view.geometry,frame.geometry);assert.equal(doc.version,version+1)
    text=doc.getText()
  }
  const beforeFast=text,fastVersion=doc.version,fastHistory=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
  await cmd('workbench.action.focusActiveEditorGroup');await until(canvasActive,'station fast release focused')
  const fastExpected=30-10/view.viewport.zoom
  write({step:'TS station fast'});await barrier('fast')
  const committed=await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(fastHistory)
    .find(o=>o.type==='numericDragCommit'&&Math.abs(o.values.station-fastExpected)<1e-7),'fast station release drains exact ordered trace')
  const fastText=privateRead?beforeFast.replace('between(point(40,35),point(70,35),{distance:25})','between(point(40,35),point(70,35),{distance:'+committed.values.station+'})'):beforeFast.replace('onLine(short,25)','onLine(short,'+committed.values.station+')')
  await until(()=>doc.getText()===fastText,'fast station one literal edit')
  view=await renderedAfter(view.generation);assert.deepEqual(view.geometry,committed.geometry);assert.equal(doc.version,fastVersion+1);text=doc.getText()
  for(const action of ['cancel','blur']){
    const prior=text,version=doc.version,history=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
    await cmd('workbench.action.focusActiveEditorGroup');await until(canvasActive,'station focused '+action);write({step:'TS station '+action})
    await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history).some(o=>o.type==='numericDragFrame'),'actual station preview '+action)
    write({step:'TS station '+action+' frame'})
    if(action==='blur'){await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false});await cmd('workbench.action.focusActiveEditorGroup');write({step:'TS station blur source focused'})}
    await barrier(action)
    await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history).some(o=>o.type==='numericDragCancelled'),'station cancellation '+action)
    assert.equal(doc.getText(),prior);assert.equal(doc.version,version)
  }
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===beforeFast)
  await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===text)
  await cmd('nuinuiCAD.openCanvas');view=await renderedAfter(0);await until(canvasActive,'station Canvas reopened after native Undo/Redo')
  const stepStation=async(pattern,slot,direction,count)=>{
    const prior=doc.getText(),match=pattern.exec(prior);assert.ok(match,prior)
    const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    const at=match.index+match[0].indexOf(slot)+slot.length
    editor.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at+match[1].length))
    const version=doc.version,nextValue=Number(match[1])+direction*count
    for(let i=0;i<count;i++)await cmd('nuinuiCAD.testTsCanvasCertifiedStep',direction>0?1:-1)
    const next=prior.slice(0,at)+String(nextValue)+prior.slice(at+match[1].length)
    await until(()=>doc.getText()===next,'station exact direct literal Step')
    assert.equal(doc.version,version+1)
    view=await renderedAfter(view.generation);assert.ok(!view.diagnostic)
    return {prior,next}
  }
  await stepStation(privateRead?/between\(a,b,\{distance:\/\* keep \*\/ ([-+0-9.eE]+)\}\)/:/onLine\(hidden,\/\* keep \*\/ ([-+0-9.eE]+)\)/,'/* keep */ ',1,3)
  await stepStation(privateRead?/between\(d,c,\{ratio:([-+0-9.eE]+)\}\)/:/ratio:([-+0-9.eE]+),from:'end'/,'ratio:',-1,1)
  const stepped=await stepStation(privateRead||process.env.NUI_TS_PROJECTED_OPERANDS_TEST==='1'?/between\(divisionPath\.start,divisionPath\.end,\{ratio:([-+0-9.eE]+)\}\)/:/between\(e,f,\{ratio:([-+0-9.eE]+)\}\)/,'ratio:',1,1)
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===stepped.prior)
  await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===stepped.next)
  if(privateRead){
    await cmd('nuinuiCAD.openCanvas');view=await renderedAfter(0);await until(canvasActive,'station Canvas reopened for stale gesture')
    const prior=doc.getText(),version=doc.version,history=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
    write({step:'TS station stale'})
    await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history).some(o=>o.type==='numericDragFrame'),'actual held station frame before source revision')
    const at=prior.indexOf('point(1/0,0)'),range=new vscode.Range(doc.positionAt(at),doc.positionAt(at+'point(1/0,0)'.length))
    const away=new vscode.WorkspaceEdit();away.replace(doc.uri,range,'point(2/0,0)');assert.equal(await vscode.workspace.applyEdit(away),true)
    const back=new vscode.WorkspaceEdit();back.replace(doc.uri,range,'point(1/0,0)');assert.equal(await vscode.workspace.applyEdit(back),true)
    assert.equal(doc.getText(),prior);assert.equal(doc.version,version+2)
    write({step:'TS station stale frame'});await barrier('stale')
    const current=await renderedAfter(view.generation);assert.ok(!current.diagnostic)
    assert.equal(doc.getText(),prior);assert.equal(doc.version,version+2)
    assert.equal((await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history).filter(o=>o.type==='numericDragCommit').length,0)
  }
  write({step:'TS Station hidden path, end ratio, between, Shift/grid independence, cancellation, native Step and Undo/Redo PASS',privateRead})
  await cmd('workbench.action.closeAllEditors')
  if(privateRead)await cmd('nuinuiCAD.testTsSelectiveRead',false)
}
const testPolarDrag=async()=>{
  const privateRead=process.env.NUI_TS_PRIVATE_POLAR==='1'
  if(privateRead)await cmd('nuinuiCAD.testTsSelectiveRead',true)
  const doc=await open('polar-drag.ts'),initial=doc.getText();await cmd('nuinuiCAD.openCanvas')
  let view=await renderedAfter(0),text=initial
  assert.ok(!view.diagnostic);await until(canvasActive,'polar Canvas active')
  const point=(name)=>view.geometry.find(g=>g.path.join('.')===name).point
  const barrier=name=>until(()=>fs.existsSync(path.join(root,'ts-polar-'+name)),name)
  const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-7,JSON.stringify({actual,expected}))
  await cmd('nuinuiCAD.toggleCanvasDraggableTargets');write({step:'TS polar rings'});await barrier('rings')
  await cmd('nuinuiCAD.toggleCanvasDraggableTargets');write({step:'TS polar rings hidden'})
  await cmd('nuinuiCAD.toggleCanvasGridSnap')
  const snapped=await until(async()=>{const o=await observation();return o?.grid?.snapEnabled?o:undefined},'actual polar grid snap enabled')
  let zoom=snapped.viewport.zoom
  const states=[
    {name:'free',before:'free=polar(origin,30,30)',next:v=>'free=polar(origin,'+v.angle+','+v.distance+')',expected:p=>{const x=Math.round((p.x+32/zoom)/10)*10-10,y=p.y-10;return {angle:Math.atan2(y,x)*180/Math.PI,distance:Math.hypot(x,y)}}},
    {name:'ray',before:'ray=polar({from:origin,angle:90+0,distance:30})',next:v=>'ray=polar({from:origin,angle:90+0,distance:'+v.distance+'})',expected:()=>({angle:90,distance:30+24/zoom})},
    {name:'circle',before:'circle=polar(origin,0,-18*2)',next:v=>'circle=polar(origin,'+v.angle+',-18*2)',expected:p=>({angle:((Math.atan2(p.y+20/zoom-10,p.x+10/zoom-10)*180/Math.PI+180)%360+360)%360,distance:-36})},
    {name:'negative',before:'negative=polar(origin,0+0,-20)',next:v=>'negative=polar(origin,0+0,'+v.distance+')',expected:()=>({angle:0,distance:-20-15/zoom})},
    {name:'signed',before:'signed=polar(origin,-0,60)',next:v=>'signed=polar(origin,-0,'+v.distance+')',expected:p=>({angle:0,distance:Math.round((p.x+25/zoom)/10)*10-10})},
    {name:'signRay',before:'signRay=polar({from:origin,angle:-0*2,distance:-60})',next:v=>'signRay=polar({from:origin,angle:-0*2,distance:'+v.distance+'})',expected:()=>({angle:0,distance:-60-20/zoom})}
  ]
  for(const state of states){
    const {name}=state,history=(await cmd('nuinuiCAD.testTsCanvasHistory')).length,version=doc.version,prior=text
    await cmd('workbench.action.focusActiveEditorGroup');await until(canvasActive,'polar native focused '+name)
    const oldPoint=point(name),expected=state.expected(oldPoint)
    write({step:'TS polar '+name});await barrier(name+'-guide')
    const frame=await until(async()=>{
      const rows=(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history)
      return rows.findLast(o=>o.type==='numericDragFrame'&&Math.abs(o.values.angle-expected.angle)<1e-7&&Math.abs(o.values.distance-expected.distance)<1e-7)
    },'actual polar Worker projected frame '+name)
    assert.equal(doc.getText(),prior);assert.equal(doc.version,version)
    if(privateRead)assert.equal(frame.selectiveNativeCalls,9,'only demanded native constructions')
    const moved=frame.geometry.find(g=>g.path.join('.')===name).point
    close(moved.x,10+expected.distance*Math.cos(expected.angle*Math.PI/180));close(moved.y,10+expected.distance*Math.sin(expected.angle*Math.PI/180))
    write({step:'TS polar '+name+' frame'});await barrier(name)
    const next=prior.replace(state.before,state.next(frame.values))
    await until(()=>doc.getText()===next,'exact source edit '+name)
    view=await renderedAfter(view.generation);assert.deepEqual(view.geometry,frame.geometry);assert.equal(doc.version,version+1)
    text=doc.getText();zoom=view.viewport.zoom
  }
  for(const action of ['cancel','blur']){
    const prior=text,version=doc.version,history=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
    await cmd('workbench.action.focusActiveEditorGroup');await until(canvasActive,'polar native focused '+action)
    write({step:'TS polar '+action});await barrier(action+'-guide')
    await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history).some(o=>o.type==='numericDragFrame'),'real polar preview before '+action)
    assert.equal(doc.getText(),prior);assert.equal(doc.version,version)
    write({step:'TS polar '+action+' frame'})
    if(action==='blur'){
      await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false});await cmd('workbench.action.focusActiveEditorGroup')
      write({step:'TS polar blur source focused'})
    }
    await barrier(action)
    await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history).some(o=>o.type==='numericDragCancelled'),'actual polar '+action+' cancellation')
    assert.equal(doc.getText(),prior);assert.equal(doc.version,version)
  }
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const circle=/circle=polar\(origin,([-0-9.]+),-18\*2\)/.exec(text);assert.ok(circle,text)
  const at=circle.index+circle[0].indexOf('origin,')+7
  editor.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at+circle[1].length))
  const stepVersion=doc.version,stepText=text
  for(let i=0;i<3;i++)await cmd('nuinuiCAD.testTsCanvasCertifiedStep',1)
  const stepped=stepText.replace(circle[0],'circle=polar(origin,'+(Number(circle[1])+3)+',-18*2)')
  await until(()=>doc.getText()===stepped,'polar angle Step burst')
  assert.equal(doc.version,stepVersion+1)
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===stepText)
  await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===stepped)
  const ray=/ray=polar\(\{from:origin,angle:90\+0,distance:([-0-9.]+)\}\)/.exec(stepped);assert.ok(ray)
  // Undo/Redo helper deliberately closes the preview to prove native routing.
  // Reopen the actual accepted Canvas before a new source Step.
  await cmd('nuinuiCAD.openCanvas');await renderedAfter(0);await until(canvasActive,'polar Canvas reopened after Undo/Redo')
  const sourceEditor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const rayAt=ray.index+ray[0].indexOf('distance:')+9
  sourceEditor.selection=new vscode.Selection(doc.positionAt(rayAt),doc.positionAt(rayAt+ray[1].length))
  await until(()=>vscode.window.activeTextEditor===sourceEditor&&doc.offsetAt(sourceEditor.selection.start)===rayAt,'exact polar distance literal selection')
  const distanceVersion=doc.version
  await cmd('nuinuiCAD.testTsCanvasCertifiedStep',-1)
  const backward=stepped.replace(ray[0],ray[0].replace('distance:'+ray[1],'distance:'+String(Number(ray[1])-1)))
  await until(()=>doc.getText()===backward,'polar distance Step backward with fixed formula')
  assert.equal(doc.version,distanceVersion+1)
  write({step:'TS polar free and signed ray/circle motion, fixed formulas, grid/Shift, cancel/blur and one native Step edit with Undo/Redo PASS',privateRead})
  await cmd('workbench.action.closeAllEditors')
  if(privateRead)await cmd('nuinuiCAD.testTsSelectiveRead',false)
}
const testCartesian=async()=>{
  const doc=await open('cartesian.ts'),initial=doc.getText()
  await cmd('nuinuiCAD.openCanvas');let view=await renderedAfter(0),text=initial
  assert.ok(!view.diagnostic);await until(canvasActive,'Cartesian Canvas active')
  const point=(name)=>view.geometry.find(g=>g.path.join('.')===name).point
  const barrier=name=>until(()=>fs.existsSync(path.join(root,'ts-cartesian-'+name.replaceAll(' ','-'))),name)
  const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<.11,JSON.stringify({actual,expected}))
  const edit=async(marker,name,expected,call)=>{
    const prior=text,version=doc.version
    await until(canvasActive,'actual Cartesian Canvas before '+marker)
    await cmd('workbench.action.focusActiveEditorGroup')
    await until(canvasActive,'actual Cartesian Canvas group focused before '+marker)
    write({step:'TS Cartesian '+marker})
    await barrier(marker)
    await until(()=>doc.getText()!==prior,'one Cartesian source edit '+marker)
    view=await renderedAfter(view.generation);assert.ok(!view.diagnostic)
    const actual=point(name);close(actual.x,expected.x);close(actual.y,expected.y)
    text=doc.getText();assert.equal(doc.version,version+1,marker)
    assert.equal(text,call(prior,actual),marker+' exact literal-only source edit')
  }
  await cmd('nuinuiCAD.toggleCanvasDraggableTargets')
  write({step:'TS Cartesian ready'})
  await barrier('rings')
  await cmd('nuinuiCAD.toggleCanvasDraggableTargets')
  write({step:'TS Cartesian rings hidden'})
  let before=point('free'),zoom=view.viewport.zoom
  await edit('horizontal','free',{x:before.x+28/zoom,y:before.y},(s,p)=>s.replace('free=point(10,20)',`free=point(${p.x},20)`))
  before=point('free');zoom=view.viewport.zoom
  await edit('release','free',{x:before.x+6/zoom,y:before.y+28/zoom},(s,p)=>s.replace(`free=point(${before.x},${before.y})`,`free=point(${p.x},${p.y})`))
  const idleVersion=doc.version,history=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
  before=point('fixedX');write({step:'TS Cartesian fixed stall'})
  await until(async()=>{const h=(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history);return h.some(o=>o.type==='numericDragFrame'&&o.geometry?.some(g=>g.path.join('.')==='fixedX'&&Math.abs(g.point.y-before.y)>.11))},'unlocked actual partial preview before mid-gesture Shift')
  assert.equal(doc.getText(),text);assert.equal(doc.version,idleVersion)
  write({step:'TS Cartesian fixed stall preview'});await barrier('fixed stall')
  await until(async()=>{const h=(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history);return h.some(o=>o.type==='numericDragCommit')},'fixed-axis drag settled with unchanged values')
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasCommandContext')).clearSelection===true,'fixed axis preserves current selection')
  assert.equal(doc.getText(),text);assert.equal(doc.version,idleVersion)
  zoom=view.viewport.zoom
  await edit('fixed vertical','fixedX',{x:before.x,y:before.y+30/zoom},(s,p)=>s.replace('fixedX=point({x:2 * 15 + 3,y:30})',`fixedX=point({x:2 * 15 + 3,y:${p.y}})`))
  await cmd('nuinuiCAD.toggleCanvasGridSnap')
  const snapped=await until(async()=>{const o=await observation();return o?.grid?.snapEnabled?o:undefined},'native grid snap enabled')
  before=point('fixedY');zoom=snapped.viewport.zoom
  await edit('grid fixed Y','fixedY',{x:Math.round((before.x+32/zoom)/10)*10,y:before.y},(s,p)=>s.replace('fixedY=offset({from:origin,dx:70,dy:2 * 5 + 3})',`fixedY=offset({from:origin,dx:${p.x},dy:2 * 5 + 3})`))
  for(const action of ['cancel','blur']){
    const beforeVersion=doc.version,prior=text,history=(await cmd('nuinuiCAD.testTsCanvasHistory')).length
    write({step:'TS Cartesian '+action})
    await until(async()=>{const h=(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history);return h.some(o=>o.type==='numericDragFrame')},'actual partial Point preview before '+action)
    if(action==='blur'){
      await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
      await cmd('workbench.action.focusActiveEditorGroup')
    }
    write({step:'TS Cartesian '+action+' frame'})
    await barrier(action)
    await until(async()=>{const h=(await cmd('nuinuiCAD.testTsCanvasHistory')).slice(history);return h.some(o=>o.type==='numericDragCancelled')},'actual partial Point '+action+' cancellation')
    assert.equal(doc.getText(),prior);assert.equal(doc.version,beforeVersion)
  }
  const source=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const y=/fixedX=point\(\{x:2 \* 15 \+ 3,y:([-0-9.]+)\}\)/.exec(text);assert.ok(y,text)
  const at=y.index+y[0].indexOf('y:')+2
  source.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at+y[1].length))
  const stepVersion=doc.version,stepText=text
  await cmd('nuinuiCAD.testTsCanvasCertifiedStep',1)
  await cmd('nuinuiCAD.testTsCanvasCertifiedStep',1)
  await cmd('nuinuiCAD.testTsCanvasCertifiedStep',1)
  const expectedStep=stepText.replace(y[0],y[0].replace('y:'+y[1],'y:'+String(Number(y[1])+3)))
  await until(()=>doc.getText()===expectedStep,'partial Y step burst')
  assert.equal(doc.version,stepVersion+1)
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===stepText)
  await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===expectedStep)
  const stepEditor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const stepped=/fixedX=point\(\{x:2 \* 15 \+ 3,y:([-0-9.]+)\}\)/.exec(expectedStep);assert.ok(stepped)
  const steppedAt=stepped.index+stepped[0].indexOf('y:')+2
  stepEditor.selection=new vscode.Selection(doc.positionAt(steppedAt),doc.positionAt(steppedAt+stepped[1].length))
  await cmd('nuinuiCAD.openCanvas');await until(canvasActive,'Cartesian Step Canvas reopened')
  await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const active= vscode.window.activeTextEditor;active.selection=new vscode.Selection(doc.positionAt(steppedAt),doc.positionAt(steppedAt+stepped[1].length))
  const backward=expectedStep.replace(stepped[0],stepped[0].replace('y:'+stepped[1],'y:'+String(Number(stepped[1])-1)))
  await cmd('nuinuiCAD.testTsCanvasCertifiedStep',-1)
  await until(()=>doc.getText()===backward,'partial Y backward Step')
  write({step:'TS Cartesian Shift initial/release, fixed-axis no-edit, independent literal axes, absolute grid snap, cancel/blur and Step burst Undo/Redo PASS'})
  await cmd('workbench.action.closeAllEditors')
}
const testStyleVisibility=async()=>{
  const doc=await open('style-visibility.ts'),original=doc.getText();let version=doc.version
  await cmd('nuinuiCAD.openCanvas')
  let view=await renderedAfter(0);assert.ok(!view.diagnostic,view.diagnostic)
  const barrier=name=>until(()=>fs.existsSync(path.join(root,'visibility-'+name)),'actual style visibility '+name)
  const click=(v,x,y)=>cmd('nuinuiCAD.testTsCanvasInput',{action:'click',x:v.size.width/2+v.viewport.panX+x*v.viewport.zoom,y:v.size.height/2+v.viewport.panY-y*v.viewport.zoom})
  write({step:'style visibility hidden paint',view:{viewport:view.viewport,size:view.size}});await barrier('hidden')
  // Named Style visibility must not disable the established certified
  // drag of an unrelated visible point.
  const pointer=(x,y)=>({x:view.size.width/2+view.viewport.panX+x*view.viewport.zoom,y:view.size.height/2+view.viewport.panY-y*view.viewport.zoom})
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragStart',...pointer(0,0)})
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragMove',...pointer(2,3)})
  const draggedFrame=await until(async()=>{const o=await observation();return o?.type==='numericDragFrame'?o:undefined},'named hidden Style unrelated visible point transient drag')
  const moved=draggedFrame.geometry.find(g=>g.path.join('.')==='anchor').point
  assert.ok(Math.abs(moved.x-2)<1e-8&&Math.abs(moved.y-3)<1e-8)
  assert.equal(doc.version,version)
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragEnd',...pointer(2,3)})
  await until(()=>doc.getText()!==original,'named hidden Style one visible point drag write')
  assert.equal(doc.version,version+1)
  view=await renderedAfter(view.generation)
  assert.deepEqual(view.geometry.find(g=>g.path.join('.')==='anchor').point,moved)

  write({step:'named hidden Style visible point drag committed'})
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===original)
  await cmd('nuinuiCAD.openCanvas');await until(canvasActive,'reopened named visibility Canvas')
  view=await until(async()=>{const o=await observation();return o?.type==='rendered'&&o.geometry?.find(g=>g.path.join('.')==='anchor')?.point?.x===0?o:undefined},'native Undo fresh Canvas')
  version=doc.version
  assert.deepEqual(view.geometry.find(g=>g.path.join('.')==='anchor').point,{x:0,y:0})
  write({step:'named hidden Style unrelated visible point drag and Undo PASS'})
  await click(view,0,0)
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='anchor'},'visible anchor selection')
  await click(view,25,10)
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path===null},'hidden line is not an ordinary hit')
  await click(view,0,0)
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='anchor'},'restore visible anchor selection')
  const reveal=async(expression,name)=>{
    const source=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    const at=original.indexOf(expression);assert.ok(at>=0)
    source.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at+expression.length))
    await cmd('nuinuiCAD.revealInCanvas')
    await until(async()=>{
      const o=await observation()
      if(o?.type!=='revealApplied'||!o.temporaryPaths?.some(p=>p.join('.')===name))return
      assert.deepEqual(o.selectedPaths,[['anchor']]);return true
    },'read-only hidden Reveal '+name)
    await until(canvasActive,'hidden Reveal Canvas focus')
  }
  await reveal('point(20,5)','box.hidden');write({step:'style visibility hidden point Reveal'});await barrier('point')
  await reveal('segment(point(20,10),point(30,10))','box.edge');write({step:'style visibility hidden line Reveal'});await barrier('escape')
  assert.equal(doc.getText(),original);assert.equal(doc.version,version)
  assert.equal((await cmd('nuinuiCAD.testTsCanvasCommandContext')).clearSelection,true)
  await cmd('nuinuiCAD.goToSourceDefinitionFromCanvasShortcut')
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection)==='point(0,0)','Escape preserves original ordinary anchor F12')
  await reveal('point(20,5)','box.hidden')
  const source=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const at=original.indexOf('consumer=segment(a,b)')+'consumer=segment(a,'.length
  source.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at+1))
  await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'hidden Style active Pick focus')
  const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'hidden Style Pick ready')
  write({step:'style visibility pick ready'});await barrier('pick-overlay-cleared')
  const within=(x,y)=>{const px=ready.size.width/2+ready.viewport.panX+x*ready.viewport.zoom,py=ready.size.height/2+ready.viewport.panY-y*ready.viewport.zoom;assert.ok(px>0&&px<ready.size.width&&py>0&&py<ready.size.height,'actual human-clickable point')}
  within(20,5);await click(ready,20,5)
  await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.request===ready.request&&o.status==='noHit'},'hidden Point is not a Pick candidate')
  assert.equal(doc.getText(),original)
  write({step:'style visibility hidden point pick rejected'})
  within(24,6);await click(ready,24,6)
  await confirmPick(ready)
  const picked=original.slice(0,at)+'target'+original.slice(at+1)
  await until(()=>doc.getText()===picked,'visible point Pick remains available')
  await renderedAfter(view.generation)
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===original)
  await cmd('nuinuiCAD.openCanvas');await until(canvasActive,'reopened Canvas after Pick Undo')
  view=await until(async()=>{const o=await observation();return o?.type==='rendered'&&o.geometry?.find(g=>g.path.join('.')==='consumer')?.end?.x===10?o:undefined},'Pick Undo fresh Canvas')
  version=doc.version
  await click(view,0,0)
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='anchor'},'restore anchor before revision Reveal')
  write({step:'style visibility visible point pick and Undo PASS'})
  await reveal('point(20,5)','box.hidden')
  write({step:'style visibility revision overlay'});await barrier('revision-overlay')
  assert.equal(doc.getText(),original);assert.equal(doc.version,version)
  const updated=original.replace('visible:false','visible:true')
  await replace(doc,updated)
  const next=await renderedAfter(view.generation);assert.ok(!next.diagnostic,next.diagnostic)
  assert.deepEqual(next.geometry.map(g=>{const copy={...g};delete copy.pairOccurrence;return copy}),view.geometry.map(g=>{const copy={...g};delete copy.pairOccurrence;return copy}))
  view=next
  write({step:'style visibility restored paint',view:{viewport:view.viewport,size:view.size}});await barrier('visible')
  await click(view,25,10)
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='box.edge'},'restored visible exact line selection')
  write({step:'Style visible false/true, hidden overlay names/no selection, Escape and exact hit PASS'})
  await cmd('workbench.action.closeAllEditors')
}
const testComputedReveal=async()=>{
  const privateRead=process.env.NUI_TS_PRIVATE_COMPUTED==='1',coldRead=privateRead&&process.env.NUI_TS_COLD_COMPUTED==='1'
  if(privateRead)await cmd('nuinuiCAD.testTsSelectiveRead',true)
  const doc=await open('computed-reveal.ts'),original=doc.getText(),version=doc.version
  await cmd('nuinuiCAD.openCanvas');let view=await renderedAfter(0)
  assert.ok(!view.diagnostic);assert.deepEqual(view.paths.map(p=>p.join('.')),['anchor','shown','target','consumer','consumer.start','consumer.end'])
  if(privateRead)assert.equal(view.selectiveNativeCalls,9)
  const beforeReveals=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='rendered').length
  const barrier=name=>until(()=>fs.existsSync(path.join(root,'computed-'+name)),'actual computed Reveal '+name)
  const click=(v,x,y)=>{const px=v.size.width/2+v.viewport.panX+x*v.viewport.zoom,py=v.size.height/2+v.viewport.panY-y*v.viewport.zoom;assert.ok(px>0&&px<v.size.width&&py>0&&py<v.size.height,'actual on-screen point');return cmd('nuinuiCAD.testTsCanvasInput',{action:'click',x:px,y:py})}
  await click(view,0,0)
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='anchor'},'computed prior ordinary anchor')
  let lastRequest
  const reveal=async name=>{
    const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    const at=doc.getText().indexOf(name+'=')
    assert.ok(at>=0)
    editor.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at+name.length))
    await cmd('nuinuiCAD.revealInCanvas')
    const receipt=await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.request!==lastRequest&&o.computedName===name?o:undefined},'actual computed Reveal '+name)
    lastRequest=receipt.request
    assert.deepEqual(receipt.paths,[]);assert.deepEqual(receipt.selectedPaths,[['anchor']])
    await until(canvasActive,'computed Reveal focus')
  }
  for(const name of privateRead?['hidden','hiddenPoint','hiddenOffset',...(coldRead?['coldPoint','coldOffset']:[])]:['hidden','hiddenLine','hiddenArc','hiddenCurve','hiddenPolyline','hiddenJoined','hiddenOffset','alias','aliasCurve','spare']){
    await reveal(name);write({step:'computed reveal '+name});await barrier(name)
    assert.equal(doc.getText(),original);assert.equal(doc.version,version)
    if(coldRead){
      const verified=(await cmd('nuinuiCAD.testTsCanvasHistory')).find(o=>o.type==='coldProbeVerified'&&o.request===lastRequest)
      if(name==='coldPoint'||name==='coldOffset'){
        const count=name==='coldPoint'?1:2,point=name==='coldPoint'?{x:20,y:8}:{x:25,y:10}
        assert.ok(verified,'actual isolated cold probe receipt');assert.equal(verified.selectiveNativeCalls,count);assert.equal(verified.selectiveNativeDispatches,count)
        assert.deepEqual(verified.geometry,[{path:[],kind:'point',point}])
      }else assert.equal(verified,undefined,'already demanded overlay never opens a cold probe')
    }
  }
  if(coldRead){
    await cmd('nuinuiCAD.testTsCanvasHoldPick',true)
    try{
      const source=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false}),at=original.indexOf('coldPoint=')
      source.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at+'coldPoint'.length))
      await cmd('nuinuiCAD.revealInCanvas')
      const held=await until(async()=> (await cmd('nuinuiCAD.testTsCanvasHistory')).find(o=>o.type==='coldProbeArrived'&&o.request>lastRequest&&o.success),'actual held cold probe terminal')
      source.selection=new vscode.Selection(doc.positionAt(original.indexOf('anchor=')),doc.positionAt(original.indexOf('anchor=')+6))
      await cmd('nuinuiCAD.testTsCanvasHoldPick',false)
      assert.ok(!(await cmd('nuinuiCAD.testTsCanvasHistory')).some(o=>o.type==='coldProbeVerified'&&o.request===held.request),'stale held cold probe never publishes')
      assert.equal(doc.getText(),original);assert.equal(doc.version,version)
      write({step:'computed stale probe dismissed'});await barrier('stale')
    }finally{await cmd('nuinuiCAD.testTsCanvasHoldPick',false)}
  }
  assert.equal((await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='rendered').length,beforeReveals,'computed Reveal does not trigger another preview')
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const at=original.indexOf('consumer=segment(a,b)')+'consumer=segment(a,'.length
  editor.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at+1))
  await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'computed active Pick focus')
  const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'computed active Pick ready')
  write({step:'computed active Pick ready'});await barrier('pick-ready')
  await click(ready,30,15)
  await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.request===ready.request&&o.status==='noHit'},'non-emitted Point denied by ordinary active Pick')
  if(coldRead){
    const noHits=async()=> (await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='referencePickStatus'&&o.request===ready.request&&o.status==='noHit').length
    for(const [x,y] of [[20,8],[25,10]]){
      const before=await noHits();await click(ready,x,y)
      await until(async()=>await noHits()>before,'cold target denied by ordinary active Pick')
    }
  }
  assert.equal(doc.getText(),original);write({step:'computed Pick rejected'})
  await click(ready,34,16)
  await confirmPick(ready)
  const picked=original.slice(0,at)+'target'+original.slice(at+1)
  await until(()=>doc.getText()===picked,'ordinary visible Point exact Pick')
  const pickedView=await renderedAfter(view.generation)
  if(privateRead){assert.equal(pickedView.selectiveNativeCalls,8);assert.ok((await cmd('nuinuiCAD.testTsCanvasHistory')).find(o=>o.type==='referencePickVerified'&&o.selectiveVerified===true))}
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===original)
  await cmd('nuinuiCAD.openCanvas');await until(canvasActive,'computed native Undo reopen')
  view=await until(async()=>{const o=await observation();return o?.type==='rendered'&&o.geometry?.find(g=>g.path.join('.')==='consumer')?.end.x===10?o:undefined},'computed Undo exact render')
  await click(view,0,0)
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='anchor'},'restore computed prior anchor')
  write({step:'computed visible Pick and Undo'})
  await reveal(coldRead?'coldPoint':'hidden');write({step:'computed reveal escape'});await barrier('escape')
  await cmd('nuinuiCAD.goToSourceDefinitionFromCanvasShortcut')
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection)==='point(0,0)','computed Escape preserves ordinary anchor F12')
  await reveal(coldRead?'coldOffset':privateRead?'hiddenOffset':'hiddenCurve');write({step:'computed reveal revision'});await barrier('revision')
  const changed=original.replace('offset(anchor,15,25)','offset(anchor,16,26)')
  await replace(doc,changed)
  view=await renderedAfter(view.generation);assert.ok(!view.diagnostic)
  write({step:'computed revision cleared'});await barrier('revision-cleared')
  assert.equal(view.geometry.find(g=>g.path.join('.')==='shown').point.x,privateRead?16:15)
  if(privateRead)assert.equal(view.selectiveNativeCalls,9)
  assert.equal(doc.getText(),changed)
  await cmd('workbench.action.closeAllEditors')
  if(privateRead)await cmd('nuinuiCAD.testTsSelectiveRead',false)
  write({step:'computed overlay Reveal, noHit, exact visible Pick and Undo, Escape/revision dismissal PASS',privateRead,coldRead})
}
const testLayerPanel=async()=>{
  const priorTabs=vscode.window.tabGroups.all.flatMap(group=>group.tabs).filter(tab=>tab.input?.viewType?.endsWith('nuinuiCAD.tsCanvas'))
  if(priorTabs.length)assert.equal(await vscode.window.tabGroups.close(priorTabs),true)
  await until(()=>panels('nuinuiCAD.tsCanvas')===0,'older synthetic panels closed')
  const doc=await open('layer-panel.ts'),original=doc.getText();let version=doc.version
  await cmd('nuinuiCAD.openCanvas')
  const view=await until(async()=>{const o=await observation();if(o?.type==='rendered'&&o.diagnostic)throw Error(o.diagnostic);return o?.type==='rendered'&&o.geometry?.some(g=>g.path.join('.')==='left.edge')?o:undefined},'Layer Panel accepted geometry')
  await until(canvasActive,'Layer Panel current Canvas')
  const barrier=name=>until(()=>fs.existsSync(path.join(root,'layer-panel-'+name)),'actual Layer UI '+name)
  const hit=()=>cmd('nuinuiCAD.testTsCanvasInput',{action:'click',x:view.size.width/2+view.viewport.panX+10*view.viewport.zoom,y:view.size.height/2+view.viewport.panY})
  await hit()
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='left.edge'},'visible Layer line hit')
  let renders=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='rendered').length
  write({step:'layer panel ready',view:{viewport:view.viewport,size:view.size}})
  await barrier('group-hidden')
  assert.equal((await cmd('nuinuiCAD.testTsCanvasCommandContext')).clearSelection,false)
  await hit()
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path===null},'hidden Layer edge not hit')
  assert.equal((await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='rendered').length,renders,'initial Layer toggles do not evaluate')
  // Accept a different geometry revision while the Layer is hidden, then
  // restore it. Turning the Layer on must still have its canonical fill.
  await replace(doc,original.replace('point(20,40)','point(22,40)'))
  const changed=await renderedAfter(view.generation)
  assert.equal(changed.geometry.find(g=>g.path.join('.')==='baseline').end.x,22)
  await replace(doc,original)
  const restored=await renderedAfter(changed.generation)
  assert.deepEqual(restored.geometry,view.geometry)
  version=doc.version
  renders=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='rendered').length
  write({step:'layer hidden hit rejected'})
  await barrier('reset')
  assert.equal((await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='rendered').length,renders,'Layer toggles produce no new evaluation')
  assert.equal(doc.version,version);assert.equal(doc.getText(),original)
  write({step:'layer panel source navigation ready'})
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection).includes('layer("cut")'),'current Layer definition location')
  await cmd('workbench.action.focusSecondEditorGroup');await until(canvasActive,'existing Layer Canvas focus restored')
  write({step:'layer panel definition current'})
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection).startsWith('inLayer('),'current Layer assignment location')
  assert.equal(doc.version,version);assert.equal(doc.getText(),original)
  await cmd('workbench.action.focusSecondEditorGroup');await until(canvasActive,'Layer Canvas focus after assignment')
  const rootAt=original.lastIndexOf('layer("cut")'),rootPosition=doc.positionAt(rootAt)
  write({step:'layer panel assignment current',rootLabel:'layer-panel.ts:'+(rootPosition.line+1)+':'+(rootPosition.character+1)})
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection).includes('layer("cut")')&&doc.offsetAt(vscode.window.activeTextEditor.selection.start)===rootAt,'distinct root Layer chosen from name group')
  assert.equal(doc.version,version);assert.equal(doc.getText(),original)
  await cmd('workbench.action.focusSecondEditorGroup');await until(canvasActive,'Layer Canvas focus after group definition')
  write({step:'layer hidden reveal ready'});await barrier('reveal-hide')
  const source=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const expression='segment(point(0,60),point(20,60))',at=original.indexOf(expression)
  source.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at+expression.length))
  await cmd('nuinuiCAD.revealInCanvas')
  await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.temporaryPaths?.some(path=>path.join('.')==='third')&&o.selectedPaths?.length===0},'actual hidden Layer temporary Reveal, no selection')
  await until(canvasActive,'hidden Layer Reveal active')
  write({step:'layer hidden reveal visible'});await barrier('reveal-cleared')
  assert.equal(doc.version,version);assert.equal(doc.getText(),original)
  const pointSource=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const pointAt=original.indexOf('hiddenPoint=point(5,65)')
  assert.ok(pointAt>=0)
  pointSource.selection=new vscode.Selection(doc.positionAt(pointAt),doc.positionAt(pointAt+'hiddenPoint'.length))
  await cmd('nuinuiCAD.revealInCanvas')
  await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.temporaryPaths?.some(path=>path.join('.')==='hiddenPoint')&&o.selectedPaths?.length===0},'actual hidden Layer Point temporary Reveal, no selection')
  await until(canvasActive,'hidden Layer Point Reveal active')
  write({step:'layer hidden point reveal visible'});await barrier('reveal-point-cleared')
  assert.equal(doc.version,version);assert.equal(doc.getText(),original)
  assert.equal((await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='rendered').length,renders,'Layer-hidden Point and line Reveal do not reevaluate')
  write({step:'Layer panel visibility, selection, focus and source navigation PASS'})
}

const testNestedRecord=async()=>{
  const doc=await open('nested-record.ts'),original=doc.getText()
  const selectReturn=async()=>{
    const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    const at=doc.getText().indexOf('return {cutting')+8
    editor.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at))
    await cmd('nuinuiCAD.openCanvas');await until(canvasActive,'named record Canvas focused')
  }
  const click=(v,x,y)=>cmd('nuinuiCAD.testTsCanvasInput',{action:'click',x:v.size.width/2+v.viewport.panX+x*v.viewport.zoom,y:v.size.height/2+v.viewport.panY-y*v.viewport.zoom})
  const geometry=(v,name)=>v.geometry.find(g=>g.path.join('.')===name)
  await selectReturn()
  let view=await renderedAfter(0);assert.ok(!view.diagnostic,view.diagnostic)
  if(['styleNested','layerNested'].includes(process.env.NUI_TS_CANVAS_TEST_SCENARIO)){
    write({step:'style pixels ready',view:{viewport:view.viewport,size:view.size}})
    await until(()=>fs.existsSync(path.join(root,'style-pixels-verified')),'actual Canvas Style colors')
  }
  await click(view,20,0)
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='cutting.outline.top'},'direct literal Path hit')
  await cmd('nuinuiCAD.copyCanvasReference')
  await until(async()=>{const h=await cmd('nuinuiCAD.testTsCanvasHistory');return h.find(o=>o.type==='referenceCopyResult'&&o.expression==='cutting.outline.top')},'direct nested generic Copy')
  await until(canvasActive,'nested F12 focus');await cmd('nuinuiCAD.goToSourceDefinitionFromCanvasShortcut')
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection)==='segment(point(10,0),point(30,0))','nested producer F12')
  await cmd('nuinuiCAD.revealInCanvas')
  await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths?.some(p=>p.join('.')==='cutting.outline.top')},'nested producer Reveal')
  const source=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const at=original.indexOf('consumer=segment(a,b)')+'consumer=segment(a,'.length
  source.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at+1))
  await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'nested endpoint Pick focus')
  const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'nested Pick ready')
  await click(ready,30,0)
  await confirmPick(ready)
  const updated=original.slice(0,at)+'cutting.outline.top.end'+original.slice(at+1)
  await until(()=>doc.getText()===updated,'exact nested endpoint write')
  view=await renderedAfter(view.generation);assert.deepEqual(geometry(view,'consumer').end,{x:30,y:0})
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===original)
  await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===updated)
  await selectReturn()
  view=await until(async()=>{const o=await observation();return o?.type==='rendered'&&geometry(o,'consumer')?.end.x===30?o:undefined},'current nested render')
  await click(view,20,30)
  write({step:'nested public overlapping instances'})
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='other.cutting.outline.top'},'second coincident public Part selected')
  await cmd('nuinuiCAD.copyCanvasReference')
  await until(async()=>{const h=await cmd('nuinuiCAD.testTsCanvasHistory');return h.find(o=>o.type==='referenceCopyResult'&&o.expression==='other.cutting.outline.top')},'second nested public Copy')
  await until(canvasActive,'imported nested F12 focus');await cmd('nuinuiCAD.goToSourceDefinitionFromCanvasShortcut')
  await until(()=>vscode.window.activeTextEditor?.document.fileName.endsWith('nested-piece.ts')&&vscode.window.activeTextEditor.document.getText(vscode.window.activeTextEditor.selection)==='segment(point(10,30),point(30,30))','imported nested producer F12')
  write({step:'nested literal Copy/Pick/F12/Reveal/UndoRedo and coincident public instance Copy/F12 PASS'})
  await cmd('workbench.action.closeAllEditors')
  // A standalone ordinary preview exercises the existing certified numeric
  // path: no new edit authority from an explicit/public Part or demand mode.
  const numeric=await open('nested-numeric.ts'),initial=numeric.getText(),version=numeric.version
  await cmd('nuinuiCAD.openCanvas');let frame=await renderedAfter(0);assert.ok(!frame.diagnostic)
  const tip=geometry(frame,'box.notches.tip').point
  const pointer=(dx=0,dy=0)=>({x:frame.size.width/2+frame.viewport.panX+(tip.x+dx)*frame.viewport.zoom,y:frame.size.height/2+frame.viewport.panY-(tip.y+dy)*frame.viewport.zoom})
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragStart',...pointer()})
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragMove',...pointer(2,-2)})
  const moved=await until(async()=>{const o=await observation();return o?.type==='numericDragFrame'?o:undefined},'nested direct numeric transient frame')
  assert.equal(numeric.version,version);assert.equal(numeric.getText(),initial)
  const actual=moved.geometry.find(g=>g.path.join('.')==='box.notches.tip').point
  assert.ok(Math.abs(actual.x-14)<1e-8&&Math.abs(actual.y-8)<1e-8)
  const dragged=initial.replace('point(12, 10)',`point(${actual.x}, ${actual.y})`)
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'dragEnd',...pointer(2,-2)})
  await until(()=>numeric.getText()===dragged,'nested direct one native drag write')
  assert.equal(numeric.version,version+1)
  frame=await renderedAfter(frame.generation)
  assert.deepEqual(geometry(frame,'box.notches.tip').point,actual)
  const stepEditor=await vscode.window.showTextDocument(numeric,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const yOffset=dragged.indexOf(`point(${actual.x}, ${actual.y})`)+`point(${actual.x}, `.length
  stepEditor.selection=new vscode.Selection(numeric.positionAt(yOffset),numeric.positionAt(yOffset+String(actual.y).length))
  const stepped=dragged.replace(`point(${actual.x}, ${actual.y})`,`point(${actual.x}, ${actual.y+1})`)
  const stepVersion=numeric.version
  await cmd('nuinuiCAD.testTsCanvasCertifiedStep',1)
  await until(()=>numeric.getText()===stepped,'nested direct Step')
  assert.equal(numeric.version,stepVersion+1)
  await sourceUndoOrRedo(numeric,'undo',()=>numeric.getText()===dragged)
  await sourceUndoOrRedo(numeric,'undo',()=>numeric.getText()===initial)
  await sourceUndoOrRedo(numeric,'redo',()=>numeric.getText()===dragged)
  await sourceUndoOrRedo(numeric,'redo',()=>numeric.getText()===stepped)
  write({step:'nested ordinary direct point drag/Step/UndoRedo PASS'})
  await cmd('workbench.action.closeAllEditors')
}
const testCopyIdentity=async()=>{
  const doc=await open('copy-identity.ts'),original=doc.getText()
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const ret=original.indexOf('return {original')+8
  editor.selection=new vscode.Selection(doc.positionAt(ret),doc.positionAt(ret))
  await cmd('nuinuiCAD.openCanvas')
  let view=await renderedAfter(0),text=original
  const geometry=(v,name)=>v.geometry.find(g=>g.path.join('.')===name)
  assert.ok(!view.diagnostic)
  assert.deepEqual(geometry(view,'first.edge').start,{x:20,y:0})
  assert.deepEqual(geometry(view,'second.edge').start,{x:20,y:0})
  const click=(v,x,y)=>cmd('nuinuiCAD.testTsCanvasInput',{action:'click',x:v.size.width/2+v.viewport.panX+x*v.viewport.zoom,y:v.size.height/2+v.viewport.panY-y*v.viewport.zoom})
  await click(view,22.5,0)
  write({step:'copy identity ordinary overlap'})
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='second.edge'?o:undefined},'second actual overlapping copy selected')
  await cmd('nuinuiCAD.copyCanvasReference')
  await until(async()=>{const h=await cmd('nuinuiCAD.testTsCanvasHistory');return h.find(o=>o.type==='referenceCopyResult'&&o.expression==='second.edge')},'second actual overlapping copy expression')
  await until(canvasActive,'independent copy F12 focus');await cmd('nuinuiCAD.goToSourceDefinitionFromCanvasShortcut')
  const second=original.indexOf('transform(original,{from,to})',original.indexOf('const second='))
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.offsetAt(vscode.window.activeTextEditor.selection.start)===second,'F12 second producer not coincident first')
  await cmd('nuinuiCAD.revealInCanvas')
  await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths?.some(p=>p.join('.')==='second.edge')?o:undefined},'Reveal second actual copy')
  for(const [prefix,operand,replacement,x,marker,consumer] of [
    ['consumer=segment(base,','end','second.edge.end',25,'copy identity independent endpoint overlap','consumer'],
    ['other=segment(base,','otherEnd','batch.right.edge.end',45,'copy identity aggregate endpoint overlap','other']
  ]){
    const source=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    const at=text.indexOf(prefix+operand)+prefix.length
    assert.ok(at>=prefix.length&&text.slice(at,at+operand.length)===operand)
    source.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at+operand.length))
    await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'overlap endpoint Pick focus')
    const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'overlap endpoint Pick ready')
    await click(ready,x,0);write({step:marker})
    text=text.slice(0,at)+replacement+text.slice(at+operand.length)
    await until(()=>doc.getText()===text,'overlap exact selected endpoint reference')
    view=await renderedAfter(view.generation);assert.ok(!view.diagnostic)
    assert.deepEqual(geometry(view,consumer).end,{x,y:0})
  }
  assert.deepEqual(geometry(view,'original.edge').start,{x:0,y:0})
  assert.equal(doc.getText(),text)
  write({step:'independent overlapping copies and same-call distinct aggregate members Copy/Pick/F12/Reveal PASS'})
  await cmd('workbench.action.closeAllEditors')
}
const testAggregateTransform=async()=>{
  const doc=await open('aggregate-transform.ts'),original=doc.getText()
  await cmd('nuinuiCAD.openCanvas')
  let view=await renderedAfter(0)
  assert.ok(!view.diagnostic)
  const geometry=(v,name)=>v.geometry.find(g=>g.path.join('.')===name)
  assert.deepEqual(geometry(view,'moved.right.tip').point,{x:27,y:10})
  assert.deepEqual(geometry(view,'moved.right.edge').start,{x:20,y:10})
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const at=original.indexOf('segment(base,end)')+'segment(base,'.length
  editor.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at+3))
  await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'aggregate member Pick focus')
  const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'aggregate member reference ready')
  const click=(v,x,y)=>cmd('nuinuiCAD.testTsCanvasInput',{action:'click',x:v.size.width/2+v.viewport.panX+x*v.viewport.zoom,y:v.size.height/2+v.viewport.panY-y*v.viewport.zoom})
  await click(ready,27,10)
  await confirmPick(ready)
  const updated=original.slice(0,at)+'moved.right.tip'+original.slice(at+3)
  await until(()=>doc.getText()===updated,'aggregate member exact Pick')
  view=await renderedAfter(view.generation);assert.ok(!view.diagnostic)
  assert.deepEqual(geometry(view,'consumer').end,{x:27,y:10})
  const sourceEditor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const ret=updated.indexOf('return {left')+8
  sourceEditor.selection=new vscode.Selection(doc.positionAt(ret),doc.positionAt(ret))
  await cmd('nuinuiCAD.openCanvas');await until(canvasActive,'aggregate current Canvas')
  const current=await until(async()=>{const o=await observation();return o?.type==='rendered'&&geometry(o,'consumer')?.end?.x===27?o:undefined},'aggregate current render')
  await click(current,22.5,10)
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='moved.right.edge'?o:undefined},'derived Path actual hit')
  await cmd('nuinuiCAD.copyCanvasReference')
  await until(async()=>{const h=await cmd('nuinuiCAD.testTsCanvasHistory');return h.find(o=>o.type==='referenceCopyResult'&&o.expression==='moved.right.edge')},'derived Path copy exact member')
  await until(canvasActive,'aggregate F12 focus');await cmd('nuinuiCAD.goToSourceDefinitionFromCanvasShortcut')
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection)==='transform({left,right},{from:point(0,0),to:point(20,0)})','derived Path F12 actual aggregate call')
  await cmd('nuinuiCAD.revealInCanvas')
  await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths?.some(p=>p.join('.')==='moved.right.edge')?o:undefined},'derived Path exact Reveal')
  assert.equal(doc.getText(),updated)
  write({step:'actual derived Part member Pick, Copy, F12 and Reveal PASS',passGeometry:true,passSource:true})
  await cmd('workbench.action.closeAllEditors')
}
const testBetween=async()=>{
  const doc=await open('between.ts'),original=doc.getText()
  await cmd('nuinuiCAD.openCanvas')
  const first=await renderedAfter(0);assert.ok(!first.diagnostic)
  const mid=view=>view.geometry.find(g=>g.path.join('.')==='mid').point
  assert.deepEqual(mid(first),{x:10,y:0})
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const slot=original.indexOf('between(a,b')+'between(a,'.length
  editor.selection=new vscode.Selection(doc.positionAt(slot),doc.positionAt(slot+1))
  await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'between input Canvas focus')
  const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'between Point slot ready')
  const click=(view,x,y)=>cmd('nuinuiCAD.testTsCanvasInput',{action:'click',x:view.size.width/2+view.viewport.panX+x*view.viewport.zoom,y:view.size.height/2+view.viewport.panY-y*view.viewport.zoom})
  await click(ready,30,10)
  await confirmPick(ready)
  const updated=original.replace('between(a,b,','between(a,alternative,')
  await until(()=>doc.getText()===updated,'between exact input Pick')
  const next=await renderedAfter(first.generation);assert.ok(!next.diagnostic);assert.deepEqual(mid(next),{x:15,y:5})
  const useEditor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const at=updated.indexOf('return {')+8
  useEditor.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at))
  await cmd('nuinuiCAD.openCanvas');await until(canvasActive,'between current Canvas')
  const displayed=await until(async()=>{const o=await observation();return o?.type==='rendered'&&o.geometry?.find(g=>g.path.join('.')==='mid')?.point?.x===15&&o.geometry?.find(g=>g.path.join('.')==='mid')?.point?.y===5?o:undefined},'current between geometry')
  await click(displayed,15,5)
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='mid'?o:undefined},'between actual point hit')
  await cmd('nuinuiCAD.copyCanvasReference')
  const copied=await until(async()=>{const h=await cmd('nuinuiCAD.testTsCanvasHistory');return h.find(o=>o.type==='referenceCopyResult'&&o.expression==='mid')},'between actual reference Copy')
  await until(canvasActive,'between F12 focus');await cmd('nuinuiCAD.goToSourceDefinitionFromCanvasShortcut')
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection)==='between(a,alternative,{ratio:.5})','between F12 actual call')
  await cmd('nuinuiCAD.revealInCanvas')
  const revealed=await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths?.some(p=>p.join('.')==='mid')?o:undefined},'between exact Reveal')
  assert.equal(doc.getText(),updated)
  write({step:'native between point input Pick, exact Copy/F12/Reveal',copied,revealed,passGeometry:true,passSource:true})
  await cmd('workbench.action.closeAllEditors')
}
const testTangentOffset=async()=>{
  const doc=await open('tangent-offset.ts'),original=doc.getText()
  await cmd('nuinuiCAD.openCanvas')
  const first=await renderedAfter(0);assert.ok(!first.diagnostic)
  const check=(rendered,x,y)=>{
    const p=rendered.geometry.find(g=>g.path.join('.')==='displaced').point
    assert.ok(Math.abs(p.x-x)<1e-9&&Math.abs(p.y-y)<1e-9,JSON.stringify(p))
  }
  check(first,5+Math.SQRT2,Math.SQRT2)
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const slot=original.indexOf('tangentOffset(line,base')+'tangentOffset(li'.length
  editor.selection=new vscode.Selection(doc.positionAt(slot),doc.positionAt(slot))
  await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'offset Path pick Canvas')
  const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'offset input ready')
  const click=async(view,x,y)=>cmd('nuinuiCAD.testTsCanvasInput',{action:'click',x:view.size.width/2+view.viewport.panX+x*view.viewport.zoom,y:view.size.height/2+view.viewport.panY-y*view.viewport.zoom})
  await click(ready,5,3)
  await confirmPick(ready)
  await until(()=>doc.getText().includes('tangentOffset(alternative,base,{distance:2,angle:45})'),'selected new Path written')
  const next=await renderedAfter(first.generation);assert.ok(!next.diagnostic)
  check(next,5-Math.SQRT2,Math.SQRT2)
  const text=doc.getText(),source=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const pos=text.indexOf('return {')+8;source.selection=new vscode.Selection(doc.positionAt(pos),doc.positionAt(pos))
  await cmd('nuinuiCAD.openCanvas');await until(canvasActive,'offset Canvas focus')
  const displayed=await until(async()=>{const o=await observation();return o?.type==='rendered'&&o.geometry?.find(g=>g.path.join('.')==='displaced')?.point?.x<5?o:undefined},'current offset Canvas')
  await click(displayed,5-Math.SQRT2,Math.SQRT2)
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='displaced'?o:undefined},'actual displaced Point hit')
  await cmd('nuinuiCAD.copyCanvasReference')
  const copied=await until(async()=>{const h=await cmd('nuinuiCAD.testTsCanvasHistory');return h.find(o=>o.type==='referenceCopyResult')},'offset copy')
  assert.equal(copied.expression,'displaced')
  await until(canvasActive,'offset F12');await cmd('nuinuiCAD.goToSourceDefinitionFromCanvasShortcut')
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection)==='tangentOffset(alternative,base,{distance:2,angle:45})','offset F12 source')
  await cmd('nuinuiCAD.revealInCanvas')
  const revealed=await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths?.some(p=>p.join('.')==='displaced')?o:undefined},'offset Reveal')
  write({step:'native tangent offset actual Path repick, Point hit, Copy/F12/Reveal',copied,revealed})
  await cmd('workbench.action.closeAllEditors')
}
const testCommonTangent=async()=>{
  const doc=await open('common-tangent.ts'),original=doc.getText()
  await cmd('nuinuiCAD.openCanvas')
  const first=await renderedAfter(0);assert.ok(!first.diagnostic)
  assert.deepEqual(first.geometry.find(g=>g.path.join('.')==='tangent').end,{x:20,y:5})
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const slot=original.indexOf('commonTangent(first,second')+'commonTangent(first,sec'.length
  editor.selection=new vscode.Selection(doc.positionAt(slot),doc.positionAt(slot))
  await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'tangent Path pick Canvas')
  const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'tangent input ready')
  const click=async(view,x,y)=>cmd('nuinuiCAD.testTsCanvasInput',{action:'click',x:view.size.width/2+view.viewport.panX+x*view.viewport.zoom,y:view.size.height/2+view.viewport.panY-y*view.viewport.zoom})
  await click(ready,30+5*Math.SQRT1_2,5*Math.SQRT1_2)
  await confirmPick(ready)
  await until(()=>doc.getText().includes("commonTangent(first,alternative,{kind:'external',side:'left'})"),'selected arc written')
  const next=await renderedAfter(first.generation);assert.ok(!next.diagnostic)
  assert.deepEqual(next.geometry.find(g=>g.path.join('.')==='tangent').end,{x:30,y:5})
  const text=doc.getText(),source=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const pos=text.indexOf('return {')+8;source.selection=new vscode.Selection(doc.positionAt(pos),doc.positionAt(pos))
  await cmd('nuinuiCAD.openCanvas');await until(canvasActive,'tangent Canvas focus')
  const displayed=await until(async()=>{const o=await observation();return o?.type==='rendered'&&o.geometry?.find(g=>g.path.join('.')==='tangent')?.end?.x===30?o:undefined},'current tangent Canvas')
  await click(displayed,12,5)
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='tangent'?o:undefined},'actual tangent hit')
  await cmd('nuinuiCAD.copyCanvasReference')
  const copied=await until(async()=>{const h=await cmd('nuinuiCAD.testTsCanvasHistory');return h.find(o=>o.type==='referenceCopyResult')},'tangent copy')
  assert.equal(copied.expression,'tangent')
  await until(canvasActive,'tangent F12');await cmd('nuinuiCAD.goToSourceDefinitionFromCanvasShortcut')
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection)==="commonTangent(first,alternative,{kind:'external',side:'left'})",'tangent F12 source')
  await cmd('nuinuiCAD.revealInCanvas')
  const revealed=await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths?.some(p=>p.join('.')==='tangent')?o:undefined},'tangent Reveal')
  write({step:'actual common tangent arc pick, hit, Copy, F12 and Reveal',copied,revealed})
  await cmd('workbench.action.closeAllEditors')
}
const testIntersection=async()=>{
  const doc=await open('intersection.ts'),original=doc.getText()
  await cmd('nuinuiCAD.openCanvas')
  const first=await renderedAfter(0);assert.ok(!first.diagnostic,first.diagnostic)
  assert.deepEqual(first.geometry.find(g=>g.path.join('.')==='crossing').point,{x:5,y:0})
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const boolStart=original.indexOf('extensions:false')+'extensions:'.length
  editor.selection=new vscode.Selection(doc.positionAt(boolStart),doc.positionAt(boolStart+5))
  write({step:'intersection extensions quickpick ready'});await cmd('nuinuiCAD.showEvaluationResult')
  const inspected=await until(async()=>{const h=await cmd('nuinuiCAD.testTsCanvasHistory');return h.find(o=>o.type==='inspectionCopied')},'actual intersection boolean report')
  assert.equal(inspected.copy,'false');assert.equal(doc.getText(),original)
  const slot=original.indexOf('intersection(line,vertical')+'intersection(line,ver'.length
  editor.selection=new vscode.Selection(doc.positionAt(slot),doc.positionAt(slot))
  await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'intersection Path pick Canvas')
  const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'actual intersection input ready')
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'click',x:ready.size.width/2+ready.viewport.panX+8*ready.viewport.zoom,y:ready.size.height/2+ready.viewport.panY+4*ready.viewport.zoom})
  await confirmPick(ready)
  await until(()=>doc.getText().includes('intersection(line,alternative,{index:0,extensions:false})'),'actual selected second Path written')
  const second=await renderedAfter(first.generation);assert.ok(!second.diagnostic)
  assert.deepEqual(second.geometry.find(g=>g.path.join('.')==='crossing').point,{x:8,y:0})
  assert.deepEqual(second.geometry.find(g=>g.path.join('.')==='dependent').point,{x:10,y:3})
  const text=doc.getText(),source=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const pos=text.indexOf('return {')+8;source.selection=new vscode.Selection(doc.positionAt(pos),doc.positionAt(pos))
  await cmd('nuinuiCAD.openCanvas');await until(canvasActive,'intersection Canvas focus')
  const displayed=await until(async()=>{const o=await observation();return o?.type==='rendered'&&o.geometry?.find(g=>g.path.join('.')==='crossing')?.point?.x===8?o:undefined},'current intersection Canvas')
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'click',x:displayed.size.width/2+displayed.viewport.panX+8*displayed.viewport.zoom,y:displayed.size.height/2+displayed.viewport.panY})
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'confirmOverlap',x:0,y:0})
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='crossing'?o:undefined},'actual native intersection hit')
  await cmd('nuinuiCAD.copyCanvasReference')
  const copied=await until(async()=>{const h=await cmd('nuinuiCAD.testTsCanvasHistory');return h.find(o=>o.type==='referenceCopyResult')},'intersection Point reference copy')
  assert.equal(copied.expression,'crossing')
  await until(canvasActive,'intersection F12 Canvas focus');await cmd('nuinuiCAD.goToSourceDefinitionFromCanvasShortcut')
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection)==='intersection(line,alternative,{index:0,extensions:false})','intersection F12 source')
  write({step:'actual native intersection Path repick, boolean copy, Point hit/Copy/F12 and dependent redraw',copied,inspected})
  await cmd('workbench.action.closeAllEditors')
}
const testPathPick=async()=>{
  const doc=await open('path-pick.ts')
  const insertSnippet=async text=>{
    const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preview:false})
    const at=doc.positionAt(doc.getText().indexOf('  return {'))
    assert.ok(await editor.insertSnippet(new vscode.SnippetString(text),new vscode.Range(at,at),{keepWhitespace:true}))
    await until(()=>vscode.window.activeTextEditor===editor&&doc.getText(editor.selection)===' ','native selected placeholder')
    return editor
  }
  const lengthSnippet='  const freshLength=pathDistance(${1: },a,${2: })\n'
  // A first Worker result overtaken by the snippet never became a
  // displayed drawing. It cannot authorize a Pick, even after release.
  const original=doc.getText()
  await cmd('nuinuiCAD.testTsCanvasHold',true)
  try{
    await cmd('nuinuiCAD.openCanvas')
    await until(async()=>(await observation())?.type==='candidate','first drawing awaiting acceptance')
    await insertSnippet(lengthSnippet)
  }finally{await cmd('nuinuiCAD.testTsCanvasHold',false)}
  const unavailable=await renderedAfter(0)
  assert.ok(unavailable.diagnostic);assert.deepEqual(unavailable.paths,[])
  const incomplete=doc.getText()
  await cmd('nuinuiCAD.pickReferenceFromCanvas')
  assert.equal(vscode.window.activeTextEditor?.document,doc)
  assert.equal(doc.getText(),incomplete)
  await cmd('undo');await until(()=>doc.getText()===original,'restore source for first drawing')
  let view=await renderedAfter(unavailable.generation);assert.ok(!view.diagnostic,view.diagnostic)
  const shape=(name)=>view.geometry.find(g=>g.path.join('.')===name)
  const select=async(marker,delta=0)=>{
    const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preview:false})
    const pos=doc.getText().indexOf(marker)+marker.length+delta
    assert.ok(pos>=marker.length)
    editor.selection=new vscode.Selection(doc.positionAt(pos),doc.positionAt(pos))
    return editor
  }
  const ready=async()=>{
    await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'Path pick Canvas focus')
    const current=vscode.window.tabGroups.activeTabGroup.activeTab?.input
    if(current instanceof vscode.TabInputCustom){
      const owners=vscode.window.tabGroups.all.flatMap(group=>group.tabs).filter(tab=>tab.input instanceof vscode.TabInputCustom&&tab.input.viewType==='nuinuiCAD.tsCanvas'&&tab.input.uri.toString()===doc.uri.toString())
      assert.equal(owners.length,1,'native Pick focuses the existing exact Canvas tab, not a second Source-group tab')
    }
    return until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'typed reference slot ready')
  }
  const click=async(r,x=5,y=5)=>cmd('nuinuiCAD.testTsCanvasInput',{action:'click',x:r.size.width/2+r.viewport.panX+x*r.viewport.zoom,y:r.size.height/2+r.viewport.panY-y*r.viewport.zoom})
  const pick=async(expect,x=5,y=5,final=true)=>{
    const r=await ready(),original=doc.getText();await click(r,x,y)
    await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.request===r.request&&o.status==='staged'},'click stages the reference')
    assert.equal(doc.getText(),original)
    await confirmPick(r)
    try{await until(()=>doc.getText().includes(expect),'actual typed Pick write '+expect)}
    catch(e){write({step:'Path pick failure',text:doc.getText(),history:(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type.startsWith('referencePick'))});throw e}
    await until(()=>vscode.window.activeTextEditor?.document===doc,'native Source after verified Path pick')
    if(final){view=await renderedAfter(view.generation);assert.ok(!view.diagnostic,view.diagnostic)}
    return r
  }
  const canvasFrames=async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='rendered'||o.type==='referenceDraftDisplay')
  const draft=async()=>{
    const d=await until(async()=>{const o=await observation();return o?.type==='referenceDraftDisplay'&&o.predecessor===view.generation?o:undefined},'exact provisional Path draft display')
    assert.deepEqual(d.geometry,view.geometry)
    assert.match(d.status,/Draft.*previous Canvas.*Option\+Enter/)
    const frames=await canvasFrames()
    assert.deepEqual(frames.slice(0,closedFrames.length),closedFrames,'closed Canvas history remains intact')
    const live=frames.slice(closedFrames.length)
    assert.ok(live.some(o=>o.type==='referenceDraftDisplay'&&o.generation===d.generation&&o.predecessor===view.generation),'draft belongs to the reopened Canvas')
    assert.ok(!live.some(o=>o.type==='rendered'&&o.generation===d.generation),'no placeholder execution')
    return d
  }
  // Occupied Path slot, wrong Point and cancellation, then real native Undo/Redo.
  await select('path:li')
  const before=doc.getText(),wrong=await ready()
  await click(wrong,30,30)
  const rejected=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.request===wrong.request&&(o.status==='noHit'||o.status==='finished')?o:undefined},'wrong Point rejected for Path')
  assert.equal(doc.getText(),before)
  if(rejected.status==='noHit')await cmd('nuinuiCAD.testTsCanvasInput',{action:'cancel',x:0,y:0})
  await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.request===wrong.request&&o.status==='finished'?o:undefined},'Path Pick cancelled')
  // Leaving Pick restores the original fit, without the temporary controls inset.
  await click(view)
  const ordinary=await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='other'?o:undefined},'ordinary selection after cancellation')
  assert.deepEqual(ordinary.viewport,view.viewport)
  assert.equal(doc.getText(),before)
  await select('path:li')
  await pick('path:other,ratio:.25')
  const namedPoint=shape('named').point
  assert.ok(Math.abs(namedPoint.x)<1e-9&&Math.abs(namedPoint.y-(10+10*Math.SQRT2)/4)<1e-9)
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===before)
  await cmd('nuinuiCAD.openCanvas');view=await until(async()=>{const o=await observation();return o?.type==='rendered'&&o.geometry?.find(g=>g.path.join('.')==='named')?.point?.x===2.5?o:undefined},'actual Path Undo reevaluation')
  assert.deepEqual(shape('named').point,{x:2.5,y:0})
  await sourceUndoOrRedo(doc,'redo',()=>doc.getText().includes('path:other,ratio:.25'))
  // Native Undo/Redo closes the previous panels. Generations restart in
  // each panel, while the extension test history spans all of them.
  const closedFrames=await canvasFrames()
  await cmd('nuinuiCAD.openCanvas');view=await until(async()=>{const o=await observation();return o?.type==='rendered'&&o.geometry?.find(g=>g.path.join('.')==='named')?.point?.y===namedPoint.y?o:undefined},'actual Path Redo reevaluation')
  assert.deepEqual(shape('named').point,namedPoint)
  // Actual accessible array member and a same-named line inside another
  // part must insert the correct TypeScript expressions, not display names.
  await select('arrayPick=onLine(li')
  await pick('arrayPick=onLine(pathList[0]!,1.5)',20,5)
  assert.deepEqual(shape('arrayPick').point,{x:20,y:1.5})
  await select('partPick=onLine(li')
  await pick('partPick=onLine(front.line,{distance:2})',25,20)
  assert.deepEqual(shape('partPick').point,{x:22,y:20})
  // Retained exact single erased Path, with comment preserved.
  await replace(doc,doc.getText().replace('/* keep */ line,3','/* keep */ ,3'))
  await select('/* keep */ ');await draft()
  await pick('/* keep */ other,3')
  assert.deepEqual(shape('positional').point,{x:0,y:3})
  // Fresh positional, named and mixed Path slots with actual native snippets.
  const snippet=async text=>{
    const editor=await insertSnippet(text)
    await draft()
    return editor
  }
  const cancelUnwritten=async editor=>{
    const original=doc.getText(),selection=editor.selection
    const started=await ready()
    await cmd('nuinuiCAD.testTsCanvasInput',{action:'cancel',x:0,y:0})
    await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).some(o=>o.type==='referencePickStatus'&&o.request===started.request&&o.status==='finished'),'fresh Path cancellation')
    const source=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preview:false})
    assert.equal(doc.getText(),original)
    assert.ok(source.selection.isEqual(selection))
    return source
  }
  const previous=doc.getText()
  const positional=await snippet('  const freshPos=onLine(${1: },4)\n')
  const inserted=doc.getText()
  const source=await cancelUnwritten(positional)
  // Keep the same Canvas open. Hold publication so even a slow native
  // Undo/Redo cannot accidentally grant a replacement predecessor.
  await cmd('nuinuiCAD.testTsCanvasHold',true)
  try{
    await cmd('undo');await until(()=>doc.getText()===previous,'live Canvas snippet Undo')
    await cmd('redo');await until(()=>doc.getText()===inserted&&doc.getText(source.selection)===' ','live Canvas snippet Redo')
    await draft()
  }finally{await cmd('nuinuiCAD.testTsCanvasHold',false)}
  await pick('freshPos=onLine(other,4)')
  await snippet('  const freshNamed=onLine({path: ${1: },ratio:.25})\n')
  await pick('freshNamed=onLine({path: other,ratio:.25})')
  await snippet('  const freshMixed=onLine(${1: },{distance:5})\n')
  await pick('freshMixed=onLine(other,{distance:5})')
  // New scalar multi-slot snippet must consume Path and Point in the same
  // final execution, not accept a partial synthetic value.
  const lengthEditor=await insertSnippet(lengthSnippet)
  const untouched=doc.getText(),slot=lengthEditor.selection
  write({step:'Native fresh Path shortcut'})
  const native=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'first Option+Enter activates Path Pick')
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).some(o=>o.type==='referencePickStatus'&&o.request===native.request&&o.status==='finished'),'Esc cancels staged Path')
  assert.equal(doc.getText(),untouched)
  const restored=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preview:false})
  assert.ok(restored.selection.isEqual(slot))
  await draft()
  write({step:'Native fresh Path retry'})
  await until(()=>doc.getText().includes('freshLength=pathDistance(other,a, )')&&vscode.window.activeTextEditor?.document===doc,'Canvas menu and Confirm change only the Path slot')
  write({step:'Native fresh Path returned to Source before Tab'})
  await until(()=>{const editor=vscode.window.activeTextEditor;return editor?.document===doc&&doc.getText(editor.selection)===' '&&doc.offsetAt(editor.selection.start)===doc.getText().indexOf('freshLength=pathDistance(other,a, )')+'freshLength=pathDistance(other,a,'.length},'physical Tab moves from Path to exact Point slot')
  write({step:'Native fresh Point shortcut'})
  await until(()=>doc.getText().includes('freshLength=pathDistance(other,a,c)'),'Enter confirms Point')
  view=await renderedAfter(view.generation);assert.ok(!view.diagnostic,view.diagnostic)
  // Existing scalar multi erased roles, actual prior fixed roster preserved.
  await replace(doc,doc.getText().replace('/* scalar */ line,a,/* end */ b','/* scalar */ ,a,/* end */ '))
  await select('/* scalar */ ');await draft()
  await pick('/* scalar */ other,a,/* end */ ',5,5,false)
  await select('/* end */ ')
  await pick('/* scalar */ other,a,/* end */ c',0,10)
  assert.deepEqual(shape('measured').point,{x:10,y:-5})
  const text=doc.getText().replace('  return {','  const freshMeasure=offset(a,freshLength,-10)\n  return {freshPos,freshNamed,freshMixed,freshMeasure,')
  await replace(doc,text);view=await renderedAfter(view.generation)
  assert.deepEqual(shape('freshPos').point,{x:0,y:4})
  assert.deepEqual(shape('freshMixed').point,{x:0,y:5})
  assert.deepEqual(shape('freshNamed').point,namedPoint)
  assert.deepEqual(shape('freshMeasure').point,{x:10,y:-10})
  // A genuine already-computed Path proposal cannot commit after source
  // changes while the verification is held.
  await select('mixed=onLine(li')
  const stale=await ready()
  await cmd('nuinuiCAD.testTsCanvasHoldPick',true)
  await click(stale)
  await confirmPick(stale)
  await until(async()=>{const o=await observation();return o?.type==='referencePickVerified'&&o.request===stale.request?o:undefined},'actual held Path proposal')
  const changed=doc.getText()+'// intervening Path edit\n'
  await replace(doc,changed)
  await cmd('nuinuiCAD.testTsCanvasHoldPick',false)
  view=await renderedAfter(view.generation);assert.ok(!view.diagnostic)
  assert.equal(doc.getText(),changed)
  assert.deepEqual(shape('mixed').point,{x:4,y:0})
  write({step:'actual Path occupied/retained/three native fresh forms and scalar multi-slot Tab/erased proof, wrong kind/cancel/stale and Undo/Redo',view})
  await cmd('workbench.action.closeAllEditors')
}
const testLineDistance=async()=>{
  const doc=await open('line-distance.ts'),original=doc.getText()
  await cmd('nuinuiCAD.openCanvas')
  const first=await renderedAfter(0);assert.ok(!first.diagnostic)
  assert.deepEqual(first.geometry.find(g=>g.path.join('.')==='result').point,{x:13,y:3})
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const expression='lineDistance(p,line)',start=original.indexOf(expression)
  assert.ok(start>=0)
  editor.selection=new vscode.Selection(doc.positionAt(start),doc.positionAt(start+expression.length))
  await until(()=>vscode.window.activeTextEditor===editor&&doc.getText(editor.selection)===expression,'actual line distance selection')
  write({step:'line distance quickpick ready'});await cmd('nuinuiCAD.showEvaluationResult')
  const copied=await until(async()=>{const h=await cmd('nuinuiCAD.testTsCanvasHistory');return h.find(o=>o.type==='inspectionCopied')},'actual line distance result copy')
  assert.equal(copied.copy,'3');assert.equal(doc.getText(),original)
  const slot=start+'lineDistance(p,'.length
  editor.selection=new vscode.Selection(doc.positionAt(slot),doc.positionAt(slot+4))
  await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'line distance Segment Pick focus')
  const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'line distance Segment slot ready')
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'click',x:ready.size.width/2+ready.viewport.panX+20*ready.viewport.zoom,y:ready.size.height/2+ready.viewport.panY-5*ready.viewport.zoom})
  await confirmPick(ready)
  await until(()=>doc.getText()===original.replace(expression,'lineDistance(p,alternative)'),'actual line distance Segment Pick')
  const next=await renderedAfter(first.generation);assert.ok(!next.diagnostic)
  assert.deepEqual(next.geometry.find(g=>g.path.join('.')==='result').point,{x:20,y:3})
  write({step:'native infinite line distance exact result Copy, Segment Pick and dependent geometry',copied,passGeometry:true,passSource:true})
  await cmd('workbench.action.closeAllEditors')
}
const testCommandBoundary=async()=>{
  const plain=await open('plain.ts')
  const state=()=>cmd('nuinuiCAD.testTsCanvasCommandContext')
  assert.deepEqual((await state()).pickSources,[])
  const refusedChord=async(step,receipt)=>{
    const before=(await state()).commandEvents
    write({step})
    await until(()=>fs.existsSync(path.join(root,receipt)),'actual ordinary Source chord')
    await new Promise(resolve=>setTimeout(resolve,150))
    assert.deepEqual((await state()).commandEvents,before,'ordinary TypeScript must not dispatch a CAD chord')
    assert.equal(panels('nuinuiCAD.tsCanvas'),0)
  }
  await until(async()=>{const c=await state();return c.source===plain.uri.toString()&&c.settled&&!c.available&&!c.reveal?c:undefined},'ordinary TypeScript has no CAD open/reveal shortcut target')
  await refusedChord('TS Ordinary chord ready','ordinary-chord-done')
  await cmd('nuinuiCAD.openCanvas')
  assert.equal(panels('nuinuiCAD.tsCanvas'),0)
  const dependency=path.join(root,'availability-dep.ts')
  fs.writeFileSync(path.join(root,'availability.ts'),"import {canvas,definePart,point} from '@nuinuicad/sdk'\nimport {x} from './availability-dep.ts'\nconst Drawing=definePart(()=>({p:point(x,0)}))\nexport const drawing=canvas({draw:()=>Drawing({})})\n")
  const availability=await open('availability.ts')
  const available=expected=>async()=>{const c=await state();return c.source===availability.uri.toString()&&c.settled&&c.available===expected?c:undefined}
  await until(available(false),'missing dependency keeps ordinary Open unavailable')
  fs.writeFileSync(dependency,'export const x=1\n')
  await until(available(true),'creating missing dependency recovers pre-session Open')
  fs.unlinkSync(dependency)
  await until(available(false),'externally removing dependency retires pre-session Open')
  fs.writeFileSync(dependency,'export const x=2\n')
  await until(available(true),'externally restoring dependency recovers pre-session Open')
  assert.equal(panels('nuinuiCAD.tsCanvas'),0)
  // A validated entry remains eligible when inactive, but its dependency
  // must retire the resource receipt even if another file has focus.
  await open('plain.ts')
  assert.ok((await state()).entrySources.includes(availability.uri.toString()))
  fs.unlinkSync(dependency)
  await until(async()=>!(await state()).entrySources.includes(availability.uri.toString()),'inactive dependency invalidates eligible entry')
  fs.writeFileSync(dependency,'export const x=3\n')
  await open('availability.ts')
  await until(available(true),'returning to invalidated entry re-inspects restored graph')
  write({step:'pre-session dependency create/delete/restore and inactive invalidation',pass:true})
  const doc=await open('hand.ts')
  await until(async()=>{const c=await state();return c.source===doc.uri.toString()&&c.settled&&c.available&&!c.reveal?c:undefined},'explicit Canvas entry with no panel')
  await vscode.window.showTextDocument(plain,{viewColumn:vscode.ViewColumn.Two,preview:false,preserveFocus:false})
  await refusedChord('TS Ordinary switch chord ready','ordinary-switch-chord-done')
  assert.ok((await state()).entrySources.includes(doc.uri.toString()),'validated source stays projected while inactive')
  await cmd('workbench.action.focusFirstEditorGroup')
  await until(()=>vscode.window.activeTextEditor?.document===doc,'actual return to eligible Source group')
  // Do not wait for active host availability to settle before pressing the
  // chord. The already validated resource is the native keybinding target.
  const coldEditor=vscode.window.activeTextEditor,coldAt=doc.getText().indexOf('point(24,14)')
  assert.ok(coldEditor&&coldAt>=0);coldEditor.selection=new vscode.Selection(doc.positionAt(coldAt+2),doc.positionAt(coldAt+2))
  const coldBefore=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='revealApplied').length
  write({step:'TS Open chord ready'})
  const first=await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).find(o=>o.type==='rendered'&&o.viewName==='hand'),'cold chord opens actual Canvas');assert.ok(!first.diagnostic)
  await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='revealApplied').slice(coldBefore).some(o=>o.paths.some(p=>p.join('.')==='upper')),'cold chord reveals actual target')
  await until(canvasActive,'cold Reveal activates actual Canvas')
  assert.equal(panels('nuinuiCAD.tsCanvas'),1)
  const {pickSources}=await state()
  assert.ok(pickSources.includes(doc.uri.toString()))
  assert.ok(!pickSources.includes(plain.uri.toString())&&!pickSources.includes(availability.uri.toString()))
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const at=doc.getText().indexOf('point(24,14)')
  assert.ok(at>=0)
  const caret=doc.positionAt(at+2);editor.selection=new vscode.Selection(caret,caret)
  assert.ok((await state()).pickSources.includes(doc.uri.toString()),'unique current preview projected before active editor event settles')
  write({step:'TS Reveal chord ready'})
  const revealed=await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths?.some(p=>p.join('.')==='upper')?o:undefined},'same native chord chooses Reveal on existing Canvas')
  await until(canvasActive,'actual Reveal activates existing Canvas')
  assert.equal(panels('nuinuiCAD.tsCanvas'),1)
  write({step:'actual Source shortcut initial Open then Reveal, ordinary TS refusal, no duplicate Canvas',revealed,passGeometry:true,passSource:true})
  await cmd('workbench.action.closeAllEditors')
}
const testRestrictedSourceVisual=async()=>{
  assert.equal(vscode.workspace.isTrusted,false,'actual restricted workspace required')
  const doc=await open('hand.ts'),version=doc.version,text=doc.getText()
  const extension=vscode.extensions.getExtension('yosomi.nuinuicad')
  const editor=vscode.window.activeTextEditor,at=text.indexOf('point(24,14)')+2
  editor.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at))
  assert.equal(panels('nuinuiCAD.tsCanvas'),0)
  write({step:'Visual restricted Source ready',trusted:vscode.workspace.isTrusted,extensionActive:extension?.isActive??false})
  await until(()=>fs.existsSync(path.join(root,'visual-restricted-keys')),'actual restricted Source visual chords')
  // If the extension was admitted by VS Code's own trust policy, a direct
  // registered dispatch must still refuse. If disabled by the Host, record
  // that stronger boundary rather than forcing activation.
  const registered=await vscode.commands.getCommands(true)
  for(const id of ['nuinuiCAD.revealInCanvas','nuinuiCAD.pickReferenceFromCanvas']){
    if(registered.includes(id)&&extension?.isActive)await cmd(id)
  }
  assert.equal(vscode.workspace.isTrusted,false)
  assert.equal(panels('nuinuiCAD.tsCanvas'),0)
  assert.equal(doc.version,version);assert.equal(doc.getText(),text)
  write({step:'Actual restricted Source visual keys no Canvas or write',trusted:false,extensionActive:extension?.isActive??false})
}
const testSourceVisualOpen=async extension=>{
  const state=()=>cmd('nuinuiCAD.testTsCanvasCommandContext'),history=()=>cmd('nuinuiCAD.testTsCanvasHistory')
  const started=extension.isActive
  const doc=await open('hand.ts')
  await until(()=>extension.isActive,'natural TS language activation without test activation command')
  write({step:'Visual Source natural activation',started,locale:vscode.env.language})
  assert.equal(vscode.env.language,process.env.NUI_TS_VISUAL_LOCALE??'en')
  const select=async(source,token,offset=0,length=0)=>{
    const editor=await vscode.window.showTextDocument(source,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
    const found=source.getText().indexOf(token);assert.ok(found>=0);const at=found+offset
    editor.selection=new vscode.Selection(source.positionAt(at),source.positionAt(at+length))
    await until(async()=>{const c=await state();return vscode.window.activeTextEditor===editor&&c.visualSources.includes(source.uri.toString())},'actual visual Source resource eligible')
    return editor
  }
  const closeCanvases=async()=>{
    for(const group of vscode.window.tabGroups.all)for(const tab of [...group.tabs])
      if(tab.input?.viewType?.endsWith('nuinuiCAD.tsCanvas'))assert.ok(await vscode.window.tabGroups.close(tab))
    await until(()=>panels('nuinuiCAD.tsCanvas')===0,'no prior Canvas remains')
  }
  const revealed=async(source,step,expected,action)=>{
    const version=source.version,text=source.getText(),prior=(await history()).filter(o=>o.type==='revealApplied').length
    write({step})
    if(action)await action()
    const result=await until(async()=>(await history()).filter(o=>o.type==='revealApplied').slice(prior).find(o=>o.paths?.some(p=>p.join('.')===expected)),'actual current Reveal '+step)
    assert.equal(source.version,version);assert.equal(source.getText(),text)
    await until(canvasActive,'Reveal owns actual Canvas focus')
    return result
  }
  await select(doc,'point(24,14)',2)
  assert.equal(panels('nuinuiCAD.tsCanvas'),0)
  await revealed(doc,'Visual cold Reveal key','upper')
  assert.equal(panels('nuinuiCAD.tsCanvas'),1)
  // Current different preview is not the Pick target. Cold own entry opens
  // a second Canvas and the existing hand stays unchanged.
  const handText=doc.getText(),handVersion=doc.version
  const pick=await open('pick.ts'),original=pick.getText(),version=pick.version
  await select(pick,'/* keep */ end','/* keep */ '.length,3)
  const prior=(await history()).filter(o=>o.type==='referencePickStatus').length,frames=(await history()).filter(o=>o.type==='rendered').length
  write({step:'Visual cold Pick key'})
  const ready=await until(async()=>(await history()).filter(o=>o.type==='referencePickStatus').slice(prior).find(o=>o.status==='ready'),'cold actual Pick ready')
  await until(canvasActive,'cold Pick actual Canvas active')
  assert.equal(panels('nuinuiCAD.tsCanvas'),2)
  const frame=await until(async()=>(await history()).filter(o=>o.type==='rendered').slice(frames).find(o=>o.viewName==='pick'&&!o.diagnostic),'cold Pick real frame')
  const point=frame.geometry.find(g=>g.path.join('.')==='target').point
  const click={x:ready.size.width/2+ready.viewport.panX+point.x*ready.viewport.zoom,y:ready.size.height/2+ready.viewport.panY-point.y*ready.viewport.zoom}
  write({step:'Visual cold Pick target',...click})
  await until(async()=>(await history()).filter(o=>o.type==='referencePickStatus').slice(prior).some(o=>o.request===ready.request&&o.status==='staged'),'actual Pick point staged')
  write({step:'Visual cold Pick confirm'})
  const expected=original.replace('/* keep */ end)','/* keep */ target)')
  await until(()=>pick.getText()===expected,'cold Pick exact native Source')
  assert.equal(pick.version,version+1);assert.equal(doc.version,handVersion);assert.equal(doc.getText(),handText)
  const changed=await until(async()=>(await history()).filter(o=>o.type==='rendered').slice(frames).find(o=>o.viewName==='pick'&&o.geometry?.find(g=>g.path.join('.')==='positional')?.end?.x===20),'cold Pick accepted exact geometry')
  assert.deepEqual(changed.geometry.find(g=>g.path.join('.')==='positional').end,{x:20,y:15})
  // Hidden known hand Canvas must be reused, not opened as a third preview.
  await select(doc,'point(24,14)',2)
  await revealed(doc,'Visual hidden Reveal palette','upper')
  assert.equal(panels('nuinuiCAD.tsCanvas'),2)
  // Native Source history, not Canvas-focused native history (#3852).
  await sourceUndoOrRedo(pick,'undo',()=>pick.getText()===original)
  await sourceUndoOrRedo(pick,'redo',()=>pick.getText()===expected)
  // Native Canvas shares the dirty document. Save the disposable fixture
  // explicitly before closing so the test host cannot silently discard it.
  assert.ok(await pick.save());assert.equal(pick.getText(),expected);assert.equal(pick.isDirty,false)
  await closeCanvases()
  assert.equal(panels('nuinuiCAD.tsCanvas'),0)
  // Cold native Source context menu invokes exact same owner.
  await select(doc,'point(24,14)',2)
  await revealed(doc,'Visual cold Reveal menu','upper',()=>cmd('editor.action.showContextMenu'))
  await closeCanvases()
  // Stale actual first Worker result is held. Selection returns to identical
  // bytes/range, but the old intent must never regain authority.
  const editor=await select(pick,'/* keep */ target','/* keep */ '.length,6)
  const selected=editor.selection,staleVersion=pick.version,staleText=pick.getText(),h0=(await history()).filter(o=>o.type==='referencePickStatus').length,staleFrames=(await history()).filter(o=>o.type==='rendered').length
  await cmd('nuinuiCAD.testTsCanvasHold',true)
  try{
    write({step:'Visual stale Pick key'})
    await until(async()=>{const o=await observation();return o?.type==='candidate'},'cold actual first candidate held')
    const changed=new vscode.Selection(pick.positionAt(0),pick.positionAt(0))
    const move=async(next)=>{
      let seen=false;const listener=vscode.window.onDidChangeTextEditorSelection(event=>{if(event.textEditor===editor&&event.selections[0]?.isEqual(next))seen=true})
      try{editor.selection=next;await until(()=>seen&&editor.selection.isEqual(next),'actual selection change')}finally{listener.dispose()}
    }
    await move(changed);await move(selected)
  }finally{await cmd('nuinuiCAD.testTsCanvasHold',false)}
  await until(async()=>(await history()).filter(o=>o.type==='rendered').slice(staleFrames).some(o=>o.viewName==='pick'),'held valid preview accepted after obsolete intent retired')
  assert.ok(!(await history()).filter(o=>o.type==='referencePickStatus').slice(h0).some(o=>o.status==='ready'))
  assert.equal(pick.version,staleVersion);assert.equal(pick.getText(),staleText)
  assert.equal((await state()).visualPending,false)
  await closeCanvases()
  // A cold imported/non-entry file has no proven reverse-root owner.
  // Direct registered invocation must refuse even if a key/context is bypassed.
  const dependency=await open('param.ts'),dt=dependency.getText(),dv=dependency.version
  await until(async()=>{const c=await state();return c.source===dependency.uri.toString()&&c.settled&&!c.available&&!c.visualSources.includes(dependency.uri.toString())},'cold dependency has no own entry or known Canvas')
  await cmd('nuinuiCAD.revealInCanvas')
  await until(async()=>{const c=await state();return !c.visualPending&&c.commandEvents.at(-1)==='open:entries:0'},'registered Reveal refuses unresolved cold imported source')
  assert.equal(panels('nuinuiCAD.tsCanvas'),0);assert.equal(dependency.getText(),dt);assert.equal(dependency.version,dv)
  // Current configured read-only permission is real VS Code policy in
  // this synthetic workspace. Pick must not auto-open via a direct command
  // bypass or an actual key on the matching read-only source.
  await select(pick,'/* keep */ target','/* keep */ '.length,6)
  const config=vscode.workspace.getConfiguration('files',pick.uri)
  await config.update('readonlyInclude',{'**/pick.ts':true},vscode.ConfigurationTarget.Workspace)
  try{
    const roVersion=pick.version,roText=pick.getText(),roFrames=(await history()).filter(o=>o.type==='rendered').length
    await cmd('workbench.action.files.setActiveEditorReadonlyInSession')
    await cmd('type',{text:'X'})
    assert.equal(pick.getText(),roText);assert.equal(pick.version,roVersion)
    await cmd('nuinuiCAD.pickReferenceFromCanvas')
    write({step:'Visual readonly Pick key'})
    await until(()=>fs.existsSync(path.join(root,'visual-readonly-key')),'actual read-only Pick key delivered')
    assert.equal((await state()).visualPending,false)
    assert.equal(panels('nuinuiCAD.tsCanvas'),0);assert.equal((await history()).filter(o=>o.type==='rendered').length,roFrames)
    assert.equal(pick.getText(),roText);assert.equal(pick.version,roVersion)
  }finally{
    await config.update('readonlyInclude',undefined,vscode.ConfigurationTarget.Workspace)
    await cmd('workbench.action.files.setActiveEditorWriteableInSession')
  }
  // Multiple own entries require the existing explicit chooser, never first.
  const multi=await open('visual-multi.ts'),multiText=multi.getText(),mv=multi.version
  await select(multi,'point(22,0)',2)
  write({step:'Visual multi cancel'})
  await until(()=>fs.existsSync(path.join(root,'visual-multi-cancel')),'native cancellation delivered')
  await until(async()=>(await state()).visualPending===false,'cancelled native entry chooser retired')
  assert.equal(panels('nuinuiCAD.tsCanvas'),0);assert.equal(multi.getText(),multiText);assert.equal(multi.version,mv)
  await revealed(multi,'Visual multi choose','b')
  const multiFrame=await until(async()=>(await history()).findLast(o=>o.type==='rendered'&&o.viewName==='second'),'selected second Canvas rendered')
  assert.ok(multiFrame&&multiFrame.paths.some(p=>p.join('.')==='b'))
  assert.equal(panels('nuinuiCAD.tsCanvas'),1)
  write({step:'Actual Source cold Reveal/Pick key/menu/Palette, exact native edit/UndoRedo, hidden reuse, stale selection and multi chooser PASS'})
}
const testEntryDiscoveryReuse=async()=>{
  const state=()=>cmd('nuinuiCAD.testTsCanvasCommandContext')
  const doc=await open('hand.ts')
  await until(async()=>{const c=await state();return c.source===doc.uri.toString()&&c.settled&&c.available},'initial explicit source entry')
  await cmd('nuinuiCAD.openCanvas')
  const first=await renderedAfter(0)
  assert.ok(!first.diagnostic)
  await until(canvasActive,'actual initial Canvas focus')
  await cmd('workbench.action.focusFirstEditorGroup')
  await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  await until(async()=>{const c=await state();return vscode.window.activeTextEditor?.document===doc&&c.source===doc.uri.toString()&&c.available&&c.settled?c:undefined},'current source tab and entry availability before edit')
  const sharedBefore=(await state()).entryDiscoveryCounts.shared
  const original=doc.getText(),changed=original.replace('point(24,14)','point(25,14)')
  assert.notEqual(changed,original)
  await replace(doc,changed)
  const updated=await renderedAfter(first.generation);assert.ok(!updated.diagnostic)
  assert.deepEqual(updated.geometry.find(g=>g.path.join('.')==='upper').point,{x:25,y:14})
  await until(async()=>{const c=await state();return c.entryDiscoveryCounts.shared>sharedBefore&&c.source===doc.uri.toString()&&c.settled&&c.available?c:undefined},'actual current root availability shares ordinary compiler discovery')
  // A native edit can advance document.version yet reconstruct identical
  // text. Require a newly derived receipt, never the prior-version roster.
  // If ordinary compilation publishes a new generation, sharing its new
  // roster is valid; otherwise discovery must perform its independent check.
  const prior=await state(),priorVersion=doc.version,sameText=doc.getText()
  // VS Code elides a replacement with identical text. Move one indentation
  // space past the other as two nonidentical changes in one native edit.
  const indentation=sameText.indexOf('  const upper')
  assert.ok(indentation>=0)
  const sameEdit=new vscode.WorkspaceEdit()
  sameEdit.delete(doc.uri,new vscode.Range(doc.positionAt(indentation),doc.positionAt(indentation+1)))
  sameEdit.insert(doc.uri,doc.positionAt(indentation+2),' ')
  const changeEvents=[]
  const changeWatch=vscode.workspace.onDidChangeTextDocument(event=>{if(event.document===doc)changeEvents.push({version:event.document.version,changes:event.contentChanges.length})})
  try{assert.equal(await vscode.workspace.applyEdit(sameEdit),true)}finally{changeWatch.dispose()}
  assert.equal(doc.getText(),sameText)
  assert.ok(doc.version>priorVersion)
  const freshDiscovery=await until(async()=>{const c=await state();return c.source===doc.uri.toString()&&c.settled&&c.available&&(c.entryDiscoveryCounts.independent>prior.entryDiscoveryCounts.independent||c.entryDiscoveryCounts.shared>prior.entryDiscoveryCounts.shared)?c:undefined},'same-text new document version freshly checked')
  if(freshDiscovery.entryDiscoveryCounts.shared>prior.entryDiscoveryCounts.shared){
    const witness=freshDiscovery.entryDiscoveryCounts.lastShared
    assert.equal(witness.version,doc.version)
    assert.ok(witness.generation>updated.generation)
  }
  write({step:'same-text edit rechecked',versionBefore:priorVersion,versionAfter:doc.version,changeEvents,discovery:freshDiscovery.entryDiscoveryCounts})
  await replace(doc,original)
  await renderedAfter(updated.generation)
  write({step:'current exact shared compiler entry roster after native edit; identical-text new-version refusal',pass:true})
  await cmd('workbench.action.closeAllEditors')
}
const testCommandMatrix=async(menu=false)=>{
  const state=()=>cmd('nuinuiCAD.testTsCanvasCommandContext')
  const stateOf=(doc,available,reveal)=>async()=>{const c=await state();return c.source===doc.uri.toString()&&c.settled&&c.available===available&&c.reveal===reveal?c:undefined}
  const doc=await open('hand.ts'),original=doc.getText(),version=doc.version
  await until(stateOf(doc,true,false),'actual entry before Canvas')
  await cmd('workbench.action.files.setActiveEditorReadonlyInSession')
  await until(stateOf(doc,true,false),'readonly source context revalidated after native tab update')
  const assertMenuRoute=async expected=>{
    const {commandEvents}=await state()
    write({step:'custom Source menu command events',commandEvents})
    assert.deepEqual(commandEvents.filter(event=>event.endsWith(':registered-command')),expected)
  }
  const openingFrames=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='rendered').length
  write({step:'matrix readonly open menu'})
  // A cold Reveal may publish its navigation refusal immediately after the
  // valid frame, before the polling test observes the latest message.
  const first=await until(async()=>(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='rendered').slice(openingFrames).find(o=>o.viewName==='hand'&&!o.diagnostic),'fresh readonly Canvas frame')
  assert.ok(!first.diagnostic);assert.equal(panels('nuinuiCAD.tsCanvas'),1)
  if(menu)await assertMenuRoute(['open:registered-command'])
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const at=original.indexOf('point(24,14)');assert.ok(at>=0)
  editor.selection=new vscode.Selection(doc.positionAt(at+2),doc.positionAt(at+2))
  await until(stateOf(doc,true,true),'unique canvas on readonly source')
  write({step:'matrix readonly reveal menu'})
  if(menu){
    // Invoke the actual Source context menu at the exact active caret; pointer
    // placement may legitimately select another token. The same contributed
    // item is selected by the native host driver.
    await cmd('editor.action.showContextMenu')
    await until(()=>fs.existsSync(path.join(root,'matrix-reveal-menu-clicked')),'actual source submenu action clicked')
    const selection=editor.selection
    write({step:'custom menu selection witness',offset:doc.offsetAt(selection.active),expected:at+2})
    assert.equal(doc.offsetAt(selection.active),at+2)
  }
  await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths?.some(p=>p.join('.')==='upper')?o:undefined},'actual readonly source submenu Reveal')
  await until(canvasActive,'readonly Reveal activates existing panel')
  assert.equal(panels('nuinuiCAD.tsCanvas'),1);assert.equal(doc.version,version);assert.equal(doc.getText(),original)
  if(menu){
    await assertMenuRoute(['open:registered-command','reveal:registered-command'])
    write({step:'actual readonly custom Source submenu Open/Reveal',passGeometry:true,passSource:true})
    await cmd('workbench.action.closeAllEditors')
    return
  }
  await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  await until(stateOf(doc,true,true),'Source association before native input focus')
  const beforeInput=(await state()).commandEvents
  const input=vscode.window.showInputBox({prompt:'Synthetic input focus check',value:'keep'})
  write({step:'matrix input chord ready'})
  assert.equal(await input,'keep-me')
  assert.deepEqual((await state()).commandEvents,beforeInput,'Source commands are not dispatched from native input')
  assert.equal(panels('nuinuiCAD.tsCanvas'),1);assert.equal(doc.getText(),original);assert.equal(doc.version,version)
  const emitter=new vscode.EventEmitter()
  const terminal=vscode.window.createTerminal({name:'Synthetic command focus',pty:{onDidWrite:emitter.event,open:()=>emitter.fire('synthetic terminal> '),close:()=>{},handleInput:()=>{}}})
  terminal.show(false)
  await cmd('workbench.action.terminal.focus')
  const beforeTerminal=(await state()).commandEvents
  write({step:'matrix terminal chord ready'})
  await until(()=>fs.existsSync(path.join(root,'matrix-terminal-key-done')),'actual terminal keyboard chord completed')
  // A real terminal focus key must not route to Canvas or edit Source.
  assert.equal(panels('nuinuiCAD.tsCanvas'),1);assert.equal(doc.getText(),original);assert.equal(doc.version,version)
  assert.equal(await canvasActive(),false);assert.deepEqual((await state()).commandEvents,beforeTerminal,'Source commands are not dispatched from terminal focus')
  terminal.dispose();emitter.dispose();await cmd('workbench.action.closePanel')
  const second=await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(root,'second-canvas.ts')))
  await vscode.window.showTextDocument(second,{viewColumn:vscode.ViewColumn.Three,preserveFocus:false})
  await until(stateOf(second,true,false),'second independent entry has no associated Canvas')
  await cmd('nuinuiCAD.openCanvas')
  await until(async()=>{const o=await observation();return o?.type==='rendered'&&o.geometry?.some(g=>g.path.join('.')==='p')?o:undefined},'second actual Canvas rendered')
  assert.equal(panels('nuinuiCAD.tsCanvas'),2)
  const shared=await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(root,'param.ts')))
  const sharedEditor=await vscode.window.showTextDocument(shared,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  await until(stateOf(shared,false,false),'shared source with two visible associated previews is ambiguous')
  const ambiguousText=shared.getText(),ambiguousVersion=shared.version
  assert.ok(!(await state()).visualSources.includes(shared.uri.toString()))
  await cmd('nuinuiCAD.revealInCanvas')
  assert.equal(vscode.window.activeTextEditor,sharedEditor)
  await cmd('nuinuiCAD.pickReferenceFromCanvas')
  assert.equal((await state()).visualPending,false)
  assert.equal(vscode.window.activeTextEditor,sharedEditor)
  assert.equal(panels('nuinuiCAD.tsCanvas'),2)
  assert.equal(shared.version,ambiguousVersion);assert.equal(shared.getText(),ambiguousText)
  const tabs=vscode.window.tabGroups.all.flatMap(g=>g.tabs)
  const secondPanel=tabs.find(t=>t.input?.viewType?.endsWith('nuinuiCAD.tsCanvas')&&t.label.includes('second'))
  assert.ok(secondPanel);assert.ok(await vscode.window.tabGroups.close(secondPanel))
  await vscode.window.showTextDocument(shared,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  await until(stateOf(shared,false,true),'shared source becomes uniquely associated after closing second preview')
  assert.equal(panels('nuinuiCAD.tsCanvas'),1)
  write({step:'actual readonly source chord Open/Reveal, native input/terminal negatives and two-to-one association',passGeometry:true,passSource:true})
  await cmd('workbench.action.closeAllEditors')
}
const testLineAngle=async()=>{
  const doc=await open('line-angle.ts'),original=doc.getText()
  await cmd('nuinuiCAD.openCanvas')
  const first=await renderedAfter(0);assert.ok(!first.diagnostic)
  assert.deepEqual(first.geometry.find(g=>g.path.join('.')==='result').point,{x:90,y:0})
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const expression="lineAngle(line,'end',curve,'start')",start=original.indexOf(expression)
  assert.ok(start>=0)
  editor.selection=new vscode.Selection(doc.positionAt(start),doc.positionAt(start+expression.length))
  await until(()=>vscode.window.activeTextEditor===editor&&doc.getText(editor.selection)===expression,'actual line angle selection')
  write({step:'line angle quickpick ready'});await cmd('nuinuiCAD.showEvaluationResult')
  const copied=await until(async()=>{const h=await cmd('nuinuiCAD.testTsCanvasHistory');return h.find(o=>o.type==='inspectionCopied')},'actual line angle result copy')
  assert.equal(copied.copy,'90');assert.equal(doc.getText(),original)
  const slot=start+"lineAngle(line,'end',".length
  editor.selection=new vscode.Selection(doc.positionAt(slot),doc.positionAt(slot+5))
  await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'line angle Path Pick focus')
  const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'line angle Path slot ready')
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'click',x:ready.size.width/2+ready.viewport.panX+25*ready.viewport.zoom,y:ready.size.height/2+ready.viewport.panY-15*ready.viewport.zoom})
  await confirmPick(ready)
  await until(()=>doc.getText()===original.replace(expression,"lineAngle(line,'end',diagonal,'start')"),'actual line angle Path Pick')
  const next=await renderedAfter(first.generation);assert.ok(!next.diagnostic)
  const p=next.geometry.find(g=>g.path.join('.')==='result').point
  assert.ok(Math.abs(p.x-45)<1e-9&&p.y===0)
  write({step:'native endpoint angle exact result Copy, Path Pick preserving endpoint selectors and dependent geometry',copied,passGeometry:true,passSource:true})
  await cmd('workbench.action.closeAllEditors')
}
const testScalarMeasure=async()=>{
  const doc=await open('scalar-measure.ts'),original=doc.getText()
  await cmd('nuinuiCAD.openCanvas')
  const first=await renderedAfter(0);assert.ok(!first.diagnostic,first.diagnostic)
  assert.deepEqual(first.geometry.find(g=>g.path.join('.')==='measured').point,{x:10,y:10})
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const expression='pathDistance(line,a,b)',start=original.indexOf(expression)
  assert.ok(start>=0)
  editor.selection=new vscode.Selection(doc.positionAt(start),doc.positionAt(start+expression.length))
  await until(()=>vscode.window.activeTextEditor===editor&&doc.getText(editor.selection)===expression,'actual measurement selection')
  write({step:'scalar measurement quickpick ready'});await cmd('nuinuiCAD.showEvaluationResult')
  const copied=await until(async()=>{const h=await cmd('nuinuiCAD.testTsCanvasHistory');return h.find(o=>o.type==='inspectionCopied')},'actual scalar measurement copy')
  assert.equal(copied.copy,'10')
  assert.equal(doc.getText(),original)
  // examples/spread-angle.nui, radius and chord 50 mm.
  const sector=first.geometry.find(g=>g.path.join('.')==='sector')
  const chord=first.geometry.find(g=>g.path.join('.')==='chord')
  assert.ok(Math.abs(sector.length-50*Math.PI/3)<1e-9)
  for(const end of [sector.end,chord.end])assert.ok(Math.abs(end.x-25)<1e-9&&Math.abs(end.y-25*Math.sqrt(3))<1e-9)
  const angle='spreadAngle({length:radius,spread:chordLength})',at=original.indexOf(angle)
  assert.ok(at>=0)
  const selectAngle=async text=>{
    const from=at+angle.indexOf(text)
    editor.selection=new vscode.Selection(doc.positionAt(from),doc.positionAt(from+text.length))
    await until(()=>vscode.window.activeTextEditor===editor&&doc.getText(editor.selection)===text,'spreadAngle selection '+text)
  }
  let copies=1
  for(const [text,expected] of [[angle,'60.00000000000001'],['radius','50'],['chordLength','50']]){
    await selectAngle(text)
    write({step:'spreadAngle quickpick ready',role:text===angle?'result':text==='radius'?'length':'spread'})
    await cmd('nuinuiCAD.showEvaluationResult')
    copies++
    const result=await until(async()=>{const h=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='inspectionCopied');return h.length===copies&&h.at(-1)},'spreadAngle copy '+text)
    assert.equal(result.copy,expected)
    assert.equal(doc.getText(),original)
  }
  // Assert numeric Pick refusal after the three native picker interactions.
  // Do not interleave a native toast and another focus-sensitive quick input.
  await selectAngle('chordLength')
  await cmd('nuinuiCAD.pickReferenceFromCanvas')
  const slot=start+'pathDistance('.length+1
  editor.selection=new vscode.Selection(doc.positionAt(slot),doc.positionAt(slot))
  await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'scalar operand Pick Canvas focus')
  const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'scalar Path slot ready')
  // Midpoint of other path's diagonal, not on any competing point/line.
  const screen={x:ready.size.width/2+ready.viewport.panX+5*ready.viewport.zoom,y:ready.size.height/2+ready.viewport.panY-5*ready.viewport.zoom}
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'click',...screen})
  await confirmPick(ready)
  await until(()=>doc.getText().includes('pathDistance(other,a,b)'),'actual scalar Path pick verified')
  const second=await renderedAfter(first.generation);assert.ok(!second.diagnostic,second.diagnostic)
  const moved=second.geometry.find(g=>g.path.join('.')==='measured').point
  assert.ok(Math.abs(moved.x-(10+10*Math.SQRT2))<1e-9&&moved.y===10)
  write({step:'actual measurement result copy and Path operand pick with dependent Canvas',copied,moved})
  await cmd('workbench.action.closeAllEditors')
}
const testOnLine=async()=>{
  const doc=await open('on-line.ts'),original=doc.getText(),editor=vscode.window.activeTextEditor
  const returnAt=original.indexOf('return {')+8
  editor.selection=new vscode.Selection(doc.positionAt(returnAt),doc.positionAt(returnAt))
  await cmd('nuinuiCAD.openCanvas')
  const first=await renderedAfter(0);assert.ok(!first.diagnostic,first.diagnostic)
  const station=first.geometry.find(g=>g.path.join('.')==='station')
  assert.equal(station.kind,'point')
  assert.ok(Math.abs(station.point.x-5*Math.SQRT2)<1e-9&&Math.abs(station.point.y-(10-5*Math.SQRT2))<1e-9)
  assert.deepEqual(first.geometry.find(g=>g.path.join('.')==='extended').point,{x:-16,y:0})
  const toScreen=(p)=>({x:first.size.width/2+first.viewport.panX+p.x*first.viewport.zoom,y:first.size.height/2+first.viewport.panY-p.y*first.viewport.zoom})
  await until(canvasActive,'onLine Canvas activation')
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'click',...toScreen(station.point)})
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'confirmOverlap',x:0,y:0})
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='station'?o:undefined},'actual station point hit')
  await cmd('nuinuiCAD.copyCanvasReference')
  const copied=await until(async()=>{const history=await cmd('nuinuiCAD.testTsCanvasHistory');return history.find(o=>o.type==='referenceCopyResult')},'actual station reference copy')
  assert.equal(copied.expression,'station')
  await until(canvasActive,'station F12 focus');await cmd('nuinuiCAD.goToSourceDefinitionFromCanvasShortcut')
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection)==='onLine(path,{distance:12+2.5*Math.PI})','station F12 actual definition')
  await cmd('nuinuiCAD.revealInCanvas')
  const revealed=await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths?.some(p=>p.join('.')==='station')?o:undefined},'exact station Reveal')
  assert.equal(doc.getText(),original)
  write({step:'real native station point and extension, hit, Copy, Reveal/F12',copied,revealed})
  await cmd('workbench.action.closeAllEditors')
}
const testNamedReference=async(publicCase=false)=>{
  const doc=await open(publicCase?'named-public-reference.ts':'named-reference.ts'),original=doc.getText(),version=doc.version
  const step=name=>(publicCase?'Named public reference ':'Named reference ')+name
  const chosenBody=publicCase?'second.cutting.side':'cutting.side',twinBody=publicCase?'first.cutting.side':'other.side'
  const expression=publicCase?'second.cutting.side':'cutting.lines.side'
  const source=()=>vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preview:false,preserveFocus:false})
  const select=async(start,length=0)=>{
    const editor=await source();editor.selection=new vscode.Selection(doc.positionAt(start),doc.positionAt(start+length))
    await cmd('workbench.action.focusActiveEditorGroup')
  }
  const history=()=>cmd('nuinuiCAD.testTsCanvasHistory')
  const shape=(view,name)=>view.geometry.find(row=>row.path.join('.')===name)
  const screen=(v,x,y)=>({x:v.size.width/2+v.viewport.panX+x*v.viewport.zoom,y:v.size.height/2+v.viewport.panY-y*v.viewport.zoom})
  await select(original.indexOf('const picked'))
  await cmd('nuinuiCAD.openCanvas')
  const first=await renderedAfter(0)
  assert.ok(!first.diagnostic,first.diagnostic)
  assert.equal(first.selectiveNativeCalls,undefined)
  assert.deepEqual(shape(first,chosenBody).start,{x:0,y:0})
  assert.deepEqual(shape(first,chosenBody).end,{x:40,y:0})
  assert.deepEqual(shape(first,twinBody).end,{x:40,y:0})
  assert.deepEqual(shape(first,'picked').point,{x:11,y:32})
  assert.ok(first.geometry.every(row=>!row.path.includes(publicCase?'hidden':'data')))
  await until(canvasActive,'ordinary Named Canvas active')
  write({step:step('body overlap'),...screen(first,20,0)})
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')===chosenBody},'actual selected Named body, not twin')
  const prior=(await history()).length
  write({step:step('Copy')})
  const copy=await until(async()=>(await history()).slice(prior).find(row=>row.type==='referenceCopyResult'),'actual ordinary Named Copy')
  assert.equal(copy.expression,expression)
  await until(async()=> (await cmd('nuinuiCAD.testTsCanvasCommandContext')).clearSelection===true,'Copy selection remains')
  write({step:step('Canvas F12')})
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection)===(publicCase?'segment(point(0,0),point(40,0))':'segment(point(0,0),point(cutting.data.width,0))'),publicCase?'Canvas F12 shared child producer definition':'Canvas F12 exact original producer rather than twin')
  const key=publicCase?original.indexOf('second.cutting.upper.end')+'second.cutting.upper.'.length:original.indexOf('cutting.lines.side=')+'cutting.lines.'.length
  await select(key+1)
  write({step:step(publicCase?'qualified read Reveal':'exact key Reveal')})
  const revealed=await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.paths?.some(p=>p.join('.')===(publicCase?'second.cutting.upper.end':'cutting.side'))?o:undefined},publicCase?'actual Reveal exact qualified second instance':'actual Reveal original Named assignment')
  assert.deepEqual(revealed.paths,[publicCase?['second','cutting','upper','end']:['cutting','side']])
  const at=original.indexOf('offset(seed,1,2)')+'offset('.length
  await select(at,'seed'.length)
  write({step:step('Pick')})
  const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'ordinary local Named Pick ready')
  await until(canvasActive,'ordinary Named Pick Canvas active')
  write({step:step('endpoint overlap'),...screen(ready,40,0)})
  const staged=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.request===ready.request&&o.status==='staged'?o:undefined},'actual selected Named endpoint')
  assert.equal(staged.diagnostic,expression+'.end')
  assert.equal(doc.getText(),original);assert.equal(doc.version,version)
  write({step:step('confirm')})
  const picked=original.replace('offset(seed,1,2)','offset('+expression+'.end,1,2)')
  await until(()=>doc.getText()===picked,'one exact native Named Pick edit')
  assert.equal(doc.version,version+1)
  const chosen=await renderedAfter(first.generation)
  assert.ok(!chosen.diagnostic);assert.deepEqual(shape(chosen,'picked').point,{x:41,y:2})
  assert.deepEqual(chosen.geometry.filter(row=>row.path.join('.')!=='picked'),first.geometry.filter(row=>row.path.join('.')!=='picked'))
  const reopen=async()=>{await cmd('nuinuiCAD.openCanvas');return renderedAfter(0)}
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===original)
  const undone=await reopen();assert.deepEqual(undone.geometry,first.geometry)
  await sourceUndoOrRedo(doc,'redo',()=>doc.getText()===picked)
  const redone=await reopen();assert.deepEqual(redone.geometry,chosen.geometry)
  await sourceUndoOrRedo(doc,'undo',()=>doc.getText()===original)
  const restored=await reopen();assert.deepEqual(restored.geometry,first.geometry)
  write({step:publicCase?'actual finite Named public second-instance Copy/F12/qualified endpoint Reveal/Pick edit and Undo/Redo PASS':'actual ordinary Named body Copy/F12/assignment Reveal/endpoint Pick edit and Undo/Redo PASS',before:first.geometry,after:chosen.geometry,source:doc.uri.fsPath})
  await cmd('workbench.action.closeAllEditors')
}
const testNamedObjectAssist=async(extension)=>{
  const locale=process.env.NUI_TS_NAMED_ASSIST_LOCALE??'en'
  assert.equal(vscode.env.language,locale)
  assert.equal(extension.isActive,false,'isolated unopened TypeScript workspace must be cold')
  const doc=await open('named-object-assist.ts'),original=doc.getText()
  let version=doc.version
  const context=()=>cmd('nuinuiCAD.testTsCanvasCommandContext')
  const source=()=>vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preview:false,preserveFocus:false})
  await until(()=>extension.isActive,'normal TypeScript activation, no explicit activate')
  const select=async(fragment)=>{
    const editor=await source(),at=doc.getText().indexOf(fragment)
    assert.ok(at>=0,fragment)
    editor.selection=new vscode.Selection(doc.positionAt(at),doc.positionAt(at))
    await cmd('workbench.action.focusActiveEditorGroup')
    await until(async()=> (await context()).namedObjectAvailable,'actual Named object Source command context')
    return editor
  }
  const history=()=>cmd('nuinuiCAD.testTsCanvasHistory')
  await select('const other=')
  await until(async()=> (await context()).namedMemberEditAvailable,'fresh actual member context')
  assert.ok(!(await history()).some(row=>row.type==='namedObjectStatus'),'no preceding CAD authoring command')
  write({step:'Named member cold first'})
  const cold=original.replace('other={}','other={ edge007, edge008 }')
  await until(()=>doc.getText()===cold,'cold first member search and filtered checked choices committed')
  assert.equal(doc.version,version+1)
  assert.ok((await history()).some(row=>row.type==='namedObjectStatus'&&row.state==='member candidates 120'))
  await source();await cmd('workbench.action.focusActiveEditorGroup');write({step:'Named member cold undo'})
  await until(()=>doc.getText()===original,'cold first membership native Undo')
  assert.equal(doc.version,version+2);version=doc.version
  write({step:'cold first actual localized member Palette, filter retained checked states and native Undo PASS',locale})
  await select(' const edge001=')
  write({step:'Named object source selection'})
  const selected=original.slice(original.indexOf(' const edge001='),original.indexOf(' const edge003='))
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection)===selected,'physical two-line Source selection')
  write({step:'Named object target chord'})
  const first=original.replace('cutting={edge000}','cutting={edge000, edge001, edge002}')
  await until(()=>doc.getText()===first,'exact all-selected native object addition')
  assert.equal(doc.version,version+1)
  await source();await cmd('workbench.action.focusActiveEditorGroup');write({step:'Named object source undo'})
  await until(()=>doc.getText()===original,'actual keyboard Undo single addition')
  await source();await cmd('workbench.action.focusActiveEditorGroup');write({step:'Named object source redo'})
  await until(()=>doc.getText()===first,'actual keyboard Redo single addition')
  await select('const cutting=')
  const before=doc.version
  write({step:'Named object roster palette'})
  const second=first.replace('cutting={edge000, edge001, edge002}','cutting={edge000, edge001, edge002, edge110, edge111}')
  await until(()=>doc.getText()===second,'actual native object-cursor multi-pick')
  assert.equal(doc.version,before+1)
  await until(()=>fs.existsSync(path.join(root,'named-roster-timing.json')),'native 117-candidate picker timing')
  const timing=JSON.parse(fs.readFileSync(path.join(root,'named-roster-timing.json'),'utf8'))
  assert.equal(timing.events.length,1);assert.ok(timing.events[0].trusted)
  assert.ok((await history()).some(row=>row.type==='namedObjectStatus'&&row.state==='roster candidates 117'),'actual candidate count, not just generated fixture count')
  write({step:'Named object roster timing',candidates:117,ms:timing.visible-timing.events[0].at,locale})
  await select('const cutting=')
  const canceledVersion=doc.version
  write({step:'Named object roster cancel'})
  await until(async()=> (await history()).some(row=>row.type==='namedObjectStatus'&&row.state==='selected 0 current true'),'actual native Escape cancellation')
  assert.equal(doc.getText(),second);assert.equal(doc.version,canceledVersion)
  await select(' const edge003=')
  write({step:'Named object choose other'})
  const third=second.replace('other={}','other={ edge003 }')
  await until(()=>doc.getText()===third,'explicitly confirmed nonfirst object')
  assert.equal(doc.version,canceledVersion+1)
  await select(' const edge004=')
  write({step:'Named object repeat target'})
  const fourth=third.replace('other={ edge003 }','other={ edge003, edge004 }')
  await until(()=>doc.getText()===fourth,'same checked scope preferred after preceding edit, explicit Enter')
  assert.equal(doc.version,canceledVersion+2)
  await select(' const base=')
  write({step:'Named object mixed selection'})
  const mixed=fourth.slice(fourth.indexOf(' const base='),fourth.indexOf(' const edge001='))
  await until(()=>vscode.window.activeTextEditor?.document===doc&&doc.getText(vscode.window.activeTextEditor.selection)===mixed,'physical mixed-type selection')
  write({step:'Named object mixed command'})
  await until(()=>fs.existsSync(path.join(root,'named-mixed-refusal-visible')),'actual localized incompatible declaration reason')
  assert.equal(doc.getText(),fourth);assert.equal(doc.version,canceledVersion+2)
  await select(' const edge005=')
  write({step:'Named object stale target'})
  await until(()=>fs.existsSync(path.join(root,'named-stale-picker-ready')),'actual native target picker visibility')
  await replace(doc,fourth+'// Source revision changed while target picker was open\n')
  const stale=doc.getText(),staleVersion=doc.version
  write({step:'Named object stale source changed'})
  await until(async()=> (await history()).some(row=>row.type==='namedObjectStatus'&&row.state==='selected 0 current false'),'actual stale target picker cancelled')
  await until(()=>fs.existsSync(path.join(root,'named-stale-picker-dismissed')),'actual native stale picker dismissed without Source keystroke')
  assert.equal(doc.getText(),stale);assert.equal(doc.version,staleVersion)
  await select('const other=')
  await until(async()=> (await context()).namedMemberEditAvailable,'actual current object member edit target')
  write({step:'Named member edit palette'})
  const membership=stale.replace('other={ edge003, edge004 }','other={ edge004, edge000 }')
  await until(()=>doc.getText()===membership,'physical native member add and remove in one edit')
  assert.equal(doc.version,staleVersion+1)
  await until(()=>fs.existsSync(path.join(root,'named-member-timing.json')),'actual member picker timing')
  const memberTiming=JSON.parse(fs.readFileSync(path.join(root,'named-member-timing.json'),'utf8'))
  assert.equal(memberTiming.events.length,1);assert.ok(memberTiming.events[0].trusted)
  assert.ok((await history()).some(row=>row.type==='namedObjectStatus'&&row.state==='member candidates 120'))
  write({step:'Named member roster timing',candidates:120,ms:memberTiming.visible-memberTiming.events[0].at,locale})
  await source();await cmd('workbench.action.focusActiveEditorGroup');write({step:'Named member edit undo'})
  await until(()=>doc.getText()===stale,'membership standard native Undo')
  await source();await cmd('workbench.action.focusActiveEditorGroup');write({step:'Named member edit redo'})
  await until(()=>doc.getText()===membership,'membership standard native Redo')
  await select('const other=')
  const cancelMembersVersion=doc.version
  write({step:'Named member edit cancel'})
  await until(()=>fs.existsSync(path.join(root,'named-member-cancel')),'physical membership Escape')
  assert.equal(doc.version,cancelMembersVersion);assert.equal(doc.getText(),membership)
  await select('const other=')
  write({step:'Named member edit empty'})
  await until(()=>doc.getText()===membership.replace('other={ edge004, edge000 }','other={  }'),'explicit empty membership accepted, not cancellation')
  assert.equal(doc.version,cancelMembersVersion+1)
  await select('const cutting=')
  const publicText=doc.getText(),publicVersion=doc.version
  write({step:'Named member public locked'})
  await until(()=>fs.existsSync(path.join(root,'named-member-public-refusal')),'actual locked public refusal')
  assert.equal(doc.version,publicVersion);assert.equal(doc.getText(),publicText)
  await select('const other=')
  write({step:'Named member edit stale'})
  await until(()=>fs.existsSync(path.join(root,'named-member-stale-ready')),'actual member popup visible')
  await replace(doc,publicText+'// changed while editing membership\n')
  const changed=doc.getText(),changedVersion=doc.version
  write({step:'Named member edit stale changed'})
  await until(()=>fs.existsSync(path.join(root,'named-member-stale-dismissed')),'member popup retires with source revision')
  assert.equal(doc.version,changedVersion);assert.equal(doc.getText(),changed)
  write({step:'physical checked membership add/remove, empty, cancel, public lock and exact native Undo/Redo PASS',locale})
  assert.equal(panels('nuinuiCAD.tsCanvas'),0)
  assert.ok(!(await history()).some(row=>row.type==='rendered'),'no Canvas/Worker render during Source-only roster')
  write({step:'actual cold keyboard Named object add selected declarations / target roster / Undo Redo / Escape / stale PASS',locale})
  const local=await open('named-local-public.ts'),localText=local.getText(),localVersion=local.version
  const base=vscode.Uri.file(path.join(root,'named-local-base.ts')),baseText=fs.readFileSync(base.fsPath,'utf8')
  const localEditor=vscode.window.activeTextEditor,localAt=localText.indexOf('const cutting=')
  assert.ok(localEditor&&localEditor.document===local&&localAt>=0)
  localEditor.selection=new vscode.Selection(local.positionAt(localAt),local.positionAt(localAt))
  await cmd('workbench.action.focusActiveEditorGroup')
  await until(async()=>vscode.window.activeTextEditor===localEditor&&(await context()).namedMemberEditAvailable,'actual local public member target')
  write({step:'Named local public edit'})
  await until(()=>local.getText()===localText.replace('cutting={side,upper}','cutting={upper}'),'actual local nonescaping public member removal')
  assert.equal(local.version,localVersion+1)
  assert.equal(fs.readFileSync(base.fsPath,'utf8'),baseText)
  await vscode.window.showTextDocument(local,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  await cmd('workbench.action.focusActiveEditorGroup');write({step:'Named local public undo'})
  await until(()=>local.getText()===localText,'actual local public removal native Undo')
  assert.equal(local.version,localVersion+2);assert.equal(panels('nuinuiCAD.tsCanvas'),0)
  assert.ok(!(await history()).some(row=>row.type==='rendered'),'no Canvas/Worker during local public member editing')
  write({step:'local Canvas-only Part public member removal with imported geometry and standard Undo PASS',locale})
  await cmd('workbench.action.closeAllEditors')
}
const testNamedSource=async()=>{
  const doc=await open('named-source.ts'),original=doc.getText()
  const selected='const selected=(box.',selectedAt=()=>doc.getText().indexOf(selected)+selected.length
  const context=()=>cmd('nuinuiCAD.testTsCanvasCommandContext')
  await until(async()=> (await context()).entrySources.includes(doc.uri.toString()),'actual valid Named Source entry')
  const before=(await context()).entryDiscoveryCounts.independent
  const completions=async()=>{
    const result=await cmd('vscode.executeCompletionItemProvider',doc.uri,doc.positionAt(selectedAt()),'.')
    return (result?.items??[]).filter(item=>item.detail==='Path').map(item=>typeof item.label==='string'?item.label:item.label.label)
  }
  assert.deepEqual(await completions(),['side'])
  assert.deepEqual(await completions(),['side'])
  assert.equal((await context()).entryDiscoveryCounts.independent,before,'same source version must reuse its actual discovery')
  const definition=await cmd('vscode.executeDefinitionProvider',doc.uri,doc.positionAt(selectedAt()+1))
  assert.ok(definition.some(item=>{
    const uri=item.uri??item.targetUri,range=item.range??item.targetSelectionRange
    return uri.toString()===doc.uri.toString()&&doc.offsetAt(range.start)===original.indexOf('box.side=')+'box.'.length&&doc.getText(range)==='side'
  }))
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  const sourceCaret=doc.positionAt(selectedAt()+1)
  editor.selection=new vscode.Selection(sourceCaret,sourceCaret)
  await cmd('workbench.action.focusActiveEditorGroup')
  write({step:'Named F12 chord ready'})
  const expectedDefinition=original.indexOf('box.side=')+'box.'.length
  await until(()=>{
    const actual=vscode.window.activeTextEditor
    const at=actual?.document===doc?doc.offsetAt(actual.selection.active):-1
    return at>=expectedDefinition&&at<=expectedDefinition+'side'.length
  },'actual native F12 selects Named assignment')
  const nativeDefinition=await cmd('vscode.executeDefinitionProvider',doc.uri,doc.positionAt(original.indexOf('normal.ordinary')+'normal.'.length+1))
  assert.ok(nativeDefinition.some(item=>doc.getText(item.range??item.targetSelectionRange)==='ordinary'),'stock TS definition remains available')
  const namedDiagnostics=()=>vscode.languages.getDiagnostics(doc.uri).filter(item=>item.source==='nuinuiCAD'&&/named member/i.test(item.message))
  const editSelected=async(value)=>{
    await replace(doc,original.replace('const selected=(box.side)','const selected=(box.'+value+')'))
    const at=doc.positionAt(selectedAt()+value.length),editor=await vscode.window.showTextDocument(doc)
    editor.selection=new vscode.Selection(at,at)
  }
  await editSelected('')
  await until(async()=> (await completions()).join()==='side','actual native partial-dot completion')
  await cmd('workbench.action.focusActiveEditorGroup')
  write({step:'Named completion chord ready'})
  await until(()=>fs.existsSync(path.join(root,'named-completion-chord-done')),'actual Monaco Named completion widget')
  assert.deepEqual(namedDiagnostics(),[])
  await editSelected('sdie')
  const typo=await until(()=>namedDiagnostics().find(item=>item.message==='Unknown named member: sdie'),'actual named typo diagnostic')
  assert.equal(doc.getText(typo.range),'sdie')
  assert.deepEqual(await completions(),['side'])
  await editSelected('future')
  const late=await until(()=>namedDiagnostics().find(item=>item.message==='Named member is not initialized yet: future'),'actual preceding member diagnostic')
  assert.equal(doc.getText(late.range),'future')
  await editSelected('side')
  await until(()=>namedDiagnostics().length===0,'current valid source clears Named diagnostic')
  assert.equal(doc.getText(),original)
  assert.equal(panels('nuinuiCAD.tsCanvas'),0)
  assert.equal((await observation())?.type==='rendered',false,'ordinary source provider must not invoke Canvas')
  write({step:'actual native Named completion, exact F12 provider and diagnostics without Canvas',before,after:(await context()).entryDiscoveryCounts,source:doc.uri.fsPath})
  await cmd('workbench.action.closeAllEditors')
}
exports.run=async()=>{try{
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='sourceVisualOpen'&&process.env.NUI_TS_VISUAL_UNTRUSTED==='1'){await testRestrictedSourceVisual();write({pass:true});return}
  const extension=vscode.extensions.getExtension('yosomi.nuinuicad');assert.ok(extension);
  if(process.env.NUI_TS_FINITE_COLD_TEST==='1'&&process.env.NUI_TS_CANVAS_TEST_SCENARIO==='curveSideStep'){await testFiniteChoiceCold(extension);write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='sourceVisualOpen'){await testSourceVisualOpen(extension);write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='namedObjectAssist'){await testNamedObjectAssist(extension);write({pass:true});return}
  await extension.activate();
  const theme=process.env.NUI_TS_CANVAS_TEST_THEME
  if(['Default Dark Modern','Default Light Modern','Dark Modern','Light Modern'].includes(theme)){
    const canonical=theme.replace(/^Default /,'')
    const expected=canonical==='Dark Modern'?vscode.ColorThemeKind.Dark:vscode.ColorThemeKind.Light
    await until(()=>vscode.window.activeColorTheme.kind===expected,'actual requested VS Code theme')
    const configured=vscode.workspace.getConfiguration('workbench').get('colorTheme')
    assert.equal(configured.replace(/^Default /,''),canonical)
    write({step:'actual requested VS Code theme',theme:configured,kind:vscode.window.activeColorTheme.kind})
  }
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='namedPublicReference'){await testNamedReference(true);write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='namedReference'){await testNamedReference();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='namedSource'){await testNamedSource();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='belongingRange'){await testBelongingRange();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='selectInstance'){await testSelectInstance();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='clearSelection'){await testClearSelection();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='blankMenu'){await testBlankMenu();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='pickMarkers'){await testPickMarkers();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='keyboardPick'){await testKeyboardPick();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='spacePan'){await testSpacePan();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='viewportGrid'){await testViewportGrid();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='endpointProcessing'){await testEndpointProcessing();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='offsetSource'){await testOffsetSource();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='offsetLine'){await testOffsetLine();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='selectiveMultifile'){await testSelectiveMultifile();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='selectiveMotion'){await testSelectiveMotion();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='selectiveRead'){await testSelectiveRead();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='splitGeometry'){await testSplitGeometry();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='offsetSplit'){await testOffsetSplit();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='extract'){await testExtract();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='bezierFeature'){await testBezierFeature();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='tangentOffset'){await testTangentOffset();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='commonTangent'){await testCommonTangent();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='intersection'){await testIntersection();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='pathPick'){await testPathPick();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='lineDistance'){await testLineDistance();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='entryDiscoveryReuse'){await testEntryDiscoveryReuse();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='commandBoundary'){await testCommandBoundary();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='commandMatrix'){await testCommandMatrix();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='commandMenu'){await testCommandMatrix(true);write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='lineAngle'){await testLineAngle();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='scalarMeasure'){await testScalarMeasure();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='polarLine'){await testPolarLine();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='endpointOverlap'){await testEndpointOverlap();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='curveSideExtracted'){await testExtractedCurveSide();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='endpointConvert'){if(process.env.NUI_TS_ENDPOINT_POLAR_CANCELLATION==='1')await testPolarZeroCancellation();else await testEndpointConvert();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='indexedRelative'){await testIndexedRelative();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='projectionNames'){await testProjectionNames();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='qualifiedMulti'){await testQualifiedMulti();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='qualifiedAbsolute'){await testQualifiedAbsolute();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='sharedAbsolute'){await testSharedAbsolute();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='sharedRelative'){await testSharedRelative();await testSharedRelative(true);write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='nativeEntryHistory'){await testNativeEntryHistory();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='foreignHistory'){await testForeignHistory();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='importedConvert'){await testImportedConvert();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='sourceResidual'){await testSourceResidual();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='sourceConvert'){await testSourceConvert();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='previewArtifactDraft'){await testPreviewArtifactDraft();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='previewArtifact'){await testPreviewArtifact();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='pointCreateMenu'){await testPointCreateMenu();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='pointCreateAnchor'){await testPointCreateAnchor();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='pointCreate'){await testPointCreate();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='numericWrapperDrag'){await testNumericWrapperDrag();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='numericMetadataSource'){await testNumericMetadataSource();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='curveSideStep'){await testCurveSideStep();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='tangentDrag'){await testTangentDrag();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='stationDrag'){await testStationDrag();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='bezierDrag'){await testBezierDrag();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='polarDrag'){await testPolarDrag();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='legacyCartesian'){await testLegacyCartesian();await testCartesian();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='computedReveal'){await testComputedReveal();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='fillInterior'){
    const prefs=vscode.workspace.getConfiguration('nuinuiCAD.canvas.display')
    await prefs.update('showFills',true,vscode.ConfigurationTarget.Workspace)
    await prefs.update('showGeometryNames',true,vscode.ConfigurationTarget.Workspace)
    const doc=await open('fill-legacy.nui'),original=doc.getText(),version=doc.version
    await cmd('nuinuiCAD.openCanvas')
    write({step:'legacy fill witness ready'})
    await until(()=>fs.existsSync(path.join(root,'legacy-fill-confirmed')),'legacy fill selection confirmed')
    assert.equal(doc.getText(),original);assert.equal(doc.version,version)
    await cmd('workbench.action.closeAllEditors')
    const legacyOverlap=await open('fill-overlap.nui'),oldOverlapSource=legacyOverlap.getText(),oldOverlapVersion=legacyOverlap.version
    await cmd('nuinuiCAD.openCanvas')
    write({step:'legacy fill overlap ready'})
    await until(()=>fs.existsSync(path.join(root,'legacy-fill-overlap-confirmed')),'legacy fill overlap verified')
    assert.equal(legacyOverlap.getText(),oldOverlapSource);assert.equal(legacyOverlap.version,oldOverlapVersion)
    await cmd('workbench.action.closeAllEditors')
    await prefs.update('showGeometryNames',false,vscode.ConfigurationTarget.Workspace)
    const ts=await open('fill-display.ts'),source=ts.getText(),revision=ts.version
    await cmd('nuinuiCAD.openCanvas')
    const view=await renderedAfter(0)
    await until(canvasActive,'TS filled Canvas active')
    const renderedCount=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='rendered').length
    const expectSelection=async name=>until(async()=>{const o=await observation();return o?.type==='selection'&&(name===null?o.path===null:o.path?.join('.')===name)?o:undefined},'actual TS fill selection '+name)
    write({step:'TS fill interior ready',view:{viewport:view.viewport,size:view.size}})
    await expectSelection('outline')
    write({step:'TS fill interior selected'})
    await until(async()=>{const o=await observation();return o?.type==='interaction'&&!o.display.showCanvasFills?o:undefined},'TS fill OFF')
    write({step:'TS fill OFF ready'})
    await expectSelection(null)
    write({step:'TS fill OFF cleared'})
    await until(async()=>{const o=await observation();return o?.type==='interaction'&&o.display.showCanvasFills?o:undefined},'TS fill ON')
    write({step:'TS crossing ready'})
    await expectSelection('outline')
    write({step:'TS crossing selected'})
    await expectSelection(null)
    write({step:'TS partial window cleared'})
    assert.equal(ts.getText(),source);assert.equal(ts.version,revision)
    assert.equal((await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='rendered').length,renderedCount)
    await cmd('workbench.action.closeAllEditors')
    const overlap=await open('fill-overlap.ts'),overlapSource=overlap.getText(),overlapVersion=overlap.version
    await cmd('nuinuiCAD.openCanvas')
    const overlapView=await renderedAfter(0)
    await until(canvasActive,'TS fill overlap active')
    const overlapRenderedCount=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='rendered').length
    write({step:'TS fill overlap ready',view:{viewport:overlapView.viewport,size:overlapView.size}})
    await expectSelection('back')
    write({step:'TS overlap back selected'})
    await expectSelection('center')
    write({step:'TS overlap point selected'})
    assert.equal(overlap.getText(),overlapSource);assert.equal(overlap.version,overlapVersion)
    assert.equal((await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='rendered').length,overlapRenderedCount)
    write({pass:true});return
  }
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='styleVisibility'){await testStyleVisibility();await testGlobalHiddenPointReveal();await testFillDisplay();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='geometryAnnotations'){await testGeometryAnnotations();write({pass:true});return}
  if(['nestedRecord','styleNested','layerNested'].includes(process.env.NUI_TS_CANVAS_TEST_SCENARIO)){await testNestedRecord();if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='layerNested')await testLayerPanel();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='copyIdentity'){await testCopyIdentity();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='transformInspection'){await testTransformInspection();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='transform'){await testTransform();await testAggregateTransform();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='between'){await testBetween();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='onLine'){await testOnLine();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='join'){await testJoin();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='reverse'){await testReverse();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='polyline'){await testPolyline();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='arc'){await testArcs();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='inspection'){await testInspection();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='returnGeometry'){await testReturnGeometry();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='expressionStep'){await testExpressionStep();await testNoncartExpressionStep();await testTangentBezierExpressionStep();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='numericStep'){await testNumericStep();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='numericActivation'){const mode=process.env.NUI_TS_ACTIVATION_CASE??'normal';if(mode.startsWith('active-'))await testActiveLocalBlur(mode);else await testNumericActivation();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='numericEpoch'){await testNumericEpoch();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='numericDrag'){await testNumericDrag();write({pass:true});return}
  if(process.env.NUI_TS_CANVAS_TEST_SCENARIO==='freshPick'){await testFreshPick();write({pass:true});return}
  const source=await open('hand.ts');await cmd('nuinuiCAD.openCanvas');
  const first=await renderedAfter(0);write({step:'actual Worker and shared Canvas',first});assert.ok(!first.diagnostic,first.diagnostic);
  assert.equal(first.geometry.find(g=>g.path.join('.')==='curve').segments.length,2);assert.deepEqual(handTip(first),{x:6,y:10});assert.ok(first.viewport.zoom>0);
  const {viewport,size}=first;const tip=handTip(first);const screen={x:size.width/2+viewport.panX+tip.x*viewport.zoom,y:size.height/2+viewport.panY-tip.y*viewport.zoom};
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'click',...screen});
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'confirmOverlap',x:0,y:0})
  const selected=await until(async()=>{const o=await observation();return o?.type==='selection'?o:undefined},'actual Canvas hit');assert.deepEqual(selected.path,['tip']);
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'pan',...screen});
  const panned=await until(async()=>{const o=await observation();return o?.type==='interaction'?o:undefined},'actual Canvas pan');assert.equal(panned.viewport.panX,viewport.panX+20);assert.equal(panned.viewport.panY,viewport.panY+10);
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'zoom',...screen});
  const zoomed=await until(async()=>{const o=await observation();return o?.type==='interaction'&&o.viewport.zoom>viewport.zoom?o:undefined},'actual Canvas zoom');assert.ok(Math.abs(zoomed.viewport.zoom-viewport.zoom*1.1)<1e-9);write({step:'selection pan zoom',selected,panned,zoomed});

  const param=await open('param.ts');await replace(param,'export const tipX=7\n');
  const second=await renderedAfter(first.generation);assert.deepEqual(handTip(second),{x:7,y:10});write({step:'unsaved dependency update',second});
  await replace(param,'export const tipX=NaN\n');const bad=await renderedAfter(second.generation);assert.ok(bad.diagnostic);assert.equal(bad.paths.length,0);write({step:'diagnostic',bad});
  await replace(param,'export const tipX=8\n');const recovered=await renderedAfter(bad.generation);assert.deepEqual(handTip(recovered),{x:8,y:10});write({step:'recovery',recovered});

  // Hold a genuine evaluated result before the Host admits its generation.
  // Change the dependency, then release both actual candidates: only the
  // current result may be drawn. No fixed sleep is the correctness oracle.
  await cmd('nuinuiCAD.testTsCanvasHold',true);await replace(param,'export const tipX=9\n');
  const old=await until(async()=>{const o=await observation();return o?.type==='candidate'?o:undefined},'held obsolete result');
  await replace(param,'export const tipX=10\n');
  const current=await until(async()=>{const o=await observation();return o?.type==='candidate'&&o.generation>old.generation?o:undefined},'new result held');
  await cmd('nuinuiCAD.testTsCanvasHold',false);
  const resumed=await renderedAfter(recovered.generation);assert.equal(resumed.generation,current.generation);assert.deepEqual(handTip(resumed),{x:10,y:10});
  const history=await cmd('nuinuiCAD.testTsCanvasHistory');
  // The obsolete Worker really finished, so its transport observability
  // remains in history. Neither a display nor artifact confirmation may
  // escape the Host's generation gate.
  assert.ok(history.some(o=>o.generation===old.generation&&o.type==='previewArtifactObserved'&&o.phase==='worker'))
  assert.ok(!history.some(o=>o.generation===old.generation&&(o.type==='rendered'||o.type==='referenceDraftDisplay'||(o.type==='previewArtifactObserved'&&o.phase==='confirmed'))))
  write({step:'stale result rejected',old,current,resumed});

  await param.save();await source.save();await cmd('workbench.action.closeAllEditors');
  await open('plain.ts');const noPreview=panels('nuinuiCAD.tsCanvas');await cmd('nuinuiCAD.openCanvas');assert.equal(panels('nuinuiCAD.tsCanvas'),noPreview);
  const reopen=await open('hand.ts');await cmd('nuinuiCAD.openCanvas');const again=await renderedAfter(0);assert.deepEqual(handTip(again),{x:10,y:10});write({step:'source reopen',again});
  await cmd('workbench.action.closeAllEditors');
  const multi=await open('multi.ts');
  const selectPreview=async(next,name,x)=>{
    await vscode.window.showTextDocument(multi,{viewColumn:vscode.ViewColumn.One});
    const opening=cmd('nuinuiCAD.openCanvas');
    await until(async()=>{const e=await cmd('nuinuiCAD.testTsCanvasDiscovery');return e?.join() === 'first,second'},'named preview discovery');
    if(next)await cmd('workbench.action.quickOpenSelectNext');
    await cmd('workbench.action.acceptSelectedQuickOpenItem');await opening;
    const result=await until(async()=>{const v=await observation();return v?.type==='rendered'&&v.viewName===name?v:undefined},'selected preview '+name);
    assert.ok(!result.diagnostic);assert.deepEqual(result.geometry.find(g=>g.path.join('.')==='marker').point,{x,y:2});return result;
  };
  const beforeChoice=multi.getText()
  await vscode.window.showTextDocument(multi,{viewColumn:vscode.ViewColumn.One})
  const staleOpen=cmd('nuinuiCAD.openCanvas')
  await until(async()=>{const e=await cmd('nuinuiCAD.testTsCanvasDiscovery');return e?.join()==='first,second'},'native preview roster before stale choice')
  const stalePanelCount=panels('nuinuiCAD.tsCanvas')
  await replace(multi,beforeChoice.replace('export const first','const first'))
  await cmd('workbench.action.acceptSelectedQuickOpenItem');await staleOpen
  assert.equal(panels('nuinuiCAD.tsCanvas'),stalePanelCount,'changed entry cannot reuse initial preview choice')
  await replace(multi,beforeChoice)
  const firstView=await selectPreview(false,'first',11);const secondView=await selectPreview(true,'second',22);write({step:'multiple explicit preview selection including stale roster rejection',firstView,secondView});
  await cmd('workbench.action.closeAllEditors');
  const navDoc=await open('navigation.ts');await cmd('nuinuiCAD.openCanvas');
  const navView=await renderedAfter(0);assert.ok(!navView.diagnostic,navView.diagnostic);
  const navPoint=navView.geometry.find(g=>g.path.join('.')==='second.mark').point;
  assert.deepEqual(navPoint,{x:30,y:2});
  const navScreen={x:navView.size.width/2+navView.viewport.panX+navPoint.x*navView.viewport.zoom,y:navView.size.height/2+navView.viewport.panY-navPoint.y*navView.viewport.zoom};
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'click',...navScreen});
  const selectedNav=await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='second.mark'?o:undefined},'selected second occurrence');
  await until(canvasActive,'selected Canvas active for F12');
  await cmd('nuinuiCAD.goToSourceDefinitionFromCanvasShortcut');
  const definitionEditor=await until(()=>{const e=vscode.window.activeTextEditor;return e?.document.fileName.endsWith('nav-piece.ts')&&e.document.getText(e.selection)==='point(x,2)'?e:undefined},'actual F12 across file');
  assert.equal(definitionEditor.document.getText(definitionEditor.selection),'point(x,2)');
  write({step:'cross file F12',source:definitionEditor.document.fileName,selection:definitionEditor.document.getText(definitionEditor.selection),panels:panels('nuinuiCAD.tsCanvas'),observation:await observation()});
  await cmd('nuinuiCAD.revealInCanvas');
  const roundtrip=await until(async()=>{const o=await observation();if(o?.type==='navigation'&&!o.target)throw Error('Round trip rejected: '+JSON.stringify(o));return o?.type==='revealApplied'?o:undefined},'round trip second occurrence');
  assert.deepEqual(roundtrip.paths,[['second','mark']]);
  const editor=await vscode.window.showTextDocument(navDoc,{viewColumn:vscode.ViewColumn.One});
  const caret=navDoc.positionAt(navDoc.getText().indexOf('Piece({x:10})')+3);editor.selection=new vscode.Selection(caret,caret);
  await cmd('nuinuiCAD.revealInCanvas');
  const group=await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.request!==roundtrip.request?o:undefined},'first part invocation reveal');
  assert.ok(group.paths.length>1);assert.ok(group.paths.every(p=>p[0]==='first'));
  await until(canvasActive,'Reveal activates the selected Canvas');
  await cmd('nuinuiCAD.goToSourceDefinition');
  const invocation=await until(()=>{const e=vscode.window.activeTextEditor;return e?.document===navDoc&&e.document.getText(e.selection)==='Piece({x:10})'?e:undefined},'instance caller navigation');
  assert.equal(invocation.document.getText(invocation.selection),'Piece({x:10})');
  // Ambiguous array producer is not substituted with the first instance.
  const previousRequest=(await observation()).request;
  const arr=navDoc.positionAt(navDoc.getText().indexOf('Piece({x})')+3);invocation.selection=new vscode.Selection(arr,arr);
  await cmd('nuinuiCAD.revealInCanvas');
  const refused=await until(async()=>{const o=await observation();return o?.type==='navigation'&&o.request>previousRequest?o:undefined},'ambiguous reveal refused');
  assert.equal(refused.target,undefined);assert.equal(vscode.window.activeTextEditor?.document,navDoc);
  // A local TS import still uses the real built-in definition provider.
  const imported=navDoc.positionAt(navDoc.getText().indexOf('Piece({x:10})')+2);
  const definitions=await cmd('vscode.executeDefinitionProvider',navDoc.uri,imported);
  assert.ok(definitions?.some(d=>(d.uri??d.targetUri).fsPath.endsWith('nav-piece.ts')));
  await cmd('workbench.action.focusSecondEditorGroup');
  await until(canvasActive,'native Canvas focus after group switch');
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'fit',x:0,y:0});
  const fitted=await until(async()=>{const o=await observation();return o?.type==='interaction'?o:undefined},'fit actual preview');
  const arrayPoint=navView.geometry.find(g=>g.path.join('.')==='array.1.mark').point;
  const arrayScreen={x:navView.size.width/2+fitted.viewport.panX+arrayPoint.x*fitted.viewport.zoom,y:navView.size.height/2+fitted.viewport.panY-arrayPoint.y*fitted.viewport.zoom};
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'click',...arrayScreen});
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='array.1.mark'?o:undefined},'actual second array occurrence');
  await cmd('nuinuiCAD.goToSourceDefinitionFromCanvasShortcut');
  const arrayDefinition=await until(()=>{const e=vscode.window.activeTextEditor;return e?.document.fileName.endsWith('nav-piece.ts')&&e.document.getText(e.selection)==='point(x,2)'?e:undefined},'array occurrence definition');
  const arrayRequest=(await observation()).request;
  await cmd('nuinuiCAD.revealInCanvas');
  const arrayRoundtrip=await until(async()=>{const o=await observation();return o?.type==='revealApplied'&&o.request>arrayRequest?o:undefined},'array occurrence round trip');
  assert.deepEqual(arrayRoundtrip.paths,[['array','1','mark']]);

  // Retire the actual selected occurrence before the new result is admitted.
  await vscode.window.showTextDocument(arrayDefinition.document,{viewColumn:vscode.ViewColumn.One,preview:false});
  await cmd('nuinuiCAD.testTsCanvasHold',true);
  await replace(arrayDefinition.document,arrayDefinition.document.getText().replace('return {mark,line:','return {line:'));
  const held=await until(async()=>{const o=await observation();return o?.type==='candidate'&&o.generation>navView.generation?o:undefined},'held changed preview');
  const markerCaret=arrayDefinition.document.positionAt(arrayDefinition.document.getText().indexOf('point(x,2)')+2);
  const changedEditor=vscode.window.activeTextEditor;changedEditor.selection=new vscode.Selection(markerCaret,markerCaret);
  await cmd('nuinuiCAD.revealInCanvas');assert.equal(vscode.window.activeTextEditor.document,arrayDefinition.document);
  await cmd('nuinuiCAD.testTsCanvasHold',false);
  const removed=await renderedAfter(navView.generation);assert.ok(!removed.paths.some(p=>p.at(-1)==='mark'));
  assert.equal(removed.generation,held.generation);
  await cmd('nuinuiCAD.revealInCanvas');
  const deleted=await until(async()=>{const o=await observation();return o?.type==='navigation'&&o.generation===removed.generation?o:undefined},'deleted occurrence rejected');
  assert.equal(deleted.target,undefined);
  await arrayDefinition.document.save();
  write({step:'registered TS source and Canvas round trip',selectedNav,roundtrip,group,arrayRoundtrip,deleted,nativeDefinition:true});
  await cmd('workbench.action.closeAllEditors');
  const mixedDoc=await open('mixed-occurrences.ts');await cmd('nuinuiCAD.openCanvas');
  const mixedView=await renderedAfter(0);assert.ok(mixedView.geometry.some(g=>g.path.join('.')==='whole'));const endpoint=mixedView.geometry.find(g=>g.path.join('.')==='endpoint').point;
  assert.deepEqual(endpoint,{x:30,y:0});
  const mixedEditor=await vscode.window.showTextDocument(mixedDoc,{viewColumn:vscode.ViewColumn.One,preview:false});
  const mixedCaret=mixedDoc.positionAt(mixedDoc.getText().indexOf('segment(point')+2);mixedEditor.selection=new vscode.Selection(mixedCaret,mixedCaret);
  await cmd('nuinuiCAD.revealInCanvas');
  const mixedRefusal=await until(async()=>{const o=await observation();return o?.type==='navigation'?o:undefined},'mixed result/projection ambiguity');
  assert.equal(mixedRefusal.target,undefined);assert.equal(vscode.window.activeTextEditor?.document,mixedDoc);
  await cmd('workbench.action.focusSecondEditorGroup');await until(canvasActive,'mixed Canvas activated');
  const endpointScreen={x:mixedView.size.width/2+mixedView.viewport.panX+endpoint.x*mixedView.viewport.zoom,y:mixedView.size.height/2+mixedView.viewport.panY-endpoint.y*mixedView.viewport.zoom};
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'click',...endpointScreen});
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='endpoint'?o:undefined},'actual endpoint-only occurrence');
  await cmd('nuinuiCAD.goToSourceDefinitionFromCanvasShortcut');
  const mixedDefinition=await until(()=>{const e=vscode.window.activeTextEditor;return e?.document===mixedDoc&&e.document.getText(e.selection)==='segment(point(x,0),point(x,10))'?e:undefined},'endpoint producer definition');
  assert.ok(mixedDefinition);
  await cmd('nuinuiCAD.revealInCanvas');
  const mixedRoundtrip=await until(async()=>{const o=await observation();return o?.type==='revealApplied'?o:undefined},'endpoint occurrence roundtrip');
  assert.deepEqual(mixedRoundtrip.paths,[['endpoint']]);await until(canvasActive,'mixed reveal actual activation');
  write({step:'mixed whole and endpoint occurrence',mixedRefusal,mixedRoundtrip});
  await cmd('workbench.action.closeAllEditors');
  const pickDoc=await open('pick.ts');await cmd('nuinuiCAD.openCanvas')
  let pickView=await renderedAfter(0);assert.ok(!pickView.diagnostic)
  const pickPoint=async(marker,expect,view,name='target',draft=false)=>{
    const editor=await vscode.window.showTextDocument(pickDoc,{viewColumn:vscode.ViewColumn.One,preview:false})
    const offset=pickDoc.getText().indexOf(marker)+marker.length
    editor.selection=new vscode.Selection(pickDoc.positionAt(offset),pickDoc.positionAt(offset))
    if(draft){
      const display=await until(async()=>{const o=await observation();return o?.type==='referenceDraftDisplay'&&o.predecessor===view.generation?o:undefined},'existing single trailing blank remains a certified draft');
      assert.deepEqual(display.geometry,view.geometry);
    }
    await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'registered reference Pick activates Canvas')
    const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'actual Pick view ready')
    const point=view.geometry.find(g=>g.path.join('.')===name).point
    const screen={x:ready.size.width/2+ready.viewport.panX+point.x*ready.viewport.zoom,y:ready.size.height/2+ready.viewport.panY-point.y*ready.viewport.zoom}
    await cmd('nuinuiCAD.testTsCanvasInput',{action:'click',...screen})
    await confirmPick(ready)
    try{await until(()=>pickDoc.getText().includes(expect),'verified reference edit')}
    catch(error){write({step:'pick failure state',text:pickDoc.getText(),observation:await observation(),history:(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(x=>x.type.startsWith('referencePick'))});throw error}
    await until(()=>vscode.window.activeTextEditor?.document===pickDoc&&vscode.window.tabGroups.activeTabGroup.activeTab?.input?.uri?.fsPath===pickDoc.uri.fsPath,'return to actual native Source tab')
    return renderedAfter(view.generation)
  }
  pickView=await pickPoint('/* keep */ en','/* keep */ target)',pickView)
  assert.deepEqual(pickView.geometry.find(g=>g.path.join('.')==='positional').end,{x:20,y:15})
  // The pick itself already returned to the native Source tab above.
  // Undo/Redo is a separate Source-editor action: explicitly focus that
  // editor, as a user clicking it would, so Webview focus transfer timing
  // cannot route the general Undo command to the wrong surface.
  await sourceUndoOrRedo(pickDoc,'undo',()=>pickDoc.getText().includes('/* keep */ end)'))
  await cmd('nuinuiCAD.openCanvas')
  const undone=await until(async()=>{const o=await observation();return o?.type==='rendered'&&o.viewName==='pick'&&o.geometry?.find(g=>g.path.join('.')==='positional')?.end?.x===10?o:undefined},'actual reevaluation after native Undo')
  assert.ok(pickDoc.getText().includes('/* keep */ end)'))
  assert.deepEqual(undone.geometry.find(g=>g.path.join('.')==='positional').end,{x:10,y:0})
  await sourceUndoOrRedo(pickDoc,'redo',()=>pickDoc.getText().includes('/* keep */ target)'))
  await cmd('nuinuiCAD.openCanvas')
  pickView=await until(async()=>{const o=await observation();return o?.type==='rendered'&&o.viewName==='pick'&&o.geometry?.find(g=>g.path.join('.')==='positional')?.end?.x===20?o:undefined},'actual reevaluation after native Redo')
  assert.ok(pickDoc.getText().includes('/* keep */ target)'))
  pickView=await pickPoint('/* keep shorthand */ en','/* keep shorthand */ end: other}',pickView,'other')
  assert.deepEqual(pickView.geometry.find(g=>g.path.join('.')==='named').end,{x:-10,y:10})
  write({step:'registered Reference Pick with proposed real Worker, exact comment retention and Undo/Redo',pickView})
  // The previous valid drawing is only a provisional Pick display for the
  // exact emptied slot. It does not restore ordinary Reveal/Copy authority.
  await replace(pickDoc,pickDoc.getText().replace('/* keep */ target)','/* keep */ )'))
  pickView=await pickPoint('/* keep */ ','/* keep */ draftTarget)',pickView,'draftTarget',true)
  assert.ok(!pickView.diagnostic,pickView.diagnostic)
  assert.deepEqual(pickView.geometry.find(g=>g.path.join('.')==='positional').end,{x:5,y:18})
  write({step:'exact provisional draft reference hole verified and committed',pickView})
  const pickStart=async()=>{
    const editor=await vscode.window.showTextDocument(pickDoc,{viewColumn:vscode.ViewColumn.One,preview:false})
    const pos=pickDoc.positionAt(pickDoc.getText().indexOf('/* keep */ draftTarget')+'/* keep */ draft'.length)
    editor.selection=new vscode.Selection(pos,pos)
    await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'pick activated for refusal control')
    return until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'pick ready for refusal control')
  }
  const clickTarget=async ready=>{
    const point=pickView.geometry.find(g=>g.path.join('.')==='target').point
    await cmd('nuinuiCAD.testTsCanvasInput',{action:'click',x:ready.size.width/2+ready.viewport.panX+point.x*ready.viewport.zoom,y:ready.size.height/2+ready.viewport.panY-point.y*ready.viewport.zoom})
  }
  const cancelReady=await pickStart();const unchanged=pickDoc.getText()
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'cancel',x:0,y:0})
  await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='finished'?o:undefined},'pick cancel received')
  await clickTarget(cancelReady)
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='target'?o:undefined},'ordinary selection after cancel')
  assert.equal(pickDoc.getText(),unchanged)
  await cmd('nuinuiCAD.copyCanvasReference')
  const copied=await until(async()=>{const o=await observation();return o?.type==='referenceCopyResult'?o:undefined},'registered copy reference without system clipboard')
  assert.equal(copied.expression,'target')
  const staleReady=await pickStart()
  await cmd('nuinuiCAD.testTsCanvasHoldPick',true);await clickTarget(staleReady)
  await confirmPick(staleReady)
  const staleProof=await until(async()=>{const o=await observation();return o?.type==='referencePickVerified'?o:undefined},'genuine held proposal result')
  const changed=pickDoc.getText()+'// intervening edit\n'
  await replace(pickDoc,changed)
  await cmd('nuinuiCAD.testTsCanvasHoldPick',false)
  const afterStale=await renderedAfter(pickView.generation);assert.ok(!afterStale.diagnostic)
  assert.equal(pickDoc.getText(),changed)
  write({step:'registered cancel, scoped copy, and stale proposal rejected',copied,staleRequest:staleProof.request})
  await pickDoc.save();await cmd('workbench.action.closeAllEditors');
  const copyDoc=await open('copy-proposal.ts');
  const copyEditor=vscode.window.activeTextEditor,copySource=copyDoc.getText(),copyVersion=copyDoc.version;
  const copyOffset=copySource.indexOf('segment(a,end)')+'segment(a,'.length;
  const cursor=copyDoc.positionAt(copyOffset);copyEditor.selection=new vscode.Selection(cursor,cursor);
  await cmd('nuinuiCAD.openCanvas');
  let copyView=await renderedAfter(0);assert.ok(!copyView.diagnostic,copyView.diagnostic);
  await until(canvasActive,'copy proposal canvas active');
  const clickCopy=async name=>{
    const point=copyView.geometry.find(g=>g.path.join('.')===name).point;
    await cmd('nuinuiCAD.testTsCanvasInput',{action:'click',x:copyView.size.width/2+copyView.viewport.panX+point.x*copyView.viewport.zoom,y:copyView.size.height/2+copyView.viewport.panY-point.y*copyView.viewport.zoom});
    await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')===name?o:undefined},'copy target '+name);
  };
  const allCopyHistory=async()=> (await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type.startsWith('referenceCopy'));
  const copyHistoryStart=(await allCopyHistory()).length;
  const copyHistory=async()=> (await allCopyHistory()).slice(copyHistoryStart);
  const copyResult=async after=>until(async()=>{const history=await copyHistory();return history.find(o=>o.type==='referenceCopyResult'&&o.request>after)},'copy result');
  const copyStatus=async after=>until(async()=>{const history=await copyHistory();return history.find(o=>o.type==='referenceCopyStatus'&&o.request>after)},'copy finished');
  await clickCopy('fast');await cmd('nuinuiCAD.copyCanvasReference');
  const fastCopy=await copyResult(0);assert.equal(fastCopy.expression,'fast');
  assert.ok(!(await copyHistory()).some(o=>o.type==='referenceCopyVerified'&&o.request===fastCopy.request),'stable Copy must not run a proposal');
  await clickCopy('items.0');await cmd('nuinuiCAD.copyCanvasReference');
  const verifiedCopy=await copyResult(fastCopy.request);assert.equal(verifiedCopy.expression,'items[0]!');
  assert.ok((await copyHistory()).some(o=>o.type==='referenceCopyVerified'&&o.request===verifiedCopy.request&&o.outputs&&o.uses));
  await clickCopy('changed.0');await cmd('nuinuiCAD.copyCanvasReference');
  const deniedCopy=await copyStatus(verifiedCopy.request);assert.match(deniedCopy.diagnostic,/could not be verified/);
  assert.ok(!(await copyHistory()).some(o=>o.type==='referenceCopyResult'&&o.request===deniedCopy.request));
  // Retire an actual held valid result when the selected geometry changes.
  await clickCopy('items.0');await cmd('nuinuiCAD.testTsCanvasHoldPick',true);await cmd('nuinuiCAD.copyCanvasReference');
  const heldCopy=await until(async()=>{const o=await observation();return o?.type==='referenceCopyVerified'&&o.request>deniedCopy.request?o:undefined},'actual held Copy proof');
  await clickCopy('fast');const cancelledCopy=await copyStatus(deniedCopy.request);assert.equal(cancelledCopy.request,heldCopy.request);
  await cmd('nuinuiCAD.testTsCanvasHoldPick',false);
  assert.ok(!(await copyHistory()).some(o=>o.type==='referenceCopyResult'&&o.request===heldCopy.request));
  assert.equal(copyDoc.getText(),copySource);assert.equal(copyDoc.version,copyVersion);
  await clickCopy('items.0');await cmd('nuinuiCAD.testTsCanvasHoldPick',true);await cmd('nuinuiCAD.copyCanvasReference');
  const staleCopy=await until(async()=>{const o=await observation();return o?.type==='referenceCopyVerified'&&o.request>heldCopy.request?o:undefined},'actual held Copy proof before source change');
  const editedCopySource=copySource+'// author edit while proof pending\n';
  await replace(copyDoc,editedCopySource);
  await cmd('nuinuiCAD.testTsCanvasHoldPick',false);
  copyView=await renderedAfter(copyView.generation);assert.ok(!copyView.diagnostic);
  assert.ok(!(await copyHistory()).some(o=>o.type==='referenceCopyResult'&&o.request===staleCopy.request));
  assert.equal(copyDoc.getText(),editedCopySource);
  const editedCopyVersion=copyDoc.version;
  // The current minimal geometry SDK has no Path-consuming geometry
  // argument. Copy a genuine whole path at a generic lexical Source
  // context, where the previously evaluated direct Path binding is stable.
  const pathEditor=await vscode.window.showTextDocument(copyDoc,{viewColumn:vscode.ViewColumn.One,preview:false});
  const anchor=copyDoc.positionAt(copySource.indexOf('  return {'));
  pathEditor.selection=new vscode.Selection(anchor,anchor);
  await cmd('workbench.action.focusSecondEditorGroup');await until(canvasActive,'current Canvas active for whole path Copy');
  const line=copyView.geometry.find(g=>g.path.join('.')==='line');
  const center={x:(line.start.x+line.end.x)/2,y:(line.start.y+line.end.y)/2};
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'click',x:copyView.size.width/2+copyView.viewport.panX+center.x*copyView.viewport.zoom,y:copyView.size.height/2+copyView.viewport.panY-center.y*copyView.viewport.zoom});
  await until(async()=>{const o=await observation();return o?.type==='selection'&&o.path?.join('.')==='line'?o:undefined},'selected whole path for Copy');
  await cmd('nuinuiCAD.copyCanvasReference');const pathCopy=await copyResult(staleCopy.request);assert.equal(pathCopy.expression,'line');
  assert.ok(!(await copyHistory()).some(o=>o.type==='referenceCopyVerified'&&o.request===pathCopy.request));
  assert.equal(copyDoc.getText(),editedCopySource);assert.equal(copyDoc.version,editedCopyVersion);
  write({step:'registered Copy fast path, exact proposed indexed reference, wrong identity, stale selection/source refusal, whole path Copy; no source edits',fastCopy,verifiedCopy,deniedCopy,cancelledCopy,staleCopy:{request:staleCopy.request},pathCopy});
  await copyDoc.save();
  await cmd('workbench.action.closeAllEditors');
  await open('isolation.ts');await cmd('nuinuiCAD.openCanvas');const isolated=await renderedAfter(0);
  assert.ok(!isolated.diagnostic,isolated.diagnostic);assert.deepEqual(isolated.geometry[0].point,{x:1,y:2});write({step:'actual opaque Worker network denied',isolated});
  await cmd('workbench.action.closeAllEditors');
  const slow=await open('slow.ts');await cmd('nuinuiCAD.openCanvas');const timeout=await renderedAfter(0);assert.match(timeout.diagnostic,/timed out/);
  await replace(slow,slow.getText().replace('while(true){}',''));const fast=await renderedAfter(timeout.generation);assert.ok(!fast.diagnostic);assert.deepEqual(fast.geometry[0].point,{x:1,y:2});write({step:'actual Worker timeout and recovery',timeout,fast});
  await slow.save();await cmd('workbench.action.closeAllEditors');
  await open('legacy.nui');const before=panels('nuinuiCAD.canvas');await cmd('nuinuiCAD.openCanvas');await until(()=>panels('nuinuiCAD.canvas')>before,'registered legacy Canvas');write({step:'legacy Canvas route',pass:true});
  await cmd('workbench.action.closeAllEditors');
  write({pass:true});
}catch(e){write({error:String(e),stack:e.stack});throw e;}};

async function testFreshPick(){
  const freshDoc=await open('fresh-pick.ts');await cmd('nuinuiCAD.openCanvas')
  let freshView=await renderedAfter(0);assert.ok(!freshView.diagnostic)
  const insertEditor=await vscode.window.showTextDocument(freshDoc,{viewColumn:vscode.ViewColumn.One,preview:false});
  const insertAt=freshDoc.positionAt(freshDoc.getText().indexOf('  return {a,b,c,front,items}'));
  const previousHistory=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='rendered'||o.type==='referenceDraftDisplay').length;
  // Use the real native snippet session and real Tab-navigation command.
  // The blanks are actual selected placeholder spans, not fake identifiers.
  assert.ok(await insertEditor.insertSnippet(new vscode.SnippetString('  const added=segment(${1: },${2: })\n'),new vscode.Range(insertAt,insertAt),{keepWhitespace:true}));
  const displayDraftAfter=async(previous)=>{
    const draft=await until(async()=>{const o=await observation();return o?.type==='referenceDraftDisplay'&&o.generation>previous?o:undefined},'verified blank displays previous geometry before Pick');
    assert.equal(draft.predecessor,freshView.generation);assert.deepEqual(draft.geometry,freshView.geometry);
    assert.match(draft.status,/Draft.*previous Canvas.*Option\+Enter/);
    const history=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='rendered'||o.type==='referenceDraftDisplay').slice(previousHistory);
    assert.ok(!history.some(o=>o.type==='rendered'&&o.generation===draft.generation),'draft must not publish ordinary execution or diagnostic');
    return draft;
  };
  const firstDraft=await displayDraftAfter(freshView.generation);
  const priorPoint=firstDraft.geometry.find(g=>g.path.join('.')==='a').point;
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'click',x:firstDraft.size.width/2+firstDraft.viewport.panX+priorPoint.x*firstDraft.viewport.zoom,y:firstDraft.size.height/2+firstDraft.viewport.panY-priorPoint.y*firstDraft.viewport.zoom});
  // A passive previous display never becomes an ordinary selection.
  assert.equal((await observation()).type,'referenceDraftDisplay');
  await cmd('nuinuiCAD.revealInCanvas');
  assert.equal(vscode.window.activeTextEditor?.document,freshDoc,'draft cannot Reveal');
  await cmd('workbench.action.focusSecondEditorGroup');await until(canvasActive,'passive draft Canvas activated');
  await cmd('nuinuiCAD.copyCanvasReference');
  assert.equal((await observation()).type,'referenceDraftDisplay','draft cannot Copy Reference');
  await vscode.window.showTextDocument(freshDoc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false,preview:false});
  const pickFresh=async(name,expected)=>{
    const active=vscode.window.activeTextEditor;
    assert.equal(active?.document,freshDoc);
    assert.equal(freshDoc.getText(active.selection),' ');
    await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'fresh snippet Pick activates Canvas');
    const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'fresh snippet provisional ready');
    const point=freshView.geometry.find(g=>g.path.join('.')===name).point;
    await cmd('nuinuiCAD.testTsCanvasInput',{action:'click',x:ready.size.width/2+ready.viewport.panX+point.x*ready.viewport.zoom,y:ready.size.height/2+ready.viewport.panY-point.y*ready.viewport.zoom});
    await confirmPick(ready)
    try{await until(()=>freshDoc.getText().includes(expected),'fresh snippet selected reference')}
    catch(error){write({step:'fresh failure',text:freshDoc.getText(),observation:await observation(),history:(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(x=>x.type.startsWith('referencePick'))});throw error}
    await until(()=>vscode.window.activeTextEditor?.document===freshDoc&&vscode.window.tabGroups.activeTabGroup.activeTab?.input?.uri?.fsPath===freshDoc.uri.fsPath,'fresh return to Source');
  };
  await pickFresh('a','segment(a, )');
  await displayDraftAfter(firstDraft.generation);
  await cmd('jumpToNextSnippetPlaceholder');
  await until(()=>{const editor=vscode.window.activeTextEditor;return editor?.document===freshDoc&&freshDoc.getText(editor.selection)===' '&&freshDoc.offsetAt(editor.selection.start)===freshDoc.getText().indexOf('segment(a, )')+'segment(a,'.length},'real snippet Tab to second hole');
  await pickFresh('b','segment(a,b)');
  freshView=await renderedAfter(freshView.generation);assert.ok(!freshView.diagnostic,freshView.diagnostic);
  write({step:'registered new two-hole native snippet via Tab, whole proposal verification',text:freshDoc.getText(),freshView});
  const finalFresh=freshDoc.getText();
  await sourceUndoOrRedo(freshDoc,'undo',()=>freshDoc.getText().includes('added=segment(a, )'));
  await sourceUndoOrRedo(freshDoc,'redo',()=>freshDoc.getText()===finalFresh);
  await cmd('nuinuiCAD.openCanvas')
  freshView=await until(async()=>{const o=await observation();return o?.type==='rendered'&&o.viewName==='fresh'&&o.generation===1?o:undefined},'actual reevaluation after fresh snippet Redo');assert.ok(!freshView.diagnostic,freshView.diagnostic);
  write({step:'fresh native Undo and Redo preserve separate slot edits',freshView});
  // Hold the actual rejected compiler completion (not a synthetic
  // diagnostic) and move the caret into the genuinely incomplete slot.
  // The same exact source must be checked again before publishing failure.
  const beforeRace=freshDoc.getText(),raceEditor=await vscode.window.showTextDocument(freshDoc,{viewColumn:vscode.ViewColumn.One,preview:false});
  raceEditor.selection=new vscode.Selection(freshDoc.positionAt(0),freshDoc.positionAt(0));
  await cmd('nuinuiCAD.testTsCanvasHold',true);
  const raceText=beforeRace.replace('  return {a,b,c,front,items}','  const race=segment( , )\n  return {a,b,c,front,items}');
  await replace(freshDoc,raceText);
  const heldFailure=await until(async()=>{const o=await observation();return o?.type==='referenceDraftFailurePending'?o:undefined},'genuine compiler failure held before publication');
  const raceOffset=raceText.indexOf('race=segment(')+'race=segment('.length;
  raceEditor.selection=new vscode.Selection(freshDoc.positionAt(raceOffset),freshDoc.positionAt(raceOffset+1));
  await cmd('nuinuiCAD.testTsCanvasHold',false);
  const raceDisplay=await until(async()=>{const o=await observation();return o?.type==='referenceDraftDisplay'&&o.generation===heldFailure.generation?o:undefined},'current exact draft proved after rejected compile await');
  assert.deepEqual(raceDisplay.geometry,freshView.geometry);
  await replace(freshDoc,beforeRace);freshView=await renderedAfter(raceDisplay.generation);assert.ok(!freshView.diagnostic);
  write({step:'selection enters certified blank while actual compiler rejects',raceDisplay,freshView});
  // A held real rejected compilation cannot resurrect stale draft authority
  // after an unrelated edit, even if the caret later returns to its blank.
  const staleRaceText=beforeRace.replace('  return {a,b,c,front,items}','  const staleRace=segment( , )\n  return {a,b,c,front,items}');
  raceEditor.selection=new vscode.Selection(freshDoc.positionAt(0),freshDoc.positionAt(0));
  await cmd('nuinuiCAD.testTsCanvasHold',true);await replace(freshDoc,staleRaceText);
  const oldFailure=await until(async()=>{const o=await observation();return o?.type==='referenceDraftFailurePending'?o:undefined},'first real draft failure held');
  await replace(freshDoc,staleRaceText+'// intervening edit\n');
  const newFailure=await until(async()=>{const o=await observation();return o?.type==='referenceDraftFailurePending'&&o.generation>oldFailure.generation?o:undefined},'new real failure held');
  const staleRaceOffset=staleRaceText.indexOf('staleRace=segment(')+'staleRace=segment('.length;
  raceEditor.selection=new vscode.Selection(freshDoc.positionAt(staleRaceOffset),freshDoc.positionAt(staleRaceOffset+1));
  await cmd('nuinuiCAD.testTsCanvasHold',false);
  const refusedRace=await renderedAfter(oldFailure.generation);assert.equal(refusedRace.generation,newFailure.generation);assert.ok(refusedRace.diagnostic);assert.deepEqual(refusedRace.paths,[]);
  await replace(freshDoc,beforeRace);freshView=await renderedAfter(refusedRace.generation);assert.ok(!freshView.diagnostic);
  write({step:'held obsolete compiler failure does not grant draft authority',refusedRace,freshView});

  const snippet=async(text,doc=freshDoc,marker='  return {a,b,c,front,items}')=>{
    const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preview:false});
    const pos=doc.positionAt(doc.getText().indexOf(marker));
    assert.ok(await editor.insertSnippet(new vscode.SnippetString(text),new vscode.Range(pos,pos),{keepWhitespace:true}));
  };
  const nextPlaceholder=async(doc=freshDoc)=>{await cmd('jumpToNextSnippetPlaceholder');await until(()=>{const e=vscode.window.activeTextEditor;return e?.document===doc&&doc.getText(e.selection)===' '},'real Tab advances to next blank');};
  // TS accepts a trailing comma even though the required SDK operand
  // is blank. Do not execute this otherwise-transpilable draft.
  const trailingHistory=(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='rendered'||o.type==='referenceDraftDisplay').length;
  await snippet('  const trailing=segment(a, ${1: })\n');
  const trailingView=await until(async()=>{const o=await observation();return o?.type==='referenceDraftDisplay'&&o.predecessor===freshView.generation?o:undefined},'syntactically valid trailing argument is draft before Worker');
  assert.deepEqual(trailingView.geometry,freshView.geometry);
  assert.ok(!(await cmd('nuinuiCAD.testTsCanvasHistory')).filter(o=>o.type==='rendered'||o.type==='referenceDraftDisplay').slice(trailingHistory).some(o=>o.type==='rendered'&&o.generation===trailingView.generation));
  await pickFresh('b','trailing=segment(a, b)');
  freshView=await renderedAfter(freshView.generation);assert.ok(!freshView.diagnostic);
  write({step:'trailing comma certified before execution',freshView});
  await snippet('  const namedFresh=segment({start:${1: },end:/* keep */${2: }})\n');
  await pickFresh('front.handNotch','segment({start:front.handNotch,end:/* keep */ })');
  await nextPlaceholder();
  await pickFresh('items.1','segment({start:front.handNotch,end:/* keep */items[1]!})');
  freshView=await renderedAfter(freshView.generation);assert.ok(!freshView.diagnostic,freshView.diagnostic);
  await snippet('  const mixedFresh=bezier(a,${1: },{startAngle:0,startLength:1,intermediates:[{point:${2: },angle:0,incoming:1,outgoing:1}],endAngle:0,endLength:1})\n');
  await pickFresh('b','bezier(a,b,{');
  await nextPlaceholder();
  await pickFresh('c','intermediates:[{point:c,');
  freshView=await renderedAfter(freshView.generation);assert.ok(!freshView.diagnostic,freshView.diagnostic);
  write({step:'registered named part/array refs and mixed intermediate two-hole snippet',text:freshDoc.getText(),freshView});
  // Erase two values of one previously evaluated call. The old actual
  // role rosters, not a newly inserted call, govern both confirmations.
  const selectBlank=async marker=>{
    const editor=await vscode.window.showTextDocument(freshDoc,{viewColumn:vscode.ViewColumn.One,preview:false});
    const offset=freshDoc.getText().indexOf(marker)+marker.length;
    assert.equal(freshDoc.getText().slice(offset,offset+1),' ');
    editor.selection=new vscode.Selection(freshDoc.positionAt(offset),freshDoc.positionAt(offset+1));
  };
  await replace(freshDoc,freshDoc.getText().replace('added=segment(a,b)','added=segment( , )'));
  await selectBlank('added=segment(');await pickFresh('b','added=segment(b, )');
  await selectBlank('added=segment(b,');await pickFresh('c','added=segment(b,c)');
  freshView=await renderedAfter(freshView.generation);assert.ok(!freshView.diagnostic,freshView.diagnostic);
  await replace(freshDoc,freshDoc.getText().replace('namedFresh=segment({start:front.handNotch,end:/* keep */items[1]!})','namedFresh=segment({start: ,end:/* keep */ })'));
  await selectBlank('namedFresh=segment({start:');await pickFresh('front.handNotch','namedFresh=segment({start:front.handNotch,end:/* keep */ })');
  await selectBlank('namedFresh=segment({start:front.handNotch,end:/* keep */');await pickFresh('items.0','namedFresh=segment({start:front.handNotch,end:/* keep */items[0]!})');
  freshView=await renderedAfter(freshView.generation);assert.ok(!freshView.diagnostic,freshView.diagnostic);
  await replace(freshDoc,freshDoc.getText().replace('mixedFresh=bezier(a,b,','mixedFresh=bezier(a, ,').replace('intermediates:[{point:c,','intermediates:[{point: ,'));
  await selectBlank('mixedFresh=bezier(a,');await pickFresh('b','mixedFresh=bezier(a,b,');
  await selectBlank('intermediates:[{point:');await pickFresh('c','intermediates:[{point:c,');
  freshView=await renderedAfter(freshView.generation);assert.ok(!freshView.diagnostic,freshView.diagnostic);
  write({step:'registered exact multiple erased existing values: positional, named and mixed knot',text:freshDoc.getText(),freshView});

  // An unrelated author edit during a sequence retires its previous
  // Canvas and all partial pick authority; the next blank is not edited.
  const validFresh=freshDoc.getText();
  await snippet('  const staleFresh=segment(${1: },${2: })\n');
  await pickFresh('a','staleFresh=segment(a, )');
  await nextPlaceholder();
  const changedFresh=freshDoc.getText()+'// unrelated\n';
  await replace(freshDoc,changedFresh);
  const staleFreshEditor=await vscode.window.showTextDocument(freshDoc,{viewColumn:vscode.ViewColumn.One,preview:false});
  const staleOffset=freshDoc.getText().indexOf('staleFresh=segment(a, )')+'staleFresh=segment(a,'.length;
  staleFreshEditor.selection=new vscode.Selection(freshDoc.positionAt(staleOffset),freshDoc.positionAt(staleOffset+1));
  await cmd('nuinuiCAD.pickReferenceFromCanvas');
  assert.equal(vscode.window.activeTextEditor?.document,freshDoc);
  assert.equal(freshDoc.getText(),changedFresh);
  const badDraft=await renderedAfter(freshView.generation);assert.ok(badDraft.diagnostic);assert.deepEqual(badDraft.paths,[]);
  await replace(freshDoc,validFresh);
  freshView=await renderedAfter(freshView.generation);assert.ok(!freshView.diagnostic,freshView.diagnostic);
  write({step:'partial fresh draft retired on unrelated edit',freshView});
  // Cancel an active second Pick after the first partial write.
  await snippet('  const cancelFresh=segment(${1: },${2: })\n');
  await pickFresh('a','cancelFresh=segment(a, )');
  await nextPlaceholder();
  const cancelPartial=freshDoc.getText();
  await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'fresh second pick active before Esc');
  const cancelFreshReady=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'fresh ready before Esc');
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'cancel',x:0,y:0});
  await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.request===cancelFreshReady.request&&o.status==='finished'?o:undefined},'fresh cancellation retires partial proof');
  const cancelledEditor=await vscode.window.showTextDocument(freshDoc,{viewColumn:vscode.ViewColumn.One,preview:false})
  const cancelledOffset=freshDoc.getText().indexOf('cancelFresh=segment(a, )')+'cancelFresh=segment(a,'.length;
  cancelledEditor.selection=new vscode.Selection(freshDoc.positionAt(cancelledOffset),freshDoc.positionAt(cancelledOffset+1));
  await cmd('nuinuiCAD.pickReferenceFromCanvas');assert.equal(vscode.window.activeTextEditor?.document,freshDoc);
  assert.equal(freshDoc.getText(),cancelPartial);
  await replace(freshDoc,validFresh);freshView=await renderedAfter(freshView.generation);assert.ok(!freshView.diagnostic);
  write({step:'partial fresh cancelled without later write',freshView});
  // Standard spacing outside the native placeholders remains intact.
  await snippet('  const spacedFresh=bezier(${1: }, ${2: }, {startAngle:0,startLength:1,intermediates:[{point: ${3: },angle:0,incoming:1,outgoing:1}],endAngle:0,endLength:1})\n');
  await pickFresh('a','spacedFresh=bezier(a,  ,');
  await nextPlaceholder();
  await pickFresh('b','spacedFresh=bezier(a, b,');
  await nextPlaceholder();
  await pickFresh('c','intermediates:[{point: c,');
  freshView=await renderedAfter(freshView.generation);assert.ok(!freshView.diagnostic,freshView.diagnostic);
  write({step:'registered conventional spaced three-slot native snippet',text:freshDoc.getText(),freshView});
  await freshDoc.save();await cmd('workbench.action.closeAllEditors');
  const negativeDoc=await open('fresh-negative.ts');await cmd('nuinuiCAD.openCanvas');
  const negativeView=await renderedAfter(0);assert.ok(!negativeView.diagnostic);
  const negativeOriginal=negativeDoc.getText();
  await snippet('  const unverified=segment(${1: },${2: })\n',negativeDoc,'  items[0]=point(20,15)');
  const pickNegative=async(name)=>{
    await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'negative fresh Pick Canvas');
    const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'negative fresh Pick ready');
    const point=negativeView.geometry.find(g=>g.path.join('.')===name).point;
    await cmd('nuinuiCAD.testTsCanvasInput',{action:'click',x:ready.size.width/2+ready.viewport.panX+point.x*ready.viewport.zoom,y:ready.size.height/2+ready.viewport.panY-point.y*ready.viewport.zoom});
    await confirmPick(ready)
    return ready;
  }
  await pickNegative('a');
  await until(()=>negativeDoc.getText().includes('unverified=segment(a, )'),'negative first partial edit');
  await until(()=>vscode.window.activeTextEditor?.document===negativeDoc,'negative first partial returned');
  await nextPlaceholder(negativeDoc);
  const rejectedText=negativeDoc.getText(),negativeReady=await pickNegative('items.0');
  const rejected=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.request===negativeReady.request&&o.status==='finished'?o:undefined},'actual final proposal refusal');
  assert.match(rejected.diagnostic,/could not be verified/);
  assert.equal(negativeDoc.getText(),rejectedText);
  write({step:'final fresh proposal refuses earlier mutable array identity; preserves partial source',rejected});
  await replace(negativeDoc,negativeOriginal);await negativeDoc.save();await cmd('workbench.action.closeAllEditors');
}
