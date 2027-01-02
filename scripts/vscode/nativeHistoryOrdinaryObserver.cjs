// Loaded only as an isolated, installed test extension. No production API.
const vscode=require('vscode'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const dir=process.env.NUI_ORDINARY_HISTORY_ROOT,mode=process.env.NUI_ORDINARY_HISTORY_MODE
const file=name=>path.join(dir,name),write=value=>fs.appendFileSync(file('result.ndjson'),JSON.stringify(value)+'\n')
const signal=name=>fs.writeFileSync(file(name),'ok')
const wait=async(fn,label)=>{for(let i=0;i<1000;i++){const value=fn();if(value)return value;await new Promise(resolve=>setTimeout(resolve,20))}throw Error(label)}
exports.activate=()=>{(async()=>{
  const extension=vscode.extensions.getExtension('yosomi.nuinuicad');assert.ok(extension);await extension.activate()
  const uri=vscode.Uri.file(path.join(vscode.workspace.workspaceFolders[0].uri.fsPath,'child.ts'))
  const tabs=()=>vscode.window.tabGroups.all.flatMap(group=>group.tabs.map(tab=>({tab,group})))
  const custom=()=>tabs().filter(({tab})=>tab.input instanceof vscode.TabInputCustom&&tab.input.viewType==='nuinuiCAD.tsCanvas'&&tab.input.uri.toString()===uri.toString())
  const source=()=>tabs().find(({tab})=>tab.input instanceof vscode.TabInputText&&tab.input.uri.toString()===uri.toString())
  const doc=await vscode.workspace.openTextDocument(uri),disk=()=>fs.readFileSync(uri.fsPath,'utf8')
  const changes=[],listener=vscode.workspace.onDidChangeTextDocument(event=>{
    if(event.contentChanges.length&&event.document.uri.scheme==='file')changes.push({uri:event.document.uri.toString(),version:event.document.version,reason:event.reason,text:event.document.getText()})
  })
  const snapshot=phase=>({phase,version:doc.version,dirty:doc.isDirty,text:doc.getText(),disk:disk(),changes:[...changes],tabs:tabs().map(({tab,group})=>({uri:tab.input?.uri?.toString(),type:tab.input?.viewType,dirty:tab.isDirty,active:tab.isActive,column:group.viewColumn}))})
  try{
    if(mode==='restore'&&fs.existsSync(file('before-reload.json'))){
      const before=JSON.parse(fs.readFileSync(file('before-reload.json'),'utf8'))
      write(snapshot('restore initial'))
      await wait(()=>doc.isDirty&&doc.getText()===before.changed&&custom().length===1,'restored exact dirty document and native tab')
      assert.equal(disk(),before.initial);assert.deepEqual(changes,[]);write(snapshot('restored dirty native document'));signal('restored')
      await wait(()=>fs.existsSync(file('inert-observed')),'actual inert renderer observed')
      const old=custom()[0].tab,version=doc.version
      await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preview:false,preserveFocus:false})
      await vscode.commands.executeCommand('nuinuiCAD.openCanvas')
      await wait(()=>custom().length===1&&custom()[0].group.isActive,'explicit re-open same native tab')
      assert.equal(custom()[0].tab,old);assert.equal(doc.version,version);assert.equal(doc.getText(),before.changed);assert.deepEqual(changes,[]);assert.ok(doc.isDirty)
      signal('reopened');await wait(()=>fs.existsSync(file('fresh-render-observed')),'actual fresh renderer observed')
      assert.ok(await doc.save());assert.equal(disk(),before.changed);assert.equal(doc.isDirty,false);assert.deepEqual(changes,[])
      write({...snapshot('restore and explicit readmission verified'),pass:true});return
    }
    const initial=doc.getText(),version=doc.version;assert.equal(initial,disk())
    await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preview:false,preserveFocus:false})
    await vscode.commands.executeCommand('nuinuiCAD.openCanvas')
    await wait(()=>custom().length===1&&custom()[0].group.isActive,'ordinary native Canvas active');signal('ready')
    await wait(()=>doc.version===version+1&&doc.isDirty,'actual Canvas edit')
    const changed=doc.getText(),point=changed.match(/const tip=point\(([-+\d.eE]+),\s*([-+\d.eE]+)\)/)
    assert.ok(point&&changed!==initial);assert.equal(changed.replace(point[0],'const tip=point(12,10)'),initial)
    assert.equal(changes.length,1);assert.equal(changes[0].uri,uri.toString());assert.equal(disk(),initial)
    await wait(()=>custom()[0]?.tab.isDirty&&source()?.tab.isDirty,'both native tabs share dirty document')
    write(snapshot('dirty actual Canvas edit'))
    if(mode==='restore'){fs.writeFileSync(file('before-reload.json'),JSON.stringify({initial,changed,version:doc.version}));return}
    signal('dirty');await wait(()=>fs.existsSync(file('done')),'native dialog decision')
    if(mode==='cancel'){assert.ok(custom()[0]?.tab.isDirty);assert.equal(doc.getText(),changed);assert.equal(doc.version,version+1);assert.equal(disk(),initial);assert.equal(changes.length,1)}
    if(mode==='save'){await wait(()=>custom().length===0&&!doc.isDirty,'native save and close');assert.equal(doc.getText(),changed);assert.equal(disk(),changed);assert.equal(changes.length,1)}
    if(mode==='discard'){await wait(()=>custom().length===0&&!doc.isDirty,'native discard and close');assert.equal(doc.getText(),initial);assert.equal(disk(),initial);assert.equal(changes.length,2)}
    assert.ok(source());write({...snapshot('verified'),mode,pass:true})
  }catch(error){write(snapshot('failure diagnostic'));throw error}finally{listener.dispose()}
})().catch(error=>write({error:String(error),stack:error.stack}))}
