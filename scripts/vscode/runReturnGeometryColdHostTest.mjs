// Actual VS Code cold-start acceptance: no extension test runner or command
// injection can activate the CAD extension before its Japanese UI is inspected.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { _electron } from 'playwright'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repository=fileURLToPath(new URL('../../',import.meta.url))
const extension=process.env.NUI_RETURN_EXTENSION??join(repository,'vscode-extension')
const executable=process.env.NUI_VSCODE_EXECUTABLE??'/Applications/Visual Studio Code.app/Contents/MacOS/Code'
const languageRoot=join(homedir(),'.vscode/extensions')
const pack=process.env.NUI_JAPANESE_LANGUAGE_PACK??readdirSync(languageRoot).filter(name=>name.startsWith('ms-ceintl.vscode-language-pack-ja-')).sort().at(-1)
assert(pack,'Japanese language pack required')
const languagePack=pack.startsWith('/')?pack:join(languageRoot,pack)
assert(existsSync(join(languagePack,'package.json')))
const scratch=mkdtempSync(join(tmpdir(),'nui-return-cold-'))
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
const original=`import { canvas, definePart, point, segment } from '@nuinuicad/sdk'

const Piece = definePart(() => ({ marker: point(20, 12) }))

const Drawing = definePart(() => {
  const a = point(0, 0)
  const b = point(10, 10)
  const line = segment(a, b)
  const piece = Piece({})
  return { a }
})

export const drawing = canvas({ draw: () => Drawing({}) })
`
writeFileSync(file,original)
writeFileSync(join(workspace,'plain.ts'),'function ordinary(){\n  const a = 1\n  return { a }\n}\n')
cpSync(join(repository,'packages/sdk/src'),join(workspace,'sdk'),{recursive:true})
writeFileSync(join(workspace,'tsconfig.json'),JSON.stringify({compilerOptions:{target:'ES2023',module:'ESNext',moduleResolution:'Bundler',strict:true,noEmit:true,allowImportingTsExtensions:true,types:[],paths:{'@nuinuicad/sdk':['./sdk/index.ts']}},include:['return.ts','sdk/*.ts']}))
console.log('Synthetic cold Host:',scratch)
let app
try{
  app=await _electron.launch({executablePath:executable,args:['--new-window','--locale=ja','--user-data-dir',profile,'--extensions-dir',extensions,'--extensionDevelopmentPath',extension,'--skip-welcome','--skip-release-notes','--disable-workspace-trust',workspace,'--goto',file+':10:10'],timeout:30000,env:process.env})
  const window=await app.firstWindow({timeout:30000})
  const control=await window.context().newCDPSession(window);await control.send('Emulation.setFocusEmulationEnabled',{enabled:true})
  const line=window.locator('.view-line').filter({hasText:/return.*\{.*a.*\}/}).first()
  await line.waitFor({state:'visible',timeout:30000})
  await window.locator('.statusbar').getByText('TypeScript',{exact:true}).waitFor({state:'visible',timeout:15000})
  // The native language service and extension start independently. A
  // command-palette invocation captures context at opening, so wait for
  // actual Source/activation readiness rather than a fixed startup delay.
  if(process.env.NUI_RETURN_EXPECT_MISSING!=='1'){
    const activated=()=>{
      const logs=join(profile,'logs')
      if(!existsSync(logs))return false
      for(const launch of readdirSync(logs)){
        const log=join(logs,launch,'window1','exthost','exthost.log')
        if(existsSync(log)&&readFileSync(log,'utf8').includes("ExtensionService#_doActivateExtension yosomi.nuinuicad"))return true
      }
      return false
    }
    const deadline=Date.now()+15000
    while(!activated()&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,50))
    assert(activated(),'TypeScript must activate CAD without any CAD command')
  }
  await window.waitForFunction(()=>{
    const status=document.querySelector('.statusbar')?.innerText??''
    return status.includes('TypeScript')&&!/分析しています|初期化しています/.test(status)
  },undefined,{timeout:15000})
  await line.getByText('return',{exact:true}).click()
  const rightClickReturn=async()=>{
    await window.mouse.move(0,0)
    const box=await line.boundingBox();assert(box)
    // The user's instruction is the return line, including its indentation.
    await window.mouse.click(box.x+2,box.y+box.height/2,{button:'right'})
  }
  const picker=window.locator('.quick-input-widget:visible')
  const search=async text=>{
    await window.keyboard.press('Meta+Shift+p');await picker.waitFor({state:'visible'})
    await picker.locator('.quick-input-box input').first().fill('>'+text)
  }
  console.log('Source status:',await window.locator('.statusbar').innerText())
  await search('return に図形を追加')
  const item=picker.locator('.monaco-list-row').filter({hasText:'return に図形を追加'}).first()
  if(process.env.NUI_RETURN_EXPECT_MISSING==='1'){
    const visible=await item.waitFor({state:'visible',timeout:4000}).then(()=>true,()=>false)
    console.log('Cold Japanese Palette rows:',await picker.locator('.monaco-list-row').allTextContents())
    assert.equal(visible,false,'baseline unexpectedly has Return command')
    await picker.locator('.quick-input-box input').first().press('Escape')
    await picker.waitFor({state:'hidden'})
    await rightClickReturn()
    const menu=window.locator('.monaco-menu:visible')
    await menu.first().waitFor({state:'visible',timeout:10000})
    const labels=await menu.locator('.action-label').allTextContents()
    assert(!labels.includes('nuinuiCAD')&&!labels.includes('return に図形を追加'), 'baseline unexpectedly shows CAD Source menu')
    console.log('REPRO: cold Japanese Return command and Source menu missing')
  } else {
    await item.waitFor({state:'visible',timeout:15000})
    console.log('Japanese command visible:',await item.textContent())
    await item.click()
    await picker.getByText('b',{exact:true}).waitFor({state:'visible',timeout:15000})
    await picker.getByText('line',{exact:true}).waitFor({state:'visible'})
    await picker.getByText('piece',{exact:true}).waitFor({state:'visible'})
    await picker.locator('.quick-input-box input').first().press('Escape')
    await picker.waitFor({state:'hidden'})
    console.log('Palette opened eligible b, line, piece and cancelled')
    assert.equal(readFileSync(file,'utf8'),original)
    const indentation=await line.boundingBox();assert(indentation)
    await window.mouse.move(0,0)
    await window.mouse.click(indentation.x+2,indentation.y+indentation.height/2)
    await window.waitForFunction(()=>/行 10、列 [12](?:\D|$)/.test(document.querySelector('.statusbar')?.innerText??''),undefined,{timeout:10000})
    await rightClickReturn()
    const menu=window.locator('.monaco-menu:visible')
    const contextCaret=await window.locator('.statusbar').innerText()
    assert.match(contextCaret,/行 10、列 [12](?:\D|$)/)
    console.log('Return line context caret:',contextCaret)
    const sourceMenu=menu.getByText('nuinuiCAD',{exact:true}).first()
    await sourceMenu.waitFor({state:'visible',timeout:15000})
    const subRow=sourceMenu.locator('xpath=ancestor::*[@role="menuitem"][1]')
    await subRow.focus()
    await window.keyboard.press('ArrowRight')
    await subRow.locator('xpath=self::*[@aria-expanded="true"]').waitFor({state:'visible',timeout:15000})
    const action=menu.getByText('return に図形を追加',{exact:true}).first()
    await action.waitFor({state:'visible',timeout:15000})
    console.log('Japanese Source submenu visible:',await action.textContent())
    await action.locator('xpath=ancestor::*[@role="menuitem"][1]').click({button:'left',delay:150,timeout:15000})
    await picker.getByText('b',{exact:true}).waitFor({state:'visible',timeout:15000})
    await picker.getByText('line',{exact:true}).waitFor({state:'visible'})
    await picker.getByText('piece',{exact:true}).waitFor({state:'visible'})
    await picker.locator('.quick-input-box input').first().press('Escape')
    await picker.waitFor({state:'hidden'})
    assert.equal(readFileSync(file,'utf8'),original)
    assert.equal(await window.locator('iframe.webview').count(),0,'return authoring must not open Canvas')
    // Ordinary TS with a similar return must not get a CAD command.
    await window.keyboard.press('Meta+p')
    await picker.waitFor({state:'visible'})
    await picker.locator('.quick-input-box input').first().fill('plain.ts')
    await picker.locator('.monaco-list-row').filter({hasText:'plain.ts'}).first().click()
    await window.locator('.tab.active').filter({hasText:'plain.ts'}).first().waitFor({state:'visible',timeout:15000})
    const plain=window.locator('.view-line:visible').filter({hasText:/return.*\{.*a.*\}/}).first()
    await plain.waitFor({state:'visible',timeout:10000})
    await plain.getByText('return',{exact:true}).click()
    await search('return に図形を追加')
    assert.equal(await item.waitFor({state:'visible',timeout:3000}).then(()=>true,()=>false),false,'ordinary TypeScript must not expose Return authoring')
    console.log('PASS cold Japanese Return palette and Source submenu, candidate identities and ordinary TS refusal')
  }
}finally{await app?.close().catch(()=>undefined)}
