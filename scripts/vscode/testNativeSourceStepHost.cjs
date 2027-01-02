const vscode=require('vscode'), fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict')
const root=process.env.NUI_NATIVE_STEP_ROOT,log=path.join(root,'native-log.jsonl'),retain=process.env.NUI_NATIVE_STEP_RETAIN==='1'
const write=x=>fs.appendFileSync(log,JSON.stringify({at:Date.now(),...x})+'\n')
const cmd=(c,...a)=>vscode.commands.executeCommand(c,...a)
const wait=async(f,why,timeout=20000)=>{const t=Date.now();while(Date.now()-t<timeout){const x=await f();if(x)return x;await new Promise(r=>setTimeout(r,15))}throw Error(why)}
exports.run=async()=>{
 assert.equal(vscode.env.language,'ja');const ext=vscode.extensions.getExtension('yosomi.nuinuicad');assert(ext);await ext.activate()
 const doc=await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(root,'return.ts')))
 const original=doc.getText()
 // Manifest enablement alone is not execution-time admission. Directly invoke
 // the registered CAD command on a trusted ordinary TypeScript number.
 const plain=await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(root,'plain.ts')))
 const ordinary=await vscode.window.showTextDocument(plain,{viewColumn:vscode.ViewColumn.One,preserveFocus:false,preview:false})
 const plainText=plain.getText(),plainNumber=plainText.indexOf('1')
 ordinary.selection=new vscode.Selection(plain.positionAt(plainNumber),plain.positionAt(plainNumber))
 await cmd('nuinuiCAD.stepSourceValueForward')
 assert.equal(plain.getText(),plainText,'ordinary TypeScript is not a CAD Source Step target')
 const value=()=>/base: point\((-?\d+), 0\)/.exec(doc.getText())?.[1]
 const focus=async()=>{
  const e=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
  await cmd('workbench.action.focusActiveEditorGroup');await cmd('editor.action.selectAll')
  assert.equal(doc.getText(e.selection),doc.getText())
  const start=doc.getText().indexOf('base: point(')+'base: point('.length
  e.selection=new vscode.Selection(doc.positionAt(start),doc.positionAt(start))
  return e
 }
 const fixed={kind:'segment',path:['fixed','line'],start:{x:80,y:40},end:{x:140,y:40}}
 const verifyFixed=render=>{if(retain)assert.deepEqual(render.geometry.find(g=>g.path.join('.')==='fixed.line'),fixed)}
 const phase=async(name,withCanvas)=>{
  const ed=await focus()
  await wait(async()=>{const c=await cmd('nuinuiCAD.testTsCanvasCommandContext');return c.step&&c.nativeStep&&(!withCanvas||c.reveal)},'actual native numeric Source context')
  // The native key burst and exact resource-scoped Open eligibility have
  // different lifetimes. Discovery must settle for the edited version without
  // blocking the stock Source editing route during the burst.
  await wait(async()=>{const c=await cmd('nuinuiCAD.testTsCanvasCommandContext');return c.settled&&c.entrySources.includes(doc.uri.toString())},'current resource entry receipt before keys')
  const changes=[],versions=new Set()
  const d=vscode.workspace.onDidChangeTextDocument(e=>{
   if(e.document!==doc||versions.has(doc.version))return
   versions.add(doc.version);changes.push({dx:value(),at:Date.now()});write({event:'source',phase:name,dx:value(),version:doc.version})
  })
  write({event:'ready',phase:name,focused:vscode.window.state.focused,caret:doc.offsetAt(ed.selection.active),version:doc.version,ctx:await cmd('nuinuiCAD.testTsCanvasCommandContext')})
  try{
   const done=path.join(root,'keys-'+name+'.done')
   await wait(()=>fs.existsSync(done),'physical keys ended')
   const input=JSON.parse(fs.readFileSync(done,'utf8'))
   await wait(()=>value()==='12','all 12 physical Source native steps')
   assert.equal(changes.length,12,'each key creates one standard native editor change')
   let render
   if(withCanvas)render=await wait(async()=>{
    const o=await cmd('nuinuiCAD.testTsCanvasObservation')
    return o?.type==='rendered'&&o.geometry?.some(g=>g.path.join('.')==='hand.tip'&&g.point.x===18+Number(value()))?o:false
   },'native Source ordinary Canvas publication',12000)
   if(render)verifyFixed(render)
   const result={event:'phase-result',phase:name,initial:0,final:value(),changes,input,render,finished:Date.now()}
   write(result)
   await wait(async()=>{const c=await cmd('nuinuiCAD.testTsCanvasCommandContext');return c.settled&&c.entrySources.includes(doc.uri.toString())},'current resource entry receipt after native edits')
   return result
  }finally{d.dispose()}
 }
 await focus()
 await cmd('editor.action.inPlaceReplace.down')
 write({event:'builtin-probe',value:value()})
 assert.equal(value(),'1','native explicit command on base zero')
 await cmd('undo')
 await wait(()=>value()==='0','native undo base zero')
 assert.equal(vscode.window.tabGroups.all.flatMap(g=>g.tabs).filter(t=>t.input?.viewType?.endsWith('nuinuiCAD.tsCanvas')).length,0)
 const stock=await phase('before-canvas',false)

 assert(stock.changes.length>0,'stock keys did not edit')
 write({event:'ready',phase:'ordinary-switch',ctx:await cmd('nuinuiCAD.testTsCanvasCommandContext')})
 await wait(()=>fs.existsSync(path.join(root,'keys-ordinary-switch.done')),'ordinary switch key ended')
 await wait(()=>vscode.window.activeTextEditor?.document===plain,'ordinary Source focused')
 assert.equal(plain.getText(),plainText,'native CAD binding must not consume the key on ordinary TS after a resource switch')
 write({event:'ordinary-switch-pass'})
 const edit=new vscode.WorkspaceEdit();edit.replace(doc.uri,new vscode.Range(doc.positionAt(0),doc.positionAt(doc.getText().length)),original)
 assert(await vscode.workspace.applyEdit(edit))
 await focus();await cmd('nuinuiCAD.openCanvas')
 const base=await wait(async()=>{const o=await cmd('nuinuiCAD.testTsCanvasObservation');return o?.type==='rendered'?o:false},'actual rendered Canvas')
 assert(!base.diagnostic);verifyFixed(base);if(retain)write({event:'retained-base',render:base})
 const canvas=await phase('with-canvas',true)
 if(retain){
   const ed=await focus();await wait(async()=>{const c=await cmd('nuinuiCAD.testTsCanvasCommandContext');return c.step&&c.nativeStep&&c.reveal},'native repeat/held context')
   const beforeCounts=(await cmd('nuinuiCAD.testTsCanvasCommandContext')).numericStepCounts
   const changes=[],initial=Number(value());let last=initial
   const listener=vscode.workspace.onDidChangeTextDocument(e=>{if(e.document!==doc||!e.contentChanges.length)return;const next=Number(value());changes.push({before:last,after:next,version:doc.version});last=next})
   write({event:'retained-base',render:canvas.render})
   write({event:'ready',phase:'retain-more',caret:doc.offsetAt(ed.selection.active),version:doc.version})
   try{
     await wait(()=>fs.existsSync(path.join(root,'keys-retain-more.done')),'actual held and reversed native keys')
     const expected=Number(value());assert(changes.some(c=>c.after===c.before-1)&&changes.some(c=>c.after===c.before+1),'both actual directions must write')
     assert(changes.length<=8&&changes.every(c=>Math.abs(c.after-c.before)===1),'no replay or non-native step')
     const rendered=async(x)=>wait(async()=>{const o=await cmd('nuinuiCAD.testTsCanvasObservation');return o?.type==='rendered'&&o.geometry?.some(g=>g.path.join('.')==='hand.tip'&&g.point.x===18+x)?o:false},'actual current ordinary Canvas after Step',12000)
     verifyFixed(await rendered(expected))
     write({event:'retain-more-result',initial,expected,changes,offered:8,beforeCounts,afterCounts:(await cmd('nuinuiCAD.testTsCanvasCommandContext')).numericStepCounts})
     listener.dispose()
     await cmd('undo');await wait(()=>Number(value())!==expected,'actual native Undo changes Source');const undone=Number(value());verifyFixed(await rendered(undone))
     await cmd('redo');await wait(()=>Number(value())===expected,'actual native Redo restores Source');verifyFixed(await rendered(expected))
     write({event:'retain-undo-redo',expected,undone,redo:Number(value())})
   }finally{listener.dispose()}
 }
 assert(canvas.changes.length>0,'Canvas associated source key did not edit')
 assert.equal(canvas.final,stock.final,'plain Source Step matches native VS Code');assert.equal(canvas.final,'12')
 write({pass:true,stock:{final:stock.final,changes:stock.changes.length,firstMs:stock.changes[0].at-stock.input.start},canvas:{final:canvas.final,changes:canvas.changes.length,firstMs:canvas.changes[0].at-canvas.input.start,finishAfterKeys:canvas.finished-canvas.input.end}})
}
