import ts from 'typescript'
import {finiteStepChoices as choices} from '@nuinuicad/sdk/development'
import {authorPath,isSdkFunctionDeclaration,isSdkTypeAliasDeclaration,valueDeclaration} from './source-sites.ts'
import type {Span} from './source-sites.ts'

export type FiniteValue=string|boolean
export type FiniteLiteral=Readonly<{range:Span;value:FiniteValue;text:string;quote?:'"'|"'"}>
export type FiniteSourceChoice=Readonly<{kind:'choice';range:Span;literal:FiniteLiteral;values:readonly FiniteValue[]}>
export function finiteLiteral(node:ts.Node):FiniteLiteral|undefined{
  const start=node.getStart(),text=node.getText(),range={start,end:node.end}
  if(ts.isStringLiteral(node)){
    // Plain authored tokens only; escaped spellings and templates are not
    // silently normalized by a Source edit.
    const quote=text[0];if((quote!=="'"&&quote!=='"')||text!==quote+node.text+quote||node.text.includes('\\'))return
    return {range,value:node.text,text,quote}
  }
  if(node.kind===ts.SyntaxKind.TrueKeyword||node.kind===ts.SyntaxKind.FalseKeyword)return {range,value:node.kind===ts.SyntaxKind.TrueKeyword,text}
}
// Canonical SDK roles, not inferred from the spelling of the callee or
// the current value. All roles below require its actual resolved declaration.
const roles:Readonly<Record<string,Readonly<Record<string,readonly FiniteValue[]>>>>={
  tangentOffset:{curveSide:choices.curveSides},offsetLine:{side:choices.offsetSides,closed:choices.booleanChoices,suppressTrimWarnings:choices.booleanChoices},
  commonTangent:{kind:choices.tangentKinds,side:choices.tangentSides},arc:{direction:choices.arcDirections},
  onLine:{from:choices.pathEndpoints},extract:{left:choices.pathEndpoints,right:choices.pathEndpoints},extendTrim:{endpoint:choices.pathEndpoints},
  edge:{endpoint1:choices.pathEndpoints,endpoint2:choices.pathEndpoints},corner:{endpoint1:choices.pathEndpoints,endpoint2:choices.pathEndpoints},lineAngle:{endpoint1:choices.pathEndpoints,endpoint2:choices.pathEndpoints},
  polyline:{closed:choices.booleanChoices},join:{closed:choices.booleanChoices},intersection:{extensions:choices.booleanChoices},transform:{mirrorX:choices.booleanChoices},
  style:{visible:choices.booleanChoices,lineType:choices.lineTypes,color:choices.themeColors,fill:choices.fillColors,background:choices.fillColors},
}
// The same role can be authored in an explicitly typed SDK options record
// before a call. Only the actual SDK property declaration owns that domain.
const sdkOptionOwners:Readonly<Record<string,string>>={Style:'style',OffsetLineOptions:'offsetLine',PolylineOptions:'polyline',JoinOptions:'join',
  OnLineOptions:'onLine',ExtractInput:'extract',IntersectionOptions:'intersection',TangentOffsetOptions:'tangentOffset',CommonTangentOptions:'commonTangent',ArcOptions:'arc',
  ExtendTrimOptions:'extendTrim',EdgeOptions:'edge',CornerOptions:'corner',LineAngleInput:'lineAngle',TransformOptions:'transform'}
