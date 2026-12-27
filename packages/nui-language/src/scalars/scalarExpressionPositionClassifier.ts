// Pure, catalog-free position analysis for typed value completion:
// "is the cursor at an operand || an operator position" over an
// already-tokenized scalar expression (tokenizeScalarExpression),
// plus "is a partial word already being typed right at the cursor".
//
// This module never resolves a literal's || a bare reference's own ScalarType
// (that needs the BindingCatalog && belongs to
// src/scalars/typedValueCandidates.ts). The one type-shaped fact it does
// compute - expectedOperandType - is fixed grammar knowledge (which operator
// symbol requires which operand type, mirroring expressionTypecheck.ts's own
// SIMPLE_BINARY_RULES/unary rule), never a resolution against document data.

import { parseScalarExpression } from "./expressionParser";
import { scalarExpressionChildren, type ScalarExpressionAst } from "./expressionAst";
import { tokenizeScalarExpression, type ScalarExpressionOperatorSymbol, type ScalarExpressionToken } from "./expressionTokenizer";
import { getBuiltinFunctionDefinition, isScalarBuiltinParameterType } from "./builtinFunctions";
import type { ScalarSpan } from "./literalScanner";
import type { ScalarExpressionType, ScalarType } from "./types";

export type ScalarExpressionPositionClassification =
  | { kind: "operand"; precedingToken: ScalarExpressionToken | null }
  | { kind: "operator"; precedingToken: ScalarExpressionToken };

/** A "literal" token's own span sits on its nested `.literal.span`, not a top-level `.span` (unlike every other token kind). */
const tokenSpan = (token: ScalarExpressionToken): ScalarSpan => (token.kind === "literal" ? token.literal.span : token.span);

/**
 * `tokens` must come from tokenizing the same source range `pos` is measured
 * against `tokenizeScalarExpression`'s absolute-offset convention.
 * A token the cursor is strictly inside (not at its boundary) is never
 * "preceding" - only a token whose span ends at || before `pos` counts.
 */
export const classifyScalarExpressionPosition = (
  tokens: readonly ScalarExpressionToken[],
  pos: number
): ScalarExpressionPositionClassification => {
  let preceding: ScalarExpressionToken | null = null;
  for (const token of tokens) {
    if (tokenSpan(token).end > pos) break;
    preceding = token;
  }
  if (preceding && (preceding.kind === "literal" || preceding.kind === "reference" || preceding.kind === "rolePostfixProperty" || preceding.kind === "rightParen")) {
    return { kind: "operator", precedingToken: preceding };
  }
  return { kind: "operand", precedingToken: preceding };
};

/**
 * The ScalarType an operand must have to legally follow `precedingToken` at
 * an operand position - `null`/`leftParen` (start of expression, || right
 * after an opening paren) fall back to the expression's own root expected
 * type, exactly like classifyScalarExpressionPosition's rightParen case for
 * the operator side; there is no narrower information available without a
 * real recursive parse. Equality (`==`/`!=`) is symmetric && requires its
 * two operands to match, but only the left side's type is knowable from a
 * token stream alone - the root type is used as the same documented
 * approximation for its right-hand operand.
 */
export const expectedOperandType = (precedingToken: ScalarExpressionToken | null, rootType: ScalarType | null): ScalarType | null => {
  if (!precedingToken) return rootType;
  if (precedingToken.kind === "leftParen") return rootType;
  if (precedingToken.kind === "comma") return rootType;
  if (precedingToken.kind !== "operator") return null;
  const operator: ScalarExpressionOperatorSymbol = precedingToken.value;
  switch (operator) {
    case "??":
      return rootType;
    case "&&":
    case "||":
    case "!":
      return { kind: "boolean" };
    case "==":
    case "!=":
      return rootType;
    case "+":
      return rootType?.kind === "string" ? rootType : { kind: "number" };
    case "-":
    case "*":
    case "/":
    case "%":
    case "^":
    case "<":
    case "<=":
    case ">":
    case ">=":
      return { kind: "number" };
    default:
      throw new Error(`scalarExpressionPositionClassifier: unexpected operator ${operator satisfies never}`);
  }
};

type ScalarCallContext = {
  readonly openingIndex: number;
  readonly definition: NonNullable<ReturnType<typeof getBuiltinFunctionDefinition>>;
};

type BuiltinArgumentCompletionExpectation = {
  readonly expectedType: ScalarType | null;
  readonly expectedGeometryEndpoint?: true;
  readonly expectedGeometryType?: "point" | "line" | "path";
  readonly expectedNamedReference?: "nameOf" | "sourceName";
};

