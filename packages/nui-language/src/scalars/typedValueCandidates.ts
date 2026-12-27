import { TEXT_TEMPLATE_INTERPOLATION_TYPES } from "./textTemplateTypes";
// Pure, metadata-driven candidate generation for typed value completion.
// Reads a precomputed BindingCatalog/BindingAnalysis && never re-parses source,
// re-resolves names, || re-runs typecheck.
//
// Literal/operator tables mirror src/scalars/expressionTypecheck.ts's own
// SIMPLE_BINARY_RULES/checkEqualityBinary matrix exactly (never re-derived):
// number allows arithmetic, numeric comparison, && equality; boolean allows
// ` && `/` || `/equality (`!` is a prefix, offered separately); string/choice
// allow only equality. Binding reference candidates reuse
// bindingResolution.ts's visibleBindingsAt, which already returns exactly one
// binding per visible name (innermost, shadow-resolved). The current declaration
// is filtered below because it is a self-reference rather than a completion
// candidate.

import type { BindingAnalysis } from "./bindingAnalysis";
import type { Binding, BindingCatalog, BindingId } from "./bindingCatalog";
import { type BindingReferenceSite, visibleBindingsAt } from "./bindingResolution";
import { BUILTIN_CONSTANT_DEFINITIONS } from "./builtinConstants";
import { BUILTIN_FUNCTION_DEFINITIONS, type BuiltinFunctionName } from "./builtinFunctions";
import type { ScalarExpressionToken } from "./expressionTokenizer";
import type { ScalarSpan } from "./literalScanner";
import { isScalarCompletionBindingAssignable, isScalarExpressionTypeAssignable, isScalarTypeAssignable } from "./scalarAssignability";
import { dslRequiredValueTypeOf, scalarExpressionTypeOfDslValueType, scalarTypeOfDslValueType } from "../dsl/dslValueTypes";
import { scalarExpressionCompletionContextAt, type ScalarExpressionCompletionContext, type ScalarCoalesceOperand, type ScalarOperandTypeProof } from "./scalarExpressionPositionClassifier";
import type { ScalarExpressionAst } from "./expressionAst";
import { collectScalarExpressionReferences } from "./expressionReferenceCollector";
import { typecheckScalarExpression } from "./expressionTypecheck";
import { isChoiceScalarType, type ScalarExpressionType, type ScalarType } from "./types";

export type ScalarValueCandidate = { readonly label: string };
export type ScalarBindingCandidate = { readonly name: string; readonly bindingId: BindingId; readonly type: ScalarExpressionType | null };

/** boolean literal candidates first (declared value order matches source authoring convention elsewhere: true before false). */
export const scalarLiteralCandidates = (type: ScalarType): readonly ScalarValueCandidate[] => {
  if (type.kind === "number") {
    return BUILTIN_CONSTANT_DEFINITIONS
      .filter((definition) => isScalarTypeAssignable(definition.type, type))
      .map((definition) => ({ label: definition.name }));
  }
  if (type.kind === "boolean") return [{ label: "true" }, { label: "false" }];
  if (isChoiceScalarType(type)) return type.options.map((option) => ({ label: option }));
  return [];
};

const NUMBER_OPERATORS = ["+", "-", "*", "/", "<", "<=", ">", ">=", "==", "!="] as const;
const BOOLEAN_OPERATORS = [" and ", " or ", "==", "!="] as const;
const STRING_OPERATORS = ["+", "==", "!="] as const;
const EQUALITY_ONLY_OPERATORS = ["==", "!="] as const;

/** `operandType === null` (unresolved/undefined preceding operand) offers no operator - a caller cannot know which matrix applies. */
export const scalarOperatorCandidates = (operandType: ScalarType | null): readonly ScalarValueCandidate[] => {
  if (operandType === null) return [];
  if (operandType.kind === "number") return NUMBER_OPERATORS.map((label) => ({ label }));
  if (operandType.kind === "boolean") return BOOLEAN_OPERATORS.map((label) => ({ label }));
  if (operandType.kind === "string") return STRING_OPERATORS.map((label) => ({ label }));
  return EQUALITY_ONLY_OPERATORS.map((label) => ({ label }));
};

/** Unary `!` is only ever valid ahead of a boolean operand (expressionTypecheck.ts's `unary` rule); offered at an operand-start position, never after an operand. */
export const scalarPrefixOperatorCandidates = (expectedType: ScalarType | null): readonly ScalarValueCandidate[] =>
  expectedType === null || expectedType.kind === "boolean" ? [{ label: "!" }] : [];

