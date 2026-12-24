import { classifyDslCaretHit } from "./dslCaretTarget";
import { dslValueTypeForParameterDefinition, getParameterDefinitions } from "../parameters/parameterDefinitions";
import type { CadElement } from "../types/geometry";
import { commonArgSpecs, constructionFor, isGeometryDeclarationCategory } from "./dslConstructions";
import { exactPhysicalSpan, type DiagnosticSpanContext } from "./dslDiagnosticSpan";
import type { DslSpan, DslStatement } from "./dslTypes";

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

/**
 * Classify a member of an already resolved drawable's construction interface.
 * The caller owns lexical/occurrence access and evaluation. Never manufacture
 * an authored expression from defaults or computed geometry.
 */
export const constructionInputMetadata = (
  statement: DslStatement | undefined,
  argument: string,
  element?: CadElement
): ConstructionInputMetadata => {
  if (statement?.kind !== "element" || !isGeometryDeclarationCategory(statement.category)) return { kind: "unknown" };
  const construction = constructionFor(statement.category, statement.construction);
  const constructionArg = construction?.args.find(candidate => candidate.arg === argument);
  const argumentSpec = constructionArg ?? commonArgSpecs.find(candidate => candidate.arg === argument);
  if (!argumentSpec) return { kind: "unknown" };

  // Before materialization the same interface is available from the parser's
  // element type. Only named construction keys from that interface are read.
  const schemaElement = element ?? ({ type: statement.type, intermediatePoints: [] } as never);
  const parameterKey = argumentSpec.parameterKey ?? argumentSpec.arg;
  const definition = getParameterDefinitions(schemaElement).find(candidate => candidate.key === parameterKey);
  const valueType = dslValueTypeForParameterDefinition(definition);
  const attribute = statement.attrs.find(candidate => candidate.key === argument);
  const authored = attribute
    ? { source: attribute.value, sourceSpan: { start: attribute.valueStart, end: attribute.valueEnd } }
    : undefined;
  const source = authored ? { authored } : {};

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

/** Canonical identity of a Module-local numeric construction-input slot. */
export const moduleNumericConstructionInputSlotIdFor=(ownerStatementId:string,parameterKey:string)=>
  `module-numeric-input:${JSON.stringify([ownerStatementId,parameterKey])}`;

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
    const authored = owner?.kind === "element" ? owner.attrs.find(attr => attr.key === site.argument) : undefined;
    if (!consumer || !owner || !authored) continue;
    const member = exactPhysicalSpan(spans, consumer, site.memberSpan)?.segments;
    const receiver=exactPhysicalSpan(spans,consumer,site.receiverSpan)?.segments;
    const key = exactPhysicalSpan(spans, owner, {
      start: authored.keyStart,
      end: authored.keyStart + site.argument.length
    })?.segments;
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
    result.set(referenceRange.from,{argument:site.argument,authoredSource:authored.value,referenceRange,declarationRange,receiverRange,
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