const callContextAt = (tokens: readonly ScalarExpressionToken[], anchorIndex: number, skipTransparentGroups = false): ScalarCallContext | null => {
  let nesting = 0;
  for (let index = anchorIndex; index >= 0; index -= 1) {
    const token = tokens[index];
    if (token.kind === "rightParen") {
      nesting += 1;
      continue;
    }
    if (token.kind !== "leftParen") continue;
    if (nesting > 0) {
      nesting -= 1;
      continue;
    }
    const functionToken = tokens[index - 1];
    if (!functionToken || functionToken.kind !== "literal" || functionToken.choiceMarker || functionToken.literal.kind !== "choice") {
      if(skipTransparentGroups && (!functionToken || ["operator","leftParen","comma","colon"].includes(functionToken.kind)))continue;
      return null;
    }
    const definition = getBuiltinFunctionDefinition(functionToken.literal.raw);
    return definition ? { openingIndex: index, definition } : null;
  }
  return null;
};

const directNamedArgumentNames = (
  tokens: readonly ScalarExpressionToken[],
  openingIndex: number,
  endIndex: number
): ReadonlySet<string> => {
  const names = new Set<string>();
  let nesting = 0;
  for (let index = openingIndex + 1; index <= endIndex; index += 1) {
    const token = tokens[index];
    if (token.kind === "leftParen") {
      nesting += 1;
      continue;
    }
    if (token.kind === "rightParen") {
      nesting = Math.max(0, nesting - 1);
      continue;
    }
    if (nesting !== 0 || token.kind !== "literal" || token.choiceMarker || token.literal.kind !== "choice") continue;
    if (tokens[index + 1]?.kind === "colon") names.add(token.literal.raw);
  }
  return names;
};

const namedArgumentNamesAt = (
  tokens: readonly ScalarExpressionToken[],
  anchorIndex: number
): readonly string[] | null => {
  const call = callContextAt(tokens, anchorIndex);
  if (!call) return null;
  const signature = call.definition.signatures.find((candidate) => candidate.callingStyle === "named");
  if (!signature) return null;
  const preceding = tokens[anchorIndex];
  if (!preceding || (preceding.kind !== "leftParen" && preceding.kind !== "comma")) return null;
  if (preceding.kind === "leftParen" && anchorIndex !== call.openingIndex) return null;
  const used = directNamedArgumentNames(tokens, call.openingIndex, anchorIndex - 1);
  return signature.parameters
    .map((parameter) => parameter.name)
    .filter((name) => !used.has(name));
};

/**
 * The root expected type is not enough inside a builtin call: `isClose(` is a
 * boolean expression, but all three of its arguments are numbers. Resolve
 * only this narrow editor fact from the token stream; full arity/type
 * validation remains owned by expressionTypecheck.ts. A builtin-wide
 * `anyChoice` constraint intentionally returns null because completion cannot
 * invent a concrete choice option set.
 */