/**
 * Every non-`typed` binding kind (iteration) carries
 * `declaredType: null` in the catalog && is treated as implicit `number` at
 * every existing read site (see expressionTypecheck.ts's own `binding.kind ===
 * "typed" ? binding.declaredType : (binding.declaredType ?? NUMBER_TYPE)`).
 * This mirrors that exact convention rather than re-deriving it.
 */
const declaredOrImplicitType = (binding: Binding): ScalarType | null =>
  binding.kind === "typed"
    ? scalarTypeOfDslValueType(binding.declaredType)
    : (scalarTypeOfDslValueType(binding.declaredType) ?? { kind: "number" });

// literalScanner.ts's ScalarLiteralToken (this token's `.literal` field type)
// is exactly these 4 success variants - a scan error is the separate
// ScalarLiteralScanError type && never reaches a "literal" token at all
// (tokenizeScalarExpression returns early on error instead) - so this switch
// is already exhaustive with no `default`/unreachable branch needed.
export const literalTokenScalarType = (literal: ScalarExpressionToken & { kind: "literal" }): ScalarType => {
  switch (literal.literal.kind) {
    case "number":
      return { kind: "number" };
    case "string":
      return { kind: "string" };
    case "boolean":
      return { kind: "boolean" };
    case "choice":
      // Operator selection only ever inspects `.kind` (string/choice share the
      // equality-only matrix) - the concrete option list is never meaningful
      // here, so an empty list is a safe placeholder, never surfaced to a caller.
      return { kind: "choice", options: [] };
  }
};

export type ResolvePrecedingOperandTypeInput = {
  precedingToken: ScalarExpressionToken | null;
  catalog: BindingCatalog;
  entriesById: BindingAnalysis["entriesById"];
  /** Omit only when the caller supplies liveVisibleBindings. */
  site?: BindingReferenceSite;
  /** A caller-provided, already fail-closed visible set for an uncompiled
   * source statement. This stays plain domain data; editor range mapping
   * belongs outside this module. */
  liveVisibleBindings?: readonly Binding[];
  /**
   * Approximation used only when `precedingToken.kind === "rightParen"`:
   * inner parenthesized sub-expressions are never recursively type-inferred
   * here, so the declaration/property/hole's own expected root type stands
   * in. A mismatched inner type only ever widens/narrows the operator
   * candidate list, never the real typecheck diagnostic (expressionTypecheck.ts
   * remains the correctness authority) - see the task plan's explicit note.
   */
  rootType: ScalarType | null;
};

/** Resolves the ScalarType of a classifier-reported preceding token, the one piece of type inference the pure classifier deliberately does not do. */
export const resolvePrecedingOperandType = (input: ResolvePrecedingOperandTypeInput): ScalarType | null => {
  const { precedingToken } = input;
  if (!precedingToken) return null;
  if (precedingToken.kind === "literal") return literalTokenScalarType(precedingToken);
  if (precedingToken.kind === "reference") {
    const visible = input.liveVisibleBindings ?? (input.site ? visibleBindingsAt(input.catalog, input.site) : []);
    const binding = visible.find((candidate) => candidate.name === precedingToken.name);
    if (!binding || input.entriesById.get(binding.id)?.status.kind === "invalid") return null;
    return declaredOrImplicitType(binding);
  }
  if (precedingToken.kind === "rightParen") return input.rootType;
  return null; // operator / leftParen can never be a "preceding operand" token.
};

export type TypedBindingReferenceCandidatesInput = {
  catalog: BindingCatalog;
  entriesById: BindingAnalysis["entriesById"];
  /** Required for compiled-statement visibility. Omit only with the mapped,
   * plain-data liveVisibleBindings supplied by Source Editor completion. */
  site?: BindingReferenceSite;
  liveVisibleBindings?: readonly Binding[];
  /** Caller decides exact-match vs. property-capability subset assignability. */
  accepts: (type: ScalarType | null) => boolean;
  acceptsExpressionType?: (type: ScalarExpressionType | null) => boolean;
};

/**
 * `visibleBindingsAt` already returns one binding per visible name (innermost,
 * shadow-resolved). A declaration's own binding is excluded as a self-reference;
 * later declarations in the same scope remain valid candidates.
 */
