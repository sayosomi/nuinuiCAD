import { extractDeclarationArgumentsFor } from "./dslExtractDeclarationSchema";
import { isStaticNamedAuthoredScope } from "./sourceOwnership";
import { geometryReferenceRoleForBuiltinParameter } from "./dslGeometryReferenceRole";
import { BUILTIN_FUNCTIONS, isBuiltinFunctionName, type BuiltinFunctionName } from "../scalars/builtinFunctions";
import { exactAuthoredValueSpan, type DiagnosticSpanContext } from "./dslDiagnosticSpan";
import type { DslSpan, DslStatement } from "./dslTypes";
import { matchingDslDelimiter, scanCallArgs } from "./dslArgScanner";
import { parseScalarExpression } from "../scalars/expressionParser";
import type { ScalarExpressionAst } from "../scalars/expressionAst";
import { scanLabelTextTemplate } from "../scalars/textTemplateScan";
import { constructionFor } from "./dslConstructions";
import { createCadElement } from "../model/elementFactory";
import { findParameterDefinition, scalarTypeForParameterDefinition } from "../parameters/parameterDefinitions";

export const isUnassignedScalarGeometryName = (value: string) => /^[\p{ID_Start}_][\p{ID_Continue}]*$/u.test(value);

export type GeometryMeasurementBuiltin = BuiltinFunctionName;

/** Whole checked-signature shape, regardless of whether the arguments contain
 * values or markers. Execution admission remains the caller's responsibility. */
