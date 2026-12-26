import { dslRequiredValueTypeOf, isDslGeometryValueType } from "./dslValueTypes";
import type { ScopeId } from "../scalars/lexicalScopeIndex";
import { classifyDslCaretHit } from "./dslCaretTarget";
import { dslValueTypeForParameterDefinition, getParameterDefinitions } from "../parameters/parameterDefinitions";
import type { CadElement } from "../types/geometry";
import { commonArgSpecs, constructionFor, isGeometryDeclarationCategory } from "./dslConstructions";
import { exactPhysicalSpan, type DiagnosticSpanContext } from "./dslDiagnosticSpan";
import type { DslSpan, DslStatement } from "./dslTypes";
import { parsePureGeometryConstructionInvocation } from "./dslPureGeometryConstruction";

type AuthoredArgument = { source: string; sourceSpan: DslSpan };
export type ConstructionInputMetadata =
  | { kind: "unknown" }
  | { kind: "unsupported"; parameterKey: string }
  | { kind: "number"; parameterKey: string; authored?: AuthoredArgument }
  | {
      kind: "geometry";
      parameterKey: string;
      interfaceType: "point" | "line" | "path";
      allowCoordinate?: boolean;
      authored?: AuthoredArgument;
    };

type ConstructionAuthoredArgument=AuthoredArgument&{keySpan:DslSpan};

/** A geometry initializer can consume reflected inputs even when the
 * initializer itself has no authored construction-input interface. */
export const geometryConstInitializerType=(statement:DslStatement|undefined)=>{
  if(statement?.kind!=="typedDeclaration"||statement.bindingKind!=="const")return null;
  const type=dslRequiredValueTypeOf(statement.valueType);
  return isDslGeometryValueType(type)?type.kind:null;
};

/** One registry-backed authored construction, independent of drawing presence.
 * A const must be a direct, complete pure construction; alias/control-flow
 * values cannot manufacture an authored input. */
export const authoredConstructionInputInterface=(statement:DslStatement|undefined)=>{
  if(statement?.kind==="element"&&isGeometryDeclarationCategory(statement.category)){
    const spec=constructionFor(statement.category,statement.construction);
    if(!spec)return null;
    return {spec,allowsCommonArguments:true,authoredArguments:statement.attrs.map(attribute=>({
      name:attribute.key,source:attribute.value,sourceSpan:{start:attribute.valueStart,end:attribute.valueEnd},
      keySpan:{start:attribute.keyStart,end:attribute.keyStart+attribute.key.length}
    }))};
  }
  if(statement?.kind!=="typedDeclaration"||statement.bindingKind!=="const"||!statement.payloadSpans.initializer)return null;
  const type=statement.valueType?.kind;
  if(type!=="point"&&type!=="line"&&type!=="path")return null;
  const raw=statement.initializer,offset=statement.payloadSpans.initializer.start;
  const direct=parsePureGeometryConstructionInvocation(raw,type,offset);
  const call=direct?.parsed.invocation;
  if(!direct||!call||direct.parsed.diagnostics.length||call.callSpan.end!==offset+raw.length-1)return null;
  return {spec:direct.spec,allowsCommonArguments:false,authoredArguments:call.args.flatMap(argument=>
    argument.key&&argument.keySpan?[{name:argument.key,source:argument.value,
      sourceSpan:argument.valueSpan,keySpan:argument.keySpan}]:[])};
};
const exactAuthoredArgument=(owner:NonNullable<ReturnType<typeof authoredConstructionInputInterface>>,argument:string):ConstructionAuthoredArgument|undefined=>{
  const matches=owner.authoredArguments.filter(row=>row.name===argument);
  if(matches.length!==1)return undefined;
  return matches[0];
};

export const authoredConstructionInputArgument=(statement:DslStatement|undefined,argument:string)=>{
  const owner=authoredConstructionInputInterface(statement);
  return owner?exactAuthoredArgument(owner,argument):undefined;
};

/** Classify a named input with shared Source/registry authority. Never
 * manufacture an authored expression from defaults or computed geometry. */