export const typedBindingReferenceCandidates = (input: TypedBindingReferenceCandidatesInput): readonly ScalarBindingCandidate[] => {
  const candidates: ScalarBindingCandidate[] = [];
  const visible = input.liveVisibleBindings ?? (input.site ? visibleBindingsAt(input.catalog, input.site) : []);
  for (const binding of visible) {
    if (input.site && binding.statementIndex === input.site.statementIndex && binding.effectiveScopeId === input.site.scopeId) continue;
    if (input.entriesById.get(binding.id)?.status.kind === "invalid") continue;
    const type = scalarExpressionTypeOfDslValueType(binding.declaredType) ?? declaredOrImplicitType(binding);
    if (input.acceptsExpressionType ? !input.acceptsExpressionType(type) : !input.accepts(scalarTypeOfDslValueType(type))) continue;
    candidates.push({ name: binding.name, bindingId: binding.id, type });
  }
  return candidates;
};

export type ScalarCompletionCandidate =
  | { readonly kind: "argumentName"; readonly label: string }
  | { readonly kind: "literal"; readonly label: string; readonly sourceText?: string; readonly identity?: string }
  | { readonly kind: "operator"; readonly label: string }
  | { readonly kind: "reference"; readonly name: string; readonly bindingId: BindingId }
  | { readonly kind: "function"; readonly name: BuiltinFunctionName; readonly returnType: ScalarExpressionType };

/**
 * Builtins are offered from the same signature registry used by semantic
 * resolution. A function is an operand candidate only when at least one of
 * its overloads returns the expression's expected type; argument positions
 * are completed by re-entering this same list after the opening/comma token.
 */
export const scalarFunctionCandidates = (expectedType: ScalarExpressionType): readonly ScalarCompletionCandidate[] =>
  BUILTIN_FUNCTION_DEFINITIONS.flatMap((definition) => {
    const signature = definition.signatures.find((candidate) => isScalarExpressionTypeAssignable(candidate.returnType, expectedType));
    return signature
      ? [{ kind: "function" as const, name: definition.name, returnType: signature.returnType }]
      : [];
  });

/** Typecheck the already-owned right subtree once, using the same lexical
 * binding authority as candidates. No geometry evaluation or candidate-wise
 * document recompilation. The existing optional left supplies choice/schema
 * context when the right side alone does not determine it. */
export const coalesceExpectedBindingType = (
  operand:ScalarCoalesceOperand,
  resolve:(name:string)=>ScalarExpressionType|null
):ScalarExpressionType|null => {
  const previous=operand.leftName?resolve(operand.leftName):null;
  const previousRequired=previous?.kind==="optional"?scalarTypeOfDslValueType(previous.valueType):null;
  const refs=collectScalarExpressionReferences(operand.right,{authoredReceiversAreBoundSeparately:true})
    .map(ref=>({kind:"resolvedType" as const,bindingId:null,type:resolve(ref.name)}));
  const check=(expectedType:ScalarType|null)=>{
    try{
      const result=typecheckScalarExpression(operand.right,{expectedType,references:refs});
      return result.diagnostics.length===0?scalarTypeOfDslValueType(dslRequiredValueTypeOf(result.type)):null;
    }catch{return null;}
  };
  const required=check(null)??(previousRequired?check(previousRequired):null);
  return required?{kind:"optional",valueType:required}:previous?.kind==="optional"?previous:null;
};

/** A finite scalar type class is checked at most once against the complete
 * authored expression. Unknown sibling types keep the established partial
 * context rather than claiming a proof. */