function optionsPropertyChoices(declaration:ts.Declaration|undefined):readonly FiniteValue[]|undefined{
  if(!declaration||!ts.isPropertySignature(declaration))return
  let parent:ts.Node|undefined=declaration.parent
  while(parent&&!ts.isTypeAliasDeclaration(parent))parent=parent.parent
  if(!parent||!ts.isTypeAliasDeclaration(parent)||!isSdkTypeAliasDeclaration(parent))return
  const role=plainKey(declaration.name),owner=sdkOptionOwners[parent.name.text]
  return owner&&role?roles[owner]?.[role]:undefined
}
const invalid=(type:ts.Type)=>!!(type.flags&(ts.TypeFlags.Any|ts.TypeFlags.Unknown|ts.TypeFlags.Never))
function plainKey(name:ts.PropertyName){return ts.isIdentifier(name)||ts.isStringLiteral(name)?name.text:undefined}
function ownProperty(object:ts.ObjectLiteralExpression,property:ts.PropertyAssignment){
  const seen=new Set<string>()
  for(const field of object.properties){if(!ts.isPropertyAssignment(field)&&!ts.isShorthandPropertyAssignment(field))return false
    const key=plainKey(field.name);if(key===undefined||seen.has(key)||key==='__proto__')return false;seen.add(key)}
  return object.properties.includes(property)
}
function declarationType(declaration:ts.Declaration|undefined){return declaration&&(ts.isVariableDeclaration(declaration)||ts.isParameter(declaration)||ts.isPropertySignature(declaration))?declaration.type:undefined}
function aliasDeclaration(checker:ts.TypeChecker,node:ts.TypeReferenceNode){
  if(node.typeArguments?.length)return
  let symbol=checker.getSymbolAtLocation(node.typeName)
  if(symbol&&symbol.flags&ts.SymbolFlags.Alias)symbol=checker.getAliasedSymbol(symbol)
  const decl=symbol?.declarations?.length===1?symbol.declarations[0]:undefined
  return decl&&ts.isTypeAliasDeclaration(decl)&&!decl.typeParameters?.length&&(authorPath(decl.getSourceFile().fileName)!==undefined||isSdkTypeAliasDeclaration(decl))?decl:undefined
}
function orderedType(checker:ts.TypeChecker,node:ts.TypeNode,seen=new Set<ts.Node>()):readonly FiniteValue[]|undefined{
  if(seen.has(node)||seen.size>24)return;seen.add(node)
  if(node.kind===ts.SyntaxKind.BooleanKeyword)return choices.booleanChoices
  if(ts.isParenthesizedTypeNode(node))return orderedType(checker,node.type,seen)
  if(ts.isTypeReferenceNode(node)){
    const alias=aliasDeclaration(checker,node)
    if(alias&&isSdkTypeAliasDeclaration(alias))return ({PathEndpoint:choices.pathEndpoints,CurveSide:choices.curveSides,TangentKind:choices.tangentKinds,TangentSide:choices.tangentSides,ArcDirection:choices.arcDirections} as Readonly<Record<string,readonly FiniteValue[]>>)[alias.name.text]
    return alias&&orderedType(checker,alias.type,seen)
  }
  if(!ts.isUnionTypeNode(node))return
  if(node.types.length===2&&node.types.every(member=>ts.isLiteralTypeNode(member)&&(member.literal.kind===ts.SyntaxKind.TrueKeyword||member.literal.kind===ts.SyntaxKind.FalseKeyword))&&node.types[0]!.kind===node.types[1]!.kind){
    const booleans=node.types.map(member=>(member as ts.LiteralTypeNode).literal.kind);if(new Set(booleans).size===2)return choices.booleanChoices
  }
  const values=node.types.map(member=>ts.isLiteralTypeNode(member)&&ts.isStringLiteral(member.literal)?member.literal.text:undefined)
  if(values.length<2||values.some(v=>v===undefined)||new Set(values).size!==values.length)return
  return values as string[]
}
function fits(checker:ts.TypeChecker,type:ts.Type,values:readonly FiniteValue[]){
  if(invalid(type))return false
  return values.every(value=>checker.isTypeAssignableTo(typeof value==='string'?checker.getStringLiteralType(value):value?checker.getTrueType():checker.getFalseType(),type))
}
function argumentOwner(checker:ts.TypeChecker,node:ts.Expression){
  const prop=ts.isPropertyAssignment(node.parent)&&node.parent.initializer===node?node.parent:undefined
  const object=prop&&ts.isObjectLiteralExpression(prop.parent)?prop.parent:undefined
  if(prop&&(!object||!ownProperty(object,prop)))return
  const argument=object??node,call=ts.isCallExpression(argument.parent)&&argument.parent.arguments.includes(argument)?argument.parent:undefined
  if(!call||call.questionDotToken||call.arguments.some(ts.isSpreadElement))return
  const signature=checker.getResolvedSignature(call),decl=signature?.getDeclaration(),index=call.arguments.indexOf(argument),parameter=decl?.parameters[index]
  if(!signature||!decl||!parameter||!ts.isIdentifier(parameter.name)||parameter.dotDotDotToken)return
  // Inference may change after replacing a finite literal. An explicit
  // type argument or a pre-instantiated callable alias is an authored
  // constraint that remains fixed across the edit. Resolve the exact
  // declaration in the callee's pre-invocation signature roster; absent
  // or ambiguous generic authority must not widen the instantiated type.
  const declaredGeneric=!!decl.typeParameters?.length
  const callableSignatures=checker.getSignaturesOfType(checker.getTypeAtLocation(call.expression),ts.SignatureKind.Call)
    .filter(candidate=>candidate.getDeclaration()===decl)
  const prebound=declaredGeneric&&(callableSignatures.length!==1||!callableSignatures[0]!.getTypeParameters()?.length)
  const explicit=!!call.typeArguments?.length||prebound,instantiated=signature.getParameters()[index]
  if(explicit&&!instantiated)return
  const parameterType=explicit?checker.getTypeOfSymbolAtLocation(instantiated!,call):checker.getTypeAtLocation(parameter)
  const constraint=explicit?parameterType:checker.getBaseConstraintOfType(parameterType)??parameterType
  const role=prop?plainKey(prop.name):parameter.name.text
  const symbol=prop&&role!==undefined?checker.getPropertyOfType(checker.getNonNullableType(constraint),role):undefined
  const field=prop?(symbol?checker.getTypeOfSymbolAtLocation(symbol,explicit?call:parameter):undefined):constraint
  const expected=field&&(explicit?field:checker.getBaseConstraintOfType(field)??field)
  if(!role||!expected)return
  return {call,decl,role,expected,parameter,property:prop,symbol}
}
export function proveFiniteSourceChoice(checker:ts.TypeChecker,node:ts.Expression,diagnostics:(file:ts.SourceFile)=>readonly ts.DiagnosticWithLocation[]):FiniteSourceChoice|undefined{
  const literal=finiteLiteral(node);if(!literal)return
  const overlaps=(owner:ts.Node)=>diagnostics(owner.getSourceFile()).some(d=>d.start<owner.end&&d.start+d.length>owner.getStart())
  const argument=argumentOwner(checker,node)
  const actual=argument&&valueDeclaration(checker,argument.call.expression)
  if(argument&&isSdkFunctionDeclaration(actual)&&!isSdkFunctionDeclaration(argument.decl))return
  let values:readonly FiniteValue[]|undefined,expected:ts.Type|undefined
  if(argument&&isSdkFunctionDeclaration(argument.decl)){
    const declaration=actual,op=ts.isFunctionDeclaration(argument.decl)?argument.decl.name?.text:undefined
    if(!op||!declaration||!isSdkFunctionDeclaration(declaration)||!ts.isFunctionDeclaration(declaration)||declaration.name?.text!==op||overlaps(argument.call))return
    values=roles[op]?.[argument.role];expected=argument.expected
  }else{
    // Explicit authored type syntax, not compiler union member order or
    // a singleton inferred from the current literal.
    let owner:ts.Node=node.parent,type:ts.TypeNode|undefined,propertyChoices:readonly FiniteValue[]|undefined,propertyExpected:ts.Type|undefined
    if((ts.isVariableDeclaration(owner)||ts.isParameter(owner))&&owner.initializer===node)type=owner.type
    else if(ts.isPropertyAssignment(owner)&&owner.initializer===node&&ts.isObjectLiteralExpression(owner.parent)&&ownProperty(owner.parent,owner)){
      const context=checker.getContextualType(owner.parent),name=plainKey(owner.name),symbol=context&&name!==undefined?checker.getPropertyOfType(context,name):undefined
      const ds=symbol?.declarations;if(ds?.length===1){type=declarationType(ds[0]);propertyChoices=optionsPropertyChoices(ds[0]);if(propertyChoices&&symbol)propertyExpected=checker.getTypeOfSymbolAtLocation(symbol,owner)}
    }else if(argument&&!argument.property&&authorPath(argument.decl.getSourceFile().fileName)!==undefined){
      if(!ts.isFunctionDeclaration(argument.decl)&&!ts.isArrowFunction(argument.decl)&&!ts.isFunctionExpression(argument.decl))return
      if(argument.decl.typeParameters?.length)return
      type=argument.parameter.type;owner=argument.call
    }
    if(!type||overlaps(owner)||overlaps(type))return
    values=propertyChoices??orderedType(checker,type);expected=propertyExpected??checker.getTypeFromTypeNode(type)
    const contextual=checker.getContextualType(node)
    if(contextual&&values&&!fits(checker,contextual,values))return
  }
  if(!values||!expected||!values.includes(literal.value)||!fits(checker,expected,values)||literal.quote&&values.some(value=>typeof value!=='string'||value.includes(literal.quote!)||/[\\\r\n\u2028\u2029]/u.test(value)))return
  const result={kind:'choice' as const,range:literal.range,literal,values:[...values]}
  return Object.freeze({...result,range:Object.freeze(result.range),literal:Object.freeze({...literal,range:Object.freeze(literal.range)}),values:Object.freeze(result.values)})
}
