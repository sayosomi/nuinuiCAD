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