export const scalarOperandTypeAcceptance = (proof:ScalarOperandTypeProof|undefined, resolve:(name:string)=>ScalarExpressionType|null):((type:ScalarExpressionType|null)=>boolean)|null => {
  if(!proof)return null;
  // Project already-typed non-bare operands to temporary scalar type slots.
  // This shares the canonical checker without re-resolving geometry or records.
  const opaqueTypes=new Map<string,ScalarExpressionType>();let unavailable=false;
  const project=(node:ScalarExpressionAst):ScalarExpressionAst=>{
    const key=`${node.span.start}:${node.span.end}`,known=proof.resolvedOperands?.get(key);
    // A completely disjoint already-typed subtree is itself a scalar receipt.
    // Its internal geometry/record or builtin operands need not be re-lowered.
    if(known&&node.kind!=="reference"&&(node.span.end<=proof.from||node.span.start>=proof.to)){
      const name=`__nui_completion_type_${key}`;opaqueTypes.set(name,known);return {kind:"reference",name,span:node.span,nameSpan:node.span};
    }
    switch(node.kind){
      case "referenceAccess":case "geometryProperty":case "collectionIndex":case "recordFieldCollectionIndex":case "optionalMember":case "pointOffset":{
        const key=`${node.span.start}:${node.span.end}`,type=proof.resolvedOperands?.get(key);
        if(!type||(node.span.start<=proof.from&&node.span.end>=proof.to)){unavailable=true;return node;}
        const name=`__nui_completion_type_${key}`;opaqueTypes.set(name,type);
        return {kind:"reference",name,span:node.span,nameSpan:node.span};
      }
      case "group":return {...node,expression:project(node.expression)};
      case "unary":return {...node,operand:project(node.operand)};
      case "binary":return {...node,left:project(node.left),right:project(node.right)};
      case "valueIf":return {...node,condition:project(node.condition),thenBranch:project(node.thenBranch),elseBranch:node.elseBranch?project(node.elseBranch):null};
      case "valueMatch":return {...node,scrutinee:project(node.scrutinee),arms:node.arms.map(arm=>({...arm,expression:project(arm.expression)}))};
      case "call":return {...node,args:node.args.map(arg=>({...arg,expression:project(arg.expression)}))};
      default:return node;
    }
  };
  const ast=project(proof.ast);if(unavailable)return null;
  const references=collectScalarExpressionReferences(ast,{authoredReceiversAreBoundSeparately:true});
  const selected=references.findIndex(ref=>ref.span.start===proof.from&&ref.span.end===proof.to);
  if(selected<0)return null;
  const types=references.map((ref,index)=>index===selected?null:opaqueTypes.get(ref.name)??resolve(ref.name));
  if(types.some((type,index)=>index!==selected&&!type))return null;
  const results=new Map<string,boolean>();
  return type=>{
    if(!type)return false;
    const key=JSON.stringify(type), previous=results.get(key);if(previous!==undefined)return previous;
    let accepted=false;
    try{
      const result=typecheckScalarExpression(ast,{expectedType:proof.rootType,references:types.map((value,index)=>({kind:"resolvedType" as const,bindingId:null,type:index===selected?type:value}))});
      accepted=result.type!==null&&result.diagnostics.length===0;
    }catch{/* A malformed operand is not a type proof. */}
    results.set(key,accepted);return accepted;
  };
};

export type ScalarExpressionCandidatesDeps = {
  catalog: BindingCatalog;
  entriesById: BindingAnalysis["entriesById"];
  site?: BindingReferenceSite;
  liveVisibleBindings?: readonly Binding[];
  /**
   * `false` for a context that never allows expression operators. Boolean
   * property expressions use the same shared candidate path as declarations
   * and template holes.
   */
  includeOperators: boolean;
  expectedBindingType?: ScalarExpressionType;
  resolvedOperands?: ReadonlyMap<string,ScalarExpressionType>;
};

/**
 * The single orchestration point combining a pure
 * `ScalarExpressionCompletionContext` (declaration initializer, template
 * hole, or scalar-property position analysis, catalog-free) with the precomputed
 * BindingCatalog/BindingAnalysis needed to resolve bare-name candidates and
 * an operator-position's preceding operand type. Reference/expression operand
 * matching is always exact-type (D07's subset rule is a property-capability-
 * only concept; see dslPropertyScalarCompletionContext.ts for that path).
 */
