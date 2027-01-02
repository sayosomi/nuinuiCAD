// Actual installed extension, not Extension Development Host or test mode:
// VS Code disables normal dirty-document reload/close handling in test hosts.
import {_electron} from 'playwright'
import assert from 'node:assert/strict'
import {cpSync,existsSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
const here=dirname(fileURLToPath(import.meta.url)),root=resolve(here,'../..'),extension=join(root,'vscode-extension')
const executable=process.env.NUI_VSCODE_EXECUTABLE??'/Applications/Visual Studio Code.app/Contents/MacOS/Code'
const native=process.env.NUINUICAD_RUST_EVALUATION_BINARY,modes=process.argv.length>2?process.argv.slice(2):['cancel','save','discard','restore']
const environment={...process.env}
for(const key of ['NUI_TS_CUSTOM_HISTORY_PROTOTYPE','NUI_TS_NATIVE_CANVAS_HOST_TEST','NUI_TS_FOREIGN_HISTORY_PROTOTYPE','NUI_TS_ORDINARY_HISTORY_RESEARCH'])delete environment[key]
assert.ok(modes.every(mode=>['cancel','save','discard','restore'].includes(mode)))
for(const path of [executable,native,join(extension,'dist/pattern-runtime/geometry.wasm')])assert.ok(path&&existsSync(path),'Build the packaged extension, locked WASM and native evaluator first')
const manifest=JSON.parse(readFileSync(join(extension,'package.json'),'utf8'))
for(const mode of modes){
  const dir=mkdtempSync(join(tmpdir(),'nui-native-history-')),file=name=>join(dir,name)
  const installed=file('extensions/'+manifest.publisher+'.'+manifest.name+'-'+manifest.version),observer=file('extensions/local-test.native-history-observer-0.0.1')
  for(const folder of [installed,observer,file('workspace'),file('profile/User')])mkdirSync(folder,{recursive:true})
  for(const artifact of ['dist','media','syntaxes','language-configuration.json','package.json','package.nls.json','package.nls.ja.json'])cpSync(join(extension,artifact),join(installed,artifact),{recursive:true})
  cpSync(join(here,'nativeHistoryOrdinaryObserver.cjs'),join(observer,'extension.cjs'))
  writeFileSync(join(observer,'package.json'),JSON.stringify({name:'native-history-observer',publisher:'local-test',version:'0.0.1',engines:{vscode:'^1.90.0'},main:'./extension.cjs',activationEvents:['onStartupFinished']}))
  writeFileSync(file('profile/User/settings.json'),JSON.stringify({'workbench.startupEditor':'none','workbench.editor.enablePreview':false,'files.autoSave':'off','update.mode':'none','extensions.autoUpdate':false,'nuinuiCAD.canvas.display.showPointNames':true,'window.dialogStyle':'custom'}))
  writeFileSync(file('workspace/child.ts'),`import {canvas,definePart,point,segment} from '@nuinuicad/sdk'
const Child=definePart(()=>{
  const tip=point(12,10)
  const guide=segment(point(-30,-20),point(30,-20))
  return {tip,guide}
})
export const drawing=canvas({draw:()=>Child({})})
`)
  const rows=()=>existsSync(file('result.ndjson'))?readFileSync(file('result.ndjson'),'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[]
  const wait=async(fn,label)=>{const deadline=Date.now()+30000;while(Date.now()<deadline){const error=rows().find(row=>row.error);if(error)throw Error(JSON.stringify(error));const value=fn();if(value)return value;await new Promise(resolve=>setTimeout(resolve,30))}throw Error(label)}
  const signal=name=>writeFileSync(file(name),'ok')
  let app
  try{
    console.log('Ordinary installed Host '+mode+' evidence: '+dir)
    app=await _electron.launch({executablePath:executable,args:['--new-window','--user-data-dir',file('profile'),'--extensions-dir',file('extensions'),'--skip-welcome','--skip-release-notes','--disable-workspace-trust',file('workspace')],env:{...environment,NUI_ORDINARY_HISTORY_ROOT:dir,NUI_ORDINARY_HISTORY_MODE:mode},timeout:30000})
    const window=await app.firstWindow({timeout:15000}),cdp=await window.context().newCDPSession(window);await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true})
    await wait(()=>existsSync(file('ready')),'ordinary native Canvas ready')
    const frame=window.frameLocator('iframe.webview:visible').frameLocator('iframe#active-frame'),canvas=frame.locator('canvas'),label=frame.locator('text.overlay-element-identity').filter({hasText:/^tip$/})
    await label.waitFor({state:'visible',timeout:10000})
    const box=await canvas.boundingBox(),p=await label.evaluate(el=>({x:Number(el.getAttribute('x'))-8,y:Number(el.getAttribute('y'))+8,width:el.ownerSVGElement.clientWidth,height:el.ownerSVGElement.clientHeight}))
    assert.ok(box&&p.width>0&&p.height>0)
    const x=box.x+p.x*box.width/p.width,y=box.y+p.y*box.height/p.height
    assert.ok(x>box.x+5&&x<box.x+box.width-5&&y>box.y+5&&y<box.y+box.height-5)
    await window.mouse.click(x,y);await frame.locator('text.overlay-element-identity-primary-selected').filter({hasText:/^tip$/}).waitFor({state:'visible',timeout:5000})
    await window.mouse.move(x,y);await window.mouse.down();await window.mouse.move(x+24,y-12,{steps:6});await window.mouse.up()
    await wait(()=>existsSync(file(mode==='restore'?'before-reload.json':'dirty')),'actual native Canvas edit')
    assert.ok(await canvas.evaluate(el=>el.ownerDocument.activeElement===el&&el.ownerDocument.hasFocus()))
    if(mode==='restore'){
      await window.keyboard.press('F1');const palette=window.locator('.quick-input-widget:visible');await palette.locator('input').fill('>Developer: Reload Window');await palette.getByText('Developer: Reload Window',{exact:true}).first().waitFor({state:'visible',timeout:5000});await window.keyboard.press('Enter')
      await wait(()=>existsSync(file('restored')),'restored document after actual workbench reload')
      await frame.getByText('Open Canvas from Source to select a preview.',{exact:true}).waitFor({state:'visible',timeout:10000});assert.equal(await canvas.count(),0);signal('inert-observed')
      await wait(()=>existsSync(file('reopened')),'explicit re-admission');await label.waitFor({state:'visible',timeout:10000});signal('fresh-render-observed')
    }else{
      await window.keyboard.press(process.platform==='darwin'?'Meta+w':'Control+w')
      const dialog=window.locator('.monaco-dialog-box');await dialog.waitFor({state:'visible',timeout:5000})
      const buttons=await dialog.getByRole('button').allTextContents();assert.ok(['Save',"Don't Save",'Cancel'].every(name=>buttons.includes(name)));writeFileSync(file('dialog.json'),JSON.stringify(buttons))
      await dialog.getByRole('button',{name:mode==='cancel'?'Cancel':mode==='save'?'Save':"Don't Save",exact:true}).click()
      await dialog.waitFor({state:'hidden',timeout:5000});signal('done')
    }
    const result=await wait(()=>rows().find(row=>row.pass),'ordinary native result');assert.equal(result.pass,true);console.log('PASS ordinary installed Host '+mode+' '+dir)
  }finally{if(app)await app.close()}
}