export const constructionInputMetadata = (
  statement: DslStatement | undefined,
  argument: string,
  element?: CadElement
): ConstructionInputMetadata => {
  const owner=authoredConstructionInputInterface(statement);
  if(!owner)return {kind:"unknown"};
  const constructionArg=owner.spec.args.find(candidate=>candidate.arg===argument);
  const argumentSpec=constructionArg??(owner.allowsCommonArguments?commonArgSpecs.find(candidate=>candidate.arg===argument):undefined);
  if(!argumentSpec)return {kind:"unknown"};
  const schemaElement=element??({type:owner.spec.elementType,intermediatePoints:[]} as never);
  const parameterKey=argumentSpec.parameterKey??argumentSpec.arg;
  const definition=getParameterDefinitions(schemaElement).find(candidate=>candidate.key===parameterKey);
  const valueType=dslValueTypeForParameterDefinition(definition);
  const exact=exactAuthoredArgument(owner,argument);
  const source=exact?{authored:{source:exact.source,sourceSpan:exact.sourceSpan}}:{};

  if (constructionArg && !constructionArg.special && definition?.kind === "number" && valueType?.kind === "number") {
    return { kind: "number", parameterKey, ...source };
  }
  if (
    definition &&
    (definition.kind === "reference" || definition.kind === "lineEndpointReference" || definition.kind === "lineReference") &&
    (valueType?.kind === "point" || valueType?.kind === "line" || valueType?.kind === "path")
  ) {
    return { kind: "geometry", parameterKey, interfaceType: valueType.kind, allowCoordinate: definition.allowCoordinate, ...source };
  }
  return { kind: "unsupported", parameterKey };
};

/** One geometry-input adapter usable before or after materialization.
 * The saved-document semantic pass has no drawable ID yet. */
export const constructionGeometryInputMetadata=(statement:DslStatement|undefined,argument:string,
  element?:CadElement,ownerElementId?:string)=>{
  const input=constructionInputMetadata(statement,argument,element);
  if(input.kind==="unknown")return input;
  if(input.kind!=="geometry")return {kind:"unsupported" as const,parameterKey:input.parameterKey};
  return {kind:"supported" as const,parameterKey:input.parameterKey,interfaceType:input.interfaceType,
    allowCoordinate:input.allowCoordinate,...input.authored,...(ownerElementId?{ownerElementId}:{})};
};

/** Canonical identity of a Module-local numeric construction-input slot. */
export const moduleNumericConstructionInputSlotIdFor=(ownerStatementId:string,parameterKey:string)=>
  `module-numeric-input:${JSON.stringify([ownerStatementId,parameterKey])}`;

/** Runtime-only scalar slots are never authored identifier targets. */
export const isModuleNumericConstructionInputSlotId=(id:string)=>id.startsWith("module-numeric-input:");

export type NumericConstructionInputSourceSite = {
  statementIndex: number;
  memberSpan: DslSpan;
  receiverSpan: DslSpan;
  ownerStatementIndex: number;
  argument: string;
};

type SourceRange = { from: number; to: number };

export type NumericConstructionInputSourceReference = {
  argument: string;
  authoredSource: string;
  referenceRange: SourceRange;
  declarationRange: SourceRange;
  receiverRange: SourceRange;
  sourceStatementIndex: number;
  ownerStatementIndex: number;
};

/** Project the exact producers selected by the compiler, not by a host. */
export const projectNumericConstructionInputReferences = (
  statements: readonly DslStatement[],
  spans: DiagnosticSpanContext,
  sites: readonly NumericConstructionInputSourceSite[]
): ReadonlyMap<number, NumericConstructionInputSourceReference> => {
  const result = new Map<number, NumericConstructionInputSourceReference>();
  const ambiguous = new Set<number>();
  for (const site of sites) {
    const consumer = statements[site.statementIndex];
    const owner = statements[site.ownerStatementIndex];
    const ownerInterface=authoredConstructionInputInterface(owner);
    const authored=ownerInterface&&exactAuthoredArgument(ownerInterface,site.argument);
    if (!consumer || !owner || !authored) continue;
    const member = exactPhysicalSpan(spans, consumer, site.memberSpan)?.segments;
    const receiver=exactPhysicalSpan(spans,consumer,site.receiverSpan)?.segments;
    const key=exactPhysicalSpan(spans,owner,authored.keySpan)?.segments;
    if (member?.length !== 1 || key?.length !== 1 || receiver?.length!==1) continue;
    const [referenceRange] = member;
    const [declarationRange] = key;
    const [receiverRange]=receiver;
    if(receiverRange.to>referenceRange.from)continue;
    const source = spans.sourceMap.source;
    if (source.slice(referenceRange.from, referenceRange.to) !== site.argument ||
        source.slice(declarationRange.from, declarationRange.to) !== site.argument ||
        ambiguous.has(referenceRange.from)) continue;
    const previous = result.get(referenceRange.from);
    if (previous && (previous.declarationRange.from !== declarationRange.from || previous.referenceRange.to !== referenceRange.to||
      previous.receiverRange.from!==receiverRange.from||previous.receiverRange.to!==receiverRange.to||
      previous.sourceStatementIndex!==site.statementIndex||previous.ownerStatementIndex!==site.ownerStatementIndex)) {
      result.delete(referenceRange.from);
      ambiguous.add(referenceRange.from);
      continue;
    }
    result.set(referenceRange.from,{argument:site.argument,authoredSource:authored.source,referenceRange,declarationRange,receiverRange,
      sourceStatementIndex:site.statementIndex,ownerStatementIndex:site.ownerStatementIndex});
  }
  return result;
};

