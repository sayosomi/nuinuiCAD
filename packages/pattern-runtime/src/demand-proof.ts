import { arrayLimit, demandOperands, demandTransformRoles, demandTransformOptions } from './demand-operands.ts'
import {boundedLiteralArrayIndex} from './literal-array-index.ts'
import {proveDirectAggregateSource,type AggregateSourceLeaf} from './demand-aggregate-proof.ts'
import {proveLocalDrawingGroups,type SelectiveGroupProof} from './demand-group-proof.ts'
import {proveStyleRevision} from './style-revision.ts'
import ts from 'typescript'
import {literalNumericMetadata} from './numeric-metadata-syntax.ts'
import { analyzeProgramSites, authorPath, canvasEntriesFromProgram, createProgram, sdkValue, isSdkDefaultLayer,numericWrapperProofFor,admitsNumericWrapper,numericWrapperGraphCurrent } from './source-sites.ts'
import {isTransform,privateDemandSourceOperation,privateDemandPresentationOperation,privateDemandPathMembers,privateDemandCartesianMotionGraph,sourceProducesScalar,privatePairProjections,type PrivateSourceProjection} from './source-operation.ts'
import { binary, nameIsSafe } from './reuse-proof.ts'
import {uniqueStaticGeometryPaths,type PartEdge} from './static-part-topology.ts'
import {selectedNumericDragLiteral,selectedPolarDragLiteral,selectedStationDragLiteral,cartesianDragLiterals} from './drag-target.ts'
import {selectiveMotionRoles,motionNumber} from './contracts.ts'
import type { ExecutionIdentity, SelectiveSourcePublicPath,SelectiveSourceAlias,SelectiveSourceRecordPath, SelectiveMotionRequest, SelectiveMotionPlan, SelectiveMotionOperand } from './contracts.ts'

function admit(condition:unknown,node:ts.Node):asserts condition{
  if(!condition)throw Error('Unsupported selective Canvas expression at '+node.getSourceFile().fileName+':'+node.getStart())
}