export const scanWholeGeometryMeasurement = (source: string) => {
  const open = /^([\p{ID_Start}_][\p{ID_Continue}]*)\s*\(/u.exec(source);
  if (!open) return null;
  const close = matchingDslDelimiter(source, open[0].length - 1);
  if (close !== source.length - 1) return null;
  const { args, errors } = scanCallArgs(source, { start: open[0].length, end: close });
  const builtin = open[1]!;
  if(!isBuiltinFunctionName(builtin))return null;
  const signatures = BUILTIN_FUNCTIONS.get(builtin)?.signatures;
  const signature = signatures?.[0];
  if (errors.length || signatures?.length !== 1 || !signature || signature.returnType.kind !== "number" || args.length !== signature.parameters.length) return null;
  const operands: { arg: typeof args[number]; ordinal: number; geometryInterface: "point" | "line" | "path"; role:"geometry"|"endpoint" }[] = [];
  const seen = new Set<number>();
  for (const [indexInSource, arg] of args.entries()) {
    const ordinal = signature.callingStyle === "named"
      ? signature.parameters.findIndex(parameter => parameter.name === arg.key)
      : arg.key === null ? indexInSource : -1;
    if (ordinal < 0 || seen.has(ordinal) || arg.optionalSpan) return null;
    seen.add(ordinal);
    const parameter = signature.parameters[ordinal];
    const role = parameter && geometryReferenceRoleForBuiltinParameter(parameter.type);
    if (!role || role.multiplicity !== "single" || role.optional) return null;
    const geometryInterface = role.expectedGeometryInterface;
    operands.push({ arg, ordinal, geometryInterface, role:role.role });
  }
  return { builtin, operands };
};

/** Preserve existing admission policy for the legacy measurement draft
 * callers. Both use the same whole-call signature and role facts. */
export const scanMeasurementGeometryOperands = (source: string, requiredBuiltin?: "distance") => {
  const call = scanWholeGeometryMeasurement(source);
  return call && (requiredBuiltin ? call.builtin === requiredBuiltin : call.builtin === "angle" || call.builtin === "pathDistance")
    ? call.operands : null;
};

/** Project the same signature operand whether it contains a marker or a
 * value. The canonical parser substatement, not a re-parsed enclosing line
 * (including export tables), owns the initializer and its physical range.
 * This is source evidence only: a caller still proves candidacy and commit.
 */
export const scalarGeometryCallOperandSlot = (
  spans: DiagnosticSpanContext,
  statement: DslStatement,
  initializer: DslSpan,
  expression: string,
  operand: NonNullable<ReturnType<typeof scanMeasurementGeometryOperands>>[number]
) => {
  const logical = spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
  if (!logical || statement.sourceRevision !== spans.sourceMap.sourceRevision ||
      logical.range.sourceRevision !== spans.sourceMap.sourceRevision || logical.range.to !== statement.documentRange.to ||
      logical.logicalText.slice(initializer.start, initializer.end) !== expression ||
      operand.arg.valueSpan.start < 0 || operand.arg.valueSpan.end > expression.length) return null;
  const logicalSpan = { start: initializer.start + operand.arg.valueSpan.start, end: initializer.start + operand.arg.valueSpan.end };
  const proof = exactAuthoredValueSpan(spans, statement, logicalSpan, operand.arg.value);
  if (!proof || !operand.arg.value) return null;
  return { ...proof, geometryInterface: operand.geometryInterface, role:operand.role };
};

/** One actual numeric source site and its geometry-argument roles. The
 * parser supplies call boundaries even when a call is part of a larger
 * expression. The existing signature and physical slot owners do the
 * remaining work. This projection is never evaluation or edit authorization.
 */
export type NumericReferenceSourceSite={kind:"binding";span:DslSpan;expression:string} | {
    kind:"parameter";parameterKey:string;label:string;span:DslSpan;expression:string
  } | {kind:"textTemplate";label:"text";ordinal:number;span:DslSpan;expression:string};

export const numericReferenceSourceSitesInStatement=(statement:DslStatement)=>{
  const sites:NumericReferenceSourceSite[]=[];
  if(statement.kind==="typedDeclaration"&&statement.valueType?.kind==="number"&&statement.payloadSpans.initializer){
    sites.push({kind:"binding",span:statement.payloadSpans.initializer,expression:statement.initializer});
  }else if(statement.kind==="extract"){
    const schema=extractDeclarationArgumentsFor(statement.declaration);
    for(const attr of statement.attrs){
      if(statement.attrs.filter(candidate=>candidate.key===attr.key).length!==1||
         !schema.some(argument=>argument.name===attr.key&&"type" in argument&&argument.type==="number"))continue;
      sites.push({kind:"parameter",parameterKey:attr.key,label:attr.key,span:{start:attr.valueStart,end:attr.valueEnd},expression:attr.value});
    }
  }else if(statement.kind==="element"&&statement.type&&!statement.extractPart){
    const construction=constructionFor(statement.category,statement.construction);
    const template=createCadElement(statement.type,[],{createId:()=>"reference-pick-numeric-site-schema"});
    for(const attr of statement.attrs){
      const argument=construction?.args.find(arg=>arg.arg===attr.key&&!arg.positional&&!arg.special);
      const parameter=argument&&findParameterDefinition(template,argument.parameterKey??argument.arg);
      if(statement.type==="text"&&attr.key==="text"&&statement.attrs.filter(candidate=>candidate.key===attr.key).length===1){
        const scan=scanLabelTextTemplate(attr.value,{start:0,end:attr.value.length});
        if(scan&&scan.kind!=="error"&&!scan.concatenated)for(const [ordinal,segment] of scan.segments.entries()){
          if(segment.kind!=="hole"||segment.stringOperand)continue;
          const span={start:attr.valueStart+segment.contentSpan.start,end:attr.valueStart+segment.contentSpan.end};
          sites.push({kind:"textTemplate",label:"text",ordinal,span,expression:attr.value.slice(segment.contentSpan.start,segment.contentSpan.end)});
        }
      }
      if(!parameter||scalarTypeForParameterDefinition(parameter)?.kind!=="number"||
         statement.attrs.filter(candidate=>candidate.key===attr.key).length!==1)continue;
      sites.push({kind:"parameter",parameterKey:parameter.key,label:attr.key,
        span:{start:attr.valueStart,end:attr.valueEnd},expression:attr.value});
    }
  }
  return sites;
};

export const geometryMeasurementSourcesInStatement=(
  spans:DiagnosticSpanContext,statement:DslStatement
)=>{
  // Text interpolation uses the same source sites. Existing measurement
  // execution receipts cover bindings and construction parameters only.
  const sites=(statement.kind==="extract"?[]:numericReferenceSourceSitesInStatement(statement)).filter((site):site is Exclude<NumericReferenceSourceSite,{kind:"textTemplate"}>=>site.kind!=="textTemplate");
  const results=[];
  for(const site of sites){
    const parsed=parseScalarExpression(site.expression,{start:0,end:site.expression.length},
      {rolePostfix:true,referencePickAuthoringMarkers:true});
    if(!parsed.ast)continue;
    const calls:{node:Extract<ScalarExpressionAst,{kind:"call"}>;dynamic:boolean}[]=[];
    const visit=(node:ScalarExpressionAst,dynamic=false):void=>{
      switch(node.kind){
        case "call":
          calls.push({node,dynamic});
          node.args.forEach(argument=>visit(argument.expression,dynamic));break;
        case "unary":visit(node.operand,dynamic);break;
        case "group":visit(node.expression,dynamic);break;
        case "binary":
          visit(node.left,dynamic);visit(node.right,dynamic||node.operator==="??"||node.operator==="&&"||node.operator==="||");break;
        case "valueIf":
          visit(node.condition,dynamic);visit(node.thenBranch,true);if(node.elseBranch)visit(node.elseBranch,true);break;
        case "valueMatch":
          visit(node.scrutinee,dynamic);node.arms.forEach(arm=>visit(arm.expression,true));break;
        default:break;
      }
    };
    visit(parsed.ast);
    for(const {node,dynamic} of calls){
      const expression=site.expression.slice(node.span.start,node.span.end);
      const call=scanWholeGeometryMeasurement(expression);
      if(!call||call.builtin!==node.name)continue;
      const callSpan={start:site.span.start+node.span.start,end:site.span.start+node.span.end};
      const slots=call.operands.map(operand=>{
        const slot=scalarGeometryCallOperandSlot(spans,statement,callSpan,expression,operand);
        return slot?{...slot,ordinal:operand.ordinal,source:operand.arg.value}:null;
      });
      if(slots.some(slot=>!slot))continue;
      results.push({site,builtin:call.builtin,callSpan,dynamic,slots:slots.filter(slot=>slot!==null)});
    }
  }
  return results;
};

/** Static lexical owner of a measurement or one of its drawable operands.
 * A Group is a namespace, not a runtime occurrence. Dynamic branches do
 * not inherit this static proof. */
export const isStaticMeasurementSourceOwner = (statements:readonly DslStatement[],index:number,stop?:number)=>{
  const item=statements[index];
  const part=item?.kind==="element"?item.extractPart:undefined;
  const head=part&&statements[part.declarationIndex];
  // A generated static part's synthetic enclosure is its exact authored
  // extract/copy head, not a new lexical or runtime instance scope.
  if(part && (head?.kind!=="extract"||head.declaration!==part.declaration||
    item?.enclosing?.statementIndex!==part.declarationIndex||item.enclosing.branch!=="then"))return false;
  let parent=(part?head:item)?.enclosing;
  while(parent){
    if(parent.branch!=="then")return false;
    if(parent.statementIndex===stop)return true;
    const owner=statements[parent.statementIndex];
    if(!isStaticNamedAuthoredScope(owner)&&owner?.kind!=="example")return false;
    parent=owner.enclosing;
  }
  return stop===undefined;
};
