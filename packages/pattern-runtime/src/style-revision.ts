import {createHash} from 'node:crypto'
import ts from 'typescript'
import {authorPath,type SourceSites} from './source-sites.ts'
import type {ExecutionIdentity} from './contracts.ts'
import type {ReturnedPartSites} from './returned-parts.ts'

type Properties=Readonly<Record<string,string|number|boolean>>
export type StyleRevisionPlan=Readonly<{geometryKey:string;sites:readonly Readonly<{site:string;key:string;operation:string}>[];styles:readonly Readonly<{site:string;key:string;properties:Properties}>[]}>
export type StyleRevisionCertificate=StyleRevisionPlan&Readonly<{artifactHash:string;seal:string;layerProof?:string}>
export function sealStyleRevision(plan:StyleRevisionPlan,identity:ExecutionIdentity,bundle:string,layerSites?:ReturnedPartSites):StyleRevisionCertificate{
  const artifactHash=createHash('sha256').update(bundle).digest('hex')
  const layerProof=layerSites?createHash('sha256').update(JSON.stringify(layerSites)).digest('hex'):undefined
  const seal=createHash('sha256').update(JSON.stringify([identity,plan.geometryKey,plan.sites,plan.styles,artifactHash,layerProof])).digest('hex')
  return Object.freeze({...plan,artifactHash,seal,...(layerProof?{layerProof}:{})})
}
const names=new Set(['visible','widthPx','lineType','color','fill','fillOpacity','background'])
function unwrap(node:ts.Expression):ts.Expression{
  while(ts.isParenthesizedExpression(node))node=node.expression
  return node
}
function literalProperties(node:ts.Expression):Properties|undefined{
  if(!ts.isObjectLiteralExpression(node))return
  const properties:Record<string,string|number|boolean>={}
  for(const prop of node.properties){
    if(!ts.isPropertyAssignment(prop)||!ts.isIdentifier(prop.name)&&!ts.isStringLiteral(prop.name)||!names.has(prop.name.text)||Object.hasOwn(properties,prop.name.text))return
    const value=unwrap(prop.initializer)
    if(ts.isStringLiteral(value))properties[prop.name.text]=value.text
    else if(prop.name.text==='visible'&&(value.kind===ts.SyntaxKind.TrueKeyword||value.kind===ts.SyntaxKind.FalseKeyword))properties[prop.name.text]=value.kind===ts.SyntaxKind.TrueKeyword
    else {
      let number:number|undefined
      if(ts.isNumericLiteral(value))number=Number(value.text)
      else if(ts.isPrefixUnaryExpression(value)&&ts.isNumericLiteral(value.operand)&&(value.operator===ts.SyntaxKind.PlusToken||value.operator===ts.SyntaxKind.MinusToken))
        number=(value.operator===ts.SyntaxKind.MinusToken?-1:1)*Number(value.operand.text)
      if(number===undefined||!Number.isFinite(number))return
      properties[prop.name.text]=number
    }
  }
  return Object.freeze(properties)
}

