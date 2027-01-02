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
 const visualComplete=async phase=>{if(retain)await wait(()=>fs.existsSync(path.join(root,'visual-'+phase+'.done')),'actual visual through current accepted Canvas '+phase)}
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
   if(withCanvas)await visualComplete(name)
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
   const ed=await focus();const numericStart=doc.offsetAt(ed.selection.active),literal=value();assert(literal&&doc.getText().slice(numericStart,numericStart+literal.length)===literal)
   // VS Code's stock in-place replacement acts on the single digit at a
   // caret. Select this whole accepted multi-digit literal before testing
   // whole-number reverse/held input (12 → 11, not 12 → 02).
   ed.selection=new vscode.Selection(doc.positionAt(numericStart),doc.positionAt(numericStart+literal.length))
   await wait(async()=>{const c=await cmd('nuinuiCAD.testTsCanvasCommandContext');return c.step&&c.nativeStep&&c.reveal},'native repeat/held context')
   const beforeCounts=(await cmd('nuinuiCAD.testTsCanvasCommandContext')).numericStepCounts
   const changes=[],initial=Number(value());let last=initial
   const listener=vscode.workspace.onDidChangeTextDocument(e=>{if(e.document!==doc||!e.contentChanges.length)return;const next=Number(value());const change={before:last,after:next,version:doc.version,contentChanges:e.contentChanges.map(c=>({start:c.rangeOffset,length:c.rangeLength,text:c.text}))};changes.push(change);write({event:'retain-more-source',...change});last=next})
   write({event:'retained-base',render:canvas.render})
   write({event:'ready',phase:'retain-more',selection:doc.getText(ed.selection),start:doc.offsetAt(ed.selection.start),end:doc.offsetAt(ed.selection.end),version:doc.version})
   try{
     await wait(()=>fs.existsSync(path.join(root,'keys-retain-more.done')),'actual held and reversed native keys')
     const expected=Number(value());write({event:'retain-more-observed',initial,expected,changes,beforeCounts,context:await cmd('nuinuiCAD.testTsCanvasCommandContext')});assert(changes.some(c=>c.after===c.before-1)&&changes.some(c=>c.after===c.before+1),'both actual directions must write')
     assert(changes.length<=8&&changes.every(c=>Math.abs(c.after-c.before)===1),'no replay or non-native step')
     const rendered=async(x,dx=18)=>wait(async()=>{const o=await cmd('nuinuiCAD.testTsCanvasObservation');return o?.type==='rendered'&&o.geometry?.some(g=>g.path.join('.')==='hand.tip'&&g.point.x===dx+x)?o:false},'actual current ordinary Canvas after Step',12000)
     let current=await rendered(expected);verifyFixed(current)
     write({event:'retain-more-result',phase:'retain-more',initial,expected,changes,offered:8,beforeCounts,afterCounts:(await cmd('nuinuiCAD.testTsCanvasCommandContext')).numericStepCounts,render:current})
     await visualComplete('retain-more')
     listener.dispose()
     const history=async(name,prior,expectedText,dx)=>{
       const focused=await focus(),before=doc.getText(),version=doc.version,changes=[]
       const observer=vscode.workspace.onDidChangeTextDocument(e=>{if(e.document===doc&&e.contentChanges.length)changes.push({reason:e.reason,version:doc.version,text:doc.getText()})})
       write({event:'retained-base',render:prior})
       write({event:'ready',phase:name,caret:doc.offsetAt(focused.selection.active),version})
       try{
         await wait(()=>fs.existsSync(path.join(root,'keys-'+name+'.done')),'actual physical history key')
         await wait(()=>doc.version>version&&doc.getText()!==before,'actual native history Source change')
         assert(changes.length>0&&changes.every((change,index)=>change.version===version+index+1&&change.reason===(name.endsWith('-undo')?vscode.TextDocumentChangeReason.Undo:vscode.TextDocumentChangeReason.Redo)),'native history reason')
         if(expectedText!==undefined)assert.equal(doc.getText(),expectedText,'exact native history restored text')
         const latest=await rendered(Number(value()),dx);verifyFixed(latest)
         write({event:'history-result',phase:name,version:doc.version,changes,render:latest})
         await visualComplete(name)
         return latest
       }finally{observer.dispose()}
     }
     const afterStep=doc.getText()
     current=await history('retain-step-undo',current,undefined,18)
     const undone=Number(value())
     current=await history('retain-step-redo',current,afterStep,18)
     assert.equal(Number(value()),expected)
     write({event:'retain-undo-redo',expected,undone,redo:Number(value())})
     // Independent ordinary non-Step native editor edit, then physical
     // history keys against the now fully accepted Source/Canvas state.
     const ordinary=await focus(),ordinaryBefore=doc.getText(),at=ordinaryBefore.indexOf('dx: 18')+'dx: '.length
     assert.equal(ordinaryBefore.slice(at,at+2),'18')
     assert(await ordinary.edit(builder=>builder.replace(new vscode.Range(doc.positionAt(at),doc.positionAt(at+2)),'21'),{undoStopBefore:true,undoStopAfter:true}))
     const ordinaryAfter=doc.getText()
     current=await rendered(expected,21);verifyFixed(current)
     current=await history('retain-history-undo',current,ordinaryBefore,18)
     current=await history('retain-history-redo',current,ordinaryAfter,21)
     assert.equal(Number(value()),expected)
     // The reported non-Cartesian expression literals are ordinary native
     // Source Step targets in the current public gateway, not the hidden
     // certified expression-Step test command.
     for(const group of vscode.window.tabGroups.all)for(const tab of [...group.tabs])if(tab.input?.viewType?.endsWith('nuinuiCAD.tsCanvas'))assert(await vscode.window.tabGroups.close(tab))
     const expr=await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(root,'noncart.ts')))
     await vscode.window.showTextDocument(expr,{viewColumn:vscode.ViewColumn.One,preview:false,preserveFocus:false})
     await cmd('nuinuiCAD.openCanvas')
     let exprRender=await wait(async()=>{const o=await cmd('nuinuiCAD.testTsCanvasObservation');return o?.type==='rendered'&&o.geometry?.some(g=>g.path.join('.')==='ratioPoint')?o:false},'expression Canvas accepted')
     for(const [name,fragment,offset,shape,expectedPoint] of [
       ['angle','88 + 1',5,'anglePoint',n=>({x:10*Math.cos((88+n)*Math.PI/180),y:10*Math.sin((88+n)*Math.PI/180)})],
       ['ratio','(1 + 1) / 10',5,'ratioPoint',n=>({x:2*(1+n),y:0})],
     ]){
       const active=await vscode.window.showTextDocument(expr,{viewColumn:vscode.ViewColumn.One,preserveFocus:false})
       const at=expr.getText().indexOf(fragment)+offset;assert.equal(expr.getText().slice(at,at+1),'1')
       active.selection=new vscode.Selection(expr.positionAt(at),expr.positionAt(at+1))
       await wait(async()=>{const c=await cmd('nuinuiCAD.testTsCanvasCommandContext');return c.nativeStep&&c.step&&c.reveal},'actual ordinary expression numeric context')
       verifyFixed(exprRender);write({event:'retained-base',render:exprRender})
       const phase='retain-expression-'+name,changes=[]
       const changed=vscode.workspace.onDidChangeTextDocument(e=>{if(e.document===expr&&e.contentChanges.length){const change={version:expr.version,text:expr.getText(),changes:e.contentChanges.map(c=>({start:c.rangeOffset,length:c.rangeLength,text:c.text}))};changes.push(change);write({event:'retain-expression-source',phase,...change})}})
       write({event:'ready',phase,version:expr.version})
       try{
         await wait(()=>fs.existsSync(path.join(root,'keys-'+phase+'.done')),'physical expression key burst')
         assert(changes.length>0&&changes.length<=4,'actual accepted native expression keys')
         const n=Number(expr.getText().slice(at,at+1));assert.equal(n,1+changes.length)
         const target=expectedPoint(n)
         exprRender=await wait(async()=>{const o=await cmd('nuinuiCAD.testTsCanvasObservation');const g=o?.geometry?.find(g=>g.path.join('.')===shape);return o?.type==='rendered'&&g?.kind==='point'&&Math.hypot(g.point.x-target.x,g.point.y-target.y)<1e-8?o:false},'actual expression geometry')
         verifyFixed(exprRender);write({event:'retain-expression-result',phase,offered:4,changes,render:exprRender});await visualComplete(phase)
       }finally{changed.dispose()}
     }
   }finally{listener.dispose()}
 }
 assert(canvas.changes.length>0,'Canvas associated source key did not edit')
 assert.equal(canvas.final,stock.final,'plain Source Step matches native VS Code');assert.equal(canvas.final,'12')
 write({pass:true,stock:{final:stock.final,changes:stock.changes.length,firstMs:stock.changes[0].at-stock.input.start},canvas:{final:canvas.final,changes:canvas.changes.length,firstMs:canvas.changes[0].at-canvas.input.start,finishAfterKeys:canvas.finished-canvas.input.end}})
}