const builtinArgumentCompletionExpectationAt = (
  tokens: readonly ScalarExpressionToken[],
  precedingToken: ScalarExpressionToken,
  rootType: ScalarType | null
): BuiltinArgumentCompletionExpectation => {
  const scalarExpectation = (expectedType: ScalarType | null): BuiltinArgumentCompletionExpectation => ({ expectedType });
  const geometryEndpointExpectation: BuiltinArgumentCompletionExpectation = {
    expectedType: null,
    expectedGeometryEndpoint: true
  };
  const precedingIndex = tokens.lastIndexOf(precedingToken);
  if (precedingToken.kind === "colon") {
    const nameToken = precedingIndex > 0 ? tokens[precedingIndex - 1] : null;
    const call = callContextAt(tokens, precedingIndex - 2);
    const signature = call?.definition.signatures.find((candidate) => candidate.callingStyle === "named");
    if (nameToken?.kind === "literal" && nameToken.literal.kind === "choice" && signature) {
      const parameter = signature.parameters.find((candidate) => candidate.name === nameToken.literal.raw);
      if (parameter?.type && typeof parameter.type !== "string" && parameter.type.kind === "geometryEndpoint") {
        return geometryEndpointExpectation;
      }
      return parameter && isScalarBuiltinParameterType(parameter.type) && parameter.type.kind !== "anyChoice" && parameter.type.kind !== "namedReference"
        ? scalarExpectation(parameter.type)
        : scalarExpectation(null);
    }
    return scalarExpectation(expectedOperandType(precedingToken, rootType));
  }
  if (precedingToken.kind !== "leftParen" && precedingToken.kind !== "comma") {
    return scalarExpectation(expectedOperandType(precedingToken, rootType));
  }
  if (precedingIndex < 0) return scalarExpectation(expectedOperandType(precedingToken, rootType));
  const call = callContextAt(tokens, precedingIndex, true);
  if (!call) {
    return scalarExpectation(expectedOperandType(precedingToken, rootType));
  }
  const namedSignature = call.definition.signatures.find((signature) => signature.callingStyle === "named");
  if (namedSignature) return scalarExpectation(expectedOperandType(precedingToken, rootType));
  let nestedDepth = 0;
  let argumentIndex = 0;
  for (let index = call.openingIndex + 1; index <= precedingIndex; index += 1) {
    const token = tokens[index];
    if (token.kind === "leftParen") {
      nestedDepth += 1;
    } else if (token.kind === "rightParen") {
      nestedDepth = Math.max(0, nestedDepth - 1);
    } else if (token.kind === "comma" && nestedDepth === 0) {
      argumentIndex += 1;
    }
  }
  const parameterType = call.definition.signatures
    .filter((signature) => signature.callingStyle === "positional")
    .find((signature) => signature.parameters.length > argumentIndex)?.parameters[argumentIndex]?.type;
  if (typeof parameterType !== "string" && parameterType?.kind === "namedReference" &&
      (call.definition.name === "nameOf" || call.definition.name === "sourceName")) {
    return { expectedType: null, expectedNamedReference: call.definition.name };
  }
  if (parameterType && typeof parameterType !== "string" && parameterType.kind === "geometryEndpoint") {
    return geometryEndpointExpectation;
  }
  if (parameterType === "point" || parameterType === "line" || parameterType === "path") {
    return { expectedType: null, expectedGeometryType: parameterType };
  }
  return parameterType && isScalarBuiltinParameterType(parameterType) && parameterType.kind !== "anyChoice" && parameterType.kind !== "namedReference"
    ? scalarExpectation(parameterType)
    : parameterType && isScalarBuiltinParameterType(parameterType) && (parameterType.kind === "anyChoice" || parameterType.kind === "namedReference")
      ? scalarExpectation(null)
      : scalarExpectation(expectedOperandType(precedingToken, rootType));
};

export type ScalarOperandWordMatch = { readonly from: number; readonly to: number; readonly kind: "reference" | "choiceLiteral" };

// Mirrors literalScanner.ts's own IDENTIFIER_PATTERN (`/^[\p{L}_][\p{L}\p{N}_]*/u`)
// in reverse, && dslVariableToken.ts's boundary-character convention adapted
// to this grammar's own operator set (rather than reusing the local-numeric
// module directly - the typed scalar grammar owns its own operator symbols).
const CHOICE_WORD_ENDING_AT = /(?:^|[\s()+\-*/<>=!&|,:])@([\p{L}_][\p{L}\p{N}_]*)?$/u;
const BARE_WORD_ENDING_AT = /[\p{L}_][\p{L}\p{N}_]*$/u;

/**
 * Finds a partial `@choice` or ordinary bare reference ending exactly at
 * `pos` within `text`, restricted to `[boundaryStart, pos)`. The choice check
 * runs first so its option name is never mistaken for a bare reference.
 */
export const scalarOperandWordEndingAt = (text: string, pos: number, boundaryStart: number): ScalarOperandWordMatch | null => {
  const scoped = text.slice(boundaryStart, pos);
  const choiceMatch = CHOICE_WORD_ENDING_AT.exec(scoped);
  if (choiceMatch) {
    const query = choiceMatch[1] ?? "";
    return { from: pos - query.length, to: pos, kind: "choiceLiteral" };
  }
  const bareMatch = BARE_WORD_ENDING_AT.exec(scoped);
  if (bareMatch) {
    const from = pos - bareMatch[0].length;
    if (from > boundaryStart && text[from - 1] === "@") return null;
    return { from, to: pos, kind: "reference" };
  }
  return null;
};

/** The canonical AST, not token adjacency, identifies a reference that
 * supplies the result of an expression. Parentheses and value branches
 * preserve that context; arithmetic, calls and receiver chains do not. */
const containsResultReferenceAt = (node:ScalarExpressionAst,position:number):boolean => {
  if(position<node.span.start||position>node.span.end)return false;
  switch(node.kind){
    case "reference":return node.nameSpan.start<=position&&position<=node.nameSpan.end;
    case "call":return node.nameSpan.start<=position&&position<=node.nameSpan.end;
    case "group":return containsResultReferenceAt(node.expression,position);
    case "valueIf":return containsResultReferenceAt(node.thenBranch,position)||
      Boolean(node.elseBranch&&containsResultReferenceAt(node.elseBranch,position));
    case "valueMatch":return node.arms.some(arm=>containsResultReferenceAt(arm.expression,position));
    default:return false;
  }
};