/** Canonical argument identifiers contain only ASCII identifier characters.
 * Look up the physical token start, without scanning the rest of the document. */
export const numericConstructionInputReferenceAt = (
  references: ReadonlyMap<number, NumericConstructionInputSourceReference> | undefined,
  source: string,
  position: number,
  mode: "caret" | "pointer" = "pointer"
): NumericConstructionInputSourceReference | null => {
  if (!references?.size || !Number.isInteger(position) || position < 0 || position > source.length) return null;
  let start = position;
  while (start > 0 && /[A-Za-z0-9_]/.test(source[start - 1]!)) start -= 1;
  const reference = references.get(start);
  if (!reference) return null;
  const owns = mode === "caret"
    ? classifyDslCaretHit(reference.referenceRange, position, source.length) !== "none"
    : position <= reference.referenceRange.to;
  return owns ? reference : null;
};


/** Shared lexical/frame authority for document-owned construction inputs. */
export const ordinaryConstructionInputScopeResolver=(namespace:import("./sourceLexicalNamespaceIndex").SourceLexicalNamespaceIndex)=>{
  const { scopeIndex } = namespace;
  const rootScopeId = scopeIndex.rootScopeId;
  type InputScope = { frameId: ScopeId | null; conditional: boolean };
  const inputScopeById = new Map<ScopeId, InputScope | null>([[rootScopeId, { frameId: null, conditional: false }]]);
  const inputScopeFor = (statementIndex: number) => {
    const scopeId = scopeIndex.scopeOfStatement.get(statementIndex);
    if (scopeId === undefined) return null;
    const pending: { id: ScopeId; startsFrame: boolean; startsCondition: boolean }[] = [];
    let candidate: ScopeId | null = scopeId;
    let scopeInfo: InputScope | null = null;
    while (candidate !== null) {
      const cached = inputScopeById.get(candidate);
      if (cached !== undefined) {
        scopeInfo = cached;
        break;
      }
      const scope = scopeIndex.scopes.get(candidate);
      if (scope?.kind !== "namespace" && scope?.kind !== "forGroup" &&
          scope?.kind !== "then" && scope?.kind !== "else" && scope?.kind !== "example") {
        inputScopeById.set(candidate, null);
        break;
      }
      pending.push({
        id: candidate,
        startsFrame: scope.kind === "forGroup",
        startsCondition: scope.kind === "then" || scope.kind === "else"
      });
      candidate = scope.parentId;
    }
    // A group or loop in a separate Module, layout, or extract scope may
    // not enter this document-owned lane through an ordinary inner scope.
    for (let index = pending.length - 1; index >= 0; index--) {
      const { id, startsFrame, startsCondition } = pending[index]!;
      if (scopeInfo && (startsFrame || startsCondition)) scopeInfo = {
        frameId: startsFrame ? id : scopeInfo.frameId,
        conditional: startsCondition || scopeInfo.conditional
      };
      inputScopeById.set(id, scopeInfo);
    }
    return scopeInfo ? { scopeId, ...scopeInfo } : null;
  };
  return inputScopeFor;
};

/** A completed ordinal may be read outside its author frame; an unindexed
 * input must use the same frame as its author. The lexical owner resolver
 * separately proves the exact declaration and definition boundary. */
export const ordinaryConstructionInputScopesCompatible = (
  reader: { frameId: ScopeId | null } | null,
  author: { frameId: ScopeId | null } | null,
  indexed: boolean
): boolean => !!reader && !!author && (indexed
  ? reader.frameId === null && author.frameId !== null
  : reader.frameId === author.frameId);
