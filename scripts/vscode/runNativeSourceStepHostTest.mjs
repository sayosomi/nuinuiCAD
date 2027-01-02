// Actual isolated Japanese VS Code Host: measured physical Source key input.
// The test observer establishes current editor state only; no CAD input command
// is injected for the 12-key sequences. Cold discovery is covered separately.
import assert from 'node:assert/strict'
import {beginNativeSourceVisual,finishNativeSourceVisual,assertNativeSourceVisual} from './nativeSourceVisualProof.mjs'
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
if(retain)writeFileSync(join(workspace,'noncart.ts'),`import {canvas,definePart,point,segment,polar,onLine,between} from '@nuinuicad/sdk'
const Fixed=definePart(()=>{const a=point(80,40),b=point(140,40);return {a,b,line:segment(a,b)}})
const Root=definePart(()=>{
 const A=point(0,0), B=point(20,0), L=segment(A,B)
 const anglePoint=polar(A,88 + 1,10)
 const distancePoint=polar(A,0,2 + 3)
 const stationPoint=onLine(L,{distance:4 + 3})
 const ratioPoint=between(A,B,{ratio:(1 + 1) / 10})
 return {anglePoint,distancePoint,stationPoint,ratioPoint,fixed:Fixed({})}
})
export const drawing=canvas({draw:()=>Root({})})
`)
writeFileSync(join(workspace,'plain.ts'),'function ordinary(){\n  const a = 1\n  return { a }\n}\n')
cpSync(join(repository,'packages/sdk/src'),join(workspace,'sdk'),{recursive:true})
writeFileSync(join(workspace,'tsconfig.json'),JSON.stringify({compilerOptions:{target:'ES2023',module:'ESNext',moduleResolution:'Bundler',strict:true,noEmit:true,allowImportingTsExtensions:true,types:[],paths:{'@nuinuicad/sdk':['./sdk/index.ts']}},include:['return.ts',...(retain?['noncart.ts']:[]),'sdk/*.ts']}))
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
   return beginNativeSourceVisual(canvas,base,'fixed.line')
 }
 const stopVisual=async(phase)=>{
   const evidence=await finishNativeSourceVisual(canvas)
   writeFileSync(join(workspace,'visual-'+phase+'.json'),JSON.stringify(evidence,null,2))
   assertNativeSourceVisual(evidence)
   console.log('actual pending independent line continuity',phase,evidence.rows.length)
 }
 const historyPhases=['retain-step-undo','retain-step-redo','retain-history-undo','retain-history-redo']
 const expressionPhases=['retain-expression-angle','retain-expression-ratio']
 for(const phase of ['before-canvas','ordinary-switch','with-canvas',...(retain?['retain-more',...historyPhases,...expressionPhases]:[])]){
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
   if(retain&&(phase==='with-canvas'||phase==='retain-more'||historyPhases.includes(phase)||expressionPhases.includes(phase)))await beginVisual()
   if(retain&&phase==='retain-more')await window.evaluate(()=>{
     const events=[]
     const record=e=>events.push({type:e.type,key:e.key,code:e.code,repeat:e.repeat,meta:e.metaKey,shift:e.shiftKey,trusted:e.isTrusted,editor:!!document.activeElement?.closest('.monaco-editor')})
     window.addEventListener('keydown',record,true);window.addEventListener('keyup',record,true)
     window.__nuiFinishHeldKeyWitness=()=>{window.removeEventListener('keydown',record,true);window.removeEventListener('keyup',record,true);return events}
   })
   const start=Date.now()
   if(historyPhases.includes(phase)){
     await window.keyboard.press(phase.endsWith('-undo')?'Meta+z':'Meta+Shift+z')
   }else if(expressionPhases.includes(phase)){
     for(let i=0;i<4;i++){await window.keyboard.press('Meta+Shift+.');await new Promise(resolve=>setTimeout(resolve,70))}
   }else if(phase==='retain-more'){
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
   const receipt={start,end:Date.now(),count:historyPhases.includes(phase)?1:expressionPhases.includes(phase)?4:phase==='retain-more'?8:12}
   console.log('issued native keys',phase,JSON.stringify(receipt))
   if(retain&&phase==='retain-more')writeFileSync(join(workspace,'held-native-keys.json'),JSON.stringify(await window.evaluate(()=>window.__nuiFinishHeldKeyWitness()),null,2))
   writeFileSync(join(workspace,'keys-'+phase+'.done'),JSON.stringify(receipt))
   if(retain&&(phase==='with-canvas'||phase==='retain-more'||historyPhases.includes(phase)||expressionPhases.includes(phase))){
     const event=phase==='with-canvas'?'phase-result':phase==='retain-more'?'retain-more-result':historyPhases.includes(phase)?'history-result':'retain-expression-result'
     const deadline=Date.now()+20000
     const current=()=>readFileSync(log,'utf8').trim().split('\n').some(row=>{try{const value=JSON.parse(row);return value.event===event&&value.phase===phase&&value.render?.type==='rendered'}catch{return false}})
     while(!current()&&Date.now()<deadline)await new Promise(r=>setTimeout(r,30))
     assert(current(),'actual current accepted Canvas '+phase)
     await stopVisual(phase)
     writeFileSync(join(workspace,'visual-'+phase+'.done'),'ok')
   }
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
