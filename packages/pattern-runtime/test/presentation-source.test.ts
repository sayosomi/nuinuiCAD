import assert from 'node:assert/strict'
import { test } from 'vitest'
import ts from 'typescript'
import {presentationTargetProof} from '../src/presentation-source.ts'

const prefix=`declare function definePart(draw:unknown):unknown
declare function style<T>(target:T,props:object):T
const red={color:'#ff0000'},blue={color:'#0000ff'}
const p={x:0,y:0}
`
function inspect(text:string){
  const file='sample.ts',source=ts.createSourceFile(file,prefix+text,ts.ScriptTarget.Latest,true)
  const compiler=ts.createCompilerHost({noLib:true,noResolve:true})
  compiler.getSourceFile=name=>name===file?source:undefined
  compiler.fileExists=name=>name===file
  compiler.readFile=name=>name===file?source.text:undefined
  const program=ts.createProgram([file],{noLib:true,noResolve:true},compiler),checker=program.getTypeChecker()
  const actual=(name:string)=>(node:ts.Expression)=>ts.isIdentifier(node)&&checker.getSymbolAtLocation(node)?.valueDeclaration===source.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text===name)
  const result:unknown[]=[]
  function visit(node:ts.Node){
    if(ts.isCallExpression(node)&&actual('style')(node.expression)){
      const proof=presentationTargetProof(checker,node,actual('definePart'),actual('style'),()=>false,()=>false,e=>ts.isIdentifier(e)&&e.text==='p'?'body':undefined)
      result.push(proof&&{path:proof.path,mode:proof.mode})
    }
    ts.forEachChild(node,visit)
  }
  visit(source);return result
}

test('inline style applications select concrete nested paths without affecting shared aliases',()=>{
  assert.deepEqual(inspect(`const P=definePart(()=>({plain:p,cutting:{top:style(p,red),bottom:style(p,blue)}}))`),[
    {path:['cutting','top'],mode:'inline'},{path:['cutting','bottom'],mode:'inline'}])
  assert.deepEqual(inspect(`const P=definePart({draw:()=>({drawing:{'outline.top':style(p,red),outline:{top:style(p,blue)}},refs:{p}})})`),[
    {path:['outline.top'],mode:'inline'},{path:['outline','top'],mode:'inline'}])
  assert.deepEqual(inspect(`const P=definePart({draw:()=>({drawing:style({p},red),refs:{p}})})`),[{path:[],mode:'inline'}])
})

test('unique immutable forwarding and named record statements have one concrete result path',()=>{
  assert.deepEqual(inspect(`const P=definePart(()=>{const edge=style(p,red);return {plain:p,cutting:{edge}}})`),[{path:['cutting','edge'],mode:'forwarded'}])
  assert.deepEqual(inspect(`const P=definePart({draw:()=>{const cutting={p};style(cutting,red);style(cutting,blue);return {drawing:{cutting}}}})`),[
    {path:['cutting'],mode:'statement'},{path:['cutting'],mode:'statement'}])
  assert.deepEqual(inspect(`const P=definePart({draw:()=>{const cutting={p};style(cutting,red);return {drawing:{cutting},refs:{cutting}}}})`),[{path:['cutting'],mode:'statement'}])
})

test('ambiguous aliases, mutable/escaping or dynamic records and unowned apps do not prove membership',()=>{
  for(const text of [
    `const P=definePart(()=>{const edge=style(p,red);return {a:edge,b:edge}})`,
    `const P=definePart(()=>{const box={edge:p};const styled=style(box,red);box.edge={x:1,y:0};return {styled}})`,
    `const P=definePart(()=>{const edge=p;style(edge,red);return {a:edge,b:edge}})`,
    `const P=definePart(()=>{let edge=p;style(edge,red);return {edge}})`,
    `const P=definePart(()=>{const edge=style(p,red);void edge;return {edge}})`,
    `const P=definePart(()=>({a:style(p,red),...{b:p}}))`,
    `const P=definePart(()=>({['a']:style(p,red)}))`,
    `const P=definePart(()=>({a:style(p,red),a:p}))`,
    `const P=definePart({draw:()=>({drawing:{p},refs:{a:style(p,red)}})})`,
    `const P=definePart(()=>{if(true)return {p};return {p:style(p,red)}})`,
    `const P=()=>({p:style(p,red)})`,
    `const P=definePart(()=>({p:[style(p,red)]}))`,
    `const P=definePart(()=>({p:style(p,red)??p}))`
  ])assert.deepEqual(inspect(text),[undefined],text)
})