export const scalarExpressionCandidates = (
  context: ScalarExpressionCompletionContext,
  deps: ScalarExpressionCandidatesDeps
): readonly ScalarCompletionCandidate[] => {
  if (context.kind === "argumentName") {
    return context.names.map((name) => ({ kind: "argumentName", label: name }));
  }
  if (context.kind === "operator") {
    if (!deps.includeOperators) return [];
    const operandType = resolvePrecedingOperandType({
      precedingToken: context.precedingToken,
      catalog: deps.catalog,
      entriesById: deps.entriesById,
      site: deps.site,
      liveVisibleBindings: deps.liveVisibleBindings,
      rootType: context.rootType
    });
    return scalarOperatorCandidates(operandType).map((candidate): ScalarCompletionCandidate => ({ kind: "operator", label: candidate.label }));
  }

  const candidates: ScalarCompletionCandidate[] = [];
  const { expectedType } = context;
  if (expectedType === null && !context.coalesceOperand && !context.typeProof) return candidates;
  if (context.literalOnly && expectedType?.kind !== "choice") return candidates;
  if (context.literalOnly && expectedType) {
    return scalarLiteralCandidates(expectedType).map((literal) => ({
      kind: "literal",
      label: literal.label,
      sourceText: `@${literal.label}`,
      identity: literal.label
    }));
  }

  {
    const accepts = (type: ScalarType | null): boolean => type !== null && expectedType !== null && isScalarTypeAssignable(type, expectedType);
    const visible=(context.coalesceOperand||context.typeProof)?(deps.liveVisibleBindings??(deps.site?visibleBindingsAt(deps.catalog,deps.site):[])):undefined;
    const resolve=(name:string)=>{
      const binding=visible?.find(row=>row.name===name);
      return binding&&deps.entriesById.get(binding.id)?.status.kind!=="invalid"&&
        !(deps.site&&binding.statementIndex===deps.site.statementIndex&&binding.effectiveScopeId===deps.site.scopeId)
        ?scalarExpressionTypeOfDslValueType(binding.declaredType)??declaredOrImplicitType(binding):null;
    };
    const proof=scalarOperandTypeAcceptance(context.typeProof?{...context.typeProof,resolvedOperands:deps.resolvedOperands??context.typeProof.resolvedOperands}:undefined,resolve);
    const expressionExpectedType = context.coalesceOperand ? coalesceExpectedBindingType(context.coalesceOperand,resolve) : deps.expectedBindingType ?? expectedType;
    for (const reference of typedBindingReferenceCandidates({
      catalog: deps.catalog,
      entriesById: deps.entriesById,
      site: deps.site,
      liveVisibleBindings: visible??deps.liveVisibleBindings,
      accepts,
      acceptsExpressionType: type => proof ? proof(type) : (!context.coalesceOperand||expressionExpectedType!==null)&&isScalarCompletionBindingAssignable(type, expressionExpectedType, context.requiresOptionalBinding)
    })) {
      candidates.push({ kind: "reference", name: reference.name, bindingId: reference.bindingId });
    }
  }
  if (expectedType) for (const functionCandidate of scalarFunctionCandidates(expectedType)) candidates.push(functionCandidate);
  for (const literal of expectedType?scalarLiteralCandidates(expectedType):[]) {
    candidates.push({
      kind: "literal",
      label: literal.label,
      ...(expectedType?.kind === "choice" ? { sourceText: `@${literal.label}`, identity: literal.label } : {})
    });
  }
  if (deps.includeOperators && expectedType) {
    for (const prefix of scalarPrefixOperatorCandidates(expectedType)) candidates.push({ kind: "operator", label: prefix.label });
  }
  return candidates;
};

const HOLE_ROOT_TYPES = TEXT_TEMPLATE_INTERPOLATION_TYPES;

/** Both owner projections consume the exact same hole position classifier. */
export const templateHoleScalarContexts=(text:string,contentSpan:ScalarSpan,pos:number):readonly ScalarExpressionCompletionContext[]=>
  HOLE_ROOT_TYPES.flatMap(type=>{
    const context=scalarExpressionCompletionContextAt(text,pos,contentSpan,type,true);
    return context?[context]:[];
  });

const scalarCompletionCandidateKey = (candidate: ScalarCompletionCandidate): string =>
  candidate.kind === "argumentName"
    ? `argumentName:${candidate.label}`
    : candidate.kind === "reference"
      ? `reference:${candidate.bindingId}`
      : candidate.kind === "function"
        ? `function:${candidate.name}`
        : `${candidate.kind}:${candidate.label}`;

/**
 * A template hole can render string, number or boolean results.
 * Choice/optional results are invalid; the actual root kind depends on the expression.
 * Rather than guessing, this analyzes the position once per candidate root
 * type && unions the results (deduped by candidate identity) - reusing
 * scalarExpressionCompletionContextAt/scalarExpressionCandidates unchanged,
 * never a hole-specific type-union concept inside either of them.
 */
export const templateHoleScalarCandidates = (
  text: string,
  contentSpan: ScalarSpan,
  pos: number,
  deps: ScalarExpressionCandidatesDeps
): readonly ScalarCompletionCandidate[] => {
  const seen = new Set<string>();
  const candidates: ScalarCompletionCandidate[] = [];
  for (const context of templateHoleScalarContexts(text,contentSpan,pos)) {
    for (const candidate of scalarExpressionCandidates(context, deps)) {
      const key = scalarCompletionCandidateKey(candidate);
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push(candidate);
    }
  }
  return candidates;
};
