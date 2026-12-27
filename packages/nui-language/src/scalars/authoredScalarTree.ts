import type {ScalarExpressionAst} from "./expressionAst";
import type {TypedScalarExpression,TypedBuiltinArgument} from "./typedExpressionAst";
import {getBuiltinFunctionDefinition} from "./builtinFunctions";
const maxInspectionNodes=20_000;
const primitive=(kind:string|undefined)=>kind==="number"||kind==="boolean"||kind==="string";


// Lowered argument nodes must still refer to the parser-owned authored value.
export const sameAuthoredScalarTree = (ast: ScalarExpressionAst, node: TypedScalarExpression,
  checkReference?:(source:Extract<ScalarExpressionAst,{kind:"reference"}>,runtime:Extract<TypedScalarExpression,{kind:"reference"}>)=>boolean, sourceToRuntimeOffset=0,
  special?:(source:ScalarExpressionAst,runtime:TypedScalarExpression)=>readonly [ScalarExpressionAst,TypedScalarExpression][]|null|undefined,
  checkGeometryArgument?:(source:ScalarExpressionAst,runtime:Exclude<TypedBuiltinArgument,{kind:"scalar"}>)=>readonly [ScalarExpressionAst,TypedScalarExpression][]|null): boolean => {
  const sameSpan=(a:{start:number;end:number},b:{start:number;end:number})=>a.start+sourceToRuntimeOffset===b.start&&a.end+sourceToRuntimeOffset===b.end;
  const pending: [ScalarExpressionAst, TypedScalarExpression][] = [[ast, node]];
  let count = 0;
  while (pending.length) {
    const [source, runtime] = pending.pop()!;
    if (++count > maxInspectionNodes || !sameSpan(source.span, runtime.span) || !primitive(runtime.type?.kind)) return false;
    const children=special?.(source,runtime);
    if(children===null)return false;
    if(children!==undefined){pending.push(...children);continue;}
    if(source.kind!==runtime.kind)return false;
    if (source.kind === "numberLiteral" || source.kind === "stringLiteral" || source.kind === "booleanLiteral") {
      if (!(runtime.kind === "numberLiteral" || runtime.kind === "stringLiteral" || runtime.kind === "booleanLiteral") ||
          !Object.is(source.value, runtime.value)) return false;
    } else if (source.kind === "reference") {
      if (runtime.kind !== "reference" || !runtime.bindingId || source.name !== runtime.name ||
          !sameSpan(source.nameSpan, runtime.nameSpan)||checkReference&&!checkReference(source,runtime)) return false;
    } else if (source.kind === "group") {
      if (runtime.kind !== "group") return false;
      pending.push([source.expression, runtime.expression]);
    } else if (source.kind === "unary") {
      if (runtime.kind !== "unary" || source.operator !== runtime.operator) return false;
      pending.push([source.operand, runtime.operand]);
    } else if (source.kind === "binary") {
      if (runtime.kind !== "binary" || source.operator !== runtime.operator) return false;
      pending.push([source.left, runtime.left], [source.right, runtime.right]);
    } else if (source.kind === "call") {
      if (runtime.kind !== "call" || runtime.target?.kind !== "builtin" ||
          runtime.target.name !== source.name || source.name !== runtime.name ||
          !sameSpan(source.nameSpan, runtime.nameSpan) || source.args.length !== runtime.args.length) return false;
      const args = source.args;
      let bySignatureIndex = args;
      if (args.some(arg => arg.kind === "named")) {
        // Lowering and the observer address children in canonical signature
        // order, while the parser retains the order written in Source.
        const named = new Map(args.flatMap(arg => arg.kind === "named" ? [[arg.name, arg] as const] : []));
        if (named.size !== args.length) return false;
        const signatures = getBuiltinFunctionDefinition(runtime.target.name)?.signatures.filter(signature =>
          signature.callingStyle === "named" && signature.parameters.length === named.size &&
          signature.parameters.every(parameter => named.has(parameter.name)));
        if (signatures?.length !== 1 || signatures[0]?.callingStyle !== "named") return false;
        bySignatureIndex = signatures[0].parameters.map(parameter => named.get(parameter.name)!);
      }
      for (const [index, authored] of bySignatureIndex.entries()) {
        const lowered = runtime.args[index];
        if(!lowered)return false;
        if(lowered.kind==="scalar")pending.push([authored.expression,lowered.expression]);
        else {
          const operands=checkGeometryArgument?.(authored.expression,lowered);
          if(!operands)return false;
          pending.push(...operands);
        }
      }
    } else return false;
  }
  return true;
};