// This is an equivalence certificate for the bounded literal paint values,
// not a program interpreter. Everything except exact checked Style value
// initializer ranges must be text-identical. A named Style binding may be
// masked only if every real runtime use is a certified Style property operand.
export function proveStyleRevision(program:ts.Program,sites:SourceSites,sdk:ReadonlyMap<string,string>,identity:ExecutionIdentity):StyleRevisionPlan|undefined{
  const checker=program.getTypeChecker()
  const files=program.getSourceFiles().filter(file=>authorPath(file.fileName)!==undefined)
  const styleSites=new Map(sites.calls.filter(call=>call.operation==='style').map(call=>[call.id,call]))
  if(!styleSites.size||[...styleSites.values()].some(call=>!call.presentation))return
  const approved=new Set<ts.Identifier>(),bound=new Set<ts.Symbol>(),masked=new Map<ts.SourceFile,Set<ts.ObjectLiteralExpression>>()
  const observations:{site:string;file:string;start:number;properties:Properties}[]=[]
  function symbol(node:ts.Identifier){
    let result=ts.isShorthandPropertyAssignment(node.parent)?checker.getShorthandAssignmentValueSymbol(node.parent):checker.getSymbolAtLocation(node)
    if(result&&(result.flags&ts.SymbolFlags.Alias))result=checker.getAliasedSymbol(result)
    return result
  }
  function bindValue(argument:ts.Expression){
    let value=unwrap(argument)
    if(ts.isIdentifier(value)){
      const target=symbol(value),declaration=target?.valueDeclaration
      if(!target||!declaration||!ts.isVariableDeclaration(declaration)||!ts.isVariableDeclarationList(declaration.parent)||!(declaration.parent.flags&ts.NodeFlags.Const)||!declaration.initializer)return
      if(!ts.isIdentifier(declaration.name))return
      approved.add(value);approved.add(declaration.name);bound.add(target)
      value=unwrap(declaration.initializer)
    }
    if(!ts.isObjectLiteralExpression(value)||!files.includes(value.getSourceFile()))return
    const properties=literalProperties(value)
    if(!properties)return
    const set=masked.get(value.getSourceFile())??new Set()
    set.add(value);masked.set(value.getSourceFile(),set)
    return properties
  }
  let valid=true
  for(const file of files){
    const path=authorPath(file.fileName)!
    function visit(node:ts.Node){
      if(!valid)return
      if(ts.isCallExpression(node)){
        const site=styleSites.get(path+':'+node.getStart(file))
        if(site){
          if(node.end!==site.call.end||node.arguments.length!==2){valid=false;return}
          const properties=bindValue(node.arguments[1]!)
          if(!properties){valid=false;return}
          observations.push({site:site.id,file:path,start:site.call.start,properties})
        }
      }
      ts.forEachChild(node,visit)
    }
    visit(file)
  }
  if(!valid||observations.length!==styleSites.size)return
  // The sealed local module graph is the entire author execution input.
  if(bound.size)for(const file of files){
    function visit(node:ts.Node){
      if(!valid)return
      if(ts.isIdentifier(node)){
        const target=symbol(node)
        if(target&&bound.has(target)&&!approved.has(node)&&!ts.isImportSpecifier(node.parent))valid=false
      }
      ts.forEachChild(node,visit)
    }
    visit(file)
  }
  if(!valid)return
  const normalized=files.map(file=>{
    const path=authorPath(file.fileName)!
    let cursor=0
    const chunks:string[]=[]
    const slots=[...(masked.get(file)??[])].sort((a,b)=>a.getStart(file)-b.getStart(file))
    // Structured gaps cannot collide with a marker authored as ordinary text.
    for(const slot of slots){
      chunks.push(file.text.slice(cursor,slot.getStart(file)))
      cursor=slot.end
    }
    chunks.push(file.text.slice(cursor))
    return [path,chunks] as const
  }).sort(([a],[b])=>a.localeCompare(b))
  // SDK bytes are part of the receipt: a product implementation change
  // cannot reuse previous geometry merely because author source stayed put.
  const geometryKey=createHash('sha256').update(JSON.stringify([identity.projectId,identity.entry,identity.dependencies,normalized,[...sdk].sort(([a],[b])=>a.localeCompare(b))])).digest('hex')
  const ordinals=new Map<string,number>()
  const styles=observations.sort((a,b)=>a.file.localeCompare(b.file)||a.start-b.start).map(({file,site,properties})=>{
    const ordinal=ordinals.get(file)??0
    ordinals.set(file,ordinal+1)
    return Object.freeze({site,key:JSON.stringify([file,ordinal]),properties})
  })
  const callOrdinals=new Map<string,number>()
  const callSites=[...sites.calls].sort((a,b)=>a.file.localeCompare(b.file)||a.call.start-b.call.start).map(call=>{
    const ordinal=callOrdinals.get(call.file)??0
    callOrdinals.set(call.file,ordinal+1)
    return Object.freeze({site:call.id,key:JSON.stringify([call.file,ordinal]),operation:call.operation})
  })
  return Object.freeze({geometryKey,sites:Object.freeze(callSites),styles:Object.freeze(styles)})
}
