// Isolated real Extension Host. Native Canvas input is delivered by the
// external Electron Mouse driver; this test owns only Source observations,
// the ordinary Open command, and explicit native Undo after a trial.
const vscode=require('vscode'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const config=JSON.parse(fs.readFileSync(process.env.NUINUICAD_VSCODE_PAIRED_DRAG_HOST_CONFIG,'utf8'));
const now=()=>performance.now(),cmd=(name,...args)=>vscode.commands.executeCommand(name,...args);
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const write=(file,value)=>{const tmp=file+'.tmp';fs.writeFileSync(tmp,JSON.stringify(value));fs.renameSync(tmp,file)};
async function wait(check,timeout,label){const deadline=now()+timeout;while(now()<deadline){const value=check();if(value)return value;await pause(25)}throw Error(label)}
exports.run=async()=>{
  let listener,document,canonicalRoot;const changes=[],undos=[],aliasChanges=[];
  const samePhysicalRoot=doc=>{if(doc.uri.scheme!=='file'||!canonicalRoot)return false;try{return fs.realpathSync(doc.uri.fsPath)===canonicalRoot}catch{return false}};
  const physicalRootDocuments=()=>vscode.workspace.textDocuments.filter(samePhysicalRoot).map(doc=>({documentUri:doc.uri.toString(),version:doc.version,text:doc.getText(),dirty:doc.isDirty}));
  const snapshot=async()=>({hostPid:process.pid,documentUri:document.uri.toString(),version:document.version,text:document.getText(),dirty:document.isDirty,changes:[...changes],undos:[...undos],aliasChanges:[...aliasChanges],physicalRootDocuments:physicalRootDocuments(),requests:await cmd('nuinuiCAD.testPairedNativeDragHostRequests')});
  try{
    assert(['legacy','typescript'].includes(config.side));assert(process.env.NUINUICAD_VSCODE_PAIRED_DRAG_CAPTURE==='1');
    await wait(()=>fs.existsSync(config.viewportReady),30000,'viewport setup');
    const extension=vscode.extensions.getExtension('yosomi.nuinuicad');assert(extension);await extension.activate();
    assert(await cmd('nuinuiCAD.testPairedNativeDragHostRequests'));
    assert.equal(fs.realpathSync(config.workspace),config.workspace,'canonical scratch workspace required');
    canonicalRoot=fs.realpathSync(path.join(config.workspace,config.rootFile));
    document=await vscode.workspace.openTextDocument(vscode.Uri.file(canonicalRoot));
    assert.equal(document.uri.fsPath,canonicalRoot);assert.deepEqual(physicalRootDocuments().map(d=>d.documentUri),[document.uri.toString()]);
    const initial=document.getText();
    listener=vscode.workspace.onDidChangeTextDocument(event=>{
      if(!event.contentChanges.length)return;
      if(event.document!==document){if(samePhysicalRoot(event.document))aliasChanges.push({documentUri:event.document.uri.toString(),version:event.document.version,text:event.document.getText(),sourceWrittenAt:now()});return;}
      // Capture only in memory at the actual native document event. No disk
      // I/O or browser request between input and current frame acceptance.
      const sourceWrittenAt=now();changes.push({version:document.version,text:document.getText(),sourceWrittenAt,reason:event.reason,changes:event.contentChanges.map(c=>({rangeOffset:c.rangeOffset,rangeLength:c.rangeLength,text:c.text}))});
    });
    await vscode.window.showTextDocument(document,{viewColumn:vscode.ViewColumn.One,preserveFocus:false,preview:false});
    assert.equal(vscode.workspace.getConfiguration('nuinuiCAD.canvas.grid',document.uri).get('snapEnabled'),false);
    await cmd('nuinuiCAD.openCanvas');
    write(config.openedPath,await snapshot());
    let sequence=0;
    // Sequential command mailbox only outside measured gestures. A command
    // that has been seen is never repeated, even after native Undo failure.
    for(;;){
      const next=await wait(()=>fs.existsSync(config.requestPath)&&JSON.parse(fs.readFileSync(config.requestPath,'utf8')).sequence===sequence+1?JSON.parse(fs.readFileSync(config.requestPath,'utf8')):undefined,config.idleTimeoutMs,'drag driver mailbox');
      sequence=next.sequence;
      if(next.action==='undo'){
        assert.equal(document.version,next.beforeVersion);assert.equal(document.getText(),next.beforeText);
        const editor=await vscode.window.showTextDocument(document,{viewColumn:vscode.ViewColumn.One,preserveFocus:false,preview:false});
        assert.equal(vscode.window.activeTextEditor,editor);assert.equal(editor.document,document);
        const requestReceivedAt=now(),beforeVersion=document.version;
        await cmd('undo');
        undos.push({requestReceivedAt,beforeVersion,commandReturnedAt:now()});
      }else if(next.action==='finish'){
        assert.equal(document.getText(),initial);write(config.responsePath,{sequence,...await snapshot()});return;
      }else if(next.action==='interaction'){
        write(config.responsePath,{sequence,status:await cmd('nuinuiCAD.testPairedNativeDragHostRequests','interaction')});continue;
      }else if(next.action==='diagnostics'){
        const current=await snapshot(),history=config.side==='typescript'?await cmd('nuinuiCAD.testTsCanvasHistory'):undefined;const observations=history?{latest:await cmd('nuinuiCAD.testTsCanvasObservation'),rendered:history.filter(o=>o.type==='rendered').at(-1),numeric:history.filter(o=>o.type?.startsWith('numericDrag'))}:undefined;
        write(config.responsePath,{sequence,...current,observations});continue;
      }else assert.equal(next.action,'snapshot');
      write(config.responsePath,{sequence,...await snapshot()});
    }
  }catch(error){write(config.failurePath,{error:String(error),stack:error.stack, ...(document?await snapshot():{})});throw error}
  finally{listener?.dispose()}
};