export const isWholeScalarReferenceOperand = (text: string, span: ScalarSpan, position: number): boolean => {
  const {ast}=parseScalarExpression(text,span,{rolePostfix:true});
  if(ast)return containsResultReferenceAt(ast,position);
  // A function name at an otherwise empty root call is still the result
  // operand, even while its opening parenthesis has no argument yet.
  const pendingCall=/^\s*([\p{L}_][\p{L}\p{N}_]*)\s*\(\s*$/u.exec(text.slice(span.start,span.end));
  if(pendingCall&&position>=span.start&&position<=span.start+pendingCall[0].indexOf(pendingCall[1]!)+pendingCall[1]!.length)return true;
  // An empty/incomplete group can still prove a direct operand without
  // manufacturing a parsed document. Do not infer a type across operators.
  const effectivePos=scalarOperandWordEndingAt(text,position,span.start)?.from??position;
  const prefix=tokenizeScalarExpression(text,{start:span.start,end:effectivePos});
  const suffix=tokenizeScalarExpression(text,{start:position,end:span.end});
  return !prefix.error&&!suffix.error&&prefix.tokens.every(token=>token.kind==="leftParen")&&
    suffix.tokens.every(token=>token.kind==="rightParen");
};

/** Canonical coalesce ancestry, including a nested call or comparison.
 * The consuming typed candidate query determines the *right operand's*
 * scalar type using its own lexical authority rather than the outer result. */
/** Exact parsed scalar operand; consumers substitute only its type into the
 * common typechecker. The AST remains unchanged and no document is recompiled. */
export type ScalarOperandTypeProof = {ast:ScalarExpressionAst; from:number; to:number; rootType:ScalarExpressionType|null; resolvedOperands?:ReadonlyMap<string,ScalarExpressionType>};
const scalarOperandTypeProofAt = (text:string,span:ScalarSpan,from:number,to:number,rootType:ScalarExpressionType|null):ScalarOperandTypeProof|undefined => {
  const parsed=parseScalarExpression(text,span,{rolePostfix:true});
  if(!parsed.ast||parsed.diagnostics.length)return undefined;
  let found=false;
  const visit=(node:ScalarExpressionAst) => {
    if(node.kind==="reference"&&node.span.start===from&&node.span.end===to)found=true;
    for(const child of scalarExpressionChildren(node))visit(child);
  };
  visit(parsed.ast);
  return found?{ast:parsed.ast,from,to,rootType}:undefined;
};
export type ScalarCoalesceOperand = {right:ScalarExpressionAst;leftName?:string};
const scalarReferenceCoalesceOperandAt = (text: string, span: ScalarSpan, position: number): ScalarCoalesceOperand|null => {
  if(!text.slice(span.start,span.end).includes("??"))return null;
  const {ast}=parseScalarExpression(text,span,{rolePostfix:true});
  if(!ast)return null;
  const visit=(node:ScalarExpressionAst):ScalarCoalesceOperand|null=>{
    if(position<node.span.start||position>node.span.end)return null;
    if(node.kind==="binary"&&node.operator==="??"&&containsResultReferenceAt(node.left,position)){
      let left=node.left;
      while(left.kind==="group")left=left.expression;
      return {right:node.right,...(left.kind==="reference"?{leftName:left.name}:{})};
    }
    for(const child of scalarExpressionChildren(node)){
      const result=visit(child);if(result)return result;
    }
    return null;
  };
  return visit(ast);
};

/**
 * Shared operand/operator completion position, produced by each context
 * detector (declaration initializer / template hole / scalar property) && consumed
 * by src/scalars/typedValueCandidates.ts's scalarExpressionCandidates, which
 * has the BindingCatalog this module deliberately does not need.
 */
export type ScalarExpressionCompletionContext =
  | { kind: "argumentName"; from: number; to: number; names: readonly string[] }
  | {
      kind: "operand";
      from: number;
      to: number;
      /** An `@choice` token is already in progress: only typed choice literals apply. */
      literalOnly: boolean;
      expectedType: ScalarType | null;
      requiresOptionalBinding?: true;
      coalesceOperand?: ScalarCoalesceOperand;
      typeProof?: ScalarOperandTypeProof;
      /** The builtin signature expects a geometry endpoint reference at this positional argument. */
      expectedGeometryEndpoint?: true;
      expectedGeometryType?: "point" | "line" | "path";
      expectedNamedReference?: "nameOf" | "sourceName";
    }
  | { kind: "operator"; from: number; to: number; precedingToken: ScalarExpressionToken; rootType: ScalarType | null };

/**
 * Builds the shared operand/operator completion context for one
 * expression-shaped span (a typed declaration initializer || a template hole
 * content span - never a whole statement/value). `rootType` is the caller's
 * own expected root type for this span (declaration's declaredType, || a
 * hole's string/number candidate type - see dslTemplateHoleCompletionContext.ts
 * for how a hole tries both).
 *
 * Tokenizes internally, && only ever up to the in-progress word's own start
 * (never up to `pos`) when a word is being typed - `pos` itself sits inside
 * that word, so tokenizing through it would misinterpret the partial text
 * (e.g. an in-progress "tr" as a bareword literal token) as a *completed*
 * token immediately before the cursor.
 *
 * Returns `null` when an earlier tokenizer error makes the position
 * unreliable, || when a word is being typed exactly where an operator is
 * grammatically expected (nothing useful to suggest there - the missing
 * operator is a real syntax problem, not a completion opportunity).
 */
export const scalarExpressionCompletionContextAt = (
  text: string,
  pos: number,
  span: ScalarSpan,
  rootType: ScalarType | null,
  rolePostfix?: true,
  rootExpressionType:ScalarExpressionType|null=rootType
): ScalarExpressionCompletionContext | null => {
  const prefixWord = scalarOperandWordEndingAt(text, pos, span.start);
  const suffixWord = /^[\p{L}\p{N}_]+/u.exec(text.slice(pos,span.end))?.[0];
  const wordMatch = prefixWord ? {...prefixWord,to:pos+(suffixWord?.length??0)} : suffixWord&&/^[\p{L}_]/u.test(suffixWord)
    ? {from:pos,to:pos+suffixWord.length,kind:"reference" as const}:null;
  const effectivePos = wordMatch
    ? wordMatch.kind === "choiceLiteral" ? wordMatch.from - 1 : wordMatch.from
    : pos;
  const { tokens, error } = tokenizeScalarExpression(text, { start: span.start, end: effectivePos }, { rolePostfix });
  if (error) return null;
  const classification = classifyScalarExpressionPosition(tokens, effectivePos);

  if (classification.kind === "operand") {
    const names = namedArgumentNamesAt(tokens, tokens.length - 1);
    if (names && (!wordMatch || wordMatch.kind === "reference")) {
      return { kind: "argumentName", from: wordMatch ? wordMatch.from : pos, to: wordMatch?.to??pos, names };
    }
  }

  if (classification.kind === "operator") {
    if (wordMatch) return null;
    return { kind: "operator", from: pos, to: pos, precedingToken: classification.precedingToken, rootType };
  }

  const expected=classification.precedingToken
    ? builtinArgumentCompletionExpectationAt(tokens,classification.precedingToken,rootType)
    : {expectedType:rootType};
  const coalesceOperand=scalarReferenceCoalesceOperandAt(text,span,pos);
  // The compiler parser can also prove a vacant operand when only that
  // token is absent. This is a scratch AST, never a source/document edit.
  const hole="__nui_completion_operand";
  const typeProof=wordMatch?.kind==="reference"
    ? scalarOperandTypeProofAt(text,span,wordMatch.from,wordMatch.to,rootExpressionType)
    : !wordMatch ? scalarOperandTypeProofAt(text.slice(0,pos)+hole+text.slice(pos), {start:span.start,end:span.end+hole.length},pos,pos+hole.length,rootExpressionType) : undefined;
  const wholeResult=expected.expectedType===null&&rootType&&wordMatch?.kind==="reference"&&isWholeScalarReferenceOperand(text,span,pos);
  const result: ScalarExpressionCompletionContext = {
    kind: "operand",
    from: wordMatch ? wordMatch.from : pos,
    to: wordMatch?.to??pos,
    literalOnly: wordMatch?.kind === "choiceLiteral",
    ...(coalesceOperand ? {requiresOptionalBinding:true as const,coalesceOperand} : {}),
    ...expected,
    ...(wholeResult&&expected.expectedType===null&&!expected.expectedGeometryType&&!expected.expectedGeometryEndpoint&&!expected.expectedNamedReference?{expectedType:rootType}:{})
  };
  // The AST is local proof data; completion presentation does not serialize it.
  if(typeProof)Object.defineProperty(result,"typeProof",{value:typeProof});
  return result;
};