// Emit only from the checked original tree. No second parse of instrumented
// text, invented call IDs, or type-based substitution for a runtime callee.
export function proveDemand(identity:ExecutionIdentity,sources:ReadonlyMap<string,string>,sdk:ReadonlyMap<string,string>,observeSource=false,motionRequest?:SelectiveMotionRequest,previousProgram?:ts.Program){
  const program=createProgram(sources,sdk,identity.entry.file,previousProgram)
  const checker=program.getTypeChecker()
  const sites=analyzeProgramSites(identity,program,true)
  if(sites.hasAuthorDiagnostics||!canvasEntriesFromProgram(program,identity.entry.file).includes(identity.entry.exportName))
    throw Error('Unsupported selective Canvas: expected a type-checked local preview')
  const motionSite=motionRequest&&sites.calls.find(call=>call.id===motionRequest.site&&(call.operation==='point'||call.operation==='offset'||call.operation==='polar'||call.operation==='between'))
  const operands:SelectiveMotionOperand[]=[]
  if(motionRequest){
    const roles=motionSite&&selectiveMotionRoles(motionRequest.roles,motionSite.operation)
    if(!observeSource||!motionSite||!roles||
      !Array.isArray(motionRequest.path)||!motionRequest.path.length||motionRequest.path.length>128||!motionRequest.path.every(k=>typeof k==='string'&&k.length<=1024))
      throw Error('Unproven selective numeric motion literal')
    const wrapperProof=numericWrapperProofFor(sites,identity)
    for(const role of roles){
      const argument=motionSite.arguments.find(arg=>arg.role===role),text=sources.get(motionSite.file)!
      if(argument?.numericMetadata&&(motionSite.operation==='point'||motionSite.operation==='offset')){
        const meta=argument.numericMetadata,proof=wrapperProof&&numericWrapperGraphCurrent(wrapperProof,sources,identity.entry)&&admitsNumericWrapper(wrapperProof,motionSite.file,text,meta.call)?wrapperProof:undefined
        const candidates=proof&&cartesianDragLiterals(motionSite,text,undefined,proof),literal=role==='x'||role==='dx'?candidates&&candidates.dx:candidates&&candidates.dy
        if(!literal?.wrapper||literal.sourceRole!==role||literal.range.start!==meta.value.range.start||literal.range.end!==meta.value.range.end)throw Error('Unproven selective numeric wrapper literal')
        operands.push({role,range:literal.range,original:motionNumber(literal.value),wrapper:{argument:literal.wrapper.argument,call:literal.wrapper.call}})
      }else{
        const literal=argument&&(motionSite.operation==='polar'?selectedPolarDragLiteral:motionSite.operation==='between'?selectedStationDragLiteral:selectedNumericDragLiteral)(sites,motionSite.file,text,argument.value)
        if(!argument||argument.kind!=='literal'||argument.numericMetadata||!literal||literal.site!==motionSite.id||literal.literal.sourceRole!==role||literal.literal.range.start!==argument.value.start||literal.literal.range.end!==argument.value.end)
          throw Error('Unproven selective numeric motion literal')
        operands.push({role,range:argument.value,original:motionNumber(literal.literal.value)})
      }
    }
  }
  const motionEmissions=new Set<string>()
  const files=new Map<string,string>()
  type Dependency=ts.VariableDeclaration|ts.SourceFile
  const graph=new Map<Dependency,Set<Dependency>>()
  const slots=new Set<string>()
  const transformLocalSources=new Map<string,Readonly<Record<string,string>>>()
  const aggregateTransforms=new Map<string,readonly AggregateSourceLeaf[]>()
  const publicSourcePaths:SelectiveSourcePublicPath[]=[],sourceAliases:SelectiveSourceAlias[]=[],sourceRecordPaths:SelectiveSourceRecordPath[]=[]
  const groupProofs:SelectiveGroupProof[]=[]
  const possibleEdges:PartEdge[]=[],geometryOwners=new Map<string,string>()
  let staticRoot:string|undefined,activeOwner:string|undefined
  let usesBuiltinLayer=false
  for(const file of program.getSourceFiles()){
    const path=authorPath(file.fileName)
    if(!path)continue
    admit(!file.isDeclarationFile&&path.endsWith('.ts')&&!/@ts-(ignore|nocheck|expect-error)/i.test(file.text),file)
    graph.set(file,new Set())
    const calls=new Map(sites.calls.filter(c=>c.file===path).map(c=>[c.call.start,c]))
    const groups=new Set<string>()
    const bindings=new Map(sites.bindings?.filter(b=>b.file===path).map(b=>[b.name.start,b]))
    const names=new Set<string>()
    function collect(node:ts.Node){
      if(ts.isIdentifier(node))names.add(node.text)
      ts.forEachChild(node,collect)
    }
    collect(file)
    function fresh(name:string){
      while(names.has(name))name+='_'
      names.add(name)
      return name
    }
    const helper=fresh('__nuiDemand'),bind=fresh('__nuiBinding')
    const parameters=new Map<ts.Declaration,string>()
    const lines=[`import { demand as ${helper}, traceSourceBinding as ${bind} } from "nui:source-trace";`]
    function declaration(id:ts.Identifier){
      let symbol=ts.isShorthandPropertyAssignment(id.parent)?checker.getShorthandAssignmentValueSymbol(id.parent):checker.getSymbolAtLocation(id)
      if(symbol&&(symbol.flags&ts.SymbolFlags.Alias))symbol=checker.getAliasedSymbol(symbol)
      return symbol?.valueDeclaration
    }
    function key(node:ts.PropertyName){
      admit((ts.isIdentifier(node)||ts.isStringLiteral(node))&&nameIsSafe(node.text),node)
      return JSON.stringify(node.text)
    }
    function slotOf(node:ts.Node){
      const slot=path+':'+node.getStart(file)+'-'+node.end
      slots.add(slot)
      return JSON.stringify(slot)
    }
    function memo(node:ts.Node,body:string){
      return `${helper}.memo(${slotOf(node)},()=> (${body}))`
    }
    function factory(node:ts.VariableDeclaration,operation:string){
      const call=node.initializer
      return call&&ts.isCallExpression(call)&&ts.isIdentifier(call.expression)&&sdkValue(checker,call.expression,operation)
    }
    function primitive(type:ts.Type):boolean{
      return type.isUnion()?type.types.every(primitive):!!(type.flags&(ts.TypeFlags.StringLike|ts.TypeFlags.NumberLike
        |ts.TypeFlags.BooleanLike|ts.TypeFlags.Null|ts.TypeFlags.Undefined))
    }
    function argumentExpression(root:ts.CallExpression,span:{start:number;end:number}){
      let value:ts.Expression|undefined
      function locate(node:ts.Node){
        if(node.getStart(file)>span.start||node.end<span.end)return
        if(ts.isExpression(node)&&node.getStart(file)===span.start&&node.end===span.end)value=node
        ts.forEachChild(node,locate)
      }
      locate(root)
      return value
    }
    // The operand's authored direct local construction has the same
    // concrete frame as this call. Follow immutable local aliases only;
    // parameters, public refs and projections use independent runtime evidence.
    function directLocalProducer(root:ts.CallExpression,span:{start:number;end:number}){
      function lexical(node:ts.Node){
        while(!ts.isArrowFunction(node)&&!ts.isSourceFile(node))node=node.parent
        return node
      }
      let value=argumentExpression(root,span)
      const seen=new Set<ts.Node>()
      while(value&&!seen.has(value)){
        seen.add(value)
        if(lexical(value)!==lexical(root))return
        if(ts.isParenthesizedExpression(value)){value=value.expression;continue}
        if(ts.isIdentifier(value)){
          const target=declaration(value)
          if(!target||!ts.isVariableDeclaration(target)||target.getSourceFile()!==file)return
          value=target.initializer
          continue
        }
        if(ts.isCallExpression(value)){
          const producer=calls.get(value.getStart(file))
          if(producer&&producer.call.end===value.end&&!['part','split','edge','corner'].includes(producer.operation))return producer.id
        }
        return
      }
    }
    const privatePathMembers=(call:import('./source-sites.ts').CallSite)=>privateDemandPathMembers(call.operation,
      isTransform(call.operation)?demandTransformRoles(call)?.[0]?.[1]:undefined)
    function aggregateProof(call:ts.CallExpression,site:import('./source-sites.ts').CallSite){
      if(!isTransform(site.operation)||demandTransformRoles(site))return
      const existing=aggregateTransforms.get(site.id)
      if(existing)return existing
      const operand=site.arguments.find(a=>a.role==='source'),source=operand&&argumentExpression(call,operand.value)
      const proof=source&&demandTransformOptions(site)?proveDirectAggregateSource(checker,call,source,calls):undefined
      if(proof)aggregateTransforms.set(site.id,proof)
      return proof
    }
    // A named aggregate path is not a synthetic native result. Each
    // compiler leaf is a full path to an actual ordered native member.
    const aggregatePathCache=new WeakMap<readonly AggregateSourceLeaf[],readonly (readonly string[])[]>()
    function aggregatePaths(proof:readonly AggregateSourceLeaf[]){
      const cached=aggregatePathCache.get(proof)
      if(cached)return cached
      const paths=proof.flatMap(leaf=>[leaf.path,...(leaf.kind==='path'?['start','end','center'].map(endpoint=>[...leaf.path,endpoint]):[])])
      aggregatePathCache.set(proof,paths)
      return paths
    }
    const hasPrefix=(path:readonly string[],prefix:readonly string[])=>prefix.length<=path.length&&prefix.every((key,i)=>key===path[i])
    function transparentPresentation(node:ts.Expression){
      if(!ts.isCallExpression(node))return
      const site=calls.get(node.getStart(file))
      if(site?.call.end===node.end&&(site.operation==='style'||site.operation==='inLayer')&&site.presentation&&!site.presentation.transformRecord&&site.presentation.kind!=='group'&&site.presentation.mode!=='statement'&&node.arguments.length===2)return node.arguments[0]
    }
    function projectionStep(node:ts.Expression):{key:string;receiver:ts.Expression}|undefined{
      if(ts.isPropertyAccessExpression(node)&&!node.questionDotToken)return {key:node.name.text,receiver:node.expression}
      if(ts.isElementAccessExpression(node)&&!node.questionDotToken){
        const index=boundedLiteralArrayIndex(checker,node)
        if(index!==undefined)return {key:String(index),receiver:node.expression}
      }
    }
    // First optional public Source observation admits only a local immutable
    // geometry producer, proven from the declared refs path in this Program.
    // No parameter, import, dynamic branch or opaque alias gets such a proof.
    function publicPaths(definition:ts.VariableDeclaration,callback:ts.ArrowFunction,result:ts.ObjectLiteralExpression){
      const refs=result.properties.find(property=>property.name&&key(property.name)==='"refs"')
      if(!refs||!ts.isPropertyAssignment(refs)&&!ts.isShorthandPropertyAssignment(refs))return
      const definitionSite={file:path!,range:{start:definition.name.getStart(file),end:definition.name.end}}
      function lexical(node:ts.Node){while(!ts.isArrowFunction(node)&&!ts.isSourceFile(node))node=node.parent;return node}
      let visited=0
      function unwrap(value:ts.Expression,ancestry:ReadonlySet<ts.Node>):ts.Expression|undefined{
        if(++visited>4096||ancestry.has(value)||lexical(value)!==callback)return
        const seen=new Set(ancestry);seen.add(value)
        if(ts.isParenthesizedExpression(value))return unwrap(value.expression,seen)
        const transparent=transparentPresentation(value)
        if(transparent)return unwrap(transparent,seen)
        if(ts.isIdentifier(value)){
          const target=declaration(value)
          if(!target||!ts.isVariableDeclaration(target)||target.getSourceFile()!==file||lexical(target)!==callback
            ||!ts.isVariableDeclarationList(target.parent)||!(target.parent.flags&ts.NodeFlags.Const)||!target.initializer)return
          return unwrap(target.initializer,seen)
        }
        return value
      }
      const fieldSlot=(node:ts.Node)=>path+':'+node.getStart(file)+'-'+node.end
      function emit(value:ts.Expression,members:readonly string[],fieldSlots:readonly string[],ancestry:ReadonlySet<ts.Node>){
        if(members.length>16||visited>4096||ancestry.has(value))return
        const expression=unwrap(value,ancestry)
        if(!expression)return
        const seen=new Set(ancestry);seen.add(value);seen.add(expression)
        if(ts.isObjectLiteralExpression(expression)){
          for(const prop of expression.properties)if(ts.isPropertyAssignment(prop)||ts.isShorthandPropertyAssignment(prop))
            emit(ts.isPropertyAssignment(prop)?prop.initializer:prop.name,[...members,JSON.parse(key(prop.name))],[...fieldSlots,fieldSlot(prop)],seen)
          return
        }
        if(!members.length)return
        const resolved=sourceAlias(definition,value,callback)
        if(!resolved)return
        const source=sites.calls.find(call=>call.id===resolved.site)
        if(!source)return
        const projection=resolved.projection,projections=resolved.aggregatePath??(projection==='result'?[]:projection.split('.'))
        if(resolved.fieldSlots)fieldSlots=[...fieldSlots,...resolved.fieldSlots]
        const aggregate=aggregateTransforms.get(source.id)
        if(aggregate){
          for(const leaf of aggregatePaths(aggregate))if(hasPrefix(leaf,projections)&&members.length+leaf.length-projections.length<=16)
            publicSourcePaths.push({definition:definitionSite,members:[...members,...leaf.slice(projections.length)],fieldSlots,site:source.id,projection:'result',aggregatePath:leaf})
          return
        }
        const pairProjections=privatePairProjections(source.operation)
        if(pairProjections.length){
          const emitProjection=(key:PrivateSourceProjection,suffix:readonly string[])=>publicSourcePaths.push({definition:definitionSite,members:[...members,...suffix],fieldSlots,site:source.id,projection:key})
          if(projection==='result')for(const key of pairProjections)emitProjection(key,key.split('.'))
          else if(pairProjections.some(key=>key===projection)){
            const key=projection
            emitProjection(key,[])
            if(['near','far','first','second','arc'].includes(key))for(const nested of pairProjections.filter(p=>p.startsWith(key+'.')))emitProjection(nested,[nested.split('.')[1]!])
          }
          return
        }
        const pathMembers=privatePathMembers(source)
        if(projection!=='result'&&!pathMembers.some(key=>key===projection))return
        publicSourcePaths.push({definition:definitionSite,members,fieldSlots,site:source.id,projection})
        if(projection==='result')for(const endpoint of pathMembers)
          publicSourcePaths.push({definition:definitionSite,members:[...members,endpoint],fieldSlots,site:source.id,projection:endpoint})
      }
      emit(ts.isPropertyAssignment(refs)?refs.initializer:refs.name,[],[fieldSlot(refs)],new Set())
    }
    function expression(node:ts.Expression,owner:ts.VariableDeclaration):string{
      const emit=(child:ts.Expression)=>expression(child,owner)
      admit(!(checker.getTypeAtLocation(node).flags&ts.TypeFlags.Any),node)
      const motionOperand=motionSite?.file===path?operands.find(operand=>!operand.wrapper&&node.getStart(file)===operand.range.start&&node.end===operand.range.end):undefined
      if(motionSite&&motionOperand){
        if(motionEmissions.has(motionOperand.role))throw Error('Duplicate selective motion literal')
        motionEmissions.add(motionOperand.role)
        return helper+'.motionLiteral('+JSON.stringify(motionSite.id)+','+JSON.stringify(motionOperand.role)+','+node.getText(file)+')'
      }
      if(node.kind===ts.SyntaxKind.NullKeyword||ts.isNumericLiteral(node)||ts.isStringLiteral(node)||node.kind===ts.SyntaxKind.TrueKeyword||node.kind===ts.SyntaxKind.FalseKeyword)return node.getText(file)
      if(ts.isParenthesizedExpression(node))return '('+emit(node.expression)+')'
      if(ts.isIdentifier(node)){
        const target=declaration(node)
        admit(target,node)
        const parameter=parameters.get(target)
        if(parameter)return parameter
        // A real imported builtin is a data-only branded handle, not an
        // author cell. Author aliases still go through the memo graph.
        if(!authorPath(target.getSourceFile().fileName)&&isSdkDefaultLayer(checker,node)){usesBuiltinLayer=true;return node.getText(file)}
        admit(ts.isVariableDeclaration(target)&&!factory(target,'definePart')&&!factory(target,'canvas'),node)
        graph.get(owner)!.add(target)
        return node.getText(file)+'.read()'
      }
      if(ts.isArrayLiteralExpression(node)){
        admit(node.elements.length<=arrayLimit,node)
        return helper+'.array(['+node.elements.map(item=>memo(item,emit(item))).join(',')+'])'
      }
      if(ts.isObjectLiteralExpression(node)){
        const keys=new Set<string>()
        const fields=node.properties.map(prop=>{
          admit(ts.isPropertyAssignment(prop)||ts.isShorthandPropertyAssignment(prop)&&!prop.objectAssignmentInitializer,prop)
          const name=key(prop.name)
          admit(!keys.has(name),prop)
          keys.add(name)
          return name+':'+memo(prop,emit(ts.isPropertyAssignment(prop)?prop.initializer:prop.name))
        })
        return helper+'.record({'+fields.join(',')+'})'
      }
      if(ts.isPropertyAccessExpression(node)){
        admit(!node.questionDotToken,node)
        return helper+'.field('+emit(node.expression)+','+key(node.name)+')'
      }
      if(ts.isElementAccessExpression(node)){
        const n=boundedLiteralArrayIndex(checker,node)
        admit(n!==undefined,node)
        return helper+'.index('+emit(node.expression)+','+n+')'
      }
      if(ts.isConditionalExpression(node))return '('+helper+'.branch('+slotOf(node)+','+emit(node.condition)+')?'+emit(node.whenTrue)+':'+emit(node.whenFalse)+')'
      if(ts.isBinaryExpression(node)){
        admit(binary.has(node.operatorToken.kind),node)
        const op=node.operatorToken.getText(file)
        const shortCircuit=['&&','||','??'].includes(op)
        // A snapshot of a public record is not the author's private object.
        // No observing container identity or implicit object conversion.
        admit(shortCircuit||primitive(checker.getTypeAtLocation(node.left))&&primitive(checker.getTypeAtLocation(node.right)),node)
        const left=shortCircuit?helper+'.branch('+slotOf(node)+','+emit(node.left)+','+(op==='??')+')':emit(node.left)
        return '('+left+' '+op+' '+emit(node.right)+')'
      }
      if(ts.isPrefixUnaryExpression(node)){
        admit(node.operator===ts.SyntaxKind.ExclamationToken||primitive(checker.getTypeAtLocation(node.operand)),node)
        admit([ts.SyntaxKind.MinusToken,ts.SyntaxKind.PlusToken,ts.SyntaxKind.ExclamationToken].includes(node.operator),node)
        return '('+ts.tokenToString(node.operator)+'('+emit(node.operand)+'))'
      }
      admit(ts.isCallExpression(node)&&ts.isIdentifier(node.expression)&&!node.questionDotToken,node)
      // A literal canonical numeric wrapper is a data-only call, not a
      // geometry occurrence. Keep the real call and its ordinary argument
      // evaluation; malformed or dynamic specifications select fresh proof.
      if(sdkValue(checker,node.expression,'numeric')){
        const symbol=checker.getSymbolAtLocation(node.expression)
        const metadata=literalNumericMetadata(node)
        admit(symbol?.declarations?.length===1&&ts.isImportSpecifier(symbol.declarations[0]!)&&metadata,node)
        const operand=motionSite?.file===path?operands.find(o=>o.wrapper&&o.wrapper.call.start===node.getStart(file)&&o.wrapper.call.end===node.end):undefined
        if(operand&&motionSite){
          if(motionEmissions.has(operand.role)||metadata.value.range.start!==operand.range.start||metadata.value.range.end!==operand.range.end)throw Error('Unproven selective numeric wrapper emission')
          motionEmissions.add(operand.role)
          return file.text.slice(node.getStart(file),operand.range.start)+helper+'.motionLiteral('+JSON.stringify(motionSite.id)+','+JSON.stringify(operand.role)+','+metadata.value.text+')'+file.text.slice(operand.range.end,node.end)
        }
        return node.getText(file)
      }
      if(sdkValue(checker,node.expression,'group')){
        admit(groups.has(path+':'+node.getStart(file))&&node.arguments.length===1,node)
        return helper+'.group('+node.expression.getText(file)+','+emit(node.arguments[0]!)+')'
      }
      const site=calls.get(node.getStart(file)),target=declaration(node.expression)
      admit(site&&target&&site.call.end===node.end,node)
      const prefix=JSON.stringify(site.id)+','+node.expression.getText(file)+',['
      if(observeSource&&activeOwner){
        if(site.operation==='part'){
          const definition=site.definition
          admit(definition&&site.explicitPart,node)
          possibleEdges.push({from:activeOwner,to:definition.file+':part:'+definition.range.start,site:site.id})
        }else if(!privateDemandPresentationOperation(site.operation))geometryOwners.set(site.id,activeOwner)
      }
      if(site.operation==='part'){
        // A top-level Part call can execute its callback before a later
        // captured module binding is initialized. Deferring it would repair
        // the ordinary JS initialization order rather than preserve it.
        // The bounded mode only admits Part calls inside explicit draw callbacks.
        let lexical:ts.Node=node.parent
        while(!ts.isArrowFunction(lexical)&&!ts.isSourceFile(lexical))lexical=lexical.parent
        admit(ts.isArrowFunction(lexical),node)
        admit(ts.isVariableDeclaration(target)&&factory(target,'definePart')&&node.arguments.length===1,node)
        graph.get(owner)!.add(target)
        const arg=node.arguments[0]!
        return helper+'.part('+JSON.stringify(site.id)+','+node.expression.getText(file)+','+memo(arg,emit(arg))+')'
      }
      if(site.operation==='layer'){
        // Direct literal declarations, with certified root or concrete
        // Part owner. No computed or opaque Layer constructor.
        admit(ts.isFunctionDeclaration(target)&&site.layerDeclaration&&node.parent===owner&&owner.initializer===node&&node.arguments.length===1&&ts.isStringLiteral(node.arguments[0]!),node)
        return helper+'.layer('+JSON.stringify(site.id)+','+node.expression.getText(file)+','+node.arguments[0]!.getText(file)+')'
      }
      if(site.operation==='style'||site.operation==='inLayer'){
        // For checked, properly nested or disjoint calls, end offsets are
        // JavaScript's argument-before-callee evaluation order. A nested
        // transparent application executes before its outer application.
        const proof=site.presentation
        admit(ts.isFunctionDeclaration(target)&&proof&&proof.kind!=='group'&&(!observeSource||!proof.transformRecord)&&node.arguments.length===2,node)
        const [value,properties]=node.arguments as readonly ts.Expression[]
        let operand:string
        if(site.operation==='inLayer'){
          const handle=site.layerOperand
          admit(handle,node)
          operand=emit(properties!)
        }else operand=emit(properties!)
        return helper+'.'+site.operation+'('+JSON.stringify(site.id)+','+node.expression.getText(file)+','+memo(value!,emit(value!))+','+memo(properties!,operand)+','+JSON.stringify({path:proof.path,kind:proof.kind,...(proof.transformRecord?{transformRecord:true}:{}),order:site.call.end,standalone:proof.mode==='statement'})+')'
      }
      let aggregate:readonly AggregateSourceLeaf[]|undefined
      if(isTransform(site.operation)&&!demandTransformRoles(site)){
        aggregate=aggregateProof(node,site)
        if(observeSource&&aggregate)admit(aggregate.every(leaf=>leaf.path.length<16),node)
      }
      admit(ts.isFunctionDeclaration(target)&&(isTransform(site.operation)?demandTransformRoles(site)||aggregate:demandOperands(site.operation)),node)
      if(isTransform(site.operation)){
        const local:Record<string,string>={}
        for(const [role] of (aggregate?demandTransformOptions(site):demandTransformRoles(site))!){
          const argument=site.arguments.find(a=>a.role===role)!
          const producer=directLocalProducer(node,argument.value)
          if(producer)local[role]=producer
        }
        transformLocalSources.set(site.id,local)
      }
      return helper+(aggregate?'.aggregateCall(':'.call(')+prefix+node.arguments.map(emit).join(',')+']'+(aggregate?','+JSON.stringify(aggregate):'')+')'
    }
    // Only an immutable same-lexical-scope alias of an actual supported
    // geometry constructor/member can inherit the exact Work projection. No
    // arbitrary object traversal or name/coordinate inference.
    function sourceAlias(node:ts.VariableDeclaration,init:ts.Expression,scopeOwner?:ts.Node):Omit<SelectiveSourceAlias,'binding'>|undefined{
      const scope=(value:ts.Node):ts.Node=>{
        for(let p=value.parent;p;p=p.parent)if(ts.isFunctionLike(p)||ts.isSourceFile(p))return p
        return file
      }
      const owner=scopeOwner??scope(node),seen=new Set<ts.Node>(),members:string[]=[],fieldSlots:string[]=[]
      let recordShape:import('@nuinuicad/sdk/development').SourceRecordShape|undefined
      let current=init
      for(let depth=0;depth<16;depth++){
        if(seen.has(current))return
        seen.add(current)
        if(ts.isParenthesizedExpression(current)){current=current.expression;continue}
        const transparent=transparentPresentation(current)
        if(transparent){current=transparent;continue}
        const step=projectionStep(current)
        if(step){
          members.unshift(step.key)
          if(members.length>16)return
          current=step.receiver;continue
        }
        if(ts.isIdentifier(current)){
          const source=declaration(current)
          if(!source||!ts.isVariableDeclaration(source)||source.getSourceFile()!==file||scope(source)!==owner||!source.initializer||
            !ts.isVariableDeclarationList(source.parent)||!(source.parent.flags&ts.NodeFlags.Const))return
          recordShape=ts.isObjectLiteralExpression(source.initializer)?bindings.get(source.name.getStart(file))?.recordLiteral:undefined
          if(recordShape&&members.length)fieldSlots.push(JSON.parse(slotOf(source.initializer)) as string)
          current=source.initializer;continue
        }
        if(ts.isObjectLiteralExpression(current)){
          if(!recordShape||!members.length||current.properties.length!==recordShape.length)return
          const name=members.shift()!,i=recordShape.findIndex(field=>field.key===name),field=recordShape[i],prop=current.properties[i]
          if(!field||!prop||!ts.isPropertyAssignment(prop)&&!ts.isShorthandPropertyAssignment(prop)||!ts.isIdentifier(prop.name)||prop.name.text!==name)return
          fieldSlots.push(JSON.parse(slotOf(prop)) as string)
          recordShape=field.kind==='record'?field.members:undefined
          current=ts.isPropertyAssignment(prop)?prop.initializer:prop.name
          continue
        }
        if(!ts.isCallExpression(current))return
        const call=calls.get(current.getStart(file))
        if(!call||call.call.end!==current.end||call.operation==='part'||privateDemandPresentationOperation(call.operation)||sourceProducesScalar(call.operation)||!privateDemandSourceOperation(call.operation))return
        const aggregate=aggregateProof(current,call)
        if(aggregate){
          if(!aggregatePaths(aggregate).some(path=>hasPrefix(path,members)))return
          return {site:call.id,projection:'result',aggregatePath:members,...(fieldSlots.length?{fieldSlots}:{} )}
        }
        const pair=privatePairProjections(call.operation),possible=pair.length?pair:privatePathMembers(call)
        const projection=(members.join('.')||'result') as PrivateSourceProjection
        if(projection!=='result'&&!possible.some(key=>key===projection))return
        return {site:call.id,projection,...(fieldSlots.length?{fieldSlots}:{})}
      }
    }
    // Only the existing compiler-certified immutable record literal. Its
    // leaves must resolve to native local geometry; fields are observed only
    // if their already instrumented memo cells actually completed.
    function recordBinding(node:ts.VariableDeclaration,init:ts.Expression,binding:import('./source-sites.ts').BindingSite):readonly SelectiveSourceRecordPath[]|undefined{
      if(!binding.recordLiteral||!ts.isObjectLiteralExpression(init))return
      const rows:SelectiveSourceRecordPath[]=[]
      function walk(value:ts.Expression,shape:NonNullable<typeof binding.recordLiteral>,members:readonly string[],fieldSlots:readonly string[]):boolean{
        if(!ts.isObjectLiteralExpression(value)||value.properties.length!==shape.length||members.length>=15)return false
        return value.properties.every((prop,i)=>{
          const field=shape[i]!
          if(!ts.isPropertyAssignment(prop)&&!ts.isShorthandPropertyAssignment(prop)||!ts.isIdentifier(prop.name)||prop.name.text!==field.key)return false
          const child=ts.isPropertyAssignment(prop)?prop.initializer:prop.name
          const path=[...members,field.key],slots=[...fieldSlots,JSON.parse(slotOf(prop)) as string]
          if(field.kind==='record')return !!field.members&&walk(child,field.members,path,slots)
          const proof=sourceAlias(node,child)
          if(!proof||proof.aggregatePath!==undefined)return false
          rows.push({binding:binding.id,members:path,site:proof.site,projection:proof.projection,fieldSlots:[...slots,...(proof.fieldSlots??[])]})
          return rows.length<=1024
        })
      }
      if(walk(init,binding.recordLiteral,[],[])&&rows.length)return rows
    }
    function variable(node:ts.VariableDeclaration,top:boolean):string{
      const init=node.initializer
      admit(ts.isIdentifier(node.name)&&nameIsSafe(node.name.text)&&init&&ts.isVariableDeclarationList(node.parent)&&(node.parent.flags&ts.NodeFlags.Const)&&!(node.parent.flags&ts.NodeFlags.Using),node)
      admit(!top||node.name.text!=='then',node)
      graph.set(node,new Set())
      const prefix='const '+node.name.getText(file)+'='
      const part=factory(node,'definePart')
      if(!part&&!factory(node,'canvas')){
        const binding=bindings.get(node.name.getStart(file))
        const alias=observeSource&&binding&&(!ts.isCallExpression(init)||transparentPresentation(init))?sourceAlias(node,init):undefined
        if(alias&&binding)sourceAliases.push({binding:binding.id,...alias})
        const record=observeSource&&binding?recordBinding(node,init,binding):undefined
        if(record){admit(sourceRecordPaths.length+record.length<=10000,node);sourceRecordPaths.push(...record)}
        const body=expression(init,node)
        const traced=record?helper+'.observeRecord('+JSON.stringify(binding!.id)+','+body+')':binding?bind+'('+JSON.stringify(binding.id)+',false,'+body+(binding.inspection?','+JSON.stringify(binding.inspection):'')+')':body
        const directLayer=ts.isCallExpression(init)&&calls.get(init.getStart(file))?.operation==='layer'
        return prefix+memo(init,traced)+';'+(directLayer?helper+'.declareLayer('+node.name.getText(file)+');':'')
      }
      admit(top&&ts.isCallExpression(init)&&!init.questionDotToken&&init.arguments.length===1&&ts.isIdentifier(init.expression),node)
      const target=declaration(init.expression)
      admit(target&&ts.isFunctionDeclaration(target),node)
      const options=init.arguments[0]!
      admit(ts.isObjectLiteralExpression(options)&&options.properties.length===1,options)
      const draw=options.properties[0]!
      admit(ts.isPropertyAssignment(draw)&&key(draw.name)==='"draw"'&&ts.isArrowFunction(draw.initializer),draw)
      const callback=draw.initializer
      admit(!callback.modifiers&&callback.parameters.length<=(part?1:0),callback)
      const input=fresh('__nuiInput'),param=callback.parameters[0]
      if(param){
        admit(!param.initializer&&!param.dotDotDotToken&&!param.questionToken,param)
        if(ts.isIdentifier(param.name))parameters.set(param,input+'.read()')
        else{
          admit(ts.isObjectBindingPattern(param.name),param)
          for(const item of param.name.elements){
            admit(ts.isIdentifier(item.name)&&!item.dotDotDotToken&&!item.initializer,item)
            parameters.set(item,helper+'.field('+input+'.read(),'+key(item.propertyName??item.name)+')')
          }
        }
      }
      const priorOwner=activeOwner
      if(observeSource){
        activeOwner=path+':'+(part?'part':'canvas')+':'+node.name.getStart(file)
        if(!part&&path===identity.entry.file&&node.name.text===identity.entry.exportName)staticRoot=activeOwner
      }
      const body=callback.body,locals:string[]=[]
      let result:ts.Expression
      if(ts.isBlock(body)){
        const last=body.statements.at(-1)
        admit(last&&ts.isReturnStatement(last)&&last.expression,body)
        if(part&&observeSource){
          const proof=proveLocalDrawingGroups(checker,file,{file:path!,range:{start:node.name.getStart(file),end:node.name.end}},callback,last.expression,calls)
          admit(groupProofs.length+proof.length<=1024,body)
          for(const row of proof){groups.add(row.call);groupProofs.push(row)}
        }
        for(const stmt of body.statements.slice(0,-1)){
          if(part&&ts.isExpressionStatement(stmt)&&ts.isCallExpression(stmt.expression)&&calls.get(stmt.expression.getStart(file))?.presentation?.mode==='statement'){
            locals.push(expression(stmt.expression,node)+';')
            continue
          }
          admit(ts.isVariableStatement(stmt)&&!stmt.modifiers,stmt)
          for(const local of stmt.declarationList.declarations){
            locals.push(variable(local,false))
            graph.get(node)!.add(local)
          }
        }
        result=last.expression
      }else result=body
      while(ts.isParenthesizedExpression(result))result=result.expression
      if(part){
        admit(ts.isObjectLiteralExpression(result)&&result.properties.some(p=>p.name&&key(p.name)==='"drawing"')
          &&result.properties.every(p=>p.name&&['"drawing"','"refs"'].includes(key(p.name))),result)
        if(observeSource)publicPaths(node,callback,result)
      }
      const emitted=prefix+init.expression.getText(file)+'({draw:('+input+')=>{'+locals.join('\n')+'return '+expression(result,node)+';}});'
      activeOwner=priorOwner
      return emitted
    }
    for(const stmt of file.statements){
      if(ts.isImportDeclaration(stmt)){
        const clause=stmt.importClause
        admit(ts.isStringLiteral(stmt.moduleSpecifier)&&!stmt.attributes&&clause&&!clause.name&&clause.namedBindings&&ts.isNamedImports(clause.namedBindings),stmt)
        const spec=stmt.moduleSpecifier.text
        admit(spec==='@nuinuicad/sdk'||spec.startsWith('./')||spec.startsWith('../'),stmt)
        if(spec!=='@nuinuicad/sdk'){
          const imported=checker.getSymbolAtLocation(stmt.moduleSpecifier)?.valueDeclaration
          admit(imported&&ts.isSourceFile(imported),stmt)
          graph.get(file)!.add(imported)
        }
        lines.push(stmt.getText(file)+';')
      }else if(ts.isTypeAliasDeclaration(stmt)||ts.isInterfaceDeclaration(stmt))continue
      else{
        admit(ts.isVariableStatement(stmt)&&!stmt.modifiers?.some(m=>m.kind!==ts.SyntaxKind.ExportKeyword),stmt)
        for(const node of stmt.declarationList.declarations)lines.push((stmt.modifiers?.length?'export ':'')+variable(node,true))
      }
    }
    files.set(path,lines.join('\n'))
  }
  const active=new Set<Dependency>(),done=new Set<Dependency>()
  function visit(node:Dependency){
    if(done.has(node))return
    if(active.has(node))throw Error('Cyclic selective dependency')
    const edges=graph.get(node)
    admit(edges,node)
    active.add(node)
    for(const child of edges)visit(child)
    active.delete(node)
    done.add(node)
  }
  for(const node of graph.keys())visit(node)
  const hasLayer=usesBuiltinLayer||!!sites.layerPublications?.length||sites.calls.some(call=>call.operation==='layer'||call.operation==='inLayer')
  if(observeSource&&!staticRoot)throw Error('Missing static selective Canvas topology')
  const uniqueSourceGeometryPaths=staticRoot?uniqueStaticGeometryPaths(staticRoot,possibleEdges,geometryOwners):new Map<string,readonly string[]>()
  const motionFrames=motionSite&&uniqueSourceGeometryPaths.get(motionSite.id)
  const styleRevision=proveStyleRevision(program,sites,sdk,identity)
  const motionPresentation=hasLayer||sites.calls.some(call=>call.operation==='style')
  if(motionRequest&&(groupProofs.length||!motionSite||motionEmissions.size!==operands.length||!motionFrames||!privateDemandCartesianMotionGraph(sites,!!styleRevision)||(motionSite.operation==='polar'||motionSite.operation==='between'||operands.some(o=>o.wrapper))&&motionPresentation))
    throw Error('Unproven selective motion topology')
  const motion:SelectiveMotionPlan|undefined=motionRequest&&motionSite&&motionFrames?{
    site:motionRequest.site,path:motionRequest.path,file:motionSite.file,frames:motionFrames,operands,...(operands.some(o=>o.wrapper)?{wrapped:true as const}:{}),...(motionSite.operation==='polar'?{polar:true as const}:motionSite.operation==='between'?{between:true as const}:{}),...(motionPresentation?{presentation:true as const}:{})
  }:undefined
  return {program,files,sites,slots:[...slots],publicSourcePaths,sourceAliases,sourceRecordPaths,uniqueSourceGeometryPaths,transformLocalSources,aggregateTransforms,hasLayer,groupProofs,motion,styleRevision:motion||groupProofs.length?undefined:styleRevision}
}
