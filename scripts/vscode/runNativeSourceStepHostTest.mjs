// Actual isolated Japanese VS Code Host: measured physical Source key input.
// The test observer establishes current editor state only; no CAD input command
// is injected for the 12-key sequences. Cold discovery is covered separately.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { _electron } from 'playwright'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repository=fileURLToPath(new URL('../../',import.meta.url))
const retain=process.env.NUI_NATIVE_STEP_RETAIN==='1'
const extension=process.env.NUI_NATIVE_STEP_EXTENSION??join(repository,'vscode-extension')
const executable=process.env.NUI_VSCODE_EXECUTABLE??'/Applications/Visual Studio Code.app/Contents/MacOS/Code'
const languageRoot=join(homedir(),'.vscode/extensions')
const pack=process.env.NUI_JAPANESE_LANGUAGE_PACK??readdirSync(languageRoot).filter(name=>name.startsWith('ms-ceintl.vscode-language-pack-ja-')).sort().at(-1)
assert(pack,'Japanese language pack required')
const languagePack=pack.startsWith('/')?pack:join(languageRoot,pack)
assert(existsSync(join(languagePack,'package.json')))
const scratch=mkdtempSync(join(tmpdir(),'nui-native-source-step-'))
const workspace=join(scratch,'workspace'),profile=join(scratch,'profile'),extensions=join(scratch,'extensions')
for(const dir of [workspace,join(profile,'User'),extensions])mkdirSync(dir,{recursive:true})
const copiedPack=join(extensions,basename(languagePack))
cpSync(languagePack,copiedPack,{recursive:true})
const manifest=JSON.parse(readFileSync(join(copiedPack,'package.json'),'utf8'))
const locale=manifest.contributes.localizations.find(item=>item.languageId==='ja')
assert(locale)
const id=(manifest.publisher+'.'+manifest.name).toLowerCase()
writeFileSync(join(profile,'languagepacks.json'),JSON.stringify({ja:{
  hash:createHash('md5').update(id+manifest.version).digest('hex'),
  extensions:[{extensionIdentifier:{id},version:manifest.version}],label:locale.localizedLanguageName,
  translations:Object.fromEntries(locale.translations.map(item=>[item.id,resolve(copiedPack,item.path)]))
}}))
writeFileSync(join(profile,'User','settings.json'),JSON.stringify({'window.menuStyle':'custom','workbench.startupEditor':'none','security.workspace.trust.enabled':false}))
writeFileSync(join(profile,'User','argv.json'),JSON.stringify({locale:'ja'}))
const file=join(workspace,'return.ts')
const original=`import { canvas, definePart, point, offset, segment } from '@nuinuicad/sdk'
import type { Point } from '@nuinuicad/sdk'

const Hand = definePart(({ base }: { base: Point }) => {
  const tip = offset({ from: base, dx: 18, dy: 2 })
  return { tip, line: segment(base, tip) }
})

${retain?"const Fixed=definePart(()=>{ const a=point(80,40);const b=point(140,40);return {a,b,line:segment(a,b)} })":""}
const Drawing = definePart(() => {
  const hand = Hand({ base: point(0, 0) })
  return { hand${retain?", fixed:Fixed({})":""} }
})

export const drawing = canvas({ draw: () => Drawing({}) })
`

