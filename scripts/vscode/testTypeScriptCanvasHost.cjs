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
  throw Error('Timed out: '+description);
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

exports.run=async()=>{try{
  const extension=vscode.extensions.getExtension('yosomi.nuinuicad');assert.ok(extension);await extension.activate();
  const source=await open('hand.ts');await cmd('nuinuiCAD.openCanvas');
  const first=await renderedAfter(0);write({step:'actual Worker and shared Canvas',first});assert.ok(!first.diagnostic,first.diagnostic);
  assert.equal(first.geometry.find(g=>g.path.join('.')==='curve').segments.length,2);assert.deepEqual(handTip(first),{x:6,y:10});assert.ok(first.viewport.zoom>0);
  const {viewport,size}=first;const tip=handTip(first);const screen={x:size.width/2+viewport.panX+tip.x*viewport.zoom,y:size.height/2+viewport.panY-tip.y*viewport.zoom};
  await cmd('nuinuiCAD.testTsCanvasInput',{action:'click',...screen});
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
  const history=await cmd('nuinuiCAD.testTsCanvasHistory');assert.ok(!history.some(o=>o.generation===old.generation));write({step:'stale result rejected',old,current,resumed});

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
  const firstView=await selectPreview(false,'first',11);const secondView=await selectPreview(true,'second',22);write({step:'multiple explicit preview selection',firstView,secondView});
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
  const pickPoint=async(marker,expect,view,name='target')=>{
    const editor=await vscode.window.showTextDocument(pickDoc,{viewColumn:vscode.ViewColumn.One,preview:false})
    const offset=pickDoc.getText().indexOf(marker)+marker.length
    editor.selection=new vscode.Selection(pickDoc.positionAt(offset),pickDoc.positionAt(offset))
    await cmd('nuinuiCAD.pickReferenceFromCanvas');await until(canvasActive,'registered reference Pick activates Canvas')
    const ready=await until(async()=>{const o=await observation();return o?.type==='referencePickStatus'&&o.status==='ready'?o:undefined},'actual Pick view ready')
    const point=view.geometry.find(g=>g.path.join('.')===name).point
    const screen={x:ready.size.width/2+ready.viewport.panX+point.x*ready.viewport.zoom,y:ready.size.height/2+ready.viewport.panY-point.y*ready.viewport.zoom}
    await cmd('nuinuiCAD.testTsCanvasInput',{action:'click',...screen})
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
  await vscode.window.showTextDocument(pickDoc,{viewColumn:vscode.ViewColumn.One,preview:false,preserveFocus:false})
  await cmd('workbench.action.focusActiveEditorGroup')
  await cmd('undo')
  await until(()=>pickDoc.getText().includes('/* keep */ end)'),'actual editor Undo')
  const undone=await renderedAfter(pickView.generation)
  assert.ok(pickDoc.getText().includes('/* keep */ end)'))
  assert.deepEqual(undone.geometry.find(g=>g.path.join('.')==='positional').end,{x:10,y:0})
  await cmd('workbench.action.focusActiveEditorGroup')
  await cmd('redo')
  await until(()=>pickDoc.getText().includes('/* keep */ target)'),'actual editor Redo')
  pickView=await renderedAfter(undone.generation)
  assert.ok(pickDoc.getText().includes('/* keep */ target)'))
  pickView=await pickPoint('/* keep shorthand */ en','/* keep shorthand */ end: other}',pickView,'other')
  assert.deepEqual(pickView.geometry.find(g=>g.path.join('.')==='named').end,{x:-10,y:10})
  write({step:'registered Reference Pick with proposed real Worker, exact comment retention and Undo/Redo',pickView})
  // The previous valid drawing is only a provisional Pick display for the
  // exact emptied slot. It does not restore ordinary Reveal/Copy authority.
  await replace(pickDoc,pickDoc.getText().replace('/* keep */ target)','/* keep */ )'))
  pickView=await pickPoint('/* keep */ ','/* keep */ draftTarget)',pickView,'draftTarget')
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
  const staleProof=await until(async()=>{const o=await observation();return o?.type==='referencePickVerified'?o:undefined},'genuine held proposal result')
  const changed=pickDoc.getText()+'// intervening edit\n'
  await replace(pickDoc,changed)
  await cmd('nuinuiCAD.testTsCanvasHoldPick',false)
  const afterStale=await renderedAfter(pickView.generation);assert.ok(!afterStale.diagnostic)
  assert.equal(pickDoc.getText(),changed)
  write({step:'registered cancel, scoped copy, and stale proposal rejected',copied,staleRequest:staleProof.request})
  await pickDoc.save();await cmd('workbench.action.closeAllEditors');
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