writeFileSync(file,original)
writeFileSync(join(workspace,'plain.ts'),'function ordinary(){\n  const a = 1\n  return { a }\n}\n')
cpSync(join(repository,'packages/sdk/src'),join(workspace,'sdk'),{recursive:true})
writeFileSync(join(workspace,'tsconfig.json'),JSON.stringify({compilerOptions:{target:'ES2023',module:'ESNext',moduleResolution:'Bundler',strict:true,noEmit:true,allowImportingTsExtensions:true,types:[],paths:{'@nuinuicad/sdk':['./sdk/index.ts']}},include:['return.ts','sdk/*.ts']}))
console.log('Native Source Step Host:',scratch)
let app,passed=false
try{
 const log=join(workspace,'native-log.jsonl')
 app=await _electron.launch({executablePath:executable,args:['--new-window','--locale=ja','--user-data-dir',profile,'--extensions-dir',extensions,'--extensionDevelopmentPath',extension,'--extensionTestsPath',join(repository,'scripts/vscode/testNativeSourceStepHost.cjs'),'--skip-welcome','--skip-release-notes','--disable-workspace-trust',workspace],timeout:30000,env:{...process.env,NUI_NATIVE_STEP_ROOT:workspace}})
 const window=await app.firstWindow({timeout:30000})
 const session=await window.context().newCDPSession(window);await session.send('Emulation.setFocusEmulationEnabled',{enabled:true})
 const canvas=window.frameLocator('iframe.webview').frameLocator('iframe#active-frame').locator('canvas')
 const beginVisual=async()=>{
   const rows=readFileSync(log,'utf8').trim().split('\n').map(row=>JSON.parse(row))
   const base=rows.filter(row=>row.event==='retained-base').at(-1)?.render
   assert(base?.geometry.some(g=>g.path.join('.')==='fixed.line')&&base.viewport&&base.size)
   await canvas.waitFor({state:'visible',timeout:5000})
   return canvas.evaluate((el,{viewport,size})=>{
     assertCanvas(el)
     function assertCanvas(node){if(!(node instanceof HTMLCanvasElement))throw Error('Missing actual Canvas')}
     const view=el.ownerDocument.defaultView,ctx=el.getContext('2d'),scale=el.width/el.clientWidth
     if(!view||!ctx||el.clientWidth!==size.width||el.clientHeight!==size.height)throw Error('Wrong actual Canvas dimensions')
     const x=Math.round((size.width/2+viewport.panX+110*viewport.zoom)*scale),y=Math.round((size.height/2+viewport.panY-40*viewport.zoom)*scale)
     const radius=Math.max(2,Math.round(2*scale)),gap=Math.max(radius+2,Math.round(8*scale))
     const brightness=(x,y)=>Math.max(...Array.from(ctx.getImageData(x-radius,y-radius,2*radius+1,2*radius+1).data).filter((_,i)=>i%4!==3))
     const sample=()=>({status:el.ownerDocument.querySelector('header [role=status]')?.textContent,line:brightness(x,y),background:Math.max(brightness(x,y-gap),brightness(x,y+gap))})
     const baseline=sample();if(baseline.line<=baseline.background)throw Error('Independent rendered line contrast not established')
     const rows=[];let tick
     const record=()=>{const frame=sample();if(frame.status==='Updating Canvas…')rows.push(frame);tick=view.requestAnimationFrame(record)}
     tick=view.requestAnimationFrame(record)
     view.__nuiStepVisualStop=()=>{view.cancelAnimationFrame(tick);delete view.__nuiStepVisualStop;return {baseline,rows}}
     return baseline
   },{viewport:base.viewport,size:base.size})
 }
 const stopVisual=async(phase)=>{
   const evidence=await canvas.evaluate(el=>el.ownerDocument.defaultView.__nuiStepVisualStop())
   writeFileSync(join(workspace,'visual-'+phase+'.json'),JSON.stringify(evidence,null,2))
   assert(evidence.rows.length>0,'actual Updating Canvas frames must be observed')
   assert(evidence.rows.every(row=>row.line>row.background),'independent line vanished during native Step')
   console.log('actual pending independent line continuity',phase,evidence.rows.length)
 }
 for(const phase of ['before-canvas','ordinary-switch','with-canvas',...(retain?['retain-more']:[])]){
   const deadline=Date.now()+30000
   while(Date.now()<deadline&&(!existsSync(log)||!readFileSync(log,'utf8').includes('"event":"ready","phase":"'+phase+'"')))await new Promise(r=>setTimeout(r,50))
   assert(existsSync(log)&&readFileSync(log,'utf8').includes('"event":"ready","phase":"'+phase+'"'),'ready '+phase)
   if(phase==='ordinary-switch'){
     // Click the native workbench tab, then immediately issue the same key.
     // The old extension-host active-editor context may still be projected.
     const tabs=await window.evaluate(()=>Array.from(document.querySelectorAll('.tab,[role="tab"]')).map(t=>({text:t.textContent,aria:t.getAttribute('aria-label'),title:t.getAttribute('title')})))
     console.log('native switch tabs',JSON.stringify(tabs))
     const ordinary=window.locator('.tab').filter({hasText:'plain.ts'})
     await ordinary.click({timeout:5000})
     await window.keyboard.press('Meta+Shift+.')
     writeFileSync(join(workspace,'keys-'+phase+'.done'),'ok')
     continue
   }
   // Verify the key will actually reach the editor, not an Electron/QuickPick
   // focus transition. VS Code's window.state.focused alone is insufficient.
   await window.bringToFront()
   const focused=await window.evaluate(()=>({tag:document.activeElement?.tagName,className:String(document.activeElement?.className),inEditor:!!document.activeElement?.closest('.monaco-editor')}))
   console.log('native key focus',phase,JSON.stringify(focused))
   assert(focused.inEditor,'native Source editor must own focus before physical keys')
   if(retain&&(phase==='with-canvas'||phase==='retain-more'))await beginVisual()
   const start=Date.now()
   if(phase==='retain-more'){
     await window.keyboard.down('Meta');await window.keyboard.down('Shift')
     // Actual repeated keydown with the modifier/primary key held, then
     // reverse direction. Count each offered key separately from writes.
     try{for(let i=0;i<5;i++){await window.keyboard.down(',');await new Promise(r=>setTimeout(r,70))}await window.keyboard.up(',')
       for(let i=0;i<3;i++){await window.keyboard.down('.');await new Promise(r=>setTimeout(r,70))}await window.keyboard.up('.')
     }finally{await window.keyboard.up('Shift');await window.keyboard.up('Meta')}
   }else{
     await window.keyboard.press('Meta+Shift+.')
     await new Promise(r=>setTimeout(r,500))
     for(let i=1;i<12;i++){await window.keyboard.press('Meta+Shift+.');await new Promise(r=>setTimeout(r,50))}
   }
   const receipt={start,end:Date.now(),count:phase==='retain-more'?8:12}
   console.log('issued native keys',phase,JSON.stringify(receipt))
   if(retain&&(phase==='with-canvas'||phase==='retain-more'))await stopVisual(phase)
   writeFileSync(join(workspace,'keys-'+phase+'.done'),JSON.stringify(receipt))
 }
 const until=Date.now()+25000
 while(Date.now()<until){
   const text=readFileSync(log,'utf8')
   if(text.includes('"pass":true')||text.includes('"event":"failure"'))break
   await new Promise(r=>setTimeout(r,50))
 }
 console.log(readFileSync(log,'utf8'))
 assert(readFileSync(log,'utf8').includes('"pass":true'));passed=true
}finally{await app?.close().catch(()=>undefined);if(passed&&!retain)rmSync(scratch,{recursive:true,force:true})}
